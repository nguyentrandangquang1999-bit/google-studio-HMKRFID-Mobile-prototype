/**
 * Phase 07 R2.0 — Consolidated FRS Traceability Matrix.
 * Maps Foundation, P1–P5, P7–P10, Cross-Module Architecture, and FINAL-F01..F06 closures
 * across FRS sources, Figma nodes, implementation files, and executable verification suites.
 */

export interface FrsTraceabilityRow {
  traceId: string;
  scope: string;
  frsRequirement: string;
  figmaNodes: string[];
  implementedBy: string[];
  verifiedBy: string[];
  status: 'IMPLEMENTED' | 'DISABLED_CANCELLED' | 'OUT_OF_SCOPE' | 'SIMULATED_NOTIFICATION';
}

export const FRS_TRACEABILITY_MATRIX: readonly FrsTraceabilityRow[] = [
  {
    traceId: 'TRACE-FOUNDATION',
    scope: 'FOUNDATION (Home, Submenus, Warehouses, RBAC Switcher)',
    frsRequirement: 'APP-SHELL + Multi-Warehouse (WH-A, WH-B, WH-KTT) + RBAC Actor Scope (WEB-M7)',
    figmaNodes: ['2904:411', '706:3030', '1710:3', '1710:129', '1710:262', '2885:84', 'FRS_DERIVED_UI'],
    implementedBy: [
      'src/modules/foundation/HomeScreen.tsx',
      'src/modules/foundation/SubmenuScreen.tsx',
      'src/state/auth/ActorPermissionContext.tsx',
      'src/state/warehouse/WarehouseContext.tsx',
    ],
    verifiedBy: ['src/tests/foundation.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-P1',
    scope: 'P1 — Chuyển hàng đi (Hybrid)',
    frsRequirement: 'M3-F1 Outbound Transfer, ACTIVE/TEMP_BRANCH inventory, Auto-Fix (LOST / Wrong WH), Parent-Child & DEACTIVATED guard',
    figmaNodes: ['0:1', '192:2', '2468:3', '2468:118'],
    implementedBy: [
      'src/modules/transfer-out/services/transferOutService.ts',
      'src/modules/transfer-out/state/TransferOutContext.tsx',
    ],
    verifiedBy: ['src/tests/p1TransferOut.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-P2',
    scope: 'P2 — Nhận hàng chuyển kho (Hybrid)',
    frsRequirement: 'M3-F2 Inbound Transfer Receiving, Auto-Fix, TEMP_BRANCH -> ACTIVE_RFID / TEMP_CENTRAL -> TEMP_CENTRAL',
    figmaNodes: ['41:2', '2682:2', '2682:134', '2682:355'],
    implementedBy: [
      'src/modules/transfer-in/services/transferInService.ts',
      'src/modules/transfer-in/state/TransferInContext.tsx',
    ],
    verifiedBy: ['src/tests/p2TransferIn.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-P3',
    scope: 'P3 — Chuyển vị trí nội bộ',
    frsRequirement: 'M2-F1 Location Transfer, bin-to-bin move from defaultReceivingLocationId, Auto-Fix WRONG_LOCATION / WRONG_WH / LOST',
    figmaNodes: ['2458:3020', '2460:2235', '2460:2312'],
    implementedBy: [
      'src/modules/location-transfer/services/locationTransferService.ts',
      'src/modules/location-transfer/state/LocationTransferContext.tsx',
    ],
    verifiedBy: ['src/tests/p3LocationTransfer.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-P4',
    scope: 'P4 — Tìm kiếm EPC (Radar)',
    frsRequirement: 'M2-F2 Single-target read-only EPC Radar & Contextual launch from P10 EPC Detail without fabricating Product EPCs',
    figmaNodes: ['438:49', '438:302', '477:9'],
    implementedBy: [
      'src/modules/epc-radar/services/epcRadarService.ts',
      'src/modules/epc-radar/screens/EpcRadarSearchingScreen.tsx',
    ],
    verifiedBy: ['src/tests/p4EpcRadar.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-P5',
    scope: 'P5 — Kiểm kê RFID',
    frsRequirement: 'M2-F3 Stocktake RFID, Auto-Fix WRONG_LOCATION / FOUND_LOST on bin scan commit with Audit/Discrepancy intents',
    figmaNodes: ['2459:7', '2695:196', '2695:253', '2695:339'],
    implementedBy: [
      'src/modules/stocktake/services/stocktakeService.ts',
      'src/modules/stocktake/state/StocktakeContext.tsx',
    ],
    verifiedBy: ['src/tests/p5Stocktake.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-P6',
    scope: 'P6 — Yêu cầu điều chỉnh Chuyển hàng',
    frsRequirement: 'M4-F1 Cancelled by Business Scope — Submenu retained disabled',
    figmaNodes: ['2885:84'],
    implementedBy: ['src/app/ModuleRegistry.ts'],
    verifiedBy: ['src/tests/foundation.test.ts'],
    status: 'DISABLED_CANCELLED',
  },
  {
    traceId: 'TRACE-P7',
    scope: 'P7 — Tạo phiếu Xuất hủy EPC',
    frsRequirement: 'M4-F3 Operational EPC Disposal -> CANCELLED_OPERATIONAL + Batch tag sync + WAREHOUSE_MANAGER/SUPER_ADMIN RBAC',
    figmaNodes: ['2885:56', '2885:390', '2885:5', '2885:670'],
    implementedBy: [
      'src/modules/epc-disposal/services/disposalCompletionService.ts',
      'src/modules/epc-disposal/services/disposalTagValidationService.ts',
    ],
    verifiedBy: ['src/tests/p7EpcDisposal.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-P8',
    scope: 'P8 — Đối soát & Hoàn thành lô EPC',
    frsRequirement: 'M4-F5 & M4-F6 Supplier Tag Reconciliation, CREATED-only cancellation, P10 integrity guards (26 frames)',
    figmaNodes: ['1251:2', '1251:120', '1251:428', '1251:1401'],
    implementedBy: [
      'src/modules/epc-batch/services/batchReconciliationService.ts',
      'src/modules/epc-batch/services/batchCompletionService.ts',
      'src/modules/epc-batch/services/batchIntegrityService.ts',
    ],
    verifiedBy: ['src/tests/p8EpcBatch.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-P9',
    scope: 'P9 — Mở lại lô Hoàn thành (Gỡ lỗi)',
    frsRequirement: 'M4-F7 SUPER_ADMIN-only reopen, preserves P10 mapped firstReceivingDocumentId & cycles (11 frames)',
    figmaNodes: ['452:1625', '452:1925', '452:1566', '1280:2'],
    implementedBy: ['src/modules/epc-batch/services/batchReopenService.ts'],
    verifiedBy: ['src/tests/p9EpcBatchReopen.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-P10',
    scope: 'P10 — Packing List & Nhập hàng (RFID & Non-RFID)',
    frsRequirement: 'M1-F1, M1-F2, M1-F4, M1-F5 Authoritative PL check, Default Receiving Location, RETURN_RETAGGING, 57 V2 frames, FINAL-F01..F06',
    figmaNodes: ['1710:3429 (57 V2 frames)', '1829:1167', '1710:907 (Notice 1626:14)', 'FRS_DERIVED_UI'],
    implementedBy: [
      'src/modules/packing-receiving/services/authoritativePackingListValidator.ts',
      'src/modules/packing-receiving/services/receivingTagEligibilityPolicy.ts',
      'src/modules/packing-receiving/services/supplierReceivingDraftService.ts',
      'src/modules/packing-receiving/services/supplierReceivingCompletionService.ts',
      'src/modules/packing-receiving/services/receivingNavigationGuard.ts',
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingQuantityScreen.tsx',
    ],
    verifiedBy: ['src/tests/p10PackingReceiving.test.ts', 'src/tests/phase07FrsAlignment.test.ts'],
    status: 'IMPLEMENTED',
  },
  {
    traceId: 'TRACE-CROSS-ACCOUNTING-AUTOFIX',
    scope: 'Cross-Module Master Data, 4 Inventory Types, Auto-Fix & Simulated Notification',
    frsRequirement: 'Parent-Child Master, Weighted Average Cost, Shared Durable Auto-Fix, Audit/Discrepancy/Notification Intents',
    figmaNodes: ['FRS_DERIVED_UI'],
    implementedBy: [
      'src/domain/models/parentProduct.ts',
      'src/domain/models/inventoryAccounting.ts',
      'src/domain/models/evidence.ts',
      'src/services/autofix/epcAutoFixService.ts',
      'src/services/repositories/v200Migration.ts',
    ],
    verifiedBy: ['src/tests/phase07FrsAlignment.test.ts'],
    status: 'SIMULATED_NOTIFICATION',
  },
  {
    traceId: 'TRACE-OUT-OF-SCOPE',
    scope: 'EPC History & EPC Job Monitoring',
    frsRequirement: 'Deferred out-of-scope modules per baseline charter',
    figmaNodes: ['2904:411'],
    implementedBy: ['src/app/ModuleRegistry.ts'],
    verifiedBy: ['src/tests/foundation.test.ts'],
    status: 'OUT_OF_SCOPE',
  },
] as const;
