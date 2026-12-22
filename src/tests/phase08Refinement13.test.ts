/**
 * Phase 08 — Human-Led UI/UX Refinement #13 Automated Test Suite
 * P3 — Chuyển vị trí (Location Transfer):
 *   REQ-01: 4-Level Location Hierarchy & Flexible Destination Scope (Kho -> Phòng -> Kệ -> Ô)
 *   REQ-02: Destination-Scoped SKU/EPC Snapshot & "Danh sách SKU cần chuyển" Wording
 *   REQ-03: Bulk SKU Management inside "Chưa quét" Tab & Standalone Section Removal
 *   REQ-04: Result Screen Simplification (No Local Scan on Result Screen)
 *   REQ-05: Local Scan SKU Scope Consistency (Strict selectedSkuId Emission)
 *   REQ-06: Post-Completion Navigation Bug Fix & Primary Blue Success Dialog CTA
 *   REQ-07: Location Transfer History List & Read-Only Movement Detail
 *
 * Covers all 8 Mandatory Test Groups (A–H) and AC-01..AC-41.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  defaultRouteRegistry,
  listExtendedModuleRoutes,
  ROUTE_REGISTRY,
} from '../app/RouteRegistry';
import {
  buildP3WarehouseScopeId,
  EMPTY_P3_LIST_FILTERS,
  LocationScanMode,
  P3EpcValidationOutcome,
} from '../domain/models/locationTransfer';
import {
  captureLocationExpectedSnapshot,
} from '../modules/stocktake/services/stocktakeSnapshotService';
import {
  P3_ROUTE_IDS,
  P3_ROUTE_PATHS,
  registerP3Routes,
} from '../modules/location-transfer/p3Routes';
import {
  buildP3LocalScanScenarios,
  buildP3ScanScenarios,
  ensureP3FixturesSeeded,
} from '../modules/location-transfer/services/locationFixtureProvider';
import {
  formatLocationDisplayLabel,
  getSelectableP3ScopesForWarehouse,
  resolveP3DestinationScope,
  validateQrCodeForDestinationScope,
} from '../modules/location-transfer/services/locationHierarchyService';
import { evaluateLocationNavigationGuard } from '../modules/location-transfer/services/locationNavigationGuard';
import {
  filterLocationTransferRecords,
  getNormalizedLocationTransfersForWarehouse,
  groupMovedEpcsBySku,
} from '../modules/location-transfer/services/locationTransferListSelectors';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  completeLocationTransfer as rawCompleteLocationTransfer,
  evaluateLocationTransferEligibilityAgainstDataset,
} from '../modules/location-transfer/services/locationTransferService';
import {
  buildP3LocationScopeSnapshot,
  buildP3WarehouseMovableSkuCatalog,
  computeP3UnscannedLocalSkus,
  groupP3RecordedEpcsBySku,
  mergeP3ScanBatchIntoOperation,
  removeSkusFromP3Operation,
  validateScannedEpcForLocationTransfer,
} from '../modules/location-transfer/services/locationTransferValidation';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import { resolveModuleReturnDestination } from '../services/navigation/returnToListPolicy';
import { MockDomainRepository } from '../services/repositories/mockRepository';
import { validateDomainDataset } from '../services/repositories/domainValidation';

const completeLocationTransfer: typeof rawCompleteLocationTransfer = (
  repo,
  params
) =>
  rawCompleteLocationTransfer(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });

let passed = 0;
let failed = 0;

function runTest(group: string, name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] (${group}) ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] (${group}) ${name}`);
    console.error(err);
  }
}

function createSeededRepo(): MockDomainRepository {
  const repo = new MockDomainRepository(undefined);
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  return repo;
}

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

registerP3Routes(defaultRouteRegistry);

console.log('=== PHASE 08 — REFINEMENT #13: P3 LOCATION TRANSFER TESTS ===');

// ============================================================================
// GROUP A — 4-LEVEL LOCATION HIERARCHY & FLEXIBLE DESTINATION SCOPE (REQ-01)
// ============================================================================
runTest('GROUP_A', 'A1_RESOLVE_ALL_4_LEVELS_AND_PHYSICAL_MAPPING', () => {
  const repo = createSeededRepo();
  const snap = repo.getSnapshot();

  // Superseded by Refinement #17 A05: WAREHOUSE-only is NOT an eligible P3 storage destination
  const whRes = resolveP3DestinationScope(
    snap,
    'WH-A',
    buildP3WarehouseScopeId('WH-A')
  );
  assert.equal(whRes.valid, false);
  assert.equal(whRes.errorCode, 'NOT_STORAGE_DESTINATION');

  const roomRes = resolveP3DestinationScope(snap, 'WH-A', 'LOC-A-R3');
  assert.equal(roomRes.valid, true);
  assert.equal(roomRes.scope?.scopeLevel, 'ROOM');
  assert.equal(roomRes.scope?.targetPhysicalLocationId, 'LOC-A-R3');
  assert.equal(roomRes.scope?.fullPath, 'Kho A > Phòng 3');

  const shelfRes = resolveP3DestinationScope(snap, 'WH-A', 'LOC-A-R3-S2');
  assert.equal(shelfRes.valid, true);
  assert.equal(shelfRes.scope?.scopeLevel, 'SHELF');
  assert.equal(shelfRes.scope?.targetPhysicalLocationId, 'LOC-A-R3-S2');
  assert.equal(shelfRes.scope?.fullPath, 'Kho A > Phòng 3 > Kệ 2');

  const binRes = resolveP3DestinationScope(snap, 'WH-A', 'LOC-A-R3-S2-B1');
  assert.equal(binRes.valid, true);
  assert.equal(binRes.scope?.scopeLevel, 'BIN');
  assert.equal(binRes.scope?.targetPhysicalLocationId, 'LOC-A-R3-S2-B1');
  assert.equal(binRes.scope?.fullPath, 'Kho A > Phòng 3 > Kệ 2 > Ô 2.1');

  // Cross-warehouse isolation enforced
  const wrongWh = resolveP3DestinationScope(snap, 'WH-A', 'LOC-B-R1');
  assert.equal(wrongWh.valid, false);
  assert.equal(wrongWh.errorCode, 'WRONG_WAREHOUSE');
});

runTest('GROUP_A', 'A2_QR_VALIDATION_SUPPORTS_STORAGE_DESTINATIONS_AND_BLOCKS_WH_ONLY', () => {
  const repo = createSeededRepo();
  const snap = repo.getSnapshot();

  // Superseded by Refinement #17 A05: QR-WH-* blocked with NOT_STORAGE_DESTINATION
  const qrWh = validateQrCodeForDestinationScope(snap, 'QR-WH-A', 'WH-A');
  assert.equal(qrWh.valid, false);
  assert.equal(qrWh.errorCode, 'NOT_STORAGE_DESTINATION');

  const qrRoom = validateQrCodeForDestinationScope(snap, 'QR-LOC-A-R3', 'WH-A');
  assert.equal(qrRoom.valid, true);
  assert.equal(qrRoom.scope?.scopeLevel, 'ROOM');
  assert.equal(qrRoom.scope?.roomId, 'LOC-A-R3');
  assert.equal(qrRoom.scope?.shelfId, null);

  const qrShelf = validateQrCodeForDestinationScope(
    snap,
    'QR-LOC-A-R3-S2',
    'WH-A'
  );
  assert.equal(qrShelf.valid, true);
  assert.equal(qrShelf.scope?.scopeLevel, 'SHELF');
  assert.equal(qrShelf.scope?.roomId, 'LOC-A-R3');
  assert.equal(qrShelf.scope?.shelfId, 'LOC-A-R3-S2');
  assert.equal(qrShelf.scope?.binId, null);

  const qrBin = validateQrCodeForDestinationScope(
    snap,
    'QR-LOC-A-R3-S2-B1',
    'WH-A'
  );
  assert.equal(qrBin.valid, true);
  assert.equal(qrBin.scope?.scopeLevel, 'BIN');
  assert.equal(qrBin.scope?.binId, 'LOC-A-R3-S2-B1');

  const wrongWhQr = validateQrCodeForDestinationScope(
    snap,
    'QR-LOC-B-R1',
    'WH-A'
  );
  assert.equal(wrongWhQr.valid, false);
  assert.equal(wrongWhQr.errorCode, 'WRONG_WAREHOUSE');

  const scopes = getSelectableP3ScopesForWarehouse(snap, 'WH-A');
  assert.equal(scopes.some((s) => s.scope.scopeLevel === 'WAREHOUSE'), false);
  assert.ok(scopes.some((s) => s.scope.scopeLevel === 'ROOM'));
  assert.ok(scopes.some((s) => s.scope.scopeLevel === 'SHELF'));
  assert.ok(scopes.some((s) => s.scope.scopeLevel === 'BIN'));
});

runTest('GROUP_A', 'A3_COMPLETE_TRANSFER_AT_ROOM_SHELF_AND_WAREHOUSE_LEVELS', () => {
  const repo = createSeededRepo();
  const initialLocationCount = repo.getSnapshot().locations.length;

  // 1. Move EPC79661087 (at LOC-A-R1-S1-B1) to ROOM level LOC-A-R3
  const snap1 = repo.getSnapshot();
  const validRoomEpc = validateScannedEpcForLocationTransfer(snap1, {
    epcCode: 'EPC79661087',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(
    validRoomEpc.validationOutcome,
    P3EpcValidationOutcome.VALID_LOCATION_TRANSFER
  );

  const resRoom = completeLocationTransfer(repo, {
    operationId: 'R13-OP-ROOM',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
    recordedValidEpcs: [validRoomEpc],
    recordedInvalidEpcs: [],
  });
  assert.equal(resRoom.success, true);
  assert.equal(resRoom.operationRecord?.destinationScopeLevel, 'ROOM');
  assert.equal(resRoom.operationRecord?.documentCode, 'CVT-001');
  assert.equal(
    repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC79661087')
      ?.locationId,
    'LOC-A-R3'
  );
  assert.equal(
    validateDomainDataset(repo.getSnapshot()).valid,
    true,
    'Dataset must stay valid after ROOM transfer'
  );

  // 2. Move EPC79664093 (at LOC-A-R1-S1-B1) to SHELF level LOC-A-R3-S2
  const validShelfEpc = validateScannedEpcForLocationTransfer(
    repo.getSnapshot(),
    {
      epcCode: 'EPC79664093',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    }
  );
  const resShelf = completeLocationTransfer(repo, {
    operationId: 'R13-OP-SHELF',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
    recordedValidEpcs: [validShelfEpc],
    recordedInvalidEpcs: [],
  });
  assert.equal(resShelf.success, true);
  assert.equal(resShelf.operationRecord?.destinationScopeLevel, 'SHELF');
  assert.equal(resShelf.operationRecord?.documentCode, 'CVT-002');
  assert.equal(
    repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC79664093')
      ?.locationId,
    'LOC-A-R3-S2'
  );
  assert.equal(validateDomainDataset(repo.getSnapshot()).valid, true);

  // 3. Move EPC79665596 (at LOC-A-R1-S1-B1) to BIN level LOC-A-R3-S2-B1 & reject WAREHOUSE-only scope (Refinement #17 A05)
  const validBinEpc = validateScannedEpcForLocationTransfer(repo.getSnapshot(), {
    epcCode: 'EPC79665596',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(
    validBinEpc.validationOutcome,
    P3EpcValidationOutcome.VALID_LOCATION_TRANSFER
  );

  const whScopeId = buildP3WarehouseScopeId('WH-A');
  const blockedWhRes = completeLocationTransfer(repo, {
    operationId: 'R13-OP-WH-BLOCKED',
    activeWarehouseId: 'WH-A',
    destinationLocationId: whScopeId,
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
    recordedValidEpcs: [validBinEpc],
    recordedInvalidEpcs: [],
  });
  assert.equal(blockedWhRes.success, false);
  assert.equal(blockedWhRes.errorCode, 'INVALID_DESTINATION');

  const resBin = completeLocationTransfer(repo, {
    operationId: 'R13-OP-BIN',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
    recordedValidEpcs: [validBinEpc],
    recordedInvalidEpcs: [],
  });
  assert.equal(resBin.success, true);
  assert.equal(resBin.operationRecord?.destinationScopeLevel, 'BIN');
  assert.equal(resBin.operationRecord?.documentCode, 'CVT-003');
  assert.equal(
    repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC79665596')
      ?.locationId,
    'LOC-A-R3-S2-B1'
  );
  // Zero synthetic Location entities created!
  assert.equal(repo.getSnapshot().locations.length, initialLocationCount);
  assert.equal(validateDomainDataset(repo.getSnapshot()).valid, true);
});

runTest('GROUP_A', 'A4_SETUP_SCREEN_HAS_4_DROPDOWNS_AND_ZERO_HELPER_TEXT', () => {
  const setupSource = readSource(
    'src/modules/location-transfer/screens/LocationTransferSetupScreen.tsx'
  );
  assert.ok(setupSource.includes('aria-label="Chọn Kho"'));
  assert.ok(setupSource.includes('aria-label="Chọn Phòng"'));
  assert.ok(setupSource.includes('aria-label="Chọn Kệ"'));
  assert.ok(setupSource.includes('aria-label="Chọn Ô"'));
  assert.equal(
    setupSource.includes('Chọn từ cấu trúc phân cấp'),
    false,
    'Hierarchy helper text must be completely removed'
  );
});

// ============================================================================
// GROUP B — DESTINATION-SCOPED SKU SNAPSHOT & WORDING (REQ-02)
// ============================================================================
runTest('GROUP_B', 'B1_DESTINATION_SCOPED_SNAPSHOT_DEDUPLICATED_AND_ACCURATE', () => {
  const repo = createSeededRepo();
  const snap = repo.getSnapshot();

  // Bin LOC-A-R1-S1-B1 has 3 seeded ACTIVE EPCs: EPC79661087 (SKU-RFID-A) + EPC79664093, EPC79665596 (SKU-RFID-B)
  const binSnapshot = buildP3LocationScopeSnapshot(
    snap,
    'WH-A',
    'LOC-A-R1-S1-B1'
  );
  assert.ok(binSnapshot);
  assert.equal(binSnapshot.scopeLevel, 'BIN');
  assert.equal(binSnapshot.totalEpcCount, 3);
  assert.equal(binSnapshot.skuItems.length, 2);

  // Room LOC-A-R1 includes LOC-A-R1-S1-B1 without double counting
  const roomSnapshot = buildP3LocationScopeSnapshot(snap, 'WH-A', 'LOC-A-R1');
  assert.ok(roomSnapshot);
  assert.equal(roomSnapshot.scopeLevel, 'ROOM');
  assert.equal(roomSnapshot.totalEpcCount, 3);
  const allEpcIds = roomSnapshot.skuItems.flatMap((s) =>
    s.epcs.map((e) => e.epcId)
  );
  assert.equal(new Set(allEpcIds).size, allEpcIds.length);

  // Empty Bin LOC-A-R3-S2-B1 has 0 EPCs in snapshot (zero fabricated SKUs)
  const emptyBinSnap = buildP3LocationScopeSnapshot(
    snap,
    'WH-A',
    'LOC-A-R3-S2-B1'
  );
  assert.ok(emptyBinSnap);
  assert.equal(emptyBinSnap.totalEpcCount, 0);
  assert.equal(emptyBinSnap.skuItems.length, 0);

  // Warehouse-only scope is rejected as a P3 destination snapshot, while warehouse-wide movable catalog exposes all movable EPCs across WH-A (Refinement #17 A01 & A05)
  const whSnap = buildP3LocationScopeSnapshot(
    snap,
    'WH-A',
    buildP3WarehouseScopeId('WH-A')
  );
  assert.equal(whSnap, null);

  const movableCatalog = buildP3WarehouseMovableSkuCatalog(
    snap,
    'WH-A',
    'LOC-A-R3-S2-B1'
  );
  assert.ok(movableCatalog);
  assert.ok(movableCatalog.totalMovableEpcCount >= 4);
  const movableEpcIds = movableCatalog.skuItems.flatMap((s) =>
    s.epcs.map((e) => e.epcId)
  );
  assert.equal(new Set(movableEpcIds).size, movableEpcIds.length);

  // Unscanned SKU count hydration attaches snapshotEpcCount and expectedMovableEpcCount
  const grouping = groupP3RecordedEpcsBySku([], []);
  const unscanned = computeP3UnscannedLocalSkus(
    snap,
    ['SKU-RFID-A', 'SKU-RFID-B'],
    grouping,
    binSnapshot,
    movableCatalog
  );
  assert.equal(unscanned.length, 2);
  assert.equal(
    unscanned.find((u) => u.skuId === 'SKU-RFID-A')?.snapshotEpcCount,
    1
  );
  assert.equal(
    unscanned.find((u) => u.skuId === 'SKU-RFID-B')?.snapshotEpcCount,
    2
  );
});

runTest('GROUP_B', 'B2_WORDING_UPDATED_TO_DANH_SACH_SKU_CAN_CHUYEN', () => {
  const panelSource = readSource(
    'src/modules/location-transfer/components/LocationTransferResultPanel.tsx'
  );
  const setupSource = readSource(
    'src/modules/location-transfer/screens/LocationTransferSetupScreen.tsx'
  );
  const resultSource = readSource(
    'src/modules/location-transfer/screens/LocationTransferResultScreen.tsx'
  );

  assert.ok(panelSource.includes('Danh sách SKU cần chuyển'));
  assert.equal(panelSource.includes('Danh sách EPC để chuyển'), false);
  assert.ok(setupSource.includes('Danh sách SKU cần chuyển'));
  assert.equal(setupSource.includes('Danh sách EPC để chuyển'), false);
  assert.ok(resultSource.includes('Danh sách SKU cần chuyển'));
  assert.equal(resultSource.includes('Danh sách EPC để chuyển'), false);
});

// ============================================================================
// GROUP C — BULK SKU MANAGEMENT INSIDE CHƯA QUÉT TAB (REQ-03)
// ============================================================================
runTest('GROUP_C', 'C1_STANDALONE_QUET_CU_THE_REMOVED_AND_BULK_MANAGEMENT_IN_TAB', () => {
  const setupSource = readSource(
    'src/modules/location-transfer/screens/LocationTransferSetupScreen.tsx'
  );
  const panelSource = readSource(
    'src/modules/location-transfer/components/LocationTransferResultPanel.tsx'
  );
  const pickerSource = readSource(
    'src/modules/location-transfer/components/LocationSkuPickerModal.tsx'
  );

  // Standalone section & illustrative rows removed
  assert.equal(setupSource.includes('Quét cụ thể'), false);
  assert.equal(setupSource.includes('Tìm và Thêm SKU'), false);
  assert.equal(setupSource.includes('ILLUSTRATIVE_DISABLED_SKUS'), false);

  // Bulk SKU management & picker wired cleanly
  assert.ok(setupSource.includes('LocationSkuPickerModal'));
  assert.ok(setupSource.includes('Xóa SKU đã chọn'));
  assert.ok(panelSource.includes('Thêm SKU'));
  assert.ok(panelSource.includes('Chọn tất cả'));
  assert.ok(pickerSource.includes('Tất cả'));
  assert.ok(pickerSource.includes('Đã chọn'));
  assert.ok(pickerSource.includes('Đã thêm'));

  // Redundant "Chưa quét" badge inside Chưa quét SKU cards removed
  assert.equal(
    panelSource.includes('bg-[#F3F4F6] text-[#4A5565] text-[11px] font-semibold">\n                      Chưa quét'),
    false
  );
});

runTest('GROUP_C', 'C2_REMOVE_SKUS_FROM_OPERATION_SAFE_NON_DESTRUCTIVE', () => {
  const repo = createSeededRepo();
  const snap = repo.getSnapshot();
  const epcA = validateScannedEpcForLocationTransfer(snap, {
    epcCode: 'EPC79661087',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  const epcB = validateScannedEpcForLocationTransfer(snap, {
    epcCode: 'EPC79664093',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });

  const op = mergeP3ScanBatchIntoOperation(null, {
    operationId: 'OP-BULK-RM',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    destinationLocationPath: 'Kho A > Phòng 3 > Kệ 2 > Ô 2.1',
    destinationScopeLevel: 'BIN',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
    selectedSkuCode: null,
    recordedValidEpcs: [epcA, epcB],
    recordedInvalidEpcs: [],
    nowIso: new Date().toISOString(),
  });

  const removed = removeSkusFromP3Operation(op, ['SKU-RFID-A']);
  assert.equal(removed.removedValidCount, 1);
  assert.equal(removed.operation.recordedValidEpcs.length, 1);
  assert.equal(removed.operation.recordedValidEpcs[0].skuId, 'SKU-RFID-B');

  // Master EPC data completely untouched
  assert.equal(
    repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC79661087')
      ?.locationId,
    'LOC-A-R1-S1-B1'
  );
});

// ============================================================================
// GROUP D — RESULT SCREEN SIMPLIFICATION (REQ-04)
// ============================================================================
runTest('GROUP_D', 'D1_RESULT_SCREEN_DISABLES_LOCAL_SCAN_AND_KEEPS_GLOBAL_SCAN', () => {
  const resultSource = readSource(
    'src/modules/location-transfer/screens/LocationTransferResultScreen.tsx'
  );
  assert.ok(resultSource.includes('allowLocalScan={false}'));
  assert.ok(resultSource.includes('allowBulkSkuManagement={false}'));
  assert.equal(resultSource.includes('onStartLocalScan='), false);
  assert.ok(resultSource.includes('Quét bổ sung (Global Scan)'));
  assert.ok(resultSource.includes('Hoàn thành & Chuyển'));
});

// ============================================================================
// GROUP E — LOCAL SCAN SKU SCOPE CONSISTENCY (REQ-05)
// ============================================================================
runTest('GROUP_E', 'E1_LOCAL_SCAN_SIMULATION_STRICTLY_EMITS_SELECTED_SKU_ONLY', () => {
  const repo = createSeededRepo();
  const snap = repo.getSnapshot();
  const epcByCode = new Map(
    snap.epcs.map((e) => [e.epcCode.trim().toUpperCase(), e])
  );

  for (const targetSkuId of ['SKU-RFID-A', 'SKU-RFID-B']) {
    const localScenarios = buildP3LocalScanScenarios(snap, {
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      selectedSkuId: targetSkuId,
    });
    assert.ok(localScenarios.length >= 1);

    for (const sc of localScenarios) {
      const emitted = [...sc.initialBurst, ...sc.resumeBurst];
      for (const code of emitted) {
        const entity = epcByCode.get(code.trim().toUpperCase());
        assert.ok(
          entity,
          `Local Scan emitted unknown EPC ${code} for ${targetSkuId}`
        );
        assert.equal(
          entity.skuId,
          targetSkuId,
          `Local Scan emitted wrong-SKU EPC ${code} (${entity.skuId}) when scanning ${targetSkuId}`
        );
      }
    }
  }

  // Verify SKU-RFID-B also includes realistic invalid state (SOLD) belonging to SKU-RFID-B
  const skuBScenarios = buildP3LocalScanScenarios(snap, {
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    selectedSkuId: 'SKU-RFID-B',
  });
  assert.ok(
    skuBScenarios.some((sc) =>
      [...sc.initialBurst, ...sc.resumeBurst].includes('EPC79667098')
    ),
    'Local Scan for SKU-RFID-B should include genuine SOLD EPC of SKU-RFID-B'
  );

  // Global Scan still supports full cross-SKU & unknown scenarios
  const globalScenarios = buildP3ScanScenarios(snap, {
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  assert.equal(globalScenarios.length, 12);

  // Pipeline defense still flags unexpected wrong-SKU EPC in LOCAL mode
  const unexpectedMismatch = validateScannedEpcForLocationTransfer(snap, {
    epcCode: 'EPC79664093', // SKU-RFID-B
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.LOCAL,
    selectedSkuId: 'SKU-RFID-A',
  });
  assert.equal(
    unexpectedMismatch.validationOutcome,
    P3EpcValidationOutcome.INVALID_SKU_MISMATCH
  );

  // Scanner screen wires buildP3LocalScanScenarios in LOCAL mode
  const scannerSource = readSource(
    'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx'
  );
  assert.ok(scannerSource.includes('buildP3LocalScanScenarios'));
});

// ============================================================================
// GROUP F — POST-COMPLETION NAVIGATION BUG FIX (REQ-06)
// ============================================================================
runTest('GROUP_F', 'F1_NO_BLANK_SCREEN_AND_DIRECT_NAVIGATION_TO_LIST', () => {
  const resultSource = readSource(
    'src/modules/location-transfer/screens/LocationTransferResultScreen.tsx'
  );
  const dialogsSource = readSource(
    'src/modules/location-transfer/components/LocationDialogs.tsx'
  );

  // Old blank screen branch is completely gone
  assert.equal(
    resultSource.includes('<main className="flex-1 bg-[#F9FAFB]" aria-hidden="true" />'),
    false
  );
  assert.ok(resultSource.includes('onNavigate(P3_ROUTE_PATHS.LIST)'));
  assert.ok(resultSource.includes('ctaLabel="Về danh sách"'));
  assert.ok(dialogsSource.includes('bg-[#155DFC]'));

  // Navigation guard permits immediate exit from RESULTS -> LIST after completion (hasActiveResults: false)
  const navDecision = evaluateLocationNavigationGuard({
    fromPath: P3_ROUTE_PATHS.RESULTS,
    toPath: P3_ROUTE_PATHS.LIST,
    hasPendingScanAttempt: false,
    hasActiveResults: false,
  });
  assert.equal(navDecision.blocked, false);
});

// ============================================================================
// GROUP G — LOCATION TRANSFER LIST & READ-ONLY DETAIL (REQ-07)
// ============================================================================
runTest('GROUP_G', 'G1_ROUTING_AND_EMPTY_INITIAL_HISTORY_NO_FAKE_SEED', () => {
  assert.equal(ROUTE_REGISTRY['/locations/transfer'].routeId, P3_ROUTE_IDS.LIST);
  assert.equal(P3_ROUTE_PATHS.LIST, '/locations/transfer');
  assert.equal(P3_ROUTE_PATHS.SETUP, '/locations/transfer/create');
  assert.equal(P3_ROUTE_PATHS.DETAIL, '/locations/transfer/detail');
  assert.equal(resolveModuleReturnDestination('P3'), P3_ROUTE_PATHS.LIST);

  const p3Extended = listExtendedModuleRoutes().filter(
    (r) => r.moduleId === 'P3'
  );
  assert.equal(p3Extended.length, 6);

  // Fresh repository has ZERO fake seeded location transfer history
  const repo = createSeededRepo();
  const initialList = getNormalizedLocationTransfersForWarehouse(
    repo.getSnapshot(),
    'WH-A'
  );
  assert.equal(initialList.length, 0);
});

runTest('GROUP_G', 'G2_PERSISTED_HISTORY_TRUTHFUL_SOURCE_AND_FILTERING', () => {
  const repo = createSeededRepo();
  const snap = repo.getSnapshot();

  // Move 2 EPCs from DIFFERENT source locations (LOC-A-R1-S1-B1 and null unassigned) -> "Nhiều vị trí nguồn"
  const epc1 = validateScannedEpcForLocationTransfer(snap, {
    epcCode: 'EPC79661087',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  const epc2 = validateScannedEpcForLocationTransfer(snap, {
    epcCode: 'EPC79669901',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });

  const res = completeLocationTransfer(repo, {
    operationId: 'R13-HIST-MULTI',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
    recordedValidEpcs: [epc1, epc2],
    recordedInvalidEpcs: [],
  });
  assert.equal(res.success, true);
  assert.equal(res.operationRecord?.sourceLocationSummary, 'Nhiều vị trí nguồn');
  assert.equal(res.operationRecord?.movedEpcDetails?.length, 2);

  // Idempotent re-submission does not duplicate history
  const dup = completeLocationTransfer(repo, {
    operationId: 'R13-HIST-MULTI',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2-B1',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
    recordedValidEpcs: [epc1, epc2],
    recordedInvalidEpcs: [],
  });
  assert.equal(dup.success, true);
  assert.equal(dup.alreadyCompleted, true);
  assert.equal(
    getNormalizedLocationTransfersForWarehouse(repo.getSnapshot(), 'WH-A')
      .length,
    1
  );

  // Move 1 EPC from single source -> exact source path preserved
  const epc3 = validateScannedEpcForLocationTransfer(repo.getSnapshot(), {
    epcCode: 'EPC79664093',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });
  const resSingle = completeLocationTransfer(repo, {
    operationId: 'R13-HIST-SINGLE',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
    recordedValidEpcs: [epc3],
    recordedInvalidEpcs: [],
  });
  assert.equal(resSingle.success, true);
  assert.equal(
    resSingle.operationRecord?.sourceLocationSummary,
    formatLocationDisplayLabel(snap, 'LOC-A-R1-S1-B1')
  );

  // Search & Filter selectors
  const allWhA = filterLocationTransferRecords(repo.getSnapshot(), {
    activeWarehouseId: 'WH-A',
    searchQuery: '',
    filters: EMPTY_P3_LIST_FILTERS,
  });
  assert.equal(allWhA.filteredItems.length, 2);

  const byDest = filterLocationTransferRecords(repo.getSnapshot(), {
    activeWarehouseId: 'WH-A',
    searchQuery: '',
    filters: { ...EMPTY_P3_LIST_FILTERS, destinationScopeId: 'LOC-A-R3' },
  });
  assert.equal(byDest.filteredItems.length, 1);
  assert.equal(byDest.filteredItems[0].operationId, 'R13-HIST-SINGLE');
  assert.equal(byDest.activeFilterCount, 1);

  const byEpcSearch = filterLocationTransferRecords(repo.getSnapshot(), {
    activeWarehouseId: 'WH-A',
    searchQuery: 'EPC79669901',
    filters: EMPTY_P3_LIST_FILTERS,
  });
  assert.equal(byEpcSearch.filteredItems.length, 1);
  assert.equal(byEpcSearch.filteredItems[0].operationId, 'R13-HIST-MULTI');

  // SKU grouping for Read-Only Detail
  const groups = groupMovedEpcsBySku(byEpcSearch.filteredItems[0]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 2);

  // Warehouse isolation (WH-B sees 0 records)
  assert.equal(
    getNormalizedLocationTransfersForWarehouse(repo.getSnapshot(), 'WH-B')
      .length,
    0
  );

  // Detail screen is strictly read-only
  const detailSource = readSource(
    'src/modules/location-transfer/screens/LocationTransferDetailScreen.tsx'
  );
  assert.equal(detailSource.includes('Hoàn thành & Chuyển'), false);
  assert.equal(detailSource.includes('Quét bổ sung'), false);
  assert.equal(detailSource.includes('Xóa đã chọn'), false);
  assert.ok(detailSource.includes('bg-[#F9FAFB]'));
});

// ============================================================================
// GROUP H — CROSS-MODULE INTEGRITY WITH P5 STOCKTAKE SNAPSHOT
// ============================================================================
runTest('GROUP_H', 'H1_MOVED_ROOM_AND_SHELF_EPCS_RECOGNIZED_BY_P5_STOCKTAKE', () => {
  const repo = createSeededRepo();
  const validEpc = validateScannedEpcForLocationTransfer(repo.getSnapshot(), {
    epcCode: 'EPC79661087',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
  });

  const res = completeLocationTransfer(repo, {
    operationId: 'R13-CROSS-P5',
    activeWarehouseId: 'WH-A',
    destinationLocationId: 'LOC-A-R3-S2',
    scanMode: LocationScanMode.GLOBAL,
    selectedSkuId: null,
    recordedValidEpcs: [validEpc],
    recordedInvalidEpcs: [],
  });
  assert.equal(res.success, true);

  // P5 Stocktake snapshot at SHELF LOC-A-R3-S2 and parent ROOM LOC-A-R3 both find EPC79661087!
  const p5ShelfSnap = captureLocationExpectedSnapshot(
    repo.getSnapshot(),
    'WH-A',
    'LOC-A-R3-S2'
  );
  assert.ok(
    p5ShelfSnap.expectedEpcs.some((item) => item.epcCode === 'EPC79661087'),
    'P5 Stocktake shelf snapshot must see EPC transferred to SHELF scope'
  );

  const p5RoomSnap = captureLocationExpectedSnapshot(
    repo.getSnapshot(),
    'WH-A',
    'LOC-A-R3'
  );
  assert.ok(
    p5RoomSnap.expectedEpcs.some((item) => item.epcCode === 'EPC79661087'),
    'P5 Stocktake parent room snapshot must see EPC transferred to child SHELF scope'
  );

  // Eligibility re-evaluation after completion cleanly blocks re-moving the already-at-destination EPC
  const postMoveCheck = evaluateLocationTransferEligibilityAgainstDataset(
    repo.getSnapshot(),
    {
      operationId: 'R13-RECHECK',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: [validEpc],
      recordedInvalidEpcs: [],
    }
  );
  assert.equal(postMoveCheck.eligible, false);
  assert.equal(postMoveCheck.errorCode, 'HAS_INVALID_EPCS');
});

console.log(
  `\nPhase 08 Refinement #13 Summary: ${passed} passed, ${failed} failed.`
);
if (failed > 0) {
  process.exit(1);
}
