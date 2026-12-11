import {
  CheckCircle2,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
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
            {displayedList.length === 0 ? (
              <div className="py-[28px] text-center text-[13px] text-[#6A7282]">
                {activeTab === 'VALID'
                  ? 'Chưa có EPC hợp lệ nào được quét.'
                  : 'Chưa có EPC lỗi nào được quét.'}
              </div>
            ) : (
              displayedList.map((epc) => {
                const isValid = isValidP1Outcome(epc.validationOutcome);
                return (
                  <div
                    key={epc.epcCode}
                    className={`rounded-[12px] border p-[12px] ${
                      isValid
                        ? 'bg-white border-[#E5E7EB]'
                        : 'bg-[#FEF2F2] border-[#FFC9C9]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-[8px]">
                      <span className="text-[14px] font-semibold text-[#101828] font-mono break-all">
                        {epc.epcCode}
                      </span>
                      {renderBadge(epc)}
                    </div>
                    <p className="mt-[4px] text-[13px] font-medium text-[#364153]">
                      {epc.skuCode} · {epc.skuName}
                    </p>
                    {epc.validationReason && (
                      <p
                        className={`mt-[4px] text-[12px] ${
                          isValid ? 'text-[#9F2D00]' : 'text-[#C10007]'
                        }`}
                      >
                        {epc.validationReason}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </main>

      {/* P1-F08 A: Vertically Stacked Full-Width Scanner Footer (371:4 / 371:58 / 371:150 / 371:216) */}
      <div className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] py-[12px] flex flex-col gap-[8px]">
        <button
          type="button"
          disabled={!canRecord}
          onClick={handleRequestRecord}
          className="w-full h-[46px] rounded-[12px] bg-[#030213] text-white text-[14px] font-semibold hover:bg-[#1E2939] disabled:bg-[#D1D5DC] disabled:text-[#6A7282] disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          Ghi nhận ({capturedEpcs.length} EPC)
        </button>
        <button
          type="button"
          disabled={!canCancel}
          onClick={handleRequestCancel}
          className="w-full h-[44px] rounded-[12px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold hover:bg-[#F9FAFB] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          Hủy
        </button>
      </div>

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
