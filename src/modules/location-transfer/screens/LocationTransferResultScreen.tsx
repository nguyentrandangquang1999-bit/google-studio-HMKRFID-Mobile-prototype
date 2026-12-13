import { CheckCircle2, ScanLine, X as CloseIcon } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { P3SkuEpcGroup } from '../../../domain/models/locationTransfer';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { LocationDestinationPanel } from '../components/LocationDestinationPanel';
import {
  LocationTransferConfirmationDialog,
  LocationTransferFailureDialog,
  LocationTransferLoadingDialog,
  LocationTransferSuccessDialog,
} from '../components/LocationDialogs';
import { LocationTransferResultPanel } from '../components/LocationTransferResultPanel';
import { P3_ROUTE_PATHS } from '../p3Routes';
import { evaluateLocationTransferEligibilityAgainstDataset } from '../services/locationTransferService';
import {
  computeP3UnscannedLocalSkus,
  groupP3RecordedEpcsBySku,
} from '../services/locationTransferValidation';
import { useLocationTransfer } from '../state/LocationTransferContext';

/**
 * Updated 29/04 Master Grouped Result Screen + Phase 07 R2.2 Unified 3-Tab Model.
 * Master Visual Authority: 2460:2235 (Hợp lệ) & 2460:2312 (Không hợp lệ).
 * UX Override Authority: HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0 & HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0.
 * - Canonical 3 tabs: Chưa quét / Hợp lệ / Không hợp lệ.
 * - Chưa quét is presentation-only and NEVER blocks "Hoàn thành & Chuyển".
 * - Global Scan & Local Scan merge into the unified working state without losing prior scans.
 * - Sticky stacked 52px / 14px-radius footer ("Hoàn thành & Chuyển" + "Hủy"). NO Lưu tạm.
 */
export const LocationTransferResultScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate, onBack }) => {
  const {
    dataset,
    activeOperation,
    activeResultTab,
    setActiveResultTab,
    localSelectedSkuIds,
    removeLocalScanSku,
    prepareGlobalScan,
    prepareLocalScan,
    openEpcDetail,
    discardActiveOperation,
    hasPendingScanAttempt,
    isMutating,
    injectNextCompletionFailure,
    setInjectNextCompletionFailure,
    pendingCompletionSuccess,
    completeCurrentOperation,
    resetWorkflowAfterCompletion,
    toastMessage,
  } = useLocationTransfer();

  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);
  const [completingLoading, setCompletingLoading] = useState(false);
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const completingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (completingTimerRef.current) {
        clearTimeout(completingTimerRef.current);
      }
    };
  }, []);

  const grouping = useMemo(() => {
    if (!activeOperation) {
      return groupP3RecordedEpcsBySku([], []);
    }
    return groupP3RecordedEpcsBySku(
      activeOperation.recordedValidEpcs,
      activeOperation.recordedInvalidEpcs
    );
  }, [activeOperation]);

  const unscannedLocalSkus = useMemo(
    () =>
      computeP3UnscannedLocalSkus(dataset, localSelectedSkuIds, grouping),
    [dataset, localSelectedSkuIds, grouping]
  );

  // Live domain eligibility check (never bypassed by search filter; Chưa quét is never a blocker)
  const eligibility = useMemo(() => {
    if (!activeOperation) {
      return { eligible: false };
    }
    return evaluateLocationTransferEligibilityAgainstDataset(dataset, {
      operationId: activeOperation.operationId,
      activeWarehouseId: activeWarehouse.id,
      destinationLocationId: activeOperation.destinationLocationId,
      scanMode: activeOperation.scanMode,
      selectedSkuId: activeOperation.selectedSkuId,
      recordedValidEpcs: activeOperation.recordedValidEpcs,
      recordedInvalidEpcs: activeOperation.recordedInvalidEpcs,
      hasPendingScanAttempt,
    });
  }, [dataset, activeOperation, activeWarehouse.id, hasPendingScanAttempt]);

  const canComplete =
    Boolean(activeOperation) &&
    !pendingCompletionSuccess &&
    !isMutating &&
    !completingLoading &&
    grouping.totalInvalidEpcCount === 0 &&
    grouping.totalValidEpcCount > 0 &&
    eligibility.eligible;

  const handleOpenGroupDetail = (group: P3SkuEpcGroup) => {
    openEpcDetail({
      skuKey: group.skuKey,
      mode: group.invalidCount > 0 ? 'INVALID' : 'VALID',
    });
    onNavigate(P3_ROUTE_PATHS.EPC_DETAIL);
  };

  const handleScanMoreGlobal = () => {
    if (prepareGlobalScan()) {
      onNavigate(P3_ROUTE_PATHS.EPC_SCANNER);
    }
  };

  const handleScanLocalSku = (skuId: string, skuCode: string) => {
    if (prepareLocalScan(skuId, skuCode)) {
      onNavigate(P3_ROUTE_PATHS.EPC_SCANNER);
    }
  };

  const handleConfirmComplete = () => {
    if (!canComplete || completingLoading || isMutating) return;
    setConfirmCompleteOpen(false);
    setCompletingLoading(true);
    completingTimerRef.current = setTimeout(() => {
      completingTimerRef.current = null;
      const result = completeCurrentOperation();
      setCompletingLoading(false);
      if (!result.success) {
        setFailureReason(
          result.errorMessage ?? 'Không thể hoàn thành chuyển vị trí.'
        );
      }
    }, 350);
  };

  const handleDismissSuccessAndReset = () => {
    resetWorkflowAfterCompletion();
    onNavigate(P3_ROUTE_PATHS.SETUP);
  };

  const handleConfirmCancelOperation = () => {
    setCancelConfirmOpen(false);
    discardActiveOperation();
    onNavigate(P3_ROUTE_PATHS.SETUP);
  };

  if (pendingCompletionSuccess) {
    return (
      <MobileAppShell
        screenId="P3-LOCATION-TRANSFER-SUCCESS"
        sourceNodeId="2458:4163"
      >
        <AppHeader
          title="Kết quả quét"
          variant="submenu"
          onBack={handleDismissSuccessAndReset}
          backAriaLabel="Quay lại màn chuyển vị trí"
          sourceReference="2458:4163"
        />
        <main className="flex-1 bg-[#F9FAFB]" aria-hidden="true" />
        <LocationTransferSuccessDialog
          open
          movedCount={pendingCompletionSuccess.movedCount}
          destinationPath={pendingCompletionSuccess.destinationLocationPath}
          onConfirm={handleDismissSuccessAndReset}
        />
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
  }

  if (!activeOperation) {
    return (
      <MobileAppShell screenId="P3-RESULTS-EMPTY" sourceNodeId="2460:2235">
        <AppHeader
          title="Kết quả quét"
          variant="submenu"
          onBack={() => onNavigate(P3_ROUTE_PATHS.SETUP)}
          backAriaLabel="Quay lại màn chuyển vị trí"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Chưa có kết quả quét chuyển vị trí
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Vui lòng chọn vị trí đích và quét EPC để bắt đầu.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P3_ROUTE_PATHS.SETUP)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về màn Chuyển vị trí
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const masterSourceNodeId =
    activeResultTab === 'INVALID' ? '2460:2312' : '2460:2235';

  return (
    <MobileAppShell
      screenId="P3-TRANSFER-RESULTS"
      sourceNodeId={masterSourceNodeId}
    >
      <AppHeader
        title="Kết quả quét"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại thiết lập chuyển vị trí"
        sourceReference={masterSourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[16px] pb-[96px] space-y-[14px]">
        {/* SECTION 1: Destination Information Panel */}
        <LocationDestinationPanel
          path={activeOperation.destinationLocationPath}
          variant="result"
        />

        {/* Quick Global Scan Continuation without losing prior results */}
        <button
          type="button"
          onClick={handleScanMoreGlobal}
          className="w-full h-[40px] px-[14px] rounded-[10px] border border-[#00A63E] bg-white hover:bg-[#F0FDF4] text-[#008236] text-[13px] font-semibold flex items-center justify-center gap-[6px] transition-colors cursor-pointer"
        >
          <ScanLine size={16} aria-hidden="true" />
          <span>Quét bổ sung (Global Scan)</span>
        </button>

        {/* SECTION 2–6: Unified 3-Tab Result Panel (Chưa quét / Hợp lệ / Không hợp lệ) */}
        <LocationTransferResultPanel
          destinationKey={`${activeWarehouse.id}::${activeOperation.destinationLocationId}`}
          grouping={grouping}
          unscannedLocalSkus={unscannedLocalSkus}
          activeTab={activeResultTab}
          onTabChange={setActiveResultTab}
          onOpenGroupDetail={handleOpenGroupDetail}
          onStartLocalScan={handleScanLocalSku}
          onRemoveLocalSku={removeLocalScanSku}
          sectionTitle={`Danh sách EPC để chuyển (${grouping.distinctSkuCount} SKU)`}
        />

        {/* Compact Prototype Controlled-Failure Toggle for DEMO 16 */}
        <section className="pt-[4px]">
          <label className="inline-flex items-center gap-[8px] text-[12px] text-[#6A7282] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={injectNextCompletionFailure}
              onChange={(e) => setInjectNextCompletionFailure(e.target.checked)}
              className="w-[15px] h-[15px] rounded border-[#D1D5DC]"
            />
            <span>Mô phỏng lỗi hoàn thành giao dịch lần tới (DEMO 16)</span>
          </label>
        </section>
      </main>

      {/* R2.4 Global Floating Action Menu (replaces stacked bottom footer; NO Lưu tạm per P3 rules) */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'p3-complete-transfer',
            label: 'Hoàn thành & Chuyển',
            icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
            onClick: () => setConfirmCompleteOpen(true),
            variant: 'primary',
            disabled: !canComplete,
            disabledReason: !canComplete
              ? grouping.totalInvalidEpcCount > 0
                ? 'Cần xử lý hết EPC không hợp lệ trước khi chuyển'
                : 'Cần ít nhất 1 EPC hợp lệ để chuyển vị trí'
              : undefined,
          },
          {
            id: 'p3-cancel-transfer',
            label: 'Hủy',
            icon: <CloseIcon className="w-[17px] h-[17px]" />,
            onClick: () => setCancelConfirmOpen(true),
            variant: 'secondary',
          },
        ]}
        hidden={
          confirmCompleteOpen ||
          completingLoading ||
          Boolean(failureReason) ||
          cancelConfirmOpen
        }
        sourceNodeId={masterSourceNodeId}
      />

      <LocationTransferConfirmationDialog
        open={confirmCompleteOpen}
        validEpcCount={grouping.totalValidEpcCount}
        destinationPath={activeOperation.destinationLocationPath}
        onCancel={() => setConfirmCompleteOpen(false)}
        onConfirm={handleConfirmComplete}
      />

      <LocationTransferLoadingDialog open={completingLoading} />

      <LocationTransferFailureDialog
        open={Boolean(failureReason)}
        reason={failureReason ?? ''}
        onDismiss={() => setFailureReason(null)}
      />

      <TransferConfirmationDialog
        open={cancelConfirmOpen}
        title="Hủy chuyển vị trí?"
        description="Kết quả quét sẽ không được lưu."
        confirmLabel="Hủy thao tác"
        cancelLabel="Tiếp tục"
        confirmTone="danger"
        buttonLayout="stacked"
        onCancel={() => setCancelConfirmOpen(false)}
        onConfirm={handleConfirmCancelOperation}
      />
    </MobileAppShell>
  );
};
