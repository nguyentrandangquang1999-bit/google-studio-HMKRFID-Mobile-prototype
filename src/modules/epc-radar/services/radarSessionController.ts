import {
  RadarSearchState,
  RadarSessionSnapshot,
  RadarSignalBand,
  ResolvedRadarTarget,
} from '../../../domain/models/epcRadar';
import {
  ScannerMode,
  ScanSessionState,
} from '../../../services/scanner/scannerContracts';
import {
  ScanSimulationService,
  scanSimulationService,
} from '../../../services/scanner/scanSimulationService';
import {
  classifyRadarSignal,
  normalizeRadarSignalStrength,
} from './radarSignalPolicy';

export interface StartRadarSessionParams {
  activeWarehouseId: string;
  target: ResolvedRadarTarget;
  warningMode: boolean;
  warningAccepted: boolean;
}

export interface IngestRadarMeasurementParams {
  radarSessionId: string;
  epcCode: string;
  warehouseId: string;
  signalStrength: number;
  capturedAt?: string;
}

export interface IngestRadarMeasurementResult {
  accepted: boolean;
  reason?:
    | 'NO_ACTIVE_SESSION'
    | 'SESSION_NOT_SEARCHING'
    | 'SESSION_MISMATCH'
    | 'WAREHOUSE_MISMATCH'
    | 'TARGET_EPC_MISMATCH'
    | 'INVALID_SIGNAL_VALUE';
  snapshot: RadarSessionSnapshot | null;
}

/**
 * Lightweight Radar Session Controller wrapping the shared ScanSimulationService (ScannerMode.RADAR).
 * - Never resumes a terminal STOPPED session; always creates a fresh shared session on start.
 * - Filters measurements strictly by active radarSessionId, activeWarehouseId, and targetEpcCode.
 * - Allows repeated measurements of the same EPC to update signal strength (up or down).
 * - Freezes at FOUND when confirmed signal reaches 100% and terminates the underlying scan session.
 */
export class RadarSessionController {
  private readonly scanner: ScanSimulationService;
  private activeSnapshot: RadarSessionSnapshot | null = null;
  private sessionSeq = 0;

  constructor(scanner: ScanSimulationService = scanSimulationService) {
    this.scanner = scanner;
  }

  public getSnapshot(): RadarSessionSnapshot | null {
    return this.activeSnapshot ? { ...this.activeSnapshot } : null;
  }

  public startSession(params: StartRadarSessionParams): RadarSessionSnapshot {
    // Always terminate any prior open session cleanly before starting a new one
    if (this.activeSnapshot) {
      this.terminateSharedSession(this.activeSnapshot.sharedScanSessionId);
    }

    const sharedSession = this.scanner.createSession({
      moduleId: 'P4',
      mode: ScannerMode.RADAR,
      warehouseId: params.activeWarehouseId,
      documentContextId: params.target.epcId,
    });
    this.scanner.start(sharedSession.sessionId);

    this.sessionSeq += 1;
    const now = new Date().toISOString();
    this.activeSnapshot = {
      radarSessionId: `RADAR-SES-${String(this.sessionSeq).padStart(4, '0')}`,
      sharedScanSessionId: sharedSession.sessionId,
      activeWarehouseId: params.activeWarehouseId,
      targetEpcId: params.target.epcId,
      targetEpcCode: params.target.epcCode,
      warningMode: params.warningMode,
      warningAccepted: params.warningAccepted,
      searchState: RadarSearchState.SEARCHING,
      signalStrength: 0,
      signalBand: RadarSignalBand.NO_SIGNAL,
      measurementCount: 0,
      startedAt: now,
      lastMeasuredAt: null,
    };

    return { ...this.activeSnapshot };
  }

  public ingestMeasurement(
    params: IngestRadarMeasurementParams
  ): IngestRadarMeasurementResult {
    const current = this.activeSnapshot;
    if (!current) {
      return { accepted: false, reason: 'NO_ACTIVE_SESSION', snapshot: null };
    }

    if (current.radarSessionId !== params.radarSessionId) {
      return {
        accepted: false,
        reason: 'SESSION_MISMATCH',
        snapshot: { ...current },
      };
    }

    if (current.searchState !== RadarSearchState.SEARCHING) {
      return {
        accepted: false,
        reason: 'SESSION_NOT_SEARCHING',
        snapshot: { ...current },
      };
    }

    if (params.warehouseId !== current.activeWarehouseId) {
      return {
        accepted: false,
        reason: 'WAREHOUSE_MISMATCH',
        snapshot: { ...current },
      };
    }

    if (
      params.epcCode.trim().toUpperCase() !==
      current.targetEpcCode.trim().toUpperCase()
    ) {
      return {
        accepted: false,
        reason: 'TARGET_EPC_MISMATCH',
        snapshot: { ...current },
      };
    }

    const normalized = normalizeRadarSignalStrength(params.signalStrength);
    if (normalized === null) {
      return {
        accepted: false,
        reason: 'INVALID_SIGNAL_VALUE',
        snapshot: { ...current },
      };
    }

    const shared = this.scanner.getSession(current.sharedScanSessionId);
    if (!shared || shared.state !== ScanSessionState.SCANNING) {
      return {
        accepted: false,
        reason: 'SESSION_NOT_SEARCHING',
        snapshot: { ...current },
      };
    }

    const capturedAt = params.capturedAt ?? new Date().toISOString();
    // Repeated measurements of the same EPC are intentionally recorded as live signal updates
    this.scanner.injectScanEvent({
      sessionId: current.sharedScanSessionId,
      rawValue: current.targetEpcCode,
      signalStrength: normalized,
      capturedAt,
      metadata: {
        radarSessionId: current.radarSessionId,
        targetEpcId: current.targetEpcId,
        warningMode: current.warningMode,
      },
    });

    const band = classifyRadarSignal(normalized);
    const isFound = band === RadarSignalBand.FOUND;

    const updated: RadarSessionSnapshot = {
      ...current,
      signalStrength: normalized,
      signalBand: band,
      searchState: isFound
        ? RadarSearchState.FOUND
        : RadarSearchState.SEARCHING,
      measurementCount: current.measurementCount + 1,
      lastMeasuredAt: capturedAt,
    };

    if (isFound) {
      // Freeze successful search result and close shared scan session
      this.terminateSharedSession(current.sharedScanSessionId);
    }

    this.activeSnapshot = updated;
    return {
      accepted: true,
      snapshot: { ...updated },
    };
  }

  public stopSession(): RadarSessionSnapshot | null {
    const current = this.activeSnapshot;
    if (!current) return null;

    this.terminateSharedSession(current.sharedScanSessionId);
    const stopped: RadarSessionSnapshot = {
      ...current,
      searchState: RadarSearchState.STOPPED,
    };
    this.activeSnapshot = stopped;
    return { ...stopped };
  }

  public clearSession(): void {
    if (this.activeSnapshot) {
      this.terminateSharedSession(this.activeSnapshot.sharedScanSessionId);
      this.activeSnapshot = null;
    }
  }

  private terminateSharedSession(sharedScanSessionId: string): void {
    const existing = this.scanner.getSession(sharedScanSessionId);
    if (
      existing &&
      existing.state !== ScanSessionState.STOPPED &&
      existing.state !== ScanSessionState.CANCELLED
    ) {
      this.scanner.stop(sharedScanSessionId);
    }
  }
}
