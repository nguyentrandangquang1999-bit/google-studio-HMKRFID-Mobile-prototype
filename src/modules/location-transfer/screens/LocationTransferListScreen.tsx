import { ArrowLeftRight, Plus, X } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  ActiveEpcLookupBanner,
  EpcLookupEmptyStateCard,
  SingleEpcLookupScannerModal,
  useDocumentEpcLookup,
} from '../../../components/shared/DocumentEpcLookupControls';
import { GlobalListFilterBar } from '../../../components/shared/GlobalListFilterBar';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { useAdaptiveFloatingMenu } from '../../../components/shared/useAdaptiveFloatingMenu';
import { LocationTransferDocumentCard } from '../components/LocationTransferDocumentCard';
import { LocationTransferFilterSheet } from '../components/LocationTransferFilterSheet';
import { P3_ROUTE_PATHS } from '../p3Routes';
import {
  filterLocationTransferRecords,
  NormalizedLocationTransferSummary,
} from '../services/locationTransferListSelectors';
import { useLocationTransfer } from '../state/LocationTransferContext';

/**
 * Phase 08 Refinement #13 (REQ-07) + Refinement #17 (Part C):
 * Canonical P3 Entry Screen — Danh sách Chuyển vị trí (/locations/transfer).
 * - Renders ONLY real persisted completed movement operations in `activeWarehouse` (zero fake seeded history).
 * - Global List Search, Single-EPC Document Search, Filter Bottom Sheet, and Adaptive FAB.
 */
export const LocationTransferListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    listSearchQuery,
    setListSearchQuery,
    listFilters,
    setListFilters,
    clearListFilters,
    openMovementDetail,
    startNewLocationTransfer,
    toastMessage,
  } = useLocationTransfer();

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const epcLookup = useDocumentEpcLookup({
    dataset,
    moduleKey: 'P3_LOCATION_TRANSFER',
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

  const filtered = useMemo(
    () =>
      filterLocationTransferRecords(dataset, {
        activeWarehouseId: activeWarehouse.id,
        searchQuery: listSearchQuery,
        filters: listFilters,
      }),
    [dataset, activeWarehouse.id, listSearchQuery, listFilters]
  );

  const visibleItems = useMemo(() => {
    if (!epcLookup.activeLookup) return filtered.filteredItems;
    const matchedSet = new Set(epcLookup.activeLookup.matchedDocumentIds);
    return filtered.filteredItems.filter((item) =>
      matchedSet.has(item.operationId)
    );
  }, [filtered.filteredItems, epcLookup.activeLookup]);

  const statusTagCount = epcLookup.activeLookup
    ? epcLookup.activeLookup.matchedDocumentIds.length
    : filtered.allItems.length;

  const handleCreateNew = () => {
    collapseFabMenu();
    startNewLocationTransfer();
    onNavigate(P3_ROUTE_PATHS.SETUP);
  };

  const handleSelectRecord = (item: NormalizedLocationTransferSummary) => {
    openMovementDetail(item.operationId);
    onNavigate(P3_ROUTE_PATHS.DETAIL);
  };

  const handleRevealAllEpcMatches = () => {
    clearListFilters();
    setListSearchQuery('');
  };

  const hasActiveSearchOrFilter =
    listSearchQuery.trim().length > 0 || filtered.activeFilterCount > 0;

  return (
    <MobileAppShell
      screenId="P3-LOCATION-TRANSFER-LIST"
      sourceNodeId="REFINEMENT_13_P3_LIST"
    >
      <AppHeader
        title="Chuyển vị trí"
        subtitle={activeWarehouse.name}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại trang chủ"
      />

      {/* Sticky Global Search, EPC Lookup & Filter Bar */}
      <div className="sticky top-[61px] z-10">
        <GlobalListFilterBar
          searchQuery={listSearchQuery}
          onSearchChange={setListSearchQuery}
          searchPlaceholder="Tìm mã phiếu, vị trí, SKU..."
          searchAriaLabel="Tìm kiếm lịch sử chuyển vị trí"
          onOpenEpcLookup={epcLookup.openScanner}
          hasActiveEpcLookup={epcLookup.isLookupActive}
          epcLookupBanner={
            <ActiveEpcLookupBanner
              lookupResult={epcLookup.activeLookup}
              visibleMatchCount={visibleItems.length}
              totalModuleMatchCount={
                epcLookup.activeLookup?.matchedDocumentIds.length ?? 0
              }
              onClearLookup={epcLookup.clearLookup}
              onRevealAllMatched={handleRevealAllEpcMatches}
              onRetryLookup={epcLookup.retryLookup}
            />
          }
          onOpenFilter={() => setFilterSheetOpen(true)}
          filterAriaLabel="Mở bộ lọc chuyển vị trí"
          activeFilterCount={filtered.activeFilterCount}
          statusTags={[
            {
              id: 'ALL',
              label: 'Đã hoàn thành',
              count: statusTagCount,
            },
          ]}
          activeStatusId="ALL"
          onStatusChange={() => {}}
          statusAriaLabel="Trạng thái chuyển vị trí"
          extraRow={
            filtered.activeFilterCount > 0 ? (
              <div className="flex items-center justify-between text-[12px] text-[#155DFC]">
                <span>
                  Đang áp dụng {filtered.activeFilterCount} bộ lọc tại{' '}
                  <strong>{activeWarehouse.name}</strong>
                </span>
                <button
                  type="button"
                  onClick={clearListFilters}
                  className="font-semibold underline hover:text-[#1447E6] cursor-pointer"
                >
                  Đặt lại
                </button>
              </div>
            ) : undefined
          }
        />
      </div>

      {/* List Body */}
      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[14px] pb-[132px] space-y-[12px]">
        {epcLookup.activeLookup && visibleItems.length === 0 ? (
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
        ) : filtered.allItems.length === 0 ? (
          <div className="mt-[56px] flex flex-col items-center justify-center text-center px-[20px]">
            <div className="w-[64px] h-[64px] rounded-full bg-[#F3F4F6] text-[#99A1AF] flex items-center justify-center mb-[14px]">
              <ArrowLeftRight size={30} strokeWidth={1.6} aria-hidden="true" />
            </div>
            <p className="text-[16px] font-semibold text-[#101828]">
              Chưa có phiếu chuyển vị trí nào
            </p>
            <p className="mt-[6px] text-[14px] leading-[20px] text-[#6A7282] max-w-[270px]">
              Nhấn &ldquo;Tạo phiếu chuyển vị trí&rdquo; để bắt đầu điều chuyển
              EPC nội bộ tại {activeWarehouse.name}.
            </p>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="mt-[48px] flex flex-col items-center justify-center text-center px-[20px]">
            <p className="text-[16px] font-semibold text-[#101828]">
              Không tìm thấy phiếu chuyển vị trí phù hợp
            </p>
            <p className="mt-[6px] text-[14px] leading-[20px] text-[#6A7282] max-w-[260px]">
              Thử thay đổi từ khóa tìm kiếm hoặc đặt lại bộ lọc đang áp dụng.
            </p>
            {hasActiveSearchOrFilter && (
              <button
                type="button"
                onClick={() => {
                  setListSearchQuery('');
                  clearListFilters();
                }}
                className="mt-[14px] px-[14px] py-[8px] rounded-[10px] bg-[#EFF6FF] text-[#155DFC] text-[13px] font-semibold hover:bg-[#DBEAFE] cursor-pointer"
              >
                Đặt lại tìm kiếm &amp; bộ lọc
              </button>
            )}
          </div>
        ) : (
          visibleItems.map((item) => (
            <LocationTransferDocumentCard
              key={item.operationId}
              item={item}
              onSelect={handleSelectRecord}
            />
          ))
        )}
      </main>

      {/* Adaptive Speed-Dial FAB */}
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
              onClick={handleCreateNew}
              className="pointer-events-auto h-[42px] px-[16px] rounded-full bg-white text-[#101828] border border-[#D1D5DC] shadow-[0_8px_20px_rgba(16,24,40,0.16)] text-[14px] font-semibold flex items-center gap-[8px] hover:bg-[#F9FAFB] active:bg-[#F3F4F6] transition-all cursor-pointer"
            >
              <span className="w-[24px] h-[24px] rounded-full bg-[#155DFC] text-white flex items-center justify-center">
                <Plus size={15} />
              </span>
              <span>Tạo phiếu chuyển vị trí</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleFabMenu}
            aria-label={
              fabOpen
                ? 'Đóng menu tạo phiếu chuyển vị trí'
                : 'Mở menu tạo phiếu chuyển vị trí'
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

      {/* Filter Bottom Sheet */}
      <LocationTransferFilterSheet
        open={filterSheetOpen}
        activeWarehouseId={activeWarehouse.id}
        dataset={dataset}
        availableActors={filtered.availableActors}
        initialFilters={listFilters}
        onApply={setListFilters}
        onClear={clearListFilters}
        onClose={() => setFilterSheetOpen(false)}
      />

      <SingleEpcLookupScannerModal
        open={epcLookup.scannerOpen}
        moduleKey="P3_LOCATION_TRANSFER"
        warehouseName={activeWarehouse.name}
        sampleCandidates={epcLookup.sampleCandidates}
        onCaptureSingleEpc={epcLookup.executeSingleEpcCapture}
        onCancel={epcLookup.closeScanner}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[90px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-[0_8px_24px_rgba(16,24,40,0.28)] text-center"
        >
          {toastMessage}
        </div>
      )}
    </MobileAppShell>
  );
};
