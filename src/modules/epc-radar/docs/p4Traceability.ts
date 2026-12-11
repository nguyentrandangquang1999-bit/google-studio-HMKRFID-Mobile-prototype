/**
 * Phase 03B — P4 (M2-F2 Tìm kiếm EPC bằng Radar [Locations]) Source Traceability,
 * Decision Register (22 Decisions), and Known Unresolved Production Rules (15 Items).
 * All 15 Figma top-level frames carry truthful dispositions; no 29/04 visual override exists on P4.
 */

export type P4SourceDisposition =
  | 'IMPLEMENTED'
  | 'REUSED'
  | 'MERGED_VARIANT'
  | 'NORMALIZED_SOURCE_COPY'
  | 'DEFERRED_UNRESOLVED';

export type P4VerificationStatus =
  | 'LOGIC_VERIFIED'
  | 'BROWSER_NOT_RUN';

export interface P4SourceNodeRecord {
  frameId: string;
  nodeId: string;
  figmaName: string;
  size: string;
  functionalRole: string;
  disposition: P4SourceDisposition;
  implementedBy: string;
  verificationStatus: P4VerificationStatus;
  notes?: string;
}

export const P4_FIGMA_SOURCE_META = {
  fileName: 'RFID Figma cho Khang',
  fileKey: 'm9VMYDPKzomJGauf7cBuSq',
  pageName: '[V1][P4] M2-F2 Tìm kiếm EPC [Locations]',
  pageNodeId: '429:2',
  mainSectionNodeId: '438:42',
  hasUpdate2904Override: false,
  totalFrames: 15,
} as const;

export const P4_SOURCE_NODE_REGISTRY: readonly P4SourceNodeRecord[] = [
  {
    frameId: 'P4-S01',
    nodeId: '438:49',
    figmaName: 'Menu - Chuyển hàng',
    size: '392 x 852',
    functionalRole: 'REUSE_FOUNDATION_MENU',
    disposition: 'REUSED',
    implementedBy: 'HomeScreen (Foundation MENU_EPC_RADAR -> /epc/radar)',
    verificationStatus: 'LOGIC_VERIFIED',
    notes: 'Actual visible menu "Tìm kiếm EPC bằng Radar" used instead of outdated frame title.',
  },
  {
    frameId: 'P4-S02',
    nodeId: '438:76',
    figmaName: 'Khi nhấn vào menu "Tìm kiếm EPC bằng Radar"',
    size: '392 x 852',
    functionalRole: 'INITIAL_RADAR_SETUP',
    disposition: 'IMPLEMENTED',
    implementedBy: 'EpcRadarSetupScreen (NO_TARGET state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S03',
    nodeId: '438:244',
    figmaName: 'Tìm EPC-XYZ -> Enable button "Bật radar"',
    size: '392 x 852',
    functionalRole: 'TARGET_EPC_SELECTED',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'EpcRadarSetupScreen (TARGET_SELECTED state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S04',
    nodeId: '477:9',
    figmaName: 'Sau khi nhấn "Quét QR"',
    size: '392 x 882',
    functionalRole: 'QR_TARGET_EPC_SCANNER',
    disposition: 'NORMALIZED_SOURCE_COPY',
    implementedBy: 'RadarTargetQrScannerScreen',
    verificationStatus: 'BROWSER_NOT_RUN',
    notes: 'Normalized copied P3 helper copy from "vị trí đích" to "Hướng camera vào QR code EPC đích".',
  },
  {
    frameId: 'P4-S05',
    nodeId: '477:98',
    figmaName: 'Alert success khi Scanning',
    size: '419 x 50',
    functionalRole: 'TARGET_SELECTION_SUCCESS_TOAST',
    disposition: 'IMPLEMENTED',
    implementedBy: 'RadarTargetSelectionToast',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S06',
    nodeId: '477:39',
    figmaName: 'Auto filled kết quả scan lên selection "Chọn EPC đích"',
    size: '392 x 852',
    functionalRole: 'QR_TARGET_AUTO_FILLED',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'EpcRadarSetupScreen (QR auto-filled + toast, manual Bật radar required)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S07',
    nodeId: '438:302',
    figmaName: 'Khi nhấn vào bật "Bật radar"',
    size: '396 x 941',
    functionalRole: 'RADAR_SEARCHING_NO_SIGNAL',
    disposition: 'IMPLEMENTED',
    implementedBy: 'RadarSearchingScreen (NO_SIGNAL 0% state)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S08',
    nodeId: '438:404',
    figmaName: 'Tiến trình: Scanning - Cường độ: Yếu',
    size: '382 x 941',
    functionalRole: 'RADAR_WEAK_SIGNAL',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'RadarSearchingScreen (WEAK_SIGNAL 1-49%, reference 30%)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S09',
    nodeId: '438:457',
    figmaName: 'Tiến trình: Scanning - Cường độ: Mạnh',
    size: '382 x 941',
    functionalRole: 'RADAR_STRONG_SIGNAL',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'RadarSearchingScreen (STRONG_SIGNAL 50-99%, reference 80%)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S10',
    nodeId: '438:510',
    figmaName: 'Tiến trình: Scanning - Cường độ: Mạnh',
    size: '382 x 941',
    functionalRole: 'RADAR_TARGET_FOUND',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'RadarSearchingScreen (FOUND 100%, Hoàn thành, Đã tìm thấy!)',
    verificationStatus: 'BROWSER_NOT_RUN',
    notes: 'Actual visible state "Hoàn thành / 100% / Đã tìm thấy!" implemented instead of outdated frame title.',
  },
  {
    frameId: 'P4-S11',
    nodeId: '438:131',
    figmaName: 'Khi nhấn "Tìm EPC khác"',
    size: '382 x 852',
    functionalRole: 'RESET_TARGET_SELECTION',
    disposition: 'NORMALIZED_SOURCE_COPY',
    implementedBy: 'EpcRadarSetupScreen (reset initial state after Tìm EPC khác)',
    verificationStatus: 'BROWSER_NOT_RUN',
    notes: 'Normalized separator and "Quét QR" label to match primary initial setup layout (438:76).',
  },
  {
    frameId: 'P4-S12',
    nodeId: '438:563',
    figmaName: 'TH1: Lỗi EPC không tồn tại',
    size: '382 x 852',
    functionalRole: 'UNKNOWN_EPC_BLOCKING_ERROR',
    disposition: 'IMPLEMENTED',
    implementedBy: 'EpcRadarSetupScreen + RadarTargetSelector (TARGET_NOT_FOUND inline error)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S13',
    nodeId: '438:186',
    figmaName: 'TH2: Device not supported',
    size: '382 x 852',
    functionalRole: 'RADAR_DEVICE_UNSUPPORTED',
    disposition: 'IMPLEMENTED',
    implementedBy: 'EpcRadarSetupScreen + RadarUnsupportedDeviceBanner',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S14',
    nodeId: '438:621',
    figmaName: 'TH3: Lỗi không Active tại kho đang quét',
    size: '351 x 359',
    functionalRole: 'TARGET_NOT_ACTIVE_AT_CURRENT_WAREHOUSE_WARNING',
    disposition: 'IMPLEMENTED',
    implementedBy: 'RadarTargetWarningDialog',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
  {
    frameId: 'P4-S15',
    nodeId: '438:352',
    figmaName: 'Khi nhấn vào bật "Vẫn tìm"',
    size: '382 x 941',
    functionalRole: 'RADAR_SEARCHING_WITH_WARNING',
    disposition: 'MERGED_VARIANT',
    implementedBy: 'RadarSearchingScreen (warningMode yellow target panel preserved across all signal bands)',
    verificationStatus: 'BROWSER_NOT_RUN',
  },
];

export type P4DecisionClassification =
  | 'FIGMA_EXPLICIT'
  | 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY'
  | 'IMPLEMENTATION_PROPOSAL'
  | 'NORMALIZED_COPY';

export interface P4PrototypeDecision {
  id: string;
  classification: P4DecisionClassification;
  summary: string;
}

export const P4_PROTOTYPE_DECISIONS: readonly P4PrototypeDecision[] = [
  {
    id: 'P4-DECISION-001',
    classification: 'FIGMA_EXPLICIT',
    summary: 'Reuse existing Foundation Radar menu (MENU_EPC_RADAR) and entry route (/epc/radar).',
  },
  {
    id: 'P4-DECISION-002',
    classification: 'FIGMA_EXPLICIT',
    summary: 'Use current P4 Figma frames directly; no 29/04 visual override exists on this page.',
  },
  {
    id: 'P4-DECISION-003',
    classification: 'IMPLEMENTATION_PROPOSAL',
    summary: 'Treat green/black outer Figma frame borders as canvas annotations and never render them.',
  },
  {
    id: 'P4-DECISION-004',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    summary: 'Manual input, dropdown selection, and QR scan resolve the same canonical target EPC identity.',
  },
  {
    id: 'P4-DECISION-005',
    classification: 'NORMALIZED_COPY',
    summary: 'Use "Quét QR" consistently across all setup states instead of legacy "Quét EPC" variants.',
  },
  {
    id: 'P4-DECISION-006',
    classification: 'NORMALIZED_COPY',
    summary: 'Normalize copied P3 QR helper text from "vị trí đích" to "Hướng camera vào QR code EPC đích".',
  },
  {
    id: 'P4-DECISION-007',
    classification: 'FIGMA_EXPLICIT',
    summary: 'Unknown EPC is a blocking error (TARGET_NOT_FOUND); cannot bypass via Vẫn tìm.',
  },
  {
    id: 'P4-DECISION-008',
    classification: 'FIGMA_EXPLICIT',
    summary: 'Unsupported device capability disables all P4 search/activation controls while keeping Back active.',
  },
  {
    id: 'P4-DECISION-009',
    classification: 'FIGMA_EXPLICIT',
    summary: 'Known EPC not ACTIVE at activeWarehouseId triggers non-blocking warning allowing Vẫn tìm.',
  },
  {
    id: 'P4-DECISION-010',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    summary: 'Search across the complete shared EPC master dataset instead of active-warehouse-only records.',
  },
  {
    id: 'P4-DECISION-011',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    summary: 'P4 is strictly read-only and never mutates EPCs, locations, inventory, or P1/P2/P3 documents.',
  },
  {
    id: 'P4-DECISION-012',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    summary: 'Display actual canonical target EPC identities rather than hardcoded Figma sample codes.',
  },
  {
    id: 'P4-DECISION-013',
    classification: 'IMPLEMENTATION_PROPOSAL',
    summary: 'Normalize 0/30/80/100 examples into bands: 0=NO_SIGNAL, 1-49=WEAK, 50-99=STRONG, 100=FOUND.',
  },
  {
    id: 'P4-DECISION-014',
    classification: 'IMPLEMENTATION_PROPOSAL',
    summary: 'Radar sweep animation communicates active searching and does not represent real bearing or distance.',
  },
  {
    id: 'P4-DECISION-015',
    classification: 'IMPLEMENTATION_PROPOSAL',
    summary: 'Use deterministic signal scenarios and Web Audio API synthesized beeps with truthful fallback.',
  },
  {
    id: 'P4-DECISION-016',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    summary: 'Repeated measurements of the same target EPC update live signal strength without quantity-scan deduplication.',
  },
  {
    id: 'P4-DECISION-017',
    classification: 'IMPLEMENTATION_PROPOSAL',
    summary: 'Dừng tìm stops acquisition/audio immediately and returns to Setup retaining the selected target EPC.',
  },
  {
    id: 'P4-DECISION-018',
    classification: 'FIGMA_EXPLICIT',
    summary: 'Tìm EPC khác stops search/audio and clears target EPC, warning acceptance, and prior signal state.',
  },
  {
    id: 'P4-DECISION-019',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    summary: 'Reaching 100% FOUND is a Radar session outcome only and never reactivates or relocates an EPC.',
  },
  {
    id: 'P4-DECISION-020',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    summary: 'Warning acceptance (Vẫn tìm) applies only to the current search session and is re-evaluated on restart.',
  },
  {
    id: 'P4-DECISION-021',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    summary: 'Consume actual P1/P2/P3 shared EPC and Location state directly without duplicating repositories.',
  },
  {
    id: 'P4-DECISION-022',
    classification: 'IMPLEMENTATION_PROPOSAL',
    summary: 'Use Inter semibold/bold and local Lucide/emoji symbols where original Figma Arimo/static assets are absent.',
  },
];

export const P4_UNRESOLVED_PRODUCTION_RULES: readonly string[] = [
  'Actual RFID handheld hardware models supported for Radar mode.',
  'Production hardware capability detection protocol.',
  'Production RFID Radar SDK connection and session handshake.',
  'Real RSSI-to-percentage signal normalization formula.',
  'Authoritative production RSSI thresholds for Weak and Strong bands.',
  'Authoritative production threshold or physical confirmation for Found state.',
  'Whether production Found requires separate operator confirmation.',
  'Exact production beep frequencies, gain curve, and cadence timing.',
  'Authoritative production EPC QR payload encoding standard.',
  'Production pagination/server-side behavior for manual EPC dropdown search.',
  'Authoritative production navigation behavior after Dừng tìm (in-place stopped view vs Setup).',
  'Production Radar timeout or Bluetooth/handheld disconnection recovery policy.',
  'Role/permission matrix for searching EPCs owned by other warehouses.',
  'Whether production Radar search sessions are persisted for audit history.',
  'Whether downstream modules (e.g. Stocktake or Disposal) consume Radar detection events.',
];
