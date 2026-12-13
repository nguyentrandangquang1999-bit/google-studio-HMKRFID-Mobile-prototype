import assert from 'node:assert/strict';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import {
  defaultRouteRegistry,
  listExtendedModuleRoutes,
  ROUTE_REGISTRY,
} from '../app/RouteRegistry';
import { verifyPermanentFoundationInvariants } from '../docs/implementationStatus';
import { LocationScanMode } from '../domain/models/locationTransfer';
import { TrackingMode } from '../domain/models/types';
import {
  EMPTY_STOCKTAKE_FILTERS,
  isStocktakeDocument,
  StocktakeCorrectionIntentDisposition,
  StocktakeCorrectionIntentType,
  StocktakeDocument,
  StocktakeEpcValidationOutcome,
  StocktakeLocationProgressStatus,
  StocktakeStatus,
} from '../domain/models/stocktake';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { completeLocationTransfer as rawCompleteLocationTransfer } from '../modules/location-transfer/services/locationTransferService';
import { validateScannedBatchForLocationTransfer } from '../modules/location-transfer/services/locationTransferValidation';
import {
  P5_FIGMA_SOURCE_META,
  P5_PROTOTYPE_DECISIONS,
  P5_SOURCE_NODE_REGISTRY,
  P5_UNRESOLVED_PRODUCTION_RULES,
} from '../modules/stocktake/docs/p5Traceability';
import {
  P5_ROUTE_IDS,
  P5_ROUTE_PATHS,
  registerP5Routes,
} from '../modules/stocktake/p5Routes';
import {
  analyzeLocationObservation,
  removeInvalidObservationsFromAnalysis,
  revalidateLocationAnalysisAgainstCurrentDomain,
} from '../modules/stocktake/services/stocktakeDiscrepancyAnalyzer';
import {
  buildP5ScanScenarios,
  P5ScanScenarioId,
} from '../modules/stocktake/services/stocktakeFixtureProvider';
import { evaluateStocktakeNavigationGuard } from '../modules/stocktake/services/stocktakeNavigationGuard';
import {
  evaluateDocumentCompletionEligibility,
  evaluateLocationConfirmationEligibility,
  reconcileDocumentAcrossLocations,
} from '../modules/stocktake/services/stocktakeReconciliationService';
import {
  filterStocktakeDocuments,
  getStocktakeListCardMetrics,
  validateStocktakeFilterDateRange,
} from '../modules/stocktake/services/stocktakeSelectors';
import {
  completeStocktakeDocument as rawCompleteStocktakeDocument,
  confirmStocktakeLocation as rawConfirmStocktakeLocation,
  createStocktakeDocument as rawCreateStocktakeDocument,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

// R21-F05: Legacy test harness passes explicit authorized actor
const completeLocationTransfer: typeof rawCompleteLocationTransfer = (
  repo,
  params
) =>
  rawCompleteLocationTransfer(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
const createStocktakeDocument: typeof rawCreateStocktakeDocument = (
  repo,
  params
) =>
  rawCreateStocktakeDocument(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
const confirmStocktakeLocation: typeof rawConfirmStocktakeLocation = (
  repo,
  params
) =>
  rawConfirmStocktakeLocation(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
const completeStocktakeDocument: typeof rawCompleteStocktakeDocument = (
  repo,
  params
) =>
  rawCompleteStocktakeDocument(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });

interface TestRecord {
  id: string;
  group: string;
  status: 'PASS' | 'FAIL' | 'NOT_RUN';
  detail?: string;
  error?: string;
}

class InMemoryStorage implements StorageAdapter {
  private map = new Map<string, string>();
  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }
  public setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

function createSeededTestRepo(storage: StorageAdapter = new InMemoryStorage()): MockDomainRepository {
  const repo = new MockDomainRepository({ storage });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  return repo;
}

function captureNonStocktakeFingerprint(repo: MockDomainRepository): string {
  const snap = repo.getSnapshot();
  return JSON.stringify({
    warehouses: snap.warehouses,
    locations: snap.locations,
    skus: snap.skus,
    epcs: snap.epcs,
    inventoryRecords: snap.inventoryRecords,
    transferDocuments: snap.transferDocuments,
    receivingDocuments: snap.receivingDocuments,
    locationTransferOperations: snap.locationTransferOperations,
  });
}

registerP5Routes();

const results: TestRecord[] = [];

function runTest(group: string, id: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, group, status: 'PASS' });
  } catch (err) {
    results.push({
      id,
      group,
      status: 'FAIL',
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function recordNotRun(group: string, id: string, detail: string): void {
  results.push({ id, group, status: 'NOT_RUN', detail });
}

// ============================================================================
// 1. MULTI-LOCATION CREATION, VALIDATION, IDEMPOTENCY & IMMUTABLE SNAPSHOT
// ============================================================================
runTest(
  'P5_CREATION_AND_SNAPSHOT',
  'P5-T01_CREATE_MULTI_LOCATION_AND_IMMUTABLE_SNAPSHOT',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);

    // Reject empty location list
    const emptyRes = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [],
    });
    assert.equal(emptyRes.success, false);

    // Reject foreign warehouse location
    const crossWhRes = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-B-R1-S1-B1'],
    });
    assert.equal(crossWhRes.success, false);

    // Create with multi-location selection + duplicate location deduplication + idempotency key
    const createRes = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [
        'LOC-A-R1-S1-B1',
        'LOC-A-R1-S1-B2',
        'LOC-A-R1-S1-B1',
      ],
      creationRequestId: 'REQ-DEMO-01',
    });
    assert.equal(createRes.success, true);
    assert.ok(createRes.document);
    assert.equal(createRes.document.documentCode, 'PKK-001');
    assert.equal(createRes.document.status, StocktakeStatus.DRAFT);
    assert.equal(createRes.document.selectedLocations.length, 2);
    assert.equal(
      createRes.document.selectedLocations[0].progressStatus,
      StocktakeLocationProgressStatus.NOT_SCANNED
    );
    assert.ok(createRes.document.selectedLocations[0].expectedEpcs.length > 0);

    // Idempotent duplicate click returns same document without creating PKK-002
    const duplicateClickRes = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1', 'LOC-A-R1-S1-B2'],
      creationRequestId: 'REQ-DEMO-01',
    });
    assert.equal(duplicateClickRes.success, true);
    assert.equal(duplicateClickRes.document?.id, createRes.document.id);
    assert.equal(repo.getSnapshot().stocktakeDocuments.length, 1);

    // Zero mutation to master data
    assert.equal(captureNonStocktakeFingerprint(repo), beforeFingerprint);
  }
);

// ============================================================================
// 2. HAPPY PATH: ALL EXPECTED MATCHED -> CONFIRM -> COMPLETE
// ============================================================================
runTest(
  'P5_HAPPY_PATH',
  'P5-T02_EXPECTED_ALL_MATCHED_AND_COMPLETE_FLOW',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    assert.equal(created.success, true);
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    const expectedCodes = loc.expectedEpcs.map((e) => e.epcCode);
    assert.ok(expectedCodes.length > 0);

    // Cannot complete before confirming location
    const prematureComplete = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(prematureComplete.success, false);

    // Analyze all expected EPCs
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      expectedCodes
    );
    assert.equal(analysis.invalidEpcCodes.length, 0);
    assert.equal(analysis.missingEpcIds.length, 0);
    assert.equal(analysis.excessEpcIds.length, 0);
    assert.equal(analysis.matchedEpcIds.length, expectedCodes.length);
    assert.ok(analysis.skuGroups.every((g) => g.discrepancyKind === 'MATCHED'));
    assert.equal(analysis.correctionIntents.length, 0);

    // Confirm location (remains DRAFT)
    const confirmRes = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });
    assert.equal(confirmRes.success, true);
    assert.equal(confirmRes.document?.status, StocktakeStatus.DRAFT);
    assert.equal(
      confirmRes.document?.selectedLocations[0].progressStatus,
      StocktakeLocationProgressStatus.CONFIRMED
    );

    // Complete document
    const completeRes = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(completeRes.success, true);
    assert.equal(
      completeRes.document?.status,
      StocktakeStatus.SUBMITTED_FOR_APPROVAL
    );
    assert.ok(completeRes.document?.completedAt);
    assert.ok(completeRes.document?.finalSummary);
    assert.equal(
      completeRes.document?.finalSummary?.matchedEpcCount,
      expectedCodes.length
    );
    assert.equal(
      completeRes.document?.finalSummary?.uniqueDiscrepantEpcCount,
      0
    );

    // Master EPCs/locations/inventory untouched
    assert.equal(captureNonStocktakeFingerprint(repo), beforeFingerprint);
  }
);

// ============================================================================
// 3. PARTIAL SCAN (SHORTAGE) + UNSCANNED SKU + DEFERRED POTENTIAL_MARK_LOST
// ============================================================================
runTest(
  'P5_DISCREPANCY_DETECTION',
  'P5-T03_PARTIAL_SCAN_SHORTAGE_AND_UNSCANNED_SKU',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);

    // Pick a bin with >= 2 SKUs or at least 2 EPCs
    const snap = repo.getSnapshot();
    const targetBinId = 'LOC-A-R1-S1-B1';
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [targetBinId],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    assert.ok(loc.expectedEpcs.length >= 2);

    // Scan only the first EPC -> remaining expected EPCs become missing (and any untouched SKU becomes UNSCANNED)
    const firstEpc = loc.expectedEpcs[0];
    const analysis = analyzeLocationObservation(snap, doc, loc, [
      firstEpc.epcCode,
    ]);

    assert.equal(analysis.matchedEpcIds.length, 1);
    assert.equal(analysis.missingEpcIds.length, loc.expectedEpcs.length - 1);
    assert.equal(analysis.invalidEpcCodes.length, 0);

    // Verify POTENTIAL_MARK_LOST intents are strictly PENDING_BUSINESS_AUTHORITY
    const lostIntents = analysis.correctionIntents.filter(
      (i) => i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
    );
    assert.equal(lostIntents.length, loc.expectedEpcs.length - 1);
    assert.ok(
      lostIntents.every(
        (i) =>
          i.disposition ===
          StocktakeCorrectionIntentDisposition.PENDING_BUSINESS_AUTHORITY
      )
    );

    // If multiple SKUs exist in this bin, untouched SKU appears in UNSCANNED tab
    if (loc.expectedSkuGroups.length >= 2) {
      assert.ok(
        analysis.skuGroups.some(
          (g) => g.primaryTab === 'UNSCANNED' && g.discrepancyKind === 'UNSCANNED'
        )
      );
    }

    confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });
    completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });

    // FRS APP-M2-F3-AE-11: Unobserved still-ACTIVE expected EPCs transition to LOST with -1 ACTIVE_RFID
    const afterSnap = repo.getSnapshot();
    const afterDoc = afterSnap.stocktakeDocuments.find(
      (d) => d.id === doc.id
    ) as StocktakeDocument;
    assert.equal(afterDoc.status, StocktakeStatus.SUBMITTED_FOR_APPROVAL);
    for (const missingId of analysis.missingEpcIds) {
      const masterEpc = afterSnap.epcs.find((e) => e.id === missingId);
      assert.equal(masterEpc?.lifecycleState, 'LOST');
      assert.equal(masterEpc?.warehouseId, null);
      assert.equal(masterEpc?.locationId, null);
      assert.equal(masterEpc?.lastKnownSourceWarehouseId, 'WH-A');
    }
    const beforeQty = snap.inventoryRecords
      .filter((r) => r.warehouseId === 'WH-A' && r.locationId === targetBinId)
      .reduce((sum, r) => sum + r.quantity, 0);
    const afterQty = afterSnap.inventoryRecords
      .filter((r) => r.warehouseId === 'WH-A' && r.locationId === targetBinId)
      .reduce((sum, r) => sum + r.quantity, 0);
    assert.equal(afterQty, beforeQty - analysis.missingEpcIds.length);
  }
);

// ============================================================================
// 4. EXCESS SAME-WAREHOUSE WRONG LOCATION & UNASSIGNED EPC
// ============================================================================
runTest(
  'P5_DISCREPANCY_DETECTION',
  'P5-T04_EXCESS_SAME_WAREHOUSE_WRONG_LOCATION_AND_UNASSIGNED',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);
    const snap = repo.getSnapshot();

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    const expectedIds = new Set(loc.expectedEpcs.map((e) => e.epcId));

    const wrongLocEpc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === 'ACTIVE' &&
        e.locationId !== null &&
        !expectedIds.has(e.id)
    );
    const unassignedEpc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === 'ACTIVE' &&
        e.locationId === null
    );
    assert.ok(wrongLocEpc, 'Expected a same-warehouse wrong-location ACTIVE EPC');
    assert.ok(unassignedEpc, 'Expected a same-warehouse unassigned ACTIVE EPC');

    const analysis = analyzeLocationObservation(snap, doc, loc, [
      ...loc.expectedEpcs.map((e) => e.epcCode),
      wrongLocEpc.epcCode,
      unassignedEpc.epcCode,
    ]);

    const obsWrong = analysis.observedEpcs.find(
      (o) => o.epcCode === wrongLocEpc.epcCode
    );
    const obsUnassigned = analysis.observedEpcs.find(
      (o) => o.epcCode === unassignedEpc.epcCode
    );
    assert.equal(
      obsWrong?.outcome,
      StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_LOCATION
    );
    assert.equal(
      obsUnassigned?.outcome,
      StocktakeEpcValidationOutcome.VALID_EXCESS_UNASSIGNED_LOCATION
    );

    // Must NOT mislabel same-warehouse excess as foreign warehouse hidden transfer
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.intentType ===
          StocktakeCorrectionIntentType.POTENTIAL_HIDDEN_TRANSFER
      ),
      false
    );
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.epcId === wrongLocEpc.id &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION
      ),
      true
    );
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.epcId === unassignedEpc.id &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_ASSIGNMENT
      ),
      true
    );

    // Master EPC locations remain untouched
    assert.equal(captureNonStocktakeFingerprint(repo), beforeFingerprint);
  }
);

// ============================================================================
// 5. EXCESS FROM OTHER WAREHOUSE (AUTO-FIX CANDIDATE — NO HIDDEN TRANSFER MUTATION)
// ============================================================================
runTest(
  'P5_DISCREPANCY_DETECTION',
  'P5-T05_EXCESS_OTHER_WAREHOUSE_AUTOFIX_INTENT_ONLY',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);
    const snap = repo.getSnapshot();

    const foreignEpc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-B' &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId
    );
    assert.ok(foreignEpc, 'Expected an ACTIVE EPC in WH-B');

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];

    const analysis = analyzeLocationObservation(snap, doc, loc, [
      ...loc.expectedEpcs.map((e) => e.epcCode),
      foreignEpc.epcCode,
    ]);

    const obsForeign = analysis.observedEpcs.find(
      (o) => o.epcCode === foreignEpc.epcCode
    );
    assert.equal(
      obsForeign?.outcome,
      StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_WAREHOUSE
    );
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.epcId === foreignEpc.id &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_HIDDEN_TRANSFER &&
          i.disposition ===
            StocktakeCorrectionIntentDisposition.PENDING_BUSINESS_AUTHORITY
      ),
      true
    );
    assert.ok(
      analysis.skuGroups.some((g) => g.foreignWarehouseExcessCount === 1)
    );

    confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });
    completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });

    // Zero hidden transfer created; foreign EPC stays in WH-B
    assert.equal(captureNonStocktakeFingerprint(repo), beforeFingerprint);
  }
);

// ============================================================================
// 6. INVALID EPC BLOCKING + MIXED SKU PRECEDENCE + SAFE REMOVAL
// ============================================================================
runTest(
  'P5_INVALID_HANDLING',
  'P5-T06_INVALID_SOLD_IN_TRANSIT_UNKNOWN_BLOCK_AND_MIXED_SKU_REMOVAL',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);
    const snap = repo.getSnapshot();

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    const expectedSkuId = loc.expectedEpcs[0].skuId;

    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD');
    const inTransitEpc = snap.epcs.find(
      (e) => e.lifecycleState === 'IN_TRANSIT'
    );
    assert.ok(soldEpc, 'Expected a SOLD EPC');

    // Inject a same-SKU SOLD check if soldEpc matches or also include unknown EPC
    const rawBatch = [
      ...loc.expectedEpcs.map((e) => e.epcCode),
      soldEpc.epcCode,
      ...(inTransitEpc ? [inTransitEpc.epcCode] : []),
      'EPC-UNKNOWN-9999',
    ];

    const analysis = analyzeLocationObservation(snap, doc, loc, rawBatch);
    assert.ok(analysis.invalidEpcCodes.includes(soldEpc.epcCode));
    assert.ok(analysis.invalidEpcCodes.includes('EPC-UNKNOWN-9999'));
    if (inTransitEpc) {
      assert.ok(analysis.invalidEpcCodes.includes(inTransitEpc.epcCode));
    }

    // Confirmation MUST be blocked while invalid EPCs exist
    const blockedEligibility = evaluateLocationConfirmationEligibility(
      snap,
      doc,
      loc.locationId,
      'WH-A',
      analysis
    );
    assert.equal(blockedEligibility.allowed, false);

    const blockedConfirm = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });
    assert.equal(blockedConfirm.success, false);

    // If soldEpc shares expectedSkuId, verify INVALID tab precedence
    if (soldEpc.skuId === expectedSkuId) {
      const mixedGroup = analysis.skuGroups.find(
        (g) => g.skuId === expectedSkuId
      );
      assert.equal(mixedGroup?.primaryTab, 'INVALID');
      assert.equal(mixedGroup?.discrepancyKind, 'INVALID');
      assert.ok((mixedGroup?.validObservedEpcs.length ?? 0) > 0);
    }

    // Remove ALL invalid EPCs from working analysis
    const cleaned = removeInvalidObservationsFromAnalysis(
      snap,
      doc,
      loc,
      analysis,
      analysis.invalidEpcCodes
    );
    assert.equal(cleaned.invalidEpcCodes.length, 0);
    // All expected valid EPCs must be preserved
    assert.equal(cleaned.matchedEpcIds.length, loc.expectedEpcs.length);
    assert.ok(cleaned.skuGroups.every((g) => g.primaryTab === 'VALID'));

    // Now confirmation succeeds
    const confirmRes = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis: cleaned,
    });
    assert.equal(confirmRes.success, true);

    // Master SOLD / IN_TRANSIT EPCs never deleted or mutated
    assert.equal(captureNonStocktakeFingerprint(repo), beforeFingerprint);
  }
);

// ============================================================================
// 7. DUPLICATE DEDUPLICATION & ZERO-CAPTURE EMPTY LOCATION CONFIRMATION
// ============================================================================
runTest(
  'P5_SCAN_BEHAVIOR',
  'P5-T07_DUPLICATE_SCAN_DEDUPLICATION_AND_ZERO_CAPTURE_EMPTY_LOCATION',
  () => {
    const repo = createSeededTestRepo();
    const snap = repo.getSnapshot();

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    const firstCode = loc.expectedEpcs[0].epcCode;

    // Duplicate scans deduplicated to 1 observation
    const dupAnalysis = analyzeLocationObservation(snap, doc, loc, [
      firstCode,
      firstCode,
      firstCode.toLowerCase(),
      `  ${firstCode}  `,
    ]);
    assert.equal(dupAnalysis.observedEpcs.length, 1);
    assert.equal(dupAnalysis.matchedEpcIds.length, 1);

    // Zero capture without explicit confirmation -> blocked
    const zeroUnconfirmed = analyzeLocationObservation(snap, doc, loc, [], {
      isZeroCaptureConfirmed: false,
    });
    const zeroBlocked = evaluateLocationConfirmationEligibility(
      snap,
      doc,
      loc.locationId,
      'WH-A',
      zeroUnconfirmed
    );
    assert.equal(zeroBlocked.allowed, false);

    // Zero capture WITH explicit confirmation -> allowed, all expected missing
    const zeroConfirmed = analyzeLocationObservation(snap, doc, loc, [], {
      isZeroCaptureConfirmed: true,
    });
    assert.equal(zeroConfirmed.missingEpcIds.length, loc.expectedEpcs.length);
    const confirmEmpty = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis: zeroConfirmed,
    });
    assert.equal(confirmEmpty.success, true);
  }
);

// ============================================================================
// 8. MIXED DISCREPANCY (SAME SKU HAS MISSING + EXCESS — NEVER NET TO ZERO)
// ============================================================================
runTest(
  'P5_IDENTITY_RECONCILIATION',
  'P5-T08_MIXED_DISCREPANCY_NO_NETTING_TO_ZERO',
  () => {
    const repo = createSeededTestRepo();
    const snap = repo.getSnapshot();

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    const targetExpected = loc.expectedEpcs[0];

    // Find another ACTIVE EPC of the SAME SKU at a DIFFERENT location
    const expectedIds = new Set(loc.expectedEpcs.map((e) => e.epcId));
    const sameSkuOtherLoc = snap.epcs.find(
      (e) =>
        e.skuId === targetExpected.skuId &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        !expectedIds.has(e.id)
    );
    assert.ok(
      sameSkuOtherLoc,
      'Expected another ACTIVE EPC of same SKU outside LOC-A-R1-S1-B1'
    );

    // Omit targetExpected, substitute sameSkuOtherLoc -> same count, DIFFERENT identity!
    const substitutedBatch = [
      ...loc.expectedEpcs
        .filter((e) => e.epcId !== targetExpected.epcId)
        .map((e) => e.epcCode),
      sameSkuOtherLoc.epcCode,
    ];

    const analysis = analyzeLocationObservation(
      snap,
      doc,
      loc,
      substitutedBatch
    );
    const skuGroup = analysis.skuGroups.find(
      (g) => g.skuId === targetExpected.skuId
    );
    assert.ok(skuGroup);
    assert.equal(skuGroup.expectedEpcs.length, skuGroup.validObservedEpcs.length);
    assert.equal(skuGroup.discrepancyKind, 'MIXED_DISCREPANCY');
    assert.equal(skuGroup.missingEpcIds.length, 1);
    assert.equal(skuGroup.excessEpcIds.length, 1);
    assert.equal(skuGroup.missingEpcIds[0], targetExpected.epcId);
    assert.equal(skuGroup.excessEpcIds[0], sameSkuOtherLoc.id);
  }
);

// ============================================================================
// 9. FOUND LOST CANDIDATE — NEVER AUTO-REACTIVATES LOST EPC
// ============================================================================
runTest(
  'P5_DISCREPANCY_DETECTION',
  'P5-T09_FOUND_LOST_CANDIDATE_NO_AUTO_REACTIVATION',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);
    const snap = repo.getSnapshot();

    const lostEpc = snap.epcs.find((e) => e.lifecycleState === 'LOST');
    assert.ok(lostEpc, 'Expected a LOST EPC in seeded dataset');

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];

    const analysis = analyzeLocationObservation(snap, doc, loc, [
      ...loc.expectedEpcs.map((e) => e.epcCode),
      lostEpc.epcCode,
    ]);

    const obsLost = analysis.observedEpcs.find(
      (o) => o.epcCode === lostEpc.epcCode
    );
    assert.equal(
      obsLost?.outcome,
      StocktakeEpcValidationOutcome.VALID_FOUND_LOST_CANDIDATE
    );
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.epcId === lostEpc.id &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_LOST_RECOVERY
      ),
      true
    );

    confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });
    completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });

    // LOST EPC must remain LOST in master repository
    const masterLost = repo.getSnapshot().epcs.find((e) => e.id === lostEpc.id);
    assert.equal(masterLost?.lifecycleState, 'LOST');
    assert.equal(captureNonStocktakeFingerprint(repo), beforeFingerprint);
  }
);

// ============================================================================
// 10. RESCAN CONFIRMED LOCATION REPLACES RESULT & PRESERVES ORIGINAL SNAPSHOT
// ============================================================================
runTest(
  'P5_RESCAN_INTEGRITY',
  'P5-T10_RESCAN_CONFIRMED_LOCATION_REPLACES_RESULT_AND_PRESERVES_SNAPSHOT',
  () => {
    const repo = createSeededTestRepo();
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    const originalSnapshotJson = JSON.stringify(loc.expectedEpcs);

    // First scan: partial (shortage)
    const partialAnalysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      [loc.expectedEpcs[0].epcCode]
    );
    const firstConfirm = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis: partialAnalysis,
    });
    assert.equal(firstConfirm.success, true);
    assert.equal(
      firstConfirm.document!.selectedLocations[0].confirmedResult?.missingEpcIds
        .length,
      loc.expectedEpcs.length - 1
    );

    // Second scan (rescan): all expected EPCs
    const fullAnalysis = analyzeLocationObservation(
      repo.getSnapshot(),
      firstConfirm.document!,
      firstConfirm.document!.selectedLocations[0],
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    const secondConfirm = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis: fullAnalysis,
    });
    assert.equal(secondConfirm.success, true);
    const updatedLoc = secondConfirm.document!.selectedLocations[0];
    assert.equal(updatedLoc.confirmedResult?.missingEpcIds.length, 0);
    assert.equal(
      updatedLoc.confirmedResult?.matchedEpcIds.length,
      loc.expectedEpcs.length
    );
    // Original expected snapshot strictly preserved
    assert.equal(JSON.stringify(updatedLoc.expectedEpcs), originalSnapshotJson);
  }
);

// ============================================================================
// 11. MULTI-LOCATION RECONCILIATION: MISPLACED LINKING + DUPLICATE CONFLICT BLOCK
// ============================================================================
runTest(
  'P5_MULTI_LOCATION_RECONCILIATION',
  'P5-T11_MULTI_LOCATION_MISPLACED_LINKING_AND_DUPLICATE_CONFLICT_BLOCK',
  () => {
    const repo = createSeededTestRepo();
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1', 'LOC-A-R1-S1-B2'],
    });
    let doc = created.document!;
    const bin1 = doc.selectedLocations[0];
    const bin2 = doc.selectedLocations[1];
    assert.ok(bin1.expectedEpcs.length >= 2);

    const misplacedEpc = bin1.expectedEpcs[0];

    // Part A: misplacedEpc is missing at Bin 1 and physically scanned at Bin 2
    const bin1Analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      bin1,
      bin1.expectedEpcs
        .filter((e) => e.epcId !== misplacedEpc.epcId)
        .map((e) => e.epcCode)
    );
    doc = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: bin1.locationId,
      analysis: bin1Analysis,
    }).document!;

    const bin2Analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      bin2,
      [...bin2.expectedEpcs.map((e) => e.epcCode), misplacedEpc.epcCode]
    );
    doc = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: bin2.locationId,
      analysis: bin2Analysis,
    }).document!;

    const reconciledA = reconcileDocumentAcrossLocations(
      repo.getSnapshot(),
      doc
    );
    assert.equal(reconciledA.crossLocationConflicts.length, 0);
    // Counted as ONE unique discrepant EPC (not 2!)
    assert.equal(reconciledA.uniqueDiscrepantEpcCount, 1);
    // Suppresses false POTENTIAL_MARK_LOST for misplacedEpc
    assert.equal(
      reconciledA.reconciledCorrectionIntents.some(
        (i) =>
          i.epcId === misplacedEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
      ),
      false
    );
    // Generates coherent POTENTIAL_LOCATION_CORRECTION
    assert.equal(
      reconciledA.reconciledCorrectionIntents.some(
        (i) =>
          i.epcId === misplacedEpc.epcId &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION
      ),
      true
    );

    // Part B: Rescan Bin 1 WITH misplacedEpc too -> SAME EPC observed in BOTH bins!
    // Reconciliation detects cross-location conflict, location confirmation blocks it immediately,
    // and document completion eligibility also blocks any conflicted document state.
    const bin1ConflictAnalysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      bin1,
      bin1.expectedEpcs.map((e) => e.epcCode)
    );
    const candidateReconciled = reconcileDocumentAcrossLocations(
      repo.getSnapshot(),
      doc,
      { locationId: bin1.locationId, analysis: bin1ConflictAnalysis }
    );
    assert.equal(candidateReconciled.crossLocationConflicts.length, 1);
    assert.equal(
      candidateReconciled.crossLocationConflicts[0].epcId,
      misplacedEpc.epcId
    );

    const blockedConfirm = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: bin1.locationId,
      analysis: bin1ConflictAnalysis,
    });
    assert.equal(blockedConfirm.success, false);

    // Also verify completion guard blocks a hypothetical conflicted document snapshot
    const conflictedDocClone = {
      ...doc,
      selectedLocations: doc.selectedLocations.map((l) =>
        l.locationId === bin1.locationId
          ? {
              ...l,
              progressStatus: StocktakeLocationProgressStatus.CONFIRMED,
              confirmedResult: bin1ConflictAnalysis,
            }
          : l
      ),
    };
    const blockedComp = evaluateDocumentCompletionEligibility(
      repo.getSnapshot(),
      conflictedDocClone,
      'WH-A'
    );
    assert.equal(blockedComp.allowed, false);
  }
);

// ============================================================================
// 12. STALE SNAPSHOT PROTECTION AFTER CONCURRENT DOMAIN CHANGE
// ============================================================================
runTest(
  'P5_STALE_SNAPSHOT',
  'P5-T12_STALE_SNAPSHOT_AFTER_CONCURRENT_DOMAIN_CHANGE',
  () => {
    const repo = createSeededTestRepo();
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    const movedOutEpc = loc.expectedEpcs[0];

    // Move movedOutEpc to LOC-A-R1-S1-B2 via real P3 AFTER stocktake snapshot was captured
    const p3Validation = validateScannedBatchForLocationTransfer(
      repo.getSnapshot(),
      {
        rawEpcCodes: [movedOutEpc.epcCode],
        activeWarehouseId: 'WH-A',
        destinationLocationId: 'LOC-A-R1-S1-B2',
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
      }
    );
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-FOR-P5-STALE',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Validation.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true);

    // Scan remaining expected EPCs at Bin 1 (omitting movedOutEpc)
    const remainingCodes = loc.expectedEpcs
      .filter((e) => e.epcId !== movedOutEpc.epcId)
      .map((e) => e.epcCode);
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      remainingCodes
    );

    // Must generate STALE_SNAPSHOT_REVIEW instead of false POTENTIAL_MARK_LOST
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.epcId === movedOutEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
      ),
      true
    );
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.epcId === movedOutEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
      ),
      false
    );
    assert.ok(analysis.staleWarnings.length > 0);
  }
);

// ============================================================================
// 13. REAL P3 -> P5 CROSS-MODULE INTEGRATION
// ============================================================================
runTest(
  'P5_CROSS_MODULE_INTEGRATION',
  'P5-T13_P3_TO_P5_REAL_CROSS_MODULE_INTEGRATION',
  () => {
    const repo = createSeededTestRepo();
    const initialSnap = repo.getSnapshot();

    const sourceEpc = initialSnap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === 'ACTIVE' &&
        e.locationId === 'LOC-A-R1-S1-B1'
    );
    assert.ok(sourceEpc);

    // Step 1: Move EPC to LOC-A-R3-S2-B1 via real P3
    const p3Batch = validateScannedBatchForLocationTransfer(initialSnap, {
      rawEpcCodes: [sourceEpc.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-FOR-P5-E2E',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true);

    // Step 2: Create P5 stocktake on LOC-A-R3-S2-B1 -> snapshot MUST contain moved EPC
    const p5Create = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R3-S2-B1'],
    });
    assert.equal(p5Create.success, true);
    const doc = p5Create.document!;
    const loc = doc.selectedLocations[0];
    assert.ok(loc.expectedEpcs.some((e) => e.epcId === sourceEpc.id));

    // Step 3: Scan all expected EPCs -> 100% MATCHED
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    assert.ok(analysis.matchedEpcIds.includes(sourceEpc.id));
    assert.equal(analysis.missingEpcIds.length, 0);
    assert.equal(analysis.excessEpcIds.length, 0);

    confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });
    const completed = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(completed.success, true);
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.id === sourceEpc.id)?.locationId,
      'LOC-A-R3-S2-B1'
    );
  }
);

// ============================================================================
// 14. COMPLETION IDEMPOTENCY, CONTROLLED FAILURE ROLLBACK & MUTATION BOUNDARY
// ============================================================================
runTest(
  'P5_TRANSACTION_INTEGRITY',
  'P5-T14_COMPLETE_IDEMPOTENCY_FAILURE_ROLLBACK_AND_MUTATION_BOUNDARY',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];

    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });

    // Controlled completion failure preserves DRAFT
    const failedComplete = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      injectFailureReason: 'Simulated completion failure',
    });
    assert.equal(failedComplete.success, false);
    const afterFailDoc = repo
      .getSnapshot()
      .stocktakeDocuments.filter(isStocktakeDocument)
      .find((d) => d.id === doc.id);
    assert.equal(afterFailDoc?.status, StocktakeStatus.DRAFT);

    // Succeed completion
    const firstComplete = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      completedAt: '2026-05-01T10:00:00.000Z',
    });
    assert.equal(firstComplete.success, true);
    assert.equal(firstComplete.alreadyCompleted, false);

    // Repeat completion call -> idempotent, completedAt unchanged
    const repeatComplete = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      completedAt: '2026-05-01T12:00:00.000Z',
    });
    assert.equal(repeatComplete.success, true);
    assert.equal(repeatComplete.alreadyCompleted, true);
    assert.equal(
      repeatComplete.document?.completedAt,
      '2026-05-01T10:00:00.000Z'
    );

    // Strict mutation boundary verified
    assert.equal(captureNonStocktakeFingerprint(repo), beforeFingerprint);
  }
);

// ============================================================================
// 15. LIST FILTERING, SEARCH, TABS, DATE VALIDATION & WAREHOUSE ISOLATION
// ============================================================================
runTest(
  'P5_LIST_AND_SELECTORS',
  'P5-T15_LIST_FILTERING_SEARCH_TABS_DATE_VALIDATION_AND_WAREHOUSE_ISOLATION',
  () => {
    const repo = createSeededTestRepo();

    const docA1 = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
      createdAt: '2026-04-28T08:00:00.000Z',
    }).document!;

    const docA2 = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B2'],
      createdAt: '2026-04-29T09:00:00.000Z',
    }).document!;

    const docB1 = createStocktakeDocument(repo, {
      warehouseId: 'WH-B',
      selectedLocationIds: ['LOC-B-R1-S1-B1'],
      createdAt: '2026-04-29T10:00:00.000Z',
    }).document!;

    // Complete docA1
    const a1Loc = docA1.selectedLocations[0];
    const a1Analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      docA1,
      a1Loc,
      a1Loc.expectedEpcs.map((e) => e.epcCode)
    );
    confirmStocktakeLocation(repo, {
      stocktakeId: docA1.id,
      warehouseId: 'WH-A',
      locationId: a1Loc.locationId,
      analysis: a1Analysis,
    });
    completeStocktakeDocument(repo, {
      stocktakeId: docA1.id,
      warehouseId: 'WH-A',
    });

    const snap = repo.getSnapshot();
    const allDocs = snap.stocktakeDocuments.filter(isStocktakeDocument);

    // Strict warehouse isolation
    const listA = filterStocktakeDocuments(allDocs, {
      activeWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'ALL',
      filters: EMPTY_STOCKTAKE_FILTERS,
    });
    assert.equal(listA.allCount, 2);
    assert.equal(listA.draftCount, 1);
    assert.equal(listA.confirmedCount, 1);
    assert.equal(
      listA.items.some((d) => d.id === docB1.id),
      false
    );

    // CONFIRMED tab ("Đã xác nhận") maps to COMPLETED
    const confirmedTabA = filterStocktakeDocuments(allDocs, {
      activeWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'CONFIRMED',
      filters: EMPTY_STOCKTAKE_FILTERS,
    });
    assert.equal(confirmedTabA.items.length, 1);
    assert.equal(confirmedTabA.items[0].id, docA1.id);

    // Accent-insensitive search by location path ("Ô 1.2")
    const searchB2 = filterStocktakeDocuments(allDocs, {
      activeWarehouseId: 'WH-A',
      searchQuery: 'o 1.2',
      statusTab: 'ALL',
      filters: EMPTY_STOCKTAKE_FILTERS,
    });
    assert.equal(searchB2.items.length, 1);
    assert.equal(searchB2.items[0].id, docA2.id);

    // Invalid date range validation
    const dateErr = validateStocktakeFilterDateRange({
      ...EMPTY_STOCKTAKE_FILTERS,
      createdFrom: '2026-05-10',
      createdTo: '2026-05-01',
    });
    assert.ok(dateErr);

    // List card metrics for completed doc match SKU counts
    const completedA1 = allDocs.find((d) => d.id === docA1.id)!;
    const metrics = getStocktakeListCardMetrics(snap, completedA1);
    assert.equal(metrics.confirmedLocationCount, 1);
    assert.equal(metrics.totalLocationCount, 1);
    assert.ok(metrics.matchedSkuCount > 0);
    assert.equal(metrics.shortageSkuCount, 0);
    assert.equal(metrics.excessSkuCount, 0);
  }
);

// ============================================================================
// 16. NAVIGATION GUARDS & RELOAD PERSISTENCE
// ============================================================================
runTest(
  'P5_GUARDS_AND_PERSISTENCE',
  'P5-T16_NAVIGATION_GUARDS_AND_RELOAD_PERSISTENCE',
  () => {
    // Guard blocks leaving scanner with pending scan attempt
    const blockScan = evaluateStocktakeNavigationGuard({
      fromPath: P5_ROUTE_PATHS.SCANNER,
      toPath: P5_ROUTE_PATHS.DETAIL,
      hasPendingScanAttempt: true,
      hasUnconfirmedAnalysis: false,
    });
    assert.equal(blockScan.blocked, true);
    assert.equal(blockScan.reason, 'P5_PENDING_SCAN_ATTEMPT');

    // Guard allows results -> epc-detail without warning
    const allowEpcDetail = evaluateStocktakeNavigationGuard({
      fromPath: P5_ROUTE_PATHS.RESULTS,
      toPath: P5_ROUTE_PATHS.EPC_DETAIL,
      hasPendingScanAttempt: false,
      hasUnconfirmedAnalysis: true,
    });
    assert.equal(allowEpcDetail.blocked, false);

    // Guard blocks leaving results -> detail with unconfirmed analysis
    const blockUnconfirmed = evaluateStocktakeNavigationGuard({
      fromPath: P5_ROUTE_PATHS.RESULTS,
      toPath: P5_ROUTE_PATHS.DETAIL,
      hasPendingScanAttempt: false,
      hasUnconfirmedAnalysis: true,
    });
    assert.equal(blockUnconfirmed.blocked, true);
    assert.equal(blockUnconfirmed.reason, 'P5_UNCONFIRMED_ANALYSIS');

    // Reload persistence via shared InMemoryStorage
    const sharedStorage = new InMemoryStorage();
    const repo1 = createSeededTestRepo(sharedStorage);
    const created = createStocktakeDocument(repo1, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;

    const repo2 = new MockDomainRepository({ storage: sharedStorage });
    const reloaded = repo2
      .getSnapshot()
      .stocktakeDocuments.filter(isStocktakeDocument)
      .find((d) => d.id === created.id);
    assert.ok(reloaded);
    assert.equal(reloaded.documentCode, created.documentCode);
    assert.equal(
      reloaded.selectedLocations[0].expectedEpcs.length,
      created.selectedLocations[0].expectedEpcs.length
    );
  }
);

// ============================================================================
// 17. DYNAMIC 14-SCENARIO FIXTURE PROVIDER (ZERO MUTATION)
// ============================================================================
runTest(
  'P5_FIXTURE_PROVIDER',
  'P5-T17_DYNAMIC_FIXTURE_PROVIDER_14_SCENARIOS',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1', 'LOC-A-R1-S1-B2'],
    }).document!;

    const scenarios = buildP5ScanScenarios(repo.getSnapshot(), {
      activeWarehouseId: 'WH-A',
      document: doc,
      locationEntry: doc.selectedLocations[0],
    });
    assert.equal(scenarios.length, 14);
    const ids = new Set(scenarios.map((s) => s.id));
    assert.equal(ids.size, 14);
    assert.ok(ids.has(P5ScanScenarioId.P5_ALL_EXPECTED));
    assert.ok(ids.has(P5ScanScenarioId.P5_ANALYSIS_FAILURE));
    assert.equal(captureNonStocktakeFingerprint(repo), beforeFingerprint);
  }
);

// ============================================================================
// 18. ROUTES, REGISTRY, PHASE 04 BASELINE & 35-NODE TRACEABILITY
// ============================================================================
runTest(
  'P5_TRACEABILITY_AND_BASELINE',
  'P5-T18_ROUTES_REGISTRY_PHASE_04_BASELINE_AND_35_NODE_TRACEABILITY',
  () => {
    // Foundation /stocktakes entry preserved
    assert.equal(ROUTE_REGISTRY['/stocktakes'].routeId, P5_ROUTE_IDS.LIST);
    assert.equal(ROUTE_REGISTRY['/stocktakes'].moduleId, 'P5');

    // 7 extended child routes registered cleanly
    const p5Extended = listExtendedModuleRoutes().filter(
      (r) => r.moduleId === 'P5'
    );
    assert.equal(p5Extended.length, 7);
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P5_ROUTE_PATHS.CREATE).routeId,
      P5_ROUTE_IDS.CREATE
    );
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P5_ROUTE_PATHS.SUMMARY)
        .routeId,
      P5_ROUTE_IDS.SUMMARY
    );

    // MODULE_REGISTRY & permanent Foundation invariants (resilient across subsequent incremental phases)
    assert.equal(
      MODULE_REGISTRY.P5.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(MODULE_REGISTRY.P5.sourceNodeIds.length, 35);
    assert.equal(
      MODULE_REGISTRY.P6.implementationStatus,
      ModuleImplementationStatus.DISABLED_CANCELLED
    );
    assert.equal(
      MODULE_REGISTRY.NEW_EPC_HISTORY.implementationStatus,
      ModuleImplementationStatus.OUT_OF_SCOPE
    );
    const permanentCheck = verifyPermanentFoundationInvariants();
    assert.equal(permanentCheck.allPassed, true);

    // Traceability registry: 35 source frames, 32 decisions, 20 unresolved production rules, 29/04 override active
    assert.equal(P5_FIGMA_SOURCE_META.hasUpdate2904Override, true);
    assert.equal(P5_FIGMA_SOURCE_META.totalTopLevelFrames, 35);
    assert.equal(P5_SOURCE_NODE_REGISTRY.length, 35);
    assert.equal(P5_PROTOTYPE_DECISIONS.length, 32);
    assert.equal(P5_UNRESOLVED_PRODUCTION_RULES.length, 20);
  }
);

// ============================================================================
// 19. PHASE 04 R1.1 BUSINESS INTEGRITY ACCEPTANCE TESTS (P5-F01..P5-F04 / AC-01..AC-11)
// ============================================================================
runTest(
  'P5_R11_STALE_CORRECTION_INTENT',
  'P5-R11-AC01_STALE_MISSING_MOVED_BY_P3_BEFORE_CONFIRM',
  () => {
    const repo = createSeededTestRepo();
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    assert.equal(created.success, true);
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    assert.ok(loc.expectedEpcs.length >= 2);
    const targetEpc = loc.expectedEpcs[0];
    const originalSnapshotJson = JSON.stringify(loc.expectedEpcs);

    // Scan Ô 1.1 omitting targetEpc -> initial analysis proposes POTENTIAL_MARK_LOST
    const scannedCodes = loc.expectedEpcs
      .filter((e) => e.epcId !== targetEpc.epcId)
      .map((e) => e.epcCode);
    const initialAnalysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      scannedCodes
    );
    assert.equal(
      initialAnalysis.correctionIntents.some(
        (i) =>
          i.epcId === targetEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
      ),
      true
    );

    // Move targetEpc to Ô 1.2 via actual P3 AFTER analysis and BEFORE confirm
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [targetEpc.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-R11-AC01',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true);

    const fingerprintAfterP3 = captureNonStocktakeFingerprint(repo);

    // Confirm Ô 1.1 -> must revalidate against live domain and drop stale POTENTIAL_MARK_LOST
    const confirmRes = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis: initialAnalysis,
    });
    assert.equal(confirmRes.success, true);
    const confirmedDoc = confirmRes.document!;
    const confirmedLoc = confirmedDoc.selectedLocations[0];
    const confirmedResult = confirmedLoc.confirmedResult!;

    // Snapshot & original observation evidence strictly preserved
    assert.equal(JSON.stringify(confirmedLoc.expectedEpcs), originalSnapshotJson);
    assert.deepEqual(confirmedResult.rawObservedEpcCodes, scannedCodes);

    // Zero stale POTENTIAL_MARK_LOST; replaced by STALE_SNAPSHOT_REVIEW everywhere
    assert.equal(
      confirmedResult.correctionIntents.some(
        (i) =>
          i.epcId === targetEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
      ),
      false
    );
    assert.equal(
      confirmedResult.correctionIntents.some(
        (i) =>
          i.epcId === targetEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
      ),
      true
    );
    assert.equal(
      confirmedDoc.correctionIntents.some(
        (i) =>
          i.epcId === targetEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
      ),
      false
    );
    assert.equal(
      confirmedDoc.correctionIntents.some(
        (i) =>
          i.epcId === targetEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
      ),
      true
    );

    const affectedGroup = confirmedResult.skuGroups.find(
      (g) => g.skuId === targetEpc.skuId
    );
    assert.ok(affectedGroup);
    assert.equal(affectedGroup.pendingMarkLostCount, 0);
    assert.equal(affectedGroup.staleStateMissingCount, 1);
    assert.ok(confirmedResult.staleWarnings.length > 0);

    // Zero P5 mutation to master EPC/location/inventory
    const masterEpc = repo
      .getSnapshot()
      .epcs.find((e) => e.id === targetEpc.epcId);
    assert.equal(masterEpc?.lifecycleState, 'ACTIVE');
    assert.equal(masterEpc?.locationId, 'LOC-A-R1-S1-B2');
    assert.equal(captureNonStocktakeFingerprint(repo), fingerprintAfterP3);
  }
);

runTest(
  'P5_R11_STALE_CORRECTION_INTENT',
  'P5-R11-AC02_STALE_MISSING_MOVED_AFTER_CONFIRM_AND_ACCEPTED_SOLD_BLOCKS_COMPLETE',
  () => {
    const repo = createSeededTestRepo();
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    });
    const doc = created.document!;
    const loc = doc.selectedLocations[0];
    assert.ok(loc.expectedEpcs.length >= 2);
    const missingEpc = loc.expectedEpcs[0];
    const scannedEpc = loc.expectedEpcs[1];

    // Confirm Ô 1.1 BEFORE P3 move -> confirmedResult initially holds POTENTIAL_MARK_LOST
    const scannedCodes = loc.expectedEpcs
      .filter((e) => e.epcId !== missingEpc.epcId)
      .map((e) => e.epcCode);
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      scannedCodes
    );
    const confirmed = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });
    assert.equal(confirmed.success, true);
    assert.equal(
      confirmed.document!.correctionIntents.some(
        (i) =>
          i.epcId === missingEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
      ),
      true
    );

    // Move missingEpc to Ô 1.2 via actual P3 AFTER location confirm and BEFORE complete
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [missingEpc.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-R11-AC02',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true);

    const fingerprintAfterP3 = captureNonStocktakeFingerprint(repo);

    // Complete stocktake -> must atomically revalidate confirmedResult, doc.correctionIntents & finalSummary
    const completed = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(completed.success, true);
    const doneDoc = completed.document!;
    const doneConfirmedResult = doneDoc.selectedLocations[0].confirmedResult!;
    const doneSummary = doneDoc.finalSummary!;

    // Consistent across Location confirmedResult, Document correctionIntents, and finalSummary SKU groups
    assert.equal(
      doneConfirmedResult.correctionIntents.some(
        (i) =>
          i.epcId === missingEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
      ),
      false
    );
    assert.equal(
      doneConfirmedResult.correctionIntents.some(
        (i) =>
          i.epcId === missingEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
      ),
      true
    );
    assert.equal(
      doneDoc.correctionIntents.some(
        (i) =>
          i.epcId === missingEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
      ),
      false
    );
    assert.equal(
      doneDoc.correctionIntents.some(
        (i) =>
          i.epcId === missingEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
      ),
      true
    );

    const summaryGroup = doneSummary.locationBreakdowns[0].discrepancyGroups.find(
      (g) => g.skuId === missingEpc.skuId
    );
    assert.ok(summaryGroup);
    assert.equal(summaryGroup.pendingMarkLostCount, 0);
    assert.equal(summaryGroup.staleStateMissingCount, 1);
    assert.equal(captureNonStocktakeFingerprint(repo), fingerprintAfterP3);

    // Part B: If an ACCEPTED observed EPC becomes SOLD after confirm -> completion MUST be BLOCKED
    const doc2 = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc2 = doc2.selectedLocations[0];
    const analysis2 = analyzeLocationObservation(
      repo.getSnapshot(),
      doc2,
      loc2,
      loc2.expectedEpcs.map((e) => e.epcCode)
    );
    const confirm2 = confirmStocktakeLocation(repo, {
      stocktakeId: doc2.id,
      warehouseId: 'WH-A',
      locationId: loc2.locationId,
      analysis: analysis2,
    });
    assert.equal(confirm2.success, true);

    // External sale mutates accepted scannedEpc to SOLD before complete
    repo.commitDomainUpdateWithResult((draft) => {
      const target = draft.epcs.find((e) => e.id === scannedEpc.epcId);
      assert.ok(target);
      target.lifecycleState = 'SOLD';
      target.locationId = null;
      return draft;
    });

    const latestDoc2 = repo
      .getSnapshot()
      .stocktakeDocuments.filter(isStocktakeDocument)
      .find((d) => d.id === doc2.id)!;
    const compGuard = evaluateDocumentCompletionEligibility(
      repo.getSnapshot(),
      latestDoc2,
      'WH-A'
    );
    assert.equal(compGuard.allowed, false);
    assert.ok((compGuard.blockingInconsistencies?.length ?? 0) > 0);

    const blockedComplete = completeStocktakeDocument(repo, {
      stocktakeId: doc2.id,
      warehouseId: 'WH-A',
    });
    assert.equal(blockedComplete.success, false);
  }
);

runTest(
  'P5_R11_EXPECTED_IDENTITY_VS_CURRENT_STATE',
  'P5-R11-AC03_EXPECTED_IDENTITY_MOVED_BY_P3_SCANNED_AT_OLD_BIN',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    const movedEpc = loc.expectedEpcs[0];

    // Move movedEpc to Ô 1.2 via P3 AFTER Snapshot
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [movedEpc.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-R11-AC03',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true);

    const fingerprintAfterP3 = captureNonStocktakeFingerprint(repo);

    // Scan movedEpc (plus other expected EPCs) physically back at Ô 1.1
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );

    // Identity match preserved (not false missing + excess)
    assert.equal(analysis.matchedEpcIds.includes(movedEpc.epcId), true);
    assert.equal(analysis.missingEpcIds.includes(movedEpc.epcId), false);
    assert.equal(analysis.excessEpcIds.includes(movedEpc.epcId), false);

    // Current-state inconsistency explicitly recorded & surfaced
    const obs = analysis.observedEpcs.find((o) => o.epcId === movedEpc.epcId);
    assert.ok(obs);
    assert.equal(obs.matchesExpectedSnapshot, true);
    assert.equal(obs.currentStateInconsistent, true);
    assert.ok(obs.currentStateWarning);
    assert.ok(analysis.staleWarnings.length > 0);

    const group = analysis.skuGroups.find((g) => g.skuId === movedEpc.skuId);
    assert.ok(group);
    assert.equal(group.staleStateMatchedCount, 1);

    // Strictly ONE coherent intent for movedEpc (POTENTIAL_LOCATION_CORRECTION)
    const epcIntents = analysis.correctionIntents.filter(
      (i) => i.epcId === movedEpc.epcId
    );
    assert.equal(epcIntents.length, 1);
    assert.equal(
      epcIntents[0].intentType,
      StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION
    );
    assert.equal(
      epcIntents[0].disposition,
      StocktakeCorrectionIntentDisposition.PENDING_BUSINESS_AUTHORITY
    );

    // Confirm & complete — zero auto-adjustment of master location
    assert.equal(
      confirmStocktakeLocation(repo, {
        stocktakeId: doc.id,
        warehouseId: 'WH-A',
        locationId: loc.locationId,
        analysis,
      }).success,
      true
    );
    assert.equal(
      completeStocktakeDocument(repo, {
        stocktakeId: doc.id,
        warehouseId: 'WH-A',
      }).success,
      true
    );
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.id === movedEpc.epcId)?.locationId,
      'LOC-A-R1-S1-B2'
    );
    assert.equal(captureNonStocktakeFingerprint(repo), fingerprintAfterP3);
  }
);

runTest(
  'P5_R11_EXPECTED_IDENTITY_VS_CURRENT_STATE',
  'P5-R11-AC04_EXPECTED_IDENTITY_OTHER_WAREHOUSE_UNASSIGNED_AND_LIFECYCLE_CHANGE',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    assert.ok(loc.expectedEpcs.length >= 2);

    // Scenario A: Expected EPC moved to WH-B
    const epcA = loc.expectedEpcs[0];
    const epcB = loc.expectedEpcs[1];
    repo.commitDomainUpdateWithResult((draft) => {
      const a = draft.epcs.find((e) => e.id === epcA.epcId)!;
      a.warehouseId = 'WH-B';
      a.locationId = 'LOC-B-R1-S1-B1';
      const b = draft.epcs.find((e) => e.id === epcB.epcId)!;
      b.locationId = null;
      return draft;
    });

    const fp1 = captureNonStocktakeFingerprint(repo);
    const analysis1 = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    assert.equal(analysis1.matchedEpcIds.includes(epcA.epcId), true);
    assert.equal(analysis1.matchedEpcIds.includes(epcB.epcId), true);

    const intentsA = analysis1.correctionIntents.filter(
      (i) => i.epcId === epcA.epcId
    );
    const intentsB = analysis1.correctionIntents.filter(
      (i) => i.epcId === epcB.epcId
    );
    assert.equal(intentsA.length, 1);
    assert.equal(
      intentsA[0].intentType,
      StocktakeCorrectionIntentType.POTENTIAL_HIDDEN_TRANSFER
    );
    assert.equal(intentsB.length, 1);
    assert.equal(
      intentsB[0].intentType,
      StocktakeCorrectionIntentType.POTENTIAL_LOCATION_ASSIGNMENT
    );
    assert.equal(captureNonStocktakeFingerprint(repo), fp1);

    // Scenario B: Expected EPC changed to LOST (epcA) and SOLD (epcB)
    repo.commitDomainUpdateWithResult((draft) => {
      const a = draft.epcs.find((e) => e.id === epcA.epcId)!;
      a.warehouseId = 'WH-A';
      a.locationId = 'LOC-A-R1-S1-B1';
      a.lifecycleState = 'LOST';
      const b = draft.epcs.find((e) => e.id === epcB.epcId)!;
      b.lifecycleState = 'SOLD';
      b.locationId = null;
      return draft;
    });

    const fp2 = captureNonStocktakeFingerprint(repo);
    const analysis2 = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    // LOST expected EPC -> matched + single POTENTIAL_LOST_RECOVERY intent
    assert.equal(analysis2.matchedEpcIds.includes(epcA.epcId), true);
    const lostIntentsA = analysis2.correctionIntents.filter(
      (i) => i.epcId === epcA.epcId
    );
    assert.equal(lostIntentsA.length, 1);
    assert.equal(
      lostIntentsA[0].intentType,
      StocktakeCorrectionIntentType.POTENTIAL_LOST_RECOVERY
    );

    // SOLD expected EPC -> INVALID_SOLD (blocks confirm), zero POTENTIAL_MARK_LOST, single STALE_SNAPSHOT_REVIEW
    const obsB = analysis2.observedEpcs.find((o) => o.epcId === epcB.epcId);
    assert.equal(obsB?.outcome, StocktakeEpcValidationOutcome.INVALID_SOLD);
    assert.equal(analysis2.invalidEpcCodes.includes(epcB.epcCode), true);
    const soldIntentsB = analysis2.correctionIntents.filter(
      (i) => i.epcId === epcB.epcId
    );
    assert.equal(soldIntentsB.length, 1);
    assert.equal(
      soldIntentsB[0].intentType,
      StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
    );

    // Live revalidation maintains exact same invariant and zero master mutations
    const reval2 = revalidateLocationAnalysisAgainstCurrentDomain(
      repo.getSnapshot(),
      doc,
      loc,
      analysis2
    );
    assert.equal(
      reval2.correctionIntents.filter((i) => i.epcId === epcA.epcId).length,
      1
    );
    assert.equal(
      reval2.correctionIntents.filter((i) => i.epcId === epcB.epcId).length,
      1
    );
    assert.equal(captureNonStocktakeFingerprint(repo), fp2);
  }
);

runTest(
  'P5_R11_INVALID_ONLY_EMPTY_CONFIRMATION',
  'P5-R11-AC05_INVALID_ONLY_SCAN_REMOVAL_REQUIRES_EXPLICIT_CONFIRMATION',
  () => {
    const repo = createSeededTestRepo();
    const beforeFingerprint = captureNonStocktakeFingerprint(repo);
    const snap = repo.getSnapshot();

    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD');
    assert.ok(soldEpc);

    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    assert.ok(loc.expectedEpcs.length > 0);

    // Scan ONLY invalid EPC(s)
    const invalidOnly = analyzeLocationObservation(snap, doc, loc, [
      soldEpc.epcCode,
      'EPC-UNKNOWN-R11-ONLY',
    ]);
    assert.equal(invalidOnly.invalidEpcCodes.length, 2);
    assert.equal(invalidOnly.acceptedEpcIds.length, 0);

    // Remove all invalid EPCs -> MUST NOT auto-set isZeroCaptureConfirmed = true
    const afterRemoval = removeInvalidObservationsFromAnalysis(
      snap,
      doc,
      loc,
      invalidOnly,
      invalidOnly.invalidEpcCodes
    );
    assert.equal(afterRemoval.rawObservedEpcCodes.length, 0);
    assert.equal(afterRemoval.invalidEpcCodes.length, 0);
    assert.equal(afterRemoval.isZeroCaptureConfirmed, false);
    assert.equal(afterRemoval.hadInvalidOnlyRemoval, true);
    assert.equal(afterRemoval.emptyAfterInvalidRemovalConfirmed, false);

    // Eligibility requires explicit Case B confirmation
    const guardBefore = evaluateLocationConfirmationEligibility(
      snap,
      doc,
      loc.locationId,
      'WH-A',
      afterRemoval
    );
    assert.equal(guardBefore.allowed, false);
    assert.equal(guardBefore.requiresEmptyAfterInvalidConfirmation, true);

    // Direct confirm without explicit confirmation flag MUST FAIL
    const unconfirmedAttempt = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis: afterRemoval,
    });
    assert.equal(unconfirmedAttempt.success, false);

    // Explicit user confirmation succeeds -> records all expected missing, never auto-marks LOST
    const confirmedAttempt = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis: afterRemoval,
      confirmEmptyAfterInvalidRemoval: true,
    });
    assert.equal(confirmedAttempt.success, true);
    const savedResult =
      confirmedAttempt.document!.selectedLocations[0].confirmedResult!;
    assert.equal(savedResult.emptyAfterInvalidRemovalConfirmed, true);
    assert.equal(savedResult.isZeroCaptureConfirmed, false);
    assert.equal(savedResult.missingEpcIds.length, loc.expectedEpcs.length);

    // All expected EPCs remain ACTIVE in master data
    const afterSnap = repo.getSnapshot();
    for (const exp of loc.expectedEpcs) {
      assert.equal(
        afterSnap.epcs.find((e) => e.id === exp.epcId)?.lifecycleState,
        'ACTIVE'
      );
    }
    assert.equal(captureNonStocktakeFingerprint(repo), beforeFingerprint);
  }
);

runTest(
  'P5_R11_INVALID_ONLY_EMPTY_CONFIRMATION',
  'P5-R11-AC06_EXPLICIT_ZERO_CAPTURE_STILL_WORKS',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];

    const zeroConfirmed = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      [],
      { isZeroCaptureConfirmed: true }
    );
    assert.equal(zeroConfirmed.isZeroCaptureConfirmed, true);
    assert.equal(zeroConfirmed.hadInvalidOnlyRemoval, false);

    const guard = evaluateLocationConfirmationEligibility(
      repo.getSnapshot(),
      doc,
      loc.locationId,
      'WH-A',
      zeroConfirmed
    );
    assert.equal(guard.allowed, true);
    assert.equal(Boolean(guard.requiresEmptyAfterInvalidConfirmation), false);

    const res = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis: zeroConfirmed,
    });
    assert.equal(res.success, true);
  }
);

runTest(
  'P5_R11_SNAPSHOT_INTEGRITY_GUARD',
  'P5-R11-AC07_SNAPSHOT_INTEGRITY_BLOCKS_AFFECTED_BIN_AND_COMPLETION_NOT_CLEAN_BIN',
  () => {
    const repo = createSeededTestRepo();

    // Introduce aggregate InventoryRecord mismatch ONLY on LOC-A-R1-S1-B1 (leave LOC-A-R1-S1-B2 clean)
    const snapBefore = repo.getSnapshot();
    const b1Epc = snapBefore.epcs.find(
      (e) => e.locationId === 'LOC-A-R1-S1-B1' && e.lifecycleState === 'ACTIVE'
    );
    assert.ok(b1Epc);
    repo.commitDomainUpdateWithResult((draft) => {
      const inv = draft.inventoryRecords.find(
        (r) =>
          r.warehouseId === 'WH-A' &&
          r.locationId === 'LOC-A-R1-S1-B1' &&
          r.skuId === b1Epc.skuId
      );
      if (inv) {
        inv.quantity += 3;
      } else {
        draft.inventoryRecords.push({
          warehouseId: 'WH-A',
          locationId: 'LOC-A-R1-S1-B1',
          skuId: b1Epc.skuId,
          quantity: 99,
        });
      }
      return draft;
    });

    const fingerprintAfterMismatch = captureNonStocktakeFingerprint(repo);

    // Create multi-location stocktake covering both affected B1 and clean B2
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1', 'LOC-A-R1-S1-B2'],
    });
    assert.equal(created.success, true);
    const doc = created.document!;
    const locB1 = doc.selectedLocations.find(
      (l) => l.locationId === 'LOC-A-R1-S1-B1'
    )!;
    const locB2 = doc.selectedLocations.find(
      (l) => l.locationId === 'LOC-A-R1-S1-B2'
    )!;

    // Affected B1 records integrity issue with SKU & quantities; NO fake EPCs fabricated
    assert.ok(locB1.snapshotIntegrityIssues.length >= 1);
    const issue = locB1.snapshotIntegrityIssues.find(
      (i) => i.skuId === b1Epc.skuId
    );
    assert.ok(issue);
    assert.equal(issue.locationId, 'LOC-A-R1-S1-B1');
    assert.ok(issue.aggregateInventoryQuantity > issue.expectedEpcCount);
    assert.equal(
      locB1.expectedEpcs.filter((e) => e.skuId === b1Epc.skuId).length,
      issue.expectedEpcCount
    );

    // Clean B2 has 0 integrity issues and CAN still be confirmed cleanly (not unfairly locked!)
    assert.equal(locB2.snapshotIntegrityIssues.length, 0);
    const b2Analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      locB2,
      locB2.expectedEpcs.map((e) => e.epcCode),
      { isZeroCaptureConfirmed: locB2.expectedEpcs.length === 0 }
    );
    const b2Confirm = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: locB2.locationId,
      analysis: b2Analysis,
    });
    assert.equal(b2Confirm.success, true);

    // Affected B1 confirmation is BLOCKED
    const b1Analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      b2Confirm.document!,
      locB1,
      locB1.expectedEpcs.map((e) => e.epcCode)
    );
    const b1Guard = evaluateLocationConfirmationEligibility(
      repo.getSnapshot(),
      b2Confirm.document!,
      locB1.locationId,
      'WH-A',
      b1Analysis
    );
    assert.equal(b1Guard.allowed, false);
    assert.ok((b1Guard.snapshotIntegrityIssues?.length ?? 0) >= 1);

    const b1Confirm = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: locB1.locationId,
      analysis: b1Analysis,
    });
    assert.equal(b1Confirm.success, false);

    // Document completion is BLOCKED while unresolved integrity issues exist
    const compGuard = evaluateDocumentCompletionEligibility(
      repo.getSnapshot(),
      b2Confirm.document!,
      'WH-A'
    );
    assert.equal(compGuard.allowed, false);

    const compAttempt = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(compAttempt.success, false);

    // Zero inventory mutation or fabricated EPCs
    assert.equal(
      captureNonStocktakeFingerprint(repo),
      fingerprintAfterMismatch
    );
  }
);

runTest(
  'P5_R11_MULTI_LOCATION_FROZEN_AND_MUTATION_BOUNDARY',
  'P5-R11-AC08_AC09_AC10_MULTI_LOCATION_FROZEN_COMPLETED_AND_ZERO_MUTATION',
  () => {
    const repo = createSeededTestRepo();
    const initialFingerprint = captureNonStocktakeFingerprint(repo);

    // AC-08: Multi-location misplaced EPC still suppresses false POTENTIAL_MARK_LOST
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1', 'LOC-A-R1-S1-B2'],
    });
    let doc = created.document!;
    const bin1 = doc.selectedLocations[0];
    const bin2 = doc.selectedLocations[1];
    const misplaced = bin1.expectedEpcs[0];

    const a1 = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      bin1,
      bin1.expectedEpcs
        .filter((e) => e.epcId !== misplaced.epcId)
        .map((e) => e.epcCode)
    );
    doc = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: bin1.locationId,
      analysis: a1,
    }).document!;

    const a2 = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      bin2,
      [...bin2.expectedEpcs.map((e) => e.epcCode), misplaced.epcCode]
    );
    doc = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: bin2.locationId,
      analysis: a2,
    }).document!;

    const completedRes = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(completedRes.success, true);
    const completedDoc = completedRes.document!;
    assert.equal(
      completedDoc.correctionIntents.some(
        (i) =>
          i.epcId === misplaced.epcId &&
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST
      ),
      false
    );
    assert.equal(
      completedDoc.correctionIntents.some(
        (i) =>
          i.epcId === misplaced.epcId &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION
      ),
      true
    );

    // AC-10: Zero master data mutations by P5
    assert.equal(captureNonStocktakeFingerprint(repo), initialFingerprint);

    // AC-09: Subsequent P3 move MUST NOT mutate or alter already-COMPLETED stocktake
    const frozenSummaryJson = JSON.stringify(completedDoc.finalSummary);
    const frozenIntentsJson = JSON.stringify(completedDoc.correctionIntents);

    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [misplaced.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-R11-AC09-POST-COMPLETE',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true);

    const persistedCompleted = repo
      .getSnapshot()
      .stocktakeDocuments.filter(isStocktakeDocument)
      .find((d) => d.id === completedDoc.id)!;
    assert.equal(
      JSON.stringify(persistedCompleted.finalSummary),
      frozenSummaryJson
    );
    assert.equal(
      JSON.stringify(persistedCompleted.correctionIntents),
      frozenIntentsJson
    );

    // Re-running reconcile or completeStocktakeDocument on already-COMPLETED doc preserves frozen snapshot
    const recomputed = reconcileDocumentAcrossLocations(
      repo.getSnapshot(),
      persistedCompleted
    );
    assert.equal(
      JSON.stringify(recomputed.reconciledCorrectionIntents),
      frozenIntentsJson
    );
    const repeatComplete = completeStocktakeDocument(repo, {
      stocktakeId: completedDoc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(repeatComplete.success, true);
    assert.equal(repeatComplete.alreadyCompleted, true);
    assert.equal(
      JSON.stringify(repeatComplete.document!.finalSummary),
      frozenSummaryJson
    );
  }
);

// ============================================================================
// 20. PHASE 04 R1.2 — P5-F01B POST-OBSERVATION LEGITIMATE MOVEMENT (AC-01..AC-04)
// ============================================================================
runTest(
  'P5_R12_POST_OBSERVATION_MOVEMENT',
  'P5-R12-AC01_VALID_EXPECTED_MOVED_BY_P3_BEFORE_CONFIRM',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    assert.ok(loc.expectedEpcs.length >= 2);
    const movedEpc = loc.expectedEpcs[0];

    // All expected EPCs are ACTIVE and in LOC-A-R1-S1-B1 at observation time
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    assert.equal(analysis.matchedEpcIds.includes(movedEpc.epcId), true);
    assert.equal(analysis.correctionIntents.length, 0);

    // Move legitimately through P3 to LOC-A-R1-S1-B2 BEFORE confirming location
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [movedEpc.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-R12-AC01-BEFORE-CONFIRM',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true);

    const fingerprintAfterP3 = captureNonStocktakeFingerprint(repo);

    // Revalidate and check guard before confirmation
    const reval = revalidateLocationAnalysisAgainstCurrentDomain(
      repo.getSnapshot(),
      doc,
      loc,
      analysis
    );
    assert.equal(reval.matchedEpcIds.includes(movedEpc.epcId), true);
    const obsMoved = reval.observedEpcs.find((o) => o.epcId === movedEpc.epcId)!;
    assert.equal(obsMoved.sourceLocationIdAtObservation, 'LOC-A-R1-S1-B1');
    assert.equal(obsMoved.sourceWarehouseIdAtObservation, 'WH-A');
    assert.equal(obsMoved.currentStateInconsistent, true);
    assert.equal(
      reval.skuGroups.reduce((s, g) => s + (g.staleStateMatchedCount ?? 0), 0),
      1
    );
    assert.ok(reval.staleWarnings.length >= 1);
    assert.ok((reval.postObservationReviewWarnings ?? []).length >= 1);

    const movedIntents = reval.correctionIntents.filter(
      (i) => i.epcId === movedEpc.epcId
    );
    assert.equal(movedIntents.length, 1);
    assert.equal(
      movedIntents[0].intentType,
      StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
    );
    assert.equal(
      reval.correctionIntents.some(
        (i) =>
          i.epcId === movedEpc.epcId &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION
      ),
      false
    );

    const confirmGuard = evaluateLocationConfirmationEligibility(
      repo.getSnapshot(),
      doc,
      loc.locationId,
      'WH-A',
      analysis
    );
    assert.equal(confirmGuard.allowed, true);
    assert.ok((confirmGuard.postObservationReviewWarnings ?? []).length >= 1);

    // Confirm location — must keep STALE_SNAPSHOT_REVIEW and never reverse P3
    const confirmRes = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });
    assert.equal(confirmRes.success, true);
    const confirmedResult =
      confirmRes.document!.selectedLocations[0].confirmedResult!;
    assert.equal(
      confirmedResult.skuGroups.reduce(
        (s, g) => s + (g.staleStateMatchedCount ?? 0),
        0
      ),
      1
    );
    assert.equal(
      confirmedResult.correctionIntents.some(
        (i) =>
          i.epcId === movedEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
      ),
      true
    );
    assert.equal(
      confirmedResult.correctionIntents.some(
        (i) =>
          i.intentType ===
          StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION
      ),
      false
    );
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.id === movedEpc.epcId)?.locationId,
      'LOC-A-R1-S1-B2'
    );
    assert.equal(captureNonStocktakeFingerprint(repo), fingerprintAfterP3);
  }
);

runTest(
  'P5_R12_POST_OBSERVATION_MOVEMENT',
  'P5-R12-AC02_POST_CONFIRM_VALID_EPC_MOVED_BY_P3_BEFORE_COMPLETE',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    assert.ok(loc.expectedEpcs.length >= 2);
    const movedEpc = loc.expectedEpcs[0];
    const secondEpc = loc.expectedEpcs[1];

    // Scan consistently and confirm location first
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    assert.equal(analysis.correctionIntents.length, 0);
    const confirmRes = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: loc.locationId,
      analysis,
    });
    assert.equal(confirmRes.success, true);

    // Actual P3 transfer after confirmation and before completion
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [movedEpc.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-R12-AC02-POST-CONFIRM',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true);

    const fingerprintAfterP3 = captureNonStocktakeFingerprint(repo);

    // Completion eligibility surfaces post-observation review warning without false blocking
    const compGuard = evaluateDocumentCompletionEligibility(
      repo.getSnapshot(),
      confirmRes.document!,
      'WH-A'
    );
    assert.equal(compGuard.allowed, true);
    assert.equal((compGuard.blockingInconsistencies ?? []).length, 0);
    assert.ok((compGuard.postObservationReviewWarnings ?? []).length >= 1);

    // Complete document — MUST emit STALE_SNAPSHOT_REVIEW, ZERO POTENTIAL_LOCATION_CORRECTION
    const completeRes = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(completeRes.success, true);
    const completedDoc = completeRes.document!;
    assert.equal(
      completedDoc.status,
      StocktakeStatus.SUBMITTED_FOR_APPROVAL
    );

    assert.equal(
      completedDoc.correctionIntents.some(
        (i) =>
          i.epcId === movedEpc.epcId &&
          i.intentType === StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
      ),
      true
    );
    assert.equal(
      completedDoc.correctionIntents.some(
        (i) =>
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION ||
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_HIDDEN_TRANSFER ||
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_ASSIGNMENT ||
          i.intentType === StocktakeCorrectionIntentType.POTENTIAL_LOST_RECOVERY
      ),
      false
    );
    assert.equal(
      completedDoc.selectedLocations[0].confirmedResult!.skuGroups.reduce(
        (s, g) => s + (g.staleStateMatchedCount ?? 0),
        0
      ),
      1
    );
    assert.ok(
      (
        completedDoc.selectedLocations[0].confirmedResult!
          .postObservationReviewWarnings ?? []
      ).length >= 1
    );
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.id === movedEpc.epcId)?.locationId,
      'LOC-A-R1-S1-B2'
    );
    assert.equal(captureNonStocktakeFingerprint(repo), fingerprintAfterP3);

    // Verify negative blocking rule still works when an accepted EPC becomes SOLD before completion
    const repo2 = createSeededTestRepo();
    const doc2 = createStocktakeDocument(repo2, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc2 = doc2.selectedLocations[0];
    const analysis2 = analyzeLocationObservation(
      repo2.getSnapshot(),
      doc2,
      loc2,
      loc2.expectedEpcs.map((e) => e.epcCode)
    );
    const confirmedDoc2 = confirmStocktakeLocation(repo2, {
      stocktakeId: doc2.id,
      warehouseId: 'WH-A',
      locationId: loc2.locationId,
      analysis: analysis2,
    }).document!;
    repo2.commitDomainUpdateWithResult((draft) => {
      const soldTarget = draft.epcs.find((e) => e.id === secondEpc.epcId)!;
      soldTarget.lifecycleState = 'SOLD';
      soldTarget.locationId = null;
      return draft;
    });
    const compGuardSold = evaluateDocumentCompletionEligibility(
      repo2.getSnapshot(),
      confirmedDoc2,
      'WH-A'
    );
    assert.equal(compGuardSold.allowed, false);
    assert.ok((compGuardSold.blockingInconsistencies ?? []).length >= 1);
  }
);

runTest(
  'P5_R12_POST_OBSERVATION_MOVEMENT',
  'P5-R12-AC03_PRE_OBSERVATION_INCONSISTENT_EPC_PRESERVES_P5_F02',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    const preMovedEpc = loc.expectedEpcs[0];

    // Move EPC to LOC-A-R1-S1-B2 BEFORE physical scan (inconsistent at observation time = Case A)
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [preMovedEpc.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(
      completeLocationTransfer(repo, {
        operationId: 'OP-P3-R12-AC03-PRE-OBS',
        activeWarehouseId: 'WH-A',
        destinationLocationId: 'LOC-A-R1-S1-B2',
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: p3Batch.recordedValidEpcs,
        recordedInvalidEpcs: [],
      }).success,
      true
    );

    const fp = captureNonStocktakeFingerprint(repo);
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    assert.equal(analysis.matchedEpcIds.includes(preMovedEpc.epcId), true);
    const obs = analysis.observedEpcs.find(
      (o) => o.epcId === preMovedEpc.epcId
    )!;
    assert.equal(obs.sourceLocationIdAtObservation, 'LOC-A-R1-S1-B2');
    assert.equal(obs.currentStateInconsistent, true);
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.epcId === preMovedEpc.epcId &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION
      ),
      true
    );
    assert.equal(
      analysis.skuGroups.reduce(
        (s, g) => s + (g.staleStateMatchedCount ?? 0),
        0
      ),
      1
    );
    assert.equal((analysis.postObservationReviewWarnings ?? []).length, 0);

    // Confirm and complete preserves P5-F02 behavior
    assert.equal(
      confirmStocktakeLocation(repo, {
        stocktakeId: doc.id,
        warehouseId: 'WH-A',
        locationId: loc.locationId,
        analysis,
      }).success,
      true
    );
    const completeRes = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(completeRes.success, true);
    assert.equal(
      completeRes.document!.correctionIntents.some(
        (i) =>
          i.epcId === preMovedEpc.epcId &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION
      ),
      true
    );
    assert.equal(captureNonStocktakeFingerprint(repo), fp);
  }
);

runTest(
  'P5_R12_POST_OBSERVATION_MOVEMENT',
  'P5-R12-AC04_EXCESS_EPC_CHANGED_AFTER_OBSERVATION_NO_STALE_ACTIONABLE_CORRECTION',
  () => {
    const repo = createSeededTestRepo();
    const snap = repo.getSnapshot();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    const expectedSet = new Set(loc.expectedEpcs.map((e) => e.epcId));

    const rfidSkuIds = new Set(
      snap.skus
        .filter((s) => s.trackingMode === TrackingMode.RFID)
        .map((s) => s.id)
    );
    const anotherWhALoc = snap.locations.find(
      (l) => l.warehouseId === 'WH-A' && l.id === 'LOC-A-R1-S1-B2'
    )!;
    const excessWrongLoc = snap.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        rfidSkuIds.has(e.skuId) &&
        e.warehouseId === 'WH-A' &&
        e.locationId !== null &&
        e.locationId !== 'LOC-A-R1-S1-B1' &&
        e.locationId !== anotherWhALoc.id &&
        !expectedSet.has(e.id)
    )!;
    const excessForeignWh = snap.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        rfidSkuIds.has(e.skuId) &&
        e.warehouseId !== 'WH-A' &&
        !expectedSet.has(e.id)
    )!;
    const anotherWh = snap.warehouses.find(
      (w) => w.id !== 'WH-A' && w.id !== excessForeignWh.warehouseId
    );
    assert.ok(excessWrongLoc);
    assert.ok(excessForeignWh);
    assert.ok(anotherWhALoc);

    // Scan expected EPCs + both excess EPCs
    const analysis = analyzeLocationObservation(repo.getSnapshot(), doc, loc, [
      ...loc.expectedEpcs.map((e) => e.epcCode),
      excessWrongLoc.epcCode,
      excessForeignWh.epcCode,
    ]);
    assert.equal(
      analysis.skuGroups.reduce((s, g) => s + g.wrongLocationExcessCount, 0),
      1
    );
    assert.equal(
      analysis.skuGroups.reduce((s, g) => s + g.foreignWarehouseExcessCount, 0),
      1
    );
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.epcId === excessWrongLoc.id &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION
      ),
      true
    );
    assert.equal(
      analysis.correctionIntents.some(
        (i) =>
          i.epcId === excessForeignWh.id &&
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_HIDDEN_TRANSFER
      ),
      true
    );

    // Post-observation legitimate P3 move of excessWrongLoc & post-observation state change of excessForeignWh
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [excessWrongLoc.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: anotherWhALoc.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(
      completeLocationTransfer(repo, {
        operationId: 'OP-P3-R12-AC04-EXCESS-MOVE',
        activeWarehouseId: 'WH-A',
        destinationLocationId: anotherWhALoc.id,
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: p3Batch.recordedValidEpcs,
        recordedInvalidEpcs: [],
      }).success,
      true
    );

    repo.commitDomainUpdateWithResult((draft) => {
      const target = draft.epcs.find((e) => e.id === excessForeignWh.id)!;
      if (anotherWh) {
        target.warehouseId = anotherWh.id;
        target.locationId = null;
      } else {
        target.warehouseId = 'WH-A';
        target.locationId = anotherWhALoc.id;
      }
      return draft;
    });

    const fp = captureNonStocktakeFingerprint(repo);
    const reval = revalidateLocationAnalysisAgainstCurrentDomain(
      repo.getSnapshot(),
      doc,
      loc,
      analysis
    );

    // Stale actionable excess intents replaced with STALE_SNAPSHOT_REVIEW
    assert.equal(
      reval.skuGroups.reduce((s, g) => s + g.wrongLocationExcessCount, 0),
      0
    );
    assert.equal(
      reval.skuGroups.reduce((s, g) => s + g.foreignWarehouseExcessCount, 0),
      0
    );
    const staleExcessSum = reval.skuGroups.reduce(
      (sum, g) => sum + (g.staleStateExcessCount ?? 0),
      0
    );
    assert.equal(staleExcessSum, 2);
    assert.ok((reval.postObservationReviewWarnings ?? []).length >= 2);

    for (const excessId of [excessWrongLoc.id, excessForeignWh.id]) {
      const obs = reval.observedEpcs.find((o) => o.epcId === excessId)!;
      assert.equal(obs.currentStateInconsistent, true);
      assert.ok((obs.currentStateWarning ?? '').length > 0);
      const intents = reval.correctionIntents.filter(
        (i) => i.epcId === excessId
      );
      assert.equal(intents.length, 1);
      assert.equal(
        intents[0].intentType,
        StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
      );
      assert.equal(
        reval.correctionIntents.some(
          (i) =>
            i.epcId === excessId &&
            (i.intentType ===
              StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION ||
              i.intentType ===
                StocktakeCorrectionIntentType.POTENTIAL_HIDDEN_TRANSFER ||
              i.intentType ===
                StocktakeCorrectionIntentType.POTENTIAL_LOCATION_ASSIGNMENT ||
              i.intentType ===
                StocktakeCorrectionIntentType.POTENTIAL_LOST_RECOVERY)
        ),
        false
      );
    }

    const confirmGuard = evaluateLocationConfirmationEligibility(
      repo.getSnapshot(),
      doc,
      loc.locationId,
      'WH-A',
      analysis
    );
    assert.equal(confirmGuard.allowed, true);
    assert.ok((confirmGuard.postObservationReviewWarnings ?? []).length >= 2);

    assert.equal(
      confirmStocktakeLocation(repo, {
        stocktakeId: doc.id,
        warehouseId: 'WH-A',
        locationId: loc.locationId,
        analysis,
      }).success,
      true
    );
    const completeRes = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(completeRes.success, true);
    assert.equal(
      completeRes.document!.correctionIntents.some(
        (i) =>
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION ||
          i.intentType ===
            StocktakeCorrectionIntentType.POTENTIAL_HIDDEN_TRANSFER
      ),
      false
    );
    assert.equal(
      completeRes.document!.correctionIntents.filter(
        (i) =>
          i.intentType === StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
      ).length,
      2
    );
    assert.equal(captureNonStocktakeFingerprint(repo), fp);
  }
);

// ============================================================================
// 21. HONEST NON-EXECUTED RUNTIME CHECKS (NOT_RUN)
// ============================================================================
recordNotRun(
  'INTERACTIVE_BROWSER_QC',
  'P5-B01_INTERACTIVE_BROWSER_RESPONSIVE_320_392_440',
  'Headless browser runtime is not available in this CLI environment; interactive UI and responsive viewport inspection at 320px/392px/440px remain NOT_RUN and require manual Preview verification.'
);

// ============================================================================
// SUMMARY OUTPUT
// ============================================================================
const executableResults = results.filter((r) => r.status !== 'NOT_RUN');
const passedCount = executableResults.filter((r) => r.status === 'PASS').length;
const failedTests = executableResults.filter((r) => r.status === 'FAIL');
const notRunTests = results.filter((r) => r.status === 'NOT_RUN');

console.log(
  JSON.stringify(
    {
      suite:
        'HMK RFID Mobile App v1.5.2 — Phase 04 R1.2 P5 Stocktake (RFID) Business Integrity Verification Suite',
      executableTotal: executableResults.length,
      passed: passedCount,
      failed: failedTests.length,
      notRun: notRunTests.length,
      results,
    },
    null,
    2
  )
);

if (failedTests.length > 0) {
  process.exit(1);
}
