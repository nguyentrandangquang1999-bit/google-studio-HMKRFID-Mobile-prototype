/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Figma Source Registry (16 Top-Level Frames), 36 Prototype Decisions,
 * 18 Unresolved Production Rules, Business Rule Register & Source Coverage Matrix.
 */

export const P7_FIGMA_SOURCE_META = {
  figmaFileName: 'RFID Figma cho Khang',
  fileKey: 'm9VMYDPKzomJGauf7cBuSq',
  pageName: '[v1] [P7] M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)',
  pageNodeId: '429:5',
  sectionNodeId: '2885:2',
  sectionTitle: '[02/06 REMASTERED] M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)',
  sourceAuthority: '02/06 REMASTERED',
  hasUpdate2904Override: false,
  frameCount: 16,
  targetVersion: '1.6.1',
} as const;

export interface P7SourceNodeEntry {
  sourceId: string;
  nodeId: string;
  frameName: string;
  mappedRoute: string;
  mappedComponent: string;
  notes: string;
}

export const P7_SOURCE_NODE_REGISTRY: readonly P7SourceNodeEntry[] = [
  {
    sourceId: 'P7-S01',
    nodeId: '2885:56',
    frameName: 'Menu chính -> Xử lý Chênh lệch Entry',
    mappedRoute: '/',
    mappedComponent: 'HomeScreen',
    notes: 'Preserved Foundation main menu entry to /discrepancy.',
  },
  {
    sourceId: 'P7-S02',
    nodeId: '2885:84',
    frameName: 'Submenu Xử lý Chênh lệch (P6 Disabled + P7 Active)',
    mappedRoute: '/discrepancy',
    mappedComponent: 'DiscrepancySubmenuScreen',
    notes: 'Preserved Foundation submenu with P6 DISABLED_CANCELLED and P7 active.',
  },
  {
    sourceId: 'P7-S03',
    nodeId: '2885:390',
    frameName: 'Danh sách Phiếu Xuất huỷ',
    mappedRoute: '/epc-disposals',
    mappedComponent: 'EpcDisposalListScreen',
    notes: 'Warehouse-scoped list, documentCode search only (no filter/tabs), speed-dial FAB.',
  },
  {
    sourceId: 'P7-S04',
    nodeId: '2885:5',
    frameName: 'Tạo Yêu cầu Xuất Hủy EPC (Initial Empty Setup)',
    mappedRoute: '/epc-disposals/create',
    mappedComponent: 'DisposalCreateScreen',
    notes: 'Optional reason selector, always-enabled Quét EPC button, disabled Hoàn thành.',
  },
  {
    sourceId: 'P7-S05',
    nodeId: '2885:124',
    frameName: 'Quét EPC (Xuất hủy) — Ready / Idle',
    mappedRoute: '/epc-disposals/scanner',
    mappedComponent: 'DisposalScannerScreen',
    notes: 'Shared ScanSimulationService IDLE state with Bắt đầu Quét button.',
  },
  {
    sourceId: 'P7-S06',
    nodeId: '2885:169',
    frameName: 'Quét EPC (Xuất hủy) — Active Scanning',
    mappedRoute: '/epc-disposals/scanner',
    mappedComponent: 'DisposalScannerScreen',
    notes: 'Active scanning with spinner, Dừng Quét button, live classified EPC rows.',
  },
  {
    sourceId: 'P7-S07',
    nodeId: '2885:271',
    frameName: 'Quét EPC (Xuất hủy) — Paused with Mixed Valid/Invalid EPCs',
    mappedRoute: '/epc-disposals/scanner',
    mappedComponent: 'DisposalScannerScreen',
    notes: 'Paused state with Tiếp tục Quét and enabled Ghi nhận ({validCount} EPC).',
  },
  {
    sourceId: 'P7-S08',
    nodeId: '2885:376',
    frameName: 'Valid-Only Recording Warning Dialog (Lưu ý!)',
    mappedRoute: '/epc-disposals/scanner',
    mappedComponent: 'ValidOnlyRecordingDialog',
    notes: 'Shown on Ghi nhận when batch mixes valid and invalid EPCs.',
  },
  {
    sourceId: 'P7-S09',
    nodeId: '2885:478',
    frameName: 'Chi tiết Phiếu Tạm — Chưa chọn lý do (Hoàn thành Disabled)',
    mappedRoute: '/epc-disposals/detail',
    mappedComponent: 'DisposalDocumentDetailScreen',
    notes: 'Persisted DRAFT without reason; grouped SKU cards; Hoàn thành disabled.',
  },
  {
    sourceId: 'P7-S10',
    nodeId: '2885:574',
    frameName: 'Chi tiết Phiếu Tạm — Đã chọn lý do (Hoàn thành Enabled)',
    mappedRoute: '/epc-disposals/detail',
    mappedComponent: 'DisposalDocumentDetailScreen',
    notes: 'Persisted DRAFT with valid reason & live-valid EPCs; green Hoàn thành CTA.',
  },
  {
    sourceId: 'P7-S11',
    nodeId: '2892:15',
    frameName: 'Lý do xuất hủy Khác — Nhập lý do cụ thể & Lưu',
    mappedRoute: '/epc-disposals/create | /epc-disposals/detail',
    mappedComponent: 'DisposalReasonSelector',
    notes: 'Conditional custom reason input + explicit Lưu commit; rejects blank input.',
  },
  {
    sourceId: 'P7-S12',
    nodeId: '2885:754',
    frameName: 'Danh sách EPC theo SKU (Draft Editable with Trash / Completed Read-Only)',
    mappedRoute: '/epc-disposals/epc-detail',
    mappedComponent: 'DisposalEpcDetailScreen',
    notes: 'Per-SKU EPC inspection; red Trash removes from draft only; hidden when COMPLETED.',
  },
  {
    sourceId: 'P7-S13',
    nodeId: '2885:850',
    frameName: 'Dialog Xác nhận hủy EPC',
    mappedRoute: '/epc-disposals/detail',
    mappedComponent: 'DisposalConfirmationDialog',
    notes: 'Irreversible confirmation with actual count, reasonDisplay, and impact notes.',
  },
  {
    sourceId: 'P7-S14',
    nodeId: '2885:832',
    frameName: 'Dialog Đang xử lý...',
    mappedRoute: '/epc-disposals/detail',
    mappedComponent: 'DisposalLoadingDialog',
    notes: 'Blocks duplicate submissions while atomic disposal commit executes.',
  },
  {
    sourceId: 'P7-S15',
    nodeId: '2885:838',
    frameName: 'Dialog Hoàn thành xuất huỷ!',
    mappedRoute: '/epc-disposals/detail',
    mappedComponent: 'DisposalSuccessDialog',
    notes: 'Displays actual completed document code; Đồng ý dismisses dialog and stays on 2885:670 read-only detail (Header Back returns to list).',
  },
  {
    sourceId: 'P7-S16',
    nodeId: '2885:670',
    frameName: 'Chi tiết Phiếu Hoàn thành (Read-Only)',
    mappedRoute: '/epc-disposals/detail',
    mappedComponent: 'DisposalDocumentDetailScreen',
    notes: 'Immutable read-only view; no reason selector, no Hoàn thành CTA, no Trash icons.',
  },
] as const;

export type P7DecisionClassification =
  | 'SOURCE_GROUNDED'
  | 'PROTOTYPE_EXPLICIT'
  | 'INTEGRATION_INVARIANT'
  | 'UNRESOLVED_PRODUCTION_RULE';

export interface P7PrototypeDecision {
  id: string;
  classification: P7DecisionClassification;
  topic: string;
  decision: string;
}

export const P7_PROTOTYPE_DECISIONS: readonly P7PrototypeDecision[] = [
  {
    id: 'P7-DECISION-001',
    classification: 'SOURCE_GROUNDED',
    topic: 'Source Authority',
    decision: 'Use 02/06 REMASTERED P7 frames exclusively; do NOT apply 29/04 grouped scan result overrides.',
  },
  {
    id: 'P7-DECISION-002',
    classification: 'SOURCE_GROUNDED',
    topic: 'Annotation Filtering',
    decision: 'Never render Figma red/orange/black annotation callout boxes or borders in app UI.',
  },
  {
    id: 'P7-DECISION-003',
    classification: 'SOURCE_GROUNDED',
    topic: 'RFID-Only Scope',
    decision: 'P7 supports RFID EPC disposal exclusively; Non-RFID SKU lines are out of scope and rejected.',
  },
  {
    id: 'P7-DECISION-004',
    classification: 'SOURCE_GROUNDED',
    topic: 'Two-Boundary Workflow',
    decision: 'Boundary 1 (Ghi nhận) persists DRAFT without EPC/inventory mutation; Boundary 2 (Hoàn thành) commits atomic irreversible disposal.',
  },
  {
    id: 'P7-DECISION-005',
    classification: 'SOURCE_GROUNDED',
    topic: 'Reason Optionality Before Scan',
    decision: 'Operators may enter scanner and create a DRAFT without selecting a reason; reason is strictly mandatory before Hoàn thành.',
  },
  {
    id: 'P7-DECISION-006',
    classification: 'PROTOTYPE_EXPLICIT',
    topic: 'Bounded Reason Catalog',
    decision: 'Reason dropdown provides DAMAGED (Hư hỏng), STOLEN (Mất cắp), EXPIRED (Hết hạn), and OTHER (Khác).',
  },
  {
    id: 'P7-DECISION-007',
    classification: 'SOURCE_GROUNDED',
    topic: 'Custom OTHER Reason Validation',
    decision: 'Selecting Khác requires non-empty text explicitly saved via Lưu; formatted as "Khác — {savedCustomReason}"; blank save blocked.',
  },
  {
    id: 'P7-DECISION-008',
    classification: 'PROTOTYPE_EXPLICIT',
    topic: 'No Figma Placeholder Prepopulation',
    decision: 'Custom reason input initializes empty (never prepopulates illustrative text such as "Xin chào").',
  },
  {
    id: 'P7-DECISION-009',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Active Current & Other Warehouse Eligibility',
    decision: 'ACTIVE EPCs in current or other valid warehouses are accepted for disposal; contradictory Figma sample "Đã Active tại Kho hiện tại" is explicitly rejected.',
  },
  {
    id: 'P7-DECISION-010',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'LOST EPC Eligibility',
    decision: 'LOST EPCs are accepted for disposal without reactivating them and with 0 available inventory deduction.',
  },
  {
    id: 'P7-DECISION-011',
    classification: 'SOURCE_GROUNDED',
    topic: 'SOLD EPC Rejection',
    decision: 'SOLD EPCs are rejected live during scan with validationReason "Đã bán".',
  },
  {
    id: 'P7-DECISION-012',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'IN_TRANSIT & Active Transfer Rejection',
    decision: 'EPCs in IN_TRANSIT or attached to any activeTransferId are strictly rejected.',
  },
  {
    id: 'P7-DECISION-013',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Already DISPOSED Rejection',
    decision: 'EPCs already in DISPOSED lifecycle state are rejected with "EPC đã xuất hủy" and cannot be disposed twice.',
  },
  {
    id: 'P7-DECISION-014',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Unknown / Non-RFID / Unsupported Lifecycle Rejection',
    decision: 'Unknown codes, missing/non-RFID SKU records, and unsupported lifecycles are rejected with clear Vietnamese reasons.',
  },
  {
    id: 'P7-DECISION-015',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Scanner Batch Deduplication',
    decision: 'Repeated reads of the same EPC within a scan session are deduplicated by both normalized epcCode and canonical epcId.',
  },
  {
    id: 'P7-DECISION-016',
    classification: 'SOURCE_GROUNDED',
    topic: 'Valid-Only Recording Dialog Trigger',
    decision: 'All-valid batch creates draft directly; mixed batch opens 2885:376 warning dialog; 0-valid disables Ghi nhận and never creates empty draft.',
  },
  {
    id: 'P7-DECISION-017',
    classification: 'PROTOTYPE_EXPLICIT',
    topic: 'Document Code Allocation',
    decision: 'Persisted drafts allocate sequential PXH-001, PXH-002... codes across SharedDomainDataset.disposalDocuments.',
  },
  {
    id: 'P7-DECISION-018',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Recording Idempotency & Live Drift Guard',
    decision: 'Ghi nhận re-checks live EPC eligibility inside the repository transaction and uses recordingRequestId idempotency to prevent duplicate drafts.',
  },
  {
    id: 'P7-DECISION-019',
    classification: 'SOURCE_GROUNDED',
    topic: 'Warehouse Scoping of Disposal List',
    decision: 'Danh sách Phiếu Xuất huỷ displays only documents whose creating warehouseId matches activeWarehouse.id.',
  },
  {
    id: 'P7-DECISION-020',
    classification: 'SOURCE_GROUNDED',
    topic: 'List Search Only (No Filter/Tabs)',
    decision: 'List screen provides documentCode search only (46px input) matching 2885:390, with no status tabs or filter sheet.',
  },
  {
    id: 'P7-DECISION-021',
    classification: 'PROTOTYPE_EXPLICIT',
    topic: 'Create Setup Does Not Persist Empty Draft',
    decision: 'Tapping FAB -> Tạo phiếu xuất huỷ opens DisposalCreateScreen without inserting a DRAFT document until Ghi nhận succeeds.',
  },
  {
    id: 'P7-DECISION-022',
    classification: 'SOURCE_GROUNDED',
    topic: 'Grouped SKU Aggregation',
    decision: 'Draft and Completed detail screens group accepted EPC lines by canonical SKU across originating warehouses.',
  },
  {
    id: 'P7-DECISION-023',
    classification: 'SOURCE_GROUNDED',
    topic: 'Draft EPC Removal Scope',
    decision: 'Red Trash button in 2885:754 removes the EPC from draft acceptedEpcLines only and never alters EPC Master or inventory.',
  },
  {
    id: 'P7-DECISION-024',
    classification: 'PROTOTYPE_EXPLICIT',
    topic: 'Empty Draft After Removal',
    decision: 'Removing the last EPC from a DRAFT keeps the persisted draft inspectable but disables Hoàn thành with a clear empty-draft notice.',
  },
  {
    id: 'P7-DECISION-025',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Live Draft Revalidation Before Completion',
    decision: 'Every DRAFT EPC is revalidated against live EPC Master prior to enabling Hoàn thành and again inside the atomic commit transaction.',
  },
  {
    id: 'P7-DECISION-026',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Reviewed State Signature Drift Guard',
    decision: 'stateSignature binds to document identity, reason/customReason, EPC set, live lifecycle/warehouse/location/SKU, and exact stock deduction plan; stale confirmation or omitted signature after material EPC drift aborts cleanly for renewed review.',
  },
  {
    id: 'P7-DECISION-027',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Exact Owner-Bucket Inventory Deduction for ACTIVE EPCs',
    decision: 'Each ACTIVE EPC deducts 1 from its exact current (warehouseId, locationId ?? null, skuId) bucket; no cross-warehouse arbitrary deduction, no hidden transfer, no negative stock.',
  },
  {
    id: 'P7-DECISION-028',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Zero Available Deduction for LOST EPCs',
    decision: 'Each LOST EPC transitions to DISPOSED with inventoryDeduction = 0, never double-deducting or reactivating stock.',
  },
  {
    id: 'P7-DECISION-029',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Terminal DISPOSED EPC Master Transition',
    decision: 'On COMPLETED, EPC transitions to lifecycleState = DISPOSED, warehouseId = null, locationId = null, activeTransferId = null, retaining id, epcCode, skuId, and lastKnownSourceWarehouseId.',
  },
  {
    id: 'P7-DECISION-030',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Atomic All-Or-Nothing Rollback & Idempotency',
    decision: 'Inventory integrity failure, simulated commit error, or storage persistence failure rolls back 100% of in-memory and persisted mutations with zero subscriber notifications; repeated completion calls on COMPLETED return alreadyCompleted with zero mutations.',
  },
  {
    id: 'P7-DECISION-031',
    classification: 'SOURCE_GROUNDED',
    topic: 'Completed Document Immutability',
    decision: 'COMPLETED documents hide reason selector, Hoàn thành CTA, and Trash buttons; display frozen finalDisposalEvidence and original createdAt.',
  },
  {
    id: 'P7-DECISION-032',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Cross-Module P1/P2/P3 DISPOSED Guards',
    decision: 'P1 Outbound Transfer, P2 Transfer Receiving, and P3 Location Transfer explicitly reject DISPOSED EPCs with "EPC đã xuất hủy".',
  },
  {
    id: 'P7-DECISION-033',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Cross-Module P4 Radar Read-Only DISPOSED Warning',
    decision: 'P4 Radar recognizes DISPOSED EPCs as non-active, warns operator, and allows read-only "Vẫn tìm" without altering EPC state.',
  },
  {
    id: 'P7-DECISION-034',
    classification: 'INTEGRATION_INVARIANT',
    topic: 'Cross-Module P5 Stocktake DISPOSED Handling',
    decision: 'P5 excludes DISPOSED EPCs from new snapshots, flags scanned DISPOSED EPCs, emits STALE_SNAPSHOT_REVIEW for open drafts, and never mutates completed snapshots.',
  },
  {
    id: 'P7-DECISION-035',
    classification: 'PROTOTYPE_EXPLICIT',
    topic: 'Navigation Guards for Pending Scan & Unsaved Custom Reason',
    decision: 'Global AppRouter navigation guard protects active scan captures (P7_PENDING_SCAN_ATTEMPT) and unsaved Khác reason edits (P7_UNSAVED_CUSTOM_REASON).',
  },
  {
    id: 'P7-DECISION-036',
    classification: 'UNRESOLVED_PRODUCTION_RULE',
    topic: 'Production Approval, Reason Master & Accounting Ledger',
    decision: 'Multi-level disposal approval, ERP accounting posting, deletion of drafts, and backend concurrency locking are tracked in P7_UNRESOLVED_PRODUCTION_RULES.',
  },
] as const;

export interface P7UnresolvedProductionRule {
  id: string;
  area: string;
  question: string;
  prototypeAssumption: string;
}

export const P7_UNRESOLVED_PRODUCTION_RULES: readonly P7UnresolvedProductionRule[] =
  [
    {
      id: 'P7-UPR-001',
      area: 'Reason Master Data',
      question: 'Should disposal reasons be loaded dynamically from ERP master data with active/inactive flags?',
      prototypeAssumption: 'Fixed 4-option catalog (Hư hỏng, Mất cắp, Hết hạn, Khác) grounded in Figma.',
    },
    {
      id: 'P7-UPR-002',
      area: 'Role-Based Permissions',
      question: 'Which warehouse roles can create drafts vs. finalize irreversible disposal?',
      prototypeAssumption: 'Single authenticated prototype operator can create and complete.',
    },
    {
      id: 'P7-UPR-003',
      area: 'Cross-Warehouse Disposal Authority',
      question: 'Does disposing an ACTIVE EPC owned by another warehouse require remote manager approval or an inter-branch accounting entry?',
      prototypeAssumption: 'Allowed directly with confirmation notice; deducts from exact owning warehouse bucket without hidden transfer.',
    },
    {
      id: 'P7-UPR-004',
      area: 'Draft Deletion & Expiry',
      question: 'Can users delete an unwanted or empty DRAFT disposal document, or do drafts auto-expire?',
      prototypeAssumption: 'Drafts remain persisted and inspectable; empty drafts cannot be completed.',
    },
    {
      id: 'P7-UPR-005',
      area: 'Append Additional Scans to Existing Draft',
      question: 'Should operators be able to reopen a DRAFT and scan additional EPCs into it?',
      prototypeAssumption: 'Not present in 02/06 Remastered Figma; drafts support reason edit and EPC removal.',
    },
    {
      id: 'P7-UPR-006',
      area: 'Cross-Draft Exclusive Lock',
      question: 'Should an EPC inside one open DRAFT disposal document be locked from appearing in a second concurrent DRAFT?',
      prototypeAssumption: 'Revalidated live on completion; once the first completes, the second draft blocks completion and asks to remove the now-DISPOSED EPC.',
    },
    {
      id: 'P7-UPR-007',
      area: 'Other Non-Active Lifecycle States',
      question: 'How should future lifecycles (e.g., INACTIVE, QUARANTINED, RETURNED) be treated in P7?',
      prototypeAssumption: 'Explicitly rejected under INVALID_UNSUPPORTED_LIFECYCLE until specified.',
    },
    {
      id: 'P7-UPR-008',
      area: 'ERP Financial Write-Off Integration',
      question: 'What GL accounts and cost valuation rules apply to DAMAGED vs STOLEN vs EXPIRED vs LOST disposals?',
      prototypeAssumption: 'Records immutable finalDisposalEvidence with previousLifecycle and inventoryDeduction.',
    },
    {
      id: 'P7-UPR-009',
      area: 'Photo / Evidence Attachment',
      question: 'Is photo proof of damaged goods mandatory before Hoàn thành in production?',
      prototypeAssumption: 'Not modeled in 02/06 Remastered Figma; omitted from prototype.',
    },
    {
      id: 'P7-UPR-010',
      area: 'Maximum Batch Size & Pagination',
      question: 'What is the maximum EPC count per disposal document and server pagination size for the list?',
      prototypeAssumption: 'Unbounded local array scoped by active warehouse.',
    },
    {
      id: 'P7-UPR-011',
      area: 'Offline Queue & Sync Conflict',
      question: 'Should P7 allow offline draft creation or require online connection for live EPC validation?',
      prototypeAssumption: 'Synchronous local repository validation and localStorage persistence.',
    },
    {
      id: 'P7-UPR-012',
      area: 'Document Numbering Format & Sequence Scope',
      question: 'Is PXH numbering global or per-warehouse/per-year in production backend?',
      prototypeAssumption: 'Global sequential PXH-001, PXH-002... across repository.',
    },
    {
      id: 'P7-UPR-013',
      area: 'Audit Trail & EPC History Integration',
      question: 'How will COMPLETED disposal events feed into NEW_EPC_HISTORY when enabled in a future phase?',
      prototypeAssumption: 'finalDisposalEvidence stores full before/after audit payload; NEW_EPC_HISTORY remains OUT_OF_SCOPE.',
    },
    {
      id: 'P7-UPR-014',
      area: 'Custom Reason Character Limit & Sanitization',
      question: 'What max length and character policy applies to custom OTHER disposal reasons?',
      prototypeAssumption: 'Requires non-empty trimmed string committed via Lưu.',
    },
    {
      id: 'P7-UPR-015',
      area: 'Reopening / Reversal Policy',
      question: 'Is there any admin-only reversal procedure if an operator accidentally disposes a valid EPC?',
      prototypeAssumption: 'Strictly irreversible in mobile app per 2885:850 warning.',
    },
    {
      id: 'P7-UPR-016',
      area: 'Hardware RFID Reader Power & Filtering',
      question: 'What RSSI threshold and handheld reader power level should default in P7 scanner?',
      prototypeAssumption: 'Uses shared ScanSimulationService with live dataset scenarios.',
    },
    {
      id: 'P7-UPR-017',
      area: 'Concurrent Stocktake Interaction',
      question: 'Should disposing an EPC inside an open P5 stocktake location require warning or block?',
      prototypeAssumption: 'Allowed; P5 revalidation detects live DISPOSED state and flags STALE_SNAPSHOT_REVIEW without corrupting snapshot.',
    },
    {
      id: 'P7-UPR-018',
      area: 'Print / Export Disposal Minute',
      question: 'Does warehouse operations require printing a PDF disposal minute from 2885:670?',
      prototypeAssumption: 'Not included in 02/06 Remastered Figma; read-only inspection only.',
    },
  ] as const;

export const P7_BUSINESS_RULE_REGISTER = [
  { id: 'P7-BR-001', rule: 'RFID EPC disposal only; Non-RFID SKUs rejected.' },
  { id: 'P7-BR-002', rule: 'Two boundaries: Ghi nhận persists DRAFT (no EPC/stock mutation); Hoàn thành commits irreversible DISPOSED state.' },
  { id: 'P7-BR-003', rule: 'Reason optional before scanning/draft creation; mandatory (with saved custom text for OTHER) before Hoàn thành.' },
  { id: 'P7-BR-004', rule: 'Accept ACTIVE (current or other valid warehouse) and LOST; reject SOLD, IN_TRANSIT, activeTransferId, DISPOSED, unknown, non-RFID, unsupported.' },
  { id: 'P7-BR-005', rule: 'Ghi nhận: all-valid -> direct draft; mixed -> 2885:376 warning dialog; 0-valid -> disabled, never create empty draft.' },
  { id: 'P7-BR-006', rule: 'ACTIVE EPC deducts 1 from exact current (warehouseId, locationId ?? null, skuId) bucket; LOST EPC deducts 0 available stock.' },
  { id: 'P7-BR-007', rule: 'Atomic completion with live revalidation, reviewedStateSignature drift guard, full rollback on error, and duplicate completion idempotency.' },
  { id: 'P7-BR-008', rule: 'COMPLETED documents are immutable; P1/P2/P3 reject DISPOSED; P4 warns & allows read-only Vẫn tìm; P5 excludes from new snapshots & flags open drafts.' },
] as const;

export const P7_SOURCE_COVERAGE_MATRIX = P7_SOURCE_NODE_REGISTRY.map(
  (entry) => ({
    sourceId: entry.sourceId,
    nodeId: entry.nodeId,
    route: entry.mappedRoute,
    component: entry.mappedComponent,
    status: 'IMPLEMENTED' as const,
  })
);
