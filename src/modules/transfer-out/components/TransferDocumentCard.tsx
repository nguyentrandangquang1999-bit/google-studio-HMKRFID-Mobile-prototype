import { ArrowRight } from 'lucide-react';
import React from 'react';
import {
  TransferDocument,
  TransferGoodsType,
  TransferStatus,
} from '../../../domain/models/transfer';
import { SKU, Warehouse } from '../../../domain/models/types';
import {
  computeTransferTotals,
  formatDateTimeVi,
  formatVnd,
} from '../services/transferSelectors';

export interface TransferDocumentCardProps {
  document: TransferDocument;
  warehouses: Warehouse[];
  skus: SKU[];
  onSelect: (doc: TransferDocument) => void;
}

export const TransferDocumentCard: React.FC<TransferDocumentCardProps> = ({
  document,
  warehouses,
  skus,
  onSelect,
}) => {
  const isRfid = document.goodsType === TransferGoodsType.RFID;
  const isDraft = document.status === TransferStatus.DRAFT;
  const isCompleted = document.status === TransferStatus.COMPLETED;
  const isCancelled = document.status === TransferStatus.CANCELLED;

  const sourceWarehouseName =
    warehouses.find((w) => w.id === document.sourceWarehouseId)?.name ??
    document.sourceWarehouseId;
  const destWarehouseName =
    warehouses.find((w) => w.id === document.destinationWarehouseId)?.name ??
    document.destinationWarehouseId;

  const totals = computeTransferTotals(document, skus);
  const displayValue =
    document.totalValue > 0 ? document.totalValue : totals.totalValue;

  const goodsSummaryText = isRfid
    ? `${totals.totalSkuCount} SKU · ${totals.totalValidEpcCount + totals.totalInvalidEpcCount} EPC`
    : `${totals.totalSkuCount} SKU · ${totals.totalNonRfidQuantity} SP`;

  return (
    <button
      type="button"
      onClick={() => onSelect(document)}
      data-transfer-doc-id={document.id}
      data-transfer-status={document.status}
      className="w-full text-left bg-white border border-[#E5E7EB] rounded-[12px] p-[14px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-[#BEDBFF] active:bg-[#F9FAFB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] transition-colors cursor-pointer"
    >
      {/* Top row: Code + Goods badge + Status badge */}
      <div className="flex items-center justify-between gap-[8px]">
        <div className="flex items-center gap-[8px] min-w-0">
          <span className="text-[16px] font-bold leading-[22px] text-[#101828] truncate">
            {document.documentCode}
          </span>
          <span
            className={
              isRfid
                ? 'inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#DBEAFE] text-[#1447E6] text-[12px] font-medium shrink-0'
                : 'inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#F3E8FF] text-[#8200DB] text-[12px] font-medium shrink-0'
            }
          >
            {isRfid ? 'RFID' : 'Thường'}
          </span>
        </div>

        <span
          className={
            isCancelled
              ? 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#FEE2E2] text-[#B91C1C] text-[12px] font-medium shrink-0'
              : isDraft
                ? 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#FEF9C2] text-[#A65F00] text-[12px] font-medium shrink-0'
                : isCompleted
                  ? 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-medium shrink-0'
                  : 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#DBEAFE] text-[#1447E6] text-[12px] font-medium shrink-0'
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

      {/* Warehouse route */}
      <div className="mt-[8px] flex items-center gap-[6px] text-[13px] font-medium text-[#364153]">
        <span className="truncate">{sourceWarehouseName}</span>
        <ArrowRight size={14} className="text-[#6A7282] shrink-0" />
        <span className="truncate">{destWarehouseName}</span>
      </div>

      {/* Details grid */}
      <div className="mt-[10px] pt-[10px] border-t border-[#F3F4F6] space-y-[8px]">
        <div className="flex items-baseline justify-between gap-[8px]">
          <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-[#6A7282] shrink-0">
            Người chuyển
          </span>
          <span className="text-[13px] text-[#101828] text-right truncate">
            {document.createdByName} ·{' '}
            <span className="text-[#4A5565] tabular-nums">
              {formatDateTimeVi(
                document.outboundCompletedAt ?? document.createdAt
              )}
            </span>
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-[8px]">
          <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-[#6A7282] shrink-0">
            Người nhận
          </span>
          {document.receivedByName ? (
            <span className="text-[13px] text-[#101828] text-right truncate">
              {document.receivedByName} ·{' '}
              <span className="text-[#4A5565] tabular-nums">
                {formatDateTimeVi(document.receivedAt)}
              </span>
            </span>
          ) : (
            <span className="text-[13px] italic text-[#99A1AF] text-right">
              (đang cập nhật)
            </span>
          )}
        </div>

        <div className="flex items-baseline justify-between gap-[8px] pt-[4px] border-t border-[#F3F4F6]">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-[#6A7282] block">
              Hàng hoá
            </span>
            <span className="text-[13px] font-medium text-[#364153]">
              {goodsSummaryText}
            </span>
          </div>
          <span className="text-[15px] font-bold text-[#155DFC] tabular-nums shrink-0">
            {formatVnd(displayValue)}
          </span>
        </div>
      </div>
    </button>
  );
};
