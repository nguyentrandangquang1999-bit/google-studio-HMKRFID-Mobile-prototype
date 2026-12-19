/**
 * Phase 08 — Refinement #05: Shared Packing List Card Component
 * (Supersedes Phase 08 Refinement #01.1 compact card layout per Human BA Unified Document Card Standard.)
 *
 * Used identically by:
 * - Phiếu đóng gói (`PackingListScreen.tsx`, `/packing-lists`)
 * - Chọn PL Tạo phiếu (`PackingListSelectionScreen.tsx`, `/receiving-documents/select-packing-list`)
 *
 * Unified 4-Layer Document Card Anatomy (anchored on Danh sách Nhập hàng):
 * - Layer 1: PL Code (top-left) + Actual PL Status Badge & Chevron (top-right)
 * - Layer 2: Supplier Name (no invented RFID/Thường badge)
 * - Layer 3: Two-column Metadata Grid with subtle top divider:
 *     Left: Ngày tạo (`HH:mm DD/MM/YYYY` when timestamp exists; `DD/MM/YYYY` for date-only; never fabricated)
 *     Right: SL Phiếu Nhập (`{00} phiếu` — counts committed COMPLETED receipts only)
 * - Layer 4: Quantity Summary Block (`Tổng SL SP` -> `{received} / {expected}` + optional excess)
 */

import React from 'react';
import { PackingListDocument } from '../../../domain/models/packingReceiving';
import {
  formatIsoDateShort,
  PackingListSummary,
} from '../services/packingListReadModel';
import { P10DocumentListCard } from './P10DocumentListCard';
import { PackingListStatusBadge } from './PackingReceivingBadges';

/**
 * Formats a Packing List creation timestamp for card presentation:
 * - When an explicit time component exists (e.g. ISO timestamp with `T` or `HH:mm`),
 *   outputs `HH:mm DD/MM/YYYY` from the actual stored timestamp.
 * - When only a calendar date exists (e.g. `YYYY-MM-DD`), outputs `DD/MM/YYYY`
 *   without fabricating any time.
 */
export function formatPackingListCreatedAt(
  isoOrDateString: string | null | undefined,
  emptyPlaceholder = '-'
): string {
  if (!isoOrDateString || typeof isoOrDateString !== 'string') {
    return emptyPlaceholder;
  }
  const trimmed = isoOrDateString.trim();
  if (!trimmed) return emptyPlaceholder;

  const hasExplicitTime = /[T ]\d{1,2}:\d{2}/.test(trimmed);
  if (!hasExplicitTime) {
    return formatIsoDateShort(trimmed, emptyPlaceholder);
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return formatIsoDateShort(trimmed, emptyPlaceholder);
  }

  const hh = String(parsed.getHours()).padStart(2, '0');
  const min = String(parsed.getMinutes()).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const yyyy = parsed.getFullYear();
  return `${hh}:${min} ${dd}/${mm}/${yyyy}`;
}

/**
 * Presentation-only zero-padding for SL Phiếu Nhập (e.g. 0 -> "00", 1 -> "01", 12 -> "12").
 */
export function formatReceiptCountPadded(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  return String(safe).padStart(2, '0');
}

export interface PackingListCardProps {
  packingList: PackingListDocument;
  summary: PackingListSummary;
  onClick: () => void;
}

export const PackingListCard: React.FC<PackingListCardProps> = ({
  packingList,
  summary,
  onClick,
}) => {
  const createdAtDisplay = formatPackingListCreatedAt(packingList.createdAt);
  const receiptCountDisplay = formatReceiptCountPadded(
    summary.completedReceiptCount
  );

  return (
    <P10DocumentListCard
      cardKind="packing-list"
      onClick={onClick}
      documentCode={packingList.documentCode}
      statusBadge={<PackingListStatusBadge status={packingList.status} />}
      contextRow={
        <p className="text-[12px] leading-[18px] text-[#4A5565] break-words">
          {packingList.supplierName || '-'}
        </p>
      }
      leftMetaLabel="Ngày tạo"
      leftMetaValue={createdAtDisplay}
      rightMetaLabel="SL Phiếu Nhập"
      rightMetaValue={`${receiptCountDisplay} phiếu`}
      quantityLabel="Tổng SL SP"
      quantityValue={
        <>
          {summary.receivedTotal} / {summary.expectedTotal}
          {summary.excessTotal > 0 && (
            <span className="ml-[4px] text-[#CA3500]">
              (Dư: +{summary.excessTotal})
            </span>
          )}
        </>
      }
      extraDataAttributes={{
        'data-packing-list-card': 'true',
        'data-packing-list-code': packingList.documentCode,
      }}
    />
  );
};
