/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Navigation Guard protecting unrecorded scanner attempts and unsaved custom reason edits
 * (Sections XXVI & XXXVII)
 */

import { P7_ROUTE_PATHS } from '../p7Routes';

export type P7NavigationGuardKind =
  | 'P7_PENDING_SCAN_ATTEMPT'
  | 'P7_UNSAVED_CUSTOM_REASON';

export interface P7NavigationGuardDecision {
  blocked: boolean;
  reason?: P7NavigationGuardKind;
}

export function evaluateDisposalNavigationGuard(params: {
  fromPath: string;
  toPath: string;
  hasPendingScanAttempt: boolean;
  hasUnsavedCustomReason: boolean;
}): P7NavigationGuardDecision {
  const { fromPath, toPath, hasPendingScanAttempt, hasUnsavedCustomReason } =
    params;

  if (fromPath === toPath) {
    return { blocked: false };
  }

  // Leaving scanner while an unrecorded scan session has captured EPCs
  if (fromPath === P7_ROUTE_PATHS.SCANNER && hasPendingScanAttempt) {
    return {
      blocked: true,
      reason: 'P7_PENDING_SCAN_ATTEMPT',
    };
  }

  // Leaving draft detail or create setup while OTHER custom reason text was modified and not yet saved
  if (
    (fromPath === P7_ROUTE_PATHS.DETAIL || fromPath === P7_ROUTE_PATHS.CREATE) &&
    hasUnsavedCustomReason &&
    toPath !== P7_ROUTE_PATHS.EPC_DETAIL
  ) {
    return {
      blocked: true,
      reason: 'P7_UNSAVED_CUSTOM_REASON',
    };
  }

  return { blocked: false };
}
