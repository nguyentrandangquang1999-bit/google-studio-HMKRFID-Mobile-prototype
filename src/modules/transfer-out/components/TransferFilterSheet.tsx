import { Calendar, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  EMPTY_TRANSFER_FILTERS,
  TransferListFilters,
} from '../../../domain/models/transfer';
import { Warehouse } from '../../../domain/models/types';
import { validateTransferFilters } from '../services/transferSelectors';

export interface TransferFilterSheetProps {
  open: boolean;
  initialFilters: TransferListFilters;
  warehouses: Warehouse[];
  onApply: (filters: TransferListFilters) => void;
  onClear: () => void;
  onClose: () => void;
}

/**
 * Filter Sheet (204:2) — Exact 7 fields in Figma order:
 * 1. Người tạo
 * 2. Người nhận
 * 3. Ngày tạo (dd/mm/yyyy)
 * 4. Ngày hoàn thành chuyển (dd/mm/yyyy)
 * 5. Ngày hoàn thành nhận (dd/mm/yyyy)
 * 6. Kho nhận (bound to shared warehouse registry)
 * 7. Tiền hàng (Từ / Đến)
 */
export const TransferFilterSheet: React.FC<TransferFilterSheetProps> = ({
  open,
  initialFilters,
  warehouses,
  onApply,
  onClear,
  onClose,
}) => {
  const [draft, setDraft] = useState<TransferListFilters>(initialFilters);
  const [errors, setErrors] = useState<
    Partial<Record<keyof TransferListFilters | 'priceRange', string>>
  >({});

  useEffect(() => {
    if (open) {
      setDraft(initialFilters);
      setErrors({});
    }
  }, [open, initialFilters]);

  if (!open) return null;

  const updateField = <K extends keyof TransferListFilters>(
    field: K,
    value: TransferListFilters[K]
  ) => {
    setDraft((prev) => ({ ...prev, [field]: value }));
    if (errors[field] || errors.priceRange) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        if (field === 'minValue' || field === 'maxValue') {
          delete next.priceRange;
        }
        return next;
      });
    }
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateTransferFilters(draft);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    onApply(draft);
    onClose();
  };

  const handleClear = () => {
    setDraft(EMPTY_TRANSFER_FILTERS);
    setErrors({});
    onClear();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p1-filter-title"
      data-source-node-id="204:2"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center"
    >
      <div className="w-full max-w-[440px] max-h-[90vh] bg-white rounded-t-[20px] sm:rounded-[16px] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-center justify-between shrink-0">
          <h2
            id="p1-filter-title"
            className="text-[18px] font-semibold leading-[24px] text-[#101828]"
          >
            Bộ lọc
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bộ lọc"
            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#4A5565] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable 7-field form */}
        <form
          onSubmit={handleApply}
          className="flex-1 overflow-y-auto px-[16px] py-[16px] space-y-[14px]"
        >
          {/* 1. Người tạo */}
          <div>
            <label
              htmlFor="filter-creator"
              className="block text-[13px] font-medium text-[#364153] mb-[6px]"
            >
              Người tạo
            </label>
            <input
              id="filter-creator"
              type="text"
              value={draft.creatorQuery}
              onChange={(e) => updateField('creatorQuery', e.target.value)}
              placeholder="Nhập tên người tạo"
              className="w-full h-[42px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
            />
          </div>

          {/* 2. Người nhận */}
          <div>
            <label
              htmlFor="filter-receiver"
              className="block text-[13px] font-medium text-[#364153] mb-[6px]"
            >
              Người nhận
            </label>
            <input
              id="filter-receiver"
              type="text"
              value={draft.receiverQuery}
              onChange={(e) => updateField('receiverQuery', e.target.value)}
              placeholder="Nhập tên người nhận"
              className="w-full h-[42px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
            />
          </div>

          {/* 3. Ngày tạo */}
          <div>
            <label
              htmlFor="filter-created-date"
              className="block text-[13px] font-medium text-[#364153] mb-[6px]"
            >
              Ngày tạo
            </label>
            <div className="relative">
              <input
                id="filter-created-date"
                type="text"
                value={draft.createdDate}
                onChange={(e) => updateField('createdDate', e.target.value)}
                placeholder="dd/mm/yyyy"
                className="w-full h-[42px] pl-[12px] pr-[36px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
              />
              <Calendar
                size={16}
                className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
            </div>
            {errors.createdDate && (
              <p className="mt-[4px] text-[12px] text-[#C10007]">
                {errors.createdDate}
              </p>
            )}
          </div>

          {/* 4. Ngày hoàn thành chuyển */}
          <div>
            <label
              htmlFor="filter-outbound-date"
              className="block text-[13px] font-medium text-[#364153] mb-[6px]"
            >
              Ngày hoàn thành chuyển
            </label>
            <div className="relative">
              <input
                id="filter-outbound-date"
                type="text"
                value={draft.outboundCompletedDate}
                onChange={(e) =>
                  updateField('outboundCompletedDate', e.target.value)
                }
                placeholder="dd/mm/yyyy"
                className="w-full h-[42px] pl-[12px] pr-[36px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
              />
              <Calendar
                size={16}
                className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
            </div>
            {errors.outboundCompletedDate && (
              <p className="mt-[4px] text-[12px] text-[#C10007]">
                {errors.outboundCompletedDate}
              </p>
            )}
          </div>

          {/* 5. Ngày hoàn thành nhận */}
          <div>
            <label
              htmlFor="filter-received-date"
              className="block text-[13px] font-medium text-[#364153] mb-[6px]"
            >
              Ngày hoàn thành nhận
            </label>
            <div className="relative">
              <input
                id="filter-received-date"
                type="text"
                value={draft.receivedDate}
                onChange={(e) => updateField('receivedDate', e.target.value)}
                placeholder="dd/mm/yyyy"
                className="w-full h-[42px] pl-[12px] pr-[36px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
              />
              <Calendar
                size={16}
                className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              />
            </div>
            {errors.receivedDate && (
              <p className="mt-[4px] text-[12px] text-[#C10007]">
                {errors.receivedDate}
              </p>
            )}
          </div>

          {/* 6. Kho nhận */}
          <div>
            <label
              htmlFor="filter-dest-warehouse"
              className="block text-[13px] font-medium text-[#364153] mb-[6px]"
            >
              Kho nhận
            </label>
            <select
              id="filter-dest-warehouse"
              value={draft.destinationWarehouseId}
              onChange={(e) =>
                updateField('destinationWarehouseId', e.target.value)
              }
              className="w-full h-[42px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
            >
              <option value="">Tất cả kho nhận</option>
              {warehouses.map((wh) => (
                <option key={wh.id} value={wh.id}>
                  {wh.name} ({wh.code})
                </option>
              ))}
            </select>
          </div>

          {/* 7. Tiền hàng */}
          <div>
            <span className="block text-[13px] font-medium text-[#364153] mb-[6px]">
              Tiền hàng (₫)
            </span>
            <div className="grid grid-cols-2 gap-[10px]">
              <div>
                <input
                  id="filter-min-value"
                  type="text"
                  inputMode="numeric"
                  value={draft.minValue}
                  onChange={(e) => updateField('minValue', e.target.value)}
                  placeholder="Từ"
                  aria-label="Tiền hàng từ"
                  className="w-full h-[42px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
                />
                {errors.minValue && (
                  <p className="mt-[4px] text-[12px] text-[#C10007]">
                    {errors.minValue}
                  </p>
                )}
              </div>
              <div>
                <input
                  id="filter-max-value"
                  type="text"
                  inputMode="numeric"
                  value={draft.maxValue}
                  onChange={(e) => updateField('maxValue', e.target.value)}
                  placeholder="Đến"
                  aria-label="Tiền hàng đến"
                  className="w-full h-[42px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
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

          {/* Actions */}
          <div className="pt-[8px] grid grid-cols-2 gap-[10px]">
            <button
              type="button"
              onClick={handleClear}
              className="h-[44px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold hover:bg-[#F9FAFB] cursor-pointer"
            >
              Xóa bộ lọc
            </button>
            <button
              type="submit"
              className="h-[44px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold hover:bg-[#1447E6] cursor-pointer"
            >
              Áp dụng
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
