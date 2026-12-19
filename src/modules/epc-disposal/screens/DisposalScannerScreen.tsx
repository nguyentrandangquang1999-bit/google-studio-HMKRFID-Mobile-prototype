import {
  AlertCircle,
  CheckCircle2,
  Trash2,
  X,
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
import { DisposalScannedEpc } from '../../../domain/models/epcDisposal';
import {
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
import { selectAutomaticScanScenario } from '../../../services/scanner/autoScanSimulationService';
import {
  allowRescanSuppressedEpcs,
  appendRawScanObservation,
  createEmptyRawScanSessionBuffer,
  extractRetainedEpcCodes,
  RawScanObservation,
  RawScanSessionBufferState,
  removeRawScanObservations,
} from '../../../services/scanner/rawScanSessionUtils';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { DisposalAllInvalidResultModal } from '../components/DisposalAllInvalidResultModal';
import { ValidOnlyRecordingDialog } from '../components/ValidOnlyRecordingDialog';
import { P7_ROUTE_PATHS } from '../p7Routes';
import {
  buildP7ContinuousScanProfiles,
  P7ContinuousScanStream,
} from '../services/disposalFixtureProvider';
import { useEpcDisposal } from '../state/EpcDisposalContext';

const P7_CONTINUOUS_SCAN_TICK_MS = 280;

/**
 * P7 RFID EPC Disposal Scanner Screen (Continuous Raw Scanning)
 * - Continuous EPC generation: keeps generating EPC observations on every tick
 *   while scanning, and ONLY stops when the user explicitly taps "Dừng Quét"
 *   (or pauses for removal / cancels / navigates away / unmounts).
 * - Pure Raw Scanning discipline: ZERO valid/invalid classification, ZERO SKU
 *   metadata leakage, and ZERO pre-record validCount blocking during scanning.
 *   Classification into Hợp lệ / Không hợp lệ happens strictly AFTER tapping "Ghi nhận".
 */
export const DisposalScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    activeDocument,
    scannerMode,
    recordScanIntoNewDraft,
    appendScanToActiveDraft,
    setHasPendingScanAttempt,
  } = useEpcDisposal();

  const isAppendDraftMode =
    scannerMode === 'APPEND_ACTIVE_DRAFT' &&
    Boolean(activeDocument && activeDocument.status === 'DRAFT');

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [scanBuffer, setScanBuffer] = useState<RawScanSessionBufferState>(() =>
    createEmptyRawScanSessionBuffer()
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [listModalOpen, setListModalOpen] = useState(false);

  const [validOnlyDialogOpen, setValidOnlyDialogOpen] = useState(false);
  const [allInvalidResultItems, setAllInvalidResultItems] = useState<
    DisposalScannedEpc[] | null
  >(null);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const {
    searchQuery,
    searchMode,
    setManualSearchQuery,
    applyQrSearchResult,
    clearSearch,
    qrOpenToken,
    requestOpenQrScanner,
  } = useEpcSearchState();
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const { toast, showFeedback } = useEpcFeedbackToast();

  const scanIntervalRef = useRef<number | null>(null);
  const streamRef = useRef<P7ContinuousScanStream | null>(null);
  const tickCountRef = useRef<number>(0);
  const scanBufferRef = useRef<RawScanSessionBufferState>(scanBuffer);
  const processedEventIdsRef = useRef<Set<string>>(new Set());
  const recordingRequestIdRef = useRef<string | null>(null);

  useEffect(() => {
    scanBufferRef.current = scanBuffer;
  }, [scanBuffer]);

  const continuousProfiles = useMemo(
    () => buildP7ContinuousScanProfiles(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  const knownDatasetCodes = useMemo(
    () => dataset.epcs.map((e) => e.epcCode),
    [dataset.epcs]
  );

  const stopContinuousInterval = useCallback(() => {
    if (scanIntervalRef.current !== null) {
      window.clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
  }, []);

  // Create shared scanner session on mount; clean up interval & session on unmount
  useEffect(() => {
    processedEventIdsRef.current.clear();
    streamRef.current = null;
    tickCountRef.current = 0;

    const created = scanSimulationService.createSession({
      moduleId: 'P7',
      mode: ScannerMode.RFID,
      warehouseId: activeWarehouse.id,
    });
    setSessionId(created.sessionId);
    setSessionState(created.state);

    const unsubscribe = scanSimulationService.subscribe((session, events) => {
      if (session.sessionId !== created.sessionId) return;
      setSessionState(session.state);
      const newEvents = events.filter(
        (evt) => !processedEventIdsRef.current.has(evt.scanEventId)
      );
      if (newEvents.length > 0) {
        newEvents.forEach((evt) =>
          processedEventIdsRef.current.add(evt.scanEventId)
        );
        setScanBuffer((prev) => {
          let next = prev;
          for (const evt of newEvents) {
            next = appendRawScanObservation(
              next,
              {
                epcCode: evt.rawValue,
                rawEventId: evt.scanEventId,
                capturedAt: evt.capturedAt,
              },
              { deduplicateByEpc: true, newestFirst: true }
            ).state;
          }
          scanBufferRef.current = next;
          return next;
        });
      }
    });

    return () => {
      stopContinuousInterval();
      unsubscribe();
      const latest = scanSimulationService.getSession(created.sessionId);
      if (
        latest &&
        latest.state !== ScanSessionState.STOPPED &&
        latest.state !== ScanSessionState.CANCELLED
      ) {
        try {
          scanSimulationService.cancel(created.sessionId);
        } catch {
          // Session already terminal
        }
      }
      setHasPendingScanAttempt(false);
    };
  }, [activeWarehouse.id, setHasPendingScanAttempt, stopContinuousInterval]);

  const effectiveRawCodes = useMemo(
    () => extractRetainedEpcCodes(scanBuffer.observations),
    [scanBuffer.observations]
  );

  // Keep global navigation guard synchronized with live scan capture state
  useEffect(() => {
    const hasPending =
      sessionState === ScanSessionState.SCANNING ||
      effectiveRawCodes.length > 0;
    setHasPendingScanAttempt(hasPending);
  }, [sessionState, effectiveRawCodes.length, setHasPendingScanAttempt]);

  // Strict Raw Scanning: count ONLY total captured EPCs during scanning (ZERO valid/invalid classification before Ghi nhận)
  const batchValidation = useMemo(
    () => ({ totalCapturedCount: effectiveRawCodes.length }),
    [effectiveRawCodes.length]
  );

  // Pure neutral raw scan observations (ZERO SKU classification, ZERO valid/invalid badges or errorReason during scanning)
  const rawObservations = useMemo<RawScanObservation[]>(() => {
    return scanBuffer.observations.map((obs) => ({
      ...obs,
      skuCode: null,
      skuName: null,
      statusTone: 'neutral',
      removable: true,
    }));
  }, [scanBuffer.observations]);

  const pauseScannerIfActive = useCallback(() => {
    stopContinuousInterval();
    if (!sessionId) return;
    const latest = scanSimulationService.getSession(sessionId);
    if (latest && latest.state === ScanSessionState.SCANNING) {
      scanSimulationService.pause(sessionId);
    }
  }, [stopContinuousInterval, sessionId]);

  const handleConfirmRemoveSingle = (obs: RawScanObservation) => {
    setScanBuffer((prev) => {
      const next = removeRawScanObservations(prev, [obs.observationId]).state;
      scanBufferRef.current = next;
      return next;
    });
    return { ok: true, message: 'Đã xóa EPC khỏi phiên quét.' };
  };

  const handleConfirmRemoveBulk = (items: RawScanObservation[]) => {
    const ids = items.map((i) => i.observationId);
    setScanBuffer((prev) => {
      const next = removeRawScanObservations(prev, ids).state;
      scanBufferRef.current = next;
      return next;
    });
    return {
      ok: true,
      message: `Đã loại bỏ ${items.length} EPC khỏi phiên quét.`,
    };
  };

  const handleAllowRescanSuppressed = () => {
    setScanBuffer((prev) => {
      const next = allowRescanSuppressedEpcs(prev).state;
      scanBufferRef.current = next;
      return next;
    });
  };

  const emitNextContinuousObservation = useCallback((activeSessionId: string) => {
    const current = scanSimulationService.getSession(activeSessionId);
    if (!current || current.state !== ScanSessionState.SCANNING) {
      stopContinuousInterval();
      return;
    }
    const stream = streamRef.current;
    if (!stream) return;

    const latestBuf = scanBufferRef.current;
    const excluded = new Set<string>([
      ...latestBuf.observations.map((o) => o.epcCode.trim().toUpperCase()),
      ...latestBuf.suppressedEpcCodes.map((c) => c.trim().toUpperCase()),
    ]);
    if (isAppendDraftMode && activeDocument) {
      for (const line of activeDocument.acceptedEpcLines) {
        excluded.add(line.epcCode.trim().toUpperCase());
      }
      for (const rej of activeDocument.rejectedScannedEpcs ?? []) {
        excluded.add(rej.epcCode.trim().toUpperCase());
      }
    }

    const nextCode = stream.nextCode(excluded);
    const tickIdx = tickCountRef.current;
    tickCountRef.current += 1;

    try {
      scanSimulationService.injectScanEvent({
        sessionId: activeSessionId,
        rawValue: nextCode,
        signalStrength: -48 - (tickIdx % 5) * 3,
      });
    } catch {
      // Ignore if session transitioned concurrently
    }
  }, [activeDocument, isAppendDraftMode, stopContinuousInterval]);

  const startContinuousLoop = useCallback(
    (activeSessionId: string) => {
      stopContinuousInterval();
      // Emit one observation immediately for responsive visual feedback, then keep emitting until Dừng Quét
      emitNextContinuousObservation(activeSessionId);
      scanIntervalRef.current = window.setInterval(() => {
        emitNextContinuousObservation(activeSessionId);
      }, P7_CONTINUOUS_SCAN_TICK_MS);
    },
    [emitNextContinuousObservation, stopContinuousInterval]
  );

  const handleToggleScan = () => {
    if (!sessionId) return;
    setErrorBanner(null);

    if (sessionState === ScanSessionState.IDLE) {
      const chosenProfile =
        selectAutomaticScanScenario(continuousProfiles, {
          moduleKey: 'P7_DISPOSAL_RFID',
        }) ?? continuousProfiles[0];

      streamRef.current = new P7ContinuousScanStream(
        chosenProfile?.seedCodes ?? [],
        knownDatasetCodes
      );
      scanSimulationService.start(sessionId);
      startContinuousLoop(sessionId);
      return;
    }

    if (sessionState === ScanSessionState.SCANNING) {
      pauseScannerIfActive();
      return;
    }

    if (sessionState === ScanSessionState.PAUSED) {
      if (!streamRef.current) {
        const chosenProfile =
          selectAutomaticScanScenario(continuousProfiles, {
            moduleKey: 'P7_DISPOSAL_RFID',
          }) ?? continuousProfiles[0];
        streamRef.current = new P7ContinuousScanStream(
          chosenProfile?.seedCodes ?? [],
          knownDatasetCodes
        );
      }
      scanSimulationService.resume(sessionId);
      startContinuousLoop(sessionId);
    }
  };

  const executeRecordDraft = () => {
    if (isRecording) return;
    setErrorBanner(null);
    setValidOnlyDialogOpen(false);
    setIsRecording(true);

    try {
      if (isAppendDraftMode) {
        const appendRes = appendScanToActiveDraft({
          rawScannedCodes: effectiveRawCodes,
        });
        if (!appendRes.success || !appendRes.document) {
          setErrorBanner(
            appendRes.errorMessage ??
              'Không thể cộng dồn kết quả quét vào phiếu xuất hủy tạm. Vui lòng kiểm tra lại.'
          );
          setIsRecording(false);
          return;
        }
      } else {
        // Create a fresh recording request ID for each distinct Ghi nhận attempt
        recordingRequestIdRef.current = `P7-REC-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)}`;

        // Classification into Valid vs Invalid executes strictly HERE after Ghi nhận is confirmed
        const result = recordScanIntoNewDraft({
          rawScannedCodes: effectiveRawCodes,
          recordingRequestId: recordingRequestIdRef.current,
        });

        if (!result.success || !result.document) {
          recordingRequestIdRef.current = null;
          if (
            result.errorCode === 'NO_VALID_EPCS' &&
            result.refreshedBatch &&
            result.refreshedBatch.invalidItems.length > 0
          ) {
            setAllInvalidResultItems(result.refreshedBatch.invalidItems);
            setIsRecording(false);
            return;
          }
          setErrorBanner(
            result.errorMessage ??
              'Không thể ghi nhận phiếu tạm xuất hủy. Vui lòng kiểm tra lại.'
          );
          setIsRecording(false);
          return;
        }
      }

      stopContinuousInterval();
      if (sessionId) {
        const latest = scanSimulationService.getSession(sessionId);
        if (
          latest &&
          (latest.state === ScanSessionState.SCANNING ||
            latest.state === ScanSessionState.PAUSED)
        ) {
          try {
            scanSimulationService.stop(sessionId);
          } catch {
            // Already terminal
          }
        }
      }
      setHasPendingScanAttempt(false);
      onNavigate(P7_ROUTE_PATHS.DETAIL);
    } finally {
      setIsRecording(false);
    }
  };

  // Unrestricted Ghi nhận: never checks or leaks validCount/invalidCount before Ghi nhận is confirmed
  const handleRecordClick = () => {
    if (
      sessionState === ScanSessionState.SCANNING ||
      effectiveRawCodes.length === 0 ||
      isRecording
    ) {
      return;
    }
    setValidOnlyDialogOpen(true);
  };

  const handleClearAllInvalidFromSession = () => {
    setAllInvalidResultItems(null);
    setScanBuffer((prev) => {
      const next = createEmptyRawScanSessionBuffer();
      scanBufferRef.current = next;
      return next;
    });
    setSelectedIds(new Set());
    showFeedback('success', 'Đã xóa danh sách EPC không hợp lệ khỏi phiên quét.');
  };

  const handleCancelClick = () => {
    if (
      effectiveRawCodes.length > 0 ||
      sessionState === ScanSessionState.SCANNING
    ) {
      if (sessionState === ScanSessionState.SCANNING) {
        pauseScannerIfActive();
      }
      setCancelDialogOpen(true);
      return;
    }
    confirmDiscardScan();
  };

  const confirmDiscardScan = () => {
    setCancelDialogOpen(false);
    stopContinuousInterval();
    if (sessionId) {
      const latest = scanSimulationService.getSession(sessionId);
      if (
        latest &&
        latest.state !== ScanSessionState.STOPPED &&
        latest.state !== ScanSessionState.CANCELLED
      ) {
        try {
          scanSimulationService.cancel(sessionId);
        } catch {
          // Already terminal
        }
      }
    }
    setHasPendingScanAttempt(false);
    onNavigate(
      isAppendDraftMode ? P7_ROUTE_PATHS.DETAIL : P7_ROUTE_PATHS.CREATE
    );
  };

  const executeCleanReturnToList = () => {
    setReturnGuardMode(null);
    stopContinuousInterval();
    if (sessionId) {
      const latest = scanSimulationService.getSession(sessionId);
      if (
        latest &&
        latest.state !== ScanSessionState.STOPPED &&
        latest.state !== ScanSessionState.CANCELLED
      ) {
        try {
          scanSimulationService.cancel(sessionId);
        } catch {
          // Already terminal
        }
      }
    }
    setHasPendingScanAttempt(false);
    onNavigate(P7_ROUTE_PATHS.LIST);
  };

  const handleRequestReturnToList = () => {
    if (isRecording) return;
    const hasUnrecorded =
      effectiveRawCodes.length > 0 ||
      sessionState === ScanSessionState.SCANNING;
    if (sessionState === ScanSessionState.SCANNING) {
      pauseScannerIfActive();
    }
    const decision = evaluateReturnToListGuard({
      isActiveScanner: true,
      hasUnrecordedScanData: hasUnrecorded,
    });
    if (decision.mode === 'DIRECT') {
      executeCleanReturnToList();
      return;
    }
    setReturnGuardMode(decision.mode);
  };

  const isScanning = sessionState === ScanSessionState.SCANNING;
  const canRecord =
    !isScanning && effectiveRawCodes.length > 0 && !isRecording;
  const selectedCount = selectedIds.size;

  const sourceNodeId = isScanning
    ? '2885:169'
    : effectiveRawCodes.length > 0
      ? '2885:271'
      : '2885:124';

  const fabActions: GlobalFloatingActionItem[] = [
    ...(selectedCount > 0
      ? [
          {
            id: 'delete-selected',
            label: `Xóa đã chọn (${selectedCount})`,
            tone: 'danger' as const,
            icon: <Trash2 size={17} aria-hidden="true" />,
            onClick: () => setBulkDeleteConfirmOpen(true),
            disabled: isRecording,
          } satisfies GlobalFloatingActionItem,
        ]
      : []),
    {
      id: 'record-disposal',
      label: `Ghi nhận (${batchValidation.totalCapturedCount} EPC)`,
      tone: 'primary',
      icon: <CheckCircle2 size={17} aria-hidden="true" />,
      disabled: !canRecord,
      disabledReason: isScanning
        ? 'Vui lòng dừng quét trước khi ghi nhận.'
        : effectiveRawCodes.length === 0
          ? 'Vui lòng quét ít nhất 1 EPC trước khi ghi nhận.'
          : undefined,
      onClick: handleRecordClick,
    },
    {
      id: 'cancel-scan',
      label: 'Hủy',
      tone: 'neutral',
      icon: <X size={17} aria-hidden="true" />,
      onClick: handleCancelClick,
    },
    createReturnToListFabAction(handleRequestReturnToList, {
      id: 'p7-scan-return-to-list',
      disabled: isRecording,
    }),
  ];

  return (
    <MobileAppShell screenId="P7-DISPOSAL-SCANNER" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Quét EPC (Xuất hủy)"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại tạo phiếu xuất hủy"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 flex flex-col min-h-0 bg-[#F9FAFB] px-[16px] pt-[12px] pb-[calc(12px+env(safe-area-inset-bottom,0px))] gap-[12px]">
        {/* P7-specific Business Context Card (Thông tin Phiếu Xuất hủy) */}
        <section className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[11px] space-y-[2px]">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1447E6]">
            Phiếu Xuất hủy RFID (Tạo mới)
          </p>
          <p className="text-[13px] font-semibold text-[#1C398E]">
            Kho thực hiện: {activeWarehouse.name}
          </p>
        </section>

        {/* Error / Live Drift Banner */}
        {errorBanner && (
          <div
            role="alert"
            className="rounded-[12px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[12px] flex items-start gap-[10px] text-[13px] text-[#C10007]"
          >
            <AlertCircle size={18} className="shrink-0 mt-[1px]" aria-hidden="true" />
            <p className="leading-[18px]">{errorBanner}</p>
          </div>
        )}

        {/* Standardized Scanner Status + Counter + Direct Scan CTA */}
        <RawScannerStatusCard
          scanState={sessionState}
          scannedCount={batchValidation.totalCapturedCount}
          onPrimaryScanToggle={handleToggleScan}
          primaryButtonDisabled={isRecording}
        />

        {/* Pure Neutral Raw EPC List (NO classification, NO SKU leakage, NO Result Tabs during scanning) */}
        <RawScanningEpcListSection
          observations={rawObservations}
          isScanning={isScanning}
          onPauseScannerForRemoval={pauseScannerIfActive}
          suppressedEpcCodes={scanBuffer.suppressedEpcCodes}
          onAllowRescanSuppressed={handleAllowRescanSuppressed}
          searchQuery={searchQuery}
          searchMode={searchMode}
          onManualSearchChange={setManualSearchQuery}
          onQrScanResult={applyQrSearchResult}
          onClearSearch={clearSearch}
          qrOpenToken={qrOpenToken}
          onRequestOpenQrScanner={requestOpenQrScanner}
          qrContextLabel="Quét EPC (Xuất hủy)"
          onQrScannerOpenChange={setQrModalOpen}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          bulkDeleteOpen={bulkDeleteConfirmOpen}
          onBulkDeleteOpenChange={setBulkDeleteConfirmOpen}
          onConfirmRemoveSingle={handleConfirmRemoveSingle}
          onConfirmRemoveBulk={handleConfirmRemoveBulk}
          feedback={toast}
          showFeedback={showFeedback}
          disabled={isRecording}
          onModalVisibilityChange={setListModalOpen}
          hideSkuMetadataLine
          emptyStateText='Chưa có EPC nào được quét. Nhấn "Bắt đầu Quét" để bắt đầu.'
        />
      </main>

      <GlobalFloatingActionMenu
        actions={fabActions}
        selectionBadgeCount={selectedCount}
        hidden={
          bulkDeleteConfirmOpen ||
          validOnlyDialogOpen ||
          allInvalidResultItems !== null ||
          cancelDialogOpen ||
          qrModalOpen ||
          listModalOpen ||
          returnGuardMode !== null
        }
      />

      {/* Neutral Recording Confirmation Dialog — Global Raw Scanning Standard */}
      <ValidOnlyRecordingDialog
        open={validOnlyDialogOpen}
        totalCount={batchValidation.totalCapturedCount}
        onConfirm={executeRecordDraft}
        onCancel={() => setValidOnlyDialogOpen(false)}
      />

      {/* Post-Record Classification Modal when 100% of scanned EPCs are invalid */}
      <DisposalAllInvalidResultModal
        open={allInvalidResultItems !== null}
        invalidItems={allInvalidResultItems ?? []}
        onClose={() => setAllInvalidResultItems(null)}
        onClearInvalidFromSession={handleClearAllInvalidFromSession}
        showFeedback={showFeedback}
      />

      {/* Cancel Scan Confirmation Dialog */}
      <TransferConfirmationDialog
        open={cancelDialogOpen}
        title="Hủy quét?"
        description="Tất cả EPC đã quét sẽ không được ghi nhận."
        confirmLabel="Hủy quét"
        cancelLabel="Không"
        confirmTone="danger"
        buttonLayout="stacked"
        onCancel={() => setCancelDialogOpen(false)}
        onConfirm={confirmDiscardScan}
      />

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={executeCleanReturnToList}
      />
    </MobileAppShell>
  );
};
