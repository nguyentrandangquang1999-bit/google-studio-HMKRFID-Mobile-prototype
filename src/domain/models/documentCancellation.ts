/**
 * Phase 07 R2.5 — Shared Contracts for Valid EPC Bulk Removal & Draft Document Cancellation
 *
 * Source Authorities:
 * - HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0 (HUMAN_BA_UX_OVERRIDE)
 * - HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0 (HUMAN_BA_UX_OVERRIDE)
 *
 * Bounded Prototype Implementation Policies (NOT established production FRS rules):
 * - BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0
 * - BOUNDED_PROTOTYPE_POLICY_P2_RECEIVING_ATTEMPT_ARCHIVE_V1.0
 */

export const R25_SOURCE_AUTHORITIES = {
  VALID_EPC_BULK_REMOVAL: 'HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0',
  DRAFT_DOCUMENT_CANCELLATION: 'HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0',
  P8_RECEIPT_REVOCATION_POLICY:
    'BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0',
  P2_RECEIVING_ATTEMPT_ARCHIVE_POLICY:
    'BOUNDED_PROTOTYPE_POLICY_P2_RECEIVING_ATTEMPT_ARCHIVE_V1.0',
} as const;

export type CancellableDocumentKind =
  | 'TRANSFER'
  | 'TRANSFER_RECEIVING_ATTEMPT'
  | 'STOCKTAKE'
  | 'EPC_DISPOSAL'
  | 'PACKING_LIST_RECEIPT';

/**
 * Permanently frozen historical cancellation snapshot recorded atomically on DRAFT -> CANCELLED.
 *
 * Invariants:
 * - Represents the exact recorded working document at confirmation time.
 * - Unrecorded raw scanner captures are NEVER treated as accepted results.
 * - Never represents successful completion, stock dispatch, receipt, or write-off.
 * - Preserves committed Auto-fix operation IDs without reversing committed transactions.
 * - Never reconstructed from mutable live inventory or SKU master data.
 */
export interface DocumentCancellationSnapshot<
  TData = Record<string, unknown>,
> {
  cancellationOperationId: string;
  documentId: string;
  documentCode: string;
  documentType: CancellableDocumentKind;
  warehouseId: string;
  previousStatus: string;
  resultingStatus: 'CANCELLED';
  cancelledAt: string;
  cancelledById: string;
  cancelledByName: string;
  sourceDocumentReferences: Record<string, string | null>;
  /** Preserved committed Auto-Fix operation references (never auto-reversed) */
  preservedAutoFixIds: string[];
  /** Explicit statement that frozen pending data is NOT successful completion evidence */
  nonCompletionDisclaimer: string;
  /** Permanently frozen module-specific snapshot payload */
  frozenData: TData;
}

export interface R25ActorInput {
  actorId?: string;
  id?: string;
  actorName?: string;
  name?: string;
  displayName?: string;
  role?: string;
  allowedWarehouseIds?: readonly string[];
}

export interface DraftCancellationBaseResult {
  success: boolean;
  idempotentReplay?: boolean;
  errorCode?:
    | 'NOT_FOUND'
    | 'PERMISSION_DENIED'
    | 'INVALID_STATUS'
    | 'STALE_CONFIRMATION'
    | 'PERSISTENCE_FAILED'
    | 'VALIDATION_FAILED';
  message: string;
  cancellationOperationId?: string;
}

export interface ValidEpcBulkRemovalBaseResult {
  success: boolean;
  idempotentReplay?: boolean;
  removedCount: number;
  removedIds: string[];
  removedEpcCodes: string[];
  errorCode?:
    | 'NOT_FOUND'
    | 'PERMISSION_DENIED'
    | 'INVALID_STATUS'
    | 'EMPTY_SELECTION'
    | 'INELIGIBLE_SELECTION'
    | 'STALE_CONFIRMATION'
    | 'PERSISTENCE_FAILED'
    | 'VALIDATION_FAILED';
  message: string;
  operationId?: string;
}

export const CANCELLATION_NON_COMPLETION_DISCLAIMER =
  'Dữ liệu đóng băng tại thời điểm hủy phiếu nháp — không phải chứng từ hoàn thành giao dịch, xuất/nhập kho hay điều chỉnh tồn kho.';

export function createStableOperationId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `${prefix}-${Date.now()}-${rand}`;
}

export const R26_SOURCE_AUTHORITIES = {
  CANCELLATION_INTEGRITY: 'HUMAN_BA_R26_CANCELLATION_INTEGRITY_V1.0',
  P2_NON_RFID_DRAFT: 'HUMAN_BA_P2_NON_RFID_DRAFT_V1.0',
  GLOBAL_SORT_FILTER: 'HUMAN_BA_GLOBAL_SORT_FILTER_V1.0',
  DRAFT_RECOVERY: 'HUMAN_BA_DRAFT_RECOVERY_V1.0',
} as const;

export function computeCanonicalSelectionSignature(
  identities: readonly string[]
): string {
  return [...new Set(identities.map((id) => id.trim()).filter(Boolean))]
    .sort()
    .join('|');
}

/**
 * Deterministic canonical signature for reviewing a working payload prior to atomic
 * DRAFT -> CANCELLED transition (R26-F01). Uses FNV-1a 32-bit digest combined with length
 * to detect any single-item addition, removal, quantity change, or base revision drift.
 */
export function computeCanonicalPayloadSignature(
  parts: readonly string[]
): string {
  const joined = parts.join('\n');
  let hash = 0x811c9dc5;
  for (let i = 0; i < joined.length; i += 1) {
    hash ^= joined.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
  return `SIG-${joined.length}-${hex}`;
}
