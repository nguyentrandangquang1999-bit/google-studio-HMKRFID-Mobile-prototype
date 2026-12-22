import { CheckCircle2, Package, Plus, X } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  ActiveEpcLookupBanner,
  EpcLookupEmptyStateCard,
  SingleEpcLookupScannerModal,
  useDocumentEpcLookup,
} from '../../../components/shared/DocumentEpcLookupControls';
import {
  GlobalListFilterBar,
  GlobalListStatusTag,
} from '../../../components/shared/GlobalListFilterBar';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { useAdaptiveFloatingMenu } from '../../../components/shared/useAdaptiveFloatingMenu';
import {
  isStocktakeFinalized,
  StocktakeDocument,
  StocktakeListStatusTab,
} from '../../../domain/models/stocktake';
import { StocktakeDocumentCard } from '../components/StocktakeDocumentCard';
import { StocktakeFilterSheet } from '../components/StocktakeFilterSheet';
import { P5_ROUTE_PATHS } from '../p5Routes';
import { filterStocktakeDocuments } from '../services/stocktakeSelectors';
import { useStocktake } from '../state/StocktakeContext';

/**
 * Stocktake Document List Screen (Section XII — Sources 2459:34, 2459:84, 2459:1537, 2459:1643, 2459:1748).
 * Strictly scoped to activeWarehouseId, with live tabs (Tất cả / Tạm / Đã xác nhận),
 * search, Single-EPC Document Search (Refinement #17 Part C), 4-field filter sheet, empty states, and speed-dial FAB.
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

  const epcLookup = useDocumentEpcLookup({
    dataset,
    moduleKey: 'P5_STOCKTAKE',
    activeWarehouseId: activeWarehouse.id,
  });

  const fabContainerRef = useRef<HTMLDivElement | null>(null);
  const {
    open: fabOpen,
    toggleMenu: toggleFabMenu,
    collapseMenu: collapseFabMenu,
  } = useAdaptiveFloatingMenu({
    hidden: filterSheetOpen || epcLookup.scannerOpen,
    menuContainerRef: fabContainerRef,
  });

  const warehouseDocsCount = useMemo(
    () =>
      stocktakeDocuments.filter((doc) => doc.warehouseId === activeWarehouse.id)
        .length,
    [stocktakeDocuments, activeWarehouse.id]
  );

  const epcScopedStocktakeDocuments = useMemo(() => {
    if (!epcLookup.activeLookup) return stocktakeDocuments;
    const matchedSet = new Set(epcLookup.activeLookup.matchedDocumentIds);
    return stocktakeDocuments.filter((doc) => matchedSet.has(doc.id));
  }, [stocktakeDocuments, epcLookup.activeLookup]);

  const filtered = useMemo(
    () =>
      filterStocktakeDocuments(epcScopedStocktakeDocuments, {
        activeWarehouseId: activeWarehouse.id,
        searchQuery: listSearchQuery,
        statusTab: listStatusTab,
        filters: appliedFilters,
      }),
    [
      epcScopedStocktakeDocuments,
      activeWarehouse.id,
      listSearchQuery,
      listStatusTab,
      appliedFilters,
    ]
  );

  const handleOpenCreate = () => {
    collapseFabMenu();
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

  const handleRevealAllEpcMatches = () => {
    setListStatusTab('ALL');
    clearAppliedFilters();
    setListSearchQuery('');
  };

  const statusTags: GlobalListStatusTag[] = [
    { id: 'ALL', label: 'Tất cả', count: filtered.allCount },
    { id: 'DRAFT', label: 'Tạm', count: filtered.draftCount },
    { id: 'CONFIRMED', label: 'Đã xác nhận', count: filtered.confirmedCount },
    {
      id: 'CANCELLED',
      label: 'Đã hủy',
      count: filtered.cancelledCount,
      tone: 'danger',
    },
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

      {/* Sticky Global Search + EPC Lookup + Filter + Rounded Status Filter Tags */}
      <div className="sticky top-[61px] z-10">
        <GlobalListFilterBar
          searchQuery={listSearchQuery}
          onSearchChange={setListSearchQuery}
          searchPlaceholder="Tìm kiếm phiếu kiểm..."
          searchAriaLabel="Tìm kiếm phiếu kiểm"
          onOpenEpcLookup={epcLookup.openScanner}
          hasActiveEpcLookup={epcLookup.isLookupActive}
          epcLookupBanner={
            <ActiveEpcLookupBanner
              lookupResult={epcLookup.activeLookup}
              visibleMatchCount={filtered.items.length}
              totalModuleMatchCount={
                epcLookup.activeLookup?.matchedDocumentIds.length ?? 0
              }
              onClearLookup={epcLookup.clearLookup}
              onRevealAllMatched={handleRevealAllEpcMatches}
              onRetryLookup={epcLookup.retryLookup}
            />
          }
          onOpenFilter={() => setFilterSheetOpen(true)}
          filterAriaLabel="Mở bộ lọc phiếu kiểm kê"
          activeFilterCount={filtered.activeFilterCount}
          statusTags={statusTags}
          activeStatusId={listStatusTab}
          onStatusChange={(id) =>
            setListStatusTab(id as StocktakeListStatusTab)
          }
          statusAriaLabel="Lọc theo trạng thái phiếu kiểm kê"
          extraRow={
            filtered.activeFilterCount > 0 ? (
              <div className="flex items-center justify-between text-[12px] text-[#155DFC]">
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
            ) : undefined
          }
        />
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
      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[14px] pb-[132px] space-y-[12px]">
        {epcLookup.activeLookup && filtered.items.length === 0 ? (
          <EpcLookupEmptyStateCard
            lookupResult={epcLookup.activeLookup}
            totalModuleMatchCount={
              epcLookup.activeLookup.matchedDocumentIds.length
            }
            onClearLookup={epcLookup.clearLookup}
            onRevealAllMatched={handleRevealAllEpcMatches}
            onRetryLookup={epcLookup.retryLookup}
            onRescanEpc={epcLookup.openScanner}
          />
        ) : warehouseDocsCount === 0 ? (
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

      {/* Adaptive Speed-Dial FAB (default expanded, scroll-aware, zero darkened backdrop) */}
      {!filterSheetOpen && !epcLookup.scannerOpen && (
        <div
          ref={fabContainerRef}
          data-adaptive-fab="true"
          data-fab-state={fabOpen ? 'expanded' : 'collapsed'}
          className="fixed bottom-[max(20px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-full max-w-[440px] px-[16px] pointer-events-none z-40 flex flex-col items-end gap-[10px]"
        >
          {fabOpen && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="pointer-events-auto h-[42px] px-[16px] rounded-full bg-white text-[#101828] border border-[#D1D5DC] shadow-[0_8px_20px_rgba(16,24,40,0.16)] text-[14px] font-semibold flex items-center gap-[8px] hover:bg-[#F9FAFB] active:bg-[#F3F4F6] transition-all cursor-pointer"
            >
              <span className="w-[24px] h-[24px] rounded-full bg-[#155DFC] text-white flex items-center justify-center">
                <Plus size={15} />
              </span>
              <span>Tạo phiếu kiểm hàng</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleFabMenu}
            aria-label={
              fabOpen ? 'Đóng menu tạo phiếu kiểm' : 'Mở menu tạo phiếu kiểm hàng'
            }
            aria-expanded={fabOpen}
            className={`pointer-events-auto w-[56px] h-[56px] rounded-full shadow-lg flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
              fabOpen
                ? 'bg-[#101828] text-white hover:bg-[#1E2939]'
                : 'bg-[#155DFC] text-white hover:bg-[#1447E6]'
            }`}
          >
            {fabOpen ? <X size={24} /> : <Plus size={26} />}
          </button>
        </div>
      )}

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

      <SingleEpcLookupScannerModal
        open={epcLookup.scannerOpen}
        moduleKey="P5_STOCKTAKE"
        warehouseName={activeWarehouse.name}
        sampleCandidates={epcLookup.sampleCandidates}
        onCaptureSingleEpc={epcLookup.executeSingleEpcCapture}
        onCancel={epcLookup.closeScanner}
      />
    </MobileAppShell>
  );
};
