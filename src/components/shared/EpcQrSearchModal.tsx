/**
 * Phase 07 R2.4 — Read-Only QR-Assisted EPC Search Modal
 * Source Authority: HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0 (HUMAN_BA_UX_OVERRIDE)
 *
 * Strict Intent: EPC_LIST_SEARCH (READ-ONLY)
 * - NEVER records RFID scans, NEVER creates scan observations, NEVER mutates EPC/Batch/Stocktake/Receiving state.
 * - Reuses shared ScanSimulationService (ScannerMode.QR) cleanly.
 * - Validates payload via parseAndValidateEpcQrSearchPayload (rejects Location QR, URL, SKU QR, empty/malformed).
 * - Provides honest prototype simulation controls + manual EPC entry + simulated camera permission denial fallback.
 * - Preserves previous Search Query and screen state on cancel or invalid scan.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CameraOff,
  ChevronDown,
  ChevronUp,
  Keyboard,
  QrCode,
  X,
} from 'lucide-react';
import {
  ScannerMode,
  ScanSessionState,
} from '../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../services/scanner/scanSimulationService';
import {
  EPC_QR_INVALID_MESSAGE,
  EPC_QR_SEARCH_INTENT,
  parseAndValidateEpcQrSearchPayload,
} from '../../services/utils/epcListUtils';

export interface EpcQrSearchCandidate {
  epcCode: string;
  label?: string;
  tabLabel?: string;
}

export type EpcQrSearchCandidateInput = EpcQrSearchCandidate | string;

export interface EpcQrSearchModalProps {
  open: boolean;
  onClose: () => void;
  /** Called ONLY when a valid canonical EPC payload is scanned. */
  onValidEpcScanned: (epcCode: string) => void;
  /** Optional current-list & sibling-tab EPCs for honest prototype QR simulation. */
  candidates?: readonly EpcQrSearchCandidateInput[];
  /** Optional context label (e.g., active tab or SKU code). */
  contextLabel?: string;
}

export const EpcQrSearchModal: React.FC<EpcQrSearchModalProps> = ({
  open,
  onClose,
  onValidEpcScanned,
  candidates = [],
  contextLabel,
}) => {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [simPanelOpen, setSimPanelOpen] = useState(true);
  const sessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      setErrorMessage(null);
      setManualInput('');
      setCameraDenied(false);
      return;
    }

    const session = scanSimulationService.createSession({
      moduleId: 'EPC_LIST_SEARCH',
      mode: ScannerMode.QR,
      warehouseId: 'READ_ONLY_SEARCH',
    });
    sessionIdRef.current = session.sessionId;
    scanSimulationService.start(session.sessionId);

    return () => {
      if (sessionIdRef.current) {
        const current = scanSimulationService.getSession(sessionIdRef.current);
        if (
          current &&
          current.state !== ScanSessionState.STOPPED &&
          current.state !== ScanSessionState.CANCELLED
        ) {
          scanSimulationService.cancel(sessionIdRef.current);
        }
        sessionIdRef.current = null;
      }
    };
  }, [open]);

  if (!open) return null;

  const stopSession = () => {
    if (!sessionIdRef.current) return;
    const current = scanSimulationService.getSession(sessionIdRef.current);
    if (
      current &&
      current.state !== ScanSessionState.STOPPED &&
      current.state !== ScanSessionState.CANCELLED
    ) {
      scanSimulationService.stop(sessionIdRef.current);
    }
    sessionIdRef.current = null;
  };

  const handleProcessQrPayload = (rawPayload: string) => {
    if (sessionIdRef.current && rawPayload.trim()) {
      const current = scanSimulationService.getSession(sessionIdRef.current);
      if (current && current.state === ScanSessionState.SCANNING) {
        scanSimulationService.injectScanEvent({
          sessionId: sessionIdRef.current,
          rawValue: rawPayload.trim(),
        });
      }
    }

    const parsed = parseAndValidateEpcQrSearchPayload(rawPayload);
    if (!parsed.valid || !parsed.epcCode) {
      setErrorMessage(parsed.errorMessage ?? EPC_QR_INVALID_MESSAGE);
      return;
    }

    setErrorMessage(null);
    stopSession();
    onValidEpcScanned(parsed.epcCode);
    onClose();
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleProcessQrPayload(manualInput);
  };

  // Deduplicate candidate list for compact quick-test buttons (max 6)
  const uniqueCandidates: EpcQrSearchCandidate[] = [];
  const seen = new Set<string>();
  for (const rawCand of candidates) {
    const c: EpcQrSearchCandidate =
      typeof rawCand === 'string' ? { epcCode: rawCand } : rawCand;
    const key = c.epcCode.trim().toUpperCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    uniqueCandidates.push(c);
    if (uniqueCandidates.length >= 6) break;
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-[16px]"
      role="dialog"
      aria-modal="true"
      aria-label="Quét QR tìm EPC"
      data-qr-intent={EPC_QR_SEARCH_INTENT}
      data-ux-authority="HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] max-h-[90vh] bg-[#F9FAFB] rounded-t-[18px] sm:rounded-[18px] overflow-hidden flex flex-col shadow-2xl"
      >
        {/* Header */}
        <header className="bg-white border-b border-[#E5E7EB] px-[16px] py-[12px] flex items-center justify-between gap-[10px] shrink-0">
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold text-[#101828] leading-[20px]">
              Quét QR tìm EPC
            </h3>
            <p className="text-[11px] text-[#4A5565] truncate">
              Chỉ dùng để lọc danh sách hiện tại (chỉ đọc)
              {contextLabel ? ` · ${contextLabel}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Hủy quét QR tìm EPC"
            className="w-[36px] h-[36px] rounded-[8px] border border-[#E5E7EB] bg-white text-[#4A5565] hover:bg-[#F3F4F6] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </header>

        {/* Body */}
        <div className="overflow-y-auto p-[16px] space-y-[14px]">
          {/* Camera Preview or Honest Permission-Denied Fallback */}
          {cameraDenied ? (
            <div className="rounded-[12px] border border-[#FCD34D] bg-[#FFFBEB] p-[16px] text-center space-y-[10px]">
              <div className="w-[44px] h-[44px] rounded-full bg-[#FEF3C7] text-[#B45309] mx-auto flex items-center justify-center">
                <CameraOff className="w-[22px] h-[22px]" />
              </div>
              <p className="text-[13px] font-semibold text-[#92400E]">
                Không thể truy cập Camera
              </p>
              <p className="text-[12px] text-[#78350F] leading-[18px]">
                Quyền Camera đang bị từ chối hoặc thiết bị không hỗ trợ camera
                trực tiếp. Bạn có thể nhập mã EPC thủ công bên dưới hoặc quay
                lại tìm kiếm bằng văn bản.
              </p>
              <div className="flex items-center justify-center gap-[8px]">
                <button
                  type="button"
                  onClick={() => setCameraDenied(false)}
                  className="h-[36px] px-[12px] rounded-[8px] border border-[#F59E0B] bg-white text-[#B45309] text-[12px] font-semibold cursor-pointer"
                >
                  Thử mở lại Camera
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-[36px] px-[12px] rounded-[8px] bg-[#155DFC] text-white text-[12px] font-semibold cursor-pointer"
                >
                  Về tìm kiếm thủ công
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-[12px] bg-[#111827] p-[18px] flex flex-col items-center justify-center text-center">
              <div className="w-[176px] h-[176px] rounded-[10px] border border-[#10B981]/60 bg-[#0A0A0A] relative flex items-center justify-center">
                <span className="absolute -top-[2px] -left-[2px] w-[22px] h-[22px] border-t-[3px] border-l-[3px] border-[#10B981] rounded-tl-[4px]" />
                <span className="absolute -top-[2px] -right-[2px] w-[22px] h-[22px] border-t-[3px] border-r-[3px] border-[#10B981] rounded-tr-[4px]" />
                <span className="absolute -bottom-[2px] -left-[2px] w-[22px] h-[22px] border-b-[3px] border-l-[3px] border-[#10B981] rounded-bl-[4px]" />
                <span className="absolute -bottom-[2px] -right-[2px] w-[22px] h-[22px] border-b-[3px] border-r-[3px] border-[#10B981] rounded-br-[4px]" />
                <QrCode
                  className="w-[46px] h-[46px] text-[#10B981]/55"
                  strokeWidth={1.5}
                />
              </div>
              <p className="mt-[10px] text-[12px] text-[#D1D5DB]">
                Hướng camera vào mã QR EPC để tìm nhanh trong danh sách
              </p>
              <p className="mt-[4px] text-[11px] text-[#9CA3AF]">
                (Chế độ mô phỏng Prototype — không kích hoạt ghi nhận RFID)
              </p>
            </div>
          )}

          {/* Invalid QR Payload Error Banner */}
          {errorMessage && (
            <div
              role="alert"
              className="rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-[12px] py-[10px] flex items-start gap-[8px] text-[#B91C1C]"
            >
              <AlertCircle className="w-[16px] h-[16px] shrink-0 mt-[2px]" />
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-semibold leading-[17px]">
                  {errorMessage}
                </p>
                <button
                  type="button"
                  onClick={() => setErrorMessage(null)}
                  className="mt-[4px] text-[11px] font-semibold underline cursor-pointer"
                >
                  Quét lại
                </button>
              </div>
            </div>
          )}

          {/* Manual EPC Entry Fallback */}
          <form
            onSubmit={handleManualSubmit}
            className="rounded-[10px] border border-[#E5E7EB] bg-white p-[12px] space-y-[8px]"
          >
            <div className="flex items-center gap-[6px] text-[12px] font-semibold text-[#101828]">
              <Keyboard className="w-[14px] h-[14px] text-[#155DFC]" />
              <span>Nhập mã QR EPC trực tiếp</span>
            </div>
            <div className="flex items-center gap-[8px]">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="VD: EPC-3034... hoặc EPC-001"
                aria-label="Nhập mã QR EPC để tìm"
                className="flex-1 min-w-0 h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DB] text-[12px] font-mono text-[#101828] focus:outline-none focus:border-[#155DFC]"
              />
              <button
                type="submit"
                className="h-[38px] px-[14px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[12px] font-semibold shrink-0 cursor-pointer"
              >
                Tìm
              </button>
            </div>
          </form>

          {/* Prototype QR Simulation Controls */}
          <div className="rounded-[10px] border border-[#E5E7EB] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setSimPanelOpen((prev) => !prev)}
              className="w-full min-h-[40px] px-[12px] py-[8px] flex items-center justify-between text-left text-[12px] font-semibold text-[#364153] hover:bg-[#F9FAFB] cursor-pointer"
            >
              <span>Mô phỏng quét QR tìm EPC (Prototype)</span>
              {simPanelOpen ? (
                <ChevronUp className="w-[15px] h-[15px]" />
              ) : (
                <ChevronDown className="w-[15px] h-[15px]" />
              )}
            </button>

            {simPanelOpen && (
              <div className="px-[12px] pb-[12px] pt-[8px] border-t border-[#F3F4F6] space-y-[10px]">
                {uniqueCandidates.length > 0 && (
                  <div className="space-y-[6px]">
                    <p className="text-[11px] font-medium text-[#4A5565]">
                      Quét nhanh EPC trong ngữ cảnh hiện tại:
                    </p>
                    <div className="grid grid-cols-1 gap-[6px]">
                      {uniqueCandidates.map((cand) => (
                        <button
                          key={cand.epcCode}
                          type="button"
                          onClick={() => handleProcessQrPayload(cand.epcCode)}
                          className="min-h-[36px] px-[10px] py-[6px] rounded-[8px] border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-[12px] font-mono font-medium flex items-center justify-between gap-[8px] text-left cursor-pointer"
                        >
                          <span className="truncate">{cand.epcCode}</span>
                          {cand.tabLabel && (
                            <span className="text-[10px] font-sans font-semibold px-[6px] py-[2px] rounded-full bg-white text-[#155DFC] shrink-0">
                              {cand.tabLabel}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-[6px]">
                  <p className="text-[11px] font-medium text-[#4A5565]">
                    Kiểm thử mã QR đặc biệt / không hợp lệ:
                  </p>
                  <div className="grid grid-cols-2 gap-[6px]">
                    <button
                      type="button"
                      onClick={() => handleProcessQrPayload('EPC-NOT-IN-LIST-999')}
                      className="min-h-[34px] px-[8px] py-[5px] rounded-[8px] border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[11px] font-medium cursor-pointer truncate"
                    >
                      EPC không có trong DS
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleProcessQrPayload('QR-LOC-A-R1-S1-B1')
                      }
                      className="min-h-[34px] px-[8px] py-[5px] rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-[11px] font-medium cursor-pointer truncate"
                    >
                      QR Vị trí (Từ chối)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleProcessQrPayload('https://hmk.vn/epc/123')
                      }
                      className="min-h-[34px] px-[8px] py-[5px] rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-[11px] font-medium cursor-pointer truncate"
                    >
                      QR URL (Từ chối)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleProcessQrPayload('SKU-GK-001')}
                      className="min-h-[34px] px-[8px] py-[5px] rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-[11px] font-medium cursor-pointer truncate"
                    >
                      QR SKU (Từ chối)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCameraDenied((prev) => !prev)}
                      className="col-span-2 min-h-[34px] px-[8px] py-[5px] rounded-[8px] border border-[#FCD34D] bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#92400E] text-[11px] font-medium cursor-pointer"
                    >
                      {cameraDenied
                        ? 'Khôi phục quyền Camera mô phỏng'
                        : 'Mô phỏng từ chối quyền Camera'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Cancel */}
        <footer className="bg-white border-t border-[#E5E7EB] px-[16px] py-[10px] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-[42px] rounded-[10px] border border-[#D1D5DB] bg-white text-[13px] font-semibold text-[#364153] active:bg-[#F3F4F6] cursor-pointer"
          >
            Hủy
          </button>
        </footer>
      </div>
    </div>
  );
};
