/**
 * P10 Entry/List Flow Refinement Verification Suite
 * Covers [UI-P10-01]..[UI-P10-08] and Additional Preservation Requirements:
 * - Strict 3-screen separation: Danh sách Nhập hàng, Chọn PL Tạo phiếu, Phiếu đóng gói
 * - Speed-dial FAB ("Tạo phiếu nhập hàng") on both Receiving List and standalone Packing List
 * - Origin-aware Back navigation from Chọn PL Tạo phiếu
 * - Compact Figma-aligned card structure on Chọn PL Tạo phiếu (Mã PL, badge, NCC, Ngày tạo, SL Phiếu Nhập, Tổng SL SP)
 * - Preservation of "Đã hủy" tab, WAITING_RECEIPT + RECEIVING eligibility, downstream receiving flow, and zero localStorage.clear()
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PackingListDocument,
  PackingListStatus,
  SupplierReceivingDocument,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import { PACKING_RECEIVING_SUBMENU_ITEMS } from '../modules/foundation/menuRegistry';
import {
  formatPackingListCreatedAt,
  formatReceiptCountPadded,
} from '../modules/packing-receiving/components/PackingListCard';
import { P10_ROUTE_PATHS } from '../modules/packing-receiving/p10Routes';
import {
  buildCommittedReceiptLineViews,
  computePackingListSummary,
  DEFAULT_PACKING_LIST_FILTERS,
  filterPackingLists,
} from '../modules/packing-receiving/services/packingListReadModel';

const ROOT = process.cwd();
const readSrc = (relPath: string): string =>
  fs.readFileSync(path.join(ROOT, relPath), 'utf8');

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log('\n=== P10 Entry/List Flow Refinement Verification ===\n');

const receivingListSrc = readSrc(
  'src/modules/packing-receiving/screens/SupplierReceivingListScreen.tsx'
);
const selectPlSrc = readSrc(
  'src/modules/packing-receiving/screens/PackingListSelectionScreen.tsx'
);
const packingListSrc = readSrc(
  'src/modules/packing-receiving/screens/PackingListScreen.tsx'
);
const fabSrc = readSrc(
  'src/modules/packing-receiving/components/P10CreateReceiptSpeedDialFab.tsx'
);
const plCardSrc = readSrc(
  'src/modules/packing-receiving/components/PackingListCard.tsx'
);
const contextSrc = readSrc(
  'src/modules/packing-receiving/state/PackingReceivingContext.tsx'
);
const dialogsSrc = readSrc(
  'src/modules/packing-receiving/components/PackingReceivingDialogs.tsx'
);
const renderersSrc = readSrc(
  'src/modules/packing-receiving/p10ModuleRenderers.ts'
);

test('UI-P10-01: 3 P10 entry/list screens remain strictly separate routes & renderers', () => {
  const routes = new Set([
    P10_ROUTE_PATHS.PACKING_LISTS,
    P10_ROUTE_PATHS.RECEIVING_DOCUMENTS,
    P10_ROUTE_PATHS.SELECT_PACKING_LIST,
  ]);
  assert.equal(routes.size, 3, 'All 3 P10 entry/list routes must be distinct');
  assert.equal(P10_ROUTE_PATHS.PACKING_LISTS, '/packing-lists');
  assert.equal(P10_ROUTE_PATHS.RECEIVING_DOCUMENTS, '/receiving-documents');
  assert.equal(
    P10_ROUTE_PATHS.SELECT_PACKING_LIST,
    '/receiving-documents/select-packing-list'
  );

  assert.equal(PACKING_RECEIVING_SUBMENU_ITEMS.length, 2);
  assert.ok(
    PACKING_RECEIVING_SUBMENU_ITEMS.some(
      (i) => i.entryRoute === '/packing-lists'
    ),
    'Standalone Packing List submenu entry must be preserved'
  );
  assert.ok(
    PACKING_RECEIVING_SUBMENU_ITEMS.some(
      (i) => i.entryRoute === '/receiving-documents'
    ),
    'Receiving List submenu entry must be preserved'
  );

  assert.ok(
    renderersSrc.includes('PackingListScreen') &&
      renderersSrc.includes('SupplierReceivingListScreen') &&
      renderersSrc.includes('PackingListSelectionScreen')
  );
});

test('UI-P10-02: SupplierReceivingListScreen preserves title, all 4 tabs (including Đã hủy), recovery banner, and mounts Speed-Dial FAB', () => {
  assert.ok(receivingListSrc.includes('title="Danh sách Nhập hàng"'));
  assert.ok(receivingListSrc.includes('Tất cả (${counts.all})'));
  assert.ok(receivingListSrc.includes('Tạm (${counts.draft})'));
  assert.ok(receivingListSrc.includes('Hoàn thành (${counts.completed})'));
  assert.ok(
    receivingListSrc.includes('Đã hủy (${counts.cancelled})'),
    'Must preserve Đã hủy tab from R2.5/R2.6'
  );
  assert.ok(
    receivingListSrc.includes('UnsavedWorkflowRecoveryBanner'),
    'Must preserve R2.6 unsaved recovery banner'
  );
  assert.ok(
    receivingListSrc.includes('<P10CreateReceiptSpeedDialFab'),
    'SupplierReceivingListScreen must mount P10CreateReceiptSpeedDialFab'
  );
  assert.ok(
    receivingListSrc.includes("setSelectPlBackOrigin('RECEIVING_LIST')"),
    'Must set back origin to RECEIVING_LIST before navigating to SELECT_PACKING_LIST'
  );
  assert.ok(
    receivingListSrc.includes('pb-[92px]'),
    'Must reserve bottom scroll clearance for FAB'
  );
});

test('UI-P10-03: P10CreateReceiptSpeedDialFab exposes "Tạo phiếu nhập hàng" action via Adaptive Floating Menu without darkened scrim', () => {
  assert.ok(fabSrc.includes('Tạo phiếu nhập hàng'));
  assert.ok(fabSrc.includes('role="menuitem"'));
  assert.ok(fabSrc.includes('data-p10-create-fab="true"'));
  assert.ok(fabSrc.includes('useAdaptiveFloatingMenu'));
  assert.ok(!fabSrc.includes('bg-black/'));
  assert.ok(fabSrc.includes('aria-expanded={open}'));
});

test('UI-P10-04: PackingListSelectionScreen has exact title "Chọn PL Tạo phiếu" and ZERO receiving-note tabs', () => {
  assert.ok(selectPlSrc.includes('title="Chọn PL Tạo phiếu"'));
  assert.ok(
    !selectPlSrc.includes('role="tablist"'),
    'Chọn PL Tạo phiếu must not show receiving-note status tabs'
  );
  assert.ok(
    !selectPlSrc.includes('Đã hủy'),
    'Chọn PL Tạo phiếu must not include receiving-note Đã hủy tab'
  );
  assert.ok(
    !selectPlSrc.includes('SupplierReceivingStatus'),
    'Chọn PL Tạo phiếu must not mix receiving-note statuses'
  );
  assert.ok(
    selectPlSrc.includes('eligibleOnly: true'),
    'Chọn PL Tạo phiếu must filter eligible Packing Lists only'
  );
  assert.ok(
    selectPlSrc.includes('title="Bộ lọc Chọn PL"'),
    'Filter sheet on Chọn PL Tạo phiếu must use contextual title'
  );
  assert.ok(
    dialogsSrc.includes("title = 'Bộ lọc Phiếu đóng gói'"),
    'PackingListFilterSheet must support configurable title with default'
  );
});

test('UI-P10-05: Both Phiếu đóng gói and Chọn PL Tạo phiếu render shared PackingListCard with distinct click behaviors and zero SKU-type chip clutter', () => {
  assert.ok(
    packingListSrc.includes('<PackingListCard') &&
      packingListSrc.includes('onClick={() => handleOpenDetail(pl.id)}'),
    'PackingListScreen must use shared PackingListCard preserving navigation to PackingListDetailScreen'
  );
  assert.ok(
    selectPlSrc.includes('<PackingListCard') &&
      selectPlSrc.includes('onClick={() => setPickedPl(pl)}'),
    'PackingListSelectionScreen must use shared PackingListCard preserving PL selection dialog'
  );
  assert.ok(
    !packingListSrc.includes('ChevronRight') &&
      !selectPlSrc.includes('ChevronRight'),
    'Both Packing List screens must remove legacy ChevronRight from PL cards'
  );
  assert.ok(
    !selectPlSrc.includes('RFID: {summary.rfidLineCount} SKU') &&
      !selectPlSrc.includes('Thường: {summary.nonRfidLineCount} SKU') &&
      !plCardSrc.includes('rfidLineCount'),
    'Packing List card must omit unrelated SKU-type chip clutter'
  );
});

test('R05-AC-01..16 (Supersedes R01.1 Card Layout): Unified 4-layer Document Card Standard across Danh sách Nhập hàng, Phiếu đóng gói, and Chọn PL Tạo phiếu', () => {
  const unifiedCardSrc = readSrc(
    'src/modules/packing-receiving/components/P10DocumentListCard.tsx'
  );

  // AC-01, AC-02, AC-03, AC-04: Shared 4-layer visual primitive anchored on Receiving Note Card
  assert.ok(
    unifiedCardSrc.includes('data-p10-unified-doc-card="true"') &&
      unifiedCardSrc.includes('data-doc-card-header="true"') &&
      unifiedCardSrc.includes('data-doc-card-status-group="true"') &&
      unifiedCardSrc.includes('data-doc-card-context="true"') &&
      unifiedCardSrc.includes('data-doc-card-metadata-grid="true"') &&
      unifiedCardSrc.includes('data-doc-card-quantity-summary="true"'),
    'P10DocumentListCard must enforce the 4-layer unified Document Card anatomy'
  );
  assert.ok(
    unifiedCardSrc.includes('flex items-center justify-between gap-[8px]') &&
      unifiedCardSrc.includes('{documentCode}') &&
      unifiedCardSrc.includes('{statusBadge}') &&
      unifiedCardSrc.includes('<ChevronRight') &&
      unifiedCardSrc.includes('grid grid-cols-2 gap-[8px] pt-[8px] border-t border-[#F3F4F6]') &&
      unifiedCardSrc.includes('rounded-[8px] bg-[#F9FAFB] px-[10px] py-[7px]'),
    'P10DocumentListCard must place Document Code left, Status Badge + Chevron right, 2-col Metadata Grid with divider, and shaded Quantity Summary Block'
  );

  // Receiving Note Card (Danh sách Nhập hàng): uses P10DocumentListCard, Status Badge top-right, RFID/Thường Badge in Context Row
  assert.ok(
    receivingListSrc.includes('<P10DocumentListCard') &&
      receivingListSrc.includes('cardKind="receiving-note"') &&
      receivingListSrc.includes('statusBadge={\n                    <SupplierReceivingStatusBadge status={doc.status} />') &&
      receivingListSrc.includes('<SupplierReceivingTypeBadge type={doc.receivingType} />') &&
      receivingListSrc.includes('Trị giá phiếu nhập') &&
      receivingListSrc.includes("'SL EPC phiên này'") &&
      receivingListSrc.includes("'SL SP phiên này'") &&
      receivingListSrc.includes("'Ngày hủy'") &&
      receivingListSrc.includes('pendingReceiptValue'),
    'SupplierReceivingListScreen must adopt P10DocumentListCard with top-right Status Badge, distinct Context Type Badge, and all preserved fields/snapshot semantics'
  );

  // Packing List Card (Phiếu đóng gói & Chọn PL Tạo phiếu): uses P10DocumentListCard, preserves PL fields & no invented RFID/Thường badge
  assert.ok(
    plCardSrc.includes('<P10DocumentListCard') &&
      plCardSrc.includes('cardKind="packing-list"') &&
      plCardSrc.includes("'data-packing-list-card': 'true'") &&
      plCardSrc.includes('documentCode={packingList.documentCode}') &&
      plCardSrc.includes('statusBadge={<PackingListStatusBadge status={packingList.status} />}') &&
      plCardSrc.includes("packingList.supplierName || '-'") &&
      plCardSrc.includes('leftMetaLabel="Ngày tạo"') &&
      plCardSrc.includes('leftMetaValue={createdAtDisplay}') &&
      plCardSrc.includes('rightMetaLabel="SL Phiếu Nhập"') &&
      plCardSrc.includes('rightMetaValue={`${receiptCountDisplay} phiếu`}') &&
      plCardSrc.includes('quantityLabel="Tổng SL SP"') &&
      plCardSrc.includes('{summary.receivedTotal} / {summary.expectedTotal}') &&
      !plCardSrc.includes('SupplierReceivingTypeBadge'),
    'PackingListCard must adopt P10DocumentListCard with all PL fields (Ngày tạo, SL Phiếu Nhập, Tổng SL SP) and zero invented RFID/Thường badges'
  );

  // AC-11 & AC-12: Consistent reuse across Phiếu đóng gói & Chọn PL Tạo phiếu with distinct responsibilities
  assert.ok(
    packingListSrc.includes('<PackingListCard') &&
      selectPlSrc.includes('<PackingListCard') &&
      !receivingListSrc.includes('PackingListCard'),
    'Phiếu đóng gói and Chọn PL Tạo phiếu must share PackingListCard while Danh sách Nhập hàng retains its own receiving-note mapping'
  );
});

test('R01.1-AC-13: Creation datetime formats HH:mm DD/MM/YYYY when timestamp exists, never fabricates time for date-only, and zero-pads receipt count', () => {
  const withTimestamp = formatPackingListCreatedAt('2026-04-29T14:05:00.000Z');
  assert.match(
    withTimestamp,
    /^\d{2}:\d{2} \d{2}\/\d{2}\/\d{4}$/,
    'Timestamp input must format as HH:mm DD/MM/YYYY'
  );

  const dateOnly = formatPackingListCreatedAt('2026-04-29');
  assert.equal(
    dateOnly,
    '29/04/2026',
    'Date-only input must render DD/MM/YYYY without fabricating a time'
  );

  assert.equal(formatPackingListCreatedAt(null), '-');
  assert.equal(formatReceiptCountPadded(0), '00');
  assert.equal(formatReceiptCountPadded(3), '03');
  assert.equal(formatReceiptCountPadded(12), '12');
});

test('R01.1-SCOPE: Danh sách Nhập hàng stays out of scope and preserves its own receiving-note card layout', () => {
  assert.ok(
    !receivingListSrc.includes('PackingListCard'),
    'SupplierReceivingListScreen must not be switched to PackingListCard'
  );
  assert.ok(
    receivingListSrc.includes('Trị giá phiếu nhập') &&
      receivingListSrc.includes('SL EPC phiên này'),
    'SupplierReceivingListScreen receiving-note card structure must remain preserved'
  );
});

test('UI-P10-06: Behavioral eligibility check preserves BOTH WAITING_RECEIPT and RECEIVING PLs while excluding DRAFT/CLOSED/CANCELLED/empty', () => {
  const mkPl = (
    id: string,
    status: PackingListStatus,
    withLines = true
  ): PackingListDocument => ({
    id,
    documentCode: `PL-${id}`,
    documentType: 'PACKING_LIST',
    warehouseId: 'WH-01',
    supplierId: 'SUP-01',
    supplierCode: 'NCC-01',
    supplierName: 'NCC Alpha',
    status,
    receivedDate: null,
    createdAt: '2026-04-10T08:00:00.000Z',
    updatedAt: '2026-04-10T08:00:00.000Z',
    expectedLines: withLines
      ? [
          {
            lineId: `LINE-${id}`,
            skuId: 'SKU-01',
            skuCode: 'SKU-01',
            productName: 'Gọng kính mẫu',
            goodsType: SupplierReceivingType.RFID,
            expectedQuantity: 10,
            historicalReceivedQuantity: 0,
            unitCost: 250000,
          },
        ]
      : [],
  });

  const sample: PackingListDocument[] = [
    mkPl('DRAFT', PackingListStatus.DRAFT),
    mkPl('WAIT', PackingListStatus.WAITING_RECEIPT),
    mkPl('RECV', PackingListStatus.RECEIVING),
    mkPl('EMPTY', PackingListStatus.WAITING_RECEIPT, false),
    mkPl('CLOSED', PackingListStatus.CLOSED),
    mkPl('CANC', PackingListStatus.CANCELLED),
  ];

  const eligible = filterPackingLists(
    sample,
    'WH-01',
    DEFAULT_PACKING_LIST_FILTERS,
    { eligibleOnly: true }
  );

  assert.deepEqual(
    eligible.map((p) => p.id).sort(),
    ['RECV', 'WAIT'],
    'Both WAITING_RECEIPT and RECEIVING must remain eligible for creating receiving notes'
  );
});

test('UI-P10-07: Standalone PackingListScreen is preserved AND exposes Speed-Dial FAB to Chọn PL Tạo phiếu with coherent Back origin', () => {
  assert.ok(packingListSrc.includes('title="Phiếu đóng gói"'));
  assert.ok(packingListSrc.includes('Tất cả (${counts.all})'));
  assert.ok(packingListSrc.includes('Chờ Nhập (${counts.waiting})'));
  assert.ok(packingListSrc.includes('Đang nhập (${counts.receiving})'));
  assert.ok(
    packingListSrc.includes('P10_ROUTE_PATHS.PACKING_LIST_DETAIL'),
    'Tapping a PL card on standalone PackingListScreen must still open PackingListDetailScreen'
  );
  assert.ok(
    packingListSrc.includes('<P10CreateReceiptSpeedDialFab'),
    'Standalone PackingListScreen must mount P10CreateReceiptSpeedDialFab'
  );
  assert.ok(
    packingListSrc.includes("setSelectPlBackOrigin('PACKING_LISTS')"),
    'Standalone PackingListScreen FAB must record PACKING_LISTS back origin'
  );
  assert.ok(
    packingListSrc.includes('P10_ROUTE_PATHS.SELECT_PACKING_LIST'),
    'Standalone PackingListScreen FAB must navigate to SELECT_PACKING_LIST'
  );
  assert.ok(
    packingListSrc.includes('pb-[92px]'),
    'Standalone PackingListScreen must reserve bottom scroll clearance for FAB'
  );
  assert.ok(
    selectPlSrc.includes("selectPlBackOrigin === 'PACKING_LISTS'") &&
      selectPlSrc.includes('P10_ROUTE_PATHS.PACKING_LISTS') &&
      selectPlSrc.includes('P10_ROUTE_PATHS.RECEIVING_DOCUMENTS'),
    'Chọn PL Tạo phiếu Back action must coherently return to originating screen'
  );
  assert.ok(
    contextSrc.includes('selectPlBackOrigin') &&
      contextSrc.includes('setSelectPlBackOrigin'),
    'PackingReceivingContext must manage selectPlBackOrigin state'
  );
});

test('UI-P10-08: Downstream receiving creation flow, zero localStorage.clear(), and zero <footer> tags preserved', () => {
  assert.ok(
    selectPlSrc.includes('<ReceivingTypeDialog') &&
      selectPlSrc.includes('openNewReceiptFromPackingList') &&
      selectPlSrc.includes('P10_ROUTE_PATHS.RECEIPT_DETAIL'),
    'Selecting a PL on Chọn PL Tạo phiếu must open ReceivingTypeDialog and continue into SupplierReceivingEditorScreen'
  );

  for (const [label, content] of [
    ['SupplierReceivingListScreen', receivingListSrc],
    ['PackingListSelectionScreen', selectPlSrc],
    ['PackingListScreen', packingListSrc],
    ['PackingListCard', plCardSrc],
    ['P10CreateReceiptSpeedDialFab', fabSrc],
    ['PackingReceivingContext', contextSrc],
  ]) {
    assert.ok(
      !content.includes('localStorage.clear'),
      `${label} must never call localStorage.clear()`
    );
    assert.ok(
      !content.includes('<footer'),
      `${label} must not contain <footer> tags`
    );
  }
});

const editorSrc = readSrc(
  'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx'
);
const badgesSrc = readSrc(
  'src/modules/packing-receiving/components/PackingReceivingBadges.tsx'
);

test('R02-AC-01..06: Active RFID editor renders "Chi tiết {documentCode}", dedicated Loại/Trạng thái card ([RFID]+[Tạm]), and separate Source PL section with actual PL status, createdAt, cumulative qty, and session EPC counter', () => {
  // AC-01: Header title uses Chi tiết {documentCode} for active RFID editor
  assert.ok(
    editorSrc.includes(
      'isRfid\n            ? `Chi tiết ${workingReceipt.documentCode}`\n            : `Phiếu Nhập ${workingReceipt.documentCode}`'
    ),
    'Active RFID editor must display title "Chi tiết {documentCode}" while preserving Non-RFID title'
  );

  // AC-02 & AC-03: Dedicated Loại/Trạng thái row with [RFID] and authoritative [Tạm] status (not action label Lưu tạm)
  assert.ok(
    editorSrc.includes('data-p10-rfid-type-status="true"') &&
      editorSrc.includes('Loại/Trạng thái') &&
      /labelOverride=\{\s*workingReceipt\.status === SupplierReceivingStatus\.DRAFT\s*\?\s*'Tạm'\s*:\s*undefined\s*\}/.test(
        editorSrc
      ),
    'RFID editor must render dedicated Loại/Trạng thái row with authoritative Tạm label override for DRAFT'
  );
  assert.ok(
    badgesSrc.includes('labelOverride?: string') &&
      badgesSrc.includes('labelOverride ?? getSupplierReceivingStatusLabel(status)'),
    'SupplierReceivingStatusBadge must support optional labelOverride without breaking default callers'
  );

  // AC-04, AC-05, AC-06: Separate Source PL section with actual PL status badge, supplier name, formatted source PL createdAt, cumulative SL SP, and preserved SL EPC phiên này
  const sourcePlIdx = editorSrc.indexOf('data-p10-rfid-source-pl="true"');
  assert.ok(sourcePlIdx !== -1, 'RFID editor must render separate Source Packing List section');
  const sourcePlEnd = editorSrc.indexOf('</section>', sourcePlIdx);
  const sourcePlSlice = editorSrc.slice(sourcePlIdx, sourcePlEnd);
  assert.ok(
    sourcePlSlice.includes('Từ {workingReceipt.packingListCode}') &&
      sourcePlSlice.includes('<PackingListStatusBadge status={sourcePl.status} />'),
    'Source PL section must display Từ {PL code} and actual source PackingListStatusBadge'
  );
  assert.ok(
    sourcePlSlice.includes("sourcePl?.supplierName || workingReceipt.supplierName || '-'"),
    'Source PL section must display actual supplier name'
  );
  assert.ok(
    sourcePlSlice.includes('Ngày tạo') &&
      sourcePlSlice.includes('formatPackingListCreatedAt(sourcePl?.createdAt)'),
    'Source PL section must format actual source PL createdAt without fabricating time'
  );
  assert.ok(
    sourcePlSlice.includes('SL SP (Đã nhận / Dự kiến)') &&
      sourcePlSlice.includes('${plSummary.receivedTotal} / ${plSummary.expectedTotal}'),
    'Source PL section must display cumulative PL received/expected quantity'
  );
  assert.ok(
    sourcePlSlice.includes('SL EPC phiên này') &&
      sourcePlSlice.includes('{totalUnits} EPC'),
    'Source PL section must preserve SL EPC phiên này session counter'
  );
});

test('R02-AC-07..11: RFID SKU card renders Figma 4-field inline quantities, RFID badge + functional EPC detail chevron, and compact light-blue Map EPC + neutral Xem DS EPC buttons', () => {
  const cardIdx = editorSrc.indexOf('data-rfid-sku-card="true"');
  assert.ok(cardIdx !== -1, 'Active RFID editor must render data-rfid-sku-card');
  const cardEnd = editorSrc.indexOf('// Non-RFID SKU Card', cardIdx);
  const cardSlice = editorSrc.slice(cardIdx, cardEnd);

  // Row 1: SKU code + RFID badge + functional EPC detail chevron
  assert.ok(
    cardSlice.includes('{line.skuCode}') &&
      cardSlice.includes('<SupplierReceivingTypeBadge\n                                    type={SupplierReceivingType.RFID}') &&
      cardSlice.includes('onNavigate(P10_ROUTE_PATHS.EPC_DETAIL)') &&
      cardSlice.includes('<ChevronRight'),
    'RFID SKU card Row 1 must show SKU code, RFID badge, and functional EPC detail chevron'
  );

  // Row 3: 4 inline quantity fields in exact Figma order without shaded boxes
  assert.ok(cardSlice.includes('data-rfid-sku-quantities="4-fields"'));
  const iExp = cardSlice.indexOf('Dự kiến');
  const iRecv = cardSlice.indexOf('Đã nhận');
  const iRem = cardSlice.indexOf('Còn lại');
  const iSess = cardSlice.indexOf('SL Phiên này');
  assert.ok(
    iExp !== -1 && iExp < iRecv && iRecv < iRem && iRem < iSess,
    'RFID SKU card must display 4 quantity fields in exact order: Dự kiến, Đã nhận, Còn lại, SL Phiên này'
  );
  assert.ok(
    cardSlice.includes('text-[#CA3500]') && cardSlice.includes('{acceptedCount}'),
    'Remaining quantity emphasis and authoritative session acceptedCount must be rendered'
  );

  // Row 4: Compact light-blue Map EPC + neutral Xem DS EPC (NO legacy full-width black Map EPC button)
  assert.ok(
    cardSlice.includes('bg-[#EFF6FF]') &&
      cardSlice.includes('text-[#155DFC]') &&
      cardSlice.includes('<span>Map EPC</span>') &&
      cardSlice.includes('onNavigate(P10_ROUTE_PATHS.RFID_SCANNER)'),
    'Map EPC button must be compact light-blue with blue text/icon and navigate to RFID_SCANNER'
  );
  assert.ok(
    cardSlice.includes('bg-[#F3F4F6]') &&
      cardSlice.includes('text-[#364153]') &&
      cardSlice.includes('<span>Xem DS EPC</span>'),
    'Xem DS EPC button must be compact light-neutral with dark-gray text/icon'
  );
  assert.ok(
    !cardSlice.includes('bg-[#030213]'),
    'Legacy black full-width Map EPC button must be removed from RFID SKU card'
  );
});

test('R02-AC-12..18: RFID editor uses underline Result Tabs with preserved SKU-group counters, centered empty states, CompactSaveIndicator, Search/Sort/Filter, collapsed Prototype QC, and GlobalFloatingActionMenu', () => {
  // Underline tabs with all 3 labels & counters (heading updated in Phase 08 Refinement #04)
  assert.ok(
    editorSrc.includes('Danh sách SKU RFID cần nhập') &&
      !editorSrc.includes('Chọn SKUs RFID cần nhập') &&
      editorSrc.includes("label: 'Chưa quét'") &&
      editorSrc.includes('count: rfidGroups.unscanned.length') &&
      editorSrc.includes("label: 'Hợp lệ'") &&
      editorSrc.includes('count: rfidGroups.valid.length') &&
      editorSrc.includes("label: 'Không hợp lệ'") &&
      editorSrc.includes('count: rfidGroups.invalid.length') &&
      editorSrc.includes('border-b-2') &&
      editorSrc.includes('border-[#155DFC] text-[#155DFC]'),
    'RFID Result Tabs must use Figma underline style under Danh sách SKU RFID cần nhập while preserving all 3 actual SKU-group counters'
  );

  // Centered empty states across all 3 tabs
  assert.ok(
    editorSrc.includes('data-rfid-empty-state="true"') &&
      editorSrc.includes('<Scan') &&
      editorSrc.includes('rfidEmptyMessage'),
    'Empty Result Tabs must render centered scanner icon and contextual Vietnamese message'
  );

  // Preserved enhancements: CompactSaveIndicator, SkuListSearchFilterBar, GlobalFloatingActionMenu, collapsed Prototype QC
  assert.ok(editorSrc.includes('<CompactSaveIndicator'));
  assert.ok(editorSrc.includes('<SkuListSearchFilterBar'));
  assert.ok(
    editorSrc.includes('<GlobalFloatingActionMenu') &&
      editorSrc.includes("label: 'Hoàn thành Phiếu Nhập'") &&
      editorSrc.includes("label: 'Lưu tạm'") &&
      editorSrc.includes("label: 'Hủy phiếu'"),
    'GlobalFloatingActionMenu must be preserved with Hoàn thành Phiếu Nhập, Lưu tạm, and Hủy phiếu'
  );
  assert.ok(
    editorSrc.includes('Tùy chọn kiểm thử giao dịch (Prototype QC)') &&
      editorSrc.includes('useState(false)'),
    'Prototype QC panel must remain collapsible and collapsed by default'
  );
  assert.ok(
    !editorSrc.includes('<footer') && !editorSrc.includes('localStorage.clear'),
    'SupplierReceivingEditorScreen must have zero <footer> tags and zero localStorage.clear() calls'
  );
});

test('R02-AC-19..20: Non-RFID Receiving Editor stays strictly out of scope and preserves its own heading & tab layout', () => {
  assert.ok(
    editorSrc.includes('Chọn SKUs thường cần nhập') &&
      editorSrc.includes('Chưa nhập (${nonRfidGroups.unentered.length})') &&
      editorSrc.includes('Khớp (${nonRfidGroups.matched.length})') &&
      editorSrc.includes('Không khớp (${nonRfidGroups.mismatched.length})'),
    'Non-RFID Receiving Editor heading and tabs must remain untouched'
  );
});

test('R04-AC-01..03: P10 EPC Cards remove redundant "Nguồn lô:" prefix while retaining actual dynamic Batch code and preserving provenance & card controls', () => {
  const epcDetailSrc = readSrc(
    'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx'
  );

  // AC-01: Zero "Nguồn lô:" wording on P10 EPC Cards
  assert.ok(
    !epcDetailSrc.includes('Nguồn lô:'),
    'ReceivingEpcDetailScreen must no longer display redundant "Nguồn lô:" prefix'
  );

  // AC-02: Actual dynamic Batch Code remains visible below EPC code without hardcoding "Lô 001"
  assert.ok(
    epcDetailSrc.includes('data-p10-epc-batch-label="true"') &&
      epcDetailSrc.includes('{item.batchCode}') &&
      epcDetailSrc.includes('batchCode: e.sourceBatchCode') &&
      epcDetailSrc.includes('batchCode: c.sourceBatchCode') &&
      !epcDetailSrc.includes('Lô 001'),
    'P10 EPC Cards must display actual dynamic batchCode (from sourceBatchCode) without hardcoding'
  );

  // AC-03 & preservation: invalid reasons, card controls, prominent SKU info block, and no manual save checkbox
  assert.ok(
    epcDetailSrc.includes('Lý do: {obs.reason}') &&
      epcDetailSrc.includes('data-p10-sku-info-block="true"') &&
      epcDetailSrc.includes('EpcSelectionCheckbox') &&
      epcDetailSrc.includes('EpcSequenceBadge') &&
      epcDetailSrc.includes('EpcCopyButton') &&
      epcDetailSrc.includes('Tìm EPC') &&
      epcDetailSrc.includes('Hủy gán') &&
      epcDetailSrc.includes("label: 'Lưu & Tiếp tục'") &&
      !epcDetailSrc.includes('Chế độ xác nhận lưu thủ công'),
    'P10 EPC Detail must preserve validation reasons, all EPC card actions, SKU info block, and exclude removed manual save checkbox'
  );
});

test('R04-AC-04..12: RFID Receiving Editor cleanly separates "Thông tin phiếu nhập" and "Danh sách SKU RFID cần nhập" into two distinct bordered containers without nested scrolling', () => {
  const generalIdx = editorSrc.indexOf('data-p10-rfid-general-info-block="true"');
  const skuListIdx = editorSrc.indexOf('data-p10-rfid-sku-list-block={isRfid');
  assert.ok(
    generalIdx !== -1 && skuListIdx !== -1 && generalIdx < skuListIdx,
    'RFID editor must render Block 1 (Thông tin phiếu nhập) before Block 2 (Danh sách SKU RFID cần nhập)'
  );

  // Save indicator sits outside and immediately above Block 1
  const saveIndicatorIdx = editorSrc.indexOf('<CompactSaveIndicator', editorSrc.indexOf('if (isRfid ?') === -1 ? 1040 : 1040);
  assert.ok(
    saveIndicatorIdx !== -1 && saveIndicatorIdx < generalIdx,
    'CompactSaveIndicator must remain outside and immediately above Block 1'
  );

  // Block 1 unified card contents
  const block1Slice = editorSrc.slice(
    generalIdx,
    editorSrc.indexOf('</section>', generalIdx)
  );
  assert.ok(
    block1Slice.includes('rounded-[12px] border border-[#E5E7EB] bg-white') &&
      block1Slice.includes('Thông tin phiếu nhập') &&
      block1Slice.includes('Loại/Trạng thái') &&
      block1Slice.includes('Từ {workingReceipt.packingListCode}') &&
      block1Slice.includes('Ngày tạo') &&
      block1Slice.includes('SL SP (Đã nhận / Dự kiến)') &&
      block1Slice.includes('SL EPC phiên này') &&
      !block1Slice.includes('<section'),
    'Block 1 must be a unified white bordered container with heading Thông tin phiếu nhập and all General Info fields without nested cards'
  );

  // Block 2 separate bordered card contents & no fixed height / nested scrollbars
  const block2End = editorSrc.indexOf('Tùy chọn kiểm thử giao dịch', skuListIdx);
  const block2Slice = editorSrc.slice(skuListIdx, block2End);
  assert.ok(
    block2Slice.includes('rounded-[12px] border border-[#E5E7EB] bg-white') &&
      block2Slice.includes('Danh sách SKU RFID cần nhập') &&
      block2Slice.includes("label: 'Chưa quét'") &&
      block2Slice.includes("label: 'Hợp lệ'") &&
      block2Slice.includes("label: 'Không hợp lệ'") &&
      block2Slice.includes('<SkuListSearchFilterBar') &&
      block2Slice.includes('data-rfid-sku-card="true"') &&
      !block2Slice.includes('overflow-y-auto') &&
      !block2Slice.includes('overflow-y-scroll') &&
      !block2Slice.includes('max-h-['),
    'Block 2 must be a separate white bordered container with heading Danh sách SKU RFID cần nhập, all 3 tabs, search/filter, SKU cards, and ZERO nested scrollbars or fixed heights'
  );

  // Outer spacing between blocks (14px) and Adaptive FAB bottom clearance
  assert.ok(
    editorSrc.includes('p-[16px] pb-[132px] space-y-[14px]') &&
      editorSrc.includes('<GlobalFloatingActionMenu'),
    'Main editor container must maintain ~12-16px spacing between blocks, bottom clearance, and GlobalFloatingActionMenu'
  );
});

test('Completed Non-RFID receipt transparently exposes prior received, session quantity, post-session cumulative received, and excess breakdown (both snapshotted and legacy)', () => {
  const pl: PackingListDocument = {
    id: 'PL-TEST-EXC',
    documentType: 'PACKING_LIST',
    documentCode: 'PL-001',
    warehouseId: 'WH-01',
    supplierId: 'SUP-01',
    supplierCode: 'NCC-01',
    supplierName: 'NCC Test',
    status: PackingListStatus.RECEIVING,
    receivedDate: '2026-12-16',
    createdAt: '2026-04-28T09:00:00.000Z',
    updatedAt: '2026-12-16T11:20:00.000Z',
    expectedLines: [
      {
        lineId: 'PL-LINE-1',
        skuId: 'SKU-001',
        skuCode: 'SKU-001',
        productName: 'Laptop Dell Inspiron 15',
        goodsType: SupplierReceivingType.NON_RFID,
        expectedQuantity: 30,
        historicalReceivedQuantity: 10,
        unitCost: 15500000,
      },
    ],
  };

  const legacyReceipt: SupplierReceivingDocument = {
    id: 'PN-0006',
    documentType: 'PACKING_LIST_RECEIPT',
    documentCode: 'PN-0006',
    packingListId: pl.id,
    packingListCode: pl.documentCode,
    warehouseId: 'WH-01',
    supplierId: 'SUP-01',
    supplierCode: 'NCC-01',
    supplierName: 'NCC Test',
    receivingType: SupplierReceivingType.NON_RFID,
    status: SupplierReceivingStatus.COMPLETED,
    createdAt: '2026-12-16T11:15:00.000Z',
    updatedAt: '2026-12-16T11:20:00.000Z',
    completedAt: '2026-12-16T11:20:00.000Z',
    createdById: 'USR-1',
    createdByName: 'Tester',
    receiptLines: [
      {
        lineId: 'RL-1',
        packingListLineId: 'PL-LINE-1',
        skuId: 'SKU-001',
        skuCode: 'SKU-001',
        productName: 'Laptop Dell Inspiron 15',
        goodsType: SupplierReceivingType.NON_RFID,
        unitCost: 15500000,
        sessionQuantity: 30,
        pendingAcceptedEpcs: [],
        pendingInvalidObservations: [],
      },
    ],
    recordedScanEvidence: [],
    completionEvidence: {
      completionId: 'CMP-1',
      completionOperationId: 'OP-1',
      reviewedCompletionSignature: 'SIG-1',
      completedAt: '2026-12-16T11:20:00.000Z',
      completedById: 'USR-1',
      completedByName: 'Tester',
      totalReceivedUnits: 30,
      totalPositiveSkuLines: 1,
      totalReceiptValue: 465000000,
      packingListPreviousStatus: PackingListStatus.RECEIVING,
      packingListResultingStatus: PackingListStatus.RECEIVING,
      committedMappedEpcs: [],
      inventoryMutations: [],
      excessLinesSummary: [
        {
          packingListLineId: 'PL-LINE-1',
          skuId: 'SKU-001',
          skuCode: 'SKU-001',
          remainingBeforeReceipt: 20,
          receivedInThisReceipt: 30,
          excessDelta: 10,
        },
      ],
    },
  };

  const plSummary = computePackingListSummary(pl, [legacyReceipt]);
  const legacyViews = buildCommittedReceiptLineViews(legacyReceipt, plSummary, [
    legacyReceipt,
  ]);
  assert.equal(legacyViews.length, 1);
  assert.equal(legacyViews[0].expectedQuantity, 30);
  assert.equal(legacyViews[0].priorReceivedBeforeReceipt, 10);
  assert.equal(legacyViews[0].committedQuantity, 30);
  assert.equal(legacyViews[0].cumulativeAfterReceipt, 40);
  assert.equal(legacyViews[0].excessQuantity, 10);

  const snapshottedReceipt: SupplierReceivingDocument = {
    ...legacyReceipt,
    completionEvidence: {
      ...legacyReceipt.completionEvidence!,
      lineSnapshots: [
        {
          packingListLineId: 'PL-LINE-1',
          skuId: 'SKU-001',
          skuCode: 'SKU-001',
          expectedQuantity: 30,
          priorReceivedBeforeReceipt: 10,
          receivedInThisReceipt: 30,
          resultingCumulativeReceived: 40,
          remainingBeforeReceipt: 20,
          excessDelta: 10,
        },
      ],
    },
  };
  const snapViews = buildCommittedReceiptLineViews(snapshottedReceipt, plSummary);
  assert.equal(snapViews[0].priorReceivedBeforeReceipt, 10);
  assert.equal(snapViews[0].cumulativeAfterReceipt, 40);
  assert.equal(snapViews[0].excessQuantity, 10);

  const qtyScreenSrc = readSrc(
    'src/modules/packing-receiving/screens/ReceivingQuantityScreen.tsx'
  );
  assert.ok(
    editorSrc.includes('Nhận trước') &&
      editorSrc.includes('cl.priorReceivedBeforeReceipt') &&
      editorSrc.includes('cl.cumulativeAfterReceipt') &&
      editorSrc.includes('Nhận dư so với dự kiến') &&
      qtyScreenSrc.includes('Đã nhận trước phiên này') &&
      qtyScreenSrc.includes('Đã nhận sau phiên này'),
    'Both completed receipt detail and read-only quantity screens must transparently display prior received, post-session total, and excess math'
  );
});

console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
