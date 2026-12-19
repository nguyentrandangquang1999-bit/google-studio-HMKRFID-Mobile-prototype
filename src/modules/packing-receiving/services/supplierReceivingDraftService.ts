/**
 * Phase 06 & Phase 07 R2.0 — P10 Working & Draft Supplier Receiving Service.
 *
 * Guarantees:
 * - Hybrid Packing List -> Single-type PN filtering (`goodsType === receivingType` only).
 * - Deterministic sequential `PN-XXXX` document codes across persisted receipts.
 * - Strict durable persistence (`{ requireDurablePersistence: true }`) on draft saves
 *   and `Ghi nhận` LOST Auto-Fix commits (FINAL-F01).
 * - Authoritative 1:1 PL line integrity validation on draft save and draft reopen (FINAL-F02).
 * - Live `sourceBatchId` + `sourceBatchTagId` revalidation on draft reopen (FINAL-F03).
 * - Enforces `AppCapability.RECEIVE_PACKING_LIST` permission check when `actor` is provided.
 */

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
import { appendAuditEvent } from '../../../domain/models/evidence';
import {
  FrozenCancelledReceivingSkuLine,
  isPackingListDocument,
  isSupplierReceivingDocument,
  P10TagValidationOutcome,
  PackingListDocument,
  PendingInvalidEpcObservation,
  ReceivingScanSessionEvidence,
  SupplierReceivingCancellationSnapshotData,
  SupplierReceivingDocument,
  SupplierReceivingLine,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import {
  AppCapability,
  checkActorPermission,
  PermissionCheckInputActor,
} from '../../../domain/models/permissions';
import { SharedDomainDataset } from '../../../domain/models/types';
import { commitAutoFixBatchAtRecordBoundary } from '../../../services/autofix/epcAutoFixService';
import { MockDomainRepository } from '../../../services/repositories/mockRepository';
import {
  AuthoritativePlValidationReport,
  computePackingListSummary,
  computeWorkingReceiptValue,
  getSupplierReceivingDocumentsFromDataset,
  getWorkingReceiptTotalUnits,
  validateReceiptAgainstAuthoritativePackingList,
} from './packingListReadModel';
import { validatePackingListLineReturnAllocations } from './returnAllocationLedger';
import { P10_DEFAULT_ACTOR } from './packingReceivingFixtureProvider';
import {
  canonicalizeReceivingEpcCode,
  evaluateSingleReceivingTag,
  P10_LOST_AUTO_FIXED_ACTIVE_MESSAGE,
  ReceivingScanCaptureEvaluation,
} from './receivingTagEligibilityPolicy';

export function generateNextReceivingDocumentCode(
  existingReceipts: SupplierReceivingDocument[]
): string {
  let maxNumber = 0;
  for (const doc of existingReceipts) {
    const match = /^PN-(\d+)$/i.exec(doc.documentCode.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNumber) {
        maxNumber = n;
      }
    }
  }
  return `PN-${String(maxNumber + 1).padStart(4, '0')}`;
}

export function cloneReceivingDocument(
  doc: SupplierReceivingDocument
): SupplierReceivingDocument {
  return JSON.parse(JSON.stringify(doc)) as SupplierReceivingDocument;
}

/**
 * Initializes an in-memory working PN for a selected Packing List and single goods category
 * (`RFID` or `NON_RFID`). Does NOT write to repository until `saveSupplierReceivingDraft`
 * or `completeSupplierReceivingDocument`.
 */
export function createWorkingReceivingDocument(params: {
  packingList: PackingListDocument;
  receivingType: SupplierReceivingType;
  existingReceipts: SupplierReceivingDocument[];
  actorId?: string;
  actorName?: string;
  nowIso?: string;
}): SupplierReceivingDocument {
  const { packingList, receivingType, existingReceipts } = params;
  const now = params.nowIso ?? new Date().toISOString();
  const matchingPlLines = packingList.expectedLines.filter(
    (l) => l.goodsType === receivingType
  );

  if (matchingPlLines.length === 0) {
    throw new Error(
      `PACKING_LIST_HAS_NO_${receivingType}_LINES: ${packingList.documentCode}`
    );
  }

  const documentCode = generateNextReceivingDocumentCode(existingReceipts);
  const receiptId = `REC-PL-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()}`;

  const receiptLines: SupplierReceivingLine[] = matchingPlLines.map(
    (plLine, idx) => ({
      lineId: `${receiptId}-L${idx + 1}`,
      packingListLineId: plLine.lineId,
      skuId: plLine.skuId,
      skuCode: plLine.skuCode,
      productName: plLine.productName,
      parentProductId: plLine.parentProductId ?? null,
      goodsType: plLine.goodsType,
      unitCost: plLine.unitCost,
      sessionQuantity: 0,
      pendingAcceptedEpcs: [],
      pendingInvalidObservations: [],
    })
  );

  return {
    id: receiptId,
    documentCode,
    documentType: 'PACKING_LIST_RECEIPT',
    packingListId: packingList.id,
    packingListCode: packingList.documentCode,
    warehouseId: packingList.warehouseId,
    supplierId: packingList.supplierId,
    supplierCode: packingList.supplierCode,
    supplierName: packingList.supplierName,
    receivingType,
    status: SupplierReceivingStatus.DRAFT,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    createdById: params.actorId ?? P10_DEFAULT_ACTOR.id,
    createdByName: params.actorName ?? P10_DEFAULT_ACTOR.name,
    receiptLines,
    recordedScanEvidence: [],
    completionEvidence: null,
  };
}

/**
 * Pure working-state mutation: applies evaluated RFID scan results to a target SKU line
 * when operator taps `Ghi nhận` on the RFID scanner screen.
 */
export function applyScanCaptureToWorkingReceipt(params: {
  receipt: SupplierReceivingDocument;
  packingListLineId: string;
  evaluation: ReceivingScanCaptureEvaluation;
  sessionId: string;
  rawCount: number;
  nowIso?: string;
  /** Post-Auto-Fix invalid observations generated when LOST EPCs were durably auto-fixed at Ghi nhận */
  autoFixedObservations?: PendingInvalidEpcObservation[];
}): SupplierReceivingDocument {
  const { receipt, packingListLineId, evaluation, sessionId, rawCount } =
    params;
  const now = params.nowIso ?? new Date().toISOString();
  const next = cloneReceivingDocument(receipt);

  const line = next.receiptLines.find(
    (l) => l.packingListLineId === packingListLineId
  );
  if (!line) return next;

  const fallbackUncommittedLostObservations: PendingInvalidEpcObservation[] =
    params.autoFixedObservations ??
    (evaluation.lostAutoFixCandidates ?? []).map((cand, idx) => ({
      observationId: `P10-OBS-LOST-${sessionId}-${idx + 1}-${cand.canonicalEpcCode}`,
      rawCode: cand.rawCode,
      canonicalEpcCode: cand.canonicalEpcCode,
      targetLineId: line.lineId,
      targetSkuId: line.skuId,
      validationOutcome:
        P10TagValidationOutcome.INVALID_LOST_AUTO_FIX_REQUIRED,
      reason: 'Cần xử lý (Mất) — tự động chuyển về Active khi Ghi nhận',
      capturedInSessionId: sessionId,
      capturedAt: now,
      resolved: false,
      resolvedAt: null,
    }));

  const combinedInvalids = [
    ...evaluation.newInvalidObservations,
    ...fallbackUncommittedLostObservations,
  ];

  line.pendingAcceptedEpcs.push(...evaluation.newAcceptedCandidates);
  line.pendingInvalidObservations.push(...combinedInvalids);
  line.sessionQuantity = line.pendingAcceptedEpcs.length;

  next.recordedScanEvidence.push({
    sessionId,
    targetLineId: line.lineId,
    targetSkuId: line.skuId,
    recordedAt: now,
    rawScannedCount: rawCount,
    acceptedCount: evaluation.newAcceptedCandidates.length,
    invalidCount: combinedInvalids.length,
    coalescedDuplicateCount: evaluation.coalescedDuplicateCount,
    autoFixedLostCount: params.autoFixedObservations?.length ?? 0,
  });
  next.updatedAt = now;
  return next;
}

export interface CommitReceivingScanWithAutoFixResult {
  success: boolean;
  updatedReceipt: SupplierReceivingDocument;
  acceptedCount: number;
  newlyInvalidCount: number;
  autoFixedCount: number;
  emptySession?: boolean;
  newlyInvalidObservations?: PendingInvalidEpcObservation[];
  errorCode?: string;
  errorMessage?: string;
}

/**
 * Durable `Ghi nhận` commit boundary for P10 RFID scanning (APP-M1-F4, CONFLICT-05, FINAL-F01, R21-F04):
 * - Blocks `Ghi nhận` while already-invalid observations remain in the scanner burst.
 * - Cleanly returns `emptySession: true` without mutating the receipt when no captured tags exist.
 * - Revalidates EVERY captured candidate and LOST Auto-Fix candidate against live `repository.getSnapshot()`
 *   at the `Ghi nhận` boundary:
 *   - Candidates that remain valid are associated to the target SKU line (partial association preserved).
 *   - Candidates that became invalid since capture (e.g. `CANCELLED_BY_BATCH`, mapped by another PN,
 *     reopened/replaced batch linkage, sold/disposed, or previously `LOST` tag that changed state)
 *     are NEVER associated and NEVER Auto-Fixed; they are retained on the line as unresolved
 *     `newlyInvalidObservations` so the operator sees accurate reasons and must resolve them before completion.
 * - Durably commits `LOST -> ACTIVE` Auto-Fix ONLY for tags that are STILL `LOST` live in
 *   `SharedDomainDataset.epcs` via `{ requireDurablePersistence: true }`.
 * - Only tags actually committed in `autoFixRes.appliedRecords` are described with the FRS post-Auto-Fix
 *   message (`P10_LOST_AUTO_FIXED_ACTIVE_MESSAGE`).
 */
export function commitReceivingScanCaptureWithAutoFix(
  repository: MockDomainRepository,
  params: {
    workingReceipt: SupplierReceivingDocument;
    packingListLineId: string;
    evaluation: ReceivingScanCaptureEvaluation;
    sessionId: string;
    rawCount: number;
    rawValues?: string[];
    activeWarehouseId: string;
    actor?: PermissionCheckInputActor | null;
    nowIso?: string;
  }
): CommitReceivingScanWithAutoFixResult {
  const {
    workingReceipt,
    packingListLineId,
    evaluation,
    sessionId,
    rawCount,
    rawValues,
    activeWarehouseId,
    actor,
  } = params;
  const now = params.nowIso ?? new Date().toISOString();

  const perm = checkActorPermission(
    actor,
    AppCapability.RECEIVE_PACKING_LIST,
    activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      updatedReceipt: workingReceipt,
      acceptedCount: 0,
      newlyInvalidCount: 0,
      autoFixedCount: 0,
      errorCode: perm.errorCode ?? 'PERMISSION_DENIED_ROLE',
      errorMessage: perm.message ?? 'Không có quyền nhập hàng.',
    };
  }

  const targetLine = workingReceipt.receiptLines.find(
    (l) => l.packingListLineId === packingListLineId
  );
  if (!targetLine) {
    return {
      success: false,
      updatedReceipt: workingReceipt,
      acceptedCount: 0,
      newlyInvalidCount: 0,
      autoFixedCount: 0,
      errorCode: 'LINE_NOT_FOUND',
      errorMessage: 'Không tìm thấy dòng SKU trên phiếu nhập.',
    };
  }

  // Build deduplicated candidate inputs for live authoritative revalidation & classification at Ghi nhận
  const priorAcceptedByCanonical = new Map(
    evaluation.newAcceptedCandidates.map((cand) => [
      canonicalizeReceivingEpcCode(cand.canonicalEpcCode),
      cand,
    ])
  );

  interface RevalidationInputItem {
    rawCode: string;
    canonical: string;
    expectedSourceBatchId?: string;
    expectedSourceBatchTagId?: string;
  }

  const revalidationItems: RevalidationInputItem[] = [];
  const seenCanonicals = new Set<string>();
  let liveCoalescedDuplicateCount = evaluation.coalescedDuplicateCount;

  if (Array.isArray(rawValues) && rawValues.length > 0) {
    for (const raw of rawValues) {
      const canonical = canonicalizeReceivingEpcCode(raw);
      if (!canonical) continue;
      if (seenCanonicals.has(canonical)) {
        continue;
      }
      seenCanonicals.add(canonical);
      const priorCand = priorAcceptedByCanonical.get(canonical);
      revalidationItems.push({
        rawCode: raw,
        canonical,
        expectedSourceBatchId: priorCand?.sourceBatchId,
        expectedSourceBatchTagId: priorCand?.sourceBatchTagId,
      });
    }
  } else {
    for (const cand of evaluation.newAcceptedCandidates) {
      const canonical = canonicalizeReceivingEpcCode(cand.canonicalEpcCode);
      if (!canonical || seenCanonicals.has(canonical)) continue;
      seenCanonicals.add(canonical);
      revalidationItems.push({
        rawCode: cand.canonicalEpcCode,
        canonical,
        expectedSourceBatchId: cand.sourceBatchId,
        expectedSourceBatchTagId: cand.sourceBatchTagId,
      });
    }
    for (const lost of evaluation.lostAutoFixCandidates ?? []) {
      const canonical = canonicalizeReceivingEpcCode(lost.canonicalEpcCode);
      if (!canonical || seenCanonicals.has(canonical)) continue;
      seenCanonicals.add(canonical);
      revalidationItems.push({
        rawCode: lost.rawCode,
        canonical,
      });
    }
    for (const inv of evaluation.newInvalidObservations) {
      const raw = inv.rawCode || inv.canonicalEpcCode;
      const canonical = canonicalizeReceivingEpcCode(
        inv.canonicalEpcCode || inv.rawCode
      );
      if (!canonical || seenCanonicals.has(canonical)) continue;
      seenCanonicals.add(canonical);
      revalidationItems.push({
        rawCode: raw,
        canonical,
      });
    }
  }

  // Clean empty session handling (R21-F04): no mutation, no fabricated scan evidence
  if (rawCount <= 0 || revalidationItems.length === 0) {
    return {
      success: true,
      emptySession: true,
      updatedReceipt: workingReceipt,
      acceptedCount: 0,
      newlyInvalidCount: 0,
      autoFixedCount: 0,
      newlyInvalidObservations: [],
    };
  }

  // Live authoritative revalidation against latest persisted repository snapshot
  const liveSnap = repository.getSnapshot();
  const existingUnresolvedInvalids = new Set(
    targetLine.pendingInvalidObservations
      .filter((obs) => !obs.resolved)
      .map((obs) => canonicalizeReceivingEpcCode(obs.canonicalEpcCode))
  );

  const liveAcceptedCandidates: typeof evaluation.newAcceptedCandidates = [];
  const liveLostCandidates: Array<{
    epcId: string;
    canonicalEpcCode: string;
    rawCode: string;
  }> = [];
  const newlyInvalidObservations: PendingInvalidEpcObservation[] = [];

  revalidationItems.forEach((item, idx) => {
    const liveEval = evaluateSingleReceivingTag({
      dataset: liveSnap,
      workingReceipt,
      targetLine,
      activeWarehouseId,
      rawValue: item.rawCode,
      expectedSourceBatchId: item.expectedSourceBatchId,
      expectedSourceBatchTagId: item.expectedSourceBatchTagId,
    });

    if (liveEval.isDuplicateInCurrentLine) {
      liveCoalescedDuplicateCount += 1;
      return;
    }

    if (
      liveEval.isValid &&
      liveEval.sourceBatchId &&
      liveEval.sourceBatchCode &&
      liveEval.sourceBatchTagId
    ) {
      liveAcceptedCandidates.push({
        candidateId: `P10-CAND-${sessionId}-${idx + 1}-${item.canonical}`,
        canonicalEpcCode: item.canonical,
        sourceBatchId: liveEval.sourceBatchId,
        sourceBatchCode: liveEval.sourceBatchCode,
        sourceBatchTagId: liveEval.sourceBatchTagId,
        sourceBatchReconciliationRevision:
          liveEval.sourceBatchReconciliationRevision ?? 0,
        assignedLineId: targetLine.lineId,
        assignedSkuId: targetLine.skuId,
        assignedSkuCode: targetLine.skuCode,
        capturedInSessionId: sessionId,
        capturedAt: now,
      });
      return;
    }

    if (
      liveEval.requiresAutoFix &&
      liveEval.autoFixSourceEpcId &&
      liveEval.validationOutcome ===
        P10TagValidationOutcome.INVALID_LOST_AUTO_FIX_REQUIRED
    ) {
      liveLostCandidates.push({
        epcId: liveEval.autoFixSourceEpcId,
        canonicalEpcCode: item.canonical,
        rawCode: item.rawCode,
      });
      return;
    }

    // Newly invalid at Ghi nhận (or previously LOST tag that changed state before Ghi nhận)
    if (!existingUnresolvedInvalids.has(item.canonical)) {
      existingUnresolvedInvalids.add(item.canonical);
      newlyInvalidObservations.push({
        observationId: `P10-OBS-REVAL-${sessionId}-${idx + 1}-${item.canonical}`,
        rawCode: item.rawCode,
        canonicalEpcCode: item.canonical,
        targetLineId: targetLine.lineId,
        targetSkuId: targetLine.skuId,
        validationOutcome: liveEval.validationOutcome,
        reason: liveEval.reason,
        capturedInSessionId: sessionId,
        capturedAt: now,
        resolved: false,
        resolvedAt: null,
      });
    }
  });

  const autoFixedObservations: PendingInvalidEpcObservation[] = [];
  let committedAutoFixCount = 0;

  if (liveLostCandidates.length > 0) {
    const warehouse = liveSnap.warehouses.find(
      (w) => w.id === activeWarehouseId
    );
    const defaultLoc = warehouse?.defaultReceivingLocationId ?? null;

    const autoFixRes = commitAutoFixBatchAtRecordBoundary(repository, {
      operationScopeKey: `P10-${workingReceipt.id}-${sessionId}`,
      moduleId: 'P10',
      activeWarehouseId,
      items: liveLostCandidates.map((c) => ({
        epcCode: c.canonicalEpcCode,
        targetLocationId: defaultLoc,
      })),
      relatedDocumentId: workingReceipt.id,
      relatedDocumentCode: workingReceipt.documentCode,
      actorId: perm.resolvedActorId,
      actorName: perm.resolvedActorName,
      actorRole: perm.resolvedRole,
      nowIso: now,
    });

    if (!autoFixRes.success) {
      return {
        success: false,
        updatedReceipt: workingReceipt,
        acceptedCount: 0,
        newlyInvalidCount: 0,
        autoFixedCount: 0,
        errorCode: autoFixRes.errorCode ?? 'PERSISTENCE_FAILED',
        errorMessage:
          autoFixRes.message ??
          'Không thể lưu kết quả tự động xử lý EPC Mất.',
      };
    }

    // Only EPCs actually committed in appliedRecords may be marked as Auto-Fixed (R21-F04)
    const committedCodes = new Set(
      autoFixRes.appliedRecords.map((rec) =>
        canonicalizeReceivingEpcCode(rec.epcCode)
      )
    );
    committedAutoFixCount = committedCodes.size;

    liveLostCandidates.forEach((cand, idx) => {
      if (!committedCodes.has(cand.canonicalEpcCode)) return;
      if (existingUnresolvedInvalids.has(cand.canonicalEpcCode)) return;
      existingUnresolvedInvalids.add(cand.canonicalEpcCode);
      autoFixedObservations.push({
        observationId: `P10-OBS-AUTOFIX-${sessionId}-${idx + 1}-${cand.canonicalEpcCode}`,
        rawCode: cand.rawCode,
        canonicalEpcCode: cand.canonicalEpcCode,
        targetLineId: targetLine.lineId,
        targetSkuId: targetLine.skuId,
        validationOutcome: P10TagValidationOutcome.INVALID_LOST_AUTO_FIXED_ACTIVE,
        reason: P10_LOST_AUTO_FIXED_ACTIVE_MESSAGE,
        capturedInSessionId: sessionId,
        capturedAt: now,
        resolved: false,
        resolvedAt: null,
      });
    });
  }

  const updatedReceipt = applyScanCaptureToWorkingReceipt({
    receipt: workingReceipt,
    packingListLineId,
    evaluation: {
      newAcceptedCandidates: liveAcceptedCandidates,
      newInvalidObservations: newlyInvalidObservations,
      lostAutoFixCandidates: [],
      coalescedDuplicateCount: liveCoalescedDuplicateCount,
      uniqueProcessedCount: revalidationItems.length,
    },
    sessionId,
    rawCount,
    nowIso: now,
    autoFixedObservations,
  });

  return {
    success: true,
    emptySession: false,
    updatedReceipt,
    acceptedCount: liveAcceptedCandidates.length,
    newlyInvalidCount: newlyInvalidObservations.length,
    autoFixedCount: committedAutoFixCount,
    newlyInvalidObservations,
  };
}

/**
 * Pure working-state mutation: removes/unassigns a pending accepted EPC candidate (`Hủy gán`).
 * Never mutates supplier batch tag state or Product EPC Master.
 */
export function unassignAcceptedEpcFromWorkingReceipt(
  receipt: SupplierReceivingDocument,
  packingListLineId: string,
  candidateId: string,
  nowIso?: string
): SupplierReceivingDocument {
  if (receipt.status !== SupplierReceivingStatus.DRAFT) {
    return receipt;
  }
  const now = nowIso ?? new Date().toISOString();
  const next = cloneReceivingDocument(receipt);
  const line = next.receiptLines.find(
    (l) => l.packingListLineId === packingListLineId
  );
  if (!line) return next;

  line.pendingAcceptedEpcs = line.pendingAcceptedEpcs.filter(
    (c) => c.candidateId !== candidateId
  );
  line.sessionQuantity = line.pendingAcceptedEpcs.length;
  next.updatedAt = now;
  return next;
}

/**
 * Phase 07 R2.5 — Pure working-state mutation: removes/unassigns multiple pending accepted EPC candidates
 * atomically from a DRAFT SKU line (`HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0`).
 * Never mutates supplier batch tag state, Product EPC Master, Packing List cumulative totals, or Return Allocations.
 */
export function unassignAcceptedEpcsFromWorkingReceipt(
  receipt: SupplierReceivingDocument,
  packingListLineId: string,
  candidateIds: readonly string[],
  nowIso?: string
): {
  receipt: SupplierReceivingDocument;
  removedCount: number;
  removedCandidateIds: string[];
  removedEpcCodes: string[];
} {
  if (receipt.status !== SupplierReceivingStatus.DRAFT) {
    return {
      receipt,
      removedCount: 0,
      removedCandidateIds: [],
      removedEpcCodes: [],
    };
  }
  const targetIds = new Set(
    candidateIds.map((id) => id.trim()).filter(Boolean)
  );
  if (targetIds.size === 0) {
    return {
      receipt,
      removedCount: 0,
      removedCandidateIds: [],
      removedEpcCodes: [],
    };
  }

  const now = nowIso ?? new Date().toISOString();
  const next = cloneReceivingDocument(receipt);
  const line = next.receiptLines.find(
    (l) => l.packingListLineId === packingListLineId
  );
  if (!line) {
    return {
      receipt: next,
      removedCount: 0,
      removedCandidateIds: [],
      removedEpcCodes: [],
    };
  }

  const removedCandidateIds: string[] = [];
  const removedEpcCodes: string[] = [];
  line.pendingAcceptedEpcs = line.pendingAcceptedEpcs.filter((cand) => {
    if (targetIds.has(cand.candidateId)) {
      removedCandidateIds.push(cand.candidateId);
      removedEpcCodes.push(cand.canonicalEpcCode);
      return false;
    }
    return true;
  });

  if (removedCandidateIds.length > 0) {
    line.sessionQuantity = line.pendingAcceptedEpcs.length;
    next.updatedAt = now;
  }

  return {
    receipt: next,
    removedCount: removedCandidateIds.length,
    removedCandidateIds,
    removedEpcCodes,
  };
}

/**
 * Pure working-state mutation: resolves/removes an invalid EPC observation from a SKU line
 * while preserving auditability (`resolved = true`, `resolvedAt`).
 */
export function resolveInvalidObservationInWorkingReceipt(
  receipt: SupplierReceivingDocument,
  packingListLineId: string,
  observationId: string,
  nowIso?: string
): SupplierReceivingDocument {
  const now = nowIso ?? new Date().toISOString();
  const next = cloneReceivingDocument(receipt);
  const line = next.receiptLines.find(
    (l) => l.packingListLineId === packingListLineId
  );
  if (!line) return next;

  for (const obs of line.pendingInvalidObservations) {
    if (obs.observationId === observationId && !obs.resolved) {
      obs.resolved = true;
      obs.resolvedAt = now;
    }
  }
  next.updatedAt = now;
  return next;
}

/**
 * Pure working-state mutation: resolves/removes multiple invalid EPC observations atomically
 * from a DRAFT SKU line while preserving auditability (`resolved = true`, `resolvedAt`).
 * Strictly rejects COMPLETED receipts.
 */
export function resolveInvalidObservationsInWorkingReceipt(
  receipt: SupplierReceivingDocument,
  packingListLineId: string,
  observationIds: string[],
  nowIso?: string
): { receipt: SupplierReceivingDocument; resolvedCount: number } {
  if (receipt.status !== SupplierReceivingStatus.DRAFT) {
    return { receipt, resolvedCount: 0 };
  }
  const targetIds = new Set(
    observationIds.map((id) => id.trim()).filter(Boolean)
  );
  if (targetIds.size === 0) {
    return { receipt, resolvedCount: 0 };
  }

  const now = nowIso ?? new Date().toISOString();
  const next = cloneReceivingDocument(receipt);
  const line = next.receiptLines.find(
    (l) => l.packingListLineId === packingListLineId
  );
  if (!line) return { receipt: next, resolvedCount: 0 };

  let resolvedCount = 0;
  for (const obs of line.pendingInvalidObservations) {
    if (targetIds.has(obs.observationId) && !obs.resolved) {
      obs.resolved = true;
      obs.resolvedAt = now;
      resolvedCount += 1;
    }
  }
  if (resolvedCount > 0) {
    next.updatedAt = now;
  }
  return { receipt: next, resolvedCount };
}

/**
 * PHASE 08 — REFINEMENT #16:
 * Pure atomic multi-SKU working-state mutation: resolves/removes invalid EPC observations
 * across multiple Packing List SKU lines in a single clone/update pass while preserving
 * 100% of pendingAcceptedEpcs (valid EPCs) and Packing List expected lines.
 */
export function resolveInvalidObservationsAcrossLinesInWorkingReceipt(
  receipt: SupplierReceivingDocument,
  targets: ReadonlyArray<{
    packingListLineId: string;
    observationIds: readonly string[];
  }>,
  nowIso?: string
): { receipt: SupplierReceivingDocument; resolvedCount: number } {
  if (receipt.status !== SupplierReceivingStatus.DRAFT || targets.length === 0) {
    return { receipt, resolvedCount: 0 };
  }

  const targetMap = new Map<string, Set<string>>();
  for (const entry of targets) {
    const lineId = entry.packingListLineId.trim();
    if (!lineId) continue;
    let set = targetMap.get(lineId);
    if (!set) {
      set = new Set<string>();
      targetMap.set(lineId, set);
    }
    for (const rawObsId of entry.observationIds) {
      const normalized = rawObsId.trim();
      if (normalized) set.add(normalized);
    }
  }

  if (targetMap.size === 0) {
    return { receipt, resolvedCount: 0 };
  }

  const now = nowIso ?? new Date().toISOString();
  const next = cloneReceivingDocument(receipt);
  let resolvedCount = 0;

  for (const line of next.receiptLines) {
    const lineTargets = targetMap.get(line.packingListLineId);
    if (!lineTargets || lineTargets.size === 0) continue;

    for (const obs of line.pendingInvalidObservations) {
      if (lineTargets.has(obs.observationId) && !obs.resolved) {
        obs.resolved = true;
        obs.resolvedAt = now;
        resolvedCount += 1;
      }
    }
  }

  if (resolvedCount > 0) {
    next.updatedAt = now;
  }
  return { receipt: next, resolvedCount };
}

/**
 * Pure working-state mutation: sets (replaces, never adds) the Non-RFID quantity on a SKU line.
 */
export function setNonRfidLineQuantityInWorkingReceipt(
  receipt: SupplierReceivingDocument,
  packingListLineId: string,
  newQuantity: number,
  nowIso?: string
): SupplierReceivingDocument {
  const now = nowIso ?? new Date().toISOString();
  const next = cloneReceivingDocument(receipt);
  const line = next.receiptLines.find(
    (l) => l.packingListLineId === packingListLineId
  );
  if (!line || line.goodsType !== SupplierReceivingType.NON_RFID) return next;

  line.sessionQuantity = newQuantity;
  next.updatedAt = now;
  return next;
}

export interface StaleDraftCandidateConflict {
  packingListLineId: string;
  skuCode: string;
  candidateId: string;
  canonicalEpcCode: string;
  validationOutcome: P10TagValidationOutcome;
  reason: string;
}

export interface DraftRevalidationReport {
  hasStaleConflicts: boolean;
  staleConflicts: StaleDraftCandidateConflict[];
  plIntegrityReport: AuthoritativePlValidationReport;
  hasAuthoritativePlErrors: boolean;
}

/**
 * Non-destructive live revalidation of a saved/working DRAFT receipt against current
 * repository state (FINAL-F02 + FINAL-F03):
 * - Validates every receipt line 1:1 against the live Packing List and SKU/Parent master.
 * - Flags any accepted EPC candidate whose supplier tag was mapped by another PN, reopened
 *   or replaced with a new `sourceBatchTagId`, or invalidated since capture.
 * - NEVER silently deletes user candidates from the draft.
 */
export function revalidateDraftAgainstLiveDataset(
  dataset: SharedDomainDataset,
  draft: SupplierReceivingDocument,
  activeWarehouseId: string
): DraftRevalidationReport {
  const plIntegrityReport = validateReceiptAgainstAuthoritativePackingList(
    dataset,
    draft,
    activeWarehouseId
  );

  if (
    draft.status === SupplierReceivingStatus.COMPLETED ||
    draft.status === SupplierReceivingStatus.CANCELLED
  ) {
    return {
      hasStaleConflicts: false,
      staleConflicts: [],
      plIntegrityReport,
      hasAuthoritativePlErrors: false,
    };
  }

  const staleConflicts: StaleDraftCandidateConflict[] = [];

  if (draft.receivingType === SupplierReceivingType.RFID) {
    const seenAcrossDraft = new Set<string>();
    for (const line of draft.receiptLines) {
      for (const cand of line.pendingAcceptedEpcs) {
        const canonical = canonicalizeReceivingEpcCode(cand.canonicalEpcCode);
        if (seenAcrossDraft.has(canonical)) {
          staleConflicts.push({
            packingListLineId: line.packingListLineId,
            skuCode: line.skuCode,
            candidateId: cand.candidateId,
            canonicalEpcCode: cand.canonicalEpcCode,
            validationOutcome:
              P10TagValidationOutcome.INVALID_ASSIGNED_TO_OTHER_SKU,
            reason: 'EPC bị gán trùng giữa nhiều dòng trong phiếu nháp',
          });
          continue;
        }
        seenAcrossDraft.add(canonical);

        const liveEval = evaluateSingleReceivingTag({
          dataset,
          workingReceipt: draft,
          targetLine: line,
          activeWarehouseId,
          rawValue: cand.canonicalEpcCode,
          ignoreCurrentWorkingReceipt: true,
          expectedSourceBatchId: cand.sourceBatchId,
          expectedSourceBatchTagId: cand.sourceBatchTagId,
        });

        if (!liveEval.isValid) {
          staleConflicts.push({
            packingListLineId: line.packingListLineId,
            skuCode: line.skuCode,
            candidateId: cand.candidateId,
            canonicalEpcCode: cand.canonicalEpcCode,
            validationOutcome: liveEval.validationOutcome,
            reason: liveEval.reason,
          });
        }
      }
    }
  }

  return {
    hasStaleConflicts: staleConflicts.length > 0,
    staleConflicts,
    plIntegrityReport,
    hasAuthoritativePlErrors: !plIntegrityReport.valid,
  };
}

export interface SaveReceivingDraftResult {
  success: boolean;
  document?: SupplierReceivingDocument;
  errorCode?:
    | 'WAREHOUSE_MISMATCH'
    | 'ALREADY_COMPLETED'
    | 'AUTHORITATIVE_PL_INTEGRITY_ERROR'
    | 'PERMISSION_DENIED'
    | 'PERSISTENCE_FAILED';
  errorMessage?: string;
}

export type SaveSupplierReceivingDraftResult = SaveReceivingDraftResult;

/**
 * Atomically saves or updates a DRAFT `PACKING_LIST_RECEIPT` in `SharedDomainDataset.receivingDocuments`
 * with `{ requireDurablePersistence: true }` (FINAL-F01) and strict live PL validation (FINAL-F02).
 *
 * Guarantees ZERO mutation to:
 * - `SharedDomainDataset.epcs` (Product EPC Master)
 * - `SharedDomainDataset.inventoryRecords` (Inventory Buckets)
 * - `SharedDomainDataset.packingLists` (PL status & cumulative received quantities)
 */
export function saveSupplierReceivingDraft(
  repository: MockDomainRepository,
  params: {
    workingReceipt: SupplierReceivingDocument;
    activeWarehouseId: string;
    actor?: PermissionCheckInputActor | null;
    nowIso?: string;
  }
): SaveReceivingDraftResult {
  const { workingReceipt, activeWarehouseId, actor } = params;
  const now = params.nowIso ?? new Date().toISOString();

  const perm = checkActorPermission(
    actor,
    AppCapability.RECEIVE_PACKING_LIST,
    activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: perm.message ?? 'Không có quyền lưu tạm phiếu nhập.',
    };
  }

  if (workingReceipt.warehouseId !== activeWarehouseId) {
    return {
      success: false,
      errorCode: 'WAREHOUSE_MISMATCH',
      errorMessage:
        'Kho hiện tại không khớp với kho của phiếu nhập hàng. Không thể lưu tạm.',
    };
  }

  if (
    workingReceipt.status === SupplierReceivingStatus.COMPLETED ||
    workingReceipt.status === SupplierReceivingStatus.CANCELLED
  ) {
    return {
      success: false,
      errorCode: 'ALREADY_COMPLETED',
      errorMessage:
        workingReceipt.status === SupplierReceivingStatus.CANCELLED
          ? 'Phiếu nhập đã bị hủy, không thể chỉnh sửa hoặc lưu tạm.'
          : 'Phiếu nhập đã hoàn thành, không thể chỉnh sửa hoặc lưu tạm.',
    };
  }

  const liveSnap = repository.getSnapshot();
  const existingPersisted = liveSnap.receivingDocuments.find(
    (d) => isSupplierReceivingDocument(d) && d.id === workingReceipt.id
  ) as SupplierReceivingDocument | undefined;

  if (
    existingPersisted?.status === SupplierReceivingStatus.COMPLETED ||
    existingPersisted?.status === SupplierReceivingStatus.CANCELLED
  ) {
    return {
      success: false,
      errorCode: 'ALREADY_COMPLETED',
      errorMessage:
        existingPersisted.status === SupplierReceivingStatus.CANCELLED
          ? 'Phiếu nhập đã bị hủy, không thể ghi đè bản nháp.'
          : 'Phiếu nhập đã hoàn thành, không thể ghi đè bản nháp.',
    };
  }

  // FINAL-F02: Authoritative 1:1 Packing List line integrity validation before draft save
  const plCheck = validateReceiptAgainstAuthoritativePackingList(
    liveSnap,
    workingReceipt,
    activeWarehouseId
  );
  if (!plCheck.valid) {
    return {
      success: false,
      errorCode: 'AUTHORITATIVE_PL_INTEGRITY_ERROR',
      errorMessage:
        plCheck.firstErrorMessage ??
        'Dữ liệu dòng phiếu nhập không khớp với Packing List gốc.',
    };
  }

  let savedDoc: SupplierReceivingDocument | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (working) => {
      const toPersist: SupplierReceivingDocument = {
        ...cloneReceivingDocument(workingReceipt),
        status: SupplierReceivingStatus.DRAFT,
        updatedAt: now,
        completedAt: null,
        completionEvidence: null,
      };

      const existingIdx = working.receivingDocuments.findIndex(
        (d) => isSupplierReceivingDocument(d) && d.id === toPersist.id
      );

      if (existingIdx >= 0) {
        const current = working.receivingDocuments[
          existingIdx
        ] as SupplierReceivingDocument;
        if (current.status !== SupplierReceivingStatus.DRAFT) {
          throw new Error(
            current.status === SupplierReceivingStatus.CANCELLED
              ? 'ALREADY_CANCELLED'
              : 'ALREADY_COMPLETED'
          );
        }
        working.receivingDocuments[existingIdx] = toPersist;
      } else {
        const existingReceipts = working.receivingDocuments.filter(
          isSupplierReceivingDocument
        );
        const codeCollision = existingReceipts.some(
          (r) =>
            r.id !== toPersist.id && r.documentCode === toPersist.documentCode
        );
        if (codeCollision) {
          toPersist.documentCode =
            generateNextReceivingDocumentCode(existingReceipts);
        }
        working.receivingDocuments.push(toPersist);
      }

      const auditSeq = (working.auditEvents?.length ?? 0) + 1;
      appendAuditEvent(working, {
        eventId: `AUD-P10-DRAFT-${auditSeq}-${toPersist.id}`,
        eventType: 'SUPPLIER_RECEIVING_DRAFT_SAVED',
        moduleId: 'P10',
        warehouseId: activeWarehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'RECEIVING_DOCUMENT',
        entityId: toPersist.id,
        documentCode: toPersist.documentCode,
        summary: `Lưu nháp phiếu nhập ${toPersist.documentCode} (${toPersist.receivingType}) cho ${toPersist.packingListCode}`,
        occurredAt: now,
      });

      savedDoc = cloneReceivingDocument(toPersist);
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !savedDoc) {
    return {
      success: false,
      errorCode: 'PERSISTENCE_FAILED',
      errorMessage:
        commitRes.persistenceError ??
        commitRes.updaterError ??
        'Không thể lưu dữ liệu phiếu nhập vào bộ nhớ thiết bị.',
    };
  }

  return {
    success: true,
    document: savedDoc,
  };
}

export interface P10ValidEpcBulkRemovalResult extends ValidEpcBulkRemovalBaseResult {
  document?: SupplierReceivingDocument;
}

export interface P10DraftCancellationResult extends DraftCancellationBaseResult {
  document?: SupplierReceivingDocument;
  snapshot?: DocumentCancellationSnapshot<SupplierReceivingCancellationSnapshotData>;
}

/**
 * Phase 07 R2.5 — Atomically removes selected pending accepted EPC candidates from a persisted
 * P10 DRAFT supplier receiving document (`HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0`).
 * - Recalculates `line.sessionQuantity` and leaves PL cumulative received, EPC Master,
 *   InventoryRecord, and Return Allocation Consumptions untouched.
 * - Rejects COMPLETED/CANCELLED receipts, wrong warehouse, stale selections, and partial removals.
 */
export function removeAcceptedEpcsFromDraftReceipt(
  repository: MockDomainRepository,
  params: {
    receiptId: string;
    activeWarehouseId: string;
    packingListLineId: string;
    candidateIds: readonly string[];
    operationId?: string;
    expectedSelectionSignature?: string;
    actor?: PermissionCheckInputActor | null;
    nowIso?: string;
  }
): P10ValidEpcBulkRemovalResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECEIVE_PACKING_LIST,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      removedCount: 0,
      removedIds: [],
      removedEpcCodes: [],
      errorCode: 'PERMISSION_DENIED',
      message: perm.message ?? 'Không có quyền cập nhật phiếu nhập.',
    };
  }

  const uniqueIds = Array.from(
    new Set(params.candidateIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    return {
      success: false,
      removedCount: 0,
      removedIds: [],
      removedEpcCodes: [],
      errorCode: 'EMPTY_SELECTION',
      message: 'Vui lòng chọn ít nhất 1 EPC hợp lệ để xóa.',
    };
  }

  const opId = params.operationId?.trim() || createStableOperationId('P10-REM');
  const auditEventId = `AUD-P10-BULK-REM-${opId}`;
  const preSnap = repository.getSnapshot();
  const replayEvent = (preSnap.auditEvents ?? []).find(
    (ev) => ev.eventId === auditEventId
  );
  if (replayEvent) {
    const liveDoc = preSnap.receivingDocuments.find(
      (d) => isSupplierReceivingDocument(d) && d.id === params.receiptId
    ) as SupplierReceivingDocument | undefined;
    const replayIds = Array.isArray(replayEvent.afterState?.removedIds)
      ? (replayEvent.afterState.removedIds as string[])
      : [];
    const replayCodes = Array.isArray(replayEvent.afterState?.removedEpcCodes)
      ? (replayEvent.afterState.removedEpcCodes as string[])
      : [];
    return {
      success: true,
      idempotentReplay: true,
      removedCount: replayIds.length,
      removedIds: replayIds,
      removedEpcCodes: replayCodes,
      document: liveDoc ? cloneReceivingDocument(liveDoc) : undefined,
      operationId: opId,
      message: `Đã xử lý xóa ${replayIds.length} EPC hợp lệ khỏi phiếu nhập tạm trước đó.`,
    };
  }

  const now = params.nowIso ?? new Date().toISOString();
  let updatedDoc: SupplierReceivingDocument | undefined;
  let removedIds: string[] = [];
  let removedCodes: string[] = [];
  let failCode: ValidEpcBulkRemovalBaseResult['errorCode'];
  let failMsg: string | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (working) => {
      const idx = working.receivingDocuments.findIndex(
        (d) => isSupplierReceivingDocument(d) && d.id === params.receiptId
      );
      if (idx < 0) {
        failCode = 'NOT_FOUND';
        failMsg = 'Không tìm thấy phiếu nhập cần cập nhật.';
        throw new Error(failMsg);
      }
      const doc = working.receivingDocuments[idx] as SupplierReceivingDocument;
      if (doc.warehouseId !== params.activeWarehouseId) {
        failCode = 'PERMISSION_DENIED';
        failMsg = 'Phiếu nhập không thuộc kho đang làm việc.';
        throw new Error(failMsg);
      }
      if (doc.status !== SupplierReceivingStatus.DRAFT) {
        failCode = 'INVALID_STATUS';
        failMsg =
          doc.status === SupplierReceivingStatus.CANCELLED
            ? `Phiếu nhập ${doc.documentCode} đã bị hủy, không thể xóa EPC.`
            : `Phiếu nhập ${doc.documentCode} đã hoàn thành, không thể xóa EPC.`;
        throw new Error(failMsg);
      }
      if (doc.receivingType !== SupplierReceivingType.RFID) {
        failCode = 'VALIDATION_FAILED';
        failMsg = 'Xóa EPC chỉ áp dụng cho phiếu nhập loại RFID.';
        throw new Error(failMsg);
      }

      const nextDoc = cloneReceivingDocument(doc);
      const line = nextDoc.receiptLines.find(
        (l) => l.packingListLineId === params.packingListLineId
      );
      if (!line) {
        failCode = 'NOT_FOUND';
        failMsg = 'Không tìm thấy dòng SKU trên phiếu nhập.';
        throw new Error(failMsg);
      }

      const candById = new Map(
        line.pendingAcceptedEpcs.map((c) => [c.candidateId, c])
      );
      const matched = [];
      for (const id of uniqueIds) {
        const found = candById.get(id);
        if (!found) {
          failCode = 'INELIGIBLE_SELECTION';
          failMsg = `EPC (${id}) không còn nằm trong dòng SKU ${line.skuCode}. Giao dịch đã bị hủy bỏ nguyên vẹn.`;
          throw new Error(failMsg);
        }
        matched.push(found);
      }

      if (params.expectedSelectionSignature !== undefined) {
        const actualSig = computeCanonicalSelectionSignature(
          matched.map((c) => c.candidateId)
        );
        if (actualSig !== params.expectedSelectionSignature.trim()) {
          failCode = 'STALE_CONFIRMATION';
          failMsg =
            'Danh sách EPC đã thay đổi sau khi mở xác nhận. Vui lòng rà soát lại.';
          throw new Error(failMsg);
        }
      }

      const targetSet = new Set(uniqueIds);
      line.pendingAcceptedEpcs = line.pendingAcceptedEpcs.filter(
        (c) => !targetSet.has(c.candidateId)
      );
      line.sessionQuantity = line.pendingAcceptedEpcs.length;
      nextDoc.updatedAt = now;

      working.receivingDocuments[idx] = nextDoc;

      removedIds = matched.map((c) => c.candidateId);
      removedCodes = matched.map((c) => c.canonicalEpcCode);

      appendAuditEvent(working, {
        eventId: auditEventId,
        eventType: 'SUPPLIER_RECEIVING_DRAFT_VALID_EPCS_BULK_REMOVED',
        moduleId: 'P10',
        warehouseId: doc.warehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'RECEIVING_DOCUMENT',
        entityId: doc.id,
        documentCode: doc.documentCode,
        afterState: {
          authority: R25_SOURCE_AUTHORITIES.VALID_EPC_BULK_REMOVAL,
          packingListLineId: line.packingListLineId,
          skuCode: line.skuCode,
          removedCount: removedIds.length,
          removedIds,
          removedEpcCodes: removedCodes,
          remainingLineQty: line.sessionQuantity,
        },
        summary: `Xóa ${removedIds.length} EPC hợp lệ khỏi dòng ${line.skuCode} trên phiếu nhập tạm ${doc.documentCode}.`,
        occurredAt: now,
      });

      updatedDoc = cloneReceivingDocument(nextDoc);
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !updatedDoc) {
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
        ? 'Không thể lưu bền vững thay đổi xóa EPC khỏi phiếu nhập tạm.'
        : failMsg ??
          commitRes.updaterError ??
          'Không thể xóa EPC hợp lệ khỏi phiếu nhập tạm.',
      operationId: opId,
    };
  }

  return {
    success: true,
    removedCount: removedIds.length,
    removedIds,
    removedEpcCodes: removedCodes,
    document: updatedDoc,
    operationId: opId,
    message: `Đã xóa ${removedIds.length} EPC hợp lệ khỏi phiếu nhập ${updatedDoc.documentCode}.`,
  };
}

/**
 * Phase 07 R2.5 — Atomically cancels a persisted P10 DRAFT Supplier Receiving Document (`DRAFT -> CANCELLED`).
 * - Authority: HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0.
 * - Cancels ONLY the PN (`PACKING_LIST_RECEIPT`), NEVER the source Packing List!
 * - Permanently freezes `DocumentCancellationSnapshot<SupplierReceivingCancellationSnapshotData>`.
 * - ZERO mutation to source Packing List status/cumulative received, Product EPC Master,
 *   InventoryRecord, Weighted Average Cost, or Return Allocation Consumptions.
 * - Preserves committed LOST Auto-Fix operation references without reversing them.
 * - Rejects COMPLETED and already CANCELLED PNs (idempotent on same cancellationOperationId).
 */
/**
 * Phase 07 R2.6 (R26-F01) — Latest recorded working payload for atomic P10 PN draft cancellation.
 * Must contain ONLY explicitly recorded working data (never unrecorded live scanner captures).
 */
export interface P10CancellationWorkingPayload {
  receiptLines?: SupplierReceivingLine[];
  recordedScanEvidence?: ReceivingScanSessionEvidence[];
}

export function buildP10CancellationReviewSignature(params: {
  receiptId: string;
  baseUpdatedAt: string;
  receiptLines: SupplierReceivingLine[];
}): string {
  const lineParts = params.receiptLines
    .map((line) => {
      const epcs = line.pendingAcceptedEpcs
        .map((e) => `${e.canonicalEpcCode}|${e.sourceBatchId}`)
        .sort()
        .join(',');
      const invalids = line.pendingInvalidObservations
        .filter((obs) => !obs.resolved)
        .map((obs) => `${obs.canonicalEpcCode}|${obs.validationOutcome}`)
        .sort()
        .join(',');
      return `${line.packingListLineId}|${line.skuId}|${line.sessionQuantity}|${epcs}|${invalids}`;
    })
    .sort();
  return computeCanonicalPayloadSignature([
    'P10_CANCEL',
    params.receiptId,
    params.baseUpdatedAt,
    ...lineParts,
  ]);
}

export function cancelSupplierReceivingDraft(
  repository: MockDomainRepository,
  params: {
    receiptId: string;
    activeWarehouseId: string;
    cancellationOperationId?: string;
    actor?: PermissionCheckInputActor | null;
    nowIso?: string;
    /** Phase 07 R2.6 (R26-F01): Latest recorded working payload to freeze atomically */
    workingPayload?: P10CancellationWorkingPayload;
    /** Optimistic concurrency guard: base updatedAt seen when operator opened confirmation */
    expectedBaseUpdatedAt?: string;
    /** Payload signature reviewed by operator in confirmation modal */
    reviewedPayloadSignature?: string;
  }
): P10DraftCancellationResult {
  const perm = checkActorPermission(
    params.actor,
    AppCapability.RECEIVE_PACKING_LIST,
    params.activeWarehouseId
  );
  if (!perm.allowed) {
    return {
      success: false,
      errorCode: 'PERMISSION_DENIED',
      message: perm.message ?? 'Không có quyền hủy phiếu nhập hàng.',
    };
  }

  const opId =
    params.cancellationOperationId?.trim() ||
    createStableOperationId('CANCEL-P10');
  const now = params.nowIso ?? new Date().toISOString();

  const preSnap = repository.getSnapshot();
  const preDoc = preSnap.receivingDocuments.find(
    (d) => isSupplierReceivingDocument(d) && d.id === params.receiptId
  ) as SupplierReceivingDocument | undefined;

  if (
    preDoc &&
    preDoc.status === SupplierReceivingStatus.CANCELLED &&
    preDoc.cancellationOperationId === opId
  ) {
    return {
      success: true,
      idempotentReplay: true,
      document: cloneReceivingDocument(preDoc),
      snapshot: preDoc.cancellationSnapshot ?? undefined,
      cancellationOperationId: opId,
      message: `Phiếu nhập ${preDoc.documentCode} đã được hủy trước đó.`,
    };
  }

  let cancelledDoc: SupplierReceivingDocument | undefined;
  let frozenSnapshot:
    | DocumentCancellationSnapshot<SupplierReceivingCancellationSnapshotData>
    | undefined;
  let failCode: DraftCancellationBaseResult['errorCode'];
  let failMsg: string | undefined;

  const commitRes = repository.commitDomainUpdateWithResult(
    (working) => {
      const idx = working.receivingDocuments.findIndex(
        (d) => isSupplierReceivingDocument(d) && d.id === params.receiptId
      );
      if (idx < 0) {
        failCode = 'NOT_FOUND';
        failMsg = 'Không tìm thấy phiếu nhập tạm cần hủy.';
        throw new Error(failMsg);
      }

      const current = working.receivingDocuments[
        idx
      ] as SupplierReceivingDocument;
      if (current.warehouseId !== params.activeWarehouseId) {
        failCode = 'PERMISSION_DENIED';
        failMsg = 'Phiếu nhập không thuộc kho đang làm việc.';
        throw new Error(failMsg);
      }

      if (
        current.status === SupplierReceivingStatus.CANCELLED &&
        current.cancellationOperationId === opId
      ) {
        cancelledDoc = cloneReceivingDocument(current);
        frozenSnapshot = current.cancellationSnapshot ?? undefined;
        return working;
      }

      if (current.status !== SupplierReceivingStatus.DRAFT) {
        failCode = 'INVALID_STATUS';
        failMsg =
          current.status === SupplierReceivingStatus.CANCELLED
            ? `Phiếu nhập ${current.documentCode} đã bị hủy trước đó.`
            : `Chỉ có thể hủy phiếu nhập ở trạng thái Tạm. Phiếu ${current.documentCode} đã hoàn thành.`;
        throw new Error(failMsg);
      }

      if (
        params.expectedBaseUpdatedAt &&
        current.updatedAt !== params.expectedBaseUpdatedAt
      ) {
        failCode = 'STALE_CONFIRMATION';
        failMsg =
          'Phiếu nhập tạm đã thay đổi từ một phiên khác. Vui lòng xem lại dữ liệu mới nhất trước khi xác nhận hủy.';
        throw new Error(failMsg);
      }

      const effectiveReceiptLines: SupplierReceivingLine[] =
        params.workingPayload?.receiptLines !== undefined
          ? (JSON.parse(
              JSON.stringify(params.workingPayload.receiptLines)
            ) as SupplierReceivingLine[]).map((line) => ({
              ...line,
              sessionQuantity:
                current.receivingType === SupplierReceivingType.RFID
                  ? line.pendingAcceptedEpcs.length
                  : Math.max(0, Math.floor(line.sessionQuantity || 0)),
            }))
          : (JSON.parse(
              JSON.stringify(current.receiptLines)
            ) as SupplierReceivingLine[]);

      const effectiveScanEvidence: ReceivingScanSessionEvidence[] =
        params.workingPayload?.recordedScanEvidence !== undefined
          ? (JSON.parse(
              JSON.stringify(params.workingPayload.recordedScanEvidence)
            ) as ReceivingScanSessionEvidence[])
          : (JSON.parse(
              JSON.stringify(current.recordedScanEvidence)
            ) as ReceivingScanSessionEvidence[]);

      if (params.reviewedPayloadSignature) {
        const actualSignature = buildP10CancellationReviewSignature({
          receiptId: current.id,
          baseUpdatedAt: current.updatedAt,
          receiptLines: effectiveReceiptLines,
        });
        if (actualSignature !== params.reviewedPayloadSignature) {
          failCode = 'STALE_CONFIRMATION';
          failMsg =
            'Dữ liệu làm việc trên phiếu nhập đã thay đổi sau khi mở xác nhận hủy. Vui lòng xác nhận lại.';
          throw new Error(failMsg);
        }
      }

      const sourcePl = working.packingLists.find(
        (p) => isPackingListDocument(p) && p.id === current.packingListId
      ) as PackingListDocument | undefined;

      const allReceipts = getSupplierReceivingDocumentsFromDataset(working);
      const plSummary = sourcePl
        ? computePackingListSummary(sourcePl, allReceipts)
        : null;

      const warehouseName =
        working.warehouses.find((w) => w.id === current.warehouseId)?.name ??
        current.warehouseId;

      const preservedAutoFixIds = (working.autoFixOperations ?? [])
        .filter((op) => op.relatedDocumentId === current.id)
        .map((op) => op.autoFixId);

      const effectiveDocForTotals: SupplierReceivingDocument = {
        ...cloneReceivingDocument(current),
        receiptLines: effectiveReceiptLines,
        recordedScanEvidence: effectiveScanEvidence,
      };
      const pendingTotalUnits = getWorkingReceiptTotalUnits(
        effectiveDocForTotals
      );
      const pendingTotalValue = computeWorkingReceiptValue(
        effectiveDocForTotals
      );
      const totalPendingInvalidCount = effectiveReceiptLines.reduce(
        (sum, line) =>
          sum +
          line.pendingInvalidObservations.filter((obs) => !obs.resolved).length,
        0
      );

      // Phase 07 R2.6 (R26-F02): Freeze complete document-level & SKU-level historical fields
      // so cancelled PN detail views NEVER drift when the live Packing List later progresses.
      const packingListType = sourcePl?.packingListType ?? 'NEW_GOODS';
      const frozenSkuLines: FrozenCancelledReceivingSkuLine[] =
        effectiveReceiptLines.map((line) => {
          const plAcc = plSummary?.lineTotalsById.get(line.packingListLineId);
          const expectedQuantity = plAcc?.expectedQuantity ?? 0;
          const cumulativeReceivedAtCancellation = plAcc?.receivedQuantity ?? 0;
          const remainingAtCancellation = plAcc?.remainingQuantity ?? 0;
          const excessAtCancellation = plAcc?.excessQuantity ?? 0;
          const acceptedEpcCount = line.pendingAcceptedEpcs.length;
          const invalidObservationCount =
            line.pendingInvalidObservations.filter((obs) => !obs.resolved)
              .length;
          const unitCost =
            line.unitCost ?? plAcc?.line.unitCost ?? null;
          const sessionQty =
            current.receivingType === SupplierReceivingType.RFID
              ? acceptedEpcCount
              : line.sessionQuantity;
          const sessionReceiptValue =
            unitCost !== null ? unitCost * sessionQty : null;

          let returnAllocationReference: FrozenCancelledReceivingSkuLine['returnAllocationReference'] =
            null;
          if (packingListType === 'RETURN_RETAGGING' && sourcePl && plAcc) {
            const allocReport = validatePackingListLineReturnAllocations(
              working,
              sourcePl,
              plAcc.line
            );
            const sourceCodes = Array.from(
              new Set(
                allocReport.resolvedAllocations
                  .map((a) => a.sourceTransferCode)
                  .filter(Boolean)
              )
            );
            const consumedBefore = allocReport.resolvedAllocations.reduce(
              (sum, a) => sum + a.previouslyConsumedQuantity,
              0
            );
            returnAllocationReference = {
              returnSourceReference:
                sourceCodes.length > 0 ? sourceCodes.join(', ') : null,
              maxAllowedQuantity: allocReport.totalAllocatedQuantity,
              alreadyAllocatedAtCancellation: consumedBefore,
              remainingAllowedAtCancellation:
                allocReport.totalRemainingAllocationQuantity,
            };
          }

          return {
            packingListLineId: line.packingListLineId,
            skuId: line.skuId,
            skuCode: line.skuCode,
            productName: line.productName,
            trackingType: line.goodsType,
            expectedQuantity,
            cumulativeReceivedAtCancellation,
            remainingAtCancellation,
            excessAtCancellation,
            sessionQuantity: sessionQty,
            acceptedEpcCount,
            invalidObservationCount,
            pendingAcceptedEpcs: JSON.parse(
              JSON.stringify(line.pendingAcceptedEpcs)
            ),
            pendingInvalidObservations: JSON.parse(
              JSON.stringify(line.pendingInvalidObservations)
            ),
            unitCost,
            sessionReceiptValue,
            returnAllocationReference,
          };
        });

      const snapshot: DocumentCancellationSnapshot<SupplierReceivingCancellationSnapshotData> =
        {
          cancellationOperationId: opId,
          documentId: current.id,
          documentCode: current.documentCode,
          documentType: 'PACKING_LIST_RECEIPT',
          warehouseId: current.warehouseId,
          previousStatus: SupplierReceivingStatus.DRAFT,
          resultingStatus: 'CANCELLED',
          cancelledAt: now,
          cancelledById: perm.resolvedActorId,
          cancelledByName: perm.resolvedActorName,
          sourceDocumentReferences: {
            packingListId: current.packingListId,
            packingListCode: current.packingListCode,
            supplierId: current.supplierId,
          },
          preservedAutoFixIds,
          nonCompletionDisclaimer: CANCELLATION_NON_COMPLETION_DISCLAIMER,
          frozenData: {
            schemaVersion: 'R26_FULL_HISTORICAL_V1',
            packingListId: current.packingListId,
            packingListCode: current.packingListCode,
            packingListType,
            packingListStatusAtCancellation: sourcePl?.status,
            packingListCumulativeExpectedAtCancellation:
              plSummary?.expectedTotal,
            packingListCumulativeReceivedAtCancellation:
              plSummary?.receivedTotal,
            supplierId: current.supplierId,
            supplierCode: current.supplierCode,
            supplierName: current.supplierName,
            warehouseId: current.warehouseId,
            warehouseName,
            documentCreatedAt: current.createdAt,
            receivingType: current.receivingType,
            packingListLinesSnapshot: sourcePl
              ? JSON.parse(JSON.stringify(sourcePl.expectedLines))
              : [],
            expectedLinesAtCancellation: sourcePl
              ? JSON.parse(JSON.stringify(sourcePl.expectedLines))
              : [],
            frozenSkuLines,
            receiptLines: JSON.parse(JSON.stringify(effectiveReceiptLines)),
            recordedScanEvidence: JSON.parse(
              JSON.stringify(effectiveScanEvidence)
            ),
            pendingTotalUnits,
            pendingTotalValue,
            totalPendingSessionUnits: pendingTotalUnits,
            totalPendingInvalidCount,
            pendingReceiptValue: pendingTotalValue,
          },
        };

      const nextDoc: SupplierReceivingDocument = {
        ...cloneReceivingDocument(current),
        receiptLines: JSON.parse(JSON.stringify(effectiveReceiptLines)),
        recordedScanEvidence: JSON.parse(JSON.stringify(effectiveScanEvidence)),
        receiptValue: pendingTotalValue,
        status: SupplierReceivingStatus.CANCELLED,
        updatedAt: now,
        cancelledAt: now,
        cancelledById: perm.resolvedActorId,
        cancelledByName: perm.resolvedActorName,
        cancellationOperationId: opId,
        cancellationSnapshot: snapshot,
      };

      working.receivingDocuments[idx] = nextDoc;

      appendAuditEvent(working, {
        eventId: `AUD-P10-CANCEL-${opId}`,
        eventType: 'SUPPLIER_RECEIVING_DRAFT_CANCELLED',
        moduleId: 'P10',
        warehouseId: current.warehouseId,
        actorId: perm.resolvedActorId,
        actorName: perm.resolvedActorName,
        actorRole: perm.resolvedRole,
        entityType: 'RECEIVING_DOCUMENT',
        entityId: current.id,
        documentCode: current.documentCode,
        beforeState: { status: SupplierReceivingStatus.DRAFT },
        afterState: {
          status: SupplierReceivingStatus.CANCELLED,
          authority: R26_SOURCE_AUTHORITIES.CANCELLATION_INTEGRITY,
          packingListId: current.packingListId,
          packingListCode: current.packingListCode,
          packingListStatusAtCancellation: sourcePl?.status ?? null,
          cancellationOperationId: opId,
          preservedAutoFixCount: preservedAutoFixIds.length,
          frozeLatestWorkingPayload: Boolean(params.workingPayload),
          frozenSkuLineCount: frozenSkuLines.length,
        },
        summary: `Hủy phiếu nhập tạm ${current.documentCode} (đóng băng snapshot đầy đủ, không ảnh hưởng Packing List ${current.packingListCode}).`,
        occurredAt: now,
      });

      cancelledDoc = cloneReceivingDocument(nextDoc);
      frozenSnapshot = snapshot;
      return working;
    },
    { requireDurablePersistence: true }
  );

  if (!commitRes.committed || !cancelledDoc) {
    const isPersistFail =
      !failCode && commitRes.rejectionCode === 'PERSISTENCE_FAILED';
    return {
      success: false,
      errorCode: isPersistFail
        ? 'PERSISTENCE_FAILED'
        : failCode ?? 'VALIDATION_FAILED',
      message: isPersistFail
        ? 'Không thể lưu bền vững thao tác hủy phiếu nhập hàng.'
        : failMsg ??
          commitRes.updaterError ??
          'Không thể hủy phiếu nhập tạm.',
      cancellationOperationId: opId,
    };
  }

  return {
    success: true,
    idempotentReplay: false,
    document: cancelledDoc,
    snapshot: frozenSnapshot,
    cancellationOperationId: opId,
    message: `Đã hủy phiếu nhập ${cancelledDoc.documentCode}.`,
  };
}

