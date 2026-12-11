/**
 * Phase 05B — P8: M4-F5 Đối soát lô EPC & M4-F6 Hoàn thành lô EPC (Mobile)
 * Complete 26-Frame Figma Source Registry, 35 Prototype Decisions (accurately classified),
 * 22 Known Unresolved Production Rules, Business Rule Register & Source Coverage Matrix
 * (Sections III, IV, XLIV, XLV, XLIX).
 */

export const P8_FIGMA_SOURCE_META = {
  figmaFileName: 'RFID Figma cho Khang',
  fileKey: 'm9VMYDPKzomJGauf7cBuSq',
  pageName: '[v2] [P8] M4-F5 Đối soát lô (Mobile) && M4-F6 Hoàn thành Lô EPC (Mobile)',
  pageNodeId: '429:6',
  sectionNodeId: '429:3044',
  sectionTitle: '[REMASTERED] M4-F5 Đối soát lô (Mobile) && M4-F6 Hoàn thành Lô EPC (Mobile)',
  sourceAuthority: 'P8 REMASTERED',
  hasUpdate2904Override: false,
  frameCount: 26,
  targetVersion: '1.7.1',
} as const;

export interface P8SourceNodeEntry {
  sourceId: string;
  nodeId: string;
  frameName: string;
  mappedRoute: string;
  mappedComponent: string;
  disposition:
    | 'REUSED_FOUNDATION'
    | 'IMPLEMENTED'
    | 'SUPERSEDED_BY_P9_COMPLETED_DETAIL';
  notes: string;
}

export const P8_SOURCE_NODE_REGISTRY: readonly P8SourceNodeEntry[] = [
  {
    sourceId: 'P8-S01',
    nodeId: '1251:2',
    frameName: 'Menu - Quản lý lô EPC',
    mappedRoute: '/',
    mappedComponent: 'HomeScreen',
    disposition: 'REUSED_FOUNDATION',
    notes: 'Reuses preserved Foundation Main Menu item MENU_EPC_BATCH -> /epc-batches.',
  },
  {
    sourceId: 'P8-S02',
    nodeId: '1251:29',
    frameName: 'TH rỗng data',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchListScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Empty batch list state ("Danh sách lô EPC rỗng — Hãy tạo lô EPC trên Web bạn nhé !"), no Create FAB.',
  },
  {
    sourceId: 'P8-S03',
    nodeId: '1251:66',
    frameName: 'TH có data',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchListScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Warehouse-scoped batch list with SENT_TO_SUPPLIER cards, search, and Ngày nhận / Trạng thái filter chips.',
  },
  {
    sourceId: 'P8-S04',
    nodeId: '1251:114',
    frameName: 'Popup loading khi nhấn EPC-001',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchLoadingDialog',
    disposition: 'IMPLEMENTED',
    notes: 'Centered transition loading modal ("Đang chuyển trạng thái lô... — Đã gửi NCC -> Đang đối soát").',
  },
  {
    sourceId: 'P8-S05',
    nodeId: '1251:120',
    frameName: 'Chi tiết Lô 001 - Default',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchDetailScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Initial RECONCILING detail: 0/N progress panel, metadata, Bulk Scan teal button, 3 tabs, disabled Hoàn thành Lô.',
  },
  {
    sourceId: 'P8-S06',
    nodeId: '1251:220',
    frameName: 'Khi nhấn Quét chung (Bulk Scan)',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchScanMethodDialog',
    disposition: 'IMPLEMENTED',
    notes: 'Method selection dialog ("Phương thức quét EPC"): Quét RFID, Quét QR Code, Hủy.',
  },
  {
    sourceId: 'P8-S07',
    nodeId: '1251:251',
    frameName: 'Khi nhấn Hủy',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchDetailScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Returns cleanly to unchanged RECONCILING detail when scan method dialog or scan session is cancelled.',
  },
  {
    sourceId: 'P8-S08',
    nodeId: '1251:350',
    frameName: 'Quét QR Code - Chưa quét',
    mappedRoute: '/epc-batches/qr-scanner',
    mappedComponent: 'EpcBatchQrScannerScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Normalized EPC QR scanner ("Quét QR EPC", "Hướng camera vào QR code EPC"), shared tag validation policy, 3 tabs.',
  },
  {
    sourceId: 'P8-S09',
    nodeId: '1251:428',
    frameName: 'Quét RFID - Default - Chưa quét',
    mappedRoute: '/epc-batches/rfid-scanner',
    mappedComponent: 'EpcBatchRfidScannerScreen',
    disposition: 'IMPLEMENTED',
    notes: 'RFID scanner IDLE state: progress panel, Trạng thái quét, counter card with green Bắt đầu Quét, Chưa quét tab.',
  },
  {
    sourceId: 'P8-S10',
    nodeId: '1251:613',
    frameName: 'Quét EPC - Default - Hợp lệ',
    mappedRoute: '/epc-batches/rfid-scanner',
    mappedComponent: 'EpcBatchRfidScannerScreen',
    disposition: 'IMPLEMENTED',
    notes: 'RFID scanner IDLE state on Quét hợp lệ tab with empty current-session list.',
  },
  {
    sourceId: 'P8-S11',
    nodeId: '1251:682',
    frameName: 'Đang quét - Quét hợp lệ',
    mappedRoute: '/epc-batches/rfid-scanner',
    mappedComponent: 'EpcBatchRfidScannerScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Active RFID SCANNING state with blue spinner, brown Dừng Quét button, and live valid EPC cards.',
  },
  {
    sourceId: 'P8-S12',
    nodeId: '1251:787',
    frameName: 'Đang quét - Quét không hợp lệ',
    mappedRoute: '/epc-batches/rfid-scanner',
    mappedComponent: 'EpcBatchRfidScannerScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Active RFID SCANNING state showing individual invalid EPC rows with Lý do and red Lỗi badge.',
  },
  {
    sourceId: 'P8-S13',
    nodeId: '1251:882',
    frameName: 'Popup confirm Ghi nhận EPC đã quét',
    mappedRoute: '/epc-batches/rfid-scanner | /epc-batches/qr-scanner',
    mappedComponent: 'EpcBatchRecordDialog',
    disposition: 'IMPLEMENTED',
    notes: 'Frozen session confirmation ("Ghi nhận EPC đã quét?") showing total, valid (green), and invalid (red) counts.',
  },
  {
    sourceId: 'P8-S14',
    nodeId: '1251:900',
    frameName: 'Chi tiết Lô 001 - Recorded Valid Tab',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchDetailScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Persisted RECONCILING detail on Quét hợp lệ tab showing "{prev} → Đã xác nhận nhận"; Hoàn thành Lô disabled while errors remain.',
  },
  {
    sourceId: 'P8-S15',
    nodeId: '1251:1016',
    frameName: 'Chi tiết Lô 001 - Recorded Invalid Tab',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchDetailScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Persisted RECONCILING detail on Quét không hợp lệ tab with per-row red Trash resolution buttons.',
  },
  {
    sourceId: 'P8-S16',
    nodeId: '1251:515',
    frameName: 'Quét bổ sung',
    mappedRoute: '/epc-batches/rfid-scanner | /epc-batches/qr-scanner',
    mappedComponent: 'EpcBatchRfidScannerScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Supplementary scan session starting at 0 local count while preserving persisted confirmed progress.',
  },
  {
    sourceId: 'P8-S17',
    nodeId: '1251:1147',
    frameName: 'User xóa hết EPC lỗi',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchDetailScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Shows "✓ Đã xử lý hết EPC không hợp lệ" when invalid count reaches 0 and enables green Hoàn thành Lô CTA.',
  },
  {
    sourceId: 'P8-S18',
    nodeId: '1251:1295',
    frameName: 'Update Lô 001 = Đang đối soát',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchListScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Batch list card reflecting persisted RECONCILING status and "Đã xác nhận/Dự kiến: {confirmed} / {expected}".',
  },
  {
    sourceId: 'P8-S19',
    nodeId: '1251:1530',
    frameName: 'Popup khi Chưa quét > 0',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchCompletionDialog',
    disposition: 'IMPLEMENTED',
    notes: 'Partial-completion confirmation ("Xác nhận Hoàn thành Lô") displaying actual cancellable CREATED EPC count.',
  },
  {
    sourceId: 'P8-S20',
    nodeId: '1251:1395',
    frameName: 'Popup khi Chưa quét = 0',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchLoadingDialog',
    disposition: 'IMPLEMENTED',
    notes: 'Completion loading dialog ("Đang hoàn thành lô — Vui lòng đợi trong giây lát") blocking duplicate submits.',
  },
  {
    sourceId: 'P8-S21',
    nodeId: '1251:1401',
    frameName: 'Alert success',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchSuccessToast',
    disposition: 'IMPLEMENTED',
    notes: 'Full completion success toast ("Hoàn thành {batchCode} thành công!") remaining visible after returning to list.',
  },
  {
    sourceId: 'P8-S22',
    nodeId: '1251:1545',
    frameName: 'Alert success with cancelled EPC count',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchSuccessToast',
    disposition: 'IMPLEMENTED',
    notes: 'Partial completion success toast appending "(Đã hủy {actualNewlyCancelledCount} EPC không nhận được)".',
  },
  {
    sourceId: 'P8-S23',
    nodeId: '1251:1557',
    frameName: 'Popup lỗi',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchFailureDialog',
    disposition: 'IMPLEMENTED',
    notes: 'Completion failure dialog ("Hoàn thành thất bại!", "Lỗi mất kết nối dữ liệu", black Thử lại button).',
  },
  {
    sourceId: 'P8-S24',
    nodeId: '1251:1219',
    frameName: 'Thử lại thì Back về màn này',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchDetailScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Tapping Thử lại dismisses failure dialog and returns to preserved RECONCILING detail without auto-retrying.',
  },
  {
    sourceId: 'P8-S25',
    nodeId: '1251:1346',
    frameName: 'Status Lô 001 = Hoàn thành',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchListScreen',
    disposition: 'IMPLEMENTED',
    notes: 'Batch list card reflecting COMPLETED status with actual Đã xác nhận and Dự kiến counts.',
  },
  {
    sourceId: 'P8-S26',
    nodeId: '1251:1411',
    frameName: 'Chi tiết lô/Kết quả đối soát',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchCompletedScreen',
    disposition: 'SUPERSEDED_BY_P9_COMPLETED_DETAIL',
    notes: 'Presentation superseded by P9 452:1625 (adds orange reopen warning & Mở lại Lô (Gỡ lỗi) button while preserving searchable frozen valid EPC list and Quay lại footer).',
  },
] as const;

export type P8DecisionClassification =
  | 'FIGMA_EXPLICIT'
  | 'FIGMA_INFERRED'
  | 'IMPLEMENTATION_PROPOSAL'
  | 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY';

export interface P8PrototypeDecision {
  id: string;
  classification: P8DecisionClassification;
  topic: string;
  decision: string;
}

export const P8_PROTOTYPE_DECISIONS: readonly P8PrototypeDecision[] = [
  {
    id: 'P8-DECISION-001',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Foundation Menu Reuse',
    decision: 'Reuse existing Foundation Quản lý lô EPC menu item (/epc-batches) without modifying Home order.',
  },
  {
    id: 'P8-DECISION-002',
    classification: 'FIGMA_EXPLICIT',
    topic: 'No Mobile Batch Creation',
    decision: 'Mobile cannot create supplier EPC batches; empty state instructs "Hãy tạo lô EPC trên Web bạn nhé !" with no Create FAB.',
  },
  {
    id: 'P8-DECISION-003',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Opening SENT_TO_SUPPLIER Transition',
    decision: 'Opening a SENT_TO_SUPPLIER batch shows transition loading and persists RECONCILING status.',
  },
  {
    id: 'P8-DECISION-004',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Separate Batch & Tag Lifecycles',
    decision: 'Maintain separate EpcBatchStatus and BatchTagReceiptState contracts distinct from product EPC lifecycle.',
  },
  {
    id: 'P8-DECISION-005',
    classification: 'FIGMA_EXPLICIT',
    topic: 'P8 Remastered Visual Authority',
    decision: 'Use P8 Remastered visual design exclusively; do not apply unrelated 29/04 P1/P2/P3/P5 overrides.',
  },
  {
    id: 'P8-DECISION-006',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Canvas Annotation Filtering',
    decision: 'Never render red/orange Figma canvas annotation callouts or borders in the runtime UI.',
  },
  {
    id: 'P8-DECISION-007',
    classification: 'FIGMA_EXPLICIT',
    topic: 'RFID & QR Scan Methods',
    decision: 'Support both Quét RFID and Quét QR Code selected via Phương thức quét EPC dialog.',
  },
  {
    id: 'P8-DECISION-008',
    classification: 'IMPLEMENTATION_PROPOSAL',
    topic: 'QR Scanner Copy Normalization',
    decision: 'Normalize copied location wording in 1251:350 to "Quét QR EPC" and "Hướng camera vào QR code EPC".',
  },
  {
    id: 'P8-DECISION-009',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Individual EPC Rows (No SKU Grouping)',
    decision: 'Classify and display individual EPC tag identities across all tabs without SKU grouping cards.',
  },
  {
    id: 'P8-DECISION-010',
    classification: 'FIGMA_EXPLICIT',
    topic: 'CREATED Expected Tag Confirmation',
    decision: 'Expected batch tags in CREATED state are valid and transition to RECEIPT_CONFIRMED on Ghi nhận.',
  },
  {
    id: 'P8-DECISION-011',
    classification: 'FIGMA_EXPLICIT',
    topic: 'CANCELLED_BY_BATCH Recovery',
    decision: 'Expected batch tags in CANCELLED_BY_BATCH state are valid and recover to RECEIPT_CONFIRMED on Ghi nhận.',
  },
  {
    id: 'P8-DECISION-012',
    classification: 'FIGMA_EXPLICIT',
    topic: 'LOST Batch Tag Recovery',
    decision: 'Expected batch tags in LOST state are valid and recover to RECEIPT_CONFIRMED without product stock credit.',
  },
  {
    id: 'P8-DECISION-013',
    classification: 'FIGMA_EXPLICIT',
    topic: 'CANCELLED_OPERATIONAL Rejection',
    decision: 'Tags in CANCELLED_OPERATIONAL state are strictly rejected with reason "Hủy tác nghiệp".',
  },
  {
    id: 'P8-DECISION-014',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Other-Batch Membership Rejection',
    decision: 'EPCs belonging to another batch are rejected with "Khác lô" or "Tồn tại trong hệ thống (thuộc Lô khác)" without changing ownership.',
  },
  {
    id: 'P8-DECISION-015',
    classification: 'IMPLEMENTATION_PROPOSAL',
    topic: 'Duplicate Logical vs Hardware Repeated Reads',
    decision: 'Coalesce routine repeated raw RFID reads while surfacing explicit logical duplicate captures as one removable Trùng phiên error preserving the valid candidate.',
  },
  {
    id: 'P8-DECISION-016',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Dual Valid & Invalid Recording',
    decision: 'Ghi nhận persists both valid receipt confirmations and invalid observations in one atomic session commit.',
  },
  {
    id: 'P8-DECISION-017',
    classification: 'FIGMA_INFERRED',
    topic: 'Persisted Unresolved Invalid Observations',
    decision: 'Persisted invalid observations remain in the Quét không hợp lệ tab across reloads until explicitly resolved via Trash.',
  },
  {
    id: 'P8-DECISION-018',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Non-Destructive Error Resolution',
    decision: 'Deleting an invalid observation resolves only that observation record without altering EPC Master, expected membership, or accepted valid EPCs.',
  },
  {
    id: 'P8-DECISION-019',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Supplementary Multi-Session Reconciliation',
    decision: 'Supplementary RFID/QR sessions preserve all prior confirmed receipts and append new unique confirmations without duplication.',
  },
  {
    id: 'P8-DECISION-020',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Unscanned Count Invariant',
    decision: 'Chưa quét strictly equals |Expected \\ Confirmed| and is never reduced by invalid observations.',
  },
  {
    id: 'P8-DECISION-021',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Correction of Inconsistent Figma Sample Counters',
    decision: 'Correct illustrative 1000/5/4/991 Figma math so 1000 expected with 5 confirmed and 4 errors always yields 995 unscanned.',
  },
  {
    id: 'P8-DECISION-022',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Unresolved Errors Block Completion',
    decision: 'Hoàn thành Lô remains disabled while any unresolved invalid observation exists on the batch.',
  },
  {
    id: 'P8-DECISION-023',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Partial Batch Completion Permitted',
    decision: 'Batches may complete even when ConfirmedCount < ExpectedCount after explicit partial-completion confirmation.',
  },
  {
    id: 'P8-DECISION-024',
    classification: 'IMPLEMENTATION_PROPOSAL',
    topic: 'Minimum One Confirmed EPC Safeguard',
    decision: 'Require at least 1 confirmed EPC before enabling Hoàn thành Lô (zero-receipt completion remains unresolved).',
  },
  {
    id: 'P8-DECISION-025',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Exact CREATED-Only Cancellation Scope',
    decision: 'Partial completion transitions ONLY unconfirmed CREATED tags to CANCELLED_BY_BATCH, preserving LOST, prior CANCELLED_BY_BATCH, and CANCELLED_OPERATIONAL.',
  },
  {
    id: 'P8-DECISION-026',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Retain Unreceived & Cancelled Membership',
    decision: 'Never delete unreceived or cancelled tag memberships upon completion so P9 reopening has authoritative data.',
  },
  {
    id: 'P8-DECISION-027',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Completion Plan Signature Integrity',
    decision: 'Bind final completion commit to exact reviewed batch, membership, confirmed, error, and cancellable tag plan signature; reject stale plans.',
  },
  {
    id: 'P8-DECISION-028',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Strict Durable Persistence Policy',
    decision: 'Use requireDurablePersistence across opening transition, recording, error deletion, and completion so failed storage writes leave memory unchanged.',
  },
  {
    id: 'P8-DECISION-029',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Completion Success Toast & List Navigation',
    decision: 'Successful completion navigates back to the updated batch list with persistent green toast showing batch code and actual newly cancelled count.',
  },
  {
    id: 'P8-DECISION-030',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Failure Dialog Thử lại Behavior',
    decision: 'Tapping Thử lại on Hoàn thành thất bại! returns to preserved RECONCILING detail without auto-re-executing completion.',
  },
  {
    id: 'P8-DECISION-031',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Actual Progress Ratio on Completed Detail',
    decision: 'Completed read-only detail renders actual confirmedCount / expectedCount progress fill rather than a full bar on partial completion.',
  },
  {
    id: 'P8-DECISION-032',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Read-Only Completed Batch Within P8',
    decision: 'Completed batches open strictly read-only with searchable valid EPC evidence and no scan, delete, or reopen controls.',
  },
  {
    id: 'P8-DECISION-033',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'P9 Handoff Data Preservation',
    decision: 'Persist full BatchCompletionRecord (completionId, confirmed, unreceived, newlyCancelled, preserved non-cancelled) for Phase 05C P9 without implementing reopen.',
  },
  {
    id: 'P8-DECISION-034',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'No Automatic Product Inventory Credit',
    decision: 'RECEIPT_CONFIRMED records supplier tag receipt evidence only and never creates ACTIVE product EPCs or InventoryRecord stock.',
  },
  {
    id: 'P8-DECISION-035',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'P10 Mapping Boundary Preserved',
    decision: 'Do not implement SKU mapping or Packing List receiving in P8; P10 remains PENDING_MODULE.',
  },
] as const;

export interface P8UnresolvedProductionRule {
  id: string;
  area: string;
  question: string;
  prototypeAssumption: string;
}

export const P8_UNRESOLVED_PRODUCTION_RULES: readonly P8UnresolvedProductionRule[] =
  [
    {
      id: 'P8-UPR-001',
      area: 'Web-Side Batch Lifecycle',
      question: 'What exact pre-SENT_TO_SUPPLIER and post-COMPLETED statuses exist on the Web portal?',
      prototypeAssumption: 'Mobile supports SENT_TO_SUPPLIER, RECONCILING, and COMPLETED only.',
    },
    {
      id: 'P8-UPR-002',
      area: 'Supplier Master Structure',
      question: 'Should suppliers be loaded from a dedicated ERP Supplier Master API with contact/contract metadata?',
      prototypeAssumption: 'Embedded supplierId, supplierCode, and supplierName on seeded Web-created batches.',
    },
    {
      id: 'P8-UPR-003',
      area: 'Warehouse Assignment Authority',
      question: 'Can a supplier batch be reassigned across warehouses after being sent to supplier?',
      prototypeAssumption: 'Batches are strictly scoped to their assigned warehouseId.',
    },
    {
      id: 'P8-UPR-004',
      area: 'Production Meaning of Ngày nhận',
      question: 'Is Ngày nhận set at supplier delivery check-in, first reconciliation scan, or completion timestamp?',
      prototypeAssumption: 'Uses explicit nullable receivedDate metadata; never silently falls back to createdAt.',
    },
    {
      id: 'P8-UPR-005',
      area: 'Detailed Filter Behavior',
      question: 'Should date filter support presets, multi-select status, or server pagination?',
      prototypeAssumption: 'Minimal date range + unknown-date option + single status selector on client-side warehouse list.',
    },
    {
      id: 'P8-UPR-006',
      area: 'Production Tag Lifecycle Enums',
      question: 'What exact backend enum values map to Đã tạo, Hủy (Lô), Mất, Đã xác nhận nhận, and Hủy tác nghiệp?',
      prototypeAssumption: 'Uses explicit BatchTagReceiptState enum separating CANCELLED_BY_BATCH from CANCELLED_OPERATIONAL.',
    },
    {
      id: 'P8-UPR-007',
      area: 'Unbound Tag vs Product EPC Identity',
      question: 'How does an unbound confirmed supplier tag transition into a SKU-linked product EPC?',
      prototypeAssumption: 'Stored as pre-mapping ExpectedEpcMembership with canonical uniqueness check against product EPC Master.',
    },
    {
      id: 'P8-UPR-008',
      area: 'Conditions for Hủy (Lô)',
      question: 'Under what exact Web or P9 reopening events does a tag carry Hủy (Lô) prior to scanning?',
      prototypeAssumption: 'Seeded on Lô 001/Lô 004 and applied to unconfirmed CREATED tags on partial completion.',
    },
    {
      id: 'P8-UPR-009',
      area: 'Production Meaning of LOST Tag',
      question: 'How does a supplier batch tag enter LOST state before mobile reconciliation?',
      prototypeAssumption: 'Represented as BatchTagReceiptState.LOST distinct from product inventory LOST.',
    },
    {
      id: 'P8-UPR-010',
      area: 'Operational Cancellation Semantics',
      question: 'Which backend workflows mark a tag Hủy tác nghiệp and can an admin ever override it?',
      prototypeAssumption: 'Strictly invalid in P8 with reason "Hủy tác nghiệp" and never auto-cancelled or recovered.',
    },
    {
      id: 'P8-UPR-011',
      area: 'Repeated Already-Confirmed Scans',
      question: 'Should rescanning an already-confirmed EPC be logged as a removable error or ignored as informational?',
      prototypeAssumption: 'Logged as a non-incrementing removable invalid observation ("EPC đã xác nhận nhận") without duplicating receipt.',
    },
    {
      id: 'P8-UPR-012',
      area: 'RFID Duplicate Detection Rules',
      question: 'What debounce window separates hardware repeated reads from deliberate duplicate capture?',
      prototypeAssumption: 'Coalesces routine raw RFID reads; explicit duplicate logical captures emit one Trùng phiên observation.',
    },
    {
      id: 'P8-UPR-013',
      area: 'Production QR Format',
      question: 'Will supplier tag QR codes encode raw EPC strings, GS1 URIs, or structured JSON payloads?',
      prototypeAssumption: 'Normalizes trimmed QR string directly to canonical EPC code.',
    },
    {
      id: 'P8-UPR-014',
      area: 'All-Invalid Session Recording',
      question: 'Should operators be allowed to record a scan session containing only invalid observations (0 valid)?',
      prototypeAssumption: 'Allowed whenever sessionObservationCount > 0 so operators can log and review errors.',
    },
    {
      id: 'P8-UPR-015',
      area: 'Zero-Receipt Batch Completion',
      question: 'Can a batch with 0 confirmed EPCs be completed to cancel 100% of CREATED tags?',
      prototypeAssumption: 'Disabled by default in prototype (requires at least 1 confirmed EPC).',
    },
    {
      id: 'P8-UPR-016',
      area: 'Partial Completion Authority',
      question: 'Does completing a partial batch with missing tags require supervisor role approval?',
      prototypeAssumption: 'Permitted after explicit partial-completion confirmation dialog showing exact cancellable count.',
    },
    {
      id: 'P8-UPR-017',
      area: 'Production Persistence & Locking APIs',
      question: 'What optimistic locking or distributed concurrency tokens protect multi-device reconciliation?',
      prototypeAssumption: 'Strict local repository durable persistence with reviewed session/completion plan signatures.',
    },
    {
      id: 'P8-UPR-018',
      area: 'Unreceived Non-CREATED Tag Handling',
      question: 'Do unreceived LOST or CANCELLED_OPERATIONAL tags require extra accounting hooks at completion?',
      prototypeAssumption: 'Preserved unchanged in membership and recorded in preservedNonCancelledUnreceived for P9.',
    },
    {
      id: 'P8-UPR-019',
      area: 'P9 Reopening Effects on Cancelled Tags',
      question: 'When P9 reopens a COMPLETED batch, do CANCELLED_BY_BATCH tags stay Hủy (Lô) until rescanned or revert to CREATED?',
      prototypeAssumption: 'Preserves cancelledByCompletionId and originalReceiptState for Phase 05C P9 policy.',
    },
    {
      id: 'P8-UPR-020',
      area: 'P10 Eligibility to Map Confirmed Tags',
      question: 'Can P10 map confirmed supplier tags while batch is RECONCILING or only after COMPLETED?',
      prototypeAssumption: 'futureMappingEligible metadata preserved; P10 remains PENDING_MODULE.',
    },
    {
      id: 'P8-UPR-021',
      area: 'P4 Radar Support for Unbound Tags',
      question: 'Should P4 EPC Radar be able to locate unbound supplier batch tags before SKU mapping?',
      prototypeAssumption: 'Preserves existing P4 behavior without redefining Radar eligibility.',
    },
    {
      id: 'P8-UPR-022',
      area: 'Production RFID Hardware Integration',
      question: 'What handheld SDK, antenna power, and anti-collision settings govern bulk supplier tag reads?',
      prototypeAssumption: 'Uses shared ScanSimulationService with deterministic live-data scenarios.',
    },
  ] as const;

export const P8_BUSINESS_RULE_REGISTER = [
  { id: 'P8-BR-001', rule: 'Mobile consumes Web-created batches only; no mobile batch creation.' },
  { id: 'P8-BR-002', rule: 'Batch lifecycle (SENT_TO_SUPPLIER -> RECONCILING -> COMPLETED) is separate from tag receipt state.' },
  { id: 'P8-BR-003', rule: 'Accept expected CREATED, CANCELLED_BY_BATCH, and LOST tags; reject CANCELLED_OPERATIONAL, other-batch, unknown, already-confirmed, duplicate, and DISPOSED product EPCs.' },
  { id: 'P8-BR-004', rule: 'Ghi nhận atomically persists BOTH valid confirmations (with prior state) and unresolved invalid observations.' },
  { id: 'P8-BR-005', rule: 'Chưa quét = |Expected \\ Confirmed|; invalid observations never reduce Chưa quét.' },
  { id: 'P8-BR-006', rule: 'Deleting an invalid observation resolves only that observation and preserves EPC identity and valid confirmations.' },
  { id: 'P8-BR-007', rule: 'Completion requires 0 unresolved errors and >= 1 confirmed EPC; partial completion cancels ONLY unconfirmed CREATED tags to CANCELLED_BY_BATCH.' },
  { id: 'P8-BR-008', rule: 'Strict durable persistence rollback, reviewed plan signature integrity, zero product stock mutation, and full P9 handoff preservation.' },
] as const;

export const P8_SOURCE_COVERAGE_MATRIX = P8_SOURCE_NODE_REGISTRY.map(
  (entry) => ({
    sourceId: entry.sourceId,
    nodeId: entry.nodeId,
    route: entry.mappedRoute,
    component: entry.mappedComponent,
    disposition: entry.disposition,
    status: 'IMPLEMENTED' as const,
  })
);
