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
import { LocationScanMode } from '../../../domain/models/locationTransfer';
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
import { LocationDestinationPanel } from '../components/LocationDestinationPanel';
import { EpcValidationLoadingDialog } from '../components/LocationDialogs';
import { P3_ROUTE_PATHS } from '../p3Routes';
import {
  buildP3ScanScenarios,
  P3ScanScenarioId,
} from '../services/locationFixtureProvider';
import { useLocationTransfer } from '../state/LocationTransferContext';

interface RawCapturedEpcEntry {
  epcCode: string;
  skuCode: string | null;
  sequenceNumber: number;
}

/**
 * P3 RFID Scanner Screen — Global & Local Scan variants (Sections XVIII–XXI).
 * Sources: 2458:3462, 2458:3656, 2458:3713, 2458:3797, 2458:3882, 2458:3975.
 * - Raw EPC list only (no grouped SKU cards, no Valid/Invalid tabs).
 * - Post-recording validation happens ONLY when user taps "Ghi nhận".
 * - Reuses shared ScanSimulationService + deterministic ScannerQueueController.
 */
export const LocationRfidScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    destinationLocationId,
    destinationLocationPath,
    activeScanMode,
    activeLocalSkuId,
    activeLocalSkuCode,
    recordScannedBatch,
    setHasPendingScanAttempt,
    showToast,
  } = useLocationTransfer();

  const scenarios = useMemo(
    () =>
      destinationLocationId
        ? buildP3ScanScenarios(dataset, {
            activeWarehouseId: activeWarehouse.id,
            destinationLocationId,
            scanMode: activeScanMode,
            selectedSkuId: activeLocalSkuId,
          })
        : [],
    [
      dataset,
      activeWarehouse.id,
      destinationLocationId,
      activeScanMode,
      activeLocalSkuId,
    ]
  );

  const defaultScenarioId =
    activeScanMode === LocationScanMode.LOCAL
      ? P3ScanScenarioId.P3_LOCAL_SKU_MISMATCH
      : P3ScanScenarioId.P3_DEFAULT_MIXED;

  const [selectedScenarioId, setSelectedScenarioId] =
    useState<P3ScanScenarioId>(defaultScenarioId);
  const [scanState, setScanState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [capturedEntries, setCapturedEntries] = useState<RawCapturedEpcEntry[]>(
    []
  );
  const [rawCaptureCount, setRawCaptureCount] = useState<number>(0);
  const [validatingLoading, setValidatingLoading] = useState<boolean>(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState<boolean>(false);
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
  const validatingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rawCodesRef = useRef<string[]>([]);
  const capturedMapRef = useRef<Map<string, RawCapturedEpcEntry>>(new Map());
  const seqRef = useRef<number>(0);

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.id === selectedScenarioId) ?? scenarios[0],
    [scenarios, selectedScenarioId]
  );

  // Sync guard ref strictly to active unrecorded captures in non-terminal scanner states
  useEffect(() => {
    const isTerminal =
      scanState === ScanSessionState.STOPPED ||
      scanState === ScanSessionState.CANCELLED;
    setHasPendingScanAttempt(!isTerminal && capturedEntries.length > 0);
  }, [capturedEntries.length, scanState, setHasPendingScanAttempt]);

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
      const entry: RawCapturedEpcEntry = {
        epcCode: trimmed,
        skuCode: lookupKnownSkuCode(trimmed),
        sequenceNumber: seqRef.current,
      };
      capturedMapRef.current.set(key, entry);
      // Display newest captured entries at top while preserving canonical sequence numbers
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
        }
      }
      return;
    }
    ingestRawEpcCode(nextCode);
  };

  const handleStartScan = () => {
    if (!activeScenario || !destinationLocationId) return;
    stopTimer();

    const session = scanSimulationService.createSession({
      moduleId: 'P3',
      mode: ScannerMode.RFID,
      warehouseId: activeWarehouse.id,
      documentContextId: destinationLocationId,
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

    // Emit first tick promptly, then steady interval
    if (activeScenario.initialBurst.length > 0) {
      drainQueueTick();
      timerRef.current = setInterval(drainQueueTick, 240);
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
  };

  const handleResumeScan = () => {
    if (!sessionIdRef.current || !queueRef.current) return;
    const current = scanSimulationService.getSession(sessionIdRef.current);
    if (!current || current.state !== ScanSessionState.PAUSED) return;

    scanSimulationService.resume(sessionIdRef.current);
    queueRef.current.resume();
    setScanState(ScanSessionState.SCANNING);

    if (queueRef.current.getRemainingTotal() > 0) {
      drainQueueTick();
      timerRef.current = setInterval(drainQueueTick, 240);
    }
  };

  const handleManualInject = (e: React.FormEvent) => {
    e.preventDefault();
    const code = manualEpcInput.trim();
    if (!code) return;
    if (scanState === ScanSessionState.IDLE) {
      const session = scanSimulationService.createSession({
        moduleId: 'P3',
        mode: ScannerMode.RFID,
        warehouseId: activeWarehouse.id,
        documentContextId: destinationLocationId ?? undefined,
      });
      sessionIdRef.current = session.sessionId;
      scanSimulationService.start(session.sessionId);
      queueRef.current = new ScannerQueueController([], []);
      queueRef.current.start();
      ingestRawEpcCode(code);
      scanSimulationService.pause(session.sessionId);
      queueRef.current.pause();
      setScanState(ScanSessionState.PAUSED);
    } else if (scanState === ScanSessionState.SCANNING) {
      ingestRawEpcCode(code);
    } else if (scanState === ScanSessionState.PAUSED) {
      if (sessionIdRef.current) {
        scanSimulationService.resume(sessionIdRef.current);
        ingestRawEpcCode(code);
        scanSimulationService.pause(sessionIdRef.current);
      }
    }
    setManualEpcInput('');
  };

  const handleRecordAndValidate = () => {
    if (
      validatingLoading ||
      scanState === ScanSessionState.SCANNING ||
      capturedEntries.length === 0
    ) {
      return;
    }

    stopTimer();
    const codesSnapshot = [...rawCodesRef.current];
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

      // Clear local capture refs & guard synchronously BEFORE navigating to Results (zero false Hủy quét popup)
      rawCodesRef.current = [];
      capturedMapRef.current.clear();
      setCapturedEntries([]);
      setHasPendingScanAttempt(false);
      onNavigate(P3_ROUTE_PATHS.RESULTS);
    }, 350);
  };

  const handleRequestCancel = () => {
    if (scanState === ScanSessionState.SCANNING || validatingLoading) return;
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
      onNavigate(P3_ROUTE_PATHS.SETUP);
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
    onNavigate(P3_ROUTE_PATHS.SETUP);
  };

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
  const uniqueCount = capturedEntries.length;
  const canRecord = !isScanning && !validatingLoading && uniqueCount > 0;
  const canCancel = !isScanning && !validatingLoading;

  const sourceNodeId = isScanning
    ? '2458:3713'
    : isPaused
      ? isLocal
        ? '2458:3882'
        : '2458:3797'
      : isLocal
        ? '2458:3656'
        : '2458:3462';

  return (
    <MobileAppShell screenId="P3-RFID-SCANNER" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Chuyển Vị Trí"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại thiết lập chuyển vị trí"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[14px] pb-[148px]">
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
          <p className="text-[30px] font-bold leading-[36px] tabular-nums text-[#155DFC]">
            {uniqueCount}
          </p>
          <p className="mt-[4px] text-[13px] text-[#6A7282]">EPC đã quét</p>
          {rawCaptureCount > uniqueCount && (
            <p className="mt-[2px] text-[11px] text-[#6A7282] tabular-nums">
              Đã khử trùng {rawCaptureCount - uniqueCount} lượt quét lặp
            </p>
          )}
        </section>

        {/* Primary Scan Control Button */}
        <div>
          {scanState === ScanSessionState.IDLE && (
            <button
              type="button"
              onClick={handleStartScan}
              className="w-full min-h-[40px] px-[16px] py-[8px] rounded-[8px] bg-[#00A63E] hover:bg-[#008236] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Play size={16} aria-hidden="true" />
              <span>Bắt đầu Quét</span>
            </button>
          )}

          {isScanning && (
            <button
              type="button"
              onClick={handlePauseScan}
              className="w-full min-h-[40px] px-[16px] py-[8px] rounded-[8px] bg-[#894B00] hover:bg-[#6E3C00] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Pause size={16} aria-hidden="true" />
              <span>Dừng Quét</span>
            </button>
          )}

          {isPaused && (
            <button
              type="button"
              onClick={handleResumeScan}
              className="w-full min-h-[40px] px-[16px] py-[8px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
            >
              <Play size={16} aria-hidden="true" />
              <span>Tiếp tục Quét</span>
            </button>
          )}
        </div>

        {/* Compact Secondary Prototype Scenario Selector (Section XXI) */}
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
                aria-label="Chọn kịch bản quét P3"
                value={selectedScenarioId}
                disabled={isScanning}
                onChange={(e) =>
                  setSelectedScenarioId(e.target.value as P3ScanScenarioId)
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

        {/* Raw EPC List Section (No tabs, no SKU grouping) */}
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
                  qrContextLabel="Danh sách EPC đang quét"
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
        ]}
        hidden={validatingLoading || cancelConfirmOpen || qrModalOpen}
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
    </MobileAppShell>
  );
};
