import { P3_ROUTE_PATHS } from '../p3Routes';

export type LocationNavigationBlockReason =
  | 'P3_PENDING_SCAN_ATTEMPT'
  | 'P3_ACTIVE_RESULTS'
  | null;

export interface LocationNavigationGuardDecision {
  blocked: boolean;
  reason: LocationNavigationBlockReason;
}

export interface LiveLocationGuardState {
  hasPendingScanAttempt: boolean;
  hasActiveResults: boolean;
}

export interface PendingLocationCompletionSuccess {
  operationId: string;
  documentCode?: string;
  movedCount: number;
  destinationLocationId: string;
  destinationLocationPath: string;
}

/**
 * Pure navigation guard for P3 routes (Section XXXIII + Refinement #13 REQ-06/REQ-07):
 * - Leaving `/locations/transfer/epc-scanner` with unrecorded captures triggers `P3_PENDING_SCAN_ATTEMPT`.
 * - Navigating between `/locations/transfer/results` and `/locations/transfer/epc-detail` is seamless.
 * - Leaving `/locations/transfer/results` or `/locations/transfer/epc-detail` while active uncompleted results exist triggers `P3_ACTIVE_RESULTS`.
 * - Navigating to `/locations/transfer` (LIST) after completion (`hasActiveResults === false`) or browsing `/locations/transfer/detail` (read-only DETAIL) is never blocked.
 */
export function evaluateLocationNavigationGuard(params: {
  fromPath: string;
  toPath: string;
  hasPendingScanAttempt: boolean;
  hasActiveResults: boolean;
}): LocationNavigationGuardDecision {
  const { fromPath, toPath, hasPendingScanAttempt, hasActiveResults } = params;

  if (fromPath === toPath) {
    return { blocked: false, reason: null };
  }

  if (fromPath === P3_ROUTE_PATHS.EPC_SCANNER && hasPendingScanAttempt) {
    return { blocked: true, reason: 'P3_PENDING_SCAN_ATTEMPT' };
  }

  // Seamless internal inspection & continuation transitions:
  // - RESULTS <-> EPC_DETAIL
  // - SETUP <-> EPC_DETAIL (when inspecting expected/recorded EPCs from Setup)
  // - RESULTS -> EPC_SCANNER (when launching additional Global Scan from Results)
  if (
    (fromPath === P3_ROUTE_PATHS.RESULTS &&
      toPath === P3_ROUTE_PATHS.EPC_DETAIL) ||
    (fromPath === P3_ROUTE_PATHS.EPC_DETAIL &&
      toPath === P3_ROUTE_PATHS.RESULTS) ||
    (fromPath === P3_ROUTE_PATHS.SETUP &&
      toPath === P3_ROUTE_PATHS.EPC_DETAIL) ||
    (fromPath === P3_ROUTE_PATHS.EPC_DETAIL &&
      toPath === P3_ROUTE_PATHS.SETUP) ||
    (fromPath === P3_ROUTE_PATHS.RESULTS &&
      toPath === P3_ROUTE_PATHS.EPC_SCANNER)
  ) {
    return { blocked: false, reason: null };
  }

  if (
    (fromPath === P3_ROUTE_PATHS.RESULTS ||
      fromPath === P3_ROUTE_PATHS.EPC_DETAIL) &&
    hasActiveResults
  ) {
    return { blocked: true, reason: 'P3_ACTIVE_RESULTS' };
  }

  return { blocked: false, reason: null };
}
