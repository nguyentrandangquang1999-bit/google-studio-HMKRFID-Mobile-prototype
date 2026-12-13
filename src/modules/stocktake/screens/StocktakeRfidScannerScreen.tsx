import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Pause,
  Play,
  ScanLine,
  X as CloseIcon,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  EpcCopyButton,
  EpcInlineFeedbackToast,
  EpcListSearchBar,
  EpcSearchEmptyState,
  EpcSequenceBadge,
  useEpcFeedbackToast,
  useEpcSearchState,
} from '../../../components/shared/EpcListStandardControls';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { StocktakeStatus } from '../../../domain/models/stocktake';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import {
  formatEpcSequenceNumber,
  normalizeEpcSearchQuery,
} from '../../../services/utils/epcListUtils';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { ScannerQueueController } from '../../transfer-out/services/scannerQueueController';
import { P5_ROUTE_PATHS } from '../p5Routes';
import {
  buildP5ScanScenarios,
  P5ScanScenarioId,
} from '../services/stocktakeFixtureProvider';
import {
  StocktakeDuplicateConflictItem,
  StocktakeDuplicateResolution,
} from '../services/stocktakeWorkflowService';
import { useStocktake } from '../state/StocktakeContext';

interface RawCapturedStocktakeEpc {
  epcCode: string;
  skuCode: string | null;
  sequenceNumber: number;
}

/**
 * Stocktake Per-Location RFID Scanner Screen (Sections XX–XXIII — Sources 2459:449, 2459:498, 2459:591, 2459:686).
 * - Displays selected stocktake location panel, scan status, unique EPC counter, raw deduplicated EPC list.
 * - Supports all 14 dynamic deterministic P5 demo scenarios + manual EPC injection.
 * - Supports explicit zero-capture confirmation after an intentional start-and-pause scan (Section XXII).
 * - Triggers loading dialog "Đang xử lý... / Đang đối chiếu Snapshot và xử lý (sai vị trí/mất/sai kho)" on Ghi nhận.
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
    return buildP5ScanScenarios(dataset, {
      activeWarehouseId: activeWarehouse.id,
      document: activeDocument,
      locationEntry,
    });
  }, [dataset, activeWarehouse.id, activeDocument, locationEntry]);

  const [selectedScenarioId, setSelectedScenarioId] = useState<P5ScanScenarioId>(
    P5ScanScenarioId.P5_ALL_EXPECTED
  );
  const [scanState, setScanState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [hasCompletedAttempt, setHasCompletedAttempt] = useState(false);
  const [capturedEntries, setCapturedEntries] = useState<
    RawCapturedStocktakeEpc[]
  >([]);
  const [rawCaptureCount, setRawCaptureCount] = useState<number>(0);
  const [analyzingLoading, setAnalyzingLoading] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [zeroConfirmOpen, setZeroConfirmOpen] = useState<boolean>(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState<boolean>(false);
  const [pendingDuplicateConflicts, setPendingDuplicateConflicts] = useState<
    StocktakeDuplicateConflictItem[]
  >([]);
  const [demoPanelOpen, setDemoPanelOpen] = useState<boolean>(false);
  const [manualEpcInput, setManualEpcInput] = useState<string>('');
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
  const queueRef = useRef<ScannerQueueController | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const analyzingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rawCodesRef = useRef<string[]>([]);
  const capturedMapRef = useRef<Map<string, RawCapturedStocktakeEpc>>(
    new Map()
  );
  const seqRef = useRef<number>(0);

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.id === selectedScenarioId) ?? scenarios[0],
    [scenarios, selectedScenarioId]
  );

  // Sync guard ref to active unrecorded captures in non-terminal states
  useEffect(() => {
    const isTerminal =
      scanState === ScanSessionState.STOPPED ||
      scanState === ScanSessionState.CANCELLED;
    setHasPendingScanAttempt(
      !isTerminal && (capturedEntries.length > 0 || scanState === ScanSessionState.SCANNING)
    );
  }, [capturedEntries.length, scanState, setHasPendingScanAttempt]);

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

  const stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const lookupKnownSkuCode = (epcCode: string): string | null => {
    const found = dataset.epcs.find(
      (e) => e.epcCode.trim().toUpperCase() === epcCode.trim().toUpperCase()
    );
    if (!found) return null;
    const sku = dataset.skus.find((s) => s.id === found.skuId);
    return sku?.code ?? null;
  };

  const ingestRawEpcCode = (rawCode: string) => {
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

    rawCodesRef.current.push(trimmed);
    setRawCaptureCount(rawCodesRef.current.length);

    const key = trimmed.toUpperCase();
    if (!capturedMapRef.current.has(key)) {
      seqRef.current += 1;
      const entry: RawCapturedStocktakeEpc = {
        epcCode: trimmed,
        skuCode: lookupKnownSkuCode(trimmed),
        sequenceNumber: seqRef.current,
      };
      capturedMapRef.current.set(key, entry);
      setCapturedEntries((prev) => [entry, ...prev]);
    }
  };

  const drainQueueTick = () => {
    const queue = queueRef.current;
    if (!queue) {
      stopTimer();
      return;
    }
    const nextCode = queue.takeNext();
    if (!nextCode) {
      stopTimer();
      if (sessionIdRef.current) {
        const current = scanSimulationService.getSession(sessionIdRef.current);
        if (current && current.state === ScanSessionState.SCANNING) {
          scanSimulationService.pause(sessionIdRef.current);
          queue.pause();
          setScanState(ScanSessionState.PAUSED);
          setHasCompletedAttempt(true);
        }
      }
      return;
    }
    ingestRawEpcCode(nextCode);
  };

  const handleStartScan = () => {
    if (!activeScenario || !locationEntry || !activeDocument) return;
    stopTimer();
    setAnalysisError(null);

    const session = scanSimulationService.createSession({
      moduleId: 'P5',
      mode: ScannerMode.RFID,
      warehouseId: activeWarehouse.id,
      documentContextId: `${activeDocument.id}:${locationEntry.locationId}`,
    });
    sessionIdRef.current = session.sessionId;
    scanSimulationService.start(session.sessionId);

    const queue = new ScannerQueueController(
      activeScenario.initialBurst,
      activeScenario.resumeBurst
    );
    queue.start();
    queueRef.current = queue;

    setScanState(ScanSessionState.SCANNING);

    if (activeScenario.initialBurst.length > 0) {
      drainQueueTick();
      timerRef.current = setInterval(drainQueueTick, 220);
    } else {
      // Intentional empty-location scan completes cleanly into PAUSED so user can confirm 0 EPC
      timerRef.current = setInterval(() => {
        stopTimer();
        if (sessionIdRef.current) {
          const current = scanSimulationService.getSession(sessionIdRef.current);
          if (current && current.state === ScanSessionState.SCANNING) {
            scanSimulationService.pause(sessionIdRef.current);
            queue.pause();
            setScanState(ScanSessionState.PAUSED);
            setHasCompletedAttempt(true);
          }
        }
      }, 450);
    }
  };

  const handlePauseScan = () => {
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
  };

  const handleResumeScan = () => {
    if (!sessionIdRef.current || !queueRef.current) return;
    const current = scanSimulationService.getSession(sessionIdRef.current);
    if (!current || current.state !== ScanSessionState.PAUSED) return;

    setAnalysisError(null);
    scanSimulationService.resume(sessionIdRef.current);
    queueRef.current.resume();
    setScanState(ScanSessionState.SCANNING);

    if (queueRef.current.getRemainingTotal() > 0) {
      drainQueueTick();
      timerRef.current = setInterval(drainQueueTick, 220);
    }
  };

  const handleManualInject = (e: React.FormEvent) => {
    e.preventDefault();
    const code = manualEpcInput.trim();
    if (!code || !activeDocument || !locationEntry) return;
    setAnalysisError(null);

    if (
      scanState === ScanSessionState.IDLE ||
      scanState === ScanSessionState.STOPPED ||
      scanState === ScanSessionState.CANCELLED
    ) {
      const session = scanSimulationService.createSession({
        moduleId: 'P5',
        mode: ScannerMode.RFID,
        warehouseId: activeWarehouse.id,
        documentContextId: `${activeDocument.id}:${locationEntry.locationId}`,
      });
      sessionIdRef.current = session.sessionId;
      scanSimulationService.start(session.sessionId);
      queueRef.current = new ScannerQueueController([], []);
      queueRef.current.start();
      ingestRawEpcCode(code);
      scanSimulationService.pause(session.sessionId);
      queueRef.current.pause();
      setScanState(ScanSessionState.PAUSED);
      setHasCompletedAttempt(true);
    } else if (scanState === ScanSessionState.SCANNING) {
      ingestRawEpcCode(code);
    } else if (scanState === ScanSessionState.PAUSED && sessionIdRef.current) {
      scanSimulationService.resume(sessionIdRef.current);
      ingestRawEpcCode(code);
      scanSimulationService.pause(sessionIdRef.current);
      setHasCompletedAttempt(true);
    }
    setManualEpcInput('');
  };

  const executeRecordAndAnalyze = (
    isZeroCaptureConfirmed: boolean,
    duplicateResolution?: StocktakeDuplicateResolution
  ) => {
    stopTimer();
    setAnalysisError(null);
    setAnalyzingLoading(true);

    const codesSnapshot = [...rawCodesRef.current];
    const shouldInjectFailure = Boolean(activeScenario?.injectAnalysisFailure);

    analyzingTimerRef.current = setTimeout(() => {
      analyzingTimerRef.current = null;
      const res = analyzeCapturedBatch({
        rawEpcCodes: codesSnapshot,
        isZeroCaptureConfirmed,
        duplicateResolution,
        injectFailure: shouldInjectFailure,
      });
      setAnalyzingLoading(false);

      if (res.requiresDuplicateResolution && res.duplicateConflicts?.length) {
        setPendingDuplicateConflicts(res.duplicateConflicts);
        return;
      }

      if (!res.success) {
        // Preserve captured scanner data & stay on Scanner for retry (Section XXIII)
        setAnalysisError(
          res.errorMessage ?? 'Ghi nhận & Phân tích thất bại. Vui lòng thử lại.'
        );
        if (shouldInjectFailure) {
          // Reset scenario selector off failure mode so immediate retry succeeds cleanly
          setSelectedScenarioId(P5ScanScenarioId.P5_ALL_EXPECTED);
        }
        return;
      }

      setPendingDuplicateConflicts([]);

      // Transition scanner session cleanly to STOPPED and clear guard synchronously before navigating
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
      rawCodesRef.current = [];
      capturedMapRef.current.clear();
      setCapturedEntries([]);
      setHasPendingScanAttempt(false);
      onNavigate(P5_ROUTE_PATHS.RESULTS);
    }, 400);
  };

  const handleRecordClick = () => {
    if (analyzingLoading || scanState === ScanSessionState.SCANNING) return;
    if (capturedEntries.length === 0) {
      if (!hasCompletedAttempt) return;
      setZeroConfirmOpen(true);
      return;
    }
    executeRecordAndAnalyze(false);
  };

  const handleRequestCancel = () => {
    if (scanState === ScanSessionState.SCANNING || analyzingLoading) return;
    if (capturedEntries.length === 0) {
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
    rawCodesRef.current = [];
    capturedMapRef.current.clear();
    setCapturedEntries([]);
    setScanState(ScanSessionState.CANCELLED);
    setHasPendingScanAttempt(false);
    showToast('Đã hủy phiên quét hiện tại.');
    onNavigate(P5_ROUTE_PATHS.DETAIL);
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
  const uniqueCount = capturedEntries.length;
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

  return (
    <MobileAppShell screenId="P5-RFID-SCANNER" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Kiểm kê"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại chi tiết phiếu kiểm"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] pb-[152px] space-y-[14px]">
        {/* Light Blue Selected Stocktake Location Panel */}
        <section className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[12px]">
          <p className="text-[12px] font-medium text-[#1447E6]">
            Vị trí cần kiểm:
          </p>
          <p className="mt-[2px] text-[15px] font-semibold text-[#1C398E] break-words">
            {locationEntry.locationPathSnapshot}
          </p>
        </section>

        {/* Trạng thái quét */}
        <section className="space-y-[8px]">
          <h2 className="text-[14px] font-semibold text-[#101828]">
            Trạng thái quét
          </h2>
          <div className="min-h-[42px] px-[14px] py-[8px] rounded-[8px] border border-[#E5E7EB] bg-white flex items-center gap-[8px]">
            {isScanning ? (
              <>
                <Loader2
                  size={16}
                  className="text-[#155DFC] animate-spin shrink-0"
                  aria-hidden="true"
                />
                <span className="text-[14px] font-medium text-[#155DFC]">
                  Đang quét...
                </span>
              </>
            ) : isPaused ? (
              <>
                <span
                  className="w-[8px] h-[8px] rounded-full bg-[#894B00] shrink-0"
                  aria-hidden="true"
                />
                <span className="text-[14px] font-medium text-[#894B00]">
                  Đã dừng quét
                </span>
              </>
            ) : (
              <>
                <span
                  className="w-[8px] h-[8px] rounded-full bg-[#00A63E] shrink-0"
                  aria-hidden="true"
                />
                <span className="text-[14px] font-medium text-[#00A63E]">
                  Sẵn sàng quét
                </span>
              </>
            )}
          </div>
        </section>

        {/* Counter Card */}
        <section className="rounded-[14px] border border-[#E5E7EB] bg-white p-[16px] flex flex-col items-center text-center">
          <p className="text-[32px] font-bold leading-[38px] tabular-nums text-[#155DFC]">
            {uniqueCount}
          </p>
          <p className="mt-[4px] text-[13px] text-[#6A7282]">EPC đã quét</p>
          {rawCaptureCount > uniqueCount && (
            <p className="mt-[2px] text-[11px] text-[#6A7282] tabular-nums">
              Đã khử trùng {rawCaptureCount - uniqueCount} lượt quét lặp
            </p>
          )}
        </section>

        {/* Analysis Error Banner (Preserves Captured Data for Retry) */}
        {analysisError && (
          <div
            role="alert"
            className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] px-[12px] py-[10px] text-[13px] font-medium text-[#C10007]"
          >
            {analysisError}
          </div>
        )}

        {/* Primary Scan Control Button */}
        <div>
          {(scanState === ScanSessionState.IDLE ||
            scanState === ScanSessionState.STOPPED ||
            scanState === ScanSessionState.CANCELLED) && (
            <button
              type="button"
              onClick={handleStartScan}
              className="w-full min-h-[42px] px-[16px] py-[8px] rounded-[8px] bg-[#00A63E] hover:bg-[#008236] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Play size={16} aria-hidden="true" />
              <span>Bắt đầu Quét</span>
            </button>
          )}

          {isScanning && (
            <button
              type="button"
              onClick={handlePauseScan}
              className="w-full min-h-[42px] px-[16px] py-[8px] rounded-[8px] bg-[#894B00] hover:bg-[#6E3C00] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Pause size={16} aria-hidden="true" />
              <span>Dừng Quét</span>
            </button>
          )}

          {isPaused && (
            <button
              type="button"
              onClick={handleResumeScan}
              className="w-full min-h-[42px] px-[16px] py-[8px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Play size={16} aria-hidden="true" />
              <span>Tiếp tục Quét</span>
            </button>
          )}
        </div>

        {/* Collapsible Prototype Scenario Selector (14 Deterministic Scenarios) */}
        <section className="rounded-[10px] border border-[#E5E7EB] bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setDemoPanelOpen((p) => !p)}
            className="w-full px-[12px] py-[9px] flex items-center justify-between text-left text-[12px] font-semibold text-[#4A5565] hover:bg-[#F9FAFB] cursor-pointer"
          >
            <span className="truncate">
              Kịch bản mô phỏng: {activeScenario?.label ?? 'Mặc định'}
            </span>
            {demoPanelOpen ? (
              <ChevronUp size={15} className="shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown size={15} className="shrink-0" aria-hidden="true" />
            )}
          </button>

          {demoPanelOpen && (
            <div className="px-[12px] pb-[12px] pt-[6px] border-t border-[#F3F4F6] space-y-[8px]">
              <select
                aria-label="Chọn kịch bản quét P5"
                value={selectedScenarioId}
                disabled={isScanning}
                onChange={(e) =>
                  setSelectedScenarioId(e.target.value as P5ScanScenarioId)
                }
                className="w-full h-[36px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[12px] text-[#101828]"
              >
                {scenarios.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.label}
                  </option>
                ))}
              </select>
              {activeScenario && (
                <p className="text-[11px] leading-[16px] text-[#6A7282]">
                  {activeScenario.description}
                </p>
              )}

              <form
                onSubmit={handleManualInject}
                className="flex items-center gap-[6px]"
              >
                <input
                  type="text"
                  value={manualEpcInput}
                  onChange={(e) => setManualEpcInput(e.target.value)}
                  placeholder="Tiêm mã EPC thủ công (vd: EPC-0008)"
                  className="flex-1 min-w-0 h-[34px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[12px] text-[#101828]"
                />
                <button
                  type="submit"
                  className="h-[34px] px-[12px] rounded-[8px] bg-[#101828] text-white text-[12px] font-semibold shrink-0 cursor-pointer"
                >
                  Thêm
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Raw Deduplicated EPC List */}
        <section className="space-y-[10px]">
          <h2 className="text-[14px] font-semibold text-[#101828] tabular-nums">
            Danh sách EPC ({uniqueCount})
          </h2>

          <EpcInlineFeedbackToast feedback={feedback} />

          {uniqueCount === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white px-[16px] py-[32px] flex flex-col items-center text-center">
              <ScanLine
                size={36}
                strokeWidth={1.5}
                className="text-[#99A1AF]"
                aria-hidden="true"
              />
              <p className="mt-[10px] text-[14px] font-semibold text-[#364153]">
                Chưa quét EPC nào
              </p>
              <p className="mt-[4px] text-[12px] text-[#6A7282]">
                Hãy nhấn &ldquo;Bắt đầu quét&rdquo; bạn nha
              </p>
            </div>
          ) : (() => {
            const norm = normalizeEpcSearchQuery(searchQuery);
            const filteredEntries = norm
              ? capturedEntries.filter((entry) => {
                  const code = entry.epcCode.trim().toLowerCase();
                  return searchMode === 'EXACT'
                    ? code === norm
                    : code.includes(norm);
                })
              : capturedEntries;
            const qrCandidates = capturedEntries.slice(0, 6).map((e) => ({
              epcCode: e.epcCode,
              tabLabel: 'Đã quét',
            }));
            return (
              <>
                <EpcListSearchBar
                  value={searchQuery}
                  onChange={setManualSearchQuery}
                  searchMode={searchMode}
                  onQrScanResult={applyQrSearchResult}
                  qrCandidates={qrCandidates}
                  qrContextLabel="Danh sách EPC đang quét kiểm kê"
                  onQrScannerOpenChange={setQrModalOpen}
                  openQrTrigger={qrOpenToken}
                  totalCount={uniqueCount}
                  filteredCount={filteredEntries.length}
                />

                {filteredEntries.length === 0 && norm ? (
                  <EpcSearchEmptyState
                    onClearSearch={clearSearch}
                    onRescanQr={requestOpenQrScanner}
                  />
                ) : (
                  <div className="space-y-[8px]">
                    {filteredEntries.map((entry) => (
                      <div
                        key={entry.epcCode}
                        className="rounded-[10px] border border-[#E5E7EB] bg-white px-[12px] py-[10px] flex items-center gap-[8px]"
                      >
                        <EpcSequenceBadge
                          label={formatEpcSequenceNumber(entry.sequenceNumber)}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-[#101828] font-mono break-all">
                            {entry.epcCode}
                          </p>
                          {entry.skuCode && (
                            <p className="mt-[2px] text-[12px] text-[#6A7282] truncate">
                              {entry.skuCode}
                            </p>
                          )}
                        </div>
                        <EpcCopyButton
                          epcCode={entry.epcCode}
                          onCopyFeedback={showFeedback}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </>
            );
          })()}
        </section>
        <div className="h-[72px]" aria-hidden="true" />
      </main>

      {/* R2.4 Global Floating Action Menu (replaces stacked bottom footer; live scan controls remain direct) */}
      <GlobalFloatingActionMenu
        actions={[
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
        ]}
        hidden={
          analyzingLoading ||
          zeroConfirmOpen ||
          cancelConfirmOpen ||
          pendingDuplicateConflicts.length > 0 ||
          qrModalOpen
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

      {/* Zero-Capture Explicit Confirmation Modal (Section XXII) */}
      <TransferConfirmationDialog
        open={zeroConfirmOpen}
        title="Xác nhận không có EPC"
        description="Không quét được EPC nào. Bạn có chắc muốn ghi nhận kết quả kiểm kê vị trí này?"
        confirmLabel="Ghi nhận 0 EPC"
        cancelLabel="Quay lại"
        confirmTone="dark"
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
    </MobileAppShell>
  );
};
