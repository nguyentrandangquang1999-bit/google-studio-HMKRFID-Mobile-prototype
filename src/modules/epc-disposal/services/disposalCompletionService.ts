/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Atomic Disposal Completion & Eligibility Guard Service
 * (Sections XXVII, XXIX–XXXIII)
 */

import {
  DisposalDraftRevalidationSummary,
  DisposalFinalEvidenceLine,
  EpcDisposalDocument,
  EpcDisposalStatus,
  isEpcDisposalDocument,
  isValidDisposalReasonSelection,
} from '../../../domain/models/epcDisposal';
import { ProductEpcLifecycleState } from '../../../domain/models/epcLifecycle';
import {
  appendAuditEvent,
  appendNotificationIntent,
} from '../../../domain/models/evidence';
import {
  AppCapability,
  checkActorPermission,
  PermissionCheckInputActor,
} from '../../../domain/models/permissions';
import { EPC, SharedDomainDataset } from '../../../domain/models/types';
import {
  MockDomainRepository,
  PersistenceOutcome,
} from '../../../services/repositories/mockRepository';
import { DEFAULT_DISPOSAL_ACTOR } from './disposalDraftService';
import {
  resolveLocationName,
  resolveWarehouseName,
  revalidateDraftDisposalDocument,
} from './disposalEpcValidator';
import {
  applyDisposalInventoryDeductions,
  buildDisposalInventoryPlan,
  DisposalInventoryPlanResult,
} from './disposalInventoryPolicy';

export interface DisposalCompletionEligibilityResult {
  allowed: boolean;
  reason?: string;
  revalidation?: DisposalDraftRevalidationSummary;
  inventoryPlan?: DisposalInventoryPlanResult;
  blockingReasons: string[];
  materialChangeWarnings: string[];
  requiresFreshReview: boolean;
}

/**
 * Evaluates ALL Section XXVII & XXIX completion guards for "Hoàn thành".
 * Strictly read-only.
 */
export function evaluateDisposalCompletionEligibility(
  dataset: SharedDomainDataset,
  doc: EpcDisposalDocument | null | undefined,
  activeWarehouseId: string,
  options?: {
    hasUnsavedCustomReason?: boolean;
    isProcessing?: boolean;
  }
): DisposalCompletionEligibilityResult {
  if (!doc) {
    return {
      allowed: false,
      reason: 'Không tìm thấy phiếu xuất hủy.',
      blockingReasons: ['Không tìm thấy phiếu xuất hủy.'],
      materialChangeWarnings: [],
      requiresFreshReview: false,
    };
  }

  if (doc.status !== EpcDisposalStatus.DRAFT) {
    const msg =
      doc.status === EpcDisposalStatus.CANCELLED
        ? 'Phiếu xuất hủy đã bị hủy và không thể hoàn thành.'
        : 'Phiếu xuất hủy đã hoàn thành.';
    return {
      allowed: false,
      reason: msg,
      blockingReasons: [msg],
      materialChangeWarnings: [],
      requiresFreshReview: false,
    };
  }

  if (doc.warehouseId !== activeWarehouseId) {
    return {
      allowed: false,
      reason: 'Phiếu xuất hủy không thuộc kho đang làm việc.',
      blockingReasons: ['Phiếu xuất hủy không thuộc kho đang làm việc.'],
      materialChangeWarnings: [],
      requiresFreshReview: false,
    };
  }

  if (options?.isProcessing) {
    return {
      allowed: false,
      reason: 'Đang xử lý hoàn thành phiếu xuất hủy.',
      blockingReasons: ['Đang xử lý hoàn thành phiếu xuất hủy.'],
      materialChangeWarnings: [],
      requiresFreshReview: false,
    };
  }

  if (doc.acceptedEpcLines.length === 0) {
    return {
      allowed: false,
      reason: 'Phiếu tạm không còn EPC hợp lệ để xuất hủy.',
      blockingReasons: ['Phiếu tạm không còn EPC hợp lệ để xuất hủy.'],
      materialChangeWarnings: [],
      requiresFreshReview: false,
    };
  }

  if (options?.hasUnsavedCustomReason) {
    return {
      allowed: false,
      reason: 'Vui lòng nhấn "Lưu" lý do cụ thể trước khi hoàn thành phiếu.',
      blockingReasons: [
        'Vui lòng nhấn "Lưu" lý do cụ thể trước khi hoàn thành phiếu.',
      ],
      materialChangeWarnings: [],
      requiresFreshReview: false,
    };
  }

  if (!isValidDisposalReasonSelection(doc.reasonCode, doc.customReason)) {
    return {
      allowed: false,
      reason: 'Vui lòng chọn lý do xuất hủy hợp lệ trước khi hoàn thành.',
      blockingReasons: [
        'Vui lòng chọn lý do xuất hủy hợp lệ trước khi hoàn thành.',
      ],
      materialChangeWarnings: [],
      requiresFreshReview: false,
    };
  }

  // Revalidate every accepted EPC against current shared domain data (Section XXIX)
  const revalidation = revalidateDraftDisposalDocument(dataset, doc);

  // User Req 1: Block completion while ANY invalid scanned EPC remains on the draft document
  const rejectedCount = doc.rejectedScannedEpcs?.length ?? 0;
  if (rejectedCount > 0) {
    const invalidMsg = `Còn ${rejectedCount} EPC không hợp lệ. Vui lòng xóa toàn bộ EPC không hợp lệ trước khi hoàn thành phiếu xuất hủy.`;
    return {
      allowed: false,
      reason: invalidMsg,
      revalidation,
      blockingReasons: [invalidMsg, ...revalidation.blockingReasons],
      materialChangeWarnings: revalidation.materialChangeWarnings,
      requiresFreshReview: false,
    };
  }

  if (revalidation.hasBlockingInvalidLines) {
    return {
      allowed: false,
      reason: revalidation.blockingReasons[0],
      revalidation,
      blockingReasons: revalidation.blockingReasons,
      materialChangeWarnings: revalidation.materialChangeWarnings,
      requiresFreshReview: false,
    };
  }

  // Build exact inventory plan using current authoritative EPC states
  const uniqueEpcIds = Array.from(
    new Set(doc.acceptedEpcLines.map((line) => line.epcId))
  );
  const liveEpcs = uniqueEpcIds
    .map((id) => dataset.epcs.find((e) => e.id === id))
    .filter((e): e is EPC => Boolean(e));

  if (liveEpcs.length !== uniqueEpcIds.length) {
    const missingMsg = 'Một số EPC trong phiếu tạm không còn tồn tại trong hệ thống.';
    return {
      allowed: false,
      reason: missingMsg,
      revalidation,
      blockingReasons: [missingMsg],
      materialChangeWarnings: revalidation.materialChangeWarnings,
      requiresFreshReview: false,
    };
  }

  const inventoryPlan = buildDisposalInventoryPlan(dataset, liveEpcs);
  if (!inventoryPlan.valid) {
    return {
      allowed: false,
      reason: inventoryPlan.errors[0],
      revalidation,
      inventoryPlan,
      blockingReasons: inventoryPlan.errors,
      materialChangeWarnings: revalidation.materialChangeWarnings,
      requiresFreshReview: false,
    };
  }

  return {
    allowed: true,
    revalidation,
    inventoryPlan,
    blockingReasons: [],
    materialChangeWarnings: revalidation.materialChangeWarnings,
    requiresFreshReview: revalidation.hasMaterialStateChanges,
  };
}

export interface CompleteDisposalParams {
  disposalId: string;
  activeWarehouseId: string;
  /**
   * Optional state signature reviewed by the user in the confirmation dialog.
   * If live EPC states drifted between opening confirmation and final commit,
   * commit is aborted cleanly to force renewed review (Section XXIX).
   */
  reviewedStateSignature?: string;
  /** Controlled prototype failure simulation (Demo 21 / AC-049) */
  simulateFailure?: boolean;
  actorId?: string;
  actorName?: string;
  actor?: PermissionCheckInputActor;
}

export interface CompleteDisposalResult {
  success: boolean;
  alreadyCompleted?: boolean;
  document?: EpcDisposalDocument;
  errorCode?:
    | 'PERMISSION_DENIED'
    | 'DOCUMENT_NOT_FOUND'
    | 'INVALID_WAREHOUSE'
    | 'NOT_ELIGIBLE'
    | 'MATERIAL_STATE_DRIFT'
    | 'INVENTORY_INTEGRITY_FAILED'
    | 'SIMULATED_FAILURE'
    | 'PERSISTENCE_FAILED'
    | 'COMMIT_FAILED';
  errorMessage?: string;
  blockingReasons?: string[];
  revalidation?: DisposalDraftRevalidationSummary;
  persistenceOutcome?: PersistenceOutcome;
}

/**
 * Executes ONE logically atomic disposal completion within MockDomainRepository (Section XXXIII & Phase 07 R2.0).
 *
 * All-or-nothing guarantees:
 * 1. Enforces APP-M4-F3-AC-11 capability & warehouse-scope authorization.
 * 2. Repeated call on an already COMPLETED document returns `alreadyCompleted: true` with ZERO mutations.
 * 3. Revalidates document, reason, live EPC states, and exact source ACTIVE_RFID inventory buckets inside the transaction.
 * 4. Deducts 1 from actual owner warehouse + exact location ACTIVE_RFID bucket for each ACTIVE EPC.
 * 5. Deducts 0 for each LOST EPC (never reactivates or deducts twice).
 * 6. Transitions every accepted EPC to `lifecycleState = 'CANCELLED_OPERATIONAL'`,
 *    `accountingWriteOffStatus = 'ACCOUNTING_WRITE_OFF_PENDING'`, `warehouseId = null`,
 *    `locationId = null`, `activeTransferId = null`, retaining EPC identity and `lastKnownSourceWarehouseId`.
 * 7. Persists immutable `finalDisposalEvidence`, marks document `COMPLETED`, and emits AuditEvent + NotificationIntent.
 */
export function completeDisposalDocument(
  repo: MockDomainRepository,
  params: CompleteDisposalParams
): CompleteDisposalResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.DISPOSE_EPC,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message,
    };
  }

  const initialSnap = repo.getSnapshot();
  const existingDoc = initialSnap.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  if (!existingDoc) {
    return {
      success: false,
      errorCode: 'DOCUMENT_NOT_FOUND',
      errorMessage: 'Không tìm thấy phiếu xuất hủy.',
    };
  }

  if (existingDoc.warehouseId !== params.activeWarehouseId) {
    return {
      success: false,
      errorCode: 'INVALID_WAREHOUSE',
      errorMessage: 'Phiếu xuất hủy không thuộc kho đang làm việc.',
    };
  }

  // Idempotent guard: already COMPLETED -> zero duplicate mutation or stock deduction
  if (existingDoc.status === EpcDisposalStatus.COMPLETED) {
    return {
      success: true,
      alreadyCompleted: true,
      document: existingDoc,
    };
  }

  // Pre-transaction eligibility check for rich structured error feedback
  const preCheck = evaluateDisposalCompletionEligibility(
    initialSnap,
    existingDoc,
    params.activeWarehouseId
  );

  if (!preCheck.allowed) {
    const isInventoryFail =
      preCheck.inventoryPlan !== undefined && !preCheck.inventoryPlan.valid;
    return {
      success: false,
      errorCode: isInventoryFail ? 'INVENTORY_INTEGRITY_FAILED' : 'NOT_ELIGIBLE',
      errorMessage:
        preCheck.reason ?? 'Phiếu xuất hủy chưa đủ điều kiện hoàn thành.',
      blockingReasons: preCheck.blockingReasons,
      revalidation: preCheck.revalidation,
    };
  }

  if (preCheck.revalidation) {
    if (params.reviewedStateSignature !== undefined) {
      if (preCheck.revalidation.stateSignature !== params.reviewedStateSignature) {
        return {
          success: false,
          errorCode: 'MATERIAL_STATE_DRIFT',
          errorMessage:
            'Thông tin phiếu xuất hủy (lý do, danh sách EPC, trạng thái hoặc kế hoạch trừ tồn kho) đã thay đổi sau khi mở xác nhận. Vui lòng rà soát lại và xác nhận lại.',
          revalidation: preCheck.revalidation,
        };
      }
    } else if (preCheck.revalidation.hasMaterialStateChanges) {
      return {
        success: false,
        errorCode: 'MATERIAL_STATE_DRIFT',
        errorMessage:
          'Trạng thái hoặc vị trí của một số EPC đã thay đổi sau khi ghi nhận. Vui lòng rà soát lại thông tin mới nhất và xác nhận lại trước khi hoàn thành xuất hủy.',
        revalidation: preCheck.revalidation,
      };
    }
  }

  const nowIso = new Date().toISOString();
  let completedDoc: EpcDisposalDocument | undefined;
  let failureCode: CompleteDisposalResult['errorCode'];
  const actorId = params.actorId ?? params.actor?.actorId ?? DEFAULT_DISPOSAL_ACTOR.id;
  const actorName = params.actorName ?? params.actor?.actorName ?? DEFAULT_DISPOSAL_ACTOR.name;

  const commitResult = repo.commitDomainUpdateWithResult(
    (working) => {
      const docIdx = working.disposalDocuments.findIndex(
        (d) => d.id === params.disposalId
      );
      if (docIdx < 0) {
        failureCode = 'DOCUMENT_NOT_FOUND';
        throw new Error('Không tìm thấy phiếu xuất hủy.');
      }

      const doc = working.disposalDocuments[docIdx];
      if (!isEpcDisposalDocument(doc)) {
        failureCode = 'DOCUMENT_NOT_FOUND';
        throw new Error('Dữ liệu phiếu xuất hủy không hợp lệ.');
      }

      if (doc.status === EpcDisposalStatus.COMPLETED) {
        completedDoc = doc;
        return working;
      }

      const txCheck = evaluateDisposalCompletionEligibility(
        working,
        doc,
        params.activeWarehouseId
      );
      if (!txCheck.allowed || !txCheck.inventoryPlan || !txCheck.revalidation) {
        failureCode =
          txCheck.inventoryPlan && !txCheck.inventoryPlan.valid
            ? 'INVENTORY_INTEGRITY_FAILED'
            : 'NOT_ELIGIBLE';
        throw new Error(
          txCheck.reason ?? 'Phiếu xuất hủy không còn đủ điều kiện hoàn thành.'
        );
      }

      if (params.reviewedStateSignature !== undefined) {
        if (txCheck.revalidation.stateSignature !== params.reviewedStateSignature) {
          failureCode = 'MATERIAL_STATE_DRIFT';
          throw new Error(
            'Thông tin phiếu xuất hủy đã thay đổi trong lúc xác nhận. Vui lòng rà soát lại.'
          );
        }
      } else if (txCheck.revalidation.hasMaterialStateChanges) {
        failureCode = 'MATERIAL_STATE_DRIFT';
        throw new Error(
          'Trạng thái hoặc vị trí EPC đã thay đổi sau khi ghi nhận. Vui lòng rà soát lại và xác nhận bằng phiên xác nhận mới.'
        );
      }

      // Apply exact inventory deductions (throws on any integrity issue)
      applyDisposalInventoryDeductions(working, txCheck.inventoryPlan);

      // Controlled failure simulation AFTER validation/plan to prove atomic rollback (Demo 21)
      if (params.simulateFailure) {
        failureCode = 'SIMULATED_FAILURE';
        throw new Error(
          'Mô phỏng lỗi hoàn thành xuất hủy: giao dịch đã được hoàn tác nguyên vẹn, không trừ tồn kho và không đổi trạng thái EPC.'
        );
      }

      const uniqueAcceptedLines = new Map(
        doc.acceptedEpcLines.map((line) => [line.epcId, line])
      );

      const finalDisposalEvidence: DisposalFinalEvidenceLine[] = [];

      for (const [epcId, acceptedLine] of uniqueAcceptedLines.entries()) {
        const epcIdx = working.epcs.findIndex((e) => e.id === epcId);
        if (epcIdx < 0) {
          failureCode = 'NOT_ELIGIBLE';
          throw new Error(
            `Không tìm thấy EPC ${acceptedLine.epcCode} trong hệ thống.`
          );
        }

        const currentEpc = working.epcs[epcIdx];
        const previousLifecycle = currentEpc.lifecycleState;
        const previousWarehouseId =
          currentEpc.warehouseId ??
          currentEpc.lastKnownSourceWarehouseId ??
          acceptedLine.observedWarehouseId ??
          null;
        const previousWarehouseName =
          resolveWarehouseName(working, previousWarehouseId) ??
          acceptedLine.observedWarehouseName;
        const previousLocationId = currentEpc.locationId ?? null;
        const previousLocationName = resolveLocationName(
          working,
          previousLocationId
        );
        const inventoryDeduction = previousLifecycle === 'ACTIVE' ? 1 : 0;

        // Transition EPC Master to canonical CANCELLED_OPERATIONAL state with accounting handoff marker
        working.epcs[epcIdx] = {
          ...currentEpc,
          lifecycleState: ProductEpcLifecycleState.CANCELLED_OPERATIONAL,
          warehouseId: null,
          locationId: null,
          activeTransferId: null,
          lastKnownSourceWarehouseId:
            previousWarehouseId ?? currentEpc.lastKnownSourceWarehouseId ?? null,
          operationalCancelledAt: nowIso,
          accountingWriteOffStatus: 'ACCOUNTING_WRITE_OFF_PENDING',
        };

        finalDisposalEvidence.push({
          epcId: currentEpc.id,
          epcCode: currentEpc.epcCode,
          skuId: acceptedLine.skuId,
          skuCode: acceptedLine.skuCode,
          productName: acceptedLine.productName,
          previousLifecycle,
          previousWarehouseId,
          previousWarehouseName,
          previousLocationId,
          previousLocationName,
          inventoryDeduction,
          resultingLifecycle: ProductEpcLifecycleState.CANCELLED_OPERATIONAL,
          disposedAt: nowIso,
        });
      }

      const updatedDoc: EpcDisposalDocument = {
        ...doc,
        status: EpcDisposalStatus.COMPLETED,
        updatedAt: nowIso,
        completedAt: nowIso,
        completedById: actorId,
        completedByName: actorName,
        finalDisposalEvidence,
        accountingWriteOffStatus: 'ACCOUNTING_WRITE_OFF_PENDING',
      };

      completedDoc = updatedDoc;
      working.disposalDocuments[docIdx] = updatedDoc;

      const totalDeducted = finalDisposalEvidence.reduce(
        (sum, line) => sum + line.inventoryDeduction,
        0
      );

      appendAuditEvent(working, {
        eventId: `AUD-P7-${updatedDoc.id}-${Date.now()}`,
        eventType: 'EPC_DISPOSAL_COMPLETED',
        moduleId: 'P7',
        warehouseId: updatedDoc.warehouseId,
        actorId,
        actorName,
        actorRole: perm.resolvedRole,
        entityType: 'DISPOSAL_DOCUMENT',
        entityId: updatedDoc.id,
        documentCode: updatedDoc.documentCode,
        beforeState: { status: EpcDisposalStatus.DRAFT },
        afterState: {
          status: EpcDisposalStatus.COMPLETED,
          disposedEpcCount: finalDisposalEvidence.length,
          activeInventoryDeducted: totalDeducted,
          accountingWriteOffStatus: 'ACCOUNTING_WRITE_OFF_PENDING',
        },
        summary: `Hoàn thành phiếu xuất hủy tác nghiệp ${updatedDoc.documentCode} (${finalDisposalEvidence.length} EPC -> CANCELLED_OPERATIONAL, trừ ${totalDeducted} tồn Active RFID).`,
        occurredAt: nowIso,
      });

      appendNotificationIntent(working, {
        notificationId: `NTF-P7-${updatedDoc.id}-${Date.now()}`,
        channel: 'SUPERVISOR_QUEUE',
        recipientRole: 'INVENTORY_ACCOUNTING',
        targetWarehouseId: updatedDoc.warehouseId,
        moduleId: 'P7',
        triggerType: 'DISPOSAL_COMPLETED_ACCOUNTING_HANDOFF',
        relatedDocumentId: updatedDoc.id,
        relatedDocumentCode: updatedDoc.documentCode,
        title: `Phiếu xuất hủy ${updatedDoc.documentCode} chờ hạch toán kế toán`,
        message: `${updatedDoc.documentCode} đã hoàn tất hủy tác nghiệp ${finalDisposalEvidence.length} EPC tại kho ${updatedDoc.warehouseId} (trạng thái kế toán: ACCOUNTING_WRITE_OFF_PENDING).`,
        deliveryStatus: 'SIMULATED_NOTIFICATION',
        createdAt: nowIso,
      });

      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitResult.committed || !completedDoc) {
    const isPersistenceFailure =
      commitResult.rejectionCode === 'PERSISTENCE_FAILED' ||
      commitResult.persistenceOutcome === PersistenceOutcome.PERSISTENCE_FAILED;

    if (isPersistenceFailure) {
      return {
        success: false,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage:
          commitResult.persistenceError ??
          'Không thể lưu bền vững kết quả xuất hủy vào bộ nhớ trình duyệt. Dữ liệu đã được giữ nguyên ở trạng thái Tạm.',
        persistenceOutcome: commitResult.persistenceOutcome,
      };
    }

    return {
      success: false,
      errorCode: failureCode ?? 'COMMIT_FAILED',
      errorMessage:
        commitResult.updaterError ??
        'Không thể hoàn thành phiếu xuất hủy. Dữ liệu đã được giữ nguyên.',
      persistenceOutcome: commitResult.persistenceOutcome,
    };
  }

  const persisted = commitResult.snapshot.disposalDocuments
    .filter(isEpcDisposalDocument)
    .find((d) => d.id === params.disposalId);

  return {
    success: true,
    document: persisted ?? completedDoc,
    persistenceOutcome: commitResult.persistenceOutcome,
  };
}
