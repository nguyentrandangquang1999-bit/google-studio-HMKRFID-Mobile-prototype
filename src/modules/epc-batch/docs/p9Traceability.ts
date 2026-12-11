/**
 * Phase 05C — P9: M4-F7 Mở lại lô Hoàn thành (Gỡ lỗi) (Mobile)
 * Complete 11-Frame Figma Source Registry, Source Coverage Matrix,
 * 30 Prototype Decisions (accurately classified), 15 Known Unresolved Production Rules,
 * and P9 Business Rule Register.
 */

export const P9_FIGMA_SOURCE_META = {
  figmaFileName: 'RFID Figma cho Khang',
  fileKey: 'm9VMYDPKzomJGauf7cBuSq',
  pageName: '[v1] [P9] M4-F7 Mở lại lô Hoàn thành (Gỡ lỗi) (Mobile)',
  pageNodeId: '429:7',
  sectionNodeId: '429:4036',
  sectionTitle: '[REMASTERED] M4-F7 Mở lại lô Hoàn thành (Gỡ lỗi) (Mobile)',
  sourceAuthority: 'P9 REMASTERED',
  hasUpdate2904Override: false,
  frameCount: 11,
  targetVersion: '1.8.0',
  fontSubstitution: 'Arimo -> Inter',
} as const;

export type P9SourceDisposition =
  | 'REUSE_P8_COMPLETED_BATCH_LIST'
  | 'UPDATED_COMPLETED_DETAIL_WITH_REOPEN_ACTION'
  | 'REOPEN_BATCH_CONFIRMATION_DIALOG'
  | 'REOPEN_TRANSITION_LOADING'
  | 'REOPEN_TRANSACTION_FAILURE'
  | 'COMPLETED_DETAIL_AFTER_REOPEN_FAILURE'
  | 'COMPLETED_DETAIL_AFTER_CONFIRMATION_CANCEL'
  | 'REOPEN_SUCCESS_TOAST'
  | 'RECONCILING_BATCH_LIST_AFTER_REOPEN'
  | 'RESUMED_P8_RECONCILING_DETAIL'
  | 'SUPPLEMENTARY_RFID_SCAN_WITH_PRESERVED_PROGRESS';

export interface P9SourceNodeEntry {
  sourceId: string;
  nodeId: string;
  frameName: string;
  mappedRoute: string;
  mappedComponent: string;
  disposition: P9SourceDisposition;
  notes: string;
}

export const P9_SOURCE_NODE_REGISTRY: readonly P9SourceNodeEntry[] = [
  {
    sourceId: 'P9-S01',
    nodeId: '452:1576',
    frameName: 'Status Lô 001 = Hoàn thành',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchListScreen',
    disposition: 'REUSE_P8_COMPLETED_BATCH_LIST',
    notes:
      'Reuses P8 batch list showing COMPLETED batch cards with actual Đã xác nhận & Dự kiến counts.',
  },
  {
    sourceId: 'P9-S02',
    nodeId: '452:1625',
    frameName: 'Chi tiết lô/Kết quả đối soát',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchCompletedScreen',
    disposition: 'UPDATED_COMPLETED_DETAIL_WITH_REOPEN_ACTION',
    notes:
      'Supersedes P8 1251:1411 presentation: Header -> Progress Panel -> Orange warning & Mở lại Lô (Gỡ lỗi) button (white Wrench icon) -> Searchable frozen valid EPC list -> Sticky Quay lại footer; standalone supplier card removed from UI while supplier metadata remains preserved on the batch.',
  },
  {
    sourceId: 'P9-S03',
    nodeId: '452:1925',
    frameName: 'Popup mở lại lô',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchReopenConfirmDialog',
    disposition: 'REOPEN_BATCH_CONFIRMATION_DIALOG',
    notes:
      'Mandatory confirmation modal with warning icon, "Xác nhận mở lại lô", exact warning text, and Hủy (white) / Mở lại lô (orange) CTAs.',
  },
  {
    sourceId: 'P9-S04',
    nodeId: '452:1945',
    frameName: 'Chờ chuyển trạng thái',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchLoadingDialog',
    disposition: 'REOPEN_TRANSITION_LOADING',
    notes:
      'Blocking transition overlay with large blue circular spinner while reopen transaction runs; suppresses duplicate taps.',
  },
  {
    sourceId: 'P9-S05',
    nodeId: '452:1555',
    frameName: 'Popup lỗi',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchReopenFailureDialog',
    disposition: 'REOPEN_TRANSACTION_FAILURE',
    notes:
      'Failure modal ("Mở lại lô thất bại", "Lỗi mất kết nối dữ liệu", black Thử lại button); zero domain mutation occurs.',
  },
  {
    sourceId: 'P9-S06',
    nodeId: '452:1825',
    frameName: 'Thử lại thì Back về màn này',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchCompletedScreen',
    disposition: 'COMPLETED_DETAIL_AFTER_REOPEN_FAILURE',
    notes:
      'Tapping Thử lại dismisses failure dialog and returns to Completed Detail with batch still COMPLETED (no automatic retry).',
  },
  {
    sourceId: 'P9-S07',
    nodeId: '452:1725',
    frameName: 'Hủy thì Back về màn này',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchCompletedScreen',
    disposition: 'COMPLETED_DETAIL_AFTER_CONFIRMATION_CANCEL',
    notes:
      'Tapping Hủy in confirmation dialog dismisses modal and returns to Completed Detail with zero mutation.',
  },
  {
    sourceId: 'P9-S08',
    nodeId: '452:1566',
    frameName: 'Thông báo thành công',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchReopenSuccessToast',
    disposition: 'REOPEN_SUCCESS_TOAST',
    notes:
      'Green (#00A63E) full-width toast with white text ("Mở lại <batchName> thành công!" — duplicate word normalized) and right-edge close X.',
  },
  {
    sourceId: 'P9-S09',
    nodeId: '452:1952',
    frameName: 'Status Lô 001 = Đang đối soát',
    mappedRoute: '/epc-batches',
    mappedComponent: 'EpcBatchListScreen',
    disposition: 'RECONCILING_BATCH_LIST_AFTER_REOPEN',
    notes:
      'Post-reopen batch list showing reopened batch in RECONCILING status with preserved confirmed count and expected count; adjusts COMPLETED filter automatically if active.',
  },
  {
    sourceId: 'P9-S10',
    nodeId: '452:2103',
    frameName: 'Mở lại màn hình đối soát',
    mappedRoute: '/epc-batches/detail',
    mappedComponent: 'EpcBatchDetailScreen',
    disposition: 'RESUMED_P8_RECONCILING_DETAIL',
    notes:
      'Re-entering reopened batch opens P8 RECONCILING detail with preserved confirmed EPCs, zero revived resolved errors, default Hợp lệ tab when confirmed > 0, and active RFID/QR/Hoàn thành actions.',
  },
  {
    sourceId: 'P9-S11',
    nodeId: '1280:2',
    frameName: 'Quét bổ sung',
    mappedRoute: '/epc-batches/scan/rfid',
    mappedComponent: 'EpcBatchRfidScannerScreen',
    disposition: 'SUPPLEMENTARY_RFID_SCAN_WITH_PRESERVED_PROGRESS',
    notes:
      'Supplementary RFID scan (plus parity QR scan at /epc-batches/scan/qr) displays persisted confirmed progress while keeping new session local count at 0 until new tags are scanned.',
  },
] as const;

export interface P9CoverageMatrixRow {
  sourceId: string;
  nodeId: string;
  route: string;
  component: string;
  disposition: P9SourceDisposition;
  verifiedBy: string;
}

export const P9_SOURCE_COVERAGE_MATRIX: readonly P9CoverageMatrixRow[] =
  P9_SOURCE_NODE_REGISTRY.map((entry) => ({
    sourceId: entry.sourceId,
    nodeId: entry.nodeId,
    route: entry.mappedRoute,
    component: entry.mappedComponent,
    disposition: entry.disposition,
    verifiedBy: 'src/tests/p9EpcBatchReopen.test.ts',
  }));

export type P9DecisionClassification =
  | 'FIGMA_EXPLICIT'
  | 'FIGMA_INFERRED'
  | 'IMPLEMENTATION_PROPOSAL'
  | 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY';

export interface P9PrototypeDecision {
  id: string;
  classification: P9DecisionClassification;
  topic: string;
  decision: string;
}

export const P9_PROTOTYPE_DECISIONS: readonly P9PrototypeDecision[] = [
  {
    id: 'P9-DECISION-001',
    classification: 'FIGMA_EXPLICIT',
    topic: 'No separate P9 menu entry or standalone route',
    decision:
      'P9 lives inside existing P8 EPC Batch Management (/epc-batches & /epc-batches/detail) without adding a separate Main Menu entry or separate batch collection.',
  },
  {
    id: 'P9-DECISION-002',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Updated Completed Detail replaces P8 1251:1411 presentation',
    decision:
      'Frame 452:1625 updates EpcBatchCompletedScreen with orange warning banner and Mở lại Lô (Gỡ lỗi) button, superseding P8 1251:1411 presentation.',
  },
  {
    id: 'P9-DECISION-003',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Standalone metadata card removed from Completed Detail UI',
    decision:
      'Frame 452:1625 omits the standalone Nhà cung cấp metadata card on Completed Detail; underlying supplierName/supplierCode remain intact in domain storage.',
  },
  {
    id: 'P9-DECISION-004',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Orange reopen banner & button copy',
    decision:
      'Display "⚠️ Lô đã hoàn thành → Để quét bổ sung cần mở lại lô" above the orange "Mở lại Lô (Gỡ lỗi)" button with white Wrench icon.',
  },
  {
    id: 'P9-DECISION-005',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Mandatory reopen confirmation dialog',
    decision:
      'Frame 452:1925 requires explicit user confirmation ("Xác nhận mở lại lô") before transitioning a COMPLETED batch back to RECONCILING.',
  },
  {
    id: 'P9-DECISION-006',
    classification: 'FIGMA_EXPLICIT',
    topic: 'No mandatory reopen reason input in prototype UI',
    decision:
      'Frame 452:1925 has no reason input box; prototype records default/optional note without adding an unrequested form field.',
  },
  {
    id: 'P9-DECISION-007',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Cancel returns to Completed Detail with zero mutation',
    decision:
      'Frame 452:1725: clicking Hủy dismisses confirmation modal and leaves batch COMPLETED without touching history or revision.',
  },
  {
    id: 'P9-DECISION-008',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Blocking transition loading overlay',
    decision:
      'Frame 452:1945 renders a full-screen blocking loading overlay with large blue spinner during reopen commit.',
  },
  {
    id: 'P9-DECISION-009',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Failure dialog returns to Completed Detail on Thử lại',
    decision:
      'Frames 452:1555 & 452:1825: failure shows "Mở lại lô thất bại" / "Lỗi mất kết nối dữ liệu"; tapping Thử lại dismisses modal back to Completed Detail without auto-retry.',
  },
  {
    id: 'P9-DECISION-010',
    classification: 'FIGMA_EXPLICIT',
    topic: 'Success navigates to /epc-batches with green toast',
    decision:
      'Frames 452:1566 & 452:1952: successful reopen navigates back to /epc-batches with green (#00A63E) full-width toast and batch shown in RECONCILING status.',
  },
  {
    id: 'P9-DECISION-011',
    classification: 'FIGMA_INFERRED',
    topic: 'Toast duplicate-word typo normalization',
    decision:
      'Figma 452:1566 contained duplicate "lô" ("Mở lại lô Lô 001 thành công !"); prototype normalizes to "Mở lại <batchName> thành công!" when batchName already starts with "Lô ".',
  },
  {
    id: 'P9-DECISION-012',
    classification: 'FIGMA_EXPLICIT',
    topic: 'No permanent REOPENED status',
    decision:
      'Batch transitions directly COMPLETED -> RECONCILING; reopen provenance is tracked via append-only reopenHistory, reopenedAt, and reconciliationRevision.',
  },
  {
    id: 'P9-DECISION-013',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Preserve all confirmed EPCs and receipt states on reopen',
    decision:
      'Reopening a batch NEVER resets RECEIPT_CONFIRMED, CANCELLED_BY_BATCH, LOST, CREATED, or CANCELLED_OPERATIONAL states.',
  },
  {
    id: 'P9-DECISION-014',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Preserve immutable completionHistory across cycles',
    decision:
      'Reopen clears only active completedAt/finalCompletionEvidence pointers while retaining all historical BatchCompletionRecord entries untouched.',
  },
  {
    id: 'P9-DECISION-015',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Do not revive resolved invalid observations on reopen',
    decision:
      'Previously resolved recordedInvalidResults remain resolved/cleared so reopened batches start with clean error tabs.',
  },
  {
    id: 'P9-DECISION-016',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Monotonic reconciliationRevision per cycle',
    decision:
      'Each successful reopen increments reconciliationRevision (1 -> 2 -> 3...) to cleanly isolate sessions, signatures, and completion plans across cycles.',
  },
  {
    id: 'P9-DECISION-017',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Mandatory reviewedReopenSignature on service commit',
    decision:
      'reopenCompletedEpcBatch requires a fresh reviewedReopenSignature matching current batch/revision/completion/integrity state; missing or stale signatures are rejected.',
  },
  {
    id: 'P9-DECISION-018',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Cycle-safe reopenRequestId idempotency & stale replay protection',
    decision:
      'Replaying the same reopenRequestId while still in the immediately reopened cycle is idempotent; replaying an older cycle reopenRequestId after a newer completion is rejected with STALE_REOPEN_REQUEST.',
  },
  {
    id: 'P9-DECISION-019',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Old-cycle completionRequestId & completion signature rejection',
    decision:
      'Completion signatures bind reconciliationRevision, completionHistory count/latestId, and reopenHistory count/latestId; old-cycle completion requests are rejected with STALE_COMPLETION_PLAN.',
  },
  {
    id: 'P9-DECISION-020',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Old-cycle scanner session drift guard',
    decision:
      'Session review signatures bind reconciliationRevision and recordBatchScanSession validates expectedReconciliationRevision to reject stale-cycle scanner submissions with SESSION_STATE_DRIFT.',
  },
  {
    id: 'P9-DECISION-021',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Strict durable persistence rollback on reopen',
    decision:
      'reopenCompletedEpcBatch commits with requireDurablePersistence: true; storage failure rolls back in-memory state with zero phantom reopenHistory.',
  },
  {
    id: 'P9-DECISION-022',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'P8 R1.1 canonical EPC membership integrity preserved across reopen',
    decision:
      'Reopen eligibility checks inspectBatchMembershipIntegrity and supplementary scans continue enforcing cross-batch/intra-batch/product canonical EPC conflict guards.',
  },
  {
    id: 'P9-DECISION-023',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Recover CANCELLED_BY_BATCH & LOST tags while preserving provenance',
    decision:
      'Supplementary RFID/QR scans can recover CANCELLED_BY_BATCH and LOST tags to RECEIPT_CONFIRMED with prior state transition labels while preserving originalReceiptState and cancelledByCompletionId.',
  },
  {
    id: 'P9-DECISION-024',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Recompletion cancels only remaining CREATED tags',
    decision:
      'Completing a reopened batch cancels only unconfirmed CREATED tags (0 newly cancelled when all remaining unreceived tags were already CANCELLED_BY_BATCH/LOST/CANCELLED_OPERATIONAL) and appends a new BatchCompletionRecord.',
  },
  {
    id: 'P9-DECISION-025',
    classification: 'PROTOTYPE_BUSINESS_INTEGRITY_POLICY',
    topic: 'Fully received (100% confirmed) batch reopen policy',
    decision:
      'Prototype allows reopening a 100%-confirmed COMPLETED batch for audit/debug without resetting confirmed identities, yielding 0 unscanned and clean recompletion.',
  },
  {
    id: 'P9-DECISION-026',
    classification: 'FIGMA_INFERRED',
    topic: 'Automatic list statusFilter adjustment after reopen',
    decision:
      'If user filtered /epc-batches by COMPLETED before reopening, returning to /epc-batches resets statusFilter to ALL so the newly RECONCILING batch stays visible.',
  },
  {
    id: 'P9-DECISION-027',
    classification: 'FIGMA_INFERRED',
    topic: 'Default Hợp lệ tab when opening resumed RECONCILING batch',
    decision:
      'Frame 452:2103: when opening a RECONCILING batch that already has confirmedCount > 0, detail defaults to the Hợp lệ tab to surface preserved progress.',
  },
  {
    id: 'P9-DECISION-028',
    classification: 'FIGMA_INFERRED',
    topic: 'QR supplementary scan parity alongside RFID',
    decision:
      'Although Figma 1280:2 illustrates RFID supplementary scan, QR scan (/epc-batches/scan/qr) follows identical revision binding, progress counters, and recovery rules.',
  },
  {
    id: 'P9-DECISION-029',
    classification: 'IMPLEMENTATION_PROPOSAL',
    topic: 'Compact collapsible QC failure simulation control',
    decision:
      'Provide a subtle collapsible QC toggle on Completed Detail to test reopen failure & retry flows (452:1555 -> 452:1825) without cluttering primary Figma layout.',
  },
  {
    id: 'P9-DECISION-030',
    classification: 'IMPLEMENTATION_PROPOSAL',
    topic: 'Typography fallback Arimo -> Inter',
    decision:
      'Figma uses Arimo; prototype keeps Inter loaded in index.html for visual consistency with Foundation and P1–P8.',
  },
] as const;

export interface P9UnresolvedProductionRule {
  id: string;
  area: string;
  description: string;
}

export const P9_UNRESOLVED_PRODUCTION_RULES: readonly P9UnresolvedProductionRule[] =
  [
    {
      id: 'P9-OPEN-01',
      area: 'RBAC / Supervisor Permission',
      description:
        'Production role matrix defining which roles (Admin / Warehouse Manager / Operator) are authorized to reopen a COMPLETED batch.',
    },
    {
      id: 'P9-OPEN-02',
      area: 'Reopen Reason / Audit Justification',
      description:
        'Whether production backend requires a mandatory structured reason code or free-text audit justification on reopen.',
    },
    {
      id: 'P9-OPEN-03',
      area: 'Maximum Reopen Cycles / Time Window',
      description:
        'Whether production caps reopen count or enforces a cutoff window (e.g. 24h / 7d after completion or accounting period close).',
    },
    {
      id: 'P9-OPEN-04',
      area: 'Fully Confirmed Batch Reopen Restriction',
      description:
        'Whether production blocks reopening when confirmedCount === expectedCount (100% received) or still permits audit reopen.',
    },
    {
      id: 'P9-OPEN-05',
      area: 'Downstream ERP / P10 Lock Check',
      description:
        'Server-side lock preventing batch reopen once EPC tags from the batch have been consumed by downstream P10 receiving or SKU binding.',
    },
    {
      id: 'P9-OPEN-06',
      area: 'Supplier Billing / Settlement Synchronization',
      description:
        'How recovering previously CANCELLED_BY_BATCH tags updates supplier payable/settlement records on Web/ERP.',
    },
    {
      id: 'P9-OPEN-07',
      area: 'Multi-Device Concurrency & Optimistic Locking',
      description:
        'Server-side ETag/version lock when two handhelds attempt to reopen, scan, or recomplete the same batch simultaneously.',
    },
    {
      id: 'P9-OPEN-08',
      area: 'Reopen Notification & Alerting',
      description:
        'Whether reopening a COMPLETED batch emits Web admin notifications or audit emails.',
    },
    {
      id: 'P9-OPEN-09',
      area: 'Offline Queueing Policy',
      description:
        'Whether reopen transitions must always be online-only (recommended) vs queued offline.',
    },
    {
      id: 'P9-OPEN-10',
      area: 'CANCELLED_OPERATIONAL Override Policy',
      description:
        'Confirming whether CANCELLED_OPERATIONAL remains strictly non-recoverable on mobile in all production cases.',
    },
    {
      id: 'P9-OPEN-11',
      area: 'Recompletion Partial Confirmation UX Threshold',
      description:
        'Confirming whether recompletion with 0 newly cancelled tags but still unreceived previously-cancelled tags should show a distinct informational confirmation copy.',
    },
    {
      id: 'P9-OPEN-12',
      area: 'Audit Log Retention & Export',
      description:
        'Server-side schema and retention duration for completionHistory + reopenHistory + session evidence trails.',
    },
    {
      id: 'P9-OPEN-13',
      area: 'Reopen Failure Error Taxonomy',
      description:
        'Mapping real HTTP/gRPC error codes (403 Forbidden, 409 Conflict, 423 Locked, 503 Unavailable) to localized Vietnamese mobile failure messages.',
    },
    {
      id: 'P9-OPEN-14',
      area: 'Web Portal Real-Time Status Sync',
      description:
        'WebSocket/polling refresh cadence so Web portal reflects Mobile COMPLETED -> RECONCILING transitions immediately.',
    },
    {
      id: 'P9-OPEN-15',
      area: 'EPC History Integration (Future Module)',
      description:
        'Exact timeline event contract between P9 reopen/recovery actions and the out-of-scope NEW_EPC_HISTORY module.',
    },
  ] as const;

export interface P9BusinessRule {
  id: string;
  rule: string;
  enforcedBy: string;
}

export const P9_BUSINESS_RULE_REGISTER: readonly P9BusinessRule[] = [
  {
    id: 'P9-BR-01',
    rule: 'Only COMPLETED batches in the active warehouse with zero unresolved invalid observations and zero canonical EPC membership conflicts may be reopened.',
    enforcedBy: 'batchReopenService.evaluateBatchReopenEligibility',
  },
  {
    id: 'P9-BR-02',
    rule: 'Reopening requires explicit user confirmation bound to a fresh reviewedReopenSignature.',
    enforcedBy: 'batchReopenService.reopenCompletedEpcBatch',
  },
  {
    id: 'P9-BR-03',
    rule: 'Reopening transitions COMPLETED -> RECONCILING, increments reconciliationRevision, appends immutable BatchReopenRecord, and clears active completedAt/finalCompletionEvidence without mutating completionHistory.',
    enforcedBy: 'batchReopenService.reopenCompletedEpcBatch',
  },
  {
    id: 'P9-BR-04',
    rule: 'Reopening preserves every expected EPC membership, individual receiptState, recordedValidResults, recordedSessionEvidence, and never revives resolved invalid observations.',
    enforcedBy: 'batchReopenService.reopenCompletedEpcBatch',
  },
  {
    id: 'P9-BR-05',
    rule: 'Failed or persistence-errored reopen commits roll back atomically with zero domain mutation and zero phantom reopenHistory.',
    enforcedBy: 'batchReopenService.reopenCompletedEpcBatch + MockDomainRepository',
  },
  {
    id: 'P9-BR-06',
    rule: 'Supplementary RFID and QR scans recover CANCELLED_BY_BATCH and LOST tags to RECEIPT_CONFIRMED while blocking ALREADY_CONFIRMED, CANCELLED_OPERATIONAL, DISPOSED, and cross-batch canonical conflicts.',
    enforcedBy: 'batchTagEligibilityPolicy + batchReconciliationService',
  },
  {
    id: 'P9-BR-07',
    rule: 'Old-cycle completion requests, old-cycle reopen requests after a newer completion, and old-cycle scanner session submissions are strictly rejected.',
    enforcedBy:
      'batchReopenService + batchCompletionService + batchReconciliationService',
  },
  {
    id: 'P9-BR-08',
    rule: 'Recompletion creates a new immutable BatchCompletionRecord in completionHistory and cancels only remaining unconfirmed CREATED tags (never double-cancelling previously CANCELLED_BY_BATCH tags).',
    enforcedBy: 'batchCompletionService.completeEpcBatch',
  },
  {
    id: 'P9-BR-09',
    rule: 'P9 operations never mutate Product EPC Master, SKU Master, InventoryRecord, or P1–P7 operational documents.',
    enforcedBy: 'batchReopenService + batchReconciliationService + batchCompletionService',
  },
] as const;
