import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Play,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  EpcBulkDeleteConfirmationDialog,
  EpcBulkSelectionBar,
  EpcInlineFeedbackToast,
  EpcListSearchBar,
  EpcSearchEmptyState,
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
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import {
  computeSelectAllState,
  countSelectedVisibleIds,
  filterEpcRowsWithSequence,
  toggleSelectAllVisibleIds,
  toggleSingleEpcSelection,
} from '../../../services/utils/epcListUtils';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { DisposalScanEpcCard } from '../components/DisposalScanEpcCard';
import { ValidOnlyRecordingDialog } from '../components/ValidOnlyRecordingDialog';
import { P7_ROUTE_PATHS } from '../p7Routes';
import { validateDisposalScanBatch } from '../services/disposalEpcValidator';
import {
  buildP7ScanScenarios,
  P7ScanScenarioId,
} from '../services/disposalFixtureProvider';
import { useEpcDisposal } from '../state/EpcDisposalContext';

/**
 * P7 RFID EPC Disposal Scanner Screen — Sources 2885:124, 2885:169, 2885:271, 2885:376 (02/06 REMASTERED).
 * Enhanced with HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 controls (HUMAN_BA_UX_OVERRIDE):
 * - Unified EPC Search Bar, #01 sequence numbers preserved during search, Copy EPC on every row.
 * - 3-state Checkbox / Select All & Bulk Delete Confirmation for invalid scanned EPCs (strictly scoped to current search).
 * - Preserves Ghi nhận ({validCount} EPC) Cases A/B/C and ValidOnlyRecordingDialog (2885:376).
 */
export const DisposalScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    recordScanIntoNewDraft,
    setHasPendingScanAttempt,
  } = useEpcDisposal();

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [capturedRawCodes, setCapturedRawCodes] = useState<string[]>([]);
  const [dismissedInvalidCodes, setDismissedInvalidCodes] = useState<Set<string>>(
    () => new Set()
  );
  const [clearedInvalidBanner, setClearedInvalidBanner] = useState(false);

  const [selectedScenarioId, setSelectedScenarioId] =
    useState<P7ScanScenarioId>(P7ScanScenarioId.P7_DEFAULT_MIXED);
  const [simToolsExpanded, setSimToolsExpanded] = useState(false);
  const [manualEpcInput, setManualEpcInput] = useState('');
  const [validOnlyDialogOpen, setValidOnlyDialogOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  // Global EPC List UX states (HUMAN_BA_UX_OVERRIDE)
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
  const [selectedInvalidCodes, setSelectedInvalidCodes] = useState<Set<string>>(
    () => new Set()
  );
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const { toast, showFeedback } = useEpcFeedbackToast();

  const timersRef = useRef<number[]>([]);
  const recordingRequestIdRef = useRef<string | null>(null);

  const scenarios = useMemo(
    () => buildP7ScanScenarios(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  const selectedScenario = useMemo(
    () =>
      scenarios.find((s) => s.id === selectedScenarioId) ?? scenarios[0],
    [scenarios, selectedScenarioId]
  );

  // Create shared scanner session on mount; clean up timers & session on unmount
  useEffect(() => {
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
      setCapturedRawCodes(events.map((e) => e.rawValue));
    });

    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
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
  }, [activeWarehouse.id, setHasPendingScanAttempt]);

  const effectiveRawCodes = useMemo(
    () =>
      capturedRawCodes.filter(
        (code) => !dismissedInvalidCodes.has(code.trim().toUpperCase())
      ),
    [capturedRawCodes, dismissedInvalidCodes]
  );

  // Keep global navigation guard synchronized with live scan capture state
  useEffect(() => {
    const hasPending =
      sessionState === ScanSessionState.SCANNING ||
      effectiveRawCodes.length > 0;
    setHasPendingScanAttempt(hasPending);
  }, [sessionState, effectiveRawCodes.length, setHasPendingScanAttempt]);

  // Live classification & deduplication against current SharedDomainDataset
  const batchValidation = useMemo(
    () =>
      validateDisposalScanBatch(
        dataset,
        effectiveRawCodes,
        activeWarehouse.id
      ),
    [dataset, effectiveRawCodes, activeWarehouse.id]
  );

  // Filter EPC list while preserving original sequence numbers (#01, #02, ...)
  const filteredRows = useMemo(
    () =>
      filterEpcRowsWithSequence(
        batchValidation.items,
        (item) => item.epcCode,
        searchQuery,
        searchMode
      ),
    [batchValidation.items, searchQuery, searchMode]
  );

  const qrCandidates = useMemo(
    () => batchValidation.items.map((item) => item.epcCode),
    [batchValidation.items]
  );

  // R2.5: When paused/stopped, ALL visible scanned EPCs (both valid and invalid) are selectable for bulk removal
  const visibleSelectableCodes = useMemo(
    () => filteredRows.map((row) => row.item.epcCode),
    [filteredRows]
  );

  const selectAllState = useMemo(
    () => computeSelectAllState(visibleSelectableCodes, selectedInvalidCodes),
    [visibleSelectableCodes, selectedInvalidCodes]
  );

  const selectedVisibleCount = useMemo(
    () => countSelectedVisibleIds(visibleSelectableCodes, selectedInvalidCodes),
    [visibleSelectableCodes, selectedInvalidCodes]
  );

  const selectedIncludesValid = useMemo(() => {
    const validSet = new Set(
      batchValidation.validItems.map((i) => i.epcCode)
    );
    return visibleSelectableCodes.some(
      (code) => selectedInvalidCodes.has(code) && validSet.has(code)
    );
  }, [batchValidation.validItems, visibleSelectableCodes, selectedInvalidCodes]);

  // Clear selection whenever search query changes (Rule IV.1.5)
  const handleSearchChange = (nextQuery: string) => {
    setManualSearchQuery(nextQuery);
    setSelectedInvalidCodes(new Set());
  };

  const handleQrSearchResult = (epcCode: string) => {
    applyQrSearchResult(epcCode);
    setSelectedInvalidCodes(new Set());
  };

  const handleClearSearch = () => {
    clearSearch();
    setSelectedInvalidCodes(new Set());
  };

  // Clear banner if new invalid EPCs arrive
  useEffect(() => {
    if (batchValidation.invalidCount > 0 && clearedInvalidBanner) {
      setClearedInvalidBanner(false);
    }
  }, [batchValidation.invalidCount, clearedInvalidBanner]);

  const removeScannedCodes = (codesToRemove: string[]) => {
    if (codesToRemove.length === 0) return;
    const normalizedTargets = new Set(
      codesToRemove.map((c) => c.trim().toUpperCase())
    );
    const removedInvalidCount = batchValidation.invalidItems.filter((item) =>
      normalizedTargets.has(item.epcCode.trim().toUpperCase())
    ).length;
    const remainingInvalidAfter = batchValidation.invalidItems.filter(
      (item) => !normalizedTargets.has(item.epcCode.trim().toUpperCase())
    ).length;

    setDismissedInvalidCodes((prev) => {
      const next = new Set(prev);
      normalizedTargets.forEach((code) => next.add(code));
      return next;
    });
    setSelectedInvalidCodes((prev) => {
      const next = new Set(prev);
      codesToRemove.forEach((c) => next.delete(c));
      return next;
    });
    if (removedInvalidCount > 0 && remainingInvalidAfter === 0) {
      setClearedInvalidBanner(true);
    }
    showFeedback(
      removedInvalidCount === codesToRemove.length
        ? `Đã xóa ${codesToRemove.length} EPC lỗi.`
        : `Đã xóa ${codesToRemove.length} EPC khỏi danh sách quét.`,
      true
    );
  };

  const handleConfirmBulkDelete = () => {
    const targets = visibleSelectableCodes.filter((code) =>
      selectedInvalidCodes.has(code)
    );
    setBulkDeleteConfirmOpen(false);
    removeScannedCodes(targets);
  };

  const clearScheduledInjections = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  const scheduleScenarioStream = (activeSessionId: string, codes: string[]) => {
    clearScheduledInjections();
    if (codes.length === 0) return;

    codes.forEach((code, idx) => {
      const timerId = window.setTimeout(() => {
        const current = scanSimulationService.getSession(activeSessionId);
        if (!current || current.state !== ScanSessionState.SCANNING) return;
        try {
          scanSimulationService.injectScanEvent({
            sessionId: activeSessionId,
            rawValue: code,
            signalStrength: -48 - (idx % 5) * 3,
          });
        } catch {
          // Ignore if session transitioned concurrently
        }
      }, 180 + idx * 210);
      timersRef.current.push(timerId);
    });
  };

  const handleToggleScan = () => {
    if (!sessionId) return;
    setErrorBanner(null);

    if (sessionState === ScanSessionState.IDLE) {
      scanSimulationService.start(sessionId);
      if (selectedScenario?.available && selectedScenario.epcCodes.length > 0) {
        scheduleScenarioStream(sessionId, selectedScenario.epcCodes);
      }
      return;
    }

    if (sessionState === ScanSessionState.SCANNING) {
      clearScheduledInjections();
      scanSimulationService.pause(sessionId);
      return;
    }

    if (sessionState === ScanSessionState.PAUSED) {
      scanSimulationService.resume(sessionId);
      // Inject remaining scenario codes not yet emitted if user resumes
      if (selectedScenario?.available && selectedScenario.epcCodes.length > 0) {
        const existingNormalized = new Set(
          capturedRawCodes.map((c) => c.trim().toUpperCase())
        );
        const remaining = selectedScenario.epcCodes.filter(
          (code) => !existingNormalized.has(code.trim().toUpperCase())
        );
        if (remaining.length > 0) {
          scheduleScenarioStream(sessionId, remaining);
        }
      }
    }
  };

  const handleManualInject = () => {
    const trimmed = manualEpcInput.trim();
    if (!trimmed || !sessionId) return;
    setErrorBanner(null);

    // Allow manual re-injection of a previously dismissed invalid EPC
    const upper = trimmed.toUpperCase();
    if (dismissedInvalidCodes.has(upper)) {
      setDismissedInvalidCodes((prev) => {
        const next = new Set(prev);
        next.delete(upper);
        return next;
      });
    }

    const current = scanSimulationService.getSession(sessionId);
    if (!current) return;

    if (current.state === ScanSessionState.IDLE) {
      scanSimulationService.start(sessionId);
    } else if (current.state === ScanSessionState.PAUSED) {
      scanSimulationService.resume(sessionId);
    }

    const latest = scanSimulationService.getSession(sessionId);
    if (latest?.state === ScanSessionState.SCANNING) {
      scanSimulationService.injectScanEvent({
        sessionId,
        rawValue: trimmed,
        signalStrength: -45,
      });
      scanSimulationService.pause(sessionId);
      setManualEpcInput('');
    }
  };

  const executeRecordDraft = () => {
    if (isRecording) return;
    setErrorBanner(null);
    setValidOnlyDialogOpen(false);
    setIsRecording(true);

    try {
      const expectedValidEpcIds = batchValidation.validItems
        .map((item) => item.epcId)
        .filter((id): id is string => Boolean(id));

      if (!recordingRequestIdRef.current) {
        recordingRequestIdRef.current = `P7-REC-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)}`;
      }

      const result = recordScanIntoNewDraft({
        rawScannedCodes: effectiveRawCodes,
        expectedValidEpcIds,
        recordingRequestId: recordingRequestIdRef.current,
      });

      if (!result.success || !result.document) {
        recordingRequestIdRef.current = null;
        setErrorBanner(
          result.errorMessage ??
            'Không thể ghi nhận phiếu tạm xuất hủy. Vui lòng kiểm tra lại.'
        );
        setIsRecording(false);
        return;
      }

      // Stop scanner session cleanly and clear pending guard synchronously before navigating
      clearScheduledInjections();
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

  const handleRecordClick = () => {
    if (
      sessionState === ScanSessionState.SCANNING ||
      batchValidation.validCount === 0 ||
      isRecording
    ) {
      return;
    }
    // Case B: Mixed valid + invalid -> show Source 2885:376 Valid-Only Recording Warning Dialog
    if (batchValidation.invalidCount > 0) {
      setValidOnlyDialogOpen(true);
      return;
    }
    // Case A: All valid -> create draft directly
    executeRecordDraft();
  };

  const handleCancelClick = () => {
    if (
      effectiveRawCodes.length > 0 ||
      sessionState === ScanSessionState.SCANNING
    ) {
      setCancelDialogOpen(true);
      return;
    }
    confirmDiscardScan();
  };

  const confirmDiscardScan = () => {
    setCancelDialogOpen(false);
    clearScheduledInjections();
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
    onNavigate(P7_ROUTE_PATHS.CREATE);
  };

  const isScanning = sessionState === ScanSessionState.SCANNING;
  const isPaused = sessionState === ScanSessionState.PAUSED;
  const canRecord =
    !isScanning && batchValidation.validCount > 0 && !isRecording;
  const isSearchActive = searchQuery.trim().length > 0;

  const sourceNodeId = isScanning
    ? '2885:169'
    : effectiveRawCodes.length > 0
      ? '2885:271'
      : '2885:124';

  return (
    <MobileAppShell screenId="P7-DISPOSAL-SCANNER" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Quét EPC (Xuất hủy)"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại tạo phiếu xuất hủy"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[14px] pb-[144px] space-y-[14px]">
        {/* Inline copy / bulk-delete feedback toast */}
        <EpcInlineFeedbackToast toast={toast} />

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

        {/* Trạng thái quét container (Sources 2885:124, 2885:169, 2885:271) */}
        <section className="bg-white border border-[#E5E7EB] rounded-[12px] px-[16px] py-[12px] flex items-center justify-between gap-[10px]">
          <span className="text-[13px] font-medium text-[#6A7282]">
            Trạng thái quét
          </span>
          <div className="flex items-center gap-[8px]">
            {isScanning ? (
              <>
                <Loader2
                  size={16}
                  className="text-[#155DFC] animate-spin"
                  aria-hidden="true"
                />
                <span className="text-[13px] font-semibold text-[#155DFC]">
                  Đang quét EPC...
                </span>
              </>
            ) : (
              <>
                <span className="w-[8px] h-[8px] rounded-full bg-[#00A63E]" />
                <span className="text-[13px] font-semibold text-[#008236]">
                  {isPaused ? 'Tạm dừng quét' : 'Sẵn sàng quét'}
                </span>
              </>
            )}
          </div>
        </section>

        {/* White Counter Card with Light-Blue Border & Embedded Scan Toggle */}
        <section className="bg-white border border-[#BEDBFF] rounded-[14px] px-[18px] py-[20px] text-center">
          <p className="text-[40px] font-bold leading-[46px] text-[#101828] tabular-nums">
            {batchValidation.totalCapturedCount}
          </p>
          <p className="mt-[4px] text-[14px] font-medium text-[#4A5565]">
            EPC đã quét
          </p>

          {batchValidation.totalCapturedCount > 0 && (
            <p className="mt-[6px] text-[12px] text-[#6A7282] tabular-nums">
              <span className="font-semibold text-[#008236]">
                {batchValidation.validCount} hợp lệ
              </span>
              {' • '}
              <span
                className={
                  batchValidation.invalidCount > 0
                    ? 'font-semibold text-[#D4183D]'
                    : 'text-[#6A7282]'
                }
              >
                {batchValidation.invalidCount} lỗi
              </span>
            </p>
          )}

          <button
            type="button"
            onClick={handleToggleScan}
            className={`mt-[18px] w-full h-[46px] rounded-[10px] text-[15px] font-semibold text-white flex items-center justify-center gap-[8px] transition-colors cursor-pointer ${
              isScanning
                ? 'bg-[#8B4513] hover:bg-[#73380F]'
                : isPaused
                  ? 'bg-[#155DFC] hover:bg-[#1447E6]'
                  : 'bg-[#00A63E] hover:bg-[#008236]'
            }`}
          >
            {isScanning ? (
              <>
                <Square size={16} fill="currentColor" aria-hidden="true" />
                <span>Dừng Quét</span>
              </>
            ) : isPaused ? (
              <>
                <Play size={16} fill="currentColor" aria-hidden="true" />
                <span>Tiếp tục Quét</span>
              </>
            ) : (
              <>
                <Play size={16} fill="currentColor" aria-hidden="true" />
                <span>Bắt đầu Quét</span>
              </>
            )}
          </button>
        </section>

        {/* Collapsible Prototype Scenario & Manual EPC Input */}
        <section className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden">
          <button
            type="button"
            onClick={() => setSimToolsExpanded((prev) => !prev)}
            className="w-full px-[14px] py-[11px] flex items-center justify-between gap-[8px] text-left hover:bg-[#F9FAFB] cursor-pointer"
          >
            <div className="min-w-0">
              <p className="text-[12px] font-semibold text-[#364153]">
                Kịch bản mô phỏng RFID
              </p>
              <p className="text-[12px] text-[#6A7282] truncate">
                {selectedScenario?.label ?? 'Chọn kịch bản'}
              </p>
            </div>
            {simToolsExpanded ? (
              <ChevronUp size={16} className="text-[#6A7282] shrink-0" />
            ) : (
              <ChevronDown size={16} className="text-[#6A7282] shrink-0" />
            )}
          </button>

          {simToolsExpanded && (
            <div className="px-[14px] pb-[14px] pt-[8px] border-t border-[#F3F4F6] space-y-[12px]">
              <div>
                <label
                  htmlFor="p7-scenario-select"
                  className="block text-[12px] font-medium text-[#364153] mb-[4px]"
                >
                  Chọn kịch bản dữ liệu thực
                </label>
                <select
                  id="p7-scenario-select"
                  value={selectedScenarioId}
                  onChange={(e) =>
                    setSelectedScenarioId(e.target.value as P7ScanScenarioId)
                  }
                  disabled={isScanning}
                  className="w-full h-[40px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828]"
                >
                  {scenarios.map((sc) => (
                    <option key={sc.id} value={sc.id} disabled={!sc.available}>
                      {sc.label}
                      {sc.available ? ` (${sc.epcCodes.length})` : ' (Trống)'}
                    </option>
                  ))}
                </select>
                {selectedScenario && (
                  <p className="mt-[4px] text-[12px] text-[#6A7282] leading-[16px]">
                    {selectedScenario.available
                      ? selectedScenario.description
                      : selectedScenario.unavailableReason}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="p7-manual-epc"
                  className="block text-[12px] font-medium text-[#364153] mb-[4px]"
                >
                  Hoặc nhập mã EPC thủ công
                </label>
                <div className="flex items-center gap-[8px]">
                  <input
                    id="p7-manual-epc"
                    type="text"
                    value={manualEpcInput}
                    onChange={(e) => setManualEpcInput(e.target.value)}
                    placeholder="VD: EPC79661087 hoặc EPC-UNKNOWN-9999"
                    className="flex-1 min-w-0 h-[40px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828]"
                  />
                  <button
                    type="button"
                    onClick={handleManualInject}
                    disabled={!manualEpcInput.trim()}
                    className={`h-[40px] px-[12px] rounded-[8px] text-[13px] font-semibold flex items-center gap-[4px] shrink-0 ${
                      manualEpcInput.trim()
                        ? 'bg-[#155DFC] text-white cursor-pointer'
                        : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
                    }`}
                  >
                    <Plus size={14} aria-hidden="true" />
                    <span>Thêm</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Live Classified EPC List (Sources 2885:169 & 2885:271) */}
        <section className="space-y-[10px]">
          <h2 className="text-[15px] font-semibold text-[#101828] tabular-nums">
            Danh sách EPC ({batchValidation.totalCapturedCount})
          </h2>

          {/* Green confirmation after user clears all invalid EPCs (never shown for search 0 matches) */}
          {clearedInvalidBanner &&
            batchValidation.invalidCount === 0 &&
            !isSearchActive && (
              <div className="rounded-[12px] bg-[#F0FDF4] border border-[#B9F8CF] px-[12px] py-[10px] flex items-center gap-[8px] text-[13px] font-medium text-[#008236]">
                <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" />
                <span>Đã xử lý hết EPC không hợp lệ.</span>
              </div>
            )}

          {batchValidation.items.length > 0 && (
            <EpcListSearchBar
              value={searchQuery}
              onChange={handleSearchChange}
              searchMode={searchMode}
              onQrScanResult={handleQrSearchResult}
              qrCandidates={qrCandidates}
              qrContextLabel="Quét EPC (Xuất hủy)"
              onQrScannerOpenChange={setQrModalOpen}
              openQrTrigger={qrOpenToken}
              visibleCount={filteredRows.length}
              totalCount={batchValidation.items.length}
            />
          )}

          {/* 3-State Select All & Bulk Remove Bar for scanned EPCs (valid & invalid) scoped to search */}
          {!isScanning && visibleSelectableCodes.length > 0 && (
            <EpcBulkSelectionBar
              variant="valid"
              selectAllState={selectAllState}
              selectedCount={selectedVisibleCount}
              visibleCount={visibleSelectableCodes.length}
              onToggleSelectAll={() =>
                setSelectedInvalidCodes((prev) =>
                  toggleSelectAllVisibleIds(visibleSelectableCodes, prev)
                )
              }
              onDeleteSelected={() => setBulkDeleteConfirmOpen(true)}
              hideInlineDeleteButton
            />
          )}

          {batchValidation.items.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D1D5DC] rounded-[12px] px-[16px] py-[28px] text-center">
              <p className="text-[14px] text-[#6A7282]">
                Chưa có EPC nào được quét
              </p>
            </div>
          ) : filteredRows.length === 0 ? (
            <EpcSearchEmptyState
              onClearSearch={handleClearSearch}
              onRescanQr={requestOpenQrScanner}
            />
          ) : (
            <div className="space-y-[10px]">
              {filteredRows.map(({ item, sequenceLabel }) => {
                const isRemovableInvalid = !isScanning && !item.isValid;
                return (
                  <DisposalScanEpcCard
                    key={item.epcCode}
                    item={item}
                    sequenceLabel={sequenceLabel}
                    onCopyFeedback={showFeedback}
                    selectable={!isScanning}
                    selected={selectedInvalidCodes.has(item.epcCode)}
                    onToggleSelect={() =>
                      setSelectedInvalidCodes((prev) =>
                        toggleSingleEpcSelection(item.epcCode, prev)
                      )
                    }
                    onRemoveSingle={
                      isRemovableInvalid
                        ? () => removeScannedCodes([item.epcCode])
                        : undefined
                    }
                  />
                );
              })}
            </div>
          )}
        </section>
      </main>

      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'record-disposal',
            label: `Ghi nhận (${batchValidation.validCount} EPC)`,
            tone: 'primary',
            icon: <CheckCircle2 size={17} aria-hidden="true" />,
            disabled: !canRecord,
            disabledReason: isScanning
              ? 'Vui lòng dừng quét trước khi ghi nhận.'
              : batchValidation.validCount === 0
                ? 'Cần ít nhất 1 EPC hợp lệ để ghi nhận.'
                : undefined,
            onClick: handleRecordClick,
          },
          ...(!isScanning && selectedVisibleCount > 0
            ? [
                {
                  id: 'delete-selected',
                  label: `Xóa đã chọn (${selectedVisibleCount})`,
                  tone: 'danger' as const,
                  icon: <Trash2 size={17} aria-hidden="true" />,
                  onClick: () => setBulkDeleteConfirmOpen(true),
                } satisfies GlobalFloatingActionItem,
              ]
            : []),
          {
            id: 'cancel-scan',
            label: 'Hủy',
            tone: 'neutral',
            icon: <X size={17} aria-hidden="true" />,
            onClick: handleCancelClick,
          },
        ]}
        selectionBadgeCount={!isScanning ? selectedVisibleCount : 0}
        hidden={
          bulkDeleteConfirmOpen ||
          validOnlyDialogOpen ||
          cancelDialogOpen ||
          qrModalOpen
        }
      />

      {/* Bulk Scanned EPC Remove Confirmation Dialog (R2.2 + R2.5) */}
      {selectedIncludesValid ? (
        <EpcValidBulkRemoveConfirmationDialog
          open={bulkDeleteConfirmOpen}
          selectedCount={selectedVisibleCount}
          bodyText={`Bạn có chắc muốn xóa ${selectedVisibleCount} EPC đã chọn khỏi phiên quét hiện tại không?`}
          subNote="Các EPC sẽ được gỡ khỏi danh sách quét chưa ghi nhận và không làm thay đổi dữ liệu EPC gốc."
          onCancel={() => setBulkDeleteConfirmOpen(false)}
          onConfirm={handleConfirmBulkDelete}
        />
      ) : (
        <EpcBulkDeleteConfirmationDialog
          open={bulkDeleteConfirmOpen}
          selectedCount={selectedVisibleCount}
          onCancel={() => setBulkDeleteConfirmOpen(false)}
          onConfirm={handleConfirmBulkDelete}
        />
      )}

      {/* Valid-Only Recording Warning Dialog (Source 2885:376) */}
      <ValidOnlyRecordingDialog
        open={validOnlyDialogOpen}
        validCount={batchValidation.validCount}
        invalidCount={batchValidation.invalidCount}
        onConfirm={executeRecordDraft}
        onCancel={() => setValidOnlyDialogOpen(false)}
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
    </MobileAppShell>
  );
};
