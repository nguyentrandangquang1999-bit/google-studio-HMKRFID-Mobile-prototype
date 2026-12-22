import { CheckCircle2, Plus, X } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  ActiveEpcLookupBanner,
  EpcLookupEmptyStateCard,
  SingleEpcLookupScannerModal,
  useDocumentEpcLookup,
} from '../../../components/shared/DocumentEpcLookupControls';
import { UnsavedWorkflowRecoveryBanner } from '../../../components/shared/DraftRecoveryControls';
import {
  GlobalListFilterBar,
  GlobalListStatusTag,
} from '../../../components/shared/GlobalListFilterBar';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { useAdaptiveFloatingMenu } from '../../../components/shared/useAdaptiveFloatingMenu';
import {
  TransferDocument,
  TransferGoodsType,
  TransferStatus,
} from '../../../domain/models/transfer';
import { TransferDocumentCard } from '../components/TransferDocumentCard';
import { TransferFilterSheet } from '../components/TransferFilterSheet';
import { P1_ROUTE_PATHS } from '../p1Routes';
import { shouldConfirmReplaceWorkingDraft } from '../services/navigationGuard';
import {
  filterTransferDocuments,
  TransferListStatusTab,
} from '../services/transferSelectors';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Outbound Transfer List Screen (192:369, 192:1116, 192:1303, 192:1400, 192:1497).
 * Strictly scoped to activeWarehouseId with live counters, 7-field filter sheet (204:2),
 * Single-EPC Document Search (Refinement #17 Part C), and speed-dial FAB.
 */
export const TransferOutboundListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    transferDocuments,
    workingDraft,
    requestGuardedNavigation,
    listSearchQuery,
    setListSearchQuery,
    listStatusTab,
    setListStatusTab,
    appliedFilters,
    setAppliedFilters,
    clearAppliedFilters,
    openDraftForEdit,
    openReadOnlyDetail,
    toastMessage,
    clearToast,
    unsavedNewRecoveries,
    resumeUnsavedNewRecovery,
    discardUnsavedNewRecovery,
  } = useTransferWorkflow();

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const epcLookup = useDocumentEpcLookup({
    dataset,
    moduleKey: 'P1_TRANSFER_OUT',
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
      transferDocuments.filter(
        (doc) => doc.sourceWarehouseId === activeWarehouse.id
      ).length,
    [transferDocuments, activeWarehouse.id]
  );

  const epcScopedTransferDocuments = useMemo(() => {
    if (!epcLookup.activeLookup) return transferDocuments;
    const matchedSet = new Set(epcLookup.activeLookup.matchedDocumentIds);
    return transferDocuments.filter((doc) => matchedSet.has(doc.id));
  }, [transferDocuments, epcLookup.activeLookup]);

  const filtered = useMemo(
    () =>
      filterTransferDocuments(epcScopedTransferDocuments, {
        sourceWarehouseId: activeWarehouse.id,
        searchQuery: listSearchQuery,
        statusTab: listStatusTab,
        filters: appliedFilters,
        warehouses: dataset.warehouses,
      }),
    [
      epcScopedTransferDocuments,
      activeWarehouse.id,
      listSearchQuery,
      listStatusTab,
      appliedFilters,
      dataset.warehouses,
    ]
  );

  const proceedOpenDocument = (doc: TransferDocument) => {
    if (doc.status === TransferStatus.DRAFT) {
      if (openDraftForEdit(doc.id)) {
        onNavigate(P1_ROUTE_PATHS.EDITOR);
      }
    } else {
      if (openReadOnlyDetail(doc.id)) {
        onNavigate(P1_ROUTE_PATHS.READONLY_DETAIL);
      }
    }
  };

  const handleSelectDocument = (doc: TransferDocument) => {
    if (
      shouldConfirmReplaceWorkingDraft({
        hasDirtyDraft: Boolean(workingDraft?.isDirty),
        activeWorkingDocumentId: workingDraft?.documentId ?? null,
        targetDocumentId: doc.id,
      })
    ) {
      requestGuardedNavigation('DIRTY_DRAFT', () => proceedOpenDocument(doc));
      return;
    }
    proceedOpenDocument(doc);
  };

  const handleCreateTransfer = () => {
    collapseFabMenu();
    if (
      shouldConfirmReplaceWorkingDraft({
        hasDirtyDraft: Boolean(workingDraft?.isDirty),
        activeWorkingDocumentId: workingDraft?.documentId ?? null,
        targetDocumentId: null,
      })
    ) {
      requestGuardedNavigation('DIRTY_DRAFT', () =>
        onNavigate(P1_ROUTE_PATHS.CREATE_SETUP)
      );
      return;
    }
    onNavigate(P1_ROUTE_PATHS.CREATE_SETUP);
  };

  const handleRevealAllEpcMatches = () => {
    setListStatusTab('ALL');
    clearAppliedFilters();
    setListSearchQuery('');
  };

  const statusTags: GlobalListStatusTag[] = [
    { id: 'ALL', label: 'Tất cả', count: filtered.allCount },
    { id: 'DRAFT', label: 'Tạm', count: filtered.draftCount },
    { id: 'IN_TRANSIT', label: 'Đang đi', count: filtered.inTransitCount },
    {
      id: 'CANCELLED',
      label: 'Đã hủy',
      count: filtered.cancelledCount,
      tone: 'danger',
    },
  ];

  const firstDoc = filtered.items[0];
  const listSourceNodeId =
    warehouseDocsCount === 0 || !firstDoc
      ? '192:369'
      : firstDoc.goodsType === TransferGoodsType.RFID
        ? firstDoc.status === TransferStatus.DRAFT
          ? '192:1400'
          : '192:1497'
        : firstDoc.status === TransferStatus.DRAFT
          ? '192:1116'
          : '192:1303';

  return (
    <MobileAppShell
      screenId="P1-TRANSFER-OUTBOUND-LIST"
      sourceNodeId={listSourceNodeId}
    >
      <AppHeader
        title="Chuyển hàng"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại trang chủ"
        sourceReference={listSourceNodeId}
      />

      {/* Sticky Global Search + EPC Lookup + Filter + Rounded Status Filter Tags */}
      <div className="sticky top-[61px] z-10">
        <GlobalListFilterBar
          searchQuery={listSearchQuery}
          onSearchChange={setListSearchQuery}
          searchPlaceholder="Tìm mã phiếu, người tạo, kho..."
          searchAriaLabel="Tìm kiếm phiếu chuyển hàng"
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
          filterAriaLabel="Mở bộ lọc phiếu chuyển hàng"
          activeFilterCount={filtered.activeFilterCount}
          statusTags={statusTags}
          activeStatusId={listStatusTab}
          onStatusChange={(id) =>
            setListStatusTab(id as TransferListStatusTab)
          }
          statusAriaLabel="Lọc theo trạng thái phiếu chuyển hàng"
          extraRow={
            filtered.activeFilterCount > 0 ? (
              <div className="flex items-center justify-between text-[12px] text-[#155DFC]">
                <span>
                  Đang áp dụng {filtered.activeFilterCount} điều kiện lọc tại{' '}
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

      {/* Transient toast banner */}
      {toastMessage && (
        <div className="px-[16px] pt-[12px]">
          <div className="bg-[#DCFCE7] border border-[#B9F8CF] rounded-[12px] px-[12px] py-[10px] flex items-center justify-between gap-[8px]">
            <div className="flex items-center gap-[8px] min-w-0">
              <CheckCircle2
                size={18}
                className="text-[#008236] shrink-0"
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
      <main className="flex-1 px-[16px] pt-[14px] pb-[132px] space-y-[12px]">
        {/* Phase 07 R2.6 (AC-29): Unsaved New Transfer Recovery Discovery Banner */}
        {unsavedNewRecoveries.map((cp) => (
          <UnsavedWorkflowRecoveryBanner
            key={cp.recoveryId}
            checkpoint={cp}
            title="Có phiếu chuyển hàng chưa lưu tạm"
            onResume={() => {
              if (resumeUnsavedNewRecovery(cp.recoveryId)) {
                onNavigate(P1_ROUTE_PATHS.EDITOR);
              }
            }}
            onDiscard={() => discardUnsavedNewRecovery(cp.recoveryId)}
          />
        ))}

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
            data-source-node-id="192:369"
            className="mt-[48px] flex flex-col items-center justify-center text-center px-[20px]"
          >
            <div className="w-[56px] h-[56px] rounded-full bg-[#EFF6FF] text-[#155DFC] flex items-center justify-center mb-[14px]">
              <Plus size={26} />
            </div>
            <p className="text-[16px] font-semibold text-[#101828]">
              Chưa có phiếu chuyển hàng nào
            </p>
            <p className="mt-[6px] text-[14px] leading-[20px] text-[#6A7282] max-w-[260px]">
              Kho làm việc hiện tại: {activeWarehouse.name}. Nhấn nút + bên dưới
              để tạo phiếu chuyển hàng mới.
            </p>
          </div>
        ) : filtered.items.length === 0 ? (
          <div className="mt-[48px] flex flex-col items-center justify-center text-center px-[20px]">
            <p className="text-[16px] font-semibold text-[#101828]">
              Không tìm thấy phiếu chuyển hàng phù hợp
            </p>
            <p className="mt-[6px] text-[14px] leading-[20px] text-[#6A7282] max-w-[260px]">
              Thử thay đổi từ khóa tìm kiếm, tab trạng thái hoặc xóa bộ lọc đang
              áp dụng.
            </p>
            {(listSearchQuery || filtered.activeFilterCount > 0) && (
              <button
                type="button"
                onClick={() => {
                  setListSearchQuery('');
                  clearAppliedFilters();
                  setListStatusTab('ALL');
                }}
                className="mt-[14px] px-[14px] py-[8px] rounded-[10px] bg-[#EFF6FF] text-[#155DFC] text-[13px] font-semibold hover:bg-[#DBEAFE] cursor-pointer"
              >
                Đặt lại tìm kiếm & bộ lọc
              </button>
            )}
          </div>
        ) : (
          filtered.items.map((doc) => (
            <TransferDocumentCard
              key={doc.id}
              document={doc}
              warehouses={dataset.warehouses}
              skus={dataset.skus}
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
          data-source-node-id={listSourceNodeId}
          className="fixed bottom-[max(20px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-full max-w-[440px] px-[16px] pointer-events-none z-40 flex flex-col items-end gap-[10px]"
        >
          {fabOpen && (
            <button
              type="button"
              onClick={handleCreateTransfer}
              className="pointer-events-auto h-[42px] px-[16px] rounded-full bg-white text-[#101828] border border-[#D1D5DC] shadow-[0_8px_20px_rgba(16,24,40,0.16)] text-[14px] font-semibold flex items-center gap-[8px] hover:bg-[#F9FAFB] active:bg-[#F3F4F6] transition-all cursor-pointer"
            >
              <Plus size={18} className="text-[#155DFC]" />
              <span>Tạo phiếu chuyển hàng</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleFabMenu}
            aria-label={
              fabOpen ? 'Đóng menu tạo phiếu' : 'Mở menu tạo phiếu chuyển hàng'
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

      {/* 7-field Filter Modal Sheet */}
      <TransferFilterSheet
        open={filterSheetOpen}
        initialFilters={appliedFilters}
        warehouses={dataset.warehouses}
        onApply={setAppliedFilters}
        onClear={clearAppliedFilters}
        onClose={() => setFilterSheetOpen(false)}
      />

      <SingleEpcLookupScannerModal
        open={epcLookup.scannerOpen}
        moduleKey="P1_TRANSFER_OUT"
        warehouseName={activeWarehouse.name}
        sampleCandidates={epcLookup.sampleCandidates}
        onCaptureSingleEpc={epcLookup.executeSingleEpcCapture}
        onCancel={epcLookup.closeScanner}
      />
    </MobileAppShell>
  );
};
