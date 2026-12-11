/**
 * Phase 06 — P10: M1-F1 Danh sách Phiếu đóng gói (Packing List)
 * Figma V2 Nodes: 1710:400, 1710:1824.
 * - Mobile consumes Web-created Packing Lists only (NO Mobile Create PL button).
 * - SL Phiếu Nhập counts committed COMPLETED P10 receipts only (excludes DRAFT).
 */

import {
  ChevronRight,
  Filter,
  PackageOpen,
  Search,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { PackingListStatus } from '../../../domain/models/packingReceiving';
import { PackingListStatusBadge } from '../components/PackingReceivingBadges';
import { PackingListFilterSheet } from '../components/PackingReceivingDialogs';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  computePackingListSummary,
  DEFAULT_PACKING_LIST_FILTERS,
  filterPackingLists,
  formatIsoDateShort,
  PackingListFilters,
} from '../services/packingListReadModel';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const PackingListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const { packingLists, receivingDocuments, selectPackingList } =
    usePackingReceiving();

  const [filters, setFilters] = useState<PackingListFilters>(
    DEFAULT_PACKING_LIST_FILTERS
  );
  const [filterOpen, setFilterOpen] = useState(false);

  const warehousePls = useMemo(
    () => packingLists.filter((pl) => pl.warehouseId === activeWarehouse.id),
    [packingLists, activeWarehouse.id]
  );

  const suppliers = useMemo(() => {
    const map = new Map<string, string>();
    for (const pl of warehousePls) {
      map.set(pl.supplierId, pl.supplierName);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [warehousePls]);

  const counts = useMemo(() => {
    const waiting = warehousePls.filter(
      (p) => p.status === PackingListStatus.WAITING_RECEIPT
    ).length;
    const receiving = warehousePls.filter(
      (p) => p.status === PackingListStatus.RECEIVING
    ).length;
    return { all: warehousePls.length, waiting, receiving };
  }, [warehousePls]);

  const visiblePackingLists = useMemo(
    () => filterPackingLists(packingLists, activeWarehouse.id, filters),
    [packingLists, activeWarehouse.id, filters]
  );

  const hasActiveFilterSheet = Boolean(
    filters.supplierId || filters.receivedDateFrom || filters.receivedDateTo
  );

  const handleOpenDetail = (plId: string) => {
    selectPackingList(plId);
    onNavigate(P10_ROUTE_PATHS.PACKING_LIST_DETAIL);
  };

  return (
    <MobileAppShell screenId="P10-PACKING-LISTS" sourceNodeId="1710:400">
      <AppHeader
        title="Phiếu đóng gói"
        onBack={onBack}
        backAriaLabel="Quay lại menu Nhập hàng"
        sourceReference="1710:400"
      />

      <main className="flex-1 bg-[#F9FAFB] flex flex-col">
        {/* Search & Filter Row */}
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
                placeholder="Tìm mã PL, nhà cung cấp..."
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
              aria-label="Mở bộ lọc Phiếu đóng gói"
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

          {/* Status Tabs */}
          <div className="grid grid-cols-3 gap-[6px]">
            {(
              [
                { id: 'ALL', label: `Tất cả (${counts.all})` },
                {
                  id: PackingListStatus.WAITING_RECEIPT,
                  label: `Chờ Nhập (${counts.waiting})`,
                },
                {
                  id: PackingListStatus.RECEIVING,
                  label: `Đang nhập (${counts.receiving})`,
                },
              ] as const
            ).map((tab) => {
              const active = filters.statusTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() =>
                    setFilters((p) => ({ ...p, statusTab: tab.id }))
                  }
                  className={`min-h-[34px] px-[6px] rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer truncate ${
                    active
                      ? 'bg-[#155DFC] text-white'
                      : 'bg-[#F3F4F6] text-[#4A5565] hover:bg-[#E5E7EB]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Packing List Cards */}
        <div className="flex-1 p-[16px] space-y-[12px]">
          {visiblePackingLists.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[24px] text-center space-y-[8px]">
              <div className="w-[44px] h-[44px] rounded-full bg-[#F3F4F6] text-[#6A7282] mx-auto flex items-center justify-center">
                <PackageOpen size={22} />
              </div>
              <p className="text-[14px] font-semibold text-[#101828]">
                {warehousePls.length === 0
                  ? 'Chưa có Phiếu đóng gói nào'
                  : 'Không tìm thấy Phiếu đóng gói phù hợp'}
              </p>
              <p className="text-[12px] text-[#6A7282]">
                {warehousePls.length === 0
                  ? `Kho ${activeWarehouse.name} hiện chưa có Packing List từ hệ thống Web.`
                  : 'Thử thay đổi từ khóa tìm kiếm hoặc đặt lại bộ lọc.'}
              </p>
              {(filters.searchQuery ||
                filters.statusTab !== 'ALL' ||
                hasActiveFilterSheet) && (
                <button
                  type="button"
                  onClick={() => setFilters(DEFAULT_PACKING_LIST_FILTERS)}
                  className="mt-[4px] inline-flex items-center px-[12px] py-[6px] rounded-[8px] border border-[#D1D5DC] bg-white text-[12px] font-medium text-[#364153] cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>
          ) : (
            visiblePackingLists.map((pl) => {
              const summary = computePackingListSummary(pl, receivingDocuments);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => handleOpenDetail(pl.id)}
                  className="w-full text-left rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] hover:border-[#155DFC] transition-colors cursor-pointer space-y-[10px]"
                >
                  <div className="flex items-start justify-between gap-[8px]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-[8px] flex-wrap">
                        <span className="text-[15px] font-semibold text-[#101828]">
                          {pl.documentCode}
                        </span>
                        <PackingListStatusBadge status={pl.status} />
                      </div>
                      <p className="mt-[2px] text-[13px] text-[#4A5565] truncate">
                        {pl.supplierName}
                      </p>
                    </div>
                    <ChevronRight
                      size={18}
                      className="text-[#99A1AF] shrink-0 mt-[2px]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-[8px] pt-[8px] border-t border-[#F3F4F6] text-[12px]">
                    <div>
                      <span className="text-[#6A7282] block">Ngày tạo</span>
                      <span className="font-medium text-[#101828]">
                        {formatIsoDateShort(pl.createdAt)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[#6A7282] block">SL Phiếu Nhập</span>
                      <span className="font-semibold text-[#101828]">
                        {summary.completedReceiptCount} phiếu
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-[8px] bg-[#F9FAFB] px-[10px] py-[7px] text-[12px]">
                    <span className="text-[#4A5565]">Tổng SL SP</span>
                    <span className="font-semibold text-[#101828]">
                      {summary.receivedTotal} / {summary.expectedTotal}
                      {summary.excessTotal > 0 && (
                        <span className="ml-[4px] text-[#CA3500]">
                          (Dư: +{summary.excessTotal})
                        </span>
                      )}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </main>

      <PackingListFilterSheet
        open={filterOpen}
        filters={filters}
        suppliers={suppliers}
        onApply={setFilters}
        onReset={() => setFilters(DEFAULT_PACKING_LIST_FILTERS)}
        onClose={() => setFilterOpen(false)}
      />
    </MobileAppShell>
  );
};
