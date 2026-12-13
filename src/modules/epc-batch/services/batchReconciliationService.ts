/**
 * Phase 05B & Phase 07 R2.0 — P8: Atomic Batch Opening Transition, Real-Time Durable Tag Confirmation,
 * Session Recording & Invalid Observation Resolution Service (Sections XIV, XXVI, XXVII, XXVIII, XXIX, XXXV + APP-M4-F5).
 *
 * Uses strict durable persistence (`requireDurablePersistence: true`) on every mutation:
 * - If storage persistence fails, in-memory domain state remains 100% unchanged and
 *   ZERO subscribers are notified.
 * - Enforces AppCapability.RECONCILE_EPC_BATCH + warehouse scope (APP-M4-F5-AC-11).
 * - NEVER mutates product EPC Master, SKU Master, InventoryRecord, or P1–P7 documents.
 */

import {
  BatchReceiptRevocationItem,
  BatchReceiptRevocationRecord,
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  getBatchReconciliationRevision,
  isEpcBatchDocument,
  P8TagValidationOutcome,
  RecordedBatchInvalidObservation,
  RecordedBatchSessionEvidence,
  RecordedBatchValidResult,
} from '../../../domain/models/epcBatch';
import { appendAuditEvent } from '../../../domain/models/evidence';
import {
  isSupplierReceivingDocument,
  SupplierReceivingStatus,
} from '../../../domain/models/packingReceiving';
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
import { buildBulkSelectionSignature } from '../../../services/utils/epcListUtils';
import {
  buildBatchSessionReviewSignature,
  evaluateSingleBatchTag,
  normalizeCanonicalBatchEpc,
  SessionInvalidTagObservation,
  SessionValidTagCandidate,
} from './batchTagEligibilityPolicy';

export interface StartBatchReconciliationParams {
  batchId: string;
  activeWarehouseId: string;
  actor?: PermissionCheckInputActor;
}

export interface StartBatchReconciliationResult {
  success: boolean;
  alreadyReconciling?: boolean;
  batch?: EpcBatchDocument;
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'BATCH_NOT_FOUND'
    | 'INVALID_WAREHOUSE'
    | 'BATCH_ALREADY_COMPLETED'
    | 'UNSUPPORTED_STATUS'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Transitions a SENT_TO_SUPPLIER batch to RECONCILING durably (Section XIV).
 * Idempotent if already RECONCILING (never resets progress).
 * Rejects COMPLETED batches (must open read-only; no P9 reopening in P8).
 */
export function startBatchReconciliation(
  repo: MockDomainRepository,
  params: StartBatchReconciliationParams
): StartBatchReconciliationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECONCILE_EPC_BATCH,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ?? 'Tài khoản không có quyền đối soát lô EPC.',
    };
  }

  const snap = repo.getSnapshot();
  const existing = snap.epcBatches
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

  if (existing.status === EpcBatchStatus.RECONCILING) {
    return {
      success: true,
      alreadyReconciling: true,
      batch: existing,
    };
  }

  if (existing.status === EpcBatchStatus.COMPLETED) {
    return {
      success: false,
      errorCode: 'BATCH_ALREADY_COMPLETED',
      errorMessage: 'Lô EPC đã hoàn thành, chỉ được phép xem chi tiết.',
    };
  }

  if (existing.status !== EpcBatchStatus.SENT_TO_SUPPLIER) {
    return {
      success: false,
      errorCode: 'UNSUPPORTED_STATUS',
      errorMessage: 'Trạng thái lô EPC không hỗ trợ chuyển sang Đang đối soát.',
    };
  }

  const nowIso = new Date().toISOString();
  let updatedBatch: EpcBatchDocument | undefined;
  let failureCode: StartBatchReconciliationResult['errorCode'];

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

      if (live.status === EpcBatchStatus.RECONCILING) {
        updatedBatch = live;
        return working;
      }

      if (live.status !== EpcBatchStatus.SENT_TO_SUPPLIER) {
        failureCode =
          live.status === EpcBatchStatus.COMPLETED
            ? 'BATCH_ALREADY_COMPLETED'
            : 'UNSUPPORTED_STATUS';
        throw new Error('Trạng thái lô EPC đã thay đổi.');
      }

      const next: EpcBatchDocument = {
        ...live,
        status: EpcBatchStatus.RECONCILING,
        reconciliationStartedAt: live.reconciliationStartedAt ?? nowIso,
        updatedAt: nowIso,
      };
      updatedBatch = next;
      working.epcBatches[idx] = next;

      appendAuditEvent(working, {
        eventId: `AUD-P8-START-${live.id}-${Date.now()}`,
        eventType: 'EPC_BATCH_RECONCILIATION_STARTED',
        moduleId: 'P8',
        warehouseId: live.warehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'EPC_BATCH',
        entityId: live.id,
        documentCode: live.documentCode,
        beforeState: { status: live.status },
        afterState: { status: next.status },
        summary: `Mở đối soát ${live.documentCode} (Đã gửi NCC -> Đang đối soát).`,
        occurredAt: nowIso,
      });

      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !updatedBatch) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';

    if (isPersistenceFailure) {
      return {
        success: false,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage:
          'Không thể lưu trạng thái Đang đối soát vào bộ nhớ thiết bị. Trạng thái Đã gửi NCC được giữ nguyên.',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ?? 'Không thể chuyển trạng thái lô EPC.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  return {
    success: true,
    batch: updatedBatch,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

export interface ConfirmBatchTagRealtimeParams {
  batchId: string;
  activeWarehouseId: string;
  sessionId: string;
  scanEventId: string;
  rawCode: string;
  scanMethod: BatchScanMethod;
  explicitLogicalDuplicate?: boolean;
  expectedReconciliationRevision?: number;
  /**
   * When true (default), invalid observations are persisted immediately to `recordedInvalidResults`.
   * When false (live RFID/QR scanner controller), valid tags confirm durably immediately while
   * invalid observations remain uncommitted until `Ghi nhận` (or discarded cleanly on `Hủy`).
   */
  persistInvalidImmediately?: boolean;
  actor?: PermissionCheckInputActor;
}

export interface ConfirmBatchTagRealtimeResult {
  success: boolean;
  alreadyProcessed?: boolean;
  coalescedRawDuplicate?: boolean;
  isValidTag?: boolean;
  shouldPauseScanner?: boolean;
  batch?: EpcBatchDocument;
  confirmedTagId?: string;
  canonicalEpcCode?: string;
  validationOutcome?: P8TagValidationOutcome;
  recordedValidResult?: RecordedBatchValidResult;
  recordedInvalidObservation?: RecordedBatchInvalidObservation;
  /** Uncommitted invalid observation returned when `persistInvalidImmediately === false` */
  uncommittedInvalidObservation?: SessionInvalidTagObservation;
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'BATCH_NOT_FOUND'
    | 'INVALID_WAREHOUSE'
    | 'INVALID_BATCH_STATUS'
    | 'SESSION_STATE_DRIFT'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Real-time durable tag confirmation during active P8 scanning (Phase 07 R2.0 — FINAL-F01 & APP-M4-F5).
 *
 * - Confirms valid supplier tags (CREATED, CANCELLED_BY_BATCH, LOST -> RECEIPT_CONFIRMED) durably.
 * - Classifies same-session deliberate logical / QR duplicate as INVALID_DUPLICATE_SESSION ("Trùng phiên")
 *   while coalescing routine repeated RFID hardware frames.
 * - Persists removable invalid observations immediately so unresolved errors block completion until deleted.
 * - On storage failure (`PERSISTENCE_FAILED`), performs zero in-memory mutation and instructs caller to pause scanner.
 * - Already-confirmed tags from earlier scan events in the session remain durably confirmed even if the session is later cancelled.
 */
export function confirmBatchTagRealtime(
  repo: MockDomainRepository,
  params: ConfirmBatchTagRealtimeParams
): ConfirmBatchTagRealtimeResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECONCILE_EPC_BATCH,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      shouldPauseScanner: true,
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ?? 'Tài khoản không có quyền đối soát lô EPC.',
    };
  }

  const snap = repo.getSnapshot();
  const existing = snap.epcBatches
    .filter(isEpcBatchDocument)
    .find((b) => b.id === params.batchId);

  if (!existing) {
    return {
      success: false,
      shouldPauseScanner: true,
      errorCode: 'BATCH_NOT_FOUND',
      errorMessage: 'Không tìm thấy lô EPC.',
    };
  }

  if (existing.warehouseId !== params.activeWarehouseId) {
    return {
      success: false,
      shouldPauseScanner: true,
      errorCode: 'INVALID_WAREHOUSE',
      errorMessage: 'Lô EPC không thuộc kho đang làm việc.',
    };
  }

  if (existing.status !== EpcBatchStatus.RECONCILING) {
    return {
      success: false,
      shouldPauseScanner: true,
      errorCode: 'INVALID_BATCH_STATUS',
      errorMessage:
        'Chỉ có thể xác nhận EPC khi lô đang ở trạng thái Đang đối soát.',
    };
  }

  if (
    params.expectedReconciliationRevision !== undefined &&
    params.expectedReconciliationRevision !==
      getBatchReconciliationRevision(existing)
  ) {
    return {
      success: false,
      shouldPauseScanner: true,
      errorCode: 'SESSION_STATE_DRIFT',
      errorMessage:
        'Phiên quét thuộc chu kỳ đối soát cũ và không còn hiệu lực cho chu kỳ hiện tại.',
    };
  }

  const persistInvalidImmediately = params.persistInvalidImmediately ?? true;
  const canonical = normalizeCanonicalBatchEpc(params.rawCode);

  // Fast idempotency check: if this exact scanEventId was already durably processed for this session
  const existingSessionEv = existing.recordedSessionEvidence.find(
    (s) => s.sessionId === params.sessionId
  );
  if (
    existingSessionEv?.processedScanEventIds?.includes(params.scanEventId)
  ) {
    return {
      success: true,
      alreadyProcessed: true,
      coalescedRawDuplicate: false,
      shouldPauseScanner: false,
      batch: existing,
      canonicalEpcCode: canonical,
    };
  }

  // If invalid observations are NOT persisted immediately, pre-evaluate against live snapshot:
  // only valid tag confirmations touch storage immediately; invalid observations stay uncommitted
  // until `Ghi nhận` (or are cleanly discarded on `Hủy`).
  if (!persistInvalidImmediately) {
    const preEval = evaluateSingleBatchTag(snap, existing, params.rawCode, {
      scanMethod: params.scanMethod,
      explicitLogicalDuplicate: params.explicitLogicalDuplicate,
    });
    const sameSessionMember = existing.expectedEpcMemberships.find(
      (m) =>
        normalizeCanonicalBatchEpc(m.canonicalEpcCode) === canonical &&
        m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED &&
        m.confirmedSessionId === params.sessionId
    );
    if (
      sameSessionMember &&
      preEval.validationOutcome === P8TagValidationOutcome.ALREADY_CONFIRMED
    ) {
      const isDeliberateLogicalDuplicate =
        Boolean(params.explicitLogicalDuplicate) ||
        params.scanMethod === BatchScanMethod.QR;
      if (!isDeliberateLogicalDuplicate) {
        return {
          success: true,
          coalescedRawDuplicate: true,
          isValidTag: false,
          shouldPauseScanner: false,
          batch: existing,
          canonicalEpcCode: sameSessionMember.canonicalEpcCode,
          validationOutcome: P8TagValidationOutcome.INVALID_DUPLICATE_SESSION,
        };
      }
      const dupObs: SessionInvalidTagObservation = {
        observationId: `OBS-UNCOMMITTED-${params.sessionId}-${params.scanEventId}`,
        rawCode: params.rawCode,
        canonicalEpcCode: sameSessionMember.canonicalEpcCode,
        validationOutcome: P8TagValidationOutcome.INVALID_DUPLICATE_SESSION,
        reason: 'Trùng phiên',
        sourceBatchId: null,
        sourceBatchCode: null,
        capturedAt: new Date().toISOString(),
      };
      return {
        success: true,
        coalescedRawDuplicate: false,
        isValidTag: false,
        shouldPauseScanner: false,
        batch: existing,
        canonicalEpcCode: sameSessionMember.canonicalEpcCode,
        validationOutcome: P8TagValidationOutcome.INVALID_DUPLICATE_SESSION,
        uncommittedInvalidObservation: dupObs,
      };
    }

    if (!preEval.isValid) {
      const invObs: SessionInvalidTagObservation = {
        observationId: `OBS-UNCOMMITTED-${params.sessionId}-${params.scanEventId}`,
        rawCode: params.rawCode,
        canonicalEpcCode: preEval.canonicalEpcCode || params.rawCode.trim(),
        validationOutcome: preEval.validationOutcome,
        reason: preEval.reason ?? 'EPC không hợp lệ',
        sourceBatchId: preEval.sourceBatchId ?? null,
        sourceBatchCode: preEval.sourceBatchCode ?? null,
        capturedAt: new Date().toISOString(),
      };
      return {
        success: true,
        coalescedRawDuplicate: false,
        isValidTag: false,
        shouldPauseScanner: false,
        batch: existing,
        canonicalEpcCode: invObs.canonicalEpcCode,
        validationOutcome: preEval.validationOutcome,
        uncommittedInvalidObservation: invObs,
      };
    }
  }

  const nowIso = new Date().toISOString();
  let updatedBatch: EpcBatchDocument | undefined;
  let alreadyProcessed = false;
  let coalesced = false;
  let isValidTag = false;
  let confirmedTagId: string | undefined;
  let resolvedOutcome: P8TagValidationOutcome | undefined;
  let createdValidResult: RecordedBatchValidResult | undefined;
  let createdInvalidObservation: RecordedBatchInvalidObservation | undefined;
  let uncommittedInvalidObservation: SessionInvalidTagObservation | undefined;
  let failureCode: ConfirmBatchTagRealtimeResult['errorCode'];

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

      if (live.status !== EpcBatchStatus.RECONCILING) {
        failureCode = 'INVALID_BATCH_STATUS';
        throw new Error('Lô EPC không còn ở trạng thái Đang đối soát.');
      }

      if (
        params.expectedReconciliationRevision !== undefined &&
        params.expectedReconciliationRevision !==
          getBatchReconciliationRevision(live)
      ) {
        failureCode = 'SESSION_STATE_DRIFT';
        throw new Error(
          'Phiên quét thuộc chu kỳ đối soát cũ và không còn hiệu lực cho chu kỳ hiện tại.'
        );
      }

      const liveSessionEv = live.recordedSessionEvidence.find(
        (s) => s.sessionId === params.sessionId
      );
      if (liveSessionEv?.processedScanEventIds?.includes(params.scanEventId)) {
        alreadyProcessed = true;
        updatedBatch = live;
        return working;
      }

      const liveEval = evaluateSingleBatchTag(working, live, params.rawCode, {
        scanMethod: params.scanMethod,
        explicitLogicalDuplicate: params.explicitLogicalDuplicate,
      });

      // Same-session duplicate distinction when tag was already durably confirmed in this active sessionId:
      const sameSessionMember = live.expectedEpcMemberships.find(
        (m) =>
          normalizeCanonicalBatchEpc(m.canonicalEpcCode) === canonical &&
          m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED &&
          m.confirmedSessionId === params.sessionId
      );

      if (
        sameSessionMember &&
        liveEval.validationOutcome === P8TagValidationOutcome.ALREADY_CONFIRMED
      ) {
        const isDeliberateLogicalDuplicate =
          Boolean(params.explicitLogicalDuplicate) ||
          params.scanMethod === BatchScanMethod.QR;

        if (!isDeliberateLogicalDuplicate) {
          coalesced = true;
          resolvedOutcome = P8TagValidationOutcome.INVALID_DUPLICATE_SESSION;
          updatedBatch = live;
          return working;
        }

        if (!persistInvalidImmediately) {
          resolvedOutcome = P8TagValidationOutcome.INVALID_DUPLICATE_SESSION;
          uncommittedInvalidObservation = {
            observationId: `OBS-UNCOMMITTED-${params.sessionId}-${params.scanEventId}`,
            rawCode: params.rawCode,
            canonicalEpcCode: sameSessionMember.canonicalEpcCode,
            validationOutcome: P8TagValidationOutcome.INVALID_DUPLICATE_SESSION,
            reason: 'Trùng phiên',
            sourceBatchId: null,
            sourceBatchCode: null,
            capturedAt: nowIso,
          };
          updatedBatch = live;
          return working;
        }

        const obsId = `OBS-RT-${params.sessionId}-${params.scanEventId}`;
        const dupObs: RecordedBatchInvalidObservation = {
          observationId: obsId,
          rawCode: params.rawCode,
          canonicalEpcCode: sameSessionMember.canonicalEpcCode,
          sessionId: params.sessionId,
          scanMethod: params.scanMethod,
          validationOutcome: P8TagValidationOutcome.INVALID_DUPLICATE_SESSION,
          reason: 'Trùng phiên',
          recordedAt: nowIso,
          resolved: false,
          resolvedAt: null,
          sourceBatchId: null,
          sourceBatchCode: null,
        };
        createdInvalidObservation = dupObs;
        resolvedOutcome = P8TagValidationOutcome.INVALID_DUPLICATE_SESSION;
        updatedBatch = appendRealtimeSessionMutation(live, {
          nowIso,
          sessionId: params.sessionId,
          scanEventId: params.scanEventId,
          scanMethod: params.scanMethod,
          newInvalid: dupObs,
        });
        working.epcBatches[idx] = updatedBatch;
        return working;
      }

      if (
        liveEval.isValid &&
        liveEval.tagId &&
        liveEval.previousReceiptState
      ) {
        const memberIdx = live.expectedEpcMemberships.findIndex(
          (m) => m.tagId === liveEval.tagId
        );
        if (memberIdx < 0) {
          failureCode = 'SESSION_STATE_DRIFT';
          throw new Error('Không tìm thấy dòng EPC dự kiến trong lô.');
        }

        const currentMember = live.expectedEpcMemberships[memberIdx];
        const priorState = currentMember.receiptState;
        const currentRevision = getBatchReconciliationRevision(live);
        const nextMemberships = [...live.expectedEpcMemberships];
        nextMemberships[memberIdx] = {
          ...currentMember,
          receiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
          previousStateBeforeConfirmation: priorState,
          confirmedAt: nowIso,
          confirmedSessionId: params.sessionId,
          confirmedInRevision: currentRevision,
        };

        const hasPriorRecordId = live.recordedValidResults.some(
          (r) => r.recordId === `REC-RT-${params.sessionId}-${currentMember.tagId}`
        );
        const validRec: RecordedBatchValidResult = {
          recordId: hasPriorRecordId
            ? `REC-RT-${params.sessionId}-${currentMember.tagId}-${params.scanEventId}`
            : `REC-RT-${params.sessionId}-${currentMember.tagId}`,
          tagId: currentMember.tagId,
          canonicalEpcCode: currentMember.canonicalEpcCode,
          sessionId: params.sessionId,
          scanMethod: params.scanMethod,
          previousReceiptState: priorState,
          resultingReceiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
          recordedAt: nowIso,
          reconciliationRevision: currentRevision,
          revokedByOperationId: null,
          revokedAt: null,
        };

        isValidTag = true;
        confirmedTagId = currentMember.tagId;
        resolvedOutcome = liveEval.validationOutcome;
        createdValidResult = validRec;

        updatedBatch = appendRealtimeSessionMutation(
          {
            ...live,
            expectedEpcMemberships: nextMemberships,
          },
          {
            nowIso,
            sessionId: params.sessionId,
            scanEventId: params.scanEventId,
            scanMethod: params.scanMethod,
            newValid: validRec,
          }
        );
        working.epcBatches[idx] = updatedBatch;

        appendAuditEvent(working, {
          eventId: `AUD-P8-RT-${live.id}-${currentMember.tagId}-${params.scanEventId}`,
          eventType: 'EPC_BATCH_TAG_CONFIRMED_REALTIME',
          moduleId: 'P8',
          warehouseId: live.warehouseId,
          actorId: perm.resolvedActorId,
          actorName: perm.resolvedActorName,
          actorRole: perm.resolvedRole,
          entityType: 'EPC_BATCH',
          entityId: live.id,
          documentCode: live.documentCode,
          epcCode: currentMember.canonicalEpcCode,
          beforeState: { receiptState: priorState },
          afterState: { receiptState: BatchTagReceiptState.RECEIPT_CONFIRMED },
          summary: `Xác nhận nhận EPC ${currentMember.canonicalEpcCode} theo thời gian thực trong ${live.documentCode}.`,
          occurredAt: nowIso,
        });

        return working;
      }

      if (!persistInvalidImmediately) {
        resolvedOutcome = liveEval.validationOutcome;
        uncommittedInvalidObservation = {
          observationId: `OBS-UNCOMMITTED-${params.sessionId}-${params.scanEventId}`,
          rawCode: params.rawCode,
          canonicalEpcCode: liveEval.canonicalEpcCode || params.rawCode.trim(),
          validationOutcome: liveEval.validationOutcome,
          reason: liveEval.reason ?? 'EPC không hợp lệ',
          sourceBatchId: liveEval.sourceBatchId ?? null,
          sourceBatchCode: liveEval.sourceBatchCode ?? null,
          capturedAt: nowIso,
        };
        updatedBatch = live;
        return working;
      }

      // Coalesce repeated routine RFID reads of an identical unresolved invalid EPC in the same session
      const existingSameInvalid = live.recordedInvalidResults.find(
        (o) =>
          !o.resolved &&
          o.sessionId === params.sessionId &&
          normalizeCanonicalBatchEpc(o.canonicalEpcCode) ===
            (liveEval.canonicalEpcCode || canonical) &&
          o.validationOutcome === liveEval.validationOutcome
      );
      if (
        existingSameInvalid &&
        params.scanMethod === BatchScanMethod.RFID &&
        !params.explicitLogicalDuplicate
      ) {
        coalesced = true;
        resolvedOutcome = liveEval.validationOutcome;
        updatedBatch = live;
        return working;
      }

      const obsId = `OBS-RT-${params.sessionId}-${params.scanEventId}`;
      const invObs: RecordedBatchInvalidObservation = {
        observationId: obsId,
        rawCode: params.rawCode,
        canonicalEpcCode: liveEval.canonicalEpcCode || params.rawCode.trim(),
        sessionId: params.sessionId,
        scanMethod: params.scanMethod,
        validationOutcome: liveEval.validationOutcome,
        reason: liveEval.reason ?? 'EPC không hợp lệ',
        recordedAt: nowIso,
        resolved: false,
        resolvedAt: null,
        sourceBatchId: liveEval.sourceBatchId ?? null,
        sourceBatchCode: liveEval.sourceBatchCode ?? null,
      };
      createdInvalidObservation = invObs;
      resolvedOutcome = liveEval.validationOutcome;

      updatedBatch = appendRealtimeSessionMutation(live, {
        nowIso,
        sessionId: params.sessionId,
        scanEventId: params.scanEventId,
        scanMethod: params.scanMethod,
        newInvalid: invObs,
      });
      working.epcBatches[idx] = updatedBatch;
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !updatedBatch) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';

    if (isPersistenceFailure) {
      return {
        success: false,
        shouldPauseScanner: true,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage:
          'Không thể lưu xác nhận EPC vào bộ nhớ thiết bị. Đã tạm dừng quét để bảo toàn dữ liệu.',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      shouldPauseScanner: true,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ??
        'Không thể ghi nhận EPC trong phiên đối soát.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  return {
    success: true,
    alreadyProcessed,
    coalescedRawDuplicate: coalesced,
    isValidTag,
    shouldPauseScanner: false,
    batch: updatedBatch,
    confirmedTagId,
    canonicalEpcCode:
      createdValidResult?.canonicalEpcCode ??
      createdInvalidObservation?.canonicalEpcCode ??
      uncommittedInvalidObservation?.canonicalEpcCode ??
      canonical,
    validationOutcome: resolvedOutcome,
    recordedValidResult: createdValidResult,
    recordedInvalidObservation: createdInvalidObservation,
    uncommittedInvalidObservation,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

function appendRealtimeSessionMutation(
  live: EpcBatchDocument,
  mutation: {
    nowIso: string;
    sessionId: string;
    scanEventId: string;
    scanMethod: BatchScanMethod;
    newValid?: RecordedBatchValidResult;
    newInvalid?: RecordedBatchInvalidObservation;
  }
): EpcBatchDocument {
  const existingActiveValidTagIds = new Set(
    live.recordedValidResults
      .filter((r) => !r.revokedByOperationId)
      .map((r) => r.tagId)
  );
  const nextValidResults =
    mutation.newValid && !existingActiveValidTagIds.has(mutation.newValid.tagId)
      ? [...live.recordedValidResults, mutation.newValid]
      : [...live.recordedValidResults];

  const nextInvalidResults = mutation.newInvalid
    ? [...live.recordedInvalidResults, mutation.newInvalid]
    : [...live.recordedInvalidResults];

  const nextEvidence = [...live.recordedSessionEvidence];
  const sessionIdx = nextEvidence.findIndex(
    (s) => s.sessionId === mutation.sessionId
  );

  if (sessionIdx >= 0) {
    const prev = nextEvidence[sessionIdx];
    const nextProcessed = prev.processedScanEventIds
      ? prev.processedScanEventIds.includes(mutation.scanEventId)
        ? prev.processedScanEventIds
        : [...prev.processedScanEventIds, mutation.scanEventId]
      : [mutation.scanEventId];
    const nextAcceptedTagIds =
      mutation.newValid && !prev.acceptedTagIds.includes(mutation.newValid.tagId)
        ? [...prev.acceptedTagIds, mutation.newValid.tagId]
        : prev.acceptedTagIds;
    nextEvidence[sessionIdx] = {
      ...prev,
      recordedAt: mutation.nowIso,
      validCount: nextAcceptedTagIds.length,
      invalidCount: prev.invalidCount + (mutation.newInvalid ? 1 : 0),
      acceptedTagIds: nextAcceptedTagIds,
      invalidObservationIds: mutation.newInvalid
        ? [...prev.invalidObservationIds, mutation.newInvalid.observationId]
        : prev.invalidObservationIds,
      processedScanEventIds: nextProcessed,
    };
  } else {
    const freshEvidence: RecordedBatchSessionEvidence = {
      sessionId: mutation.sessionId,
      recordingRequestId: `RT-REQ-${mutation.sessionId}-${mutation.scanEventId}`,
      scanMethod: mutation.scanMethod,
      recordedAt: mutation.nowIso,
      validCount: mutation.newValid ? 1 : 0,
      invalidCount: mutation.newInvalid ? 1 : 0,
      acceptedTagIds: mutation.newValid ? [mutation.newValid.tagId] : [],
      invalidObservationIds: mutation.newInvalid
        ? [mutation.newInvalid.observationId]
        : [],
      reconciliationRevision: getBatchReconciliationRevision(live),
      processedScanEventIds: [mutation.scanEventId],
    };
    nextEvidence.push(freshEvidence);
  }

  return {
    ...live,
    updatedAt: mutation.nowIso,
    recordedValidResults: nextValidResults,
    recordedInvalidResults: nextInvalidResults,
    recordedSessionEvidence: nextEvidence,
  };
}

export interface FinalizeRealtimeBatchScanSessionParams {
  batchId: string;
  activeWarehouseId: string;
  sessionId: string;
  recordingRequestId: string;
  scanMethod: BatchScanMethod;
  uncommittedInvalidObservations: SessionInvalidTagObservation[];
  expectedReconciliationRevision?: number;
  actor?: PermissionCheckInputActor;
}

/**
 * Finalizes a real-time P8 scanner session on `Ghi nhận` (R21-F02):
 * - Valid tags were ALREADY durably confirmed event-by-event via `confirmBatchTagRealtime`;
 *   this function NEVER re-confirms or duplicates `recordedValidResults`, `recordedSessionEvidence`,
 *   or tag confirmation `auditEvents`.
 * - Durably commits any uncommitted invalid observations captured during the session.
 * - Strictly idempotent via `recordingRequestId`.
 */
export function finalizeRealtimeBatchScanSession(
  repo: MockDomainRepository,
  params: FinalizeRealtimeBatchScanSessionParams
): RecordBatchScanSessionResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECONCILE_EPC_BATCH,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ?? 'Tài khoản không có quyền đối soát lô EPC.',
    };
  }

  const snap = repo.getSnapshot();
  const existing = snap.epcBatches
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

  const alreadyFinalized = existing.recordedSessionEvidence.find(
    (s) =>
      s.recordingRequestId === params.recordingRequestId ||
      s.finalizedRecordingRequestId === params.recordingRequestId
  );
  if (alreadyFinalized) {
    return {
      success: true,
      alreadyRecorded: true,
      batch: existing,
      recordedValidCount: alreadyFinalized.validCount,
      recordedInvalidCount: alreadyFinalized.invalidCount,
    };
  }

  if (existing.status !== EpcBatchStatus.RECONCILING) {
    return {
      success: false,
      errorCode: 'INVALID_BATCH_STATUS',
      errorMessage:
        'Chỉ có thể ghi nhận kết quả quét khi lô đang ở trạng thái Đang đối soát.',
    };
  }

  if (
    params.expectedReconciliationRevision !== undefined &&
    params.expectedReconciliationRevision !==
      getBatchReconciliationRevision(existing)
  ) {
    return {
      success: false,
      errorCode: 'SESSION_STATE_DRIFT',
      errorMessage:
        'Phiên quét thuộc chu kỳ đối soát cũ và không còn hiệu lực cho chu kỳ hiện tại.',
    };
  }

  const existingSessionEv = existing.recordedSessionEvidence.find(
    (s) => s.sessionId === params.sessionId
  );
  const alreadyConfirmedInSession = existingSessionEv?.acceptedTagIds.length ?? 0;

  if (
    alreadyConfirmedInSession === 0 &&
    params.uncommittedInvalidObservations.length === 0
  ) {
    return {
      success: false,
      errorCode: 'EMPTY_SESSION',
      errorMessage: 'Không có EPC nào trong phiên quét để ghi nhận.',
    };
  }

  const nowIso = new Date().toISOString();
  let updatedBatch: EpcBatchDocument | undefined;
  let failureCode: RecordBatchScanSessionResult['errorCode'];
  let recordedValidCount = 0;
  let recordedInvalidCount = 0;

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

      const liveFinalized = live.recordedSessionEvidence.find(
        (s) =>
          s.recordingRequestId === params.recordingRequestId ||
          s.finalizedRecordingRequestId === params.recordingRequestId
      );
      if (liveFinalized) {
        updatedBatch = live;
        recordedValidCount = liveFinalized.validCount;
        recordedInvalidCount = liveFinalized.invalidCount;
        return working;
      }

      if (live.status !== EpcBatchStatus.RECONCILING) {
        failureCode = 'INVALID_BATCH_STATUS';
        throw new Error('Lô EPC không còn ở trạng thái Đang đối soát.');
      }

      if (
        params.expectedReconciliationRevision !== undefined &&
        params.expectedReconciliationRevision !==
          getBatchReconciliationRevision(live)
      ) {
        failureCode = 'SESSION_STATE_DRIFT';
        throw new Error(
          'Phiên quét thuộc chu kỳ đối soát cũ và không còn hiệu lực cho chu kỳ hiện tại.'
        );
      }

      const existingObsIds = new Set(
        live.recordedInvalidResults.map((o) => o.observationId)
      );
      const newInvalidResults: RecordedBatchInvalidObservation[] = [];
      const newInvalidObsIds: string[] = [];

      params.uncommittedInvalidObservations.forEach((obs, i) => {
        const obsId = existingObsIds.has(obs.observationId)
          ? `${obs.observationId}-FIN-${i}`
          : obs.observationId;
        existingObsIds.add(obsId);
        newInvalidObsIds.push(obsId);
        newInvalidResults.push({
          observationId: obsId,
          rawCode: obs.rawCode,
          canonicalEpcCode: obs.canonicalEpcCode,
          sessionId: params.sessionId,
          scanMethod: params.scanMethod,
          validationOutcome: obs.validationOutcome,
          reason: obs.reason,
          recordedAt: nowIso,
          resolved: false,
          resolvedAt: null,
          sourceBatchId: obs.sourceBatchId ?? null,
          sourceBatchCode: obs.sourceBatchCode ?? null,
        });
      });

      const nextEvidence = [...live.recordedSessionEvidence];
      const sessionIdx = nextEvidence.findIndex(
        (s) => s.sessionId === params.sessionId
      );

      if (sessionIdx >= 0) {
        const prev = nextEvidence[sessionIdx];
        const mergedInvalidIds = [
          ...prev.invalidObservationIds,
          ...newInvalidObsIds,
        ];
        nextEvidence[sessionIdx] = {
          ...prev,
          recordedAt: nowIso,
          invalidCount: mergedInvalidIds.length,
          invalidObservationIds: mergedInvalidIds,
          finalizedRecordingRequestId: params.recordingRequestId,
        };
        recordedValidCount = prev.acceptedTagIds.length;
        recordedInvalidCount = mergedInvalidIds.length;
      } else {
        const freshEvidence: RecordedBatchSessionEvidence = {
          sessionId: params.sessionId,
          recordingRequestId: params.recordingRequestId,
          finalizedRecordingRequestId: params.recordingRequestId,
          scanMethod: params.scanMethod,
          recordedAt: nowIso,
          validCount: 0,
          invalidCount: newInvalidObsIds.length,
          acceptedTagIds: [],
          invalidObservationIds: newInvalidObsIds,
          reconciliationRevision: getBatchReconciliationRevision(live),
          processedScanEventIds: [],
        };
        nextEvidence.push(freshEvidence);
        recordedValidCount = 0;
        recordedInvalidCount = newInvalidObsIds.length;
      }

      const nextDoc: EpcBatchDocument = {
        ...live,
        updatedAt: nowIso,
        recordedInvalidResults: [
          ...live.recordedInvalidResults,
          ...newInvalidResults,
        ],
        recordedSessionEvidence: nextEvidence,
      };
      updatedBatch = nextDoc;
      working.epcBatches[idx] = nextDoc;

      appendAuditEvent(working, {
        eventId: `AUD-P8-FIN-${live.id}-${params.recordingRequestId}`,
        eventType: 'EPC_BATCH_SESSION_RECORDED',
        moduleId: 'P8',
        warehouseId: live.warehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'EPC_BATCH',
        entityId: live.id,
        documentCode: live.documentCode,
        afterState: {
          sessionId: params.sessionId,
          scanMethod: params.scanMethod,
          recordedValidCount,
          recordedInvalidCount,
        },
        summary: `Hoàn tất ghi nhận phiên quét ${params.scanMethod} cho ${live.documentCode} (${recordedValidCount} hợp lệ đã xác nhận thực, ${recordedInvalidCount} lỗi).`,
        occurredAt: nowIso,
      });

      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !updatedBatch) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';

    if (isPersistenceFailure) {
      return {
        success: false,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage:
          'Không thể lưu kết quả ghi nhận vào bộ nhớ thiết bị. Các EPC hợp lệ đã xác nhận vẫn được bảo toàn.',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ??
        'Không thể hoàn tất ghi nhận phiên quét.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  return {
    success: true,
    batch: updatedBatch,
    recordedValidCount,
    recordedInvalidCount,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

export interface RecordBatchScanSessionParams {
  batchId: string;
  activeWarehouseId: string;
  sessionId: string;
  recordingRequestId: string;
  scanMethod: BatchScanMethod;
  validCandidates: SessionValidTagCandidate[];
  invalidObservations: SessionInvalidTagObservation[];
  /**
   * Signature captured when Record Confirmation Dialog (1251:882) opened.
   * If relevant batch or tag states changed before commit, commit aborts with SESSION_STATE_DRIFT.
   */
  reviewedSessionSignature?: string;
  /**
   * Optional explicit cycle revision from scanner session (Section XXXI Scenario C).
   * Prevents events from an earlier cycle from recording into a newer reopened cycle.
   */
  expectedReconciliationRevision?: number;
  actor?: PermissionCheckInputActor;
}

export interface RecordBatchScanSessionResult {
  success: boolean;
  alreadyRecorded?: boolean;
  batch?: EpcBatchDocument;
  recordedValidCount?: number;
  recordedInvalidCount?: number;
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'BATCH_NOT_FOUND'
    | 'INVALID_WAREHOUSE'
    | 'INVALID_BATCH_STATUS'
    | 'EMPTY_SESSION'
    | 'CONFIRMATION_EVIDENCE_REQUIRED'
    | 'SESSION_STATE_DRIFT'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Atomically records BOTH accepted valid EPC confirmations and invalid observations
 * for a reconciliation scan session (Sections XXVI & XXVIII).
 */
export function recordBatchScanSession(
  repo: MockDomainRepository,
  params: RecordBatchScanSessionParams
): RecordBatchScanSessionResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECONCILE_EPC_BATCH,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ?? 'Tài khoản không có quyền đối soát lô EPC.',
    };
  }

  if (
    params.validCandidates.length === 0 &&
    params.invalidObservations.length === 0
  ) {
    return {
      success: false,
      errorCode: 'EMPTY_SESSION',
      errorMessage: 'Không có EPC nào trong phiên quét để ghi nhận.',
    };
  }

  const snap = repo.getSnapshot();
  const existing = snap.epcBatches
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

  // Idempotency guard via recordingRequestId
  const alreadyRecordedSession = existing.recordedSessionEvidence.find(
    (s) => s.recordingRequestId === params.recordingRequestId
  );
  if (alreadyRecordedSession) {
    return {
      success: true,
      alreadyRecorded: true,
      batch: existing,
      recordedValidCount: alreadyRecordedSession.validCount,
      recordedInvalidCount: alreadyRecordedSession.invalidCount,
    };
  }

  if (existing.status !== EpcBatchStatus.RECONCILING) {
    return {
      success: false,
      errorCode: 'INVALID_BATCH_STATUS',
      errorMessage:
        'Chỉ có thể ghi nhận kết quả quét khi lô đang ở trạng thái Đang đối soát.',
    };
  }

  if (
    params.expectedReconciliationRevision !== undefined &&
    params.expectedReconciliationRevision !==
      getBatchReconciliationRevision(existing)
  ) {
    return {
      success: false,
      errorCode: 'SESSION_STATE_DRIFT',
      errorMessage:
        'Phiên quét thuộc chu kỳ đối soát cũ và không còn hiệu lực cho chu kỳ hiện tại.',
    };
  }

  const reviewedSig = params.reviewedSessionSignature?.trim();
  if (!reviewedSig) {
    return {
      success: false,
      errorCode: 'CONFIRMATION_EVIDENCE_REQUIRED',
      errorMessage:
        'Thiếu bằng chứng xác nhận kết quả phiên quét trước khi ghi nhận.',
    };
  }

  const preLiveSig = buildBatchSessionReviewSignature(
    snap,
    existing,
    params.sessionId,
    params.scanMethod,
    params.validCandidates,
    params.invalidObservations
  );
  if (preLiveSig !== reviewedSig) {
    return {
      success: false,
      errorCode: 'SESSION_STATE_DRIFT',
      errorMessage:
        'Trạng thái EPC hoặc lô vừa thay đổi sau khi mở hộp thoại xác nhận. Vui lòng rà soát lại trước khi ghi nhận.',
    };
  }

  const nowIso = new Date().toISOString();
  let updatedBatch: EpcBatchDocument | undefined;
  let failureCode: RecordBatchScanSessionResult['errorCode'];
  let recordedValidCount = 0;
  let recordedInvalidCount = 0;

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

      const existingSession = live.recordedSessionEvidence.find(
        (s) => s.recordingRequestId === params.recordingRequestId
      );
      if (existingSession) {
        updatedBatch = live;
        recordedValidCount = existingSession.validCount;
        recordedInvalidCount = existingSession.invalidCount;
        return working;
      }

      if (live.status !== EpcBatchStatus.RECONCILING) {
        failureCode = 'INVALID_BATCH_STATUS';
        throw new Error('Lô EPC không còn ở trạng thái Đang đối soát.');
      }

      if (
        params.expectedReconciliationRevision !== undefined &&
        params.expectedReconciliationRevision !==
          getBatchReconciliationRevision(live)
      ) {
        failureCode = 'SESSION_STATE_DRIFT';
        throw new Error(
          'Phiên quét thuộc chu kỳ đối soát cũ và không còn hiệu lực cho chu kỳ hiện tại.'
        );
      }

      // Mandatory reviewed session signature verification before mutating anything (P8-F01)
      const txReviewedSig = params.reviewedSessionSignature?.trim();
      if (!txReviewedSig) {
        failureCode = 'CONFIRMATION_EVIDENCE_REQUIRED';
        throw new Error(
          'Thiếu bằng chứng xác nhận kết quả phiên quét trước khi ghi nhận.'
        );
      }

      const liveSig = buildBatchSessionReviewSignature(
        working,
        live,
        params.sessionId,
        params.scanMethod,
        params.validCandidates,
        params.invalidObservations
      );
      if (liveSig !== txReviewedSig) {
        failureCode = 'SESSION_STATE_DRIFT';
        throw new Error(
          'Trạng thái EPC hoặc lô vừa thay đổi sau khi mở hộp thoại xác nhận. Vui lòng rà soát lại trước khi ghi nhận.'
        );
      }

      // Revalidate every accepted candidate against authoritative live dataset & batch membership
      const seenCandidateTagIds = new Set<string>();
      const seenCandidateCanonicals = new Set<string>();
      const nextMemberships = [...live.expectedEpcMemberships];
      const existingValidTagIds = new Set(
        live.recordedValidResults
          .filter((r) => !r.revokedByOperationId)
          .map((r) => r.tagId)
      );
      const currentRevision = getBatchReconciliationRevision(live);
      const newValidResults: RecordedBatchValidResult[] = [];
      const acceptedTagIds: string[] = [];

      for (const candidate of params.validCandidates) {
        const canonical = normalizeCanonicalBatchEpc(candidate.canonicalEpcCode);
        if (seenCandidateTagIds.has(candidate.tagId)) {
          continue;
        }
        if (seenCandidateCanonicals.has(canonical)) {
          failureCode = 'SESSION_STATE_DRIFT';
          throw new Error(
            `EPC ${candidate.canonicalEpcCode} bị trùng lặp định danh trong phiên quét.`
          );
        }
        seenCandidateTagIds.add(candidate.tagId);
        seenCandidateCanonicals.add(canonical);

        const memberIdx = nextMemberships.findIndex(
          (m) => m.tagId === candidate.tagId
        );
        if (memberIdx < 0) {
          failureCode = 'SESSION_STATE_DRIFT';
          throw new Error(
            `EPC ${candidate.canonicalEpcCode} không còn thuộc danh sách dự kiến của lô.`
          );
        }

        const liveEval = evaluateSingleBatchTag(
          working,
          live,
          candidate.canonicalEpcCode,
          { scanMethod: params.scanMethod }
        );
        if (
          !liveEval.isValid ||
          liveEval.tagId !== candidate.tagId ||
          normalizeCanonicalBatchEpc(liveEval.canonicalEpcCode) !== canonical ||
          liveEval.previousReceiptState !== candidate.previousReceiptState
        ) {
          failureCode = 'SESSION_STATE_DRIFT';
          throw new Error(
            liveEval.reason ??
              `Trạng thái hiện tại của EPC ${candidate.canonicalEpcCode} đã thay đổi. Vui lòng rà soát lại.`
          );
        }

        const currentMember = nextMemberships[memberIdx];
        const priorState = currentMember.receiptState;

        nextMemberships[memberIdx] = {
          ...currentMember,
          receiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
          previousStateBeforeConfirmation: priorState,
          confirmedAt: nowIso,
          confirmedSessionId: params.sessionId,
          confirmedInRevision: currentRevision,
        };

        acceptedTagIds.push(currentMember.tagId);

        if (!existingValidTagIds.has(currentMember.tagId)) {
          existingValidTagIds.add(currentMember.tagId);
          const hasPriorRecId = live.recordedValidResults.some(
            (r) => r.recordId === `REC-${params.sessionId}-${currentMember.tagId}`
          );
          newValidResults.push({
            recordId: hasPriorRecId
              ? `REC-${params.sessionId}-${currentMember.tagId}-${Date.now()}`
              : `REC-${params.sessionId}-${currentMember.tagId}`,
            tagId: currentMember.tagId,
            canonicalEpcCode: currentMember.canonicalEpcCode,
            sessionId: params.sessionId,
            scanMethod: params.scanMethod,
            previousReceiptState: priorState,
            resultingReceiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
            recordedAt: nowIso,
            reconciliationRevision: currentRevision,
            revokedByOperationId: null,
            revokedAt: null,
          });
        }
      }

      // Persist all invalid observations with distinct observation IDs (never altering master tag states)
      const existingObsIds = new Set(
        live.recordedInvalidResults.map((o) => o.observationId)
      );
      const newInvalidResults: RecordedBatchInvalidObservation[] = [];
      const invalidObservationIds: string[] = [];

      params.invalidObservations.forEach((obs, i) => {
        const obsId = existingObsIds.has(obs.observationId)
          ? `${obs.observationId}-${Date.now()}-${i}`
          : obs.observationId;
        existingObsIds.add(obsId);
        invalidObservationIds.push(obsId);
        newInvalidResults.push({
          observationId: obsId,
          rawCode: obs.rawCode,
          canonicalEpcCode: obs.canonicalEpcCode,
          sessionId: params.sessionId,
          scanMethod: params.scanMethod,
          validationOutcome: obs.validationOutcome,
          reason: obs.reason,
          recordedAt: nowIso,
          resolved: false,
          resolvedAt: null,
          sourceBatchId: obs.sourceBatchId ?? null,
          sourceBatchCode: obs.sourceBatchCode ?? null,
        });
      });

      const sessionEvidence: RecordedBatchSessionEvidence = {
        sessionId: params.sessionId,
        recordingRequestId: params.recordingRequestId,
        scanMethod: params.scanMethod,
        recordedAt: nowIso,
        validCount: newValidResults.length,
        invalidCount: newInvalidResults.length,
        acceptedTagIds,
        invalidObservationIds,
        reconciliationRevision: getBatchReconciliationRevision(live),
      };

      const nextDoc: EpcBatchDocument = {
        ...live,
        updatedAt: nowIso,
        expectedEpcMemberships: nextMemberships,
        recordedValidResults: [...live.recordedValidResults, ...newValidResults],
        recordedInvalidResults: [
          ...live.recordedInvalidResults,
          ...newInvalidResults,
        ],
        recordedSessionEvidence: [
          ...live.recordedSessionEvidence,
          sessionEvidence,
        ],
      };

      recordedValidCount = newValidResults.length;
      recordedInvalidCount = newInvalidResults.length;
      updatedBatch = nextDoc;
      working.epcBatches[idx] = nextDoc;

      appendAuditEvent(working, {
        eventId: `AUD-P8-REC-${live.id}-${params.sessionId}-${Date.now()}`,
        eventType: 'EPC_BATCH_SESSION_RECORDED',
        moduleId: 'P8',
        warehouseId: live.warehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'EPC_BATCH',
        entityId: live.id,
        documentCode: live.documentCode,
        afterState: {
          sessionId: params.sessionId,
          scanMethod: params.scanMethod,
          recordedValidCount,
          recordedInvalidCount,
        },
        summary: `Ghi nhận phiên quét ${params.scanMethod} cho ${live.documentCode} (${recordedValidCount} hợp lệ, ${recordedInvalidCount} lỗi).`,
        occurredAt: nowIso,
      });

      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !updatedBatch) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';

    if (isPersistenceFailure) {
      return {
        success: false,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage:
          'Không thể lưu kết quả ghi nhận vào bộ nhớ thiết bị. Dữ liệu phiên quét vẫn được giữ nguyên để thử lại.',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ??
        'Không thể ghi nhận phiên quét. Dữ liệu đã được giữ nguyên.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  return {
    success: true,
    batch: updatedBatch,
    recordedValidCount,
    recordedInvalidCount,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

export interface ResolveBatchInvalidObservationParams {
  batchId: string;
  activeWarehouseId: string;
  observationId: string;
  actor?: PermissionCheckInputActor;
}

export interface ResolveBatchInvalidObservationResult {
  success: boolean;
  batch?: EpcBatchDocument;
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'BATCH_NOT_FOUND'
    | 'INVALID_WAREHOUSE'
    | 'INVALID_BATCH_STATUS'
    | 'OBSERVATION_NOT_FOUND'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Resolves (deletes from unresolved list) ONLY the specified invalid observation record (Section XXVII).
 * Strictly preserves EPC Master, expected membership, and accepted valid confirmations.
 */
export function resolveBatchInvalidObservation(
  repo: MockDomainRepository,
  params: ResolveBatchInvalidObservationParams
): ResolveBatchInvalidObservationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECONCILE_EPC_BATCH,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ?? 'Tài khoản không có quyền đối soát lô EPC.',
    };
  }

  const nowIso = new Date().toISOString();
  let updatedBatch: EpcBatchDocument | undefined;
  let failureCode: ResolveBatchInvalidObservationResult['errorCode'];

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

      if (live.status !== EpcBatchStatus.RECONCILING) {
        failureCode = 'INVALID_BATCH_STATUS';
        throw new Error('Lô EPC đã hoàn thành, không thể chỉnh sửa kết quả lỗi.');
      }

      const obsIdx = live.recordedInvalidResults.findIndex(
        (o) => o.observationId === params.observationId && !o.resolved
      );
      if (obsIdx < 0) {
        failureCode = 'OBSERVATION_NOT_FOUND';
        throw new Error('Không tìm thấy bản ghi EPC lỗi cần xóa.');
      }

      const nextInvalidResults = [...live.recordedInvalidResults];
      nextInvalidResults[obsIdx] = {
        ...nextInvalidResults[obsIdx],
        resolved: true,
        resolvedAt: nowIso,
      };

      const nextDoc: EpcBatchDocument = {
        ...live,
        updatedAt: nowIso,
        recordedInvalidResults: nextInvalidResults,
      };
      updatedBatch = nextDoc;
      working.epcBatches[idx] = nextDoc;
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !updatedBatch) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';

    if (isPersistenceFailure) {
      return {
        success: false,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage:
          'Không thể lưu thao tác xóa EPC lỗi. Bản ghi lỗi vẫn được giữ nguyên.',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ?? 'Không thể xóa bản ghi EPC không hợp lệ.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  return {
    success: true,
    batch: updatedBatch,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

export interface ResolveBatchInvalidObservationsParams {
  batchId: string;
  activeWarehouseId: string;
  observationIds: string[];
  actor?: PermissionCheckInputActor;
}

export interface BulkResolveBatchInvalidObservationsResult
  extends ResolveBatchInvalidObservationResult {
  resolvedCount: number;
}

/**
 * Atomically resolves (deletes from unresolved list) multiple invalid observation records
 * in ONE durable transaction (Phase 07 R2.2 — HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0).
 * - Strictly rejects COMPLETED batches, wrong warehouse, or unauthorized actors.
 * - Never mutates EPC Master, expected membership, or RECEIPT_CONFIRMED tags.
 * - Rolls back atomically if durable persistence fails (AC-21).
 */
export function resolveBatchInvalidObservations(
  repo: MockDomainRepository,
  params: ResolveBatchInvalidObservationsParams
): BulkResolveBatchInvalidObservationsResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECONCILE_EPC_BATCH,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      resolvedCount: 0,
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ?? 'Tài khoản không có quyền đối soát lô EPC.',
    };
  }

  const targetIds = new Set(
    params.observationIds.map((id) => id.trim()).filter(Boolean)
  );
  if (targetIds.size === 0) {
    return {
      success: false,
      resolvedCount: 0,
      errorCode: 'OBSERVATION_NOT_FOUND',
      errorMessage: 'Chưa chọn EPC lỗi nào để xóa.',
    };
  }

  const nowIso = new Date().toISOString();
  let updatedBatch: EpcBatchDocument | undefined;
  let resolvedCount = 0;
  let failureCode: ResolveBatchInvalidObservationResult['errorCode'];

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

      if (live.status !== EpcBatchStatus.RECONCILING) {
        failureCode = 'INVALID_BATCH_STATUS';
        throw new Error(
          'Lô EPC đã hoàn thành, không thể chỉnh sửa kết quả lỗi.'
        );
      }

      let changed = 0;
      const nextInvalidResults = live.recordedInvalidResults.map((obs) => {
        if (!obs.resolved && targetIds.has(obs.observationId)) {
          changed += 1;
          return {
            ...obs,
            resolved: true,
            resolvedAt: nowIso,
          };
        }
        return obs;
      });

      if (changed === 0) {
        failureCode = 'OBSERVATION_NOT_FOUND';
        throw new Error('Không tìm thấy bản ghi EPC lỗi cần xóa.');
      }

      resolvedCount = changed;
      const nextDoc: EpcBatchDocument = {
        ...live,
        updatedAt: nowIso,
        recordedInvalidResults: nextInvalidResults,
      };
      updatedBatch = nextDoc;
      working.epcBatches[idx] = nextDoc;
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !updatedBatch) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';

    if (isPersistenceFailure) {
      return {
        success: false,
        resolvedCount: 0,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage:
          'Không thể lưu thao tác xóa hàng loạt EPC lỗi. Tất cả bản ghi lỗi vẫn được giữ nguyên.',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      resolvedCount: 0,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ??
        'Không thể xóa các bản ghi EPC không hợp lệ.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  return {
    success: true,
    resolvedCount,
    batch: updatedBatch,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}

// ============================================================================
// Phase 07 R2.5 — P8/P9 Real-Time Receipt Correction (Bounded Prototype Policy)
// Policy Authority: BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0
// ============================================================================

const RESTORABLE_PRIOR_RECEIPT_STATES = new Set<BatchTagReceiptState>([
  BatchTagReceiptState.CREATED,
  BatchTagReceiptState.CANCELLED_BY_BATCH,
  BatchTagReceiptState.LOST,
]);

export type BatchTagRevocationLockCode =
  | 'BATCH_NOT_RECONCILING'
  | 'TAG_NOT_FOUND'
  | 'NOT_CONFIRMED'
  | 'HISTORICAL_CYCLE_CONFIRMED'
  | 'DOWNSTREAM_PRODUCT_EPC'
  | 'DOWNSTREAM_P10_MAPPED'
  | 'UNKNOWN_PRIOR_STATE';

export interface BatchTagRevocationEligibility {
  tagId: string;
  canonicalEpcCode: string;
  eligible: boolean;
  restoredReceiptState?: BatchTagReceiptState;
  lockCode?: BatchTagRevocationLockCode;
  lockReason?: string;
}

/**
 * Evaluates whether a RECEIPT_CONFIRMED batch tag is eligible for current-cycle
 * receipt revocation under BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0.
 * Strictly read-only.
 */
export function evaluateBatchTagRevocationEligibility(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument,
  tagId: string
): BatchTagRevocationEligibility {
  const member = batch.expectedEpcMemberships.find((m) => m.tagId === tagId);
  if (!member) {
    return {
      tagId,
      canonicalEpcCode: '',
      eligible: false,
      lockCode: 'TAG_NOT_FOUND',
      lockReason: 'Không tìm thấy EPC trong danh sách dự kiến của lô.',
    };
  }

  if (batch.status !== EpcBatchStatus.RECONCILING) {
    return {
      tagId: member.tagId,
      canonicalEpcCode: member.canonicalEpcCode,
      eligible: false,
      lockCode: 'BATCH_NOT_RECONCILING',
      lockReason:
        batch.status === EpcBatchStatus.COMPLETED
          ? 'Lô EPC đã hoàn thành — không thể hủy xác nhận EPC.'
          : 'Lô EPC không ở trạng thái Đang đối soát.',
    };
  }

  if (member.receiptState !== BatchTagReceiptState.RECEIPT_CONFIRMED) {
    return {
      tagId: member.tagId,
      canonicalEpcCode: member.canonicalEpcCode,
      eligible: false,
      lockCode: 'NOT_CONFIRMED',
      lockReason: 'EPC chưa ở trạng thái Đã xác nhận nhận.',
    };
  }

  // Block prior-cycle (historical) confirmations across P9 reopen cycles
  const currentRevision = getBatchReconciliationRevision(batch);
  const confirmedInPriorCompletion = batch.completionHistory.some((c) =>
    c.confirmedTagIds.includes(member.tagId)
  );
  const confirmedInEarlierRevision =
    typeof member.confirmedInRevision === 'number' &&
    member.confirmedInRevision < currentRevision;

  if (confirmedInPriorCompletion || confirmedInEarlierRevision) {
    return {
      tagId: member.tagId,
      canonicalEpcCode: member.canonicalEpcCode,
      eligible: false,
      lockCode: 'HISTORICAL_CYCLE_CONFIRMED',
      lockReason:
        'EPC đã được xác nhận ở chu kỳ đối soát trước (Lịch sử) — bị khóa, không thể hủy xác nhận.',
    };
  }

  // Block EPCs already mapped / consumed downstream in Product EPC Master
  const canonical = normalizeCanonicalBatchEpc(member.canonicalEpcCode);
  const mappedProductEpc = dataset.epcs.find(
    (e) =>
      e.sourceBatchTagId === member.tagId ||
      normalizeCanonicalBatchEpc(e.epcCode) === canonical
  );
  if (mappedProductEpc) {
    return {
      tagId: member.tagId,
      canonicalEpcCode: member.canonicalEpcCode,
      eligible: false,
      lockCode: 'DOWNSTREAM_PRODUCT_EPC',
      lockReason:
        'EPC đã được gán sản phẩm / nhập kho — bị khóa, không thể hủy xác nhận.',
    };
  }

  // Block EPCs currently assigned in active (DRAFT or COMPLETED) P10 supplier receiving documents
  const activeReceivingDocs = (dataset.receivingDocuments ?? [])
    .filter(isSupplierReceivingDocument)
    .filter((doc) => doc.status !== SupplierReceivingStatus.CANCELLED);

  for (const pn of activeReceivingDocs) {
    const inPending = pn.receiptLines.some((line) =>
      line.pendingAcceptedEpcs.some(
        (acc) =>
          acc.sourceBatchTagId === member.tagId ||
          normalizeCanonicalBatchEpc(acc.canonicalEpcCode) === canonical
      )
    );
    const inCommitted =
      pn.completionEvidence?.committedMappedEpcs.some(
        (m) =>
          m.sourceBatchTagId === member.tagId ||
          normalizeCanonicalBatchEpc(m.canonicalEpcCode) === canonical
      ) ?? false;

    if (inPending || inCommitted) {
      return {
        tagId: member.tagId,
        canonicalEpcCode: member.canonicalEpcCode,
        eligible: false,
        lockCode: 'DOWNSTREAM_P10_MAPPED',
        lockReason: `EPC đang được sử dụng trên phiếu nhập ${pn.documentCode} (P10) — bị khóa, không thể hủy xác nhận.`,
      };
    }
  }

  // Determine exact prior receipt state (must be CREATED, CANCELLED_BY_BATCH, or LOST)
  let priorState: BatchTagReceiptState | null =
    member.previousStateBeforeConfirmation;
  if (!priorState || !RESTORABLE_PRIOR_RECEIPT_STATES.has(priorState)) {
    const activeValidRec = [...batch.recordedValidResults]
      .reverse()
      .find((r) => r.tagId === member.tagId && !r.revokedByOperationId);
    if (
      activeValidRec &&
      RESTORABLE_PRIOR_RECEIPT_STATES.has(activeValidRec.previousReceiptState)
    ) {
      priorState = activeValidRec.previousReceiptState;
    }
  }

  if (!priorState || !RESTORABLE_PRIOR_RECEIPT_STATES.has(priorState)) {
    return {
      tagId: member.tagId,
      canonicalEpcCode: member.canonicalEpcCode,
      eligible: false,
      lockCode: 'UNKNOWN_PRIOR_STATE',
      lockReason:
        'Không xác định được trạng thái trước khi xác nhận để hoàn tác an toàn.',
    };
  }

  return {
    tagId: member.tagId,
    canonicalEpcCode: member.canonicalEpcCode,
    eligible: true,
    restoredReceiptState: priorState,
  };
}

export interface RevokeBatchConfirmedTagsParams {
  batchId: string;
  activeWarehouseId: string;
  tagIds: string[];
  operationId?: string;
  expectedReconciliationRevision?: number;
  expectedSelectionSignature?: string;
  actor?: PermissionCheckInputActor;
}

export interface RevokeBatchConfirmedTagsResult {
  success: boolean;
  alreadyApplied?: boolean;
  revokedCount: number;
  revokedTagIds: string[];
  revocationRecord?: BatchReceiptRevocationRecord;
  batch?: EpcBatchDocument;
  blockedItems?: BatchTagRevocationEligibility[];
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'BATCH_NOT_FOUND'
    | 'INVALID_WAREHOUSE'
    | 'INVALID_BATCH_STATUS'
    | 'EMPTY_SELECTION'
    | 'STALE_SELECTION'
    | 'INELIGIBLE_SELECTION'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Atomically revokes RECEIPT_CONFIRMED state for one or more current-cycle EPC tags
 * in a RECONCILING batch, restoring each tag's exact prior receipt state
 * (CREATED | CANCELLED_BY_BATCH | LOST), preserving original confirmation history,
 * and appending explicit revocation evidence.
 *
 * Strictly rejects partial revocation: if ANY selected tag is ineligible (historical,
 * P10-mapped, downstream-consumed, or non-confirmed), the ENTIRE transaction rolls back.
 */
export function revokeBatchConfirmedTags(
  repo: MockDomainRepository,
  params: RevokeBatchConfirmedTagsParams
): RevokeBatchConfirmedTagsResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECONCILE_EPC_BATCH,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      revokedCount: 0,
      revokedTagIds: [],
      errorCode: 'PERMISSION_DENIED',
      errorMessage:
        perm.message ?? 'Tài khoản không có quyền đối soát lô EPC.',
    };
  }

  const uniqueTagIds = Array.from(
    new Set(params.tagIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueTagIds.length === 0) {
    return {
      success: false,
      revokedCount: 0,
      revokedTagIds: [],
      errorCode: 'EMPTY_SELECTION',
      errorMessage: 'Vui lòng chọn ít nhất 1 EPC hợp lệ để hủy xác nhận.',
    };
  }

  const opId =
    params.operationId?.trim() ||
    `OP-P8-REV-${params.batchId}-${Date.now()}`;
  const nowIso = new Date().toISOString();

  let updatedBatch: EpcBatchDocument | undefined;
  let createdRecord: BatchReceiptRevocationRecord | undefined;
  let alreadyApplied = false;
  let blockedItems: BatchTagRevocationEligibility[] | undefined;
  let failureCode: RevokeBatchConfirmedTagsResult['errorCode'];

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

      const existingHistory = live.receiptRevocationHistory ?? [];
      const priorOp = existingHistory.find((r) => r.operationId === opId);
      if (priorOp) {
        alreadyApplied = true;
        updatedBatch = live;
        createdRecord = priorOp;
        return working;
      }

      if (live.status !== EpcBatchStatus.RECONCILING) {
        failureCode = 'INVALID_BATCH_STATUS';
        throw new Error(
          live.status === EpcBatchStatus.COMPLETED
            ? 'Lô EPC đã hoàn thành — không thể hủy xác nhận EPC.'
            : 'Chỉ có thể hủy xác nhận EPC khi lô đang ở trạng thái Đang đối soát.'
        );
      }

      const currentRevision = getBatchReconciliationRevision(live);
      if (
        typeof params.expectedReconciliationRevision === 'number' &&
        params.expectedReconciliationRevision !== currentRevision
      ) {
        failureCode = 'STALE_SELECTION';
        throw new Error(
          'Chu kỳ đối soát của lô EPC đã thay đổi. Vui lòng kiểm tra lại danh sách trước khi hủy xác nhận.'
        );
      }

      if (params.expectedSelectionSignature) {
        const liveSig = buildBulkSelectionSignature(uniqueTagIds);
        if (liveSig !== params.expectedSelectionSignature) {
          failureCode = 'STALE_SELECTION';
          throw new Error(
            'Danh sách EPC đã chọn không khớp với xác nhận trước đó. Vui lòng chọn lại.'
          );
        }
      }

      // Evaluate EVERY selected tag atomically — zero partial revocation allowed
      const evaluations = uniqueTagIds.map((tagId) =>
        evaluateBatchTagRevocationEligibility(working, live, tagId)
      );
      const ineligible = evaluations.filter((e) => !e.eligible);
      if (ineligible.length > 0) {
        blockedItems = ineligible;
        const hasOnlyNotConfirmed = ineligible.every(
          (e) => e.lockCode === 'NOT_CONFIRMED' || e.lockCode === 'TAG_NOT_FOUND'
        );
        failureCode = hasOnlyNotConfirmed
          ? 'STALE_SELECTION'
          : 'INELIGIBLE_SELECTION';
        throw new Error(
          ineligible[0].lockReason ??
            `Có ${ineligible.length} EPC không đủ điều kiện hủy xác nhận.`
        );
      }

      const evalByTagId = new Map(evaluations.map((e) => [e.tagId, e]));
      const revocationItems: BatchReceiptRevocationItem[] = [];

      const nextMemberships = live.expectedEpcMemberships.map((member) => {
        const ev = evalByTagId.get(member.tagId);
        if (!ev || !ev.restoredReceiptState) {
          return member;
        }
        revocationItems.push({
          tagId: member.tagId,
          canonicalEpcCode: member.canonicalEpcCode,
          previousStateBeforeRevocation: BatchTagReceiptState.RECEIPT_CONFIRMED,
          restoredReceiptState: ev.restoredReceiptState,
          originalConfirmedSessionId: member.confirmedSessionId,
          originalConfirmedAt: member.confirmedAt,
        });
        return {
          ...member,
          receiptState: ev.restoredReceiptState,
          confirmedAt: null,
          confirmedSessionId: null,
          previousStateBeforeConfirmation: null,
          confirmedInRevision: null,
        };
      });

      // Preserve original confirmation history — mark active valid records with revocation reference
      const revokedTagIdSet = new Set(uniqueTagIds);
      const nextValidResults = live.recordedValidResults.map((rec) => {
        if (revokedTagIdSet.has(rec.tagId) && !rec.revokedByOperationId) {
          return {
            ...rec,
            revokedByOperationId: opId,
            revokedAt: nowIso,
          };
        }
        return rec;
      });

      const revocationRecord: BatchReceiptRevocationRecord = {
        revocationId: `REV-${live.id}-${existingHistory.length + 1}`,
        operationId: opId,
        batchId: live.id,
        reconciliationRevision: currentRevision,
        revokedAt: nowIso,
        revokedById: perm.resolvedActorId,
        revokedByName: perm.resolvedActorName,
        policyAuthority: 'BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0',
        items: revocationItems,
      };

      const nextDoc: EpcBatchDocument = {
        ...live,
        updatedAt: nowIso,
        expectedEpcMemberships: nextMemberships,
        recordedValidResults: nextValidResults,
        receiptRevocationHistory: [...existingHistory, revocationRecord],
      };

      updatedBatch = nextDoc;
      createdRecord = revocationRecord;
      working.epcBatches[idx] = nextDoc;

      appendAuditEvent(working, {
        eventId: `AUD-P8-REV-${opId}`,
        eventType: 'EPC_BATCH_RECEIPT_REVOKED',
        moduleId: 'P8',
        warehouseId: live.warehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'EPC_BATCH',
        entityId: live.id,
        documentCode: live.documentCode,
        beforeState: {
          revokedCount: revocationItems.length,
          tagIds: uniqueTagIds,
        },
        afterState: {
          revocationId: revocationRecord.revocationId,
          reconciliationRevision: currentRevision,
          restoredStates: revocationItems.map((i) => ({
            tagId: i.tagId,
            epcCode: i.canonicalEpcCode,
            restoredReceiptState: i.restoredReceiptState,
          })),
        },
        summary: `Hủy xác nhận nhận ${revocationItems.length} EPC trong ${live.documentCode} (chu kỳ #${currentRevision}) và khôi phục trạng thái trước khi xác nhận.`,
        occurredAt: nowIso,
      });

      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !updatedBatch) {
    const isPersistenceFailure =
      !failureCode && commitResult.rejectionCode === 'PERSISTENCE_FAILED';

    if (isPersistenceFailure) {
      return {
        success: false,
        revokedCount: 0,
        revokedTagIds: [],
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage:
          'Không thể lưu thao tác hủy xác nhận EPC vào bộ nhớ thiết bị. Trạng thái lô EPC vẫn được giữ nguyên.',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      revokedCount: 0,
      revokedTagIds: [],
      blockedItems,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ??
        'Không thể hủy xác nhận các EPC đã chọn.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  const finalRevokedTagIds =
    createdRecord?.items.map((i) => i.tagId) ?? uniqueTagIds;

  return {
    success: true,
    alreadyApplied,
    revokedCount: finalRevokedTagIds.length,
    revokedTagIds: finalRevokedTagIds,
    revocationRecord: createdRecord,
    batch: updatedBatch,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}


