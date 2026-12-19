/**
 * Phase 07 R2.1 — R21-F02: Real-Time Scanner Controller for P8 RFID & QR Reconciliation
 *
 * Shared between `EpcBatchRfidScannerScreen`, `EpcBatchQrScannerScreen`, and executable
 * scanner integration tests so live scanning behavior is 100% consistent and testable:
 *
 * 1. Event-by-event durable tag confirmation during active capture:
 *    - Subscribes to `scanSimulationService` and processes each new `scanEventId` ONCE.
 *    - Valid tags (`CREATED`, `CANCELLED_BY_BATCH`, `LOST`) transition immediately to
 *      `RECEIPT_CONFIRMED` in `MockDomainRepository` via `confirmBatchTagRealtime(..., persistInvalidImmediately: false)`.
 *    - Invalid observations remain uncommitted in the session buffer until `Ghi nhận`
 *      (so `Hủy` discards only uncommitted captures while preserving durably confirmed tags).
 * 2. Routine RFID repeat coalescing vs deliberate logical / QR duplicate (`Trùng phiên`).
 * 3. Storage failure (`PERSISTENCE_FAILED`):
 *    - Immediately pauses `scanSimulationService`.
 *    - Does NOT show the failed tag as received or mutate repository state.
 *    - Preserves all previously confirmed tags and allows safe retry once storage recovers.
 * 4. `Ghi nhận` finalization:
 *    - Calls `finalizeRealtimeBatchScanSession` so already-confirmed valid tags are NEVER
 *      re-confirmed or duplicated in `recordedValidResults`, `recordedSessionEvidence`, or `auditEvents`.
 * 5. `Hủy` cancellation:
 *    - Preserves all already durably confirmed tags in repository.
 *    - Discards only uncommitted invalid observations and pending failed events.
 */

import {
  BatchScanMethod,
  RecordedBatchValidResult,
} from '../../../domain/models/epcBatch';
import { PermissionCheckInputActor } from '../../../domain/models/permissions';
import { MockDomainRepository } from '../../../services/repositories/mockRepository';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import { ScanSimulationService } from '../../../services/scanner/scanSimulationService';
import {
  confirmBatchTagRealtime,
  ConfirmBatchTagRealtimeResult,
  finalizeRealtimeBatchScanSession,
  RecordBatchScanSessionResult,
  revokeBatchConfirmedTags,
  RevokeBatchConfirmedTagsResult,
} from './batchReconciliationService';
import {
  normalizeCanonicalBatchEpc,
  SessionInvalidTagObservation,
} from './batchTagEligibilityPolicy';

export interface FailedPendingScanEvent {
  scanEventId: string;
  rawValue: string;
  explicitLogicalDuplicate: boolean;
  errorCode: string;
  errorMessage: string;
}

export interface BatchRealtimeScannerState {
  sessionId: string;
  scanState: ScanSessionState;
  confirmedValidResults: RecordedBatchValidResult[];
  uncommittedInvalidObservations: SessionInvalidTagObservation[];
  failedPendingEvents: FailedPendingScanEvent[];
  coalescedDuplicateCount: number;
  /** R2.7 (AC-10): Canonical EPCs explicitly removed/revoked in this session (suppressed from passive re-capture) */
  suppressedEpcCodes: string[];
  /** R2.7 (AC-10): Count of passive antenna reads suppressed for removed/revoked EPCs */
  suppressedReadCount: number;
  pausedDueToError: string | null;
  finalized: boolean;
}

export interface BatchRealtimeScannerControllerOptions {
  repository: MockDomainRepository;
  scannerService: ScanSimulationService;
  batchId: string;
  activeWarehouseId: string;
  scanMethod: BatchScanMethod;
  expectedReconciliationRevision: number;
  actor: PermissionCheckInputActor;
  autoStart?: boolean;
  onStateChange?: (state: BatchRealtimeScannerState) => void;
}

export class BatchRealtimeScannerController {
  private readonly repo: MockDomainRepository;
  private readonly scanner: ScanSimulationService;
  private readonly batchId: string;
  private readonly activeWarehouseId: string;
  private readonly scanMethod: BatchScanMethod;
  private readonly expectedReconciliationRevision: number;
  private actor: PermissionCheckInputActor;
  private readonly onStateChange?: (state: BatchRealtimeScannerState) => void;

  private readonly sessionId: string;
  private scanState: ScanSessionState;
  private readonly processedEventIds = new Set<string>();
  private confirmedValidResults: RecordedBatchValidResult[] = [];
  private uncommittedInvalidObservations: SessionInvalidTagObservation[] = [];
  private failedPendingEvents: FailedPendingScanEvent[] = [];
  private coalescedDuplicateCount = 0;
  private readonly suppressedEpcCodes = new Set<string>();
  private suppressedReadCount = 0;
  private pausedDueToError: string | null = null;
  private finalized = false;
  private disposed = false;
  private unsubscribeScanner: (() => void) | null = null;
  private recordSeq = 0;

  constructor(options: BatchRealtimeScannerControllerOptions) {
    this.repo = options.repository;
    this.scanner = options.scannerService;
    this.batchId = options.batchId;
    this.activeWarehouseId = options.activeWarehouseId;
    this.scanMethod = options.scanMethod;
    this.expectedReconciliationRevision = options.expectedReconciliationRevision;
    this.actor = options.actor;
    this.onStateChange = options.onStateChange;

    const session = this.scanner.createSession({
      moduleId: 'P8',
      mode:
        this.scanMethod === BatchScanMethod.RFID
          ? ScannerMode.RFID
          : ScannerMode.QR,
      warehouseId: this.activeWarehouseId,
      documentContextId: `${this.batchId}-REV${this.expectedReconciliationRevision}`,
    });
    this.sessionId = session.sessionId;
    this.scanState = session.state;

    this.unsubscribeScanner = this.scanner.subscribe((updated, events) => {
      if (this.disposed || updated.sessionId !== this.sessionId) return;
      this.scanState = updated.state;

      for (const evt of events) {
        if (this.processedEventIds.has(evt.scanEventId)) {
          continue;
        }
        this.processedEventIds.add(evt.scanEventId);
        this.processSingleEvent(
          evt.scanEventId,
          evt.rawValue,
          Boolean(evt.metadata?.explicitLogicalDuplicate)
        );
      }

      this.emitState();
    });

    if (options.autoStart) {
      this.start();
    }
  }

  public updateActor(actor: PermissionCheckInputActor): void {
    this.actor = actor;
  }

  public getSessionId(): string {
    return this.sessionId;
  }

  public getState(): BatchRealtimeScannerState {
    return {
      sessionId: this.sessionId,
      scanState: this.scanState,
      confirmedValidResults: [...this.confirmedValidResults],
      uncommittedInvalidObservations: [...this.uncommittedInvalidObservations],
      failedPendingEvents: [...this.failedPendingEvents],
      coalescedDuplicateCount: this.coalescedDuplicateCount,
      suppressedEpcCodes: Array.from(this.suppressedEpcCodes),
      suppressedReadCount: this.suppressedReadCount,
      pausedDueToError: this.pausedDueToError,
      finalized: this.finalized,
    };
  }

  public start(): void {
    const live = this.scanner.getSession(this.sessionId);
    if (!live) return;
    if (live.state === ScanSessionState.IDLE) {
      this.scanner.start(this.sessionId);
    } else if (live.state === ScanSessionState.PAUSED) {
      this.scanner.resume(this.sessionId);
    }
  }

  public pause(): void {
    const live = this.scanner.getSession(this.sessionId);
    if (live && live.state === ScanSessionState.SCANNING) {
      this.scanner.pause(this.sessionId);
    }
  }

  public resume(): void {
    const live = this.scanner.getSession(this.sessionId);
    if (live && live.state === ScanSessionState.PAUSED) {
      this.pausedDueToError = null;
      this.scanner.resume(this.sessionId);
      this.emitState();
    }
  }

  public injectScan(
    rawValue: string,
    explicitLogicalDuplicate = false
  ): void {
    const live = this.scanner.getSession(this.sessionId);
    if (!live) return;
    if (live.state === ScanSessionState.IDLE) {
      this.scanner.start(this.sessionId);
    } else if (live.state === ScanSessionState.PAUSED) {
      this.scanner.resume(this.sessionId);
    }
    this.scanner.injectScanEvent({
      sessionId: this.sessionId,
      rawValue,
      metadata: explicitLogicalDuplicate
        ? { explicitLogicalDuplicate: true }
        : undefined,
    });
  }

  public clearError(): void {
    this.pausedDueToError = null;
    this.emitState();
  }

  /**
   * Removes selected uncommitted invalid observations from the active scanner buffer
   * without touching already-confirmed valid tags or repository state (HUMAN_BA_UX_OVERRIDE).
   */
  public removeUncommittedInvalidObservations(observationIds: string[]): number {
    const targetIds = new Set(
      observationIds.map((id) => id.trim()).filter(Boolean)
    );
    if (targetIds.size === 0) return 0;

    const remaining: SessionInvalidTagObservation[] = [];
    let removedCount = 0;
    for (const obs of this.uncommittedInvalidObservations) {
      if (targetIds.has(obs.observationId)) {
        removedCount += 1;
        const canonical = normalizeCanonicalBatchEpc(obs.canonicalEpcCode || obs.rawCode);
        if (canonical) {
          this.suppressedEpcCodes.add(canonical);
        }
      } else {
        remaining.push(obs);
      }
    }
    this.uncommittedInvalidObservations = remaining;
    if (removedCount > 0) {
      this.emitState();
    }
    return removedCount;
  }

  /**
   * R2.7 (AC-11): Deliberately releases suppressed EPCs in this session so the user
   * can intentionally re-scan them without resurrecting deleted rows.
   */
  public allowRescanSuppressedEpcs(targetEpcs?: string[]): number {
    if (this.suppressedEpcCodes.size === 0) return 0;
    let released = 0;
    if (!targetEpcs || targetEpcs.length === 0) {
      released = this.suppressedEpcCodes.size;
      this.suppressedEpcCodes.clear();
    } else {
      for (const code of targetEpcs) {
        const canonical = normalizeCanonicalBatchEpc(code);
        if (this.suppressedEpcCodes.delete(canonical)) {
          released += 1;
        }
      }
    }
    if (released > 0) {
      this.emitState();
    }
    return released;
  }

  /**
   * Retries any scan events that failed persistence earlier once storage recovers.
   */
  public retryFailedEvents(): ConfirmBatchTagRealtimeResult[] {
    if (this.failedPendingEvents.length === 0) return [];
    const pending = [...this.failedPendingEvents];
    this.failedPendingEvents = [];
    this.pausedDueToError = null;

    const results: ConfirmBatchTagRealtimeResult[] = [];
    for (const item of pending) {
      const res = this.processSingleEvent(
        item.scanEventId,
        item.rawValue,
        item.explicitLogicalDuplicate
      );
      results.push(res);
      if (!res.success && res.shouldPauseScanner) {
        // Keep remaining un-retried items in failedPendingEvents
        const remainingIdx = pending.indexOf(item) + 1;
        if (remainingIdx < pending.length) {
          this.failedPendingEvents.push(...pending.slice(remainingIdx));
        }
        break;
      }
    }

    this.emitState();
    return results;
  }

  /**
   * Finalizes the active real-time scanner session at `Ghi nhận` without re-confirming
   * or duplicating tags that were already durably confirmed during scanning.
   */
  public finalizeSession(
    customRecordingRequestId?: string
  ): RecordBatchScanSessionResult {
    this.pause();

    this.recordSeq += 1;
    const recordingRequestId =
      customRecordingRequestId ?? `REQ-${this.sessionId}-${this.recordSeq}`;

    const res = finalizeRealtimeBatchScanSession(this.repo, {
      batchId: this.batchId,
      activeWarehouseId: this.activeWarehouseId,
      sessionId: this.sessionId,
      recordingRequestId,
      scanMethod: this.scanMethod,
      uncommittedInvalidObservations: [...this.uncommittedInvalidObservations],
      expectedReconciliationRevision: this.expectedReconciliationRevision,
      actor: this.actor,
    });

    if (res.success) {
      this.finalized = true;
      this.uncommittedInvalidObservations = [];
      this.failedPendingEvents = [];
      this.pausedDueToError = null;
      this.stopScannerSafely();
      this.emitState();
    } else {
      this.pausedDueToError =
        res.errorMessage ?? 'Không thể hoàn tất ghi nhận phiên quét.';
      this.emitState();
    }

    return res;
  }

  /**
   * Phase 07 R2.5: Atomically revokes RECEIPT_CONFIRMED state for selected
   * current-cycle tags confirmed in this session (or current cycle) and updates
   * live scanner state so revoked tags immediately leave the valid list and
   * can be re-scanned if needed.
   */
  public revokeConfirmedTags(
    tagIds: string[],
    options?: {
      operationId?: string;
      expectedSelectionSignature?: string;
    }
  ): RevokeBatchConfirmedTagsResult {
    const res = revokeBatchConfirmedTags(this.repo, {
      batchId: this.batchId,
      activeWarehouseId: this.activeWarehouseId,
      tagIds,
      operationId: options?.operationId,
      expectedReconciliationRevision: this.expectedReconciliationRevision,
      expectedSelectionSignature: options?.expectedSelectionSignature,
      actor: this.actor,
    });

    if (res.success && res.revokedTagIds.length > 0) {
      const revokedSet = new Set(res.revokedTagIds);
      for (const rec of this.confirmedValidResults) {
        if (revokedSet.has(rec.tagId)) {
          const canonical = normalizeCanonicalBatchEpc(rec.canonicalEpcCode);
          if (canonical) {
            this.suppressedEpcCodes.add(canonical);
          }
        }
      }
      this.confirmedValidResults = this.confirmedValidResults.filter(
        (r) => !revokedSet.has(r.tagId)
      );
      this.emitState();
    }

    return res;
  }

  /**
   * Cancels the active scanner session (`Hủy`):
   * - Preserves ALL durably confirmed valid tags in repository.
   * - Discards ONLY uncommitted invalid captures & failed pending events.
   */
  public cancelSession(): {
    preservedConfirmedCount: number;
    discardedUncommittedCount: number;
  } {
    const preservedConfirmedCount = this.confirmedValidResults.length;
    const discardedUncommittedCount =
      this.uncommittedInvalidObservations.length +
      this.failedPendingEvents.length;

    this.uncommittedInvalidObservations = [];
    this.failedPendingEvents = [];
    this.pausedDueToError = null;
    this.cancelScannerSafely();
    this.emitState();

    return {
      preservedConfirmedCount,
      discardedUncommittedCount,
    };
  }

  public dispose(): void {
    this.disposed = true;
    if (this.unsubscribeScanner) {
      this.unsubscribeScanner();
      this.unsubscribeScanner = null;
    }
    this.cancelScannerSafely();
  }

  private processSingleEvent(
    scanEventId: string,
    rawValue: string,
    explicitLogicalDuplicate: boolean
  ): ConfirmBatchTagRealtimeResult {
    // R2.7 (AC-10): Ignore passive physical re-reads of explicitly removed/revoked EPCs
    // in this session until user triggers deliberate re-scan (`allowRescanSuppressedEpcs`).
    const canonicalIncoming = normalizeCanonicalBatchEpc(rawValue);
    if (canonicalIncoming && this.suppressedEpcCodes.has(canonicalIncoming)) {
      this.suppressedReadCount += 1;
      return {
        success: true,
        isValidTag: false,
        coalescedRawDuplicate: true,
      };
    }

    const res = confirmBatchTagRealtime(this.repo, {
      batchId: this.batchId,
      activeWarehouseId: this.activeWarehouseId,
      sessionId: this.sessionId,
      scanEventId,
      rawCode: rawValue,
      scanMethod: this.scanMethod,
      explicitLogicalDuplicate,
      expectedReconciliationRevision: this.expectedReconciliationRevision,
      persistInvalidImmediately: false,
      actor: this.actor,
    });

    if (!res.success) {
      if (res.shouldPauseScanner) {
        this.pause();
      }
      const errMsg =
        res.errorMessage ??
        'Không thể lưu xác nhận EPC vào bộ nhớ thiết bị. Đã tạm dừng quét.';
      this.pausedDueToError = errMsg;
      this.failedPendingEvents.push({
        scanEventId,
        rawValue,
        explicitLogicalDuplicate,
        errorCode: res.errorCode ?? 'COMMIT_FAILED',
        errorMessage: errMsg,
      });
      return res;
    }

    if (res.coalescedRawDuplicate) {
      this.coalescedDuplicateCount += 1;
      return res;
    }

    if (res.isValidTag && res.recordedValidResult) {
      const alreadyListed = this.confirmedValidResults.some(
        (r) => r.tagId === res.recordedValidResult!.tagId
      );
      if (!alreadyListed) {
        this.confirmedValidResults.push(res.recordedValidResult);
      }
      return res;
    }

    if (res.uncommittedInvalidObservation) {
      const obs = res.uncommittedInvalidObservation;
      // Coalesce routine repeated RFID reads of an identical invalid EPC in the uncommitted buffer
      const isRoutineRfidRepeat =
        this.scanMethod === BatchScanMethod.RFID &&
        !explicitLogicalDuplicate &&
        this.uncommittedInvalidObservations.some(
          (existing) =>
            normalizeCanonicalBatchEpc(existing.canonicalEpcCode) ===
              normalizeCanonicalBatchEpc(obs.canonicalEpcCode) &&
            existing.validationOutcome === obs.validationOutcome
        );

      if (isRoutineRfidRepeat) {
        this.coalescedDuplicateCount += 1;
      } else {
        this.uncommittedInvalidObservations.push(obs);
      }
    }

    return res;
  }

  private stopScannerSafely(): void {
    try {
      const live = this.scanner.getSession(this.sessionId);
      if (
        live &&
        live.state !== ScanSessionState.STOPPED &&
        live.state !== ScanSessionState.CANCELLED
      ) {
        this.scanner.stop(this.sessionId);
      }
    } catch {
      // Safe stop
    }
  }

  private cancelScannerSafely(): void {
    try {
      const live = this.scanner.getSession(this.sessionId);
      if (
        live &&
        live.state !== ScanSessionState.STOPPED &&
        live.state !== ScanSessionState.CANCELLED
      ) {
        this.scanner.cancel(this.sessionId);
      }
    } catch {
      // Safe cancel
    }
  }

  private emitState(): void {
    if (this.onStateChange && !this.disposed) {
      this.onStateChange(this.getState());
    }
  }
}
