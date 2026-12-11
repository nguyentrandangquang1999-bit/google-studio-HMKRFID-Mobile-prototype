import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Search,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { P3SkuEpcGroup } from '../../../domain/models/locationTransfer';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { LocationDestinationPanel } from '../components/LocationDestinationPanel';
import {
  LocationTransferConfirmationDialog,
  LocationTransferFailureDialog,
  LocationTransferLoadingDialog,
  LocationTransferSuccessDialog,
} from '../components/LocationDialogs';
import { P3_ROUTE_PATHS } from '../p3Routes';
import { evaluateLocationTransferEligibilityAgainstDataset } from '../services/locationTransferService';
import {
  filterP3SkuGroupsBySearch,
  groupP3RecordedEpcsBySku,
} from '../services/locationTransferValidation';
import { useLocationTransfer } from '../state/LocationTransferContext';

/**
 * Updated 29/04 Master Grouped Result Screen (Sections XXIV–XXVIII & XXXII).
 * Master Visual Authority: 2460:2235 (Hợp Lệ) & 2460:2312 (Không hợp lệ).
 * Replaces red-framed 2458:3511 / 2458:3610 and cascades to brown-framed 2458:4104.
 * - Solid green/red white-text badges on cards.
 * - Exclusive Mixed SKU grouping.
 * - Search by EPC on BOTH tabs (presentation-only).
 * - Sticky stacked 52px / 14px-radius footer ("Hoàn thành & Chuyển" + "Hủy"). NO Lưu tạm.
 */
export const LocationTransferResultScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate, onBack }) => {
  const {
    dataset,
    activeOperation,
    activeResultTab,
    setActiveResultTab,
    openEpcDetail,
    discardActiveOperation,
    hasPendingScanAttempt,
    isMutating,
    injectNextCompletionFailure,
    setInjectNextCompletionFailure,
    pendingCompletionSuccess,
    completeCurrentOperation,
    resetWorkflowAfterCompletion,
    toastMessage,
  } = useLocationTransfer();

  const [searchQuery, setSearchQuery] = useState('');
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);
  const [completingLoading, setCompletingLoading] = useState(false);
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const completingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (completingTimerRef.current) {
        clearTimeout(completingTimerRef.current);
      }
    };
  }, []);

  const grouping = useMemo(() => {
    if (!activeOperation) {
      return groupP3RecordedEpcsBySku([], []);
    }
    return groupP3RecordedEpcsBySku(
      activeOperation.recordedValidEpcs,
      activeOperation.recordedInvalidEpcs
    );
  }, [activeOperation]);

  const activeTabGroups =
    activeResultTab === 'VALID' ? grouping.validGroups : grouping.invalidGroups;

  const filteredGroups = useMemo(
    () => filterP3SkuGroupsBySearch(activeTabGroups, searchQuery),
    [activeTabGroups, searchQuery]
  );

  // Live domain eligibility check (never bypassed by presentation search filter!)
  const eligibility = useMemo(() => {
    if (!activeOperation) {
      return { eligible: false };
    }
    return evaluateLocationTransferEligibilityAgainstDataset(dataset, {
      operationId: activeOperation.operationId,
      activeWarehouseId: activeWarehouse.id,
      destinationLocationId: activeOperation.destinationLocationId,
      scanMode: activeOperation.scanMode,
      selectedSkuId: activeOperation.selectedSkuId,
      recordedValidEpcs: activeOperation.recordedValidEpcs,
      recordedInvalidEpcs: activeOperation.recordedInvalidEpcs,
      hasPendingScanAttempt,
    });
  }, [dataset, activeOperation, activeWarehouse.id, hasPendingScanAttempt]);

  const canComplete =
    Boolean(activeOperation) &&
    !pendingCompletionSuccess &&
    !isMutating &&
    !completingLoading &&
    grouping.totalInvalidEpcCount === 0 &&
    grouping.totalValidEpcCount > 0 &&
    eligibility.eligible;

  const handleOpenGroupDetail = (group: P3SkuEpcGroup) => {
    openEpcDetail({
      skuKey: group.skuKey,
      mode: group.invalidCount > 0 ? 'INVALID' : 'VALID',
    });
    onNavigate(P3_ROUTE_PATHS.EPC_DETAIL);
  };

  const handleConfirmComplete = () => {
    if (!canComplete || completingLoading || isMutating) return;
    setConfirmCompleteOpen(false);
    setCompletingLoading(true);
    completingTimerRef.current = setTimeout(() => {
      completingTimerRef.current = null;
      const result = completeCurrentOperation();
      setCompletingLoading(false);
      if (!result.success) {
        setFailureReason(
          result.errorMessage ?? 'Không thể hoàn thành chuyển vị trí.'
        );
      }
    }, 350);
  };

  const handleDismissSuccessAndReset = () => {
    resetWorkflowAfterCompletion();
    onNavigate(P3_ROUTE_PATHS.SETUP);
  };

  const handleConfirmCancelOperation = () => {
    setCancelConfirmOpen(false);
    discardActiveOperation();
    onNavigate(P3_ROUTE_PATHS.SETUP);
  };

  // Post-completion Success Dialog host survives state update and resets to Setup on Đồng ý (Section XXXVIII)
  if (pendingCompletionSuccess) {
    return (
      <MobileAppShell
        screenId="P3-LOCATION-TRANSFER-SUCCESS"
        sourceNodeId="2458:4163"
      >
        <AppHeader
          title="Kết quả quét"
          variant="submenu"
          onBack={handleDismissSuccessAndReset}
          backAriaLabel="Quay lại màn chuyển vị trí"
          sourceReference="2458:4163"
        />
        <main className="flex-1 bg-[#F9FAFB]" aria-hidden="true" />
        <LocationTransferSuccessDialog
          open
          movedCount={pendingCompletionSuccess.movedCount}
          destinationPath={pendingCompletionSuccess.destinationLocationPath}
          onConfirm={handleDismissSuccessAndReset}
        />
        {toastMessage && (
          <div
            role="status"
            className="fixed bottom-[24px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-[0_8px_24px_rgba(16,24,40,0.28)] text-center"
          >
            {toastMessage}
          </div>
        )}
      </MobileAppShell>
    );
  }

  if (!activeOperation) {
    return (
      <MobileAppShell screenId="P3-RESULTS-EMPTY" sourceNodeId="2460:2235">
        <AppHeader
          title="Kết quả quét"
          variant="submenu"
          onBack={() => onNavigate(P3_ROUTE_PATHS.SETUP)}
          backAriaLabel="Quay lại màn chuyển vị trí"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Chưa có kết quả quét chuyển vị trí
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Vui lòng chọn vị trí đích và quét EPC để bắt đầu.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P3_ROUTE_PATHS.SETUP)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về màn Chuyển vị trí
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const masterSourceNodeId =
    activeResultTab === 'INVALID' ? '2460:2312' : '2460:2235';

  return (
    <MobileAppShell
      screenId="P3-TRANSFER-RESULTS"
      sourceNodeId={masterSourceNodeId}
    >
      <AppHeader
        title="Kết quả quét"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại thiết lập chuyển vị trí"
        sourceReference={masterSourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[14px] pb-[156px]">
        {/* SECTION 1: Destination Information Panel */}
        <LocationDestinationPanel
          path={activeOperation.destinationLocationPath}
          variant="result"
        />

        {/* SECTION 2: Heading */}
        <div className="flex items-center justify-between gap-[8px]">
          <h2 className="text-[18px] font-semibold leading-[26px] text-[#101828] tabular-nums">
            Danh sách SKUs ({grouping.distinctSkuCount})
          </h2>
          <span className="text-[12px] font-medium text-[#6A7282] tabular-nums">
            {grouping.totalValidEpcCount} hợp lệ · {grouping.totalInvalidEpcCount}{' '}
            lỗi
          </span>
        </div>

        {/* SECTION 3: Two Updated Result Tabs (Quét hợp lệ & Quét không hợp lệ) */}
        <div
          role="tablist"
          aria-label="Phân loại kết quả quét"
          className="grid grid-cols-2 border-b border-[#E5E7EB]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeResultTab === 'VALID'}
            onClick={() => setActiveResultTab('VALID')}
            className={`min-h-[44px] pb-[10px] pt-[6px] px-[6px] flex items-center justify-center gap-[6px] border-b-2 text-[14px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeResultTab === 'VALID'
                ? 'border-[#155DFC] text-[#155DFC]'
                : 'border-transparent text-[#6A7282] hover:text-[#364153]'
            }`}
          >
            <span>Quét hợp lệ</span>
            <span
              className={`px-[8px] py-[2px] rounded-full text-[12px] font-semibold tabular-nums ${
                activeResultTab === 'VALID'
                  ? 'bg-[#DCFCE7] text-[#008236]'
                  : 'bg-[#F3F4F6] text-[#4A5565]'
              }`}
            >
              {grouping.validGroups.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeResultTab === 'INVALID'}
            onClick={() => setActiveResultTab('INVALID')}
            className={`min-h-[44px] pb-[10px] pt-[6px] px-[6px] flex items-center justify-center gap-[6px] border-b-2 text-[14px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeResultTab === 'INVALID'
                ? 'border-[#155DFC] text-[#155DFC]'
                : 'border-transparent text-[#6A7282] hover:text-[#364153]'
            }`}
          >
            <span>Quét không hợp lệ</span>
            <span
              className={`px-[8px] py-[2px] rounded-full text-[12px] font-semibold tabular-nums ${
                activeResultTab === 'INVALID'
                  ? 'bg-[#FEE2E2] text-[#E7000B]'
                  : 'bg-[#F3F4F6] text-[#4A5565]'
              }`}
            >
              {grouping.invalidGroups.length}
            </span>
          </button>
        </div>

        {/* SECTION 4: Invalid Warning Banner (ONLY on Invalid tab when invalid results exist) */}
        {activeResultTab === 'INVALID' && grouping.totalInvalidEpcCount > 0 && (
          <div
            role="alert"
            className="rounded-[12px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[12px] flex items-start gap-[10px]"
          >
            <AlertTriangle
              size={18}
              className="text-[#E7000B] shrink-0 mt-[1px]"
              aria-hidden="true"
            />
            <p className="text-[13px] font-medium leading-[19px] text-[#82181A]">
              Phải xử lý tất cả EPC không hợp lệ trước khi hoàn thành phiếu chuyển vị trí
            </p>
          </div>
        )}

        {/* SECTION 5: Search Input on BOTH tabs (Node 2460:2235 & 2460:2312) */}
        <div className="relative">
          <Search
            size={18}
            className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 text-[#6A7282]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm EPC"
            aria-label="Tìm kiếm EPC"
            className="w-full h-[50px] pl-[42px] pr-[14px] rounded-[14px] border border-[#D1D5DC] bg-white text-[15px] text-[#101828] placeholder:text-[#6A7282] focus:outline-none focus:border-[#155DFC]"
          />
        </div>

        {/* SECTION 6: Updated 29/04 Grouped SKU Cards */}
        <section className="space-y-[12px]">
          {filteredGroups.length === 0 ? (
            <div className="rounded-[16px] border border-[#E5E7EB] bg-white px-[16px] py-[28px] text-center">
              {searchQuery.trim() ? (
                <p className="text-[14px] text-[#6A7282]">
                  Không tìm thấy nhóm SKU phù hợp với &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
              ) : activeResultTab === 'INVALID' ? (
                <div className="flex flex-col items-center gap-[6px]">
                  <CheckCircle2
                    size={28}
                    className="text-[#00A63E]"
                    aria-hidden="true"
                  />
                  <p className="text-[14px] font-semibold text-[#008236]">
                    Không có EPC không hợp lệ
                  </p>
                </div>
              ) : (
                <p className="text-[14px] text-[#6A7282]">
                  Chưa có nhóm SKU hợp lệ thuần nào.
                </p>
              )}
            </div>
          ) : (
            filteredGroups.map((group) => {
              const isInvalidOrMixed = group.invalidCount > 0;

              if (!isInvalidOrMixed) {
                /* Master 2460:2235 — Updated Valid SKU Card */
                return (
                  <button
                    key={group.skuKey}
                    type="button"
                    data-source-node-id="2460:2235"
                    onClick={() => handleOpenGroupDetail(group)}
                    className="w-full text-left rounded-[16px] bg-[#F0FDF4] border border-[#B9F8CF] p-[16px] hover:bg-[#DCFCE7]/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-[10px]">
                      <span className="text-[16px] font-semibold leading-[22px] text-[#101828] break-words">
                        {group.skuCode}
                      </span>
                      <span className="shrink-0 px-[10px] py-[3px] rounded-full bg-[#00A63E] text-white text-[12px] font-semibold">
                        Hợp lệ
                      </span>
                    </div>

                    <p className="mt-[4px] text-[14px] leading-[20px] text-[#4A5565] break-words">
                      {group.skuName}
                    </p>

                    <div className="mt-[12px] pt-[10px] border-t border-[#B9F8CF]/70 flex items-center justify-between gap-[8px]">
                      <span className="text-[14px] font-medium text-[#008236]">
                        Đã quét:
                      </span>
                      <span className="inline-flex items-center gap-[4px] text-[14px] font-bold tabular-nums text-[#0D542B]">
                        <span>{group.validCount} EPC</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </span>
                    </div>
                  </button>
                );
              }

              /* Master 2460:2312 — Updated Invalid / Mixed SKU Card */
              return (
                <button
                  key={group.skuKey}
                  type="button"
                  data-source-node-id="2460:2312"
                  onClick={() => handleOpenGroupDetail(group)}
                  className="w-full text-left rounded-[16px] bg-[#FEF2F2] border border-[#FFC9C9] p-[16px] hover:bg-[#FEE2E2]/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-[10px]">
                    <span className="text-[16px] font-semibold leading-[22px] text-[#101828] break-words">
                      {group.skuCode}
                    </span>
                    <span className="shrink-0 px-[10px] py-[3px] rounded-full bg-[#E7000B] text-white text-[12px] font-semibold">
                      Lỗi
                    </span>
                  </div>

                  <p className="mt-[4px] text-[14px] leading-[20px] text-[#4A5565] break-words">
                    {group.skuName}
                  </p>

                  <div className="mt-[12px] pt-[10px] border-t border-[#FFC9C9]/70 space-y-[6px]">
                    <div className="flex items-center justify-between gap-[8px]">
                      <span className="text-[14px] font-medium text-[#008236]">
                        Hợp lệ:
                      </span>
                      <span className="text-[14px] font-bold tabular-nums text-[#0D542B]">
                        {group.validCount} EPC
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-[8px]">
                      <span className="text-[14px] font-medium text-[#E7000B]">
                        Không hợp lệ:
                      </span>
                      <span className="inline-flex items-center gap-[4px] text-[14px] font-bold tabular-nums text-[#82181A]">
                        <span>{group.invalidCount} EPC</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </section>

        {/* Compact Prototype Controlled-Failure Toggle for DEMO 16 */}
        <section className="pt-[4px]">
          <label className="inline-flex items-center gap-[8px] text-[12px] text-[#6A7282] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={injectNextCompletionFailure}
              onChange={(e) => setInjectNextCompletionFailure(e.target.checked)}
              className="w-[15px] h-[15px] rounded border-[#D1D5DC]"
            />
            <span>Mô phỏng lỗi hoàn thành giao dịch lần tới (DEMO 16)</span>
          </label>
        </section>
      </main>

      {/* SECTION 7: Sticky White Footer — 52px / 14px radius stacked buttons (NO Lưu tạm) */}
      <footer className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px] z-20 bg-white border-t border-[#E5E7EB] p-[16px] space-y-[10px]">
        <button
          type="button"
          disabled={!canComplete}
          onClick={() => setConfirmCompleteOpen(true)}
          className={`w-full h-[52px] rounded-[14px] text-[15px] font-semibold transition-colors ${
            canComplete
              ? 'bg-[#155DFC] hover:bg-[#1447E6] text-white cursor-pointer'
              : 'bg-[#D1D5DC] text-[#6A7282] cursor-not-allowed'
          }`}
        >
          Hoàn thành &amp; Chuyển
        </button>

        <button
          type="button"
          onClick={() => setCancelConfirmOpen(true)}
          className="w-full h-[52px] rounded-[14px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[15px] font-semibold transition-colors cursor-pointer"
        >
          Hủy
        </button>
      </footer>

      <LocationTransferConfirmationDialog
        open={confirmCompleteOpen}
        validEpcCount={grouping.totalValidEpcCount}
        destinationPath={activeOperation.destinationLocationPath}
        onCancel={() => setConfirmCompleteOpen(false)}
        onConfirm={handleConfirmComplete}
      />

      <LocationTransferLoadingDialog open={completingLoading} />

      <LocationTransferFailureDialog
        open={Boolean(failureReason)}
        reason={failureReason ?? ''}
        onDismiss={() => setFailureReason(null)}
      />

      <TransferConfirmationDialog
        open={cancelConfirmOpen}
        title="Hủy chuyển vị trí?"
        description="Kết quả quét sẽ không được lưu."
        confirmLabel="Hủy thao tác"
        cancelLabel="Tiếp tục"
        confirmTone="danger"
        buttonLayout="stacked"
        onCancel={() => setCancelConfirmOpen(false)}
        onConfirm={handleConfirmCancelOperation}
      />
    </MobileAppShell>
  );
};
