import { ProductEpcLifecycleState } from '../../../domain/models/epcLifecycle';
import {
  appendAuditEvent,
  appendDiscrepancyEvent,
  appendNotificationIntent,
} from '../../../domain/models/evidence';
import {
  buildSkuLookupMap,
  creditInventoryBucketStrict,
  InventoryType,
} from '../../../domain/models/inventoryAccounting';
import {
  AppCapability,
  checkActorPermission,
  PermissionCheckInputActor,
} from '../../../domain/models/permissions';
import {
  CANCELLATION_NON_COMPLETION_DISCLAIMER,
  computeCanonicalPayloadSignature,
  computeCanonicalSelectionSignature,
  createStableOperationId,
  DocumentCancellationSnapshot,
  DraftCancellationBaseResult,
  R25_SOURCE_AUTHORITIES,
  R26_SOURCE_AUTHORITIES,
  ValidEpcBulkRemovalBaseResult,
} from '../../../domain/models/documentCancellation';
import {
  CancelledReceivingAttemptRecord,
  deriveReceiptCodeFromTransferCode,
  deriveStableReceiptId,
  isTransferDocument,
  NonRfidActualLine,
  P2EpcValidationOutcome,
  P2RecordedEpc,
  TransferDocument,
  TransferGoodsType,
  TransferReceipt,
  TransferReceiptDiscrepancy,
  TransferReceiptDiscrepancyType,
  TransferReceivingAttemptCancellationData,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../../../domain/models/transfer';
import { SharedDomainDataset } from '../../../domain/models/types';
import { applyAutoFixItemInPlace } from '../../../services/autofix/epcAutoFixService';
import {
  MockDomainRepository,
  PersistenceOutcome,
} from '../../../services/repositories/mockRepository';
import { DEFAULT_P2_ACTOR } from './receivingFixtureProvider';
import {
  computeReceivingSkuGroups,
  getReceiptCodeForTransfer,
} from './receivingSelectors';
import {
  isUnexpectedEligibleP2Outcome,
  isValidP2Outcome,
  mergeP2ValidatedEpcs,
  validateNonRfidActualQuantityInput,
  validateScannedBatchForReceipt,
  validateScannedEpcForReceipt,
} from './receivingValidation';

export type ReceivingErrorCode =
  | 'TRANSFER_NOT_FOUND'
  | 'TRANSFER_NOT_ELIGIBLE_FOR_RECEIVING'
  | 'WAREHOUSE_MISMATCH'
  | 'GOODS_TYPE_MISMATCH'
  | 'RECEIPT_ALREADY_COMPLETED'
  | 'MISSING_DISPATCH_HANDOFF'
  | 'HAS_INVALID_EPCS'
  | 'MISSING_EXPECTED_EPCS'
  | 'UNSCANNED_EPC_STATE_CONFLICT'
  | 'STALE_SHORTAGE_CONFIRMATION'
  | 'NO_EXPECTED_ITEMS'
  | 'PENDING_SCAN_ATTEMPT'
  | 'INVALID_NON_RFID_QUANTITY'
  | 'MISSING_NON_RFID_LINE'
  | 'EPC_STATE_DRIFTED'
  | 'CONTROLLED_FAILURE_INJECTED'
  | 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
  | 'PERSISTENCE_FAILED'
  | 'PERMISSION_DENIED'
  | 'TRANSACTION_FAILED';

export interface UnscannedEpcConflict {
  epcId: string;
  epcCode: string;
  expectedSkuId: string;
  observedLifecycle: string | null;
  observedWarehouseId: string | null;
  observedActiveTransferId: string | null;
  observedSkuId: string | null;
  reason: string;
}

export interface ReceivingEligibilityResult {
  eligible: boolean;
  requiresShortageConfirmation?: boolean;
  missingExpectedEpcCount?: number;
  shortageSignature?: string;
  unscannedConflicts?: UnscannedEpcConflict[];
  errorCode?: ReceivingErrorCode;
  errorMessage?: string;
  revalidatedValidEpcs?: P2RecordedEpc[];
  revalidatedUnexpectedEligibleEpcs?: P2RecordedEpc[];
  revalidatedInvalidEpcs?: P2RecordedEpc[];
}

export interface ReceivingMutationResult {
  success: boolean;
  alreadyCompleted?: boolean;
  document?: TransferDocument;
  receipt?: TransferReceipt;
  errorCode?: ReceivingErrorCode;
  errorMessage?: string;
  unscannedConflicts?: UnscannedEpcConflict[];
  refreshedValidEpcs?: P2RecordedEpc[];
  refreshedUnexpectedEligibleEpcs?: P2RecordedEpc[];
  refreshedInvalidEpcs?: P2RecordedEpc[];
  persistenceOutcome?: PersistenceOutcome;
  persistenceError?: string;
}

export interface P2RecordScanBatchResult {
  success: boolean;
  errorCode?: ReceivingErrorCode;
  errorMessage?: string;
  recordedValidEpcs: P2RecordedEpc[];
  recordedUnexpectedEligibleEpcs: P2RecordedEpc[];
  recordedInvalidEpcs: P2RecordedEpc[];
  newlyAddedValidCount: number;
  newlyAddedUnexpectedEligibleCount: number;
  newlyAddedInvalidCount: number;
  autoFixedUnexpectedCount: number;
  duplicateCount: number;
  persistenceOutcome?: PersistenceOutcome;
}

function resolveActorIdentity(actor?: PermissionCheckInputActor): {
  id: string;
  name: string;
  role?: string;
} {
  if (!actor) {
    return { id: DEFAULT_P2_ACTOR.id, name: DEFAULT_P2_ACTOR.name };
  }
  return {
    id: actor.actorId ?? actor.id ?? DEFAULT_P2_ACTOR.id,
    name: actor.actorName ?? actor.name ?? DEFAULT_P2_ACTOR.name,
    role: actor.role,
  };
}

function resolveDestinationDefaultLocationId(
  dataset: SharedDomainDataset,
  destinationWarehouseId: string
): string | null {
  const wh = dataset.warehouses.find((w) => w.id === destinationWarehouseId);
  return wh?.defaultReceivingLocationId ?? null;
}

function resolveDestinationReturnInventoryType(
  dataset: SharedDomainDataset,
  destinationWarehouseId: string
): InventoryType {
  const wh = dataset.warehouses.find((w) => w.id === destinationWarehouseId);
  if (wh?.warehouseType === 'CENTRAL' || destinationWarehouseId === 'WH-KTT') {
    return InventoryType.TEMP_CENTRAL;
  }
  return InventoryType.TEMP_BRANCH;
}

function findTransferInDataset(
  dataset: SharedDomainDataset,
  transferId: string
): { index: number; doc: TransferDocument | null } {
  const index = dataset.transferDocuments.findIndex(
    (d) => d.id === transferId && isTransferDocument(d)
  );
  if (index < 0) return { index: -1, doc: null };
  return { index, doc: dataset.transferDocuments[index] as TransferDocument };
}

/**
 * Builds or updates the stable 1:1 TransferReceipt metadata for a transfer.
 */
export function buildStableReceiptBase(
  doc: TransferDocument,
  now: string
): TransferReceipt {
  const existing = doc.receipt;
  const nextAttemptSequence =
    existing?.attemptSequence ??
    (doc.cancelledReceivingAttempts?.length ?? 0) + 1;
  const defaultReceiptId =
    nextAttemptSequence > 1
      ? `${deriveStableReceiptId(doc.id)}-A${nextAttemptSequence}`
      : deriveStableReceiptId(doc.id);
  return {
    receiptId: existing?.receiptId ?? defaultReceiptId,
    receiptCode:
      existing?.receiptCode ?? deriveReceiptCodeFromTransferCode(doc.documentCode),
    attemptSequence: nextAttemptSequence,
    transferId: doc.id,
    operationId: existing?.operationId,
    sourceWarehouseId: doc.sourceWarehouseId,
    destinationWarehouseId: doc.destinationWarehouseId,
    goodsType: doc.goodsType,
    progressStatus:
      existing?.progressStatus ?? TransferReceivingProgressStatus.NOT_STARTED,
    recordedValidEpcs: existing?.recordedValidEpcs
      ? existing.recordedValidEpcs.map((e) => ({ ...e }))
      : [],
    recordedUnexpectedEligibleEpcs: existing?.recordedUnexpectedEligibleEpcs
      ? existing.recordedUnexpectedEligibleEpcs.map((e) => ({ ...e }))
      : [],
    recordedInvalidEpcs: existing?.recordedInvalidEpcs
      ? existing.recordedInvalidEpcs.map((e) => ({ ...e }))
      : [],
    missingDispatchedEpcCodes: existing?.missingDispatchedEpcCodes
      ? [...existing.missingDispatchedEpcCodes]
      : [],
    shortageConfirmed: existing?.shortageConfirmed ?? false,
    nonRfidActualLines: existing?.nonRfidActualLines
      ? existing.nonRfidActualLines.map((l) => ({ ...l }))
      : [],
    discrepancies: existing?.discrepancies
      ? existing.discrepancies.map((d) => ({ ...d }))
      : [],
    updatedAt: now,
    completedAt: existing?.completedAt ?? null,
    receivedById: existing?.receivedById ?? null,
    receivedByName: existing?.receivedByName ?? null,
  };
}

/**
 * Durable `Ghi nhận` scan batch & Auto-Fix boundary for P2 Transfer Receiving (`APP-M2-F2-AE-08`, `FINAL-F01`):
 * - Immediately executes operational Auto-Fix (`FOUND_LOST_*`, `ACTIVE_WRONG_WAREHOUSE`) for `UNEXPECTED_ELIGIBLE_AUTO_FIX` tags.
 * - Enforces `{ requireDurablePersistence: true }` so storage failures never mutate live EPCs or inventory.
 * - Marks `autoFixCommittedAtRecord = true` so subsequent completion never double-credits unexpected EPCs.
 */
export function commitP2ScanRecordBatch(
  repository: MockDomainRepository,
  params: {
    transferId: string;
    operationId: string;
    activeWarehouseId: string;
    rawEpcCodes: string[];
    existingValidEpcs: P2RecordedEpc[];
    existingUnexpectedEligibleEpcs?: P2RecordedEpc[];
    existingInvalidEpcs: P2RecordedEpc[];
    actor?: PermissionCheckInputActor;
  }
): P2RecordScanBatchResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECEIVE_TRANSFER,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
      recordedValidEpcs: params.existingValidEpcs,
      recordedUnexpectedEligibleEpcs: params.existingUnexpectedEligibleEpcs ?? [],
      recordedInvalidEpcs: params.existingInvalidEpcs,
      newlyAddedValidCount: 0,
      newlyAddedUnexpectedEligibleCount: 0,
      newlyAddedInvalidCount: 0,
      autoFixedUnexpectedCount: 0,
      duplicateCount: 0,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Kho lưu trữ đang bị khóa bảo vệ chờ khôi phục; không thể ghi nhận phiên quét.',
      recordedValidEpcs: params.existingValidEpcs,
      recordedUnexpectedEligibleEpcs: params.existingUnexpectedEligibleEpcs ?? [],
      recordedInvalidEpcs: params.existingInvalidEpcs,
      newlyAddedValidCount: 0,
      newlyAddedUnexpectedEligibleCount: 0,
      newlyAddedInvalidCount: 0,
      autoFixedUnexpectedCount: 0,
      duplicateCount: 0,
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  const snap = repository.getSnapshot();
  const { doc } = findTransferInDataset(snap, params.transferId);
  if (
    !doc ||
    doc.status !== TransferStatus.IN_TRANSIT ||
    doc.destinationWarehouseId !== params.activeWarehouseId ||
    !doc.handoff
  ) {
    return {
      success: false,
      errorCode: 'TRANSFER_NOT_ELIGIBLE_FOR_RECEIVING',
      errorMessage: 'Phiếu nhận không còn hợp lệ để ghi nhận EPC.',
      recordedValidEpcs: params.existingValidEpcs,
      recordedUnexpectedEligibleEpcs: params.existingUnexpectedEligibleEpcs ?? [],
      recordedInvalidEpcs: params.existingInvalidEpcs,
      newlyAddedValidCount: 0,
      newlyAddedUnexpectedEligibleCount: 0,
      newlyAddedInvalidCount: 0,
      autoFixedUnexpectedCount: 0,
      duplicateCount: 0,
    };
  }

  const nowIso = new Date().toISOString();
  const initialValidated = validateScannedBatchForReceipt(
    snap,
    doc,
    params.rawEpcCodes,
    nowIso
  );
  const autoFixCandidates = initialValidated.filter(
    (item) =>
      item.validationOutcome ===
      P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_AUTO_FIX
  );

  let autoFixedUnexpectedCount = 0;
  let persistenceOutcome = diagnostics.persistenceOutcome;
  const actorIdentity = resolveActorIdentity(params.actor);
  const autoFixedByCode = new Map<string, string>();

  if (autoFixCandidates.length > 0) {
    let failureMessage: string | undefined;
    const tx = repository.commitDomainUpdateWithResult(
      (working) => {
        const defaultLoc = resolveDestinationDefaultLocationId(
          working,
          params.activeWarehouseId
        );
        let applied = 0;
        for (const candidate of autoFixCandidates) {
          const afxRes = applyAutoFixItemInPlace(working, {
            operationScopeKey: `P2-REC-${params.operationId}`,
            moduleId: 'P2',
            activeWarehouseId: params.activeWarehouseId,
            epcCode: candidate.epcCode,
            targetLocationId: defaultLoc,
            relatedDocumentId: doc.id,
            relatedDocumentCode: getReceiptCodeForTransfer(doc),
            actorId: actorIdentity.id,
            actorName: actorIdentity.name,
            actorRole: actorIdentity.role,
            nowIso,
          });
          if (!afxRes.ok) {
            failureMessage = afxRes.message;
            throw new Error(afxRes.message);
          }
          if (!afxRes.alreadyApplied) {
            applied += 1;
          }
          autoFixedByCode.set(
            candidate.epcCode.trim().toUpperCase(),
            afxRes.record.autoTransferDocumentCode ?? afxRes.record.autoFixId
          );
        }
        autoFixedUnexpectedCount = applied;
        return working;
      },
      { requireDurablePersistence: true }
    );

    persistenceOutcome = tx.persistenceOutcome;
    if (!tx.committed) {
      const isPersistenceFailure = tx.rejectionCode === 'PERSISTENCE_FAILED';
      return {
        success: false,
        errorCode: isPersistenceFailure
          ? 'PERSISTENCE_FAILED'
          : 'TRANSACTION_FAILED',
        errorMessage: isPersistenceFailure
          ? 'Không thể lưu bền vững kết quả tự động điều chỉnh EPC ngoài phiếu chuyển. Dữ liệu chưa bị thay đổi.'
          : failureMessage ??
            tx.updaterError ??
            'Không thể thực hiện tự động điều chỉnh EPC ngoài phiếu chuyển.',
        recordedValidEpcs: params.existingValidEpcs,
        recordedUnexpectedEligibleEpcs:
          params.existingUnexpectedEligibleEpcs ?? [],
        recordedInvalidEpcs: params.existingInvalidEpcs,
        newlyAddedValidCount: 0,
        newlyAddedUnexpectedEligibleCount: 0,
        newlyAddedInvalidCount: 0,
        autoFixedUnexpectedCount: 0,
        duplicateCount: 0,
        persistenceOutcome: tx.persistenceOutcome,
      };
    }
  }

  const postSnap = repository.getSnapshot();
  const postDoc = findTransferInDataset(postSnap, params.transferId).doc ?? doc;
  const finalIncoming = validateScannedBatchForReceipt(
    postSnap,
    postDoc,
    params.rawEpcCodes,
    nowIso
  ).map((item) => {
    const codeKey = item.epcCode.trim().toUpperCase();
    if (autoFixedByCode.has(codeKey)) {
      return {
        ...item,
        autoFixCommittedAtRecord: true,
        autoFixSummary: `Đã tự động điều chỉnh về kho nhận (${autoFixedByCode.get(
          codeKey
        )})`,
      };
    }
    return item;
  });

  const merged = mergeP2ValidatedEpcs(
    params.existingValidEpcs,
    params.existingInvalidEpcs,
    finalIncoming,
    params.existingUnexpectedEligibleEpcs ?? []
  );

  return {
    success: true,
    recordedValidEpcs: merged.recordedValidEpcs,
    recordedUnexpectedEligibleEpcs: merged.recordedUnexpectedEligibleEpcs,
    recordedInvalidEpcs: merged.recordedInvalidEpcs,
    newlyAddedValidCount: merged.newlyAddedValidCount,
    newlyAddedUnexpectedEligibleCount: merged.newlyAddedUnexpectedEligibleCount,
    newlyAddedInvalidCount: merged.newlyAddedInvalidCount,
    autoFixedUnexpectedCount,
    duplicateCount: merged.duplicateCount,
    persistenceOutcome,
  };
}

/**
 * Evaluates full P2 RFID completion eligibility against a live dataset snapshot (Section XIX + Phase 07 R2.0).
 * - Blocks completion if any `INVALID` EPCs remain (`HAS_INVALID_EPCS`).
 * - Unexpected eligible EPCs (`UNEXPECTED_ELIGIBLE_*`) NEVER block completion and NEVER satisfy expected counts.
 * - Supports explicit `shortageConfirmed` partial/zero expected receipt (`0 <= validCount < expectedCount`).
 */
/**
 * Computes a deterministic signature of the live RFID shortage confirmation state
 * (scanned valid EPCs + unscanned dispatched EPCs and their exact live master state).
 * Used to reject stale shortage confirmations if underlying EPC states changed (R21-F03).
 */
export function buildRfidShortageSignature(
  dataset: SharedDomainDataset,
  doc: TransferDocument,
  revalidatedValidEpcs: P2RecordedEpc[]
): string {
  const validCodes = revalidatedValidEpcs
    .map((e) => e.epcCode.trim().toUpperCase())
    .sort();
  const validSet = new Set(validCodes);
  const dispatched = doc.handoff?.dispatchedEpcs ?? [];
  const missingTokens = dispatched
    .filter((d) => !validSet.has(d.epcCode.trim().toUpperCase()))
    .map((d) => {
      const entity = dataset.epcs.find(
        (e) =>
          e.id === d.epcId ||
          e.epcCode.trim().toUpperCase() === d.epcCode.trim().toUpperCase()
      );
      return `${d.epcCode.trim().toUpperCase()}:${entity ? `${entity.lifecycleState}@${entity.warehouseId ?? 'NULL'}@${entity.activeTransferId ?? 'NULL'}@${entity.skuId}` : 'MISSING'}`;
    })
    .sort();

  return [
    `TRF=${doc.id}:${doc.status}:${doc.destinationWarehouseId}`,
    `VALID=[${validCodes.join(',')}]`,
    `MISSING=[${missingTokens.join(',')}]`,
  ].join('::');
}

export function evaluateRfidReceiptEligibilityAgainstDataset(
  dataset: SharedDomainDataset,
  params: {
    transferId: string;
    activeWarehouseId: string;
    recordedValidEpcs: P2RecordedEpc[];
    recordedUnexpectedEligibleEpcs?: P2RecordedEpc[];
    recordedInvalidEpcs: P2RecordedEpc[];
    hasPendingScanAttempt?: boolean;
    shortageConfirmed?: boolean;
    reviewedShortageSignature?: string;
  }
): ReceivingEligibilityResult {
  const {
    transferId,
    activeWarehouseId,
    recordedValidEpcs,
    recordedUnexpectedEligibleEpcs = [],
    recordedInvalidEpcs,
    hasPendingScanAttempt = false,
    shortageConfirmed = false,
    reviewedShortageSignature,
  } = params;

  const { doc } = findTransferInDataset(dataset, transferId);
  if (!doc) {
    return {
      eligible: false,
      errorCode: 'TRANSFER_NOT_FOUND',
      errorMessage: 'Không tìm thấy phiếu chuyển cần nhận.',
    };
  }

  if (
    doc.status === TransferStatus.COMPLETED ||
    doc.receipt?.progressStatus === TransferReceivingProgressStatus.COMPLETED
  ) {
    return {
      eligible: false,
      errorCode: 'RECEIPT_ALREADY_COMPLETED',
      errorMessage: `Phiếu nhận ${getReceiptCodeForTransfer(doc)} đã hoàn thành trước đó.`,
    };
  }

  if (doc.status !== TransferStatus.IN_TRANSIT) {
    return {
      eligible: false,
      errorCode: 'TRANSFER_NOT_ELIGIBLE_FOR_RECEIVING',
      errorMessage: 'Phiếu chuyển chưa sẵn sàng để nhận hàng.',
    };
  }

  if (doc.destinationWarehouseId !== activeWarehouseId) {
    return {
      eligible: false,
      errorCode: 'WAREHOUSE_MISMATCH',
      errorMessage:
        'Kho hiện tại không khớp với kho đích của phiếu chuyển này.',
    };
  }

  if (doc.goodsType !== TransferGoodsType.RFID) {
    return {
      eligible: false,
      errorCode: 'GOODS_TYPE_MISMATCH',
      errorMessage: 'Phiếu này không phải phiếu nhận loại RFID.',
    };
  }

  if (!doc.handoff || !doc.handoff.pendingReceipt) {
    return {
      eligible: false,
      errorCode: 'MISSING_DISPATCH_HANDOFF',
      errorMessage: 'Thiếu dữ liệu bàn giao xuất kho hợp lệ từ phiếu chuyển.',
    };
  }

  if (doc.handoff.dispatchedEpcs.length === 0) {
    return {
      eligible: false,
      errorCode: 'NO_EXPECTED_ITEMS',
      errorMessage: 'Phiếu chuyển không có EPC dự kiến nào để nhận.',
    };
  }

  if (hasPendingScanAttempt) {
    return {
      eligible: false,
      errorCode: 'PENDING_SCAN_ATTEMPT',
      errorMessage:
        'Vui lòng ghi nhận hoặc hủy phiên quét đang mở trước khi hoàn thành.',
    };
  }

  // Revalidate every recorded EPC against live dataset state
  const now = new Date().toISOString();
  const revalidatedValid: P2RecordedEpc[] = [];
  const revalidatedUnexpected: P2RecordedEpc[] = [];
  const revalidatedInvalid: P2RecordedEpc[] = [];
  const seenCodes = new Set<string>();

  for (const epc of [
    ...recordedValidEpcs,
    ...recordedUnexpectedEligibleEpcs,
    ...recordedInvalidEpcs,
  ]) {
    const codeKey = epc.epcCode.trim().toUpperCase();
    if (!codeKey || seenCodes.has(codeKey)) continue;
    seenCodes.add(codeKey);
    const fresh = validateScannedEpcForReceipt(dataset, doc, codeKey, now);
    if (epc.autoFixCommittedAtRecord) {
      fresh.autoFixCommittedAtRecord = true;
      fresh.autoFixSummary = epc.autoFixSummary ?? null;
    }
    if (isValidP2Outcome(fresh.validationOutcome)) {
      revalidatedValid.push(fresh);
    } else if (isUnexpectedEligibleP2Outcome(fresh.validationOutcome)) {
      revalidatedUnexpected.push(fresh);
    } else {
      revalidatedInvalid.push(fresh);
    }
  }

  if (revalidatedInvalid.length > 0) {
    return {
      eligible: false,
      errorCode: 'HAS_INVALID_EPCS',
      errorMessage:
        'Vui lòng xử lý tất cả EPC không hợp lệ trước khi hoàn thành.',
      revalidatedValidEpcs: revalidatedValid,
      revalidatedUnexpectedEligibleEpcs: revalidatedUnexpected,
      revalidatedInvalidEpcs: revalidatedInvalid,
    };
  }

  const grouping = computeReceivingSkuGroups(
    doc.handoff.dispatchedEpcs,
    revalidatedValid,
    revalidatedInvalid
  );

  // R21-F03: Revalidate EVERY unscanned expected dispatched EPC against live EPC Master
  // before allowing shortage confirmation or completion.
  const validCodeSet = new Set(
    revalidatedValid.map((e) => e.epcCode.trim().toUpperCase())
  );
  const unscannedConflicts: UnscannedEpcConflict[] = [];

  for (const expected of doc.handoff.dispatchedEpcs) {
    const codeKey = expected.epcCode.trim().toUpperCase();
    if (validCodeSet.has(codeKey)) continue;

    const epcEntity = dataset.epcs.find(
      (e) =>
        e.id === expected.epcId ||
        e.epcCode.trim().toUpperCase() === codeKey
    );

    if (!epcEntity) {
      unscannedConflicts.push({
        epcId: expected.epcId,
        epcCode: expected.epcCode,
        expectedSkuId: expected.skuId,
        observedLifecycle: null,
        observedWarehouseId: null,
        observedActiveTransferId: null,
        observedSkuId: null,
        reason: `EPC chưa quét ${expected.epcCode} không còn tồn tại trong danh mục EPC Master.`,
      });
      continue;
    }

    if (epcEntity.skuId !== expected.skuId) {
      unscannedConflicts.push({
        epcId: expected.epcId,
        epcCode: expected.epcCode,
        expectedSkuId: expected.skuId,
        observedLifecycle: epcEntity.lifecycleState,
        observedWarehouseId: epcEntity.warehouseId,
        observedActiveTransferId: epcEntity.activeTransferId ?? null,
        observedSkuId: epcEntity.skuId,
        reason: `EPC chưa quét ${expected.epcCode} bị sai lệch SKU (${epcEntity.skuId} ≠ ${expected.skuId}).`,
      });
      continue;
    }

    const isEligibleInTransitForThisTransfer =
      epcEntity.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT &&
      epcEntity.activeTransferId === doc.id &&
      (epcEntity.intendedDestinationWarehouseId == null ||
        epcEntity.intendedDestinationWarehouseId ===
          doc.destinationWarehouseId);

    if (!isEligibleInTransitForThisTransfer) {
      let reason: string;
      if (epcEntity.lifecycleState === ProductEpcLifecycleState.SOLD) {
        reason = `EPC chưa quét ${expected.epcCode} hiện đã ở trạng thái Đã bán (SOLD), không thể đánh dấu thiếu/Mất.`;
      } else if (
        epcEntity.lifecycleState ===
          ProductEpcLifecycleState.CANCELLED_OPERATIONAL ||
        epcEntity.lifecycleState === ProductEpcLifecycleState.DISPOSED
      ) {
        reason = `EPC chưa quét ${expected.epcCode} đã bị Xuất hủy (${epcEntity.lifecycleState}), không thể đánh dấu thiếu/Mất.`;
      } else if (
        epcEntity.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT &&
        epcEntity.activeTransferId !== doc.id
      ) {
        reason = `EPC chưa quét ${expected.epcCode} đang vận chuyển trên phiếu khác (${epcEntity.activeTransferId ?? 'không xác định'}).`;
      } else if (epcEntity.lifecycleState === ProductEpcLifecycleState.ACTIVE) {
        reason = `EPC chưa quét ${expected.epcCode} hiện đang Active tại kho ${epcEntity.warehouseId ?? 'không xác định'}, xung đột quyền sở hữu với phiếu chuyển này.`;
      } else if (epcEntity.lifecycleState === ProductEpcLifecycleState.LOST) {
        reason = `EPC chưa quét ${expected.epcCode} đã ở trạng thái Mất (LOST) từ trước và không còn ở trạng thái Đang chuyển trên phiếu này.`;
      } else {
        reason = `EPC chưa quét ${expected.epcCode} có trạng thái thực tế (${epcEntity.lifecycleState}) không còn khớp trạng thái Đang chuyển của phiếu.`;
      }

      unscannedConflicts.push({
        epcId: expected.epcId,
        epcCode: expected.epcCode,
        expectedSkuId: expected.skuId,
        observedLifecycle: epcEntity.lifecycleState,
        observedWarehouseId: epcEntity.warehouseId,
        observedActiveTransferId: epcEntity.activeTransferId ?? null,
        observedSkuId: epcEntity.skuId,
        reason,
      });
    }
  }

  if (unscannedConflicts.length > 0) {
    return {
      eligible: false,
      requiresShortageConfirmation: false,
      missingExpectedEpcCount: grouping.totalMissingEpcCount,
      unscannedConflicts,
      errorCode: 'UNSCANNED_EPC_STATE_CONFLICT',
      errorMessage:
        unscannedConflicts.length === 1
          ? `Xung đột trạng thái EPC chưa quét: ${unscannedConflicts[0].reason}`
          : `Phát hiện ${unscannedConflicts.length} EPC chưa quét bị xung đột trạng thái: ${unscannedConflicts[0].reason}`,
      revalidatedValidEpcs: revalidatedValid,
      revalidatedUnexpectedEligibleEpcs: revalidatedUnexpected,
      revalidatedInvalidEpcs: revalidatedInvalid,
    };
  }

  const shortageSignature =
    grouping.totalMissingEpcCount > 0
      ? buildRfidShortageSignature(dataset, doc, revalidatedValid)
      : undefined;

  if (grouping.totalMissingEpcCount > 0 && !shortageConfirmed) {
    return {
      eligible: false,
      requiresShortageConfirmation: true,
      missingExpectedEpcCount: grouping.totalMissingEpcCount,
      shortageSignature,
      errorCode: 'MISSING_EXPECTED_EPCS',
      errorMessage:
        'Vui lòng xử lý EPC không hợp lệ và quét đủ số lượng EPC (hoặc xác nhận nhận thiếu) để hoàn thành.',
      revalidatedValidEpcs: revalidatedValid,
      revalidatedUnexpectedEligibleEpcs: revalidatedUnexpected,
      revalidatedInvalidEpcs: revalidatedInvalid,
    };
  }

  if (
    grouping.totalMissingEpcCount > 0 &&
    shortageConfirmed &&
    reviewedShortageSignature !== undefined &&
    reviewedShortageSignature.trim() !== shortageSignature
  ) {
    return {
      eligible: false,
      requiresShortageConfirmation: true,
      missingExpectedEpcCount: grouping.totalMissingEpcCount,
      shortageSignature,
      errorCode: 'STALE_SHORTAGE_CONFIRMATION',
      errorMessage:
        'Danh sách hoặc trạng thái các EPC thiếu đã thay đổi sau khi xem xác nhận. Vui lòng kiểm tra và xác nhận lại.',
      revalidatedValidEpcs: revalidatedValid,
      revalidatedUnexpectedEligibleEpcs: revalidatedUnexpected,
      revalidatedInvalidEpcs: revalidatedInvalid,
    };
  }

  return {
    eligible: true,
    requiresShortageConfirmation: false,
    missingExpectedEpcCount: grouping.totalMissingEpcCount,
    shortageSignature,
    revalidatedValidEpcs: revalidatedValid,
    revalidatedUnexpectedEligibleEpcs: revalidatedUnexpected,
    revalidatedInvalidEpcs: [],
  };
}

/**
 * Saves RFID receiving progress ("Lưu tạm") attached to the canonical TransferDocument (`FINAL-F01`).
 */
export function saveRfidReceiptProgress(
  repository: MockDomainRepository,
  params: {
    transferId: string;
    activeWarehouseId: string;
    recordedValidEpcs: P2RecordedEpc[];
    recordedUnexpectedEligibleEpcs?: P2RecordedEpc[];
    recordedInvalidEpcs: P2RecordedEpc[];
    actor?: PermissionCheckInputActor;
  }
): ReceivingMutationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECEIVE_TRANSFER,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Không thể lưu tạm vì kho lưu trữ đang bị khóa bảo vệ chờ khôi phục.',
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  let savedDoc: TransferDocument | undefined;
  let savedReceipt: TransferReceipt | undefined;
  let failureCode: ReceivingErrorCode | undefined;
  let failureMessage: string | undefined;

  const commitResult = repository.commitDomainUpdateWithResult(
    (dataset) => {
      const { index, doc } = findTransferInDataset(dataset, params.transferId);
      if (!doc || index < 0) {
        failureCode = 'TRANSFER_NOT_FOUND';
        failureMessage = 'Không tìm thấy phiếu chuyển cần lưu tạm.';
        throw new Error(failureMessage);
      }

      if (
        doc.status === TransferStatus.COMPLETED ||
        doc.receipt?.progressStatus === TransferReceivingProgressStatus.COMPLETED
      ) {
        failureCode = 'RECEIPT_ALREADY_COMPLETED';
        failureMessage = 'Phiếu nhận đã hoàn thành và không thể lưu tạm.';
        throw new Error(failureMessage);
      }

      if (doc.status !== TransferStatus.IN_TRANSIT || !doc.handoff?.pendingReceipt) {
        failureCode = 'TRANSFER_NOT_ELIGIBLE_FOR_RECEIVING';
        failureMessage = 'Phiếu chuyển không còn ở trạng thái Đang đi.';
        throw new Error(failureMessage);
      }

      if (doc.destinationWarehouseId !== params.activeWarehouseId) {
        failureCode = 'WAREHOUSE_MISMATCH';
        failureMessage =
          'Kho đang thao tác không phải kho đích của phiếu chuyển.';
        throw new Error(failureMessage);
      }

      if (doc.goodsType !== TransferGoodsType.RFID) {
        failureCode = 'GOODS_TYPE_MISMATCH';
        failureMessage = 'Lưu tạm tiến độ quét chỉ áp dụng cho phiếu RFID.';
        throw new Error(failureMessage);
      }

      const now = new Date().toISOString();
      const validByCode = new Map<string, P2RecordedEpc>();
      for (const item of params.recordedValidEpcs) {
        const key = item.epcCode.trim().toUpperCase();
        if (key && !validByCode.has(key)) {
          validByCode.set(key, { ...item });
        }
      }

      const unexpectedByCode = new Map<string, P2RecordedEpc>();
      for (const item of params.recordedUnexpectedEligibleEpcs ?? []) {
        const key = item.epcCode.trim().toUpperCase();
        if (key && !validByCode.has(key) && !unexpectedByCode.has(key)) {
          unexpectedByCode.set(key, { ...item });
        }
      }

      const invalidByCode = new Map<string, P2RecordedEpc>();
      for (const item of params.recordedInvalidEpcs) {
        const key = item.epcCode.trim().toUpperCase();
        if (
          key &&
          !validByCode.has(key) &&
          !unexpectedByCode.has(key) &&
          !invalidByCode.has(key)
        ) {
          invalidByCode.set(key, { ...item });
        }
      }

      const baseReceipt = buildStableReceiptBase(doc, now);
      const nextReceipt: TransferReceipt = {
        ...baseReceipt,
        progressStatus: TransferReceivingProgressStatus.SAVED,
        recordedValidEpcs: Array.from(validByCode.values()),
        recordedUnexpectedEligibleEpcs: Array.from(unexpectedByCode.values()),
        recordedInvalidEpcs: Array.from(invalidByCode.values()),
        updatedAt: now,
      };

      const updatedDoc: TransferDocument = {
        ...doc,
        status: TransferStatus.IN_TRANSIT,
        updatedAt: now,
        receipt: nextReceipt,
      };

      dataset.transferDocuments[index] = updatedDoc;
      savedDoc = updatedDoc;
      savedReceipt = nextReceipt;
      return dataset;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !savedDoc || !savedReceipt) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      errorCode: isPersistenceFailure
        ? 'PERSISTENCE_FAILED'
        : failureCode ??
          (commitResult.rejectionCode ===
          'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            ? 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            : 'TRANSACTION_FAILED'),
      errorMessage: isPersistenceFailure
        ? 'Không thể lưu bền vững tiến độ nhận hàng vào bộ nhớ trình duyệt. Dữ liệu chưa bị thay đổi.'
        : failureMessage ??
          commitResult.updaterError ??
          'Không thể lưu tạm tiến độ nhận hàng.',
      persistenceOutcome: commitResult.persistenceOutcome,
      persistenceError: commitResult.persistenceError,
    };
  }

  return {
    success: true,
    document: savedDoc,
    receipt: savedReceipt,
    persistenceOutcome: commitResult.persistenceOutcome,
    persistenceError: commitResult.persistenceError,
  };
}

/**
 * Phase 07 R2.6 (R26-F04 — HUMAN_BA_P2_NON_RFID_DRAFT_V1.0):
 * Saves Non-RFID receiving progress ("Lưu tạm") attached to the canonical IN_TRANSIT TransferDocument.
 * - Preserves exact distinction between unset quantity (`explicitlyEntered: false, actualQuantityValue: null`)
 *   and explicit zero (`explicitlyEntered: true, actualQuantity: 0, actualQuantityValue: 0`).
 * - NEVER credits destination inventory (neither ACTIVE_NON_RFID nor TEMP_CENTRAL/TEMP_BRANCH).
 * - NEVER marks the outbound transfer COMPLETED or mutates source warehouse stock.
 * - Preserves stable `receiptId` & `attemptSequence` across repeated saves.
 */
export function saveNonRfidReceiptProgress(
  repository: MockDomainRepository,
  params: {
    transferId: string;
    activeWarehouseId: string;
    actualQuantitiesBySkuId: Record<string, string | number | null | undefined>;
    actor?: PermissionCheckInputActor;
    nowIso?: string;
  }
): ReceivingMutationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECEIVE_TRANSFER,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Không thể lưu tạm vì kho lưu trữ đang bị khóa bảo vệ chờ khôi phục.',
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  const actor = resolveActorIdentity(params.actor);
  let savedDoc: TransferDocument | undefined;
  let savedReceipt: TransferReceipt | undefined;
  let failureCode: ReceivingErrorCode | undefined;
  let failureMessage: string | undefined;

  const commitResult = repository.commitDomainUpdateWithResult(
    (dataset) => {
      const { index, doc } = findTransferInDataset(dataset, params.transferId);
      if (!doc || index < 0) {
        failureCode = 'TRANSFER_NOT_FOUND';
        failureMessage = 'Không tìm thấy phiếu chuyển cần lưu tạm.';
        throw new Error(failureMessage);
      }

      if (
        doc.status === TransferStatus.COMPLETED ||
        doc.receipt?.progressStatus === TransferReceivingProgressStatus.COMPLETED
      ) {
        failureCode = 'RECEIPT_ALREADY_COMPLETED';
        failureMessage = 'Phiếu nhận đã hoàn thành và không thể lưu tạm.';
        throw new Error(failureMessage);
      }

      if (
        doc.status !== TransferStatus.IN_TRANSIT ||
        !doc.handoff?.pendingReceipt
      ) {
        failureCode = 'TRANSFER_NOT_ELIGIBLE_FOR_RECEIVING';
        failureMessage = 'Phiếu chuyển không còn ở trạng thái Đang đi.';
        throw new Error(failureMessage);
      }

      if (doc.destinationWarehouseId !== params.activeWarehouseId) {
        failureCode = 'WAREHOUSE_MISMATCH';
        failureMessage =
          'Kho đang thao tác không phải kho đích của phiếu chuyển.';
        throw new Error(failureMessage);
      }

      if (doc.goodsType !== TransferGoodsType.NON_RFID) {
        failureCode = 'GOODS_TYPE_MISMATCH';
        failureMessage =
          'Lưu tạm số lượng Thường chỉ áp dụng cho phiếu chuyển loại Thường.';
        throw new Error(failureMessage);
      }

      const now = params.nowIso ?? new Date().toISOString();
      const baseReceipt = buildStableReceiptBase(doc, now);
      const nonRfidActualLines: NonRfidActualLine[] = [];
      const discrepancies: TransferReceiptDiscrepancy[] = [];

      for (const dispatched of doc.handoff.dispatchedNonRfidLines) {
        const raw = params.actualQuantitiesBySkuId[dispatched.skuId];
        const isUnset =
          raw === undefined ||
          raw === null ||
          (typeof raw === 'string' && raw.trim() === '');

        if (isUnset) {
          nonRfidActualLines.push({
            skuId: dispatched.skuId,
            skuCode: dispatched.skuCode,
            skuName: dispatched.skuName,
            expectedQuantity: dispatched.dispatchedQuantity,
            actualQuantity: 0,
            explicitlyEntered: false,
            actualQuantityValue: null,
          });
          continue;
        }

        const validation = validateNonRfidActualQuantityInput(raw);
        if (!validation.valid || validation.parsedValue === null) {
          failureCode = 'INVALID_NON_RFID_QUANTITY';
          failureMessage = `Số lượng thực nhận không hợp lệ tại SKU ${dispatched.skuCode}: ${validation.errorMessage ?? 'Phải là số nguyên không âm.'}`;
          throw new Error(failureMessage);
        }

        const actualQty = validation.parsedValue;
        nonRfidActualLines.push({
          skuId: dispatched.skuId,
          skuCode: dispatched.skuCode,
          skuName: dispatched.skuName,
          expectedQuantity: dispatched.dispatchedQuantity,
          actualQuantity: actualQty,
          explicitlyEntered: true,
          actualQuantityValue: actualQty,
        });

        if (actualQty !== dispatched.dispatchedQuantity) {
          discrepancies.push({
            transferId: doc.id,
            receiptId: baseReceipt.receiptId,
            skuId: dispatched.skuId,
            skuCode: dispatched.skuCode,
            skuName: dispatched.skuName,
            expectedQuantity: dispatched.dispatchedQuantity,
            actualQuantity: actualQty,
            differenceQuantity: Math.abs(
              actualQty - dispatched.dispatchedQuantity
            ),
            discrepancyType:
              actualQty < dispatched.dispatchedQuantity
                ? TransferReceiptDiscrepancyType.SHORTAGE
                : TransferReceiptDiscrepancyType.EXCESS,
            recordedAt: now,
          });
        }
      }

      const nextReceipt: TransferReceipt = {
        ...baseReceipt,
        progressStatus: TransferReceivingProgressStatus.SAVED,
        nonRfidActualLines,
        discrepancies,
        updatedAt: now,
      };

      const updatedDoc: TransferDocument = {
        ...doc,
        status: TransferStatus.IN_TRANSIT,
        updatedAt: now,
        receipt: nextReceipt,
      };

      dataset.transferDocuments[index] = updatedDoc;
      appendAuditEvent(dataset, {
        eventId: `AUD-P2-NR-SAVE-${nextReceipt.receiptId}-${Date.now()}`,
        eventType: 'TRANSFER_NON_RFID_RECEIPT_DRAFT_SAVED',
        moduleId: 'P2',
        warehouseId: doc.destinationWarehouseId,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role ?? perm.resolvedRole,
        entityType: 'TRANSFER_RECEIPT',
        entityId: nextReceipt.receiptId,
        documentCode: nextReceipt.receiptCode,
        afterState: {
          attemptSequence: nextReceipt.attemptSequence ?? 1,
          enteredSkuCount: nonRfidActualLines.filter((l) => l.explicitlyEntered)
            .length,
          discrepancyCount: discrepancies.length,
          authority: R26_SOURCE_AUTHORITIES.P2_NON_RFID_DRAFT,
        },
        summary: `Lưu tạm phiếu nhận Thường ${nextReceipt.receiptCode} (${nonRfidActualLines.filter((l) => l.explicitlyEntered).length}/${nonRfidActualLines.length} SKU đã nhập).`,
        occurredAt: now,
      });

      savedDoc = updatedDoc;
      savedReceipt = nextReceipt;
      return dataset;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !savedDoc || !savedReceipt) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      errorCode: isPersistenceFailure
        ? 'PERSISTENCE_FAILED'
        : failureCode ??
          (commitResult.rejectionCode ===
          'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            ? 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            : 'TRANSACTION_FAILED'),
      errorMessage: isPersistenceFailure
        ? 'Không thể lưu bền vững tiến độ nhận hàng vào bộ nhớ trình duyệt. Dữ liệu chưa bị thay đổi.'
        : failureMessage ??
          commitResult.updaterError ??
          'Không thể lưu tạm phiếu nhận Thường.',
      persistenceOutcome: commitResult.persistenceOutcome,
      persistenceError: commitResult.persistenceError,
    };
  }

  return {
    success: true,
    document: savedDoc,
    receipt: savedReceipt,
    persistenceOutcome: commitResult.persistenceOutcome,
    persistenceError: commitResult.persistenceError,
  };
}

/**
 * Atomically completes an RFID receiving transaction (`APP-M2-F2`, `FINAL-F01`, `CONFLICT-15`):
 * - Enforces `{ requireDurablePersistence: true }`.
 * - Assigns received expected EPCs to `destinationWarehouse.defaultReceivingLocationId`.
 * - For `RETURN_TRANSFER`, transitions received expected EPCs to `RETURNED` and credits `TEMP_CENTRAL` (at `WH-KTT`) or `TEMP_BRANCH` (never `ACTIVE_RFID`).
 * - Supports confirmed shortage (`shortageConfirmed: true`): missing expected EPCs still `IN_TRANSIT` on `doc.id` transition to `LOST` (`warehouseId = null`, `locationId = null`, `activeTransferId = null`) with `SHORTAGE` discrepancy + `AuditEvent` + `NotificationIntent`.
 * - Unexpected eligible EPCs (`recordedUnexpectedEligibleEpcs`) receive ZERO extra inventory credit at completion.
 */
export function completeRfidReceipt(
  repository: MockDomainRepository,
  params: {
    transferId: string;
    activeWarehouseId: string;
    recordedValidEpcs: P2RecordedEpc[];
    recordedUnexpectedEligibleEpcs?: P2RecordedEpc[];
    recordedInvalidEpcs: P2RecordedEpc[];
    hasPendingScanAttempt?: boolean;
    shortageConfirmed?: boolean;
    reviewedShortageSignature?: string;
    operationId?: string;
    actor?: PermissionCheckInputActor;
    injectControlledFailure?: { reason: string } | null;
  }
): ReceivingMutationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECEIVE_TRANSFER,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Không thể hoàn thành nhận vì kho lưu trữ đang bị khóa bảo vệ chờ khôi phục.',
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  const actor = resolveActorIdentity(params.actor);
  let completedDoc: TransferDocument | undefined;
  let completedReceipt: TransferReceipt | undefined;
  let alreadyCompletedDoc: TransferDocument | undefined;
  let failureCode: ReceivingErrorCode | undefined;
  let failureMessage: string | undefined;
  let unscannedConflicts: UnscannedEpcConflict[] | undefined;
  let refreshedValidEpcs: P2RecordedEpc[] | undefined;
  let refreshedUnexpectedEligibleEpcs: P2RecordedEpc[] | undefined;
  let refreshedInvalidEpcs: P2RecordedEpc[] | undefined;

  const commitResult = repository.commitDomainUpdateWithResult(
    (dataset) => {
      const { index, doc } = findTransferInDataset(dataset, params.transferId);
      if (!doc || index < 0) {
        failureCode = 'TRANSFER_NOT_FOUND';
        failureMessage = 'Không tìm thấy phiếu chuyển cần hoàn thành nhận.';
        throw new Error(failureMessage);
      }

      if (
        doc.status === TransferStatus.COMPLETED ||
        doc.receipt?.progressStatus === TransferReceivingProgressStatus.COMPLETED
      ) {
        alreadyCompletedDoc = doc;
        failureCode = 'RECEIPT_ALREADY_COMPLETED';
        failureMessage = `Phiếu nhận ${getReceiptCodeForTransfer(doc)} đã hoàn thành trước đó.`;
        throw new Error(failureMessage);
      }

      const eligibility = evaluateRfidReceiptEligibilityAgainstDataset(dataset, {
        transferId: params.transferId,
        activeWarehouseId: params.activeWarehouseId,
        recordedValidEpcs: params.recordedValidEpcs,
        recordedUnexpectedEligibleEpcs: params.recordedUnexpectedEligibleEpcs,
        recordedInvalidEpcs: params.recordedInvalidEpcs,
        hasPendingScanAttempt: params.hasPendingScanAttempt,
        shortageConfirmed: params.shortageConfirmed,
        reviewedShortageSignature: params.reviewedShortageSignature,
      });

      if (!eligibility.eligible) {
        failureCode = eligibility.errorCode ?? 'TRANSACTION_FAILED';
        failureMessage =
          eligibility.errorMessage ?? 'Phiếu nhận chưa đủ điều kiện hoàn thành.';
        unscannedConflicts = eligibility.unscannedConflicts;
        refreshedValidEpcs = eligibility.revalidatedValidEpcs;
        refreshedUnexpectedEligibleEpcs =
          eligibility.revalidatedUnexpectedEligibleEpcs;
        refreshedInvalidEpcs = eligibility.revalidatedInvalidEpcs;
        throw new Error(failureMessage);
      }

      if (params.injectControlledFailure) {
        failureCode = 'CONTROLLED_FAILURE_INJECTED';
        failureMessage =
          params.injectControlledFailure.reason || 'Race Condition';
        throw new Error(failureMessage);
      }

      const now = new Date().toISOString();
      const defaultReceivingLoc = resolveDestinationDefaultLocationId(
        dataset,
        doc.destinationWarehouseId
      );
      const isReturnTransfer = doc.transferOrigin === 'RETURN_TRANSFER';
      const targetInvType = isReturnTransfer
        ? resolveDestinationReturnInventoryType(
            dataset,
            doc.destinationWarehouseId
          )
        : InventoryType.ACTIVE_RFID;
      const skuMap = buildSkuLookupMap(dataset.skus);

      // Ensure any unexpected eligible auto-fix tags not yet committed at `Ghi nhận` (e.g. direct service call) are applied once
      for (const unexp of eligibility.revalidatedUnexpectedEligibleEpcs ?? []) {
        if (
          unexp.validationOutcome ===
            P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_AUTO_FIX &&
          !unexp.autoFixCommittedAtRecord
        ) {
          const afxRes = applyAutoFixItemInPlace(dataset, {
            operationScopeKey: `P2-COMPLETE-${doc.id}`,
            moduleId: 'P2',
            activeWarehouseId: doc.destinationWarehouseId,
            epcCode: unexp.epcCode,
            targetLocationId: defaultReceivingLoc,
            relatedDocumentId: doc.id,
            relatedDocumentCode: getReceiptCodeForTransfer(doc),
            actorId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            nowIso: now,
          });
          if (!afxRes.ok) {
            failureCode = 'TRANSACTION_FAILED';
            failureMessage = afxRes.message;
            throw new Error(failureMessage);
          }
        }
      }

      const expectedEpcs = doc.handoff!.dispatchedEpcs;
      const validReceivedCodeSet = new Set(
        (eligibility.revalidatedValidEpcs ?? []).map((e) =>
          e.epcCode.trim().toUpperCase()
        )
      );

      const receivedSkuCounts = new Map<string, number>();
      const missingSkuCounts = new Map<
        string,
        { skuCode: string; skuName: string; expected: number; received: number }
      >();
      const missingDispatchedEpcCodes: string[] = [];

      for (const expected of expectedEpcs) {
        const skuTracker = missingSkuCounts.get(expected.skuId) ?? {
          skuCode: expected.skuCode,
          skuName: expected.skuName,
          expected: 0,
          received: 0,
        };
        skuTracker.expected += 1;

        const epcEntity = dataset.epcs.find(
          (e) =>
            e.id === expected.epcId ||
            e.epcCode.trim().toUpperCase() ===
              expected.epcCode.trim().toUpperCase()
        );
        const codeKey = expected.epcCode.trim().toUpperCase();
        const wasScannedAndValid = validReceivedCodeSet.has(codeKey);

        if (wasScannedAndValid) {
          if (
            !epcEntity ||
            epcEntity.lifecycleState !== ProductEpcLifecycleState.IN_TRANSIT ||
            epcEntity.activeTransferId !== doc.id
          ) {
            failureCode = 'EPC_STATE_DRIFTED';
            failureMessage = `Trạng thái EPC ${expected.epcCode} đã thay đổi trước khi hoàn thành nhận.`;
            throw new Error(failureMessage);
          }

          epcEntity.lifecycleState = isReturnTransfer
            ? ProductEpcLifecycleState.RETURNED
            : ProductEpcLifecycleState.ACTIVE;
          epcEntity.warehouseId = doc.destinationWarehouseId;
          epcEntity.locationId = defaultReceivingLoc;
          epcEntity.activeTransferId = null;
          epcEntity.lastCompletedTransferId = doc.id;
          epcEntity.intendedDestinationWarehouseId = null;
          if (isReturnTransfer) {
            epcEntity.returnedAtWarehouseId = doc.destinationWarehouseId;
          }

          skuTracker.received += 1;
          receivedSkuCounts.set(
            expected.skuId,
            (receivedSkuCounts.get(expected.skuId) ?? 0) + 1
          );
        } else {
          // Confirmed missing expected EPC -> MUST still be IN_TRANSIT on this exact transfer & SKU (R21-F03)
          if (
            !epcEntity ||
            epcEntity.skuId !== expected.skuId ||
            epcEntity.lifecycleState !== ProductEpcLifecycleState.IN_TRANSIT ||
            epcEntity.activeTransferId !== doc.id
          ) {
            failureCode = 'UNSCANNED_EPC_STATE_CONFLICT';
            failureMessage = `EPC chưa quét ${expected.epcCode} không còn ở trạng thái Đang chuyển trên phiếu này — không thể hoàn thành nhận thiếu.`;
            throw new Error(failureMessage);
          }

          missingDispatchedEpcCodes.push(expected.epcCode);
          epcEntity.lifecycleState = ProductEpcLifecycleState.LOST;
          epcEntity.warehouseId = null;
          epcEntity.locationId = null;
          epcEntity.activeTransferId = null;
          epcEntity.intendedDestinationWarehouseId = null;
          epcEntity.lastKnownSourceWarehouseId = doc.sourceWarehouseId;
        }

        missingSkuCounts.set(expected.skuId, skuTracker);
      }

      // Credit destination bucket strictly once per received expected EPC
      for (const [skuId, count] of receivedSkuCounts.entries()) {
        dataset.inventoryRecords = creditInventoryBucketStrict(
          dataset.inventoryRecords,
          {
            warehouseId: doc.destinationWarehouseId,
            skuId,
            inventoryType: targetInvType,
            delta: count,
            locationId: defaultReceivingLoc,
            sourceReferenceId: doc.id,
          },
          skuMap
        );
      }

      const baseReceipt = buildStableReceiptBase(doc, now);
      const discrepancies: TransferReceiptDiscrepancy[] = [];
      for (const [skuId, counts] of missingSkuCounts.entries()) {
        if (counts.received < counts.expected) {
          const diff = counts.expected - counts.received;
          discrepancies.push({
            transferId: doc.id,
            receiptId: baseReceipt.receiptId,
            skuId,
            skuCode: counts.skuCode,
            skuName: counts.skuName,
            expectedQuantity: counts.expected,
            actualQuantity: counts.received,
            differenceQuantity: diff,
            discrepancyType: TransferReceiptDiscrepancyType.SHORTAGE,
            recordedAt: now,
          });

          appendDiscrepancyEvent(dataset, {
            discrepancyId: `DSC-P2-RFID-${doc.id}-${skuId}`,
            category: 'SHORTAGE',
            moduleId: 'P2',
            warehouseId: doc.destinationWarehouseId,
            relatedWarehouseId: doc.sourceWarehouseId,
            documentId: doc.id,
            documentCode: baseReceipt.receiptCode,
            skuId,
            expectedValue: String(counts.expected),
            observedValue: String(counts.received),
            deltaQuantity: -diff,
            resolutionStatus: 'OPEN',
            summary: `Nhận thiếu ${diff} EPC của SKU ${counts.skuCode} trên phiếu ${baseReceipt.receiptCode}; các EPC thiếu đã chuyển trạng thái Mất (LOST).`,
            actorId: actor.id,
            occurredAt: now,
          });
        }
      }

      if (missingDispatchedEpcCodes.length > 0) {
        appendNotificationIntent(dataset, {
          notificationId: `NTF-P2-SHORTAGE-${doc.id}`,
          channel: 'IN_APP_ALERT',
          recipientRole: 'SOURCE_WAREHOUSE_MANAGER',
          targetWarehouseId: doc.sourceWarehouseId,
          moduleId: 'P2',
          triggerType: 'TRANSFER_RECEIPT_DISCREPANCY',
          relatedDocumentId: doc.id,
          relatedDocumentCode: baseReceipt.receiptCode,
          title: `Chênh lệch nhận thiếu phiếu ${baseReceipt.receiptCode}`,
          message: `Kho nhận (${doc.destinationWarehouseId}) xác nhận thiếu ${missingDispatchedEpcCodes.length} EPC trên phiếu chuyển ${doc.documentCode}.`,
          deliveryStatus: 'SIMULATED_NOTIFICATION',
          createdAt: now,
        });
      }

      const nextReceipt: TransferReceipt = {
        ...baseReceipt,
        operationId:
          params.operationId ?? baseReceipt.operationId ?? baseReceipt.receiptId,
        progressStatus: TransferReceivingProgressStatus.COMPLETED,
        recordedValidEpcs: (eligibility.revalidatedValidEpcs ?? []).map((e) => ({
          ...e,
        })),
        recordedUnexpectedEligibleEpcs: (
          eligibility.revalidatedUnexpectedEligibleEpcs ?? []
        ).map((e) => ({ ...e })),
        recordedInvalidEpcs: [],
        missingDispatchedEpcCodes,
        shortageConfirmed: missingDispatchedEpcCodes.length > 0,
        discrepancies,
        updatedAt: now,
        completedAt: now,
        receivedById: actor.id,
        receivedByName: actor.name,
      };

      const updatedDoc: TransferDocument = {
        ...doc,
        status: TransferStatus.COMPLETED,
        updatedAt: now,
        receivedById: actor.id,
        receivedByName: actor.name,
        receivedAt: now,
        handoff: {
          ...doc.handoff!,
          status: TransferStatus.COMPLETED,
          pendingReceipt: false,
        },
        receipt: nextReceipt,
      };

      dataset.transferDocuments[index] = updatedDoc;

      appendAuditEvent(dataset, {
        eventId: `AUD-P2-COMPLETE-RFID-${doc.id}-${Date.now()}`,
        eventType: 'TRANSFER_INBOUND_RFID_COMPLETED',
        moduleId: 'P2',
        warehouseId: doc.destinationWarehouseId,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        entityType: 'TRANSFER_DOCUMENT',
        entityId: doc.id,
        documentCode: baseReceipt.receiptCode,
        beforeState: { status: TransferStatus.IN_TRANSIT },
        afterState: {
          status: TransferStatus.COMPLETED,
          receivedEpcCount: eligibility.revalidatedValidEpcs?.length ?? 0,
          missingEpcCount: missingDispatchedEpcCodes.length,
          defaultReceivingLocationId: defaultReceivingLoc,
        },
        summary: `Hoàn thành nhận phiếu RFID ${baseReceipt.receiptCode} (${
          eligibility.revalidatedValidEpcs?.length ?? 0
        }/${expectedEpcs.length} EPC).`,
        occurredAt: now,
      });

      completedDoc = updatedDoc;
      completedReceipt = nextReceipt;
      return dataset;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !completedDoc || !completedReceipt) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      alreadyCompleted: failureCode === 'RECEIPT_ALREADY_COMPLETED',
      document: alreadyCompletedDoc,
      receipt: alreadyCompletedDoc?.receipt ?? undefined,
      errorCode: isPersistenceFailure
        ? 'PERSISTENCE_FAILED'
        : failureCode ??
          (commitResult.rejectionCode ===
          'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            ? 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            : 'TRANSACTION_FAILED'),
      errorMessage: isPersistenceFailure
        ? 'Không thể lưu bền vững kết quả hoàn thành nhận hàng vào bộ nhớ trình duyệt. Dữ liệu chưa bị thay đổi.'
        : failureMessage ??
          commitResult.updaterError ??
          'Không thể hoàn thành phiếu nhận RFID.',
      refreshedValidEpcs,
      refreshedUnexpectedEligibleEpcs,
      refreshedInvalidEpcs,
      unscannedConflicts,
      persistenceOutcome: commitResult.persistenceOutcome,
      persistenceError: commitResult.persistenceError,
    };
  }

  return {
    success: true,
    document: completedDoc,
    receipt: completedReceipt,
    persistenceOutcome: commitResult.persistenceOutcome,
    persistenceError: commitResult.persistenceError,
  };
}

/**
 * Atomically completes a Non-RFID receiving transaction (`APP-M2-F2-AE-05`, `FINAL-F01`):
 * - Allows non-negative integer actual quantities (`actualQuantity >= 0`, including full line loss `0`).
 * - Credits `TEMP_CENTRAL` / `TEMP_BRANCH` on `RETURN_TRANSFER`, otherwise credits `ACTIVE_NON_RFID` at `defaultReceivingLocationId`.
 * - Persists `SHORTAGE` / `EXCESS` discrepancies, `DiscrepancyEvent`, `AuditEvent`, and `NotificationIntent`.
 */
export function completeNonRfidReceipt(
  repository: MockDomainRepository,
  params: {
    transferId: string;
    activeWarehouseId: string;
    actualQuantitiesBySkuId: Record<string, string | number>;
    operationId?: string;
    actor?: PermissionCheckInputActor;
    injectControlledFailure?: { reason: string } | null;
  }
): ReceivingMutationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECEIVE_TRANSFER,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
      errorMessage:
        'Không thể hoàn thành nhận vì kho lưu trữ đang bị khóa bảo vệ chờ khôi phục.',
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  const actor = resolveActorIdentity(params.actor);
  let completedDoc: TransferDocument | undefined;
  let completedReceipt: TransferReceipt | undefined;
  let alreadyCompletedDoc: TransferDocument | undefined;
  let failureCode: ReceivingErrorCode | undefined;
  let failureMessage: string | undefined;

  const commitResult = repository.commitDomainUpdateWithResult(
    (dataset) => {
      const { index, doc } = findTransferInDataset(dataset, params.transferId);
      if (!doc || index < 0) {
        failureCode = 'TRANSFER_NOT_FOUND';
        failureMessage = 'Không tìm thấy phiếu chuyển cần nhận.';
        throw new Error(failureMessage);
      }

      if (
        doc.status === TransferStatus.COMPLETED ||
        doc.receipt?.progressStatus === TransferReceivingProgressStatus.COMPLETED
      ) {
        alreadyCompletedDoc = doc;
        failureCode = 'RECEIPT_ALREADY_COMPLETED';
        failureMessage = `Phiếu nhận ${getReceiptCodeForTransfer(doc)} đã hoàn thành trước đó.`;
        throw new Error(failureMessage);
      }

      if (doc.status !== TransferStatus.IN_TRANSIT) {
        failureCode = 'TRANSFER_NOT_ELIGIBLE_FOR_RECEIVING';
        failureMessage = 'Phiếu chuyển chưa sẵn sàng để nhận hàng.';
        throw new Error(failureMessage);
      }

      if (doc.destinationWarehouseId !== params.activeWarehouseId) {
        failureCode = 'WAREHOUSE_MISMATCH';
        failureMessage =
          'Kho hiện tại không khớp với kho đích của phiếu chuyển này.';
        throw new Error(failureMessage);
      }

      if (doc.goodsType !== TransferGoodsType.NON_RFID) {
        failureCode = 'GOODS_TYPE_MISMATCH';
        failureMessage = 'Phiếu này không phải phiếu nhận loại Thường.';
        throw new Error(failureMessage);
      }

      if (!doc.handoff || !doc.handoff.pendingReceipt) {
        failureCode = 'MISSING_DISPATCH_HANDOFF';
        failureMessage =
          'Thiếu dữ liệu bàn giao xuất kho hợp lệ từ phiếu chuyển.';
        throw new Error(failureMessage);
      }

      const expectedLines = doc.handoff.dispatchedNonRfidLines;
      if (expectedLines.length === 0) {
        failureCode = 'NO_EXPECTED_ITEMS';
        failureMessage = 'Phiếu chuyển không có sản phẩm dự kiến nào.';
        throw new Error(failureMessage);
      }

      const now = new Date().toISOString();
      const baseReceipt = buildStableReceiptBase(doc, now);
      const nonRfidActualLines: NonRfidActualLine[] = [];
      const discrepancies: TransferReceiptDiscrepancy[] = [];

      const emptyExpectedLines = expectedLines.filter((expected) => {
        if (!(expected.skuId in params.actualQuantitiesBySkuId)) return false;
        const rawQty = params.actualQuantitiesBySkuId[expected.skuId];
        return (
          typeof rawQty === 'string' && rawQty.trim() === ''
        );
      });

      for (const expected of expectedLines) {
        if (!(expected.skuId in params.actualQuantitiesBySkuId)) {
          failureCode = 'MISSING_NON_RFID_LINE';
          failureMessage = `Thiếu số lượng thực nhận cho SKU ${expected.skuCode}.`;
          throw new Error(failureMessage);
        }

        const rawQty = params.actualQuantitiesBySkuId[expected.skuId];
        const check = validateNonRfidActualQuantityInput(rawQty);
        if (!check.valid || check.parsedValue === null) {
          failureCode = 'INVALID_NON_RFID_QUANTITY';
          failureMessage =
            check.reasonKind === 'EMPTY'
              ? `Còn ${emptyExpectedLines.length} SKU chưa nhập số lượng thực nhận (${expected.skuCode}): ${check.errorMessage}`
              : `Số lượng thực nhận không hợp lệ cho ${expected.skuCode}: ${check.errorMessage}`;
          throw new Error(failureMessage);
        }

        const actualQuantity = check.parsedValue;
        const expectedQuantity = expected.dispatchedQuantity;

        nonRfidActualLines.push({
          skuId: expected.skuId,
          skuCode: expected.skuCode,
          skuName: expected.skuName,
          expectedQuantity,
          actualQuantity,
        });

        if (actualQuantity !== expectedQuantity) {
          const diff = Math.abs(actualQuantity - expectedQuantity);
          const discrepancyType =
            actualQuantity < expectedQuantity
              ? TransferReceiptDiscrepancyType.SHORTAGE
              : TransferReceiptDiscrepancyType.EXCESS;
          discrepancies.push({
            transferId: doc.id,
            receiptId: baseReceipt.receiptId,
            skuId: expected.skuId,
            skuCode: expected.skuCode,
            skuName: expected.skuName,
            expectedQuantity,
            actualQuantity,
            differenceQuantity: diff,
            discrepancyType,
            recordedAt: now,
          });
        }
      }

      if (params.injectControlledFailure) {
        failureCode = 'CONTROLLED_FAILURE_INJECTED';
        failureMessage =
          params.injectControlledFailure.reason || 'Race Condition';
        throw new Error(failureMessage);
      }

      const defaultReceivingLoc = resolveDestinationDefaultLocationId(
        dataset,
        doc.destinationWarehouseId
      );
      const isReturnTransfer = doc.transferOrigin === 'RETURN_TRANSFER';
      const targetInvType = isReturnTransfer
        ? resolveDestinationReturnInventoryType(
            dataset,
            doc.destinationWarehouseId
          )
        : InventoryType.ACTIVE_NON_RFID;
      const skuMap = buildSkuLookupMap(dataset.skus);

      for (const actualLine of nonRfidActualLines) {
        if (actualLine.actualQuantity > 0) {
          dataset.inventoryRecords = creditInventoryBucketStrict(
            dataset.inventoryRecords,
            {
              warehouseId: doc.destinationWarehouseId,
              skuId: actualLine.skuId,
              inventoryType: targetInvType,
              delta: actualLine.actualQuantity,
              locationId: defaultReceivingLoc,
              sourceReferenceId: doc.id,
            },
            skuMap
          );
        }
      }

      for (const disc of discrepancies) {
        appendDiscrepancyEvent(dataset, {
          discrepancyId: `DSC-P2-NONRFID-${doc.id}-${disc.skuId}`,
          category: disc.discrepancyType === TransferReceiptDiscrepancyType.SHORTAGE ? 'SHORTAGE' : 'EXCESS',
          moduleId: 'P2',
          warehouseId: doc.destinationWarehouseId,
          relatedWarehouseId: doc.sourceWarehouseId,
          documentId: doc.id,
          documentCode: baseReceipt.receiptCode,
          skuId: disc.skuId,
          expectedValue: String(disc.expectedQuantity),
          observedValue: String(disc.actualQuantity),
          deltaQuantity: disc.actualQuantity - disc.expectedQuantity,
          resolutionStatus: 'OPEN',
          summary: `Nhận hàng Thường ${baseReceipt.receiptCode} lệch ${
            disc.discrepancyType === TransferReceiptDiscrepancyType.SHORTAGE
              ? `thiếu ${disc.differenceQuantity}`
              : `thừa ${disc.differenceQuantity}`
          } đơn vị tại SKU ${disc.skuCode}.`,
          actorId: actor.id,
          occurredAt: now,
        });
      }

      if (discrepancies.length > 0) {
        appendNotificationIntent(dataset, {
          notificationId: `NTF-P2-NONRFID-DISC-${doc.id}`,
          channel: 'IN_APP_ALERT',
          recipientRole: 'SOURCE_WAREHOUSE_MANAGER',
          targetWarehouseId: doc.sourceWarehouseId,
          moduleId: 'P2',
          triggerType: 'TRANSFER_RECEIPT_DISCREPANCY',
          relatedDocumentId: doc.id,
          relatedDocumentCode: baseReceipt.receiptCode,
          title: `Chênh lệch nhận hàng Thường ${baseReceipt.receiptCode}`,
          message: `Phiếu nhận ${baseReceipt.receiptCode} có ${discrepancies.length} dòng SKU lệch số lượng thực nhận.`,
          deliveryStatus: 'SIMULATED_NOTIFICATION',
          createdAt: now,
        });
      }

      const updatedHandoffLines = expectedLines.map((line) => {
        const actual = nonRfidActualLines.find((a) => a.skuId === line.skuId);
        return {
          ...line,
          dispatchedQuantity: line.dispatchedQuantity,
          receivedQuantity: actual?.actualQuantity ?? 0,
        };
      });

      const nextReceipt: TransferReceipt = {
        ...baseReceipt,
        operationId:
          params.operationId ?? baseReceipt.operationId ?? baseReceipt.receiptId,
        progressStatus: TransferReceivingProgressStatus.COMPLETED,
        nonRfidActualLines,
        discrepancies,
        updatedAt: now,
        completedAt: now,
        receivedById: actor.id,
        receivedByName: actor.name,
      };

      const updatedDoc: TransferDocument = {
        ...doc,
        status: TransferStatus.COMPLETED,
        updatedAt: now,
        receivedById: actor.id,
        receivedByName: actor.name,
        receivedAt: now,
        handoff: {
          ...doc.handoff,
          status: TransferStatus.COMPLETED,
          pendingReceipt: false,
          dispatchedNonRfidLines: updatedHandoffLines,
        },
        receipt: nextReceipt,
      };

      dataset.transferDocuments[index] = updatedDoc;

      appendAuditEvent(dataset, {
        eventId: `AUD-P2-COMPLETE-NONRFID-${doc.id}-${Date.now()}`,
        eventType: 'TRANSFER_INBOUND_NON_RFID_COMPLETED',
        moduleId: 'P2',
        warehouseId: doc.destinationWarehouseId,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        entityType: 'TRANSFER_DOCUMENT',
        entityId: doc.id,
        documentCode: baseReceipt.receiptCode,
        beforeState: { status: TransferStatus.IN_TRANSIT },
        afterState: {
          status: TransferStatus.COMPLETED,
          discrepancyLineCount: discrepancies.length,
          defaultReceivingLocationId: defaultReceivingLoc,
        },
        summary: `Hoàn thành nhận phiếu hàng Thường ${baseReceipt.receiptCode}.`,
        occurredAt: now,
      });

      completedDoc = updatedDoc;
      completedReceipt = nextReceipt;
      return dataset;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !completedDoc || !completedReceipt) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      alreadyCompleted: failureCode === 'RECEIPT_ALREADY_COMPLETED',
      document: alreadyCompletedDoc,
      receipt: alreadyCompletedDoc?.receipt ?? undefined,
      errorCode: isPersistenceFailure
        ? 'PERSISTENCE_FAILED'
        : failureCode ??
          (commitResult.rejectionCode ===
          'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            ? 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
            : 'TRANSACTION_FAILED'),
      errorMessage: isPersistenceFailure
        ? 'Không thể lưu bền vững kết quả hoàn thành nhận hàng Thường vào bộ nhớ trình duyệt. Dữ liệu chưa bị thay đổi.'
        : failureMessage ??
          commitResult.updaterError ??
          'Không thể hoàn thành phiếu nhận loại Thường.',
      persistenceOutcome: commitResult.persistenceOutcome,
      persistenceError: commitResult.persistenceError,
    };
  }

  return {
    success: true,
    document: completedDoc,
    receipt: completedReceipt,
    persistenceOutcome: commitResult.persistenceOutcome,
    persistenceError: commitResult.persistenceError,
  };
}

export interface P2ValidEpcBulkRemovalResult extends ValidEpcBulkRemovalBaseResult {
  document?: TransferDocument;
  receipt?: TransferReceipt;
  persistenceOutcome?: PersistenceOutcome;
}

export interface P2ReceivingDraftCancellationResult
  extends DraftCancellationBaseResult {
  document?: TransferDocument;
  cancelledAttempt?: CancelledReceivingAttemptRecord;
  snapshot?: DocumentCancellationSnapshot<TransferReceivingAttemptCancellationData>;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Pure working-state helper for P2 Valid EPC bulk removal (Phase 07 R2.5).
 * Removes selected canonical valid EPC codes from the active receiving working list.
 * Dispatched expected EPCs (`doc.handoff.dispatchedEpcs`) remain untouched so `Chưa nhận` increases automatically.
 */
export function removeValidEpcsFromReceivingWorking(
  recordedValidEpcs: readonly P2RecordedEpc[],
  epcCodes: readonly string[]
): {
  recordedValidEpcs: P2RecordedEpc[];
  removedCount: number;
  removedEpcCodes: string[];
} {
  const targetCodes = new Set(
    epcCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)
  );
  if (targetCodes.size === 0) {
    return {
      recordedValidEpcs: [...recordedValidEpcs],
      removedCount: 0,
      removedEpcCodes: [],
    };
  }

  const removedEpcCodes: string[] = [];
  const next = recordedValidEpcs.filter((item) => {
    const norm = item.epcCode.trim().toUpperCase();
    if (targetCodes.has(norm) && isValidP2Outcome(item.validationOutcome)) {
      removedEpcCodes.push(item.epcCode);
      return false;
    }
    return true;
  });

  return {
    recordedValidEpcs: next,
    removedCount: removedEpcCodes.length,
    removedEpcCodes,
  };
}

/**
 * Phase 07 R2.5 — Atomically removes selected VALID EPCs from a persisted P2 receiving draft.
 * - Authority: HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0.
 * - Preserves `doc.handoff.dispatchedEpcs` untouched (`Chưa nhận` increases automatically).
 * - ZERO immediate `LOST` transition, ZERO EPC Master mutation, ZERO destination inventory credit.
 * - Rejects completed receipts, wrong destination warehouse, non-RFID transfers, and stale selections.
 */
export function removeValidEpcsFromReceivingDraft(
  repository: MockDomainRepository,
  params: {
    transferId: string;
    activeWarehouseId: string;
    epcCodes: readonly string[];
    operationId?: string;
    expectedSelectionSignature?: string;
    actor?: PermissionCheckInputActor;
    nowIso?: string;
  }
): P2ValidEpcBulkRemovalResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECEIVE_TRANSFER,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      removedCount: 0,
      removedIds: [],
      removedEpcCodes: [],
      errorCode: 'PERMISSION_DENIED',
      message: perm.message ?? 'Không có quyền thực hiện thao tác nhận hàng.',
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      removedCount: 0,
      removedIds: [],
      removedEpcCodes: [],
      errorCode: 'PERSISTENCE_FAILED',
      message:
        'Kho lưu trữ đang bị khóa bảo vệ chờ khôi phục; không thể xóa EPC khỏi phiếu nhận.',
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  const uniqueTargetCodes = Array.from(
    new Set(params.epcCodes.map((c) => c.trim().toUpperCase()).filter(Boolean))
  );
  if (uniqueTargetCodes.length === 0) {
    return {
      success: false,
      removedCount: 0,
      removedIds: [],
      removedEpcCodes: [],
      errorCode: 'EMPTY_SELECTION',
      message: 'Vui lòng chọn ít nhất 1 EPC hợp lệ để xóa.',
    };
  }

  const opId = params.operationId?.trim() || createStableOperationId('P2-REM');
  const auditEventId = `AUD-P2-BULK-REM-${opId}`;
  const preSnap = repository.getSnapshot();
  const replayEvent = (preSnap.auditEvents ?? []).find(
    (ev) => ev.eventId === auditEventId
  );
  if (replayEvent) {
    const live = findTransferInDataset(preSnap, params.transferId).doc;
    const replayCodes = Array.isArray(replayEvent.afterState?.removedEpcCodes)
      ? (replayEvent.afterState.removedEpcCodes as string[])
      : [];
    return {
      success: true,
      idempotentReplay: true,
      removedCount: replayCodes.length,
      removedIds: replayCodes,
      removedEpcCodes: replayCodes,
      document: live ?? undefined,
      receipt: live?.receipt ?? undefined,
      operationId: opId,
      message: `Đã xử lý xóa ${replayCodes.length} EPC hợp lệ khỏi phiếu nhận trước đó.`,
    };
  }

  const now = params.nowIso ?? new Date().toISOString();
  const actor = resolveActorIdentity(params.actor);
  let updatedDoc: TransferDocument | undefined;
  let updatedReceipt: TransferReceipt | undefined;
  let removedCodes: string[] = [];
  let failCode: ValidEpcBulkRemovalBaseResult['errorCode'];
  let failMsg: string | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (dataset) => {
      const { index, doc } = findTransferInDataset(dataset, params.transferId);
      if (!doc || index < 0) {
        failCode = 'NOT_FOUND';
        failMsg = 'Không tìm thấy phiếu chuyển cần nhận.';
        throw new Error(failMsg);
      }
      if (doc.destinationWarehouseId !== params.activeWarehouseId) {
        failCode = 'PERMISSION_DENIED';
        failMsg = 'Kho hiện tại không khớp với kho đích của phiếu chuyển.';
        throw new Error(failMsg);
      }
      if (
        doc.status !== TransferStatus.IN_TRANSIT ||
        !doc.receipt ||
        doc.receipt.progressStatus === TransferReceivingProgressStatus.COMPLETED
      ) {
        failCode = 'INVALID_STATUS';
        failMsg =
          'Chỉ được xóa EPC hợp lệ khi phiếu nhận đang ở trạng thái bản nháp chưa hoàn thành.';
        throw new Error(failMsg);
      }
      if (doc.goodsType !== TransferGoodsType.RFID) {
        failCode = 'VALIDATION_FAILED';
        failMsg = 'Xóa EPC chỉ áp dụng cho phiếu nhận loại RFID.';
        throw new Error(failMsg);
      }

      const validByNorm = new Map<string, P2RecordedEpc>();
      for (const epc of doc.receipt.recordedValidEpcs) {
        if (isValidP2Outcome(epc.validationOutcome)) {
          validByNorm.set(epc.epcCode.trim().toUpperCase(), epc);
        }
      }

      const matchedRemovable: P2RecordedEpc[] = [];
      for (const code of uniqueTargetCodes) {
        const found = validByNorm.get(code);
        if (!found) {
          failCode = 'INELIGIBLE_SELECTION';
          failMsg = `EPC ${code} không còn nằm trong danh sách hợp lệ đã ghi nhận. Giao dịch đã được hủy bỏ nguyên vẹn.`;
          throw new Error(failMsg);
        }
        matchedRemovable.push(found);
      }

      if (params.expectedSelectionSignature !== undefined) {
        const actualSig = computeCanonicalSelectionSignature(
          matchedRemovable.map((e) => e.epcCode.trim().toUpperCase())
        );
        if (actualSig !== params.expectedSelectionSignature.trim()) {
          failCode = 'STALE_CONFIRMATION';
          failMsg =
            'Danh sách EPC đã thay đổi sau khi mở xác nhận. Vui lòng rà soát lại.';
          throw new Error(failMsg);
        }
      }

      const targetSet = new Set(uniqueTargetCodes);
      const nextValidEpcs = doc.receipt.recordedValidEpcs.filter(
        (e) => !targetSet.has(e.epcCode.trim().toUpperCase())
      );

      const nextReceipt: TransferReceipt = {
        ...doc.receipt,
        recordedValidEpcs: nextValidEpcs,
        shortageConfirmed: false,
        updatedAt: now,
      };
      const nextDoc: TransferDocument = {
        ...doc,
        updatedAt: now,
        receipt: nextReceipt,
      };
      dataset.transferDocuments[index] = nextDoc;

      removedCodes = matchedRemovable.map((e) => e.epcCode);
      appendAuditEvent(dataset, {
        eventId: auditEventId,
        eventType: 'TRANSFER_RECEIVING_VALID_EPCS_BULK_REMOVED',
        moduleId: 'P2',
        warehouseId: doc.destinationWarehouseId,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role ?? perm.resolvedRole,
        entityType: 'TRANSFER_RECEIPT',
        entityId: nextReceipt.receiptId,
        documentCode: nextReceipt.receiptCode,
        afterState: {
          authority: R25_SOURCE_AUTHORITIES.VALID_EPC_BULK_REMOVAL,
          transferId: doc.id,
          removedCount: removedCodes.length,
          removedEpcCodes: removedCodes,
          remainingValidCount: nextValidEpcs.length,
        },
        summary: `Xóa ${removedCodes.length} EPC hợp lệ khỏi bản nháp nhận hàng ${nextReceipt.receiptCode} (chuyển về Chưa nhận).`,
        occurredAt: now,
      });

      updatedDoc = nextDoc;
      updatedReceipt = nextReceipt;
      return dataset;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !updatedDoc || !updatedReceipt) {
    const isPersistFail =
      !failCode && commitRes.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      removedCount: 0,
      removedIds: [],
      removedEpcCodes: [],
      errorCode: isPersistFail
        ? 'PERSISTENCE_FAILED'
        : failCode ?? 'VALIDATION_FAILED',
      message: isPersistFail
        ? 'Không thể lưu bền vững thay đổi xóa EPC khỏi phiếu nhận.'
        : failMsg ??
          commitRes.updaterError ??
          'Không thể xóa EPC hợp lệ khỏi phiếu nhận.',
      operationId: opId,
      persistenceOutcome: commitRes.persistenceOutcome,
    };
  }

  return {
    success: true,
    removedCount: removedCodes.length,
    removedIds: removedCodes,
    removedEpcCodes: removedCodes,
    document: updatedDoc,
    receipt: updatedReceipt,
    operationId: opId,
    message: `Đã xóa ${removedCodes.length} EPC hợp lệ khỏi phiếu nhận ${updatedReceipt.receiptCode}.`,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

/**
 * Phase 07 R2.5 — Bounded Prototype Policy (`BOUNDED_PROTOTYPE_POLICY_P2_RECEIVING_ATTEMPT_ARCHIVE_V1.0`):
 * Cancels ONLY the persisted P2 receiving draft attempt, archiving a permanently frozen
 * `CancelledReceivingAttemptRecord` inside `doc.cancelledReceivingAttempts` and resetting `doc.receipt = null`
 * so a new receiving attempt with a fresh stable `receiptId` and incremented `attemptSequence` can be started.
 *
 * CRITICAL INVARIANTS:
 * - NEVER cancels, deletes, or mutates the parent `IN_TRANSIT` outbound `TransferDocument` or `handoff`.
 * - NEVER credits destination inventory, NEVER marks EPCs `LOST`, NEVER reverses committed Auto-Fixes.
 * - Rejects `COMPLETED` receipts or transfers without a persisted receiving draft.
 * - Strictly idempotent on repeated `cancellationOperationId`.
 */
export interface P2CancellationWorkingPayload {
  recordedValidEpcs?: P2RecordedEpc[];
  recordedUnexpectedEligibleEpcs?: P2RecordedEpc[];
  recordedInvalidEpcs?: P2RecordedEpc[];
  nonRfidQuantityInputs?: Record<string, string | number | null | undefined>;
  nonRfidActualLines?: NonRfidActualLine[];
  expectedBaseUpdatedAt?: string | null;
}

export function buildP2CancellationReviewSignature(params: {
  transferId: string;
  receiptId?: string;
  baseUpdatedAt?: string | null;
  recordedValidEpcs: readonly P2RecordedEpc[];
  recordedUnexpectedEligibleEpcs: readonly P2RecordedEpc[];
  recordedInvalidEpcs: readonly P2RecordedEpc[];
  nonRfidActualLines: readonly NonRfidActualLine[];
}): string {
  const validParts = params.recordedValidEpcs
    .map((e) => `V:${e.epcCode.trim().toUpperCase()}:${e.recordedAt}`)
    .sort();
  const unexpParts = params.recordedUnexpectedEligibleEpcs
    .map((e) => `U:${e.epcCode.trim().toUpperCase()}:${e.recordedAt}`)
    .sort();
  const invParts = params.recordedInvalidEpcs
    .map(
      (e) =>
        `I:${e.epcCode.trim().toUpperCase()}:${e.validationOutcome}:${e.recordedAt}`
    )
    .sort();
  const nrParts = params.nonRfidActualLines
    .map(
      (l) =>
        `NR:${l.skuId}:${l.explicitlyEntered === false ? 'UNSET' : String(l.actualQuantityValue ?? l.actualQuantity)}`
    )
    .sort();
  return computeCanonicalPayloadSignature([
    `P2-CANCEL:${params.transferId}:${params.receiptId ?? 'ANY'}`,
    `REV:${params.baseUpdatedAt ?? 'ANY'}`,
    ...validParts,
    ...unexpParts,
    ...invParts,
    ...nrParts,
  ]);
}

export type CancelReceivingDraftResult = P2ReceivingDraftCancellationResult;

export function cancelTransferReceivingDraft(
  repository: MockDomainRepository,
  params: {
    transferId: string;
    activeWarehouseId: string;
    workingPayload?: P2CancellationWorkingPayload;
    reviewedPayloadSignature?: string;
    cancellationOperationId?: string;
    actor?: PermissionCheckInputActor;
    nowIso?: string;
  }
): P2ReceivingDraftCancellationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECEIVE_TRANSFER,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      message: perm.message ?? 'Không có quyền hủy bản nháp nhận hàng.',
    };
  }

  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      success: false,
      errorCode: 'PERSISTENCE_FAILED',
      message:
        'Kho lưu trữ đang bị khóa bảo vệ chờ khôi phục; không thể hủy phiếu nhận tạm.',
      persistenceOutcome: diagnostics.persistenceOutcome,
    };
  }

  const opId =
    params.cancellationOperationId?.trim() ||
    createStableOperationId('CANCEL-P2');
  const now = params.nowIso ?? new Date().toISOString();
  const actor = resolveActorIdentity(params.actor);

  const preSnap = repository.getSnapshot();
  const preDoc = findTransferInDataset(preSnap, params.transferId).doc;
  const existingReplay = preDoc?.cancelledReceivingAttempts?.find(
    (att) => att.cancellationOperationId === opId
  );
  if (preDoc && existingReplay) {
    return {
      success: true,
      idempotentReplay: true,
      document: preDoc,
      cancelledAttempt: existingReplay,
      snapshot: existingReplay.snapshot,
      cancellationOperationId: opId,
      message: `Lần nhận hàng nháp ${existingReplay.receiptCode} đã được hủy trước đó.`,
    };
  }

  let updatedDoc: TransferDocument | undefined;
  let archivedAttempt: CancelledReceivingAttemptRecord | undefined;
  let failCode: DraftCancellationBaseResult['errorCode'];
  let failMsg: string | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (dataset) => {
      const { index, doc } = findTransferInDataset(dataset, params.transferId);
      if (!doc || index < 0) {
        failCode = 'NOT_FOUND';
        failMsg = 'Không tìm thấy phiếu chuyển cần hủy bản nháp nhận hàng.';
        throw new Error(failMsg);
      }

      if (doc.destinationWarehouseId !== params.activeWarehouseId) {
        failCode = 'PERMISSION_DENIED';
        failMsg = 'Kho hiện tại không khớp với kho đích của phiếu chuyển.';
        throw new Error(failMsg);
      }

      const replayInTx = doc.cancelledReceivingAttempts?.find(
        (att) => att.cancellationOperationId === opId
      );
      if (replayInTx) {
        updatedDoc = doc;
        archivedAttempt = replayInTx;
        return dataset;
      }

      if (
        doc.status !== TransferStatus.IN_TRANSIT ||
        !doc.handoff?.pendingReceipt
      ) {
        failCode = 'INVALID_STATUS';
        failMsg =
          'Chỉ có thể hủy bản nháp nhận hàng khi phiếu chuyển đang ở trạng thái Đang đi.';
        throw new Error(failMsg);
      }

      if (
        !doc.receipt ||
        doc.receipt.progressStatus ===
          TransferReceivingProgressStatus.NOT_STARTED ||
        doc.receipt.progressStatus === TransferReceivingProgressStatus.COMPLETED
      ) {
        failCode = 'INVALID_STATUS';
        failMsg =
          doc.receipt?.progressStatus ===
          TransferReceivingProgressStatus.COMPLETED
            ? 'Phiếu nhận hàng đã hoàn thành và không thể hủy.'
            : 'Chưa có bản nháp nhận hàng được lưu tạm để hủy.';
        throw new Error(failMsg);
      }

      const receipt = doc.receipt;
      if (
        params.workingPayload?.expectedBaseUpdatedAt &&
        receipt.updatedAt !== params.workingPayload.expectedBaseUpdatedAt
      ) {
        failCode = 'STALE_CONFIRMATION';
        failMsg =
          'Phiếu nhận tạm đã được cập nhật từ một phiên khác trước khi hủy. Vui lòng kiểm tra lại.';
        throw new Error(failMsg);
      }

      const attemptSequence =
        receipt.attemptSequence ??
        (doc.cancelledReceivingAttempts?.length ?? 0) + 1;

      // R26-F01: Resolve latest working recorded data cleanly (never raw unrecorded scanner captures)
      const effectiveValidEpcs: P2RecordedEpc[] =
        params.workingPayload?.recordedValidEpcs !== undefined
          ? JSON.parse(JSON.stringify(params.workingPayload.recordedValidEpcs))
          : JSON.parse(JSON.stringify(receipt.recordedValidEpcs));
      const effectiveUnexpectedEpcs: P2RecordedEpc[] =
        params.workingPayload?.recordedUnexpectedEligibleEpcs !== undefined
          ? JSON.parse(
              JSON.stringify(params.workingPayload.recordedUnexpectedEligibleEpcs)
            )
          : JSON.parse(
              JSON.stringify(receipt.recordedUnexpectedEligibleEpcs ?? [])
            );
      const effectiveInvalidEpcs: P2RecordedEpc[] =
        params.workingPayload?.recordedInvalidEpcs !== undefined
          ? JSON.parse(JSON.stringify(params.workingPayload.recordedInvalidEpcs))
          : JSON.parse(JSON.stringify(receipt.recordedInvalidEpcs));

      let effectiveNonRfidLines: NonRfidActualLine[] = JSON.parse(
        JSON.stringify(receipt.nonRfidActualLines)
      );
      if (doc.goodsType === TransferGoodsType.NON_RFID) {
        if (params.workingPayload?.nonRfidQuantityInputs) {
          effectiveNonRfidLines = doc.handoff.dispatchedNonRfidLines.map(
            (dispatched) => {
              const raw =
                params.workingPayload!.nonRfidQuantityInputs![dispatched.skuId];
              const isUnset =
                raw === undefined ||
                raw === null ||
                (typeof raw === 'string' && raw.trim() === '');
              if (isUnset) {
                return {
                  skuId: dispatched.skuId,
                  skuCode: dispatched.skuCode,
                  skuName: dispatched.skuName,
                  expectedQuantity: dispatched.dispatchedQuantity,
                  actualQuantity: 0,
                  explicitlyEntered: false,
                  actualQuantityValue: null,
                };
              }
              const parsed = validateNonRfidActualQuantityInput(raw);
              if (!parsed.valid || parsed.parsedValue === null) {
                failCode = 'VALIDATION_FAILED';
                failMsg = `Số lượng thực nhận không hợp lệ tại SKU ${dispatched.skuCode} khi hủy phiếu.`;
                throw new Error(failMsg);
              }
              return {
                skuId: dispatched.skuId,
                skuCode: dispatched.skuCode,
                skuName: dispatched.skuName,
                expectedQuantity: dispatched.dispatchedQuantity,
                actualQuantity: parsed.parsedValue,
                explicitlyEntered: true,
                actualQuantityValue: parsed.parsedValue,
              };
            }
          );
        } else if (params.workingPayload?.nonRfidActualLines) {
          effectiveNonRfidLines = JSON.parse(
            JSON.stringify(params.workingPayload.nonRfidActualLines)
          );
        }
      }

      if (params.reviewedPayloadSignature) {
        const expectedSig = buildP2CancellationReviewSignature({
          transferId: doc.id,
          receiptId: receipt.receiptId,
          baseUpdatedAt:
            params.workingPayload?.expectedBaseUpdatedAt ?? receipt.updatedAt,
          recordedValidEpcs: effectiveValidEpcs,
          recordedUnexpectedEligibleEpcs: effectiveUnexpectedEpcs,
          recordedInvalidEpcs: effectiveInvalidEpcs,
          nonRfidActualLines: effectiveNonRfidLines,
        });
        if (expectedSig !== params.reviewedPayloadSignature) {
          failCode = 'STALE_CONFIRMATION';
          failMsg =
            'Dữ liệu làm việc của phiếu nhận đã thay đổi sau khi mở xác nhận hủy. Vui lòng xem lại và xác nhận lại.';
          throw new Error(failMsg);
        }
      }

      // Recompute discrepancies & unscanned snapshot from latest working state (R26-F03)
      const validCodeSet = new Set(
        effectiveValidEpcs.map((e) => e.epcCode.trim().toUpperCase())
      );
      const unscannedExpectedEpcsSnapshot =
        doc.goodsType === TransferGoodsType.RFID
          ? doc.handoff.dispatchedEpcs.filter(
              (item) => !validCodeSet.has(item.epcCode.trim().toUpperCase())
            )
          : [];

      const effectiveDiscrepancies: TransferReceiptDiscrepancy[] =
        doc.goodsType === TransferGoodsType.NON_RFID
          ? effectiveNonRfidLines
              .filter(
                (l) =>
                  l.explicitlyEntered !== false &&
                  (l.actualQuantityValue ?? l.actualQuantity) !==
                    l.expectedQuantity
              )
              .map((l) => {
                const actualVal = l.actualQuantityValue ?? l.actualQuantity;
                return {
                  transferId: doc.id,
                  receiptId: receipt.receiptId,
                  skuId: l.skuId,
                  skuCode: l.skuCode,
                  skuName: l.skuName,
                  expectedQuantity: l.expectedQuantity,
                  actualQuantity: actualVal,
                  differenceQuantity: Math.abs(actualVal - l.expectedQuantity),
                  discrepancyType:
                    actualVal < l.expectedQuantity
                      ? TransferReceiptDiscrepancyType.SHORTAGE
                      : TransferReceiptDiscrepancyType.EXCESS,
                  recordedAt: now,
                };
              })
          : JSON.parse(JSON.stringify(receipt.discrepancies));

      const sourceWarehouseName =
        dataset.warehouses.find((w) => w.id === doc.sourceWarehouseId)?.name ??
        doc.sourceWarehouseId;
      const destinationWarehouseName =
        dataset.warehouses.find((w) => w.id === doc.destinationWarehouseId)
          ?.name ?? doc.destinationWarehouseId;

      const preservedAutoFixIds = (dataset.autoFixOperations ?? [])
        .filter((op) => op.relatedDocumentId === doc.id)
        .map((op) => op.autoFixId);

      const snapshot: DocumentCancellationSnapshot<TransferReceivingAttemptCancellationData> =
        {
          cancellationOperationId: opId,
          documentId: receipt.receiptId,
          documentCode: receipt.receiptCode,
          documentType: 'TRANSFER_RECEIVING_ATTEMPT',
          warehouseId: doc.destinationWarehouseId,
          previousStatus: receipt.progressStatus,
          resultingStatus: 'CANCELLED',
          cancelledAt: now,
          cancelledById: actor.id,
          cancelledByName: actor.name,
          sourceDocumentReferences: {
            transferId: doc.id,
            transferCode: doc.documentCode,
            sourceWarehouseId: doc.sourceWarehouseId,
            destinationWarehouseId: doc.destinationWarehouseId,
          },
          preservedAutoFixIds,
          nonCompletionDisclaimer: CANCELLATION_NON_COMPLETION_DISCLAIMER,
          frozenData: {
            transferId: doc.id,
            transferCode: doc.documentCode,
            sourceTransferId: doc.id,
            sourceTransferCode: doc.documentCode,
            sourceTransferStatusAtCancellation: doc.status,
            receiptId: receipt.receiptId,
            receiptCode: receipt.receiptCode,
            attemptSequence,
            goodsType: doc.goodsType,
            sourceWarehouseId: doc.sourceWarehouseId,
            sourceWarehouseName,
            destinationWarehouseId: doc.destinationWarehouseId,
            destinationWarehouseName,
            recordedValidEpcs: effectiveValidEpcs,
            recordedUnexpectedEligibleEpcs: effectiveUnexpectedEpcs,
            recordedInvalidEpcs: effectiveInvalidEpcs,
            nonRfidActualLines: effectiveNonRfidLines,
            discrepancies: effectiveDiscrepancies,
            dispatchedEpcCount: doc.handoff.dispatchedEpcs.length,
            dispatchedEpcsSnapshot: JSON.parse(
              JSON.stringify(doc.handoff.dispatchedEpcs)
            ),
            unscannedExpectedEpcsSnapshot: JSON.parse(
              JSON.stringify(unscannedExpectedEpcsSnapshot)
            ),
            dispatchedNonRfidLinesSnapshot: JSON.parse(
              JSON.stringify(doc.handoff.dispatchedNonRfidLines)
            ),
            baseDocumentUpdatedAt: receipt.updatedAt,
          },
        };

      const record: CancelledReceivingAttemptRecord = {
        attemptId: `ATT-CANCEL-${doc.id}-${attemptSequence}-${opId}`,
        transferId: doc.id,
        transferCode: doc.documentCode,
        receiptId: receipt.receiptId,
        receiptCode: receipt.receiptCode,
        attemptSequence,
        goodsType: doc.goodsType,
        sourceWarehouseId: doc.sourceWarehouseId,
        destinationWarehouseId: doc.destinationWarehouseId,
        status: TransferReceivingProgressStatus.CANCELLED,
        createdAt: receipt.updatedAt ?? now,
        cancelledAt: now,
        cancelledById: actor.id,
        cancelledByName: actor.name,
        cancellationOperationId: opId,
        snapshot,
      };

      const nextDoc: TransferDocument = {
        ...doc,
        status: TransferStatus.IN_TRANSIT,
        updatedAt: now,
        receipt: null,
        cancelledReceivingAttempts: [
          ...(doc.cancelledReceivingAttempts ?? []),
          record,
        ],
      };

      dataset.transferDocuments[index] = nextDoc;

      appendAuditEvent(dataset, {
        eventId: `AUD-P2-CANCEL-${opId}`,
        eventType: 'TRANSFER_RECEIVING_ATTEMPT_CANCELLED',
        moduleId: 'P2',
        warehouseId: doc.destinationWarehouseId,
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role ?? perm.resolvedRole,
        entityType: 'TRANSFER_RECEIPT',
        entityId: receipt.receiptId,
        documentCode: receipt.receiptCode,
        beforeState: {
          transferStatus: doc.status,
          receiptProgressStatus: receipt.progressStatus,
          attemptSequence,
        },
        afterState: {
          transferStatus: TransferStatus.IN_TRANSIT,
          archivedAttemptId: record.attemptId,
          policy: R25_SOURCE_AUTHORITIES.P2_RECEIVING_ATTEMPT_ARCHIVE_POLICY,
          authority: R26_SOURCE_AUTHORITIES.CANCELLATION_INTEGRITY,
          preservedAutoFixCount: preservedAutoFixIds.length,
          frozenValidCount: effectiveValidEpcs.length,
          frozenUnexpectedCount: effectiveUnexpectedEpcs.length,
          frozenInvalidCount: effectiveInvalidEpcs.length,
          frozenUnscannedCount: unscannedExpectedEpcsSnapshot.length,
        },
        summary: `Hủy bản nháp nhận hàng lần ${attemptSequence} (${receipt.receiptCode}) — phiếu chuyển ${doc.documentCode} giữ nguyên trạng thái Đang đi để tạo lần nhận mới.`,
        occurredAt: now,
      });

      updatedDoc = nextDoc;
      archivedAttempt = record;
      return dataset;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !updatedDoc || !archivedAttempt) {
    const isPersistFail =
      !failCode && commitRes.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      errorCode: isPersistFail
        ? 'PERSISTENCE_FAILED'
        : failCode ?? 'VALIDATION_FAILED',
      message: isPersistFail
        ? 'Không thể lưu bền vững thao tác hủy bản nháp nhận hàng.'
        : failMsg ??
          commitRes.updaterError ??
          'Không thể hủy bản nháp nhận hàng.',
      cancellationOperationId: opId,
      persistenceOutcome: commitRes.persistenceOutcome,
    };
  }

  return {
    success: true,
    idempotentReplay: false,
    document: updatedDoc,
    cancelledAttempt: archivedAttempt,
    snapshot: archivedAttempt.snapshot,
    cancellationOperationId: opId,
    message: `Đã hủy bản nháp nhận hàng ${archivedAttempt.receiptCode}. Phiếu chuyển ${updatedDoc.documentCode} vẫn ở trạng thái Đang đi để bắt đầu lần nhận mới.`,
    persistenceOutcome: commitRes.persistenceOutcome,
  };
}

