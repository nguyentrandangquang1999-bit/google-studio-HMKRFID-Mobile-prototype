/**
 * Phase 05B — P8: M4-F6 Hoàn thành lô EPC — Eligibility, Completion Plan Signature & Strict Atomic Commit
 * (Sections XXX–XXXV, XL).
 *
 * Guarantees:
 * - Unresolved invalid observations strictly block completion.
 * - Requires at least 1 confirmed EPC (prototype safeguard, Section XXX).
 * - Partial completion cancels ONLY unconfirmed CREATED tags to CANCELLED_BY_BATCH.
 * - Preserves LOST, prior CANCELLED_BY_BATCH, CANCELLED_OPERATIONAL, and all RECEIPT_CONFIRMED tags.
 * - Binds completion commit to comprehensive completionPlanSignature; rejects stale plans.
 * - Direct service call cannot bypass mandatory partial-completion confirmation.
 * - Uses strict durable persistence (`requireDurablePersistence: true`); failed storage write leaves memory untouched.
 * - Persists complete BatchCompletionRecord for Phase 05C P9 handoff.
 * - NEVER mutates product EPC Master, SKU Master, InventoryRecord, or P1–P7 documents.
 */

import {
  BATCH_MEMBERSHIP_CONFLICT_ERROR,
  BatchCompletionRecord,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  getBatchReconciliationRevision,
  isEpcBatchDocument,
  PreservedNonCancelledTagSnapshot,
} from '../../../domain/models/epcBatch';
import { appendAuditEvent } from '../../../domain/models/evidence';
import {
  AppCapability,
  checkActorPermission,
  PermissionCheckInputActor,
} from '../../../domain/models/permissions';
import { SharedDomainDataset } from '../../../domain/models/types';
import {
  MockDomainRepository,
  PersistenceOutcome,
} from '../../../services/repositories/mockRepository';
import {
  BatchCancellationPlan,
  calculateBatchPersistedCounters,
  computeBatchCancellationPlan,
} from './batchCounterCalculator';
import {
  BatchMembershipIntegrityReport,
  evaluateBatchMembershipIntegrity,
} from './batchTagEligibilityPolicy';

export const DEFAULT_BATCH_ACTOR = {
  id: 'OP-MOBILE-01',
  name: 'Nhân viên kho (Mobile)',
} as const;

export interface BatchCompletionEligibilityResult {
  allowed: boolean;
  reason?: string;
  integrityReport?: BatchMembershipIntegrityReport;
  cancellationPlan?: BatchCancellationPlan;
  completionPlanSignature?: string;
  unresolvedInvalidCount: number;
  confirmedCount: number;
  expectedCount: number;
  unscannedCount: number;
}

/**
 * Builds an exhaustive deterministic signature covering every reviewed business field
 * of a batch completion plan (Section XXXIV + P8-F01/P8-F02).
 */
export function buildBatchCompletionPlanSignature(
  batch: EpcBatchDocument,
  plan: BatchCancellationPlan,
  unresolvedInvalidIds: readonly string[],
  integrityReport?: BatchMembershipIntegrityReport
): string {
  const membershipParts = batch.expectedEpcMemberships
    .map(
      (m) =>
        `${m.tagId}:${m.canonicalEpcCode}:${m.receiptState}:${m.cancelledByCompletionId ?? 'NONE'}`
    )
    .sort()
    .join(';');

  const confirmedIds = plan.confirmedMemberships
    .map((m) => m.tagId)
    .sort()
    .join(',');
  const unreceivedIds = plan.unreceivedMemberships
    .map((m) => m.tagId)
    .sort()
    .join(',');
  const cancellableIds = plan.newlyCancellableMemberships
    .map((m) => m.tagId)
    .sort()
    .join(',');
  const unresolvedSorted = [...unresolvedInvalidIds].sort().join(',');
  const integrityKey = integrityReport
    ? `CONFLICT=${integrityReport.hasConflicts}:${[
        ...integrityReport.conflictingEpcSet,
      ]
        .sort()
        .join(',')}`
    : 'CONFLICT=UNCHECKED';

  const revision = getBatchReconciliationRevision(batch);
  const reopenHistory = batch.reopenHistory ?? [];
  const latestCompletionId =
    batch.completionHistory.length > 0
      ? batch.completionHistory[batch.completionHistory.length - 1].completionId
      : 'NONE';
  const latestReopenId =
    reopenHistory.length > 0
      ? reopenHistory[reopenHistory.length - 1].reopenId
      : 'NONE';

  const revocationCount = batch.receiptRevocationHistory?.length ?? 0;

  return [
    `BATCH:${batch.id}|${batch.documentCode}|WH:${batch.warehouseId}|STATUS:${batch.status}|REV:${revision}|HIST:${batch.completionHistory.length}:${latestCompletionId}|REOPENS:${reopenHistory.length}:${latestReopenId}|REVS:${revocationCount}`,
    `INTEGRITY:${integrityKey}`,
    `COUNTS:EXP=${plan.expectedCount},CONF=${plan.confirmedCount},UNREC=${plan.unreceivedCount},CANCEL=${plan.newlyCancellableCount}`,
    `CONFIRMED:${confirmedIds}`,
    `UNRECEIVED:${unreceivedIds}`,
    `CANCELLABLE:${cancellableIds}`,
    `ERRORS:${unresolvedSorted}`,
    `MEMBERS:${membershipParts}`,
  ].join('||');
}

/**
 * Evaluates ALL Section XXX completion guards for "Hoàn thành Lô". Strictly read-only.
 */
export function evaluateBatchCompletionEligibility(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument | null | undefined,
  activeWarehouseId: string,
  options?: {
    hasActiveUnrecordedScan?: boolean;
    isRecording?: boolean;
    isCompleting?: boolean;
    actor?: PermissionCheckInputActor;
  }
): BatchCompletionEligibilityResult {
  if (!batch) {
    return {
      allowed: false,
      reason: 'Không tìm thấy thông tin lô EPC.',
      unresolvedInvalidCount: 0,
      confirmedCount: 0,
      expectedCount: 0,
      unscannedCount: 0,
    };
  }

  const counters = calculateBatchPersistedCounters(batch);
  const plan = computeBatchCancellationPlan(batch);
  const integrityReport = evaluateBatchMembershipIntegrity(dataset, batch);
  const unresolvedIds = counters.unresolvedInvalidObservations.map(
    (o) => o.observationId
  );
  const signature = buildBatchCompletionPlanSignature(
    batch,
    plan,
    unresolvedIds,
    integrityReport
  );

  if (options?.actor) {
    const perm = checkActorPermission(
      options.actor,
      AppCapability.COMPLETE_EPC_BATCH,
      activeWarehouseId
    );
    if (!perm.allowed) {
      return {
        allowed: false,
        reason:
          perm.message ?? 'Tài khoản không có quyền hoàn thành lô EPC.',
        integrityReport,
        cancellationPlan: plan,
        completionPlanSignature: signature,
        unresolvedInvalidCount: counters.unresolvedInvalidCount,
        confirmedCount: counters.confirmedCount,
        expectedCount: counters.expectedCount,
        unscannedCount: counters.unscannedCount,
      };
    }
  }

  if (batch.warehouseId !== activeWarehouseId) {
    return {
      allowed: false,
      reason: 'Lô EPC không thuộc kho đang làm việc.',
      integrityReport,
      cancellationPlan: plan,
      completionPlanSignature: signature,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
    };
  }

  if (batch.status !== EpcBatchStatus.RECONCILING) {
    return {
      allowed: false,
      reason:
        batch.status === EpcBatchStatus.COMPLETED
          ? 'Lô EPC đã hoàn thành.'
          : 'Lô EPC phải ở trạng thái Đang đối soát trước khi hoàn thành.',
      integrityReport,
      cancellationPlan: plan,
      completionPlanSignature: signature,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
    };
  }

  if (
    options?.hasActiveUnrecordedScan ||
    options?.isRecording ||
    options?.isCompleting
  ) {
    return {
      allowed: false,
      reason: 'Đang có phiên quét hoặc thao tác xử lý chưa hoàn tất.',
      integrityReport,
      cancellationPlan: plan,
      completionPlanSignature: signature,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
    };
  }

  if (counters.expectedCount === 0) {
    return {
      allowed: false,
      reason: 'Danh sách EPC dự kiến của lô không hợp lệ (rỗng).',
      integrityReport,
      cancellationPlan: plan,
      completionPlanSignature: signature,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
    };
  }

  if (integrityReport.hasConflicts) {
    return {
      allowed: false,
      reason:
        integrityReport.summaryMessage ?? BATCH_MEMBERSHIP_CONFLICT_ERROR,
      integrityReport,
      cancellationPlan: plan,
      completionPlanSignature: signature,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
    };
  }

  if (counters.unresolvedInvalidCount > 0) {
    return {
      allowed: false,
      reason: `Vui lòng xử lý hết ${counters.unresolvedInvalidCount} EPC không hợp lệ trước khi hoàn thành lô.`,
      integrityReport,
      cancellationPlan: plan,
      completionPlanSignature: signature,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
    };
  }

  if (counters.confirmedCount < 1) {
    return {
      allowed: false,
      reason: 'Cần xác nhận nhận ít nhất 1 EPC hợp lệ trước khi hoàn thành lô.',
      integrityReport,
      cancellationPlan: plan,
      completionPlanSignature: signature,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
    };
  }

  return {
    allowed: true,
    integrityReport,
    cancellationPlan: plan,
    completionPlanSignature: signature,
    unresolvedInvalidCount: 0,
    confirmedCount: counters.confirmedCount,
    expectedCount: counters.expectedCount,
    unscannedCount: counters.unscannedCount,
  };
}

export interface CompleteEpcBatchParams {
  batchId: string;
  activeWarehouseId: string;
  /**
   * Reviewed completion plan signature captured before commit.
   * Rejects stale confirmation if any material batch/tag state changed before commit.
   */
  reviewedCompletionSignature?: string;
  /**
   * Must be explicitly true when unreceivedCount > 0 (partial completion confirmation).
   * Prevents direct service invocation from bypassing partial-completion confirmation.
   */
  partialCompletionConfirmed?: boolean;
  /** Optional unique completion request ID for multi-cycle replay protection (P9 Section XXXI Scenario A) */
  completionRequestId?: string;
  /** Controlled prototype failure simulation (DEMO 16 / Source 1251:1557) */
  simulateFailure?: boolean;
  actorId?: string;
  actorName?: string;
  actor?: PermissionCheckInputActor;
}

export interface CompleteEpcBatchResult {
  success: boolean;
  alreadyCompleted?: boolean;
  batch?: EpcBatchDocument;
  completionRecord?: BatchCompletionRecord;
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'BATCH_NOT_FOUND'
    | 'INVALID_WAREHOUSE'
    | 'NOT_ELIGIBLE'
    | 'PARTIAL_CONFIRMATION_REQUIRED'
    | 'CONFIRMATION_EVIDENCE_REQUIRED'
    | 'STALE_COMPLETION_PLAN'
    | 'SIMULATED_FAILURE'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Executes ONE logically atomic P8 batch completion (Sections XXXI–XXXV, XL).
 */
export function completeEpcBatch(
  repo: MockDomainRepository,
  params: CompleteEpcBatchParams
): CompleteEpcBatchResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.COMPLETE_EPC_BATCH,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ?? 'Tài khoản không có quyền hoàn thành lô EPC.',
    };
  }

  const initialSnap = repo.getSnapshot();
  const existing = initialSnap.epcBatches
    .filter(isEpcBatchDocument)
    .find((b) => b.id === params.batchId);

  if (!existing) {
    return {
      success: false,
      errorCode: 'BATCH_NOT_FOUND',
      errorMessage: 'Không tìm thấy lô EPC.',
    };
  }

  if (existing.warehouseId !== params.activeWarehouseId) {
    return {
      success: false,
      errorCode: 'INVALID_WAREHOUSE',
      errorMessage: 'Lô EPC không thuộc kho đang làm việc.',
    };
  }

  // Cycle-aware completionRequestId replay guard (P9 Section XXXI Scenario A)
  if (params.completionRequestId) {
    const priorByReq = existing.completionHistory.find(
      (c) => c.completionRequestId === params.completionRequestId
    );
    if (priorByReq) {
      if (
        existing.status === EpcBatchStatus.COMPLETED &&
        existing.finalCompletionEvidence?.completionId === priorByReq.completionId
      ) {
        return {
          success: true,
          alreadyCompleted: true,
          batch: existing,
          completionRecord: priorByReq,
        };
      }
      return {
        success: false,
        errorCode: 'STALE_COMPLETION_PLAN',
        errorMessage:
          'Yêu cầu hoàn thành này thuộc chu kỳ đối soát trước đó và không thể áp dụng cho chu kỳ hiện tại.',
      };
    }
  }

  // Idempotency guard: already COMPLETED -> zero duplicate cancellation or mutation
  if (existing.status === EpcBatchStatus.COMPLETED) {
    return {
      success: true,
      alreadyCompleted: true,
      batch: existing,
      completionRecord: existing.finalCompletionEvidence ?? undefined,
    };
  }

  const preCheck = evaluateBatchCompletionEligibility(
    initialSnap,
    existing,
    params.activeWarehouseId
  );

  if (!preCheck.allowed || !preCheck.cancellationPlan || !preCheck.completionPlanSignature) {
    return {
      success: false,
      errorCode: 'NOT_ELIGIBLE',
      errorMessage: preCheck.reason ?? 'Lô EPC chưa đủ điều kiện hoàn thành.',
    };
  }

  if (
    preCheck.cancellationPlan.requiresPartialConfirmation &&
    params.partialCompletionConfirmed !== true
  ) {
    return {
      success: false,
      errorCode: 'PARTIAL_CONFIRMATION_REQUIRED',
      errorMessage:
        'Còn EPC chưa xác nhận nhận. Bắt buộc xác nhận kế hoạch hoàn thành lô một phần trước khi chốt.',
    };
  }

  const reviewedSig = params.reviewedCompletionSignature?.trim();
  if (!reviewedSig) {
    return {
      success: false,
      errorCode: 'CONFIRMATION_EVIDENCE_REQUIRED',
      errorMessage:
        'Thiếu bằng chứng xác nhận kế hoạch hoàn thành lô. Vui lòng kiểm tra lại và xác nhận.',
    };
  }

  if (reviewedSig !== preCheck.completionPlanSignature) {
    return {
      success: false,
      errorCode: 'STALE_COMPLETION_PLAN',
      errorMessage:
        'Kế hoạch hoàn thành lô đã thay đổi do trạng thái EPC hoặc danh sách lỗi vừa cập nhật. Vui lòng rà soát và xác nhận lại.',
    };
  }

  const nowIso = new Date().toISOString();
  let completedBatch: EpcBatchDocument | undefined;
  let completionRecord: BatchCompletionRecord | undefined;
  let failureCode: CompleteEpcBatchResult['errorCode'];

  const commitResult = repo.commitDomainUpdateWithResult(
    (working) => {
      const idx = working.epcBatches.findIndex((b) => b.id === params.batchId);
      if (idx < 0) {
        failureCode = 'BATCH_NOT_FOUND';
        throw new Error('Không tìm thấy lô EPC.');
      }

      const live = working.epcBatches[idx];
      if (!isEpcBatchDocument(live)) {
        failureCode = 'BATCH_NOT_FOUND';
        throw new Error('Dữ liệu lô EPC không hợp lệ.');
      }

      if (live.status === EpcBatchStatus.COMPLETED) {
        completedBatch = live;
        completionRecord = live.finalCompletionEvidence ?? undefined;
        return working;
      }

      const txCheck = evaluateBatchCompletionEligibility(
        working,
        live,
        params.activeWarehouseId
      );
      if (!txCheck.allowed || !txCheck.cancellationPlan || !txCheck.completionPlanSignature) {
        failureCode = 'NOT_ELIGIBLE';
        throw new Error(
          txCheck.reason ?? 'Lô EPC không còn đủ điều kiện hoàn thành.'
        );
      }

      if (
        txCheck.cancellationPlan.requiresPartialConfirmation &&
        params.partialCompletionConfirmed !== true
      ) {
        failureCode = 'PARTIAL_CONFIRMATION_REQUIRED';
        throw new Error(
          'Còn EPC chưa xác nhận nhận. Bắt buộc xác nhận hoàn thành một phần.'
        );
      }

      const txReviewedSig = params.reviewedCompletionSignature?.trim();
      if (!txReviewedSig) {
        failureCode = 'CONFIRMATION_EVIDENCE_REQUIRED';
        throw new Error(
          'Thiếu bằng chứng xác nhận kế hoạch hoàn thành lô. Vui lòng kiểm tra lại và xác nhận.'
        );
      }

      if (txReviewedSig !== txCheck.completionPlanSignature) {
        failureCode = 'STALE_COMPLETION_PLAN';
        throw new Error(
          'Kế hoạch hoàn thành lô đã thay đổi trước khi lưu. Vui lòng rà soát lại.'
        );
      }

      // Controlled failure simulation AFTER validation & planning -> proves 100% atomic rollback (DEMO 16)
      if (params.simulateFailure) {
        failureCode = 'SIMULATED_FAILURE';
        throw new Error('Lỗi mất kết nối dữ liệu');
      }

      const plan = txCheck.cancellationPlan;
      const completionId = `CMP-${live.id}-${live.completionHistory.length + 1}`;
      const cancellableIdSet = new Set(
        plan.newlyCancellableMemberships.map((m) => m.tagId)
      );

      // Transition ONLY unconfirmed CREATED tags to CANCELLED_BY_BATCH; preserve all other states!
      const nextMemberships = live.expectedEpcMemberships.map((member) => {
        if (
          cancellableIdSet.has(member.tagId) &&
          member.receiptState === BatchTagReceiptState.CREATED
        ) {
          return {
            ...member,
            receiptState: BatchTagReceiptState.CANCELLED_BY_BATCH,
            cancelledByCompletionId: completionId,
          };
        }
        return member;
      });

      const preservedNonCancelledUnreceived: PreservedNonCancelledTagSnapshot[] =
        plan.preservedNonCancellableMemberships.map((m) => ({
          tagId: m.tagId,
          canonicalEpcCode: m.canonicalEpcCode,
          receiptState: m.receiptState,
        }));

      // Frozen valid confirmation evidence for Completed Read-Only Detail (1251:1411) & P9 handoff
      // Bind only to active (non-revoked) confirmation entries
      const validByTagId = new Map(
        live.recordedValidResults
          .filter((r) => !r.revokedByOperationId)
          .map((r) => [r.tagId, r])
      );
      const confirmedEvidence = plan.confirmedMemberships.map((m) => {
        const existingRec = validByTagId.get(m.tagId);
        if (existingRec) return { ...existingRec };
        return {
          recordId: `REC-FROZEN-${m.tagId}`,
          tagId: m.tagId,
          canonicalEpcCode: m.canonicalEpcCode,
          sessionId: m.confirmedSessionId ?? 'UNKNOWN',
          scanMethod: 'RFID' as any,
          previousReceiptState:
            m.previousStateBeforeConfirmation ?? m.originalReceiptState,
          resultingReceiptState: BatchTagReceiptState.RECEIPT_CONFIRMED as const,
          recordedAt: m.confirmedAt ?? nowIso,
        };
      });

      const resolvedActorId =
        params.actorId ??
        (params.actor ? perm.resolvedActorId : DEFAULT_BATCH_ACTOR.id);
      const resolvedActorName =
        params.actorName ??
        (params.actor ? perm.resolvedActorName : DEFAULT_BATCH_ACTOR.name);

      const record: BatchCompletionRecord = {
        completionId,
        completionRequestId: params.completionRequestId,
        reconciliationRevision: getBatchReconciliationRevision(live),
        completedAt: nowIso,
        completedById: resolvedActorId,
        completedByName: resolvedActorName,
        completionKind: plan.completionKind,
        expectedCount: plan.expectedCount,
        finalConfirmedCount: plan.confirmedCount,
        finalUnreceivedCount: plan.unreceivedCount,
        finalNewlyCancelledCount: plan.newlyCancellableCount,
        confirmedTagIds: plan.confirmedMemberships.map((m) => m.tagId),
        confirmedEvidence,
        unreceivedTagIds: plan.unreceivedMemberships.map((m) => m.tagId),
        newlyCancelledTagIds: plan.newlyCancellableMemberships.map(
          (m) => m.tagId
        ),
        newlyCancelledEpcCodes: plan.newlyCancellableMemberships.map(
          (m) => m.canonicalEpcCode
        ),
        preservedNonCancelledUnreceived,
      };

      const nextDoc: EpcBatchDocument = {
        ...live,
        status: EpcBatchStatus.COMPLETED,
        updatedAt: nowIso,
        completedAt: nowIso,
        expectedEpcMemberships: nextMemberships,
        completionHistory: [...live.completionHistory, record],
        finalCompletionEvidence: record,
      };

      completedBatch = nextDoc;
      completionRecord = record;
      working.epcBatches[idx] = nextDoc;

      appendAuditEvent(working, {
        eventId: `AUD-P8-CMP-${completionId}-${Date.now()}`,
        eventType: 'EPC_BATCH_COMPLETED',
        moduleId: 'P8',
        warehouseId: live.warehouseId,
        actorId: resolvedActorId,
        actorName: resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'EPC_BATCH',
        entityId: live.id,
        documentCode: live.documentCode,
        beforeState: { status: live.status },
        afterState: {
          status: EpcBatchStatus.COMPLETED,
          completionId,
          completionKind: plan.completionKind,
          finalConfirmedCount: plan.confirmedCount,
          finalNewlyCancelledCount: plan.newlyCancellableCount,
        },
        summary: `Hoàn thành ${live.documentCode} (${plan.confirmedCount}/${plan.expectedCount} EPC xác nhận nhận, hủy mới ${plan.newlyCancellableCount} EPC).`,
        occurredAt: nowIso,
      });

      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !completedBatch) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';

    if (isPersistenceFailure) {
      return {
        success: false,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage: 'Lỗi mất kết nối dữ liệu',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ??
        'Không thể hoàn thành lô EPC. Dữ liệu đã được giữ nguyên.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  return {
    success: true,
    batch: completedBatch,
    completionRecord,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}
