/**
 * Phase 06, Phase 07 & Phase 08 — P10: Quét EPC (Nhập hàng) — Continuous Pure Raw RFID Scanner
 * Figma V2 Node: 1710:907 + Legacy Notice 1626:14 + Global Raw Scanning Standard:
 * - Strictly OMITS Radar lookup button in the raw scan capture screen (Notice 1626:14).
 * - Continuous RFID EPC generation while in SCANNING state — ONLY stops when user taps "Dừng Quét"
 *   (or pauses for removal / cancels / records / unmounts).
 * - Pure neutral Raw EPC List during scanning: ZERO Hợp lệ / Không hợp lệ / Cần xử lý badges,
 *   ZERO pre-classified SKU metadata line (`hideSkuMetadataLine`), ZERO pre-record invalid blockers.
 * - Unrestricted `Ghi nhận` after stopping scan: all retained raw EPCs are recorded and classified
 *   into `Hợp lệ` and `Không hợp lệ` on the Result screens (`ReceivingEpcDetailScreen` & `SupplierReceivingEditorScreen`).
 */

import {
  AlertTriangle,
  CheckCircle2,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  EpcValidBulkRemoveConfirmationDialog,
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
  BatchTagReceiptState,
  EpcBatchStatus,
  isEpcBatchDocument,
} from '../../../domain/models/epcBatch';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
  ReturnToListGuardDecisionKind,
} from '../../../services/navigation/returnToListPolicy';
import {
  collectAllKnownDatasetEpcCodes,
  ContinuousRfidScanStream,
  interleaveEpcPools,
} from '../../../services/scanner/continuousRfidStream';
import {
  allowRescanSuppressedEpcs,
  appendRawScanObservation,
  createEmptyRawScanSessionBuffer,
  extractRetainedEpcCodes,
  freezeSelectionForRemoval,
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
import { P10_ROUTE_PATHS } from '../p10Routes';
import { buildP10RfidScanScenarios } from '../services/packingReceivingFixtureProvider';
import { evaluateReceivingScanCapture } from '../services/receivingTagEligibilityPolicy';
import { usePackingReceiving } from '../state/PackingReceivingContext';

const P10_CONTINUOUS_SCAN_INTERVAL_MS = 260;

export const ReceivingRfidScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const {
    dataset,
    workingReceipt,
    workingReceiptDirty,
    isWorkingReceiptPersistedDraft,
    receiptEntryOrigin,
    activeReceiptLineId,
    commitScanToActiveLine,
    setHasPendingScanAttempt,
    setEpcDetailUiState,
    saveCurrentDraft,
    discardWorkingEdits,
    showToast,
  } = usePackingReceiving();

  const targetLine = useMemo(
    () =>
      workingReceipt?.receiptLines.find(
        (l) => l.packingListLineId === activeReceiptLineId
      ) ?? null,
    [workingReceipt, activeReceiptLineId]
  );

  const scenarios = useMemo(
    () => buildP10RfidScanScenarios(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  const [scanState, setScanState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [scanBuffer, setScanBuffer] = useState<RawScanSessionBufferState>(() =>
    createEmptyRawScanSessionBuffer()
  );
  const [recordError, setRecordError] = useState<string | null>(null);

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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [frozenBulkTargets, setFrozenBulkTargets] = useState<
    RawScanObservation[]
  >([]);
  const [listModalOpen, setListModalOpen] = useState(false);
  const [returnGuardOpen, setReturnGuardOpen] = useState(false);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
  const [returnCanSaveDraft, setReturnCanSaveDraft] = useState(false);
  const [returnSaveError, setReturnSaveError] = useState<string | null>(null);
  const { toast, showFeedback } = useEpcFeedbackToast();

  const sessionIdRef = useRef<string | null>(null);
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanStreamRef = useRef<ContinuousRfidScanStream | null>(null);
  const scanBufferRef = useRef<RawScanSessionBufferState>(scanBuffer);
  scanBufferRef.current = scanBuffer;

  const retainedCodes = useMemo(
    () => extractRetainedEpcCodes(scanBuffer.observations),
    [scanBuffer.observations]
  );

  // Pure neutral raw observations (ZERO classification, ZERO SKU/unknown label during scanning)
  const rawObservations = useMemo<RawScanObservation[]>(() => {
    return scanBuffer.observations.map((obs) => ({
      observationId: obs.observationId,
      epcCode: obs.epcCode,
      capturedAt: obs.capturedAt,
      sequenceOrder: obs.sequenceOrder,
      rawEventId: obs.rawEventId,
      skuCode: null,
      skuName: null,
      statusTone: 'neutral',
      removable: true,
    }));
  }, [scanBuffer.observations]);

  const stopScanTimer = useCallback(() => {
    if (scanTimerRef.current !== null) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  }, []);

  // Sync pending scan attempt guard state
  useEffect(() => {
    setHasPendingScanAttempt(
      retainedCodes.length > 0 || scanState === ScanSessionState.SCANNING
    );
  }, [retainedCodes.length, scanState, setHasPendingScanAttempt]);

  // Cleanup scan timer & session on unmount
  useEffect(() => {
    return () => {
      stopScanTimer();
      setHasPendingScanAttempt(false);
      if (sessionIdRef.current) {
        const s = scanSimulationService.getSession(sessionIdRef.current);
        if (
          s &&
          s.state !== ScanSessionState.STOPPED &&
          s.state !== ScanSessionState.CANCELLED
        ) {
          try {
            scanSimulationService.cancel(sessionIdRef.current);
          } catch {
            // ignore cleanup errors
          }
        }
      }
    };
  }, [setHasPendingScanAttempt, stopScanTimer]);

  const handlePauseScan = useCallback(() => {
    stopScanTimer();
    if (sessionIdRef.current) {
      const cur = scanSimulationService.getSession(sessionIdRef.current);
      if (cur && cur.state === ScanSessionState.SCANNING) {
        scanSimulationService.pause(sessionIdRef.current);
      }
    }
    setScanState(ScanSessionState.PAUSED);
  }, [stopScanTimer]);

  const handleQrSearchResult = useCallback(
    (epcCode: string) => {
      applyQrSearchResult(epcCode);
      setSelectedIds(new Set());
    },
    [applyQrSearchResult]
  );

  if (!workingReceipt || !targetLine) {
    return (
      <MobileAppShell screenId="P10-RFID-SCANNER" sourceNodeId="1710:907">
        <AppHeader
          title="Quét EPC (Nhập hàng)"
          onBack={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
        />
        <main className="flex-1 bg-[#F9FAFB] p-[16px] flex flex-col items-center justify-center gap-[12px]">
          <p className="text-[14px] text-[#4A5565]">
            Chưa chọn SKU RFID để quét.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
            className="min-h-[40px] px-[16px] rounded-[8px] bg-[#155DFC] text-white text-[14px] font-medium cursor-pointer"
          >
            Quay lại Phiếu Nhập
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const ensureSession = (): string => {
    if (sessionIdRef.current) {
      const existing = scanSimulationService.getSession(sessionIdRef.current);
      if (
        existing &&
        existing.state !== ScanSessionState.STOPPED &&
        existing.state !== ScanSessionState.CANCELLED
      ) {
        return sessionIdRef.current;
      }
    }
    const created = scanSimulationService.createSession({
      moduleId: 'P10',
      mode: ScannerMode.RFID,
      warehouseId: activeWarehouse.id,
      documentContextId: `${workingReceipt.id}:${targetLine.packingListLineId}`,
    });
    sessionIdRef.current = created.sessionId;
    return created.sessionId;
  };

  const ensureContinuousStream = (): ContinuousRfidScanStream => {
    if (scanStreamRef.current) {
      return scanStreamRef.current;
    }

    const chosen =
      selectAutomaticScanScenario(scenarios, {
        moduleKey: 'P10_RECEIVING_RFID_CONTINUOUS',
        hasObservations: (sc) =>
          sc.initialBurst.length > 0 || sc.resumeBurst.length > 0,
      }) ?? scenarios[0] ?? null;

    // Collect all live valid unmapped RECEIPT_CONFIRMED supplier batch EPCs in activeWarehouse
    // plus realistic invalid EPCs across scenarios so continuous scanning yields rich valid + invalid mix
    const alreadyRecordedInReceipt = new Set<string>();
    for (const line of workingReceipt.receiptLines) {
      for (const cand of line.pendingAcceptedEpcs) {
        alreadyRecordedInReceipt.add(
          cand.canonicalEpcCode.trim().toUpperCase()
        );
      }
      for (const inv of line.pendingInvalidObservations) {
        if (!inv.resolved) {
          alreadyRecordedInReceipt.add(
            inv.canonicalEpcCode.trim().toUpperCase()
          );
        }
      }
    }
    const mappedMasterSet = new Set(
      dataset.epcs.map((e) => e.epcCode.trim().toUpperCase())
    );

    const eligibleBatchValidCodes: string[] = [];
    const invalidSampleCodes: string[] = [];

    for (const doc of dataset.epcBatches) {
      if (!isEpcBatchDocument(doc)) continue;
      for (const m of doc.expectedEpcMemberships) {
        const norm = m.canonicalEpcCode.trim().toUpperCase();
        if (!norm || alreadyRecordedInReceipt.has(norm)) continue;
        if (
          !mappedMasterSet.has(norm) &&
          doc.warehouseId === activeWarehouse.id &&
          (doc.status === EpcBatchStatus.COMPLETED ||
            doc.status === EpcBatchStatus.RECONCILING) &&
          m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
        ) {
          eligibleBatchValidCodes.push(m.canonicalEpcCode);
        } else if (invalidSampleCodes.length < 12) {
          invalidSampleCodes.push(m.canonicalEpcCode);
        }
      }
    }

    for (const sc of scenarios) {
      for (const code of [...sc.initialBurst, ...sc.resumeBurst]) {
        const norm = code.trim().toUpperCase();
        if (!norm || alreadyRecordedInReceipt.has(norm)) continue;
        if (!eligibleBatchValidCodes.some((v) => v.trim().toUpperCase() === norm)) {
          invalidSampleCodes.push(code);
        }
      }
    }

    for (const epc of dataset.epcs.slice(0, 16)) {
      const norm = epc.epcCode.trim().toUpperCase();
      if (!alreadyRecordedInReceipt.has(norm)) {
        invalidSampleCodes.push(epc.epcCode);
      }
    }

    const chosenLead = (
      chosen ? [...chosen.initialBurst, ...chosen.resumeBurst] : []
    ).filter((c) => !alreadyRecordedInReceipt.has(c.trim().toUpperCase()));
    const interleavedPool = interleaveEpcPools(
      eligibleBatchValidCodes,
      invalidSampleCodes,
      2
    );
    const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);

    const stream = new ContinuousRfidScanStream({
      seedCodes: [...chosenLead, ...interleavedPool],
      fallbackDatasetCodes: allKnownCodes,
      knownCodes: allKnownCodes,
      modulePrefix: 'P10',
    });
    scanStreamRef.current = stream;
    return stream;
  };

  const emitNextContinuousRead = (activeSessionId: string) => {
    const current = scanSimulationService.getSession(activeSessionId);
    if (!current || current.state !== ScanSessionState.SCANNING) {
      stopScanTimer();
      return;
    }

    const stream = ensureContinuousStream();
    const currentBuffer = scanBufferRef.current;
    const excluded = new Set<string>();
    for (const obs of currentBuffer.observations) {
      excluded.add(normalizeRawScanEpc(obs.epcCode));
    }
    for (const sup of currentBuffer.suppressedEpcCodes) {
      excluded.add(normalizeRawScanEpc(sup));
    }
    for (const line of workingReceipt.receiptLines) {
      for (const cand of line.pendingAcceptedEpcs) {
        excluded.add(normalizeRawScanEpc(cand.canonicalEpcCode));
      }
      for (const inv of line.pendingInvalidObservations) {
        if (!inv.resolved) {
          excluded.add(normalizeRawScanEpc(inv.canonicalEpcCode));
        }
      }
    }

    const nextCode = stream.nextCode(excluded);
    const event = scanSimulationService.injectScanEvent({
      sessionId: activeSessionId,
      rawValue: nextCode,
    });

    setRecordError(null);
    setScanBuffer((prev) =>
      appendRawScanObservation(
        prev,
        {
          epcCode: event.rawValue.trim(),
          skuCode: null,
          skuName: null,
          capturedAt: event.capturedAt,
          rawEventId: event.scanEventId,
          statusTone: 'neutral',
        },
        { deduplicateByEpc: true, newestFirst: true }
      ).state
    );
  };

  const startContinuousLoop = (activeSessionId: string) => {
    stopScanTimer();
    emitNextContinuousRead(activeSessionId);
    scanTimerRef.current = setInterval(() => {
      emitNextContinuousRead(activeSessionId);
    }, P10_CONTINUOUS_SCAN_INTERVAL_MS);
  };

  const handleStartScan = () => {
    const sid = ensureSession();
    scanSimulationService.start(sid);
    setScanState(ScanSessionState.SCANNING);
    startContinuousLoop(sid);
  };

  const handleResumeScan = () => {
    const sid = ensureSession();
    const cur = scanSimulationService.getSession(sid);
    if (cur && cur.state === ScanSessionState.PAUSED) {
      scanSimulationService.resume(sid);
    } else if (!cur || cur.state === ScanSessionState.IDLE) {
      scanSimulationService.start(sid);
    }
    setScanState(ScanSessionState.SCANNING);
    startContinuousLoop(sid);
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
    setRecordError(null);
    setScanBuffer((prev) =>
      removeRawScanObservations(prev, [obs.observationId]).state
    );
    return { ok: true, message: 'Đã xóa EPC khỏi phiên quét.' };
  };

  const handleOpenBulkDelete = () => {
    if (scanState === ScanSessionState.SCANNING) {
      handlePauseScan();
    }
    const { frozenItems } = freezeSelectionForRemoval(
      rawObservations,
      selectedIds
    );
    if (frozenItems.length === 0) return;
    setFrozenBulkTargets(frozenItems);
    setBulkDeleteConfirmOpen(true);
  };

  const handleConfirmBulkRemove = () => {
    const targets = [...frozenBulkTargets];
    setBulkDeleteConfirmOpen(false);
    setFrozenBulkTargets([]);
    if (targets.length === 0) return;

    const targetIds = targets.map((t) => t.observationId);
    setRecordError(null);
    setScanBuffer((prev) => removeRawScanObservations(prev, targetIds).state);
    const removedIdSet = new Set(targetIds);
    setSelectedIds((prev) => {
      const next = new Set<string>();
      prev.forEach((id) => {
        if (!removedIdSet.has(id)) next.add(id);
      });
      return next;
    });

    showFeedback(
      'success',
      `Đã loại bỏ ${targets.length} EPC khỏi phiên quét.`
    );
  };

  const handleAllowRescanSuppressed = () => {
    setScanBuffer((prev) => allowRescanSuppressedEpcs(prev).state);
  };

  const isScanning = scanState === ScanSessionState.SCANNING;
  const isPaused = scanState === ScanSessionState.PAUSED;
  const canRecord = isPaused && retainedCodes.length > 0;
  const selectedCount = selectedIds.size;

  const handleRecordCapture = () => {
    if (!canRecord) return;
    setRecordError(null);
    stopScanTimer();

    const sid = sessionIdRef.current ?? `P10-SES-${Date.now().toString(36)}`;
    const evaluation = evaluateReceivingScanCapture({
      dataset,
      workingReceipt,
      targetLine,
      activeWarehouseId: activeWarehouse.id,
      sessionId: sid,
      rawValues: retainedCodes,
    });

    const commitRes = commitScanToActiveLine({
      packingListLineId: targetLine.packingListLineId,
      evaluation,
      sessionId: sid,
      rawCount: scanBuffer.rawPhysicalReadCount,
      rawValues: retainedCodes,
    });

    if (!commitRes.success) {
      setRecordError(
        commitRes.errorMessage ?? 'Không thể ghi nhận kết quả quét EPC.'
      );
      return;
    }

    if (sessionIdRef.current) {
      const cur = scanSimulationService.getSession(sessionIdRef.current);
      if (
        cur &&
        (cur.state === ScanSessionState.SCANNING ||
          cur.state === ScanSessionState.PAUSED)
      ) {
        scanSimulationService.stop(sessionIdRef.current);
      }
    }
    setScanState(ScanSessionState.STOPPED);

    if (commitRes.emptySession) {
      onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
      return;
    }

    const totalClassifiedInvalids =
      commitRes.newlyInvalidCount + commitRes.autoFixedCount;

    setEpcDetailUiState((prev) => ({
      ...prev,
      lineId: targetLine.packingListLineId,
      activeTab:
        commitRes.acceptedCount === 0 && totalClassifiedInvalids > 0
          ? 'INVALID'
          : 'VALID',
    }));

    if (commitRes.newlyInvalidCount > 0 || commitRes.autoFixedCount > 0) {
      const parts: string[] = [];
      if (commitRes.acceptedCount > 0) {
        parts.push(`${commitRes.acceptedCount} EPC hợp lệ`);
      }
      if (commitRes.autoFixedCount > 0) {
        parts.push(`tự động xử lý ${commitRes.autoFixedCount} EPC Mất`);
      }
      if (commitRes.newlyInvalidCount > 0) {
        parts.push(`${commitRes.newlyInvalidCount} EPC không hợp lệ`);
      }
      showToast(`Đã ghi nhận & phân loại: ${parts.join(', ')}.`, 'info');
    } else if (commitRes.acceptedCount > 0) {
      showToast(
        `Đã ghi nhận ${commitRes.acceptedCount} EPC hợp lệ cho ${targetLine.skuCode}.`,
        'success'
      );
    }

    onNavigate(P10_ROUTE_PATHS.EPC_DETAIL);
  };

  const cancelActiveScannerSession = () => {
    stopScanTimer();
    if (sessionIdRef.current) {
      const cur = scanSimulationService.getSession(sessionIdRef.current);
      if (
        cur &&
        cur.state !== ScanSessionState.STOPPED &&
        cur.state !== ScanSessionState.CANCELLED
      ) {
        scanSimulationService.cancel(sessionIdRef.current);
      }
    }
    setHasPendingScanAttempt(false);
  };

  const handleCancelScan = () => {
    cancelActiveScannerSession();
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  const returnDestination = resolveModuleReturnDestination('P10', {
    p10Origin:
      receiptEntryOrigin === 'PL_DETAIL'
        ? 'PACKING_LISTS'
        : 'RECEIVING_DOCUMENTS',
  });

  const handleRequestReturnToList = () => {
    setReturnSaveError(null);
    if (isScanning) {
      handlePauseScan();
    }
    const decision = evaluateReturnToListGuard({
      hasUnrecordedScanData: retainedCodes.length > 0 || isScanning,
      lifecycle: isWorkingReceiptPersistedDraft ? 'DRAFT' : 'NEW_WORKING',
      isDirty: workingReceiptDirty,
      isPersistedDraft: isWorkingReceiptPersistedDraft,
      canSaveDraft: retainedCodes.length === 0,
    });
    if (decision.kind === 'DIRECT_NAVIGATE') {
      cancelActiveScannerSession();
      if (!isWorkingReceiptPersistedDraft) {
        discardWorkingEdits();
      }
      onNavigate(returnDestination);
      return;
    }
    setReturnGuardKind(decision.kind);
    setReturnCanSaveDraft(decision.canSaveDraft);
    setReturnGuardOpen(true);
  };

  const handleSaveDraftAndReturn = () => {
    setReturnSaveError(null);
    const res = saveCurrentDraft();
    if (!res.success) {
      setReturnSaveError(
        res.errorMessage ?? 'Không thể lưu tạm phiếu nhập. Vui lòng thử lại.'
      );
      return;
    }
    cancelActiveScannerSession();
    setReturnGuardOpen(false);
    showToast(
      `Đã lưu tạm ${res.document?.documentCode ?? workingReceipt.documentCode}`,
      'info'
    );
    onNavigate(returnDestination);
  };

  const handleDiscardAndReturn = () => {
    cancelActiveScannerSession();
    setReturnGuardOpen(false);
    setReturnSaveError(null);
    discardWorkingEdits();
    onNavigate(returnDestination);
  };

  const handleCleanDraftReturn = () => {
    cancelActiveScannerSession();
    setReturnGuardOpen(false);
    setReturnSaveError(null);
    onNavigate(returnDestination);
  };

  const fabActions: GlobalFloatingActionItem[] = [
    ...(selectedCount > 0
      ? [
          {
            id: 'p10-scan-bulk-remove',
            label: `Xóa đã chọn (${selectedCount})`,
            tone: 'danger' as const,
            icon: <Trash2 size={17} aria-hidden="true" />,
            onClick: handleOpenBulkDelete,
          } satisfies GlobalFloatingActionItem,
        ]
      : []),
    {
      id: 'record-capture',
      label:
        retainedCodes.length > 0
          ? `Ghi nhận (${retainedCodes.length} EPC)`
          : 'Ghi nhận',
      tone: 'primary',
      icon: <CheckCircle2 size={17} aria-hidden="true" />,
      disabled: !canRecord,
      disabledReason: isScanning
        ? 'Vui lòng nhấn "Dừng Quét" trước khi ghi nhận.'
        : retainedCodes.length === 0
          ? 'Chưa có EPC nào được quét.'
          : undefined,
      onClick: handleRecordCapture,
    },
    {
      id: 'cancel-scan',
      label: 'Hủy',
      tone: 'neutral',
      icon: <X size={17} aria-hidden="true" />,
      onClick: handleCancelScan,
    },
    createReturnToListFabAction(handleRequestReturnToList, {
      id: 'p10-scan-return-to-list',
    }),
  ];

  return (
    <MobileAppShell screenId="P10-RFID-SCANNER" sourceNodeId="1710:907">
      <AppHeader
        title="Quét EPC (Nhập hàng)"
        onBack={handleCancelScan}
        backAriaLabel="Quay lại Chi tiết Phiếu Nhập"
        sourceReference="1710:907"
      />

      <main className="flex-1 flex flex-col min-h-0 bg-[#F9FAFB] px-[16px] pt-[12px] pb-[calc(12px+env(safe-area-inset-bottom,0px))] gap-[12px]">
        {/* Light-blue Selected SKU Context Panel (#EFF6FF / #BEDBFF) */}
        <section className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] p-[14px] space-y-[4px]">
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#1447E6]">
              SKU RFID đang gán
            </span>
            <span className="text-[12px] font-semibold text-[#1447E6]">
              Đã gán trước đó: {targetLine.pendingAcceptedEpcs.length} EPC
            </span>
          </div>
          <p className="text-[15px] font-semibold text-[#101828]">
            {targetLine.skuCode}
          </p>
          <p className="text-[13px] text-[#364153] truncate">
            {targetLine.productName}
          </p>
        </section>

        {/* Standardized Scanner Status + Counter + Direct Scan CTA */}
        <RawScannerStatusCard
          scanState={scanState}
          scannedCount={retainedCodes.length}
          onPrimaryScanToggle={handlePrimaryScanToggle}
          alertBanner={
            recordError ? (
              <div
                role="alert"
                className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] p-[12px] flex items-start gap-[8px] text-[12px] text-[#9F0712] text-left"
              >
                <AlertTriangle size={16} className="shrink-0 mt-[1px]" />
                <span>{recordError}</span>
              </div>
            ) : null
          }
        />

        {/* Pure Neutral Unified Raw EPC List (NO Result Tabs, NO SKU classification leak, NO Radar — Notice 1626:14) */}
        <RawScanningEpcListSection
          observations={rawObservations}
          hideSkuMetadataLine
          isScanning={isScanning}
          onPauseScannerForRemoval={handlePauseScan}
          suppressedEpcCodes={scanBuffer.suppressedEpcCodes}
          onAllowRescanSuppressed={handleAllowRescanSuppressed}
          searchQuery={searchQuery}
          searchMode={searchMode}
          onManualSearchChange={setManualSearchQuery}
          onQrScanResult={handleQrSearchResult}
          onClearSearch={clearSearch}
          qrOpenToken={qrOpenToken}
          onRequestOpenQrScanner={requestOpenQrScanner}
          qrContextLabel={targetLine.skuCode}
          onQrScannerOpenChange={setQrModalOpen}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          bulkDeleteOpen={bulkDeleteConfirmOpen}
          onBulkDeleteOpenChange={setBulkDeleteConfirmOpen}
          suppressInternalBulkDialog
          onConfirmRemoveSingle={handleConfirmRemoveSingle}
          onConfirmRemoveBulk={() => ({ ok: true })}
          feedback={toast}
          showFeedback={showFeedback}
          onModalVisibilityChange={setListModalOpen}
          emptyStateText='Nhấn "Bắt đầu Quét" để thu nhận các thẻ EPC trong vùng đọc.'
        />
      </main>

      {/* Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={fabActions}
        selectionBadgeCount={selectedCount}
        hidden={
          bulkDeleteConfirmOpen ||
          returnGuardOpen ||
          qrModalOpen ||
          listModalOpen
        }
      />

      {/* Bulk Scanned EPC Removal Confirmation Dialog */}
      <EpcValidBulkRemoveConfirmationDialog
        open={bulkDeleteConfirmOpen && frozenBulkTargets.length > 0}
        selectedCount={frozenBulkTargets.length}
        title="Xác nhận xóa EPC"
        bodyText={`Bạn có chắc muốn loại bỏ ${frozenBulkTargets.length} EPC đã chọn khỏi phiên quét hiện tại?`}
        subNote="Việc này chỉ loại bỏ kết quả quét khỏi phiên hiện tại, không xóa mã EPC khỏi hệ thống."
        confirmLabel="Xác nhận xóa"
        onCancel={() => {
          setBulkDeleteConfirmOpen(false);
          setFrozenBulkTargets([]);
        }}
        onConfirm={handleConfirmBulkRemove}
      />

      <ReturnToListGuardDialog
        open={returnGuardOpen}
        kind={returnGuardKind}
        canSaveDraft={returnCanSaveDraft}
        documentCode={workingReceipt.documentCode}
        saveError={returnSaveError}
        onStay={() => {
          setReturnGuardOpen(false);
          setReturnSaveError(null);
        }}
        onSaveAndReturn={handleSaveDraftAndReturn}
        onDiscardAndReturn={handleDiscardAndReturn}
        onConfirmCleanDraftReturn={handleCleanDraftReturn}
      />
    </MobileAppShell>
  );
};
