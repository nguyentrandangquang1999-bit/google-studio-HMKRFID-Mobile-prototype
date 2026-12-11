import { deepClone } from '../utils/cloneData';
import {
  CreateScanSessionParams,
  InjectScanEventParams,
  ScanEvent,
  ScanSession,
  ScanSessionState,
} from './scannerContracts';

export type ScanSessionListener = (
  session: ScanSession,
  events: ScanEvent[]
) => void;

export class InvalidScanStateTransitionError extends Error {
  public readonly sessionId: string;
  public readonly fromState: ScanSessionState;
  public readonly targetState: ScanSessionState;

  constructor(
    sessionId: string,
    fromState: ScanSessionState,
    targetState: ScanSessionState,
    message?: string
  ) {
    super(
      message ??
        `Invalid scan state transition for session ${sessionId}: ${fromState} -> ${targetState}`
    );
    this.name = 'InvalidScanStateTransitionError';
    this.sessionId = sessionId;
    this.fromState = fromState;
    this.targetState = targetState;
  }
}

/**
 * Explicit Technical Scan Session State Transition Matrix (Finding F05).
 * STOPPED and CANCELLED are protected terminal states; cross-terminal transitions are forbidden.
 */
const ALLOWED_STATE_TRANSITIONS: Record<
  ScanSessionState,
  ReadonlySet<ScanSessionState>
> = {
  [ScanSessionState.IDLE]: new Set([
    ScanSessionState.SCANNING,
    ScanSessionState.CANCELLED,
  ]),
  [ScanSessionState.SCANNING]: new Set([
    ScanSessionState.PAUSED,
    ScanSessionState.STOPPED,
    ScanSessionState.CANCELLED,
  ]),
  [ScanSessionState.PAUSED]: new Set([
    ScanSessionState.SCANNING,
    ScanSessionState.STOPPED,
    ScanSessionState.CANCELLED,
  ]),
  [ScanSessionState.STOPPED]: new Set([]),
  [ScanSessionState.CANCELLED]: new Set([]),
};

/**
 * Deterministic Scan Simulation Engine — Phase 01 R1.1.
 * Captures and manages simulated RFID/QR/RADAR events per session without performing
 * unauthorized inventory mutations, transfers, or disposals.
 */
export class ScanSimulationService {
  private sessions: Map<string, ScanSession> = new Map();
  private eventsBySession: Map<string, ScanEvent[]> = new Map();
  private listeners: Set<ScanSessionListener> = new Set();
  private sequenceCounter = 0;

  private nextSequenceId(prefix: string): string {
    this.sequenceCounter += 1;
    return `${prefix}-${String(this.sequenceCounter).padStart(5, '0')}`;
  }

  private notify(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    const events = this.eventsBySession.get(sessionId) ?? [];
    this.listeners.forEach((listener) => {
      try {
        // Each listener receives isolated deep clones (F05-T07)
        listener(deepClone(session), deepClone(events));
      } catch {
        // Listener exceptions must not corrupt technical scanner state
      }
    });
  }

  private transitionState(
    sessionId: string,
    targetState: ScanSessionState
  ): ScanSession {
    const session = this.requireSession(sessionId);

    // Same-state calls are deterministic and idempotent
    if (session.state === targetState) {
      return deepClone(session);
    }

    const allowedTargets = ALLOWED_STATE_TRANSITIONS[session.state];
    if (!allowedTargets.has(targetState)) {
      throw new InvalidScanStateTransitionError(
        sessionId,
        session.state,
        targetState
      );
    }

    const now = new Date().toISOString();
    const updated: ScanSession = {
      ...session,
      state: targetState,
      startedAt:
        targetState === ScanSessionState.SCANNING
          ? (session.startedAt ?? now)
          : session.startedAt,
      updatedAt: now,
    };

    this.sessions.set(sessionId, updated);
    this.notify(sessionId);
    return deepClone(updated);
  }

  public createSession(params: CreateScanSessionParams): ScanSession {
    if (!params.moduleId || params.moduleId.trim().length === 0) {
      throw new Error('moduleId must be a non-empty string.');
    }
    if (!params.warehouseId || params.warehouseId.trim().length === 0) {
      throw new Error('warehouseId must be a non-empty string.');
    }

    const now = new Date().toISOString();
    const sessionId = this.nextSequenceId('SCAN-SES');
    const session: ScanSession = {
      sessionId,
      moduleId: params.moduleId.trim(),
      mode: params.mode,
      warehouseId: params.warehouseId.trim(),
      documentContextId: params.documentContextId,
      state: ScanSessionState.IDLE,
      updatedAt: now,
    };
    this.sessions.set(sessionId, session);
    this.eventsBySession.set(sessionId, []);
    this.notify(sessionId);
    return deepClone(session);
  }

  public start(sessionId: string): ScanSession {
    return this.transitionState(sessionId, ScanSessionState.SCANNING);
  }

  public pause(sessionId: string): ScanSession {
    return this.transitionState(sessionId, ScanSessionState.PAUSED);
  }

  public resume(sessionId: string): ScanSession {
    const session = this.requireSession(sessionId);
    if (session.state !== ScanSessionState.PAUSED) {
      throw new InvalidScanStateTransitionError(
        sessionId,
        session.state,
        ScanSessionState.SCANNING,
        `Cannot resume scan session ${sessionId} from state ${session.state}; session must be PAUSED.`
      );
    }
    return this.transitionState(sessionId, ScanSessionState.SCANNING);
  }

  public stop(sessionId: string): ScanSession {
    return this.transitionState(sessionId, ScanSessionState.STOPPED);
  }

  public cancel(sessionId: string): ScanSession {
    return this.transitionState(sessionId, ScanSessionState.CANCELLED);
  }

  public injectScanEvent(params: InjectScanEventParams): ScanEvent {
    const session = this.requireSession(params.sessionId);
    if (session.state !== ScanSessionState.SCANNING) {
      throw new Error(
        `Scan session ${params.sessionId} must be in SCANNING state to capture events (current: ${session.state}).`
      );
    }

    if (typeof params.rawValue !== 'string' || params.rawValue.trim().length === 0) {
      throw new Error('rawValue must be a non-empty, non-whitespace string.');
    }

    const event: ScanEvent = {
      scanEventId: this.nextSequenceId('SCAN-EVT'),
      sessionId: session.sessionId,
      mode: session.mode,
      rawValue: params.rawValue.trim(),
      capturedAt: params.capturedAt ?? new Date().toISOString(),
      warehouseId: session.warehouseId,
      signalStrength: params.signalStrength,
      metadata:
        params.metadata !== undefined ? deepClone(params.metadata) : undefined,
    };

    const existing = this.eventsBySession.get(session.sessionId) ?? [];
    this.eventsBySession.set(session.sessionId, [...existing, event]);
    this.notify(session.sessionId);
    return deepClone(event);
  }

  public getSession(sessionId: string): ScanSession | null {
    const session = this.sessions.get(sessionId);
    return session ? deepClone(session) : null;
  }

  public getSessionEvents(sessionId: string): ScanEvent[] {
    const events = this.eventsBySession.get(sessionId) ?? [];
    return deepClone(events);
  }

  public subscribe(listener: ScanSessionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private requireSession(sessionId: string): ScanSession {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Scan session not found: ${sessionId}`);
    }
    return session;
  }
}

export const scanSimulationService = new ScanSimulationService();
