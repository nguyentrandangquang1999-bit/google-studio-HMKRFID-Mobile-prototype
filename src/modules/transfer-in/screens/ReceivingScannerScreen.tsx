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
import {
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../../../domain/models/transfer';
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
import { ScanSimulationService } from '../../../services/scanner/scanSimulationService';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { ScannerQueueController } from '../../transfer-out/services/scannerQueueController';
import { ReceivingLoadingDialog } from '../components/ReceivingDialogs';
import { P2_ROUTE_PATHS } from '../p2Routes';
import {
  buildP2ScanScenariosForTransfer,
  P2ScanScenarioDefinition,
} from '../services/receivingFixtureProvider';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';

/**
 * P2 Raw RFID Scanner Screen (Phase 07 R2.7 Standardized)
 * Sources: 2458:1322, 2458:1366, 2458:1497.
 * Authorities: HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0, HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0.
 * - Single unified Raw EPC List (NO Result Tabs).
 * - Module-specific context card: Mã Phiếu Chuyển & kho nhận.
 * - Single & Bulk EPC removal with active-scan pause, removed EPC suppression, and deliberate re-scan.
 * - Passes ONLY retained EPC codes to `recordScannedEpcBatch` on "Ghi nhận".
 */
export const ReceivingScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const {
    dataset,
    selectedTransfer,
    workingReceipt,
    setHasPendingScanAttempt,
    recordScannedEpcBatch,
    saveProgress,
    discardWorkingReceipt,
    isMutating,
    showToast,
  } = useReceivingWorkflow();

  const [scanState, setScanState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [scanBuffer, setScanBuffer] = useState<RawScanSessionBufferState>(() =>
    createEmptyRawScanSessionBuffer()
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [listModalOpen, setListModalOpen] = useState(false);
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
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
  const [returnSaveError, setReturnSaveError] = useState<string | null>(null);
  const [validatingLoading, setValidatingLoading] = useState(false);
  const { feedback, showFeedback } = useEpcFeedbackToast();

  const scannerRef = useRef<ScanSimulationService>(new ScanSimulationService());
  const sessionIdRef = useRef<string | null>(null);
  const sessionScenarioRef = useRef<P2ScanScenarioDefinition | null>(null);
  const queueControllerRef = useRef<ScannerQueueController>(
    new ScannerQueueController([], [])
  );
  const continuousStreamRef = useRef<ContinuousRfidScanStream | null>(null);
  const scanBufferRef = useRef<RawScanSessionBufferState>(scanBuffer);
  scanBufferRef.current = scanBuffer;
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const validatingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scenarios = useMemo(() => {
    if (!selectedTransfer) return null;
    const alreadyValidCodes = (workingReceipt?.recordedValidEpcs ?? []).map(
      (e) => e.epcCode
    );
    return buildP2ScanScenariosForTransfer(
      dataset,
      selectedTransfer,
      alreadyValidCodes
    );
  }, [dataset, selectedTransfer, workingReceipt?.recordedValidEpcs]);

  const clearScanTimer = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const isTerminal =
      scanState === ScanSessionState.STOPPED ||
      scanState === ScanSessionState.CANCELLED;
    const hasUnrecorded = !isTerminal && scanBuffer.observations.length > 0;
    setHasPendingScanAttempt(hasUnrecorded);
  }, [scanBuffer.observations.length, scanState, setHasPendingScanAttempt]);

  useEffect(() => {
    return () => {
      clearScanTimer();
      if (validatingTimerRef.current) {
        clearTimeout(validatingTimerRef.current);
      }
      setHasPendingScanAttempt(false);
    };
  }, [clearScanTimer, setHasPendingScanAttempt]);

  if (
    !selectedTransfer ||
    !workingReceipt ||
    !scenarios ||
    selectedTransfer.status !== TransferStatus.IN_TRANSIT ||
    selectedTransfer.destinationWarehouseId !== activeWarehouse.id
  ) {
    return (
      <MobileAppShell
        screenId="P2-SCANNER-FALLBACK"
        sourceNodeId="2458:1322"
      >
        <AppHeader
          title="Quét EPC (Nhận hàng)"
          variant="submenu"
          onBack={() => onNavigate(P2_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[14px] text-[#4A5565]">
            Không tìm thấy phiên nhận hàng RFID đang hoạt động.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P2_ROUTE_PATHS.LIST)}
            className="mt-[16px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách phiếu nhận
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const sourceWarehouseName =
    dataset.warehouses.find((w) => w.id === selectedTransfer.sourceWarehouseId)
      ?.name ?? selectedTransfer.sourceWarehouseId;

  const ensureSession = (): string => {
    if (sessionIdRef.current) return sessionIdRef.current;
    const created = scannerRef.current.createSession({
      moduleId: 'P2',
      mode: ScannerMode.RFID,
      warehouseId: activeWarehouse.id,
    });
    sessionIdRef.current = created.sessionId;
    return created.sessionId;
  };

  const pumpQueue = (sessionId: string) => {
    clearScanTimer();
    scanTimerRef.current = setInterval(() => {
      const activeSession = scannerRef.current.getSession(sessionId);
      if (!activeSession || activeSession.state !== ScanSessionState.SCANNING) {
        clearScanTimer();
        return;
      }

      if (
        !queueControllerRef.current.hasNextInActiveWave() &&
        queueControllerRef.current.getRemainingTotal() > 0
      ) {
        queueControllerRef.current.resume();
      }

      let nextCode = queueControllerRef.current.takeNext();
      if (!nextCode && continuousStreamRef.current) {
        const excluded = new Set<string>();
        for (const obs of scanBufferRef.current.observations) {
          excluded.add(normalizeRawScanEpc(obs.epcCode));
        }
        for (const sup of scanBufferRef.current.suppressedEpcCodes) {
          excluded.add(normalizeRawScanEpc(sup));
        }
        for (const rec of workingReceipt.recordedValidEpcs) {
          excluded.add(normalizeRawScanEpc(rec.epcCode));
        }
        for (const rec of workingReceipt.recordedUnexpectedEligibleEpcs ?? []) {
          excluded.add(normalizeRawScanEpc(rec.epcCode));
        }
        for (const rec of workingReceipt.recordedInvalidEpcs) {
          excluded.add(normalizeRawScanEpc(rec.epcCode));
        }
        nextCode = continuousStreamRef.current.nextCode(excluded);
      }

      if (!nextCode) return;

      try {
        const evt = scannerRef.current.injectScanEvent({
          sessionId,
          rawValue: nextCode,
          signalStrength: -46,
        });
        const normalized = evt.rawValue.trim().toUpperCase();
        setScanBuffer((prev) =>
          appendRawScanObservation(
            prev,
            {
              epcCode: normalized,
              skuCode: null,
              skuName: null,
              statusTone: 'neutral',
            },
            { deduplicateByEpc: true, newestFirst: true }
          ).state
        );
      } catch {
        clearScanTimer();
      }
    }, 240);
  };

  const handleStartOrResume = () => {
    const scenarioList = Object.values(scenarios);
    const sessionId = ensureSession();

    if (scanState === ScanSessionState.IDLE) {
      const chosen =
        selectAutomaticScanScenario(scenarioList, {
          moduleKey: 'P2_TRANSFER_IN_RFID',
          hasObservations: (sc) =>
            sc.initialBurst.length > 0 || sc.resumeBurst.length > 0,
        }) ?? scenarioList[0];

      const alreadyRecordedSet = new Set<string>();
      for (const rec of workingReceipt.recordedValidEpcs) {
        alreadyRecordedSet.add(normalizeRawScanEpc(rec.epcCode));
      }
      for (const rec of workingReceipt.recordedUnexpectedEligibleEpcs ?? []) {
        alreadyRecordedSet.add(normalizeRawScanEpc(rec.epcCode));
      }
      for (const rec of workingReceipt.recordedInvalidEpcs) {
        alreadyRecordedSet.add(normalizeRawScanEpc(rec.epcCode));
      }

      const freshInitialBurst = (chosen ? chosen.initialBurst : []).filter(
        (code) => !alreadyRecordedSet.has(normalizeRawScanEpc(code))
      );
      const freshResumeBurst = (chosen ? chosen.resumeBurst : []).filter(
        (code) => !alreadyRecordedSet.has(normalizeRawScanEpc(code))
      );

      const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
      const dispatchedCodes = (
        selectedTransfer.handoff?.dispatchedEpcs ?? []
      ).map((e) => e.epcCode);

      sessionScenarioRef.current = chosen ?? null;
      continuousStreamRef.current = new ContinuousRfidScanStream({
        seedCodes: [
          ...freshInitialBurst,
          ...freshResumeBurst,
          ...dispatchedCodes,
          ...scenarioList.flatMap((sc) => [
            ...sc.initialBurst,
            ...sc.resumeBurst,
          ]),
        ],
        fallbackDatasetCodes: allKnownCodes,
        knownCodes: allKnownCodes,
        modulePrefix: 'P2',
      });

      queueControllerRef.current.reset(freshInitialBurst, freshResumeBurst);
      queueControllerRef.current.start();
      scannerRef.current.start(sessionId);
      setScanState(ScanSessionState.SCANNING);
      pumpQueue(sessionId);
      return;
    }

    if (scanState === ScanSessionState.PAUSED) {
      if (!continuousStreamRef.current) {
        const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
        continuousStreamRef.current = new ContinuousRfidScanStream({
          seedCodes: scenarioList.flatMap((sc) => [
            ...sc.initialBurst,
            ...sc.resumeBurst,
          ]),
          fallbackDatasetCodes: allKnownCodes,
          knownCodes: allKnownCodes,
          modulePrefix: 'P2',
        });
      }
      if (queueControllerRef.current.getRemainingTotal() > 0) {
        queueControllerRef.current.resume();
      }
      scannerRef.current.resume(sessionId);
      setScanState(ScanSessionState.SCANNING);
      pumpQueue(sessionId);
    }
  };

  const handlePause = () => {
    clearScanTimer();
    queueControllerRef.current.pause();
    if (sessionIdRef.current) {
      try {
        scannerRef.current.pause(sessionIdRef.current);
      } catch {
        // Ignore
      }
    }
    setScanState(ScanSessionState.PAUSED);
  };

  const handlePrimaryScanToggle = () => {
    if (scanState === ScanSessionState.SCANNING) {
      handlePause();
    } else {
      handleStartOrResume();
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
      scanState !== ScanSessionState.PAUSED ||
      scanBuffer.observations.length === 0
    ) {
      return;
    }

    clearScanTimer();
    setValidatingLoading(true);
    // AC-12: Pass strictly retained observations (excluding all removed EPCs)
    const rawCodes = extractRetainedEpcCodes(scanBuffer.observations);

    validatingTimerRef.current = setTimeout(() => {
      validatingTimerRef.current = null;
      const outcome = recordScannedEpcBatch(rawCodes);
      setValidatingLoading(false);

      if (!outcome.success) {
        showToast(
          outcome.errorMessage ?? 'Không thể xác thực danh sách EPC đã quét.'
        );
        return;
      }

      if (sessionIdRef.current) {
        try {
          scannerRef.current.stop(sessionIdRef.current);
        } catch {
          // Ignore terminal error
        }
      }
      queueControllerRef.current.cancel();
      setScanBuffer(createEmptyRawScanSessionBuffer());
      setSelectedIds(new Set());
      setScanState(ScanSessionState.STOPPED);
      setHasPendingScanAttempt(false);
      onNavigate(P2_ROUTE_PATHS.DETAIL);
    }, 420);
  };

  const handleRequestCancel = () => {
    if (scanState === ScanSessionState.SCANNING) {
      handlePause();
    }
    if (scanBuffer.observations.length === 0) {
      if (sessionIdRef.current) {
        try {
          scannerRef.current.cancel(sessionIdRef.current);
        } catch {
          // Ignore
        }
      }
      queueControllerRef.current.cancel();
      setScanState(ScanSessionState.CANCELLED);
      setHasPendingScanAttempt(false);
      onNavigate(P2_ROUTE_PATHS.DETAIL);
      return;
    }
    setCancelConfirmOpen(true);
  };

  const handleConfirmCancel = () => {
    clearScanTimer();
    if (sessionIdRef.current) {
      try {
        scannerRef.current.cancel(sessionIdRef.current);
      } catch {
        // Ignore
      }
    }
    queueControllerRef.current.cancel();
    setScanBuffer(createEmptyRawScanSessionBuffer());
    setSelectedIds(new Set());
    setScanState(ScanSessionState.CANCELLED);
    setCancelConfirmOpen(false);
    setHasPendingScanAttempt(false);
    onNavigate(P2_ROUTE_PATHS.DETAIL);
  };

  const isScanning = scanState === ScanSessionState.SCANNING;
  const isPaused = scanState === ScanSessionState.PAUSED;
  const uniqueCount = scanBuffer.observations.length;
  const selectedCount = selectedIds.size;
  const canRecord = isPaused && uniqueCount > 0 && !validatingLoading;
  const canCancel = !isScanning && !validatingLoading;

  const sourceNodeId = uniqueCount > 0 ? '2458:1366' : '2458:1322';

  const fabActions: GlobalFloatingActionItem[] = [
    ...(selectedCount > 0
      ? [
          {
            id: 'p2-scan-bulk-delete',
            label: `Xóa đã chọn (${selectedCount})`,
            icon: <Trash2 className="w-[17px] h-[17px]" />,
            onClick: () => setBulkDeleteOpen(true),
            tone: 'danger' as const,
            disabled: validatingLoading,
          } satisfies GlobalFloatingActionItem,
        ]
      : []),
    {
      id: 'p2-scan-record',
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
      id: 'p2-scan-cancel',
      label: 'Hủy',
      icon: <CloseIcon className="w-[17px] h-[17px]" />,
      onClick: handleRequestCancel,
      variant: 'secondary',
      disabled: !canCancel,
    },
    createReturnToListFabAction(
      () => {
        if (validatingLoading) return;
        setReturnSaveError(null);
        if (isScanning) {
          handlePause();
        }
        const hasPersisted =
          selectedTransfer.receipt?.progressStatus ===
          TransferReceivingProgressStatus.SAVED;
        const decision = evaluateReturnToListGuard({
          hasUnrecordedScanData: uniqueCount > 0,
          lifecycle: 'DRAFT',
          isPersistedDraft: hasPersisted,
          isDirty: Boolean(workingReceipt?.isDirty),
          canSaveDraft: true,
        });
        if (decision.kind === 'DIRECT_NAVIGATE') {
          if (sessionIdRef.current) {
            scannerRef.current.cancel(sessionIdRef.current);
          }
          setHasPendingScanAttempt(false);
          discardWorkingReceipt();
          onNavigate(resolveModuleReturnDestination('P2'));
          return;
        }
        setReturnGuardKind(decision.kind);
      },
      {
        id: 'p2-scan-return-to-list',
        disabled: validatingLoading,
      }
    ),
  ];

  return (
    <MobileAppShell
      screenId="P2-RFID-RAW-SCANNER"
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title="Quét EPC (Nhận hàng)"
        variant="submenu"
        onBack={handleRequestCancel}
        backAriaLabel="Quay lại phiếu nhận"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 flex flex-col min-h-0 bg-[#F9FAFB] px-[16px] pt-[12px] pb-[calc(12px+env(safe-area-inset-bottom,0px))] gap-[12px]">
        {/* P2-specific Business Context Card (Mã Phiếu Chuyển & Kho nhận) */}
        <section className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[11px] space-y-[4px]">
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#1447E6]">
              Phiếu chuyển nhận hàng
            </span>
            <span className="text-[12px] font-mono font-bold text-[#1C398E]">
              {selectedTransfer.documentCode}
            </span>
          </div>
          <div className="flex items-center gap-[6px] text-[12px] font-medium text-[#1E3A8A] flex-wrap">
            <span>{sourceWarehouseName}</span>
            <ArrowRight className="w-[13px] h-[13px] shrink-0 text-[#155DFC]" />
            <span className="font-semibold">{activeWarehouse.name}</span>
          </div>
        </section>

        {/* Standardized Scanner Status + Counter + Direct Scan CTA (R2.7 + Refinement #03) */}
        <RawScannerStatusCard
          scanState={scanState}
          scannedCount={uniqueCount}
          onPrimaryScanToggle={handlePrimaryScanToggle}
          primaryButtonDisabled={validatingLoading}
        />

        {/* Unified Raw EPC List (NO Result Tabs, NO pre-record SKU classification leak) */}
        <RawScanningEpcListSection
          observations={scanBuffer.observations}
          hideSkuMetadataLine
          isScanning={isScanning}
          onPauseScannerForRemoval={handlePause}
          suppressedEpcCodes={scanBuffer.suppressedEpcCodes}
          onAllowRescanSuppressed={handleAllowRescanSuppressed}
          searchQuery={searchQuery}
          searchMode={searchMode}
          onManualSearchChange={setManualSearchQuery}
          onQrScanResult={applyQrSearchResult}
          onClearSearch={clearSearch}
          qrOpenToken={qrOpenToken}
          onRequestOpenQrScanner={requestOpenQrScanner}
          qrContextLabel="Danh sách EPC đang quét (Nhận hàng)"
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
          cancelConfirmOpen ||
          Boolean(returnGuardKind) ||
          validatingLoading ||
          qrModalOpen ||
          bulkDeleteOpen ||
          listModalOpen
        }
      />

      {/* Validation Loading Dialog (Node 2458:1497) */}
      <ReceivingLoadingDialog
        open={validatingLoading}
        title="Đang kiểm tra EPC"
        description="Đang xác thực và tự động xử lý EPC"
        sourceNodeId="2458:1497"
      />

      {/* Cancel Scan Confirmation Dialog */}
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
        canSaveDraft
        documentCode={selectedTransfer.documentCode}
        saveError={returnSaveError}
        isSaving={isMutating}
        onStay={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
        }}
        onSaveAndReturn={() => {
          setReturnSaveError(null);
          if (sessionIdRef.current) {
            scannerRef.current.cancel(sessionIdRef.current);
          }
          setHasPendingScanAttempt(false);
          const res = saveProgress();
          if (!res.success) {
            setReturnSaveError(
              res.errorMessage ?? 'Không thể lưu tạm phiếu nhận. Vui lòng thử lại.'
            );
            return;
          }
          setReturnGuardKind(null);
          onNavigate(resolveModuleReturnDestination('P2'));
        }}
        onDiscardAndReturn={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
          if (sessionIdRef.current) {
            scannerRef.current.cancel(sessionIdRef.current);
          }
          setHasPendingScanAttempt(false);
          discardWorkingReceipt();
          onNavigate(resolveModuleReturnDestination('P2'));
        }}
        onConfirmCleanDraftReturn={() => {
          setReturnSaveError(null);
          setReturnGuardKind(null);
          if (sessionIdRef.current) {
            scannerRef.current.cancel(sessionIdRef.current);
          }
          setHasPendingScanAttempt(false);
          discardWorkingReceipt();
          onNavigate(resolveModuleReturnDestination('P2'));
        }}
      />
    </MobileAppShell>
  );
};
