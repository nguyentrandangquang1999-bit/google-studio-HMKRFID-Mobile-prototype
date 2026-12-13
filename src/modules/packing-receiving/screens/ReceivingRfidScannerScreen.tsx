/**
 * Phase 06, Phase 07 R2.0 & R2.2 — P10: Quét EPC (Nhận hàng) — RFID Scan Screen
 * Figma V2 Node: 1710:907 + Legacy Notice 1626:14 reconciliation:
 * - Strictly OMITS Radar lookup button in the raw scan capture screen (Notice 1626:14).
 * - Uses shared ScanSimulationService (ScannerMode.RFID, moduleId: 'P10').
 * - Enhanced with HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 controls (HUMAN_BA_UX_OVERRIDE):
 *   - Unified EpcListSearchBar & EpcSearchEmptyState across all 3 tabs.
 *   - Sequence badge (#01, #02, ...) preserved during search & Copy EPC icon on every row.
 *   - 3-state Search-Scoped Checkbox / Select All & Bulk Delete Confirmation on INVALID tab ONLY.
 */

import {
  AlertTriangle,
  CheckCircle2,
  Pause,
  Play,
  Plus,
  Radio,
  Trash2,
  X,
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
  findSiblingTabEpcMatch,
  toggleSelectAllVisibleIds,
  toggleSingleEpcSelection,
} from '../../../services/utils/epcListUtils';
import { P10_ROUTE_PATHS } from '../p10Routes';
import { buildP10RfidScanScenarios } from '../services/packingReceivingFixtureProvider';
import {
  evaluateReceivingScanCapture,
  normalizeCanonicalP10Epc,
  resolveRawScanDisplayMetadata,
} from '../services/receivingTagEligibilityPolicy';
import { usePackingReceiving } from '../state/PackingReceivingContext';

type LiveScannerTab = 'VALID' | 'INVALID' | 'LOST_AUTOFIX';

export const ReceivingRfidScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
}) => {
  const {
    dataset,
    workingReceipt,
    activeReceiptLineId,
    commitScanToActiveLine,
    setHasPendingScanAttempt,
    setEpcDetailUiState,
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

  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    scenarios[0]?.id ?? 'P10_MIXED_DEMO03'
  );
  const [scanState, setScanState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [rawCaptured, setRawCaptured] = useState<string[]>([]);
  const [manualEpc, setManualEpc] = useState('');
  const [activeTab, setActiveTab] = useState<LiveScannerTab>('VALID');
  const [recordError, setRecordError] = useState<string | null>(null);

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
  const [selectedInvalidCanonicals, setSelectedInvalidCanonicals] = useState<
    Set<string>
  >(() => new Set());
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [selectedValidCanonicals, setSelectedValidCanonicals] = useState<
    Set<string>
  >(() => new Set());
  const [validBulkRemoveConfirmOpen, setValidBulkRemoveConfirmOpen] =
    useState(false);
  const [clearedInvalidBanner, setClearedInvalidBanner] = useState(false);
  const { toast, showFeedback } = useEpcFeedbackToast();

  const sessionIdRef = useRef<string | null>(null);
  const burstInjectedRef = useRef(false);
  const resumeInjectedRef = useRef(false);

  // Sync pending scan attempt guard state
  useEffect(() => {
    setHasPendingScanAttempt(
      rawCaptured.length > 0 || scanState === ScanSessionState.SCANNING
    );
  }, [rawCaptured.length, scanState, setHasPendingScanAttempt]);

  // Cleanup scan session on unmount
  useEffect(() => {
    return () => {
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
  }, [setHasPendingScanAttempt]);

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.id === selectedScenarioId) ?? scenarios[0],
    [scenarios, selectedScenarioId]
  );

  const uniqueCapturedList = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const code of rawCaptured) {
      const norm = normalizeCanonicalP10Epc(code);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      list.push(code.trim());
    }
    return list;
  }, [rawCaptured]);

  const liveEval = useMemo(() => {
    if (!workingReceipt || !targetLine || uniqueCapturedList.length === 0) {
      return null;
    }
    return evaluateReceivingScanCapture({
      dataset,
      workingReceipt,
      targetLine,
      activeWarehouseId: activeWarehouse.id,
      sessionId: sessionIdRef.current ?? 'PREVIEW',
      rawValues: uniqueCapturedList,
    });
  }, [
    dataset,
    workingReceipt,
    targetLine,
    activeWarehouse.id,
    uniqueCapturedList,
  ]);

  const validCandidates = useMemo(
    () => liveEval?.newAcceptedCandidates ?? [],
    [liveEval]
  );
  const invalidObservations = useMemo(
    () => liveEval?.newInvalidObservations ?? [],
    [liveEval]
  );
  const lostAutoFixCandidates = useMemo(
    () => liveEval?.lostAutoFixCandidates ?? [],
    [liveEval]
  );

  useEffect(() => {
    if (invalidObservations.length > 0 && clearedInvalidBanner) {
      setClearedInvalidBanner(false);
    }
  }, [invalidObservations.length, clearedInvalidBanner]);

  const filteredValidRows = useMemo(
    () =>
      filterEpcRowsWithSequence(
        validCandidates,
        (cand) => cand.canonicalEpcCode,
        searchQuery,
        searchMode
      ),
    [validCandidates, searchQuery, searchMode]
  );

  const filteredInvalidRows = useMemo(
    () =>
      filterEpcRowsWithSequence(
        invalidObservations,
        (obs) => obs.canonicalEpcCode,
        searchQuery,
        searchMode
      ),
    [invalidObservations, searchQuery, searchMode]
  );

  const filteredLostRows = useMemo(
    () =>
      filterEpcRowsWithSequence(
        lostAutoFixCandidates,
        (cand) => cand.canonicalEpcCode,
        searchQuery,
        searchMode
      ),
    [lostAutoFixCandidates, searchQuery, searchMode]
  );

  const qrCandidates = useMemo(
    () =>
      Array.from(
        new Set([
          ...validCandidates.map((c) => c.canonicalEpcCode),
          ...invalidObservations.map((o) => o.canonicalEpcCode),
          ...lostAutoFixCandidates.map((c) => c.canonicalEpcCode),
        ])
      ),
    [validCandidates, invalidObservations, lostAutoFixCandidates]
  );

  const siblingTabMatch = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const allTabs: {
      tabId: LiveScannerTab;
      tabLabel: string;
      epcCodes: string[];
    }[] = [
      {
        tabId: 'VALID',
        tabLabel: 'Hợp lệ',
        epcCodes: validCandidates.map((c) => c.canonicalEpcCode),
      },
      {
        tabId: 'INVALID',
        tabLabel: 'Không hợp lệ',
        epcCodes: invalidObservations.map((o) => o.canonicalEpcCode),
      },
      {
        tabId: 'LOST_AUTOFIX',
        tabLabel: 'Cần xử lý (Mất)',
        epcCodes: lostAutoFixCandidates.map((c) => c.canonicalEpcCode),
      },
    ];
    return findSiblingTabEpcMatch(
      searchQuery,
      allTabs.filter((t) => t.tabId !== activeTab)
    );
  }, [
    searchQuery,
    activeTab,
    validCandidates,
    invalidObservations,
    lostAutoFixCandidates,
  ]);

  const visibleInvalidCanonicals = useMemo(
    () => filteredInvalidRows.map((row) => row.item.canonicalEpcCode),
    [filteredInvalidRows]
  );

  const selectAllState = useMemo(
    () =>
      computeSelectAllState(
        visibleInvalidCanonicals,
        selectedInvalidCanonicals
      ),
    [visibleInvalidCanonicals, selectedInvalidCanonicals]
  );

  const selectedVisibleInvalidCount = useMemo(
    () =>
      countSelectedVisibleIds(
        visibleInvalidCanonicals,
        selectedInvalidCanonicals
      ),
    [visibleInvalidCanonicals, selectedInvalidCanonicals]
  );

  const visibleValidCanonicals = useMemo(
    () => filteredValidRows.map((row) => row.item.canonicalEpcCode),
    [filteredValidRows]
  );

  const validSelectAllState = useMemo(
    () =>
      computeSelectAllState(visibleValidCanonicals, selectedValidCanonicals),
    [visibleValidCanonicals, selectedValidCanonicals]
  );

  const selectedVisibleValidCount = useMemo(
    () =>
      countSelectedVisibleIds(visibleValidCanonicals, selectedValidCanonicals),
    [visibleValidCanonicals, selectedValidCanonicals]
  );

  if (!workingReceipt || !targetLine) {
    return (
      <MobileAppShell screenId="P10-RFID-SCANNER" sourceNodeId="1710:907">
        <AppHeader
          title="Quét EPC (Nhận hàng)"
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

  const handleTabChange = (nextTab: LiveScannerTab) => {
    setActiveTab(nextTab);
    setSelectedInvalidCanonicals(new Set());
    setSelectedValidCanonicals(new Set());
  };

  const handleSearchChange = (nextQuery: string) => {
    setManualSearchQuery(nextQuery);
    setSelectedInvalidCanonicals(new Set());
    setSelectedValidCanonicals(new Set());
  };

  const handleQrSearchResult = (epcCode: string) => {
    applyQrSearchResult(epcCode);
    setSelectedInvalidCanonicals(new Set());
    setSelectedValidCanonicals(new Set());
  };

  const handleClearSearch = () => {
    clearSearch();
    setSelectedInvalidCanonicals(new Set());
    setSelectedValidCanonicals(new Set());
  };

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

  const injectCodes = (sessionId: string, codes: string[]) => {
    const captured: string[] = [];
    for (const code of codes) {
      const trimmed = code.trim();
      if (!trimmed) continue;
      scanSimulationService.injectScanEvent({
        sessionId,
        rawValue: trimmed,
      });
      captured.push(trimmed);
    }
    if (captured.length > 0) {
      setRecordError(null);
      setRawCaptured((prev) => [...prev, ...captured]);
    }
  };

  const handleStartScan = () => {
    const sid = ensureSession();
    scanSimulationService.start(sid);
    setScanState(ScanSessionState.SCANNING);
    if (!burstInjectedRef.current && activeScenario) {
      burstInjectedRef.current = true;
      injectCodes(sid, activeScenario.initialBurst);
    }
  };

  const handlePauseScan = () => {
    if (!sessionIdRef.current) return;
    scanSimulationService.pause(sessionIdRef.current);
    setScanState(ScanSessionState.PAUSED);
  };

  const handleResumeScan = () => {
    if (!sessionIdRef.current) return;
    scanSimulationService.resume(sessionIdRef.current);
    setScanState(ScanSessionState.SCANNING);
    if (!resumeInjectedRef.current && activeScenario) {
      resumeInjectedRef.current = true;
      injectCodes(sessionIdRef.current, activeScenario.resumeBurst);
    }
  };

  const handleManualInject = () => {
    const trimmed = manualEpc.trim();
    if (!trimmed) return;
    const sid = ensureSession();
    const cur = scanSimulationService.getSession(sid);
    if (cur?.state === ScanSessionState.IDLE) {
      scanSimulationService.start(sid);
      setScanState(ScanSessionState.SCANNING);
    } else if (cur?.state === ScanSessionState.PAUSED) {
      scanSimulationService.resume(sid);
      setScanState(ScanSessionState.SCANNING);
    }
    injectCodes(sid, [trimmed]);
    setManualEpc('');
  };

  const handleRemoveRawEpcs = (canonicalsToRemove: string[]) => {
    if (canonicalsToRemove.length === 0) return;
    const normalizedTargets = new Set(
      canonicalsToRemove.map((c) => normalizeCanonicalP10Epc(c))
    );
    const remainingInvalidAfter = invalidObservations.filter(
      (obs) => !normalizedTargets.has(normalizeCanonicalP10Epc(obs.canonicalEpcCode))
    ).length;

    setRecordError(null);
    setRawCaptured((prev) =>
      prev.filter((c) => !normalizedTargets.has(normalizeCanonicalP10Epc(c)))
    );
    setSelectedInvalidCanonicals((prev) => {
      const next = new Set(prev);
      canonicalsToRemove.forEach((c) => next.delete(c));
      return next;
    });
    if (remainingInvalidAfter === 0) {
      setClearedInvalidBanner(true);
    }
    showFeedback(`Đã xóa ${canonicalsToRemove.length} EPC lỗi.`, true);
  };

  const handleConfirmBulkDelete = () => {
    const targets = visibleInvalidCanonicals.filter((code) =>
      selectedInvalidCanonicals.has(code)
    );
    setBulkDeleteConfirmOpen(false);
    handleRemoveRawEpcs(targets);
  };

  const handleConfirmValidBulkRemove = () => {
    const targets = visibleValidCanonicals.filter((code) =>
      selectedValidCanonicals.has(code)
    );
    setValidBulkRemoveConfirmOpen(false);
    if (targets.length === 0) return;

    const normalizedTargets = new Set(
      targets.map((c) => normalizeCanonicalP10Epc(c))
    );
    setRecordError(null);
    setRawCaptured((prev) =>
      prev.filter((c) => !normalizedTargets.has(normalizeCanonicalP10Epc(c)))
    );
    setSelectedValidCanonicals(new Set());
    showFeedback(`Đã xóa ${targets.length} EPC hợp lệ khỏi phiên quét.`, true);
  };

  const validCount = validCandidates.length;
  const invalidCount = invalidObservations.length;
  const lostCount = lostAutoFixCandidates.length;
  const hasBlockingInvalids = invalidCount > 0;
  const canRecord =
    uniqueCapturedList.length > 0 && !hasBlockingInvalids && Boolean(liveEval);

  const currentTabTotal =
    activeTab === 'VALID'
      ? validCount
      : activeTab === 'INVALID'
        ? invalidCount
        : lostCount;
  const currentTabVisible =
    activeTab === 'VALID'
      ? filteredValidRows.length
      : activeTab === 'INVALID'
        ? filteredInvalidRows.length
        : filteredLostRows.length;
  const isSearchActive = searchQuery.trim().length > 0;

  const handleRecordCapture = () => {
    setRecordError(null);
    if (rawCaptured.length === 0) {
      setHasPendingScanAttempt(false);
      onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
      return;
    }

    const sid = sessionIdRef.current ?? `P10-SES-${Date.now().toString(36)}`;
    const evaluation = evaluateReceivingScanCapture({
      dataset,
      workingReceipt,
      targetLine,
      activeWarehouseId: activeWarehouse.id,
      sessionId: sid,
      rawValues: rawCaptured,
    });

    if (evaluation.newInvalidObservations.length > 0) {
      handleTabChange('INVALID');
      setRecordError(
        'Vui lòng xóa các EPC không hợp lệ khỏi phiên quét trước khi nhấn Ghi nhận.'
      );
      return;
    }

    const commitRes = commitScanToActiveLine({
      packingListLineId: targetLine.packingListLineId,
      evaluation,
      sessionId: sid,
      rawCount: rawCaptured.length,
      rawValues: uniqueCapturedList,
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

    if (commitRes.emptySession) {
      onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
      return;
    }

    if (commitRes.newlyInvalidCount > 0) {
      const parts: string[] = [];
      if (commitRes.acceptedCount > 0) {
        parts.push(`Đã ghi nhận ${commitRes.acceptedCount} EPC hợp lệ`);
      }
      if (commitRes.autoFixedCount > 0) {
        parts.push(`tự động xử lý ${commitRes.autoFixedCount} EPC mất`);
      }
      parts.push(
        `${commitRes.newlyInvalidCount} EPC phát sinh không hợp lệ tại thời điểm Ghi nhận`
      );
      showToast(`${parts.join('; ')}.`, 'info');
      setEpcDetailUiState((prev) => ({
        ...prev,
        lineId: targetLine.packingListLineId,
        activeTab: commitRes.acceptedCount === 0 ? 'INVALID' : 'VALID',
      }));
    } else if (commitRes.autoFixedCount > 0) {
      showToast(
        `Đã tự động xử lý ${commitRes.autoFixedCount} EPC Mất và ghi nhận ${commitRes.acceptedCount} EPC hợp lệ.`,
        'info'
      );
    }

    onNavigate(P10_ROUTE_PATHS.EPC_DETAIL);
  };

  const handleCancelScan = () => {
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
    onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL);
  };

  return (
    <MobileAppShell screenId="P10-RFID-SCANNER" sourceNodeId="1710:907">
      <AppHeader
        title="Quét EPC (Nhận hàng)"
        onBack={() => onNavigate(P10_ROUTE_PATHS.RECEIPT_DETAIL)}
        backAriaLabel="Quay lại Chi tiết Phiếu Nhập"
        sourceReference="1710:907"
      />

      <main className="flex-1 bg-[#F9FAFB] p-[16px] pb-[106px] space-y-[14px]">
        <EpcInlineFeedbackToast toast={toast} />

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

        {/* RFID Scan Control Panel */}
        <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-[14px] space-y-[12px]">
          <div className="flex items-center justify-between gap-[8px]">
            <div className="flex items-center gap-[8px]">
              <Radio
                size={18}
                className={
                  scanState === ScanSessionState.SCANNING
                    ? 'text-[#00A63E] animate-pulse'
                    : 'text-[#4A5565]'
                }
              />
              <span className="text-[14px] font-semibold text-[#101828]">
                {scanState === ScanSessionState.SCANNING
                  ? 'Đang quét RFID...'
                  : scanState === ScanSessionState.PAUSED
                    ? 'Đã tạm dừng quét'
                    : 'Sẵn sàng quét RFID'}
              </span>
            </div>
            <span className="text-[12px] font-medium text-[#6A7282]">
              {rawCaptured.length} lượt đọc
            </span>
          </div>

          {scanState === ScanSessionState.IDLE && (
            <button
              type="button"
              onClick={handleStartScan}
              className="w-full min-h-[44px] rounded-[8px] bg-[#00A63E] hover:bg-[#008236] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] cursor-pointer"
            >
              <Play size={16} fill="currentColor" />
              <span>Bắt đầu Quét</span>
            </button>
          )}

          {scanState === ScanSessionState.SCANNING && (
            <button
              type="button"
              onClick={handlePauseScan}
              className="w-full min-h-[44px] rounded-[8px] bg-[#894B00] hover:bg-[#733E0A] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] cursor-pointer"
            >
              <Pause size={16} fill="currentColor" />
              <span>Dừng Quét</span>
            </button>
          )}

          {scanState === ScanSessionState.PAUSED && (
            <button
              type="button"
              onClick={handleResumeScan}
              className="w-full min-h-[44px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] cursor-pointer"
            >
              <Play size={16} fill="currentColor" />
              <span>Tiếp tục Quét</span>
            </button>
          )}

          <div className="pt-[8px] border-t border-[#F3F4F6] space-y-[8px]">
            <label className="text-[11px] font-medium text-[#6A7282] block">
              Kịch bản quét mô phỏng (Prototype)
            </label>
            <select
              value={selectedScenarioId}
              disabled={scanState !== ScanSessionState.IDLE}
              onChange={(e) => setSelectedScenarioId(e.target.value)}
              className="w-full min-h-[36px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[12px] text-[#101828] disabled:bg-[#F3F4F6]"
            >
              {scenarios.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.label}
                </option>
              ))}
            </select>
            {activeScenario && (
              <p className="text-[11px] text-[#6A7282]">
                {activeScenario.description}
              </p>
            )}

            <div className="flex items-center gap-[6px]">
              <input
                type="text"
                value={manualEpc}
                onChange={(e) => setManualEpc(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleManualInject();
                }}
                placeholder="Bơm nhanh mã EPC (VD: EPC-P10A-0001)"
                className="flex-1 min-w-0 min-h-[36px] px-[10px] rounded-[8px] border border-[#D1D5DC] text-[12px] text-[#101828]"
              />
              <button
                type="button"
                onClick={handleManualInject}
                className="min-h-[36px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-[#F9FAFB] hover:bg-[#F3F4F6] text-[12px] font-semibold text-[#101828] flex items-center gap-[4px] shrink-0 cursor-pointer"
              >
                <Plus size={14} />
                <span>Thêm</span>
              </button>
            </div>
          </div>
        </section>

        {recordError && (
          <div
            role="alert"
            className="rounded-[10px] border border-[#FFC9C9] bg-[#FEF2F2] p-[12px] flex items-start gap-[8px] text-[12px] text-[#9F0712]"
          >
            <AlertTriangle size={16} className="shrink-0 mt-[1px]" />
            <span>{recordError}</span>
          </div>
        )}

        {/* Real-Time Classification Preview Tabs (Notice 1626:14 compliant — strictly NO Radar shortcut) */}
        <section className="space-y-[8px]">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[#101828]">
              Danh sách EPC ({uniqueCapturedList.length})
            </h2>
            {rawCaptured.length > uniqueCapturedList.length && (
              <span className="text-[11px] text-[#6A7282]">
                Đã khử {rawCaptured.length - uniqueCapturedList.length} lượt lặp
              </span>
            )}
          </div>

          {uniqueCapturedList.length > 0 && (
            <div
              data-source-node="FRS_DERIVED_UI"
              className="grid grid-cols-3 gap-[6px]"
            >
              {(
                [
                  { id: 'VALID', label: `Hợp lệ (${validCount})` },
                  { id: 'INVALID', label: `Không hợp lệ (${invalidCount})` },
                  {
                    id: 'LOST_AUTOFIX',
                    label: `Cần xử lý (Mất) (${lostCount})`,
                  },
                ] as const
              ).map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleTabChange(t.id)}
                    className={`min-h-[34px] px-[6px] rounded-[8px] text-[11px] font-semibold transition-colors cursor-pointer truncate ${
                      active
                        ? t.id === 'INVALID'
                          ? 'bg-[#E7000B] text-white'
                          : t.id === 'LOST_AUTOFIX'
                            ? 'bg-[#CA3500] text-white'
                            : 'bg-[#00A63E] text-white'
                        : 'bg-white border border-[#E5E7EB] text-[#4A5565]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Unified EPC Search Bar + QR Search for active tab */}
          {currentTabTotal > 0 && (
            <EpcListSearchBar
              value={searchQuery}
              onChange={handleSearchChange}
              searchMode={searchMode}
              onQrScanResult={handleQrSearchResult}
              qrCandidates={qrCandidates}
              qrContextLabel={targetLine.skuCode}
              onQrScannerOpenChange={setQrModalOpen}
              openQrTrigger={qrOpenToken}
              visibleCount={currentTabVisible}
              totalCount={currentTabTotal}
            />
          )}

          {uniqueCapturedList.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[#D1D5DC] bg-white p-[20px] text-center text-[13px] text-[#6A7282]">
              Nhấn “Bắt đầu Quét” để thu nhận các thẻ EPC trong vùng đọc.
            </div>
          ) : activeTab === 'VALID' ? (
            <div className="space-y-[8px]">
              {validCandidates.length === 0 ? (
                <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[16px] text-center text-[12px] text-[#6A7282]">
                  Không có thẻ hợp lệ mới trong phiên quét này.
                </div>
              ) : (
                <>
                  {visibleValidCanonicals.length > 0 && (
                    <EpcBulkSelectionBar
                      variant="valid"
                      selectAllState={validSelectAllState}
                      selectedCount={selectedVisibleValidCount}
                      visibleCount={visibleValidCanonicals.length}
                      onToggleSelectAll={() =>
                        setSelectedValidCanonicals((prev) =>
                          toggleSelectAllVisibleIds(
                            visibleValidCanonicals,
                            prev
                          )
                        )
                      }
                      onDeleteSelected={() =>
                        setValidBulkRemoveConfirmOpen(true)
                      }
                      hideInlineDeleteButton
                    />
                  )}

                  {filteredValidRows.length === 0 ? (
                    <EpcSearchEmptyState
                      onClearSearch={handleClearSearch}
                      onRescanQr={requestOpenQrScanner}
                      activeTabLabel="Hợp lệ"
                      siblingTabHint={
                        siblingTabMatch
                          ? {
                              tabLabel: siblingTabMatch.tabLabel,
                              matchCount: siblingTabMatch.matchCount,
                              onSwitchTab: () =>
                                handleTabChange(
                                  siblingTabMatch.tabId as LiveScannerTab
                                ),
                            }
                          : null
                      }
                    />
                  ) : (
                    filteredValidRows.map(({ item: cand, sequenceLabel }) => {
                      const meta = resolveRawScanDisplayMetadata(
                        dataset,
                        cand.canonicalEpcCode
                      );
                      const isSelected = selectedValidCanonicals.has(
                        cand.canonicalEpcCode
                      );
                      return (
                        <div
                          key={cand.candidateId}
                          className={`rounded-[10px] border bg-white px-[12px] py-[10px] flex items-center justify-between gap-[8px] transition-colors ${
                            isSelected
                              ? 'border-[#155DFC] bg-[#F8FAFF]'
                              : 'border-[#B9F8CF]'
                          }`}
                        >
                          <div className="min-w-0 flex-1 flex items-start gap-[6px]">
                            <div className="shrink-0 -ml-[6px] -mt-[6px]">
                              <EpcSelectionCheckbox
                                checked={isSelected}
                                onChange={() =>
                                  setSelectedValidCanonicals((prev) =>
                                    toggleSingleEpcSelection(
                                      cand.canonicalEpcCode,
                                      prev
                                    )
                                  )
                                }
                                ariaLabel={`Chọn EPC hợp lệ ${cand.canonicalEpcCode}`}
                              />
                            </div>
                            <EpcSequenceBadge
                              sequenceLabel={sequenceLabel}
                              tone="valid"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-[13px] font-semibold text-[#101828] break-all">
                                {cand.canonicalEpcCode}
                              </p>
                              <p className="text-[11px] text-[#6A7282] truncate">
                                {meta.subtitle}
                              </p>
                            </div>
                          </div>
                          <EpcCopyButton
                            epcCode={cand.canonicalEpcCode}
                            onCopied={showFeedback}
                          />
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>
          ) : activeTab === 'INVALID' ? (
            <div className="space-y-[8px]">
              {invalidObservations.length === 0 ? (
                <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[16px] text-center">
                  {clearedInvalidBanner && !isSearchActive ? (
                    <p className="text-[13px] font-semibold text-[#008236] inline-flex items-center gap-[6px]">
                      <CheckCircle2 size={15} aria-hidden="true" />
                      <span>Đã xử lý hết EPC không hợp lệ.</span>
                    </p>
                  ) : (
                    <p className="text-[12px] text-[#6A7282]">
                      Không có EPC không hợp lệ trong phiên quét này.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  {visibleInvalidCanonicals.length > 0 && (
                    <EpcBulkSelectionBar
                      selectAllState={selectAllState}
                      selectedCount={selectedVisibleInvalidCount}
                      visibleCount={visibleInvalidCanonicals.length}
                      onToggleSelectAll={() =>
                        setSelectedInvalidCanonicals((prev) =>
                          toggleSelectAllVisibleIds(
                            visibleInvalidCanonicals,
                            prev
                          )
                        )
                      }
                      onDeleteSelected={() => setBulkDeleteConfirmOpen(true)}
                      hideInlineDeleteButton
                    />
                  )}

                  {filteredInvalidRows.length === 0 ? (
                    <EpcSearchEmptyState
                      onClearSearch={handleClearSearch}
                      onRescanQr={requestOpenQrScanner}
                      activeTabLabel="Không hợp lệ"
                      siblingTabHint={
                        siblingTabMatch
                          ? {
                              tabLabel: siblingTabMatch.tabLabel,
                              matchCount: siblingTabMatch.matchCount,
                              onSwitchTab: () =>
                                handleTabChange(
                                  siblingTabMatch.tabId as LiveScannerTab
                                ),
                            }
                          : null
                      }
                    />
                  ) : (
                    filteredInvalidRows.map(({ item: obs, sequenceLabel }) => {
                      const isSelected = selectedInvalidCanonicals.has(
                        obs.canonicalEpcCode
                      );
                      return (
                        <div
                          key={obs.observationId}
                          className={`rounded-[10px] border bg-white px-[12px] py-[10px] flex items-start justify-between gap-[8px] transition-colors ${
                            isSelected
                              ? 'border-[#155DFC] bg-[#F8FAFF]'
                              : 'border-[#FFC9C9]'
                          }`}
                        >
                          <div className="min-w-0 flex-1 flex items-start gap-[6px]">
                            <div className="shrink-0 -ml-[6px] -mt-[6px]">
                              <EpcSelectionCheckbox
                                checked={isSelected}
                                onChange={() =>
                                  setSelectedInvalidCanonicals((prev) =>
                                    toggleSingleEpcSelection(
                                      obs.canonicalEpcCode,
                                      prev
                                    )
                                  )
                                }
                                ariaLabel={`Chọn EPC lỗi ${obs.canonicalEpcCode}`}
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-[6px] min-w-0">
                                <EpcSequenceBadge
                                  sequenceLabel={sequenceLabel}
                                  tone="danger"
                                />
                                <p className="text-[13px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                                  {obs.canonicalEpcCode}
                                </p>
                              </div>
                              <p className="mt-[2px] text-[11px] font-medium text-[#E7000B] break-words">
                                Lý do: {obs.reason}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-[4px] shrink-0">
                            <EpcCopyButton
                              epcCode={obs.canonicalEpcCode}
                              onCopied={showFeedback}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveRawEpcs([obs.canonicalEpcCode])
                              }
                              aria-label={`Xóa EPC lỗi ${obs.canonicalEpcCode}`}
                              className="w-[34px] h-[34px] rounded-[8px] border border-[#FFC9C9] text-[#E7000B] hover:bg-[#FEF2F2] flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="space-y-[8px]" data-source-node="FRS_DERIVED_UI">
              {lostAutoFixCandidates.length === 0 ? (
                <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[16px] text-center text-[12px] text-[#6A7282]">
                  Không có EPC Mất cần tự động xử lý.
                </div>
              ) : filteredLostRows.length === 0 ? (
                <EpcSearchEmptyState
                  onClearSearch={handleClearSearch}
                  onRescanQr={requestOpenQrScanner}
                  activeTabLabel="Cần xử lý (Mất)"
                  siblingTabHint={
                    siblingTabMatch
                      ? {
                          tabLabel: siblingTabMatch.tabLabel,
                          matchCount: siblingTabMatch.matchCount,
                          onSwitchTab: () =>
                            handleTabChange(
                              siblingTabMatch.tabId as LiveScannerTab
                            ),
                        }
                      : null
                  }
                />
              ) : (
                filteredLostRows.map(({ item: cand, sequenceLabel }) => (
                  <div
                    key={cand.epcId}
                    className="rounded-[10px] border border-[#FFD6A7] bg-[#FFF7ED] px-[12px] py-[10px] flex items-start justify-between gap-[8px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-[6px] min-w-0">
                        <EpcSequenceBadge sequenceLabel={sequenceLabel} />
                        <p className="text-[13px] font-semibold text-[#101828] break-all min-w-0 flex-1">
                          {cand.canonicalEpcCode}
                        </p>
                      </div>
                      <p className="mt-[2px] text-[11px] font-medium text-[#CA3500]">
                        Đang ở trạng thái Mất — sẽ tự động khôi phục về Active (ACTIVE_RFID) khi nhấn Ghi nhận.
                      </p>
                    </div>
                    <EpcCopyButton
                      epcCode={cand.canonicalEpcCode}
                      onCopied={showFeedback}
                    />
                  </div>
                ))
              )}
            </div>
          )}

          {hasBlockingInvalids && (
            <p className="text-[12px] font-medium text-[#E7000B]">
              ⚠ Còn {invalidCount} EPC không hợp lệ trong tab “Không hợp lệ”. Vui lòng xóa trước khi nhấn Ghi nhận.
            </p>
          )}
        </section>
      </main>

      {/* Global Floating Action Menu: Ghi nhận + Xóa đã chọn (contextual) + Hủy */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'record-capture',
            label: `Ghi nhận (${validCount} hợp lệ)`,
            tone: 'primary',
            icon: <CheckCircle2 size={17} aria-hidden="true" />,
            disabled: !canRecord,
            disabledReason: hasBlockingInvalids
              ? 'Vui lòng xóa các EPC không hợp lệ trước khi nhấn Ghi nhận.'
              : uniqueCapturedList.length === 0
                ? 'Chưa có EPC nào được quét.'
                : undefined,
            onClick: handleRecordCapture,
          },
          ...(activeTab === 'VALID' && selectedVisibleValidCount > 0
            ? [
                {
                  id: 'remove-selected-valid',
                  label: `Xóa đã chọn (${selectedVisibleValidCount})`,
                  tone: 'danger' as const,
                  icon: <Trash2 size={17} aria-hidden="true" />,
                  onClick: () => setValidBulkRemoveConfirmOpen(true),
                } satisfies GlobalFloatingActionItem,
              ]
            : []),
          ...(activeTab === 'INVALID' && selectedVisibleInvalidCount > 0
            ? [
                {
                  id: 'delete-selected',
                  label: `Xóa đã chọn (${selectedVisibleInvalidCount})`,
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
            onClick: handleCancelScan,
          },
        ]}
        selectionBadgeCount={
          activeTab === 'INVALID'
            ? selectedVisibleInvalidCount
            : activeTab === 'VALID'
              ? selectedVisibleValidCount
              : 0
        }
        hidden={
          bulkDeleteConfirmOpen || validBulkRemoveConfirmOpen || qrModalOpen
        }
      />

      {/* Bulk Invalid EPC Delete Confirmation Dialog (HUMAN_BA_UX_OVERRIDE) */}
      <EpcBulkDeleteConfirmationDialog
        open={bulkDeleteConfirmOpen}
        selectedCount={selectedVisibleInvalidCount}
        onCancel={() => setBulkDeleteConfirmOpen(false)}
        onConfirm={handleConfirmBulkDelete}
      />

      {/* Bulk Valid EPC Removal Confirmation Dialog (Phase 07 R2.5) */}
      <EpcValidBulkRemoveConfirmationDialog
        open={validBulkRemoveConfirmOpen}
        selectedCount={selectedVisibleValidCount}
        title="Xác nhận xóa EPC hợp lệ khỏi phiên quét"
        bodyText={`Bạn có chắc muốn bỏ ${selectedVisibleValidCount} EPC hợp lệ khỏi phiên quét hiện tại?`}
        subNote="Chỉ loại bỏ EPC khỏi bộ đệm quét hiện tại. Không xóa dữ liệu gốc EPC Master hay làm thay đổi lô EPC nguồn."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setValidBulkRemoveConfirmOpen(false)}
        onConfirm={handleConfirmValidBulkRemove}
      />
    </MobileAppShell>
  );
};
