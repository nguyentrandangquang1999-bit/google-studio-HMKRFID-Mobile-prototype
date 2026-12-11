/**
 * Phase 05B — P8: Navigation Guard for Unrecorded Scan Sessions (Section XXIX).
 *
 * Leaving RFID or QR scanner with unrecorded pending scan observations asks confirmation
 * so users never accidentally lose an active scan session, while leaving after Ghi nhận
 * or leaving batch detail never triggers a stale discard confirmation.
 */

import { P8_ROUTE_PATHS } from '../p8Routes';

export type P8NavigationGuardKind = 'P8_PENDING_SCAN_ATTEMPT';

export interface P8NavigationGuardInput {
  fromPath: string;
  toPath: string;
  hasPendingScanAttempt: boolean;
}

export interface P8NavigationGuardDecision {
  blocked: boolean;
  reason?: P8NavigationGuardKind;
}

export function evaluateBatchNavigationGuard(
  input: P8NavigationGuardInput
): P8NavigationGuardDecision {
  if (input.fromPath === input.toPath) {
    return { blocked: false };
  }

  const isScannerRoute =
    input.fromPath === P8_ROUTE_PATHS.RFID_SCANNER ||
    input.fromPath === P8_ROUTE_PATHS.QR_SCANNER;

  if (isScannerRoute && input.hasPendingScanAttempt) {
    return {
      blocked: true,
      reason: 'P8_PENDING_SCAN_ATTEMPT',
    };
  }

  return { blocked: false };
}
