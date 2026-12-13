import {
  AlertCircle,
  CheckCircle2,
  Plus,
  QrCode,
  RotateCcw,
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
  BatchScanMethod,
  EpcBatchStatus,
  getBatchReconciliationRevision,
} from '../../../domain/models/epcBatch';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { ScanSessionState } from '../../../services/scanner/scannerContracts';
import { scanSimulationService } from '../../../services/scanner/scanSimulationService';
import {
  buildBulkSelectionSignature,
  computeSelectAllState,
  countSelectedVisibleIds,
  filterEpcRowsWithSequence,
  findSiblingTabEpcMatch,
  toggleSelectAllVisibleIds,
  toggleSingleEpcSelection,
} from '../../../services/utils/epcListUtils';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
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
  BatchRealtimeScannerController,
  BatchRealtimeScannerState,
} from '../services/batchRealtimeScannerController';
import {
  BatchTagRevocationEligibility,
  evaluateBatchTagRevocationEligibility,
} from '../services/batchReconciliationService';
import { useEpcBatch } from '../state/EpcBatchContext';

const INITIAL_QR_SCANNER_STATE: BatchRealtimeScannerState = {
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
 * P8 QR Code EPC Scanner Screen — Source 1251:350.
 *
 * Phase 07 R2.1 (R21-F02) + Phase 07 R2.2 (HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0):
 * - Preserves real-time durable tag confirmation via BatchRealtimeScannerController.
 * - Adds unified EPC Search Bar, #01 sequence numbers preserved during search, Copy EPC on every row.
 * - Adds 3-state Search-Scoped Checkbox / Select All & Bulk Delete Confirmation for uncommitted invalid observations.
 */
export const EpcBatchQrScannerScreen: React.FC<ModuleRouteRendererProps> = ({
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
    INITIAL_QR_SCANNER_STATE
  );
  const [activeTab, setActiveTab] = useState<EpcBatchTabKey>('VALID');
  const [manualQrCode, setManualQrCode] = useState('');
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);

  // Global EPC List UX states (HUMAN_BA_UX_OVERRIDE) — strictly read-only search, isolated from QR reconciliation capture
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
  const [selectedInvalidObsIds, setSelectedInvalidObsIds] = useState<Set<string>>(
    () => new Set()
  );
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [selectedValidTagIds, setSelectedValidTagIds] = useState<Set<string>>(
    () => new Set()
  );
  const [validBulkRemoveConfirmOpen, setValidBulkRemoveConfirmOpen] =
    useState(false);
  const [clearedInvalidBanner, setClearedInvalidBanner] = useState(false);
  const { toast, showFeedback } = useEpcFeedbackToast();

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
      scanMethod: BatchScanMethod.QR,
      expectedReconciliationRevision: activeBatchRevision,
      actor: actorRef.current,
      autoStart: true,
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
    setHasPendingScanAttempt(
      scannerState.uncommittedInvalidObservations.length > 0 ||
        scannerState.failedPendingEvents.length > 0
    );
  }, [
    scannerState.uncommittedInvalidObservations.length,
    scannerState.failedPendingEvents.length,
    setHasPendingScanAttempt,
  ]);

  useEffect(() => {
    if (
      scannerState.uncommittedInvalidObservations.length > 0 &&
      clearedInvalidBanner
    ) {
      setClearedInvalidBanner(false);
    }
  }, [
    scannerState.uncommittedInvalidObservations.length,
    clearedInvalidBanner,
  ]);

  const projected = useMemo(() => {
    if (!activeBatch) return null;
    return calculateBatchScannerProjectedCounters(
      activeBatch,
      new Set<string>(),
      scannerState.uncommittedInvalidObservations.length
    );
  }, [activeBatch, scannerState.uncommittedInvalidObservations.length]);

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

  const filteredUnscannedRows = useMemo(
    () =>
      filterEpcRowsWithSequence(
        projected?.pendingUnscannedMemberships ?? [],
        (m) => m.canonicalEpcCode,
        searchQuery,
        searchMode
      ),
    [projected?.pendingUnscannedMemberships, searchQuery, searchMode]
  );

  const filteredValidRows = useMemo(
    () =>
      filterEpcRowsWithSequence(
        scannerState.confirmedValidResults,
        (rec) => rec.canonicalEpcCode,
        searchQuery,
        searchMode
      ),
    [scannerState.confirmedValidResults, searchQuery, searchMode]
  );

  const filteredInvalidRows = useMemo(
    () =>
      filterEpcRowsWithSequence(
        scannerState.uncommittedInvalidObservations,
        (obs) => obs.canonicalEpcCode,
        searchQuery,
        searchMode
      ),
    [scannerState.uncommittedInvalidObservations, searchQuery, searchMode]
  );

  const qrCandidates = useMemo(() => {
    const all = [
      ...(projected?.pendingUnscannedMemberships ?? []).map(
        (m) => m.canonicalEpcCode
      ),
      ...scannerState.confirmedValidResults.map((r) => r.canonicalEpcCode),
      ...scannerState.uncommittedInvalidObservations.map(
        (o) => o.canonicalEpcCode
      ),
    ];
    return Array.from(new Set(all));
  }, [
    projected?.pendingUnscannedMemberships,
    scannerState.confirmedValidResults,
    scannerState.uncommittedInvalidObservations,
  ]);

  const siblingTabMatch = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const allTabs: {
      tabId: EpcBatchTabKey;
      tabLabel: string;
      epcCodes: string[];
    }[] = [
      {
        tabId: 'UNSCANNED',
        tabLabel: 'Chưa quét',
        epcCodes: (projected?.pendingUnscannedMemberships ?? []).map(
          (m) => m.canonicalEpcCode
        ),
      },
      {
        tabId: 'VALID',
        tabLabel: 'Hợp lệ',
        epcCodes: scannerState.confirmedValidResults.map(
          (r) => r.canonicalEpcCode
        ),
      },
      {
        tabId: 'INVALID',
        tabLabel: 'Không hợp lệ',
        epcCodes: scannerState.uncommittedInvalidObservations.map(
          (o) => o.canonicalEpcCode
        ),
      },
    ];
    return findSiblingTabEpcMatch(
      searchQuery,
      allTabs.filter((t) => t.tabId !== activeTab)
    );
  }, [
    searchQuery,
    activeTab,
    projected?.pendingUnscannedMemberships,
    scannerState.confirmedValidResults,
    scannerState.uncommittedInvalidObservations,
  ]);

  const visibleInvalidObsIds = useMemo(
    () => filteredInvalidRows.map((row) => row.item.observationId),
    [filteredInvalidRows]
  );

  const selectAllState = useMemo(
    () => computeSelectAllState(visibleInvalidObsIds, selectedInvalidObsIds),
    [visibleInvalidObsIds, selectedInvalidObsIds]
  );

  const selectedVisibleInvalidCount = useMemo(
    () => countSelectedVisibleIds(visibleInvalidObsIds, selectedInvalidObsIds),
    [visibleInvalidObsIds, selectedInvalidObsIds]
  );

  const validEligibilityByTagId = useMemo(() => {
    const map = new Map<string, BatchTagRevocationEligibility>();
    if (!activeBatch) return map;
    for (const rec of scannerState.confirmedValidResults) {
      map.set(
        rec.tagId,
        evaluateBatchTagRevocationEligibility(dataset, activeBatch, rec.tagId)
      );
    }
    return map;
  }, [dataset, activeBatch, scannerState.confirmedValidResults]);

  const visibleEligibleValidTagIds = useMemo(
    () =>
      filteredValidRows
        .filter((row) => validEligibilityByTagId.get(row.item.tagId)?.eligible)
        .map((row) => row.item.tagId),
    [filteredValidRows, validEligibilityByTagId]
  );

  const lockedVisibleValidCount =
    filteredValidRows.length - visibleEligibleValidTagIds.length;

  const validSelectAllState = useMemo(
    () => computeSelectAllState(visibleEligibleValidTagIds, selectedValidTagIds),
    [visibleEligibleValidTagIds, selectedValidTagIds]
  );

  const selectedVisibleValidCount = useMemo(
    () =>
      countSelectedVisibleIds(visibleEligibleValidTagIds, selectedValidTagIds),
    [visibleEligibleValidTagIds, selectedValidTagIds]
  );

  if (
    !activeBatch ||
    activeBatch.status !== EpcBatchStatus.RECONCILING ||
    !projected
  ) {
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

  const handleTabChange = (nextTab: EpcBatchTabKey) => {
    setActiveTab(nextTab);
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  };

  const handleSearchChange = (nextQuery: string) => {
    setManualSearchQuery(nextQuery);
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  };

  const handleQrSearchResult = (epcCode: string) => {
    // Strictly EPC_LIST_SEARCH read-only filter — NEVER invokes controller.injectScan
    applyQrSearchResult(epcCode);
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  };

  const handleClearSearch = () => {
    clearSearch();
    setSelectedInvalidObsIds(new Set());
    setSelectedValidTagIds(new Set());
  };

  const handleRemoveUncommittedInvalids = (obsIds: string[]) => {
    const controller = controllerRef.current;
    if (!controller || obsIds.length === 0) return;
    const totalBefore = scannerState.uncommittedInvalidObservations.length;
    const removed = controller.removeUncommittedInvalidObservations(obsIds);
    if (removed > 0) {
      setSelectedInvalidObsIds((prev) => {
        const next = new Set(prev);
        obsIds.forEach((id) => next.delete(id));
        return next;
      });
      if (totalBefore - removed <= 0) {
        setClearedInvalidBanner(true);
      }
      showFeedback(`Đã xóa ${removed} EPC lỗi.`, true);
    }
  };

  const handleConfirmBulkDelete = () => {
    const targets = visibleInvalidObsIds.filter((id) =>
      selectedInvalidObsIds.has(id)
    );
    setBulkDeleteConfirmOpen(false);
    handleRemoveUncommittedInvalids(targets);
  };

  const handleOpenValidBulkRevoke = () => {
    if (selectedVisibleValidCount === 0) return;
    controllerRef.current?.pause();
    setValidBulkRemoveConfirmOpen(true);
  };

  const handleConfirmValidBulkRevoke = () => {
    const controller = controllerRef.current;
    const targets = visibleEligibleValidTagIds.filter((id) =>
      selectedValidTagIds.has(id)
    );
    setValidBulkRemoveConfirmOpen(false);
    if (!controller || targets.length === 0) return;

    setRecordError(null);
    const sig = buildBulkSelectionSignature(targets);
    const res = controller.revokeConfirmedTags(targets, {
      expectedSelectionSignature: sig,
    });
    if (!res.success) {
      setRecordError(
        res.errorMessage ??
          'Không thể hủy xác nhận các EPC hợp lệ đã chọn. Dữ liệu vẫn được bảo toàn.'
      );
      return;
    }
    setSelectedValidTagIds(new Set());
    showFeedback(
      `Đã hủy xác nhận ${res.revokedCount} EPC hợp lệ và đưa về trạng thái trước quét.`,
      true
    );
  };

  const injectQrCode = (rawValue: string) => {
    const trimmed = rawValue.trim();
    const controller = controllerRef.current;
    if (!trimmed || !controller) return;
    setRecordError(null);
    controller.clearError();
    controller.injectScan(trimmed, false);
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
          'Vẫn không thể lưu xác nhận mã QR. Vui lòng thử lại.'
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
          'Không thể lưu kết quả quét QR. Các EPC hợp lệ đã xác nhận vẫn được bảo toàn.'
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

  const currentTabTotalCount =
    activeTab === 'UNSCANNED'
      ? projected.pendingUnscannedMemberships.length
      : activeTab === 'VALID'
        ? scannerState.confirmedValidResults.length
        : scannerState.uncommittedInvalidObservations.length;

  const currentTabVisibleCount =
    activeTab === 'UNSCANNED'
      ? filteredUnscannedRows.length
      : activeTab === 'VALID'
        ? filteredValidRows.length
        : filteredInvalidRows.length;

  const isSearchActive = searchQuery.trim().length > 0;
  const displayError = recordError ?? scannerState.pausedDueToError;

  return (
    <MobileAppShell screenId="P8-QR-SCANNER" sourceNodeId="1251:350">
      <AppHeader
        title="Quét QR EPC"
        variant="submenu"
        onBack={handleCancelScanner}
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
            {scannerState.scanState === ScanSessionState.PAUSED
              ? 'Đã tạm dừng'
              : sessionObservationCount > 0
                ? `Đã quét ${sessionObservationCount} mã QR (xác nhận: ${scannerState.confirmedValidResults.length})`
                : 'Sẵn sàng quét'}
          </span>
        </section>

        {/* Section 02 — Camera Viewfinder (Source 1251:350) */}
        <section className="bg-[#E5E7EB] px-[16px] py-[20px] flex flex-col items-center">
          <div className="relative w-full max-w-[304px] aspect-square rounded-[14px] bg-[#1E2939] border-2 border-[#00BA98] flex flex-col items-center justify-center p-[20px] text-center shadow-inner">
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

            <QrCode size={52} className="text-white/80" aria-hidden="true" />
            <p className="mt-[14px] text-[14px] font-medium text-white">
              Hướng camera vào QR code EPC
            </p>
            <p className="mt-[4px] text-[12px] text-white/65">
              {activeBatch.documentCode} • Xác nhận từng mã QR theo thời gian thực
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
                    handleTabChange(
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
                  aria-label="Đóng lỗi"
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

        {/* Section 04 — Session EPC Classification Tabs */}
        <section className="mt-[10px] bg-white border-t border-b border-[#E5E7EB]">
          <div className="px-[16px] pt-[14px] pb-[6px]">
            <h3 className="text-[15px] font-bold text-[#101828]">
              Danh sách EPC
            </h3>
          </div>

          <EpcBatchResultTabs
            activeTab={activeTab}
            onChangeTab={handleTabChange}
            unscannedCount={projected.pendingUnscannedCount}
            validCount={scannerState.confirmedValidResults.length}
            invalidCount={scannerState.uncommittedInvalidObservations.length}
          />

          <div className="bg-[#F9FAFB] px-[16px] py-[14px] space-y-[10px]">
            <EpcInlineFeedbackToast toast={toast} />

            {currentTabTotalCount > 0 && (
              <EpcListSearchBar
                value={searchQuery}
                onChange={handleSearchChange}
                searchMode={searchMode}
                onQrScanResult={handleQrSearchResult}
                qrCandidates={qrCandidates}
                qrContextLabel={`Tìm EPC trong ${activeBatch.documentCode}`}
                onQrScannerOpenChange={setQrModalOpen}
                openQrTrigger={qrOpenToken}
                visibleCount={currentTabVisibleCount}
                totalCount={currentTabTotalCount}
              />
            )}

            {activeTab === 'UNSCANNED' && (
              <>
                {projected.pendingUnscannedMemberships.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[24px] px-[16px] text-center text-[13px] font-medium text-[#008236]">
                    Đã quét đủ toàn bộ EPC dự kiến của lô.
                  </div>
                ) : filteredUnscannedRows.length === 0 ? (
                  <EpcSearchEmptyState
                    onClearSearch={handleClearSearch}
                    onRescanQr={requestOpenQrScanner}
                    activeTabLabel="Chưa quét"
                    siblingTabHint={
                      siblingTabMatch
                        ? {
                            tabLabel: siblingTabMatch.tabLabel,
                            matchCount: siblingTabMatch.matchCount,
                            onSwitchTab: () =>
                              handleTabChange(
                                siblingTabMatch.tabId as EpcBatchTabKey
                              ),
                          }
                        : null
                    }
                  />
                ) : (
                  filteredUnscannedRows.map(({ item: member, sequenceLabel }) => (
                    <EpcBatchTagCard
                      key={member.tagId}
                      variant="UNSCANNED"
                      sequenceLabel={sequenceLabel}
                      epcCode={member.canonicalEpcCode}
                      receiptState={member.receiptState}
                      onCopyFeedback={showFeedback}
                    />
                  ))
                )}
              </>
            )}

            {activeTab === 'VALID' && (
              <>
                {scannerState.confirmedValidResults.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[24px] px-[16px] text-center text-[13px] text-[#6A7282]">
                    Chưa có EPC hợp lệ từ QR trong phiên này.
                  </div>
                ) : (
                  <>
                    {filteredValidRows.length > 0 && (
                      <EpcBulkSelectionBar
                        variant="valid"
                        selectAllState={validSelectAllState}
                        selectedCount={selectedVisibleValidCount}
                        visibleCount={visibleEligibleValidTagIds.length}
                        lockedCount={lockedVisibleValidCount}
                        onToggleSelectAll={() =>
                          setSelectedValidTagIds((prev) =>
                            toggleSelectAllVisibleIds(
                              visibleEligibleValidTagIds,
                              prev
                            )
                          )
                        }
                        onDeleteSelected={handleOpenValidBulkRevoke}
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
                                    siblingTabMatch.tabId as EpcBatchTabKey
                                  ),
                              }
                            : null
                        }
                      />
                    ) : (
                      filteredValidRows.map(({ item: rec, sequenceLabel }) => {
                        const elig = validEligibilityByTagId.get(rec.tagId);
                        const isEligible = Boolean(elig?.eligible);
                        return (
                          <EpcBatchTagCard
                            key={rec.recordId}
                            variant="VALID_SCANNING"
                            sequenceLabel={sequenceLabel}
                            epcCode={rec.canonicalEpcCode}
                            previousReceiptState={rec.previousReceiptState}
                            selectable
                            selected={
                              isEligible && selectedValidTagIds.has(rec.tagId)
                            }
                            selectionDisabled={!isEligible}
                            lockedReason={elig?.lockReason}
                            onToggleSelect={() => {
                              if (!isEligible) return;
                              setSelectedValidTagIds((prev) =>
                                toggleSingleEpcSelection(rec.tagId, prev)
                              );
                            }}
                            onCopyFeedback={showFeedback}
                          />
                        );
                      })
                    )}
                  </>
                )}
              </>
            )}

            {activeTab === 'INVALID' && (
              <>
                {scannerState.uncommittedInvalidObservations.length === 0 ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-[12px] py-[24px] px-[16px] text-center">
                    {clearedInvalidBanner && !isSearchActive ? (
                      <p className="text-[14px] font-semibold text-[#008236] inline-flex items-center gap-[6px]">
                        <CheckCircle2 size={16} aria-hidden="true" />
                        <span>Đã xử lý hết EPC không hợp lệ.</span>
                      </p>
                    ) : (
                      <p className="text-[13px] text-[#6A7282]">
                        Không có mã QR lỗi trong phiên này.
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    {visibleInvalidObsIds.length > 0 && (
                      <EpcBulkSelectionBar
                        selectAllState={selectAllState}
                        selectedCount={selectedVisibleInvalidCount}
                        visibleCount={visibleInvalidObsIds.length}
                        onToggleSelectAll={() =>
                          setSelectedInvalidObsIds((prev) =>
                            toggleSelectAllVisibleIds(visibleInvalidObsIds, prev)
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
                                    siblingTabMatch.tabId as EpcBatchTabKey
                                  ),
                              }
                            : null
                        }
                      />
                    ) : (
                      filteredInvalidRows.map(({ item: obs, sequenceLabel }) => (
                        <EpcBatchTagCard
                          key={obs.observationId}
                          variant="INVALID_SCANNING"
                          sequenceLabel={sequenceLabel}
                          epcCode={obs.canonicalEpcCode}
                          reason={obs.reason}
                          selectable
                          selected={selectedInvalidObsIds.has(obs.observationId)}
                          onToggleSelect={() =>
                            setSelectedInvalidObsIds((prev) =>
                              toggleSingleEpcSelection(obs.observationId, prev)
                            )
                          }
                          onDelete={() =>
                            handleRemoveUncommittedInvalids([obs.observationId])
                          }
                          onCopyFeedback={showFeedback}
                        />
                      ))
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Section 05 — Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'record-batch-qr',
            label: `Ghi nhận (${sessionObservationCount} EPC)`,
            tone: 'primary',
            icon: <CheckCircle2 size={17} aria-hidden="true" />,
            disabled: sessionObservationCount === 0,
            disabledReason:
              sessionObservationCount === 0
                ? 'Chưa có mã QR EPC nào được quét trong phiên này.'
                : undefined,
            onClick: handleOpenRecordDialog,
          },
          ...(activeTab === 'VALID' && selectedVisibleValidCount > 0
            ? [
                {
                  id: 'revoke-selected-valid',
                  label: `Xóa đã chọn (${selectedVisibleValidCount})`,
                  tone: 'danger' as const,
                  icon: <Trash2 size={17} aria-hidden="true" />,
                  onClick: handleOpenValidBulkRevoke,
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
            id: 'cancel-scanner',
            label:
              scannerState.confirmedValidResults.length > 0
                ? 'Đóng (giữ nguyên EPC đã xác nhận)'
                : 'Hủy',
            tone: 'neutral',
            icon: <X size={17} aria-hidden="true" />,
            onClick: handleCancelScanner,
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
          bulkDeleteConfirmOpen ||
          validBulkRemoveConfirmOpen ||
          recordDialogOpen ||
          qrModalOpen
        }
      />

      {/* Bulk Invalid EPC Delete Confirmation Dialog (HUMAN_BA_UX_OVERRIDE) */}
      <EpcBulkDeleteConfirmationDialog
        open={bulkDeleteConfirmOpen}
        selectedCount={selectedVisibleInvalidCount}
        onCancel={() => setBulkDeleteConfirmOpen(false)}
        onConfirm={handleConfirmBulkDelete}
      />

      {/* Bulk Valid EPC Current-Cycle Receipt Revocation Confirmation Dialog (Phase 07 R2.5) */}
      <EpcValidBulkRemoveConfirmationDialog
        open={validBulkRemoveConfirmOpen}
        selectedCount={selectedVisibleValidCount}
        title="Xác nhận xóa EPC hợp lệ (Hủy xác nhận nhận)"
        bodyText={`Bạn có chắc muốn gỡ ${selectedVisibleValidCount} EPC hợp lệ khỏi phiên quét QR hiện tại?`}
        subNote="Các EPC sẽ được khôi phục về đúng trạng thái trước khi xác nhận (Đã tạo / Hủy (Lô) / Mất) và quay lại danh sách Chưa quét. Lịch sử xác nhận vẫn được lưu kèm nhật ký hoàn tác."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setValidBulkRemoveConfirmOpen(false)}
        onConfirm={handleConfirmValidBulkRevoke}
      />

      {/* Shared Recording Confirmation Dialog (Source 1251:882) */}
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
