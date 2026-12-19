/**
 * Phase 06 — P10: M1-F2 Chi tiết Phiếu đóng gói (Packing List Detail)
 * Figma V2 Nodes: 1710:1904, 1710:2929, 1710:2855.
 * - Read-only hybrid SKU display grouped into RFID and Thường tabs.
 * - Sticky footer actions: Tạo Phiếu Nhập (#030213) + Xem DS Nhập.
 * - Never exposes Mobile "Hoàn thành PL".
 */

import { FileText, Plus } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import { SupplierReceivingType } from '../../../domain/models/packingReceiving';
import { resolveModuleReturnDestination } from '../../../services/navigation/returnToListPolicy';
import {
  PackingListStatusBadge,
  SupplierReceivingTypeBadge,
} from '../components/PackingReceivingBadges';
import {
  ReceivingToastBanner,
  ReceivingTypeDialog,
} from '../components/PackingReceivingDialogs';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  computePackingListSummary,
  formatIsoDateShort,
} from '../services/packingListReadModel';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const PackingListDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
  onBack,
}) => {
  const {
    selectedPackingList,
    receivingDocuments,
    plDetailBackOrigin,
    setPlDetailBackOrigin,
    openNewReceiptFromPackingList,
    setScopedReceivingPlId,
    toast,
    dismissToast,
  } = usePackingReceiving();

  const [goodsTab, setGoodsTab] = useState<SupplierReceivingType>(
    SupplierReceivingType.RFID
  );
  const [typeDialogOpen, setTypeDialogOpen] = useState(false);

  const summary = useMemo(() => {
    if (!selectedPackingList) return null;
    return computePackingListSummary(selectedPackingList, receivingDocuments);
  }, [selectedPackingList, receivingDocuments]);

  // Auto-select available tab if PL only has one goods type
  useEffect(() => {
    if (!summary) return;
    if (!summary.hasRfidLines && summary.hasNonRfidLines) {
      setGoodsTab(SupplierReceivingType.NON_RFID);
    } else if (summary.hasRfidLines && !summary.hasNonRfidLines) {
      setGoodsTab(SupplierReceivingType.RFID);
    }
  }, [summary?.packingList.id, summary?.hasRfidLines, summary?.hasNonRfidLines]);

  if (!selectedPackingList || !summary) {
    return (
      <MobileAppShell screenId="P10-PL-DETAIL" sourceNodeId="1710:1904">
        <AppHeader title="Chi tiết Phiếu đóng gói" onBack={onBack} />
        <main className="flex-1 bg-[#F9FAFB] p-[16px] flex flex-col items-center justify-center text-center gap-[12px]">
          <p className="text-[14px] text-[#4A5565]">
            Chưa chọn Phiếu đóng gói nào.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P10_ROUTE_PATHS.PACKING_LISTS)}
            className="min-h-[40px] px-[16px] rounded-[8px] bg-[#155DFC] text-white text-[14px] font-medium cursor-pointer"
          >
            Quay lại Phiếu đóng gói
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const visibleLines = summary.lineTotals.filter(
    (entry) => entry.line.goodsType === goodsTab
  );

  const handleSelectReceivingType = (type: SupplierReceivingType) => {
    setTypeDialogOpen(false);
    openNewReceiptFromPackingList(selectedPackingList, type, 'PL_DETAIL');
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  const handleViewRelatedReceipts = () => {
    setScopedReceivingPlId(selectedPackingList.id);
    onNavigate(P10_ROUTE_PATHS.RECEIVING_DOCUMENTS);
  };

  const returnDestination = resolveModuleReturnDestination('P10', {
    p10Origin:
      plDetailBackOrigin === 'RECEIVING_LIST'
        ? 'RECEIVING_DOCUMENTS'
        : 'PACKING_LISTS',
  });

  const handleBackFromPlDetail = () => {
    if (plDetailBackOrigin === 'RECEIVING_LIST') {
      setPlDetailBackOrigin('PACKING_LISTS');
    }
    onNavigate(returnDestination);
  };

  return (
    <MobileAppShell screenId="P10-PL-DETAIL" sourceNodeId="1710:1904">
      <AppHeader
        title={`Chi tiết ${selectedPackingList.documentCode}`}
        onBack={handleBackFromPlDetail}
        backAriaLabel={
          plDetailBackOrigin === 'RECEIVING_LIST'
            ? 'Quay lại Danh sách Nhập hàng'
            : 'Quay lại danh sách Phiếu đóng gói'
        }
        sourceReference="1710:1904"
      />

      <ReceivingToastBanner toast={toast} onDismiss={dismissToast} />

      <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[110px] space-y-[14px]">
        {/* Packing List Metadata Card */}
        <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] space-y-[10px]">
          <div className="flex items-start justify-between gap-[8px]">
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-[#101828]">
                {selectedPackingList.documentCode}
              </p>
              <p className="text-[13px] text-[#4A5565] truncate">
                {selectedPackingList.supplierName}
              </p>
            </div>
            <div className="flex flex-col items-end gap-[4px] shrink-0">
              <PackingListStatusBadge status={selectedPackingList.status} />
              {summary.packingListType === 'RETURN_RETAGGING' && (
                <span
                  data-source-node="FRS_DERIVED_UI"
                  className="inline-flex items-center px-[7px] py-[2px] rounded-[6px] border border-[#FFD6A7] bg-[#FFF7ED] text-[10px] font-semibold text-[#CA3500]"
                >
                  Dán lại nhãn hàng hoàn (KTT)
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-[10px] pt-[8px] border-t border-[#F3F4F6] text-[12px]">
            <div>
              <span className="text-[#6A7282] block">Ngày tạo</span>
              <span className="font-medium text-[#101828]">
                {formatIsoDateShort(selectedPackingList.createdAt)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[#6A7282] block">SL Phiếu Nhập hoàn thành</span>
              <span className="font-semibold text-[#101828]">
                {summary.completedReceiptCount} phiếu
              </span>
            </div>
          </div>

          <div className="rounded-[8px] bg-[#EFF6FF] border border-[#BEDBFF] px-[12px] py-[9px] flex items-center justify-between text-[13px]">
            <span className="text-[#1447E6] font-medium">
              SL SP (Đã nhận / Dự kiến)
            </span>
            <span className="font-bold text-[#1447E6]">
              {summary.receivedTotal} / {summary.expectedTotal}
              {summary.excessTotal > 0 && (
                <span className="ml-[4px] text-[#CA3500]">
                  (Dư: +{summary.excessTotal})
                </span>
              )}
            </span>
          </div>
        </section>

        {/* Hybrid SKU Section */}
        <section className="space-y-[10px]">
          <div className="flex items-center justify-between gap-[8px]">
            <h2 className="text-[14px] font-semibold text-[#101828]">
              Danh sách SKUs{' '}
              {summary.hasRfidLines && summary.hasNonRfidLines
                ? '(hỗn hợp)'
                : ''}
            </h2>
            <span className="text-[12px] text-[#6A7282]">
              {summary.lineTotals.length} dòng SKU
            </span>
          </div>

          {/* RFID / Thường Tabs */}
          <div className="grid grid-cols-2 gap-[8px] bg-white p-[4px] rounded-[10px] border border-[#E5E7EB]">
            <button
              type="button"
              onClick={() => setGoodsTab(SupplierReceivingType.RFID)}
              className={`min-h-[36px] rounded-[8px] text-[13px] font-medium transition-colors cursor-pointer ${
                goodsTab === SupplierReceivingType.RFID
                  ? 'bg-[#155DFC] text-white'
                  : 'text-[#4A5565] hover:bg-[#F3F4F6]'
              }`}
            >
              RFID ({summary.rfidLineCount})
            </button>
            <button
              type="button"
              onClick={() => setGoodsTab(SupplierReceivingType.NON_RFID)}
              className={`min-h-[36px] rounded-[8px] text-[13px] font-medium transition-colors cursor-pointer ${
                goodsTab === SupplierReceivingType.NON_RFID
                  ? 'bg-[#155DFC] text-white'
                  : 'text-[#4A5565] hover:bg-[#F3F4F6]'
              }`}
            >
              Thường ({summary.nonRfidLineCount})
            </button>
          </div>

          {visibleLines.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[18px] text-center text-[13px] text-[#6A7282]">
              Packing List này không có dòng SKU{' '}
              {goodsTab === SupplierReceivingType.RFID ? 'RFID' : 'Thường'}.
            </div>
          ) : (
            <div className="space-y-[10px]">
              {visibleLines.map((entry) => (
                <div
                  key={entry.line.lineId}
                  className="rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] space-y-[10px]"
                >
                  <div className="flex items-start justify-between gap-[8px]">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#101828]">
                        {entry.line.skuCode}
                      </p>
                      <p className="text-[13px] text-[#4A5565] truncate">
                        {entry.line.productName}
                      </p>
                    </div>
                    <SupplierReceivingTypeBadge type={entry.line.goodsType} />
                  </div>

                  <div className="grid grid-cols-3 gap-[8px] pt-[8px] border-t border-[#F3F4F6] text-[12px]">
                    <div className="rounded-[8px] bg-[#F9FAFB] p-[8px] text-center">
                      <span className="text-[#6A7282] block">Dự kiến</span>
                      <span className="text-[14px] font-semibold text-[#101828]">
                        {entry.expectedQuantity}
                      </span>
                    </div>
                    <div className="rounded-[8px] bg-[#F0FDF4] p-[8px] text-center">
                      <span className="text-[#008236] block">Đã nhận</span>
                      <span className="text-[14px] font-semibold text-[#008236]">
                        {entry.receivedQuantity}
                      </span>
                    </div>
                    {entry.excessQuantity > 0 ? (
                      <div className="rounded-[8px] bg-[#FFF7ED] border border-[#FFD6A7] p-[8px] text-center">
                        <span className="text-[#CA3500] block">Dư</span>
                        <span className="text-[14px] font-semibold text-[#CA3500]">
                          +{entry.excessQuantity}
                        </span>
                      </div>
                    ) : (
                      <div className="rounded-[8px] bg-[#EFF6FF] p-[8px] text-center">
                        <span className="text-[#1447E6] block">Còn lại</span>
                        <span className="text-[14px] font-semibold text-[#1447E6]">
                          {entry.remainingQuantity}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Global Floating Action Menu (NO Mobile Hoàn thành PL) */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'create-receipt',
            label: 'Tạo Phiếu Nhập',
            tone: 'primary',
            icon: <Plus size={17} aria-hidden="true" />,
            disabled: !summary.isEligibleForReceipt,
            disabledReason: !summary.isEligibleForReceipt
              ? 'Phiếu đóng gói này không ở trạng thái cho phép tạo phiếu nhập.'
              : undefined,
            onClick: () => setTypeDialogOpen(true),
          },
          {
            id: 'view-receipts',
            label: 'Xem DS Nhập',
            tone: 'neutral',
            icon: <FileText size={17} aria-hidden="true" />,
            onClick: handleViewRelatedReceipts,
          },
          createReturnToListFabAction(handleBackFromPlDetail, {
            id: 'p10-pl-detail-return-to-list',
          }),
        ]}
        hidden={typeDialogOpen}
      />

      <ReceivingTypeDialog
        open={typeDialogOpen}
        packingListCode={selectedPackingList.documentCode}
        hasRfidLines={summary.hasRfidLines}
        hasNonRfidLines={summary.hasNonRfidLines}
        rfidLineCount={summary.rfidLineCount}
        nonRfidLineCount={summary.nonRfidLineCount}
        onSelectType={handleSelectReceivingType}
        onClose={() => setTypeDialogOpen(false)}
      />
    </MobileAppShell>
  );
};
