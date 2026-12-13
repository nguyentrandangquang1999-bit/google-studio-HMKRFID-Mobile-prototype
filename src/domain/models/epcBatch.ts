/**
 * Phase 05B — P8: M4-F5 Đối soát lô EPC & M4-F6 Hoàn thành lô EPC (Mobile)
 * Typed Shared Domain Contracts extending SharedDomainDataset.epcBatches.
 *
 * Strictly separates:
 * - Batch document lifecycle (SENT_TO_SUPPLIER -> RECONCILING -> COMPLETED)
 * - Individual supplier EPC tag receipt state (CREATED, CANCELLED_BY_BATCH, LOST,
 *   RECEIPT_CONFIRMED, CANCELLED_OPERATIONAL)
 * - Product inventory EPC master lifecycle (P1–P7: ACTIVE, IN_TRANSIT, LOST, SOLD, DISPOSED)
 *
 * P8 NEVER creates ACTIVE product stock, NEVER assigns arbitrary SKU IDs,
 * and preserves full membership & cancellation evidence for future P9 reopening.
 */

import { DocumentReference } from './types';

export enum EpcBatchStatus {
  SENT_TO_SUPPLIER = 'SENT_TO_SUPPLIER',
  RECONCILING = 'RECONCILING',
  COMPLETED = 'COMPLETED',
}

export enum BatchTagReceiptState {
  CREATED = 'CREATED',
  CANCELLED_BY_BATCH = 'CANCELLED_BY_BATCH',
  LOST = 'LOST',
  RECEIPT_CONFIRMED = 'RECEIPT_CONFIRMED',
  CANCELLED_OPERATIONAL = 'CANCELLED_OPERATIONAL',
}

export enum BatchScanMethod {
  RFID = 'RFID',
  QR = 'QR',
}

export enum P8TagValidationOutcome {
  VALID_CREATED = 'VALID_CREATED',
  VALID_BATCH_CANCELLED_RECOVERY = 'VALID_BATCH_CANCELLED_RECOVERY',
  VALID_LOST_TAG_RECOVERY = 'VALID_LOST_TAG_RECOVERY',
  INVALID_OPERATIONAL_CANCELLED = 'INVALID_OPERATIONAL_CANCELLED',
  INVALID_OTHER_BATCH = 'INVALID_OTHER_BATCH',
  INVALID_EXISTING_OTHER_BATCH = 'INVALID_EXISTING_OTHER_BATCH',
  INVALID_MEMBERSHIP_CONFLICT = 'INVALID_MEMBERSHIP_CONFLICT',
  INVALID_PRODUCT_EPC_CONFLICT = 'INVALID_PRODUCT_EPC_CONFLICT',
  INVALID_DISPOSED = 'INVALID_DISPOSED',
  INVALID_DUPLICATE_SESSION = 'INVALID_DUPLICATE_SESSION',
  ALREADY_CONFIRMED = 'ALREADY_CONFIRMED',
  INVALID_UNKNOWN_EPC = 'INVALID_UNKNOWN_EPC',
  INVALID_UNRESOLVED = 'INVALID_UNRESOLVED',
}

export const BATCH_MEMBERSHIP_CONFLICT_ERROR =
  'EPC tồn tại trong nhiều lô. Vui lòng kiểm tra dữ liệu lô EPC.';

export interface ExpectedEpcMembership {
  tagId: string;
  canonicalEpcCode: string;
  batchId: string;
  receiptState: BatchTagReceiptState;
  originalReceiptState: BatchTagReceiptState;
  createdAt: string;
  confirmedAt: string | null;
  confirmedSessionId: string | null;
  /** Frozen prior receipt state right before confirmation for stable "{prev} -> Đã xác nhận nhận" UI */
  previousStateBeforeConfirmation: BatchTagReceiptState | null;
  /** Phase 07 R2.5: Reconciliation revision in which this tag was most recently confirmed */
  confirmedInRevision?: number | null;
  /** Completion ID if this CREATED tag was cancelled during a partial batch completion */
  cancelledByCompletionId: string | null;
  /** Non-binding future P10 handoff metadata hook (P10 remains PENDING_MODULE) */
  futureMappingEligible?: boolean;
}

export interface RecordedBatchValidResult {
  recordId: string;
  tagId: string;
  canonicalEpcCode: string;
  sessionId: string;
  scanMethod: BatchScanMethod;
  previousReceiptState: BatchTagReceiptState;
  resultingReceiptState: BatchTagReceiptState.RECEIPT_CONFIRMED;
  recordedAt: string;
  /** Reconciliation revision when confirmed (defaults to 1 for legacy records) */
  reconciliationRevision?: number;
  /** Non-destructive revocation marker appended when reversed during current-cycle correction */
  revokedByOperationId?: string | null;
  revokedAt?: string | null;
}

/**
 * Append-only audit evidence for current-cycle P8/P9 receipt-state revocation
 * (Phase 07 R2.5 — Bounded Prototype Implementation Policy).
 */
export interface BatchReceiptRevocationItem {
  tagId: string;
  canonicalEpcCode: string;
  previousStateBeforeRevocation: BatchTagReceiptState.RECEIPT_CONFIRMED;
  restoredReceiptState: BatchTagReceiptState;
  originalConfirmedSessionId: string | null;
  originalConfirmedAt: string | null;
}

export interface BatchReceiptRevocationRecord {
  revocationId: string;
  operationId: string;
  batchId: string;
  reconciliationRevision: number;
  revokedAt: string;
  revokedById: string;
  revokedByName: string;
  policyAuthority: 'BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0';
  items: BatchReceiptRevocationItem[];
}

export interface RecordedBatchInvalidObservation {
  observationId: string;
  rawCode: string;
  canonicalEpcCode: string;
  sessionId: string;
  scanMethod: BatchScanMethod;
  validationOutcome: P8TagValidationOutcome;
  reason: string;
  recordedAt: string;
  resolved: boolean;
  resolvedAt: string | null;
  sourceBatchId?: string | null;
  sourceBatchCode?: string | null;
}

export interface RecordedBatchSessionEvidence {
  sessionId: string;
  recordingRequestId: string;
  scanMethod: BatchScanMethod;
  recordedAt: string;
  validCount: number;
  invalidCount: number;
  acceptedTagIds: string[];
  invalidObservationIds: string[];
  /** Cycle revision in which this session was recorded (additive P9 contract; legacy records default to 1) */
  reconciliationRevision?: number;
  /** Real-time scanEventIds already durably processed for strict event replay idempotency (R21-F02) */
  processedScanEventIds?: string[];
  /** Final Ghi nhận request ID once a real-time scanning session is finalized (R21-F02) */
  finalizedRecordingRequestId?: string | null;
}

export interface PreservedNonCancelledTagSnapshot {
  tagId: string;
  canonicalEpcCode: string;
  receiptState: BatchTagReceiptState;
}

/**
 * Immutable completion evidence record preserving complete P9 handoff contract (Section XL).
 */
export interface BatchCompletionRecord {
  completionId: string;
  completionRequestId?: string;
  reconciliationRevision?: number;
  completedAt: string;
  completedById: string;
  completedByName: string;
  completionKind: 'FULL' | 'PARTIAL';
  expectedCount: number;
  finalConfirmedCount: number;
  finalUnreceivedCount: number;
  finalNewlyCancelledCount: number;
  confirmedTagIds: string[];
  confirmedEvidence: RecordedBatchValidResult[];
  unreceivedTagIds: string[];
  newlyCancelledTagIds: string[];
  newlyCancelledEpcCodes: string[];
  preservedNonCancelledUnreceived: PreservedNonCancelledTagSnapshot[];
}

/**
 * Immutable audit record for each P9 M4-F7 batch reopen transition (COMPLETED -> RECONCILING).
 */
export interface BatchReopenRecord {
  reopenId: string;
  reopenRequestId: string;
  batchId: string;
  previousCompletionId: string;
  previousStatus: EpcBatchStatus.COMPLETED;
  resultingStatus: EpcBatchStatus.RECONCILING;
  reopenedAt: string;
  reopenedById: string;
  reopenedByName: string;
  previousReconciliationRevision: number;
  resultingReconciliationRevision: number;
  confirmedCountAtReopen: number;
  unreceivedCountAtReopen: number;
}

export interface EpcBatchDocument extends DocumentReference<EpcBatchStatus> {
  documentType: 'EPC_BATCH';
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  /** Explicit receivedDate metadata (nullable; never silently fabricated from createdAt) */
  receivedDate: string | null;
  reconciliationStartedAt: string | null;
  expectedEpcMemberships: ExpectedEpcMembership[];
  recordedValidResults: RecordedBatchValidResult[];
  recordedInvalidResults: RecordedBatchInvalidObservation[];
  recordedSessionEvidence: RecordedBatchSessionEvidence[];
  completionHistory: BatchCompletionRecord[];
  completedAt: string | null;
  finalCompletionEvidence: BatchCompletionRecord | null;
  /** Additive P9 reconciliation cycle revision (backward-compatible default = 1) */
  reconciliationRevision?: number;
  /** Most recent P9 reopen timestamp & actor (nullable; never overwrites original reconciliationStartedAt) */
  reopenedAt?: string | null;
  reopenedById?: string | null;
  reopenedByName?: string | null;
  /** Append-only P9 reopen history (backward-compatible default = []) */
  reopenHistory?: BatchReopenRecord[];
  /** Phase 07 R2.5: Append-only receipt revocation history (Bounded Prototype Policy) */
  receiptRevocationHistory?: BatchReceiptRevocationRecord[];
}

export function getBatchReconciliationRevision(
  batch: Pick<EpcBatchDocument, 'reconciliationRevision' | 'reopenHistory'>
): number {
  if (
    typeof batch.reconciliationRevision === 'number' &&
    Number.isInteger(batch.reconciliationRevision) &&
    batch.reconciliationRevision >= 1
  ) {
    return batch.reconciliationRevision;
  }
  return 1 + (batch.reopenHistory?.length ?? 0);
}

export function getLatestBatchCompletionRecord(
  batch: EpcBatchDocument
): BatchCompletionRecord | null {
  if (batch.finalCompletionEvidence) {
    return batch.finalCompletionEvidence;
  }
  if (batch.completionHistory.length > 0) {
    return batch.completionHistory[batch.completionHistory.length - 1];
  }
  return null;
}

export function isEpcBatchDocument(doc: unknown): doc is EpcBatchDocument {
  if (!doc || typeof doc !== 'object') return false;
  const candidate = doc as Partial<EpcBatchDocument>;
  return (
    candidate.documentType === 'EPC_BATCH' &&
    typeof candidate.id === 'string' &&
    typeof candidate.documentCode === 'string' &&
    typeof candidate.warehouseId === 'string' &&
    typeof candidate.supplierCode === 'string' &&
    Array.isArray(candidate.expectedEpcMemberships) &&
    Array.isArray(candidate.recordedValidResults) &&
    Array.isArray(candidate.recordedInvalidResults)
  );
}

export function getBatchStatusLabel(status: EpcBatchStatus): string {
  switch (status) {
    case EpcBatchStatus.SENT_TO_SUPPLIER:
      return 'Đã gửi NCC';
    case EpcBatchStatus.RECONCILING:
      return 'Đang đối soát';
    case EpcBatchStatus.COMPLETED:
      return 'Hoàn thành';
    default:
      return String(status);
  }
}

export function getBatchTagReceiptStateLabel(
  state: BatchTagReceiptState
): string {
  switch (state) {
    case BatchTagReceiptState.CREATED:
      return 'Đã tạo';
    case BatchTagReceiptState.CANCELLED_BY_BATCH:
      return 'Hủy (Lô)';
    case BatchTagReceiptState.LOST:
      return 'Mất';
    case BatchTagReceiptState.RECEIPT_CONFIRMED:
      return 'Đã xác nhận nhận';
    case BatchTagReceiptState.CANCELLED_OPERATIONAL:
      return 'Hủy tác nghiệp';
    default:
      return String(state);
  }
}

export function formatReceiptTransitionLabel(
  previousState: BatchTagReceiptState
): string {
  return `${getBatchTagReceiptStateLabel(previousState)} → ${getBatchTagReceiptStateLabel(BatchTagReceiptState.RECEIPT_CONFIRMED)}`;
}
