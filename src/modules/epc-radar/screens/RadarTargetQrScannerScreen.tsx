import { AlertCircle, ChevronDown, ChevronUp, QrCode } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { RadarDeviceCapability } from '../../../domain/models/epcRadar';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import { P4_ROUTE_PATHS } from '../p4Routes';
import {
  pickRadarDemoCandidates,
  resolveQrPayloadForRadarTarget,
} from '../services/radarTargetResolver';
import { useEpcRadar } from '../state/EpcRadarContext';

/**
 * P4 Target EPC QR Scanner Screen (Sections XI & XII — Node 477:9).
 * - Uses shared ScanSimulationService (ScannerMode.QR, moduleId: 'P4').
 * - Resolves EPC identity strictly from shared EPC master dataset (never calls P3 location QR validation).
 * - Normalizes copied P3 helper copy to "Hướng camera vào QR code EPC đích".
 * - On valid EPC: stops QR session, returns to Setup, auto-fills Chọn EPC đích, shows toast, and does NOT auto-start Radar.
 */
export const RadarTargetQrScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const { dataset, deviceCapability, applyQrResolution } = useEpcRadar();

  const [malformedError, setMalformedError] = useState<string | null>(null);
  const [demoPanelOpen, setDemoPanelOpen] = useState(true);
  const [manualQrInput, setManualQrInput] = useState('');

  const sessionIdRef = useRef<string | null>(null);

  const demoCandidates = useMemo(
    () => pickRadarDemoCandidates(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  // Redirect to Setup if device becomes unsupported
  useEffect(() => {
    if (deviceCapability === RadarDeviceCapability.RADAR_UNSUPPORTED) {
      onNavigate(P4_ROUTE_PATHS.SETUP);
    }
  }, [deviceCapability, onNavigate]);

  // Initialize shared QR scan session cleanly
  useEffect(() => {
    const session = scanSimulationService.createSession({
      moduleId: 'P4',
      mode: ScannerMode.QR,
      warehouseId: activeWarehouse.id,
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
  }, [activeWarehouse.id]);

  const stopQrSession = () => {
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

  const processQrPayload = (rawPayload: string) => {
    if (sessionIdRef.current && rawPayload.trim()) {
      const current = scanSimulationService.getSession(sessionIdRef.current);
      if (current && current.state === ScanSessionState.SCANNING) {
        scanSimulationService.injectScanEvent({
          sessionId: sessionIdRef.current,
          rawValue: rawPayload.trim(),
        });
      }
    }

    const result = resolveQrPayloadForRadarTarget(dataset, rawPayload);

    if (result.status === 'MALFORMED_QR') {
      setMalformedError(
        result.message ?? 'Mã QR không hợp lệ. Vui lòng thử lại.'
      );
      return;
    }

    // Both VALID and UNKNOWN_EPC stop the QR session and return to Setup
    // (VALID auto-fills + toast; UNKNOWN_EPC surfaces inline TH1 blocking error)
    setMalformedError(null);
    stopQrSession();
    applyQrResolution(result);
    onNavigate(P4_ROUTE_PATHS.SETUP);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    processQrPayload(manualQrInput);
  };

  return (
    <MobileAppShell screenId="P4-QR-SCANNER" sourceNodeId="477:9">
      <AppHeader
        title="Quét EPC Đích"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại chọn EPC đích"
        sourceReference="477:9"
      />

      <main className="flex-1 bg-[#F9FAFB] flex flex-col">
        {/* Status Section */}
        <section className="px-[16px] pt-[16px] pb-[12px] space-y-[8px]">
          <h2 className="text-[14px] leading-[20px] font-semibold text-[#101828]">
            Trạng thái quét
          </h2>
          <div className="min-h-[42px] px-[14px] py-[8px] rounded-[8px] border border-[#E5E7EB] bg-white flex items-center gap-[8px]">
            <span
              className="w-[8px] h-[8px] rounded-full bg-[#059669] shrink-0"
              aria-hidden="true"
            />
            <span className="text-[14px] leading-[20px] font-medium text-[#059669]">
              Sẵn sàng quét
            </span>
          </div>
        </section>

        {/* Camera Simulation Area (Node 477:9) */}
        <section className="px-[16px] py-[18px] bg-[#E5E7EB] flex flex-col items-center justify-center">
          <div className="w-full max-w-[324px] aspect-square rounded-[10px] bg-[#0A0A0A] p-[28px] flex items-center justify-center relative">
            <div className="w-full h-full border border-[#10B981]/65 relative flex items-center justify-center">
              <span className="absolute -top-[2px] -left-[2px] w-[28px] h-[28px] border-t-[4px] border-l-[4px] border-[#10B981] rounded-tl-[4px]" />
              <span className="absolute -top-[2px] -right-[2px] w-[28px] h-[28px] border-t-[4px] border-r-[4px] border-[#10B981] rounded-tr-[4px]" />
              <span className="absolute -bottom-[2px] -left-[2px] w-[28px] h-[28px] border-b-[4px] border-l-[4px] border-[#10B981] rounded-bl-[4px]" />
              <span className="absolute -bottom-[2px] -right-[2px] w-[28px] h-[28px] border-b-[4px] border-r-[4px] border-[#10B981] rounded-br-[4px]" />

              <QrCode
                size={46}
                strokeWidth={1.5}
                className="text-[#10B981]/45"
                aria-hidden="true"
              />
            </div>
          </div>

          <p className="mt-[12px] text-[13px] leading-[18px] text-[#364153] text-center">
            Hướng camera vào QR code EPC đích
          </p>
        </section>

        {/* Inline Malformed QR Feedback (allows retry without domain mutation) */}
        {malformedError && (
          <div
            role="alert"
            className="mx-[16px] mt-[12px] rounded-[8px] border border-[#FFC9C9] bg-[#FEF2F2] px-[12px] py-[10px] flex items-start gap-[8px] text-[#9F0712]"
          >
            <AlertCircle
              size={16}
              className="shrink-0 mt-[2px]"
              aria-hidden="true"
            />
            <div className="flex-1 min-w-0">
              <p className="text-[13px] leading-[18px] font-medium">
                {malformedError}
              </p>
              <button
                type="button"
                onClick={() => setMalformedError(null)}
                className="mt-[4px] text-[12px] font-semibold underline cursor-pointer"
              >
                Thử quét lại
              </button>
            </div>
          </div>
        )}

        {/* Compact Prototype QR Controls (Section XI) */}
        <section className="px-[16px] py-[14px]">
          <div className="rounded-[10px] border border-[#E5E7EB] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setDemoPanelOpen((prev) => !prev)}
              className="w-full min-h-[44px] px-[14px] py-[10px] flex items-center justify-between text-left text-[13px] font-semibold text-[#364153] hover:bg-[#F9FAFB] cursor-pointer"
            >
              <span>Mô phỏng quét QR EPC đích (Prototype)</span>
              {demoPanelOpen ? (
                <ChevronUp size={16} aria-hidden="true" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" />
              )}
            </button>

            {demoPanelOpen && (
              <div className="px-[14px] pb-[14px] pt-[6px] border-t border-[#F3F4F6] space-y-[10px]">
                <div className="grid grid-cols-2 gap-[8px]">
                  {demoCandidates.activeInWarehouse && (
                    <button
                      type="button"
                      onClick={() =>
                        processQrPayload(
                          demoCandidates.activeInWarehouse!.epcCode
                        )
                      }
                      className="min-h-[40px] px-[10px] py-[6px] rounded-[8px] bg-[#00A63E] hover:bg-[#008236] text-white text-[12px] font-semibold cursor-pointer truncate"
                    >
                      QR hợp lệ: {demoCandidates.activeInWarehouse.epcCode}
                    </button>
                  )}

                  {(demoCandidates.soldEpc ??
                    demoCandidates.wrongWarehouseEpc) && (
                    <button
                      type="button"
                      onClick={() =>
                        processQrPayload(
                          (demoCandidates.soldEpc ??
                            demoCandidates.wrongWarehouseEpc)!.epcCode
                        )
                      }
                      className="min-h-[40px] px-[10px] py-[6px] rounded-[8px] border border-[#FFF085] bg-[#FEFCE8] hover:bg-[#FEF9C2] text-[#894B00] text-[12px] font-semibold cursor-pointer truncate"
                    >
                      QR cảnh báo:{' '}
                      {
                        (demoCandidates.soldEpc ??
                          demoCandidates.wrongWarehouseEpc)!.epcCode
                      }
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => processQrPayload(demoCandidates.unknownCode)}
                    className="min-h-[40px] px-[10px] py-[6px] rounded-[8px] border border-[#FFC9C9] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#9F0712] text-[12px] font-semibold cursor-pointer"
                  >
                    QR EPC không tồn tại
                  </button>

                  <button
                    type="button"
                    onClick={() => processQrPayload('MALFORMED QR ###')}
                    className="min-h-[40px] px-[10px] py-[6px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[12px] font-semibold cursor-pointer"
                  >
                    QR sai định dạng
                  </button>
                </div>

                <form
                  onSubmit={handleManualSubmit}
                  className="flex items-center gap-[8px]"
                >
                  <input
                    type="text"
                    value={manualQrInput}
                    onChange={(e) => setManualQrInput(e.target.value)}
                    placeholder="Nhập giá trị QR EPC (vd: EPC-0008)"
                    className="flex-1 min-w-0 h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[12px] text-[#101828]"
                  />
                  <button
                    type="submit"
                    className="h-[38px] px-[14px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[12px] font-semibold shrink-0 cursor-pointer"
                  >
                    Quét
                  </button>
                </form>
              </div>
            )}
          </div>
        </section>
      </main>
    </MobileAppShell>
  );
};
