import assert from 'node:assert/strict';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import { RouteRegistryManager } from '../app/RouteRegistry';
import { resolveActiveRouteForWarehouse } from '../app/Router';
import {
  EMPTY_TRANSFER_FILTERS,
  P1EpcValidationOutcome,
  PendingCorrectionIntent,
  TransferGoodsType,
  TransferStatus,
} from '../domain/models/transfer';
import {
  P1_PROTOTYPE_DECISIONS,
  P1_SOURCE_COVERAGE_MATRIX,
  P1_UNRESOLVED_PRODUCTION_RULES,
} from '../modules/transfer-out/docs/p1Traceability';
import {
  P1_EXTENDED_ROUTE_DEFINITIONS,
  P1_ROUTE_IDS,
  P1_ROUTE_PATHS,
  registerP1Routes,
} from '../modules/transfer-out/p1Routes';
import {
  evaluateTransferNavigationGuard,
  isSameTransferChildNavigation,
  shouldConfirmReplaceWorkingDraft,
} from '../modules/transfer-out/services/navigationGuard';
import { ScannerQueueController } from '../modules/transfer-out/services/scannerQueueController';
import {
  ensureP1MasterFixturesSeeded,
  P1_SCAN_SCENARIOS,
  P1ScanScenarioId,
} from '../modules/transfer-out/services/transferFixtureProvider';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  assertEditableTransfer,
  completeTransferOutbound as rawCompleteTransferOutbound,
  createWorkingDraftFromDocument,
  createWorkingDraftFromSetup,
  evaluateCompletionEligibility,
  getTransferDocumentById,
  getTransferDocumentsFromDataset,
  saveTransferDraft as rawSaveTransferDraft,
  validateCreateSetup,
  validateNonRfidQuantity,
} from '../modules/transfer-out/services/transferOutboundService';

// R21-F05: Legacy test harness passes explicit authorized actor (no silent SUPER_ADMIN fallback in production)
const saveTransferDraft: typeof rawSaveTransferDraft = (
  repository,
  workingDraft,
  actor = DEFAULT_DEMO_ACTOR
) => rawSaveTransferDraft(repository, workingDraft, actor);

const completeTransferOutbound: typeof rawCompleteTransferOutbound = (
  repository,
  workingDraft,
  actor = DEFAULT_DEMO_ACTOR,
  options
) => rawCompleteTransferOutbound(repository, workingDraft, actor, options);
import {
  classifyEpcForP1,
  p1TransferScanValidator,
} from '../modules/transfer-out/services/transferScanValidator';
import {
  computeTransferTotals,
  filterTransferDocuments,
  flattenRfidLines,
  formatCountTwoDigits,
  formatVnd,
  getAvailableStockForSku,
  getEligibleNonRfidCatalog,
  groupRecordedEpcsBySku,
  validateTransferFilters,
} from '../modules/transfer-out/services/transferSelectors';
import {
  DOMAIN_STORAGE_KEY,
  MockDomainRepository,
  PersistenceOutcome,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import {
  ScannerMode,
  ScanSessionState,
  ScanValidationOutcome,
} from '../services/scanner/scannerContracts';
import {
  InvalidScanStateTransitionError,
  ScanSimulationService,
} from '../services/scanner/scanSimulationService';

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
      throw new Error('Simulated storage write failure');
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

function createSeededP1Repo(storage: StorageAdapter = new InMemoryTestStorage()) {
  const repo = new MockDomainRepository({ storage });
  const seed = ensureP1MasterFixturesSeeded(repo);
  assert.equal(seed.seededNow, true);
  // Idempotent second call must not re-seed or duplicate
  const second = ensureP1MasterFixturesSeeded(repo);
  assert.equal(second.seededNow, false);
  return { repo, storage };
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
// P1-QC-01..P1-QC-03: ROUTES, WAREHOUSE GUARD, INITIAL EMPTY LIST & SETUP
// ============================================================================
runTest('P1_ROUTING_SETUP', 'P1-QC-01_ROUTES_AND_WAREHOUSE_GUARD', () => {
  const routeReg = new RouteRegistryManager();
  registerP1Routes(routeReg);
  // Idempotent re-registration must not throw
  registerP1Routes(routeReg);

  assert.equal(
    routeReg.listExtendedModuleRoutes().length,
    P1_EXTENDED_ROUTE_DEFINITIONS.length
  );

  for (const path of Object.values(P1_ROUTE_PATHS)) {
    const blocked = resolveActiveRouteForWarehouse(path, null, routeReg);
    assert.equal(blocked.path, '/');
    const allowed = resolveActiveRouteForWarehouse(path, 'WH-A', routeReg);
    assert.equal(allowed.path, path);
    assert.equal(allowed.moduleId, 'P1');
  }

  assert.equal(
    MODULE_REGISTRY.P1.implementationStatus,
    ModuleImplementationStatus.IMPLEMENTED
  );
});

runTest('P1_ROUTING_SETUP', 'P1-QC-02_INITIAL_LIST_EMPTY_ZERO_COUNTS', () => {
  const { repo } = createSeededP1Repo();
  const docs = getTransferDocumentsFromDataset(repo.getSnapshot());
  assert.equal(docs.length, 0);

  const filtered = filterTransferDocuments(docs, {
    sourceWarehouseId: 'WH-A',
    searchQuery: '',
    statusTab: 'ALL',
    filters: EMPTY_TRANSFER_FILTERS,
    warehouses: repo.getWarehouses(),
  });
  assert.equal(filtered.allCount, 0);
  assert.equal(filtered.draftCount, 0);
  assert.equal(filtered.inTransitCount, 0);
  assert.equal(formatCountTwoDigits(filtered.allCount), '00');
});

runTest('P1_ROUTING_SETUP', 'P1-QC-03_SETUP_VALIDATION_DISTINCT_WAREHOUSES', () => {
  const { repo } = createSeededP1Repo();
  const missingDest = validateCreateSetup(
    repo,
    'WH-A',
    '',
    TransferGoodsType.RFID
  );
  assert.equal(missingDest.valid, false);
  assert.equal(missingDest.errorCode, 'INVALID_DESTINATION_WAREHOUSE');

  const sameWh = validateCreateSetup(
    repo,
    'WH-A',
    'WH-A',
    TransferGoodsType.RFID
  );
  assert.equal(sameWh.valid, false);
  assert.equal(sameWh.errorCode, 'SAME_SOURCE_AND_DESTINATION');

  const okRfid = validateCreateSetup(
    repo,
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  assert.equal(okRfid.valid, true);

  const okNormal = validateCreateSetup(
    repo,
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  assert.equal(okNormal.valid, true);
});

// ============================================================================
// P1-QC-04..P1-QC-10: SCANNER LIFECYCLE, CLASSIFICATION, DEDUP, PAUSE/RESUME
// ============================================================================
runTest('P1_RFID_SCANNER', 'P1-QC-04_SCANNER_PAUSE_RESUME_STOP_CANCEL_CONTRACT', () => {
  const scanner = new ScanSimulationService();
  const s = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-A',
  });
  assert.equal(s.state, ScanSessionState.IDLE);
  assert.equal(scanner.start(s.sessionId).state, ScanSessionState.SCANNING);
  // Dừng Quét -> PAUSED
  assert.equal(scanner.pause(s.sessionId).state, ScanSessionState.PAUSED);
  // Tiếp tục Quét -> SCANNING
  assert.equal(scanner.resume(s.sessionId).state, ScanSessionState.SCANNING);
  // Ghi nhận -> STOPPED (terminal)
  assert.equal(scanner.stop(s.sessionId).state, ScanSessionState.STOPPED);
  // Cannot resume or cancel after terminal STOPPED
  assert.throws(
    () => scanner.resume(s.sessionId),
    InvalidScanStateTransitionError
  );
  assert.throws(
    () => scanner.cancel(s.sessionId),
    InvalidScanStateTransitionError
  );
});

runTest('P1_RFID_SCANNER', 'P1-QC-05_MIXED_SCAN_CLASSIFICATION_RULES', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();

  const standard = classifyEpcForP1(snap, 'EPC-0008', 'WH-A');
  assert.equal(standard.validationOutcome, P1EpcValidationOutcome.VALID_STANDARD);
  assert.equal(standard.displayBadge, 'Hợp lệ');
  assert.equal(standard.pendingCorrectionIntent, PendingCorrectionIntent.NONE);

  const wrongWh = classifyEpcForP1(snap, 'EPC-004', 'WH-A');
  assert.equal(
    wrongWh.validationOutcome,
    P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION
  );
  assert.equal(wrongWh.displayBadge, 'Auto-fix sai kho');
  assert.equal(wrongWh.validationReason, 'Active nhưng thuộc Kho B');
  assert.equal(
    wrongWh.pendingCorrectionIntent,
    PendingCorrectionIntent.AUTO_FIX_WRONG_WAREHOUSE
  );

  const lostFound = classifyEpcForP1(snap, 'EPC-005', 'WH-A');
  assert.equal(
    lostFound.validationOutcome,
    P1EpcValidationOutcome.VALID_WITH_LOST_RECOVERY
  );
  assert.equal(lostFound.displayBadge, 'Đã tìm thấy');
  assert.equal(
    lostFound.pendingCorrectionIntent,
    PendingCorrectionIntent.LOST_RECOVERY_TO_ACTIVE
  );

  const sold = classifyEpcForP1(snap, 'EPC-003', 'WH-A');
  assert.equal(sold.validationOutcome, P1EpcValidationOutcome.INVALID_SOLD);
  assert.equal(sold.validationReason, 'Đã bán');

  const unknown = classifyEpcForP1(snap, 'EPC-UNKNOWN-404', 'WH-A');
  assert.equal(
    unknown.validationOutcome,
    P1EpcValidationOutcome.INVALID_UNKNOWN_EPC
  );

  const inTransit = classifyEpcForP1(snap, 'EPC-010', 'WH-A');
  assert.equal(
    inTransit.validationOutcome,
    P1EpcValidationOutcome.INVALID_ALREADY_IN_TRANSIT
  );
});

runTest('P1_RFID_SCANNER', 'P1-QC-06_VALIDATOR_ADAPTER_READ_ONLY', () => {
  const { repo } = createSeededP1Repo();
  const snapBefore = JSON.stringify(repo.getSnapshot());
  const scanner = new ScanSimulationService();
  const session = scanner.createSession({
    moduleId: 'P1',
    mode: ScannerMode.RFID,
    warehouseId: 'WH-A',
  });
  scanner.start(session.sessionId);
  const evt = scanner.injectScanEvent({
    sessionId: session.sessionId,
    rawValue: 'EPC-004',
  });

  const validation = p1TransferScanValidator.validate({
    moduleId: 'P1',
    warehouseContext: { warehouseId: 'WH-A' },
    documentContext: {
      dataset: repo.getSnapshot(),
      sourceWarehouseId: 'WH-A',
    },
    scanEvent: evt,
  });

  assert.equal(validation.outcome, ScanValidationOutcome.VALID);
  assert.equal(
    validation.reasonCode,
    P1EpcValidationOutcome.VALID_WITH_WAREHOUSE_CORRECTION
  );
  assert.equal(JSON.stringify(repo.getSnapshot()), snapBefore);
});

runTest('P1_RFID_SCANNER', 'P1-QC-07_DUPLICATE_SCAN_DEDUPLICATION', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  const codes = [
    ...P1_SCAN_SCENARIOS[P1ScanScenarioId.P1_DUPLICATE_SCAN].initialBurst,
    ...P1_SCAN_SCENARIOS[P1ScanScenarioId.P1_DUPLICATE_SCAN].resumeBurst,
  ];

  const dedupedMap = new Map<string, ReturnType<typeof classifyEpcForP1>>();
  for (const code of codes) {
    const key = code.toUpperCase();
    if (!dedupedMap.has(key)) {
      dedupedMap.set(key, classifyEpcForP1(snap, code, 'WH-A'));
    }
  }
  assert.equal(dedupedMap.size, 2);
});

runTest('P1_RFID_SCANNER', 'P1-QC-08_SKU_GROUPING_AND_MIXED_SAME_SKU', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  // SKU-RFID-A has 2 valid (EPC-0008, EPC-002) and 1 invalid (EPC-009)
  const mixedEpcs = ['EPC-0008', 'EPC-002', 'EPC-009'].map((c) =>
    classifyEpcForP1(snap, c, 'WH-A')
  );

  const grouped = groupRecordedEpcsBySku(mixedEpcs);
  assert.equal(grouped.validGroups.length, 0);
  assert.equal(grouped.invalidGroups.length, 1);
  assert.equal(grouped.invalidGroups[0].skuCode, 'SKU-RFID-A');
  assert.equal(grouped.invalidGroups[0].validCount, 2);
  assert.equal(grouped.invalidGroups[0].invalidCount, 1);

  // Removing invalid EPC-009 moves SKU-RFID-A cleanly into validGroups with 2 valid EPCs
  const resolved = mixedEpcs.filter((e) => e.epcCode !== 'EPC-009');
  const groupedAfter = groupRecordedEpcsBySku(resolved);
  assert.equal(groupedAfter.invalidGroups.length, 0);
  assert.equal(groupedAfter.validGroups.length, 1);
  assert.equal(groupedAfter.validGroups[0].validCount, 2);
  assert.equal(groupedAfter.validGroups[0].invalidCount, 0);
});

runTest('P1_RFID_SCANNER', 'P1-QC-09_FULL_MIXED_DEMO_GROUPING_COUNTS', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  const demoCodes = [
    ...P1_SCAN_SCENARIOS[P1ScanScenarioId.P1_MIXED_SCAN_DEMO].initialBurst,
    ...P1_SCAN_SCENARIOS[P1ScanScenarioId.P1_MIXED_SCAN_DEMO].resumeBurst,
  ];
  const classified = demoCodes.map((c) => classifyEpcForP1(snap, c, 'WH-A'));
  const grouped = groupRecordedEpcsBySku(classified);

  // 3 pure valid SKUs (SKU-RFID-A: 2, SKU-RFID-C: 1, SKU-RFID-D: 1) & 1 invalid SKU (SKU-RFID-B: 1)
  assert.equal(grouped.validGroups.length, 3);
  assert.equal(grouped.invalidGroups.length, 1);
  assert.equal(grouped.totalValidEpcCount, 4);
  assert.equal(grouped.totalInvalidEpcCount, 1);
});

runTest('P1_RFID_SCANNER', 'P1-QC-10_COMPLETION_BLOCKED_BY_INVALID_OR_PENDING_SCAN', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );

  // Empty blocked
  const emptyCheck = evaluateCompletionEligibility(repo, draft);
  assert.equal(emptyCheck.eligible, false);
  assert.equal(emptyCheck.errorCode, 'NO_VALID_ITEMS');

  // Invalid EPC blocks completion
  draft.recordedEpcs = ['EPC-0008', 'EPC-003'].map((c) =>
    classifyEpcForP1(snap, c, 'WH-A')
  );
  const invalidCheck = evaluateCompletionEligibility(repo, draft);
  assert.equal(invalidCheck.eligible, false);
  assert.equal(invalidCheck.errorCode, 'HAS_INVALID_EPCS');

  // Pending scan attempt blocks completion even with valid EPCs
  draft.recordedEpcs = [classifyEpcForP1(snap, 'EPC-0008', 'WH-A')];
  const pendingScanCheck = evaluateCompletionEligibility(repo, draft, {
    hasPendingScanAttempt: true,
  });
  assert.equal(pendingScanCheck.eligible, false);
  assert.equal(pendingScanCheck.errorCode, 'PENDING_SCAN_ATTEMPT_ACTIVE');
});

// ============================================================================
// P1-QC-11..P1-QC-16: RFID DRAFT SAVE, REOPEN, ATOMIC COMPLETION, ACCOUNTING
// ============================================================================
runTest('P1_RFID_LIFECYCLE', 'P1-QC-11_SAVE_RFID_DRAFT_WITH_INVALID_NO_STOCK_MUTATION', () => {
  const { repo } = createSeededP1Repo();
  const snapBefore = repo.getSnapshot();
  const stockBefore = getAvailableStockForSku(snapBefore, 'WH-A', 'SKU-RFID-A');

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = ['EPC-0008', 'EPC-003'].map((c) =>
    classifyEpcForP1(snapBefore, c, 'WH-A')
  );

  const saved = saveTransferDraft(repo, draft);
  assert.equal(saved.success, true);
  assert.equal(saved.persistenceOutcome, PersistenceOutcome.DURABLY_PERSISTED);
  assert.equal(saved.document?.status, TransferStatus.DRAFT);
  assert.equal(saved.document?.documentCode, 'PC-0001');

  // Draft save MUST NOT mutate inventory or EPC states
  const snapAfter = repo.getSnapshot();
  assert.equal(
    getAvailableStockForSku(snapAfter, 'WH-A', 'SKU-RFID-A'),
    stockBefore
  );
  const epc0008 = snapAfter.epcs.find((e) => e.epcCode === 'EPC-0008');
  assert.equal(epc0008?.lifecycleState, 'ACTIVE');
  assert.equal(epc0008?.warehouseId, 'WH-A');
});

runTest('P1_RFID_LIFECYCLE', 'P1-QC-12_REOPEN_DRAFT_PRESERVES_CODE_ON_UPDATE', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = ['EPC-0008', 'EPC-003'].map((c) =>
    classifyEpcForP1(snap, c, 'WH-A')
  );
  const saved1 = saveTransferDraft(repo, draft);
  assert.ok(saved1.document);

  const reopened = createWorkingDraftFromDocument(
    saved1.document,
    repo.getSnapshot()
  );
  reopened.recordedEpcs = reopened.recordedEpcs.filter(
    (e) => e.epcCode !== 'EPC-003'
  );
  const saved2 = saveTransferDraft(repo, reopened);
  assert.equal(saved2.success, true);
  assert.equal(saved2.document?.id, saved1.document.id);
  assert.equal(saved2.document?.documentCode, 'PC-0001');
  assert.equal(flattenRfidLines(saved2.document!.rfidLines).length, 1);
});

runTest('P1_RFID_LIFECYCLE', 'P1-QC-13_ATOMIC_RFID_COMPLETION_AND_COHERENT_ACCOUNTING', () => {
  const { repo } = createSeededP1Repo();
  const snapBefore = repo.getSnapshot();

  // Baseline stocks before completion:
  // WH-A SKU-RFID-A = 2 (EPC-0008, EPC-002)
  // WH-B SKU-RFID-C = 1 (EPC-004 wrong warehouse)
  // EPC-005 (SKU-RFID-D) is LOST -> 0 stock record, 0 deduction on completion
  assert.equal(getAvailableStockForSku(snapBefore, 'WH-A', 'SKU-RFID-A'), 2);
  assert.equal(getAvailableStockForSku(snapBefore, 'WH-B', 'SKU-RFID-C'), 1);

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = ['EPC-0008', 'EPC-002', 'EPC-004', 'EPC-005'].map((c) =>
    classifyEpcForP1(snapBefore, c, 'WH-A')
  );

  const completed = completeTransferOutbound(repo, draft);
  assert.equal(completed.success, true);
  assert.equal(completed.persistenceOutcome, PersistenceOutcome.DURABLY_PERSISTED);
  assert.ok(completed.document);
  assert.equal(completed.document.status, TransferStatus.IN_TRANSIT);
  assert.ok(completed.document.outboundCompletedAt);
  assert.equal(completed.document.receivedByName, null);
  assert.equal(completed.document.receivedAt, null);

  const snapAfter = repo.getSnapshot();
  // WH-A SKU-RFID-A decremented by 2 -> 0
  assert.equal(getAvailableStockForSku(snapAfter, 'WH-A', 'SKU-RFID-A'), 0);
  // WH-B SKU-RFID-C decremented by 1 -> 0 (only actual counted warehouse deducted)
  assert.equal(getAvailableStockForSku(snapAfter, 'WH-B', 'SKU-RFID-C'), 0);
  // Destination warehouse WH-B must NOT receive credit on outbound completion
  assert.equal(getAvailableStockForSku(snapAfter, 'WH-B', 'SKU-RFID-A'), 1);

  // All 4 EPCs transitioned atomically to IN_TRANSIT with activeTransferId
  for (const code of ['EPC-0008', 'EPC-002', 'EPC-004', 'EPC-005']) {
    const epc = snapAfter.epcs.find((e) => e.epcCode === code);
    assert.equal(epc?.lifecycleState, 'IN_TRANSIT');
    assert.equal(epc?.warehouseId, null);
    assert.equal(epc?.locationId, null);
    assert.equal(epc?.activeTransferId, completed.document.id);
    assert.equal(epc?.lastKnownSourceWarehouseId, 'WH-A');
    assert.equal(epc?.intendedDestinationWarehouseId, 'WH-B');
  }

  // Verify P2 handoff payload
  assert.ok(completed.document.handoff);
  assert.equal(completed.document.handoff.pendingReceipt, true);
  assert.equal(completed.document.handoff.dispatchedEpcs.length, 4);
  const autoFixItem = completed.document.handoff.dispatchedEpcs.find(
    (d) => d.epcCode === 'EPC-004'
  );
  assert.equal(
    autoFixItem?.correctionApplied,
    PendingCorrectionIntent.AUTO_FIX_WRONG_WAREHOUSE
  );
  assert.equal(autoFixItem?.originalObservedWarehouseId, 'WH-B');
  const lostItem = completed.document.handoff.dispatchedEpcs.find(
    (d) => d.epcCode === 'EPC-005'
  );
  assert.equal(
    lostItem?.correctionApplied,
    PendingCorrectionIntent.LOST_RECOVERY_TO_ACTIVE
  );
});

runTest('P1_RFID_LIFECYCLE', 'P1-QC-14_DUPLICATE_DISPATCH_AND_READONLY_GUARD', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = [classifyEpcForP1(snap, 'EPC-0008', 'WH-A')];
  const completed = completeTransferOutbound(repo, draft);
  assert.ok(completed.document);

  // Service-layer read-only guard throws
  assert.throws(() => assertEditableTransfer(completed.document!));

  // Attempting to save draft over IN_TRANSIT doc rejected
  const saveOver = saveTransferDraft(repo, {
    ...draft,
    documentId: completed.document.id,
    documentCode: completed.document.documentCode,
  });
  assert.equal(saveOver.success, false);
  assert.equal(saveOver.errorCode, 'READ_ONLY_TRANSFER_MUTATION_NOT_ALLOWED');

  // Attempting duplicate dispatch over IN_TRANSIT doc rejected
  const dupDispatch = completeTransferOutbound(repo, {
    ...draft,
    documentId: completed.document.id,
    documentCode: completed.document.documentCode,
  });
  assert.equal(dupDispatch.success, false);
  assert.equal(dupDispatch.errorCode, 'TRANSFER_ALREADY_DISPATCHED');
});

runTest('P1_RFID_LIFECYCLE', 'P1-QC-15_DISPATCHED_EPC_REJECTED_IN_SECOND_TRANSFER', () => {
  const { repo } = createSeededP1Repo();
  const draft1 = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft1.recordedEpcs = [classifyEpcForP1(repo.getSnapshot(), 'EPC-0008', 'WH-A')];
  const completed1 = completeTransferOutbound(repo, draft1);
  assert.equal(completed1.success, true);

  // Scanning EPC-0008 again must classify as INVALID_ALREADY_IN_TRANSIT
  const recheck = classifyEpcForP1(repo.getSnapshot(), 'EPC-0008', 'WH-A');
  assert.equal(
    recheck.validationOutcome,
    P1EpcValidationOutcome.INVALID_ALREADY_IN_TRANSIT
  );
});

runTest('P1_RFID_LIFECYCLE', 'P1-QC-16_ATOMIC_ROLLBACK_ON_INSUFFICIENT_CORRECTION_STOCK', () => {
  const { repo } = createSeededP1Repo();
  // Drain WH-B SKU-RFID-C stock to 0 so EPC-004 auto-fix deduction fails at commit
  repo.commitDomainUpdate((d) => {
    const rec = d.inventoryRecords.find(
      (r) => r.warehouseId === 'WH-B' && r.skuId === 'SKU-RFID-C'
    );
    if (rec) rec.quantity = 0;
    return d;
  });

  const beforeRaw = JSON.stringify(repo.getSnapshot());
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = ['EPC-0008', 'EPC-004'].map((c) =>
    classifyEpcForP1(repo.getSnapshot(), c, 'WH-A')
  );

  const res = completeTransferOutbound(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'INSUFFICIENT_INVENTORY');
  // Complete rollback: EPC-0008 and WH-A stock untouched
  assert.equal(JSON.stringify(repo.getSnapshot()), beforeRaw);
});

// ============================================================================
// P1-QC-17..P1-QC-22: NON-RFID CATALOG, QUANTITY VALIDATION, DRAFT & COMPLETION
// ============================================================================
runTest('P1_NON_RFID', 'P1-QC-17_ELIGIBLE_NON_RFID_CATALOG_AND_DIACRITIC_SEARCH', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  const all = getEligibleNonRfidCatalog(snap, 'WH-A', '');
  assert.equal(all.length, 4);
  assert.ok(all.every((item) => item.sku.code.startsWith('SKU-00')));

  const chuot = getEligibleNonRfidCatalog(snap, 'WH-A', 'chuot');
  assert.equal(chuot.length, 1);
  assert.equal(chuot[0].sku.code, 'SKU-002');

  const dell = getEligibleNonRfidCatalog(snap, 'WH-A', 'sku-001');
  assert.equal(dell.length, 1);
  assert.equal(dell[0].availableStock, 50);
});

runTest('P1_NON_RFID', 'P1-QC-18_STRICT_NON_RFID_QUANTITY_VALIDATION', () => {
  assert.equal(validateNonRfidQuantity('', 50).valid, false);
  assert.equal(validateNonRfidQuantity('0', 50).valid, false);
  assert.equal(validateNonRfidQuantity('-3', 50).valid, false);
  assert.equal(validateNonRfidQuantity('1.5', 50).valid, false);
  assert.equal(validateNonRfidQuantity('abc', 50).valid, false);
  assert.equal(validateNonRfidQuantity('51', 50).valid, false);

  const ok = validateNonRfidQuantity('5', 50);
  assert.equal(ok.valid, true);
  assert.equal(ok.parsedQuantity, 5);
});

runTest('P1_NON_RFID', 'P1-QC-19_NON_RFID_DRAFT_SAVE_NO_STOCK_DEDUCTION', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 5,
    },
  ];
  const saved = saveTransferDraft(repo, draft);
  assert.equal(saved.success, true);
  assert.equal(saved.document?.status, TransferStatus.DRAFT);
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'),
    50
  );
});

runTest('P1_NON_RFID', 'P1-QC-20_NON_RFID_COMPLETION_DEDUCTS_SOURCE_ONLY', () => {
  const { repo } = createSeededP1Repo();
  const destBefore = getAvailableStockForSku(
    repo.getSnapshot(),
    'WH-B',
    'SKU-001'
  );
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 5,
    },
  ];

  const completed = completeTransferOutbound(repo, draft);
  assert.equal(completed.success, true);
  assert.equal(completed.document?.status, TransferStatus.IN_TRANSIT);
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'),
    45
  );
  // Destination stock MUST NOT be incremented on outbound completion
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-B', 'SKU-001'),
    destBefore
  );
  assert.equal(
    completed.document?.handoff?.dispatchedNonRfidLines[0].dispatchedQuantity,
    5
  );
  assert.equal(
    completed.document?.handoff?.dispatchedNonRfidLines[0].receivedQuantity,
    0
  );
});

runTest('P1_NON_RFID', 'P1-QC-21_NON_RFID_INSUFFICIENT_LIVE_STOCK_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 55,
    },
  ];
  const res = completeTransferOutbound(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'INSUFFICIENT_INVENTORY');
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'),
    50
  );
});

runTest('P1_NON_RFID', 'P1-QC-22_NON_RFID_DUPLICATE_SKU_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 2,
    },
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 3,
    },
  ];
  const check = evaluateCompletionEligibility(repo, draft);
  assert.equal(check.eligible, false);
  assert.equal(check.errorCode, 'DUPLICATE_NON_RFID_SKU');
});

// ============================================================================
// P1-QC-23..P1-QC-29: SEARCH, 7-FIELD FILTER, WAREHOUSE SCOPING, PERSISTENCE
// ============================================================================
runTest('P1_LIST_FILTERS', 'P1-QC-23_FILTER_VALIDATION_MALFORMED_DATE_AND_PRICE', () => {
  const badDate = validateTransferFilters({
    ...EMPTY_TRANSFER_FILTERS,
    createdDate: '31/02/2026',
  });
  assert.equal(badDate.valid, false);
  assert.ok(badDate.errors.createdDate);

  const badPriceRange = validateTransferFilters({
    ...EMPTY_TRANSFER_FILTERS,
    minValue: '5000000',
    maxValue: '1000000',
  });
  assert.equal(badPriceRange.valid, false);
  assert.ok(badPriceRange.errors.priceRange);

  const negativePrice = validateTransferFilters({
    ...EMPTY_TRANSFER_FILTERS,
    minValue: '-100',
  });
  assert.equal(negativePrice.valid, false);
});

runTest('P1_LIST_FILTERS', 'P1-QC-24_SEVEN_FIELD_FILTERING_AND_MISSING_RECEIVED_AT', () => {
  const { repo } = createSeededP1Repo();
  // Create 1 draft (WH-A -> WH-B) and 1 completed IN_TRANSIT (WH-A -> WH-B)
  const d1 = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  d1.nonRfidLines = [
    {
      skuId: 'SKU-002',
      skuCode: 'SKU-002',
      skuName: 'Chuột Logitech MX Master 3',
      requestedQuantity: 2, // 4,700,000 VND
    },
  ];
  saveTransferDraft(repo, d1);

  const d2 = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  d2.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 1, // 15,500,000 VND
    },
  ];
  const c2 = completeTransferOutbound(repo, d2);
  assert.ok(c2.document);

  const docs = getTransferDocumentsFromDataset(repo.getSnapshot());
  const warehouses = repo.getWarehouses();

  // Base counts independent of active tab
  const tabDraft = filterTransferDocuments(docs, {
    sourceWarehouseId: 'WH-A',
    searchQuery: '',
    statusTab: 'DRAFT',
    filters: EMPTY_TRANSFER_FILTERS,
    warehouses,
  });
  assert.equal(tabDraft.allCount, 2);
  assert.equal(tabDraft.draftCount, 1);
  assert.equal(tabDraft.inTransitCount, 1);
  assert.equal(tabDraft.items.length, 1);

  // Price range filter isolates the 15.5M document
  const byPrice = filterTransferDocuments(docs, {
    sourceWarehouseId: 'WH-A',
    searchQuery: '',
    statusTab: 'ALL',
    filters: {
      ...EMPTY_TRANSFER_FILTERS,
      minValue: '10000000',
      maxValue: '20000000',
    },
    warehouses,
  });
  assert.equal(byPrice.items.length, 1);
  assert.equal(byPrice.items[0].id, c2.document.id);

  // Missing receivedAt NEVER matches receivedDate filter
  const today = new Date();
  const ddMmYyyy = `${String(today.getDate()).padStart(2, '0')}/${String(
    today.getMonth() + 1
  ).padStart(2, '0')}/${today.getFullYear()}`;
  const byReceived = filterTransferDocuments(docs, {
    sourceWarehouseId: 'WH-A',
    searchQuery: '',
    statusTab: 'ALL',
    filters: {
      ...EMPTY_TRANSFER_FILTERS,
      receivedDate: ddMmYyyy,
    },
    warehouses,
  });
  assert.equal(byReceived.items.length, 0);

  // Diacritic-insensitive creator filter matches "nguyen van a"
  const byCreator = filterTransferDocuments(docs, {
    sourceWarehouseId: 'WH-A',
    searchQuery: '',
    statusTab: 'ALL',
    filters: {
      ...EMPTY_TRANSFER_FILTERS,
      creatorQuery: 'nguyen van a',
    },
    warehouses,
  });
  assert.equal(byCreator.items.length, 2);
});

runTest('P1_LIST_FILTERS', 'P1-QC-25_WAREHOUSE_SCOPING_ISOLATION', () => {
  const { repo } = createSeededP1Repo();
  const dWhA = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  dWhA.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 1,
    },
  ];
  saveTransferDraft(repo, dWhA);

  const docs = getTransferDocumentsFromDataset(repo.getSnapshot());
  const inWhB = filterTransferDocuments(docs, {
    sourceWarehouseId: 'WH-B',
    searchQuery: '',
    statusTab: 'ALL',
    filters: EMPTY_TRANSFER_FILTERS,
    warehouses: repo.getWarehouses(),
  });
  assert.equal(inWhB.allCount, 0);
  assert.equal(inWhB.items.length, 0);
});

runTest('P1_PERSISTENCE', 'P1-QC-26_RELOAD_PERSISTENCE_SURVIVES_WITHOUT_RESEEDING', () => {
  const storage = new InMemoryTestStorage();
  const { repo } = createSeededP1Repo(storage);

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 10,
    },
  ];
  const completed = completeTransferOutbound(repo, draft);
  assert.equal(completed.success, true);

  // Simulate full browser reload with new MockDomainRepository on same storage
  const reloaded = new MockDomainRepository({ storage });
  const secondSeed = ensureP1MasterFixturesSeeded(reloaded);
  assert.equal(secondSeed.seededNow, false);

  const reloadedDoc = getTransferDocumentById(reloaded, completed.document!.id);
  assert.ok(reloadedDoc);
  assert.equal(reloadedDoc.status, TransferStatus.IN_TRANSIT);
  // Deducted stock (40) MUST remain 40 after reload
  assert.equal(
    getAvailableStockForSku(reloaded.getSnapshot(), 'WH-A', 'SKU-001'),
    40
  );
});

runTest('P1_PERSISTENCE', 'P1-QC-27_PROTECTED_STORAGE_BLOCKS_P1_MUTATIONS', () => {
  const storage = new InMemoryTestStorage();
  storage.seedRaw(DOMAIN_STORAGE_KEY, '{corrupted-json');
  const repo = new MockDomainRepository({ storage });

  const seed = ensureP1MasterFixturesSeeded(repo);
  assert.equal(seed.seededNow, false);
  assert.equal(seed.skippedReason, 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY');

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 1,
    },
  ];

  const saveRes = saveTransferDraft(repo, draft);
  assert.equal(saveRes.success, false);
  assert.equal(saveRes.errorCode, 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY');

  const compRes = completeTransferOutbound(repo, draft);
  assert.equal(compRes.success, false);
  assert.equal(compRes.errorCode, 'REPOSITORY_WRITE_BLOCKED_PENDING_RECOVERY');
});

runTest('P1_PERSISTENCE', 'P1-QC-28_STORAGE_WRITE_FAILURE_REPORTS_TRUTHFUL_OUTCOME', () => {
  const storage = new InMemoryTestStorage();
  const { repo } = createSeededP1Repo(storage);

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 2,
    },
  ];

  storage.failNextWrite = true;
  const res = completeTransferOutbound(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'PERSISTENCE_FAILED');
  assert.equal(res.persistenceOutcome, PersistenceOutcome.PERSISTENCE_FAILED);
  assert.ok(res.persistenceError);
});

runTest('P1_DYNAMIC_TOTALS', 'P1-QC-29_DYNAMIC_FINANCIAL_TOTALS_AND_FORMATTING', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = ['EPC-0008', 'EPC-002'].map((c) =>
    classifyEpcForP1(snap, c, 'WH-A')
  );
  const totals = computeTransferTotals(draft, snap.skus);
  assert.equal(totals.totalSkuCount, 1);
  assert.equal(totals.totalValidEpcCount, 2);
  assert.equal(totals.totalValue, 1700000);
  assert.equal(formatVnd(totals.totalValue), '1,700,000 ₫');
});

// Honest NOT_RUN for interactive browser responsive check (no headless browser binary in container)
recordNotRun(
  'P1_BROWSER_QC',
  'P1-QC-30_INTERACTIVE_BROWSER_RESPONSIVE_320_440PX',
  'No headless Chromium/Playwright binary available in execution container; requires manual Preview QC.'
);

// ============================================================================
// P1-QC-31 & SOURCE AUTHORITY OVERRIDE V1.1 TRACEABILITY MATRIX CHECKS
// ============================================================================
runTest('P1_OVERRIDE_V1_1', 'P1-QC-31_TRACEABILITY_38_NODES_AND_OVERRIDE_AUTHORITY', () => {
  assert.equal(P1_SOURCE_COVERAGE_MATRIX.length, 38);
  assert.equal(P1_PROTOTYPE_DECISIONS.length, 23);
  assert.equal(P1_UNRESOLVED_PRODUCTION_RULES.length, 15);

  const byId = new Map(
    P1_SOURCE_COVERAGE_MATRIX.map((n) => [n.sourceNodeId, n])
  );
  // Black master nodes (Update 29/04)
  assert.equal(byId.get('2468:3')?.disposition, 'MASTER_VALID_RESULT_UI');
  assert.equal(byId.get('2468:118')?.disposition, 'MASTER_INVALID_RESULT_UI');
  // Red superseded nodes
  assert.equal(byId.get('192:128')?.disposition, 'SUPERSEDED_BY_2468_3');
  assert.equal(byId.get('192:211')?.disposition, 'SUPERSEDED_BY_2468_118');
  // Brown + Editable Draft cascading override nodes
  assert.equal(
    byId.get('192:870')?.disposition,
    'INHERIT_UPDATED_RFID_EDITOR_UI'
  );
  assert.equal(
    byId.get('192:461')?.disposition,
    'INHERIT_UPDATED_RFID_RESULT_COMPONENTS'
  );
  assert.equal(
    byId.get('192:552')?.disposition,
    'UPDATED_RESULT_COMPONENT_CONSISTENCY_EXTENSION'
  );
  // Human BA confirmed decision P1-DECISION-021 & R1.1 safeguard decisions 022/023
  const dec021 = P1_PROTOTYPE_DECISIONS.find(
    (d) => d.id === 'P1-DECISION-021'
  );
  assert.ok(dec021);
  assert.equal(dec021.classification, 'HUMAN_BA_CONFIRMED_SOURCE_AUTHORITY');

  const dec022 = P1_PROTOTYPE_DECISIONS.find(
    (d) => d.id === 'P1-DECISION-022'
  );
  assert.ok(dec022);
  assert.equal(dec022.classification, 'PROTOTYPE_INTEGRITY_SAFEGUARD');

  // Section XII truthful verification statuses: never falsely BROWSER_VERIFIED without real browser execution
  for (const rec of P1_SOURCE_COVERAGE_MATRIX) {
    assert.notEqual(rec.verificationStatus, 'BROWSER_VERIFIED');
    if (rec.disposition === 'REUSED') {
      assert.equal(rec.verificationStatus, 'REUSED');
    } else {
      assert.equal(rec.verificationStatus, 'IMPLEMENTED_NOT_VISUALLY_VERIFIED');
    }
  }

  // Verify canonical route IDs & sourceNodeIds bound in MODULE_REGISTRY.P1
  for (const routeId of Object.values(P1_ROUTE_IDS)) {
    assert.ok(MODULE_REGISTRY.P1.routeIds.includes(routeId));
  }
  assert.ok(MODULE_REGISTRY.P1.sourceNodeIds.includes('192:369'));
  assert.ok(MODULE_REGISTRY.P1.sourceNodeIds.includes('204:2'));
  assert.ok(MODULE_REGISTRY.P1.sourceNodeIds.includes('192:32'));
  assert.ok(MODULE_REGISTRY.P1.sourceNodeIds.includes('192:1594'));
  assert.equal(MODULE_REGISTRY.P1.sourceNodeIds.includes('192:406'), false);
  assert.equal(MODULE_REGISTRY.P1.sourceNodeIds.includes('192:25'), false);
  assert.equal(MODULE_REGISTRY.P1.sourceNodeIds.includes('192:1330'), false);
  assert.equal(MODULE_REGISTRY.P1.sourceNodeIds.includes('192:1532'), false);
});

// ============================================================================
// P1-F03: UNSAVED TRANSFER DISPATCH IDEMPOTENCY (F03-T01..F03-T08)
// ============================================================================
runTest('P1_F03_IDEMPOTENCY', 'F03-T01_UNSAVED_NON_RFID_DOUBLE_COMPLETE_IDEMPOTENT', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 5,
    },
  ];

  const first = completeTransferOutbound(repo, draft);
  assert.equal(first.success, true);
  assert.ok(first.document);
  assert.equal(getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'), 45);

  const second = completeTransferOutbound(repo, draft);
  assert.equal(second.success, false);
  assert.equal(second.errorCode, 'TRANSFER_ALREADY_DISPATCHED');
  assert.equal(second.document?.id, first.document.id);
  // Zero duplicate doc or second deduction
  assert.equal(getTransferDocumentsFromDataset(repo.getSnapshot()).length, 1);
  assert.equal(getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'), 45);
});

runTest('P1_F03_IDEMPOTENCY', 'F03-T02_UNSAVED_RFID_DOUBLE_COMPLETE_IDEMPOTENT', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = [classifyEpcForP1(repo.getSnapshot(), 'EPC-0008', 'WH-A')];

  const first = completeTransferOutbound(repo, draft);
  assert.equal(first.success, true);
  assert.ok(first.document);

  const second = completeTransferOutbound(repo, draft);
  assert.equal(second.success, false);
  assert.equal(second.errorCode, 'TRANSFER_ALREADY_DISPATCHED');
  assert.equal(second.document?.id, first.document.id);
  assert.equal(getTransferDocumentsFromDataset(repo.getSnapshot()).length, 1);
  assert.equal(getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-RFID-A'), 1);
});

runTest('P1_F03_IDEMPOTENCY', 'F03-T03_UNSAVED_DOUBLE_SAVE_UPDATES_SINGLE_DRAFT', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 3,
    },
  ];

  const save1 = saveTransferDraft(repo, draft);
  assert.equal(save1.success, true);
  assert.ok(save1.document);

  // Repeating save on the exact same unsaved working draft (documentId still null, same workingOperationId)
  draft.nonRfidLines[0].requestedQuantity = 4;
  const save2 = saveTransferDraft(repo, draft);
  assert.equal(save2.success, true);
  assert.equal(save2.document?.id, save1.document.id);
  assert.equal(save2.document?.documentCode, save1.document.documentCode);
  assert.equal(getTransferDocumentsFromDataset(repo.getSnapshot()).length, 1);
  assert.equal(save2.document?.nonRfidLines[0].requestedQuantity, 4);
});

runTest('P1_F03_IDEMPOTENCY', 'F03-T04_PERSISTED_DRAFT_DOUBLE_COMPLETE_IDEMPOTENT', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 6,
    },
  ];
  const saved = saveTransferDraft(repo, draft);
  assert.ok(saved.document);

  const reopened = createWorkingDraftFromDocument(saved.document, repo.getSnapshot());
  const first = completeTransferOutbound(repo, reopened);
  assert.equal(first.success, true);

  const second = completeTransferOutbound(repo, reopened);
  assert.equal(second.success, false);
  assert.equal(second.errorCode, 'TRANSFER_ALREADY_DISPATCHED');
  assert.equal(getTransferDocumentsFromDataset(repo.getSnapshot()).length, 1);
  assert.equal(getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'), 44);
});

runTest('P1_F03_IDEMPOTENCY', 'F03-T05_FAILED_NON_COMMITTED_DISPATCH_REMAINS_RETRYABLE', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 999,
    },
  ];

  const failed = completeTransferOutbound(repo, draft);
  assert.equal(failed.success, false);
  assert.equal(failed.errorCode, 'INSUFFICIENT_INVENTORY');
  assert.equal(getTransferDocumentsFromDataset(repo.getSnapshot()).length, 0);

  // Adjust quantity and retry with the same workingOperationId
  draft.nonRfidLines[0].requestedQuantity = 4;
  const retried = completeTransferOutbound(repo, draft);
  assert.equal(retried.success, true);
  assert.equal(getTransferDocumentsFromDataset(repo.getSnapshot()).length, 1);
  assert.equal(getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'), 46);
});

runTest('P1_F03_IDEMPOTENCY', 'F03-T06_TWO_DISTINCT_NEW_TRANSFERS_SAME_SKU_QTY_ALLOWED', () => {
  const { repo } = createSeededP1Repo();
  const draftA = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draftA.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 5,
    },
  ];
  const draftB = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draftB.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 5,
    },
  ];

  assert.notEqual(draftA.workingOperationId, draftB.workingOperationId);
  const compA = completeTransferOutbound(repo, draftA);
  const compB = completeTransferOutbound(repo, draftB);
  assert.equal(compA.success, true);
  assert.equal(compB.success, true);
  assert.notEqual(compA.document?.id, compB.document?.id);
  assert.equal(compA.document?.documentCode, 'PC-0001');
  assert.equal(compB.document?.documentCode, 'PC-0002');
  assert.equal(getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'), 40);
});

runTest('P1_F03_IDEMPOTENCY', 'F03-T07_NO_DUPLICATE_HANDOFF_OR_DOCUMENT_CODE', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-002',
      skuCode: 'SKU-002',
      skuName: 'Chuột Logitech MX Master 3',
      requestedQuantity: 2,
    },
  ];
  const first = completeTransferOutbound(repo, draft);
  assert.equal(first.success, true);
  const second = completeTransferOutbound(repo, draft);
  assert.equal(second.success, false);

  const docs = getTransferDocumentsFromDataset(repo.getSnapshot());
  assert.equal(docs.length, 1);
  assert.equal(docs[0].handoff?.dispatchedNonRfidLines.length, 1);
  assert.equal(docs[0].handoff?.dispatchedNonRfidLines[0].dispatchedQuantity, 2);
});

runTest('P1_F03_IDEMPOTENCY', 'F03-T08_IDEMPOTENCY_SURVIVES_REPOSITORY_RELOAD', () => {
  const storage = new InMemoryTestStorage();
  const { repo } = createSeededP1Repo(storage);
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 5,
    },
  ];
  const first = completeTransferOutbound(repo, draft);
  assert.equal(first.success, true);

  // Reload fresh repository from persisted storage and replay same unsaved working draft
  const reloadedRepo = new MockDomainRepository({ storage });
  const replay = completeTransferOutbound(reloadedRepo, draft);
  assert.equal(replay.success, false);
  assert.equal(replay.errorCode, 'TRANSFER_ALREADY_DISPATCHED');
  assert.equal(replay.document?.id, first.document?.id);
  assert.equal(getTransferDocumentsFromDataset(reloadedRepo.getSnapshot()).length, 1);
  assert.equal(
    getAvailableStockForSku(reloadedRepo.getSnapshot(), 'WH-A', 'SKU-001'),
    45
  );
});

// ============================================================================
// P1-F04: GOODS TYPE RUNTIME VALIDATION (F04-T01..F04-T05)
// ============================================================================
runTest('P1_F04_GOODS_TYPE', 'F04-T01_INVALID_GOODS_TYPE_COMPLETE_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 2,
    },
  ];
  const malformed = {
    ...draft,
    goodsType: 'HYBRID' as unknown as TransferGoodsType,
  };
  const res = completeTransferOutbound(repo, malformed);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'INVALID_GOODS_TYPE');
});

runTest('P1_F04_GOODS_TYPE', 'F04-T02_INVALID_GOODS_TYPE_SAVE_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  const malformed = {
    ...draft,
    goodsType: '' as unknown as TransferGoodsType,
  };
  const res = saveTransferDraft(repo, malformed);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'INVALID_GOODS_TYPE');
});

runTest('P1_F04_GOODS_TYPE', 'F04-T03_INVALID_MIXED_BRANCH_PAYLOAD_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  const rfidWithNonRfid = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  rfidWithNonRfid.recordedEpcs = [classifyEpcForP1(snap, 'EPC-0008', 'WH-A')];
  rfidWithNonRfid.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 1,
    },
  ];

  const saveMixed = saveTransferDraft(repo, rfidWithNonRfid);
  assert.equal(saveMixed.success, false);
  assert.equal(saveMixed.errorCode, 'INVALID_MIXED_BRANCH_PAYLOAD');

  const compMixed = completeTransferOutbound(repo, rfidWithNonRfid);
  assert.equal(compMixed.success, false);
  assert.equal(compMixed.errorCode, 'INVALID_MIXED_BRANCH_PAYLOAD');
});

runTest('P1_F04_GOODS_TYPE', 'F04-T04_REJECTED_GOODS_TYPE_PRESERVES_STATE_AND_STORAGE', () => {
  const storage = new InMemoryTestStorage();
  const { repo } = createSeededP1Repo(storage);
  const rawStorageBefore = storage.getItem(DOMAIN_STORAGE_KEY);
  const snapBefore = JSON.stringify(repo.getSnapshot());

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 2,
    },
  ];
  const res = completeTransferOutbound(repo, {
    ...draft,
    goodsType: undefined as unknown as TransferGoodsType,
  });
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'INVALID_GOODS_TYPE');
  assert.equal(JSON.stringify(repo.getSnapshot()), snapBefore);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawStorageBefore);
});

runTest('P1_F04_GOODS_TYPE', 'F04-T05_VALID_RFID_AND_NON_RFID_BOTH_SUCCEED', () => {
  const { repo } = createSeededP1Repo();
  const rfidDraft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  rfidDraft.recordedEpcs = [classifyEpcForP1(repo.getSnapshot(), 'EPC-0008', 'WH-A')];
  assert.equal(completeTransferOutbound(repo, rfidDraft).success, true);

  const nonRfidDraft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  nonRfidDraft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 1,
    },
  ];
  assert.equal(completeTransferOutbound(repo, nonRfidDraft).success, true);
});

// ============================================================================
// P1-F05: DRAFT STRUCTURAL INTEGRITY (F05-T01..F05-T07)
// ============================================================================
runTest('P1_F05_DRAFT_INTEGRITY', 'F05-T01_NEGATIVE_NON_RFID_QTY_IN_DRAFT_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: -5,
    },
  ];
  const res = saveTransferDraft(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'INVALID_NON_RFID_QUANTITY');
});

runTest('P1_F05_DRAFT_INTEGRITY', 'F05-T02_ZERO_FRACTIONAL_NAN_INFINITY_QTY_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  for (const badQty of [0, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    const draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.NON_RFID
    );
    draft.nonRfidLines = [
      {
        skuId: 'SKU-001',
        skuCode: 'SKU-001',
        skuName: 'Laptop Dell Inspiron 15',
        requestedQuantity: badQty,
      },
    ];
    const res = saveTransferDraft(repo, draft);
    assert.equal(res.success, false);
    assert.equal(res.errorCode, 'INVALID_NON_RFID_QUANTITY');
  }
});

runTest('P1_F05_DRAFT_INTEGRITY', 'F05-T03_UNKNOWN_OR_RFID_SKU_IN_NON_RFID_DRAFT_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  for (const badSku of ['SKU-DOES-NOT-EXIST', 'SKU-RFID-A']) {
    const draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.NON_RFID
    );
    draft.nonRfidLines = [
      {
        skuId: badSku,
        skuCode: badSku,
        skuName: 'Invalid SKU',
        requestedQuantity: 2,
      },
    ];
    const res = saveTransferDraft(repo, draft);
    assert.equal(res.success, false);
    assert.equal(res.errorCode, 'INVALID_NON_RFID_SKU');
  }
});

runTest('P1_F05_DRAFT_INTEGRITY', 'F05-T04_DUPLICATE_SKU_IN_NON_RFID_DRAFT_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 2,
    },
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 3,
    },
  ];
  const res = saveTransferDraft(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'DUPLICATE_NON_RFID_SKU');
});

runTest('P1_F05_DRAFT_INTEGRITY', 'F05-T05_RFID_DRAFT_WITH_INVALID_EPCS_REMAINS_SAVABLE', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = ['EPC-0008', 'EPC-003', 'EPC-UNKNOWN-999'].map((c) =>
    classifyEpcForP1(snap, c, 'WH-A')
  );
  const res = saveTransferDraft(repo, draft);
  assert.equal(res.success, true);
  assert.equal(res.document?.status, TransferStatus.DRAFT);
});

runTest('P1_F05_DRAFT_INTEGRITY', 'F05-T06_REJECTED_DRAFT_LEAVES_REPO_AND_STORAGE_UNCHANGED', () => {
  const storage = new InMemoryTestStorage();
  const { repo } = createSeededP1Repo(storage);
  const rawBefore = storage.getItem(DOMAIN_STORAGE_KEY);
  const snapBefore = JSON.stringify(repo.getSnapshot());

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: -1,
    },
  ];
  const res = saveTransferDraft(repo, draft);
  assert.equal(res.success, false);
  assert.equal(JSON.stringify(repo.getSnapshot()), snapBefore);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawBefore);
});

runTest('P1_F05_DRAFT_INTEGRITY', 'F05-T07_VALID_DRAFT_SAVE_DOES_NOT_MUTATE_INVENTORY', () => {
  const { repo } = createSeededP1Repo();
  const stockBefore = getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001');
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 10,
    },
  ];
  const res = saveTransferDraft(repo, draft);
  assert.equal(res.success, true);
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'),
    stockBefore
  );
});

// ============================================================================
// P1-F06: EXISTING DRAFT IDENTITY GUARD (F06-T01..F06-T05)
// ============================================================================
runTest('P1_F06_DRAFT_IDENTITY', 'F06-T01_MISSING_DRAFT_ID_SAVE_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.documentId = 'TR-NON-EXISTENT-999';
  draft.documentCode = 'PC-0999';
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 1,
    },
  ];
  const res = saveTransferDraft(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'EXISTING_DRAFT_NOT_FOUND');
  assert.equal(getTransferDocumentsFromDataset(repo.getSnapshot()).length, 0);
});

runTest('P1_F06_DRAFT_IDENTITY', 'F06-T02_MISSING_DRAFT_ID_COMPLETE_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.documentId = 'TR-MISSING-888';
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 1,
    },
  ];
  const res = completeTransferOutbound(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'EXISTING_DRAFT_NOT_FOUND');
  assert.equal(getTransferDocumentsFromDataset(repo.getSnapshot()).length, 0);
  assert.equal(getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'), 50);
});

runTest('P1_F06_DRAFT_IDENTITY', 'F06-T03_EXISTING_DRAFT_WAREHOUSE_MISMATCH_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 2,
    },
  ];
  const saved = saveTransferDraft(repo, draft);
  assert.ok(saved.document);

  // Attempt to mutate WH-A draft claiming sourceWarehouseId WH-B
  const tampered = createWorkingDraftFromDocument(saved.document, repo.getSnapshot());
  tampered.sourceWarehouseId = 'WH-B';
  tampered.destinationWarehouseId = 'WH-A';

  const saveRes = saveTransferDraft(repo, tampered);
  assert.equal(saveRes.success, false);
  assert.equal(saveRes.errorCode, 'EXISTING_DRAFT_WAREHOUSE_MISMATCH');

  const compRes = completeTransferOutbound(repo, tampered);
  assert.equal(compRes.success, false);
  assert.equal(compRes.errorCode, 'EXISTING_DRAFT_WAREHOUSE_MISMATCH');
});

runTest('P1_F06_DRAFT_IDENTITY', 'F06-T04_IN_TRANSIT_OVERWRITE_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 2,
    },
  ];
  const completed = completeTransferOutbound(repo, draft);
  assert.ok(completed.document);

  const overwriteAttempt = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  overwriteAttempt.documentId = completed.document.id;
  overwriteAttempt.documentCode = completed.document.documentCode;
  overwriteAttempt.nonRfidLines = draft.nonRfidLines;

  const saveRes = saveTransferDraft(repo, overwriteAttempt);
  assert.equal(saveRes.success, false);
  assert.equal(saveRes.errorCode, 'READ_ONLY_TRANSFER_MUTATION_NOT_ALLOWED');

  const compRes = completeTransferOutbound(repo, overwriteAttempt);
  assert.equal(compRes.success, false);
  assert.equal(compRes.errorCode, 'TRANSFER_ALREADY_DISPATCHED');
});

runTest('P1_F06_DRAFT_IDENTITY', 'F06-T05_LEGITIMATE_NEW_TRANSFER_CREATION_SUCCEEDS', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  assert.equal(draft.documentId, null);
  draft.nonRfidLines = [
    {
      skuId: 'SKU-001',
      skuCode: 'SKU-001',
      skuName: 'Laptop Dell Inspiron 15',
      requestedQuantity: 3,
    },
  ];
  const saved = saveTransferDraft(repo, draft);
  assert.equal(saved.success, true);
  assert.equal(saved.document?.documentCode, 'PC-0001');
});

// ============================================================================
// P1-F07: MATERIAL EPC CORRECTION CHANGE SAFEGUARD (F07-T01..F07-T05)
// ============================================================================
runTest('P1_F07_STALE_EPC', 'F07-T01_ACTIVE_TO_LOST_REQUIRES_REVIEW_BEFORE_COMPLETION', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = [classifyEpcForP1(repo.getSnapshot(), 'EPC-0008', 'WH-A')];
  assert.equal(
    draft.recordedEpcs[0].validationOutcome,
    P1EpcValidationOutcome.VALID_STANDARD
  );

  // Underlying EPC changes from ACTIVE -> LOST between scan and completion
  repo.commitDomainUpdate((d) => {
    const epc = d.epcs.find((e) => e.epcCode === 'EPC-0008');
    if (epc) epc.lifecycleState = 'LOST';
    return d;
  });

  const beforeMutate = JSON.stringify(repo.getSnapshot());
  const firstAttempt = completeTransferOutbound(repo, draft);
  assert.equal(firstAttempt.success, false);
  assert.equal(firstAttempt.errorCode, 'STALE_EPC_VALIDATION_REQUIRES_REVIEW');
  assert.ok(firstAttempt.refreshedEpcs && firstAttempt.refreshedEpcs.length === 1);
  assert.equal(
    firstAttempt.refreshedEpcs[0].pendingCorrectionIntent,
    PendingCorrectionIntent.LOST_RECOVERY_TO_ACTIVE
  );
  assert.ok(firstAttempt.materialChanges && firstAttempt.materialChanges.length === 1);
  // Zero partial mutation
  assert.equal(JSON.stringify(repo.getSnapshot()), beforeMutate);

  // After operator reviews refreshed EPCs and re-confirms, completion succeeds
  draft.recordedEpcs = firstAttempt.refreshedEpcs;
  const secondAttempt = completeTransferOutbound(repo, draft);
  assert.equal(secondAttempt.success, true);
  assert.equal(secondAttempt.document?.status, TransferStatus.IN_TRANSIT);
});

runTest('P1_F07_STALE_EPC', 'F07-T02_VALID_TO_SOLD_OR_IN_TRANSIT_REJECTED', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = [classifyEpcForP1(repo.getSnapshot(), 'EPC-0008', 'WH-A')];

  repo.commitDomainUpdate((d) => {
    const epc = d.epcs.find((e) => e.epcCode === 'EPC-0008');
    if (epc) epc.lifecycleState = 'SOLD';
    return d;
  });

  const res = completeTransferOutbound(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'STALE_EPC_VALIDATION_REQUIRES_REVIEW');
  assert.equal(
    res.refreshedEpcs?.[0].validationOutcome,
    P1EpcValidationOutcome.INVALID_SOLD
  );
});

runTest('P1_F07_STALE_EPC', 'F07-T03_WRONG_WAREHOUSE_SOURCE_CHANGED_REQUIRES_REVIEW', () => {
  const { repo } = createSeededP1Repo();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  // EPC-004 originally observed at WH-B (AUTO_FIX_WRONG_WAREHOUSE)
  draft.recordedEpcs = [classifyEpcForP1(repo.getSnapshot(), 'EPC-004', 'WH-A')];
  assert.equal(
    draft.recordedEpcs[0].pendingCorrectionIntent,
    PendingCorrectionIntent.AUTO_FIX_WRONG_WAREHOUSE
  );

  // Underlying EPC moves to WH-A before completion (correction intent changed from AUTO_FIX to NONE)
  repo.commitDomainUpdate((d) => {
    const epc = d.epcs.find((e) => e.epcCode === 'EPC-004');
    if (epc) {
      epc.warehouseId = 'WH-A';
      epc.locationId = null;
    }
    return d;
  });

  const res = completeTransferOutbound(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'STALE_EPC_VALIDATION_REQUIRES_REVIEW');
  assert.ok(res.materialChanges && res.materialChanges.length === 1);
});

runTest('P1_F07_STALE_EPC', 'F07-T04_UNCHANGED_VALID_EPCS_COMPLETE_NORMALLY', () => {
  const { repo } = createSeededP1Repo();
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = ['EPC-0008', 'EPC-004', 'EPC-005'].map((c) =>
    classifyEpcForP1(snap, c, 'WH-A')
  );
  const res = completeTransferOutbound(repo, draft);
  assert.equal(res.success, true);
  assert.equal(res.document?.status, TransferStatus.IN_TRANSIT);
});

runTest('P1_F07_STALE_EPC', 'F07-T05_REJECTED_STALE_COMPLETION_ZERO_PARTIAL_MUTATION', () => {
  const storage = new InMemoryTestStorage();
  const { repo } = createSeededP1Repo(storage);
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = ['EPC-0008', 'EPC-002'].map((c) =>
    classifyEpcForP1(repo.getSnapshot(), c, 'WH-A')
  );

  // Mutate second EPC to IN_TRANSIT
  repo.commitDomainUpdate((d) => {
    const epc = d.epcs.find((e) => e.epcCode === 'EPC-002');
    if (epc) {
      epc.lifecycleState = 'IN_TRANSIT';
      epc.warehouseId = null;
    }
    return d;
  });

  const snapBefore = JSON.stringify(repo.getSnapshot());
  const rawStorageBefore = storage.getItem(DOMAIN_STORAGE_KEY);
  const res = completeTransferOutbound(repo, draft);
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'STALE_EPC_VALIDATION_REQUIRES_REVIEW');
  assert.equal(JSON.stringify(repo.getSnapshot()), snapBefore);
  assert.equal(storage.getItem(DOMAIN_STORAGE_KEY), rawStorageBefore);
});

// ============================================================================
// P1-F08C: SCANNER QUEUE PAUSE/RESUME/CANCEL INTEGRITY (F08-T01..F08-T02)
// ============================================================================
runTest('P1_F08_SCANNER_QUEUE', 'F08-T01_PAUSE_MID_BURST_AND_RESUME_NO_LOSS_OR_DUPLICATES', () => {
  const scenario = P1_SCAN_SCENARIOS[P1ScanScenarioId.P1_MIXED_SCAN_DEMO];
  const controller = new ScannerQueueController(
    scenario.initialBurst,
    scenario.resumeBurst
  );

  const emitted: string[] = [];
  controller.start();
  // Emit only 2 of 4 initialBurst items, then pause mid-burst
  const first = controller.takeNext();
  const second = controller.takeNext();
  assert.ok(first && second);
  emitted.push(first, second);

  controller.pause();
  // While paused, takeNext must emit nothing
  assert.equal(controller.takeNext(), null);
  assert.equal(controller.getRemainingInitialCount(), scenario.initialBurst.length - 2);

  // Resume must drain remaining initialBurst items AND then resumeBurst items cleanly
  controller.resume();
  while (controller.hasNextInActiveWave()) {
    const code = controller.takeNext();
    if (code) emitted.push(code);
  }

  const expectedAll = [...scenario.initialBurst, ...scenario.resumeBurst];
  assert.deepEqual(emitted, expectedAll);
  assert.equal(controller.getRemainingTotal(), 0);
});

runTest('P1_F08_SCANNER_QUEUE', 'F08-T02_CANCEL_CLEARS_QUEUE_CLEANLY', () => {
  const controller = new ScannerQueueController(['EPC-0008', 'EPC-002'], ['EPC-005']);
  controller.start();
  assert.equal(controller.takeNext(), 'EPC-0008');
  controller.cancel();
  assert.equal(controller.takeNext(), null);
  assert.equal(controller.hasNextInActiveWave(), false);
  assert.equal(controller.getRemainingTotal(), 0);
});

// ============================================================================
// P1-F09: UNSAVED NAVIGATION PROTECTION POLICY (F09-T01..F09-T03)
// ============================================================================
runTest('P1_F09_NAVIGATION_GUARD', 'F09-T01_SAME_TRANSFER_CHILD_NAV_ALLOWED_WHILE_DIRTY', () => {
  assert.equal(
    isSameTransferChildNavigation(P1_ROUTE_PATHS.EDITOR, P1_ROUTE_PATHS.SCANNER),
    true
  );
  assert.equal(
    isSameTransferChildNavigation(P1_ROUTE_PATHS.EDITOR, P1_ROUTE_PATHS.SKU_PICKER),
    true
  );
  assert.equal(
    isSameTransferChildNavigation(P1_ROUTE_PATHS.EDITOR, P1_ROUTE_PATHS.EPC_DETAIL),
    true
  );

  for (const child of [
    P1_ROUTE_PATHS.SCANNER,
    P1_ROUTE_PATHS.SKU_PICKER,
    P1_ROUTE_PATHS.EPC_DETAIL,
  ]) {
    const decision = evaluateTransferNavigationGuard({
      fromPath: P1_ROUTE_PATHS.EDITOR,
      toPath: child,
      hasDirtyDraft: true,
      hasPendingScanAttempt: false,
    });
    assert.equal(decision.blocked, false);
  }
});

runTest('P1_F09_NAVIGATION_GUARD', 'F09-T02_EXIT_WHILE_DIRTY_OR_PENDING_SCAN_BLOCKED', () => {
  const exitToList = evaluateTransferNavigationGuard({
    fromPath: P1_ROUTE_PATHS.EDITOR,
    toPath: P1_ROUTE_PATHS.LIST,
    hasDirtyDraft: true,
    hasPendingScanAttempt: false,
  });
  assert.equal(exitToList.blocked, true);
  assert.equal(exitToList.reason, 'DIRTY_DRAFT');

  const exitToHome = evaluateTransferNavigationGuard({
    fromPath: P1_ROUTE_PATHS.EPC_DETAIL,
    toPath: '/',
    hasDirtyDraft: true,
    hasPendingScanAttempt: false,
  });
  assert.equal(exitToHome.blocked, true);
  assert.equal(exitToHome.reason, 'DIRTY_DRAFT');

  const exitScannerPending = evaluateTransferNavigationGuard({
    fromPath: P1_ROUTE_PATHS.SCANNER,
    toPath: P1_ROUTE_PATHS.EDITOR,
    hasDirtyDraft: false,
    hasPendingScanAttempt: true,
  });
  assert.equal(exitScannerPending.blocked, true);
  assert.equal(exitScannerPending.reason, 'PENDING_SCAN_ATTEMPT');

  const exitClean = evaluateTransferNavigationGuard({
    fromPath: P1_ROUTE_PATHS.EDITOR,
    toPath: P1_ROUTE_PATHS.LIST,
    hasDirtyDraft: false,
    hasPendingScanAttempt: false,
  });
  assert.equal(exitClean.blocked, false);
});

runTest('P1_F09_NAVIGATION_GUARD', 'F09-T03_TRANSFER_SWITCH_GUARD_PROTECTS_DIRTY_DRAFT', () => {
  assert.equal(
    shouldConfirmReplaceWorkingDraft({
      hasDirtyDraft: true,
      activeWorkingDocumentId: 'TR-001',
      targetDocumentId: 'TR-002',
    }),
    true
  );
  assert.equal(
    shouldConfirmReplaceWorkingDraft({
      hasDirtyDraft: true,
      activeWorkingDocumentId: null,
      targetDocumentId: null,
    }),
    true
  );
  assert.equal(
    shouldConfirmReplaceWorkingDraft({
      hasDirtyDraft: false,
      activeWorkingDocumentId: 'TR-001',
      targetDocumentId: 'TR-002',
    }),
    false
  );
});

// ============================================================================
// SUMMARY OUTPUT
// ============================================================================
const passed = outcomes.filter((o) => o.status === 'PASS').length;
const failed = outcomes.filter((o) => o.status === 'FAIL').length;
const notRun = outcomes.filter((o) => o.status === 'NOT_RUN').length;

console.log(
  JSON.stringify(
    {
      suite:
        'HMK RFID Mobile App v1.1.1 — Phase 02A R1.1 P1 Outbound Transfer, Visual Fidelity & Transaction Integrity Suite',
      total: outcomes.length,
      passed,
      failed,
      notRun,
      outcomes,
    },
    null,
    2
  )
);

if (failed > 0) {
  process.exit(1);
}
