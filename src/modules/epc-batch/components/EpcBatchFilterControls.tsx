import { Calendar, Filter, X } from 'lucide-react';
import React, { useState } from 'react';
import { EpcBatchStatus } from '../../../domain/models/epcBatch';
import {
  BatchListFilterCriteria,
  BatchStatusFilterValue,
  hasActiveDateFilter,
  validateBatchDateFilterRange,
} from '../services/batchSelectors';

interface EpcBatchFilterControlsProps {
  filters: BatchListFilterCriteria;
  onChangeFilters: (next: BatchListFilterCriteria) => void;
}

type ActiveFilterPanel = 'NONE' | 'DATE' | 'STATUS';

const STATUS_OPTIONS: Array<{
  value: BatchStatusFilterValue;
  label: string;
}> = [
  { value: 'ALL', label: 'Tất cả' },
  { value: EpcBatchStatus.SENT_TO_SUPPLIER, label: 'Đã gửi NCC' },
  { value: EpcBatchStatus.RECONCILING, label: 'Đang đối soát' },
  { value: EpcBatchStatus.COMPLETED, label: 'Hoàn thành' },
];

/**
 * Minimal functional filter chips ("Ngày nhận" & "Trạng thái") per Sections XII & XIII.
 * Strictly uses actual receivedDate metadata; never fabricates createdAt as receivedDate.
 */
export const EpcBatchFilterControls: React.FC<EpcBatchFilterControlsProps> = ({
  filters,
  onChangeFilters,
}) => {
  const [openPanel, setOpenPanel] = useState<ActiveFilterPanel>('NONE');
  const [draftFrom, setDraftFrom] = useState(filters.receivedDateFrom);
  const [draftTo, setDraftTo] = useState(filters.receivedDateTo);
  const [draftIncludeUnknown, setDraftIncludeUnknown] = useState(
    filters.includeUnknownReceivedDate
  );
  const [dateError, setDateError] = useState<string | null>(null);

  const dateActive = hasActiveDateFilter(filters);
  const statusActive = filters.statusFilter !== 'ALL';

  const openDatePanel = () => {
    if (openPanel === 'DATE') {
      setOpenPanel('NONE');
      return;
    }
    setDraftFrom(filters.receivedDateFrom);
    setDraftTo(filters.receivedDateTo);
    setDraftIncludeUnknown(filters.includeUnknownReceivedDate);
    setDateError(null);
    setOpenPanel('DATE');
  };

  const applyDateFilter = () => {
    const check = validateBatchDateFilterRange(draftFrom, draftTo);
    if (!check.valid) {
      setDateError(check.error ?? 'Khoảng ngày không hợp lệ.');
      return;
    }
    setDateError(null);
    onChangeFilters({
      ...filters,
      receivedDateFrom: draftFrom,
      receivedDateTo: draftTo,
      includeUnknownReceivedDate: draftIncludeUnknown,
    });
    setOpenPanel('NONE');
  };

  const clearDateFilter = () => {
    setDraftFrom('');
    setDraftTo('');
    setDraftIncludeUnknown(false);
    setDateError(null);
    onChangeFilters({
      ...filters,
      receivedDateFrom: '',
      receivedDateTo: '',
      includeUnknownReceivedDate: false,
    });
    setOpenPanel('NONE');
  };

  const handleSelectStatus = (status: BatchStatusFilterValue) => {
    onChangeFilters({
      ...filters,
      statusFilter: status,
    });
    setOpenPanel('NONE');
  };

  const selectedStatusLabel =
    STATUS_OPTIONS.find((o) => o.value === filters.statusFilter)?.label ??
    'Trạng thái';

  return (
    <div className="space-y-[8px]">
      <div className="flex items-center gap-[8px] flex-wrap">
        <button
          type="button"
          onClick={openDatePanel}
          aria-expanded={openPanel === 'DATE'}
          className={`h-[36px] px-[12px] rounded-[10px] border text-[13px] font-medium flex items-center gap-[6px] transition-colors cursor-pointer ${
            dateActive || openPanel === 'DATE'
              ? 'bg-[#EFF6FF] border-[#155DFC] text-[#155DFC]'
              : 'bg-white border-[#E5E7EB] text-[#364153] hover:bg-[#F9FAFB]'
          }`}
        >
          <Calendar size={15} aria-hidden="true" />
          <span className="whitespace-nowrap">
            {dateActive ? 'Ngày nhận (Đang lọc)' : 'Ngày nhận'}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setOpenPanel((prev) => (prev === 'STATUS' ? 'NONE' : 'STATUS'))
          }
          aria-expanded={openPanel === 'STATUS'}
          className={`h-[36px] px-[12px] rounded-[10px] border text-[13px] font-medium flex items-center gap-[6px] transition-colors cursor-pointer ${
            statusActive || openPanel === 'STATUS'
              ? 'bg-[#EFF6FF] border-[#155DFC] text-[#155DFC]'
              : 'bg-white border-[#E5E7EB] text-[#364153] hover:bg-[#F9FAFB]'
          }`}
        >
          <Filter size={15} aria-hidden="true" />
          <span className="whitespace-nowrap">
            {statusActive ? selectedStatusLabel : 'Trạng thái'}
          </span>
        </button>

        {(dateActive || statusActive) && (
          <button
            type="button"
            onClick={() => {
              setOpenPanel('NONE');
              onChangeFilters({
                ...filters,
                statusFilter: 'ALL',
                receivedDateFrom: '',
                receivedDateTo: '',
                includeUnknownReceivedDate: false,
              });
            }}
            className="h-[36px] px-[10px] rounded-[10px] text-[12px] font-medium text-[#6A7282] hover:text-[#101828] flex items-center gap-[4px] cursor-pointer"
          >
            <X size={14} aria-hidden="true" />
            <span>Xóa lọc</span>
          </button>
        )}
      </div>

      {/* Date Filter Panel */}
      {openPanel === 'DATE' && (
        <div className="bg-white border border-[#E5E7EB] rounded-[10px] p-[14px] shadow-sm space-y-[10px]">
          <div className="grid grid-cols-2 gap-[10px]">
            <div>
              <label
                htmlFor="p8-filter-date-from"
                className="block text-[12px] font-medium text-[#4A5565] mb-[4px]"
              >
                Từ ngày nhận
              </label>
              <input
                id="p8-filter-date-from"
                type="date"
                value={draftFrom}
                onChange={(e) => setDraftFrom(e.target.value)}
                className="w-full h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[13px] text-[#101828] bg-white"
              />
            </div>
            <div>
              <label
                htmlFor="p8-filter-date-to"
                className="block text-[12px] font-medium text-[#4A5565] mb-[4px]"
              >
                Đến ngày nhận
              </label>
              <input
                id="p8-filter-date-to"
                type="date"
                value={draftTo}
                onChange={(e) => setDraftTo(e.target.value)}
                className="w-full h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[13px] text-[#101828] bg-white"
              />
            </div>
          </div>

          <label className="flex items-center gap-[8px] text-[12px] text-[#364153] cursor-pointer">
            <input
              type="checkbox"
              checked={draftIncludeUnknown}
              onChange={(e) => setDraftIncludeUnknown(e.target.checked)}
            />
            <span>Bao gồm lô chưa có ngày nhận</span>
          </label>

          {dateError && (
            <p role="alert" className="text-[12px] text-[#C10007] font-medium">
              {dateError}
            </p>
          )}

          <div className="flex items-center justify-end gap-[8px] pt-[4px]">
            <button
              type="button"
              onClick={clearDateFilter}
              className="h-[36px] px-[14px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] font-semibold text-[#364153] cursor-pointer"
            >
              Xóa
            </button>
            <button
              type="button"
              onClick={applyDateFilter}
              className="h-[36px] px-[14px] rounded-[8px] bg-[#155DFC] text-[13px] font-semibold text-white cursor-pointer"
            >
              Áp dụng
            </button>
          </div>
        </div>
      )}

      {/* Status Filter Panel */}
      {openPanel === 'STATUS' && (
        <div className="bg-white border border-[#E5E7EB] rounded-[10px] p-[10px] shadow-sm grid grid-cols-2 gap-[8px]">
          {STATUS_OPTIONS.map((opt) => {
            const active = filters.statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleSelectStatus(opt.value)}
                className={`h-[38px] px-[10px] rounded-[8px] text-[13px] font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#155DFC] border-[#155DFC] text-white'
                    : 'bg-white border-[#E5E7EB] text-[#364153] hover:bg-[#F9FAFB]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
