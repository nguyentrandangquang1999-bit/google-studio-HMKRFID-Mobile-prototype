import {
  ArrowRight,
  CheckCircle2,
  Trash2,
  X as CloseIcon,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  useEpcFeedbackToast,
  useEpcSearchState,
} from '../../../components/shared/EpcListStandardControls';
import {
  FloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  RawScannerStatusCard,
  RawScanningEpcListSection,
} from '../../../components/shared/RawScanningEpcListSection';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import { RecordedEpc } from '../../../domain/models/transfer';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
  ReturnToListGuardDecisionKind,
} from '../../../services/navigation/returnToListPolicy';
import { selectAutomaticScanScenario } from '../../../services/scanner/autoScanSimulationService';
import {
  collectAllKnownDatasetEpcCodes,
  ContinuousRfidScanStream,
} from '../../../services/scanner/continuousRfidStream';
import {
  allowRescanSuppressedEpcs,
  appendRawScanObservation,
  createEmptyRawScanSessionBuffer,
  normalizeRawScanEpc,
  RawScanObservation,
  RawScanSessionBufferState,
  removeRawScanObservations,
} from '../../../services/scanner/rawScanSessionUtils';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import { TransferConfirmationDialog } from '../components/TransferConfirmationDialog';
import { P1_ROUTE_PATHS } from '../p1Routes';
import { ScannerQueueController } from '../services/scannerQueueController';
import {
  buildP1RealisticScanScenarios,
  P1RealisticScanScenarioDefinition,
} from '../services/transferFixtureProvider';
import { classifyEpcForP1 } from '../services/transferScanValidator';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

const P1_SIMULATION_MICRO_BATCH_SIZE = 3;
const P1_SIMULATION_TICK_MS = 220;

/**
 * P1 Raw RFID Scanner Screen (Phase 07 R2.7 + Phase 08 Refinements #03 & #06)
 * - Pure Raw Scanning presentation: single neutral Raw EPC List (NO validation/SKU classification,
 *   NO "Không xác định" text, NO Result Tabs during scanning).
 * - High-density multi-batch automatic simulation (~15-30 unique EPCs/session depending on dataset),
 *   NO manual scenario selector, immediate stop on Dừng Quét / unmount.
 * - Direct Recording flow: tapping "Ghi nhận" deterministically validates retained observations
 *   (all-valid, mixed, or 100% all-invalid), locks against double-submission, and navigates
 *   directly to the Business Result Screen without any legacy Hợp lệ/Lỗi popup or spurious
 *   "Hủy quét?" confirmation.
 */
export const TransferScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    workingDraft,
    mergeRecordedEpcs,
    saveDraft,
    discardWorkingDraft,
    setHasPendingScanAttempt,
    isMutating,
  } = useTransferWorkflow();

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [scanBuffer, setScanBuffer] = useState<RawScanSessionBufferState>(() =>
    createEmptyRawScanSessionBuffer()
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [listModalOpen, setListModalOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
  const [returnSaveError, setReturnSaveError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const {
    searchQuery,
    searchMode,
    setManualSearchQuery,
    applyQrSearchResult,
    clearSearch,
    qrOpenToken,
    requestOpenQrScanner,
  } = useEpcSearchState('');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const { feedback: uxFeedback, showFeedback } = useEpcFeedbackToast();

  const nextTickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const sessionScenarioRef = useRef<P1RealisticScanScenarioDefinition | null>(
    null
  );
  const queueRef = useRef<ScannerQueueController>(
    new ScannerQueueController([], [])
  );
  const continuousStreamRef = useRef<ContinuousRfidScanStream | null>(null);
  const scanBufferRef = useRef<RawScanSessionBufferState>(scanBuffer);
  scanBufferRef.current = scanBuffer;
  const isRecordingRef = useRef<boolean>(false);
  /** True once Ghi nhận succeeded or Cancel was confirmed so effects never re-arm pending scan guard */
  const exitCommittedRef = useRef<boolean>(false);

  const clearScheduledTick = useCallback(() => {
    if (nextTickTimerRef.current !== null) {
      clearTimeout(nextTickTimerRef.current);
      nextTickTimerRef.current = null;
    }
  }, []);

  // Sync pending unrecorded scan state with TransferWorkflowContext for P1-F09 navigation guards
  useEffect(() => {
    if (exitCommittedRef.current) return;
    setHasPendingScanAttempt(scanBuffer.observations.length > 0);
  }, [scanBuffer.observations.length, setHasPendingScanAttempt]);

  // Initialize Foundation ScanSimulationService session on mount and clean up safely on unmount
  useEffect(() => {
    if (!workingDraft) return;
    exitCommittedRef.current = false;

    const session = scanSimulationService.createSession({
      moduleId: 'P1',
      mode: ScannerMode.RFID,
      warehouseId: workingDraft.sourceWarehouseId,
      documentContextId: workingDraft.documentId ?? undefined,
    });
    sessionIdRef.current = session.sessionId;
    setSessionId(session.sessionId);
    setSessionState(session.state);

    return () => {
      clearScheduledTick();
      queueRef.current.cancel();
      setHasPendingScanAttempt(false);
      const activeId = sessionIdRef.current;
      if (activeId) {
        const latest = scanSimulationService.getSession(activeId);
        if (
          latest &&
          latest.state !== ScanSessionState.STOPPED &&
          latest.state !== ScanSessionState.CANCELLED
        ) {
          try {
            scanSimulationService.cancel(activeId);
          } catch {
            // Terminal session already closed
          }
        }
      }
    };
  }, [
    workingDraft?.sourceWarehouseId,
    workingDraft?.documentId,
    clearScheduledTick,
    setHasPendingScanAttempt,
  ]);

  // Pure raw observations (ZERO validation status, ZERO SKU/unknown classification during capture)
  const rawObservations = useMemo<RawScanObservation[]>(() => {
    return scanBuffer.observations.map((obs) => ({
      observationId: obs.observationId,
      epcCode: obs.epcCode,
      capturedAt: obs.capturedAt,
      sequenceOrder: obs.sequenceOrder,
      rawEventId: obs.rawEventId,
      skuCode: null,
      skuName: null,
      removable: true,
    }));
  }, [scanBuffer.observations]);

  if (!workingDraft) {
    return (
      <MobileAppShell screenId="P1-SCANNER-FALLBACK">
        <AppHeader
          title="Quét EPC (Chuyển hàng)"
          variant="submenu"
          onBack={() => onNavigate(P1_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 flex flex-col items-center justify-center px-[20px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không có phiếu chuyển đang hoạt động
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P1_ROUTE_PATHS.LIST)}
            className="mt-[14px] px-[16px] h-[42px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách Chuyển hàng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const sourceWarehouseName =
    dataset.warehouses.find((w) => w.id === workingDraft.sourceWarehouseId)
      ?.name ?? workingDraft.sourceWarehouseId;
  const destinationWarehouseName =
    dataset.warehouses.find(
      (w) => w.id === workingDraft.destinationWarehouseId
    )?.name ??
    workingDraft.destinationWarehouseId ??
    'Chưa chọn kho đến';

  const processInjectedBatch = (
    rawCodes: string[],
    activeSessionId: string
  ) => {
    const currentSession = scanSimulationService.getSession(activeSessionId);
    if (!currentSession || currentSession.state !== ScanSessionState.SCANNING) {
      return;
    }

    const injectedEvents: Array<{
      epcCode: string;
      capturedAt: string;
      rawEventId: string;
    }> = [];

    for (const rawCode of rawCodes) {
      const event = scanSimulationService.injectScanEvent({
        sessionId: activeSessionId,
        rawValue: rawCode,
      });
      injectedEvents.push({
        epcCode: event.rawValue.trim(),
        capturedAt: event.capturedAt,
        rawEventId: event.scanEventId,
      });
    }

    if (injectedEvents.length === 0) return;

    setScanBuffer((prev) => {
      let nextState = prev;
      for (const ev of injectedEvents) {
        nextState = appendRawScanObservation(
          nextState,
          {
            epcCode: ev.epcCode,
            skuCode: null,
            skuName: null,
            capturedAt: ev.capturedAt,
            rawEventId: ev.rawEventId,
          },
          { deduplicateByEpc: true, newestFirst: true }
        ).state;
      }
      return nextState;
    });
  };

  const scheduleNextQueuedEmission = (activeSessionId: string) => {
    clearScheduledTick();
    const current = scanSimulationService.getSession(activeSessionId);
    if (!current || current.state !== ScanSessionState.SCANNING) {
      return;
    }

    nextTickTimerRef.current = setTimeout(() => {
      nextTickTimerRef.current = null;
      const latest = scanSimulationService.getSession(activeSessionId);
      if (!latest || latest.state !== ScanSessionState.SCANNING) {
        return;
      }

      const batch: string[] = [];
      for (let i = 0; i < P1_SIMULATION_MICRO_BATCH_SIZE; i += 1) {
        if (
          !queueRef.current.hasNextInActiveWave() &&
          queueRef.current.getRemainingTotal() > 0
        ) {
          queueRef.current.resume();
        }
        const nextCode = queueRef.current.takeNext();
        if (nextCode === null) break;
        batch.push(nextCode);
      }

      // Once prioritized scenario burst finishes, keep generating raw EPCs continuously until user taps "Dừng Quét"
      if (batch.length === 0 && continuousStreamRef.current) {
        const excluded = new Set<string>();
        for (const obs of scanBufferRef.current.observations) {
          excluded.add(normalizeRawScanEpc(obs.epcCode));
        }
        for (const sup of scanBufferRef.current.suppressedEpcCodes) {
          excluded.add(normalizeRawScanEpc(sup));
        }
        for (const rec of workingDraft.recordedEpcs) {
          excluded.add(normalizeRawScanEpc(rec.epcCode));
        }
        const nextContinuousCode =
          continuousStreamRef.current.nextCode(excluded);
        batch.push(nextContinuousCode);
      }

      if (batch.length > 0) {
        processInjectedBatch(batch, activeSessionId);
      }

      const postSession = scanSimulationService.getSession(activeSessionId);
      if (postSession && postSession.state === ScanSessionState.SCANNING) {
        scheduleNextQueuedEmission(activeSessionId);
      }
    }, P1_SIMULATION_TICK_MS);
  };

  const handleStartScan = () => {
    if (!sessionId || isRecordingRef.current) return;

    const existingDraftEpcCodes = workingDraft.recordedEpcs.map(
      (e) => e.epcCode
    );
    const alreadyRecordedSet = new Set(
      existingDraftEpcCodes.map((c) => normalizeRawScanEpc(c))
    );
    const realisticScenarios = buildP1RealisticScanScenarios(
      dataset,
      workingDraft.sourceWarehouseId,
      existingDraftEpcCodes
    );

    const chosen =
      selectAutomaticScanScenario(realisticScenarios, {
        moduleKey: 'P1_TRANSFER_OUT_RFID_DENSE',
        hasObservations: (sc) =>
          sc.initialBurst.length > 0 || sc.resumeBurst.length > 0,
      }) ?? realisticScenarios[0];

    const freshInitialBurst = (chosen ? chosen.initialBurst : []).filter(
      (code) => !alreadyRecordedSet.has(normalizeRawScanEpc(code))
    );
    const freshResumeBurst = (chosen ? chosen.resumeBurst : []).filter(
      (code) => !alreadyRecordedSet.has(normalizeRawScanEpc(code))
    );

    const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
    const unrecordedSourceCodes = dataset.epcs
      .filter(
        (e) =>
          e.warehouseId === workingDraft.sourceWarehouseId &&
          !alreadyRecordedSet.has(normalizeRawScanEpc(e.epcCode))
      )
      .map((e) => e.epcCode);

    sessionScenarioRef.current = chosen ?? null;
    continuousStreamRef.current = new ContinuousRfidScanStream({
      seedCodes: [
        ...freshInitialBurst,
        ...freshResumeBurst,
        ...unrecordedSourceCodes,
        ...realisticScenarios.flatMap((sc) => [
          ...sc.initialBurst,
          ...sc.resumeBurst,
        ]),
      ],
      fallbackDatasetCodes: allKnownCodes,
      knownCodes: allKnownCodes,
      modulePrefix: 'P1',
    });

    queueRef.current.reset(freshInitialBurst, freshResumeBurst);

    const updated = scanSimulationService.start(sessionId);
    setSessionState(updated.state);
    queueRef.current.start();
    scheduleNextQueuedEmission(sessionId);
  };

  const handlePauseScan = () => {
    if (!sessionId) return;
    clearScheduledTick();
    queueRef.current.pause();
    const current = scanSimulationService.getSession(sessionId);
    if (current && current.state === ScanSessionState.SCANNING) {
      const updated = scanSimulationService.pause(sessionId);
      setSessionState(updated.state);
    }
  };

  const handleResumeScan = () => {
    if (!sessionId || isRecordingRef.current) return;
    const updated = scanSimulationService.resume(sessionId);
    setSessionState(updated.state);
    if (!continuousStreamRef.current) {
      const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
      continuousStreamRef.current = new ContinuousRfidScanStream({
        seedCodes: sessionScenarioRef.current
          ? [
              ...sessionScenarioRef.current.initialBurst,
              ...sessionScenarioRef.current.resumeBurst,
            ]
          : [],
        fallbackDatasetCodes: allKnownCodes,
        knownCodes: allKnownCodes,
        modulePrefix: 'P1',
      });
    }
    if (queueRef.current.getRemainingTotal() > 0) {
      queueRef.current.resume();
    }
    scheduleNextQueuedEmission(sessionId);
  };

  const handlePrimaryScanToggle = () => {
    if (sessionState === ScanSessionState.SCANNING) {
      handlePauseScan();
    } else if (sessionState === ScanSessionState.PAUSED) {
      handleResumeScan();
    } else {
      handleStartScan();
    }
  };

  const handleConfirmRemoveSingle = (obs: RawScanObservation) => {
    setScanBuffer((prev) =>
      removeRawScanObservations(prev, [obs.observationId]).state
    );
    return { ok: true, message: 'Đã xóa EPC khỏi phiên quét.' };
  };

  const handleConfirmRemoveBulk = (items: RawScanObservation[]) => {
    const ids = items.map((i) => i.observationId);
    setScanBuffer((prev) => removeRawScanObservations(prev, ids).state);
    return {
      ok: true,
      message: `Đã loại bỏ ${items.length} EPC khỏi phiên quét.`,
    };
  };

  const handleAllowRescanSuppressed = () => {
    setScanBuffer((prev) => allowRescanSuppressedEpcs(prev).state);
  };

  /**
   * Direct Recording Flow (Phase 08 Refinement #06 REQ-03):
   * - No legacy pre-record "Ghi nhận EPC đã quét? Hợp lệ/Lỗi" popup.
   * - Synchronous lock prevents double-submission.
   * - Deterministically classifies ALL retained raw observations (all-valid, mixed, or 100% all-invalid).
   * - On failure: keeps ALL scanned EPCs intact, shows error feedback, allows retry without triggering cancel.
   * - On success: clears pending scan guard synchronously BEFORE navigating to Editor so NO spurious "Hủy quét?" popup appears.
   */
  const handleDirectRecord = () => {
    if (
      isRecordingRef.current ||
      sessionState !== ScanSessionState.PAUSED ||
      scanBuffer.observations.length === 0
    ) {
      return;
    }

    isRecordingRef.current = true;
    setIsRecording(true);
    clearScheduledTick();

    try {
      const orderedObservations = [...scanBuffer.observations].sort(
        (a, b) => a.sequenceOrder - b.sequenceOrder
      );

      // Deterministic classification happens strictly at Recording time (NOT during raw capture)
      const classifiedRetainedEpcs: RecordedEpc[] = orderedObservations.map(
        (obs) =>
          classifyEpcForP1(
            dataset,
            obs.epcCode,
            workingDraft.sourceWarehouseId,
            obs.capturedAt,
            workingDraft.documentId,
            workingDraft.transferOrigin ?? 'USER_CREATED'
          )
      );

      const recordRes = mergeRecordedEpcs(classifiedRetainedEpcs);
      if (!recordRes.success) {
        // Keep all scanned EPCs intact for retry; do NOT trigger cancel flow
        showFeedback(
          'error',
          recordRes.errorMessage ??
            'Không thể ghi nhận EPC đã quét. Vui lòng thử lại.'
        );
        return;
      }

      // Mark committed exit synchronously before navigation so neither effects nor App navigationGuard trigger "Hủy quét?"
      exitCommittedRef.current = true;
      queueRef.current.cancel();
      if (sessionId) {
        const current = scanSimulationService.getSession(sessionId);
        if (
          current &&
          (current.state === ScanSessionState.SCANNING ||
            current.state === ScanSessionState.PAUSED)
        ) {
          const stopped = scanSimulationService.stop(sessionId);
          setSessionState(stopped.state);
        }
      }
      setHasPendingScanAttempt(false);
      onNavigate(P1_ROUTE_PATHS.EDITOR);
    } finally {
      if (!exitCommittedRef.current) {
        isRecordingRef.current = false;
        setIsRecording(false);
      }
    }
  };

  const handleRequestCancel = () => {
    if (sessionState === ScanSessionState.SCANNING || isRecordingRef.current) {
      return;
    }
    if (scanBuffer.observations.length === 0) {
      handleConfirmCancel();
      return;
    }
    clearScheduledTick();
    setCancelDialogOpen(true);
  };

  const handleHeaderBack = () => {
    if (isRecordingRef.current) return;
    clearScheduledTick();
    if (sessionId && sessionState === ScanSessionState.SCANNING) {
      queueRef.current.pause();
      const paused = scanSimulationService.pause(sessionId);
      setSessionState(paused.state);
    }
    if (scanBuffer.observations.length === 0) {
      handleConfirmCancel();
      return;
    }
    setCancelDialogOpen(true);
  };

  const handleConfirmCancel = () => {
    exitCommittedRef.current = true;
    clearScheduledTick();
    queueRef.current.cancel();
    if (sessionId) {
      const current = scanSimulationService.getSession(sessionId);
      if (
        current &&
        current.state !== ScanSessionState.STOPPED &&
        current.state !== ScanSessionState.CANCELLED
      ) {
        const cancelled = scanSimulationService.cancel(sessionId);
        setSessionState(cancelled.state);
      }
    }
    setCancelDialogOpen(false);
    setHasPendingScanAttempt(false);
    onNavigate(P1_ROUTE_PATHS.EDITOR);
  };

  const isScanning = sessionState === ScanSessionState.SCANNING;
  const totalCount = scanBuffer.observations.length;
  const selectedCount = selectedIds.size;
  const canRecord =
    !isRecording &&
    sessionState === ScanSessionState.PAUSED &&
    totalCount > 0;
  const canCancel = !isRecording && sessionState !== ScanSessionState.SCANNING;

  const sourceNodeId =
    sessionState === ScanSessionState.IDLE
      ? '371:4'
      : sessionState === ScanSessionState.PAUSED
        ? '371:216'
        : '371:58';

  const p1ListPath = resolveModuleReturnDestination('P1');

  const stopScannerForExit = () => {
    clearScheduledTick();
    if (sessionId) {
      const current = scanSimulationService.getSession(sessionId);
      if (
        current &&
        current.state !== ScanSessionState.STOPPED &&
        current.state !== ScanSessionState.CANCELLED
      ) {
        const cancelled = scanSimulationService.cancel(sessionId);
        setSessionState(cancelled.state);
      }
    }
    setHasPendingScanAttempt(false);
  };

  const handleRequestReturnToList = () => {
    if (isRecording) return;
    setReturnSaveError(null);
    if (isScanning) {
      handlePauseScan();
    }
    const decision = evaluateReturnToListGuard({
      hasUnrecordedScanData: totalCount > 0,
      lifecycle: 'DRAFT',
      isPersistedDraft: Boolean(workingDraft?.documentId),
      isDirty: Boolean(workingDraft?.isDirty),
      canSaveDraft: Boolean(workingDraft && (workingDraft.recordedEpcs.length > 0 || workingDraft.nonRfidLines.length > 0)),
    });
    if (decision.kind === 'DIRECT_NAVIGATE') {
      stopScannerForExit();
      discardWorkingDraft();
      onNavigate(p1ListPath);
      return;
    }
    setReturnGuardKind(decision.kind);
  };

  const handleReturnSaveAndExit = () => {
    setReturnSaveError(null);
    stopScannerForExit();
    const res = saveDraft();
    if (!res.success) {
      setReturnSaveError(
        res.errorMessage ?? 'Không thể lưu tạm phiếu chuyển. Vui lòng thử lại.'
      );
      return;
    }
    setReturnGuardKind(null);
    onNavigate(p1ListPath);
  };

  const handleReturnDiscardAndExit = () => {
    setReturnSaveError(null);
    setReturnGuardKind(null);
    stopScannerForExit();
    discardWorkingDraft();
    onNavigate(p1ListPath);
  };

  const fabActions: FloatingActionItem[] = [
    ...(selectedCount > 0
      ? [
          {
            id: 'p1-scan-bulk-delete',
            label: `Xóa đã chọn (${selectedCount})`,
            icon: <Trash2 className="w-[17px] h-[17px]" />,
            onClick: () => setBulkConfirmOpen(true),
            variant: 'destructive' as const,
            disabled: isRecording,
          },
        ]
      : []),
    {
      id: 'p1-scan-record',
      label: isRecording ? 'Đang ghi nhận...' : `Ghi nhận (${totalCount} EPC)`,
      icon: <CheckCircle2 className="w-[17px] h-[17px]" />,
      onClick: handleDirectRecord,
      variant: 'primary' as const,
      disabled: !canRecord,
      disabledReason: !canRecord
        ? isRecording
          ? 'Đang xử lý ghi nhận EPC...'
          : sessionState === ScanSessionState.SCANNING
            ? 'Vui lòng dừng quét trước khi ghi nhận'
            : 'Chưa có EPC nào để ghi nhận'
        : undefined,
    },
    {
      id: 'p1-scan-cancel',
      label: 'Hủy',
      icon: <CloseIcon className="w-[17px] h-[17px]" />,
      onClick: handleRequestCancel,
      variant: 'secondary' as const,
      disabled: !canCancel,
    },
    createReturnToListFabAction(handleRequestReturnToList, {
      id: 'p1-scan-return-to-list',
      disabled: isRecording,
    }),
  ];

  return (
    <MobileAppShell
      screenId="P1-TRANSFER-RFID-SCANNER"
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title="Quét EPC (Chuyển hàng)"
        variant="submenu"
        onBack={handleHeaderBack}
        backAriaLabel="Hủy và quay lại phiếu chuyển"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 flex flex-col min-h-0 bg-[#F9FAFB] px-[16px] pt-[12px] pb-[calc(12px+env(safe-area-inset-bottom,0px))] gap-[12px]">
        {/* P1-specific Business Context Card (Kho đi -> Kho đến) */}
        <section className="shrink-0 rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[11px] space-y-[4px]">
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#1447E6]">
              Luồng chuyển hàng RFID
            </span>
            {workingDraft.documentCode && (
              <span className="text-[12px] font-mono font-bold text-[#1C398E]">
                {workingDraft.documentCode}
              </span>
            )}
          </div>
          <div className="flex items-center gap-[6px] text-[12px] font-medium text-[#1E3A8A] flex-wrap">
            <span className="font-semibold">{sourceWarehouseName}</span>
            <ArrowRight className="w-[13px] h-[13px] shrink-0 text-[#155DFC]" />
            <span className="font-semibold">{destinationWarehouseName}</span>
          </div>
        </section>

        {/* Standardized Scanner Status + Counter + Direct Scan CTA */}
        <div className="shrink-0">
          <RawScannerStatusCard
            scanState={sessionState}
            scannedCount={totalCount}
            onPrimaryScanToggle={handlePrimaryScanToggle}
            primaryButtonDisabled={isRecording}
          />
        </div>

        {/* Pure Raw EPC List (NO validation classification, NO "Không xác định", NO Result Tabs) */}
        <RawScanningEpcListSection
          observations={rawObservations}
          isScanning={isScanning}
          onPauseScannerForRemoval={handlePauseScan}
          suppressedEpcCodes={scanBuffer.suppressedEpcCodes}
          onAllowRescanSuppressed={handleAllowRescanSuppressed}
          searchQuery={searchQuery}
          searchMode={searchMode}
          onManualSearchChange={setManualSearchQuery}
          onQrScanResult={applyQrSearchResult}
          onClearSearch={clearSearch}
          qrOpenToken={qrOpenToken}
          onRequestOpenQrScanner={requestOpenQrScanner}
          qrContextLabel="Danh sách EPC đang quét (Chuyển hàng)"
          onQrScannerOpenChange={setQrModalOpen}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          bulkDeleteOpen={bulkConfirmOpen}
          onBulkDeleteOpenChange={setBulkConfirmOpen}
          onConfirmRemoveSingle={handleConfirmRemoveSingle}
          onConfirmRemoveBulk={handleConfirmRemoveBulk}
          feedback={uxFeedback}
          showFeedback={showFeedback}
          onModalVisibilityChange={setListModalOpen}
          disabled={isRecording}
          hideSkuMetadataLine
          emptyStateText='Chưa có EPC nào được quét. Nhấn "Bắt đầu Quét" để thu nhận EPC.'
        />
      </main>

      {/* Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={fabActions}
        selectionBadgeCount={selectedCount}
        hidden={
          bulkConfirmOpen ||
          cancelDialogOpen ||
          Boolean(returnGuardKind) ||
          qrModalOpen ||
          listModalOpen
        }
      />

      {/* Cancel Scan Confirmation Dialog (Genuine Cancel / Back with unrecorded observations only) */}
      <TransferConfirmationDialog
        open={cancelDialogOpen}
        title="Hủy quét?"
        sourceNodeId="192:115"
        description="Tất cả EPC đã quét sẽ không được ghi nhận."
        confirmLabel="Hủy quét"
        cancelLabel="Không"
        confirmTone="danger"
        buttonLayout="stacked"
        onCancel={() => setCancelDialogOpen(false)}
        onConfirm={handleConfirmCancel}
      />

      <ReturnToListGuardDialog
        open={Boolean(returnGuardKind)}
        kind={returnGuardKind}
        canSaveDraft={Boolean(
          workingDraft &&
            (workingDraft.recordedEpcs.length > 0 ||
              workingDraft.nonRfidLines.length > 0)
        )}
        documentCode={workingDraft?.documentCode}
        saveError={returnSaveError}
        isSaving={isMutating}
        onStay={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
        }}
        onSaveAndReturn={handleReturnSaveAndExit}
        onDiscardAndReturn={handleReturnDiscardAndExit}
        onConfirmCleanDraftReturn={handleReturnDiscardAndExit}
      />
    </MobileAppShell>
  );
};
