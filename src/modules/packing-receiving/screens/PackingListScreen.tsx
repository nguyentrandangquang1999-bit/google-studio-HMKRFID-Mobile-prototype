/**
 * Phase 06 — P10: M1-F1 Danh sách Phiếu đóng gói (Packing List)
 * Figma V2 Nodes: 1710:400, 1710:1824.
 * - Mobile consumes Web-created Packing Lists only (NO Mobile Create PL button).
 * - SL Phiếu Nhập counts committed COMPLETED P10 receipts only (excludes DRAFT).
 */

import { PackageOpen } from 'lucide-react';
import React, { useMemo, useState } from 'react';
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
import { PackingListStatus } from '../../../domain/models/packingReceiving';
import { P10CreateReceiptSpeedDialFab } from '../components/P10CreateReceiptSpeedDialFab';
import { PackingListCard } from '../components/PackingListCard';
import { PackingListFilterSheet } from '../components/PackingReceivingDialogs';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  computeOperationalPackingListCounts,
  computePackingListSummary,
  DEFAULT_PACKING_LIST_FILTERS,
  filterPackingLists,
  getOperationalPackingListsForWarehouse,
  PackingListFilters,
} from '../services/packingListReadModel';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const PackingListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    packingLists,
    receivingDocuments,
    selectPackingList,
    setSelectPlBackOrigin,
  } = usePackingReceiving();

  const [filters, setFilters] = useState<PackingListFilters>(
    DEFAULT_PACKING_LIST_FILTERS
  );
  const [filterOpen, setFilterOpen] = useState(false);

  const epcLookup = useDocumentEpcLookup({
    dataset,
    moduleKey: 'P10_PACKING_LIST',
    activeWarehouseId: activeWarehouse.id,
  });

  const operationalWarehousePls = useMemo(
    () =>
      getOperationalPackingListsForWarehouse(packingLists, activeWarehouse.id),
    [packingLists, activeWarehouse.id]
  );

  const epcScopedPackingLists = useMemo(() => {
    if (!epcLookup.activeLookup) return packingLists;
    const matchedSet = new Set(epcLookup.activeLookup.matchedDocumentIds);
    return packingLists.filter((pl) => matchedSet.has(pl.id));
  }, [packingLists, epcLookup.activeLookup]);

  const suppliers = useMemo(() => {
    const map = new Map<string, string>();
    for (const pl of operationalWarehousePls) {
      map.set(pl.supplierId, pl.supplierName);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [operationalWarehousePls]);

  const counts = useMemo(
    () =>
      computeOperationalPackingListCounts(
        epcScopedPackingLists,
        activeWarehouse.id
      ),
    [epcScopedPackingLists, activeWarehouse.id]
  );

  const visiblePackingLists = useMemo(
    () =>
      filterPackingLists(epcScopedPackingLists, activeWarehouse.id, filters),
    [epcScopedPackingLists, activeWarehouse.id, filters]
  );

  const activeFilterCount =
    (filters.supplierId ? 1 : 0) +
    (filters.receivedDateFrom || filters.receivedDateTo ? 1 : 0);
  const hasActiveFilterSheet = activeFilterCount > 0;

  const statusTags: GlobalListStatusTag[] = [
    { id: 'ALL', label: `Tất cả (${counts.all})` },
    {
      id: PackingListStatus.WAITING_RECEIPT,
      label: `Chờ Nhập (${counts.waiting})`,
    },
    {
      id: PackingListStatus.RECEIVING,
      label: `Đang nhập (${counts.receiving})`,
    },
  ];

  const handleOpenDetail = (plId: string) => {
    selectPackingList(plId);
    onNavigate(P10_ROUTE_PATHS.PACKING_LIST_DETAIL);
  };

  const handleCreateReceivingNote = () => {
    setSelectPlBackOrigin('PACKING_LISTS');
    onNavigate(P10_ROUTE_PATHS.SELECT_PACKING_LIST);
  };

  return (
    <MobileAppShell screenId="P10-PACKING-LISTS" sourceNodeId="1710:400">
      <AppHeader
        title="Phiếu đóng gói"
        onBack={onBack}
        backAriaLabel="Quay lại menu Nhập hàng"
        sourceReference="1710:400"
      />

      <main className="flex-1 bg-[#F9FAFB] flex flex-col relative pb-[92px]">
        {/* Global Search, EPC Lookup, Filter Button & Status Filter Tags */}
        <GlobalListFilterBar
          searchQuery={filters.searchQuery}
          onSearchChange={(val) =>
            setFilters((p) => ({ ...p, searchQuery: val }))
          }
          searchPlaceholder="Tìm mã PL, nhà cung cấp..."
          searchAriaLabel="Tìm mã PL, nhà cung cấp"
          onOpenEpcLookup={epcLookup.openScanner}
          hasActiveEpcLookup={epcLookup.isLookupActive}
          epcLookupBanner={
            <ActiveEpcLookupBanner
              lookupResult={epcLookup.activeLookup}
              visibleMatchCount={visiblePackingLists.length}
              totalModuleMatchCount={
                epcLookup.activeLookup?.matchedDocumentIds.length ?? 0
              }
              onClearLookup={epcLookup.clearLookup}
              onRevealAllMatched={() =>
                setFilters(DEFAULT_PACKING_LIST_FILTERS)
              }
              onRetryLookup={epcLookup.retryLookup}
            />
          }
          onOpenFilter={() => setFilterOpen(true)}
          filterAriaLabel="Mở bộ lọc Phiếu đóng gói"
          activeFilterCount={activeFilterCount}
          statusTags={statusTags}
          activeStatusId={filters.statusTab}
          onStatusChange={(id) =>
            setFilters((p) => ({
              ...p,
              statusTab: id as PackingListFilters['statusTab'],
            }))
          }
          statusAriaLabel="Lọc theo trạng thái phiếu đóng gói"
        />

        {/* Packing List Cards */}
        <div className="flex-1 p-[16px] space-y-[12px]">
          {epcLookup.activeLookup && visiblePackingLists.length === 0 ? (
            <EpcLookupEmptyStateCard
              lookupResult={epcLookup.activeLookup}
              totalModuleMatchCount={
                epcLookup.activeLookup.matchedDocumentIds.length
              }
              onClearLookup={epcLookup.clearLookup}
              onRevealAllMatched={() =>
                setFilters(DEFAULT_PACKING_LIST_FILTERS)
              }
              onRetryLookup={epcLookup.retryLookup}
              onRescanEpc={epcLookup.openScanner}
            />
          ) : visiblePackingLists.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[24px] text-center space-y-[8px]">
              <div className="w-[44px] h-[44px] rounded-full bg-[#F3F4F6] text-[#6A7282] mx-auto flex items-center justify-center">
                <PackageOpen size={22} />
              </div>
              <p className="text-[14px] font-semibold text-[#101828]">
                {operationalWarehousePls.length === 0
                  ? 'Chưa có Phiếu đóng gói nào'
                  : 'Không tìm thấy Phiếu đóng gói phù hợp'}
              </p>
              <p className="text-[12px] text-[#6A7282]">
                {operationalWarehousePls.length === 0
                  ? `Kho ${activeWarehouse.name} hiện chưa có Packing List khả dụng (Chờ Nhập / Đang Nhập) từ hệ thống Web.`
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
                <PackingListCard
                  key={pl.id}
                  packingList={pl}
                  summary={summary}
                  onClick={() => handleOpenDetail(pl.id)}
                />
              );
            })
          )}
        </div>

        {/* Speed-Dial Floating Action Button — Tạo phiếu nhập hàng */}
        <P10CreateReceiptSpeedDialFab
          onCreateReceivingNote={handleCreateReceivingNote}
          hidden={filterOpen || epcLookup.scannerOpen}
          sourceNodeId="1710:400"
        />
      </main>

      <PackingListFilterSheet
        open={filterOpen}
        filters={filters}
        suppliers={suppliers}
        onApply={setFilters}
        onReset={() => setFilters(DEFAULT_PACKING_LIST_FILTERS)}
        onClose={() => setFilterOpen(false)}
      />

      <SingleEpcLookupScannerModal
        open={epcLookup.scannerOpen}
        moduleKey="P10_PACKING_LIST"
        warehouseName={activeWarehouse.name}
        sampleCandidates={epcLookup.sampleCandidates}
        onCaptureSingleEpc={epcLookup.executeSingleEpcCapture}
        onCancel={epcLookup.closeScanner}
      />
    </MobileAppShell>
  );
};
