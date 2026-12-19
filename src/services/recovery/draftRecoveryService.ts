/**
 * Phase 07 R2.6 (GÓP Ý #8) — Shared Durable Local Draft Recovery Service
 * Source Authority: HUMAN_BA_DRAFT_RECOVERY_V1.0 (AC-26 .. AC-38)
 *
 * Architectural Guarantees:
 * - Stored in a SEPARATE localStorage namespace (`hmk_rfid_draft_recovery_v1::`)
 *   and NEVER mutates authoritative `MockDomainRepository` records or calls `localStorage.clear()`.
 * - Scoped strictly by `(actorId, warehouseId, moduleId, documentId | workingSessionId)`.
 * - Distinguishes official persisted business draft (`lastBusinessSavedAt`) from
 *   device-local recovery checkpoint (`recoverySavedAt`) and unrecorded scanner
 *   captures (`pendingScannerPayload` tagged `'UNRECORDED'`).
 * - Revalidates actor, warehouse, terminal status, source document eligibility,
 *   base document revision/fingerprint, P8/P9 reconciliation cycle, and filters
 *   out already-committed Auto-Fix operation IDs so Auto-Fix is NEVER replayed.
 * - Supports an injectable `Storage` adapter for deterministic storage quota /
 *   write failure testing (AC-34) without fake green success states.
 */

export const DRAFT_RECOVERY_STORAGE_PREFIX = 'hmk_rfid_draft_recovery_v1::';
export const DRAFT_RECOVERY_SCHEMA_VERSION = 1 as const;

export type DraftRecoveryModuleId =
  | 'P1'
  | 'P2'
  | 'P3'
  | 'P5'
  | 'P7'
  | 'P8'
  | 'P10';

export type DraftRecoveryStatus = 'ACTIVE' | 'CONFLICT' | 'EXPIRED';

export type DraftSaveIndicatorStatus =
  | 'SAVED_DRAFT'
  | 'UNSAVED'
  | 'UNSAVED_WITH_RECOVERY'
  | 'LOCAL_RECOVERY_SAVED'
  | 'SAVING_RECOVERY'
  | 'RECOVERY_FAILED'
  | 'OFFICIAL_COMMITTED';

export interface UnrecordedScannerPayload {
  /** Strictly tagged UNRECORDED — NEVER auto-committed as official scanned results */
  tag: 'UNRECORDED';
  epcCodes: string[];
  /** R2.7 (AC-21): Explicitly removed scanner observation IDs so restore never resurrects them */
  removedObservationIds?: string[];
  /** R2.7 (AC-21): Canonical EPC codes suppressed in the scanner session */
  suppressedEpcCodes?: string[];
  capturedAt: string;
}

export interface DraftRecoveryCheckpoint<TPayload = unknown> {
  recoveryId: string;
  schemaVersion: typeof DRAFT_RECOVERY_SCHEMA_VERSION;
  moduleId: DraftRecoveryModuleId;
  documentId: string | null;
  workingSessionId: string;
  sourceDocumentId?: string | null;
  documentCode?: string | null;
  baseDocumentRevision?: string | null;
  baseDocumentFingerprint?: string | null;
  warehouseId: string;
  actorId: string;
  receivingType?: string | null;
  selectedLocationId?: string | null;
  recordedWorkingPayload: TPayload;
  pendingScannerPayload?: UnrecordedScannerPayload | null;
  referencedCommittedOperationIds?: string[];
  reconciliationCycleNumber?: number | null;
  lastBusinessSavedAt?: string | null;
  recoverySavedAt: string;
  recoveryStatus: DraftRecoveryStatus;
}

export type RecoveryCompatibilityCode =
  | 'READY'
  | 'CORRUPT_CHECKPOINT'
  | 'SCOPE_MISMATCH'
  | 'BLOCKED_TERMINAL'
  | 'SOURCE_CONFLICT'
  | 'REVISION_CONFLICT'
  | 'CYCLE_CONFLICT';

export interface RecoveryCompatibilityLiveContext {
  activeActorId: string;
  activeWarehouseId: string;
  /** Current status of the official document if `documentId` is non-null */
  liveDocumentStatus?: string | null;
  /** Terminal statuses that must strictly block restore (defaults to COMPLETED/CANCELLED/DISPATCHED) */
  terminalStatuses?: string[];
  /** Current revision string (e.g. `updatedAt` or version) of the official document */
  liveBaseDocumentRevision?: string | null;
  /** Optional structural fingerprint of the official document */
  liveBaseDocumentFingerprint?: string | null;
  /** Whether the source document (e.g. Packing List / Transfer) is still eligible */
  sourceDocumentEligible?: boolean;
  sourceConflictReason?: string;
  /** Current reconciliation cycle number for P8/P9 batch sessions */
  liveReconciliationCycleNumber?: number | null;
  /** Set/list of already-committed Auto-Fix or business operation IDs */
  committedOperationIds?: readonly string[];
}

export interface RecoveryCompatibilityResult {
  compatible: boolean;
  code: RecoveryCompatibilityCode;
  message: string;
  /** Auto-Fix or committed operations already applied on authoritative state (MUST NOT be replayed) */
  alreadyCommittedOperationIds: string[];
  /** Indicates the checkpoint also carries unrecorded scanner captures (must remain UNRECORDED) */
  hasUnrecordedScannerPayload: boolean;
}

export interface RecoveryStorageResult<TPayload = unknown> {
  ok: boolean;
  storageKey: string;
  checkpoint?: DraftRecoveryCheckpoint<TPayload>;
  error?: string;
}

const DEFAULT_TERMINAL_STATUSES = new Set([
  'COMPLETED',
  'CANCELLED',
  'DISPATCHED',
  'RECEIVED',
  'RECEIVED_WITH_DISCREPANCY',
  'CLOSED',
]);

function resolveStorage(override?: Storage | null): Storage | null {
  if (override !== undefined) return override;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      const candidate = (globalThis as unknown as { localStorage?: Storage })
        .localStorage;
      return candidate ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

export function formatClockTimeHHmmss(
  isoOrDate: string | Date | null | undefined
): string {
  if (!isoOrDate) return '--:--:--';
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function buildRecoveryStorageKey(params: {
  actorId: string;
  warehouseId: string;
  moduleId: DraftRecoveryModuleId;
  documentId?: string | null;
  workingSessionId?: string | null;
}): string {
  const scopeTarget = params.documentId
    ? `DOC_${params.documentId}`
    : `NEW_${params.workingSessionId ?? 'DEFAULT'}`;
  return [
    DRAFT_RECOVERY_STORAGE_PREFIX,
    encodeURIComponent(params.actorId || 'UNKNOWN_ACTOR'),
    '::',
    encodeURIComponent(params.warehouseId || 'UNKNOWN_WH'),
    '::',
    params.moduleId,
    '::',
    encodeURIComponent(scopeTarget),
  ].join('');
}

export function isValidRecoveryCheckpointShape(
  raw: unknown
): raw is DraftRecoveryCheckpoint {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== DRAFT_RECOVERY_SCHEMA_VERSION) return false;
  if (typeof obj.recoveryId !== 'string' || !obj.recoveryId) return false;
  if (typeof obj.moduleId !== 'string' || !obj.moduleId) return false;
  if (typeof obj.workingSessionId !== 'string' || !obj.workingSessionId) {
    return false;
  }
  if (typeof obj.warehouseId !== 'string' || !obj.warehouseId) return false;
  if (typeof obj.actorId !== 'string' || !obj.actorId) return false;
  if (typeof obj.recoverySavedAt !== 'string' || !obj.recoverySavedAt) {
    return false;
  }
  if (!('recordedWorkingPayload' in obj)) return false;
  return true;
}

function sanitizeUnrecordedScannerPayload(
  payload?: UnrecordedScannerPayload | null
): UnrecordedScannerPayload | null {
  if (!payload) return null;
  const suppressedSet = new Set(
    (payload.suppressedEpcCodes ?? [])
      .map((code) => code.trim().toUpperCase())
      .filter((code) => code.length > 0)
  );
  const filteredEpcCodes = payload.epcCodes.filter(
    (code) => !suppressedSet.has(code.trim().toUpperCase())
  );
  return {
    tag: 'UNRECORDED',
    epcCodes: filteredEpcCodes,
    removedObservationIds: payload.removedObservationIds
      ? [...payload.removedObservationIds]
      : undefined,
    suppressedEpcCodes:
      suppressedSet.size > 0 ? Array.from(suppressedSet) : undefined,
    capturedAt: payload.capturedAt,
  };
}

export function saveRecoveryCheckpoint<TPayload>(
  params: {
    moduleId: DraftRecoveryModuleId;
    actorId: string;
    warehouseId: string;
    documentId: string | null;
    workingSessionId: string;
    sourceDocumentId?: string | null;
    documentCode?: string | null;
    baseDocumentRevision?: string | null;
    baseDocumentFingerprint?: string | null;
    receivingType?: string | null;
    selectedLocationId?: string | null;
    recordedWorkingPayload: TPayload;
    pendingScannerPayload?: UnrecordedScannerPayload | null;
    referencedCommittedOperationIds?: string[];
    reconciliationCycleNumber?: number | null;
    lastBusinessSavedAt?: string | null;
    recoveryStatus?: DraftRecoveryStatus;
    nowIso?: string;
  },
  storageOverride?: Storage | null
): RecoveryStorageResult<TPayload> {
  const storageKey = buildRecoveryStorageKey({
    actorId: params.actorId,
    warehouseId: params.warehouseId,
    moduleId: params.moduleId,
    documentId: params.documentId,
    workingSessionId: params.workingSessionId,
  });
  const storage = resolveStorage(storageOverride);
  const nowIso = params.nowIso ?? new Date().toISOString();

  const checkpoint: DraftRecoveryCheckpoint<TPayload> = {
    recoveryId: storageKey,
    schemaVersion: DRAFT_RECOVERY_SCHEMA_VERSION,
    moduleId: params.moduleId,
    documentId: params.documentId,
    workingSessionId: params.workingSessionId,
    sourceDocumentId: params.sourceDocumentId ?? null,
    documentCode: params.documentCode ?? null,
    baseDocumentRevision: params.baseDocumentRevision ?? null,
    baseDocumentFingerprint: params.baseDocumentFingerprint ?? null,
    warehouseId: params.warehouseId,
    actorId: params.actorId,
    receivingType: params.receivingType ?? null,
    selectedLocationId: params.selectedLocationId ?? null,
    recordedWorkingPayload: params.recordedWorkingPayload,
    pendingScannerPayload: sanitizeUnrecordedScannerPayload(
      params.pendingScannerPayload
    ),
    referencedCommittedOperationIds: params.referencedCommittedOperationIds
      ? [...params.referencedCommittedOperationIds]
      : [],
    reconciliationCycleNumber: params.reconciliationCycleNumber ?? null,
    lastBusinessSavedAt: params.lastBusinessSavedAt ?? null,
    recoverySavedAt: nowIso,
    recoveryStatus: params.recoveryStatus ?? 'ACTIVE',
  };

  if (!storage) {
    return {
      ok: false,
      storageKey,
      error: 'Bộ nhớ cục bộ trên thiết bị hiện không khả dụng.',
    };
  }

  try {
    storage.setItem(storageKey, JSON.stringify(checkpoint));
    return { ok: true, storageKey, checkpoint };
  } catch (err) {
    const detail =
      err instanceof Error && err.message
        ? err.message
        : 'Không đủ dung lượng bộ nhớ trên thiết bị.';
    return {
      ok: false,
      storageKey,
      error: `Không thể lưu dữ liệu khôi phục: ${detail}`,
    };
  }
}

export function loadRecoveryCheckpoint<TPayload = unknown>(
  params: {
    actorId: string;
    warehouseId: string;
    moduleId: DraftRecoveryModuleId;
    documentId?: string | null;
    workingSessionId?: string | null;
  },
  storageOverride?: Storage | null
): {
  checkpoint: DraftRecoveryCheckpoint<TPayload> | null;
  corrupt: boolean;
  storageKey: string;
} {
  const storageKey = buildRecoveryStorageKey(params);
  const storage = resolveStorage(storageOverride);
  if (!storage) {
    return { checkpoint: null, corrupt: false, storageKey };
  }
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return { checkpoint: null, corrupt: false, storageKey };
    const parsed: unknown = JSON.parse(raw);
    if (!isValidRecoveryCheckpointShape(parsed)) {
      return { checkpoint: null, corrupt: true, storageKey };
    }
    const typed = parsed as DraftRecoveryCheckpoint<TPayload>;
    if (typed.pendingScannerPayload) {
      typed.pendingScannerPayload = sanitizeUnrecordedScannerPayload(
        typed.pendingScannerPayload
      );
    }
    return {
      checkpoint: typed,
      corrupt: false,
      storageKey,
    };
  } catch {
    return { checkpoint: null, corrupt: true, storageKey };
  }
}

export function listModuleRecoveryCheckpoints<TPayload = unknown>(
  params: {
    actorId: string;
    warehouseId: string;
    moduleId: DraftRecoveryModuleId;
    onlyUnsavedNew?: boolean;
  },
  storageOverride?: Storage | null
): DraftRecoveryCheckpoint<TPayload>[] {
  const storage = resolveStorage(storageOverride);
  if (!storage) return [];

  const scopePrefix = [
    DRAFT_RECOVERY_STORAGE_PREFIX,
    encodeURIComponent(params.actorId || 'UNKNOWN_ACTOR'),
    '::',
    encodeURIComponent(params.warehouseId || 'UNKNOWN_WH'),
    '::',
    params.moduleId,
    '::',
  ].join('');

  const results: DraftRecoveryCheckpoint<TPayload>[] = [];
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !key.startsWith(scopePrefix)) continue;
      const raw = storage.getItem(key);
      if (!raw) continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (!isValidRecoveryCheckpointShape(parsed)) continue;
        if (
          parsed.actorId !== params.actorId ||
          parsed.warehouseId !== params.warehouseId ||
          parsed.moduleId !== params.moduleId
        ) {
          continue;
        }
        if (params.onlyUnsavedNew && parsed.documentId !== null) {
          continue;
        }
        results.push(parsed as DraftRecoveryCheckpoint<TPayload>);
      } catch {
        // Ignore corrupt entries during enumeration; handled safely on explicit load
      }
    }
  } catch {
    return [];
  }

  return results.sort((a, b) =>
    b.recoverySavedAt.localeCompare(a.recoverySavedAt)
  );
}

export function clearRecoveryCheckpoint(
  params: {
    actorId: string;
    warehouseId: string;
    moduleId: DraftRecoveryModuleId;
    documentId?: string | null;
    workingSessionId?: string | null;
  },
  storageOverride?: Storage | null
): boolean {
  const storageKey = buildRecoveryStorageKey(params);
  return clearRecoveryCheckpointByKey(storageKey, storageOverride);
}

export function clearRecoveryCheckpointByKey(
  storageKey: string,
  storageOverride?: Storage | null
): boolean {
  const storage = resolveStorage(storageOverride);
  if (!storage) return false;
  try {
    storage.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears ONLY draft recovery entries belonging to the recovery namespace.
 * Never calls `localStorage.clear()` and never touches `MockDomainRepository` keys.
 */
export function clearAllDraftRecoveryEntriesForTest(
  storageOverride?: Storage | null
): void {
  const storage = resolveStorage(storageOverride);
  if (!storage) return;
  const keysToRemove: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && key.startsWith(DRAFT_RECOVERY_STORAGE_PREFIX)) {
      keysToRemove.push(key);
    }
  }
  for (const key of keysToRemove) {
    storage.removeItem(key);
  }
}

/**
 * Pure revalidation engine enforcing AC-31, AC-32, AC-33, AC-35, AC-36, AC-37.
 */
export function evaluateRecoveryCompatibility(
  checkpoint: DraftRecoveryCheckpoint | null | undefined,
  live: RecoveryCompatibilityLiveContext
): RecoveryCompatibilityResult {
  if (!checkpoint || !isValidRecoveryCheckpointShape(checkpoint)) {
    return {
      compatible: false,
      code: 'CORRUPT_CHECKPOINT',
      message:
        'Dữ liệu khôi phục trên thiết bị bị lỗi định dạng hoặc không còn tương thích.',
      alreadyCommittedOperationIds: [],
      hasUnrecordedScannerPayload: false,
    };
  }

  const hasUnrecordedScannerPayload = Boolean(
    checkpoint.pendingScannerPayload &&
      checkpoint.pendingScannerPayload.tag === 'UNRECORDED' &&
      checkpoint.pendingScannerPayload.epcCodes.length > 0
  );

  // AC-31: Strict actor & warehouse isolation
  if (
    checkpoint.actorId !== live.activeActorId ||
    checkpoint.warehouseId !== live.activeWarehouseId
  ) {
    return {
      compatible: false,
      code: 'SCOPE_MISMATCH',
      message:
        'Dữ liệu khôi phục thuộc tài khoản hoặc kho làm việc khác nên không được áp dụng.',
      alreadyCommittedOperationIds: [],
      hasUnrecordedScannerPayload,
    };
  }

  // AC-33: Terminal document status strictly blocks restore
  if (live.liveDocumentStatus) {
    const terminalSet = live.terminalStatuses
      ? new Set(live.terminalStatuses.map((s) => s.toUpperCase()))
      : DEFAULT_TERMINAL_STATUSES;
    if (terminalSet.has(live.liveDocumentStatus.toUpperCase())) {
      return {
        compatible: false,
        code: 'BLOCKED_TERMINAL',
        message: `Phiếu gốc đã chuyển sang trạng thái kết thúc (${live.liveDocumentStatus}). Không thể khôi phục dữ liệu tạm lên phiếu đã hoàn thành hoặc đã hủy.`,
        alreadyCommittedOperationIds: [],
        hasUnrecordedScannerPayload,
      };
    }
  }

  // Source document eligibility check (e.g. PL completed/cancelled or Transfer already received)
  if (live.sourceDocumentEligible === false) {
    return {
      compatible: false,
      code: 'SOURCE_CONFLICT',
      message:
        live.sourceConflictReason ??
        'Chứng từ nguồn không còn hợp lệ để tiếp tục thao tác với bản khôi phục này.',
      alreadyCommittedOperationIds: [],
      hasUnrecordedScannerPayload,
    };
  }

  // AC-36: P8/P9 reconciliation cycle compatibility
  if (
    checkpoint.reconciliationCycleNumber !== null &&
    checkpoint.reconciliationCycleNumber !== undefined &&
    live.liveReconciliationCycleNumber !== null &&
    live.liveReconciliationCycleNumber !== undefined &&
    checkpoint.reconciliationCycleNumber !== live.liveReconciliationCycleNumber
  ) {
    return {
      compatible: false,
      code: 'CYCLE_CONFLICT',
      message: `Chu kỳ đối soát đã thay đổi (bản khôi phục ở chu kỳ #${checkpoint.reconciliationCycleNumber}, hiện tại là chu kỳ #${live.liveReconciliationCycleNumber}). Không thể khôi phục chéo chu kỳ.`,
      alreadyCommittedOperationIds: [],
      hasUnrecordedScannerPayload,
    };
  }

  // AC-32: Revision / fingerprint conflict detection (never silently overwrite!)
  if (
    checkpoint.baseDocumentRevision &&
    live.liveBaseDocumentRevision &&
    checkpoint.baseDocumentRevision !== live.liveBaseDocumentRevision
  ) {
    return {
      compatible: false,
      code: 'REVISION_CONFLICT',
      message:
        'Phiếu gốc đã có phiên bản mới hơn kể từ thời điểm lưu khôi phục. Để tránh ghi đè dữ liệu mới, vui lòng xem lại dữ liệu mới nhất hoặc bỏ bản khôi phục cũ.',
      alreadyCommittedOperationIds: [],
      hasUnrecordedScannerPayload,
    };
  }

  if (
    checkpoint.baseDocumentFingerprint &&
    live.liveBaseDocumentFingerprint &&
    checkpoint.baseDocumentFingerprint !== live.liveBaseDocumentFingerprint
  ) {
    return {
      compatible: false,
      code: 'REVISION_CONFLICT',
      message:
        'Nội dung phiếu gốc đã thay đổi so với thời điểm lưu khôi phục. Không tự động ghi đè hoặc gộp ngầm.',
      alreadyCommittedOperationIds: [],
      hasUnrecordedScannerPayload,
    };
  }

  // AC-35: Identify already-committed Auto-Fix operations so they are NEVER replayed
  const committedSet = new Set(live.committedOperationIds ?? []);
  const alreadyCommittedOperationIds = (
    checkpoint.referencedCommittedOperationIds ?? []
  ).filter((opId) => committedSet.has(opId));

  return {
    compatible: true,
    code: 'READY',
    message: 'Dữ liệu khôi phục hợp lệ và sẵn sàng áp dụng.',
    alreadyCommittedOperationIds,
    hasUnrecordedScannerPayload,
  };
}
