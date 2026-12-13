import React from 'react';
import {
  EpcDisposalDocument,
  EpcDisposalStatus,
} from '../../../domain/models/epcDisposal';
import {
  formatDisposalTimestamp,
  getDocumentUniqueEpcCount,
} from '../services/disposalSelectors';

export interface DisposalMetadataCardProps {
  document: EpcDisposalDocument;
  warehouseName: string;
  sourceNodeId?: string;
}

/**
 * 2-column Metadata Card for P7 Draft & Completed Document Detail
 * (Sources 2885:478, 2885:574, 2885:670).
 * Preserves original createdAt timestamp and creating warehouse name.
 */
export const DisposalMetadataCard: React.FC<DisposalMetadataCardProps> = ({
  document,
  warehouseName,
  sourceNodeId,
}) => {
  const isCompleted = document.status === EpcDisposalStatus.COMPLETED;
  const isCancelled = document.status === EpcDisposalStatus.CANCELLED;
  const totalEpcCount = getDocumentUniqueEpcCount(document);
  const displayReason = isCancelled
    ? document.cancellationSnapshot?.frozenData?.reasonDisplay ??
      document.reasonDisplay
    : document.reasonDisplay;

  return (
    <section
      data-source-node-id={sourceNodeId}
      className="bg-white border border-[#E5E7EB] rounded-[10px] p-[16px]"
    >
      <div className="grid grid-cols-2 gap-x-[16px] gap-y-[14px]">
        {/* Row 1 Left: Trạng thái Phiếu */}
        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282] leading-[16px]">
            Trạng thái Phiếu
          </p>
          <div className="mt-[4px]">
            <span
              className={`inline-flex items-center px-[10px] py-[3px] rounded-[6px] text-[12px] font-semibold ${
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
        </div>

        {/* Row 1 Right: Tổng số EPC */}
        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282] leading-[16px]">
            Tổng số EPC
          </p>
          <p className="mt-[4px] text-[16px] font-bold text-[#101828] leading-[22px] tabular-nums">
            {totalEpcCount}
          </p>
        </div>

        {/* Row 2 Left: Lý do xuất huỷ */}
        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282] leading-[16px]">
            Lý do xuất huỷ
          </p>
          {displayReason ? (
            <p className="mt-[4px] text-[14px] font-semibold text-[#101828] leading-[20px] break-words">
              {displayReason}
            </p>
          ) : (
            <p className="mt-[4px] text-[13px] italic text-[#99A1AF] leading-[20px]">
              Chưa chọn lý do
            </p>
          )}
        </div>

        {/* Row 2 Right: Kho */}
        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282] leading-[16px]">Kho</p>
          <p className="mt-[4px] text-[14px] font-semibold text-[#101828] leading-[20px] break-words">
            {warehouseName}
          </p>
        </div>

        {/* Row 3 Left: Người tạo */}
        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282] leading-[16px]">Người tạo</p>
          <p className="mt-[4px] text-[14px] font-medium text-[#101828] leading-[20px] break-words">
            {document.createdByName}
          </p>
        </div>

        {/* Row 3 Right: Thời gian tạo */}
        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282] leading-[16px]">
            Thời gian tạo
          </p>
          <p className="mt-[4px] text-[14px] font-medium text-[#101828] leading-[20px] tabular-nums">
            {formatDisposalTimestamp(document.createdAt)}
          </p>
        </div>

        {/* Row 4 (CANCELLED only): Người hủy & Ngày hủy */}
        {isCancelled && (
          <>
            <div className="min-w-0 pt-[10px] border-t border-[#F3F4F6]">
              <p className="text-[12px] text-[#6A7282] leading-[16px]">
                Người hủy
              </p>
              <p className="mt-[4px] text-[14px] font-medium text-[#C10007] leading-[20px] break-words">
                {document.cancelledByName ??
                  document.cancellationSnapshot?.cancelledByName ??
                  'Nhân viên kho'}
              </p>
            </div>
            <div className="min-w-0 pt-[10px] border-t border-[#F3F4F6]">
              <p className="text-[12px] text-[#6A7282] leading-[16px]">
                Ngày hủy
              </p>
              <p className="mt-[4px] text-[14px] font-medium text-[#C10007] leading-[20px] tabular-nums">
                {formatDisposalTimestamp(
                  document.cancelledAt ??
                    document.cancellationSnapshot?.cancelledAt ??
                    document.updatedAt
                )}
              </p>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
