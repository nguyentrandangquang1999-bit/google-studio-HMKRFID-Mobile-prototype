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
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import { validateLeafDestinationLocation } from '../../location-transfer/services/locationHierarchyService';
import { removeInvalidObservationsFromAnalysis } from '../services/stocktakeDiscrepancyAnalyzer';
import {
  LiveStocktakeGuardState,
  StocktakeNavigationBlockReason,
} from '../services/stocktakeNavigationGuard';
import {
  completeStocktakeDocument,
  confirmStocktakeLocation,
  createStocktakeDocument,
  recordAndAnalyzeStocktakeLocation,
  RecordStocktakeLocationResult,
  StocktakeDuplicateResolution,
  StocktakeMutationResult,
} from '../services/stocktakeWorkflowService';

export type StocktakeEpcDetailOrigin = 'RESULTS' | 'SUMMARY';

export interface StocktakeEpcDetailTarget {
  origin: StocktakeEpcDetailOrigin;
  stocktakeId: string;
  locationId: string;
  skuKey: string;
  /** Default tab when opening shortage detail */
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

  // Create setup multi-location selection state
  selectedCreateLocationIds: string[];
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
  confirmWorkingLocationResult: (options?: {
    confirmEmptyAfterInvalidRemoval?: boolean;
  }) => StocktakeMutationResult;
  discardWorkingAnalysis: () => void;

  // Final document completion
  completeActiveDocument: () => StocktakeMutationResult;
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
    setActiveStocktakeId(null);
    setActiveLocationId(null);
    setWorkingAnalysisState(null);
    hasUnconfirmedAnalysisRef.current = false;
    setHasPendingScanAttemptState(false);
    hasPendingScanAttemptRef.current = false;
    setEpcDetailTarget(null);
    setListSearchQuery('');
    setListStatusTab('ALL');
    setAppliedFilters(EMPTY_STOCKTAKE_FILTERS);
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

  const clearAppliedFilters = useCallback(() => {
    setAppliedFilters(EMPTY_STOCKTAKE_FILTERS);
  }, []);

  // Multi-location selection (manual dropdown + QR share one canonical deduplicated list)
  const addCreateLocationId = useCallback(
    (locationId: string) => {
      if (!activeWarehouseId) {
        return { added: false, errorMessage: 'Chưa chọn kho làm việc.' };
      }
      const check = validateLeafDestinationLocation(
        dataset,
        locationId,
        activeWarehouseId
      );
      if (!check.valid || !check.hierarchy) {
        return {
          added: false,
          errorMessage:
            check.errorMessage ?? 'Vị trí không hợp lệ cho kho hiện tại.',
        };
      }
      let wasDuplicate = false;
      setSelectedCreateLocationIds((prev) => {
        if (prev.includes(check.hierarchy!.binId)) {
          wasDuplicate = true;
          return prev;
        }
        return [...prev, check.hierarchy!.binId];
      });
      if (wasDuplicate) {
        return {
          added: false,
          duplicate: true,
          errorMessage: 'Vị trí này đã có trong danh sách cần kiểm.',
        };
      }
      return { added: true };
    },
    [activeWarehouseId, dataset]
  );

  const removeCreateLocationId = useCallback((locationId: string) => {
    setSelectedCreateLocationIds((prev) =>
      prev.filter((id) => id !== locationId)
    );
  }, []);

  const clearCreateSetup = useCallback(() => {
    setSelectedCreateLocationIds([]);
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
        setActiveStocktakeId(res.document.id);
        setActiveLocationId(null);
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
      setActiveLocationId(null);
      setWorkingAnalysis(null);
      setEpcDetailTarget(null);
      setActiveSummaryTab('MATCHED');
      return found;
    },
    [activeWarehouseId, stocktakeDocuments, setWorkingAnalysis]
  );

  const selectLocationForScan = useCallback(
    (locationId: string): boolean => {
      if (!activeDocument || activeDocument.status !== StocktakeStatus.DRAFT) {
        return false;
      }
      const exists = activeDocument.selectedLocations.some(
        (l) => l.locationId === locationId
      );
      if (!exists) return false;
      setActiveLocationId(locationId);
      setWorkingAnalysis(null);
      setEpcDetailTarget(null);
      return true;
    },
    [activeDocument, setWorkingAnalysis]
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
      if (!activeDocument || !activeLocationId || !workingAnalysis) return;
      const locationEntry = activeDocument.selectedLocations.find(
        (l) => l.locationId === activeLocationId
      );
      if (!locationEntry) return;

      const freshDataset = mockDomainRepository.getSnapshot();
      const updated = removeInvalidObservationsFromAnalysis(
        freshDataset,
        activeDocument,
        locationEntry,
        workingAnalysis,
        epcCodes
      );
      setWorkingAnalysis(updated);
    },
    [activeDocument, activeLocationId, workingAnalysis, setWorkingAnalysis]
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
        // Clear working analysis synchronously BEFORE navigating back to detail so no false discard dialog opens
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
    setWorkingAnalysis(null);
    setEpcDetailTarget(null);
  }, [setWorkingAnalysis]);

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
      addCreateLocationId,
      removeCreateLocationId,
      clearCreateSetup,
      submitCreateStocktake,
      activeStocktakeId,
      activeDocument,
      activeLocationId,
      openStocktakeDocument,
      selectLocationForScan,
      workingAnalysis,
      activeResultTab,
      setActiveResultTab,
      activeSummaryTab,
      setActiveSummaryTab,
      analyzeCapturedBatch,
      removeWorkingInvalidEpcs,
      confirmWorkingLocationResult,
      discardWorkingAnalysis,
      completeActiveDocument,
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
    }),
    [
      dataset,
      stocktakeDocuments,
      listSearchQuery,
      listStatusTab,
      appliedFilters,
      clearAppliedFilters,
      selectedCreateLocationIds,
      addCreateLocationId,
      removeCreateLocationId,
      clearCreateSetup,
      submitCreateStocktake,
      activeStocktakeId,
      activeDocument,
      activeLocationId,
      openStocktakeDocument,
      selectLocationForScan,
      workingAnalysis,
      activeResultTab,
      activeSummaryTab,
      analyzeCapturedBatch,
      removeWorkingInvalidEpcs,
      confirmWorkingLocationResult,
      discardWorkingAnalysis,
      completeActiveDocument,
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
