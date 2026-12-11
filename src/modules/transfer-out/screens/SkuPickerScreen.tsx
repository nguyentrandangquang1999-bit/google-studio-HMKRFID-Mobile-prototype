import { Package, Search, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { SkuQuantitySheet } from '../components/SkuQuantitySheet';
import { P1_ROUTE_PATHS } from '../p1Routes';
import {
  formatVnd,
  getEligibleNonRfidCatalog,
} from '../services/transferSelectors';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Non-RFID SKU Picker & Quantity Selection Screen (192:1532, 192:1566, 192:1615, 192:1710).
 * Filters strictly to NON_RFID SKUs with live available stock > 0 at the source warehouse.
 */
export const SkuPickerScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
  onBack,
}) => {
  const { dataset, workingDraft, upsertNonRfidLine } = useTransferWorkflow();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSkuId, setSelectedSkuId] = useState<string | null>(null);

  const catalog = useMemo(() => {
    if (!workingDraft) return [];
    return getEligibleNonRfidCatalog(
      dataset,
      workingDraft.sourceWarehouseId,
      searchQuery
    );
  }, [dataset, workingDraft, searchQuery]);

  if (!workingDraft) {
    return (
      <MobileAppShell screenId="P1-SKU-PICKER-FALLBACK">
        <AppHeader
          title="Thêm SKU"
          variant="submenu"
          onBack={() => onNavigate(P1_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 flex flex-col items-center justify-center px-[20px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Chưa có phiếu chuyển hàng đang mở
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P1_ROUTE_PATHS.LIST)}
            className="mt-[14px] px-[16px] h-[42px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách Chuyển hàng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const selectedEntry =
    catalog.find((entry) => entry.sku.id === selectedSkuId) ?? null;

  const existingLineForSelected = selectedEntry
    ? workingDraft.nonRfidLines.find(
        (line) => line.skuId === selectedEntry.sku.id
      )
    : undefined;

  const handleConfirmQuantity = (quantity: number) => {
    if (!selectedEntry) return;
    upsertNonRfidLine({
      skuId: selectedEntry.sku.id,
      skuCode: selectedEntry.sku.code,
      skuName: selectedEntry.sku.name,
      requestedQuantity: quantity,
      availableStock: selectedEntry.availableStock,
      unitValue: selectedEntry.sku.unitValue ?? 0,
    });
    setSelectedSkuId(null);
    onNavigate(P1_ROUTE_PATHS.EDITOR);
  };

  const pickerSourceNodeId = selectedEntry
    ? '192:1666'
    : catalog.length === 0
      ? '192:1771'
      : '192:1594';

  return (
    <MobileAppShell
      screenId="P1-SKU-PICKER"
      sourceNodeId={pickerSourceNodeId}
    >
      <AppHeader
        title="Thêm SKU"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại phiếu chuyển"
        sourceReference={pickerSourceNodeId}
      />

      {/* Subtitle + Search */}
      <div className="sticky top-[61px] z-10 bg-white border-b border-[#E5E7EB] px-[16px] py-[12px] space-y-[10px]">
        <p className="text-[13px] text-[#4A5565]">
          Nhập thông tin SKU và số lượng cần chuyển
        </p>

        <div className="relative">
          <Search
            size={18}
            className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo mã SKU hoặc tên sản phẩm..."
            aria-label="Tìm kiếm SKU"
            className="w-full h-[42px] pl-[38px] pr-[34px] rounded-[10px] bg-[#F3F4F6] text-[14px] text-[#101828] placeholder:text-[#6A7282] focus:outline-none focus:ring-2 focus:ring-[#155DFC]/30"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Xóa tìm kiếm SKU"
              className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[26px] h-[26px] rounded-full flex items-center justify-center text-[#6A7282] hover:bg-[#E5E7EB] cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* SKU List */}
      <main className="flex-1 px-[16px] py-[14px] space-y-[10px]">
        {catalog.length === 0 ? (
          <div className="mt-[40px] flex flex-col items-center justify-center text-center px-[20px]">
            <div className="w-[52px] h-[52px] rounded-full bg-[#F3F4F6] text-[#6A7282] flex items-center justify-center mb-[12px]">
              <Package size={24} />
            </div>
            <p className="text-[16px] font-semibold text-[#101828]">
              {searchQuery ? 'Không tìm thấy SKU phù hợp' : 'Chưa có SKU nào'}
            </p>
            <p className="mt-[4px] text-[13px] text-[#6A7282]">
              {searchQuery
                ? 'Thử nhập từ khóa khác hoặc kiểm tra tồn kho khả dụng.'
                : 'Hãy tìm kiếm để bắt đầu bạn nha!'}
            </p>
          </div>
        ) : (
          catalog.map(({ sku, availableStock }) => {
            const isSelected = sku.id === selectedSkuId;
            const existingLine = workingDraft.nonRfidLines.find(
              (line) => line.skuId === sku.id
            );

            return (
              <button
                key={sku.id}
                type="button"
                onClick={() => setSelectedSkuId(sku.id)}
                className={`w-full text-left rounded-[12px] border p-[14px] transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#EFF6FF] border-[#155DFC] shadow-sm'
                    : 'bg-white border-[#E5E7EB] hover:border-[#BEDBFF]'
                }`}
              >
                <div className="flex items-start gap-[10px]">
                  <span
                    aria-hidden="true"
                    className={`mt-[2px] w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center shrink-0 ${
                      isSelected ? 'border-[#155DFC]' : 'border-[#D1D5DC]'
                    }`}
                  >
                    {isSelected && (
                      <span className="w-[8px] h-[8px] rounded-full bg-[#155DFC]" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-[8px]">
                      <span className="text-[15px] font-semibold text-[#101828] truncate">
                        {sku.code}
                      </span>
                      <span className="text-[12px] font-medium text-[#008236] bg-[#DCFCE7] px-[8px] py-[2px] rounded-full shrink-0 tabular-nums">
                        Tồn: {availableStock}
                      </span>
                    </div>

                    <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
                      {sku.name}
                    </p>

                    <div className="mt-[8px] flex items-center justify-between gap-[8px] text-[12px]">
                      <span className="font-medium text-[#155DFC] tabular-nums">
                        {formatVnd(sku.unitValue ?? 0)} / SP
                      </span>
                      {existingLine && (
                        <span className="px-[8px] py-[2px] rounded-full bg-[#DBEAFE] text-[#1447E6] font-semibold tabular-nums">
                          Trong phiếu: {existingLine.requestedQuantity}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </main>

      {/* Quantity Entry Panel when a SKU is selected */}
      {selectedEntry && (
        <SkuQuantitySheet
          sku={selectedEntry.sku}
          availableStock={selectedEntry.availableStock}
          initialQuantity={existingLineForSelected?.requestedQuantity ?? 1}
          onCancel={() => setSelectedSkuId(null)}
          onConfirm={handleConfirmQuantity}
        />
      )}
    </MobileAppShell>
  );
};
