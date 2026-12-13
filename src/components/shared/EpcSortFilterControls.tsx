/**
 * Phase 07 R2.6 (GÓP Ý #5) — Global Reusable Sort & Filter UI Controls
 * Source Authority: HUMAN_BA_GLOBAL_SORT_FILTER_V1.0
 *
 * Components:
 * - useScopedEpcPresentation: Scoped React hook syncing Search, QR Search, Sort, & Filter
 *   across Radar / QR / Detail round-trips and clearing bulk selection on any view change.
 * - useScopedSkuPresentation: Scoped React hook for SKU-level Search, Sort, & Filter.
 * - SortFilterBottomSheet: Clean mobile bottom sheet (`Sắp xếp & Bộ lọc`) with
 *   `SẮP XẾP THEO`, `LỌC THEO`, `[Đặt lại]` (preserves manual search), and `[Áp dụng]`.
 * - ActiveSortFilterBar: Compact single-line active summary & quick reset strip.
 * - SkuListSearchFilterBar: Compact `[Tìm kiếm SKU...] [Filter]` bar (NO QR icon on SKU search).
 */

import { ArrowUpDown, Check, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { EpcSearchMatchMode } from '../../services/utils/epcListUtils';
import {
  countActiveEpcSortAndFilters,
  countActiveSkuSortAndFilters,
  EMPTY_EPC_FILTERS,
  EPC_SORT_LABELS,
  EpcActionabilityCategory,
  EpcFilterCriteria,
  EpcSortKey,
  EpcSourceCategory,
  FilterGroupDefinition,
  getScopedEpcPresentation,
  getScopedSkuPresentation,
  setScopedEpcPresentation,
  setScopedSkuPresentation,
  SKU_FILTER_LABELS,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
  SortOptionDefinition,
} from '../../services/utils/epcSortFilterUtils';

export function useScopedEpcPresentation(
  scopeKey: string,
  onPresentationMutated?: () => void
) {
  const [state, setState] = useState(() => getScopedEpcPresentation(scopeKey));
  const [qrOpenToken, setQrOpenToken] = useState(0);

  useEffect(() => {
    setState(getScopedEpcPresentation(scopeKey));
  }, [scopeKey]);

  const commit = useCallback(
    (
      updater: (
        prev: ReturnType<typeof getScopedEpcPresentation>
      ) => ReturnType<typeof getScopedEpcPresentation>
    ) => {
      setState((prev) => {
        const next = updater(prev);
        setScopedEpcPresentation(scopeKey, next);
        return next;
      });
      onPresentationMutated?.();
    },
    [scopeKey, onPresentationMutated]
  );

  const setManualSearchQuery = useCallback(
    (nextQuery: string) => {
      commit((prev) => ({
        ...prev,
        searchQuery: nextQuery,
        searchMode: 'PARTIAL' as EpcSearchMatchMode,
      }));
    },
    [commit]
  );

  const applyQrSearchResult = useCallback(
    (epcCode: string) => {
      commit((prev) => ({
        ...prev,
        searchQuery: epcCode,
        searchMode: 'EXACT' as EpcSearchMatchMode,
      }));
    },
    [commit]
  );

  const clearSearch = useCallback(() => {
    commit((prev) => ({
      ...prev,
      searchQuery: '',
      searchMode: 'PARTIAL' as EpcSearchMatchMode,
    }));
  }, [commit]);

  const applySortAndFilters = useCallback(
    (sortKey: EpcSortKey, filters: EpcFilterCriteria) => {
      commit((prev) => ({
        ...prev,
        sortKey,
        filters,
      }));
    },
    [commit]
  );

  const resetSortAndFilters = useCallback(() => {
    commit((prev) => ({
      ...prev,
      sortKey: 'DEFAULT',
      filters: { ...EMPTY_EPC_FILTERS },
    }));
  }, [commit]);

  const requestOpenQrScanner = useCallback(() => {
    setQrOpenToken((t) => t + 1);
  }, []);

  const activeSortFilterCount = countActiveEpcSortAndFilters({
    sortKey: state.sortKey,
    filters: state.filters,
  });

  return {
    searchQuery: state.searchQuery,
    searchMode: state.searchMode,
    sortKey: state.sortKey,
    filters: state.filters,
    activeSortFilterCount,
    setManualSearchQuery,
    applyQrSearchResult,
    clearSearch,
    applySortAndFilters,
    resetSortAndFilters,
    qrOpenToken,
    requestOpenQrScanner,
  };
}

export function useScopedSkuPresentation(scopeKey: string) {
  const [state, setState] = useState(() => getScopedSkuPresentation(scopeKey));

  useEffect(() => {
    setState(getScopedSkuPresentation(scopeKey));
  }, [scopeKey]);

  const commit = useCallback(
    (
      updater: (
        prev: ReturnType<typeof getScopedSkuPresentation>
      ) => ReturnType<typeof getScopedSkuPresentation>
    ) => {
      setState((prev) => {
        const next = updater(prev);
        setScopedSkuPresentation(scopeKey, next);
        return next;
      });
    },
    [scopeKey]
  );

  const setSearchQuery = useCallback(
    (nextQuery: string) => {
      commit((prev) => ({ ...prev, searchQuery: nextQuery }));
    },
    [commit]
  );

  const clearSearch = useCallback(() => {
    commit((prev) => ({ ...prev, searchQuery: '' }));
  }, [commit]);

  const applySortAndFilters = useCallback(
    (sortKey: SkuSortKey, filters: SkuFilterTag[]) => {
      commit((prev) => ({ ...prev, sortKey, filters }));
    },
    [commit]
  );

  const resetSortAndFilters = useCallback(() => {
    commit((prev) => ({ ...prev, sortKey: 'DEFAULT', filters: [] }));
  }, [commit]);

  const activeSortFilterCount = countActiveSkuSortAndFilters({
    sortKey: state.sortKey,
    filters: state.filters,
  });

  return {
    searchQuery: state.searchQuery,
    sortKey: state.sortKey,
    filters: state.filters,
    activeSortFilterCount,
    setSearchQuery,
    clearSearch,
    applySortAndFilters,
    resetSortAndFilters,
  };
}

// ============================================================================
// REUSABLE BOTTOM SHEET FOR EPC SORT & FILTER
// ============================================================================

export interface EpcSortFilterSheetProps {
  open: boolean;
  onClose: () => void;
  sortOptions: SortOptionDefinition<EpcSortKey>[];
  filterGroups: FilterGroupDefinition[];
  appliedSortKey: EpcSortKey;
  appliedFilters: EpcFilterCriteria;
  onApply: (sortKey: EpcSortKey, filters: EpcFilterCriteria) => void;
}

export const EpcSortFilterSheet: React.FC<EpcSortFilterSheetProps> = ({
  open,
  onClose,
  sortOptions,
  filterGroups,
  appliedSortKey,
  appliedFilters,
  onApply,
}) => {
  const [draftSortKey, setDraftSortKey] = useState<EpcSortKey>(appliedSortKey);
  const [draftFilters, setDraftFilters] = useState<EpcFilterCriteria>(appliedFilters);

  useEffect(() => {
    if (open) {
      setDraftSortKey(appliedSortKey);
      setDraftFilters({
        invalidReasons: [...appliedFilters.invalidReasons],
        lifecycleStates: [...appliedFilters.lifecycleStates],
        sources: [...appliedFilters.sources],
        locations: [...appliedFilters.locations],
        resolutionStatuses: [...appliedFilters.resolutionStatuses],
        actionability: [...appliedFilters.actionability],
      });
    }
  }, [open, appliedSortKey, appliedFilters]);

  if (!open) return null;

  const toggleGroupValue = (groupId: string, value: string) => {
    setDraftFilters((prev) => {
      const next = {
        invalidReasons: [...prev.invalidReasons],
        lifecycleStates: [...prev.lifecycleStates],
        sources: [...prev.sources],
        locations: [...prev.locations],
        resolutionStatuses: [...prev.resolutionStatuses],
        actionability: [...prev.actionability],
      };
      const toggleStr = (arr: string[]) =>
        arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];

      if (groupId === 'invalidReasons') {
        next.invalidReasons = toggleStr(next.invalidReasons);
      } else if (groupId === 'lifecycleStates') {
        next.lifecycleStates = toggleStr(next.lifecycleStates);
      } else if (groupId === 'sources') {
        next.sources = toggleStr(next.sources) as EpcSourceCategory[];
      } else if (groupId === 'locations') {
        next.locations = toggleStr(next.locations);
      } else if (groupId === 'resolutionStatuses') {
        next.resolutionStatuses = toggleStr(next.resolutionStatuses);
      } else if (groupId === 'actionability') {
        next.actionability = toggleStr(
          next.actionability
        ) as EpcActionabilityCategory[];
      }
      return next;
    });
  };

  const isSelected = (groupId: string, value: string): boolean => {
    if (groupId === 'invalidReasons') return draftFilters.invalidReasons.includes(value);
    if (groupId === 'lifecycleStates') return draftFilters.lifecycleStates.includes(value);
    if (groupId === 'sources') return draftFilters.sources.includes(value as EpcSourceCategory);
    if (groupId === 'locations') return draftFilters.locations.includes(value);
    if (groupId === 'resolutionStatuses') return draftFilters.resolutionStatuses.includes(value);
    if (groupId === 'actionability')
      return draftFilters.actionability.includes(value as EpcActionabilityCategory);
    return false;
  };

  const handleReset = () => {
    setDraftSortKey('DEFAULT');
    setDraftFilters({
      invalidReasons: [],
      lifecycleStates: [],
      sources: [],
      locations: [],
      resolutionStatuses: [],
      actionability: [],
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label="Sắp xếp & Bộ lọc EPC"
      data-ux-authority="HUMAN_BA_GLOBAL_SORT_FILTER_V1.0"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] max-h-[82vh] bg-white rounded-t-[20px] flex flex-col overflow-hidden shadow-[0_-8px_32px_rgba(16,24,40,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-center justify-between">
          <div className="flex items-center gap-[8px]">
            <SlidersHorizontal className="w-[18px] h-[18px] text-[#155DFC]" />
            <h2 className="text-[16px] font-semibold text-[#101828]">
              Sắp xếp & Bộ lọc
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng sắp xếp và bộ lọc"
            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-[16px] py-[14px] space-y-[18px]">
          <section className="space-y-[8px]">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6A7282] flex items-center gap-[5px]">
              <ArrowUpDown className="w-[12px] h-[12px]" />
              SẮP XẾP THEO
            </p>
            <div className="space-y-[6px]">
              {sortOptions.map((opt) => {
                const active = draftSortKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setDraftSortKey(opt.key)}
                    className={`w-full min-h-[42px] px-[12px] rounded-[10px] border text-left flex items-center justify-between text-[13px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#155DFC] bg-[#EFF6FF] text-[#1447E6]'
                        : 'border-[#E5E7EB] bg-white text-[#364153] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {active && <Check className="w-[16px] h-[16px] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>

          {filterGroups.length > 0 && (
            <section className="space-y-[14px]">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6A7282]">
                LỌC THEO
              </p>
              {filterGroups.map((group) => (
                <div key={group.groupId} className="space-y-[8px]">
                  <p className="text-[12px] font-semibold text-[#364153]">
                    {group.label}
                  </p>
                  <div className="flex flex-wrap gap-[8px]">
                    {group.options.map((opt) => {
                      const active = isSelected(group.groupId, opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => toggleGroupValue(group.groupId, opt.value)}
                          className={`min-h-[34px] px-[10px] py-[5px] rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer text-left break-words max-w-full ${
                            active
                              ? 'border-[#155DFC] bg-[#EFF6FF] text-[#1447E6]'
                              : 'border-[#D1D5DC] bg-white text-[#364153] hover:bg-[#F9FAFB]'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {typeof opt.count === 'number' && (
                            <span className="ml-[5px] text-[11px] opacity-75 tabular-nums">
                              ({opt.count})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>

        {/* Bottom Actions */}
        <div className="px-[16px] py-[12px] border-t border-[#E5E7EB] bg-white grid grid-cols-2 gap-[10px]">
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[44px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold flex items-center justify-center gap-[6px] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <RotateCcw className="w-[15px] h-[15px]" />
            Đặt lại
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(draftSortKey, draftFilters);
              onClose();
            }}
            className="min-h-[44px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center cursor-pointer"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// REUSABLE BOTTOM SHEET FOR SKU SORT & FILTER
// ============================================================================

export interface SkuSortFilterSheetProps {
  open: boolean;
  onClose: () => void;
  sortOptions: SortOptionDefinition<SkuSortKey>[];
  availableFilterTags: SkuFilterTag[];
  appliedSortKey: SkuSortKey;
  appliedFilters: SkuFilterTag[];
  onApply: (sortKey: SkuSortKey, filters: SkuFilterTag[]) => void;
}

export const SkuSortFilterSheet: React.FC<SkuSortFilterSheetProps> = ({
  open,
  onClose,
  sortOptions,
  availableFilterTags,
  appliedSortKey,
  appliedFilters,
  onApply,
}) => {
  const [draftSortKey, setDraftSortKey] = useState<SkuSortKey>(appliedSortKey);
  const [draftFilters, setDraftFilters] = useState<SkuFilterTag[]>(appliedFilters);

  useEffect(() => {
    if (open) {
      setDraftSortKey(appliedSortKey);
      setDraftFilters([...appliedFilters]);
    }
  }, [open, appliedSortKey, appliedFilters]);

  if (!open) return null;

  const toggleTag = (tag: SkuFilterTag) => {
    setDraftFilters((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label="Sắp xếp & Bộ lọc SKU"
      data-ux-authority="HUMAN_BA_GLOBAL_SORT_FILTER_V1.0"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] max-h-[82vh] bg-white rounded-t-[20px] flex flex-col overflow-hidden shadow-[0_-8px_32px_rgba(16,24,40,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-center justify-between">
          <div className="flex items-center gap-[8px]">
            <SlidersHorizontal className="w-[18px] h-[18px] text-[#155DFC]" />
            <h2 className="text-[16px] font-semibold text-[#101828]">
              Sắp xếp & Bộ lọc SKU
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng sắp xếp và bộ lọc SKU"
            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-[16px] py-[14px] space-y-[18px]">
          <section className="space-y-[8px]">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6A7282] flex items-center gap-[5px]">
              <ArrowUpDown className="w-[12px] h-[12px]" />
              SẮP XẾP THEO
            </p>
            <div className="space-y-[6px]">
              {sortOptions.map((opt) => {
                const active = draftSortKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setDraftSortKey(opt.key)}
                    className={`w-full min-h-[42px] px-[12px] rounded-[10px] border text-left flex items-center justify-between text-[13px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#155DFC] bg-[#EFF6FF] text-[#1447E6]'
                        : 'border-[#E5E7EB] bg-white text-[#364153] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {active && <Check className="w-[16px] h-[16px] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>

          {availableFilterTags.length > 0 && (
            <section className="space-y-[8px]">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6A7282]">
                LỌC THEO TRẠNG THÁI SKU
              </p>
              <div className="flex flex-wrap gap-[8px]">
                {availableFilterTags.map((tag) => {
                  const active = draftFilters.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`min-h-[34px] px-[10px] py-[5px] rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-[#155DFC] bg-[#EFF6FF] text-[#1447E6]'
                          : 'border-[#D1D5DC] bg-white text-[#364153] hover:bg-[#F9FAFB]'
                      }`}
                    >
                      {SKU_FILTER_LABELS[tag]}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <div className="px-[16px] py-[12px] border-t border-[#E5E7EB] bg-white grid grid-cols-2 gap-[10px]">
          <button
            type="button"
            onClick={() => {
              setDraftSortKey('DEFAULT');
              setDraftFilters([]);
            }}
            className="min-h-[44px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold flex items-center justify-center gap-[6px] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <RotateCcw className="w-[15px] h-[15px]" />
            Đặt lại
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(draftSortKey, draftFilters);
              onClose();
            }}
            className="min-h-[44px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center cursor-pointer"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// COMPACT SKU SEARCH + FILTER TOOLBAR (NO QR ICON ON SKU-ONLY SEARCH!)
// ============================================================================

export interface SkuListSearchFilterBarProps {
  value: string;
  onChange: (nextValue: string) => void;
  totalCount: number;
  visibleCount: number;
  activeSortFilterCount: number;
  activeSortKey?: SkuSortKey;
  onOpenSortFilter: () => void;
  onResetSortFilter?: () => void;
  placeholder?: string;
}

export const SkuListSearchFilterBar: React.FC<SkuListSearchFilterBarProps> = ({
  value,
  onChange,
  totalCount,
  visibleCount,
  activeSortFilterCount,
  activeSortKey = 'DEFAULT',
  onOpenSortFilter,
  onResetSortFilter,
  placeholder = 'Tìm mã SKU hoặc tên sản phẩm...',
}) => {
  const hasSearchOrFilter = value.trim().length > 0 || activeSortFilterCount > 0;

  return (
    <div
      className="space-y-[4px] w-full min-w-0"
      data-ux-authority="HUMAN_BA_GLOBAL_SORT_FILTER_V1.0"
    >
      <div className="flex items-center gap-[8px] w-full min-w-0">
        <div className="relative flex items-center flex-1 min-w-0">
          <Search
            className="w-[16px] h-[16px] text-[#6B7280] absolute left-[12px] pointer-events-none shrink-0"
            aria-hidden="true"
          />
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            aria-label="Tìm kiếm SKU"
            className="w-full min-w-0 h-[40px] pl-[36px] pr-[36px] rounded-[10px] border border-[#D1D5DB] bg-white text-[13px] text-[#101828] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#004AAD] focus:ring-2 focus:ring-[#004AAD]/15 transition-colors"
          />
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange('')}
              aria-label="Xóa từ khóa tìm kiếm SKU"
              className="absolute right-[2px] w-[34px] h-[34px] flex items-center justify-center rounded-[8px] text-[#6B7280] hover:text-[#101828] cursor-pointer"
            >
              <X className="w-[15px] h-[15px]" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenSortFilter}
          aria-label="Mở sắp xếp và bộ lọc SKU"
          title="Sắp xếp & Bộ lọc"
          className={`relative w-[40px] h-[40px] rounded-[10px] border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
            activeSortFilterCount > 0
              ? 'border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]'
              : 'border-[#D1D5DB] bg-white text-[#4A5565] hover:bg-[#F9FAFB]'
          }`}
        >
          <SlidersHorizontal className="w-[17px] h-[17px]" />
          {activeSortFilterCount > 0 && (
            <span className="absolute -top-[5px] -right-[5px] min-w-[18px] h-[18px] px-[4px] rounded-full bg-[#155DFC] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
              {activeSortFilterCount}
            </span>
          )}
        </button>
      </div>

      {hasSearchOrFilter && (
        <div className="flex items-center justify-between gap-[8px] px-[2px] text-[11px] text-[#4A5565]">
          <span className="tabular-nums font-medium">
            Hiển thị {visibleCount}/{totalCount} SKU
            {activeSortKey !== 'DEFAULT' ? ` · ${SKU_SORT_LABELS[activeSortKey]}` : ''}
          </span>
          {activeSortFilterCount > 0 && onResetSortFilter && (
            <button
              type="button"
              onClick={onResetSortFilter}
              className="text-[#155DFC] font-semibold hover:underline cursor-pointer shrink-0"
            >
              Đặt lại lọc
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export function formatActiveEpcSortLabel(sortKey: EpcSortKey): string | null {
  return sortKey !== 'DEFAULT' ? EPC_SORT_LABELS[sortKey] : null;
}
