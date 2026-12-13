/**
 * Phase 06 & Phase 07 R2.0 — P10: Non-Destructive Deterministic Packing List Fixtures,
 * Parent/Child SKU & WH-KTT Return Re-tagging Demo Data, & Controlled Scan Scenarios.
 *
 * Guarantees:
 * - One-time, idempotent seeding into SharedDomainDataset (never overwrites user edits/receipts).
 * - Preserves canonical PL-001, PL-002, PL-003 (WH-A) and PL-004 (WH-B) baseline totals 100%.
 * - Adds coherent Phase 07 R2.0 fixtures:
 *   - Parent Products (`PARENT-A` with 1 RFID + 1 Non-RFID child, `PARENT-B` with 1 RFID child,
 *     `PARENT-C` with 1 Non-RFID child) + `DISCONTINUED` & `DEACTIVATED` demo SKUs.
 *   - `PL-005` (`RETURN_RETAGGING` Packing List in `WH-KTT` with valid `returnAllocations`
 *     backed by `TEMP_CENTRAL` inventory in `WH-KTT` and `BATCH-P10-READY-KTT` unbound tags).
 *   - `PL-006-CLOSED`, `PL-007-CANCELLED`, `PL-008-DRAFT` (Web non-operational PL states hidden
 *     from Mobile operational Packing List screens).
 *   - Seeded `RETURN_TRANSFER` (`WH-A -> WH-KTT`) for central return workflow inspection.
 * - Uses `{ requireDurablePersistence: true }` so seeding never mutates memory on failed storage.
 */

import {
  BatchCompletionRecord,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  ExpectedEpcMembership,
  isEpcBatchDocument,
} from '../../../domain/models/epcBatch';
import { InventoryType } from '../../../domain/models/inventoryAccounting';
import {
  isPackingListDocument,
  PackingListDocument,
  PackingListStatus,
  SupplierReceivingType,
} from '../../../domain/models/packingReceiving';
import { ParentProduct } from '../../../domain/models/parentProduct';
import {
  isTransferDocument,
  P2EpcValidationOutcome,
  TransferDocument,
  TransferGoodsType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../../../domain/models/transfer';
import { ScanValidationOutcome } from '../../../services/scanner/scannerContracts';
import {
  InventoryRecord,
  SharedDomainDataset,
  SKU,
  TrackingMode,
} from '../../../domain/models/types';
import { MockDomainRepository } from '../../../services/repositories/mockRepository';
import { ensureP8BatchFixturesSeeded } from '../../epc-batch/services/batchFixtureProvider';
import { ensureP3FixturesSeeded } from '../../location-transfer/services/locationFixtureProvider';
import { ensureP1MasterFixturesSeeded } from '../../transfer-out/services/transferFixtureProvider';

export const P10_DEFAULT_ACTOR = {
  id: 'OP-MOBILE-01',
  name: 'Nhân viên kho (Mobile)',
} as const;

export const PHASE07_DEMO_PARENT_PRODUCTS: ParentProduct[] = [
  {
    parentProductId: 'PARENT-A',
    parentProductCode: 'PP-HMK-CLASSIC-01',
    name: 'Gọng Kính HMK Classic Titanium',
    productCategory: 'Gọng kính',
    brand: 'HMK Eyewear',
    status: 'ACTIVE',
  },
  {
    parentProductId: 'PARENT-B',
    parentProductCode: 'PP-HMK-POLAR-02',
    name: 'Kính Mát HMK Polarized UV400',
    productCategory: 'Kính mát',
    brand: 'HMK Eyewear',
    status: 'ACTIVE',
  },
  {
    parentProductId: 'PARENT-C',
    parentProductCode: 'PP-HMK-CASE-03',
    name: 'Hộp Kính Da Cao Cấp HMK',
    productCategory: 'Phụ kiện',
    brand: 'HMK Accessories',
    status: 'ACTIVE',
  },
];

export const PHASE07_DEMO_CHILD_AND_STATUS_SKUS: SKU[] = [
  // Parent A: 2 Child SKUs (1 RFID + 1 Non-RFID)
  {
    id: 'SKU-CHA-A-RFID',
    code: 'SKU-CHA-A-RFID',
    name: 'Gọng Kính HMK Classic Titanium (Bản RFID)',
    trackingMode: TrackingMode.RFID,
    rfidRequired: true,
    parentProductId: 'PARENT-A',
    skuStatus: 'ACTIVE',
    unitValue: 1250000,
    unitCost: 1250000,
  },
  {
    id: 'SKU-CHA-A-NONRFID',
    code: 'SKU-CHA-A-NONRFID',
    name: 'Gọng Kính HMK Classic Titanium (Bản Thường)',
    trackingMode: TrackingMode.NON_RFID,
    rfidRequired: false,
    parentProductId: 'PARENT-A',
    skuStatus: 'ACTIVE',
    unitValue: 950000,
    unitCost: 950000,
    weightedAverageCost: 950000,
  },
  // Parent B: 1 RFID Child SKU
  {
    id: 'SKU-CHA-B-RFID',
    code: 'SKU-CHA-B-RFID',
    name: 'Kính Mát HMK Polarized UV400 (RFID)',
    trackingMode: TrackingMode.RFID,
    rfidRequired: true,
    parentProductId: 'PARENT-B',
    skuStatus: 'ACTIVE',
    unitValue: 1680000,
    unitCost: 1680000,
  },
  // Parent C: 1 Non-RFID Child SKU
  {
    id: 'SKU-CHA-C-NONRFID',
    code: 'SKU-CHA-C-NONRFID',
    name: 'Hộp Kính Da Cao Cấp HMK (Non-RFID)',
    trackingMode: TrackingMode.NON_RFID,
    rfidRequired: false,
    parentProductId: 'PARENT-C',
    skuStatus: 'ACTIVE',
    unitValue: 180000,
    unitCost: 180000,
    weightedAverageCost: 180000,
  },
  // DISCONTINUED SKU (operational for existing stock movement/return/stocktake/disposal)
  {
    id: 'SKU-DISC-01',
    code: 'SKU-DISC-01',
    name: 'Khăn Lau Kính Microfiber Mẫu Cũ (Ngừng nhập mới)',
    trackingMode: TrackingMode.NON_RFID,
    rfidRequired: false,
    skuStatus: 'DISCONTINUED',
    unitValue: 45000,
    unitCost: 45000,
    weightedAverageCost: 45000,
  },
  // DEACTIVATED SKUs (hidden/blocked from new operational selection & receiving)
  {
    id: 'SKU-DEACT-RFID',
    code: 'SKU-DEACT-RFID',
    name: 'Gọng Kính Mẫu Thử Nghiệm 2024 (Ngừng hoạt động)',
    trackingMode: TrackingMode.RFID,
    rfidRequired: true,
    skuStatus: 'DEACTIVATED',
    unitValue: 500000,
    unitCost: 500000,
  },
  {
    id: 'SKU-DEACT-NONRFID',
    code: 'SKU-DEACT-NONRFID',
    name: 'Dây Đeo Kính Mẫu Cũ 2024 (Ngừng hoạt động)',
    trackingMode: TrackingMode.NON_RFID,
    rfidRequired: false,
    skuStatus: 'DEACTIVATED',
    unitValue: 30000,
    unitCost: 30000,
    weightedAverageCost: 30000,
  },
];

export const PHASE07_KTT_DEMO_INVENTORY: InventoryRecord[] = [
  // WH-KTT TEMP_CENTRAL pool backing PL-005 RETURN_RETAGGING (exact provenance per source transfer)
  {
    warehouseId: 'WH-KTT',
    skuId: 'SKU-RFID-A',
    inventoryType: InventoryType.TEMP_CENTRAL,
    quantity: 4,
    sourceReferenceId: 'TRF-RET-SEED-KTT-RFID-01',
  },
  {
    warehouseId: 'WH-KTT',
    skuId: 'SKU-001',
    inventoryType: InventoryType.TEMP_CENTRAL,
    quantity: 5,
    sourceReferenceId: 'TRF-RET-SEED-KTT-01',
  },
  {
    warehouseId: 'WH-KTT',
    skuId: 'SKU-CHA-A-RFID',
    inventoryType: InventoryType.TEMP_CENTRAL,
    quantity: 3,
    sourceReferenceId: 'TRF-RET-SEED-KTT-RFID-01',
  },
  // Active Non-RFID stock for DISCONTINUED SKU in WH-A so P1 operational transfer can be verified
  {
    warehouseId: 'WH-A',
    locationId: 'LOC-A-02',
    skuId: 'SKU-DISC-01',
    inventoryType: InventoryType.ACTIVE_NON_RFID,
    quantity: 12,
  },
  // Branch temporary return stock in WH-A (TEMP_BRANCH — excluded from ACTIVE stock)
  {
    warehouseId: 'WH-A',
    skuId: 'SKU-002',
    inventoryType: InventoryType.TEMP_BRANCH,
    quantity: 3,
    sourceReferenceId: 'POS-RETURN-DEMO-01',
  },
];

export function buildInitialP10PackingLists(): PackingListDocument[] {
  return [
    {
      id: 'PL-001',
      documentCode: 'PL-001',
      documentType: 'PACKING_LIST',
      packingListType: 'NEW_GOODS',
      warehouseId: 'WH-A',
      supplierId: 'SUP-AAU',
      supplierCode: 'NCC-AAU',
      supplierName: 'NCC Gọng Kính Á Âu',
      createdAt: '2026-04-28T08:30:00.000Z',
      updatedAt: '2026-04-28T14:00:00.000Z',
      receivedDate: '2026-04-28',
      status: PackingListStatus.RECEIVING,
      historicalBaselineNote:
        'Web-created hybrid Packing List with historical prior receipt baseline (20/65) before mobile session.',
      expectedLines: [
        {
          lineId: 'PL001-L1',
          skuId: 'SKU-RFID-A',
          skuCode: 'SKU-RFID-A',
          productName: 'Gọng nhựa ABC',
          goodsType: SupplierReceivingType.RFID,
          expectedQuantity: 20,
          historicalReceivedQuantity: 5,
          unitCost: 850000,
        },
        {
          lineId: 'PL001-L2',
          skuId: 'SKU-RFID-B',
          skuCode: 'SKU-RFID-B',
          productName: 'Gọng kính Celine',
          goodsType: SupplierReceivingType.RFID,
          expectedQuantity: 15,
          historicalReceivedQuantity: 5,
          unitCost: 3200000,
        },
        {
          lineId: 'PL001-L3',
          skuId: 'SKU-001',
          skuCode: 'SKU-001',
          productName: 'Laptop Dell Inspiron 15',
          goodsType: SupplierReceivingType.NON_RFID,
          expectedQuantity: 30,
          historicalReceivedQuantity: 10,
          unitCost: 15500000,
        },
      ],
    },
    {
      id: 'PL-002',
      documentCode: 'PL-002',
      documentType: 'PACKING_LIST',
      packingListType: 'NEW_GOODS',
      warehouseId: 'WH-A',
      supplierId: 'SUP-PKHMK',
      supplierCode: 'NCC-PK',
      supplierName: 'NCC Phụ Kiện HMK',
      createdAt: '2026-04-29T09:00:00.000Z',
      updatedAt: '2026-04-29T09:00:00.000Z',
      receivedDate: '2026-04-29',
      status: PackingListStatus.WAITING_RECEIPT,
      historicalBaselineNote:
        'Non-RFID Packing List matching Figma PL-002 baseline (expected 70, historical received 30, remaining 40).',
      expectedLines: [
        {
          lineId: 'PL002-L1',
          skuId: 'SKU-002',
          skuCode: 'SKU-002',
          productName: 'Chuột Logitech MX Master 3',
          goodsType: SupplierReceivingType.NON_RFID,
          expectedQuantity: 70,
          historicalReceivedQuantity: 30,
          unitCost: 2350000,
        },
      ],
    },
    {
      id: 'PL-003',
      documentCode: 'PL-003',
      documentType: 'PACKING_LIST',
      packingListType: 'NEW_GOODS',
      warehouseId: 'WH-A',
      supplierId: 'SUP-AAU',
      supplierCode: 'NCC-AAU',
      supplierName: 'NCC Gọng Kính Á Âu',
      createdAt: '2026-04-30T10:15:00.000Z',
      updatedAt: '2026-04-30T10:15:00.000Z',
      receivedDate: '2026-04-30',
      status: PackingListStatus.WAITING_RECEIPT,
      historicalBaselineNote:
        'RFID Packing List matching Figma PL-003 baseline (SKU-RFID-A 20/50 + SKU-RFID-B 30/80 = 50/130).',
      expectedLines: [
        {
          lineId: 'PL003-L1',
          skuId: 'SKU-RFID-A',
          skuCode: 'SKU-RFID-A',
          productName: 'Gọng nhựa ABC',
          goodsType: SupplierReceivingType.RFID,
          expectedQuantity: 50,
          historicalReceivedQuantity: 20,
          unitCost: 850000,
        },
        {
          lineId: 'PL003-L2',
          skuId: 'SKU-RFID-B',
          skuCode: 'SKU-RFID-B',
          productName: 'Gọng kính Celine',
          goodsType: SupplierReceivingType.RFID,
          expectedQuantity: 80,
          historicalReceivedQuantity: 30,
          unitCost: 3200000,
        },
      ],
    },
    {
      id: 'PL-004',
      documentCode: 'PL-004',
      documentType: 'PACKING_LIST',
      packingListType: 'NEW_GOODS',
      warehouseId: 'WH-B',
      supplierId: 'SUP-MN',
      supplierCode: 'NCC-MN',
      supplierName: 'NCC Miền Nam',
      createdAt: '2026-04-30T11:00:00.000Z',
      updatedAt: '2026-04-30T11:00:00.000Z',
      receivedDate: null,
      status: PackingListStatus.WAITING_RECEIPT,
      expectedLines: [
        {
          lineId: 'PL004-L1',
          skuId: 'SKU-RFID-C',
          skuCode: 'SKU-RFID-C',
          productName: 'Gọng kính GHI',
          goodsType: SupplierReceivingType.RFID,
          expectedQuantity: 10,
          historicalReceivedQuantity: 0,
          unitCost: 1150000,
        },
        {
          lineId: 'PL004-L2',
          skuId: 'SKU-003',
          skuCode: 'SKU-003',
          productName: 'Bàn phím cơ Keychron K2',
          goodsType: SupplierReceivingType.NON_RFID,
          expectedQuantity: 25,
          historicalReceivedQuantity: 0,
          unitCost: 2100000,
        },
      ],
    },
    // WH-KTT Central Warehouse RETURN_RETAGGING Packing List (WEB-M1-F4 / WEB-M6-F2)
    {
      id: 'PL-005',
      documentCode: 'PL-005',
      documentType: 'PACKING_LIST',
      packingListType: 'RETURN_RETAGGING',
      warehouseId: 'WH-KTT',
      supplierId: 'SUP-HMK-RET',
      supplierCode: 'KTT-RET',
      supplierName: 'Kho Trung Tâm — Dán lại nhãn hàng hoàn',
      createdAt: '2026-05-01T08:00:00.000Z',
      updatedAt: '2026-05-01T08:00:00.000Z',
      receivedDate: null,
      status: PackingListStatus.WAITING_RECEIPT,
      historicalBaselineNote:
        'Central warehouse RETURN_RETAGGING Packing List converting TEMP_CENTRAL stock into ACTIVE_RFID / ACTIVE_NON_RFID.',
      expectedLines: [
        {
          lineId: 'PL005-L1',
          skuId: 'SKU-RFID-A',
          skuCode: 'SKU-RFID-A',
          productName: 'Gọng nhựa ABC',
          goodsType: SupplierReceivingType.RFID,
          expectedQuantity: 2,
          historicalReceivedQuantity: 0,
          unitCost: 850000,
          returnAllocations: [
            {
              allocationId: 'RET-ALLOC-KTT-01',
              sourceTransferDocumentId: 'TRF-RET-SEED-KTT-RFID-01',
              sourceTransferLineId: 'TRF-RET-SEED-KTT-RFID-01::SKU-RFID-A',
              skuId: 'SKU-RFID-A',
              allocatedQuantity: 2,
            },
          ],
        },
        {
          lineId: 'PL005-L2',
          skuId: 'SKU-001',
          skuCode: 'SKU-001',
          productName: 'Laptop Dell Inspiron 15',
          goodsType: SupplierReceivingType.NON_RFID,
          expectedQuantity: 3,
          historicalReceivedQuantity: 0,
          unitCost: 15500000,
          returnAllocations: [
            {
              allocationId: 'RET-ALLOC-KTT-02',
              sourceTransferDocumentId: 'TRF-RET-SEED-KTT-01',
              sourceTransferLineId: 'TRF-RET-SEED-KTT-01::SKU-001',
              skuId: 'SKU-001',
              allocatedQuantity: 3,
            },
          ],
        },
      ],
    },
    // Web CLOSED & CANCELLED & DRAFT Packing Lists (hidden from Mobile operational PL lists)
    {
      id: 'PL-006-CLOSED',
      documentCode: 'PL-006',
      documentType: 'PACKING_LIST',
      packingListType: 'NEW_GOODS',
      warehouseId: 'WH-A',
      supplierId: 'SUP-AAU',
      supplierCode: 'NCC-AAU',
      supplierName: 'NCC Gọng Kính Á Âu',
      createdAt: '2026-04-20T08:00:00.000Z',
      updatedAt: '2026-04-22T17:00:00.000Z',
      receivedDate: '2026-04-22',
      status: PackingListStatus.CLOSED,
      closedAt: '2026-04-22T17:00:00.000Z',
      expectedLines: [
        {
          lineId: 'PL006-L1',
          skuId: 'SKU-002',
          skuCode: 'SKU-002',
          productName: 'Chuột Logitech MX Master 3',
          goodsType: SupplierReceivingType.NON_RFID,
          expectedQuantity: 10,
          historicalReceivedQuantity: 10,
          unitCost: 2350000,
        },
      ],
    },
    {
      id: 'PL-007-CANCELLED',
      documentCode: 'PL-007',
      documentType: 'PACKING_LIST',
      packingListType: 'NEW_GOODS',
      warehouseId: 'WH-KTT',
      supplierId: 'SUP-AAU',
      supplierCode: 'NCC-AAU',
      supplierName: 'NCC Gọng Kính Á Âu',
      createdAt: '2026-04-21T08:00:00.000Z',
      updatedAt: '2026-04-21T09:00:00.000Z',
      receivedDate: null,
      status: PackingListStatus.CANCELLED,
      cancelledAt: '2026-04-21T09:00:00.000Z',
      expectedLines: [
        {
          lineId: 'PL007-L1',
          skuId: 'SKU-CHA-A-RFID',
          skuCode: 'SKU-CHA-A-RFID',
          productName: 'Gọng Kính HMK Classic Titanium (Bản RFID)',
          parentProductId: 'PARENT-A',
          goodsType: SupplierReceivingType.RFID,
          expectedQuantity: 5,
          historicalReceivedQuantity: 0,
          unitCost: 1250000,
        },
      ],
    },
    {
      id: 'PL-008-DRAFT',
      documentCode: 'PL-008',
      documentType: 'PACKING_LIST',
      packingListType: 'NEW_GOODS',
      warehouseId: 'WH-A',
      supplierId: 'SUP-PKHMK',
      supplierCode: 'NCC-PK',
      supplierName: 'NCC Phụ Kiện HMK',
      createdAt: '2026-05-01T10:00:00.000Z',
      updatedAt: '2026-05-01T10:00:00.000Z',
      receivedDate: null,
      status: PackingListStatus.DRAFT,
      expectedLines: [
        {
          lineId: 'PL008-L1',
          skuId: 'SKU-CHA-C-NONRFID',
          skuCode: 'SKU-CHA-C-NONRFID',
          productName: 'Hộp Kính Da Cao Cấp HMK (Non-RFID)',
          parentProductId: 'PARENT-C',
          goodsType: SupplierReceivingType.NON_RFID,
          expectedQuantity: 20,
          historicalReceivedQuantity: 0,
          unitCost: 180000,
        },
      ],
    },
  ];
}

function buildSeededCentralReturnTransfer(): TransferDocument {
  const ts = '2026-04-29T15:00:00.000Z';
  return {
    id: 'TRF-RET-SEED-KTT-01',
    documentCode: 'PC-RET-0001',
    documentType: 'TRANSFER',
    operationId: 'OP-SEED-RET-KTT-01',
    transferOrigin: 'RETURN_TRANSFER',
    warehouseId: 'WH-A',
    sourceWarehouseId: 'WH-A',
    destinationWarehouseId: 'WH-KTT',
    goodsType: TransferGoodsType.NON_RFID,
    status: TransferStatus.COMPLETED,
    createdById: P10_DEFAULT_ACTOR.id,
    createdByName: P10_DEFAULT_ACTOR.name,
    createdAt: ts,
    updatedAt: ts,
    outboundCompletedAt: ts,
    receivedById: P10_DEFAULT_ACTOR.id,
    receivedByName: P10_DEFAULT_ACTOR.name,
    receivedAt: ts,
    rfidLines: [],
    nonRfidLines: [
      {
        skuId: 'SKU-001',
        skuCode: 'SKU-001',
        skuName: 'Laptop Dell Inspiron 15',
        requestedQuantity: 5,
        inventorySnapshotAtCreation: 5,
        unitValueSnapshot: 15500000,
      },
    ],
    totalValue: 5 * 15500000,
    dispatchReference: 'Chuyển hàng hoàn Non-RFID chi nhánh về Kho Trung Tâm (TEMP_CENTRAL)',
    handoff: {
      transferId: 'TRF-RET-SEED-KTT-01',
      documentCode: 'PC-RET-0001',
      sourceWarehouseId: 'WH-A',
      destinationWarehouseId: 'WH-KTT',
      goodsType: TransferGoodsType.NON_RFID,
      outboundCompletedAt: ts,
      status: TransferStatus.COMPLETED,
      dispatchedEpcs: [],
      dispatchedNonRfidLines: [
        {
          skuId: 'SKU-001',
          skuCode: 'SKU-001',
          skuName: 'Laptop Dell Inspiron 15',
          dispatchedQuantity: 5,
          receivedQuantity: 5,
          inventorySnapshotAtDispatch: 5,
        },
      ],
      pendingReceipt: false,
    },
    receipt: {
      receiptId: 'RCP-TRF-RET-SEED-KTT-01',
      receiptCode: 'PN-RET-0001',
      transferId: 'TRF-RET-SEED-KTT-01',
      sourceWarehouseId: 'WH-A',
      destinationWarehouseId: 'WH-KTT',
      goodsType: TransferGoodsType.NON_RFID,
      progressStatus: TransferReceivingProgressStatus.COMPLETED,
      recordedValidEpcs: [],
      recordedInvalidEpcs: [],
      nonRfidActualLines: [
        {
          skuId: 'SKU-001',
          skuCode: 'SKU-001',
          skuName: 'Laptop Dell Inspiron 15',
          expectedQuantity: 5,
          actualQuantity: 5,
        },
      ],
      discrepancies: [],
      updatedAt: ts,
      completedAt: ts,
      receivedById: P10_DEFAULT_ACTOR.id,
      receivedByName: P10_DEFAULT_ACTOR.name,
    },
  };
}

function buildSeededCentralReturnTransferRfid(): TransferDocument {
  const ts = '2026-04-29T16:00:00.000Z';
  const rfidAItems = [1, 2, 3, 4].map((idx) => ({
    epcId: `EPC-RET-SEED-A-0${idx}`,
    epcCode: `EPC-RET-SEED-A-0${idx}`,
    skuId: 'SKU-RFID-A',
    skuCode: 'SKU-RFID-A',
    skuName: 'Gọng nhựa ABC',
  }));
  const chaARfidItems = [1, 2, 3].map((idx) => ({
    epcId: `EPC-RET-SEED-CHA-0${idx}`,
    epcCode: `EPC-RET-SEED-CHA-0${idx}`,
    skuId: 'SKU-CHA-A-RFID',
    skuCode: 'SKU-CHA-A-RFID',
    skuName: 'Gọng Kính HMK Classic Titanium (Bản RFID)',
  }));
  const allItems = [...rfidAItems, ...chaARfidItems];

  return {
    id: 'TRF-RET-SEED-KTT-RFID-01',
    documentCode: 'PC-RET-0002',
    documentType: 'TRANSFER',
    operationId: 'OP-SEED-RET-KTT-RFID-01',
    transferOrigin: 'RETURN_TRANSFER',
    returnTransferEpcs: allItems.map((i) => ({
      epcId: i.epcId,
      epcCode: i.epcCode,
      skuId: i.skuId,
    })),
    warehouseId: 'WH-A',
    sourceWarehouseId: 'WH-A',
    destinationWarehouseId: 'WH-KTT',
    goodsType: TransferGoodsType.RFID,
    status: TransferStatus.COMPLETED,
    createdById: P10_DEFAULT_ACTOR.id,
    createdByName: P10_DEFAULT_ACTOR.name,
    createdAt: ts,
    updatedAt: ts,
    outboundCompletedAt: ts,
    receivedById: P10_DEFAULT_ACTOR.id,
    receivedByName: P10_DEFAULT_ACTOR.name,
    receivedAt: ts,
    rfidLines: [],
    nonRfidLines: [],
    totalValue: 4 * 850000 + 3 * 1250000,
    dispatchReference: 'Chuyển hàng hoàn RFID chi nhánh về Kho Trung Tâm (TEMP_CENTRAL)',
    handoff: {
      transferId: 'TRF-RET-SEED-KTT-RFID-01',
      documentCode: 'PC-RET-0002',
      sourceWarehouseId: 'WH-A',
      destinationWarehouseId: 'WH-KTT',
      goodsType: TransferGoodsType.RFID,
      outboundCompletedAt: ts,
      status: TransferStatus.COMPLETED,
      dispatchedEpcs: allItems.map((i) => ({
        epcId: i.epcId,
        epcCode: i.epcCode,
        skuId: i.skuId,
        skuCode: i.skuCode,
        skuName: i.skuName,
        correctionApplied: 'NONE' as TransferDocument['handoff'] extends null
          ? never
          : NonNullable<TransferDocument['handoff']>['dispatchedEpcs'][number]['correctionApplied'],
        originalObservedWarehouseId: 'WH-A',
      })),
      dispatchedNonRfidLines: [],
      pendingReceipt: false,
    },
    receipt: {
      receiptId: 'RCP-TRF-RET-SEED-KTT-RFID-01',
      receiptCode: 'PN-RET-0002',
      transferId: 'TRF-RET-SEED-KTT-RFID-01',
      sourceWarehouseId: 'WH-A',
      destinationWarehouseId: 'WH-KTT',
      goodsType: TransferGoodsType.RFID,
      progressStatus: TransferReceivingProgressStatus.COMPLETED,
      recordedValidEpcs: allItems.map((i) => ({
        epcId: i.epcId,
        epcCode: i.epcCode,
        skuId: i.skuId,
        skuCode: i.skuCode,
        skuName: i.skuName,
        validationOutcome: P2EpcValidationOutcome.VALID_EXPECTED_EPC,
        sharedOutcome: ScanValidationOutcome.VALID,
        validationReason: 'Hàng hoàn RFID đã nhận về Kho Trung Tâm (TEMP_CENTRAL).',
        observedWarehouseId: 'WH-KTT',
        observedLifecycle: 'RETURNED',
        observedActiveTransferId: null,
        p2Classification: 'EXPECTED_IN_TRANSFER',
        recordedAt: ts,
      })),
      recordedInvalidEpcs: [],
      nonRfidActualLines: [],
      discrepancies: [],
      updatedAt: ts,
      completedAt: ts,
      receivedById: P10_DEFAULT_ACTOR.id,
      receivedByName: P10_DEFAULT_ACTOR.name,
    },
  };
}

function buildReadyCompletedBatch(params: {
  id: string;
  documentCode: string;
  warehouseId: string;
  prefix: string;
  count: number;
}): EpcBatchDocument {
  const createdAt = '2026-04-27T08:00:00.000Z';
  const completedAt = '2026-04-27T09:30:00.000Z';
  const sessionId = `SES-${params.id}-INIT`;
  const completionId = `CMP-${params.id}-1`;

  const memberships: ExpectedEpcMembership[] = Array.from(
    { length: params.count },
    (_, i) => {
      const padded = String(i + 1).padStart(4, '0');
      const code = `EPC-${params.prefix}-${padded}`;
      return {
        tagId: `TAG-${params.prefix}-${padded}`,
        canonicalEpcCode: code,
        batchId: params.id,
        receiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
        originalReceiptState: BatchTagReceiptState.CREATED,
        createdAt,
        confirmedAt: completedAt,
        confirmedSessionId: sessionId,
        previousStateBeforeConfirmation: BatchTagReceiptState.CREATED,
        cancelledByCompletionId: null,
        futureMappingEligible: true,
      };
    }
  );

  const validResults = memberships.map((m, idx) => ({
    recordId: `REC-${params.id}-${idx + 1}`,
    tagId: m.tagId,
    canonicalEpcCode: m.canonicalEpcCode,
    sessionId,
    scanMethod: 'RFID' as const,
    previousReceiptState: BatchTagReceiptState.CREATED,
    resultingReceiptState: BatchTagReceiptState.RECEIPT_CONFIRMED as const,
    recordedAt: completedAt,
  }));

  const completionRecord: BatchCompletionRecord = {
    completionId,
    completionRequestId: `CMP-REQ-${params.id}-1`,
    reconciliationRevision: 1,
    completedAt,
    completedById: P10_DEFAULT_ACTOR.id,
    completedByName: P10_DEFAULT_ACTOR.name,
    completionKind: 'FULL',
    expectedCount: params.count,
    finalConfirmedCount: params.count,
    finalUnreceivedCount: 0,
    finalNewlyCancelledCount: 0,
    confirmedTagIds: memberships.map((m) => m.tagId),
    confirmedEvidence: validResults as BatchCompletionRecord['confirmedEvidence'],
    unreceivedTagIds: [],
    newlyCancelledTagIds: [],
    newlyCancelledEpcCodes: [],
    preservedNonCancelledUnreceived: [],
  };

  return {
    id: params.id,
    documentCode: params.documentCode,
    documentType: 'EPC_BATCH',
    warehouseId: params.warehouseId,
    supplierId: 'SUP-NCC-X',
    supplierCode: 'NCC-X',
    supplierName: 'NCC X',
    status: EpcBatchStatus.COMPLETED,
    createdAt,
    updatedAt: completedAt,
    receivedDate: '2026-04-27',
    reconciliationStartedAt: '2026-04-27T08:15:00.000Z',
    expectedEpcMemberships: memberships,
    recordedValidResults:
      validResults as EpcBatchDocument['recordedValidResults'],
    recordedInvalidResults: [],
    recordedSessionEvidence: [
      {
        sessionId,
        recordingRequestId: `REQ-${params.id}-INIT`,
        scanMethod: 'RFID' as EpcBatchDocument['recordedSessionEvidence'][number]['scanMethod'],
        recordedAt: completedAt,
        validCount: params.count,
        invalidCount: 0,
        acceptedTagIds: memberships.map((m) => m.tagId),
        invalidObservationIds: [],
        reconciliationRevision: 1,
      },
    ],
    completionHistory: [completionRecord],
    completedAt,
    finalCompletionEvidence: completionRecord,
    reconciliationRevision: 1,
    reopenHistory: [],
  };
}

type P10SeededDataset = SharedDomainDataset & {
  p10FixturesSeeded?: boolean;
  phase07DemoFixturesSeeded?: boolean;
  phase07R21ReturnProvenanceAligned?: boolean;
};

/**
 * One-time, deterministic, non-destructive seeding for P10 Packing Lists,
 * ready-to-map completed supplier EPC batches, Parent/Child demo catalog,
 * and WH-KTT central return re-tagging pool. Never overwrites existing user data.
 */
export function ensureP10FixturesSeeded(
  repository: MockDomainRepository,
  options?: { includeReadyCompletedBatches?: boolean }
): boolean {
  const diagnostics = repository.getDiagnostics();
  if (diagnostics.persistenceBlocked) return false;

  // Ensure shared HMK SKUs, locations, and P8 base batches exist first
  ensureP1MasterFixturesSeeded(repository);
  ensureP3FixturesSeeded(repository);
  ensureP8BatchFixturesSeeded(repository);

  const current = repository.getSnapshot() as P10SeededDataset;
  if (
    current.p10FixturesSeeded &&
    current.phase07DemoFixturesSeeded &&
    current.phase07R21ReturnProvenanceAligned
  ) {
    return false;
  }

  const includeBatches = options?.includeReadyCompletedBatches ?? true;

  const res = repository.commitDomainUpdateWithResult(
    (working) => {
      const typed = working as P10SeededDataset;

      if (!Array.isArray(typed.parentProducts)) {
        typed.parentProducts = [];
      }
      const existingParentIds = new Set(
        typed.parentProducts.map((p) => p.parentProductId)
      );
      for (const pp of PHASE07_DEMO_PARENT_PRODUCTS) {
        if (!existingParentIds.has(pp.parentProductId)) {
          typed.parentProducts.push({ ...pp });
        }
      }

      const existingSkuIds = new Set(typed.skus.map((s) => s.id));
      for (const sku of PHASE07_DEMO_CHILD_AND_STATUS_SKUS) {
        if (!existingSkuIds.has(sku.id)) {
          typed.skus.push({ ...sku });
        }
      }

      const existingInvKeys = new Set(
        typed.inventoryRecords.map(
          (r) =>
            `${r.warehouseId}::${r.locationId ?? ''}::${r.skuId}::${r.inventoryType ?? ''}::${r.sourceReferenceId ?? ''}`
        )
      );
      for (const inv of PHASE07_KTT_DEMO_INVENTORY) {
        const key = `${inv.warehouseId}::${inv.locationId ?? ''}::${inv.skuId}::${inv.inventoryType ?? ''}::${inv.sourceReferenceId ?? ''}`;
        // If a v2.0.0 seeded WH-KTT TEMP_CENTRAL bucket for RFID SKU still points to the Non-RFID seed transfer,
        // update its provenance pointer in place without losing quantity or resetting storage.
        const legacySeedIdx = typed.inventoryRecords.findIndex(
          (r) =>
            r.warehouseId === inv.warehouseId &&
            r.skuId === inv.skuId &&
            r.inventoryType === InventoryType.TEMP_CENTRAL &&
            r.sourceReferenceId === 'TRF-RET-SEED-KTT-01' &&
            inv.sourceReferenceId === 'TRF-RET-SEED-KTT-RFID-01'
        );
        if (legacySeedIdx >= 0) {
          typed.inventoryRecords[legacySeedIdx] = {
            ...typed.inventoryRecords[legacySeedIdx],
            sourceReferenceId: inv.sourceReferenceId,
          };
        } else if (!existingInvKeys.has(key)) {
          typed.inventoryRecords.push({ ...inv });
        }
      }

      const seedReturnTransfer = buildSeededCentralReturnTransfer();
      const seedReturnTransferRfid = buildSeededCentralReturnTransferRfid();
      for (const seedTrf of [seedReturnTransfer, seedReturnTransferRfid]) {
        const existingIdx = typed.transferDocuments.findIndex(
          (d) => isTransferDocument(d) && d.id === seedTrf.id
        );
        if (existingIdx < 0) {
          typed.transferDocuments.push(seedTrf);
        } else {
          const existingTrf = typed.transferDocuments[existingIdx] as TransferDocument;
          if (!existingTrf.receipt && seedTrf.receipt) {
            const updatedTrf: TransferDocument = {
              ...existingTrf,
              receipt: seedTrf.receipt,
            };
            typed.transferDocuments[existingIdx] = updatedTrf;
          }
        }
      }

      const existingPlIds = new Set(
        typed.packingLists.filter(isPackingListDocument).map((pl) => pl.id)
      );
      for (const pl of buildInitialP10PackingLists()) {
        if (!existingPlIds.has(pl.id)) {
          typed.packingLists.push(pl);
        }
      }

      // Non-destructively reconcile v2.0.0 seeded PL-005 demo line pointers if still pointing to TRF-RET-SEED-KTT-01 for SKU-RFID-A
      const pl005Idx = typed.packingLists.findIndex(
        (p) => isPackingListDocument(p) && p.id === 'PL-005'
      );
      if (pl005Idx >= 0) {
        const pl005 = typed.packingLists[pl005Idx] as PackingListDocument;
        pl005.expectedLines = pl005.expectedLines.map((line) => {
          if (
            line.lineId === 'PL005-L1' &&
            line.skuId === 'SKU-RFID-A' &&
            line.returnAllocations
          ) {
            return {
              ...line,
              returnAllocations: line.returnAllocations.map((alloc) =>
                alloc.allocationId === 'RET-ALLOC-KTT-01' &&
                alloc.sourceTransferDocumentId === 'TRF-RET-SEED-KTT-01'
                  ? {
                      ...alloc,
                      sourceTransferDocumentId: 'TRF-RET-SEED-KTT-RFID-01',
                      sourceTransferLineId: 'TRF-RET-SEED-KTT-RFID-01::SKU-RFID-A',
                    }
                  : alloc
              ),
            };
          }
          if (
            line.lineId === 'PL005-L2' &&
            line.skuId === 'SKU-001' &&
            line.returnAllocations
          ) {
            return {
              ...line,
              returnAllocations: line.returnAllocations.map((alloc) =>
                alloc.allocationId === 'RET-ALLOC-KTT-02' &&
                !alloc.sourceTransferLineId
                  ? {
                      ...alloc,
                      sourceTransferLineId: 'TRF-RET-SEED-KTT-01::SKU-001',
                    }
                  : alloc
              ),
            };
          }
          return line;
        });
      }

      if (includeBatches) {
        const existingBatchIds = new Set(
          typed.epcBatches.filter(isEpcBatchDocument).map((b) => b.id)
        );
        const readyBatches = [
          buildReadyCompletedBatch({
            id: 'BATCH-P10-READY-A',
            documentCode: 'Lô 005',
            warehouseId: 'WH-A',
            prefix: 'P10A',
            count: 10,
          }),
          buildReadyCompletedBatch({
            id: 'BATCH-P10-READY-B',
            documentCode: 'Lô 006',
            warehouseId: 'WH-B',
            prefix: 'P10B',
            count: 5,
          }),
          buildReadyCompletedBatch({
            id: 'BATCH-P10-READY-KTT',
            documentCode: 'Lô 007',
            warehouseId: 'WH-KTT',
            prefix: 'P10K',
            count: 5,
          }),
        ];
        for (const batch of readyBatches) {
          if (!existingBatchIds.has(batch.id)) {
            typed.epcBatches.push(batch);
          }
        }
      }

      typed.p10FixturesSeeded = true;
      typed.phase07DemoFixturesSeeded = true;
      typed.phase07R21ReturnProvenanceAligned = true;
      return typed;
    },
    { requireDurablePersistence: true }
  );

  return res.committed;
}

export interface P10ScanScenarioOption {
  id: string;
  label: string;
  description: string;
  initialBurst: string[];
  resumeBurst: string[];
}

/**
 * Dynamically builds realistic RFID scan scenarios from live RECONCILING/COMPLETED supplier batches
 * in the active warehouse + known invalid product/unreceived/LOST tags.
 */
export function buildP10RfidScanScenarios(
  dataset: SharedDomainDataset,
  activeWarehouseId: string
): P10ScanScenarioOption[] {
  const mappedCanonicals = new Set(
    dataset.epcs.map((e) => e.epcCode.trim().toUpperCase())
  );

  // Eligible unbound RECEIPT_CONFIRMED tags from RECONCILING or COMPLETED batches in activeWarehouseId
  const eligibleTags: string[] = [];
  let unreceivedTag: string | null = null;
  let otherWarehouseTag: string | null = null;

  for (const doc of dataset.epcBatches) {
    if (!isEpcBatchDocument(doc)) continue;
    for (const m of doc.expectedEpcMemberships) {
      const code = m.canonicalEpcCode;
      if (mappedCanonicals.has(code.toUpperCase())) continue;

      if (
        doc.warehouseId === activeWarehouseId &&
        (doc.status === EpcBatchStatus.COMPLETED ||
          doc.status === EpcBatchStatus.RECONCILING) &&
        m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
      ) {
        eligibleTags.push(code);
      } else if (
        !unreceivedTag &&
        doc.warehouseId === activeWarehouseId &&
        m.receiptState === BatchTagReceiptState.CREATED
      ) {
        unreceivedTag = code;
      } else if (
        !otherWarehouseTag &&
        doc.warehouseId !== activeWarehouseId &&
        m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
      ) {
        otherWarehouseTag = code;
      }
    }
  }

  const soldProductEpc =
    dataset.epcs.find((e) => e.lifecycleState === 'SOLD')?.epcCode ?? 'EPC-003';
  const activeProductEpc =
    dataset.epcs.find((e) => e.lifecycleState === 'ACTIVE')?.epcCode ??
    'EPC-0008';
  const lostProductEpc =
    dataset.epcs.find((e) => e.lifecycleState === 'LOST')?.epcCode ?? 'EPC-005';

  const first7 = eligibleTags.slice(0, 7);
  const first2 = eligibleTags.slice(0, 2);
  const next3 = eligibleTags.slice(2, 5);
  const first3 = eligibleTags.slice(0, 3);

  return [
    {
      id: 'P10_MIXED_DEMO03',
      label: 'Hỗn hợp (Hợp lệ + 1 EPC Đã bán)',
      description: `${first7.length} thẻ hợp lệ đã đối soát lô + 1 EPC đã bán (${soldProductEpc}).`,
      initialBurst: [...first7, soldProductEpc],
      resumeBurst: eligibleTags.slice(7, 8),
    },
    {
      id: 'P10_ALL_VALID_CLEAN',
      label: 'Tất cả hợp lệ (3 thẻ sạch)',
      description: 'Quét 3 thẻ EPC hợp lệ chưa gán SKU từ lô đã đối soát.',
      initialBurst: first3,
      resumeBurst: eligibleTags.slice(3, 5),
    },
    {
      id: 'P10_SUPPLEMENTARY_PART1',
      label: 'Quét bổ sung (2 đợt + khử trùng)',
      description: 'Đợt 1: 2 thẻ (kèm đọc lặp). Tiếp tục: 3 thẻ mới.',
      initialBurst:
        first2.length > 0 ? [first2[0], ...first2, first2[0]] : [soldProductEpc],
      resumeBurst: next3,
    },
    {
      id: 'P10_LOST_AUTO_FIX',
      label: 'Hợp lệ + Cần xử lý (EPC Mất)',
      description: `2 thẻ hợp lệ + 1 EPC sản phẩm đang Mất (${lostProductEpc}) tự động chuyển về Active khi Ghi nhận.`,
      initialBurst: [...first2, lostProductEpc],
      resumeBurst: [],
    },
    {
      id: 'P10_INVALID_ORIGINS',
      label: 'Các lỗi nguồn EPC (Chưa nhận / Đã gán / Lạ)',
      description:
        'Kiểm chứng từ chối EPC chưa xác nhận lô, EPC đã gán SKU, khác kho và EPC lạ.',
      initialBurst: [
        ...(unreceivedTag ? [unreceivedTag] : []),
        ...(otherWarehouseTag ? [otherWarehouseTag] : []),
        activeProductEpc,
        'EPC-UNKNOWN-P10',
      ],
      resumeBurst: [],
    },
  ];
}
