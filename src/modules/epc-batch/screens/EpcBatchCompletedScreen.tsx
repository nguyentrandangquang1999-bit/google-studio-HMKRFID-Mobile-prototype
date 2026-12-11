import { AlertTriangle, Search, SlidersHorizontal, Wrench, X } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  EpcBatchDocument,
  RecordedBatchValidResult,
} from '../../../domain/models/epcBatch';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import {
  EpcBatchLoadingDialog,
  EpcBatchReopenConfirmDialog,
  EpcBatchReopenFailureDialog,
} from '../components/EpcBatchDialogs';
import { EpcBatchProgressPanel } from '../components/EpcBatchProgressPanel';
import { EpcBatchTagCard } from '../components/EpcBatchTagCard';
import { calculateBatchPersistedCounters } from '../services/batchCounterCalculator';
import { evaluateBatchReopenEligibility } from '../services/batchReopenService';
import { filterCompletedValidEvidence } from '../services/batchSelectors';
import { evaluateBatchMembershipIntegrity } from '../services/batchTagEligibilityPolicy';
import { useEpcBatch } from '../state/EpcBatchContext';

interface EpcBatchCompletedScreenProps {
  batch: EpcBatchDocument;
  activeWarehouseId: string;
  onBackToList: () => void;
}

/**
 * Phase 05C — P9 Updated Completed Batch Detail Screen
 * Master visual authority: 452:1625 (superseding P8 1251:1411 presentation).
 * Variants: 452:1725 (after confirmation cancel), 452:1825 (after failure retry).
 *
 * Exact P9 Layout Order (Section XIII):
 * 1. Header ("Chi tiết {batchCode}")
 * 2. Progress Panel (actual confirmedCount / expectedCount — never forced 100%)
 * 3. Completed Warning + Orange "Mở lại Lô (Gỡ lỗi)" action (NO standalone Metadata Card)
 * 4. Searchable Frozen Valid EPC List ("Danh sách EPC hợp lệ ({confirmedCount})")
 * 5. Sticky Footer ("Quay lại" ONLY)
 *
 * No direct scan, no Hoàn thành Lô, no Trash on accepted EPCs, no receipt-state editing while COMPLETED.
 */
export const EpcBatchCompletedScreen: React.FC<
  EpcBatchCompletedScreenProps
> = ({ batch, activeWarehouseId, onBackToList }) => {
  const {
    dataset,
    reopenActiveBatch,
    simulateNextReopenFailure,
    setSimulateNextReopenFailure,
    showReopenToast,
  } = useEpcBatch();
  const { activeActor } = useActorPermission();

  const [searchQuery, setSearchQuery] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reopeningLoading, setReopeningLoading] = useState(false);
  const [failureError, setFailureError] = useState<string | null>(null);
  const [showPrototypeTools, setShowPrototypeTools] = useState(false);

  const pendingReopenSignatureRef = useRef<string | undefined>(undefined);
  const pendingReopenRequestIdRef = useRef<string>('');
  const reopenSeqRef = useRef(0);
  const isSubmittingReopenRef = useRef(false);

  const counters = useMemo(
    () => calculateBatchPersistedCounters(batch),
    [batch]
  );

  const integrityReport = useMemo(
    () => evaluateBatchMembershipIntegrity(dataset, batch),
    [dataset, batch]
  );

  const reopenEligibility = useMemo(
    () =>
      evaluateBatchReopenEligibility(dataset, batch, activeWarehouseId, {
        isReopening: reopeningLoading,
        actor: activeActor,
      }),
    [dataset, batch, activeWarehouseId, reopeningLoading, activeActor]
  );

  const frozenValidEvidence = useMemo<RecordedBatchValidResult[]>(() => {
    if (batch.finalCompletionEvidence?.confirmedEvidence) {
      return batch.finalCompletionEvidence.confirmedEvidence;
    }
    return batch.recordedValidResults;
  }, [batch]);

  const confirmedCount =
    batch.finalCompletionEvidence?.finalConfirmedCount ?? counters.confirmedCount;
  const expectedCount =
    batch.finalCompletionEvidence?.expectedCount ?? counters.expectedCount;

  const filteredEvidence = useMemo(
    () => filterCompletedValidEvidence(frozenValidEvidence, searchQuery),
    [frozenValidEvidence, searchQuery]
  );

  const handleOpenReopenConfirm = () => {
    if (!reopenEligibility.allowed || !reopenEligibility.reopenSignature) {
      return;
    }
    setFailureError(null);
    reopenSeqRef.current += 1;
    pendingReopenSignatureRef.current = reopenEligibility.reopenSignature;
    pendingReopenRequestIdRef.current = `REOPEN-REQ-${batch.id}-${Date.now()}-${reopenSeqRef.current}`;
    setConfirmOpen(true);
  };

  const handleCancelReopen = () => {
    // Source 452:1725: Dismiss confirmation, remain in same Completed Detail, preserve search & state
    setConfirmOpen(false);
  };

  const handleConfirmReopen = () => {
    if (isSubmittingReopenRef.current) return;
    isSubmittingReopenRef.current = true;
    setConfirmOpen(false);
    setReopeningLoading(true);
    setFailureError(null);

    const reviewedSig = pendingReopenSignatureRef.current;
    const reqId = pendingReopenRequestIdRef.current;

    window.setTimeout(() => {
      const res = reopenActiveBatch({
        reopenRequestId: reqId,
        reviewedReopenSignature: reviewedSig,
      });

      setReopeningLoading(false);
      isSubmittingReopenRef.current = false;

      if (!res.success || !res.batch) {
        setFailureError(
          res.errorMessage ?? 'Không thể chuyển trạng thái mở lại lô EPC.'
        );
        return;
      }

      showReopenToast(res.batch.documentCode);
      // APP-M4-F7 / CONFLICT-14: Remain on /epc-batches/detail so EpcBatchDetailScreen
      // immediately renders this batch's RECONCILING Detail view (scanner NOT auto-started).
    }, 260);
  };

  const handleDismissFailureAndReturn = () => {
    // Source 452:1555 -> 452:1825: "Thử lại" dismisses error and returns to preserved Completed Detail
    // without auto-retrying the irreversible business transition.
    setFailureError(null);
  };

  return (
    <MobileAppShell
      screenId="P9-EPC-BATCH-COMPLETED"
      sourceNodeId="452:1625"
    >
      <AppHeader
        title={`Chi tiết ${batch.documentCode}`}
        variant="submenu"
        onBack={onBackToList}
        backAriaLabel="Quay lại Danh sách Lô EPC"
        sourceReference="452:1625"
      />

      {/* Scrollable Body */}
      <div className="flex-1 bg-[#F9FAFB] pb-[84px]">
        {/* Section 01 — Progress Panel (actual ratio, never artificially 100%) */}
        <EpcBatchProgressPanel
          confirmedCount={confirmedCount}
          expectedCount={expectedCount}
        />

        {/* Section 02 — P9 Completed Warning & Reopen Action (Source 452:1625) */}
        <section className="px-[24px] pt-[18px] pb-[6px] space-y-[12px]">
          <p className="text-[14px] leading-[20px] font-medium text-[#F54900] break-words">
            ⚠️ Lô đã hoàn thành → Để quét bổ sung cần mở lại lô
          </p>

          {integrityReport.hasConflicts && integrityReport.summaryMessage && (
            <div
              role="alert"
              className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] text-[#C10007]"
            >
              <AlertTriangle
                size={16}
                className="shrink-0 mt-[2px]"
                aria-hidden="true"
              />
              <div className="flex-1 space-y-[2px]">
                <p className="font-semibold">{integrityReport.summaryMessage}</p>
                {integrityReport.detailedMessage && (
                  <p className="text-[12px] text-[#9F1239]">
                    {integrityReport.detailedMessage}
                  </p>
                )}
              </div>
            </div>
          )}

          {!reopenEligibility.allowed &&
            !integrityReport.hasConflicts &&
            reopenEligibility.reason && (
              <div
                role="alert"
                className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[12px] py-[10px] text-[13px] text-[#C10007]"
              >
                {reopenEligibility.reason}
              </div>
            )}

          <button
            type="button"
            disabled={!reopenEligibility.allowed || reopeningLoading}
            onClick={handleOpenReopenConfirm}
            className={`w-full h-[46px] rounded-[10px] text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors ${
              reopenEligibility.allowed && !reopeningLoading
                ? 'bg-[#F54900] hover:bg-[#DC4100] text-white cursor-pointer'
                : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
            }`}
          >
            <Wrench size={18} aria-hidden="true" />
            <span>Mở lại Lô (Gỡ lỗi)</span>
          </button>

          {/* Compact Collapsible Prototype QC Option for DEMO 04 Failure Recovery */}
          <div>
            <button
              type="button"
              onClick={() => setShowPrototypeTools((prev) => !prev)}
              className="text-[12px] text-[#6A7282] hover:text-[#364153] flex items-center gap-[6px] cursor-pointer"
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              <span>
                {showPrototypeTools
                  ? 'Ẩn tùy chọn mô phỏng lỗi mở lại lô'
                  : 'Tùy chọn mô phỏng lỗi mở lại lô (QC)'}
              </span>
            </button>

            {showPrototypeTools && (
              <div className="mt-[8px] bg-white border border-[#E5E7EB] rounded-[10px] p-[12px]">
                <label className="flex items-start gap-[8px] text-[12px] text-[#364153] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simulateNextReopenFailure}
                    onChange={(e) =>
                      setSimulateNextReopenFailure(e.target.checked)
                    }
                    className="mt-[2px]"
                  />
                  <span>
                    Giả lập lỗi giao dịch ở lần bấm &quot;Xác nhận Mở lại&quot;
                    kế tiếp (kiểm chứng bảo toàn trạng thái Hoàn thành &amp; Thử
                    lại).
                  </span>
                </label>
              </div>
            )}
          </div>
        </section>

        {/* Section 03 — Searchable Frozen Valid EPC List */}
        <section className="px-[16px] pt-[16px] pb-[16px] space-y-[12px]">
          <div className="flex items-center justify-between gap-[8px]">
            <h3 className="text-[15px] font-bold text-[#101828]">
              Danh sách EPC hợp lệ ({frozenValidEvidence.length})
            </h3>
          </div>

          <div className="relative">
            <Search
              size={17}
              className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 text-[#99A1AF]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm EPC"
              aria-label="Tìm kiếm EPC hợp lệ"
              className="w-full h-[42px] pl-[40px] pr-[36px] rounded-[10px] border border-[#E5E7EB] bg-white focus:border-[#155DFC] focus:outline-none text-[14px] text-[#101828] placeholder:text-[#99A1AF]"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Xóa từ khóa tìm kiếm EPC"
                className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[28px] h-[28px] rounded-full flex items-center justify-center text-[#6A7282] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          {filteredEvidence.length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[28px] px-[16px] text-center text-[13px] text-[#6A7282]">
              {searchQuery.trim().length > 0
                ? 'Không tìm thấy mã EPC khớp với từ khóa.'
                : 'Không có dữ liệu EPC hợp lệ trong bản ghi hoàn thành.'}
            </div>
          ) : (
            <div className="space-y-[10px]">
              {filteredEvidence.map((item) => (
                <EpcBatchTagCard
                  key={item.recordId}
                  variant="COMPLETED_VALID"
                  epcCode={item.canonicalEpcCode}
                  previousReceiptState={item.previousReceiptState}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Section 04 — Read-Only Footer ("Quay lại" ONLY) */}
      <footer className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] py-[12px]">
        <button
          type="button"
          onClick={onBackToList}
          className="w-full h-[48px] rounded-[10px] bg-[#E5E7EB] hover:bg-[#D1D5DC] text-[#101828] text-[15px] font-semibold transition-colors cursor-pointer"
        >
          Quay lại
        </button>
      </footer>

      {/* Modal 1: P9 Reopen Confirmation Dialog (452:1925) */}
      <EpcBatchReopenConfirmDialog
        open={confirmOpen}
        batchCode={batch.documentCode}
        onCancel={handleCancelReopen}
        onConfirm={handleConfirmReopen}
      />

      {/* Modal 2: P9 Transition Loading Dialog (452:1945) */}
      <EpcBatchLoadingDialog
        open={reopeningLoading}
        title="Đang chuyển trạng thái lô..."
        subtitle="Hoàn thành → Đang đối soát"
        sourceNodeId="452:1945"
        largeSpinner
      />

      {/* Modal 3: P9 Reopen Failure Dialog (452:1555 -> 452:1825) */}
      <EpcBatchReopenFailureDialog
        open={failureError !== null}
        errorMessage={failureError}
        onRetry={handleDismissFailureAndReturn}
      />
    </MobileAppShell>
  );
};
