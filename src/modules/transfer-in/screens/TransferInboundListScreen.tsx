import { Package, Search, SlidersHorizontal, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  CancelledReceivingAttemptRecord,
  TransferDocument,
  TransferStatus,
} from '../../../domain/models/transfer';
import {
  formatCountTwoDigits,
  formatDateTimeVi,
} from '../../transfer-out/services/transferSelectors';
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
 * Excludes P1 DRAFT transfers and exposes NO Create FAB.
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

  // Defensively clear stale post-completion success dialog state if user returned to list via browser history
  useEffect(() => {
    if (pendingCompletionSuccess) {
      dismissCompletionSuccess();
    }
  }, [pendingCompletionSuccess, dismissCompletionSuccess]);

  const filtered = useMemo(
    () =>
      filterInboundTransfers(inboundTransfers, {
        destinationWarehouseId: activeWarehouse.id,
        searchQuery: listSearchQuery,
        statusTab: listStatusTab,
        filters: appliedFilters,
        warehouses: dataset.warehouses,
      }),
    [
      inboundTransfers,
      activeWarehouse.id,
      listSearchQuery,
      listStatusTab,
      appliedFilters,
      dataset.warehouses,
    ]
  );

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

  const statusTabs: Array<{
    key: ReceivingListStatusTab;
    label: string;
    count: number;
  }> = [
    { key: 'ALL', label: 'Tất cả', count: filtered.allCount },
    { key: 'IN_TRANSIT', label: 'Đang đi', count: filtered.inTransitCount },
    { key: 'COMPLETED', label: 'Hoàn thành', count: filtered.completedCount },
    { key: 'CANCELLED', label: 'Đã hủy', count: filtered.cancelledCount },
  ];

  const hasAnyWarehouseReceipts = inboundTransfers.length > 0;
  const hasActiveSearchOrFilters =
    listSearchQuery.trim().length > 0 ||
    filtered.activeFilterCount > 0 ||
    listStatusTab !== 'ALL';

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

      {/* Sticky Search + Filter + Status Tabs */}
      <div className="sticky top-[61px] z-10 bg-white border-b border-[#E5E7EB]">
        <div className="px-[16px] pt-[12px] pb-[10px] flex items-center gap-[8px]">
          <div className="relative flex-1 min-w-0">
            <Search
              size={18}
              className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
            />
            <input
              type="text"
              value={listSearchQuery}
              onChange={(e) => setListSearchQuery(e.target.value)}
              placeholder="Tìm kiếm phiếu nhận..."
              aria-label="Tìm kiếm phiếu nhận"
              className="w-full h-[42px] pl-[38px] pr-[34px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
            />
            {listSearchQuery && (
              <button
                type="button"
                onClick={() => setListSearchQuery('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[26px] h-[26px] rounded-full flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            aria-label="Mở bộ lọc phiếu nhận"
            className={`relative h-[42px] w-[42px] shrink-0 rounded-[10px] border flex items-center justify-center transition-colors cursor-pointer ${
              filtered.activeFilterCount > 0
                ? 'border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]'
                : 'border-[#D1D5DC] bg-white text-[#364153] hover:bg-[#F9FAFB]'
            }`}
          >
            <SlidersHorizontal size={18} />
            {filtered.activeFilterCount > 0 && (
              <span className="absolute -top-[5px] -right-[5px] min-w-[18px] h-[18px] px-[4px] rounded-full bg-[#155DFC] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {filtered.activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Status Tabs: Tất cả | Đang đi | Hoàn thành | Đã hủy */}
        <div
          className="grid grid-cols-4 border-t border-[#F3F4F6]"
          role="tablist"
          aria-label="Trạng thái phiếu nhận"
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
                className={`min-h-[44px] px-[2px] py-[10px] text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#155DFC] border-b-2 border-[#155DFC]'
                    : 'text-[#6A7282] border-b-2 border-transparent hover:text-[#364153]'
                }`}
              >
                {tab.label} ({formatCountTwoDigits(tab.count)})
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Scrollable List / Empty State */}
      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px]">
        {!hasAnyWarehouseReceipts ? (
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
        ) : filtered.items.length === 0 && filtered.cancelledAttempts.length === 0 ? (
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
