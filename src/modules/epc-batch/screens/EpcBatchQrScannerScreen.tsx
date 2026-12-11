import { AlertCircle, Plus, QrCode, X } from 'lucide-react';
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
import {
  EpcBatchResultTabs,
  EpcBatchTabKey,
} from '../components/EpcBatchResultTabs';
import { EpcBatchTagCard } from '../components/EpcBatchTagCard';
import { P8_ROUTE_PATHS } from '../p8Routes';
import { calculateBatchScannerProjectedCounters } from '../services/batchCounterCalculator';
import { buildP8ScanScenarios } from '../services/batchFixtureProvider';
import {
  evaluateBatchScanSession,
  RawBatchScanInput,
  SessionInvalidTagObservation,
  SessionValidTagCandidate,
} from '../services/batchTagEligibilityPolicy';
import { useEpcBatch } from '../state/EpcBatchContext';

interface FrozenQrRecordPayload {
  recordingRequestId: string;
  validCandidates: SessionValidTagCandidate[];
  invalidObservations: SessionInvalidTagObservation[];
  sessionSignature: string;
}

/**
 * P8 QR Code EPC Scanner Screen — Source 1251:350.
 * - Uses shared ScanSimulationService (ScannerMode.QR, moduleId: 'P8').
 * - Reuses the exact same P8 tag eligibility policy and Ghi nhận confirmation boundary as RFID.
 * - Strictly isolated from P3/P5 location QR validators and never auto-records on single scan.
 */
export const EpcBatchQrScannerScreen: React.FC<ModuleRouteRendererProps> = ({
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
  const [rawInputs, setRawInputs] = useState<RawBatchScanInput[]>([]);
  const [activeTab, setActiveTab] = useState<EpcBatchTabKey>('VALID');
  const [manualQrCode, setManualQrCode] = useState('');
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [frozenPayload, setFrozenPayload] =
    useState<FrozenQrRecordPayload | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const sessionIdRef = useRef<string>('');
  const recordSeqRef = useRef(0);

  const activeBatchRevision = activeBatch
    ? getBatchReconciliationRevision(activeBatch)
    : 0;

  useEffect(() => {
    if (!activeBatch || activeBatch.status !== EpcBatchStatus.RECONCILING) {
      return;
    }

    const session = scanSimulationService.createSession({
      moduleId: 'P8',
      mode: ScannerMode.QR,
      warehouseId: activeWarehouse.id,
      documentContextId: `${activeBatch.id}-REV${activeBatchRevision}`,
    });
    sessionIdRef.current = session.sessionId;
    setSessionId(session.sessionId);
    scanSimulationService.start(session.sessionId);
    setRawInputs([]);

    const unsub = scanSimulationService.subscribe((updated, events) => {
      if (updated.sessionId !== session.sessionId) return;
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
      const live = scanSimulationService.getSession(session.sessionId);
      if (
        live &&
        live.state !== ScanSessionState.STOPPED &&
        live.state !== ScanSessionState.CANCELLED
      ) {
        try {
          scanSimulationService.cancel(session.sessionId);
        } catch {
          // Safe unmount cleanup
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

  useEffect(() => {
    setHasPendingScanAttempt(rawInputs.length > 0);
  }, [rawInputs.length, setHasPendingScanAttempt]);

  const evaluated = useMemo(() => {
    if (!activeBatch) return null;
    return evaluateBatchScanSession(
      dataset,
      activeBatch,
      sessionId || 'P8-QR-INIT',
      BatchScanMethod.QR,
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

  const qrQuickScenarios = useMemo(() => {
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
    return all.filter((s) => wantedIds.has(s.id) && s.available);
  }, [dataset, activeBatch]);

  if (!activeBatch || activeBatch.status !== EpcBatchStatus.RECONCILING || !evaluated || !projected) {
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

  const injectQrCode = (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed || !sessionIdRef.current) return;
    setRecordError(null);

    const live = scanSimulationService.getSession(sessionIdRef.current);
    if (!live) return;
    if (live.state === ScanSessionState.PAUSED) {
      scanSimulationService.resume(sessionIdRef.current);
    } else if (live.state === ScanSessionState.IDLE) {
      scanSimulationService.start(sessionIdRef.current);
    }

    scanSimulationService.injectScanEvent({
      sessionId: sessionIdRef.current,
      rawValue: trimmed,
    });
  };

  const handleOpenRecordDialog = () => {
    if (evaluated.sessionObservationCount === 0) return;
    setRecordError(null);

    const live = scanSimulationService.getSession(sessionIdRef.current);
    if (live && live.state === ScanSessionState.SCANNING) {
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
      scanMethod: BatchScanMethod.QR,
      validCandidates: frozenPayload.validCandidates,
      invalidObservations: frozenPayload.invalidObservations,
      reviewedSessionSignature: frozenPayload.sessionSignature,
      expectedReconciliationRevision: activeBatchRevision,
    });

    setRecordDialogOpen(false);

    if (!res.success) {
      setRecordError(
        res.errorMessage ??
          'Không thể lưu kết quả quét QR. Các EPC đã quét vẫn được giữ nguyên.'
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

  return (
    <MobileAppShell screenId="P8-QR-SCANNER" sourceNodeId="1251:350">
      <AppHeader
        title="Quét QR EPC"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại Chi tiết Lô EPC"
        sourceReference="1251:350"
      />

      <div className="flex-1 bg-[#F9FAFB] pb-[132px]">
        {/* Section 01 — Status Header */}
        <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[12px] flex items-center justify-between gap-[8px]">
          <span className="text-[13px] font-semibold text-[#364153]">
            Trạng thái quét
          </span>
          <span className="text-[12px] font-semibold text-[#008236] tabular-nums">
            {evaluated.sessionObservationCount > 0
              ? `Đã quét ${evaluated.sessionObservationCount} mã QR`
              : 'Sẵn sàng quét'}
          </span>
        </section>

        {/* Section 02 — Camera Viewfinder (Source 1251:350) */}
        <section className="bg-[#E5E7EB] px-[16px] py-[20px] flex flex-col items-center">
          <div className="relative w-full max-w-[304px] aspect-square rounded-[14px] bg-[#1E2939] border-2 border-[#00BA98] flex flex-col items-center justify-center p-[20px] text-center shadow-inner">
            {/* Viewfinder corner guides */}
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

            <QrCode
              size={52}
              className="text-white/80"
              aria-hidden="true"
            />
            <p className="mt-[14px] text-[14px] font-medium text-white">
              Hướng camera vào QR code EPC
            </p>
            <p className="mt-[4px] text-[12px] text-white/65">
              {activeBatch.documentCode} • Quét từng mã QR để đối soát
            </p>
          </div>
        </section>

        {/* Section 03 — Live-Data QR Simulation Controls */}
        <section className="bg-white border-b border-[#E5E7EB] px-[16px] py-[14px] space-y-[10px]">
          <p className="text-[12px] font-semibold text-[#4A5565]">
            Mô phỏng quét QR EPC
          </p>
          <div className="flex flex-wrap gap-[8px]">
            {qrQuickScenarios.map((scenario) => (
              <button
                key={scenario.id}
                type="button"
                onClick={() => {
                  const first = scenario.events[0];
                  if (first) {
                    injectQrCode(first.rawValue);
                    setActiveTab(
                      scenario.id === 'P8_QR_INVALID' ||
                        scenario.id === 'P8_UNKNOWN_EPC' ||
                        scenario.id === 'P8_OPERATIONAL_CANCELLED'
                        ? 'INVALID'
                        : 'VALID'
                    );
                  }
                }}
                className="h-[34px] px-[10px] rounded-[8px] border border-[#D1D5DC] bg-[#F9FAFB] hover:bg-[#EFF6FF] hover:border-[#155DFC] text-[12px] font-medium text-[#101828] transition-colors cursor-pointer"
              >
                {scenario.label}
              </button>
            ))}
          </div>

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
                aria-label="Đóng lỗi"
                className="cursor-pointer"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Section 04 — Session EPC Classification Tabs */}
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
                    Chưa có EPC hợp lệ từ QR trong phiên này.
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
                    Không có mã QR lỗi trong phiên này.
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

      {/* Section 05 — Sticky Footer */}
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

      {/* Shared Recording Confirmation Dialog (Source 1251:882) */}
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
