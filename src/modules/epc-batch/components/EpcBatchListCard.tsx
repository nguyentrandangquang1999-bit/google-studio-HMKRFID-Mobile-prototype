import React from 'react';
import {
  EpcBatchDocument,
  EpcBatchStatus,
  getBatchStatusLabel,
} from '../../../domain/models/epcBatch';
import { calculateBatchPersistedCounters } from '../services/batchCounterCalculator';
import { formatBatchDisplayDate } from '../services/batchSelectors';
import { getBatchStatusBadgeClasses } from './EpcBatchMetadataCard';

interface EpcBatchListCardProps {
  batch: EpcBatchDocument;
  onSelect: () => void;
}

/**
 * Batch list card matching Sources 1251:66, 1251:1295, and 1251:1346 (Section XII).
 * Dynamically renders actual expectedCount and confirmedCount per batch status.
 */
export const EpcBatchListCard: React.FC<EpcBatchListCardProps> = ({
  batch,
  onSelect,
}) => {
  const counters = calculateBatchPersistedCounters(batch);
  const displayDate = batch.receivedDate
    ? formatBatchDisplayDate(batch.receivedDate)
    : formatBatchDisplayDate(batch.createdAt);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full text-left bg-white border border-[#E5E7EB] hover:border-[#D1D5DC] rounded-[10px] p-[16px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors cursor-pointer"
    >
      {/* Row 1: Batch code + status badge */}
      <div className="flex items-center justify-between gap-[10px]">
        <span className="text-[16px] leading-[22px] font-bold text-[#101828] truncate">
          {batch.documentCode}
        </span>
        <span
          className={`inline-flex items-center px-[9px] py-[3px] rounded-[6px] text-[12px] font-semibold shrink-0 whitespace-nowrap ${getBatchStatusBadgeClasses(
            batch.status
          )}`}
        >
          {getBatchStatusLabel(batch.status)}
        </span>
      </div>

      {/* Row 2: Supplier & Date metadata */}
      <p className="mt-[6px] text-[13px] text-[#4A5565] truncate tabular-nums">
        NCC: {batch.supplierCode} • Ngày: {displayDate}
      </p>

      {/* Row 3+: Status-specific quantitative summary */}
      <div className="mt-[12px] pt-[10px] border-t border-[#F3F4F6] text-[13px] tabular-nums">
        {batch.status === EpcBatchStatus.SENT_TO_SUPPLIER && (
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[#6A7282]">Dự kiến:</span>
            <span className="font-semibold text-[#101828]">
              {counters.expectedCount} EPC
            </span>
          </div>
        )}

        {batch.status === EpcBatchStatus.RECONCILING && (
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[#6A7282]">Đã xác nhận/Dự kiến:</span>
            <span className="font-bold text-[#155DFC]">
              {counters.confirmedCount} / {counters.expectedCount}
            </span>
          </div>
        )}

        {batch.status === EpcBatchStatus.COMPLETED && (
          <div className="space-y-[4px]">
            <div className="flex items-center justify-between gap-[8px]">
              <span className="text-[#6A7282]">Đã xác nhận:</span>
              <span className="font-semibold text-[#008236]">
                {counters.confirmedCount} EPC
              </span>
            </div>
            <div className="flex items-center justify-between gap-[8px]">
              <span className="text-[#6A7282]">Dự kiến:</span>
              <span className="font-semibold text-[#101828]">
                {counters.expectedCount} EPC
              </span>
            </div>
          </div>
        )}
      </div>
    </button>
  );
};
