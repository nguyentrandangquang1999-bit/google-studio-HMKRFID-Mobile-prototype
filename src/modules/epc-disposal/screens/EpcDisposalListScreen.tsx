import { CheckCircle2, FileX2, Lock, Plus, Search, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { EpcDisposalDocument } from '../../../domain/models/epcDisposal';
import { AppCapability } from '../../../domain/models/permissions';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { DisposalDocumentCard } from '../components/DisposalDocumentCard';
import { DisposalFilterSheet } from '../components/DisposalFilterSheet';
import { P7_ROUTE_PATHS } from '../p7Routes';
import {
  DEFAULT_DISPOSAL_LIST_FILTERS,
  DisposalListAdvancedFilters,
  DisposalListStatusTab,
  filterDisposalDocumentsWithCounts,
} from '../services/disposalSelectors';
import { useEpcDisposal } from '../state/EpcDisposalContext';

/**
 * P7 Disposal Document List Screen — Source 2885:390 (02/06 REMASTERED).
 * Standardized to Global Search & Filter Standard (Phase 08 Refinement #11 REQ-03 + Refinement #17 Part C).
 * - Title: "Danh sách Phiếu Xuất huỷ"
 * - Search Bar + Quét EPC + Lọc button + rounded Status Filter Tags (Tất cả / Tạm / Hoàn thành / Đã hủy)
 * - Strictly scoped to activeWarehouseId and DISPOSE_EPC RBAC capability
 * - Empty states + Speed-dial FAB ("Tạo phiếu xuất huỷ") that opens Create Setup without creating a draft.
 */
export const EpcDisposalListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    disposalDocuments,
    listSearchQuery,
    setListSearchQuery,
    listStatusTab,
    setListStatusTab,
    resetCreateSetup,
    openDisposalDocument,
    toastMessage,
    clearToast,
  } = useEpcDisposal();

  const [advancedFilters, setAdvancedFilters] =
    useState<DisposalListAdvancedFilters>(DEFAULT_DISPOSAL_LIST_FILTERS);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const epcLookup = useDocumentEpcLookup({
    dataset,
    moduleKey: 'P7_EPC_DISPOSAL',
    activeWarehouseId: activeWarehouse.id,
  });

  const { checkPermission } = useActorPermission();
  const disposalPerm = checkPermission(
    AppCapability.DISPOSE_EPC,
    activeWarehouse.id
  );
  const fabContainerRef = useRef<HTMLDivElement | null>(null);
  const {
    open: fabOpen,
    toggleMenu: toggleFabMenu,
    collapseMenu: collapseFabMenu,
  } = useAdaptiveFloatingMenu({
    hidden: !disposalPerm.allowed || filterSheetOpen || epcLookup.scannerOpen,
    menuContainerRef: fabContainerRef,
  });

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => clearToast(), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage, clearToast]);

  const warehouseDocsCount = useMemo(
    () =>
      disposalDocuments.filter((doc) => doc.warehouseId === activeWarehouse.id)
        .length,
    [disposalDocuments, activeWarehouse.id]
  );

  const epcScopedDisposalDocuments = useMemo(() => {
    if (!epcLookup.activeLookup) return disposalDocuments;
    const matchedSet = new Set(epcLookup.activeLookup.matchedDocumentIds);
    return disposalDocuments.filter((doc) => matchedSet.has(doc.id));
  }, [disposalDocuments, epcLookup.activeLookup]);

  const filteredResult = useMemo(
    () =>
      filterDisposalDocumentsWithCounts(epcScopedDisposalDocuments, {
        activeWarehouseId: activeWarehouse.id,
        searchQuery: listSearchQuery,
        statusTab: listStatusTab,
        filters: advancedFilters,
      }),
    [
      epcScopedDisposalDocuments,
      activeWarehouse.id,
      listSearchQuery,
      listStatusTab,
      advancedFilters,
    ]
  );
  const filteredDocs = filteredResult.items;

  const statusTags: GlobalListStatusTag[] = [
    { id: 'ALL', label: 'Tất cả', count: filteredResult.allCount },
    { id: 'DRAFT', label: 'Tạm', count: filteredResult.draftCount },
    {
      id: 'COMPLETED',
      label: 'Hoàn thành',
      count: filteredResult.completedCount,
    },
    {
      id: 'CANCELLED',
      label: 'Đã hủy',
      count: filteredResult.cancelledCount,
      tone: 'danger',
    },
  ];

  const handleOpenCreate = () => {
    collapseFabMenu();
    if (!disposalPerm.allowed) return;
    resetCreateSetup();
    onNavigate(P7_ROUTE_PATHS.CREATE);
  };

  const handleSelectDocument = (doc: EpcDisposalDocument) => {
    const opened = openDisposalDocument(doc.id);
    if (!opened) return;
    onNavigate(P7_ROUTE_PATHS.DETAIL);
  };

  const handleRevealAllEpcMatches = () => {
    setListStatusTab('ALL');
    setAdvancedFilters(DEFAULT_DISPOSAL_LIST_FILTERS);
    setListSearchQuery('');
  };

  const hasSearchQuery = listSearchQuery.trim().length > 0;
  const hasAnyActiveFilter =
    hasSearchQuery ||
    listStatusTab !== 'ALL' ||
    filteredResult.activeFilterCount > 0;

  return (
    <MobileAppShell screenId="P7-DISPOSAL-LIST" sourceNodeId="2885:390">
      <AppHeader
        title="Danh sách Phiếu Xuất huỷ"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại Xử lý Chênh lệch"
        sourceReference="2885:390"
      />

      {/* Global Search, EPC Lookup, Filter Button & Rounded Status Filter Tags */}
      <GlobalListFilterBar
        searchQuery={listSearchQuery}
        onSearchChange={setListSearchQuery}
        searchPlaceholder="Tìm theo mã phiếu..."
        searchAriaLabel="Tìm theo mã phiếu"
        onOpenEpcLookup={epcLookup.openScanner}
        hasActiveEpcLookup={epcLookup.isLookupActive}
        epcLookupBanner={
          <ActiveEpcLookupBanner
            lookupResult={epcLookup.activeLookup}
            visibleMatchCount={filteredDocs.length}
            totalModuleMatchCount={
              epcLookup.activeLookup?.matchedDocumentIds.length ?? 0
            }
            onClearLookup={epcLookup.clearLookup}
            onRevealAllMatched={handleRevealAllEpcMatches}
            onRetryLookup={epcLookup.retryLookup}
          />
        }
        onOpenFilter={() => setFilterSheetOpen(true)}
        filterAriaLabel="Mở bộ lọc Phiếu Xuất huỷ"
        activeFilterCount={filteredResult.activeFilterCount}
        statusTags={statusTags}
        activeStatusId={listStatusTab}
        onStatusChange={(id) => setListStatusTab(id as DisposalListStatusTab)}
        statusAriaLabel="Lọc trạng thái phiếu xuất hủy"
      />

      {/* Main Content */}
      <main className="flex-1 px-[16px] pt-[14px] pb-[132px] bg-[#F9FAFB]">
        {!disposalPerm.allowed && disposalPerm.message && (
          <div
            role="alert"
            className="mb-[12px] px-[12px] py-[10px] rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] text-[#C10007] text-[12px] flex items-start gap-[8px]"
          >
            <Lock size={15} className="shrink-0 mt-[1px]" aria-hidden="true" />
            <span>{disposalPerm.message}</span>
          </div>
        )}

        {toastMessage && (
          <div
            role="status"
            className="mb-[12px] px-[14px] py-[10px] rounded-[10px] bg-[#F0FDF4] border border-[#B9F8CF] text-[#008236] text-[13px] font-medium flex items-center justify-between gap-[8px]"
          >
            <span className="flex items-center gap-[8px] min-w-0">
              <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{toastMessage}</span>
            </span>
            <button
              type="button"
              onClick={clearToast}
              aria-label="Đóng thông báo"
              className="text-[#008236] hover:opacity-75 shrink-0 cursor-pointer"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        {epcLookup.activeLookup && filteredDocs.length === 0 ? (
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
          <div className="mt-[48px] px-[16px] py-[32px] flex flex-col items-center text-center">
            <div className="w-[64px] h-[64px] rounded-full bg-[#F3F4F6] flex items-center justify-center text-[#99A1AF]">
              <FileX2 size={30} aria-hidden="true" />
            </div>
            <h2 className="mt-[16px] text-[16px] font-semibold text-[#101828]">
              Danh sách phiếu xuất hủy rỗng
            </h2>
            <p className="mt-[6px] text-[14px] text-[#6A7282]">
              Hãy tạo phiếu xuất hủy bạn nhé!
            </p>
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="mt-[40px] px-[16px] py-[28px] flex flex-col items-center text-center">
            <div className="w-[56px] h-[56px] rounded-full bg-[#F3F4F6] flex items-center justify-center text-[#99A1AF]">
              <Search size={24} aria-hidden="true" />
            </div>
            <h2 className="mt-[14px] text-[15px] font-semibold text-[#101828]">
              Không tìm thấy phiếu xuất hủy phù hợp
            </h2>
            <p className="mt-[4px] text-[13px] text-[#6A7282]">
              {hasSearchQuery
                ? `Không có phiếu nào khớp với “${listSearchQuery.trim()}” tại ${activeWarehouse.name}.`
                : `Chưa có phiếu xuất hủy nào khớp bộ lọc tại ${activeWarehouse.name}.`}
            </p>
            {hasAnyActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setListSearchQuery('');
                  setListStatusTab('ALL');
                  setAdvancedFilters(DEFAULT_DISPOSAL_LIST_FILTERS);
                }}
                className="mt-[14px] h-[40px] px-[16px] rounded-[10px] bg-white border border-[#D1D5DC] text-[13px] font-semibold text-[#364153] hover:bg-[#F3F4F6] cursor-pointer"
              >
                Đặt lại tìm kiếm &amp; bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-[12px]">
            {filteredDocs.map((doc) => (
              <DisposalDocumentCard
                key={doc.id}
                document={doc}
                onSelect={handleSelectDocument}
              />
            ))}
          </div>
        )}
      </main>

      {/* Adaptive Speed-Dial FAB (default expanded, scroll-aware, zero darkened backdrop) */}
      {disposalPerm.allowed && !filterSheetOpen && !epcLookup.scannerOpen && (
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
              className="pointer-events-auto flex items-center gap-[10px] bg-white border border-[#D1D5DC] shadow-[0_8px_20px_rgba(16,24,40,0.16)] rounded-full pl-[16px] pr-[12px] h-[44px] text-[14px] font-semibold text-[#101828] hover:bg-[#F9FAFB] active:scale-[0.98] transition-all cursor-pointer"
            >
              <span>Tạo phiếu xuất huỷ</span>
              <span className="w-[28px] h-[28px] rounded-full bg-[#EFF6FF] text-[#155DFC] flex items-center justify-center">
                <Trash2 size={15} aria-hidden="true" />
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleFabMenu}
            aria-label={fabOpen ? 'Đóng menu tạo mới' : 'Mở menu tạo phiếu xuất hủy'}
            aria-expanded={fabOpen}
            className={`pointer-events-auto w-[56px] h-[56px] rounded-full shadow-lg flex items-center justify-center text-white transition-all duration-200 active:scale-95 cursor-pointer ${
              fabOpen
                ? 'bg-[#101828] hover:bg-[#1E2939]'
                : 'bg-[#155DFC] hover:bg-[#1447E6]'
            }`}
          >
            {fabOpen ? (
              <X size={24} strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <Plus size={26} strokeWidth={2.2} aria-hidden="true" />
            )}
          </button>
        </div>
      )}

      {/* Standardized P7 Filter Bottom Sheet */}
      <DisposalFilterSheet
        open={filterSheetOpen}
        filters={advancedFilters}
        onApply={setAdvancedFilters}
        onReset={() => setAdvancedFilters(DEFAULT_DISPOSAL_LIST_FILTERS)}
        onClose={() => setFilterSheetOpen(false)}
      />

      <SingleEpcLookupScannerModal
        open={epcLookup.scannerOpen}
        moduleKey="P7_EPC_DISPOSAL"
        warehouseName={activeWarehouse.name}
        sampleCandidates={epcLookup.sampleCandidates}
        onCaptureSingleEpc={epcLookup.executeSingleEpcCapture}
        onCancel={epcLookup.closeScanner}
      />
    </MobileAppShell>
  );
};
