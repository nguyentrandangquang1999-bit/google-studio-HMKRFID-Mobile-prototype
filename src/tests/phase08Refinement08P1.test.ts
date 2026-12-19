import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { InventoryType } from '../domain/models/inventoryAccounting';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  TransferGoodsType,
  TransferStatus,
} from '../domain/models/transfer';
import { SKU, TrackingMode } from '../domain/models/types';
import { P1_ROUTE_PATHS } from '../modules/transfer-out/p1Routes';
import {
  applyScopedSelectAllToggle,
  buildBulkNonRfidCatalog,
  computeScopedSelectAllState,
  evaluateBulkSelectionSummary,
  filterCatalogForPickerTab,
  PendingBulkSkuQuantities,
  togglePendingSkuSelection,
  updatePendingSkuRawQuantity,
  validateAndBuildBulkNonRfidBatch,
} from '../modules/transfer-out/services/nonRfidBulkSelectionService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  completeTransferOutbound,
  createWorkingDraftFromSetup,
  saveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import { resolvePostSaveDestination } from '../modules/transfer-out/services/transferPostSaveOrchestrator';
import { getAvailableStockForSku } from '../modules/transfer-out/services/transferSelectors';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

class InMemoryTestStorage implements StorageAdapter {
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

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function createRichNonRfidRepo(): MockDomainRepository {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  ensureP1MasterFixturesSeeded(repo);

  // Add extra NON_RFID SKUs (total 12+ SKUs including ACTIVE, DISCONTINUED, DEACTIVATED, and 0-stock)
  const extraSkus: Array<{ sku: SKU; stockWhA: number }> = [
    {
      sku: {
        id: 'SKU-005',
        code: 'SKU-005',
        name: 'Màn hình LG UltraGear 27 inch',
        trackingMode: TrackingMode.NON_RFID,
        unitValue: 7200000,
        skuStatus: 'ACTIVE',
      },
      stockWhA: 40,
    },
    {
      sku: {
        id: 'SKU-006',
        code: 'SKU-006',
        name: 'Ổ cứng SSD Samsung 980 Pro 1TB',
        trackingMode: TrackingMode.NON_RFID,
        unitValue: 2900000,
        skuStatus: 'ACTIVE',
      },
      stockWhA: 65,
    },
    {
      sku: {
        id: 'SKU-007',
        code: 'SKU-007',
        name: 'Webcam Logitech Brio 4K',
        trackingMode: TrackingMode.NON_RFID,
        unitValue: 4100000,
        skuStatus: 'ACTIVE',
      },
      stockWhA: 25,
    },
    {
      sku: {
        id: 'SKU-008',
        code: 'SKU-008',
        name: 'Cáp USB-C Anker PowerLine III',
        trackingMode: TrackingMode.NON_RFID,
        unitValue: 350000,
        skuStatus: 'ACTIVE',
      },
      stockWhA: 120,
    },
    {
      sku: {
        id: 'SKU-009',
        code: 'SKU-009',
        name: 'Hub chuyển đổi Ugreen 9-in-1',
        trackingMode: TrackingMode.NON_RFID,
        unitValue: 1150000,
        skuStatus: 'ACTIVE',
      },
      stockWhA: 55,
    },
    {
      sku: {
        id: 'SKU-010',
        code: 'SKU-010',
        name: 'Đế tản nhiệt Cooler Master Ergostand',
        trackingMode: TrackingMode.NON_RFID,
        unitValue: 890000,
        skuStatus: 'ACTIVE',
      },
      stockWhA: 30,
    },
    {
      sku: {
        id: 'SKU-DISC-01',
        code: 'SKU-DISC-01',
        name: 'Phụ kiện hộp kính phiên bản cũ (Ngừng KD)',
        trackingMode: TrackingMode.NON_RFID,
        unitValue: 180000,
        skuStatus: 'DISCONTINUED',
      },
      stockWhA: 12,
    },
    {
      sku: {
        id: 'SKU-DEACT-01',
        code: 'SKU-DEACT-01',
        name: 'Sản phẩm ngừng hoạt động hoàn toàn',
        trackingMode: TrackingMode.NON_RFID,
        unitValue: 100000,
        skuStatus: 'DEACTIVATED',
      },
      stockWhA: 10,
    },
    {
      sku: {
        id: 'SKU-ZERO-01',
        code: 'SKU-ZERO-01',
        name: 'Sản phẩm hết tồn kho',
        trackingMode: TrackingMode.NON_RFID,
        unitValue: 250000,
        skuStatus: 'ACTIVE',
      },
      stockWhA: 0,
    },
  ];

  repo.commitDomainUpdate((draft) => {
    for (const item of extraSkus) {
      if (!draft.skus.some((s) => s.id === item.sku.id)) {
        draft.skus.push(item.sku);
      }
      draft.inventoryRecords.push({
        warehouseId: 'WH-A',
        skuId: item.sku.id,
        inventoryType: InventoryType.ACTIVE_NON_RFID,
        quantity: item.stockWhA,
      });
    }
    return draft;
  });

  return repo;
}

const tests: Array<{ name: string; run: () => void }> = [];
function test(name: string, run: () => void) {
  tests.push({ name, run });
}

test('TC-01 (AC-01..AC-05): Multi-select 5 different SKUs keeps all selected; deselecting & reselecting resets to 1', () => {
  const repo = createRichNonRfidRepo();
  const catalog = buildBulkNonRfidCatalog({
    dataset: repo.getSnapshot(),
    sourceWarehouseId: 'WH-A',
    existingLines: [],
  });

  // DISCONTINUED with stock IS selectable; DEACTIVATED and 0-stock are NOT selectable
  const discEntry = catalog.find((e) => e.sku.id === 'SKU-DISC-01');
  assert.ok(discEntry && discEntry.selectable === true);
  assert.equal(
    catalog.some((e) => e.sku.id === 'SKU-DEACT-01'),
    false
  );
  assert.equal(
    catalog.some((e) => e.sku.id === 'SKU-ZERO-01'),
    false
  );

  let selected: PendingBulkSkuQuantities = {};
  const five = catalog.slice(0, 5);
  for (const entry of five) {
    selected = togglePendingSkuSelection(selected, entry);
  }
  assert.equal(Object.keys(selected).length, 5);
  for (const entry of five) {
    assert.equal(selected[entry.sku.id], '1');
  }

  // Edit quantity on first, deselect, reselect -> defaults back to "1"
  selected = updatePendingSkuRawQuantity(selected, five[0].sku.id, '7');
  assert.equal(selected[five[0].sku.id], '7');
  selected = togglePendingSkuSelection(selected, five[0]);
  assert.equal(Object.prototype.hasOwnProperty.call(selected, five[0].sku.id), false);
  assert.equal(Object.keys(selected).length, 4);

  selected = togglePendingSkuSelection(selected, five[0]);
  assert.equal(selected[five[0].sku.id], '1');
  assert.equal(Object.keys(selected).length, 5);
});

test('TC-02 (AC-06, AC-07, AC-16, AC-17): Independent quantities aggregate accurately (3 + 5 + 10 = 18 SP across 3 SKU)', () => {
  const repo = createRichNonRfidRepo();
  const catalog = buildBulkNonRfidCatalog({
    dataset: repo.getSnapshot(),
    sourceWarehouseId: 'WH-A',
    existingLines: [],
  });

  let selected: PendingBulkSkuQuantities = {
    'SKU-001': '3',
    'SKU-002': '5',
    'SKU-003': '10',
  };

  // Mutating SKU-001 does not affect SKU-002 or SKU-003
  selected = updatePendingSkuRawQuantity(selected, 'SKU-001', '3');
  const summary = evaluateBulkSelectionSummary(catalog, selected);
  assert.equal(summary.selectedSkuCount, 3);
  assert.equal(summary.totalAdditionalQuantity, 18);
  assert.equal(summary.hasInvalidSelection, false);
  assert.equal(summary.canConfirm, true);
});

test('TC-03 & TC-04 (AC-08..AC-10): Search and Tất cả / Đã chọn tab switching preserve selections & quantities', () => {
  const repo = createRichNonRfidRepo();
  const snap = repo.getSnapshot();

  // Select SKU-001 with quantity 4
  const fullCatalog = buildBulkNonRfidCatalog({
    dataset: snap,
    sourceWarehouseId: 'WH-A',
    existingLines: [],
  });
  let selected: PendingBulkSkuQuantities = { 'SKU-001': '4' };

  // Search for "chuot" -> only SKU-002 visible, select SKU-002 with qty 6
  const searchChuot = buildBulkNonRfidCatalog({
    dataset: snap,
    sourceWarehouseId: 'WH-A',
    existingLines: [],
    selectedQuantities: selected,
    searchQuery: 'chuot',
  });
  assert.equal(searchChuot.length, 1);
  assert.equal(searchChuot[0].sku.id, 'SKU-002');
  selected = togglePendingSkuSelection(selected, searchChuot[0]);
  selected = updatePendingSkuRawQuantity(selected, 'SKU-002', '6');

  // Even while search is narrowed to "chuot", global summary counts BOTH SKUs (2 SKU, 10 SP)
  const summaryDuringSearch = evaluateBulkSelectionSummary(fullCatalog, selected);
  assert.equal(summaryDuringSearch.selectedSkuCount, 2);
  assert.equal(summaryDuringSearch.totalAdditionalQuantity, 10);

  // Switch to SELECTED tab with cleared search -> shows both SKU-001 & SKU-002
  const selectedTabItems = filterCatalogForPickerTab(
    fullCatalog,
    selected,
    'SELECTED'
  );
  assert.deepEqual(
    selectedTabItems.map((e) => e.sku.id),
    ['SKU-001', 'SKU-002']
  );

  // Edit quantity inside SELECTED tab, then switch back to ALL
  selected = updatePendingSkuRawQuantity(selected, 'SKU-001', '9');
  const summaryAfterEdit = evaluateBulkSelectionSummary(fullCatalog, selected);
  assert.equal(summaryAfterEdit.totalAdditionalQuantity, 15);
});

test('TC-05, TC-06 & TC-07 (AC-11..AC-13): Scoped Select All preserves existing quantities and scoped Deselect All preserves out-of-scope selections', () => {
  const repo = createRichNonRfidRepo();
  const snap = repo.getSnapshot();

  // User already selected SKU-001 (Laptop) with quantity = 10
  let selected: PendingBulkSkuQuantities = { 'SKU-001': '10' };

  // Search "Logitech" -> matches SKU-002 (Chuột Logitech) & SKU-007 (Webcam Logitech)
  const logitechScope = buildBulkNonRfidCatalog({
    dataset: snap,
    sourceWarehouseId: 'WH-A',
    existingLines: [],
    selectedQuantities: selected,
    searchQuery: 'Logitech',
  });
  assert.equal(logitechScope.length, 2);

  // Before Select All: unchecked in this scope
  const state0 = computeScopedSelectAllState(logitechScope, selected, 'ALL');
  assert.equal(state0.checked, false);
  assert.equal(state0.indeterminate, false);
  assert.equal(state0.eligibleScopeCount, 2);

  // Select SKU-002 with qty = 10 -> state becomes indeterminate
  selected = { ...selected, 'SKU-002': '10' };
  const statePartial = computeScopedSelectAllState(logitechScope, selected, 'ALL');
  assert.equal(statePartial.checked, false);
  assert.equal(statePartial.indeterminate, true);

  // TC-05 & TC-06: Click Select All in Logitech scope -> selects SKU-007 (=1), keeps SKU-002 (=10) and SKU-001 (=10)
  selected = applyScopedSelectAllToggle(selected, logitechScope, 'ALL');
  assert.equal(selected['SKU-001'], '10');
  assert.equal(selected['SKU-002'], '10');
  assert.equal(selected['SKU-007'], '1');
  assert.equal(Object.keys(selected).length, 3);

  const stateChecked = computeScopedSelectAllState(logitechScope, selected, 'ALL');
  assert.equal(stateChecked.checked, true);
  assert.equal(stateChecked.indeterminate, false);

  // TC-07: Deselect All in Logitech scope -> removes ONLY SKU-002 & SKU-007; SKU-001 (=10) remains untouched!
  selected = applyScopedSelectAllToggle(selected, logitechScope, 'ALL');
  assert.equal(selected['SKU-001'], '10');
  assert.equal(Object.prototype.hasOwnProperty.call(selected, 'SKU-002'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(selected, 'SKU-007'), false);
  assert.equal(Object.keys(selected).length, 1);
});

test('TC-08 (AC-15): Invalid quantities (negative, decimal, empty, zero, exceeding stock) block confirmation without silent clamping', () => {
  const repo = createRichNonRfidRepo();
  const catalog = buildBulkNonRfidCatalog({
    dataset: repo.getSnapshot(),
    sourceWarehouseId: 'WH-A',
    existingLines: [],
  });
  const sku1Stock = catalog.find((e) => e.sku.id === 'SKU-001')!
    .remainingSelectableStock;

  for (const invalidRaw of ['', '0', '-5', '2.5', 'abc', String(sku1Stock + 1)]) {
    const selected: PendingBulkSkuQuantities = {
      'SKU-001': invalidRaw,
      'SKU-002': '3',
    };
    const summary = evaluateBulkSelectionSummary(catalog, selected);
    assert.equal(summary.canConfirm, false, `Input "${invalidRaw}" must block confirm`);
    assert.equal(summary.hasInvalidSelection, true);
    assert.equal(summary.validationBySkuId['SKU-001'].valid, false);
    assert.equal(summary.validationBySkuId['SKU-001'].rawValue, invalidRaw);
    assert.equal(summary.validationBySkuId['SKU-002'].valid, true);
  }
});

test('TC-09 & TC-13 (AC-19, AC-20): Existing SKU additive merge (5 + 3 = 8) without duplicate lines & accurate reopen stock', () => {
  const repo = createRichNonRfidRepo();
  const snap = repo.getSnapshot();
  const physicalStock = getAvailableStockForSku(snap, 'WH-A', 'SKU-001');

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 5,
      inventorySnapshotAtCreation: physicalStock,
      unitValueSnapshot: 15500000,
    },
  ];

  // Picker catalog reflects remaining stock = physicalStock - 5 (no double subtraction)
  const catalog = buildBulkNonRfidCatalog({
    dataset: snap,
    sourceWarehouseId: 'WH-A',
    existingLines: draft.nonRfidLines,
  });
  const sku1Entry = catalog.find((e) => e.sku.id === 'SKU-001')!;
  assert.equal(sku1Entry.existingQuantity, 5);
  assert.equal(sku1Entry.remainingSelectableStock, physicalStock - 5);

  // Batch confirm adding 3 more of SKU-001 + 2 of SKU-002
  const batch = validateAndBuildBulkNonRfidBatch({
    liveDataset: snap,
    workingDraft: draft,
    selectedQuantities: {
      'SKU-001': '3',
      'SKU-002': '2',
    },
  });
  assert.equal(batch.valid, true);
  assert.equal(batch.totalAddedSkuCount, 2);
  assert.equal(batch.totalAddedQuantity, 5);

  // Unique canonical lines: SKU-001 merged to 8, SKU-002 added with 2
  assert.equal(batch.mergedLines.length, 2);
  const mergedSku1 = batch.mergedLines.find((l) => l.skuId === 'SKU-001')!;
  assert.equal(mergedSku1.requestedQuantity, 8);

  // Reopen picker with updated working lines -> reflects 8 existing and remaining = physicalStock - 8
  const reopenedCatalog = buildBulkNonRfidCatalog({
    dataset: snap,
    sourceWarehouseId: 'WH-A',
    existingLines: batch.mergedLines,
  });
  const reopenedSku1 = reopenedCatalog.find((e) => e.sku.id === 'SKU-001')!;
  assert.equal(reopenedSku1.existingQuantity, 8);
  assert.equal(reopenedSku1.remainingSelectableStock, physicalStock - 8);
});

test('TC-10 & TC-12 (AC-18, AC-21..AC-24): Batch add 10 SKUs in single working-state commit with ZERO actual inventory deduction', () => {
  const repo = createRichNonRfidRepo();
  const snapBefore = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );

  const selected10: PendingBulkSkuQuantities = {
    'SKU-001': '2',
    'SKU-002': '3',
    'SKU-003': '4',
    'SKU-004': '1',
    'SKU-005': '5',
    'SKU-006': '2',
    'SKU-007': '3',
    'SKU-008': '10',
    'SKU-009': '4',
    'SKU-010': '6',
  };

  const stockSku1Before = getAvailableStockForSku(snapBefore, 'WH-A', 'SKU-001');
  const batch = validateAndBuildBulkNonRfidBatch({
    liveDataset: snapBefore,
    workingDraft: draft,
    selectedQuantities: selected10,
  });

  assert.equal(batch.valid, true);
  assert.equal(batch.totalAddedSkuCount, 10);
  assert.equal(batch.totalAddedQuantity, 40);
  assert.equal(batch.mergedLines.length, 10);

  // AC-24: Physical inventory at WH-A MUST NOT be mutated during Add SKU
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'),
    stockSku1Before
  );
  // TC-12: Canceling before calling commit leaves original workingDraft.nonRfidLines untouched
  assert.equal(draft.nonRfidLines.length, 0);
});

test('TC-11: Live stock drop before batch confirmation aborts all-or-nothing with actionable per-SKU error & zero partial updates', () => {
  const repo = createRichNonRfidRepo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );

  // Operator selected SKU-001 = 2 and SKU-007 = 20 (originally stock = 25)
  const pending: PendingBulkSkuQuantities = {
    'SKU-001': '2',
    'SKU-007': '20',
  };

  // Before confirmation, concurrent outbound reduces SKU-007 stock at WH-A to 5
  repo.commitDomainUpdate((d) => {
    const rec = d.inventoryRecords.find(
      (r) => r.warehouseId === 'WH-A' && r.skuId === 'SKU-007'
    );
    if (rec) rec.quantity = 5;
    return d;
  });

  const liveRes = validateAndBuildBulkNonRfidBatch({
    liveDataset: repo.getSnapshot(),
    workingDraft: draft,
    selectedQuantities: pending,
  });

  assert.equal(liveRes.valid, false);
  assert.ok(liveRes.errorsBySkuId['SKU-007']);
  assert.equal(liveRes.errorsBySkuId['SKU-001'], undefined);
  // All-or-nothing: mergedLines unchanged (no partial addition of SKU-001!)
  assert.equal(liveRes.mergedLines.length, 0);
});

test('TC-14 & TC-15 (AC-25): Bulk-added Non-RFID SKUs integrate cleanly with Refinement #07 Draft Save ("Tạm") & Outbound Completion ("Đang đi")', () => {
  const repo = createRichNonRfidRepo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  const stock1Before = getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001');
  const stock2Before = getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-002');
  const stock3Before = getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-003');

  const batch = validateAndBuildBulkNonRfidBatch({
    liveDataset: repo.getSnapshot(),
    workingDraft: draft,
    selectedQuantities: {
      'SKU-001': '3',
      'SKU-002': '5',
      'SKU-003': '10',
    },
  });
  assert.equal(batch.valid, true);
  draft.nonRfidLines = batch.mergedLines;
  draft.isDirty = true;

  // TC-14: Save Draft -> status DRAFT ("Tạm"), target EDITOR (persisted Draft Detail)
  const saved = saveTransferDraft(repo, draft, DEFAULT_DEMO_ACTOR);
  assert.equal(saved.success, true);
  assert.equal(saved.document!.status, TransferStatus.DRAFT);
  assert.equal(saved.document!.nonRfidLines.length, 3);
  assert.equal(
    resolvePostSaveDestination(saved.document!, 'SAVE_DRAFT_OPEN_DETAIL')
      .targetPath,
    P1_ROUTE_PATHS.EDITOR
  );
  // Draft save does NOT deduct inventory
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'),
    stock1Before
  );

  // TC-15: Complete Outbound -> status IN_TRANSIT ("Đang đi"), target READONLY_DETAIL, exact deduction
  draft.documentId = saved.document!.id;
  draft.documentCode = saved.document!.documentCode;
  const completed = completeTransferOutbound(repo, draft, DEFAULT_DEMO_ACTOR);
  assert.equal(completed.success, true);
  assert.equal(completed.document!.status, TransferStatus.IN_TRANSIT);
  assert.equal(
    resolvePostSaveDestination(
      completed.document!,
      'COMPLETE_OUTBOUND_OPEN_DETAIL'
    ).targetPath,
    P1_ROUTE_PATHS.READONLY_DETAIL
  );
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'),
    stock1Before - 3
  );
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-002'),
    stock2Before - 5
  );
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-003'),
    stock3Before - 10
  );
});

test('TC-16 & TC-17 (AC-01, AC-26, AC-27): SkuPickerScreen & BulkSkuSelectionCard UI contracts (checkboxes, inline stepper, tabs, double-submit lock, no monetary summary)', () => {
  const pickerSource = readWorkspaceFile(
    'src/modules/transfer-out/screens/SkuPickerScreen.tsx'
  );
  const cardSource = readWorkspaceFile(
    'src/modules/transfer-out/components/BulkSkuSelectionCard.tsx'
  );

  // Legacy bottom single-SKU sheet removed from SkuPickerScreen
  assert.equal(pickerSource.includes('SkuQuantitySheet'), false);
  // Multi-select checkboxes & tabs & scoped select all present
  assert.ok(cardSource.includes('role="checkbox"'));
  assert.ok(cardSource.includes('data-bulk-sku-inline-editor'));
  assert.ok(cardSource.includes('inputMode="numeric"'));
  assert.ok(pickerSource.includes('Tất cả ('));
  assert.ok(pickerSource.includes('Đã chọn ('));
  assert.ok(pickerSource.includes('data-bulk-select-all-bar="true"'));
  assert.ok(pickerSource.includes('aria-checked={'));
  assert.ok(pickerSource.includes('Thêm vào phiếu ('));
  // Double-submit lock present (TC-16)
  assert.ok(pickerSource.includes('submittingLockRef'));
  // Responsive safety & no monetary total in summary (Section 8.1 & TC-17)
  assert.ok(pickerSource.includes('Tổng số lượng:'));
  assert.equal(pickerSource.includes('Tổng trị giá'), false);
  assert.ok(cardSource.includes('flex-wrap'));
  assert.ok(cardSource.includes('break-words'));
});

let passed = 0;
for (const t of tests) {
  try {
    t.run();
    passed += 1;
    console.log(`✓ ${t.name}`);
  } catch (err) {
    console.error(`✗ ${t.name}`);
    console.error(err);
    process.exit(1);
  }
}
console.log(`\nPhase 08 Refinement #08 P1 suite: ${passed}/${tests.length} PASS`);
