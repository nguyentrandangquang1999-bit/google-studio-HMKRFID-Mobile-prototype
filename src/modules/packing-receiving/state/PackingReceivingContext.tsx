/**
 * Phase 06 & Phase 07 R2.0 — P10: Packing List & Supplier Receiving State Provider
 * Manages reactive SharedDomainDataset subscription, one-time non-destructive P10 & Phase 07 seeding,
 * working receipt edits (RFID & Non-RFID), durable LOST Auto-Fix at Ghi nhận, draft save/reload,
 * atomic completion, navigation guard state (FINAL-F05), PL Detail origin routing (FINAL-F06),
 * contextual P4 Radar UI state preservation, and transient toast notifications.
 */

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
  isPackingListDocument,
  isSupplierReceivingDocument,
  PackingListDocument,
  SupplierReceivingDocument,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import { SharedDomainDataset } from '../../../domain/models/types';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import {
  getPackingListsFromDataset,
  getSupplierReceivingDocumentsFromDataset,
} from '../services/packingListReadModel';
import { ensureP10FixturesSeeded } from '../services/packingReceivingFixtureProvider';
import { P10NavigationGuardReason } from '../services/receivingNavigationGuard';
import { EvaluatedReceivingScanResult } from '../services/receivingTagEligibilityPolicy';
import {
  CompleteSupplierReceivingResult,
  completeSupplierReceivingDocument,
} from '../services/supplierReceivingCompletionService';
import {
  applyScanCaptureToWorkingReceipt,
  CommitReceivingScanWithAutoFixResult,
  commitReceivingScanCaptureWithAutoFix,
  createWorkingReceivingDocument,
  resolveInvalidObservationInWorkingReceipt,
  SaveSupplierReceivingDraftResult,
  saveSupplierReceivingDraft,
  setNonRfidLineQuantityInWorkingReceipt,
  unassignAcceptedEpcFromWorkingReceipt,
} from '../services/supplierReceivingDraftService';

export interface P10PendingNavigationGuard {
  kind: P10NavigationGuardReason;
  onProceed: () => void;
}

export interface P10ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'info' | 'error';
}

export type P10ReceiptEntryOrigin = 'PL_DETAIL' | 'RECEIVING_LIST';
export type P10PlDetailBackOrigin = 'PACKING_LISTS' | 'RECEIVING_LIST';

export interface P10LiveGuardState {
  hasDirtyReceipt: boolean;
  hasPendingScanAttempt: boolean;
  hasPendingQuantityEdit: boolean;
}

export interface P10EpcDetailUiState {
  lineId: string | null;
  activeTab: 'VALID' | 'INVALID';
  searchQuery: string;
  strictEditSnapshot: SupplierReceivingDocument | null;
}

const DEFAULT_EPC_DETAIL_UI_STATE: P10EpcDetailUiState = {
  lineId: null,
  activeTab: 'VALID',
  searchQuery: '',
  strictEditSnapshot: null,
};

interface PackingReceivingContextValue {
  dataset: SharedDomainDataset;
  packingLists: PackingListDocument[];
  receivingDocuments: SupplierReceivingDocument[];
  selectedPackingListId: string | null;
  selectedPackingList: PackingListDocument | null;
  scopedReceivingPlId: string | null;
  plDetailBackOrigin: P10PlDetailBackOrigin;
  setPlDetailBackOrigin: (origin: P10PlDetailBackOrigin) => void;
  workingReceipt: SupplierReceivingDocument | null;
  workingReceiptDirty: boolean;
  activeReceiptLineId: string | null;
  receiptEntryOrigin: P10ReceiptEntryOrigin;
  epcDetailStrictEditMode: boolean;
  setEpcDetailStrictEditMode: (enabled: boolean) => void;
  epcDetailUiState: P10EpcDetailUiState;
  setEpcDetailUiState: React.Dispatch<React.SetStateAction<P10EpcDetailUiState>>;
  simulateNextCommitFailure: boolean;
  setSimulateNextCommitFailure: (enabled: boolean) => void;
  toast: P10ToastMessage | null;
  showToast: (text: string, tone?: 'success' | 'info' | 'error') => void;
  dismissToast: () => void;
  pendingNavigationGuard: P10PendingNavigationGuard | null;
  getLiveGuardState: () => P10LiveGuardState;
  setHasPendingScanAttempt: (pending: boolean) => void;
  setHasPendingQuantityEdit: (pending: boolean) => void;
  requestGuardedNavigation: (
    kind: P10NavigationGuardReason,
    onProceed: () => void
  ) => void;
  clearPendingNavigationGuard: () => void;
  selectPackingList: (plId: string | null) => void;
  setScopedReceivingPlId: (plId: string | null) => void;
  openNewReceiptFromPackingList: (
    pl: PackingListDocument,
    receivingType: SupplierReceivingType,
    origin: P10ReceiptEntryOrigin
  ) => SupplierReceivingDocument;
  openExistingReceipt: (
    receiptId: string,
    origin?: P10ReceiptEntryOrigin
  ) => SupplierReceivingDocument | null;
  selectActiveReceiptLine: (packingListLineId: string | null) => void;
  applyScanToActiveLine: (params: {
    packingListLineId: string;
    evaluation: EvaluatedReceivingScanResult;
    sessionId: string;
    rawCount: number;
  }) => void;
  commitScanToActiveLine: (params: {
    packingListLineId: string;
    evaluation: EvaluatedReceivingScanResult;
    sessionId: string;
    rawCount: number;
    rawValues?: string[];
  }) => CommitReceivingScanWithAutoFixResult;
  unassignEpcCandidate: (
    packingListLineId: string,
    candidateId: string
  ) => void;
  resolveInvalidObservation: (
    packingListLineId: string,
    observationId: string
  ) => void;
  restoreWorkingReceiptSnapshot: (snapshot: SupplierReceivingDocument) => void;
  setNonRfidQuantity: (packingListLineId: string, quantity: number) => void;
  saveCurrentDraft: () => SaveSupplierReceivingDraftResult;
  completeCurrentReceipt: (params: {
    completionOperationId: string;
    reviewedCompletionSignature: string;
  }) => CompleteSupplierReceivingResult;
  discardWorkingEdits: () => void;
}

const PackingReceivingContext =
  createContext<PackingReceivingContextValue | null>(null);

export const PackingReceivingProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { activeWarehouse } = useWarehouseContext();
  const { activeActor } = useActorPermission();

  const [dataset, setDataset] = useState<SharedDomainDataset>(() => {
    ensureP10FixturesSeeded(mockDomainRepository);
    return mockDomainRepository.getSnapshot();
  });

  useEffect(() => {
    ensureP10FixturesSeeded(mockDomainRepository);
    setDataset(mockDomainRepository.getSnapshot());
    const unsub = mockDomainRepository.subscribe((next) => {
      setDataset(next);
    });
    return unsub;
  }, []);

  const [selectedPackingListId, setSelectedPackingListId] = useState<
    string | null
  >(null);
  const [scopedReceivingPlId, setScopedReceivingPlId] = useState<string | null>(
    null
  );
  const [plDetailBackOrigin, setPlDetailBackOrigin] =
    useState<P10PlDetailBackOrigin>('PACKING_LISTS');
  const [workingReceipt, setWorkingReceipt] =
    useState<SupplierReceivingDocument | null>(null);
  const [workingReceiptDirty, setWorkingReceiptDirty] = useState(false);
  const [activeReceiptLineId, setActiveReceiptLineId] = useState<string | null>(
    null
  );
  const [receiptEntryOrigin, setReceiptEntryOrigin] =
    useState<P10ReceiptEntryOrigin>('RECEIVING_LIST');
  const [epcDetailStrictEditMode, setEpcDetailStrictEditMode] = useState(false);
  const [epcDetailUiState, setEpcDetailUiState] =
    useState<P10EpcDetailUiState>(DEFAULT_EPC_DETAIL_UI_STATE);
  const [simulateNextCommitFailure, setSimulateNextCommitFailure] =
    useState(false);
  const [toast, setToast] = useState<P10ToastMessage | null>(null);
  const [pendingNavigationGuard, setPendingNavigationGuard] =
    useState<P10PendingNavigationGuard | null>(null);

  const dirtyRef = useRef(false);
  const pendingScanRef = useRef(false);
  const pendingQtyEditRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastSeqRef = useRef(0);

  const setDirtySync = useCallback((dirty: boolean) => {
    dirtyRef.current = dirty;
    setWorkingReceiptDirty(dirty);
  }, []);

  const setHasPendingScanAttempt = useCallback((pending: boolean) => {
    pendingScanRef.current = pending;
  }, []);

  const setHasPendingQuantityEdit = useCallback((pending: boolean) => {
    pendingQtyEditRef.current = pending;
  }, []);

  const getLiveGuardState = useCallback<() => P10LiveGuardState>(
    () => ({
      hasDirtyReceipt: dirtyRef.current,
      hasPendingScanAttempt: pendingScanRef.current,
      hasPendingQuantityEdit: pendingQtyEditRef.current,
    }),
    []
  );

  const showToast = useCallback(
    (text: string, tone: 'success' | 'info' | 'error' = 'success') => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      toastSeqRef.current += 1;
      setToast({ id: toastSeqRef.current, text, tone });
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 3600);
    },
    []
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Reset transient P10 working state when active warehouse switches
  const prevWarehouseRef = useRef<string | null>(activeWarehouse?.id ?? null);
  useEffect(() => {
    const nextWh = activeWarehouse?.id ?? null;
    if (prevWarehouseRef.current !== nextWh) {
      prevWarehouseRef.current = nextWh;
      setSelectedPackingListId(null);
      setScopedReceivingPlId(null);
      setPlDetailBackOrigin('PACKING_LISTS');
      setWorkingReceipt(null);
      setActiveReceiptLineId(null);
      setEpcDetailUiState(DEFAULT_EPC_DETAIL_UI_STATE);
      setDirtySync(false);
      setHasPendingScanAttempt(false);
      setHasPendingQuantityEdit(false);
      setPendingNavigationGuard(null);
    }
  }, [
    activeWarehouse?.id,
    setDirtySync,
    setHasPendingScanAttempt,
    setHasPendingQuantityEdit,
  ]);

  const packingLists = useMemo(
    () => getPackingListsFromDataset(dataset),
    [dataset]
  );

  const receivingDocuments = useMemo(
    () => getSupplierReceivingDocumentsFromDataset(dataset),
    [dataset]
  );

  const selectedPackingList = useMemo(() => {
    if (!selectedPackingListId) return null;
    const found = dataset.packingLists.find(
      (doc) => isPackingListDocument(doc) && doc.id === selectedPackingListId
    );
    return found && isPackingListDocument(found) ? found : null;
  }, [dataset.packingLists, selectedPackingListId]);

  const requestGuardedNavigation = useCallback(
    (kind: P10NavigationGuardReason, onProceed: () => void) => {
      setPendingNavigationGuard({ kind, onProceed });
    },
    []
  );

  const clearPendingNavigationGuard = useCallback(() => {
    setPendingNavigationGuard(null);
  }, []);

  const selectActiveReceiptLine = useCallback(
    (packingListLineId: string | null) => {
      setActiveReceiptLineId(packingListLineId);
      setEpcDetailUiState((prev) =>
        prev.lineId === packingListLineId
          ? prev
          : {
              lineId: packingListLineId,
              activeTab: 'VALID',
              searchQuery: '',
              strictEditSnapshot: null,
            }
      );
    },
    []
  );

  const openNewReceiptFromPackingList = useCallback(
    (
      pl: PackingListDocument,
      receivingType: SupplierReceivingType,
      origin: P10ReceiptEntryOrigin
    ): SupplierReceivingDocument => {
      const existing = getSupplierReceivingDocumentsFromDataset(
        mockDomainRepository.getSnapshot()
      );
      const fresh = createWorkingReceivingDocument({
        packingList: pl,
        receivingType,
        existingReceipts: existing,
        actorId: activeActor.actorId,
        actorName: activeActor.actorName,
      });
      setSelectedPackingListId(pl.id);
      setReceiptEntryOrigin(origin);
      setWorkingReceipt(fresh);
      setActiveReceiptLineId(null);
      setEpcDetailUiState(DEFAULT_EPC_DETAIL_UI_STATE);
      setDirtySync(false);
      setHasPendingScanAttempt(false);
      setHasPendingQuantityEdit(false);
      return fresh;
    },
    [
      activeActor.actorId,
      activeActor.actorName,
      setDirtySync,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
    ]
  );

  const openExistingReceipt = useCallback(
    (
      receiptId: string,
      origin: P10ReceiptEntryOrigin = 'RECEIVING_LIST'
    ): SupplierReceivingDocument | null => {
      const latest = mockDomainRepository.getSnapshot();
      const found = latest.receivingDocuments.find(
        (doc) => isSupplierReceivingDocument(doc) && doc.id === receiptId
      );
      if (!found || !isSupplierReceivingDocument(found)) {
        return null;
      }
      setSelectedPackingListId(found.packingListId);
      setReceiptEntryOrigin(origin);
      setWorkingReceipt(found);
      setActiveReceiptLineId(null);
      setEpcDetailUiState(DEFAULT_EPC_DETAIL_UI_STATE);
      setDirtySync(false);
      setHasPendingScanAttempt(false);
      setHasPendingQuantityEdit(false);
      return found;
    },
    [setDirtySync, setHasPendingScanAttempt, setHasPendingQuantityEdit]
  );

  const applyScanToActiveLine = useCallback(
    (params: {
      packingListLineId: string;
      evaluation: EvaluatedReceivingScanResult;
      sessionId: string;
      rawCount: number;
    }) => {
      setWorkingReceipt((prev) => {
        if (!prev || prev.status !== SupplierReceivingStatus.DRAFT) return prev;
        return applyScanCaptureToWorkingReceipt({
          receipt: prev,
          packingListLineId: params.packingListLineId,
          evaluation: params.evaluation,
          sessionId: params.sessionId,
          rawCount: params.rawCount,
        });
      });
      setDirtySync(true);
      setHasPendingScanAttempt(false);
    },
    [setDirtySync, setHasPendingScanAttempt]
  );

  const commitScanToActiveLine = useCallback(
    (params: {
      packingListLineId: string;
      evaluation: EvaluatedReceivingScanResult;
      sessionId: string;
      rawCount: number;
      rawValues?: string[];
    }): CommitReceivingScanWithAutoFixResult => {
      if (
        !workingReceipt ||
        workingReceipt.status !== SupplierReceivingStatus.DRAFT ||
        !activeWarehouse
      ) {
        return {
          success: false,
          updatedReceipt: workingReceipt as SupplierReceivingDocument,
          acceptedCount: 0,
          newlyInvalidCount: 0,
          autoFixedCount: 0,
          errorCode: 'NO_ACTIVE_RECEIPT',
          errorMessage: 'Không có phiếu nhập nháp đang mở để ghi nhận.',
        };
      }

      const res = commitReceivingScanCaptureWithAutoFix(mockDomainRepository, {
        workingReceipt,
        packingListLineId: params.packingListLineId,
        evaluation: params.evaluation,
        sessionId: params.sessionId,
        rawCount: params.rawCount,
        rawValues: params.rawValues,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
      });

      if (res.success) {
        if (!res.emptySession) {
          setWorkingReceipt(res.updatedReceipt);
          setDirtySync(true);
        }
        setHasPendingScanAttempt(false);
      }
      return res;
    },
    [
      workingReceipt,
      activeWarehouse,
      activeActor,
      setDirtySync,
      setHasPendingScanAttempt,
    ]
  );

  const unassignEpcCandidate = useCallback(
    (packingListLineId: string, candidateId: string) => {
      setWorkingReceipt((prev) => {
        if (!prev || prev.status !== SupplierReceivingStatus.DRAFT) return prev;
        return unassignAcceptedEpcFromWorkingReceipt(
          prev,
          packingListLineId,
          candidateId
        );
      });
      setDirtySync(true);
    },
    [setDirtySync]
  );

  const resolveInvalidObservation = useCallback(
    (packingListLineId: string, observationId: string) => {
      setWorkingReceipt((prev) => {
        if (!prev || prev.status !== SupplierReceivingStatus.DRAFT) return prev;
        return resolveInvalidObservationInWorkingReceipt(
          prev,
          packingListLineId,
          observationId
        );
      });
      setDirtySync(true);
    },
    [setDirtySync]
  );

  const restoreWorkingReceiptSnapshot = useCallback(
    (snapshot: SupplierReceivingDocument) => {
      setWorkingReceipt(snapshot);
    },
    []
  );

  const setNonRfidQuantity = useCallback(
    (packingListLineId: string, quantity: number) => {
      setWorkingReceipt((prev) => {
        if (!prev || prev.status !== SupplierReceivingStatus.DRAFT) return prev;
        return setNonRfidLineQuantityInWorkingReceipt(
          prev,
          packingListLineId,
          quantity
        );
      });
      setDirtySync(true);
      setHasPendingQuantityEdit(false);
    },
    [setDirtySync, setHasPendingQuantityEdit]
  );

  const saveCurrentDraft = useCallback((): SaveSupplierReceivingDraftResult => {
    if (!workingReceipt || !activeWarehouse) {
      return {
        success: false,
        errorCode: 'PERSISTENCE_FAILED',
        errorMessage: 'Không có phiếu nhập đang mở để lưu tạm.',
      };
    }

    const res = saveSupplierReceivingDraft(mockDomainRepository, {
      workingReceipt,
      activeWarehouseId: activeWarehouse.id,
      actor: activeActor,
    });

    if (res.success && res.document) {
      setWorkingReceipt(res.document);
      setDirtySync(false);
      setHasPendingScanAttempt(false);
      setHasPendingQuantityEdit(false);
    }
    return res;
  }, [
    workingReceipt,
    activeWarehouse,
    activeActor,
    setDirtySync,
    setHasPendingScanAttempt,
    setHasPendingQuantityEdit,
  ]);

  const completeCurrentReceipt = useCallback(
    (params: {
      completionOperationId: string;
      reviewedCompletionSignature: string;
    }): CompleteSupplierReceivingResult => {
      if (!workingReceipt || !activeWarehouse) {
        return {
          success: false,
          errorCode: 'PERSISTENCE_FAILED',
          errorMessage: 'Không có phiếu nhập đang mở để hoàn thành.',
        };
      }

      const res = completeSupplierReceivingDocument(mockDomainRepository, {
        workingReceipt,
        activeWarehouseId: activeWarehouse.id,
        completionOperationId: params.completionOperationId,
        reviewedCompletionSignature: params.reviewedCompletionSignature,
        actor: activeActor,
        simulateFailure: simulateNextCommitFailure,
      });

      if (simulateNextCommitFailure) {
        setSimulateNextCommitFailure(false);
      }

      if (res.success && res.document) {
        setWorkingReceipt(res.document);
        setDirtySync(false);
        setHasPendingScanAttempt(false);
        setHasPendingQuantityEdit(false);
      }
      return res;
    },
    [
      workingReceipt,
      activeWarehouse,
      activeActor,
      simulateNextCommitFailure,
      setDirtySync,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
    ]
  );

  // FINAL-F05: Discarding working edits only clears in-memory React state;
  // it NEVER deletes persisted DRAFT records or reverses durable Auto-Fix commits.
  const discardWorkingEdits = useCallback(() => {
    setDirtySync(false);
    setHasPendingScanAttempt(false);
    setHasPendingQuantityEdit(false);
    setWorkingReceipt(null);
    setActiveReceiptLineId(null);
    setEpcDetailUiState(DEFAULT_EPC_DETAIL_UI_STATE);
  }, [setDirtySync, setHasPendingScanAttempt, setHasPendingQuantityEdit]);

  const value = useMemo<PackingReceivingContextValue>(
    () => ({
      dataset,
      packingLists,
      receivingDocuments,
      selectedPackingListId,
      selectedPackingList,
      scopedReceivingPlId,
      plDetailBackOrigin,
      setPlDetailBackOrigin,
      workingReceipt,
      workingReceiptDirty,
      activeReceiptLineId,
      receiptEntryOrigin,
      epcDetailStrictEditMode,
      setEpcDetailStrictEditMode,
      epcDetailUiState,
      setEpcDetailUiState,
      simulateNextCommitFailure,
      setSimulateNextCommitFailure,
      toast,
      showToast,
      dismissToast,
      pendingNavigationGuard,
      getLiveGuardState,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      selectPackingList: setSelectedPackingListId,
      setScopedReceivingPlId,
      openNewReceiptFromPackingList,
      openExistingReceipt,
      selectActiveReceiptLine,
      applyScanToActiveLine,
      commitScanToActiveLine,
      unassignEpcCandidate,
      resolveInvalidObservation,
      restoreWorkingReceiptSnapshot,
      setNonRfidQuantity,
      saveCurrentDraft,
      completeCurrentReceipt,
      discardWorkingEdits,
    }),
    [
      dataset,
      packingLists,
      receivingDocuments,
      selectedPackingListId,
      selectedPackingList,
      scopedReceivingPlId,
      plDetailBackOrigin,
      workingReceipt,
      workingReceiptDirty,
      activeReceiptLineId,
      receiptEntryOrigin,
      epcDetailStrictEditMode,
      epcDetailUiState,
      simulateNextCommitFailure,
      toast,
      showToast,
      dismissToast,
      pendingNavigationGuard,
      getLiveGuardState,
      setHasPendingScanAttempt,
      setHasPendingQuantityEdit,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      openNewReceiptFromPackingList,
      openExistingReceipt,
      selectActiveReceiptLine,
      applyScanToActiveLine,
      commitScanToActiveLine,
      unassignEpcCandidate,
      resolveInvalidObservation,
      restoreWorkingReceiptSnapshot,
      setNonRfidQuantity,
      saveCurrentDraft,
      completeCurrentReceipt,
      discardWorkingEdits,
    ]
  );

  return (
    <PackingReceivingContext.Provider value={value}>
      {children}
    </PackingReceivingContext.Provider>
  );
};

export function usePackingReceiving(): PackingReceivingContextValue {
  const ctx = useContext(PackingReceivingContext);
  if (!ctx) {
    throw new Error(
      'usePackingReceiving must be used within PackingReceivingProvider.'
    );
  }
  return ctx;
}
