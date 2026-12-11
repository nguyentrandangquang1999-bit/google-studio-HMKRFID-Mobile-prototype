import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  RadarDeviceCapability,
  RadarEligibilityOutcome,
  RadarQrResolutionResult,
  RadarScanScenarioId,
  RadarSearchState,
  RadarSessionSnapshot,
  RadarSignalBand,
  RadarTargetSelectionState,
  ResolvedRadarTarget,
} from '../../../domain/models/epcRadar';
import { SharedDomainDataset } from '../../../domain/models/types';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import {
  RadarAudioController,
  RadarAudioStatus,
} from '../services/radarAudioController';
import { evaluateRadarEligibility } from '../services/radarEligibilityPolicy';
import { RadarSessionController } from '../services/radarSessionController';
import {
  resolveContextualTargetEpcByCode,
  resolveTargetEpcByCode,
  searchSelectableRadarEpcs,
} from '../services/radarTargetResolver';

export interface RadarSelectionToast {
  id: number;
  epcCode: string;
}

export interface PendingRadarWarning {
  target: ResolvedRadarTarget;
  warningMessage: string;
}

export interface StartRadarAttemptResult {
  started: boolean;
  requiresWarning: boolean;
  blockedOutcome?: RadarEligibilityOutcome;
  message?: string;
}

interface EpcRadarContextValue {
  dataset: SharedDomainDataset;
  deviceCapability: RadarDeviceCapability;
  setDeviceCapability: (capability: RadarDeviceCapability) => void;
  inputText: string;
  selectedTarget: ResolvedRadarTarget | null;
  selectionState: RadarTargetSelectionState;
  unknownErrorCode: string | null;
  selectionToast: RadarSelectionToast | null;
  dismissSelectionToast: () => void;
  pendingWarning: PendingRadarWarning | null;
  activeSession: RadarSessionSnapshot | null;
  activeScenario: RadarScanScenarioId;
  audioStatus: RadarAudioStatus;
  handleInputChange: (value: string) => void;
  commitManualInput: (overrideValue?: string) => void;
  selectTargetFromDropdown: (target: ResolvedRadarTarget) => void;
  applyQrResolution: (result: RadarQrResolutionResult) => void;
  attemptStartRadar: () => StartRadarAttemptResult;
  cancelWarningDialog: () => void;
  confirmWarningAndStartRadar: () => StartRadarAttemptResult;
  selectRadarScenario: (scenarioId: RadarScanScenarioId) => void;
  injectManualSignal: (signalStrength: number) => void;
  stopRadarKeepTarget: () => void;
  resetForAnotherEpc: () => void;
  /** Optional return path when opened contextually from P10 "Tìm EPC" (Section XXXIV) */
  contextualReturnPath: string | null;
  openContextualRadar: (epcCode: string, returnPath: string) => void;
  clearContextualReturnPath: () => void;
}

const EpcRadarContext = createContext<EpcRadarContextValue | null>(null);

export const EpcRadarProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { activeWarehouse } = useWarehouseContext();
  const { activeActor } = useActorPermission();

  // Read-only reactive snapshot of shared domain dataset (P4 NEVER mutates repository)
  const [dataset, setDataset] = useState<SharedDomainDataset>(() =>
    mockDomainRepository.getSnapshot()
  );

  useEffect(() => {
    setDataset(mockDomainRepository.getSnapshot());
    const unsub = mockDomainRepository.subscribe((next) => {
      setDataset(next);
    });
    return unsub;
  }, []);

  const [deviceCapability, setDeviceCapabilityState] =
    useState<RadarDeviceCapability>(RadarDeviceCapability.RADAR_SUPPORTED);
  const [inputText, setInputText] = useState('');
  const [selectedTarget, setSelectedTarget] =
    useState<ResolvedRadarTarget | null>(null);
  const [selectionState, setSelectionState] =
    useState<RadarTargetSelectionState>(RadarTargetSelectionState.NO_TARGET);
  const [unknownErrorCode, setUnknownErrorCode] = useState<string | null>(null);
  const [selectionToast, setSelectionToast] =
    useState<RadarSelectionToast | null>(null);
  const [pendingWarning, setPendingWarning] =
    useState<PendingRadarWarning | null>(null);
  const [activeSession, setActiveSession] =
    useState<RadarSessionSnapshot | null>(null);
  const [activeScenario, setActiveScenario] = useState<RadarScanScenarioId>(
    RadarScanScenarioId.P4_STANDARD_FIND
  );
  const [contextualReturnPath, setContextualReturnPath] = useState<
    string | null
  >(null);

  const sessionControllerRef = useRef<RadarSessionController>(
    new RadarSessionController()
  );
  const audioControllerRef = useRef<RadarAudioController>(
    new RadarAudioController()
  );
  const [audioStatus, setAudioStatus] = useState<RadarAudioStatus>(() =>
    audioControllerRef.current.getStatus()
  );

  const scenarioTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastSeqRef = useRef(0);

  const clearScenarioTimers = useCallback(() => {
    for (const handle of scenarioTimersRef.current) {
      clearTimeout(handle);
    }
    scenarioTimersRef.current = [];
  }, []);

  const stopAudioNow = useCallback(() => {
    audioControllerRef.current.stopAll();
    setAudioStatus(audioControllerRef.current.getStatus());
  }, []);

  const syncAudioToBand = useCallback((band: RadarSignalBand) => {
    const next = audioControllerRef.current.setSignalBand(band);
    setAudioStatus(next);
  }, []);

  const showTransientSelectionToast = useCallback((epcCode: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    toastSeqRef.current += 1;
    setSelectionToast({ id: toastSeqRef.current, epcCode });
    toastTimerRef.current = setTimeout(() => {
      setSelectionToast(null);
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  const dismissSelectionToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setSelectionToast(null);
  }, []);

  // Stop audio if browser tab becomes hidden (Section XXV safety)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      if (document.hidden) {
        stopAudioNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [stopAudioNow]);

  // Cleanup all timers, active session, and Web Audio context on provider unmount
  useEffect(() => {
    const controller = sessionControllerRef.current;
    const audio = audioControllerRef.current;
    return () => {
      clearScenarioTimers();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      controller.clearSession();
      audio.dispose();
    };
  }, [clearScenarioTimers]);

  // Warehouse context change invalidates any active Radar search session immediately (Section VII)
  const prevWarehouseIdRef = useRef<string | null>(
    activeWarehouse?.id ?? null
  );
  useEffect(() => {
    const currentId = activeWarehouse?.id ?? null;
    if (prevWarehouseIdRef.current !== currentId) {
      prevWarehouseIdRef.current = currentId;
      clearScenarioTimers();
      stopAudioNow();
      sessionControllerRef.current.clearSession();
      setActiveSession(null);
      setPendingWarning(null);
    }
  }, [activeWarehouse?.id, clearScenarioTimers, stopAudioNow]);

  const scheduleScenarioProgression = useCallback(
    (session: RadarSessionSnapshot, scenarioId: RadarScanScenarioId) => {
      clearScenarioTimers();
      setActiveScenario(scenarioId);

      const steps: Array<{ delayMs: number; signal: number }> =
        scenarioId === RadarScanScenarioId.P4_STANDARD_FIND
          ? [
              { delayMs: 2000, signal: 30 },
              { delayMs: 4000, signal: 80 },
              { delayMs: 6500, signal: 100 },
            ]
          : scenarioId === RadarScanScenarioId.P4_SIGNAL_FLUCTUATION
            ? [
                { delayMs: 1400, signal: 30 },
                { delayMs: 3000, signal: 80 },
                { delayMs: 4800, signal: 30 },
                { delayMs: 6500, signal: 0 },
              ]
            : [];

      if (
        scenarioId === RadarScanScenarioId.P4_NO_SIGNAL &&
        session.searchState === RadarSearchState.SEARCHING &&
        session.signalStrength !== 0
      ) {
        const res = sessionControllerRef.current.ingestMeasurement({
          radarSessionId: session.radarSessionId,
          epcCode: session.targetEpcCode,
          warehouseId: session.activeWarehouseId,
          signalStrength: 0,
        });
        if (res.accepted && res.snapshot) {
          setActiveSession(res.snapshot);
          syncAudioToBand(res.snapshot.signalBand);
        }
        return;
      }

      for (const step of steps) {
        const handle = setTimeout(() => {
          const res = sessionControllerRef.current.ingestMeasurement({
            radarSessionId: session.radarSessionId,
            epcCode: session.targetEpcCode,
            warehouseId: session.activeWarehouseId,
            signalStrength: step.signal,
          });
          if (res.accepted && res.snapshot) {
            setActiveSession(res.snapshot);
            syncAudioToBand(res.snapshot.signalBand);
            if (res.snapshot.searchState === RadarSearchState.FOUND) {
              clearScenarioTimers();
            }
          }
        }, step.delayMs);
        scenarioTimersRef.current.push(handle);
      }
    },
    [clearScenarioTimers, syncAudioToBand]
  );

  const setDeviceCapability = useCallback(
    (capability: RadarDeviceCapability) => {
      setDeviceCapabilityState(capability);
      if (capability === RadarDeviceCapability.RADAR_UNSUPPORTED) {
        clearScenarioTimers();
        stopAudioNow();
        sessionControllerRef.current.clearSession();
        setActiveSession(null);
        setPendingWarning(null);
      }
    },
    [clearScenarioTimers, stopAudioNow]
  );

  const handleInputChange = useCallback(
    (value: string) => {
      setInputText(value);
      setPendingWarning(null);
      const trimmed = value.trim();

      if (!trimmed) {
        setSelectedTarget(null);
        setSelectionState(RadarTargetSelectionState.NO_TARGET);
        setUnknownErrorCode(null);
        return;
      }

      const lookup = resolveTargetEpcByCode(dataset, trimmed);
      if (lookup.status === 'EXACT_MATCH' && lookup.target) {
        setSelectedTarget(lookup.target);
        setSelectionState(RadarTargetSelectionState.TARGET_SELECTED);
        setUnknownErrorCode(null);
        return;
      }

      // Invalidate previous target immediately so Bật radar cannot use stale target data
      setSelectedTarget(null);

      // If zero existing EPCs even partially match this text (e.g. "EPC-FAKE"), surface blocking error immediately
      const candidates = searchSelectableRadarEpcs(
        dataset,
        trimmed,
        activeWarehouse?.id ?? ''
      );
      if (candidates.length === 0) {
        setSelectionState(RadarTargetSelectionState.TARGET_NOT_FOUND);
        setUnknownErrorCode(trimmed);
      } else {
        setSelectionState(RadarTargetSelectionState.NO_TARGET);
        setUnknownErrorCode(null);
      }
    },
    [dataset, activeWarehouse?.id]
  );

  const commitManualInput = useCallback(
    (overrideValue?: string) => {
      const raw = overrideValue !== undefined ? overrideValue : inputText;
      if (overrideValue !== undefined) {
        setInputText(overrideValue);
      }
      setPendingWarning(null);
      const trimmed = raw.trim();

      if (!trimmed) {
        setSelectedTarget(null);
        setSelectionState(RadarTargetSelectionState.NO_TARGET);
        setUnknownErrorCode(null);
        return;
      }

      const lookup = resolveTargetEpcByCode(dataset, trimmed);
      if (lookup.status === 'EXACT_MATCH' && lookup.target) {
        setSelectedTarget(lookup.target);
        setInputText(lookup.target.epcCode);
        setSelectionState(RadarTargetSelectionState.TARGET_SELECTED);
        setUnknownErrorCode(null);
        return;
      }

      if (lookup.status === 'AMBIGUOUS') {
        setSelectedTarget(null);
        setSelectionState(RadarTargetSelectionState.NO_TARGET);
        setUnknownErrorCode(null);
        return;
      }

      setSelectedTarget(null);
      setSelectionState(RadarTargetSelectionState.TARGET_NOT_FOUND);
      setUnknownErrorCode(trimmed);
    },
    [dataset, inputText]
  );

  const selectTargetFromDropdown = useCallback((target: ResolvedRadarTarget) => {
    setSelectedTarget(target);
    setInputText(target.epcCode);
    setSelectionState(RadarTargetSelectionState.TARGET_SELECTED);
    setUnknownErrorCode(null);
    setPendingWarning(null);
  }, []);

  const applyQrResolution = useCallback(
    (result: RadarQrResolutionResult) => {
      setPendingWarning(null);
      if (result.status === 'VALID' && result.target) {
        setSelectedTarget(result.target);
        setInputText(result.target.epcCode);
        setSelectionState(RadarTargetSelectionState.TARGET_SELECTED);
        setUnknownErrorCode(null);
        showTransientSelectionToast(result.target.epcCode);
        return;
      }

      if (result.status === 'UNKNOWN_EPC') {
        setSelectedTarget(null);
        setInputText(result.normalizedCode);
        setSelectionState(RadarTargetSelectionState.TARGET_NOT_FOUND);
        setUnknownErrorCode(result.normalizedCode);
      }
    },
    [showTransientSelectionToast]
  );

  const launchRadarSession = useCallback(
    (
      target: ResolvedRadarTarget,
      warehouseId: string,
      warningMode: boolean
    ): StartRadarAttemptResult => {
      // Initialize browser audio strictly within user click gesture
      const audioInit = audioControllerRef.current.initFromUserGesture();
      setAudioStatus(audioInit);
      stopAudioNow();

      const session = sessionControllerRef.current.startSession({
        activeWarehouseId: warehouseId,
        target,
        warningMode,
        warningAccepted: warningMode,
      });

      setPendingWarning(null);
      setActiveSession(session);
      dismissSelectionToast();

      // Standard search defaults to P4_STANDARD_FIND; warning search defaults to 0% until controlled measurements (Section XXIV)
      const initialScenario = warningMode
        ? RadarScanScenarioId.P4_NO_SIGNAL
        : RadarScanScenarioId.P4_STANDARD_FIND;
      scheduleScenarioProgression(session, initialScenario);

      return { started: true, requiresWarning: false };
    },
    [dismissSelectionToast, scheduleScenarioProgression, stopAudioNow]
  );

  const attemptStartRadar = useCallback((): StartRadarAttemptResult => {
    if (!activeWarehouse) {
      return {
        started: false,
        requiresWarning: false,
        blockedOutcome: RadarEligibilityOutcome.BLOCKED_NO_TARGET,
      };
    }

    // Contextual read-only unbound supplier tag support from P10 "Tìm EPC" (Section XXXIV)
    if (
      selectedTarget &&
      selectedTarget.skuId === 'UNBOUND_TAG' &&
      selectedTarget.epcCode.trim().toUpperCase() ===
        inputText.trim().toUpperCase()
    ) {
      if (deviceCapability === RadarDeviceCapability.RADAR_UNSUPPORTED) {
        return {
          started: false,
          requiresWarning: false,
          blockedOutcome: RadarEligibilityOutcome.BLOCKED_DEVICE_UNSUPPORTED,
          message: 'Thiết bị hiện tại không hỗ trợ Radar RFID.',
        };
      }
      const isConfirmedInActiveWh =
        selectedTarget.lifecycleState === 'RECEIPT_CONFIRMED' &&
        selectedTarget.warehouseId === activeWarehouse.id;
      if (isConfirmedInActiveWh) {
        return launchRadarSession(selectedTarget, activeWarehouse.id, false);
      }
      const warningMessage = `EPC [${selectedTarget.epcCode}] chưa gán sản phẩm hoặc không sẵn sàng tại kho hiện tại. Bạn vẫn muốn tìm bằng Radar?`;
      setPendingWarning({
        target: selectedTarget,
        warningMessage,
      });
      return {
        started: false,
        requiresWarning: true,
        message: warningMessage,
      };
    }

    const decision = evaluateRadarEligibility(dataset, {
      deviceCapability,
      activeWarehouseId: activeWarehouse.id,
      targetEpcId: selectedTarget?.epcId ?? null,
      enteredCode: inputText,
      warningAccepted: false,
      actor: activeActor,
    });

    if (
      decision.outcome === RadarEligibilityOutcome.ALLOWED_STANDARD &&
      decision.target
    ) {
      return launchRadarSession(decision.target, activeWarehouse.id, false);
    }

    if (
      decision.outcome ===
        RadarEligibilityOutcome.REQUIRES_WARNING_CONFIRMATION &&
      decision.target &&
      decision.warningMessage
    ) {
      setPendingWarning({
        target: decision.target,
        warningMessage: decision.warningMessage,
      });
      return {
        started: false,
        requiresWarning: true,
        message: decision.warningMessage,
      };
    }

    if (decision.outcome === RadarEligibilityOutcome.BLOCKED_EPC_NOT_FOUND) {
      setSelectedTarget(null);
      setSelectionState(RadarTargetSelectionState.TARGET_NOT_FOUND);
      setUnknownErrorCode(inputText.trim());
    }

    return {
      started: false,
      requiresWarning: false,
      blockedOutcome: decision.outcome,
      message: decision.errorMessage,
    };
  }, [
    activeWarehouse,
    dataset,
    deviceCapability,
    selectedTarget,
    inputText,
    launchRadarSession,
    activeActor,
  ]);

  const cancelWarningDialog = useCallback(() => {
    setPendingWarning(null);
  }, []);

  const confirmWarningAndStartRadar = useCallback((): StartRadarAttemptResult => {
    if (!activeWarehouse || !pendingWarning) {
      setPendingWarning(null);
      return {
        started: false,
        requiresWarning: false,
        blockedOutcome: RadarEligibilityOutcome.NO_SEARCH_STARTED,
      };
    }

    if (pendingWarning.target.skuId === 'UNBOUND_TAG') {
      if (deviceCapability === RadarDeviceCapability.RADAR_UNSUPPORTED) {
        setPendingWarning(null);
        return {
          started: false,
          requiresWarning: false,
          blockedOutcome: RadarEligibilityOutcome.BLOCKED_DEVICE_UNSUPPORTED,
        };
      }
      return launchRadarSession(pendingWarning.target, activeWarehouse.id, true);
    }

    const decision = evaluateRadarEligibility(dataset, {
      deviceCapability,
      activeWarehouseId: activeWarehouse.id,
      targetEpcId: pendingWarning.target.epcId,
      enteredCode: pendingWarning.target.epcCode,
      warningAccepted: true,
      actor: activeActor,
    });

    if (
      (decision.outcome === RadarEligibilityOutcome.ALLOWED_WITH_WARNING ||
        decision.outcome === RadarEligibilityOutcome.ALLOWED_STANDARD) &&
      decision.target
    ) {
      return launchRadarSession(
        decision.target,
        activeWarehouse.id,
        decision.outcome === RadarEligibilityOutcome.ALLOWED_WITH_WARNING
      );
    }

    setPendingWarning(null);
    return {
      started: false,
      requiresWarning: false,
      blockedOutcome: decision.outcome,
      message: decision.errorMessage,
    };
  }, [
    activeWarehouse,
    pendingWarning,
    dataset,
    deviceCapability,
    launchRadarSession,
    activeActor,
  ]);

  const selectRadarScenario = useCallback(
    (scenarioId: RadarScanScenarioId) => {
      const current = sessionControllerRef.current.getSnapshot();
      if (!current || current.searchState !== RadarSearchState.SEARCHING) {
        setActiveScenario(scenarioId);
        return;
      }
      scheduleScenarioProgression(current, scenarioId);
    },
    [scheduleScenarioProgression]
  );

  const injectManualSignal = useCallback(
    (signalStrength: number) => {
      clearScenarioTimers();
      setActiveScenario(RadarScanScenarioId.P4_MANUAL_SIGNAL);
      const current = sessionControllerRef.current.getSnapshot();
      if (!current || current.searchState !== RadarSearchState.SEARCHING) {
        return;
      }

      const res = sessionControllerRef.current.ingestMeasurement({
        radarSessionId: current.radarSessionId,
        epcCode: current.targetEpcCode,
        warehouseId: current.activeWarehouseId,
        signalStrength,
      });

      if (res.accepted && res.snapshot) {
        setActiveSession(res.snapshot);
        syncAudioToBand(res.snapshot.signalBand);
      }
    },
    [clearScenarioTimers, syncAudioToBand]
  );

  const stopRadarKeepTarget = useCallback(() => {
    clearScenarioTimers();
    stopAudioNow();
    sessionControllerRef.current.stopSession();
    sessionControllerRef.current.clearSession();
    setActiveSession(null);
    setPendingWarning(null);
  }, [clearScenarioTimers, stopAudioNow]);

  const resetForAnotherEpc = useCallback(() => {
    clearScenarioTimers();
    stopAudioNow();
    sessionControllerRef.current.clearSession();
    setActiveSession(null);
    setPendingWarning(null);
    setSelectedTarget(null);
    setInputText('');
    setSelectionState(RadarTargetSelectionState.NO_TARGET);
    setUnknownErrorCode(null);
    dismissSelectionToast();
  }, [clearScenarioTimers, stopAudioNow, dismissSelectionToast]);

  const openContextualRadar = useCallback(
    (epcCode: string, returnPath: string) => {
      clearScenarioTimers();
      stopAudioNow();
      sessionControllerRef.current.clearSession();
      setActiveSession(null);
      setPendingWarning(null);
      dismissSelectionToast();
      setContextualReturnPath(returnPath);

      const trimmed = epcCode.trim();
      setInputText(trimmed);

      const lookup = resolveContextualTargetEpcByCode(dataset, trimmed);
      if (lookup.status === 'EXACT_MATCH' && lookup.target) {
        setSelectedTarget(lookup.target);
        setInputText(lookup.target.epcCode);
        setSelectionState(RadarTargetSelectionState.TARGET_SELECTED);
        setUnknownErrorCode(null);
      } else {
        setSelectedTarget(null);
        setSelectionState(RadarTargetSelectionState.TARGET_NOT_FOUND);
        setUnknownErrorCode(trimmed);
      }
    },
    [clearScenarioTimers, stopAudioNow, dismissSelectionToast, dataset]
  );

  const clearContextualReturnPath = useCallback(() => {
    setContextualReturnPath(null);
  }, []);

  const value = useMemo<EpcRadarContextValue>(
    () => ({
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
      activeSession,
      activeScenario,
      audioStatus,
      handleInputChange,
      commitManualInput,
      selectTargetFromDropdown,
      applyQrResolution,
      attemptStartRadar,
      cancelWarningDialog,
      confirmWarningAndStartRadar,
      selectRadarScenario,
      injectManualSignal,
      stopRadarKeepTarget,
      resetForAnotherEpc,
      contextualReturnPath,
      openContextualRadar,
      clearContextualReturnPath,
    }),
    [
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
      activeSession,
      activeScenario,
      audioStatus,
      handleInputChange,
      commitManualInput,
      selectTargetFromDropdown,
      applyQrResolution,
      attemptStartRadar,
      cancelWarningDialog,
      confirmWarningAndStartRadar,
      selectRadarScenario,
      injectManualSignal,
      stopRadarKeepTarget,
      resetForAnotherEpc,
      contextualReturnPath,
      openContextualRadar,
      clearContextualReturnPath,
    ]
  );

  return (
    <EpcRadarContext.Provider value={value}>
      {children}
    </EpcRadarContext.Provider>
  );
};

export function useEpcRadar(): EpcRadarContextValue {
  const ctx = useContext(EpcRadarContext);
  if (!ctx) {
    throw new Error('useEpcRadar must be used within EpcRadarProvider.');
  }
  return ctx;
}
