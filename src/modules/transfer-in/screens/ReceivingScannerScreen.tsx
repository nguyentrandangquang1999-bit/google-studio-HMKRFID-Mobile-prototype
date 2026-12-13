import { CheckCircle2, Loader2, Play, RotateCcw, Scan, Square, X as CloseIcon } from 'lucide-react';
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
import { TransferStatus } from '../../../domain/models/transfer';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { ScanSimulationService } from '../../../services/scanner/scanSimulationService';
import {
  formatEpcSequenceNumber,
  normalizeEpcSearchQuery,
} from '../../../services/utils/epcListUtils';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { ScannerQueueController } from '../../transfer-out/services/scannerQueueController';
import { ReceivingLoadingDialog } from '../components/ReceivingDialogs';
import { P2_ROUTE_PATHS } from '../p2Routes';
import {
  buildP2ScanScenariosForTransfer,
  P2ScanScenarioId,
} from '../services/receivingFixtureProvider';
import { useReceivingWorkflow } from '../state/ReceivingWorkflowContext';

interface RawCapturedEpcEntry {
  epcCode: string;
  skuCode: string | null;
  sequenceNumber: number;
}

/**
 * P2 Raw RFID Scanner Screen (Sections XX–XXIII — Nodes 2458:1322, 2458:1366, 2458:1497).
 * - Collects raw unique EPCs FIRST with NO P1 classification tabs or Auto-fix/Lost badges.
 * - Reuses shared ScanSimulationService + ScannerQueueController pause/resume queue preservation.
 * - Pressing "Ghi nhận ({n} EPC)" opens validation loading dialog (2458:1497), runs P2 validation,
 *   merges into working receipt, and returns to Receiving Editor.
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
    showToast,
  } = useReceivingWorkflow();

  const [selectedScenario, setSelectedScenario] = useState<P2ScanScenarioId>(
    P2ScanScenarioId.P2_ALL_EXPECTED
  );
  const [scanState, setScanState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [capturedEntries, setCapturedEntries] = useState<RawCapturedEpcEntry[]>(
    []
  );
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
  const [validatingLoading, setValidatingLoading] = useState(false);
  const { feedback, showFeedback } = useEpcFeedbackToast();

  const scannerRef = useRef<ScanSimulationService>(new ScanSimulationService());
  const sessionIdRef = useRef<string | null>(null);
  const queueControllerRef = useRef<ScannerQueueController>(
    new ScannerQueueController([], [])
  );
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const validatingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const capturedSetRef = useRef<Set<string>>(new Set());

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

  const skuCodeLookup = useMemo(() => {
    const skuById = new Map(dataset.skus.map((s) => [s.id, s.code]));
    const epcToSkuCode = new Map<string, string>();
    for (const epc of dataset.epcs) {
      const code = skuById.get(epc.skuId);
      if (code) {
        epcToSkuCode.set(epc.epcCode.trim().toUpperCase(), code);
      }
    }
    for (const item of selectedTransfer?.handoff?.dispatchedEpcs ?? []) {
      epcToSkuCode.set(item.epcCode.trim().toUpperCase(), item.skuCode);
    }
    return epcToSkuCode;
  }, [dataset.skus, dataset.epcs, selectedTransfer?.handoff?.dispatchedEpcs]);

  const clearScanTimer = () => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  };

  useEffect(() => {
    // Only guard when genuinely unrecorded scan captures exist in an active/paused session (P2-F03)
    const isTerminal =
      scanState === ScanSessionState.STOPPED ||
      scanState === ScanSessionState.CANCELLED;
    const hasUnrecorded = !isTerminal && capturedEntries.length > 0;
    setHasPendingScanAttempt(hasUnrecorded);
  }, [capturedEntries.length, scanState, setHasPendingScanAttempt]);

  useEffect(() => {
    return () => {
      clearScanTimer();
      if (validatingTimerRef.current) {
        clearTimeout(validatingTimerRef.current);
      }
      setHasPendingScanAttempt(false);
    };
  }, [setHasPendingScanAttempt]);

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
      const nextCode = queueControllerRef.current.takeNext();
      if (!nextCode) {
        clearScanTimer();
        queueControllerRef.current.pause();
        try {
          scannerRef.current.pause(sessionId);
        } catch {
          // Ignore if already paused/stopped
        }
        setScanState(ScanSessionState.PAUSED);
        return;
      }

      try {
        const evt = scannerRef.current.injectScanEvent({
          sessionId,
          rawValue: nextCode,
          signalStrength: -46,
        });
        const normalized = evt.rawValue.trim().toUpperCase();
        if (!capturedSetRef.current.has(normalized)) {
          capturedSetRef.current.add(normalized);
          setCapturedEntries((prev) => [
            {
              epcCode: normalized,
              skuCode: skuCodeLookup.get(normalized) ?? null,
              sequenceNumber: prev.length + 1,
            },
            ...prev,
          ]);
        }
      } catch {
        clearScanTimer();
        queueControllerRef.current.pause();
        setScanState(ScanSessionState.PAUSED);
      }
    }, 240);
  };

  const handleStartOrResume = () => {
    const scenario = scenarios[selectedScenario];
    const sessionId = ensureSession();

    if (scanState === ScanSessionState.IDLE) {
      queueControllerRef.current.reset(
        scenario.initialBurst,
        scenario.resumeBurst
      );
      queueControllerRef.current.start();
      scannerRef.current.start(sessionId);
      setScanState(ScanSessionState.SCANNING);
      pumpQueue(sessionId);
      return;
    }

    if (scanState === ScanSessionState.PAUSED) {
      if (queueControllerRef.current.getRemainingTotal() === 0) {
        const fallbackBurst =
          scenario.resumeBurst.length > 0
            ? scenario.resumeBurst
            : scenario.initialBurst;
        queueControllerRef.current.reset(fallbackBurst, []);
        queueControllerRef.current.start();
      } else {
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

  const handleRecordAndValidate = () => {
    if (
      validatingLoading ||
      scanState !== ScanSessionState.PAUSED ||
      capturedEntries.length === 0
    ) {
      return;
    }

    clearScanTimer();
    setValidatingLoading(true);
    const rawCodes = capturedEntries.map((e) => e.epcCode);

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
      capturedSetRef.current.clear();
      setCapturedEntries([]);
      setScanState(ScanSessionState.STOPPED);
      // Synchronously clears live guard ref BEFORE same-tick navigation back to Editor (P2-F03)
      setHasPendingScanAttempt(false);
      onNavigate(P2_ROUTE_PATHS.DETAIL);
    }, 420);
  };

  const handleRequestCancel = () => {
    if (scanState === ScanSessionState.SCANNING) {
      handlePause();
    }
    if (capturedEntries.length === 0) {
      if (sessionIdRef.current) {
        try {
          scannerRef.current.cancel(sessionIdRef.current);
        } catch {
          // Ignore
        }
      }
      queueControllerRef.current.cancel();
      setScanState(ScanSessionState.CANCELLED);
      // No unrecorded captures exist: clear guard synchronously and return directly without popup (P2-F03)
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
    capturedSetRef.current.clear();
    setCapturedEntries([]);
    setScanState(ScanSessionState.CANCELLED);
    setCancelConfirmOpen(false);
    // Synchronously clears live guard ref so confirmed cancel never triggers a duplicate dialog (P2-F03)
    setHasPendingScanAttempt(false);
    onNavigate(P2_ROUTE_PATHS.DETAIL);
  };

  const isScanning = scanState === ScanSessionState.SCANNING;
  const isPaused = scanState === ScanSessionState.PAUSED;
  const canRecord = isPaused && capturedEntries.length > 0 && !validatingLoading;
  const canCancel = !isScanning && !validatingLoading;

  const sourceNodeId =
    capturedEntries.length > 0 ? '2458:1366' : '2458:1322';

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

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[14px]">
        {/* Trạng thái quét */}
        <section>
          <p className="text-[13px] font-semibold text-[#364153] mb-[8px]">
            Trạng thái quét
          </p>
          <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-[14px] py-[12px] flex items-center gap-[10px]">
            {isScanning ? (
              <>
                <Loader2 size={18} className="text-[#155DFC] animate-spin" />
                <span className="text-[14px] font-medium text-[#155DFC]">
                  Đang quét...
                </span>
              </>
            ) : (
              <>
                <span
                  className="w-[10px] h-[10px] rounded-full bg-[#00A63E] shrink-0"
                  aria-hidden="true"
                />
                <span className="text-[14px] font-medium text-[#101828]">
                  Sẵn sàng quét
                </span>
              </>
            )}
          </div>
        </section>

        {/* Counter Card */}
        <section className="bg-white border border-[#E5E7EB] rounded-[14px] py-[20px] px-[16px] text-center">
          <p
            data-scanner-unique-count={capturedEntries.length}
            className="text-[40px] font-bold leading-[44px] text-[#155DFC] tabular-nums"
          >
            {capturedEntries.length}
          </p>
          <p className="mt-[6px] text-[14px] font-medium text-[#6A7282]">
            EPC đã quét
          </p>
        </section>

        {/* Primary Scan Action Button */}
        <div>
          {scanState === ScanSessionState.IDLE && (
            <button
              type="button"
              onClick={handleStartOrResume}
              className="w-full h-[48px] rounded-[12px] bg-[#00A63E] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] hover:bg-[#008236] cursor-pointer"
            >
              <Play size={18} />
              <span>Bắt đầu Quét</span>
            </button>
          )}

          {isScanning && (
            <button
              type="button"
              onClick={handlePause}
              className="w-full h-[48px] rounded-[12px] bg-[#92400E] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] hover:bg-[#78350F] cursor-pointer"
            >
              <Square size={16} />
              <span>Dừng Quét</span>
            </button>
          )}

          {isPaused && (
            <button
              type="button"
              onClick={handleStartOrResume}
              className="w-full h-[48px] rounded-[12px] bg-[#155DFC] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] hover:bg-[#1447E6] cursor-pointer"
            >
              <RotateCcw size={18} />
              <span>Tiếp tục Quét</span>
            </button>
          )}
        </div>

        {/* Deterministic Receiving Simulation Scenario Selector */}
        <section className="bg-white border border-[#E5E7EB] rounded-[12px] p-[12px]">
          <label
            htmlFor="p2-scan-scenario-select"
            className="block text-[12px] font-semibold text-[#4A5565] mb-[6px]"
          >
            Kịch bản mô phỏng quét nhận hàng
          </label>
          <select
            id="p2-scan-scenario-select"
            value={selectedScenario}
            disabled={isScanning}
            onChange={(e) => {
              const nextId = e.target.value as P2ScanScenarioId;
              setSelectedScenario(nextId);
              if (scanState === ScanSessionState.PAUSED) {
                // Allow switching scenario cleanly between pauses
                queueControllerRef.current.reset(
                  scenarios[nextId].initialBurst,
                  scenarios[nextId].resumeBurst
                );
              }
            }}
            className="w-full h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828] disabled:bg-[#F3F4F6]"
          >
            {Object.values(scenarios).map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.label}
              </option>
            ))}
          </select>
          <p className="mt-[6px] text-[12px] text-[#6A7282]">
            {scenarios[selectedScenario].description}
          </p>
        </section>

        {/* Raw EPC List (NO P1 classification tabs/badges) */}
        <section className="space-y-[10px]">
          <h2 className="text-[14px] font-semibold text-[#101828]">
            Danh sách EPC ({capturedEntries.length})
          </h2>

          <EpcInlineFeedbackToast feedback={feedback} />

          {capturedEntries.length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-[14px] py-[36px] px-[20px] flex flex-col items-center text-center">
              <Scan size={36} className="text-[#99A1AF]" strokeWidth={1.6} />
              <p className="mt-[12px] text-[15px] font-semibold text-[#101828]">
                Chưa quét EPC nào
              </p>
              <p className="mt-[4px] text-[13px] text-[#6A7282]">
                Hãy nhấn &ldquo;Bắt đầu quét&rdquo; bạn nha
              </p>
            </div>
          ) : (() => {
            const normalizedSearch = normalizeEpcSearchQuery(searchQuery);
            const filteredEntries = normalizedSearch
              ? capturedEntries.filter((entry) => {
                  const code = entry.epcCode.trim().toLowerCase();
                  return searchMode === 'EXACT'
                    ? code === normalizedSearch
                    : code.includes(normalizedSearch);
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
                  totalCount={capturedEntries.length}
                  filteredCount={filteredEntries.length}
                />

                {filteredEntries.length === 0 && normalizedSearch ? (
                  <EpcSearchEmptyState
                    onClearSearch={clearSearch}
                    onRescanQr={requestOpenQrScanner}
                  />
                ) : (
                  <div className="space-y-[8px]">
                    {filteredEntries.map((entry) => (
                      <div
                        key={entry.epcCode}
                        data-raw-epc-row={entry.epcCode}
                        className="bg-white border border-[#E5E7EB] rounded-[12px] px-[12px] py-[10px] flex items-center gap-[8px]"
                      >
                        <EpcSequenceBadge
                          label={formatEpcSequenceNumber(entry.sequenceNumber)}
                        />
                        <div className="flex-1 min-w-0">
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
            id: 'p2-scan-record',
            label: `Ghi nhận (${capturedEntries.length} EPC)`,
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
        ]}
        hidden={cancelConfirmOpen || validatingLoading || qrModalOpen}
      />

      {/* Validation Loading Dialog (Node 2458:1497) */}
      <ReceivingLoadingDialog
        open={validatingLoading}
        title="Đang kiểm tra EPC"
        description="Đang xác thực và tự động xử lý EPC"
        sourceNodeId="2458:1497"
      />

      {/* Cancel Scan Confirmation Dialog (P2 Consistency Extension — Section XXIII) */}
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
