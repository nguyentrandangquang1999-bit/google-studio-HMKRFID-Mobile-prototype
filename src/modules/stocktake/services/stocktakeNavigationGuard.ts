import { P5_ROUTE_PATHS } from '../p5Routes';

export type StocktakeNavigationBlockReason =
  | 'P5_PENDING_SCAN_ATTEMPT'
  | 'P5_UNCONFIRMED_ANALYSIS'
  | null;

export interface LiveStocktakeGuardState {
  hasPendingScanAttempt: boolean;
  hasUnconfirmedAnalysis: boolean;
}

export interface StocktakeNavigationGuardDecision {
  blocked: boolean;
  reason: StocktakeNavigationBlockReason;
}

/**
 * Protects unsaved P5 RFID scanner captures and unconfirmed working analysis against
 * accidental navigation while allowing legitimate forward/child navigation within the flow.
 */
export function evaluateStocktakeNavigationGuard(params: {
  fromPath: string;
  toPath: string;
  hasPendingScanAttempt: boolean;
  hasUnconfirmedAnalysis: boolean;
}): StocktakeNavigationGuardDecision {
  const { fromPath, toPath, hasPendingScanAttempt, hasUnconfirmedAnalysis } =
    params;

  if (fromPath === toPath) {
    return { blocked: false, reason: null };
  }

  // Leaving RFID Scanner with unrecorded captures (except legitimate transition to Results)
  if (
    fromPath === P5_ROUTE_PATHS.SCANNER &&
    hasPendingScanAttempt &&
    toPath !== P5_ROUTE_PATHS.RESULTS
  ) {
    return { blocked: true, reason: 'P5_PENDING_SCAN_ATTEMPT' };
  }

  // Leaving unconfirmed Result screen to anywhere except its child EPC detail screen
  if (
    fromPath === P5_ROUTE_PATHS.RESULTS &&
    hasUnconfirmedAnalysis &&
    toPath !== P5_ROUTE_PATHS.EPC_DETAIL
  ) {
    return { blocked: true, reason: 'P5_UNCONFIRMED_ANALYSIS' };
  }

  return { blocked: false, reason: null };
}
