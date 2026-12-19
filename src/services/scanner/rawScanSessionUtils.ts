/**
 * Phase 07 R2.7 — Shared Raw Scanning Session Buffer & Removal Safeguards
 * Source Authorities:
 * - HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0 (Góp ý #9.1)
 * - HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0 (Góp ý #9.2)
 * - PROTOTYPE_INTEGRITY_POLICY (Active-scan pause, Removed EPC suppression,
 *   Deliberate re-scan, Draft Recovery alignment)
 *
 * Pure, deterministic state transitions shared by all 8 applicable scanner screens
 * (P1, P2, P3, P5, P7, P8/P9 RFID, P8/P9 QR, P10) and executable R2.7 tests.
 */

import { ScanSessionState } from './scannerContracts';

export type RawScanStatusTone = 'neutral' | 'valid' | 'invalid' | 'warning';

export interface RawScanObservation {
  /** Unique observation identifier inside the active scan session */
  observationId: string;
  /** Canonical or raw EPC string */
  epcCode: string;
  /** Real SKU code if known; null/undefined renders "SKU chưa xác định" (never fabricated) */
  skuCode?: string | null;
  /** Optional product name */
  skuName?: string | null;
  /** ISO capture timestamp */
  capturedAt: string;
  /** Monotonic arrival sequence number within this session (1, 2, 3, ...) */
  sequenceOrder: number;
  /** Optional compact inline status tone (kept lightweight, NO result tabs) */
  statusTone?: RawScanStatusTone;
  /** Optional compact inline status label (e.g. "Hợp lệ", "Không hợp lệ", "Đã xác nhận") */
  statusBadge?: string | null;
  /** Optional compact inline error/validation reason for scanner visibility */
  errorReason?: string | null;
  /** Optional invalid reason code for Sort & Filter sheet */
  invalidReasonCode?: string | null;
  /** Optional extra compact subtitle (e.g. location or scan method) */
  subtitle?: string | null;
  /** Whether row can be removed in this scan session (default true) */
  removable?: boolean;
  /** Explicit Vietnamese reason when removable === false (e.g. P8/P9 mapped/historical tag) */
  lockedReason?: string | null;
  /** True ONLY for P8/P9 real-time durably confirmed receipt tags */
  isCommittedConfirmation?: boolean;
  /** Linked tagId for P8/P9 revocation */
  tagId?: string | null;
  /** Linked scanner event id */
  rawEventId?: string | null;
}

export interface RawScanSessionBufferState {
  /** Retained observations currently visible in the unified Raw EPC List */
  observations: RawScanObservation[];
  /** Observation IDs explicitly removed by the user in this session */
  removedObservationIds: string[];
  /** Canonical EPC codes suppressed from passive physical re-capture until deliberate re-scan */
  suppressedEpcCodes: string[];
  /** Total raw physical reads observed before dedup/suppression */
  rawPhysicalReadCount: number;
  /** Count of passive antenna reads ignored because the EPC was explicitly removed */
  suppressedReadCount: number;
  /** Monotonic arrival sequence counter */
  nextSequence: number;
}

export interface AppendRawScanObservationInput {
  observationId?: string;
  epcCode: string;
  skuCode?: string | null;
  skuName?: string | null;
  capturedAt?: string;
  statusTone?: RawScanStatusTone;
  statusBadge?: string | null;
  errorReason?: string | null;
  invalidReasonCode?: string | null;
  subtitle?: string | null;
  removable?: boolean;
  lockedReason?: string | null;
  isCommittedConfirmation?: boolean;
  tagId?: string | null;
  rawEventId?: string | null;
}

export interface AppendRawScanObservationResult {
  state: RawScanSessionBufferState;
  outcome: 'ADDED' | 'SUPPRESSED' | 'DUPLICATE_COALESCED';
  observation?: RawScanObservation;
}

export interface RemoveRawScanObservationsResult {
  state: RawScanSessionBufferState;
  removedCount: number;
  removedObservations: RawScanObservation[];
  newlySuppressedEpcs: string[];
}

export interface AllowRescanResult {
  state: RawScanSessionBufferState;
  releasedCount: number;
}

export interface CanonicalScannerStatusMeta {
  statusLabel: 'Sẵn sàng quét' | 'Đang quét' | 'Đã tạm dừng';
  buttonLabel: 'Bắt đầu Quét' | 'Dừng Quét' | 'Tiếp tục Quét';
  isScanning: boolean;
  isPaused: boolean;
  dotColorClass: string;
  badgeClass: string;
}

export const RAW_SCAN_DEFAULT_SKU_FALLBACK = 'SKU chưa xác định';

export function normalizeRawScanEpc(code: string): string {
  return code.trim().toUpperCase();
}

export function createEmptyRawScanSessionBuffer(): RawScanSessionBufferState {
  return {
    observations: [],
    removedObservationIds: [],
    suppressedEpcCodes: [],
    rawPhysicalReadCount: 0,
    suppressedReadCount: 0,
    nextSequence: 1,
  };
}

/**
 * Canonical scanner status label & primary CTA mapping (AC-02).
 * Consistent across P1, P2, P3, P5, P7, P8/P9, P10:
 * - IDLE -> "Sẵn sàng quét" / "Bắt đầu Quét"
 * - SCANNING -> "Đang quét" / "Dừng Quét"
 * - PAUSED -> "Đã tạm dừng" / "Tiếp tục Quét"
 */
export function getCanonicalScannerStatusMeta(
  scanState: ScanSessionState
): CanonicalScannerStatusMeta {
  if (scanState === ScanSessionState.SCANNING) {
    return {
      statusLabel: 'Đang quét',
      buttonLabel: 'Dừng Quét',
      isScanning: true,
      isPaused: false,
      dotColorClass: 'bg-[#00A63E] animate-pulse',
      badgeClass: 'bg-[#DCFCE7] text-[#008236]',
    };
  }
  if (scanState === ScanSessionState.PAUSED) {
    return {
      statusLabel: 'Đã tạm dừng',
      buttonLabel: 'Tiếp tục Quét',
      isScanning: false,
      isPaused: true,
      dotColorClass: 'bg-[#F59E0B]',
      badgeClass: 'bg-[#FEF3C7] text-[#B45309]',
    };
  }
  return {
    statusLabel: 'Sẵn sàng quét',
    buttonLabel: 'Bắt đầu Quét',
    isScanning: false,
    isPaused: false,
    dotColorClass: 'bg-[#99A1AF]',
    badgeClass: 'bg-[#F3F4F6] text-[#4A5565]',
  };
}

/**
 * Appends a raw scan observation while enforcing:
 * 1. Session-level suppressed EPC guard (AC-10): removed EPCs are NOT resurrected
 *    by repeated passive physical reads until deliberate re-scan is enabled.
 * 2. Optional deduplication by canonical EPC (matching P1/P2/P3/P5/P7/P10 RFID behavior).
 * 3. Newest-first insertion (P3 Master Visual Reference default order).
 */
export function appendRawScanObservation(
  state: RawScanSessionBufferState,
  input: AppendRawScanObservationInput,
  options?: {
    deduplicateByEpc?: boolean;
    newestFirst?: boolean;
  }
): AppendRawScanObservationResult {
  const canonical = normalizeRawScanEpc(input.epcCode);
  if (!canonical) {
    return { state, outcome: 'DUPLICATE_COALESCED' };
  }

  const nextPhysicalCount = state.rawPhysicalReadCount + 1;
  const suppressedSet = new Set(
    state.suppressedEpcCodes.map(normalizeRawScanEpc)
  );

  // AC-10: Do NOT resurrect an explicitly removed EPC on passive physical re-read
  if (suppressedSet.has(canonical)) {
    return {
      state: {
        ...state,
        rawPhysicalReadCount: nextPhysicalCount,
        suppressedReadCount: state.suppressedReadCount + 1,
      },
      outcome: 'SUPPRESSED',
    };
  }

  const deduplicateByEpc = options?.deduplicateByEpc ?? true;
  if (
    deduplicateByEpc &&
    state.observations.some(
      (obs) => normalizeRawScanEpc(obs.epcCode) === canonical
    )
  ) {
    return {
      state: {
        ...state,
        rawPhysicalReadCount: nextPhysicalCount,
      },
      outcome: 'DUPLICATE_COALESCED',
    };
  }

  const seq = state.nextSequence;
  const observation: RawScanObservation = {
    observationId:
      input.observationId ?? `OBS-${seq}-${canonical}-${Date.now()}`,
    epcCode: input.epcCode.trim(),
    skuCode: input.skuCode ?? null,
    skuName: input.skuName ?? null,
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    sequenceOrder: seq,
    statusTone: input.statusTone ?? 'neutral',
    statusBadge: input.statusBadge ?? null,
    errorReason: input.errorReason ?? null,
    invalidReasonCode: input.invalidReasonCode ?? null,
    subtitle: input.subtitle ?? null,
    removable: input.removable ?? true,
    lockedReason: input.lockedReason ?? null,
    isCommittedConfirmation: input.isCommittedConfirmation ?? false,
    tagId: input.tagId ?? null,
    rawEventId: input.rawEventId ?? null,
  };

  const newestFirst = options?.newestFirst ?? true;
  const nextObservations = newestFirst
    ? [observation, ...state.observations]
    : [...state.observations, observation];

  return {
    state: {
      ...state,
      observations: nextObservations,
      rawPhysicalReadCount: nextPhysicalCount,
      nextSequence: seq + 1,
    },
    outcome: 'ADDED',
    observation,
  };
}

/**
 * Freezes the exact eligible selected observation IDs when a bulk confirmation
 * dialog opens (AC-04 / AC-09) so newly arriving reads or stale rows cannot
 * sneak into the deletion set.
 */
export function freezeSelectionForRemoval<
  T extends { observationId: string; removable?: boolean }
>(
  items: readonly T[],
  selectedIds: ReadonlySet<string>
): { frozenIds: string[]; frozenItems: T[] } {
  const frozenItems = items.filter(
    (item) =>
      selectedIds.has(item.observationId) && item.removable !== false
  );
  return {
    frozenIds: frozenItems.map((item) => item.observationId),
    frozenItems,
  };
}

/**
 * Removes ONLY the exact frozen observation IDs from the active scan buffer,
 * records their IDs in `removedObservationIds`, and adds their canonical EPCs
 * to `suppressedEpcCodes` so repeated physical antenna reads do not resurrect them
 * (AC-03, AC-04, AC-10).
 */
export function removeRawScanObservations(
  state: RawScanSessionBufferState,
  frozenObservationIds: readonly string[]
): RemoveRawScanObservationsResult {
  const targetIdSet = new Set(
    frozenObservationIds.map((id) => id.trim()).filter(Boolean)
  );
  if (targetIdSet.size === 0) {
    return {
      state,
      removedCount: 0,
      removedObservations: [],
      newlySuppressedEpcs: [],
    };
  }

  const removedObservations: RawScanObservation[] = [];
  const remainingObservations: RawScanObservation[] = [];

  for (const obs of state.observations) {
    if (targetIdSet.has(obs.observationId) && obs.removable !== false) {
      removedObservations.push(obs);
    } else {
      remainingObservations.push(obs);
    }
  }

  if (removedObservations.length === 0) {
    return {
      state,
      removedCount: 0,
      removedObservations: [],
      newlySuppressedEpcs: [],
    };
  }

  const suppressedSet = new Set(
    state.suppressedEpcCodes.map(normalizeRawScanEpc)
  );
  const newlySuppressedEpcs: string[] = [];
  for (const removed of removedObservations) {
    const canonical = normalizeRawScanEpc(removed.epcCode);
    if (canonical && !suppressedSet.has(canonical)) {
      suppressedSet.add(canonical);
      newlySuppressedEpcs.push(canonical);
    }
  }

  const removedIdSet = new Set(state.removedObservationIds);
  for (const removed of removedObservations) {
    removedIdSet.add(removed.observationId);
  }

  return {
    state: {
      ...state,
      observations: remainingObservations,
      removedObservationIds: Array.from(removedIdSet),
      suppressedEpcCodes: Array.from(suppressedSet),
    },
    removedCount: removedObservations.length,
    removedObservations,
    newlySuppressedEpcs,
  };
}

/**
 * Deliberate Re-Scan Mechanism (AC-11):
 * Explicitly releases suppressed EPCs so the user can intentionally re-scan them
 * in the current session, WITHOUT resurrecting previously deleted observations.
 */
export function allowRescanSuppressedEpcs(
  state: RawScanSessionBufferState,
  targetEpcs?: readonly string[]
): AllowRescanResult {
  if (state.suppressedEpcCodes.length === 0) {
    return { state, releasedCount: 0 };
  }

  if (!targetEpcs || targetEpcs.length === 0) {
    const releasedCount = state.suppressedEpcCodes.length;
    return {
      state: {
        ...state,
        suppressedEpcCodes: [],
      },
      releasedCount,
    };
  }

  const releaseSet = new Set(targetEpcs.map(normalizeRawScanEpc));
  const remaining: string[] = [];
  let releasedCount = 0;
  for (const epc of state.suppressedEpcCodes) {
    if (releaseSet.has(normalizeRawScanEpc(epc))) {
      releasedCount += 1;
    } else {
      remaining.push(epc);
    }
  }

  return {
    state: {
      ...state,
      suppressedEpcCodes: remaining,
    },
    releasedCount,
  };
}

/**
 * Returns ONLY the retained EPC codes in chronological arrival order
 * for downstream recording (`Ghi nhận`) so removed EPCs are strictly excluded (AC-12).
 */
export function extractRetainedEpcCodes(
  observations: readonly RawScanObservation[]
): string[] {
  return [...observations]
    .sort((a, b) => a.sequenceOrder - b.sequenceOrder)
    .map((obs) => obs.epcCode);
}

/**
 * Reconciles a restored UNRECORDED scanner recovery checkpoint against
 * `suppressedEpcCodes` & `removedObservationIds` so reload/restore NEVER
 * resurrects removed scanner EPCs (AC-21).
 */
export function reconcileRawScanRecoveryPayload(payload: {
  epcCodes: readonly string[];
  removedObservationIds?: readonly string[];
  suppressedEpcCodes?: readonly string[];
  capturedAt: string;
}): {
  retainedEpcCodes: string[];
  removedObservationIds: string[];
  suppressedEpcCodes: string[];
  excludedCount: number;
} {
  const suppressedSet = new Set(
    (payload.suppressedEpcCodes ?? []).map(normalizeRawScanEpc)
  );
  const retainedEpcCodes: string[] = [];
  const seen = new Set<string>();
  let excludedCount = 0;

  for (const raw of payload.epcCodes) {
    const canonical = normalizeRawScanEpc(raw);
    if (!canonical) continue;
    if (suppressedSet.has(canonical)) {
      excludedCount += 1;
      continue;
    }
    if (!seen.has(canonical)) {
      seen.add(canonical);
      retainedEpcCodes.push(raw.trim());
    }
  }

  return {
    retainedEpcCodes,
    removedObservationIds: [...(payload.removedObservationIds ?? [])],
    suppressedEpcCodes: Array.from(suppressedSet),
    excludedCount,
  };
}
