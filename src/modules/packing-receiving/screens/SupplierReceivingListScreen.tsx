/**
 * Phase 06 — P10: M1-F4 Danh sách Nhập hàng (Supplier Receiving Documents)
 * Figma V2 Nodes: 1710:304, 1710:2043, 1710:3006, 1710:3184, 1710:3313.
 * - Strictly displays PACKING_LIST_RECEIPT records only (never mixes P2 transfer receipts).
 * - Supports optional PL scope when entered from Packing List Detail ("Xem DS Nhập").
 * - Blue circular FAB triggers new receipt flow.
 */

import {
  ChevronRight,
  ClipboardList,
  Filter,
  Plus,
  Search,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { UnsavedWorkflowRecoveryBanner } from '../../../components/shared/DraftRecoveryControls';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import {
  SupplierReceivingStatusBadge,
  SupplierReceivingTypeBadge,
} from '../components/PackingReceivingBadges';
import {
  ReceivingListFilterSheet,
  ReceivingToastBanner,
  ReceivingTypeDialog,
} from '../components/PackingReceivingDialogs';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  computePackingListSummary,
  computeWorkingReceiptValue,
  DEFAULT_RECEIVING_LIST_FILTERS,
  filterSupplierReceivingDocuments,
  formatIsoDateShort,
  formatVndCurrency,
  getWorkingReceiptTotalUnits,
  ReceivingListFilters,
} from '../services/packingListReadModel';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const SupplierReceivingListScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate, onBack }) => {
  const {
    packingLists,
    receivingDocuments,
    scopedReceivingPlId,
    setScopedReceivingPlId,
    openExistingReceipt,
    openNewReceiptFromPackingList,
    toast,
    dismissToast,
    unsavedNewRecoveries,
    resumeUnsavedNewRecovery,
    discardUnsavedNewRecovery,
  } = usePackingReceiving();

  const [filters, setFilters] = useState<ReceivingListFilters>(
    DEFAULT_RECEIVING_LIST_FILTERS
  );
  const [filterOpen, setFilterOpen] = useState(false);
  const [scopedTypeDialogOpen, setScopedTypeDialogOpen] = useState(false);

  const scopedPl = useMemo(() => {
    if (!scopedReceivingPlId) return null;
    return (
      packingLists.find(
        (pl) =>
          pl.id === scopedReceivingPlId && pl.warehouseId === activeWarehouse.id
      ) ?? null
    );
  }, [packingLists, scopedReceivingPlId, activeWarehouse.id]);

  const scopedPlSummary = useMemo(
    () =>
      scopedPl ? computePackingListSummary(scopedPl, receivingDocuments) : null,
    [scopedPl, receivingDocuments]
  );

  const warehouseReceipts = useMemo(
    () =>
      receivingDocuments.filter(
        (r) =>
          r.warehouseId === activeWarehouse.id &&
          (!scopedPl || r.packingListId === scopedPl.id)
      ),
    [receivingDocuments, activeWarehouse.id, scopedPl]
  );

  const counts = useMemo(() => {
    const draft = warehouseReceipts.filter(
      (r) => r.status === SupplierReceivingStatus.DRAFT
    ).length;
    const completed = warehouseReceipts.filter(
      (r) => r.status === SupplierReceivingStatus.COMPLETED
    ).length;
    const cancelled = warehouseReceipts.filter(
      (r) => r.status === SupplierReceivingStatus.CANCELLED
    ).length;
    return { all: warehouseReceipts.length, draft, completed, cancelled };
  }, [warehouseReceipts]);

  const suppliers = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of warehouseReceipts) {
      map.set(r.supplierId, r.supplierName);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [warehouseReceipts]);

  const visibleReceipts = useMemo(
    () =>
      filterSupplierReceivingDocuments(
        receivingDocuments,
        activeWarehouse.id,
        filters,
        scopedPl?.id ?? null
      ),
    [receivingDocuments, activeWarehouse.id, filters, scopedPl?.id]
  );

  const hasActiveFilterSheet = Boolean(
    filters.receivingType !== 'ALL' ||
      filters.supplierId ||
      filters.dateFrom ||
      filters.dateTo
  );

  const handleBack = () => {
    if (scopedPl) {
      setScopedReceivingPlId(null);
      onNavigate(P10_ROUTE_PATHS.PACKING_LIST_DETAIL);
      return;
    }
    onBack();
  };

  const handleOpenReceipt = (receiptId: string) => {
    const opened = openExistingReceipt(receiptId, 'RECEIVING_LIST');
    if (opened) {
      onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
    }
  };

  const handleFabCreate = () => {
    if (scopedPl && scopedPlSummary?.isEligibleForReceipt) {
      setScopedTypeDialogOpen(true);
      return;
    }
    onNavigate(P10_ROUTE_PATHS.SELECT_PACKING_LIST);
  };

  const handleCreateFromScopedPl = (type: SupplierReceivingType) => {
    if (!scopedPl) return;
    setScopedTypeDialogOpen(false);
    openNewReceiptFromPackingList(scopedPl, type, 'RECEIVING_LIST');
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  return (
    <MobileAppShell screenId="P10-RECEIVING-LIST" sourceNodeId="1710:304">
      <AppHeader
        title="Danh sách Nhập hàng"
        onBack={handleBack}
        backAriaLabel={
          scopedPl
            ? `Quay lại Chi tiết ${scopedPl.documentCode}`
            : 'Quay lại menu Nhập hàng'
        }
        sourceReference="1710:304"
      />

      <ReceivingToastBanner toast={toast} onDismiss={dismissToast} />

      <main className="flex-1 bg-[#F9FAFB] flex flex-col relative pb-[84px]">
        {/* Optional PL Scope Bar */}
        {scopedPl && (
          <div className="bg-[#EFF6FF] border-b border-[#BEDBFF] px-[16px] py-[8px] flex items-center justify-between gap-[8px]">
            <span className="text-[12px] font-medium text-[#1447E6] truncate">
              Đang lọc theo Packing List: <strong>{scopedPl.documentCode}</strong>
            </span>
            <button
              type="button"
              onClick={() => setScopedReceivingPlId(null)}
              className="text-[12px] font-semibold text-[#1447E6] underline shrink-0 cursor-pointer"
            >
              Xem tất cả
            </button>
          </div>
        )}

        {/* Search, Filter & Status Tabs */}
        <div className="bg-white px-[16px] pt-[12px] pb-[10px] border-b border-[#E5E7EB] space-y-[10px]">
          <div className="flex items-center gap-[8px]">
            <div className="relative flex-1 min-w-0">
              <Search
                size={16}
                className="absolute left-[10px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
              <input
                type="text"
                value={filters.searchQuery}
                onChange={(e) =>
                  setFilters((p) => ({ ...p, searchQuery: e.target.value }))
                }
                placeholder="Tìm mã PN, mã PL, nhà cung cấp..."
                className="w-full min-h-[40px] pl-[34px] pr-[30px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
              />
              {filters.searchQuery && (
                <button
                  type="button"
                  onClick={() =>
                    setFilters((p) => ({ ...p, searchQuery: '' }))
                  }
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-[8px] top-1/2 -translate-y-1/2 text-[#6A7282] p-[2px] cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setFilterOpen(true)}
              aria-label="Mở bộ lọc Phiếu nhập hàng"
              className={`min-h-[40px] px-[12px] rounded-[8px] border flex items-center gap-[6px] text-[13px] font-medium shrink-0 cursor-pointer ${
                hasActiveFilterSheet
                  ? 'border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]'
                  : 'border-[#D1D5DC] bg-white text-[#364153]'
              }`}
            >
              <Filter size={15} />
              <span>Lọc</span>
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Lọc theo trạng thái phiếu nhập"
            className="flex items-center gap-[6px] overflow-x-auto pb-[2px]"
          >
            {(
              [
                { id: 'ALL', label: `Tất cả (${counts.all})` },
                {
                  id: SupplierReceivingStatus.DRAFT,
                  label: `Tạm (${counts.draft})`,
                },
                {
                  id: SupplierReceivingStatus.COMPLETED,
                  label: `Hoàn thành (${counts.completed})`,
                },
                {
                  id: SupplierReceivingStatus.CANCELLED,
                  label: `Đã hủy (${counts.cancelled})`,
                },
              ] as const
            ).map((tab) => {
              const active = filters.statusTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() =>
                    setFilters((p) => ({ ...p, statusTab: tab.id }))
                  }
                  className={`min-h-[34px] px-[10px] rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? tab.id === SupplierReceivingStatus.CANCELLED
                        ? 'bg-[#DC2626] text-white'
                        : 'bg-[#155DFC] text-white'
                      : 'bg-[#F3F4F6] text-[#4A5565] hover:bg-[#E5E7EB]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Receiving Documents List */}
        <div className="flex-1 p-[16px] space-y-[12px]">
          {/* Phase 07 R2.6 (AC-29): Unsaved New Receipt Recovery Discovery Banner */}
          {unsavedNewRecoveries.map((cp) => (
            <UnsavedWorkflowRecoveryBanner
              key={cp.recoveryId}
              checkpoint={cp}
              title="Có phiếu nhập hàng chưa lưu tạm"
              onResume={() => {
                if (resumeUnsavedNewRecovery(cp.recoveryId)) {
                  onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
                }
              }}
              onDiscard={() => discardUnsavedNewRecovery(cp.recoveryId)}
            />
          ))}

          {visibleReceipts.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[24px] text-center space-y-[8px]">
              <div className="w-[44px] h-[44px] rounded-full bg-[#F3F4F6] text-[#6A7282] mx-auto flex items-center justify-center">
                <ClipboardList size={22} />
              </div>
              <p className="text-[14px] font-semibold text-[#101828]">
                Chưa có Phiếu Nhập hàng nào
              </p>
              <p className="text-[12px] text-[#6A7282]">
                Nhấn nút <strong>+</strong> phía dưới để chọn Packing List và tạo phiếu nhập mới.
              </p>
            </div>
          ) : (
            visibleReceipts.map((doc) => {
              const totalUnits = getWorkingReceiptTotalUnits(doc);
              const totalExcess =
                doc.completionEvidence?.excessLinesSummary.reduce(
                  (sum, l) => sum + l.excessDelta,
                  0
                ) ?? 0;
              const receiptVal =
                doc.completionEvidence?.totalReceiptValue ??
                doc.receiptValue ??
                computeWorkingReceiptValue(doc);

              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => handleOpenReceipt(doc.id)}
                  className="w-full text-left rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] hover:border-[#155DFC] transition-colors cursor-pointer space-y-[10px]"
                >
                  <div className="flex items-start justify-between gap-[8px]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-[6px] flex-wrap">
                        <span className="text-[15px] font-semibold text-[#101828]">
                          {doc.documentCode}
                        </span>
                        <SupplierReceivingTypeBadge type={doc.receivingType} />
                        <SupplierReceivingStatusBadge status={doc.status} />
                      </div>
                      <p className="mt-[3px] text-[12px] text-[#4A5565] truncate">
                        {doc.packingListCode} • {doc.supplierName}
                      </p>
                    </div>
                    <ChevronRight
                      size={18}
                      className="text-[#99A1AF] shrink-0 mt-[2px]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-[8px] pt-[8px] border-t border-[#F3F4F6] text-[12px]">
                    <div>
                      <span className="text-[#6A7282] block">
                        {doc.status === SupplierReceivingStatus.CANCELLED
                          ? 'Ngày hủy'
                          : 'Ngày tạo'}
                      </span>
                      <span
                        className={`font-medium ${
                          doc.status === SupplierReceivingStatus.CANCELLED
                            ? 'text-[#C10007]'
                            : 'text-[#101828]'
                        }`}
                      >
                        {formatIsoDateShort(
                          doc.status === SupplierReceivingStatus.CANCELLED
                            ? (doc.cancelledAt ?? doc.updatedAt)
                            : doc.createdAt
                        )}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[#6A7282] block">
                        Trị giá phiếu nhập
                      </span>
                      <span className="font-semibold text-[#101828]">
                        {formatVndCurrency(
                          doc.status === SupplierReceivingStatus.CANCELLED
                            ? (doc.cancellationSnapshot?.frozenData
                                .pendingReceiptValue ?? receiptVal)
                            : receiptVal
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-[8px] bg-[#F9FAFB] px-[10px] py-[7px] text-[12px]">
                    <span className="text-[#4A5565]">
                      {doc.receivingType === SupplierReceivingType.RFID
                        ? 'SL EPC phiên này'
                        : 'SL SP phiên này'}
                    </span>
                    <span className="font-semibold text-[#101828]">
                      {totalUnits}{' '}
                      {doc.receivingType === SupplierReceivingType.RFID
                        ? 'EPC'
                        : 'SP'}
                      {totalExcess > 0 && (
                        <span className="ml-[4px] text-[#CA3500]">
                          (Dư: +{totalExcess})
                        </span>
                      )}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Blue Circular FAB — Tạo phiếu nhập hàng */}
        <button
          type="button"
          onClick={handleFabCreate}
          aria-label="Tạo phiếu nhập hàng"
          title="Tạo phiếu nhập hàng"
          className="fixed bottom-[20px] right-[max(20px,calc(50%-200px))] z-30 w-[54px] h-[54px] rounded-full bg-[#155DFC] hover:bg-[#1447E6] text-white shadow-lg flex items-center justify-center cursor-pointer transition-transform active:scale-95"
        >
          <Plus size={24} strokeWidth={2.4} />
        </button>
      </main>

      <ReceivingListFilterSheet
        open={filterOpen}
        filters={filters}
        suppliers={suppliers}
        onApply={setFilters}
        onReset={() => setFilters(DEFAULT_RECEIVING_LIST_FILTERS)}
        onClose={() => setFilterOpen(false)}
      />

      {scopedPl && scopedPlSummary && (
        <ReceivingTypeDialog
          open={scopedTypeDialogOpen}
          packingListCode={scopedPl.documentCode}
          hasRfidLines={scopedPlSummary.hasRfidLines}
          hasNonRfidLines={scopedPlSummary.hasNonRfidLines}
          rfidLineCount={scopedPlSummary.rfidLineCount}
          nonRfidLineCount={scopedPlSummary.nonRfidLineCount}
          onSelectType={handleCreateFromScopedPl}
          onClose={() => setScopedTypeDialogOpen(false)}
        />
      )}
    </MobileAppShell>
  );
};
