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
  p1BulkDemoFixturesSeeded?: boolean;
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

// ============================================================================
// PHASE 08 REFINEMENT #06 (REQ-02) — HIGH-DENSITY P1 DEMO FIXTURES & SCENARIOS
// ============================================================================

function createBulkActiveEpcs(params: {
  prefix: string;
  warehouseId: string;
  locationsBySku: Record<string, string>;
  countsBySku: Array<{ skuId: string; count: number }>;
}): EPC[] {
  const list: EPC[] = [];
  let seq = 1;
  for (const entry of params.countsBySku) {
    for (let i = 0; i < entry.count; i += 1) {
      const padded = String(seq).padStart(3, '0');
      const code = `EPC-${params.prefix}-${padded}`;
      list.push({
        id: `EPC-ID-${params.prefix}-${padded}`,
        epcCode: code,
        skuId: entry.skuId,
        warehouseId: params.warehouseId,
        locationId: params.locationsBySku[entry.skuId] ?? null,
        lifecycleState: 'ACTIVE',
      });
      seq += 1;
    }
  }
  return list;
}

/**
 * Deterministic high-density EPC pool for realistic P1 bulk RFID scanning (15-30 EPCs/session).
 * Kept separate from P1_FIXTURE_EPCS so legacy unit tests remain 100% deterministic.
 */
export const P1_BULK_DEMO_EPCS: EPC[] = [
  // WH-A: +28 ACTIVE EPCs across 4 RFID SKUs (total 30 ACTIVE in WH-A with legacy EPC-0008, EPC-002)
  ...createBulkActiveEpcs({
    prefix: 'P1A',
    warehouseId: 'WH-A',
    locationsBySku: {
      'SKU-RFID-A': 'LOC-A-01',
      'SKU-RFID-B': 'LOC-A-01',
      'SKU-RFID-C': 'LOC-A-02',
      'SKU-RFID-D': 'LOC-A-02',
    },
    countsBySku: [
      { skuId: 'SKU-RFID-A', count: 8 },
      { skuId: 'SKU-RFID-B', count: 8 },
      { skuId: 'SKU-RFID-C', count: 6 },
      { skuId: 'SKU-RFID-D', count: 6 },
    ],
  }),
  // WH-A non-active edge cases for realistic mixed/invalid bulk scanning
  {
    id: 'EPC-ID-P1A-LOST-01',
    epcCode: 'EPC-P1A-LOST-01',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'LOST',
  },
  {
    id: 'EPC-ID-P1A-LOST-02',
    epcCode: 'EPC-P1A-LOST-02',
    skuId: 'SKU-RFID-C',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'LOST',
  },
  {
    id: 'EPC-ID-P1A-SOLD-01',
    epcCode: 'EPC-P1A-SOLD-01',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  {
    id: 'EPC-ID-P1A-SOLD-02',
    epcCode: 'EPC-P1A-SOLD-02',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  {
    id: 'EPC-ID-P1A-SOLD-03',
    epcCode: 'EPC-P1A-SOLD-03',
    skuId: 'SKU-RFID-D',
    warehouseId: 'WH-A',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  {
    id: 'EPC-ID-P1A-TRN-01',
    epcCode: 'EPC-P1A-TRN-01',
    skuId: 'SKU-RFID-B',
    warehouseId: null,
    locationId: null,
    lifecycleState: 'IN_TRANSIT',
    activeTransferId: 'TRF-EXT-BULK-01',
    lastKnownSourceWarehouseId: 'WH-A',
    intendedDestinationWarehouseId: 'WH-B',
  },
  {
    id: 'EPC-ID-P1A-TRN-02',
    epcCode: 'EPC-P1A-TRN-02',
    skuId: 'SKU-RFID-D',
    warehouseId: null,
    locationId: null,
    lifecycleState: 'IN_TRANSIT',
    activeTransferId: 'TRF-EXT-BULK-02',
    lastKnownSourceWarehouseId: 'WH-A',
    intendedDestinationWarehouseId: 'WH-KTT',
  },
  // WH-B: +20 ACTIVE EPCs across 4 RFID SKUs (also act as real wrong-warehouse auto-fix candidates for WH-A)
  ...createBulkActiveEpcs({
    prefix: 'P1B',
    warehouseId: 'WH-B',
    locationsBySku: {
      'SKU-RFID-A': 'LOC-B-01',
      'SKU-RFID-B': 'LOC-B-01',
      'SKU-RFID-C': 'LOC-B-02',
      'SKU-RFID-D': 'LOC-B-02',
    },
    countsBySku: [
      { skuId: 'SKU-RFID-A', count: 5 },
      { skuId: 'SKU-RFID-B', count: 5 },
      { skuId: 'SKU-RFID-C', count: 5 },
      { skuId: 'SKU-RFID-D', count: 5 },
    ],
  }),
  {
    id: 'EPC-ID-P1B-LOST-01',
    epcCode: 'EPC-P1B-LOST-01',
    skuId: 'SKU-RFID-A',
    warehouseId: 'WH-B',
    locationId: null,
    lifecycleState: 'LOST',
  },
  {
    id: 'EPC-ID-P1B-SOLD-01',
    epcCode: 'EPC-P1B-SOLD-01',
    skuId: 'SKU-RFID-C',
    warehouseId: 'WH-B',
    locationId: null,
    lifecycleState: 'SOLD',
  },
  // WH-KTT: +16 ACTIVE EPCs across 4 RFID SKUs
  ...createBulkActiveEpcs({
    prefix: 'P1K',
    warehouseId: 'WH-KTT',
    locationsBySku: {
      'SKU-RFID-A': 'LOC-KTT-R1-S1-B1',
      'SKU-RFID-B': 'LOC-KTT-R1-S1-B1',
      'SKU-RFID-C': 'LOC-KTT-R1-S1-B1',
      'SKU-RFID-D': 'LOC-KTT-R1-S1-B1',
    },
    countsBySku: [
      { skuId: 'SKU-RFID-A', count: 4 },
      { skuId: 'SKU-RFID-B', count: 4 },
      { skuId: 'SKU-RFID-C', count: 4 },
      { skuId: 'SKU-RFID-D', count: 4 },
    ],
  }),
  {
    id: 'EPC-ID-P1K-LOST-01',
    epcCode: 'EPC-P1K-LOST-01',
    skuId: 'SKU-RFID-D',
    warehouseId: 'WH-KTT',
    locationId: null,
    lifecycleState: 'LOST',
  },
  {
    id: 'EPC-ID-P1K-SOLD-01',
    epcCode: 'EPC-P1K-SOLD-01',
    skuId: 'SKU-RFID-B',
    warehouseId: 'WH-KTT',
    locationId: null,
    lifecycleState: 'SOLD',
  },
];

/**
 * Idempotently seeds high-density P1 demo EPCs and coherent ACTIVE_RFID inventory deltas
 * ONCE per storage lifecycle without ever resetting localStorage or touching existing documents.
 */
export function ensureP1BulkDemoFixturesSeeded(
  repository: MockDomainRepository
): { seededNow: boolean; insertedEpcCount: number; skippedReason?: string } {
  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) {
    return {
      seededNow: false,
      insertedEpcCount: 0,
      skippedReason: 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY',
    };
  }

  const current = repository.getSnapshot() as P1SeededDataset;
  if (current.p1BulkDemoFixturesSeeded) {
    return { seededNow: false, insertedEpcCount: 0 };
  }

  let insertedEpcCount = 0;

  const result = repository.commitDomainUpdateWithResult(
    (draft) => {
      const typedDraft = draft as P1SeededDataset;
      if (typedDraft.p1BulkDemoFixturesSeeded) {
        return typedDraft;
      }

      const existingSkuIds = new Set(typedDraft.skus.map((s) => s.id));
      for (const sku of P1_FIXTURE_SKUS) {
        if (!existingSkuIds.has(sku.id)) {
          typedDraft.skus.push({ ...sku });
        }
      }

      const existingEpcIds = new Set(typedDraft.epcs.map((e) => e.id));
      const existingEpcCodes = new Set(
        typedDraft.epcs.map((e) => e.epcCode.trim().toUpperCase())
      );
      const activeInventoryDeltaByKey = new Map<
        string,
        { warehouseId: string; locationId: string | null; skuId: string; delta: number }
      >();

      for (const epc of P1_BULK_DEMO_EPCS) {
        const normalizedCode = epc.epcCode.trim().toUpperCase();
        if (existingEpcIds.has(epc.id) || existingEpcCodes.has(normalizedCode)) {
          continue;
        }
        typedDraft.epcs.push({ ...epc });
        existingEpcIds.add(epc.id);
        existingEpcCodes.add(normalizedCode);
        insertedEpcCount += 1;

        if (epc.lifecycleState === 'ACTIVE' && epc.warehouseId) {
          const key = `${epc.warehouseId}::${epc.locationId ?? ''}::${epc.skuId}`;
          const prev = activeInventoryDeltaByKey.get(key);
          if (prev) {
            prev.delta += 1;
          } else {
            activeInventoryDeltaByKey.set(key, {
              warehouseId: epc.warehouseId,
              locationId: epc.locationId ?? null,
              skuId: epc.skuId,
              delta: 1,
            });
          }
        }
      }

      for (const [, entry] of activeInventoryDeltaByKey) {
        const existingRecord = typedDraft.inventoryRecords.find(
          (r) =>
            r.warehouseId === entry.warehouseId &&
            (r.locationId ?? null) === entry.locationId &&
            r.skuId === entry.skuId &&
            r.inventoryType === InventoryType.ACTIVE_RFID
        );
        if (existingRecord) {
          existingRecord.quantity += entry.delta;
        } else {
          typedDraft.inventoryRecords.push({
            warehouseId: entry.warehouseId,
            locationId: entry.locationId ?? undefined,
            skuId: entry.skuId,
            inventoryType: InventoryType.ACTIVE_RFID,
            quantity: entry.delta,
          });
        }
      }

      typedDraft.p1BulkDemoFixturesSeeded = true;
      return typedDraft;
    },
    { requireDurablePersistence: true }
  );

  return {
    seededNow: result.committed,
    insertedEpcCount: result.committed ? insertedEpcCount : 0,
  };
}

export interface P1RealisticScanScenarioDefinition {
  id: string;
  label: string;
  /** Raw EPC codes streamed during the first active wave */
  initialBurst: string[];
  /** Additional raw EPC codes streamed seamlessly when scanning continues or resumes */
  resumeBurst: string[];
}

function dedupeOrderedCodes(codes: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const code of codes) {
    const key = code.trim().toUpperCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(code);
  }
  return out;
}

function splitBurst(codes: string[], initialRatio = 0.68): {
  initialBurst: string[];
  resumeBurst: string[];
} {
  if (codes.length <= 4) {
    return { initialBurst: codes, resumeBurst: [] };
  }
  const splitIdx = Math.max(
    1,
    Math.min(codes.length - 1, Math.round(codes.length * initialRatio))
  );
  return {
    initialBurst: codes.slice(0, splitIdx),
    resumeBurst: codes.slice(splitIdx),
  };
}

/**
 * Builds diverse high-density P1 RFID scan scenarios (~15-30 unique EPCs per session
 * when dataset allows) from real repository EPCs without mutating inventory or requiring
 * any manual scenario selector.
 */
export function buildP1RealisticScanScenarios(
  dataset: SharedDomainDataset,
  sourceWarehouseId: string,
  existingDraftEpcCodes: string[] = []
): P1RealisticScanScenarioDefinition[] {
  const existingSet = new Set(
    existingDraftEpcCodes.map((c) => c.trim().toUpperCase())
  );

  const allActiveInSource = dataset.epcs.filter(
    (e) => e.lifecycleState === 'ACTIVE' && e.warehouseId === sourceWarehouseId
  );
  const freshActiveInSource = allActiveInSource.filter(
    (e) => !existingSet.has(e.epcCode.trim().toUpperCase())
  );
  const freshActiveSet = new Set(
    freshActiveInSource.map((e) => e.epcCode.trim().toUpperCase())
  );
  // Always prioritize unrecorded ACTIVE EPCs first so 2nd+ Global Scan accumulates fresh valid EPCs
  const activePool =
    freshActiveInSource.length > 0
      ? [
          ...freshActiveInSource,
          ...allActiveInSource.filter(
            (e) => !freshActiveSet.has(e.epcCode.trim().toUpperCase())
          ),
        ]
      : allActiveInSource;

  // Group source ACTIVE EPCs by SKU for balanced multi-SKU round-robin interleaving
  const bySku = new Map<string, EPC[]>();
  for (const epc of activePool) {
    const bucket = bySku.get(epc.skuId) ?? [];
    bucket.push(epc);
    bySku.set(epc.skuId, bucket);
  }
  const skuBuckets = Array.from(bySku.values());
  const roundRobinActiveCodes: string[] = [];
  let maxBucketLen = 0;
  for (const b of skuBuckets) {
    if (b.length > maxBucketLen) maxBucketLen = b.length;
  }
  for (let i = 0; i < maxBucketLen; i += 1) {
    for (const bucket of skuBuckets) {
      if (i < bucket.length) {
        roundRobinActiveCodes.push(bucket[i].epcCode);
      }
    }
  }

  const prioritizeUnrecorded = (codes: string[]): string[] => {
    const fresh = codes.filter((c) => !existingSet.has(c.trim().toUpperCase()));
    const seen = codes.filter((c) => existingSet.has(c.trim().toUpperCase()));
    return [...fresh, ...seen];
  };

  const wrongWarehouseActiveCodes = prioritizeUnrecorded(
    dataset.epcs
      .filter(
        (e) =>
          e.lifecycleState === 'ACTIVE' &&
          e.warehouseId !== null &&
          e.warehouseId !== sourceWarehouseId
      )
      .map((e) => e.epcCode)
  );

  const lostCodes = prioritizeUnrecorded(
    dataset.epcs
      .filter((e) => e.lifecycleState === 'LOST')
      .map((e) => e.epcCode)
  );

  const soldCodes = prioritizeUnrecorded(
    dataset.epcs
      .filter((e) => e.lifecycleState === 'SOLD')
      .map((e) => e.epcCode)
  );

  const inTransitCodes = prioritizeUnrecorded(
    dataset.epcs
      .filter((e) => e.lifecycleState === 'IN_TRANSIT')
      .map((e) => e.epcCode)
  );

  const baseUnknownCandidates: string[] = [];
  for (let idx = 401; idx <= 440; idx += 1) {
    baseUnknownCandidates.push(`EPC-P1-UNKNOWN-${idx}`);
  }
  const unknownCodes = prioritizeUnrecorded(baseUnknownCandidates);

  // 1. All-Valid Multi-SKU Batch (18-24 EPCs)
  const allValidCodes = dedupeOrderedCodes(roundRobinActiveCodes.slice(0, 22));
  const allValidSplit = splitBurst(allValidCodes, 0.7);

  // 2. Mixed Standard Batch: valid + auto-fix wrong warehouse + lost recovery + sold + in-transit + unknown (~22 EPCs)
  const mixedStandardCodes = dedupeOrderedCodes([
    ...roundRobinActiveCodes.slice(0, 13),
    ...wrongWarehouseActiveCodes.slice(0, 2),
    ...lostCodes.slice(0, 2),
    ...soldCodes.slice(0, 2),
    ...inTransitCodes.slice(0, 1),
    ...unknownCodes.slice(0, 2),
  ]);
  const mixedStandardSplit = splitBurst(mixedStandardCodes, 0.68);

  // 3. Mixed Same-SKU Heavy Batch (~18 EPCs concentrated on top 2 SKUs + same-SKU invalid EPCs)
  const topSkuBuckets = [...skuBuckets].sort((a, b) => b.length - a.length);
  const focusedValid = topSkuBuckets
    .slice(0, 2)
    .flatMap((bucket) => bucket.slice(0, 7).map((e) => e.epcCode));
  const focusedSkuIds = new Set(
    topSkuBuckets.slice(0, 2).map((b) => b[0]?.skuId).filter(Boolean)
  );
  const sameSkuInvalid = dataset.epcs
    .filter(
      (e) =>
        (e.lifecycleState === 'SOLD' || e.lifecycleState === 'IN_TRANSIT') &&
        focusedSkuIds.has(e.skuId)
    )
    .map((e) => e.epcCode);
  const mixedSameSkuCodes = dedupeOrderedCodes([
    ...focusedValid,
    ...sameSkuInvalid.slice(0, 3),
    ...unknownCodes.slice(2, 4),
    ...roundRobinActiveCodes.slice(0, 4),
  ]).slice(0, 20);
  const mixedSameSkuSplit = splitBurst(mixedSameSkuCodes, 0.65);

  // 4. Heavy Warehouse Batch (25-30 EPCs)
  const heavyBatchCodes = dedupeOrderedCodes([
    ...roundRobinActiveCodes.slice(0, 24),
    ...wrongWarehouseActiveCodes.slice(2, 4),
    ...lostCodes.slice(0, 1),
    ...soldCodes.slice(0, 2),
    ...unknownCodes.slice(4, 5),
  ]).slice(0, 30);
  const heavyBatchSplit = splitBurst(heavyBatchCodes, 0.67);

  // 5. Duplicate Reads + Auto-Fix / Recovery Batch (~18 unique EPCs + realistic duplicate RFID reads)
  const dupBaseCodes = dedupeOrderedCodes([
    ...roundRobinActiveCodes.slice(0, 11),
    ...wrongWarehouseActiveCodes.slice(0, 3),
    ...lostCodes.slice(0, 2),
    ...soldCodes.slice(0, 2),
  ]);
  const dupSplit = splitBurst(dupBaseCodes, 0.68);
  const dupInitialWithRepeats = [
    ...dupSplit.initialBurst.slice(0, 4),
    ...(dupSplit.initialBurst[0] ? [dupSplit.initialBurst[0]] : []),
    ...dupSplit.initialBurst.slice(4, 8),
    ...(dupSplit.initialBurst[2] ? [dupSplit.initialBurst[2]] : []),
    ...dupSplit.initialBurst.slice(8),
  ];
  const dupResumeWithRepeats = [
    ...(dupSplit.initialBurst[1] ? [dupSplit.initialBurst[1]] : []),
    ...dupSplit.resumeBurst,
  ];

  // 6. All-Invalid Review Batch (15 unique invalid EPCs to validate non-blocking all-invalid recording flow)
  const allInvalidCodes = dedupeOrderedCodes([
    ...soldCodes.slice(0, 4),
    ...inTransitCodes.slice(0, 3),
    ...unknownCodes,
  ]).slice(0, 15);
  const allInvalidSplit = splitBurst(allInvalidCodes, 0.67);

  const candidates: P1RealisticScanScenarioDefinition[] = [
    {
      id: 'P1_DENSE_MIXED_STANDARD',
      label: 'Hỗn hợp thực tế (Hợp lệ + Auto-fix + Mất + Lỗi)',
      initialBurst: mixedStandardSplit.initialBurst,
      resumeBurst: mixedStandardSplit.resumeBurst,
    },
    {
      id: 'P1_DENSE_ALL_VALID',
      label: 'Quét lô hợp lệ đa SKU',
      initialBurst: allValidSplit.initialBurst,
      resumeBurst: allValidSplit.resumeBurst,
    },
    {
      id: 'P1_DENSE_HEAVY_BATCH',
      label: 'Quét lô lớn kho đi',
      initialBurst: heavyBatchSplit.initialBurst,
      resumeBurst: heavyBatchSplit.resumeBurst,
    },
    {
      id: 'P1_DENSE_MIXED_SAME_SKU',
      label: 'Hỗn hợp cùng SKU mật độ cao',
      initialBurst: mixedSameSkuSplit.initialBurst,
      resumeBurst: mixedSameSkuSplit.resumeBurst,
    },
    {
      id: 'P1_DENSE_DUPLICATE_AND_AUTOFIX',
      label: 'Quét trùng lặp kèm Auto-fix & Khôi phục',
      initialBurst: dupInitialWithRepeats,
      resumeBurst: dupResumeWithRepeats,
    },
    {
      id: 'P1_DENSE_ALL_INVALID_REVIEW',
      label: 'Lô EPC cần kiểm tra lỗi',
      initialBurst: allInvalidSplit.initialBurst,
      resumeBurst: allInvalidSplit.resumeBurst,
    },
  ];

  return candidates.filter(
    (sc) => sc.initialBurst.length > 0 || sc.resumeBurst.length > 0
  );
}

