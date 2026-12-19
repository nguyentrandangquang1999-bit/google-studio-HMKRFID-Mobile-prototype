import React from 'react';
import { WarehouseRouteInline } from '../../../components/shared/WarehouseRouteDisplay';
import {
  TransferDocument,
  TransferGoodsType,
} from '../../../domain/models/transfer';
import { SKU, Warehouse } from '../../../domain/models/types';
import {
  computeTransferTotals,
  formatDateTimeVi,
  formatVnd,
  resolveTransferStatusMeta,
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
  const statusMeta = resolveTransferStatusMeta(document.status);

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
      data-unified-transfer-card="P1"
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
          className={`inline-flex items-center px-[10px] py-[2px] rounded-full text-[12px] font-medium shrink-0 ${statusMeta.badgeClass}`}
        >
          {statusMeta.label}
        </span>
      </div>

      {/* Warehouse route */}
      <WarehouseRouteInline
        sourceWarehouseName={sourceWarehouseName}
        destinationWarehouseName={destWarehouseName}
        className="mt-[8px]"
      />

      {/* Sender & Receiver Stacked Groups — Phase 08 Refinement #10 REQ-01 clear separation */}
      <div
        data-transfer-card-stacked-users="true"
        className="mt-[12px] pt-[12px] border-t border-[#F3F4F6] space-y-[14px]"
      >
        <div
          data-transfer-party-block="sender"
          className="flex flex-col gap-[4px] min-w-0"
        >
          <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-[#6A7282]">
            Người chuyển
          </span>
          <span className="text-[13px] font-medium leading-[18px] text-[#101828] break-words [overflow-wrap:anywhere]">
            {document.createdByName}
          </span>
          <span className="text-[12px] leading-[16px] text-[#6A7282] tabular-nums">
            {formatDateTimeVi(
              document.outboundCompletedAt ?? document.createdAt
            )}
          </span>
        </div>

        <div
          data-transfer-party-block="receiver"
          className="flex flex-col gap-[4px] min-w-0 pt-[12px] border-t border-[#F3F4F6]"
        >
          <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-[#6A7282]">
            Người nhận
          </span>
          {document.receivedByName ? (
            <>
              <span className="text-[13px] font-medium leading-[18px] text-[#101828] break-words [overflow-wrap:anywhere]">
                {document.receivedByName}
              </span>
              {document.receivedAt && (
                <span className="text-[12px] leading-[16px] text-[#6A7282] tabular-nums">
                  {formatDateTimeVi(document.receivedAt)}
                </span>
              )}
            </>
          ) : (
            <span className="text-[13px] leading-[18px] italic text-[#99A1AF]">
              (đang cập nhật)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[4px] pt-[10px] border-t border-[#F3F4F6]">
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-[#6A7282] block">
              Hàng hoá
            </span>
            <span className="mt-[2px] block text-[13px] font-medium text-[#364153] break-words">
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
