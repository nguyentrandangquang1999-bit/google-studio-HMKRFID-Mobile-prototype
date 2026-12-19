import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Info,
  Radio,
  Trash2,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  CompactSaveIndicator,
  DraftRecoveryDialog,
} from '../../../components/shared/DraftRecoveryControls';
import {
  DraftCancellationConfirmationDialog,
  EpcInlineFeedbackToast,
  EpcListSearchBar,
  EpcSelectionCheckbox,
  EpcSequenceBadge,
  useEpcFeedbackToast,
} from '../../../components/shared/EpcListStandardControls';
import {
  SkuListSearchFilterBar,
  SkuSortFilterSheet,
  useScopedSkuPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import {
  BulkInvalidEpcRemovalDialog,
  InvalidSkuBulkSelectionBar,
} from '../../../components/shared/InvalidSkuBulkRemovalControls';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import { CANCELLATION_NON_COMPLETION_DISCLAIMER } from '../../../domain/models/documentCancellation';
import {
  DisposalReasonCode,
  EpcDisposalStatus,
} from '../../../domain/models/epcDisposal';
import {
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
import {
  buildPresentationScopeKey,
  processSkuListPresentation,
  SKU_SORT_LABELS,
  SkuFilterTag,
  SkuSortKey,
} from '../../../services/utils/epcSortFilterUtils';
import { formatEpcSequenceNumber } from '../../../services/utils/epcListUtils';
import {
  formatInvalidSkuRemovalSuccessToast,
  InvalidSkuGroupDescriptor,
  useInvalidSkuBulkSelection,
} from '../../../services/utils/invalidSkuBulkRemovalUtils';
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
  DisposalInvalidSkuGroup,
  getDocumentUniqueEpcCount,
  groupDisposalLinesBySku,
  groupRejectedDisposalEpcsBySku,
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
    setSelectedSkuMode,
    detailResultTab: draftResultTab,
    setDetailResultTab: setDraftResultTab,
    setScannerMode,
    updateActiveDraftReason,
    removeRejectedEpcsFromActiveDraft,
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
  const [rejectedSearchQuery, setRejectedSearchQuery] = useState('');
  const [cancelDraftDialogOpen, setCancelDraftDialogOpen] = useState(false);
  const [completedCodeForSuccess, setCompletedCodeForSuccess] = useState('');
  const [completionErrorMessage, setCompletionErrorMessage] = useState('');
  const [draftActionError, setDraftActionError] = useState<string | null>(null);
  const [qaPanelOpen, setQaPanelOpen] = useState(false);
  const [skuFilterSheetOpen, setSkuFilterSheetOpen] = useState(false);
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);
  const { toast: inlineToast, showFeedback: showInlineFeedback } =
    useEpcFeedbackToast();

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

  const rejectedScannedEpcs = useMemo(
    () => (isDraft ? (activeDocument?.rejectedScannedEpcs ?? []) : []),
    [isDraft, activeDocument?.rejectedScannedEpcs]
  );

  const invalidSkuGroups = useMemo(
    () => groupRejectedDisposalEpcsBySku(rejectedScannedEpcs),
    [rejectedScannedEpcs]
  );

  const filteredInvalidSkuGroups = useMemo(() => {
    const indexed = invalidSkuGroups.map((group, idx) => ({
      group,
      sequenceLabel: formatEpcSequenceNumber(idx + 1),
    }));
    const q = rejectedSearchQuery.trim().toLowerCase();
    if (!q) return indexed;
    return indexed.filter(
      ({ group }) =>
        group.skuCode.toLowerCase().includes(q) ||
        group.productName.toLowerCase().includes(q) ||
        group.primaryReasonSummary.toLowerCase().includes(q) ||
        group.items.some(
          (item) =>
            item.epcCode.toLowerCase().includes(q) ||
            (item.validationReason ?? '').toLowerCase().includes(q)
        )
    );
  }, [invalidSkuGroups, rejectedSearchQuery]);

  const acceptedValidCountBySkuId = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of activeDocument?.acceptedEpcLines ?? []) {
      map.set(line.skuId, (map.get(line.skuId) ?? 0) + 1);
    }
    return map;
  }, [activeDocument?.acceptedEpcLines]);

  const p7InvalidSkuDescriptor = useMemo<
    InvalidSkuGroupDescriptor<DisposalInvalidSkuGroup>
  >(
    () => ({
      getGroupId: (g) => g.skuKey,
      isUnknownGroup: (g) => g.isUnidentifiedSku || !g.skuId,
      getInvalidEpcCount: (g) => g.epcCount,
      getRetainedValidEpcCount: (g) =>
        g.skuId ? (acceptedValidCountBySkuId.get(g.skuId) ?? 0) : 0,
      getTargetInvalidIds: (g) => g.items.map((i) => i.epcCode),
      isPreservedExpectedGroup: () => false,
    }),
    [acceptedValidCountBySkuId]
  );

  const visibleInvalidGroupsOnly = useMemo(
    () => filteredInvalidSkuGroups.map(({ group }) => group),
    [filteredInvalidSkuGroups]
  );

  const invalidBulkSelection = useInvalidSkuBulkSelection({
    allInvalidGroups: invalidSkuGroups,
    visibleInvalidGroups:
      isDraft && draftResultTab === 'INVALID' ? visibleInvalidGroupsOnly : [],
    descriptor: p7InvalidSkuDescriptor,
    resetKey: `${activeDocument?.id ?? 'NONE'}::${draftResultTab}::${rejectedSearchQuery}`,
  });

  useEffect(() => {
    setRejectedSearchQuery('');
  }, [activeDocument?.id]);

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

  const handleRequestReturnToList = () => {
    const decision = evaluateReturnToListGuard({
      isDraft,
      isPersistedDraft: isDraft,
      isDirty: hasUnsavedCustomReason,
      isReadOnly: !isDraft,
    });
    if (decision.mode === 'DIRECT') {
      setHasUnsavedCustomReason(false);
      onNavigate(P7_ROUTE_PATHS.LIST);
      return;
    }
    setReturnGuardMode(decision.mode);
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
    setSelectedSkuMode('VALID');
    setSelectedSkuId(skuId);
    onNavigate(P7_ROUTE_PATHS.EPC_DETAIL);
  };

  const handleOpenInvalidSkuDetail = (skuKey: string) => {
    setSelectedSkuMode('INVALID');
    setSelectedSkuId(skuKey);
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
          isDraft ? 'pb-[112px]' : 'pb-[104px]'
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

        {/* DRAFT Cumulative Global Scan Action (REQ-2 & REQ-3) */}
        {isDraft && (
          <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] space-y-[8px]">
            <button
              type="button"
              onClick={() => {
                setScannerMode('APPEND_ACTIVE_DRAFT');
                onNavigate(P7_ROUTE_PATHS.SCANNER);
              }}
              className="w-full min-h-[46px] px-[16px] rounded-[10px] bg-[#00A63E] hover:bg-[#008236] text-white text-[14.5px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Radio size={18} aria-hidden="true" />
              <span>Quét chung (Global Scan)</span>
            </button>
            <p className="text-[12px] leading-[16px] text-[#6A7282] text-center">
              Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
            </p>
          </section>
        )}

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

        {/* DRAFT Rejected Invalid EPCs Blocking Warning (Req 1) */}
        {isDraft && rejectedScannedEpcs.length > 0 && (
          <div
            role="alert"
            className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] p-[12px] flex items-start gap-[8px]"
          >
            <AlertTriangle
              size={16}
              className="shrink-0 mt-[1px] text-[#C10007]"
              aria-hidden="true"
            />
            <p className="text-[12.5px] leading-[18px] font-medium text-[#9F0712]">
              Còn{' '}
              <strong className="font-bold">
                {rejectedScannedEpcs.length} EPC không hợp lệ
              </strong>{' '}
              ({invalidSkuGroups.length} SKU). Vui lòng xóa toàn bộ SKU/EPC không
              hợp lệ trước khi Hoàn thành phiếu xuất hủy.
            </p>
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

        <EpcInlineFeedbackToast toast={inlineToast} />

        {/* Post-Record Classification Tabs (DRAFT ONLY: Hợp lệ vs Không hợp lệ) */}
        {isDraft && (
          <div
            role="tablist"
            aria-label="Phân loại EPC sau ghi nhận"
            className="grid grid-cols-2 gap-[6px] p-[4px] rounded-[12px] bg-[#E5E7EB]/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={draftResultTab === 'VALID'}
              onClick={() => setDraftResultTab('VALID')}
              className={`h-[38px] rounded-[9px] text-[13px] font-semibold transition-colors cursor-pointer tabular-nums ${
                draftResultTab === 'VALID'
                  ? 'bg-white text-[#008236] shadow-xs'
                  : 'text-[#4A5565]'
              }`}
            >
              Hợp lệ ({totalEpcCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={draftResultTab === 'INVALID'}
              onClick={() => setDraftResultTab('INVALID')}
              className={`h-[38px] rounded-[9px] text-[13px] font-semibold transition-colors cursor-pointer tabular-nums ${
                draftResultTab === 'INVALID'
                  ? 'bg-white text-[#C10007] shadow-xs'
                  : 'text-[#4A5565]'
              }`}
            >
              Không hợp lệ ({rejectedScannedEpcs.length})
            </button>
          </div>
        )}

        {/* Grouped SKU List (Hợp lệ tab on DRAFT, or full list on COMPLETED / CANCELLED) */}
        {(!isDraft || draftResultTab === 'VALID') && (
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
                {visibleSkuGroups.map((group, idx) => (
                  <DisposalGroupedSkuCard
                    key={group.skuId}
                    group={group}
                    isDraft={isDraft}
                    sequenceLabel={formatEpcSequenceNumber(idx + 1)}
                    onSelect={() => handleOpenSkuDetail(group.skuId)}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* Post-Record Invalid SKU List (DRAFT ONLY -> Không hợp lệ tab: grouped by SKU with bulk SKU deletion & drill-down) */}
        {isDraft && draftResultTab === 'INVALID' && (
          <section className="space-y-[10px]">
            <div className="flex items-center justify-between gap-[8px]">
              <h2 className="text-[16px] font-semibold text-[#101828] tabular-nums">
                Danh sách SKU không hợp lệ ({invalidSkuGroups.length})
              </h2>
              {rejectedScannedEpcs.length > 0 && (
                <span className="text-[12px] font-semibold text-[#C10007] tabular-nums">
                  {rejectedScannedEpcs.length} EPC lỗi
                </span>
              )}
            </div>

            {invalidSkuGroups.length > 0 && (
              <EpcListSearchBar
                value={rejectedSearchQuery}
                onChange={setRejectedSearchQuery}
                enableQrSearch={false}
                totalCount={invalidSkuGroups.length}
                visibleCount={filteredInvalidSkuGroups.length}
                placeholder="Tìm kiếm SKU hoặc mã EPC không hợp lệ..."
                ariaLabel="Tìm kiếm SKU không hợp lệ"
              />
            )}

            {/* Refinement #16: Canonical SKU-Level Bulk Invalid EPC Selection Toolbar */}
            {filteredInvalidSkuGroups.length > 0 && (
              <InvalidSkuBulkSelectionBar
                visibleCount={filteredInvalidSkuGroups.length}
                selectAllState={invalidBulkSelection.selectAllState}
                impact={invalidBulkSelection.impact}
                onToggleSelectAll={invalidBulkSelection.toggleSelectAllVisible}
                onRequestBulkRemove={invalidBulkSelection.requestOpenDialog}
                disabled={modalPhase === 'LOADING'}
              />
            )}

            {invalidSkuGroups.length === 0 ? (
              <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[12px] px-[16px] py-[28px] text-center">
                <p className="text-[14px] font-semibold text-[#008236]">
                  Không có SKU/EPC không hợp lệ
                </p>
                <p className="mt-[4px] text-[13px] text-[#6A7282]">
                  Tất cả EPC không hợp lệ đã được xử lý sạch. Bạn có thể Hoàn thành phiếu xuất hủy.
                </p>
              </div>
            ) : filteredInvalidSkuGroups.length === 0 ? (
              <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[12px] px-[16px] py-[24px] text-center space-y-[10px]">
                <p className="text-[13px] text-[#6A7282]">
                  Không tìm thấy SKU không hợp lệ khớp với từ khóa.
                </p>
                <button
                  type="button"
                  onClick={() => setRejectedSearchQuery('')}
                  className="h-[36px] px-[14px] rounded-[8px] border border-[#155DFC] text-[#155DFC] text-[12px] font-semibold cursor-pointer"
                >
                  Xóa tìm kiếm
                </button>
              </div>
            ) : (
              <div className="space-y-[10px]">
                {filteredInvalidSkuGroups.map(({ group, sequenceLabel }) => {
                  const isSelected = invalidBulkSelection.isSelected(
                    group.skuKey
                  );
                  const retainedValidCount = group.skuId
                    ? (acceptedValidCountBySkuId.get(group.skuId) ?? 0)
                    : 0;
                  return (
                    <div
                      key={group.skuKey}
                      className={`rounded-[12px] border p-[14px] transition-colors flex items-start gap-[6px] ${
                        isSelected
                          ? 'bg-[#FFF5F5] border-[#155DFC]'
                          : 'bg-white border-[#FFC9C9]'
                      }`}
                    >
                      <div className="shrink-0 -mt-[4px]">
                        <EpcSelectionCheckbox
                          checked={isSelected}
                          onChange={() =>
                            invalidBulkSelection.toggleGroup(group.skuKey)
                          }
                          ariaLabel={`Chọn SKU ${group.skuCode}`}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => handleOpenInvalidSkuDetail(group.skuKey)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-[8px]">
                          <div className="flex items-center gap-[6px] min-w-0">
                            <EpcSequenceBadge
                              sequenceLabel={sequenceLabel}
                              tone="danger"
                            />
                            <span className="text-[15px] font-bold text-[#101828] leading-[20px] break-all min-w-0 flex-1">
                              {group.skuCode}
                            </span>
                          </div>
                          <ChevronRight
                            size={18}
                            data-sku-card-chevron="upper-right"
                            className="text-[#99A1AF] shrink-0 mt-[1px]"
                            aria-hidden="true"
                          />
                        </div>

                        <p className="mt-[4px] text-[13px] text-[#4A5565] leading-[18px] break-words">
                          {group.productName}
                        </p>

                        <div className="mt-[8px] flex flex-wrap items-center gap-x-[12px] gap-y-[4px]">
                          <span className="text-[13px] font-bold text-[#C10007] tabular-nums">
                            {group.epcCount} EPC lỗi
                          </span>
                          {retainedValidCount > 0 && (
                            <span className="text-[12.5px] font-semibold text-[#008236] tabular-nums">
                              Hợp lệ giữ nguyên: {retainedValidCount} EPC
                            </span>
                          )}
                        </div>

                        <p className="mt-[4px] text-[12px] text-[#9F0712] leading-[17px] break-words">
                          Lý do: {group.primaryReasonSummary}
                        </p>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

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
          rejectedScannedEpcs.length === 0 &&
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

      {/* Global Floating Action Menu — DRAFT: Hoàn thành + Hủy phiếu + Về danh sách */}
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
            createReturnToListFabAction(handleRequestReturnToList, {
              id: 'p7-draft-return-to-list',
            }),
          ]}
          hidden={
            modalPhase !== 'NONE' ||
            cancelDraftDialogOpen ||
            invalidBulkSelection.dialogOpen ||
            skuFilterSheetOpen ||
            Boolean(pendingRecovery) ||
            returnGuardMode !== null
          }
        />
      )}

      {isCompleted && (
        <GlobalFloatingActionMenu
          actions={[
            createReturnToListFabAction(handleBackToList, {
              id: 'p7-completed-return-to-list',
            }),
          ]}
          hidden={modalPhase !== 'NONE' || skuFilterSheetOpen}
          ariaLabel="Thao tác phiếu xuất hủy đã hoàn thành"
        />
      )}

      {isCancelled && (
        <GlobalFloatingActionMenu
          actions={[
            createReturnToListFabAction(handleBackToList, {
              id: 'p7-cancelled-return-to-list',
            }),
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

      {/* Refinement #16: Canonical SKU-Level Bulk Invalid EPC Removal Confirmation Modal */}
      {isDraft && (
        <BulkInvalidEpcRemovalDialog
          open={invalidBulkSelection.dialogOpen}
          impact={invalidBulkSelection.impact}
          isSubmitting={invalidBulkSelection.isSubmitting}
          onCancel={invalidBulkSelection.closeDialog}
          onConfirm={() => {
            void invalidBulkSelection.confirmRemoval((currentImpact) => {
              const res = removeRejectedEpcsFromActiveDraft(
                currentImpact.targetInvalidIds
              );
              if (res.success) {
                showInlineFeedback(
                  'success',
                  formatInvalidSkuRemovalSuccessToast(
                    res.removedCount,
                    currentImpact.retainedValidEpcCount
                  )
                );
              }
            });
          }}
        />
      )}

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

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        canSaveDraft={false}
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={() => {
          setReturnGuardMode(null);
          setHasUnsavedCustomReason(false);
          onNavigate(P7_ROUTE_PATHS.LIST);
        }}
      />
    </MobileAppShell>
  );
};
