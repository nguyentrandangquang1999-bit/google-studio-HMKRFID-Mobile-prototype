import { AlertTriangle, CheckCircle2, ScanLine } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppRoutePath } from '../../../app/RouteRegistry';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  CompactSaveIndicator,
  DraftRecoveryDialog,
} from '../../../components/shared/DraftRecoveryControls';
import {
  DraftCancellationConfirmationDialog,
  EpcSearchEmptyState,
} from '../../../components/shared/EpcListStandardControls';
import {
  SkuListSearchFilterBar,
  SkuSortFilterSheet,
  useScopedSkuPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  TransferDocument,
  TransferReceivingProgressStatus,
} from '../../../domain/models/transfer';
import {
  buildPresentationScopeKey,
  processSkuListPresentation,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
} from '../../../services/utils/epcSortFilterUtils';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { ReceivingActionFooter } from '../components/ReceivingActionFooter';
import { ReceivingDetailMetadata } from '../components/ReceivingDetailMetadata';
import {
  ReceivingFailureDialog,
  ReceivingLoadingDialog,
  RfidReceiptConfirmDialog,
} from '../components/ReceivingDialogs';
import { ReceivingGroupedSkuCard } from '../components/ReceivingGroupedSkuCard';
import { ReceivingResultTabs } from '../components/ReceivingResultTabs';
import { P2_ROUTE_PATHS } from '../p2Routes';
import {
  computeReceivingSkuGroups,
  getReceiptCodeForTransfer,
  ReceivingSkuGroup,
} from '../services/receivingSelectors';
import {
  buildP2CancellationReviewSignature,
  evaluateRfidReceiptEligibilityAgainstDataset,
} from '../services/transferInboundService';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';

export interface RfidReceivingEditorViewProps {
  transfer: TransferDocument;
  activeWarehouseId: string;
  onNavigate: (target: AppRoutePath) => void;
  onBack: () => void;
}

/**
 * Updated 29/04 Master RFID Receiving Editor (Nodes 2682:2, 2682:134, 2682:355,
 * plus cascading states 2458:806, 2458:891, 2458:970, 2458:1833, 2458:1930).
 */
export const RfidReceivingEditorView: React.FC<
  RfidReceivingEditorViewProps
> = ({ transfer, activeWarehouseId, onNavigate, onBack }) => {
  const {
    dataset,
    workingReceipt,
    activeResultTab,
    setActiveResultTab,
    hasPendingScanAttempt,
    isMutating,
    injectNextCompletionFailure,
    setInjectNextCompletionFailure,
    controlledFailureReason,
    setControlledFailureReason,
    openEpcDetail,
    saveProgress,
    cancelReceivingDraft,
    completeRfid,
    showToast,
    toastMessage,
    saveIndicatorState,
    pendingRecovery,
    restorePendingRecovery,
    discardPendingRecovery,
    dismissRecoveryDialog,
    retrySaveRecovery,
  } = useReceivingWorkflow();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [shortageConfirmOpen, setShortageConfirmOpen] = useState(false);
  const [cancelDraftOpen, setCancelDraftOpen] = useState(false);
  const [cancelReviewSignature, setCancelReviewSignature] = useState<
    string | null
  >(null);
  const [completingLoading, setCompletingLoading] = useState(false);
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [recoveredFromFailure, setRecoveredFromFailure] = useState(false);
  const completingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (completingTimerRef.current) {
        clearTimeout(completingTimerRef.current);
      }
    };
  }, []);

  const sourceWarehouseName =
    dataset.warehouses.find((w) => w.id === transfer.sourceWarehouseId)?.name ??
    transfer.sourceWarehouseId;
  const destWarehouseName =
    dataset.warehouses.find((w) => w.id === transfer.destinationWarehouseId)
      ?.name ?? transfer.destinationWarehouseId;

  const recordedValidEpcs = workingReceipt?.recordedValidEpcs ?? [];
  const recordedUnexpectedEligibleEpcs =
    workingReceipt?.recordedUnexpectedEligibleEpcs ?? [];
  const recordedInvalidEpcs = workingReceipt?.recordedInvalidEpcs ?? [];
  const dispatchedEpcs = transfer.handoff?.dispatchedEpcs ?? [];

  const grouped = useMemo(
    () =>
      computeReceivingSkuGroups(
        dispatchedEpcs,
        recordedValidEpcs,
        recordedInvalidEpcs
      ),
    [dispatchedEpcs, recordedValidEpcs, recordedInvalidEpcs]
  );

  const skuScopeKey = buildPresentationScopeKey({
    moduleId: 'P2_RFID_EDITOR_SKU',
    warehouseId: activeWarehouseId,
    documentId: transfer.id,
    tabId: activeResultTab,
  });
  const skuPresentation = useScopedSkuPresentation(skuScopeKey);
  const [skuFilterSheetOpen, setSkuFilterSheetOpen] = useState(false);

  const currentTabGroups =
    activeResultTab === 'UNSCANNED'
      ? grouped.unscannedGroups
      : activeResultTab === 'VALID'
        ? grouped.validGroups
        : grouped.invalidGroups;

  const presentedGroups = useMemo(
    () =>
      processSkuListPresentation({
        items: currentTabGroups,
        descriptor: {
          getId: (g) => g.skuKey,
          getSkuCode: (g) => g.skuCode,
          getProductName: (g) => g.skuName,
          getExpectedCount: (g) => g.expectedCount,
          getValidCount: (g) => g.validCount,
          getInvalidCount: (g) => g.invalidCount,
          getUnscannedCount: (g) => g.missingCount,
          getMissingCount: (g) => g.missingCount,
        },
        searchQuery: skuPresentation.searchQuery,
        sortKey: skuPresentation.sortKey,
        filters: skuPresentation.filters,
      }),
    [
      currentTabGroups,
      skuPresentation.searchQuery,
      skuPresentation.sortKey,
      skuPresentation.filters,
    ]
  );

  const skuSortOptions: Array<{ key: SkuSortKey; label: string }> = [
    { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
    { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
    { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
    { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
    { key: 'DISCREPANCY_DESC', label: SKU_SORT_LABELS.DISCREPANCY_DESC },
    { key: 'UNSCANNED_DESC', label: SKU_SORT_LABELS.UNSCANNED_DESC },
    { key: 'VALID_DESC', label: SKU_SORT_LABELS.VALID_DESC },
    { key: 'INVALID_DESC', label: SKU_SORT_LABELS.INVALID_DESC },
  ];
  const skuFilterTags: SkuFilterTag[] =
    activeResultTab === 'INVALID'
      ? ['HAS_INVALID', 'SHORTAGE']
      : activeResultTab === 'UNSCANNED'
        ? ['HAS_UNSCANNED', 'SHORTAGE']
        : ['MATCHED', 'SHORTAGE'];

  const eligibility = useMemo(
    () =>
      evaluateRfidReceiptEligibilityAgainstDataset(dataset, {
        transferId: transfer.id,
        activeWarehouseId,
        recordedValidEpcs,
        recordedUnexpectedEligibleEpcs,
        recordedInvalidEpcs,
        hasPendingScanAttempt,
      }),
    [
      dataset,
      transfer.id,
      activeWarehouseId,
      recordedValidEpcs,
      recordedUnexpectedEligibleEpcs,
      recordedInvalidEpcs,
      hasPendingScanAttempt,
    ]
  );

  const canCompleteOrConfirmShortage =
    eligibility.eligible || Boolean(eligibility.requiresShortageConfirmation);

  const sourceNodeId = recoveredFromFailure
    ? '2458:1930'
    : activeResultTab === 'INVALID'
      ? '2682:355'
      : activeResultTab === 'VALID'
        ? eligibility.eligible
          ? '2458:1833'
          : '2682:134'
        : '2682:2';

  const handleOpenSkuDetail = (group: ReceivingSkuGroup) => {
    if (group.classification === 'VALID_COMPLETE') {
      openEpcDetail({
        transferId: transfer.id,
        skuKey: group.skuKey,
        mode: 'VALID',
        readOnly: false,
      });
      onNavigate(P2_ROUTE_PATHS.EPC_DETAIL);
    } else if (group.classification === 'INVALID_OR_MIXED') {
      openEpcDetail({
        transferId: transfer.id,
        skuKey: group.skuKey,
        mode: 'INVALID',
        readOnly: false,
      });
      onNavigate(P2_ROUTE_PATHS.EPC_DETAIL);
    }
  };

  const hasPersistedReceivingDraft = Boolean(
    transfer.receipt &&
      (transfer.receipt.progressStatus === TransferReceivingProgressStatus.SAVED ||
        transfer.receipt.progressStatus === TransferReceivingProgressStatus.IN_PROGRESS)
  );

  const handleSaveProgress = () => {
    const result = saveProgress();
    if (!result.success) {
      showToast(result.errorMessage ?? 'Không thể lưu tạm phiếu nhận.');
      return;
    }
    showToast(`Đã lưu tạm tiến độ ${getReceiptCodeForTransfer(transfer)}`);
    onNavigate(P2_ROUTE_PATHS.LIST);
  };

  const handleOpenCancelDraft = () => {
    if (!workingReceipt) return;
    const sig = buildP2CancellationReviewSignature({
      transferId: transfer.id,
      baseUpdatedAt: workingReceipt.baseUpdatedAt,
      recordedValidEpcs: workingReceipt.recordedValidEpcs,
      recordedUnexpectedEligibleEpcs:
        workingReceipt.recordedUnexpectedEligibleEpcs,
      recordedInvalidEpcs: workingReceipt.recordedInvalidEpcs,
      nonRfidActualLines: [],
    });
    setCancelReviewSignature(sig);
    setCancelDraftOpen(true);
  };

  const handleConfirmCancelDraft = () => {
    if (isMutating || completingLoading) return;
    setCancelDraftOpen(false);
    const result = cancelReceivingDraft({
      reviewedPayloadSignature: cancelReviewSignature ?? undefined,
      expectedBaseUpdatedAt: workingReceipt?.baseUpdatedAt,
    });
    if (!result.success) {
      showToast(result.message ?? 'Không thể hủy phiếu nhận tạm.');
      return;
    }
    showToast(
      `Đã hủy phiếu nhận tạm ${result.cancelledAttempt?.receiptCode ?? ''} (phiếu chuyển vẫn giữ trạng thái Đang đi).`
    );
  };

  const [reviewedShortageSig, setReviewedShortageSig] = useState<
    string | undefined
  >(undefined);

  const executeCompletion = (shortageConfirmed: boolean) => {
    if (completingLoading || isMutating) return;
    setConfirmOpen(false);
    setShortageConfirmOpen(false);
    setCompletingLoading(true);
    completingTimerRef.current = setTimeout(() => {
      completingTimerRef.current = null;
      const result = completeRfid({
        shortageConfirmed,
        reviewedShortageSignature: shortageConfirmed
          ? reviewedShortageSig
          : undefined,
      });
      setCompletingLoading(false);
      if (!result.success) {
        setFailureReason(
          result.errorMessage ?? 'Không thể hoàn thành phiếu nhận.'
        );
      }
    }, 350);
  };

  const handleRequestComplete = () => {
    if (eligibility.requiresShortageConfirmation) {
      setReviewedShortageSig(eligibility.shortageSignature);
      setShortageConfirmOpen(true);
      return;
    }
    setReviewedShortageSig(undefined);
    setConfirmOpen(true);
  };

  const handleRetryAfterFailure = () => {
    setFailureReason(null);
    setRecoveredFromFailure(true);
  };

  const blockingHelper = !canCompleteOrConfirmShortage
    ? eligibility.errorMessage ??
      'Vui lòng xử lý tất cả EPC không hợp lệ trước khi hoàn thành'
    : eligibility.requiresShortageConfirmation
      ? `Còn thiếu ${grouped.totalMissingEpcCount} EPC dự kiến — nhấn Hoàn thành để xác nhận nhận thiếu`
      : null;

  return (
    <MobileAppShell
      screenId="P2-RFID-RECEIVING-EDITOR"
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={`Phiếu Nhận ${transfer.documentCode}`}
        subtitle={`${sourceWarehouseName} → ${destWarehouseName}`}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại danh sách phiếu nhận"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] flex flex-col">
        {/* Common Transfer Metadata */}
        <ReceivingDetailMetadata
          status={transfer.status}
          goodsType={transfer.goodsType}
          createdByName={transfer.createdByName}
          createdAt={transfer.createdAt}
          receivedByName={transfer.receivedByName}
          receivedAt={transfer.receivedAt}
        />

        {/* Góp ý #8 Compact Save Indicator */}
        <div className="px-[16px] pt-[10px]">
          <CompactSaveIndicator
            status={saveIndicatorState.status}
            lastBusinessSavedAt={saveIndicatorState.lastBusinessSavedAt}
            recoverySavedAt={saveIndicatorState.recoverySavedAt}
            errorMessage={saveIndicatorState.errorMessage}
            onRetryRecoverySave={retrySaveRecovery}
          />
        </div>

        {/* Global Scan Section (Updated 29/04 Master UI) */}
        <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[16px]">
          <h2 className="text-[15px] font-semibold text-[#101828]">
            Quét hàng loạt
          </h2>
          <button
            type="button"
            onClick={() => onNavigate(P2_ROUTE_PATHS.SCANNER)}
            className="mt-[10px] w-full h-[48px] rounded-[12px] bg-[#00A63E] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] hover:bg-[#008236] active:bg-[#0D542B] transition-colors cursor-pointer"
          >
            <ScanLine size={20} />
            <span>Quét chung (Global Scan)</span>
          </button>
          <p className="mt-[8px] text-[12px] text-[#6A7282] text-center">
            Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
          </p>
        </section>

        {/* Expected SKU/EPC Result Area */}
        <section className="flex-1 flex flex-col">
          <div className="px-[16px] pt-[16px] pb-[10px]">
            <h2 className="text-[15px] font-semibold text-[#101828]">
              Danh sách SKU/EPC dự kiến
            </h2>
          </div>

          <ReceivingResultTabs
            activeTab={activeResultTab}
            unscannedGroupCount={grouped.unscannedGroups.length}
            validGroupCount={grouped.validGroups.length}
            invalidGroupCount={grouped.invalidGroups.length}
            onSelectTab={setActiveResultTab}
          />

          <div className="px-[16px] py-[14px] space-y-[12px] flex-1">
            {currentTabGroups.length > 0 && (
              <SkuListSearchFilterBar
                value={skuPresentation.searchQuery}
                onChange={skuPresentation.setSearchQuery}
                totalCount={presentedGroups.totalCount}
                visibleCount={presentedGroups.visibleCount}
                activeSortFilterCount={skuPresentation.activeSortFilterCount}
                activeSortKey={skuPresentation.sortKey}
                onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
                onResetSortFilter={skuPresentation.resetSortAndFilters}
              />
            )}

            {activeResultTab === 'UNSCANNED' && (
              <>
                {grouped.unscannedGroups.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-[16px] py-[28px] text-center">
                    <CheckCircle2
                      size={28}
                      className="mx-auto text-[#00A63E]"
                    />
                    <p className="mt-[8px] text-[14px] font-medium text-[#101828]">
                      Không còn EPC chưa quét
                    </p>
                  </div>
                ) : presentedGroups.visibleItems.length === 0 ? (
                  <EpcSearchEmptyState
                    onClearSearch={() => {
                      skuPresentation.clearSearch();
                      skuPresentation.resetSortAndFilters();
                    }}
                  />
                ) : (
                  presentedGroups.visibleItems.map((group) => (
                    <ReceivingGroupedSkuCard key={group.skuKey} group={group} />
                  ))
                )}
              </>
            )}

            {activeResultTab === 'VALID' && (
              <>
                {grouped.validGroups.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-[16px] py-[32px] text-center">
                    <p className="text-[15px] font-semibold text-[#101828]">
                      Chưa có EPC nào
                    </p>
                    <p className="mt-[4px] text-[13px] text-[#6A7282]">
                      Nhấn &quot;Quét chung&quot; để bắt đầu bạn nha!
                    </p>
                  </div>
                ) : presentedGroups.visibleItems.length === 0 ? (
                  <EpcSearchEmptyState
                    onClearSearch={() => {
                      skuPresentation.clearSearch();
                      skuPresentation.resetSortAndFilters();
                    }}
                  />
                ) : (
                  presentedGroups.visibleItems.map((group) => (
                    <ReceivingGroupedSkuCard
                      key={group.skuKey}
                      group={group}
                      onSelect={handleOpenSkuDetail}
                    />
                  ))
                )}
              </>
            )}

            {activeResultTab === 'INVALID' && (
              <>
                {grouped.invalidGroups.length > 0 && (
                  <div className="rounded-[12px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[12px] flex items-start gap-[10px]">
                    <AlertTriangle
                      size={18}
                      className="text-[#E7000B] shrink-0 mt-[1px]"
                    />
                    <p className="text-[13px] font-medium leading-[18px] text-[#C10007]">
                      Phải xử lý tất cả EPC &apos;Không hợp lệ&apos; trước khi
                      Hoàn thành
                    </p>
                  </div>
                )}

                {grouped.invalidGroups.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-[16px] py-[32px] text-center">
                    <p className="text-[14px] font-medium text-[#4A5565]">
                      Không có EPC không hợp lệ
                    </p>
                  </div>
                ) : presentedGroups.visibleItems.length === 0 ? (
                  <EpcSearchEmptyState
                    onClearSearch={() => {
                      skuPresentation.clearSearch();
                      skuPresentation.resetSortAndFilters();
                    }}
                  />
                ) : (
                  presentedGroups.visibleItems.map((group) => (
                    <ReceivingGroupedSkuCard
                      key={group.skuKey}
                      group={group}
                      onSelect={handleOpenSkuDetail}
                    />
                  ))
                )}
              </>
            )}

            {/* Quiet collapsible BA Demo Control for DEMO 10 (Controlled Failure / Retry) */}
            <details className="pt-[8px]">
              <summary className="text-[12px] text-[#6A7282] cursor-pointer select-none">
                Kịch bản kiểm thử lỗi hoàn thành (Demo)
              </summary>
              <div className="mt-[8px] bg-white border border-[#E5E7EB] rounded-[10px] p-[12px] space-y-[8px]">
                <label className="flex items-center gap-[8px] text-[13px] text-[#364153] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={injectNextCompletionFailure}
                    onChange={(e) =>
                      setInjectNextCompletionFailure(e.target.checked)
                    }
                    className="w-[16px] h-[16px] accent-[#155DFC]"
                  />
                  <span>Giả lập lỗi ở lần nhấn Hoàn thành tiếp theo</span>
                </label>
                {injectNextCompletionFailure && (
                  <input
                    type="text"
                    value={controlledFailureReason}
                    onChange={(e) => setControlledFailureReason(e.target.value)}
                    placeholder="Lý do lỗi (VD: Race Condition)"
                    className="w-full h-[36px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[13px] text-[#101828]"
                  />
                )}
              </div>
            </details>
          </div>
        </section>
        <div className="h-[72px]" aria-hidden="true" />
      </main>

      {/* R2.4 & R2.5 Global Floating Action Menu */}
      <ReceivingActionFooter
        canComplete={canCompleteOrConfirmShortage}
        isBusy={isMutating || completingLoading}
        blockingHelperText={blockingHelper}
        onSaveDraft={handleSaveProgress}
        onComplete={handleRequestComplete}
        canCancelDraft={hasPersistedReceivingDraft}
        onCancelDraft={handleOpenCancelDraft}
        hidden={
          confirmOpen ||
          shortageConfirmOpen ||
          cancelDraftOpen ||
          completingLoading ||
          failureReason !== null ||
          skuFilterSheetOpen ||
          Boolean(pendingRecovery)
        }
      />

      <DraftRecoveryDialog
        open={Boolean(pendingRecovery)}
        checkpoint={pendingRecovery?.checkpoint ?? null}
        compatibility={pendingRecovery?.compatibility ?? null}
        onRestore={restorePendingRecovery}
        onConfirmDiscard={discardPendingRecovery}
        onCloseKeepRecovery={dismissRecoveryDialog}
      />

      <SkuSortFilterSheet
        open={skuFilterSheetOpen}
        onClose={() => setSkuFilterSheetOpen(false)}
        sortOptions={skuSortOptions}
        availableFilterTags={skuFilterTags}
        appliedSortKey={skuPresentation.sortKey}
        appliedFilters={skuPresentation.filters}
        onApply={skuPresentation.applySortAndFilters}
      />

      <DraftCancellationConfirmationDialog
        open={cancelDraftOpen}
        documentCode={getReceiptCodeForTransfer(transfer)}
        documentLabel="phiếu nhận hàng tạm"
        impactDescription="Chỉ hủy phiên nhận hàng tạm hiện tại và lưu vào lịch sử Đã hủy. Phiếu chuyển kho đi vẫn giữ nguyên trạng thái Đang đi để tạo lượt nhận mới. Không đánh dấu EPC mất (LOST) và không cộng tồn kho đích."
        onCancel={() => setCancelDraftOpen(false)}
        onConfirm={handleConfirmCancelDraft}
        isSubmitting={isMutating}
      />

      {/* Dialogs */}
      <RfidReceiptConfirmDialog
        open={confirmOpen}
        validEpcCount={grouped.totalValidEpcCount}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => executeCompletion(false)}
      />

      <TransferConfirmationDialog
        open={shortageConfirmOpen}
        title="Xác nhận nhận thiếu EPC?"
        description={`Đã quét ${grouped.totalValidEpcCount}/${grouped.totalExpectedEpcCount} EPC dự kiến. ${grouped.totalMissingEpcCount} EPC còn thiếu sẽ chuyển trạng thái Mất (LOST) và ghi nhận chênh lệch thiếu.`}
        confirmLabel="Xác nhận hoàn thành thiếu"
        cancelLabel="Tiếp tục quét"
        confirmTone="danger"
        buttonLayout="stacked"
        onCancel={() => setShortageConfirmOpen(false)}
        onConfirm={() => executeCompletion(true)}
      />

      <ReceivingLoadingDialog
        open={completingLoading}
        title="Đang hoàn thành nhận..."
        description="Vui lòng đợi trong giây lát"
        sourceNodeId="2458:614"
      />

      <ReceivingFailureDialog
        open={failureReason !== null}
        errorReason={failureReason ?? ''}
        onRetry={handleRetryAfterFailure}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[88px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-[0_8px_24px_rgba(16,24,40,0.28)] text-center"
        >
          {toastMessage}
        </div>
      )}
    </MobileAppShell>
  );
};
