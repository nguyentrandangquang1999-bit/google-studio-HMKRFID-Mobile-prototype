import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { TransferDocument } from '../../../domain/models/transfer';
import { formatCountTwoDigits } from '../../transfer-out/services/transferSelectors';
import { ReceivingDetailMetadata } from '../components/ReceivingDetailMetadata';
import {
  NonRfidReceiptConfirmDialog,
  ReceivingFailureDialog,
  ReceivingLoadingDialog,
} from '../components/ReceivingDialogs';
import { computeNonRfidComparisons } from '../services/receivingSelectors';
import { validateNonRfidActualQuantityInput } from '../services/receivingValidation';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';

export interface NonRfidReceivingEditorViewProps {
  transfer: TransferDocument;
  onBack: () => void;
}

/**
 * P2 Non-RFID Receiving Editor (Sections XXVII–XXX — Nodes 2458:1051, 2458:1134, 2458:1224).
 * - Expected quantity is strictly read-only.
 * - Actual quantity allows match, shortage (no inline warning), and excess (amber non-blocking warning).
 * - Invalid quantities (non-numeric, <= 0, decimal, empty) display inline red error and block completion.
 * - Single full-width blue "Hoàn thành Nhận" footer button (no Lưu tạm button).
 */
export const NonRfidReceivingEditorView: React.FC<
  NonRfidReceivingEditorViewProps
> = ({ transfer, onBack }) => {
  const {
    dataset,
    workingReceipt,
    setNonRfidQuantityInput,
    isMutating,
    injectNextCompletionFailure,
    setInjectNextCompletionFailure,
    controlledFailureReason,
    setControlledFailureReason,
    completeNonRfid,
    toastMessage,
  } = useReceivingWorkflow();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [completingLoading, setCompletingLoading] = useState(false);
  const [failureReason, setFailureReason] = useState<string | null>(null);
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

  const dispatchedLines = transfer.handoff?.dispatchedNonRfidLines ?? [];
  const rawInputs = workingReceipt?.nonRfidQuantityInputs ?? {};

  const lineStates = useMemo(() => {
    return dispatchedLines.map((line) => {
      const rawValue =
        line.skuId in rawInputs
          ? rawInputs[line.skuId]
          : String(line.dispatchedQuantity);
      const validation = validateNonRfidActualQuantityInput(rawValue);
      const excessCount =
        validation.valid &&
        validation.parsedValue !== null &&
        validation.parsedValue > line.dispatchedQuantity
          ? validation.parsedValue - line.dispatchedQuantity
          : 0;

      return {
        line,
        rawValue,
        validation,
        excessCount,
      };
    });
  }, [dispatchedLines, rawInputs]);

  const hasInvalidQuantity = lineStates.some((s) => !s.validation.valid);
  const hasExcessWarning = lineStates.some((s) => s.excessCount > 0);
  const canComplete =
    dispatchedLines.length > 0 && !hasInvalidQuantity && !isMutating;

  const parsedMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of lineStates) {
      map[s.line.skuId] =
        s.validation.parsedValue ?? s.line.dispatchedQuantity;
    }
    return map;
  }, [lineStates]);

  const comparisonSummary = useMemo(
    () => computeNonRfidComparisons(dispatchedLines, parsedMap),
    [dispatchedLines, parsedMap]
  );

  const sourceNodeId = hasInvalidQuantity
    ? '2458:1224'
    : hasExcessWarning
      ? '2458:1134'
      : '2458:1051';

  const handleConfirmComplete = () => {
    if (!canComplete || completingLoading || isMutating) return;
    setConfirmOpen(false);
    setCompletingLoading(true);
    completingTimerRef.current = setTimeout(() => {
      completingTimerRef.current = null;
      const result = completeNonRfid();
      setCompletingLoading(false);
      if (!result.success) {
        setFailureReason(
          result.errorMessage ?? 'Không thể hoàn thành phiếu nhận.'
        );
      }
    }, 350);
  };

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
          createdByName={transfer.createdByName}
          createdAt={transfer.createdAt}
          receivedByName={transfer.receivedByName}
          receivedAt={transfer.receivedAt}
        />

        <div className="px-[16px] pt-[14px] space-y-[14px]">
          {/* Blue Info Banner */}
          <div className="rounded-[10px] bg-[#EFF6FF] border border-[#BEDBFF] px-[14px] py-[12px] flex items-center gap-[10px]">
            <Info size={18} className="text-[#155DFC] shrink-0" />
            <p className="text-[13px] font-medium text-[#193CB8]">
              Nhập số lượng thực nhận cho từng SKU
            </p>
          </div>

          <h2 className="text-[15px] font-semibold text-[#101828]">
            Danh sách SKUs ({dispatchedLines.length})
          </h2>

          {/* SKU Quantity Cards */}
          <div className="space-y-[12px]">
            {lineStates.map(({ line, rawValue, validation, excessCount }) => {
              const isInvalid = !validation.valid;
              const isExcess = !isInvalid && excessCount > 0;

              const cardBorderClass = isInvalid
                ? 'border-[#FFC9C9]'
                : isExcess
                  ? 'border-[#F0B100]'
                  : 'border-[#E5E7EB]';

              const inputStyleClass = isInvalid
                ? 'bg-[#FEF2F2] border-[#E7000B] text-[#C10007]'
                : isExcess
                  ? 'bg-[#FEFCE8] border-[#F0B100] text-[#894B00]'
                  : 'bg-white border-[#D1D5DC] text-[#101828] focus:border-[#155DFC]';

              return (
                <div
                  key={line.skuId}
                  data-non-rfid-sku-card={line.skuId}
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
                        value={rawValue}
                        onChange={(e) =>
                          setNonRfidQuantityInput(line.skuId, e.target.value)
                        }
                        aria-invalid={isInvalid}
                        className={`w-full h-[44px] px-[12px] rounded-[8px] border text-[15px] font-semibold tabular-nums focus:outline-none ${inputStyleClass}`}
                      />
                    </div>
                  </div>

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

                  {/* Invalid Quantity Red Inline Error (Node 2458:1224) */}
                  {isInvalid && (
                    <div className="mt-[12px] rounded-[8px] bg-[#FEF2F2] border border-[#FFC9C9] px-[12px] py-[10px] flex items-start gap-[8px]">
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
            })}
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
      </main>

      {/* Sticky Footer: Single full-width blue Hoàn thành Nhận button */}
      <div className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] pt-[12px] pb-[max(16px,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          disabled={!canComplete || completingLoading}
          className={
            canComplete && !completingLoading
              ? 'w-full h-[48px] rounded-[10px] bg-[#155DFC] text-white text-[15px] font-semibold hover:bg-[#1447E6] active:bg-[#193CB8] transition-colors cursor-pointer'
              : 'w-full h-[48px] rounded-[10px] bg-[#D1D5DC] text-[#6A7282] text-[15px] font-semibold cursor-not-allowed'
          }
        >
          Hoàn thành Nhận
        </button>
      </div>

      {/* Dialogs */}
      <NonRfidReceiptConfirmDialog
        open={confirmOpen}
        comparisons={comparisonSummary.lines}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmComplete}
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
