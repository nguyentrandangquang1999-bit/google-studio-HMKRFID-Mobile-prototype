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
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import {
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
import { LocationType } from '../../../domain/models/types';
import {
  getRoomsForWarehouse,
  getSelectableLeafBinsForWarehouse,
  getShelvesForRoom,
} from '../../location-transfer/services/locationHierarchyService';
import { P5_ROUTE_PATHS } from '../p5Routes';
import {
  getStocktakeScopeLevelLabel,
  ResolvedStocktakeLocationScope,
  validateQrCodeForStocktakeScope,
} from '../services/stocktakeSnapshotService';
import { useStocktake } from '../state/StocktakeContext';

interface QrToastState {
  kind: 'SUCCESS' | 'ERROR';
  message: string;
}

/**
 * Stocktake QR Location Scanner Screen (Refinement #12 REQ-01).
 * - Supports scanning QR codes at any valid level in the active warehouse (Phòng / Kệ / Ô).
 * - Records exactly 01 valid Location Scope candidate per scan attempt.
 * - Sets the single active Location Scope on "Lưu kết quả" and hydrates the 4-level dropdowns.
 */
export const StocktakeQrScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const { dataset, setCreateLocationScope, showToast } = useStocktake();

  const [scannedCandidate, setScannedCandidate] =
    useState<ResolvedStocktakeLocationScope | null>(null);
  const [qrToast, setQrToast] = useState<QrToastState | null>(null);
  const [simPanelOpen, setSimPanelOpen] = useState(true);
  const [manualQrInput, setManualQrInput] = useState('');
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);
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

  const validWarehouseRooms = useMemo(
    () => getRoomsForWarehouse(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  const validWarehouseShelves = useMemo(() => {
    return validWarehouseRooms.flatMap((room) =>
      getShelvesForRoom(dataset, activeWarehouse.id, room.id).map((shelf) => ({
        room,
        shelf,
      }))
    );
  }, [dataset, activeWarehouse.id, validWarehouseRooms]);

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
    const result = validateQrCodeForStocktakeScope(
      dataset,
      rawQrCode,
      activeWarehouse.id,
      { controlledFailureReason }
    );

    if (result.valid && result.scope && result.scope.fullPath) {
      setScannedCandidate(result.scope);
      showQrToast({
        kind: 'SUCCESS',
        message: result.scope.fullPath,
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
    if (!scannedCandidate?.scopeId) return;
    const res = setCreateLocationScope(scannedCandidate.scopeId);
    if (!res.applied) {
      showToast(res.errorMessage ?? 'Không thể lưu vị trí đã quét.');
      return;
    }
    onNavigate(P5_ROUTE_PATHS.CREATE);
  };

  const handleRequestReturnToList = () => {
    const decision = evaluateReturnToListGuard({
      isActiveScanner: true,
      hasUnrecordedScanData: Boolean(scannedCandidate),
    });
    if (decision.mode === 'DIRECT') {
      onNavigate(P5_ROUTE_PATHS.LIST);
      return;
    }
    setReturnGuardMode(decision.mode);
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
                {/* Room & Shelf level QR options */}
                <div className="flex flex-wrap gap-[6px]">
                  {validWarehouseRooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => handleQrCapture(room.qrCode ?? room.id)}
                      className="px-[10px] py-[6px] rounded-[8px] border border-[#C7D2FE] bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[12px] font-medium text-[#3730A3] cursor-pointer"
                    >
                      Phòng: {room.name}
                    </button>
                  ))}
                  {validWarehouseShelves.map(({ room, shelf }) => (
                    <button
                      key={shelf.id}
                      type="button"
                      onClick={() => handleQrCapture(shelf.qrCode ?? shelf.id)}
                      className="px-[10px] py-[6px] rounded-[8px] border border-[#C7D2FE] bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[12px] font-medium text-[#3730A3] cursor-pointer"
                    >
                      Kệ: {room.name} › {shelf.name}
                    </button>
                  ))}
                </div>

                {/* Leaf BIN QR options */}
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
                    placeholder="Nhập mã QR vị trí (vd: QR-LOC-A-R1, QR-LOC-A-R1-S1-B1)"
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

          {scannedCandidate?.fullPath ? (
            <div className="rounded-[10px] border border-[#BEDBFF] bg-white px-[14px] py-[12px] flex items-center justify-between gap-[10px]">
              <div className="min-w-0">
                <span className="block text-[11px] font-semibold text-[#1447E6] uppercase tracking-wide">
                  Cấp {getStocktakeScopeLevelLabel(scannedCandidate.scopeLevel)}
                </span>
                <span className="mt-[2px] block text-[14px] font-medium text-[#101828] break-words">
                  {scannedCandidate.fullPath}
                </span>
              </div>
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
          createReturnToListFabAction(handleRequestReturnToList, {
            id: 'p5-qr-return-to-list',
          }),
        ]}
        hidden={returnGuardMode !== null}
        ariaLabel="Thao tác quét vị trí"
      />

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        descriptionOverride="Vị trí vừa quét QR chưa được lưu vào phạm vi kiểm kê. Bạn muốn ở lại hay bỏ kết quả quét và về danh sách phiếu kiểm kê?"
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={() => {
          setReturnGuardMode(null);
          setScannedCandidate(null);
          onNavigate(P5_ROUTE_PATHS.LIST);
        }}
      />
    </MobileAppShell>
  );
};
