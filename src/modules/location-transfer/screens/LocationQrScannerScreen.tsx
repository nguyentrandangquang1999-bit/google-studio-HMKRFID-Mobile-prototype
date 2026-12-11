import { ChevronDown, ChevronUp, QrCode } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { ResolvedLocationHierarchy } from '../../../domain/models/locationTransfer';
import { ScannerMode } from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import {
  LocationQrFailureDialog,
  LocationQrSuccessDialog,
} from '../components/LocationDialogs';
import { P3_ROUTE_PATHS } from '../p3Routes';
import {
  getSelectableLeafBinsForWarehouse,
  validateQrCodeForDestination,
} from '../services/locationHierarchyService';
import { useLocationTransfer } from '../state/LocationTransferContext';

/**
 * P3 QR Location Scanner Screen (Sections XIII–XVI — Nodes 2458:3165, 2458:3192, 2458:3221, 2458:3233).
 * - Uses shared ScanSimulationService (ScannerMode.QR).
 * - Renders neutral scanner viewport with black square + thin green frame + 4 green corner guides (no fake camera stock image).
 * - Validates QR against live shared Location entities; opens Success or Failure dialog without prematurely mutating destination.
 */
export const LocationQrScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const { dataset, applyConfirmedQrDestination } = useLocationTransfer();

  const [pendingSuccess, setPendingSuccess] =
    useState<ResolvedLocationHierarchy | null>(null);
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [demoPanelOpen, setDemoPanelOpen] = useState(true);
  const [manualQrInput, setManualQrInput] = useState('');
  const [selectedValidBinId, setSelectedValidBinId] = useState<string>('');

  const sessionIdRef = useRef<string | null>(null);

  const selectableBins = useMemo(
    () => getSelectableLeafBinsForWarehouse(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  // Pick a default target bin (prefer Phòng 3 > Kệ 2 > Ô 2.1 to match Figma demo)
  useEffect(() => {
    if (selectableBins.length === 0) return;
    if (
      selectedValidBinId &&
      selectableBins.some((b) => b.location.id === selectedValidBinId)
    ) {
      return;
    }
    const preferred =
      selectableBins.find((b) => b.location.id.endsWith('R3-S2-B1')) ??
      selectableBins[0];
    setSelectedValidBinId(preferred.location.id);
  }, [selectableBins, selectedValidBinId]);

  const otherWarehouseQr = useMemo(() => {
    const otherBin = dataset.locations.find(
      (loc) =>
        loc.warehouseId !== activeWarehouse.id &&
        loc.locationType === 'BIN' &&
        Boolean(loc.qrCode)
    );
    return otherBin?.qrCode ?? 'QR-LOC-B-R3-S2-B1';
  }, [dataset.locations, activeWarehouse.id]);

  // Initialize shared QR scan session cleanly
  useEffect(() => {
    const session = scanSimulationService.createSession({
      moduleId: 'P3',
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
          current.state !== 'STOPPED' &&
          current.state !== 'CANCELLED'
        ) {
          scanSimulationService.cancel(sessionIdRef.current);
        }
        sessionIdRef.current = null;
      }
    };
  }, [activeWarehouse.id, retryCount]);

  const processScannedQr = (
    rawQrCode: string,
    controlledFailureReason?: string | null
  ) => {
    if (sessionIdRef.current) {
      const current = scanSimulationService.getSession(sessionIdRef.current);
      if (current && current.state === 'SCANNING' && rawQrCode.trim()) {
        scanSimulationService.injectScanEvent({
          sessionId: sessionIdRef.current,
          rawValue: rawQrCode.trim(),
        });
      }
    }

    const validation = validateQrCodeForDestination(
      dataset,
      rawQrCode,
      activeWarehouse.id,
      { controlledFailureReason }
    );

    if (validation.valid && validation.hierarchy) {
      if (sessionIdRef.current) {
        const current = scanSimulationService.getSession(sessionIdRef.current);
        if (
          current &&
          current.state !== 'STOPPED' &&
          current.state !== 'CANCELLED'
        ) {
          scanSimulationService.stop(sessionIdRef.current);
        }
      }
      setFailureReason(null);
      setPendingSuccess(validation.hierarchy);
    } else {
      setPendingSuccess(null);
      setFailureReason(validation.errorMessage ?? 'QR không hợp lệ.');
    }
  };

  const handleSimulateValidQr = () => {
    const target =
      selectableBins.find((b) => b.location.id === selectedValidBinId) ??
      selectableBins[0];
    if (!target) return;
    processScannedQr(target.location.qrCode ?? target.location.id);
  };

  const handleConfirmSuccess = () => {
    if (!pendingSuccess) return;
    applyConfirmedQrDestination(pendingSuccess);
    setPendingSuccess(null);
    onNavigate(P3_ROUTE_PATHS.SETUP);
  };

  const handleRetryAfterFailure = () => {
    setFailureReason(null);
    setRetryCount((c) => c + 1);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    processScannedQr(manualQrInput);
  };

  const sourceNodeId = retryCount > 0 ? '2458:3192' : '2458:3165';

  return (
    <MobileAppShell screenId="P3-QR-SCANNER" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Quét Vị Trí Đích"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại chọn vị trí đích"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] flex flex-col">
        {/* Status Area */}
        <section className="px-[16px] pt-[16px] pb-[12px] space-y-[8px]">
          <h2 className="text-[14px] font-semibold text-[#101828]">
            Trạng thái quét
          </h2>
          <div className="min-h-[42px] px-[14px] py-[8px] rounded-[8px] border border-[#E5E7EB] bg-white flex items-center gap-[8px]">
            <span
              className="w-[8px] h-[8px] rounded-full bg-[#00A63E] shrink-0"
              aria-hidden="true"
            />
            <span className="text-[14px] font-medium text-[#00A63E]">
              Sẵn sàng quét
            </span>
          </div>
        </section>

        {/* Scanner Viewport — Centered black square with thin green frame and 4 green corner guides */}
        <section className="px-[16px] py-[16px] bg-[#E5E7EB]/60 flex flex-col items-center justify-center">
          <div className="w-full max-w-[324px] aspect-square rounded-[12px] bg-[#0A0A0A] p-[28px] flex items-center justify-center relative">
            <div className="w-full h-full border border-[#00A63E]/60 relative flex flex-col items-center justify-center">
              {/* Four Green Corner Guides */}
              <span className="absolute -top-[2px] -left-[2px] w-[28px] h-[28px] border-t-[4px] border-l-[4px] border-[#00A63E] rounded-tl-[4px]" />
              <span className="absolute -top-[2px] -right-[2px] w-[28px] h-[28px] border-t-[4px] border-r-[4px] border-[#00A63E] rounded-tr-[4px]" />
              <span className="absolute -bottom-[2px] -left-[2px] w-[28px] h-[28px] border-b-[4px] border-l-[4px] border-[#00A63E] rounded-bl-[4px]" />
              <span className="absolute -bottom-[2px] -right-[2px] w-[28px] h-[28px] border-b-[4px] border-r-[4px] border-[#00A63E] rounded-br-[4px]" />

              <QrCode
                size={44}
                strokeWidth={1.5}
                className="text-[#00A63E]/40"
                aria-hidden="true"
              />
            </div>
          </div>

          <p className="mt-[12px] text-[12px] leading-[18px] text-[#4A5565] text-center">
            Hướng camera vào QR code vị trí đích
          </p>
        </section>

        {/* Compact Secondary Prototype QR Simulator Controls (Section XIII) */}
        <section className="px-[16px] py-[14px]">
          <div className="rounded-[12px] border border-[#E5E7EB] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setDemoPanelOpen((prev) => !prev)}
              className="w-full px-[12px] py-[10px] flex items-center justify-between text-left text-[13px] font-semibold text-[#364153] hover:bg-[#F9FAFB] cursor-pointer"
            >
              <span>Mô phỏng quét QR vị trí (Prototype)</span>
              {demoPanelOpen ? (
                <ChevronUp size={16} aria-hidden="true" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" />
              )}
            </button>

            {demoPanelOpen && (
              <div className="px-[12px] pb-[12px] pt-[4px] border-t border-[#F3F4F6] space-y-[10px]">
                <div className="space-y-[6px]">
                  <label
                    htmlFor="p3-qr-valid-bin-select"
                    className="block text-[12px] font-medium text-[#4A5565]"
                  >
                    Chọn ô hợp lệ ({activeWarehouse.name}):
                  </label>
                  <select
                    id="p3-qr-valid-bin-select"
                    value={selectedValidBinId}
                    onChange={(e) => setSelectedValidBinId(e.target.value)}
                    className="w-full h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828]"
                  >
                    {selectableBins.map((b) => (
                      <option key={b.location.id} value={b.location.id}>
                        {b.hierarchy.fullPath} ({b.location.qrCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-[8px]">
                  <button
                    type="button"
                    onClick={handleSimulateValidQr}
                    className="min-h-[38px] px-[10px] py-[6px] rounded-[8px] bg-[#00A63E] hover:bg-[#008236] text-white text-[12px] font-semibold cursor-pointer"
                  >
                    QR hợp lệ
                  </button>
                  <button
                    type="button"
                    onClick={() => processScannedQr('QR-INVALID-999')}
                    className="min-h-[38px] px-[10px] py-[6px] rounded-[8px] border border-[#FFC9C9] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#E7000B] text-[12px] font-semibold cursor-pointer"
                  >
                    QR không hợp lệ
                  </button>
                  <button
                    type="button"
                    onClick={() => processScannedQr(otherWarehouseQr)}
                    className="min-h-[38px] px-[10px] py-[6px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[12px] font-semibold cursor-pointer"
                  >
                    QR sai kho
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      processScannedQr('QR-SIM-RACE', 'Race Condition')
                    }
                    className="min-h-[38px] px-[10px] py-[6px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#364153] text-[12px] font-semibold cursor-pointer"
                  >
                    Lỗi Race Condition
                  </button>
                </div>

                <form
                  onSubmit={handleManualSubmit}
                  className="flex items-center gap-[6px] pt-[2px]"
                >
                  <input
                    type="text"
                    value={manualQrInput}
                    onChange={(e) => setManualQrInput(e.target.value)}
                    placeholder="Nhập mã QR thủ công (vd: QR-LOC-A-R3-S2-B1)"
                    className="flex-1 min-w-0 h-[36px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[12px] text-[#101828]"
                  />
                  <button
                    type="submit"
                    className="h-[36px] px-[12px] rounded-[8px] bg-[#155DFC] text-white text-[12px] font-semibold shrink-0 cursor-pointer"
                  >
                    Quét
                  </button>
                </form>
              </div>
            )}
          </div>
        </section>
      </main>

      <LocationQrSuccessDialog
        open={Boolean(pendingSuccess)}
        fullPath={pendingSuccess?.fullPath ?? ''}
        onConfirm={handleConfirmSuccess}
      />

      <LocationQrFailureDialog
        open={Boolean(failureReason)}
        reason={failureReason ?? ''}
        onBack={handleRetryAfterFailure}
      />
    </MobileAppShell>
  );
};
