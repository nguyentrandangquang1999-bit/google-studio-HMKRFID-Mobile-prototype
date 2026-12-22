import { CheckCircle2, ScanLine, X as CloseIcon } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import { P3SkuEpcGroup } from '../../../domain/models/locationTransfer';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
  ReturnToListGuardDecisionKind,
} from '../../../services/navigation/returnToListPolicy';
import { formatInvalidSkuRemovalSuccessToast } from '../../../services/utils/invalidSkuBulkRemovalUtils';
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
 * Phase 08 Refinement #13 (REQ-02, REQ-04, REQ-06):
 * P3 Location Transfer Result Screen (/locations/transfer/results).
 * - REQ-02: Uses "Danh sách SKU cần chuyển" wording consistently.
 * - REQ-04: Removes Local Scan ("Quét") button from SKU Cards (`allowLocalScan={false}`).
 *   Keeps "Quét bổ sung (Global Scan)", 3 tabs, EPC Detail drill-down, Single/Bulk EPC Removal,
 *   "Hoàn thành & Chuyển", "Hủy", and "Về danh sách".
 * - REQ-06: Preserves non-blank Result Screen behind LocationTransferSuccessDialog and navigates
 *   directly to Danh sách Chuyển vị trí (`/locations/transfer`) on confirmation.
 */
export const LocationTransferResultScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate }) => {
  const {
    dataset,
    destinationLocationId,
    destinationLocationPath,
    activeOperation,
    activeResultTab,
    setActiveResultTab,
    localSelectedSkuIds,
    destinationSnapshot,
    warehouseMovableCatalog,
    prepareGlobalScan,
    openEpcDetail,
    removeInvalidEpcs,
    discardActiveOperation,
    startNewLocationTransfer,
    hasPendingScanAttempt,
    isMutating,
    injectNextCompletionFailure,
    setInjectNextCompletionFailure,
    pendingCompletionSuccess,
    completeCurrentOperation,
    resetWorkflowAfterCompletion,
    toastMessage,
    showToast,
  } = useLocationTransfer();

  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);
  const [completingLoading, setCompletingLoading] = useState(false);
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
  const [invalidBulkModalOpen, setInvalidBulkModalOpen] = useState(false);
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
      return groupP3RecordedEpcsBySku([], [], {
        dataset,
        activeWarehouseId: activeWarehouse.id,
      });
    }
    return groupP3RecordedEpcsBySku(
      activeOperation.recordedValidEpcs,
      activeOperation.recordedInvalidEpcs,
      {
        dataset,
        activeWarehouseId: activeOperation.activeWarehouseId,
      }
    );
  }, [activeOperation, dataset, activeWarehouse.id]);

  const unscannedLocalSkus = useMemo(
    () =>
      computeP3UnscannedLocalSkus(
        dataset,
        localSelectedSkuIds,
        grouping,
        destinationSnapshot,
        warehouseMovableCatalog
      ),
    [
      dataset,
      localSelectedSkuIds,
      grouping,
      destinationSnapshot,
      warehouseMovableCatalog,
    ]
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
      originPath: P3_ROUTE_PATHS.RESULTS,
    });
    onNavigate(P3_ROUTE_PATHS.EPC_DETAIL);
  };

  const handleScanMoreGlobal = () => {
    if (prepareGlobalScan(P3_ROUTE_PATHS.RESULTS)) {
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

  const fallbackSetupOrListPath =
    destinationLocationId && destinationLocationPath
      ? P3_ROUTE_PATHS.SETUP
      : P3_ROUTE_PATHS.LIST;

  useEffect(() => {
    if (!activeOperation && !pendingCompletionSuccess) {
      onNavigate(fallbackSetupOrListPath);
    }
  }, [
    activeOperation,
    pendingCompletionSuccess,
    fallbackSetupOrListPath,
    onNavigate,
  ]);

  /**
   * REQ-06: Reset working state cleanly BEFORE navigating directly to Danh sách Chuyển vị trí (`/locations/transfer`).
   * Zero blank screen, zero "Chưa có kết quả quét chuyển vị trí", zero spurious discard guard.
   */
  const handleDismissSuccessToList = () => {
    resetWorkflowAfterCompletion();
    onNavigate(P3_ROUTE_PATHS.LIST);
  };

  const handleConfirmCancelOperation = () => {
    setCancelConfirmOpen(false);
    discardActiveOperation();
    onNavigate(fallbackSetupOrListPath);
  };

  const handleHeaderBack = () => {
    if (pendingCompletionSuccess) {
      handleDismissSuccessToList();
      return;
    }
    const hasRecordedWork =
      grouping.totalValidEpcCount > 0 || grouping.totalInvalidEpcCount > 0;
    if (hasRecordedWork) {
      setCancelConfirmOpen(true);
      return;
    }
    discardActiveOperation();
    onNavigate(fallbackSetupOrListPath);
  };

  if (!activeOperation && !pendingCompletionSuccess) {
    return (
      <MobileAppShell screenId="P3-RESULTS-EMPTY" sourceNodeId="2460:2235">
        <AppHeader
          title="Kết quả quét"
          variant="submenu"
          onBack={() => onNavigate(fallbackSetupOrListPath)}
          backAriaLabel="Quay lại danh sách chuyển vị trí"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Chưa có kết quả quét chuyển vị trí
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Vui lòng tạo phiếu chuyển vị trí mới hoặc quay về danh sách.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P3_ROUTE_PATHS.LIST)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách Chuyển vị trí
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const masterSourceNodeId =
    activeResultTab === 'INVALID' ? '2460:2312' : '2460:2235';
  const displayDestPath =
    activeOperation?.destinationLocationPath ??
    pendingCompletionSuccess?.destinationLocationPath ??
    '';
  const displayDestId =
    activeOperation?.destinationLocationId ??
    pendingCompletionSuccess?.destinationLocationId ??
    'COMPLETED';

  return (
    <MobileAppShell
      screenId="P3-TRANSFER-RESULTS"
      sourceNodeId={masterSourceNodeId}
    >
      <AppHeader
        title="Kết quả quét"
        variant="submenu"
        onBack={handleHeaderBack}
        backAriaLabel="Quay lại thiết lập chuyển vị trí"
        sourceReference={masterSourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[16px] pb-[96px] space-y-[14px]">
        {/* SECTION 1: Destination Information Panel */}
        <LocationDestinationPanel path={displayDestPath} variant="result" />

        {/* Quick Global Scan Continuation without losing prior results */}
        <div className="space-y-[6px]">
          <button
            type="button"
            data-scan-action="Quét bổ sung (Global Scan)"
            disabled={Boolean(pendingCompletionSuccess)}
            onClick={handleScanMoreGlobal}
            className="w-full min-h-[44px] px-[14px] rounded-[10px] border border-[#00A63E] bg-white hover:bg-[#F0FDF4] text-[#008236] text-[13.5px] font-semibold flex items-center justify-center gap-[6px] transition-colors cursor-pointer disabled:opacity-50"
          >
            <ScanLine size={16} aria-hidden="true" />
            <span>Quét chung (Global Scan)</span>
          </button>
          <p className="text-[12px] leading-[16px] text-[#6A7282] text-center">
            Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
          </p>
        </div>

        {/* SECTION 2–6: Unified 3-Tab Result Panel — NO Local Scan CTA on Result Screen (REQ-04) */}
        <LocationTransferResultPanel
          destinationKey={`${activeWarehouse.id}::${displayDestId}`}
          grouping={grouping}
          unscannedLocalSkus={unscannedLocalSkus}
          activeTab={activeResultTab}
          onTabChange={setActiveResultTab}
          onOpenGroupDetail={handleOpenGroupDetail}
          onOpenUnscannedSkuDetail={(sku) => {
            openEpcDetail({
              skuKey: sku.skuId,
              mode: 'UNSCANNED',
              originPath: P3_ROUTE_PATHS.RESULTS,
            });
            onNavigate(P3_ROUTE_PATHS.EPC_DETAIL);
          }}
          allowLocalScan={false}
          allowBulkSkuManagement={false}
          allowBulkInvalidRemoval={!pendingCompletionSuccess}
          preservedExpectedSkuIds={localSelectedSkuIds}
          invalidBulkDisabled={
            Boolean(pendingCompletionSuccess) || completingLoading || isMutating
          }
          onBulkRemoveInvalidEpcs={(epcCodes, impact) => {
            removeInvalidEpcs(epcCodes);
            showToast(
              formatInvalidSkuRemovalSuccessToast(
                impact.invalidEpcToDeleteCount,
                impact.retainedValidEpcCount
              )
            );
          }}
          onInvalidBulkModalOpenChange={setInvalidBulkModalOpen}
          sectionTitle={`Danh sách SKU cần chuyển (${grouping.distinctSkuCount} SKU)`}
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

      {/* Global Floating Action Menu (NO Lưu tạm per P3 rules) */}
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
            disabled: Boolean(pendingCompletionSuccess),
          },
          createReturnToListFabAction(
            () => {
              const hasWork =
                grouping.totalValidEpcCount > 0 ||
                grouping.totalInvalidEpcCount > 0;
              const decision = evaluateReturnToListGuard({
                lifecycle: 'NEW_WORKING',
                hasUncompletedWorkingSession: hasWork,
                canSaveDraft: false,
              });
              if (decision.kind === 'DIRECT_NAVIGATE') {
                discardActiveOperation();
                startNewLocationTransfer();
                onNavigate(resolveModuleReturnDestination('P3'));
                return;
              }
              setReturnGuardKind(decision.kind);
            },
            {
              id: 'p3-results-return-to-list',
              disabled: completingLoading || isMutating,
            }
          ),
        ]}
        hidden={
          confirmCompleteOpen ||
          completingLoading ||
          Boolean(pendingCompletionSuccess) ||
          Boolean(failureReason) ||
          cancelConfirmOpen ||
          Boolean(returnGuardKind) ||
          invalidBulkModalOpen
        }
        sourceNodeId={masterSourceNodeId}
      />

      <LocationTransferConfirmationDialog
        open={confirmCompleteOpen}
        validEpcCount={grouping.totalValidEpcCount}
        destinationPath={displayDestPath}
        onCancel={() => setConfirmCompleteOpen(false)}
        onConfirm={handleConfirmComplete}
      />

      <LocationTransferLoadingDialog open={completingLoading} />

      {/* REQ-06: Rendered cleanly OVER the non-blank Result Screen; CTA navigates directly to P3 List */}
      <LocationTransferSuccessDialog
        open={Boolean(pendingCompletionSuccess)}
        movedCount={pendingCompletionSuccess?.movedCount ?? 0}
        destinationPath={pendingCompletionSuccess?.destinationLocationPath ?? ''}
        documentCode={pendingCompletionSuccess?.documentCode}
        ctaLabel="Về danh sách"
        onConfirm={handleDismissSuccessToList}
      />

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

      <ReturnToListGuardDialog
        open={Boolean(returnGuardKind)}
        kind={returnGuardKind}
        canSaveDraft={false}
        customTitle="Về danh sách Chuyển vị trí?"
        customDescription="Kết quả quét chuyển vị trí hiện tại chưa được hoàn thành. Nếu quay về ngay bây giờ, dữ liệu quét tạm sẽ bị hủy."
        discardAndReturnLabel="Rời đi & Về danh sách"
        onStay={() => setReturnGuardKind(null)}
        onDiscardAndReturn={() => {
          setReturnGuardKind(null);
          discardActiveOperation();
          startNewLocationTransfer();
          onNavigate(resolveModuleReturnDestination('P3'));
        }}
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
};
