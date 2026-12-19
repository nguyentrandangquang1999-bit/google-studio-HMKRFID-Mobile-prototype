import React from 'react';
import { WarehouseRouteInline } from '../../../components/shared/WarehouseRouteDisplay';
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
  resolveTransferStatusMeta,
} from '../../transfer-out/services/transferSelectors';
import { getReceiptCodeForTransfer } from '../services/receivingSelectors';

export interface InboundTransferDocumentCardProps {
  document: TransferDocument;
  warehouses: Warehouse[];
  skus: SKU[];
  onSelect: (doc: TransferDocument) => void;
}

/**
 * P2 Receiving Document Card — Harmonized with P1 TransferDocumentCard Visual Anchor
 * (Phase 08 Refinement #10 — REQ-01).
 * Preserves actual P2 receipt code (PN-xxxx), canonical status, warehouse route (Kho chuyển -> Kho nhận),
 * truthful Sender/Receiver metadata, and actual received/expected quantity & monetary semantics.
 */
export const InboundTransferDocumentCard: React.FC<
  InboundTransferDocumentCardProps
> = ({ document, warehouses, skus, onSelect }) => {
  const isRfid = document.goodsType === TransferGoodsType.RFID;
  const isCompleted = document.status === TransferStatus.COMPLETED;
  const statusMeta = resolveTransferStatusMeta(document.status);
  const receiptCode = getReceiptCodeForTransfer(document);

  const sourceWarehouseName =
    warehouses.find((w) => w.id === document.sourceWarehouseId)?.name ??
    document.sourceWarehouseId;
  const destWarehouseName =
    warehouses.find((w) => w.id === document.destinationWarehouseId)?.name ??
    document.destinationWarehouseId;

  const totals = computeTransferTotals(document, skus);
  const displaySkuCount = isRfid
    ? new Set((document.handoff?.dispatchedEpcs ?? []).map((e) => e.skuId))
        .size || totals.totalSkuCount
    : (document.handoff?.dispatchedNonRfidLines.length ??
      totals.totalSkuCount);

  // Preserve truthful P2 quantity semantics:
  // Completed receipts report actual received counts; in-transit receipts report dispatched handoff counts.
  const unitSummaryText = isRfid
    ? (() => {
        const epcCount = isCompleted
          ? (document.receipt?.recordedValidEpcs.length ?? 0)
          : (document.handoff?.dispatchedEpcs.length ??
            totals.totalValidEpcCount);
        return `${displaySkuCount} SKU · ${epcCount} EPC`;
      })()
    : (() => {
        const spCount = isCompleted
          ? (document.receipt?.nonRfidActualLines ?? []).reduce(
              (acc, l) => acc + l.actualQuantity,
              0
            )
          : (document.handoff?.dispatchedNonRfidLines ?? []).reduce(
              (acc, l) => acc + l.dispatchedQuantity,
              0
            );
        return `${displaySkuCount} SKU · ${spCount} SP`;
      })();

  const displayValue =
    document.totalValue > 0 ? document.totalValue : totals.totalValue;

  return (
    <button
      type="button"
      onClick={() => onSelect(document)}
      data-receiving-doc-id={document.id}
      data-receiving-code={receiptCode}
      data-receiving-status={document.status}
      data-unified-transfer-card="P2"
      className="w-full text-left bg-white border border-[#E5E7EB] rounded-[12px] p-[14px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-[#BEDBFF] active:bg-[#F9FAFB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] transition-colors cursor-pointer"
    >
      {/* Top Row: PN code + Goods type badge (HMK Blue/Purple) + Status badge (top-right) */}
      <div className="flex items-center justify-between gap-[8px]">
        <div className="flex items-center gap-[8px] min-w-0">
          <span className="text-[16px] font-bold leading-[22px] text-[#101828] truncate">
            {receiptCode}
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

      {/* Warehouse Route: Kho chuyển -> Kho nhận */}
      <WarehouseRouteInline
        sourceWarehouseName={sourceWarehouseName}
        destinationWarehouseName={destWarehouseName}
        className="mt-[8px]"
      />

      {/* Sender & Receiver Stacked Groups — Identical anatomy & spacing to P1 */}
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

        {/* Goods Summary Footer */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[4px] pt-[10px] border-t border-[#F3F4F6]">
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.4px] text-[#6A7282] block">
              Hàng hoá
            </span>
            <span className="mt-[2px] block text-[13px] font-medium text-[#364153] break-words">
              {unitSummaryText}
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
