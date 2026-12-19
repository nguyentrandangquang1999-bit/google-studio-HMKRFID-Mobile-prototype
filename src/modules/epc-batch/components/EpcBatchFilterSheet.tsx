import React, { useEffect, useState } from 'react';
import { GlobalFilterBottomSheet } from '../../../components/shared/GlobalFilterBottomSheet';
import {
  BatchListFilterCriteria,
  BatchProgressFilterValue,
  BatchSortOption,
  BatchSupplierOption,
  countActiveBatchAdvancedFilters,
  DEFAULT_BATCH_LIST_FILTERS,
  validateBatchDateFilterRange,
} from '../services/batchSelectors';

interface EpcBatchFilterSheetProps {
  open: boolean;
  filters: BatchListFilterCriteria;
  suppliers: BatchSupplierOption[];
  onApply: (next: BatchListFilterCriteria) => void;
  onReset: () => void;
  onClose: () => void;
}

const PROGRESS_OPTIONS: Array<{
  value: BatchProgressFilterValue;
  label: string;
}> = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'NOT_STARTED', label: 'Chưa xác nhận (0 EPC)' },
  { value: 'IN_PROGRESS', label: 'Đang đối soát một phần' },
  { value: 'FULLY_CONFIRMED', label: 'Đã xác nhận đủ dự kiến' },
];

const SORT_OPTIONS: Array<{ value: BatchSortOption; label: string }> = [
  { value: 'CREATED_DESC', label: 'Mới tạo nhất' },
  { value: 'CREATED_ASC', label: 'Cũ nhất' },
  { value: 'CODE_ASC', label: 'Mã lô (A → Z)' },
  { value: 'PROGRESS_DESC', label: 'Tiến độ xác nhận cao nhất' },
];

/**
 * P8/P9 Standardized Batch Filter Bottom Sheet (Phase 08 Refinement #11 — REQ-03).
 * Uses only authoritative EpcBatchDocument fields: Supplier, Created Date, Received Date
 * (preserving unknown-receivedDate explicit toggle), Reconciliation Progress, and Sort.
 */
export const EpcBatchFilterSheet: React.FC<EpcBatchFilterSheetProps> = ({
  open,
  filters,
  suppliers,
  onApply,
  onReset,
  onClose,
}) => {
  const [draft, setDraft] = useState<BatchListFilterCriteria>(filters);

  useEffect(() => {
    if (open) {
      setDraft({
        ...DEFAULT_BATCH_LIST_FILTERS,
        ...filters,
      });
    }
  }, [open, filters]);

  const createdRange = validateBatchDateFilterRange(
    draft.createdDateFrom ?? '',
    draft.createdDateTo ?? ''
  );
  const receivedRange = validateBatchDateFilterRange(
    draft.receivedDateFrom,
    draft.receivedDateTo
  );
  const dateError = !createdRange.valid
    ? createdRange.error
    : !receivedRange.valid
      ? receivedRange.error
      : null;

  const activeDraftCount = countActiveBatchAdvancedFilters(draft);

  return (
    <GlobalFilterBottomSheet
      open={open}
      title="Bộ lọc Lô EPC"
      activeCount={activeDraftCount}
      onClose={onClose}
      onReset={() => {
        onReset();
        onClose();
      }}
      onApply={() => {
        if (dateError) return;
        onApply(draft);
        onClose();
      }}
      applyDisabled={Boolean(dateError)}
    >
      {/* Nhà cung cấp */}
      <div className="space-y-[6px]">
        <label
          htmlFor="p8-filter-supplier"
          className="block text-[13px] font-semibold text-[#101828]"
        >
          Nhà cung cấp
        </label>
        <select
          id="p8-filter-supplier"
          value={draft.supplierId ?? ''}
          onChange={(e) =>
            setDraft((prev) => ({ ...prev, supplierId: e.target.value }))
          }
          className="w-full h-[40px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
        >
          <option value="">Tất cả nhà cung cấp</option>
          {suppliers.map((sup) => (
            <option key={sup.supplierId} value={sup.supplierId}>
              {sup.label}
            </option>
          ))}
        </select>
      </div>

      {/* Ngày tạo lô */}
      <div className="space-y-[6px]">
        <p className="text-[13px] font-semibold text-[#101828]">Ngày tạo lô</p>
        <div className="grid grid-cols-2 gap-[8px]">
          <label className="block space-y-[4px]">
            <span className="text-[11px] font-medium text-[#6A7282]">
              Từ ngày
            </span>
            <input
              type="date"
              value={draft.createdDateFrom ?? ''}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  createdDateFrom: e.target.value,
                }))
              }
              className="w-full h-[38px] px-[8px] rounded-[8px] border border-[#D1D5DC] bg-white text-[12px] text-[#101828]"
            />
          </label>
          <label className="block space-y-[4px]">
            <span className="text-[11px] font-medium text-[#6A7282]">
              Đến ngày
            </span>
            <input
              type="date"
              value={draft.createdDateTo ?? ''}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  createdDateTo: e.target.value,
                }))
              }
              className="w-full h-[38px] px-[8px] rounded-[8px] border border-[#D1D5DC] bg-white text-[12px] text-[#101828]"
            />
          </label>
        </div>
      </div>

      {/* Ngày nhận lô (preserving Section XIII unknown receivedDate rule) */}
      <div className="space-y-[6px]">
        <p className="text-[13px] font-semibold text-[#101828]">Ngày nhận lô</p>
        <div className="grid grid-cols-2 gap-[8px]">
          <label className="block space-y-[4px]">
            <span className="text-[11px] font-medium text-[#6A7282]">
              Từ ngày
            </span>
            <input
              type="date"
              value={draft.receivedDateFrom}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  receivedDateFrom: e.target.value,
                }))
              }
              className="w-full h-[38px] px-[8px] rounded-[8px] border border-[#D1D5DC] bg-white text-[12px] text-[#101828]"
            />
          </label>
          <label className="block space-y-[4px]">
            <span className="text-[11px] font-medium text-[#6A7282]">
              Đến ngày
            </span>
            <input
              type="date"
              value={draft.receivedDateTo}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  receivedDateTo: e.target.value,
                }))
              }
              className="w-full h-[38px] px-[8px] rounded-[8px] border border-[#D1D5DC] bg-white text-[12px] text-[#101828]"
            />
          </label>
        </div>
        <label className="flex items-center gap-[8px] pt-[2px] text-[12px] text-[#364153] cursor-pointer">
          <input
            type="checkbox"
            checked={draft.includeUnknownReceivedDate}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                includeUnknownReceivedDate: e.target.checked,
              }))
            }
            className="w-[15px] h-[15px] accent-[#155DFC]"
          />
          <span>Bao gồm lô chưa có ngày nhận</span>
        </label>
      </div>

      {dateError && (
        <p role="alert" className="text-[12px] font-medium text-[#C10007]">
          {dateError}
        </p>
      )}

      {/* Tiến độ đối soát */}
      <div className="space-y-[6px]">
        <p className="text-[13px] font-semibold text-[#101828]">
          Tiến độ đối soát
        </p>
        <div className="grid grid-cols-2 gap-[8px]">
          {PROGRESS_OPTIONS.map((opt) => {
            const active = (draft.progressFilter ?? 'ALL') === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  setDraft((prev) => ({ ...prev, progressFilter: opt.value }))
                }
                className={`min-h-[38px] px-[10px] py-[6px] rounded-[8px] border text-[12px] font-medium text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#155DFC] bg-[#EFF6FF] text-[#155DFC] font-semibold'
                    : 'border-[#E5E7EB] bg-white text-[#364153] hover:bg-[#F9FAFB]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sắp xếp */}
      <div className="space-y-[6px]">
        <label
          htmlFor="p8-filter-sort"
          className="block text-[13px] font-semibold text-[#101828]"
        >
          Sắp xếp theo
        </label>
        <select
          id="p8-filter-sort"
          value={draft.sortBy ?? 'CREATED_DESC'}
          onChange={(e) =>
            setDraft((prev) => ({
              ...prev,
              sortBy: e.target.value as BatchSortOption,
            }))
          }
          className="w-full h-[40px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
        >
          {SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </GlobalFilterBottomSheet>
  );
};
