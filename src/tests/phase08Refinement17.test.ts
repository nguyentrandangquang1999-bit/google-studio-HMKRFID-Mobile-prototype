/**
 * Phase 08 — Human-Led UI/UX Refinement #17 Automated Acceptance Test Suite
 *
 * Scope:
 *   PART A — Chuyển vị trí (Location Transfer): A01 .. A14
 *   PART B — Nhận hàng Thường (Non-RFID Receiving Empty Quantity Validation): B01 .. B10
 *   PART C — Danh sách Phiếu Toàn cục (Single-EPC Document Search across 8 modules): C01 .. C14
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchStatus,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import { DisposalReasonCode } from '../domain/models/epcDisposal';
import { ProductEpcLifecycleState } from '../domain/models/epcLifecycle';
import {
  buildP3WarehouseScopeId,
  LocationScanMode,
  P3EpcValidationOutcome,
} from '../domain/models/locationTransfer';
import {
  isPackingListDocument,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import {
  ActorRole,
  DEFAULT_DEMO_ACTOR,
  DEMO_ACTOR_PROFILES,
} from '../domain/models/permissions';
import {
  P2EpcValidationOutcome,
  TransferGoodsType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../domain/models/transfer';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import {
  recordBatchScanSession,
  startBatchReconciliation,
} from '../modules/epc-batch/services/batchReconciliationService';
import { evaluateBatchScanSession } from '../modules/epc-batch/services/batchTagEligibilityPolicy';
import { completeDisposalDocument } from '../modules/epc-disposal/services/disposalCompletionService';
import {
  createDisposalDraftFromScan,
  removeRejectedEpcsFromDisposalDraft,
} from '../modules/epc-disposal/services/disposalDraftService';
import { P3_ROUTE_PATHS } from '../modules/location-transfer/p3Routes';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import {
  getSelectableP3ScopesForWarehouse,
  isEligibleP3TransferDestinationLevel,
  resolveP3DestinationScope,
  resolveP3EpcCurrentLocationPresentation,
  validateQrCodeForDestinationScope,
} from '../modules/location-transfer/services/locationHierarchyService';
import { completeLocationTransfer } from '../modules/location-transfer/services/locationTransferService';
import {
  buildP3LocationScopeSnapshot,
  buildP3WarehouseMovableSkuCatalog,
  computeP3UnscannedLocalSkus,
  groupP3RecordedEpcsBySku,
  mergeP3ScanBatchIntoOperation,
  validateScannedBatchForLocationTransfer,
  validateScannedEpcForLocationTransfer,
} from '../modules/location-transfer/services/locationTransferValidation';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { evaluateReceivingScanCapture } from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import {
  buildReceivingCompletionSignature,
  completeSupplierReceivingDocument,
} from '../modules/packing-receiving/services/supplierReceivingCompletionService';
import {
  commitReceivingScanCaptureWithAutoFix,
  createWorkingReceivingDocument,
  saveSupplierReceivingDraft,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import {
  captureLocationExpectedSnapshot,
  resolveStocktakeLocationScope,
} from '../modules/stocktake/services/stocktakeSnapshotService';
import {
  createStocktakeDocument,
  persistStocktakeDraftWorkingAnalysis,
  recordAndAnalyzeStocktakeLocation,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import { computeNonRfidComparisons } from '../modules/transfer-in/services/receivingSelectors';
import {
  resolveNonRfidQuantityVisualState,
  validateNonRfidActualQuantityInput,
  validateScannedBatchForReceipt,
} from '../modules/transfer-in/services/receivingValidation';
import {
  completeNonRfidReceipt,
  saveNonRfidReceiptProgress,
  saveRfidReceiptProgress,
} from '../modules/transfer-in/services/transferInboundService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  completeTransferOutbound,
  createWorkingDraftFromDocument,
  createWorkingDraftFromSetup,
  getTransferDocumentsFromDataset,
  saveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import { getAvailableStockForSku } from '../modules/transfer-out/services/transferSelectors';
import {
  buildModuleEpcLookupSampleCandidates,
  DocumentEpcLookupModuleKey,
  lookupDocumentsBySingleEpc,
  validateSingleEpcLookupFormat,
} from '../services/epcLookup/documentEpcLookupService';
import { MockDomainRepository } from '../services/repositories/mockRepository';

interface ScenarioResult {
  id: string;
  title: string;
  status: 'PASS' | 'FAIL';
  error?: string;
}

const results: ScenarioResult[] = [];

function runScenario(id: string, title: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, title, status: 'PASS' });
    console.log(`  [PASS] ${id} — ${title}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    results.push({ id, title, status: 'FAIL', error: message });
    console.error(`  [FAIL] ${id} — ${title}`);
    console.error(err);
  }
}

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function createFullSeededRepo(): MockDomainRepository {
  const repo = new MockDomainRepository(undefined);
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return repo;
}

console.log('=== PHASE 08 — HUMAN-LED UI/UX REFINEMENT #17 ACCEPTANCE SUITE ===');

// ============================================================================
// PART A — CHUYỂN VỊ TRÍ (A01 .. A14)
// ============================================================================

runScenario(
  'A01',
  'Chọn vị trí đích chưa có EPC (ví dụ Kho A > Phòng 3) vẫn tìm và thêm được SKU khả dụng trong toàn Kho A',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();

    // LOC-A-R3 (Kho A > Phòng 3) has 0 EPCs currently inside it
    const destSnap = buildP3LocationScopeSnapshot(snap, 'WH-A', 'LOC-A-R3');
    assert.ok(destSnap);
    assert.equal(destSnap.totalEpcCount, 0);

    // Warehouse-wide movable catalog MUST still return eligible movable RFID SKUs in WH-A
    const catalog = buildP3WarehouseMovableSkuCatalog(snap, 'WH-A', 'LOC-A-R3');
    assert.ok(catalog);
    assert.equal(catalog.destinationFullPath, 'Kho A > Phòng 3');
    assert.ok(catalog.skuItems.length >= 2);
    assert.ok(catalog.skuItems.some((s) => s.skuId === 'SKU-RFID-A'));
    assert.ok(catalog.skuItems.some((s) => s.skuId === 'SKU-RFID-B'));
    assert.ok(catalog.totalMovableEpcCount >= 4);

    // Picker modal uses movableCatalog instead of restricting to destinationSnapshot
    const pickerSrc = readSource(
      'src/modules/location-transfer/components/LocationSkuPickerModal.tsx'
    );
    assert.ok(pickerSrc.includes('movableCatalog'));
  }
);

runScenario(
  'A02',
  'Chọn vị trí đích không tự động đổ toàn bộ SKU của kho vào danh sách Chưa quét',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();
    const catalog = buildP3WarehouseMovableSkuCatalog(snap, 'WH-A', 'LOC-A-R3');
    const grouping = groupP3RecordedEpcsBySku([], []);

    // Before user explicitly adds SKUs, localSelectedSkuIds is [] -> Chưa quét is []
    const unscannedBeforeAdd = computeP3UnscannedLocalSkus(
      snap,
      [],
      grouping,
      null,
      catalog
    );
    assert.equal(unscannedBeforeAdd.length, 0);

    const ctxSrc = readSource(
      'src/modules/location-transfer/state/LocationTransferContext.tsx'
    );
    assert.ok(ctxSrc.includes('setLocalSelectedSkuIds([])'));
  }
);

runScenario(
  'A03',
  'SKU trong Chưa quét chỉ ở 01 vị trí hiện tại hiển thị rõ full path vị trí đó',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();
    const catalog = buildP3WarehouseMovableSkuCatalog(snap, 'WH-A', 'LOC-A-R3');
    const grouping = groupP3RecordedEpcsBySku([], []);

    // SKU-RFID-B in WH-A has 2 ACTIVE EPCs both at LOC-A-R1-S1-B1 (Kho A > Phòng 1 > Kệ 1 > Ô 1.1)
    const unscanned = computeP3UnscannedLocalSkus(
      snap,
      ['SKU-RFID-B'],
      grouping,
      null,
      catalog
    );
    assert.equal(unscanned.length, 1);
    assert.equal(unscanned[0].distinctCurrentLocationCount, 1);
    assert.equal(
      unscanned[0].currentLocationSummary,
      'Kho A > Phòng 1 > Kệ 1 > Ô 1.1'
    );

    const panelSrc = readSource(
      'src/modules/location-transfer/components/LocationTransferResultPanel.tsx'
    );
    assert.ok(panelSrc.includes('Vị trí hiện tại:'));
    assert.ok(panelSrc.includes('Dự kiến:'));
    assert.ok(panelSrc.includes('data-sku-card-chevron="upper-right"'));
  }
);

runScenario(
  'A04',
  'SKU trong Chưa quét nằm ở nhiều vị trí hiện tại hiển thị tóm tắt "02 vị trí" (hoặc {N} vị trí)',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();
    const catalog = buildP3WarehouseMovableSkuCatalog(snap, 'WH-A', 'LOC-A-R3');
    const grouping = groupP3RecordedEpcsBySku([], []);

    // SKU-RFID-A in WH-A has EPCs across multiple locations (e.g. LOC-A-R1-S1-B1 and warehouse-root null)
    const unscanned = computeP3UnscannedLocalSkus(
      snap,
      ['SKU-RFID-A'],
      grouping,
      null,
      catalog
    );
    assert.equal(unscanned.length, 1);
    assert.ok(unscanned[0].distinctCurrentLocationCount >= 2);
    assert.match(unscanned[0].currentLocationSummary, /^\d{2} vị trí$/);
  }
);

runScenario(
  'A05',
  'EPC thuộc Kho A nhưng chưa gán vị trí con hiển thị rõ Kho A + "Chưa gán vị trí cụ thể"',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();

    const unassignedEpc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.locationId === null &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE
    );
    assert.ok(unassignedEpc, 'Seeded dataset must include warehouse-root EPC in WH-A');

    const locInfo = resolveP3EpcCurrentLocationPresentation(
      snap,
      unassignedEpc.warehouseId,
      unassignedEpc.locationId
    );
    assert.equal(locInfo.fullHierarchyPath, 'Kho A');
    assert.equal(locInfo.isUnassignedSubLocation, true);
    assert.equal(locInfo.subLocationNote, 'Chưa gán vị trí cụ thể');
    assert.ok(locInfo.inlineDisplayLabel.includes('Kho A'));
    assert.ok(locInfo.inlineDisplayLabel.includes('Chưa gán vị trí cụ thể'));
  }
);

runScenario(
  'A06',
  'Mở chi tiết SKU trong Chưa quét hiển thị danh sách EPC dự kiến kèm Vị trí đích và Vị trí hiện tại từng EPC',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();
    const catalog = buildP3WarehouseMovableSkuCatalog(snap, 'WH-A', 'LOC-A-R3');
    const skuA = catalog?.skuItems.find((s) => s.skuId === 'SKU-RFID-A');
    assert.ok(skuA && skuA.epcs.length >= 2);

    // Every EPC in detail carries its real stored currentLocation (never destination LOC-A-R3)
    for (const epcItem of skuA.epcs) {
      assert.notEqual(epcItem.locationId, 'LOC-A-R3');
      assert.notEqual(
        epcItem.currentLocation.fullHierarchyPath,
        'Kho A > Phòng 3'
      );
    }

    const detailSrc = readSource(
      'src/modules/location-transfer/screens/LocationEpcDetailScreen.tsx'
    );
    assert.ok(detailSrc.includes("'UNSCANNED'"));
    assert.ok(detailSrc.includes('P3-UNSCANNED-EPC-DETAIL'));
    assert.ok(detailSrc.includes('LocationDestinationPanel'));
    assert.ok(detailSrc.includes('Vị trí hiện tại:'));
    assert.ok(detailSrc.includes('epc.currentLocation.subLocationNote'));
    assert.ok(detailSrc.includes('EpcCopyButton'));
  }
);

runScenario(
  'A07',
  'Thêm SKU vào Chưa quét nhưng không quét, khi Hoàn thành chỉ chuyển EPC hợp lệ đã quét — EPC chưa quét giữ nguyên vị trí cũ',
  () => {
    const repo = createFullSeededRepo();
    const snapBefore = repo.getSnapshot();

    const unscannedEpcBefore = snapBefore.epcs.find(
      (e) => e.epcCode === 'EPC79661087'
    );
    assert.ok(unscannedEpcBefore);
    const originalLoc = unscannedEpcBefore.locationId;

    const scannedValid = validateScannedEpcForLocationTransfer(snapBefore, {
      epcCode: 'EPC79664093',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(
      scannedValid.validationOutcome,
      P3EpcValidationOutcome.VALID_LOCATION_TRANSFER
    );

    const completeRes = completeLocationTransfer(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      operationId: 'R17-OP-A07',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: [scannedValid],
      recordedInvalidEpcs: [],
    });
    assert.equal(completeRes.success, true);
    assert.equal(completeRes.operationRecord?.movedEpcCodes.length, 1);

    const snapAfter = repo.getSnapshot();
    assert.equal(
      snapAfter.epcs.find((e) => e.epcCode === 'EPC79664093')?.locationId,
      'LOC-A-R3'
    );
    assert.equal(
      snapAfter.epcs.find((e) => e.epcCode === 'EPC79661087')?.locationId,
      originalLoc
    );
  }
);

runScenario(
  'A08',
  'Chỉ chọn Kho (chưa chọn Phòng) không được xem là vị trí đích lưu trữ hợp lệ để quét, thêm SKU hoặc hoàn thành chuyển vị trí',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();
    const whScope = buildP3WarehouseScopeId('WH-A');

    const destRes = resolveP3DestinationScope(snap, 'WH-A', whScope);
    assert.equal(destRes.valid, false);
    assert.equal(destRes.errorCode, 'NOT_STORAGE_DESTINATION');

    const rawWhRes = resolveP3DestinationScope(snap, 'WH-A', 'WH-A');
    assert.equal(rawWhRes.valid, false);
    assert.equal(rawWhRes.errorCode, 'NOT_STORAGE_DESTINATION');

    const qrWhRes = validateQrCodeForDestinationScope(snap, 'QR-WH-A', 'WH-A');
    assert.equal(qrWhRes.valid, false);
    assert.equal(qrWhRes.errorCode, 'NOT_STORAGE_DESTINATION');

    const selectable = getSelectableP3ScopesForWarehouse(snap, 'WH-A');
    assert.equal(
      selectable.some((item) => item.scope.scopeLevel === 'WAREHOUSE'),
      false
    );

    assert.equal(
      buildP3WarehouseMovableSkuCatalog(snap, 'WH-A', whScope),
      null
    );
  }
);

runScenario(
  'A09',
  'Chọn Kho > Phòng (không chọn Kệ/Ô) là vị trí đích hợp lệ, thêm SKU / quét / hoàn thành thành công',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();

    const roomRes = resolveP3DestinationScope(snap, 'WH-A', 'LOC-A-R3');
    assert.equal(roomRes.valid, true);
    assert.equal(roomRes.scope?.scopeLevel, 'ROOM');
    assert.equal(roomRes.scope?.fullPath, 'Kho A > Phòng 3');

    const catalog = buildP3WarehouseMovableSkuCatalog(snap, 'WH-A', 'LOC-A-R3');
    assert.ok(catalog && catalog.skuItems.length > 0);

    const epc = validateScannedEpcForLocationTransfer(snap, {
      epcCode: 'EPC79661087',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const res = completeLocationTransfer(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      operationId: 'R17-OP-A09-ROOM',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: [epc],
      recordedInvalidEpcs: [],
    });
    assert.equal(res.success, true);
    assert.equal(res.operationRecord?.destinationScopeLevel, 'ROOM');
  }
);

runScenario(
  'A10',
  'Chọn Kho > Phòng > Kệ (không chọn Ô) là vị trí đích hợp lệ và hoàn thành thành công',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();

    const shelfRes = resolveP3DestinationScope(snap, 'WH-A', 'LOC-A-R3-S2');
    assert.equal(shelfRes.valid, true);
    assert.equal(shelfRes.scope?.scopeLevel, 'SHELF');
    assert.equal(shelfRes.scope?.fullPath, 'Kho A > Phòng 3 > Kệ 2');

    const epc = validateScannedEpcForLocationTransfer(snap, {
      epcCode: 'EPC79661087',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const res = completeLocationTransfer(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      operationId: 'R17-OP-A10-SHELF',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: [epc],
      recordedInvalidEpcs: [],
    });
    assert.equal(res.success, true);
    assert.equal(res.operationRecord?.destinationScopeLevel, 'SHELF');
  }
);

runScenario(
  'A11',
  'Chọn Kho > Phòng > Kệ > Ô là vị trí đích hợp lệ và hoàn thành thành công',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();

    const binRes = resolveP3DestinationScope(snap, 'WH-A', 'LOC-A-R3-S2-B1');
    assert.equal(binRes.valid, true);
    assert.equal(binRes.scope?.scopeLevel, 'BIN');
    assert.equal(binRes.scope?.fullPath, 'Kho A > Phòng 3 > Kệ 2 > Ô 2.1');

    const epc = validateScannedEpcForLocationTransfer(snap, {
      epcCode: 'EPC79661087',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const res = completeLocationTransfer(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      operationId: 'R17-OP-A11-BIN',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3-S2-B1',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: [epc],
      recordedInvalidEpcs: [],
    });
    assert.equal(res.success, true);
    assert.equal(res.operationRecord?.destinationScopeLevel, 'BIN');
  }
);

runScenario(
  'A12',
  'Quét theo SKU (Local Scan) -> Ghi nhận điều hướng thẳng sang cùng màn Kết quả quét (P3_ROUTE_PATHS.RESULTS) như Quét chung',
  () => {
    const scannerSrc = readSource(
      'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx'
    );
    assert.ok(scannerSrc.includes('onNavigate(P3_ROUTE_PATHS.RESULTS)'));
    assert.equal(
      scannerSrc.includes(
        'commitMode === LocationScanMode.GLOBAL\n          ? P3_ROUTE_PATHS.RESULTS\n          : P3_ROUTE_PATHS.SETUP'
      ),
      false,
      'Legacy divergent LOCAL -> SETUP post-commit redirect must be removed'
    );
    assert.equal(P3_ROUTE_PATHS.RESULTS, '/locations/transfer/results');
  }
);

runScenario(
  'A13',
  'Bulk Remove Invalid EPCs ở cấp SKU, Search/Filter, STT #01 và EPC Detail hoạt động nhất quán trên màn Kết quả quét hợp nhất',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();

    // Local Scan batch with 1 valid + 1 invalid EPC of SKU-RFID-B
    const batch = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: ['EPC79664093', 'EPC79667098'], // ACTIVE + SOLD of SKU-RFID-B
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.LOCAL,
      selectedSkuId: 'SKU-RFID-B',
    });
    const op = mergeP3ScanBatchIntoOperation(null, {
      operationId: 'R17-OP-A13',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      destinationLocationPath: 'Kho A > Phòng 3',
      destinationScopeLevel: 'ROOM',
      scanMode: LocationScanMode.LOCAL,
      selectedSkuId: 'SKU-RFID-B',
      selectedSkuCode: 'SKU-RFID-B',
      recordedValidEpcs: batch.recordedValidEpcs,
      recordedInvalidEpcs: batch.recordedInvalidEpcs,
      nowIso: new Date().toISOString(),
    });
    assert.equal(op.recordedValidEpcs.length, 1);
    assert.equal(op.recordedInvalidEpcs.length, 1);

    const afterBulkRemove = groupP3RecordedEpcsBySku(op.recordedValidEpcs, []);
    assert.equal(afterBulkRemove.totalInvalidEpcCount, 0);
    assert.equal(afterBulkRemove.totalValidEpcCount, 1);

    const resultSrc = readSource(
      'src/modules/location-transfer/screens/LocationTransferResultScreen.tsx'
    );
    const panelSrc = readSource(
      'src/modules/location-transfer/components/LocationTransferResultPanel.tsx'
    );
    assert.ok(resultSrc.includes('allowBulkInvalidRemoval={!pendingCompletionSuccess}'));
    assert.ok(resultSrc.includes('onBulkRemoveInvalidEpcs'));
    assert.ok(panelSrc.includes('InvalidSkuBulkSelectionBar'));
    assert.ok(panelSrc.includes('formatEpcSequenceNumber'));
  }
);

runScenario(
  'A14',
  'Quy tắc vị trí đích lưu trữ của P3 không làm hỏng phạm vi kiểm kê linh hoạt cấp Kho (WH_SCOPE) của P5 Kiểm kê',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();

    assert.equal(isEligibleP3TransferDestinationLevel('WAREHOUSE'), false);
    assert.equal(isEligibleP3TransferDestinationLevel('ROOM'), true);
    assert.equal(isEligibleP3TransferDestinationLevel('SHELF'), true);
    assert.equal(isEligibleP3TransferDestinationLevel('BIN'), true);

    const p5Resolved = resolveStocktakeLocationScope(
      snap,
      'WH-A',
      'WH_SCOPE:WH-A'
    );
    assert.equal(p5Resolved.valid, true);

    const p5WhSnap = captureLocationExpectedSnapshot(
      snap,
      'WH-A',
      'WH_SCOPE:WH-A'
    );
    assert.ok(p5WhSnap.expectedEpcs.length >= 4);
  }
);

// ============================================================================
// PART B — NHẬN HÀNG THƯỜNG: EMPTY ACTUAL QUANTITY VALIDATION (B01 .. B10)
// ============================================================================

function dispatchRealP1NonRfidTransfer(
  repo: MockDomainRepository,
  lines: Array<{ skuId: string; quantity: number }>
) {
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = lines.map((line) => {
    const sku = snap.skus.find((s) => s.id === line.skuId)!;
    return {
      skuId: sku.id,
      skuCode: sku.code,
      skuName: sku.name,
      requestedQuantity: line.quantity,
      inventorySnapshotAtCreation: getAvailableStockForSku(snap, 'WH-A', sku.id),
      unitValueSnapshot: sku.unitValue ?? 0,
    };
  });
  const completed = completeTransferOutbound(repo, draft, DEFAULT_DEMO_ACTOR);
  assert.equal(completed.success, true);
  assert.ok(completed.document);
  return completed.document;
}

runScenario(
  'B01',
  'SL thực nhận nhập rõ ràng "0" là hợp lệ, hiển thị trạng thái Nhận thiếu (Purple) và cho phép Hoàn thành Nhận',
  () => {
    const repo = createFullSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 5 },
    ]);

    const visual = resolveNonRfidQuantityVisualState(5, '0');
    assert.equal(visual.state, 'SHORTAGE');
    assert.equal(visual.validation.valid, true);
    assert.equal(visual.validation.parsedValue, 0);
    assert.equal(visual.shortageCount, 5);

    const res = completeNonRfidReceipt(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: { 'SKU-001': '0' },
    });
    assert.equal(res.success, true);
    assert.equal(res.document?.status, TransferStatus.COMPLETED);
  }
);

runScenario(
  'B02',
  'Xóa trắng ô SL thực nhận giữ nguyên chuỗi rỗng "", placeholder "Nhập số lượng", không tự thay bằng SL xuất hoặc 0',
  () => {
    const repo = createFullSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 8 },
    ]);

    const visual = resolveNonRfidQuantityVisualState(8, '');
    assert.equal(visual.state, 'EMPTY');
    assert.equal(visual.validation.parsedValue, null);
    assert.equal(visual.shortageCount, 0);
    assert.equal(visual.excessCount, 0);

    const summary = computeNonRfidComparisons(
      trf.handoff!.dispatchedNonRfidLines,
      {
        'SKU-001': null,
      }
    );
    assert.deepEqual(summary.unenteredSkuIds, ['SKU-001']);
    assert.equal(summary.lines.length, 0);
    assert.equal(summary.hasDiscrepancies, false);

    const editorSrc = readSource(
      'src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx'
    );
    assert.ok(editorSrc.includes('placeholder="Nhập số lượng"'));
    assert.equal(
      editorSrc.includes('s.validation.parsedValue ?? s.line.dispatchedQuantity'),
      false,
      'Silent fallback from empty input to dispatchedQuantity must be removed'
    );
  }
);

runScenario(
  'B03',
  'Ô SL thực nhận để trống trả về thông báo rõ ràng "Vui lòng nhập số lượng thực nhận." (data-empty-qty-error)',
  () => {
    for (const emptyInput of ['', '   ', null, undefined]) {
      const check = validateNonRfidActualQuantityInput(emptyInput);
      assert.equal(check.valid, false);
      assert.equal(check.reasonKind, 'EMPTY');
      assert.equal(check.errorMessage, 'Vui lòng nhập số lượng thực nhận.');
    }

    const editorSrc = readSource(
      'src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx'
    );
    assert.ok(editorSrc.includes('data-empty-qty-error="true"'));
    assert.ok(editorSrc.includes('Vui lòng nhập số lượng thực nhận.'));
  }
);

runScenario(
  'B04',
  'Còn 01 SKU để trống thì chặn Hoàn thành Nhận trong cả UI và domain service',
  () => {
    const repo = createFullSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 5 },
      { skuId: 'SKU-002', quantity: 3 },
    ]);

    const res = completeNonRfidReceipt(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        'SKU-001': '5',
        'SKU-002': '',
      },
    });
    assert.equal(res.success, false);
    assert.equal(res.errorCode, 'INVALID_NON_RFID_QUANTITY');
    assert.ok(
      res.errorMessage?.includes('Còn 1 SKU chưa nhập số lượng thực nhận')
    );
  }
);

runScenario(
  'B05',
  'Còn nhiều SKU để trống thì chặn Hoàn thành Nhận và tổng hợp đúng số lượng "Còn {N} SKU chưa nhập số lượng thực nhận."',
  () => {
    const repo = createFullSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 5 },
      { skuId: 'SKU-002', quantity: 3 },
    ]);

    const res = completeNonRfidReceipt(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        'SKU-001': '',
        'SKU-002': '   ',
      },
    });
    assert.equal(res.success, false);
    assert.equal(res.errorCode, 'INVALID_NON_RFID_QUANTITY');
    assert.ok(
      res.errorMessage?.includes('Còn 2 SKU chưa nhập số lượng thực nhận')
    );

    const editorSrc = readSource(
      'src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx'
    );
    assert.ok(editorSrc.includes('data-non-rfid-empty-summary-banner="true"'));
    assert.ok(
      editorSrc.includes('Còn {emptySkuCount} SKU chưa nhập số lượng thực nhận.')
    );
  }
);

runScenario(
  'B06',
  'Lưu tạm vẫn cho phép khi một phần hoặc toàn bộ SKU đang để trống "" (explicitlyEntered: false, actualQuantityValue: null)',
  () => {
    const repo = createFullSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 5 },
      { skuId: 'SKU-002', quantity: 3 },
    ]);

    const saved = saveNonRfidReceiptProgress(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        'SKU-001': '4',
        'SKU-002': '',
      },
    });
    assert.equal(saved.success, true);
    assert.equal(
      saved.document?.receipt?.progressStatus,
      TransferReceivingProgressStatus.SAVED
    );

    const lines = saved.document?.receipt?.nonRfidActualLines ?? [];
    const line1 = lines.find((l) => l.skuId === 'SKU-001');
    const line2 = lines.find((l) => l.skuId === 'SKU-002');
    assert.deepEqual(
      { entered: line1?.explicitlyEntered, val: line1?.actualQuantityValue },
      { entered: true, val: 4 }
    );
    assert.deepEqual(
      { entered: line2?.explicitlyEntered, val: line2?.actualQuantityValue },
      { entered: false, val: null }
    );
  }
);

runScenario(
  'B07',
  'Mở lại phiếu Lưu tạm có SKU chưa nhập giữ nguyên ô trống "" và vẫn chặn Hoàn thành Nhận cho tới khi nhập đủ',
  () => {
    const repo = createFullSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 5 },
      { skuId: 'SKU-002', quantity: 3 },
    ]);

    saveNonRfidReceiptProgress(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: {
        'SKU-001': '5',
        'SKU-002': '',
      },
    });

    const persistedDoc = getTransferDocumentsFromDataset(
      repo.getSnapshot()
    ).find((t) => t.id === trf.id)!;
    const restoredMap: Record<string, string> = {};
    for (const hl of persistedDoc.handoff?.dispatchedNonRfidLines ?? []) {
      const savedLine = persistedDoc.receipt?.nonRfidActualLines.find(
        (l) => l.skuId === hl.skuId
      );
      restoredMap[hl.skuId] =
        savedLine &&
        savedLine.explicitlyEntered === true &&
        savedLine.actualQuantityValue !== null &&
        savedLine.actualQuantityValue !== undefined
          ? String(savedLine.actualQuantityValue)
          : '';
    }
    assert.equal(restoredMap['SKU-001'], '5');
    assert.equal(restoredMap['SKU-002'], '');

    const blockedComplete = completeNonRfidReceipt(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: restoredMap,
    });
    assert.equal(blockedComplete.success, false);
    assert.equal(blockedComplete.errorCode, 'INVALID_NON_RFID_QUANTITY');
  }
);

runScenario(
  'B08',
  'Nhập lại số nguyên không âm hợp lệ sau khi để trống sẽ gỡ lỗi EMPTY ngay lập tức và cho phép Hoàn thành Nhận',
  () => {
    const repo = createFullSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 5 },
    ]);

    assert.equal(resolveNonRfidQuantityVisualState(5, '').state, 'EMPTY');
    const fixedVisual = resolveNonRfidQuantityVisualState(5, '5');
    assert.equal(fixedVisual.state, 'MATCH');
    assert.equal(fixedVisual.validation.valid, true);

    const res = completeNonRfidReceipt(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: { 'SKU-001': '5' },
    });
    assert.equal(res.success, true);
  }
);

runScenario(
  'B09',
  'Giá trị sai định dạng (số âm, thập phân, chữ, số 0 đứng đầu) trả về INVALID ("Số lượng phải là số nguyên không âm") và chặn cả Lưu tạm lẫn Hoàn thành',
  () => {
    const repo = createFullSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 5 },
    ]);

    for (const malformed of ['-1', '1.5', 'abc', '01']) {
      const vis = resolveNonRfidQuantityVisualState(5, malformed);
      assert.equal(vis.state, 'INVALID');
      assert.equal(vis.validation.reasonKind, 'NON_INTEGER_OR_NEGATIVE');
      assert.equal(
        vis.validation.errorMessage,
        'Số lượng phải là số nguyên không âm'
      );

      const saveRes = saveNonRfidReceiptProgress(repo, {
        actor: DEFAULT_DEMO_ACTOR,
        transferId: trf.id,
        activeWarehouseId: 'WH-B',
        actualQuantitiesBySkuId: { 'SKU-001': malformed },
      });
      assert.equal(saveRes.success, false);

      const compRes = completeNonRfidReceipt(repo, {
        actor: DEFAULT_DEMO_ACTOR,
        transferId: trf.id,
        activeWarehouseId: 'WH-B',
        actualQuantitiesBySkuId: { 'SKU-001': malformed },
      });
      assert.equal(compRes.success, false);
    }
  }
);

runScenario(
  'B10',
  'Ô để trống không bao giờ bị hiển thị là trạng thái Nhận thiếu (Purple SHORTAGE) và không phát sinh shortageCount',
  () => {
    const emptyVis = resolveNonRfidQuantityVisualState(10, '');
    const wsVis = resolveNonRfidQuantityVisualState(10, '   ');
    assert.notEqual(emptyVis.state, 'SHORTAGE');
    assert.notEqual(wsVis.state, 'SHORTAGE');
    assert.equal(emptyVis.state, 'EMPTY');
    assert.equal(wsVis.state, 'EMPTY');
    assert.equal(emptyVis.shortageCount, 0);
    assert.equal(wsVis.shortageCount, 0);
  }
);

// ============================================================================
// PART C — GLOBAL EPC-BASED DOCUMENT SEARCH (C01 .. C14)
// ============================================================================

const ALL_8_LIST_SCREEN_FILES = [
  'src/modules/epc-batch/screens/EpcBatchListScreen.tsx',
  'src/modules/packing-receiving/screens/PackingListScreen.tsx',
  'src/modules/packing-receiving/screens/SupplierReceivingListScreen.tsx',
  'src/modules/transfer-out/screens/TransferOutboundListScreen.tsx',
  'src/modules/transfer-in/screens/TransferInboundListScreen.tsx',
  'src/modules/stocktake/screens/StocktakeListScreen.tsx',
  'src/modules/location-transfer/screens/LocationTransferListScreen.tsx',
  'src/modules/epc-disposal/screens/EpcDisposalListScreen.tsx',
];

function confirmOneP8BatchTagForReceiving(repo: MockDomainRepository): string {
  const readyCompletedBatch = repo
    .getSnapshot()
    .epcBatches.filter(isEpcBatchDocument)
    .find(
      (b) =>
        b.warehouseId === 'WH-A' &&
        b.status === EpcBatchStatus.COMPLETED &&
        b.expectedEpcMemberships.some(
          (m) => m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
        )
    );
  if (readyCompletedBatch) {
    return readyCompletedBatch.expectedEpcMemberships.find(
      (m) => m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
    )!.canonicalEpcCode;
  }

  const batch = repo
    .getSnapshot()
    .epcBatches.filter(isEpcBatchDocument)
    .find(
      (b) =>
        b.warehouseId === 'WH-A' &&
        b.status === EpcBatchStatus.SENT_TO_SUPPLIER &&
        b.expectedEpcMemberships.length >= 1
    )!;
  startBatchReconciliation(repo, {
    batchId: batch.id,
    activeWarehouseId: 'WH-A',
    actor: DEFAULT_DEMO_ACTOR,
  });
  const reconciling = repo
    .getSnapshot()
    .epcBatches.filter(isEpcBatchDocument)
    .find((b) => b.id === batch.id)!;
  const tagCode = reconciling.expectedEpcMemberships[0].canonicalEpcCode;
  const nowIso = new Date().toISOString();
  const evalP8 = evaluateBatchScanSession(
    repo.getSnapshot(),
    reconciling,
    'SES-R17-P8',
    BatchScanMethod.RFID,
    [{ eventId: 'EVT-R17-P8-1', rawValue: tagCode, capturedAt: nowIso }]
  );
  const rec = recordBatchScanSession(repo, {
    batchId: batch.id,
    activeWarehouseId: 'WH-A',
    sessionId: 'SES-R17-P8',
    recordingRequestId: 'REQ-R17-P8',
    scanMethod: BatchScanMethod.RFID,
    validCandidates: evalP8.validCandidates,
    invalidObservations: evalP8.invalidObservations,
    reviewedSessionSignature: evalP8.sessionSignature,
    actor: DEFAULT_DEMO_ACTOR,
  });
  assert.equal(rec.success, true);
  return tagCode;
}

runScenario(
  'C01',
  'Nút [Quét EPC] ("Quét EPC để tìm phiếu") tích hợp đồng bộ trên GlobalListFilterBar và toàn bộ 8 màn hình danh sách phiếu RFID',
  () => {
    const barSrc = readSource('src/components/shared/GlobalListFilterBar.tsx');
    assert.ok(barSrc.includes('data-global-epc-lookup-button="true"'));
    assert.ok(barSrc.includes("epcLookupAriaLabel = 'Quét EPC để tìm phiếu'"));
    assert.ok(barSrc.includes('aria-label={epcLookupAriaLabel}'));
    assert.ok(barSrc.includes('Quét EPC'));
    assert.ok(barSrc.includes('epcLookupBanner'));

    for (const relFile of ALL_8_LIST_SCREEN_FILES) {
      const src = readSource(relFile);
      assert.ok(
        src.includes('useDocumentEpcLookup'),
        `${relFile} must wire useDocumentEpcLookup`
      );
      assert.ok(
        src.includes('onOpenEpcLookup='),
        `${relFile} must pass onOpenEpcLookup to GlobalListFilterBar`
      );
      assert.ok(
        src.includes('SingleEpcLookupScannerModal'),
        `${relFile} must render SingleEpcLookupScannerModal`
      );
      assert.ok(
        src.includes('EpcLookupEmptyStateCard'),
        `${relFile} must render EpcLookupEmptyStateCard`
      );
    }
  }
);

runScenario(
  'C02',
  'Chế độ Quét 01 EPC tự động bắt đúng 01 mã EPC hợp lệ định dạng, từ chối chuỗi rỗng/nhiều mã và không dùng nút Ghi nhận đa EPC',
  () => {
    const ok = validateSingleEpcLookupFormat('  epc-b01-0001  ');
    assert.equal(ok.valid, true);
    assert.equal(ok.canonicalEpcCode, 'EPC-B01-0001');

    for (const bad of ['', '   ', 'EPC-001 EPC-002', 'EPC-001,EPC-002', 'A']) {
      const check = validateSingleEpcLookupFormat(bad);
      assert.equal(check.valid, false, `Expected invalid format for "${bad}"`);
    }

    const modalSrc = readSource(
      'src/components/shared/DocumentEpcLookupControls.tsx'
    );
    assert.ok(modalSrc.includes('01 mã EPC'));
    assert.ok(modalSrc.includes('tự động dừng'));
    assert.equal(
      modalSrc.includes('>Ghi nhận<'),
      false,
      'Single-EPC lookup scanner must NOT render a multi-EPC Ghi nhận commit button'
    );
  }
);

runScenario(
  'C03',
  'Tra cứu EPC trong P8 Quản lý lô EPC tìm đúng lô chứa EPC đó trong kho hiện tại',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();
    const batch = snap.epcBatches
      .filter(isEpcBatchDocument)
      .find(
        (b) =>
          b.warehouseId === 'WH-A' &&
          b.expectedEpcMemberships.length > 0
      )!;
    const targetEpc = batch.expectedEpcMemberships[0].canonicalEpcCode;

    const res = lookupDocumentsBySingleEpc({
      dataset: snap,
      moduleKey: 'P8_EPC_BATCH',
      activeWarehouseId: 'WH-A',
      rawEpcInput: targetEpc,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(res.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(res.matchedDocumentIds.includes(batch.id));
  }
);

runScenario(
  'C04',
  'Tra cứu EPC trong P10 Packing List chỉ khớp theo liên kết EPC/phiếu nhập xác định — TUYỆT ĐỐI KHÔNG khớp giả theo trùng mã SKU',
  () => {
    const repo = createFullSeededRepo();
    const snap0 = repo.getSnapshot();

    const plWithRfid = snap0.packingLists
      .filter(isPackingListDocument)
      .find(
        (pl) =>
          pl.warehouseId === 'WH-A' &&
          pl.expectedLines.some(
            (l) => l.goodsType === SupplierReceivingType.RFID
          )
      )!;
    const rfidLine = plWithRfid.expectedLines.find(
      (l) => l.goodsType === SupplierReceivingType.RFID
    )!;

    // Pick an existing WH-A EPC of that SAME SKU that was NEVER received through plWithRfid
    const unrelatedSameSkuEpc = snap0.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.skuId === rfidLine.skuId &&
        !e.firstReceivingDocumentId
    );
    assert.ok(unrelatedSameSkuEpc);

    // 1. Strict Negative Proof: Same SKU on Packing List MUST NOT match plWithRfid!
    const negativeLookup = lookupDocumentsBySingleEpc({
      dataset: snap0,
      moduleKey: 'P10_PACKING_LIST',
      activeWarehouseId: 'WH-A',
      rawEpcInput: unrelatedSameSkuEpc.epcCode,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(
      negativeLookup.matchedDocumentIds.includes(plWithRfid.id),
      false,
      'Packing List lookup MUST NEVER match solely because an EPC shares the same skuId!'
    );

    // 2. Deterministic Positive Proof: Record a confirmed supplier tag into a draft receipt of plWithRfid
    const confirmedTagCode = confirmOneP8BatchTagForReceiving(repo);
    const working = createWorkingReceivingDocument({
      packingList: plWithRfid,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
      actorId: DEFAULT_DEMO_ACTOR.actorId,
      actorName: DEFAULT_DEMO_ACTOR.actorName,
    });
    const targetLine = working.receiptLines.find(
      (l) => l.packingListLineId === rfidLine.lineId
    )!;
    const evalP10 = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: working,
      targetLine,
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R17-C04',
      rawValues: [confirmedTagCode],
    });
    const committedScan = commitReceivingScanCaptureWithAutoFix(repo, {
      workingReceipt: working,
      packingListLineId: targetLine.packingListLineId,
      evaluation: evalP10,
      sessionId: 'SES-R17-C04',
      rawCount: 1,
      rawValues: [confirmedTagCode],
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(committedScan.success, true);

    const savedDraft = saveSupplierReceivingDraft(repo, {
      workingReceipt: committedScan.updatedReceipt,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(savedDraft.success, true);

    const positiveLookup = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P10_PACKING_LIST',
      activeWarehouseId: 'WH-A',
      rawEpcInput: confirmedTagCode,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(positiveLookup.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(positiveLookup.matchedDocumentIds.includes(plWithRfid.id));
  }
);

runScenario(
  'C05',
  'Tra cứu EPC trong P10 Nhận hàng NCC tìm đúng phiếu nhập nháp và phiếu nhập đã hoàn thành chứa EPC hợp lệ (loại trừ EPC lỗi)',
  () => {
    const repo = createFullSeededRepo();
    const confirmedTagCode = confirmOneP8BatchTagForReceiving(repo);
    const pl = repo
      .getSnapshot()
      .packingLists.filter(isPackingListDocument)
      .find(
        (p) =>
          p.warehouseId === 'WH-A' &&
          p.expectedLines.some(
            (l) => l.goodsType === SupplierReceivingType.RFID
          )
      )!;
    const rfidPlLine = pl.expectedLines.find(
      (l) => l.goodsType === SupplierReceivingType.RFID
    )!;

    const working = createWorkingReceivingDocument({
      packingList: pl,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
      actorId: DEFAULT_DEMO_ACTOR.actorId,
      actorName: DEFAULT_DEMO_ACTOR.actorName,
    });
    const targetLine = working.receiptLines.find(
      (l) => l.packingListLineId === rfidPlLine.lineId
    )!;

    // Scan 1 valid tag + 1 invalid noise tag
    const evalP10 = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: working,
      targetLine,
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-R17-C05',
      rawValues: [confirmedTagCode, 'EPC-003'],
    });
    const committedScan = commitReceivingScanCaptureWithAutoFix(repo, {
      workingReceipt: working,
      packingListLineId: targetLine.packingListLineId,
      evaluation: evalP10,
      sessionId: 'SES-R17-C05',
      rawCount: 2,
      rawValues: [confirmedTagCode, 'EPC-003'],
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    const savedDraft = saveSupplierReceivingDraft(repo, {
      workingReceipt: committedScan.updatedReceipt,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(savedDraft.success, true);
    const receiptDoc = savedDraft.document!;

    // Draft match on valid tag
    const draftRes = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P10_RECEIVING_DOCUMENT',
      activeWarehouseId: 'WH-A',
      rawEpcInput: confirmedTagCode,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(draftRes.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(draftRes.matchedDocumentIds.includes(receiptDoc.id));

    // Invalid noise EPC-003 must NEVER match the receipt
    const noiseRes = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P10_RECEIVING_DOCUMENT',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC-003',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(noiseRes.matchedDocumentIds.includes(receiptDoc.id), false);

    // Clear invalid observation and complete if eligible -> still matches
    const cleanedReceipt = JSON.parse(JSON.stringify(receiptDoc));
    for (const line of cleanedReceipt.receiptLines) {
      for (const obs of line.pendingInvalidObservations) {
        obs.resolved = true;
      }
    }
    const savedClean = saveSupplierReceivingDraft(repo, {
      workingReceipt: cleanedReceipt,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(savedClean.success, true);
    const sig = buildReceivingCompletionSignature(
      repo.getSnapshot(),
      pl,
      savedClean.document!,
      'WH-A'
    );
    const comp = completeSupplierReceivingDocument(repo, {
      workingReceipt: savedClean.document!,
      activeWarehouseId: 'WH-A',
      completionOperationId: 'REQ-R17-C05-COMP',
      reviewedCompletionSignature: sig,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(comp.success, true);
    const compRes = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P10_RECEIVING_DOCUMENT',
      activeWarehouseId: 'WH-A',
      rawEpcInput: confirmedTagCode,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(compRes.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(compRes.matchedDocumentIds.includes(receiptDoc.id));
  }
);

runScenario(
  'C06',
  'Tra cứu EPC trong P1 Chuyển hàng và P2 Nhận hàng khớp đúng phiếu hợp lệ theo kho và loại trừ EPC quét lỗi (invalidEpcs)',
  () => {
    const repo = createFullSeededRepo();
    const snap0 = repo.getSnapshot();
    const draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    // EPC-0008 is ACTIVE valid; EPC-003 is SOLD invalid
    draft.recordedEpcs = ['EPC-0008', 'EPC-003'].map((c) =>
      classifyEpcForP1(snap0, c, 'WH-A')
    );
    draft.isDirty = true;

    const savedP1 = saveTransferDraft(repo, draft, DEFAULT_DEMO_ACTOR);
    assert.equal(savedP1.success, true);
    const trfId = savedP1.document!.id;

    // P1 matches valid EPC-0008 in WH-A, and NEVER matches invalid EPC-003
    const p1ValidMatch = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P1_TRANSFER_OUT',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC-0008',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(p1ValidMatch.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(p1ValidMatch.matchedDocumentIds.includes(trfId));

    const p1InvalidNoise = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P1_TRANSFER_OUT',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC-003',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(
      p1InvalidNoise.matchedDocumentIds.includes(trfId),
      false,
      'Invalid scanned EPC noise must NEVER match P1 transfer document'
    );

    // Clean invalid EPC & dispatch P1 -> becomes IN_TRANSIT inbound in WH-B (P2)
    const reopenedDraft = createWorkingDraftFromDocument(
      savedP1.document!,
      repo.getSnapshot()
    );
    reopenedDraft.recordedEpcs = reopenedDraft.recordedEpcs.filter(
      (e) => e.epcCode === 'EPC-0008'
    );
    const dispatched = completeTransferOutbound(
      repo,
      reopenedDraft,
      DEFAULT_DEMO_ACTOR
    );
    assert.equal(dispatched.success, true);

    // Save P2 receiving draft with 1 valid + 1 invalid EPC
    const p2Batch = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      dispatched.document!,
      ['EPC-0008', 'EPC-003']
    );
    saveRfidReceiptProgress(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      transferId: trfId,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: p2Batch.filter(
        (e) => e.validationOutcome === P2EpcValidationOutcome.VALID_EXPECTED_EPC
      ),
      recordedInvalidEpcs: p2Batch.filter(
        (e) => e.validationOutcome !== P2EpcValidationOutcome.VALID_EXPECTED_EPC
      ),
    });

    const p2ValidMatch = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P2_TRANSFER_IN',
      activeWarehouseId: 'WH-B',
      rawEpcInput: 'EPC-0008',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(p2ValidMatch.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(p2ValidMatch.matchedDocumentIds.includes(trfId));

    const p2InvalidNoise = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P2_TRANSFER_IN',
      activeWarehouseId: 'WH-B',
      rawEpcInput: 'EPC-003',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(
      p2InvalidNoise.matchedDocumentIds.includes(trfId),
      false,
      'Invalid scanned EPC noise must NEVER match P2 receiving document'
    );
  }
);

runScenario(
  'C07',
  'Tra cứu EPC trong P5 Kiểm kê khớp EPC thuộc snapshot kỳ vọng hoặc EPC quét hợp lệ của phiên, loại trừ EPC quét lỗi',
  () => {
    const repo = createFullSeededRepo();
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: ['LOC-A-R1-S1-B1'],
      creationRequestId: 'REQ-R17-C07',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(created.success, true);
    const doc = created.document!;
    const expectedEpc = doc.selectedLocations[0].expectedEpcs[0].epcCode;

    // Record 1 valid + 1 invalid SOLD EPC-003 and persist working draft analysis
    const analyzed = recordAndAnalyzeStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: 'LOC-A-R1-S1-B1',
      rawEpcCodes: [expectedEpc, 'EPC-003'],
      accumulateWithExisting: true,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(analyzed.success, true);
    persistStocktakeDraftWorkingAnalysis(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: 'LOC-A-R1-S1-B1',
      analysis: analyzed.analysis!,
      actor: DEFAULT_DEMO_ACTOR,
    });

    const matchRes = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P5_STOCKTAKE',
      activeWarehouseId: 'WH-A',
      rawEpcInput: expectedEpc,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(matchRes.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(matchRes.matchedDocumentIds.includes(doc.id));

    const noiseRes = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P5_STOCKTAKE',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC-003',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(
      noiseRes.matchedDocumentIds.includes(doc.id),
      false,
      'Invalid stocktake scan noise must NEVER match P5 session'
    );
  }
);

runScenario(
  'C08',
  'Tra cứu EPC trong P3 Danh sách Chuyển vị trí tìm đúng bản ghi chuyển vị trí chứa EPC đã chuyển',
  () => {
    const repo = createFullSeededRepo();
    const validEpc = validateScannedEpcForLocationTransfer(repo.getSnapshot(), {
      epcCode: 'EPC79661087',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const completed = completeLocationTransfer(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      operationId: 'R17-C08-LOC-TRF',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: [validEpc],
      recordedInvalidEpcs: [],
    });
    assert.equal(completed.success, true);

    const lookup = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P3_LOCATION_TRANSFER',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC79661087',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(lookup.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(lookup.matchedDocumentIds.includes('R17-C08-LOC-TRF'));
  }
);

runScenario(
  'C09',
  'Tra cứu EPC trong P7 Xuất hủy khớp cả phiếu nháp lẫn phiếu đã hoàn thành theo acceptedEpcLines/finalDisposalEvidence, loại trừ rejectedScannedEpcs',
  () => {
    const repo = createFullSeededRepo();
    const p7Res = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: ['EPC79664093', 'EPC-003'], // EPC79664093 valid ACTIVE; EPC-003 invalid SOLD
      reasonCode: DisposalReasonCode.DAMAGED,
      allowInvalidOnlyDraft: true,
      actorId: DEFAULT_DEMO_ACTOR.actorId,
      actorName: DEFAULT_DEMO_ACTOR.actorName,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(p7Res.success, true);
    const dispId = p7Res.document!.id;

    // Draft lookup matches valid EPC79664093 and ignores rejected EPC-003
    const draftMatch = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P7_EPC_DISPOSAL',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC79664093',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(draftMatch.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(draftMatch.matchedDocumentIds.includes(dispId));

    const invalidNoise = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P7_EPC_DISPOSAL',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC-003',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(invalidNoise.matchedDocumentIds.includes(dispId), false);

    // Clear rejected EPC and complete -> still matches
    removeRejectedEpcsFromDisposalDraft(repo, {
      disposalId: dispId,
      activeWarehouseId: 'WH-A',
      epcCodes: ['EPC-003'],
      actor: DEFAULT_DEMO_ACTOR,
    });
    const comp = completeDisposalDocument(repo, {
      disposalId: dispId,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(comp.success, true);

    const compMatch = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P7_EPC_DISPOSAL',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC79664093',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(compMatch.outcome, 'EXISTS_WITH_MATCHES');
    assert.ok(compMatch.matchedDocumentIds.includes(dispId));
  }
);

runScenario(
  'C10',
  'EPC có tồn tại trong hệ thống nhưng không liên quan đến phiếu nào ở module hiện tại trả về EXISTS_NO_MODULE_MATCH ("Không tìm thấy phiếu nào liên quan đến EPC này.")',
  () => {
    const repo = createFullSeededRepo();
    const res = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P3_LOCATION_TRANSFER',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC79661087',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(res.epcExistsInSystem, true);
    assert.equal(res.outcome, 'EXISTS_NO_MODULE_MATCH');
    assert.equal(res.matchedDocumentIds.length, 0);
    assert.equal(
      res.message,
      'Không tìm thấy phiếu nào liên quan đến EPC này.'
    );
  }
);

runScenario(
  'C11',
  'EPC hoàn toàn không tồn tại trong hệ thống trả về NOT_IN_SYSTEM ("EPC không tồn tại trong hệ thống.")',
  () => {
    const repo = createFullSeededRepo();
    const res = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P1_TRANSFER_OUT',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC-GHOST-999999',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(res.epcExistsInSystem, false);
    assert.equal(res.outcome, 'NOT_IN_SYSTEM');
    assert.equal(res.matchedDocumentIds.length, 0);
    assert.equal(res.message, 'EPC không tồn tại trong hệ thống.');
  }
);

runScenario(
  'C12',
  'Cách ly Kho & RBAC nghiêm ngặt (không lộ phiếu kho khác / không lộ dữ liệu khi không đủ quyền) và tra cứu 100% Read-Only',
  () => {
    const repo = createFullSeededRepo();
    const validEpc = validateScannedEpcForLocationTransfer(repo.getSnapshot(), {
      epcCode: 'EPC79661087',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    completeLocationTransfer(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      operationId: 'R17-C12-WHA-ONLY',
      activeWarehouseId: 'WH-A',
      destinationLocationId: 'LOC-A-R3',
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: [validEpc],
      recordedInvalidEpcs: [],
    });

    const snapshotBefore = JSON.stringify(repo.getSnapshot());

    // 1. Querying from WH-B NEVER leaks WH-A's location transfer document
    const whBLookup = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P3_LOCATION_TRANSFER',
      activeWarehouseId: 'WH-B',
      rawEpcInput: 'EPC79661087',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(whBLookup.outcome, 'EXISTS_NO_MODULE_MATCH');
    assert.equal(whBLookup.matchedDocumentIds.length, 0);

    // 2. Staff of WH-A lacks DISPOSE_EPC capability and lacks WH-B scope -> PERMISSION_DENIED, 0 leaked IDs
    const staffWhA = DEMO_ACTOR_PROFILES.find(
      (a) =>
        a.role === ActorRole.WAREHOUSE_STAFF &&
        a.allowedWarehouseIds.includes('WH-A')
    )!;
    const deniedRole = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P7_EPC_DISPOSAL',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC79661087',
      actor: staffWhA,
    });
    assert.equal(deniedRole.outcome, 'PERMISSION_DENIED');
    assert.equal(deniedRole.matchedDocumentIds.length, 0);

    const deniedWh = lookupDocumentsBySingleEpc({
      dataset: repo.getSnapshot(),
      moduleKey: 'P1_TRANSFER_OUT',
      activeWarehouseId: 'WH-B',
      rawEpcInput: 'EPC79661087',
      actor: staffWhA,
    });
    assert.equal(deniedWh.outcome, 'PERMISSION_DENIED');
    assert.equal(deniedWh.matchedDocumentIds.length, 0);

    // 3. 100% Read-Only guarantee
    assert.equal(JSON.stringify(repo.getSnapshot()), snapshotBefore);
  }
);

runScenario(
  'C13',
  'Active EPC Lookup Banner tách biệt khỏi ô Search mã phiếu, hỗ trợ gợi ý khi bị ẩn bởi Tab/Bộ lọc khác và giữ nguyên Search/Filter khi Xóa hoặc Hủy quét',
  () => {
    const controlsSrc = readSource(
      'src/components/shared/DocumentEpcLookupControls.tsx'
    );
    assert.ok(controlsSrc.includes('data-active-epc-lookup-banner="true"'));
    assert.ok(controlsSrc.includes('Đang tìm theo EPC:'));
    assert.match(
      controlsSrc,
      /phiếu liên quan[\s\S]*trạng thái hoặc bộ[\s\S]*lọc khác\./
    );
    assert.ok(controlsSrc.includes('Xem tất cả'));

    for (const relFile of ALL_8_LIST_SCREEN_FILES) {
      const src = readSource(relFile);
      assert.equal(
        src.includes('setSearchQuery(epcLookup'),
        false,
        `${relFile} must never overwrite searchQuery with active EPC lookup`
      );
    }
  }
);

runScenario(
  'C14',
  'Khử trùng lặp ID phiếu, không tự động mở chi tiết khi chỉ khớp 01 phiếu và hỗ trợ xử lý lỗi tra cứu (LOOKUP_ERROR + Thử lại)',
  () => {
    const repo = createFullSeededRepo();
    const snap = repo.getSnapshot();

    const allModules: DocumentEpcLookupModuleKey[] = [
      'P8_EPC_BATCH',
      'P10_PACKING_LIST',
      'P10_RECEIVING_DOCUMENT',
      'P1_TRANSFER_OUT',
      'P2_TRANSFER_IN',
      'P5_STOCKTAKE',
      'P3_LOCATION_TRANSFER',
      'P7_EPC_DISPOSAL',
    ];
    for (const mod of allModules) {
      const samples = buildModuleEpcLookupSampleCandidates(
        snap,
        mod,
        'WH-A',
        DEFAULT_DEMO_ACTOR
      );
      assert.ok(samples.length >= 2);
    }

    const errRes = lookupDocumentsBySingleEpc({
      dataset: snap,
      moduleKey: 'P8_EPC_BATCH',
      activeWarehouseId: 'WH-A',
      rawEpcInput: 'EPC-B01-0001',
      actor: DEFAULT_DEMO_ACTOR,
      simulateLookupError: true,
    });
    assert.equal(errRes.outcome, 'LOOKUP_ERROR');
    assert.equal(errRes.matchedDocumentIds.length, 0);

    const batch = snap.epcBatches
      .filter(isEpcBatchDocument)
      .find((b) => b.warehouseId === 'WH-A')!;
    const okRes = lookupDocumentsBySingleEpc({
      dataset: snap,
      moduleKey: 'P8_EPC_BATCH',
      activeWarehouseId: 'WH-A',
      rawEpcInput: batch.expectedEpcMemberships[0].canonicalEpcCode,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(
      new Set(okRes.matchedDocumentIds).size,
      okRes.matchedDocumentIds.length
    );

    const controlsSrc = readSource(
      'src/components/shared/DocumentEpcLookupControls.tsx'
    );
    assert.ok(controlsSrc.includes('Thử lại'));
  }
);

const passedCount = results.filter((r) => r.status === 'PASS').length;
const failedCount = results.filter((r) => r.status === 'FAIL').length;

console.log(
  `\nPhase 08 Refinement #17 Acceptance Summary: ${passedCount}/${results.length} passed, ${failedCount} failed.`
);

if (failedCount > 0) {
  process.exit(1);
}
