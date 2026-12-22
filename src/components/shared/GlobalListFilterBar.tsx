import { Filter, ScanLine, Search, X } from 'lucide-react';
import React from 'react';

export interface GlobalListStatusTag {
  id: string;
  label: string;
  count?: number;
  tone?: 'primary' | 'danger';
}

export interface GlobalListFilterBarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  searchAriaLabel?: string;
  /** Phase 08 Refinement #17 (Part C): Opens Single-EPC Document Lookup modal */
  onOpenEpcLookup?: () => void;
  hasActiveEpcLookup?: boolean;
  epcLookupAriaLabel?: string;
  epcLookupBanner?: React.ReactNode;
  onOpenFilter?: () => void;
  filterAriaLabel?: string;
  activeFilterCount?: number;
  showFilterButton?: boolean;
  statusTags?: GlobalListStatusTag[];
  activeStatusId?: string;
  onStatusChange?: (statusId: string) => void;
  statusAriaLabel?: string;
  extraRow?: React.ReactNode;
}

/**
 * Global Search & Filter Bar Standard — Phase 08 Refinement #11 (REQ-03) + Refinement #17 (Part C).
 * Visual Anchor: M1-F4 Danh sách Nhập hàng (SupplierReceivingListScreen.tsx).
 *
 * Structure:
 * - Row 1: [Search Input] [Quét EPC] [Lọc]
 * - Row 2 (optional): Horizontal scrollable rounded Status Filter Tags with active HMK Primary Blue fill.
 * - Active EPC Lookup Banner (optional): Displays scanned EPC chip + result count without overwriting searchQuery.
 */
export const GlobalListFilterBar: React.FC<GlobalListFilterBarProps> = ({
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  onOpenEpcLookup,
  hasActiveEpcLookup = false,
  epcLookupAriaLabel = 'Quét EPC để tìm phiếu',
  epcLookupBanner,
  onOpenFilter,
  filterAriaLabel = 'Mở bộ lọc',
  activeFilterCount = 0,
  showFilterButton = Boolean(onOpenFilter),
  statusTags,
  activeStatusId,
  onStatusChange,
  statusAriaLabel = 'Lọc theo trạng thái',
  extraRow,
}) => {
  const hasActiveFilter = activeFilterCount > 0;

  return (
    <div
      data-global-list-filter-bar="true"
      className="bg-white px-[16px] pt-[12px] pb-[10px] border-b border-[#E5E7EB] space-y-[10px]"
    >
      {/* Row 1: [Search Input] [Quét EPC] [Lọc] */}
      <div className="flex items-center gap-[8px]">
        <div className="relative flex-1 min-w-0">
          <Search
            size={16}
            className="absolute left-[10px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchAriaLabel ?? searchPlaceholder}
            className="w-full min-h-[40px] pl-[34px] pr-[30px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC] transition-colors"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-[8px] top-1/2 -translate-y-1/2 text-[#6A7282] hover:text-[#101828] p-[2px] cursor-pointer"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        {onOpenEpcLookup && (
          <button
            type="button"
            onClick={onOpenEpcLookup}
            aria-label={epcLookupAriaLabel}
            title={epcLookupAriaLabel}
            data-global-epc-lookup-button="true"
            className={`min-h-[40px] px-[10px] rounded-[8px] border flex items-center gap-[5px] text-[12.5px] font-medium shrink-0 transition-colors cursor-pointer ${
              hasActiveEpcLookup
                ? 'border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]'
                : 'border-[#D1D5DC] bg-white text-[#364153] hover:bg-[#F9FAFB]'
            }`}
          >
            <ScanLine size={15} aria-hidden="true" />
            <span>Quét EPC</span>
          </button>
        )}

        {showFilterButton && onOpenFilter && (
          <button
            type="button"
            onClick={onOpenFilter}
            aria-label={filterAriaLabel}
            data-global-filter-button="true"
            className={`min-h-[40px] px-[12px] rounded-[8px] border flex items-center gap-[6px] text-[13px] font-medium shrink-0 transition-colors cursor-pointer ${
              hasActiveFilter
                ? 'border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]'
                : 'border-[#D1D5DC] bg-white text-[#364153] hover:bg-[#F9FAFB]'
            }`}
          >
            <Filter size={15} aria-hidden="true" />
            <span>Lọc</span>
            {hasActiveFilter && (
              <span className="min-w-[18px] h-[18px] px-[5px] rounded-full bg-[#155DFC] text-white text-[11px] font-semibold inline-flex items-center justify-center tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Row 2: Horizontal scrollable Status Filter Tags (only when module has authoritative statuses) */}
      {statusTags && statusTags.length > 0 && onStatusChange && (
        <div
          role="tablist"
          aria-label={statusAriaLabel}
          data-global-status-tags="true"
          className="flex items-center gap-[6px] overflow-x-auto pb-[2px]"
        >
          {statusTags.map((tag) => {
            const active = activeStatusId === tag.id;
            const activeToneClass =
              tag.tone === 'danger'
                ? 'bg-[#DC2626] text-white'
                : 'bg-[#155DFC] text-white';

            return (
              <button
                key={tag.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onStatusChange(tag.id)}
                className={`min-h-[34px] px-[10px] rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? activeToneClass
                    : 'bg-[#F3F4F6] text-[#4A5565] hover:bg-[#E5E7EB]'
                }`}
              >
                {tag.count !== undefined ? `${tag.label} (${tag.count})` : tag.label}
              </button>
            );
          })}
        </div>
      )}

      {epcLookupBanner}

      {extraRow}
    </div>
  );
};
