/**
 * Phase 05B — P8: Supplier EPC Batch Tag Eligibility, Cross-Batch Membership Integrity & Logical Duplicate Validation Policy
 * (Sections XXI & XXII + Phase 05B R1.1 P8-F02).
 *
 * Strictly separate from P7 disposal validator and P1/P2/P3/P5 product validators.
 *
 * Deterministic Precedence:
 * 1. Code format integrity (normalized via trim().toUpperCase())
 * 2. Product EPC Master collision (DISPOSED -> INVALID_DISPOSED; other existing product EPC -> INVALID_PRODUCT_EPC_CONFLICT)
 * 3. Canonical EPC membership uniqueness integrity across ALL batches (same WH & cross-WH + intra-batch duplicates):
 *    - Appears >= 2 times within current batch, OR in current batch AND >= 1 other batch,
 *      OR >= 2 other batches / duplicated inside another batch -> INVALID_MEMBERSHIP_CONFLICT
 *      ("EPC tồn tại trong nhiều lô. Vui lòng kiểm tra dữ liệu lô EPC.")
 * 4. Current batch unique authoritative membership lookup:
 *    - CANCELLED_OPERATIONAL -> INVALID_OPERATIONAL_CANCELLED ("Hủy tác nghiệp")
 *    - RECEIPT_CONFIRMED -> ALREADY_CONFIRMED ("EPC đã xác nhận nhận")
 *    - Already accepted in current session (by tagId OR canonical EPC):
 *      - Routine raw RFID read -> coalesced (not duplicated, not turned into error)
 *      - Explicit logical duplicate (or deliberate QR re-scan) -> INVALID_DUPLICATE_SESSION ("Trùng phiên"), preserving valid candidate
 *    - CREATED -> VALID_CREATED
 *    - CANCELLED_BY_BATCH -> VALID_BATCH_CANCELLED_RECOVERY
 *    - LOST -> VALID_LOST_TAG_RECOVERY
 * 5. Unique foreign batch membership lookup across all other EpcBatchDocuments:
 *    - Already confirmed or different warehouse -> INVALID_EXISTING_OTHER_BATCH ("Tồn tại trong hệ thống (thuộc Lô khác)")
 *    - Same-warehouse unconfirmed other batch -> INVALID_OTHER_BATCH ("Khác lô")
 * 6. Unknown code -> INVALID_UNKNOWN_EPC ("EPC không tồn tại trong lô")
 */

import {
  BATCH_MEMBERSHIP_CONFLICT_ERROR,
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  ExpectedEpcMembership,
  getBatchReconciliationRevision,
  isEpcBatchDocument,
  P8TagValidationOutcome,
} from '../../../domain/models/epcBatch';
import { isProductEpcOperationallyCancelled } from '../../../domain/models/epcLifecycle';
import { SharedDomainDataset } from '../../../domain/models/types';

export interface RawBatchScanInput {
  eventId: string;
  rawValue: string;
  capturedAt: string;
  /**
   * True when the scan represents a deliberate logical duplicate capture
   * (or QR re-scan) rather than a routine repeated RFID hardware frame.
   */
  explicitLogicalDuplicate?: boolean;
}

export interface SessionValidTagCandidate {
  candidateId: string;
  tagId: string;
  canonicalEpcCode: string;
  previousReceiptState: BatchTagReceiptState;
  validationOutcome:
    | P8TagValidationOutcome.VALID_CREATED
    | P8TagValidationOutcome.VALID_BATCH_CANCELLED_RECOVERY
    | P8TagValidationOutcome.VALID_LOST_TAG_RECOVERY;
  capturedAt: string;
}

export interface SessionInvalidTagObservation {
  observationId: string;
  rawCode: string;
  canonicalEpcCode: string;
  validationOutcome: P8TagValidationOutcome;
  reason: string;
  capturedAt: string;
  sourceBatchId?: string | null;
  sourceBatchCode?: string | null;
}

export interface SingleTagEvaluationResult {
  isValid: boolean;
  coalescedRawDuplicate?: boolean;
  tagId?: string;
  canonicalEpcCode: string;
  previousReceiptState?: BatchTagReceiptState;
  validationOutcome: P8TagValidationOutcome;
  reason?: string;
  sourceBatchId?: string | null;
  sourceBatchCode?: string | null;
}

export interface EvaluatedBatchScanSession {
  validCandidates: SessionValidTagCandidate[];
  invalidObservations: SessionInvalidTagObservation[];
  coalescedRawDuplicateCount: number;
  acceptedTagIds: Set<string>;
  sessionObservationCount: number;
  sessionSignature: string;
}

export type BatchMembershipConflictKind =
  | 'INTRA_BATCH_DUPLICATE'
  | 'CROSS_BATCH_SAME_WAREHOUSE'
  | 'CROSS_BATCH_OTHER_WAREHOUSE'
  | 'PRODUCT_EPC_MASTER_CONFLICT';

export interface BatchMembershipIntegrityConflict {
  canonicalEpcCode: string;
  conflictKind: BatchMembershipConflictKind;
  currentBatchTagIds: string[];
  otherBatchIds: string[];
  otherBatchCodes: string[];
  productLifecycleState?: string;
  message: string;
}

export interface BatchMembershipIntegrityReport {
  hasConflicts: boolean;
  conflicts: BatchMembershipIntegrityConflict[];
  conflictingEpcSet: Set<string>;
  intraBatchDuplicateEpcs: string[];
  crossBatchConflictEpcs: string[];
  productConflictEpcs: string[];
  summaryMessage: string | null;
  detailedMessage: string | null;
}

export function normalizeCanonicalBatchEpc(raw: string): string {
  return raw.trim().toUpperCase();
}

/**
 * Evaluates authoritative supplier EPC membership uniqueness for a batch across:
 * 1. Intra-batch duplicate canonical EPCs (including under distinct tagIds)
 * 2. Cross-batch overlapping canonical EPCs (both same-warehouse and different-warehouse)
 * 3. Expected batch EPCs colliding with existing product EPC Master records
 *
 * Strictly read-only: preserves all existing batch memberships and historical records.
 */
export function evaluateBatchMembershipIntegrity(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument | null | undefined
): BatchMembershipIntegrityReport {
  if (!batch) {
    return {
      hasConflicts: false,
      conflicts: [],
      conflictingEpcSet: new Set<string>(),
      intraBatchDuplicateEpcs: [],
      crossBatchConflictEpcs: [],
      productConflictEpcs: [],
      summaryMessage: null,
      detailedMessage: null,
    };
  }

  const currentByCanonical = new Map<string, ExpectedEpcMembership[]>();
  for (const membership of batch.expectedEpcMemberships) {
    const canonical = normalizeCanonicalBatchEpc(membership.canonicalEpcCode);
    if (!canonical) continue;
    const list = currentByCanonical.get(canonical);
    if (list) {
      list.push(membership);
    } else {
      currentByCanonical.set(canonical, [membership]);
    }
  }

  const otherBatchesByCanonical = new Map<
    string,
    Array<{
      batchId: string;
      batchCode: string;
      warehouseId: string;
    }>
  >();

  for (const candidateBatch of dataset.epcBatches) {
    if (!isEpcBatchDocument(candidateBatch) || candidateBatch.id === batch.id) {
      continue;
    }
    const seenInOther = new Set<string>();
    for (const membership of candidateBatch.expectedEpcMemberships) {
      const canonical = normalizeCanonicalBatchEpc(membership.canonicalEpcCode);
      if (!canonical || seenInOther.has(canonical)) continue;
      seenInOther.add(canonical);
      const list = otherBatchesByCanonical.get(canonical);
      const entry = {
        batchId: candidateBatch.id,
        batchCode: candidateBatch.documentCode,
        warehouseId: candidateBatch.warehouseId,
      };
      if (list) {
        list.push(entry);
      } else {
        otherBatchesByCanonical.set(canonical, [entry]);
      }
    }
  }

  const productsByCanonical = new Map<
    string,
    Array<SharedDomainDataset['epcs'][number]>
  >();
  for (const productEpc of dataset.epcs) {
    const canonical = normalizeCanonicalBatchEpc(productEpc.epcCode);
    if (!canonical) continue;
    const list = productsByCanonical.get(canonical);
    if (list) {
      list.push(productEpc);
    } else {
      productsByCanonical.set(canonical, [productEpc]);
    }
  }

  const conflicts: BatchMembershipIntegrityConflict[] = [];
  const conflictingEpcSet = new Set<string>();
  const intraBatchSet = new Set<string>();
  const crossBatchSet = new Set<string>();
  const productConflictSet = new Set<string>();

  const sortedCanonicals = [...currentByCanonical.keys()].sort();
  for (const canonical of sortedCanonicals) {
    const currentEntries = currentByCanonical.get(canonical) ?? [];
    const currentTagIds = currentEntries.map((m) => m.tagId);
    const otherEntries = otherBatchesByCanonical.get(canonical) ?? [];

    if (currentEntries.length > 1) {
      conflictingEpcSet.add(canonical);
      intraBatchSet.add(canonical);
      conflicts.push({
        canonicalEpcCode: canonical,
        conflictKind: 'INTRA_BATCH_DUPLICATE',
        currentBatchTagIds: currentTagIds,
        otherBatchIds: [],
        otherBatchCodes: [],
        message: `${canonical} bị trùng lặp ${currentEntries.length} dòng trong ${batch.documentCode}.`,
      });
    }

    if (otherEntries.length > 0) {
      conflictingEpcSet.add(canonical);
      crossBatchSet.add(canonical);
      const sameWh = otherEntries.filter(
        (e) => e.warehouseId === batch.warehouseId
      );
      const diffWh = otherEntries.filter(
        (e) => e.warehouseId !== batch.warehouseId
      );

      if (sameWh.length > 0) {
        conflicts.push({
          canonicalEpcCode: canonical,
          conflictKind: 'CROSS_BATCH_SAME_WAREHOUSE',
          currentBatchTagIds: currentTagIds,
          otherBatchIds: sameWh.map((e) => e.batchId),
          otherBatchCodes: sameWh.map((e) => e.batchCode),
          message: `${canonical} tồn tại đồng thời trong ${batch.documentCode} và ${sameWh.map((e) => e.batchCode).join(', ')}.`,
        });
      }
      if (diffWh.length > 0) {
        conflicts.push({
          canonicalEpcCode: canonical,
          conflictKind: 'CROSS_BATCH_OTHER_WAREHOUSE',
          currentBatchTagIds: currentTagIds,
          otherBatchIds: diffWh.map((e) => e.batchId),
          otherBatchCodes: diffWh.map((e) => e.batchCode),
          message: `${canonical} tồn tại đồng thời trong ${batch.documentCode} và lô khác kho (${diffWh.map((e) => `${e.batchCode} [${e.warehouseId}]`).join(', ')}).`,
        });
      }
    }

    const productMatches = productsByCanonical.get(canonical) ?? [];
    if (productMatches.length > 0) {
      const isLegitimateSameBatchLinkage =
        productMatches.length === 1 &&
        currentEntries.length === 1 &&
        otherEntries.length === 0 &&
        productMatches[0].sourceBatchId === batch.id &&
        productMatches[0].sourceBatchTagId === currentEntries[0].tagId;

      if (!isLegitimateSameBatchLinkage) {
        const productState = productMatches[0].lifecycleState;
        conflictingEpcSet.add(canonical);
        productConflictSet.add(canonical);
        conflicts.push({
          canonicalEpcCode: canonical,
          conflictKind: 'PRODUCT_EPC_MASTER_CONFLICT',
          currentBatchTagIds: currentTagIds,
          otherBatchIds: [],
          otherBatchCodes: [],
          productLifecycleState: productState,
          message: `${canonical} trùng với EPC sản phẩm hiện có (${productState}).`,
        });
      }
    }
  }

  const hasConflicts = conflicts.length > 0;
  const summaryMessage = hasConflicts ? BATCH_MEMBERSHIP_CONFLICT_ERROR : null;
  const detailedMessage = hasConflicts
    ? `${BATCH_MEMBERSHIP_CONFLICT_ERROR} (${[...conflictingEpcSet].join(', ')})`
    : null;

  return {
    hasConflicts,
    conflicts,
    conflictingEpcSet,
    intraBatchDuplicateEpcs: [...intraBatchSet].sort(),
    crossBatchConflictEpcs: [...crossBatchSet].sort(),
    productConflictEpcs: [...productConflictSet].sort(),
    summaryMessage,
    detailedMessage,
  };
}

export function evaluateSingleBatchTag(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument,
  rawCode: string,
  options?: {
    scanMethod?: BatchScanMethod;
    sessionAcceptedTagIds?: ReadonlySet<string>;
    sessionAcceptedCanonicalEpcs?: ReadonlySet<string>;
    explicitLogicalDuplicate?: boolean;
  }
): SingleTagEvaluationResult {
  const canonical = normalizeCanonicalBatchEpc(rawCode);
  if (!canonical) {
    return {
      isValid: false,
      canonicalEpcCode: '',
      validationOutcome: P8TagValidationOutcome.INVALID_UNKNOWN_EPC,
      reason: 'Mã EPC không hợp lệ',
    };
  }

  // 1. Canonical product EPC Master collision guard (Section VIII & XXI CASE J)
  // Exception (Phase 06 P10 canonical linkage): when a single non-disposed product EPC is
  // canonically linked to this exact batch tag (sourceBatchId + sourceBatchTagId), fall through
  // to membership checks so reopened batches recognize confirmed linked tags cleanly while
  // still enforcing DISPOSED terminal protection and intra-/cross-batch uniqueness.
  const productMatches = dataset.epcs.filter(
    (e) => normalizeCanonicalBatchEpc(e.epcCode) === canonical
  );
  if (productMatches.length > 0) {
    if (
      productMatches.some((e) =>
        isProductEpcOperationallyCancelled(e.lifecycleState)
      )
    ) {
      return {
        isValid: false,
        canonicalEpcCode: canonical,
        validationOutcome: P8TagValidationOutcome.INVALID_DISPOSED,
        reason: 'EPC đã xuất hủy',
      };
    }

    const currentMatchesForLinkCheck = batch.expectedEpcMemberships.filter(
      (m) => normalizeCanonicalBatchEpc(m.canonicalEpcCode) === canonical
    );
    const isLegitimateSameBatchLinkage =
      productMatches.length === 1 &&
      currentMatchesForLinkCheck.length === 1 &&
      productMatches[0].sourceBatchId === batch.id &&
      productMatches[0].sourceBatchTagId === currentMatchesForLinkCheck[0].tagId;

    if (!isLegitimateSameBatchLinkage) {
      return {
        isValid: false,
        canonicalEpcCode: canonical,
        validationOutcome: P8TagValidationOutcome.INVALID_PRODUCT_EPC_CONFLICT,
        reason: 'EPC đã tồn tại trong tồn kho sản phẩm',
      };
    }
  }

  // 2. Canonical EPC membership uniqueness across current & all other batches (P8-F02)
  // Never rely on tagId alone; detect intra-batch and cross-batch overlap BEFORE accepting.
  const currentMatches = batch.expectedEpcMemberships.filter(
    (m) => normalizeCanonicalBatchEpc(m.canonicalEpcCode) === canonical
  );

  const otherBatches = dataset.epcBatches
    .filter(isEpcBatchDocument)
    .filter((b) => b.id !== batch.id);

  const otherBatchesMatching = otherBatches
    .map((otherBatch) => ({
      otherBatch,
      matches: otherBatch.expectedEpcMemberships.filter(
        (m) => normalizeCanonicalBatchEpc(m.canonicalEpcCode) === canonical
      ),
    }))
    .filter((entry) => entry.matches.length > 0);

  const hasIntraBatchDuplicate = currentMatches.length > 1;
  const hasCurrentAndOtherOverlap =
    currentMatches.length >= 1 && otherBatchesMatching.length >= 1;
  const hasMultiOtherBatchConflict =
    currentMatches.length === 0 &&
    (otherBatchesMatching.length > 1 ||
      (otherBatchesMatching.length === 1 &&
        otherBatchesMatching[0].matches.length > 1));

  if (
    hasIntraBatchDuplicate ||
    hasCurrentAndOtherOverlap ||
    hasMultiOtherBatchConflict
  ) {
    const primaryOther = otherBatchesMatching[0];
    return {
      isValid: false,
      tagId: currentMatches[0]?.tagId ?? primaryOther?.matches[0]?.tagId,
      canonicalEpcCode: canonical,
      validationOutcome: P8TagValidationOutcome.INVALID_MEMBERSHIP_CONFLICT,
      reason: BATCH_MEMBERSHIP_CONFLICT_ERROR,
      sourceBatchId: primaryOther?.otherBatch.id ?? null,
      sourceBatchCode: primaryOther?.otherBatch.documentCode ?? null,
    };
  }

  // 3. Single authoritative current batch membership lookup
  const currentMembership = currentMatches[0];

  if (currentMembership) {
    // Operational cancellation is strictly invalid (CASE D)
    if (
      currentMembership.receiptState ===
      BatchTagReceiptState.CANCELLED_OPERATIONAL
    ) {
      return {
        isValid: false,
        tagId: currentMembership.tagId,
        canonicalEpcCode: currentMembership.canonicalEpcCode,
        previousReceiptState: currentMembership.receiptState,
        validationOutcome: P8TagValidationOutcome.INVALID_OPERATIONAL_CANCELLED,
        reason: 'Hủy tác nghiệp',
      };
    }

    // Previously confirmed in same batch (CASE H — coherent removable invalid observation, zero double-counting)
    if (
      currentMembership.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
    ) {
      return {
        isValid: false,
        tagId: currentMembership.tagId,
        canonicalEpcCode: currentMembership.canonicalEpcCode,
        previousReceiptState: currentMembership.receiptState,
        validationOutcome: P8TagValidationOutcome.ALREADY_CONFIRMED,
        reason: 'EPC đã xác nhận nhận',
      };
    }

    // Already accepted in this active session (Section XXII: raw repeat vs explicit logical duplicate)
    const alreadyAcceptedInSession =
      Boolean(options?.sessionAcceptedTagIds?.has(currentMembership.tagId)) ||
      Boolean(options?.sessionAcceptedCanonicalEpcs?.has(canonical));

    if (alreadyAcceptedInSession) {
      const isDeliberateLogicalDuplicate =
        Boolean(options?.explicitLogicalDuplicate) ||
        options?.scanMethod === BatchScanMethod.QR;

      if (!isDeliberateLogicalDuplicate) {
        return {
          isValid: false,
          coalescedRawDuplicate: true,
          tagId: currentMembership.tagId,
          canonicalEpcCode: currentMembership.canonicalEpcCode,
          previousReceiptState: currentMembership.receiptState,
          validationOutcome: P8TagValidationOutcome.INVALID_DUPLICATE_SESSION,
          reason: 'Trùng phiên',
        };
      }

      return {
        isValid: false,
        tagId: currentMembership.tagId,
        canonicalEpcCode: currentMembership.canonicalEpcCode,
        previousReceiptState: currentMembership.receiptState,
        validationOutcome: P8TagValidationOutcome.INVALID_DUPLICATE_SESSION,
        reason: 'Trùng phiên',
      };
    }

    // Eligible states: CREATED (CASE A), CANCELLED_BY_BATCH (CASE B), LOST (CASE C)
    if (currentMembership.receiptState === BatchTagReceiptState.CREATED) {
      return {
        isValid: true,
        tagId: currentMembership.tagId,
        canonicalEpcCode: currentMembership.canonicalEpcCode,
        previousReceiptState: currentMembership.receiptState,
        validationOutcome: P8TagValidationOutcome.VALID_CREATED,
      };
    }

    if (
      currentMembership.receiptState === BatchTagReceiptState.CANCELLED_BY_BATCH
    ) {
      return {
        isValid: true,
        tagId: currentMembership.tagId,
        canonicalEpcCode: currentMembership.canonicalEpcCode,
        previousReceiptState: currentMembership.receiptState,
        validationOutcome:
          P8TagValidationOutcome.VALID_BATCH_CANCELLED_RECOVERY,
      };
    }

    if (currentMembership.receiptState === BatchTagReceiptState.LOST) {
      return {
        isValid: true,
        tagId: currentMembership.tagId,
        canonicalEpcCode: currentMembership.canonicalEpcCode,
        previousReceiptState: currentMembership.receiptState,
        validationOutcome: P8TagValidationOutcome.VALID_LOST_TAG_RECOVERY,
      };
    }

    return {
      isValid: false,
      tagId: currentMembership.tagId,
      canonicalEpcCode: currentMembership.canonicalEpcCode,
      previousReceiptState: currentMembership.receiptState,
      validationOutcome: P8TagValidationOutcome.INVALID_UNRESOLVED,
      reason: 'Trạng thái EPC không được hỗ trợ đối soát',
    };
  }

  // 4. Unique foreign-batch ownership (CASES E & F)
  if (otherBatchesMatching.length === 1) {
    const { otherBatch, matches } = otherBatchesMatching[0];
    const foreignMatch = matches[0];
    const isEstablishedSystemOwnership =
      foreignMatch.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED ||
      otherBatch.warehouseId !== batch.warehouseId;

    if (isEstablishedSystemOwnership) {
      return {
        isValid: false,
        tagId: foreignMatch.tagId,
        canonicalEpcCode: foreignMatch.canonicalEpcCode,
        validationOutcome: P8TagValidationOutcome.INVALID_EXISTING_OTHER_BATCH,
        reason: 'Tồn tại trong hệ thống (thuộc Lô khác)',
        sourceBatchId: otherBatch.id,
        sourceBatchCode: otherBatch.documentCode,
      };
    }

    return {
      isValid: false,
      tagId: foreignMatch.tagId,
      canonicalEpcCode: foreignMatch.canonicalEpcCode,
      validationOutcome: P8TagValidationOutcome.INVALID_OTHER_BATCH,
      reason: 'Khác lô',
      sourceBatchId: otherBatch.id,
      sourceBatchCode: otherBatch.documentCode,
    };
  }

  // 5. Unknown EPC (CASE I)
  return {
    isValid: false,
    canonicalEpcCode: canonical,
    validationOutcome: P8TagValidationOutcome.INVALID_UNKNOWN_EPC,
    reason: 'EPC không tồn tại trong lô',
  };
}

/**
 * Computes a comprehensive deterministic signature for a reviewed scan session payload
 * (P8-F01), binding:
 * - Batch identity, warehouse, and lifecycle status
 * - Session identity (sessionId + scanMethod)
 * - Live cross-batch / intra-batch / product EPC membership integrity state
 * - Live revalidated outcomes for every reviewed valid candidate
 * - Live revalidated outcomes for every reviewed invalid observation
 */
export function buildBatchSessionReviewSignature(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument,
  sessionId: string,
  scanMethod: BatchScanMethod,
  validCandidates: readonly SessionValidTagCandidate[],
  invalidObservations: readonly SessionInvalidTagObservation[]
): string {
  const integrityReport = evaluateBatchMembershipIntegrity(dataset, batch);
  const integrityKey = `HAS_CONFLICT=${integrityReport.hasConflicts}|EPCS=${[
    ...integrityReport.conflictingEpcSet,
  ]
    .sort()
    .join(',')}|DETAILS=${integrityReport.conflicts
    .map(
      (c) =>
        `${c.canonicalEpcCode}:${c.conflictKind}:${c.otherBatchIds.join(',')}:${c.currentBatchTagIds.join(',')}`
    )
    .sort()
    .join(';')}`;

  const validTagIdSet = new Set(validCandidates.map((c) => c.tagId));
  const validCanonicalSet = new Set(
    validCandidates.map((c) => normalizeCanonicalBatchEpc(c.canonicalEpcCode))
  );

  const validParts = validCandidates
    .map((c) => {
      const normalizedEpc = normalizeCanonicalBatchEpc(c.canonicalEpcCode);
      const liveMember = batch.expectedEpcMemberships.find(
        (m) =>
          m.tagId === c.tagId &&
          normalizeCanonicalBatchEpc(m.canonicalEpcCode) === normalizedEpc
      );
      const liveEval = evaluateSingleBatchTag(
        dataset,
        batch,
        c.canonicalEpcCode,
        { scanMethod }
      );
      const liveOutcomeKey = liveEval.isValid
        ? liveEval.validationOutcome
        : `REJECTED_${liveEval.validationOutcome}`;

      return `V:${c.candidateId}:${c.tagId}:${normalizedEpc}:${c.previousReceiptState}:${c.validationOutcome}:${liveMember?.receiptState ?? 'MISSING'}:${liveOutcomeKey}`;
    })
    .sort()
    .join(';');

  const invalidParts = invalidObservations
    .map((o) => {
      const normalizedEpc = normalizeCanonicalBatchEpc(o.canonicalEpcCode);
      const liveObsEval = evaluateSingleBatchTag(
        dataset,
        batch,
        o.rawCode || o.canonicalEpcCode,
        {
          scanMethod,
          sessionAcceptedTagIds: validTagIdSet,
          sessionAcceptedCanonicalEpcs: validCanonicalSet,
          explicitLogicalDuplicate:
            o.validationOutcome === P8TagValidationOutcome.INVALID_DUPLICATE_SESSION,
        }
      );

      return `I:${o.observationId}:${normalizedEpc}:${o.validationOutcome}:${o.reason}:${o.sourceBatchId ?? 'NONE'}:${liveObsEval.validationOutcome}:${liveObsEval.sourceBatchId ?? 'NONE'}`;
    })
    .sort()
    .join(';');

  const revision = getBatchReconciliationRevision(batch);

  return [
    `BATCH:${batch.id}|${batch.documentCode}|WH:${batch.warehouseId}|STATUS:${batch.status}|REV:${revision}`,
    `SESSION:${sessionId}|METHOD:${scanMethod}`,
    `INTEGRITY:${integrityKey}`,
    `VALID(${validCandidates.length}):${validParts}`,
    `INVALID(${invalidObservations.length}):${invalidParts}`,
  ].join('||');
}

/**
 * Evaluates an ordered list of raw captured scan events for a single P8 reconciliation session
 * (RFID or QR) without mutating any domain data.
 */
export function evaluateBatchScanSession(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument,
  sessionId: string,
  scanMethod: BatchScanMethod,
  rawEvents: readonly RawBatchScanInput[]
): EvaluatedBatchScanSession {
  const validCandidates: SessionValidTagCandidate[] = [];
  const invalidObservations: SessionInvalidTagObservation[] = [];
  const acceptedTagIds = new Set<string>();
  const acceptedCanonicalEpcs = new Set<string>();
  const seenNonDuplicateInvalidKeys = new Set<string>();
  let coalescedRawDuplicateCount = 0;

  rawEvents.forEach((evt, idx) => {
    const res = evaluateSingleBatchTag(dataset, batch, evt.rawValue, {
      scanMethod,
      sessionAcceptedTagIds: acceptedTagIds,
      sessionAcceptedCanonicalEpcs: acceptedCanonicalEpcs,
      explicitLogicalDuplicate: evt.explicitLogicalDuplicate,
    });

    if (res.coalescedRawDuplicate) {
      coalescedRawDuplicateCount += 1;
      return;
    }

    if (res.isValid && res.tagId && res.previousReceiptState) {
      const normalizedEpc = normalizeCanonicalBatchEpc(res.canonicalEpcCode);
      acceptedTagIds.add(res.tagId);
      acceptedCanonicalEpcs.add(normalizedEpc);
      validCandidates.push({
        candidateId: `CAND-${sessionId}-${res.tagId}`,
        tagId: res.tagId,
        canonicalEpcCode: res.canonicalEpcCode,
        previousReceiptState: res.previousReceiptState,
        validationOutcome: res.validationOutcome as
          | P8TagValidationOutcome.VALID_CREATED
          | P8TagValidationOutcome.VALID_BATCH_CANCELLED_RECOVERY
          | P8TagValidationOutcome.VALID_LOST_TAG_RECOVERY,
        capturedAt: evt.capturedAt,
      });
      return;
    }

    // Coalesce repeated routine hardware reads of the SAME invalid EPC in RFID mode
    // unless explicitly flagged as a logical duplicate or QR capture
    const isDuplicateOutcome =
      res.validationOutcome === P8TagValidationOutcome.INVALID_DUPLICATE_SESSION;
    const dedupeKey = `${res.canonicalEpcCode}::${res.validationOutcome}`;
    if (
      !isDuplicateOutcome &&
      !evt.explicitLogicalDuplicate &&
      scanMethod === BatchScanMethod.RFID &&
      seenNonDuplicateInvalidKeys.has(dedupeKey)
    ) {
      coalescedRawDuplicateCount += 1;
      return;
    }
    seenNonDuplicateInvalidKeys.add(dedupeKey);

    invalidObservations.push({
      observationId: `OBS-${sessionId}-${idx + 1}`,
      rawCode: evt.rawValue,
      canonicalEpcCode: res.canonicalEpcCode || evt.rawValue.trim(),
      validationOutcome: res.validationOutcome,
      reason: res.reason ?? 'EPC không hợp lệ',
      capturedAt: evt.capturedAt,
      sourceBatchId: res.sourceBatchId ?? null,
      sourceBatchCode: res.sourceBatchCode ?? null,
    });
  });

  const sessionSignature = buildBatchSessionReviewSignature(
    dataset,
    batch,
    sessionId,
    scanMethod,
    validCandidates,
    invalidObservations
  );

  return {
    validCandidates,
    invalidObservations,
    coalescedRawDuplicateCount,
    acceptedTagIds,
    sessionObservationCount: validCandidates.length + invalidObservations.length,
    sessionSignature,
  };
}
