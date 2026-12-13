import {
  CheckCircle2,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Trash2,
  X as CloseIcon,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  EpcBulkDeleteConfirmationDialog,
  EpcBulkSelectionBar,
  EpcCopyButton,
  EpcInlineFeedbackToast,
  EpcListSearchBar,
  EpcSearchEmptyState,
  EpcSelectionCheckbox,
  EpcSequenceBadge,
  EpcValidBulkRemoveConfirmationDialog,
  useEpcFeedbackToast,
  useEpcSearchState,
} from '../../../components/shared/EpcListStandardControls';
import {
  FloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  computeSelectAllState,
  countSelectedVisibleIds,
  filterEpcRowsWithSequence,
  findSiblingTabEpcMatch,
  toggleSelectAllVisibleIds,
  toggleSingleEpcSelection,
} from '../../../services/utils/epcListUtils';
import {
  P1EpcValidationOutcome,
  RecordedEpc,
} from '../../../domain/models/transfer';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import { TransferConfirmationDialog } from '../components/TransferConfirmationDialog';
import {
  EpcResultTabKey,
  TransferEpcResultTabs,
} from '../components/TransferEpcResultTabs';
import { P1_ROUTE_PATHS } from '../p1Routes';
import { ScannerQueueController } from '../services/scannerQueueController';
import {
  P1_SCAN_SCENARIOS,
  P1ScanScenarioId,
} from '../services/transferFixtureProvider';
import {
  classifyEpcForP1,
  isValidP1Outcome,
} from '../services/transferScanValidator';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Raw RFID Scanner Screen (371:4, 371:58, 371:150, 371:216, 192:93, 192:115) — P1-F08.
 * Explicitly UNAFFECTED by Source Authority Override V1.1: preserves raw EPC item cards.
 * Uses Foundation ScanSimulationService (PAUSED <-> SCANNING for Dừng Quét / Tiếp tục Quét;
 * terminal STOPPED / CANCELLED only on confirmed Ghi nhận / Hủy) paired with deterministic
 * ScannerQueueController so pause/resume never drops or duplicates queued events.
 */
export const TransferScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    workingDraft,
    mergeRecordedEpcs,
    setHasPendingScanAttempt,
  } = useTransferWorkflow();

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [scenarioId, setScenarioId] = useState<P1ScanScenarioId>(
    P1ScanScenarioId.P1_MIXED_SCAN_DEMO
  );
  const [capturedEpcs, setCapturedEpcs] = useState<RecordedEpc[]>([]);
  const [activeTab, setActiveTab] = useState<EpcResultTabKey>('VALID');
  const [lastFeedback, setLastFeedback] = useState<{
    text: string;
    tone: 'valid' | 'warning' | 'error';
  } | null>(null);
  const [manualEpcInput, setManualEpcInput] = useState('');
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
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
  const [selectedInvalidCodes, setSelectedInvalidCodes] = useState<Set<string>>(
    () => new Set()
  );
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const { feedback: uxFeedback, showFeedback } = useEpcFeedbackToast();

  useEffect(() => {
    setSelectedInvalidCodes(new Set());
  }, [searchQuery, activeTab]);

  const nextTickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const queueRef = useRef<ScannerQueueController>(
    new ScannerQueueController(
      P1_SCAN_SCENARIOS[P1ScanScenarioId.P1_MIXED_SCAN_DEMO].initialBurst,
      P1_SCAN_SCENARIOS[P1ScanScenarioId.P1_MIXED_SCAN_DEMO].resumeBurst
    )
  );

  const clearScheduledTick = () => {
    if (nextTickTimerRef.current !== null) {
      clearTimeout(nextTickTimerRef.current);
      nextTickTimerRef.current = null;
    }
  };

  // Sync pending unrecorded scan state with TransferWorkflowContext for P1-F09 navigation guards
  useEffect(() => {
    setHasPendingScanAttempt(capturedEpcs.length > 0);
  }, [capturedEpcs.length, setHasPendingScanAttempt]);

  // Initialize Foundation ScanSimulationService session on mount and clean up safely on unmount
  useEffect(() => {
    if (!workingDraft) return;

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
    setHasPendingScanAttempt,
  ]);

  const validEpcs = useMemo(
    () => capturedEpcs.filter((e) => isValidP1Outcome(e.validationOutcome)),
    [capturedEpcs]
  );
  const invalidEpcs = useMemo(
    () => capturedEpcs.filter((e) => !isValidP1Outcome(e.validationOutcome)),
    [capturedEpcs]
  );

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

  const processInjectedEpc = (rawCode: string, activeSessionId: string) => {
    const currentSession = scanSimulationService.getSession(activeSessionId);
    if (!currentSession || currentSession.state !== ScanSessionState.SCANNING) {
      return;
    }

    const event = scanSimulationService.injectScanEvent({
      sessionId: activeSessionId,
      rawValue: rawCode,
    });

    const classified = classifyEpcForP1(
      dataset,
      event.rawValue,
      workingDraft.sourceWarehouseId,
      event.capturedAt,
      workingDraft.documentId
    );

    const normalized = classified.epcCode.toUpperCase();
    setCapturedEpcs((prev) => {
      if (prev.some((item) => item.epcCode.toUpperCase() === normalized)) {
        return prev;
      }
      return [...prev, classified];
    });

    if (classified.validationOutcome === P1EpcValidationOutcome.VALID_STANDARD) {
      setLastFeedback({
        text: `✓ EPC hợp lệ: ${classified.epcCode}`,
        tone: 'valid',
      });
    } else if (isValidP1Outcome(classified.validationOutcome)) {
      setLastFeedback({
        text: `✓ ${classified.displayBadge}: ${classified.epcCode}`,
        tone: 'warning',
      });
    } else {
      setLastFeedback({
        text: `✕ EPC lỗi (${classified.validationReason}): ${classified.epcCode}`,
        tone: 'error',
      });
    }
  };

  const scheduleNextQueuedEmission = (activeSessionId: string) => {
    clearScheduledTick();
    if (!queueRef.current.hasNextInActiveWave()) {
      return;
    }

    nextTickTimerRef.current = setTimeout(() => {
      nextTickTimerRef.current = null;
      const latest = scanSimulationService.getSession(activeSessionId);
      if (!latest || latest.state !== ScanSessionState.SCANNING) {
        return;
      }

      const nextCode = queueRef.current.takeNext();
      if (nextCode !== null) {
        processInjectedEpc(nextCode, activeSessionId);
      }

      if (queueRef.current.hasNextInActiveWave()) {
        scheduleNextQueuedEmission(activeSessionId);
      }
    }, 180);
  };

  const handleStartScan = () => {
    if (!sessionId) return;
    const updated = scanSimulationService.start(sessionId);
    setSessionState(updated.state);
    queueRef.current.start();
    scheduleNextQueuedEmission(sessionId);
  };

  const handlePauseScan = () => {
    if (!sessionId) return;
    clearScheduledTick();
    queueRef.current.pause();
    // P1-DECISION-007: Dừng Quét maps to PAUSED so Tiếp tục Quét resumes cleanly without losing queue
    const updated = scanSimulationService.pause(sessionId);
    setSessionState(updated.state);
  };

  const handleResumeScan = () => {
    if (!sessionId) return;
    const updated = scanSimulationService.resume(sessionId);
    setSessionState(updated.state);
    queueRef.current.resume();
    scheduleNextQueuedEmission(sessionId);
  };

  const handleManualInject = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualEpcInput.trim();
    if (!trimmed || !sessionId) return;

    let activeState = sessionState;
    if (activeState === ScanSessionState.IDLE) {
      activeState = scanSimulationService.start(sessionId).state;
      setSessionState(activeState);
    } else if (activeState === ScanSessionState.PAUSED) {
      activeState = scanSimulationService.resume(sessionId).state;
      setSessionState(activeState);
    }

    if (activeState === ScanSessionState.SCANNING) {
      processInjectedEpc(trimmed, sessionId);
      setManualEpcInput('');
    }
  };

  const handleRequestRecord = () => {
    if (sessionState !== ScanSessionState.PAUSED || capturedEpcs.length === 0) {
      return;
    }
    clearScheduledTick();
    setRecordDialogOpen(true);
  };

  const handleConfirmRecord = () => {
    clearScheduledTick();
    setRecordDialogOpen(false);
    const recordRes = mergeRecordedEpcs(capturedEpcs);
    if (!recordRes.success) {
      return;
    }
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
  };

  const handleRequestCancel = () => {
    if (sessionState === ScanSessionState.SCANNING) {
      return;
    }
    if (capturedEpcs.length === 0) {
      handleConfirmCancel();
      return;
    }
    clearScheduledTick();
    setCancelDialogOpen(true);
  };

  const handleHeaderBack = () => {
    clearScheduledTick();
    if (sessionId && sessionState === ScanSessionState.SCANNING) {
      queueRef.current.pause();
      const paused = scanSimulationService.pause(sessionId);
      setSessionState(paused.state);
    }
    if (capturedEpcs.length === 0) {
      handleConfirmCancel();
      return;
    }
    setCancelDialogOpen(true);
  };

  const handleConfirmCancel = () => {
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

  const renderBadge = (epc: RecordedEpc) => {
    switch (epc.validationOutcome) {
      case P1EpcValidationOutcome.VALID_STANDARD:
        return (
          <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#DCFCE7] text-[#008236] text-[11px] font-semibold shrink-0">
            Hợp lệ
          </span>
        );
      case P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION:
        return (
          <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#FFEDD4] text-[#9F2D00] text-[11px] font-semibold shrink-0">
            Auto-fix sai kho
          </span>
        );
      case P1EpcValidationOutcome.VALID_WITH_LOST_RECOVERY:
        return (
          <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#DBEAFE] text-[#193CB8] text-[11px] font-semibold shrink-0">
            Đã tìm thấy
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-[8px] py-[2px] rounded-full bg-[#FEE2E2] text-[#C10007] text-[11px] font-semibold shrink-0">
            Lỗi
          </span>
        );
    }
  };

  const displayedList = activeTab === 'VALID' ? validEpcs : invalidEpcs;
  const indexedRows = useMemo(
    () =>
      filterEpcRowsWithSequence(
        displayedList,
        (e) => e.epcCode,
        searchQuery,
        searchMode
      ),
    [displayedList, searchQuery, searchMode]
  );
  const qrCandidates = useMemo(
    () => [
      ...displayedList.slice(0, 4).map((e) => ({
        epcCode: e.epcCode,
        tabLabel: activeTab === 'VALID' ? 'Hợp lệ' : 'Không hợp lệ',
      })),
      ...(activeTab === 'VALID' ? invalidEpcs : validEpcs)
        .slice(0, 2)
        .map((e) => ({
          epcCode: e.epcCode,
          tabLabel: activeTab === 'VALID' ? 'Không hợp lệ' : 'Hợp lệ',
        })),
    ],
    [displayedList, validEpcs, invalidEpcs, activeTab]
  );
  const siblingTabMatch = useMemo(() => {
    if (!searchQuery.trim() || indexedRows.length > 0) return null;
    return findSiblingTabEpcMatch(
      searchQuery,
      activeTab,
      [
        { key: 'VALID', label: 'Hợp lệ', epcCodes: validEpcs.map((e) => e.epcCode) },
        { key: 'INVALID', label: 'Không hợp lệ', epcCodes: invalidEpcs.map((e) => e.epcCode) },
      ],
      searchMode
    );
  }, [searchQuery, indexedRows.length, activeTab, validEpcs, invalidEpcs, searchMode]);
  const visibleIds = useMemo(
    () => indexedRows.map((row) => row.item.epcCode),
    [indexedRows]
  );
  const selectAllState = computeSelectAllState(
    visibleIds,
    selectedInvalidCodes
  );
  const selectedVisibleCount = countSelectedVisibleIds(
    visibleIds,
    selectedInvalidCodes
  );

  const handleRemoveSingleInvalid = (epcCode: string) => {
    const upper = epcCode.toUpperCase();
    setCapturedEpcs((prev) =>
      prev.filter(
        (e) =>
          isValidP1Outcome(e.validationOutcome) ||
          e.epcCode.toUpperCase() !== upper
      )
    );
    setSelectedInvalidCodes((prev) => {
      const next = new Set(prev);
      next.delete(epcCode);
      return next;
    });
    showFeedback('success', 'Đã xóa 1 EPC lỗi.');
  };

  const handleConfirmBulkDelete = () => {
    const toRemove = new Set(
      visibleIds
        .filter((id) => selectedInvalidCodes.has(id))
        .map((id) => id.toUpperCase())
    );
    if (toRemove.size === 0) {
      setBulkConfirmOpen(false);
      return;
    }
    if (activeTab === 'VALID') {
      setCapturedEpcs((prev) =>
        prev.filter(
          (e) =>
            !isValidP1Outcome(e.validationOutcome) ||
            !toRemove.has(e.epcCode.toUpperCase())
        )
      );
      setSelectedInvalidCodes(new Set());
      setBulkConfirmOpen(false);
      showFeedback('success', `Đã xóa ${toRemove.size} EPC hợp lệ khỏi phiên quét.`);
      return;
    }
    setCapturedEpcs((prev) =>
      prev.filter(
        (e) =>
          isValidP1Outcome(e.validationOutcome) ||
          !toRemove.has(e.epcCode.toUpperCase())
      )
    );
    setSelectedInvalidCodes(new Set());
    setBulkConfirmOpen(false);
    showFeedback('success', `Đã xóa ${toRemove.size} EPC lỗi.`);
  };
  const sourceNodeId =
    sessionState === ScanSessionState.IDLE
      ? '371:4'
      : sessionState === ScanSessionState.PAUSED
        ? '371:216'
        : activeTab === 'INVALID'
          ? '371:150'
          : '371:58';

  // P1-F08 A & B state matrix:
  // - IDLE: Ghi nhận disabled, Hủy enabled
  // - SCANNING: Ghi nhận disabled, Hủy disabled
  // - PAUSED: Ghi nhận enabled iff capturedEpcs.length > 0, Hủy enabled
  const canRecord =
    sessionState === ScanSessionState.PAUSED && capturedEpcs.length > 0;
  const canCancel = sessionState !== ScanSessionState.SCANNING;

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

      <main className="flex-1 px-[16px] py-[14px] space-y-[14px]">
        {/* Scanner Status & Live Counter Card */}
        <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[16px] text-center space-y-[10px]">
          <div className="flex items-center justify-center">
            {sessionState === ScanSessionState.SCANNING ? (
              <span className="inline-flex items-center gap-[6px] px-[12px] py-[4px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold">
                <span className="w-[8px] h-[8px] rounded-full bg-[#00A63E] animate-pulse" />
                Đang quét...
              </span>
            ) : sessionState === ScanSessionState.PAUSED ? (
              <span className="inline-flex items-center gap-[6px] px-[12px] py-[4px] rounded-full bg-[#FEF9C2] text-[#894B00] text-[12px] font-semibold">
                Đã dừng quét
              </span>
            ) : (
              <span className="inline-flex items-center gap-[6px] px-[12px] py-[4px] rounded-full bg-[#F3F4F6] text-[#4A5565] text-[12px] font-semibold">
                <Radio size={14} />
                Sẵn sàng quét
              </span>
            )}
          </div>

          <div>
            <p className="text-[40px] font-bold leading-[44px] tracking-[-1px] text-[#155DFC] tabular-nums">
              {capturedEpcs.length}
            </p>
            <p className="mt-[2px] text-[13px] text-[#6A7282]">
              EPC duy nhất đã quét trong phiên này
            </p>
          </div>

          {/* Primary Scanner Lifecycle CTA */}
          {sessionState === ScanSessionState.IDLE && (
            <button
              type="button"
              onClick={handleStartScan}
              className="w-full h-[46px] rounded-[12px] bg-[#00A63E] hover:bg-[#008236] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Play size={18} />
              <span>Bắt đầu Quét</span>
            </button>
          )}

          {sessionState === ScanSessionState.SCANNING && (
            <button
              type="button"
              onClick={handlePauseScan}
              className="w-full h-[46px] rounded-[12px] bg-[#894B00] hover:bg-[#713D00] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Pause size={18} />
              <span>Dừng Quét</span>
            </button>
          )}

          {sessionState === ScanSessionState.PAUSED && (
            <button
              type="button"
              onClick={handleResumeScan}
              className="w-full h-[46px] rounded-[12px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <RotateCcw size={18} />
              <span>Tiếp tục Quét</span>
            </button>
          )}
        </div>

        {/* Transient Scan Feedback */}
        {lastFeedback && (
          <div
            className={`rounded-[10px] px-[12px] py-[8px] text-[13px] font-medium flex items-center gap-[8px] ${
              lastFeedback.tone === 'valid'
                ? 'bg-[#DCFCE7] text-[#008236] border border-[#B9F8CF]'
                : lastFeedback.tone === 'warning'
                  ? 'bg-[#FFEDD4] text-[#9F2D00] border border-[#FED7AA]'
                  : 'bg-[#FEF2F2] text-[#C10007] border border-[#FFC9C9]'
            }`}
          >
            <CheckCircle2 size={16} className="shrink-0" />
            <span className="truncate">{lastFeedback.text}</span>
          </div>
        )}

        {/* Deterministic Scenario Selector + Manual EPC Injection for BA/QA Demo */}
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-[12px] space-y-[10px]">
          <div>
            <label
              htmlFor="p1-scan-scenario"
              className="block text-[12px] font-semibold text-[#4A5565] mb-[4px]"
            >
              Kịch bản mô phỏng RFID
            </label>
            <select
              id="p1-scan-scenario"
              value={scenarioId}
              disabled={sessionState === ScanSessionState.SCANNING}
              onChange={(e) => {
                const nextId = e.target.value as P1ScanScenarioId;
                setScenarioId(nextId);
                const nextSc = P1_SCAN_SCENARIOS[nextId];
                queueRef.current.reset(nextSc.initialBurst, nextSc.resumeBurst);
              }}
              className="w-full h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] disabled:bg-[#F3F4F6] focus:outline-none focus:border-[#155DFC]"
            >
              {Object.values(P1_SCAN_SCENARIOS).map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.label}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleManualInject} className="flex gap-[8px]">
            <input
              type="text"
              value={manualEpcInput}
              onChange={(e) => setManualEpcInput(e.target.value)}
              placeholder="Nhập mã EPC thủ công (VD: EPC-005)"
              aria-label="Nhập mã EPC thủ công"
              className="flex-1 h-[36px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[13px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:border-[#155DFC]"
            />
            <button
              type="submit"
              disabled={!manualEpcInput.trim()}
              className="h-[36px] px-[12px] rounded-[8px] bg-[#101828] text-white text-[12px] font-semibold flex items-center gap-[4px] disabled:bg-[#D1D5DC] disabled:text-[#6A7282] cursor-pointer shrink-0"
            >
              <Plus size={14} />
              <span>Quét</span>
            </button>
          </form>
        </div>

        {/* Raw EPC Result Tabs & Individual Raw EPC Cards (Unaffected by Override V1.1) */}
        <section className="bg-white border border-[#E5E7EB] rounded-[14px] overflow-hidden">
          <TransferEpcResultTabs
            activeTab={activeTab}
            onTabChange={setActiveTab}
            validCount={validEpcs.length}
            invalidCount={invalidEpcs.length}
            validLabel="Hợp lệ"
            invalidLabel="Không hợp lệ"
          />

          <div className="p-[12px] space-y-[8px] bg-[#F9FAFB]/60 min-h-[140px]">
            <EpcInlineFeedbackToast feedback={uxFeedback} />

            {displayedList.length > 0 && (
              <EpcListSearchBar
                value={searchQuery}
                onChange={setManualSearchQuery}
                searchMode={searchMode}
                onQrScanResult={applyQrSearchResult}
                qrCandidates={qrCandidates}
                qrContextLabel={activeTab === 'VALID' ? 'Hợp lệ' : 'Không hợp lệ'}
                onQrScannerOpenChange={setQrModalOpen}
                openQrTrigger={qrOpenToken}
                totalCount={displayedList.length}
                filteredCount={indexedRows.length}
              />
            )}

            {indexedRows.length > 0 && (
              <EpcBulkSelectionBar
                visibleCount={indexedRows.length}
                selectedCount={selectedVisibleCount}
                selectAllState={selectAllState}
                onToggleSelectAll={() =>
                  setSelectedInvalidCodes((prev) =>
                    toggleSelectAllVisibleIds(visibleIds, prev)
                  )
                }
                onRequestBulkDelete={() => setBulkConfirmOpen(true)}
                variant={activeTab === 'VALID' ? 'valid' : 'invalid'}
                hideInlineDeleteButton
              />
            )}

            {displayedList.length === 0 ? (
              <div className="py-[28px] text-center text-[13px] text-[#6A7282]">
                {activeTab === 'VALID'
                  ? 'Chưa có EPC hợp lệ nào được quét.'
                  : 'Chưa có EPC lỗi nào được quét.'}
              </div>
            ) : indexedRows.length === 0 ? (
              <EpcSearchEmptyState
                onClearSearch={clearSearch}
                onRescanQr={requestOpenQrScanner}
                activeTabLabel={activeTab === 'VALID' ? 'Hợp lệ' : 'Không hợp lệ'}
                siblingTabHint={
                  siblingTabMatch
                    ? {
                        tabLabel: siblingTabMatch.tabLabel,
                        onSwitchTab: () => setActiveTab(siblingTabMatch.tabKey),
                      }
                    : null
                }
              />
            ) : (
              indexedRows.map(({ item: epc, sequenceLabel }) => {
                const isValid = isValidP1Outcome(epc.validationOutcome);
                return (
                  <div
                    key={epc.epcCode}
                    className={`rounded-[12px] border p-[12px] flex items-start gap-[8px] ${
                      isValid
                        ? 'bg-white border-[#E5E7EB]'
                        : 'bg-[#FEF2F2] border-[#FFC9C9]'
                    }`}
                  >
                    <EpcSelectionCheckbox
                      checked={selectedInvalidCodes.has(epc.epcCode)}
                      onChange={() =>
                        setSelectedInvalidCodes((prev) =>
                          toggleSingleEpcSelection(epc.epcCode, prev)
                        )
                      }
                      ariaLabel={`Chọn ${epc.epcCode}`}
                    />
                    <div className="min-w-0 flex-1 space-y-[4px]">
                      <div className="flex items-start justify-between gap-[6px]">
                        <div className="flex items-center gap-[6px] flex-wrap min-w-0">
                          <EpcSequenceBadge label={sequenceLabel} />
                          <span className="text-[14px] font-semibold text-[#101828] font-mono break-all">
                            {epc.epcCode}
                          </span>
                        </div>
                        <div className="flex items-center gap-[6px] shrink-0">
                          <EpcCopyButton
                            epcCode={epc.epcCode}
                            onCopyFeedback={showFeedback}
                          />
                          {!isValid && (
                            <button
                              type="button"
                              onClick={() => handleRemoveSingleInvalid(epc.epcCode)}
                              aria-label={`Xóa EPC ${epc.epcCode}`}
                              className="w-[36px] h-[36px] rounded-[8px] border border-[#FECACA] bg-white flex items-center justify-center text-[#E7000B] active:bg-[#FEE2E2] cursor-pointer shrink-0"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-[8px] flex-wrap">
                        <p className="text-[12px] font-medium text-[#364153] break-words">
                          {epc.skuCode} · {epc.skuName}
                        </p>
                        {renderBadge(epc)}
                      </div>
                      {epc.validationReason && (
                        <p
                          className={`text-[12px] break-words ${
                            isValid ? 'text-[#9F2D00]' : 'text-[#C10007]'
                          }`}
                        >
                          {epc.validationReason}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
        <div className="h-[72px]" aria-hidden="true" />
      </main>

      {activeTab === 'VALID' ? (
        <EpcValidBulkRemoveConfirmationDialog
          open={bulkConfirmOpen}
          selectedCount={selectedVisibleCount}
          subNote="Các EPC hợp lệ đã chọn sẽ bị loại khỏi phiên quét hiện tại. Dữ liệu EPC gốc trong hệ thống không bị xóa."
          onCancel={() => setBulkConfirmOpen(false)}
          onConfirm={handleConfirmBulkDelete}
        />
      ) : (
        <EpcBulkDeleteConfirmationDialog
          open={bulkConfirmOpen}
          selectedCount={selectedVisibleCount}
          onCancel={() => setBulkConfirmOpen(false)}
          onConfirm={handleConfirmBulkDelete}
        />
      )}

      {/* R2.4 & R2.5 Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={
          [
            {
              id: 'p1-scan-record',
              label: `Ghi nhận (${capturedEpcs.length} EPC)`,
              icon: <CheckCircle2 className="w-[17px] h-[17px]" />,
              onClick: handleRequestRecord,
              variant: 'primary' as const,
              disabled: !canRecord,
              disabledReason: !canRecord
                ? sessionState === ScanSessionState.SCANNING
                  ? 'Vui lòng dừng quét trước khi ghi nhận'
                  : 'Chưa có EPC nào để ghi nhận'
                : undefined,
            },
            ...(displayedList.length > 0
              ? [
                  {
                    id:
                      activeTab === 'VALID'
                        ? 'p1-scan-bulk-remove-valid'
                        : 'p1-scan-bulk-delete',
                    label: `Xóa đã chọn (${selectedVisibleCount})`,
                    icon: <Trash2 className="w-[17px] h-[17px]" />,
                    onClick: () => setBulkConfirmOpen(true),
                    variant: 'destructive' as const,
                    disabled: selectedVisibleCount === 0,
                    disabledReason:
                      selectedVisibleCount === 0
                        ? activeTab === 'VALID'
                          ? 'Chọn ít nhất 1 EPC hợp lệ để xóa'
                          : 'Chọn ít nhất 1 EPC không hợp lệ để xóa'
                        : undefined,
                  },
                ]
              : []),
            {
              id: 'p1-scan-cancel',
              label: 'Hủy',
              icon: <CloseIcon className="w-[17px] h-[17px]" />,
              onClick: handleRequestCancel,
              variant: 'secondary' as const,
              disabled: !canCancel,
            },
          ] as FloatingActionItem[]
        }
        selectionBadgeCount={selectedVisibleCount}
        hidden={bulkConfirmOpen || recordDialogOpen || cancelDialogOpen || qrModalOpen}
      />

      {/* Record Confirmation Dialog (P1-F08 D: 192:93) */}
      <TransferConfirmationDialog
        open={recordDialogOpen}
        title="Ghi nhận EPC đã quét?"
        sourceNodeId="192:93"
        description={
          <div className="space-y-[6px] text-[14px] leading-[21px] text-[#4A5565]">
            <p>
              Bạn đã quét{' '}
              <strong className="text-[#101828] tabular-nums">
                {capturedEpcs.length} EPC
              </strong>
            </p>
            <ul className="space-y-[2px] pl-[4px]">
              <li>
                • Hợp lệ:{' '}
                <strong className="text-[#008236] tabular-nums">
                  {validEpcs.length}
                </strong>
              </li>
              <li>
                • Lỗi:{' '}
                <strong className="text-[#C10007] tabular-nums">
                  {invalidEpcs.length}
                </strong>
              </li>
            </ul>
          </div>
        }
        confirmLabel="Ghi nhận"
        cancelLabel="Hủy"
        confirmTone="dark"
        buttonLayout="stacked"
        onCancel={() => setRecordDialogOpen(false)}
        onConfirm={handleConfirmRecord}
      />

      {/* Cancel Scan Confirmation Dialog (P1-F08 E: 192:115) */}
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
    </MobileAppShell>
  );
};
