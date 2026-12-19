/**
 * Phase 08 — Refinement #09 (REQ-01): Global Return-to-List Policy
 *
 * Canonical destination resolution and exit-guard decision matrix (Cases A–H)
 * for the global "Về danh sách" action across all 9 active modules
 * (P1, P2, P3, P4, P5, P7, P8, P9, P10 — P6 remains permanently deactivated).
 */

import { AppRoutePath } from '../../app/RouteRegistry';
import { P8_ROUTE_PATHS } from '../../modules/epc-batch/p8Routes';
import { P7_ROUTE_PATHS } from '../../modules/epc-disposal/p7Routes';
import { P4_ROUTE_PATHS } from '../../modules/epc-radar/p4Routes';
import { P3_ROUTE_PATHS } from '../../modules/location-transfer/p3Routes';
import { P10_ROUTE_PATHS } from '../../modules/packing-receiving/p10Routes';
import { P5_ROUTE_PATHS } from '../../modules/stocktake/p5Routes';
import { P2_ROUTE_PATHS } from '../../modules/transfer-in/p2Routes';
import { P1_ROUTE_PATHS } from '../../modules/transfer-out/p1Routes';

export type ReturnToListModuleId =
  | 'P1'
  | 'P2'
  | 'P3'
  | 'P4'
  | 'P5'
  | 'P7'
  | 'P8'
  | 'P9'
  | 'P10'
  | 'NEW_EPC_HISTORY';

export type P10ReturnOrigin = 'RECEIVING_DOCUMENTS' | 'PACKING_LISTS';

export interface ResolveReturnDestinationOptions {
  /**
   * P10 origin-aware destination selector:
   * - 'RECEIVING_DOCUMENTS' -> /receiving-documents (Supplier Receiving flow)
   * - 'PACKING_LISTS'       -> /packing-lists (Packing List flow)
   */
  p10Origin?: P10ReturnOrigin;
}

/**
 * Resolves the canonical module list / logical entry route for "Về danh sách".
 */
export function resolveModuleReturnDestination(
  moduleId: ReturnToListModuleId,
  options?: ResolveReturnDestinationOptions
): AppRoutePath {
  switch (moduleId) {
    case 'P1':
      return P1_ROUTE_PATHS.LIST;
    case 'P2':
      return P2_ROUTE_PATHS.LIST;
    case 'P3':
      return P3_ROUTE_PATHS.LIST;
    case 'P4':
      return P4_ROUTE_PATHS.SETUP;
    case 'P5':
      return P5_ROUTE_PATHS.LIST;
    case 'P7':
      return P7_ROUTE_PATHS.LIST;
    case 'P8':
    case 'P9':
      return P8_ROUTE_PATHS.LIST;
    case 'P10':
      return options?.p10Origin === 'PACKING_LISTS'
        ? P10_ROUTE_PATHS.PACKING_LISTS
        : P10_ROUTE_PATHS.RECEIVING_DOCUMENTS;
    case 'NEW_EPC_HISTORY':
      return '/epc/history';
  }
}

export type ReturnToListDocumentLifecycle =
  | 'NEW_WORKING'
  | 'DRAFT'
  | 'IN_TRANSIT'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'READ_ONLY'
  | 'REALTIME_CONFIRMED';

export type ReturnToListGuardDecisionKind =
  | 'DIRECT_NAVIGATE'
  | 'PROMPT_SCANNER_EXIT'
  | 'PROMPT_UNSAVED_CHANGES'
  | 'PROMPT_CLEAN_DRAFT';

export type ReturnToListDecisionMode =
  | 'DIRECT'
  | 'PROMPT_SCANNER_EXIT'
  | 'PROMPT_UNSAVED_CHANGES'
  | 'PROMPT_CLEAN_DRAFT';

export interface ReturnToListGuardInput {
  /** Active scanner screen with unrecorded EPCs in buffer (Case G) */
  hasUnrecordedScanData?: boolean;
  /** Convenience flag indicating an active scanner screen */
  isActiveScanner?: boolean;
  /** Document / workflow lifecycle state (optional when using convenience boolean flags) */
  lifecycle?: ReturnToListDocumentLifecycle;
  /** Convenience flag for read-only/completed/cancelled/in-transit states */
  isReadOnly?: boolean;
  /** Convenience flag for draft lifecycle */
  isDraft?: boolean;
  /** Convenience flag for unsaved new working session */
  isNewWorkingSession?: boolean;
  /** Convenience flag for uncompleted entries in a working session */
  hasWorkingEntries?: boolean;
  /** Convenience flag for P8/P9 real-time confirmed flows (Case H) */
  isRealTimeConfirmedModule?: boolean;
  /** True when working memory has unsaved business mutations compared to persisted state (Case A / C) */
  isDirty?: boolean;
  /** True when the document is already persisted as a DRAFT (enables Case B when !isDirty) */
  isPersistedDraft?: boolean;
  /** True when this flow supports saving draft before returning (Intent B: "Lưu tạm & Về danh sách") */
  canSaveDraft?: boolean;
  /** True when a non-draft working session (e.g., P3 scan results, P5 unconfirmed analysis) has uncompleted work */
  hasUncompletedWorkingSession?: boolean;
}

export interface ReturnToListGuardDecision {
  kind: ReturnToListGuardDecisionKind;
  mode: ReturnToListDecisionMode;
  canSaveDraft: boolean;
  caseCode: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
}

function toMode(kind: ReturnToListGuardDecisionKind): ReturnToListDecisionMode {
  return kind === 'DIRECT_NAVIGATE' ? 'DIRECT' : kind;
}

/**
 * Evaluates the exact Refinement #09 Exit Guard Policy (Cases A–H):
 * - Case G: Active scanner with unrecorded EPCs -> PROMPT_SCANNER_EXIT
 * - Cases D/E/F: IN_TRANSIT / COMPLETED / CANCELLED / READ_ONLY -> DIRECT_NAVIGATE
 * - Case H: REALTIME_CONFIRMED (P8/P9 real-time confirmed batch) -> DIRECT_NAVIGATE (preserves confirmed receipts)
 * - Case A: Dirty draft (persisted or unsaved new draft with edits) -> PROMPT_UNSAVED_CHANGES
 * - Case C: Uncompleted working session without draft persistence (e.g. P3 results / P5 analysis / unsaved new changes) -> PROMPT_UNSAVED_CHANGES
 * - Case B: Clean persisted draft (isPersistedDraft && !isDirty) -> PROMPT_CLEAN_DRAFT
 * - Otherwise (empty clean new working session): DIRECT_NAVIGATE
 */
export function evaluateReturnToListGuard(
  input: ReturnToListGuardInput
): ReturnToListGuardDecision {
  const mk = (
    kind: ReturnToListGuardDecisionKind,
    canSaveDraft: boolean,
    caseCode: ReturnToListGuardDecision['caseCode']
  ): ReturnToListGuardDecision => ({
    kind,
    mode: toMode(kind),
    canSaveDraft,
    caseCode,
  });

  // Case G: Active scanner with unrecorded EPCs takes highest priority
  if (input.hasUnrecordedScanData) {
    return mk('PROMPT_SCANNER_EXIT', false, 'G');
  }

  // Case H: P8/P9 real-time confirmed receipts exit cleanly without revoking confirmed tags
  if (
    input.lifecycle === 'REALTIME_CONFIRMED' ||
    input.isRealTimeConfirmedModule
  ) {
    return mk('DIRECT_NAVIGATE', false, 'H');
  }

  // Cases D, E, F: Read-only / terminal / in-transit documents navigate immediately with zero warnings
  if (input.lifecycle === 'IN_TRANSIT') {
    return mk('DIRECT_NAVIGATE', false, 'D');
  }
  if (
    input.lifecycle === 'COMPLETED' ||
    input.lifecycle === 'READ_ONLY' ||
    input.isReadOnly
  ) {
    return mk('DIRECT_NAVIGATE', false, 'E');
  }
  if (input.lifecycle === 'CANCELLED') {
    return mk('DIRECT_NAVIGATE', false, 'F');
  }

  // Case A: Dirty draft or dirty working session
  if (input.isDirty) {
    return mk(
      'PROMPT_UNSAVED_CHANGES',
      Boolean(input.canSaveDraft),
      input.isPersistedDraft ? 'A' : 'C'
    );
  }

  // Case C: Non-draft uncompleted working session (e.g., P3 scan results, P5 unconfirmed scan analysis)
  if (
    input.hasUncompletedWorkingSession ||
    (input.isNewWorkingSession && input.hasWorkingEntries)
  ) {
    return mk('PROMPT_UNSAVED_CHANGES', Boolean(input.canSaveDraft), 'C');
  }

  // Case B: Clean persisted DRAFT — NEVER falsely claim unsaved changes; show contextual draft reminder
  if (
    (input.lifecycle === 'DRAFT' || input.isDraft) &&
    input.isPersistedDraft
  ) {
    return mk('PROMPT_CLEAN_DRAFT', false, 'B');
  }

  // Clean empty new setup/session -> direct navigation
  return mk('DIRECT_NAVIGATE', false, 'E');
}
