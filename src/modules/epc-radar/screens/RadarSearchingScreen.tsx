import React, { useEffect } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import {
  RadarDeviceCapability,
  RadarSearchState,
  RadarSignalBand,
} from '../../../domain/models/epcRadar';
import {
  RadarActionFooter,
  RadarAudioFeedbackPanel,
  RadarSearchStatus,
  RadarSignalProgress,
  RadarTargetPanel,
} from '../components/RadarSignalFeedback';
import { RadarSimulationControls } from '../components/RadarSimulationControls';
import { RadarVisualization } from '../components/RadarVisualization';
import { P4_ROUTE_PATHS } from '../p4Routes';
import { useEpcRadar } from '../state/EpcRadarContext';

/**
 * P4 Reusable Radar Searching Screen (Sections XVII–XXI, XXVII–XXVIII).
 * Covers Nodes 438:302 (No Signal), 438:404 (Weak 30%), 438:457 (Strong 80%),
 * 438:510 (Found 100% / Hoàn thành), and 438:352 (Warning Mode Searching).
 * Strictly read-only: never mutates EPC lifecycle, warehouse, location, or stock.
 */
export const RadarSearchingScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    deviceCapability,
    activeSession,
    activeScenario,
    audioStatus,
    selectRadarScenario,
    injectManualSignal,
    stopRadarKeepTarget,
    resetForAnotherEpc,
  } = useEpcRadar();

  // If no active Radar session exists or device becomes unsupported, return cleanly to Setup
  useEffect(() => {
    if (
      deviceCapability === RadarDeviceCapability.RADAR_UNSUPPORTED ||
      !activeSession
    ) {
      onNavigate(P4_ROUTE_PATHS.SETUP);
    }
  }, [deviceCapability, activeSession, onNavigate]);

  // Ensure timers, Radar session, and Web Audio stop immediately if user leaves this screen by any path
  useEffect(() => {
    return () => {
      stopRadarKeepTarget();
    };
  }, [stopRadarKeepTarget]);

  if (!activeSession) {
    return null;
  }

  const sourceNodeId =
    activeSession.searchState === RadarSearchState.FOUND
      ? '438:510'
      : activeSession.signalBand === RadarSignalBand.STRONG_SIGNAL
        ? '438:457'
        : activeSession.signalBand === RadarSignalBand.WEAK_SIGNAL
          ? '438:404'
          : activeSession.warningMode
            ? '438:352'
            : '438:302';

  const handleStopAndReturn = () => {
    stopRadarKeepTarget();
    onNavigate(P4_ROUTE_PATHS.SETUP);
  };

  const handleFindAnotherEpc = () => {
    resetForAnotherEpc();
    onNavigate(P4_ROUTE_PATHS.SETUP);
  };

  return (
    <MobileAppShell screenId="P4-RADAR-SEARCHING" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Tìm kiếm EPC"
        onBack={handleStopAndReturn}
        backAriaLabel="Dừng tìm và quay lại chọn EPC đích"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[16px] pb-[104px] space-y-[16px]">
        {/* Section 01: Target EPC Panel (Normal Blue vs Warning Yellow — preserved at 100%) */}
        <RadarTargetPanel
          epcCode={activeSession.targetEpcCode}
          warningMode={activeSession.warningMode}
        />

        {/* Section 02: Search Status */}
        <RadarSearchStatus searchState={activeSession.searchState} />

        {/* Section 03: Circular SVG Radar Visualization */}
        <RadarVisualization
          signalBand={activeSession.signalBand}
          searchState={activeSession.searchState}
        />

        {/* Section 04: Signal Strength & Progress Bar */}
        <RadarSignalProgress
          signalStrength={activeSession.signalStrength}
          signalBand={activeSession.signalBand}
        />

        {/* Section 05: Semantic Audio / Signal Feedback Panel */}
        <RadarAudioFeedbackPanel
          signalBand={activeSession.signalBand}
          audioUnavailableReason={audioStatus.unavailableReason}
        />

        {/* Section 06: Action Footer (Dừng tìm & Tìm EPC khác) */}
        <RadarActionFooter
          onStopSearch={handleStopAndReturn}
          onFindAnotherEpc={handleFindAnotherEpc}
        />

        {/* Prototype-Only Signal Simulator Controls (Section XXIV) */}
        <RadarSimulationControls
          activeScenario={activeScenario}
          searchState={activeSession.searchState}
          currentSignal={activeSession.signalStrength}
          onSelectScenario={selectRadarScenario}
          onInjectManualSignal={injectManualSignal}
        />
      </main>

      {/* Refinement #09: Global Return-to-List FAB (cleanly stops Radar & returns to /epc/radar) */}
      <GlobalFloatingActionMenu
        actions={[
          createReturnToListFabAction(handleStopAndReturn, {
            id: 'p4-radar-return-to-list',
          }),
        ]}
        ariaLabel="Điều hướng tìm kiếm EPC"
      />
    </MobileAppShell>
  );
};
