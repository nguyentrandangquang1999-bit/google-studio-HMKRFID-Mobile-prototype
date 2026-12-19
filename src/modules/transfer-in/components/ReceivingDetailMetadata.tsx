import React from 'react';
import {
  TransferGoodsType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../../../domain/models/transfer';
import {
  formatDateTimeVi,
  resolveTransferStatusMeta,
} from '../../transfer-out/services/transferSelectors';

export interface ReceivingDetailMetadataProps {
  status: TransferStatus;
  goodsType: TransferGoodsType;
  receiptProgressStatus?: TransferReceivingProgressStatus | null;
  createdByName: string;
  createdAt: string | null;
  receivedByName: string | null;
  receivedAt: string | null;
}

/**
 * Unified Receiving Detail Information Card aligned with P1 TransferDocumentMetadata Visual Anchor
 * (Phase 08 Refinement #10 — REQ-04).
 * Layout:
 * - Row 1: Trạng thái (left label) + Status Badge (right)
 * - Row 2: Loại (left label) + RFID/Thường Badge (right)
 * - Subtle divider
 * - 2-column grid: Người tạo / Ngày tạo, Người nhận / Thời gian nhận
 */
export const ReceivingDetailMetadata: React.FC<
  ReceivingDetailMetadataProps
> = ({
  status,
  goodsType,
  receiptProgressStatus,
  createdByName,
  createdAt,
  receivedByName,
  receivedAt,
}) => {
  const isRfid = goodsType === TransferGoodsType.RFID;
  const isSavedReceivingDraft =
    status === TransferStatus.IN_TRANSIT &&
    receiptProgressStatus === TransferReceivingProgressStatus.SAVED;

  const baseStatusMeta = resolveTransferStatusMeta(status);
  const statusLabel = isSavedReceivingDraft ? 'Tạm' : baseStatusMeta.label;
  const statusBadgeClass = isSavedReceivingDraft
    ? 'bg-[#FEF9C2] text-[#A65F00]'
    : baseStatusMeta.badgeClass;

  return (
    <section
      data-receiving-detail-metadata="unified-p1-anchor"
      className="mx-[16px] mt-[14px] bg-white border border-[#E5E7EB] rounded-[14px] p-[14px] space-y-[10px]"
    >
      <div className="flex items-center justify-between gap-[8px]">
        <span className="text-[13px] text-[#6A7282]">Trạng thái</span>
        <span
          data-receiving-status-badge="true"
          className={`inline-flex items-center px-[10px] py-[2px] rounded-full text-[12px] font-semibold ${statusBadgeClass}`}
        >
          {statusLabel}
        </span>
      </div>

      <div className="flex items-center justify-between gap-[8px]">
        <span className="text-[13px] text-[#6A7282]">Loại</span>
        <span
          data-receiving-type-badge={isRfid ? 'RFID' : 'NON_RFID'}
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
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#6A7282]">Người tạo</p>
          <p className="mt-[2px] text-[13px] font-medium text-[#101828] break-words">
            {createdByName}
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#6A7282]">Ngày tạo</p>
          <p className="mt-[2px] text-[13px] text-[#101828] tabular-nums">
            {formatDateTimeVi(createdAt)}
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#6A7282]">Người nhận</p>
          {receivedByName ? (
            <p className="mt-[2px] text-[13px] font-medium text-[#101828] break-words">
              {receivedByName}
            </p>
          ) : (
            <p className="mt-[2px] text-[13px] italic text-[#99A1AF]">
              (đang cập nhật)
            </p>
          )}
        </div>

        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#6A7282]">
            Thời gian nhận
          </p>
          {receivedAt ? (
            <p className="mt-[2px] text-[13px] text-[#101828] tabular-nums">
              {formatDateTimeVi(receivedAt)}
            </p>
          ) : (
            <p className="mt-[2px] text-[13px] italic text-[#99A1AF]">
              (đang cập nhật)
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
