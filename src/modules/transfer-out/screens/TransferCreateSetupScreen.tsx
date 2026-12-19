import { Package, Radio, Warehouse as WarehouseIcon } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import { TransferGoodsType } from '../../../domain/models/transfer';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { P1_ROUTE_PATHS } from '../p1Routes';
import { validateCreateSetup } from '../services/transferOutboundService';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Create Transfer Setup Screen (192:25, 192:1252, 192:1429).
 * - Kho đi: read-only active warehouse.
 * - * Kho đến: selectable destination warehouse excluding source warehouse.
 * - * Loại hàng hóa: RFID (default) or Thường (strictly 2 options).
 */
export const TransferCreateSetupScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const { dataset, startNewTransfer } = useTransferWorkflow();
  const [destinationWarehouseId, setDestinationWarehouseId] =
    useState<string>('');
  const [goodsType, setGoodsType] = useState<TransferGoodsType>(
    TransferGoodsType.RFID
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const destinationWarehouses = useMemo(
    () => dataset.warehouses.filter((w) => w.id !== activeWarehouse.id),
    [dataset.warehouses, activeWarehouse.id]
  );

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateCreateSetup(
      mockDomainRepository,
      activeWarehouse.id,
      destinationWarehouseId,
      goodsType
    );
    if (!validation.valid) {
      setErrorMessage(
        validation.errorMessage ?? 'Vui lòng kiểm tra lại thông tin phiếu chuyển.'
      );
      return;
    }

    setErrorMessage(null);
    startNewTransfer(activeWarehouse.id, destinationWarehouseId, goodsType);
    onNavigate(P1_ROUTE_PATHS.EDITOR);
  };

  const setupSourceNodeId = destinationWarehouseId ? '192:422' : '192:32';

  return (
    <MobileAppShell
      screenId="P1-TRANSFER-CREATE-SETUP"
      sourceNodeId={setupSourceNodeId}
    >
      <AppHeader
        title="Tạo Phiếu Chuyển"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại danh sách chuyển hàng"
        sourceReference={setupSourceNodeId}
      />

      <form
        onSubmit={handleContinue}
        className="flex-1 flex flex-col justify-between px-[16px] py-[16px] gap-[16px]"
      >
        <div className="space-y-[14px]">
          {/* Card 1: Kho đi (Read-only) */}
          <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[16px]">
            <div className="flex items-center gap-[8px] mb-[10px]">
              <WarehouseIcon size={18} className="text-[#155DFC]" />
              <span className="text-[14px] font-semibold text-[#101828]">
                Kho đi
              </span>
            </div>
            <div className="w-full h-[44px] px-[12px] rounded-[10px] bg-[#F3F4F6] border border-[#E5E7EB] flex items-center justify-between text-[14px] font-medium text-[#101828]">
              <span className="truncate">{activeWarehouse.name}</span>
              <span className="text-[12px] text-[#6A7282] shrink-0">
                {activeWarehouse.code}
              </span>
            </div>
            <p className="mt-[6px] text-[12px] text-[#6A7282]">
              Tự động cố định theo kho làm việc hiện tại.
            </p>
          </div>

          {/* Card 2: * Kho đến */}
          <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[16px]">
            <label
              htmlFor="p1-dest-warehouse"
              className="block text-[14px] font-semibold text-[#101828] mb-[10px]"
            >
              <span className="text-[#E7000B] mr-[4px]">*</span>
              Kho đến
            </label>
            <select
              id="p1-dest-warehouse"
              value={destinationWarehouseId}
              onChange={(e) => {
                setDestinationWarehouseId(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              className="w-full h-[44px] px-[12px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] focus:outline-none focus:border-[#155DFC]"
            >
              <option value="">Chọn kho đến</option>
              {destinationWarehouses.map((wh) => (
                <option key={wh.id} value={wh.id}>
                  {wh.name} ({wh.code})
                </option>
              ))}
            </select>
          </div>

          {/* Card 3: * Loại hàng hóa (strictly 2 options: RFID | Thường) */}
          <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[16px]">
            <p className="text-[14px] font-semibold text-[#101828] mb-[10px]">
              <span className="text-[#E7000B] mr-[4px]">*</span>
              Loại hàng hóa
            </p>

            <div className="grid grid-cols-2 gap-[10px]" role="radiogroup">
              <button
                type="button"
                role="radio"
                aria-checked={goodsType === TransferGoodsType.RFID}
                onClick={() => setGoodsType(TransferGoodsType.RFID)}
                className={`p-[14px] rounded-[12px] border text-left transition-colors cursor-pointer ${
                  goodsType === TransferGoodsType.RFID
                    ? 'border-[#155DFC] bg-[#EFF6FF]'
                    : 'border-[#E5E7EB] bg-white hover:bg-[#F9FAFB]'
                }`}
              >
                <div className="flex items-center justify-between mb-[8px]">
                  <Radio
                    size={20}
                    className={
                      goodsType === TransferGoodsType.RFID
                        ? 'text-[#155DFC]'
                        : 'text-[#6A7282]'
                    }
                  />
                  <span
                    className={`w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center ${
                      goodsType === TransferGoodsType.RFID
                        ? 'border-[#155DFC]'
                        : 'border-[#D1D5DC]'
                    }`}
                  >
                    {goodsType === TransferGoodsType.RFID && (
                      <span className="w-[8px] h-[8px] rounded-full bg-[#155DFC]" />
                    )}
                  </span>
                </div>
                <p className="text-[15px] font-semibold text-[#101828]">RFID</p>
                <p className="mt-[2px] text-[12px] leading-[16px] text-[#4A5565]">
                  Quét mã EPC tự động
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={goodsType === TransferGoodsType.NON_RFID}
                onClick={() => setGoodsType(TransferGoodsType.NON_RFID)}
                className={`p-[14px] rounded-[12px] border text-left transition-colors cursor-pointer ${
                  goodsType === TransferGoodsType.NON_RFID
                    ? 'border-[#155DFC] bg-[#EFF6FF]'
                    : 'border-[#E5E7EB] bg-white hover:bg-[#F9FAFB]'
                }`}
              >
                <div className="flex items-center justify-between mb-[8px]">
                  <Package
                    size={20}
                    className={
                      goodsType === TransferGoodsType.NON_RFID
                        ? 'text-[#155DFC]'
                        : 'text-[#6A7282]'
                    }
                  />
                  <span
                    className={`w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center ${
                      goodsType === TransferGoodsType.NON_RFID
                        ? 'border-[#155DFC]'
                        : 'border-[#D1D5DC]'
                    }`}
                  >
                    {goodsType === TransferGoodsType.NON_RFID && (
                      <span className="w-[8px] h-[8px] rounded-full bg-[#155DFC]" />
                    )}
                  </span>
                </div>
                <p className="text-[15px] font-semibold text-[#101828]">
                  Thường
                </p>
                <p className="mt-[2px] text-[12px] leading-[16px] text-[#4A5565]">
                  Chọn SKU & nhập SL
                </p>
              </button>
            </div>
          </div>

          {errorMessage && (
            <div className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] px-[12px] py-[10px] text-[13px] font-medium text-[#C10007]">
              {errorMessage}
            </div>
          )}
        </div>

        {/* Bottom Primary CTA */}
        <div className="pt-[8px] pb-[92px]">
          <button
            type="submit"
            disabled={!destinationWarehouseId}
            className="w-full h-[48px] rounded-[12px] bg-[#030213] text-white text-[15px] font-semibold hover:bg-[#1E2939] disabled:bg-[#D1D5DC] disabled:text-[#6A7282] disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            Tiếp tục
          </button>
        </div>
      </form>

      <GlobalFloatingActionMenu
        actions={[
          createReturnToListFabAction(
            () => onNavigate(P1_ROUTE_PATHS.LIST),
            { id: 'p1-setup-return-to-list' }
          ),
        ]}
        ariaLabel="Điều hướng danh sách phiếu chuyển hàng"
      />
    </MobileAppShell>
  );
};
