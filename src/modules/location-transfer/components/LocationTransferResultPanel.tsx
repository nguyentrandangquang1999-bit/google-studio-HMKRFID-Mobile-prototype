import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  MapPin,
  Minus,
  Plus,
  ScanLine,
  Square,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  EpcListSearchBar,
  EpcSearchEmptyState,
  EpcSelectionCheckbox,
  EpcSequenceBadge,
} from '../../../components/shared/EpcListStandardControls';
import {
  SkuSortFilterSheet,
  useScopedSkuPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import {
  BulkInvalidEpcRemovalDialog,
  InvalidSkuBulkSelectionBar,
} from '../../../components/shared/InvalidSkuBulkRemovalControls';
import {
  P3GroupedEpcSummary,
  P3ResultTabKey,
  P3SkuEpcGroup,
  P3UnscannedLocalSkuItem,
} from '../../../domain/models/locationTransfer';
import {
  CANONICAL_EPC_RESULT_TAB_LABELS,
  formatEpcSequenceNumber,
} from '../../../services/utils/epcListUtils';
import {
  buildPresentationScopeKey,
  processSkuListPresentation,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
} from '../../../services/utils/epcSortFilterUtils';
import {
  InvalidSkuBulkRemovalImpact,
  InvalidSkuGroupDescriptor,
  useInvalidSkuBulkSelection,
} from '../../../services/utils/invalidSkuBulkRemovalUtils';
import { formatCountTwoDigits } from '../../transfer-out/services/transferSelectors';
import { filterP3SkuGroupsBySearch } from '../services/locationTransferValidation';

export interface LocationTransferResultPanelProps {
  /** Key used to reset search context cleanly when destination changes */
  destinationKey: string;
  grouping: P3GroupedEpcSummary;
  unscannedLocalSkus: P3UnscannedLocalSkuItem[];
  activeTab: P3ResultTabKey;
  onTabChange: (tab: P3ResultTabKey) => void;
  onOpenGroupDetail: (group: P3SkuEpcGroup) => void;
  onOpenUnscannedSkuDetail?: (sku: P3UnscannedLocalSkuItem) => void;
  onStartLocalScan?: (skuId: string, skuCode: string) => void;
  onRemoveLocalSku?: (skuId: string) => void;
  /** REQ-04: Explicit flag controlling whether SKU cards expose Local Scan ("Quét theo SKU"). True on Setup, false on Result. */
  allowLocalScan?: boolean;
  /** REQ-03: Explicit flag controlling whether Chưa quét tab exposes "+ Thêm SKU" and multi-select checkboxes for bulk removal. */
  allowBulkSkuManagement?: boolean;
  onOpenAddSkuPicker?: () => void;
  selectedUnscannedSkuIds?: ReadonlySet<string>;
  onToggleSelectUnscannedSku?: (skuId: string) => void;
  onToggleSelectAllUnscanned?: (visibleIds: string[]) => void;
  /** Refinement #16: SKU-level bulk removal of invalid EPCs in tab "Không hợp lệ" */
  allowBulkInvalidRemoval?: boolean;
  preservedExpectedSkuIds?: readonly string[];
  onBulkRemoveInvalidEpcs?: (
    epcCodes: string[],
    impact: InvalidSkuBulkRemovalImpact
  ) => void;
  onInvalidBulkModalOpenChange?: (open: boolean) => void;
  invalidBulkDisabled?: boolean;
  sectionTitle?: string;
}

/**
 * Unified 3-Tab P3 SKU Result Panel (Refinement #13 & Refinement #17 A02/A06).
 * - Section heading defaults to "Danh sách SKU cần chuyển".
 * - Tab "Chưa quét" hosts Search-to-add SKU ("+ Thêm SKU"), Multi-Select Checkboxes,
 *   Scoped Select All, Single Removal, Expected Movable EPC Count, Current EPC Location Summary,
 *   drill-down into Unscanned Expected EPC Detail, and (on Setup) Local Scan ("Quét theo SKU").
 * - Removes redundant status badges that repeat the active tab name ("Chưa quét", "Hợp lệ", "Lỗi").
 */
export const LocationTransferResultPanel: React.FC<
  LocationTransferResultPanelProps
> = ({
  destinationKey,
  grouping,
  unscannedLocalSkus,
  activeTab,
  onTabChange,
  onOpenGroupDetail,
  onOpenUnscannedSkuDetail,
  onStartLocalScan,
  onRemoveLocalSku,
  allowLocalScan = Boolean(onStartLocalScan),
  allowBulkSkuManagement = false,
  onOpenAddSkuPicker,
  selectedUnscannedSkuIds,
  onToggleSelectUnscannedSku,
  onToggleSelectAllUnscanned,
  allowBulkInvalidRemoval = false,
  preservedExpectedSkuIds = [],
  onBulkRemoveInvalidEpcs,
  onInvalidBulkModalOpenChange,
  invalidBulkDisabled = false,
  sectionTitle = 'Danh sách SKU cần chuyển',
}) => {
  const scopeKey = buildPresentationScopeKey({
    moduleId: 'P3_RESULT_PANEL',
    documentId: destinationKey,
    tabId: activeTab,
  });
  const {
    searchQuery,
    sortKey,
    filters,
    activeSortFilterCount,
    setSearchQuery,
    clearSearch,
    applySortAndFilters,
    resetSortAndFilters,
  } = useScopedSkuPresentation(scopeKey);
  const [sortFilterSheetOpen, setSortFilterSheetOpen] = useState(false);

  const filteredUnscanned = useMemo(() => {
    const res = processSkuListPresentation({
      items: unscannedLocalSkus,
      descriptor: {
        getId: (item) => item.skuId,
        getSkuCode: (item) => item.skuCode,
        getProductName: (item) => item.skuName,
      },
      searchQuery,
      sortKey,
      filters: [],
    });
    return res.visibleItems;
  }, [unscannedLocalSkus, searchQuery, sortKey]);

  const activeGroups =
    activeTab === 'VALID'
      ? grouping.validGroups
      : activeTab === 'INVALID'
      ? grouping.invalidGroups
      : [];

  const filteredGroups = useMemo(() => {
    const searchMatched = filterP3SkuGroupsBySearch(activeGroups, searchQuery);
    const res = processSkuListPresentation({
      items: searchMatched,
      descriptor: {
        getId: (g) => g.skuKey,
        getSkuCode: (g) => g.skuCode,
        getProductName: (g) => g.skuName,
        getValidCount: (g) => g.validCount,
        getInvalidCount: (g) => g.invalidCount,
      },
      searchQuery: '',
      sortKey,
      filters,
    });
    return res.visibleItems;
  }, [activeGroups, searchQuery, sortKey, filters]);

  const sortOptions: Array<{ key: SkuSortKey; label: string }> =
    activeTab === 'UNSCANNED'
      ? [
          { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
          { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
          { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
          { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
        ]
      : [
          { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
          { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
          { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
          { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
          { key: 'VALID_DESC', label: SKU_SORT_LABELS.VALID_DESC },
          { key: 'INVALID_DESC', label: SKU_SORT_LABELS.INVALID_DESC },
        ];

  const availableFilterTags: SkuFilterTag[] =
    activeTab === 'INVALID' ? ['HAS_INVALID'] : [];

  const hasSearchOrFilter =
    searchQuery.trim().length > 0 || activeSortFilterCount > 0;
  const totalInCurrentTab =
    activeTab === 'UNSCANNED'
      ? unscannedLocalSkus.length
      : activeGroups.length;
  const filteredInCurrentTab =
    activeTab === 'UNSCANNED'
      ? filteredUnscanned.length
      : filteredGroups.length;

  const visibleUnscannedIds = useMemo(
    () => filteredUnscanned.map((s) => s.skuId),
    [filteredUnscanned]
  );
  const selectedVisibleUnscannedCount = useMemo(() => {
    if (!selectedUnscannedSkuIds) return 0;
    return visibleUnscannedIds.filter((id) => selectedUnscannedSkuIds.has(id))
      .length;
  }, [visibleUnscannedIds, selectedUnscannedSkuIds]);

  const allVisibleUnscannedSelected =
    visibleUnscannedIds.length > 0 &&
    selectedVisibleUnscannedCount === visibleUnscannedIds.length;
  const someVisibleUnscannedSelected =
    selectedVisibleUnscannedCount > 0 && !allVisibleUnscannedSelected;

  const preservedExpectedSkuIdSet = useMemo(
    () => new Set(preservedExpectedSkuIds),
    [preservedExpectedSkuIds]
  );

  const p3InvalidSkuDescriptor = useMemo<
    InvalidSkuGroupDescriptor<P3SkuEpcGroup>
  >(
    () => ({
      getGroupId: (g) => g.skuKey,
      isUnknownGroup: (g) => g.isUnresolved || !g.skuId,
      getInvalidEpcCount: (g) => g.invalidCount,
      getRetainedValidEpcCount: (g) => g.validCount,
      getTargetInvalidIds: (g) => g.invalidEpcs.map((e) => e.epcCode),
      isPreservedExpectedGroup: (g) =>
        Boolean(g.skuId && preservedExpectedSkuIdSet.has(g.skuId)),
    }),
    [preservedExpectedSkuIdSet]
  );

  const invalidBulkSelection = useInvalidSkuBulkSelection({
    allInvalidGroups: grouping.invalidGroups,
    visibleInvalidGroups:
      activeTab === 'INVALID' && allowBulkInvalidRemoval ? filteredGroups : [],
    descriptor: p3InvalidSkuDescriptor,
    resetKey: `${scopeKey}::${searchQuery}::${sortKey}::${filters.join(',')}`,
  });

  useEffect(() => {
    onInvalidBulkModalOpenChange?.(invalidBulkSelection.dialogOpen);
  }, [invalidBulkSelection.dialogOpen, onInvalidBulkModalOpenChange]);

  return (
    <section
      aria-labelledby="p3-transfer-epc-list-heading"
      data-ux-authority="HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0"
      className="space-y-[12px]"
    >
      {/* Heading & Summary */}
      <div className="flex items-center justify-between gap-[8px]">
        <h2
          id="p3-transfer-epc-list-heading"
          className="text-[16px] font-semibold leading-[24px] text-[#101828]"
        >
          {sectionTitle}
        </h2>
        <span className="text-[12px] font-medium text-[#6A7282] tabular-nums shrink-0">
          {grouping.totalValidEpcCount} hợp lệ · {grouping.totalInvalidEpcCount}{' '}
          lỗi
        </span>
      </div>

      {/* 3 Canonical Result Tabs: Chưa quét / Hợp lệ / Không hợp lệ */}
      <div
        role="tablist"
        aria-label="Phân loại danh sách SKU cần chuyển"
        className="grid grid-cols-3 border-b border-[#E5E7EB]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'UNSCANNED'}
          onClick={() => onTabChange('UNSCANNED')}
          className={`min-h-[44px] pb-[10px] pt-[6px] px-[4px] flex items-center justify-center gap-[4px] border-b-2 text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'UNSCANNED'
              ? 'border-[#155DFC] text-[#155DFC]'
              : 'border-transparent text-[#6A7282] hover:text-[#364153]'
          }`}
        >
          <span>{CANONICAL_EPC_RESULT_TAB_LABELS.UNSCANNED}</span>
          <span
            className={`px-[6px] py-[2px] rounded-full text-[11px] font-semibold tabular-nums ${
              activeTab === 'UNSCANNED'
                ? 'bg-[#EFF6FF] text-[#155DFC]'
                : 'bg-[#F3F4F6] text-[#4A5565]'
            }`}
          >
            {formatCountTwoDigits(unscannedLocalSkus.length)}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'VALID'}
          onClick={() => onTabChange('VALID')}
          className={`min-h-[44px] pb-[10px] pt-[6px] px-[4px] flex items-center justify-center gap-[4px] border-b-2 text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'VALID'
              ? 'border-[#155DFC] text-[#155DFC]'
              : 'border-transparent text-[#6A7282] hover:text-[#364153]'
          }`}
        >
          <span>{CANONICAL_EPC_RESULT_TAB_LABELS.VALID}</span>
          <span
            className={`px-[6px] py-[2px] rounded-full text-[11px] font-semibold tabular-nums ${
              activeTab === 'VALID'
                ? 'bg-[#DCFCE7] text-[#008236]'
                : 'bg-[#F3F4F6] text-[#4A5565]'
            }`}
          >
            {formatCountTwoDigits(grouping.validGroups.length)}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'INVALID'}
          onClick={() => onTabChange('INVALID')}
          className={`min-h-[44px] pb-[10px] pt-[6px] px-[4px] flex items-center justify-center gap-[4px] border-b-2 text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'INVALID'
              ? 'border-[#155DFC] text-[#155DFC]'
              : 'border-transparent text-[#6A7282] hover:text-[#364153]'
          }`}
        >
          <span>{CANONICAL_EPC_RESULT_TAB_LABELS.INVALID}</span>
          <span
            className={`px-[6px] py-[2px] rounded-full text-[11px] font-semibold tabular-nums ${
              activeTab === 'INVALID'
                ? 'bg-[#FEE2E2] text-[#E7000B]'
                : 'bg-[#F3F4F6] text-[#4A5565]'
            }`}
          >
            {formatCountTwoDigits(grouping.invalidGroups.length)}
          </span>
        </button>
      </div>

      {/* Invalid Warning Banner (ONLY on Không hợp lệ tab when invalid results exist) */}
      {activeTab === 'INVALID' && grouping.totalInvalidEpcCount > 0 && (
        <div
          role="alert"
          className="rounded-[12px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[12px] flex items-start gap-[10px]"
        >
          <AlertTriangle
            size={18}
            className="text-[#E7000B] shrink-0 mt-[1px]"
            aria-hidden="true"
          />
          <p className="text-[13px] font-medium leading-[19px] text-[#82181A]">
            Phải xử lý tất cả EPC không hợp lệ trước khi hoàn thành phiếu chuyển
            vị trí
          </p>
        </div>
      )}

      {/* Search Bar */}
      {(totalInCurrentTab > 0 || activeTab !== 'UNSCANNED') && (
        <EpcListSearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          totalCount={totalInCurrentTab}
          filteredCount={filteredInCurrentTab}
          enableQrSearch={activeTab !== 'UNSCANNED'}
          onOpenSortFilter={() => setSortFilterSheetOpen(true)}
          activeSortFilterCount={activeSortFilterCount}
          sortFilterActiveLabel={
            sortKey !== 'DEFAULT' ? SKU_SORT_LABELS[sortKey] : null
          }
          onResetSortFilter={resetSortAndFilters}
          qrCandidates={[
            ...grouping.validGroups
              .flatMap((g) => g.validEpcs)
              .slice(0, 3)
              .map((e) => ({ epcCode: e.epcCode, tabLabel: 'Hợp lệ' })),
            ...grouping.invalidGroups
              .flatMap((g) => g.invalidEpcs)
              .slice(0, 3)
              .map((e) => ({ epcCode: e.epcCode, tabLabel: 'Không hợp lệ' })),
          ]}
          qrContextLabel={activeTab === 'INVALID' ? 'Không hợp lệ' : 'Hợp lệ'}
          placeholder={
            activeTab === 'UNSCANNED'
              ? 'Tìm kiếm SKU chưa quét...'
              : 'Tìm kiếm EPC...'
          }
        />
      )}

      {/* Refinement #16: SKU-Level Bulk Invalid EPC Selection Toolbar */}
      {activeTab === 'INVALID' &&
        allowBulkInvalidRemoval &&
        Boolean(onBulkRemoveInvalidEpcs) &&
        filteredGroups.length > 0 && (
          <InvalidSkuBulkSelectionBar
            visibleCount={filteredGroups.length}
            selectAllState={invalidBulkSelection.selectAllState}
            impact={invalidBulkSelection.impact}
            onToggleSelectAll={invalidBulkSelection.toggleSelectAllVisible}
            onRequestBulkRemove={invalidBulkSelection.requestOpenDialog}
            disabled={invalidBulkDisabled}
          />
        )}

      {/* TAB 1: CHƯA QUÉT (Bulk SKU Management & Local Scan launch on Setup; read-only scope on Results) */}
      {activeTab === 'UNSCANNED' && (
        <div className="space-y-[10px]">
          {allowBulkSkuManagement && onOpenAddSkuPicker && (
            <div className="flex items-center justify-between gap-[10px]">
              {visibleUnscannedIds.length > 0 && onToggleSelectAllUnscanned ? (
                <button
                  type="button"
                  onClick={() =>
                    onToggleSelectAllUnscanned(visibleUnscannedIds)
                  }
                  className="inline-flex items-center gap-[8px] text-[13px] font-semibold text-[#364153] hover:text-[#155DFC] cursor-pointer"
                >
                  <span
                    className={`w-[18px] h-[18px] rounded-[5px] border flex items-center justify-center ${
                      allVisibleUnscannedSelected || someVisibleUnscannedSelected
                        ? 'bg-[#155DFC] border-[#155DFC] text-white'
                        : 'bg-white border-[#99A1AF] text-transparent'
                    }`}
                  >
                    {allVisibleUnscannedSelected ? (
                      <Check size={12} strokeWidth={3} />
                    ) : someVisibleUnscannedSelected ? (
                      <Minus size={12} strokeWidth={3} />
                    ) : null}
                  </span>
                  <span>
                    Chọn tất cả ({visibleUnscannedIds.length})
                  </span>
                </button>
              ) : (
                <span className="text-[12px] font-medium text-[#6A7282]">
                  Chọn SKU khả dụng trong kho làm việc
                </span>
              )}

              <button
                type="button"
                onClick={onOpenAddSkuPicker}
                className="h-[36px] px-[12px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[13px] font-semibold inline-flex items-center gap-[5px] transition-colors cursor-pointer shrink-0"
              >
                <Plus size={15} aria-hidden="true" />
                <span>Thêm SKU</span>
              </button>
            </div>
          )}

          {unscannedLocalSkus.length === 0 ? (
            <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-[16px] py-[24px] text-center">
              <p className="text-[13px] leading-[19px] text-[#6A7282]">
                {grouping.distinctSkuCount === 0
                  ? allowBulkSkuManagement
                    ? 'Chưa có SKU nào được thêm. Nhấn "Thêm SKU" để chọn từ danh sách SKU khả dụng trong kho làm việc, hoặc dùng "Quét chung (Global Scan)".'
                    : 'Chưa có SKU nào đang chờ quét.'
                  : 'Tất cả SKU đã chọn đều đã có kết quả quét.'}
              </p>
            </div>
          ) : filteredUnscanned.length === 0 && hasSearchOrFilter ? (
            <EpcSearchEmptyState
              onClearSearch={() => {
                clearSearch();
                resetSortAndFilters();
              }}
            />
          ) : (
            filteredUnscanned.map((sku, idx) => {
              const isSelected = Boolean(
                selectedUnscannedSkuIds?.has(sku.skuId)
              );
              const sequenceLabel = formatEpcSequenceNumber(idx + 1);
              const hasDrilldown = Boolean(onOpenUnscannedSkuDetail);
              const hasFooterActions =
                (allowLocalScan && Boolean(onStartLocalScan)) ||
                Boolean(onRemoveLocalSku);

              return (
                <div
                  key={sku.skuId}
                  data-p3-unscanned-sku-card={sku.skuCode}
                  className={`rounded-[16px] border p-[14px] transition-colors ${
                    isSelected
                      ? 'border-[#155DFC] bg-[#EFF6FF]/40'
                      : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1]'
                  }`}
                >
                  <div className="flex items-start gap-[10px]">
                    {allowBulkSkuManagement && onToggleSelectUnscannedSku && (
                      <button
                        type="button"
                        onClick={() => onToggleSelectUnscannedSku(sku.skuId)}
                        aria-label={`Chọn ${sku.skuCode}`}
                        aria-pressed={isSelected}
                        className="shrink-0 w-[28px] h-[28px] -mt-[2px] flex items-center justify-center rounded-[6px] hover:bg-[#F3F4F6] cursor-pointer"
                      >
                        {isSelected ? (
                          <CheckSquare size={20} className="text-[#155DFC]" />
                        ) : (
                          <Square size={20} className="text-[#99A1AF]" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!hasDrilldown}
                      onClick={() => onOpenUnscannedSkuDetail?.(sku)}
                      className={`min-w-0 flex-1 text-left ${
                        hasDrilldown ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-[8px]">
                        <div className="flex items-center gap-[6px] min-w-0">
                          <EpcSequenceBadge
                            sequenceLabel={sequenceLabel}
                            tone="neutral"
                          />
                          <p className="text-[15px] font-semibold leading-[21px] text-[#101828] break-words min-w-0">
                            {sku.skuCode}
                          </p>
                        </div>
                        <ChevronRight
                          size={18}
                          data-sku-card-chevron="upper-right"
                          className="text-[#99A1AF] shrink-0 mt-[2px]"
                          aria-hidden="true"
                        />
                      </div>

                      <p className="mt-[3px] text-[13px] leading-[19px] text-[#4A5565] break-words">
                        {sku.skuName}
                      </p>

                      <div className="mt-[10px] pt-[9px] border-t border-[#F3F4F6] space-y-[5px]">
                        <div className="flex items-center justify-between gap-[8px]">
                          <span className="text-[12.5px] font-medium text-[#4A5565]">
                            Dự kiến:
                          </span>
                          <span className="text-[13px] font-semibold tabular-nums text-[#155DFC]">
                            {formatCountTwoDigits(sku.expectedMovableEpcCount)}{' '}
                            EPC
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-[8px]">
                          <span className="text-[12.5px] font-medium text-[#4A5565] inline-flex items-center gap-[4px] shrink-0">
                            <MapPin
                              size={12}
                              className="text-[#6A7282] shrink-0"
                              aria-hidden="true"
                            />
                            <span>Vị trí hiện tại:</span>
                          </span>
                          <span className="text-[12.5px] font-medium text-[#101828] text-right break-words">
                            {sku.currentLocationSummary}
                          </span>
                        </div>
                      </div>
                    </button>
                  </div>

                  {hasFooterActions && (
                    <div className="mt-[10px] pt-[9px] border-t border-[#F3F4F6] flex items-center justify-end gap-[8px]">
                      {allowLocalScan && onStartLocalScan && (
                        <button
                          type="button"
                          data-p3-local-scan-sku={sku.skuCode}
                          onClick={() =>
                            onStartLocalScan(sku.skuId, sku.skuCode)
                          }
                          className="h-[34px] px-[12px] rounded-[8px] border border-[#00A63E] bg-white hover:bg-[#F0FDF4] text-[#00A63E] text-[12px] font-semibold inline-flex items-center gap-[5px] transition-colors cursor-pointer"
                        >
                          <ScanLine size={14} aria-hidden="true" />
                          <span>Quét theo SKU</span>
                        </button>
                      )}
                      {onRemoveLocalSku && (
                        <button
                          type="button"
                          onClick={() => onRemoveLocalSku(sku.skuId)}
                          aria-label={`Bỏ chọn ${sku.skuCode}`}
                          className="w-[34px] h-[34px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                        >
                          <X size={16} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2 & 3: HỢP LỆ & KHÔNG HỢP LỆ (No redundant status pills repeating active tab) */}
      {activeTab !== 'UNSCANNED' && (
        <div className="space-y-[12px]">
          {activeGroups.length === 0 ? (
            <div className="rounded-[16px] border border-[#E5E7EB] bg-white px-[16px] py-[28px] text-center">
              {activeTab === 'INVALID' ? (
                <div className="flex flex-col items-center gap-[6px]">
                  <CheckCircle2
                    size={28}
                    className="text-[#00A63E]"
                    aria-hidden="true"
                  />
                  <p className="text-[14px] font-semibold text-[#008236]">
                    {grouping.totalValidEpcCount > 0
                      ? '✓ Đã xử lý hết EPC không hợp lệ.'
                      : 'Chưa có EPC không hợp lệ.'}
                  </p>
                </div>
              ) : (
                <p className="text-[13px] text-[#6A7282]">
                  Chưa có EPC hợp lệ nào được ghi nhận.
                </p>
              )}
            </div>
          ) : filteredGroups.length === 0 && hasSearchOrFilter ? (
            <EpcSearchEmptyState
              onClearSearch={() => {
                clearSearch();
                resetSortAndFilters();
              }}
            />
          ) : (
            filteredGroups.map((group, idx) => {
              const isInvalidOrMixed = group.invalidCount > 0;
              const sequenceLabel = formatEpcSequenceNumber(idx + 1);

              if (!isInvalidOrMixed) {
                return (
                  <button
                    key={group.skuKey}
                    type="button"
                    data-source-node-id="2460:2235"
                    onClick={() => onOpenGroupDetail(group)}
                    className="w-full text-left rounded-[16px] bg-white border border-[#B9F8CF] p-[16px] hover:bg-[#F0FDF4]/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-[8px]">
                      <div className="flex items-center gap-[6px] min-w-0">
                        <EpcSequenceBadge
                          sequenceLabel={sequenceLabel}
                          tone="success"
                        />
                        <p className="text-[16px] font-semibold leading-[22px] text-[#101828] break-words min-w-0">
                          {group.skuCode}
                        </p>
                      </div>
                      <ChevronRight
                        size={18}
                        data-sku-card-chevron="upper-right"
                        className="text-[#99A1AF] shrink-0 mt-[2px]"
                        aria-hidden="true"
                      />
                    </div>

                    <p className="mt-[4px] text-[14px] leading-[20px] text-[#4A5565] break-words">
                      {group.skuName}
                    </p>

                    <div className="mt-[12px] pt-[10px] border-t border-[#B9F8CF]/70 space-y-[6px]">
                      <div className="flex items-center justify-between gap-[8px]">
                        <span className="text-[14px] font-medium text-[#008236]">
                          Đã quét:
                        </span>
                        <span className="text-[14px] font-bold tabular-nums text-[#0D542B]">
                          {group.validCount} EPC
                        </span>
                      </div>
                      {group.validCurrentLocationSummary && (
                        <div
                          data-p3-scanned-sku-location-summary={group.skuCode}
                          className="flex items-start justify-between gap-[8px]"
                        >
                          <span className="text-[12.5px] font-medium text-[#4A5565] inline-flex items-center gap-[4px] shrink-0">
                            <MapPin
                              size={12}
                              className="text-[#6A7282] shrink-0"
                              aria-hidden="true"
                            />
                            <span>Vị trí hiện tại:</span>
                          </span>
                          <span className="text-[12.5px] font-medium text-[#101828] text-right break-words">
                            {group.validCurrentLocationSummary}
                          </span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              }

              const isGroupSelected = invalidBulkSelection.isSelected(
                group.skuKey
              );
              const showInvalidCheckbox =
                allowBulkInvalidRemoval && Boolean(onBulkRemoveInvalidEpcs);

              const invalidCardContent = (
                <>
                  <div className="flex items-start justify-between gap-[8px]">
                    <div className="flex items-center gap-[6px] min-w-0">
                      <EpcSequenceBadge
                        sequenceLabel={sequenceLabel}
                        tone="danger"
                      />
                      <p className="text-[16px] font-semibold leading-[22px] text-[#101828] break-words min-w-0">
                        {group.skuCode}
                      </p>
                    </div>
                    <ChevronRight
                      size={18}
                      data-sku-card-chevron="upper-right"
                      className="text-[#99A1AF] shrink-0 mt-[2px]"
                      aria-hidden="true"
                    />
                  </div>

                  <p className="mt-[4px] text-[14px] leading-[20px] text-[#4A5565] break-words">
                    {group.skuName}
                  </p>

                  <div className="mt-[12px] pt-[10px] border-t border-[#FFC9C9]/70 space-y-[6px]">
                    <div className="flex items-center justify-between gap-[8px]">
                      <span className="text-[14px] font-medium text-[#008236]">
                        Hợp lệ:
                      </span>
                      <span className="text-[14px] font-bold tabular-nums text-[#0D542B]">
                        {group.validCount} EPC
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-[8px]">
                      <span className="text-[14px] font-medium text-[#E7000B]">
                        Không hợp lệ:
                      </span>
                      <span className="text-[14px] font-bold tabular-nums text-[#82181A]">
                        {group.invalidCount} EPC
                      </span>
                    </div>
                    {group.validCount > 0 && group.validCurrentLocationSummary && (
                      <div
                        data-p3-scanned-sku-location-summary={group.skuCode}
                        className="flex items-start justify-between gap-[8px] pt-[2px]"
                      >
                        <span className="text-[12.5px] font-medium text-[#4A5565] inline-flex items-center gap-[4px] shrink-0">
                          <MapPin
                            size={12}
                            className="text-[#6A7282] shrink-0"
                            aria-hidden="true"
                          />
                          <span>Vị trí hiện tại:</span>
                        </span>
                        <span className="text-[12.5px] font-medium text-[#101828] text-right break-words">
                          {group.validCurrentLocationSummary}
                        </span>
                      </div>
                    )}
                  </div>
                </>
              );

              if (showInvalidCheckbox) {
                return (
                  <div
                    key={group.skuKey}
                    data-source-node-id="2460:2312"
                    className={`w-full rounded-[16px] border p-[16px] transition-colors flex items-start gap-[8px] ${
                      isGroupSelected
                        ? 'bg-[#FFF5F5] border-[#155DFC]'
                        : 'bg-[#FEF2F2] border-[#FFC9C9] hover:border-[#FCA5A5]'
                    }`}
                  >
                    <div className="shrink-0 -mt-[4px]">
                      <EpcSelectionCheckbox
                        checked={isGroupSelected}
                        disabled={invalidBulkDisabled}
                        onChange={() =>
                          invalidBulkSelection.toggleGroup(group.skuKey)
                        }
                        ariaLabel={`Chọn SKU ${group.skuCode}`}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenGroupDetail(group)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {invalidCardContent}
                    </button>
                  </div>
                );
              }

              return (
                <button
                  key={group.skuKey}
                  type="button"
                  data-source-node-id="2460:2312"
                  onClick={() => onOpenGroupDetail(group)}
                  className="w-full text-left rounded-[16px] bg-[#FEF2F2] border border-[#FFC9C9] p-[16px] hover:bg-[#FEE2E2]/60 transition-colors cursor-pointer"
                >
                  {invalidCardContent}
                </button>
              );
            })
          )}
        </div>
      )}

      {allowBulkInvalidRemoval && onBulkRemoveInvalidEpcs && (
        <BulkInvalidEpcRemovalDialog
          open={invalidBulkSelection.dialogOpen}
          impact={invalidBulkSelection.impact}
          isSubmitting={invalidBulkSelection.isSubmitting}
          onCancel={invalidBulkSelection.closeDialog}
          onConfirm={() => {
            void invalidBulkSelection.confirmRemoval((currentImpact) => {
              onBulkRemoveInvalidEpcs(
                currentImpact.targetInvalidIds,
                currentImpact
              );
            });
          }}
        />
      )}

      <SkuSortFilterSheet
        open={sortFilterSheetOpen}
        onClose={() => setSortFilterSheetOpen(false)}
        sortOptions={sortOptions}
        availableFilterTags={availableFilterTags}
        appliedSortKey={sortKey}
        appliedFilters={filters}
        onApply={applySortAndFilters}
      />
    </section>
  );
};
