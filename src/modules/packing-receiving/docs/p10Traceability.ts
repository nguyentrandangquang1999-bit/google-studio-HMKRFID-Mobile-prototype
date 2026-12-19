/**
 * Phase 06 & Phase 07 R2.0 — P10 Source Traceability, Authoritative 57-Node V2 Coverage Matrix,
 * V1 Legacy Reconciliation, Prototype Decision Register, & FRS Resolution Notes (FINAL-F04).
 *
 * Authoritative V2 Figma Canvas:
 * - File: `RFID Figma cho Khang` (`m9VMYDPKzomJGauf7cBuSq`)
 * - Section: `1710:3429` — `Packing List & Nhập hàng V2 (29/04)` (exact 57 authoritative frames)
 * - Legacy Reference Only: `1626:2` — `Packing List & Nhập hàng` (15 V1 frames, NOT rendered)
 */

export interface P10FigmaNodeTraceability {
  nodeId: string;
  cluster:
    | 'FOUNDATION'
    | 'ENTRY_AND_LISTS'
    | 'PACKING_LIST_DETAIL'
    | 'RFID_EDITOR'
    | 'RFID_SCANNER_AND_EPC_DETAIL'
    | 'RFID_COMPLETION_AND_HISTORY'
    | 'NON_RFID_EDITOR'
    | 'NON_RFID_QUANTITY'
    | 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY';
  title: string;
  implementedBy: string;
}

export const P10_FIGMA_SOURCE_META = {
  figmaFileKey: 'm9VMYDPKzomJGauf7cBuSq',
  figmaFileName: 'RFID Figma cho Khang',
  authoritativeV2SectionNodeId: '1710:3429',
  authoritativeV2SectionName: 'Packing List & Nhập hàng V2 (29/04)',
  v2FrameCount: 57,
  legacyV1SectionNodeId: '1626:2',
  legacyV1FrameCount: 15,
  notice1626_14:
    'Loại bỏ button Tìm EPC khỏi màn hình Quét RFID (1710:907); chỉ giữ button Tìm EPC trên thẻ EPC ở màn hình Chi tiết EPC (1710:1029/1198/1270/2223).',
  targetVersion: '2.0.1',
} as const;

/**
 * Complete 57-frame coverage matrix for V2 section `1710:3429` (R21-F06 exact semantic reconciliation).
 * Preserves the exact 57 authoritative node IDs with verified cluster/title/screen mappings.
 */
export const P10_V2_SOURCE_COVERAGE_MATRIX: readonly P10FigmaNodeTraceability[] = [
  // Foundation (3)
  { nodeId: '1710:3', cluster: 'FOUNDATION', title: 'Home (Chưa chọn kho)', implementedBy: 'HomeScreen' },
  { nodeId: '1710:129', cluster: 'FOUNDATION', title: 'Home (Đã chọn kho — menu Nhập hàng)', implementedBy: 'HomeScreen' },
  { nodeId: '1710:262', cluster: 'FOUNDATION', title: 'Submenu Nhập hàng (Phiếu đóng gói / Nhập hàng)', implementedBy: 'SubmenuScreen (FOUNDATION-PACKING-RECEIVING)' },

  // Entry, Lists & Create (7)
  { nodeId: '1710:304', cluster: 'ENTRY_AND_LISTS', title: 'Danh sách Nhập hàng (M1-F4 — Trạng thái danh sách mặc định / rỗng)', implementedBy: 'SupplierReceivingListScreen' },
  { nodeId: '1710:400', cluster: 'ENTRY_AND_LISTS', title: 'Danh sách Packing List (M1-F1 — Có dữ liệu Chờ Nhập / Đang Nhập)', implementedBy: 'PackingListScreen' },
  { nodeId: '1710:480', cluster: 'ENTRY_AND_LISTS', title: 'Chọn PL Tạo phiếu (Chọn Packing List khả dụng)', implementedBy: 'PackingListSelectionScreen' },
  { nodeId: '1710:536', cluster: 'ENTRY_AND_LISTS', title: 'Phương thức tạo phiếu nhập (Chọn Hàng RFID / Hàng Thường)', implementedBy: 'ReceivingTypeDialog' },
  { nodeId: '1710:559', cluster: 'ENTRY_AND_LISTS', title: 'Phương thức tạo phiếu nhập (Trạng thái disable loại hàng không có trên PL)', implementedBy: 'ReceivingTypeDialog' },
  { nodeId: '1710:2318', cluster: 'ENTRY_AND_LISTS', title: 'Phương thức tạo phiếu nhập mở từ Chi tiết Packing List', implementedBy: 'ReceivingTypeDialog' },
  { nodeId: '1710:1824', cluster: 'ENTRY_AND_LISTS', title: 'Danh sách Packing List cập nhật trạng thái sau khi Hoàn thành Phiếu Nhập', implementedBy: 'PackingListScreen' },

  // Packing List Detail (4)
  { nodeId: '1710:1904', cluster: 'PACKING_LIST_DETAIL', title: 'Chi tiết Packing List (M1-F2 — Danh sách SKU RFID / Thường)', implementedBy: 'PackingListDetailScreen' },
  { nodeId: '1710:2929', cluster: 'PACKING_LIST_DETAIL', title: 'Chi tiết Packing List sau khi hoàn thành nhập hàng (cập nhật tiến độ)', implementedBy: 'PackingListDetailScreen' },
  { nodeId: '1710:2855', cluster: 'PACKING_LIST_DETAIL', title: 'Chi tiết Packing List có hiển thị nhập dư (+N)', implementedBy: 'PackingListDetailScreen' },
  { nodeId: '1829:1480', cluster: 'PACKING_LIST_DETAIL', title: 'Chi tiết Packing List — Thao tác mở tạo Phiếu Nhập từ PL Detail', implementedBy: 'PackingListDetailScreen' },

  // RFID Editor & Draft Resume (7)
  { nodeId: '1829:2', cluster: 'RFID_EDITOR', title: 'Tạo Phiếu Nhập RFID — Tab Chưa quét (ban đầu)', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:159', cluster: 'RFID_EDITOR', title: 'Tạo Phiếu Nhập RFID — Tab Hợp lệ (Empty)', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:325', cluster: 'RFID_EDITOR', title: 'Tạo Phiếu Nhập RFID — Tab Không hợp lệ (Empty)', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:1583', cluster: 'RFID_EDITOR', title: 'Phiếu Nhập RFID — Xem & đối chiếu SKU sau khi quét EPC', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:1670', cluster: 'RFID_EDITOR', title: 'Phiếu Nhập RFID — Đủ điều kiện Hoàn thành / hiển thị lệch dư (+N)', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1710:2653', cluster: 'RFID_EDITOR', title: 'Mở lại Phiếu Nhập Nháp (Draft Resume — tiếp tục quét / chỉnh sửa)', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1710:2772', cluster: 'RFID_EDITOR', title: 'Chỉnh sửa / Hủy gán EPC trong Phiếu Nhập Nháp đã mở lại', implementedBy: 'ReceivingEpcDetailScreen' },

  // RFID Scanner & EPC Detail (8)
  { nodeId: '1710:907', cluster: 'RFID_SCANNER_AND_EPC_DETAIL', title: 'Quét EPC (Nhập hàng) — Quét RFID thô (không có Tìm EPC theo Notice 1626:14)', implementedBy: 'ReceivingRfidScannerScreen' },
  { nodeId: '1710:1029', cluster: 'RFID_SCANNER_AND_EPC_DETAIL', title: 'Chi tiết EPC — Tab Hợp lệ (Chế độ xem + nút Tìm EPC)', implementedBy: 'ReceivingEpcDetailScreen' },
  { nodeId: '1710:1152', cluster: 'RFID_SCANNER_AND_EPC_DETAIL', title: 'Chi tiết EPC — Tìm kiếm mã EPC trong danh sách đã quét', implementedBy: 'ReceivingEpcDetailScreen' },
  { nodeId: '1710:1198', cluster: 'RFID_SCANNER_AND_EPC_DETAIL', title: 'Chi tiết EPC — Tab Không hợp lệ (hiển thị lý do lỗi & nút xóa)', implementedBy: 'ReceivingEpcDetailScreen' },
  { nodeId: '1710:1270', cluster: 'RFID_SCANNER_AND_EPC_DETAIL', title: 'Chi tiết EPC — Chế độ Chỉnh sửa (Hủy gán / Lưu kết quả / Hủy)', implementedBy: 'ReceivingEpcDetailScreen' },
  { nodeId: '1710:1425', cluster: 'RFID_SCANNER_AND_EPC_DETAIL', title: 'Modal Xác nhận xóa EPC không hợp lệ khỏi danh sách', implementedBy: 'ConfirmDeleteInvalidEpcDialog' },
  { nodeId: '1710:1670', cluster: 'RFID_SCANNER_AND_EPC_DETAIL', title: 'Quét bổ sung RFID từ màn Chi tiết EPC (cộng dồn không xóa cũ)', implementedBy: 'ReceivingRfidScannerScreen' },
  { nodeId: '1710:2223', cluster: 'RFID_SCANNER_AND_EPC_DETAIL', title: 'Chi tiết EPC đã hoàn thành (Read-only + nút Tìm EPC)', implementedBy: 'ReceivingEpcDetailScreen' },

  // RFID Completion & History (6)
  { nodeId: '1710:1805', cluster: 'RFID_COMPLETION_AND_HISTORY', title: 'Modal Xác nhận Hoàn thành Phiếu Nhập RFID', implementedBy: 'CompleteReceiptConfirmDialog' },
  { nodeId: '1710:1818', cluster: 'RFID_COMPLETION_AND_HISTORY', title: 'Toast Đã tạo phiếu nhập hàng thành công (RFID)', implementedBy: 'ReceivingToastBanner' },
  { nodeId: '1829:1757', cluster: 'RFID_COMPLETION_AND_HISTORY', title: 'Toast & điều hướng cập nhật sau khi hoàn thành Phiếu Nhập từ PL Detail', implementedBy: 'ReceivingToastBanner' },
  { nodeId: '1710:2043', cluster: 'RFID_COMPLETION_AND_HISTORY', title: 'Danh sách Nhập hàng sau khi hoàn thành Phiếu Nhập RFID', implementedBy: 'SupplierReceivingListScreen' },
  { nodeId: '1710:2161', cluster: 'RFID_COMPLETION_AND_HISTORY', title: 'Chi tiết Phiếu Nhập RFID Đã hoàn thành (Read-only)', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1710:3006', cluster: 'RFID_COMPLETION_AND_HISTORY', title: 'Chi tiết Phiếu Nhập RFID Đã hoàn thành (Read-only — mở từ Danh sách Nhập hàng)', implementedBy: 'SupplierReceivingEditorScreen' },

  // Non-RFID Editor (9)
  { nodeId: '1829:407', cluster: 'NON_RFID_EDITOR', title: 'Tạo Phiếu Nhập Thường (Non-RFID) — Danh sách SKU chưa nhập ban đầu', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:553', cluster: 'NON_RFID_EDITOR', title: 'Phiếu Nhập Thường (Non-RFID) — Nhập số lượng một phần (Lệch thiếu)', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:614', cluster: 'NON_RFID_EDITOR', title: 'Phiếu Nhập Thường (Non-RFID) — Nhập số lượng khớp SL dự kiến', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:811', cluster: 'NON_RFID_EDITOR', title: 'Phiếu Nhập Thường (Non-RFID) — Nhập vượt SL còn lại (Lệch dư +N)', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:912', cluster: 'NON_RFID_EDITOR', title: 'Phiếu Nhập Thường (Non-RFID) — Chỉnh sửa thay thế số lượng SKU', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:975', cluster: 'NON_RFID_EDITOR', title: 'Phiếu Nhập Thường (Non-RFID) — Đủ điều kiện Lưu tạm / Hoàn thành', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:1167', cluster: 'NON_RFID_EDITOR', title: 'Tạo Phiếu Nhập Thường (Non-RFID) — 3-tab Chưa nhập / Khớp / Lệch', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:1301', cluster: 'NON_RFID_EDITOR', title: 'Phiếu Nhập Thường (Non-RFID) — Tab Khớp', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1829:1408', cluster: 'NON_RFID_EDITOR', title: 'Phiếu Nhập Thường (Non-RFID) — Tab Lệch', implementedBy: 'SupplierReceivingEditorScreen' },

  // Non-RFID Quantity (4)
  { nodeId: '1710:2491', cluster: 'NON_RFID_QUANTITY', title: 'Nhập số lượng sản phẩm Thường (Non-RFID — Màn nhập số lượng ban đầu)', implementedBy: 'ReceivingQuantityScreen' },
  { nodeId: '1710:2541', cluster: 'NON_RFID_QUANTITY', title: 'Nhập số lượng sản phẩm Thường (Non-RFID — Đang nhập giá trị)', implementedBy: 'ReceivingQuantityScreen' },
  { nodeId: '1710:2789', cluster: 'NON_RFID_QUANTITY', title: 'Nhập số lượng sản phẩm Thường vượt SL còn lại (Cảnh báo lệch dư +N)', implementedBy: 'ReceivingQuantityScreen' },
  { nodeId: '1710:3124', cluster: 'NON_RFID_QUANTITY', title: 'Xem / chỉnh sửa số lượng Non-RFID từ phiếu Nháp', implementedBy: 'ReceivingQuantityScreen' },

  // Non-RFID Draft, Completion & History (9)
  { nodeId: '1829:1237', cluster: 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY', title: 'Modal Xác nhận Hoàn thành Phiếu Nhập (Chế độ Nháp / Có lệch)', implementedBy: 'CompleteReceiptConfirmDialog' },
  { nodeId: '1710:2813', cluster: 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY', title: 'Modal Xác nhận Hoàn thành Phiếu Nhập Thường (Non-RFID)', implementedBy: 'CompleteReceiptConfirmDialog' },
  { nodeId: '1710:2825', cluster: 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY', title: 'Toast Đã tạo phiếu nhập hàng thành công (Non-RFID)', implementedBy: 'ReceivingToastBanner' },
  { nodeId: '1710:2843', cluster: 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY', title: 'Toast / Xác nhận hoàn thành Phiếu Nhập từ luồng Nháp (Draft Resume)', implementedBy: 'ReceivingToastBanner' },
  { nodeId: '1710:3060', cluster: 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY', title: 'Chi tiết Phiếu Nhập Thường (Non-RFID) Đã hoàn thành (Read-only)', implementedBy: 'SupplierReceivingEditorScreen' },
  { nodeId: '1710:3172', cluster: 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY', title: 'Modal Xác nhận Lưu Tạm (Nháp) Phiếu Nhập', implementedBy: 'SaveDraftConfirmDialog' },
  { nodeId: '1710:3184', cluster: 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY', title: 'Danh sách Nhập hàng sau khi Lưu Tạm (hiển thị bản Nháp)', implementedBy: 'SupplierReceivingListScreen' },
  { nodeId: '1710:3300', cluster: 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY', title: 'Modal Xác nhận Lưu Tạm cập nhật bản Nháp', implementedBy: 'SaveDraftConfirmDialog' },
  { nodeId: '1710:3313', cluster: 'NON_RFID_DRAFT_COMPLETION_AND_HISTORY', title: 'Danh sách Nhập hàng đã lọc theo Packing List từ nút Xem DS Nhập', implementedBy: 'SupplierReceivingListScreen' },
] as const;

/**
 * Non-Figma FRS-derived UI states explicitly labeled `FRS_DERIVED_UI` (R21-F06).
 * Kept strictly distinct from the 57 Figma V2 frames above.
 */
export const P10_FRS_DERIVED_UI_STATES: ReadonlyArray<{
  sourceTag: 'FRS_DERIVED_UI';
  frsRef: string;
  title: string;
  implementedBy: string;
}> = [
  {
    sourceTag: 'FRS_DERIVED_UI',
    frsRef: 'WEB-M1-F7 / WEB-M1-F9 / R21-F01',
    title: 'Badge & validation nguồn phân bổ hàng hoàn (RETURN_RETAGGING — KTT)',
    implementedBy: 'PackingListDetailScreen / SupplierReceivingEditorScreen / returnAllocationLedger',
  },
  {
    sourceTag: 'FRS_DERIVED_UI',
    frsRef: 'CONFLICT-05 / APP-M1-F4',
    title: 'Tab Cần xử lý (Mất) & thông báo post-Auto-Fix khi Ghi nhận RFID',
    implementedBy: 'ReceivingRfidScannerScreen / ReceivingEpcDetailScreen / supplierReceivingDraftService',
  },
  {
    sourceTag: 'FRS_DERIVED_UI',
    frsRef: 'R21-F04',
    title: 'Cảnh báo EPC phát sinh không hợp lệ khi tái kiểm tra trực tiếp tại thời điểm Ghi nhận',
    implementedBy: 'ReceivingRfidScannerScreen / supplierReceivingDraftService',
  },
  {
    sourceTag: 'FRS_DERIVED_UI',
    frsRef: 'WEB-M7-F1 / R21-F05',
    title: 'Cảnh báo phân quyền vai trò / phạm vi kho (ActorPermissionContext)',
    implementedBy: 'ActorPermissionContext / supplierReceivingCompletionService',
  },
];

/**
 * Legacy V1 frames (`1626:2`) explicitly superseded by V2 (`1710:3429`) and NEVER rendered.
 */
export const P10_V1_LEGACY_SOURCE_REGISTRY: ReadonlyArray<{
  v1NodeId: string;
  supersededByV2: string;
  reconciliationNote: string;
}> = [
  { v1NodeId: '1626:3', supersededByV2: '1710:262', reconciliationNote: 'V1 Submenu replaced by V2 Foundation Submenu.' },
  { v1NodeId: '1626:4', supersededByV2: '1710:400', reconciliationNote: 'V1 Packing List replaced by V2 Packing List with operational counters & filters.' },
  { v1NodeId: '1626:5', supersededByV2: '1710:1904', reconciliationNote: 'V1 PL Detail replaced by V2 PL Detail with Xem DS Nhập action.' },
  { v1NodeId: '1626:6', supersededByV2: '1710:304', reconciliationNote: 'V1 Receiving List replaced by V2 Receiving List.' },
  { v1NodeId: '1626:7', supersededByV2: '1710:536', reconciliationNote: 'V1 Type Modal replaced by V2 ReceivingTypeDialog (1710:536 / 1710:559 / 1710:2318).' },
  { v1NodeId: '1626:8', supersededByV2: '1829:2', reconciliationNote: 'V1 Single-page RFID Receipt replaced by V2 3-tab RFID Editor.' },
  { v1NodeId: '1626:9', supersededByV2: '1710:907', reconciliationNote: 'V1 Scanner had Tìm EPC; removed in V2 per Notice 1626:14.' },
  { v1NodeId: '1626:10', supersededByV2: '1710:1029', reconciliationNote: 'V1 EPC list replaced by V2 EPC Detail with Tìm EPC & Edit mode.' },
  { v1NodeId: '1626:11', supersededByV2: '1710:1198', reconciliationNote: 'V1 Invalid list replaced by V2 Invalid tab + ConfirmDeleteInvalidEpcDialog.' },
  { v1NodeId: '1626:12', supersededByV2: '1710:1270', reconciliationNote: 'V1 Edit view replaced by V2 Hủy gán + Lưu kết quả/Hủy.' },
  { v1NodeId: '1626:13', supersededByV2: '1710:1805', reconciliationNote: 'V1 Confirmation modal replaced by V2 CompleteReceiptConfirmDialog.' },
  { v1NodeId: '1626:14', supersededByV2: '1710:907 / 1710:1029', reconciliationNote: 'Design change notice: remove Tìm EPC from raw scanner, keep on EPC Detail.' },
  { v1NodeId: '1626:32', supersededByV2: '1829:1167', reconciliationNote: 'V1 Non-RFID Receipt replaced by V2 3-tab Non-RFID Editor (1829:1167).' },
  { v1NodeId: '1626:33', supersededByV2: '1710:2491', reconciliationNote: 'V1 Quantity popup replaced by V2 dedicated ReceivingQuantityScreen.' },
  { v1NodeId: '1626:34', supersededByV2: '1710:3060', reconciliationNote: 'V1 Completed view replaced by V2 Read-only Completed Editor (1710:3006 RFID / 1710:3060 Non-RFID).' },
];

/**
 * 45 Explicit Prototype Decisions (PD-P10-01 .. PD-P10-45) refined under Phase 07 R2.0 FRS authority.
 */
export const P10_PROTOTYPE_DECISIONS: ReadonlyArray<{
  id: string;
  summary: string;
}> = [
  { id: 'PD-P10-01', summary: 'Use V2 section 1710:3429 (exact 57 frames) as sole UI source; exclude V1 1626:2.' },
  { id: 'PD-P10-02', summary: 'Apply Notice 1626:14: omit Tìm EPC on raw RFID scanner (1710:907), render Tìm EPC on EPC Detail cards.' },
  { id: 'PD-P10-03', summary: 'Store Packing Lists in SharedDomainDataset.packingLists with documentType PACKING_LIST.' },
  { id: 'PD-P10-04', summary: 'Store Supplier Receiving Documents in SharedDomainDataset.receivingDocuments with documentType PACKING_LIST_RECEIPT.' },
  { id: 'PD-P10-05', summary: 'Strictly isolate P10 routes (/packing-lists/*, /receiving-documents/*) from P2 (/transfers/inbound/*).' },
  { id: 'PD-P10-06', summary: 'Support Hybrid Packing Lists containing both RFID and NON_RFID lines while hiding DRAFT/CLOSED/CANCELLED PLs on Mobile.' },
  { id: 'PD-P10-07', summary: 'Enforce single-category Supplier Receiving Documents (RFID or NON_RFID only) validated 1:1 against live PL lines (FINAL-F02).' },
  { id: 'PD-P10-08', summary: 'Disable unavailable goods-type option in SelectReceivingTypeModal when PL lacks that category.' },
  { id: 'PD-P10-09', summary: 'Support dual entry points: Entry 1 from PL Detail and Entry 2 from Receiving List -> Select PL.' },
  { id: 'PD-P10-10', summary: 'Support PL-scoped Receiving List filtering when tapping SL Phiếu Nhập on PL Detail while clearing scope on global submenu entry (FINAL-F06).' },
  { id: 'PD-P10-11', summary: 'Never auto-complete Packing List status on Mobile; transition WAITING_RECEIPT -> RECEIVING only.' },
  { id: 'PD-P10-12', summary: 'Count only COMPLETED receipts toward PL receivedQuantity and SL Phiếu Nhập.' },
  { id: 'PD-P10-13', summary: 'Exclude DRAFT receipts from PL totals, EPC Master, and Inventory buckets.' },
  { id: 'PD-P10-14', summary: 'Clamp remainingQuantity at 0 and expose excessQuantity as explicit +N.' },
  { id: 'PD-P10-15', summary: 'Never substitute createdAt when receivedDate is null during PL received-date filtering.' },
  { id: 'PD-P10-16', summary: 'Enforce exclusive 3-tab RFID SKU classification: INVALID > VALID > UNSCANNED.' },
  { id: 'PD-P10-17', summary: 'Enforce exclusive 3-tab Non-RFID SKU classification: UNENTERED, MATCHED, MISMATCHED.' },
  { id: 'PD-P10-18', summary: 'Display neutral supplier-batch provenance on raw scanner rows before Ghi nhận.' },
  { id: 'PD-P10-19', summary: 'Require supplier tag membership in RECONCILING or COMPLETED batch of activeWarehouseId with RECEIPT_CONFIRMED state (CONFLICT-03) and live tagId/revision match (FINAL-F03).' },
  { id: 'PD-P10-20', summary: 'Reject unknown, unreceived (CREATED), CANCELLED_BY_BATCH, and CANCELLED_OPERATIONAL tags.' },
  { id: 'PD-P10-21', summary: 'Reject tags already mapped in Product EPC Master (ACTIVE, SOLD, DISPOSED/CANCELLED_OPERATIONAL, IN_TRANSIT) and durably Auto-Fix LOST EPCs at Ghi nhận with FRS explanation (CONFLICT-05).' },
  { id: 'PD-P10-22', summary: 'Reject intra-PN cross-SKU duplicate tag assignment with exact FRS duplicate message.' },
  { id: 'PD-P10-23', summary: 'Coalesce repeated hardware reads within the same RFID burst or already accepted on target SKU.' },
  { id: 'PD-P10-24', summary: 'Mark removed invalid observations as resolved=true with timestamp for auditability, and support per-row removal in scanner before Ghi nhận.' },
  { id: 'PD-P10-25', summary: 'Implement strict Edit snapshot rollback on EPC Detail (Hủy restores pre-edit accepted EPCs; Lưu kết quả commits to working PN) and preserve UI state across Radar round-trip (FINAL-F05).' },
  { id: 'PD-P10-26', summary: 'Allow supplementary RFID scanning from EPC Detail that appends without clearing existing tags.' },
  { id: 'PD-P10-27', summary: 'Allow NEW_GOODS RFID and Non-RFID over-receipt (+N with DiscrepancyEvent & NotificationIntent) while blocking over-allocation on RETURN_RETAGGING PLs (CONFLICT-04).' },
  { id: 'PD-P10-28', summary: 'Allow Non-RFID excess receipt (+N) with explicit excess summary in ConfirmCompleteReceiptModal and weightedAverageCost update.' },
  { id: 'PD-P10-29', summary: 'Enforce strict positive integer validation (1..999999) on Non-RFID quantity entry.' },
  { id: 'PD-P10-30', summary: 'Apply replace semantics (never additive) when editing Non-RFID quantity.' },
  { id: 'PD-P10-31', summary: 'Format VND unit/total values truthfully and display "-" when unitCost is null.' },
  { id: 'PD-P10-32', summary: 'Create Product EPC records with warehouse.defaultReceivingLocationId (APP-M1-F4-AC-01 / CONFLICT-06), sourceBatchId, sourceBatchTagId, firstReceivingDocumentId, mappedSkuId, mappedAt.' },
  { id: 'PD-P10-33', summary: 'Credit ACTIVE_RFID at defaultReceivingLocationId and ACTIVE_NON_RFID at locationId=null (deducting TEMP_CENTRAL on RETURN_RETAGGING).' },
  { id: 'PD-P10-34', summary: 'Never auto-assign storage rack/bin locations during P10 receiving beyond warehouse.defaultReceivingLocationId; storage bin putaway belongs to P3.' },
  { id: 'PD-P10-35', summary: 'Generate sequential PN-XXXX document codes deterministically across persisted receipts.' },
  { id: 'PD-P10-36', summary: 'Require mandatory reviewedCompletionSignature (including live batch reconciliationRevision and sourceBatchTagId) before completing any PN (FINAL-F03).' },
  { id: 'PD-P10-37', summary: 'Detect stale signature drift when concurrent receipts or batch reopens mutate live state.' },
  { id: 'PD-P10-38', summary: 'Support idempotent completion retries by completionOperationId without double crediting.' },
  { id: 'PD-P10-39', summary: 'Execute completion, draft save, and Auto-Fix inside commitDomainUpdateWithResult({ requireDurablePersistence: true }) for 100% rollback on storage error (FINAL-F01).' },
  { id: 'PD-P10-40', summary: 'Revalidate reopened drafts non-destructively against live PL lines and live supplier batch tags without silently deleting candidates.' },
  { id: 'PD-P10-41', summary: 'Enforce read-only immutability on COMPLETED receipts across UI and services and navigate to updated PL Detail on completion (FINAL-F06).' },
  { id: 'PD-P10-42', summary: 'Allow contextual P4 Radar launch for unbound supplier tags without fabricating Product EPCs while preserving EPC Detail state (FINAL-F05).' },
  { id: 'PD-P10-43', summary: 'Verify sourceBatchId + sourceBatchTagId in P8/P9 batch integrity check so P9 reopen preserves P10-mapped EPCs.' },
  { id: 'PD-P10-44', summary: 'Guard active unrecorded RFID scan sessions and dirty working receipts/sub-screens via receivingNavigationGuard (FINAL-F05).' },
  { id: 'PD-P10-45', summary: 'Seed deterministic PL-001..PL-005 (including WH-KTT RETURN_RETAGGING) and ready supplier batches once without repeating historical credits.' },
];

/**
 * 34 Production Rules & FRS Alignment Notes (UPR-P10-01 .. UPR-P10-34).
 */
export const P10_UNRESOLVED_PRODUCTION_RULES: readonly string[] = [
  'UPR-P10-01: Web-side Packing List creation, editing, closing (CLOSED), and cancellation (CANCELLED) UI remain Web-only outside Mobile scope.',
  'UPR-P10-02: Web-side manual Packing List closure policy after partial/full/excess mobile receipts.',
  'UPR-P10-03: ERP / accounting purchase order variance approval workflow for NEW_GOODS over-receipt (+N).',
  'UPR-P10-04: Supplier invoice reconciliation when unitCost is absent on upstream Packing List.',
  'UPR-P10-05: Multi-currency landed cost conversion rules on imported Packing Lists.',
  'UPR-P10-06: Server-side distributed lock TTL when multiple mobile operators scan against the same PL.',
  'UPR-P10-07: Hardware Zebra/Chainway UHF SDK power level profile for supplier carton receiving.',
  'UPR-P10-08: Physical label reprint workflow on Web when a supplier tag fails P8 reconciliation.',
  'UPR-P10-09: Web-side approval workflow for post-completion PN reversal or credit note.',
  'UPR-P10-10: Role-based permission enforcement aligned via ActorPermissionContext (AppCapability.RECEIVE_PACKING_LIST).',
  'UPR-P10-11: Maximum EPC batch size pagination threshold on backend REST/GraphQL endpoints.',
  'UPR-P10-12: Offline queue conflict resolution when two offline devices map the same unbound EPC tag.',
  'UPR-P10-13: Automated putaway task generation from warehouse.defaultReceivingLocationId into P3 leaf bins.',
  'UPR-P10-14: Lot / expiry date capture for Non-RFID consumables if introduced in future phases.',
  'UPR-P10-15: Damaged-on-arrival supplier claim workflow prior to PN completion.',
  'UPR-P10-16: Supplier performance KPI calculation from remaining/excess PL deltas.',
  'UPR-P10-17: Barcode/EAN-13 scan shortcut on Non-RFID SKU selection.',
  'UPR-P10-18: Configurable over-receipt tolerance threshold per supplier contract.',
  'UPR-P10-19: Audit log retention period for resolved invalid scan observations.',
  'UPR-P10-20: Soft-delete / cancel draft PN policy on Mobile vs Web.',
  'UPR-P10-21: Cross-warehouse Packing List reassignment policy on Web.',
  'UPR-P10-22: Automatic email/EDI ASN acknowledgment to supplier upon first PN completion (modeled as SIMULATED_NOTIFICATION intent).',
  'UPR-P10-23: Serialized Non-RFID warranty card capture (out of RFID scope).',
  'UPR-P10-24: Financial period cutoff date enforcement on PN completion timestamp.',
  'UPR-P10-25: Batch-to-PL supplier mismatch warning policy when NCC tag supplier differs from PL merchandise supplier.',
  'UPR-P10-26: Supervisor PIN override policy on mobile scanner exceptions.',
  'UPR-P10-27: Real-time WebSocket push when Web updates PL expected lines while Mobile holds a draft.',
  'UPR-P10-28: Warehouse dock door / receiving bay assignment metadata (resolved via warehouse.defaultReceivingLocationId).',
  'UPR-P10-29: Bulk CSV export of completed PN mapped EPC evidence on Web.',
  'UPR-P10-30: Archived Packing List visibility cutoff window on Mobile list queries (CLOSED/CANCELLED hidden on Mobile).',
  'UPR-P10-31: Multi-UOM (carton vs piece) conversion rules on upstream Web Packing Lists.',
  'UPR-P10-32: Quality inspection hold state between P10 receipt and P1 outbound eligibility.',
  'UPR-P10-33: Automated P5 stocktake exclusion rule for active receiving bay areas.',
  'UPR-P10-34: Backend idempotency key expiration window for completionOperationId.',
];

export const P10_CROSS_MODULE_INTEGRATION_MATRIX: ReadonlyArray<{
  integrationId: string;
  modules: string;
  contractSummary: string;
}> = [
  {
    integrationId: 'INT-P8-P10',
    modules: 'P8 (Đối soát/Hoàn thành lô EPC) -> P10 (Nhập hàng RFID)',
    contractSummary:
      'Only RECEIPT_CONFIRMED unbound tags from RECONCILING or COMPLETED batches in activeWarehouseId with verified live tagId & reconciliationRevision are eligible for P10 SKU mapping.',
  },
  {
    integrationId: 'INT-P10-P9',
    modules: 'P10 (Nhập hàng RFID) <-> P9 (Mở lại lô Hoàn thành)',
    contractSummary:
      'P10 sets sourceBatchId + sourceBatchTagId on mapped Product EPCs; P9 reopen recognizes legitimate P10 linkage without false conflict or deletion.',
  },
  {
    integrationId: 'INT-P10-P4',
    modules: 'P10 (Chi tiết EPC) -> P4 (Radar Tìm kiếm EPC)',
    contractSummary:
      'Contextual Radar resolves both mapped Product EPCs and unbound supplier batch tags without creating/mutating EPC records while preserving EPC Detail tab/search/snapshot state.',
  },
  {
    integrationId: 'INT-P10-P3',
    modules: 'P10 (Khu nhận hàng mặc định) -> P3 (Chuyển vị trí)',
    contractSummary:
      'P10 creates ACTIVE Product EPCs at warehouse.defaultReceivingLocationId (ACTIVE_RFID); P3 moves them into leaf bins and shifts inventory cleanly.',
  },
  {
    integrationId: 'INT-P10-P1-P2',
    modules: 'P10 -> P1 (Chuyển hàng đi) -> P2 (Nhận hàng chuyển kho)',
    contractSummary:
      'P10-mapped ACTIVE Product EPCs and credited ACTIVE_RFID / ACTIVE_NON_RFID stock are immediately eligible for P1 outbound and P2 inbound workflows.',
  },
  {
    integrationId: 'INT-P10-P5-P7',
    modules: 'P10 -> P5 (Kiểm kê RFID) & P7 (Xuất hủy EPC)',
    contractSummary:
      'P10-mapped EPCs appear in P5 bin snapshots at their assigned location and can be operationally cancelled in P7 (after which P10 & P8 permanently reject reuse).',
  },
];
