/**
 * Phase 05C — P9: M4-F7 Mở lại lô Hoàn thành (Gỡ lỗi) (Mobile)
 * Eligibility, Reviewed Reopen Signature & Atomic Strict-Persistence Service
 * (Sections XIV, XVI, XVII, XVIII, XXX, XXXI, XXXII).
 *
 * Guarantees:
 * - Transitions ONLY COMPLETED -> RECONCILING (never creates a permanent REOPENED status).
 * - Preserves batch identity, expected memberships, EVERY individual EPC receipt state,
 *   recordedValidResults, recordedInvalidResults, recordedSessionEvidence, and immutable completionHistory.
 * - Appends one BatchReopenRecord to reopenHistory and increments reconciliationRevision.
 * - Normalizes active completedAt & finalCompletionEvidence to null while preserving
 *   every historical completion record in append-only completionHistory.
 * - Enforces mandatory reviewedReopenSignature + reopenRequestId cycle-safe idempotency
 *   (stale reopen request from an earlier cycle can NEVER reopen a newer completion cycle).
 * - Enforces strict durable persistence (`requireDurablePersistence: true`) with 100% rollback on failure.
 * - NEVER mutates Product EPC Master, SKU Master, InventoryRecord, or P1–P7 documents.
 */

import {
  BATCH_MEMBERSHIP_CONFLICT_ERROR,
  BatchCompletionRecord,
  BatchReopenRecord,
  EpcBatchDocument,
  EpcBatchStatus,
  getBatchReconciliationRevision,
  getLatestBatchCompletionRecord,
  isEpcBatchDocument,
} from '../../../domain/models/epcBatch';
import {
  appendAuditEvent,
  appendNotificationIntent,
} from '../../../domain/models/evidence';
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
import { DEFAULT_BATCH_ACTOR } from './batchCompletionService';
import { calculateBatchPersistedCounters } from './batchCounterCalculator';
import {
  BatchMembershipIntegrityReport,
  evaluateBatchMembershipIntegrity,
} from './batchTagEligibilityPolicy';

export interface BatchReopenEligibilityResult {
  allowed: boolean;
  reason?: string;
  integrityReport?: BatchMembershipIntegrityReport;
  latestCompletionRecord?: BatchCompletionRecord | null;
  currentRevision: number;
  reopenSignature?: string;
  confirmedCount: number;
  expectedCount: number;
  unscannedCount: number;
  unresolvedInvalidCount: number;
}

/**
 * Computes an exhaustive deterministic signature binding the exact completed cycle
 * reviewed before opening/confirming "Xác nhận Mở lại Lô" (Section XVI).
 */
export function buildBatchReopenSignature(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument,
  integrityReport?: BatchMembershipIntegrityReport
): string {
  const integrity =
    integrityReport ?? evaluateBatchMembershipIntegrity(dataset, batch);
  const revision = getBatchReconciliationRevision(batch);
  const latestCompletion = getLatestBatchCompletionRecord(batch);
  const reopenHistory = batch.reopenHistory ?? [];
  const latestReopenId =
    reopenHistory.length > 0
      ? reopenHistory[reopenHistory.length - 1].reopenId
      : 'NONE';

  const membershipParts = batch.expectedEpcMemberships
    .map(
      (m) =>
        `${m.tagId}:${m.canonicalEpcCode}:${m.receiptState}:${m.cancelledByCompletionId ?? 'NONE'}`
    )
    .sort()
    .join(';');

  const unresolvedInvalidIds = batch.recordedInvalidResults
    .filter((o) => !o.resolved)
    .map((o) => o.observationId)
    .sort()
    .join(',');

  const integrityKey = `CONFLICT=${integrity.hasConflicts}:${[
    ...integrity.conflictingEpcSet,
  ]
    .sort()
    .join(',')}`;

  return [
    `BATCH:${batch.id}|${batch.documentCode}|WH:${batch.warehouseId}|STATUS:${batch.status}`,
    `REV:${revision}|COMPLETIONS:${batch.completionHistory.length}|REOPENS:${reopenHistory.length}|LAST_REOPEN:${latestReopenId}`,
    `LATEST_COMPLETION:${latestCompletion?.completionId ?? 'NONE'}|AT:${latestCompletion?.completedAt ?? 'NONE'}|CONF:${latestCompletion?.finalConfirmedCount ?? -1}|UNREC:${latestCompletion?.finalUnreceivedCount ?? -1}|CANCEL:${latestCompletion?.finalNewlyCancelledCount ?? -1}`,
    `INTEGRITY:${integrityKey}`,
    `UNRESOLVED_ERRORS:${unresolvedInvalidIds}`,
    `MEMBERS:${membershipParts}`,
  ].join('||');
}

/**
 * Evaluates ALL P9 Section XIV reopen eligibility rules. Strictly read-only.
 */
export function evaluateBatchReopenEligibility(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument | null | undefined,
  activeWarehouseId: string,
  options?: {
    isReopening?: boolean;
    actor?: PermissionCheckInputActor;
  }
): BatchReopenEligibilityResult {
  if (!batch) {
    return {
      allowed: false,
      reason: 'Không tìm thấy thông tin lô EPC.',
      currentRevision: 1,
      confirmedCount: 0,
      expectedCount: 0,
      unscannedCount: 0,
      unresolvedInvalidCount: 0,
    };
  }

  const counters = calculateBatchPersistedCounters(batch);
  const integrityReport = evaluateBatchMembershipIntegrity(dataset, batch);
  const currentRevision = getBatchReconciliationRevision(batch);
  const latestCompletion = getLatestBatchCompletionRecord(batch);
  const signature = buildBatchReopenSignature(dataset, batch, integrityReport);

  if (options?.actor) {
    const perm = checkActorPermission(
      options.actor,
      AppCapability.REOPEN_EPC_BATCH,
      activeWarehouseId
    );
    if (!perm.allowed) {
      return {
        allowed: false,
        reason:
          perm.message ??
          'Chỉ Super Admin mới có quyền mở lại lô EPC đã hoàn thành.',
        integrityReport,
        latestCompletionRecord: latestCompletion,
        currentRevision,
        reopenSignature: signature,
        confirmedCount: counters.confirmedCount,
        expectedCount: counters.expectedCount,
        unscannedCount: counters.unscannedCount,
        unresolvedInvalidCount: counters.unresolvedInvalidCount,
      };
    }
  }

  if (batch.warehouseId !== activeWarehouseId) {
    return {
      allowed: false,
      reason: 'Lô EPC không thuộc kho đang làm việc.',
      integrityReport,
      latestCompletionRecord: latestCompletion,
      currentRevision,
      reopenSignature: signature,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
    };
  }

  if (batch.status !== EpcBatchStatus.COMPLETED) {
    return {
      allowed: false,
      reason:
        batch.status === EpcBatchStatus.RECONCILING
          ? 'Lô EPC hiện đang ở trạng thái Đang đối soát.'
          : 'Chỉ có thể mở lại lô EPC đang ở trạng thái Hoàn thành.',
      integrityReport,
      latestCompletionRecord: latestCompletion,
      currentRevision,
      reopenSignature: signature,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
    };
  }

  if (options?.isReopening) {
    return {
      allowed: false,
      reason: 'Đang thực hiện chuyển trạng thái mở lại lô EPC.',
      integrityReport,
      latestCompletionRecord: latestCompletion,
      currentRevision,
      reopenSignature: signature,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
    };
  }

  if (counters.expectedCount === 0) {
    return {
      allowed: false,
      reason: 'Danh sách EPC dự kiến của lô không hợp lệ (rỗng).',
      integrityReport,
      latestCompletionRecord: latestCompletion,
      currentRevision,
      reopenSignature: signature,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
    };
  }

  if (!latestCompletion) {
    return {
      allowed: false,
      reason:
        'Thiếu bản ghi bằng chứng hoàn thành gần nhất. Không thể mở lại lô EPC.',
      integrityReport,
      latestCompletionRecord: null,
      currentRevision,
      reopenSignature: signature,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
    };
  }

  if (integrityReport.hasConflicts) {
    return {
      allowed: false,
      reason:
        integrityReport.summaryMessage ?? BATCH_MEMBERSHIP_CONFLICT_ERROR,
      integrityReport,
      latestCompletionRecord: latestCompletion,
      currentRevision,
      reopenSignature: signature,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
    };
  }

  if (counters.unresolvedInvalidCount > 0) {
    return {
      allowed: false,
      reason: `Dữ liệu hoàn thành có ${counters.unresolvedInvalidCount} bản ghi EPC không hợp lệ chưa được xử lý. Vui lòng kiểm tra dữ liệu lô EPC trước khi mở lại.`,
      integrityReport,
      latestCompletionRecord: latestCompletion,
      currentRevision,
      reopenSignature: signature,
      confirmedCount: counters.confirmedCount,
      expectedCount: counters.expectedCount,
      unscannedCount: counters.unscannedCount,
      unresolvedInvalidCount: counters.unresolvedInvalidCount,
    };
  }

  return {
    allowed: true,
    integrityReport,
    latestCompletionRecord: latestCompletion,
    currentRevision,
    reopenSignature: signature,
    confirmedCount: counters.confirmedCount,
    expectedCount: counters.expectedCount,
    unscannedCount: counters.unscannedCount,
    unresolvedInvalidCount: 0,
  };
}

export interface ReopenCompletedEpcBatchParams {
  batchId: string;
  activeWarehouseId: string;
  /** Unique client-generated request ID for cycle-safe idempotency & stale replay detection */
  reopenRequestId: string;
  /** Mandatory reviewed reopen signature captured when Confirmation Dialog (452:1925) opened */
  reviewedReopenSignature?: string;
  /** Controlled prototype failure injection for DEMO 04 (Source 452:1555) */
  simulateFailure?: boolean;
  actorId?: string;
  actorName?: string;
  actor?: PermissionCheckInputActor;
}

export interface ReopenCompletedEpcBatchResult {
  success: boolean;
  alreadyReopened?: boolean;
  batch?: EpcBatchDocument;
  reopenRecord?: BatchReopenRecord;
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'BATCH_NOT_FOUND'
    | 'INVALID_WAREHOUSE'
    | 'NOT_ELIGIBLE'
    | 'CONFIRMATION_EVIDENCE_REQUIRED'
    | 'STALE_REOPEN_CONFIRMATION'
    | 'STALE_REOPEN_REQUEST'
    | 'SIMULATED_FAILURE'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Executes ONE logically atomic P9 reopen transition (COMPLETED -> RECONCILING)
 * with strict durable persistence (`requireDurablePersistence: true`).
 */
export function reopenCompletedEpcBatch(
  repo: MockDomainRepository,
  params: ReopenCompletedEpcBatchParams
): ReopenCompletedEpcBatchResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.REOPEN_EPC_BATCH,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ??
        'Chỉ Super Admin mới có quyền mở lại lô EPC đã hoàn thành.',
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

  const existingReopenHistory = existing.reopenHistory ?? [];
  const priorReopen = existingReopenHistory.find(
    (r) => r.reopenRequestId === params.reopenRequestId
  );

  if (priorReopen) {
    const isLatestReopen =
      existingReopenHistory[existingReopenHistory.length - 1]?.reopenId ===
      priorReopen.reopenId;

    // Idempotent replay ONLY if batch is still in the exact RECONCILING cycle opened by this request
    if (
      existing.status === EpcBatchStatus.RECONCILING &&
      isLatestReopen &&
      getBatchReconciliationRevision(existing) ===
        priorReopen.resultingReconciliationRevision
    ) {
      return {
        success: true,
        alreadyReopened: true,
        batch: existing,
        reopenRecord: priorReopen,
      };
    }

    // Stale replay after batch was completed again in a later cycle (Section XXXI Scenario D)
    return {
      success: false,
      errorCode: 'STALE_REOPEN_REQUEST',
      errorMessage:
        'Yêu cầu mở lại này thuộc chu kỳ trước đó và không thể mở lại lần hoàn thành mới hơn.',
    };
  }

  const preCheck = evaluateBatchReopenEligibility(
    initialSnap,
    existing,
    params.activeWarehouseId
  );

  if (!preCheck.allowed || !preCheck.latestCompletionRecord || !preCheck.reopenSignature) {
    return {
      success: false,
      errorCode: 'NOT_ELIGIBLE',
      errorMessage: preCheck.reason ?? 'Lô EPC chưa đủ điều kiện mở lại.',
    };
  }

  const reviewedSig = params.reviewedReopenSignature?.trim();
  if (!reviewedSig) {
    return {
      success: false,
      errorCode: 'CONFIRMATION_EVIDENCE_REQUIRED',
      errorMessage:
        'Thiếu bằng chứng xác nhận mở lại lô EPC. Vui lòng rà soát và xác nhận lại.',
    };
  }

  if (reviewedSig !== preCheck.reopenSignature) {
    return {
      success: false,
      errorCode: 'STALE_REOPEN_CONFIRMATION',
      errorMessage:
        'Trạng thái lô EPC hoặc chu kỳ hoàn thành đã thay đổi sau khi mở xác nhận. Vui lòng kiểm tra lại.',
    };
  }

  const nowIso = new Date().toISOString();
  let reopenedBatch: EpcBatchDocument | undefined;
  let reopenRecord: BatchReopenRecord | undefined;
  let failureCode: ReopenCompletedEpcBatchResult['errorCode'];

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

      if (live.warehouseId !== params.activeWarehouseId) {
        failureCode = 'INVALID_WAREHOUSE';
        throw new Error('Lô EPC không thuộc kho đang làm việc.');
      }

      const liveHistory = live.reopenHistory ?? [];
      const livePrior = liveHistory.find(
        (r) => r.reopenRequestId === params.reopenRequestId
      );
      if (livePrior) {
        const isLatest =
          liveHistory[liveHistory.length - 1]?.reopenId === livePrior.reopenId;
        if (
          live.status === EpcBatchStatus.RECONCILING &&
          isLatest &&
          getBatchReconciliationRevision(live) ===
            livePrior.resultingReconciliationRevision
        ) {
          reopenedBatch = live;
          reopenRecord = livePrior;
          return working;
        }
        failureCode = 'STALE_REOPEN_REQUEST';
        throw new Error(
          'Yêu cầu mở lại này thuộc chu kỳ trước đó và không thể mở lại lần hoàn thành mới hơn.'
        );
      }

      const txCheck = evaluateBatchReopenEligibility(
        working,
        live,
        params.activeWarehouseId
      );
      if (!txCheck.allowed || !txCheck.latestCompletionRecord || !txCheck.reopenSignature) {
        failureCode = 'NOT_ELIGIBLE';
        throw new Error(txCheck.reason ?? 'Lô EPC không còn đủ điều kiện mở lại.');
      }

      const txReviewedSig = params.reviewedReopenSignature?.trim();
      if (!txReviewedSig) {
        failureCode = 'CONFIRMATION_EVIDENCE_REQUIRED';
        throw new Error(
          'Thiếu bằng chứng xác nhận mở lại lô EPC. Vui lòng rà soát và xác nhận lại.'
        );
      }

      if (txReviewedSig !== txCheck.reopenSignature) {
        failureCode = 'STALE_REOPEN_CONFIRMATION';
        throw new Error(
          'Trạng thái lô EPC hoặc chu kỳ hoàn thành đã thay đổi trước khi lưu. Vui lòng rà soát lại.'
        );
      }

      // Controlled failure injection AFTER validation -> proves 100% atomic rollback (DEMO 04)
      if (params.simulateFailure) {
        failureCode = 'SIMULATED_FAILURE';
        throw new Error('Lỗi mất kết nối dữ liệu');
      }

      const prevRevision = getBatchReconciliationRevision(live);
      const nextRevision = prevRevision + 1;
      const actorId =
        params.actorId ??
        (params.actor ? perm.resolvedActorId : DEFAULT_BATCH_ACTOR.id);
      const actorName =
        params.actorName ??
        (params.actor ? perm.resolvedActorName : DEFAULT_BATCH_ACTOR.name);
      const counters = calculateBatchPersistedCounters(live);

      const newReopenRecord: BatchReopenRecord = {
        reopenId: `REOPEN-${live.id}-${liveHistory.length + 1}`,
        reopenRequestId: params.reopenRequestId,
        batchId: live.id,
        previousCompletionId: txCheck.latestCompletionRecord.completionId,
        previousStatus: EpcBatchStatus.COMPLETED,
        resultingStatus: EpcBatchStatus.RECONCILING,
        reopenedAt: nowIso,
        reopenedById: actorId,
        reopenedByName: actorName,
        previousReconciliationRevision: prevRevision,
        resultingReconciliationRevision: nextRevision,
        confirmedCountAtReopen: counters.confirmedCount,
        unreceivedCountAtReopen: counters.unscannedCount,
      };

      // Strictly preserve: expectedEpcMemberships (and every receiptState),
      // recordedValidResults, recordedInvalidResults, recordedSessionEvidence,
      // original reconciliationStartedAt, and immutable append-only completionHistory.
      const nextDoc: EpcBatchDocument = {
        ...live,
        status: EpcBatchStatus.RECONCILING,
        updatedAt: nowIso,
        completedAt: null,
        finalCompletionEvidence: null,
        reconciliationRevision: nextRevision,
        reopenedAt: nowIso,
        reopenedById: actorId,
        reopenedByName: actorName,
        reopenHistory: [...liveHistory, newReopenRecord],
      };

      reopenedBatch = nextDoc;
      reopenRecord = newReopenRecord;
      working.epcBatches[idx] = nextDoc;

      appendAuditEvent(working, {
        eventId: `AUD-P9-REOPEN-${newReopenRecord.reopenId}-${Date.now()}`,
        eventType: 'EPC_BATCH_REOPENED',
        moduleId: 'P9',
        warehouseId: live.warehouseId,
        actorId,
        actorName,
        actorRole: perm.resolvedRole,
        entityType: 'EPC_BATCH',
        entityId: live.id,
        documentCode: live.documentCode,
        beforeState: {
          status: EpcBatchStatus.COMPLETED,
          reconciliationRevision: prevRevision,
        },
        afterState: {
          status: EpcBatchStatus.RECONCILING,
          reconciliationRevision: nextRevision,
          reopenId: newReopenRecord.reopenId,
        },
        summary: `Super Admin mở lại ${live.documentCode} (Hoàn thành -> Đang đối soát, chu kỳ #${nextRevision}).`,
        occurredAt: nowIso,
      });

      appendNotificationIntent(working, {
        notificationId: `NTF-P9-REOPEN-${newReopenRecord.reopenId}-${Date.now()}`,
        channel: 'SUPERVISOR_QUEUE',
        recipientRole: 'BATCH_ADMIN',
        targetWarehouseId: live.warehouseId,
        moduleId: 'P9',
        triggerType: 'BATCH_REOPENED',
        relatedDocumentId: live.id,
        relatedDocumentCode: live.documentCode,
        title: `Đã mở lại ${live.documentCode}`,
        message: `${actorName} vừa mở lại ${live.documentCode} sang trạng thái Đang đối soát (chu kỳ #${nextRevision}).`,
        deliveryStatus: 'SIMULATED_NOTIFICATION',
        createdAt: nowIso,
      });

      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !reopenedBatch) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';

    if (isPersistenceFailure) {
      return {
        success: false,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage:
          'Không thể lưu trạng thái mở lại lô EPC vào bộ nhớ thiết bị. Trạng thái Hoàn thành vẫn được giữ nguyên.',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ??
        'Không thể mở lại lô EPC. Dữ liệu đã được giữ nguyên.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  return {
    success: true,
    batch: reopenedBatch,
    reopenRecord,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}
