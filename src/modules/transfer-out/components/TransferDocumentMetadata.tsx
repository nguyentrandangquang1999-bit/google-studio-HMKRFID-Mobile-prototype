import React from 'react';
import {
  TransferGoodsType,
  TransferStatus,
} from '../../../domain/models/transfer';
import { formatDateTimeVi } from '../services/transferSelectors';

export interface TransferDocumentMetadataProps {
  status: TransferStatus;
  goodsType: TransferGoodsType;
  createdByName: string;
  createdAt: string | null;
  receivedByName: string | null;
  receivedAt: string | null;
  cancelledByName?: string | null;
  cancelledAt?: string | null;
  sourceWarehouseName?: string;
  destinationWarehouseName?: string;
}

/**
 * Compact Transfer Metadata Card (192:461, 192:552, 192:660, 192:713).
 * Displays Trạng thái, Loại, Người tạo, Ngày tạo, Người nhận, Thời gian nhận (+ Người hủy, Ngày hủy when CANCELLED).
 */
export const TransferDocumentMetadata: React.FC<
  TransferDocumentMetadataProps
> = ({
  status,
  goodsType,
  createdByName,
  createdAt,
  receivedByName,
  receivedAt,
  cancelledByName,
  cancelledAt,
}) => {
  const isDraft = status === TransferStatus.DRAFT;
  const isCompleted = status === TransferStatus.COMPLETED;
  const isCancelled = status === TransferStatus.CANCELLED;
  const isRfid = goodsType === TransferGoodsType.RFID;

  return (
    <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[14px] space-y-[10px]">
      <div className="flex items-center justify-between gap-[8px]">
        <span className="text-[13px] text-[#6A7282]">Trạng thái</span>
        <span
          className={
            isCancelled
              ? 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#FEE2E2] text-[#B91C1C] text-[12px] font-semibold'
              : isDraft
                ? 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#FEF9C2] text-[#A65F00] text-[12px] font-semibold'
                : isCompleted
                  ? 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold'
                  : 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#DBEAFE] text-[#1447E6] text-[12px] font-semibold'
          }
        >
          {isCancelled
            ? 'Đã hủy'
            : isDraft
              ? 'Tạm'
              : isCompleted
                ? 'Hoàn thành'
                : 'Đang đi'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-[8px]">
        <span className="text-[13px] text-[#6A7282]">Loại</span>
        <span
          className={
            isRfid
              ? 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#EFF6FF] text-[#155DFC] text-[12px] font-semibold'
              : 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#F3E8FF] text-[#8200DB] text-[12px] font-semibold'
          }
        >
          {isRfid ? 'RFID' : 'Thường'}
        </span>
      </div>

      <div className="pt-[8px] border-t border-[#F3F4F6] grid grid-cols-2 gap-x-[12px] gap-y-[10px]">
        <div>
          <p className="text-[11px] font-medium text-[#6A7282]">Người tạo</p>
          <p className="mt-[2px] text-[13px] font-medium text-[#101828] break-words">
            {createdByName}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-medium text-[#6A7282]">Ngày tạo</p>
          <p className="mt-[2px] text-[13px] text-[#101828] tabular-nums">
            {formatDateTimeVi(createdAt)}
          </p>
        </div>

        {isCancelled ? (
          <>
            <div>
              <p className="text-[11px] font-medium text-[#B91C1C]">Người hủy</p>
              <p className="mt-[2px] text-[13px] font-medium text-[#101828] break-words">
                {cancelledByName ?? '—'}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[#B91C1C]">Ngày hủy</p>
              <p className="mt-[2px] text-[13px] text-[#101828] tabular-nums">
                {formatDateTimeVi(cancelledAt ?? null)}
              </p>
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="text-[11px] font-medium text-[#6A7282]">Người nhận</p>
              <p
                className={
                  receivedByName
                    ? 'mt-[2px] text-[13px] font-medium text-[#101828] break-words'
                    : 'mt-[2px] text-[13px] italic text-[#99A1AF]'
                }
              >
                {receivedByName ?? '(đang cập nhật)'}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[#6A7282]">
                Thời gian nhận
              </p>
              <p
                className={
                  receivedAt
                    ? 'mt-[2px] text-[13px] text-[#101828] tabular-nums'
                    : 'mt-[2px] text-[13px] italic text-[#99A1AF]'
                }
              >
                {formatDateTimeVi(receivedAt)}
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
