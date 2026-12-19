/**
 * Phase 08 — Refinement #05: Unified P10 Document List Card Primitives
 * Visual Anchor: Receiving Note Card ("Danh sách Nhập hàng").
 *
 * Enforces one coherent 4-layer Document Card Anatomy across:
 * - Danh sách Nhập hàng (SupplierReceivingListScreen)
 * - Phiếu đóng gói (PackingListScreen via PackingListCard)
 * - Chọn PL Tạo phiếu (PackingListSelectionScreen via PackingListCard)
 *
 * Strictly presentation-only: each document type retains its own data source,
 * fields, status mapping, quantity/valuation selectors, and navigation handler.
 */

import { ChevronRight } from 'lucide-react';
import React from 'react';

export interface P10DocumentListCardProps {
  documentCode: string;
  statusBadge: React.ReactNode;
  contextRow: React.ReactNode;
  leftMetaLabel: string;
  leftMetaValue: React.ReactNode;
  leftMetaValueClassName?: string;
  rightMetaLabel: string;
  rightMetaValue: React.ReactNode;
  rightMetaValueClassName?: string;
  quantityLabel: string;
  quantityValue: React.ReactNode;
  onClick: () => void;
  cardKind: 'receiving-note' | 'packing-list';
  extraDataAttributes?: Record<string, string>;
}

export const P10DocumentListCard: React.FC<P10DocumentListCardProps> = ({
  documentCode,
  statusBadge,
  contextRow,
  leftMetaLabel,
  leftMetaValue,
  leftMetaValueClassName = 'text-[#101828]',
  rightMetaLabel,
  rightMetaValue,
  rightMetaValueClassName = 'text-[#101828]',
  quantityLabel,
  quantityValue,
  onClick,
  cardKind,
  extraDataAttributes,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      data-p10-unified-doc-card="true"
      data-doc-card-kind={cardKind}
      {...extraDataAttributes}
      className="w-full text-left rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] shadow-[0_1px_2px_rgba(16,24,40,0.05)] hover:border-[#155DFC] active:bg-[#F9FAFB] transition-colors cursor-pointer space-y-[10px]"
    >
      {/* LAYER 1 & 2: Document Identity + Top-Right Status Badge & Chevron, followed by Context Row */}
      <div>
        <div
          data-doc-card-header="true"
          className="flex items-center justify-between gap-[8px]"
        >
          <span className="min-w-0 truncate text-[15px] leading-[22px] font-semibold text-[#101828]">
            {documentCode}
          </span>
          <div
            data-doc-card-status-group="true"
            className="flex items-center gap-[6px] shrink-0"
          >
            {statusBadge}
            <ChevronRight
              size={18}
              className="text-[#99A1AF] shrink-0"
              aria-hidden="true"
            />
          </div>
        </div>

        <div data-doc-card-context="true" className="mt-[4px] min-w-0">
          {contextRow}
        </div>
      </div>

      {/* LAYER 3: Two-Column Metadata Grid (Labels above Values, Subtle Divider) */}
      <div
        data-doc-card-metadata-grid="true"
        className="grid grid-cols-2 gap-[8px] pt-[8px] border-t border-[#F3F4F6] text-[12px]"
      >
        <div className="min-w-0">
          <span className="text-[#6A7282] block truncate">{leftMetaLabel}</span>
          <span
            className={`mt-[2px] block font-medium tabular-nums truncate ${leftMetaValueClassName}`}
          >
            {leftMetaValue}
          </span>
        </div>
        <div className="min-w-0 text-right">
          <span className="text-[#6A7282] block truncate">
            {rightMetaLabel}
          </span>
          <span
            className={`mt-[2px] block font-semibold tabular-nums truncate ${rightMetaValueClassName}`}
          >
            {rightMetaValue}
          </span>
        </div>
      </div>

      {/* LAYER 4: Quantity Summary Block */}
      <div
        data-doc-card-quantity-summary="true"
        className="flex items-center justify-between gap-[8px] rounded-[8px] bg-[#F9FAFB] px-[10px] py-[7px] text-[12px]"
      >
        <span className="text-[#4A5565] shrink-0">{quantityLabel}</span>
        <span className="font-semibold text-[#101828] tabular-nums text-right">
          {quantityValue}
        </span>
      </div>
    </button>
  );
};
