import { Calendar, ChevronDown, MapPin, User, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  EMPTY_RECEIVING_FILTERS,
  ReceivingListFilters,
} from '../../../domain/models/transfer';
import { Warehouse } from '../../../domain/models/types';
import { validateReceivingFilters } from '../services/receivingSelectors';

export interface InboundTransferFilterSheetProps {
  open: boolean;
  initialFilters: ReceivingListFilters;
  warehouses: Warehouse[];
  activeWarehouseId: string;
  onClose: () => void;
  onApply: (filters: ReceivingListFilters) => void;
  onReset: () => void;
}

/**
 * P2 Receiving Filter Sheet (Section XII — Node 2458:2568).
 * Exact 6-field order:
 * 1. Người nhận
 * 2. Người chuyển
 * 3. Ngày bắt đầu nhận (= Hoàn thành phiếu chuyển) -> maps to outboundCompletedAt
 * 4. Ngày hoàn thành nhận -> maps to receivedAt
 * 5. Kho chuyển -> sourceWarehouseId
 * 6. Tiền hàng (Từ / Đến, VND)
 */
export const InboundTransferFilterSheet: React.FC<
  InboundTransferFilterSheetProps
> = ({
  open,
  initialFilters,
  warehouses,
  activeWarehouseId,
  onClose,
  onApply,
  onReset,
}) => {
  const [draft, setDraft] = useState<ReceivingListFilters>(initialFilters);
  const [errors, setErrors] = useState<
    Partial<Record<keyof ReceivingListFilters | 'priceRange', string>>
  >({});

  useEffect(() => {
    if (open) {
      setDraft({ ...initialFilters });
      setErrors({});
    }
  }, [open, initialFilters]);

  if (!open) return null;

  const sourceWarehouseOptions = warehouses.filter(
    (w) => w.id !== activeWarehouseId
  );

  const handleApply = () => {
    const check = validateReceivingFilters(draft);
    if (!check.valid) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    onApply(draft);
    onClose();
  };

  const handleReset = () => {
    setDraft({ ...EMPTY_RECEIVING_FILTERS });
    setErrors({});
    onReset();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
      role="dialog"
      aria-modal="true"
      aria-label="Bộ lọc phiếu nhận"
      data-source-node-id="2458:2568"
    >
      <div
        className="w-full max-w-[440px] max-h-[90vh] bg-white rounded-t-[20px] flex flex-col overflow-hidden shadow-[0_-8px_24px_rgba(16,24,40,0.16)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sheet Header */}
        <div className="px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-center justify-between">
          <h2 className="text-[18px] font-semibold text-[#101828]">Bộ lọc</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bộ lọc"
            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#4A5565] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable 6 Filter Fields */}
        <div className="flex-1 overflow-y-auto px-[16px] py-[16px] space-y-[14px]">
          {/* 1. Người nhận */}
          <div>
            <label className="block text-[13px] font-medium text-[#364153] mb-[6px]">
              Người nhận
            </label>
            <div className="relative">
              <User
                size={16}
                className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
              <input
                type="text"
                value={draft.receiverQuery}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    receiverQuery: e.target.value,
                  }))
                }
                placeholder="Nhập tên người nhận"
                className="w-full h-[42px] pl-[36px] pr-[34px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
              />
              <ChevronDown
                size={16}
                className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
            </div>
          </div>

          {/* 2. Người chuyển */}
          <div>
            <label className="block text-[13px] font-medium text-[#364153] mb-[6px]">
              Người chuyển
            </label>
            <div className="relative">
              <User
                size={16}
                className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
              <input
                type="text"
                value={draft.senderQuery}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, senderQuery: e.target.value }))
                }
                placeholder="Nhập tên người chuyển"
                className="w-full h-[42px] pl-[36px] pr-[34px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
              />
              <ChevronDown
                size={16}
                className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
            </div>
          </div>

          {/* 3. Ngày bắt đầu nhận (= Hoàn thành phiếu chuyển) */}
          <div>
            <label className="block text-[13px] font-medium text-[#364153] mb-[6px]">
              Ngày bắt đầu nhận (= Hoàn thành phiếu chuyển)
            </label>
            <div className="relative">
              <Calendar
                size={16}
                className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
              <input
                type="text"
                value={draft.outboundCompletedDate}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    outboundCompletedDate: e.target.value,
                  }))
                }
                placeholder="dd/mm/yyyy"
                className={`w-full h-[42px] pl-[36px] pr-[12px] rounded-[10px] border bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none ${
                  errors.outboundCompletedDate
                    ? 'border-[#E7000B] bg-[#FEF2F2]'
                    : 'border-[#D1D5DC] focus:border-[#155DFC]'
                }`}
              />
            </div>
            {errors.outboundCompletedDate && (
              <p className="mt-[4px] text-[12px] text-[#C10007]">
                {errors.outboundCompletedDate}
              </p>
            )}
          </div>

          {/* 4. Ngày hoàn thành nhận */}
          <div>
            <label className="block text-[13px] font-medium text-[#364153] mb-[6px]">
              Ngày hoàn thành nhận
            </label>
            <div className="relative">
              <Calendar
                size={16}
                className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
              <input
                type="text"
                value={draft.receivedDate}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    receivedDate: e.target.value,
                  }))
                }
                placeholder="dd/mm/yyyy"
                className={`w-full h-[42px] pl-[36px] pr-[12px] rounded-[10px] border bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none ${
                  errors.receivedDate
                    ? 'border-[#E7000B] bg-[#FEF2F2]'
                    : 'border-[#D1D5DC] focus:border-[#155DFC]'
                }`}
              />
            </div>
            {errors.receivedDate && (
              <p className="mt-[4px] text-[12px] text-[#C10007]">
                {errors.receivedDate}
              </p>
            )}
          </div>

          {/* 5. Kho chuyển (sourceWarehouseId) */}
          <div>
            <label className="block text-[13px] font-medium text-[#364153] mb-[6px]">
              Kho chuyển
            </label>
            <div className="relative">
              <MapPin
                size={16}
                className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
              <select
                value={draft.sourceWarehouseId}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    sourceWarehouseId: e.target.value,
                  }))
                }
                aria-label="Kho chuyển"
                className="w-full h-[42px] pl-[36px] pr-[34px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] appearance-none focus:outline-none focus:border-[#155DFC]"
              >
                <option value="">Nhập kho chuyển</option>
                {sourceWarehouseOptions.map((wh) => (
                  <option key={wh.id} value={wh.id}>
                    {wh.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={16}
                className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
            </div>
          </div>

          {/* 6. Tiền hàng (Từ / Đến, VND) */}
          <div>
            <label className="block text-[13px] font-medium text-[#364153] mb-[6px]">
              Tiền hàng (VND)
            </label>
            <div className="grid grid-cols-2 gap-[10px]">
              <div>
                <input
                  type="text"
                  inputMode="numeric"
                  value={draft.minValue}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, minValue: e.target.value }))
                  }
                  placeholder="Từ"
                  className={`w-full h-[42px] px-[12px] rounded-[10px] border bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none tabular-nums ${
                    errors.minValue || errors.priceRange
                      ? 'border-[#E7000B] bg-[#FEF2F2]'
                      : 'border-[#D1D5DC] focus:border-[#155DFC]'
                  }`}
                />
                {errors.minValue && (
                  <p className="mt-[4px] text-[12px] text-[#C10007]">
                    {errors.minValue}
                  </p>
                )}
              </div>
              <div>
                <input
                  type="text"
                  inputMode="numeric"
                  value={draft.maxValue}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, maxValue: e.target.value }))
                  }
                  placeholder="Đến"
                  className={`w-full h-[42px] px-[12px] rounded-[10px] border bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none tabular-nums ${
                    errors.maxValue || errors.priceRange
                      ? 'border-[#E7000B] bg-[#FEF2F2]'
                      : 'border-[#D1D5DC] focus:border-[#155DFC]'
                  }`}
                />
                {errors.maxValue && (
                  <p className="mt-[4px] text-[12px] text-[#C10007]">
                    {errors.maxValue}
                  </p>
                )}
              </div>
            </div>
            {errors.priceRange && (
              <p className="mt-[4px] text-[12px] text-[#C10007]">
                {errors.priceRange}
              </p>
            )}
          </div>
        </div>

        {/* Sticky Sheet Footer: Xóa bộ lọc & Áp dụng (46px, equal-width) */}
        <div className="px-[16px] py-[14px] border-t border-[#E5E7EB] bg-white grid grid-cols-2 gap-[12px]">
          <button
            type="button"
            onClick={handleReset}
            className="h-[46px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] font-semibold text-[#101828] hover:bg-[#F9FAFB] cursor-pointer"
          >
            Xóa bộ lọc
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="h-[46px] rounded-[10px] bg-[#155DFC] text-[14px] font-semibold text-white hover:bg-[#1447E6] cursor-pointer"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
};
