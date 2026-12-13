/**
 * Phase 06 — P10: Chọn PL Tạo phiếu (Packing List Selection for New Receipt)
 * Figma V2 Node: 1710:480.
 * Displays eligible Packing Lists (WAITING_RECEIPT & RECEIVING) at the active warehouse.
 * Tapping a PL opens Phương thức tạo phiếu nhập (RFID / Thường).
 */

import { ChevronRight, Filter, PackageSearch, Search, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  PackingListDocument,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import { PackingListStatusBadge } from '../components/PackingReceivingBadges';
import {
  PackingListFilterSheet,
  ReceivingTypeDialog,
} from '../components/PackingReceivingDialogs';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  computePackingListSummary,
  DEFAULT_PACKING_LIST_FILTERS,
  filterPackingLists,
  formatIsoDateShort,
  getOperationalPackingListsForWarehouse,
  PackingListFilters,
} from '../services/packingListReadModel';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const PackingListSelectionScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const { packingLists, receivingDocuments, openNewReceiptFromPackingList } =
    usePackingReceiving();

  const [filters, setFilters] = useState<PackingListFilters>(
    DEFAULT_PACKING_LIST_FILTERS
  );
  const [filterOpen, setFilterOpen] = useState(false);
  const [pickedPl, setPickedPl] = useState<PackingListDocument | null>(null);

  const eligiblePls = useMemo(
    () =>
      filterPackingLists(packingLists, activeWarehouse.id, filters, {
        eligibleOnly: true,
      }),
    [packingLists, activeWarehouse.id, filters]
  );

  const suppliers = useMemo(() => {
    const map = new Map<string, string>();
    const operational = getOperationalPackingListsForWarehouse(
      packingLists,
      activeWarehouse.id
    );
    for (const pl of operational) {
      map.set(pl.supplierId, pl.supplierName);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [packingLists, activeWarehouse.id]);

  const pickedSummary = useMemo(
    () =>
      pickedPl ? computePackingListSummary(pickedPl, receivingDocuments) : null,
    [pickedPl, receivingDocuments]
  );

  const handleSelectType = (type: SupplierReceivingType) => {
    if (!pickedPl) return;
    const pl = pickedPl;
    setPickedPl(null);
    openNewReceiptFromPackingList(pl, type, 'RECEIVING_LIST');
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  return (
    <MobileAppShell screenId="P10-SELECT-PL" sourceNodeId="1710:480">
      <AppHeader
        title="Chọn PL Tạo phiếu"
        onBack={() => onNavigate(P10_ROUTE_PATHS.RECEIVING_DOCUMENTS)}
        backAriaLabel="Quay lại Danh sách Nhập hàng"
        sourceReference="1710:480"
      />

      <main className="flex-1 bg-[#F9FAFB] flex flex-col">
        <div className="bg-white px-[16px] py-[12px] border-b border-[#E5E7EB] flex items-center gap-[8px]">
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
              className="w-full min-h-[40px] pl-[34px] pr-[28px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
            />
            {filters.searchQuery && (
              <button
                type="button"
                onClick={() => setFilters((p) => ({ ...p, searchQuery: '' }))}
                aria-label="Xóa tìm kiếm"
                className="absolute right-[8px] top-1/2 -translate-y-1/2 text-[#6A7282] p-[2px] cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            className="min-h-[40px] px-[12px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] font-medium text-[#364153] flex items-center gap-[6px] shrink-0 cursor-pointer"
          >
            <Filter size={15} />
            <span>Lọc</span>
          </button>
        </div>

        <div className="flex-1 p-[16px] space-y-[12px]">
          {eligiblePls.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[24px] text-center space-y-[8px]">
              <div className="w-[44px] h-[44px] rounded-full bg-[#F3F4F6] text-[#6A7282] mx-auto flex items-center justify-center">
                <PackageSearch size={22} />
              </div>
              <p className="text-[14px] font-semibold text-[#101828]">
                Không có Packing List khả dụng
              </p>
              <p className="text-[12px] text-[#6A7282]">
                Chỉ các Packing List ở trạng thái Chờ Nhập hàng hoặc Đang Nhập hàng tại {activeWarehouse.name} mới có thể tạo phiếu nhập.
              </p>
            </div>
          ) : (
            eligiblePls.map((pl) => {
              const summary = computePackingListSummary(pl, receivingDocuments);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => setPickedPl(pl)}
                  className="w-full text-left rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] hover:border-[#155DFC] transition-colors cursor-pointer space-y-[8px]"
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

                  <div className="flex items-center justify-between text-[12px] pt-[8px] border-t border-[#F3F4F6]">
                    <span className="text-[#6A7282]">
                      Ngày tạo: {formatIsoDateShort(pl.createdAt)}
                    </span>
                    <span className="font-semibold text-[#101828]">
                      SL: {summary.receivedTotal} / {summary.expectedTotal}
                    </span>
                  </div>

                  <div className="flex items-center gap-[6px] flex-wrap text-[11px]">
                    {summary.hasRfidLines && (
                      <span className="px-[7px] py-[2px] rounded-[6px] bg-[#DBEAFE] text-[#1447E6] font-medium">
                        RFID: {summary.rfidLineCount} SKU
                      </span>
                    )}
                    {summary.hasNonRfidLines && (
                      <span className="px-[7px] py-[2px] rounded-[6px] bg-[#F3F4F6] text-[#4A5565] font-medium">
                        Thường: {summary.nonRfidLineCount} SKU
                      </span>
                    )}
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

      {pickedPl && pickedSummary && (
        <ReceivingTypeDialog
          open
          packingListCode={pickedPl.documentCode}
          hasRfidLines={pickedSummary.hasRfidLines}
          hasNonRfidLines={pickedSummary.hasNonRfidLines}
          rfidLineCount={pickedSummary.rfidLineCount}
          nonRfidLineCount={pickedSummary.nonRfidLineCount}
          onSelectType={handleSelectType}
          onClose={() => setPickedPl(null)}
        />
      )}
    </MobileAppShell>
  );
};
