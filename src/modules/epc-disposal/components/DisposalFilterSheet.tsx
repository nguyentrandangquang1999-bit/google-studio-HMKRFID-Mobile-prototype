import React, { useEffect, useState } from 'react';
import { GlobalFilterBottomSheet } from '../../../components/shared/GlobalFilterBottomSheet';
import {
  DISPOSAL_REASON_OPTIONS,
  DisposalReasonCode,
} from '../../../domain/models/epcDisposal';
import {
  countActiveDisposalFilters,
  DEFAULT_DISPOSAL_LIST_FILTERS,
  DisposalListAdvancedFilters,
  DisposalSortOption,
} from '../services/disposalSelectors';

interface DisposalFilterSheetProps {
  open: boolean;
  filters: DisposalListAdvancedFilters;
  onApply: (next: DisposalListAdvancedFilters) => void;
  onReset: () => void;
  onClose: () => void;
}

const SORT_OPTIONS: Array<{ value: DisposalSortOption; label: string }> = [
  { value: 'CREATED_DESC', label: 'Mới tạo nhất' },
  { value: 'CREATED_ASC', label: 'Cũ nhất' },
  { value: 'CODE_ASC', label: 'Mã phiếu (A → Z)' },
];

/**
 * P7 Standardized Filter Bottom Sheet (Phase 08 Refinement #11 — REQ-03).
 * Uses only authoritative EpcDisposalDocument fields: Lý do xuất hủy, Ngày tạo, Sắp xếp.
 */
export const DisposalFilterSheet: React.FC<DisposalFilterSheetProps> = ({
  open,
  filters,
  onApply,
  onReset,
  onClose,
}) => {
  const [draft, setDraft] = useState<DisposalListAdvancedFilters>(filters);

  useEffect(() => {
    if (open) {
      setDraft({ ...DEFAULT_DISPOSAL_LIST_FILTERS, ...filters });
    }
  }, [open, filters]);

  const dateInvalid = Boolean(
    draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo
  );

  return (
    <GlobalFilterBottomSheet
      open={open}
      title="Bộ lọc Phiếu Xuất huỷ"
      activeCount={countActiveDisposalFilters(draft)}
      onClose={onClose}
      onReset={() => {
        onReset();
        onClose();
      }}
      onApply={() => {
        if (dateInvalid) return;
        onApply(draft);
        onClose();
      }}
      applyDisabled={dateInvalid}
    >
      {/* Lý do xuất hủy */}
      <div className="space-y-[6px]">
        <p className="text-[13px] font-semibold text-[#101828]">
          Lý do xuất hủy
        </p>
        <div className="flex flex-wrap gap-[6px]">
          <button
            type="button"
            onClick={() => setDraft((prev) => ({ ...prev, reasonCode: 'ALL' }))}
            className={`min-h-[34px] px-[12px] rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer ${
              draft.reasonCode === 'ALL'
                ? 'bg-[#155DFC] text-white'
                : 'bg-[#F3F4F6] text-[#4A5565] hover:bg-[#E5E7EB]'
            }`}
          >
            Tất cả
          </button>
          {DISPOSAL_REASON_OPTIONS.map((opt) => {
            const active = draft.reasonCode === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    reasonCode: opt.code as DisposalReasonCode,
                  }))
                }
                className={`min-h-[34px] px-[12px] rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#155DFC] text-white'
                    : 'bg-[#F3F4F6] text-[#4A5565] hover:bg-[#E5E7EB]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Ngày tạo */}
      <div className="space-y-[6px]">
        <p className="text-[13px] font-semibold text-[#101828]">Ngày tạo</p>
        <div className="grid grid-cols-2 gap-[8px]">
          <label className="block space-y-[4px]">
            <span className="text-[11px] font-medium text-[#6A7282]">
              Từ ngày
            </span>
            <input
              type="date"
              value={draft.dateFrom}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, dateFrom: e.target.value }))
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
              value={draft.dateTo}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, dateTo: e.target.value }))
              }
              className="w-full h-[38px] px-[8px] rounded-[8px] border border-[#D1D5DC] bg-white text-[12px] text-[#101828]"
            />
          </label>
        </div>
        {dateInvalid && (
          <p role="alert" className="text-[12px] font-medium text-[#C10007]">
            Ngày bắt đầu không được lớn hơn ngày kết thúc.
          </p>
        )}
      </div>

      {/* Sắp xếp */}
      <div className="space-y-[6px]">
        <label
          htmlFor="p7-filter-sort"
          className="block text-[13px] font-semibold text-[#101828]"
        >
          Sắp xếp theo
        </label>
        <select
          id="p7-filter-sort"
          value={draft.sortBy}
          onChange={(e) =>
            setDraft((prev) => ({
              ...prev,
              sortBy: e.target.value as DisposalSortOption,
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
