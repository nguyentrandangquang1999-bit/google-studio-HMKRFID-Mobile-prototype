import {
  buildP3WarehouseScopeId,
  extractP3WarehouseScopeId,
  P3LocationScopeLevel,
  QrDestinationScopeValidationResult,
  QrLocationErrorCode,
  QrLocationValidationResult,
  ResolvedLocationHierarchy,
  ResolvedP3DestinationScope,
} from '../../../domain/models/locationTransfer';
import {
  Location,
  LocationType,
  SharedDomainDataset,
} from '../../../domain/models/types';

export function getP3ScopeLevelLabel(
  scopeLevel: P3LocationScopeLevel | undefined
): string {
  switch (scopeLevel) {
    case 'WAREHOUSE':
      return 'Kho';
    case 'ROOM':
      return 'Phòng';
    case 'SHELF':
      return 'Kệ';
    case 'BIN':
    default:
      return 'Ô';
  }
}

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

export interface DestinationScopeValidationResult {
  valid: boolean;
  errorCode?: QrLocationErrorCode;
  errorMessage?: string;
  scope?: ResolvedP3DestinationScope;
}

/**
 * Validates that a candidate destinationLocationId is an active leaf BIN
 * with a coherent Room -> Shelf -> Bin hierarchy inside activeWarehouseId.
 * Preserved for backwards compatibility with legacy leaf-only callers/tests.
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
 * Phase 08 Refinement #13 (REQ-01):
 * Resolves ANY valid destination scope across the 4-level Location Tree:
 * Kho (WAREHOUSE) -> Phòng (ROOM) -> Kệ (SHELF) -> Ô (BIN)
 * strictly within `activeWarehouseId`.
 *
 * Canonical physical addressability mapping (zero synthetic Location entities):
 * - BIN -> `EPC.locationId = bin.id` (existing Location entity)
 * - SHELF -> `EPC.locationId = shelf.id` (existing Location entity)
 * - ROOM -> `EPC.locationId = room.id` (existing Location entity)
 * - WAREHOUSE -> `EPC.locationId = null` (canonical warehouse-level placement within activeWarehouseId)
 */
export function resolveP3DestinationScope(
  dataset: SharedDomainDataset,
  activeWarehouseId: string,
  rawScopeId: string | null | undefined
): DestinationScopeValidationResult {
  const trimmed = rawScopeId?.trim() ?? '';
  if (!trimmed) {
    return {
      valid: false,
      errorCode: 'LOCATION_NOT_FOUND',
      errorMessage: 'Không tìm thấy vị trí đích.',
    };
  }

  const activeWarehouse =
    dataset.warehouses.find((w) => w.id === activeWarehouseId) ?? null;
  if (!activeWarehouse) {
    return {
      valid: false,
      errorCode: 'WRONG_WAREHOUSE',
      errorMessage: 'Kho đang làm việc không hợp lệ.',
    };
  }

  // 1. WAREHOUSE scope (WH_SCOPE:{whId} or direct warehouse.id)
  const extractedWhId = extractP3WarehouseScopeId(trimmed);
  const directWarehouse =
    dataset.warehouses.find((w) => w.id === (extractedWhId ?? trimmed)) ?? null;
  if (extractedWhId !== null || directWarehouse !== null) {
    const candidateWhId = extractedWhId ?? directWarehouse!.id;
    const candidateWh = dataset.warehouses.find((w) => w.id === candidateWhId);
    if (!candidateWh) {
      return {
        valid: false,
        errorCode: 'LOCATION_NOT_FOUND',
        errorMessage: 'Không tìm thấy kho đích.',
      };
    }
    if (candidateWh.id !== activeWarehouseId) {
      return {
        valid: false,
        errorCode: 'WRONG_WAREHOUSE',
        errorMessage: 'Vị trí không thuộc kho đang làm việc.',
      };
    }

    const activeWarehouseLocationIds = Array.from(
      new Set(
        dataset.locations
          .filter((l) => l.warehouseId === candidateWh.id && l.active !== false)
          .map((l) => l.id)
      )
    );

    return {
      valid: true,
      scope: {
        scopeLevel: 'WAREHOUSE',
        scopeId: buildP3WarehouseScopeId(candidateWh.id),
        targetPhysicalLocationId: null,
        warehouseId: candidateWh.id,
        warehouseName: candidateWh.name,
        roomId: null,
        roomName: null,
        shelfId: null,
        shelfName: null,
        binId: null,
        binName: null,
        displayName: candidateWh.name,
        fullPath: candidateWh.name,
        descendantLocationIds: activeWarehouseLocationIds,
      },
    };
  }

  // 2. Canonical Location node inside dataset.locations (ROOM / SHELF / BIN)
  const loc = dataset.locations.find((l) => l.id === trimmed);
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

  // 2a. ROOM level
  if (loc.locationType === LocationType.ROOM) {
    const shelves = getShelvesForRoom(dataset, activeWarehouseId, loc.id);
    const descendantSet = new Set<string>([loc.id]);
    for (const shelf of shelves) {
      descendantSet.add(shelf.id);
      const bins = getBinsForShelf(dataset, activeWarehouseId, shelf.id);
      for (const bin of bins) {
        descendantSet.add(bin.id);
      }
    }
    for (const candidate of dataset.locations) {
      if (
        candidate.warehouseId === activeWarehouseId &&
        candidate.parentLocationId === loc.id &&
        candidate.active !== false
      ) {
        descendantSet.add(candidate.id);
      }
    }

    return {
      valid: true,
      scope: {
        scopeLevel: 'ROOM',
        scopeId: loc.id,
        targetPhysicalLocationId: loc.id,
        warehouseId: activeWarehouse.id,
        warehouseName: activeWarehouse.name,
        roomId: loc.id,
        roomName: loc.name,
        shelfId: null,
        shelfName: null,
        binId: null,
        binName: null,
        displayName: loc.name,
        fullPath: `${activeWarehouse.name} > ${loc.name}`,
        descendantLocationIds: Array.from(descendantSet),
      },
    };
  }

  // 2b. SHELF level
  if (loc.locationType === LocationType.SHELF) {
    const parentRoom = loc.parentLocationId
      ? dataset.locations.find(
          (l) =>
            l.id === loc.parentLocationId &&
            l.warehouseId === activeWarehouseId &&
            l.locationType === LocationType.ROOM &&
            l.active !== false
        )
      : undefined;
    if (!parentRoom) {
      return {
        valid: false,
        errorCode: 'BROKEN_HIERARCHY',
        errorMessage: 'Cấu trúc phân cấp của kệ không hợp lệ.',
      };
    }

    const bins = getBinsForShelf(dataset, activeWarehouseId, loc.id);
    const descendantSet = new Set<string>([loc.id]);
    for (const bin of bins) {
      descendantSet.add(bin.id);
    }

    return {
      valid: true,
      scope: {
        scopeLevel: 'SHELF',
        scopeId: loc.id,
        targetPhysicalLocationId: loc.id,
        warehouseId: activeWarehouse.id,
        warehouseName: activeWarehouse.name,
        roomId: parentRoom.id,
        roomName: parentRoom.name,
        shelfId: loc.id,
        shelfName: loc.name,
        binId: null,
        binName: null,
        displayName: loc.name,
        fullPath: `${activeWarehouse.name} > ${parentRoom.name} > ${loc.name}`,
        descendantLocationIds: Array.from(descendantSet),
      },
    };
  }

  // 2c. BIN level
  if (loc.locationType === LocationType.BIN) {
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
      scope: {
        scopeLevel: 'BIN',
        scopeId: hierarchy.binId,
        targetPhysicalLocationId: hierarchy.binId,
        warehouseId: hierarchy.warehouseId,
        warehouseName: hierarchy.warehouseName,
        roomId: hierarchy.roomId,
        roomName: hierarchy.roomName,
        shelfId: hierarchy.shelfId,
        shelfName: hierarchy.shelfName,
        binId: hierarchy.binId,
        binName: hierarchy.binName,
        displayName: hierarchy.binName,
        fullPath: hierarchy.fullPath,
        descendantLocationIds: [hierarchy.binId],
      },
    };
  }

  return {
    valid: false,
    errorCode: 'BROKEN_HIERARCHY',
    errorMessage: 'Loại vị trí không hỗ trợ chuyển vị trí.',
  };
}

/**
 * Lists all selectable canonical 4-level scopes (Kho, Phòng, Kệ, Ô) in `activeWarehouseId`
 * along with their canonical QR code (if available) for QR simulation and filter selectors.
 */
export function getSelectableP3ScopesForWarehouse(
  dataset: SharedDomainDataset,
  activeWarehouseId: string
): Array<{ scope: ResolvedP3DestinationScope; qrCode: string }> {
  const results: Array<{ scope: ResolvedP3DestinationScope; qrCode: string }> =
    [];
  const wh = dataset.warehouses.find((w) => w.id === activeWarehouseId);
  if (!wh) return results;

  const whRes = resolveP3DestinationScope(
    dataset,
    activeWarehouseId,
    buildP3WarehouseScopeId(wh.id)
  );
  if (whRes.valid && whRes.scope) {
    results.push({ scope: whRes.scope, qrCode: `QR-${wh.id}` });
  }

  const rooms = getRoomsForWarehouse(dataset, activeWarehouseId);
  for (const room of rooms) {
    const roomRes = resolveP3DestinationScope(
      dataset,
      activeWarehouseId,
      room.id
    );
    if (roomRes.valid && roomRes.scope) {
      results.push({
        scope: roomRes.scope,
        qrCode: room.qrCode ?? room.id,
      });
    }

    const shelves = getShelvesForRoom(dataset, activeWarehouseId, room.id);
    for (const shelf of shelves) {
      const shelfRes = resolveP3DestinationScope(
        dataset,
        activeWarehouseId,
        shelf.id
      );
      if (shelfRes.valid && shelfRes.scope) {
        results.push({
          scope: shelfRes.scope,
          qrCode: shelf.qrCode ?? shelf.id,
        });
      }

      const bins = getBinsForShelf(dataset, activeWarehouseId, shelf.id);
      for (const bin of bins) {
        const binRes = resolveP3DestinationScope(
          dataset,
          activeWarehouseId,
          bin.id
        );
        if (binRes.valid && binRes.scope) {
          results.push({
            scope: binRes.scope,
            qrCode: bin.qrCode ?? bin.id,
          });
        }
      }
    }
  }

  return results;
}

/**
 * Validates a scanned QR code string against actual shared Location entities (Section XIV).
 * Preserved for backwards compatibility with legacy leaf-only validation tests.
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
 * Phase 08 Refinement #13 (REQ-01):
 * Validates a scanned QR code string for P3 flexible destination scope selection
 * supporting ANY canonical active node across Kho -> Phòng -> Kệ -> Ô inside activeWarehouseId.
 */
export function validateQrCodeForDestinationScope(
  dataset: SharedDomainDataset,
  rawQrCode: string,
  activeWarehouseId: string,
  options?: { controlledFailureReason?: string | null }
): QrDestinationScopeValidationResult {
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
    const matchedWarehouse = dataset.warehouses.find(
      (w) =>
        w.id.trim().toUpperCase() === normalizedUpper ||
        w.code.trim().toUpperCase() === normalizedUpper ||
        `QR-${w.id}`.toUpperCase() === normalizedUpper
    );
    if (matchedWarehouse) {
      const whScope = resolveP3DestinationScope(
        dataset,
        activeWarehouseId,
        buildP3WarehouseScopeId(matchedWarehouse.id)
      );
      if (!whScope.valid || !whScope.scope) {
        return {
          valid: false,
          rawQrCode: normalized,
          errorCode: whScope.errorCode ?? 'WRONG_WAREHOUSE',
          errorMessage: whScope.errorMessage ?? 'Kho không hợp lệ.',
        };
      }
      return {
        valid: true,
        rawQrCode: normalized,
        scopeId: whScope.scope.scopeId,
        scope: whScope.scope,
      };
    }

    const looksLikeQr = normalizedUpper.startsWith('QR-');
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: looksLikeQr ? 'LOCATION_NOT_FOUND' : 'INVALID_QR',
      errorMessage: looksLikeQr ? 'Không tìm thấy vị trí.' : 'QR không hợp lệ.',
    };
  }

  const scopeValidation = resolveP3DestinationScope(
    dataset,
    activeWarehouseId,
    matchedLocation.id
  );
  if (!scopeValidation.valid || !scopeValidation.scope) {
    return {
      valid: false,
      rawQrCode: normalized,
      errorCode: scopeValidation.errorCode ?? 'BROKEN_HIERARCHY',
      errorMessage: scopeValidation.errorMessage ?? 'Vị trí không hợp lệ.',
    };
  }

  return {
    valid: true,
    rawQrCode: normalized,
    scopeId: scopeValidation.scope.scopeId,
    scope: scopeValidation.scope,
  };
}

/**
 * Human-readable location display name for diagnostics/EPC detail/history screens,
 * supporting Kho, Phòng, Kệ, Ô scopes and legacy flat Foundation locations.
 */
export function formatLocationDisplayLabel(
  dataset: SharedDomainDataset,
  locationId: string | null | undefined
): string {
  if (!locationId) return 'Chưa gán vị trí';

  const extractedWhId = extractP3WarehouseScopeId(locationId);
  if (extractedWhId) {
    const wh = dataset.warehouses.find((w) => w.id === extractedWhId);
    return wh ? wh.name : locationId;
  }

  const hierarchy = resolveLeafLocationHierarchy(dataset, locationId);
  if (hierarchy) {
    return hierarchy.fullPath;
  }

  const loc = dataset.locations.find((l) => l.id === locationId);
  if (loc) {
    const resolvedScope = resolveP3DestinationScope(
      dataset,
      loc.warehouseId,
      loc.id
    );
    if (resolvedScope.valid && resolvedScope.scope) {
      return resolvedScope.scope.fullPath;
    }
    return `${loc.name} (${loc.code})`;
  }

  return locationId;
}
