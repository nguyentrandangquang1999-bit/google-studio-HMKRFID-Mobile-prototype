/**
 * Phase 03A — P3 (M2-F1 Chuyển vị trí [Locations]) Domain Models
 * Scope: Internal RFID EPC Location Transfer within the same active warehouse.
 * Never creates P1 TransferDocument or P2 TransferReceipt.
 */

export enum LocationScanMode {
  GLOBAL = 'GLOBAL',
  LOCAL = 'LOCAL',
}

export enum P3EpcValidationOutcome {
  VALID_LOCATION_TRANSFER = 'VALID_LOCATION_TRANSFER',
  INVALID_SOLD = 'INVALID_SOLD',
  INVALID_WRONG_WAREHOUSE = 'INVALID_WRONG_WAREHOUSE',
  INVALID_IN_TRANSIT = 'INVALID_IN_TRANSIT',
  INVALID_LOST_OR_INACTIVE = 'INVALID_LOST_OR_INACTIVE',
  INVALID_SKU_MISMATCH = 'INVALID_SKU_MISMATCH',
  INVALID_UNKNOWN_EPC = 'INVALID_UNKNOWN_EPC',
  INVALID_ALREADY_AT_DESTINATION = 'INVALID_ALREADY_AT_DESTINATION',
  INVALID_UNRESOLVED = 'INVALID_UNRESOLVED',
}

export interface P3RecordedEpc {
  epcId: string | null;
  epcCode: string;
  skuId: string | null;
  skuCode: string;
  skuName: string;
  sourceLocationId: string | null;
  sourceWarehouseId: string | null;
  observedLifecycle: string | null;
  validationOutcome: P3EpcValidationOutcome;
  validationReason: string | null;
  capturedAt: string;
}

export interface LocationTransferOperation {
  operationId: string;
  activeWarehouseId: string;
  destinationLocationId: string;
  destinationLocationPath: string;
  scanMode: LocationScanMode;
  selectedSkuId: string | null;
  selectedSkuCode: string | null;
  recordedValidEpcs: P3RecordedEpc[];
  recordedInvalidEpcs: P3RecordedEpc[];
  createdAt: string;
  updatedAt: string;
}

export interface P3SkuEpcGroup {
  skuKey: string;
  skuId: string | null;
  skuCode: string;
  skuName: string;
  validEpcs: P3RecordedEpc[];
  invalidEpcs: P3RecordedEpc[];
  validCount: number;
  invalidCount: number;
  isUnresolved: boolean;
}

export interface P3GroupedEpcSummary {
  allGroups: P3SkuEpcGroup[];
  validGroups: P3SkuEpcGroup[];
  invalidGroups: P3SkuEpcGroup[];
  totalValidEpcCount: number;
  totalInvalidEpcCount: number;
  distinctSkuCount: number;
}

export type P3ResultTabKey = 'UNSCANNED' | 'VALID' | 'INVALID';

export interface P3UnscannedLocalSkuItem {
  skuId: string;
  skuCode: string;
  skuName: string;
}

export type QrLocationErrorCode =
  | 'INVALID_QR'
  | 'LOCATION_NOT_FOUND'
  | 'WRONG_WAREHOUSE'
  | 'NOT_LEAF_BIN'
  | 'INACTIVE_LOCATION'
  | 'BROKEN_HIERARCHY'
  | 'RACE_CONDITION';

export interface ResolvedLocationHierarchy {
  warehouseId: string;
  warehouseName: string;
  roomId: string;
  roomName: string;
  shelfId: string;
  shelfName: string;
  binId: string;
  binName: string;
  fullPath: string;
}

export interface QrLocationValidationResult {
  valid: boolean;
  rawQrCode: string;
  destinationLocationId?: string;
  hierarchy?: ResolvedLocationHierarchy;
  errorCode?: QrLocationErrorCode;
  errorMessage?: string;
}
