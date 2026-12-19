import {
  TransferDocument,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../../../domain/models/transfer';
import { P2_ROUTE_PATHS } from '../p2Routes';
import { getReceiptCodeForTransfer } from './receivingSelectors';
import { ReceivingMutationResult } from './transferInboundService';

export type ReceivingPostSaveActionIntent =
  | 'SAVE_DRAFT_OPEN_DETAIL'
  | 'SAVE_DRAFT_EXIT'
  | 'COMPLETE_RECEIPT_OPEN_DETAIL';

export interface ReceivingPostSaveNavigationTarget {
  transferId: string;
  documentCode: string;
  receiptCode: string;
  transferStatus: TransferStatus;
  receiptProgressStatus: TransferReceivingProgressStatus | null;
  targetPath: `/${string}`;
  intent: ReceivingPostSaveActionIntent;
}

export type ReceivingPostSaveExecutionOutcome =
  | {
      phase: 'PERSISTENCE_FAILED';
      mutation: ReceivingMutationResult;
      navigationAttempted: false;
      preservedTarget: null;
    }
  | {
      phase: 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED';
      mutation: ReceivingMutationResult & { document: TransferDocument };
      navigationAttempted: true;
      target: ReceivingPostSaveNavigationTarget;
    }
  | {
      phase: 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED';
      mutation: ReceivingMutationResult & { document: TransferDocument };
      navigationAttempted: true;
      target: ReceivingPostSaveNavigationTarget;
      navigationErrorMessage: string;
    };

/**
 * Shared P2 post-save / post-completion navigation orchestrator (Phase 08 Refinement #10 — REQ-02).
 * Mirrors P1 Refinement #07's authoritative persistence-vs-navigation separation:
 * - SAVE_DRAFT_OPEN_DETAIL -> opens persisted P2 Receiving Draft Detail (`/transfers/inbound/detail`)
 * - SAVE_DRAFT_EXIT -> explicit "Lưu tạm & Về danh sách" exit guard -> `/transfers/inbound`
 * - COMPLETE_RECEIPT_OPEN_DETAIL -> opens persisted P2 Completed Read-Only Detail (`/transfers/inbound/detail`)
 *
 * Guarantees zero duplicate transactions when persistence succeeds but navigation throws:
 * the persisted receiving document target is preserved so the user can reopen detail directly.
 */
export function resolveReceivingPostSaveDestination(
  document: TransferDocument,
  intent: ReceivingPostSaveActionIntent
): ReceivingPostSaveNavigationTarget {
  const receiptCode = getReceiptCodeForTransfer(document);
  const receiptProgressStatus = document.receipt?.progressStatus ?? null;

  if (intent === 'SAVE_DRAFT_EXIT') {
    return {
      transferId: document.id,
      documentCode: document.documentCode,
      receiptCode,
      transferStatus: document.status,
      receiptProgressStatus,
      targetPath: P2_ROUTE_PATHS.LIST,
      intent,
    };
  }

  return {
    transferId: document.id,
    documentCode: document.documentCode,
    receiptCode,
    transferStatus: document.status,
    receiptProgressStatus,
    targetPath: P2_ROUTE_PATHS.DETAIL,
    intent,
  };
}

export function executeReceivingPostSaveOrchestration(params: {
  intent: ReceivingPostSaveActionIntent;
  runPersistence: () => ReceivingMutationResult;
  navigate: (targetPath: `/${string}`) => void;
  onPreserveNavigationTarget?: (
    target: ReceivingPostSaveNavigationTarget
  ) => void;
}): ReceivingPostSaveExecutionOutcome {
  const mutation = params.runPersistence();
  if (!mutation.success || !mutation.document) {
    return {
      phase: 'PERSISTENCE_FAILED',
      mutation,
      navigationAttempted: false,
      preservedTarget: null,
    };
  }

  const target = resolveReceivingPostSaveDestination(
    mutation.document,
    params.intent
  );
  params.onPreserveNavigationTarget?.(target);

  try {
    params.navigate(target.targetPath);
    return {
      phase: 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED',
      mutation: mutation as ReceivingMutationResult & {
        document: TransferDocument;
      },
      navigationAttempted: true,
      target,
    };
  } catch (err) {
    const navigationErrorMessage =
      err instanceof Error && err.message
        ? err.message
        : `Phiếu nhận ${target.receiptCode} đã được lưu thành công nhưng không thể tự động chuyển màn hình.`;
    return {
      phase: 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED',
      mutation: mutation as ReceivingMutationResult & {
        document: TransferDocument;
      },
      navigationAttempted: true,
      target,
      navigationErrorMessage,
    };
  }
}
