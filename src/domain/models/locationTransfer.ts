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
  destinationScopeLevel?: P3LocationScopeLevel;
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
  /** Optional snapshot EPC count in the currently selected location scope */
  snapshotEpcCount?: number;
}

export type P3LocationScopeLevel = 'WAREHOUSE' | 'ROOM' | 'SHELF' | 'BIN';

export const P3_WAREHOUSE_SCOPE_PREFIX = 'WH_SCOPE:';

export function buildP3WarehouseScopeId(warehouseId: string): string {
  return `${P3_WAREHOUSE_SCOPE_PREFIX}${warehouseId}`;
}

export function isP3WarehouseScopeId(
  locationId: string | null | undefined
): boolean {
  return (
    typeof locationId === 'string' &&
    locationId.startsWith(P3_WAREHOUSE_SCOPE_PREFIX)
  );
}

export function extractP3WarehouseScopeId(
  locationId: string | null | undefined
): string | null {
  if (!isP3WarehouseScopeId(locationId) || !locationId) {
    return null;
  }
  const extracted = locationId.slice(P3_WAREHOUSE_SCOPE_PREFIX.length).trim();
  return extracted.length > 0 ? extracted : null;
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

export interface ResolvedP3DestinationScope {
  scopeLevel: P3LocationScopeLevel;
  /** Canonical scope ID: WH_SCOPE:{whId} | room.id | shelf.id | bin.id */
  scopeId: string;
  /**
   * Canonical physical EPC.locationId value written on completion:
   * - BIN -> bin.id
   * - SHELF -> shelf.id
   * - ROOM -> room.id
   * - WAREHOUSE -> null (warehouse-level placement without sub-location)
   */
  targetPhysicalLocationId: string | null;
  warehouseId: string;
  warehouseName: string;
  roomId: string | null;
  roomName: string | null;
  shelfId: string | null;
  shelfName: string | null;
  binId: string | null;
  binName: string | null;
  displayName: string;
  fullPath: string;
  /** Canonical active descendant location IDs included in this scope for snapshot preview */
  descendantLocationIds: string[];
}

export interface QrLocationValidationResult {
  valid: boolean;
  rawQrCode: string;
  destinationLocationId?: string;
  hierarchy?: ResolvedLocationHierarchy;
  errorCode?: QrLocationErrorCode;
  errorMessage?: string;
}

export interface QrDestinationScopeValidationResult {
  valid: boolean;
  rawQrCode: string;
  scopeId?: string;
  scope?: ResolvedP3DestinationScope;
  errorCode?: QrLocationErrorCode;
  errorMessage?: string;
}

export interface P3ScopeSnapshotEpcItem {
  epcId: string;
  epcCode: string;
  skuId: string;
  locationId: string | null;
  lifecycleState: string;
}

export interface P3ScopeSnapshotSkuItem {
  skuId: string;
  skuCode: string;
  skuName: string;
  epcs: P3ScopeSnapshotEpcItem[];
  epcCount: number;
}

export interface P3DestinationScopeSnapshot {
  scopeId: string;
  scopeLevel: P3LocationScopeLevel;
  fullPath: string;
  skuItems: P3ScopeSnapshotSkuItem[];
  totalEpcCount: number;
}

export interface P3ListFilterCriteria {
  dateFrom: string;
  dateTo: string;
  destinationScopeId: string;
  actorName: string;
}

export const EMPTY_P3_LIST_FILTERS: P3ListFilterCriteria = {
  dateFrom: '',
  dateTo: '',
  destinationScopeId: '',
  actorName: '',
};
