/**
 * Phase 06 & Phase 07 R2.0 — P10: Quét EPC (Nhận hàng) — RFID Scan Screen
 * Figma V2 Node: 1710:907 + Legacy Notice 1626:14 reconciliation:
 * - Strictly OMITS Radar lookup button in the raw scan capture screen (Notice 1626:14).
 * - Uses shared ScanSimulationService (ScannerMode.RFID, moduleId: 'P10').
 * - Supports Bắt đầu Quét, Dừng Quét, Tiếp tục Quét, real-time 3-tab preview
 *   (Hợp lệ / Không hợp lệ / Cần xử lý (Mất)), inline deletion of invalid tags before
 *   Ghi nhận, and durable LOST -> ACTIVE Auto-Fix commit at Ghi nhận.
 */

import { AlertTriangle, Pause, Play, Plus, Radio, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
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

  const handleRemoveRawEpc = (canonicalToRemove: string) => {
    setRecordError(null);
    setRawCaptured((prev) =>
      prev.filter((c) => normalizeCanonicalP10Epc(c) !== canonicalToRemove)
    );
  };

  const validCount = liveEval?.newAcceptedCandidates.length ?? 0;
  const invalidCount = liveEval?.newInvalidObservations.length ?? 0;
  const lostCount = liveEval?.lostAutoFixCandidates.length ?? 0;
  const hasBlockingInvalids = invalidCount > 0;
  const canRecord =
    uniqueCapturedList.length > 0 && !hasBlockingInvalids && Boolean(liveEval);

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
      setActiveTab('INVALID');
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

        {/* Real-Time Classification Preview Tabs (Notice 1626:14 compliant — no Radar shortcut) */}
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
                    onClick={() => setActiveTab(t.id)}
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

          {uniqueCapturedList.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[#D1D5DC] bg-white p-[20px] text-center text-[13px] text-[#6A7282]">
              Nhấn “Bắt đầu Quét” để thu nhận các thẻ EPC trong vùng đọc.
            </div>
          ) : activeTab === 'VALID' ? (
            <div className="space-y-[8px]">
              {(liveEval?.newAcceptedCandidates ?? []).length === 0 ? (
                <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[16px] text-center text-[12px] text-[#6A7282]">
                  Không có thẻ hợp lệ mới trong phiên quét này.
                </div>
              ) : (
                liveEval!.newAcceptedCandidates.map((cand, idx) => {
                  const meta = resolveRawScanDisplayMetadata(
                    dataset,
                    cand.canonicalEpcCode
                  );
                  return (
                    <div
                      key={cand.candidateId}
                      className="rounded-[10px] border border-[#B9F8CF] bg-white px-[12px] py-[10px] flex items-center gap-[10px]"
                    >
                      <span className="w-[30px] h-[24px] rounded-[6px] bg-[#F0FDF4] text-[#008236] text-[11px] font-semibold flex items-center justify-center shrink-0">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-[#101828] truncate">
                          {cand.canonicalEpcCode}
                        </p>
                        <p className="text-[11px] text-[#6A7282] truncate">
                          {meta.subtitle}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : activeTab === 'INVALID' ? (
            <div className="space-y-[8px]">
              {(liveEval?.newInvalidObservations ?? []).length === 0 ? (
                <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[16px] text-center text-[12px] text-[#6A7282]">
                  Không có EPC không hợp lệ trong phiên quét này.
                </div>
              ) : (
                liveEval!.newInvalidObservations.map((obs) => (
                  <div
                    key={obs.observationId}
                    className="rounded-[10px] border border-[#FFC9C9] bg-white px-[12px] py-[10px] flex items-start justify-between gap-[8px]"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[#101828] truncate">
                        {obs.canonicalEpcCode}
                      </p>
                      <p className="text-[11px] font-medium text-[#E7000B]">
                        Lý do: {obs.reason}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveRawEpc(obs.canonicalEpcCode)}
                      aria-label={`Xóa EPC lỗi ${obs.canonicalEpcCode}`}
                      className="p-[6px] rounded-[8px] border border-[#FFC9C9] text-[#E7000B] hover:bg-[#FEF2F2] cursor-pointer shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="space-y-[8px]" data-source-node="FRS_DERIVED_UI">
              {(liveEval?.lostAutoFixCandidates ?? []).length === 0 ? (
                <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-[16px] text-center text-[12px] text-[#6A7282]">
                  Không có EPC Mất cần tự động xử lý.
                </div>
              ) : (
                liveEval!.lostAutoFixCandidates.map((cand) => (
                  <div
                    key={cand.epcId}
                    className="rounded-[10px] border border-[#FFD6A7] bg-[#FFF7ED] px-[12px] py-[10px] flex items-start justify-between gap-[8px]"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[#101828] truncate">
                        {cand.canonicalEpcCode}
                      </p>
                      <p className="text-[11px] font-medium text-[#CA3500]">
                        Đang ở trạng thái Mất — sẽ tự động khôi phục về Active (ACTIVE_RFID) khi nhấn Ghi nhận.
                      </p>
                    </div>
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

      {/* Sticky Footer: Hủy + Ghi nhận */}
      <footer className="sticky bottom-0 left-0 right-0 bg-white border-t border-[#E5E7EB] p-[12px] px-[16px] grid grid-cols-5 gap-[10px]">
        <button
          type="button"
          onClick={handleCancelScan}
          className="col-span-2 min-h-[42px] rounded-[8px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] text-[14px] font-medium text-[#364153] cursor-pointer"
        >
          Hủy
        </button>
        <button
          type="button"
          disabled={!canRecord}
          onClick={handleRecordCapture}
          className={`col-span-3 min-h-[42px] rounded-[8px] text-[14px] font-semibold whitespace-nowrap ${
            canRecord
              ? 'bg-[#030213] hover:bg-[#1E1E2E] text-white cursor-pointer'
              : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
          }`}
        >
          Ghi nhận ({validCount} hợp lệ)
        </button>
      </footer>
    </MobileAppShell>
  );
};
