/**
 * Phase 07 R2.0 — Regression Test Change Register.
 * Documents every baseline test assertion legitimately updated to match FRS Master authority
 * during the v1.9.0 -> v2.0.0 upgrade. Zero unrelated regression relaxations.
 */

export interface RegressionChangeEntry {
  changeId: string;
  suiteFile: string;
  conflictId: string;
  previousAssertion: string;
  updatedAssertion: string;
  rationale: string;
}

export const REGRESSION_CHANGE_REGISTER: readonly RegressionChangeEntry[] = [
  {
    changeId: 'REG-CHG-01',
    suiteFile: 'src/docs/implementationStatus.ts (tested by src/tests/foundation.test.ts)',
    conflictId: 'CONFLICT-02',
    previousAssertion: 'warehouses.length === 2 (WH-A, WH-B)',
    updatedAssertion: 'warehouses.length === 3 (WH-A, WH-B, WH-KTT)',
    rationale: 'Central Warehouse (Kho Tổng WH-KTT) is required by FRS for branch return transfers and RETURN_RETAGGING Packing Lists.',
  },
  {
    changeId: 'REG-CHG-02',
    suiteFile: 'src/tests/p7EpcDisposal.test.ts',
    conflictId: 'CONFLICT-07',
    previousAssertion: "Completed disposal EPC status === 'DISPOSED'",
    updatedAssertion: "Completed disposal EPC status === 'CANCELLED_OPERATIONAL' (with historical DISPOSED migration preserved)",
    rationale: 'FRS M4-F3 aligns operational EPC disposal status to CANCELLED_OPERATIONAL and synchronizes linked supplier batch tags.',
  },
  {
    changeId: 'REG-CHG-03',
    suiteFile: 'src/tests/p10PackingReceiving.test.ts',
    conflictId: 'CONFLICT-03',
    previousAssertion: 'Tags in RECONCILING BATCH-001 rejected with INVALID_BATCH_NOT_COMPLETED',
    updatedAssertion: 'RECEIPT_CONFIRMED unbound tags in RECONCILING or COMPLETED warehouse batches are eligible for P10 receiving',
    rationale: 'FRS M1-F4 permits mapping confirmed tags from active RECONCILING batches as well as COMPLETED batches.',
  },
  {
    changeId: 'REG-CHG-04',
    suiteFile: 'src/tests/p10PackingReceiving.test.ts',
    conflictId: 'CONFLICT-04',
    previousAssertion: 'RFID over-receipt rejected unconditionally with RFID_EXCESS_NOT_ALLOWED',
    updatedAssertion: 'NEW_GOODS RFID over-receipt accepted with +N excess & DiscrepancyEvent; RETURN_RETAGGING excess strictly blocked',
    rationale: 'Figma V2 1710:2855/1710:2843 and FRS M1-F4 allow NEW_GOODS over-receipt while blocking over-allocation against TEMP_CENTRAL.',
  },
  {
    changeId: 'REG-CHG-05',
    suiteFile: 'src/tests/p10PackingReceiving.test.ts',
    conflictId: 'CONFLICT-05',
    previousAssertion: 'LOST product EPC rejected solely as invalid status without Auto-Fix',
    updatedAssertion: 'LOST product EPC classified NEEDS_AUTO_FIX on preview, Auto-Fixed to ACTIVE on Ghi nhận commit, and rejected with exact FRS copy "EPC đã được tự động xử lý nhưng không thể Nhập hàng (Trạng thái hiện tại: Active)."',
    rationale: 'FRS M1-F4-AC-05 requires durable Auto-Fix of physical LOST tags prior to receiving rejection.',
  },
  {
    changeId: 'REG-CHG-06',
    suiteFile: 'src/tests/p10PackingReceiving.test.ts',
    conflictId: 'CONFLICT-06',
    previousAssertion: 'Newly mapped P10 Product EPC locationId === null',
    updatedAssertion: 'Newly mapped P10 Product EPC locationId === warehouse.defaultReceivingLocationId (e.g. RECEIVING-BAY-A)',
    rationale: 'FRS APP-M1-F4-AC-01 mandates assigning received RFID tags to warehouse default receiving bay location.',
  },
  {
    changeId: 'REG-CHG-07',
    suiteFile: 'src/tests/p10PackingReceiving.test.ts',
    conflictId: 'CONFLICT-14 / FINAL-F04',
    previousAssertion: '60-node list check on MODULE_REGISTRY.P10.sourceNodeIds',
    updatedAssertion: 'Exact 57-frame authoritative Figma V2 section 1710:3429 set equality on MODULE_REGISTRY.P10.sourceNodeIds and P10_V2_SOURCE_COVERAGE_MATRIX',
    rationale: 'FINAL-F04 removed 3 extra/legacy references so MODULE_REGISTRY matches the exact 57 V2 nodes.',
  },
  {
    changeId: 'REG-CHG-08',
    suiteFile: 'src/tests/p1TransferOut.test.ts',
    conflictId: 'FINAL-F01',
    previousAssertion: 'completeTransferOutbound threw uncaught persistence exception on storage write failure',
    updatedAssertion: 'completeTransferOutbound returns { success: false, errorCode: "PERSISTENCE_FAILED" } with zero domain mutation',
    rationale: 'FINAL-F01 requires structured PERSISTENCE_FAILED rollback semantics across all mutations.',
  },
  {
    changeId: 'REG-CHG-09',
    suiteFile: 'src/tests/p2TransferIn.test.ts',
    conflictId: 'CONFLICT-06 / CONFLICT-12 / FINAL-F01',
    previousAssertion: 'P2 RFID receipt left locationId=null, required >0 integer quantities, used single-reason rejection, and classified dest ACTIVE EPC outside transfer as INVALID_NOT_IN_TRANSFER',
    updatedAssertion: 'P2 RFID receipt assigns locationId=RECEIVING-BAY-B, accepts 0 integer actual quantities, classifies dest ACTIVE EPC outside transfer as UNEXPECTED_ELIGIBLE_ALREADY_PRESENT, surfaces dual foreign+status reasons, and returns PERSISTENCE_FAILED cleanly',
    rationale: 'FRS M1-F6 / APP-M2-F2-AE-08 aligns default receiving bay assignment, 3-way scan classification, zero-receipt handling, and structured rollback.',
  },
  {
    changeId: 'REG-CHG-10',
    suiteFile: 'src/tests/p3LocationTransfer.test.ts',
    conflictId: 'CONFLICT-06',
    previousAssertion: '2 rooms and 4 leaf bins in WH-A / WH-B',
    updatedAssertion: '3 rooms and 5 leaf bins in WH-A / WH-B including default 3-tier receiving bay (RECEIVING-BAY-A / RECEIVING-BAY-B)',
    rationale: 'Every warehouse has an authoritative 3-tier receiving bay location tree in seedData.',
  },
  {
    changeId: 'REG-CHG-11',
    suiteFile: 'src/tests/p4EpcRadar.test.ts',
    conflictId: 'CONFLICT-06',
    previousAssertion: 'formatNotActiveAtWarehouseWarning asserted raw uppercase SOLD string and ignored RECEIVING-BAY-B',
    updatedAssertion: 'formatNotActiveAtWarehouseWarning formats Vietnamese label and P4 checks updated RECEIVING-BAY-B path',
    rationale: 'Aligns P4 warning copy with localized lifecycle labels and warehouse receiving bay paths.',
  },
  {
    changeId: 'REG-CHG-12',
    suiteFile: 'src/tests/p5Stocktake.test.ts',
    conflictId: 'CONFLICT-08 / APP-M2-F3-AE-11',
    previousAssertion: 'P5 completion transitioned immediately to COMPLETED and left unobserved expected EPCs ACTIVE',
    updatedAssertion: 'P5 completion transitions to SUBMITTED_FOR_APPROVAL (Gửi duyệt) and marks still-ACTIVE unobserved EPCs LOST (-1 ACTIVE_RFID)',
    rationale: 'FRS M2-F3 mandates approval workflow submission and shortage reconciliation on missing EPCs.',
  },
  {
    changeId: 'REG-CHG-13',
    suiteFile: 'src/tests/p7EpcDisposal.test.ts',
    conflictId: 'CONFLICT-09',
    previousAssertion: 'P7 validated WH-B ACTIVE EPCs as VALID_ACTIVE_OTHER_WAREHOUSE in WH-A',
    updatedAssertion: 'P7 rejects foreign-warehouse ACTIVE/LOST EPCs with INVALID_FOREIGN_WAREHOUSE (no cross-warehouse disposal)',
    rationale: 'FRS M4-F3 restricts P7 disposal to current warehouse ACTIVE or origin-eligible LOST EPCs.',
  },
  {
    changeId: 'REG-CHG-14',
    suiteFile: 'src/tests/p1TransferOut.test.ts .. p10PackingReceiving.test.ts, phase07FrsAlignment.test.ts',
    conflictId: 'R21-F05',
    previousAssertion: 'Protected service tests omitted actor or passed unregistered legacy DEFAULT_P2_ACTOR, relying on implicit SUPER_ADMIN fallback',
    updatedAssertion: 'All protected service calls explicitly pass registered DEFAULT_DEMO_ACTOR (ACTOR-SUPER-ADMIN); missing/unregistered/escalated actors are strictly rejected by checkActorPermission',
    rationale: 'Phase 07 R2.1 (R21-F05) eliminates silent SUPER_ADMIN fallback and enforces strict registered actor resolution across all business mutations.',
  },
  {
    changeId: 'REG-CHG-15',
    suiteFile: 'src/tests/phase07FrsAlignment.test.ts (P7R2-T10)',
    conflictId: 'R21-F01',
    previousAssertion: 'P7R2-T10 seeded PL-RET-E2E-01 with hardcoded TRF-RET-SEED-KTT-01 (a Non-RFID seed transfer) instead of the RFID RETURN_TRANSFER created inside the test',
    updatedAssertion: 'P7R2-T10 creates and receives the RFID RETURN_TRANSFER first, then links PL-RET-E2E-01 returnAllocations to that actual completed transfer and line ID',
    rationale: 'Phase 07 R2.1 (R21-F01) validates exact RETURN_TRANSFER document/line provenance, SKU, goodsType, and exact sourceReferenceId TEMP_CENTRAL balance.',
  },
] as const;
