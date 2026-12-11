/**
 * Phase 07 R2.0 — Authoritative FRS Source Conflict Register (CONFLICT-01 .. CONFLICT-18).
 * Consolidates conflict resolutions across:
 * 1. FRS Master (RFID - App - v1, RFID - Web - v1, RFID High level v1.5)
 * 2. Authoritative Figma Design Canvas (m9VMYDPKzomJGauf7cBuSq)
 * 3. Phase Implementation Audits (FINAL-F01 .. FINAL-F06)
 */

export interface FrsSourceConflictEntry {
  conflictId: string;
  title: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  sources: string[];
  resolution: string;
  implementedIn: string[];
  regressionImpact: string;
}

export const FRS_SOURCE_CONFLICT_REGISTER: readonly FrsSourceConflictEntry[] = [
  {
    conflictId: 'CONFLICT-01',
    title: 'Documented Authority Hierarchy (FRS vs Figma vs Prototype History)',
    severity: 'HIGH',
    sources: [
      'RFID High level v1.5',
      'RFID - App - v1',
      'RFID - Web - v1',
      'Figma v1.9.0 UI Baseline',
    ],
    resolution:
      'Business rules, lifecycle transitions, accounting buckets, and RBAC follow FRS Master; UI composition and Figma node traceability preserve authoritative module Figma sections while non-Figma FRS controls declare data-source-node="FRS_DERIVED_UI".',
    implementedIn: [
      'src/docs/frsSourceConflictRegister.ts',
      'src/docs/frsTraceabilityMatrix.ts',
    ],
    regressionImpact: 'Defines top-level governance for all v2.0.0 adjustments.',
  },
  {
    conflictId: 'CONFLICT-02',
    title: 'Active Warehouse Scope Expansion: Central Warehouse WH-KTT Alongside Branch Warehouses',
    severity: 'MEDIUM',
    sources: [
      'v1.9.0 Foundation 2 branch warehouses (WH-A, WH-B)',
      'FRS Central Warehouse & Return Retagging (Kho Tổng WH-KTT)',
    ],
    resolution:
      'Preserve WH-A and WH-B and add WH-KTT (Kho Tổng Trung Tâm) with warehouseType CENTRAL, defaultReceivingLocationId RECEIVING-BAY-KTT, TEMP_CENTRAL inventory, and PL-005 RETURN_RETAGGING fixture.',
    implementedIn: [
      'src/data/mock/seedData.ts',
      'src/services/repositories/v200Migration.ts',
      'src/docs/implementationStatus.ts',
    ],
    regressionImpact:
      'Updated PERM_REPO_AND_SCANNER_ISOLATION check from 2 warehouses to 3 (WH-A, WH-B, WH-KTT).',
  },
  {
    conflictId: 'CONFLICT-03',
    title: 'P10 Supplier Tag Eligibility Across RECONCILING and COMPLETED Batches',
    severity: 'HIGH',
    sources: [
      'v1.9.0 P10 stricter COMPLETED-only batch rule',
      'FRS M1-F4 & M4-F5 supplier tag receipt eligibility',
    ],
    resolution:
      'Allow RECEIPT_CONFIRMED unbound tags belonging to either RECONCILING or COMPLETED batches scoped to activeWarehouseId, provided live sourceBatchTagId & reconciliationRevision match (FINAL-F03).',
    implementedIn: [
      'src/modules/packing-receiving/services/receivingTagEligibilityPolicy.ts',
      'src/modules/packing-receiving/services/supplierReceivingCompletionService.ts',
    ],
    regressionImpact:
      'Updated P10 test expectation so RECONCILING BATCH-001 tags are accepted rather than blocked.',
  },
  {
    conflictId: 'CONFLICT-04',
    title: 'P10 Over-Receipt (+N) Allowed on NEW_GOODS vs Blocked on RETURN_RETAGGING',
    severity: 'HIGH',
    sources: [
      'v1.9.0 P10 blanket RFID excess block',
      'Figma V2 1710:2855 / 1710:2843 excess UI & FRS Return Retagging constraints',
    ],
    resolution:
      'Allow RFID and Non-RFID excess (+N) on NEW_GOODS Packing Lists (emitting DiscrepancyEvent & NotificationIntent) while strictly blocking excess over remainingQuantity on RETURN_RETAGGING PLs (due to TEMP_CENTRAL balance).',
    implementedIn: [
      'src/modules/packing-receiving/services/receivingTagEligibilityPolicy.ts',
      'src/modules/packing-receiving/services/supplierReceivingCompletionService.ts',
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
    ],
    regressionImpact:
      'Updated P10 NEW_GOODS RFID over-receipt test to assert acceptance + +N excess; added RETURN_RETAGGING excess block tests.',
  },
  {
    conflictId: 'CONFLICT-05',
    title: 'P10 Scan of Product EPC in LOST State Triggers Durable Auto-Fix First, Then Blocks Receipt',
    severity: 'HIGH',
    sources: [
      'FRS M1-F4-AC-05 (Auto-Fix LOST EPC -> ACTIVE on physical presence)',
      'P10 Draft/Scanner immediate rejection vs durable commit rule',
    ],
    resolution:
      'In P10 Scanner, tags currently LOST in activeWarehouseId are classified NEEDS_AUTO_FIX on preview and durably auto-fixed (LOST -> ACTIVE + credit ACTIVE_RFID + Audit/Discrepancy/Notification) at "Ghi nhận", then blocked from supplier receiving with exact FRS copy: "EPC đã được tự động xử lý nhưng không thể Nhập hàng (Trạng thái hiện tại: Active).".',
    implementedIn: [
      'src/services/autofix/epcAutoFixService.ts',
      'src/modules/packing-receiving/services/receivingTagEligibilityPolicy.ts',
      'src/modules/packing-receiving/state/PackingReceivingContext.tsx',
    ],
    regressionImpact:
      'Updated P10 LOST EPC test to assert Auto-Fix commit boundary + exact FRS rejection message.',
  },
  {
    conflictId: 'CONFLICT-06',
    title: 'P10 Default Receiving Location Assignment (RECEIVING-BAY-*)',
    severity: 'HIGH',
    sources: [
      'v1.9.0 P10 locationId = null assignment',
      'FRS APP-M1-F4-AC-01 Default Receiving Location requirement',
    ],
    resolution:
      'All new v2.0.0 P10 RFID completions assign Product EPC.locationId = warehouse.defaultReceivingLocationId (RECEIVING-BAY-A / RECEIVING-BAY-B / RECEIVING-BAY-KTT) and credit ACTIVE_RFID at that location; Non-RFID credits ACTIVE_NON_RFID at locationId = null. Legacy v1.9.0 EPCs keep locationId = null via v200Migration without silent rewrite.',
    implementedIn: [
      'src/data/mock/seedData.ts',
      'src/modules/packing-receiving/services/supplierReceivingCompletionService.ts',
      'src/services/repositories/v200Migration.ts',
    ],
    regressionImpact:
      'Updated P10 RFID completion tests to expect defaultReceivingLocationId instead of null.',
  },
  {
    conflictId: 'CONFLICT-07',
    title: 'P7 Disposal Operational Cancellation State Synchronization With P8/P10',
    severity: 'HIGH',
    sources: [
      'v1.9.0 P7 Product EPC DISPOSED only',
      'FRS M4-F3 Operational Cancellation cross-module state ("CANCELLED_OPERATIONAL")',
    ],
    resolution:
      'P7 completeDisposalDocument sets Product EPC lifecycle to CANCELLED_OPERATIONAL (preserving DISPOSED in legacy migrations and historical UI labels), synchronizes matching supplier batch tag to CANCELLED_OPERATIONAL (cannot be recovered in P8/P9), and deducts exact ACTIVE_RFID bucket.',
    implementedIn: [
      'src/domain/models/types.ts',
      'src/modules/epc-disposal/services/disposalCompletionService.ts',
      'src/services/repositories/v200Migration.ts',
    ],
    regressionImpact:
      'Updated P7 disposal completion assertions in p7EpcDisposal.test.ts from DISPOSED to CANCELLED_OPERATIONAL.',
  },
  {
    conflictId: 'CONFLICT-08',
    title: 'Four Distinct Inventory Accounting Types & Weighted Average Cost',
    severity: 'HIGH',
    sources: [
      'v1.9.0 generic InventoryRecord buckets',
      'FRS Inventory & Weighted Average Cost (COGS) Specification',
    ],
    resolution:
      'Formalize InventoryType = ACTIVE_RFID | ACTIVE_NON_RFID | TEMP_BRANCH | TEMP_CENTRAL; compute weightedAverageCost cleanly on goods receipt and return-retagging transfers.',
    implementedIn: [
      'src/domain/models/inventoryAccounting.ts',
      'src/modules/packing-receiving/services/supplierReceivingCompletionService.ts',
      'src/modules/transfer-out/services/transferOutService.ts',
      'src/modules/transfer-in/services/transferInService.ts',
    ],
    regressionImpact: 'Additive accounting metadata preserves legacy quantity APIs.',
  },
  {
    conflictId: 'CONFLICT-09',
    title: 'Parent Product Master & Max 1 RFID + 1 Non-RFID Child Variant Constraint',
    severity: 'MEDIUM',
    sources: [
      'FRS Master Data Cha/Con (WEB-M1-F1)',
      'Mobile SKU selection & Packing List validation',
    ],
    resolution:
      'Introduce ParentProductMaster (PARENT-A, PARENT-B, PARENT-C) and SkuLifecycleStatus (ACTIVE | DISCONTINUED | DEACTIVATED). Enforce max 1 RFID + 1 Non-RFID active child variant per Parent Product; block DEACTIVATED SKU creation/receipt in P10 & P1 while keeping DISCONTINUED readable/selectable for existing stock.',
    implementedIn: [
      'src/domain/models/parentProduct.ts',
      'src/domain/validation/domainValidation.ts',
      'src/modules/packing-receiving/services/authoritativePackingListValidator.ts',
    ],
    regressionImpact: 'Additive parentId/variantRule checks pass all legacy seed SKUs.',
  },
  {
    conflictId: 'CONFLICT-10',
    title: 'Shared Durable Auto-Fix Contract (LOST, Wrong Warehouse, Wrong Location)',
    severity: 'HIGH',
    sources: [
      'FRS M1-F4 / M2-F1 / M2-F3 / M3-F1 / M3-F2 physical presence Auto-Fix',
      'P1/P2/P3/P5/P10 scan commit boundaries',
    ],
    resolution:
      'Centralize epcAutoFixService executing inside requireDurablePersistence: (1) LOST -> ACTIVE + credit ACTIVE_RFID (P1/P2/P3/P5/P10), (2) ACTIVE at wrong warehouse -> move to activeWarehouse (P1/P3/P5) or route appropriately in P2, (3) ACTIVE at wrong location in same warehouse -> fix to scanned bin (P3/P5). All Auto-Fixes emit AuditEvent + DiscrepancyEvent + SIMULATED_NOTIFICATION.',
    implementedIn: [
      'src/services/autofix/epcAutoFixService.ts',
      'src/domain/models/evidence.ts',
    ],
    regressionImpact: 'All P1–P5 & P10 tests verify physical Auto-Fix without breaking legacy workflows.',
  },
  {
    conflictId: 'CONFLICT-11',
    title: 'FINAL-F01 Strict Durable Persistence Across Every Module Mutation',
    severity: 'HIGH',
    sources: [
      'FINAL-F01 Independent Audit Finding',
      'P7/P8/P9 strict persistence baseline',
    ],
    resolution:
      'Require { requireDurablePersistence: true } for every stateful commit across P1, P2, P3, P5, P7, P8, P9, P10 and v200Migration. Persistence failure rolls back in-memory state 100%, while storage === null preserves clean MEMORY_ONLY mode for unit tests.',
    implementedIn: [
      'src/services/repositories/mockRepository.ts',
      'src/modules/*/services/*',
    ],
    regressionImpact: 'Verified in Phase 07 failure/retry tests across all 8 mutating modules.',
  },
  {
    conflictId: 'CONFLICT-12',
    title: 'FINAL-F02 Authoritative 1:1 Packing List Integrity in P10',
    severity: 'HIGH',
    sources: [
      'FINAL-F02 Independent Audit Finding',
      'P10 SupplierReceivingEditorScreen / completion validation',
    ],
    resolution:
      'Enforce validateReceiptAgainstAuthoritativePackingList on draft reopen and completion: rejects orphaned/deleted PL lines, duplicate receipt lines per plLineId, SKU/unitCost/parent-child drift, DEACTIVATED SKUs, and invalid RETURN_RETAGGING TEMP_CENTRAL balances.',
    implementedIn: [
      'src/modules/packing-receiving/services/authoritativePackingListValidator.ts',
      'src/modules/packing-receiving/services/supplierReceivingDraftService.ts',
      'src/modules/packing-receiving/services/supplierReceivingCompletionService.ts',
    ],
    regressionImpact: 'Blocks corrupt drafts/receipts before inventory mutation.',
  },
  {
    conflictId: 'CONFLICT-13',
    title: 'FINAL-F03 Live Supplier EPC & Batch Revision Linkage Integrity',
    severity: 'HIGH',
    sources: [
      'FINAL-F03 Independent Audit Finding',
      'P8/P9 batch reopen + P10 RFID completion',
    ],
    resolution:
      'Bind reviewedCompletionSignature and completion commit validation to live batchTag.id (sourceBatchTagId), receiptState, and batch.reconciliationRevision. Preserve P10 firstReceivingDocumentId linkage across P9 reopen without breaking P10 history.',
    implementedIn: [
      'src/modules/packing-receiving/services/supplierReceivingCompletionService.ts',
      'src/modules/epc-batch/services/batchIntegrityService.ts',
      'src/modules/epc-batch/services/batchReopenService.ts',
    ],
    regressionImpact: 'Prevents stale-revision P10 completions after P9 reopen.',
  },
  {
    conflictId: 'CONFLICT-14',
    title: 'FINAL-F04 Exact Figma V2/P8/P9 Node Traceability & Non-Figma UI Tagging',
    severity: 'MEDIUM',
    sources: [
      'FINAL-F04 Independent Audit Finding',
      'P10 57-frame V2 section 1710:3429 & P8 26-frame section 429:3044',
    ],
    resolution:
      'Align MODULE_REGISTRY.P10.sourceNodeIds strictly to the 57 V2 nodes, ensure SupplierReceivingEditorScreen uses 1829:1167 for initial Non-RFID editor, preserve P8 26-node set, and mark all non-Figma FRS UI elements with data-source-node="FRS_DERIVED_UI".',
    implementedIn: [
      'src/app/ModuleRegistry.ts',
      'src/modules/packing-receiving/docs/p10Traceability.ts',
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
    ],
    regressionImpact: 'Deterministic set equality asserted by phase07FrsAlignment.test.ts.',
  },
  {
    conflictId: 'CONFLICT-15',
    title: 'Notice 1626:14 — Zero Tìm EPC Control on Raw RFID Scanner (1710:907)',
    severity: 'MEDIUM',
    sources: [
      'Figma Notice 1626:14',
      'P10 V2 ReceivingRfidScannerScreen (1710:907) vs ReceivingEpcDetailScreen (1710:1029)',
    ],
    resolution:
      'Keep raw RFID Scanner strictly free of "Tìm EPC" and contextual Radar launch; keep contextual P4 Radar ONLY on EPC Detail cards while preserving EPC Detail tab/search/Edit snapshot across round-trips.',
    implementedIn: [
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
      'src/modules/packing-receiving/state/PackingReceivingContext.tsx',
    ],
    regressionImpact: 'Verified by static FS assertion in p10PackingReceiving.test.ts.',
  },
  {
    conflictId: 'CONFLICT-16',
    title: 'FINAL-F05 Comprehensive P10 Unsaved Data Protection',
    severity: 'MEDIUM',
    sources: [
      'FINAL-F05 Independent Audit Finding',
      'P10 Scanner, Editor, EPC Detail, Quantity, Contextual Radar, Warehouse Switch',
    ],
    resolution:
      'Guard Back navigation, header navigation, and warehouse switching when active RFID scan, pending quantity edit, active EPC Detail edit snapshot, or dirty working receipt exists—prompting discard confirmation without deleting saved drafts or undoing already-committed Auto-Fixes.',
    implementedIn: [
      'src/modules/packing-receiving/services/receivingNavigationGuard.ts',
      'src/modules/packing-receiving/state/PackingReceivingContext.tsx',
      'src/App.tsx',
    ],
    regressionImpact: 'Protects operator edits across all P10 sub-routes and P4 Radar round-trips.',
  },
  {
    conflictId: 'CONFLICT-17',
    title: 'FINAL-F06 Hook Order, Post-Completion PL Detail Navigation & Filter Scope Reset',
    severity: 'MEDIUM',
    sources: [
      'FINAL-F06 Independent Audit Finding',
      'Figma V2 1710:2929 / 1710:1904 & App.tsx router state',
    ],
    resolution:
      'Evaluate all useMemo/React hooks above early returns in SupplierReceivingEditorScreen; navigate post-completion directly to updated PL Detail preserving plDetailBackOrigin; clear stale scopedReceivingPlId when entering /receiving-documents from /packing-receiving.',
    implementedIn: [
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
      'src/modules/packing-receiving/screens/PackingListDetailScreen.tsx',
      'src/App.tsx',
    ],
    regressionImpact: 'Eliminates conditional-hook React runtime errors and stale list filtering.',
  },
  {
    conflictId: 'CONFLICT-18',
    title: 'RBAC & Warehouse-Scope Enforcement Preserving Legacy Regression Calls',
    severity: 'MEDIUM',
    sources: [
      'FRS WEB-M7-F1 / WEB-M7-F2 Roles & Warehouse Scope',
      'Standalone v1.0–v1.9 service-level unit tests omitting actor role',
    ],
    resolution:
      'Enforce strict AppCapability + allowedWarehouseIds checks via ActorPermissionContext and service checkActorPermission whenever actor provides role or warehouse scope; treat actor omitted / legacy { id, name } without role metadata as SUPER_ADMIN scope for backward compatibility.',
    implementedIn: [
      'src/domain/models/permissions.ts',
      'src/state/auth/ActorPermissionContext.tsx',
      'src/modules/foundation/HomeScreen.tsx',
    ],
    regressionImpact: 'Full RBAC matrix verified without rewriting unrelated v1.x calls.',
  },
] as const;
