import { Package } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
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
import {
  CancelledReceivingAttemptRecord,
  TransferDocument,
  TransferStatus,
} from '../../../domain/models/transfer';
import { formatDateTimeVi } from '../../transfer-out/services/transferSelectors';
import { InboundTransferDocumentCard } from '../components/InboundTransferDocumentCard';
import { InboundTransferFilterSheet } from '../components/InboundTransferFilterSheet';
import { P2_ROUTE_PATHS } from '../p2Routes';
import {
  filterInboundTransfers,
  ReceivingListStatusTab,
} from '../services/receivingSelectors';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';

/**
 * P2 Receiving Document List Screen (Section XI — Nodes 2458:620, 2458:655, 2458:2209, 2458:2358).
 * Strictly scoped to destinationWarehouseId === activeWarehouse.id.
 * Excludes P1 DRAFT transfers, supports Single-EPC Document Search (Refinement #17 Part C), and exposes NO Create FAB.
 */
export const TransferInboundListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    inboundTransfers,
    listSearchQuery,
    setListSearchQuery,
    listStatusTab,
    setListStatusTab,
    appliedFilters,
    setAppliedFilters,
    resetFilters,
    openReceipt,
    openCancelledAttempt,
    workingReceipt,
    pendingCompletionSuccess,
    dismissCompletionSuccess,
    requestGuardedNavigation,
    toastMessage,
  } = useReceivingWorkflow();

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const epcLookup = useDocumentEpcLookup({
    dataset,
    moduleKey: 'P2_TRANSFER_IN',
    activeWarehouseId: activeWarehouse.id,
  });

  // Defensively clear stale post-completion success dialog state if user returned to list via browser history
  useEffect(() => {
    if (pendingCompletionSuccess) {
      dismissCompletionSuccess();
    }
  }, [pendingCompletionSuccess, dismissCompletionSuccess]);

  const filtered = useMemo(() => {
    if (!epcLookup.activeLookup) {
      return filterInboundTransfers(inboundTransfers, {
        destinationWarehouseId: activeWarehouse.id,
        searchQuery: listSearchQuery,
        statusTab: listStatusTab,
        filters: appliedFilters,
        warehouses: dataset.warehouses,
      });
    }

    const matchedTransferSet = new Set(
      epcLookup.activeLookup.matchedTransferIds
    );
    const matchedAttemptSet = new Set(
      epcLookup.activeLookup.matchedCancelledAttemptIds
    );

    const activeScopedDocs = inboundTransfers
      .filter((doc) => matchedTransferSet.has(doc.id))
      .map((doc) => ({
        ...doc,
        cancelledReceivingAttempts: [],
      }));

    const baseActive = filterInboundTransfers(activeScopedDocs, {
      destinationWarehouseId: activeWarehouse.id,
      searchQuery: listSearchQuery,
      statusTab: listStatusTab,
      filters: appliedFilters,
      warehouses: dataset.warehouses,
    });

    const attemptCarrierDocs = inboundTransfers
      .map((doc) => ({
        ...doc,
        cancelledReceivingAttempts: (
          doc.cancelledReceivingAttempts ?? []
        ).filter((a) => matchedAttemptSet.has(a.attemptId)),
      }))
      .filter((doc) => doc.cancelledReceivingAttempts.length > 0);

    const baseAttempts = filterInboundTransfers(attemptCarrierDocs, {
      destinationWarehouseId: activeWarehouse.id,
      searchQuery: listSearchQuery,
      statusTab: 'ALL',
      filters: appliedFilters,
      warehouses: dataset.warehouses,
    });

    const visibleCancelledAttempts =
      listStatusTab === 'ALL' || listStatusTab === 'CANCELLED'
        ? baseAttempts.cancelledAttempts
        : [];

    return {
      items: baseActive.items,
      cancelledAttempts: visibleCancelledAttempts,
      allCount:
        baseActive.inTransitCount +
        baseActive.completedCount +
        baseAttempts.cancelledAttempts.length,
      inTransitCount: baseActive.inTransitCount,
      completedCount: baseActive.completedCount,
      cancelledCount: baseAttempts.cancelledAttempts.length,
      activeFilterCount: baseActive.activeFilterCount,
    };
  }, [
    inboundTransfers,
    epcLookup.activeLookup,
    activeWarehouse.id,
    listSearchQuery,
    listStatusTab,
    appliedFilters,
    dataset.warehouses,
  ]);

  const proceedOpenReceipt = (doc: TransferDocument) => {
    if (openReceipt(doc.id)) {
      onNavigate(P2_ROUTE_PATHS.DETAIL);
    }
  };

  const handleSelectDocument = (doc: TransferDocument) => {
    if (
      workingReceipt?.isDirty &&
      workingReceipt.transferId !== doc.id
    ) {
      requestGuardedNavigation('P2_DIRTY_RECEIPT', () =>
        proceedOpenReceipt(doc)
      );
      return;
    }
    proceedOpenReceipt(doc);
  };

  const handleSelectCancelledAttempt = (
    attempt: CancelledReceivingAttemptRecord
  ) => {
    openCancelledAttempt(attempt);
    onNavigate(P2_ROUTE_PATHS.DETAIL);
  };

  const handleRevealAllEpcMatches = () => {
    setListStatusTab('ALL');
    resetFilters();
    setListSearchQuery('');
  };

  const statusTags: GlobalListStatusTag[] = [
    { id: 'ALL', label: 'Tất cả', count: filtered.allCount },
    { id: 'IN_TRANSIT', label: 'Đang đi', count: filtered.inTransitCount },
    { id: 'COMPLETED', label: 'Hoàn thành', count: filtered.completedCount },
    {
      id: 'CANCELLED',
      label: 'Đã hủy',
      count: filtered.cancelledCount,
      tone: 'danger',
    },
  ];

  const hasAnyWarehouseReceipts = inboundTransfers.length > 0;
  const hasActiveSearchOrFilters =
    listSearchQuery.trim().length > 0 ||
    filtered.activeFilterCount > 0 ||
    listStatusTab !== 'ALL';
  const visibleMatchCount =
    filtered.items.length + filtered.cancelledAttempts.length;

  const listSourceNodeId = !hasAnyWarehouseReceipts
    ? '2458:620'
    : inboundTransfers.some((d) => d.status === TransferStatus.COMPLETED)
      ? '2458:2209'
      : '2458:655';

  return (
    <MobileAppShell
      screenId="P2-TRANSFER-INBOUND-LIST"
      sourceNodeId={listSourceNodeId}
    >
      <AppHeader
        title="Nhận hàng"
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
          searchPlaceholder="Tìm kiếm phiếu nhận..."
          searchAriaLabel="Tìm kiếm phiếu nhận"
          onOpenEpcLookup={epcLookup.openScanner}
          hasActiveEpcLookup={epcLookup.isLookupActive}
          epcLookupBanner={
            <ActiveEpcLookupBanner
              lookupResult={epcLookup.activeLookup}
              visibleMatchCount={visibleMatchCount}
              totalModuleMatchCount={
                epcLookup.activeLookup?.matchedDocumentIds.length ?? 0
              }
              onClearLookup={epcLookup.clearLookup}
              onRevealAllMatched={handleRevealAllEpcMatches}
              onRetryLookup={epcLookup.retryLookup}
            />
          }
          onOpenFilter={() => setFilterSheetOpen(true)}
          filterAriaLabel="Mở bộ lọc phiếu nhận"
          activeFilterCount={filtered.activeFilterCount}
          statusTags={statusTags}
          activeStatusId={listStatusTab}
          onStatusChange={(id) =>
            setListStatusTab(id as ReceivingListStatusTab)
          }
          statusAriaLabel="Trạng thái phiếu nhận"
        />
      </div>

      {/* Main Scrollable List / Empty State */}
      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px]">
        {epcLookup.activeLookup && visibleMatchCount === 0 ? (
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
        ) : !hasAnyWarehouseReceipts ? (
          <div className="py-[56px] px-[20px] flex flex-col items-center text-center">
            <div className="w-[72px] h-[72px] rounded-full bg-[#F3F4F6] flex items-center justify-center">
              <Package size={36} className="text-[#99A1AF]" strokeWidth={1.6} />
            </div>
            <h2 className="mt-[18px] text-[18px] font-semibold text-[#101828]">
              Danh sách phiếu nhận rỗng
            </h2>
            <p className="mt-[6px] text-[14px] text-[#6A7282]">
              Hãy tạo phiếu chuyển hàng bạn nhé !
            </p>
          </div>
        ) : visibleMatchCount === 0 ? (
          <div className="py-[48px] px-[20px] flex flex-col items-center text-center">
            <div className="w-[64px] h-[64px] rounded-full bg-[#F3F4F6] flex items-center justify-center">
              <Package size={30} className="text-[#99A1AF]" strokeWidth={1.6} />
            </div>
            <h2 className="mt-[16px] text-[16px] font-semibold text-[#101828]">
              Không tìm thấy phiếu nhận phù hợp
            </h2>
            <p className="mt-[6px] text-[13px] text-[#6A7282]">
              Thử thay đổi từ khóa tìm kiếm, tab trạng thái hoặc xóa bộ lọc hiện tại.
            </p>
            {hasActiveSearchOrFilters && (
              <button
                type="button"
                onClick={() => {
                  setListSearchQuery('');
                  setListStatusTab('ALL');
                  resetFilters();
                }}
                className="mt-[16px] h-[40px] px-[18px] rounded-[10px] border border-[#D1D5DC] bg-white text-[13px] font-semibold text-[#101828] hover:bg-[#F9FAFB] cursor-pointer"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-[12px]">
            {filtered.items.map((doc) => (
              <InboundTransferDocumentCard
                key={doc.id}
                document={doc}
                warehouses={dataset.warehouses}
                skus={dataset.skus}
                onSelect={handleSelectDocument}
              />
            ))}

            {filtered.cancelledAttempts.map((attempt) => (
              <button
                key={attempt.attemptId}
                type="button"
                onClick={() => handleSelectCancelledAttempt(attempt)}
                data-cancelled-receiving-attempt={attempt.attemptId}
                className="w-full text-left bg-white border border-[#FECACA] rounded-[12px] p-[14px] space-y-[8px] hover:border-[#F87171] active:bg-[#FEF2F2]/40 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-[8px]">
                  <div className="min-w-0">
                    <span className="text-[15px] font-bold text-[#101828]">
                      {attempt.receiptCode}
                    </span>
                    <span className="ml-[6px] text-[12px] text-[#6A7282]">
                      Lượt #{attempt.attemptSequence} · {attempt.transferCode}
                    </span>
                  </div>
                  <span className="inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#FEE2E2] text-[#B91C1C] text-[12px] font-semibold shrink-0">
                    Đã hủy
                  </span>
                </div>
                <div className="flex items-center justify-between text-[12px] text-[#4A5565]">
                  <span>
                    Người hủy: <strong>{attempt.cancelledByName}</strong>
                  </span>
                  <span className="tabular-nums">
                    {formatDateTimeVi(attempt.cancelledAt)}
                  </span>
                </div>
                <p className="text-[12px] text-[#6A7282]">
                  Dữ liệu đóng băng:{' '}
                  {attempt.snapshot.frozenData.recordedValidEpcs.length} EPC hợp lệ
                  {' · '}
                  {attempt.snapshot.frozenData.recordedInvalidEpcs.length} EPC lỗi
                </p>
              </button>
            ))}
          </div>
        )}
      </main>

      {/* Filter Modal Sheet (Node 2458:2568) */}
      <InboundTransferFilterSheet
        open={filterSheetOpen}
        initialFilters={appliedFilters}
        warehouses={dataset.warehouses}
        activeWarehouseId={activeWarehouse.id}
        onClose={() => setFilterSheetOpen(false)}
        onApply={setAppliedFilters}
        onReset={resetFilters}
      />

      <SingleEpcLookupScannerModal
        open={epcLookup.scannerOpen}
        moduleKey="P2_TRANSFER_IN"
        warehouseName={activeWarehouse.name}
        sampleCandidates={epcLookup.sampleCandidates}
        onCaptureSingleEpc={epcLookup.executeSingleEpcCapture}
        onCancel={epcLookup.closeScanner}
      />

      {/* Transient Toast */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[20px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-[0_8px_24px_rgba(16,24,40,0.28)] text-center"
        >
          {toastMessage}
        </div>
      )}
    </MobileAppShell>
  );
};
