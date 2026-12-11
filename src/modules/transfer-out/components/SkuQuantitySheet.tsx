import { Minus, Plus, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { SKU } from '../../../domain/models/types';
import { validateNonRfidQuantity } from '../services/transferOutboundService';

export interface SkuQuantitySheetProps {
  sku: SKU;
  availableStock: number;
  initialQuantity: number;
  onCancel: () => void;
  onConfirm: (quantity: number) => void;
}

/**
 * Quantity Entry Bottom Panel (192:1615 / 192:1710) for Non-RFID SKU selection.
 */
export const SkuQuantitySheet: React.FC<SkuQuantitySheetProps> = ({
  sku,
  availableStock,
  initialQuantity,
  onCancel,
  onConfirm,
}) => {
  const [rawValue, setRawValue] = useState<string>(
    String(Math.min(Math.max(1, initialQuantity), Math.max(1, availableStock)))
  );

  useEffect(() => {
    setRawValue(
      String(
        Math.min(Math.max(1, initialQuantity), Math.max(1, availableStock))
      )
    );
  }, [sku.id, initialQuantity, availableStock]);

  const validation = validateNonRfidQuantity(rawValue, availableStock);
  const currentNumeric = validation.parsedQuantity ?? 0;

  const handleDecrement = () => {
    if (currentNumeric > 1) {
      setRawValue(String(currentNumeric - 1));
    } else {
      setRawValue('1');
    }
  };

  const handleIncrement = () => {
    if (currentNumeric < availableStock) {
      setRawValue(String(currentNumeric + 1));
    } else {
      setRawValue(String(availableStock));
    }
  };

  const handleConfirm = () => {
    const check = validateNonRfidQuantity(rawValue, availableStock);
    if (!check.valid || !check.parsedQuantity) {
      return;
    }
    onConfirm(check.parsedQuantity);
  };

  return (
    <div
      data-source-node-id="192:1666"
      className="sticky bottom-0 z-30 bg-white border-t border-[#E5E7EB] shadow-[0_-6px_20px_rgba(16,24,40,0.08)] px-[16px] py-[16px] space-y-[12px]"
    >
      <div className="flex items-start justify-between gap-[8px]">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-[#101828] truncate">
            {sku.code} đã chọn
          </p>
          <p className="text-[13px] text-[#4A5565] truncate">{sku.name}</p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Bỏ chọn SKU"
          className="w-[32px] h-[32px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer shrink-0"
        >
          <X size={18} />
        </button>
      </div>

      <div>
        <div className="flex items-center justify-between mb-[6px]">
          <label
            htmlFor="sku-quantity-input"
            className="text-[13px] font-medium text-[#364153]"
          >
            Số lượng
          </label>
          <span className="text-[12px] text-[#6A7282] tabular-nums">
            Tối đa: {availableStock} sản phẩm
          </span>
        </div>

        <div className="flex items-center gap-[10px]">
          <button
            type="button"
            onClick={handleDecrement}
            disabled={currentNumeric <= 1}
            aria-label="Giảm số lượng"
            className="w-[42px] h-[42px] rounded-[10px] border border-[#D1D5DC] bg-white flex items-center justify-center text-[#101828] hover:bg-[#F9FAFB] disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Minus size={18} />
          </button>

          <input
            id="sku-quantity-input"
            type="text"
            inputMode="numeric"
            value={rawValue}
            onChange={(e) => setRawValue(e.target.value)}
            className="flex-1 h-[42px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-center text-[16px] font-semibold text-[#101828] tabular-nums focus:outline-none focus:border-[#155DFC]"
          />

          <button
            type="button"
            onClick={handleIncrement}
            disabled={currentNumeric >= availableStock}
            aria-label="Tăng số lượng"
            className="w-[42px] h-[42px] rounded-[10px] border border-[#D1D5DC] bg-white flex items-center justify-center text-[#101828] hover:bg-[#F9FAFB] disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Plus size={18} />
          </button>
        </div>

        {!validation.valid && validation.errorMessage && (
          <p className="mt-[6px] text-[12px] font-medium text-[#C10007]">
            {validation.errorMessage}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-[10px] pt-[4px]">
        <button
          type="button"
          onClick={onCancel}
          className="h-[44px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold hover:bg-[#F9FAFB] cursor-pointer"
        >
          Hủy
        </button>
        <button
          type="button"
          disabled={!validation.valid}
          onClick={handleConfirm}
          className="h-[44px] rounded-[10px] bg-[#101828] text-white text-[14px] font-semibold hover:bg-[#1E2939] disabled:bg-[#D1D5DC] disabled:text-[#6A7282] disabled:cursor-not-allowed cursor-pointer transition-colors"
        >
          Xác nhận
        </button>
      </div>
    </div>
  );
};
