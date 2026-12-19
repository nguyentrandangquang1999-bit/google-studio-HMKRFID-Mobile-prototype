import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  EMPTY_STOCKTAKE_FILTERS,
  isStocktakeDocument,
  StocktakeDocument,
  StocktakeFilterCriteria,
  StocktakeListStatusTab,
  StocktakeLocationAnalysis,
  StocktakeResultTabKey,
  StocktakeStatus,
  StocktakeSummaryTabKey,
} from '../../../domain/models/stocktake';
import { SharedDomainDataset } from '../../../domain/models/types';
import {
  clearRecoveryCheckpoint,
  clearRecoveryCheckpointByKey,
  DraftRecoveryCheckpoint,
  DraftSaveIndicatorStatus,
  evaluateRecoveryCompatibility,
  loadRecoveryCheckpoint,
  RecoveryCompatibilityResult,
  saveRecoveryCheckpoint,
} from '../../../services/recovery/draftRecoveryService';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import { removeInvalidObservationsFromAnalysis } from '../services/stocktakeDiscrepancyAnalyzer';
import {
  LiveStocktakeGuardState,
  StocktakeNavigationBlockReason,
} from '../services/stocktakeNavigationGuard';
import { resolveStocktakeLocationScope } from '../services/stocktakeSnapshotService';
import {
  cancelStocktakeDocument,
  completeStocktakeDocument,
  confirmStocktakeLocation,
  createStocktakeDocument,
  P5DraftCancellationResult,
  P5ValidEpcBulkRemovalResult,
  persistStocktakeDraftWorkingAnalysis,
  recordAndAnalyzeStocktakeLocation,
  RecordStocktakeLocationResult,
  removeValidEpcsFromStocktakeLocation,
  removeValidEpcsFromWorkingAnalysis,
  StocktakeDuplicateResolution,
  StocktakeMutationResult,
} from '../services/stocktakeWorkflowService';

import { StocktakeComparisonTabKey } from '../services/stocktakeSkuReadModel';

export type StocktakeEpcDetailOrigin =
  | 'RESULTS'
  | 'SUMMARY'
  | 'DETAIL'
  | 'CREATE_PREVIEW';

export interface StocktakeEpcDetailTarget {
  origin: StocktakeEpcDetailOrigin;
  stocktakeId: string;
  locationId: string;
  skuKey: string;
  /** Whether the location has been scanned/confirmed (distinguishes Case E unscanned vs confirmed-0) */
  isLocationScanned?: boolean;
  /** Default comparison tab when opening SKU EPC detail */
  initialTab?: StocktakeComparisonTabKey;
  /** Backward-compatible default tab when opening shortage detail */
  initialShortageTab?: 'ACTUAL' | 'MISSING';
}

export interface PendingStocktakeNavigationGuard {
  kind: Exclude<StocktakeNavigationBlockReason, null>;
  onProceed: () => void;
}

export interface StocktakeContextValue {
  dataset: SharedDomainDataset;
  stocktakeDocuments: StocktakeDocument[];

  // List search, tab & filter state
  listSearchQuery: string;
  setListSearchQuery: (q: string) => void;
  listStatusTab: StocktakeListStatusTab;
  setListStatusTab: (tab: StocktakeListStatusTab) => void;
  appliedFilters: StocktakeFilterCriteria;
  setAppliedFilters: (filters: StocktakeFilterCriteria) => void;
  clearAppliedFilters: () => void;

  // Create setup flexible location scope state (1 Document = 1 Active Location Scope)
  selectedCreateLocationIds: string[];
  setCreateLocationScope: (scopeId: string | null) => {
    applied: boolean;
    scopeId?: string | null;
    errorMessage?: string;
  };
  addCreateLocationId: (locationId: string) => {
    added: boolean;
    duplicate?: boolean;
    errorMessage?: string;
  };
  removeCreateLocationId: (locationId: string) => void;
  clearCreateSetup: () => void;
  submitCreateStocktake: () => StocktakeMutationResult;

  // Active document & location context
  activeStocktakeId: string | null;
  activeDocument: StocktakeDocument | null;
  activeLocationId: string | null;
  openStocktakeDocument: (stocktakeId: string) => StocktakeDocument | null;
  selectLocationForScan: (locationId: string) => boolean;

  // Create preview & Detail 3-tab viewing state (preserved across SKU drill-down)
  createPreviewLocationId: string | null;
  setCreatePreviewLocationId: (locationId: string | null) => void;
  createPreviewTab: StocktakeResultTabKey;
  setCreatePreviewTab: (tab: StocktakeResultTabKey) => void;
  detailViewedLocationId: string | null;
  setDetailViewedLocationId: (locationId: string | null) => void;
  detailResultTab: StocktakeResultTabKey;
  setDetailResultTab: (tab: StocktakeResultTabKey) => void;

  // Working scan analysis state (unconfirmed candidate for activeLocationId)
  workingAnalysis: StocktakeLocationAnalysis | null;
  activeResultTab: StocktakeResultTabKey;
  setActiveResultTab: (tab: StocktakeResultTabKey) => void;
  activeSummaryTab: StocktakeSummaryTabKey;
  setActiveSummaryTab: (tab: StocktakeSummaryTabKey) => void;
  analyzeCapturedBatch: (params: {
    rawEpcCodes: string[];
    isZeroCaptureConfirmed?: boolean;
    duplicateResolution?: StocktakeDuplicateResolution;
    injectFailure?: boolean;
  }) => RecordStocktakeLocationResult;
  removeWorkingInvalidEpcs: (epcCodes: string[]) => void;
  removeWorkingValidEpcs: (epcCodes: string[]) => {
    removedCount: number;
    removedEpcCodes: string[];
  };
  removeConfirmedLocationValidEpcs: (
    locationId: string,
    epcCodes: string[],
    expectedSelectionSignature?: string
  ) => P5ValidEpcBulkRemovalResult;
  confirmWorkingLocationResult: (options?: {
    confirmEmptyAfterInvalidRemoval?: boolean;
  }) => StocktakeMutationResult;
  discardWorkingAnalysis: () => void;

  // Final document completion & Draft cancellation (R2.5)
  completeActiveDocument: () => StocktakeMutationResult;
  cancelActiveDraftStocktake: () => P5DraftCancellationResult;
  injectNextCompletionFailure: boolean;
  setInjectNextCompletionFailure: (enabled: boolean) => void;

  // EPC Detail selection
  epcDetailTarget: StocktakeEpcDetailTarget | null;
  openEpcDetail: (target: StocktakeEpcDetailTarget) => void;
  closeEpcDetail: () => void;

  // Live navigation guard state
  hasPendingScanAttempt: boolean;
  setHasPendingScanAttempt: (pending: boolean) => void;
  getLiveGuardState: () => LiveStocktakeGuardState;
  pendingNavigationGuard: PendingStocktakeNavigationGuard | null;
  requestGuardedNavigation: (
    kind: Exclude<StocktakeNavigationBlockReason, null>,
    onProceed: () => void
  ) => void;
  clearPendingNavigationGuard: () => void;

  // Transient feedback toast
  toastMessage: string | null;
  showToast: (message: string) => void;
  clearToast: () => void;

  // Phase 07 R2.6 (Góp ý #8) — Save Indicator & Local Recovery
  saveIndicatorState: {
    status: DraftSaveIndicatorStatus;
    lastBusinessSavedAt: string | null;
    recoverySavedAt: string | null;
    errorMessage: string | null;
  };
  pendingRecovery: {
    checkpoint: DraftRecoveryCheckpoint<{
      locationId: string;
      analysis: StocktakeLocationAnalysis;
    }>;
    compatibility: RecoveryCompatibilityResult;
  } | null;
  restorePendingRecovery: () => boolean;
  discardPendingRecovery: () => void;
  dismissRecoveryDialog: () => void;
  retrySaveRecovery: () => void;
}

const StocktakeContext = createContext<StocktakeContextValue | undefined>(
  undefined
);

export const StocktakeProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { activeWarehouseId, registerSwitchGuard } = useWarehouseContext();
  const { activeActor } = useActorPermission();

  const [dataset, setDataset] = useState<SharedDomainDataset>(() =>
    mockDomainRepository.getSnapshot()
  );

  // List state
  const [listSearchQuery, setListSearchQuery] = useState('');
  const [listStatusTab, setListStatusTab] =
    useState<StocktakeListStatusTab>('ALL');
  const [appliedFilters, setAppliedFilters] = useState<StocktakeFilterCriteria>(
    EMPTY_STOCKTAKE_FILTERS
  );

  // Create setup multi-location selection state
  const [selectedCreateLocationIds, setSelectedCreateLocationIds] = useState<
    string[]
  >([]);
  const createRequestInFlightRef = useRef<boolean>(false);

  // Active document & location state
  const [activeStocktakeId, setActiveStocktakeId] = useState<string | null>(
    null
  );
  const [activeLocationId, setActiveLocationId] = useState<string | null>(null);
  const [workingAnalysis, setWorkingAnalysisState] =
    useState<StocktakeLocationAnalysis | null>(null);
  const [activeResultTab, setActiveResultTab] =
    useState<StocktakeResultTabKey>('VALID');
  const [activeSummaryTab, setActiveSummaryTab] =
    useState<StocktakeSummaryTabKey>('MATCHED');
  const [createPreviewLocationId, setCreatePreviewLocationId] = useState<
    string | null
  >(null);
  const [createPreviewTab, setCreatePreviewTab] =
    useState<StocktakeResultTabKey>('UNSCANNED');
  const [detailViewedLocationId, setDetailViewedLocationId] = useState<
    string | null
  >(null);
  const [detailResultTab, setDetailResultTab] =
    useState<StocktakeResultTabKey>('UNSCANNED');
  const [epcDetailTarget, setEpcDetailTarget] =
    useState<StocktakeEpcDetailTarget | null>(null);
  const [injectNextCompletionFailure, setInjectNextCompletionFailure] =
    useState<boolean>(false);

  // Guard state (live refs prevent stale closure races on same-tick navigation)
  const [hasPendingScanAttempt, setHasPendingScanAttemptState] =
    useState<boolean>(false);
  const hasPendingScanAttemptRef = useRef<boolean>(false);
  const hasUnconfirmedAnalysisRef = useRef<boolean>(false);
  const [pendingNavigationGuard, setPendingNavigationGuard] =
    useState<PendingStocktakeNavigationGuard | null>(null);

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Phase 07 R2.6 (Góp ý #8) — Recovery & Save Indicator state
  const [recoverySavedAt, setRecoverySavedAt] = useState<string | null>(null);
  const [recoverySaveError, setRecoverySaveError] = useState<string | null>(
    null
  );
  const [pendingRecovery, setPendingRecovery] = useState<{
    checkpoint: DraftRecoveryCheckpoint<{
      locationId: string;
      analysis: StocktakeLocationAnalysis;
    }>;
    compatibility: RecoveryCompatibilityResult;
  } | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

  const clearToast = useCallback(() => {
    setToastMessage(null);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  // Subscribe read-only to shared domain repository (P1/P3 fixtures already seeded by sibling providers)
  useEffect(() => {
    setDataset(mockDomainRepository.getSnapshot());
    const unsub = mockDomainRepository.subscribe((next) => {
      setDataset(next);
    });
    return () => {
      unsub();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Guard warehouse switch if P5 has an active unrecorded scan or unconfirmed working analysis
  useEffect(() => {
    const unregister = registerSwitchGuard(
      'P5_STOCKTAKE_GUARD',
      (_currentWh, _nextWh) => {
        if (hasPendingScanAttemptRef.current) {
          return {
            allowed: false,
            reason:
              'Vui lòng dừng hoặc hủy phiên quét kiểm kê đang mở trước khi đổi kho.',
          };
        }
        if (hasUnconfirmedAnalysisRef.current) {
          return {
            allowed: false,
            reason:
              'Vui lòng xác nhận hoặc hủy kết quả quét kiểm kê hiện tại trước khi đổi kho.',
          };
        }
        return { allowed: true };
      }
    );
    return unregister;
  }, [registerSwitchGuard]);

  // Reset transient P5 selections cleanly when switching activeWarehouseId
  useEffect(() => {
    setSelectedCreateLocationIds([]);
    setCreatePreviewLocationId(null);
    setCreatePreviewTab('UNSCANNED');
    setActiveStocktakeId(null);
    setActiveLocationId(null);
    setDetailViewedLocationId(null);
    setDetailResultTab('UNSCANNED');
    setWorkingAnalysisState(null);
    hasUnconfirmedAnalysisRef.current = false;
    setHasPendingScanAttemptState(false);
    hasPendingScanAttemptRef.current = false;
    setEpcDetailTarget(null);
    setListSearchQuery('');
    setListStatusTab('ALL');
    setAppliedFilters(EMPTY_STOCKTAKE_FILTERS);
    setRecoverySavedAt(null);
    setRecoverySaveError(null);
    setPendingRecovery(null);
  }, [activeWarehouseId]);

  const setHasPendingScanAttempt = useCallback((pending: boolean) => {
    hasPendingScanAttemptRef.current = pending;
    setHasPendingScanAttemptState(pending);
  }, []);

  const setWorkingAnalysis = useCallback(
    (next: StocktakeLocationAnalysis | null) => {
      hasUnconfirmedAnalysisRef.current = Boolean(next);
      setWorkingAnalysisState(next);
    },
    []
  );

  const getLiveGuardState = useCallback<() => LiveStocktakeGuardState>(
    () => ({
      hasPendingScanAttempt: hasPendingScanAttemptRef.current,
      hasUnconfirmedAnalysis: hasUnconfirmedAnalysisRef.current,
    }),
    []
  );

  const requestGuardedNavigation = useCallback(
    (
      kind: Exclude<StocktakeNavigationBlockReason, null>,
      onProceed: () => void
    ) => {
      setPendingNavigationGuard({ kind, onProceed });
    },
    []
  );

  const clearPendingNavigationGuard = useCallback(() => {
    setPendingNavigationGuard(null);
  }, []);

  const stocktakeDocuments = useMemo(
    () => dataset.stocktakeDocuments.filter(isStocktakeDocument),
    [dataset.stocktakeDocuments]
  );

  const activeDocument = useMemo(() => {
    if (!activeStocktakeId || !activeWarehouseId) return null;
    return (
      stocktakeDocuments.find(
        (d) => d.id === activeStocktakeId && d.warehouseId === activeWarehouseId
      ) ?? null
    );
  }, [stocktakeDocuments, activeStocktakeId, activeWarehouseId]);

  const persistWorkingAnalysisRecovery = useCallback(
    (
      doc: StocktakeDocument | null,
      locId: string | null,
      analysis: StocktakeLocationAnalysis | null
    ) => {
      if (!doc || !locId || !analysis || !activeWarehouseId) return;
      const res = saveRecoveryCheckpoint({
        moduleId: 'P5',
        actorId: activeActor.actorId,
        warehouseId: activeWarehouseId,
        documentId: doc.id,
        workingSessionId: `${doc.id}::${locId}`,
        documentCode: doc.documentCode,
        baseDocumentRevision: doc.updatedAt,
        selectedLocationId: locId,
        recordedWorkingPayload: { locationId: locId, analysis },
        lastBusinessSavedAt: doc.updatedAt,
      });
      if (res.ok && res.checkpoint) {
        setRecoverySavedAt(res.checkpoint.recoverySavedAt);
        setRecoverySaveError(null);
      } else {
        setRecoverySaveError(
          res.error ?? 'Không thể lưu dữ liệu khôi phục trên thiết bị.'
        );
      }
    },
    [activeActor.actorId, activeWarehouseId]
  );

  useEffect(() => {
    if (activeDocument && activeLocationId && workingAnalysis) {
      persistWorkingAnalysisRecovery(
        activeDocument,
        activeLocationId,
        workingAnalysis
      );
    }
  }, [
    activeDocument,
    activeLocationId,
    workingAnalysis,
    persistWorkingAnalysisRecovery,
  ]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !activeDocument ||
      !activeLocationId ||
      !workingAnalysis
    ) {
      return;
    }
    const flush = () =>
      persistWorkingAnalysisRecovery(
        activeDocument,
        activeLocationId,
        workingAnalysis
      );
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [
    activeDocument,
    activeLocationId,
    workingAnalysis,
    persistWorkingAnalysisRecovery,
  ]);

  const clearAppliedFilters = useCallback(() => {
    setAppliedFilters(EMPTY_STOCKTAKE_FILTERS);
  }, []);

  // Flexible Location Scope selection (1 Stocktake Document = 1 Active Location Scope across Kho -> Phòng -> Kệ -> Ô)
  const setCreateLocationScope = useCallback(
    (scopeId: string | null) => {
      if (!scopeId) {
        setSelectedCreateLocationIds([]);
        setCreatePreviewLocationId(null);
        setCreatePreviewTab('UNSCANNED');
        return { applied: true, scopeId: null };
      }
      if (!activeWarehouseId) {
        return { applied: false, errorMessage: 'Chưa chọn kho làm việc.' };
      }
      const check = resolveStocktakeLocationScope(
        dataset,
        activeWarehouseId,
        scopeId
      );
      if (!check.valid || !check.scopeId) {
        return {
          applied: false,
          errorMessage:
            check.errorMessage ?? 'Vị trí không hợp lệ cho kho hiện tại.',
        };
      }
      setSelectedCreateLocationIds([check.scopeId]);
      setCreatePreviewLocationId(check.scopeId);
      setCreatePreviewTab('UNSCANNED');
      return { applied: true, scopeId: check.scopeId };
    },
    [activeWarehouseId, dataset]
  );

  // Backward-compatible helper that replaces the active single scope cleanly for any valid level
  const addCreateLocationId = useCallback(
    (locationId: string) => {
      if (!activeWarehouseId) {
        return { added: false, errorMessage: 'Chưa chọn kho làm việc.' };
      }
      const check = resolveStocktakeLocationScope(
        dataset,
        activeWarehouseId,
        locationId
      );
      if (!check.valid || !check.scopeId) {
        return {
          added: false,
          errorMessage:
            check.errorMessage ?? 'Vị trí không hợp lệ cho kho hiện tại.',
        };
      }
      const canonicalId = check.scopeId;
      let wasDuplicate = false;
      setSelectedCreateLocationIds((prev) => {
        if (prev.length === 1 && prev[0] === canonicalId) {
          wasDuplicate = true;
          return prev;
        }
        return [canonicalId];
      });
      if (wasDuplicate) {
        return {
          added: false,
          duplicate: true,
          errorMessage: 'Vị trí này đang là phạm vi kiểm kê đã chọn.',
        };
      }
      setCreatePreviewLocationId(canonicalId);
      setCreatePreviewTab('UNSCANNED');
      return { added: true };
    },
    [activeWarehouseId, dataset]
  );

  const removeCreateLocationId = useCallback((locationId: string) => {
    setSelectedCreateLocationIds((prev) => {
      const next = prev.filter((id) => id !== locationId);
      setCreatePreviewLocationId((current) => {
        if (next.length === 0) return null;
        if (current === locationId || !current || !next.includes(current)) {
          return next[0];
        }
        return current;
      });
      if (next.length === 0) {
        setCreatePreviewTab('UNSCANNED');
      }
      return next;
    });
  }, []);

  const clearCreateSetup = useCallback(() => {
    setSelectedCreateLocationIds([]);
    setCreatePreviewLocationId(null);
    setCreatePreviewTab('UNSCANNED');
  }, []);

  const submitCreateStocktake = useCallback((): StocktakeMutationResult => {
    if (!activeWarehouseId) {
      return { success: false, errorMessage: 'Chưa chọn kho làm việc.' };
    }
    if (createRequestInFlightRef.current) {
      return {
        success: false,
        errorMessage: 'Đang tạo phiếu kiểm kê, vui lòng chờ.',
      };
    }

    createRequestInFlightRef.current = true;
    try {
      const requestId = `REQ-STK-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const res = createStocktakeDocument(mockDomainRepository, {
        warehouseId: activeWarehouseId,
        selectedLocationIds: selectedCreateLocationIds,
        creationRequestId: requestId,
        actor: activeActor,
      });

      if (res.success && res.document) {
        setSelectedCreateLocationIds([]);
        setCreatePreviewLocationId(null);
        setCreatePreviewTab('UNSCANNED');
        setActiveStocktakeId(res.document.id);
        setActiveLocationId(null);
        setDetailViewedLocationId(
          res.document.selectedLocations[0]?.locationId ?? null
        );
        setDetailResultTab('UNSCANNED');
        setWorkingAnalysis(null);
        setActiveSummaryTab('MATCHED');
      }
      return res;
    } finally {
      createRequestInFlightRef.current = false;
    }
  }, [activeActor, activeWarehouseId, selectedCreateLocationIds, setWorkingAnalysis]);

  const openStocktakeDocument = useCallback(
    (stocktakeId: string): StocktakeDocument | null => {
      if (!activeWarehouseId) return null;
      const found = stocktakeDocuments.find(
        (d) => d.id === stocktakeId && d.warehouseId === activeWarehouseId
      );
      if (!found) return null;
      setActiveStocktakeId(found.id);
      const persistedDraftLoc =
        found.status === StocktakeStatus.DRAFT
          ? found.selectedLocations.find((l) => Boolean(l.draftWorkingResult)) ??
            null
          : null;
      const firstLoc = persistedDraftLoc ?? found.selectedLocations[0] ?? null;
      setActiveLocationId(persistedDraftLoc?.locationId ?? null);
      setDetailViewedLocationId(firstLoc?.locationId ?? null);
      const initialAnalysis =
        firstLoc?.draftWorkingResult ?? firstLoc?.confirmedResult ?? null;
      if (initialAnalysis) {
        if (initialAnalysis.invalidEpcCodes.length > 0) {
          setDetailResultTab('INVALID');
        } else if (
          initialAnalysis.skuGroups.some((g) => g.primaryTab === 'VALID')
        ) {
          setDetailResultTab('VALID');
        } else {
          setDetailResultTab('UNSCANNED');
        }
      } else {
        setDetailResultTab('UNSCANNED');
      }
      setWorkingAnalysis(persistedDraftLoc?.draftWorkingResult ?? null);
      setEpcDetailTarget(null);
      setActiveSummaryTab('MATCHED');
      setRecoverySavedAt(null);
      setRecoverySaveError(null);

      const loaded = loadRecoveryCheckpoint<{
        locationId: string;
        analysis: StocktakeLocationAnalysis;
      }>({
        actorId: activeActor.actorId,
        warehouseId: activeWarehouseId,
        moduleId: 'P5',
        documentId: found.id,
      });
      if (loaded.checkpoint) {
        const compatibility = evaluateRecoveryCompatibility(loaded.checkpoint, {
          activeActorId: activeActor.actorId,
          activeWarehouseId,
          liveDocumentStatus: found.status,
          liveBaseDocumentRevision: found.updatedAt,
        });
        setPendingRecovery({
          checkpoint: loaded.checkpoint,
          compatibility,
        });
      } else {
        setPendingRecovery(null);
      }
      return found;
    },
    [activeActor.actorId, activeWarehouseId, stocktakeDocuments, setWorkingAnalysis]
  );

  const selectLocationForScan = useCallback(
    (locationId: string): boolean => {
      if (!activeDocument || activeDocument.status !== StocktakeStatus.DRAFT) {
        return false;
      }
      const targetLoc = activeDocument.selectedLocations.find(
        (l) => l.locationId === locationId
      );
      if (!targetLoc) return false;
      setActiveLocationId(locationId);
      // Preserve any existing recorded analysis for this location so cancelling Scan #2 never loses Scan #1
      setWorkingAnalysis(
        workingAnalysis && workingAnalysis.locationId === locationId
          ? workingAnalysis
          : targetLoc.draftWorkingResult ?? targetLoc.confirmedResult ?? null
      );
      setEpcDetailTarget(null);
      return true;
    },
    [activeDocument, workingAnalysis, setWorkingAnalysis]
  );

  const analyzeCapturedBatch = useCallback(
    (params: {
      rawEpcCodes: string[];
      isZeroCaptureConfirmed?: boolean;
      duplicateResolution?: StocktakeDuplicateResolution;
      injectFailure?: boolean;
    }): RecordStocktakeLocationResult => {
      if (params.injectFailure) {
        return {
          success: false,
          errorCode: 'INJECTED_FAILURE',
          errorMessage:
            'Ghi nhận & Phân tích thất bại (lỗi mô phỏng có kiểm soát). Dữ liệu quét vẫn được giữ nguyên để bạn thử lại.',
        };
      }
      if (!activeDocument || !activeLocationId || !activeWarehouseId) {
        return {
          success: false,
          errorMessage: 'Không xác định được phiếu hoặc vị trí kiểm kê.',
        };
      }

      const res = recordAndAnalyzeStocktakeLocation(mockDomainRepository, {
        stocktakeId: activeDocument.id,
        warehouseId: activeWarehouseId,
        locationId: activeLocationId,
        rawEpcCodes: params.rawEpcCodes,
        accumulateWithExisting: true,
        isZeroCaptureConfirmed: params.isZeroCaptureConfirmed,
        duplicateResolution: params.duplicateResolution,
        actor: activeActor,
      });

      if (!res.success || !res.analysis) {
        return res;
      }

      const analysis = res.analysis;
      setWorkingAnalysis(analysis);

      // Select most informative default Updated 29/04 tab
      if (analysis.invalidEpcCodes.length > 0) {
        setActiveResultTab('INVALID');
      } else if (
        analysis.skuGroups.some((g) => g.primaryTab === 'VALID')
      ) {
        setActiveResultTab('VALID');
      } else if (
        analysis.skuGroups.some((g) => g.primaryTab === 'UNSCANNED')
      ) {
        setActiveResultTab('UNSCANNED');
      } else {
        setActiveResultTab('VALID');
      }

      return res;
    },
    [activeActor, activeDocument, activeLocationId, activeWarehouseId, setWorkingAnalysis]
  );

  const removeWorkingInvalidEpcs = useCallback(
    (epcCodes: string[]) => {
      if (!activeDocument || !workingAnalysis) return;
      const targetLocationId = workingAnalysis.locationId || activeLocationId;
      if (!targetLocationId) return;
      const locationEntry = activeDocument.selectedLocations.find(
        (l) => l.locationId === targetLocationId
      );
      if (!locationEntry) return;

      const hadInvalid = workingAnalysis.invalidEpcCodes.length > 0;
      const freshDataset = mockDomainRepository.getSnapshot();
      const updated = removeInvalidObservationsFromAnalysis(
        freshDataset,
        activeDocument,
        locationEntry,
        workingAnalysis,
        epcCodes
      );
      if (activeWarehouseId) {
        persistStocktakeDraftWorkingAnalysis(mockDomainRepository, {
          stocktakeId: activeDocument.id,
          warehouseId: activeWarehouseId,
          locationId: targetLocationId,
          analysis: updated,
          actor: activeActor,
        });
      }
      setWorkingAnalysis(updated);
      if (hadInvalid && updated.invalidEpcCodes.length === 0) {
        setActiveResultTab('VALID');
        setDetailResultTab('VALID');
      }
    },
    [
      activeActor,
      activeDocument,
      activeLocationId,
      activeWarehouseId,
      workingAnalysis,
      setWorkingAnalysis,
    ]
  );

  const removeWorkingValidEpcs = useCallback(
    (epcCodes: string[]) => {
      if (!activeDocument || !activeLocationId || !workingAnalysis) {
        return { removedCount: 0, removedEpcCodes: [] };
      }
      const locationEntry = activeDocument.selectedLocations.find(
        (l) => l.locationId === activeLocationId
      );
      if (!locationEntry) {
        return { removedCount: 0, removedEpcCodes: [] };
      }

      const freshDataset = mockDomainRepository.getSnapshot();
      const res = removeValidEpcsFromWorkingAnalysis(
        freshDataset,
        activeDocument,
        locationEntry,
        workingAnalysis,
        epcCodes
      );
      if (res.removedCount > 0) {
        if (activeWarehouseId) {
          persistStocktakeDraftWorkingAnalysis(mockDomainRepository, {
            stocktakeId: activeDocument.id,
            warehouseId: activeWarehouseId,
            locationId: activeLocationId,
            analysis: res.analysis,
            actor: activeActor,
          });
        }
        setWorkingAnalysis(res.analysis);
      }
      return {
        removedCount: res.removedCount,
        removedEpcCodes: res.removedEpcCodes,
      };
    },
    [
      activeActor,
      activeDocument,
      activeLocationId,
      activeWarehouseId,
      workingAnalysis,
      setWorkingAnalysis,
    ]
  );

  const removeConfirmedLocationValidEpcs = useCallback(
    (
      locationId: string,
      epcCodes: string[],
      expectedSelectionSignature?: string
    ): P5ValidEpcBulkRemovalResult => {
      if (!activeWarehouseId || !activeDocument) {
        return {
          success: false,
          removedCount: 0,
          removedIds: [],
          removedEpcCodes: [],
          errorCode: 'NOT_FOUND',
          message: 'Không tìm thấy phiếu kiểm kê để xóa EPC.',
        };
      }
      return removeValidEpcsFromStocktakeLocation(mockDomainRepository, {
        stocktakeId: activeDocument.id,
        warehouseId: activeWarehouseId,
        locationId,
        epcCodes,
        expectedSelectionSignature,
        actor: activeActor,
      });
    },
    [activeActor, activeDocument, activeWarehouseId]
  );

  const confirmWorkingLocationResult = useCallback(
    (options?: {
      confirmEmptyAfterInvalidRemoval?: boolean;
    }): StocktakeMutationResult => {
      if (!activeWarehouseId || !activeDocument || !activeLocationId || !workingAnalysis) {
        return {
          success: false,
          errorMessage: 'Thiếu dữ liệu phân tích để xác nhận vị trí.',
        };
      }

      const res = confirmStocktakeLocation(mockDomainRepository, {
        stocktakeId: activeDocument.id,
        warehouseId: activeWarehouseId,
        locationId: activeLocationId,
        analysis: workingAnalysis,
        confirmEmptyAfterInvalidRemoval:
          options?.confirmEmptyAfterInvalidRemoval,
        actor: activeActor,
      });

      if (res.success) {
        clearRecoveryCheckpoint({
          actorId: activeActor.actorId,
          warehouseId: activeWarehouseId,
          moduleId: 'P5',
          documentId: activeDocument.id,
        });
        setRecoverySavedAt(null);
        setRecoverySaveError(null);
        setPendingRecovery(null);
        // Clear working analysis synchronously BEFORE navigating back to detail so no false discard dialog opens
        setDetailViewedLocationId(activeLocationId);
        if (workingAnalysis.skuGroups.some((g) => g.primaryTab === 'VALID')) {
          setDetailResultTab('VALID');
        } else {
          setDetailResultTab('UNSCANNED');
        }
        setWorkingAnalysis(null);
        setEpcDetailTarget(null);
      }

      return res;
    }, [
      activeActor,
      activeWarehouseId,
      activeDocument,
      activeLocationId,
      workingAnalysis,
      setWorkingAnalysis,
    ]);

  const discardWorkingAnalysis = useCallback(() => {
    if (activeDocument && activeWarehouseId) {
      clearRecoveryCheckpoint({
        actorId: activeActor.actorId,
        warehouseId: activeWarehouseId,
        moduleId: 'P5',
        documentId: activeDocument.id,
      });
    }
    setRecoverySavedAt(null);
    setRecoverySaveError(null);
    setPendingRecovery(null);
    setWorkingAnalysis(null);
    setEpcDetailTarget(null);
  }, [activeActor.actorId, activeDocument, activeWarehouseId, setWorkingAnalysis]);

  const completeActiveDocument = useCallback((): StocktakeMutationResult => {
    if (!activeWarehouseId || !activeDocument) {
      return {
        success: false,
        errorMessage: 'Không tìm thấy phiếu kiểm kê để hoàn thành.',
      };
    }

    const injected = injectNextCompletionFailure
      ? 'Hoàn thành phiếu thất bại (lỗi mô phỏng có kiểm soát). Phiếu vẫn được giữ ở trạng thái Tạm.'
      : null;
    if (injectNextCompletionFailure) {
      setInjectNextCompletionFailure(false);
    }

    const res = completeStocktakeDocument(mockDomainRepository, {
      stocktakeId: activeDocument.id,
      warehouseId: activeWarehouseId,
      injectFailureReason: injected,
      actor: activeActor,
    });

    if (res.success) {
      clearRecoveryCheckpoint({
        actorId: activeActor.actorId,
        warehouseId: activeWarehouseId,
        moduleId: 'P5',
        documentId: activeDocument.id,
      });
      setRecoverySavedAt(null);
      setRecoverySaveError(null);
      setPendingRecovery(null);
      setWorkingAnalysis(null);
      setActiveLocationId(null);
      setEpcDetailTarget(null);
      setActiveSummaryTab('MATCHED');
    }

    return res;
  }, [
    activeActor,
    activeWarehouseId,
    activeDocument,
    injectNextCompletionFailure,
    setWorkingAnalysis,
  ]);

  const cancelActiveDraftStocktake = useCallback((): P5DraftCancellationResult => {
    if (!activeWarehouseId || !activeDocument) {
      return {
        success: false,
        errorCode: 'NOT_FOUND',
        message: 'Không tìm thấy phiếu kiểm kê để hủy.',
      };
    }

    const res = cancelStocktakeDocument(mockDomainRepository, {
      stocktakeId: activeDocument.id,
      warehouseId: activeWarehouseId,
      actor: activeActor,
    });

    if (res.success) {
      clearRecoveryCheckpoint({
        actorId: activeActor.actorId,
        warehouseId: activeWarehouseId,
        moduleId: 'P5',
        documentId: activeDocument.id,
      });
      setRecoverySavedAt(null);
      setRecoverySaveError(null);
      setPendingRecovery(null);
      setWorkingAnalysis(null);
      setActiveLocationId(null);
      setEpcDetailTarget(null);
      setHasPendingScanAttempt(false);
    }

    return res;
  }, [
    activeActor,
    activeDocument,
    activeWarehouseId,
    setHasPendingScanAttempt,
    setWorkingAnalysis,
  ]);

  const restorePendingRecovery = useCallback((): boolean => {
    if (!pendingRecovery || !pendingRecovery.compatibility.compatible) {
      return false;
    }
    const payload = pendingRecovery.checkpoint.recordedWorkingPayload;
    setActiveLocationId(payload.locationId);
    setWorkingAnalysis(payload.analysis);
    setRecoverySavedAt(pendingRecovery.checkpoint.recoverySavedAt);
    setRecoverySaveError(null);
    setPendingRecovery(null);
    showToast('Đã khôi phục kết quả quét kiểm kê chưa xác nhận từ thiết bị.');
    return true;
  }, [pendingRecovery, setWorkingAnalysis, showToast]);

  const discardPendingRecovery = useCallback(() => {
    if (!pendingRecovery) return;
    clearRecoveryCheckpointByKey(pendingRecovery.checkpoint.recoveryId);
    setPendingRecovery(null);
    setRecoverySavedAt(null);
    setRecoverySaveError(null);
    showToast('Đã bỏ dữ liệu khôi phục trên thiết bị.');
  }, [pendingRecovery, showToast]);

  const dismissRecoveryDialog = useCallback(() => {
    setPendingRecovery(null);
  }, []);

  const retrySaveRecovery = useCallback(() => {
    persistWorkingAnalysisRecovery(
      activeDocument,
      activeLocationId,
      workingAnalysis
    );
  }, [
    persistWorkingAnalysisRecovery,
    activeDocument,
    activeLocationId,
    workingAnalysis,
  ]);

  const saveIndicatorState = useMemo(() => {
    const lastBusinessSavedAt = activeDocument?.updatedAt ?? null;
    let status: DraftSaveIndicatorStatus = 'SAVED_DRAFT';
    if (recoverySaveError) {
      status = 'RECOVERY_FAILED';
    } else if (workingAnalysis) {
      status = recoverySavedAt ? 'UNSAVED_WITH_RECOVERY' : 'UNSAVED';
    } else if (lastBusinessSavedAt) {
      status = 'SAVED_DRAFT';
    } else {
      status = 'UNSAVED';
    }
    return {
      status,
      lastBusinessSavedAt,
      recoverySavedAt,
      errorMessage: recoverySaveError,
    };
  }, [
    activeDocument?.updatedAt,
    workingAnalysis,
    recoverySavedAt,
    recoverySaveError,
  ]);

  const openEpcDetail = useCallback((target: StocktakeEpcDetailTarget) => {
    setEpcDetailTarget(target);
  }, []);

  const closeEpcDetail = useCallback(() => {
    setEpcDetailTarget(null);
  }, []);

  const value = useMemo<StocktakeContextValue>(
    () => ({
      dataset,
      stocktakeDocuments,
      listSearchQuery,
      setListSearchQuery,
      listStatusTab,
      setListStatusTab,
      appliedFilters,
      setAppliedFilters,
      clearAppliedFilters,
      selectedCreateLocationIds,
      setCreateLocationScope,
      addCreateLocationId,
      removeCreateLocationId,
      clearCreateSetup,
      submitCreateStocktake,
      activeStocktakeId,
      activeDocument,
      activeLocationId,
      openStocktakeDocument,
      selectLocationForScan,
      createPreviewLocationId,
      setCreatePreviewLocationId,
      createPreviewTab,
      setCreatePreviewTab,
      detailViewedLocationId,
      setDetailViewedLocationId,
      detailResultTab,
      setDetailResultTab,
      workingAnalysis,
      activeResultTab,
      setActiveResultTab,
      activeSummaryTab,
      setActiveSummaryTab,
      analyzeCapturedBatch,
      removeWorkingInvalidEpcs,
      removeWorkingValidEpcs,
      removeConfirmedLocationValidEpcs,
      confirmWorkingLocationResult,
      discardWorkingAnalysis,
      completeActiveDocument,
      cancelActiveDraftStocktake,
      injectNextCompletionFailure,
      setInjectNextCompletionFailure,
      epcDetailTarget,
      openEpcDetail,
      closeEpcDetail,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      getLiveGuardState,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      toastMessage,
      showToast,
      clearToast,
      saveIndicatorState,
      pendingRecovery,
      restorePendingRecovery,
      discardPendingRecovery,
      dismissRecoveryDialog,
      retrySaveRecovery,
    }),
    [
      dataset,
      stocktakeDocuments,
      listSearchQuery,
      listStatusTab,
      appliedFilters,
      clearAppliedFilters,
      selectedCreateLocationIds,
      setCreateLocationScope,
      addCreateLocationId,
      removeCreateLocationId,
      clearCreateSetup,
      submitCreateStocktake,
      activeStocktakeId,
      activeDocument,
      activeLocationId,
      openStocktakeDocument,
      selectLocationForScan,
      createPreviewLocationId,
      createPreviewTab,
      detailViewedLocationId,
      detailResultTab,
      workingAnalysis,
      activeResultTab,
      activeSummaryTab,
      analyzeCapturedBatch,
      removeWorkingInvalidEpcs,
      removeWorkingValidEpcs,
      removeConfirmedLocationValidEpcs,
      confirmWorkingLocationResult,
      discardWorkingAnalysis,
      completeActiveDocument,
      cancelActiveDraftStocktake,
      injectNextCompletionFailure,
      epcDetailTarget,
      openEpcDetail,
      closeEpcDetail,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      getLiveGuardState,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      toastMessage,
      showToast,
      clearToast,
      saveIndicatorState,
      pendingRecovery,
      restorePendingRecovery,
      discardPendingRecovery,
      dismissRecoveryDialog,
      retrySaveRecovery,
    ]
  );

  return (
    <StocktakeContext.Provider value={value}>
      {children}
    </StocktakeContext.Provider>
  );
};

export function useStocktake(): StocktakeContextValue {
  const ctx = useContext(StocktakeContext);
  if (!ctx) {
    throw new Error('useStocktake must be used within a StocktakeProvider');
  }
  return ctx;
}
