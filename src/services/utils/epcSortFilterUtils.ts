/**
 * Phase 07 R2.6 (GÓP Ý #5) — Global EPC & SKU Sort + Filter Pure Engine
 * Source Authority: HUMAN_BA_GLOBAL_SORT_FILTER_V1.0
 *
 * Canonical Pipeline:
 *   Authoritative Scoped List
 *     -> Active Result Tab
 *     -> Sort (assigns #01..#N sequence numbers on full scoped tab list)
 *     -> Search / QR Search (PARTIAL vs EXACT)
 *     -> Applied Filters
 *     -> Visible Results (preserving sorted-list sequence numbers!)
 *
 * Guarantees:
 * - Zero mutation to authoritative domain records or tab counters.
 * - Never fabricates timestamps for `SCANNED_DESC` / `SCANNED_ASC`.
 * - Identity-level discrepancy sort (`missingCount + excessCount`) never masks
 *   simultaneous missing & excess items as net zero.
 * - Scoped session memory preserves Search/Sort/Filter across Radar / QR / Detail
 *   round-trips without leaking across SKUs, documents, or warehouses.
 */

import {
  EpcSearchMatchMode,
  formatEpcSequenceNumber,
  IndexedEpcRow,
  normalizeEpcSearchQuery,
} from './epcListUtils';

export type EpcSortKey =
  | 'DEFAULT'
  | 'SCANNED_DESC'
  | 'SCANNED_ASC'
  | 'EPC_ASC'
  | 'EPC_DESC';

export type EpcSourceCategory =
  | 'IN_DOCUMENT'
  | 'OUT_OF_DOCUMENT'
  | 'AUTO_FIXED'
  | 'FOUND_LOST'
  | 'UNSCANNED';

export type EpcActionabilityCategory = 'REMOVABLE' | 'LOCKED';

export interface EpcFilterCriteria {
  invalidReasons: string[];
  lifecycleStates: string[];
  sources: EpcSourceCategory[];
  locations: string[];
  resolutionStatuses: string[];
  actionability: EpcActionabilityCategory[];
}

export const EMPTY_EPC_FILTERS: EpcFilterCriteria = {
  invalidReasons: [],
  lifecycleStates: [],
  sources: [],
  locations: [],
  resolutionStatuses: [],
  actionability: [],
};

export interface EpcSortFilterState {
  sortKey: EpcSortKey;
  filters: EpcFilterCriteria;
}

export const DEFAULT_EPC_SORT_FILTER_STATE: EpcSortFilterState = {
  sortKey: 'DEFAULT',
  filters: EMPTY_EPC_FILTERS,
};

export interface EpcSortableDescriptor<T> {
  getId: (item: T) => string;
  getEpcCode: (item: T) => string;
  /** Real recorded timestamp (ISO or epoch ms); null/undefined when never scanned */
  getScannedAt?: (item: T) => string | number | null | undefined;
  getInvalidReason?: (item: T) => string | null | undefined;
  getLifecycleState?: (item: T) => string | null | undefined;
  getSourceCategory?: (item: T) => EpcSourceCategory | null | undefined;
  getLocationLabel?: (item: T) => string | null | undefined;
  getResolutionStatus?: (item: T) => string | null | undefined;
  getActionability?: (item: T) => EpcActionabilityCategory | null | undefined;
}

export interface SortOptionDefinition<TKey extends string> {
  key: TKey;
  label: string;
  available?: boolean;
}

export interface FilterGroupDefinition {
  groupId: string;
  label: string;
  options: Array<{
    value: string;
    label: string;
    count?: number;
  }>;
}

export const EPC_SORT_LABELS: Record<EpcSortKey, string> = {
  DEFAULT: 'Mặc định',
  SCANNED_DESC: 'Quét gần nhất',
  SCANNED_ASC: 'Quét cũ nhất',
  EPC_ASC: 'Mã EPC: A–Z',
  EPC_DESC: 'Mã EPC: Z–A',
};

export const EPC_SOURCE_LABELS: Record<EpcSourceCategory, string> = {
  IN_DOCUMENT: 'Trong phiếu',
  OUT_OF_DOCUMENT: 'Ngoài phiếu',
  AUTO_FIXED: 'Đã Auto-fix',
  FOUND_LOST: 'Tìm thấy hàng mất',
  UNSCANNED: 'Chưa quét',
};

export const EPC_ACTIONABILITY_LABELS: Record<
  EpcActionabilityCategory,
  string
> = {
  REMOVABLE: 'Có thể loại bỏ',
  LOCKED: 'Đã khóa',
};

function parseTimestampMs(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

export function normalizeVietnameseSearch(input: string | null | undefined): string {
  return (input ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

export function countActiveEpcFilters(filters: EpcFilterCriteria): number {
  return (
    filters.invalidReasons.length +
    filters.lifecycleStates.length +
    filters.sources.length +
    filters.locations.length +
    filters.resolutionStatuses.length +
    filters.actionability.length
  );
}

export function countActiveEpcSortAndFilters(state: EpcSortFilterState): number {
  return (
    countActiveEpcFilters(state.filters) + (state.sortKey !== 'DEFAULT' ? 1 : 0)
  );
}

export function hasAnyRealEpcTimestamp<T>(
  items: readonly T[],
  getScannedAt?: (item: T) => string | number | null | undefined
): boolean {
  if (!getScannedAt) return false;
  for (let i = 0; i < items.length; i += 1) {
    if (parseTimestampMs(getScannedAt(items[i])) !== null) {
      return true;
    }
  }
  return false;
}

export function getAvailableEpcSortOptions<T>(
  items: readonly T[],
  descriptor: EpcSortableDescriptor<T>
): SortOptionDefinition<EpcSortKey>[] {
  const hasTimestamps = hasAnyRealEpcTimestamp(items, descriptor.getScannedAt);
  const options: SortOptionDefinition<EpcSortKey>[] = [
    { key: 'DEFAULT', label: EPC_SORT_LABELS.DEFAULT, available: true },
  ];
  if (hasTimestamps) {
    options.push(
      { key: 'SCANNED_DESC', label: EPC_SORT_LABELS.SCANNED_DESC, available: true },
      { key: 'SCANNED_ASC', label: EPC_SORT_LABELS.SCANNED_ASC, available: true }
    );
  }
  options.push(
    { key: 'EPC_ASC', label: EPC_SORT_LABELS.EPC_ASC, available: true },
    { key: 'EPC_DESC', label: EPC_SORT_LABELS.EPC_DESC, available: true }
  );
  return options;
}

export function getAvailableEpcFilterGroups<T>(
  items: readonly T[],
  descriptor: EpcSortableDescriptor<T>
): FilterGroupDefinition[] {
  const groups: FilterGroupDefinition[] = [];

  if (descriptor.getInvalidReason) {
    const counts = new Map<string, number>();
    for (const item of items) {
      const val = descriptor.getInvalidReason(item)?.trim();
      if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    if (counts.size > 0) {
      groups.push({
        groupId: 'invalidReasons',
        label: 'Lý do không hợp lệ',
        options: Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
          .map(([value, count]) => ({ value, label: value, count })),
      });
    }
  }

  if (descriptor.getSourceCategory) {
    const counts = new Map<EpcSourceCategory, number>();
    for (const item of items) {
      const val = descriptor.getSourceCategory(item);
      if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    if (counts.size > 1) {
      groups.push({
        groupId: 'sources',
        label: 'Nguồn EPC',
        options: Array.from(counts.entries()).map(([value, count]) => ({
          value,
          label: EPC_SOURCE_LABELS[value],
          count,
        })),
      });
    }
  }

  if (descriptor.getLifecycleState) {
    const counts = new Map<string, number>();
    for (const item of items) {
      const val = descriptor.getLifecycleState(item)?.trim();
      if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    if (counts.size > 0) {
      groups.push({
        groupId: 'lifecycleStates',
        label: 'Trạng thái EPC',
        options: Array.from(counts.entries())
          .sort((a, b) => a[0].localeCompare(b[0], 'vi'))
          .map(([value, count]) => ({ value, label: value, count })),
      });
    }
  }

  if (descriptor.getLocationLabel) {
    const counts = new Map<string, number>();
    for (const item of items) {
      const val = descriptor.getLocationLabel(item)?.trim();
      if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    if (counts.size > 1) {
      groups.push({
        groupId: 'locations',
        label: 'Vị trí',
        options: Array.from(counts.entries())
          .sort((a, b) => a[0].localeCompare(b[0], 'vi'))
          .map(([value, count]) => ({ value, label: value, count })),
      });
    }
  }

  if (descriptor.getResolutionStatus) {
    const counts = new Map<string, number>();
    for (const item of items) {
      const val = descriptor.getResolutionStatus(item)?.trim();
      if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    if (counts.size > 1) {
      groups.push({
        groupId: 'resolutionStatuses',
        label: 'Trạng thái xử lý',
        options: Array.from(counts.entries()).map(([value, count]) => ({
          value,
          label: value,
          count,
        })),
      });
    }
  }

  if (descriptor.getActionability) {
    const counts = new Map<EpcActionabilityCategory, number>();
    for (const item of items) {
      const val = descriptor.getActionability(item);
      if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    if (counts.size > 0) {
      groups.push({
        groupId: 'actionability',
        label: 'Khả năng thao tác',
        options: Array.from(counts.entries()).map(([value, count]) => ({
          value,
          label: EPC_ACTIONABILITY_LABELS[value],
          count,
        })),
      });
    }
  }

  return groups;
}

/**
 * Pure EPC presentation pipeline (AC-16..AC-25):
 * 1. Sort full scoped tab list deterministically -> assign sequence numbers `#01..#N`.
 * 2. Apply Search / QR Search (PARTIAL vs EXACT).
 * 3. Apply contextual multi-criteria Filters.
 * 4. Preserve sorted-list sequence numbers on visible rows.
 */
export function processEpcListPresentation<T>(params: {
  items: readonly T[];
  descriptor: EpcSortableDescriptor<T>;
  searchQuery: string;
  searchMode?: EpcSearchMatchMode;
  sortKey: EpcSortKey;
  filters: EpcFilterCriteria;
}): {
  sortedFullList: IndexedEpcRow<T>[];
  visibleRows: IndexedEpcRow<T>[];
  totalCount: number;
  visibleCount: number;
} {
  const { items, descriptor, searchQuery, sortKey, filters } = params;
  const searchMode = params.searchMode ?? 'PARTIAL';

  // Step 1: Decorate with original index for deterministic tie-breaking & sort full list
  const decorated = items.map((item, originalIndex) => ({
    item,
    originalIndex,
    codeUpper: (descriptor.getEpcCode(item) ?? '').trim().toUpperCase(),
    id: descriptor.getId(item),
    timestampMs: descriptor.getScannedAt
      ? parseTimestampMs(descriptor.getScannedAt(item))
      : null,
  }));

  if (sortKey !== 'DEFAULT') {
    decorated.sort((a, b) => {
      if (sortKey === 'EPC_ASC') {
        const cmp = a.codeUpper.localeCompare(b.codeUpper);
        if (cmp !== 0) return cmp;
      } else if (sortKey === 'EPC_DESC') {
        const cmp = b.codeUpper.localeCompare(a.codeUpper);
        if (cmp !== 0) return cmp;
      } else if (sortKey === 'SCANNED_DESC' || sortKey === 'SCANNED_ASC') {
        if (a.timestampMs !== null && b.timestampMs === null) return -1;
        if (a.timestampMs === null && b.timestampMs !== null) return 1;
        if (a.timestampMs !== null && b.timestampMs !== null) {
          const diff =
            sortKey === 'SCANNED_DESC'
              ? b.timestampMs - a.timestampMs
              : a.timestampMs - b.timestampMs;
          if (diff !== 0) return diff;
        }
        const cmp = a.codeUpper.localeCompare(b.codeUpper);
        if (cmp !== 0) return cmp;
      }
      const idCmp = a.id.localeCompare(b.id);
      if (idCmp !== 0) return idCmp;
      return a.originalIndex - b.originalIndex;
    });
  }

  // Assign sequence numbers based on the CURRENT SORTED ORDER of the full scoped list BEFORE filtering
  const sortedFullList: IndexedEpcRow<T>[] = decorated.map((entry, idx) => {
    const seq = idx + 1;
    return {
      item: entry.item,
      originalSequence: seq,
      sequenceLabel: formatEpcSequenceNumber(seq),
    };
  });

  // Step 2 + 3: Search / QR Search + Contextual Filters (preserving sorted sequence numbers)
  const normalizedQuery = normalizeEpcSearchQuery(searchQuery);
  const invalidReasonSet =
    filters.invalidReasons.length > 0 ? new Set(filters.invalidReasons) : null;
  const lifecycleSet =
    filters.lifecycleStates.length > 0 ? new Set(filters.lifecycleStates) : null;
  const sourceSet =
    filters.sources.length > 0 ? new Set(filters.sources) : null;
  const locationSet =
    filters.locations.length > 0 ? new Set(filters.locations) : null;
  const resolutionSet =
    filters.resolutionStatuses.length > 0
      ? new Set(filters.resolutionStatuses)
      : null;
  const actionabilitySet =
    filters.actionability.length > 0 ? new Set(filters.actionability) : null;

  const visibleRows: IndexedEpcRow<T>[] = [];

  for (let i = 0; i < sortedFullList.length; i += 1) {
    const row = sortedFullList[i];
    const codeLower = (descriptor.getEpcCode(row.item) ?? '')
      .trim()
      .toLowerCase();

    if (normalizedQuery) {
      const matched =
        searchMode === 'EXACT'
          ? codeLower === normalizedQuery
          : codeLower.includes(normalizedQuery);
      if (!matched) continue;
    }

    if (invalidReasonSet) {
      const reason = descriptor.getInvalidReason?.(row.item)?.trim() ?? '';
      if (!invalidReasonSet.has(reason)) continue;
    }
    if (lifecycleSet) {
      const state = descriptor.getLifecycleState?.(row.item)?.trim() ?? '';
      if (!lifecycleSet.has(state)) continue;
    }
    if (sourceSet) {
      const src = descriptor.getSourceCategory?.(row.item);
      if (!src || !sourceSet.has(src)) continue;
    }
    if (locationSet) {
      const loc = descriptor.getLocationLabel?.(row.item)?.trim() ?? '';
      if (!locationSet.has(loc)) continue;
    }
    if (resolutionSet) {
      const res = descriptor.getResolutionStatus?.(row.item)?.trim() ?? '';
      if (!resolutionSet.has(res)) continue;
    }
    if (actionabilitySet) {
      const act = descriptor.getActionability?.(row.item);
      if (!act || !actionabilitySet.has(act)) continue;
    }

    visibleRows.push(row);
  }

  return {
    sortedFullList,
    visibleRows,
    totalCount: sortedFullList.length,
    visibleCount: visibleRows.length,
  };
}

// ============================================================================
// SKU SORT & FILTER ENGINE
// ============================================================================

export type SkuSortKey =
  | 'DEFAULT'
  | 'SKU_ASC'
  | 'SKU_DESC'
  | 'NAME_ASC'
  | 'VALID_DESC'
  | 'INVALID_DESC'
  | 'UNSCANNED_DESC'
  | 'DISCREPANCY_DESC'
  | 'ACTUAL_DESC'
  | 'EXPECTED_DESC';

export type SkuFilterTag =
  | 'HAS_UNSCANNED'
  | 'HAS_INVALID'
  | 'MATCHED'
  | 'SHORTAGE'
  | 'EXCESS'
  | 'HAS_AUTO_FIX'
  | 'HAS_CONFLICT';

export interface SkuSortFilterState {
  sortKey: SkuSortKey;
  filters: SkuFilterTag[];
}

export const DEFAULT_SKU_SORT_FILTER_STATE: SkuSortFilterState = {
  sortKey: 'DEFAULT',
  filters: [],
};

export const SKU_SORT_LABELS: Record<SkuSortKey, string> = {
  DEFAULT: 'Mặc định',
  SKU_ASC: 'Mã SKU: A–Z',
  SKU_DESC: 'Mã SKU: Z–A',
  NAME_ASC: 'Tên sản phẩm: A–Z',
  VALID_DESC: 'SL Hợp lệ nhiều nhất',
  INVALID_DESC: 'SL Lỗi nhiều nhất',
  UNSCANNED_DESC: 'SL Chưa quét nhiều nhất',
  DISCREPANCY_DESC: 'Chênh lệch nhiều nhất',
  ACTUAL_DESC: 'SL Thực tế cao nhất',
  EXPECTED_DESC: 'SL Dự kiến cao nhất',
};

export const SKU_FILTER_LABELS: Record<SkuFilterTag, string> = {
  HAS_UNSCANNED: 'Còn chưa quét',
  HAS_INVALID: 'Có EPC lỗi',
  MATCHED: 'Đủ',
  SHORTAGE: 'Thiếu',
  EXCESS: 'Dư',
  HAS_AUTO_FIX: 'Có Auto-fix',
  HAS_CONFLICT: 'Có xung đột / chặn',
};

export interface SkuSortableDescriptor<T> {
  getId: (item: T) => string;
  getSkuCode: (item: T) => string;
  getProductName: (item: T) => string;
  getValidCount?: (item: T) => number;
  getInvalidCount?: (item: T) => number;
  getUnscannedCount?: (item: T) => number;
  getExpectedCount?: (item: T) => number;
  getActualCount?: (item: T) => number;
  /**
   * Identity-level discrepancy magnitude (`missingCount + excessCount`).
   * If provided, ALWAYS preferred over `Math.abs(actual - expected)` so
   * 1 missing + 1 excess = 2 (NEVER masked as 0!).
   */
  getDiscrepancyMagnitude?: (item: T) => number;
  getMissingCount?: (item: T) => number;
  getExcessCount?: (item: T) => number;
  getHasAutoFix?: (item: T) => boolean;
  getHasConflict?: (item: T) => boolean;
}

export function computeSkuDiscrepancyMagnitude<T>(
  item: T,
  descriptor: SkuSortableDescriptor<T>
): number {
  if (descriptor.getDiscrepancyMagnitude) {
    return Math.max(0, descriptor.getDiscrepancyMagnitude(item));
  }
  if (descriptor.getMissingCount || descriptor.getExcessCount) {
    const missing = Math.max(0, descriptor.getMissingCount?.(item) ?? 0);
    const excess = Math.max(0, descriptor.getExcessCount?.(item) ?? 0);
    return missing + excess;
  }
  if (descriptor.getExpectedCount && descriptor.getActualCount) {
    return Math.abs(
      descriptor.getActualCount(item) - descriptor.getExpectedCount(item)
    );
  }
  return 0;
}

export function matchesSkuFilterTag<T>(
  item: T,
  tag: SkuFilterTag,
  descriptor: SkuSortableDescriptor<T>
): boolean {
  const missing =
    descriptor.getMissingCount?.(item) ??
    (descriptor.getExpectedCount && descriptor.getActualCount
      ? Math.max(0, descriptor.getExpectedCount(item) - descriptor.getActualCount(item))
      : 0);
  const excess =
    descriptor.getExcessCount?.(item) ??
    (descriptor.getExpectedCount && descriptor.getActualCount
      ? Math.max(0, descriptor.getActualCount(item) - descriptor.getExpectedCount(item))
      : 0);
  const discrepancy = computeSkuDiscrepancyMagnitude(item, descriptor);

  switch (tag) {
    case 'HAS_UNSCANNED':
      return (descriptor.getUnscannedCount?.(item) ?? 0) > 0;
    case 'HAS_INVALID':
      return (descriptor.getInvalidCount?.(item) ?? 0) > 0;
    case 'MATCHED':
      return discrepancy === 0 && (descriptor.getInvalidCount?.(item) ?? 0) === 0;
    case 'SHORTAGE':
      return missing > 0;
    case 'EXCESS':
      return excess > 0;
    case 'HAS_AUTO_FIX':
      return Boolean(descriptor.getHasAutoFix?.(item));
    case 'HAS_CONFLICT':
      return Boolean(descriptor.getHasConflict?.(item));
    default:
      return true;
  }
}

export function countActiveSkuSortAndFilters(state: SkuSortFilterState): number {
  return state.filters.length + (state.sortKey !== 'DEFAULT' ? 1 : 0);
}

/**
 * Pure SKU presentation pipeline:
 * 1. Search (case- & Vietnamese diacritic-insensitive on SKU code + product name).
 * 2. Applied contextual SKU filters (OR within multi-selected status tags).
 * 3. Deterministic Sort (using identity-level discrepancy magnitude `missing + excess`).
 */
export function processSkuListPresentation<T>(params: {
  items: readonly T[];
  descriptor: SkuSortableDescriptor<T>;
  searchQuery: string;
  sortKey: SkuSortKey;
  filters: readonly SkuFilterTag[];
}): {
  visibleItems: T[];
  totalCount: number;
  visibleCount: number;
} {
  const { items, descriptor, searchQuery, sortKey, filters } = params;
  const normQuery = normalizeVietnameseSearch(searchQuery);

  const decorated = items.map((item, originalIndex) => ({
    item,
    originalIndex,
    skuUpper: (descriptor.getSkuCode(item) ?? '').trim().toUpperCase(),
    nameNorm: normalizeVietnameseSearch(descriptor.getProductName(item)),
    skuNorm: normalizeVietnameseSearch(descriptor.getSkuCode(item)),
    id: descriptor.getId(item),
  }));

  const filtered = decorated.filter((entry) => {
    if (normQuery) {
      if (
        !entry.skuNorm.includes(normQuery) &&
        !entry.nameNorm.includes(normQuery)
      ) {
        return false;
      }
    }
    if (filters.length > 0) {
      const anyMatch = filters.some((tag) =>
        matchesSkuFilterTag(entry.item, tag, descriptor)
      );
      if (!anyMatch) return false;
    }
    return true;
  });

  if (sortKey !== 'DEFAULT') {
    filtered.sort((a, b) => {
      let diff = 0;
      switch (sortKey) {
        case 'SKU_ASC':
          diff = a.skuUpper.localeCompare(b.skuUpper);
          break;
        case 'SKU_DESC':
          diff = b.skuUpper.localeCompare(a.skuUpper);
          break;
        case 'NAME_ASC':
          diff = a.nameNorm.localeCompare(b.nameNorm, 'vi');
          break;
        case 'VALID_DESC':
          diff =
            (descriptor.getValidCount?.(b.item) ?? 0) -
            (descriptor.getValidCount?.(a.item) ?? 0);
          break;
        case 'INVALID_DESC':
          diff =
            (descriptor.getInvalidCount?.(b.item) ?? 0) -
            (descriptor.getInvalidCount?.(a.item) ?? 0);
          break;
        case 'UNSCANNED_DESC':
          diff =
            (descriptor.getUnscannedCount?.(b.item) ?? 0) -
            (descriptor.getUnscannedCount?.(a.item) ?? 0);
          break;
        case 'DISCREPANCY_DESC':
          diff =
            computeSkuDiscrepancyMagnitude(b.item, descriptor) -
            computeSkuDiscrepancyMagnitude(a.item, descriptor);
          break;
        case 'ACTUAL_DESC':
          diff =
            (descriptor.getActualCount?.(b.item) ?? 0) -
            (descriptor.getActualCount?.(a.item) ?? 0);
          break;
        case 'EXPECTED_DESC':
          diff =
            (descriptor.getExpectedCount?.(b.item) ?? 0) -
            (descriptor.getExpectedCount?.(a.item) ?? 0);
          break;
        default:
          diff = 0;
      }
      if (diff !== 0) return diff;
      const skuCmp = a.skuUpper.localeCompare(b.skuUpper);
      if (skuCmp !== 0) return skuCmp;
      return a.originalIndex - b.originalIndex;
    });
  }

  return {
    visibleItems: filtered.map((e) => e.item),
    totalCount: items.length,
    visibleCount: filtered.length,
  };
}

// ============================================================================
// SCOPED SESSION PRESENTATION STORE (survives Radar / QR / Detail round-trips)
// ============================================================================

export interface ScopedEpcPresentationSession {
  searchQuery: string;
  searchMode: EpcSearchMatchMode;
  sortKey: EpcSortKey;
  filters: EpcFilterCriteria;
}

export interface ScopedSkuPresentationSession {
  searchQuery: string;
  sortKey: SkuSortKey;
  filters: SkuFilterTag[];
}

const epcScopedSessions = new Map<string, ScopedEpcPresentationSession>();
const skuScopedSessions = new Map<string, ScopedSkuPresentationSession>();

export function buildPresentationScopeKey(parts: {
  moduleId: string;
  warehouseId?: string | null;
  documentId?: string | null;
  subScopeId?: string | null;
  tabId?: string | null;
}): string {
  return [
    parts.moduleId,
    parts.warehouseId ?? 'ALL_WH',
    parts.documentId ?? 'NO_DOC',
    parts.subScopeId ?? 'ROOT',
    parts.tabId ?? 'DEFAULT_TAB',
  ].join('::');
}

export function getScopedEpcPresentation(
  scopeKey: string
): ScopedEpcPresentationSession {
  const existing = epcScopedSessions.get(scopeKey);
  if (existing) {
    return {
      ...existing,
      filters: {
        invalidReasons: [...existing.filters.invalidReasons],
        lifecycleStates: [...existing.filters.lifecycleStates],
        sources: [...existing.filters.sources],
        locations: [...existing.filters.locations],
        resolutionStatuses: [...existing.filters.resolutionStatuses],
        actionability: [...existing.filters.actionability],
      },
    };
  }
  return {
    searchQuery: '',
    searchMode: 'PARTIAL',
    sortKey: 'DEFAULT',
    filters: {
      invalidReasons: [],
      lifecycleStates: [],
      sources: [],
      locations: [],
      resolutionStatuses: [],
      actionability: [],
    },
  };
}

export function setScopedEpcPresentation(
  scopeKey: string,
  next: ScopedEpcPresentationSession
): void {
  epcScopedSessions.set(scopeKey, {
    ...next,
    filters: {
      invalidReasons: [...next.filters.invalidReasons],
      lifecycleStates: [...next.filters.lifecycleStates],
      sources: [...next.filters.sources],
      locations: [...next.filters.locations],
      resolutionStatuses: [...next.filters.resolutionStatuses],
      actionability: [...next.filters.actionability],
    },
  });
}

export function clearScopedEpcPresentation(scopeKey: string): void {
  epcScopedSessions.delete(scopeKey);
}

export function getScopedSkuPresentation(
  scopeKey: string
): ScopedSkuPresentationSession {
  const existing = skuScopedSessions.get(scopeKey);
  if (existing) {
    return {
      ...existing,
      filters: [...existing.filters],
    };
  }
  return {
    searchQuery: '',
    sortKey: 'DEFAULT',
    filters: [],
  };
}

export function setScopedSkuPresentation(
  scopeKey: string,
  next: ScopedSkuPresentationSession
): void {
  skuScopedSessions.set(scopeKey, {
    ...next,
    filters: [...next.filters],
  });
}

export function clearScopedSkuPresentation(scopeKey: string): void {
  skuScopedSessions.delete(scopeKey);
}

export function clearAllScopedPresentationSessionsForTest(): void {
  epcScopedSessions.clear();
  skuScopedSessions.clear();
}
