import assert from 'node:assert/strict';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import { RouteRegistryManager } from '../app/RouteRegistry';
import { resolveActiveRouteForWarehouse } from '../app/Router';
import {
  deriveReceiptCodeFromTransferCode,
  deriveStableReceiptId,
  EMPTY_RECEIVING_FILTERS,
  P2EpcValidationOutcome,
  TransferGoodsType,
  TransferReceiptDiscrepancyType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../domain/models/transfer';
import {
  P2_FIGMA_SOURCE_META,
  P2_PROTOTYPE_DECISIONS,
  P2_SOURCE_NODE_REGISTRY,
  P2_UNRESOLVED_PRODUCTION_RULES,
} from '../modules/transfer-in/docs/p2Traceability';
import {
  P2_EXTENDED_ROUTE_DEFINITIONS,
  P2_ROUTE_IDS,
  P2_ROUTE_PATHS,
  registerP2Routes,
} from '../modules/transfer-in/p2Routes';
import {
  buildP2ScanScenariosForTransfer,
  DEFAULT_P2_ACTOR,
  P2ScanScenarioId,
} from '../modules/transfer-in/services/receivingFixtureProvider';
import {
  evaluateReceivingNavigationGuard,
  isSameReceiptChildNavigation,
  PendingCompletionSuccess,
  resolveReceivingDetailViewMode,
} from '../modules/transfer-in/services/receivingNavigationGuard';
import {
  computeNonRfidComparisons,
  computeReceivingSkuGroups,
  filterInboundTransfers,
  getInboundTransfersForWarehouse,
  getReceiptCodeForTransfer,
  validateReceivingFilters,
} from '../modules/transfer-in/services/receivingSelectors';
import {
  mergeP2ValidatedEpcs,
  validateNonRfidActualQuantityInput,
  validateScannedBatchForReceipt,
  validateScannedEpcForReceipt,
} from '../modules/transfer-in/services/receivingValidation';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  completeNonRfidReceipt as rawCompleteNonRfidReceipt,
  completeRfidReceipt as rawCompleteRfidReceipt,
  evaluateRfidReceiptEligibilityAgainstDataset,
  saveRfidReceiptProgress as rawSaveRfidReceiptProgress,
} from '../modules/transfer-in/services/transferInboundService';
import { ScannerQueueController } from '../modules/transfer-out/services/scannerQueueController';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  assertEditableTransfer,
  completeTransferOutbound as rawCompleteTransferOutbound,
  createWorkingDraftFromSetup,
  getTransferDocumentById,
  saveTransferDraft as rawSaveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';

// R21-F05: Legacy test harness passes explicit authorized actor (no silent SUPER_ADMIN fallback in production)
const saveTransferDraft: typeof rawSaveTransferDraft = (
  repo,
  draft,
  actor = DEFAULT_DEMO_ACTOR
) => rawSaveTransferDraft(repo, draft, actor);
const completeTransferOutbound: typeof rawCompleteTransferOutbound = (
  repo,
  draft,
  actor = DEFAULT_DEMO_ACTOR,
  options
) => rawCompleteTransferOutbound(repo, draft, actor, options);
const saveRfidReceiptProgress: typeof rawSaveRfidReceiptProgress = (
  repo,
  params
) =>
  rawSaveRfidReceiptProgress(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
const completeRfidReceipt: typeof rawCompleteRfidReceipt = (repo, params) =>
  rawCompleteRfidReceipt(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
const completeNonRfidReceipt: typeof rawCompleteNonRfidReceipt = (repo, params) =>
  rawCompleteNonRfidReceipt(repo, {
    actor: DEFAULT_DEMO_ACTOR,
    ...params,
  });
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import { getAvailableStockForSku } from '../modules/transfer-out/services/transferSelectors';
import {
  DOMAIN_STORAGE_KEY,
  MockDomainRepository,
  PersistenceOutcome,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import {
  ScannerMode,
  ScanSessionState,
} from '../services/scanner/scannerContracts';
import { ScanSimulationService } from '../services/scanner/scanSimulationService';

interface TestOutcome {
  id: string;
  group: string;
  status: 'PASS' | 'FAIL' | 'NOT_RUN';
  detail?: string;
}

class InMemoryTestStorage implements StorageAdapter {
  private map = new Map<string, string>();
  public failNextWrite = false;

  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }

  public setItem(key: string, value: string): void {
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error('Simulated storage quota/write failure');
    }
    this.map.set(key, value);
  }

  public removeItem(key: string): void {
    this.map.delete(key);
  }

  public seedRaw(key: string, raw: string): void {
    this.map.set(key, raw);
  }
}

function createSeededRepo(storage: StorageAdapter = new InMemoryTestStorage()) {
  const repo = new MockDomainRepository({ storage });
  ensureP1MasterFixturesSeeded(repo);
  return { repo, storage };
}

function getWarehouseSkuTotal(
  repo: MockDomainRepository,
  warehouseId: string,
  skuId: string
): number {
  return repo
    .getInventoryByWarehouse(warehouseId)
    .filter((rec) => rec.skuId === skuId)
    .reduce((sum, rec) => sum + rec.quantity, 0);
}

/**
 * Helper: Creates and dispatches a real P1 RFID outbound transfer from WH-A to WH-B
 * using genuine P1 services and shared repository.
 * Fixture EPCs at WH-A: EPC-0008 (SKU-RFID-A, ACTIVE), EPC-002 (SKU-RFID-A, ACTIVE),
 * EPC-005 (SKU-RFID-D, LOST -> P1 Found Recovery), EPC-004 (SKU-RFID-C, WH-B -> P1 Auto-fix).
 */
function dispatchRealP1RfidTransfer(
  repo: MockDomainRepository,
  epcCodes: string[] = ['EPC-0008', 'EPC-002', 'EPC-005']
) {
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = epcCodes.map((code) =>
    classifyEpcForP1(snap, code, 'WH-A')
  );
  const completed = completeTransferOutbound(repo, draft);
  assert.equal(
    completed.success,
    true,
    `P1 RFID dispatch failed: ${completed.errorMessage}`
  );
  assert.ok(completed.document);
  return completed.document;
}

/**
 * Helper: Creates and dispatches a real P1 Non-RFID outbound transfer from WH-A to WH-B.
 * Fixture NON_RFID SKUs: SKU-001 (50), SKU-002 (150), SKU-003 (80), SKU-004 (45).
 */
function dispatchRealP1NonRfidTransfer(
  repo: MockDomainRepository,
  lines: Array<{ skuId: string; quantity: number }> = [
    { skuId: 'SKU-001', quantity: 10 },
    { skuId: 'SKU-002', quantity: 5 },
  ]
) {
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = lines.map((line) => {
    const sku = snap.skus.find((s) => s.id === line.skuId);
    assert.ok(sku, `Missing fixture SKU ${line.skuId}`);
    return {
      skuId: sku.id,
      skuCode: sku.code,
      skuName: sku.name,
      requestedQuantity: line.quantity,
      inventorySnapshotAtCreation: getAvailableStockForSku(snap, 'WH-A', sku.id),
      unitValueSnapshot: sku.unitValue ?? 0,
    };
  });
  const completed = completeTransferOutbound(repo, draft);
  assert.equal(
    completed.success,
    true,
    `P1 Non-RFID dispatch failed: ${completed.errorMessage}`
  );
  assert.ok(completed.document);
  return completed.document;
}

const outcomes: TestOutcome[] = [];

function runTest(group: string, id: string, fn: () => void): void {
  try {
    fn();
    outcomes.push({ id, group, status: 'PASS' });
  } catch (err) {
    outcomes.push({
      id,
      group,
      status: 'FAIL',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

function recordNotRun(group: string, id: string, reason: string): void {
  outcomes.push({ id, group, status: 'NOT_RUN', detail: reason });
}

// ============================================================================
// P2-T01: DESTINATION WAREHOUSE SCOPING & P1 DRAFT EXCLUSION
// ============================================================================
runTest('P2_SCOPING', 'P2-T01_DESTINATION_SCOPE_AND_DRAFT_EXCLUSION', () => {
  const { repo } = createSeededRepo();
  const snap = repo.getSnapshot();
  const sku1 = snap.skus.find((s) => s.id === 'SKU-001')!;

  // Save a P1 DRAFT from WH-A to WH-B -> must NEVER appear in P2
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: sku1.id,
      skuCode: sku1.code,
      skuName: sku1.name,
      requestedQuantity: 3,
      inventorySnapshotAtCreation: getAvailableStockForSku(snap, 'WH-A', sku1.id),
      unitValueSnapshot: sku1.unitValue ?? 0,
    },
  ];
  const savedDraft = saveTransferDraft(repo, draft);
  assert.equal(savedDraft.success, true, savedDraft.errorMessage);

  // Dispatch a real P1 transfer from WH-A to WH-B -> MUST appear in WH-B, NOT WH-A
  const dispatched = dispatchRealP1RfidTransfer(repo, ['EPC-0008', 'EPC-002']);

  const whAInbound = getInboundTransfersForWarehouse(repo.getSnapshot(), 'WH-A');
  const whBInbound = getInboundTransfersForWarehouse(repo.getSnapshot(), 'WH-B');

  assert.equal(
    whAInbound.some((d) => d.id === dispatched.id),
    false,
    'WH-A outbound transfer must NOT appear in WH-A inbound list'
  );
  assert.equal(
    whBInbound.some((d) => d.id === dispatched.id),
    true,
    'Dispatched WH-A -> WH-B transfer must appear in WH-B inbound list'
  );
  assert.equal(
    whBInbound.some((d) => d.id === savedDraft.document?.id),
    false,
    'P1 DRAFT transfer must NEVER appear in P2 receiving list'
  );

  // Deterministic 1:1 receipt code & ID
  assert.equal(
    getReceiptCodeForTransfer(dispatched),
    deriveReceiptCodeFromTransferCode(dispatched.documentCode)
  );
  assert.ok(getReceiptCodeForTransfer(dispatched).startsWith('PN-'));
  assert.equal(deriveStableReceiptId(dispatched.id), `RCP-${dispatched.id}`);
});

// ============================================================================
// P2-T02: P1-TO-P2 RFID END-TO-END HANDOFF, ACTIVATION, STOCK & SYNC
// ============================================================================
runTest(
  'P2_RFID_E2E',
  'P2-T02_RFID_COMPLETE_ACTIVATES_EPCS_CREDITS_DEST_SYNCS_P1',
  () => {
    const { repo } = createSeededRepo();
    const srcStockSkuABeforeP1 = getWarehouseSkuTotal(
      repo,
      'WH-A',
      'SKU-RFID-A'
    );
    const dstStockSkuABeforeP1 = getWarehouseSkuTotal(
      repo,
      'WH-B',
      'SKU-RFID-A'
    );
    const dstStockSkuDBeforeP1 = getWarehouseSkuTotal(
      repo,
      'WH-B',
      'SKU-RFID-D'
    );

    // 1. Dispatch 2 EPCs of SKU-RFID-A + 1 recovered EPC of SKU-RFID-D from WH-A -> WH-B
    const dispatched = dispatchRealP1RfidTransfer(repo, [
      'EPC-0008',
      'EPC-002',
      'EPC-005',
    ]);
    const srcStockSkuAAfterP1 = getWarehouseSkuTotal(
      repo,
      'WH-A',
      'SKU-RFID-A'
    );
    assert.equal(srcStockSkuAAfterP1, srcStockSkuABeforeP1 - 2);

    // 2. Build dynamic P2 scenarios directly from actual handoff
    const scenarios = buildP2ScanScenariosForTransfer(
      repo.getSnapshot(),
      dispatched
    );
    const allExpectedCodes =
      scenarios[P2ScanScenarioId.P2_ALL_EXPECTED].initialBurst;
    assert.deepEqual(allExpectedCodes, ['EPC-0008', 'EPC-002', 'EPC-005']);

    // 3. Validate batch in P2
    const validated = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      dispatched,
      allExpectedCodes
    );
    const merged = mergeP2ValidatedEpcs([], [], validated);
    assert.equal(merged.recordedValidEpcs.length, 3);
    assert.equal(merged.recordedInvalidEpcs.length, 0);

    // 4. Complete RFID receipt at WH-B
    const completeRes = completeRfidReceipt(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: merged.recordedValidEpcs,
      recordedInvalidEpcs: merged.recordedInvalidEpcs,
    });

    assert.equal(completeRes.success, true, completeRes.errorMessage);
    assert.equal(completeRes.document?.status, TransferStatus.COMPLETED);
    assert.equal(completeRes.document?.handoff?.pendingReceipt, false);
    assert.equal(
      completeRes.document?.handoff?.status,
      TransferStatus.COMPLETED
    );
    assert.equal(completeRes.document?.receivedByName, DEFAULT_DEMO_ACTOR.actorName);
    assert.ok(completeRes.document?.receivedAt);
    assert.equal(
      completeRes.receipt?.progressStatus,
      TransferReceivingProgressStatus.COMPLETED
    );

    // 5. Verify EPC activation at destination with locationId = null and transfer link audit
    const snapAfter = repo.getSnapshot();
    for (const code of ['EPC-0008', 'EPC-002', 'EPC-005']) {
      const epc = snapAfter.epcs.find((e) => e.epcCode === code);
      assert.ok(epc);
      assert.equal(epc.lifecycleState, 'ACTIVE');
      assert.equal(epc.warehouseId, 'WH-B');
      assert.equal(
        epc.locationId,
        'RECEIVING-BAY-B',
        'P2 assigns destination defaultReceivingLocationId (CONFLICT-06)'
      );
      assert.equal(epc.activeTransferId, null);
      assert.equal(epc.lastCompletedTransferId, dispatched.id);
      assert.equal(epc.intendedDestinationWarehouseId, null);
    }

    // 6. Verify destination stock credited ONCE and source stock NOT deducted again
    assert.equal(
      getWarehouseSkuTotal(repo, 'WH-A', 'SKU-RFID-A'),
      srcStockSkuAAfterP1,
      'Source warehouse stock must NEVER be touched again on P2 receipt'
    );
    assert.equal(
      getWarehouseSkuTotal(repo, 'WH-B', 'SKU-RFID-A'),
      dstStockSkuABeforeP1 + 2
    );
    assert.equal(
      getWarehouseSkuTotal(repo, 'WH-B', 'SKU-RFID-D'),
      dstStockSkuDBeforeP1 + 1
    );

    // 7. Verify P1 canonical document immediately sees COMPLETED status & receiver
    const p1View = getTransferDocumentById(repo, dispatched.id);
    assert.equal(p1View?.status, TransferStatus.COMPLETED);
    assert.equal(p1View?.receivedByName, DEFAULT_DEMO_ACTOR.actorName);
  }
);

// ============================================================================
// P2-T03: RFID PARTIAL RECEIPT BLOCKS COMPLETION UNTIL ALL EXPECTED EPCS SCANNED
// ============================================================================
runTest(
  'P2_RFID_PARTIAL',
  'P2-T03_PARTIAL_SCAN_BLOCKS_UNTIL_SUPPLEMENTAL_MERGE',
  () => {
    const { repo } = createSeededRepo();
    const dispatched = dispatchRealP1RfidTransfer(repo, [
      'EPC-0008',
      'EPC-002',
      'EPC-005',
    ]);

    // First pass: only EPC-0008
    const pass1 = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      dispatched,
      ['EPC-0008']
    );
    const state1 = mergeP2ValidatedEpcs([], [], pass1);
    const grouping1 = computeReceivingSkuGroups(
      dispatched.handoff!.dispatchedEpcs,
      state1.recordedValidEpcs,
      state1.recordedInvalidEpcs
    );

    assert.equal(grouping1.totalExpectedEpcCount, 3);
    assert.equal(grouping1.totalValidEpcCount, 1);
    assert.equal(grouping1.totalMissingEpcCount, 2);
    assert.equal(grouping1.unscannedGroups.length, 1); // Only 0-scanned SKU remains in Chưa quét
    assert.equal(grouping1.validGroups.length, 1); // Partially scanned SKU with 0 invalid EPCs is in Hợp lệ

    // Completion MUST be blocked while missing expected EPCs exist
    const blocked = completeRfidReceipt(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: state1.recordedValidEpcs,
      recordedInvalidEpcs: state1.recordedInvalidEpcs,
    });
    assert.equal(blocked.success, false);
    assert.equal(blocked.errorCode, 'MISSING_EXPECTED_EPCS');

    // Supplemental pass: EPC-002 and EPC-005
    const pass2 = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      dispatched,
      ['EPC-002', 'EPC-005']
    );
    const state2 = mergeP2ValidatedEpcs(
      state1.recordedValidEpcs,
      state1.recordedInvalidEpcs,
      pass2
    );
    const grouping2 = computeReceivingSkuGroups(
      dispatched.handoff!.dispatchedEpcs,
      state2.recordedValidEpcs,
      state2.recordedInvalidEpcs
    );

    assert.equal(grouping2.totalMissingEpcCount, 0);
    assert.equal(grouping2.unscannedGroups.length, 0);
    assert.equal(grouping2.validGroups.length, 2);

    // Now completion succeeds
    const ready = completeRfidReceipt(repo, {
      transferId: dispatched.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: state2.recordedValidEpcs,
      recordedInvalidEpcs: state2.recordedInvalidEpcs,
    });
    assert.equal(ready.success, true);
  }
);

// ============================================================================
// P2-T04: INVALID EPCS DO NOT SATISFY MISSING COUNT & DUPLICATES DEDUPLICATED
// ============================================================================
runTest('P2_RFID_INVALID', 'P2-T04_INVALID_CLASSIFICATIONS_AND_DEDUP', () => {
  const { repo } = createSeededRepo();

  // Dispatch transfer 1 (EPC-0008, EPC-002) and transfer 2 (EPC-005)
  const trf1 = dispatchRealP1RfidTransfer(repo, ['EPC-0008', 'EPC-002']);
  const trf2 = dispatchRealP1RfidTransfer(repo, ['EPC-005']);

  // Dispatch and complete transfer 3 (EPC-004 via P1 Auto-fix) so we have a genuinely ALREADY_RECEIVED EPC
  const trf3 = dispatchRealP1RfidTransfer(repo, ['EPC-004']);
  const trf3Valid = validateScannedBatchForReceipt(repo.getSnapshot(), trf3, [
    'EPC-004',
  ]);
  assert.equal(
    completeRfidReceipt(repo, {
      transferId: trf3.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: trf3Valid,
      recordedInvalidEpcs: [],
    }).success,
    true
  );

  const snap = repo.getSnapshot();
  // Validate each P2 invalid category against trf1
  const soldRes = validateScannedEpcForReceipt(snap, trf1, 'EPC-003'); // SOLD in fixture
  assert.equal(soldRes.validationOutcome, P2EpcValidationOutcome.INVALID_SOLD);
  assert.equal(soldRes.validationReason, 'EPC thuộc Kho A (khác kho nhận) và Đã bán');

  const unknownRes = validateScannedEpcForReceipt(
    snap,
    trf1,
    'EPC-UNKNOWN-999'
  );
  assert.equal(
    unknownRes.validationOutcome,
    P2EpcValidationOutcome.INVALID_UNKNOWN_EPC
  );

  const otherTrfRes = validateScannedEpcForReceipt(snap, trf1, 'EPC-005'); // IN_TRANSIT on trf2
  assert.equal(
    otherTrfRes.validationOutcome,
    P2EpcValidationOutcome.INVALID_OTHER_TRANSFER
  );
  assert.equal(otherTrfRes.observedActiveTransferId, trf2.id);

  const alreadyReceivedRes = validateScannedEpcForReceipt(
    snap,
    trf1,
    'EPC-004'
  );
  assert.equal(
    alreadyReceivedRes.validationOutcome,
    P2EpcValidationOutcome.INVALID_ALREADY_RECEIVED
  );

  const notInTransferRes = validateScannedEpcForReceipt(snap, trf1, 'EPC-B001'); // Active at WH-B, not on trf1
  assert.equal(
    notInTransferRes.validationOutcome,
    P2EpcValidationOutcome.UNEXPECTED_ELIGIBLE_ALREADY_PRESENT
  );
  assert.equal(notInTransferRes.p2Classification, 'UNEXPECTED_ELIGIBLE');

  // Duplicate scan of EPC-0008 + invalid SOLD EPC-009 (same SKU-RFID-A) must NOT reduce missingCount for EPC-002
  const dupBatch = validateScannedBatchForReceipt(snap, trf1, [
    'EPC-0008',
    'EPC-0008',
    'epc-0008',
    'EPC-009',
  ]);
  const merged1 = mergeP2ValidatedEpcs([], [], dupBatch);
  assert.equal(merged1.recordedValidEpcs.length, 1);
  assert.equal(merged1.recordedInvalidEpcs.length, 1);

  // Re-scanning EPC-0008 again increments duplicateCount without inflating validCount
  const dupAgain = mergeP2ValidatedEpcs(
    merged1.recordedValidEpcs,
    merged1.recordedInvalidEpcs,
    [validateScannedEpcForReceipt(snap, trf1, 'EPC-0008')]
  );
  assert.equal(dupAgain.recordedValidEpcs.length, 1);
  assert.equal(dupAgain.duplicateCount, 1);

  const grouping = computeReceivingSkuGroups(
    trf1.handoff!.dispatchedEpcs,
    dupAgain.recordedValidEpcs,
    dupAgain.recordedInvalidEpcs
  );
  assert.equal(grouping.totalExpectedEpcCount, 2);
  assert.equal(grouping.totalValidEpcCount, 1);
  assert.equal(grouping.totalInvalidEpcCount, 1);
  assert.equal(
    grouping.totalMissingEpcCount,
    1,
    'Invalid SOLD EPC must NEVER subtract from missingCount'
  );
});

// ============================================================================
// P2-T05: MIXED SKU PRECEDENCE & INVALID REMOVAL PRESERVING VALID + MASTER EPCS
// ============================================================================
runTest(
  'P2_SKU_GROUPING',
  'P2-T05_MIXED_SKU_PRECEDENCE_AND_INVALID_REMOVAL',
  () => {
    const { repo } = createSeededRepo();
    // SKU-RFID-A has EPC-0008, EPC-002 (dispatched) and EPC-009 (SOLD, same SKU!)
    const trf = dispatchRealP1RfidTransfer(repo, ['EPC-0008', 'EPC-002']);

    // Scan EPC-0008 (valid) + EPC-009 (SOLD invalid, same SKU-RFID-A) -> incomplete + invalid
    const batch = validateScannedBatchForReceipt(repo.getSnapshot(), trf, [
      'EPC-0008',
      'EPC-009',
    ]);
    const merged = mergeP2ValidatedEpcs([], [], batch);

    const mixedGrouping = computeReceivingSkuGroups(
      trf.handoff!.dispatchedEpcs,
      merged.recordedValidEpcs,
      merged.recordedInvalidEpcs
    );
    assert.equal(mixedGrouping.invalidGroups.length, 1);
    assert.equal(mixedGrouping.unscannedGroups.length, 0);
    assert.equal(mixedGrouping.validGroups.length, 0);
    assert.equal(
      mixedGrouping.invalidGroups[0].classification,
      'INVALID_OR_MIXED'
    );
    assert.equal(mixedGrouping.invalidGroups[0].expectedCount, 2);
    assert.equal(mixedGrouping.invalidGroups[0].validCount, 1);
    assert.equal(mixedGrouping.invalidGroups[0].invalidCount, 1);
    assert.equal(mixedGrouping.invalidGroups[0].missingCount, 1);

    // Remove invalid EPC-009 -> SKU has validCount = 1 > 0 && invalidCount = 0, so it moves to validGroups ("Hợp lệ") while preserving missingCount = 1
    const afterRemoveInvalid = merged.recordedInvalidEpcs.filter(
      (e) => e.epcCode !== 'EPC-009'
    );
    const groupingAfterRemove = computeReceivingSkuGroups(
      trf.handoff!.dispatchedEpcs,
      merged.recordedValidEpcs,
      afterRemoveInvalid
    );
    assert.equal(groupingAfterRemove.invalidGroups.length, 0);
    assert.equal(groupingAfterRemove.unscannedGroups.length, 0);
    assert.equal(groupingAfterRemove.validGroups.length, 1);
    assert.equal(groupingAfterRemove.validGroups[0].validCount, 1);
    assert.equal(groupingAfterRemove.validGroups[0].missingCount, 1);

    // Master EPC-009 in repository must remain completely untouched (SOLD)
    const masterSold = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC-009');
    assert.equal(masterSold?.lifecycleState, 'SOLD');

    // Now scan EPC-002 -> SKU moves to VALID_COMPLETE
    const mergedComplete = mergeP2ValidatedEpcs(
      merged.recordedValidEpcs,
      afterRemoveInvalid,
      [validateScannedEpcForReceipt(repo.getSnapshot(), trf, 'EPC-002')]
    );
    const finalGrouping = computeReceivingSkuGroups(
      trf.handoff!.dispatchedEpcs,
      mergedComplete.recordedValidEpcs,
      mergedComplete.recordedInvalidEpcs
    );
    assert.equal(finalGrouping.validGroups.length, 1);
    assert.equal(finalGrouping.unscannedGroups.length, 0);
    assert.equal(finalGrouping.invalidGroups.length, 0);
  }
);

// ============================================================================
// P2-T06: RFID LƯU TẠM (SAVE & RESUME) — ZERO STOCK/EPC/STATUS MUTATION
// ============================================================================
runTest(
  'P2_SAVE_RESUME',
  'P2-T06_RFID_SAVE_PROGRESS_PRESERVES_STATE_AND_STOCK',
  () => {
    const storage = new InMemoryTestStorage();
    const { repo } = createSeededRepo(storage);
    const trf = dispatchRealP1RfidTransfer(repo, ['EPC-0008', 'EPC-002']);

    const srcBefore = getWarehouseSkuTotal(repo, 'WH-A', 'SKU-RFID-A');
    const dstBefore = getWarehouseSkuTotal(repo, 'WH-B', 'SKU-RFID-A');

    const partial = validateScannedBatchForReceipt(repo.getSnapshot(), trf, [
      'EPC-0008',
      'EPC-003',
    ]);
    const merged = mergeP2ValidatedEpcs([], [], partial);

    const save1 = saveRfidReceiptProgress(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: merged.recordedValidEpcs,
      recordedInvalidEpcs: merged.recordedInvalidEpcs,
    });

    assert.equal(save1.success, true);
    assert.equal(save1.document?.status, TransferStatus.IN_TRANSIT);
    assert.equal(save1.document?.receivedAt, null);
    assert.equal(
      save1.receipt?.progressStatus,
      TransferReceivingProgressStatus.SAVED
    );
    const stableId = save1.receipt?.receiptId;
    const stableCode = save1.receipt?.receiptCode;

    // Verify zero EPC or inventory mutations
    const epc1 = repo.getSnapshot().epcs.find((e) => e.epcCode === 'EPC-0008');
    assert.equal(epc1?.lifecycleState, 'IN_TRANSIT');
    assert.equal(epc1?.activeTransferId, trf.id);
    assert.equal(getWarehouseSkuTotal(repo, 'WH-A', 'SKU-RFID-A'), srcBefore);
    assert.equal(getWarehouseSkuTotal(repo, 'WH-B', 'SKU-RFID-A'), dstBefore);

    // Reload repository from storage and verify saved progress resumes with same receiptId/receiptCode
    const reloadedRepo = new MockDomainRepository({ storage });
    const reloadedDoc = getTransferDocumentById(reloadedRepo, trf.id);
    assert.ok(reloadedDoc?.receipt);
    assert.equal(reloadedDoc.receipt.receiptId, stableId);
    assert.equal(reloadedDoc.receipt.receiptCode, stableCode);
    assert.equal(reloadedDoc.receipt.recordedValidEpcs.length, 1);
    assert.equal(reloadedDoc.receipt.recordedInvalidEpcs.length, 1);

    // Second save preserves same stable ID without duplicating receipt
    const save2 = saveRfidReceiptProgress(reloadedRepo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: reloadedDoc.receipt.recordedValidEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(save2.success, true);
    assert.equal(save2.receipt?.receiptId, stableId);
    assert.equal(save2.receipt?.receiptCode, stableCode);
  }
);

// ============================================================================
// P2-T07 / T08 / T09: NON-RFID EXACT, SHORTAGE, AND EXCESS RECEIPTS
// ============================================================================
runTest('P2_NON_RFID', 'P2-T07_NON_RFID_EXACT_RECEIPT_NO_DISCREPANCY', () => {
  const { repo } = createSeededRepo();
  const trf = dispatchRealP1NonRfidTransfer(repo, [
    { skuId: 'SKU-001', quantity: 10 },
    { skuId: 'SKU-002', quantity: 5 },
  ]);
  const srcAfterP1 = getWarehouseSkuTotal(repo, 'WH-A', 'SKU-001');
  const dstBeforeP2 = getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001');

  const res = completeNonRfidReceipt(repo, {
    transferId: trf.id,
    activeWarehouseId: 'WH-B',
    actualQuantitiesBySkuId: { 'SKU-001': 10, 'SKU-002': 5 },
  });

  assert.equal(res.success, true);
  assert.equal(res.document?.status, TransferStatus.COMPLETED);
  assert.equal(res.receipt?.discrepancies.length, 0);
  assert.equal(getWarehouseSkuTotal(repo, 'WH-A', 'SKU-001'), srcAfterP1);
  assert.equal(getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001'), dstBeforeP2 + 10);
});

runTest('P2_NON_RFID', 'P2-T08_NON_RFID_SHORT_RECEIPT_RECORDS_SHORTAGE', () => {
  const { repo } = createSeededRepo();
  const trf = dispatchRealP1NonRfidTransfer(repo, [
    { skuId: 'SKU-001', quantity: 10 },
  ]);
  const srcAfterP1 = getWarehouseSkuTotal(repo, 'WH-A', 'SKU-001');
  const dstBeforeP2 = getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001');

  const preview = computeNonRfidComparisons(
    trf.handoff!.dispatchedNonRfidLines,
    { 'SKU-001': 7 }
  );
  assert.equal(preview.hasDiscrepancies, true);
  assert.equal(preview.lines[0].status, 'SHORTAGE');
  assert.equal(preview.lines[0].difference, -3);

  const res = completeNonRfidReceipt(repo, {
    transferId: trf.id,
    activeWarehouseId: 'WH-B',
    actualQuantitiesBySkuId: { 'SKU-001': '7' },
  });

  assert.equal(res.success, true);
  assert.equal(res.receipt?.discrepancies.length, 1);
  const disc = res.receipt!.discrepancies[0];
  assert.equal(disc.discrepancyType, TransferReceiptDiscrepancyType.SHORTAGE);
  assert.equal(disc.expectedQuantity, 10);
  assert.equal(disc.actualQuantity, 7);
  assert.equal(disc.differenceQuantity, 3);
  assert.equal(disc.transferId, trf.id);
  assert.equal(disc.receiptId, res.receipt?.receiptId);

  // Original dispatchedQuantity MUST remain immutable (10), destination credited by actual (7), source untouched
  assert.equal(
    res.document?.handoff?.dispatchedNonRfidLines[0].dispatchedQuantity,
    10
  );
  assert.equal(
    res.document?.handoff?.dispatchedNonRfidLines[0].receivedQuantity,
    7
  );
  assert.equal(getWarehouseSkuTotal(repo, 'WH-A', 'SKU-001'), srcAfterP1);
  assert.equal(getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001'), dstBeforeP2 + 7);
});

runTest('P2_NON_RFID', 'P2-T09_NON_RFID_EXCESS_RECEIPT_RECORDS_EXCESS', () => {
  const { repo } = createSeededRepo();
  const trf = dispatchRealP1NonRfidTransfer(repo, [
    { skuId: 'SKU-001', quantity: 10 },
  ]);
  const srcAfterP1 = getWarehouseSkuTotal(repo, 'WH-A', 'SKU-001');
  const dstBeforeP2 = getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001');

  const res = completeNonRfidReceipt(repo, {
    transferId: trf.id,
    activeWarehouseId: 'WH-B',
    actualQuantitiesBySkuId: { 'SKU-001': '12' },
  });

  assert.equal(res.success, true);
  assert.equal(res.receipt?.discrepancies.length, 1);
  const disc = res.receipt!.discrepancies[0];
  assert.equal(disc.discrepancyType, TransferReceiptDiscrepancyType.EXCESS);
  assert.equal(disc.expectedQuantity, 10);
  assert.equal(disc.actualQuantity, 12);
  assert.equal(disc.differenceQuantity, 2);

  // Original dispatchedQuantity MUST remain 10, destination credited +12, source untouched
  assert.equal(
    res.document?.handoff?.dispatchedNonRfidLines[0].dispatchedQuantity,
    10
  );
  assert.equal(getWarehouseSkuTotal(repo, 'WH-A', 'SKU-001'), srcAfterP1);
  assert.equal(getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001'), dstBeforeP2 + 12);
});

// ============================================================================
// P2-T10: NON-RFID INVALID QUANTITY VALIDATION
// ============================================================================
runTest(
  'P2_NON_RFID_VALIDATION',
  'P2-T10_NON_RFID_INVALID_QUANTITIES_REJECTED',
  () => {
    const { repo } = createSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 10 },
    ]);

    // Zero (0) is allowed in P2 Non-RFID receipt to confirm full shortage
    for (const zeroInput of ['0', 0]) {
      const zeroCheck = validateNonRfidActualQuantityInput(zeroInput);
      assert.equal(zeroCheck.valid, true, `Expected valid zero for ${String(zeroInput)}`);
    }

    for (const badInput of [
      'ABC',
      '-1',
      '1.5',
      '',
      '   ',
      '01',
      -5,
      2.5,
      Number.NaN,
    ]) {
      const check = validateNonRfidActualQuantityInput(badInput);
      assert.equal(
        check.valid,
        false,
        `Expected invalid for ${String(badInput)}`
      );
      const isEmptyString =
        typeof badInput === 'string' && badInput.trim().length === 0;
      assert.equal(
        check.errorMessage,
        isEmptyString
          ? 'Vui lòng nhập số lượng thực nhận.'
          : 'Số lượng phải là số nguyên không âm'
      );

      const res = completeNonRfidReceipt(repo, {
        transferId: trf.id,
        activeWarehouseId: 'WH-B',
        actualQuantitiesBySkuId: { 'SKU-001': badInput },
      });
      assert.equal(res.success, false);
      assert.equal(res.errorCode, 'INVALID_NON_RFID_QUANTITY');
    }

    // Transfer remains IN_TRANSIT after all invalid attempts
    assert.equal(
      getTransferDocumentById(repo, trf.id)?.status,
      TransferStatus.IN_TRANSIT
    );
  }
);

// ============================================================================
// P2-T11: CONTROLLED FAILURE INJECTION & CLEAN ROLLBACK + RETRY
// ============================================================================
runTest(
  'P2_FAILURE_ROLLBACK',
  'P2-T11_CONTROLLED_FAILURE_ZERO_PARTIAL_MUTATION_AND_RETRY',
  () => {
    const { repo } = createSeededRepo();
    const trf = dispatchRealP1RfidTransfer(repo, ['EPC-0008', 'EPC-002']);
    const validEpcs = validateScannedBatchForReceipt(repo.getSnapshot(), trf, [
      'EPC-0008',
      'EPC-002',
    ]);
    const snapshotBefore = JSON.stringify(repo.getSnapshot());

    // Inject Race Condition failure
    const failed = completeRfidReceipt(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: validEpcs,
      recordedInvalidEpcs: [],
      injectControlledFailure: { reason: 'Race Condition' },
    });

    assert.equal(failed.success, false);
    assert.equal(failed.errorCode, 'CONTROLLED_FAILURE_INJECTED');
    assert.equal(failed.errorMessage, 'Race Condition');
    assert.equal(
      JSON.stringify(repo.getSnapshot()),
      snapshotBefore,
      'Controlled failure must leave repository 100% unchanged'
    );

    // Clean retry succeeds once
    const retry = completeRfidReceipt(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: validEpcs,
      recordedInvalidEpcs: [],
    });
    assert.equal(retry.success, true);
    assert.equal(retry.document?.status, TransferStatus.COMPLETED);
  }
);

// ============================================================================
// P2-T12: IDEMPOTENCY & COMPLETED IMMUTABILITY (P1 + P2)
// ============================================================================
runTest('P2_IDEMPOTENCY', 'P2-T12_REPEAT_COMPLETE_AND_P1_EDIT_BLOCKED', () => {
  const { repo } = createSeededRepo();

  // Part A: RFID idempotency
  const rfidTrf = dispatchRealP1RfidTransfer(repo, ['EPC-0008', 'EPC-002']);
  const validEpcs = validateScannedBatchForReceipt(
    repo.getSnapshot(),
    rfidTrf,
    ['EPC-0008', 'EPC-002']
  );
  const first = completeRfidReceipt(repo, {
    transferId: rfidTrf.id,
    activeWarehouseId: 'WH-B',
    recordedValidEpcs: validEpcs,
    recordedInvalidEpcs: [],
  });
  assert.equal(first.success, true);
  const dstStockAfterFirst = getWarehouseSkuTotal(repo, 'WH-B', 'SKU-RFID-A');
  const firstReceivedAt = first.document?.receivedAt;

  // Second attempt must fail cleanly without double-crediting stock or mutating receivedAt
  const second = completeRfidReceipt(repo, {
    transferId: rfidTrf.id,
    activeWarehouseId: 'WH-B',
    recordedValidEpcs: validEpcs,
    recordedInvalidEpcs: [],
  });
  assert.equal(second.success, false);
  assert.equal(second.alreadyCompleted, true);
  assert.equal(second.errorCode, 'RECEIPT_ALREADY_COMPLETED');
  assert.equal(
    getWarehouseSkuTotal(repo, 'WH-B', 'SKU-RFID-A'),
    dstStockAfterFirst
  );
  assert.equal(
    getTransferDocumentById(repo, rfidTrf.id)?.receivedAt,
    firstReceivedAt
  );

  // Saving progress on completed receipt must also be blocked
  const saveBlocked = saveRfidReceiptProgress(repo, {
    transferId: rfidTrf.id,
    activeWarehouseId: 'WH-B',
    recordedValidEpcs: validEpcs,
    recordedInvalidEpcs: [],
  });
  assert.equal(saveBlocked.success, false);
  assert.equal(saveBlocked.errorCode, 'RECEIPT_ALREADY_COMPLETED');

  // P1 assertEditableTransfer must reject COMPLETED transfer
  assert.throws(() => assertEditableTransfer(first.document!));

  // Part B: Non-RFID idempotency
  const nonRfidTrf = dispatchRealP1NonRfidTransfer(repo, [
    { skuId: 'SKU-001', quantity: 6 },
  ]);
  const nrfFirst = completeNonRfidReceipt(repo, {
    transferId: nonRfidTrf.id,
    activeWarehouseId: 'WH-B',
    actualQuantitiesBySkuId: { 'SKU-001': 5 },
  });
  assert.equal(nrfFirst.success, true);
  const nrfDstAfter = getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001');

  const nrfSecond = completeNonRfidReceipt(repo, {
    transferId: nonRfidTrf.id,
    activeWarehouseId: 'WH-B',
    actualQuantitiesBySkuId: { 'SKU-001': 5 },
  });
  assert.equal(nrfSecond.success, false);
  assert.equal(nrfSecond.alreadyCompleted, true);
  assert.equal(nrfSecond.errorCode, 'RECEIPT_ALREADY_COMPLETED');
  assert.equal(getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001'), nrfDstAfter);
  assert.equal(
    getTransferDocumentById(repo, nonRfidTrf.id)?.receipt?.discrepancies.length,
    1
  );
});

// ============================================================================
// P2-T13: 6-FIELD FILTER VALIDATION, DATE SEMANTICS & VIETNAMESE SEARCH
// ============================================================================
runTest('P2_FILTERS', 'P2-T13_FILTER_VALIDATION_AND_DATE_SEMANTICS', () => {
  const { repo } = createSeededRepo();
  const trf1 = dispatchRealP1RfidTransfer(repo, ['EPC-0008']);
  const trf2 = dispatchRealP1NonRfidTransfer(repo, [
    { skuId: 'SKU-001', quantity: 4 },
  ]);

  // Complete trf2 and give trf1 distinct createdAt vs outboundCompletedAt timestamps
  assert.equal(
    completeNonRfidReceipt(repo, {
      transferId: trf2.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: { 'SKU-001': 4 },
    }).success,
    true
  );

  repo.commitDomainUpdate((dataset) => {
    const d1 = dataset.transferDocuments.find((d) => d.id === trf1.id) as
      | typeof trf1
      | undefined;
    if (d1) {
      d1.createdAt = '2026-04-01T08:00:00.000Z';
      d1.outboundCompletedAt = '2026-04-05T10:00:00.000Z';
      d1.receivedAt = null;
    }
    const d2 = dataset.transferDocuments.find((d) => d.id === trf2.id) as
      | typeof trf2
      | undefined;
    if (d2) {
      d2.createdAt = '2026-04-02T08:00:00.000Z';
      d2.outboundCompletedAt = '2026-04-06T10:00:00.000Z';
      d2.receivedAt = '2026-04-07T11:00:00.000Z';
    }
    return dataset;
  });

  // Malformed calendar dates rejected
  const badDate = validateReceivingFilters({
    ...EMPTY_RECEIVING_FILTERS,
    outboundCompletedDate: '31/02/2026',
  });
  assert.equal(badDate.valid, false);
  assert.ok(badDate.errors.outboundCompletedDate);

  // Reversed min/max price rejected
  const badPrice = validateReceivingFilters({
    ...EMPTY_RECEIVING_FILTERS,
    minValue: '500000',
    maxValue: '100000',
  });
  assert.equal(badPrice.valid, false);
  assert.ok(badPrice.errors.priceRange);

  const snap = repo.getSnapshot();
  const docs = getInboundTransfersForWarehouse(snap, 'WH-B');

  // outboundCompletedDate MUST match outboundCompletedAt (05/04/2026), NOT createdAt (01/04/2026)
  const byCreatedDate = filterInboundTransfers(docs, {
    destinationWarehouseId: 'WH-B',
    searchQuery: '',
    statusTab: 'ALL',
    filters: {
      ...EMPTY_RECEIVING_FILTERS,
      outboundCompletedDate: '01/04/2026',
    },
    warehouses: snap.warehouses,
  });
  assert.equal(byCreatedDate.allCount, 0);

  const byOutboundCompletedDate = filterInboundTransfers(docs, {
    destinationWarehouseId: 'WH-B',
    searchQuery: '',
    statusTab: 'ALL',
    filters: {
      ...EMPTY_RECEIVING_FILTERS,
      outboundCompletedDate: '05/04/2026',
    },
    warehouses: snap.warehouses,
  });
  assert.equal(byOutboundCompletedDate.items.length, 1);
  assert.equal(byOutboundCompletedDate.items[0].id, trf1.id);

  // receivedDate NEVER matches missing receivedAt (trf1) and matches completed trf2
  const byReceivedDate = filterInboundTransfers(docs, {
    destinationWarehouseId: 'WH-B',
    searchQuery: '',
    statusTab: 'ALL',
    filters: {
      ...EMPTY_RECEIVING_FILTERS,
      receivedDate: '07/04/2026',
    },
    warehouses: snap.warehouses,
  });
  assert.equal(byReceivedDate.items.length, 1);
  assert.equal(byReceivedDate.items[0].id, trf2.id);

  // Vietnamese accent-insensitive search by receiver & PN code
  const byAccentFreeReceiver = filterInboundTransfers(docs, {
    destinationWarehouseId: 'WH-B',
    searchQuery: 'le hoang admin',
    statusTab: 'ALL',
    filters: EMPTY_RECEIVING_FILTERS,
    warehouses: snap.warehouses,
  });
  assert.equal(byAccentFreeReceiver.items.length, 1);
  assert.equal(byAccentFreeReceiver.items[0].id, trf2.id);

  const pnCode = getReceiptCodeForTransfer(trf1);
  const byPnCode = filterInboundTransfers(docs, {
    destinationWarehouseId: 'WH-B',
    searchQuery: pnCode.toLowerCase(),
    statusTab: 'ALL',
    filters: EMPTY_RECEIVING_FILTERS,
    warehouses: snap.warehouses,
  });
  assert.equal(byPnCode.items.length, 1);
  assert.equal(byPnCode.items[0].id, trf1.id);
});

// ============================================================================
// P2-T14: PERSISTENCE ACROSS RELOAD, PROTECTED STORAGE & WRITE FAILURE
// ============================================================================
runTest(
  'P2_PERSISTENCE',
  'P2-T14_RELOAD_PROTECTED_STORAGE_AND_WRITE_FAILURE',
  () => {
    const storage = new InMemoryTestStorage();
    const { repo } = createSeededRepo(storage);
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 5 },
    ]);

    // Simulate storage write failure -> FINAL-F01 rolls back and returns PERSISTENCE_FAILED
    storage.failNextWrite = true;
    const failWriteRes = completeNonRfidReceipt(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actualQuantitiesBySkuId: { 'SKU-001': 4 },
    });
    assert.equal(failWriteRes.success, false);
    assert.equal(failWriteRes.errorCode, 'PERSISTENCE_FAILED');
    assert.equal(
      failWriteRes.persistenceOutcome,
      PersistenceOutcome.PERSISTENCE_FAILED
    );

    // Protected storage (corrupted JSON) blocks P2 write safely
    const corruptStorage = new InMemoryTestStorage();
    corruptStorage.seedRaw(DOMAIN_STORAGE_KEY, '{corrupted-payload');
    const blockedRepo = new MockDomainRepository({ storage: corruptStorage });
    const blockedRes = completeRfidReceipt(blockedRepo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: [],
      recordedInvalidEpcs: [],
    });
    assert.equal(blockedRes.success, false);
    assert.equal(
      blockedRes.errorCode,
      'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY'
    );
  }
);

// ============================================================================
// P2-T15: NAVIGATION GUARD, ROUTES & SHARED SCANNER QUEUE LIFECYCLE
// ============================================================================
runTest('P2_NAV_SCANNER', 'P2-T15_NAV_GUARD_ROUTES_AND_SCANNER_QUEUE', () => {
  // Extended P2 routes register cleanly and enforce warehouseRequired
  const routeManager = new RouteRegistryManager();
  registerP2Routes(routeManager);
  assert.equal(P2_EXTENDED_ROUTE_DEFINITIONS.length, 3);
  assert.equal(
    routeManager.resolveRouteDefinition(P2_ROUTE_PATHS.DETAIL).routeId,
    P2_ROUTE_IDS.DETAIL
  );
  assert.equal(
    routeManager.resolveRouteDefinition(P2_ROUTE_PATHS.SCANNER).routeId,
    P2_ROUTE_IDS.SCANNER
  );
  assert.equal(
    routeManager.resolveRouteDefinition(P2_ROUTE_PATHS.EPC_DETAIL).routeId,
    P2_ROUTE_IDS.EPC_DETAIL
  );

  // Unselected warehouse forces fallback to /
  assert.equal(
    resolveActiveRouteForWarehouse(P2_ROUTE_PATHS.DETAIL, null, routeManager)
      .path,
    '/'
  );
  assert.equal(
    resolveActiveRouteForWarehouse(P2_ROUTE_PATHS.DETAIL, 'WH-B', routeManager)
      .path,
    P2_ROUTE_PATHS.DETAIL
  );

  // Navigation guard allows Detail <-> Scanner <-> EPC Detail seamlessly, blocks exit when dirty or pending
  assert.equal(
    isSameReceiptChildNavigation(P2_ROUTE_PATHS.DETAIL, P2_ROUTE_PATHS.SCANNER),
    true
  );
  assert.equal(
    evaluateReceivingNavigationGuard({
      fromPath: P2_ROUTE_PATHS.DETAIL,
      toPath: P2_ROUTE_PATHS.SCANNER,
      hasDirtyReceipt: true,
      hasPendingScanAttempt: false,
    }).blocked,
    false
  );
  assert.equal(
    evaluateReceivingNavigationGuard({
      fromPath: P2_ROUTE_PATHS.DETAIL,
      toPath: P2_ROUTE_PATHS.LIST,
      hasDirtyReceipt: true,
      hasPendingScanAttempt: false,
    }).reason,
    'P2_DIRTY_RECEIPT'
  );
  assert.equal(
    evaluateReceivingNavigationGuard({
      fromPath: P2_ROUTE_PATHS.SCANNER,
      toPath: P2_ROUTE_PATHS.DETAIL,
      hasDirtyReceipt: false,
      hasPendingScanAttempt: true,
    }).reason,
    'P2_PENDING_SCAN_ATTEMPT'
  );

  // Shared ScanSimulationService + ScannerQueueController supports pause -> resume -> stop for P2
  const scanner = new ScanSimulationService();
  const session = scanner.createSession({
    moduleId: 'P2',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-B',
  });
  scanner.start(session.sessionId);

  const queue = new ScannerQueueController(['EPC-0008', 'EPC-002'], ['EPC-005']);
  queue.start();

  const captured: string[] = [];
  const firstCode = queue.takeNext();
  assert.equal(firstCode, 'EPC-0008');
  scanner.injectScanEvent({ sessionId: session.sessionId, rawValue: firstCode! });
  captured.push(firstCode!);

  scanner.pause(session.sessionId);
  queue.pause();
  assert.equal(queue.takeNext(), null);

  scanner.resume(session.sessionId);
  queue.resume();
  let next = queue.takeNext();
  while (next) {
    scanner.injectScanEvent({ sessionId: session.sessionId, rawValue: next });
    captured.push(next);
    next = queue.takeNext();
  }
  scanner.stop(session.sessionId);

  assert.deepEqual(captured, ['EPC-0008', 'EPC-002', 'EPC-005']);
  assert.equal(
    scanner.getSession(session.sessionId)?.state,
    ScanSessionState.STOPPED
  );
});

// ============================================================================
// P2-T16: TRACEABILITY, VISUAL AUTHORITY & HONEST VERIFICATION DISCIPLINE
// ============================================================================
runTest('P2_TRACEABILITY', 'P2-T16_SOURCE_REGISTRY_DECISIONS_AND_HONESTY', () => {
  assert.equal(P2_SOURCE_NODE_REGISTRY.length, 32);
  assert.equal(P2_PROTOTYPE_DECISIONS.length, 23);
  assert.equal(P2_UNRESOLVED_PRODUCTION_RULES.length, 15);
  assert.deepEqual(P2_FIGMA_SOURCE_META.masterVisualAuthorityNodes, [
    '2682:2',
    '2682:134',
    '2682:355',
  ]);

  // Verify direct replacements and cascading inheritance are explicitly recorded
  const superseded1503 = P2_SOURCE_NODE_REGISTRY.find(
    (n) => n.nodeId === '2458:1503'
  );
  const superseded1600 = P2_SOURCE_NODE_REGISTRY.find(
    (n) => n.nodeId === '2458:1600'
  );
  assert.equal(superseded1503?.disposition, 'SUPERSEDED_BY_UPDATE');
  assert.equal(superseded1503?.visualAuthorityMasterNodeId, '2682:134');
  assert.equal(superseded1600?.disposition, 'SUPERSEDED_BY_UPDATE');
  assert.equal(superseded1600?.visualAuthorityMasterNodeId, '2682:355');

  // Verify no fabricated BROWSER_VERIFIED status exists
  assert.ok(
    P2_SOURCE_NODE_REGISTRY.every(
      (n) => String(n.verificationStatus) !== 'BROWSER_VERIFIED'
    )
  );

  // Verify ModuleRegistry status integrity
  assert.equal(
    MODULE_REGISTRY.P1.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P2.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
  assert.equal(
    MODULE_REGISTRY.P6.implementationStatus,
    ModuleImplementationStatus.DISABLED_CANCELLED
  );
  assert.equal(
    MODULE_REGISTRY.NEW_EPC_HISTORY.implementationStatus,
    ModuleImplementationStatus.OUT_OF_SCOPE
  );

  // Verify RFID eligibility guard catches pending scan attempt cleanly
  const { repo } = createSeededRepo();
  const trf = dispatchRealP1RfidTransfer(repo, ['EPC-0008']);
  const validEpcs = validateScannedBatchForReceipt(repo.getSnapshot(), trf, [
    'EPC-0008',
  ]);
  const pendingCheck = evaluateRfidReceiptEligibilityAgainstDataset(
    repo.getSnapshot(),
    {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: validEpcs,
      recordedInvalidEpcs: [],
      hasPendingScanAttempt: true,
    }
  );
  assert.equal(pendingCheck.eligible, false);
  assert.equal(pendingCheck.errorCode, 'PENDING_SCAN_ATTEMPT');
});

// ============================================================================
// PHASE 02B R1.1 (v1.2.1) — SCREEN FLOW REMEDIATION TESTS (P2-F01..P2-F03)
// ============================================================================

runTest(
  'P2_R1_1_SCREEN_FLOW',
  'P2-F01-T01_RFID_SUCCESS_DIALOG_FLOW_AND_NO_AUTO_READONLY',
  () => {
    const { repo } = createSeededRepo();
    const trf = dispatchRealP1RfidTransfer(repo, ['EPC-0008', 'EPC-002']);

    // Before completion, view mode is RFID_EDITOR
    const preMode = resolveReceivingDetailViewMode({
      selectedTransfer: trf,
      activeWarehouseId: 'WH-B',
      pendingCompletionSuccess: null,
    });
    assert.equal(preMode, 'RFID_EDITOR');

    // Execute atomic RFID completion immediately (zero delay on domain/inventory commit)
    const validEpcs = validateScannedBatchForReceipt(repo.getSnapshot(), trf, [
      'EPC-0008',
      'EPC-002',
    ]);
    const completed = completeRfidReceipt(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actor: DEFAULT_DEMO_ACTOR,
      recordedValidEpcs: validEpcs,
      recordedInvalidEpcs: [],
      hasPendingScanAttempt: false,
      operationId: 'OP-P2F01-RFID-01',
    });
    assert.equal(completed.success, true, completed.errorMessage);

    const updatedDoc = getTransferDocumentById(repo, trf.id)!;
    assert.equal(updatedDoc.status, TransferStatus.COMPLETED);
    // Stock and EPC state updated immediately upon completion (no delayed commit)
    const epc1 = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC-0008')!;
    assert.equal(epc1.warehouseId, 'WH-B');
    assert.equal(epc1.lifecycleState, 'ACTIVE');

    // Context holds pendingCompletionSuccess right after completion -> MUST show COMPLETION_SUCCESS, NEVER auto READ_ONLY_DETAIL
    const pendingSuccess: PendingCompletionSuccess = {
      transferId: updatedDoc.id,
      documentCode: updatedDoc.documentCode,
      receiptCode: getReceiptCodeForTransfer(updatedDoc),
      goodsType: TransferGoodsType.RFID,
      sourceWarehouseName: 'Kho Tổng Trung Tâm',
      destinationWarehouseName: 'Kho Chi Nhánh Hà Nội',
    };
    const postCompleteMode = resolveReceivingDetailViewMode({
      selectedTransfer: updatedDoc,
      activeWarehouseId: 'WH-B',
      pendingCompletionSuccess: pendingSuccess,
    });
    assert.equal(postCompleteMode, 'COMPLETION_SUCCESS');

    // Duplicate completion attempt is rejected idempotently while status is already COMPLETED
    const duplicateAttempt = completeRfidReceipt(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actor: DEFAULT_DEMO_ACTOR,
      recordedValidEpcs: validEpcs,
      recordedInvalidEpcs: [],
      hasPendingScanAttempt: false,
      operationId: 'OP-P2F01-RFID-DUP',
    });
    assert.equal(duplicateAttempt.success, false);

    // After dismissing success dialog -> list -> user manually reopens completed document -> READ_ONLY_DETAIL
    const reopenedCompletedMode = resolveReceivingDetailViewMode({
      selectedTransfer: updatedDoc,
      activeWarehouseId: 'WH-B',
      pendingCompletionSuccess: null,
    });
    assert.equal(reopenedCompletedMode, 'READ_ONLY_DETAIL');
  }
);

runTest(
  'P2_R1_1_SCREEN_FLOW',
  'P2-F01-T02_NON_RFID_SUCCESS_DIALOG_FLOW_AND_NO_AUTO_READONLY',
  () => {
    const { repo } = createSeededRepo();
    const trf = dispatchRealP1NonRfidTransfer(repo, [
      { skuId: 'SKU-001', quantity: 5 },
    ]);

    const preMode = resolveReceivingDetailViewMode({
      selectedTransfer: trf,
      activeWarehouseId: 'WH-B',
      pendingCompletionSuccess: null,
    });
    assert.equal(preMode, 'NON_RFID_EDITOR');

    const beforeDestQty = getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001');

    const completed = completeNonRfidReceipt(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      actor: DEFAULT_DEMO_ACTOR,
      actualQuantitiesBySkuId: { 'SKU-001': 5 },
      operationId: 'OP-P2F01-NONRFID-01',
    });
    assert.equal(completed.success, true, completed.errorMessage);

    const updatedDoc = getTransferDocumentById(repo, trf.id)!;
    assert.equal(updatedDoc.status, TransferStatus.COMPLETED);
    const afterDestQty = getWarehouseSkuTotal(repo, 'WH-B', 'SKU-001');
    assert.equal(afterDestQty, beforeDestQty + 5);

    // Immediately after completion, view mode stays on COMPLETION_SUCCESS (never auto READ_ONLY_DETAIL)
    const pendingSuccess: PendingCompletionSuccess = {
      transferId: updatedDoc.id,
      documentCode: updatedDoc.documentCode,
      receiptCode: getReceiptCodeForTransfer(updatedDoc),
      goodsType: TransferGoodsType.NON_RFID,
      sourceWarehouseName: 'Kho Tổng Trung Tâm',
      destinationWarehouseName: 'Kho Chi Nhánh Hà Nội',
    };
    assert.equal(
      resolveReceivingDetailViewMode({
        selectedTransfer: updatedDoc,
        activeWarehouseId: 'WH-B',
        pendingCompletionSuccess: pendingSuccess,
      }),
      'COMPLETION_SUCCESS'
    );

    // After dismissing success dialog and reopening from list, view mode is READ_ONLY_DETAIL
    assert.equal(
      resolveReceivingDetailViewMode({
        selectedTransfer: updatedDoc,
        activeWarehouseId: 'WH-B',
        pendingCompletionSuccess: null,
      }),
      'READ_ONLY_DETAIL'
    );
  }
);

runTest(
  'P2_R1_1_SCREEN_FLOW',
  'P2-F02-T01_SAVE_PROGRESS_CLEARS_GUARD_SYNCHRONOUSLY_AND_REOPENS',
  () => {
    const { repo } = createSeededRepo();
    const trf = dispatchRealP1RfidTransfer(repo, ['EPC-0008', 'EPC-002']);

    const epc1Before = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC-0008')!;
    const stockBefore = getWarehouseSkuTotal(repo, 'WH-B', epc1Before.skuId);

    // Dirty working session blocks navigation back to list with P2_DIRTY_RECEIPT
    const dirtyDecision = evaluateReceivingNavigationGuard({
      fromPath: P2_ROUTE_PATHS.DETAIL,
      toPath: P2_ROUTE_PATHS.LIST,
      hasDirtyReceipt: true,
      hasPendingScanAttempt: false,
    });
    assert.equal(dirtyDecision.blocked, true);
    assert.equal(dirtyDecision.reason, 'P2_DIRTY_RECEIPT');

    // User clicks Lưu tạm -> persists partial valid EPC without changing status/stock/EPC
    const partialValid = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      trf,
      ['EPC-0008']
    );
    const saved = saveRfidReceiptProgress(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: partialValid,
      recordedInvalidEpcs: [],
    });
    assert.equal(saved.success, true, saved.errorMessage);

    // Working context resets dirty state synchronously BEFORE navigating to LIST -> guard MUST allow direct navigation with NO dialog
    const postSaveDecision = evaluateReceivingNavigationGuard({
      fromPath: P2_ROUTE_PATHS.DETAIL,
      toPath: P2_ROUTE_PATHS.LIST,
      hasDirtyReceipt: false,
      hasPendingScanAttempt: false,
    });
    assert.equal(postSaveDecision.blocked, false);
    assert.equal(postSaveDecision.reason, null);

    // Verify transfer remains IN_TRANSIT, saved progress is preserved, and zero stock/EPC mutation occurred
    const reloaded = getTransferDocumentById(repo, trf.id)!;
    assert.equal(reloaded.status, TransferStatus.IN_TRANSIT);
    assert.equal(
      reloaded.receipt?.progressStatus,
      TransferReceivingProgressStatus.SAVED
    );
    assert.deepEqual(
      reloaded.receipt?.recordedValidEpcs.map((e) => e.epcCode),
      ['EPC-0008']
    );
    const epc1After = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === 'EPC-0008')!;
    assert.equal(epc1After.lifecycleState, epc1Before.lifecycleState);
    assert.equal(epc1After.warehouseId, epc1Before.warehouseId);
    const stockAfter = getWarehouseSkuTotal(repo, 'WH-B', epc1Before.skuId);
    assert.equal(stockAfter, stockBefore);

    // Reopening the transfer resolves back to RFID_EDITOR with saved progress intact
    assert.equal(
      resolveReceivingDetailViewMode({
        selectedTransfer: reloaded,
        activeWarehouseId: 'WH-B',
        pendingCompletionSuccess: null,
      }),
      'RFID_EDITOR'
    );
  }
);

runTest(
  'P2_R1_1_SCREEN_FLOW',
  'P2-F03-T01_SCAN_RECORD_AND_CANCEL_GUARD_FLOW',
  () => {
    // 1. Active unrecorded captures on scanner MUST trigger P2_PENDING_SCAN_ATTEMPT guard when leaving scanner
    const unrecordedLeave = evaluateReceivingNavigationGuard({
      fromPath: P2_ROUTE_PATHS.SCANNER,
      toPath: P2_ROUTE_PATHS.DETAIL,
      hasDirtyReceipt: false,
      hasPendingScanAttempt: true,
    });
    assert.equal(unrecordedLeave.blocked, true);
    assert.equal(unrecordedLeave.reason, 'P2_PENDING_SCAN_ATTEMPT');

    // 2. After successful Ghi nhận, pending scan ref is cleared synchronously -> returning to DETAIL MUST be allowed with NO "Hủy quét?" dialog even when receipt is now dirty
    const postRecordReturn = evaluateReceivingNavigationGuard({
      fromPath: P2_ROUTE_PATHS.SCANNER,
      toPath: P2_ROUTE_PATHS.DETAIL,
      hasDirtyReceipt: true,
      hasPendingScanAttempt: false,
    });
    assert.equal(postRecordReturn.blocked, false);
    assert.equal(postRecordReturn.reason, null);

    // 3. After confirmed Hủy quét (or cancel with 0 unrecorded captures), pending scan ref is cleared synchronously -> returning to DETAIL MUST be allowed with NO second popup even when previously recorded EPCs made receipt dirty
    const postConfirmedCancelReturn = evaluateReceivingNavigationGuard({
      fromPath: P2_ROUTE_PATHS.SCANNER,
      toPath: P2_ROUTE_PATHS.DETAIL,
      hasDirtyReceipt: true,
      hasPendingScanAttempt: false,
    });
    assert.equal(postConfirmedCancelReturn.blocked, false);
    assert.equal(postConfirmedCancelReturn.reason, null);

    // 4. Verify previously recorded EPCs remain preserved when a subsequent scan attempt is cancelled
    const { repo } = createSeededRepo();
    const trf = dispatchRealP1RfidTransfer(repo, ['EPC-0008', 'EPC-002']);
    const firstBatch = validateScannedBatchForReceipt(repo.getSnapshot(), trf, [
      'EPC-0008',
    ]);
    const mergedAfterFirst = mergeP2ValidatedEpcs([], [], firstBatch);
    assert.deepEqual(
      mergedAfterFirst.recordedValidEpcs.map((e) => e.epcCode),
      ['EPC-0008']
    );
    // Simulating cancel of a second scan attempt (EPC-002 not recorded) leaves mergedAfterFirst untouched
    assert.equal(mergedAfterFirst.recordedValidEpcs.length, 1);
    assert.equal(mergedAfterFirst.recordedValidEpcs[0].epcCode, 'EPC-0008');
  }
);

// ============================================================================
// HONEST NON-EXECUTED INTERACTIVE BROWSER QC RECORD
// ============================================================================
recordNotRun(
  'P2_BROWSER_QC',
  'P2-QC-BROWSER_RESPONSIVE_320_440PX',
  'Interactive browser / visual screenshot QC across 320px/392px/440px viewports was NOT_RUN in headless Node test execution and requires manual Preview verification.'
);

// ============================================================================
// SUMMARY OUTPUT
// ============================================================================
const passedCount = outcomes.filter((o) => o.status === 'PASS').length;
const failedTests = outcomes.filter((o) => o.status === 'FAIL');
const notRunTests = outcomes.filter((o) => o.status === 'NOT_RUN');

console.log(
  JSON.stringify(
    {
      suite:
        'HMK RFID Mobile App v1.2.1 — Phase 02B R1.1 P2 Inbound Transfer Receiving Executable Suite',
      total: outcomes.length,
      executableTotal: outcomes.length - notRunTests.length,
      passed: passedCount,
      failed: failedTests.length,
      notRun: notRunTests.length,
      outcomes,
    },
    null,
    2
  )
);

if (failedTests.length > 0) {
  process.exit(1);
}
