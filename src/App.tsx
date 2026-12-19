/**
 * HMK RFID Mobile App — v2.0.0 (Phase 07 R2.0 FRS Alignment & Consolidated Business Remediation across Foundation, P1–P5, and P7–P10)
 */

import React, { useCallback, useEffect } from 'react';
import { AppNavigationGuard, AppRouter } from './app/Router';
import { TransferGoodsType } from './domain/models/transfer';
import { P8_MODULE_RENDERERS } from './modules/epc-batch/p8ModuleRenderers';
import { registerP8Routes } from './modules/epc-batch/p8Routes';
import { evaluateBatchNavigationGuard } from './modules/epc-batch/services/batchNavigationGuard';
import {
  EpcBatchProvider,
  useEpcBatch,
} from './modules/epc-batch/state/EpcBatchContext';
import { P7_MODULE_RENDERERS } from './modules/epc-disposal/p7ModuleRenderers';
import { registerP7Routes } from './modules/epc-disposal/p7Routes';
import { evaluateDisposalNavigationGuard } from './modules/epc-disposal/services/disposalNavigationGuard';
import {
  EpcDisposalProvider,
  useEpcDisposal,
} from './modules/epc-disposal/state/EpcDisposalContext';
import { P4_MODULE_RENDERERS } from './modules/epc-radar/p4ModuleRenderers';
import { registerP4Routes } from './modules/epc-radar/p4Routes';
import { EpcRadarProvider } from './modules/epc-radar/state/EpcRadarContext';
import { EPC_TRACEABILITY_MODULE_RENDERERS } from './modules/epc-traceability/epcTraceabilityModuleRenderers';
import {
  EpcTraceabilityProvider,
  useEpcTraceability,
} from './modules/epc-traceability/state/EpcTraceabilityContext';
import { P3_MODULE_RENDERERS } from './modules/location-transfer/p3ModuleRenderers';
import { registerP3Routes } from './modules/location-transfer/p3Routes';
import { evaluateLocationNavigationGuard } from './modules/location-transfer/services/locationNavigationGuard';
import {
  LocationTransferProvider,
  useLocationTransfer,
} from './modules/location-transfer/state/LocationTransferContext';
import { P10_MODULE_RENDERERS } from './modules/packing-receiving/p10ModuleRenderers';
import { registerP10Routes } from './modules/packing-receiving/p10Routes';
import { evaluateReceivingDocNavigationGuard } from './modules/packing-receiving/services/receivingNavigationGuard';
import {
  PackingReceivingProvider,
  usePackingReceiving,
} from './modules/packing-receiving/state/PackingReceivingContext';
import { P5_MODULE_RENDERERS } from './modules/stocktake/p5ModuleRenderers';
import { registerP5Routes } from './modules/stocktake/p5Routes';
import { evaluateStocktakeNavigationGuard } from './modules/stocktake/services/stocktakeNavigationGuard';
import {
  StocktakeProvider,
  useStocktake,
} from './modules/stocktake/state/StocktakeContext';
import { P2_MODULE_RENDERERS } from './modules/transfer-in/p2ModuleRenderers';
import { registerP2Routes } from './modules/transfer-in/p2Routes';
import { evaluateReceivingNavigationGuard } from './modules/transfer-in/services/receivingNavigationGuard';
import { getReceiptCodeForTransfer } from './modules/transfer-in/services/receivingSelectors';
import {
  ReceivingWorkflowProvider,
  useReceivingWorkflow,
} from './modules/transfer-in/state/ReceivingWorkflowContext';
import { TransferConfirmationDialog } from './modules/transfer-out/components/TransferConfirmationDialog';
import { P1_MODULE_RENDERERS } from './modules/transfer-out/p1ModuleRenderers';
import { registerP1Routes } from './modules/transfer-out/p1Routes';
import { evaluateTransferNavigationGuard } from './modules/transfer-out/services/navigationGuard';
import {
  TransferWorkflowProvider,
  useTransferWorkflow,
} from './modules/transfer-out/state/TransferWorkflowContext';
import { mockDomainRepository } from './services/repositories/mockRepository';
import { ensureV200DatasetMigration } from './services/repositories/v200Migration';
import { ActorPermissionProvider } from './state/auth/ActorPermissionContext';
import { WarehouseProvider } from './state/warehouse/WarehouseContext';

ensureV200DatasetMigration(mockDomainRepository);

registerP1Routes();
registerP2Routes();
registerP3Routes();
registerP4Routes();
registerP5Routes();
registerP7Routes();
registerP8Routes();
registerP10Routes();

const ALL_MODULE_RENDERERS = {
  ...P1_MODULE_RENDERERS,
  ...P2_MODULE_RENDERERS,
  ...P3_MODULE_RENDERERS,
  ...P4_MODULE_RENDERERS,
  ...P5_MODULE_RENDERERS,
  ...P7_MODULE_RENDERERS,
  ...P8_MODULE_RENDERERS,
  ...P10_MODULE_RENDERERS,
  ...EPC_TRACEABILITY_MODULE_RENDERERS,
};

const GuardedAppRouter: React.FC = () => {
  const {
    getLiveGuardState: getP1LiveGuardState,
    setHasPendingScanAttempt: setP1PendingScan,
    pendingNavigationGuard: p1PendingGuard,
    requestGuardedNavigation: requestP1Guard,
    clearPendingNavigationGuard: clearP1Guard,
    saveDraft: saveP1Draft,
    discardWorkingDraft: discardP1Draft,
    showToast: showP1Toast,
  } = useTransferWorkflow();

  const {
    selectedTransfer: p2SelectedTransfer,
    getLiveGuardState: getP2LiveGuardState,
    setHasPendingScanAttempt: setP2PendingScan,
    pendingNavigationGuard: p2PendingGuard,
    requestGuardedNavigation: requestP2Guard,
    clearPendingNavigationGuard: clearP2Guard,
    saveProgress: saveP2Progress,
    discardWorkingReceipt: discardP2Receipt,
    showToast: showP2Toast,
  } = useReceivingWorkflow();

  const {
    getLiveGuardState: getP3LiveGuardState,
    setHasPendingScanAttempt: setP3PendingScan,
    pendingNavigationGuard: p3PendingGuard,
    requestGuardedNavigation: requestP3Guard,
    clearPendingNavigationGuard: clearP3Guard,
    discardActiveOperation: discardP3Operation,
  } = useLocationTransfer();

  const {
    getLiveGuardState: getP5LiveGuardState,
    setHasPendingScanAttempt: setP5PendingScan,
    pendingNavigationGuard: p5PendingGuard,
    requestGuardedNavigation: requestP5Guard,
    clearPendingNavigationGuard: clearP5Guard,
    discardWorkingAnalysis: discardP5Analysis,
  } = useStocktake();

  const {
    getLiveGuardState: getP7LiveGuardState,
    setHasPendingScanAttempt: setP7PendingScan,
    setHasUnsavedCustomReason: setP7UnsavedCustomReason,
    pendingNavigationGuard: p7PendingGuard,
    requestGuardedNavigation: requestP7Guard,
    clearPendingNavigationGuard: clearP7Guard,
  } = useEpcDisposal();

  const {
    getLiveGuardState: getP8LiveGuardState,
    setHasPendingScanAttempt: setP8PendingScan,
    pendingNavigationGuard: p8PendingGuard,
    requestGuardedNavigation: requestP8Guard,
    clearPendingNavigationGuard: clearP8Guard,
  } = useEpcBatch();

  const {
    getLiveGuardState: getP10LiveGuardState,
    setHasPendingScanAttempt: setP10PendingScan,
    setHasPendingQuantityEdit: setP10PendingQuantityEdit,
    setScopedReceivingPlId,
    setPlDetailBackOrigin,
    pendingNavigationGuard: p10PendingGuard,
    requestGuardedNavigation: requestP10Guard,
    clearPendingNavigationGuard: clearP10Guard,
    saveCurrentDraft: saveP10Draft,
    discardWorkingEdits: discardP10Working,
    showToast: showP10Toast,
  } = usePackingReceiving();

  const { resetTraceabilityViewForListEntry } = useEpcTraceability();

  const navigationGuard = useCallback<AppNavigationGuard>(
    (fromPath, toPath, _source, proceed) => {
      // 1. Evaluate P1 outbound transfer guard using live synchronous ref state
      // so same-tick navigation after Ghi nhận / Lưu tạm / Hoàn thành / Hủy quét never reads stale closures
      const p1LiveGuard = getP1LiveGuardState();
      const p1Decision = evaluateTransferNavigationGuard({
        fromPath,
        toPath,
        hasDirtyDraft: p1LiveGuard.hasDirtyDraft,
        hasPendingScanAttempt: p1LiveGuard.hasPendingScanAttempt,
      });

      if (p1Decision.blocked && p1Decision.reason) {
        requestP1Guard(p1Decision.reason, proceed);
        return false;
      }

      // 2. Evaluate P2 inbound receiving guard using live synchronous ref state
      // so same-tick navigation after Lưu tạm / Ghi nhận / Hủy quét never reads stale closures (P2-F02, P2-F03)
      const p2LiveGuard = getP2LiveGuardState();
      const p2Decision = evaluateReceivingNavigationGuard({
        fromPath,
        toPath,
        hasDirtyReceipt: p2LiveGuard.hasDirtyReceipt,
        hasPendingScanAttempt: p2LiveGuard.hasPendingScanAttempt,
      });

      if (p2Decision.blocked && p2Decision.reason) {
        requestP2Guard(p2Decision.reason, proceed);
        return false;
      }

      // 3. Evaluate P3 location transfer guard using live synchronous ref state
      const p3LiveGuard = getP3LiveGuardState();
      const p3Decision = evaluateLocationNavigationGuard({
        fromPath,
        toPath,
        hasActiveResults: p3LiveGuard.hasActiveResults,
        hasPendingScanAttempt: p3LiveGuard.hasPendingScanAttempt,
      });

      if (p3Decision.blocked && p3Decision.reason) {
        requestP3Guard(p3Decision.reason, proceed);
        return false;
      }

      // 4. Evaluate P5 stocktake guard using live synchronous ref state
      const p5LiveGuard = getP5LiveGuardState();
      const p5Decision = evaluateStocktakeNavigationGuard({
        fromPath,
        toPath,
        hasPendingScanAttempt: p5LiveGuard.hasPendingScanAttempt,
        hasUnconfirmedAnalysis: p5LiveGuard.hasUnconfirmedAnalysis,
      });

      if (p5Decision.blocked && p5Decision.reason) {
        requestP5Guard(p5Decision.reason, proceed);
        return false;
      }

      // 5. Evaluate P7 EPC disposal guard using live synchronous ref state
      const p7LiveGuard = getP7LiveGuardState();
      const p7Decision = evaluateDisposalNavigationGuard({
        fromPath,
        toPath,
        hasPendingScanAttempt: p7LiveGuard.hasPendingScanAttempt,
        hasUnsavedCustomReason: p7LiveGuard.hasUnsavedCustomReason,
      });

      if (p7Decision.blocked && p7Decision.reason) {
        requestP7Guard(p7Decision.reason, proceed);
        return false;
      }

      // 6. Evaluate P8 EPC batch reconciliation scanner guard using live synchronous ref state
      const p8LiveGuard = getP8LiveGuardState();
      const p8Decision = evaluateBatchNavigationGuard({
        fromPath,
        toPath,
        hasPendingScanAttempt: p8LiveGuard.hasPendingScanAttempt,
      });

      if (p8Decision.blocked && p8Decision.reason) {
        requestP8Guard(p8Decision.reason, proceed);
        return false;
      }

      // 7. Evaluate P10 Packing List & Supplier Receiving guard using live synchronous ref state
      const p10LiveGuard = getP10LiveGuardState();
      const p10Decision = evaluateReceivingDocNavigationGuard({
        fromPath,
        toPath,
        hasDirtyReceipt: p10LiveGuard.hasDirtyReceipt,
        hasPendingScanAttempt: p10LiveGuard.hasPendingScanAttempt,
        hasPendingQuantityEdit: p10LiveGuard.hasPendingQuantityEdit,
      });

      if (p10Decision.blocked && p10Decision.reason) {
        requestP10Guard(p10Decision.reason, proceed);
        return false;
      }

      // FINAL-F06: Clear stale PL scope when entering global P10 lists from /packing-receiving submenu
      if (fromPath === '/packing-receiving') {
        if (toPath === '/receiving-documents') {
          setScopedReceivingPlId(null);
          setPlDetailBackOrigin('PACKING_LISTS');
        } else if (toPath === '/packing-lists') {
          setPlDetailBackOrigin('PACKING_LISTS');
        }
      }

      if (fromPath !== '/epc/history' && toPath === '/epc/history') {
        resetTraceabilityViewForListEntry();
      }

      return true;
    },
    [
      getP1LiveGuardState,
      requestP1Guard,
      getP2LiveGuardState,
      requestP2Guard,
      getP3LiveGuardState,
      requestP3Guard,
      getP5LiveGuardState,
      requestP5Guard,
      getP7LiveGuardState,
      requestP7Guard,
      getP8LiveGuardState,
      requestP8Guard,
      getP10LiveGuardState,
      requestP10Guard,
      setScopedReceivingPlId,
      setPlDetailBackOrigin,
      resetTraceabilityViewForListEntry,
    ]
  );

  // P1 Guard Handlers
  const handleP1SaveAndProceed = () => {
    if (!p1PendingGuard) return;
    const proceed = p1PendingGuard.onProceed;
    const result = saveP1Draft({ keepOpenAsPersistedDraft: false });
    clearP1Guard();
    if (!result.success) {
      showP1Toast(result.errorMessage ?? 'Không thể lưu tạm phiếu chuyển.');
      return;
    }
    showP1Toast(`Đã lưu tạm phiếu ${result.document?.documentCode ?? ''}`);
    proceed();
  };

  const handleP1DiscardAndProceed = () => {
    if (!p1PendingGuard) return;
    const proceed = p1PendingGuard.onProceed;
    if (p1PendingGuard.kind === 'PENDING_SCAN_ATTEMPT') {
      setP1PendingScan(false);
    } else {
      discardP1Draft();
    }
    clearP1Guard();
    proceed();
  };

  // P2 Guard Handlers
  const isP2RfidReceipt =
    p2SelectedTransfer?.goodsType === TransferGoodsType.RFID;

  const handleP2SaveAndProceed = () => {
    if (!p2PendingGuard) return;
    const proceed = p2PendingGuard.onProceed;
    const result = saveP2Progress();
    clearP2Guard();
    if (!result.success) {
      showP2Toast(
        result.errorMessage ?? 'Không thể lưu tạm tiến độ nhận hàng.'
      );
      return;
    }
    const code = p2SelectedTransfer
      ? getReceiptCodeForTransfer(p2SelectedTransfer)
      : '';
    showP2Toast(`Đã lưu tạm tiến độ ${code}`);
    proceed();
  };

  const handleP2DiscardAndProceed = () => {
    if (!p2PendingGuard) return;
    const proceed = p2PendingGuard.onProceed;
    if (p2PendingGuard.kind === 'P2_PENDING_SCAN_ATTEMPT') {
      setP2PendingScan(false);
    } else {
      discardP2Receipt();
    }
    clearP2Guard();
    proceed();
  };

  // P3 Guard Handlers
  const handleP3DiscardAndProceed = () => {
    if (!p3PendingGuard) return;
    const proceed = p3PendingGuard.onProceed;
    if (p3PendingGuard.kind === 'P3_PENDING_SCAN_ATTEMPT') {
      setP3PendingScan(false);
    } else {
      discardP3Operation();
    }
    clearP3Guard();
    proceed();
  };

  // P5 Guard Handlers
  const handleP5DiscardAndProceed = () => {
    if (!p5PendingGuard) return;
    const proceed = p5PendingGuard.onProceed;
    if (p5PendingGuard.kind === 'P5_PENDING_SCAN_ATTEMPT') {
      setP5PendingScan(false);
    } else {
      discardP5Analysis();
    }
    clearP5Guard();
    proceed();
  };

  // P7 Guard Handlers
  const handleP7DiscardAndProceed = () => {
    if (!p7PendingGuard) return;
    const proceed = p7PendingGuard.onProceed;
    if (p7PendingGuard.kind === 'P7_PENDING_SCAN_ATTEMPT') {
      setP7PendingScan(false);
    } else {
      setP7UnsavedCustomReason(false);
    }
    clearP7Guard();
    proceed();
  };

  // P8 Guard Handlers
  const handleP8DiscardAndProceed = () => {
    if (!p8PendingGuard) return;
    const proceed = p8PendingGuard.onProceed;
    setP8PendingScan(false);
    clearP8Guard();
    proceed();
  };

  // P10 Guard Handlers
  const handleP10SaveAndProceed = () => {
    if (!p10PendingGuard) return;
    const proceed = p10PendingGuard.onProceed;
    const res = saveP10Draft();
    clearP10Guard();
    if (!res.success) {
      showP10Toast(res.errorMessage ?? 'Không thể lưu tạm phiếu nhập.', 'error');
      return;
    }
    showP10Toast(
      `Đã lưu tạm ${res.document?.documentCode ?? ''}`,
      'info'
    );
    proceed();
  };

  const handleP10DiscardAndProceed = () => {
    if (!p10PendingGuard) return;
    const proceed = p10PendingGuard.onProceed;
    if (p10PendingGuard.kind === 'P10_PENDING_SCAN_ATTEMPT') {
      setP10PendingScan(false);
    } else {
      setP10PendingQuantityEdit(false);
      discardP10Working();
    }
    clearP10Guard();
    proceed();
  };

  return (
    <>
      <AppRouter
        moduleRenderers={ALL_MODULE_RENDERERS}
        navigationGuard={navigationGuard}
      />

      {/* Global P1 Guard Dialogs */}
      {p1PendingGuard?.kind === 'DIRTY_DRAFT' && (
        <TransferConfirmationDialog
          open
          title="Lưu thay đổi?"
          description="Phiếu chuyển hàng hiện có thay đổi chưa được lưu. Bạn muốn lưu tạm trước khi rời đi hay bỏ qua các thay đổi này?"
          confirmLabel="Lưu tạm"
          cancelLabel="Ở lại"
          confirmTone="dark"
          buttonLayout="stacked"
          secondaryActionLabel="Bỏ qua & Thoát"
          onSecondaryAction={handleP1DiscardAndProceed}
          onCancel={clearP1Guard}
          onConfirm={handleP1SaveAndProceed}
        />
      )}

      {p1PendingGuard?.kind === 'PENDING_SCAN_ATTEMPT' && (
        <TransferConfirmationDialog
          open
          title="Hủy quét?"
          sourceNodeId="192:115"
          description="Tất cả EPC đã quét sẽ không được ghi nhận."
          confirmLabel="Hủy quét"
          cancelLabel="Không"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP1Guard}
          onConfirm={handleP1DiscardAndProceed}
        />
      )}

      {/* Global P2 Guard Dialogs */}
      {p2PendingGuard?.kind === 'P2_DIRTY_RECEIPT' && (
        <TransferConfirmationDialog
          open
          title={isP2RfidReceipt ? 'Lưu tiến độ nhận hàng?' : 'Rời khỏi phiếu nhận?'}
          description={
            isP2RfidReceipt
              ? 'Phiếu nhận hàng RFID đang có tiến độ chưa lưu. Bạn muốn lưu tạm hay bỏ qua các thay đổi này?'
              : 'Số lượng thực nhận đã chỉnh sửa chưa được hoàn thành. Bạn có chắc chắn muốn rời đi không?'
          }
          confirmLabel={isP2RfidReceipt ? 'Lưu tạm' : 'Bỏ qua & Thoát'}
          cancelLabel="Ở lại"
          confirmTone={isP2RfidReceipt ? 'dark' : 'danger'}
          buttonLayout="stacked"
          secondaryActionLabel={isP2RfidReceipt ? 'Bỏ qua & Thoát' : undefined}
          onSecondaryAction={
            isP2RfidReceipt ? handleP2DiscardAndProceed : undefined
          }
          onCancel={clearP2Guard}
          onConfirm={
            isP2RfidReceipt ? handleP2SaveAndProceed : handleP2DiscardAndProceed
          }
        />
      )}

      {p2PendingGuard?.kind === 'P2_PENDING_SCAN_ATTEMPT' && (
        <TransferConfirmationDialog
          open
          title="Hủy quét?"
          description="Tất cả EPC đã quét sẽ không được ghi nhận."
          confirmLabel="Hủy quét"
          cancelLabel="Không"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP2Guard}
          onConfirm={handleP2DiscardAndProceed}
        />
      )}

      {/* Global P3 Guard Dialogs */}
      {p3PendingGuard?.kind === 'P3_PENDING_SCAN_ATTEMPT' && (
        <TransferConfirmationDialog
          open
          title="Hủy quét?"
          description="Tất cả EPC đã quét sẽ không được ghi nhận."
          confirmLabel="Hủy quét"
          cancelLabel="Không"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP3Guard}
          onConfirm={handleP3DiscardAndProceed}
        />
      )}

      {p3PendingGuard?.kind === 'P3_ACTIVE_RESULTS' && (
        <TransferConfirmationDialog
          open
          title="Hủy chuyển vị trí?"
          description="Danh sách EPC đã ghi nhận chưa được hoàn thành chuyển vị trí. Bạn có chắc chắn muốn hủy và rời đi không?"
          confirmLabel="Hủy & Thoát"
          cancelLabel="Ở lại"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP3Guard}
          onConfirm={handleP3DiscardAndProceed}
        />
      )}

      {/* Global P5 Guard Dialogs */}
      {p5PendingGuard?.kind === 'P5_PENDING_SCAN_ATTEMPT' && (
        <TransferConfirmationDialog
          open
          title="Hủy phiên quét kiểm kê?"
          description="Tất cả EPC vừa quét cho vị trí này sẽ không được ghi nhận."
          confirmLabel="Hủy quét"
          cancelLabel="Không"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP5Guard}
          onConfirm={handleP5DiscardAndProceed}
        />
      )}

      {p5PendingGuard?.kind === 'P5_UNCONFIRMED_ANALYSIS' && (
        <TransferConfirmationDialog
          open
          title="Rời khỏi kết quả quét chưa xác nhận?"
          description="Kết quả kiểm kê của vị trí hiện tại chưa được xác nhận. Nếu rời đi, phiên phân tích này sẽ bị hủy và trạng thái vị trí trước đó vẫn được giữ nguyên."
          confirmLabel="Hủy kết quả & Thoát"
          cancelLabel="Ở lại"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP5Guard}
          onConfirm={handleP5DiscardAndProceed}
        />
      )}

      {/* Global P7 Guard Dialogs */}
      {p7PendingGuard?.kind === 'P7_PENDING_SCAN_ATTEMPT' && (
        <TransferConfirmationDialog
          open
          title="Hủy quét?"
          description="Tất cả EPC đã quét sẽ không được ghi nhận."
          confirmLabel="Hủy quét"
          cancelLabel="Không"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP7Guard}
          onConfirm={handleP7DiscardAndProceed}
        />
      )}

      {p7PendingGuard?.kind === 'P7_UNSAVED_CUSTOM_REASON' && (
        <TransferConfirmationDialog
          open
          title="Bỏ thay đổi lý do chưa lưu?"
          description="Nội dung lý do xuất hủy cụ thể bạn vừa nhập chưa được nhấn “Lưu”. Nếu rời đi, nội dung chưa lưu sẽ bị bỏ qua."
          confirmLabel="Bỏ thay đổi & Rời đi"
          cancelLabel="Ở lại"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP7Guard}
          onConfirm={handleP7DiscardAndProceed}
        />
      )}

      {/* Global P8 Guard Dialog */}
      {p8PendingGuard?.kind === 'P8_PENDING_SCAN_ATTEMPT' && (
        <TransferConfirmationDialog
          open
          title="Hủy phiên quét đối soát?"
          description="Tất cả EPC vừa quét trong phiên này sẽ không được ghi nhận. Tiến độ đã lưu trước đó vẫn được giữ nguyên."
          confirmLabel="Hủy quét"
          cancelLabel="Không"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP8Guard}
          onConfirm={handleP8DiscardAndProceed}
        />
      )}

      {/* Global P10 Guard Dialogs */}
      {p10PendingGuard?.kind === 'P10_PENDING_SCAN_ATTEMPT' && (
        <TransferConfirmationDialog
          open
          title="Hủy phiên quét nhận hàng?"
          description="Tất cả EPC vừa quét cho SKU này sẽ không được ghi nhận."
          confirmLabel="Hủy quét"
          cancelLabel="Không"
          confirmTone="danger"
          buttonLayout="stacked"
          onCancel={clearP10Guard}
          onConfirm={handleP10DiscardAndProceed}
        />
      )}

      {p10PendingGuard?.kind === 'P10_DIRTY_RECEIPT' && (
        <TransferConfirmationDialog
          open
          title="Lưu tạm phiếu nhập?"
          description="Phiếu nhập hàng hiện có thay đổi chưa được lưu. Bạn muốn lưu tạm trước khi rời đi hay thoát không lưu?"
          confirmLabel="Lưu tạm"
          cancelLabel="Tiếp tục chỉnh sửa"
          confirmTone="dark"
          buttonLayout="stacked"
          secondaryActionLabel="Thoát không lưu"
          onSecondaryAction={handleP10DiscardAndProceed}
          onCancel={clearP10Guard}
          onConfirm={handleP10SaveAndProceed}
        />
      )}
    </>
  );
};

export default function App() {
  useEffect(() => {
    ensureV200DatasetMigration(mockDomainRepository);
  }, []);

  return (
    <ActorPermissionProvider>
      <WarehouseProvider>
        <TransferWorkflowProvider>
          <ReceivingWorkflowProvider>
            <LocationTransferProvider>
              <EpcRadarProvider>
                <StocktakeProvider>
                  <EpcDisposalProvider>
                    <EpcBatchProvider>
                      <PackingReceivingProvider>
                        <EpcTraceabilityProvider>
                          <GuardedAppRouter />
                        </EpcTraceabilityProvider>
                      </PackingReceivingProvider>
                    </EpcBatchProvider>
                  </EpcDisposalProvider>
                </StocktakeProvider>
              </EpcRadarProvider>
            </LocationTransferProvider>
          </ReceivingWorkflowProvider>
        </TransferWorkflowProvider>
      </WarehouseProvider>
    </ActorPermissionProvider>
  );
}
