import { AlertCircle, Package, Search, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { EpcBatchDocument, EpcBatchStatus } from '../../../domain/models/epcBatch';
import {
  EpcBatchLoadingDialog,
  EpcBatchReopenSuccessToast,
  EpcBatchSuccessToast,
} from '../components/EpcBatchDialogs';
import { EpcBatchFilterControls } from '../components/EpcBatchFilterControls';
import { EpcBatchListCard } from '../components/EpcBatchListCard';
import { P8_ROUTE_PATHS } from '../p8Routes';
import { calculateBatchPersistedCounters } from '../services/batchCounterCalculator';
import {
  filterEpcBatches,
  hasActiveDateFilter,
} from '../services/batchSelectors';
import { useEpcBatch } from '../state/EpcBatchContext';

/**
 * P8 EPC Batch List Screen — Sources 1251:29 (Empty), 1251:66 (Populated),
 * 1251:114 (Opening Transition), 1251:1295 / 1251:1346 (Updated Progress),
 * 1251:1401 / 1251:1545 (Completion Success Toast).
 *
 * Mobile consumes Web-created batches only — strictly NO Create Batch FAB.
 */
export const EpcBatchListScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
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

  const warehouseBatches = useMemo(
    () => batches.filter((b) => b.warehouseId === activeWarehouse.id),
    [batches, activeWarehouse.id]
  );

  const filteredBatches = useMemo(() => {
    if (previewEmptyState) return [];
    return filterEpcBatches(batches, activeWarehouse.id, listFilters);
  }, [batches, activeWarehouse.id, listFilters, previewEmptyState]);

  const hasFiltersActive =
    listFilters.searchQuery.trim().length > 0 ||
    listFilters.statusFilter !== 'ALL' ||
    hasActiveDateFilter(listFilters);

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
    // Section XXIII (452:2103): when opening a RECONCILING batch (including reopened batches)
    // that already has confirmed EPCs, show Quét hợp lệ so previously received EPCs are visible.
    setDetailInitialTab(
      batch.status === EpcBatchStatus.RECONCILING && counters.confirmedCount > 0
        ? 'VALID'
        : 'UNSCANNED'
    );
    onNavigate(P8_ROUTE_PATHS.DETAIL);
  };

  const isTrueEmpty = !previewEmptyState && warehouseBatches.length === 0;
  const showEmptyState = previewEmptyState || isTrueEmpty;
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

      {/* Search & Filter Header Block */}
      <div className="bg-white border-b border-[#E5E7EB] px-[16px] py-[12px] space-y-[10px]">
        <div className="relative">
          <Search
            size={18}
            className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 text-[#99A1AF]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={listFilters.searchQuery}
            onChange={(e) =>
              setListFilters((prev) => ({
                ...prev,
                searchQuery: e.target.value,
              }))
            }
            placeholder="Tìm kiếm lô EPC hoặc mã NCC"
            aria-label="Tìm kiếm lô EPC hoặc mã NCC"
            className="w-full h-[44px] pl-[40px] pr-[36px] rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] focus:bg-white focus:border-[#155DFC] focus:outline-none text-[14px] text-[#101828] placeholder:text-[#99A1AF] transition-colors"
          />
          {listFilters.searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setListFilters((prev) => ({ ...prev, searchQuery: '' }))
              }
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[28px] h-[28px] rounded-full flex items-center justify-center text-[#6A7282] hover:bg-[#E5E7EB] cursor-pointer"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>

        <EpcBatchFilterControls
          filters={listFilters}
          onChangeFilters={setListFilters}
        />
      </div>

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

        {/* True Empty / Preview Empty State (Source 1251:29) */}
        {showEmptyState ? (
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
              Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc ngày nhận và trạng thái.
            </p>
            {hasFiltersActive && (
              <button
                type="button"
                onClick={resetListFilters}
                className="mt-[14px] h-[38px] px-[16px] rounded-[8px] bg-[#155DFC] text-white text-[13px] font-semibold cursor-pointer"
              >
                Xóa bộ lọc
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
        {!isTrueEmpty && !previewEmptyState && (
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
