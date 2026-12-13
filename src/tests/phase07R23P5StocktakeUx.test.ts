import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MODULE_REGISTRY, ModuleImplementationStatus } from '../app/ModuleRegistry';
import {
  PHASE_07_R2_3_BASELINE,
  verifyFoundationInvariants,
  verifyPermanentFoundationInvariants,
} from '../docs/implementationStatus';
import { LocationScanMode } from '../domain/models/locationTransfer';
import {
  isStocktakeDocument,
  StocktakeLocationProgressStatus,
  StocktakeSkuAnalysisGroup,
} from '../domain/models/stocktake';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import { TrackingMode } from '../domain/models/types';
import { InventoryType } from '../domain/models/inventoryAccounting';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { completeLocationTransfer as rawCompleteLocationTransfer } from '../modules/location-transfer/services/locationTransferService';
import { validateScannedBatchForLocationTransfer } from '../modules/location-transfer/services/locationTransferValidation';
import {
  P5_FIGMA_SOURCE_META,
  P5_PROTOTYPE_DECISIONS,
  P5_R23_STOCKTAKE_UX_OVERRIDE,
  P5_SOURCE_NODE_REGISTRY,
  P5_UNRESOLVED_PRODUCTION_RULES,
} from '../modules/stocktake/docs/p5Traceability';
import {
  analyzeLocationObservation,
  removeInvalidObservationsFromAnalysis,
} from '../modules/stocktake/services/stocktakeDiscrepancyAnalyzer';
import {
  buildLiveLocationInventoryPreview,
  buildLocationResultReadModel,
  buildSkuEpcComparisonViewModel,
} from '../modules/stocktake/services/stocktakeSkuReadModel';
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
import { filterEpcRowsWithSequence } from '../services/utils/epcListUtils';

class InMemoryStorage implements StorageAdapter {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

const completeLocationTransfer: typeof rawCompleteLocationTransfer = (
  repo,
  params
) => rawCompleteLocationTransfer(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });

const createStocktakeDocument: typeof rawCreateStocktakeDocument = (
  repo,
  params
) => rawCreateStocktakeDocument(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });

const confirmStocktakeLocation: typeof rawConfirmStocktakeLocation = (
  repo,
  params
) => rawConfirmStocktakeLocation(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });

const completeStocktakeDocument: typeof rawCompleteStocktakeDocument = (
  repo,
  params
) => rawCompleteStocktakeDocument(repo, { actor: DEFAULT_DEMO_ACTOR, ...params });

function createSeededTestRepo(storage?: InMemoryStorage): MockDomainRepository {
  const repo = new MockDomainRepository({
    storage: storage ?? new InMemoryStorage(),
  });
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
    epcBatches: snap.epcBatches,
    packingLists: snap.packingLists,
    receivingDocuments: snap.receivingDocuments,
  });
}

let passed = 0;
let failed = 0;

function runTest(group: string, name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS [${group}] ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL [${group}] ${name}`);
    console.error(error);
  }
}

// ============================================================================
// 1. AC-01 — CASE A: SKU ĐỦ -> [Dự kiến (N)] [Thực tế (N)]
// ============================================================================
runTest(
  'P5_R23_EXPECTED_TAB',
  'R23-T01_AC01_CASE_A_MATCHED_SKU_SHOWS_EXPECTED_LEFT_OF_ACTUAL_ONLY',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    assert.ok(loc.expectedEpcs.length >= 2);

    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    const matchedGroup = analysis.skuGroups.find(
      (g) => g.discrepancyKind === 'MATCHED'
    );
    assert.ok(matchedGroup);

    const vm = buildSkuEpcComparisonViewModel(matchedGroup, {
      isLocationScanned: true,
      isFinalized: false,
      dataset: repo.getSnapshot(),
      correctionIntents: analysis.correctionIntents,
    });

    assert.deepEqual(
      vm.tabs.map((t) => t.key),
      ['EXPECTED', 'ACTUAL']
    );
    assert.equal(vm.tabs[0].label, 'Dự kiến');
    assert.equal(vm.tabs[1].label, 'Thực tế');
    assert.equal(vm.tabs[0].count, matchedGroup.expectedEpcs.length);
    assert.equal(vm.tabs[1].count, matchedGroup.validObservedEpcs.length);
    assert.equal(vm.tabs[0].count, vm.tabs[1].count);
  }
);

// ============================================================================
// 2. AC-02 — CASE B: SKU THIẾU -> [Dự kiến] [Thực tế] [Thiếu]
// ============================================================================
runTest(
  'P5_R23_EXPECTED_TAB',
  'R23-T02_AC02_CASE_B_SHORTAGE_SKU_SHOWS_EXPECTED_ACTUAL_MISSING',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    const multiEpcSku = loc.expectedSkuGroups.find(
      (g) => g.expectedCount >= 2
    );
    assert.ok(multiEpcSku, 'Need a SKU with >= 2 expected EPCs');

    const skuExpected = loc.expectedEpcs.filter(
      (e) => e.skuId === multiEpcSku.skuId
    );
    const omitted = skuExpected[0];
    const scannedCodes = loc.expectedEpcs
      .filter((e) => e.epcId !== omitted.epcId)
      .map((e) => e.epcCode);

    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      scannedCodes
    );
    const shortageGroup = analysis.skuGroups.find(
      (g) => g.skuId === multiEpcSku.skuId
    )!;
    assert.equal(shortageGroup.discrepancyKind, 'SHORTAGE');

    const vm = buildSkuEpcComparisonViewModel(shortageGroup, {
      isLocationScanned: true,
      isFinalized: false,
      dataset: repo.getSnapshot(),
      correctionIntents: analysis.correctionIntents,
    });

    assert.deepEqual(
      vm.tabs.map((t) => t.key),
      ['EXPECTED', 'ACTUAL', 'MISSING']
    );
    assert.equal(vm.tabs[0].count, skuExpected.length);
    assert.equal(vm.tabs[1].count, skuExpected.length - 1);
    assert.equal(vm.tabs[2].count, 1);
    assert.equal(vm.tabs[2].items[0].epcCode, omitted.epcCode);
    assert.equal(vm.tabs[2].tone, 'WARNING');
  }
);

// ============================================================================
// 3. AC-03 & AC-04 — CASE C (SKU DƯ) & CASE D (DƯ VỚI EXPECTED = 0)
// ============================================================================
runTest(
  'P5_R23_EXPECTED_TAB',
  'R23-T03_AC03_AC04_CASE_C_EXCESS_AND_CASE_D_ZERO_EXPECTED_EXCESS',
  () => {
    const repo = createSeededTestRepo();
    const snap = repo.getSnapshot();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    const expectedSkuIds = new Set(loc.expectedEpcs.map((e) => e.skuId));

    // Case C: excess EPC of an ALREADY expected SKU at B1 (from another bin or warehouse)
    const sameSkuForeignEpc = snap.epcs.find(
      (e) =>
        expectedSkuIds.has(e.skuId) &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        !(e.warehouseId === 'WH-A' && e.locationId === 'LOC-A-R1-S1-B1')
    );
    assert.ok(sameSkuForeignEpc, 'Need excess EPC for an expected SKU');

    // Case D: excess EPC of a SKU NOT expected at B1 (Expected = 0)
    const unexpectedSkuEpc = snap.epcs.find(
      (e) =>
        !expectedSkuIds.has(e.skuId) &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        snap.skus.some(
          (s) => s.id === e.skuId && s.trackingMode === TrackingMode.RFID
        )
    );
    assert.ok(unexpectedSkuEpc, 'Need RFID ACTIVE EPC with Expected = 0 at B1');

    const analysis = analyzeLocationObservation(snap, doc, loc, [
      ...loc.expectedEpcs.map((e) => e.epcCode),
      sameSkuForeignEpc.epcCode,
      unexpectedSkuEpc.epcCode,
    ]);

    // Case C verification
    const caseCGroup = analysis.skuGroups.find(
      (g) => g.skuId === sameSkuForeignEpc.skuId
    )!;
    assert.equal(caseCGroup.discrepancyKind, 'EXCESS');
    const vmC = buildSkuEpcComparisonViewModel(caseCGroup, {
      isLocationScanned: true,
      isFinalized: false,
      dataset: snap,
      correctionIntents: analysis.correctionIntents,
    });
    assert.deepEqual(
      vmC.tabs.map((t) => t.key),
      ['EXPECTED', 'ACTUAL', 'EXCESS']
    );
    assert.ok(vmC.tabs[0].count > 0);
    assert.equal(vmC.tabs[1].count, vmC.tabs[0].count + 1);
    assert.equal(vmC.tabs[2].count, 1);
    assert.equal(vmC.tabs[2].items[0].epcCode, sameSkuForeignEpc.epcCode);

    // Case D verification (Expected = 0 -> Dự kiến tab MUST remain visible with 00 & exact empty copy)
    const caseDGroup = analysis.skuGroups.find(
      (g) => g.skuId === unexpectedSkuEpc.skuId
    )!;
    assert.equal(caseDGroup.discrepancyKind, 'EXCESS');
    const vmD = buildSkuEpcComparisonViewModel(caseDGroup, {
      isLocationScanned: true,
      isFinalized: false,
      dataset: snap,
      correctionIntents: analysis.correctionIntents,
    });
    assert.deepEqual(
      vmD.tabs.map((t) => t.key),
      ['EXPECTED', 'ACTUAL', 'EXCESS']
    );
    assert.equal(vmD.tabs[0].count, 0);
    assert.equal(vmD.tabs[0].paddedCount, '00');
    assert.equal(
      vmD.tabs[0].emptyMessage,
      'Không có EPC nào được dự kiến cho SKU này tại vị trí kiểm kê.'
    );
    assert.equal(vmD.tabs[1].count, 1);
    assert.equal(vmD.tabs[2].count, 1);
  }
);

// ============================================================================
// 4. AC-05 & AC-23 — CASE E: UNSCANNED LOCATION VS CONFIRMED 0-ACTUAL SCAN
// ============================================================================
runTest(
  'P5_R23_EXPECTED_TAB',
  'R23-T04_AC05_AC23_CASE_E_UNSCANNED_LOCATION_VS_CONFIRMED_ZERO_SCAN',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];

    // Part A: Unscanned location (NOT_SCANNED on StocktakeDetailScreen)
    const detailModel = buildLocationResultReadModel(
      repo.getSnapshot(),
      doc,
      loc
    );
    assert.equal(detailModel.isScanned, false);
    assert.equal(detailModel.sourceKind, 'SNAPSHOT_UNSCANNED');
    assert.ok(detailModel.unscannedGroups.length > 0);
    assert.equal(detailModel.validGroups.length, 0);
    assert.equal(detailModel.invalidGroups.length, 0);

    const unscannedVm = buildSkuEpcComparisonViewModel(
      detailModel.unscannedGroups[0],
      {
        isLocationScanned: false,
        isFinalized: false,
        dataset: repo.getSnapshot(),
      }
    );
    assert.deepEqual(
      unscannedVm.tabs.map((t) => t.key),
      ['EXPECTED', 'ACTUAL']
    );
    assert.equal(unscannedVm.tabs[1].count, 0);
    assert.equal(unscannedVm.tabs[1].paddedCount, '00');
    assert.equal(unscannedVm.tabs[1].emptyMessage, 'Chưa ghi nhận EPC thực tế.');

    // Part B: Scanned / Confirmed location with 0 valid EPCs -> shows Dự kiến + Thực tế (00) + Thiếu (N)
    const zeroScanAnalysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      [],
      { isZeroCaptureConfirmed: true }
    );
    const scannedUnscannedGroup = zeroScanAnalysis.skuGroups[0];
    const scannedVm = buildSkuEpcComparisonViewModel(scannedUnscannedGroup, {
      isLocationScanned: true,
      isFinalized: false,
      dataset: repo.getSnapshot(),
      correctionIntents: zeroScanAnalysis.correctionIntents,
    });
    assert.deepEqual(
      scannedVm.tabs.map((t) => t.key),
      ['EXPECTED', 'ACTUAL', 'MISSING']
    );
    assert.equal(scannedVm.tabs[1].count, 0);
    assert.equal(scannedVm.tabs[2].count, scannedUnscannedGroup.expectedEpcs.length);
  }
);

// ============================================================================
// 5. AC-06 — CASE F: MIXED DISCREPANCY (EVEN WHEN EXPECTED COUNT === ACTUAL COUNT)
// ============================================================================
runTest(
  'P5_R23_EXPECTED_TAB',
  'R23-T05_AC06_CASE_F_MIXED_DISCREPANCY_EQUAL_TOTAL_EXACT_IDENTITY_TABS',
  () => {
    const repo = createSeededTestRepo();
    const snap = repo.getSnapshot();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    const targetSkuGroup = loc.expectedSkuGroups.find(
      (g) => g.expectedCount >= 2
    );
    assert.ok(targetSkuGroup);

    const sameSkuOtherEpc = snap.epcs.find(
      (e) =>
        e.skuId === targetSkuGroup.skuId &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        !(e.warehouseId === 'WH-A' && e.locationId === 'LOC-A-R1-S1-B1')
    );
    assert.ok(sameSkuOtherEpc);

    const skuExpected = loc.expectedEpcs.filter(
      (e) => e.skuId === targetSkuGroup.skuId
    );
    const omittedExpected = skuExpected[0];

    // Omit 1 expected EPC and scan 1 excess EPC of the SAME SKU -> Expected === Actual count, but BOTH Thiếu(1) & Dư(1)!
    const scannedCodes = [
      ...loc.expectedEpcs
        .filter((e) => e.epcId !== omittedExpected.epcId)
        .map((e) => e.epcCode),
      sameSkuOtherEpc.epcCode,
    ];
    const analysis = analyzeLocationObservation(snap, doc, loc, scannedCodes);
    const mixedGroup = analysis.skuGroups.find(
      (g) => g.skuId === targetSkuGroup.skuId
    )!;
    assert.equal(mixedGroup.discrepancyKind, 'MIXED_DISCREPANCY');

    const vm = buildSkuEpcComparisonViewModel(mixedGroup, {
      isLocationScanned: true,
      isFinalized: false,
      dataset: snap,
      correctionIntents: analysis.correctionIntents,
    });
    assert.deepEqual(
      vm.tabs.map((t) => t.key),
      ['EXPECTED', 'ACTUAL', 'MISSING', 'EXCESS']
    );
    assert.equal(vm.tabs[0].count, skuExpected.length);
    assert.equal(vm.tabs[1].count, skuExpected.length);
    assert.equal(vm.tabs[2].count, 1);
    assert.equal(vm.tabs[2].items[0].epcCode, omittedExpected.epcCode);
    assert.equal(vm.tabs[3].count, 1);
    assert.equal(vm.tabs[3].items[0].epcCode, sameSkuOtherEpc.epcCode);
  }
);

// ============================================================================
// 6. AC-07, AC-08, AC-09 — SNAPSHOT IMMUTABILITY & COMPLETED HISTORICAL IMMUTABILITY
// ============================================================================
runTest(
  'P5_R23_IMMUTABILITY',
  'R23-T06_AC07_AC08_AC09_SNAPSHOT_AND_COMPLETED_HISTORICAL_IMMUTABILITY',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    const originalExpectedCodes = loc.expectedEpcs.map((e) => e.epcCode);
    const movedEpc = loc.expectedEpcs[0];

    // AC-08: Move movedEpc out of B1 via real P3 AFTER stocktake creation
    const p3Batch = validateScannedBatchForLocationTransfer(repo.getSnapshot(), {
      rawEpcCodes: [movedEpc.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(
      completeLocationTransfer(repo, {
        operationId: 'OP-P3-R23-IMMUT',
        activeWarehouseId: 'WH-A',
        destinationLocationId: 'LOC-A-R1-S1-B2',
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: p3Batch.recordedValidEpcs,
        recordedInvalidEpcs: [],
      }).success,
      true
    );

    // Detail read model BEFORE scanning still shows immutable Snapshot expected EPCs (including movedEpc)
    const latestDraft = repo
      .getSnapshot()
      .stocktakeDocuments.filter(isStocktakeDocument)
      .find((d) => d.id === doc.id)!;
    const beforeScanDetail = buildLocationResultReadModel(
      repo.getSnapshot(),
      latestDraft,
      latestDraft.selectedLocations[0]
    );
    const snapshotCodesInDetail = beforeScanDetail.skuGroups
      .flatMap((g) => g.expectedEpcs.map((e) => e.epcCode))
      .sort();
    assert.deepEqual(snapshotCodesInDetail, [...originalExpectedCodes].sort());

    // Scan remaining expected EPCs (omitting movedEpc) -> confirm -> complete
    const remainingCodes = originalExpectedCodes.filter(
      (c) => c !== movedEpc.epcCode
    );
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      latestDraft,
      latestDraft.selectedLocations[0],
      remainingCodes
    );
    assert.equal(
      confirmStocktakeLocation(repo, {
        stocktakeId: doc.id,
        warehouseId: 'WH-A',
        locationId: loc.locationId,
        analysis,
      }).success,
      true
    );
    const completedRes = completeStocktakeDocument(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
    });
    assert.equal(completedRes.success, true);
    const completedDoc = completedRes.document!;
    const frozenSummary = completedDoc.finalSummary!;
    assert.ok(frozenSummary);

    // AC-07: Summary drill-down builds [Dự kiến] [Thực tế] [Thiếu] with stale disposition
    const affectedSummaryGroup = frozenSummary.locationBreakdowns[0].discrepancyGroups.find(
      (g) => g.skuId === movedEpc.skuId
    )!;
    const vmBeforeExternal = buildSkuEpcComparisonViewModel(
      affectedSummaryGroup,
      {
        isLocationScanned: true,
        isFinalized: true,
        dataset: repo.getSnapshot(),
        correctionIntents: frozenSummary.reconciledCorrectionIntents,
      }
    );
    assert.deepEqual(
      vmBeforeExternal.tabs.map((t) => t.key),
      ['EXPECTED', 'ACTUAL', 'MISSING']
    );
    assert.equal(vmBeforeExternal.tabs[2].items[0].statusBadgeLabel, 'Đã thay đổi vị trí');

    // AC-09: Subsequent live inventory mutation MUST NOT rewrite historical completed Dự kiến/Thực tế/Thiếu
    const otherExpectedEpc = loc.expectedEpcs[1];
    repo.commitDomainUpdateWithResult((draft) => {
      const target = draft.epcs.find((e) => e.id === otherExpectedEpc.epcId);
      if (target) {
        target.lifecycleState = 'SOLD';
        target.locationId = null;
      }
      return draft;
    });

    const reloadedCompleted = repo
      .getSnapshot()
      .stocktakeDocuments.filter(isStocktakeDocument)
      .find((d) => d.id === doc.id)!;
    const frozenReadModelAfter = buildLocationResultReadModel(
      repo.getSnapshot(),
      reloadedCompleted,
      reloadedCompleted.selectedLocations[0]
    );
    const frozenGroupAfter = frozenReadModelAfter.skuGroups.find(
      (g) => g.skuId === movedEpc.skuId
    )!;
    const vmAfterExternal = buildSkuEpcComparisonViewModel(frozenGroupAfter, {
      isLocationScanned: true,
      isFinalized: true,
      dataset: repo.getSnapshot(),
      correctionIntents: reloadedCompleted.finalSummary!.reconciledCorrectionIntents,
    });
    assert.deepEqual(
      vmAfterExternal.tabs.map((t) => ({ key: t.key, count: t.count })),
      vmBeforeExternal.tabs.map((t) => ({ key: t.key, count: t.count }))
    );
  }
);

// ============================================================================
// 7. AC-10..AC-16 — CREATE PREVIEW LIVE READ-ONLY, ELIGIBILITY, MULTI-LOC & EMPTY BIN
// ============================================================================
runTest(
  'P5_R23_CREATE_PREVIEW',
  'R23-T07_AC10_TO_AC16_CREATE_PREVIEW_ELIGIBILITY_ISOLATION_EMPTY_AND_LIVE_UPDATE',
  () => {
    const repo = createSeededTestRepo();
    // Inject a Non-RFID inventory record & Temp/Returned record into LOC-A-R1-S1-B1 to verify exclusion
    repo.commitDomainUpdateWithResult((draft) => {
      const nonRfidSku = draft.skus.find(
        (s) => s.trackingMode === TrackingMode.NON_RFID
      );
      if (nonRfidSku) {
        draft.inventoryRecords.push({
          warehouseId: 'WH-A',
          locationId: 'LOC-A-R1-S1-B1',
          skuId: nonRfidSku.id,
          quantity: 10,
          inventoryType: InventoryType.ACTIVE_NON_RFID,
        });
      }
      const rfidSku = draft.skus.find(
        (s) => s.trackingMode === TrackingMode.RFID
      );
      if (rfidSku) {
        draft.inventoryRecords.push({
          warehouseId: 'WH-A',
          locationId: 'LOC-A-R1-S1-B1',
          skuId: rfidSku.id,
          quantity: 5,
          inventoryType: InventoryType.TEMP_BRANCH,
        });
      }
      return draft;
    });

    // Seed LOC-A-R1-S1-B2 with 1 real EPC via P3 so both B1 and B2 are genuinely populated leaf BINs
    const initSnap = repo.getSnapshot();
    const b1InitialEpcs = initSnap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.locationId === 'LOC-A-R1-S1-B1' &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        initSnap.skus.some(
          (s) => s.id === e.skuId && s.trackingMode === TrackingMode.RFID
        )
    );
    assert.ok(b1InitialEpcs.length >= 2);
    const seedMoveBatch = validateScannedBatchForLocationTransfer(initSnap, {
      rawEpcCodes: [b1InitialEpcs[0].epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(
      completeLocationTransfer(repo, {
        operationId: 'OP-P3-R23-SEED-B2',
        activeWarehouseId: 'WH-A',
        destinationLocationId: 'LOC-A-R1-S1-B2',
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: seedMoveBatch.recordedValidEpcs,
        recordedInvalidEpcs: [],
      }).success,
      true
    );

    const binAId = 'LOC-A-R1-S1-B1';
    const binBId = 'LOC-A-R1-S1-B2';
    const docsBefore = repo.getSnapshot().stocktakeDocuments.length;
    const fpBefore = captureNonStocktakeFingerprint(repo);

    // Preview binA & binB (multi-location isolation)
    const previewB1 = buildLiveLocationInventoryPreview(
      repo.getSnapshot(),
      'WH-A',
      binAId
    );
    const previewB2 = buildLiveLocationInventoryPreview(
      repo.getSnapshot(),
      'WH-A',
      binBId
    );
    assert.ok(previewB1 && previewB2);
    assert.equal(previewB1.isPreview, true);
    assert.equal(previewB1.isScanned, false);
    assert.equal(previewB1.validGroups.length, 0);
    assert.equal(previewB1.invalidGroups.length, 0);
    assert.ok(previewB1.unscannedGroups.length > 0);
    assert.ok(previewB2.unscannedGroups.length > 0);

    // Non-RFID & Temp/Returned strictly excluded from preview EPCs
    const snap = repo.getSnapshot();
    const expectedActiveRfidB1 = snap.epcs.filter((e) => {
      const sku = snap.skus.find((s) => s.id === e.skuId);
      return (
        e.warehouseId === 'WH-A' &&
        e.locationId === binAId &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        sku?.trackingMode === TrackingMode.RFID
      );
    });
    assert.equal(previewB1.expectedEpcCount, expectedActiveRfidB1.length);

    // B1 and B2 previews never mix EPC identities
    const b1EpcIds = new Set(
      previewB1.unscannedGroups.flatMap((g) => g.expectedEpcs.map((e) => e.epcId))
    );
    const b2EpcIds = new Set(
      previewB2.unscannedGroups.flatMap((g) => g.expectedEpcs.map((e) => e.epcId))
    );
    for (const id of b1EpcIds) {
      assert.equal(b2EpcIds.has(id), false);
    }

    // Zero mutation and zero document created during preview
    assert.equal(repo.getSnapshot().stocktakeDocuments.length, docsBefore);
    assert.equal(captureNonStocktakeFingerprint(repo), fpBefore);

    // AC-13: Empty location preview returns 0/0/0 cleanly
    const emptyBin = snap.locations.find(
      (l) =>
        l.warehouseId === 'WH-A' &&
        l.locationType === 'BIN' &&
        !snap.epcs.some(
          (e) =>
            e.warehouseId === 'WH-A' &&
            e.locationId === l.id &&
            e.lifecycleState === 'ACTIVE'
        )
    );
    if (emptyBin) {
      const emptyPreview = buildLiveLocationInventoryPreview(
        snap,
        'WH-A',
        emptyBin.id
      );
      assert.ok(emptyPreview);
      assert.equal(emptyPreview.expectedEpcCount, 0);
      assert.equal(emptyPreview.unscannedGroups.length, 0);
      assert.equal(emptyPreview.validGroups.length, 0);
      assert.equal(emptyPreview.invalidGroups.length, 0);
    }

    // AC-15: Live inventory changes BEFORE Tạo Phiếu update preview AND freeze into official Snapshot
    const movedFromB2 = previewB2.unscannedGroups[0].expectedEpcs[0];
    const p3Batch = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: [movedFromB2.epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: binAId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(
      completeLocationTransfer(repo, {
        operationId: 'OP-P3-R23-PRECREATE',
        activeWarehouseId: 'WH-A',
        destinationLocationId: binAId,
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: p3Batch.recordedValidEpcs,
        recordedInvalidEpcs: [],
      }).success,
      true
    );

    const previewB1AfterMove = buildLiveLocationInventoryPreview(
      repo.getSnapshot(),
      'WH-A',
      binAId
    )!;
    assert.equal(
      previewB1AfterMove.expectedEpcCount,
      previewB1.expectedEpcCount + 1
    );

    // Official Tạo Phiếu captures latest live state at creation time
    const createdOfficial = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [binAId],
    });
    assert.equal(createdOfficial.success, true);
    assert.equal(
      createdOfficial.document!.selectedLocations[0].expectedEpcs.length,
      previewB1AfterMove.expectedEpcCount
    );
    assert.equal(
      createdOfficial.document!.selectedLocations[0].expectedEpcs.some(
        (e) => e.epcId === movedFromB2.epcId
      ),
      true
    );
  }
);

// ============================================================================
// 8. AC-17..AC-20 — DETAIL 3-TAB PROGRESSION, RELOAD PERSISTENCE & INVALID REMOVAL
// ============================================================================
runTest(
  'P5_R23_DETAIL_AND_INVALID',
  'R23-T08_AC17_TO_AC20_DETAIL_PROGRESSION_RELOAD_AND_INVALID_RECLASSIFICATION',
  () => {
    const sharedStorage = new InMemoryStorage();
    const repo = createSeededTestRepo(sharedStorage);
    const snap = repo.getSnapshot();
    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD');
    assert.ok(soldEpc);

    // Move 1 EPC into LOC-A-R1-S1-B2 via real P3 so both B1 and B2 hold expected EPCs
    const b1EpcsForT08 = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.locationId === 'LOC-A-R1-S1-B1' &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        snap.skus.some(
          (s) => s.id === e.skuId && s.trackingMode === TrackingMode.RFID
        )
    );
    assert.ok(b1EpcsForT08.length >= 2);
    const moveForT08 = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: [b1EpcsForT08[0].epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R1-S1-B2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(
      completeLocationTransfer(repo, {
        operationId: 'OP-P3-R23-T08-B2',
        activeWarehouseId: 'WH-A',
        destinationLocationId: 'LOC-A-R1-S1-B2',
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: moveForT08.recordedValidEpcs,
        recordedInvalidEpcs: [],
      }).success,
      true
    );

    const freshSnap = repo.getSnapshot();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1', 'LOC-A-R1-S1-B2'],
    }).document!;
    const bin1 = doc.selectedLocations[0];
    const bin2 = doc.selectedLocations[1];

    // Step 1: Initial DRAFT Detail -> both bins show Chưa quét from Snapshot, Hợp lệ = 0, Không hợp lệ = 0
    const initialBin1Model = buildLocationResultReadModel(freshSnap, doc, bin1);
    assert.equal(initialBin1Model.sourceKind, 'SNAPSHOT_UNSCANNED');
    assert.ok(initialBin1Model.unscannedGroups.length > 0);
    assert.equal(initialBin1Model.validGroups.length, 0);
    assert.equal(initialBin1Model.invalidGroups.length, 0);

    // Step 2: Scan Bin 1 with valid EPC + SOLD invalid EPC -> working model shows Không hợp lệ
    const firstExpected = bin1.expectedEpcs[0];
    const mixedAnalysis = analyzeLocationObservation(freshSnap, doc, bin1, [
      firstExpected.epcCode,
      soldEpc.epcCode,
    ]);
    const workingBin1Model = buildLocationResultReadModel(
      freshSnap,
      doc,
      bin1,
      mixedAnalysis
    );
    assert.equal(workingBin1Model.sourceKind, 'WORKING_ANALYSIS');
    assert.ok(workingBin1Model.invalidGroups.length >= 1);

    // Step 3 (AC-20): Remove invalid EPC -> invalid tab clears while valid EPC is preserved
    const cleanedAnalysis = removeInvalidObservationsFromAnalysis(
      freshSnap,
      doc,
      bin1,
      mixedAnalysis,
      [soldEpc.epcCode]
    );
    const cleanedModel = buildLocationResultReadModel(
      freshSnap,
      doc,
      bin1,
      cleanedAnalysis
    );
    assert.equal(cleanedModel.invalidGroups.length, 0);
    assert.ok(cleanedModel.validGroups.length >= 1);
    assert.ok(
      cleanedModel.validGroups.some((g) =>
        g.validObservedEpcs.some((o) => o.epcCode === firstExpected.epcCode)
      )
    );

    // Step 4: Confirm Bin 1 & reload repository -> Bin 1 shows CONFIRMED_RESULT, Bin 2 still SNAPSHOT_UNSCANNED
    assert.equal(
      confirmStocktakeLocation(repo, {
        stocktakeId: doc.id,
        warehouseId: 'WH-A',
        locationId: bin1.locationId,
        analysis: cleanedAnalysis,
      }).success,
      true
    );

    const reloadedRepo = new MockDomainRepository({ storage: sharedStorage });
    const reloadedSnap = reloadedRepo.getSnapshot();
    const reloadedDoc = reloadedSnap.stocktakeDocuments
      .filter(isStocktakeDocument)
      .find((d) => d.id === doc.id)!;
    assert.equal(
      reloadedDoc.selectedLocations[0].progressStatus,
      StocktakeLocationProgressStatus.CONFIRMED
    );
    assert.equal(
      reloadedDoc.selectedLocations[1].progressStatus,
      StocktakeLocationProgressStatus.NOT_SCANNED
    );

    const persistedBin1Model = buildLocationResultReadModel(
      reloadedSnap,
      reloadedDoc,
      reloadedDoc.selectedLocations[0]
    );
    const persistedBin2Model = buildLocationResultReadModel(
      reloadedSnap,
      reloadedDoc,
      reloadedDoc.selectedLocations[1]
    );
    assert.equal(persistedBin1Model.sourceKind, 'CONFIRMED_RESULT');
    assert.ok(persistedBin1Model.validGroups.length >= 1);
    assert.equal(persistedBin2Model.sourceKind, 'SNAPSHOT_UNSCANNED');
    assert.ok(persistedBin2Model.unscannedGroups.length >= 1);
    assert.equal(persistedBin2Model.validGroups.length, 0);
  }
);

// ============================================================================
// 9. AC-21, AC-22, AC-24 — SEARCH/SEQUENCE, READ-ONLY GUARD, TRACEABILITY & UI WIRING
// ============================================================================
runTest(
  'P5_R23_UX_AND_GOVERNANCE',
  'R23-T09_AC21_AC22_AC24_SEARCH_SEQUENCE_UI_WIRING_AND_TRACEABILITY',
  () => {
    const repo = createSeededTestRepo();
    const doc = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
    }).document!;
    const loc = doc.selectedLocations[0];
    const multiSku = loc.expectedSkuGroups.find((g) => g.expectedCount >= 2)!;
    const analysis = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      loc,
      loc.expectedEpcs.map((e) => e.epcCode)
    );
    const group: StocktakeSkuAnalysisGroup = analysis.skuGroups.find(
      (g) => g.skuId === multiSku.skuId
    )!;
    const vm = buildSkuEpcComparisonViewModel(group, {
      isLocationScanned: true,
      isFinalized: false,
      dataset: repo.getSnapshot(),
    });

    // AC-21: Search preserves original sequence number (#02) on Dự kiến tab
    const secondExpected = vm.tabs[0].items[1];
    const filtered = filterEpcRowsWithSequence(
      vm.tabs[0].items,
      (row) => row.epcCode,
      secondExpected.epcCode.slice(-6)
    );
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].sequenceLabel, '#02');

    // Static UI wiring verification across R2.3 screens
    const readSrc = (rel: string) =>
      fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

    const epcDetailSrc = readSrc(
      'src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx'
    );
    const createSrc = readSrc(
      'src/modules/stocktake/screens/StocktakeCreateScreen.tsx'
    );
    const detailSrc = readSrc(
      'src/modules/stocktake/screens/StocktakeDetailScreen.tsx'
    );
    const panelSrc = readSrc(
      'src/modules/stocktake/components/StocktakeResultTabsPanel.tsx'
    );

    assert.ok(epcDetailSrc.includes('buildSkuEpcComparisonViewModel'));
    assert.ok(epcDetailSrc.includes('EpcListSearchBar'));
    assert.ok(epcDetailSrc.includes('EpcCopyButton'));
    assert.ok(epcDetailSrc.includes('EpcSequenceBadge'));
    assert.ok(epcDetailSrc.includes('HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0'));

    assert.ok(createSrc.includes('StocktakeResultTabsPanel'));
    assert.ok(createSrc.includes('buildLiveLocationInventoryPreview'));
    assert.ok(createSrc.includes('resolvedSelectedLocations.length > 0'));

    assert.ok(detailSrc.includes('StocktakeResultTabsPanel'));
    assert.ok(detailSrc.includes('buildLocationResultReadModel'));

    assert.ok(
      panelSrc.includes('Dữ liệu dự kiến sẽ được chốt khi tạo phiếu.')
    );
    assert.ok(panelSrc.includes('Không có EPC dự kiến tại vị trí này.'));
    assert.ok(panelSrc.includes('Vị trí đang xem:'));

    // Governance & traceability preservation
    assert.equal(P5_FIGMA_SOURCE_META.totalTopLevelFrames, 35);
    assert.equal(P5_SOURCE_NODE_REGISTRY.length, 35);
    assert.equal(P5_PROTOTYPE_DECISIONS.length, 32);
    assert.equal(P5_UNRESOLVED_PRODUCTION_RULES.length, 20);
    assert.equal(
      P5_R23_STOCKTAKE_UX_OVERRIDE.classification,
      'HUMAN_BA_UX_OVERRIDE'
    );
    assert.equal(P5_R23_STOCKTAKE_UX_OVERRIDE.requirements.length, 10);

    // Baseline & permanent invariants preserved; P6 remains DISABLED_CANCELLED
    assert.equal(
      MODULE_REGISTRY.P6.implementationStatus,
      ModuleImplementationStatus.DISABLED_CANCELLED
    );
    assert.equal(verifyPermanentFoundationInvariants().allPassed, true);
    assert.equal(
      verifyFoundationInvariants(PHASE_07_R2_3_BASELINE).allPassed,
      true
    );
  }
);

console.log(
  `\nPhase 07 R2.3 P5 Stocktake UX Verification Summary: ${passed} passed, ${failed} failed`
);
if (failed > 0) {
  process.exit(1);
}
