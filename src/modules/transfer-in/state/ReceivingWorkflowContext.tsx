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
  EMPTY_RECEIVING_FILTERS,
  isTransferDocument,
  P2RecordedEpc,
  ReceivingListFilters,
  TransferDocument,
  TransferGoodsType,
  TransferStatus,
} from '../../../domain/models/transfer';
import { SharedDomainDataset } from '../../../domain/models/types';
import { mockDomainRepository } from '../../../services/repositories/mockRepository';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { useWarehouseContext } from '../../../state/warehouse/WarehouseContext';
import { ensureP1MasterFixturesSeeded } from '../../transfer-out/services/transferFixtureProvider';
import {
  LiveReceivingGuardState,
  PendingCompletionSuccess,
  ReceivingNavigationBlockReason,
} from '../services/receivingNavigationGuard';
import {
  getReceiptCodeForTransfer,
  ReceivingListStatusTab,
  ReceivingResultTabKey,
} from '../services/receivingSelectors';
import {
  commitP2ScanRecordBatch,
  completeNonRfidReceipt,
  completeRfidReceipt,
  ReceivingMutationResult,
  saveRfidReceiptProgress,
} from '../services/transferInboundService';

export interface ReceivingEpcDetailSelection {
  transferId: string;
  skuKey: string;
  mode: 'VALID' | 'INVALID';
  readOnly: boolean;
}

export interface WorkingReceiptSession {
  transferId: string;
  operationId: string;
  recordedValidEpcs: P2RecordedEpc[];
  recordedUnexpectedEligibleEpcs: P2RecordedEpc[];
  recordedInvalidEpcs: P2RecordedEpc[];
  nonRfidQuantityInputs: Record<string, string>;
  isDirty: boolean;
}

export interface PendingReceivingNavigationGuard {
  kind: Exclude<ReceivingNavigationBlockReason, null>;
  onProceed: () => void;
}

export interface ReceivingWorkflowContextValue {
  dataset: SharedDomainDataset;
  inboundTransfers: TransferDocument[];
  listSearchQuery: string;
  setListSearchQuery: (q: string) => void;
  listStatusTab: ReceivingListStatusTab;
  setListStatusTab: (tab: ReceivingListStatusTab) => void;
  appliedFilters: ReceivingListFilters;
  setAppliedFilters: (filters: ReceivingListFilters) => void;
  resetFilters: () => void;

  selectedTransferId: string | null;
  selectedTransfer: TransferDocument | null;
  workingReceipt: WorkingReceiptSession | null;
  activeResultTab: ReceivingResultTabKey;
  setActiveResultTab: (tab: ReceivingResultTabKey) => void;
  epcDetailSelection: ReceivingEpcDetailSelection | null;

  hasPendingScanAttempt: boolean;
  setHasPendingScanAttempt: (pending: boolean) => void;
  /** Synchronous authoritative guard snapshot avoiding stale React closures on same-tick navigation (P2-F02, P2-F03). */
  getLiveGuardState: () => LiveReceivingGuardState;
  isMutating: boolean;

  /** Context-owned post-completion success dialog state surviving Editor unmount when status flips to COMPLETED (P2-F01). */
  pendingCompletionSuccess: PendingCompletionSuccess | null;
  dismissCompletionSuccess: () => void;

  /** Controlled failure injection toggle for DEMO 10 (never random) */
  injectNextCompletionFailure: boolean;
  setInjectNextCompletionFailure: (enabled: boolean) => void;
  controlledFailureReason: string;
  setControlledFailureReason: (reason: string) => void;

  pendingNavigationGuard: PendingReceivingNavigationGuard | null;
  requestGuardedNavigation: (
    kind: Exclude<ReceivingNavigationBlockReason, null>,
    onProceed: () => void
  ) => void;
  clearPendingNavigationGuard: () => void;

  toastMessage: string | null;
  showToast: (msg: string) => void;

  openReceipt: (transferId: string) => boolean;
  discardWorkingReceipt: () => void;
  recordScannedEpcBatch: (rawEpcCodes: string[]) => {
    success: boolean;
    newlyAddedValidCount: number;
    newlyAddedUnexpectedEligibleCount?: number;
    newlyAddedInvalidCount: number;
    autoFixedUnexpectedCount?: number;
    duplicateCount: number;
    errorMessage?: string;
  };
  removeInvalidEpcs: (epcCodes: string[]) => void;
  setNonRfidQuantityInput: (skuId: string, rawValue: string) => void;
  openEpcDetail: (selection: ReceivingEpcDetailSelection) => void;
  closeEpcDetail: () => void;

  saveProgress: () => ReceivingMutationResult;
  completeRfid: (options?: {
    shortageConfirmed?: boolean;
    reviewedShortageSignature?: string;
  }) => ReceivingMutationResult;
  completeNonRfid: () => ReceivingMutationResult;
}

const ReceivingWorkflowContext = createContext<
  ReceivingWorkflowContextValue | undefined
>(undefined);

function createReceiptOperationId(transferId: string): string {
  return `RCP-OP-${transferId}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()}`;
}

export const ReceivingWorkflowProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { activeWarehouseId, registerSwitchGuard } = useWarehouseContext();
  const { activeActor } = useActorPermission();
  const [dataset, setDataset] = useState<SharedDomainDataset>(() =>
    mockDomainRepository.getSnapshot()
  );

  const [listSearchQuery, setListSearchQuery] = useState<string>('');
  const [listStatusTab, setListStatusTab] =
    useState<ReceivingListStatusTab>('ALL');
  const [appliedFilters, setAppliedFilters] = useState<ReceivingListFilters>(
    EMPTY_RECEIVING_FILTERS
  );

  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(
    null
  );
  const [workingReceipt, setWorkingReceipt] =
    useState<WorkingReceiptSession | null>(null);
  const [activeResultTab, setActiveResultTab] =
    useState<ReceivingResultTabKey>('UNSCANNED');
  const [epcDetailSelection, setEpcDetailSelection] =
    useState<ReceivingEpcDetailSelection | null>(null);

  const [hasPendingScanAttempt, setHasPendingScanAttemptState] =
    useState<boolean>(false);
  const [pendingCompletionSuccess, setPendingCompletionSuccess] =
    useState<PendingCompletionSuccess | null>(null);
  const [isMutating, setIsMutating] = useState<boolean>(false);
  const [injectNextCompletionFailure, setInjectNextCompletionFailure] =
    useState<boolean>(false);
  const [controlledFailureReason, setControlledFailureReason] =
    useState<string>('Race Condition');
  const [pendingNavigationGuard, setPendingNavigationGuard] =
    useState<PendingReceivingNavigationGuard | null>(null);

  // Synchronous authoritative guard refs prevent stale closure re-triggers on same-tick navigation (P2-F02, P2-F03)
  const hasDirtyReceiptRef = useRef<boolean>(false);
  const hasPendingScanAttemptRef = useRef<boolean>(false);

  const setHasPendingScanAttempt = useCallback((pending: boolean) => {
    hasPendingScanAttemptRef.current = pending;
    setHasPendingScanAttemptState(pending);
  }, []);

  const getLiveGuardState = useCallback<() => LiveReceivingGuardState>(
    () => ({
      hasDirtyReceipt: hasDirtyReceiptRef.current,
      hasPendingScanAttempt: hasPendingScanAttemptRef.current,
    }),
    []
  );

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

  useEffect(() => {
    ensureP1MasterFixturesSeeded(mockDomainRepository);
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

  // Guard warehouse switch using live synchronous refs if user has unsaved receiving progress or active scanner captures
  useEffect(() => {
    const unregister = registerSwitchGuard(
      'P2_RECEIVING_DIRTY_GUARD',
      (currentWh, nextWh) => {
        if (currentWh && currentWh !== nextWh) {
          if (hasPendingScanAttemptRef.current) {
            return {
              allowed: false,
              reason:
                'Đang có phiên quét nhận hàng chưa ghi nhận. Vui lòng ghi nhận hoặc hủy quét trước khi đổi kho.',
            };
          }
          if (hasDirtyReceiptRef.current) {
            return {
              allowed: false,
              reason:
                'Phiếu nhận hàng hiện có thay đổi chưa được lưu. Vui lòng lưu tạm hoặc thoát phiếu trước khi đổi kho.',
            };
          }
        }
        return { allowed: true };
      }
    );
    return unregister;
  }, [registerSwitchGuard]);

  // Warn browser reload / tab close while unsaved P2 receiving changes exist
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!workingReceipt?.isDirty && !hasPendingScanAttempt) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [workingReceipt?.isDirty, hasPendingScanAttempt]);

  // Clear transient P2 selection/list filters when switching active warehouse
  useEffect(() => {
    hasDirtyReceiptRef.current = false;
    hasPendingScanAttemptRef.current = false;
    setSelectedTransferId(null);
    setWorkingReceipt(null);
    setEpcDetailSelection(null);
    setHasPendingScanAttemptState(false);
    setPendingCompletionSuccess(null);
    setPendingNavigationGuard(null);
    setListSearchQuery('');
    setListStatusTab('ALL');
    setAppliedFilters(EMPTY_RECEIVING_FILTERS);
  }, [activeWarehouseId]);

  const inboundTransfers = useMemo<TransferDocument[]>(() => {
    if (!activeWarehouseId) return [];
    return dataset.transferDocuments
      .filter(isTransferDocument)
      .filter(
        (doc) =>
          doc.destinationWarehouseId === activeWarehouseId &&
          doc.transferOrigin !== 'AUTO_CORRECTION' &&
          doc.status !== TransferStatus.DRAFT &&
          doc.handoff !== null
      );
  }, [dataset.transferDocuments, activeWarehouseId]);

  const selectedTransfer = useMemo<TransferDocument | null>(() => {
    if (!selectedTransferId) return null;
    const found = dataset.transferDocuments.find(
      (d) => d.id === selectedTransferId && isTransferDocument(d)
    );
    return found ? (found as TransferDocument) : null;
  }, [dataset.transferDocuments, selectedTransferId]);

  const requestGuardedNavigation = useCallback(
    (
      kind: Exclude<ReceivingNavigationBlockReason, null>,
      onProceed: () => void
    ) => {
      setPendingNavigationGuard({ kind, onProceed });
    },
    []
  );

  const clearPendingNavigationGuard = useCallback(() => {
    setPendingNavigationGuard(null);
  }, []);

  const resetFilters = useCallback(() => {
    setAppliedFilters(EMPTY_RECEIVING_FILTERS);
  }, []);

  const openReceipt = useCallback(
    (transferId: string): boolean => {
      if (!activeWarehouseId) return false;
      const snap = mockDomainRepository.getSnapshot();
      const raw = snap.transferDocuments.find(
        (d) => d.id === transferId && isTransferDocument(d)
      );
      if (!raw) {
        showToast('Không tìm thấy phiếu nhận hàng.');
        return false;
      }
      const doc = raw as TransferDocument;
      if (doc.destinationWarehouseId !== activeWarehouseId) {
        showToast('Phiếu nhận không thuộc kho đang thao tác.');
        return false;
      }
      if (doc.status === TransferStatus.DRAFT || !doc.handoff) {
        showToast('Phiếu chuyển chưa hoàn thành xuất kho nên chưa thể nhận.');
        return false;
      }

      hasDirtyReceiptRef.current = false;
      hasPendingScanAttemptRef.current = false;
      setSelectedTransferId(doc.id);
      setEpcDetailSelection(null);
      setHasPendingScanAttemptState(false);
      setPendingCompletionSuccess(null);

      if (doc.status === TransferStatus.COMPLETED) {
        setWorkingReceipt(null);
        setActiveResultTab('VALID');
        return true;
      }

      // Restore saved RFID progress or prepopulate Non-RFID expected quantities
      const existingReceipt = doc.receipt;
      const restoredValid = existingReceipt?.recordedValidEpcs
        ? existingReceipt.recordedValidEpcs.map((e) => ({ ...e }))
        : [];
      const restoredUnexpected = existingReceipt?.recordedUnexpectedEligibleEpcs
        ? existingReceipt.recordedUnexpectedEligibleEpcs.map((e) => ({ ...e }))
        : [];
      const restoredInvalid = existingReceipt?.recordedInvalidEpcs
        ? existingReceipt.recordedInvalidEpcs.map((e) => ({ ...e }))
        : [];

      const nonRfidInputs: Record<string, string> = {};
      if (doc.goodsType === TransferGoodsType.NON_RFID) {
        for (const line of doc.handoff.dispatchedNonRfidLines) {
          const savedLine = existingReceipt?.nonRfidActualLines.find(
            (a) => a.skuId === line.skuId
          );
          const initialQty =
            savedLine?.actualQuantity ?? line.dispatchedQuantity;
          nonRfidInputs[line.skuId] = String(initialQty);
        }
      }

      setWorkingReceipt({
        transferId: doc.id,
        operationId:
          existingReceipt?.operationId ?? createReceiptOperationId(doc.id),
        recordedValidEpcs: restoredValid,
        recordedUnexpectedEligibleEpcs: restoredUnexpected,
        recordedInvalidEpcs: restoredInvalid,
        nonRfidQuantityInputs: nonRfidInputs,
        isDirty: false,
      });

      // Default tab on open: INVALID if unresolved errors exist, VALID if all expected received, else UNSCANNED
      if (restoredInvalid.length > 0) {
        setActiveResultTab('INVALID');
      } else if (
        doc.goodsType === TransferGoodsType.RFID &&
        restoredValid.length >= doc.handoff.dispatchedEpcs.length &&
        doc.handoff.dispatchedEpcs.length > 0
      ) {
        setActiveResultTab('VALID');
      } else {
        setActiveResultTab('UNSCANNED');
      }

      return true;
    },
    [activeWarehouseId, showToast]
  );

  const discardWorkingReceipt = useCallback(() => {
    hasDirtyReceiptRef.current = false;
    hasPendingScanAttemptRef.current = false;
    setWorkingReceipt(null);
    setSelectedTransferId(null);
    setEpcDetailSelection(null);
    setHasPendingScanAttemptState(false);
    setPendingCompletionSuccess(null);
  }, []);

  const dismissCompletionSuccess = useCallback(() => {
    hasDirtyReceiptRef.current = false;
    hasPendingScanAttemptRef.current = false;
    setPendingCompletionSuccess(null);
    setSelectedTransferId(null);
    setWorkingReceipt(null);
    setEpcDetailSelection(null);
    setHasPendingScanAttemptState(false);
  }, []);

  const recordScannedEpcBatch = useCallback(
    (rawEpcCodes: string[]) => {
      if (!workingReceipt || !activeWarehouseId) {
        return {
          success: false,
          newlyAddedValidCount: 0,
          newlyAddedUnexpectedEligibleCount: 0,
          newlyAddedInvalidCount: 0,
          autoFixedUnexpectedCount: 0,
          duplicateCount: 0,
          errorMessage: 'Không có phiên nhận hàng đang hoạt động.',
        };
      }

      const commitRes = commitP2ScanRecordBatch(mockDomainRepository, {
        transferId: workingReceipt.transferId,
        operationId: workingReceipt.operationId,
        activeWarehouseId,
        rawEpcCodes,
        existingValidEpcs: workingReceipt.recordedValidEpcs,
        existingUnexpectedEligibleEpcs:
          workingReceipt.recordedUnexpectedEligibleEpcs,
        existingInvalidEpcs: workingReceipt.recordedInvalidEpcs,
        actor: activeActor,
      });

      if (!commitRes.success) {
        return {
          success: false,
          newlyAddedValidCount: 0,
          newlyAddedUnexpectedEligibleCount: 0,
          newlyAddedInvalidCount: 0,
          autoFixedUnexpectedCount: 0,
          duplicateCount: 0,
          errorMessage:
            commitRes.errorMessage ??
            'Không thể xác thực và ghi nhận danh sách EPC đã quét.',
        };
      }

      hasDirtyReceiptRef.current = true;
      hasPendingScanAttemptRef.current = false;
      setWorkingReceipt((prev) =>
        prev
          ? {
              ...prev,
              recordedValidEpcs: commitRes.recordedValidEpcs,
              recordedUnexpectedEligibleEpcs:
                commitRes.recordedUnexpectedEligibleEpcs,
              recordedInvalidEpcs: commitRes.recordedInvalidEpcs,
              isDirty: true,
            }
          : null
      );
      setHasPendingScanAttemptState(false);

      if (commitRes.autoFixedUnexpectedCount > 0) {
        showToast(
          `Đã tự động điều chỉnh bền vững ${commitRes.autoFixedUnexpectedCount} EPC ngoài phiếu chuyển về kho nhận.`
        );
      }

      // Select the most informative result tab after recording
      if (commitRes.recordedInvalidEpcs.length > 0) {
        setActiveResultTab('INVALID');
      } else if (commitRes.recordedValidEpcs.length > 0) {
        setActiveResultTab('VALID');
      } else {
        setActiveResultTab('UNSCANNED');
      }

      return {
        success: true,
        newlyAddedValidCount: commitRes.newlyAddedValidCount,
        newlyAddedUnexpectedEligibleCount:
          commitRes.newlyAddedUnexpectedEligibleCount,
        newlyAddedInvalidCount: commitRes.newlyAddedInvalidCount,
        autoFixedUnexpectedCount: commitRes.autoFixedUnexpectedCount,
        duplicateCount: commitRes.duplicateCount,
      };
    },
    [workingReceipt, activeWarehouseId, activeActor, showToast]
  );

  const removeInvalidEpcs = useCallback((epcCodes: string[]) => {
    const removalSet = new Set(epcCodes.map((c) => c.trim().toUpperCase()));
    hasDirtyReceiptRef.current = true;
    setWorkingReceipt((prev) => {
      if (!prev) return null;
      const nextInvalid = prev.recordedInvalidEpcs.filter(
        (e) => !removalSet.has(e.epcCode.trim().toUpperCase())
      );
      return {
        ...prev,
        recordedInvalidEpcs: nextInvalid,
        isDirty: true,
      };
    });
  }, []);

  const setNonRfidQuantityInput = useCallback(
    (skuId: string, rawValue: string) => {
      hasDirtyReceiptRef.current = true;
      setWorkingReceipt((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          nonRfidQuantityInputs: {
            ...prev.nonRfidQuantityInputs,
            [skuId]: rawValue,
          },
          isDirty: true,
        };
      });
    },
    []
  );

  const openEpcDetail = useCallback((selection: ReceivingEpcDetailSelection) => {
    setEpcDetailSelection(selection);
  }, []);

  const closeEpcDetail = useCallback(() => {
    setEpcDetailSelection(null);
  }, []);

  const saveProgress = useCallback((): ReceivingMutationResult => {
    if (!workingReceipt || !activeWarehouseId) {
      return {
        success: false,
        errorCode: 'TRANSFER_NOT_FOUND',
        errorMessage: 'Không có phiên nhận hàng để lưu tạm.',
      };
    }
    if (isMutating) {
      return {
        success: false,
        errorCode: 'TRANSACTION_FAILED',
        errorMessage: 'Đang xử lý giao dịch khác, vui lòng đợi.',
      };
    }

    setIsMutating(true);
    try {
      const result = saveRfidReceiptProgress(mockDomainRepository, {
        transferId: workingReceipt.transferId,
        activeWarehouseId,
        recordedValidEpcs: workingReceipt.recordedValidEpcs,
        recordedUnexpectedEligibleEpcs:
          workingReceipt.recordedUnexpectedEligibleEpcs,
        recordedInvalidEpcs: workingReceipt.recordedInvalidEpcs,
        actor: activeActor,
      });

      if (result.success) {
        // Synchronously clear live guard refs BEFORE caller invokes onNavigate(LIST) (P2-F02)
        hasDirtyReceiptRef.current = false;
        hasPendingScanAttemptRef.current = false;
        setWorkingReceipt(null);
        setSelectedTransferId(null);
        setEpcDetailSelection(null);
        setHasPendingScanAttemptState(false);
        setPendingNavigationGuard(null);
      }

      return result;
    } finally {
      setIsMutating(false);
    }
  }, [workingReceipt, activeWarehouseId, isMutating, activeActor]);

  const completeRfid = useCallback(
    (options?: {
      shortageConfirmed?: boolean;
      reviewedShortageSignature?: string;
    }): ReceivingMutationResult => {
      if (!workingReceipt || !activeWarehouseId) {
        return {
          success: false,
          errorCode: 'TRANSFER_NOT_FOUND',
          errorMessage: 'Không có phiên nhận hàng để hoàn thành.',
        };
      }
      if (isMutating) {
        return {
          success: false,
          errorCode: 'TRANSACTION_FAILED',
          errorMessage: 'Đang hoàn thành phiếu nhận, vui lòng đợi.',
        };
      }

      setIsMutating(true);
      try {
        const controlledFailure = injectNextCompletionFailure
          ? { reason: controlledFailureReason || 'Race Condition' }
          : null;

        // Consume one-shot controlled failure so subsequent retry can succeed cleanly
        if (injectNextCompletionFailure) {
          setInjectNextCompletionFailure(false);
        }

        const result = completeRfidReceipt(mockDomainRepository, {
          transferId: workingReceipt.transferId,
          activeWarehouseId,
          recordedValidEpcs: workingReceipt.recordedValidEpcs,
          recordedUnexpectedEligibleEpcs:
            workingReceipt.recordedUnexpectedEligibleEpcs,
          recordedInvalidEpcs: workingReceipt.recordedInvalidEpcs,
          hasPendingScanAttempt: hasPendingScanAttemptRef.current,
          shortageConfirmed: options?.shortageConfirmed,
          reviewedShortageSignature: options?.reviewedShortageSignature,
          operationId: workingReceipt.operationId,
          actor: activeActor,
          injectControlledFailure: controlledFailure,
        });

        if (result.success && result.document) {
          hasDirtyReceiptRef.current = false;
          hasPendingScanAttemptRef.current = false;
          const snap = mockDomainRepository.getSnapshot();
          const srcName =
            snap.warehouses.find(
              (w) => w.id === result.document!.sourceWarehouseId
            )?.name ?? result.document.sourceWarehouseId;
          const dstName =
            snap.warehouses.find(
              (w) => w.id === result.document!.destinationWarehouseId
            )?.name ?? result.document.destinationWarehouseId;

          setWorkingReceipt(null);
          setEpcDetailSelection(null);
          setHasPendingScanAttemptState(false);
          setPendingNavigationGuard(null);
          setPendingCompletionSuccess({
            transferId: result.document.id,
            documentCode: result.document.documentCode,
            receiptCode: getReceiptCodeForTransfer(result.document),
            goodsType: result.document.goodsType,
            sourceWarehouseName: srcName,
            destinationWarehouseName: dstName,
          });
        } else if (
          result.refreshedValidEpcs ||
          result.refreshedUnexpectedEligibleEpcs ||
          result.refreshedInvalidEpcs
        ) {
          setWorkingReceipt((prev) =>
            prev
              ? {
                  ...prev,
                  recordedValidEpcs:
                    result.refreshedValidEpcs ?? prev.recordedValidEpcs,
                  recordedUnexpectedEligibleEpcs:
                    result.refreshedUnexpectedEligibleEpcs ??
                    prev.recordedUnexpectedEligibleEpcs,
                  recordedInvalidEpcs:
                    result.refreshedInvalidEpcs ?? prev.recordedInvalidEpcs,
                }
              : null
          );
        }

        return result;
      } finally {
        setIsMutating(false);
      }
    },
    [
      workingReceipt,
      activeWarehouseId,
      isMutating,
      injectNextCompletionFailure,
      controlledFailureReason,
      activeActor,
    ]
  );

  const completeNonRfid = useCallback((): ReceivingMutationResult => {
    if (!workingReceipt || !activeWarehouseId) {
      return {
        success: false,
        errorCode: 'TRANSFER_NOT_FOUND',
        errorMessage: 'Không có phiên nhận hàng để hoàn thành.',
      };
    }
    if (isMutating) {
      return {
        success: false,
        errorCode: 'TRANSACTION_FAILED',
        errorMessage: 'Đang hoàn thành phiếu nhận, vui lòng đợi.',
      };
    }

    setIsMutating(true);
    try {
      const controlledFailure = injectNextCompletionFailure
        ? { reason: controlledFailureReason || 'Race Condition' }
        : null;

      if (injectNextCompletionFailure) {
        setInjectNextCompletionFailure(false);
      }

      const result = completeNonRfidReceipt(mockDomainRepository, {
        transferId: workingReceipt.transferId,
        activeWarehouseId,
        actualQuantitiesBySkuId: workingReceipt.nonRfidQuantityInputs,
        operationId: workingReceipt.operationId,
        actor: activeActor,
        injectControlledFailure: controlledFailure,
      });

      if (result.success && result.document) {
        hasDirtyReceiptRef.current = false;
        hasPendingScanAttemptRef.current = false;
        const snap = mockDomainRepository.getSnapshot();
        const srcName =
          snap.warehouses.find((w) => w.id === result.document!.sourceWarehouseId)
            ?.name ?? result.document.sourceWarehouseId;
        const dstName =
          snap.warehouses.find(
            (w) => w.id === result.document!.destinationWarehouseId
          )?.name ?? result.document.destinationWarehouseId;

        setWorkingReceipt(null);
        setEpcDetailSelection(null);
        setHasPendingScanAttemptState(false);
        setPendingNavigationGuard(null);
        setPendingCompletionSuccess({
          transferId: result.document.id,
          documentCode: result.document.documentCode,
          receiptCode: getReceiptCodeForTransfer(result.document),
          goodsType: result.document.goodsType,
          sourceWarehouseName: srcName,
          destinationWarehouseName: dstName,
        });
      }

      return result;
    } finally {
      setIsMutating(false);
    }
  }, [
    workingReceipt,
    activeWarehouseId,
    isMutating,
    injectNextCompletionFailure,
    controlledFailureReason,
    activeActor,
  ]);

  const value = useMemo<ReceivingWorkflowContextValue>(
    () => ({
      dataset,
      inboundTransfers,
      listSearchQuery,
      setListSearchQuery,
      listStatusTab,
      setListStatusTab,
      appliedFilters,
      setAppliedFilters,
      resetFilters,
      selectedTransferId,
      selectedTransfer,
      workingReceipt,
      activeResultTab,
      setActiveResultTab,
      epcDetailSelection,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      getLiveGuardState,
      isMutating,
      pendingCompletionSuccess,
      dismissCompletionSuccess,
      injectNextCompletionFailure,
      setInjectNextCompletionFailure,
      controlledFailureReason,
      setControlledFailureReason,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      toastMessage,
      showToast,
      openReceipt,
      discardWorkingReceipt,
      recordScannedEpcBatch,
      removeInvalidEpcs,
      setNonRfidQuantityInput,
      openEpcDetail,
      closeEpcDetail,
      saveProgress,
      completeRfid,
      completeNonRfid,
    }),
    [
      dataset,
      inboundTransfers,
      listSearchQuery,
      listStatusTab,
      appliedFilters,
      resetFilters,
      selectedTransferId,
      selectedTransfer,
      workingReceipt,
      activeResultTab,
      epcDetailSelection,
      hasPendingScanAttempt,
      setHasPendingScanAttempt,
      getLiveGuardState,
      isMutating,
      pendingCompletionSuccess,
      dismissCompletionSuccess,
      injectNextCompletionFailure,
      controlledFailureReason,
      pendingNavigationGuard,
      requestGuardedNavigation,
      clearPendingNavigationGuard,
      toastMessage,
      showToast,
      openReceipt,
      discardWorkingReceipt,
      recordScannedEpcBatch,
      removeInvalidEpcs,
      setNonRfidQuantityInput,
      openEpcDetail,
      closeEpcDetail,
      saveProgress,
      completeRfid,
      completeNonRfid,
    ]
  );

  return (
    <ReceivingWorkflowContext.Provider value={value}>
      {children}
    </ReceivingWorkflowContext.Provider>
  );
};

export function useReceivingWorkflow(): ReceivingWorkflowContextValue {
  const ctx = useContext(ReceivingWorkflowContext);
  if (!ctx) {
    throw new Error(
      'useReceivingWorkflow must be used within a ReceivingWorkflowProvider'
    );
  }
  return ctx;
}
