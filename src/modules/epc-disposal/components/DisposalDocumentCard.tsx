import React from 'react';
import {
  EpcDisposalDocument,
  EpcDisposalStatus,
} from '../../../domain/models/epcDisposal';
import {
  formatDisposalTimestamp,
  getDocumentUniqueEpcCount,
} from '../services/disposalSelectors';

export interface DisposalDocumentCardProps {
  document: EpcDisposalDocument;
  onSelect: (doc: EpcDisposalDocument) => void;
}

/**
 * P7 Disposal Document List Card — Source 2885:390 (02/06 REMASTERED).
 * White surface, light border, 12px radius, 16px padding.
 * Shows documentCode, Tạm / Hoàn thành badge, actual createdAt, actual reason (or "-"), and unique EPC count.
 */
export const DisposalDocumentCard: React.FC<DisposalDocumentCardProps> = ({
  document: doc,
  onSelect,
}) => {
  const isCompleted = doc.status === EpcDisposalStatus.COMPLETED;
  const isCancelled = doc.status === EpcDisposalStatus.CANCELLED;
  const uniqueEpcCount = getDocumentUniqueEpcCount(doc);
  const reasonLabel =
    (isCancelled
      ? doc.cancellationSnapshot?.frozenData?.reasonDisplay ?? doc.reasonDisplay
      : doc.reasonDisplay) ?? '-';

  return (
    <button
      type="button"
      onClick={() => onSelect(doc)}
      data-source-node-id="2885:390"
      className="w-full text-left bg-white border border-[#E5E7EB] rounded-[12px] p-[16px] hover:border-[#D1D5DC] active:bg-[#F9FAFB] transition-colors cursor-pointer"
    >
      {/* Top row: documentCode + status badge */}
      <div className="flex items-center justify-between gap-[8px]">
        <span className="text-[18px] font-medium leading-[24px] text-[#101828] truncate">
          {doc.documentCode}
        </span>
        <span
          className={`inline-flex items-center px-[10px] py-[3px] rounded-[8px] text-[12px] font-medium whitespace-nowrap shrink-0 ${
            isCancelled
              ? 'bg-[#FEF2F2] text-[#C10007] border border-[#FFC9C9]'
              : isCompleted
                ? 'bg-[#DCFCE7] text-[#008236]'
                : 'bg-[#FEF9C2] text-[#A65F00]'
          }`}
        >
          {isCancelled ? 'Đã hủy' : isCompleted ? 'Hoàn thành' : 'Tạm'}
        </span>
      </div>

      {/* Second row: actual createdAt or cancelledAt */}
      <p className="mt-[6px] text-[13px] leading-[18px] text-[#6A7282] tabular-nums">
        {isCancelled && doc.cancelledAt
          ? `Ngày hủy: ${formatDisposalTimestamp(doc.cancelledAt)}`
          : formatDisposalTimestamp(doc.createdAt)}
      </p>

      {/* Bottom row: Lý do + Tổng số EPC */}
      <div className="mt-[10px] pt-[10px] border-t border-[#F3F4F6] flex items-center justify-between gap-[12px] text-[13px] leading-[18px]">
        <span className="text-[#4A5565] truncate min-w-0">
          Lý do: <strong className="font-medium text-[#101828]">{reasonLabel}</strong>
        </span>
        <span className="text-[#4A5565] whitespace-nowrap shrink-0 tabular-nums">
          Tổng số EPC:{' '}
          <strong className="font-semibold text-[#101828]">{uniqueEpcCount}</strong>
        </span>
      </div>
    </button>
  );
};
