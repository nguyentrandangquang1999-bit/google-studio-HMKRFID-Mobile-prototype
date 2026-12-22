import { AlertCircle, Package, Search, X } from 'lucide-react';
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
import { EpcBatchDocument, EpcBatchStatus } from '../../../domain/models/epcBatch';
import {
  EpcBatchLoadingDialog,
  EpcBatchReopenSuccessToast,
  EpcBatchSuccessToast,
} from '../components/EpcBatchDialogs';
import { EpcBatchFilterSheet } from '../components/EpcBatchFilterSheet';
import { EpcBatchListCard } from '../components/EpcBatchListCard';
import { P8_ROUTE_PATHS } from '../p8Routes';
import { calculateBatchPersistedCounters } from '../services/batchCounterCalculator';
import {
  BatchStatusFilterValue,
  computeBatchStatusCounts,
  countActiveBatchAdvancedFilters,
  extractBatchSupplierOptions,
  filterEpcBatches,
} from '../services/batchSelectors';
import { useEpcBatch } from '../state/EpcBatchContext';

/**
 * P8 EPC Batch List Screen — Sources 1251:29 (Empty), 1251:66 (Populated),
 * 1251:114 (Opening Transition), 1251:1295 / 1251:1346 (Updated Progress),
 * 1251:1401 / 1251:1545 (Completion Success Toast).
 * Standardized to Global Search & Filter Standard (Phase 08 Refinement #11 REQ-03 + Refinement #17 Part C).
 *
 * Mobile consumes Web-created batches only — strictly NO Create Batch FAB.
 */
export const EpcBatchListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    batches,
    listFilters,
    setListFilters,
    resetListFilters,
    previewEmptyState,
    setPreviewEmptyState,
    selectBatchId,
    setDetailInitialTab,
    beginBatchReconciliation,
    successToast,
    dismissSuccessToast,
  } = useEpcBatch();

  const [openingBatchCode, setOpeningBatchCode] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const epcLookup = useDocumentEpcLookup({
    dataset,
    moduleKey: 'P8_EPC_BATCH',
    activeWarehouseId: activeWarehouse.id,
  });

  const warehouseBatches = useMemo(
    () => batches.filter((b) => b.warehouseId === activeWarehouse.id),
    [batches, activeWarehouse.id]
  );

  const epcScopedBatches = useMemo(() => {
    if (!epcLookup.activeLookup) return batches;
    const matchedSet = new Set(epcLookup.activeLookup.matchedDocumentIds);
    return batches.filter((b) => matchedSet.has(b.id));
  }, [batches, epcLookup.activeLookup]);

  const supplierOptions = useMemo(
    () => extractBatchSupplierOptions(batches, activeWarehouse.id),
    [batches, activeWarehouse.id]
  );

  const statusCounts = useMemo(
    () =>
      computeBatchStatusCounts(
        epcScopedBatches,
        activeWarehouse.id,
        listFilters
      ),
    [epcScopedBatches, activeWarehouse.id, listFilters]
  );

  const filteredBatches = useMemo(() => {
    if (previewEmptyState) return [];
    return filterEpcBatches(epcScopedBatches, activeWarehouse.id, listFilters);
  }, [epcScopedBatches, activeWarehouse.id, listFilters, previewEmptyState]);

  const activeAdvancedFilterCount = countActiveBatchAdvancedFilters(listFilters);
  const hasFiltersActive =
    listFilters.searchQuery.trim().length > 0 ||
    listFilters.statusFilter !== 'ALL' ||
    activeAdvancedFilterCount > 0;

  const statusTags: GlobalListStatusTag[] = [
    { id: 'ALL', label: 'Tất cả', count: statusCounts.ALL },
    {
      id: EpcBatchStatus.SENT_TO_SUPPLIER,
      label: 'Đã gửi NCC',
      count: statusCounts[EpcBatchStatus.SENT_TO_SUPPLIER],
    },
    {
      id: EpcBatchStatus.RECONCILING,
      label: 'Đang đối soát',
      count: statusCounts[EpcBatchStatus.RECONCILING],
    },
    {
      id: EpcBatchStatus.COMPLETED,
      label: 'Hoàn thành',
      count: statusCounts[EpcBatchStatus.COMPLETED],
    },
  ];

  const handleSelectBatch = (batch: EpcBatchDocument) => {
    setOpenError(null);
    dismissSuccessToast();

    if (batch.status === EpcBatchStatus.SENT_TO_SUPPLIER) {
      setOpeningBatchCode(batch.documentCode);
      window.setTimeout(() => {
        const res = beginBatchReconciliation(batch.id);
        setOpeningBatchCode(null);
        if (!res.success) {
          setOpenError(
            res.errorMessage ??
              'Không thể chuyển trạng thái lô sang Đang đối soát. Vui lòng thử lại.'
          );
          return;
        }
        setDetailInitialTab('UNSCANNED');
        onNavigate(P8_ROUTE_PATHS.DETAIL);
      }, 240);
      return;
    }

    selectBatchId(batch.id);
    const counters = calculateBatchPersistedCounters(batch);
    setDetailInitialTab(
      batch.status === EpcBatchStatus.RECONCILING && counters.confirmedCount > 0
        ? 'VALID'
        : 'UNSCANNED'
    );
    onNavigate(P8_ROUTE_PATHS.DETAIL);
  };

  const isTrueEmpty = !previewEmptyState && warehouseBatches.length === 0;
  const showEmptyState =
    !epcLookup.isLookupActive && (previewEmptyState || isTrueEmpty);
  const sourceNodeId = showEmptyState ? '1251:29' : '1251:66';

  return (
    <MobileAppShell screenId="P8-EPC-BATCH-LIST" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Danh sách Lô EPC"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại Trang chủ"
        sourceReference={sourceNodeId}
      />

      {/* Global Search, EPC Lookup, Filter Button & Rounded Status Filter Tags */}
      <GlobalListFilterBar
        searchQuery={listFilters.searchQuery}
        onSearchChange={(val) =>
          setListFilters((prev) => ({ ...prev, searchQuery: val }))
        }
        searchPlaceholder="Tìm mã lô, nhà cung cấp..."
        searchAriaLabel="Tìm kiếm lô EPC hoặc nhà cung cấp"
        onOpenEpcLookup={epcLookup.openScanner}
        hasActiveEpcLookup={epcLookup.isLookupActive}
        epcLookupBanner={
          <ActiveEpcLookupBanner
            lookupResult={epcLookup.activeLookup}
            visibleMatchCount={filteredBatches.length}
            totalModuleMatchCount={
              epcLookup.activeLookup?.matchedDocumentIds.length ?? 0
            }
            onClearLookup={epcLookup.clearLookup}
            onRevealAllMatched={() => {
              setPreviewEmptyState(false);
              resetListFilters();
            }}
            onRetryLookup={epcLookup.retryLookup}
          />
        }
        onOpenFilter={() => setFilterSheetOpen(true)}
        filterAriaLabel="Mở bộ lọc Lô EPC"
        activeFilterCount={activeAdvancedFilterCount}
        statusTags={statusTags}
        activeStatusId={listFilters.statusFilter}
        onStatusChange={(statusId) =>
          setListFilters((prev) => ({
            ...prev,
            statusFilter: statusId as BatchStatusFilterValue,
          }))
        }
        statusAriaLabel="Lọc theo trạng thái lô EPC"
      />

      {/* Main Content */}
      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[14px] space-y-[12px]">
        {/* Persistent Completion (1251:1401 / 1251:1545) or Reopen (452:1566) Success Toast */}
        {successToast &&
          (successToast.kind === 'REOPEN' ? (
            <EpcBatchReopenSuccessToast
              batchCode={successToast.batchCode}
              onDismiss={dismissSuccessToast}
            />
          ) : (
            <EpcBatchSuccessToast
              batchCode={successToast.batchCode}
              newlyCancelledCount={successToast.newlyCancelledCount}
              onDismiss={dismissSuccessToast}
            />
          ))}

        {/* Transition Failure Banner (preserves SENT_TO_SUPPLIER for retry) */}
        {openError && (
          <div
            role="alert"
            className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[14px] py-[12px] flex items-start gap-[10px] text-[13px] text-[#C10007]"
          >
            <AlertCircle size={18} className="shrink-0 mt-[1px]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Không thể mở đối soát lô EPC</p>
              <p className="mt-[2px]">{openError}</p>
            </div>
            <button
              type="button"
              onClick={() => setOpenError(null)}
              aria-label="Đóng thông báo lỗi"
              className="text-[#C10007] p-[4px] cursor-pointer"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}

        {/* EPC Lookup Empty / Error State */}
        {epcLookup.activeLookup && filteredBatches.length === 0 ? (
          <EpcLookupEmptyStateCard
            lookupResult={epcLookup.activeLookup}
            totalModuleMatchCount={
              epcLookup.activeLookup.matchedDocumentIds.length
            }
            onClearLookup={epcLookup.clearLookup}
            onRevealAllMatched={() => {
              setPreviewEmptyState(false);
              resetListFilters();
            }}
            onRetryLookup={epcLookup.retryLookup}
            onRescanEpc={epcLookup.openScanner}
          />
        ) : showEmptyState ? (
          /* True Empty / Preview Empty State (Source 1251:29) */
          <section
            data-source-node="1251:29"
            className="py-[56px] px-[20px] flex flex-col items-center text-center"
          >
            <div className="w-[64px] h-[64px] rounded-full bg-[#F3F4F6] text-[#99A1AF] flex items-center justify-center">
              <Package size={30} aria-hidden="true" />
            </div>
            <h2 className="mt-[16px] text-[17px] font-bold text-[#101828]">
              Danh sách lô EPC rỗng
            </h2>
            <p className="mt-[6px] text-[14px] text-[#6A7282] max-w-[260px]">
              Hãy tạo lô EPC trên Web bạn nhé !
            </p>
            {previewEmptyState && (
              <button
                type="button"
                onClick={() => setPreviewEmptyState(false)}
                className="mt-[18px] h-[38px] px-[16px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] font-semibold text-[#364153] cursor-pointer"
              >
                Hiển thị lại danh sách lô
              </button>
            )}
          </section>
        ) : filteredBatches.length === 0 ? (
          /* Filtered Empty State */
          <section className="py-[48px] px-[20px] flex flex-col items-center text-center">
            <div className="w-[56px] h-[56px] rounded-full bg-[#F3F4F6] text-[#99A1AF] flex items-center justify-center">
              <Search size={24} aria-hidden="true" />
            </div>
            <h2 className="mt-[14px] text-[16px] font-bold text-[#101828]">
              Không tìm thấy lô EPC phù hợp
            </h2>
            <p className="mt-[4px] text-[13px] text-[#6A7282]">
              Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc đang áp dụng.
            </p>
            {hasFiltersActive && (
              <button
                type="button"
                onClick={resetListFilters}
                className="mt-[14px] h-[38px] px-[16px] rounded-[8px] bg-[#155DFC] text-white text-[13px] font-semibold cursor-pointer"
              >
                Đặt lại bộ lọc
              </button>
            )}
          </section>
        ) : (
          /* Populated Batch List */
          <div className="space-y-[12px]">
            {filteredBatches.map((batch) => (
              <EpcBatchListCard
                key={batch.id}
                batch={batch}
                onSelect={() => handleSelectBatch(batch)}
              />
            ))}
          </div>
        )}

        {/* Non-destructive Empty-State QA preview toggle (does not mutate repository) */}
        {!isTrueEmpty && !previewEmptyState && !epcLookup.isLookupActive && (
          <div className="pt-[8px] flex justify-center">
            <button
              type="button"
              onClick={() => setPreviewEmptyState(true)}
              className="text-[12px] text-[#6A7282] hover:text-[#364153] underline underline-offset-2 cursor-pointer"
            >
              Xem thử trạng thái danh sách rỗng
            </button>
          </div>
        )}
      </main>

      {/* Standardized P8/P9 Filter Bottom Sheet */}
      <EpcBatchFilterSheet
        open={filterSheetOpen}
        filters={listFilters}
        suppliers={supplierOptions}
        onApply={(next) => setListFilters(next)}
        onReset={resetListFilters}
        onClose={() => setFilterSheetOpen(false)}
      />

      <SingleEpcLookupScannerModal
        open={epcLookup.scannerOpen}
        moduleKey="P8_EPC_BATCH"
        warehouseName={activeWarehouse.name}
        sampleCandidates={epcLookup.sampleCandidates}
        onCaptureSingleEpc={epcLookup.executeSingleEpcCapture}
        onCancel={epcLookup.closeScanner}
      />

      {/* Transition Loading Overlay (Source 1251:114) */}
      <EpcBatchLoadingDialog
        open={openingBatchCode !== null}
        title="Đang chuyển trạng thái lô..."
        subtitle="Đã gửi NCC → Đang đối soát"
        sourceNodeId="1251:114"
      />
    </MobileAppShell>
  );
};
