import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  ScanLine,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  EpcListSearchBar,
  EpcSearchEmptyState,
} from '../../../components/shared/EpcListStandardControls';
import {
  SkuSortFilterSheet,
  useScopedSkuPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import {
  P3GroupedEpcSummary,
  P3ResultTabKey,
  P3SkuEpcGroup,
  P3UnscannedLocalSkuItem,
} from '../../../domain/models/locationTransfer';
import { CANONICAL_EPC_RESULT_TAB_LABELS } from '../../../services/utils/epcListUtils';
import {
  buildPresentationScopeKey,
  processSkuListPresentation,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
} from '../../../services/utils/epcSortFilterUtils';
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
  onStartLocalScan?: (skuId: string, skuCode: string) => void;
  onRemoveLocalSku?: (skuId: string) => void;
  sectionTitle?: string;
}

/**
 * Phase 07 R2.2 — Unified 3-Tab P3 Result Panel
 * Source Authority:
 * - HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0 (HUMAN_BA_UX_OVERRIDE)
 * - HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 (Canonical Tabs: Chưa quét / Hợp lệ / Không hợp lệ)
 *
 * Shared across P3 Setup (immediately upon selecting a valid destination) and P3 Results screen
 * to guarantee one unified state model without duplicate result lists.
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
  onStartLocalScan,
  onRemoveLocalSku,
  sectionTitle = 'Danh sách EPC để chuyển',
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
        aria-label="Phân loại danh sách EPC chuyển vị trí"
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

      {/* Search Bar (QR Search enabled on EPC result tabs; disabled on SKU-only Chưa quét tab) */}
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

      {/* TAB 1: CHƯA QUÉT (Presentation-only Local Scan SKU scope; never fabricates EPCs) */}
      {activeTab === 'UNSCANNED' && (
        <div className="space-y-[10px]">
          {unscannedLocalSkus.length === 0 ? (
            <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-[16px] py-[24px] text-center">
              <p className="text-[13px] leading-[19px] text-[#6A7282]">
                {grouping.distinctSkuCount === 0
                  ? 'Chưa có SKU hoặc EPC nào được chọn. Sử dụng Quét chung (Global Scan) hoặc Tìm và Thêm SKU để bắt đầu.'
                  : 'Tất cả SKU đã chọn đều đã có kết quả quét. Bạn có thể thêm SKU mới hoặc tiếp tục Quét chung (Global Scan).'}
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
            filteredUnscanned.map((sku) => (
              <div
                key={sku.skuId}
                className="min-h-[64px] rounded-[12px] border border-[#E5E7EB] bg-white px-[14px] py-[12px] flex items-center justify-between gap-[10px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-[6px]">
                    <p className="text-[14px] font-semibold text-[#101828] truncate">
                      {sku.skuCode}
                    </p>
                    <span className="shrink-0 px-[8px] py-[2px] rounded-full bg-[#F3F4F6] text-[#4A5565] text-[11px] font-semibold">
                      Chưa quét
                    </span>
                  </div>
                  <p className="mt-[2px] text-[12px] text-[#6A7282] truncate">
                    {sku.skuName}
                  </p>
                </div>

                <div className="flex items-center gap-[6px] shrink-0">
                  {onStartLocalScan && (
                    <button
                      type="button"
                      onClick={() => onStartLocalScan(sku.skuId, sku.skuCode)}
                      className="h-[36px] px-[12px] rounded-[8px] border border-[#00A63E] bg-white hover:bg-[#F0FDF4] text-[#00A63E] text-[12px] font-semibold inline-flex items-center gap-[5px] transition-colors cursor-pointer"
                    >
                      <ScanLine size={14} aria-hidden="true" />
                      <span>Quét</span>
                    </button>
                  )}
                  {onRemoveLocalSku && (
                    <button
                      type="button"
                      onClick={() => onRemoveLocalSku(sku.skuId)}
                      aria-label={`Bỏ chọn ${sku.skuCode}`}
                      className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2 & 3: HỢP LỆ & KHÔNG HỢP LỆ (Master 29/04 Grouped SKU Cards) */}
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
            filteredGroups.map((group) => {
              const isInvalidOrMixed = group.invalidCount > 0;

              if (!isInvalidOrMixed) {
                return (
                  <button
                    key={group.skuKey}
                    type="button"
                    data-source-node-id="2460:2235"
                    onClick={() => onOpenGroupDetail(group)}
                    className="w-full text-left rounded-[16px] bg-[#F0FDF4] border border-[#B9F8CF] p-[16px] hover:bg-[#DCFCE7]/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-[10px]">
                      <span className="text-[16px] font-semibold leading-[22px] text-[#101828] break-words">
                        {group.skuCode}
                      </span>
                      <span className="shrink-0 px-[10px] py-[3px] rounded-full bg-[#00A63E] text-white text-[12px] font-semibold">
                        Hợp lệ
                      </span>
                    </div>

                    <p className="mt-[4px] text-[14px] leading-[20px] text-[#4A5565] break-words">
                      {group.skuName}
                    </p>

                    <div className="mt-[12px] pt-[10px] border-t border-[#B9F8CF]/70 flex items-center justify-between gap-[8px]">
                      <span className="text-[14px] font-medium text-[#008236]">
                        Đã quét:
                      </span>
                      <span className="inline-flex items-center gap-[4px] text-[14px] font-bold tabular-nums text-[#0D542B]">
                        <span>{group.validCount} EPC</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </span>
                    </div>
                  </button>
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
                  <div className="flex items-start justify-between gap-[10px]">
                    <span className="text-[16px] font-semibold leading-[22px] text-[#101828] break-words">
                      {group.skuCode}
                    </span>
                    <span className="shrink-0 px-[10px] py-[3px] rounded-full bg-[#E7000B] text-white text-[12px] font-semibold">
                      Lỗi
                    </span>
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
                      <span className="inline-flex items-center gap-[4px] text-[14px] font-bold tabular-nums text-[#82181A]">
                        <span>{group.invalidCount} EPC</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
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
