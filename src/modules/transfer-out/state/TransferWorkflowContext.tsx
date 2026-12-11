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
  EMPTY_TRANSFER_FILTERS,
  MaterialEpcChange,
  RecordedEpc,
  TransferDocument,
  TransferGoodsType,
  TransferListFilters,
  TransferOrigin,
  TransferWorkingDraft,
} from '../../../domain/models/transfer';
import { SharedDomainDataset } from '../../../domain/models/types';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import { ensureP1MasterFixturesSeeded } from '../services/transferFixtureProvider';
import {
  commitP1ScanRecordAutoFix,
  completeTransferOutbound,
  createWorkingDraftFromDocument,
  createWorkingDraftFromSetup,
  getTransferDocumentById,
  getTransferDocumentsFromDataset,
  P1RecordScanAutoFixResult,
  saveTransferDraft,
  TransferMutationResult,
} from '../services/transferOutboundService';
import { TransferListStatusTab } from '../services/transferSelectors';

export interface EpcDetailNavigationContext {
  mode: 'VALID' | 'INVALID';
  skuKey: string;
  origin: 'EDITOR' | 'READONLY';
}

export interface PendingNavigationGuardRequest {
  kind: 'DIRTY_DRAFT' | 'PENDING_SCAN_ATTEMPT';
  onProceed: () => void;
}

export interface StaleReviewAlert {
  message: string;
  changes: MaterialEpcChange[];
}

export interface TransferWorkflowContextValue {
  dataset: SharedDomainDataset;
  transferDocuments: TransferDocument[];
  workingDraft: TransferWorkingDraft | null;
  readOnlyDocument: TransferDocument | null;
  epcDetailContext: EpcDetailNavigationContext | null;
  hasPendingScanAttempt: boolean;
  setHasPendingScanAttempt: (pending: boolean) => void;
  isMutating: boolean;
  staleReviewAlert: StaleReviewAlert | null;
  clearStaleReviewAlert: () => void;
  pendingNavigationGuard: PendingNavigationGuardRequest | null;
  requestGuardedNavigation: (
    kind: 'DIRTY_DRAFT' | 'PENDING_SCAN_ATTEMPT',
    onProceed: () => void
  ) => void;
  clearPendingNavigationGuard: () => void;
  listSearchQuery: string;
  setListSearchQuery: (q: string) => void;
  listStatusTab: TransferListStatusTab;
  setListStatusTab: (tab: TransferListStatusTab) => void;
  appliedFilters: TransferListFilters;
  setAppliedFilters: (filters: TransferListFilters) => void;
  clearAppliedFilters: () => void;
  toastMessage: string | null;
  showToast: (message: string) => void;
  clearToast: () => void;
  startNewTransfer: (
    sourceWarehouseId: string,
    destinationWarehouseId: string,
    goodsType: TransferGoodsType,
    options?: { transferOrigin?: TransferOrigin }
  ) => void;
  openDraftForEdit: (docId: string) => boolean;
  openReadOnlyDetail: (docId: string) => boolean;
  mergeRecordedEpcs: (incomingEpcs: RecordedEpc[]) => P1RecordScanAutoFixResult;
  removeInvalidEpcs: (epcCodes: string[]) => void;
  upsertNonRfidLine: (params: {
    skuId: string;
    skuCode: string;
    skuName: string;
    requestedQuantity: number;
    availableStock: number;
    unitValue: number;
  }) => void;
  removeNonRfidLine: (skuId: string) => void;
  saveDraft: () => TransferMutationResult;
  completeOutbound: () => TransferMutationResult;
  discardWorkingDraft: () => void;
  openEpcDetail: (ctx: EpcDetailNavigationContext) => void;
  closeEpcDetail: () => void;
}

const TransferWorkflowContext = createContext<
  TransferWorkflowContextValue | undefined
>(undefined);

export const TransferWorkflowProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { activeWarehouseId, registerSwitchGuard } = useWarehouseContext();
  const { activeActor } = useActorPermission();

  const [dataset, setDataset] = useState<SharedDomainDataset>(() =>
    mockDomainRepository.getSnapshot()
  );
  const [workingDraft, setWorkingDraft] = useState<TransferWorkingDraft | null>(
    null
  );
  const [readOnlyDocId, setReadOnlyDocId] = useState<string | null>(null);
  const [epcDetailContext, setEpcDetailContext] =
    useState<EpcDetailNavigationContext | null>(null);
  const [hasPendingScanAttempt, setHasPendingScanAttempt] =
    useState<boolean>(false);
  const [isMutating, setIsMutating] = useState<boolean>(false);
  const [staleReviewAlert, setStaleReviewAlert] =
    useState<StaleReviewAlert | null>(null);
  const [pendingNavigationGuard, setPendingNavigationGuard] =
    useState<PendingNavigationGuardRequest | null>(null);

  const [listSearchQuery, setListSearchQuery] = useState<string>('');
  const [listStatusTab, setListStatusTab] =
    useState<TransferListStatusTab>('ALL');
  const [appliedFilters, setAppliedFilters] = useState<TransferListFilters>(
    EMPTY_TRANSFER_FILTERS
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousWarehouseRef = useRef<string | null>(activeWarehouseId);
  const mutationBusyRef = useRef<boolean>(false);

  // Idempotently seed P1 master SKUs, EPCs, and Inventory once on mount and subscribe to live commits
  useEffect(() => {
    ensureP1MasterFixturesSeeded(mockDomainRepository);
    setDataset(mockDomainRepository.getSnapshot());
    const unsubscribe = mockDomainRepository.subscribe((nextSnapshot) => {
      setDataset(nextSnapshot);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const hasUnsavedChanges = Boolean(
    workingDraft?.isDirty || hasPendingScanAttempt
  );

  // Register warehouse switch guard while user has unsaved dirty changes or pending scan attempt (P1-F09)
  useEffect(() => {
    if (!hasUnsavedChanges) {
      return;
    }
    return registerSwitchGuard('p1-unsaved-draft', () => ({
      allowed: false,
      reason: hasPendingScanAttempt
        ? 'Phiên quét RFID đang có EPC chưa ghi nhận. Vui lòng ghi nhận hoặc hủy quét trước khi đổi kho.'
        : 'Phiếu chuyển hiện có thay đổi chưa lưu. Vui lòng lưu tạm hoặc hủy bỏ trước khi đổi kho.',
    }));
  }, [hasUnsavedChanges, hasPendingScanAttempt, registerSwitchGuard]);

  // Register beforeunload guard when closing/refreshing browser with dirty draft or unrecorded scan (P1-F09)
  useEffect(() => {
    if (typeof window === 'undefined' || !hasUnsavedChanges) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [hasUnsavedChanges]);

  // Reset transient P1 workflow state cleanly when active warehouse changes
  useEffect(() => {
    if (previousWarehouseRef.current !== activeWarehouseId) {
      previousWarehouseRef.current = activeWarehouseId;
      setWorkingDraft(null);
      setReadOnlyDocId(null);
      setEpcDetailContext(null);
      setHasPendingScanAttempt(false);
      setStaleReviewAlert(null);
      setPendingNavigationGuard(null);
      setListSearchQuery('');
      setListStatusTab('ALL');
      setAppliedFilters(EMPTY_TRANSFER_FILTERS);
    }
  }, [activeWarehouseId]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  const clearToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastMessage(null);
  }, []);

  const clearStaleReviewAlert = useCallback(() => {
    setStaleReviewAlert(null);
  }, []);

  const requestGuardedNavigation = useCallback(
    (
      kind: 'DIRTY_DRAFT' | 'PENDING_SCAN_ATTEMPT',
      onProceed: () => void
    ) => {
      setPendingNavigationGuard({ kind, onProceed });
    },
    []
  );

  const clearPendingNavigationGuard = useCallback(() => {
    setPendingNavigationGuard(null);
  }, []);

  const transferDocuments = useMemo(
    () => getTransferDocumentsFromDataset(dataset),
    [dataset]
  );

  const readOnlyDocument = useMemo(() => {
    if (!readOnlyDocId) return null;
    return transferDocuments.find((doc) => doc.id === readOnlyDocId) ?? null;
  }, [readOnlyDocId, transferDocuments]);

  const startNewTransfer = useCallback(
    (
      sourceWarehouseId: string,
      destinationWarehouseId: string,
      goodsType: TransferGoodsType,
      options?: { transferOrigin?: TransferOrigin }
    ) => {
      const nextDraft = createWorkingDraftFromSetup(
        sourceWarehouseId,
        destinationWarehouseId,
        goodsType,
        activeActor,
        options
      );
      setWorkingDraft(nextDraft);
      setReadOnlyDocId(null);
      setEpcDetailContext(null);
      setHasPendingScanAttempt(false);
      setStaleReviewAlert(null);
    },
    [activeActor]
  );

  const openDraftForEdit = useCallback((docId: string): boolean => {
    const doc = getTransferDocumentById(mockDomainRepository, docId);
    if (!doc) return false;
    try {
      const liveSnapshot = mockDomainRepository.getSnapshot();
      const draft = createWorkingDraftFromDocument(doc, liveSnapshot);
      setWorkingDraft(draft);
      setReadOnlyDocId(null);
      setEpcDetailContext(null);
      setHasPendingScanAttempt(false);
      setStaleReviewAlert(null);
      return true;
    } catch {
      return false;
    }
  }, []);

  const openReadOnlyDetail = useCallback((docId: string): boolean => {
    const doc = getTransferDocumentById(mockDomainRepository, docId);
    if (!doc) return false;
    setReadOnlyDocId(doc.id);
    setWorkingDraft(null);
    setEpcDetailContext(null);
    setHasPendingScanAttempt(false);
    setStaleReviewAlert(null);
    return true;
  }, []);

  const mergeRecordedEpcs = useCallback(
    (incomingEpcs: RecordedEpc[]): P1RecordScanAutoFixResult => {
      if (!workingDraft) {
        return {
          success: false,
          errorCode: 'NO_VALID_ITEMS',
          errorMessage: 'Không có phiếu chuyển đang thao tác.',
          mergedRecordedEpcs: [],
          autoFixedCount: 0,
        };
      }
      if (incomingEpcs.length === 0) {
        return {
          success: true,
          mergedRecordedEpcs: workingDraft.recordedEpcs,
          autoFixedCount: 0,
        };
      }

      const commitRes = commitP1ScanRecordAutoFix(mockDomainRepository, {
        workingOperationId: workingDraft.workingOperationId,
        sourceWarehouseId: workingDraft.sourceWarehouseId,
        currentDocumentId: workingDraft.documentId,
        currentDocumentCode: workingDraft.documentCode,
        transferOrigin: workingDraft.transferOrigin,
        existingRecordedEpcs: workingDraft.recordedEpcs,
        incomingEpcs,
        actor: activeActor,
      });

      if (!commitRes.success) {
        showToast(
          commitRes.errorMessage ??
            'Không thể ghi nhận phiên quét do lỗi lưu trữ hoặc phân quyền.'
        );
        return commitRes;
      }

      setStaleReviewAlert(null);
      setHasPendingScanAttempt(false);
      setWorkingDraft((prev) =>
        prev
          ? {
              ...prev,
              recordedEpcs: commitRes.mergedRecordedEpcs,
              isDirty: true,
            }
          : prev
      );
      if (commitRes.autoFixedCount > 0) {
        showToast(
          `Đã ghi nhận và tự động điều chỉnh bền vững ${commitRes.autoFixedCount} EPC.`
        );
      }
      return commitRes;
    },
    [workingDraft, activeActor, showToast]
  );

  const removeInvalidEpcs = useCallback((epcCodes: string[]) => {
    if (epcCodes.length === 0) return;
    setStaleReviewAlert(null);
    const removalSet = new Set(epcCodes.map((code) => code.trim().toUpperCase()));
    setWorkingDraft((prev) => {
      if (!prev) return prev;
      const remaining = prev.recordedEpcs.filter(
        (epc) => !removalSet.has(epc.epcCode.trim().toUpperCase())
      );
      return {
        ...prev,
        recordedEpcs: remaining,
        isDirty: true,
      };
    });
  }, []);

  const upsertNonRfidLine = useCallback(
    (params: {
      skuId: string;
      skuCode: string;
      skuName: string;
      requestedQuantity: number;
      availableStock: number;
      unitValue: number;
    }) => {
      setWorkingDraft((prev) => {
        if (!prev) return prev;
        const existingIdx = prev.nonRfidLines.findIndex(
          (l) => l.skuId === params.skuId
        );
        const nextLine = {
          skuId: params.skuId,
          skuCode: params.skuCode,
          skuName: params.skuName,
          requestedQuantity: params.requestedQuantity,
          inventorySnapshotAtCreation: params.availableStock,
          unitValueSnapshot: params.unitValue,
        };
        const nextLines = [...prev.nonRfidLines];
        if (existingIdx >= 0) {
          nextLines[existingIdx] = nextLine;
        } else {
          nextLines.push(nextLine);
        }
        return {
          ...prev,
          nonRfidLines: nextLines,
          isDirty: true,
        };
      });
      showToast(
        `Đã thêm ${params.requestedQuantity} sản phẩm ${params.skuName}`
      );
    },
    [showToast]
  );

  const removeNonRfidLine = useCallback((skuId: string) => {
    setWorkingDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        nonRfidLines: prev.nonRfidLines.filter((l) => l.skuId !== skuId),
        isDirty: true,
      };
    });
  }, []);

  const saveDraft = useCallback((): TransferMutationResult => {
    if (!workingDraft) {
      return {
        success: false,
        errorCode: 'NO_VALID_ITEMS',
        errorMessage: 'Không có phiếu chuyển đang thao tác.',
      };
    }
    if (mutationBusyRef.current) {
      return {
        success: false,
        errorCode: 'TRANSACTION_FAILED',
        errorMessage: 'Đang xử lý yêu cầu lưu phiếu, vui lòng chờ.',
      };
    }

    mutationBusyRef.current = true;
    setIsMutating(true);
    try {
      const result = saveTransferDraft(
        mockDomainRepository,
        workingDraft,
        activeActor
      );
      if (result.success) {
        setWorkingDraft(null);
        setEpcDetailContext(null);
        setHasPendingScanAttempt(false);
        setStaleReviewAlert(null);
      }
      return result;
    } finally {
      mutationBusyRef.current = false;
      setIsMutating(false);
    }
  }, [workingDraft, activeActor]);

  const completeOutbound = useCallback((): TransferMutationResult => {
    if (!workingDraft) {
      return {
        success: false,
        errorCode: 'NO_VALID_ITEMS',
        errorMessage: 'Không có phiếu chuyển đang thao tác.',
      };
    }
    if (mutationBusyRef.current) {
      return {
        success: false,
        errorCode: 'TRANSACTION_FAILED',
        errorMessage: 'Đang xử lý yêu cầu hoàn thành phiếu, vui lòng chờ.',
      };
    }

    mutationBusyRef.current = true;
    setIsMutating(true);
    try {
      const result = completeTransferOutbound(
        mockDomainRepository,
        workingDraft,
        activeActor,
        { hasPendingScanAttempt }
      );
      if (result.success) {
        setWorkingDraft(null);
        setEpcDetailContext(null);
        setHasPendingScanAttempt(false);
        setStaleReviewAlert(null);
      } else if (
        result.errorCode === 'STALE_EPC_VALIDATION_REQUIRES_REVIEW' &&
        result.refreshedEpcs
      ) {
        // P1-F07: Refresh working draft EPC classifications so operator sees updated correction/error state
        setWorkingDraft((prev) =>
          prev
            ? {
                ...prev,
                recordedEpcs: result.refreshedEpcs!,
              }
            : prev
        );
        setStaleReviewAlert({
          message:
            result.errorMessage ??
            'Trạng thái EPC đã thay đổi kể từ lần quét gần nhất. Vui lòng kiểm tra lại trước khi hoàn thành.',
          changes: result.materialChanges ?? [],
        });
      } else if (
        result.errorCode === 'TRANSFER_ALREADY_DISPATCHED' &&
        result.document
      ) {
        // P1-F03: Already dispatched cleanly — clear stale draft state
        setWorkingDraft(null);
        setEpcDetailContext(null);
        setHasPendingScanAttempt(false);
        setStaleReviewAlert(null);
      }
      return result;
    } finally {
      mutationBusyRef.current = false;
      setIsMutating(false);
    }
  }, [workingDraft, hasPendingScanAttempt, activeActor]);

  const discardWorkingDraft = useCallback(() => {
    setWorkingDraft(null);
    setEpcDetailContext(null);
    setHasPendingScanAttempt(false);
    setStaleReviewAlert(null);
  }, []);

  const clearAppliedFilters = useCallback(() => {
    setAppliedFilters(EMPTY_TRANSFER_FILTERS);
  }, []);

  const openEpcDetail = useCallback((ctx: EpcDetailNavigationContext) => {
    setEpcDetailContext(ctx);
  }, []);

  const closeEpcDetail = useCallback(() => {
    setEpcDetailContext(null);
  }, []);

  const value = useMemo<TransferWorkflowContextValue>(
    () => ({
      dataset,
      transferDocuments,
      workingDraft,
      readOnlyDocument,
      epcDetailContext,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      isMutating,
      staleReviewAlert,
      clearStaleReviewAlert,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      listSearchQuery,
      setListSearchQuery,
      listStatusTab,
      setListStatusTab,
      appliedFilters,
      setAppliedFilters,
      clearAppliedFilters,
      toastMessage,
      showToast,
      clearToast,
      startNewTransfer,
      openDraftForEdit,
      openReadOnlyDetail,
      mergeRecordedEpcs,
      removeInvalidEpcs,
      upsertNonRfidLine,
      removeNonRfidLine,
      saveDraft,
      completeOutbound,
      discardWorkingDraft,
      openEpcDetail,
      closeEpcDetail,
    }),
    [
      dataset,
      transferDocuments,
      workingDraft,
      readOnlyDocument,
      epcDetailContext,
      hasPendingScanAttempt,
      isMutating,
      staleReviewAlert,
      clearStaleReviewAlert,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      listSearchQuery,
      listStatusTab,
      appliedFilters,
      clearAppliedFilters,
      toastMessage,
      showToast,
      clearToast,
      startNewTransfer,
      openDraftForEdit,
      openReadOnlyDetail,
      mergeRecordedEpcs,
      removeInvalidEpcs,
      upsertNonRfidLine,
      removeNonRfidLine,
      saveDraft,
      completeOutbound,
      discardWorkingDraft,
      openEpcDetail,
      closeEpcDetail,
    ]
  );

  return (
    <TransferWorkflowContext.Provider value={value}>
      {children}
    </TransferWorkflowContext.Provider>
  );
};

export function useTransferWorkflow(): TransferWorkflowContextValue {
  const ctx = useContext(TransferWorkflowContext);
  if (!ctx) {
    throw new Error(
      'useTransferWorkflow must be used within a TransferWorkflowProvider'
    );
  }
  return ctx;
}
