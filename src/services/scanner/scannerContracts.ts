/**
 * Shared Scan Simulation Service Contracts — Phase 01 Master App Foundation
 * Strictly separates technical scan event capture from module-specific EPC validation
 * and domain repository commits.
 */

export enum ScannerMode {
  RFID = 'RFID',
  QR = 'QR',
  RADAR = 'RADAR',
}

/**
 * Technical simulator states. Must never be conflated with EPC Business Lifecycle states.
 */
export enum ScanSessionState {
  IDLE = 'IDLE',
  SCANNING = 'SCANNING',
  PAUSED = 'PAUSED',
  STOPPED = 'STOPPED',
  CANCELLED = 'CANCELLED',
}

export interface ScanEvent {
  scanEventId: string;
  sessionId: string;
  mode: ScannerMode;
  rawValue: string;
  capturedAt: string;
  warehouseId: string;
  signalStrength?: number;
  metadata?: Record<string, unknown>;
}

export interface ScanSession {
  sessionId: string;
  moduleId: string;
  mode: ScannerMode;
  warehouseId: string;
  documentContextId?: string;
  state: ScanSessionState;
  startedAt?: string;
  updatedAt: string;
}

export enum ScanValidationOutcome {
  VALID = 'VALID',
  INVALID = 'INVALID',
  UNRESOLVED = 'UNRESOLVED',
}

export interface ModuleValidationInput<TDocumentContext = unknown> {
  moduleId: string;
  warehouseContext: {
    warehouseId: string;
  };
  documentContext?: TDocumentContext;
  scanEvent: ScanEvent;
}

export interface ModuleValidationResult {
  outcome: ScanValidationOutcome;
  reasonCode?: string;
  message?: string;
}

/**
 * Contract implemented by future modules (P1–P10) to classify scanned EPCs/QRs
 * without letting the Shared Scanner Engine mutate inventory, transfer EPCs, or dispose EPCs.
 */
export interface ModuleScanValidatorAdapter<TDocumentContext = unknown> {
  readonly moduleId: string;
  validate(input: ModuleValidationInput<TDocumentContext>): ModuleValidationResult;
}

export interface CreateScanSessionParams {
  moduleId: string;
  mode: ScannerMode;
  warehouseId: string;
  documentContextId?: string;
}

export interface InjectScanEventParams {
  sessionId: string;
  rawValue: string;
  capturedAt?: string;
  signalStrength?: number;
  metadata?: Record<string, unknown>;
}
