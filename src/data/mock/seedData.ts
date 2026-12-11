import {
  Location,
  LocationType,
  SharedDomainDataset,
  Warehouse,
} from '../../domain/models/types';

export const DOMAIN_SCHEMA_VERSION = 1;
export const DETERMINISTIC_SEED_TIMESTAMP = '2026-01-01T00:00:00.000Z';

export const DEFAULT_RECEIVING_LOCATION_BY_WAREHOUSE: Readonly<
  Record<string, string>
> = {
  'WH-A': 'RECEIVING-BAY-A',
  'WH-B': 'RECEIVING-BAY-B',
  'WH-KTT': 'RECEIVING-BAY-KTT',
};

export const INITIAL_WAREHOUSES: Warehouse[] = [
  {
    id: 'WH-A',
    code: 'A',
    name: 'Kho A',
    warehouseType: 'BRANCH',
    defaultReceivingLocationId: 'RECEIVING-BAY-A',
  },
  {
    id: 'WH-B',
    code: 'B',
    name: 'Kho B',
    warehouseType: 'BRANCH',
    defaultReceivingLocationId: 'RECEIVING-BAY-B',
  },
  {
    id: 'WH-KTT',
    code: 'KTT',
    name: 'Kho Trung Tâm',
    warehouseType: 'CENTRAL',
    defaultReceivingLocationId: 'RECEIVING-BAY-KTT',
  },
];

export const INITIAL_LOCATIONS: Location[] = [
  {
    id: 'LOC-A-01',
    warehouseId: 'WH-A',
    code: 'A-01',
    name: 'Khu vực A-01',
  },
  {
    id: 'LOC-A-02',
    warehouseId: 'WH-A',
    code: 'A-02',
    name: 'Khu vực A-02',
  },
  {
    id: 'LOC-B-01',
    warehouseId: 'WH-B',
    code: 'B-01',
    name: 'Khu vực B-01',
  },
  {
    id: 'LOC-B-02',
    warehouseId: 'WH-B',
    code: 'B-02',
    name: 'Khu vực B-02',
  },
  // Explicit 3-tier Receiving Area hierarchies for Default Receiving Locations (APP-M1-F4-AC-01, WEB-M3-F2)
  {
    id: 'LOC-A-RECV-ROOM',
    warehouseId: 'WH-A',
    code: 'A-KHU-NHAP',
    name: 'Khu Tiếp Nhận Kho A',
    locationType: LocationType.ROOM,
    parentLocationId: null,
    active: true,
  },
  {
    id: 'LOC-A-RECV-SHELF',
    warehouseId: 'WH-A',
    code: 'A-KE-NHAP',
    name: 'Kệ Tiếp Nhận A',
    locationType: LocationType.SHELF,
    parentLocationId: 'LOC-A-RECV-ROOM',
    active: true,
  },
  {
    id: 'RECEIVING-BAY-A',
    warehouseId: 'WH-A',
    code: 'A-BAY-NHAP',
    name: 'Khu nhận hàng A',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-A-RECV-SHELF',
    qrCode: 'QR-WH-A-RECEIVING-BAY',
    active: true,
    isDefaultReceivingLocation: true,
  },
  {
    id: 'LOC-B-RECV-ROOM',
    warehouseId: 'WH-B',
    code: 'B-KHU-NHAP',
    name: 'Khu Tiếp Nhận Kho B',
    locationType: LocationType.ROOM,
    parentLocationId: null,
    active: true,
  },
  {
    id: 'LOC-B-RECV-SHELF',
    warehouseId: 'WH-B',
    code: 'B-KE-NHAP',
    name: 'Kệ Tiếp Nhận B',
    locationType: LocationType.SHELF,
    parentLocationId: 'LOC-B-RECV-ROOM',
    active: true,
  },
  {
    id: 'RECEIVING-BAY-B',
    warehouseId: 'WH-B',
    code: 'B-BAY-NHAP',
    name: 'Khu nhận hàng B',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-B-RECV-SHELF',
    qrCode: 'QR-WH-B-RECEIVING-BAY',
    active: true,
    isDefaultReceivingLocation: true,
  },
  {
    id: 'LOC-KTT-RECV-ROOM',
    warehouseId: 'WH-KTT',
    code: 'KTT-KHU-NHAP',
    name: 'Khu Tiếp Nhận KTT',
    locationType: LocationType.ROOM,
    parentLocationId: null,
    active: true,
  },
  {
    id: 'LOC-KTT-RECV-SHELF',
    warehouseId: 'WH-KTT',
    code: 'KTT-KE-NHAP',
    name: 'Kệ Tiếp Nhận KTT',
    locationType: LocationType.SHELF,
    parentLocationId: 'LOC-KTT-RECV-ROOM',
    active: true,
  },
  {
    id: 'RECEIVING-BAY-KTT',
    warehouseId: 'WH-KTT',
    code: 'KTT-BAY-NHAP',
    name: 'Khu nhận hàng KTT',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-KTT-RECV-SHELF',
    qrCode: 'QR-WH-KTT-RECEIVING-BAY',
    active: true,
    isDefaultReceivingLocation: true,
  },
  // Standard 3-tier storage bin in WH-KTT for internal P3/P5 operations
  {
    id: 'LOC-KTT-R1',
    warehouseId: 'WH-KTT',
    code: 'KTT-PHONG-1',
    name: 'Phòng Lưu Trữ KTT 1',
    locationType: LocationType.ROOM,
    parentLocationId: null,
    active: true,
  },
  {
    id: 'LOC-KTT-R1-S1',
    warehouseId: 'WH-KTT',
    code: 'KTT-KE-1',
    name: 'Kệ KTT 1',
    locationType: LocationType.SHELF,
    parentLocationId: 'LOC-KTT-R1',
    active: true,
  },
  {
    id: 'LOC-KTT-R1-S1-B1',
    warehouseId: 'WH-KTT',
    code: 'KTT-O-1.1',
    name: 'Ô KTT 1.1',
    locationType: LocationType.BIN,
    parentLocationId: 'LOC-KTT-R1-S1',
    qrCode: 'QR-WH-KTT-R1-S1-B1',
    active: true,
  },
];

export function createInitialDomainDataset(): SharedDomainDataset {
  return {
    schemaVersion: DOMAIN_SCHEMA_VERSION,
    seededAt: DETERMINISTIC_SEED_TIMESTAMP,
    warehouses: INITIAL_WAREHOUSES.map((wh) => ({ ...wh })),
    locations: INITIAL_LOCATIONS.map((loc) => ({ ...loc })),
    skus: [],
    epcs: [],
    inventoryRecords: [],
    transferDocuments: [],
    receivingDocuments: [],
    stocktakeDocuments: [],
    disposalDocuments: [],
    packingLists: [],
    epcBatches: [],
    parentProducts: [],
    auditEvents: [],
    discrepancyEvents: [],
    notificationIntents: [],
    autoFixOperations: [],
    migrationDiagnostics: [],
  };
}
