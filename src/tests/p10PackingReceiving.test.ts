/**
 * Phase 06 — P10: M1-F1, M1-F2, M1-F4, M1-F5 (Packing List & Nhập hàng)
 * Comprehensive Automated Verification Suite (v1.9.0).
 *
 * Covers all 25 executable P10 DEMO scenarios (DEMO 01–25), cross-module integrations
 * across P1, P2, P3, P4, P5, P7, P8, P9, 57-frame V2 Figma traceability,
 * 45 prototype decisions, 34 unresolved production rules, and PHASE_06_BASELINE.
 *
 * Records interactive browser responsive QC (DEMO 26: 320px/392px/440px) honestly as NOT_RUN.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import {
  listExtendedModuleRoutes,
  ROUTE_REGISTRY,
} from '../app/RouteRegistry';
import {
  PHASE_06_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  getBatchReconciliationRevision,
  isEpcBatchDocument,
  P8TagValidationOutcome,
} from '../domain/models/epcBatch';
import {
  DisposalReasonCode,
  EpcDisposalStatus,
} from '../domain/models/epcDisposal';
import { LocationScanMode } from '../domain/models/locationTransfer';
import {
  isPackingListDocument,
  P10TagValidationOutcome,
  PackingListDocument,
  PackingListStatus,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import { StocktakeStatus } from '../domain/models/stocktake';
import { TransferGoodsType } from '../domain/models/transfer';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  completeEpcBatch as rawCompleteEpcBatch,
  evaluateBatchCompletionEligibility,
} from '../modules/epc-batch/services/batchCompletionService';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import {
  recordBatchScanSession as rawRecordBatchScanSession,
  startBatchReconciliation as rawStartBatchReconciliation,
} from '../modules/epc-batch/services/batchReconciliationService';
import {
  buildBatchReopenSignature,
  evaluateBatchReopenEligibility,
  reopenCompletedEpcBatch as rawReopenCompletedEpcBatch,
} from '../modules/epc-batch/services/batchReopenService';
import {
  evaluateBatchMembershipIntegrity,
  evaluateBatchScanSession,
  evaluateSingleBatchTag,
  RawBatchScanInput,
} from '../modules/epc-batch/services/batchTagEligibilityPolicy';
import { completeDisposalDocument as rawCompleteDisposalDocument } from '../modules/epc-disposal/services/disposalCompletionService';
import { createDisposalDraftFromScan as rawCreateDisposalDraftFromScan } from '../modules/epc-disposal/services/disposalDraftService';
import { revalidateDraftDisposalDocument } from '../modules/epc-disposal/services/disposalEpcValidator';
import { resolveContextualTargetEpcByCode } from '../modules/epc-radar/services/radarTargetResolver';
import {
  MAIN_MENU_ITEMS,
  PACKING_RECEIVING_SUBMENU_ITEMS,
} from '../modules/foundation/menuRegistry';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { completeLocationTransfer as rawCompleteLocationTransfer } from '../modules/location-transfer/services/locationTransferService';
import { validateScannedBatchForLocationTransfer } from '../modules/location-transfer/services/locationTransferValidation';
import {
  P10_CROSS_MODULE_INTEGRATION_MATRIX,
  P10_FIGMA_SOURCE_META,
  P10_PROTOTYPE_DECISIONS,
  P10_UNRESOLVED_PRODUCTION_RULES,
  P10_V1_LEGACY_SOURCE_REGISTRY,
  P10_V2_SOURCE_COVERAGE_MATRIX,
} from '../modules/packing-receiving/docs/p10Traceability';
import { P10_MODULE_RENDERERS } from '../modules/packing-receiving/p10ModuleRenderers';
import {
  P10_EXTENDED_ROUTE_DEFINITIONS,
  P10_ROUTE_PATHS,
  registerP10Routes,
} from '../modules/packing-receiving/p10Routes';
import {
  classifyNonRfidSkuLine,
  classifyRfidSkuLine,
  computePackingListSummary,
  computeWorkingReceiptValue,
  DEFAULT_PACKING_LIST_FILTERS,
  DEFAULT_RECEIVING_LIST_FILTERS,
  filterPackingLists,
  filterSupplierReceivingDocuments,
  formatVndCurrency,
  getPackingListsFromDataset,
  getSupplierReceivingDocumentsFromDataset,
  NON_RFID_POSITIVE_INTEGER_ERROR,
  validateNonRfidQuantityInput,
} from '../modules/packing-receiving/services/packingListReadModel';
import {
  buildP10RfidScanScenarios,
  ensureP10FixturesSeeded,
} from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { evaluateReceivingDocNavigationGuard } from '../modules/packing-receiving/services/receivingNavigationGuard';
import {
  evaluateReceivingScanCapture,
  evaluateSingleReceivingTag,
  resolveRawScanDisplayMetadata,
} from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import {
  buildReceivingCompletionSignature,
  completeSupplierReceivingDocument as rawCompleteSupplierReceivingDocument,
  evaluateReceivingCompletionEligibility as rawEvaluateReceivingCompletionEligibility,
  RFID_EXCESS_BLOCK_MESSAGE,
} from '../modules/packing-receiving/services/supplierReceivingCompletionService';
import {
  applyScanCaptureToWorkingReceipt,
  createWorkingReceivingDocument,
  resolveInvalidObservationInWorkingReceipt,
  revalidateDraftAgainstLiveDataset,
  saveSupplierReceivingDraft as rawSaveSupplierReceivingDraft,
  setNonRfidLineQuantityInWorkingReceipt,
  unassignAcceptedEpcFromWorkingReceipt,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import { analyzeLocationObservation } from '../modules/stocktake/services/stocktakeDiscrepancyAnalyzer';
import {
  completeStocktakeDocument as rawCompleteStocktakeDocument,
  confirmStocktakeLocation as rawConfirmStocktakeLocation,
  createStocktakeDocument as rawCreateStocktakeDocument,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import {
  mergeP2ValidatedEpcs,
  validateScannedBatchForReceipt,
} from '../modules/transfer-in/services/receivingValidation';
import { completeRfidReceipt as rawCompleteRfidReceipt } from '../modules/transfer-in/services/transferInboundService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  completeTransferOutbound as rawCompleteTransferOutbound,
  createWorkingDraftFromSetup,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

// R21-F05: Legacy test harness passes explicit authorized actor
const startBatchReconciliation: typeof rawStartBatchReconciliation = (
  repo,
  params
) =>
  rawStartBatchReconciliation(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const recordBatchScanSession: typeof rawRecordBatchScanSession = (
  repo,
  params
) => rawRecordBatchScanSession(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const completeEpcBatch: typeof rawCompleteEpcBatch = (repo, params) =>
  rawCompleteEpcBatch(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const reopenCompletedEpcBatch: typeof rawReopenCompletedEpcBatch = (
  repo,
  params
) => rawReopenCompletedEpcBatch(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const createDisposalDraftFromScan: typeof rawCreateDisposalDraftFromScan = (
  repo,
  params
) =>
  rawCreateDisposalDraftFromScan(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const completeDisposalDocument: typeof rawCompleteDisposalDocument = (
  repo,
  params
) => rawCompleteDisposalDocument(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const completeLocationTransfer: typeof rawCompleteLocationTransfer = (
  repo,
  params
) =>
  rawCompleteLocationTransfer(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const saveSupplierReceivingDraft: typeof rawSaveSupplierReceivingDraft = (
  repo,
  params
) =>
  rawSaveSupplierReceivingDraft(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const evaluateReceivingCompletionEligibility: typeof rawEvaluateReceivingCompletionEligibility =
  (dataset, workingReceipt, activeWarehouseId, actor = DEFAULT_DEMO_ACTOR) =>
    rawEvaluateReceivingCompletionEligibility(
      dataset,
      workingReceipt,
      activeWarehouseId,
      actor
    );
const completeSupplierReceivingDocument: typeof rawCompleteSupplierReceivingDocument =
  (repo, params) =>
    rawCompleteSupplierReceivingDocument(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      ...params,
    });
const createStocktakeDocument: typeof rawCreateStocktakeDocument = (
  repo,
  params
) => rawCreateStocktakeDocument(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const confirmStocktakeLocation: typeof rawConfirmStocktakeLocation = (
  repo,
  params
) =>
  rawConfirmStocktakeLocation(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const completeStocktakeDocument: typeof rawCompleteStocktakeDocument = (
  repo,
  params
) =>
  rawCompleteStocktakeDocument(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const completeRfidReceipt: typeof rawCompleteRfidReceipt = (repo, params) =>
  rawCompleteRfidReceipt(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });
const completeTransferOutbound: typeof rawCompleteTransferOutbound = (
  repo,
  draft,
  actor = DEFAULT_DEMO_ACTOR,
  options
) => rawCompleteTransferOutbound(repo, draft, actor, options);

interface TestRecord {
  id: string;
  group: string;
  status: 'PASS' | 'FAIL' | 'NOT_RUN';
  detail?: string;
  error?: string;
}

const results: TestRecord[] = [];

function runTest(group: string, id: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, group, status: 'PASS' });
  } catch (err) {
    const message = err instanceof Error ? err.stack || err.message : String(err);
    results.push({ id, group, status: 'FAIL', error: message });
  }
}

class InMemoryStorage implements StorageAdapter {
  private store = new Map<string, string>();
  public failWrites = false;

  public getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  public setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new Error('QuotaExceededError: Simulated storage write failure');
    }
    this.store.set(key, value);
  }

  public removeItem(key: string): void {
    this.store.delete(key);
  }
}

function createP10SeededRepo(storage?: InMemoryStorage): {
  repo: MockDomainRepository;
  storage: InMemoryStorage;
} {
  const mem = storage ?? new InMemoryStorage();
  const repo = new MockDomainRepository({ storage: mem });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return { repo, storage: mem };
}

function getPackingList(
  repo: MockDomainRepository,
  plId: string
): PackingListDocument {
  const found = getPackingListsFromDataset(repo.getSnapshot()).find(
    (p) => p.id === plId
  );
  assert.ok(found, `Expected Packing List ${plId}`);
  return found;
}

function getBatch(
  repo: MockDomainRepository,
  batchId: string
): EpcBatchDocument {
  const found = repo
    .getSnapshot()
    .epcBatches.filter(isEpcBatchDocument)
    .find((b) => b.id === batchId);
  assert.ok(found, `Expected EPC Batch ${batchId}`);
  return found;
}

function getBucketQty(
  repo: MockDomainRepository,
  warehouseId: string,
  locationId: string | null,
  skuId: string
): number {
  return repo
    .getSnapshot()
    .inventoryRecords.filter(
      (r) =>
        r.warehouseId === warehouseId &&
        (r.locationId ?? null) === locationId &&
        r.skuId === skuId
    )
    .reduce((sum, r) => sum + r.quantity, 0);
}

function toRawBatchEvents(
  codes: string[],
  sessionId: string
): RawBatchScanInput[] {
  const now = new Date().toISOString();
  return codes.map((rawValue, idx) => ({
    eventId: `EVT-${sessionId}-${idx + 1}`,
    rawValue,
    capturedAt: now,
  }));
}

// ============================================================================
// DEMO 01: ENTRY POINTS, PL-SCOPED RECEIVING LIST, P2/P10 SEPARATION, NOTICE 1626:14
// ============================================================================
runTest(
  'P10_ENTRY_AND_ARCHITECTURE',
  'P10-T01_DUAL_ENTRY_POINTS_PL_SCOPING_AND_UI_CONTRACTS',
  () => {
    registerP10Routes();
    const { repo } = createP10SeededRepo();
    const snap = repo.getSnapshot();

    // Main menu & Packing/Receiving submenu preserve Foundation entry paths
    const mainMenuEntry = MAIN_MENU_ITEMS.find(
      (m) => m.entryRoute === '/packing-receiving'
    );
    assert.ok(mainMenuEntry, 'Expected /packing-receiving in MAIN_MENU_ITEMS');
    assert.equal(PACKING_RECEIVING_SUBMENU_ITEMS.length, 2);
    assert.ok(
      PACKING_RECEIVING_SUBMENU_ITEMS.some(
        (i) => i.entryRoute === '/packing-lists'
      )
    );
    assert.ok(
      PACKING_RECEIVING_SUBMENU_ITEMS.some(
        (i) => i.entryRoute === '/receiving-documents'
      )
    );

    // P2 vs P10 strict route & collection separation
    assert.equal(
      P10_EXTENDED_ROUTE_DEFINITIONS.some((r) =>
        r.path.startsWith('/transfers/inbound')
      ),
      false,
      'P10 must never reuse or collide with P2 /transfers/inbound routes'
    );
    // Every registered P10 routeId has a live screen renderer in P10_MODULE_RENDERERS
    assert.equal(MODULE_REGISTRY.P10.routeIds.length, 8);
    for (const rid of MODULE_REGISTRY.P10.routeIds) {
      assert.equal(
        typeof P10_MODULE_RENDERERS[rid],
        'function',
        `Expected P10_MODULE_RENDERERS[${rid}] to be registered`
      );
    }

    // Non-PACKING_LIST_RECEIPT entries in receivingDocuments are strictly ignored by P10 selector
    const mixedDataset = {
      ...snap,
      receivingDocuments: [
        ...snap.receivingDocuments,
        {
          id: 'FOREIGN-REC-1',
          documentCode: 'REC-FOREIGN-01',
          documentType: 'RECEIVING' as const,
          status: 'COMPLETED',
          warehouseId: 'WH-A',
          createdAt: '2026-04-30T00:00:00.000Z',
          updatedAt: '2026-04-30T00:00:00.000Z',
        },
      ],
    };
    assert.equal(
      getSupplierReceivingDocumentsFromDataset(mixedDataset).length,
      0,
      'P10 selector must never reinterpret non-PACKING_LIST_RECEIPT documents'
    );

    // Entry 1 (from PL Detail) & Entry 2 (from Receiving List -> Select PL) produce clean working receipts
    const pl001 = getPackingList(repo, 'PL-001');
    const pl003 = getPackingList(repo, 'PL-003');
    const r1 = createWorkingReceivingDocument({
      packingList: pl001,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: [],
    });
    assert.equal(r1.documentCode, 'PN-0001');
    assert.equal(r1.documentType, 'PACKING_LIST_RECEIPT');

    const savedR1 = saveSupplierReceivingDraft(repo, {
      workingReceipt: setNonRfidLineQuantityInWorkingReceipt(
        r1,
        'PL001-L3',
        5
      ),
      activeWarehouseId: 'WH-A',
    });
    assert.equal(savedR1.success, true);

    const existingAfterR1 = getSupplierReceivingDocumentsFromDataset(
      repo.getSnapshot()
    );
    const r2 = createWorkingReceivingDocument({
      packingList: pl003,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: existingAfterR1,
    });
    assert.equal(r2.documentCode, 'PN-0002');
    saveSupplierReceivingDraft(repo, {
      workingReceipt: r2,
      activeWarehouseId: 'WH-A',
    });

    const allWhAReceipts = getSupplierReceivingDocumentsFromDataset(
      repo.getSnapshot()
    );
    assert.equal(
      filterSupplierReceivingDocuments(
        allWhAReceipts,
        'WH-A',
        DEFAULT_RECEIVING_LIST_FILTERS,
        null
      ).length,
      2
    );
    const pl001Scoped = filterSupplierReceivingDocuments(
      allWhAReceipts,
      'WH-A',
      DEFAULT_RECEIVING_LIST_FILTERS,
      'PL-001'
    );
    assert.equal(pl001Scoped.length, 1);
    assert.equal(pl001Scoped[0].packingListId, 'PL-001');

    // Notice 1626:14 verification: raw RFID scanner omits "Tìm EPC", EPC Detail cards include "Tìm EPC"
    const scannerSrc = fs.readFileSync(
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
      'utf8'
    );
    const epcDetailSrc = fs.readFileSync(
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
      'utf8'
    );
    assert.equal(
      scannerSrc.includes('>Tìm EPC<') || scannerSrc.includes('openContextualRadar'),
      false,
      'Raw RFID Scanner (1710:907) must NOT render Tìm EPC button per Notice 1626:14'
    );
    assert.equal(
      epcDetailSrc.includes('Tìm EPC'),
      true,
      'EPC Detail screen (1710:1029/1198/1270/2223) must render Tìm EPC button'
    );
  }
);

// ============================================================================
// DEMO 02: HYBRID PL VS SINGLE-TYPE PN, UNAVAILABLE TYPE GUARD, STRICT DATE FILTER
// ============================================================================
runTest(
  'P10_PL_READ_MODEL',
  'P10-T02_HYBRID_PL_VS_SINGLE_TYPE_PN_AND_STRICT_FILTERS',
  () => {
    const { repo } = createP10SeededRepo();
    const snap = repo.getSnapshot();
    const allPl = getPackingListsFromDataset(snap);
    const allReceipts = getSupplierReceivingDocumentsFromDataset(snap);

    const pl001 = getPackingList(repo, 'PL-001'); // Hybrid
    const pl002 = getPackingList(repo, 'PL-002'); // Non-RFID only
    const pl003 = getPackingList(repo, 'PL-003'); // RFID only

    const sum001 = computePackingListSummary(pl001, allReceipts);
    assert.equal(sum001.hasRfidLines, true);
    assert.equal(sum001.hasNonRfidLines, true);
    assert.equal(sum001.expectedTotal, 65);
    assert.equal(sum001.receivedTotal, 20);
    assert.equal(sum001.remainingTotal, 45);
    assert.equal(sum001.completedReceiptCount, 0);

    // Unavailable goods-type detection for single-category Packing Lists
    const sum002 = computePackingListSummary(pl002, allReceipts);
    assert.equal(sum002.hasRfidLines, false);
    assert.equal(sum002.hasNonRfidLines, true);

    const sum003 = computePackingListSummary(pl003, allReceipts);
    assert.equal(sum003.hasRfidLines, true);
    assert.equal(sum003.hasNonRfidLines, false);

    // Hybrid PL creates single-type PN containing ONLY matching goodsType lines
    const rfidPn = createWorkingReceivingDocument({
      packingList: pl001,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: allReceipts,
    });
    assert.equal(rfidPn.receiptLines.length, 2);
    assert.ok(
      rfidPn.receiptLines.every(
        (l) => l.goodsType === SupplierReceivingType.RFID
      )
    );

    const nonRfidPn = createWorkingReceivingDocument({
      packingList: pl001,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: allReceipts,
    });
    assert.equal(nonRfidPn.receiptLines.length, 1);
    assert.equal(
      nonRfidPn.receiptLines[0].goodsType,
      SupplierReceivingType.NON_RFID
    );

    // Strict receivedDate filter: PL-004 in WH-B has receivedDate = null (createdAt = 2026-04-30) -> must NOT match date filter
    const whBAll = filterPackingLists(
      allPl,
      'WH-B',
      DEFAULT_PACKING_LIST_FILTERS
    );
    assert.equal(whBAll.length, 1);
    assert.equal(whBAll[0].id, 'PL-004');

    const whBDateFiltered = filterPackingLists(allPl, 'WH-B', {
      ...DEFAULT_PACKING_LIST_FILTERS,
      receivedDateFrom: '2026-04-01',
      receivedDateTo: '2026-04-30',
    });
    assert.equal(
      whBDateFiltered.length,
      0,
      'receivedDate filter must never substitute createdAt when receivedDate is null'
    );
  }
);

// ============================================================================
// DEMO 03: RFID MIXED SCAN, EXCLUSIVE 3-TAB CLASSIFICATION & ERROR REMOVAL
// ============================================================================
runTest(
  'P10_RFID_MIXED_SCAN',
  'P10-T03_RFID_MIXED_SCAN_EXCLUSIVE_TABS_AND_ERROR_RESOLUTION',
  () => {
    const { repo } = createP10SeededRepo();
    const snap = repo.getSnapshot();
    const pl003 = getPackingList(repo, 'PL-003');

    let working = createWorkingReceivingDocument({
      packingList: pl003,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });

    // Initially both RFID lines are UNSCANNED
    assert.equal(classifyRfidSkuLine(working.receiptLines[0]), 'UNSCANNED');
    assert.equal(classifyRfidSkuLine(working.receiptLines[1]), 'UNSCANNED');

    const scenarios = buildP10RfidScanScenarios(snap, 'WH-A');
    const mixedScenario = scenarios.find((s) => s.id === 'P10_MIXED_DEMO03')!;
    assert.ok(mixedScenario);
    assert.equal(mixedScenario.initialBurst.length, 8); // 7 valid + 1 SOLD

    // Neutral raw display metadata does not fabricate SKU assignments for unbound tags
    const unboundMeta = resolveRawScanDisplayMetadata(snap, 'EPC-P10A-0001');
    assert.ok(unboundMeta.subtitle.includes('chưa gán SKU'));

    // Evaluate mixed burst with duplicate raw reads
    const rawWithDupes = [
      ...mixedScenario.initialBurst,
      mixedScenario.initialBurst[0],
    ];
    const evalRes = evaluateReceivingScanCapture({
      dataset: snap,
      workingReceipt: working,
      targetLine: working.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-P10-DEMO03',
      rawValues: rawWithDupes,
    });
    assert.equal(evalRes.newAcceptedCandidates.length, 7);
    assert.equal(evalRes.newInvalidObservations.length, 1);
    assert.equal(
      evalRes.newInvalidObservations[0].validationOutcome,
      P10TagValidationOutcome.INVALID_SOLD
    );
    assert.equal(evalRes.newInvalidObservations[0].reason, 'Đã bán');
    assert.equal(evalRes.coalescedDuplicateCount, 1);

    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: 'PL003-L1',
      evaluation: evalRes,
      sessionId: 'SES-P10-DEMO03',
      rawCount: rawWithDupes.length,
    });

    // Mixed valid + invalid line belongs EXCLUSIVELY to INVALID tab
    assert.equal(classifyRfidSkuLine(working.receiptLines[0]), 'INVALID');
    assert.equal(classifyRfidSkuLine(working.receiptLines[1]), 'UNSCANNED');

    // Completion is blocked while unresolved invalid observation remains
    const blockedElig = evaluateReceivingCompletionEligibility(
      snap,
      working,
      'WH-A'
    );
    assert.equal(blockedElig.allowed, false);
    assert.equal(blockedElig.blockCode, 'UNRESOLVED_INVALID_EPCS');

    // Removing the invalid observation marks resolved=true (audit preserved) and moves line to VALID tab
    const obsId =
      working.receiptLines[0].pendingInvalidObservations[0].observationId;
    working = resolveInvalidObservationInWorkingReceipt(
      working,
      'PL003-L1',
      obsId
    );
    assert.equal(
      working.receiptLines[0].pendingInvalidObservations[0].resolved,
      true
    );
    assert.equal(classifyRfidSkuLine(working.receiptLines[0]), 'VALID');

    const readyElig = evaluateReceivingCompletionEligibility(
      snap,
      working,
      'WH-A'
    );
    assert.equal(readyElig.allowed, true);
    assert.equal(readyElig.totalUnits, 7);
  }
);

// ============================================================================
// DEMO 04: RFID UNASSIGN (HỦY GÁN), SEARCH INVARIANCE & COMPLETION MAPPING
// ============================================================================
runTest(
  'P10_RFID_COMPLETION',
  'P10-T04_RFID_UNASSIGN_AND_ATOMIC_COMPLETION_MAPPING',
  () => {
    const { repo } = createP10SeededRepo();
    const beforeSnap = repo.getSnapshot();
    const pl003 = getPackingList(repo, 'PL-003');
    const unassignedBefore = getBucketQty(
      repo,
      'WH-A',
      'RECEIVING-BAY-A',
      'SKU-RFID-A'
    );
    const epcCountBefore = beforeSnap.epcs.length;

    let working = createWorkingReceivingDocument({
      packingList: pl003,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });

    const evalRes = evaluateReceivingScanCapture({
      dataset: beforeSnap,
      workingReceipt: working,
      targetLine: working.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO04',
      rawValues: ['EPC-P10A-0001', 'EPC-P10A-0002', 'EPC-P10A-0003'],
    });
    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: 'PL003-L1',
      evaluation: evalRes,
      sessionId: 'SES-DEMO04',
      rawCount: 3,
    });
    assert.equal(working.receiptLines[0].pendingAcceptedEpcs.length, 3);

    // Unassign EPC-P10A-0003 non-destructively
    const candToUnassign = working.receiptLines[0].pendingAcceptedEpcs[2];
    working = unassignAcceptedEpcFromWorkingReceipt(
      working,
      'PL003-L1',
      candToUnassign.candidateId
    );
    assert.equal(working.receiptLines[0].pendingAcceptedEpcs.length, 2);
    assert.equal(working.receiptLines[0].sessionQuantity, 2);

    // Unassigned tag remains confirmed & unbound in its source supplier batch
    const reEvalUnassigned = evaluateSingleReceivingTag({
      dataset: repo.getSnapshot(),
      workingReceipt: working,
      targetLine: working.receiptLines[0],
      activeWarehouseId: 'WH-A',
      rawValue: 'EPC-P10A-0003',
    });
    assert.equal(reEvalUnassigned.isValid, true);

    // Complete PN with the 2 remaining accepted EPCs
    const elig = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      working,
      'WH-A'
    );
    assert.equal(elig.allowed, true);
    assert.equal(elig.totalUnits, 2);
    assert.equal(elig.totalReceiptValue, 2 * 850000);

    const completed = completeSupplierReceivingDocument(repo, {
      workingReceipt: working,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO04-1',
      reviewedCompletionSignature: elig.completionSignature,
    });
    assert.equal(completed.success, true, completed.errorMessage);
    assert.equal(completed.document?.status, SupplierReceivingStatus.COMPLETED);
    assert.equal(completed.createdEpcIds?.length, 2);

    const afterSnap = repo.getSnapshot();
    assert.equal(afterSnap.epcs.length, epcCountBefore + 2);

    // Verify canonical tag-to-product EPC linkage & locationId = null
    const mapped1 = afterSnap.epcs.find((e) => e.epcCode === 'EPC-P10A-0001');
    assert.ok(mapped1);
    assert.equal(mapped1.lifecycleState, 'ACTIVE');
    assert.equal(mapped1.warehouseId, 'WH-A');
    assert.equal(mapped1.locationId, 'RECEIVING-BAY-A');
    assert.equal(mapped1.skuId, 'SKU-RFID-A');
    assert.equal(mapped1.sourceBatchId, 'BATCH-P10-READY-A');
    assert.equal(mapped1.sourceBatchTagId, 'TAG-P10A-0001');
    assert.equal(mapped1.firstReceivingDocumentId, completed.document?.id);
    assert.equal(mapped1.mappedSkuId, 'SKU-RFID-A');
    assert.ok(mapped1.mappedAt);

    // Verify default receiving bay inventory bucket credited by +2
    assert.equal(
      getBucketQty(repo, 'WH-A', 'RECEIVING-BAY-A', 'SKU-RFID-A'),
      unassignedBefore + 2
    );

    // Verify PL-003 transitioned WAITING_RECEIPT -> RECEIVING and totals increased by +2
    const plAfter = getPackingList(repo, 'PL-003');
    assert.equal(plAfter.status, PackingListStatus.RECEIVING);
    const plSummary = computePackingListSummary(
      plAfter,
      getSupplierReceivingDocumentsFromDataset(afterSnap)
    );
    assert.equal(plSummary.receivedTotal, 52); // 50 historical + 2 committed
    assert.equal(plSummary.remainingTotal, 78);
    assert.equal(plSummary.completedReceiptCount, 1);
  }
);

// ============================================================================
// DEMO 05: SUPPLEMENTARY RFID SCAN APPEND & CROSS-BURST DEDUPLICATION
// ============================================================================
runTest(
  'P10_RFID_SUPPLEMENTARY',
  'P10-T05_SUPPLEMENTARY_RFID_SCAN_APPENDS_WITHOUT_DUPLICATES',
  () => {
    const { repo } = createP10SeededRepo();
    const snap = repo.getSnapshot();
    const pl003 = getPackingList(repo, 'PL-003');

    let working = createWorkingReceivingDocument({
      packingList: pl003,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });

    // Burst 1: 2 unique tags with repeated reads
    const burst1 = evaluateReceivingScanCapture({
      dataset: snap,
      workingReceipt: working,
      targetLine: working.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-SUPP-1',
      rawValues: ['EPC-P10A-0001', 'EPC-P10A-0002', 'epc-p10a-0001'],
    });
    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: 'PL003-L1',
      evaluation: burst1,
      sessionId: 'SES-SUPP-1',
      rawCount: 3,
    });
    assert.equal(working.receiptLines[0].pendingAcceptedEpcs.length, 2);

    // Burst 2: 1 already-accepted tag + 3 new eligible tags
    const burst2 = evaluateReceivingScanCapture({
      dataset: snap,
      workingReceipt: working,
      targetLine: working.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-SUPP-2',
      rawValues: [
        'EPC-P10A-0002',
        'EPC-P10A-0003',
        'EPC-P10A-0004',
        'EPC-P10A-0005',
      ],
    });
    assert.equal(burst2.newAcceptedCandidates.length, 3);
    assert.equal(burst2.coalescedDuplicateCount, 1);

    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: 'PL003-L1',
      evaluation: burst2,
      sessionId: 'SES-SUPP-2',
      rawCount: 4,
    });

    assert.equal(working.receiptLines[0].pendingAcceptedEpcs.length, 5);
    assert.equal(working.recordedScanEvidence.length, 2);
  }
);

// ============================================================================
// DEMO 06: PARTIAL MULTI-RECEIPT RFID PROGRESS ON HYBRID PACKING LIST
// ============================================================================
runTest(
  'P10_RFID_PARTIAL_MULTI_PN',
  'P10-T06_PARTIAL_RFID_RECEIPTS_ACCUMULATE_CLEANLY_ACROSS_SESSIONS',
  () => {
    const { repo } = createP10SeededRepo();
    const pl001 = getPackingList(repo, 'PL-001'); // L1 expected 20, hist 5, rem 15; L2 expected 15, hist 5, rem 10

    // Receipt 1: scan 3 tags on L1, leave L2 at 0
    let pn1 = createWorkingReceivingDocument({
      packingList: pl001,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev1 = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn1,
      targetLine: pn1.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO06-1',
      rawValues: ['EPC-P10A-0001', 'EPC-P10A-0002', 'EPC-P10A-0003'],
    });
    pn1 = applyScanCaptureToWorkingReceipt({
      receipt: pn1,
      packingListLineId: 'PL001-L1',
      evaluation: ev1,
      sessionId: 'SES-DEMO06-1',
      rawCount: 3,
    });

    const sig1 = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      pl001,
      pn1,
      'WH-A'
    );
    const cmp1 = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn1,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO06-1',
      reviewedCompletionSignature: sig1,
    });
    assert.equal(cmp1.success, true);

    // Receipt 2: scan 2 tags on L2
    const receiptsAfter1 = getSupplierReceivingDocumentsFromDataset(
      repo.getSnapshot()
    );
    let pn2 = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-001'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: receiptsAfter1,
    });
    assert.equal(pn2.documentCode, 'PN-0002');

    const ev2 = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn2,
      targetLine: pn2.receiptLines[1],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO06-2',
      rawValues: ['EPC-P10A-0004', 'EPC-P10A-0005'],
    });
    pn2 = applyScanCaptureToWorkingReceipt({
      receipt: pn2,
      packingListLineId: 'PL001-L2',
      evaluation: ev2,
      sessionId: 'SES-DEMO06-2',
      rawCount: 2,
    });

    const sig2 = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      getPackingList(repo, 'PL-001'),
      pn2,
      'WH-A'
    );
    const cmp2 = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn2,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO06-2',
      reviewedCompletionSignature: sig2,
    });
    assert.equal(cmp2.success, true);

    const summary = computePackingListSummary(
      getPackingList(repo, 'PL-001'),
      getSupplierReceivingDocumentsFromDataset(repo.getSnapshot())
    );
    assert.equal(summary.completedReceiptCount, 2);
    assert.equal(summary.lineTotalsById.get('PL001-L1')?.receivedQuantity, 8);
    assert.equal(summary.lineTotalsById.get('PL001-L1')?.remainingQuantity, 12);
    assert.equal(summary.lineTotalsById.get('PL001-L2')?.receivedQuantity, 7);
    assert.equal(summary.lineTotalsById.get('PL001-L2')?.remainingQuantity, 8);
  }
);

// ============================================================================
// DEMO 07: CONSERVATIVE RFID EXCESS GUARD & CROSS-SKU DUPLICATE BLOCK
// ============================================================================
runTest(
  'P10_RFID_GUARDS',
  'P10-T07_CONSERVATIVE_RFID_EXCESS_GUARD_AND_CROSS_SKU_DUPLICATE_BLOCK',
  () => {
    const { repo } = createP10SeededRepo();

    // Tighten PL001-L1 expectedQuantity so remaining = 2 for deterministic RFID excess test
    repo.commitDomainUpdateWithResult((working) => {
      const pl = working.packingLists.find(
        (p) => isPackingListDocument(p) && p.id === 'PL-001'
      ) as PackingListDocument;
      pl.expectedLines[0].expectedQuantity = 7; // historical 5 -> remaining 2
      return working;
    });

    let working = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-001'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });

    // Scan 3 valid tags on PL001-L1 (remaining = 2 -> excess by +1)
    const ev = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: working,
      targetLine: working.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO07',
      rawValues: ['EPC-P10A-0001', 'EPC-P10A-0002', 'EPC-P10A-0003'],
    });
    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: 'PL001-L1',
      evaluation: ev,
      sessionId: 'SES-DEMO07',
      rawCount: 3,
    });

    // FRS M1-F4 (CONFLICT-04): NEW_GOODS allows RFID over-receipt (+1 excess flagged via summary & DiscrepancyEvent)
    assert.equal(working.receiptLines[0].pendingAcceptedEpcs.length, 3);
    const excessElig = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      working,
      'WH-A'
    );
    assert.equal(excessElig.allowed, true);
    assert.equal(excessElig.excessLines.length, 1);
    assert.equal(excessElig.excessLines[0].excessDelta, 1);

    // Intra-PN cross-SKU duplicate check: scanning EPC-P10A-0001 onto PL001-L2 is rejected
    const crossSkuCheck = evaluateSingleReceivingTag({
      dataset: repo.getSnapshot(),
      workingReceipt: working,
      targetLine: working.receiptLines[1],
      activeWarehouseId: 'WH-A',
      rawValue: 'EPC-P10A-0001',
    });
    assert.equal(crossSkuCheck.isValid, false);
    assert.equal(
      crossSkuCheck.validationOutcome,
      P10TagValidationOutcome.INVALID_ASSIGNED_TO_OTHER_SKU
    );

    // Unassigning 1 EPC brings PL001-L1 to 2/2 remaining and unblocks completion
    working = unassignAcceptedEpcFromWorkingReceipt(
      working,
      'PL001-L1',
      working.receiptLines[0].pendingAcceptedEpcs[2].candidateId
    );
    const unblocked = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      working,
      'WH-A'
    );
    assert.equal(unblocked.allowed, true);
  }
);

// ============================================================================
// DEMO 08: NON-RFID PARTIAL RECEIPT & MISMATCHED TAB
// ============================================================================
runTest(
  'P10_NON_RFID_PARTIAL',
  'P10-T08_NON_RFID_PARTIAL_QUANTITY_MISMATCHED_TAB_AND_COMPLETION',
  () => {
    const { repo } = createP10SeededRepo();
    const pl001 = getPackingList(repo, 'PL-001'); // L3 SKU-001 expected 30, hist 10, remaining 20
    const beforeQty = getBucketQty(repo, 'WH-A', null, 'SKU-001');

    let working = createWorkingReceivingDocument({
      packingList: pl001,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: [],
    });
    assert.equal(
      classifyNonRfidSkuLine(working.receiptLines[0], 20),
      'UNENTERED'
    );

    working = setNonRfidLineQuantityInWorkingReceipt(working, 'PL001-L3', 8);
    assert.equal(
      classifyNonRfidSkuLine(working.receiptLines[0], 20),
      'MISMATCHED'
    );

    const elig = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      working,
      'WH-A'
    );
    assert.equal(elig.allowed, true);
    assert.equal(elig.excessLines.length, 0);

    const res = completeSupplierReceivingDocument(repo, {
      workingReceipt: working,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO08-1',
      reviewedCompletionSignature: elig.completionSignature,
    });
    assert.equal(res.success, true);
    assert.equal(getBucketQty(repo, 'WH-A', null, 'SKU-001'), beforeQty + 8);

    const summary = computePackingListSummary(
      getPackingList(repo, 'PL-001'),
      getSupplierReceivingDocumentsFromDataset(repo.getSnapshot())
    );
    assert.equal(summary.lineTotalsById.get('PL001-L3')?.receivedQuantity, 18);
    assert.equal(summary.lineTotalsById.get('PL001-L3')?.remainingQuantity, 12);
  }
);

// ============================================================================
// DEMO 09: NON-RFID EXACT MATCHED RECEIPT & NO MOBILE PL AUTO-COMPLETION
// ============================================================================
runTest(
  'P10_NON_RFID_EXACT',
  'P10-T09_NON_RFID_EXACT_MATCHED_TAB_AND_NO_MOBILE_PL_AUTOCOMPLETE',
  () => {
    const { repo } = createP10SeededRepo();
    const pl002 = getPackingList(repo, 'PL-002'); // SKU-002 expected 70, hist 30, remaining 40
    const beforeQty = getBucketQty(repo, 'WH-A', null, 'SKU-002');

    let working = createWorkingReceivingDocument({
      packingList: pl002,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: [],
    });
    working = setNonRfidLineQuantityInWorkingReceipt(working, 'PL002-L1', 40);
    assert.equal(
      classifyNonRfidSkuLine(working.receiptLines[0], 40),
      'MATCHED'
    );

    const elig = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      working,
      'WH-A'
    );
    assert.equal(elig.allowed, true);
    assert.equal(elig.excessLines.length, 0);

    const res = completeSupplierReceivingDocument(repo, {
      workingReceipt: working,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO09-1',
      reviewedCompletionSignature: elig.completionSignature,
    });
    assert.equal(res.success, true);
    assert.equal(getBucketQty(repo, 'WH-A', null, 'SKU-002'), beforeQty + 40);

    const plAfter = getPackingList(repo, 'PL-002');
    assert.equal(
      plAfter.status,
      PackingListStatus.RECEIVING,
      'PL must transition WAITING_RECEIPT -> RECEIVING and NEVER auto-complete on Mobile'
    );
    const summary = computePackingListSummary(
      plAfter,
      getSupplierReceivingDocumentsFromDataset(repo.getSnapshot())
    );
    assert.equal(summary.receivedTotal, 70);
    assert.equal(summary.remainingTotal, 0);
    assert.equal(summary.excessTotal, 0);
  }
);

// ============================================================================
// DEMO 10: NON-RFID EXCESS RECEIPT (+N) WITHOUT TRUNCATION
// ============================================================================
runTest(
  'P10_NON_RFID_EXCESS',
  'P10-T10_NON_RFID_EXCESS_QUANTITY_CREDITS_FULL_AMOUNT_WITHOUT_TRUNCATION',
  () => {
    const { repo } = createP10SeededRepo();
    const pl002 = getPackingList(repo, 'PL-002'); // expected 70, hist 30, remaining 40
    const beforeQty = getBucketQty(repo, 'WH-A', null, 'SKU-002');

    let working = createWorkingReceivingDocument({
      packingList: pl002,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: [],
    });
    working = setNonRfidLineQuantityInWorkingReceipt(working, 'PL002-L1', 45);
    assert.equal(
      classifyNonRfidSkuLine(working.receiptLines[0], 40),
      'MISMATCHED'
    );

    const elig = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      working,
      'WH-A'
    );
    assert.equal(elig.allowed, true);
    assert.equal(elig.excessLines.length, 1);
    assert.equal(elig.excessLines[0].excessDelta, 5);

    const res = completeSupplierReceivingDocument(repo, {
      workingReceipt: working,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO10-1',
      reviewedCompletionSignature: elig.completionSignature,
    });
    assert.equal(res.success, true);
    assert.equal(
      getBucketQty(repo, 'WH-A', null, 'SKU-002'),
      beforeQty + 45,
      'Full 45 units must be credited without silent truncation to 40'
    );

    const plAfter = getPackingList(repo, 'PL-002');
    assert.equal(plAfter.status, PackingListStatus.RECEIVING);
    const summary = computePackingListSummary(
      plAfter,
      getSupplierReceivingDocumentsFromDataset(repo.getSnapshot())
    );
    assert.equal(summary.expectedTotal, 70);
    assert.equal(summary.receivedTotal, 75);
    assert.equal(summary.remainingTotal, 0);
    assert.equal(summary.excessTotal, 5);
  }
);

// ============================================================================
// DEMO 11: STRICT NON-RFID POSITIVE INTEGER VALIDATION
// ============================================================================
runTest(
  'P10_QUANTITY_VALIDATION',
  'P10-T11_STRICT_POSITIVE_INTEGER_VALIDATION_MATRIX',
  () => {
    const invalidInputs = [
      '',
      '   ',
      '0',
      '000',
      '-1',
      '-40',
      '12.5',
      '12,5',
      'ABC',
      '15pcs',
      '1e2',
      '+10',
      '1000000',
    ];
    for (const raw of invalidInputs) {
      const check = validateNonRfidQuantityInput(raw);
      assert.equal(check.valid, false, `Expected "${raw}" to be rejected`);
      assert.equal(check.errorMessage, NON_RFID_POSITIVE_INTEGER_ERROR);
    }

    const valid1 = validateNonRfidQuantityInput('1');
    assert.equal(valid1.valid, true);
    assert.equal(valid1.parsedQuantity, 1);

    const valid45 = validateNonRfidQuantityInput(' 45 ');
    assert.equal(valid45.valid, true);
    assert.equal(valid45.parsedQuantity, 45);
  }
);

// ============================================================================
// DEMO 12: NON-RFID EDIT REPLACE SEMANTICS & TRUTHFUL RECEIPT VALUE
// ============================================================================
runTest(
  'P10_REPLACE_AND_VALUE',
  'P10-T12_NON_RFID_EDIT_REPLACES_QUANTITY_AND_NULL_COST_TRUTHFULNESS',
  () => {
    const { repo } = createP10SeededRepo();
    const pl002 = getPackingList(repo, 'PL-002'); // unitCost = 2,350,000

    let working = createWorkingReceivingDocument({
      packingList: pl002,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: [],
    });

    working = setNonRfidLineQuantityInWorkingReceipt(working, 'PL002-L1', 10);
    assert.equal(working.receiptLines[0].sessionQuantity, 10);
    assert.equal(computeWorkingReceiptValue(working), 23500000);

    // Re-editing to 15 replaces (never adds to 25)
    working = setNonRfidLineQuantityInWorkingReceipt(working, 'PL002-L1', 15);
    assert.equal(working.receiptLines[0].sessionQuantity, 15);
    assert.equal(computeWorkingReceiptValue(working), 15 * 2350000);

    // Unknown unitCost returns null and formats truthfully as '-'
    const unknownCostDoc = {
      ...working,
      receiptLines: working.receiptLines.map((l) => ({ ...l, unitCost: null })),
    };
    assert.equal(computeWorkingReceiptValue(unknownCostDoc), null);
    assert.equal(formatVndCurrency(null), '-');
  }
);

// ============================================================================
// DEMO 13: DRAFT PERSISTENCE, RELOAD STABILITY & ZERO DOMAIN MUTATION
// ============================================================================
runTest(
  'P10_DRAFT_PERSISTENCE',
  'P10-T13_SAVE_DRAFT_SURVIVES_RELOAD_WITH_ZERO_DOMAIN_MUTATION',
  () => {
    const storage = new InMemoryStorage();
    const { repo } = createP10SeededRepo(storage);
    const snapBefore = repo.getSnapshot();
    const epcsBeforeJson = JSON.stringify(snapBefore.epcs);
    const invBeforeJson = JSON.stringify(snapBefore.inventoryRecords);
    const plBeforeJson = JSON.stringify(snapBefore.packingLists);

    let working = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev = evaluateReceivingScanCapture({
      dataset: snapBefore,
      workingReceipt: working,
      targetLine: working.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DRAFT-1',
      rawValues: ['EPC-P10A-0001', 'EPC-P10A-0002'],
    });
    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: 'PL003-L1',
      evaluation: ev,
      sessionId: 'SES-DRAFT-1',
      rawCount: 2,
    });

    const save1 = saveSupplierReceivingDraft(repo, {
      workingReceipt: working,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(save1.success, true);
    assert.equal(save1.document?.status, SupplierReceivingStatus.DRAFT);
    assert.equal(save1.document?.documentCode, 'PN-0001');

    // Zero mutation to EPC Master, Inventory, or Packing Lists
    const snapAfterDraft = repo.getSnapshot();
    assert.equal(JSON.stringify(snapAfterDraft.epcs), epcsBeforeJson);
    assert.equal(
      JSON.stringify(snapAfterDraft.inventoryRecords),
      invBeforeJson
    );
    assert.equal(JSON.stringify(snapAfterDraft.packingLists), plBeforeJson);

    // SL Phiếu Nhập (completedReceiptCount) remains 0 while draftReceiptCount === 1
    const sumAfterDraft = computePackingListSummary(
      getPackingList(repo, 'PL-003'),
      getSupplierReceivingDocumentsFromDataset(snapAfterDraft)
    );
    assert.equal(sumAfterDraft.completedReceiptCount, 0);
    assert.equal(sumAfterDraft.draftReceiptCount, 1);
    assert.equal(sumAfterDraft.receivedTotal, 50);

    // Reload from durable storage into brand-new repository instance
    const reloadedRepo = new MockDomainRepository({ storage });
    const reloadedReceipts = getSupplierReceivingDocumentsFromDataset(
      reloadedRepo.getSnapshot()
    );
    assert.equal(reloadedReceipts.length, 1);
    assert.equal(reloadedReceipts[0].documentCode, 'PN-0001');
    assert.equal(
      reloadedReceipts[0].receiptLines[0].pendingAcceptedEpcs.length,
      2
    );

    // Second draft save updates in place (same ID & PN-0001, no duplicate PN-0002)
    const save2 = saveSupplierReceivingDraft(reloadedRepo, {
      workingReceipt: reloadedReceipts[0],
      activeWarehouseId: 'WH-A',
    });
    assert.equal(save2.success, true);
    assert.equal(
      getSupplierReceivingDocumentsFromDataset(reloadedRepo.getSnapshot())
        .length,
      1
    );
  }
);

// ============================================================================
// DEMO 14: END-TO-END P8 BATCH COMPLETION -> P10 SKU MAPPING
// ============================================================================
runTest(
  'P10_UPSTREAM_P8',
  'P10-T14_END_TO_END_P8_BATCH_COMPLETION_TO_P10_SKU_MAPPING',
  () => {
    const { repo } = createP10SeededRepo();

    // Step 1 (P8): Reconcile & partially complete BATCH-002 (Lô 002) in WH-A with 2 confirmed tags
    startBatchReconciliation(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
    });
    const b2 = getBatch(repo, 'BATCH-002');
    const tagsToConfirm = b2.expectedEpcMemberships
      .filter((m) => m.receiptState === BatchTagReceiptState.CREATED)
      .slice(0, 2)
      .map((m) => m.canonicalEpcCode);
    assert.equal(tagsToConfirm.length, 2);

    const p8Eval = evaluateBatchScanSession(
      repo.getSnapshot(),
      b2,
      'SES-P8-TO-P10',
      BatchScanMethod.RFID,
      toRawBatchEvents(tagsToConfirm, 'SES-P8-TO-P10')
    );
    const p8Rec = recordBatchScanSession(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-P8-TO-P10',
      recordingRequestId: 'REQ-P8-TO-P10',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: p8Eval.validCandidates,
      invalidObservations: p8Eval.invalidObservations,
      reviewedSessionSignature: p8Eval.sessionSignature,
      expectedReconciliationRevision: getBatchReconciliationRevision(b2),
    });
    assert.equal(p8Rec.success, true);

    const b2AfterScan = getBatch(repo, 'BATCH-002');
    const p8Elig = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      b2AfterScan,
      'WH-A'
    );
    assert.equal(p8Elig.allowed, true);
    const p8Cmp = completeEpcBatch(repo, {
      batchId: 'BATCH-002',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: p8Elig.completionPlanSignature!,
      partialCompletionConfirmed: true,
      completionRequestId: 'CMP-P8-TO-P10',
    });
    assert.equal(p8Cmp.success, true);

    // Step 2 (P10): Map those 2 P8-confirmed tags onto PL-001 (SKU-RFID-B)
    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-001'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const p10Eval = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[1], // SKU-RFID-B
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-P10-FROM-P8',
      rawValues: tagsToConfirm,
    });
    assert.equal(p10Eval.newAcceptedCandidates.length, 2);
    assert.equal(p10Eval.newInvalidObservations.length, 0);

    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL001-L2',
      evaluation: p10Eval,
      sessionId: 'SES-P10-FROM-P8',
      rawCount: 2,
    });

    const sig = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      getPackingList(repo, 'PL-001'),
      pn,
      'WH-A'
    );
    const p10Cmp = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-P8-TO-P10',
      reviewedCompletionSignature: sig,
    });
    assert.equal(p10Cmp.success, true);

    for (const code of tagsToConfirm) {
      const productEpc = repo
        .getSnapshot()
        .epcs.find((e) => e.epcCode === code);
      assert.ok(productEpc);
      assert.equal(productEpc.sourceBatchId, 'BATCH-002');
      assert.equal(productEpc.skuId, 'SKU-RFID-B');
      assert.equal(productEpc.lifecycleState, 'ACTIVE');
      assert.equal(productEpc.locationId, 'RECEIVING-BAY-A');
    }
  }
);

// ============================================================================
// DEMO 15: REJECT ALREADY MAPPED, ALREADY RECEIVED & TERMINAL PRODUCT EPCS
// ============================================================================
runTest(
  'P10_PRODUCT_EPC_GUARDS',
  'P10-T15_REJECT_ALREADY_RECEIVED_MAPPED_SOLD_DISPOSED_IN_TRANSIT_LOST_EPCS',
  () => {
    const { repo } = createP10SeededRepo();

    // First complete a 1-tag receipt so EPC-P10A-0001 becomes an already-received product EPC
    let pn1 = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev1 = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn1,
      targetLine: pn1.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO15-INIT',
      rawValues: ['EPC-P10A-0001'],
    });
    pn1 = applyScanCaptureToWorkingReceipt({
      receipt: pn1,
      packingListLineId: 'PL003-L1',
      evaluation: ev1,
      sessionId: 'SES-DEMO15-INIT',
      rawCount: 1,
    });
    completeSupplierReceivingDocument(repo, {
      workingReceipt: pn1,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO15-INIT',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-003'),
        pn1,
        'WH-A'
      ),
    });

    // Inject explicit LOST & DISPOSED product EPCs for complete matrix coverage
    repo.commitDomainUpdateWithResult((working) => {
      working.epcs.push(
        {
          id: 'EPC-TEST-LOST-P10',
          epcCode: 'EPC-LOST-P10-01',
          skuId: 'SKU-RFID-A',
          warehouseId: 'WH-A',
          locationId: null,
          lifecycleState: 'LOST',
        },
        {
          id: 'EPC-TEST-DISP-P10',
          epcCode: 'EPC-DISP-P10-01',
          skuId: 'SKU-RFID-A',
          warehouseId: null,
          locationId: null,
          lifecycleState: 'DISPOSED',
        }
      );
      return working;
    });

    const snap = repo.getSnapshot();
    const pn2 = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(snap),
    });
    const targetLine = pn2.receiptLines[0];

    // 1. Just received via P10 -> INVALID_ALREADY_RECEIVED
    const rReceived = evaluateSingleReceivingTag({
      dataset: snap,
      workingReceipt: pn2,
      targetLine,
      activeWarehouseId: 'WH-A',
      rawValue: 'EPC-P10A-0001',
    });
    assert.equal(rReceived.isValid, false);
    assert.equal(
      rReceived.validationOutcome,
      P10TagValidationOutcome.INVALID_ALREADY_RECEIVED
    );

    // 2. Pre-existing seeded ACTIVE product EPC -> INVALID_ALREADY_MAPPED
    const activeSeeded = snap.epcs.find(
      (e) => e.lifecycleState === 'ACTIVE' && !e.firstReceivingDocumentId
    )!;
    const rMapped = evaluateSingleReceivingTag({
      dataset: snap,
      workingReceipt: pn2,
      targetLine,
      activeWarehouseId: 'WH-A',
      rawValue: activeSeeded.epcCode,
    });
    assert.equal(rMapped.isValid, false);
    assert.equal(
      rMapped.validationOutcome,
      P10TagValidationOutcome.INVALID_ALREADY_MAPPED
    );

    // 3. SOLD -> INVALID_SOLD ("Đã bán")
    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD')!;
    const rSold = evaluateSingleReceivingTag({
      dataset: snap,
      workingReceipt: pn2,
      targetLine,
      activeWarehouseId: 'WH-A',
      rawValue: soldEpc.epcCode,
    });
    assert.equal(rSold.isValid, false);
    assert.equal(
      rSold.validationOutcome,
      P10TagValidationOutcome.INVALID_SOLD
    );
    assert.equal(rSold.reason, 'Đã bán');

    // 4. DISPOSED -> INVALID_DISPOSED
    const rDisp = evaluateSingleReceivingTag({
      dataset: snap,
      workingReceipt: pn2,
      targetLine,
      activeWarehouseId: 'WH-A',
      rawValue: 'EPC-DISP-P10-01',
    });
    assert.equal(rDisp.isValid, false);
    assert.equal(
      rDisp.validationOutcome,
      P10TagValidationOutcome.INVALID_DISPOSED
    );

    // 5. IN_TRANSIT -> INVALID_IN_TRANSIT
    const inTransitEpc = snap.epcs.find(
      (e) => e.lifecycleState === 'IN_TRANSIT'
    )!;
    const rTransit = evaluateSingleReceivingTag({
      dataset: snap,
      workingReceipt: pn2,
      targetLine,
      activeWarehouseId: 'WH-A',
      rawValue: inTransitEpc.epcCode,
    });
    assert.equal(rTransit.isValid, false);
    assert.equal(
      rTransit.validationOutcome,
      P10TagValidationOutcome.INVALID_IN_TRANSIT
    );

    // 6. LOST -> INVALID_UNSUPPORTED_LIFECYCLE
    const rLost = evaluateSingleReceivingTag({
      dataset: snap,
      workingReceipt: pn2,
      targetLine,
      activeWarehouseId: 'WH-A',
      rawValue: 'EPC-LOST-P10-01',
    });
    assert.equal(rLost.isValid, false);
    assert.equal(
      rLost.validationOutcome,
      P10TagValidationOutcome.INVALID_LOST_AUTO_FIX_REQUIRED
    );
  }
);

// ============================================================================
// DEMO 16: REJECT UNKNOWN, UNRECEIVED, CANCELLED, UNCOMPLETED BATCH & FOREIGN WH TAGS
// ============================================================================
runTest(
  'P10_BATCH_TAG_GUARDS',
  'P10-T16_REJECT_UNKNOWN_UNRECEIVED_CANCELLED_RECONCILING_FOREIGN_AND_AMBIGUOUS_TAGS',
  () => {
    const { repo } = createP10SeededRepo();

    // Confirm 1 tag in BATCH-001 while keeping BATCH-001 in RECONCILING status
    startBatchReconciliation(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
    });
    const b1 = getBatch(repo, 'BATCH-001');
    const p8Eval = evaluateBatchScanSession(
      repo.getSnapshot(),
      b1,
      'SES-B1-RECON',
      BatchScanMethod.RFID,
      toRawBatchEvents(['EPC-B01-0001'], 'SES-B1-RECON')
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-B1-RECON',
      recordingRequestId: 'REQ-B1-RECON',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: p8Eval.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: p8Eval.sessionSignature,
      expectedReconciliationRevision: getBatchReconciliationRevision(b1),
    });

    // Inject an ambiguous tag duplicated across two batches
    repo.commitDomainUpdateWithResult((working) => {
      const batches = working.epcBatches.filter(isEpcBatchDocument);
      batches[0].expectedEpcMemberships.push({
        tagId: 'TAG-AMBIG-1',
        canonicalEpcCode: 'EPC-AMBIG-P10',
        batchId: batches[0].id,
        receiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
        originalReceiptState: BatchTagReceiptState.CREATED,
        createdAt: '2026-04-28T00:00:00.000Z',
        confirmedAt: '2026-04-28T00:00:00.000Z',
        confirmedSessionId: 'SES-X',
        previousStateBeforeConfirmation: BatchTagReceiptState.CREATED,
        cancelledByCompletionId: null,
        futureMappingEligible: true,
      });
      batches[1].expectedEpcMemberships.push({
        tagId: 'TAG-AMBIG-2',
        canonicalEpcCode: 'EPC-AMBIG-P10',
        batchId: batches[1].id,
        receiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
        originalReceiptState: BatchTagReceiptState.CREATED,
        createdAt: '2026-04-28T00:00:00.000Z',
        confirmedAt: '2026-04-28T00:00:00.000Z',
        confirmedSessionId: 'SES-Y',
        previousStateBeforeConfirmation: BatchTagReceiptState.CREATED,
        cancelledByCompletionId: null,
        futureMappingEligible: true,
      });
      return working;
    });

    const snap = repo.getSnapshot();
    const pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const targetLine = pn.receiptLines[0];

    // 1. Unknown EPC
    assert.equal(
      evaluateSingleReceivingTag({
        dataset: snap,
        workingReceipt: pn,
        targetLine,
        activeWarehouseId: 'WH-A',
        rawValue: 'EPC-TOTALLY-UNKNOWN',
      }).validationOutcome,
      P10TagValidationOutcome.INVALID_UNKNOWN_EPC
    );

    // 2. Unreceived CREATED tag (EPC-B01-0002)
    assert.equal(
      evaluateSingleReceivingTag({
        dataset: snap,
        workingReceipt: pn,
        targetLine,
        activeWarehouseId: 'WH-A',
        rawValue: 'EPC-B01-0002',
      }).validationOutcome,
      P10TagValidationOutcome.INVALID_TAG_NOT_RECEIVED
    );

    // 3. CANCELLED_BY_BATCH tag (EPC-B01-0010 in seeded BATCH-001)
    assert.equal(
      evaluateSingleReceivingTag({
        dataset: snap,
        workingReceipt: pn,
        targetLine,
        activeWarehouseId: 'WH-A',
        rawValue: 'EPC-B01-0010',
      }).validationOutcome,
      P10TagValidationOutcome.INVALID_TAG_NOT_RECEIVED
    );

    // 4. CANCELLED_OPERATIONAL tag (EPC-B01-0012 in seeded BATCH-001)
    assert.equal(
      evaluateSingleReceivingTag({
        dataset: snap,
        workingReceipt: pn,
        targetLine,
        activeWarehouseId: 'WH-A',
        rawValue: 'EPC-B01-0012',
      }).validationOutcome,
      P10TagValidationOutcome.INVALID_OPERATIONALLY_CANCELLED
    );

    // 5. Confirmed unbound tag in RECONCILING BATCH-001 (CONFLICT-03: eligible for mapping under FRS M1-F4)
    assert.equal(
      evaluateSingleReceivingTag({
        dataset: snap,
        workingReceipt: pn,
        targetLine,
        activeWarehouseId: 'WH-A',
        rawValue: 'EPC-B01-0001',
      }).validationOutcome,
      P10TagValidationOutcome.VALID_ELIGIBLE_SUPPLIER_TAG
    );

    // 6. Confirmed tag in COMPLETED batch of OTHER warehouse (EPC-P10B-0001 in WH-B)
    assert.equal(
      evaluateSingleReceivingTag({
        dataset: snap,
        workingReceipt: pn,
        targetLine,
        activeWarehouseId: 'WH-A',
        rawValue: 'EPC-P10B-0001',
      }).validationOutcome,
      P10TagValidationOutcome.INVALID_OTHER_WAREHOUSE
    );

    // 7. Ambiguous multi-batch tag
    assert.equal(
      evaluateSingleReceivingTag({
        dataset: snap,
        workingReceipt: pn,
        targetLine,
        activeWarehouseId: 'WH-A',
        rawValue: 'EPC-AMBIG-P10',
      }).validationOutcome,
      P10TagValidationOutcome.INVALID_AMBIGUOUS_BATCH_MEMBERSHIP
    );
  }
);

// ============================================================================
// DEMO 17: CONCURRENT DRAFT EPC CONTENTION & NON-DESTRUCTIVE LIVE REVALIDATION
// ============================================================================
runTest(
  'P10_DRAFT_CONTENTION',
  'P10-T17_CONCURRENT_DRAFTS_REVALIDATE_STALE_EPC_WITHOUT_SILENT_DELETION',
  () => {
    const { repo } = createP10SeededRepo();
    const pl003 = getPackingList(repo, 'PL-003');

    // Draft A captures EPC-P10A-0001 and saves as DRAFT
    let draftA = createWorkingReceivingDocument({
      packingList: pl003,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const evA = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: draftA,
      targetLine: draftA.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-A',
      rawValues: ['EPC-P10A-0001'],
    });
    draftA = applyScanCaptureToWorkingReceipt({
      receipt: draftA,
      packingListLineId: 'PL003-L1',
      evaluation: evA,
      sessionId: 'SES-A',
      rawCount: 1,
    });
    draftA = saveSupplierReceivingDraft(repo, {
      workingReceipt: draftA,
      activeWarehouseId: 'WH-A',
    }).document!;

    // Draft B also captures EPC-P10A-0001 + EPC-P10A-0002 while still unbound and saves as DRAFT
    let draftB = createWorkingReceivingDocument({
      packingList: pl003,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(
        repo.getSnapshot()
      ),
    });
    const evB = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: draftB,
      targetLine: draftB.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-B',
      rawValues: ['EPC-P10A-0001', 'EPC-P10A-0002'],
    });
    draftB = applyScanCaptureToWorkingReceipt({
      receipt: draftB,
      packingListLineId: 'PL003-L1',
      evaluation: evB,
      sessionId: 'SES-B',
      rawCount: 2,
    });
    draftB = saveSupplierReceivingDraft(repo, {
      workingReceipt: draftB,
      activeWarehouseId: 'WH-A',
    }).document!;

    const sigB_stale = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      pl003,
      draftB,
      'WH-A'
    );

    // Complete Draft A first -> succeeds
    const sigA = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      pl003,
      draftA,
      'WH-A'
    );
    const cmpA = completeSupplierReceivingDocument(repo, {
      workingReceipt: draftA,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DRAFT-A',
      reviewedCompletionSignature: sigA,
    });
    assert.equal(cmpA.success, true);

    // Revalidating Draft B flags EPC-P10A-0001 as stale WITHOUT silently deleting user candidates
    const reportB = revalidateDraftAgainstLiveDataset(
      repo.getSnapshot(),
      draftB,
      'WH-A'
    );
    assert.equal(reportB.hasStaleConflicts, true);
    assert.equal(reportB.staleConflicts.length, 1);
    assert.equal(reportB.staleConflicts[0].canonicalEpcCode, 'EPC-P10A-0001');
    assert.equal(
      reportB.staleConflicts[0].validationOutcome,
      P10TagValidationOutcome.INVALID_ALREADY_RECEIVED
    );
    assert.equal(draftB.receiptLines[0].pendingAcceptedEpcs.length, 2);

    // Attempting to complete Draft B with stale signature fails cleanly
    const cmpB_blocked = completeSupplierReceivingDocument(repo, {
      workingReceipt: draftB,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DRAFT-B-FAIL',
      reviewedCompletionSignature: sigB_stale,
    });
    assert.equal(cmpB_blocked.success, false);
    assert.equal(cmpB_blocked.errorCode, 'STALE_OR_INVALID_EPC');

    // Unassigning stale EPC-P10A-0001 allows Draft B to complete cleanly with EPC-P10A-0002
    const cleanedB = unassignAcceptedEpcFromWorkingReceipt(
      draftB,
      'PL003-L1',
      reportB.staleConflicts[0].candidateId
    );
    const sigB_fresh = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      getPackingList(repo, 'PL-003'),
      cleanedB,
      'WH-A'
    );
    const cmpB_ok = completeSupplierReceivingDocument(repo, {
      workingReceipt: cleanedB,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DRAFT-B-OK',
      reviewedCompletionSignature: sigB_fresh,
    });
    assert.equal(cmpB_ok.success, true);
  }
);

// ============================================================================
// DEMO 18: MANDATORY COMPLETION SIGNATURE DRIFT & IDEMPOTENCY
// ============================================================================
runTest(
  'P10_SIGNATURE_AND_IDEMPOTENCY',
  'P10-T18_STALE_COMPLETION_SIGNATURE_REJECTED_AND_RETRY_IDEMPOTENT',
  () => {
    const { repo } = createP10SeededRepo();
    const pl002 = getPackingList(repo, 'PL-002'); // remaining 40

    let pnA = createWorkingReceivingDocument({
      packingList: pl002,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: [],
    });
    pnA = setNonRfidLineQuantityInWorkingReceipt(pnA, 'PL002-L1', 30);

    // Missing confirmation signature is rejected
    const noSig = completeSupplierReceivingDocument(repo, {
      workingReceipt: pnA,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-NOSIG',
    });
    assert.equal(noSig.success, false);
    assert.equal(noSig.errorCode, 'CONFIRMATION_EVIDENCE_REQUIRED');

    // Capture pnA signature BEFORE pnB completes
    const staleSigA = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      pl002,
      pnA,
      'WH-A'
    );

    // Another receipt pnB completes 20 units on PL-002 (shifting remaining 40 -> 20, so pnA=30 is now +10 excess!)
    let pnB = createWorkingReceivingDocument({
      packingList: pl002,
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: [pnA],
    });
    pnB = setNonRfidLineQuantityInWorkingReceipt(pnB, 'PL002-L1', 20);
    const sigB = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      pl002,
      pnB,
      'WH-A'
    );
    const cmpB = completeSupplierReceivingDocument(repo, {
      workingReceipt: pnB,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-PNB-1',
      reviewedCompletionSignature: sigB,
    });
    assert.equal(cmpB.success, true);

    // Completing pnA with pre-pnB stale signature MUST fail with STALE_COMPLETION_PLAN
    const driftRes = completeSupplierReceivingDocument(repo, {
      workingReceipt: pnA,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-PNA-STALE',
      reviewedCompletionSignature: staleSigA,
    });
    assert.equal(driftRes.success, false);
    assert.equal(driftRes.errorCode, 'STALE_COMPLETION_PLAN');

    // Re-evaluating pnA surfaces the new +10 excess and produces a fresh signature
    const freshEligA = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      pnA,
      'WH-A'
    );
    assert.equal(freshEligA.allowed, true);
    assert.equal(freshEligA.excessLines[0].excessDelta, 10);

    const qtyBeforeA = getBucketQty(repo, 'WH-A', null, 'SKU-002');
    const cmpA1 = completeSupplierReceivingDocument(repo, {
      workingReceipt: pnA,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-PNA-FRESH',
      reviewedCompletionSignature: freshEligA.completionSignature,
    });
    assert.equal(cmpA1.success, true);
    assert.equal(cmpA1.alreadyCompleted, false);
    assert.equal(getBucketQty(repo, 'WH-A', null, 'SKU-002'), qtyBeforeA + 30);

    // Duplicate retry with same completionOperationId is idempotent (zero double credit)
    const cmpA2 = completeSupplierReceivingDocument(repo, {
      workingReceipt: pnA,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-PNA-FRESH',
      reviewedCompletionSignature: freshEligA.completionSignature,
    });
    assert.equal(cmpA2.success, true);
    assert.equal(cmpA2.alreadyCompleted, true);
    assert.equal(getBucketQty(repo, 'WH-A', null, 'SKU-002'), qtyBeforeA + 30);
  }
);

// ============================================================================
// DEMO 19: ATOMIC ROLLBACK ON PERSISTENCE / COMMIT FAILURE + CLEAN RETRY
// ============================================================================
runTest(
  'P10_ATOMIC_ROLLBACK',
  'P10-T19_SIMULATED_AND_STORAGE_FAILURES_ROLLBACK_100_PERCENT_THEN_RETRY_SUCCEEDS',
  () => {
    const storage = new InMemoryStorage();
    const { repo } = createP10SeededRepo(storage);

    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-ROLLBACK',
      rawValues: ['EPC-P10A-0001', 'EPC-P10A-0002'],
    });
    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL003-L1',
      evaluation: ev,
      sessionId: 'SES-ROLLBACK',
      rawCount: 2,
    });
    pn = saveSupplierReceivingDraft(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
    }).document!;

    const baselineSnapshotJson = JSON.stringify(repo.getSnapshot());
    const sig = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      getPackingList(repo, 'PL-003'),
      pn,
      'WH-A'
    );

    // 1. Simulated internal transaction failure -> 100% rollback
    const simFail = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-SIM-FAIL',
      reviewedCompletionSignature: sig,
      simulateFailure: true,
    });
    assert.equal(simFail.success, false);
    assert.equal(simFail.errorCode, 'SIMULATED_COMMIT_FAILURE');
    assert.equal(JSON.stringify(repo.getSnapshot()), baselineSnapshotJson);

    // 2. Durable storage write failure (QuotaExceededError) -> 100% rollback
    storage.failWrites = true;
    const storageFail = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-STORAGE-FAIL',
      reviewedCompletionSignature: sig,
    });
    assert.equal(storageFail.success, false);
    assert.equal(storageFail.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(JSON.stringify(repo.getSnapshot()), baselineSnapshotJson);

    // 3. Recover storage and retry cleanly -> succeeds once
    storage.failWrites = false;
    const retryOk = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-RETRY-OK',
      reviewedCompletionSignature: sig,
    });
    assert.equal(retryOk.success, true);
    assert.equal(retryOk.document?.status, SupplierReceivingStatus.COMPLETED);
    assert.equal(retryOk.createdEpcIds?.length, 2);
  }
);

// ============================================================================
// DEMO 20: P10 -> P9 BATCH REOPEN & RECOMPLETION COMPATIBILITY
// ============================================================================
runTest(
  'P10_P9_REOPEN_LINKAGE',
  'P10-T20_P9_BATCH_REOPEN_PRESERVES_P10_MAPPED_EPCS_WHILE_KEEPING_CONFLICT_GUARDS',
  () => {
    const { repo } = createP10SeededRepo();

    // Step 1 (P8): Reconcile & partially complete BATCH-001 with 2 confirmed tags (EPC-B01-0001, EPC-B01-0002)
    startBatchReconciliation(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
    });
    const b1 = getBatch(repo, 'BATCH-001');
    const p8Eval1 = evaluateBatchScanSession(
      repo.getSnapshot(),
      b1,
      'SES-DEMO20-P8-1',
      BatchScanMethod.RFID,
      toRawBatchEvents(['EPC-B01-0001', 'EPC-B01-0002'], 'SES-DEMO20-P8-1')
    );
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO20-P8-1',
      recordingRequestId: 'REQ-DEMO20-P8-1',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: p8Eval1.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: p8Eval1.sessionSignature,
      expectedReconciliationRevision: getBatchReconciliationRevision(b1),
    });
    const eligP8_1 = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    completeEpcBatch(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligP8_1.completionPlanSignature!,
      partialCompletionConfirmed: true,
      completionRequestId: 'CMP-DEMO20-1',
    });

    // Step 2 (P10): Map EPC-B01-0001 and EPC-B01-0002 into ACTIVE product EPCs on PL-003
    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const evP10 = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO20-P10',
      rawValues: ['EPC-B01-0001', 'EPC-B01-0002'],
    });
    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL003-L1',
      evaluation: evP10,
      sessionId: 'SES-DEMO20-P10',
      rawCount: 2,
    });
    const cmpP10 = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO20-P10',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-003'),
        pn,
        'WH-A'
      ),
    });
    assert.equal(cmpP10.success, true);

    const stockAfterP10 = getBucketQty(repo, 'WH-A', null, 'SKU-RFID-A');

    // Step 3 (P9): Reopen BATCH-001 — verified P10 linkage must NOT trigger false PRODUCT_EPC_MASTER_CONFLICT
    const integrity = evaluateBatchMembershipIntegrity(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001')
    );
    assert.equal(integrity.hasConflicts, false);

    const reopenElig = evaluateBatchReopenEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    assert.equal(reopenElig.allowed, true, reopenElig.reason);

    const reopenRes = reopenCompletedEpcBatch(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      reopenRequestId: 'REOPEN-DEMO20-1',
      reviewedReopenSignature: buildBatchReopenSignature(
        repo.getSnapshot(),
        getBatch(repo, 'BATCH-001')
      ),
    });
    assert.equal(reopenRes.success, true);

    // Recover EPC-B01-0003 (which was CANCELLED_BY_BATCH) and re-scan already-mapped EPC-B01-0001 (reports ALREADY_CONFIRMED, not conflict)
    const reopenedBatch = getBatch(repo, 'BATCH-001');
    const singleLinkedCheck = evaluateSingleBatchTag(
      repo.getSnapshot(),
      reopenedBatch,
      'EPC-B01-0001'
    );
    assert.equal(
      singleLinkedCheck.validationOutcome,
      P8TagValidationOutcome.ALREADY_CONFIRMED
    );

    const p9Scan = evaluateBatchScanSession(
      repo.getSnapshot(),
      reopenedBatch,
      'SES-DEMO20-P9-2',
      BatchScanMethod.RFID,
      toRawBatchEvents(['EPC-B01-0003'], 'SES-DEMO20-P9-2')
    );
    assert.equal(p9Scan.validCandidates.length, 1);
    recordBatchScanSession(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO20-P9-2',
      recordingRequestId: 'REQ-DEMO20-P9-2',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: p9Scan.validCandidates,
      invalidObservations: [],
      reviewedSessionSignature: p9Scan.sessionSignature,
      expectedReconciliationRevision:
        getBatchReconciliationRevision(reopenedBatch),
    });

    // Recomplete BATCH-001 in cycle 2
    const eligP8_2 = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001'),
      'WH-A'
    );
    assert.equal(eligP8_2.allowed, true);
    const recompleted = completeEpcBatch(repo, {
      batchId: 'BATCH-001',
      activeWarehouseId: 'WH-A',
      reviewedCompletionSignature: eligP8_2.completionPlanSignature!,
      partialCompletionConfirmed: true,
      completionRequestId: 'CMP-DEMO20-2',
    });
    assert.equal(recompleted.success, true);

    // Previously P10-mapped product EPCs and unassigned stock remain 100% preserved
    assert.equal(getBucketQty(repo, 'WH-A', null, 'SKU-RFID-A'), stockAfterP10);
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC-B01-0001')
        ?.lifecycleState,
      'ACTIVE'
    );
    // And newly recovered EPC-B01-0003 is now eligible for future P10 mapping!
    const newlyEligible = evaluateSingleReceivingTag({
      dataset: repo.getSnapshot(),
      workingReceipt: createWorkingReceivingDocument({
        packingList: getPackingList(repo, 'PL-003'),
        receivingType: SupplierReceivingType.RFID,
        existingReceipts: getSupplierReceivingDocumentsFromDataset(
          repo.getSnapshot()
        ),
      }),
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      rawValue: 'EPC-B01-0003',
    });
    assert.equal(newlyEligible.isValid, true);

    // Guard check: an UNLINKED product EPC collision still triggers PRODUCT_EPC_MASTER_CONFLICT in P8/P9!
    repo.commitDomainUpdateWithResult((working) => {
      working.epcs.push({
        id: 'EPC-UNLINKED-COLLISION',
        epcCode: 'EPC-B01-0004',
        skuId: 'SKU-RFID-A',
        warehouseId: 'WH-A',
        locationId: null,
        lifecycleState: 'ACTIVE',
      });
      return working;
    });
    const unlinkedIntegrity = evaluateBatchMembershipIntegrity(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-001')
    );
    assert.equal(unlinkedIntegrity.hasConflicts, true);
    assert.ok(
      unlinkedIntegrity.conflicts.some(
        (c) => c.conflictKind === 'PRODUCT_EPC_MASTER_CONFLICT'
      )
    );
  }
);

// ============================================================================
// DEMO 21: P10 -> P3 BIN PUTAWAY INTEGRATION
// ============================================================================
runTest(
  'P10_DOWNSTREAM_P3',
  'P10-T21_P10_MAPPED_UNASSIGNED_EPC_PUTAWAY_INTO_LEAF_BIN_VIA_P3',
  () => {
    const { repo } = createP10SeededRepo();
    const destBin = 'LOC-A-R3-S2-B1';

    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO21',
      rawValues: ['EPC-P10A-0001'],
    });
    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL003-L1',
      evaluation: ev,
      sessionId: 'SES-DEMO21',
      rawCount: 1,
    });
    completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO21',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-003'),
        pn,
        'WH-A'
      ),
    });

    const receivingBayBeforeP3 = getBucketQty(
      repo,
      'WH-A',
      'RECEIVING-BAY-A',
      'SKU-RFID-A'
    );
    const binBeforeP3 = getBucketQty(repo, 'WH-A', destBin, 'SKU-RFID-A');

    const p3Validated = validateScannedBatchForLocationTransfer(
      repo.getSnapshot(),
      {
        rawEpcCodes: ['EPC-P10A-0001'],
        activeWarehouseId: 'WH-A',
        destinationLocationId: destBin,
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
      }
    );
    assert.equal(p3Validated.recordedValidEpcs.length, 1);
    assert.equal(p3Validated.recordedInvalidEpcs.length, 0);

    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P10-TO-P3',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destBin,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Validated.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true, p3Res.errorMessage);

    const epcAfter = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC-P10A-0001')!;
    assert.equal(epcAfter.locationId, destBin);
    assert.equal(
      getBucketQty(repo, 'WH-A', 'RECEIVING-BAY-A', 'SKU-RFID-A'),
      receivingBayBeforeP3 - 1
    );
    assert.equal(
      getBucketQty(repo, 'WH-A', destBin, 'SKU-RFID-A'),
      binBeforeP3 + 1
    );
  }
);

// ============================================================================
// DEMO 22: P10 -> P1 -> P2 INTER-WAREHOUSE TRANSFER INTEGRATION
// ============================================================================
runTest(
  'P10_DOWNSTREAM_P1_P2',
  'P10-T22_P10_MAPPED_EPC_TRANSFERS_OUTBOUND_P1_AND_RECEIVES_INBOUND_P2',
  () => {
    const { repo } = createP10SeededRepo();

    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO22',
      rawValues: ['EPC-P10A-0006'],
    });
    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL003-L1',
      evaluation: ev,
      sessionId: 'SES-DEMO22',
      rawCount: 1,
    });
    completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO22',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-003'),
        pn,
        'WH-A'
      ),
    });

    // P1 outbound transfer WH-A -> WH-B
    const p1Draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    p1Draft.recordedEpcs = [
      classifyEpcForP1(repo.getSnapshot(), 'EPC-P10A-0006', 'WH-A'),
    ];
    const p1Out = completeTransferOutbound(repo, p1Draft);
    assert.equal(p1Out.success, true, p1Out.errorMessage);

    // P2 inbound receipt at WH-B
    const p2Val = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      p1Out.document!,
      ['EPC-P10A-0006']
    );
    const p2Merged = mergeP2ValidatedEpcs([], [], p2Val);
    const p2In = completeRfidReceipt(repo, {
      transferId: p1Out.document!.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: p2Merged.recordedValidEpcs,
      recordedInvalidEpcs: p2Merged.recordedInvalidEpcs,
    });
    assert.equal(p2In.success, true, p2In.errorMessage);

    const movedEpc = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC-P10A-0006')!;
    assert.equal(movedEpc.warehouseId, 'WH-B');
    assert.equal(movedEpc.lifecycleState, 'ACTIVE');
    assert.equal(movedEpc.locationId, 'RECEIVING-BAY-B');
  }
);

// ============================================================================
// DEMO 23: P10 -> P3 -> P5 STOCKTAKE SNAPSHOT INTEGRATION
// ============================================================================
runTest(
  'P10_DOWNSTREAM_P5',
  'P10-T23_P10_MAPPED_EPC_AFTER_P3_PUTAWAY_APPEARS_IN_P5_STOCKTAKE',
  () => {
    const { repo } = createP10SeededRepo();
    const targetBin = 'LOC-A-R3-S2-B1';

    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO23',
      rawValues: ['EPC-P10A-0007'],
    });
    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL003-L1',
      evaluation: ev,
      sessionId: 'SES-DEMO23',
      rawCount: 1,
    });
    completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO23',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-003'),
        pn,
        'WH-A'
      ),
    });

    // Put away into targetBin via P3
    const p3Batch = validateScannedBatchForLocationTransfer(
      repo.getSnapshot(),
      {
        rawEpcCodes: ['EPC-P10A-0007'],
        activeWarehouseId: 'WH-A',
        destinationLocationId: targetBin,
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
      }
    );
    completeLocationTransfer(repo, {
      operationId: 'OP-DEMO23-P3',
      activeWarehouseId: 'WH-A',
      destinationLocationId: targetBin,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });

    // Create P5 stocktake at targetBin -> must include EPC-P10A-0007 in expectedEpcs
    const stCreated = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [targetBin],
    });
    assert.equal(stCreated.success, true);
    const stDoc = stCreated.document!;
    const stLoc = stDoc.selectedLocations[0];
    const expectedCodes = stLoc.expectedEpcs.map((e) => e.epcCode);
    assert.ok(
      expectedCodes.includes('EPC-P10A-0007'),
      'P5 stocktake snapshot must include P10-mapped EPC at its assigned P3 bin'
    );

    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      stDoc,
      stLoc,
      expectedCodes
    );
    assert.equal(analysis.missingEpcIds.length, 0);
    assert.equal(analysis.excessEpcIds.length, 0);
    confirmStocktakeLocation(repo, {
      stocktakeId: stDoc.id,
      warehouseId: 'WH-A',
      locationId: targetBin,
      analysis,
    });
    const stComplete = completeStocktakeDocument(repo, {
      stocktakeId: stDoc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(stComplete.success, true);
    assert.equal(
      stComplete.document?.status,
      StocktakeStatus.SUBMITTED_FOR_APPROVAL
    );
  }
);

// ============================================================================
// DEMO 24: P10 -> P7 DISPOSAL & PERMANENT TERMINAL REUSE BLOCK
// ============================================================================
runTest(
  'P10_DOWNSTREAM_P7',
  'P10-T24_P10_MAPPED_EPC_DISPOSED_IN_P7_AND_PERMANENTLY_BLOCKED_IN_P10_AND_P8',
  () => {
    const { repo } = createP10SeededRepo();

    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });
    const ev = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: pn,
      targetLine: pn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-DEMO24',
      rawValues: ['EPC-P10A-0008'],
    });
    pn = applyScanCaptureToWorkingReceipt({
      receipt: pn,
      packingListLineId: 'PL003-L1',
      evaluation: ev,
      sessionId: 'SES-DEMO24',
      rawCount: 1,
    });
    completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO24',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-003'),
        pn,
        'WH-A'
      ),
    });

    const bayQtyAfterP10 = getBucketQty(
      repo,
      'WH-A',
      'RECEIVING-BAY-A',
      'SKU-RFID-A'
    );

    // Dispose EPC-P10A-0008 via P7
    const p7Draft = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: ['EPC-P10A-0008'],
      reasonCode: DisposalReasonCode.DAMAGED,
    }).document!;
    const p7Reval = revalidateDraftDisposalDocument(
      repo.getSnapshot(),
      p7Draft
    );
    const p7Cmp = completeDisposalDocument(repo, {
      disposalId: p7Draft.id,
      activeWarehouseId: 'WH-A',
      reviewedStateSignature: p7Reval.stateSignature,
    });
    assert.equal(p7Cmp.success, true);
    assert.equal(p7Cmp.document?.status, EpcDisposalStatus.COMPLETED);
    assert.equal(
      getBucketQty(repo, 'WH-A', 'RECEIVING-BAY-A', 'SKU-RFID-A'),
      bayQtyAfterP10 - 1
    );

    const disposedEpc = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC-P10A-0008')!;
    assert.equal(disposedEpc.lifecycleState, 'CANCELLED_OPERATIONAL');

    // Rejected permanently by P10
    const nextPn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-003'),
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(
        repo.getSnapshot()
      ),
    });
    const p10Check = evaluateSingleReceivingTag({
      dataset: repo.getSnapshot(),
      workingReceipt: nextPn,
      targetLine: nextPn.receiptLines[0],
      activeWarehouseId: 'WH-A',
      rawValue: 'EPC-P10A-0008',
    });
    assert.equal(p10Check.isValid, false);
    assert.equal(
      p10Check.validationOutcome,
      P10TagValidationOutcome.INVALID_DISPOSED
    );

    // Rejected permanently by P8/P9 batch tag evaluator
    const p8Check = evaluateSingleBatchTag(
      repo.getSnapshot(),
      getBatch(repo, 'BATCH-P10-READY-A'),
      'EPC-P10A-0008'
    );
    assert.equal(
      p8Check.validationOutcome,
      P8TagValidationOutcome.INVALID_DISPOSED
    );
  }
);

// ============================================================================
// DEMO 25: COMPLETED READ-ONLY, CONTEXTUAL P4 RADAR, NAV GUARD & FULL TRACEABILITY
// ============================================================================
runTest(
  'P10_IMMUTABILITY_AND_TRACEABILITY',
  'P10-T25_COMPLETED_IMMUTABILITY_CONTEXTUAL_RADAR_NAV_GUARD_AND_PHASE06_BASELINE',
  () => {
    registerP10Routes();
    const { repo } = createP10SeededRepo();

    // 1. Contextual P4 Radar resolves unbound supplier tags without creating any product EPC
    const snapBeforeRadar = JSON.stringify(repo.getSnapshot().epcs);
    const radarUnbound = resolveContextualTargetEpcByCode(
      repo.getSnapshot(),
      'EPC-P10A-0009'
    );
    assert.equal(radarUnbound.status, 'EXACT_MATCH');
    assert.equal(radarUnbound.target?.epcCode, 'EPC-P10A-0009');
    assert.equal(radarUnbound.target?.skuId, 'UNBOUND_TAG');
    assert.equal(JSON.stringify(repo.getSnapshot().epcs), snapBeforeRadar);

    // 2. Completed PN is strictly immutable (cannot save draft over it or re-complete)
    let pn = createWorkingReceivingDocument({
      packingList: getPackingList(repo, 'PL-002'),
      receivingType: SupplierReceivingType.NON_RFID,
      existingReceipts: [],
    });
    pn = setNonRfidLineQuantityInWorkingReceipt(pn, 'PL002-L1', 5);
    pn = saveSupplierReceivingDraft(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
    }).document!;

    const cmp = completeSupplierReceivingDocument(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO25-1',
      reviewedCompletionSignature: buildReceivingCompletionSignature(
        repo.getSnapshot(),
        getPackingList(repo, 'PL-002'),
        pn,
        'WH-A'
      ),
    });
    assert.equal(cmp.success, true);
    assert.ok(cmp.document?.completionEvidence);

    // Attempting to overwrite completed PN via saveSupplierReceivingDraft (even with stale DRAFT object) is rejected
    const overwriteDraft = saveSupplierReceivingDraft(repo, {
      workingReceipt: pn,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(overwriteDraft.success, false);
    assert.equal(overwriteDraft.errorCode, 'ALREADY_COMPLETED');

    // Attempting to complete again with a different completionOperationId is rejected
    const reComplete = completeSupplierReceivingDocument(repo, {
      workingReceipt: cmp.document!,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'OP-DEMO25-2',
      reviewedCompletionSignature: 'ANY-SIG',
    });
    assert.equal(reComplete.success, false);
    assert.equal(reComplete.errorCode, 'ALREADY_COMPLETED');

    // 3. Navigation guard matrix
    assert.equal(
      evaluateReceivingDocNavigationGuard({
        fromPath: P10_ROUTE_PATHS.RFID_SCANNER,
        toPath: P10_ROUTE_PATHS.RECEIPT_DETAIL,
        hasDirtyReceipt: true,
        hasPendingScanAttempt: true,
      }).reason,
      'P10_PENDING_SCAN_ATTEMPT'
    );
    assert.equal(
      evaluateReceivingDocNavigationGuard({
        fromPath: P10_ROUTE_PATHS.RECEIPT_DETAIL,
        toPath: P10_ROUTE_PATHS.RECEIVING_DOCUMENTS,
        hasDirtyReceipt: true,
        hasPendingScanAttempt: false,
      }).reason,
      'P10_DIRTY_RECEIPT'
    );
    // Allows internal sub-screens & contextual P4 Radar without blocking
    assert.equal(
      evaluateReceivingDocNavigationGuard({
        fromPath: P10_ROUTE_PATHS.RECEIPT_DETAIL,
        toPath: P10_ROUTE_PATHS.EPC_DETAIL,
        hasDirtyReceipt: true,
        hasPendingScanAttempt: false,
      }).blocked,
      false
    );
    assert.equal(
      evaluateReceivingDocNavigationGuard({
        fromPath: P10_ROUTE_PATHS.RECEIPT_DETAIL,
        toPath: '/epc/radar',
        hasDirtyReceipt: true,
        hasPendingScanAttempt: false,
      }).blocked,
      false
    );

    // 4. Registry, Traceability & PHASE_06_BASELINE invariants
    assert.equal(
      MODULE_REGISTRY.P10.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(
      MODULE_REGISTRY.P10.implementationVersion,
      '1.9.0-phase06'
    );
    assert.equal(MODULE_REGISTRY.P10.routePaths.length, 8);
    assert.equal(MODULE_REGISTRY.P10.sourceNodeIds.length, 57);

    assert.equal(
      MODULE_REGISTRY.P6.implementationStatus,
      ModuleImplementationStatus.DISABLED_CANCELLED
    );
    assert.equal(
      MODULE_REGISTRY.NEW_EPC_HISTORY.implementationStatus,
      ModuleImplementationStatus.OUT_OF_SCOPE
    );
    assert.equal(
      MODULE_REGISTRY.NEW_EPC_JOB_MONITORING.implementationStatus,
      ModuleImplementationStatus.OUT_OF_SCOPE
    );

    assert.equal(P10_FIGMA_SOURCE_META.v2FrameCount, 57);
    assert.equal(P10_V2_SOURCE_COVERAGE_MATRIX.length, 57);
    assert.equal(
      new Set(P10_V2_SOURCE_COVERAGE_MATRIX.map((n) => n.nodeId)).size,
      57
    );
    assert.equal(P10_V1_LEGACY_SOURCE_REGISTRY.length, 15);
    assert.equal(P10_PROTOTYPE_DECISIONS.length, 45);
    assert.equal(P10_UNRESOLVED_PRODUCTION_RULES.length, 34);
    assert.equal(P10_CROSS_MODULE_INTEGRATION_MATRIX.length, 6);

    const p10ExtendedRoutes = listExtendedModuleRoutes().filter(
      (r) => r.moduleId === 'P10'
    );
    assert.equal(p10ExtendedRoutes.length, 6);
    assert.ok(ROUTE_REGISTRY['/packing-lists']);
    assert.ok(ROUTE_REGISTRY['/receiving-documents']);

    const foundationCheck = verifyFoundationInvariants(PHASE_06_BASELINE);
    assert.equal(
      foundationCheck.allPassed,
      true,
      JSON.stringify(foundationCheck.results.filter((r) => !r.passed))
    );
  }
);

// Honest NOT_RUN record for interactive browser responsive QC (DEMO 26: 320px / 392px / 440px)
results.push({
  id: 'P10-DEMO26_INTERACTIVE_BROWSER_RESPONSIVE_320_392_440',
  group: 'P10_BROWSER_RESPONSIVE_QC',
  status: 'NOT_RUN',
  detail:
    'Interactive browser viewport visual/touch QC (320px / 392px / 440px) not executed in Node CLI test runner; awaiting live Preview / Phase 07 QC.',
});

// ============================================================================
// SUMMARY & EXIT CODE
// ============================================================================
const executableResults = results.filter((r) => r.status !== 'NOT_RUN');
const passedCount = executableResults.filter((r) => r.status === 'PASS').length;
const failedResults = executableResults.filter((r) => r.status === 'FAIL');
const notRunResults = results.filter((r) => r.status === 'NOT_RUN');

console.log('==========================================================');
console.log('HMK RFID MOBILE APP — PHASE 06 P10 TEST SUITE (v1.9.0)');
console.log('Module: M1-F1, M1-F2, M1-F4, M1-F5 — Packing List & Nhập hàng');
console.log('==========================================================');
for (const r of results) {
  if (r.status === 'PASS') {
    console.log(`[PASS] [${r.group}] ${r.id}`);
  } else if (r.status === 'NOT_RUN') {
    console.log(`[NOT_RUN] [${r.group}] ${r.id} — ${r.detail ?? ''}`);
  } else {
    console.error(`[FAIL] [${r.group}] ${r.id}\n${r.error}`);
  }
}
console.log('----------------------------------------------------------');
console.log(
  `Executable Automated Tests: ${passedCount}/${executableResults.length} PASS`
);
if (notRunResults.length > 0) {
  console.log(`Recorded NOT_RUN Checks: ${notRunResults.length}`);
}
console.log('==========================================================');

if (failedResults.length > 0) {
  process.exit(1);
}
