/**
 * Phase 06 — P10: Chọn PL Tạo phiếu (Packing List Selection for New Receipt)
 * Figma V2 Node: 1710:480.
 * Displays eligible Packing Lists (WAITING_RECEIPT & RECEIVING) at the active warehouse.
 * Tapping a PL opens Phương thức tạo phiếu nhập (RFID / Thường).
 */

import { PackageSearch } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { GlobalListFilterBar } from '../../../components/shared/GlobalListFilterBar';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import { resolveModuleReturnDestination } from '../../../services/navigation/returnToListPolicy';
import {
  PackingListDocument,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import { PackingListCard } from '../components/PackingListCard';
import {
  PackingListFilterSheet,
  ReceivingTypeDialog,
} from '../components/PackingReceivingDialogs';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  computePackingListSummary,
  DEFAULT_PACKING_LIST_FILTERS,
  filterPackingLists,
  getOperationalPackingListsForWarehouse,
  PackingListFilters,
} from '../services/packingListReadModel';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const PackingListSelectionScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const {
    packingLists,
    receivingDocuments,
    selectPlBackOrigin,
    setSelectPlBackOrigin,
    openNewReceiptFromPackingList,
  } = usePackingReceiving();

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

  const activeFilterCount =
    (filters.supplierId ? 1 : 0) +
    (filters.receivedDateFrom || filters.receivedDateTo ? 1 : 0);
  const hasActiveFilterSheet = activeFilterCount > 0;

  const pickedSummary = useMemo(
    () =>
      pickedPl ? computePackingListSummary(pickedPl, receivingDocuments) : null,
    [pickedPl, receivingDocuments]
  );

  const handleBack = () => {
    if (selectPlBackOrigin === 'PACKING_LISTS') {
      setSelectPlBackOrigin('RECEIVING_LIST');
      onNavigate(
        resolveModuleReturnDestination('P10', { p10Origin: 'PACKING_LISTS' }) ||
          P10_ROUTE_PATHS.PACKING_LISTS
      );
      return;
    }
    onNavigate(
      resolveModuleReturnDestination('P10', {
        p10Origin: 'RECEIVING_DOCUMENTS',
      }) || P10_ROUTE_PATHS.RECEIVING_DOCUMENTS
    );
  };

  const handleSelectType = (type: SupplierReceivingType) => {
    if (!pickedPl) return;
    const pl = pickedPl;
    setPickedPl(null);
    setSelectPlBackOrigin('RECEIVING_LIST');
    openNewReceiptFromPackingList(pl, type, 'RECEIVING_LIST');
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  return (
    <MobileAppShell screenId="P10-SELECT-PL" sourceNodeId="1710:480">
      <AppHeader
        title="Chọn PL Tạo phiếu"
        onBack={handleBack}
        backAriaLabel={
          selectPlBackOrigin === 'PACKING_LISTS'
            ? 'Quay lại Phiếu đóng gói'
            : 'Quay lại Danh sách Nhập hàng'
        }
        sourceReference="1710:480"
      />

      <main className="flex-1 bg-[#F9FAFB] flex flex-col">
        <GlobalListFilterBar
          searchQuery={filters.searchQuery}
          onSearchChange={(val) =>
            setFilters((p) => ({ ...p, searchQuery: val }))
          }
          searchPlaceholder="Tìm mã PL, nhà cung cấp..."
          searchAriaLabel="Tìm mã PL, nhà cung cấp"
          onOpenFilter={() => setFilterOpen(true)}
          filterAriaLabel="Mở bộ lọc Chọn PL"
          activeFilterCount={activeFilterCount}
        />

        <div className="flex-1 p-[16px] pb-[100px] space-y-[12px]">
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
              {(filters.searchQuery || hasActiveFilterSheet) && (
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
            eligiblePls.map((pl) => {
              const summary = computePackingListSummary(pl, receivingDocuments);
              return (
                <PackingListCard
                  key={pl.id}
                  packingList={pl}
                  summary={summary}
                  onClick={() => setPickedPl(pl)}
                />
              );
            })
          )}
        </div>
      </main>

      <PackingListFilterSheet
        open={filterOpen}
        title="Bộ lọc Chọn PL"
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
      <GlobalFloatingActionMenu
        actions={[
          createReturnToListFabAction(handleBack, {
            id: 'p10-select-pl-return-to-list',
          }),
        ]}
        hidden={filterOpen || Boolean(pickedPl)}
      />
    </MobileAppShell>
  );
};
