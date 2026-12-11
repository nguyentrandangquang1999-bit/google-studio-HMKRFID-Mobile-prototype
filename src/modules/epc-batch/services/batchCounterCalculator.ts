/**
 * Phase 05B — P8: Authoritative Counter, Progress & Completion Cancellation Plan Calculator
 * (Sections XXIII & XXXIII).
 *
 * Invariants:
 * - E = immutable expected batch membership set (expectedCount = |E|)
 * - C = persisted unique confirmed membership set (confirmedCount = |C|)
 * - UnscannedCount = |E \ C| (NEVER reduced by invalid observations!)
 * - InvalidCount = unresolved recorded invalid observation count
 * - CancellableSet = { m in E | m.receiptState === CREATED } (strictly unconfirmed CREATED tags only)
 */

import {
  BatchTagReceiptState,
  EpcBatchDocument,
  ExpectedEpcMembership,
  RecordedBatchInvalidObservation,
} from '../../../domain/models/epcBatch';
import { normalizeCanonicalBatchEpc } from './batchTagEligibilityPolicy';

export interface BatchPersistedCounters {
  expectedCount: number;
  confirmedCount: number;
  unscannedCount: number;
  unresolvedInvalidCount: number;
  progressRatio: number;
  progressPercent: number;
  confirmedMemberships: ExpectedEpcMembership[];
  unscannedMemberships: ExpectedEpcMembership[];
  unresolvedInvalidObservations: RecordedBatchInvalidObservation[];
}

export interface BatchScannerProjectedCounters {
  expectedCount: number;
  persistedConfirmedCount: number;
  sessionNewValidCount: number;
  sessionInvalidCount: number;
  sessionObservationCount: number;
  projectedConfirmedCount: number;
  pendingUnscannedCount: number;
  projectedProgressPercent: number;
  pendingUnscannedMemberships: ExpectedEpcMembership[];
}

export interface BatchCancellationPlan {
  expectedCount: number;
  confirmedCount: number;
  unreceivedCount: number;
  newlyCancellableCount: number;
  completionKind: 'FULL' | 'PARTIAL';
  requiresPartialConfirmation: boolean;
  confirmedMemberships: ExpectedEpcMembership[];
  unreceivedMemberships: ExpectedEpcMembership[];
  newlyCancellableMemberships: ExpectedEpcMembership[];
  preservedNonCancellableMemberships: ExpectedEpcMembership[];
}

export function calculateBatchPersistedCounters(
  batch: EpcBatchDocument
): BatchPersistedCounters {
  const seenExpectedIds = new Set<string>();
  const uniqueExpected: ExpectedEpcMembership[] = [];

  for (const membership of batch.expectedEpcMemberships) {
    if (!seenExpectedIds.has(membership.tagId)) {
      seenExpectedIds.add(membership.tagId);
      uniqueExpected.push(membership);
    }
  }

  const seenConfirmedCanonicals = new Set<string>();
  const confirmedMemberships: ExpectedEpcMembership[] = [];
  const unscannedMemberships: ExpectedEpcMembership[] = [];

  for (const membership of uniqueExpected) {
    const canonical = normalizeCanonicalBatchEpc(membership.canonicalEpcCode);
    if (membership.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED) {
      if (!seenConfirmedCanonicals.has(canonical)) {
        seenConfirmedCanonicals.add(canonical);
        confirmedMemberships.push(membership);
      }
    } else {
      unscannedMemberships.push(membership);
    }
  }

  const unresolvedInvalidObservations = batch.recordedInvalidResults.filter(
    (obs) => !obs.resolved
  );

  const expectedCount = uniqueExpected.length;
  const confirmedCount = confirmedMemberships.length;
  const unscannedCount = Math.max(0, expectedCount - confirmedCount);
  const progressRatio = expectedCount > 0 ? confirmedCount / expectedCount : 0;

  return {
    expectedCount,
    confirmedCount,
    unscannedCount,
    unresolvedInvalidCount: unresolvedInvalidObservations.length,
    progressRatio,
    progressPercent: Math.round(progressRatio * 100),
    confirmedMemberships,
    unscannedMemberships,
    unresolvedInvalidObservations,
  };
}

export function calculateBatchScannerProjectedCounters(
  batch: EpcBatchDocument,
  sessionAcceptedTagIds: ReadonlySet<string>,
  sessionInvalidCount: number
): BatchScannerProjectedCounters {
  const persisted = calculateBatchPersistedCounters(batch);
  const persistedConfirmedIds = new Set(
    persisted.confirmedMemberships.map((m) => m.tagId)
  );
  const persistedConfirmedCanonicals = new Set(
    persisted.confirmedMemberships.map((m) =>
      normalizeCanonicalBatchEpc(m.canonicalEpcCode)
    )
  );

  // Only count truly new unique expected memberships not already confirmed
  const newUniqueAcceptedIds = new Set<string>();
  const newUniqueAcceptedCanonicals = new Set<string>();
  for (const membership of persisted.unscannedMemberships) {
    const canonical = normalizeCanonicalBatchEpc(membership.canonicalEpcCode);
    if (
      sessionAcceptedTagIds.has(membership.tagId) &&
      !persistedConfirmedIds.has(membership.tagId) &&
      !persistedConfirmedCanonicals.has(canonical) &&
      !newUniqueAcceptedCanonicals.has(canonical)
    ) {
      newUniqueAcceptedIds.add(membership.tagId);
      newUniqueAcceptedCanonicals.add(canonical);
    }
  }

  const pendingUnscannedMemberships = persisted.unscannedMemberships.filter(
    (m) => !newUniqueAcceptedIds.has(m.tagId)
  );

  const sessionNewValidCount = newUniqueAcceptedIds.size;
  const projectedConfirmedCount =
    persisted.confirmedCount + sessionNewValidCount;
  const pendingUnscannedCount =
    persisted.expectedCount - projectedConfirmedCount;
  const projectedRatio =
    persisted.expectedCount > 0
      ? projectedConfirmedCount / persisted.expectedCount
      : 0;

  return {
    expectedCount: persisted.expectedCount,
    persistedConfirmedCount: persisted.confirmedCount,
    sessionNewValidCount,
    sessionInvalidCount,
    sessionObservationCount: sessionNewValidCount + sessionInvalidCount,
    projectedConfirmedCount,
    pendingUnscannedCount,
    projectedProgressPercent: Math.round(projectedRatio * 100),
    pendingUnscannedMemberships,
  };
}

/**
 * Computes the exact completion cancellation plan (Section XXXIII):
 * ONLY unconfirmed expected tags currently in CREATED state are newly cancelled to CANCELLED_BY_BATCH.
 * Previously CANCELLED_BY_BATCH, LOST, and CANCELLED_OPERATIONAL tags are strictly preserved.
 */
export function computeBatchCancellationPlan(
  batch: EpcBatchDocument
): BatchCancellationPlan {
  const persisted = calculateBatchPersistedCounters(batch);
  const unreceivedMemberships = persisted.unscannedMemberships;

  const newlyCancellableMemberships = unreceivedMemberships.filter(
    (m) => m.receiptState === BatchTagReceiptState.CREATED
  );
  const preservedNonCancellableMemberships = unreceivedMemberships.filter(
    (m) => m.receiptState !== BatchTagReceiptState.CREATED
  );

  const unreceivedCount = unreceivedMemberships.length;

  return {
    expectedCount: persisted.expectedCount,
    confirmedCount: persisted.confirmedCount,
    unreceivedCount,
    newlyCancellableCount: newlyCancellableMemberships.length,
    completionKind: unreceivedCount === 0 ? 'FULL' : 'PARTIAL',
    requiresPartialConfirmation: unreceivedCount > 0,
    confirmedMemberships: persisted.confirmedMemberships,
    unreceivedMemberships,
    newlyCancellableMemberships,
    preservedNonCancellableMemberships,
  };
}
