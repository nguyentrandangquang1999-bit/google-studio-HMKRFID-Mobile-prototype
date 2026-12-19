import {
  CrossLocationConflict,
  SnapshotIntegrityIssue,
  StocktakeCorrectionIntent,
  StocktakeCorrectionIntentDisposition,
  StocktakeCorrectionIntentType,
  StocktakeDocument,
  StocktakeDocumentSummary,
  StocktakeLocationAnalysis,
  StocktakeLocationEntry,
  StocktakeLocationProgressStatus,
  StocktakeLocationSummaryBreakdown,
  StocktakeSkuAnalysisGroup,
  StocktakeStatus,
} from '../../../domain/models/stocktake';
import { SharedDomainDataset } from '../../../domain/models/types';
import { revalidateLocationAnalysisAgainstCurrentDomain } from './stocktakeDiscrepancyAnalyzer';

export interface GuardEvaluationResult {
  allowed: boolean;
  reason?: string;
  /** P5-F03: True when all scanned EPCs were invalid and removed, requiring explicit user confirmation */
  requiresEmptyAfterInvalidConfirmation?: boolean;
  /** P5-F01: Blocking accepted-observation inconsistencies requiring review or rescan */
  blockingInconsistencies?: string[];
  /** P5-F04: Snapshot integrity issues blocking confirmation or completion */
  snapshotIntegrityIssues?: SnapshotIntegrityIssue[];
  /** P5-F01B: Post-observation state changes invalidating original observation/correction and requiring review or rescan */
  postObservationReviewWarnings?: string[];
}

export interface ExactEpcSetClassification {
  expectedIds: string[];
  actualIds: string[];
  missingIds: string[];
  excessIds: string[];
  isEmpty: boolean;
  isMatched: boolean;
  isShortage: boolean;
  isExcess: boolean;
}

/**
 * Authoritative Exact EPC Set Comparison per canonical SKU (Phase 08 Refinement #12 REQ-07).
 * - Never classifies a SKU as `Đủ` (`isMatched`) by quantity equality alone.
 * - Never classifies an empty-both-sets phantom SKU (`∅` vs `∅`) as `Đủ`.
 * - A SKU with BOTH missing and excess EPCs (`{A,B}` vs `{A,C}`) is classified as BOTH
 *   `isShortage = true` AND `isExcess = true` (`isMatched = false`).
 */
export function classifySkuByExactEpcSets(
  expectedEpcIds: Iterable<string>,
  actualEpcIds: Iterable<string>
): ExactEpcSetClassification {
  const expectedSet = new Set<string>();
  for (const id of expectedEpcIds) {
    if (id) expectedSet.add(id);
  }
  const actualSet = new Set<string>();
  for (const id of actualEpcIds) {
    if (id) actualSet.add(id);
  }

  const missingIds: string[] = [];
  for (const id of expectedSet) {
    if (!actualSet.has(id)) {
      missingIds.push(id);
    }
  }

  const excessIds: string[] = [];
  for (const id of actualSet) {
    if (!expectedSet.has(id)) {
      excessIds.push(id);
    }
  }

  const isEmpty = expectedSet.size === 0 && actualSet.size === 0;
  const isShortage = missingIds.length > 0;
  const isExcess = excessIds.length > 0;
  const isMatched = !isEmpty && !isShortage && !isExcess;

  return {
    expectedIds: Array.from(expectedSet),
    actualIds: Array.from(actualSet),
    missingIds,
    excessIds,
    isEmpty,
    isMatched,
    isShortage,
    isExcess,
  };
}

export function classifyStocktakeSkuGroup(
  group: StocktakeSkuAnalysisGroup
): ExactEpcSetClassification {
  const expectedIds = group.expectedEpcs.map((e) => e.epcId);
  const actualIds = group.validObservedEpcs
    .map((o) => o.epcId)
    .filter((id): id is string => Boolean(id));
  return classifySkuByExactEpcSets(expectedIds, actualIds);
}

/**
 * Derives canonical Đủ / Thiếu / Dư SKU lists for a location summary breakdown,
 * transparently supporting both Refinement #12 summaries and legacy persisted summaries.
 */
export function deriveBreakdownTabGroups(
  breakdown: StocktakeLocationSummaryBreakdown
): {
  matchedGroups: StocktakeSkuAnalysisGroup[];
  shortageGroups: StocktakeSkuAnalysisGroup[];
  excessGroups: StocktakeSkuAnalysisGroup[];
} {
  if (
    Array.isArray(breakdown.shortageGroups) &&
    Array.isArray(breakdown.excessGroups)
  ) {
    return {
      matchedGroups: breakdown.matchedGroups,
      shortageGroups: breakdown.shortageGroups,
      excessGroups: breakdown.excessGroups,
    };
  }

  const allGroups = [...breakdown.matchedGroups, ...breakdown.discrepancyGroups];
  const matchedGroups: StocktakeSkuAnalysisGroup[] = [];
  const shortageGroups: StocktakeSkuAnalysisGroup[] = [];
  const excessGroups: StocktakeSkuAnalysisGroup[] = [];

  for (const group of allGroups) {
    const cls = classifyStocktakeSkuGroup(group);
    if (cls.isEmpty) continue;
    if (cls.isMatched && group.invalidObservedEpcs.length === 0) {
      matchedGroups.push(group);
    }
    if (cls.isShortage) {
      shortageGroups.push(group);
    }
    if (cls.isExcess) {
      excessGroups.push(group);
    }
  }

  return { matchedGroups, shortageGroups, excessGroups };
}

/**
 * Reconciles all confirmed locations (plus an optional working candidate override) across a
 * multi-location stocktake document (Sections XXXVII, XXXIX, XLII):
 *
 * 1. Detects duplicate physical observations of the SAME EPC across >= 2 locations
 *    (CrossLocationConflict -> blocks completion until resolved by rescan).
 * 2. Links misplaced EPCs (missing at Location A, accepted excess at Location B):
 *    - Counts as ONE unique discrepant EPC in whole-document Chênh lệch counter.
 *    - Generates ONE coherent POTENTIAL_LOCATION_CORRECTION.
 *    - Suppresses independent POTENTIAL_MARK_LOST at Location A so an observed EPC
 *      is never falsely proposed as LOST.
 * 3. Computes separate EPC-identity summary counters (for Tổng hợp Chênh lệch tabs)
 *    and SKU-group counters (for Stocktake List cards).
 */
export function reconcileDocumentAcrossLocations(
  dataset: SharedDomainDataset,
  doc: StocktakeDocument,
  candidateOverride?: {
    locationId: string;
    analysis: StocktakeLocationAnalysis;
  }
): StocktakeDocumentSummary {
  const isDraft = doc.status === StocktakeStatus.DRAFT;

  const effectiveEntries: Array<{
    entry: StocktakeLocationEntry;
    analysis: StocktakeLocationAnalysis | null;
  }> = doc.selectedLocations.map((entry) => {
    const rawAnalysis =
      candidateOverride && candidateOverride.locationId === entry.locationId
        ? candidateOverride.analysis
        : entry.progressStatus === StocktakeLocationProgressStatus.CONFIRMED
          ? entry.confirmedResult
          : null;

    if (!rawAnalysis) {
      return { entry, analysis: null };
    }

    // P5-F01: For DRAFT documents, revalidate correction eligibility live against current shared domain data;
    // for already COMPLETED documents, preserve frozen historical analysis untouched (AC-09).
    const effectiveAnalysis = isDraft
      ? revalidateLocationAnalysisAgainstCurrentDomain(
          dataset,
          doc,
          entry,
          rawAnalysis
        )
      : rawAnalysis;

    return { entry, analysis: effectiveAnalysis };
  });

  const confirmedPairs = effectiveEntries.filter(
    (item): item is { entry: StocktakeLocationEntry; analysis: StocktakeLocationAnalysis } =>
      item.analysis !== null
  );

  // Track where each EPC identity was accepted (for duplicate detection & misplaced linking)
  const observedAtLocationsByEpcId = new Map<
    string,
    Array<{ locationId: string; locationPath: string; epcCode: string; skuId: string | null; skuCode: string | null }>
  >();

  // Track where each EPC identity was missing
  const missingAtLocationsByEpcId = new Map<
    string,
    Array<{ locationId: string; locationPath: string; epcCode: string; skuId: string }>
  >();

  const matchedEpcIdSet = new Set<string>();
  const uniqueDiscrepantEpcIdSet = new Set<string>();
  let missingObservationCount = 0;
  let excessObservationCount = 0;

  for (const { entry, analysis } of confirmedPairs) {
    for (const id of analysis.matchedEpcIds) {
      matchedEpcIdSet.add(id);
    }

    const expectedMap = new Map(entry.expectedEpcs.map((e) => [e.epcId, e]));
    for (const missingId of analysis.missingEpcIds) {
      missingObservationCount += 1;
      uniqueDiscrepantEpcIdSet.add(missingId);
      const exp = expectedMap.get(missingId);
      if (exp) {
        const list = missingAtLocationsByEpcId.get(missingId) ?? [];
        list.push({
          locationId: entry.locationId,
          locationPath: entry.locationPathSnapshot,
          epcCode: exp.epcCode,
          skuId: exp.skuId,
        });
        missingAtLocationsByEpcId.set(missingId, list);
      }
    }

    for (const excessId of analysis.excessEpcIds) {
      excessObservationCount += 1;
      uniqueDiscrepantEpcIdSet.add(excessId);
    }

    for (const obs of analysis.observedEpcs) {
      if (!obs.isValid || !obs.epcId) continue;
      const list = observedAtLocationsByEpcId.get(obs.epcId) ?? [];
      list.push({
        locationId: entry.locationId,
        locationPath: entry.locationPathSnapshot,
        epcCode: obs.epcCode,
        skuId: obs.skuId,
        skuCode: obs.skuCode,
      });
      observedAtLocationsByEpcId.set(obs.epcId, list);
    }
  }

  // 1. Detect cross-location duplicate physical observations (Example B)
  const crossLocationConflicts: CrossLocationConflict[] = [];
  const conflictingEpcIds = new Set<string>();

  for (const [epcId, locs] of observedAtLocationsByEpcId.entries()) {
    const distinctLocationIds = Array.from(new Set(locs.map((l) => l.locationId)));
    if (distinctLocationIds.length > 1) {
      conflictingEpcIds.add(epcId);
      const sample = locs[0];
      const paths = Array.from(new Set(locs.map((l) => l.locationPath)));
      crossLocationConflicts.push({
        epcId,
        epcCode: sample.epcCode,
        skuId: sample.skuId,
        skuCode: sample.skuCode,
        observedLocationIds: distinctLocationIds,
        observedLocationPaths: paths,
        message: `Xung đột kiểm kê: EPC ${sample.epcCode} xuất hiện đồng thời tại ${distinctLocationIds.length} vị trí (${paths.join(' & ')}). Vui lòng quét lại vị trí liên quan trước khi hoàn thành phiếu.`,
      });
    }
  }

  // 2. Identify cross-location misplaced EPCs (missing at A, observed once at B — Example A)
  const misplacedObservedElsewhereEpcIds = new Set<string>();
  for (const epcId of missingAtLocationsByEpcId.keys()) {
    const observedLocs = observedAtLocationsByEpcId.get(epcId);
    if (observedLocs && observedLocs.length === 1) {
      misplacedObservedElsewhereEpcIds.add(epcId);
    }
  }

  // 3. Reconcile correction intents cleanly (one coherent intent per EPC, no contradictory LOST)
  const reconciledCorrectionIntents: StocktakeCorrectionIntent[] = [];
  const emittedIntentKeys = new Set<string>();

  // Emit conflict intents first
  for (const conflict of crossLocationConflicts) {
    const liveEpc = dataset.epcs.find((e) => e.id === conflict.epcId) ?? null;
    reconciledCorrectionIntents.push({
      id: `INT-${doc.id}-CONFLICT-${conflict.epcId}`,
      stocktakeId: doc.id,
      stocktakeLocationId: conflict.observedLocationIds[0],
      epcId: conflict.epcId,
      epcCode: conflict.epcCode,
      skuId: conflict.skuId,
      intentType: StocktakeCorrectionIntentType.CROSS_LOCATION_CONFLICT_REVIEW,
      disposition: StocktakeCorrectionIntentDisposition.PENDING_BUSINESS_AUTHORITY,
      summaryText: conflict.message,
      snapshotContext: {
        warehouseId: liveEpc?.warehouseId ?? null,
        locationId: liveEpc?.locationId ?? null,
        lifecycleState: liveEpc?.lifecycleState ?? null,
      },
      observedContext: {
        locationId: conflict.observedLocationIds.join(','),
        locationPath: conflict.observedLocationPaths.join(' & '),
      },
      currentDomainContext: {
        warehouseId: liveEpc?.warehouseId ?? null,
        locationId: liveEpc?.locationId ?? null,
        lifecycleState: liveEpc?.lifecycleState ?? null,
      },
      linkedLocationIds: conflict.observedLocationIds,
    });
  }

  for (const { analysis } of confirmedPairs) {
    for (const intent of analysis.correctionIntents) {
      if (intent.epcId && conflictingEpcIds.has(intent.epcId)) {
        // Conflict review supersedes ordinary correction intents until resolved
        continue;
      }

      // Suppress independent POTENTIAL_MARK_LOST if the EPC was physically observed at another checked bin
      if (
        intent.intentType === StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST &&
        intent.epcId &&
        misplacedObservedElsewhereEpcIds.has(intent.epcId)
      ) {
        continue;
      }

      // Enrich misplaced EPC location correction with both linked locations
      let finalIntent = intent;
      if (
        intent.intentType ===
          StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION &&
        intent.epcId &&
        misplacedObservedElsewhereEpcIds.has(intent.epcId)
      ) {
        const missingLocs = missingAtLocationsByEpcId.get(intent.epcId) ?? [];
        const linkedLocationIds = Array.from(
          new Set([
            ...missingLocs.map((m) => m.locationId),
            intent.stocktakeLocationId,
          ])
        );
        finalIntent = {
          ...intent,
          linkedLocationIds,
          summaryText: `EPC ${intent.epcCode} thiếu tại ${missingLocs[0]?.locationPath ?? 'vị trí cũ'} nhưng được tìm thấy tại ${intent.observedContext.locationPath ?? intent.stocktakeLocationId} — dự kiến điều chỉnh vị trí (không đánh dấu Mất).`,
        };
      }

      const dedupKey = `${finalIntent.epcId ?? finalIntent.epcCode}::${finalIntent.intentType}`;
      if (emittedIntentKeys.has(dedupKey)) continue;
      emittedIntentKeys.add(dedupKey);
      reconciledCorrectionIntents.push(finalIntent);
    }
  }

  // 4. Build per-location summary breakdowns & canonical exact-EPC-set SKU metrics (Refinement #12 REQ-07)
  const locationBreakdowns: StocktakeLocationSummaryBreakdown[] = [];
  const matchedSkuKeys = new Set<string>();
  const shortageSkuKeys = new Set<string>();
  const excessSkuKeys = new Set<string>();
  const discrepantSkuKeys = new Set<string>();

  const totalExpectedEpcIdSet = new Set<string>();
  for (const loc of doc.selectedLocations) {
    for (const exp of loc.expectedEpcs) {
      totalExpectedEpcIdSet.add(exp.epcId);
    }
  }

  const totalRecordedValidEpcIdSet = new Set<string>();
  for (const { analysis } of confirmedPairs) {
    for (const id of analysis.acceptedEpcIds) {
      totalRecordedValidEpcIdSet.add(id);
    }
  }

  for (const { entry, analysis } of confirmedPairs) {
    const matchedGroups: StocktakeSkuAnalysisGroup[] = [];
    const shortageGroups: StocktakeSkuAnalysisGroup[] = [];
    const excessGroups: StocktakeSkuAnalysisGroup[] = [];
    const discrepancyGroups: StocktakeSkuAnalysisGroup[] = [];

    for (const group of analysis.skuGroups) {
      const exactCls = classifyStocktakeSkuGroup(group);
      if (exactCls.isEmpty && group.invalidObservedEpcs.length === 0) {
        continue;
      }

      // Recalculate pendingMarkLostCount suppressing EPCs observed at another checked location
      let adjustedPendingLost = group.pendingMarkLostCount;
      if (adjustedPendingLost > 0) {
        let suppressed = 0;
        for (const mId of exactCls.missingIds) {
          if (misplacedObservedElsewhereEpcIds.has(mId)) {
            suppressed += 1;
          }
        }
        adjustedPendingLost = Math.max(0, adjustedPendingLost - suppressed);
      }

      // Normalize summary discrepancyKind cleanly from exact EPC sets
      const normalizedKind: StocktakeSkuAnalysisGroup['discrepancyKind'] =
        group.invalidObservedEpcs.length > 0
          ? 'INVALID'
          : exactCls.isShortage && exactCls.isExcess
            ? 'MIXED_DISCREPANCY'
            : exactCls.isShortage
              ? 'SHORTAGE'
              : exactCls.isExcess
                ? 'EXCESS'
                : 'MATCHED';

      const summaryGroup: StocktakeSkuAnalysisGroup = {
        ...group,
        discrepancyKind: normalizedKind,
        missingEpcIds: exactCls.missingIds,
        excessEpcIds: exactCls.excessIds,
        pendingMarkLostCount: adjustedPendingLost,
      };

      const skuIdentity = group.skuId ?? group.skuKey;

      if (exactCls.isMatched && summaryGroup.invalidObservedEpcs.length === 0) {
        matchedGroups.push(summaryGroup);
        matchedSkuKeys.add(skuIdentity);
      } else {
        discrepancyGroups.push(summaryGroup);
        discrepantSkuKeys.add(skuIdentity);
        if (exactCls.isShortage) {
          shortageGroups.push(summaryGroup);
          shortageSkuKeys.add(skuIdentity);
        }
        if (exactCls.isExcess) {
          excessGroups.push(summaryGroup);
          excessSkuKeys.add(skuIdentity);
        }
      }
    }

    locationBreakdowns.push({
      locationId: entry.locationId,
      binName: entry.binName,
      parentLocationPath: entry.parentLocationPath,
      locationPathSnapshot: entry.locationPathSnapshot,
      scopeLevel: entry.scopeLevel,
      matchedGroups,
      discrepancyGroups,
      shortageGroups,
      excessGroups,
    });
  }

  let matchedSkuCount = 0;
  for (const skuKey of matchedSkuKeys) {
    if (!discrepantSkuKeys.has(skuKey)) {
      matchedSkuCount += 1;
    }
  }

  return {
    matchedEpcCount: matchedEpcIdSet.size,
    missingObservationCount,
    excessObservationCount,
    uniqueDiscrepantEpcCount: uniqueDiscrepantEpcIdSet.size,
    matchedSkuCount,
    shortageSkuCount: shortageSkuKeys.size,
    excessSkuCount: excessSkuKeys.size,
    uniqueDiscrepantSkuCount: discrepantSkuKeys.size,
    totalExpectedEpcCount: totalExpectedEpcIdSet.size,
    totalRecordedValidEpcCount: totalRecordedValidEpcIdSet.size,
    totalLocations: doc.selectedLocations.length,
    confirmedLocations: confirmedPairs.length,
    crossLocationConflicts,
    reconciledCorrectionIntents,
    locationBreakdowns,
  };
}

/**
 * Evaluates all Section XXXVI + Phase 04 R1.1 (P5-F01, P5-F03, P5-F04) eligibility gates
 * for per-location "Xác nhận".
 */
export function evaluateLocationConfirmationEligibility(
  dataset: SharedDomainDataset,
  doc: StocktakeDocument | null | undefined,
  locationId: string | null | undefined,
  activeWarehouseId: string,
  workingAnalysis: StocktakeLocationAnalysis | null | undefined,
  options?: {
    hasPendingScanAttempt?: boolean;
    confirmEmptyAfterInvalidRemoval?: boolean;
  }
): GuardEvaluationResult {
  if (!doc) {
    return { allowed: false, reason: 'Không tìm thấy phiếu kiểm kê.' };
  }
  if (doc.status !== StocktakeStatus.DRAFT) {
    return {
      allowed: false,
      reason:
        doc.status === StocktakeStatus.CANCELLED
          ? 'Phiếu kiểm kê đã bị hủy, không thể chỉnh sửa.'
          : 'Phiếu kiểm kê đã hoàn thành, không thể chỉnh sửa.',
    };
  }
  if (doc.warehouseId !== activeWarehouseId) {
    return {
      allowed: false,
      reason: 'Phiếu kiểm kê không thuộc kho đang làm việc.',
    };
  }
  if (!locationId) {
    return { allowed: false, reason: 'Chưa xác định vị trí cần xác nhận.' };
  }
  const locationEntry = doc.selectedLocations.find(
    (l) => l.locationId === locationId
  );
  if (!locationEntry) {
    return {
      allowed: false,
      reason: 'Vị trí không thuộc phạm vi phiếu kiểm kê này.',
    };
  }

  // P5-F04: Block confirmation of THIS location if its Snapshot has unresolved integrity issues
  // (consistent locations in the same document remain unblocked).
  if (locationEntry.snapshotIntegrityIssues.length > 0) {
    const detailText = locationEntry.snapshotIntegrityIssues
      .map((i) => i.message)
      .join(' ');
    return {
      allowed: false,
      reason: `Không thể xác nhận vị trí do dữ liệu Snapshot không nhất quán với tồn kho tổng hợp: ${detailText}`,
      snapshotIntegrityIssues: locationEntry.snapshotIntegrityIssues,
    };
  }

  if (options?.hasPendingScanAttempt) {
    return {
      allowed: false,
      reason: 'Đang có phiên quét chưa ghi nhận.',
    };
  }
  if (!workingAnalysis || workingAnalysis.locationId !== locationId) {
    return {
      allowed: false,
      reason: 'Chưa có kết quả phân tích quét cho vị trí này.',
    };
  }
  if (workingAnalysis.invalidEpcCodes.length > 0) {
    return {
      allowed: false,
      reason:
        'Phải xử lý tất cả EPC không hợp lệ trước khi xác nhận kết quả quét.',
    };
  }

  // P5-F03: Strictly distinguish Case A (explicit zero-capture scan) from Case B (invalid-only scan emptied by removal)
  if (workingAnalysis.rawObservedEpcCodes.length === 0) {
    if (workingAnalysis.hadInvalidOnlyRemoval) {
      const explicitlyConfirmed =
        Boolean(workingAnalysis.emptyAfterInvalidRemovalConfirmed) ||
        Boolean(options?.confirmEmptyAfterInvalidRemoval);
      if (!explicitlyConfirmed) {
        return {
          allowed: false,
          requiresEmptyAfterInvalidConfirmation: true,
          reason:
            'Không còn EPC hợp lệ sau khi xử lý EPC lỗi. Bạn có chắc muốn xác nhận kết quả kiểm kê vị trí này?',
        };
      }
    } else if (!workingAnalysis.isZeroCaptureConfirmed) {
      return {
        allowed: false,
        reason:
          'Cần thực hiện quét hoặc xác nhận kiểm kê rỗng trước khi xác nhận vị trí.',
      };
    }
  }

  // P5-F01: Revalidate working analysis against CURRENT shared domain state before confirmation
  const revalidated = revalidateLocationAnalysisAgainstCurrentDomain(
    dataset,
    doc,
    locationEntry,
    workingAnalysis
  );
  if (
    revalidated.blockingInconsistencies &&
    revalidated.blockingInconsistencies.length > 0
  ) {
    return {
      allowed: false,
      reason: revalidated.blockingInconsistencies[0],
      blockingInconsistencies: revalidated.blockingInconsistencies,
    };
  }

  // Check if confirming this candidate creates a cross-location duplicate physical observation conflict
  const preview = reconcileDocumentAcrossLocations(dataset, doc, {
    locationId,
    analysis: revalidated,
  });
  const locationConflict = preview.crossLocationConflicts.find((c) =>
    c.observedLocationIds.includes(locationId)
  );
  if (locationConflict) {
    return {
      allowed: false,
      reason: locationConflict.message,
    };
  }

  return {
    allowed: true,
    ...(revalidated.postObservationReviewWarnings &&
    revalidated.postObservationReviewWarnings.length > 0
      ? {
          postObservationReviewWarnings:
            revalidated.postObservationReviewWarnings,
        }
      : {}),
  };
}

/**
 * Evaluates all Section XL + Phase 04 R1.1 (P5-F01, P5-F04) eligibility gates for "Hoàn thành Phiếu".
 */
export function evaluateDocumentCompletionEligibility(
  dataset: SharedDomainDataset,
  doc: StocktakeDocument | null | undefined,
  activeWarehouseId: string,
  options?: {
    hasPendingScanAttempt?: boolean;
    hasUnconfirmedWorkingAnalysis?: boolean;
  }
): GuardEvaluationResult {
  if (!doc) {
    return { allowed: false, reason: 'Không tìm thấy phiếu kiểm kê.' };
  }
  if (doc.status !== StocktakeStatus.DRAFT) {
    return {
      allowed: false,
      reason:
        doc.status === StocktakeStatus.CANCELLED
          ? 'Phiếu kiểm kê đã bị hủy và không thể hoàn thành.'
          : 'Phiếu kiểm kê đã ở trạng thái Đã hoàn thành.',
    };
  }
  if (doc.warehouseId !== activeWarehouseId) {
    return {
      allowed: false,
      reason: 'Phiếu kiểm kê không thuộc kho đang làm việc.',
    };
  }
  if (doc.selectedLocations.length === 0) {
    return {
      allowed: false,
      reason: 'Phiếu kiểm kê không có vị trí cần kiểm.',
    };
  }
  if (options?.hasPendingScanAttempt || options?.hasUnconfirmedWorkingAnalysis) {
    return {
      allowed: false,
      reason:
        'Vui lòng xác nhận hoặc hủy kết quả quét đang mở trước khi hoàn thành phiếu.',
    };
  }

  // P5-F04: Block completion if any selected location has unresolved Snapshot integrity issues
  const allIntegrityIssues = doc.selectedLocations.flatMap(
    (loc) => loc.snapshotIntegrityIssues
  );
  if (allIntegrityIssues.length > 0) {
    const detailText = allIntegrityIssues.map((i) => i.message).join(' ');
    return {
      allowed: false,
      reason: `Không thể hoàn thành phiếu do phát hiện sai lệch dữ liệu Snapshot: ${detailText}`,
      snapshotIntegrityIssues: allIntegrityIssues,
    };
  }

  const unconfirmed = doc.selectedLocations.filter(
    (loc) =>
      loc.progressStatus !== StocktakeLocationProgressStatus.CONFIRMED ||
      !loc.confirmedResult
  );
  if (unconfirmed.length > 0) {
    return {
      allowed: false,
      reason: "Chỉ khi tất cả vị trí 'Đã quét' mới được Hoàn thành Phiếu.",
    };
  }

  // P5-F01: Revalidate every confirmed location against current domain state before completion
  const allBlockingInconsistencies: string[] = [];
  const allPostObservationWarnings: string[] = [];
  for (const loc of doc.selectedLocations) {
    if (!loc.confirmedResult) continue;
    if (loc.confirmedResult.invalidEpcCodes.length > 0) {
      return {
        allowed: false,
        reason: `Vị trí ${loc.binName} vẫn còn EPC không hợp lệ chưa xử lý.`,
      };
    }
    const revalidated = revalidateLocationAnalysisAgainstCurrentDomain(
      dataset,
      doc,
      loc,
      loc.confirmedResult
    );
    if (
      revalidated.blockingInconsistencies &&
      revalidated.blockingInconsistencies.length > 0
    ) {
      allBlockingInconsistencies.push(...revalidated.blockingInconsistencies);
    }
    if (
      revalidated.postObservationReviewWarnings &&
      revalidated.postObservationReviewWarnings.length > 0
    ) {
      allPostObservationWarnings.push(
        ...revalidated.postObservationReviewWarnings
      );
    }
  }

  if (allBlockingInconsistencies.length > 0) {
    return {
      allowed: false,
      reason: allBlockingInconsistencies[0],
      blockingInconsistencies: allBlockingInconsistencies,
    };
  }

  const summary = reconcileDocumentAcrossLocations(dataset, doc);
  if (summary.crossLocationConflicts.length > 0) {
    return {
      allowed: false,
      reason: summary.crossLocationConflicts[0].message,
    };
  }

  return {
    allowed: true,
    ...(allPostObservationWarnings.length > 0
      ? { postObservationReviewWarnings: allPostObservationWarnings }
      : {}),
  };
}
