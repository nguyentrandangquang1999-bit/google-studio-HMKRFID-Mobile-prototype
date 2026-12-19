import { X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  buildWarehouseScopeLocationId,
  EMPTY_STOCKTAKE_FILTERS,
  StocktakeFilterCriteria,
  StocktakeStatus,
} from '../../../domain/models/stocktake';
import { SharedDomainDataset } from '../../../domain/models/types';
import {
  getRoomsForWarehouse,
  getSelectableLeafBinsForWarehouse,
  getShelvesForRoom,
} from '../../location-transfer/services/locationHierarchyService';
import { validateStocktakeFilterDateRange } from '../services/stocktakeSelectors';

interface StocktakeFilterSheetProps {
  open: boolean;
  activeWarehouseId: string;
  dataset: SharedDomainDataset;
  initialFilters: StocktakeFilterCriteria;
  onApply: (filters: StocktakeFilterCriteria) => void;
  onClear: () => void;
  onClose: () => void;
}

/**
 * Minimal usable P5 Filter Sheet (Section XIII — IMPLEMENTATION_PROPOSAL).
 * Fields: Ngày tạo từ, Ngày tạo đến, Trạng thái, Vị trí cần kiểm (strictly scoped to active warehouse).
 */
export const StocktakeFilterSheet: React.FC<StocktakeFilterSheetProps> = ({
  open,
  activeWarehouseId,
  dataset,
  initialFilters,
  onApply,
  onClear,
  onClose,
}) => {
  const [draft, setDraft] = useState<StocktakeFilterCriteria>(initialFilters);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(initialFilters);
      setValidationError(null);
    }
  }, [open, initialFilters]);

  const selectableScopes = useMemo(() => {
    const items: Array<{ id: string; label: string }> = [];
    const activeWh = dataset.warehouses.find((w) => w.id === activeWarehouseId);
    if (activeWh) {
      items.push({
        id: buildWarehouseScopeLocationId(activeWh.id),
        label: `[Kho] ${activeWh.name}`,
      });
    }
    const rooms = getRoomsForWarehouse(dataset, activeWarehouseId);
    for (const room of rooms) {
      items.push({
        id: room.id,
        label: `[Phòng] ${activeWh ? `${activeWh.name} > ` : ''}${room.name}`,
      });
      const shelves = getShelvesForRoom(dataset, activeWarehouseId, room.id);
      for (const shelf of shelves) {
        items.push({
          id: shelf.id,
          label: `[Kệ] ${activeWh ? `${activeWh.name} > ` : ''}${room.name} > ${shelf.name}`,
        });
      }
    }
    const bins = getSelectableLeafBinsForWarehouse(dataset, activeWarehouseId);
    for (const { location, hierarchy } of bins) {
      items.push({
        id: location.id,
        label: hierarchy.fullPath,
      });
    }
    return items;
  }, [dataset, activeWarehouseId]);

  if (!open) return null;

  const handleApply = () => {
    const err = validateStocktakeFilterDateRange(draft);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    onApply(draft);
    onClose();
  };

  const handleClear = () => {
    setDraft(EMPTY_STOCKTAKE_FILTERS);
    setValidationError(null);
    onClear();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p5-filter-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] max-h-[85vh] rounded-t-[20px] bg-white flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-center justify-between">
          <h2
            id="p5-filter-title"
            className="text-[18px] font-semibold text-[#101828]"
          >
            Bộ lọc
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bộ lọc"
            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Fields */}
        <div className="p-[16px] space-y-[14px] overflow-y-auto">
          {validationError && (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] px-[12px] py-[10px] text-[13px] font-medium text-[#C10007]"
            >
              {validationError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-[10px]">
            <label className="block space-y-[6px]">
              <span className="text-[13px] font-medium text-[#364153]">
                Ngày tạo từ
              </span>
              <input
                type="date"
                value={draft.createdFrom}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, createdFrom: e.target.value }));
                  setValidationError(null);
                }}
                className="w-full h-[42px] px-[10px] rounded-[10px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
              />
            </label>

            <label className="block space-y-[6px]">
              <span className="text-[13px] font-medium text-[#364153]">
                Ngày tạo đến
              </span>
              <input
                type="date"
                value={draft.createdTo}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, createdTo: e.target.value }));
                  setValidationError(null);
                }}
                className="w-full h-[42px] px-[10px] rounded-[10px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
              />
            </label>
          </div>

          <label className="block space-y-[6px]">
            <span className="text-[13px] font-medium text-[#364153]">
              Trạng thái
            </span>
            <select
              value={draft.status}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  status: e.target.value as '' | StocktakeStatus,
                }))
              }
              className="w-full h-[44px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
            >
              <option value="">Tất cả trạng thái</option>
              <option value={StocktakeStatus.DRAFT}>Tạm</option>
              <option value={StocktakeStatus.SUBMITTED_FOR_APPROVAL}>
                Đã hoàn thành / Gửi duyệt
              </option>
            </select>
          </label>

          <label className="block space-y-[6px]">
            <span className="text-[13px] font-medium text-[#364153]">
              Vị trí kiểm kê
            </span>
            <select
              value={draft.locationId}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, locationId: e.target.value }))
              }
              className="w-full h-[44px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
            >
              <option value="">Tất cả vị trí</option>
              {selectableScopes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Sticky Sheet Footer */}
        <div className="p-[16px] border-t border-[#E5E7EB] grid grid-cols-2 gap-[10px] bg-white">
          <button
            type="button"
            onClick={handleClear}
            className="h-[44px] rounded-[10px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-semibold text-[#364153] cursor-pointer"
          >
            Xóa bộ lọc
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="h-[44px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-[14px] font-semibold text-white cursor-pointer"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
};
