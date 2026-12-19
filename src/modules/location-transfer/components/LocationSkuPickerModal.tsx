import { Check, CheckSquare, Minus, PackageSearch, Search, Square, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { P3DestinationScopeSnapshot } from '../../../domain/models/locationTransfer';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';

export interface LocationSkuPickerModalProps {
  open: boolean;
  snapshot: P3DestinationScopeSnapshot | null;
  alreadyAddedSkuIds: readonly string[];
  onClose: () => void;
  onConfirmAdd: (skuIds: string[]) => void;
}

type PickerTab = 'ALL' | 'SELECTED';

/**
 * Phase 08 Refinement #13 (REQ-02 & REQ-03):
 * Multi-Select SKU Picker modal scoped strictly to the selected location's canonical snapshot.
 * Reuses P1 Refinement #08 bulk multi-select pattern (All/Selected tabs, persistent search,
 * scoped Select All, duplicate prevention) WITHOUT Non-RFID quantity steppers.
 */
export const LocationSkuPickerModal: React.FC<LocationSkuPickerModalProps> = ({
  open,
  snapshot,
  alreadyAddedSkuIds,
  onClose,
  onConfirmAdd,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<PickerTab>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (open) {
      setSearchQuery('');
      setActiveTab('ALL');
      setSelectedIds(new Set());
    }
  }, [open, snapshot?.scopeId]);

  const alreadyAddedSet = useMemo(
    () => new Set(alreadyAddedSkuIds),
    [alreadyAddedSkuIds]
  );

  const allItems = useMemo(() => snapshot?.skuItems ?? [], [snapshot]);

  const tabItems = useMemo(() => {
    if (activeTab === 'SELECTED') {
      return allItems.filter((item) => selectedIds.has(item.skuId));
    }
    return allItems;
  }, [allItems, activeTab, selectedIds]);

  const visibleItems = useMemo(() => {
    const norm = normalizeVietnameseSearchText(searchQuery);
    if (!norm) return tabItems;
    return tabItems.filter(
      (item) =>
        normalizeVietnameseSearchText(item.skuCode).includes(norm) ||
        normalizeVietnameseSearchText(item.skuName).includes(norm)
    );
  }, [tabItems, searchQuery]);

  const selectableVisibleIds = useMemo(
    () =>
      visibleItems
        .filter((item) => !alreadyAddedSet.has(item.skuId))
        .map((item) => item.skuId),
    [visibleItems, alreadyAddedSet]
  );

  const selectedVisibleCount = useMemo(
    () => selectableVisibleIds.filter((id) => selectedIds.has(id)).length,
    [selectableVisibleIds, selectedIds]
  );

  const allVisibleSelected =
    selectableVisibleIds.length > 0 &&
    selectedVisibleCount === selectableVisibleIds.length;
  const someVisibleSelected =
    selectedVisibleCount > 0 && !allVisibleSelected;

  if (!open) return null;

  const toggleItem = (skuId: string) => {
    if (alreadyAddedSet.has(skuId)) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(skuId)) {
        next.delete(skuId);
      } else {
        next.add(skuId);
      }
      return next;
    });
  };

  const handleToggleSelectAllVisible = () => {
    if (selectableVisibleIds.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of selectableVisibleIds) {
          next.delete(id);
        }
      } else {
        for (const id of selectableVisibleIds) {
          next.add(id);
        }
      }
      return next;
    });
  };

  const handleConfirm = () => {
    const orderedIds = allItems
      .map((item) => item.skuId)
      .filter((id) => selectedIds.has(id) && !alreadyAddedSet.has(id));
    if (orderedIds.length === 0) return;
    onConfirmAdd(orderedIds);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p3-sku-picker-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] h-[88vh] rounded-t-[20px] bg-[#F9FAFB] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Modal Header */}
        <div className="bg-white px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-center justify-between gap-[10px] shrink-0">
          <div className="min-w-0">
            <h2
              id="p3-sku-picker-title"
              className="text-[17px] font-semibold text-[#101828] truncate"
            >
              Thêm SKU cần chuyển
            </h2>
            {snapshot && (
              <p className="mt-[2px] text-[12px] text-[#6A7282] truncate">
                {snapshot.fullPath}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại thêm SKU"
            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Sticky Search + 2 Tabs */}
        <div className="bg-white px-[16px] pt-[12px] border-b border-[#E5E7EB] space-y-[10px] shrink-0">
          <div className="relative">
            <Search
              size={16}
              className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã SKU hoặc tên sản phẩm..."
              aria-label="Tìm kiếm SKU trong vị trí đã chọn"
              className="w-full h-[42px] pl-[36px] pr-[36px] rounded-[10px] border border-[#D1D5DC] bg-[#F9FAFB] focus:bg-white text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[28px] h-[28px] rounded-[6px] flex items-center justify-center text-[#6A7282] hover:bg-[#E5E7EB] cursor-pointer"
              >
                <X size={15} />
              </button>
            )}
          </div>

          {/* 2 Tabs: Tất cả (n) | Đã chọn (m) */}
          <div role="tablist" className="grid grid-cols-2">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'ALL'}
              onClick={() => setActiveTab('ALL')}
              className={`h-[40px] border-b-2 text-[13px] font-semibold flex items-center justify-center gap-[6px] cursor-pointer transition-colors ${
                activeTab === 'ALL'
                  ? 'border-[#155DFC] text-[#155DFC]'
                  : 'border-transparent text-[#6A7282] hover:text-[#364153]'
              }`}
            >
              <span>Tất cả</span>
              <span
                className={`px-[6px] py-[1px] rounded-full text-[11px] font-semibold tabular-nums ${
                  activeTab === 'ALL'
                    ? 'bg-[#EFF6FF] text-[#155DFC]'
                    : 'bg-[#F3F4F6] text-[#4A5565]'
                }`}
              >
                {allItems.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'SELECTED'}
              onClick={() => setActiveTab('SELECTED')}
              className={`h-[40px] border-b-2 text-[13px] font-semibold flex items-center justify-center gap-[6px] cursor-pointer transition-colors ${
                activeTab === 'SELECTED'
                  ? 'border-[#155DFC] text-[#155DFC]'
                  : 'border-transparent text-[#6A7282] hover:text-[#364153]'
              }`}
            >
              <span>Đã chọn</span>
              <span
                className={`px-[6px] py-[1px] rounded-full text-[11px] font-semibold tabular-nums ${
                  activeTab === 'SELECTED'
                    ? 'bg-[#EFF6FF] text-[#155DFC]'
                    : 'bg-[#F3F4F6] text-[#4A5565]'
                }`}
              >
                {selectedIds.size}
              </span>
            </button>
          </div>
        </div>

        {/* Scoped Select-All Toolbar */}
        {selectableVisibleIds.length > 0 && (
          <div className="bg-white px-[16px] py-[10px] border-b border-[#E5E7EB] flex items-center justify-between gap-[10px] shrink-0">
            <button
              type="button"
              onClick={handleToggleSelectAllVisible}
              className="inline-flex items-center gap-[8px] text-[13px] font-semibold text-[#364153] hover:text-[#155DFC] cursor-pointer"
            >
              <span
                className={`w-[18px] h-[18px] rounded-[5px] border flex items-center justify-center ${
                  allVisibleSelected || someVisibleSelected
                    ? 'bg-[#155DFC] border-[#155DFC] text-white'
                    : 'bg-white border-[#99A1AF] text-transparent'
                }`}
              >
                {allVisibleSelected ? (
                  <Check size={12} strokeWidth={3} />
                ) : someVisibleSelected ? (
                  <Minus size={12} strokeWidth={3} />
                ) : null}
              </span>
              <span>Chọn tất cả ({selectableVisibleIds.length})</span>
            </button>

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-[12px] font-medium text-[#E7000B] hover:underline cursor-pointer"
              >
                Bỏ chọn ({selectedIds.size})
              </button>
            )}
          </div>
        )}

        {/* Scrollable SKU List */}
        <div className="flex-1 overflow-y-auto px-[16px] py-[12px] space-y-[8px]">
          {allItems.length === 0 ? (
            <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-[16px] py-[32px] text-center flex flex-col items-center">
              <div className="w-[44px] h-[44px] rounded-full bg-[#F3F4F6] flex items-center justify-center text-[#6A7282] mb-[10px]">
                <PackageSearch size={22} />
              </div>
              <p className="text-[14px] font-semibold text-[#101828]">
                Không có SKU tại vị trí đã chọn
              </p>
              <p className="mt-[4px] text-[12px] leading-[18px] text-[#6A7282]">
                Vị trí này hiện chưa ghi nhận EPC RFID khả dụng trong snapshot.
                Bạn vẫn có thể sử dụng Quét chung (Global Scan) để quét EPC chuyển
                đến vị trí này.
              </p>
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-[16px] py-[28px] text-center">
              <p className="text-[13px] font-medium text-[#6A7282]">
                {activeTab === 'SELECTED'
                  ? 'Chưa có SKU nào được chọn.'
                  : 'Không tìm thấy SKU phù hợp với từ khóa.'}
              </p>
            </div>
          ) : (
            visibleItems.map((item) => {
              const isAlreadyAdded = alreadyAddedSet.has(item.skuId);
              const isSelected = selectedIds.has(item.skuId);
              return (
                <button
                  key={item.skuId}
                  type="button"
                  disabled={isAlreadyAdded}
                  onClick={() => toggleItem(item.skuId)}
                  className={`w-full text-left rounded-[12px] border px-[12px] py-[12px] flex items-center gap-[12px] transition-colors ${
                    isAlreadyAdded
                      ? 'border-[#E5E7EB] bg-[#F3F4F6]/80 opacity-75 cursor-not-allowed'
                      : isSelected
                      ? 'border-[#155DFC] bg-[#EFF6FF]/60 cursor-pointer'
                      : 'border-[#E5E7EB] bg-white hover:border-[#BEDBFF] cursor-pointer'
                  }`}
                >
                  <span className="shrink-0 flex items-center justify-center">
                    {isAlreadyAdded ? (
                      <CheckSquare size={20} className="text-[#99A1AF]" />
                    ) : isSelected ? (
                      <CheckSquare size={20} className="text-[#155DFC]" />
                    ) : (
                      <Square size={20} className="text-[#99A1AF]" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-[8px]">
                      <p className="text-[14px] font-semibold text-[#101828] truncate">
                        {item.skuCode}
                      </p>
                      {isAlreadyAdded ? (
                        <span className="shrink-0 text-[11px] font-semibold text-[#6A7282]">
                          Đã thêm
                        </span>
                      ) : (
                        <span className="shrink-0 text-[12px] font-medium text-[#155DFC] tabular-nums">
                          {item.epcCount} EPC
                        </span>
                      )}
                    </div>
                    <p className="mt-[2px] text-[12px] text-[#6A7282] truncate">
                      {item.skuName}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Sticky Footer */}
        <div className="bg-white px-[16px] py-[12px] border-t border-[#E5E7EB] space-y-[10px] shrink-0">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-[#6A7282]">Đã chọn:</span>
            <span className="font-semibold text-[#101828] tabular-nums">
              {selectedIds.size} SKU
            </span>
          </div>
          <div className="grid grid-cols-2 gap-[10px]">
            <button
              type="button"
              onClick={onClose}
              className="h-[44px] rounded-[10px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-semibold text-[#364153] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={handleConfirm}
              className={`h-[44px] rounded-[10px] text-[14px] font-semibold text-white transition-colors ${
                selectedIds.size > 0
                  ? 'bg-[#155DFC] hover:bg-[#1447E6] cursor-pointer'
                  : 'bg-[#99A1AF] cursor-not-allowed'
              }`}
            >
              Thêm ({selectedIds.size} SKU)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
