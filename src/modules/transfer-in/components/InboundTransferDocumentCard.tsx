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
} from '../../transfer-out/services/transferSelectors';
import { getReceiptCodeForTransfer } from '../services/receivingSelectors';

export interface InboundTransferDocumentCardProps {
  document: TransferDocument;
  warehouses: Warehouse[];
  skus: SKU[];
  onSelect: (doc: TransferDocument) => void;
}

/**
 * P2 Receiving Document Card (Section XI — Nodes 2458:655, 2458:2209, 2458:2358).
 * Three structured sections: NGƯỜI CHUYỂN, NGƯỜI NHẬN, HÀNG HOÁ.
 * Dynamically derives PN code, SKU count, and VND valuation from actual P1 handoff.
 */
export const InboundTransferDocumentCard: React.FC<
  InboundTransferDocumentCardProps
> = ({ document, warehouses, skus, onSelect }) => {
  const isRfid = document.goodsType === TransferGoodsType.RFID;
  const isCompleted = document.status === TransferStatus.COMPLETED;
  const receiptCode = getReceiptCodeForTransfer(document);

  const sourceWarehouseName =
    warehouses.find((w) => w.id === document.sourceWarehouseId)?.name ??
    document.sourceWarehouseId;
  const destWarehouseName =
    warehouses.find((w) => w.id === document.destinationWarehouseId)?.name ??
    document.destinationWarehouseId;

  const totals = computeTransferTotals(document, skus);
  const displaySkuCount = isRfid
    ? new Set((document.handoff?.dispatchedEpcs ?? []).map((e) => e.skuId)).size ||
      totals.totalSkuCount
    : (document.handoff?.dispatchedNonRfidLines.length ?? totals.totalSkuCount);
  const displayValue =
    document.totalValue > 0 ? document.totalValue : totals.totalValue;

  return (
    <button
      type="button"
      onClick={() => onSelect(document)}
      data-receiving-doc-id={document.id}
      data-receiving-code={receiptCode}
      data-receiving-status={document.status}
      className="w-full text-left bg-white border border-[#E5E7EB] rounded-[10px] p-[16px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-[#BEDBFF] active:bg-[#F9FAFB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] transition-colors cursor-pointer"
    >
      {/* Top Row: PN code + Goods type badge + Status badge */}
      <div className="flex items-center justify-between gap-[8px]">
        <div className="flex items-center gap-[8px] min-w-0">
          <span className="text-[16px] font-bold leading-[22px] text-[#101828] truncate">
            {receiptCode}
          </span>
          <span
            className={
              isRfid
                ? 'inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#EFF6FF] text-[#155DFC] text-[12px] font-medium shrink-0'
                : 'inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#F3F4F6] text-[#364153] text-[12px] font-medium shrink-0'
            }
          >
            {isRfid ? 'RFID' : 'Thường'}
          </span>
        </div>

        <span
          className={
            isCompleted
              ? 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-medium shrink-0'
              : 'inline-flex items-center px-[10px] py-[2px] rounded-full bg-[#DBEAFE] text-[#155DFC] text-[12px] font-medium shrink-0'
          }
        >
          {isCompleted ? 'Hoàn thành' : 'Đang đi'}
        </span>
      </div>

      {/* Section 1: NGƯỜI CHUYỂN */}
      <div className="mt-[12px] pt-[12px] border-t border-[#E5E7EB] space-y-[8px]">
        <p className="text-[11px] font-semibold tracking-[0.4px] text-[#6A7282]">
          NGƯỜI CHUYỂN
        </p>
        <div className="grid grid-cols-2 gap-x-[12px] gap-y-[6px]">
          <div className="min-w-0">
            <p className="text-[12px] text-[#6A7282]">Người tạo</p>
            <p className="mt-[2px] text-[13px] font-medium text-[#101828] truncate">
              {document.createdByName}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[12px] text-[#6A7282]">Ngày tạo</p>
            <p className="mt-[2px] text-[13px] text-[#101828] tabular-nums">
              {formatDateTimeVi(document.createdAt)}
            </p>
          </div>
        </div>
        <div>
          <p className="text-[12px] text-[#6A7282]">Kho chuyển</p>
          <p className="mt-[2px] text-[13px] font-medium text-[#101828] truncate">
            {sourceWarehouseName}
          </p>
        </div>
      </div>

      {/* Section 2: NGƯỜI NHẬN */}
      <div className="mt-[12px] pt-[12px] border-t border-[#E5E7EB] space-y-[8px]">
        <p className="text-[11px] font-semibold tracking-[0.4px] text-[#6A7282]">
          NGƯỜI NHẬN
        </p>
        <div className="grid grid-cols-2 gap-x-[12px] gap-y-[6px]">
          <div className="min-w-0">
            <p className="text-[12px] text-[#6A7282]">Người nhận</p>
            {document.receivedByName ? (
              <p className="mt-[2px] text-[13px] font-medium text-[#101828] truncate">
                {document.receivedByName}
              </p>
            ) : (
              <p className="mt-[2px] text-[13px] italic text-[#99A1AF]">
                (đang cập nhật)
              </p>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-[12px] text-[#6A7282]">Ngày nhận</p>
            {document.receivedAt ? (
              <p className="mt-[2px] text-[13px] text-[#101828] tabular-nums">
                {formatDateTimeVi(document.receivedAt)}
              </p>
            ) : (
              <p className="mt-[2px] text-[13px] italic text-[#99A1AF]">
                (đang cập nhật)
              </p>
            )}
          </div>
        </div>
        <div>
          <p className="text-[12px] text-[#6A7282]">Kho nhận</p>
          <p className="mt-[2px] text-[13px] font-medium text-[#101828] truncate">
            {destWarehouseName}
          </p>
        </div>
      </div>

      {/* Section 3: HÀNG HOÁ */}
      <div className="mt-[12px] pt-[12px] border-t border-[#E5E7EB] space-y-[6px]">
        <p className="text-[11px] font-semibold tracking-[0.4px] text-[#6A7282]">
          HÀNG HOÁ
        </p>
        <div className="grid grid-cols-2 gap-x-[12px] items-baseline">
          <div>
            <p className="text-[12px] text-[#6A7282]">Tổng số SKU</p>
            <p className="mt-[2px] text-[14px] font-semibold text-[#101828] tabular-nums">
              {displaySkuCount} SKU
            </p>
          </div>
          <div>
            <p className="text-[12px] text-[#6A7282]">Tổng tiền hàng</p>
            <p className="mt-[2px] text-[14px] font-bold text-[#155DFC] tabular-nums">
              {formatVnd(displayValue)}
            </p>
          </div>
        </div>
      </div>
    </button>
  );
};
