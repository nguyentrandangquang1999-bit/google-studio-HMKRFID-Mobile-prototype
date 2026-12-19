import {
  CheckCircle2,
  Loader2,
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
  GlobalFloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import {
  RawScannerStatusCard,
  RawScanningEpcListSection,
} from '../../../components/shared/RawScanningEpcListSection';
import {
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
import { StocktakeStatus } from '../../../domain/models/stocktake';
import {
  collectAllKnownDatasetEpcCodes,
  ContinuousRfidScanStream,
} from '../../../services/scanner/continuousRfidStream';
import {
  allowRescanSuppressedEpcs,
  appendRawScanObservation,
  createEmptyRawScanSessionBuffer,
  extractRetainedEpcCodes,
  normalizeRawScanEpc,
  RawScanObservation,
  RawScanSessionBufferState,
  removeRawScanObservations,
} from '../../../services/scanner/rawScanSessionUtils';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { selectAutomaticScanScenario } from '../../../services/scanner/autoScanSimulationService';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { ScannerQueueController } from '../../transfer-out/services/scannerQueueController';
import { P5_ROUTE_PATHS } from '../p5Routes';
import {
  buildP5AutomaticScanScenarios,
  P5ScanScenarioDefinition,
  P5ScanScenarioId,
} from '../services/stocktakeFixtureProvider';
import {
  StocktakeDuplicateConflictItem,
  StocktakeDuplicateResolution,
} from '../services/stocktakeWorkflowService';
import { useStocktake } from '../state/StocktakeContext';

/**
 * P5 Stocktake Per-Location RFID Scanner Screen (Phase 07 R2.7 Standardized)
 * Sources: 2459:449, 2459:498, 2459:591, 2459:686.
 * Authorities: HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0, HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0.
 * - Single unified Raw EPC List (NO Result Tabs during scanning).
 * - Single & Bulk EPC removal with active-scan pause, removed EPC suppression, and deliberate re-scan.
 * - Preserves Immutable Expected Snapshot: removing EPCs during scanning NEVER mutates snapshot
 *   or auto-marks LOST; removing all EPCs requires explicit empty-scan confirmation (AC-14, AC-15).
 */
export const StocktakeRfidScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    activeDocument,
    activeLocationId,
    analyzeCapturedBatch,
    setHasPendingScanAttempt,
    showToast,
  } = useStocktake();

  const locationEntry = useMemo(
    () =>
      activeDocument?.selectedLocations.find(
        (l) => l.locationId === activeLocationId
      ) ?? null,
    [activeDocument, activeLocationId]
  );

  const scenarios = useMemo(() => {
    if (!activeDocument || !locationEntry) return [];
    return buildP5AutomaticScanScenarios(dataset, {
      activeWarehouseId: activeWarehouse.id,
      document: activeDocument,
      locationEntry,
    });
  }, [dataset, activeWarehouse.id, activeDocument, locationEntry]);

  const [scanState, setScanState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [hasCompletedAttempt, setHasCompletedAttempt] = useState(false);
  const [scanBuffer, setScanBuffer] = useState<RawScanSessionBufferState>(() =>
    createEmptyRawScanSessionBuffer()
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [listModalOpen, setListModalOpen] = useState(false);
  const [analyzingLoading, setAnalyzingLoading] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [zeroConfirmOpen, setZeroConfirmOpen] = useState<boolean>(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState<boolean>(false);
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);
  const [pendingDuplicateConflicts, setPendingDuplicateConflicts] = useState<
    StocktakeDuplicateConflictItem[]
  >([]);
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
  const { feedback, showFeedback } = useEpcFeedbackToast();

  const sessionIdRef = useRef<string | null>(null);
  const sessionScenarioRef = useRef<P5ScanScenarioDefinition | null>(null);
  const queueRef = useRef<ScannerQueueController | null>(null);
  const continuousStreamRef = useRef<ContinuousRfidScanStream | null>(null);
  const scanBufferRef = useRef<RawScanSessionBufferState>(scanBuffer);
  scanBufferRef.current = scanBuffer;
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const analyzingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync guard ref to active unrecorded captures in non-terminal states
  useEffect(() => {
    const isTerminal =
      scanState === ScanSessionState.STOPPED ||
      scanState === ScanSessionState.CANCELLED;
    setHasPendingScanAttempt(
      !isTerminal &&
        (scanBuffer.observations.length > 0 ||
          scanState === ScanSessionState.SCANNING)
    );
  }, [scanBuffer.observations.length, scanState, setHasPendingScanAttempt]);

  // Cleanup timers and non-terminal scan session on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (analyzingTimerRef.current) {
        clearTimeout(analyzingTimerRef.current);
        analyzingTimerRef.current = null;
      }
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
      setHasPendingScanAttempt(false);
    };
  }, [setHasPendingScanAttempt]);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const ingestRawEpcCode = useCallback((rawCode: string) => {
    const trimmed = rawCode.trim();
    if (!trimmed) return;
    if (sessionIdRef.current) {
      const s = scanSimulationService.getSession(sessionIdRef.current);
      if (s && s.state === ScanSessionState.SCANNING) {
        scanSimulationService.injectScanEvent({
          sessionId: sessionIdRef.current,
          rawValue: trimmed,
        });
      }
    }

    setScanBuffer((prev) =>
      appendRawScanObservation(
        prev,
        {
          epcCode: trimmed,
          skuCode: null,
          skuName: null,
          statusTone: 'neutral',
        },
        { deduplicateByEpc: true, newestFirst: true }
      ).state
    );
  }, []);

  const drainQueueTick = useCallback(() => {
    if (!sessionIdRef.current) {
      stopTimer();
      return;
    }
    const current = scanSimulationService.getSession(sessionIdRef.current);
    if (!current || current.state !== ScanSessionState.SCANNING) {
      stopTimer();
      return;
    }

    const queue = queueRef.current;
    if (
      queue &&
      !queue.hasNextInActiveWave() &&
      queue.getRemainingTotal() > 0
    ) {
      queue.resume();
    }

    let nextCode = queue ? queue.takeNext() : null;
    if (!nextCode && continuousStreamRef.current) {
      const excluded = new Set<string>();
      for (const obs of scanBufferRef.current.observations) {
        excluded.add(normalizeRawScanEpc(obs.epcCode));
      }
      for (const sup of scanBufferRef.current.suppressedEpcCodes) {
        excluded.add(normalizeRawScanEpc(sup));
      }
      const priorRecordedCodes =
        locationEntry?.draftWorkingResult?.rawObservedEpcCodes ??
        locationEntry?.confirmedResult?.rawObservedEpcCodes ??
        [];
      for (const recCode of priorRecordedCodes) {
        excluded.add(normalizeRawScanEpc(recCode));
      }
      nextCode = continuousStreamRef.current.nextCode(excluded);
    }

    if (nextCode) {
      ingestRawEpcCode(nextCode);
    }
  }, [
    ingestRawEpcCode,
    locationEntry?.confirmedResult?.rawObservedEpcCodes,
    locationEntry?.draftWorkingResult?.rawObservedEpcCodes,
    stopTimer,
  ]);

  const handleStartScan = () => {
    if (!locationEntry || !activeDocument) return;
    stopTimer();
    setAnalysisError(null);

    // REQ-01: Exclude artificial QC failure-injection & empty presets during automatic simulation
    const chosen =
      selectAutomaticScanScenario(scenarios, {
        moduleKey: 'P5_STOCKTAKE_RFID',
        excludeIds: [
          P5ScanScenarioId.P5_ANALYSIS_FAILURE,
          P5ScanScenarioId.P5_EMPTY_LOCATION,
        ],
        hasObservations: (sc) =>
          sc.initialBurst.length > 0 || sc.resumeBurst.length > 0,
      }) ??
      scenarios.find((s) => !s.injectAnalysisFailure) ??
      scenarios[0] ??
      null;

    sessionScenarioRef.current = chosen;

    const priorRecordedSet = new Set<string>(
      (
        locationEntry.draftWorkingResult?.rawObservedEpcCodes ??
        locationEntry.confirmedResult?.rawObservedEpcCodes ??
        []
      ).map((c) => normalizeRawScanEpc(c))
    );

    const freshInitialBurst = (chosen ? chosen.initialBurst : []).filter(
      (code) => !priorRecordedSet.has(normalizeRawScanEpc(code))
    );
    const freshResumeBurst = (chosen ? chosen.resumeBurst : []).filter(
      (code) => !priorRecordedSet.has(normalizeRawScanEpc(code))
    );

    const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
    const snapshotCodes = (locationEntry.expectedEpcs ?? [])
      .map((e) => e.epcCode)
      .filter((code) => !priorRecordedSet.has(normalizeRawScanEpc(code)));
    const unrecordedWarehouseCodes = dataset.epcs
      .filter(
        (e) =>
          e.warehouseId === activeWarehouse.id &&
          !priorRecordedSet.has(normalizeRawScanEpc(e.epcCode))
      )
      .map((e) => e.epcCode);

    continuousStreamRef.current = new ContinuousRfidScanStream({
      seedCodes: [
        ...freshInitialBurst,
        ...freshResumeBurst,
        ...snapshotCodes,
        ...unrecordedWarehouseCodes,
        ...scenarios
          .filter((s) => !s.injectAnalysisFailure)
          .flatMap((sc) => [...sc.initialBurst, ...sc.resumeBurst]),
      ],
      fallbackDatasetCodes: allKnownCodes,
      knownCodes: allKnownCodes,
      modulePrefix: 'P5',
    });

    const session = scanSimulationService.createSession({
      moduleId: 'P5',
      mode: ScannerMode.RFID,
      warehouseId: activeWarehouse.id,
      documentContextId: `${activeDocument.id}:${locationEntry.locationId}`,
    });
    sessionIdRef.current = session.sessionId;
    scanSimulationService.start(session.sessionId);

    const queue = new ScannerQueueController(
      freshInitialBurst,
      freshResumeBurst
    );
    queue.start();
    queueRef.current = queue;

    setScanState(ScanSessionState.SCANNING);
    drainQueueTick();
    timerRef.current = setInterval(drainQueueTick, 220);
  };

  const handlePauseScan = useCallback(() => {
    stopTimer();
    if (sessionIdRef.current) {
      const current = scanSimulationService.getSession(sessionIdRef.current);
      if (current && current.state === ScanSessionState.SCANNING) {
        scanSimulationService.pause(sessionIdRef.current);
      }
    }
    queueRef.current?.pause();
    setScanState(ScanSessionState.PAUSED);
    setHasCompletedAttempt(true);
  }, [stopTimer]);

  const handleResumeScan = () => {
    if (!sessionIdRef.current) return;
    const current = scanSimulationService.getSession(sessionIdRef.current);
    if (!current || current.state !== ScanSessionState.PAUSED) return;

    stopTimer();
    setAnalysisError(null);
    if (!continuousStreamRef.current) {
      const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
      continuousStreamRef.current = new ContinuousRfidScanStream({
        seedCodes: scenarios
          .filter((s) => !s.injectAnalysisFailure)
          .flatMap((sc) => [...sc.initialBurst, ...sc.resumeBurst]),
        fallbackDatasetCodes: allKnownCodes,
        knownCodes: allKnownCodes,
        modulePrefix: 'P5',
      });
    }

    scanSimulationService.resume(sessionIdRef.current);
    if (queueRef.current && queueRef.current.getRemainingTotal() > 0) {
      queueRef.current.resume();
    }
    setScanState(ScanSessionState.SCANNING);
    drainQueueTick();
    timerRef.current = setInterval(drainQueueTick, 220);
  };

  const handlePrimaryScanToggle = () => {
    if (scanState === ScanSessionState.SCANNING) {
      handlePauseScan();
    } else if (scanState === ScanSessionState.PAUSED) {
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

  const executeRecordAndAnalyze = (
    isZeroCaptureConfirmed: boolean,
    duplicateResolution?: StocktakeDuplicateResolution
  ) => {
    stopTimer();
    setAnalysisError(null);
    setAnalyzingLoading(true);

    // AC-12 / AC-14: Pass strictly retained observations (excluding all removed EPCs)
    const codesSnapshot = extractRetainedEpcCodes(scanBuffer.observations);

    analyzingTimerRef.current = setTimeout(() => {
      analyzingTimerRef.current = null;
      const res = analyzeCapturedBatch({
        rawEpcCodes: codesSnapshot,
        isZeroCaptureConfirmed,
        duplicateResolution,
        injectFailure: false,
      });
      setAnalyzingLoading(false);

      if (res.requiresDuplicateResolution && res.duplicateConflicts?.length) {
        setPendingDuplicateConflicts(res.duplicateConflicts);
        return;
      }

      if (!res.success) {
        setAnalysisError(
          res.errorMessage ?? 'Ghi nhận & Phân tích thất bại. Vui lòng thử lại.'
        );
        return;
      }

      setPendingDuplicateConflicts([]);

      if (sessionIdRef.current) {
        const current = scanSimulationService.getSession(sessionIdRef.current);
        if (
          current &&
          current.state !== ScanSessionState.STOPPED &&
          current.state !== ScanSessionState.CANCELLED
        ) {
          scanSimulationService.stop(sessionIdRef.current);
        }
      }
      setScanState(ScanSessionState.STOPPED);
      setScanBuffer(createEmptyRawScanSessionBuffer());
      setSelectedIds(new Set());
      setHasPendingScanAttempt(false);
      onNavigate(P5_ROUTE_PATHS.RESULTS);
    }, 400);
  };

  const handleRecordClick = () => {
    if (analyzingLoading || scanState === ScanSessionState.SCANNING) return;
    // AC-15: If all EPCs were removed during scanning, require explicit empty-scan confirmation
    if (scanBuffer.observations.length === 0) {
      if (!hasCompletedAttempt) return;
      setZeroConfirmOpen(true);
      return;
    }
    executeRecordAndAnalyze(false);
  };

  const handleRequestCancel = () => {
    if (scanState === ScanSessionState.SCANNING || analyzingLoading) return;
    if (scanBuffer.observations.length === 0) {
      stopTimer();
      if (sessionIdRef.current) {
        const current = scanSimulationService.getSession(sessionIdRef.current);
        if (
          current &&
          current.state !== ScanSessionState.STOPPED &&
          current.state !== ScanSessionState.CANCELLED
        ) {
          scanSimulationService.cancel(sessionIdRef.current);
        }
      }
      setScanState(ScanSessionState.CANCELLED);
      setHasPendingScanAttempt(false);
      onNavigate(P5_ROUTE_PATHS.DETAIL);
      return;
    }
    setCancelConfirmOpen(true);
  };

  const handleConfirmCancel = () => {
    setCancelConfirmOpen(false);
    stopTimer();
    if (sessionIdRef.current) {
      const current = scanSimulationService.getSession(sessionIdRef.current);
      if (
        current &&
        current.state !== ScanSessionState.STOPPED &&
        current.state !== ScanSessionState.CANCELLED
      ) {
        scanSimulationService.cancel(sessionIdRef.current);
      }
    }
    setScanBuffer(createEmptyRawScanSessionBuffer());
    setSelectedIds(new Set());
    setScanState(ScanSessionState.CANCELLED);
    setHasPendingScanAttempt(false);
    showToast('Đã hủy phiên quét hiện tại.');
    onNavigate(P5_ROUTE_PATHS.DETAIL);
  };

  const executeCleanReturnToList = () => {
    setReturnGuardMode(null);
    stopTimer();
    if (sessionIdRef.current) {
      const current = scanSimulationService.getSession(sessionIdRef.current);
      if (
        current &&
        current.state !== ScanSessionState.STOPPED &&
        current.state !== ScanSessionState.CANCELLED
      ) {
        scanSimulationService.cancel(sessionIdRef.current);
      }
    }
    setScanBuffer(createEmptyRawScanSessionBuffer());
    setSelectedIds(new Set());
    setScanState(ScanSessionState.CANCELLED);
    setHasPendingScanAttempt(false);
    onNavigate(P5_ROUTE_PATHS.LIST);
  };

  const handleRequestReturnToList = () => {
    if (analyzingLoading) return;
    const hasUnrecorded =
      scanBuffer.observations.length > 0 ||
      scanState === ScanSessionState.SCANNING;
    if (scanState === ScanSessionState.SCANNING) {
      handlePauseScan();
    }
    const decision = evaluateReturnToListGuard({
      isActiveScanner: true,
      hasUnrecordedScanData: hasUnrecorded,
      isDraft: true,
      isPersistedDraft: true,
      isDirty: false,
    });
    if (decision.mode === 'DIRECT') {
      executeCleanReturnToList();
      return;
    }
    setReturnGuardMode(decision.mode);
  };

  // Guard: requires DRAFT document + valid selected location
  if (
    !activeDocument ||
    activeDocument.status !== StocktakeStatus.DRAFT ||
    !locationEntry
  ) {
    return (
      <MobileAppShell screenId="P5-SCANNER-GUARD" sourceNodeId="2459:449">
        <AppHeader
          title="Kiểm kê"
          variant="submenu"
          onBack={() => onNavigate(P5_ROUTE_PATHS.LIST)}
          backAriaLabel="Quay lại danh sách phiếu kiểm"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Không thể mở máy quét kiểm kê
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Cần chọn một vị trí hợp lệ thuộc phiếu kiểm đang ở trạng thái Tạm.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P5_ROUTE_PATHS.LIST)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại danh sách
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isScanning = scanState === ScanSessionState.SCANNING;
  const isPaused = scanState === ScanSessionState.PAUSED;
  const uniqueCount = scanBuffer.observations.length;
  const selectedCount = selectedIds.size;
  const canRecord =
    !isScanning &&
    !analyzingLoading &&
    (uniqueCount > 0 || hasCompletedAttempt);
  const canCancel = !isScanning && !analyzingLoading;

  const sourceNodeId = isScanning
    ? '2459:498'
    : isPaused
      ? '2459:591'
      : '2459:449';

  const dedupedCount = Math.max(
    0,
    scanBuffer.rawPhysicalReadCount -
      uniqueCount -
      scanBuffer.suppressedReadCount
  );

  const fabActions: GlobalFloatingActionItem[] = [
    ...(selectedCount > 0
      ? [
          {
            id: 'p5-scan-bulk-delete',
            label: `Xóa đã chọn (${selectedCount})`,
            icon: <Trash2 className="w-[17px] h-[17px]" />,
            onClick: () => setBulkDeleteOpen(true),
            tone: 'danger' as const,
            disabled: analyzingLoading,
          } satisfies GlobalFloatingActionItem,
        ]
      : []),
    {
      id: 'p5-scan-record',
      label:
        uniqueCount > 0
          ? `Ghi nhận (${uniqueCount} EPC)`
          : 'Ghi nhận & Phân tích',
      icon: <CheckCircle2 className="w-[17px] h-[17px]" />,
      onClick: handleRecordClick,
      variant: 'primary',
      disabled: !canRecord,
      disabledReason: !canRecord
        ? scanState === ScanSessionState.SCANNING
          ? 'Vui lòng dừng quét trước khi ghi nhận'
          : 'Bắt đầu và dừng quét trước khi ghi nhận'
        : undefined,
    },
    {
      id: 'p5-scan-cancel',
      label: 'Hủy',
      icon: <CloseIcon className="w-[17px] h-[17px]" />,
      onClick: handleRequestCancel,
      variant: 'secondary',
      disabled: !canCancel,
    },
    createReturnToListFabAction(handleRequestReturnToList, {
      id: 'p5-scan-return-to-list',
      disabled: analyzingLoading,
    }),
  ];

  return (
    <MobileAppShell screenId="P5-RFID-SCANNER" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Kiểm kê"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại chi tiết phiếu kiểm"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 flex flex-col min-h-0 bg-[#F9FAFB] px-[16px] pt-[12px] pb-[calc(12px+env(safe-area-inset-bottom,0px))] gap-[12px]">
        {/* Light Blue Selected Stocktake Location Panel */}
        <section className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[12px]">
          <p className="text-[12px] font-medium text-[#1447E6]">
            Vị trí cần kiểm:
          </p>
          <p className="mt-[2px] text-[15px] font-semibold text-[#1C398E] break-words">
            {locationEntry.locationPathSnapshot}
          </p>
        </section>

        {/* Standardized Scanner Status + Counter + Direct Scan CTA (R2.7 + Refinement #03) */}
        <RawScannerStatusCard
          scanState={scanState}
          scannedCount={uniqueCount}
          onPrimaryScanToggle={handlePrimaryScanToggle}
          primaryButtonDisabled={analyzingLoading}
          secondaryCaption={
            dedupedCount > 0
              ? `Đã khử trùng ${dedupedCount} lượt quét lặp`
              : null
          }
          alertBanner={
            analysisError ? (
              <div
                role="alert"
                className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] px-[12px] py-[10px] text-[13px] font-medium text-[#C10007]"
              >
                {analysisError}
              </div>
            ) : null
          }
        />

        {/* Unified Raw EPC List (NO Result Tabs during scanning) */}
        <RawScanningEpcListSection
          observations={scanBuffer.observations}
          hideSkuMetadataLine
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
          qrContextLabel="Danh sách EPC đang quét kiểm kê"
          onQrScannerOpenChange={setQrModalOpen}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          bulkDeleteOpen={bulkDeleteOpen}
          onBulkDeleteOpenChange={setBulkDeleteOpen}
          onConfirmRemoveSingle={handleConfirmRemoveSingle}
          onConfirmRemoveBulk={handleConfirmRemoveBulk}
          feedback={feedback}
          showFeedback={showFeedback}
          disabled={analyzingLoading}
          onModalVisibilityChange={setListModalOpen}
          emptyStateText='Chưa quét EPC nào. Hãy nhấn "Bắt đầu Quét" bạn nha.'
        />
      </main>

      {/* Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={fabActions}
        selectionBadgeCount={selectedCount}
        hidden={
          analyzingLoading ||
          zeroConfirmOpen ||
          cancelConfirmOpen ||
          pendingDuplicateConflicts.length > 0 ||
          qrModalOpen ||
          bulkDeleteOpen ||
          listModalOpen ||
          returnGuardMode !== null
        }
      />

      {/* Analysis Loading Modal (Source 2459:686) */}
      {analyzingLoading && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Đang xử lý kiểm kê"
          data-source-node-id="2459:686"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center px-[20px]"
        >
          <div className="w-full max-w-[360px] rounded-[16px] bg-white p-[24px] shadow-xl flex flex-col items-center text-center">
            <Loader2
              size={36}
              className="text-[#155DFC] animate-spin"
              aria-hidden="true"
            />
            <p className="mt-[14px] text-[17px] font-semibold text-[#101828]">
              Đang xử lý...
            </p>
            <p className="mt-[6px] text-[13px] leading-[19px] text-[#6A7282]">
              Đang đối chiếu Snapshot và xử lý (sai vị trí/mất/sai kho)
            </p>
          </div>
        </div>
      )}

      {/* Zero-Capture Explicit Confirmation Modal (Section XXII / AC-15) */}
      <TransferConfirmationDialog
        open={zeroConfirmOpen}
        title="Xác nhận không có EPC"
        description="Không quét được EPC nào. Bạn có chắc muốn ghi nhận kết quả kiểm kê vị trí này?"
        confirmLabel="Ghi nhận 0 EPC"
        cancelLabel="Quay lại"
        confirmTone="primary"
        onCancel={() => setZeroConfirmOpen(false)}
        onConfirm={() => {
          setZeroConfirmOpen(false);
          executeRecordAndAnalyze(true);
        }}
      />

      {/* Cross-Location Duplicate Resolution Dialog (APP-M2-F3-AE-12 / AC-13) */}
      <TransferConfirmationDialog
        open={pendingDuplicateConflicts.length > 0}
        title="EPC trùng vị trí đã kiểm"
        description={
          <div className="space-y-[6px]">
            <p>
              Phát hiện {pendingDuplicateConflicts.length} EPC đã được xác nhận
              tại vị trí khác trong cùng phiếu kiểm kê:
            </p>
            <ul className="list-disc pl-[18px] text-[12px] text-[#364153] space-y-[2px]">
              {pendingDuplicateConflicts.slice(0, 4).map((c) => (
                <li key={c.epcId}>
                  <strong>{c.epcCode}</strong> ({c.previousLocationPath})
                </li>
              ))}
            </ul>
            <p>
              Bạn muốn chuyển EPC sang vị trí đang quét hay bỏ qua ở vị trí hiện
              tại?
            </p>
          </div>
        }
        confirmLabel="Chuyển sang vị trí này"
        cancelLabel="Bỏ qua ở vị trí này"
        confirmTone="primary"
        buttonLayout="stacked"
        onCancel={() => {
          setPendingDuplicateConflicts([]);
          executeRecordAndAnalyze(false, 'SKIP_CURRENT');
        }}
        onConfirm={() => {
          setPendingDuplicateConflicts([]);
          executeRecordAndAnalyze(false, 'MOVE_TO_CURRENT');
        }}
      />

      {/* Cancel Scan Confirmation Dialog */}
      <TransferConfirmationDialog
        open={cancelConfirmOpen}
        title="Hủy quét?"
        description="Tất cả EPC đã quét trong lần này sẽ không được ghi nhận."
        confirmLabel="Hủy quét"
        cancelLabel="Không"
        confirmTone="danger"
        buttonLayout="stacked"
        onCancel={() => setCancelConfirmOpen(false)}
        onConfirm={handleConfirmCancel}
      />

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={executeCleanReturnToList}
      />
    </MobileAppShell>
  );
};
