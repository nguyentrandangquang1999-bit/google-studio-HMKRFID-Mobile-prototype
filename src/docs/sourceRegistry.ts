/**
 * Source Traceability Registry — Phase 01 Master App Foundation
 * Maps Foundation frames and screens back to authoritative Figma nodes in
 * "RFID Figma cho Khang" (File key: m9VMYDPKzomJGauf7cBuSq).
 */

export enum SourceClassification {
  FIGMA_EXPLICIT = 'FIGMA_EXPLICIT',
  FIGMA_EXPLICIT_WITH_NORMALIZATION = 'FIGMA_EXPLICIT_WITH_NORMALIZATION',
  FIGMA_INFERRED = 'FIGMA_INFERRED',
  IMPLEMENTATION_PROPOSAL = 'IMPLEMENTATION_PROPOSAL',
  UNRESOLVED = 'UNRESOLVED',
}

export interface FigmaSourceNodeRecord {
  registryId: string;
  pageName: string;
  nodeId: string;
  frameName: string;
  dimensions: { width: number; height: number };
  authorityRole: string;
}

export interface ScreenSourceMapping {
  screenId: string;
  routePath: string;
  sourcePageName: string;
  visualSourceNodeId: string | null;
  behaviorReferenceNodeIds: string[];
  implementationPhase: string;
  classification: SourceClassification;
  notes: string;
}

export const FIGMA_FILE_METADATA = {
  fileName: 'RFID Figma cho Khang',
  fileKey: 'm9VMYDPKzomJGauf7cBuSq',
  figmaUrl: 'https://www.figma.com/design/m9VMYDPKzomJGauf7cBuSq/RFID-Figma-cho-Khang',
} as const;

export const FOUNDATION_SOURCE_NODES: FigmaSourceNodeRecord[] = [
  {
    registryId: 'FOUNDATION-S01',
    pageName: 'Kho tương ứng & Menu Lists',
    nodeId: '706:3030',
    frameName: 'Trước khi chọn',
    dimensions: { width: 440, height: 1002 },
    authorityRole: 'Evidence for Warehouse Unselected State',
  },
  {
    registryId: 'FOUNDATION-S02',
    pageName: 'Kho tương ứng & Menu Lists',
    nodeId: '2904:411',
    frameName: 'Update List (Menu Truy vết Lịch sử EPC)',
    dimensions: { width: 439, height: 1095 },
    authorityRole: 'Visual Authority for Main Menu (Updated Design, 9 items)',
  },
  {
    registryId: 'FOUNDATION-REF01',
    pageName: 'P10',
    nodeId: '1710:3',
    frameName: 'Trước khi chọn',
    dimensions: { width: 440, height: 1002 },
    authorityRole: 'Supporting evidence for Warehouse Unselected State',
  },
  {
    registryId: 'FOUNDATION-REF02',
    pageName: 'P10',
    nodeId: '1710:129',
    frameName: 'Sau khi chọn',
    dimensions: { width: 440, height: 1002 },
    authorityRole:
      'Evidence for Warehouse Selected State, visible selected dropdown value, and normalized session helper text',
  },
  {
    registryId: 'FOUNDATION-S03',
    pageName: 'P10',
    nodeId: '1710:262',
    frameName: 'Khi nhấn vào menu "Packing List" && "Nhập hàng"',
    dimensions: { width: 392, height: 852 },
    authorityRole: 'Visual Authority for Packing List & Nhập hàng Submenu',
  },
  {
    registryId: 'FOUNDATION-S04',
    pageName: 'P7',
    nodeId: '2885:84',
    frameName: 'Khi nhấn vào menu "Xử lý chênh lệch"',
    dimensions: { width: 392, height: 852 },
    authorityRole: 'Visual Authority for Xử lý Chênh lệch Submenu',
  },
];

export const SCREEN_SOURCE_TRACEABILITY: ScreenSourceMapping[] = [
  {
    screenId: 'FOUNDATION-HOME',
    routePath: '/',
    sourcePageName: 'Kho tương ứng & Menu Lists',
    visualSourceNodeId: '2904:411',
    behaviorReferenceNodeIds: ['706:3030', '1710:3', '1710:129'],
    implementationPhase: 'PHASE_01',
    classification: SourceClassification.FIGMA_EXPLICIT_WITH_NORMALIZATION,
    notes:
      'Uses Updated Design (2904:411) across both Unselected and Selected warehouse states, displaying selected warehouse name in dropdown and normalized session helper text per 1710:129.',
  },
  {
    screenId: 'FOUNDATION-PACKING-RECEIVING',
    routePath: '/packing-receiving',
    sourcePageName: 'P10',
    visualSourceNodeId: '1710:262',
    behaviorReferenceNodeIds: ['1710:262'],
    implementationPhase: 'PHASE_01',
    classification: SourceClassification.FIGMA_EXPLICIT,
    notes:
      'Renders Packing List (orange clipboard icon) and Nhập hàng (red trash outline icon preserved for source fidelity) leading to distinct P10 routes.',
  },
  {
    screenId: 'FOUNDATION-DISCREPANCY',
    routePath: '/discrepancy',
    sourcePageName: 'P7',
    visualSourceNodeId: '2885:84',
    behaviorReferenceNodeIds: ['2885:84'],
    implementationPhase: 'PHASE_01',
    classification: SourceClassification.FIGMA_EXPLICIT_WITH_NORMALIZATION,
    notes:
      'Renders Yêu cầu điều chỉnh (disabled due to P6 CANCEL disposition) and Xuất hủy EPC (navigable to /epc-disposals).',
  },
  {
    screenId: 'SHARED-MODULE-PLACEHOLDER',
    routePath: '*',
    sourcePageName: 'Foundation Shared Architecture',
    visualSourceNodeId: null,
    behaviorReferenceNodeIds: [],
    implementationPhase: 'PHASE_01',
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
    notes:
      'Truthful neutral placeholder destination for PENDING_MODULE and OUT_OF_SCOPE routes prior to incremental phase delivery.',
  },
];
