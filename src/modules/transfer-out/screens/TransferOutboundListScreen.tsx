import {
  CheckCircle2,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { UnsavedWorkflowRecoveryBanner } from '../../../components/shared/DraftRecoveryControls';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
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
  formatCountTwoDigits,
  TransferListStatusTab,
} from '../services/transferSelectors';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Outbound Transfer List Screen (192:369, 192:1116, 192:1303, 192:1400, 192:1497).
 * Strictly scoped to activeWarehouseId with live counters, 7-field filter sheet (204:2), and speed-dial FAB.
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
  const [fabOpen, setFabOpen] = useState(false);

  const warehouseDocsCount = useMemo(
    () =>
      transferDocuments.filter(
        (doc) => doc.sourceWarehouseId === activeWarehouse.id
      ).length,
    [transferDocuments, activeWarehouse.id]
  );

  const filtered = useMemo(
    () =>
      filterTransferDocuments(transferDocuments, {
        sourceWarehouseId: activeWarehouse.id,
        searchQuery: listSearchQuery,
        statusTab: listStatusTab,
        filters: appliedFilters,
        warehouses: dataset.warehouses,
      }),
    [
      transferDocuments,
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
    setFabOpen(false);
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

  const statusTabs: { key: TransferListStatusTab; label: string; count: number }[] =
    [
      { key: 'ALL', label: 'Tất cả', count: filtered.allCount },
      { key: 'DRAFT', label: 'Tạm', count: filtered.draftCount },
      { key: 'IN_TRANSIT', label: 'Đang đi', count: filtered.inTransitCount },
      { key: 'CANCELLED', label: 'Đã hủy', count: filtered.cancelledCount },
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

      {/* Sticky Search + Filter + Tabs Header */}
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
              placeholder="Tìm mã phiếu, người tạo, kho..."
              aria-label="Tìm kiếm phiếu chuyển hàng"
              className="w-full h-[40px] pl-[38px] pr-[32px] rounded-[10px] bg-[#F3F4F6] text-[14px] text-[#101828] placeholder:text-[#6A7282] focus:outline-none focus:ring-2 focus:ring-[#155DFC]/30"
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
            aria-label="Mở bộ lọc phiếu chuyển hàng"
            className={`relative h-[40px] px-[12px] rounded-[10px] border flex items-center justify-center gap-[6px] text-[13px] font-medium shrink-0 transition-colors cursor-pointer ${
              filtered.activeFilterCount > 0
                ? 'border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]'
                : 'border-[#D1D5DC] bg-white text-[#364153] hover:bg-[#F9FAFB]'
            }`}
          >
            <SlidersHorizontal size={16} />
            <span>Lọc</span>
            {filtered.activeFilterCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-[5px] rounded-full bg-[#155DFC] text-white text-[11px] font-semibold tabular-nums">
                {filtered.activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Active filter notice */}
        {filtered.activeFilterCount > 0 && (
          <div className="px-[16px] pb-[8px] flex items-center justify-between text-[12px] text-[#155DFC]">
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
        )}

        {/* Status Tabs: Tất cả / Tạm / Đang đi / Đã hủy */}
        <div role="tablist" className="grid grid-cols-4 px-[6px]">
          {statusTabs.map((tab) => {
            const isActive = listStatusTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setListStatusTab(tab.key)}
                className={`relative py-[10px] px-[2px] text-[12px] font-medium flex items-center justify-center gap-[3px] transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-[#155DFC] font-semibold'
                    : 'text-[#4A5565] hover:text-[#101828]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums">
                  ({formatCountTwoDigits(tab.count)})
                </span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-[8px] right-[8px] h-[2px] bg-[#155DFC] rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>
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
      <main className="flex-1 px-[16px] pt-[14px] pb-[96px] space-y-[12px]">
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

        {warehouseDocsCount === 0 ? (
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

      {/* Speed-Dial Backdrop */}
      {fabOpen && (
        <div
          onClick={() => setFabOpen(false)}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-black/35"
        />
      )}

      {/* Speed-Dial FAB anchored inside mobile viewport container */}
      <div
        data-source-node-id={listSourceNodeId}
        className="fixed bottom-[20px] left-1/2 -translate-x-1/2 w-full max-w-[440px] px-[16px] pointer-events-none z-40 flex flex-col items-end gap-[12px]"
      >
        {fabOpen && (
          <button
            type="button"
            onClick={handleCreateTransfer}
            className="pointer-events-auto h-[44px] px-[16px] rounded-full bg-white text-[#101828] border border-[#E5E7EB] shadow-lg text-[14px] font-semibold flex items-center gap-[8px] hover:bg-[#F9FAFB] active:bg-[#F3F4F6] cursor-pointer"
          >
            <Plus size={18} className="text-[#155DFC]" />
            <span>Tạo phiếu chuyển hàng</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setFabOpen((prev) => !prev)}
          aria-label={
            fabOpen ? 'Đóng menu tạo phiếu' : 'Mở menu tạo phiếu chuyển hàng'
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

      {/* 7-field Filter Modal Sheet */}
      <TransferFilterSheet
        open={filterSheetOpen}
        initialFilters={appliedFilters}
        warehouses={dataset.warehouses}
        onApply={setAppliedFilters}
        onClear={clearAppliedFilters}
        onClose={() => setFilterSheetOpen(false)}
      />
    </MobileAppShell>
  );
};
