import {
  AlertCircle,
  CheckCircle2,
  RotateCcw,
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
  evaluateReturnToListGuard,
  ReturnToListDecisionMode,
} from '../../../services/navigation/returnToListPolicy';
import {
  BatchScanMethod,
  EpcBatchStatus,
  getBatchReconciliationRevision,
} from '../../../domain/models/epcBatch';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import {
  collectAllKnownDatasetEpcCodes,
  ContinuousRfidScanStream,
} from '../../../services/scanner/continuousRfidStream';
import {
  freezeSelectionForRemoval,
  normalizeRawScanEpc,
  RawScanObservation,
} from '../../../services/scanner/rawScanSessionUtils';
import { selectAutomaticScanScenario } from '../../../services/scanner/autoScanSimulationService';
import { ScanSessionState } from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import { buildBulkSelectionSignature } from '../../../services/utils/epcListUtils';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { EpcBatchRecordDialog } from '../components/EpcBatchDialogs';
import { EpcBatchProgressPanel } from '../components/EpcBatchProgressPanel';
import { P8_ROUTE_PATHS } from '../p8Routes';
import {
  calculateBatchPersistedCounters,
  calculateBatchScannerProjectedCounters,
} from '../services/batchCounterCalculator';
import {
  buildP8HighDensityScanPlan,
  P8ScenarioEventSpec,
} from '../services/batchFixtureProvider';
import {
  BatchRealtimeScannerController,
  BatchRealtimeScannerState,
} from '../services/batchRealtimeScannerController';
import {
  BatchTagRevocationEligibility,
  evaluateBatchTagRevocationEligibility,
} from '../services/batchReconciliationService';
import { useEpcBatch } from '../state/EpcBatchContext';

const INITIAL_SCANNER_STATE: BatchRealtimeScannerState = {
  sessionId: '',
  scanState: ScanSessionState.IDLE,
  confirmedValidResults: [],
  uncommittedInvalidObservations: [],
  failedPendingEvents: [],
  coalescedDuplicateCount: 0,
  suppressedEpcCodes: [],
  suppressedReadCount: 0,
  pausedDueToError: null,
  finalized: false,
};

const LOCKED_REVOCATION_FALLBACK =
  'EPC đã được sử dụng trong nghiệp vụ khác, không thể loại bỏ xác nhận nhận.';

/**
 * P8 Bulk RFID Reconciliation Scanner Screen (Phase 07 R2.7 Standardized)
 * Sources: 1251:428, 1251:515, 1251:613, 1251:682, 1251:787, 1251:882.
 * Authorities: HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0, HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0.
 * - Single unified Raw EPC List during scanning (NO Result Tabs; Stage B Detail/Completed keep tabs).
 * - Preserves real-time durable tag confirmation & exact R2.5 atomic receipt revocation
 *   with prior-state restoration (CREATED / CANCELLED_BY_BATCH / LOST) and append-only evidence.
 * - Distinguishes current-session scanned count from cumulative batch confirmed count.
 */
export const EpcBatchRfidScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    activeBatch,
    setDetailInitialTab,
    setHasPendingScanAttempt,
  } = useEpcBatch();
  const { activeActor } = useActorPermission();

  const [scannerState, setScannerState] = useState<BatchRealtimeScannerState>(
    INITIAL_SCANNER_STATE
  );
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);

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
  const { toast, showFeedback } = useEpcFeedbackToast();

  const [baselineConfirmedCount, setBaselineConfirmedCount] = useState<number>(
    () => (activeBatch ? calculateBatchPersistedCounters(activeBatch).confirmedCount : 0)
  );

  const controllerRef = useRef<BatchRealtimeScannerController | null>(null);
  const burstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingBurstQueueRef = useRef<P8ScenarioEventSpec[]>([]);
  const continuousStreamRef = useRef<ContinuousRfidScanStream | null>(null);
  const actorRef = useRef(activeActor);

  const clearBurstTimer = useCallback(() => {
    if (burstTimerRef.current !== null) {
      clearTimeout(burstTimerRef.current);
      burstTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    actorRef.current = activeActor;
    controllerRef.current?.updateActor(activeActor);
  }, [activeActor]);

  const activeBatchRevision = activeBatch
    ? getBatchReconciliationRevision(activeBatch)
    : 0;

  useEffect(() => {
    if (!activeBatch || activeBatch.status !== EpcBatchStatus.RECONCILING) {
      return;
    }

    // REQ-02: Snapshot pre-session persisted confirmed count on scanner entry so
    // live current-session captures never increment Đã xác nhận before Ghi nhận.
    setBaselineConfirmedCount(
      calculateBatchPersistedCounters(activeBatch).confirmedCount
    );
    clearBurstTimer();
    pendingBurstQueueRef.current = [];

    const controller = new BatchRealtimeScannerController({
      repository: mockDomainRepository,
      scannerService: scanSimulationService,
      batchId: activeBatch.id,
      activeWarehouseId: activeWarehouse.id,
      scanMethod: BatchScanMethod.RFID,
      expectedReconciliationRevision: activeBatchRevision,
      actor: actorRef.current,
      autoStart: false,
      onStateChange: (next) => {
        setScannerState(next);
        if (next.pausedDueToError) {
          setRecordError(next.pausedDueToError);
        }
      },
    });
    controllerRef.current = controller;
    setScannerState(controller.getState());
    setRecordError(null);

    return () => {
      clearBurstTimer();
      pendingBurstQueueRef.current = [];
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
      setHasPendingScanAttempt(false);
    };
  }, [
    activeBatch?.id,
    activeBatch?.status,
    activeBatchRevision,
    activeWarehouse.id,
    clearBurstTimer,
    setHasPendingScanAttempt,
  ]);

  const sessionObservationCount =
    scannerState.confirmedValidResults.length +
    scannerState.uncommittedInvalidObservations.length;

  useEffect(() => {
    const isPending =
      scannerState.uncommittedInvalidObservations.length > 0 ||
      scannerState.failedPendingEvents.length > 0 ||
      scannerState.scanState === ScanSessionState.SCANNING ||
      scannerState.scanState === ScanSessionState.PAUSED;
    setHasPendingScanAttempt(isPending);
  }, [
    scannerState.uncommittedInvalidObservations.length,
    scannerState.failedPendingEvents.length,
    scannerState.scanState,
    setHasPendingScanAttempt,
  ]);

  // REQ-05: High-density multi-burst simulation plans (actual batch expected EPCs + realistic stray reads)
  const highDensityScenarios = useMemo(() => {
    if (!activeBatch) return [];
    const basePlan = buildP8HighDensityScanPlan(dataset, activeBatch);
    if (basePlan.length === 0) return [];
    const rotated = [
      ...basePlan.slice(Math.min(3, basePlan.length)),
      ...basePlan.slice(0, Math.min(3, basePlan.length)),
    ];
    return [
      {
        id: 'P8_HIGH_DENSITY_MIXED',
        available: true,
        events: basePlan,
      },
      {
        id: 'P8_HIGH_DENSITY_STAGGERED',
        available: true,
        events: rotated,
      },
    ];
  }, [dataset, activeBatch]);

  const projected = useMemo(() => {
    if (!activeBatch) return null;
    return calculateBatchScannerProjectedCounters(
      activeBatch,
      new Set<string>(),
      scannerState.uncommittedInvalidObservations.length
    );
  }, [activeBatch, scannerState.uncommittedInvalidObservations.length]);

  const validEligibilityByTagId = useMemo(() => {
    const map = new Map<string, BatchTagRevocationEligibility>();
    if (!activeBatch) return map;
    for (const rec of scannerState.confirmedValidResults) {
      map.set(
        rec.tagId,
        evaluateBatchTagRevocationEligibility(dataset, activeBatch, rec.tagId)
      );
    }
    return map;
  }, [dataset, activeBatch, scannerState.confirmedValidResults]);

  // REQ-06: Pure neutral current-session Raw EPC List (zero Valid/Invalid status badges or classification leaks)
  const unifiedObservations = useMemo<RawScanObservation[]>(() => {
    const validRows: RawScanObservation[] =
      scannerState.confirmedValidResults.map((rec, idx) => {
        const elig = validEligibilityByTagId.get(rec.tagId);
        const isEligible = Boolean(elig?.eligible);
        return {
          observationId: `VALID::${rec.tagId}`,
          epcCode: rec.canonicalEpcCode,
          skuCode: null,
          capturedAt: rec.recordedAt,
          sequenceOrder: idx + 1,
          statusTone: 'neutral',
          removable: isEligible,
          lockedReason: isEligible
            ? null
            : (elig?.lockReason ?? LOCKED_REVOCATION_FALLBACK),
          isCommittedConfirmation: true,
          tagId: rec.tagId,
        };
      });

    const invalidRows: RawScanObservation[] =
      scannerState.uncommittedInvalidObservations.map((obs, idx) => ({
        observationId: `INVALID::${obs.observationId}`,
        epcCode: obs.canonicalEpcCode,
        skuCode: null,
        capturedAt: obs.capturedAt,
        sequenceOrder: validRows.length + idx + 1,
        statusTone: 'neutral',
        removable: true,
        isCommittedConfirmation: false,
        rawEventId: obs.observationId,
      }));

    return [...validRows, ...invalidRows].sort((a, b) =>
      b.capturedAt.localeCompare(a.capturedAt)
    );
  }, [
    scannerState.confirmedValidResults,
    scannerState.uncommittedInvalidObservations,
    validEligibilityByTagId,
  ]);

  const handlePauseScanner = useCallback(() => {
    clearBurstTimer();
    controllerRef.current?.pause();
  }, [clearBurstTimer]);

  const handleQrSearchResult = useCallback(
    (epcCode: string) => {
      applyQrSearchResult(epcCode);
      setSelectedIds(new Set());
    },
    [applyQrSearchResult]
  );

  if (
    !activeBatch ||
    activeBatch.status !== EpcBatchStatus.RECONCILING ||
    !projected
  ) {
    return (
      <MobileAppShell screenId="P8-RFID-SCANNER-FALLBACK">
        <AppHeader
          title="Đối soát Lô EPC"
          variant="submenu"
          onBack={() => onNavigate(P8_ROUTE_PATHS.DETAIL)}
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center space-y-[14px]">
          <p className="text-[15px] font-semibold text-[#101828]">
            Lô EPC không ở trạng thái Đang đối soát
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P8_ROUTE_PATHS.LIST)}
            className="h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại Danh sách Lô EPC
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const handleOpenBulkDelete = () => {
    clearBurstTimer();
    if (scannerState.scanState === ScanSessionState.SCANNING) {
      controllerRef.current?.pause();
    }
    const { frozenItems } = freezeSelectionForRemoval(
      unifiedObservations,
      selectedIds
    );
    if (frozenItems.length === 0) return;
    setFrozenBulkTargets(frozenItems);
    setBulkDeleteConfirmOpen(true);
  };

  const executeRemovalTargets = (
    targets: RawScanObservation[]
  ): { ok: boolean; message: string } => {
    const controller = controllerRef.current;
    if (!controller || targets.length === 0) {
      return { ok: false, message: 'Không có EPC hợp lệ để loại bỏ.' };
    }

    const confirmedTargets = targets.filter(
      (t) => t.isCommittedConfirmation && t.tagId
    );
    const invalidTargets = targets.filter(
      (t) => !t.isCommittedConfirmation && t.rawEventId
    );

    setRecordError(null);

    // Step 1: Atomically revoke any confirmed valid tags FIRST (AC-16, AC-17, AC-19)
    let revokedCount = 0;
    if (confirmedTargets.length > 0) {
      const tagIds = confirmedTargets
        .map((t) => t.tagId!)
        .filter(Boolean);
      const sig = buildBulkSelectionSignature(tagIds);
      const res = controller.revokeConfirmedTags(tagIds, {
        expectedSelectionSignature: sig,
      });
      if (!res.success) {
        const errMsg =
          res.errorMessage ??
          'Không thể hủy xác nhận EPC đã chọn. Dữ liệu vẫn được bảo toàn.';
        setRecordError(errMsg);
        return { ok: false, message: errMsg };
      }
      revokedCount = res.revokedCount;
    }

    // Step 2: Remove uncommitted invalid observations
    let removedInvalidCount = 0;
    if (invalidTargets.length > 0) {
      const obsIds = invalidTargets
        .map((t) => t.rawEventId!)
        .filter(Boolean);
      removedInvalidCount =
        controller.removeUncommittedInvalidObservations(obsIds);
    }

    const totalRemoved = revokedCount + removedInvalidCount;
    if (revokedCount > 0 && removedInvalidCount > 0) {
      return {
        ok: true,
        message: `Đã hủy xác nhận ${revokedCount} EPC hợp lệ và xóa ${removedInvalidCount} EPC lỗi.`,
      };
    }
    if (revokedCount > 0) {
      return {
        ok: true,
        message: `Đã hủy xác nhận ${revokedCount} EPC và khôi phục trạng thái trước quét.`,
      };
    }
    return {
      ok: true,
      message:
        totalRemoved === 1
          ? 'Đã xóa EPC khỏi phiên quét.'
          : `Đã loại bỏ ${totalRemoved} EPC khỏi phiên quét.`,
    };
  };

  const handleConfirmSingleRemove = (obs: RawScanObservation) => {
    return executeRemovalTargets([obs]);
  };

  const handleConfirmBulkRemove = () => {
    const targets = [...frozenBulkTargets];
    setBulkDeleteConfirmOpen(false);
    setFrozenBulkTargets([]);
    const res = executeRemovalTargets(targets);
    if (res.ok) {
      const removedIds = new Set(targets.map((t) => t.observationId));
      setSelectedIds((prev) => {
        const next = new Set<string>();
        prev.forEach((id) => {
          if (!removedIds.has(id)) next.add(id);
        });
        return next;
      });
      showFeedback('success', res.message);
    } else {
      showFeedback('error', res.message);
    }
  };

  const handleAllowRescanSuppressed = () => {
    controllerRef.current?.allowRescanSuppressedEpcs();
  };

  const ensureContinuousBatchStream = (): ContinuousRfidScanStream => {
    if (continuousStreamRef.current) {
      return continuousStreamRef.current;
    }
    const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
    const batchCodes = activeBatch.expectedEpcMemberships.map(
      (m) => m.canonicalEpcCode
    );
    const scenarioCodes = highDensityScenarios.flatMap((sc) =>
      sc.events.map((ev) => ev.rawValue)
    );
    const stream = new ContinuousRfidScanStream({
      seedCodes: [...scenarioCodes, ...batchCodes],
      fallbackDatasetCodes: allKnownCodes,
      knownCodes: allKnownCodes,
      modulePrefix: 'P8',
    });
    continuousStreamRef.current = stream;
    return stream;
  };

  const pumpHighDensityBursts = () => {
    clearBurstTimer();
    const controller = controllerRef.current;
    if (!controller) return;
    const currentState = controller.getState();
    if (currentState.scanState !== ScanSessionState.SCANNING) return;

    const suppressedSet = new Set(
      currentState.suppressedEpcCodes.map((c) => normalizeRawScanEpc(c))
    );
    const queue = pendingBurstQueueRef.current;

    if (queue.length > 0) {
      const burstSize = Math.min(3, queue.length);
      const chunk = queue.splice(0, burstSize);

      for (const evt of chunk) {
        const normalized = normalizeRawScanEpc(evt.rawValue);
        if (suppressedSet.has(normalized)) continue;
        if (controller.getState().scanState !== ScanSessionState.SCANNING) {
          break;
        }
        controller.injectScan(
          evt.rawValue,
          Boolean(evt.explicitLogicalDuplicate)
        );
      }
    } else {
      const stream = ensureContinuousBatchStream();
      const latestState = controller.getState();
      const excluded = new Set<string>(suppressedSet);
      for (const rec of latestState.confirmedValidResults) {
        excluded.add(normalizeRawScanEpc(rec.canonicalEpcCode));
      }
      for (const obs of latestState.uncommittedInvalidObservations) {
        excluded.add(normalizeRawScanEpc(obs.canonicalEpcCode));
      }
      for (const m of activeBatch.expectedEpcMemberships) {
        if (m.receiptState === 'RECEIPT_CONFIRMED') {
          excluded.add(normalizeRawScanEpc(m.canonicalEpcCode));
        }
      }
      for (const inv of activeBatch.recordedInvalidResults ?? []) {
        excluded.add(normalizeRawScanEpc(inv.canonicalEpcCode));
      }
      const nextCode = stream.nextCode(excluded);
      if (controller.getState().scanState === ScanSessionState.SCANNING) {
        controller.injectScan(nextCode, false);
      }
    }

    if (controller.getState().scanState === ScanSessionState.SCANNING) {
      burstTimerRef.current = setTimeout(pumpHighDensityBursts, 240);
    }
  };

  const handlePrimaryScanControl = () => {
    const controller = controllerRef.current;
    if (!controller) return;
    setRecordError(null);

    if (scannerState.scanState === ScanSessionState.IDLE) {
      controller.clearError();
      controller.start();
      const chosen =
        selectAutomaticScanScenario(highDensityScenarios, {
          moduleKey: 'P8_BATCH_RFID',
          hasObservations: (sc) => sc.events.length > 0,
        }) ?? highDensityScenarios[0] ?? null;

      const alreadyRecordedSet = new Set<string>();
      for (const m of activeBatch.expectedEpcMemberships) {
        if (m.receiptState === 'RECEIPT_CONFIRMED') {
          alreadyRecordedSet.add(normalizeRawScanEpc(m.canonicalEpcCode));
        }
      }
      for (const inv of activeBatch.recordedInvalidResults ?? []) {
        alreadyRecordedSet.add(normalizeRawScanEpc(inv.canonicalEpcCode));
      }

      const unconfirmedBatchCodes = activeBatch.expectedEpcMemberships
        .filter((m) => m.receiptState !== 'RECEIPT_CONFIRMED')
        .map((m) => m.canonicalEpcCode);
      const freshChosenEvents = (chosen ? chosen.events : []).filter(
        (ev) => !alreadyRecordedSet.has(normalizeRawScanEpc(ev.rawValue))
      );

      const allKnownCodes = collectAllKnownDatasetEpcCodes(dataset);
      continuousStreamRef.current = new ContinuousRfidScanStream({
        seedCodes: [
          ...freshChosenEvents.map((ev) => ev.rawValue),
          ...unconfirmedBatchCodes,
          ...highDensityScenarios.flatMap((sc) =>
            sc.events.map((ev) => ev.rawValue)
          ),
        ],
        fallbackDatasetCodes: allKnownCodes,
        knownCodes: allKnownCodes,
        modulePrefix: 'P8',
      });

      if (freshChosenEvents.length > 0 && sessionObservationCount === 0) {
        pendingBurstQueueRef.current = [...freshChosenEvents];
      }
      pumpHighDensityBursts();
      return;
    }

    if (scannerState.scanState === ScanSessionState.SCANNING) {
      clearBurstTimer();
      controller.pause();
      return;
    }

    if (scannerState.scanState === ScanSessionState.PAUSED) {
      controller.resume();
      pumpHighDensityBursts();
    }
  };

  const handleRetryFailedEvents = () => {
    const controller = controllerRef.current;
    if (!controller) return;
    setRecordError(null);
    const results = controller.retryFailedEvents();
    const failed = results.find((r) => !r.success);
    if (failed) {
      setRecordError(
        failed.errorMessage ??
          'Vẫn không thể lưu xác nhận EPC. Vui lòng thử lại.'
      );
    }
  };

  const handleOpenRecordDialog = () => {
    if (sessionObservationCount === 0) return;
    clearBurstTimer();
    setRecordError(null);
    controllerRef.current?.pause();
    setRecordDialogOpen(true);
  };

  const handleConfirmRecord = () => {
    clearBurstTimer();
    pendingBurstQueueRef.current = [];
    const controller = controllerRef.current;
    if (!controller) return;

    const res = controller.finalizeSession();
    setRecordDialogOpen(false);

    if (!res.success) {
      setRecordError(
        res.errorMessage ??
          'Không thể lưu kết quả ghi nhận. Các EPC hợp lệ đã xác nhận vẫn được bảo toàn.'
      );
      return;
    }

    setHasPendingScanAttempt(false);
    setDetailInitialTab(
      (res.recordedValidCount ?? 0) > 0 ? 'VALID' : 'INVALID'
    );
    onNavigate(P8_ROUTE_PATHS.DETAIL);
  };

  const handleCancelScanner = () => {
    clearBurstTimer();
    pendingBurstQueueRef.current = [];
    controllerRef.current?.cancelSession();
    setHasPendingScanAttempt(false);
    onBack();
  };

  const executeCleanReturnToList = () => {
    clearBurstTimer();
    pendingBurstQueueRef.current = [];
    setReturnGuardMode(null);
    controllerRef.current?.cancelSession();
    setHasPendingScanAttempt(false);
    setDetailInitialTab('UNSCANNED');
    onNavigate(P8_ROUTE_PATHS.LIST);
  };

  const handleRequestReturnToList = () => {
    clearBurstTimer();
    if (scannerState.scanState === ScanSessionState.SCANNING) {
      controllerRef.current?.pause();
    }
    const hasUncommittedInvalid =
      scannerState.uncommittedInvalidObservations.length > 0 ||
      scannerState.failedPendingEvents.length > 0;
    const decision = evaluateReturnToListGuard({
      isActiveScanner: true,
      hasUnrecordedScanData: hasUncommittedInvalid,
      isRealTimeConfirmedModule: true,
    });
    if (decision.mode === 'DIRECT') {
      executeCleanReturnToList();
      return;
    }
    setReturnGuardMode(decision.mode);
  };

  const isScanning = scannerState.scanState === ScanSessionState.SCANNING;
  const selectedCount = selectedIds.size;
  const displayError = recordError ?? scannerState.pausedDueToError;
  const bulkConfirmedCount = frozenBulkTargets.filter(
    (t) => t.isCommittedConfirmation
  ).length;

  const sourceNodeId =
    scannerState.scanState === ScanSessionState.SCANNING
      ? sessionObservationCount > 0
        ? '1251:787'
        : '1251:515'
      : scannerState.scanState === ScanSessionState.PAUSED
        ? '1251:613'
        : '1251:428';

  const fabActions: GlobalFloatingActionItem[] = [
    ...(selectedCount > 0
      ? [
          {
            id: 'p8-rfid-bulk-remove',
            label: `Xóa đã chọn (${selectedCount})`,
            tone: 'danger' as const,
            icon: <Trash2 size={17} aria-hidden="true" />,
            onClick: handleOpenBulkDelete,
          } satisfies GlobalFloatingActionItem,
        ]
      : []),
    {
      id: 'record-batch-rfid',
      label: `Ghi nhận (${sessionObservationCount} EPC)`,
      tone: 'primary',
      icon: <CheckCircle2 size={17} aria-hidden="true" />,
      disabled: sessionObservationCount === 0,
      disabledReason:
        sessionObservationCount === 0
          ? 'Chưa có EPC nào được quét trong phiên này.'
          : undefined,
      onClick: handleOpenRecordDialog,
    },
    {
      id: 'cancel-scanner',
      label:
        scannerState.confirmedValidResults.length > 0
          ? 'Đóng (giữ nguyên EPC đã xác nhận)'
          : 'Hủy',
      tone: 'neutral',
      icon: <X size={17} aria-hidden="true" />,
      onClick: handleCancelScanner,
    },
    createReturnToListFabAction(handleRequestReturnToList, {
      id: 'p8-rfid-return-to-list',
    }),
  ];

  return (
    <MobileAppShell screenId="P8-RFID-SCANNER" sourceNodeId={sourceNodeId}>
      <AppHeader
        title={`Đối soát ${activeBatch.documentCode}`}
        variant="submenu"
        onBack={handleCancelScanner}
        backAriaLabel="Quay lại Chi tiết Lô EPC"
        sourceReference={sourceNodeId}
      />

      <div className="flex-1 flex flex-col min-h-0 bg-[#F9FAFB]">
        {/* Section 01 — Baseline Cumulative Batch Progress Panel (REQ-02: frozen pre-session baseline until Ghi nhận) */}
        <EpcBatchProgressPanel
          confirmedCount={baselineConfirmedCount}
          expectedCount={projected.expectedCount}
          projectedDelta={0}
        />

        <div className="flex-1 flex flex-col min-h-0 px-[16px] pt-[12px] pb-[calc(12px+env(safe-area-inset-bottom,0px))] gap-[12px]">
          {/* Section 02 — Standardized Neutral Raw Scanner Status & Session Counter Card */}
          <RawScannerStatusCard
            scanState={scannerState.scanState}
            scannedCount={sessionObservationCount}
            counterLabel="EPC đã quét trong phiên này"
            onPrimaryScanToggle={handlePrimaryScanControl}
            alertBanner={
              displayError ? (
                <div
                  role="alert"
                  className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[12px] py-[10px] space-y-[8px] text-[13px] text-[#C10007] text-left"
                >
                  <div className="flex items-start gap-[8px]">
                    <AlertCircle
                      size={16}
                      className="shrink-0 mt-[2px]"
                      aria-hidden="true"
                    />
                    <span className="flex-1">{displayError}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setRecordError(null);
                        controllerRef.current?.clearError();
                      }}
                      aria-label="Đóng thông báo lỗi"
                      className="cursor-pointer"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  </div>
                  {scannerState.failedPendingEvents.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRetryFailedEvents}
                      className="h-[34px] px-[12px] rounded-[8px] bg-[#C10007] text-white text-[12px] font-semibold inline-flex items-center gap-[6px] cursor-pointer"
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>
                        Thử lưu lại ({scannerState.failedPendingEvents.length}{' '}
                        thẻ)
                      </span>
                    </button>
                  )}
                </div>
              ) : null
            }
          />

          {/* Section 03 — Unified Raw EPC List (NO Result Tabs during scanning — R2.7 & R11 REQ-06) */}
          <RawScanningEpcListSection
            observations={unifiedObservations}
            hideSkuMetadataLine
            isScanning={isScanning}
            onPauseScannerForRemoval={handlePauseScanner}
            suppressedEpcCodes={scannerState.suppressedEpcCodes}
            onAllowRescanSuppressed={handleAllowRescanSuppressed}
            searchQuery={searchQuery}
            searchMode={searchMode}
            onManualSearchChange={setManualSearchQuery}
            onQrScanResult={handleQrSearchResult}
            onClearSearch={clearSearch}
            qrOpenToken={qrOpenToken}
            onRequestOpenQrScanner={requestOpenQrScanner}
            qrContextLabel={`Đối soát ${activeBatch.documentCode}`}
            onQrScannerOpenChange={setQrModalOpen}
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            bulkDeleteOpen={bulkDeleteConfirmOpen}
            onBulkDeleteOpenChange={setBulkDeleteConfirmOpen}
            suppressInternalBulkDialog
            onConfirmRemoveSingle={handleConfirmSingleRemove}
            onConfirmRemoveBulk={() => ({ ok: true })}
            singleConfirmCopyResolver={(obs) =>
              obs.isCommittedConfirmation
                ? {
                    title: 'Hủy xác nhận nhận EPC?',
                    body: `Bạn có muốn loại bỏ EPC ${obs.epcCode} khỏi phiên quét hiện tại? EPC đã được xác nhận nhận sẽ được hoàn tác về đúng trạng thái trước quét (Đã tạo / Hủy (Lô) / Mất).`,
                    subNote:
                      'Lịch sử xác nhận gốc vẫn được bảo toàn kèm nhật ký hoàn tác.',
                    confirmLabel: 'Xác nhận xóa',
                  }
                : {
                    title: 'Xóa EPC khỏi phiên quét?',
                    body: `Bạn có muốn loại bỏ EPC ${obs.epcCode} khỏi kết quả quét hiện tại không? Việc này không xóa mã EPC khỏi hệ thống.`,
                    confirmLabel: 'Xác nhận xóa',
                  }
            }
            feedback={toast}
            showFeedback={showFeedback}
            onModalVisibilityChange={setListModalOpen}
            emptyStateText='Chưa có EPC nào được quét trong phiên này. Nhấn "Bắt đầu Quét" để đối soát.'
          />
        </div>
      </div>

      {/* Section 04 — Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={fabActions}
        selectionBadgeCount={selectedCount}
        hidden={
          bulkDeleteConfirmOpen ||
          recordDialogOpen ||
          qrModalOpen ||
          listModalOpen ||
          returnGuardMode !== null
        }
      />

      {/* Bulk Remove / Atomic Receipt Revocation Confirmation Dialog (R2.5 + R2.7) */}
      <EpcValidBulkRemoveConfirmationDialog
        open={bulkDeleteConfirmOpen && frozenBulkTargets.length > 0}
        selectedCount={frozenBulkTargets.length}
        title={
          bulkConfirmedCount > 0
            ? 'Xác nhận xóa EPC (Hủy xác nhận nhận)'
            : 'Xác nhận xóa EPC'
        }
        bodyText={
          bulkConfirmedCount > 0
            ? `Bạn có chắc muốn loại bỏ ${frozenBulkTargets.length} EPC đã chọn khỏi phiên quét hiện tại (gồm ${bulkConfirmedCount} EPC đã xác nhận nhận)?`
            : `Bạn có chắc muốn loại bỏ ${frozenBulkTargets.length} EPC đã chọn khỏi phiên quét hiện tại?`
        }
        subNote={
          bulkConfirmedCount > 0
            ? 'Các EPC đã xác nhận nhận sẽ được hoàn tác nguyên tử về đúng trạng thái trước đó (Đã tạo / Hủy (Lô) / Mất) kèm nhật ký hoàn tác. EPC chưa ghi nhận lỗi chỉ bị gỡ khỏi phiên quét.'
            : 'Việc này chỉ loại bỏ kết quả quét khỏi phiên hiện tại, không xóa mã EPC khỏi hệ thống.'
        }
        confirmLabel="Xác nhận xóa"
        onCancel={() => {
          setBulkDeleteConfirmOpen(false);
          setFrozenBulkTargets([]);
        }}
        onConfirm={handleConfirmBulkRemove}
      />

      {/* Recording Confirmation Dialog — Global Raw Scanning Standard (REQ-06) */}
      <EpcBatchRecordDialog
        open={recordDialogOpen}
        totalCount={sessionObservationCount}
        onConfirm={handleConfirmRecord}
        onCancel={() => setRecordDialogOpen(false)}
      />

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        titleOverride="Rời phiên quét đối soát?"
        descriptionOverride={
          scannerState.confirmedValidResults.length > 0
            ? `Các EPC hợp lệ đã xác nhận (${scannerState.confirmedValidResults.length} EPC) vẫn được bảo toàn nguyên vẹn. Chỉ các EPC lỗi chưa ghi nhận (${scannerState.uncommittedInvalidObservations.length}) sẽ bị bỏ qua khi về danh sách lô EPC.`
            : 'Các kết quả quét lỗi chưa ghi nhận trong phiên này sẽ không được lưu vào lô EPC. Bạn muốn tiếp tục về danh sách lô EPC?'
        }
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={executeCleanReturnToList}
      />
    </MobileAppShell>
  );
};
