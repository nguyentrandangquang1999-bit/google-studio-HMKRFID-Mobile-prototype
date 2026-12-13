import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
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
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { ScanSessionState } from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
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
  BatchRealtimeScannerController,
  BatchRealtimeScannerState,
} from '../services/batchRealtimeScannerController';
import { useEpcBatch } from '../state/EpcBatchContext';

const INITIAL_SCANNER_STATE: BatchRealtimeScannerState = {
  sessionId: '',
  scanState: ScanSessionState.IDLE,
  confirmedValidResults: [],
  uncommittedInvalidObservations: [],
  failedPendingEvents: [],
  coalescedDuplicateCount: 0,
  pausedDueToError: null,
  finalized: false,
};

/**
 * P8 Bulk RFID Reconciliation Scanner Screen — Sources 1251:428 (Idle),
 * 1251:515 (Active Scanning), 1251:613 / 1251:682 (Paused + Valid/Invalid Tabs),
 * 1251:787 (Resumed), 1251:882 (Record Confirmation).
 *
 * Phase 07 R2.1 (R21-F02):
 * - Driven by `BatchRealtimeScannerController` wired directly to `scanSimulationService`
 *   and `confirmBatchTagRealtime` so valid tags transition durably to `RECEIPT_CONFIRMED`
 *   event-by-event during live scanning.
 * - `Ghi nhận` finalizes uncommitted invalid observations idempotently without duplicating
 *   already-confirmed valid tags or audit events.
 * - `Hủy` preserves all durably confirmed tags and discards only uncommitted captures.
 * - Storage failure immediately pauses scanning without falsely showing the failed tag as received.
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
  const [activeTab, setActiveTab] = useState<EpcBatchTabKey>('UNSCANNED');
  const [selectedScenarioId, setSelectedScenarioId] =
    useState<P8ScanScenarioId>('P8_DEFAULT_MIXED');
  const [simPanelOpen, setSimPanelOpen] = useState(false);
  const [manualEpc, setManualEpc] = useState('');
  const [manualDuplicateFlag, setManualDuplicateFlag] = useState(false);
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);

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

  const scenarios = useMemo(() => {
    if (!activeBatch) return [];
    return buildP8ScanScenarios(dataset, activeBatch).filter(
      (s) => s.id !== 'P8_QR_VALID' && s.id !== 'P8_QR_INVALID'
    );
  }, [dataset, activeBatch]);

  // Valid tags are ALREADY durably confirmed in `activeBatch`, so projected delta is 0.
  const projected = useMemo(() => {
    if (!activeBatch) return null;
    return calculateBatchScannerProjectedCounters(
      activeBatch,
      new Set<string>(),
      scannerState.uncommittedInvalidObservations.length
    );
  }, [activeBatch, scannerState.uncommittedInvalidObservations.length]);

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

  const injectScenarioEvents = (scenario: P8ScanScenarioDefinition) => {
    const controller = controllerRef.current;
    if (!controller || !scenario.available) return;
    setRecordError(null);
    controller.clearError();
    controller.start();
    scenario.events.forEach((evt) => {
      controller.injectScan(evt.rawValue, Boolean(evt.explicitLogicalDuplicate));
    });
  };

  const handlePrimaryScanControl = () => {
    const controller = controllerRef.current;
    if (!controller) return;
    setRecordError(null);

    if (scannerState.scanState === ScanSessionState.IDLE) {
      controller.start();
      const selected =
        scenarios.find((s) => s.id === selectedScenarioId && s.available) ??
        scenarios.find((s) => s.available);
      if (selected && sessionObservationCount === 0) {
        injectScenarioEvents(selected);
        if (selected.events.length > 0) {
          setActiveTab('VALID');
        }
      }
      return;
    }

    if (scannerState.scanState === ScanSessionState.SCANNING) {
      controller.pause();
      return;
    }

    if (scannerState.scanState === ScanSessionState.PAUSED) {
      controller.resume();
    }
  };

  const handleInjectManualEpc = () => {
    const trimmed = manualEpc.trim();
    const controller = controllerRef.current;
    if (!trimmed || !controller) return;
    setRecordError(null);
    controller.clearError();
    controller.injectScan(trimmed, manualDuplicateFlag);
    setManualEpc('');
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
    controllerRef.current?.cancelSession();
    setHasPendingScanAttempt(false);
    onBack();
  };

  const statusText =
    scannerState.scanState === ScanSessionState.SCANNING
      ? 'Đang quét...'
      : scannerState.scanState === ScanSessionState.PAUSED
        ? 'Đã tạm dừng'
        : 'Sẵn sàng quét';

  const sourceNodeId =
    scannerState.scanState === ScanSessionState.SCANNING
      ? sessionObservationCount > 0
        ? '1251:787'
        : '1251:515'
      : scannerState.scanState === ScanSessionState.PAUSED
        ? activeTab === 'INVALID'
          ? '1251:682'
          : '1251:613'
        : '1251:428';

  const displayError = recordError ?? scannerState.pausedDueToError;

  return (
    <MobileAppShell screenId="P8-RFID-SCANNER" sourceNodeId={sourceNodeId}>
      <AppHeader
        title={`Đối soát ${activeBatch.documentCode}`}
        variant="submenu"
        onBack={handleCancelScanner}
        backAriaLabel="Quay lại Chi tiết Lô EPC"
        sourceReference={sourceNodeId}
      />

      <div className="flex-1 bg-[#F9FAFB] pb-[132px]">
        {/* Section 01 — Progress Panel (live durable persisted count updated in real time) */}
        <EpcBatchProgressPanel
          confirmedCount={projected.persistedConfirmedCount}
          expectedCount={projected.expectedCount}
          projectedDelta={0}
        />

        {/* Section 02 — Scan Status & Counter Card (1251:428 / 515 / 613 / 787) */}
        <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[14px] space-y-[10px]">
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[13px] font-semibold text-[#364153]">
              Trạng thái quét
            </span>
            <span
              className={`text-[12px] font-semibold ${
                scannerState.scanState === ScanSessionState.SCANNING
                  ? 'text-[#008236]'
                  : scannerState.scanState === ScanSessionState.PAUSED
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
                {sessionObservationCount}
              </p>
              <p className="mt-[4px] text-[13px] font-medium text-[#4A5565]">
                EPC đã quét (xác nhận trực tiếp:{' '}
                <span className="font-semibold text-[#008236]">
                  {scannerState.confirmedValidResults.length}
                </span>
                )
              </p>
            </div>

            {scannerState.scanState === ScanSessionState.IDLE && (
              <button
                type="button"
                onClick={handlePrimaryScanControl}
                className="w-full h-[46px] rounded-[10px] bg-[#00A63E] hover:bg-[#008236] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
              >
                <Radio size={18} aria-hidden="true" />
                <span>Bắt đầu Quét</span>
              </button>
            )}

            {scannerState.scanState === ScanSessionState.SCANNING && (
              <button
                type="button"
                onClick={handlePrimaryScanControl}
                className="w-full h-[46px] rounded-[10px] bg-[#A65F00] hover:bg-[#894B00] text-white text-[15px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
              >
                <Pause size={18} aria-hidden="true" />
                <span>Dừng Quét</span>
              </button>
            )}

            {scannerState.scanState === ScanSessionState.PAUSED && (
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
                          target.id.includes('OPERATIONAL') ? 'INVALID' : 'VALID'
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

        {/* Inline error alert (e.g. real-time persistence failure — scanner paused, failed tag not shown as received) */}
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
                    Thử lưu lại ({scannerState.failedPendingEvents.length} thẻ)
                  </span>
                </button>
              )}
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
            validCount={scannerState.confirmedValidResults.length}
            invalidCount={scannerState.uncommittedInvalidObservations.length}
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
                {scannerState.confirmedValidResults.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[24px] px-[16px] text-center text-[13px] text-[#6A7282]">
                    Chưa có EPC hợp lệ trong phiên quét này.
                  </div>
                ) : (
                  scannerState.confirmedValidResults.map((rec) => (
                    <EpcBatchTagCard
                      key={rec.recordId}
                      variant="VALID_SCANNING"
                      epcCode={rec.canonicalEpcCode}
                      previousReceiptState={rec.previousReceiptState}
                    />
                  ))
                )}
              </>
            )}

            {activeTab === 'INVALID' && (
              <>
                {scannerState.uncommittedInvalidObservations.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[24px] px-[16px] text-center text-[13px] text-[#6A7282]">
                    Không phát hiện EPC lỗi trong phiên quét này.
                  </div>
                ) : (
                  scannerState.uncommittedInvalidObservations.map((obs) => (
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
          disabled={sessionObservationCount === 0}
          onClick={handleOpenRecordDialog}
          className={`w-full h-[48px] rounded-[10px] text-[15px] font-semibold transition-colors tabular-nums ${
            sessionObservationCount > 0
              ? 'bg-[#030213] hover:bg-[#1E2939] text-white cursor-pointer'
              : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
          }`}
        >
          Ghi nhận ({sessionObservationCount} EPC)
        </button>

        <button
          type="button"
          onClick={handleCancelScanner}
          className="w-full h-[46px] rounded-[10px] bg-white border border-[#D1D5DC] hover:bg-[#F9FAFB] text-[#364153] text-[14px] font-semibold transition-colors cursor-pointer"
        >
          {scannerState.confirmedValidResults.length > 0
            ? 'Đóng (giữ nguyên EPC đã xác nhận)'
            : 'Hủy'}
        </button>
      </footer>

      {/* Recording Confirmation Dialog (Source 1251:882) */}
      <EpcBatchRecordDialog
        open={recordDialogOpen}
        totalCount={sessionObservationCount}
        validCount={scannerState.confirmedValidResults.length}
        invalidCount={scannerState.uncommittedInvalidObservations.length}
        onConfirm={handleConfirmRecord}
        onCancel={() => setRecordDialogOpen(false)}
      />
    </MobileAppShell>
  );
};
