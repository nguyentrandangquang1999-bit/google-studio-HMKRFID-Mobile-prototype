import React from 'react';
import {
  EpcBatchDocument,
  EpcBatchStatus,
  getBatchStatusLabel,
} from '../../../domain/models/epcBatch';
import { formatBatchDisplayDate } from '../services/batchSelectors';

interface EpcBatchMetadataCardProps {
  batch: EpcBatchDocument;
  expectedCount: number;
}

export function getBatchStatusBadgeClasses(status: EpcBatchStatus): string {
  switch (status) {
    case EpcBatchStatus.SENT_TO_SUPPLIER:
      return 'bg-[#DBEAFE] text-[#1447E6]';
    case EpcBatchStatus.RECONCILING:
      return 'bg-[#FEF9C2] text-[#894B00]';
    case EpcBatchStatus.COMPLETED:
      return 'bg-[#DCFCE7] text-[#008236]';
    default:
      return 'bg-[#F3F4F6] text-[#364153]';
  }
}

/**
 * Section 02 — Batch metadata header block (white background, 16px padding, bottom divider)
 * shared across RECONCILING detail and COMPLETED read-only detail.
 */
export const EpcBatchMetadataCard: React.FC<EpcBatchMetadataCardProps> = ({
  batch,
  expectedCount,
}) => {
  return (
    <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[16px]">
      <div className="flex items-start justify-between gap-[10px]">
        <div className="min-w-0">
          <h2 className="text-[18px] leading-[24px] font-bold text-[#101828] truncate">
            {batch.documentCode}
          </h2>
          <p className="mt-[2px] text-[14px] text-[#4A5565] truncate">
            {batch.supplierName}
          </p>
        </div>
        <span
          className={`inline-flex items-center px-[10px] py-[4px] rounded-[8px] text-[12px] font-semibold shrink-0 whitespace-nowrap ${getBatchStatusBadgeClasses(
            batch.status
          )}`}
        >
          {getBatchStatusLabel(batch.status)}
        </span>
      </div>

      <div className="mt-[14px] pt-[12px] border-t border-[#F3F4F6] space-y-[8px] text-[13px]">
        <div className="flex items-center justify-between gap-[12px]">
          <span className="text-[#6A7282]">Ngày tạo</span>
          <span className="font-medium text-[#101828] tabular-nums">
            {formatBatchDisplayDate(batch.createdAt)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-[12px]">
          <span className="text-[#6A7282]">SL EPC dự kiến</span>
          <span className="font-semibold text-[#101828] tabular-nums">
            {expectedCount} EPC
          </span>
        </div>
      </div>
    </section>
  );
};
