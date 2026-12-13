import {
  CheckCircle2,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  isStocktakeFinalized,
  StocktakeDocument,
  StocktakeListStatusTab,
} from '../../../domain/models/stocktake';
import { StocktakeDocumentCard } from '../components/StocktakeDocumentCard';
import { StocktakeFilterSheet } from '../components/StocktakeFilterSheet';
import { P5_ROUTE_PATHS } from '../p5Routes';
import {
  filterStocktakeDocuments,
  formatTwoDigits,
} from '../services/stocktakeSelectors';
import { useStocktake } from '../state/StocktakeContext';

/**
 * Stocktake Document List Screen (Section XII — Sources 2459:34, 2459:84, 2459:1537, 2459:1643, 2459:1748).
 * Strictly scoped to activeWarehouseId, with live tabs (Tất cả / Tạm / Đã xác nhận),
 * search, 4-field filter sheet, empty states, and speed-dial FAB.
 */
export const StocktakeListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    stocktakeDocuments,
    listSearchQuery,
    setListSearchQuery,
    listStatusTab,
    setListStatusTab,
    appliedFilters,
    setAppliedFilters,
    clearAppliedFilters,
    clearCreateSetup,
    openStocktakeDocument,
    toastMessage,
    clearToast,
  } = useStocktake();

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);

  const warehouseDocsCount = useMemo(
    () =>
      stocktakeDocuments.filter((doc) => doc.warehouseId === activeWarehouse.id)
        .length,
    [stocktakeDocuments, activeWarehouse.id]
  );

  const filtered = useMemo(
    () =>
      filterStocktakeDocuments(stocktakeDocuments, {
        activeWarehouseId: activeWarehouse.id,
        searchQuery: listSearchQuery,
        statusTab: listStatusTab,
        filters: appliedFilters,
      }),
    [
      stocktakeDocuments,
      activeWarehouse.id,
      listSearchQuery,
      listStatusTab,
      appliedFilters,
    ]
  );

  const handleOpenCreate = () => {
    setFabOpen(false);
    clearCreateSetup();
    onNavigate(P5_ROUTE_PATHS.CREATE);
  };

  const handleSelectDocument = (doc: StocktakeDocument) => {
    const opened = openStocktakeDocument(doc.id);
    if (!opened) return;
    if (isStocktakeFinalized(opened.status)) {
      onNavigate(P5_ROUTE_PATHS.SUMMARY);
    } else {
      onNavigate(P5_ROUTE_PATHS.DETAIL);
    }
  };

  const statusTabs: Array<{
    key: StocktakeListStatusTab;
    label: string;
    count: number;
  }> = [
    { key: 'ALL', label: 'Tất cả', count: filtered.allCount },
    { key: 'DRAFT', label: 'Tạm', count: filtered.draftCount },
    { key: 'CONFIRMED', label: 'Đã xác nhận', count: filtered.confirmedCount },
    { key: 'CANCELLED', label: 'Đã hủy', count: filtered.cancelledCount },
  ];

  const sourceNodeId =
    warehouseDocsCount === 0
      ? '2459:34'
      : filtered.items.some((d) => isStocktakeFinalized(d.status))
        ? '2459:1643'
        : '2459:84';

  return (
    <MobileAppShell screenId="P5-STOCKTAKE-LIST" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Kiểm kê"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại trang chủ"
        sourceReference={sourceNodeId}
      />

      {/* Sticky Search + Filter + Status Tabs */}
      <div className="sticky top-[61px] z-10 bg-white border-b border-[#E5E7EB]">
        <div className="px-[16px] pt-[12px] pb-[10px] flex items-center gap-[8px]">
          <div className="relative flex-1 min-w-0">
            <Search
              size={18}
              className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={listSearchQuery}
              onChange={(e) => setListSearchQuery(e.target.value)}
              placeholder="Tìm kiếm phiếu kiểm..."
              aria-label="Tìm kiếm phiếu kiểm"
              className="w-full h-[42px] pl-[38px] pr-[32px] rounded-[10px] bg-[#F3F4F6] text-[14px] text-[#101828] placeholder:text-[#6A7282] focus:outline-none focus:ring-2 focus:ring-[#155DFC]/30"
            />
            {listSearchQuery && (
              <button
                type="button"
                onClick={() => setListSearchQuery('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[24px] h-[24px] rounded-full flex items-center justify-center text-[#6A7282] hover:bg-[#E5E7EB] cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            aria-label="Mở bộ lọc phiếu kiểm kê"
            className={`relative h-[42px] px-[12px] rounded-[10px] border flex items-center justify-center gap-[6px] text-[13px] font-medium shrink-0 transition-colors cursor-pointer ${
              filtered.activeFilterCount > 0
                ? 'border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]'
                : 'border-[#D1D5DC] bg-white text-[#364153] hover:bg-[#F9FAFB]'
            }`}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            {filtered.activeFilterCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-[5px] rounded-full bg-[#155DFC] text-white text-[11px] font-semibold tabular-nums">
                {filtered.activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Active Filter Notice */}
        {filtered.activeFilterCount > 0 && (
          <div className="px-[16px] pb-[8px] flex items-center justify-between text-[12px] text-[#155DFC]">
            <span>
              Đang áp dụng {filtered.activeFilterCount} bộ lọc tại{' '}
              <strong>{activeWarehouse.name}</strong>
            </span>
            <button
              type="button"
              onClick={clearAppliedFilters}
              className="font-semibold underline hover:text-[#1447E6] cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          </div>
        )}

        {/* Status Tabs: Tất cả / Tạm / Đã xác nhận / Đã hủy */}
        <div
          role="tablist"
          className="flex items-center overflow-x-auto px-[8px] gap-[4px]"
        >
          {statusTabs.map((tab) => {
            const isActive = listStatusTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setListStatusTab(tab.key)}
                className={`relative shrink-0 flex-1 py-[10px] px-[8px] text-[13px] font-medium flex items-center justify-center gap-[4px] whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#155DFC] font-semibold'
                    : 'text-[#6A7282] hover:text-[#101828]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums">
                  ({formatTwoDigits(tab.count)})
                </span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-[6px] right-[6px] h-[2px] bg-[#155DFC] rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Transient Toast Banner */}
      {toastMessage && (
        <div className="px-[16px] pt-[12px]">
          <div className="bg-[#DCFCE7] border border-[#B9F8CF] rounded-[12px] px-[12px] py-[10px] flex items-center justify-between gap-[8px]">
            <div className="flex items-center gap-[8px] min-w-0">
              <CheckCircle2
                size={18}
                className="text-[#008236] shrink-0"
                aria-hidden="true"
              />
              <span className="text-[13px] font-medium text-[#008236] break-words">
                {toastMessage}
              </span>
            </div>
            <button
              type="button"
              onClick={clearToast}
              aria-label="Đóng thông báo"
              className="text-[#008236] hover:opacity-75 cursor-pointer shrink-0"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* List Body */}
      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[14px] pb-[96px] space-y-[12px]">
        {warehouseDocsCount === 0 ? (
          <div
            data-source-node-id="2459:34"
            className="mt-[56px] flex flex-col items-center justify-center text-center px-[20px]"
          >
            <div className="w-[64px] h-[64px] rounded-full bg-[#F3F4F6] text-[#99A1AF] flex items-center justify-center mb-[14px]">
              <Package size={32} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <p className="text-[16px] font-semibold text-[#101828]">
              Danh sách phiếu kiểm rỗng
            </p>
            <p className="mt-[6px] text-[14px] leading-[20px] text-[#6A7282] max-w-[260px]">
              Hãy tạo phiếu kiểm hàng bạn nhé !
            </p>
          </div>
        ) : filtered.items.length === 0 ? (
          <div className="mt-[48px] flex flex-col items-center justify-center text-center px-[20px]">
            <p className="text-[16px] font-semibold text-[#101828]">
              Không tìm thấy phiếu kiểm kê phù hợp
            </p>
            <p className="mt-[6px] text-[14px] leading-[20px] text-[#6A7282] max-w-[260px]">
              Thử thay đổi từ khóa tìm kiếm, tab trạng thái hoặc xóa bộ lọc đang
              áp dụng.
            </p>
            {(listSearchQuery || filtered.activeFilterCount > 0 || listStatusTab !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setListSearchQuery('');
                  clearAppliedFilters();
                  setListStatusTab('ALL');
                }}
                className="mt-[14px] px-[14px] py-[8px] rounded-[10px] bg-[#EFF6FF] text-[#155DFC] text-[13px] font-semibold hover:bg-[#DBEAFE] cursor-pointer"
              >
                Đặt lại tìm kiếm &amp; bộ lọc
              </button>
            )}
          </div>
        ) : (
          filtered.items.map((doc) => (
            <StocktakeDocumentCard
              key={doc.id}
              document={doc}
              dataset={dataset}
              onSelect={handleSelectDocument}
            />
          ))
        )}
      </main>

      {/* Speed-Dial Backdrop */}
      {fabOpen && (
        <div
          onClick={() => setFabOpen(false)}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-black/35"
        />
      )}

      {/* Speed-Dial FAB */}
      <div className="fixed bottom-[20px] left-1/2 -translate-x-1/2 w-full max-w-[440px] px-[16px] pointer-events-none z-40 flex flex-col items-end gap-[12px]">
        {fabOpen && (
          <button
            type="button"
            onClick={handleOpenCreate}
            className="pointer-events-auto h-[44px] px-[16px] rounded-full bg-white text-[#101828] border border-[#E5E7EB] shadow-lg text-[14px] font-semibold flex items-center gap-[8px] hover:bg-[#F9FAFB] active:bg-[#F3F4F6] cursor-pointer"
          >
            <span className="w-[24px] h-[24px] rounded-full bg-[#155DFC] text-white flex items-center justify-center">
              <Plus size={15} />
            </span>
            <span>Tạo phiếu kiểm hàng</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setFabOpen((prev) => !prev)}
          aria-label={
            fabOpen ? 'Đóng menu tạo phiếu kiểm' : 'Mở menu tạo phiếu kiểm hàng'
          }
          aria-expanded={fabOpen}
          className={`pointer-events-auto w-[56px] h-[56px] rounded-full shadow-lg flex items-center justify-center transition-colors cursor-pointer ${
            fabOpen
              ? 'bg-[#101828] text-white hover:bg-[#1E2939]'
              : 'bg-[#155DFC] text-white hover:bg-[#1447E6]'
          }`}
        >
          {fabOpen ? <X size={24} /> : <Plus size={26} />}
        </button>
      </div>

      {/* 4-field Stocktake Filter Sheet */}
      <StocktakeFilterSheet
        open={filterSheetOpen}
        activeWarehouseId={activeWarehouse.id}
        dataset={dataset}
        initialFilters={appliedFilters}
        onApply={setAppliedFilters}
        onClear={clearAppliedFilters}
        onClose={() => setFilterSheetOpen(false)}
      />
    </MobileAppShell>
  );
};
