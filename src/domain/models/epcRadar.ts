/**
 * Phase 03B — P4 (M2-F2 Tìm kiếm EPC bằng Radar [Locations]) Domain Contracts.
 * Strictly read-only search contracts; never introduces persistent inventory mutations
 * or duplicates EPC lifecycle/master definitions.
 */

export enum RadarDeviceCapability {
  RADAR_SUPPORTED = 'RADAR_SUPPORTED',
  RADAR_UNSUPPORTED = 'RADAR_UNSUPPORTED',
}

export enum RadarTargetSelectionState {
  NO_TARGET = 'NO_TARGET',
  TARGET_SELECTED = 'TARGET_SELECTED',
  TARGET_NOT_FOUND = 'TARGET_NOT_FOUND',
}

export enum RadarEligibilityOutcome {
  BLOCKED_NO_TARGET = 'BLOCKED_NO_TARGET',
  BLOCKED_EPC_NOT_FOUND = 'BLOCKED_EPC_NOT_FOUND',
  BLOCKED_DEVICE_UNSUPPORTED = 'BLOCKED_DEVICE_UNSUPPORTED',
  ALLOWED_STANDARD = 'ALLOWED_STANDARD',
  REQUIRES_WARNING_CONFIRMATION = 'REQUIRES_WARNING_CONFIRMATION',
  ALLOWED_WITH_WARNING = 'ALLOWED_WITH_WARNING',
  NO_SEARCH_STARTED = 'NO_SEARCH_STARTED',
}

export enum RadarSearchState {
  IDLE = 'IDLE',
  SEARCHING = 'SEARCHING',
  FOUND = 'FOUND',
  STOPPED = 'STOPPED',
}

export enum RadarSignalBand {
  NO_SIGNAL = 'NO_SIGNAL',
  WEAK_SIGNAL = 'WEAK_SIGNAL',
  STRONG_SIGNAL = 'STRONG_SIGNAL',
  FOUND = 'FOUND',
}

export enum RadarScanScenarioId {
  P4_STANDARD_FIND = 'P4_STANDARD_FIND',
  P4_SIGNAL_FLUCTUATION = 'P4_SIGNAL_FLUCTUATION',
  P4_NO_SIGNAL = 'P4_NO_SIGNAL',
  P4_MANUAL_SIGNAL = 'P4_MANUAL_SIGNAL',
  P4_WARNING_FIND = 'P4_WARNING_FIND',
  P4_UNSUPPORTED_DEVICE = 'P4_UNSUPPORTED_DEVICE',
  P4_UNKNOWN_EPC = 'P4_UNKNOWN_EPC',
  P4_QR_SELECTION = 'P4_QR_SELECTION',
}

export interface ResolvedRadarTarget {
  epcId: string;
  epcCode: string;
  skuId: string;
  skuCode: string;
  skuName: string;
  warehouseId: string | null;
  locationId: string | null;
  lifecycleState: string;
}

export interface RadarTargetLookupResult {
  status: 'EMPTY' | 'EXACT_MATCH' | 'AMBIGUOUS' | 'NOT_FOUND';
  normalizedQuery: string;
  target?: ResolvedRadarTarget;
  ambiguousMatches?: ResolvedRadarTarget[];
}

export interface RadarEligibilityDecision {
  outcome: RadarEligibilityOutcome;
  allowedToStartDirectly: boolean;
  requiresWarning: boolean;
  target?: ResolvedRadarTarget;
  errorMessage?: string;
  warningMessage?: string;
}

export interface RadarQrResolutionResult {
  status: 'VALID' | 'UNKNOWN_EPC' | 'MALFORMED_QR';
  rawValue: string;
  normalizedCode: string;
  target?: ResolvedRadarTarget;
  message?: string;
}

export interface RadarSessionSnapshot {
  radarSessionId: string;
  sharedScanSessionId: string;
  activeWarehouseId: string;
  targetEpcId: string;
  targetEpcCode: string;
  warningMode: boolean;
  warningAccepted: boolean;
  searchState: RadarSearchState;
  signalStrength: number;
  signalBand: RadarSignalBand;
  measurementCount: number;
  startedAt: string;
  lastMeasuredAt: string | null;
}
