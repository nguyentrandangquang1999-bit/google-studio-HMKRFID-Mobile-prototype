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
import {
  LocationScanMode,
  P3EpcValidationOutcome,
} from '../domain/models/locationTransfer';
import { TransferGoodsType } from '../domain/models/transfer';
import {
  LocationType,
  SharedDomainDataset,
  TrackingMode,
} from '../domain/models/types';
import {
  P3_FIGMA_SOURCE_META,
  P3_PROTOTYPE_DECISIONS,
  P3_SOURCE_NODE_REGISTRY,
  P3_UNRESOLVED_PRODUCTION_RULES,
} from '../modules/location-transfer/docs/p3Traceability';
import {
  P3_ROUTE_IDS,
  P3_ROUTE_PATHS,
  registerP3Routes,
} from '../modules/location-transfer/p3Routes';
import {
  buildP3ScanScenarios,
  ensureP3FixturesSeeded,
} from '../modules/location-transfer/services/locationFixtureProvider';
import {
  getBinsForShelf,
  getRoomsForWarehouse,
  getSelectableLeafBinsForWarehouse,
  getShelvesForRoom,
  resolveLeafLocationHierarchy,
  validateLeafDestinationLocation,
  validateQrCodeForDestination,
} from '../modules/location-transfer/services/locationHierarchyService';
import { evaluateLocationNavigationGuard } from '../modules/location-transfer/services/locationNavigationGuard';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  completeLocationTransfer as rawCompleteLocationTransfer,
  evaluateLocationTransferEligibilityAgainstDataset,
} from '../modules/location-transfer/services/locationTransferService';
import {
  filterP3SkuGroupsBySearch,
  getEligibleLocalScanSkus,
  groupP3RecordedEpcsBySku,
  validateScannedBatchForLocationTransfer,
  validateScannedEpcForLocationTransfer,
} from '../modules/location-transfer/services/locationTransferValidation';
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
import { MockDomainRepository } from '../services/repositories/mockRepository';

// R21-F05: Legacy test harness passes explicit authorized actor
const completeLocationTransfer: typeof rawCompleteLocationTransfer = (
  repo,
  params
) =>
  rawCompleteLocationTransfer(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
const completeRfidReceipt: typeof rawCompleteRfidReceipt = (repo, params) =>
  rawCompleteRfidReceipt(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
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
}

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
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

function recordNotRun(group: string, id: string, detail: string): void {
  results.push({ id, group, status: 'NOT_RUN', detail });
}

function createSeededRepo(): MockDomainRepository {
  const repo = new MockDomainRepository({ storage: null });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  return repo;
}

function getWarehouseSkuTotal(
  dataset: SharedDomainDataset,
  warehouseId: string,
  skuId: string
): number {
  return dataset.inventoryRecords
    .filter((r) => r.warehouseId === warehouseId && r.skuId === skuId)
    .reduce((sum, r) => sum + r.quantity, 0);
}

function getBucketQty(
  dataset: SharedDomainDataset,
  warehouseId: string,
  locationId: string | null,
  skuId: string
): number {
  const normLoc = locationId ?? undefined;
  return dataset.inventoryRecords
    .filter(
      (r) =>
        r.warehouseId === warehouseId &&
        (r.locationId ?? undefined) === normLoc &&
        r.skuId === skuId
    )
    .reduce((sum, r) => sum + r.quantity, 0);
}

registerP3Routes();

// ============================================================================
// 1. NON-DESTRUCTIVE HIERARCHY & FIXTURE SEEDING
// ============================================================================
runTest(
  'P3_FIXTURES_AND_HIERARCHY',
  'P3-T01_NON_DESTRUCTIVE_FIXTURES_AND_HIERARCHY',
  () => {
    const repo = createSeededRepo();
    const snap1 = repo.getSnapshot();

    // Legacy Foundation locations preserved
    assert.ok(snap1.locations.some((l) => l.id === 'LOC-A-01'));
    assert.ok(snap1.locations.some((l) => l.id === 'LOC-A-02'));
    assert.ok(snap1.locations.some((l) => l.id === 'LOC-B-01'));
    assert.ok(snap1.locations.some((l) => l.id === 'LOC-B-02'));

    // Hierarchical Room -> Shelf -> Bin seeded for both WH-A and WH-B (2 storage + 1 receiving room)
    const roomsA = getRoomsForWarehouse(snap1, 'WH-A');
    const roomsB = getRoomsForWarehouse(snap1, 'WH-B');
    assert.equal(roomsA.length, 3);
    assert.equal(roomsB.length, 3);

    const shelvesR3 = getShelvesForRoom(snap1, 'WH-A', 'LOC-A-R3');
    assert.equal(shelvesR3.length, 1);
    assert.equal(shelvesR3[0].id, 'LOC-A-R3-S2');

    const binsS2 = getBinsForShelf(snap1, 'WH-A', 'LOC-A-R3-S2');
    assert.equal(binsS2.length, 2);
    assert.equal(binsS2[0].id, 'LOC-A-R3-S2-B1');

    // Cross-warehouse room lookup returns empty
    assert.equal(getShelvesForRoom(snap1, 'WH-B', 'LOC-A-R3').length, 0);

    // Leaf resolution matches Figma path format
    const resolved = resolveLeafLocationHierarchy(snap1, 'LOC-A-R3-S2-B1');
    assert.ok(resolved);
    assert.equal(resolved.fullPath, 'Kho A > Phòng 3 > Kệ 2 > Ô 2.1');

    // Non-leaf location rejected as destination
    const roomCheck = validateLeafDestinationLocation(snap1, 'LOC-A-R3', 'WH-A');
    assert.equal(roomCheck.valid, false);
    assert.equal(roomCheck.errorCode, 'NOT_LEAF_BIN');

    const shelfCheck = validateLeafDestinationLocation(
      snap1,
      'LOC-A-R3-S2',
      'WH-A'
    );
    assert.equal(shelfCheck.valid, false);
    assert.equal(shelfCheck.errorCode, 'NOT_LEAF_BIN');

    // Legacy flat Foundation location (no LocationType.BIN) is NOT selectable as P3 leaf bin
    const legacyCheck = validateLeafDestinationLocation(
      snap1,
      'LOC-A-01',
      'WH-A'
    );
    assert.equal(legacyCheck.valid, false);
    assert.equal(legacyCheck.errorCode, 'NOT_LEAF_BIN');

    // Idempotent second seed call does not duplicate locations, EPCs, or inventory
    const epcCountBefore = snap1.epcs.length;
    const totalBeforeA = getWarehouseSkuTotal(snap1, 'WH-A', 'SKU-RFID-A');
    ensureP3FixturesSeeded(repo);
    const snap2 = repo.getSnapshot();
    assert.equal(snap2.epcs.length, epcCountBefore);
    assert.equal(
      getWarehouseSkuTotal(snap2, 'WH-A', 'SKU-RFID-A'),
      totalBeforeA
    );
  }
);

// ============================================================================
// 2. QR LOCATION VALIDATION (SUCCESS, INVALID, WRONG WAREHOUSE, NON-LEAF, RACE)
// ============================================================================
runTest('P3_QR_VALIDATION', 'P3-T02_QR_VALIDATION_MATRIX', () => {
  const repo = createSeededRepo();
  const snap = repo.getSnapshot();

  // Valid leaf BIN QR in WH-A
  const validQr = validateQrCodeForDestination(
    snap,
    'QR-LOC-A-R3-S2-B1',
    'WH-A'
  );
  assert.equal(validQr.valid, true);
  assert.equal(validQr.destinationLocationId, 'LOC-A-R3-S2-B1');
  assert.equal(validQr.hierarchy?.roomId, 'LOC-A-R3');
  assert.equal(validQr.hierarchy?.shelfId, 'LOC-A-R3-S2');
  assert.equal(validQr.hierarchy?.binId, 'LOC-A-R3-S2-B1');
  assert.equal(validQr.hierarchy?.fullPath, 'Kho A > Phòng 3 > Kệ 2 > Ô 2.1');

  // Invalid / unknown QR
  const invalidQr = validateQrCodeForDestination(snap, 'QR-KHONG-TON-TAI', 'WH-A');
  assert.equal(invalidQr.valid, false);
  assert.equal(invalidQr.errorCode, 'LOCATION_NOT_FOUND');

  // Malformed QR
  const malformedQr = validateQrCodeForDestination(snap, 'XX', 'WH-A');
  assert.equal(malformedQr.valid, false);
  assert.equal(malformedQr.errorCode, 'INVALID_QR');

  // Wrong warehouse QR (Kho B bin scanned while activeWarehouseId = WH-A)
  const wrongWhQr = validateQrCodeForDestination(
    snap,
    'QR-LOC-B-R3-S2-B1',
    'WH-A'
  );
  assert.equal(wrongWhQr.valid, false);
  assert.equal(wrongWhQr.errorCode, 'WRONG_WAREHOUSE');

  // Non-leaf QR (Shelf QR scanned instead of Bin)
  const nonLeafQr = validateQrCodeForDestination(snap, 'QR-LOC-A-R3-S2', 'WH-A');
  assert.equal(nonLeafQr.valid, false);
  assert.equal(nonLeafQr.errorCode, 'NOT_LEAF_BIN');

  // Controlled Race Condition QR failure
  const raceQr = validateQrCodeForDestination(
    snap,
    'QR-LOC-A-R3-S2-B1',
    'WH-A',
    { controlledFailureReason: 'Race Condition: xung đột phiên xác thực vị trí.' }
  );
  assert.equal(raceQr.valid, false);
  assert.equal(raceQr.errorCode, 'RACE_CONDITION');
});

// ============================================================================
// 3. LOCAL SCAN SKU SEARCH (RFID ONLY, EXCLUDES NON_RFID)
// ============================================================================
runTest('P3_LOCAL_SCAN_SKU', 'P3-T03_LOCAL_SCAN_RFID_SKU_FILTER', () => {
  const repo = createSeededRepo();
  const snap = repo.getSnapshot();

  const allOptions = getEligibleLocalScanSkus(snap, 'WH-A', '');
  assert.ok(allOptions.length >= 2);
  assert.ok(
    allOptions.every((opt) => opt.sku.trackingMode === TrackingMode.RFID),
    'Local scan selector must strictly exclude NON_RFID SKUs'
  );

  // Exclude already-selected SKU to prevent duplicates
  const filteredOut = getEligibleLocalScanSkus(snap, 'WH-A', '', ['SKU-RFID-A']);
  assert.ok(!filteredOut.some((opt) => opt.sku.id === 'SKU-RFID-A'));

  // Vietnamese diacritic-insensitive search
  const searchRes = getEligibleLocalScanSkus(snap, 'WH-A', 'gong kinh');
  assert.ok(searchRes.length >= 1);
});

// ============================================================================
// 4. EPC VALIDATION MATRIX (ALL OUTCOMES + NO AUTO-FIX + NO LOST RECOVERY)
// ============================================================================
runTest('P3_EPC_VALIDATION', 'P3-T04_FULL_EPC_VALIDATION_MATRIX', () => {
  const repo = createSeededRepo();
  // Seed a LOST EPC for explicit negative testing
  repo.commitDomainUpdate((draft) => {
    draft.epcs.push({
      id: 'EPC-P3-LOST-TEST',
      epcCode: 'EPC-LOST-9999',
      skuId: 'SKU-RFID-A',
      warehouseId: 'WH-A',
      locationId: 'LOC-A-R1-S1-B1',
      lifecycleState: 'LOST',
    });
    return draft;
  });
  const snapBefore = repo.getSnapshot();
  const snapBeforeJson = JSON.stringify(snapBefore);

  const dest = 'LOC-A-R3-S2-B1';

  // 1. Valid active EPC in WH-A at LOC-A-R1-S1-B1
  const v1 = validateScannedEpcForLocationTransfer(snapBefore, {
    epcCode: 'EPC79661087',
    activeWarehouseId: 'WH-A',
    destinationLocationId: dest,
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(v1.validationOutcome, P3EpcValidationOutcome.VALID_LOCATION_TRANSFER);
  assert.equal(v1.validationReason, null);

  // 2. Valid active EPC with locationId = null (unassigned)
  const vUnassigned = validateScannedEpcForLocationTransfer(snapBefore, {
    epcCode: 'EPC79669901',
    activeWarehouseId: 'WH-A',
    destinationLocationId: dest,
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(
    vUnassigned.validationOutcome,
    P3EpcValidationOutcome.VALID_LOCATION_TRANSFER
  );
  assert.equal(vUnassigned.sourceLocationId, null);

  // 3. SOLD EPC
  const vSold = validateScannedEpcForLocationTransfer(snapBefore, {
    epcCode: 'EPC79667098',
    activeWarehouseId: 'WH-A',
    destinationLocationId: dest,
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(vSold.validationOutcome, P3EpcValidationOutcome.INVALID_SOLD);
  assert.equal(vSold.validationReason, 'Đã bán');

  // 4. WRONG_WAREHOUSE EPC (from WH-B while working in WH-A) — must NOT auto-fix
  const vWrongWh = validateScannedEpcForLocationTransfer(snapBefore, {
    epcCode: 'EPC-B-79661087',
    activeWarehouseId: 'WH-A',
    destinationLocationId: dest,
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(
    vWrongWh.validationOutcome,
    P3EpcValidationOutcome.INVALID_WRONG_WAREHOUSE
  );

  // 5. IN_TRANSIT EPC (from P1 seeded in-transit document)
  const inTransitEpc = snapBefore.epcs.find(
    (e) => e.lifecycleState === 'IN_TRANSIT'
  );
  assert.ok(inTransitEpc, 'Expected seeded IN_TRANSIT EPC from P1 fixtures');
  const vInTransit = validateScannedEpcForLocationTransfer(snapBefore, {
    epcCode: inTransitEpc.epcCode,
    activeWarehouseId: 'WH-A',
    destinationLocationId: dest,
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(
    vInTransit.validationOutcome,
    P3EpcValidationOutcome.INVALID_IN_TRANSIT
  );

  // 6. LOST EPC — must NOT recover LOST
  const vLost = validateScannedEpcForLocationTransfer(snapBefore, {
    epcCode: 'EPC-LOST-9999',
    activeWarehouseId: 'WH-A',
    destinationLocationId: dest,
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(
    vLost.validationOutcome,
    P3EpcValidationOutcome.INVALID_LOST_OR_INACTIVE
  );

  // 7. UNKNOWN EPC
  const vUnknown = validateScannedEpcForLocationTransfer(snapBefore, {
    epcCode: 'EPC-UNKNOWN-404',
    activeWarehouseId: 'WH-A',
    destinationLocationId: dest,
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(
    vUnknown.validationOutcome,
    P3EpcValidationOutcome.INVALID_UNKNOWN_EPC
  );

  // 8. ALREADY_AT_DESTINATION EPC
  const vSameLoc = validateScannedEpcForLocationTransfer(snapBefore, {
    epcCode: 'EPC79661087',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R1-S1-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(
    vSameLoc.validationOutcome,
    P3EpcValidationOutcome.INVALID_ALREADY_AT_DESTINATION
  );

  // 9. LOCAL SCAN SKU MISMATCH
  const vMismatch = validateScannedEpcForLocationTransfer(snapBefore, {
    epcCode: 'EPC79664093', // SKU-RFID-B
    activeWarehouseId: 'WH-A',
    destinationLocationId: dest,
    scanMode: LocationScanMode.LOCAL,
    selectedSkuId: 'SKU-RFID-A',
  });
  assert.equal(
    vMismatch.validationOutcome,
    P3EpcValidationOutcome.INVALID_SKU_MISMATCH
  );

  // Validation never mutates shared repository
  assert.equal(JSON.stringify(repo.getSnapshot()), snapBeforeJson);
});

// ============================================================================
// 5. DEDUPLICATION, EXCLUSIVE MIXED SKU GROUPING & PRESENTATION-ONLY SEARCH
// ============================================================================
runTest(
  'P3_GROUPING_AND_SEARCH',
  'P3-T05_DEDUP_EXCLUSIVE_MIXED_SKU_AND_PRESENTATION_SEARCH',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();

    // Figma 5-EPC sample + duplicate scans of EPC79661087 and EPC79667098
    const batch = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: [
        'EPC79661087',
        'epc79661087', // duplicate (case-insensitive)
        'EPC79664093',
        'EPC79665596',
        'EPC79667098',
        'EPC79667098', // duplicate invalid
        'EPC79668600',
      ],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });

    assert.equal(batch.duplicateCount, 2);
    assert.equal(batch.recordedValidEpcs.length, 3);
    assert.equal(batch.recordedInvalidEpcs.length, 2);

    // Exclusive Mixed SKU grouping (Master 29/04 UI 2460:2235 & 2460:2312)
    // SKU-RFID-A: 1 valid, 0 invalid -> ONLY in validGroups
    // SKU-RFID-B: 2 valid, 2 invalid -> ONLY in invalidGroups (mixed SKU!)
    const grouped = groupP3RecordedEpcsBySku(
      batch.recordedValidEpcs,
      batch.recordedInvalidEpcs
    );
    assert.equal(grouped.totalValidEpcCount, 3);
    assert.equal(grouped.totalInvalidEpcCount, 2);
    assert.equal(grouped.validGroups.length, 1);
    assert.equal(grouped.validGroups[0].skuId, 'SKU-RFID-A');
    assert.equal(grouped.validGroups[0].validCount, 1);
    assert.equal(grouped.invalidGroups.length, 1);
    assert.equal(grouped.invalidGroups[0].skuId, 'SKU-RFID-B');
    assert.equal(grouped.invalidGroups[0].validCount, 2);
    assert.equal(grouped.invalidGroups[0].invalidCount, 2);

    // Presentation-only search narrows displayed cards but NEVER alters totals or completion gate
    const filteredValid = filterP3SkuGroupsBySearch(
      grouped.validGroups,
      'EPC79661087'
    );
    assert.equal(filteredValid.length, 1);
    const filteredNone = filterP3SkuGroupsBySearch(
      grouped.validGroups,
      'KHONG-KHOP-999'
    );
    assert.equal(filteredNone.length, 0);
    // Underlying totals unchanged
    assert.equal(grouped.totalValidEpcCount, 3);
    assert.equal(grouped.totalInvalidEpcCount, 2);

    // Completion STILL blocked while invalid EPCs exist even if search hides them
    const blocked = evaluateLocationTransferEligibilityAgainstDataset(snap, {
      operationId: 'OP-SEARCH-BLOCK',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: batch.recordedValidEpcs,
      recordedInvalidEpcs: batch.recordedInvalidEpcs,
    });
    assert.equal(blocked.eligible, false);
    assert.equal(blocked.errorCode, 'HAS_INVALID_EPCS');
  }
);

// ============================================================================
// 6. INVALID REMOVAL PRESERVES VALID EPCS & MOVES CLEANED SKU TO VALID TAB
// ============================================================================
runTest(
  'P3_INVALID_REMOVAL',
  'P3-T06_INVALID_REMOVAL_PRESERVES_VALID_AND_NEVER_MUTATES_MASTER',
  () => {
    const repo = createSeededRepo();
    const snapBefore = repo.getSnapshot();
    const snapBeforeJson = JSON.stringify(snapBefore);

    const batch = validateScannedBatchForLocationTransfer(snapBefore, {
      rawEpcCodes: [
        'EPC79661087',
        'EPC79664093',
        'EPC79665596',
        'EPC79667098',
        'EPC79668600',
      ],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });

    // Remove 1 invalid EPC first -> SKU-RFID-B still has 1 invalid, remains in invalidGroups
    const afterOneRemoved = batch.recordedInvalidEpcs.filter(
      (e) => e.epcCode !== 'EPC79667098'
    );
    const groupAfterOne = groupP3RecordedEpcsBySku(
      batch.recordedValidEpcs,
      afterOneRemoved
    );
    assert.equal(groupAfterOne.invalidGroups.length, 1);
    assert.equal(groupAfterOne.invalidGroups[0].invalidCount, 1);
    assert.equal(groupAfterOne.invalidGroups[0].validCount, 2);

    // Remove remaining invalid EPC -> SKU-RFID-B moves cleanly into validGroups with 2 valid EPCs intact!
    const afterAllRemoved = afterOneRemoved.filter(
      (e) => e.epcCode !== 'EPC79668600'
    );
    const groupAfterAll = groupP3RecordedEpcsBySku(
      batch.recordedValidEpcs,
      afterAllRemoved
    );
    assert.equal(groupAfterAll.invalidGroups.length, 0);
    assert.equal(groupAfterAll.validGroups.length, 2);
    assert.equal(groupAfterAll.totalValidEpcCount, 3);
    assert.equal(groupAfterAll.totalInvalidEpcCount, 0);

    // Master SOLD EPCs remain untouched in repository
    const snapAfter = repo.getSnapshot();
    assert.equal(JSON.stringify(snapAfter), snapBeforeJson);
    assert.equal(
      snapAfter.epcs.find((e) => e.epcCode === 'EPC79667098')?.lifecycleState,
      'SOLD'
    );
  }
);

// ============================================================================
// 7. ATOMIC COMPLETION, EXACT LOCATION ACCOUNTING & WAREHOUSE CONSERVATION
// ============================================================================
runTest(
  'P3_ATOMIC_COMPLETION',
  'P3-T07_ATOMIC_COMPLETION_AND_WAREHOUSE_TOTAL_CONSERVATION',
  () => {
    const repo = createSeededRepo();
    const snapBefore = repo.getSnapshot();

    const destId = 'LOC-A-R3-S2-B1';
    const srcId = 'LOC-A-R1-S1-B1';

    const totalABefore = getWarehouseSkuTotal(snapBefore, 'WH-A', 'SKU-RFID-A');
    const totalBBefore = getWarehouseSkuTotal(snapBefore, 'WH-A', 'SKU-RFID-B');
    const srcABefore = getBucketQty(snapBefore, 'WH-A', srcId, 'SKU-RFID-A');
    const srcBBefore = getBucketQty(snapBefore, 'WH-A', srcId, 'SKU-RFID-B');
    const dstABefore = getBucketQty(snapBefore, 'WH-A', destId, 'SKU-RFID-A');
    const dstBBefore = getBucketQty(snapBefore, 'WH-A', destId, 'SKU-RFID-B');
    const transferDocCountBefore = snapBefore.transferDocuments.length;
    const receiptCountBefore = snapBefore.receivingDocuments.length;

    const batch = validateScannedBatchForLocationTransfer(snapBefore, {
      rawEpcCodes: ['EPC79661087', 'EPC79664093', 'EPC79665596'],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(batch.recordedValidEpcs.length, 3);
    assert.equal(batch.recordedInvalidEpcs.length, 0);

    const res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-COMPLETE-001',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });

    assert.equal(res.success, true);
    assert.equal(res.operationRecord?.movedCount, 3);
    assert.equal(res.operationRecord?.destinationLocationId, destId);

    const snapAfter = repo.getSnapshot();

    // Every moved EPC updated ONLY locationId; warehouseId, skuId, ACTIVE preserved
    for (const code of ['EPC79661087', 'EPC79664093', 'EPC79665596']) {
      const entity = snapAfter.epcs.find((e) => e.epcCode === code);
      assert.ok(entity);
      assert.equal(entity.locationId, destId);
      assert.equal(entity.warehouseId, 'WH-A');
      assert.equal(entity.lifecycleState, 'ACTIVE');
    }

    // Source buckets decremented & destination buckets incremented
    assert.equal(
      getBucketQty(snapAfter, 'WH-A', srcId, 'SKU-RFID-A'),
      srcABefore - 1
    );
    assert.equal(
      getBucketQty(snapAfter, 'WH-A', srcId, 'SKU-RFID-B'),
      srcBBefore - 2
    );
    assert.equal(
      getBucketQty(snapAfter, 'WH-A', destId, 'SKU-RFID-A'),
      dstABefore + 1
    );
    assert.equal(
      getBucketQty(snapAfter, 'WH-A', destId, 'SKU-RFID-B'),
      dstBBefore + 2
    );

    // Strict warehouse-total conservation
    assert.equal(
      getWarehouseSkuTotal(snapAfter, 'WH-A', 'SKU-RFID-A'),
      totalABefore
    );
    assert.equal(
      getWarehouseSkuTotal(snapAfter, 'WH-A', 'SKU-RFID-B'),
      totalBBefore
    );

    // Zero P1 TransferDocument or P2 ReceivingDocument created
    assert.equal(snapAfter.transferDocuments.length, transferDocCountBefore);
    assert.equal(snapAfter.receivingDocuments.length, receiptCountBefore);
  }
);

// ============================================================================
// 8. FULL P1 -> P2 -> P3 CROSS-MODULE INTEGRATION (UNASSIGNED -> BIN)
// ============================================================================
runTest(
  'P3_CROSS_MODULE_INTEGRATION',
  'P3-T08_P1_TO_P2_TO_P3_FULL_LIFECYCLE_INTEGRATION',
  () => {
    const repo = createSeededRepo();
    const initialSnap = repo.getSnapshot();

    // Find an ACTIVE WH-A EPC from P1 fixtures (EPC-0008, SKU-RFID-A)
    const candidate = initialSnap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === 'ACTIVE' &&
        e.epcCode === 'EPC-0008'
    );
    assert.ok(candidate, 'Expected seeded P1 EPC-0008 in WH-A');
    const skuId = candidate.skuId;
    const epcCode = candidate.epcCode;

    // Step 1 (P1): Complete RFID outbound transfer WH-A -> WH-B for EPC-0008
    const p1Draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    p1Draft.recordedEpcs = [classifyEpcForP1(initialSnap, epcCode, 'WH-A')];
    const p1Res = completeTransferOutbound(repo, p1Draft);
    assert.equal(p1Res.success, true, p1Res.errorMessage);
    assert.ok(p1Res.document);
    const dispatchedDoc = p1Res.document;

    // Step 2 (P2): Receive EPC-0008 at WH-B (leaves EPC ACTIVE in WH-B with locationId = null)
    const p2Validated = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      dispatchedDoc,
      [epcCode]
    );
    const p2Merged = mergeP2ValidatedEpcs([], [], p2Validated);
    assert.equal(p2Merged.recordedValidEpcs.length, 1);
    assert.equal(p2Merged.recordedInvalidEpcs.length, 0);

    const p2Complete = completeRfidReceipt(repo, {
      transferId: dispatchedDoc.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: p2Merged.recordedValidEpcs,
      recordedInvalidEpcs: p2Merged.recordedInvalidEpcs,
    });
    assert.equal(p2Complete.success, true, p2Complete.errorMessage);

    const afterP2 = repo.getSnapshot();
    const epcAfterP2 = afterP2.epcs.find((e) => e.id === candidate.id);
    assert.ok(epcAfterP2);
    assert.equal(epcAfterP2.warehouseId, 'WH-B');
    assert.equal(epcAfterP2.lifecycleState, 'ACTIVE');
    assert.equal(epcAfterP2.locationId, 'RECEIVING-BAY-B');

    const whBTotalBeforeP3 = getWarehouseSkuTotal(afterP2, 'WH-B', skuId);
    const whBReceivingBayBeforeP3 = getBucketQty(afterP2, 'WH-B', 'RECEIVING-BAY-B', skuId);
    const whBDestBin = 'LOC-B-R3-S2-B1';
    const whBBinBeforeP3 = getBucketQty(afterP2, 'WH-B', whBDestBin, skuId);
    const p1DocBeforeP3 = JSON.stringify(
      afterP2.transferDocuments.find((d) => d.id === dispatchedDoc.id)
    );
    const receivingDocsBeforeP3 = JSON.stringify(afterP2.receivingDocuments);

    // Step 3 (P3): Put away EPC-0008 from RECEIVING-BAY-B into WH-B leaf bin LOC-B-R3-S2-B1
    const p3Batch = validateScannedBatchForLocationTransfer(afterP2, {
      rawEpcCodes: [epcCode],
      activeWarehouseId: 'WH-B',
      destinationLocationId: whBDestBin,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(p3Batch.recordedValidEpcs.length, 1);
    assert.equal(p3Batch.recordedInvalidEpcs.length, 0);

    const p3Res = completeLocationTransfer(repo, {
      operationId: 'OP-P3-PUTAWAY-E2E',
      activeWarehouseId: 'WH-B',
      destinationLocationId: whBDestBin,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: p3Batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(p3Res.success, true, p3Res.errorMessage);

    const afterP3 = repo.getSnapshot();
    const epcAfterP3 = afterP3.epcs.find((e) => e.id === candidate.id);
    assert.ok(epcAfterP3);
    assert.equal(epcAfterP3.warehouseId, 'WH-B');
    assert.equal(epcAfterP3.locationId, whBDestBin);
    assert.equal(epcAfterP3.lifecycleState, 'ACTIVE');

    // Receiving bay bucket decremented, destination bin incremented, WH-B total conserved
    assert.equal(
      getBucketQty(afterP3, 'WH-B', 'RECEIVING-BAY-B', skuId),
      whBReceivingBayBeforeP3 - 1
    );
    assert.equal(
      getBucketQty(afterP3, 'WH-B', whBDestBin, skuId),
      whBBinBeforeP3 + 1
    );
    assert.equal(
      getWarehouseSkuTotal(afterP3, 'WH-B', skuId),
      whBTotalBeforeP3
    );

    // Historical P1 & P2 documents completely untouched
    assert.equal(
      JSON.stringify(
        afterP3.transferDocuments.find((d) => d.id === dispatchedDoc.id)
      ),
      p1DocBeforeP3
    );
    assert.equal(
      JSON.stringify(afterP3.receivingDocuments),
      receivingDocsBeforeP3
    );
  }
);

// ============================================================================
// 9. LOCAL SCAN END-TO-END COMPLETION & SKU MISMATCH REJECTION
// ============================================================================
runTest(
  'P3_LOCAL_SCAN_FLOW',
  'P3-T09_LOCAL_SCAN_VALID_AND_SKU_MISMATCH_BLOCK',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const destId = 'LOC-A-R3-S2-B2';

    const localMixed = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: ['EPC79661087', 'EPC79664093'], // SKU-RFID-A (valid) + SKU-RFID-B (mismatch)
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.LOCAL,
      selectedSkuId: 'SKU-RFID-A',
    });

    assert.equal(localMixed.recordedValidEpcs.length, 1);
    assert.equal(localMixed.recordedInvalidEpcs.length, 1);
    assert.equal(
      localMixed.recordedInvalidEpcs[0].validationOutcome,
      P3EpcValidationOutcome.INVALID_SKU_MISMATCH
    );

    // Blocked until invalid SKU mismatch EPC is removed
    const blocked = completeLocationTransfer(repo, {
      operationId: 'OP-LOCAL-BLOCK',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.LOCAL,
      selectedSkuId: 'SKU-RFID-A',
      recordedValidEpcs: localMixed.recordedValidEpcs,
      recordedInvalidEpcs: localMixed.recordedInvalidEpcs,
    });
    assert.equal(blocked.success, false);
    assert.equal(blocked.errorCode, 'HAS_INVALID_EPCS');

    // After removing mismatched EPC, completion succeeds for SKU-RFID-A EPC
    const ok = completeLocationTransfer(repo, {
      operationId: 'OP-LOCAL-OK',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.LOCAL,
      selectedSkuId: 'SKU-RFID-A',
      recordedValidEpcs: localMixed.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(ok.success, true);
    assert.equal(
      repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC79661087')
        ?.locationId,
      destId
    );
  }
);

// ============================================================================
// 10. CONTROLLED FAILURE ATOMIC ROLLBACK (ZERO PARTIAL MUTATION)
// ============================================================================
runTest(
  'P3_TRANSACTION_SAFETY',
  'P3-T10_CONTROLLED_FAILURE_ATOMIC_ROLLBACK',
  () => {
    const repo = createSeededRepo();
    const snapBefore = repo.getSnapshot();
    const snapBeforeJson = JSON.stringify(snapBefore);

    const batch = validateScannedBatchForLocationTransfer(snapBefore, {
      rawEpcCodes: ['EPC79661087', 'EPC79664093', 'EPC79665596'],
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });

    const failed = completeLocationTransfer(repo, {
      operationId: 'OP-ROLLBACK-TEST',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
      injectControlledFailure: { reason: 'Simulated P3 transaction failure' },
    });

    assert.equal(failed.success, false);
    assert.equal(failed.errorCode, 'CONTROLLED_FAILURE_INJECTED');
    assert.equal(JSON.stringify(repo.getSnapshot()), snapBeforeJson);
  }
);

// ============================================================================
// 11. DUPLICATE COMPLETION IDEMPOTENCY (OPERATION ID)
// ============================================================================
runTest(
  'P3_TRANSACTION_SAFETY',
  'P3-T11_DUPLICATE_COMPLETION_IDEMPOTENCY',
  () => {
    const repo = createSeededRepo();
    const snapBefore = repo.getSnapshot();
    const destId = 'LOC-A-R3-S2-B1';

    const batch = validateScannedBatchForLocationTransfer(snapBefore, {
      rawEpcCodes: ['EPC79661087'],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });

    const first = completeLocationTransfer(repo, {
      operationId: 'OP-IDEMPOTENT-001',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(first.success, true);
    assert.equal(first.alreadyCompleted, false);

    const snapAfterFirstJson = JSON.stringify(repo.getSnapshot());

    // Duplicate retry with same operationId must be idempotent & never double-move
    const second = completeLocationTransfer(repo, {
      operationId: 'OP-IDEMPOTENT-001',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(second.success, true);
    assert.equal(second.alreadyCompleted, true);
    assert.equal(JSON.stringify(repo.getSnapshot()), snapAfterFirstJson);
  }
);

// ============================================================================
// 12. SOURCE INVENTORY INCONSISTENCY & DRIFT REJECTION
// ============================================================================
runTest(
  'P3_TRANSACTION_SAFETY',
  'P3-T12_SOURCE_INVENTORY_INCONSISTENCY_AND_DRIFT_REJECTION',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const destId = 'LOC-A-R3-S2-B1';

    const batch = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: ['EPC79661087'],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });

    // Corrupt source inventory bucket to 0 (simulating stock mismatch) -> must reject without negative/fabricated stock
    repo.commitDomainUpdate((draft) => {
      for (const rec of draft.inventoryRecords) {
        if (
          rec.warehouseId === 'WH-A' &&
          rec.locationId === 'LOC-A-R1-S1-B1' &&
          rec.skuId === 'SKU-RFID-A'
        ) {
          rec.quantity = 0;
        }
      }
      return draft;
    });

    const snapCorruptedJson = JSON.stringify(repo.getSnapshot());
    const rejectedInconsistent = completeLocationTransfer(repo, {
      operationId: 'OP-INCONSISTENT-001',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: batch.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(rejectedInconsistent.success, false);
    assert.equal(
      rejectedInconsistent.errorCode,
      'SOURCE_INVENTORY_INCONSISTENT'
    );
    assert.equal(JSON.stringify(repo.getSnapshot()), snapCorruptedJson);

    // Drift detection: EPC becomes SOLD after Ghi nhận -> must reject and refresh invalid list
    const repo2 = createSeededRepo();
    const batch2 = validateScannedBatchForLocationTransfer(repo2.getSnapshot(), {
      rawEpcCodes: ['EPC79661087'],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    repo2.commitDomainUpdate((draft) => {
      const entity = draft.epcs.find((e) => e.epcCode === 'EPC79661087');
      if (entity) entity.lifecycleState = 'SOLD';
      return draft;
    });

    const drifted = completeLocationTransfer(repo2, {
      operationId: 'OP-DRIFT-001',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destId,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: batch2.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(drifted.success, false);
    assert.equal(drifted.errorCode, 'HAS_INVALID_EPCS');
    assert.equal(drifted.refreshedInvalidEpcs?.length, 1);
    assert.equal(
      drifted.refreshedInvalidEpcs?.[0].validationOutcome,
      P3EpcValidationOutcome.INVALID_SOLD
    );
  }
);

// ============================================================================
// 13. EMPTY / ALL-INVALID COMPLETION REJECTION & PENDING SCAN BLOCK
// ============================================================================
runTest(
  'P3_COMPLETION_GATES',
  'P3-T13_EMPTY_VALID_AND_PENDING_SCAN_REJECTED',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();

    const noValid = evaluateLocationTransferEligibilityAgainstDataset(snap, {
      operationId: 'OP-EMPTY',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: [],
      recordedInvalidEpcs: [],
    });
    assert.equal(noValid.eligible, false);
    assert.equal(noValid.errorCode, 'NO_VALID_EPCS');

    const pendingScan = evaluateLocationTransferEligibilityAgainstDataset(snap, {
      operationId: 'OP-PENDING-SCAN',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: [],
      recordedInvalidEpcs: [],
      hasPendingScanAttempt: true,
    });
    assert.equal(pendingScan.eligible, false);
    assert.equal(pendingScan.errorCode, 'PENDING_SCAN_ATTEMPT');
  }
);

// ============================================================================
// 14. NAVIGATION GUARD RULES (PENDING SCAN, ACTIVE RESULTS, SEAMLESS DETAIL)
// ============================================================================
runTest('P3_NAVIGATION_GUARD', 'P3-T14_NAVIGATION_GUARD_MATRIX', () => {
  // Leaving EPC scanner with pending captures -> blocked
  const scanBlock = evaluateLocationNavigationGuard({
    fromPath: P3_ROUTE_PATHS.EPC_SCANNER,
    toPath: P3_ROUTE_PATHS.SETUP,
    hasPendingScanAttempt: true,
    hasActiveResults: false,
  });
  assert.equal(scanBlock.blocked, true);
  assert.equal(scanBlock.reason, 'P3_PENDING_SCAN_ATTEMPT');

  // Leaving EPC scanner AFTER Ghi nhận cleared pending scan -> allowed
  const afterRecord = evaluateLocationNavigationGuard({
    fromPath: P3_ROUTE_PATHS.EPC_SCANNER,
    toPath: P3_ROUTE_PATHS.RESULTS,
    hasPendingScanAttempt: false,
    hasActiveResults: true,
  });
  assert.equal(afterRecord.blocked, false);

  // Seamless RESULTS <-> EPC_DETAIL inspection
  const toDetail = evaluateLocationNavigationGuard({
    fromPath: P3_ROUTE_PATHS.RESULTS,
    toPath: P3_ROUTE_PATHS.EPC_DETAIL,
    hasPendingScanAttempt: false,
    hasActiveResults: true,
  });
  assert.equal(toDetail.blocked, false);

  const backToResults = evaluateLocationNavigationGuard({
    fromPath: P3_ROUTE_PATHS.EPC_DETAIL,
    toPath: P3_ROUTE_PATHS.RESULTS,
    hasPendingScanAttempt: false,
    hasActiveResults: true,
  });
  assert.equal(backToResults.blocked, false);

  // Leaving RESULTS to Setup/Home while uncompleted results exist -> blocked
  const leaveResults = evaluateLocationNavigationGuard({
    fromPath: P3_ROUTE_PATHS.RESULTS,
    toPath: P3_ROUTE_PATHS.SETUP,
    hasPendingScanAttempt: false,
    hasActiveResults: true,
  });
  assert.equal(leaveResults.blocked, true);
  assert.equal(leaveResults.reason, 'P3_ACTIVE_RESULTS');

  // Leaving RESULTS after completion/reset clears hasActiveResults -> allowed
  const afterComplete = evaluateLocationNavigationGuard({
    fromPath: P3_ROUTE_PATHS.RESULTS,
    toPath: P3_ROUTE_PATHS.SETUP,
    hasPendingScanAttempt: false,
    hasActiveResults: false,
  });
  assert.equal(afterComplete.blocked, false);
});

// ============================================================================
// 15. DYNAMIC DEMO SCENARIO BUILDER COVERAGE (ALL 12 SCENARIOS)
// ============================================================================
runTest('P3_DEMO_SCENARIOS', 'P3-T15_ALL_12_SCAN_SCENARIOS_DYNAMIC', () => {
  const repo = createSeededRepo();
  const snap = repo.getSnapshot();
  const scenarios = buildP3ScanScenarios(snap, {
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });

  assert.equal(scenarios.length, 12);
  for (const s of scenarios) {
    assert.ok(
      s.initialBurst.length + s.resumeBurst.length > 0,
      `Scenario ${s.id} must resolve at least one live EPC code`
    );
  }

  // Verify selectable leaf bins in WH-A and WH-B (4 storage bins + 1 default receiving bay)
  assert.equal(getSelectableLeafBinsForWarehouse(snap, 'WH-A').length, 5);
  assert.equal(getSelectableLeafBinsForWarehouse(snap, 'WH-B').length, 5);
  assert.ok(
    snap.locations
      .filter((l) => l.locationType === LocationType.BIN)
      .every((b) => Boolean(b.qrCode && b.parentLocationId))
  );
});

// ============================================================================
// 16. ROUTES, MODULE REGISTRY, PHASE 03A BASELINE & TRACEABILITY INTEGRITY
// ============================================================================
runTest(
  'P3_TRACEABILITY_AND_BASELINE',
  'P3-T16_REGISTRY_ROUTES_AND_27_NODE_TRACEABILITY',
  () => {
    // Foundation entry route preserved (upgraded to LIST in Phase 08 Refinement #13 REQ-07)
    assert.equal(
      ROUTE_REGISTRY['/locations/transfer'].routeId,
      P3_ROUTE_IDS.LIST
    );
    assert.equal(ROUTE_REGISTRY['/locations/transfer'].moduleId, 'P3');

    // Extended P3 routes registered cleanly (SETUP, DETAIL, QR_SCANNER, EPC_SCANNER, RESULTS, EPC_DETAIL)
    const p3Extended = listExtendedModuleRoutes().filter(
      (r) => r.moduleId === 'P3'
    );
    assert.equal(p3Extended.length, 6);
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P3_ROUTE_PATHS.QR_SCANNER)
        .routeId,
      P3_ROUTE_IDS.QR_SCANNER
    );
    assert.equal(
      defaultRouteRegistry.resolveRouteDefinition(P3_ROUTE_PATHS.RESULTS)
        .routeId,
      P3_ROUTE_IDS.RESULTS
    );

    // MODULE_REGISTRY & PHASE_03A_BASELINE
    assert.equal(
      MODULE_REGISTRY.P3.implementationStatus,
      ModuleImplementationStatus.IMPLEMENTED
    );
    assert.equal(MODULE_REGISTRY.P3.sourceNodeIds.length, 27);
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

    // Traceability registry: 27 nodes, 27 decisions, 15 unresolved production rules, 29/04 Master Authority
    assert.equal(P3_SOURCE_NODE_REGISTRY.length, 27);
    assert.equal(P3_PROTOTYPE_DECISIONS.length, 27);
    assert.equal(P3_UNRESOLVED_PRODUCTION_RULES.length, 15);
    assert.deepEqual(
      [...P3_FIGMA_SOURCE_META.masterVisualAuthorityNodes],
      ['2460:2235', '2460:2312']
    );

    // Red-framed old result frames superseded by 29/04 Masters
    const oldValid = P3_SOURCE_NODE_REGISTRY.find(
      (n) => n.nodeId === '2458:3511'
    );
    const oldInvalid = P3_SOURCE_NODE_REGISTRY.find(
      (n) => n.nodeId === '2458:3610'
    );
    const readyFrame = P3_SOURCE_NODE_REGISTRY.find(
      (n) => n.nodeId === '2458:4104'
    );
    assert.equal(oldValid?.disposition, 'SUPERSEDED_BY_UPDATE');
    assert.equal(oldValid?.visualAuthorityMasterNodeId, '2460:2235');
    assert.equal(oldInvalid?.disposition, 'SUPERSEDED_BY_UPDATE');
    assert.equal(oldInvalid?.visualAuthorityMasterNodeId, '2460:2312');
    assert.equal(readyFrame?.disposition, 'INHERIT_UPDATED_UI');
    assert.equal(readyFrame?.visualAuthorityMasterNodeId, '2460:2235');
  }
);

// ============================================================================
// 17. HONEST INTERACTIVE BROWSER VERIFICATION RECORD (NOT_RUN)
// ============================================================================
recordNotRun(
  'INTERACTIVE_BROWSER_QC',
  'P3-B01_INTERACTIVE_BROWSER_UI_320_392_440',
  'Headless browser runtime is not available in this CLI environment; interactive UI and responsive viewport inspection at 320px/392px/440px remain NOT_RUN and require manual/Playwright verification in Preview.'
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
        'HMK RFID Mobile App v1.3.0 — Phase 03A P3 Location Transfer Suite',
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
