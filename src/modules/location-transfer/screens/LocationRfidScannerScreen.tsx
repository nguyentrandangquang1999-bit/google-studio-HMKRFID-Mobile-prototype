import {
  CheckCircle2,
  ScanLine,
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
  RawScannerStatusCard,
  RawScanningEpcListSection,
} from '../../../components/shared/RawScanningEpcListSection';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import { LocationScanMode } from '../../../domain/models/locationTransfer';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
  ReturnToListGuardDecisionKind,
} from '../../../services/navigation/returnToListPolicy';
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
import { LocationDestinationPanel } from '../components/LocationDestinationPanel';
import { EpcValidationLoadingDialog } from '../components/LocationDialogs';
import { P3_ROUTE_PATHS } from '../p3Routes';
import {
  buildP3LocalScanScenarios,
  buildP3ScanScenarios,
  interleaveP3EpcsByLocationAndSku,
  P3ScanScenarioDefinition,
} from '../services/locationFixtureProvider';
import { useLocationTransfer } from '../state/LocationTransferContext';

/**
 * P3 RFID Scanner Screen — Master Visual Reference (Phase 07 R2.7)
 * Sources: 2458:3462, 2458:3656, 2458:3713, 2458:3797, 2458:3882, 2458:3975.
 * Authorities: HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0, HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0.
 * - Single unified Raw EPC List (NO Result Tabs on Scanning Screen).
 * - Single & Bulk EPC Removal with active-scan pause, removed EPC suppression, and deliberate re-scan.
 * - Passes ONLY retained EPC observations to `recordScannedBatch` on "Ghi nhận".
 */
export const LocationRfidScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const {
    dataset,
    destinationLocationId,
    destinationLocationPath,
    activeScanMode,
    activeLocalSkuId,
    activeLocalSkuCode,
    scannerOriginPath,
    activeOperation,
    recordScannedBatch,
    discardActiveOperation,
    startNewLocationTransfer,
    setHasPendingScanAttempt,
    showToast,
  } = useLocationTransfer();

  const scenarios = useMemo(() => {
    if (!destinationLocationId) return [];
    if (activeScanMode === LocationScanMode.LOCAL && activeLocalSkuId) {
      return buildP3LocalScanScenarios(dataset, {
        activeWarehouseId: activeWarehouse.id,
        destinationLocationId,
        selectedSkuId: activeLocalSkuId,
      });
    }
    return buildP3ScanScenarios(dataset, {
      activeWarehouseId: activeWarehouse.id,
      destinationLocationId,
      scanMode: activeScanMode,
      selectedSkuId: activeLocalSkuId,
    });
  }, [
    dataset,
    activeWarehouse.id,
    destinationLocationId,
    activeScanMode,
    activeLocalSkuId,
  ]);

  const [scanState, setScanState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [scanBuffer, setScanBuffer] = useState<RawScanSessionBufferState>(() =>
    createEmptyRawScanSessionBuffer()
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [listModalOpen, setListModalOpen] = useState(false);
  const [validatingLoading, setValidatingLoading] = useState<boolean>(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState<boolean>(false);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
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
  const sessionScenarioRef = useRef<P3ScanScenarioDefinition | null>(null);
  const queueRef = useRef<ScannerQueueController | null>(null);
  const continuousStreamRef = useRef<ContinuousRfidScanStream | null>(null);
  const scanBufferRef = useRef<RawScanSessionBufferState>(scanBuffer);
  scanBufferRef.current = scanBuffer;
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const validatingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync guard ref strictly to active unrecorded captures in non-terminal scanner states
  useEffect(() => {
    const isTerminal =
      scanState === ScanSessionState.STOPPED ||
      scanState === ScanSessionState.CANCELLED;
    setHasPendingScanAttempt(!isTerminal && scanBuffer.observations.length > 0);
  }, [scanBuffer.observations.length, scanState, setHasPendingScanAttempt]);

  // Cleanup intervals/timers & non-terminal scan session on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (validatingTimerRef.current) {
        clearTimeout(validatingTimerRef.current);
        validatingTimerRef.current = null;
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
      for (const validEpc of activeOperation?.recordedValidEpcs ?? []) {
        excluded.add(normalizeRawScanEpc(validEpc.epcCode));
      }
      for (const invalidEpc of activeOperation?.recordedInvalidEpcs ?? []) {
        excluded.add(normalizeRawScanEpc(invalidEpc.epcCode));
      }
      nextCode = continuousStreamRef.current.nextCode(excluded);
    }

    if (nextCode) {
      ingestRawEpcCode(nextCode);
    }
  }, [
    activeOperation?.recordedInvalidEpcs,
    activeOperation?.recordedValidEpcs,
    ingestRawEpcCode,
    stopTimer,
  ]);

  const handleStartScan = () => {
    if (!destinationLocationId) return;
    stopTimer();

    const chosen =
      selectAutomaticScanScenario(scenarios, {
        moduleKey:
          activeScanMode === LocationScanMode.LOCAL
            ? 'P3_LOCATION_LOCAL_RFID'
            : 'P3_LOCATION_GLOBAL_RFID',
        hasObservations: (sc) =>
          sc.initialBurst.length > 0 || sc.resumeBurst.length > 0,
      }) ?? scenarios[0] ?? null;

    sessionScenarioRef.current = chosen;

    const alreadyRecordedSet = new Set<string>();
    for (const validEpc of activeOperation?.recordedValidEpcs ?? []) {
      alreadyRecordedSet.add(normalizeRawScanEpc(validEpc.epcCode));
    }
    for (const invalidEpc of activeOperation?.recordedInvalidEpcs ?? []) {
      alreadyRecordedSet.add(normalizeRawScanEpc(invalidEpc.epcCode));
    }

    const freshInitialBurst = (chosen ? chosen.initialBurst : []).filter(
      (code) => !alreadyRecordedSet.has(normalizeRawScanEpc(code))
    );
    const freshResumeBurst = (chosen ? chosen.resumeBurst : []).filter(
      (code) => !alreadyRecordedSet.has(normalizeRawScanEpc(code))
    );

    const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
    const unrecordedWarehouseCodes = interleaveP3EpcsByLocationAndSku(
      dataset.epcs.filter(
        (e) =>
          e.warehouseId === activeWarehouse.id &&
          (activeScanMode !== LocationScanMode.LOCAL ||
            !activeLocalSkuId ||
            e.skuId === activeLocalSkuId) &&
          !alreadyRecordedSet.has(normalizeRawScanEpc(e.epcCode))
      )
    ).map((e) => e.epcCode);

    continuousStreamRef.current = new ContinuousRfidScanStream({
      seedCodes: [
        ...freshInitialBurst,
        ...freshResumeBurst,
        ...unrecordedWarehouseCodes,
        ...scenarios.flatMap((sc) => [...sc.initialBurst, ...sc.resumeBurst]),
      ],
      fallbackDatasetCodes: allKnownCodes,
      knownCodes: allKnownCodes,
      modulePrefix: 'P3',
    });

    const session = scanSimulationService.createSession({
      moduleId: 'P3',
      mode: ScannerMode.RFID,
      warehouseId: activeWarehouse.id,
      documentContextId: destinationLocationId,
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
    timerRef.current = setInterval(drainQueueTick, 240);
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
  }, [stopTimer]);

  const handleResumeScan = () => {
    if (!sessionIdRef.current) return;
    const current = scanSimulationService.getSession(sessionIdRef.current);
    if (!current || current.state !== ScanSessionState.PAUSED) return;

    stopTimer();
    if (!continuousStreamRef.current) {
      const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
      continuousStreamRef.current = new ContinuousRfidScanStream({
        seedCodes: scenarios.flatMap((sc) => [
          ...sc.initialBurst,
          ...sc.resumeBurst,
        ]),
        fallbackDatasetCodes: allKnownCodes,
        knownCodes: allKnownCodes,
        modulePrefix: 'P3',
      });
    }

    scanSimulationService.resume(sessionIdRef.current);
    if (queueRef.current && queueRef.current.getRemainingTotal() > 0) {
      queueRef.current.resume();
    }
    setScanState(ScanSessionState.SCANNING);
    drainQueueTick();
    timerRef.current = setInterval(drainQueueTick, 240);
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

  const handleRecordAndValidate = () => {
    if (
      validatingLoading ||
      scanState === ScanSessionState.SCANNING ||
      scanBuffer.observations.length === 0
    ) {
      return;
    }

    stopTimer();
    // AC-12: Pass strictly retained observations (excluding all removed EPCs)
    const codesSnapshot = extractRetainedEpcCodes(scanBuffer.observations);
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
    setValidatingLoading(true);

    validatingTimerRef.current = setTimeout(() => {
      validatingTimerRef.current = null;
      const res = recordScannedBatch(codesSnapshot);
      setValidatingLoading(false);

      if (!res.success) {
        showToast(res.errorMessage ?? 'Không thể ghi nhận EPC.');
        return;
      }

      setScanBuffer(createEmptyRawScanSessionBuffer());
      setSelectedIds(new Set());
      setHasPendingScanAttempt(false);
      onNavigate(P3_ROUTE_PATHS.RESULTS);
    }, 350);
  };

  const hasRecordedResults = Boolean(
    activeOperation &&
      (activeOperation.recordedValidEpcs.length > 0 ||
        activeOperation.recordedInvalidEpcs.length > 0)
  );

  const cancelDestinationPath =
    scannerOriginPath === P3_ROUTE_PATHS.RESULTS && hasRecordedResults
      ? P3_ROUTE_PATHS.RESULTS
      : destinationLocationId && destinationLocationPath
      ? P3_ROUTE_PATHS.SETUP
      : hasRecordedResults
      ? P3_ROUTE_PATHS.RESULTS
      : P3_ROUTE_PATHS.LIST;

  const terminateScannerSessionCleanly = () => {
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
  };

  const handleRequestCancel = () => {
    if (scanState === ScanSessionState.SCANNING || validatingLoading) return;
    if (scanBuffer.observations.length === 0) {
      terminateScannerSessionCleanly();
      onNavigate(cancelDestinationPath);
      return;
    }
    setCancelConfirmOpen(true);
  };

  const handleHeaderBack = () => {
    if (validatingLoading) return;
    if (scanState === ScanSessionState.SCANNING) {
      handlePauseScan();
    }
    if (scanBuffer.observations.length === 0) {
      terminateScannerSessionCleanly();
      onNavigate(cancelDestinationPath);
      return;
    }
    setCancelConfirmOpen(true);
  };

  const handleConfirmCancel = () => {
    setCancelConfirmOpen(false);
    setScanBuffer(createEmptyRawScanSessionBuffer());
    setSelectedIds(new Set());
    terminateScannerSessionCleanly();
    onNavigate(cancelDestinationPath);
  };

  // Auto-recover cleanly if browser history lands on EPC scanner without destination context
  useEffect(() => {
    if (!destinationLocationId || !destinationLocationPath) {
      onNavigate(
        hasRecordedResults ? P3_ROUTE_PATHS.RESULTS : P3_ROUTE_PATHS.SETUP
      );
    }
  }, [
    destinationLocationId,
    destinationLocationPath,
    hasRecordedResults,
    onNavigate,
  ]);

  // Guard: require valid destinationLocationId
  if (!destinationLocationId || !destinationLocationPath) {
    return (
      <MobileAppShell screenId="P3-RFID-SCANNER-GUARD" sourceNodeId="2458:3047">
        <AppHeader
          title="Chuyển Vị Trí"
          variant="submenu"
          onBack={() => onNavigate(P3_ROUTE_PATHS.SETUP)}
          backAriaLabel="Quay lại chọn vị trí đích"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Chưa chọn vị trí đích hợp lệ
          </p>
          <p className="mt-[6px] text-[13px] text-[#6A7282]">
            Vui lòng chọn hoặc quét QR vị trí đích trước khi bắt đầu quét EPC.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P3_ROUTE_PATHS.SETUP)}
            className="mt-[18px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Chọn vị trí đích
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isLocal = activeScanMode === LocationScanMode.LOCAL;
  const isScanning = scanState === ScanSessionState.SCANNING;
  const isPaused = scanState === ScanSessionState.PAUSED;
  const uniqueCount = scanBuffer.observations.length;
  const canRecord = !isScanning && !validatingLoading && uniqueCount > 0;
  const canCancel = !isScanning && !validatingLoading;
  const selectedCount = selectedIds.size;

  const sourceNodeId = isScanning
    ? '2458:3713'
    : isPaused
      ? isLocal
        ? '2458:3882'
        : '2458:3797'
      : isLocal
        ? '2458:3656'
        : '2458:3462';

  const fabActions: GlobalFloatingActionItem[] = [
    ...(selectedCount > 0
      ? [
          {
            id: 'p3-scan-bulk-delete',
            label: `Xóa đã chọn (${selectedCount})`,
            icon: <Trash2 className="w-[17px] h-[17px]" />,
            onClick: () => setBulkDeleteOpen(true),
            tone: 'danger' as const,
            disabled: validatingLoading,
          } satisfies GlobalFloatingActionItem,
        ]
      : []),
    {
      id: 'p3-scan-record',
      label: `Ghi nhận (${uniqueCount} EPC)`,
      icon: <CheckCircle2 className="w-[17px] h-[17px]" />,
      onClick: handleRecordAndValidate,
      variant: 'primary',
      disabled: !canRecord,
      disabledReason: !canRecord
        ? scanState === ScanSessionState.SCANNING
          ? 'Vui lòng dừng quét trước khi ghi nhận'
          : 'Chưa có EPC nào để ghi nhận'
        : undefined,
    },
    {
      id: 'p3-scan-cancel',
      label: 'Hủy',
      icon: <CloseIcon className="w-[17px] h-[17px]" />,
      onClick: handleRequestCancel,
      variant: 'secondary',
      disabled: !canCancel,
    },
    createReturnToListFabAction(
      () => {
        if (validatingLoading) return;
        if (isScanning) {
          handlePauseScan();
        }
        const hasPriorWork = Boolean(
          activeOperation &&
            (activeOperation.recordedValidEpcs.length > 0 ||
              activeOperation.recordedInvalidEpcs.length > 0)
        );
        const decision = evaluateReturnToListGuard({
          hasUnrecordedScanData: uniqueCount > 0,
          lifecycle: 'NEW_WORKING',
          hasUncompletedWorkingSession: hasPriorWork,
          canSaveDraft: false,
        });
        if (decision.kind === 'DIRECT_NAVIGATE') {
          terminateScannerSessionCleanly();
          discardActiveOperation();
          startNewLocationTransfer();
          onNavigate(resolveModuleReturnDestination('P3'));
          return;
        }
        setReturnGuardKind(decision.kind);
      },
      {
        id: 'p3-scan-return-to-list',
        disabled: validatingLoading,
      }
    ),
  ];

  const dedupedCount = Math.max(
    0,
    scanBuffer.rawPhysicalReadCount -
      uniqueCount -
      scanBuffer.suppressedReadCount
  );

  return (
    <MobileAppShell screenId="P3-RFID-SCANNER" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Chuyển Vị Trí"
        variant="submenu"
        onBack={handleHeaderBack}
        backAriaLabel="Quay lại thiết lập chuyển vị trí"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 flex flex-col min-h-0 bg-[#F9FAFB] px-[16px] pt-[12px] pb-[calc(12px+env(safe-area-inset-bottom,0px))] gap-[12px]">
        {/* Blue Destination Panel */}
        <LocationDestinationPanel path={destinationLocationPath} variant="scanner" />

        {/* Purple Local Scan Indicator (LOCAL mode only — Section XVIII) */}
        {isLocal && activeLocalSkuCode && (
          <div className="inline-flex items-center gap-[8px] px-[12px] py-[8px] rounded-[8px] bg-[#FAF5FF] border border-[#E9D4FF] text-[#8200DB]">
            <ScanLine size={16} className="shrink-0" aria-hidden="true" />
            <span className="text-[13px] font-semibold">
              Quét theo SKU: {activeLocalSkuCode}
            </span>
          </div>
        )}

        {/* Standardized Scanner Status + Counter + Direct Scan CTA (R2.7 + Refinement #03) */}
        <RawScannerStatusCard
          scanState={scanState}
          scannedCount={uniqueCount}
          onPrimaryScanToggle={handlePrimaryScanToggle}
          primaryButtonDisabled={validatingLoading}
          secondaryCaption={
            dedupedCount > 0
              ? `Đã khử trùng ${dedupedCount} lượt quét lặp`
              : null
          }
        />

        {/* Unified Raw EPC List Section (Single/Bulk Remove, Sort & Filter, QR Search, Deliberate Re-Scan) */}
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
          qrContextLabel="Danh sách EPC đang quét (Chuyển vị trí)"
          onQrScannerOpenChange={setQrModalOpen}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          bulkDeleteOpen={bulkDeleteOpen}
          onBulkDeleteOpenChange={setBulkDeleteOpen}
          onConfirmRemoveSingle={handleConfirmRemoveSingle}
          onConfirmRemoveBulk={handleConfirmRemoveBulk}
          feedback={feedback}
          showFeedback={showFeedback}
          disabled={validatingLoading}
          onModalVisibilityChange={setListModalOpen}
          emptyStateText='Chưa quét EPC nào. Hãy nhấn "Bắt đầu Quét" bạn nha.'
        />
      </main>

      {/* Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={fabActions}
        selectionBadgeCount={selectedCount}
        hidden={
          validatingLoading ||
          cancelConfirmOpen ||
          Boolean(returnGuardKind) ||
          qrModalOpen ||
          bulkDeleteOpen ||
          listModalOpen
        }
      />

      <EpcValidationLoadingDialog open={validatingLoading} />

      <TransferConfirmationDialog
        open={cancelConfirmOpen}
        title="Hủy quét?"
        description="Tất cả EPC đã quét sẽ không được ghi nhận."
        confirmLabel="Hủy quét"
        cancelLabel="Không"
        confirmTone="danger"
        buttonLayout="stacked"
        onCancel={() => setCancelConfirmOpen(false)}
        onConfirm={handleConfirmCancel}
      />

      <ReturnToListGuardDialog
        open={Boolean(returnGuardKind)}
        kind={returnGuardKind}
        canSaveDraft={false}
        onStay={() => setReturnGuardKind(null)}
        onDiscardAndReturn={() => {
          setReturnGuardKind(null);
          terminateScannerSessionCleanly();
          discardActiveOperation();
          startNewLocationTransfer();
          onNavigate(resolveModuleReturnDestination('P3'));
        }}
      />
    </MobileAppShell>
  );
};
