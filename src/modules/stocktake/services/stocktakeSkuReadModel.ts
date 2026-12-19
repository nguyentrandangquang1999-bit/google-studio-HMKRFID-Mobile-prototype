import {
  ExpectedSnapshotEpc,
  isStocktakeFinalized,
  isStocktakeReadOnly,
  ObservedStocktakeEpc,
  StocktakeCorrectionIntent,
  StocktakeCorrectionIntentType,
  StocktakeDocument,
  StocktakeEpcValidationOutcome,
  StocktakeLocationAnalysis,
  StocktakeLocationEntry,
  StocktakeLocationProgressStatus,
  StocktakeSkuAnalysisGroup,
  StocktakeStatus,
} from '../../../domain/models/stocktake';
import {
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';
import { resolveLeafLocationHierarchy } from '../../location-transfer/services/locationHierarchyService';
import { revalidateLocationAnalysisAgainstCurrentDomain } from './stocktakeDiscrepancyAnalyzer';
import { resolveStocktakeLocationScope } from './stocktakeSnapshotService';

export type StocktakeComparisonTabKey =
  | 'EXPECTED'
  | 'ACTUAL'
  | 'MISSING'
  | 'EXCESS';

export type StocktakeComparisonTabTone =
  | 'NEUTRAL'
  | 'SUCCESS'
  | 'WARNING'
  | 'EXCESS';

export interface StocktakeComparisonEpcRow {
  rowKey: string;
  epcId: string | null;
  epcCode: string;
  skuCode: string;
  productName: string;
  statusBadgeLabel: string | null;
  statusBadgeTone: 'NEUTRAL' | 'SUCCESS' | 'WARNING' | 'EXCESS' | 'INFO';
  detailNote: string | null;
  secondaryMeta: string | null;
  isStaleOrConflict: boolean;
}

export interface StocktakeComparisonTabDescriptor {
  key: StocktakeComparisonTabKey;
  label: string;
  count: number;
  paddedCount: string;
  tone: StocktakeComparisonTabTone;
  items: StocktakeComparisonEpcRow[];
  emptyMessage: string;
  bannerTone: 'INFO' | 'WARNING' | null;
  bannerText: string | null;
}

export interface StocktakeSkuComparisonViewModel {
  skuKey: string;
  skuCode: string;
  productName: string;
  expectedCount: number;
  actualCount: number;
  missingCount: number;
  excessCount: number;
  isLocationScanned: boolean;
  isFinalized: boolean;
  isCreatePreview: boolean;
  tabs: StocktakeComparisonTabDescriptor[];
  defaultTab: StocktakeComparisonTabKey;
}

export interface StocktakeLocationPreviewReadModel {
  locationId: string;
  binName: string;
  parentLocationPath: string;
  locationPathSnapshot: string;
  expectedEpcCount: number;
  skuGroups: StocktakeSkuAnalysisGroup[];
  unscannedGroups: StocktakeSkuAnalysisGroup[];
  validGroups: StocktakeSkuAnalysisGroup[];
  invalidGroups: StocktakeSkuAnalysisGroup[];
  isScanned: false;
  isPreview: true;
}

export interface StocktakeLocationResultReadModel {
  locationId: string;
  binName: string;
  parentLocationPath: string;
  locationPathSnapshot: string;
  expectedEpcCount: number;
  isScanned: boolean;
  isFinalized: boolean;
  sourceKind: 'WORKING_ANALYSIS' | 'CONFIRMED_RESULT' | 'SNAPSHOT_UNSCANNED';
  skuGroups: StocktakeSkuAnalysisGroup[];
  unscannedGroups: StocktakeSkuAnalysisGroup[];
  validGroups: StocktakeSkuAnalysisGroup[];
  invalidGroups: StocktakeSkuAnalysisGroup[];
  correctionIntents: StocktakeCorrectionIntent[];
  staleWarnings: string[];
  blockingInconsistencies: string[];
}

export function formatTabCountTwoDigits(count: number): string {
  const safe = Math.max(0, Math.floor(count));
  return String(safe).padStart(2, '0');
}

function buildUnscannedGroupsFromExpectedEpcs(
  expectedEpcs: ExpectedSnapshotEpc[]
): StocktakeSkuAnalysisGroup[] {
  const bySku = new Map<string, ExpectedSnapshotEpc[]>();

  for (const epc of expectedEpcs) {
    const existing = bySku.get(epc.skuId);
    if (existing) {
      existing.push(epc);
    } else {
      bySku.set(epc.skuId, [epc]);
    }
  }

  const groups: StocktakeSkuAnalysisGroup[] = [];
  for (const [skuId, skuEpcs] of bySku.entries()) {
    const sorted = [...skuEpcs].sort((a, b) =>
      a.epcCode.localeCompare(b.epcCode)
    );
    const sample = sorted[0];
    const epcIds = sorted.map((e) => e.epcId);

    groups.push({
      skuKey: skuId,
      skuId,
      skuCode: sample.skuCode,
      productName: sample.productName,
      expectedEpcs: sorted,
      validObservedEpcs: [],
      invalidObservedEpcs: [],
      matchedEpcIds: [],
      // Unscanned location has NOT been scanned yet -> do NOT conclude missing/LOST
      missingEpcIds: [],
      unobservedExpectedEpcIds: epcIds,
      excessEpcIds: [],
      discrepancyKind: 'UNSCANNED',
      primaryTab: 'UNSCANNED',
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

  return groups.sort((a, b) => a.skuCode.localeCompare(b.skuCode));
}

/**
 * Pure Read-Only Live Inventory Preview for Create Stocktake screen (Refinement #12 REQ-01).
 * - Supports ALL 4 flexible scope levels (Kho -> Phòng -> Kệ -> Ô) using the EXACT same
 *   descendant resolution & eligibility criteria as captureLocationExpectedSnapshot.
 * - Deduplicates expected EPCs by canonical epc.id (never double-counts across nested descendants).
 * - Excludes Non-RFID, Temp/Returned, SOLD, LOST, DISPOSED, IN_TRANSIT, and foreign-warehouse EPCs.
 * - NEVER creates a Stocktake Document, NEVER freezes an Official Snapshot, NEVER mutates repository.
 */
export function buildLiveLocationInventoryPreview(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  locationId: string
): StocktakeLocationPreviewReadModel | null {
  if (!activeWarehouseId || !locationId) return null;

  const scope = resolveStocktakeLocationScope(
    dataset,
    activeWarehouseId,
    locationId
  );
  if (
    !scope.valid ||
    !scope.scopeId ||
    !scope.scopeLevel ||
    !scope.displayName ||
    !scope.fullPath
  ) {
    return null;
  }

  const descendantSet = new Set(scope.descendantLocationIds ?? []);
  const skuMap = new Map(dataset.skus.map((s) => [s.id, s]));
  const seenEpcIds = new Set<string>();
  const previewEpcs: ExpectedSnapshotEpc[] = [];

  for (const epc of dataset.epcs) {
    if (seenEpcIds.has(epc.id)) continue;
    if (epc.warehouseId !== activeWarehouseId) continue;
    if (epc.lifecycleState !== 'ACTIVE') continue;
    if (epc.activeTransferId) continue;

    if (scope.scopeLevel === 'BIN') {
      if (epc.locationId !== scope.scopeId) continue;
    } else if (scope.scopeLevel === 'ROOM' || scope.scopeLevel === 'SHELF') {
      if (!epc.locationId || !descendantSet.has(epc.locationId)) continue;
    }

    const sku = skuMap.get(epc.skuId);
    if (!sku || sku.trackingMode !== TrackingMode.RFID) continue;

    seenEpcIds.add(epc.id);
    previewEpcs.push({
      epcId: epc.id,
      epcCode: epc.epcCode,
      skuId: sku.id,
      skuCode: sku.code,
      productName: sku.name,
      warehouseIdAtSnapshot: activeWarehouseId,
      locationIdAtSnapshot: epc.locationId ?? '',
      lifecycleStateAtSnapshot: epc.lifecycleState,
    });
  }

  previewEpcs.sort((a, b) => a.epcCode.localeCompare(b.epcCode));
  const unscannedGroups = buildUnscannedGroupsFromExpectedEpcs(previewEpcs);

  return {
    locationId: scope.scopeId,
    binName: scope.displayName,
    parentLocationPath: scope.parentLocationPath ?? '',
    locationPathSnapshot: scope.fullPath,
    expectedEpcCount: previewEpcs.length,
    skuGroups: unscannedGroups,
    unscannedGroups,
    validGroups: [],
    invalidGroups: [],
    isScanned: false,
    isPreview: true,
  };
}

/**
 * Pure Read-Only Location Result Read Model for Stocktake Detail & Drill-down (Góp ý #1.1 / P5-UX-009..010).
 * - Priority:
 *   1. Active unconfirmed workingAnalysis for this location (revalidated if DRAFT).
 *   2. Persisted confirmedResult (revalidated if DRAFT, frozen untouched if COMPLETED/SUBMITTED).
 *   3. Immutable Snapshot expectedEpcs (NOT_SCANNED — never re-queried from live inventory!).
 */
export function buildLocationResultReadModel(
  dataset: SharedDomainDataset,
  doc: StocktakeDocument,
  locationEntry: StocktakeLocationEntry,
  workingAnalysisIfActive?: StocktakeLocationAnalysis | null
): StocktakeLocationResultReadModel {
  const isFinalized = isStocktakeFinalized(doc.status);
  const isCancelled = doc.status === StocktakeStatus.CANCELLED;
  const isReadOnly = isStocktakeReadOnly(doc.status);

  // For CANCELLED documents, always source strictly from frozen cancellation snapshot when available
  const effectiveLocationEntry =
    isCancelled && doc.cancellationSnapshot?.frozenData?.selectedLocations
      ? doc.cancellationSnapshot.frozenData.selectedLocations.find(
          (l) => l.locationId === locationEntry.locationId
        ) ?? locationEntry
      : locationEntry;

  const activeDraftWorkingAnalysis =
    !isReadOnly &&
    workingAnalysisIfActive &&
    workingAnalysisIfActive.locationId === effectiveLocationEntry.locationId
      ? workingAnalysisIfActive
      : !isReadOnly && effectiveLocationEntry.draftWorkingResult
        ? effectiveLocationEntry.draftWorkingResult
        : null;

  if (activeDraftWorkingAnalysis) {
    const effective = revalidateLocationAnalysisAgainstCurrentDomain(
      dataset,
      doc,
      effectiveLocationEntry,
      activeDraftWorkingAnalysis
    );
    return {
      locationId: effectiveLocationEntry.locationId,
      binName: effectiveLocationEntry.binName,
      parentLocationPath: effectiveLocationEntry.parentLocationPath,
      locationPathSnapshot: effectiveLocationEntry.locationPathSnapshot,
      expectedEpcCount: effectiveLocationEntry.expectedEpcs.length,
      isScanned: true,
      isFinalized: false,
      sourceKind: 'WORKING_ANALYSIS',
      skuGroups: effective.skuGroups,
      unscannedGroups: effective.skuGroups.filter(
        (g) => g.primaryTab === 'UNSCANNED'
      ),
      validGroups: effective.skuGroups.filter((g) => g.primaryTab === 'VALID'),
      invalidGroups: effective.skuGroups.filter(
        (g) => g.primaryTab === 'INVALID'
      ),
      correctionIntents: effective.correctionIntents,
      staleWarnings: effective.staleWarnings,
      blockingInconsistencies: effective.blockingInconsistencies ?? [],
    };
  }

  if (
    effectiveLocationEntry.progressStatus ===
      StocktakeLocationProgressStatus.CONFIRMED &&
    effectiveLocationEntry.confirmedResult
  ) {
    const effective = isReadOnly
      ? effectiveLocationEntry.confirmedResult
      : revalidateLocationAnalysisAgainstCurrentDomain(
          dataset,
          doc,
          effectiveLocationEntry,
          effectiveLocationEntry.confirmedResult
        );

    return {
      locationId: effectiveLocationEntry.locationId,
      binName: effectiveLocationEntry.binName,
      parentLocationPath: effectiveLocationEntry.parentLocationPath,
      locationPathSnapshot: effectiveLocationEntry.locationPathSnapshot,
      expectedEpcCount: effectiveLocationEntry.expectedEpcs.length,
      isScanned: true,
      isFinalized: isReadOnly,
      sourceKind: 'CONFIRMED_RESULT',
      skuGroups: effective.skuGroups,
      unscannedGroups: effective.skuGroups.filter(
        (g) => g.primaryTab === 'UNSCANNED'
      ),
      validGroups: effective.skuGroups.filter((g) => g.primaryTab === 'VALID'),
      invalidGroups: effective.skuGroups.filter(
        (g) => g.primaryTab === 'INVALID'
      ),
      correctionIntents: effective.correctionIntents,
      staleWarnings: effective.staleWarnings,
      blockingInconsistencies: effective.blockingInconsistencies ?? [],
    };
  }

  // NOT_SCANNED: derive strictly from immutable Snapshot expectedEpcs (never live inventory)
  const unscannedGroups = buildUnscannedGroupsFromExpectedEpcs(
    effectiveLocationEntry.expectedEpcs
  );

  return {
    locationId: effectiveLocationEntry.locationId,
    binName: effectiveLocationEntry.binName,
    parentLocationPath: effectiveLocationEntry.parentLocationPath,
    locationPathSnapshot: effectiveLocationEntry.locationPathSnapshot,
    expectedEpcCount: effectiveLocationEntry.expectedEpcs.length,
    isScanned: false,
    isFinalized: isReadOnly,
    sourceKind: 'SNAPSHOT_UNSCANNED',
    skuGroups: unscannedGroups,
    unscannedGroups,
    validGroups: [],
    invalidGroups: [],
    correctionIntents: [],
    staleWarnings: [],
    blockingInconsistencies: [],
  };
}

function getWarehouseName(
  dataset: SharedDomainDataset | undefined,
  warehouseId: string | null | undefined
): string {
  if (!warehouseId) return 'Chưa xác định';
  const wh = dataset?.warehouses.find((w) => w.id === warehouseId);
  return wh ? wh.name : warehouseId;
}

function getLocationLabel(
  dataset: SharedDomainDataset | undefined,
  locationId: string | null | undefined
): string {
  if (!locationId) return 'Chưa gán vị trí';
  if (!dataset) return locationId;
  const hierarchy = resolveLeafLocationHierarchy(dataset, locationId);
  if (hierarchy) return hierarchy.fullPath;
  const loc = dataset.locations.find((l) => l.id === locationId);
  return loc ? loc.name : locationId;
}

function describeObservedActualEpc(
  obs: ObservedStocktakeEpc,
  dataset?: SharedDomainDataset
): {
  statusBadgeLabel: string;
  statusBadgeTone: StocktakeComparisonEpcRow['statusBadgeTone'];
  detailNote: string | null;
  secondaryMeta: string | null;
  isStaleOrConflict: boolean;
} {
  if (obs.currentStateInconsistent && obs.currentStateWarning) {
    return {
      statusBadgeLabel: obs.matchesExpectedSnapshot
        ? 'Khớp (cần rà soát)'
        : 'Dư (cần rà soát)',
      statusBadgeTone: 'WARNING',
      detailNote: obs.currentStateWarning,
      secondaryMeta: obs.sourceLocationIdAtObservation
        ? `Gốc hệ thống: ${getLocationLabel(dataset, obs.sourceLocationIdAtObservation)}`
        : null,
      isStaleOrConflict: true,
    };
  }

  switch (obs.outcome) {
    case StocktakeEpcValidationOutcome.VALID_EXPECTED:
      return {
        statusBadgeLabel: 'Khớp dự kiến',
        statusBadgeTone: 'SUCCESS',
        detailNote: null,
        secondaryMeta: null,
        isStaleOrConflict: false,
      };
    case StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_WAREHOUSE: {
      const originWh = getWarehouseName(dataset, obs.sourceWarehouseIdAtObservation);
      const originLoc = obs.sourceLocationIdAtObservation
        ? getLocationLabel(dataset, obs.sourceLocationIdAtObservation)
        : originWh;
      return {
        statusBadgeLabel: 'Dư — Auto-fix (kho khác)',
        statusBadgeTone: 'EXCESS',
        detailNote:
          'Từ kho khác — Auto-fix dự kiến: tạo PĐC ngầm (chưa điều chỉnh tồn kho).',
        secondaryMeta: `Nguồn hệ thống: ${originLoc}`,
        isStaleOrConflict: false,
      };
    }
    case StocktakeEpcValidationOutcome.VALID_EXCESS_WRONG_LOCATION:
      return {
        statusBadgeLabel: 'Dư — Sai vị trí',
        statusBadgeTone: 'EXCESS',
        detailNote:
          'Sai vị trí trong cùng kho — dự kiến cập nhật vị trí (chưa điều chỉnh tồn kho).',
        secondaryMeta: `Vị trí cũ: ${getLocationLabel(dataset, obs.sourceLocationIdAtObservation)}`,
        isStaleOrConflict: false,
      };
    case StocktakeEpcValidationOutcome.VALID_EXCESS_UNASSIGNED_LOCATION:
      return {
        statusBadgeLabel: 'Dư — Chưa gán vị trí',
        statusBadgeTone: 'EXCESS',
        detailNote:
          'EPC đang chưa gán vị trí trong kho — dự kiến gán vị trí (chưa điều chỉnh tồn kho).',
        secondaryMeta: `Kho hiện tại: ${getWarehouseName(dataset, obs.sourceWarehouseIdAtObservation)}`,
        isStaleOrConflict: false,
      };
    case StocktakeEpcValidationOutcome.VALID_FOUND_LOST_CANDIDATE:
      return {
        statusBadgeLabel: 'Dư — Đang ở trạng thái Mất',
        statusBadgeTone: 'EXCESS',
        detailNote:
          'EPC đang ở trạng thái Mất — dự kiến đề xuất khôi phục (chưa kích hoạt lại).',
        secondaryMeta: obs.sourceLocationIdAtObservation
          ? `Vị trí gần nhất: ${getLocationLabel(dataset, obs.sourceLocationIdAtObservation)}`
          : null,
        isStaleOrConflict: false,
      };
    default:
      return {
        statusBadgeLabel: obs.matchesExpectedSnapshot ? 'Khớp dự kiến' : 'Dư',
        statusBadgeTone: obs.matchesExpectedSnapshot ? 'SUCCESS' : 'EXCESS',
        detailNote: obs.reason ?? null,
        secondaryMeta: null,
        isStaleOrConflict: false,
      };
  }
}

function describeMissingExpectedEpc(
  exp: ExpectedSnapshotEpc,
  options: {
    isFinalized: boolean;
    dataset?: SharedDomainDataset;
    correctionIntents?: StocktakeCorrectionIntent[];
  }
): {
  statusBadgeLabel: string;
  statusBadgeTone: StocktakeComparisonEpcRow['statusBadgeTone'];
  detailNote: string;
  secondaryMeta: string | null;
  isStaleOrConflict: boolean;
} {
  const intents = (options.correctionIntents ?? []).filter(
    (i) => i.epcId === exp.epcId
  );

  // 1. Cross-location conflict takes precedence
  const conflictIntent = intents.find(
    (i) =>
      i.intentType ===
      StocktakeCorrectionIntentType.CROSS_LOCATION_CONFLICT_REVIEW
  );
  if (conflictIntent) {
    return {
      statusBadgeLabel: 'Xung đột đa vị trí',
      statusBadgeTone: 'WARNING',
      detailNote: conflictIntent.summaryText,
      secondaryMeta: null,
      isStaleOrConflict: true,
    };
  }

  // 2. Misplaced EPC physically found at another checked location in the same stocktake
  const relocatedInSameDoc = intents.find(
    (i) =>
      i.intentType ===
        StocktakeCorrectionIntentType.POTENTIAL_LOCATION_CORRECTION &&
      i.observedContext.locationId &&
      i.observedContext.locationId !== exp.locationIdAtSnapshot
  );
  if (relocatedInSameDoc) {
    return {
      statusBadgeLabel: 'Tìm thấy ở vị trí khác',
      statusBadgeTone: 'INFO',
      detailNote:
        relocatedInSameDoc.summaryText ||
        `Đã quét thấy tại ${relocatedInSameDoc.observedContext.locationPath ?? relocatedInSameDoc.observedContext.locationId} — không đề xuất đánh dấu Mất.`,
      secondaryMeta: relocatedInSameDoc.observedContext.locationPath
        ? `Quét thấy tại: ${relocatedInSameDoc.observedContext.locationPath}`
        : null,
      isStaleOrConflict: false,
    };
  }

  // 3. Stale snapshot review (moved/sold/transferred after snapshot)
  const staleIntent = intents.find(
    (i) => i.intentType === StocktakeCorrectionIntentType.STALE_SNAPSHOT_REVIEW
  );
  if (staleIntent) {
    const state = staleIntent.currentDomainContext.lifecycleState;
    const whId = staleIntent.currentDomainContext.warehouseId;
    const locId = staleIntent.currentDomainContext.locationId;
    let label = 'Cần rà soát';
    if (state === 'SOLD') {
      label = 'Đã bán';
    } else if (state === 'IN_TRANSIT') {
      label = 'Đã điều chuyển';
    } else if (state === 'DISPOSED') {
      label = 'Đã xuất hủy';
    } else if (whId && whId !== exp.warehouseIdAtSnapshot) {
      label = 'Đã đổi kho';
    } else if (locId !== exp.locationIdAtSnapshot) {
      label = 'Đã thay đổi vị trí';
    }
    return {
      statusBadgeLabel: label,
      statusBadgeTone: 'WARNING',
      detailNote: staleIntent.summaryText,
      secondaryMeta:
        !options.isFinalized && locId
          ? `Vị trí hiện tại: ${getLocationLabel(options.dataset, locId)}`
          : null,
      isStaleOrConflict: true,
    };
  }

  // 4. For non-finalized DRAFT views without explicit intent, inspect live state truthfully
  if (!options.isFinalized && options.dataset) {
    const liveEpc = options.dataset.epcs.find((e) => e.id === exp.epcId);
    if (liveEpc) {
      if (liveEpc.lifecycleState === 'SOLD') {
        return {
          statusBadgeLabel: 'Đã bán',
          statusBadgeTone: 'WARNING',
          detailNote:
            'EPC đã bán sau thời điểm chụp Snapshot — chuyển rà soát, không đề xuất đánh dấu Mất.',
          secondaryMeta: null,
          isStaleOrConflict: true,
        };
      }
      if (liveEpc.lifecycleState === 'IN_TRANSIT' || liveEpc.activeTransferId) {
        return {
          statusBadgeLabel: 'Đã điều chuyển',
          statusBadgeTone: 'WARNING',
          detailNote:
            'EPC đang điều chuyển sau thời điểm chụp Snapshot — chuyển rà soát, không đề xuất đánh dấu Mất.',
          secondaryMeta: null,
          isStaleOrConflict: true,
        };
      }
      if (
        liveEpc.warehouseId !== exp.warehouseIdAtSnapshot ||
        liveEpc.locationId !== exp.locationIdAtSnapshot
      ) {
        return {
          statusBadgeLabel: 'Đã thay đổi vị trí',
          statusBadgeTone: 'WARNING',
          detailNote:
            'EPC đã thay đổi vị trí sau thời điểm chụp Snapshot — chuyển rà soát, không đề xuất đánh dấu Mất.',
          secondaryMeta: `Vị trí hiện tại: ${getLocationLabel(options.dataset, liveEpc.locationId)}`,
          isStaleOrConflict: true,
        };
      }
    }
  }

  // 5. Standard missing active EPC (still pending authority — never automatically LOST)
  return {
    statusBadgeLabel: 'Chưa tìm thấy',
    statusBadgeTone: 'WARNING',
    detailNote:
      'EPC có trong Snapshot dự kiến nhưng chưa ghi nhận khi quét (chưa tự động đánh dấu Mất).',
    secondaryMeta: null,
    isStaleOrConflict: false,
  };
}

/**
 * Builds the canonical SKU EPC Comparison View Model for StocktakeEpcDetailScreen (Góp ý #1 / P5-UX-001..003).
 * Handles ALL 6 business cases deterministically:
 * - Case A (Đủ): [Dự kiến (N)] [Thực tế (N)]
 * - Case B (Thiếu): [Dự kiến (N)] [Thực tế (M)] [Thiếu (K)]
 * - Case C (Dư): [Dự kiến (N)] [Thực tế (M)] [Dư (K)]
 * - Case D (Dư với Expected = 0): [Dự kiến (00)] [Thực tế (M)] [Dư (M)]
 * - Case E (Chưa quét):
 *     - Unscanned location (isLocationScanned = false): [Dự kiến (N)] [Thực tế (00)] (NO Thiếu tab!)
 *     - Scanned / Confirmed with 0 actuals (isLocationScanned = true): [Dự kiến (N)] [Thực tế (00)] [Thiếu (N)]
 * - Case F (Mixed Discrepancy): [Dự kiến (N)] [Thực tế (M)] [Thiếu (K)] [Dư (J)]
 */
export function buildSkuEpcComparisonViewModel(
  group: StocktakeSkuAnalysisGroup,
  options: {
    isLocationScanned: boolean;
    isFinalized: boolean;
    isCreatePreview?: boolean;
    dataset?: SharedDomainDataset;
    correctionIntents?: StocktakeCorrectionIntent[];
    initialTab?: StocktakeComparisonTabKey;
  }
): StocktakeSkuComparisonViewModel {
  const isCreatePreview = Boolean(options.isCreatePreview);
  const matchedIdSet = new Set(group.matchedEpcIds);
  const missingIdSet = new Set(group.missingEpcIds);
  const excessIdSet = new Set(group.excessEpcIds);
  const observedByEpcId = new Map<string, ObservedStocktakeEpc>();
  for (const obs of group.validObservedEpcs) {
    if (obs.epcId) observedByEpcId.set(obs.epcId, obs);
  }

  // 1. EXPECTED TAB — strictly immutable Snapshot (or live preview in Create Preview)
  const expectedRows: StocktakeComparisonEpcRow[] = group.expectedEpcs.map(
    (exp) => {
      if (isCreatePreview) {
        // Phase 08 Refinement #12 REQ-05: Hide redundant 'Dự kiến (tạm tính)' badge in Dự kiến preview tab
        return {
          rowKey: `EXP-${exp.epcId}`,
          epcId: exp.epcId,
          epcCode: exp.epcCode,
          skuCode: exp.skuCode,
          productName: exp.productName,
          statusBadgeLabel: null,
          statusBadgeTone: 'NEUTRAL',
          detailNote: null,
          secondaryMeta: null,
          isStaleOrConflict: false,
        };
      }

      if (!options.isLocationScanned) {
        // Unscanned location on StocktakeDetailScreen: truthful Snapshot entry, check drift only if DRAFT
        let driftNote: string | null = null;
        if (!options.isFinalized && options.dataset) {
          const live = options.dataset.epcs.find((e) => e.id === exp.epcId);
          const expectedSnapshotLoc = exp.locationIdAtSnapshot || null;
          if (
            live &&
            (live.lifecycleState !== 'ACTIVE' ||
              live.warehouseId !== exp.warehouseIdAtSnapshot ||
              (live.locationId ?? null) !== expectedSnapshotLoc)
          ) {
            driftNote =
              'Trạng thái/vị trí hệ thống hiện tại đã thay đổi sau khi chụp Snapshot.';
          }
        }
        // Phase 08 Refinement #12 REQ-05: Hide redundant 'Chưa quét' badge; preserve meaningful drift badge
        return {
          rowKey: `EXP-${exp.epcId}`,
          epcId: exp.epcId,
          epcCode: exp.epcCode,
          skuCode: exp.skuCode,
          productName: exp.productName,
          statusBadgeLabel: driftNote ? 'Snapshot (đã đổi thực tế)' : null,
          statusBadgeTone: driftNote ? 'WARNING' : 'NEUTRAL',
          detailNote: driftNote,
          secondaryMeta: null,
          isStaleOrConflict: Boolean(driftNote),
        };
      }

      if (matchedIdSet.has(exp.epcId)) {
        const obs = observedByEpcId.get(exp.epcId);
        const hasDrift = Boolean(obs?.currentStateInconsistent);
        return {
          rowKey: `EXP-${exp.epcId}`,
          epcId: exp.epcId,
          epcCode: exp.epcCode,
          skuCode: exp.skuCode,
          productName: exp.productName,
          statusBadgeLabel: hasDrift ? 'Khớp (lệch trạng thái)' : 'Đã quét khớp',
          statusBadgeTone: hasDrift ? 'WARNING' : 'SUCCESS',
          detailNote: hasDrift ? (obs?.currentStateWarning ?? null) : null,
          secondaryMeta: null,
          isStaleOrConflict: hasDrift,
        };
      }

      // Expected EPC not present in actuals after scanning
      const missingInfo = describeMissingExpectedEpc(exp, {
        isFinalized: options.isFinalized,
        dataset: options.dataset,
        correctionIntents: options.correctionIntents,
      });
      return {
        rowKey: `EXP-${exp.epcId}`,
        epcId: exp.epcId,
        epcCode: exp.epcCode,
        skuCode: exp.skuCode,
        productName: exp.productName,
        statusBadgeLabel: missingInfo.statusBadgeLabel,
        statusBadgeTone: missingInfo.statusBadgeTone,
        detailNote: missingInfo.detailNote,
        secondaryMeta: missingInfo.secondaryMeta,
        isStaleOrConflict: missingInfo.isStaleOrConflict,
      };
    }
  );

  // 2. ACTUAL TAB — strictly accepted validObservedEpcs (never invalid / never unrecorded raw)
  const actualRows: StocktakeComparisonEpcRow[] = group.validObservedEpcs.map(
    (obs) => {
      const desc = describeObservedActualEpc(obs, options.dataset);
      return {
        rowKey: `ACT-${obs.epcCode}`,
        epcId: obs.epcId,
        epcCode: obs.epcCode,
        skuCode: obs.skuCode ?? group.skuCode,
        productName: obs.productName ?? group.productName,
        statusBadgeLabel: desc.statusBadgeLabel,
        statusBadgeTone: desc.statusBadgeTone,
        detailNote: desc.detailNote,
        secondaryMeta: desc.secondaryMeta,
        isStaleOrConflict: desc.isStaleOrConflict,
      };
    }
  );

  // 3. MISSING TAB — strictly when location HAS been scanned AND missingEpcIds.length > 0
  const missingSourceEpcs = options.isLocationScanned
    ? group.expectedEpcs.filter((e) => missingIdSet.has(e.epcId))
    : [];
  const missingRows: StocktakeComparisonEpcRow[] = missingSourceEpcs.map(
    (exp) => {
      const desc = describeMissingExpectedEpc(exp, {
        isFinalized: options.isFinalized,
        dataset: options.dataset,
        correctionIntents: options.correctionIntents,
      });
      // Phase 08 Refinement #12 REQ-05: In Thiếu tab, suppress redundant plain 'Chưa tìm thấy' badge;
      // preserve differentiated stale/conflict/relocated badges (e.g., 'Đã thay đổi vị trí', 'Đã bán', etc.)
      const suppressPlainMissingBadge =
        !desc.isStaleOrConflict && desc.statusBadgeLabel === 'Chưa tìm thấy';
      return {
        rowKey: `MIS-${exp.epcId}`,
        epcId: exp.epcId,
        epcCode: exp.epcCode,
        skuCode: exp.skuCode,
        productName: exp.productName,
        statusBadgeLabel: suppressPlainMissingBadge
          ? null
          : desc.statusBadgeLabel,
        statusBadgeTone: desc.statusBadgeTone,
        detailNote: desc.detailNote,
        secondaryMeta: desc.secondaryMeta,
        isStaleOrConflict: desc.isStaleOrConflict,
      };
    }
  );

  // 4. EXCESS TAB — accepted valid EPCs not in expected snapshot
  const excessSourceEpcs = group.validObservedEpcs.filter(
    (obs) => obs.epcId && excessIdSet.has(obs.epcId)
  );
  const excessRows: StocktakeComparisonEpcRow[] = excessSourceEpcs.map(
    (obs) => {
      const desc = describeObservedActualEpc(obs, options.dataset);
      // Preserve differentiated root-cause excess badges ('Dư — Sai vị trí', etc.), suppress bare generic 'Dư'
      const suppressGenericExcessBadge = desc.statusBadgeLabel === 'Dư';
      return {
        rowKey: `EXC-${obs.epcCode}`,
        epcId: obs.epcId,
        epcCode: obs.epcCode,
        skuCode: obs.skuCode ?? group.skuCode,
        productName: obs.productName ?? group.productName,
        statusBadgeLabel: suppressGenericExcessBadge
          ? null
          : desc.statusBadgeLabel,
        statusBadgeTone: desc.statusBadgeTone,
        detailNote: desc.detailNote,
        secondaryMeta: desc.secondaryMeta,
        isStaleOrConflict: desc.isStaleOrConflict,
      };
    }
  );

  const tabs: StocktakeComparisonTabDescriptor[] = [
    {
      key: 'EXPECTED',
      label: 'Dự kiến',
      count: expectedRows.length,
      paddedCount: formatTabCountTwoDigits(expectedRows.length),
      tone: 'NEUTRAL',
      items: expectedRows,
      emptyMessage:
        'Không có EPC nào được dự kiến cho SKU này tại vị trí kiểm kê.',
      bannerTone: 'INFO',
      bannerText: isCreatePreview
        ? 'Danh sách EPC dự kiến tạm tính từ tồn kho hiện tại — sẽ được chốt Snapshot khi tạo phiếu.'
        : 'Danh sách EPC dự kiến theo Snapshot cố định tại thời điểm tạo phiếu kiểm kê.',
    },
    {
      key: 'ACTUAL',
      label: 'Thực tế',
      count: actualRows.length,
      paddedCount: formatTabCountTwoDigits(actualRows.length),
      tone: 'SUCCESS',
      items: actualRows,
      emptyMessage: 'Chưa ghi nhận EPC thực tế.',
      bannerTone: null,
      bannerText: null,
    },
  ];

  if (options.isLocationScanned && missingRows.length > 0) {
    const hasPendingLost = group.pendingMarkLostCount > 0;
    const hasStaleMissing = group.staleStateMissingCount > 0;
    tabs.push({
      key: 'MISSING',
      label: 'Thiếu',
      count: missingRows.length,
      paddedCount: formatTabCountTwoDigits(missingRows.length),
      tone: 'WARNING',
      items: missingRows,
      emptyMessage: 'Không có EPC thiếu cho SKU này.',
      bannerTone: hasStaleMissing ? 'WARNING' : 'INFO',
      bannerText: hasStaleMissing
        ? 'Một số EPC thiếu đã thay đổi vị trí/trạng thái sau thời điểm chụp Snapshot — đã chuyển rà soát, không đề xuất đánh dấu Mất.'
        : hasPendingLost
          ? 'Các EPC nằm trong Snapshot dự kiến nhưng chưa tìm thấy khi quét (chưa tự động đánh dấu Mất).'
          : 'Các EPC thiếu đã được đối soát theo kết quả kiểm kê vị trí.',
    });
  }

  if (excessRows.length > 0) {
    tabs.push({
      key: 'EXCESS',
      label: 'Dư',
      count: excessRows.length,
      paddedCount: formatTabCountTwoDigits(excessRows.length),
      tone: 'EXCESS',
      items: excessRows,
      emptyMessage: 'Không có EPC dư cho SKU này.',
      bannerTone: 'INFO',
      bannerText:
        'Các EPC hợp lệ được quét thấy nhưng không nằm trong Snapshot dự kiến của vị trí này (chưa điều chỉnh tồn kho tự động).',
    });
  }

  const availableKeys = new Set(tabs.map((t) => t.key));
  const defaultTab: StocktakeComparisonTabKey =
    options.initialTab && availableKeys.has(options.initialTab)
      ? options.initialTab
      : !options.isLocationScanned || isCreatePreview
        ? 'EXPECTED'
        : group.discrepancyKind === 'EXCESS'
          ? 'EXCESS'
          : 'ACTUAL';

  return {
    skuKey: group.skuKey,
    skuCode: group.skuCode,
    productName: group.productName,
    expectedCount: expectedRows.length,
    actualCount: actualRows.length,
    missingCount: missingRows.length,
    excessCount: excessRows.length,
    isLocationScanned: options.isLocationScanned,
    isFinalized: options.isFinalized,
    isCreatePreview,
    tabs,
    defaultTab,
  };
}
