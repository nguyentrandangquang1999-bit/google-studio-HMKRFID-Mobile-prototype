/**
 * Phase 02B — P2 M3-F2 Nhận hàng từ Phiếu Chuyển (Hybrid) [Branch]
 * Complete Source Frame Registry (32 Top-Level Nodes), Human BA Visual Authority Override,
 * Prototype Decision Register (23 Decisions), Business Rule Register, and Known Unresolved Rules (15 Items).
 */

export type P2SourceAuthorityClass =
  | 'FIGMA_EXPLICIT'
  | 'FIGMA_INFERRED'
  | 'IMPLEMENTATION_PROPOSAL'
  | 'UNRESOLVED';

export type P2SourceDisposition =
  | 'IMPLEMENTED'
  | 'REUSED'
  | 'MERGED_VARIANT'
  | 'SUPERSEDED_BY_UPDATE'
  | 'INHERIT_UPDATED_UI'
  | 'DEFERRED_UNRESOLVED';

export type P2VerificationStatus =
  | 'IMPLEMENTED_NOT_VISUALLY_VERIFIED'
  | 'REUSED'
  | 'SUPERSEDED_BY_29_04_MASTER';

export interface P2SourceNodeEntry {
  sourceId: string;
  nodeId: string;
  frameSize: string;
  figmaName: string;
  section: 'REMASTERED_57_2' | 'UPDATED_29_04_2458_247';
  disposition: P2SourceDisposition;
  visualAuthorityMasterNodeId: string | null;
  mappedRoutePath: string;
  mappedComponent: string;
  verificationStatus: P2VerificationStatus;
  notes: string;
}

export interface P2PrototypeDecisionEntry {
  decisionId: string;
  classification: P2SourceAuthorityClass;
  title: string;
  rationale: string;
}

export interface P2UnresolvedProductionRule {
  id: number;
  topic: string;
  prototypePolicy: string;
}

export const P2_FIGMA_SOURCE_META = {
  fileName: 'RFID Figma cho Khang',
  fileKey: 'm9VMYDPKzomJGauf7cBuSq',
  pageName: '[P2] M3-F2 Nhận hàng từ Phiếu Chuyển (Hybrid) [Branch]',
  pageNodeId: '41:2',
  remasteredSectionNodeId: '57:2',
  updated2904SectionNodeId: '2458:247',
  blackAnnotationNodeId: '2468:203',
  masterVisualAuthorityNodes: ['2682:2', '2682:134', '2682:355'] as const,
  directReplacements: {
    '2458:1503': '2682:134',
    '2458:1600': '2682:355',
  } as const,
  cascadingUpdatedUiNodes: ['2458:1833', '2458:1930', '2458:2027'] as const,
};

/**
 * Complete 32-node P2 Source Frame Registry (P2-S01 through P2-S32).
 * Truthfully preserves superseded nodes and marks unrun browser QC honestly.
 */
export const P2_SOURCE_NODE_REGISTRY: readonly P2SourceNodeEntry[] = [
  {
    sourceId: 'P2-S01',
    nodeId: '2458:586',
    frameSize: '392 x 852',
    figmaName: 'Menu - Nhận Hàng',
    section: 'REMASTERED_57_2',
    disposition: 'REUSED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/',
    mappedComponent: 'HomeScreen (Foundation Menu Item MENU_TRANSFER_IN)',
    verificationStatus: 'REUSED',
    notes: 'Reuses existing Foundation Home menu item routing to /transfers/inbound.',
  },
  {
    sourceId: 'P2-S02',
    nodeId: '2458:620',
    frameSize: '378 x 852',
    figmaName: 'Nhận hàng - rỗng',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound',
    mappedComponent: 'TransferInboundListScreen',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Empty receiving list state scoped to active destination warehouse with no Create FAB.',
  },
  {
    sourceId: 'P2-S03',
    nodeId: '2458:655',
    frameSize: '378 x 1150',
    figmaName: 'Nhận hàng - Có phiếu',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound',
    mappedComponent: 'TransferInboundListScreen + InboundTransferDocumentCard',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Populated destination-scoped receiving list with 3-section cards and live counters.',
  },
  {
    sourceId: 'P2-S04',
    nodeId: '2458:2568',
    frameSize: '393 x 682',
    figmaName: 'Khi nhấn vô icon filters',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound',
    mappedComponent: 'InboundTransferFilterSheet',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Exact 6-field filter sheet with outboundCompletedAt/receivedAt date and money validation.',
  },
  {
    sourceId: 'P2-S05',
    nodeId: '2458:806',
    frameSize: '459 x 883',
    figmaName: 'Chi tiết phiếu Nhận - RFID - Chưa quét',
    section: 'REMASTERED_57_2',
    disposition: 'INHERIT_UPDATED_UI',
    visualAuthorityMasterNodeId: '2682:2',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Initial expected SKU tab using consistent 29/04 Updated Editor visual language.',
  },
  {
    sourceId: 'P2-S06',
    nodeId: '2458:891',
    frameSize: '459 x 883',
    figmaName: 'Chi tiết phiếu Nhận - RFID - Quét hợp lệ',
    section: 'REMASTERED_57_2',
    disposition: 'INHERIT_UPDATED_UI',
    visualAuthorityMasterNodeId: '2682:134',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Initial empty Hợp lệ tab with 29/04 Updated Editor visual language.',
  },
  {
    sourceId: 'P2-S07',
    nodeId: '2458:970',
    frameSize: '459 x 883',
    figmaName: 'Chi tiết phiếu Nhận - RFID - Quét không hợp lệ',
    section: 'REMASTERED_57_2',
    disposition: 'INHERIT_UPDATED_UI',
    visualAuthorityMasterNodeId: '2682:355',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Initial empty Không hợp lệ tab with 29/04 Updated Editor visual language.',
  },
  {
    sourceId: 'P2-S08',
    nodeId: '2458:1322',
    frameSize: '392 x 882',
    figmaName: 'Sau khi nhấn Quét Chung',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/scanner',
    mappedComponent: 'ReceivingScannerScreen',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Raw RFID scanner ready state without P1 classification tabs.',
  },
  {
    sourceId: 'P2-S09',
    nodeId: '2458:1366',
    frameSize: '392 x 1403',
    figmaName: 'Khi Scan xong',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/scanner',
    mappedComponent: 'ReceivingScannerScreen',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Raw RFID scanner captured list with unique EPC counter and #01/#02 sequence badges.',
  },
  {
    sourceId: 'P2-S10',
    nodeId: '2458:1497',
    frameSize: '384 x 212',
    figmaName: 'Popup loading khi nhấn Ghi Nhận',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/scanner',
    mappedComponent: 'ReceivingLoadingDialog',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Post-recording EPC validation loading modal ("Đang kiểm tra EPC").',
  },
  {
    sourceId: 'P2-S11',
    nodeId: '2458:1503',
    frameSize: '459 x 1515',
    figmaName: 'Update scanned EPC - tab Quét hợp lệ',
    section: 'REMASTERED_57_2',
    disposition: 'SUPERSEDED_BY_UPDATE',
    visualAuthorityMasterNodeId: '2682:134',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView + ReceivingGroupedSkuCard',
    verificationStatus: 'SUPERSEDED_BY_29_04_MASTER',
    notes: 'Red-framed legacy valid result UI directly replaced by black-frame Master 2682:134.',
  },
  {
    sourceId: 'P2-S12',
    nodeId: '2458:1600',
    frameSize: '459 x 1515',
    figmaName: 'Update scanned EPC - tab Quét không hợp lệ',
    section: 'REMASTERED_57_2',
    disposition: 'SUPERSEDED_BY_UPDATE',
    visualAuthorityMasterNodeId: '2682:355',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView + ReceivingGroupedSkuCard',
    verificationStatus: 'SUPERSEDED_BY_29_04_MASTER',
    notes: 'Red-framed legacy invalid result UI directly replaced by black-frame Master 2682:355.',
  },
  {
    sourceId: 'P2-S13',
    nodeId: '2458:1690',
    frameSize: '392 x 852',
    figmaName: 'Xem chi tiết EPC lỗi',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/epc-detail',
    mappedComponent: 'ReceivingEpcDetailScreen (INVALID mode)',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Invalid EPC inspection with single/bulk removal preserving master EPCs & expected handoff.',
  },
  {
    sourceId: 'P2-S14',
    nodeId: '2458:1754',
    frameSize: '392 x 852',
    figmaName: 'Xem chi tiết EPC hợp lệ',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/epc-detail',
    mappedComponent: 'ReceivingEpcDetailScreen (VALID mode)',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Read-only valid expected EPC inspection with search input.',
  },
  {
    sourceId: 'P2-S15',
    nodeId: '2458:1798',
    frameSize: '392 x 852',
    figmaName: 'User xoá hết EPC lỗi',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/epc-detail',
    mappedComponent: 'ReceivingEpcDetailScreen (INVALID empty state)',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Cleared invalid EPC empty state ("✓ Đã xử lý hết EPC không hợp lệ").',
  },
  {
    sourceId: 'P2-S16',
    nodeId: '2458:1833',
    frameSize: '459 x 1515',
    figmaName: 'Chỉ còn EPC hợp lệ - enable Hoàn thành Nhận',
    section: 'REMASTERED_57_2',
    disposition: 'INHERIT_UPDATED_UI',
    visualAuthorityMasterNodeId: '2682:134',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Brown-framed ready-to-complete state inheriting 29/04 Updated Editor layout; enabled only when all expected EPCs validly received and zero invalid EPCs remain.',
  },
  {
    sourceId: 'P2-S17',
    nodeId: '2458:2119',
    frameSize: '408 x 330',
    figmaName: 'Popup confirm Nhận hàng - RFID',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceiptConfirmDialog',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'RFID receipt confirmation dialog with live valid EPC count and horizontal Hủy/Hoàn thành footer.',
  },
  {
    sourceId: 'P2-S18',
    nodeId: '2458:614',
    frameSize: '384 x 212',
    figmaName: 'Popup loading khi nhấn Xác nhận',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'ReceivingLoadingDialog',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Receipt completion loading modal ("Đang hoàn thành nhận...").',
  },
  {
    sourceId: 'P2-S19',
    nodeId: '2458:2188',
    frameSize: '384 x 212',
    figmaName: 'Popup success khi xử lý xong',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'ReceivingSuccessDialog',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Receipt completion success modal ("Hoàn thành phiếu thành công!") returning to updated list.',
  },
  {
    sourceId: 'P2-S20',
    nodeId: '2458:2196',
    frameSize: '384 x 307',
    figmaName: 'Popup lỗi',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'ReceivingFailureDialog',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Receipt completion failure modal displaying actual error reason and black Thử lại action.',
  },
  {
    sourceId: 'P2-S21',
    nodeId: '2458:1930',
    frameSize: '459 x 1515',
    figmaName: 'Back lại bước này',
    section: 'REMASTERED_57_2',
    disposition: 'INHERIT_UPDATED_UI',
    visualAuthorityMasterNodeId: '2682:134',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Brown-framed failure recovery editor inheriting Updated 29/04 layout and recomputing actual eligibility.',
  },
  {
    sourceId: 'P2-S22',
    nodeId: '2458:2209',
    frameSize: '378 x 1150',
    figmaName: 'Nhận hàng - Có phiếu',
    section: 'REMASTERED_57_2',
    disposition: 'MERGED_VARIANT',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound',
    mappedComponent: 'TransferInboundListScreen',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Dynamic list state after RFID completion reflecting Hoàn thành status and actual receiver.',
  },
  {
    sourceId: 'P2-S23',
    nodeId: '2458:2027',
    frameSize: '459 x 1830',
    figmaName: 'Chi tiết phiếu - Hoàn thành nhận (Readonly)',
    section: 'REMASTERED_57_2',
    disposition: 'INHERIT_UPDATED_UI',
    visualAuthorityMasterNodeId: '2682:134',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'ReceivingReadOnlyDetailView (RFID)',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Brown-framed completed RFID read-only detail inheriting Updated SKU Cards while preserving disabled Global Scan and read-only immutability.',
  },
  {
    sourceId: 'P2-S24',
    nodeId: '2458:1051',
    frameSize: '459 x 949',
    figmaName: 'Chi tiết phiếu Nhận - Loại Thường - Default',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'NonRfidReceivingEditorView',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Non-RFID receiving editor with read-only SL Dự kiến and editable SL Thực nhận.',
  },
  {
    sourceId: 'P2-S25',
    nodeId: '2458:1134',
    frameSize: '459 x 949',
    figmaName: 'Loại Thường - Warning chênh lệch thừa',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'NonRfidReceivingEditorView',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Non-blocking amber warning banner calculating actual excess dynamically.',
  },
  {
    sourceId: 'P2-S26',
    nodeId: '2458:1224',
    frameSize: '459 x 1160',
    figmaName: 'Loại Thường - Inline Error',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'NonRfidReceivingEditorView',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Inline red quantity error preserving invalid text and blocking completion.',
  },
  {
    sourceId: 'P2-S27',
    nodeId: '2458:2143',
    frameSize: '408 x 477',
    figmaName: 'Popup confirm Nhận hàng - Loại Thường',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'NonRfidReceiptConfirmDialog',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Non-RFID confirmation displaying actual / expected and conditional amber discrepancy summary.',
  },
  {
    sourceId: 'P2-S28',
    nodeId: '2458:2358',
    frameSize: '378 x 1150',
    figmaName: 'Nhận hàng - Có phiếu',
    section: 'REMASTERED_57_2',
    disposition: 'MERGED_VARIANT',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound',
    mappedComponent: 'TransferInboundListScreen',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Dynamic list state after Non-RFID completion.',
  },
  {
    sourceId: 'P2-S29',
    nodeId: '2458:2506',
    frameSize: '459 x 949',
    figmaName: 'Chi tiết phiếu Nhận - Không RFID - Readonly',
    section: 'REMASTERED_57_2',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: null,
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'ReceivingReadOnlyDetailView (NON_RFID)',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Completed Non-RFID read-only detail displaying expected/actual with green match or amber discrepancy borders and accurate Hoàn thành status.',
  },
  {
    sourceId: 'P2-S30',
    nodeId: '2682:2',
    frameSize: '449 x 1023',
    figmaName: 'Chưa quét',
    section: 'UPDATED_29_04_2458_247',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: '2682:2',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView + ReceivingGroupedSkuCard (UNSCANNED)',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Latest Black-frame Master Visual Authority for Chưa quét tab and neutral SKU card.',
  },
  {
    sourceId: 'P2-S31',
    nodeId: '2682:134',
    frameSize: '449 x 1025',
    figmaName: 'Hợp lệ',
    section: 'UPDATED_29_04_2458_247',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: '2682:134',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView + ReceivingGroupedSkuCard (VALID)',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Latest Black-frame Master Visual Authority for Hợp lệ tab and green 3-row SKU card.',
  },
  {
    sourceId: 'P2-S32',
    nodeId: '2682:355',
    frameSize: '449 x 1021',
    figmaName: 'Không hợp lệ',
    section: 'UPDATED_29_04_2458_247',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: '2682:355',
    mappedRoutePath: '/transfers/inbound/detail',
    mappedComponent: 'RfidReceivingEditorView + ReceivingGroupedSkuCard (INVALID_MIXED)',
    verificationStatus: 'IMPLEMENTED_NOT_VISUALLY_VERIFIED',
    notes: 'Latest Black-frame Master Visual Authority for Không hợp lệ tab, warning banner, and red 4-row mixed SKU card.',
  },
];

/**
 * Business Source Reconciliation & Prototype Decision Register (Section XLI — 23 Decisions).
 */
export const P2_PROTOTYPE_DECISIONS: readonly P2PrototypeDecisionEntry[] = [
  {
    decisionId: 'P2-DECISION-001',
    classification: 'FIGMA_INFERRED',
    title: 'Reuse P1 outbound handoff as authoritative expected receiving data',
    rationale: 'P2 consumes TransferP2Handoff.dispatchedEpcs and dispatchedNonRfidLines directly without creating separate receiving databases.',
  },
  {
    decisionId: 'P2-DECISION-002',
    classification: 'FIGMA_INFERRED',
    title: 'Scope receiving documents by destinationWarehouseId',
    rationale: 'Receiving list shows only transfers destined for activeWarehouseId that completed outbound dispatch (excluding DRAFT).',
  },
  {
    decisionId: 'P2-DECISION-003',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Use one stable 1:1 receipt representation per original transfer',
    rationale: 'Derives deterministic receiptId (RCP-{transferId}) and receiptCode (PN-xxxx from PC-xxxx) without duplicating receipts across saves or retries.',
  },
  {
    decisionId: 'P2-DECISION-004',
    classification: 'FIGMA_EXPLICIT',
    title: 'Apply Human BA-confirmed black-frame visual authority to red/brown affected states',
    rationale: 'Nodes 2682:2, 2682:134, and 2682:355 supersede 2458:1503 & 2458:1600 and cascade to 2458:1833, 2458:1930, and 2458:2027.',
  },
  {
    decisionId: 'P2-DECISION-005',
    classification: 'FIGMA_EXPLICIT',
    title: 'Use latest three-tab Updated UI for all editable RFID receiving states',
    rationale: 'Chưa quét / Hợp lệ / Không hợp lệ tabs remain visible across initial, partial, error, saved, ready, and retry states.',
  },
  {
    decisionId: 'P2-DECISION-006',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Calculate all counters dynamically from actual EPC identities and SKU grouping',
    rationale: 'Replaces inconsistent Figma sample numbers (e.g. Chưa quét: 0 or 13 vs 10 raw rows) with exact live identity-derived counts.',
  },
  {
    decisionId: 'P2-DECISION-007',
    classification: 'FIGMA_EXPLICIT',
    title: 'Collect raw scanner events first; classify after Ghi nhận',
    rationale: 'P2 raw scanner (2458:1322 / 2458:1366) collects unique EPCs with #01/#02 badges and validates on Ghi nhận (2458:1497).',
  },
  {
    decisionId: 'P2-DECISION-008',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Do not reuse P1-specific wrong-warehouse Auto-fix and Lost-recovery rules as P2 authority',
    rationale: 'P2 validates EPCs strictly against the inbound transfer expected handoff and live repository state.',
  },
  {
    decisionId: 'P2-DECISION-009',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Use expected EPC identity matching under prototype policy',
    rationale: 'Only expected EPC identities dispatched on the transfer satisfy expected receipt quantity.',
  },
  {
    decisionId: 'P2-DECISION-010',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Require all expected RFID EPCs received validly before completion',
    rationale: 'Resolves conflict between inconsistent Remastered example and latest 29/04 helper requiring đủ số lượng EPC.',
  },
  {
    decisionId: 'P2-DECISION-011',
    classification: 'FIGMA_INFERRED',
    title: 'Use Invalid -> Incomplete -> Valid exclusive classification precedence for SKU groups',
    rationale: 'A SKU appears in only one primary tab: Không hợp lệ if invalidCount > 0, else Chưa quét if missingCount > 0, else Hợp lệ.',
  },
  {
    decisionId: 'P2-DECISION-012',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Derive missingCount strictly from expected identities minus valid received identities',
    rationale: 'Invalid or extra scans never reduce missingCount.',
  },
  {
    decisionId: 'P2-DECISION-013',
    classification: 'FIGMA_EXPLICIT',
    title: 'Lưu tạm saves RFID receiving progress without stock mutation or status completion',
    rationale: 'Preserves IN_TRANSIT status and recorded progress without activating EPCs or crediting destination stock.',
  },
  {
    decisionId: 'P2-DECISION-014',
    classification: 'FIGMA_EXPLICIT',
    title: 'Non-RFID receipt supports over and short quantities',
    rationale: 'Over-receipt displays non-blocking amber warning; short receipt is summarized in confirmation dialog.',
  },
  {
    decisionId: 'P2-DECISION-015',
    classification: 'FIGMA_INFERRED',
    title: 'Non-RFID invalid quantity blocks completion',
    rationale: 'Disables Hoàn thành Nhận and blocks confirmation while any line contains non-positive or non-integer text.',
  },
  {
    decisionId: 'P2-DECISION-016',
    classification: 'FIGMA_EXPLICIT',
    title: 'Use positive safe integers for Non-RFID actual received quantity',
    rationale: 'Matches source error "Số lượng phải là số nguyên dương"; zero receipt remains unresolved.',
  },
  {
    decisionId: 'P2-DECISION-017',
    classification: 'FIGMA_EXPLICIT',
    title: 'Preserve original expected quantities and store actual values separately',
    rationale: 'Original P1 dispatchedQuantity remains immutable while actual received quantities are stored in TransferReceipt.',
  },
  {
    decisionId: 'P2-DECISION-018',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Use actual-received destination inventory accounting with discrepancy traceability',
    rationale: 'Credits destination stock once by accepted RFID EPCs or Non-RFID actual quantities while persisting explicit SHORTAGE/EXCESS records.',
  },
  {
    decisionId: 'P2-DECISION-019',
    classification: 'FIGMA_INFERRED',
    title: 'Synchronize COMPLETED status and receiver metadata back to original transfer',
    rationale: 'Updates canonical TransferDocument status to COMPLETED, pendingReceipt = false, and populates receivedByName & receivedAt for both P1 and P2.',
  },
  {
    decisionId: 'P2-DECISION-020',
    classification: 'FIGMA_EXPLICIT',
    title: 'Preserve disabled Global Scan in completed RFID read-only UI',
    rationale: 'Node 2458:2027 retains disabled Global Scan section above Updated SKU cards without allowing mutation.',
  },
  {
    decisionId: 'P2-DECISION-021',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Use actual runtime values instead of inconsistent Figma sample counters and status labels',
    rationale: 'Corrects 2458:2506 sample "Đang đi" to actual "Hoàn thành" and uses live dispatched SKU codes/prices.',
  },
  {
    decisionId: 'P2-DECISION-022',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Do not invent destination physical shelf/location on receipt',
    rationale: 'Sets received EPC locationId = null and uses unassigned destination inventory record.',
  },
  {
    decisionId: 'P2-DECISION-023',
    classification: 'IMPLEMENTATION_PROPOSAL',
    title: 'Reuse P1 cancel-scan confirmation interaction as P2 prototype consistency extension',
    rationale: 'Protects unrecorded raw scanner captures when cancelling or navigating back from ReceivingScannerScreen.',
  },
];

/**
 * Known Unresolved Production Rules (Section XLII — 15 Items).
 */
export const P2_UNRESOLVED_PRODUCTION_RULES: readonly P2UnresolvedProductionRule[] =
  [
    {
      id: 1,
      topic: 'Combined RFID + Non-RFID Hybrid document support',
      prototypePolicy: 'Separate RFID and NON_RFID single-type transfer documents only.',
    },
    {
      id: 2,
      topic: 'Full production P2 EPC eligibility rules',
      prototypePolicy: 'Strict expected-handoff EPC identity matching against IN_TRANSIT transfer association.',
    },
    {
      id: 3,
      topic: 'Treatment of RFID EPC not originally dispatched',
      prototypePolicy: 'Classified as invalid (INVALID_NOT_IN_TRANSFER) and must be removed prior to completion.',
    },
    {
      id: 4,
      topic: 'Whether EPC substitution is allowed',
      prototypePolicy: 'Not allowed; extra EPCs cannot satisfy missing expected EPCs.',
    },
    {
      id: 5,
      topic: 'Whether incomplete RFID receiving can be completed',
      prototypePolicy: 'Blocked; all expected RFID EPC identities must be validly recorded.',
    },
    {
      id: 6,
      topic: 'Whether zero actual Non-RFID quantity is permitted',
      prototypePolicy: 'Disallowed by default; requires positive safe integers (>= 1).',
    },
    {
      id: 7,
      topic: 'Actual production discrepancy settlement workflow',
      prototypePolicy: 'Discrepancies are persisted durably on TransferReceipt without settlement screens (P6 remains DISABLED_CANCELLED).',
    },
    {
      id: 8,
      topic: 'Exact accounting treatment of Non-RFID over-receipt',
      prototypePolicy: 'Credits destination by actual quantity without deducting additional source stock; records EXCESS discrepancy.',
    },
    {
      id: 9,
      topic: 'Exact accounting treatment of Non-RFID shortages',
      prototypePolicy: 'Credits destination by actual quantity without returning shortage to source; records SHORTAGE discrepancy.',
    },
    {
      id: 10,
      topic: 'Actual destination physical location assignment',
      prototypePolicy: 'Uses locationId = null for received EPCs and unassigned destination inventory record.',
    },
    {
      id: 11,
      topic: 'User permissions and receiving responsibility',
      prototypePolicy: 'Single prototype destination receiver actor (Trần Thị B / USR-002).',
    },
    {
      id: 12,
      topic: 'Production hardware and scanner connectivity',
      prototypePolicy: 'Deterministic software ScanSimulationService + ScannerQueueController.',
    },
    {
      id: 13,
      topic: 'Exact PC/PN numbering policy',
      prototypePolicy: 'Deterministic 1:1 PN-xxxx derived from PC-xxxx.',
    },
    {
      id: 14,
      topic: 'Production receiver identity source',
      prototypePolicy: 'Static prototype actor profile until authentication phase.',
    },
    {
      id: 15,
      topic: 'Receipt reversal or cancellation after completion',
      prototypePolicy: 'Completed receipts are permanently read-only and immutable.',
    },
  ];
