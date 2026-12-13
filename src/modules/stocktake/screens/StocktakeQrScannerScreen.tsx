import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  QrCode,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { ResolvedLocationHierarchy } from '../../../domain/models/locationTransfer';
import { LocationType } from '../../../domain/models/types';
import {
  getSelectableLeafBinsForWarehouse,
  validateQrCodeForDestination,
} from '../../location-transfer/services/locationHierarchyService';
import { P5_ROUTE_PATHS } from '../p5Routes';
import { useStocktake } from '../state/StocktakeContext';

interface QrToastState {
  kind: 'SUCCESS' | 'ERROR';
  message: string;
}

/**
 * Stocktake QR Location Scanner Screen (Section XVI — Sources 2459:341, 2459:392, 2459:398).
 * - Records exactly 01 valid location candidate per scan attempt.
 * - Does not add to setup list until user taps "Lưu kết quả".
 * - Keeps prior valid candidate intact if an unrelated scan capture fails.
 */
export const StocktakeQrScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const { dataset, addCreateLocationId, showToast } = useStocktake();

  const [scannedCandidate, setScannedCandidate] =
    useState<ResolvedLocationHierarchy | null>(null);
  const [qrToast, setQrToast] = useState<QrToastState | null>(null);
  const [simPanelOpen, setSimPanelOpen] = useState(true);
  const [manualQrInput, setManualQrInput] = useState('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const validWarehouseBins = useMemo(
    () => getSelectableLeafBinsForWarehouse(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  const foreignWarehouseBin = useMemo(
    () =>
      dataset.locations.find(
        (l) =>
          l.warehouseId !== activeWarehouse.id &&
          l.locationType === LocationType.BIN &&
          l.active !== false
      ),
    [dataset.locations, activeWarehouse.id]
  );

  const nonLeafRoom = useMemo(
    () =>
      dataset.locations.find(
        (l) =>
          l.warehouseId === activeWarehouse.id &&
          l.locationType === LocationType.ROOM
      ),
    [dataset.locations, activeWarehouse.id]
  );

  const showQrToast = (toast: QrToastState) => {
    setQrToast(toast);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setQrToast(null);
    }, 3000);
  };

  const handleQrCapture = (
    rawQrCode: string,
    controlledFailureReason?: string
  ) => {
    const result = validateQrCodeForDestination(
      dataset,
      rawQrCode,
      activeWarehouse.id,
      { controlledFailureReason }
    );

    if (result.valid && result.hierarchy) {
      setScannedCandidate(result.hierarchy);
      showQrToast({
        kind: 'SUCCESS',
        message: result.hierarchy.fullPath,
      });
    } else {
      // Do NOT clear an earlier valid candidate on an unrelated failure
      showQrToast({
        kind: 'ERROR',
        message: result.errorMessage ?? 'Scan Thất bại! QR không hợp lệ.',
      });
    }
  };

  const handleManualQrSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualQrInput.trim()) return;
    handleQrCapture(manualQrInput.trim());
    setManualQrInput('');
  };

  const handleSaveResult = () => {
    if (!scannedCandidate) return;
    const res = addCreateLocationId(scannedCandidate.binId);
    if (!res.added && res.duplicate) {
      showToast('Vị trí đã có trong danh sách cần kiểm.');
    } else if (!res.added) {
      showToast(res.errorMessage ?? 'Không thể lưu vị trí đã quét.');
      return;
    }
    onNavigate(P5_ROUTE_PATHS.CREATE);
  };

  return (
    <MobileAppShell screenId="P5-QR-SCANNER" sourceNodeId="2459:341">
      <AppHeader
        title="Quét Vị Trí Kiểm kê"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại tạo phiếu kiểm"
        sourceReference="2459:341"
      />

      {/* Floating Success / Error Toast (2459:392 & 2459:398) */}
      {qrToast && (
        <div
          role="status"
          data-source-node-id={qrToast.kind === 'SUCCESS' ? '2459:392' : '2459:398'}
          className="fixed top-[72px] left-1/2 -translate-x-1/2 z-50 w-[calc(100%-32px)] max-w-[408px]"
        >
          <div
            className={`rounded-[10px] px-[14px] py-[12px] shadow-lg flex items-center gap-[10px] border ${
              qrToast.kind === 'SUCCESS'
                ? 'bg-[#DCFCE7] border-[#B9F8CF] text-[#016630]'
                : 'bg-[#FEF2F2] border-[#FFC9C9] text-[#C10007]'
            }`}
          >
            {qrToast.kind === 'SUCCESS' ? (
              <CheckCircle2
                size={18}
                className="shrink-0 text-[#00A63E]"
                aria-hidden="true"
              />
            ) : (
              <AlertCircle
                size={18}
                className="shrink-0 text-[#C10007]"
                aria-hidden="true"
              />
            )}
            <span className="text-[13px] font-semibold leading-[18px] break-words">
              {qrToast.message}
            </span>
          </div>
        </div>
      )}

      <main className="flex-1 bg-[#F9FAFB] pb-[96px]">
        {/* Trạng thái quét */}
        <section className="px-[16px] pt-[14px] pb-[12px] bg-white border-b border-[#E5E7EB] space-y-[8px]">
          <h2 className="text-[14px] font-semibold text-[#101828]">
            Trạng thái quét
          </h2>
          <div className="min-h-[42px] px-[14px] py-[8px] rounded-[8px] border border-[#E5E7EB] bg-white flex items-center gap-[8px]">
            <Loader2
              size={16}
              className="text-[#155DFC] animate-spin shrink-0"
              aria-hidden="true"
            />
            <span className="text-[14px] font-medium text-[#155DFC]">
              Đang quét...
            </span>
          </div>
        </section>

        {/* Camera Simulation Viewport */}
        <section className="bg-[#E5E7EB] px-[16px] py-[20px] flex flex-col items-center">
          <div className="relative w-full max-w-[324px] aspect-square rounded-[14px] bg-[#0A0A0A] flex flex-col items-center justify-center p-[24px] overflow-hidden">
            {/* Green targeting frame */}
            <div className="relative w-[78%] h-[78%] border border-[#00A63E]/60 rounded-[6px] flex items-center justify-center">
              <span className="absolute -top-[2px] -left-[2px] w-[22px] h-[22px] border-t-[3px] border-l-[3px] border-[#00C950] rounded-tl-[4px]" />
              <span className="absolute -top-[2px] -right-[2px] w-[22px] h-[22px] border-t-[3px] border-r-[3px] border-[#00C950] rounded-tr-[4px]" />
              <span className="absolute -bottom-[2px] -left-[2px] w-[22px] h-[22px] border-b-[3px] border-l-[3px] border-[#00C950] rounded-bl-[4px]" />
              <span className="absolute -bottom-[2px] -right-[2px] w-[22px] h-[22px] border-b-[3px] border-r-[3px] border-[#00C950] rounded-br-[4px]" />
              <QrCode
                size={64}
                strokeWidth={1.3}
                className="text-white/25"
                aria-hidden="true"
              />
            </div>

            <p className="mt-[14px] text-[12px] text-white/80 text-center">
              Hướng camera vào QR code vị trí đích
            </p>
          </div>
        </section>

        {/* Prototype QR Simulation Controls */}
        <section className="px-[16px] pt-[14px]">
          <div className="rounded-[12px] border border-[#E5E7EB] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setSimPanelOpen((prev) => !prev)}
              className="w-full px-[14px] py-[10px] flex items-center justify-between text-left text-[12px] font-semibold text-[#4A5565] hover:bg-[#F9FAFB] cursor-pointer"
            >
              <span>Mô phỏng quét QR vị trí ({activeWarehouse.name})</span>
              {simPanelOpen ? (
                <ChevronUp size={16} aria-hidden="true" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" />
              )}
            </button>

            {simPanelOpen && (
              <div className="px-[14px] pb-[14px] pt-[8px] border-t border-[#F3F4F6] space-y-[10px]">
                <div className="flex flex-wrap gap-[6px]">
                  {validWarehouseBins.map(({ location, hierarchy }) => (
                    <button
                      key={location.id}
                      type="button"
                      onClick={() =>
                        handleQrCapture(location.qrCode ?? location.id)
                      }
                      className="px-[10px] py-[6px] rounded-[8px] border border-[#BEDBFF] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[12px] font-medium text-[#1447E6] cursor-pointer"
                    >
                      {hierarchy.roomName} › {hierarchy.shelfName} ›{' '}
                      {hierarchy.binName}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-[6px]">
                  {foreignWarehouseBin && (
                    <button
                      type="button"
                      onClick={() =>
                        handleQrCapture(
                          foreignWarehouseBin.qrCode ?? foreignWarehouseBin.id
                        )
                      }
                      className="px-[10px] py-[6px] rounded-[8px] border border-[#FFC9C9] bg-[#FEF2F2] text-[12px] font-medium text-[#C10007] cursor-pointer"
                    >
                      Lỗi: Vị trí kho khác
                    </button>
                  )}
                  {nonLeafRoom && (
                    <button
                      type="button"
                      onClick={() =>
                        handleQrCapture(nonLeafRoom.qrCode ?? nonLeafRoom.id)
                      }
                      className="px-[10px] py-[6px] rounded-[8px] border border-[#FFC9C9] bg-[#FEF2F2] text-[12px] font-medium text-[#C10007] cursor-pointer"
                    >
                      Lỗi: Không phải Ô
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleQrCapture(
                        'QR-RACE-TEST',
                        'Scan Thất bại! Lỗi Race Condition'
                      )
                    }
                    className="px-[10px] py-[6px] rounded-[8px] border border-[#FFC9C9] bg-[#FEF2F2] text-[12px] font-medium text-[#C10007] cursor-pointer"
                  >
                    Lỗi: Race Condition
                  </button>
                </div>

                <form
                  onSubmit={handleManualQrSubmit}
                  className="flex items-center gap-[6px]"
                >
                  <input
                    type="text"
                    value={manualQrInput}
                    onChange={(e) => setManualQrInput(e.target.value)}
                    placeholder="Nhập mã QR vị trí (vd: QR-LOC-B-R3-S2-B1)"
                    className="flex-1 min-w-0 h-[36px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[12px] text-[#101828]"
                  />
                  <button
                    type="submit"
                    className="h-[36px] px-[12px] rounded-[8px] bg-[#101828] text-white text-[12px] font-semibold shrink-0 cursor-pointer"
                  >
                    Quét
                  </button>
                </form>
              </div>
            )}
          </div>
        </section>

        {/* Vị trí đã quét (01 candidate max) */}
        <section className="mt-[14px] bg-white border-y border-[#E5E7EB] px-[16px] py-[14px] space-y-[10px]">
          <h2 className="text-[15px] font-semibold text-[#101828]">
            Vị trí đã quét
          </h2>

          {scannedCandidate ? (
            <div className="rounded-[10px] border border-[#BEDBFF] bg-white px-[14px] py-[12px] flex items-center justify-between gap-[10px]">
              <span className="text-[14px] font-medium text-[#101828] break-words min-w-0">
                {scannedCandidate.fullPath}
              </span>
              <button
                type="button"
                onClick={() => setScannedCandidate(null)}
                aria-label="Xóa vị trí vừa quét"
                className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] shrink-0 cursor-pointer"
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <p className="text-[13px] text-[#6A7282] py-[8px]">
              Chưa ghi nhận vị trí nào trong lần quét này.
            </p>
          )}

          {/* Bottom info banner */}
          <div className="rounded-[10px] border border-[#BEDBFF] bg-[#EFF6FF] px-[12px] py-[10px] flex items-start gap-[8px] text-[#1C398E]">
            <Info
              size={16}
              className="shrink-0 mt-[2px] text-[#1447E6]"
              aria-hidden="true"
            />
            <p className="text-[12px] leading-[18px]">
              Hệ thống sẽ chỉ ghi nhận 01 vị trí cho mỗi lần quét
            </p>
          </div>
        </section>
        <div className="h-[72px]" aria-hidden="true" />
      </main>

      {/* R2.4 Global Floating Action Menu — Lưu kết quả */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'p5-qr-save-location',
            label: 'Lưu kết quả',
            icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
            onClick: handleSaveResult,
            variant: 'primary',
            disabled: !scannedCandidate,
            disabledReason: !scannedCandidate
              ? 'Vui lòng quét 1 vị trí hợp lệ trước khi lưu'
              : undefined,
          },
        ]}
        ariaLabel="Thao tác quét vị trí"
      />
    </MobileAppShell>
  );
};
