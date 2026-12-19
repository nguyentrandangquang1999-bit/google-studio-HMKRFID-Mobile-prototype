/**
 * Phase 08 — Refinement #15: EPC History Traceability (Read-Only Feature)
 * Domain Read-Model Contracts for:
 * - SCREEN 01: Truy vết EPC (List View)
 * - SCREEN 02: Chi tiết EPC & Lịch sử hoạt động (Detail View)
 *
 * Strict Architectural Guarantees:
 * - 100% Read-Only projection over canonical `SharedDomainDataset` (`epcs`, `epcBatches`,
 *   `receivingDocuments`, `locationTransferOperations`, `transferDocuments`, `stocktakeDocuments`,
 *   `disposalDocuments`, `autoFixOperations`, `auditEvents`).
 * - Zero duplicate EPC Master table, zero fabricated historical events/timestamps/actors,
 *   and zero domain state mutations.
 */

export type TraceableEpcOriginKind = 'PRODUCT_EPC' | 'SUPPLIER_BATCH_TAG';

export type EpcStatusBadgeTone =
  | 'GREEN'
  | 'BLUE'
  | 'AMBER'
  | 'RED'
  | 'PURPLE'
  | 'NEUTRAL';

export type EpcTimelineSourceBadgeType =
  | 'EPC BATCH'
  | 'PACKING LIST'
  | 'RECEIPT'
  | 'TRANSFER'
  | 'LOCATION TRANSFER'
  | 'STOCKTAKE'
  | 'DISPOSAL'
  | 'AUTO-FIX'
  | 'AUDIT';

export interface TraceableEpcSummary {
  /** Exact canonical EPC code preserved from authoritative domain entity */
  canonicalEpcCode: string;
  /** Underlying entity ID (`EPC.id` or `ExpectedEpcMembership.tagId`) */
  entityId: string;
  /** Distinguishes mapped operational product EPCs from unmapped supplier batch tags */
  originKind: TraceableEpcOriginKind;
  /** Canonical lifecycle state enum value (`ProductEpcLifecycleState` or `BatchTagReceiptState`) */
  lifecycleCode: string;
  /** Canonical Vietnamese/HMK status badge label */
  statusLabel: string;
  /** Semantic badge color token aligned with HMK Design Language */
  statusTone: EpcStatusBadgeTone;
  /** Actual current warehouse ID of the EPC (null when IN_TRANSIT or non-warehouse state) */
  currentWarehouseId: string | null;
  /** All warehouse IDs associated with this EPC for RBAC warehouse-scope authorization */
  associatedWarehouseIds: string[];
  /** Actual current location ID of the EPC (null when unassigned or non-location state) */
  currentLocationId: string | null;
  /** Row 2 on List Result Card: truthful current warehouse & location / lifecycle placement */
  cardLocationDisplay: string;
  /** Field 2 on Detail General Info Card: `Kho/Chi nhánh hiện tại` */
  detailWarehouseDisplay: string;
  /** Field 3 on Detail General Info Card: `Vị trí hiện tại` (supports full hierarchical path) */
  detailLocationDisplay: string;
  /** Latest authoritative recorded business activity ISO timestamp, or null when none exists */
  latestActivityAt: string | null;
  /** Formatted `dd/MM/yyyy HH:mm` timestamp or truthful fallback when `latestActivityAt` is null */
  latestActivityDisplay: string;
  /** Optional mapped SKU metadata when available */
  skuId: string | null;
  skuCode: string | null;
  skuName: string | null;
  /** Optional originating batch code when available */
  sourceBatchCode: string | null;
}

export interface EpcTimelineEvent {
  /** Stable deterministic event ID for React rendering & tie-breaking */
  eventId: string;
  /** Authoritative ISO timestamp recorded on the committed business record, or null if absent */
  occurredAt: string | null;
  /** Formatted `dd/MM/yyyy HH:mm` or truthful fallback */
  timestampDisplay: string;
  /** Parsed epoch milliseconds for chronological sorting (`Number.MAX_SAFE_INTEGER` if null) */
  sortEpochMs: number;
  /** Causal tie-breaker order when two events share the exact same timestamp */
  sequenceOrder: number;
  /** Bold primary business action title (e.g. `Tạo`, `Xác nhận nhận`, `Nhập hàng & Gán SKU`, `Chuyển vị trí`) */
  actionName: string;
  /** Historical location/warehouse context recorded on that specific event (never overwritten by current state) */
  locationContext: string;
  /** Authoritative recorded actor display name/role if present; null when unrecorded (never fabricated) */
  actorDisplay: string | null;
  /** Light-blue source operation type badge label */
  sourceBadgeLabel: EpcTimelineSourceBadgeType;
  /** Optional authoritative document code (e.g. `Lô 001`, `PN-001`, `PC-0001`, `CVT-001`) */
  documentCode: string | null;
}

export interface EpcTraceabilityListQueryResult {
  /** Authorized matching EPC summaries sorted deterministically (exact match #1) */
  items: TraceableEpcSummary[];
  /** Total authorized matching items before UI pagination limit */
  totalMatchedCount: number;
  /** Normalized search query applied */
  normalizedQuery: string;
  /** Populated when an exact searched EPC exists in repository but outside actor's allowedWarehouseIds */
  unauthorizedExactMatchCode: string | null;
  unauthorizedMessage: string | null;
}

export type EpcDetailLookupOutcomeKind =
  | 'FOUND'
  | 'NOT_FOUND'
  | 'UNAUTHORIZED'
  | 'ERROR';

export interface EpcDetailLookupResult {
  kind: EpcDetailLookupOutcomeKind;
  requestedEpcCode: string;
  summary: TraceableEpcSummary | null;
  /** Chronologically ordered events: Oldest -> Newer -> Latest */
  timelineEvents: EpcTimelineEvent[];
  /** Optional truthful diagnostic note if multi-batch or state anomaly is detected (never mutates data) */
  dataConsistencyNote: string | null;
  errorMessage: string | null;
}
