import React from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { TransferGoodsType } from '../../../domain/models/transfer';
import { ReceivingSuccessDialog } from '../components/ReceivingDialogs';
import { P2_ROUTE_PATHS } from '../p2Routes';
import {
  PendingCompletionSuccess,
  resolveReceivingDetailViewMode,
} from '../services/receivingNavigationGuard';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';
import { NonRfidReceivingEditorView } from './NonRfidReceivingEditorView';
import { ReceivingReadOnlyDetailView } from './ReceivingReadOnlyDetailView';
import { RfidReceivingEditorView } from './RfidReceivingEditorView';

/**
 * Post-completion Success Dialog host (P2-F01 — Node 2458:2188).
 * Mounted at ReceivingDetailScreen level so flipping shared TransferDocument.status to COMPLETED
 * NEVER unmounts the Success Dialog and NEVER auto-opens ReceivingReadOnlyDetailView.
 * Dismissing clears completion state and returns directly to Danh sách phiếu nhận.
 */
const ReceivingCompletionSuccessHost: React.FC<{
  completion: PendingCompletionSuccess;
  toastMessage: string | null;
  onDismissToList: () => void;
}> = ({ completion, toastMessage, onDismissToList }) => {
  const titlePrefix =
    completion.goodsType === TransferGoodsType.RFID
      ? 'Phiếu Nhận'
      : 'Phiếu nhận';

  return (
    <MobileAppShell
      screenId="P2-RECEIVING-COMPLETION-SUCCESS"
      sourceNodeId="2458:2188"
    >
      <AppHeader
        title={`${titlePrefix} ${completion.documentCode}`}
        subtitle={`${completion.sourceWarehouseName} → ${completion.destinationWarehouseName}`}
        variant="submenu"
        onBack={onDismissToList}
        backAriaLabel="Quay lại danh sách phiếu nhận"
        sourceReference="2458:2188"
      />

      <main className="flex-1 bg-[#F9FAFB]" aria-hidden="true" />

      <ReceivingSuccessDialog open onDismiss={onDismissToList} />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[24px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-[0_8px_24px_rgba(16,24,40,0.28)] text-center"
        >
          {toastMessage}
        </div>
      )}
    </MobileAppShell>
  );
};

/**
 * Unified Route Host for `/transfers/inbound/detail`.
 * Uses pure `resolveReceivingDetailViewMode` to dispatch cleanly to:
 * - ReceivingCompletionSuccessHost while post-completion Success Dialog is active (P2-F01)
 * - ReceivingReadOnlyDetailView when user opens a COMPLETED transfer from the list
 * - RfidReceivingEditorView when IN_TRANSIT + RFID
 * - NonRfidReceivingEditorView when IN_TRANSIT + NON_RFID
 * Enforces active destination warehouse context guard.
 */
export const ReceivingDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    selectedTransfer,
    pendingCompletionSuccess,
    dismissCompletionSuccess,
    toastMessage,
  } = useReceivingWorkflow();

  const viewMode = resolveReceivingDetailViewMode({
    selectedTransfer,
    activeWarehouseId: activeWarehouse.id,
    pendingCompletionSuccess,
  });

  if (viewMode === 'COMPLETION_SUCCESS' && pendingCompletionSuccess) {
    const handleDismissToList = () => {
      dismissCompletionSuccess();
      onNavigate(P2_ROUTE_PATHS.LIST);
    };

    return (
      <ReceivingCompletionSuccessHost
        completion={pendingCompletionSuccess}
        toastMessage={toastMessage}
        onDismissToList={handleDismissToList}
      />
    );
  }

  if (viewMode === 'FALLBACK' || !selectedTransfer) {
    return (
      <MobileAppShell
        screenId="P2-RECEIVING-DETAIL-FALLBACK"
        sourceNodeId="2458:620"
      >
        <AppHeader
          title="Nhận hàng"
          variant="submenu"
          onBack={() => onNavigate(P2_ROUTE_PATHS.LIST)}
          backAriaLabel="Quay lại danh sách phiếu nhận"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Chưa chọn phiếu nhận hợp lệ cho {activeWarehouse.name}
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Vui lòng quay lại danh sách phiếu nhận để chọn phiếu cần xử lý.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P2_ROUTE_PATHS.LIST)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách phiếu nhận
          </button>
        </main>
      </MobileAppShell>
    );
  }

  if (viewMode === 'READ_ONLY_DETAIL') {
    return (
      <ReceivingReadOnlyDetailView
        transfer={selectedTransfer}
        onNavigate={onNavigate}
        onBack={onBack}
      />
    );
  }

  if (viewMode === 'RFID_EDITOR') {
    return (
      <RfidReceivingEditorView
        transfer={selectedTransfer}
        activeWarehouseId={activeWarehouse.id}
        onNavigate={onNavigate}
        onBack={onBack}
      />
    );
  }

  return (
    <NonRfidReceivingEditorView
      transfer={selectedTransfer}
      onBack={onBack}
    />
  );
};
