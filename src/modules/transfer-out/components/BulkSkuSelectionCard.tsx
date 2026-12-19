import { AlertCircle, Check, Minus, Plus } from 'lucide-react';
import React from 'react';
import {
  BulkNonRfidCatalogEntry,
  BulkSkuItemValidation,
} from '../services/nonRfidBulkSelectionService';
import { formatVnd } from '../services/transferSelectors';

export interface BulkSkuSelectionCardProps {
  entry: BulkNonRfidCatalogEntry;
  selected: boolean;
  rawQuantity: string;
  validation?: BulkSkuItemValidation;
  onToggleSelect: (entry: BulkNonRfidCatalogEntry) => void;
  onChangeQuantity: (skuId: string, rawValue: string) => void;
  disabled?: boolean;
}

/**
 * Reusable HMK Multi-select SKU Card with Inline Quantity Editing
 * (Phase 08 Refinement #08 REQ-01 & REQ-02).
 *
 * - Unselected card stays compact (checkbox, SKU code, stock badge, name, unit price,
 *   optional "Đã thêm: X SP" metadata).
 * - Selected card keeps existing HMK blue border + light-blue background and expands
 *   an independent inline quantity stepper (`-`, direct numeric input, `+`) with live
 *   contextual validation and zero silent clamping.
 */
export const BulkSkuSelectionCard: React.FC<BulkSkuSelectionCardProps> = ({
  entry,
  selected,
  rawQuantity,
  validation,
  onToggleSelect,
  onChangeQuantity,
  disabled = false,
}) => {
  const {
    sku,
    physicalAvailableStock,
    existingQuantity,
    remainingSelectableStock,
    selectable,
    unavailableReason,
  } = entry;

  const isCheckboxDisabled = disabled || (!selected && !selectable);
  const hasError = selected && Boolean(validation && !validation.valid);

  // Derive numeric value strictly for stepper button disable states without mutating rawQuantity
  const trimmed = rawQuantity.trim();
  const isStrictInteger = /^\d+$/.test(trimmed);
  const parsedNumeric = isStrictInteger ? Number(trimmed) : null;

  const canDecrement =
    !disabled &&
    selectable &&
    parsedNumeric !== null &&
    Number.isSafeInteger(parsedNumeric) &&
    parsedNumeric > 1;

  const canIncrement =
    !disabled &&
    selectable &&
    (parsedNumeric === null ||
      (Number.isSafeInteger(parsedNumeric) &&
        parsedNumeric < remainingSelectableStock));

  const handleDecrement = () => {
    if (!canDecrement || parsedNumeric === null) return;
    onChangeQuantity(sku.id, String(parsedNumeric - 1));
  };

  const handleIncrement = () => {
    if (!selectable || disabled) return;
    if (parsedNumeric === null || parsedNumeric < 1) {
      onChangeQuantity(sku.id, '1');
      return;
    }
    if (parsedNumeric < remainingSelectableStock) {
      onChangeQuantity(sku.id, String(parsedNumeric + 1));
    }
  };

  const stockBadgeText =
    existingQuantity > 0
      ? `Tồn khả dụng: ${remainingSelectableStock}`
      : `Tồn: ${physicalAvailableStock}`;

  const stockBadgeTone = !selectable
    ? 'text-[#6A7282] bg-[#F3F4F6]'
    : 'text-[#008236] bg-[#DCFCE7]';

  const cardSurfaceClass = hasError
    ? 'bg-[#FEF2F2]/60 border-[#E7000B] shadow-sm'
    : selected
      ? 'bg-[#EFF6FF] border-[#155DFC] shadow-sm'
      : !selectable
        ? 'bg-[#F9FAFB] border-[#E5E7EB] opacity-80'
        : 'bg-white border-[#E5E7EB] hover:border-[#BEDBFF]';

  const quantityInputId = `bulk-sku-qty-${sku.id}`;

  return (
    <div
      data-bulk-sku-card={sku.id}
      data-bulk-sku-selected={selected ? 'true' : 'false'}
      data-bulk-sku-selectable={selectable ? 'true' : 'false'}
      className={`w-full rounded-[12px] border transition-colors ${cardSurfaceClass}`}
    >
      {/* Top interactive selection row (header toggle — never nests inputs inside button) */}
      <button
        type="button"
        role="checkbox"
        aria-checked={selected}
        aria-disabled={isCheckboxDisabled}
        disabled={isCheckboxDisabled}
        onClick={() => onToggleSelect(entry)}
        className={`w-full text-left p-[14px] flex items-start gap-[10px] rounded-[12px] ${
          isCheckboxDisabled ? 'cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        {/* Accessible HMK Checkbox visual */}
        <span
          aria-hidden="true"
          className={`mt-[1px] w-[20px] h-[20px] rounded-[6px] border-2 flex items-center justify-center shrink-0 transition-colors ${
            selected
              ? hasError
                ? 'bg-[#E7000B] border-[#E7000B] text-white'
                : 'bg-[#155DFC] border-[#155DFC] text-white'
              : !selectable
                ? 'bg-[#F3F4F6] border-[#D1D5DC]'
                : 'bg-white border-[#99A1AF]'
          }`}
        >
          {selected && <Check size={13} strokeWidth={3} />}
        </span>

        {/* Product identity, stock badge, unit price, and existing-in-transfer metadata */}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-[8px]">
            <span className="text-[15px] font-semibold leading-[20px] text-[#101828] break-words min-w-0">
              {sku.code}
            </span>
            <span
              className={`text-[12px] font-medium px-[8px] py-[2px] rounded-full shrink-0 tabular-nums whitespace-nowrap ${stockBadgeTone}`}
            >
              {stockBadgeText}
            </span>
          </div>

          <p className="mt-[3px] text-[13px] leading-[18px] text-[#4A5565] break-words">
            {sku.name}
          </p>

          <div className="mt-[8px] flex flex-wrap items-center justify-between gap-x-[8px] gap-y-[4px] text-[12px]">
            <span className="font-medium text-[#155DFC] tabular-nums whitespace-nowrap">
              {formatVnd(sku.unitValue ?? 0)} / SP
            </span>
            {existingQuantity > 0 && (
              <span
                data-bulk-sku-existing-qty={existingQuantity}
                className="px-[8px] py-[2px] rounded-full bg-[#DBEAFE] text-[#1447E6] font-semibold tabular-nums whitespace-nowrap"
              >
                Đã thêm: {existingQuantity} SP
              </span>
            )}
          </div>

          {!selectable && unavailableReason && (
            <p className="mt-[6px] text-[12px] font-medium text-[#6A7282]">
              {unavailableReason}
            </p>
          )}
        </div>
      </button>

      {/* Inline Quantity Editing section — expanded ONLY when selected */}
      {selected && (
        <div
          data-bulk-sku-inline-editor={sku.id}
          className={`px-[14px] pb-[14px] pt-[10px] border-t ${
            hasError ? 'border-[#FFC9C9]' : 'border-[#BEDBFF]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-[10px]">
            <div className="min-w-0">
              <label
                htmlFor={quantityInputId}
                className="block text-[13px] font-semibold text-[#101828]"
              >
                {existingQuantity > 0 ? 'SL thêm' : 'SL chuyển'}
              </label>
              <span className="block text-[12px] text-[#6A7282] tabular-nums">
                Tối đa: {remainingSelectableStock}
              </span>
            </div>

            <div className="flex items-center gap-[8px] shrink-0">
              <button
                type="button"
                onClick={handleDecrement}
                disabled={!canDecrement}
                aria-label={`Giảm số lượng ${sku.code}`}
                className="w-[40px] h-[40px] rounded-[10px] border border-[#D1D5DC] bg-white flex items-center justify-center text-[#101828] hover:bg-[#F9FAFB] active:bg-[#F3F4F6] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <Minus size={16} />
              </button>

              <input
                id={quantityInputId}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={rawQuantity}
                disabled={disabled}
                aria-label={`Số lượng cho ${sku.code}`}
                aria-invalid={hasError}
                onChange={(e) => onChangeQuantity(sku.id, e.target.value)}
                onFocus={(e) => {
                  // Keep active inline input smoothly visible above mobile keyboard
                  e.currentTarget.scrollIntoView?.({
                    block: 'nearest',
                    behavior: 'smooth',
                  });
                }}
                className={`w-[72px] h-[40px] px-[8px] rounded-[10px] border bg-white text-center text-[15px] font-semibold text-[#101828] tabular-nums focus:outline-none focus:ring-2 ${
                  hasError
                    ? 'border-[#E7000B] focus:border-[#E7000B] focus:ring-[#E7000B]/20'
                    : 'border-[#D1D5DC] focus:border-[#155DFC] focus:ring-[#155DFC]/25'
                }`}
              />

              <button
                type="button"
                onClick={handleIncrement}
                disabled={!canIncrement}
                aria-label={`Tăng số lượng ${sku.code}`}
                className="w-[40px] h-[40px] rounded-[10px] border border-[#D1D5DC] bg-white flex items-center justify-center text-[#101828] hover:bg-[#F9FAFB] active:bg-[#F3F4F6] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <Plus size={16} />
              </button>
            </div>
          </div>

          {hasError && validation?.errorMessage && (
            <div
              role="alert"
              className="mt-[8px] flex items-start gap-[6px] text-[12px] font-medium text-[#C10007]"
            >
              <AlertCircle size={14} className="shrink-0 mt-[1px]" />
              <span className="break-words">{validation.errorMessage}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
