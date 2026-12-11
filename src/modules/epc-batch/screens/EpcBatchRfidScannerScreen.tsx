import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Plus,
  Radio,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  BatchScanMethod,
  EpcBatchStatus,
  getBatchReconciliationRevision,
} from '../../../domain/models/epcBatch';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import { EpcBatchRecordDialog } from '../components/EpcBatchDialogs';
import { EpcBatchProgressPanel } from '../components/EpcBatchProgressPanel';
import {
  EpcBatchResultTabs,
  EpcBatchTabKey,
} from '../components/EpcBatchResultTabs';
import { EpcBatchTagCard } from '../components/EpcBatchTagCard';
import { P8_ROUTE_PATHS } from '../p8Routes';
import { calculateBatchScannerProjectedCounters } from '../services/batchCounterCalculator';
import {
  buildP8ScanScenarios,
  P8ScanScenarioDefinition,
  P8ScanScenarioId,
} from '../services/batchFixtureProvider';
import {
  evaluateBatchScanSession,
  RawBatchScanInput,
  SessionInvalidTagObservation,
  SessionValidTagCandidate,
} from '../services/batchTagEligibilityPolicy';
import { useEpcBatch } from '../state/EpcBatchContext';

interface FrozenRecordPayload {
  recordingRequestId: string;
  validCandidates: SessionValidTagCandidate[];
  invalidObservations: SessionInvalidTagObservation[];
  sessionSignature: string;
}

/**
 * P8 Bulk RFID Reconciliation Scanner Screen — Sources 1251:428 (Idle),
 * 1251:515 (Active Scanning), 1251:613 / 1251:682 (Paused + Valid/Invalid Tabs),
 * 1251:787 (Resumed), 1251:882 (Record Confirmation).
 *
 * Uses shared ScanSimulationService (ScannerMode.RFID, moduleId: 'P8').
 * Never mutates domain data until user explicitly confirms Ghi nhận.
 */
export const EpcBatchRfidScannerScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    activeBatch,
    recordActiveBatchScan,
    setHasPendingScanAttempt,
  } = useEpcBatch();

  const [sessionId, setSessionId] = useState<string>('');
  const [scanState, setScanState] = useState<ScanSessionState>(
    ScanSessionState.IDLE
  );
  const [rawInputs, setRawInputs] = useState<RawBatchScanInput[]>([]);
  const [activeTab, setActiveTab] = useState<EpcBatchTabKey>('UNSCANNED');
  const [selectedScenarioId, setSelectedScenarioId] =
    useState<P8ScanScenarioId>('P8_DEFAULT_MIXED');
  const [simPanelOpen, setSimPanelOpen] = useState(false);
  const [manualEpc, setManualEpc] = useState('');
  const [manualDuplicateFlag, setManualDuplicateFlag] = useState(false);
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [frozenPayload, setFrozenPayload] =
    useState<FrozenRecordPayload | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const sessionIdRef = useRef<string>('');
  const recordSeqRef = useRef(0);

  const activeBatchRevision = activeBatch
    ? getBatchReconciliationRevision(activeBatch)
    : 0;

  // Create dedicated shared scanner session on mount (re-created cleanly if batch revision advances)
  useEffect(() => {
    if (!activeBatch || activeBatch.status !== EpcBatchStatus.RECONCILING) {
      return;
    }

    const session = scanSimulationService.createSession({
      moduleId: 'P8',
      mode: ScannerMode.RFID,
      warehouseId: activeWarehouse.id,
      documentContextId: `${activeBatch.id}-REV${activeBatchRevision}`,
    });
    sessionIdRef.current = session.sessionId;
    setSessionId(session.sessionId);
    setScanState(session.state);
    setRawInputs([]);

    const unsub = scanSimulationService.subscribe((updated, events) => {
      if (updated.sessionId !== session.sessionId) return;
      setScanState(updated.state);
      setRawInputs(
        events.map((evt) => ({
          eventId: evt.scanEventId,
          rawValue: evt.rawValue,
          capturedAt: evt.capturedAt,
          explicitLogicalDuplicate: Boolean(
            evt.metadata?.explicitLogicalDuplicate
          ),
        }))
      );
    });

    return () => {
      unsub();
      setHasPendingScanAttempt(false);
      const current = scanSimulationService.getSession(session.sessionId);
      if (
        current &&
        current.state !== ScanSessionState.STOPPED &&
        current.state !== ScanSessionState.CANCELLED
      ) {
        try {
          scanSimulationService.cancel(session.sessionId);
        } catch {
          // Safe cleanup on unmount
        }
      }
    };
  }, [
    activeBatch?.id,
    activeBatch?.status,
    activeBatchRevision,
    activeWarehouse.id,
    setHasPendingScanAttempt,
  ]);

  // Synchronize pending-scan navigation guard
  useEffect(() => {
    const isPending =
      rawInputs.length > 0 ||
      scanState === ScanSessionState.SCANNING ||
      scanState === ScanSessionState.PAUSED;
    setHasPendingScanAttempt(isPending);
  }, [rawInputs.length, scanState, setHasPendingScanAttempt]);

  const scenarios = useMemo(() => {
    if (!activeBatch) return [];
    return buildP8ScanScenarios(dataset, activeBatch).filter(
      (s) => s.id !== 'P8_QR_VALID' && s.id !== 'P8_QR_INVALID'
    );
  }, [dataset, activeBatch]);

  const evaluated = useMemo(() => {
    if (!activeBatch) return null;
    return evaluateBatchScanSession(
      dataset,
      activeBatch,
      sessionId || 'P8-RFID-INIT',
      BatchScanMethod.RFID,
      rawInputs
    );
  }, [dataset, activeBatch, sessionId, rawInputs]);

  const projected = useMemo(() => {
    if (!activeBatch || !evaluated) return null;
    return calculateBatchScannerProjectedCounters(
      activeBatch,
      evaluated.acceptedTagIds,
      evaluated.invalidObservations.length
    );
  }, [activeBatch, evaluated]);

  if (!activeBatch || activeBatch.status !== EpcBatchStatus.RECONCILING || !evaluated || !projected) {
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

  const injectScenarioEvents = (scenario: P8ScanScenarioDefinition) => {
    if (!sessionIdRef.current || !scenario.available) return;
    const live = scanSimulationService.getSession(sessionIdRef.current);
    if (!live) return;
    if (live.state === ScanSessionState.IDLE) {
      scanSimulationService.start(sessionIdRef.current);
    } else if (live.state === ScanSessionState.PAUSED) {
      scanSimulationService.resume(sessionIdRef.current);
    }
    scenario.events.forEach((evt) => {
      scanSimulationService.injectScanEvent({
        sessionId: sessionIdRef.current,
        rawValue: evt.rawValue,
        metadata: evt.explicitLogicalDuplicate
          ? { explicitLogicalDuplicate: true }
          : undefined,
      });
    });
  };

  const handlePrimaryScanControl = () => {
    if (!sessionIdRef.current) return;
    setRecordError(null);

    if (scanState === ScanSessionState.IDLE) {
      scanSimulationService.start(sessionIdRef.current);
      const selected =
        scenarios.find((s) => s.id === selectedScenarioId && s.available) ??
        scenarios.find((s) => s.available);
      if (selected && rawInputs.length === 0) {
        injectScenarioEvents(selected);
        if (selected.events.length > 0) {
          setActiveTab('VALID');
        }
      }
      return;
    }

    if (scanState === ScanSessionState.SCANNING) {
      scanSimulationService.pause(sessionIdRef.current);
      return;
    }

    if (scanState === ScanSessionState.PAUSED) {
      scanSimulationService.resume(sessionIdRef.current);
    }
  };

  const handleInjectManualEpc = () => {
    const trimmed = manualEpc.trim();
    if (!trimmed || !sessionIdRef.current) return;
    setRecordError(null);

    const live = scanSimulationService.getSession(sessionIdRef.current);
    if (!live) return;
    if (live.state === ScanSessionState.IDLE) {
      scanSimulationService.start(sessionIdRef.current);
    } else if (live.state === ScanSessionState.PAUSED) {
      scanSimulationService.resume(sessionIdRef.current);
    }

    scanSimulationService.injectScanEvent({
      sessionId: sessionIdRef.current,
      rawValue: trimmed,
      metadata: manualDuplicateFlag
        ? { explicitLogicalDuplicate: true }
        : undefined,
    });
    setManualEpc('');
  };

  const handleOpenRecordDialog = () => {
    if (evaluated.sessionObservationCount === 0) return;
    setRecordError(null);

    // Freeze live capture before confirmation (Section XXVIII)
    if (scanState === ScanSessionState.SCANNING && sessionIdRef.current) {
      scanSimulationService.pause(sessionIdRef.current);
    }

    recordSeqRef.current += 1;
    setFrozenPayload({
      recordingRequestId: `REQ-${sessionIdRef.current}-${recordSeqRef.current}`,
      validCandidates: [...evaluated.validCandidates],
      invalidObservations: [...evaluated.invalidObservations],
      sessionSignature: evaluated.sessionSignature,
    });
    setRecordDialogOpen(true);
  };

  const handleConfirmRecord = () => {
    if (!frozenPayload) return;

    const res = recordActiveBatchScan({
      sessionId: sessionIdRef.current,
      recordingRequestId: frozenPayload.recordingRequestId,
      scanMethod: BatchScanMethod.RFID,
      validCandidates: frozenPayload.validCandidates,
      invalidObservations: frozenPayload.invalidObservations,
      reviewedSessionSignature: frozenPayload.sessionSignature,
      expectedReconciliationRevision: activeBatchRevision,
    });

    setRecordDialogOpen(false);

    if (!res.success) {
      // Preserve scanned session evidence for retry on failure (DEMO 17)
      setRecordError(
        res.errorMessage ??
          'Không thể lưu kết quả quét đối soát. Dữ liệu phiên quét vẫn được giữ nguyên.'
      );
      return;
    }

    try {
      const live = scanSimulationService.getSession(sessionIdRef.current);
      if (
        live &&
        live.state !== ScanSessionState.STOPPED &&
        live.state !== ScanSessionState.CANCELLED
      ) {
        scanSimulationService.stop(sessionIdRef.current);
      }
    } catch {
      // Safe stop
    }

    setHasPendingScanAttempt(false);
    onNavigate(P8_ROUTE_PATHS.DETAIL);
  };

  const statusText =
    scanState === ScanSessionState.SCANNING
      ? 'Đang quét...'
      : scanState === ScanSessionState.PAUSED
        ? 'Đã tạm dừng'
        : 'Sẵn sàng quét';

  const sourceNodeId =
    scanState === ScanSessionState.SCANNING
      ? rawInputs.length > 0
        ? '1251:787'
        : '1251:515'
      : scanState === ScanSessionState.PAUSED
        ? activeTab === 'INVALID'
          ? '1251:682'
          : '1251:613'
        : '1251:428';

  return (
    <MobileAppShell
      screenId="P8-RFID-SCANNER"
      sourceNodeId={sourceNodeId}
    >
      <AppHeader
        title={`Đối soát ${activeBatch.documentCode}`}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại Chi tiết Lô EPC"
        sourceReference={sourceNodeId}
      />

      <div className="flex-1 bg-[#F9FAFB] pb-[132px]">
        {/* Section 01 — Progress Panel (shows persisted + projected session delta) */}
        <EpcBatchProgressPanel
          confirmedCount={projected.persistedConfirmedCount}
          expectedCount={projected.expectedCount}
          projectedDelta={projected.sessionNewValidCount}
        />

        {/* Section 02 — Scan Status & Counter Card (1251:428 / 515 / 613 / 787) */}
        <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[14px] space-y-[10px]">
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[13px] font-semibold text-[#364153]">
              Trạng thái quét
            </span>
            <span
              className={`text-[12px] font-semibold ${
                scanState === ScanSessionState.SCANNING
                  ? 'text-[#008236]'
                  : scanState === ScanSessionState.PAUSED
                    ? 'text-[#A65F00]'
                    : 'text-[#6A7282]'
              }`}
            >
              {statusText}
            </span>
          </div>

          <div className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] px-[16px] py-[16px] text-center space-y-[12px]">
            <div>
              <p className="text-[36px] leading-[40px] font-bold text-[#155DFC] tabular-nums">
                {evaluated.sessionObservationCount}
              </p>
              <p className="mt-[4px] text-[13px] font-medium text-[#4A5565]">
                EPC đã quét
              </p>
            </div>

            {scanState === ScanSessionState.IDLE && (
              <button
                type="button"
                onClick={handlePrimaryScanControl}
                className="w-full h-[46px] rounded-[10px] bg-[#00A63E] hover:bg-[#008236] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
              >
                <Radio size={18} aria-hidden="true" />
                <span>Bắt đầu Quét</span>
              </button>
            )}

            {scanState === ScanSessionState.SCANNING && (
              <button
                type="button"
                onClick={handlePrimaryScanControl}
                className="w-full h-[46px] rounded-[10px] bg-[#A65F00] hover:bg-[#894B00] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
              >
                <Pause size={18} aria-hidden="true" />
                <span>Dừng Quét</span>
              </button>
            )}

            {scanState === ScanSessionState.PAUSED && (
              <button
                type="button"
                onClick={handlePrimaryScanControl}
                className="w-full h-[46px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
              >
                <Play size={18} aria-hidden="true" />
                <span>Tiếp tục Quét</span>
              </button>
            )}
          </div>

          {/* Collapsible Compact RFID Scenario Controls (Live-data driven) */}
          <div className="rounded-[10px] border border-[#E5E7EB] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setSimPanelOpen((prev) => !prev)}
              aria-expanded={simPanelOpen}
              className="w-full px-[12px] py-[10px] flex items-center justify-between text-[13px] font-semibold text-[#364153] hover:bg-[#F9FAFB] cursor-pointer"
            >
              <span>Kịch bản mô phỏng RFID</span>
              {simPanelOpen ? (
                <ChevronUp size={16} aria-hidden="true" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" />
              )}
            </button>

            {simPanelOpen && (
              <div className="border-t border-[#E5E7EB] p-[12px] space-y-[10px] bg-[#F9FAFB]">
                <div className="space-y-[6px]">
                  <label
                    htmlFor="p8-rfid-scenario-select"
                    className="block text-[12px] font-medium text-[#4A5565]"
                  >
                    Chọn kịch bản phát thẻ từ dữ liệu thực
                  </label>
                  <select
                    id="p8-rfid-scenario-select"
                    value={selectedScenarioId}
                    onChange={(e) =>
                      setSelectedScenarioId(e.target.value as P8ScanScenarioId)
                    }
                    className="w-full h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828]"
                  >
                    {scenarios.map((s) => (
                      <option key={s.id} value={s.id} disabled={!s.available}>
                        {s.label} ({s.events.length} lượt)
                        {!s.available ? ' — Không khả dụng' : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const target = scenarios.find(
                        (s) => s.id === selectedScenarioId
                      );
                      if (target && target.available) {
                        injectScenarioEvents(target);
                        setActiveTab(
                          evaluated.invalidObservations.length > 0 &&
                            target.id.includes('OPERATIONAL')
                            ? 'INVALID'
                            : 'VALID'
                        );
                      }
                    }}
                    className="w-full h-[38px] rounded-[8px] bg-[#155DFC] text-white text-[13px] font-semibold cursor-pointer"
                  >
                    Phát tín hiệu RFID theo kịch bản
                  </button>
                </div>

                <div className="pt-[8px] border-t border-[#E5E7EB] space-y-[8px]">
                  <label
                    htmlFor="p8-manual-rfid-input"
                    className="block text-[12px] font-medium text-[#4A5565]"
                  >
                    Nhập mã EPC mô phỏng thủ công
                  </label>
                  <div className="flex items-center gap-[8px]">
                    <input
                      id="p8-manual-rfid-input"
                      type="text"
                      value={manualEpc}
                      onChange={(e) => setManualEpc(e.target.value)}
                      placeholder="VD: EPC-B01-0001"
                      className="flex-1 h-[38px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] text-[#101828]"
                    />
                    <button
                      type="button"
                      onClick={handleInjectManualEpc}
                      className="h-[38px] px-[12px] rounded-[8px] bg-[#101828] text-white text-[13px] font-semibold flex items-center gap-[4px] cursor-pointer"
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>Quét</span>
                    </button>
                  </div>
                  <label className="flex items-center gap-[8px] text-[12px] text-[#4A5565] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={manualDuplicateFlag}
                      onChange={(e) => setManualDuplicateFlag(e.target.checked)}
                    />
                    <span>Đánh dấu lượt quét trùng phiên có chủ đích</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Inline recording error alert (e.g. persistence failure — session preserved) */}
        {recordError && (
          <div className="px-[16px] pt-[12px]">
            <div
              role="alert"
              className="rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] px-[12px] py-[10px] flex items-start gap-[8px] text-[13px] text-[#C10007]"
            >
              <AlertCircle size={16} className="shrink-0 mt-[2px]" aria-hidden="true" />
              <span className="flex-1">{recordError}</span>
              <button
                type="button"
                onClick={() => setRecordError(null)}
                aria-label="Đóng thông báo lỗi"
                className="cursor-pointer"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Section 03 — Live Session EPC Classification Tabs */}
        <section className="mt-[10px] bg-white border-t border-b border-[#E5E7EB]">
          <div className="px-[16px] pt-[14px] pb-[6px]">
            <h3 className="text-[15px] font-bold text-[#101828]">
              Danh sách EPC
            </h3>
          </div>

          <EpcBatchResultTabs
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            unscannedCount={projected.pendingUnscannedCount}
            validCount={evaluated.validCandidates.length}
            invalidCount={evaluated.invalidObservations.length}
          />

          <div className="bg-[#F9FAFB] px-[16px] py-[14px] space-y-[10px]">
            {activeTab === 'UNSCANNED' && (
              <>
                {projected.pendingUnscannedMemberships.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[24px] px-[16px] text-center text-[13px] font-medium text-[#008236]">
                    Đã quét đủ toàn bộ EPC dự kiến của lô.
                  </div>
                ) : (
                  projected.pendingUnscannedMemberships.map((member) => (
                    <EpcBatchTagCard
                      key={member.tagId}
                      variant="UNSCANNED"
                      epcCode={member.canonicalEpcCode}
                      receiptState={member.receiptState}
                    />
                  ))
                )}
              </>
            )}

            {activeTab === 'VALID' && (
              <>
                {evaluated.validCandidates.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[24px] px-[16px] text-center text-[13px] text-[#6A7282]">
                    Chưa có EPC hợp lệ trong phiên quét này.
                  </div>
                ) : (
                  evaluated.validCandidates.map((cand) => (
                    <EpcBatchTagCard
                      key={cand.candidateId}
                      variant="VALID_SCANNING"
                      epcCode={cand.canonicalEpcCode}
                      previousReceiptState={cand.previousReceiptState}
                    />
                  ))
                )}
              </>
            )}

            {activeTab === 'INVALID' && (
              <>
                {evaluated.invalidObservations.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[24px] px-[16px] text-center text-[13px] text-[#6A7282]">
                    Không phát hiện EPC lỗi trong phiên quét này.
                  </div>
                ) : (
                  evaluated.invalidObservations.map((obs) => (
                    <EpcBatchTagCard
                      key={obs.observationId}
                      variant="INVALID_SCANNING"
                      epcCode={obs.canonicalEpcCode}
                      reason={obs.reason}
                    />
                  ))
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Section 04 — Sticky Recording Footer */}
      <footer className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] px-[16px] py-[12px] space-y-[8px]">
        <button
          type="button"
          disabled={evaluated.sessionObservationCount === 0}
          onClick={handleOpenRecordDialog}
          className={`w-full h-[48px] rounded-[10px] text-[15px] font-semibold transition-colors tabular-nums ${
            evaluated.sessionObservationCount > 0
              ? 'bg-[#030213] hover:bg-[#1E2939] text-white cursor-pointer'
              : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
          }`}
        >
          Ghi nhận ({evaluated.sessionObservationCount} EPC)
        </button>

        <button
          type="button"
          onClick={onBack}
          className="w-full h-[46px] rounded-[10px] bg-white border border-[#D1D5DC] hover:bg-[#F9FAFB] text-[#364153] text-[14px] font-semibold transition-colors cursor-pointer"
        >
          Hủy
        </button>
      </footer>

      {/* Recording Confirmation Dialog (Source 1251:882) */}
      <EpcBatchRecordDialog
        open={recordDialogOpen && frozenPayload !== null}
        totalCount={
          (frozenPayload?.validCandidates.length ?? 0) +
          (frozenPayload?.invalidObservations.length ?? 0)
        }
        validCount={frozenPayload?.validCandidates.length ?? 0}
        invalidCount={frozenPayload?.invalidObservations.length ?? 0}
        onConfirm={handleConfirmRecord}
        onCancel={() => setRecordDialogOpen(false)}
      />
    </MobileAppShell>
  );
};
