import {
  TransferDocument,
  TransferGoodsType,
  TransferStatus,
} from '../../../domain/models/transfer';
import { P2_ROUTE_PATHS } from '../p2Routes';

export const P2_WORKING_RECEIPT_PATHS: readonly string[] = [
  P2_ROUTE_PATHS.DETAIL,
  P2_ROUTE_PATHS.SCANNER,
  P2_ROUTE_PATHS.EPC_DETAIL,
];

export type ReceivingNavigationBlockReason =
  | 'P2_PENDING_SCAN_ATTEMPT'
  | 'P2_DIRTY_RECEIPT'
  | null;

export interface ReceivingNavigationGuardDecision {
  blocked: boolean;
  reason: ReceivingNavigationBlockReason;
}

export interface LiveReceivingGuardState {
  hasDirtyReceipt: boolean;
  hasPendingScanAttempt: boolean;
}

export interface PendingCompletionSuccess {
  transferId: string;
  documentCode: string;
  receiptCode: string;
  goodsType: TransferGoodsType;
  sourceWarehouseName: string;
  destinationWarehouseName: string;
}

export type ReceivingDetailViewMode =
  | 'COMPLETION_SUCCESS'
  | 'FALLBACK'
  | 'READ_ONLY_DETAIL'
  | 'RFID_EDITOR'
  | 'NON_RFID_EDITOR';

export function isWorkingReceiptPath(pathname: string): boolean {
  return P2_WORKING_RECEIPT_PATHS.includes(pathname);
}

export function isSameReceiptChildNavigation(
  fromPath: string,
  toPath: string
): boolean {
  return isWorkingReceiptPath(fromPath) && isWorkingReceiptPath(toPath);
}

/**
 * Pure screen-mode resolver for `/transfers/inbound/detail` (P2-F01).
 * Guarantees that immediately after a successful RFID or Non-RFID receipt completion:
 * - The shared TransferDocument is ALREADY persisted as COMPLETED (zero delay).
 * - While `pendingCompletionSuccess` is active, ReceivingDetailScreen renders the
 *   Success Dialog view (`COMPLETION_SUCCESS`) instead of auto-opening `READ_ONLY_DETAIL`.
 * - After dismissing the Success Dialog and returning to the list, explicitly opening
 *   the COMPLETED document resolves to `READ_ONLY_DETAIL`.
 */
export function resolveReceivingDetailViewMode(params: {
  selectedTransfer: TransferDocument | null;
  activeWarehouseId: string;
  pendingCompletionSuccess: PendingCompletionSuccess | null;
}): ReceivingDetailViewMode {
  const { selectedTransfer, activeWarehouseId, pendingCompletionSuccess } =
    params;

  if (
    pendingCompletionSuccess &&
    (!selectedTransfer ||
      selectedTransfer.id === pendingCompletionSuccess.transferId)
  ) {
    return 'COMPLETION_SUCCESS';
  }

  if (
    !selectedTransfer ||
    selectedTransfer.destinationWarehouseId !== activeWarehouseId ||
    selectedTransfer.status === TransferStatus.DRAFT ||
    !selectedTransfer.handoff
  ) {
    return 'FALLBACK';
  }

  if (selectedTransfer.status === TransferStatus.COMPLETED) {
    return 'READ_ONLY_DETAIL';
  }

  if (selectedTransfer.goodsType === TransferGoodsType.RFID) {
    return 'RFID_EDITOR';
  }

  return 'NON_RFID_EDITOR';
}

/**
 * Evaluates whether navigating away from a P2 receiving route requires confirmation.
 * Seamlessly allows Detail <-> Scanner <-> EPC Detail within the same working receipt
 * unless the user is leaving Scanner with unrecorded captured EPCs.
 */
export function evaluateReceivingNavigationGuard(params: {
  fromPath: string;
  toPath: string;
  hasDirtyReceipt: boolean;
  hasPendingScanAttempt: boolean;
}): ReceivingNavigationGuardDecision {
  const { fromPath, toPath, hasDirtyReceipt, hasPendingScanAttempt } = params;

  if (fromPath === toPath) {
    return { blocked: false, reason: null };
  }

  if (
    fromPath === P2_ROUTE_PATHS.SCANNER &&
    toPath !== P2_ROUTE_PATHS.SCANNER &&
    hasPendingScanAttempt
  ) {
    return { blocked: true, reason: 'P2_PENDING_SCAN_ATTEMPT' };
  }

  if (isSameReceiptChildNavigation(fromPath, toPath)) {
    return { blocked: false, reason: null };
  }

  if (isWorkingReceiptPath(fromPath) && hasDirtyReceipt) {
    return { blocked: true, reason: 'P2_DIRTY_RECEIPT' };
  }

  return { blocked: false, reason: null };
}
