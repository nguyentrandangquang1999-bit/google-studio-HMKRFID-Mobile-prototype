import assert from 'node:assert/strict';
import { DEFAULT_DEMO_ACTOR as TEST_ACTOR } from '../domain/models/permissions';
import {
  TransferGoodsType,
  TransferStatus,
} from '../domain/models/transfer';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { completeNonRfidReceipt } from '../modules/transfer-in/services/transferInboundService';
import { P1_ROUTE_PATHS } from '../modules/transfer-out/p1Routes';
import { evaluateTransferNavigationGuard } from '../modules/transfer-out/services/navigationGuard';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  completeTransferOutbound,
  createWorkingDraftFromDocument,
  createWorkingDraftFromSetup,
  getTransferDocumentById,
  getTransferDocumentsFromDataset,
  saveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import {
  executePostSaveNavigationOrchestration,
  resolvePostSaveDestination,
} from '../modules/transfer-out/services/transferPostSaveOrchestrator';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import {
  filterTransferDocuments,
  getAvailableStockForSku,
  resolveTransferStatusMeta,
} from '../modules/transfer-out/services/transferSelectors';
import {
  clearRecoveryCheckpoint,
  loadRecoveryCheckpoint,
  saveRecoveryCheckpoint,
} from '../services/recovery/draftRecoveryService';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

class InMemoryTestStorage implements StorageAdapter {
  private map = new Map<string, string>();
  public failWrites = false;
  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }
  public setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new Error('Simulated QuotaExceededError');
    }
    this.map.set(key, value);
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

function createRepo(storage: StorageAdapter = new InMemoryTestStorage()) {
  const repo = new MockDomainRepository({ storage });
  ensureP1MasterFixturesSeeded(repo);
  return repo;
}

const tests: Array<{ name: string; run: () => void }> = [];
function test(name: string, run: () => void) {
  tests.push({ name, run });
}

test('BUG-01: Canonical status resolver maps all TransferStatus enums consistently', () => {
  assert.equal(resolveTransferStatusMeta(TransferStatus.DRAFT).label, 'Tạm');
  assert.equal(
    resolveTransferStatusMeta(TransferStatus.IN_TRANSIT).label,
    'Đang đi'
  );
  assert.equal(
    resolveTransferStatusMeta(TransferStatus.COMPLETED).label,
    'Hoàn thành'
  );
  assert.equal(
    resolveTransferStatusMeta(TransferStatus.CANCELLED).label,
    'Đã hủy'
  );
});

test('TC-01 & TC-02: Save new Non-RFID Draft and update existing Draft keep single persisted Draft ID & open Draft Detail (Tạm)', () => {
  const repo = createRepo();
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
      inventorySnapshotAtCreation: 80,
      unitValueSnapshot: 15500000,
    },
  ];
  draft.isDirty = true;

  const navigated: string[] = [];
  const outcome1 = executePostSaveNavigationOrchestration({
    intent: 'SAVE_DRAFT_OPEN_DETAIL',
    runPersistence: () => saveTransferDraft(repo, draft, TEST_ACTOR),
    navigate: (p) => navigated.push(p),
  });

  assert.equal(outcome1.phase, 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED');
  assert.equal(outcome1.mutation.document.status, TransferStatus.DRAFT);
  assert.equal(outcome1.target.targetPath, P1_ROUTE_PATHS.EDITOR);
  assert.equal(navigated[0], P1_ROUTE_PATHS.EDITOR);

  // Reopen as persisted draft (isDirty === false) and update same draft
  const reopened = createWorkingDraftFromDocument(
    outcome1.mutation.document,
    repo.getSnapshot()
  );
  assert.equal(reopened.documentId, outcome1.mutation.document.id);
  assert.equal(reopened.documentCode, outcome1.mutation.document.documentCode);
  assert.equal(reopened.isDirty, false);

  reopened.nonRfidLines[0].requestedQuantity = 5;
  reopened.isDirty = true;

  const outcome2 = executePostSaveNavigationOrchestration({
    intent: 'SAVE_DRAFT_OPEN_DETAIL',
    runPersistence: () => saveTransferDraft(repo, reopened, TEST_ACTOR),
    navigate: (p) => navigated.push(p),
  });

  assert.equal(outcome2.phase, 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED');
  assert.equal(outcome2.mutation.document.id, outcome1.mutation.document.id);
  assert.equal(
    outcome2.mutation.document.documentCode,
    outcome1.mutation.document.documentCode
  );
  assert.equal(outcome2.mutation.document.nonRfidLines[0].requestedQuantity, 5);
  // Zero duplicate documents
  const matchingDocs = repo
    .getSnapshot()
    .transferDocuments.filter(
      (d) => d.documentCode === outcome1.mutation.document.documentCode
    );
  assert.equal(matchingDocs.length, 1);
});

test('TC-03 & TC-04: Completing Non-RFID transfer (from Draft or direct) sets IN_TRANSIT ("Đang đi") & navigates to Detail', () => {
  const repo = createRepo();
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
      requestedQuantity: 4,
      inventorySnapshotAtCreation: stockBefore,
      unitValueSnapshot: 15500000,
    },
  ];
  draft.isDirty = true;

  const navigated: string[] = [];
  const completeOutcome = executePostSaveNavigationOrchestration({
    intent: 'COMPLETE_OUTBOUND_OPEN_DETAIL',
    runPersistence: () => completeTransferOutbound(repo, draft, TEST_ACTOR),
    navigate: (p) => navigated.push(p),
  });

  assert.equal(completeOutcome.phase, 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED');
  const doc = completeOutcome.mutation.document;
  assert.equal(doc.status, TransferStatus.IN_TRANSIT);
  assert.equal(resolveTransferStatusMeta(doc.status).label, 'Đang đi');
  assert.equal(doc.receivedById, null);
  assert.equal(doc.receivedAt, null);
  assert.equal(completeOutcome.target.targetPath, P1_ROUTE_PATHS.READONLY_DETAIL);
  assert.equal(navigated[0], P1_ROUTE_PATHS.READONLY_DETAIL);

  // Appears in "Đang đi" tab
  const inTransitList = filterTransferDocuments(
    getTransferDocumentsFromDataset(repo.getSnapshot()),
    {
      sourceWarehouseId: 'WH-A',
      searchQuery: doc.documentCode,
      statusTab: 'IN_TRANSIT',
      filters: {
        creatorQuery: '',
        receiverQuery: '',
        createdDate: '',
        outboundCompletedDate: '',
        receivedDate: '',
        destinationWarehouseId: '',
        minValue: '',
        maxValue: '',
      },
      warehouses: repo.getSnapshot().warehouses,
    }
  );
  assert.equal(inTransitList.items.length, 1);
  assert.equal(inTransitList.items[0].id, doc.id);
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'),
    stockBefore - 4
  );
});

test('TC-05 & TC-06: RFID Draft ("Tạm") and RFID Outbound Completion ("Đang đi") with EPC transition', () => {
  const repo = createRepo();
  const snap = repo.getSnapshot();
  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = [classifyEpcForP1(snap, 'EPC-0008', 'WH-A')];
  draft.isDirty = true;

  const draftRes = saveTransferDraft(repo, draft, TEST_ACTOR);
  assert.equal(draftRes.success, true);
  assert.equal(draftRes.document?.status, TransferStatus.DRAFT);

  const reopened = createWorkingDraftFromDocument(
    draftRes.document!,
    repo.getSnapshot()
  );
  const completeRes = completeTransferOutbound(repo, reopened, TEST_ACTOR);
  assert.equal(completeRes.success, true);
  assert.equal(completeRes.document?.status, TransferStatus.IN_TRANSIT);
  assert.equal(
    resolveTransferStatusMeta(completeRes.document!.status).label,
    'Đang đi'
  );
  assert.equal(
    resolvePostSaveDestination(
      completeRes.document!,
      'COMPLETE_OUTBOUND_OPEN_DETAIL'
    ).targetPath,
    P1_ROUTE_PATHS.READONLY_DETAIL
  );

  const epcAfter = repo
    .getSnapshot()
    .epcs.find((e) => e.epcCode === 'EPC-0008');
  assert.equal(epcAfter?.lifecycleState, 'IN_TRANSIT');
});

test('TC-07: Persisted Draft survives full storage reload with identical documentId and editable state', () => {
  const sharedStorage = new InMemoryTestStorage();
  const repo1 = createRepo(sharedStorage);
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
      inventorySnapshotAtCreation: 150,
      unitValueSnapshot: 2350000,
    },
  ];
  const saved = saveTransferDraft(repo1, draft, TEST_ACTOR);
  assert.equal(saved.success, true);

  // Simulate full reload via brand-new repository on same storage
  const repo2 = new MockDomainRepository({ storage: sharedStorage });
  const reloadedDoc = getTransferDocumentById(repo2, saved.document!.id);
  assert.ok(reloadedDoc);
  assert.equal(reloadedDoc.status, TransferStatus.DRAFT);
  assert.equal(reloadedDoc.documentCode, saved.document!.documentCode);
  const editable = createWorkingDraftFromDocument(
    reloadedDoc,
    repo2.getSnapshot()
  );
  assert.equal(editable.isDirty, false);
  assert.equal(editable.nonRfidLines[0].requestedQuantity, 2);
});

test('TC-08 & TC-09: Navigation guard blocks dirty Back but allows clean Back immediately after save', () => {
  const dirtyBack = evaluateTransferNavigationGuard({
    fromPath: P1_ROUTE_PATHS.EDITOR,
    toPath: P1_ROUTE_PATHS.LIST,
    hasDirtyDraft: true,
    hasPendingScanAttempt: false,
  });
  assert.equal(dirtyBack.blocked, true);
  assert.equal(dirtyBack.reason, 'DIRTY_DRAFT');

  const cleanBack = evaluateTransferNavigationGuard({
    fromPath: P1_ROUTE_PATHS.EDITOR,
    toPath: P1_ROUTE_PATHS.LIST,
    hasDirtyDraft: false,
    hasPendingScanAttempt: false,
  });
  assert.equal(cleanBack.blocked, false);
});

test('TC-10 & TC-11: Persistence failure retains data & retry succeeds; Navigation failure preserves persisted ID without re-mutation', () => {
  const flakyStorage = new InMemoryTestStorage();
  const repo = createRepo(flakyStorage);
  flakyStorage.failWrites = true;

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  draft.nonRfidLines = [
    {
      skuId: 'SKU-003',
      skuCode: 'SKU-003',
      skuName: 'Bàn phím cơ Keychron K2',
      requestedQuantity: 2,
      inventorySnapshotAtCreation: 80,
      unitValueSnapshot: 2100000,
    },
  ];
  draft.isDirty = true;

  // TC-10: Persistence fails cleanly without attempting navigation
  const failOutcome = executePostSaveNavigationOrchestration({
    intent: 'SAVE_DRAFT_OPEN_DETAIL',
    runPersistence: () => saveTransferDraft(repo, draft, TEST_ACTOR),
    navigate: () => {
      throw new Error('Should not navigate when persistence fails');
    },
  });
  assert.equal(failOutcome.phase, 'PERSISTENCE_FAILED');
  assert.equal(failOutcome.navigationAttempted, false);

  // Retry succeeds cleanly without duplicate
  flakyStorage.failWrites = false;
  let preservedTarget: ReturnType<typeof resolvePostSaveDestination> | null =
    null;

  // TC-11: Persistence succeeds but navigation throws -> target ID is preserved!
  const navFailOutcome = executePostSaveNavigationOrchestration({
    intent: 'COMPLETE_OUTBOUND_OPEN_DETAIL',
    runPersistence: () => completeTransferOutbound(repo, draft, TEST_ACTOR),
    navigate: () => {
      throw new Error('Simulated route failure');
    },
    onPreserveNavigationTarget: (t) => {
      preservedTarget = t;
    },
  });
  assert.equal(navFailOutcome.phase, 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED');
  if (navFailOutcome.phase === 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED') {
    assert.ok(preservedTarget);
    assert.equal(navFailOutcome.target.status, TransferStatus.IN_TRANSIT);
    assert.ok(getTransferDocumentById(repo, navFailOutcome.target.documentId));
  }
});

test('TC-12: Double submission on completeTransferOutbound is idempotent (single document & single stock deduction)', () => {
  const repo = createRepo();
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
      requestedQuantity: 3,
      inventorySnapshotAtCreation: stockBefore,
      unitValueSnapshot: 15500000,
    },
  ];

  const first = completeTransferOutbound(repo, draft, TEST_ACTOR);
  assert.equal(first.success, true);

  const second = completeTransferOutbound(repo, draft, TEST_ACTOR);
  assert.equal(second.success, false);
  assert.equal(second.errorCode, 'TRANSFER_ALREADY_DISPATCHED');
  assert.equal(second.document?.id, first.document?.id);
  assert.equal(
    getAvailableStockForSku(repo.getSnapshot(), 'WH-A', 'SKU-001'),
    stockBefore - 3
  );
});

test('TC-13 & TC-14: P1->P2 lifecycle transitions IN_TRANSIT -> COMPLETED & preserves historical completed docs (PC-RET-0001/0002)', () => {
  const repo = createRepo();
  ensureP10FixturesSeeded(repo);

  // Historical return transfers must remain COMPLETED with receiver audit metadata
  const allTransfers = getTransferDocumentsFromDataset(repo.getSnapshot());
  const ret1 = allTransfers.find((d) => d.documentCode === 'PC-RET-0001');
  const ret2 = allTransfers.find((d) => d.documentCode === 'PC-RET-0002');
  assert.ok(ret1 && ret2);
  assert.equal(ret1.status, TransferStatus.COMPLETED);
  assert.equal(ret2.status, TransferStatus.COMPLETED);
  assert.ok(ret1.receivedByName && ret1.receivedAt);

  // Full P1 -> P2 Non-RFID flow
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
      inventorySnapshotAtCreation: 150,
      unitValueSnapshot: 2350000,
    },
  ];
  const p1Complete = completeTransferOutbound(repo, draft, TEST_ACTOR);
  assert.equal(p1Complete.success, true);
  assert.equal(p1Complete.document!.status, TransferStatus.IN_TRANSIT);

  // P2 destination receiving completes -> transitions to COMPLETED ("Hoàn thành")
  const p2Complete = completeNonRfidReceipt(repo, {
    transferId: p1Complete.document!.id,
    activeWarehouseId: 'WH-B',
    actualQuantitiesBySkuId: { 'SKU-002': 2 },
    actor: TEST_ACTOR,
  });
  assert.equal(p2Complete.success, true);

  const syncedTransfer = getTransferDocumentById(repo, p1Complete.document!.id);
  assert.equal(syncedTransfer?.status, TransferStatus.COMPLETED);
  assert.ok(syncedTransfer?.receivedByName && syncedTransfer?.receivedAt);
});

test('Recovery checkpoint cleanup removes saved session checkpoint while preserving unrelated sessions', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  } as Storage;

  const draft1 = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );
  const draft2 = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.NON_RFID
  );

  saveRecoveryCheckpoint(
    {
      moduleId: 'P1',
      actorId: 'ACT-1',
      warehouseId: 'WH-A',
      documentId: null,
      workingSessionId: draft1.workingOperationId,
      documentCode: null,
      baseDocumentRevision: null,
      recordedWorkingPayload: draft1,
      referencedCommittedOperationIds: [],
      lastBusinessSavedAt: null,
    },
    mockStorage
  );
  saveRecoveryCheckpoint(
    {
      moduleId: 'P1',
      actorId: 'ACT-1',
      warehouseId: 'WH-A',
      documentId: null,
      workingSessionId: draft2.workingOperationId,
      documentCode: null,
      baseDocumentRevision: null,
      recordedWorkingPayload: draft2,
      referencedCommittedOperationIds: [],
      lastBusinessSavedAt: null,
    },
    mockStorage
  );

  clearRecoveryCheckpoint(
    {
      actorId: 'ACT-1',
      warehouseId: 'WH-A',
      moduleId: 'P1',
      documentId: null,
      workingSessionId: draft1.workingOperationId,
    },
    mockStorage
  );

  const loaded1 = loadRecoveryCheckpoint(
    {
      actorId: 'ACT-1',
      warehouseId: 'WH-A',
      moduleId: 'P1',
      documentId: null,
      workingSessionId: draft1.workingOperationId,
    },
    mockStorage
  );
  const loaded2 = loadRecoveryCheckpoint(
    {
      actorId: 'ACT-1',
      warehouseId: 'WH-A',
      moduleId: 'P1',
      documentId: null,
      workingSessionId: draft2.workingOperationId,
    },
    mockStorage
  );
  assert.equal(loaded1.checkpoint, null);
  assert.ok(loaded2.checkpoint);
});

let passed = 0;
for (const t of tests) {
  try {
    t.run();
    passed += 1;
    console.log(`✓ ${t.name}`);
  } catch (err) {
    console.error(`✗ ${t.name}`);
    console.error(err);
    process.exit(1);
  }
}
console.log(`\nPhase 08 Refinement #07 P1 suite: ${passed}/${tests.length} PASS`);
