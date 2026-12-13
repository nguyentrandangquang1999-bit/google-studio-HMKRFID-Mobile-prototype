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

import { appendAuditEvent } from '../../../domain/models/evidence';
import {
  isSupplierReceivingDocument,
  P10TagValidationOutcome,
  PackingListDocument,
  PendingInvalidEpcObservation,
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
  validateReceiptAgainstAuthoritativePackingList,
} from './packingListReadModel';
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

  if (evaluation.newInvalidObservations.length > 0) {
    return {
      success: false,
      updatedReceipt: workingReceipt,
      acceptedCount: 0,
      newlyInvalidCount: 0,
      autoFixedCount: 0,
      errorCode: 'UNRESOLVED_SCANNER_INVALID_EPCS',
      errorMessage:
        'Vui lòng xóa các EPC không hợp lệ khỏi phiên quét trước khi Ghi nhận.',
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

  // Build deduplicated candidate inputs for live authoritative revalidation at Ghi nhận (R21-F04)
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

  if (draft.status === SupplierReceivingStatus.COMPLETED) {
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

  if (workingReceipt.status === SupplierReceivingStatus.COMPLETED) {
    return {
      success: false,
      errorCode: 'ALREADY_COMPLETED',
      errorMessage: 'Phiếu nhập đã hoàn thành, không thể chỉnh sửa hoặc lưu tạm.',
    };
  }

  const liveSnap = repository.getSnapshot();
  const existingPersisted = liveSnap.receivingDocuments.find(
    (d) => isSupplierReceivingDocument(d) && d.id === workingReceipt.id
  ) as SupplierReceivingDocument | undefined;

  if (existingPersisted?.status === SupplierReceivingStatus.COMPLETED) {
    return {
      success: false,
      errorCode: 'ALREADY_COMPLETED',
      errorMessage: 'Phiếu nhập đã hoàn thành, không thể ghi đè bản nháp.',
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
        if (current.status === SupplierReceivingStatus.COMPLETED) {
          throw new Error('ALREADY_COMPLETED');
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
