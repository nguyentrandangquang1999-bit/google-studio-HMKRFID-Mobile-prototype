import { isEpcBatchDocument } from '../../../domain/models/epcBatch';
import {
  isProductEpcOperationallyCancelled,
  ProductEpcLifecycleState,
} from '../../../domain/models/epcLifecycle';
import { resolveSkuStatus } from '../../../domain/models/parentProduct';
import {
  ExpectedSnapshotEpc,
  ObservedStocktakeEpc,
  StocktakeCorrectionIntent,
  StocktakeCorrectionIntentDisposition,
  StocktakeCorrectionIntentType,
  StocktakeDocument,
  StocktakeEpcValidationOutcome,
  StocktakeLocationAnalysis,
  StocktakeLocationEntry,
  StocktakeResultTabKey,
  StocktakeSkuAnalysisGroup,
  StocktakeSkuDiscrepancyKind,
} from '../../../domain/models/stocktake';
import {
  AutoFixOperationRecord,
  EPC,
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';
import {
  isEpcLocationWithinStocktakeEntryScope,
  resolveEntryScopeLevel,
} from './stocktakeSnapshotService';

export const UNKNOWN_SKU_KEY = '__UNKNOWN_SKU__';

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidStocktakeOutcome(
  outcome: StocktakeEpcValidationOutcome
): boolean {
  return (
    outcome === StocktakeEpcValidationOutcome.VALID_EXPECTED ||
    outcome === StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_LOCATION ||
    outcome === StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_WAREHOUSE ||
    outcome === StocktakeEpcValidationOutcome.VALID_EXCESS_UNASSIGNED_LOCATION ||
    outcome === StocktakeEpcValidationOutcome.VALID_FOUND_LOST_CANDIDATE
  );
}

function describeLiveLocation(
  dataset: SharedDomainDataset,
  locationId: string | null
): string {
  if (!locationId) return 'chưa gán vị trí';
  const loc = dataset.locations.find((l) => l.id === locationId);
  return loc ? loc.name : locationId;
}

function describeLiveWarehouse(
  dataset: SharedDomainDataset,
  warehouseId: string | null
): string {
  if (!warehouseId) return 'chưa xác định kho';
  const wh = dataset.warehouses.find((w) => w.id === warehouseId);
  return wh ? wh.name : warehouseId;
}

function describeInvalidLiveState(liveEpc: EPC | null): string {
  if (!liveEpc) return 'không còn trong danh mục';
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.SOLD) return 'Đã bán';
  if (isProductEpcOperationallyCancelled(liveEpc.lifecycleState)) return 'Đã xuất hủy';
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.RETURNED) {
    return 'Hàng trả chờ xử lý';
  }
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.IN_TRANSACTION) {
    return 'Đang trong giao dịch khác';
  }
  if (
    liveEpc.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT ||
    Boolean(liveEpc.activeTransferId)
  ) {
    return 'Đang điều chuyển';
  }
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.ACTIVE && !liveEpc.warehouseId) {
    return 'không xác định kho';
  }
  return `trạng thái ${liveEpc.lifecycleState}`;
}

function isLiveEpcAcceptedState(liveEpc: EPC | null): boolean {
  if (!liveEpc) return false;
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.SOLD) return false;
  if (isProductEpcOperationallyCancelled(liveEpc.lifecycleState)) return false;
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.RETURNED) return false;
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.IN_TRANSACTION) return false;
  if (
    liveEpc.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT ||
    Boolean(liveEpc.activeTransferId)
  ) {
    return false;
  }
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.LOST) return true;
  if (liveEpc.lifecycleState === ProductEpcLifecycleState.ACTIVE) {
    return Boolean(liveEpc.warehouseId);
  }
  return false;
}

/**
 * Classifies one unique observed EPC against the immutable expected snapshot and current master data
 * according to Section XXIV (Cases A–I) and Phase 04 R1.1 P5-F02.
 * Distinguishes Snapshot identity match from current master warehouse/location/lifecycle consistency.
 * Never mutates shared domain data.
 */
export function validateStocktakeObservation(
  dataset: SharedDomainDataset,
  rawEpcCode: string,
  context: {
    documentWarehouseId: string;
    locationId: string;
    locationEntry?: StocktakeLocationEntry;
    expectedByEpcId: Map<string, ExpectedSnapshotEpc>;
    autoFixedByEpcId?: Map<string, AutoFixOperationRecord>;
  }
): ObservedStocktakeEpc {
  const trimmed = rawEpcCode.trim();
  const normalized = normalizeCode(trimmed);

  const epc = dataset.epcs.find((e) => normalizeCode(e.epcCode) === normalized);
  if (!epc) {
    const isUnmappedSupplierTag = dataset.epcBatches
      .filter(isEpcBatchDocument)
      .some((b) =>
        b.expectedEpcMemberships.some(
          (m) => normalizeCode(m.canonicalEpcCode) === normalized
        )
      );
    return {
      epcId: null,
      epcCode: trimmed,
      skuId: null,
      skuCode: null,
      productName: null,
      outcome: StocktakeEpcValidationOutcome.INVALID_UNKNOWN_EPC,
      isValid: false,
      reason: isUnmappedSupplierTag
        ? 'Tem EPC nhà cung cấp chưa được nhập hàng gán sản phẩm'
        : 'EPC không tồn tại',
      sourceWarehouseIdAtObservation: null,
      sourceLocationIdAtObservation: null,
      lifecycleStateAtObservation: null,
      matchesExpectedSnapshot: false,
      currentStateInconsistent: false,
      currentStateWarning: null,
    };
  }

  const expectedSnapshotEntry = context.expectedByEpcId.get(epc.id);
  const matchesExpectedSnapshot = Boolean(expectedSnapshotEntry);

  const sku = dataset.skus.find((s) => s.id === epc.skuId) ?? null;
  if (!sku || sku.trackingMode !== TrackingMode.RFID) {
    return {
      epcId: epc.id,
      epcCode: epc.epcCode,
      skuId: sku?.id ?? null,
      skuCode: sku?.code ?? null,
      productName: sku?.name ?? null,
      outcome: StocktakeEpcValidationOutcome.INVALID_UNRESOLVED,
      isValid: false,
      reason: 'Không thể xác thực EPC',
      sourceWarehouseIdAtObservation: epc.warehouseId,
      sourceLocationIdAtObservation: epc.locationId,
      lifecycleStateAtObservation: epc.lifecycleState,
      matchesExpectedSnapshot,
      currentStateInconsistent: matchesExpectedSnapshot,
      currentStateWarning: matchesExpectedSnapshot
        ? 'EPC thuộc Snapshot nhưng không còn là SKU RFID hợp lệ.'
        : null,
    };
  }

  if (resolveSkuStatus(sku) === 'DEACTIVATED') {
    return {
      epcId: epc.id,
      epcCode: epc.epcCode,
      skuId: sku.id,
      skuCode: sku.code,
      productName: sku.name,
      outcome: StocktakeEpcValidationOutcome.INVALID_UNRESOLVED,
      isValid: false,
      reason: `SKU ${sku.code} đã ngừng hoạt động`,
      sourceWarehouseIdAtObservation: epc.warehouseId,
      sourceLocationIdAtObservation: epc.locationId,
      lifecycleStateAtObservation: epc.lifecycleState,
      matchesExpectedSnapshot,
      currentStateInconsistent: matchesExpectedSnapshot,
      currentStateWarning: matchesExpectedSnapshot
        ? `EPC thuộc Snapshot nhưng SKU ${sku.code} đã ngừng hoạt động.`
        : null,
    };
  }

  const base = {
    epcId: epc.id,
    epcCode: epc.epcCode,
    skuId: sku.id,
    skuCode: sku.code,
    productName: sku.name,
    sourceWarehouseIdAtObservation: epc.warehouseId,
    sourceLocationIdAtObservation: epc.locationId,
    lifecycleStateAtObservation: epc.lifecycleState,
    matchesExpectedSnapshot,
  };

  const originWh = epc.warehouseId ?? epc.lastKnownSourceWarehouseId ?? null;
  const formatInvalidReason = (baseReason: string): string => {
    if (originWh && originWh !== context.documentWarehouseId) {
      const whName = describeLiveWarehouse(dataset, originWh);
      return `EPC thuộc ${whName} (khác kho kiểm kê) và ${baseReason}`;
    }
    return baseReason;
  };

  // Case F — SOLD EPC (FIGMA_EXPLICIT + dual wrong-warehouse notice when foreign)
  if (epc.lifecycleState === ProductEpcLifecycleState.SOLD) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.INVALID_SOLD,
      isValid: false,
      reason: formatInvalidReason('Đã bán'),
      currentStateInconsistent: matchesExpectedSnapshot,
      currentStateWarning: matchesExpectedSnapshot
        ? 'EPC thuộc Snapshot nhưng hiện đã chuyển sang trạng thái Đã bán.'
        : null,
    };
  }

  // Case G — IN_TRANSIT or active transfer association
  if (
    epc.lifecycleState === ProductEpcLifecycleState.IN_TRANSIT ||
    Boolean(epc.activeTransferId)
  ) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.INVALID_IN_TRANSIT,
      isValid: false,
      reason: formatInvalidReason('EPC đang điều chuyển'),
      currentStateInconsistent: matchesExpectedSnapshot,
      currentStateWarning: matchesExpectedSnapshot
        ? 'EPC thuộc Snapshot nhưng hiện đang điều chuyển.'
        : null,
    };
  }

  // P7 cross-module guard — terminal CANCELLED_OPERATIONAL / DISPOSED EPC is invalid if scanned in Stocktake
  if (isProductEpcOperationallyCancelled(epc.lifecycleState)) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.INVALID_UNRESOLVED,
      isValid: false,
      reason: formatInvalidReason('EPC đã xuất hủy'),
      currentStateInconsistent: matchesExpectedSnapshot,
      currentStateWarning: matchesExpectedSnapshot
        ? 'EPC thuộc Snapshot nhưng hiện đã xuất hủy.'
        : null,
    };
  }

  // RETURNED stock lives in TEMP_BRANCH / TEMP_CENTRAL, never in ACTIVE_RFID stocktake
  if (epc.lifecycleState === ProductEpcLifecycleState.RETURNED) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.INVALID_UNRESOLVED,
      isValid: false,
      reason: formatInvalidReason('Hàng trả chờ xử lý'),
      currentStateInconsistent: matchesExpectedSnapshot,
      currentStateWarning: matchesExpectedSnapshot
        ? 'EPC thuộc Snapshot nhưng hiện ở trạng thái Hàng trả chờ xử lý.'
        : null,
    };
  }

  // IN_TRANSACTION lock
  if (epc.lifecycleState === ProductEpcLifecycleState.IN_TRANSACTION) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.INVALID_UNRESOLVED,
      isValid: false,
      reason: formatInvalidReason('EPC đang trong giao dịch khác'),
      currentStateInconsistent: matchesExpectedSnapshot,
      currentStateWarning: matchesExpectedSnapshot
        ? 'EPC thuộc Snapshot nhưng hiện đang khóa trong giao dịch khác.'
        : null,
    };
  }

  // Phase 07 R2.0: If operational Auto-Fix was committed durably at Ghi nhận for this EPC
  const autoFixedRecord = context.autoFixedByEpcId?.get(epc.id);
  const scopeEntryForCheck: Pick<
    StocktakeLocationEntry,
    'locationId' | 'scopeLevel' | 'scopeLocationIds'
  > = context.locationEntry ?? { locationId: context.locationId };
  const isWithinTargetScope = isEpcLocationWithinStocktakeEntryScope(
    dataset,
    context.documentWarehouseId,
    scopeEntryForCheck,
    epc.warehouseId,
    epc.locationId
  );
  if (
    autoFixedRecord &&
    epc.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
    epc.warehouseId === context.documentWarehouseId &&
    (isWithinTargetScope ||
      resolveEntryScopeLevel(scopeEntryForCheck) !== 'BIN')
  ) {
    let outcome = StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_LOCATION;
    if (matchesExpectedSnapshot) {
      outcome = StocktakeEpcValidationOutcome.VALID_EXPECTED;
    } else if (
      autoFixedRecord.autoFixKind === 'FOUND_LOST_SAME_WAREHOUSE' ||
      autoFixedRecord.autoFixKind === 'FOUND_LOST_OTHER_WAREHOUSE'
    ) {
      outcome = StocktakeEpcValidationOutcome.VALID_FOUND_LOST_CANDIDATE;
    } else if (autoFixedRecord.autoFixKind === 'ACTIVE_WRONG_WAREHOUSE') {
      outcome = StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_WAREHOUSE;
    } else if (autoFixedRecord.previousLocationId === null) {
      outcome = StocktakeEpcValidationOutcome.VALID_EXCESS_UNASSIGNED_LOCATION;
    }
    return {
      ...base,
      outcome,
      isValid: true,
      reason: null,
      currentStateInconsistent: false,
      currentStateWarning: null,
      autoFixAppliedKind: autoFixedRecord.autoFixKind,
    };
  }

  // Case E — Known LOST RFID EPC without conflicting active transfer -> found candidate
  if (epc.lifecycleState === ProductEpcLifecycleState.LOST) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.VALID_FOUND_LOST_CANDIDATE,
      isValid: true,
      reason: null,
      currentStateInconsistent: matchesExpectedSnapshot,
      currentStateWarning: matchesExpectedSnapshot
        ? 'Khớp Snapshot nhưng trạng thái hiện tại là Mất — dự kiến đối chiếu phục hồi (chưa kích hoạt lại).'
        : null,
    };
  }

  // Case I — Unsupported / non-ACTIVE lifecycle state
  if (epc.lifecycleState !== ProductEpcLifecycleState.ACTIVE) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.INVALID_UNRESOLVED,
      isValid: false,
      reason: formatInvalidReason('Không thể xác thực EPC'),
      currentStateInconsistent: matchesExpectedSnapshot,
      currentStateWarning: matchesExpectedSnapshot
        ? `EPC thuộc Snapshot nhưng trạng thái hiện tại là ${epc.lifecycleState}.`
        : null,
    };
  }

  // ACTIVE EPC — Case A: Exists in immutable Snapshot (P5-F02: preserve identity match AND detect live state drift)
  if (expectedSnapshotEntry) {
    if (!epc.warehouseId) {
      return {
        ...base,
        outcome: StocktakeEpcValidationOutcome.INVALID_UNRESOLVED,
        isValid: false,
        reason: 'Không thể xác thực EPC',
        currentStateInconsistent: true,
        currentStateWarning:
          'EPC thuộc Snapshot nhưng hiện không xác định được kho trên hệ thống.',
      };
    }

    if (epc.warehouseId !== context.documentWarehouseId) {
      const whName = describeLiveWarehouse(dataset, epc.warehouseId);
      return {
        ...base,
        outcome: StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_WAREHOUSE,
        isValid: true,
        reason: null,
        currentStateInconsistent: true,
        currentStateWarning: `Khớp Snapshot nhưng hệ thống hiện ghi nhận ở ${whName} — cần đối chiếu (chưa điều chỉnh tồn kho).`,
      };
    }

    if (
      epc.locationId === null &&
      resolveEntryScopeLevel(scopeEntryForCheck) !== 'WAREHOUSE'
    ) {
      return {
        ...base,
        outcome: StocktakeEpcValidationOutcome.VALID_EXPECTED,
        isValid: true,
        reason: null,
        currentStateInconsistent: true,
        currentStateWarning:
          'Khớp Snapshot nhưng hiện chưa được gán vị trí trên hệ thống — cần đối chiếu (chưa tự cập nhật vị trí).',
      };
    }

    if (!isWithinTargetScope) {
      const liveLocName = describeLiveLocation(dataset, epc.locationId);
      return {
        ...base,
        outcome: StocktakeEpcValidationOutcome.VALID_EXPECTED,
        isValid: true,
        reason: null,
        currentStateInconsistent: true,
        currentStateWarning: `Khớp Snapshot nhưng vị trí hiện tại trên hệ thống là ${liveLocName} — cần đối chiếu (chưa tự điều chỉnh vị trí).`,
      };
    }

    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.VALID_EXPECTED,
      isValid: true,
      reason: null,
      currentStateInconsistent: false,
      currentStateWarning: null,
    };
  }

  // Not in immutable snapshot -> check warehouse & location
  // Case C — ACTIVE EPC from another warehouse (FIGMA_EXPLICIT Auto-fix candidate)
  if (epc.warehouseId && epc.warehouseId !== context.documentWarehouseId) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_WAREHOUSE,
      isValid: true,
      reason: null,
      currentStateInconsistent: false,
      currentStateWarning: null,
    };
  }

  // Case I — ACTIVE EPC with null warehouseId cannot be verified
  if (!epc.warehouseId) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.INVALID_UNRESOLVED,
      isValid: false,
      reason: 'Không thể xác thực EPC',
      currentStateInconsistent: false,
      currentStateWarning: null,
    };
  }

  // Case D — ACTIVE unassigned EPC in active warehouse (locationId = null)
  if (epc.locationId === null) {
    return {
      ...base,
      outcome: StocktakeEpcValidationOutcome.VALID_EXCESS_UNASSIGNED_LOCATION,
      isValid: true,
      reason: null,
      currentStateInconsistent: false,
      currentStateWarning: null,
    };
  }

  // Case B — ACTIVE EPC assigned to another location (or moved here after snapshot) in same warehouse
  return {
    ...base,
    outcome: StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_LOCATION,
    isValid: true,
    reason: null,
    currentStateInconsistent: false,
    currentStateWarning: null,
  };
}

/**
 * Revalidates a location's StocktakeLocationAnalysis against the CURRENT shared domain dataset
 * (Phase 04 R1.1 — P5-F01 & P5-F02).
 *
 * Guarantees:
 * - Preserves immutable expected snapshot (`locationEntry.expectedEpcs`).
 * - Preserves original historical observation evidence (`rawObservedEpcCodes`, `observedEpcs` observation-time fields, `matchedEpcIds`, `missingEpcIds`, `excessEpcIds`, `analyzedAt`).
 * - Recomputes correction intent eligibility against live `dataset.epcs`:
 *   - Missing expected EPC that was legitimately moved/transferred/sold after Snapshot or Analysis ->
 *     drops stale `POTENTIAL_MARK_LOST`, emits `STALE_SNAPSHOT_REVIEW`, decrements `pendingMarkLostCount`.
 *   - Matched expected EPC whose current master warehouse/location/lifecycle drifted ->
 *     preserves identity match, marks `currentStateInconsistent`, increments `staleStateMatchedCount`,
 *     emits ONE coherent non-contradictory review/correction candidate (never auto-mutates EPC).
 *   - Accepted observation whose current master state became INVALID (`SOLD`, `IN_TRANSIT`, removed) ->
 *     emits `blockingInconsistencies` requiring review/rescan before confirmation or completion.
 * - Strictly emits at most ONE coherent intent per EPC per location (no contradictory intents).
 */
export function revalidateLocationAnalysisAgainstCurrentDomain(
  dataset: SharedDomainDataset,
  doc: StocktakeDocument,
  locationEntry: StocktakeLocationEntry,
  analysis: StocktakeLocationAnalysis
): StocktakeLocationAnalysis {
  const expectedByEpcId = new Map<string, ExpectedSnapshotEpc>(
    locationEntry.expectedEpcs.map((e) => [e.epcId, e])
  );
  const currentEpcById = new Map(dataset.epcs.map((e) => [e.id, e]));
  const matchedSet = new Set(analysis.matchedEpcIds);
  const excessSet = new Set(analysis.excessEpcIds);

  const correctionIntents: StocktakeCorrectionIntent[] = [];
  const staleWarnings: string[] = [];
  const blockingInconsistencies: string[] = [];
  const postObservationReviewWarnings: string[] = [];
  const emittedIntentEpcIds = new Set<string>();

  const pendingMarkLostByEpcId = new Set<string>();
  const staleMissingByEpcId = new Set<string>();
  const staleMatchedByEpcId = new Set<string>();
  const staleExcessByEpcId = new Set<string>();
  const excessCategoryByEpcId = new Map<
    string,
    'FOREIGN_WH' | 'WRONG_LOC' | 'UNASSIGNED' | 'FOUND_LOST' | 'STALE_AT_LOC' | 'STALE_POST_OBS'
  >();

  // Clone observedEpcs preserving original observation-time fields while refreshing current-state flags
  const revalidatedObservedEpcs: ObservedStocktakeEpc[] = analysis.observedEpcs.map(
    (origObs) => {
      const obs: ObservedStocktakeEpc = { ...origObs };
      const epcId = obs.epcId;
      const isMatchedExpected = Boolean(epcId && expectedByEpcId.has(epcId));
      obs.matchesExpectedSnapshot = isMatchedExpected;

      if (!obs.isValid || !epcId) {
        return obs;
      }

      const liveEpc = currentEpcById.get(epcId) ?? null;
      const exp = expectedByEpcId.get(epcId) ?? null;

      // 1. Check if a previously accepted observation became INVALID in current master state (P5-F01)
      if (!isLiveEpcAcceptedState(liveEpc)) {
        const stateDesc = describeInvalidLiveState(liveEpc);
        const warningMsg = `EPC ${obs.epcCode} tại ${locationEntry.binName} đã ghi nhận hợp lệ nhưng trạng thái hiện tại là "${stateDesc}". Vui lòng kiểm tra hoặc quét lại vị trí này.`;
        obs.currentStateInconsistent = true;
        obs.currentStateWarning = `Trạng thái hiện tại không còn hợp lệ (${stateDesc}) — cần kiểm tra hoặc quét lại vị trí.`;
        blockingInconsistencies.push(warningMsg);
        staleWarnings.push(warningMsg);
        if (isMatchedExpected) {
          staleMatchedByEpcId.add(epcId);
        }

        if (!emittedIntentEpcIds.has(epcId)) {
          emittedIntentEpcIds.add(epcId);
          correctionIntents.push({
            id: `INT-${doc.id}-${locationEntry.locationId}-${epcId}-${StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW}`,
            stocktakeId: doc.id,
            stocktakeLocationId: locationEntry.locationId,
            epcId,
            epcCode: obs.epcCode,
            skuId: obs.skuId,
            intentType: StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW,
            disposition: StocktakeCorrectionIntentDisposition.PENDING_BUSINESS_AUTHORITY,
            summaryText: `EPC ${obs.epcCode} đã thay đổi sang "${stateDesc}" sau khi quét — yêu cầu kiểm tra hoặc quét lại vị trí.`,
            snapshotContext: {
              warehouseId: exp?.warehouseIdAtSnapshot ?? null,
              locationId: exp?.locationIdAtSnapshot ?? null,
              lifecycleState: exp?.lifecycleStateAtSnapshot ?? null,
            },
            observedContext: {
              locationId: locationEntry.locationId,
              locationPath: locationEntry.locationPathSnapshot,
            },
            currentDomainContext: {
              warehouseId: liveEpc?.warehouseId ?? null,
              locationId: liveEpc?.locationId ?? null,
              lifecycleState: liveEpc?.lifecycleState ?? null,
            },
          });
        }
        return obs;
      }

      // liveEpc is guaranteed non-null and either ACTIVE (with warehouseId) or LOST
      const live = liveEpc!;

      // 2. Matched expected EPC (P5-F02 Case A vs P5-F01B Case B)
      if (matchedSet.has(epcId) && exp) {
        const isCurrentConsistent =
          live.lifecycleState === 'ACTIVE' &&
          !live.activeTransferId &&
          isEpcLocationWithinStocktakeEntryScope(
            dataset,
            doc.warehouseId,
            locationEntry,
            live.warehouseId,
            live.locationId
          );

        if (isCurrentConsistent) {
          obs.currentStateInconsistent = false;
          obs.currentStateWarning = null;
          return obs;
        }

        obs.currentStateInconsistent = true;
        staleMatchedByEpcId.add(epcId);

        const hasObservationBaseline =
          obs.lifecycleStateAtObservation !== null &&
          obs.lifecycleStateAtObservation !== undefined;
        const wasConsistentAtObservation =
          hasObservationBaseline &&
          obs.lifecycleStateAtObservation === 'ACTIVE' &&
          isEpcLocationWithinStocktakeEntryScope(
            dataset,
            doc.warehouseId,
            locationEntry,
            obs.sourceWarehouseIdAtObservation,
            obs.sourceLocationIdAtObservation
          );
        const changedSinceObservation =
          hasObservationBaseline &&
          (live.warehouseId !== obs.sourceWarehouseIdAtObservation ||
            live.locationId !== obs.sourceLocationIdAtObservation ||
            live.lifecycleState !== obs.lifecycleStateAtObservation);

        let intentType: StocktakeCorrectionIntentType;
        let summaryText: string;

        // CASE B (P5-F01B): EPC was consistent when scanned OR master state moved again after observation ->
        // do NOT propose reversing legitimate movement; generate STALE_SNAPSHOT_REVIEW instead!
        if (wasConsistentAtObservation || changedSinceObservation) {
          const currentPlace =
            live.lifecycleState === 'LOST'
              ? 'trạng thái Mất'
              : live.warehouseId !== doc.warehouseId
                ? describeLiveWarehouse(dataset, live.warehouseId)
                : live.locationId === null
                  ? 'chưa gán vị trí'
                  : describeLiveLocation(dataset, live.locationId);

          intentType = StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW;
          obs.currentStateWarning = wasConsistentAtObservation
            ? `Khớp Snapshot và đúng vị trí ${locationEntry.binName} lúc quét, nhưng sau đó hệ thống đã chuyển sang ${currentPlace} — không đề xuất hoàn tác vị trí cũ.`
            : `Khớp Snapshot tại ${locationEntry.binName}, nhưng dữ liệu hệ thống đã tiếp tục thay đổi sang ${currentPlace} sau thời điểm quét — cần rà soát hoặc quét lại.`;
          summaryText = wasConsistentAtObservation
            ? `EPC ${obs.epcCode} đúng vị trí ${locationEntry.binName} lúc quét nhưng sau đó đã chuyển sang ${currentPlace} — giữ nguyên bằng chứng quét lịch sử, không đề xuất điều chỉnh ngược.`
            : `EPC ${obs.epcCode} đã thay đổi trạng thái sang ${currentPlace} sau khi quét — không tạo đề xuất điều chỉnh từ dữ liệu quét cũ.`;

          const reviewMsg = `EPC ${obs.epcCode} (${exp.skuCode}) tại ${locationEntry.binName}: ${obs.currentStateWarning}`;
          staleWarnings.push(reviewMsg);
          postObservationReviewWarnings.push(reviewMsg);
        } else {
          // CASE A (P5-F02): Inconsistency already existed at observation time and still matches live state
          if (live.lifecycleState === 'LOST') {
            intentType = StocktakeCorrectionIntentType.POTENTIAL_LOST_RECOVERY;
            obs.currentStateWarning =
              'Khớp Snapshot nhưng trạng thái hệ thống hiện là Mất — cần đối chiếu phục hồi (chưa kích hoạt lại).';
            summaryText = `EPC ${obs.epcCode} khớp Snapshot tại ${locationEntry.binName} nhưng trạng thái hiện tại là Mất — dự kiến phục hồi, chưa kích hoạt lại.`;
            staleWarnings.push(
              `EPC ${obs.epcCode} (${exp.skuCode}) khớp Snapshot tại ${locationEntry.binName} nhưng trạng thái hiện tại là Mất. Cần đối chiếu phục hồi (chưa tự kích hoạt lại).`
            );
          } else if (live.warehouseId !== doc.warehouseId) {
            const whName = describeLiveWarehouse(dataset, live.warehouseId);
            intentType = StocktakeCorrectionIntentType.POTENTIAL_HIDDEN_TRANSFER;
            obs.currentStateWarning = `Khớp Snapshot nhưng hệ thống hiện ghi nhận ở ${whName} — cần đối chiếu (chưa tạo PĐC ngầm).`;
            summaryText = `EPC ${obs.epcCode} khớp Snapshot tại ${locationEntry.binName} nhưng hiện thuộc ${whName} — dự kiến đối chiếu điều chuyển (chưa điều chỉnh tồn kho).`;
            staleWarnings.push(
              `EPC ${obs.epcCode} (${exp.skuCode}) khớp Snapshot tại ${locationEntry.binName} nhưng hệ thống hiện ghi nhận tại ${whName}. Cần đối chiếu (chưa điều chỉnh tồn kho).`
            );
          } else if (live.locationId === null) {
            intentType = StocktakeCorrectionIntentType.POTENTIAL_LOCATION_ASSIGNMENT;
            obs.currentStateWarning =
              'Khớp Snapshot nhưng hiện chưa được gán vị trí trên hệ thống — cần đối chiếu gán vị trí.';
            summaryText = `EPC ${obs.epcCode} khớp Snapshot tại ${locationEntry.binName} nhưng hiện chưa gán vị trí trên hệ thống — dự kiến gán vị trí, chưa cập nhật tồn kho.`;
            staleWarnings.push(
              `EPC ${obs.epcCode} (${exp.skuCode}) khớp Snapshot tại ${locationEntry.binName} nhưng hiện đã bị gỡ vị trí trên hệ thống. Cần đối chiếu (chưa tự điều chỉnh).`
            );
          } else {
            const liveLocName = describeLiveLocation(dataset, live.locationId);
            intentType = StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION;
            obs.currentStateWarning = `Khớp Snapshot tại ${locationEntry.binName} nhưng vị trí hiện tại trên hệ thống là ${liveLocName} — cần đối chiếu (chưa tự đổi vị trí).`;
            summaryText = `EPC ${obs.epcCode} khớp Snapshot tại ${locationEntry.binName} nhưng hệ thống hiện ghi nhận ở ${liveLocName} — dự kiến đối chiếu vị trí, chưa cập nhật tồn kho.`;
            staleWarnings.push(
              `EPC ${obs.epcCode} (${exp.skuCode}) khớp Snapshot tại ${locationEntry.binName} nhưng hệ thống hiện ghi nhận tại ${liveLocName}. Giữ nguyên đối chiếu Snapshot và cần kiểm tra lại (chưa tự điều chỉnh vị trí).`
            );
          }
        }

        if (!emittedIntentEpcIds.has(epcId)) {
          emittedIntentEpcIds.add(epcId);
          correctionIntents.push({
            id: `INT-${doc.id}-${locationEntry.locationId}-${epcId}-${intentType}`,
            stocktakeId: doc.id,
            stocktakeLocationId: locationEntry.locationId,
            epcId,
            epcCode: obs.epcCode,
            skuId: obs.skuId,
            intentType,
            disposition: StocktakeCorrectionIntentDisposition.PENDING_BUSINESS_AUTHORITY,
            summaryText,
            snapshotContext: {
              warehouseId: exp.warehouseIdAtSnapshot,
              locationId: exp.locationIdAtSnapshot,
              lifecycleState: exp.lifecycleStateAtSnapshot,
            },
            observedContext: {
              locationId: locationEntry.locationId,
              locationPath: locationEntry.locationPathSnapshot,
            },
            currentDomainContext: {
              warehouseId: live.warehouseId,
              locationId: live.locationId,
              lifecycleState: live.lifecycleState,
            },
          });
        }
        return obs;
      }

      // 3. Accepted EXCESS EPC — revalidate against observation-time baseline vs current master state (P5-F01B)
      if (excessSet.has(epcId)) {
        const hasObservationBaseline =
          obs.lifecycleStateAtObservation !== null &&
          obs.lifecycleStateAtObservation !== undefined;
        const changedSinceObservation =
          hasObservationBaseline &&
          (live.warehouseId !== obs.sourceWarehouseIdAtObservation ||
            live.locationId !== obs.sourceLocationIdAtObservation ||
            live.lifecycleState !== obs.lifecycleStateAtObservation);

        let intentType: StocktakeCorrectionIntentType;
        let summaryText: string;

        if (changedSinceObservation) {
          const currentPlace =
            live.lifecycleState === 'LOST'
              ? 'trạng thái Mất'
              : live.warehouseId !== doc.warehouseId
                ? describeLiveWarehouse(dataset, live.warehouseId)
                : live.locationId === null
                  ? 'chưa gán vị trí'
                  : describeLiveLocation(dataset, live.locationId);

          intentType = StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW;
          excessCategoryByEpcId.set(epcId, 'STALE_POST_OBS');
          staleExcessByEpcId.add(epcId);
          obs.currentStateInconsistent = true;
          obs.currentStateWarning = `EPC dư đã thay đổi kho/vị trí/trạng thái sau thời điểm quét (hiện tại: ${currentPlace}) — chuyển rà soát hậu kiểm, không tạo đề xuất điều chỉnh theo dữ liệu quét cũ.`;
          summaryText = `EPC dư ${obs.epcCode} đã chuyển sang ${currentPlace} sau khi quét tại ${locationEntry.binName} — yêu cầu rà soát hoặc quét lại, không điều chỉnh theo bằng chứng quét cũ.`;
          const reviewMsg = `EPC dư ${obs.epcCode} tại ${locationEntry.binName} đã thay đổi sang ${currentPlace} sau khi quét — không đề xuất điều chỉnh theo bằng chứng cũ.`;
          staleWarnings.push(reviewMsg);
          postObservationReviewWarnings.push(reviewMsg);
        } else if (
          obs.autoFixAppliedKind &&
          live.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          live.warehouseId === doc.warehouseId &&
          (isEpcLocationWithinStocktakeEntryScope(
            dataset,
            doc.warehouseId,
            locationEntry,
            live.warehouseId,
            live.locationId
          ) ||
            resolveEntryScopeLevel(locationEntry) !== 'BIN')
        ) {
          // Phase 07 R2.0: Operational Auto-Fix was durably committed at Ghi nhận for this location.
          if (obs.autoFixAppliedKind === 'ACTIVE_WRONG_WAREHOUSE') {
            excessCategoryByEpcId.set(epcId, 'FOREIGN_WH');
          } else if (
            obs.autoFixAppliedKind === 'FOUND_LOST_SAME_WAREHOUSE' ||
            obs.autoFixAppliedKind === 'FOUND_LOST_OTHER_WAREHOUSE'
          ) {
            excessCategoryByEpcId.set(epcId, 'FOUND_LOST');
          } else if (
            obs.outcome ===
            StocktakeEpcValidationOutcome.VALID_EXCESS_UNASSIGNED_LOCATION
          ) {
            excessCategoryByEpcId.set(epcId, 'UNASSIGNED');
          } else {
            excessCategoryByEpcId.set(epcId, 'WRONG_LOC');
          }
          obs.currentStateInconsistent = false;
          obs.currentStateWarning = null;
          return obs;
        } else if (live.lifecycleState === 'LOST') {
          intentType = StocktakeCorrectionIntentType.POTENTIAL_LOST_RECOVERY;
          excessCategoryByEpcId.set(epcId, 'FOUND_LOST');
          summaryText = `Phát hiện EPC ${obs.epcCode} đang ở trạng thái Mất — dự kiến phục hồi, chưa kích hoạt lại.`;
          obs.currentStateInconsistent = false;
          obs.currentStateWarning = null;
        } else if (live.warehouseId !== doc.warehouseId) {
          intentType = StocktakeCorrectionIntentType.POTENTIAL_HIDDEN_TRANSFER;
          excessCategoryByEpcId.set(epcId, 'FOREIGN_WH');
          summaryText = `Auto-fix: EPC ${obs.epcCode} từ kho khác (tạo PĐC ngầm) — dự kiến xử lý, chưa điều chỉnh tồn kho.`;
          obs.currentStateInconsistent = false;
          obs.currentStateWarning = null;
        } else if (live.locationId === null) {
          intentType = StocktakeCorrectionIntentType.POTENTIAL_LOCATION_ASSIGNMENT;
          excessCategoryByEpcId.set(epcId, 'UNASSIGNED');
          summaryText = `Phát hiện EPC ${obs.epcCode} chưa gán vị trí — dự kiến gán vào ${locationEntry.binName}, chưa cập nhật tồn kho.`;
          obs.currentStateInconsistent = false;
          obs.currentStateWarning = null;
        } else if (
          isEpcLocationWithinStocktakeEntryScope(
            dataset,
            doc.warehouseId,
            locationEntry,
            live.warehouseId,
            live.locationId
          )
        ) {
          // EPC was legitimately moved into this bin AFTER snapshot was captured
          intentType = StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW;
          excessCategoryByEpcId.set(epcId, 'STALE_AT_LOC');
          staleExcessByEpcId.add(epcId);
          obs.currentStateInconsistent = true;
          obs.currentStateWarning = `EPC hiện đã được chuyển vào ${locationEntry.binName} sau thời điểm chụp Snapshot.`;
          summaryText = `EPC ${obs.epcCode} dư so với Snapshot nhưng hiện đã thuộc ${locationEntry.binName} — cần đối chiếu, không tự điều chỉnh.`;
          staleWarnings.push(
            `EPC ${obs.epcCode} dư so với Snapshot nhưng hiện đã được chuyển vào ${locationEntry.binName} trên hệ thống.`
          );
        } else {
          intentType = StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION;
          excessCategoryByEpcId.set(epcId, 'WRONG_LOC');
          summaryText = `Phát hiện EPC ${obs.epcCode} sai vị trí — dự kiến điều chỉnh vị trí, chưa cập nhật tồn kho.`;
          obs.currentStateInconsistent = false;
          obs.currentStateWarning = null;
        }

        if (!emittedIntentEpcIds.has(epcId)) {
          emittedIntentEpcIds.add(epcId);
          correctionIntents.push({
            id: `INT-${doc.id}-${locationEntry.locationId}-${epcId}-${intentType}`,
            stocktakeId: doc.id,
            stocktakeLocationId: locationEntry.locationId,
            epcId,
            epcCode: obs.epcCode,
            skuId: obs.skuId,
            intentType,
            disposition: StocktakeCorrectionIntentDisposition.PENDING_BUSINESS_AUTHORITY,
            summaryText,
            snapshotContext: {
              warehouseId: null,
              locationId: null,
              lifecycleState: null,
            },
            observedContext: {
              locationId: locationEntry.locationId,
              locationPath: locationEntry.locationPathSnapshot,
            },
            currentDomainContext: {
              warehouseId: live.warehouseId,
              locationId: live.locationId,
              lifecycleState: live.lifecycleState,
            },
          });
        }
      }

      return obs;
    }
  );

  // 4. Revalidate every MISSING expected EPC against CURRENT domain state (P5-F01)
  for (const missingId of analysis.missingEpcIds) {
    const exp = expectedByEpcId.get(missingId);
    if (!exp) continue;
    if (emittedIntentEpcIds.has(missingId)) continue;

    const liveEpc = currentEpcById.get(missingId) ?? null;
    const expectedSnapshotLoc = exp.locationIdAtSnapshot || null;
    const remainsActiveAtOldLocation =
      Boolean(liveEpc) &&
      liveEpc!.lifecycleState === 'ACTIVE' &&
      !liveEpc!.activeTransferId &&
      liveEpc!.warehouseId === exp.warehouseIdAtSnapshot &&
      (liveEpc!.locationId ?? null) === expectedSnapshotLoc;

    emittedIntentEpcIds.add(missingId);

    if (remainsActiveAtOldLocation) {
      pendingMarkLostByEpcId.add(missingId);
      correctionIntents.push({
        id: `INT-${doc.id}-${locationEntry.locationId}-${missingId}-${StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST}`,
        stocktakeId: doc.id,
        stocktakeLocationId: locationEntry.locationId,
        epcId: missingId,
        epcCode: exp.epcCode,
        skuId: exp.skuId,
        intentType: StocktakeCorrectionIntentType.POTENTIAL_MARK_LOST,
        disposition: StocktakeCorrectionIntentDisposition.PENDING_BUSINESS_AUTHORITY,
        summaryText: `EPC ${exp.epcCode} đang "Active" & ở vị trí cũ sẽ "Mất" khi gửi duyệt — chưa thay đổi trạng thái.`,
        snapshotContext: {
          warehouseId: exp.warehouseIdAtSnapshot,
          locationId: exp.locationIdAtSnapshot,
          lifecycleState: exp.lifecycleStateAtSnapshot,
        },
        observedContext: {
          locationId: null,
          locationPath: null,
        },
        currentDomainContext: {
          warehouseId: liveEpc?.warehouseId ?? null,
          locationId: liveEpc?.locationId ?? null,
          lifecycleState: liveEpc?.lifecycleState ?? null,
        },
      });
    } else {
      // EPC was legitimately moved, transferred, unassigned, or sold after Snapshot or Analysis ->
      // drop stale POTENTIAL_MARK_LOST and record STALE_SNAPSHOT_REVIEW!
      staleMissingByEpcId.add(missingId);
      const stateDesc = !liveEpc
        ? 'không còn trong danh mục'
        : liveEpc.lifecycleState === 'SOLD'
          ? 'đã chuyển sang Đã bán'
          : isProductEpcOperationallyCancelled(liveEpc.lifecycleState)
            ? 'đã xuất hủy sau thời điểm tạo Snapshot'
            : liveEpc.lifecycleState === 'IN_TRANSIT' || liveEpc.activeTransferId
              ? 'đang điều chuyển'
              : liveEpc.warehouseId !== exp.warehouseIdAtSnapshot
                ? `đã chuyển sang kho khác (${describeLiveWarehouse(dataset, liveEpc.warehouseId)})`
                : liveEpc.locationId === null
                  ? 'đã bị gỡ vị trí sau thời điểm tạo Snapshot'
                  : liveEpc.locationId !== exp.locationIdAtSnapshot
                    ? `đã được chuyển sang ${describeLiveLocation(dataset, liveEpc.locationId)} sau thời điểm tạo Snapshot`
                    : `trạng thái hiện tại: ${liveEpc.lifecycleState}`;

      staleWarnings.push(
        `EPC ${exp.epcCode} (${exp.skuCode}) thuộc Snapshot cũ nhưng ${stateDesc}. Giữ nguyên Snapshot và không đề xuất đánh dấu Mất.`
      );
      correctionIntents.push({
        id: `INT-${doc.id}-${locationEntry.locationId}-${missingId}-${StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW}`,
        stocktakeId: doc.id,
        stocktakeLocationId: locationEntry.locationId,
        epcId: missingId,
        epcCode: exp.epcCode,
        skuId: exp.skuId,
        intentType: StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW,
        disposition: StocktakeCorrectionIntentDisposition.PENDING_BUSINESS_AUTHORITY,
        summaryText: `EPC ${exp.epcCode} thay đổi trạng thái sau Snapshot (${stateDesc}) — cần đối chiếu, không tự đánh dấu Mất.`,
        snapshotContext: {
          warehouseId: exp.warehouseIdAtSnapshot,
          locationId: exp.locationIdAtSnapshot,
          lifecycleState: exp.lifecycleStateAtSnapshot,
        },
        observedContext: {
          locationId: null,
          locationPath: null,
        },
        currentDomainContext: {
          warehouseId: liveEpc?.warehouseId ?? null,
          locationId: liveEpc?.locationId ?? null,
          lifecycleState: liveEpc?.lifecycleState ?? null,
        },
      });
    }
  }

  // 5. Refresh observedEpcs references and revalidated counts inside each skuGroup
  const revalidatedObsByCode = new Map(
    revalidatedObservedEpcs.map((o) => [normalizeCode(o.epcCode), o])
  );

  const revalidatedSkuGroups: StocktakeSkuAnalysisGroup[] = analysis.skuGroups.map(
    (group) => {
      const updatedValidObs = group.validObservedEpcs.map(
        (o) => revalidatedObsByCode.get(normalizeCode(o.epcCode)) ?? o
      );

      let pendingMarkLostCount = 0;
      let staleStateMissingCount = 0;
      for (const mId of group.missingEpcIds) {
        if (pendingMarkLostByEpcId.has(mId)) pendingMarkLostCount += 1;
        if (staleMissingByEpcId.has(mId)) staleStateMissingCount += 1;
      }

      let staleStateMatchedCount = 0;
      for (const matchId of group.matchedEpcIds) {
        if (staleMatchedByEpcId.has(matchId)) staleStateMatchedCount += 1;
      }

      let foreignWarehouseExcessCount = 0;
      let wrongLocationExcessCount = 0;
      let unassignedLocationExcessCount = 0;
      let foundLostExcessCount = 0;
      let staleStateExcessCount = 0;
      for (const exId of group.excessEpcIds) {
        if (staleExcessByEpcId.has(exId)) staleStateExcessCount += 1;
        const cat = excessCategoryByEpcId.get(exId);
        if (cat === 'FOREIGN_WH') foreignWarehouseExcessCount += 1;
        else if (cat === 'WRONG_LOC') wrongLocationExcessCount += 1;
        else if (cat === 'UNASSIGNED') unassignedLocationExcessCount += 1;
        else if (cat === 'FOUND_LOST') foundLostExcessCount += 1;
      }

      return {
        ...group,
        validObservedEpcs: updatedValidObs,
        foreignWarehouseExcessCount,
        wrongLocationExcessCount,
        unassignedLocationExcessCount,
        foundLostExcessCount,
        pendingMarkLostCount,
        staleStateMissingCount,
        staleStateMatchedCount,
        staleStateExcessCount,
      };
    }
  );

  return {
    ...analysis,
    observedEpcs: revalidatedObservedEpcs,
    skuGroups: revalidatedSkuGroups,
    correctionIntents,
    staleWarnings,
    blockingInconsistencies,
    postObservationReviewWarnings,
  };
}

/**
 * Performs identity-based Snapshot vs Actual analysis for a single stocktake location (Sections XXV–XXXIII).
 * - Preserves immutable expected snapshot.
 * - Deduplicates raw EPC codes case-insensitively.
 * - Never computes discrepancy solely via count subtraction.
 * - Never mutates EPC, location, or inventory records.
 */
export function analyzeLocationObservation(
  dataset: SharedDomainDataset,
  doc: StocktakeDocument,
  locationEntry: StocktakeLocationEntry,
  rawObservedCodes: string[],
  options?: {
    isZeroCaptureConfirmed?: boolean;
    hadInvalidOnlyRemoval?: boolean;
    emptyAfterInvalidRemovalConfirmed?: boolean;
    analyzedAt?: string;
    autoFixedByEpcId?: Map<string, AutoFixOperationRecord>;
  }
): StocktakeLocationAnalysis {
  const analyzedAt = options?.analyzedAt ?? new Date().toISOString();
  const isZeroCaptureConfirmed = Boolean(options?.isZeroCaptureConfirmed);
  const hadInvalidOnlyRemoval = Boolean(options?.hadInvalidOnlyRemoval);
  const emptyAfterInvalidRemovalConfirmed = Boolean(
    options?.emptyAfterInvalidRemovalConfirmed
  );

  // Deduplicate raw observed codes preserving first occurrence order
  const uniqueRawCodes: string[] = [];
  const seenCodes = new Set<string>();
  for (const raw of rawObservedCodes) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = normalizeCode(trimmed);
    if (seenCodes.has(key)) continue;
    seenCodes.add(key);
    uniqueRawCodes.push(trimmed);
  }

  const expectedByEpcId = new Map<string, ExpectedSnapshotEpc>(
    locationEntry.expectedEpcs.map((e) => [e.epcId, e])
  );

  // Validate each unique observed EPC
  const observedEpcs: ObservedStocktakeEpc[] = uniqueRawCodes.map((code) =>
    validateStocktakeObservation(dataset, code, {
      documentWarehouseId: doc.warehouseId,
      locationId: locationEntry.locationId,
      locationEntry,
      expectedByEpcId,
      autoFixedByEpcId: options?.autoFixedByEpcId,
    })
  );

  // Deduplicate by canonical epcId when known (defensive against alias codes)
  const observedExpectedEpcIds = new Set<string>();
  const acceptedValidByEpcId = new Map<string, ObservedStocktakeEpc>();
  const invalidObservedEpcs: ObservedStocktakeEpc[] = [];

  for (const obs of observedEpcs) {
    if (obs.epcId && expectedByEpcId.has(obs.epcId)) {
      observedExpectedEpcIds.add(obs.epcId);
    }
    if (obs.isValid && obs.epcId) {
      acceptedValidByEpcId.set(obs.epcId, obs);
    } else {
      invalidObservedEpcs.push(obs);
    }
  }

  // Identity sets: E (expected), V (accepted valid), I (invalid)
  const expectedEpcIdSet = new Set(locationEntry.expectedEpcs.map((e) => e.epcId));
  const acceptedEpcIds = Array.from(acceptedValidByEpcId.keys());

  const matchedEpcIds: string[] = [];
  const missingEpcIds: string[] = [];
  for (const exp of locationEntry.expectedEpcs) {
    if (acceptedValidByEpcId.has(exp.epcId)) {
      matchedEpcIds.push(exp.epcId);
    } else {
      missingEpcIds.push(exp.epcId);
    }
  }

  const excessEpcIds: string[] = [];
  for (const epcId of acceptedEpcIds) {
    if (!expectedEpcIdSet.has(epcId)) {
      excessEpcIds.push(epcId);
    }
  }

  // Group into SKU buckets (Section XXVI)
  interface SkuBucket {
    skuKey: string;
    skuId: string | null;
    skuCode: string;
    productName: string;
    expectedEpcs: ExpectedSnapshotEpc[];
    validObservedEpcs: ObservedStocktakeEpc[];
    invalidObservedEpcs: ObservedStocktakeEpc[];
  }

  const bucketMap = new Map<string, SkuBucket>();
  const ensureBucket = (
    skuId: string | null,
    skuCode: string,
    productName: string
  ): SkuBucket => {
    const key = skuId ?? UNKNOWN_SKU_KEY;
    const existing = bucketMap.get(key);
    if (existing) return existing;
    const created: SkuBucket = {
      skuKey: key,
      skuId,
      skuCode,
      productName,
      expectedEpcs: [],
      validObservedEpcs: [],
      invalidObservedEpcs: [],
    };
    bucketMap.set(key, created);
    return created;
  };

  for (const exp of locationEntry.expectedEpcs) {
    ensureBucket(exp.skuId, exp.skuCode, exp.productName).expectedEpcs.push(exp);
  }

  for (const obs of observedEpcs) {
    const bucket = ensureBucket(
      obs.skuId,
      obs.skuCode ?? 'EPC không xác định',
      obs.productName ?? 'Không tìm thấy SKU trong hệ thống'
    );
    if (obs.isValid) {
      bucket.validObservedEpcs.push(obs);
    } else {
      bucket.invalidObservedEpcs.push(obs);
    }
  }

  const skuGroups: StocktakeSkuAnalysisGroup[] = [];

  for (const bucket of bucketMap.values()) {
    const groupExpectedIds = new Set(bucket.expectedEpcs.map((e) => e.epcId));
    const groupValidIds = new Set(
      bucket.validObservedEpcs
        .map((o) => o.epcId)
        .filter((id): id is string => Boolean(id))
    );

    const gMatched: string[] = [];
    const gMissing: string[] = [];
    const gUnobservedExpected: string[] = [];

    for (const exp of bucket.expectedEpcs) {
      if (groupValidIds.has(exp.epcId)) {
        gMatched.push(exp.epcId);
      } else {
        gMissing.push(exp.epcId);
      }
      if (!observedExpectedEpcIds.has(exp.epcId)) {
        gUnobservedExpected.push(exp.epcId);
      }
    }

    const gExcess: string[] = [];
    for (const obs of bucket.validObservedEpcs) {
      if (obs.epcId && !groupExpectedIds.has(obs.epcId)) {
        gExcess.push(obs.epcId);
      }
    }

    // Primary group precedence (Section XXVI):
    // 1. INVALID (any unresolved invalid observation)
    // 2. UNSCANNED (expected > 0, no valid observations, no invalid observations)
    // 3. VALID (accepted observations exist, no invalid observations)
    let primaryTab: StocktakeResultTabKey;
    let discrepancyKind: StocktakeSkuDiscrepancyKind;

    if (bucket.invalidObservedEpcs.length > 0) {
      primaryTab = 'INVALID';
      discrepancyKind = 'INVALID';
    } else if (
      bucket.expectedEpcs.length > 0 &&
      bucket.validObservedEpcs.length === 0
    ) {
      primaryTab = 'UNSCANNED';
      discrepancyKind = 'UNSCANNED';
    } else {
      primaryTab = 'VALID';
      if (gMissing.length === 0 && gExcess.length === 0) {
        discrepancyKind = 'MATCHED';
      } else if (gMissing.length > 0 && gExcess.length === 0) {
        discrepancyKind = 'SHORTAGE';
      } else if (gMissing.length === 0 && gExcess.length > 0) {
        discrepancyKind = 'EXCESS';
      } else {
        discrepancyKind = 'MIXED_DISCREPANCY';
      }
    }

    skuGroups.push({
      skuKey: bucket.skuKey,
      skuId: bucket.skuId,
      skuCode: bucket.skuCode,
      productName: bucket.productName,
      primaryTab,
      discrepancyKind,
      expectedEpcs: bucket.expectedEpcs,
      validObservedEpcs: bucket.validObservedEpcs,
      invalidObservedEpcs: bucket.invalidObservedEpcs,
      matchedEpcIds: gMatched,
      missingEpcIds: gMissing,
      unobservedExpectedEpcIds: gUnobservedExpected,
      excessEpcIds: gExcess,
      foreignWarehouseExcessCount: 0,
      wrongLocationExcessCount: 0,
      unassignedLocationExcessCount: 0,
      foundLostExcessCount: 0,
      pendingMarkLostCount: 0,
      staleStateMissingCount: 0,
      staleStateMatchedCount: 0,
      staleStateExcessCount: 0,
    });
  }

  skuGroups.sort((a, b) => {
    if (a.skuKey === UNKNOWN_SKU_KEY && b.skuKey !== UNKNOWN_SKU_KEY) return 1;
    if (b.skuKey === UNKNOWN_SKU_KEY && a.skuKey !== UNKNOWN_SKU_KEY) return -1;
    return a.skuCode.localeCompare(b.skuCode);
  });

  const baseAnalysis: StocktakeLocationAnalysis = {
    locationId: locationEntry.locationId,
    locationPathSnapshot: locationEntry.locationPathSnapshot,
    analyzedAt,
    isZeroCaptureConfirmed,
    hadInvalidOnlyRemoval,
    emptyAfterInvalidRemovalConfirmed,
    blockingInconsistencies: [],
    postObservationReviewWarnings: [],
    rawObservedEpcCodes: uniqueRawCodes,
    observedEpcs,
    acceptedEpcIds,
    invalidEpcCodes: invalidObservedEpcs.map((i) => i.epcCode),
    matchedEpcIds,
    missingEpcIds,
    excessEpcIds,
    skuGroups,
    correctionIntents: [],
    staleWarnings: [],
  };

  // Delegate correction intent & live consistency evaluation to the unified revalidator
  return revalidateLocationAnalysisAgainstCurrentDomain(
    dataset,
    doc,
    locationEntry,
    baseAnalysis
  );
}

/**
 * Removes selected invalid EPC observation(s) from the working analysis WITHOUT mutating
 * EPC Master, expected snapshot, inventory, or accepted valid observations of a mixed SKU.
 *
 * P5-F03: Never auto-sets `isZeroCaptureConfirmed = true` when removing all invalid EPCs
 * leaves `remainingRawCodes.length === 0`. Instead flags `hadInvalidOnlyRemoval = true`
 * and requires explicit user confirmation before confirming a 0-valid-EPC location result.
 */
export function removeInvalidObservationsFromAnalysis(
  dataset: SharedDomainDataset,
  doc: StocktakeDocument,
  locationEntry: StocktakeLocationEntry,
  currentAnalysis: StocktakeLocationAnalysis,
  epcCodesToRemove: string[]
): StocktakeLocationAnalysis {
  const removeSet = new Set(epcCodesToRemove.map(normalizeCode));
  const invalidSet = new Set(currentAnalysis.invalidEpcCodes.map(normalizeCode));

  // Only allow removing codes that are actually in the invalid observation list
  const remainingRawCodes = currentAnalysis.rawObservedEpcCodes.filter((code) => {
    const norm = normalizeCode(code);
    return !(removeSet.has(norm) && invalidSet.has(norm));
  });

  const becameEmptyByInvalidRemoval =
    currentAnalysis.rawObservedEpcCodes.length > 0 &&
    remainingRawCodes.length === 0;

  return analyzeLocationObservation(
    dataset,
    doc,
    locationEntry,
    remainingRawCodes,
    {
      // P5-F03: Do NOT auto-flip isZeroCaptureConfirmed to true!
      isZeroCaptureConfirmed: currentAnalysis.isZeroCaptureConfirmed,
      hadInvalidOnlyRemoval:
        becameEmptyByInvalidRemoval || Boolean(currentAnalysis.hadInvalidOnlyRemoval),
      emptyAfterInvalidRemovalConfirmed: becameEmptyByInvalidRemoval
        ? false
        : Boolean(currentAnalysis.emptyAfterInvalidRemovalConfirmed),
      analyzedAt: new Date().toISOString(),
    }
  );
}
