/**
 * Phase 06 & Phase 07 R2.0 — P10 Pure Supplier Tag Eligibility & Scan Session Deduplication Policy.
 *
 * Enforces the FRS Tag-to-Product EPC Boundary & Live Linkage Integrity (FINAL-F03):
 * - A supplier EPC tag is eligible for P10 RFID receiving ONLY when:
 *   1. It belongs to a single unambiguous `EPC_BATCH` in `SharedDomainDataset.epcBatches`,
 *   2. That batch's `warehouseId === activeWarehouseId`,
 *   3. That batch's `status` is `RECONCILING` or `COMPLETED` (CONFLICT-03 / APP-M1-F4),
 *   4. That tag's `receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED`,
 *   5. When revalidating a saved candidate, its live `batch.id` and `membership.tagId`
 *      still match `expectedSourceBatchId` and `expectedSourceBatchTagId` (FINAL-F03),
 *   6. No Product EPC record (`SharedDomainDataset.epcs`) already owns that canonical EPC code,
 *   7. No other SKU line in the current working PN has already assigned that canonical EPC code.
 * - Product EPCs in `LOST` state are classified as `INVALID_LOST_AUTO_FIX_REQUIRED`
 *   (`Cần xử lý (Mất)`), triggering shared durable Auto-Fix (`LOST -> ACTIVE` in `ACTIVE_RFID`)
 *   at `Ghi nhận` and recording the FRS post-Auto-Fix explanation (`CONFLICT-05`).
 */

import {
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  ExpectedEpcMembership,
  getBatchReconciliationRevision,
  isEpcBatchDocument,
} from '../../../domain/models/epcBatch';
import { isProductEpcOperationallyCancelled } from '../../../domain/models/epcLifecycle';
import {
  P10TagValidationOutcome,
  PendingAcceptedEpcCandidate,
  PendingInvalidEpcObservation,
  SupplierReceivingDocument,
  SupplierReceivingLine,
} from '../../../domain/models/packingReceiving';
import { SharedDomainDataset } from '../../../domain/models/types';

export const P10_DUPLICATE_IN_RECEIPT_MESSAGE =
  'EPC đã được ghi nhận trong phiếu nhập này.';

export const P10_LOST_AUTO_FIXED_ACTIVE_MESSAGE =
  'EPC đã được tự động xử lý nhưng không thể Nhập hàng (Trạng thái hiện tại: Active).';

export function canonicalizeReceivingEpcCode(rawValue: string): string {
  return rawValue.trim().toUpperCase();
}

export const normalizeCanonicalP10Epc = canonicalizeReceivingEpcCode;

export interface SupplierBatchMembershipMatch {
  batch: EpcBatchDocument;
  membership: ExpectedEpcMembership;
}

export function findSupplierBatchMemberships(
  dataset: SharedDomainDataset,
  canonicalEpcCode: string
): SupplierBatchMembershipMatch[] {
  const matches: SupplierBatchMembershipMatch[] = [];
  for (const rawDoc of dataset.epcBatches) {
    if (!isEpcBatchDocument(rawDoc)) continue;
    for (const m of rawDoc.expectedEpcMemberships) {
      if (
        canonicalizeReceivingEpcCode(m.canonicalEpcCode) === canonicalEpcCode
      ) {
        matches.push({ batch: rawDoc, membership: m });
      }
    }
  }
  return matches;
}

export interface SingleReceivingTagEvaluation {
  rawCode: string;
  canonicalEpcCode: string;
  isValid: boolean;
  /** True when already accepted on the SAME SKU line in the current working receipt (coalesced silently in RFID bursts) */
  isDuplicateInCurrentLine: boolean;
  validationOutcome: P10TagValidationOutcome;
  /** Exact Vietnamese reason shown on invalid chips/cards */
  reason: string;
  sourceBatchId: string | null;
  sourceBatchCode: string | null;
  sourceBatchTagId: string | null;
  sourceBatchReconciliationRevision: number | null;
  requiresAutoFix?: boolean;
  autoFixSourceEpcId?: string | null;
}

/**
 * Evaluates a single scanned EPC code for P10 RFID receiving against:
 * 1. Current working PN assignments (intra-line coalescing vs intra-PN cross-SKU rejection)
 * 2. Product EPC Master (`SharedDomainDataset.epcs`) — including `LOST` Auto-Fix detection
 * 3. Supplier EPC Batch memberships (`SharedDomainDataset.epcBatches`) — including live
 *    `sourceBatchId` / `sourceBatchTagId` / `reconciliationRevision` verification (FINAL-F03)
 */
export function evaluateSingleReceivingTag(params: {
  dataset: SharedDomainDataset;
  workingReceipt: SupplierReceivingDocument;
  targetLine: SupplierReceivingLine;
  activeWarehouseId: string;
  rawValue: string;
  /** When revalidating an already-accepted candidate on a draft, skip checking itself in workingReceipt */
  ignoreCurrentWorkingReceipt?: boolean;
  /** Authoritative batch linkage checks when revalidating or completing an accepted candidate (FINAL-F03) */
  expectedSourceBatchId?: string;
  expectedSourceBatchTagId?: string;
}): SingleReceivingTagEvaluation {
  const {
    dataset,
    workingReceipt,
    targetLine,
    activeWarehouseId,
    rawValue,
    ignoreCurrentWorkingReceipt = false,
    expectedSourceBatchId,
    expectedSourceBatchTagId,
  } = params;

  const canonical = canonicalizeReceivingEpcCode(rawValue);
  if (!canonical) {
    return {
      rawCode: rawValue,
      canonicalEpcCode: '',
      isValid: false,
      isDuplicateInCurrentLine: false,
      validationOutcome: P10TagValidationOutcome.INVALID_EMPTY_CODE,
      reason: 'Mã EPC trống',
      sourceBatchId: null,
      sourceBatchCode: null,
      sourceBatchTagId: null,
      sourceBatchReconciliationRevision: null,
    };
  }

  if (!ignoreCurrentWorkingReceipt) {
    const inTargetLine = targetLine.pendingAcceptedEpcs.some(
      (c) => canonicalizeReceivingEpcCode(c.canonicalEpcCode) === canonical
    );
    if (inTargetLine) {
      return {
        rawCode: rawValue,
        canonicalEpcCode: canonical,
        isValid: false,
        isDuplicateInCurrentLine: true,
        validationOutcome: P10TagValidationOutcome.DUPLICATE_IN_CURRENT_RECEIPT,
        reason: P10_DUPLICATE_IN_RECEIPT_MESSAGE,
        sourceBatchId: null,
        sourceBatchCode: null,
        sourceBatchTagId: null,
        sourceBatchReconciliationRevision: null,
      };
    }

    const otherAssignedLine = workingReceipt.receiptLines.find(
      (l) =>
        l.lineId !== targetLine.lineId &&
        l.pendingAcceptedEpcs.some(
          (c) => canonicalizeReceivingEpcCode(c.canonicalEpcCode) === canonical
        )
    );
    if (otherAssignedLine) {
      return {
        rawCode: rawValue,
        canonicalEpcCode: canonical,
        isValid: false,
        isDuplicateInCurrentLine: false,
        validationOutcome:
          P10TagValidationOutcome.INVALID_ASSIGNED_TO_OTHER_SKU,
        reason: P10_DUPLICATE_IN_RECEIPT_MESSAGE,
        sourceBatchId: null,
        sourceBatchCode: null,
        sourceBatchTagId: null,
        sourceBatchReconciliationRevision: null,
      };
    }
  }

  // Check Product EPC Master (already mapped / active / sold / disposed / in-transit / lost)
  const existingProductEpc = dataset.epcs.find(
    (e) => canonicalizeReceivingEpcCode(e.epcCode) === canonical
  );
  if (existingProductEpc) {
    if (existingProductEpc.lifecycleState === 'SOLD') {
      return {
        rawCode: rawValue,
        canonicalEpcCode: canonical,
        isValid: false,
        isDuplicateInCurrentLine: false,
        validationOutcome: P10TagValidationOutcome.INVALID_SOLD,
        reason: 'Đã bán',
        sourceBatchId: null,
        sourceBatchCode: null,
        sourceBatchTagId: null,
        sourceBatchReconciliationRevision: null,
      };
    }
    if (isProductEpcOperationallyCancelled(existingProductEpc.lifecycleState)) {
      return {
        rawCode: rawValue,
        canonicalEpcCode: canonical,
        isValid: false,
        isDuplicateInCurrentLine: false,
        validationOutcome: P10TagValidationOutcome.INVALID_DISPOSED,
        reason: 'EPC đã xuất hủy',
        sourceBatchId: null,
        sourceBatchCode: null,
        sourceBatchTagId: null,
        sourceBatchReconciliationRevision: null,
      };
    }
    if (existingProductEpc.lifecycleState === 'IN_TRANSIT') {
      return {
        rawCode: rawValue,
        canonicalEpcCode: canonical,
        isValid: false,
        isDuplicateInCurrentLine: false,
        validationOutcome: P10TagValidationOutcome.INVALID_IN_TRANSIT,
        reason: 'EPC đang vận chuyển',
        sourceBatchId: null,
        sourceBatchCode: null,
        sourceBatchTagId: null,
        sourceBatchReconciliationRevision: null,
      };
    }
    if (existingProductEpc.lifecycleState === 'LOST') {
      return {
        rawCode: rawValue,
        canonicalEpcCode: canonical,
        isValid: false,
        isDuplicateInCurrentLine: false,
        validationOutcome:
          P10TagValidationOutcome.INVALID_LOST_AUTO_FIX_REQUIRED,
        reason: 'Cần xử lý (Mất) — tự động chuyển về Active khi Ghi nhận',
        sourceBatchId: null,
        sourceBatchCode: null,
        sourceBatchTagId: null,
        sourceBatchReconciliationRevision: null,
        requiresAutoFix: true,
        autoFixSourceEpcId: existingProductEpc.id,
      };
    }
    if (existingProductEpc.lifecycleState === 'ACTIVE') {
      if (existingProductEpc.firstReceivingDocumentId) {
        return {
          rawCode: rawValue,
          canonicalEpcCode: canonical,
          isValid: false,
          isDuplicateInCurrentLine: false,
          validationOutcome: P10TagValidationOutcome.INVALID_ALREADY_RECEIVED,
          reason: 'EPC đã được nhập kho trước đó',
          sourceBatchId: null,
          sourceBatchCode: null,
          sourceBatchTagId: null,
          sourceBatchReconciliationRevision: null,
        };
      }
      return {
        rawCode: rawValue,
        canonicalEpcCode: canonical,
        isValid: false,
        isDuplicateInCurrentLine: false,
        validationOutcome: P10TagValidationOutcome.INVALID_ALREADY_MAPPED,
        reason: 'EPC đã gán SKU',
        sourceBatchId: null,
        sourceBatchCode: null,
        sourceBatchTagId: null,
        sourceBatchReconciliationRevision: null,
      };
    }
    return {
      rawCode: rawValue,
      canonicalEpcCode: canonical,
      isValid: false,
      isDuplicateInCurrentLine: false,
      validationOutcome: P10TagValidationOutcome.INVALID_UNSUPPORTED_LIFECYCLE,
      reason: `Trạng thái EPC không hợp lệ (${existingProductEpc.lifecycleState})`,
      sourceBatchId: null,
      sourceBatchCode: null,
      sourceBatchTagId: null,
      sourceBatchReconciliationRevision: null,
    };
  }

  // Check Supplier EPC Batch Master
  const matches = findSupplierBatchMemberships(dataset, canonical);
  if (matches.length === 0) {
    return {
      rawCode: rawValue,
      canonicalEpcCode: canonical,
      isValid: false,
      isDuplicateInCurrentLine: false,
      validationOutcome: P10TagValidationOutcome.INVALID_UNKNOWN_EPC,
      reason: 'Không thuộc lô EPC đã tạo',
      sourceBatchId: null,
      sourceBatchCode: null,
      sourceBatchTagId: null,
      sourceBatchReconciliationRevision: null,
    };
  }

  if (matches.length > 1) {
    return {
      rawCode: rawValue,
      canonicalEpcCode: canonical,
      isValid: false,
      isDuplicateInCurrentLine: false,
      validationOutcome:
        P10TagValidationOutcome.INVALID_AMBIGUOUS_BATCH_MEMBERSHIP,
      reason: 'EPC trùng lặp bất thường giữa nhiều lô NCC',
      sourceBatchId: null,
      sourceBatchCode: null,
      sourceBatchTagId: null,
      sourceBatchReconciliationRevision: null,
    };
  }

  const { batch, membership } = matches[0];
  const liveRevision = getBatchReconciliationRevision(batch);

  if (membership.receiptState === BatchTagReceiptState.CANCELLED_OPERATIONAL) {
    return {
      rawCode: rawValue,
      canonicalEpcCode: canonical,
      isValid: false,
      isDuplicateInCurrentLine: false,
      validationOutcome:
        P10TagValidationOutcome.INVALID_OPERATIONALLY_CANCELLED,
      reason: 'EPC đã hủy vận hành',
      sourceBatchId: batch.id,
      sourceBatchCode: batch.documentCode,
      sourceBatchTagId: membership.tagId,
      sourceBatchReconciliationRevision: liveRevision,
    };
  }

  if (membership.receiptState !== BatchTagReceiptState.RECEIPT_CONFIRMED) {
    return {
      rawCode: rawValue,
      canonicalEpcCode: canonical,
      isValid: false,
      isDuplicateInCurrentLine: false,
      validationOutcome: P10TagValidationOutcome.INVALID_TAG_NOT_RECEIVED,
      reason: 'Chưa xác nhận nhận ở đối soát lô',
      sourceBatchId: batch.id,
      sourceBatchCode: batch.documentCode,
      sourceBatchTagId: membership.tagId,
      sourceBatchReconciliationRevision: liveRevision,
    };
  }

  // FRS Alignment (CONFLICT-03): RECEIPT_CONFIRMED tags from RECONCILING or COMPLETED batches are eligible
  if (
    batch.status !== EpcBatchStatus.COMPLETED &&
    batch.status !== EpcBatchStatus.RECONCILING
  ) {
    return {
      rawCode: rawValue,
      canonicalEpcCode: canonical,
      isValid: false,
      isDuplicateInCurrentLine: false,
      validationOutcome: P10TagValidationOutcome.INVALID_BATCH_NOT_RECONCILED,
      reason: 'Lô EPC chưa bắt đầu đối soát',
      sourceBatchId: batch.id,
      sourceBatchCode: batch.documentCode,
      sourceBatchTagId: membership.tagId,
      sourceBatchReconciliationRevision: liveRevision,
    };
  }

  if (batch.warehouseId !== activeWarehouseId) {
    return {
      rawCode: rawValue,
      canonicalEpcCode: canonical,
      isValid: false,
      isDuplicateInCurrentLine: false,
      validationOutcome: P10TagValidationOutcome.INVALID_OTHER_WAREHOUSE,
      reason: 'Thuộc kho khác',
      sourceBatchId: batch.id,
      sourceBatchCode: batch.documentCode,
      sourceBatchTagId: membership.tagId,
      sourceBatchReconciliationRevision: liveRevision,
    };
  }

  // FINAL-F03: Verify authoritative live batchId and tagId match candidate provenance
  if (
    (expectedSourceBatchId && batch.id !== expectedSourceBatchId) ||
    (expectedSourceBatchTagId && membership.tagId !== expectedSourceBatchTagId)
  ) {
    return {
      rawCode: rawValue,
      canonicalEpcCode: canonical,
      isValid: false,
      isDuplicateInCurrentLine: false,
      validationOutcome: P10TagValidationOutcome.INVALID_TAG_NOT_RECEIVED,
      reason: 'Liên kết thẻ EPC trong lô nguồn đã thay đổi hoặc không còn hợp lệ',
      sourceBatchId: batch.id,
      sourceBatchCode: batch.documentCode,
      sourceBatchTagId: membership.tagId,
      sourceBatchReconciliationRevision: liveRevision,
    };
  }

  return {
    rawCode: rawValue,
    canonicalEpcCode: canonical,
    isValid: true,
    isDuplicateInCurrentLine: false,
    validationOutcome: P10TagValidationOutcome.VALID_ELIGIBLE_SUPPLIER_TAG,
    reason: 'Hợp lệ',
    sourceBatchId: batch.id,
    sourceBatchCode: batch.documentCode,
    sourceBatchTagId: membership.tagId,
    sourceBatchReconciliationRevision: liveRevision,
  };
}

export interface LostAutoFixScanCandidate {
  epcId: string;
  canonicalEpcCode: string;
  rawCode: string;
}

export interface ReceivingScanCaptureEvaluation {
  newAcceptedCandidates: PendingAcceptedEpcCandidate[];
  newInvalidObservations: PendingInvalidEpcObservation[];
  lostAutoFixCandidates: LostAutoFixScanCandidate[];
  coalescedDuplicateCount: number;
  uniqueProcessedCount: number;
}

export type EvaluatedReceivingScanResult = ReceivingScanCaptureEvaluation;

/**
 * Evaluates an entire RFID scan session burst for a target SKU line.
 * - Coalesces repeated hardware reads of the same canonical EPC within the session.
 * - Coalesces tags already accepted on the target SKU line (`coalescedDuplicateCount`).
 * - Separates `LOST` product EPCs into `lostAutoFixCandidates` (`Cần xử lý (Mất)`) so the
 *   scanner can display the 3-tab real-time classification and durably Auto-Fix them at `Ghi nhận`.
 * - Does NOT re-append an unresolved invalid observation if the exact same canonical EPC is
 *   already unresolved on the target SKU line.
 */
export function evaluateReceivingScanCapture(params: {
  dataset: SharedDomainDataset;
  workingReceipt: SupplierReceivingDocument;
  targetLine: SupplierReceivingLine;
  activeWarehouseId: string;
  sessionId: string;
  rawValues: string[];
  nowIso?: string;
}): ReceivingScanCaptureEvaluation {
  const {
    dataset,
    workingReceipt,
    targetLine,
    activeWarehouseId,
    sessionId,
    rawValues,
  } = params;
  const now = params.nowIso ?? new Date().toISOString();

  const seenInSession = new Set<string>();
  const existingUnresolvedInvalids = new Set(
    targetLine.pendingInvalidObservations
      .filter((obs) => !obs.resolved)
      .map((obs) => canonicalizeReceivingEpcCode(obs.canonicalEpcCode))
  );

  const newAcceptedCandidates: PendingAcceptedEpcCandidate[] = [];
  const newInvalidObservations: PendingInvalidEpcObservation[] = [];
  const lostAutoFixCandidates: LostAutoFixScanCandidate[] = [];
  let coalescedDuplicateCount = 0;

  rawValues.forEach((raw, idx) => {
    const canonical = canonicalizeReceivingEpcCode(raw);
    if (!canonical) return;

    if (seenInSession.has(canonical)) {
      coalescedDuplicateCount += 1;
      return;
    }
    seenInSession.add(canonical);

    const single = evaluateSingleReceivingTag({
      dataset,
      workingReceipt,
      targetLine,
      activeWarehouseId,
      rawValue: raw,
    });

    if (single.isDuplicateInCurrentLine) {
      coalescedDuplicateCount += 1;
      return;
    }

    if (
      single.isValid &&
      single.sourceBatchId &&
      single.sourceBatchCode &&
      single.sourceBatchTagId
    ) {
      newAcceptedCandidates.push({
        candidateId: `P10-CAND-${sessionId}-${idx + 1}-${canonical}`,
        canonicalEpcCode: canonical,
        sourceBatchId: single.sourceBatchId,
        sourceBatchCode: single.sourceBatchCode,
        sourceBatchTagId: single.sourceBatchTagId,
        sourceBatchReconciliationRevision:
          single.sourceBatchReconciliationRevision ?? 0,
        assignedLineId: targetLine.lineId,
        assignedSkuId: targetLine.skuId,
        assignedSkuCode: targetLine.skuCode,
        capturedInSessionId: sessionId,
        capturedAt: now,
      });
      return;
    }

    if (single.requiresAutoFix && single.autoFixSourceEpcId) {
      lostAutoFixCandidates.push({
        epcId: single.autoFixSourceEpcId,
        canonicalEpcCode: canonical,
        rawCode: raw,
      });
      return;
    }

    if (existingUnresolvedInvalids.has(canonical)) {
      coalescedDuplicateCount += 1;
      return;
    }

    newInvalidObservations.push({
      observationId: `P10-OBS-${sessionId}-${idx + 1}-${canonical}`,
      rawCode: raw,
      canonicalEpcCode: canonical,
      targetLineId: targetLine.lineId,
      targetSkuId: targetLine.skuId,
      validationOutcome: single.validationOutcome,
      reason: single.reason,
      capturedInSessionId: sessionId,
      capturedAt: now,
      resolved: false,
      resolvedAt: null,
    });
  });

  return {
    newAcceptedCandidates,
    newInvalidObservations,
    lostAutoFixCandidates,
    coalescedDuplicateCount,
    uniqueProcessedCount: seenInSession.size,
  };
}

/**
 * Neutral display helper for raw scanner list rows (Figma 1710:907):
 * - If the tag is already a mapped Product EPC, displays its actual existing SKU truthfully.
 * - If the tag is an unbound supplier batch tag, displays neutral supplier-batch provenance
 *   (`Thẻ từ <Lô XXX> (chưa gán SKU)`) without fabricating SKU assignments before `Ghi nhận`.
 */
export function resolveRawScanDisplayMetadata(
  dataset: SharedDomainDataset,
  rawValue: string
): {
  canonicalEpcCode: string;
  subtitle: string;
} {
  const canonical = canonicalizeReceivingEpcCode(rawValue);
  const existingEpc = dataset.epcs.find(
    (e) => canonicalizeReceivingEpcCode(e.epcCode) === canonical
  );
  if (existingEpc) {
    const sku = dataset.skus.find((s) => s.id === existingEpc.skuId);
    return {
      canonicalEpcCode: canonical,
      subtitle: sku
        ? `${sku.code} • ${sku.name}`
        : `${existingEpc.skuId} • EPC sản phẩm`,
    };
  }

  const batchMatches = findSupplierBatchMemberships(dataset, canonical);
  if (batchMatches.length === 1) {
    return {
      canonicalEpcCode: canonical,
      subtitle: `Thẻ từ ${batchMatches[0].batch.documentCode} (chưa gán SKU)`,
    };
  }

  return {
    canonicalEpcCode: canonical,
    subtitle: 'EPC ngoài danh sách lô NCC',
  };
}
