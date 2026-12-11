/**
 * Phase 06 & Phase 07 R2.0 — P10 Pure Navigation Guard Evaluator (FINAL-F05).
 *
 * Protects unsaved operator work across TWO distinct boundaries without blocking
 * legitimate internal P10 sub-route transitions or contextual P4 Radar round-trips:
 * 1. Leaving `/receiving-documents/scanner` while `hasPendingScanAttempt === true` ->
 *    blocks with `P10_PENDING_SCAN_ATTEMPT`.
 * 2. Leaving `/receiving-documents/detail`, `/receiving-documents/epc-detail`, or
 *    `/receiving-documents/quantity` to an outside route (such as `/receiving-documents`,
 *    `/packing-lists`, `/packing-receiving`, `/`, warehouse switch, or browser Back) while
 *    `hasDirtyReceipt === true` or `hasPendingQuantityEdit === true` ->
 *    blocks with `P10_DIRTY_RECEIPT`.
 */

import { AppRoutePath } from '../../../app/RouteRegistry';
import { P10_ROUTE_PATHS } from '../p10Routes';

export type ReceivingDocGuardReason =
  | 'P10_PENDING_SCAN_ATTEMPT'
  | 'P10_DIRTY_RECEIPT';

export type P10NavigationGuardReason = ReceivingDocGuardReason;

export interface ReceivingDocNavigationGuardDecision {
  blocked: boolean;
  reason: ReceivingDocGuardReason | null;
}

const INTERNAL_RECEIPT_EDITOR_SUBROUTES = new Set<string>([
  P10_ROUTE_PATHS.RECEIPT_DETAIL,
  P10_ROUTE_PATHS.RFID_SCANNER,
  P10_ROUTE_PATHS.EPC_DETAIL,
  P10_ROUTE_PATHS.NON_RFID_QUANTITY,
  // Contextual P4 Radar sub-routes (preserving active working PN state across round-trip)
  '/epc/radar',
  '/epc/radar/searching',
  '/epc/radar/qr-scanner',
  '/epc/radar/scan-qr',
]);

const PROTECTED_RECEIPT_EDITOR_SCREENS = new Set<string>([
  P10_ROUTE_PATHS.RECEIPT_DETAIL,
  P10_ROUTE_PATHS.EPC_DETAIL,
  P10_ROUTE_PATHS.NON_RFID_QUANTITY,
]);

export function evaluateReceivingDocNavigationGuard(params: {
  fromPath: AppRoutePath;
  toPath: AppRoutePath;
  hasDirtyReceipt: boolean;
  hasPendingScanAttempt: boolean;
  hasPendingQuantityEdit?: boolean;
}): ReceivingDocNavigationGuardDecision {
  const {
    fromPath,
    toPath,
    hasDirtyReceipt,
    hasPendingScanAttempt,
    hasPendingQuantityEdit = false,
  } = params;

  if (fromPath === toPath) {
    return { blocked: false, reason: null };
  }

  // 1. Active unrecorded RFID scan session guard
  if (fromPath === P10_ROUTE_PATHS.RFID_SCANNER && hasPendingScanAttempt) {
    return {
      blocked: true,
      reason: 'P10_PENDING_SCAN_ATTEMPT',
    };
  }

  // 2. Unsaved working receipt / uncommitted sub-screen edit guard when leaving P10 editor cluster
  if (
    PROTECTED_RECEIPT_EDITOR_SCREENS.has(fromPath) &&
    (hasDirtyReceipt || hasPendingQuantityEdit) &&
    !INTERNAL_RECEIPT_EDITOR_SUBROUTES.has(toPath)
  ) {
    return {
      blocked: true,
      reason: 'P10_DIRTY_RECEIPT',
    };
  }

  return { blocked: false, reason: null };
}
