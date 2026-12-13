import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  CompactSaveIndicator,
  DraftRecoveryDialog,
} from '../../../components/shared/DraftRecoveryControls';
import { DraftCancellationConfirmationDialog } from '../../../components/shared/EpcListStandardControls';
import {
  SkuListSearchFilterBar,
  SkuSortFilterSheet,
  useScopedSkuPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { CANCELLATION_NON_COMPLETION_DISCLAIMER } from '../../../domain/models/documentCancellation';
import {
  DisposalReasonCode,
  EpcDisposalStatus,
} from '../../../domain/models/epcDisposal';
import {
  buildPresentationScopeKey,
  processSkuListPresentation,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
} from '../../../services/utils/epcSortFilterUtils';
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
    cancelActiveDisposalDraft,
    simulateNextCompletionFailure,
    setSimulateNextCompletionFailure,
    hasUnsavedCustomReason,
    setHasUnsavedCustomReason,
    showToast,
    saveIndicatorState,
    pendingRecovery,
    clearActiveDraftReasonRecovery,
    discardPendingRecovery,
    dismissRecoveryDialog,
  } = useEpcDisposal();

  const [modalPhase, setModalPhase] = useState<CompletionModalPhase>('NONE');
  const [cancelDraftDialogOpen, setCancelDraftDialogOpen] = useState(false);
  const [completedCodeForSuccess, setCompletedCodeForSuccess] = useState('');
  const [completionErrorMessage, setCompletionErrorMessage] = useState('');
  const [draftActionError, setDraftActionError] = useState<string | null>(null);
  const [qaPanelOpen, setQaPanelOpen] = useState(false);
  const [skuFilterSheetOpen, setSkuFilterSheetOpen] = useState(false);

  const skuScopeKey = buildPresentationScopeKey({
    moduleId: 'P7_DETAIL_SKU',
    warehouseId: activeWarehouse.id,
    documentId: activeDocument?.id ?? null,
  });
  const {
    searchQuery: skuSearchQuery,
    sortKey: skuSortKey,
    filters: skuFilters,
    activeSortFilterCount: skuActiveFilterCount,
    setSearchQuery: setSkuSearchQuery,
    clearSearch: clearSkuSearch,
    applySortAndFilters: applySkuSortAndFilters,
    resetSortAndFilters: resetSkuSortAndFilters,
  } = useScopedSkuPresentation(skuScopeKey);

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
  const isCancelled = activeDocument?.status === EpcDisposalStatus.CANCELLED;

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

  const skuPresentation = useMemo(
    () =>
      processSkuListPresentation({
        items: skuGroups,
        descriptor: {
          getId: (g) => g.skuId,
          getSkuCode: (g) => g.skuCode,
          getProductName: (g) => g.productName,
          getValidCount: (g) => g.epcCount,
          getInvalidCount: (g) => (g.hasBlockingInvalid ? 1 : 0),
          getActualCount: (g) => g.epcCount,
        },
        searchQuery: skuSearchQuery,
        sortKey: skuSortKey,
        filters: skuFilters,
      }),
    [skuGroups, skuSearchQuery, skuSortKey, skuFilters]
  );

  const visibleSkuGroups = skuPresentation.visibleItems;
  const skuSortOptions: Array<{ key: SkuSortKey; label: string }> = [
    { key: 'DEFAULT', label: SKU_SORT_LABELS.DEFAULT },
    { key: 'SKU_ASC', label: SKU_SORT_LABELS.SKU_ASC },
    { key: 'SKU_DESC', label: SKU_SORT_LABELS.SKU_DESC },
    { key: 'NAME_ASC', label: SKU_SORT_LABELS.NAME_ASC },
    { key: 'ACTUAL_DESC', label: SKU_SORT_LABELS.ACTUAL_DESC },
    { key: 'INVALID_DESC', label: SKU_SORT_LABELS.INVALID_DESC },
  ];
  const skuFilterTags: SkuFilterTag[] = isDraft ? ['HAS_INVALID'] : [];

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
      screenId={
        isCancelled
          ? 'P7-DISPOSAL-CANCELLED'
          : isCompleted
            ? 'P7-DISPOSAL-COMPLETED'
            : 'P7-DISPOSAL-DRAFT'
      }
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
        {/* Phase 07 R2.6 (Góp ý #8): Compact inline Save Indicator for DRAFT */}
        {isDraft && (
          <CompactSaveIndicator
            status={saveIndicatorState.status}
            lastBusinessSavedAt={saveIndicatorState.lastBusinessSavedAt}
            recoverySavedAt={saveIndicatorState.recoverySavedAt}
            errorMessage={saveIndicatorState.errorMessage}
          />
        )}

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

        {/* CANCELLED Frozen Non-Completion Disclaimer (R2.5) */}
        {isCancelled && (
          <div
            role="note"
            className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[12px] text-[12px] leading-[18px] text-[#9F0712] flex items-start gap-[8px]"
          >
            <Info size={16} className="shrink-0 mt-[1px] text-[#C10007]" aria-hidden="true" />
            <span>
              {activeDocument.cancellationSnapshot?.nonCompletionDisclaimer ??
                CANCELLATION_NON_COMPLETION_DISCLAIMER}{' '}
              Các EPC trong phiếu không bị xuất hủy và tồn kho không thay đổi.
            </span>
          </div>
        )}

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
        <section className="space-y-[10px]">
          <h2 className="text-[16px] font-semibold text-[#101828] tabular-nums">
            Danh sách SKU ({skuGroups.length})
          </h2>

          {skuGroups.length > 0 && (
            <SkuListSearchFilterBar
              value={skuSearchQuery}
              onChange={setSkuSearchQuery}
              totalCount={skuGroups.length}
              visibleCount={visibleSkuGroups.length}
              activeSortFilterCount={skuActiveFilterCount}
              activeSortKey={skuSortKey}
              onOpenSortFilter={() => setSkuFilterSheetOpen(true)}
              onResetSortFilter={resetSkuSortAndFilters}
            />
          )}

          {skuGroups.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[12px] px-[16px] py-[28px] text-center">
              <p className="text-[14px] font-semibold text-[#101828]">
                Phiếu tạm hiện không còn EPC nào
              </p>
              <p className="mt-[4px] text-[13px] text-[#6A7282]">
                Không thể hoàn thành phiếu xuất hủy khi danh sách EPC trống.
              </p>
            </div>
          ) : visibleSkuGroups.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[12px] px-[16px] py-[24px] text-center space-y-[10px]">
              <p className="text-[13px] text-[#6A7282]">
                Không tìm thấy SKU phù hợp với từ khóa hoặc bộ lọc hiện tại.
              </p>
              <button
                type="button"
                onClick={() => {
                  clearSkuSearch();
                  resetSkuSortAndFilters();
                }}
                className="h-[36px] px-[14px] rounded-[8px] border border-[#155DFC] text-[#155DFC] text-[12px] font-semibold cursor-pointer"
              >
                Xóa tìm kiếm &amp; bộ lọc
              </button>
            </div>
          ) : (
            <div className="space-y-[10px]">
              {visibleSkuGroups.map((group) => (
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
        {/* Inline completion readiness hint when disabled (stays visible outside collapsed FAB) */}
        {isDraft &&
          !eligibility.allowed &&
          eligibility.reason &&
          !eligibility.revalidation?.hasBlockingInvalidLines &&
          !(eligibility.inventoryPlan && !eligibility.inventoryPlan.valid) && (
            <div
              role="note"
              className="rounded-[10px] bg-[#FFFBEB] border border-[#FDE68A] px-[14px] py-[10px] text-[12px] text-[#92400E] flex items-start gap-[8px]"
            >
              <Info size={15} className="shrink-0 mt-[1px]" aria-hidden="true" />
              <span>{eligibility.reason}</span>
            </div>
          )}
      </main>

      {/* Global Floating Action Menu — DRAFT: Hoàn thành + Hủy phiếu; CANCELLED: Quay lại ONLY */}
      {isDraft && (
        <GlobalFloatingActionMenu
          actions={[
            {
              id: 'complete-disposal',
              label: 'Hoàn thành',
              tone: 'success',
              icon: <CheckCircle2 size={17} aria-hidden="true" />,
              disabled: !eligibility.allowed,
              disabledReason: !eligibility.allowed
                ? eligibility.reason
                : undefined,
              onClick: handleOpenConfirm,
            },
            {
              id: 'cancel-disposal-draft',
              label: 'Hủy phiếu',
              tone: 'danger',
              icon: <XCircle size={17} aria-hidden="true" />,
              onClick: () => setCancelDraftDialogOpen(true),
            },
          ]}
          hidden={
            modalPhase !== 'NONE' ||
            cancelDraftDialogOpen ||
            skuFilterSheetOpen ||
            Boolean(pendingRecovery)
          }
        />
      )}

      {isCancelled && (
        <GlobalFloatingActionMenu
          actions={[
            {
              id: 'cancelled-disposal-back',
              label: 'Quay lại',
              tone: 'dark',
              icon: <ArrowLeft size={17} aria-hidden="true" />,
              onClick: handleBackToList,
            },
          ]}
          hidden={skuFilterSheetOpen}
          ariaLabel="Thao tác phiếu xuất hủy đã hủy"
        />
      )}

      <SkuSortFilterSheet
        open={skuFilterSheetOpen}
        onClose={() => setSkuFilterSheetOpen(false)}
        sortOptions={skuSortOptions}
        availableFilterTags={skuFilterTags}
        appliedSortKey={skuSortKey}
        appliedFilters={skuFilters}
        onApply={applySkuSortAndFilters}
      />

      {/* R2.5 Draft Disposal Cancellation Confirmation Dialog */}
      {isDraft && (
        <DraftCancellationConfirmationDialog
          open={cancelDraftDialogOpen}
          documentCode={activeDocument.documentCode}
          documentLabel="phiếu xuất hủy tạm"
          impactDescription="Phiếu xuất hủy sẽ chuyển sang trạng thái Đã hủy (chỉ đọc vĩnh viễn) và đóng băng dữ liệu hiện có. Không xuất hủy EPC và không làm thay đổi tồn kho."
          onCancel={() => setCancelDraftDialogOpen(false)}
          onConfirm={() => {
            const res = cancelActiveDisposalDraft();
            setCancelDraftDialogOpen(false);
            if (res.success) {
              showToast(res.message);
            } else {
              setDraftActionError(res.message);
            }
          }}
        />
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
      {/* Phase 07 R2.6 (Góp ý #8): Explicit Draft Recovery Dialog */}
      {isDraft && (
        <DraftRecoveryDialog
          open={Boolean(pendingRecovery)}
          checkpoint={pendingRecovery?.checkpoint ?? null}
          compatibility={pendingRecovery?.compatibility ?? null}
          summaryText={
            pendingRecovery?.checkpoint.recordedWorkingPayload.customReasonText
              ? `Lý do xuất hủy chưa lưu: ${pendingRecovery.checkpoint.recordedWorkingPayload.customReasonText}`
              : 'Có thay đổi lý do xuất hủy chưa lưu.'
          }
          onRestore={() => {
            if (!pendingRecovery) return;
            const { reasonCode, customReasonText } =
              pendingRecovery.checkpoint.recordedWorkingPayload;
            updateActiveDraftReason(
              reasonCode,
              customReasonText.trim().length > 0 ? customReasonText : null
            );
            clearActiveDraftReasonRecovery();
            dismissRecoveryDialog();
            showToast('Đã khôi phục lý do xuất hủy chưa lưu.');
          }}
          onConfirmDiscard={discardPendingRecovery}
          onCloseKeepRecovery={dismissRecoveryDialog}
        />
      )}
    </MobileAppShell>
  );
};
