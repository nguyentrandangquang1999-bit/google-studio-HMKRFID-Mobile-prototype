/**
 * Phase 07 R2.2 — Human BA UX Override Register & Global EPC List Coverage Matrix
 * Version: 2.0.2
 *
 * Documents the two authoritative Human BA UX overrides applied across HMK RFID Mobile App:
 * 1. HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0
 * 2. HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0
 *
 * Strictly tagged `HUMAN_BA_UX_OVERRIDE` without altering historical Figma source node registries
 * or Phase 07 R2.0/R2.1 FRS business rules.
 */

export type UxOverrideClassification = 'HUMAN_BA_UX_OVERRIDE';

export interface HumanBaUxOverrideEntry {
  overrideId: string;
  classification: UxOverrideClassification;
  introducedInVersion: string;
  title: string;
  summary: string;
}

export type CoverageCapabilityStatus = 'SUPPORTED' | 'READ_ONLY_ONLY' | 'N_A';

export interface ModuleEpcListUxCoverageRow {
  moduleId: 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P7' | 'P8' | 'P9' | 'P10';
  moduleName: string;
  screensCovered: readonly string[];
  bulkDeleteInvalid: CoverageCapabilityStatus;
  bulkDeleteNote: string;
  searchBar: CoverageCapabilityStatus;
  copyRawEpc: CoverageCapabilityStatus;
  sequenceNumber: CoverageCapabilityStatus;
  standardizedTabWording: CoverageCapabilityStatus;
  specialConstraints: string;
}

export const PHASE_07_R2_2_UX_OVERRIDES: readonly HumanBaUxOverrideEntry[] = [
  {
    overrideId: 'HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.2',
    title: 'Global EPC List UX/UI Standardization (5 Rules)',
    summary:
      'Standardizes (1) Search-scoped Checkbox Selection & Atomic Bulk Delete Invalid EPC, (2) Unified EPC Search Bar with preserved original sequence & distinct empty state, (3) Raw EPC Copy button, (4) Sequence Number badge (#01..#99, #100..), and (5) Canonical EPC Result Tab Wording (Chưa quét / Hợp lệ / Không hợp lệ) across all implemented mobile modules.',
  },
  {
    overrideId: 'HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.2',
    title: 'P3 Location Transfer Post-Destination 3-Tab Panel & Merged Scan Flow',
    summary:
      'Displays the 3-tab Result Panel (Chưa quét / Hợp lệ / Không hợp lệ) immediately upon selecting a valid leaf destination via Dropdown or QR, merges Global and Local RFID scans into one working operation without losing prior scans, never fabricates expected EPCs in Chưa quét, and never lets Chưa quét block Hoàn thành & Chuyển.',
  },
];

export const GLOBAL_EPC_LIST_UX_COVERAGE_MATRIX: readonly ModuleEpcListUxCoverageRow[] =
  [
    {
      moduleId: 'P1',
      moduleName: 'Chuyển hàng (Transfer-Out)',
      screensCovered: [
        'TransferEditorScreen',
        'TransferEpcDetailScreen',
        'TransferScannerScreen',
      ],
      bulkDeleteInvalid: 'SUPPORTED',
      bulkDeleteNote:
        'Editable DRAFT/NEW invalid EPC lists (TransferEpcDetailScreen & TransferScannerScreen); hidden on read-only SENT/COMPLETED.',
      searchBar: 'SUPPORTED',
      copyRawEpc: 'SUPPORTED',
      sequenceNumber: 'SUPPORTED',
      standardizedTabWording: 'SUPPORTED',
      specialConstraints:
        'Canonical Hợp lệ / Không hợp lệ tabs; preserves Auto-fix & Transfer-Out FRS rules.',
    },
    {
      moduleId: 'P2',
      moduleName: 'Nhận hàng điều chuyển (Transfer-In)',
      screensCovered: ['ReceivingEpcDetailScreen', 'ReceivingScannerScreen'],
      bulkDeleteInvalid: 'SUPPORTED',
      bulkDeleteNote:
        'Editable inbound scanning/detail invalid EPC lists; hidden when read-only.',
      searchBar: 'SUPPORTED',
      copyRawEpc: 'SUPPORTED',
      sequenceNumber: 'SUPPORTED',
      standardizedTabWording: 'SUPPORTED',
      specialConstraints:
        'Canonical Chưa quét / Hợp lệ / Không hợp lệ tabs; preserves P2/P10 strict route separation.',
    },
    {
      moduleId: 'P3',
      moduleName: 'Chuyển vị trí (Location Transfer)',
      screensCovered: [
        'LocationTransferSetupScreen',
        'LocationTransferResultScreen',
        'LocationTransferResultPanel',
        'LocationEpcDetailScreen',
        'LocationRfidScannerScreen',
      ],
      bulkDeleteInvalid: 'SUPPORTED',
      bulkDeleteNote:
        'Removable invalid EPC rows on LocationEpcDetailScreen; search-scoped bulk delete recalculates Mixed SKU classification.',
      searchBar: 'SUPPORTED',
      copyRawEpc: 'SUPPORTED',
      sequenceNumber: 'SUPPORTED',
      standardizedTabWording: 'SUPPORTED',
      specialConstraints:
        'Applies HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0; Chưa quét lists only unscanned Local SKUs (zero fabricated EPCs) and never blocks completion.',
    },
    {
      moduleId: 'P4',
      moduleName: 'Radar tìm EPC (EPC Radar)',
      screensCovered: ['RadarTargetSelector'],
      bulkDeleteInvalid: 'N_A',
      bulkDeleteNote:
        'Radar target selector is read-only search/selection (no invalid EPC deletion workflow).',
      searchBar: 'SUPPORTED',
      copyRawEpc: 'SUPPORTED',
      sequenceNumber: 'SUPPORTED',
      standardizedTabWording: 'N_A',
      specialConstraints:
        'Preserves existing Radar search bar; adds #01.. sequence badges and raw EPC copy icon without triggering target selection.',
    },
    {
      moduleId: 'P5',
      moduleName: 'Kiểm kê (Stocktake)',
      screensCovered: [
        'StocktakeRfidScannerScreen',
        'StocktakeEpcDetailScreen',
      ],
      bulkDeleteInvalid: 'SUPPORTED',
      bulkDeleteNote:
        'Removable invalid EPC observations on editable IN_PROGRESS scanner and detail screens; hidden on COMPLETED/read-only.',
      searchBar: 'SUPPORTED',
      copyRawEpc: 'SUPPORTED',
      sequenceNumber: 'SUPPORTED',
      standardizedTabWording: 'SUPPORTED',
      specialConstraints:
        'Preserves Discrepancy sub-tabs (Thừa/Thiếu/Lệch) and Non-RFID quantity tabs unchanged.',
    },
    {
      moduleId: 'P7',
      moduleName: 'Xuất hủy EPC (EPC Disposal)',
      screensCovered: ['DisposalScannerScreen', 'DisposalEpcDetailScreen'],
      bulkDeleteInvalid: 'SUPPORTED',
      bulkDeleteNote:
        'Search-scoped bulk dismiss on DisposalScannerScreen & atomic bulk remove (removeEpcsFromDisposalDraft) for DRAFT drifted invalid lines; strictly hidden on COMPLETED.',
      searchBar: 'SUPPORTED',
      copyRawEpc: 'SUPPORTED',
      sequenceNumber: 'SUPPORTED',
      standardizedTabWording: 'SUPPORTED',
      specialConstraints:
        'Atomic persistence rollback (AC-21) via requireDurablePersistence; COMPLETED view is strictly read-only.',
    },
    {
      moduleId: 'P8',
      moduleName: 'Đối soát & Hoàn thành Lô EPC (EPC Batch)',
      screensCovered: [
        'EpcBatchDetailScreen',
        'EpcBatchRfidScannerScreen',
        'EpcBatchQrScannerScreen',
        'EpcBatchCompletedScreen',
      ],
      bulkDeleteInvalid: 'SUPPORTED',
      bulkDeleteNote:
        'Atomic bulk resolve (resolveBatchInvalidObservations) on RECONCILING detail & buffer bulk remove on RFID/QR scanner; strictly absent on COMPLETED.',
      searchBar: 'SUPPORTED',
      copyRawEpc: 'SUPPORTED',
      sequenceNumber: 'SUPPORTED',
      standardizedTabWording: 'SUPPORTED',
      specialConstraints:
        'Preserves R21-F02 real-time durable tag confirmation and P8-R1.1 completion safeguards.',
    },
    {
      moduleId: 'P9',
      moduleName: 'Mở lại Lô EPC hoàn thành (Reopen Batch)',
      screensCovered: ['EpcBatchCompletedScreen', 'EpcBatchDetailScreen'],
      bulkDeleteInvalid: 'READ_ONLY_ONLY',
      bulkDeleteNote:
        'COMPLETED screen is strictly read-only (no checkboxes/bulk delete/trash); after reopen to RECONCILING, P8 editable invalid controls apply.',
      searchBar: 'SUPPORTED',
      copyRawEpc: 'SUPPORTED',
      sequenceNumber: 'SUPPORTED',
      standardizedTabWording: 'SUPPORTED',
      specialConstraints:
        'Preserves P9 reopen eligibility, revision bump, and CANCELLED_BY_BATCH restoration rules.',
    },
    {
      moduleId: 'P10',
      moduleName: 'Packing List & Nhập hàng (Supplier Receiving)',
      screensCovered: [
        'ReceivingEpcDetailScreen',
        'ReceivingRfidScannerScreen',
      ],
      bulkDeleteInvalid: 'SUPPORTED',
      bulkDeleteNote:
        'Bulk resolve invalid observations (resolveInvalidObservationsInWorkingReceipt) on DRAFT detail & RFID scanner; strictly read-only on COMPLETED.',
      searchBar: 'SUPPORTED',
      copyRawEpc: 'SUPPORTED',
      sequenceNumber: 'SUPPORTED',
      standardizedTabWording: 'SUPPORTED',
      specialConstraints:
        'Strictly preserves Notice 1626:14 (ZERO Tìm EPC / Radar button on ReceivingRfidScannerScreen) and preserves search/tab across P4 Radar round-trip on ReceivingEpcDetailScreen.',
    },
  ];

export interface ModuleR24CoverageRow {
  moduleId: 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P7' | 'P8' | 'P9' | 'P10';
  moduleName: string;
  floatingActionMenuScreens: readonly string[];
  qrAssistedEpcSearchScreens: readonly string[];
  directControlsPreserved: readonly string[];
  specialGuardrails: string;
}

export const PHASE_07_R2_4_UX_OVERRIDES: readonly HumanBaUxOverrideEntry[] = [
  {
    overrideId: 'HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.4',
    title: 'Global Floating Action Menu (Bottom-Right HMK Blue FAB)',
    summary:
      'Consolidates bottom-page business action footers across P1–P5 & P7–P10 into a single circular 54px HMK Blue FAB (MoreHorizontal -> X, default collapsed, aria-label="Thao tác", hidden when modals/scanners open, contextual Xóa đã chọn (N) badge & item) while preserving all primary scan/radar/inline/P9-reopen controls directly on screen.',
  },
  {
    overrideId: 'HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.4',
    title: 'QR-Assisted EPC Search (Read-Only EPC_LIST_SEARCH Intent)',
    summary:
      'Adds a 40px HMK Blue QR Search button next to every individual EPC list search bar (Working, Draft, Completed Read-Only). Strictly read-only exact-match filtering (never mutates domain/scan/batch/stocktake/receiving state), rejects non-EPC QR payloads with a clear Vietnamese error, and offers manual sibling-tab switch hints without auto-switching.',
  },
];

export const PHASE_07_R2_4_COVERAGE_MATRIX: readonly ModuleR24CoverageRow[] = [
  {
    moduleId: 'P1',
    moduleName: 'Chuyển hàng (Transfer-Out)',
    floatingActionMenuScreens: [
      'TransferEditorScreen (via TransferActionFooter)',
      'TransferEpcDetailScreen',
      'TransferScannerScreen',
    ],
    qrAssistedEpcSearchScreens: [
      'TransferEpcDetailScreen',
      'TransferScannerScreen',
    ],
    directControlsPreserved: [
      'Quét chung (Global Scan)',
      'Bắt đầu Quét / Dừng Quét / Tiếp tục Quét',
      'Inline Copy / Trash / Checkbox',
    ],
    specialGuardrails:
      'Blocking invalid-EPC banner remains visible in-page; FAB hides when confirmation/QR dialogs open.',
  },
  {
    moduleId: 'P2',
    moduleName: 'Nhận hàng điều chuyển (Transfer-In)',
    floatingActionMenuScreens: [
      'RfidReceivingEditorView (via ReceivingActionFooter)',
      'NonRfidReceivingEditorView',
      'ReceivingEpcDetailScreen',
      'ReceivingScannerScreen',
    ],
    qrAssistedEpcSearchScreens: [
      'ReceivingEpcDetailScreen',
      'ReceivingScannerScreen',
    ],
    directControlsPreserved: [
      'Quét chung (Global Scan)',
      'Bắt đầu Quét / Dừng Quét / Tiếp tục Quét',
      'Inline Copy / Trash / Checkbox',
    ],
    specialGuardrails:
      'Strict P2/P10 route separation preserved; sibling-tab hint supports manual switch only.',
  },
  {
    moduleId: 'P3',
    moduleName: 'Chuyển vị trí (Location Transfer)',
    floatingActionMenuScreens: [
      'LocationTransferSetupScreen',
      'LocationTransferResultScreen',
      'LocationEpcDetailScreen',
      'LocationRfidScannerScreen',
    ],
    qrAssistedEpcSearchScreens: [
      'LocationTransferResultPanel (Hợp lệ & Không hợp lệ; disabled on SKU-only Chưa quét tab)',
      'LocationEpcDetailScreen',
      'LocationRfidScannerScreen',
    ],
    directControlsPreserved: [
      'Quét Vị trí đích',
      'Quét chung (Global Scan)',
      'Tìm và Thêm SKU / Quét theo SKU',
      'Bắt đầu Quét / Dừng Quét',
    ],
    specialGuardrails:
      'QR EPC search strictly disabled on non-EPC SKU-only Chưa quét tab; never fabricates expected EPCs.',
  },
  {
    moduleId: 'P4',
    moduleName: 'Radar tìm EPC (EPC Radar)',
    floatingActionMenuScreens: [],
    qrAssistedEpcSearchScreens: [],
    directControlsPreserved: [
      'Quét QR chọn EPC mục tiêu',
      'Bật radar / Dừng tìm',
    ],
    specialGuardrails:
      'All P4 controls are mandatory direct radar/target controls per Section IX; zero stacked business footers.',
  },
  {
    moduleId: 'P5',
    moduleName: 'Kiểm kê (Stocktake)',
    floatingActionMenuScreens: [
      'StocktakeCreateScreen',
      'StocktakeQrScannerScreen',
      'StocktakeDetailScreen',
      'StocktakeResultScreen',
      'StocktakeRfidScannerScreen',
      'StocktakeSummaryScreen',
      'StocktakeEpcDetailScreen',
    ],
    qrAssistedEpcSearchScreens: [
      'StocktakeRfidScannerScreen',
      'StocktakeEpcDetailScreen (Invalid + Dự kiến / Thực tế / Thiếu / Dư tabs)',
    ],
    directControlsPreserved: [
      'Bắt đầu Quét (Global Scan)',
      'Bắt đầu Quét / Dừng Quét / Tiếp tục Quét',
      'R2.3 3-Tab Result Panel',
    ],
    specialGuardrails:
      'Zero mutation to immutable Stocktake Snapshot or R2.3 comparison view model; sibling-tab hints across Dự kiến/Thực tế/Thiếu/Dư.',
  },
  {
    moduleId: 'P7',
    moduleName: 'Xuất hủy EPC (EPC Disposal)',
    floatingActionMenuScreens: [
      'DisposalCreateScreen',
      'DisposalDocumentDetailScreen (DRAFT only)',
      'DisposalScannerScreen',
      'DisposalEpcDetailScreen',
    ],
    qrAssistedEpcSearchScreens: [
      'DisposalScannerScreen',
      'DisposalEpcDetailScreen (DRAFT & COMPLETED read-only)',
    ],
    directControlsPreserved: [
      'Quét EPC',
      'Bắt đầu Quét / Dừng Quét / Tiếp tục Quét',
      'Inline Copy / Trash / Checkbox',
    ],
    specialGuardrails:
      'COMPLETED disposal detail remains strictly read-only with zero Hoàn thành / zero delete actions.',
  },
  {
    moduleId: 'P8',
    moduleName: 'Đối soát & Hoàn thành Lô EPC (EPC Batch)',
    floatingActionMenuScreens: [
      'EpcBatchDetailScreen',
      'EpcBatchRfidScannerScreen',
      'EpcBatchQrScannerScreen',
    ],
    qrAssistedEpcSearchScreens: [
      'EpcBatchDetailScreen',
      'EpcBatchRfidScannerScreen',
      'EpcBatchQrScannerScreen (strictly isolated from QR reconciliation capture)',
    ],
    directControlsPreserved: [
      'Quét chung (Bulk Scan)',
      'Bắt đầu Quét / Dừng Quét / Tiếp tục Quét',
      'Live QR Reconciliation Viewfinder & Capture',
    ],
    specialGuardrails:
      'EPC_LIST_SEARCH QR scan is strictly isolated from EPC_BATCH_RECONCILIATION; never calls controller.injectScan; hook ordering preserved.',
  },
  {
    moduleId: 'P9',
    moduleName: 'Mở lại Lô EPC hoàn thành (Reopen Batch)',
    floatingActionMenuScreens: ['EpcBatchCompletedScreen (Quay lại only)'],
    qrAssistedEpcSearchScreens: [
      'EpcBatchCompletedScreen (frozen valid EPC evidence, read-only)',
    ],
    directControlsPreserved: ['Mở lại Lô (Gỡ lỗi) orange warning action'],
    specialGuardrails:
      'Direct orange Mở lại Lô (Gỡ lỗi) remains directly inside its warning section; zero checkboxes/bulk-delete on COMPLETED.',
  },
  {
    moduleId: 'P10',
    moduleName: 'Packing List & Nhập hàng (Supplier Receiving)',
    floatingActionMenuScreens: [
      'PackingListDetailScreen',
      'SupplierReceivingEditorScreen (DRAFT & COMPLETED)',
      'ReceivingRfidScannerScreen',
      'ReceivingEpcDetailScreen',
      'ReceivingQuantityScreen',
    ],
    qrAssistedEpcSearchScreens: [
      'ReceivingRfidScannerScreen',
      'ReceivingEpcDetailScreen (DRAFT & COMPLETED read-only)',
    ],
    directControlsPreserved: [
      'Map EPC / Xem DS EPC / Nhập SL / Sửa SL',
      'Tìm EPC / Hủy gán on ReceivingEpcDetailScreen',
      'Bắt đầu Quét / Dừng Quét / Tiếp tục Quét',
    ],
    specialGuardrails:
      'Strictly preserves Notice 1626:14 (ZERO Tìm EPC / Radar link on ReceivingRfidScannerScreen) and P4 Radar round-trip state.',
  },
];

export type BoundedPrototypePolicyClassification = 'BOUNDED_PROTOTYPE_POLICY';

export interface BoundedPrototypePolicyEntry {
  policyId: string;
  classification: BoundedPrototypePolicyClassification;
  introducedInVersion: string;
  title: string;
  scope: string;
  notProductionFrsNote: string;
  summary: string;
}

export const PHASE_07_R2_5_UX_OVERRIDES: readonly HumanBaUxOverrideEntry[] = [
  {
    overrideId: 'HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.5',
    title: 'Bulk Remove Valid EPC across Editable Working/Draft Lists',
    summary:
      'Extends search-scoped Checkbox Selection, Indeterminate Select-All, and bottom-right GlobalFloatingActionMenu "Xóa đã chọn (N)" with mandatory confirmation dialog and atomic commit to editable valid EPC lists in P1, P2, P5, P7, P8/P9, and P10, without deleting EPC Master records or mutating completed/cancelled documents.',
  },
  {
    overrideId: 'HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.5',
    title: 'Draft Document Cancellation (DRAFT -> CANCELLED / Tạm -> Đã hủy)',
    summary:
      'Adds destructive red "Hủy phiếu" inside GlobalFloatingActionMenu for persisted DRAFT documents in P1, P2 (receiving attempt only), P5, P7, and P10 (PN only), atomically freezing a permanent DocumentCancellationSnapshot with no hard delete, no reopening, "Đã hủy" status filter tabs, and strictly read-only cancelled detail views.',
  },
];

export const PHASE_07_R2_5_BOUNDED_PROTOTYPE_POLICIES: readonly BoundedPrototypePolicyEntry[] =
  [
    {
      policyId: 'BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0',
      classification: 'BOUNDED_PROTOTYPE_POLICY',
      introducedInVersion: '2.0.5',
      title: 'P8/P9 Current-Cycle Real-Time Receipt Confirmation Revocation',
      scope: 'P8 / P9 (RECONCILING batches only)',
      notProductionFrsNote:
        'Explicitly classified as a Bounded Prototype Implementation Policy — NOT an established production FRS reversal rule.',
      summary:
        'Permits revoking RECEIPT_CONFIRMED batch tags confirmed in the current reconciliation cycle by restoring their exact prior receipt state (CREATED, CANCELLED_BY_BATCH, or LOST) with append-only revocation evidence while preserving original confirmation history and strictly locking prior-cycle confirmations, P10-mapped tags, downstream Product EPCs, and completed batches.',
    },
    {
      policyId: 'BOUNDED_PROTOTYPE_POLICY_P2_RECEIVING_ATTEMPT_ARCHIVE_V1.0',
      classification: 'BOUNDED_PROTOTYPE_POLICY',
      introducedInVersion: '2.0.5',
      title: 'P2 Receiving-Attempt Draft Archival Safeguard',
      scope: 'P2 Transfer-In Receiving Drafts',
      notProductionFrsNote:
        'Explicitly classified as a Bounded Prototype Implementation Policy — NOT an established production FRS rule.',
      summary:
        'Cancels ONLY the persisted P2 receiving draft attempt by archiving a permanently frozen CancelledReceivingAttemptRecord and clearing active draft progress while keeping the parent IN_TRANSIT outbound TransferDocument untouched so a fresh receiving attempt with incremented attemptSequence and distinct receiptId can be started.',
    },
  ];

export type R26PrototypePolicyClassification =
  | 'PROTOTYPE_INTEGRITY_POLICY'
  | 'PROTOTYPE_NORMALIZATION';

export interface R26PrototypePolicyEntry {
  policyId: string;
  classification: R26PrototypePolicyClassification;
  introducedInVersion: string;
  title: string;
  scope: string;
  summary: string;
}

export const PHASE_07_R2_6_UX_OVERRIDES: readonly HumanBaUxOverrideEntry[] = [
  {
    overrideId: 'HUMAN_BA_R26_CANCELLATION_INTEGRITY_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.6',
    title: 'Atomic Latest-Working Cancellation Snapshot & Historical Immutability (R26-F01..F03)',
    summary:
      'Captures and freezes exact latest recorded working data atomically upon DRAFT -> CANCELLED with STALE_CONFIRMATION guard; freezes full P10 document & SKU historical metadata immune to subsequent PL changes; and renders complete 4-bucket EPC history plus dual historical/current source transfer status in P2 cancelled attempt detail.',
  },
  {
    overrideId: 'HUMAN_BA_P2_NON_RFID_DRAFT_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.6',
    title: 'P2 Non-RFID Receiving Draft Save, Reopen & Cancellation (R26-F04)',
    summary:
      'Adds Save Draft, Reopen Draft (distinguishing unset "" vs explicit "0"), and Cancel Draft via GlobalFloatingActionMenu for P2 Non-RFID receiving without crediting inventory or completing the outbound transfer on save/cancel.',
  },
  {
    overrideId: 'HUMAN_BA_GLOBAL_SORT_FILTER_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.6',
    title: 'Global EPC & SKU Sort & Filter Pipeline (Góp ý #5)',
    summary:
      'Adds compact Sort & Filter controls and reusable Bottom Sheet across EPC and SKU lists in P1, P2, P3, P5, P7, P8/P9, and P10 (editable and historical read-only), preserving sequence numbering from sorted pre-filter order, original tab totals, hidden invalid completion blocks, and clearing bulk selections on scope change.',
  },
  {
    overrideId: 'HUMAN_BA_DRAFT_RECOVERY_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.6',
    title: 'Compact Inline Save Indicator & Durable Local Draft Recovery (Góp ý #8)',
    summary:
      'Adds compact inline Save Indicator (zero sticky footer, zero Sticky Summary Bar), separate durable device-local recovery storage namespace (hmk_rfid_draft_recovery_v1::), explicit Restore/Discard dialog with second-step discard confirmation, and unsaved new-workflow discovery banner across P1, P2, P5, P7, P8/P9, and P10.',
  },
];

export const PHASE_07_R2_6_PROTOTYPE_POLICIES: readonly R26PrototypePolicyEntry[] =
  [
    {
      policyId: 'PROTOTYPE_INTEGRITY_POLICY_R26_LEGACY_CANCELLED_METADATA',
      classification: 'PROTOTYPE_INTEGRITY_POLICY',
      introducedInVersion: '2.0.6',
      title: 'Legacy Pre-R2.6 Cancelled PN Missing Metadata Fallback',
      scope: 'P10 Cancelled Supplier Receiving Detail',
      summary:
        'Never synthesizes historical quantities from live Packing List for legacy pre-R2.6 cancelled PNs; renders truthful fallback text "Không có dữ liệu tại thời điểm hủy." when frozen snapshot fields are absent.',
    },
    {
      policyId: 'PROTOTYPE_NORMALIZATION_R26_SORT_FILTER_AND_SELECTION',
      classification: 'PROTOTYPE_NORMALIZATION',
      introducedInVersion: '2.0.6',
      title: 'Deterministic Sort, Identity-Level Discrepancy Magnitude & Selection Reset',
      scope: 'Global EPC & SKU Sort/Filter Pipeline (Góp ý #5)',
      summary:
        'Uses stable deterministic tie-breaking, computes SKU discrepancy magnitude as missing + excess (never masking simultaneous shortage+excess as 0), never fabricates scan timestamps, and resets active bulk checkboxes whenever search/QR/filter/sort changes.',
    },
    {
      policyId: 'PROTOTYPE_INTEGRITY_POLICY_R26_RECOVERY_SCHEMA_AND_CONFLICT',
      classification: 'PROTOTYPE_INTEGRITY_POLICY',
      introducedInVersion: '2.0.6',
      title: 'Scoped Local Recovery Schema, Revision Conflict & Cleanup Policy',
      scope: 'Draft Recovery Service (Góp ý #8)',
      summary:
        'Isolates checkpoints by actorId/warehouseId/moduleId/documentId|workingSessionId in hmk_rfid_draft_recovery_v1::, rejects revision/status/actor/warehouse/cycle conflicts without silent overwrite or Auto-Fix replay, tags scanner captures as UNRECORDED, and cleans up checkpoints upon business save/complete/cancel/explicit discard without calling localStorage.clear().',
    },
  ];

export interface ModuleR27ScannerCoverageRow {
  moduleId: 'P1' | 'P2' | 'P3' | 'P5' | 'P7' | 'P8/P9 (RFID)' | 'P8/P9 (QR)' | 'P10';
  scannerScreen: string;
  unifiedRawList: true;
  singleAndBulkRemoval: true;
  activeScanAutoPause: true;
  removedSuppressionAndRescan: true;
  stageBResultTabsPreserved: string;
  specialBusinessRules: string;
}

export const PHASE_07_R2_7_UX_OVERRIDES: readonly HumanBaUxOverrideEntry[] = [
  {
    overrideId: 'HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.7',
    title: 'Unified Raw Scanning List across All 8 Applicable Scanning Screens (Góp ý #9.1)',
    summary:
      'Removes Result Tabs (Chưa quét / Hợp lệ / Không hợp lệ / Cần xử lý (Mất)) from all 8 active Scanning Screens (P1, P2, P3, P5, P7, P8/P9 RFID, P8/P9 QR, P10) and standardizes them onto the P3 LocationRfidScannerScreen master layout with unified raw EPC rows, canonical status indicators (Sẵn sàng quét / Đang quét / Đã tạm dừng), Search + Read-Only QR Search + Sort & Filter, while strictly preserving Result Tabs on all Stage B Result/Detail/Summary screens.',
  },
  {
    overrideId: 'HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.7',
    title: 'Single & Bulk EPC Removal During Scanning with Active-Scan & Suppression Safeguards (Góp ý #9.2)',
    summary:
      'Provides per-row Trash single removal and Checkbox + GlobalFloatingActionMenu "Xóa đã chọn (N)" bulk removal with mandatory Vietnamese confirmation dialogs, exact frozen selection sets, active scanner auto-pause (staying PAUSED after Confirm/Cancel), session-level removed EPC suppression with explicit "Cho phép quét lại EPC đã loại bỏ (N)", and atomic current-cycle revocation safeguards in P8/P9.',
  },
];

export const PHASE_07_R2_7_PROTOTYPE_POLICIES: readonly R26PrototypePolicyEntry[] =
  [
    {
      policyId: 'PROTOTYPE_INTEGRITY_POLICY_R27_ACTIVE_SCAN_PAUSE_AND_FREEZE',
      classification: 'PROTOTYPE_INTEGRITY_POLICY',
      introducedInVersion: '2.0.7',
      title: 'Active-Scan Auto-Pause & Frozen Removal Selection Set',
      scope: 'All 8 Applicable Scanning Screens (RawScanningEpcListSection)',
      summary:
        'Automatically pauses an active SCANNING session whenever Single or Bulk Remove Confirmation opens, keeps the scanner PAUSED after Confirm or Cancel until explicit "Tiếp tục Quét", freezes the exact selected observation IDs on dialog open, and never auto-selects newly arriving EPC reads.',
    },
    {
      policyId: 'PROTOTYPE_INTEGRITY_POLICY_R27_SUPPRESSION_AND_RECOVERY',
      classification: 'PROTOTYPE_INTEGRITY_POLICY',
      introducedInVersion: '2.0.7',
      title: 'Session-Level Removed EPC Suppression & Draft Recovery Alignment',
      scope: 'rawScanSessionUtils, BatchRealtimeScannerController, draftRecoveryService',
      summary:
        'Blocks passive antenna re-reads from silently resurrecting EPCs removed/revoked during the same scanning session until the user triggers "Cho phép quét lại EPC đã loại bỏ (N)", and persists removedObservationIds and suppressedEpcCodes inside UnrecordedScannerPayload so Draft Recovery restore never resurrects removed scanner EPCs.',
    },
  ];

export const PHASE_07_R2_7_SCANNER_COVERAGE_MATRIX: readonly ModuleR27ScannerCoverageRow[] =
  [
    {
      moduleId: 'P1',
      scannerScreen: 'TransferScannerScreen.tsx',
      unifiedRawList: true,
      singleAndBulkRemoval: true,
      activeScanAutoPause: true,
      removedSuppressionAndRescan: true,
      stageBResultTabsPreserved: 'TransferEditorScreen & TransferEpcDetailScreen (Hợp lệ / Không hợp lệ)',
      specialBusinessRules: 'Retains Auto-Fix & Transfer-Out validation on Ghi nhận; removes TransferEpcResultTabs from active scanner.',
    },
    {
      moduleId: 'P2',
      scannerScreen: 'ReceivingScannerScreen.tsx',
      unifiedRawList: true,
      singleAndBulkRemoval: true,
      activeScanAutoPause: true,
      removedSuppressionAndRescan: true,
      stageBResultTabsPreserved: 'RfidReceivingEditorView & ReceivingEpcDetailScreen (Chưa quét / Hợp lệ / Không hợp lệ)',
      specialBusinessRules: 'Preserves P2/P10 strict route separation and prior recorded receiving session integrity.',
    },
    {
      moduleId: 'P3',
      scannerScreen: 'LocationRfidScannerScreen.tsx',
      unifiedRawList: true,
      singleAndBulkRemoval: true,
      activeScanAutoPause: true,
      removedSuppressionAndRescan: true,
      stageBResultTabsPreserved: 'LocationTransferSetupScreen, LocationTransferResultScreen & LocationEpcDetailScreen',
      specialBusinessRules: 'Master Visual Reference; preserves Global & Local SKU scan merge without losing prior scans.',
    },
    {
      moduleId: 'P5',
      scannerScreen: 'StocktakeRfidScannerScreen.tsx',
      unifiedRawList: true,
      singleAndBulkRemoval: true,
      activeScanAutoPause: true,
      removedSuppressionAndRescan: true,
      stageBResultTabsPreserved: 'StocktakeCreateScreen, StocktakeDetailScreen, StocktakeResultScreen & StocktakeEpcDetailScreen',
      specialBusinessRules: 'Never mutates Immutable Expected Snapshot or marks LOST during scanning; empty-scan confirmation preserved.',
    },
    {
      moduleId: 'P7',
      scannerScreen: 'DisposalScannerScreen.tsx',
      unifiedRawList: true,
      singleAndBulkRemoval: true,
      activeScanAutoPause: true,
      removedSuppressionAndRescan: true,
      stageBResultTabsPreserved: 'DisposalCreateScreen, DisposalDocumentDetailScreen & DisposalEpcDetailScreen',
      specialBusinessRules: 'Preserves durable disposal validation & atomic persistence; removes invalid/valid split tabs from scanner.',
    },
    {
      moduleId: 'P8/P9 (RFID)',
      scannerScreen: 'EpcBatchRfidScannerScreen.tsx',
      unifiedRawList: true,
      singleAndBulkRemoval: true,
      activeScanAutoPause: true,
      removedSuppressionAndRescan: true,
      stageBResultTabsPreserved: 'EpcBatchDetailScreen & EpcBatchCompletedScreen (Chưa quét / Hợp lệ / Không hợp lệ)',
      specialBusinessRules: 'Preserves R21-F02 real-time confirmation + atomic current-cycle revokeConfirmedTags with locked historical/mapped tag protection.',
    },
    {
      moduleId: 'P8/P9 (QR)',
      scannerScreen: 'EpcBatchQrScannerScreen.tsx',
      unifiedRawList: true,
      singleAndBulkRemoval: true,
      activeScanAutoPause: true,
      removedSuppressionAndRescan: true,
      stageBResultTabsPreserved: 'EpcBatchDetailScreen & EpcBatchCompletedScreen (Chưa quét / Hợp lệ / Không hợp lệ)',
      specialBusinessRules: 'Preserves strict isolation between Read-Only QR Search (EPC_LIST_SEARCH) and live QR reconciliation capture.',
    },
    {
      moduleId: 'P10',
      scannerScreen: 'ReceivingRfidScannerScreen.tsx',
      unifiedRawList: true,
      singleAndBulkRemoval: true,
      activeScanAutoPause: true,
      removedSuppressionAndRescan: true,
      stageBResultTabsPreserved: 'SupplierReceivingEditorScreen & ReceivingEpcDetailScreen (Hợp lệ / Không hợp lệ)',
      specialBusinessRules: 'Strictly preserves Notice 1626:14 (ZERO Tìm EPC / Radar link on scanner) and blocks Ghi nhận while invalid EPCs remain.',
    },
  ];

export const PHASE_07_R2_7_1_UX_OVERRIDES: readonly HumanBaUxOverrideEntry[] = [
  {
    overrideId: 'HUMAN_BA_GLOBAL_SCANNING_UI_MICRO_PATCH_V1.0',
    classification: 'HUMAN_BA_UX_OVERRIDE',
    introducedInVersion: '2.0.8',
    title: 'Full-Height Raw EPC List & Pure Raw EPC Row Presentation During Scanning',
    summary:
      'Remedies R2.7 Findings 01 & 02 across all 8 applicable Scanning Screens (P1, P2, P3, P5, P7, P8/P9 RFID, P8/P9 QR, P10): removes hardcoded max-h-[380px] nested scrolling and legacy sticky-footer bottom voids so the Raw EPC List stretches full-height to the bottom safe area with internal FAB clearance, and restricts active scanning EPC rows to pure neutral raw fields (Checkbox, neutral Sequence Number, raw EPC Code, SKU Code or "SKU chưa xác định", Copy icon, and Trash / on-tap Lock icon) while preserving 100% of underlying business validation, P8/P9 real-time progress & revocation, P10 contextual blocker resolution (Notice 1626:14 compliant), and all Stage B Result Screens.',
  },
];





