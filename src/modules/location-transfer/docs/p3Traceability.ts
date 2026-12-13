/**
 * Phase 03A — P3 (M2-F1 Chuyển vị trí [Locations]) Source Traceability,
 * Business Decision Register (27 Decisions), and Known Unresolved Production Rules (15 Items).
 * All 27 Figma top-level frames carry truthful dispositions with 2460:2235 & 2460:2312 as Master 29/04 UI.
 */

export type P3SourceDisposition =
  | 'IMPLEMENTED'
  | 'REUSED'
  | 'MERGED_VARIANT'
  | 'SUPERSEDED_BY_UPDATE'
  | 'INHERIT_UPDATED_UI'
  | 'DEFERRED_UNRESOLVED';

export type P3VerificationStatus =
  | 'LOGIC_VERIFIED'
  | 'BROWSER_NOT_RUN';

export interface P3SourceNodeRecord {
  frameId: string;
  nodeId: string;
  name: string;
  size: string;
  disposition: P3SourceDisposition;
  visualAuthorityMasterNodeId?: string;
  implementedBy: string;
  verificationStatus: P3VerificationStatus;
  notes?: string;
}

export const P3_FIGMA_SOURCE_META = {
  fileName: 'RFID Figma cho Khang',
  fileKey: 'm9VMYDPKzomJGauf7cBuSq',
  pageName: '[P3] M2-F1 Chuyển vị trí [Locations]',
  pageNodeId: '115:2',
  remasteredSectionNodeId: '2458:4291',
  update2904SectionNodeId: '2460:2083',
  blackAnnotationNodeId: '2460:2234',
  masterVisualAuthorityNodes: ['2460:2235', '2460:2312'] as const,
  sourceAuthorityRule: 'Replace đỏ và nâu thành đen (Human BA confirmed)',
} as const;

export const P3_SOURCE_NODE_REGISTRY: readonly P3SourceNodeRecord[] = [
  {
    frameId: 'P3-S01',
    nodeId: '2458:3020',
    name: 'Menu - Chuyển Vị Trí',
    size: '392 x 852',
    disposition: 'REUSED',
    implementedBy: 'HomeScreen (Foundation MENU_LOCATION_TRANSFER)',
    verificationStatus: 'LOGIC_VERIFIED',
  },
  {
    frameId: 'P3-S02',
    nodeId: '2458:3047',
    name: 'Khi nhấn vào menu "Chuyển Vị Trí"',
    size: '392 x 990',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationTransferSetupScreen (initial unselected state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S03',
    nodeId: '2458:3165',
    name: 'Sau khi nhấn "Quét Vị Trí Đích"',
    size: '392 x 882',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationQrScannerScreen',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S04',
    nodeId: '2458:3221',
    name: 'Popup confirm Scan Vị Trí Success',
    size: '361 x 314',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationQrSuccessDialog',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S05',
    nodeId: '2458:3233',
    name: 'Popup confirm Scan Vị Trí thất bại',
    size: '361 x 244',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationQrFailureDialog',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S06',
    nodeId: '2458:3192',
    name: 'Back về màn này',
    size: '392 x 882',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'LocationQrScannerScreen (retry ready state after QR failure)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S07',
    nodeId: '2458:3244',
    name: 'Khi nhấn "Đồng ý & Chuyển hướng"',
    size: '392 x 1070',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationTransferSetupScreen (destination selected state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S08',
    nodeId: '2458:4294',
    name: 'Khi user input vô placeholder "Tìm và Thêm SKU"',
    size: '331 x 251',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocalScanSkuSelector dropdown overlay',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S09',
    nodeId: '2458:3349',
    name: 'Sau khi nhấn "Ghi nhận (2)"',
    size: '392 x 1070',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationTransferSetupScreen + LocalScanSkuCard (actual visible SKU card + Quét)',
    verificationStatus: 'BROWSER_NOT_RUN',
    notes: 'Actual visible UI authority followed; no speculative Ghi nhận (2) button added.',
  },
  {
    frameId: 'P3-S10',
    nodeId: '2458:3462',
    name: 'Sau khi nhấn "Quét Chung"',
    size: '392 x 882',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationRfidScannerScreen (GLOBAL ready state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S11',
    nodeId: '2458:3656',
    name: 'Khu vực Quét cụ thể -> Nhấn "SKU-A"',
    size: '392 x 882',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'LocationRfidScannerScreen (LOCAL ready state + purple LocalScanIndicator)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S12',
    nodeId: '2458:3713',
    name: 'Sau khi nhấn "Bắt đầu quét"',
    size: '392 x 1013',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'LocationRfidScannerScreen (SCANNING active state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S13',
    nodeId: '2458:3797',
    name: 'Khi Scan xong (Global)',
    size: '392 x 1093',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'LocationRfidScannerScreen (GLOBAL PAUSED state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S14',
    nodeId: '2458:3882',
    name: 'Khi Scan xong (Local)',
    size: '392 x 1093',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'LocationRfidScannerScreen (LOCAL PAUSED state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S15',
    nodeId: '2458:3975',
    name: 'Popup loading khi nhấn Ghi Nhận',
    size: '384 x 212',
    disposition: 'IMPLEMENTED',
    implementedBy: 'EpcValidationLoadingDialog',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S16',
    nodeId: '2458:3511',
    name: 'Sau khi nhấn "Ghi nhận" - Tab "Quét hợp lệ"',
    size: '392 x 882',
    disposition: 'SUPERSEDED_BY_UPDATE',
    visualAuthorityMasterNodeId: '2460:2235',
    implementedBy: 'LocationTransferResultScreen (Master 29/04 Valid UI)',
    verificationStatus: 'LOGIC_VERIFIED',
  },
  {
    frameId: 'P3-S17',
    nodeId: '2458:3610',
    name: 'Sau khi nhấn "Ghi nhận" - Tab "Quét không hợp lệ"',
    size: '392 x 882',
    disposition: 'SUPERSEDED_BY_UPDATE',
    visualAuthorityMasterNodeId: '2460:2312',
    implementedBy: 'LocationTransferResultScreen (Master 29/04 Invalid/Mixed UI)',
    verificationStatus: 'LOGIC_VERIFIED',
  },
  {
    frameId: 'P3-S18',
    nodeId: '2458:3571',
    name: 'Xem chi tiết EPC hợp lệ',
    size: '392 x 852',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationEpcDetailScreen (VALID mode)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S19',
    nodeId: '2458:3988',
    name: 'Xem chi tiết EPC lỗi',
    size: '392 x 852',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationEpcDetailScreen (INVALID mode)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S20',
    nodeId: '2458:4041',
    name: 'User xoá hết EPC lỗi',
    size: '392 x 852',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'LocationEpcDetailScreen (INVALID empty resolved state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S21',
    nodeId: '2458:4104',
    name: 'Khi chỉ còn lại EPC hợp lệ && enable "Hoàn thành & Chuyển"',
    size: '392 x 882',
    disposition: 'INHERIT_UPDATED_UI',
    visualAuthorityMasterNodeId: '2460:2235',
    implementedBy: 'LocationTransferResultScreen (ready-to-complete state inheriting 29/04 Master UI)',
    verificationStatus: 'LOGIC_VERIFIED',
  },
  {
    frameId: 'P3-S22',
    nodeId: '2458:4075',
    name: 'Popup confirm Hoàn thành chuyển',
    size: '408 x 403',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationTransferConfirmationDialog',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S23',
    nodeId: '2458:4157',
    name: 'Popup loading khi nhấn Hoàn thành chuyển',
    size: '384 x 212',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationTransferLoadingDialog',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S24',
    nodeId: '2458:4163',
    name: 'Popup confirm Chuyển EPC thành công',
    size: '361 x 314',
    disposition: 'IMPLEMENTED',
    implementedBy: 'LocationTransferSuccessDialog',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S25',
    nodeId: '2458:4175',
    name: 'Back về màn Chuyển vị trí',
    size: '392 x 1035',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'LocationTransferSetupScreen (post-completion reset workflow state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S26',
    nodeId: '2460:2235',
    name: 'Hợp Lệ (Master 29/04 Updated UI)',
    size: '416 x 956',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: '2460:2235',
    implementedBy: 'LocationTransferResultScreen + LocationGroupedEpcCard (Valid)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P3-S27',
    nodeId: '2460:2312',
    name: 'Không hợp lệ (Master 29/04 Updated UI)',
    size: '416 x 956',
    disposition: 'IMPLEMENTED',
    visualAuthorityMasterNodeId: '2460:2312',
    implementedBy: 'LocationTransferResultScreen + LocationGroupedEpcCard (Invalid/Mixed)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
];

export type P3DecisionClassification =
  | 'HUMAN_BA_CONFIRMED_SOURCE_AUTHORITY_APPLIED'
  | 'FIGMA_EXPLICIT'
  | 'IMPLEMENTATION_PROPOSAL';

export interface P3PrototypeDecision {
  id: string;
  summary: string;
  classification: P3DecisionClassification;
}

export const P3_PROTOTYPE_DECISIONS: readonly P3PrototypeDecision[] = [
  { id: 'P3-DECISION-001', summary: 'Apply Human BA-confirmed black-frame visual authority (2460:2235, 2460:2312) to related red (2458:3511, 2458:3610) and brown (2458:4104) result states.', classification: 'HUMAN_BA_CONFIRMED_SOURCE_AUTHORITY_APPLIED' },
  { id: 'P3-DECISION-002', summary: 'Reuse Foundation Chuyển Vị Trí Menu entry (MENU_LOCATION_TRANSFER -> /locations/transfer).', classification: 'FIGMA_EXPLICIT' },
  { id: 'P3-DECISION-003', summary: 'Require valid destination leaf location before enabling RFID EPC scanning.', classification: 'FIGMA_EXPLICIT' },
  { id: 'P3-DECISION-004', summary: 'Support manual hierarchy selection (Phòng -> Kệ -> Ô) and QR destination selection.', classification: 'FIGMA_EXPLICIT' },
  { id: 'P3-DECISION-005', summary: 'Use one shared canonical destinationLocationId for both manual and QR selection.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-006', summary: 'Synchronize Phòng/Kệ/Ô dropdown selections automatically after confirming QR success.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-007', summary: 'Scope destination hierarchy strictly to activeWarehouseId and display real warehouse name.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-008', summary: 'Support both Global Scan (Quét chung) and Local Scan (Quét theo SKU).', classification: 'FIGMA_EXPLICIT' },
  { id: 'P3-DECISION-009', summary: 'Allow Local Scan raw capture to observe EPCs outside the selected SKU without pre-hiding them.', classification: 'FIGMA_EXPLICIT' },
  { id: 'P3-DECISION-010', summary: 'Classify Local Scan wrong-SKU EPCs as invalid (INVALID_SKU_MISMATCH: Không thuộc SKU đang quét).', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-011', summary: 'Use raw EPC scanner before post-Ghi nhận validation and SKU grouping.', classification: 'FIGMA_EXPLICIT' },
  { id: 'P3-DECISION-012', summary: 'Compute all UI counters from actual live working data instead of inconsistent static Figma numbers.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-013', summary: 'Use exclusive Mixed SKU grouping (invalidCount > 0 appears only in Quét không hợp lệ while preserving validCount).', classification: 'HUMAN_BA_CONFIRMED_SOURCE_AUTHORITY_APPLIED' },
  { id: 'P3-DECISION-014', summary: 'Remove invalid EPC scan results from working operation without mutating master EPC/SKU/inventory data.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-015', summary: 'Preserve both Updated Result Tabs (Quét hợp lệ & Quét không hợp lệ) after all errors are resolved.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-016', summary: 'Allow ACTIVE EPC with locationId = null (e.g., received via P2) to be assigned to a valid destination bin.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-017', summary: 'Preserve warehouse ownership, EPC identity, SKU, ACTIVE lifecycle, and P1/P2 history during internal location transfer.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-018', summary: 'Redistribute location-level inventory buckets without changing total warehouse inventory.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-019', summary: 'Block EPCs belonging to another warehouse or active outbound transfer (IN_TRANSIT).', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-020', summary: 'Do not apply P1 Auto-fix sai kho or LOST recovery policies in P3.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-021', summary: 'Treat EPC already at destinationLocationId as blocking non-movable in prototype.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-022', summary: 'Use deterministic shared scanning fixtures derived from live repository state.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-023', summary: 'Normalize copied confirmation wording ("nhận hàng" -> "chuyển vị trí", "Nhận SKU" -> "Nhấn SKU").', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-024', summary: 'Hide obsolete invalid warning banners once invalid EPC count reaches zero.', classification: 'IMPLEMENTATION_PROPOSAL' },
  { id: 'P3-DECISION-025', summary: 'Reset P3 workflow state after tapping Đồng ý on Success Dialog without resetting shared repository data.', classification: 'FIGMA_EXPLICIT' },
  { id: 'P3-DECISION-026', summary: 'Do not expose unauthorized visible P3 Lưu tạm, draft list, or movement history screens.', classification: 'FIGMA_EXPLICIT' },
  { id: 'P3-DECISION-027', summary: 'Use non-destructive optional hierarchy/QR metadata extension on shared Location model.', classification: 'IMPLEMENTATION_PROPOSAL' },
];

export const P3_UNRESOLVED_PRODUCTION_RULES: readonly string[] = [
  '1. Exact production location hierarchy master data.',
  '2. Actual QR code payload format and signing scheme.',
  '3. Actual mobile QR camera hardware integration and permissions.',
  '4. Location access permissions by employee role.',
  '5. Whether all warehouse leaf locations can serve as transfer destinations.',
  '6. Exact production handling of wrong-SKU EPC captured during Local Scan.',
  '7. Exact production handling of EPC already located at selected destination.',
  '8. Complete production list of eligible EPC lifecycle states for location transfer.',
  '9. Whether wrong-warehouse EPCs can ever be auto-corrected in P3.',
  '10. Whether LOST EPCs can ever be recovered through P3.',
  '11. Exact production location-level inventory ledger accounting.',
  '12. Whether an incomplete multi-SKU location operation can continue across multiple scan sessions.',
  '13. Exact production cancellation confirmation dialog copy.',
  '14. Whether internal location movement history is exposed in another module.',
  '15. Actual backend transaction concurrency control and RFID handheld SDK integration.',
];

export interface P3HumanBaUxOverrideRecord {
  overrideId: string;
  classification: 'HUMAN_BA_UX_OVERRIDE';
  introducedInVersion: string;
  appliesToScreens: readonly string[];
  canonicalTabLabels: readonly ['Chưa quét', 'Hợp lệ', 'Không hợp lệ'];
  summary: string;
  preservedInvariants: readonly string[];
}

/**
 * Phase 07 R2.2 Human BA UX Override for P3 Location Transfer (`v2.0.2`).
 * Preserves all 27 historical Figma source nodes & decisions above while documenting
 * the approved post-destination 3-tab result panel and merged Global/Local scan flow.
 */
export const P3_R22_UX_ENHANCEMENT_OVERRIDE: P3HumanBaUxOverrideRecord = {
  overrideId: 'HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0',
  classification: 'HUMAN_BA_UX_OVERRIDE',
  introducedInVersion: '2.0.2',
  appliesToScreens: [
    'LocationTransferSetupScreen',
    'LocationTransferResultScreen',
    'LocationTransferResultPanel',
    'LocationEpcDetailScreen',
    'LocationRfidScannerScreen',
  ],
  canonicalTabLabels: ['Chưa quét', 'Hợp lệ', 'Không hợp lệ'],
  summary:
    'Displays the 3-tab EPC Result Panel (Chưa quét / Hợp lệ / Không hợp lệ) immediately after selecting a valid leaf destination via Dropdown or QR; supports Global and Local RFID scan merging without duplicating EPCs or fabricating expected unscanned EPC identities.',
  preservedInvariants: [
    'Chưa quét never fabricates expected EPC codes or dumps warehouse stock.',
    'Chưa quét never blocks Hoàn thành & Chuyển when validCount > 0 and invalidCount === 0.',
    'Exclusive Mixed SKU grouping preserved (invalidCount > 0 stays in Không hợp lệ).',
    'Standardized EPC Search Bar, Sequence Badge (#01..), Raw EPC Copy, and Search-Scoped Bulk Delete Invalid EPC applied on LocationEpcDetailScreen.',
  ],
};

