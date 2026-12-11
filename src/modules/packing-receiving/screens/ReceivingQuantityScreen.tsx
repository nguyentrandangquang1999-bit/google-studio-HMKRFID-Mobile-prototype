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

import { AlertTriangle, RotateCcw } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  isPackingListDocument,
  SupplierReceivingStatus,
} from '../../../domain/models/packingReceiving';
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
    activeReceiptLineId,
    setNonRfidQuantity,
    setHasPendingQuantityEdit,
  } = usePackingReceiving();

  const isCompleted =
    workingReceipt?.status === SupplierReceivingStatus.COMPLETED;

  const line = useMemo(
    () =>
      workingReceipt?.receiptLines.find(
        (l) => l.packingListLineId === activeReceiptLineId
      ) ?? null,
    [workingReceipt, activeReceiptLineId]
  );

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
    const views = buildCommittedReceiptLineViews(workingReceipt, plSummary);
    return views.find((cl) => cl.packingListLineId === activeReceiptLineId) ?? null;
  }, [workingReceipt, isCompleted, plSummary, activeReceiptLineId]);

  const initialValue =
    !isCompleted && line && line.sessionQuantity > 0
      ? String(line.sessionQuantity)
      : '';
  const [rawInput, setRawInput] = useState(initialValue);
  const [touched, setTouched] = useState(false);

  // FINAL-F05: Sync pending quantity edit flag with navigation guard
  useEffect(() => {
    setHasPendingQuantityEdit(!isCompleted && rawInput !== initialValue);
  }, [isCompleted, rawInput, initialValue, setHasPendingQuantityEdit]);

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

  const plType = sourcePl?.packingListType ?? 'NEW_GOODS';
  const skuCode = committedLine?.skuCode ?? line!.skuCode;
  const productName = committedLine?.productName ?? line!.productName;
  const plTotals = plSummary?.lineTotalsById.get(activeReceiptLineId ?? '');
  const expectedQty =
    committedLine?.expectedQuantity ?? plTotals?.expectedQuantity ?? 0;
  const receivedQty =
    committedLine?.resultingCumulativeReceived ??
    plTotals?.receivedQuantity ??
    0;
  const remainingQty =
    committedLine?.remainingQuantity ?? plTotals?.remainingQuantity ?? 0;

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
              <span className="font-bold text-[#101828]">{expectedQty}</span>
            </div>
            <div>
              <span className="text-[#1447E6] block">Đã nhận</span>
              <span className="font-bold text-[#008236]">{receivedQty}</span>
            </div>
            <div>
              <span className="text-[#1447E6] block">Còn lại</span>
              <span className="font-bold text-[#1447E6]">{remainingQty}</span>
            </div>
          </div>
        </section>

        {isCompleted ? (
          <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[16px] space-y-[10px]">
            <p className="text-[13px] font-medium text-[#4A5565]">
              Số lượng đã ghi nhận trong phiếu hoàn thành (chỉ xem)
            </p>
            <p className="text-[28px] font-bold text-[#101828]">
              {committedLine?.committedQuantity ?? 0}{' '}
              <span className="text-[14px] font-medium text-[#6A7282]">SP</span>
            </p>
            {(committedLine?.excessQuantity ?? 0) > 0 && (
              <div className="rounded-[10px] border border-[#FFD6A7] bg-[#FFF7ED] p-[10px] text-[12px] font-medium text-[#CA3500]">
                Nhận dư +{committedLine!.excessQuantity} so với dự kiến.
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

      {/* Sticky Footer */}
      <footer className="sticky bottom-0 left-0 right-0 bg-white border-t border-[#E5E7EB] p-[12px] px-[16px]">
        {isCompleted ? (
          <button
            type="button"
            onClick={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
            className="w-full min-h-[42px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-semibold text-[#101828] cursor-pointer"
          >
            Quay lại
          </button>
        ) : (
          <div className="grid grid-cols-5 gap-[10px]">
            <button
              type="button"
              onClick={handleCancelEdit}
              className="col-span-2 min-h-[42px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-medium text-[#364153] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={handleConfirm}
              className={`col-span-3 min-h-[42px] rounded-[8px] text-[14px] font-semibold ${
                canConfirm
                  ? 'bg-[#030213] hover:bg-[#1E1E2E] text-white cursor-pointer'
                  : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
              }`}
            >
              Ghi nhận
            </button>
          </div>
        )}
      </footer>
    </MobileAppShell>
  );
};
