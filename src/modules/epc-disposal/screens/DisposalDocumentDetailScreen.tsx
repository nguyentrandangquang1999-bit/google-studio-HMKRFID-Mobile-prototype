import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Info,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  DisposalReasonCode,
  EpcDisposalStatus,
} from '../../../domain/models/epcDisposal';
import { DisposalConfirmationDialog } from '../components/DisposalConfirmationDialog';
import { DisposalGroupedSkuCard } from '../components/DisposalGroupedSkuCard';
import { DisposalLoadingDialog } from '../components/DisposalLoadingDialog';
import { DisposalMetadataCard } from '../components/DisposalMetadataCard';
import { DisposalReasonSelector } from '../components/DisposalReasonSelector';
import { DisposalSuccessDialog } from '../components/DisposalSuccessDialog';
import { P7_ROUTE_PATHS } from '../p7Routes';
import { evaluateDisposalCompletionEligibility } from '../services/disposalCompletionService';
import { resolveWarehouseName } from '../services/disposalEpcValidator';
import {
  getDocumentUniqueEpcCount,
  groupDisposalLinesBySku,
} from '../services/disposalSelectors';
import { useEpcDisposal } from '../state/EpcDisposalContext';

type CompletionModalPhase = 'NONE' | 'CONFIRM' | 'LOADING' | 'SUCCESS' | 'ERROR';

/**
 * P7 Disposal Document Detail Screen — DRAFT & COMPLETED Modes
 * (Sources 2885:478, 2885:574, 2892:15, 2885:670, 2885:850, 2885:832, 2885:838).
 *
 * - DRAFT: editable reason selector, live revalidation warnings, removable SKU drill-down,
 *   guarded "Hoàn thành" sticky CTA.
 * - COMPLETED: strictly read-only, no reason selector, no "Hoàn thành" footer,
 *   frozen historical evidence drill-down.
 */
export const DisposalDocumentDetailScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate }) => {
  const {
    dataset,
    activeDocument,
    setSelectedSkuId,
    updateActiveDraftReason,
    completeActiveDisposal,
    simulateNextCompletionFailure,
    setSimulateNextCompletionFailure,
    hasUnsavedCustomReason,
    setHasUnsavedCustomReason,
  } = useEpcDisposal();

  const [modalPhase, setModalPhase] = useState<CompletionModalPhase>('NONE');
  const [completedCodeForSuccess, setCompletedCodeForSuccess] = useState('');
  const [completionErrorMessage, setCompletionErrorMessage] = useState('');
  const [draftActionError, setDraftActionError] = useState<string | null>(null);
  const [qaPanelOpen, setQaPanelOpen] = useState(false);

  const pendingStateSignatureRef = useRef<string | undefined>(undefined);
  const submitLockRef = useRef(false);
  const loadingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (loadingTimerRef.current !== null) {
        window.clearTimeout(loadingTimerRef.current);
      }
      setHasUnsavedCustomReason(false);
    };
  }, [setHasUnsavedCustomReason]);

  const isDraft = activeDocument?.status === EpcDisposalStatus.DRAFT;
  const isCompleted = activeDocument?.status === EpcDisposalStatus.COMPLETED;

  const eligibility = useMemo(
    () =>
      evaluateDisposalCompletionEligibility(
        dataset,
        activeDocument,
        activeWarehouse.id,
        {
          hasUnsavedCustomReason,
          isProcessing: modalPhase === 'LOADING',
        }
      ),
    [
      dataset,
      activeDocument,
      activeWarehouse.id,
      hasUnsavedCustomReason,
      modalPhase,
    ]
  );

  const skuGroups = useMemo(() => {
    if (!activeDocument) return [];
    return groupDisposalLinesBySku(activeDocument, eligibility.revalidation);
  }, [activeDocument, eligibility.revalidation]);

  const creatingWarehouseName = useMemo(() => {
    if (!activeDocument) return activeWarehouse.name;
    return (
      resolveWarehouseName(dataset, activeDocument.warehouseId) ??
      activeWarehouse.name
    );
  }, [dataset, activeDocument, activeWarehouse.name]);

  const handleBackToList = () => {
    onNavigate(P7_ROUTE_PATHS.LIST);
  };

  if (!activeDocument) {
    return (
      <MobileAppShell screenId="P7-DISPOSAL-DETAIL-EMPTY" sourceNodeId="2885:478">
        <AppHeader
          title="Chi tiết phiếu xuất hủy"
          variant="submenu"
          onBack={handleBackToList}
          backAriaLabel="Quay lại danh sách phiếu xuất hủy"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không tìm thấy phiếu xuất hủy đang chọn
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Vui lòng chọn lại từ danh sách phiếu xuất hủy của {activeWarehouse.name}.
          </p>
          <button
            type="button"
            onClick={handleBackToList}
            className="mt-[16px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại danh sách
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const handleSelectReasonCode = (code: DisposalReasonCode | null) => {
    if (!isDraft) return;
    setDraftActionError(null);
    const res =
      code === DisposalReasonCode.OTHER
        ? updateActiveDraftReason(
            DisposalReasonCode.OTHER,
            activeDocument.customReason
          )
        : updateActiveDraftReason(code, null);
    if (!res.success && res.errorMessage) {
      setDraftActionError(res.errorMessage);
    }
  };

  const handleSaveCustomReason = (text: string) => {
    if (!isDraft) {
      return { success: false, error: 'Phiếu đã hoàn thành không thể chỉnh sửa.' };
    }
    setDraftActionError(null);
    const res = updateActiveDraftReason(DisposalReasonCode.OTHER, text);
    return {
      success: res.success,
      error: res.errorMessage,
    };
  };

  const handleOpenSkuDetail = (skuId: string) => {
    setSelectedSkuId(skuId);
    onNavigate(P7_ROUTE_PATHS.EPC_DETAIL);
  };

  const handleOpenConfirm = () => {
    if (!isDraft || !eligibility.allowed || submitLockRef.current) return;
    pendingStateSignatureRef.current = eligibility.revalidation?.stateSignature;
    setModalPhase('CONFIRM');
  };

  const handleConfirmComplete = () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setModalPhase('LOADING');

    loadingTimerRef.current = window.setTimeout(() => {
      loadingTimerRef.current = null;
      const result = completeActiveDisposal({
        reviewedStateSignature: pendingStateSignatureRef.current,
      });
      submitLockRef.current = false;

      if (result.success && result.document) {
        setCompletedCodeForSuccess(result.document.documentCode);
        setModalPhase('SUCCESS');
        return;
      }

      setCompletionErrorMessage(
        result.errorMessage ??
          'Không thể hoàn thành phiếu xuất hủy. Dữ liệu đã được giữ nguyên.'
      );
      setModalPhase('ERROR');
    }, 320);
  };

  // P7-F03 (2885:838 -> 2885:670): Đồng ý dismisses the success dialog and keeps
  // the user on the SAME completed read-only document detail (Chi tiết PXH-xxx).
  // Header Back navigates back to the disposal list (/epc-disposals).
  const handleSuccessAcknowledge = () => {
    setModalPhase('NONE');
  };

  const sourceNodeId = isCompleted
    ? '2885:670'
    : activeDocument.reasonCode === DisposalReasonCode.OTHER
      ? '2892:15'
      : eligibility.allowed
        ? '2885:574'
        : '2885:478';

  const totalEpcCount = getDocumentUniqueEpcCount(activeDocument);

  return (
    <MobileAppShell
      screenId={isCompleted ? 'P7-DISPOSAL-COMPLETED' : 'P7-DISPOSAL-DRAFT'}
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={`Chi tiết ${activeDocument.documentCode}`}
        variant="submenu"
        onBack={handleBackToList}
        backAriaLabel="Quay lại danh sách phiếu xuất hủy"
        sourceReference={sourceNodeId}
      />

      <main
        className={`flex-1 bg-[#F9FAFB] px-[16px] pt-[14px] space-y-[14px] ${
          isDraft ? 'pb-[112px]' : 'pb-[32px]'
        }`}
      >
        {/* Reason Selection Card — DRAFT ONLY */}
        {isDraft && (
          <DisposalReasonSelector
            reasonCode={activeDocument.reasonCode}
            savedCustomReason={activeDocument.customReason}
            onSelectReasonCode={handleSelectReasonCode}
            onSaveCustomReason={handleSaveCustomReason}
            onUnsavedCustomReasonChange={setHasUnsavedCustomReason}
            asCard
            sourceNodeId={sourceNodeId}
          />
        )}

        {/* Inline persistence error feedback for draft reason update (P7-F01) */}
        {isDraft && draftActionError && (
          <div
            role="alert"
            className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[10px] text-[12px] text-[#C10007] flex items-start gap-[8px]"
          >
            <AlertTriangle size={15} className="shrink-0 mt-[1px]" aria-hidden="true" />
            <span>{draftActionError}</span>
          </div>
        )}

        {/* Document Metadata Card */}
        <DisposalMetadataCard
          document={activeDocument}
          warehouseName={creatingWarehouseName}
          sourceNodeId={sourceNodeId}
        />

        {/* DRAFT Revalidation Blocking Warnings */}
        {isDraft &&
          eligibility.revalidation?.hasBlockingInvalidLines && (
            <div
              role="alert"
              className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] p-[14px] space-y-[6px]"
            >
              <div className="flex items-center gap-[8px] text-[13px] font-semibold text-[#C10007]">
                <AlertTriangle size={16} className="shrink-0" aria-hidden="true" />
                <span>Không thể hoàn thành do có EPC không còn hợp lệ</span>
              </div>
              <ul className="list-disc pl-[18px] space-y-[4px] text-[12px] text-[#991B1B]">
                {eligibility.revalidation.blockingReasons.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

        {/* DRAFT Inventory Integrity Blocking Warning */}
        {isDraft &&
          eligibility.inventoryPlan &&
          !eligibility.inventoryPlan.valid && (
            <div
              role="alert"
              className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] p-[14px] space-y-[6px]"
            >
              <div className="flex items-center gap-[8px] text-[13px] font-semibold text-[#C10007]">
                <AlertTriangle size={16} className="shrink-0" aria-hidden="true" />
                <span>Không thể hoàn thành do lệch tồn kho hệ thống</span>
              </div>
              <ul className="list-disc pl-[18px] space-y-[4px] text-[12px] text-[#991B1B]">
                {eligibility.inventoryPlan.errors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          )}

        {/* DRAFT Material State Change Advisory */}
        {isDraft &&
          !eligibility.revalidation?.hasBlockingInvalidLines &&
          eligibility.revalidation?.hasMaterialStateChanges && (
            <div className="rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] p-[14px] space-y-[6px]">
              <div className="flex items-center gap-[8px] text-[13px] font-semibold text-[#A65F00]">
                <Info size={16} className="shrink-0" aria-hidden="true" />
                <span>Trạng thái/vị trí EPC đã cập nhật sau lúc ghi nhận</span>
              </div>
              <ul className="list-disc pl-[18px] space-y-[3px] text-[12px] text-[#92400E]">
                {eligibility.revalidation.materialChangeWarnings.map(
                  (warn, idx) => (
                    <li key={idx}>{warn}</li>
                  )
                )}
              </ul>
            </div>
          )}

        {/* Grouped SKU List */}
        <section>
          <h2 className="text-[16px] font-semibold text-[#101828] mb-[10px] tabular-nums">
            Danh sách SKU ({skuGroups.length})
          </h2>

          {skuGroups.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[12px] px-[16px] py-[28px] text-center">
              <p className="text-[14px] font-semibold text-[#101828]">
                Phiếu tạm hiện không còn EPC nào
              </p>
              <p className="mt-[4px] text-[13px] text-[#6A7282]">
                Không thể hoàn thành phiếu xuất hủy khi danh sách EPC trống.
              </p>
            </div>
          ) : (
            <div className="space-y-[10px]">
              {skuGroups.map((group) => (
                <DisposalGroupedSkuCard
                  key={group.skuId}
                  group={group}
                  isDraft={isDraft}
                  onSelect={() => handleOpenSkuDetail(group.skuId)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Subtle collapsible Prototype Failure-Simulation Toggle (Demo 21) — DRAFT ONLY */}
        {isDraft && (
          <section className="bg-white border border-[#E5E7EB] rounded-[10px] overflow-hidden">
            <button
              type="button"
              onClick={() => setQaPanelOpen((prev) => !prev)}
              className="w-full px-[14px] py-[10px] flex items-center justify-between text-[12px] font-medium text-[#6A7282] hover:bg-[#F9FAFB] cursor-pointer"
            >
              <span>Tùy chọn kiểm thử giao dịch (Prototype)</span>
              {qaPanelOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
            {qaPanelOpen && (
              <div className="px-[14px] pb-[12px] pt-[6px] border-t border-[#F3F4F6]">
                <label className="flex items-start gap-[8px] text-[12px] text-[#364153] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simulateNextCompletionFailure}
                    onChange={(e) =>
                      setSimulateNextCompletionFailure(e.target.checked)
                    }
                    className="mt-[2px]"
                  />
                  <span>
                    Mô phỏng lỗi hoàn thành giao dịch ở lần xác nhận tiếp theo
                    (kiểm chứng rollback nguyên vẹn, không trừ tồn kho và không
                    chuyển EPC sang Đã xuất hủy).
                  </span>
                </label>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Sticky Footer — DRAFT ONLY */}
      {isDraft && (
        <footer className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] py-[12px]">
          {!eligibility.allowed && eligibility.reason && (
            <p className="mb-[8px] text-[12px] text-[#6A7282] text-center">
              {eligibility.reason}
            </p>
          )}
          <button
            type="button"
            onClick={handleOpenConfirm}
            disabled={!eligibility.allowed}
            className={`w-full h-[48px] rounded-[10px] text-[15px] font-semibold transition-colors ${
              eligibility.allowed
                ? 'bg-[#00A63E] hover:bg-[#008236] text-white cursor-pointer'
                : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
            }`}
          >
            Hoàn thành
          </button>
        </footer>
      )}

      {/* Confirmation Dialog (Source 2885:850) */}
      <DisposalConfirmationDialog
        open={modalPhase === 'CONFIRM'}
        epcCount={totalEpcCount}
        reasonDisplay={activeDocument.reasonDisplay ?? ''}
        revalidation={eligibility.revalidation}
        onCancel={() => setModalPhase('NONE')}
        onConfirm={handleConfirmComplete}
      />

      {/* Loading Dialog (Source 2885:832) */}
      <DisposalLoadingDialog open={modalPhase === 'LOADING'} />

      {/* Success Dialog (Source 2885:838) — stays mounted across DRAFT -> COMPLETED transition */}
      <DisposalSuccessDialog
        open={modalPhase === 'SUCCESS'}
        documentCode={completedCodeForSuccess || activeDocument.documentCode}
        onAcknowledge={handleSuccessAcknowledge}
      />

      {/* Controlled Atomic Rollback Failure Dialog (Demo 21) */}
      {modalPhase === 'ERROR' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="p7-error-disposal-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
        >
          <div className="w-full max-w-[361px] bg-white rounded-[16px] shadow-xl p-[22px] text-center">
            <div className="mx-auto w-[52px] h-[52px] rounded-full bg-[#FFE2E2] text-[#E7000B] flex items-center justify-center">
              <XCircle size={28} aria-hidden="true" />
            </div>
            <h2
              id="p7-error-disposal-title"
              className="mt-[14px] text-[17px] font-bold text-[#101828]"
            >
              Hoàn thành không thành công
            </h2>
            <p className="mt-[8px] text-[13px] leading-[19px] text-[#4A5565]">
              {completionErrorMessage}
            </p>
            <button
              type="button"
              onClick={() => setModalPhase('NONE')}
              className="mt-[18px] w-full h-[44px] rounded-[10px] bg-[#030213] hover:bg-[#1E2939] text-white text-[14px] font-semibold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </MobileAppShell>
  );
};
