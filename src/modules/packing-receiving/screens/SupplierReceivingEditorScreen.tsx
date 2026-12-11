/**
 * Phase 06 & Phase 07 R2.0 — P10: M1-F5 Chi tiết / Tạo & Chỉnh sửa Phiếu Nhập hàng (RFID & Thường)
 * Covers Figma V2 Nodes:
 * - RFID Editor: 1829:2, 1829:389, 1829:830, 1829:1079, 1829:1237, 1710:1805
 * - Non-RFID Editor: 1829:1167, 1710:2598, 1710:2712, 1710:2813
 * - Completed Read-Only Detail: 1710:2161 (RFID), 1710:3060 (Non-RFID)
 *
 * Strictly enforces:
 * - Unconditional React hook declaration order (FINAL-F06).
 * - Exact Figma traceability node IDs (FINAL-F04: 1829:1167 for Non-RFID editor).
 * - Authoritative PL line integrity warnings (FINAL-F02 — no silent ?? 0 fallback on orphaned lines).
 * - Exclusive SKU tab classification (RFID: Chưa quét / Hợp lệ / Không hợp lệ; Non-RFID: Chưa nhập / Khớp / Không khớp).
 * - NEW_GOODS allows RFID & Non-RFID over-receipt with Discrepancy + Notification alerts;
 *   RETURN_RETAGGING strictly blocks excess allocation and checks TEMP_CENTRAL balance.
 * - Post-completion navigates to updated source PL Detail (FINAL-F06 / APP-M1-F4-AC-08).
 */

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Edit3,
  ListChecks,
  Radio,
  Save,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  isPackingListDocument,
  SupplierReceivingLine,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import {
  SupplierReceivingStatusBadge,
  SupplierReceivingTypeBadge,
} from '../components/PackingReceivingBadges';
import {
  ReceivingCompleteConfirmDialog,
  ReceivingSaveDraftDialog,
} from '../components/PackingReceivingDialogs';
import { P10_ROUTE_PATHS } from '../p10Routes';
import {
  buildCommittedReceiptLineViews,
  classifyNonRfidSkuLine,
  classifyRfidSkuLine,
  computePackingListSummary,
  computeWorkingReceiptValue,
  formatIsoDateTimeShort,
  formatVndCurrency,
  getUnresolvedInvalidCount,
  getWorkingReceiptTotalUnits,
  NonRfidReceivingSkuTab,
  RfidReceivingSkuTab,
} from '../services/packingListReadModel';
import {
  evaluateReceivingCompletionEligibility,
  RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE,
} from '../services/supplierReceivingCompletionService';
import { revalidateDraftAgainstLiveDataset } from '../services/supplierReceivingDraftService';
import { usePackingReceiving } from '../state/PackingReceivingContext';

export const SupplierReceivingEditorScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate, onBack }) => {
  const { activeActor } = useActorPermission();
  const {
    dataset,
    receivingDocuments,
    workingReceipt,
    receiptEntryOrigin,
    selectPackingList,
    setPlDetailBackOrigin,
    selectActiveReceiptLine,
    saveCurrentDraft,
    completeCurrentReceipt,
    showToast,
    simulateNextCommitFailure,
    setSimulateNextCommitFailure,
  } = usePackingReceiving();

  const [rfidTab, setRfidTab] = useState<RfidReceivingSkuTab>('UNSCANNED');
  const [nonRfidTab, setNonRfidTab] =
    useState<NonRfidReceivingSkuTab>('UNENTERED');
  const [draftDialogOpen, setDraftDialogOpen] = useState(false);
  const [completeDialogOpen, setCompleteDialogOpen] = useState(false);
  const [reviewedSignature, setReviewedSignature] = useState<string>('');
  const [pendingOperationId, setPendingOperationId] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [qcPanelOpen, setQcPanelOpen] = useState(false);

  const sourcePl = useMemo(() => {
    if (!workingReceipt) return null;
    const found = dataset.packingLists.find(
      (doc) =>
        isPackingListDocument(doc) && doc.id === workingReceipt.packingListId
    );
    return found && isPackingListDocument(found) ? found : null;
  }, [dataset.packingLists, workingReceipt]);

  const plSummary = useMemo(() => {
    if (!sourcePl) return null;
    return computePackingListSummary(sourcePl, receivingDocuments);
  }, [sourcePl, receivingDocuments]);

  const isCompleted =
    workingReceipt?.status === SupplierReceivingStatus.COMPLETED;
  const isRfid = workingReceipt?.receivingType === SupplierReceivingType.RFID;
  const plType = sourcePl?.packingListType ?? 'NEW_GOODS';

  const completionEval = useMemo(() => {
    if (!workingReceipt || isCompleted) return null;
    return evaluateReceivingCompletionEligibility(
      dataset,
      workingReceipt,
      activeWarehouse.id,
      activeActor
    );
  }, [dataset, workingReceipt, activeWarehouse.id, activeActor, isCompleted]);

  const draftRevalidation = useMemo(() => {
    if (!workingReceipt || isCompleted) return null;
    return revalidateDraftAgainstLiveDataset(
      dataset,
      workingReceipt,
      activeWarehouse.id
    );
  }, [dataset, workingReceipt, activeWarehouse.id, isCompleted]);

  const committedLines = useMemo(() => {
    if (!workingReceipt || !isCompleted) return [];
    return buildCommittedReceiptLineViews(workingReceipt, plSummary);
  }, [workingReceipt, isCompleted, plSummary]);

  // FINAL-F06: All hooks MUST be called unconditionally above any early return!
  const rfidGroups = useMemo(() => {
    const unscanned: SupplierReceivingLine[] = [];
    const valid: SupplierReceivingLine[] = [];
    const invalid: SupplierReceivingLine[] = [];
    if (workingReceipt && !isCompleted && isRfid) {
      for (const line of workingReceipt.receiptLines) {
        const cls = classifyRfidSkuLine(line);
        if (cls === 'INVALID') invalid.push(line);
        else if (cls === 'VALID') valid.push(line);
        else unscanned.push(line);
      }
    }
    return { unscanned, valid, invalid };
  }, [workingReceipt, isCompleted, isRfid]);

  const nonRfidGroups = useMemo(() => {
    const unentered: SupplierReceivingLine[] = [];
    const matched: SupplierReceivingLine[] = [];
    const mismatched: SupplierReceivingLine[] = [];
    if (workingReceipt && !isCompleted && !isRfid) {
      for (const line of workingReceipt.receiptLines) {
        const rem =
          plSummary?.lineTotalsById.get(line.packingListLineId)
            ?.remainingQuantity ?? 0;
        const cls = classifyNonRfidSkuLine(line, rem);
        if (cls === 'MATCHED') matched.push(line);
        else if (cls === 'MISMATCHED') mismatched.push(line);
        else unentered.push(line);
      }
    }
    return { unentered, matched, mismatched };
  }, [workingReceipt, isCompleted, isRfid, plSummary]);

  if (!workingReceipt) {
    return (
      <MobileAppShell screenId="P10-RECEIPT-DETAIL" sourceNodeId="1829:2">
        <AppHeader title="Chi tiết Phiếu Nhập" onBack={onBack} />
        <main className="flex-1 bg-[#F9FAFB] p-[16px] flex flex-col items-center justify-center text-center gap-[12px]">
          <p className="text-[14px] text-[#4A5565]">
            Chưa có Phiếu Nhập nào đang mở.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P10_ROUTE_PATHS.RECEIVING_DOCUMENTS)}
            className="min-h-[40px] px-[16px] rounded-[8px] bg-[#155DFC] text-white text-[14px] font-medium cursor-pointer"
          >
            Về Danh sách Nhập hàng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const navigateBackToOrigin = () => {
    if (receiptEntryOrigin === 'PL_DETAIL') {
      onNavigate(P10_ROUTE_PATHS.PACKING_LIST_DETAIL);
    } else {
      onNavigate(P10_ROUTE_PATHS.RECEIVING_DOCUMENTS);
    }
  };

  // ============================================================================
  // READ-ONLY COMPLETED DETAIL VIEW (Nodes 1710:2161 & 1710:3060)
  // ============================================================================
  if (isCompleted) {
    const evidence = workingReceipt.completionEvidence;
    const plReceivedAfter =
      plSummary?.receivedTotal ?? evidence?.totalReceivedUnits ?? 0;
    const plExpectedAfter =
      plSummary?.expectedTotal ?? evidence?.totalReceivedUnits ?? 0;
    const displayReceiptValue =
      evidence?.totalReceiptValue ??
      workingReceipt.receiptValue ??
      computeWorkingReceiptValue(workingReceipt);

    return (
      <MobileAppShell
        screenId="P10-RECEIPT-COMPLETED"
        sourceNodeId={isRfid ? '1710:2161' : '1710:3060'}
      >
        <AppHeader
          title={`Chi tiết ${workingReceipt.documentCode}`}
          onBack={navigateBackToOrigin}
          backAriaLabel="Quay lại danh sách"
          sourceReference={isRfid ? '1710:2161' : '1710:3060'}
        />

        <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[96px] space-y-[14px]">
          {/* Metadata Card */}
          <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] space-y-[10px]">
            <div className="flex items-start justify-between gap-[8px]">
              <div className="min-w-0">
                <p className="text-[16px] font-semibold text-[#101828]">
                  {workingReceipt.documentCode}
                </p>
                <p className="text-[13px] text-[#4A5565] truncate">
                  Từ {workingReceipt.packingListCode} •{' '}
                  {workingReceipt.supplierName}
                </p>
              </div>
              <div className="flex items-center gap-[6px] shrink-0">
                <SupplierReceivingTypeBadge
                  type={workingReceipt.receivingType}
                />
                <SupplierReceivingStatusBadge status={workingReceipt.status} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-[10px] pt-[8px] border-t border-[#F3F4F6] text-[12px]">
              <div>
                <span className="text-[#6A7282] block">Hoàn thành lúc</span>
                <span className="font-medium text-[#101828]">
                  {formatIsoDateTimeShort(workingReceipt.completedAt)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[#6A7282] block">Trị giá phiếu nhập</span>
                <span className="font-semibold text-[#101828]">
                  {formatVndCurrency(displayReceiptValue)}
                </span>
              </div>
            </div>
          </section>

          {/* Green Summary Panel (Tóm tắt phiên nhập) */}
          {evidence && (
            <section className="rounded-[12px] border border-[#B9F8CF] bg-[#F0FDF4] p-[14px] space-y-[8px]">
              <div className="flex items-center gap-[6px] text-[14px] font-semibold text-[#008236]">
                <CheckCircle2 size={17} />
                <span>Tóm tắt phiên nhập</span>
              </div>
              <div className="space-y-[5px] text-[13px] text-[#016630]">
                <div className="flex justify-between">
                  <span>Số SKU đã nhập phiên này</span>
                  <span className="font-semibold">
                    {committedLines.length} SKU
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>
                    {isRfid ? 'Tổng EPC đã gán SKU' : 'Tổng SL đã nhập phiên này'}
                  </span>
                  <span className="font-semibold">
                    {evidence.totalReceivedUnits} {isRfid ? 'EPC' : 'SP'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Lũy kế Packing List hiện tại</span>
                  <span className="font-semibold">
                    {plReceivedAfter} / {plExpectedAfter}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* Committed Affected SKU Lines ONLY */}
          <section className="space-y-[10px]">
            <h2 className="text-[14px] font-semibold text-[#101828]">
              Danh sách SKUs đã nhập ({committedLines.length})
            </h2>

            {committedLines.map((cl) => (
              <button
                key={cl.packingListLineId}
                type="button"
                onClick={() => {
                  selectActiveReceiptLine(cl.packingListLineId);
                  onNavigate(
                    isRfid
                      ? P10_ROUTE_PATHS.EPC_DETAIL
                      : P10_ROUTE_PATHS.QUANTITY_INPUT
                  );
                }}
                className="w-full text-left rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] hover:border-[#155DFC] transition-colors cursor-pointer space-y-[10px]"
              >
                <div className="flex items-start justify-between gap-[8px]">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#101828]">
                      {cl.skuCode}
                    </p>
                    <p className="text-[13px] text-[#4A5565] truncate">
                      {cl.productName}
                    </p>
                  </div>
                  <ChevronRight
                    size={18}
                    className="text-[#99A1AF] shrink-0 mt-[2px]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-[8px] pt-[8px] border-t border-[#F3F4F6] text-[12px] text-center">
                  <div className="rounded-[8px] bg-[#F9FAFB] p-[7px]">
                    <span className="text-[#6A7282] block">Dự kiến</span>
                    <span className="font-semibold text-[#101828]">
                      {cl.expectedQuantity}
                    </span>
                  </div>
                  <div className="rounded-[8px] bg-[#EFF6FF] p-[7px]">
                    <span className="text-[#1447E6] block">Phiên này</span>
                    <span className="font-semibold text-[#1447E6]">
                      +{cl.committedQuantity}
                    </span>
                  </div>
                  {cl.excessQuantity > 0 ? (
                    <div className="rounded-[8px] bg-[#FFF7ED] border border-[#FFD6A7] p-[7px]">
                      <span className="text-[#CA3500] block">Dư</span>
                      <span className="font-semibold text-[#CA3500]">
                        +{cl.excessQuantity}
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-[8px] bg-[#F0FDF4] p-[7px]">
                      <span className="text-[#008236] block">Đã nhận</span>
                      <span className="font-semibold text-[#008236]">
                        {cl.resultingCumulativeReceived}
                      </span>
                    </div>
                  )}
                </div>

                {isRfid && (
                  <p className="text-[12px] font-medium text-[#155DFC]">
                    Xem {cl.committedEpcs.length} EPC đã gán →
                  </p>
                )}
              </button>
            ))}
          </section>
        </main>

        {/* Read-only Sticky Footer (NO Hoàn thành / NO Mở lại) */}
        <footer className="sticky bottom-0 left-0 right-0 bg-white border-t border-[#E5E7EB] p-[12px] px-[16px]">
          <button
            type="button"
            onClick={navigateBackToOrigin}
            className="w-full min-h-[42px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-semibold text-[#101828] cursor-pointer"
          >
            Quay lại
          </button>
        </footer>
      </MobileAppShell>
    );
  }

  // ============================================================================
  // ACTIVE DRAFT / WORKING EDITOR VIEW (RFID & Non-RFID)
  // ============================================================================
  const visibleLines = isRfid
    ? rfidTab === 'INVALID'
      ? rfidGroups.invalid
      : rfidTab === 'VALID'
        ? rfidGroups.valid
        : rfidGroups.unscanned
    : nonRfidTab === 'MATCHED'
      ? nonRfidGroups.matched
      : nonRfidTab === 'MISMATCHED'
        ? nonRfidGroups.mismatched
        : nonRfidGroups.unentered;

  const totalUnits = getWorkingReceiptTotalUnits(workingReceipt);
  const canComplete = Boolean(completionEval?.allowed);

  const handleOpenCompleteDialog = () => {
    setActionError(null);
    if (!completionEval || !completionEval.allowed || !completionEval.completionSignature) {
      setActionError(
        completionEval?.blockMessage ??
          'Phiếu nhập chưa đủ điều kiện hoàn thành.'
      );
      return;
    }
    setReviewedSignature(completionEval.completionSignature);
    setPendingOperationId(
      `P10-CMP-${workingReceipt.id}-${Date.now().toString(36)}`
    );
    setCompleteDialogOpen(true);
  };

  const handleConfirmComplete = () => {
    setCompleteDialogOpen(false);
    const res = completeCurrentReceipt({
      completionOperationId: pendingOperationId,
      reviewedCompletionSignature: reviewedSignature,
    });
    if (!res.success) {
      setActionError(res.errorMessage ?? 'Không thể hoàn thành phiếu nhập.');
      return;
    }
    // FINAL-F06 & APP-M1-F4-AC-08: Navigate directly to updated source Packing List Detail
    selectPackingList(workingReceipt.packingListId);
    setPlDetailBackOrigin(
      receiptEntryOrigin === 'RECEIVING_LIST' ? 'RECEIVING_LIST' : 'PACKING_LISTS'
    );
    showToast(
      `Thành công! Đã hoàn thành ${res.document?.documentCode ?? workingReceipt.documentCode}`,
      'success'
    );
    onNavigate(P10_ROUTE_PATHS.PACKING_LIST_DETAIL);
  };

  const handleConfirmSaveDraft = () => {
    setDraftDialogOpen(false);
    setActionError(null);
    const res = saveCurrentDraft();
    if (!res.success) {
      setActionError(res.errorMessage ?? 'Không thể lưu tạm phiếu nhập.');
      return;
    }
    showToast(
      `Đã lưu tạm ${res.document?.documentCode ?? workingReceipt.documentCode}`,
      'info'
    );
    onNavigate(P10_ROUTE_PATHS.RECEIVING_DOCUMENTS);
  };

  // FINAL-F04: Non-RFID Editor maps to Figma V2 node 1829:1167
  const sourceNodeId = isRfid ? '1829:2' : '1829:1167';

  return (
    <MobileAppShell screenId="P10-RECEIPT-EDITOR" sourceNodeId={sourceNodeId}>
      <AppHeader
        title={`Phiếu Nhập ${workingReceipt.documentCode}`}
        onBack={navigateBackToOrigin}
        backAriaLabel="Quay lại"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[118px] space-y-[14px]">
        {/* Header Metadata Summary */}
        <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] space-y-[10px]">
          <div className="flex items-start justify-between gap-[8px]">
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-[#101828]">
                Từ {workingReceipt.packingListCode}
              </p>
              <p className="text-[12px] text-[#4A5565] truncate">
                {workingReceipt.supplierName}
              </p>
            </div>
            <div className="flex items-center gap-[6px] shrink-0">
              <SupplierReceivingTypeBadge type={workingReceipt.receivingType} />
              <SupplierReceivingStatusBadge status={workingReceipt.status} />
            </div>
          </div>

          {plSummary && (
            <div className="grid grid-cols-2 gap-[8px] pt-[8px] border-t border-[#F3F4F6] text-[12px]">
              <div>
                <span className="text-[#6A7282] block">
                  SL SP PL (Đã nhận / Dự kiến)
                </span>
                <span className="font-semibold text-[#101828]">
                  {plSummary.receivedTotal} / {plSummary.expectedTotal}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[#6A7282] block">
                  {isRfid ? 'SL EPC phiên này' : 'SL SP phiên này'}
                </span>
                <span className="font-semibold text-[#155DFC]">
                  {totalUnits} {isRfid ? 'EPC' : 'SP'}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Action / Blocking Error Banner */}
        {actionError && (
          <div
            role="alert"
            className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] p-[12px] flex items-start gap-[8px] text-[12px] text-[#9F0712]"
          >
            <AlertTriangle size={16} className="shrink-0 mt-[1px]" />
            <span>{actionError}</span>
          </div>
        )}

        {/* FINAL-F02: Authoritative PL Integrity Error Banner */}
        {draftRevalidation?.hasAuthoritativePlErrors && (
          <div
            role="alert"
            data-source-node="FRS_DERIVED_UI"
            className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] p-[12px] space-y-[4px] text-[12px] text-[#9F0712]"
          >
            <div className="flex items-center gap-[6px] font-semibold">
              <AlertTriangle size={15} />
              <span>Dữ liệu phiếu nhập không khớp với Packing List gốc:</span>
            </div>
            <ul className="pl-[18px] list-disc space-y-[2px]">
              {draftRevalidation.plIntegrityReport.violations
                .slice(0, 3)
                .map((v, idx) => (
                  <li key={`${v.code}-${idx}`}>{v.message}</li>
                ))}
            </ul>
          </div>
        )}

        {/* RFID Excess Banner (Allowed on NEW_GOODS with Discrepancy Alert; Blocked on RETURN_RETAGGING) */}
        {isRfid &&
          completionEval?.excessLines &&
          completionEval.excessLines.length > 0 && (
            <div className="rounded-[10px] border border-[#FFD6A7] bg-[#FFF7ED] p-[12px] flex items-start gap-[8px] text-[12px] text-[#CA3500]">
              <AlertTriangle size={16} className="shrink-0 mt-[1px]" />
              <div>
                <p className="font-semibold">
                  {plType === 'RETURN_RETAGGING'
                    ? RETURN_RETAGGING_EXCESS_BLOCK_MESSAGE
                    : 'Cảnh báo nhận dư RFID so với số lượng còn lại trên PL'}
                </p>
                <p className="mt-[2px] text-[#9F2D00]">
                  {plType === 'RETURN_RETAGGING'
                    ? 'Vui lòng mở “Xem DS EPC” và dùng “Hủy gán” để đưa số lượng về đúng giới hạn hàng hoàn đã phân bổ.'
                    : 'Hệ thống vẫn cho phép hoàn thành phiếu nhập theo thực tế và sẽ ghi nhận sự kiện chênh lệch dư.'}
                </p>
              </div>
            </div>
          )}

        {/* Stale Draft Revalidation Conflict Warning */}
        {draftRevalidation?.hasStaleConflicts && (
          <div className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] p-[12px] space-y-[4px] text-[12px] text-[#9F0712]">
            <div className="flex items-center gap-[6px] font-semibold">
              <AlertTriangle size={15} />
              <span>
                Phát hiện {draftRevalidation.staleConflicts.length} EPC tạm không còn hợp lệ:
              </span>
            </div>
            <ul className="pl-[18px] list-disc space-y-[2px]">
              {draftRevalidation.staleConflicts.slice(0, 3).map((c) => (
                <li key={c.candidateId}>
                  {c.canonicalEpcCode} ({c.skuCode}): {c.reason}
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-[#7F1D1D]">
              Mở “Xem DS EPC” để Hủy gán các EPC xung đột trước khi hoàn thành.
            </p>
          </div>
        )}

        {/* Section Heading + Exclusive 3 Tabs */}
        <section className="space-y-[10px]">
          <h2 className="text-[14px] font-semibold text-[#101828]">
            {isRfid ? 'Chọn SKUs RFID cần nhập' : 'Chọn SKUs thường cần nhập'}
          </h2>

          {isRfid ? (
            <div className="grid grid-cols-3 gap-[6px]">
              {(
                [
                  {
                    id: 'UNSCANNED',
                    label: `Chưa quét (${rfidGroups.unscanned.length})`,
                  },
                  {
                    id: 'VALID',
                    label: `Hợp lệ (${rfidGroups.valid.length})`,
                  },
                  {
                    id: 'INVALID',
                    label: `Không hợp lệ (${rfidGroups.invalid.length})`,
                  },
                ] as const
              ).map((t) => {
                const active = rfidTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setRfidTab(t.id)}
                    className={`min-h-[36px] px-[6px] rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer truncate ${
                      active
                        ? t.id === 'INVALID'
                          ? 'bg-[#E7000B] text-white'
                          : 'bg-[#155DFC] text-white'
                        : 'bg-white border border-[#E5E7EB] text-[#4A5565]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-[6px]">
              {(
                [
                  {
                    id: 'UNENTERED',
                    label: `Chưa nhập (${nonRfidGroups.unentered.length})`,
                  },
                  {
                    id: 'MATCHED',
                    label: `Khớp (${nonRfidGroups.matched.length})`,
                  },
                  {
                    id: 'MISMATCHED',
                    label: `Không khớp (${nonRfidGroups.mismatched.length})`,
                  },
                ] as const
              ).map((t) => {
                const active = nonRfidTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setNonRfidTab(t.id)}
                    className={`min-h-[36px] px-[6px] rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer truncate ${
                      active
                        ? 'bg-[#155DFC] text-white'
                        : 'bg-white border border-[#E5E7EB] text-[#4A5565]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* SKU Cards */}
          {visibleLines.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[20px] text-center text-[13px] text-[#6A7282]">
              Không có SKU nào trong mục này.
            </div>
          ) : (
            <div className="space-y-[10px]">
              {visibleLines.map((line) => {
                const totals = plSummary?.lineTotalsById.get(
                  line.packingListLineId
                );
                const isOrphanedLine = !totals;
                const expectedDisplay = totals ? totals.expectedQuantity : 'Lỗi';
                const prevRecvDisplay = totals ? totals.receivedQuantity : 'Lỗi';
                const remainingNum = totals?.remainingQuantity ?? 0;
                const remainingDisplay = totals ? totals.remainingQuantity : 'Lỗi';
                const unresolvedInvalid = getUnresolvedInvalidCount(line);
                const acceptedCount = line.pendingAcceptedEpcs.length;
                const sessionQty = isRfid ? acceptedCount : line.sessionQuantity;
                const sessionExcess = totals
                  ? Math.max(sessionQty - remainingNum, 0)
                  : 0;

                if (isRfid) {
                  const hasExcessWarning = !isOrphanedLine && acceptedCount > remainingNum;
                  return (
                    <div
                      key={line.packingListLineId}
                      className={`rounded-[12px] border bg-white p-[14px] space-y-[10px] ${
                        isOrphanedLine || unresolvedInvalid > 0
                          ? 'border-[#FFC9C9]'
                          : hasExcessWarning
                            ? 'border-[#FFD6A7]'
                            : acceptedCount > 0
                              ? 'border-[#B9F8CF]'
                              : 'border-[#E5E7EB]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-[8px]">
                        <div className="min-w-0">
                          <p className="text-[14px] font-semibold text-[#101828]">
                            {line.skuCode}
                          </p>
                          <p className="text-[13px] text-[#4A5565] truncate">
                            {line.productName}
                          </p>
                        </div>
                        <span className="text-[11px] font-semibold px-[7px] py-[2px] rounded-[6px] bg-[#EFF6FF] text-[#1447E6] shrink-0">
                          Còn lại: {remainingDisplay}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-[8px] text-[12px] text-center">
                        <div className="rounded-[8px] bg-[#F9FAFB] p-[6px]">
                          <span className="text-[#6A7282] block">Dự kiến</span>
                          <span className="font-semibold text-[#101828]">
                            {expectedDisplay}
                          </span>
                        </div>
                        <div className="rounded-[8px] bg-[#F9FAFB] p-[6px]">
                          <span className="text-[#6A7282] block">Đã nhận</span>
                          <span className="font-semibold text-[#101828]">
                            {prevRecvDisplay}
                          </span>
                        </div>
                        <div className="rounded-[8px] bg-[#F0FDF4] p-[6px]">
                          <span className="text-[#008236] block">Hợp lệ</span>
                          <span className="font-semibold text-[#008236]">
                            {acceptedCount}
                          </span>
                        </div>
                      </div>

                      {unresolvedInvalid > 0 && (
                        <p className="text-[12px] font-medium text-[#E7000B]">
                          ⚠ {unresolvedInvalid} EPC không hợp lệ cần xử lý trước khi hoàn thành.
                        </p>
                      )}

                      {hasExcessWarning && (
                        <p className="text-[12px] font-medium text-[#CA3500]">
                          ⚠ Nhận dư +{acceptedCount - remainingNum} EPC ({acceptedCount}/{remainingNum})
                        </p>
                      )}

                      <div className="grid grid-cols-2 gap-[8px] pt-[4px]">
                        <button
                          type="button"
                          onClick={() => {
                            selectActiveReceiptLine(line.packingListLineId);
                            onNavigate(P10_ROUTE_PATHS.RFID_SCANNER);
                          }}
                          className="min-h-[38px] px-[10px] rounded-[8px] bg-[#030213] hover:bg-[#1E1E2E] text-white text-[13px] font-medium flex items-center justify-center gap-[6px] cursor-pointer"
                        >
                          <Radio size={14} />
                          <span>Map EPC</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            selectActiveReceiptLine(line.packingListLineId);
                            onNavigate(P10_ROUTE_PATHS.EPC_DETAIL);
                          }}
                          className="min-h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#101828] text-[13px] font-medium flex items-center justify-center gap-[6px] cursor-pointer"
                        >
                          <ListChecks size={14} />
                          <span>Xem DS EPC</span>
                        </button>
                      </div>
                    </div>
                  );
                }

                // Non-RFID SKU Card (tap to enter/edit quantity)
                return (
                  <button
                    key={line.packingListLineId}
                    type="button"
                    onClick={() => {
                      selectActiveReceiptLine(line.packingListLineId);
                      onNavigate(P10_ROUTE_PATHS.QUANTITY_INPUT);
                    }}
                    className={`w-full text-left rounded-[12px] border bg-white p-[14px] hover:border-[#155DFC] transition-colors cursor-pointer space-y-[10px] ${
                      isOrphanedLine
                        ? 'border-[#FFC9C9]'
                        : sessionExcess > 0
                          ? 'border-[#FFD6A7]'
                          : sessionQty > 0 && sessionQty === remainingNum
                            ? 'border-[#B9F8CF]'
                            : 'border-[#E5E7EB]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-[8px]">
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#101828]">
                          {line.skuCode}
                        </p>
                        <p className="text-[13px] text-[#4A5565] truncate">
                          {line.productName}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-[4px] text-[12px] font-medium text-[#155DFC] shrink-0">
                        <Edit3 size={14} />
                        <span>{sessionQty > 0 ? 'Sửa SL' : 'Nhập SL'}</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-[6px] text-[11px] text-center">
                      <div className="rounded-[8px] bg-[#F9FAFB] p-[6px]">
                        <span className="text-[#6A7282] block">Dự kiến</span>
                        <span className="text-[13px] font-semibold text-[#101828]">
                          {expectedDisplay}
                        </span>
                      </div>
                      <div className="rounded-[8px] bg-[#F9FAFB] p-[6px]">
                        <span className="text-[#6A7282] block">Đã nhận</span>
                        <span className="text-[13px] font-semibold text-[#101828]">
                          {prevRecvDisplay}
                        </span>
                      </div>
                      <div className="rounded-[8px] bg-[#EFF6FF] p-[6px]">
                        <span className="text-[#1447E6] block">Còn lại</span>
                        <span className="text-[13px] font-semibold text-[#1447E6]">
                          {remainingDisplay}
                        </span>
                      </div>
                      <div
                        className={`rounded-[8px] p-[6px] ${
                          sessionExcess > 0
                            ? 'bg-[#FFF7ED] border border-[#FFD6A7]'
                            : sessionQty > 0
                              ? 'bg-[#F0FDF4]'
                              : 'bg-[#F9FAFB]'
                        }`}
                      >
                        <span
                          className={`block ${
                            sessionExcess > 0
                              ? 'text-[#CA3500]'
                              : sessionQty > 0
                                ? 'text-[#008236]'
                                : 'text-[#6A7282]'
                          }`}
                        >
                          Phiên này
                        </span>
                        <span
                          className={`text-[13px] font-semibold ${
                            sessionExcess > 0
                              ? 'text-[#CA3500]'
                              : sessionQty > 0
                                ? 'text-[#008236]'
                                : 'text-[#101828]'
                          }`}
                        >
                          {sessionQty}
                        </span>
                      </div>
                    </div>

                    {sessionExcess > 0 && (
                      <div className="rounded-[8px] bg-[#FFF7ED] border border-[#FFD6A7] px-[10px] py-[6px] text-[12px] font-medium text-[#CA3500]">
                        Cảnh báo dư: +{sessionExcess} so với số lượng còn lại ({remainingNum})
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Collapsible Prototype QC Helper (rollback simulation) */}
        <section className="rounded-[10px] border border-[#E5E7EB] bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setQcPanelOpen((p) => !p)}
            className="w-full min-h-[40px] px-[14px] flex items-center justify-between text-[12px] font-semibold text-[#4A5565] cursor-pointer"
          >
            <span>Tùy chọn kiểm thử giao dịch (Prototype QC)</span>
            {qcPanelOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {qcPanelOpen && (
            <div className="px-[14px] pb-[12px] pt-[6px] border-t border-[#F3F4F6]">
              <label className="flex items-center gap-[8px] text-[12px] text-[#364153] cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateNextCommitFailure}
                  onChange={(e) =>
                    setSimulateNextCommitFailure(e.target.checked)
                  }
                />
                <span>
                  Mô phỏng lỗi ghi dữ liệu ở lần Hoàn thành kế tiếp (kiểm tra rollback)
                </span>
              </label>
            </div>
          )}
        </section>
      </main>

      {/* Sticky Footer: Lưu tạm + Hoàn thành Phiếu Nhập */}
      <footer className="sticky bottom-0 left-0 right-0 bg-white border-t border-[#E5E7EB] p-[12px] px-[16px] grid grid-cols-5 gap-[10px]">
        <button
          type="button"
          onClick={() => setDraftDialogOpen(true)}
          className="col-span-2 min-h-[42px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[13px] font-semibold text-[#101828] flex items-center justify-center gap-[6px] cursor-pointer whitespace-nowrap"
        >
          <Save size={15} />
          <span>Lưu tạm</span>
        </button>
        <button
          type="button"
          disabled={!canComplete}
          onClick={handleOpenCompleteDialog}
          className={`col-span-3 min-h-[42px] px-[10px] rounded-[8px] text-[13px] font-semibold flex items-center justify-center whitespace-nowrap transition-colors ${
            canComplete
              ? 'bg-[#155DFC] hover:bg-[#1447E6] text-white cursor-pointer'
              : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
          }`}
        >
          Hoàn thành Phiếu Nhập
        </button>
      </footer>

      <ReceivingSaveDraftDialog
        open={draftDialogOpen}
        documentCode={workingReceipt.documentCode}
        receivingType={workingReceipt.receivingType}
        totalUnits={totalUnits}
        onConfirm={handleConfirmSaveDraft}
        onCancel={() => setDraftDialogOpen(false)}
      />

      <ReceivingCompleteConfirmDialog
        open={completeDialogOpen}
        documentCode={workingReceipt.documentCode}
        packingListCode={workingReceipt.packingListCode}
        receivingType={workingReceipt.receivingType}
        totalUnits={completionEval?.totalUnits ?? totalUnits}
        affectedLineCount={completionEval?.positiveSkuLineCount ?? 0}
        excessLines={completionEval?.excessLines ?? []}
        onConfirm={handleConfirmComplete}
        onCancel={() => setCompleteDialogOpen(false)}
      />
    </MobileAppShell>
  );
};
