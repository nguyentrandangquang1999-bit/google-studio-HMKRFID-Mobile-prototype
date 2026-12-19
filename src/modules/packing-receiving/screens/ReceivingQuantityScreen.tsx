/**
 * Phase 06 & Phase 07 R2.0 — P10: Nhập số lượng (Non-RFID SKU Quantity Entry & Edit)
 * Covers Figma V2 Nodes: 1710:2491, 1710:2541, 1710:2653, 1710:2772, 1710:2789, 1710:3124.
 *
 * Enforces:
 * - Syncs `setHasPendingQuantityEdit` for FINAL-F05 navigation guard protection.
 * - Strict positive integer validation ("Số lượng phải là số nguyên dương.").
 * - Dynamic orange excess warning card when input > remaining; allows excess on NEW_GOODS,
 *   blocks excess on RETURN_RETAGGING.
 * - Editing an existing quantity REPLACES the session quantity (never adds).
 * - Strictly read-only when viewing a COMPLETED receipt.
 */

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  RotateCcw,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import {
  isPackingListDocument,
  SupplierReceivingStatus,
} from '../../../domain/models/packingReceiving';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
  ReturnToListGuardDecisionKind,
} from '../../../services/navigation/returnToListPolicy';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  buildCommittedReceiptLineViews,
  computePackingListSummary,
  validateNonRfidQuantityInput,
} from '../services/packingListReadModel';
import { RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE } from '../services/supplierReceivingCompletionService';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const ReceivingQuantityScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    receivingDocuments,
    workingReceipt,
    workingReceiptDirty,
    isWorkingReceiptPersistedDraft,
    receiptEntryOrigin,
    activeReceiptLineId,
    setNonRfidQuantity,
    setHasPendingQuantityEdit,
    saveCurrentDraft,
    discardWorkingEdits,
    showToast,
  } = usePackingReceiving();

  const isCompleted =
    workingReceipt?.status === SupplierReceivingStatus.COMPLETED;
  const isCancelled =
    workingReceipt?.status === SupplierReceivingStatus.CANCELLED;
  const isReadOnly = isCompleted || isCancelled;

  const frozenSkuLine = useMemo(() => {
    if (!workingReceipt || !isCancelled) return null;
    const lines =
      workingReceipt.cancellationSnapshot?.frozenData?.frozenSkuLines;
    if (!lines) return null;
    return (
      lines.find((l) => l.packingListLineId === activeReceiptLineId) ?? null
    );
  }, [workingReceipt, isCancelled, activeReceiptLineId]);

  const line = useMemo(() => {
    if (!workingReceipt) return null;
    const sourceLines =
      isCancelled && workingReceipt.cancellationSnapshot?.frozenData
        ? workingReceipt.cancellationSnapshot.frozenData.receiptLines
        : workingReceipt.receiptLines;
    return (
      sourceLines.find((l) => l.packingListLineId === activeReceiptLineId) ??
      null
    );
  }, [workingReceipt, activeReceiptLineId, isCancelled]);

  const sourcePl = useMemo(() => {
    if (!workingReceipt) return null;
    const found = dataset.packingLists.find(
      (doc) =>
        isPackingListDocument(doc) && doc.id === workingReceipt.packingListId
    );
    return found && isPackingListDocument(found) ? found : null;
  }, [dataset.packingLists, workingReceipt]);

  const plSummary = useMemo(
    () =>
      sourcePl ? computePackingListSummary(sourcePl, receivingDocuments) : null,
    [sourcePl, receivingDocuments]
  );

  const committedLine = useMemo(() => {
    if (!workingReceipt || !isCompleted) return null;
    const views = buildCommittedReceiptLineViews(
      workingReceipt,
      plSummary,
      receivingDocuments
    );
    return views.find((cl) => cl.packingListLineId === activeReceiptLineId) ?? null;
  }, [workingReceipt, isCompleted, plSummary, receivingDocuments, activeReceiptLineId]);

  const initialValue =
    !isReadOnly && line && line.sessionQuantity > 0
      ? String(line.sessionQuantity)
      : '';
  const [rawInput, setRawInput] = useState(initialValue);
  const [touched, setTouched] = useState(false);
  const [returnGuardOpen, setReturnGuardOpen] = useState(false);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
  const [returnCanSaveDraft, setReturnCanSaveDraft] = useState(false);
  const [returnSaveError, setReturnSaveError] = useState<string | null>(null);

  // FINAL-F05: Sync pending quantity edit flag with navigation guard
  useEffect(() => {
    setHasPendingQuantityEdit(!isReadOnly && rawInput !== initialValue);
  }, [isReadOnly, rawInput, initialValue, setHasPendingQuantityEdit]);

  useEffect(() => {
    return () => {
      setHasPendingQuantityEdit(false);
    };
  }, [setHasPendingQuantityEdit]);

  if (!workingReceipt || (!line && !committedLine)) {
    return (
      <MobileAppShell screenId="P10-QUANTITY-INPUT" sourceNodeId="1710:2491">
        <AppHeader
          title="Nhập số lượng"
          onBack={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
        />
        <main className="flex-1 bg-[#F9FAFB] p-[16px] flex flex-col items-center justify-center gap-[12px]">
          <p className="text-[14px] text-[#4A5565]">
            Chưa chọn SKU Thường để nhập số lượng.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
            className="min-h-[40px] px-[16px] rounded-[8px] bg-[#155DFC] text-white text-[14px] font-medium cursor-pointer"
          >
            Quay lại Phiếu Nhập
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const plType = isCancelled
    ? (workingReceipt.cancellationSnapshot?.frozenData?.packingListType ??
      'NEW_GOODS')
    : (sourcePl?.packingListType ?? 'NEW_GOODS');
  const skuCode =
    committedLine?.skuCode ?? frozenSkuLine?.skuCode ?? line!.skuCode;
  const productName =
    committedLine?.productName ??
    frozenSkuLine?.productName ??
    line!.productName;
  const plTotals = isCancelled
    ? undefined
    : plSummary?.lineTotalsById.get(activeReceiptLineId ?? '');
  const expectedQtyDisplay: number | null = isCancelled
    ? (frozenSkuLine?.expectedQuantity ?? null)
    : (committedLine?.expectedQuantity ?? plTotals?.expectedQuantity ?? 0);
  const receivedQtyDisplay: number | null = isCancelled
    ? (frozenSkuLine?.cumulativeReceivedAtCancellation ?? null)
    : (committedLine?.resultingCumulativeReceived ??
      plTotals?.receivedQuantity ??
      0);
  const remainingQtyDisplay: number | null = isCancelled
    ? (frozenSkuLine?.remainingAtCancellation ?? null)
    : (committedLine?.remainingQuantity ?? plTotals?.remainingQuantity ?? 0);
  const remainingQty = remainingQtyDisplay ?? 0;

  const validation = validateNonRfidQuantityInput(rawInput);
  const showError = touched && !validation.valid;
  const excessDelta =
    validation.valid && validation.parsedQuantity !== null
      ? Math.max(validation.parsedQuantity - remainingQty, 0)
      : 0;
  const returnRetaggingBlocked =
    plType === 'RETURN_RETAGGING' && excessDelta > 0;
  const canConfirm = validation.valid && !returnRetaggingBlocked;

  const handleConfirm = () => {
    setTouched(true);
    if (!canConfirm || validation.parsedQuantity === null || !line) {
      return;
    }
    setHasPendingQuantityEdit(false);
    setNonRfidQuantity(line.packingListLineId, validation.parsedQuantity);
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  const handleClearQuantity = () => {
    if (!line) return;
    setHasPendingQuantityEdit(false);
    setNonRfidQuantity(line.packingListLineId, 0);
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  const handleCancelEdit = () => {
    setHasPendingQuantityEdit(false);
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  const hasPendingQuantityInput = !isReadOnly && rawInput !== initialValue;
  const returnDestination = resolveModuleReturnDestination('P10', {
    p10Origin:
      receiptEntryOrigin === 'PL_DETAIL'
        ? 'PACKING_LISTS'
        : 'RECEIVING_DOCUMENTS',
  });

  const handleRequestReturnToList = () => {
    setReturnSaveError(null);
    if (isReadOnly) {
      onNavigate(returnDestination);
      return;
    }
    const decision = evaluateReturnToListGuard({
      lifecycle: isWorkingReceiptPersistedDraft ? 'DRAFT' : 'NEW_WORKING',
      isDirty: workingReceiptDirty || hasPendingQuantityInput,
      isPersistedDraft: isWorkingReceiptPersistedDraft,
      canSaveDraft: !hasPendingQuantityInput,
    });
    if (decision.kind === 'DIRECT_NAVIGATE') {
      setHasPendingQuantityEdit(false);
      if (!isWorkingReceiptPersistedDraft) {
        discardWorkingEdits();
      }
      onNavigate(returnDestination);
      return;
    }
    setReturnGuardKind(decision.kind);
    setReturnCanSaveDraft(decision.canSaveDraft);
    setReturnGuardOpen(true);
  };

  const handleSaveDraftAndReturn = () => {
    setReturnSaveError(null);
    const res = saveCurrentDraft();
    if (!res.success) {
      setReturnSaveError(
        res.errorMessage ?? 'Không thể lưu tạm phiếu nhập. Vui lòng thử lại.'
      );
      return;
    }
    setHasPendingQuantityEdit(false);
    setReturnGuardOpen(false);
    showToast(
      `Đã lưu tạm ${res.document?.documentCode ?? workingReceipt.documentCode}`,
      'info'
    );
    onNavigate(returnDestination);
  };

  const handleDiscardAndReturn = () => {
    setHasPendingQuantityEdit(false);
    setReturnGuardOpen(false);
    setReturnSaveError(null);
    discardWorkingEdits();
    onNavigate(returnDestination);
  };

  const handleCleanDraftReturn = () => {
    setHasPendingQuantityEdit(false);
    setReturnGuardOpen(false);
    setReturnSaveError(null);
    onNavigate(returnDestination);
  };

  const sourceNodeId = excessDelta > 0 ? '1710:2653' : '1710:2491';

  return (
    <MobileAppShell screenId="P10-QUANTITY-INPUT" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Nhập số lượng"
        onBack={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
        backAriaLabel="Quay lại Chi tiết Phiếu Nhập"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[106px] space-y-[14px]">
        {/* Light-blue Selected SKU Panel */}
        <section className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] p-[14px] space-y-[8px]">
          <div>
            <p className="text-[15px] font-semibold text-[#101828]">{skuCode}</p>
            <p className="text-[13px] text-[#364153] truncate">{productName}</p>
          </div>
          <div className="grid grid-cols-3 gap-[8px] pt-[6px] border-t border-[#BEDBFF]/80 text-[12px] text-center">
            <div>
              <span className="text-[#1447E6] block">Dự kiến</span>
              <span className="font-bold text-[#101828]">
                {expectedQtyDisplay === null ? '—' : expectedQtyDisplay}
              </span>
            </div>
            <div>
              <span className="text-[#1447E6] block">
                {isCancelled ? 'Lũy kế lúc hủy' : 'Đã nhận'}
              </span>
              <span className="font-bold text-[#008236]">
                {receivedQtyDisplay === null ? '—' : receivedQtyDisplay}
              </span>
            </div>
            <div>
              <span className="text-[#1447E6] block">
                {isCancelled ? 'Còn lại lúc hủy' : 'Còn lại'}
              </span>
              <span className="font-bold text-[#1447E6]">
                {remainingQtyDisplay === null ? '—' : remainingQtyDisplay}
              </span>
            </div>
          </div>
          {isCancelled && expectedQtyDisplay === null && (
            <p className="text-[11px] text-[#9A3412] pt-[2px]">
              Không có dữ liệu tại thời điểm hủy cho chỉ số lũy kế Packing List.
            </p>
          )}
        </section>

        {isReadOnly ? (
          <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[16px] space-y-[12px]">
            <p className="text-[13px] font-medium text-[#4A5565]">
              {isCancelled
                ? 'Số lượng tạm đã đóng băng trước khi hủy (chỉ xem)'
                : 'Số lượng đã ghi nhận trong phiếu hoàn thành (chỉ xem)'}
            </p>
            <p className="text-[28px] font-bold text-[#101828]">
              {isCancelled
                ? (frozenSkuLine?.sessionQuantity ?? line?.sessionQuantity ?? 0)
                : (committedLine?.committedQuantity ?? 0)}{' '}
              <span className="text-[14px] font-medium text-[#6A7282]">SP</span>
            </p>
            {!isCancelled && committedLine && (
              <div className="space-y-[6px] pt-[10px] border-t border-[#F3F4F6] text-[13px]">
                <div className="flex items-center justify-between text-[#4A5565]">
                  <span>Dự kiến trên Packing List</span>
                  <span className="font-semibold text-[#101828]">
                    {committedLine.expectedQuantity} SP
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#4A5565]">
                  <span>Đã nhận trước phiên này</span>
                  <span className="font-semibold text-[#364153]">
                    {committedLine.priorReceivedBeforeReceipt} SP
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#4A5565]">
                  <span>Thực nhận phiên này</span>
                  <span className="font-semibold text-[#1447E6]">
                    +{committedLine.committedQuantity} SP
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#4A5565]">
                  <span>Đã nhận sau phiên này</span>
                  <span className="font-semibold text-[#008236]">
                    {committedLine.cumulativeAfterReceipt} SP
                  </span>
                </div>
              </div>
            )}
            {!isCancelled && committedLine && committedLine.excessQuantity > 0 && (
              <div className="rounded-[10px] border border-[#FFD6A7] bg-[#FFF7ED] p-[10px] text-[12px] font-medium text-[#CA3500]">
                Nhận dư +{committedLine.excessQuantity} so với dự kiến (Đã nhận
                trước {committedLine.priorReceivedBeforeReceipt} + Phiên này{' '}
                {committedLine.committedQuantity} ={' '}
                {committedLine.cumulativeAfterReceipt} /{' '}
                {committedLine.expectedQuantity}).
              </div>
            )}
          </section>
        ) : (
          <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[16px] space-y-[12px]">
            <div className="flex items-center justify-between text-[13px]">
              <label
                htmlFor="p10-qty-input"
                className="font-semibold text-[#101828]"
              >
                Nhập SL phiên này
              </label>
              <span className="text-[#1447E6] font-medium">
                Số lượng còn lại: {remainingQty}
              </span>
            </div>

            <input
              id="p10-qty-input"
              type="text"
              inputMode="numeric"
              value={rawInput}
              onChange={(e) => {
                setRawInput(e.target.value);
                if (!touched) setTouched(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirm();
              }}
              placeholder="Nhập số lượng (VD: 40)"
              className={`w-full min-h-[46px] px-[12px] rounded-[8px] border text-[16px] font-semibold text-[#101828] focus:outline-none ${
                showError
                  ? 'border-[#E7000B] bg-[#FEF2F2]/40'
                  : 'border-[#D1D5DC] bg-white focus:border-[#155DFC]'
              }`}
            />

            {showError && (
              <p
                role="alert"
                className="text-[12px] font-medium text-[#E7000B]"
              >
                {validation.errorMessage}
              </p>
            )}

            <p className="text-[12px] leading-[17px] text-[#6A7282]">
              Nhập số nguyên dương cho phiên nhận này. Nếu chỉnh sửa lại, giá trị mới sẽ thay thế số lượng phiên hiện tại (không cộng dồn).
            </p>

            {/* Dynamic Orange Excess Warning / RETURN_RETAGGING Block Card */}
            {excessDelta > 0 && (
              <div
                data-source-node="1710:2653"
                className="rounded-[10px] border border-[#FFD6A7] bg-[#FFF7ED] p-[12px] flex items-start gap-[8px]"
              >
                <AlertTriangle
                  size={17}
                  className="text-[#CA3500] shrink-0 mt-[1px]"
                />
                <div className="text-[12px] leading-[18px] text-[#9F2D00]">
                  <p className="font-semibold text-[#CA3500]">
                    {returnRetaggingBlocked
                      ? RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE
                      : `Cảnh báo nhận vượt số lượng còn lại (+${excessDelta})`}
                  </p>
                  <p>
                    {returnRetaggingBlocked
                      ? `Số lượng tối đa được phép nhập là ${remainingQty} SP theo phân bổ hàng hoàn Kho Trung Tâm.`
                      : `Bạn đang nhập ${validation.parsedQuantity} SP (vượt ${excessDelta} SP so với còn lại ${remainingQty}). Hệ thống vẫn cho phép ghi nhận đầy đủ số lượng thực tế.`}
                  </p>
                </div>
              </div>
            )}

            {line && line.sessionQuantity > 0 && (
              <button
                type="button"
                onClick={handleClearQuantity}
                className="inline-flex items-center gap-[5px] text-[12px] font-medium text-[#E7000B] hover:underline cursor-pointer pt-[2px]"
              >
                <RotateCcw size={13} />
                <span>Xóa SL phiên này (đặt về chưa nhập)</span>
              </button>
            )}
          </section>
        )}
      </main>

      {/* Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={
          isReadOnly
            ? [
                {
                  id: 'back-to-receipt',
                  label: 'Quay lại',
                  tone: 'neutral',
                  icon: <ArrowLeft size={17} aria-hidden="true" />,
                  onClick: () => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL),
                },
                createReturnToListFabAction(handleRequestReturnToList, {
                  id: 'p10-qty-return-to-list',
                }),
              ]
            : [
                {
                  id: 'confirm-quantity',
                  label: 'Ghi nhận',
                  tone: 'primary',
                  icon: <CheckCircle2 size={17} aria-hidden="true" />,
                  disabled: !canConfirm,
                  disabledReason: returnRetaggingBlocked
                    ? RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE
                    : !validation.valid
                      ? (validation.errorMessage ??
                        'Số lượng phải là số nguyên dương.')
                      : undefined,
                  onClick: handleConfirm,
                },
                {
                  id: 'cancel-edit',
                  label: 'Hủy',
                  tone: 'neutral',
                  icon: <X size={17} aria-hidden="true" />,
                  onClick: handleCancelEdit,
                },
                createReturnToListFabAction(handleRequestReturnToList, {
                  id: 'p10-qty-return-to-list',
                }),
              ]
        }
        hidden={returnGuardOpen}
      />

      <ReturnToListGuardDialog
        open={returnGuardOpen}
        kind={returnGuardKind}
        canSaveDraft={returnCanSaveDraft}
        documentCode={workingReceipt.documentCode}
        customDescription={
          hasPendingQuantityInput && returnGuardKind === 'PROMPT_UNSAVED_CHANGES'
            ? 'Số lượng bạn vừa nhập chưa được ghi nhận vào phiếu. Nếu về danh sách ngay bây giờ, các thay đổi chưa lưu sẽ bị bỏ qua.'
            : undefined
        }
        saveError={returnSaveError}
        onStay={() => {
          setReturnGuardOpen(false);
          setReturnSaveError(null);
        }}
        onSaveAndReturn={handleSaveDraftAndReturn}
        onDiscardAndReturn={handleDiscardAndReturn}
        onConfirmCleanDraftReturn={handleCleanDraftReturn}
      />
    </MobileAppShell>
  );
};
