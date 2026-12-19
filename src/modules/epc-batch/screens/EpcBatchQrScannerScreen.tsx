import {
  AlertCircle,
  CheckCircle2,
  Plus,
  QrCode,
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
import { RawScanningEpcListSection } from '../../../components/shared/RawScanningEpcListSection';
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
  freezeSelectionForRemoval,
  getCanonicalScannerStatusMeta,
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
import { buildP8ScanScenarios } from '../services/batchFixtureProvider';
import {
  BatchRealtimeScannerController,
  BatchRealtimeScannerState,
} from '../services/batchRealtimeScannerController';
import {
  BatchTagRevocationEligibility,
  evaluateBatchTagRevocationEligibility,
} from '../services/batchReconciliationService';
import { useEpcBatch } from '../state/EpcBatchContext';

const INITIAL_QR_SCANNER_STATE: BatchRealtimeScannerState = {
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
 * P8 QR Code EPC Scanner Screen (Phase 07 R2.7 Standardized) — Source 1251:350.
 * Authorities: HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0, HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0.
 * - Single unified Raw EPC List of current-session scanned QR EPCs (NO Result Tabs during scanning).
 * - Preserves real-time durable tag confirmation & atomic receipt revocation with prior-state restoration.
 * - Strictly isolates read-only QR EPC Search (`handleQrSearchResult` -> `applyQrSearchResult`)
 *   from business QR reconciliation capture (`controller.injectScan`) (AC-20).
 */
export const EpcBatchQrScannerScreen: React.FC<ModuleRouteRendererProps> = ({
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
    INITIAL_QR_SCANNER_STATE
  );
  const [manualQrCode, setManualQrCode] = useState('');
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [returnGuardMode, setReturnGuardMode] =
    useState<ReturnToListDecisionMode | null>(null);

  // Read-only EPC List Search — strictly isolated from QR reconciliation capture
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
  const actorRef = useRef(activeActor);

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

    const controller = new BatchRealtimeScannerController({
      repository: mockDomainRepository,
      scannerService: scanSimulationService,
      batchId: activeBatch.id,
      activeWarehouseId: activeWarehouse.id,
      scanMethod: BatchScanMethod.QR,
      expectedReconciliationRevision: activeBatchRevision,
      actor: actorRef.current,
      autoStart: true,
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
    setHasPendingScanAttempt,
  ]);

  const sessionObservationCount =
    scannerState.confirmedValidResults.length +
    scannerState.uncommittedInvalidObservations.length;

  useEffect(() => {
    setHasPendingScanAttempt(
      scannerState.uncommittedInvalidObservations.length > 0 ||
        scannerState.failedPendingEvents.length > 0
    );
  }, [
    scannerState.uncommittedInvalidObservations.length,
    scannerState.failedPendingEvents.length,
    setHasPendingScanAttempt,
  ]);

  const projected = useMemo(() => {
    if (!activeBatch) return null;
    return calculateBatchScannerProjectedCounters(
      activeBatch,
      new Set<string>(),
      scannerState.uncommittedInvalidObservations.length
    );
  }, [activeBatch, scannerState.uncommittedInvalidObservations.length]);

  const qrEligibleScenarios = useMemo(() => {
    if (!activeBatch) return [];
    const all = buildP8ScanScenarios(dataset, activeBatch);
    const wantedIds = new Set([
      'P8_QR_VALID',
      'P8_BATCH_CANCELLED_RECOVERY',
      'P8_LOST_TAG_RECOVERY',
      'P8_OPERATIONAL_CANCELLED',
      'P8_QR_INVALID',
      'P8_UNKNOWN_EPC',
    ]);
    return all.filter(
      (s) => wantedIds.has(s.id) && s.available && s.events.length > 0
    );
  }, [dataset, activeBatch]);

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
    controllerRef.current?.pause();
  }, []);

  const handleQrSearchResult = useCallback(
    (epcCode: string) => {
      // Strictly EPC_LIST_SEARCH read-only filter — NEVER invokes controller.injectScan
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
      <MobileAppShell screenId="P8-QR-SCANNER-FALLBACK">
        <AppHeader
          title="Quét QR EPC"
          variant="submenu"
          onBack={() => onNavigate(P8_ROUTE_PATHS.DETAIL)}
          sourceReference="1251:350"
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

  const injectQrCode = (rawValue: string) => {
    const trimmed = rawValue.trim();
    const controller = controllerRef.current;
    if (!trimmed || !controller) return;
    setRecordError(null);
    controller.clearError();
    controller.injectScan(trimmed, false);
  };

  const handleAutomaticQrScan = () => {
    const chosen = selectAutomaticScanScenario(qrEligibleScenarios, {
      moduleKey: 'P8_BATCH_QR',
      hasObservations: (sc) => sc.events.length > 0,
    });
    const first = chosen?.events[0];
    if (first) {
      injectQrCode(first.rawValue);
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
          'Vẫn không thể lưu xác nhận mã QR. Vui lòng thử lại.'
      );
    }
  };

  const handleOpenRecordDialog = () => {
    if (sessionObservationCount === 0) return;
    setRecordError(null);
    controllerRef.current?.pause();
    setRecordDialogOpen(true);
  };

  const handleConfirmRecord = () => {
    const controller = controllerRef.current;
    if (!controller) return;

    const res = controller.finalizeSession();
    setRecordDialogOpen(false);

    if (!res.success) {
      setRecordError(
        res.errorMessage ??
          'Không thể lưu kết quả quét QR. Các EPC hợp lệ đã xác nhận vẫn được bảo toàn.'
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
    controllerRef.current?.cancelSession();
    setHasPendingScanAttempt(false);
    onBack();
  };

  const executeCleanReturnToList = () => {
    setReturnGuardMode(null);
    controllerRef.current?.cancelSession();
    setHasPendingScanAttempt(false);
    setDetailInitialTab('UNSCANNED');
    onNavigate(P8_ROUTE_PATHS.LIST);
  };

  const handleRequestReturnToList = () => {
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
  const statusMeta = getCanonicalScannerStatusMeta(scannerState.scanState);
  const selectedCount = selectedIds.size;
  const displayError = recordError ?? scannerState.pausedDueToError;
  const bulkConfirmedCount = frozenBulkTargets.filter(
    (t) => t.isCommittedConfirmation
  ).length;

  const fabActions: GlobalFloatingActionItem[] = [
    ...(selectedCount > 0
      ? [
          {
            id: 'p8-qr-bulk-remove',
            label: `Xóa đã chọn (${selectedCount})`,
            tone: 'danger' as const,
            icon: <Trash2 size={17} aria-hidden="true" />,
            onClick: handleOpenBulkDelete,
          } satisfies GlobalFloatingActionItem,
        ]
      : []),
    {
      id: 'record-batch-qr',
      label: `Ghi nhận (${sessionObservationCount} EPC)`,
      tone: 'primary',
      icon: <CheckCircle2 size={17} aria-hidden="true" />,
      disabled: sessionObservationCount === 0,
      disabledReason:
        sessionObservationCount === 0
          ? 'Chưa có mã QR EPC nào được quét trong phiên này.'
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
      id: 'p8-qr-return-to-list',
    }),
  ];

  return (
    <MobileAppShell screenId="P8-QR-SCANNER" sourceNodeId="1251:350">
      <AppHeader
        title="Quét QR EPC"
        variant="submenu"
        onBack={handleCancelScanner}
        backAriaLabel="Quay lại Chi tiết Lô EPC"
        sourceReference="1251:350"
      />

      <div className="flex-1 flex flex-col min-h-0 bg-[#F9FAFB]">
        {/* Section 00 — Baseline Cumulative Batch Progress Panel (REQ-02: frozen pre-session baseline until Ghi nhận) */}
        <EpcBatchProgressPanel
          confirmedCount={baselineConfirmedCount}
          expectedCount={projected.expectedCount}
          projectedDelta={0}
        />

        {/* Section 01 — Standardized Neutral Scanner Status Header */}
        <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[12px] flex items-center justify-between gap-[8px]">
          <div className="min-w-0">
            <span className="text-[13px] font-semibold text-[#364153] block">
              Trạng thái quét QR
            </span>
            <span className="text-[11px] text-[#6A7282] tabular-nums">
              Phiên này: {sessionObservationCount} EPC đã quét
            </span>
          </div>
          <div className="flex items-center gap-[8px] shrink-0">
            <span
              className={`inline-flex items-center gap-[6px] px-[10px] py-[4px] rounded-full text-[12px] font-medium ${statusMeta.badgeClass}`}
            >
              <span
                className={`w-[8px] h-[8px] rounded-full ${statusMeta.dotColorClass}`}
              />
              {statusMeta.statusLabel}
            </span>
            {scannerState.scanState === ScanSessionState.PAUSED && (
              <button
                type="button"
                onClick={() => controllerRef.current?.resume()}
                className="h-[30px] px-[10px] rounded-[8px] bg-[#004AAD] text-white text-[12px] font-semibold cursor-pointer"
              >
                Tiếp tục Quét
              </button>
            )}
          </div>
        </section>

        {/* Section 02 — Camera Viewfinder (Source 1251:350) */}
        <section className="bg-[#E5E7EB] px-[16px] py-[20px] flex flex-col items-center">
          <div className="relative w-full max-w-[304px] aspect-square rounded-[14px] bg-[#1E2939] border-2 border-[#00BA98] flex flex-col items-center justify-center p-[20px] text-center shadow-inner">
            <span
              aria-hidden="true"
              className="absolute top-[12px] left-[12px] w-[22px] h-[22px] border-t-[3px] border-l-[3px] border-[#00BA98] rounded-tl-[4px]"
            />
            <span
              aria-hidden="true"
              className="absolute top-[12px] right-[12px] w-[22px] h-[22px] border-t-[3px] border-r-[3px] border-[#00BA98] rounded-tr-[4px]"
            />
            <span
              aria-hidden="true"
              className="absolute bottom-[12px] left-[12px] w-[22px] h-[22px] border-b-[3px] border-l-[3px] border-[#00BA98] rounded-bl-[4px]"
            />
            <span
              aria-hidden="true"
              className="absolute bottom-[12px] right-[12px] w-[22px] h-[22px] border-b-[3px] border-r-[3px] border-[#00BA98] rounded-br-[4px]"
            />

            <QrCode size={52} className="text-white/80" aria-hidden="true" />
            <p className="mt-[14px] text-[14px] font-medium text-white">
              Hướng camera vào QR code EPC
            </p>
            <p className="mt-[4px] text-[12px] text-white/65">
              {activeBatch.documentCode} • Quét từng mã QR EPC trong phiên
            </p>
          </div>
        </section>

        {/* Section 03 — Neutral Automatic QR Capture Trigger & Manual QR Entry (REQ-01) */}
        <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[12px] space-y-[10px]">
          <button
            type="button"
            onClick={handleAutomaticQrScan}
            disabled={qrEligibleScenarios.length === 0}
            className="w-full h-[40px] rounded-[10px] bg-[#00BA98] hover:bg-[#009E81] disabled:bg-[#E5E7EB] disabled:text-[#9CA3AF] text-white text-[13px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <QrCode size={16} aria-hidden="true" />
            <span>Quét mã QR mô phỏng</span>
          </button>

          <div className="flex items-center gap-[8px] pt-[4px]">
            <input
              type="text"
              value={manualQrCode}
              onChange={(e) => setManualQrCode(e.target.value)}
              placeholder="Nhập mã EPC từ QR..."
              aria-label="Nhập mã EPC từ QR"
              className="flex-1 h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828]"
            />
            <button
              type="button"
              onClick={() => {
                if (manualQrCode.trim()) {
                  controllerRef.current?.allowRescanSuppressedEpcs([
                    manualQrCode.trim(),
                  ]);
                  injectQrCode(manualQrCode);
                  setManualQrCode('');
                }
              }}
              className="h-[38px] px-[12px] rounded-[8px] bg-[#00BA98] hover:bg-[#009E81] text-white text-[13px] font-semibold flex items-center gap-[4px] cursor-pointer"
            >
              <Plus size={14} aria-hidden="true" />
              <span>Quét QR</span>
            </button>
          </div>
        </section>

        {/* Recording Error Banner */}
        {displayError && (
          <div className="px-[16px] pt-[12px]">
            <div
              role="alert"
              className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[12px] py-[10px] space-y-[8px] text-[13px] text-[#C10007]"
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
                  aria-label="Đóng lỗi"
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
                    Thử lưu lại ({scannerState.failedPendingEvents.length} thẻ)
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Section 04 — Unified Raw EPC List (NO Result Tabs during QR scanning — R2.7 + R2.7.1) */}
        <div className="flex-1 flex flex-col min-h-0 px-[16px] pt-[12px] pb-[calc(12px+env(safe-area-inset-bottom,0px))]">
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
            qrContextLabel={`Tìm EPC trong ${activeBatch.documentCode}`}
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
                    body: `Bạn có muốn loại bỏ EPC ${obs.epcCode} khỏi phiên quét QR hiện tại? EPC đã được xác nhận nhận sẽ được hoàn tác về đúng trạng thái trước quét (Đã tạo / Hủy (Lô) / Mất).`,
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
            emptyStateText="Chưa có mã QR EPC nào được quét trong phiên này."
          />
        </div>
      </div>

      {/* Section 05 — Global Floating Action Menu */}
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
            ? `Bạn có chắc muốn loại bỏ ${frozenBulkTargets.length} EPC đã chọn khỏi phiên quét QR hiện tại (gồm ${bulkConfirmedCount} EPC đã xác nhận nhận)?`
            : `Bạn có chắc muốn loại bỏ ${frozenBulkTargets.length} EPC đã chọn khỏi phiên quét QR hiện tại?`
        }
        subNote={
          bulkConfirmedCount > 0
            ? 'Các EPC đã xác nhận nhận sẽ được hoàn tác nguyên tử về đúng trạng thái trước đó (Đã tạo / Hủy (Lô) / Mất) kèm nhật ký hoàn tác.'
            : 'Việc này chỉ loại bỏ kết quả quét khỏi phiên hiện tại, không xóa mã EPC khỏi hệ thống.'
        }
        confirmLabel="Xác nhận xóa"
        onCancel={() => {
          setBulkDeleteConfirmOpen(false);
          setFrozenBulkTargets([]);
        }}
        onConfirm={handleConfirmBulkRemove}
      />

      {/* Shared Recording Confirmation Dialog — Global Raw Scanning Standard (REQ-06) */}
      <EpcBatchRecordDialog
        open={recordDialogOpen}
        totalCount={sessionObservationCount}
        onConfirm={handleConfirmRecord}
        onCancel={() => setRecordDialogOpen(false)}
      />

      <ReturnToListGuardDialog
        mode={returnGuardMode}
        titleOverride="Rời phiên quét QR đối soát?"
        descriptionOverride={
          scannerState.confirmedValidResults.length > 0
            ? `Các EPC hợp lệ đã xác nhận (${scannerState.confirmedValidResults.length} EPC) vẫn được bảo toàn nguyên vẹn. Chỉ các mã QR lỗi chưa ghi nhận (${scannerState.uncommittedInvalidObservations.length}) sẽ bị bỏ qua khi về danh sách lô EPC.`
            : 'Các kết quả quét QR lỗi chưa ghi nhận trong phiên này sẽ không được lưu vào lô EPC. Bạn muốn tiếp tục về danh sách lô EPC?'
        }
        onStay={() => setReturnGuardMode(null)}
        onConfirmReturn={executeCleanReturnToList}
      />
    </MobileAppShell>
  );
};
