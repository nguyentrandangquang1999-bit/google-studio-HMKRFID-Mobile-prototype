import { X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  EMPTY_P3_LIST_FILTERS,
  P3ListFilterCriteria,
} from '../../../domain/models/locationTransfer';
import { SharedDomainDataset } from '../../../domain/models/types';
import {
  getP3ScopeLevelLabel,
  getSelectableP3ScopesForWarehouse,
} from '../services/locationHierarchyService';
import { validateP3ListFilterRange } from '../services/locationTransferListSelectors';

export interface LocationTransferFilterSheetProps {
  open: boolean;
  activeWarehouseId: string;
  dataset: SharedDomainDataset;
  availableActors: string[];
  initialFilters: P3ListFilterCriteria;
  onApply: (filters: P3ListFilterCriteria) => void;
  onClear: () => void;
  onClose: () => void;
}

/**
 * Phase 08 Refinement #13 (REQ-07):
 * Global List Filter Bottom Sheet for Location Transfer History List.
 */
export const LocationTransferFilterSheet: React.FC<
  LocationTransferFilterSheetProps
> = ({
  open,
  activeWarehouseId,
  dataset,
  availableActors,
  initialFilters,
  onApply,
  onClear,
  onClose,
}) => {
  const [draft, setDraft] = useState<P3ListFilterCriteria>(initialFilters);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(initialFilters);
      setValidationError(null);
    }
  }, [open, initialFilters]);

  const selectableScopes = useMemo(
    () => getSelectableP3ScopesForWarehouse(dataset, activeWarehouseId),
    [dataset, activeWarehouseId]
  );

  if (!open) return null;

  const handleApply = () => {
    const err = validateP3ListFilterRange(draft);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    onApply(draft);
    onClose();
  };

  const handleReset = () => {
    setDraft(EMPTY_P3_LIST_FILTERS);
    setValidationError(null);
    onClear();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p3-list-filter-title"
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
            id="p3-list-filter-title"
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
                Từ ngày
              </span>
              <input
                type="date"
                value={draft.dateFrom}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, dateFrom: e.target.value }));
                  setValidationError(null);
                }}
                className="w-full h-[42px] px-[10px] rounded-[10px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
              />
            </label>

            <label className="block space-y-[6px]">
              <span className="text-[13px] font-medium text-[#364153]">
                Đến ngày
              </span>
              <input
                type="date"
                value={draft.dateTo}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, dateTo: e.target.value }));
                  setValidationError(null);
                }}
                className="w-full h-[42px] px-[10px] rounded-[10px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
              />
            </label>
          </div>

          <label className="block space-y-[6px]">
            <span className="text-[13px] font-medium text-[#364153]">
              Vị trí đích
            </span>
            <select
              value={draft.destinationScopeId}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  destinationScopeId: e.target.value,
                }))
              }
              className="w-full h-[44px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
            >
              <option value="">Tất cả vị trí đích</option>
              {selectableScopes.map(({ scope }) => (
                <option key={scope.scopeId} value={scope.scopeId}>
                  [{getP3ScopeLevelLabel(scope.scopeLevel)}] {scope.fullPath}
                </option>
              ))}
            </select>
          </label>

          {availableActors.length > 0 && (
            <label className="block space-y-[6px]">
              <span className="text-[13px] font-medium text-[#364153]">
                Người thực hiện
              </span>
              <select
                value={draft.actorName}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, actorName: e.target.value }))
                }
                className="w-full h-[44px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
              >
                <option value="">Tất cả nhân viên</option>
                {availableActors.map((actor) => (
                  <option key={actor} value={actor}>
                    {actor}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Sticky Sheet Footer */}
        <div className="p-[16px] border-t border-[#E5E7EB] grid grid-cols-2 gap-[10px] bg-white">
          <button
            type="button"
            onClick={handleReset}
            className="h-[44px] rounded-[10px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-semibold text-[#364153] cursor-pointer"
          >
            Đặt lại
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
