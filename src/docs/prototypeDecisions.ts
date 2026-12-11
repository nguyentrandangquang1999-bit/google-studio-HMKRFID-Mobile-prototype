import { SourceClassification } from './sourceRegistry';

export interface PrototypeDecisionRecord {
  id: string;
  summary: string;
  supportingSources: string[];
  classification: SourceClassification;
}

export const PROTOTYPE_DECISION_REGISTER: PrototypeDecisionRecord[] = [
  {
    id: 'DECISION-001',
    summary: 'Use Updated Main Menu visual language across both Warehouse States.',
    supportingSources: ['2904:411'],
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
  },
  {
    id: 'DECISION-002',
    summary: 'Use 9 menu items from latest Foundation reference across all states.',
    supportingSources: ['2904:411'],
    classification: SourceClassification.FIGMA_EXPLICIT_WITH_NORMALIZATION,
  },
  {
    id: 'DECISION-003',
    summary: 'Disable warehouse-dependent interactions until warehouse selected.',
    supportingSources: ['706:3030', '1710:3'],
    classification: SourceClassification.FIGMA_INFERRED,
  },
  {
    id: 'DECISION-004',
    summary: 'Use Kho A (WH-A) and Kho B (WH-B) as mock warehouses.',
    supportingSources: ['1710:129', '2904:411'],
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
  },
  {
    id: 'DECISION-005',
    summary:
      'Normalize selected helper text to "Phiên làm việc đã chọn: {warehouseName}".',
    supportingSources: ['1710:129'],
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
  },
  {
    id: 'DECISION-006',
    summary: 'Display actual selected warehouse inside dropdown.',
    supportingSources: ['1710:129'],
    classification: SourceClassification.FIGMA_EXPLICIT_WITH_NORMALIZATION,
  },
  {
    id: 'DECISION-007',
    summary:
      'Preserve EPC History Menu item in Main Menu but do not implement its business functionality.',
    supportingSources: ['2904:411'],
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
  },
  {
    id: 'DECISION-008',
    summary:
      'Retain P6 Submenu item (Yêu cầu điều chỉnh) as disabled because source Page P6 is marked CANCEL.',
    supportingSources: ['2885:84', 'Page P6'],
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
  },
  {
    id: 'DECISION-009',
    summary:
      'Keep P10 Receiving (/receiving-documents) distinct from P2 Transfer Receiving (/transfers/inbound).',
    supportingSources: ['1710:262', '2458:586', 'Page P2', 'Page P10'],
    classification: SourceClassification.FIGMA_EXPLICIT,
  },
  {
    id: 'DECISION-010',
    summary: 'Use shared domain repository and scanner service contracts.',
    supportingSources: [],
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
  },
  {
    id: 'DECISION-011',
    summary:
      'Use local equivalent Lucide outline icons where original Figma SVG assets are unavailable.',
    supportingSources: ['2904:411', '1710:262', '2885:84'],
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
  },
  {
    id: 'DECISION-012',
    summary:
      'Use deterministic mocked data and versioned local persistence (hmk-rfid-prototype:v1:domain).',
    supportingSources: [],
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
  },
  {
    id: 'DECISION-013',
    summary:
      'Implement case-insensitive and Vietnamese diacritic-insensitive Menu Search.',
    supportingSources: ['2904:411'],
    classification: SourceClassification.IMPLEMENTATION_PROPOSAL,
  },
];

export const UNRESOLVED_SOURCE_QUESTIONS: string[] = [
  '1. Production warehouse permission model.',
  '2. Allowed warehouse list per account.',
  '3. Warehouse-specific menu permissions.',
  '4. Warehouse switching with unsaved business drafts (extension point canSwitchWarehouse() provided).',
  '5. Production authentication.',
  '6. Actual RFID hardware protocol.',
  '7. Actual QR camera integration.',
  '8. Production EPC lifecycle transitions.',
  '9. EPC assignment and ownership rules.',
  '10. Production inventory mutation rules.',
  '11. Exact business document state machines.',
  '12. Exact business validation rules of P1–P10.',
  '13. P6 cancellation business disposition beyond source marker.',
  '14. Full EPC History feature.',
  '15. EPC Job Monitoring feature.',
];
