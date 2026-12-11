import { InventoryType } from '../../../domain/models/inventoryAccounting';
import {
  EPC,
  InventoryRecord,
  SharedDomainDataset,
  SKU,
  TrackingMode,
} from '../../../domain/models/types';
import { MockDomainRepository } from '../../../services/repositories/mockRepository';

export const DEFAULT_P1_ACTOR = {
  id: 'USR-001',
  name: 'Nguyễn Văn A',
} as const;

export enum P1ScanScenarioId {
  P1_MIXED_SCAN_DEMO = 'P1_MIXED_SCAN_DEMO',
  P1_ALL_VALID = 'P1_ALL_VALID',
  P1_DUPLICATE_SCAN = 'P1_DUPLICATE_SCAN',
  P1_ALL_INVALID = 'P1_ALL_INVALID',
  P1_MIXED_SAME_SKU = 'P1_MIXED_SAME_SKU',
  P1_UNKNOWN_EPC = 'P1_UNKNOWN_EPC',
  P1_ALREADY_IN_TRANSIT = 'P1_ALREADY_IN_TRANSIT',
  P1_LOST_FOUND = 'P1_LOST_FOUND',
  P1_WRONG_WAREHOUSE = 'P1_WRONG_WAREHOUSE',
}

export interface P1ScanScenarioDefinition {
  id: P1ScanScenarioId;
  label: string;
  description: string;
  /** EPC codes injected on first "Bắt đầu Quét" burst */
  initialBurst: string[];
  /** EPC codes injected when user clicks "Tiếp tục Quét" after pausing */
  resumeBurst: string[];
}

export const P1_SCAN_SCENARIOS: Record<P1ScanScenarioId, P1ScanScenarioDefinition> = {
  [P1ScanScenarioId.P1_MIXED_SCAN_DEMO]: {
    id: P1ScanScenarioId.P1_MIXED_SCAN_DEMO,
    label: 'Mặc định (Hợp lệ + Sai kho + Mất + Lỗi)',
    description: 'Đợt 1: EPC-0008, EPC-002, EPC-004, EPC-003 (4 EPC). Tiếp tục: EPC-005 (5 EPC).',
    initialBurst: ['EPC-0008', 'EPC-002', 'EPC-004', 'EPC-003'],
    resumeBurst: ['EPC-005'],
  },
  [P1ScanScenarioId.P1_ALL_VALID]: {
    id: P1ScanScenarioId.P1_ALL_VALID,
    label: 'Tất cả hợp lệ',
    description: 'Quét các EPC hợp lệ chuẩn tại Kho A.',
    initialBurst: ['EPC-0008', 'EPC-002'],
    resumeBurst: [],
  },
  [P1ScanScenarioId.P1_DUPLICATE_SCAN]: {
    id: P1ScanScenarioId.P1_DUPLICATE_SCAN,
    label: 'Quét trùng EPC',
    description: 'EPC-0008 và EPC-002 lặp nhiều lần để kiểm chứng khử trùng.',
    initialBurst: ['EPC-0008', 'EPC-0008', 'EPC-002', 'EPC-0008'],
    resumeBurst: ['EPC-002'],
  },
  [P1ScanScenarioId.P1_ALL_INVALID]: {
    id: P1ScanScenarioId.P1_ALL_INVALID,
    label: 'Tất cả lỗi',
    description: 'Chỉ quét EPC đã bán và EPC không tồn tại.',
    initialBurst: ['EPC-003', 'EPC-UNKNOWN-999'],
    resumeBurst: [],
  },
  [P1ScanScenarioId.P1_MIXED_SAME_SKU]: {
    id: P1ScanScenarioId.P1_MIXED_SAME_SKU,
    label: 'Hỗn hợp cùng SKU',
    description: 'SKU-RFID-A có cả EPC hợp lệ (EPC-0008, EPC-002) và EPC lỗi (EPC-009).',
    initialBurst: ['EPC-0008', 'EPC-002', 'EPC-009'],
    resumeBurst: [],
  },
  [P1ScanScenarioId.P1_UNKNOWN_EPC]: {
    id: P1ScanScenarioId.P1_UNKNOWN_EPC,
    label: 'EPC không tồn tại',
    description: 'Quét EPC chưa có trong danh mục hệ thống.',
    initialBurst: ['EPC-UNKNOWN-404'],
    resumeBurst: [],
  },
  [P1ScanScenarioId.P1_ALREADY_IN_TRANSIT]: {
    id: P1ScanScenarioId.P1_ALREADY_IN_TRANSIT,
    label: 'EPC đang vận chuyển',
    description: 'Quét EPC đã thuộc phiếu chuyển đang đi khác.',
    initialBurst: ['EPC-010'],
    resumeBurst: [],
  },
  [P1ScanScenarioId.P1_LOST_FOUND]: {
    id: P1ScanScenarioId.P1_LOST_FOUND,
    label: 'Tìm thấy EPC mất',
    description: 'Quét EPC-005 ở trạng thái Mất -> tự động đánh dấu Đã tìm thấy.',
    initialBurst: ['EPC-005'],
    resumeBurst: [],
  },
  [P1ScanScenarioId.P1_WRONG_WAREHOUSE]: {
    id: P1ScanScenarioId.P1_WRONG_WAREHOUSE,
    label: 'Auto-fix sai kho',
    description: 'Quét EPC-004 đang Active tại Kho B để kiểm chứng Auto-fix sai kho.',
    initialBurst: ['EPC-004'],
    resumeBurst: [],
  },
};

/**
 * Deterministic P1 Master SKUs (RFID & Canonical NON_RFID with demo unit valuations).
 */
export const P1_FIXTURE_SKUS: SKU[] = [
  {
    id: 'SKU-RFID-A',
    code: 'SKU-RFID-A',
    name: 'Gọng nhựa ABC',
    trackingMode: TrackingMode.RFID,
    unitValue: 850000,
  },
  {
    id: 'SKU-RFID-B',
    code: 'SKU-RFID-B',
    name: 'Gọng kính Celine',
    trackingMode: TrackingMode.RFID,
    unitValue: 3200000,
  },
  {
    id: 'SKU-RFID-C',
    code: 'SKU-RFID-C',
    name: 'Gọng kính GHI',
    trackingMode: TrackingMode.RFID,
    unitValue: 1150000,
  },
  {
    id: 'SKU-RFID-D',
    code: 'SKU-RFID-D',
    name: 'Gọng kính Umbala',
    trackingMode: TrackingMode.RFID,
    unitValue: 1450000,
  },
  {
    id: 'SKU-001',
    code: 'SKU-001',
    name: 'Laptop Dell Inspiron 15',
    trackingMode: TrackingMode.NON_RFID,
    unitValue: 15500000,
  },
  {
    id: 'SKU-002',
    code: 'SKU-002',
    name: 'Chuột Logitech MX Master 3',
    trackingMode: TrackingMode.NON_RFID,
    unitValue: 2350000,
  },
  {
    id: 'SKU-003',
    code: 'SKU-003',
    name: 'Bàn phím cơ Keychron K2',
    trackingMode: TrackingMode.NON_RFID,
    unitValue: 2100000,
  },
  {
    id: 'SKU-004',
    code: 'SKU-004',
    name: 'Tai nghe Sony WH-1000XM4',
    trackingMode: TrackingMode.NON_RFID,
    unitValue: 6490000,
  },
];

/**
 * Deterministic P1 Master EPCs aligned with Figma source examples plus
 * fixture EPCs for mixed-same-SKU and already-in-transit test scenarios.
 */
export const P1_FIXTURE_EPCS: EPC[] = [
  {
    id: 'EPC-ID-0008',
    epcCode: 'EPC-0008',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-A',
    locationId: 'LOC-A-01',
    lifecycleState: 'ACTIVE',
  },
  {
    id: 'EPC-ID-002',
    epcCode: 'EPC-002',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-A',
    locationId: 'LOC-A-01',
    lifecycleState: 'ACTIVE',
  },
  {
    id: 'EPC-ID-004',
    epcCode: 'EPC-004',
    skuId: 'SKU-RFID-C',
    warehouseId: 'WH-B',
    locationId: 'LOC-B-01',
    lifecycleState: 'ACTIVE',
  },
  {
    id: 'EPC-ID-005',
    epcCode: 'EPC-005',
    skuId: 'SKU-RFID-D',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'LOST',
  },
  {
    id: 'EPC-ID-003',
    epcCode: 'EPC-003',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  // Mixed-same-SKU scenario fixture: SOLD EPC belonging to SKU-RFID-A
  {
    id: 'EPC-ID-009',
    epcCode: 'EPC-009',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  // Already-in-transit scenario fixture
  {
    id: 'EPC-ID-010',
    epcCode: 'EPC-010',
    skuId: 'SKU-RFID-C',
    warehouseId: null,
    locationId: null,
    lifecycleState: 'IN_TRANSIT',
    activeTransferId: 'TRF-EXT-EXISTING',
    lastKnownSourceWarehouseId: 'WH-A',
    intendedDestinationWarehouseId: 'WH-B',
  },
  // Standard active EPC in Kho B so switching to Kho B can also demo outbound RFID
  {
    id: 'EPC-ID-B01',
    epcCode: 'EPC-B001',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-B',
    locationId: 'LOC-B-01',
    lifecycleState: 'ACTIVE',
  },
];

/**
 * Coherent Aggregate Inventory Records:
 * - RFID SKUs mirror exact ACTIVE EPC count per warehouse (WH-A SKU-RFID-A = 2; WH-B SKU-RFID-C = 1, SKU-RFID-A = 1).
 *   LOST (EPC-005), SOLD (EPC-003, EPC-009), and IN_TRANSIT (EPC-010) are NOT counted in available stock.
 * - NON_RFID SKUs match canonical source stocks (SKU-001 = 50, SKU-002 = 150, SKU-003 = 80, SKU-004 = 45 in Kho A).
 */
export const P1_FIXTURE_INVENTORY: InventoryRecord[] = [
  // RFID active balances
  {
    warehouseId: 'WH-A',
    locationId: 'LOC-A-01',
    skuId: 'SKU-RFID-A',
    inventoryType: InventoryType.ACTIVE_RFID,
    quantity: 2,
  },
  {
    warehouseId: 'WH-B',
    locationId: 'LOC-B-01',
    skuId: 'SKU-RFID-C',
    inventoryType: InventoryType.ACTIVE_RFID,
    quantity: 1,
  },
  {
    warehouseId: 'WH-B',
    locationId: 'LOC-B-01',
    skuId: 'SKU-RFID-A',
    inventoryType: InventoryType.ACTIVE_RFID,
    quantity: 1,
  },
  // NON_RFID balances in Kho A (canonical fixtures)
  {
    warehouseId: 'WH-A',
    locationId: 'LOC-A-01',
    skuId: 'SKU-001',
    inventoryType: InventoryType.ACTIVE_NON_RFID,
    quantity: 50,
  },
  {
    warehouseId: 'WH-A',
    locationId: 'LOC-A-01',
    skuId: 'SKU-002',
    inventoryType: InventoryType.ACTIVE_NON_RFID,
    quantity: 150,
  },
  {
    warehouseId: 'WH-A',
    locationId: 'LOC-A-02',
    skuId: 'SKU-003',
    inventoryType: InventoryType.ACTIVE_NON_RFID,
    quantity: 80,
  },
  {
    warehouseId: 'WH-A',
    locationId: 'LOC-A-02',
    skuId: 'SKU-004',
    inventoryType: InventoryType.ACTIVE_NON_RFID,
    quantity: 45,
  },
  // NON_RFID balances in Kho B (allows Kho B outbound demos)
  {
    warehouseId: 'WH-B',
    locationId: 'LOC-B-01',
    skuId: 'SKU-001',
    inventoryType: InventoryType.ACTIVE_NON_RFID,
    quantity: 20,
  },
  {
    warehouseId: 'WH-B',
    locationId: 'LOC-B-01',
    skuId: 'SKU-002',
    inventoryType: InventoryType.ACTIVE_NON_RFID,
    quantity: 40,
  },
  {
    warehouseId: 'WH-B',
    locationId: 'LOC-B-02',
    skuId: 'SKU-003',
    inventoryType: InventoryType.ACTIVE_NON_RFID,
    quantity: 25,
  },
  {
    warehouseId: 'WH-B',
    locationId: 'LOC-B-02',
    skuId: 'SKU-004',
    inventoryType: InventoryType.ACTIVE_NON_RFID,
    quantity: 15,
  },
];

type P1SeededDataset = SharedDomainDataset & {
  p1MasterFixturesSeeded?: boolean;
};

/**
 * Idempotently seeds P1 master fixtures (SKUs, EPCs, Inventory) into the shared repository
 * ONCE per storage lifecycle without ever creating demo transfer documents or resetting
 * completed stock deductions on subsequent navigations/reloads.
 */
export function ensureP1MasterFixturesSeeded(
  repository: MockDomainRepository
): { seededNow: boolean; skippedReason?: string } {
  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      seededNow: false,
      skippedReason: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
    };
  }

  const current = repository.getSnapshot() as P1SeededDataset;
  if (current.p1MasterFixturesSeeded) {
    return { seededNow: false };
  }

  const result = repository.commitDomainUpdateWithResult((draft) => {
    const typedDraft = draft as P1SeededDataset;
    if (typedDraft.p1MasterFixturesSeeded) {
      return typedDraft;
    }

    const existingSkuIds = new Set(typedDraft.skus.map((s) => s.id));
    for (const sku of P1_FIXTURE_SKUS) {
      if (!existingSkuIds.has(sku.id)) {
        typedDraft.skus.push({ ...sku });
      }
    }

    const existingEpcIds = new Set(typedDraft.epcs.map((e) => e.id));
    for (const epc of P1_FIXTURE_EPCS) {
      if (!existingEpcIds.has(epc.id)) {
        typedDraft.epcs.push({ ...epc });
      }
    }

    const existingInvKeys = new Set(
      typedDraft.inventoryRecords.map(
        (r) => `${r.warehouseId}::${r.locationId ?? ''}::${r.skuId}`
      )
    );
    for (const inv of P1_FIXTURE_INVENTORY) {
      const key = `${inv.warehouseId}::${inv.locationId ?? ''}::${inv.skuId}`;
      if (!existingInvKeys.has(key)) {
        typedDraft.inventoryRecords.push({ ...inv });
      }
    }

    typedDraft.p1MasterFixturesSeeded = true;
    return typedDraft;
  }, { requireDurablePersistence: true });

  return { seededNow: result.committed };
}
