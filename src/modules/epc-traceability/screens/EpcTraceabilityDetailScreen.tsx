import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Info,
  SearchX,
  ShieldAlert,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import { copyRawEpcToClipboard } from '../../../services/utils/epcListUtils';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { EpcActivityTimeline } from '../components/EpcActivityTimeline';
import { EpcLifecycleStatusBadge } from '../components/EpcLifecycleStatusBadge';
import { getTraceableEpcDetail } from '../services/epcTraceabilityService';
import { useEpcTraceability } from '../state/EpcTraceabilityContext';

export interface EpcTraceabilityDetailScreenProps {
  epcCode: string;
  onReturnToList: () => void;
}

/**
 * SCREEN 02 — Chi tiết EPC & Lịch sử hoạt động (Detail View)
 * Aligned with Right Frame of Refinement #15 Design Reference & HMK Design Language:
 * - Header: Back Arrow (<) + Bold Canonical EPC Code + Current Lifecycle Status Badge
 * - General Information Card:
 *   1. Mã EPC đang truy vết: {EPC Code}
 *   2. Kho/Chi nhánh hiện tại: {actual Warehouse/Branch or non-warehouse lifecycle display}
 *   3. Vị trí hiện tại: {actual Location / hierarchical path or non-location lifecycle display}
 *   4. [Copy Icon] Sao chép EPC -> copies ONLY exact canonical EPC code with honest feedback
 * - Vertical Activity History Timeline ("Lịch sử hoạt động") ordered Oldest -> Latest
 * - Refinement #09 Global Floating Action Menu with read-only "Về danh sách" action.
 */
export const EpcTraceabilityDetailScreen: React.FC<
  EpcTraceabilityDetailScreenProps
> = ({ epcCode, onReturnToList }) => {
  const { activeActor } = useActorPermission();
  const { dataset, retryLoadDataset } = useEpcTraceability();

  const [copyFeedback, setCopyFeedback] = useState<{
    kind: 'SUCCESS' | 'ERROR';
    message: string;
  } | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCopyFeedback(null);
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, [epcCode]);

  const lookup = useMemo(
    () =>
      getTraceableEpcDetail(dataset, {
        epcCode,
        actor: activeActor,
      }),
    [dataset, epcCode, activeActor]
  );

  const fabActions = useMemo(
    () => [createReturnToListFabAction(onReturnToList)],
    [onReturnToList]
  );

  const handleCopyCanonicalEpc = async () => {
    if (lookup.kind !== 'FOUND' || !lookup.summary) return;
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }

    const result = await copyRawEpcToClipboard(lookup.summary.canonicalEpcCode);
    if (result.success) {
      setCopyFeedback({
        kind: 'SUCCESS',
        message: 'Đã sao chép EPC',
      });
    } else {
      setCopyFeedback({
        kind: 'ERROR',
        message: result.message,
      });
    }

    copyTimerRef.current = setTimeout(() => {
      setCopyFeedback(null);
    }, 2400);
  };

  const headerEpcCode =
    lookup.summary?.canonicalEpcCode ??
    (lookup.requestedEpcCode || epcCode.trim());

  return (
    <MobileAppShell screenId="EPC-TRACEABILITY-DETAIL">
      {/* Sticky Detail Top Header: Back Arrow + Canonical EPC Code + Status Badge */}
      <header className="sticky top-0 z-20 w-full min-h-[61px] bg-[var(--color-surface)] border-b border-[var(--color-border-default)] px-[16px] py-[8px] flex items-center">
        <div className="w-full flex items-center gap-[8px] min-w-0">
          <button
            type="button"
            onClick={onReturnToList}
            aria-label="Quay lại danh sách Truy vết EPC"
            className="min-w-[44px] min-h-[44px] -ml-[8px] shrink-0 rounded-[10px] flex items-center justify-center text-[var(--color-text-primary)] hover:bg-[var(--color-app-background)] active:bg-[#F3F4F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] transition-colors cursor-pointer"
          >
            <ArrowLeft size={20} strokeWidth={2} aria-hidden="true" />
          </button>

          <div className="min-w-0 flex-1 flex items-center flex-wrap gap-[8px]">
            <h1 className="text-[19px] font-bold leading-[26px] tracking-[-0.3px] text-[#101828] break-all">
              {headerEpcCode}
            </h1>
            {lookup.kind === 'FOUND' && lookup.summary && (
              <EpcLifecycleStatusBadge
                label={lookup.summary.statusLabel}
                tone={lookup.summary.statusTone}
              />
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 px-[16px] pt-[16px] pb-[96px] space-y-[20px]">
        {lookup.kind === 'FOUND' && lookup.summary ? (
          <>
            {/* General Information Card */}
            <section
              aria-label="Thông tin chung của EPC"
              className="bg-white border border-[#E5E7EB] rounded-[14px] p-[16px] space-y-[10px]"
            >
              <p className="text-[14px] font-normal leading-[20px] text-[#4A5565] break-words">
                Mã EPC đang truy vết:{' '}
                <strong className="font-bold text-[#101828] break-all">
                  {lookup.summary.canonicalEpcCode}
                </strong>
              </p>

              <p className="text-[14px] font-normal leading-[20px] text-[#4A5565] break-words">
                Kho/Chi nhánh hiện tại:{' '}
                <strong className="font-bold text-[#101828]">
                  {lookup.summary.detailWarehouseDisplay}
                </strong>
              </p>

              <p className="text-[14px] font-normal leading-[20px] text-[#4A5565] break-words">
                Vị trí hiện tại:{' '}
                <strong className="font-bold text-[#101828]">
                  {lookup.summary.detailLocationDisplay}
                </strong>
              </p>

              <div className="pt-[2px] flex items-center flex-wrap gap-[10px]">
                <button
                  type="button"
                  onClick={handleCopyCanonicalEpc}
                  aria-label={`Sao chép mã EPC ${lookup.summary.canonicalEpcCode}`}
                  className="min-h-[40px] -ml-[6px] px-[6px] rounded-[8px] inline-flex items-center gap-[8px] text-[14px] font-semibold text-[#155DFC] hover:bg-[#EFF6FF] active:bg-[#DBEAFE] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B7FFF] cursor-pointer"
                >
                  <Copy className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
                  <span>Sao chép EPC</span>
                </button>

                {copyFeedback && (
                  <span
                    role="status"
                    aria-live="polite"
                    className={`inline-flex items-center gap-[5px] text-[12.5px] font-semibold ${
                      copyFeedback.kind === 'SUCCESS'
                        ? 'text-[#15803D]'
                        : 'text-[#B91C1C]'
                    }`}
                  >
                    {copyFeedback.kind === 'SUCCESS' ? (
                      <Check
                        className="w-[14px] h-[14px] shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertCircle
                        className="w-[14px] h-[14px] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>{copyFeedback.message}</span>
                  </span>
                )}
              </div>
            </section>

            {/* Optional Read-Only Data Consistency Diagnostic (Section 7.5) */}
            {lookup.dataConsistencyNote && (
              <div className="rounded-[12px] border border-[#BFDBFE] bg-[#EFF6FF] px-[12px] py-[10px] flex items-start gap-[8px] text-[#1E40AF]">
                <Info
                  className="w-[16px] h-[16px] shrink-0 mt-[2px]"
                  aria-hidden="true"
                />
                <p className="text-[12.5px] leading-[18px]">
                  {lookup.dataConsistencyNote}
                </p>
              </div>
            )}

            {/* Vertical Activity History Timeline */}
            <EpcActivityTimeline events={lookup.timelineEvents} />
          </>
        ) : lookup.kind === 'UNAUTHORIZED' ? (
          <div
            role="alert"
            className="bg-white border border-[#FCD34D] rounded-[14px] p-[20px] text-center space-y-[10px]"
          >
            <div className="w-[44px] h-[44px] rounded-full bg-[#FEF3C7] text-[#B45309] mx-auto flex items-center justify-center">
              <ShieldAlert className="w-[22px] h-[22px]" aria-hidden="true" />
            </div>
            <p className="text-[15px] font-bold text-[#101828]">
              Không có quyền truy vết EPC này
            </p>
            <p className="text-[13px] leading-[19px] text-[#4A5565]">
              {lookup.errorMessage}
            </p>
            <button
              type="button"
              onClick={onReturnToList}
              className="min-h-[44px] px-[16px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[13.5px] font-semibold cursor-pointer"
            >
              Về danh sách Truy vết EPC
            </button>
          </div>
        ) : lookup.kind === 'ERROR' ? (
          <div
            role="alert"
            className="bg-white border border-[#FECACA] rounded-[14px] p-[20px] text-center space-y-[10px]"
          >
            <div className="w-[44px] h-[44px] rounded-full bg-[#FEF2F2] text-[#DC2626] mx-auto flex items-center justify-center">
              <AlertCircle className="w-[22px] h-[22px]" aria-hidden="true" />
            </div>
            <p className="text-[15px] font-bold text-[#101828]">
              Không thể tải chi tiết EPC
            </p>
            <p className="text-[13px] leading-[19px] text-[#4A5565]">
              {lookup.errorMessage}
            </p>
            <button
              type="button"
              onClick={retryLoadDataset}
              className="min-h-[44px] px-[16px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[13.5px] font-semibold cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[24px] text-center space-y-[10px]">
            <div className="w-[44px] h-[44px] rounded-full bg-[#F3F4F6] text-[#6A7282] mx-auto flex items-center justify-center">
              <SearchX className="w-[22px] h-[22px]" aria-hidden="true" />
            </div>
            <p className="text-[15px] font-bold text-[#101828]">
              Không tìm thấy EPC phù hợp.
            </p>
            <p className="text-[13px] leading-[19px] text-[#6A7282]">
              Mã EPC đang truy vấn không tồn tại trong dữ liệu hệ thống.
            </p>
            <button
              type="button"
              onClick={onReturnToList}
              className="min-h-[44px] px-[16px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[13.5px] font-semibold cursor-pointer"
            >
              Về danh sách Truy vết EPC
            </button>
          </div>
        )}
      </main>

      {/* Refinement #09: Read-only "Về danh sách" action in Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={fabActions}
        ariaLabel="Thao tác điều hướng"
      />
    </MobileAppShell>
  );
};
