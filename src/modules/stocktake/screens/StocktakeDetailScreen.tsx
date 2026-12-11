import {
  AlertTriangle,
  Info,
  ScanLine,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  isStocktakeFinalized,
  StocktakeLocationProgressStatus,
} from '../../../domain/models/stocktake';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { P5_ROUTE_PATHS } from '../p5Routes';
import {
  evaluateDocumentCompletionEligibility,
  reconcileDocumentAcrossLocations,
} from '../services/stocktakeReconciliationService';
import { useStocktake } from '../state/StocktakeContext';

/**
 * DRAFT Stocktake Detail Screen (Sections XVIII, XIX, XL — Sources 2459:408, 2459:695, 2459:1900).
 * - Displays canonical documentCode, Tạm badge, blue banner, and per-location cards with Chưa quét / Đã quét.
 * - Retains "Bắt đầu Quét (Global Scan)" even for Đã quét locations while DRAFT to allow replacement rescan.
 * - Enables "Hoàn thành Phiếu" only when all selected locations are confirmed & all guards pass.
 * - Direct navigation to Tổng hợp Chênh lệch on completion (no extra confirmation popup per Section XL).
 */
export const StocktakeDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    activeDocument,
    selectLocationForScan,
    completeActiveDocument,
    toastMessage,
    showToast,
  } = useStocktake();

  const [showPostObservationReviewDialog, setShowPostObservationReviewDialog] =
    useState(false);

  const liveSummary = useMemo(() => {
    if (!activeDocument) return null;
    return reconcileDocumentAcrossLocations(dataset, activeDocument);
  }, [dataset, activeDocument]);

  const completionEligibility = useMemo(
    () =>
      evaluateDocumentCompletionEligibility(
        dataset,
        activeDocument,
        activeWarehouse.id
      ),
    [dataset, activeDocument, activeWarehouse.id]
  );

  if (!activeDocument) {
    return (
      <MobileAppShell screenId="P5-DETAIL-GUARD" sourceNodeId="2459:408">
        <AppHeader
          title="Chi tiết phiếu kiểm"
          variant="submenu"
          onBack={() => onNavigate(P5_ROUTE_PATHS.LIST)}
          backAriaLabel="Quay lại danh sách phiếu kiểm"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không tìm thấy phiếu kiểm kê hợp lệ
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Vui lòng chọn một phiếu kiểm thuộc kho {activeWarehouse.name} từ danh
            sách.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P5_ROUTE_PATHS.LIST)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại danh sách
          </button>
        </main>
      </MobileAppShell>
    );
  }

  // If document is already finalized (SUBMITTED_FOR_APPROVAL / COMPLETED), redirect cleanly to Read-Only Summary
  if (isStocktakeFinalized(activeDocument.status)) {
    return (
      <MobileAppShell screenId="P5-DETAIL-COMPLETED" sourceNodeId="2459:1485">
        <AppHeader
          title={activeDocument.documentCode}
          variant="submenu"
          onBack={() => onNavigate(P5_ROUTE_PATHS.LIST)}
          backAriaLabel="Quay lại danh sách phiếu kiểm"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Phiếu {activeDocument.documentCode} đã hoàn thành
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Phiếu đã khóa ở chế độ chỉ đọc. Nhấn bên dưới để xem Tổng hợp Chênh
            lệch.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P5_ROUTE_PATHS.SUMMARY)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Xem Tổng hợp Chênh lệch
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const confirmedCount = activeDocument.selectedLocations.filter(
    (l) => l.progressStatus === StocktakeLocationProgressStatus.CONFIRMED
  ).length;
  const allConfirmed =
    activeDocument.selectedLocations.length > 0 &&
    confirmedCount === activeDocument.selectedLocations.length;

  const sourceNodeId = allConfirmed
    ? '2459:695'
    : confirmedCount > 0
      ? '2459:1900'
      : '2459:408';

  const handleStartGlobalScan = (locationId: string) => {
    if (selectLocationForScan(locationId)) {
      onNavigate(P5_ROUTE_PATHS.SCANNER);
    }
  };

  const postObservationWarnings =
    completionEligibility.postObservationReviewWarnings ?? [];

  const executeCompleteDocument = () => {
    const res = completeActiveDocument();
    if (!res.success) {
      showToast(res.errorMessage ?? 'Không thể hoàn thành phiếu kiểm kê.');
      return;
    }
    onNavigate(P5_ROUTE_PATHS.SUMMARY);
  };

  const handleCompleteDocument = () => {
    if (!completionEligibility.allowed) return;
    if (postObservationWarnings.length > 0) {
      setShowPostObservationReviewDialog(true);
      return;
    }
    executeCompleteDocument();
  };

  return (
    <MobileAppShell screenId="P5-STOCKTAKE-DETAIL" sourceNodeId={sourceNodeId}>
      <AppHeader
        title={activeDocument.documentCode}
        variant="submenu"
        onBack={() => onNavigate(P5_ROUTE_PATHS.LIST)}
        backAriaLabel="Quay lại danh sách phiếu kiểm"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] pb-[104px] space-y-[14px]">
        {/* Status Card */}
        <section className="rounded-[14px] border border-[#E5E7EB] bg-white px-[16px] py-[14px] flex items-center justify-between gap-[10px]">
          <span className="text-[14px] font-medium text-[#364153]">
            Trạng thái
          </span>
          <span className="inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#FEFCE8] border border-[#FFF085] text-[12px] font-semibold text-[#A65F00]">
            Tạm
          </span>
        </section>

        {/* Completion Rule Info Banner */}
        <div
          role="note"
          className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[12px] flex items-start gap-[10px] text-[#1C398E]"
        >
          <Info
            size={18}
            className="shrink-0 mt-[1px] text-[#1447E6]"
            aria-hidden="true"
          />
          <p className="text-[13px] leading-[19px]">
            Chỉ khi tất cả vị trí &lsquo;Đã quét&rsquo; mới được Hoàn thành
            Phiếu
          </p>
        </div>

        {/* Cross-location conflict warning if detected */}
        {liveSummary && liveSummary.crossLocationConflicts.length > 0 && (
          <div
            role="alert"
            className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[10px] text-[#9F0712]"
          >
            <AlertTriangle
              size={18}
              className="shrink-0 mt-[1px] text-[#C10007]"
              aria-hidden="true"
            />
            <div className="space-y-[4px] text-[13px] leading-[18px]">
              <p className="font-semibold">
                Phát hiện xung đột EPC giữa các vị trí
              </p>
              {liveSummary.crossLocationConflicts.map((c) => (
                <p key={c.epcId}>{c.message}</p>
              ))}
            </div>
          </div>
        )}

        {/* P5-F01 / P5-F04: Blocking Snapshot Integrity or Live Domain Inconsistency Alert */}
        {!completionEligibility.allowed &&
          ((completionEligibility.snapshotIntegrityIssues?.length ?? 0) > 0 ||
            (completionEligibility.blockingInconsistencies?.length ?? 0) > 0) && (
            <div
              role="alert"
              className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[14px] py-[12px] flex items-start gap-[10px] text-[#9F0712]"
            >
              <AlertTriangle
                size={18}
                className="shrink-0 mt-[1px] text-[#C10007]"
                aria-hidden="true"
              />
              <div className="space-y-[4px] text-[12px] leading-[18px]">
                <p className="text-[13px] font-semibold">
                  Chưa thể hoàn thành phiếu kiểm kê
                </p>
                {completionEligibility.snapshotIntegrityIssues?.map(
                  (issue, idx) => (
                    <p key={`si-${issue.locationId}-${issue.skuId}-${idx}`}>
                      {issue.message}
                    </p>
                  )
                )}
                {completionEligibility.blockingInconsistencies?.map(
                  (msg, idx) => (
                    <p key={`bi-${idx}`}>{msg}</p>
                  )
                )}
              </div>
            </div>
          )}

        {/* P5-F01B: Post-observation state change warning banner (requires review or rescan) */}
        {completionEligibility.allowed && postObservationWarnings.length > 0 && (
          <div
            role="note"
            className="rounded-[12px] border border-[#FEE685] bg-[#FFFBEB] px-[14px] py-[12px] flex items-start gap-[10px] text-[#BB4D00]"
          >
            <AlertTriangle
              size={18}
              className="shrink-0 mt-[1px] text-[#BB4D00]"
              aria-hidden="true"
            />
            <div className="space-y-[4px] text-[12px] leading-[18px]">
              <p className="text-[13px] font-semibold">
                Có thay đổi phát sinh sau khi xác nhận vị trí — cần rà soát hoặc
                quét lại
              </p>
              {postObservationWarnings.map((msg, idx) => (
                <p key={`po-${idx}`}>{msg}</p>
              ))}
            </div>
          </div>
        )}

        {/* Selected Locations Section */}
        <section className="space-y-[10px]">
          <h2 className="text-[15px] font-semibold leading-[22px] text-[#101828] tabular-nums">
            Vị trí cần kiểm ({activeDocument.selectedLocations.length})
          </h2>

          <div className="space-y-[12px]">
            {activeDocument.selectedLocations.map((loc) => {
              const isConfirmed =
                loc.progressStatus ===
                StocktakeLocationProgressStatus.CONFIRMED;
              const expectedCount = loc.expectedEpcs.length;
              const confirmedActualCount =
                loc.confirmedResult?.acceptedEpcIds.length ?? 0;

              return (
                <div
                  key={loc.locationId}
                  className="rounded-[14px] border border-[#E5E7EB] bg-white p-[16px] space-y-[10px]"
                >
                  {/* Top Row: Bin Name + Progress Badge */}
                  <div className="flex items-start justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[16px] font-bold leading-[22px] text-[#155DFC] truncate">
                        {loc.binName}
                      </p>
                      <p className="mt-[2px] text-[13px] leading-[18px] text-[#6A7282] break-words">
                        {loc.parentLocationPath}
                      </p>
                    </div>
                    {isConfirmed ? (
                      <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#00A63E] text-white text-[12px] font-semibold whitespace-nowrap">
                        Đã quét
                      </span>
                    ) : (
                      <span className="shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#F3F4F6] text-[#525252] text-[12px] font-semibold whitespace-nowrap">
                        Chưa quét
                      </span>
                    )}
                  </div>

                  {/* Snapshot / Confirmed summary metadata */}
                  <div className="flex items-center justify-between text-[12px] text-[#6A7282] tabular-nums">
                    <span>Snapshot dự kiến: {expectedCount} EPC</span>
                    {isConfirmed && (
                      <span className="text-[#008236] font-medium">
                        Đã ghi nhận: {confirmedActualCount} EPC
                      </span>
                    )}
                  </div>

                  {loc.snapshotIntegrityIssues.length > 0 && (
                    <div className="space-y-[4px] text-[11px] leading-[16px] text-[#C10007] bg-[#FEF2F2] border border-[#FFC9C9] rounded-[8px] px-[10px] py-[8px]">
                      <p className="font-semibold">
                        Lỗi toàn vẹn Snapshot (chặn xác nhận vị trí &amp; hoàn
                        thành phiếu):
                      </p>
                      {loc.snapshotIntegrityIssues.map((issue, idx) => (
                        <p key={`${issue.skuId}-${idx}`}>{issue.message}</p>
                      ))}
                    </div>
                  )}

                  {/* Green Global Scan Button (retained for rescan while DRAFT per Section XIX) */}
                  <button
                    type="button"
                    onClick={() => handleStartGlobalScan(loc.locationId)}
                    className="w-full min-h-[40px] px-[14px] py-[8px] rounded-[8px] bg-[#00A63E] hover:bg-[#008236] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
                  >
                    <ScanLine size={16} aria-hidden="true" />
                    <span>Bắt đầu Quét (Global Scan)</span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Sticky Footer: Hoàn thành Phiếu */}
      <footer className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px] z-20 bg-white border-t border-[#E5E7EB] p-[16px]">
        <button
          type="button"
          disabled={!completionEligibility.allowed}
          onClick={handleCompleteDocument}
          className={`w-full min-h-[46px] px-[16px] py-[10px] rounded-[10px] text-[15px] font-semibold transition-colors ${
            completionEligibility.allowed
              ? 'bg-[#155DFC] hover:bg-[#1447E6] text-white cursor-pointer'
              : 'bg-[#D4D4D4] text-[#737373] cursor-not-allowed'
          }`}
        >
          Hoàn thành Phiếu
        </button>
      </footer>

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[86px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-lg text-center"
        >
          {toastMessage}
        </div>
      )}

      {/* P5-F01B: Explicit review confirmation dialog before completing when EPC changed post-observation */}
      <TransferConfirmationDialog
        open={showPostObservationReviewDialog}
        title="Rà soát thay đổi sau khi quét"
        description={
          <div className="space-y-[8px]">
            <p>
              Một số EPC đã thay đổi vị trí hoặc trạng thái sau khi xác nhận vị
              trí. Hệ thống đã chuyển sang rà soát hậu kiểm (không đề xuất điều
              chỉnh ngược). Bạn muốn quay lại quét lại hay hoàn thành phiếu với
              cảnh báo rà soát?
            </p>
            <ul className="list-disc pl-[18px] text-[12px] text-[#BB4D00] space-y-[2px]">
              {postObservationWarnings.map((msg, idx) => (
                <li key={idx}>{msg}</li>
              ))}
            </ul>
          </div>
        }
        cancelLabel="Quay lại kiểm tra"
        confirmLabel="Hoàn thành & Rà soát"
        confirmTone="primary"
        onCancel={() => setShowPostObservationReviewDialog(false)}
        onConfirm={() => {
          setShowPostObservationReviewDialog(false);
          executeCompleteDocument();
        }}
      />
    </MobileAppShell>
  );
};
