import { P1_ROUTE_PATHS } from '../p1Routes';

/**
 * Pure P1 Unsaved Navigation Guard Policy (P1-F09).
 * Protects dirty working drafts and pending unrecorded scan attempts against:
 * - in-app Back
 * - browser Back / Forward (popstate)
 * - switching to another transfer document or creating a new transfer
 * - leaving the working transfer route family
 *
 * Explicitly preserves seamless navigation between child screens of the SAME working transfer:
 * Editor <-> Scanner, Editor <-> SKU Picker, Editor <-> EPC Detail.
 */

export const P1_WORKING_TRANSFER_PATHS: readonly string[] = [
  P1_ROUTE_PATHS.EDITOR,
  P1_ROUTE_PATHS.SCANNER,
  P1_ROUTE_PATHS.SKU_PICKER,
  P1_ROUTE_PATHS.EPC_DETAIL,
];

export type TransferNavigationBlockReason =
  | 'PENDING_SCAN_ATTEMPT'
  | 'DIRTY_DRAFT'
  | null;

export interface TransferNavigationGuardDecision {
  blocked: boolean;
  reason: TransferNavigationBlockReason;
}

export function isWorkingTransferPath(pathname: string): boolean {
  return P1_WORKING_TRANSFER_PATHS.includes(pathname);
}

/**
 * Returns true when transitioning between child screens of the same active working transfer.
 * These transitions must never trigger an unsaved-draft exit dialog.
 */
export function isSameTransferChildNavigation(
  fromPath: string,
  toPath: string
): boolean {
  return isWorkingTransferPath(fromPath) && isWorkingTransferPath(toPath);
}

/**
 * Evaluates whether navigating from `fromPath` to `toPath` requires user confirmation.
 */
export function evaluateTransferNavigationGuard(params: {
  fromPath: string;
  toPath: string;
  hasDirtyDraft: boolean;
  hasPendingScanAttempt: boolean;
}): TransferNavigationGuardDecision {
  const { fromPath, toPath, hasDirtyDraft, hasPendingScanAttempt } = params;

  if (fromPath === toPath) {
    return { blocked: false, reason: null };
  }

  // Leaving active scanner with unrecorded EPCs requires cancel-scan confirmation
  if (
    fromPath === P1_ROUTE_PATHS.SCANNER &&
    toPath !== P1_ROUTE_PATHS.SCANNER &&
    hasPendingScanAttempt
  ) {
    return { blocked: true, reason: 'PENDING_SCAN_ATTEMPT' };
  }

  // Child transitions inside the same working transfer (Editor <-> Scanner/SKU Picker/EPC Detail)
  // are allowed seamlessly without dirty-draft exit warnings.
  if (isSameTransferChildNavigation(fromPath, toPath)) {
    return { blocked: false, reason: null };
  }

  // Leaving the working transfer route family while dirty requires "Lưu thay đổi?" confirmation
  if (isWorkingTransferPath(fromPath) && hasDirtyDraft) {
    return { blocked: true, reason: 'DIRTY_DRAFT' };
  }

  return { blocked: false, reason: null };
}

/**
 * Evaluates whether opening another transfer document or creating a new transfer
 * would overwrite a dirty working draft in memory.
 */
export function shouldConfirmReplaceWorkingDraft(params: {
  hasDirtyDraft: boolean;
  activeWorkingDocumentId: string | null;
  targetDocumentId: string | null;
}): boolean {
  if (!params.hasDirtyDraft) {
    return false;
  }
  // Creating a new transfer (targetDocumentId === null) always replaces the current dirty draft
  if (params.targetDocumentId === null) {
    return true;
  }
  return params.activeWorkingDocumentId !== params.targetDocumentId;
}
