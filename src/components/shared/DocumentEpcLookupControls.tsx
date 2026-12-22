/**
 * Phase 08 — Human-Led UI/UX Refinement #17 (Part C):
 * Shared Single-EPC Lookup Scanner Modal, Active EPC Search Chip/Banner,
 * Empty/Error Result Card, and Stateful Hook for all 8 Document List screens.
 *
 * Key UX Contracts:
 * - Single-EPC lookup session ONLY: reads 01 valid-format EPC, auto-stops immediately
 *   upon capturing 1 EPC, performs lookup, and returns directly to the Document List
 *   (NO continuous raw multi-EPC accumulation list and NO "Ghi nhận" button).
 * - Cancelling the scanner leaves all existing Search & Filter state untouched.
 * - Active EPC Lookup NEVER overwrites the document-code text search input (`searchQuery`).
 * - Surfaces cross-filter visibility hints when active Status Tab / Bottom-sheet Filter
 *   hides matching documents in the current module/warehouse.
 */

import {
  AlertCircle,
  AlertTriangle,
  FileSearch,
  Radio,
  RotateCcw,
  ScanLine,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SharedDomainDataset } from '../../domain/models/types';
import {
  buildModuleEpcLookupSampleCandidates,
  DocumentEpcLookupModuleKey,
  EpcLookupSampleCandidate,
  lookupDocumentsBySingleEpc,
  MODULE_LOOKUP_LABELS,
  SingleEpcDocumentLookupResult,
  validateSingleEpcLookupFormat,
} from '../../services/epcLookup/documentEpcLookupService';
import { useActorPermission } from '../../state/auth/ActorPermissionContext';

export interface UseDocumentEpcLookupOptions {
  dataset: SharedDomainDataset;
  moduleKey: DocumentEpcLookupModuleKey;
  activeWarehouseId: string;
}

export interface UseDocumentEpcLookupController {
  scannerOpen: boolean;
  openScanner: () => void;
  closeScanner: () => void;
  activeLookup: SingleEpcDocumentLookupResult | null;
  isLookupActive: boolean;
  sampleCandidates: EpcLookupSampleCandidate[];
  executeSingleEpcCapture: (
    rawEpcInput: string,
    options?: { simulateLookupError?: boolean }
  ) => SingleEpcDocumentLookupResult;
  retryLookup: () => void;
  clearLookup: () => void;
}

export function useDocumentEpcLookup({
  dataset,
  moduleKey,
  activeWarehouseId,
}: UseDocumentEpcLookupOptions): UseDocumentEpcLookupController {
  const { activeActor } = useActorPermission();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [committedInput, setCommittedInput] = useState<{
    rawEpcInput: string;
    warehouseId: string;
    actorId: string;
    simulateLookupError: boolean;
  } | null>(null);

  // Clear active EPC lookup when working warehouse or actor changes so stale scope never lingers
  useEffect(() => {
    setCommittedInput((prev) => {
      if (!prev) return null;
      if (
        prev.warehouseId !== activeWarehouseId ||
        prev.actorId !== activeActor.actorId
      ) {
        return null;
      }
      return prev;
    });
  }, [activeWarehouseId, activeActor.actorId]);

  const activeLookup = useMemo<SingleEpcDocumentLookupResult | null>(() => {
    if (!committedInput) return null;
    if (
      committedInput.warehouseId !== activeWarehouseId ||
      committedInput.actorId !== activeActor.actorId
    ) {
      return null;
    }
    return lookupDocumentsBySingleEpc({
      dataset,
      moduleKey,
      rawEpcInput: committedInput.rawEpcInput,
      activeWarehouseId,
      actor: activeActor,
      simulateLookupError: committedInput.simulateLookupError,
    });
  }, [committedInput, dataset, moduleKey, activeWarehouseId, activeActor]);

  const sampleCandidates = useMemo(
    () =>
      scannerOpen
        ? buildModuleEpcLookupSampleCandidates(
            dataset,
            moduleKey,
            activeWarehouseId,
            activeActor
          )
        : [],
    [scannerOpen, dataset, moduleKey, activeWarehouseId, activeActor]
  );

  const openScanner = useCallback(() => {
    setScannerOpen(true);
  }, []);

  const closeScanner = useCallback(() => {
    setScannerOpen(false);
  }, []);

  const executeSingleEpcCapture = useCallback(
    (
      rawEpcInput: string,
      options?: { simulateLookupError?: boolean }
    ): SingleEpcDocumentLookupResult => {
      const simulateLookupError = Boolean(options?.simulateLookupError);
      const res = lookupDocumentsBySingleEpc({
        dataset,
        moduleKey,
        rawEpcInput,
        activeWarehouseId,
        actor: activeActor,
        simulateLookupError,
      });

      if (res.outcome !== 'INVALID_FORMAT') {
        setCommittedInput({
          rawEpcInput: res.canonicalEpcCode,
          warehouseId: activeWarehouseId,
          actorId: activeActor.actorId,
          simulateLookupError,
        });
        setScannerOpen(false);
      }

      return res;
    },
    [dataset, moduleKey, activeWarehouseId, activeActor]
  );

  const retryLookup = useCallback(() => {
    setCommittedInput((prev) =>
      prev
        ? {
            ...prev,
            simulateLookupError: false,
          }
        : null
    );
  }, []);

  const clearLookup = useCallback(() => {
    setCommittedInput(null);
  }, []);

  return {
    scannerOpen,
    openScanner,
    closeScanner,
    activeLookup,
    isLookupActive: activeLookup !== null,
    sampleCandidates,
    executeSingleEpcCapture,
    retryLookup,
    clearLookup,
  };
}

export interface SingleEpcLookupScannerModalProps {
  open: boolean;
  moduleKey: DocumentEpcLookupModuleKey;
  warehouseName: string;
  sampleCandidates: EpcLookupSampleCandidate[];
  onCaptureSingleEpc: (
    rawEpcInput: string,
    options?: { simulateLookupError?: boolean }
  ) => SingleEpcDocumentLookupResult;
  onCancel: () => void;
}

export const SingleEpcLookupScannerModal: React.FC<
  SingleEpcLookupScannerModalProps
> = ({
  open,
  moduleKey,
  warehouseName,
  sampleCandidates,
  onCaptureSingleEpc,
  onCancel,
}) => {
  const [isScanningRf, setIsScanningRf] = useState(false);
  const [manualEpc, setManualEpc] = useState('');
  const [formatError, setFormatError] = useState<string | null>(null);
  const [simulateError, setSimulateError] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setIsScanningRf(false);
      setManualEpc('');
      setFormatError(null);
      setSimulateError(false);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const moduleTitle = MODULE_LOOKUP_LABELS[moduleKey];
  const defaultAutoReadCode =
    sampleCandidates[0]?.epcCode ?? 'EPC-NOT-EXIST-9999';

  const handleStartSingleRfRead = () => {
    if (isScanningRf) return;
    setFormatError(null);
    setIsScanningRf(true);

    // Reads 01 valid-format EPC and auto-stops immediately upon first capture
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setIsScanningRf(false);
      onCaptureSingleEpc(defaultAutoReadCode, {
        simulateLookupError: simulateError,
      });
    }, 220);
  };

  const handleImmediateCapture = (epcCode: string) => {
    setFormatError(null);
    const check = validateSingleEpcLookupFormat(epcCode);
    if (!check.valid) {
      setFormatError(check.errorMessage);
      return;
    }
    const res = onCaptureSingleEpc(check.canonicalEpcCode, {
      simulateLookupError: simulateError,
    });
    if (res.outcome === 'INVALID_FORMAT') {
      setFormatError(res.message);
    }
  };

  const handleCancel = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setIsScanningRf(false);
    onCancel();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quét EPC để tìm phiếu"
      data-single-epc-lookup-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#101828]/55 px-[12px] py-[16px]"
    >
      <div className="w-full max-w-[412px] rounded-[16px] bg-white border border-[#E5E7EB] shadow-[0_18px_40px_rgba(16,24,40,0.28)] overflow-hidden">
        {/* Header */}
        <div className="px-[16px] py-[14px] border-b border-[#E5E7EB] flex items-start justify-between gap-[10px]">
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-[#101828]">
              Quét EPC để tìm phiếu
            </h2>
            <p className="mt-[2px] text-[12px] text-[#6A7282] break-words">
              {moduleTitle} • {warehouseName}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Hủy quét EPC tìm phiếu"
            className="p-[6px] rounded-[8px] text-[#6A7282] hover:bg-[#F3F4F6] hover:text-[#101828] cursor-pointer shrink-0"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-[16px] space-y-[14px] max-h-[75vh] overflow-y-auto">
          <div className="rounded-[12px] bg-[#EFF6FF] border border-[#BFDBFE] px-[12px] py-[10px] text-[12.5px] leading-[18px] text-[#1E40AF]">
            Hệ thống chỉ đọc <strong>01 mã EPC</strong> hợp lệ rồi tự động dừng
            quét và lọc danh sách phiếu liên quan (không ghi biến động tồn kho).
          </div>

          {/* Primary Single-EPC RFID Trigger */}
          <div className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] p-[14px] text-center space-y-[10px]">
            <div
              className={`mx-auto w-[52px] h-[52px] rounded-full flex items-center justify-center ${
                isScanningRf
                  ? 'bg-[#DBEAFE] text-[#155DFC] animate-pulse'
                  : 'bg-white border border-[#D1D5DC] text-[#155DFC]'
              }`}
            >
              <Radio size={24} aria-hidden="true" />
            </div>
            <p className="text-[13px] font-medium text-[#364153]">
              {isScanningRf
                ? 'Đang đọc 01 tín hiệu EPC gần nhất...'
                : 'Đưa thiết bị lại gần tem RFID cần tra cứu'}
            </p>
            <button
              type="button"
              onClick={handleStartSingleRfRead}
              disabled={isScanningRf}
              data-single-epc-trigger="auto"
              className="w-full h-[42px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] disabled:bg-[#93C5FD] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] cursor-pointer transition-colors"
            >
              <ScanLine size={17} aria-hidden="true" />
              <span>
                {isScanningRf ? 'Đang đọc 01 EPC...' : 'Bắt đầu quét 01 EPC'}
              </span>
            </button>
          </div>

          {/* Prototype Quick Single-Tag Simulation Buttons */}
          {sampleCandidates.length > 0 && (
            <div className="space-y-[6px]">
              <p className="text-[12px] font-semibold text-[#4A5565]">
                Chọn nhanh 01 tem EPC mẫu (Prototype):
              </p>
              <div className="space-y-[6px]">
                {sampleCandidates.map((cand) => (
                  <button
                    key={cand.epcCode}
                    type="button"
                    disabled={isScanningRf}
                    data-single-epc-sample={cand.epcCode}
                    onClick={() => handleImmediateCapture(cand.epcCode)}
                    className="w-full text-left px-[12px] py-[9px] rounded-[8px] border border-[#E5E7EB] bg-white hover:border-[#155DFC] hover:bg-[#EFF6FF]/60 text-[12.5px] font-medium text-[#101828] flex items-center justify-between gap-[8px] cursor-pointer transition-colors"
                  >
                    <span className="truncate">{cand.label}</span>
                    <span className="text-[11px] font-semibold text-[#155DFC] shrink-0">
                      Đọc 1 EPC
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Direct 1-EPC Input / Handheld Wedge */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleImmediateCapture(manualEpc);
            }}
            className="space-y-[6px]"
          >
            <label
              htmlFor="single-epc-lookup-input"
              className="block text-[12px] font-semibold text-[#4A5565]"
            >
              Hoặc quét/nhập đúng 01 mã EPC:
            </label>
            <div className="flex items-center gap-[8px]">
              <input
                id="single-epc-lookup-input"
                type="text"
                value={manualEpc}
                onChange={(e) => {
                  setManualEpc(e.target.value);
                  if (formatError) setFormatError(null);
                }}
                placeholder="VD: EPC79664093"
                className="flex-1 h-[40px] px-[12px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] font-mono text-[#101828] placeholder:font-sans placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#155DFC]"
              />
              <button
                type="submit"
                disabled={isScanningRf}
                className="h-[40px] px-[14px] rounded-[8px] bg-[#101828] hover:bg-[#1E2939] text-white text-[13px] font-semibold shrink-0 cursor-pointer"
              >
                Tìm phiếu
              </button>
            </div>
            {formatError && (
              <p
                role="alert"
                className="text-[12px] font-medium text-[#C10007]"
              >
                {formatError}
              </p>
            )}
          </form>

          {/* Quiet QA Error Injection Toggle (Case 06) */}
          <label className="pt-[2px] flex items-center gap-[8px] text-[12px] text-[#6A7282] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={simulateError}
              onChange={(e) => setSimulateError(e.target.checked)}
              className="w-[15px] h-[15px] accent-[#155DFC]"
            />
            <span>Giả lập lỗi tra cứu EPC (Kiểm thử Retry)</span>
          </label>
        </div>

        {/* Footer Action (Cancel only — no multi-EPC Ghi nhận) */}
        <div className="px-[16px] py-[12px] bg-[#F9FAFB] border-t border-[#E5E7EB] flex justify-end">
          <button
            type="button"
            onClick={handleCancel}
            className="h-[38px] px-[16px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F3F4F6] text-[13px] font-semibold text-[#364153] cursor-pointer"
          >
            Hủy
          </button>
        </div>
      </div>
    </div>
  );
};

export interface ActiveEpcLookupBannerProps {
  lookupResult: SingleEpcDocumentLookupResult | null;
  /** Number of EPC-matched documents currently visible after Status Tab / Filter / Search */
  visibleMatchCount: number;
  /** Total EPC-matched documents in current module & warehouse before Status Tab / Filter / Search */
  totalModuleMatchCount?: number;
  onClearLookup: () => void;
  onRevealAllMatched?: () => void;
  onRetryLookup?: () => void;
}

export const ActiveEpcLookupBanner: React.FC<ActiveEpcLookupBannerProps> = ({
  lookupResult,
  visibleMatchCount,
  totalModuleMatchCount,
  onClearLookup,
  onRevealAllMatched,
  onRetryLookup,
}) => {
  if (!lookupResult) return null;

  const totalMatches =
    totalModuleMatchCount ?? lookupResult.matchedDocumentIds.length;
  const hiddenByOtherFilterCount = Math.max(0, totalMatches - visibleMatchCount);
  const isError =
    lookupResult.outcome === 'LOOKUP_ERROR' ||
    lookupResult.outcome === 'PERMISSION_DENIED';

  return (
    <div
      data-active-epc-lookup-banner="true"
      data-epc-lookup-outcome={lookupResult.outcome}
      className={`rounded-[10px] border px-[12px] py-[9px] space-y-[6px] ${
        isError
          ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A]'
      }`}
    >
      <div className="flex items-center justify-between gap-[8px]">
        <div className="min-w-0 flex items-center gap-[8px] flex-wrap">
          <span className="inline-flex items-center gap-[5px] text-[12.5px] font-semibold">
            <ScanLine size={14} className="shrink-0" aria-hidden="true" />
            <span>Đang tìm theo EPC:</span>
            <code className="px-[6px] py-[1px] rounded-[5px] bg-white/90 border border-[#93C5FD] font-mono text-[12px] font-bold text-[#155DFC]">
              {lookupResult.canonicalEpcCode}
            </code>
          </span>
          {!isError && (
            <span
              data-epc-lookup-match-count={visibleMatchCount}
              className="text-[12px] font-medium text-[#1D4ED8]"
            >
              Tìm thấy {visibleMatchCount} phiếu.
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onClearLookup}
          aria-label={`Xóa tìm kiếm theo EPC ${lookupResult.canonicalEpcCode}`}
          data-clear-epc-lookup="true"
          className="inline-flex items-center gap-[4px] px-[8px] py-[4px] rounded-[6px] bg-white/90 hover:bg-white border border-[#BFDBFE] text-[12px] font-semibold text-[#1E40AF] shrink-0 cursor-pointer"
        >
          <span>Xóa</span>
          <X size={13} aria-hidden="true" />
        </button>
      </div>

      {isError && (
        <div className="flex items-center justify-between gap-[8px] text-[12px]">
          <span>{lookupResult.message}</span>
          {lookupResult.outcome === 'LOOKUP_ERROR' && onRetryLookup && (
            <button
              type="button"
              onClick={onRetryLookup}
              className="inline-flex items-center gap-[4px] font-semibold underline cursor-pointer shrink-0"
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>Thử lại</span>
            </button>
          )}
        </div>
      )}

      {!isError && hiddenByOtherFilterCount > 0 && (
        <div
          data-epc-lookup-hidden-filter-hint="true"
          className="pt-[4px] border-t border-[#BFDBFE]/70 flex items-center justify-between gap-[8px] flex-wrap text-[12px] text-[#92400E]"
        >
          <span className="flex items-center gap-[5px]">
            <AlertTriangle
              size={13}
              className="text-[#D97706] shrink-0"
              aria-hidden="true"
            />
            <span>
              Có {hiddenByOtherFilterCount} phiếu liên quan ở trạng thái hoặc bộ
              lọc khác.
            </span>
          </span>
          {onRevealAllMatched && (
            <button
              type="button"
              onClick={onRevealAllMatched}
              data-reveal-all-epc-matches="true"
              className="font-semibold text-[#155DFC] underline hover:text-[#1447E6] cursor-pointer"
            >
              Xem tất cả ({totalMatches})
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export interface EpcLookupEmptyStateCardProps {
  lookupResult: SingleEpcDocumentLookupResult;
  totalModuleMatchCount?: number;
  onClearLookup: () => void;
  onRevealAllMatched?: () => void;
  onRetryLookup?: () => void;
  onRescanEpc?: () => void;
}

export const EpcLookupEmptyStateCard: React.FC<
  EpcLookupEmptyStateCardProps
> = ({
  lookupResult,
  totalModuleMatchCount,
  onClearLookup,
  onRevealAllMatched,
  onRetryLookup,
  onRescanEpc,
}) => {
  const totalMatches =
    totalModuleMatchCount ?? lookupResult.matchedDocumentIds.length;
  const hiddenByFilters =
    lookupResult.outcome === 'EXISTS_WITH_MATCHES' && totalMatches > 0;
  const isError =
    lookupResult.outcome === 'LOOKUP_ERROR' ||
    lookupResult.outcome === 'PERMISSION_DENIED';

  const headline = hiddenByFilters
    ? `Có ${totalMatches} phiếu liên quan đến EPC này ở trạng thái hoặc bộ lọc khác.`
    : lookupResult.message;

  const subtext = hiddenByFilters
    ? `Mã EPC ${lookupResult.canonicalEpcCode} có phiếu hợp lệ tại kho hiện tại nhưng đang bị ẩn bởi tab trạng thái hoặc bộ lọc hiện hành.`
    : lookupResult.outcome === 'NOT_IN_SYSTEM'
      ? `Mã ${lookupResult.canonicalEpcCode} chưa được ghi nhận trong dữ liệu EPC của hệ thống.`
      : lookupResult.outcome === 'EXISTS_NO_MODULE_MATCH'
        ? `Mã ${lookupResult.canonicalEpcCode} có tồn tại trong hệ thống nhưng chưa phát sinh phiếu hợp lệ tại mục này ở kho đang làm việc.`
        : undefined;

  return (
    <section
      data-epc-lookup-empty-state={
        hiddenByFilters ? 'HIDDEN_BY_FILTERS' : lookupResult.outcome
      }
      className="my-[24px] rounded-[14px] bg-white border border-[#E5E7EB] px-[20px] py-[32px] flex flex-col items-center text-center"
    >
      <div
        className={`w-[56px] h-[56px] rounded-full flex items-center justify-center ${
          isError
            ? 'bg-[#FEF2F2] text-[#DC2626]'
            : hiddenByFilters
              ? 'bg-[#FFFBEB] text-[#D97706]'
              : 'bg-[#F3F4F6] text-[#6A7282]'
        }`}
      >
        {isError ? (
          <AlertCircle size={26} aria-hidden="true" />
        ) : (
          <FileSearch size={26} aria-hidden="true" />
        )}
      </div>

      <h2 className="mt-[14px] text-[15.5px] font-bold text-[#101828]">
        {headline}
      </h2>

      {subtext && (
        <p className="mt-[6px] text-[13px] leading-[19px] text-[#6A7282] max-w-[300px]">
          {subtext}
        </p>
      )}

      <div className="mt-[16px] flex items-center justify-center gap-[8px] flex-wrap">
        {hiddenByFilters && onRevealAllMatched && (
          <button
            type="button"
            onClick={onRevealAllMatched}
            className="h-[38px] px-[14px] rounded-[9px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[13px] font-semibold cursor-pointer"
          >
            Xem tất cả phiếu liên quan ({totalMatches})
          </button>
        )}

        {lookupResult.outcome === 'LOOKUP_ERROR' && onRetryLookup && (
          <button
            type="button"
            onClick={onRetryLookup}
            className="h-[38px] px-[14px] rounded-[9px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[13px] font-semibold inline-flex items-center gap-[6px] cursor-pointer"
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Thử lại</span>
          </button>
        )}

        {onRescanEpc && (
          <button
            type="button"
            onClick={onRescanEpc}
            className="h-[38px] px-[14px] rounded-[9px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[13px] font-semibold text-[#364153] inline-flex items-center gap-[6px] cursor-pointer"
          >
            <ScanLine size={14} aria-hidden="true" />
            <span>Quét EPC khác</span>
          </button>
        )}

        <button
          type="button"
          onClick={onClearLookup}
          className="h-[38px] px-[14px] rounded-[9px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[13px] font-semibold text-[#364153] cursor-pointer"
        >
          Xóa lọc EPC
        </button>
      </div>
    </section>
  );
};
