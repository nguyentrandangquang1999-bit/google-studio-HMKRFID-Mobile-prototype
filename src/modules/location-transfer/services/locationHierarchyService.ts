import {
  QrLocationErrorCode,
  QrLocationValidationResult,
  ResolvedLocationHierarchy,
} from '../../../domain/models/locationTransfer';
import {
  Location,
  LocationType,
  SharedDomainDataset,
} from '../../../domain/models/types';

export function getRoomsForWarehouse(
  dataset: SharedDomainDataset,
  warehouseId: string
): Location[] {
  return dataset.locations.filter(
    (loc) =>
      loc.warehouseId === warehouseId &&
      loc.locationType === LocationType.ROOM &&
      loc.active !== false
  );
}

export function getShelvesForRoom(
  dataset: SharedDomainDataset,
  warehouseId: string,
  roomId: string | null
): Location[] {
  if (!roomId) return [];
  const room = dataset.locations.find(
    (loc) =>
      loc.id === roomId &&
      loc.warehouseId === warehouseId &&
      loc.locationType === LocationType.ROOM &&
      loc.active !== false
  );
  if (!room) return [];

  return dataset.locations.filter(
    (loc) =>
      loc.warehouseId === warehouseId &&
      loc.locationType === LocationType.SHELF &&
      loc.parentLocationId === room.id &&
      loc.active !== false
  );
}

export function getBinsForShelf(
  dataset: SharedDomainDataset,
  warehouseId: string,
  shelfId: string | null
): Location[] {
  if (!shelfId) return [];
  const shelf = dataset.locations.find(
    (loc) =>
      loc.id === shelfId &&
      loc.warehouseId === warehouseId &&
      loc.locationType === LocationType.SHELF &&
      loc.active !== false
  );
  if (!shelf) return [];

  return dataset.locations.filter(
    (loc) =>
      loc.warehouseId === warehouseId &&
      loc.locationType === LocationType.BIN &&
      loc.parentLocationId === shelf.id &&
      loc.active !== false
  );
}

export function getSelectableLeafBinsForWarehouse(
  dataset: SharedDomainDataset,
  warehouseId: string
): Array<{ location: Location; hierarchy: ResolvedLocationHierarchy }> {
  const results: Array<{
    location: Location;
    hierarchy: ResolvedLocationHierarchy;
  }> = [];

  for (const loc of dataset.locations) {
    if (
      loc.warehouseId !== warehouseId ||
      loc.locationType !== LocationType.BIN ||
      loc.active === false
    ) {
      continue;
    }
    const validation = validateLeafDestinationLocation(
      dataset,
      loc.id,
      warehouseId
    );
    if (validation.valid && validation.hierarchy) {
      results.push({ location: loc, hierarchy: validation.hierarchy });
    }
  }
  return results;
}

/**
 * Resolves a leaf BIN location ID into its full canonical hierarchy path:
 * `{Warehouse.name} > {Room.name} > {Shelf.name} > {Bin.name}`
 */
export function resolveLeafLocationHierarchy(
  dataset: SharedDomainDataset,
  locationId: string | null | undefined
): ResolvedLocationHierarchy | null {
  if (!locationId) return null;
  const bin = dataset.locations.find((loc) => loc.id === locationId);
  if (!bin || bin.locationType !== LocationType.BIN || bin.active === false) {
    return null;
  }

  const shelf = bin.parentLocationId
    ? dataset.locations.find((loc) => loc.id === bin.parentLocationId)
    : undefined;
  if (
    !shelf ||
    shelf.locationType !== LocationType.SHELF ||
    shelf.warehouseId !== bin.warehouseId ||
    shelf.active === false
  ) {
    return null;
  }

  const room = shelf.parentLocationId
    ? dataset.locations.find((loc) => loc.id === shelf.parentLocationId)
    : undefined;
  if (
    !room ||
    room.locationType !== LocationType.ROOM ||
    room.warehouseId !== bin.warehouseId ||
    room.active === false
  ) {
    return null;
  }

  const warehouse = dataset.warehouses.find((w) => w.id === bin.warehouseId);
  if (!warehouse) return null;

  return {
    warehouseId: warehouse.id,
    warehouseName: warehouse.name,
    roomId: room.id,
    roomName: room.name,
    shelfId: shelf.id,
    shelfName: shelf.name,
    binId: bin.id,
    binName: bin.name,
    fullPath: `${warehouse.name} > ${room.name} > ${shelf.name} > ${bin.name}`,
  };
}

export interface DestinationValidationResult {
  valid: boolean;
  errorCode?: QrLocationErrorCode;
  errorMessage?: string;
  hierarchy?: ResolvedLocationHierarchy;
}

/**
 * Validates that a candidate destinationLocationId is an active leaf BIN
 * with a coherent Room -> Shelf -> Bin hierarchy inside activeWarehouseId.
 */
export function validateLeafDestinationLocation(
  dataset: SharedDomainDataset,
  locationId: string | null | undefined,
  activeWarehouseId: string
): DestinationValidationResult {
  if (!locationId || !locationId.trim()) {
    return {
      valid: false,
      errorCode: 'LOCATION_NOT_FOUND',
      errorMessage: 'Không tìm thấy vị trí.',
    };
  }

  const loc = dataset.locations.find((l) => l.id === locationId);
  if (!loc) {
    return {
      valid: false,
      errorCode: 'LOCATION_NOT_FOUND',
      errorMessage: 'Không tìm thấy vị trí.',
    };
  }

  if (loc.warehouseId !== activeWarehouseId) {
    return {
      valid: false,
      errorCode: 'WRONG_WAREHOUSE',
      errorMessage: 'Vị trí không thuộc kho đang làm việc.',
    };
  }

  if (loc.active === false) {
    return {
      valid: false,
      errorCode: 'INACTIVE_LOCATION',
      errorMessage: 'Vị trí không khả dụng để nhận hàng.',
    };
  }

  if (loc.locationType !== LocationType.BIN) {
    return {
      valid: false,
      errorCode: 'NOT_LEAF_BIN',
      errorMessage: 'Vị trí không phải ô lưu trữ hợp lệ.',
    };
  }

  const hierarchy = resolveLeafLocationHierarchy(dataset, loc.id);
  if (!hierarchy || hierarchy.warehouseId !== activeWarehouseId) {
    return {
      valid: false,
      errorCode: 'BROKEN_HIERARCHY',
      errorMessage: 'Cấu trúc phân cấp của vị trí không hợp lệ.',
    };
  }

  return {
    valid: true,
    hierarchy,
  };
}

/**
 * Validates a scanned QR code string against actual shared Location entities (Section XIV).
 * Never mutates destination state and never creates arbitrary locations.
 */
export function validateQrCodeForDestination(
  dataset: SharedDomainDataset,
  rawQrCode: string,
  activeWarehouseId: string,
  options?: { controlledFailureReason?: string | null }
): QrLocationValidationResult {
  const normalized = rawQrCode.trim();

  if (options?.controlledFailureReason) {
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: 'RACE_CONDITION',
      errorMessage: options.controlledFailureReason,
    };
  }

  if (!normalized || normalized.length < 3) {
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: 'INVALID_QR',
      errorMessage: 'QR không hợp lệ.',
    };
  }

  const normalizedUpper = normalized.toUpperCase();
  const matchedLocation = dataset.locations.find(
    (loc) =>
      (loc.qrCode && loc.qrCode.trim().toUpperCase() === normalizedUpper) ||
      loc.id.trim().toUpperCase() === normalizedUpper
  );

  if (!matchedLocation) {
    const looksLikeQr = normalizedUpper.startsWith('QR-');
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: looksLikeQr ? 'LOCATION_NOT_FOUND' : 'INVALID_QR',
      errorMessage: looksLikeQr ? 'Không tìm thấy vị trí.' : 'QR không hợp lệ.',
    };
  }

  const leafValidation = validateLeafDestinationLocation(
    dataset,
    matchedLocation.id,
    activeWarehouseId
  );

  if (!leafValidation.valid || !leafValidation.hierarchy) {
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: leafValidation.errorCode ?? 'NOT_LEAF_BIN',
      errorMessage:
        leafValidation.errorMessage ?? 'Vị trí không phải ô lưu trữ hợp lệ.',
    };
  }

  return {
    valid: true,
    rawQrCode: normalized,
    destinationLocationId: matchedLocation.id,
    hierarchy: leafValidation.hierarchy,
  };
}

/**
 * Human-readable location display name for diagnostics/EPC detail screens,
 * supporting both hierarchical leaf BINs and legacy flat Foundation locations.
 */
export function formatLocationDisplayLabel(
  dataset: SharedDomainDataset,
  locationId: string | null | undefined
): string {
  if (!locationId) return 'Chưa gán vị trí';
  const hierarchy = resolveLeafLocationHierarchy(dataset, locationId);
  if (hierarchy) {
    return hierarchy.fullPath;
  }
  const flat = dataset.locations.find((l) => l.id === locationId);
  return flat ? `${flat.name} (${flat.code})` : locationId;
}
