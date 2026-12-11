import { AlertCircle, CheckCircle2, Radio, SlidersHorizontal, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  EpcBatchStatus,
  RecordedBatchValidResult,
} from '../../../domain/models/epcBatch';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import {
  EpcBatchCompletionDialog,
  EpcBatchFailureDialog,
  EpcBatchLoadingDialog,
  EpcBatchReopenSuccessToast,
  EpcBatchScanMethodDialog,
} from '../components/EpcBatchDialogs';
import { EpcBatchMetadataCard } from '../components/EpcBatchMetadataCard';
import { EpcBatchProgressPanel } from '../components/EpcBatchProgressPanel';
import {
  EpcBatchResultTabs,
  EpcBatchTabKey,
} from '../components/EpcBatchResultTabs';
import { EpcBatchTagCard } from '../components/EpcBatchTagCard';
import { P8_ROUTE_PATHS } from '../p8Routes';
import { evaluateBatchCompletionEligibility } from '../services/batchCompletionService';
import { calculateBatchPersistedCounters } from '../services/batchCounterCalculator';
import { evaluateBatchMembershipIntegrity } from '../services/batchTagEligibilityPolicy';
import { useEpcBatch } from '../state/EpcBatchContext';
import { EpcBatchCompletedScreen } from './EpcBatchCompletedScreen';

/**
 * P8 Batch Detail Screen — Routes cleanly between:
 * - RECONCILING Detail (Sources 1251:120, 1251:220, 1251:251, 1251:900, 1251:1016,
 *   1251:1147, 1251:1219, 1251:1395, 1251:1530, 1251:1557)
 * - COMPLETED Read-Only Detail (Source 1251:1411 via EpcBatchCompletedScreen)
 */
export const EpcBatchDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const {
    dataset,
    activeBatch,
    detailInitialTab,
    setDetailInitialTab,
    resolveActiveBatchInvalidObservation,
    completeActiveBatch,
    simulateNextCompletionFailure,
    setSimulateNextCompletionFailure,
    successToast,
    showCompletionToast,
    dismissSuccessToast,
  } = useEpcBatch();
  const { activeActor } = useActorPermission();

  const [activeTab, setActiveTab] = useState<EpcBatchTabKey>(detailInitialTab);
  const [scanMethodOpen, setScanMethodOpen] = useState(false);
  const [partialDialogOpen, setPartialDialogOpen] = useState(false);
  const [completingLoading, setCompletingLoading] = useState(false);
  const [failureError, setFailureError] = useState<string | null>(null);
  const [inlineActionError, setInlineActionError] = useState<string | null>(
    null
  );
  const [showPrototypeTools, setShowPrototypeTools] = useState(false);

  const pendingCompletionSignatureRef = useRef<string | undefined>(undefined);
  const pendingCompletionRequestIdRef = useRef<string>('');
  const completionSeqRef = useRef(0);
  const isSubmittingCompletionRef = useRef(false);

  useEffect(() => {
    setActiveTab(detailInitialTab);
  }, [detailInitialTab, activeBatch?.id]);

  const handleBackToList = () => {
    setDetailInitialTab('UNSCANNED');
    onNavigate(P8_ROUTE_PATHS.LIST);
  };

  // Compute counters, membership integrity, eligibility, and memoized valid list BEFORE early returns
  // so React hook order never varies when activeBatch transitions from RECONCILING -> COMPLETED (P8-F01/P8-F02 safeguard).
  const counters = useMemo(
    () => (activeBatch ? calculateBatchPersistedCounters(activeBatch) : null),
    [activeBatch]
  );

  const integrityReport = useMemo(
    () =>
      activeBatch
        ? evaluateBatchMembershipIntegrity(dataset, activeBatch)
        : null,
    [dataset, activeBatch]
  );

  const eligibility = useMemo(
    () =>
      evaluateBatchCompletionEligibility(
        dataset,
        activeBatch,
        activeWarehouse.id,
        { isCompleting: completingLoading, actor: activeActor }
      ),
    [dataset, activeBatch, activeWarehouse.id, completingLoading, activeActor]
  );

  // Valid EPC list synchronized strictly with persisted confirmed memberships
  const validDisplayList = useMemo<RecordedBatchValidResult[]>(() => {
    if (!activeBatch || !counters) return [];
    const byTagId = new Map(
      activeBatch.recordedValidResults.map((r) => [r.tagId, r])
    );
    return counters.confirmedMemberships.map((m) => {
      const rec = byTagId.get(m.tagId);
      if (rec) return rec;
      return {
        recordId: `REC-${m.tagId}`,
        tagId: m.tagId,
        canonicalEpcCode: m.canonicalEpcCode,
        sessionId: m.confirmedSessionId ?? 'UNKNOWN',
        scanMethod: 'RFID' as any,
        previousReceiptState:
          m.previousStateBeforeConfirmation ?? m.originalReceiptState,
        resultingReceiptState: m.receiptState as any,
        recordedAt: m.confirmedAt ?? activeBatch.updatedAt,
      };
    });
  }, [activeBatch, counters]);

  if (!activeBatch || !counters) {
    return (
      <MobileAppShell screenId="P8-EPC-BATCH-DETAIL-MISSING">
        <AppHeader
          title="Chi tiết Lô EPC"
          variant="submenu"
          onBack={handleBackToList}
          backAriaLabel="Quay lại Danh sách Lô EPC"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center space-y-[14px]">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không tìm thấy lô EPC đang chọn
          </p>
          <p className="text-[13px] text-[#6A7282]">
            Vui lòng chọn một lô EPC từ danh sách của kho hiện tại.
          </p>
          <button
            type="button"
            onClick={handleBackToList}
            className="h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại Danh sách Lô EPC
          </button>
        </main>
      </MobileAppShell>
    );
  }

  // Strictly read-only presentation for COMPLETED batches (P9 Source 452:1625 superseding 1251:1411)
  if (activeBatch.status === EpcBatchStatus.COMPLETED) {
    return (
      <EpcBatchCompletedScreen
        batch={activeBatch}
        activeWarehouseId={activeWarehouse.id}
        onBackToList={handleBackToList}
      />
    );
  }

  const hasResolvedAnyInvalid = activeBatch.recordedInvalidResults.some(
    (obs) => obs.resolved
  );

  const handleDeleteInvalidObservation = (observationId: string) => {
    setInlineActionError(null);
    const res = resolveActiveBatchInvalidObservation(observationId);
    if (!res.success) {
      setInlineActionError(
        res.errorMessage ?? 'Không thể xóa kết quả EPC không hợp lệ.'
      );
    }
  };

  const executeCompletionCommit = (partialConfirmed: boolean) => {
    if (isSubmittingCompletionRef.current) return;
    isSubmittingCompletionRef.current = true;
    setPartialDialogOpen(false);
    setCompletingLoading(true);
    setFailureError(null);
    setInlineActionError(null);

    const reviewedSig = pendingCompletionSignatureRef.current;
    const reqId = pendingCompletionRequestIdRef.current;

    window.setTimeout(() => {
      const res = completeActiveBatch({
        reviewedCompletionSignature: reviewedSig,
        partialCompletionConfirmed: partialConfirmed,
        completionRequestId: reqId,
      });
      setCompletingLoading(false);
      isSubmittingCompletionRef.current = false;

      if (!res.success || !res.batch) {
        setFailureError(res.errorMessage ?? 'Lỗi mất kết nối dữ liệu');
        return;
      }

      showCompletionToast(
        res.batch.documentCode,
        res.completionRecord?.finalNewlyCancelledCount ?? 0
      );
      setDetailInitialTab('UNSCANNED');
      onNavigate(P8_ROUTE_PATHS.LIST);
    }, 260);
  };

  const handleTapCompleteBatch = () => {
    if (!eligibility.allowed || !eligibility.cancellationPlan) {
      return;
    }
    completionSeqRef.current += 1;
    pendingCompletionSignatureRef.current = eligibility.completionPlanSignature;
    pendingCompletionRequestIdRef.current = `CMP-REQ-${activeBatch.id}-${Date.now()}-${completionSeqRef.current}`;

    // Mandatory confirmation dialog for BOTH partial and full completion (APP-M4-F6 / CONFLICT-08)
    setPartialDialogOpen(true);
  };

  const handleDismissFailureAndReturn = () => {
    // Source 1251:1557 -> 1251:1219: "Thử lại" returns user to preserved detail without auto-retrying
    setFailureError(null);
  };

  const sourceNodeId =
    counters.confirmedCount === 0 && counters.unresolvedInvalidCount === 0
      ? '1251:120'
      : counters.unresolvedInvalidCount > 0
        ? activeTab === 'INVALID'
          ? '1251:1016'
          : '1251:900'
        : activeTab === 'INVALID'
          ? '1251:1147'
          : '1251:1219';

  return (
    <MobileAppShell
      screenId="P8-EPC-BATCH-DETAIL"
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={`Chi tiết ${activeBatch.documentCode}`}
        variant="submenu"
        onBack={handleBackToList}
        backAriaLabel="Quay lại Danh sách Lô EPC"
        sourceReference={sourceNodeId}
      />

      {/* Scrollable Body */}
      <div className="flex-1 bg-[#F9FAFB] pb-[136px]">
        {successToast?.kind === 'REOPEN' && (
          <div className="px-[16px] pt-[12px]">
            <EpcBatchReopenSuccessToast
              batchCode={successToast.batchCode}
              onDismiss={dismissSuccessToast}
            />
          </div>
        )}

        {/* Section 01 — Progress Panel */}
        <EpcBatchProgressPanel
          confirmedCount={counters.confirmedCount}
          expectedCount={counters.expectedCount}
        />

        {/* Section 02 — Batch Metadata */}
        <EpcBatchMetadataCard
          batch={activeBatch}
          expectedCount={counters.expectedCount}
        />

        {/* Section 03 — Bulk Scan Action */}
        <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[14px] space-y-[10px]">
          <p className="text-[13px] font-semibold text-[#364153]">
            Quét hàng loạt
          </p>
          <button
            type="button"
            onClick={() => setScanMethodOpen(true)}
            className="w-full h-[48px] rounded-[10px] bg-[#00BA98] hover:bg-[#009E81] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <Radio size={18} aria-hidden="true" />
            <span>Quét chung (Bulk Scan)</span>
          </button>
        </section>

        {/* Membership Integrity Conflict Banner (P8-F02) */}
        {integrityReport?.hasConflicts && integrityReport.summaryMessage && (
          <div className="px-[16px] pt-[12px]">
            <div
              role="alert"
              className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] text-[#C10007]"
            >
              <AlertCircle size={16} className="shrink-0 mt-[2px]" aria-hidden="true" />
              <div className="flex-1 space-y-[2px]">
                <p className="font-semibold">{integrityReport.summaryMessage}</p>
                {integrityReport.detailedMessage && (
                  <p className="text-[12px] text-[#9F1239]">
                    {integrityReport.detailedMessage}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Inline action error alert (e.g. persistence failure on error delete) */}
        {inlineActionError && (
          <div className="px-[16px] pt-[12px]">
            <div
              role="alert"
              className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] text-[#C10007]"
            >
              <AlertCircle size={16} className="shrink-0 mt-[2px]" aria-hidden="true" />
              <span className="flex-1">{inlineActionError}</span>
              <button
                type="button"
                onClick={() => setInlineActionError(null)}
                aria-label="Đóng lỗi"
                className="cursor-pointer"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Section 04 — EPC List & 3-Tab Classification */}
        <section className="mt-[10px] bg-white border-t border-b border-[#E5E7EB]">
          <div className="px-[16px] pt-[14px] pb-[6px]">
            <h3 className="text-[15px] font-bold text-[#101828]">
              Danh sách EPC
            </h3>
          </div>

          <EpcBatchResultTabs
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            unscannedCount={counters.unscannedCount}
            validCount={counters.confirmedCount}
            invalidCount={counters.unresolvedInvalidCount}
          />

          <div className="bg-[#F9FAFB] px-[16px] py-[14px] space-y-[10px]">
            {activeTab === 'UNSCANNED' && (
              <>
                {counters.unscannedMemberships.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[28px] px-[16px] text-center">
                    <CheckCircle2
                      size={26}
                      className="mx-auto text-[#00A63E]"
                      aria-hidden="true"
                    />
                    <p className="mt-[8px] text-[14px] font-semibold text-[#008236]">
                      Tất cả EPC trong lô đã được xác nhận nhận
                    </p>
                  </div>
                ) : (
                  counters.unscannedMemberships.map((member) => (
                    <EpcBatchTagCard
                      key={member.tagId}
                      variant="UNSCANNED"
                      epcCode={member.canonicalEpcCode}
                      receiptState={member.receiptState}
                    />
                  ))
                )}
              </>
            )}

            {activeTab === 'VALID' && (
              <>
                {validDisplayList.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[28px] px-[16px] text-center text-[13px] text-[#6A7282]">
                    Chưa có EPC hợp lệ được ghi nhận trong lô này.
                  </div>
                ) : (
                  validDisplayList.map((rec) => (
                    <EpcBatchTagCard
                      key={rec.recordId}
                      variant="VALID_RECORDED"
                      epcCode={rec.canonicalEpcCode}
                      previousReceiptState={rec.previousReceiptState}
                    />
                  ))
                )}
              </>
            )}

            {activeTab === 'INVALID' && (
              <>
                {counters.unresolvedInvalidObservations.length === 0 ? (
                  <div
                    data-source-node="1251:1147"
                    className="bg-white border border-[#E5E7EB] rounded-[12px] py-[32px] px-[16px] text-center"
                  >
                    {hasResolvedAnyInvalid || counters.confirmedCount > 0 ? (
                      <p className="text-[14px] font-semibold text-[#008236]">
                        ✓ Đã xử lý hết EPC không hợp lệ
                      </p>
                    ) : (
                      <p className="text-[13px] text-[#6A7282]">
                        Không có EPC không hợp lệ.
                      </p>
                    )}
                  </div>
                ) : (
                  counters.unresolvedInvalidObservations.map((obs) => (
                    <EpcBatchTagCard
                      key={obs.observationId}
                      variant="INVALID_RECORDED"
                      epcCode={obs.canonicalEpcCode}
                      reason={obs.reason}
                      onDelete={() =>
                        handleDeleteInvalidObservation(obs.observationId)
                      }
                    />
                  ))
                )}
              </>
            )}
          </div>
        </section>

        {/* Compact Prototype QC Option for DEMO 16 Failure Recovery */}
        <div className="px-[16px] pt-[12px]">
          <button
            type="button"
            onClick={() => setShowPrototypeTools((prev) => !prev)}
            className="text-[12px] text-[#6A7282] hover:text-[#364153] flex items-center gap-[6px] cursor-pointer"
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>
              {showPrototypeTools
                ? 'Ẩn tùy chọn mô phỏng lỗi hoàn thành'
                : 'Tùy chọn mô phỏng lỗi hoàn thành (QC)'}
            </span>
          </button>

          {showPrototypeTools && (
            <div className="mt-[8px] bg-white border border-[#E5E7EB] rounded-[10px] p-[12px]">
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
                  Giả lập lỗi mất kết nối dữ liệu ở lần bấm &quot;Hoàn thành
                  Lô&quot; kế tiếp (kiểm chứng trạng thái bảo toàn &amp; thử lại).
                </span>
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Section 05 — Sticky Action Footer */}
      <footer className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] py-[12px] space-y-[8px]">
        {!eligibility.allowed && eligibility.reason && (
          <p className="text-[12px] text-[#6A7282] text-center leading-[16px]">
            {eligibility.reason}
          </p>
        )}

        <button
          type="button"
          disabled={!eligibility.allowed}
          onClick={handleTapCompleteBatch}
          className={`w-full h-[48px] rounded-[10px] text-[15px] font-semibold transition-colors ${
            eligibility.allowed
              ? 'bg-[#00A63E] hover:bg-[#008236] text-white cursor-pointer'
              : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
          }`}
        >
          Hoàn thành Lô
        </button>

        <button
          type="button"
          onClick={handleBackToList}
          className="w-full h-[46px] rounded-[10px] bg-white border border-[#D1D5DC] hover:bg-[#F9FAFB] text-[#364153] text-[14px] font-semibold transition-colors cursor-pointer"
        >
          Quay lại
        </button>
      </footer>

      {/* Modal 1: Scan Method Selector (1251:220) */}
      <EpcBatchScanMethodDialog
        open={scanMethodOpen}
        onSelectRfid={() => {
          setScanMethodOpen(false);
          onNavigate(P8_ROUTE_PATHS.RFID_SCANNER);
        }}
        onSelectQr={() => {
          setScanMethodOpen(false);
          onNavigate(P8_ROUTE_PATHS.QR_SCANNER);
        }}
        onCancel={() => setScanMethodOpen(false)}
      />

      {/* Modal 2: Completion Confirmation (1251:1530 + full completion confirmation) */}
      <EpcBatchCompletionDialog
        open={partialDialogOpen}
        batchCode={activeBatch.documentCode}
        unscannedCount={eligibility.cancellationPlan?.unreceivedCount ?? 0}
        actualCancellationCount={
          eligibility.cancellationPlan?.newlyCancellableCount ?? 0
        }
        onCancel={() => setPartialDialogOpen(false)}
        onConfirm={() =>
          executeCompletionCommit(
            eligibility.cancellationPlan?.requiresPartialConfirmation ?? false
          )
        }
      />

      {/* Modal 3: Completing Loading Dialog (1251:1395) */}
      <EpcBatchLoadingDialog
        open={completingLoading}
        title="Đang hoàn thành lô..."
        subtitle="Đang cập nhật trạng thái lô và các EPC chưa nhận"
        sourceNodeId="1251:1395"
      />

      {/* Modal 4: Completion Failure Recovery Dialog (1251:1557) */}
      <EpcBatchFailureDialog
        open={failureError !== null}
        errorMessage={failureError ?? 'Lỗi mất kết nối dữ liệu'}
        onRetry={handleDismissFailureAndReturn}
      />
    </MobileAppShell>
  );
};
