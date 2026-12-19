import { InventoryType } from '../../../domain/models/inventoryAccounting';
import { LocationScanMode } from '../../../domain/models/locationTransfer';
import {
  EPC,
  InventoryRecord,
  Location,
  LocationType,
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';
import { MockDomainRepository } from '../../../services/repositories/mockRepository';
import { resolveP3DestinationScope } from './locationHierarchyService';

/**
 * Deterministic hierarchical locations (Chi nhánh > Phòng > Kệ > Ô) for Kho A and Kho B.
 * Appended NON-DESTRUCTIVELY alongside existing Foundation flat locations (LOC-A-01..LOC-B-02).
 */
export const P3_HIERARCHICAL_LOCATIONS: Location[] = [
  // ---- KHO A (WH-A) ----
  {
    id: 'LOC-A-R1',
    warehouseId: 'WH-A',
    code: 'A-P1',
    name: 'Phòng 1',
    locationType: LocationType.ROOM,
    parentLocationId: null,
    qrCode: 'QR-LOC-A-R1',
    active: true,
  },
  {
    id: 'LOC-A-R1-S1',
    warehouseId: 'WH-A',
    code: 'A-P1-K1',
    name: 'Kệ 1',
    locationType: LocationType.SHELF,
    parentLocationId: 'LOC-A-R1',
    qrCode: 'QR-LOC-A-R1-S1',
    active: true,
  },
  {
    id: 'LOC-A-R1-S1-B1',
    warehouseId: 'WH-A',
    code: 'A-P1-K1-O1.1',
    name: 'Ô 1.1',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-A-R1-S1',
    qrCode: 'QR-LOC-A-R1-S1-B1',
    active: true,
  },
  {
    id: 'LOC-A-R1-S1-B2',
    warehouseId: 'WH-A',
    code: 'A-P1-K1-O1.2',
    name: 'Ô 1.2',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-A-R1-S1',
    qrCode: 'QR-LOC-A-R1-S1-B2',
    active: true,
  },
  {
    id: 'LOC-A-R3',
    warehouseId: 'WH-A',
    code: 'A-P3',
    name: 'Phòng 3',
    locationType: LocationType.ROOM,
    parentLocationId: null,
    qrCode: 'QR-LOC-A-R3',
    active: true,
  },
  {
    id: 'LOC-A-R3-S2',
    warehouseId: 'WH-A',
    code: 'A-P3-K2',
    name: 'Kệ 2',
    locationType: LocationType.SHELF,
    parentLocationId: 'LOC-A-R3',
    qrCode: 'QR-LOC-A-R3-S2',
    active: true,
  },
  {
    id: 'LOC-A-R3-S2-B1',
    warehouseId: 'WH-A',
    code: 'A-P3-K2-O2.1',
    name: 'Ô 2.1',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-A-R3-S2',
    qrCode: 'QR-LOC-A-R3-S2-B1',
    active: true,
  },
  {
    id: 'LOC-A-R3-S2-B2',
    warehouseId: 'WH-A',
    code: 'A-P3-K2-O2.2',
    name: 'Ô 2.2',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-A-R3-S2',
    qrCode: 'QR-LOC-A-R3-S2-B2',
    active: true,
  },

  // ---- KHO B (WH-B) ----
  {
    id: 'LOC-B-R1',
    warehouseId: 'WH-B',
    code: 'B-P1',
    name: 'Phòng 1',
    locationType: LocationType.ROOM,
    parentLocationId: null,
    qrCode: 'QR-LOC-B-R1',
    active: true,
  },
  {
    id: 'LOC-B-R1-S1',
    warehouseId: 'WH-B',
    code: 'B-P1-K1',
    name: 'Kệ 1',
    locationType: LocationType.SHELF,
    parentLocationId: 'LOC-B-R1',
    qrCode: 'QR-LOC-B-R1-S1',
    active: true,
  },
  {
    id: 'LOC-B-R1-S1-B1',
    warehouseId: 'WH-B',
    code: 'B-P1-K1-O1.1',
    name: 'Ô 1.1',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-B-R1-S1',
    qrCode: 'QR-LOC-B-R1-S1-B1',
    active: true,
  },
  {
    id: 'LOC-B-R1-S1-B2',
    warehouseId: 'WH-B',
    code: 'B-P1-K1-O1.2',
    name: 'Ô 1.2',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-B-R1-S1',
    qrCode: 'QR-LOC-B-R1-S1-B2',
    active: true,
  },
  {
    id: 'LOC-B-R3',
    warehouseId: 'WH-B',
    code: 'B-P3',
    name: 'Phòng 3',
    locationType: LocationType.ROOM,
    parentLocationId: null,
    qrCode: 'QR-LOC-B-R3',
    active: true,
  },
  {
    id: 'LOC-B-R3-S2',
    warehouseId: 'WH-B',
    code: 'B-P3-K2',
    name: 'Kệ 2',
    locationType: LocationType.SHELF,
    parentLocationId: 'LOC-B-R3',
    qrCode: 'QR-LOC-B-R3-S2',
    active: true,
  },
  {
    id: 'LOC-B-R3-S2-B1',
    warehouseId: 'WH-B',
    code: 'B-P3-K2-O2.1',
    name: 'Ô 2.1',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-B-R3-S2',
    qrCode: 'QR-LOC-B-R3-S2-B1',
    active: true,
  },
  {
    id: 'LOC-B-R3-S2-B2',
    warehouseId: 'WH-B',
    code: 'B-P3-K2-O2.2',
    name: 'Ô 2.2',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-B-R3-S2',
    qrCode: 'QR-LOC-B-R3-S2-B2',
    active: true,
  },
];

/**
 * Deterministic P3 Sample EPCs aligned with Section XIX (Figma 5-EPC default sample
 * with one canonical SKU mapping) plus unassigned-location and Kho B counterparts.
 * Never overwrites existing EPCs.
 */
export const P3_FIXTURE_EPCS: EPC[] = [
  // Kho A — Figma default 5-EPC mixed set (3 valid + 2 SOLD)
  {
    id: 'EPC-P3-79661087',
    epcCode: 'EPC79661087',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-A',
    locationId: 'LOC-A-R1-S1-B1',
    lifecycleState: 'ACTIVE',
  },
  {
    id: 'EPC-P3-79664093',
    epcCode: 'EPC79664093',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-A',
    locationId: 'LOC-A-R1-S1-B1',
    lifecycleState: 'ACTIVE',
  },
  {
    id: 'EPC-P3-79665596',
    epcCode: 'EPC79665596',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-A',
    locationId: 'LOC-A-R1-S1-B1',
    lifecycleState: 'ACTIVE',
  },
  {
    id: 'EPC-P3-79667098',
    epcCode: 'EPC79667098',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  {
    id: 'EPC-P3-79668600',
    epcCode: 'EPC79668600',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  // Kho A — ACTIVE EPC with unassigned location (locationId = null) for P3_UNASSIGNED_LOCATION
  {
    id: 'EPC-P3-A-UNASSIGNED-01',
    epcCode: 'EPC79669901',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'ACTIVE',
  },

  // Kho B — Equivalent 5-EPC mixed set + unassigned EPC so Kho B also supports full P3 demos
  {
    id: 'EPC-P3-B-79661087',
    epcCode: 'EPC-B-79661087',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-B',
    locationId: 'LOC-B-R1-S1-B1',
    lifecycleState: 'ACTIVE',
  },
  {
    id: 'EPC-P3-B-79664093',
    epcCode: 'EPC-B-79664093',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-B',
    locationId: 'LOC-B-R1-S1-B1',
    lifecycleState: 'ACTIVE',
  },
  {
    id: 'EPC-P3-B-79665596',
    epcCode: 'EPC-B-79665596',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-B',
    locationId: 'LOC-B-R1-S1-B1',
    lifecycleState: 'ACTIVE',
  },
  {
    id: 'EPC-P3-B-79667098',
    epcCode: 'EPC-B-79667098',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-B',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  {
    id: 'EPC-P3-B-79668600',
    epcCode: 'EPC-B-79668600',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-B',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  {
    id: 'EPC-P3-B-UNASSIGNED-01',
    epcCode: 'EPC-B-79669901',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-B',
    locationId: null,
    lifecycleState: 'ACTIVE',
  },
];

/**
 * Coherent location-level InventoryRecords matching ONLY the ACTIVE P3 fixture EPCs above.
 * SOLD EPCs are strictly excluded from available inventory.
 */
export const P3_FIXTURE_INVENTORY: InventoryRecord[] = [
  {
    warehouseId: 'WH-A',
    locationId: 'LOC-A-R1-S1-B1',
    skuId: 'SKU-RFID-A',
    inventoryType: InventoryType.ACTIVE_RFID,
    quantity: 1,
  },
  {
    warehouseId: 'WH-A',
    locationId: 'LOC-A-R1-S1-B1',
    skuId: 'SKU-RFID-B',
    inventoryType: InventoryType.ACTIVE_RFID,
    quantity: 2,
  },
  {
    warehouseId: 'WH-A',
    skuId: 'SKU-RFID-A',
    inventoryType: InventoryType.ACTIVE_RFID,
    quantity: 1,
  },
  {
    warehouseId: 'WH-B',
    locationId: 'LOC-B-R1-S1-B1',
    skuId: 'SKU-RFID-A',
    inventoryType: InventoryType.ACTIVE_RFID,
    quantity: 1,
  },
  {
    warehouseId: 'WH-B',
    locationId: 'LOC-B-R1-S1-B1',
    skuId: 'SKU-RFID-B',
    inventoryType: InventoryType.ACTIVE_RFID,
    quantity: 2,
  },
  {
    warehouseId: 'WH-B',
    skuId: 'SKU-RFID-A',
    inventoryType: InventoryType.ACTIVE_RFID,
    quantity: 1,
  },
];

type P3SeededDataset = SharedDomainDataset & {
  p3FixturesSeeded?: boolean;
};

/**
 * Non-destructively seeds P3 hierarchical locations, sample EPCs, and coherent location
 * inventory buckets ONCE per storage lifecycle without ever altering existing Foundation/P1/P2 data.
 */
export function ensureP3FixturesSeeded(
  repository: MockDomainRepository
): { seededNow: boolean; skippedReason?: string } {
  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      seededNow: false,
      skippedReason: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
    };
  }

  const current = repository.getSnapshot() as P3SeededDataset;
  if (current.p3FixturesSeeded) {
    return { seededNow: false };
  }

  const result = repository.commitDomainUpdateWithResult((draft) => {
    const typedDraft = draft as P3SeededDataset;
    if (typedDraft.p3FixturesSeeded) {
      return typedDraft;
    }

    // 1. Add hierarchical locations non-destructively (preserve existing LOC-A-01..LOC-B-02)
    const existingLocationIds = new Set(typedDraft.locations.map((l) => l.id));
    for (const loc of P3_HIERARCHICAL_LOCATIONS) {
      if (!existingLocationIds.has(loc.id)) {
        typedDraft.locations.push({ ...loc });
        existingLocationIds.add(loc.id);
      }
    }

    // 2. Add P3 sample EPCs only when their SKU exists and ID/epcCode is not already present
    const skuIds = new Set(typedDraft.skus.map((s) => s.id));
    const existingEpcIds = new Set(typedDraft.epcs.map((e) => e.id));
    const existingEpcCodes = new Set(
      typedDraft.epcs.map((e) => e.epcCode.toUpperCase())
    );
    const addedActiveBuckets = new Map<string, number>();

    for (const epc of P3_FIXTURE_EPCS) {
      if (
        !skuIds.has(epc.skuId) ||
        existingEpcIds.has(epc.id) ||
        existingEpcCodes.has(epc.epcCode.toUpperCase())
      ) {
        continue;
      }
      typedDraft.epcs.push({ ...epc });
      existingEpcIds.add(epc.id);
      existingEpcCodes.add(epc.epcCode.toUpperCase());

      if (epc.lifecycleState === 'ACTIVE' && epc.warehouseId) {
        const key = `${epc.warehouseId}::${epc.locationId ?? ''}::${epc.skuId}`;
        addedActiveBuckets.set(key, (addedActiveBuckets.get(key) ?? 0) + 1);
      }
    }

    // 3. Credit exact inventory quantities for only the newly added ACTIVE EPCs
    for (const [key, qty] of addedActiveBuckets.entries()) {
      const [warehouseId, locPart, skuId] = key.split('::');
      const locationId = locPart ? locPart : undefined;
      const existingRec = typedDraft.inventoryRecords.find(
        (r) =>
          r.warehouseId === warehouseId &&
          (r.locationId ?? undefined) === locationId &&
          r.skuId === skuId &&
          (!r.inventoryType || r.inventoryType === InventoryType.ACTIVE_RFID)
      );
      if (existingRec) {
        existingRec.inventoryType = InventoryType.ACTIVE_RFID;
        existingRec.quantity += qty;
      } else {
        typedDraft.inventoryRecords.push(
          locationId
            ? {
                warehouseId,
                locationId,
                skuId,
                inventoryType: InventoryType.ACTIVE_RFID,
                quantity: qty,
              }
            : {
                warehouseId,
                skuId,
                inventoryType: InventoryType.ACTIVE_RFID,
                quantity: qty,
              }
        );
      }
    }

    typedDraft.p3FixturesSeeded = true;
    return typedDraft;
  }, { requireDurablePersistence: true });

  return { seededNow: result.committed };
}

export enum P3ScanScenarioId {
  P3_DEFAULT_MIXED = 'P3_DEFAULT_MIXED',
  P3_ALL_VALID = 'P3_ALL_VALID',
  P3_LOCAL_SKU_MATCH = 'P3_LOCAL_SKU_MATCH',
  P3_LOCAL_SKU_MISMATCH = 'P3_LOCAL_SKU_MISMATCH',
  P3_DUPLICATE_SCAN = 'P3_DUPLICATE_SCAN',
  P3_WRONG_WAREHOUSE = 'P3_WRONG_WAREHOUSE',
  P3_IN_TRANSIT = 'P3_IN_TRANSIT',
  P3_SOLD = 'P3_SOLD',
  P3_UNKNOWN_EPC = 'P3_UNKNOWN_EPC',
  P3_ALREADY_AT_DESTINATION = 'P3_ALREADY_AT_DESTINATION',
  P3_UNASSIGNED_LOCATION = 'P3_UNASSIGNED_LOCATION',
  P3_AFTER_P2_RECEIPT = 'P3_AFTER_P2_RECEIPT',
}

export interface P3ScanScenarioDefinition {
  id: P3ScanScenarioId;
  label: string;
  description: string;
  initialBurst: string[];
  resumeBurst: string[];
}

/**
 * Dynamically derives all 12 required P3 demo scenarios from the LIVE shared dataset (Section XXI).
 * Never fabricates random EPCs or hardcodes validation outcomes.
 */
export function buildP3ScanScenarios(
  dataset: SharedDomainDataset,
  params: {
    activeWarehouseId: string;
    destinationLocationId: string;
    scanMode: LocationScanMode;
    selectedSkuId: string | null;
  }
): P3ScanScenarioDefinition[] {
  const { activeWarehouseId, destinationLocationId, scanMode, selectedSkuId } =
    params;

  const rfidSkuIds = new Set(
    dataset.skus
      .filter((s) => s.trackingMode === TrackingMode.RFID)
      .map((s) => s.id)
  );

  const resolvedDest = resolveP3DestinationScope(
    dataset,
    activeWarehouseId,
    destinationLocationId
  );
  const targetPhysicalLocationId =
    resolvedDest.valid && resolvedDest.scope
      ? resolvedDest.scope.targetPhysicalLocationId
      : destinationLocationId;

  const activeInWh = dataset.epcs.filter(
    (e) =>
      e.warehouseId === activeWarehouseId &&
      e.lifecycleState === 'ACTIVE' &&
      !e.activeTransferId &&
      rfidSkuIds.has(e.skuId)
  );

  const movableInWh = activeInWh.filter(
    (e) => e.locationId !== targetPhysicalLocationId
  );

  const soldInWh = dataset.epcs.filter(
    (e) => e.warehouseId === activeWarehouseId && e.lifecycleState === 'SOLD'
  );

  const otherWhActive = dataset.epcs.filter(
    (e) =>
      e.warehouseId !== null &&
      e.warehouseId !== activeWarehouseId &&
      e.lifecycleState === 'ACTIVE'
  );

  const inTransitEpcs = dataset.epcs.filter(
    (e) => e.lifecycleState === 'IN_TRANSIT' || Boolean(e.activeTransferId)
  );

  const alreadyAtDest = activeInWh.filter(
    (e) => e.locationId === targetPhysicalLocationId
  );

  const unassignedEpcs = movableInWh.filter((e) => e.locationId === null);

  const afterP2ReceiptEpcs = movableInWh.filter(
    (e) => Boolean(e.lastCompletedTransferId)
  );

  // Default Figma 5-EPC set (3 valid + 2 sold) when available in current warehouse
  const preferredDefaultCodes =
    activeWarehouseId === 'WH-A'
      ? [
          'EPC79661087',
          'EPC79664093',
          'EPC79665596',
          'EPC79667098',
          'EPC79668600',
        ]
      : [
          'EPC-B-79661087',
          'EPC-B-79664093',
          'EPC-B-79665596',
          'EPC-B-79667098',
          'EPC-B-79668600',
        ];

  const defaultExisting = preferredDefaultCodes.filter((code) =>
    dataset.epcs.some((e) => e.epcCode === code)
  );
  const defaultMixedList =
    defaultExisting.length >= 3
      ? defaultExisting
      : [
          ...movableInWh.slice(0, 3).map((e) => e.epcCode),
          ...soldInWh.slice(0, 2).map((e) => e.epcCode),
        ];

  const localMatching = selectedSkuId
    ? movableInWh.filter((e) => e.skuId === selectedSkuId)
    : movableInWh;
  const localMismatching = selectedSkuId
    ? movableInWh.filter((e) => e.skuId !== selectedSkuId)
    : movableInWh.filter((e) => e.skuId !== movableInWh[0]?.skuId);

  const primaryMovable = movableInWh[0]?.epcCode ?? defaultMixedList[0] ?? 'EPC79661087';
  const secondaryMovable = movableInWh[1]?.epcCode ?? primaryMovable;

  return [
    {
      id: P3ScanScenarioId.P3_DEFAULT_MIXED,
      label: 'Mặc định Hỗn hợp (3 hợp lệ + 2 đã bán)',
      description:
        'Mẫu 5 EPC theo Figma: 1 SKU hợp lệ thuần + 1 SKU hỗn hợp (2 hợp lệ, 2 đã bán).',
      initialBurst: defaultMixedList.slice(0, 4),
      resumeBurst: defaultMixedList.slice(4),
    },
    {
      id: P3ScanScenarioId.P3_ALL_VALID,
      label: 'Tất cả hợp lệ',
      description: 'Chỉ quét các EPC ACTIVE đủ điều kiện trong kho hiện tại.',
      initialBurst: movableInWh.slice(0, 3).map((e) => e.epcCode),
      resumeBurst: [],
    },
    {
      id: P3ScanScenarioId.P3_LOCAL_SKU_MATCH,
      label: 'Quét theo SKU — Khớp SKU',
      description:
        scanMode === LocationScanMode.LOCAL && selectedSkuId
          ? `Chỉ quét EPC hợp lệ thuộc ${selectedSkuId}.`
          : 'Quét EPC hợp lệ khớp SKU đang chọn.',
      initialBurst: localMatching.slice(0, 2).map((e) => e.epcCode),
      resumeBurst: [],
    },
    {
      id: P3ScanScenarioId.P3_LOCAL_SKU_MISMATCH,
      label: 'Quét theo SKU — Lẫn SKU khác',
      description:
        'Quét cả EPC đúng SKU và EPC thuộc SKU khác để kiểm tra quy tắc Local Scan.',
      initialBurst: [
        ...(localMatching[0] ? [localMatching[0].epcCode] : []),
        ...(localMismatching[0] ? [localMismatching[0].epcCode] : []),
      ],
      resumeBurst: [],
    },
    {
      id: P3ScanScenarioId.P3_DUPLICATE_SCAN,
      label: 'Quét trùng EPC',
      description: 'Lặp lại cùng EPC nhiều lần để kiểm chứng khử trùng.',
      initialBurst: [primaryMovable, primaryMovable, secondaryMovable],
      resumeBurst: [primaryMovable],
    },
    {
      id: P3ScanScenarioId.P3_WRONG_WAREHOUSE,
      label: 'EPC sai kho',
      description: 'Quét EPC ACTIVE thuộc kho khác (không auto-fix sai kho).',
      initialBurst: [
        primaryMovable,
        ...(otherWhActive[0] ? [otherWhActive[0].epcCode] : ['EPC-B001']),
      ],
      resumeBurst: [],
    },
    {
      id: P3ScanScenarioId.P3_IN_TRANSIT,
      label: 'EPC đang điều chuyển',
      description: 'Quét EPC đang thuộc phiếu chuyển đi P1 (IN_TRANSIT).',
      initialBurst: [
        primaryMovable,
        ...(inTransitEpcs[0] ? [inTransitEpcs[0].epcCode] : ['EPC-010']),
      ],
      resumeBurst: [],
    },
    {
      id: P3ScanScenarioId.P3_SOLD,
      label: 'EPC đã bán',
      description: 'Quét EPC ở trạng thái SOLD.',
      initialBurst: soldInWh.slice(0, 2).map((e) => e.epcCode),
      resumeBurst: [],
    },
    {
      id: P3ScanScenarioId.P3_UNKNOWN_EPC,
      label: 'EPC không tồn tại',
      description: 'Quét mã EPC không có trong hệ thống.',
      initialBurst: [primaryMovable, 'EPC-UNKNOWN-P3-404'],
      resumeBurst: [],
    },
    {
      id: P3ScanScenarioId.P3_ALREADY_AT_DESTINATION,
      label: 'EPC đã ở vị trí đích',
      description: 'Quét EPC đang nằm đúng tại ô đích đã chọn.',
      initialBurst:
        alreadyAtDest.length > 0
          ? alreadyAtDest.slice(0, 2).map((e) => e.epcCode)
          : [primaryMovable],
      resumeBurst: [],
    },
    {
      id: P3ScanScenarioId.P3_UNASSIGNED_LOCATION,
      label: 'EPC chưa gán vị trí (locationId = null)',
      description: 'Quét EPC ACTIVE chưa có vị trí vật lý để gán vào ô đích.',
      initialBurst:
        unassignedEpcs.length > 0
          ? unassignedEpcs.slice(0, 2).map((e) => e.epcCode)
          : [],
      resumeBurst: [],
    },
    {
      id: P3ScanScenarioId.P3_AFTER_P2_RECEIPT,
      label: 'EPC vừa nhận từ P2',
      description:
        'Quét các EPC thực tế vừa hoàn thành nhận hàng tại kho này qua P2.',
      initialBurst:
        afterP2ReceiptEpcs.length > 0
          ? afterP2ReceiptEpcs.slice(0, 3).map((e) => e.epcCode)
          : unassignedEpcs.slice(0, 2).map((e) => e.epcCode),
      resumeBurst: [],
    },
  ];
}

/**
 * Phase 08 Refinement #13 (REQ-05 — Local Scan SKU Scope Consistency):
 * Dynamically derives Local Scan simulation scenarios strictly scoped to `selectedSkuId`.
 * - NEVER emits EPCs belonging to any other SKU.
 * - NEVER emits unknown/unregistered EPCs faked as belonging to `selectedSkuId`.
 * - May emit valid movable EPCs and realistic invalid-state EPCs (SOLD, IN_TRANSIT,
 *   ALREADY_AT_DESTINATION, wrong-warehouse) that genuinely belong to `selectedSkuId`.
 */
export function buildP3LocalScanScenarios(
  dataset: SharedDomainDataset,
  params: {
    activeWarehouseId: string;
    destinationLocationId: string;
    selectedSkuId: string;
  }
): P3ScanScenarioDefinition[] {
  const { activeWarehouseId, destinationLocationId, selectedSkuId } = params;
  const sku = dataset.skus.find((s) => s.id === selectedSkuId);
  const skuLabel = sku ? sku.code : selectedSkuId;

  const resolvedDest = resolveP3DestinationScope(
    dataset,
    activeWarehouseId,
    destinationLocationId
  );
  const targetPhysicalLocationId =
    resolvedDest.valid && resolvedDest.scope
      ? resolvedDest.scope.targetPhysicalLocationId
      : destinationLocationId;

  const allEpcsForSku = dataset.epcs.filter((e) => e.skuId === selectedSkuId);

  const validMovableForSku = allEpcsForSku.filter(
    (e) =>
      e.warehouseId === activeWarehouseId &&
      (e.lifecycleState === 'ACTIVE' || e.lifecycleState === 'RETURNED') &&
      !e.activeTransferId &&
      e.locationId !== targetPhysicalLocationId
  );

  const alreadyAtDestForSku = allEpcsForSku.filter(
    (e) =>
      e.warehouseId === activeWarehouseId &&
      (e.lifecycleState === 'ACTIVE' || e.lifecycleState === 'RETURNED') &&
      !e.activeTransferId &&
      e.locationId === targetPhysicalLocationId
  );

  const soldForSku = allEpcsForSku.filter(
    (e) => e.warehouseId === activeWarehouseId && e.lifecycleState === 'SOLD'
  );

  const inTransitForSku = allEpcsForSku.filter(
    (e) => e.lifecycleState === 'IN_TRANSIT' || Boolean(e.activeTransferId)
  );

  const wrongWhForSku = allEpcsForSku.filter(
    (e) =>
      e.warehouseId !== null &&
      e.warehouseId !== activeWarehouseId &&
      e.lifecycleState === 'ACTIVE'
  );

  const invalidForSku = [
    ...soldForSku,
    ...alreadyAtDestForSku,
    ...inTransitForSku,
    ...wrongWhForSku,
  ];

  const uniqueOrdered = (list: string[]): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of list) {
      const k = c.trim().toUpperCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(c);
    }
    return out;
  };

  const primaryValidCodes = uniqueOrdered(
    validMovableForSku.map((e) => e.epcCode)
  );
  const invalidCodes = uniqueOrdered(invalidForSku.map((e) => e.epcCode));

  const mixedCodes = uniqueOrdered([
    ...primaryValidCodes.slice(0, 3),
    ...invalidCodes.slice(0, 2),
  ]);

  const scenarios: P3ScanScenarioDefinition[] = [
    {
      id: P3ScanScenarioId.P3_LOCAL_SKU_MATCH,
      label: `Quét theo SKU ${skuLabel} (Hợp lệ)`,
      description: `Chỉ phát sinh EPC hợp lệ thuộc đúng SKU ${skuLabel}.`,
      initialBurst: primaryValidCodes.slice(0, 4),
      resumeBurst: primaryValidCodes.slice(4, 8),
    },
  ];

  if (invalidCodes.length > 0) {
    scenarios.push({
      id: P3ScanScenarioId.P3_DEFAULT_MIXED,
      label: `Hỗn hợp SKU ${skuLabel} (Hợp lệ + Lỗi trạng thái)`,
      description: `Chỉ phát sinh EPC của ${skuLabel}, gồm cả trạng thái hợp lệ và lỗi trạng thái/vị trí.`,
      initialBurst: mixedCodes.slice(0, 4),
      resumeBurst: mixedCodes.slice(4),
    });
  }

  if (alreadyAtDestForSku.length > 0) {
    scenarios.push({
      id: P3ScanScenarioId.P3_ALREADY_AT_DESTINATION,
      label: `${skuLabel} — Đã ở vị trí đích`,
      description: `Chỉ phát sinh EPC của ${skuLabel} đang nằm sẵn tại vị trí đích.`,
      initialBurst: uniqueOrdered(
        alreadyAtDestForSku.slice(0, 3).map((e) => e.epcCode)
      ),
      resumeBurst: [],
    });
  }

  if (soldForSku.length > 0) {
    scenarios.push({
      id: P3ScanScenarioId.P3_SOLD,
      label: `${skuLabel} — EPC đã bán`,
      description: `Chỉ phát sinh EPC trạng thái Đã bán thuộc ${skuLabel}.`,
      initialBurst: uniqueOrdered(
        soldForSku.slice(0, 3).map((e) => e.epcCode)
      ),
      resumeBurst: [],
    });
  }

  if (primaryValidCodes.length > 0) {
    const first = primaryValidCodes[0];
    const second = primaryValidCodes[1];
    scenarios.push({
      id: P3ScanScenarioId.P3_DUPLICATE_SCAN,
      label: `${skuLabel} — Quét trùng EPC`,
      description: `Lặp lại EPC thuộc ${skuLabel} để kiểm chứng khử trùng.`,
      initialBurst: second ? [first, first, second] : [first, first],
      resumeBurst: [first],
    });
  }

  return scenarios;
}

