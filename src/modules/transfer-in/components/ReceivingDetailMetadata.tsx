import React from 'react';
import {
  TransferGoodsType,
  TransferStatus,
} from '../../../domain/models/transfer';
import { formatDateTimeVi } from '../../transfer-out/services/transferSelectors';

export interface ReceivingDetailMetadataProps {
  status: TransferStatus;
  goodsType: TransferGoodsType;
  createdByName: string;
  createdAt: string | null;
  receivedByName: string | null;
  receivedAt: string | null;
}

/**
 * Common Receiving Detail Metadata Section (Section XIII — Nodes 2458:806, 2458:1051,
 * 2682:2, 2682:134, 2682:355, 2458:2027, 2458:2506).
 * White two-column layout:
 * Row 1: Trạng thái | Loại
 * Row 2: Người tạo | Ngày tạo
 * Row 3: Người nhận | Thời gian nhận
 */
export const ReceivingDetailMetadata: React.FC<
  ReceivingDetailMetadataProps
> = ({
  status,
  goodsType,
  createdByName,
  createdAt,
  receivedByName,
  receivedAt,
}) => {
  const isCompleted = status === TransferStatus.COMPLETED;
  const isRfid = goodsType === TransferGoodsType.RFID;

  return (
    <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[14px]">
      <div className="grid grid-cols-2 gap-x-[16px] gap-y-[12px]">
        {/* Row 1: Trạng thái & Loại */}
        <div>
          <p className="text-[12px] text-[#6A7282]">Trạng thái</p>
          <p
            className={
              isCompleted
                ? 'mt-[3px] text-[14px] font-semibold text-[#008236]'
                : 'mt-[3px] text-[14px] font-semibold text-[#155DFC]'
            }
          >
            {isCompleted ? 'Hoàn thành' : 'Đang đi'}
          </p>
        </div>

        <div>
          <p className="text-[12px] text-[#6A7282]">Loại</p>
          <p className="mt-[3px] text-[14px] font-semibold text-[#101828]">
            {isRfid ? 'RFID' : 'Thường'}
          </p>
        </div>

        {/* Row 2: Người tạo & Ngày tạo */}
        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282]">Người tạo</p>
          <p className="mt-[3px] text-[14px] font-medium text-[#101828] break-words">
            {createdByName}
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282]">Ngày tạo</p>
          <p className="mt-[3px] text-[14px] text-[#101828] tabular-nums">
            {formatDateTimeVi(createdAt)}
          </p>
        </div>

        {/* Row 3: Người nhận & Thời gian nhận */}
        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282]">Người nhận</p>
          {receivedByName ? (
            <p className="mt-[3px] text-[14px] font-medium text-[#101828] break-words">
              {receivedByName}
            </p>
          ) : (
            <p className="mt-[3px] text-[14px] italic text-[#99A1AF]">
              (đang cập nhật)
            </p>
          )}
        </div>

        <div className="min-w-0">
          <p className="text-[12px] text-[#6A7282]">Thời gian nhận</p>
          {receivedAt ? (
            <p className="mt-[3px] text-[14px] text-[#101828] tabular-nums">
              {formatDateTimeVi(receivedAt)}
            </p>
          ) : (
            <p className="mt-[3px] text-[14px] italic text-[#99A1AF]">
              (đang cập nhật)
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
