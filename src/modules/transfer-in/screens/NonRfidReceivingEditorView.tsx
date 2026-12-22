import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Save,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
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
import {
  GlobalFloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import {
  TransferDocument,
  TransferReceivingProgressStatus,
} from '../../../domain/models/transfer';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
  ReturnToListGuardDecisionKind,
} from '../../../services/navigation/returnToListPolicy';
import {
  buildPresentationScopeKey,
  processSkuListPresentation,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
} from '../../../services/utils/epcSortFilterUtils';
import { formatCountTwoDigits } from '../../transfer-out/services/transferSelectors';
import { ReceivingDetailMetadata } from '../components/ReceivingDetailMetadata';
import {
  NonRfidReceiptConfirmDialog,
  ReceivingFailureDialog,
  ReceivingLoadingDialog,
} from '../components/ReceivingDialogs';
import {
  computeNonRfidComparisons,
  getReceiptCodeForTransfer,
} from '../services/receivingSelectors';
import { executeReceivingPostSaveOrchestration } from '../services/receivingPostSaveOrchestrator';
import { resolveNonRfidQuantityVisualState } from '../services/receivingValidation';
import { buildP2CancellationReviewSignature } from '../services/transferInboundService';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';

export interface NonRfidReceivingEditorViewProps {
  transfer: TransferDocument;
  onNavigate: (target: AppRoutePath) => void;
  onBack: () => void;
}

/**
 * P2 Non-RFID Receiving Editor (Nodes 2458:1051, 2458:1134, 2458:1224 + Phase 07 R2.6 R26-F04).
 * - Expected quantity is strictly read-only.
 * - Actual quantity supports match, explicit 0 / shortage, excess (amber non-blocking warning),
 *   and unset empty '' during Lưu tạm (blocks Hoàn thành Nhận until entered).
 * - GlobalFloatingActionMenu includes: Hoàn thành Nhận, Lưu tạm, Hủy phiếu (persisted draft only), and Về danh sách.
 */
export const NonRfidReceivingEditorView: React.FC<
  NonRfidReceivingEditorViewProps
> = ({ transfer, onNavigate, onBack }) => {
  const {
    dataset,
    workingReceipt,
    setNonRfidQuantityInput,
    isMutating,
    injectNextCompletionFailure,
    setInjectNextCompletionFailure,
    controlledFailureReason,
    setControlledFailureReason,
    saveNonRfidProgress,
    discardWorkingReceipt,
    cancelReceivingDraft,
    completeNonRfid,
    showToast,
    toastMessage,
    setLastPersistedNavigationTarget,
    clearLastPersistedNavigationTarget,
    saveIndicatorState,
    pendingRecovery,
    restorePendingRecovery,
    discardPendingRecovery,
    dismissRecoveryDialog,
    retrySaveRecovery,
  } = useReceivingWorkflow();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelDraftOpen, setCancelDraftOpen] = useState(false);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
  const [returnSaveError, setReturnSaveError] = useState<string | null>(null);
  const [cancelReviewSignature, setCancelReviewSignature] = useState<string | null>(null);
  const [completingLoading, setCompletingLoading] = useState(false);
  const [failureReason, setFailureReason] = useState<string | null>(null);

  const sourceWarehouseName =
    dataset.warehouses.find((w) => w.id === transfer.sourceWarehouseId)?.name ??
    transfer.sourceWarehouseId;
  const destWarehouseName =
    dataset.warehouses.find((w) => w.id === transfer.destinationWarehouseId)
      ?.name ?? transfer.destinationWarehouseId;

  const dispatchedLines = transfer.handoff?.dispatchedNonRfidLines ?? [];
  const rawInputs = workingReceipt?.nonRfidQuantityInputs ?? {};

  const hasPersistedReceivingDraft = Boolean(
    transfer.receipt &&
      (transfer.receipt.progressStatus ===
        TransferReceivingProgressStatus.SAVED ||
        transfer.receipt.progressStatus ===
          TransferReceivingProgressStatus.IN_PROGRESS)
  );

  const [touchedEmptySkuIds, setTouchedEmptySkuIds] = useState<
    Record<string, boolean>
  >({});
  const [completionAttempted, setCompletionAttempted] = useState(false);

  const lineStates = useMemo(() => {
    return dispatchedLines.map((line) => {
      const rawValue = workingReceipt
        ? (rawInputs[line.skuId] ?? '')
        : line.skuId in rawInputs
          ? rawInputs[line.skuId]
          : String(line.dispatchedQuantity);
      const visual = resolveNonRfidQuantityVisualState(
        line.dispatchedQuantity,
        rawValue
      );

      return {
        line,
        rawValue,
        visualState: visual.state,
        isEmptyUnset: visual.isEmptyUnset,
        validation: visual.validation,
        excessCount: visual.excessCount,
        shortageCount: visual.shortageCount,
      };
    });
  }, [dispatchedLines, rawInputs, workingReceipt]);

  const skuScopeKey = buildPresentationScopeKey({
    moduleId: 'P2_NON_RFID_EDITOR_SKU',
    warehouseId: transfer.destinationWarehouseId,
    documentId: transfer.id,
    tabId: 'ALL_LINES',
  });
  const skuPresentation = useScopedSkuPresentation(skuScopeKey);
  const [skuFilterSheetOpen, setSkuFilterSheetOpen] = useState(false);

  const presentedLineStates = useMemo(
    () =>
      processSkuListPresentation({
        items: lineStates,
        descriptor: {
          getId: (s) => s.line.skuId,
          getSkuCode: (s) => s.line.skuCode,
          getProductName: (s) => s.line.skuName,
          getExpectedCount: (s) => s.line.dispatchedQuantity,
          getActualCount: (s) => s.validation.parsedValue ?? -1,
          getExcessCount: (s) => s.excessCount,
          getMissingCount: (s) => s.shortageCount,
          getUnscannedCount: (s) => (s.isEmptyUnset ? 1 : 0),
          getInvalidCount: (s) =>
            !s.isEmptyUnset && !s.validation.valid ? 1 : 0,
        },
        searchQuery: skuPresentation.searchQuery,
        sortKey: skuPresentation.sortKey,
        filters: skuPresentation.filters,
      }),
    [
      lineStates,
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
    { key: 'EXPECTED_DESC', label: SKU_SORT_LABELS.EXPECTED_DESC },
    { key: 'ACTUAL_DESC', label: SKU_SORT_LABELS.ACTUAL_DESC },
    { key: 'DISCREPANCY_DESC', label: SKU_SORT_LABELS.DISCREPANCY_DESC },
  ];
  const skuFilterTags: SkuFilterTag[] = [
    'HAS_UNSCANNED',
    'SHORTAGE',
    'EXCESS',
    'MATCHED',
  ];

  const emptySkuCount = useMemo(
    () => lineStates.filter((s) => s.isEmptyUnset).length,
    [lineStates]
  );
  const hasMalformedNonEmptyQuantity = lineStates.some(
    (s) => !s.isEmptyUnset && !s.validation.valid
  );
  const hasInvalidQuantityForCompletion = lineStates.some(
    (s) => !s.validation.valid
  );
  const hasExcessWarning = lineStates.some((s) => s.excessCount > 0);
  const canComplete =
    dispatchedLines.length > 0 &&
    emptySkuCount === 0 &&
    !hasInvalidQuantityForCompletion &&
    !isMutating;
  const canSaveDraft =
    dispatchedLines.length > 0 && !hasMalformedNonEmptyQuantity && !isMutating;

  const parsedMap = useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const s of lineStates) {
      map[s.line.skuId] =
        s.validation.valid && s.validation.parsedValue !== null
          ? s.validation.parsedValue
          : null;
    }
    return map;
  }, [lineStates]);

  const comparisonSummary = useMemo(
    () => computeNonRfidComparisons(dispatchedLines, parsedMap),
    [dispatchedLines, parsedMap]
  );

  const sourceNodeId = hasInvalidQuantityForCompletion
    ? '2458:1224'
    : hasExcessWarning
      ? '2458:1134'
      : '2458:1051';

  const handleSaveDraft = () => {
    if (!canSaveDraft || completingLoading || isMutating) return;
    const outcome = executeReceivingPostSaveOrchestration({
      intent: 'SAVE_DRAFT_OPEN_DETAIL',
      runPersistence: () => saveNonRfidProgress(),
      navigate: (targetPath) => onNavigate(targetPath as AppRoutePath),
      onPreserveNavigationTarget: (target) =>
        setLastPersistedNavigationTarget(target),
    });

    if (outcome.phase === 'PERSISTENCE_FAILED') {
      setFailureReason(
        outcome.mutation.errorMessage ??
          'Không thể lưu tạm phiếu nhận Không-RFID.'
      );
      return;
    }

    if (outcome.phase === 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED') {
      showToast(
        `Phiếu nhận ${outcome.target.receiptCode} đã lưu tạm thành công. Không thể tự động chuyển màn hình.`
      );
      return;
    }

    clearLastPersistedNavigationTarget();
    showToast(
      `Đã lưu tạm phiếu nhận ${outcome.target.receiptCode}. Đang hiển thị chi tiết phiếu tạm.`
    );
  };

  const handleOpenCancelDraft = () => {
    if (!workingReceipt) return;
    const nonRfidActualLines = dispatchedLines.map((line) => {
      const raw = (workingReceipt.nonRfidQuantityInputs[line.skuId] ?? '').trim();
      const parsed = raw === '' ? null : Number.parseInt(raw, 10);
      const isValidNum = parsed !== null && Number.isFinite(parsed) && parsed >= 0;
      return {
        skuId: line.skuId,
        skuCode: line.skuCode,
        skuName: line.skuName,
        expectedQuantity: line.dispatchedQuantity,
        actualQuantity: isValidNum ? parsed : 0,
        explicitlyEntered: isValidNum,
        actualQuantityValue: isValidNum ? parsed : null,
      };
    });
    const sig = buildP2CancellationReviewSignature({
      transferId: transfer.id,
      receiptId: transfer.receipt?.receiptId,
      baseUpdatedAt: workingReceipt.baseUpdatedAt,
      recordedValidEpcs: [],
      recordedUnexpectedEligibleEpcs: [],
      recordedInvalidEpcs: [],
      nonRfidActualLines,
    });
    setCancelReviewSignature(sig);
    setCancelDraftOpen(true);
  };

  const handleConfirmCancelDraft = () => {
    setCancelDraftOpen(false);
    const result = cancelReceivingDraft({
      reviewedPayloadSignature: cancelReviewSignature ?? undefined,
      expectedBaseUpdatedAt: workingReceipt?.baseUpdatedAt,
    });
    if (!result.success) {
      setFailureReason(
        result.message ?? 'Không thể hủy phiếu nhận tạm Không-RFID.'
      );
      return;
    }
    showToast(`Đã hủy phiếu nhận tạm ${getReceiptCodeForTransfer(transfer)}.`);
  };

  const handleConfirmComplete = () => {
    if (!canComplete || completingLoading || isMutating) return;
    setConfirmOpen(false);
    setCompletingLoading(true);
    const outcome = executeReceivingPostSaveOrchestration({
      intent: 'COMPLETE_RECEIPT_OPEN_DETAIL',
      runPersistence: () => completeNonRfid(),
      navigate: (targetPath) => onNavigate(targetPath as AppRoutePath),
      onPreserveNavigationTarget: (target) =>
        setLastPersistedNavigationTarget(target),
    });
    setCompletingLoading(false);

    if (outcome.phase === 'PERSISTENCE_FAILED') {
      setFailureReason(
        outcome.mutation.errorMessage ?? 'Không thể hoàn thành phiếu nhận.'
      );
      return;
    }

    if (outcome.phase === 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED') {
      showToast(
        `Hoàn thành phiếu nhận ${outcome.target.receiptCode} thành công. Không thể tự động chuyển màn hình.`
      );
      return;
    }

    clearLastPersistedNavigationTarget();
    showToast(`Hoàn thành phiếu nhận ${outcome.target.receiptCode} thành công!`);
  };

  const fabActions: GlobalFloatingActionItem[] = [
    {
      id: 'p2-nonrfid-complete',
      label: 'Hoàn thành Nhận',
      icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
      onClick: () => {
        if (!canComplete) {
          setCompletionAttempted(true);
          return;
        }
        setConfirmOpen(true);
      },
      variant: 'primary',
      disabled: !canComplete || completingLoading,
      disabledReason: !canComplete
        ? emptySkuCount > 0
          ? `Còn ${emptySkuCount} SKU chưa nhập số lượng thực nhận.`
          : 'Vui lòng nhập số lượng thực nhận hợp lệ cho tất cả SKU'
        : undefined,
    },
    {
      id: 'p2-nonrfid-save-draft',
      label: 'Lưu tạm',
      icon: <Save className="w-[18px] h-[18px]" />,
      onClick: handleSaveDraft,
      variant: 'secondary',
      disabled: !canSaveDraft || completingLoading,
      disabledReason: !canSaveDraft
        ? 'Vui lòng sửa các dòng nhập sai định dạng trước khi lưu tạm'
        : undefined,
    },
    ...(hasPersistedReceivingDraft
      ? [
          {
            id: 'p2-nonrfid-cancel-draft',
            label: 'Hủy phiếu',
            icon: <XCircle className="w-[18px] h-[18px]" />,
            onClick: handleOpenCancelDraft,
            variant: 'danger' as const,
            disabled: completingLoading || isMutating,
          } satisfies GlobalFloatingActionItem,
        ]
      : []),
    createReturnToListFabAction(
      () => {
        setReturnSaveError(null);
        const decision = evaluateReturnToListGuard({
          lifecycle: 'DRAFT',
          isPersistedDraft: hasPersistedReceivingDraft,
          isDirty: Boolean(workingReceipt?.isDirty),
          canSaveDraft,
        });
        if (decision.kind === 'DIRECT_NAVIGATE') {
          discardWorkingReceipt();
          onNavigate(resolveModuleReturnDestination('P2'));
          return;
        }
        setReturnGuardKind(decision.kind);
      },
      {
        id: 'p2-nonrfid-return-to-list',
        disabled: completingLoading || isMutating,
      }
    ),
  ];

  return (
    <MobileAppShell
      screenId="P2-NON-RFID-RECEIVING-EDITOR"
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={`Phiếu nhận ${transfer.documentCode}`}
        subtitle={`${sourceWarehouseName} → ${destWarehouseName}`}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại danh sách phiếu nhận"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] pb-[16px]">
        <ReceivingDetailMetadata
          status={transfer.status}
          goodsType={transfer.goodsType}
          receiptProgressStatus={transfer.receipt?.progressStatus ?? null}
          createdByName={transfer.createdByName}
          createdAt={transfer.createdAt}
          receivedByName={transfer.receivedByName}
          receivedAt={transfer.receivedAt}
        />

        <div className="px-[16px] pt-[14px] space-y-[14px]">
          {/* Góp ý #8 Compact Save Indicator */}
          <CompactSaveIndicator
            status={saveIndicatorState.status}
            lastBusinessSavedAt={saveIndicatorState.lastBusinessSavedAt}
            recoverySavedAt={saveIndicatorState.recoverySavedAt}
            errorMessage={saveIndicatorState.errorMessage}
            onRetryRecoverySave={retrySaveRecovery}
          />

          {/* Blue Info Banner */}
          <div className="rounded-[10px] bg-[#EFF6FF] border border-[#BEDBFF] px-[14px] py-[12px] flex items-center gap-[10px]">
            <Info size={18} className="text-[#155DFC] shrink-0" />
            <p className="text-[13px] font-medium text-[#193CB8]">
              Nhập số lượng thực nhận cho từng SKU (có thể Lưu tạm giữa chừng)
            </p>
          </div>

          {/* Empty Actual Quantity Summary Warning Banner (Refinement #17 B01) */}
          {emptySkuCount > 0 && (
            <div
              data-non-rfid-empty-summary-banner="true"
              role="alert"
              className="rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-[14px] py-[12px] flex items-start gap-[10px]"
            >
              <AlertTriangle
                size={18}
                className="text-[#D97706] shrink-0 mt-[1px]"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-[#92400E]">
                  Còn {emptySkuCount} SKU chưa nhập số lượng thực nhận.
                </p>
                <p className="mt-[2px] text-[12px] text-[#B45309]">
                  Vui lòng nhập số lượng thực nhận cho tất cả SKU trước khi Hoàn
                  thành Nhận (vẫn có thể Lưu tạm).
                </p>
              </div>
            </div>
          )}

          <h2 className="text-[15px] font-semibold text-[#101828]">
            Danh sách SKUs ({dispatchedLines.length})
          </h2>

          {dispatchedLines.length > 0 && (
            <SkuListSearchFilterBar
              value={skuPresentation.searchQuery}
              onChange={skuPresentation.setSearchQuery}
              totalCount={presentedLineStates.totalCount}
              visibleCount={presentedLineStates.visibleCount}
              activeSortFilterCount={skuPresentation.activeSortFilterCount}
              activeSortKey={skuPresentation.sortKey}
              onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
              onResetSortFilter={skuPresentation.resetSortAndFilters}
            />
          )}

          {/* SKU Quantity Cards */}
          <div className="space-y-[12px]">
            {presentedLineStates.visibleItems.length === 0 && dispatchedLines.length > 0 ? (
              <EpcSearchEmptyState
                onClearSearch={() => {
                  skuPresentation.clearSearch();
                  skuPresentation.resetSortAndFilters();
                }}
              />
            ) : (
              presentedLineStates.visibleItems.map(
              ({
                line,
                rawValue,
                visualState,
                isEmptyUnset,
                validation,
                excessCount,
                shortageCount,
              }) => {
                const isEmpty = visualState === 'EMPTY';
                const isInvalid = visualState === 'INVALID';
                const isExcess = visualState === 'EXCESS';
                const isShortage = visualState === 'SHORTAGE';
                const showEmptyValidation =
                  isEmpty &&
                  (Boolean(touchedEmptySkuIds[line.skuId]) ||
                    completionAttempted);

                const cardBorderClass = isInvalid
                  ? 'border-[#FFC9C9]'
                  : showEmptyValidation
                    ? 'border-[#F59E0B]'
                    : isExcess
                      ? 'border-[#F0B100]'
                      : isShortage
                        ? 'border-[#C4B5FD]'
                        : 'border-[#E5E7EB]';

                const inputStyleClass = isInvalid
                  ? 'bg-[#FEF2F2] border-[#E7000B] text-[#C10007]'
                  : showEmptyValidation
                    ? 'bg-[#FFFBEB] border-[#D97706] text-[#92400E] placeholder:text-[#B45309]/70 focus:border-[#D97706]'
                    : isExcess
                      ? 'bg-[#FEFCE8] border-[#F0B100] text-[#894B00]'
                      : isShortage
                        ? 'bg-[#F5F3FF] border-[#A855F7] text-[#7E22CE] focus:border-[#7E22CE]'
                        : 'bg-white border-[#D1D5DC] text-[#101828] placeholder:text-[#9CA3AF] focus:border-[#155DFC]';

                return (
                  <div
                    key={line.skuId}
                    data-non-rfid-sku-card={line.skuId}
                    data-non-rfid-visual-state={visualState}
                    className={`bg-white border rounded-[10px] p-[16px] ${cardBorderClass}`}
                  >
                    <p className="text-[18px] font-semibold leading-[24px] text-[#101828] break-words">
                      {line.skuCode}
                    </p>
                    <p className="mt-[2px] text-[14px] text-[#6A7282] break-words">
                      {line.skuName}
                    </p>

                    {/* Two-column Quantity Row */}
                    <div className="mt-[14px] grid grid-cols-2 gap-[12px]">
                      <div>
                        <label className="block text-[12px] font-medium text-[#6A7282] mb-[6px]">
                          SL Dự kiến
                        </label>
                        <input
                          type="text"
                          readOnly
                          tabIndex={-1}
                          value={line.dispatchedQuantity}
                          aria-label={`SL Dự kiến ${line.skuCode}`}
                          className="w-full h-[44px] px-[12px] rounded-[8px] border border-[#E5E7EB] bg-[#F3F4F6] text-[15px] font-semibold text-[#4A5565] tabular-nums cursor-default"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`actual-qty-${line.skuId}`}
                          className="block text-[12px] font-medium text-[#364153] mb-[6px]"
                        >
                          SL Thực nhận
                        </label>
                        <input
                          id={`actual-qty-${line.skuId}`}
                          type="text"
                          inputMode="numeric"
                          placeholder="Nhập số lượng"
                          value={rawValue}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setNonRfidQuantityInput(line.skuId, nextVal);
                            if (
                              nextVal.trim() !== '' &&
                              touchedEmptySkuIds[line.skuId]
                            ) {
                              setTouchedEmptySkuIds((prev) => {
                                const next = { ...prev };
                                delete next[line.skuId];
                                return next;
                              });
                            }
                          }}
                          onBlur={() => {
                            if (isEmptyUnset) {
                              setTouchedEmptySkuIds((prev) => ({
                                ...prev,
                                [line.skuId]: true,
                              }));
                            }
                          }}
                          aria-invalid={isInvalid || showEmptyValidation}
                          className={`w-full h-[44px] px-[12px] rounded-[8px] border text-[15px] font-semibold tabular-nums focus:outline-none ${inputStyleClass}`}
                        />
                      </div>
                    </div>

                    {/* Purple Receiving Shortage Semantic Block (Refinement #10 — REQ-05: explicit valid 0 <= actual < expected ONLY) */}
                    {isShortage && (
                      <div
                        data-shortage-banner="true"
                        className="mt-[12px] rounded-[8px] bg-[#F5F3FF] border border-[#DDD6FE] px-[12px] py-[10px] flex items-start gap-[8px]"
                      >
                        <AlertCircle
                          size={16}
                          className="text-[#7E22CE] shrink-0 mt-[2px]"
                        />
                        <p className="text-[12px] font-medium leading-[17px] text-[#7E22CE]">
                          Nhận thiếu: {formatCountTwoDigits(shortageCount)} sản
                          phẩm
                          {validation.parsedValue === 0
                            ? ' (đã xác nhận thực nhận = 0)'
                            : ''}
                          . Chênh lệch thiếu sẽ được ghi nhận
                        </p>
                      </div>
                    )}

                    {/* Over-receipt Amber Non-Blocking Warning (Node 2458:1134) */}
                    {isExcess && (
                      <div className="mt-[12px] rounded-[8px] bg-[#FEFCE8] border border-[#FFF085] px-[12px] py-[10px] flex items-start gap-[8px]">
                        <AlertTriangle
                          size={16}
                          className="text-[#F0B100] shrink-0 mt-[2px]"
                        />
                        <p className="text-[12px] font-medium leading-[17px] text-[#894B00]">
                          Lưu ý: Nhận thừa ({formatCountTwoDigits(excessCount)}).
                          Chênh lệch sẽ được ghi nhận
                        </p>
                      </div>
                    )}

                    {/* Empty Actual Quantity Inline Validation (Refinement #17 B01 — shown on blur or completion attempt) */}
                    {showEmptyValidation && (
                      <div
                        data-empty-qty-error="true"
                        className="mt-[12px] rounded-[8px] bg-[#FFFBEB] border border-[#FDE68A] px-[12px] py-[10px] flex items-start gap-[8px]"
                      >
                        <AlertTriangle
                          size={16}
                          className="text-[#D97706] shrink-0 mt-[2px]"
                        />
                        <p className="text-[12px] font-medium leading-[17px] text-[#92400E]">
                          Vui lòng nhập số lượng thực nhận.
                        </p>
                      </div>
                    )}

                    {/* Invalid Malformed Quantity Red Inline Error (Node 2458:1224 — strictly non-empty invalid inputs) */}
                    {isInvalid && (
                      <div
                        data-malformed-qty-error="true"
                        className="mt-[12px] rounded-[8px] bg-[#FEF2F2] border border-[#FFC9C9] px-[12px] py-[10px] flex items-start gap-[8px]"
                      >
                        <AlertCircle
                          size={16}
                          className="text-[#E7000B] shrink-0 mt-[2px]"
                        />
                        <p className="text-[12px] font-medium leading-[17px] text-[#C10007]">
                          {validation.errorMessage}
                        </p>
                      </div>
                    )}
                  </div>
                );
              }
              )
            )}
          </div>

          {/* Quiet collapsible BA Demo Control for DEMO 10 (Controlled Failure / Retry) */}
          <details className="pt-[4px]">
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
        <div className="h-[72px]" aria-hidden="true" />
      </main>

      {/* R2.4 & R2.6 + Refinement #09 Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={fabActions}
        hidden={
          confirmOpen ||
          cancelDraftOpen ||
          Boolean(returnGuardKind) ||
          completingLoading ||
          failureReason !== null ||
          skuFilterSheetOpen ||
          Boolean(pendingRecovery)
        }
        ariaLabel="Thao tác nhận hàng Không-RFID"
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

      {/* Dialogs */}
      <DraftCancellationConfirmationDialog
        open={cancelDraftOpen}
        documentCode={getReceiptCodeForTransfer(transfer)}
        documentLabel="phiếu nhận hàng Không-RFID tạm"
        impactDescription="Chỉ hủy phiên nhận hàng tạm hiện tại và lưu vào lịch sử Đã hủy. Phiếu chuyển kho đi vẫn giữ nguyên trạng thái Đang đi để tạo lượt nhận mới và không cộng tồn kho đích."
        onCancel={() => setCancelDraftOpen(false)}
        onConfirm={handleConfirmCancelDraft}
        isSubmitting={isMutating}
      />

      <NonRfidReceiptConfirmDialog
        open={confirmOpen}
        comparisons={comparisonSummary.lines}
        sourceWarehouseName={sourceWarehouseName}
        destinationWarehouseName={destWarehouseName}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmComplete}
      />

      <ReturnToListGuardDialog
        open={Boolean(returnGuardKind)}
        kind={returnGuardKind}
        canSaveDraft={canSaveDraft}
        documentCode={getReceiptCodeForTransfer(transfer)}
        saveError={returnSaveError}
        isSaving={isMutating}
        onStay={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
        }}
        onSaveAndReturn={() => {
          setReturnSaveError(null);
          const outcome = executeReceivingPostSaveOrchestration({
            intent: 'SAVE_DRAFT_EXIT',
            runPersistence: () => saveNonRfidProgress(),
            navigate: (targetPath) => {
              discardWorkingReceipt();
              onNavigate(targetPath as AppRoutePath);
            },
            onPreserveNavigationTarget: (target) =>
              setLastPersistedNavigationTarget(target),
          });
          if (outcome.phase === 'PERSISTENCE_FAILED') {
            setReturnSaveError(
              outcome.mutation.errorMessage ??
                'Không thể lưu tạm phiếu nhận Không-RFID. Vui lòng thử lại.'
            );
            return;
          }
          setReturnGuardKind(null);
          if (outcome.phase === 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED') {
            showToast(
              `Đã lưu tạm phiếu nhận ${outcome.target.receiptCode}, nhưng chưa thể quay về danh sách.`
            );
            return;
          }
          clearLastPersistedNavigationTarget();
          showToast(`Đã lưu tạm phiếu nhận ${outcome.target.receiptCode}.`);
        }}
        onDiscardAndReturn={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
          discardWorkingReceipt();
          onNavigate(resolveModuleReturnDestination('P2'));
        }}
        onConfirmCleanDraftReturn={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
          discardWorkingReceipt();
          onNavigate(resolveModuleReturnDestination('P2'));
        }}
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
        onRetry={() => setFailureReason(null)}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[82px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-[0_8px_24px_rgba(16,24,40,0.28)] text-center"
        >
          {toastMessage}
        </div>
      )}
    </MobileAppShell>
  );
};
