import {
  ChevronDown,
  ChevronUp,
  Radar,
  ScanLine,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  RadarDeviceCapability,
  RadarTargetSelectionState,
} from '../../../domain/models/epcRadar';
import {
  RadarTargetSelectionToast,
  RadarTargetWarningDialog,
  RadarUnsupportedDeviceBanner,
} from '../components/RadarStatusOverlays';
import { RadarTargetSelector } from '../components/RadarTargetSelector';
import { P4_ROUTE_PATHS } from '../p4Routes';
import { pickRadarDemoCandidates } from '../services/radarTargetResolver';
import { useEpcRadar } from '../state/EpcRadarContext';

/**
 * P4 Radar Target Selection Screen (Sections IX, X, XII–XV).
 * Covers Nodes 438:76 (Initial), 438:244 (Selected), 477:39 (QR Auto-filled),
 * 438:131 (Reset), 438:563 (TH1 Unknown EPC), 438:186 (TH2 Device Unsupported),
 * 477:98 (Success Toast), and 438:621 (TH3 Not Active Warning Dialog).
 */
export const EpcRadarSetupScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    deviceCapability,
    setDeviceCapability,
    inputText,
    selectedTarget,
    selectionState,
    unknownErrorCode,
    selectionToast,
    dismissSelectionToast,
    pendingWarning,
    handleInputChange,
    commitManualInput,
    selectTargetFromDropdown,
    attemptStartRadar,
    cancelWarningDialog,
    confirmWarningAndStartRadar,
    contextualReturnPath,
    clearContextualReturnPath,
  } = useEpcRadar();

  const [demoToolsOpen, setDemoToolsOpen] = useState(false);

  const isUnsupported =
    deviceCapability === RadarDeviceCapability.RADAR_UNSUPPORTED;
  const isTargetSelected =
    selectionState === RadarTargetSelectionState.TARGET_SELECTED &&
    Boolean(selectedTarget);
  const isUnknownError =
    selectionState === RadarTargetSelectionState.TARGET_NOT_FOUND &&
    Boolean(unknownErrorCode);

  const canActivateRadar = !isUnsupported && isTargetSelected;

  const demoCandidates = useMemo(
    () => pickRadarDemoCandidates(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  const sourceNodeId = isUnsupported
    ? '438:186'
    : isUnknownError
      ? '438:563'
      : isTargetSelected
        ? selectionToast
          ? '477:39'
          : '438:244'
        : '438:76';

  const handleOpenQrScanner = () => {
    if (isUnsupported) return;
    onNavigate(P4_ROUTE_PATHS.QR_SCANNER);
  };

  const handleActivateRadar = () => {
    if (!canActivateRadar) return;
    const result = attemptStartRadar();
    if (result.started) {
      onNavigate(P4_ROUTE_PATHS.SEARCHING);
    }
  };

  const handleConfirmWarning = () => {
    const result = confirmWarningAndStartRadar();
    if (result.started) {
      onNavigate(P4_ROUTE_PATHS.SEARCHING);
    }
  };

  const handleBackNavigation = () => {
    if (contextualReturnPath) {
      const target = contextualReturnPath;
      clearContextualReturnPath();
      onNavigate(target as Parameters<typeof onNavigate>[0]);
      return;
    }
    onBack();
  };

  return (
    <MobileAppShell screenId="P4-RADAR-SETUP" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Tìm kiếm EPC"
        onBack={handleBackNavigation}
        backAriaLabel={
          contextualReturnPath
            ? 'Quay lại Danh sách EPC'
            : 'Quay lại màn hình chính'
        }
        sourceReference={sourceNodeId}
      />

      <RadarTargetSelectionToast
        epcCode={selectionToast?.epcCode ?? null}
        onDismiss={dismissSelectionToast}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[16px] pb-[24px] flex flex-col">
        <div className="space-y-[16px]">
          {/* TH2 — Unsupported Device Warning Banner (Node 438:186) */}
          {isUnsupported && <RadarUnsupportedDeviceBanner />}

          {/* Primary Content Area (disabled visually and functionally when device is unsupported) */}
          <div
            className={`space-y-[16px] ${isUnsupported ? 'opacity-60' : ''}`}
            aria-disabled={isUnsupported}
          >
            {/* Section 01: Heading */}
            <h2 className="text-[16px] leading-[24px] font-semibold text-[#101828]">
              Tìm kiếm EPC
            </h2>

            {/* Section 02: Searchable Target EPC Selection */}
            <RadarTargetSelector
              dataset={dataset}
              activeWarehouseId={activeWarehouse.id}
              inputText={inputText}
              selectedTarget={selectedTarget}
              selectionState={selectionState}
              unknownErrorCode={unknownErrorCode}
              disabled={isUnsupported}
              onInputChange={handleInputChange}
              onCommitInput={commitManualInput}
              onSelectTarget={selectTargetFromDropdown}
            />

            {/* Section 03: Normalized Separator */}
            <div className="flex items-center gap-[10px]">
              <div className="flex-1 h-[1px] bg-[#E5E7EB]" />
              <span className="text-[12px] leading-[16px] text-[#6A7282]">
                Hoặc
              </span>
              <div className="flex-1 h-[1px] bg-[#E5E7EB]" />
            </div>

            {/* Section 04: QR Target EPC Scan Trigger */}
            <div className="space-y-[8px]">
              <p
                className={`text-[14px] leading-[20px] font-medium ${
                  isUnsupported ? 'text-[#99A1AF]' : 'text-[#101828]'
                }`}
              >
                Quét tìm kiếm EPC đích
              </p>
              <button
                type="button"
                disabled={isUnsupported}
                onClick={handleOpenQrScanner}
                className={`w-full min-h-[40px] px-[16px] py-[8px] rounded-[8px] flex items-center justify-center gap-[8px] text-[14px] font-medium transition-colors whitespace-nowrap ${
                  isUnsupported
                    ? 'bg-[#D1D5DC] text-[#6A7282] cursor-not-allowed'
                    : 'bg-[#155DFC] hover:bg-[#1447E6] text-white cursor-pointer'
                }`}
              >
                <ScanLine size={17} strokeWidth={2} aria-hidden="true" />
                <span>Quét QR</span>
              </button>
            </div>

            {/* Section 05: Horizontal Divider & Radar Activation */}
            <div className="border-t border-[#E5E7EB] pt-[16px] space-y-[10px]">
              <h2
                className={`text-[16px] leading-[24px] font-semibold ${
                  canActivateRadar ? 'text-[#101828]' : 'text-[#6A7282]'
                }`}
              >
                Kích hoạt radar
              </h2>

              {!isTargetSelected && !isUnsupported && (
                <p className="text-[12px] leading-[18px] font-medium text-[#D97706]">
                  ⚠ Chưa chọn EPC đích → Không cho kích hoạt radar
                </p>
              )}

              <button
                type="button"
                disabled={!canActivateRadar}
                onClick={handleActivateRadar}
                className={`w-full min-h-[44px] px-[16px] py-[10px] rounded-[8px] flex items-center justify-center gap-[8px] text-[15px] font-semibold transition-colors whitespace-nowrap ${
                  canActivateRadar
                    ? 'bg-[#155DFC] hover:bg-[#1447E6] text-white cursor-pointer'
                    : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
                }`}
              >
                <Radar size={18} strokeWidth={2} aria-hidden="true" />
                <span>Bật radar</span>
              </button>

              <p className="text-[12px] leading-[18px] text-[#6A7282]">
                Hệ thống sẽ hiển thị cường độ tín hiệu &amp; âm thanh đi kèm
              </p>
            </div>
          </div>
        </div>

        {/* Preserve clean open space per Figma layout, with compact collapsed prototype controls at bottom */}
        <div className="flex-1 min-h-[40px]" />

        <section className="mt-[24px] rounded-[10px] border border-[#E5E7EB] bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setDemoToolsOpen((prev) => !prev)}
            className="w-full min-h-[44px] px-[14px] py-[10px] flex items-center justify-between gap-[8px] text-left text-[13px] font-semibold text-[#364153] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <span>Tùy chọn mô phỏng Radar (Prototype)</span>
            {demoToolsOpen ? (
              <ChevronUp size={16} aria-hidden="true" />
            ) : (
              <ChevronDown size={16} aria-hidden="true" />
            )}
          </button>

          {demoToolsOpen && (
            <div className="px-[14px] pb-[14px] pt-[8px] border-t border-[#F3F4F6] space-y-[12px]">
              {/* Hardware Capability Toggle (TH2 Demo — Section XIV) */}
              <div className="space-y-[6px]">
                <p className="text-[12px] font-medium text-[#4A5565]">
                  Khả năng phần cứng Radar mô phỏng:
                </p>
                <div className="grid grid-cols-2 gap-[8px]">
                  <button
                    type="button"
                    onClick={() =>
                      setDeviceCapability(RadarDeviceCapability.RADAR_SUPPORTED)
                    }
                    className={`min-h-[36px] px-[10px] py-[6px] rounded-[8px] border text-[12px] font-semibold cursor-pointer ${
                      !isUnsupported
                        ? 'bg-[#EFF6FF] border-[#155DFC] text-[#155DFC]'
                        : 'bg-white border-[#D1D5DC] text-[#364153]'
                    }`}
                  >
                    Hỗ trợ Radar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeviceCapability(
                        RadarDeviceCapability.RADAR_UNSUPPORTED
                      )
                    }
                    className={`min-h-[36px] px-[10px] py-[6px] rounded-[8px] border text-[12px] font-semibold cursor-pointer ${
                      isUnsupported
                        ? 'bg-[#FEF2F2] border-[#9F0712] text-[#9F0712]'
                        : 'bg-white border-[#D1D5DC] text-[#364153]'
                    }`}
                  >
                    Không hỗ trợ (TH2)
                  </button>
                </div>
              </div>

              {/* Quick Live Dataset Scenarios (read-only selection helpers) */}
              {!isUnsupported && (
                <div className="space-y-[6px]">
                  <p className="text-[12px] font-medium text-[#4A5565]">
                    Chọn nhanh EPC thực tế ({activeWarehouse.name}):
                  </p>
                  <div className="grid grid-cols-2 gap-[8px]">
                    {demoCandidates.activeInWarehouse && (
                      <button
                        type="button"
                        onClick={() =>
                          selectTargetFromDropdown(
                            demoCandidates.activeInWarehouse!
                          )
                        }
                        className="min-h-[36px] px-[10px] py-[6px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#101828] text-[12px] font-medium cursor-pointer truncate"
                      >
                        Active: {demoCandidates.activeInWarehouse.epcCode}
                      </button>
                    )}

                    {demoCandidates.unassignedActiveInWarehouse && (
                      <button
                        type="button"
                        onClick={() =>
                          selectTargetFromDropdown(
                            demoCandidates.unassignedActiveInWarehouse!
                          )
                        }
                        className="min-h-[36px] px-[10px] py-[6px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[#101828] text-[12px] font-medium cursor-pointer truncate"
                      >
                        Chưa gán vị trí:{' '}
                        {demoCandidates.unassignedActiveInWarehouse.epcCode}
                      </button>
                    )}

                    {demoCandidates.soldEpc && (
                      <button
                        type="button"
                        onClick={() =>
                          selectTargetFromDropdown(demoCandidates.soldEpc!)
                        }
                        className="min-h-[36px] px-[10px] py-[6px] rounded-[8px] border border-[#FFF085] bg-[#FEFCE8] hover:bg-[#FEF9C2] text-[#894B00] text-[12px] font-medium cursor-pointer truncate"
                      >
                        Đã bán (TH3): {demoCandidates.soldEpc.epcCode}
                      </button>
                    )}

                    {demoCandidates.wrongWarehouseEpc && (
                      <button
                        type="button"
                        onClick={() =>
                          selectTargetFromDropdown(
                            demoCandidates.wrongWarehouseEpc!
                          )
                        }
                        className="min-h-[36px] px-[10px] py-[6px] rounded-[8px] border border-[#FFF085] bg-[#FEFCE8] hover:bg-[#FEF9C2] text-[#894B00] text-[12px] font-medium cursor-pointer truncate"
                      >
                        Khác kho (TH3):{' '}
                        {demoCandidates.wrongWarehouseEpc.epcCode}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        commitManualInput(demoCandidates.unknownCode)
                      }
                      className="min-h-[36px] px-[10px] py-[6px] rounded-[8px] border border-[#FFC9C9] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#9F0712] text-[12px] font-medium cursor-pointer truncate"
                    >
                      Không tồn tại (TH1): {demoCandidates.unknownCode}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {/* TH3 — Known EPC Not Active at Current Warehouse Warning Dialog (Node 438:621) */}
      <RadarTargetWarningDialog
        open={Boolean(pendingWarning)}
        epcCode={pendingWarning?.target.epcCode ?? ''}
        onCancel={cancelWarningDialog}
        onContinueSearch={handleConfirmWarning}
      />
    </MobileAppShell>
  );
};
