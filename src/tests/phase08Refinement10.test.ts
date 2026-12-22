import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_DEMO_ACTOR as TEST_ACTOR } from '../domain/models/permissions';
import {
  isTransferDocument,
  P1EpcValidationOutcome,
  TransferDocument,
  TransferGoodsType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../domain/models/transfer';
import { P2_ROUTE_PATHS } from '../modules/transfer-in/p2Routes';
import { resolveReceivingDetailViewMode } from '../modules/transfer-in/services/receivingNavigationGuard';
import {
  executeReceivingPostSaveOrchestration,
  ReceivingPostSaveNavigationTarget,
  resolveReceivingPostSaveDestination,
} from '../modules/transfer-in/services/receivingPostSaveOrchestrator';
import { resolveNonRfidQuantityVisualState } from '../modules/transfer-in/services/receivingValidation';
import {
  commitP2ScanRecordBatch,
  completeNonRfidReceipt,
  completeRfidReceipt,
  saveNonRfidReceiptProgress,
  saveRfidReceiptProgress,
} from '../modules/transfer-in/services/transferInboundService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  completeTransferOutbound,
  createWorkingDraftFromSetup,
  getTransferDocumentById,
  saveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import {
  getAvailableStockForSku,
  resolveTransferStatusMeta,
} from '../modules/transfer-out/services/transferSelectors';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

class InMemoryTestStorage implements StorageAdapter {
  private map = new Map<string, string>();
  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }
  public setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

function createRepo(): MockDomainRepository {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  ensureP1MasterFixturesSeeded(repo);
  return repo;
}

function dispatchRfidTransferForP2(
  repo: MockDomainRepository
): TransferDocument {
  const snap = repo.getSnapshot();
  const validRecords = snap.epcs
    .map((e) => classifyEpcForP1(snap, e.epcCode, 'WH-A'))
    .filter((rec) => rec.validationOutcome === P1EpcValidationOutcome.VALID_STANDARD)
    .slice(0, 2);
  assert.ok(validRecords.length >= 2, 'Expected >=2 valid EPCs in WH-A');

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = validRecords;
  draft.isDirty = true;

  const completed = completeTransferOutbound(repo, draft, TEST_ACTOR);
  assert.equal(completed.success, true);
  assert.ok(completed.document);
  assert.equal(completed.document.status, TransferStatus.IN_TRANSIT);
  return completed.document;
}

function dispatchNonRfidTransferForP2(
  repo: MockDomainRepository,
  qty = 10
): TransferDocument {
  const stockBefore = getAvailableStockForSku(
    repo.getSnapshot(),
    'WH-A',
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
      requestedQuantity: qty,
      inventorySnapshotAtCreation: stockBefore,
      unitValueSnapshot: 15500000,
    },
  ];
  draft.isDirty = true;

  const completed = completeTransferOutbound(repo, draft, TEST_ACTOR);
  assert.equal(completed.success, true);
  assert.ok(completed.document);
  assert.equal(completed.document.status, TransferStatus.IN_TRANSIT);
  return completed.document;
}

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

const tests: Array<{ name: string; run: () => void }> = [];
function test(name: string, run: () => void) {
  tests.push({ name, run });
}

// =========================================================================
// REQ-01: Unified Transfer / Receiving Document Card & Spacing
// =========================================================================

test('REQ-01: Shared WarehouseRouteDisplay provides inline card route and dialog summary box', () => {
  const src = readSource('src/components/shared/WarehouseRouteDisplay.tsx');
  assert.ok(src.includes('export const WarehouseRouteInline'));
  assert.ok(src.includes('export const WarehouseRouteSummaryBox'));
  assert.ok(src.includes('data-warehouse-route="inline"'));
  assert.ok(src.includes('data-warehouse-route="dialog-summary"'));
  assert.ok(src.includes('break-words [overflow-wrap:anywhere]'));
});

test('REQ-01: P1 TransferDocumentCard and P2 InboundTransferDocumentCard share unified layout, spacing, and badges', () => {
  const p1Card = readSource(
    'src/modules/transfer-out/components/TransferDocumentCard.tsx'
  );
  const p2Card = readSource(
    'src/modules/transfer-in/components/InboundTransferDocumentCard.tsx'
  );

  // Both use WarehouseRouteInline & unified card markers
  assert.ok(p1Card.includes('WarehouseRouteInline'));
  assert.ok(p2Card.includes('WarehouseRouteInline'));
  assert.ok(p1Card.includes('data-unified-transfer-card="P1"'));
  assert.ok(p2Card.includes('data-unified-transfer-card="P2"'));

  // Both use canonical status badge & HMK blue RFID / purple Thường badges
  assert.ok(p1Card.includes('resolveTransferStatusMeta'));
  assert.ok(p2Card.includes('resolveTransferStatusMeta'));
  assert.ok(p2Card.includes('bg-[#F3E8FF] text-[#8200DB]'));
  assert.ok(p2Card.includes('bg-[#DBEAFE] text-[#1447E6]'));

  // Improved visual separation between Người chuyển & Người nhận on both cards
  assert.ok(p1Card.includes('space-y-[14px]'));
  assert.ok(p2Card.includes('space-y-[14px]'));
  assert.ok(p1Card.includes('pt-[12px] border-t border-[#F3F4F6]'));
  assert.ok(p2Card.includes('pt-[12px] border-t border-[#F3F4F6]'));
  assert.ok(p1Card.includes('Người chuyển') && p1Card.includes('Người nhận'));
  assert.ok(p2Card.includes('Người chuyển') && p2Card.includes('Người nhận'));

  // P2 keeps truthful domain quantities (actual received when COMPLETED, dispatched when IN_TRANSIT)
  assert.ok(p2Card.includes('TransferStatus.COMPLETED'));
  assert.ok(p2Card.includes('Hàng hoá'));
});

// =========================================================================
// REQ-02: P2 Post-Save & Post-Completion Navigation Orchestration
// =========================================================================

test('REQ-02 TC-01: P2 RFID Save Draft persists progress without changing source transfer from IN_TRANSIT and targets Receiving Draft Detail', () => {
  const repo = createRepo();
  const rfidInTransit = dispatchRfidTransferForP2(repo);

  const firstEpc = rfidInTransit.handoff!.dispatchedEpcs[0].epcCode;
  const batch = commitP2ScanRecordBatch(repo, {
    transferId: rfidInTransit.id,
    operationId: 'OP-R10-RFID-DRAFT',
    activeWarehouseId: rfidInTransit.destinationWarehouseId,
    rawEpcCodes: [firstEpc],
    existingValidEpcs: [],
    existingUnexpectedEligibleEpcs: [],
    existingInvalidEpcs: [],
    actor: TEST_ACTOR,
  });
  assert.equal(batch.success, true);

  let navigatedPath: string | null = null;
  let preserved: ReceivingPostSaveNavigationTarget | null = null;
  const beforeCount = repo.getSnapshot().transferDocuments.length;

  const outcome = executeReceivingPostSaveOrchestration({
    intent: 'SAVE_DRAFT_OPEN_DETAIL',
    runPersistence: () =>
      saveRfidReceiptProgress(repo, {
        transferId: rfidInTransit.id,
        activeWarehouseId: rfidInTransit.destinationWarehouseId,
        recordedValidEpcs: batch.recordedValidEpcs,
        recordedUnexpectedEligibleEpcs: batch.recordedUnexpectedEligibleEpcs,
        recordedInvalidEpcs: batch.recordedInvalidEpcs,
        actor: TEST_ACTOR,
      }),
    navigate: (targetPath) => {
      navigatedPath = targetPath;
    },
    onPreserveNavigationTarget: (t) => {
      preserved = t;
    },
  });

  assert.equal(outcome.phase, 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED');
  assert.equal(navigatedPath, P2_ROUTE_PATHS.DETAIL);
  assert.ok(preserved !== null);
  const preservedTarget = preserved as ReceivingPostSaveNavigationTarget;
  assert.equal(preservedTarget.transferId, rfidInTransit.id);
  // Source transfer MUST stay IN_TRANSIT while receipt progressStatus becomes SAVED
  assert.equal(outcome.mutation.document.status, TransferStatus.IN_TRANSIT);
  assert.equal(
    outcome.mutation.document.receipt?.progressStatus,
    TransferReceivingProgressStatus.SAVED
  );
  assert.equal(repo.getSnapshot().transferDocuments.length, beforeCount);
});

test('REQ-02 TC-02: P2 Non-RFID Save Draft persists progress and targets Receiving Draft Detail without creating duplicates', () => {
  const repo = createRepo();
  const nonRfidInTransit = dispatchNonRfidTransferForP2(repo, 10);

  const qtyMap: Record<string, string> = {};
  for (const line of nonRfidInTransit.handoff!.dispatchedNonRfidLines) {
    qtyMap[line.skuId] = String(Math.max(0, line.dispatchedQuantity - 1));
  }

  let navigatedPath: string | null = null;
  const beforeCount = repo.getSnapshot().transferDocuments.length;

  const outcome = executeReceivingPostSaveOrchestration({
    intent: 'SAVE_DRAFT_OPEN_DETAIL',
    runPersistence: () =>
      saveNonRfidReceiptProgress(repo, {
        transferId: nonRfidInTransit.id,
        activeWarehouseId: nonRfidInTransit.destinationWarehouseId,
        actualQuantitiesBySkuId: qtyMap,
        actor: TEST_ACTOR,
      }),
    navigate: (targetPath) => {
      navigatedPath = targetPath;
    },
  });

  assert.equal(outcome.phase, 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED');
  assert.equal(navigatedPath, P2_ROUTE_PATHS.DETAIL);
  assert.equal(outcome.mutation.document.status, TransferStatus.IN_TRANSIT);
  assert.equal(
    outcome.mutation.document.receipt?.progressStatus,
    TransferReceivingProgressStatus.SAVED
  );
  assert.equal(repo.getSnapshot().transferDocuments.length, beforeCount);
});

test('REQ-02 TC-03: P2 RFID Complete transitions directly to persisted READ_ONLY_DETAIL (COMPLETED)', () => {
  const repo = createRepo();
  const rfidInTransit = dispatchRfidTransferForP2(repo);

  const allDispatchedCodes = rfidInTransit.handoff!.dispatchedEpcs.map(
    (e) => e.epcCode
  );
  const batch = commitP2ScanRecordBatch(repo, {
    transferId: rfidInTransit.id,
    operationId: 'OP-R10-RFID-COMPLETE',
    activeWarehouseId: rfidInTransit.destinationWarehouseId,
    rawEpcCodes: allDispatchedCodes,
    existingValidEpcs: [],
    existingUnexpectedEligibleEpcs: [],
    existingInvalidEpcs: [],
    actor: TEST_ACTOR,
  });
  assert.equal(batch.success, true);

  let navigatedPath: string | null = null;
  const outcome = executeReceivingPostSaveOrchestration({
    intent: 'COMPLETE_RECEIPT_OPEN_DETAIL',
    runPersistence: () =>
      completeRfidReceipt(repo, {
        transferId: rfidInTransit.id,
        activeWarehouseId: rfidInTransit.destinationWarehouseId,
        recordedValidEpcs: batch.recordedValidEpcs,
        recordedUnexpectedEligibleEpcs: batch.recordedUnexpectedEligibleEpcs,
        recordedInvalidEpcs: batch.recordedInvalidEpcs,
        hasPendingScanAttempt: false,
        operationId: 'OP-R10-RFID-COMPLETE',
        actor: TEST_ACTOR,
      }),
    navigate: (targetPath) => {
      navigatedPath = targetPath;
    },
  });

  assert.equal(outcome.phase, 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED');
  assert.equal(navigatedPath, P2_ROUTE_PATHS.DETAIL);
  assert.equal(outcome.mutation.document.status, TransferStatus.COMPLETED);

  // When pendingCompletionSuccess is null and selectedTransfer is the persisted COMPLETED doc,
  // ReceivingDetailScreen resolves directly to READ_ONLY_DETAIL (never FALLBACK or empty host).
  const mode = resolveReceivingDetailViewMode({
    selectedTransfer: outcome.mutation.document,
    activeWarehouseId: rfidInTransit.destinationWarehouseId,
    pendingCompletionSuccess: null,
  });
  assert.equal(mode, 'READ_ONLY_DETAIL');
});

test('REQ-02 TC-04: P2 Non-RFID Complete (including valid shortage) transitions directly to READ_ONLY_DETAIL', () => {
  const repo = createRepo();
  const nonRfidInTransit = dispatchNonRfidTransferForP2(repo, 10);

  const qtyMap: Record<string, string> = {};
  for (const line of nonRfidInTransit.handoff!.dispatchedNonRfidLines) {
    // Deliberate shortage (8 < 10) -> must remain non-blocking!
    qtyMap[line.skuId] = String(Math.max(0, line.dispatchedQuantity - 2));
  }

  let navigatedPath: string | null = null;
  const outcome = executeReceivingPostSaveOrchestration({
    intent: 'COMPLETE_RECEIPT_OPEN_DETAIL',
    runPersistence: () =>
      completeNonRfidReceipt(repo, {
        transferId: nonRfidInTransit.id,
        activeWarehouseId: nonRfidInTransit.destinationWarehouseId,
        actualQuantitiesBySkuId: qtyMap,
        operationId: 'OP-R10-NONRFID-COMPLETE',
        actor: TEST_ACTOR,
      }),
    navigate: (targetPath) => {
      navigatedPath = targetPath;
    },
  });

  assert.equal(outcome.phase, 'PERSISTENCE_AND_NAVIGATION_SUCCEEDED');
  assert.equal(navigatedPath, P2_ROUTE_PATHS.DETAIL);
  assert.equal(outcome.mutation.document.status, TransferStatus.COMPLETED);

  const mode = resolveReceivingDetailViewMode({
    selectedTransfer: outcome.mutation.document,
    activeWarehouseId: nonRfidInTransit.destinationWarehouseId,
    pendingCompletionSuccess: null,
  });
  assert.equal(mode, 'READ_ONLY_DETAIL');
});

test('REQ-02 TC-05: Persistence failure stays on editor (navigationAttempted = false); Navigation failure after persistence preserves target without duplicate commit', () => {
  const repo = createRepo();
  const nonRfidInTransit = dispatchNonRfidTransferForP2(repo, 5);

  const qtyMap: Record<string, string> = {};
  for (const line of nonRfidInTransit.handoff!.dispatchedNonRfidLines) {
    qtyMap[line.skuId] = String(line.dispatchedQuantity);
  }

  // Case A: Controlled persistence failure -> no navigation, retryable
  let navCalls = 0;
  const failOutcome = executeReceivingPostSaveOrchestration({
    intent: 'COMPLETE_RECEIPT_OPEN_DETAIL',
    runPersistence: () =>
      completeNonRfidReceipt(repo, {
        transferId: nonRfidInTransit.id,
        activeWarehouseId: nonRfidInTransit.destinationWarehouseId,
        actualQuantitiesBySkuId: qtyMap,
        operationId: 'OP-R10-FAIL-RETRY',
        actor: TEST_ACTOR,
        injectControlledFailure: { reason: 'Simulated Race Condition' },
      }),
    navigate: () => {
      navCalls += 1;
    },
  });
  assert.equal(failOutcome.phase, 'PERSISTENCE_FAILED');
  assert.equal(failOutcome.navigationAttempted, false);
  assert.equal(navCalls, 0);

  // Case B: Persistence succeeds, navigation throws -> preservedTarget enables safe direct reopen
  let preserved: ReceivingPostSaveNavigationTarget | null = null;
  const navFailOutcome = executeReceivingPostSaveOrchestration({
    intent: 'COMPLETE_RECEIPT_OPEN_DETAIL',
    runPersistence: () =>
      completeNonRfidReceipt(repo, {
        transferId: nonRfidInTransit.id,
        activeWarehouseId: nonRfidInTransit.destinationWarehouseId,
        actualQuantitiesBySkuId: qtyMap,
        operationId: 'OP-R10-FAIL-RETRY',
        actor: TEST_ACTOR,
      }),
    navigate: () => {
      throw new Error('Simulated route failure');
    },
    onPreserveNavigationTarget: (t) => {
      preserved = t;
    },
  });

  assert.equal(navFailOutcome.phase, 'PERSISTENCE_SUCCEEDED_NAVIGATION_FAILED');
  assert.ok(preserved !== null);
  const preservedTarget = preserved as ReceivingPostSaveNavigationTarget;
  assert.equal(preservedTarget.transferId, nonRfidInTransit.id);
  assert.equal(preservedTarget.targetPath, P2_ROUTE_PATHS.DETAIL);
  assert.equal(
    getTransferDocumentById(repo, nonRfidInTransit.id)?.status,
    TransferStatus.COMPLETED
  );
});

test('REQ-02 TC-06: SAVE_DRAFT_EXIT resolves to LIST while SAVE_DRAFT_OPEN_DETAIL & COMPLETE resolve to DETAIL', () => {
  const repo = createRepo();
  const doc = dispatchNonRfidTransferForP2(repo, 4);
  assert.ok(isTransferDocument(doc));
  assert.equal(
    resolveReceivingPostSaveDestination(doc, 'SAVE_DRAFT_EXIT').targetPath,
    P2_ROUTE_PATHS.LIST
  );
  assert.equal(
    resolveReceivingPostSaveDestination(doc, 'SAVE_DRAFT_OPEN_DETAIL')
      .targetPath,
    P2_ROUTE_PATHS.DETAIL
  );
  assert.equal(
    resolveReceivingPostSaveDestination(doc, 'COMPLETE_RECEIPT_OPEN_DETAIL')
      .targetPath,
    P2_ROUTE_PATHS.DETAIL
  );
});

test('REQ-02 TC-07: Source guard verifies ReceivingWorkflowContext preserves selectedTransferId on Save & Complete and P2 screens wire orchestrator cleanly', () => {
  const ctxSrc = readSource(
    'src/modules/transfer-in/state/ReceivingWorkflowContext.tsx'
  );
  const rfidSrc = readSource(
    'src/modules/transfer-in/screens/RfidReceivingEditorView.tsx'
  );
  const nonRfidSrc = readSource(
    'src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx'
  );
  const detailSrc = readSource(
    'src/modules/transfer-in/screens/ReceivingDetailScreen.tsx'
  );
  const readonlySrc = readSource(
    'src/modules/transfer-in/screens/ReceivingReadOnlyDetailView.tsx'
  );

  // Context keeps selectedTransferId on saveProgress, saveNonRfidProgress, completeRfid, completeNonRfid
  assert.ok(ctxSrc.includes('lastPersistedNavigationTarget'));
  assert.ok(ctxSrc.includes('setSelectedTransferId(result.document.id)'));
  assert.ok(!rfidSrc.includes('setTimeout'));
  assert.ok(!nonRfidSrc.includes('setTimeout'));
  assert.ok(rfidSrc.includes("intent: 'SAVE_DRAFT_OPEN_DETAIL'"));
  assert.ok(rfidSrc.includes("intent: 'COMPLETE_RECEIPT_OPEN_DETAIL'"));
  assert.ok(nonRfidSrc.includes("intent: 'SAVE_DRAFT_OPEN_DETAIL'"));
  assert.ok(nonRfidSrc.includes("intent: 'COMPLETE_RECEIPT_OPEN_DETAIL'"));
  assert.ok(detailSrc.includes('data-p2-nav-recovery-card="true"'));
  assert.ok(readonlySrc.includes('data-p2-post-complete-banner="true"'));
});

test('REQ-02 TC-08: P1 Refinement #07 regression — outbound transfer completes to IN_TRANSIT ("Đang đi")', () => {
  const repo = createRepo();
  const stockBefore = getAvailableStockForSku(
    repo.getSnapshot(),
    'WH-A',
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
      requestedQuantity: 2,
      inventorySnapshotAtCreation: stockBefore,
      unitValueSnapshot: 15500000,
    },
  ];
  draft.isDirty = true;

  const saved = saveTransferDraft(repo, draft, TEST_ACTOR);
  assert.equal(saved.success, true);
  assert.equal(saved.document?.status, TransferStatus.DRAFT);

  const completed = completeTransferOutbound(
    repo,
    { ...draft, documentId: saved.document!.id },
    TEST_ACTOR
  );
  assert.equal(completed.success, true);
  assert.equal(completed.document?.status, TransferStatus.IN_TRANSIT);
  assert.equal(
    resolveTransferStatusMeta(completed.document!.status).label,
    'Đang đi'
  );
});

// =========================================================================
// REQ-03: Global Completion Dialog Design Standard Audit
// =========================================================================

test('REQ-03: All active modules normal completion dialogs use HMK Primary Blue (#155DFC) and P1/P2 show WarehouseRouteSummaryBox', () => {
  const p1Editor = readSource(
    'src/modules/transfer-out/screens/TransferEditorScreen.tsx'
  );
  const p2Dialogs = readSource(
    'src/modules/transfer-in/components/ReceivingDialogs.tsx'
  );
  const p2RfidEditor = readSource(
    'src/modules/transfer-in/screens/RfidReceivingEditorView.tsx'
  );
  const p2NonRfidEditor = readSource(
    'src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx'
  );
  const p3Dialogs = readSource(
    'src/modules/location-transfer/components/LocationDialogs.tsx'
  );
  const p5Detail = readSource(
    'src/modules/stocktake/screens/StocktakeDetailScreen.tsx'
  );
  const p7Dialog = readSource(
    'src/modules/epc-disposal/components/DisposalConfirmationDialog.tsx'
  );
  const p8Dialogs = readSource(
    'src/modules/epc-batch/components/EpcBatchDialogs.tsx'
  );
  const p10Dialogs = readSource(
    'src/modules/packing-receiving/components/PackingReceivingDialogs.tsx'
  );

  // P1 completion dialog switched from dark -> primary + WarehouseRouteSummaryBox
  const p1CompleteBlockStart = p1Editor.indexOf(
    'title="Hoàn thành phiếu chuyển?"'
  );
  assert.ok(p1CompleteBlockStart > -1);
  const p1CompleteBlock = p1Editor.slice(
    p1CompleteBlockStart,
    p1CompleteBlockStart + 1400
  );
  assert.ok(p1CompleteBlock.includes('confirmTone="primary"'));
  assert.ok(!p1CompleteBlock.includes('confirmTone="dark"'));
  assert.ok(p1CompleteBlock.includes('WarehouseRouteSummaryBox'));

  // P2 completion dialogs: Primary Blue #155DFC + WarehouseRouteSummaryBox
  assert.ok(p2Dialogs.includes('WarehouseRouteSummaryBox'));
  assert.ok(p2Dialogs.includes('bg-[#155DFC]'));
  assert.ok(p2RfidEditor.includes('sourceWarehouseName={sourceWarehouseName}'));
  assert.ok(
    p2RfidEditor.includes('destinationWarehouseName={destWarehouseName}')
  );
  assert.ok(
    p2NonRfidEditor.includes('sourceWarehouseName={sourceWarehouseName}')
  );
  assert.ok(
    p2NonRfidEditor.includes('destinationWarehouseName={destWarehouseName}')
  );
  // P2 RFID shortage irreversible LOST dialog keeps danger red + WarehouseRouteSummaryBox
  const shortageIdx = p2RfidEditor.indexOf('title="Xác nhận nhận thiếu EPC?"');
  assert.ok(shortageIdx > -1);
  const shortageBlock = p2RfidEditor.slice(shortageIdx, shortageIdx + 1200);
  assert.ok(shortageBlock.includes('confirmTone="danger"'));
  assert.ok(shortageBlock.includes('WarehouseRouteSummaryBox'));

  // P3, P5, P8/P9, P10 normal completion dialogs use Primary Blue #155DFC
  assert.ok(p3Dialogs.includes('bg-[#155DFC]'));
  assert.ok(p5Detail.includes('confirmTone="primary"'));
  assert.ok(p8Dialogs.includes('bg-[#155DFC]'));
  assert.ok(p8Dialogs.includes('border border-[#D1D5DC] bg-white'));
  assert.ok(p10Dialogs.includes('bg-[#155DFC]'));

  // P7 destructive disposal intentionally preserves semantic red
  assert.ok(p7Dialog.includes('bg-[#E7000B]'));
});

// =========================================================================
// REQ-04: P2 Document Detail Information Card Alignment to P1 Visual Anchor
// =========================================================================

test('REQ-04: P2 ReceivingDetailMetadata aligns to P1 TransferDocumentMetadata (separate horizontal Trạng thái & Loại badge rows + divider + 2-col grid)', () => {
  const p2Meta = readSource(
    'src/modules/transfer-in/components/ReceivingDetailMetadata.tsx'
  );
  const p1Meta = readSource(
    'src/modules/transfer-out/components/TransferDocumentMetadata.tsx'
  );

  assert.ok(
    p2Meta.includes('data-receiving-detail-metadata="unified-p1-anchor"')
  );
  assert.ok(p2Meta.includes('rounded-[14px]'));
  assert.ok(p2Meta.includes('data-receiving-status-badge="true"'));
  assert.ok(p2Meta.includes('data-receiving-type-badge='));
  assert.ok(p2Meta.includes('bg-[#EFF6FF] text-[#155DFC]'));
  assert.ok(p2Meta.includes('bg-[#F3E8FF] text-[#8200DB]'));
  assert.ok(p2Meta.includes('border-t border-[#F3F4F6] grid grid-cols-2'));
  assert.ok(p1Meta.includes('border-t border-[#F3F4F6] grid grid-cols-2'));
  assert.ok(p2Meta.includes('Người tạo'));
  assert.ok(p2Meta.includes('Ngày tạo'));
  assert.ok(p2Meta.includes('Người nhận'));
  assert.ok(p2Meta.includes('Thời gian nhận'));
});

// =========================================================================
// REQ-05: P2 Non-RFID Receiving Shortage Visual State (Purple)
// =========================================================================

test('REQ-05: resolveNonRfidQuantityVisualState covers full matrix & strict precedence (INVALID > EXCESS > SHORTAGE > MATCH)', () => {
  // Expected = 10
  const match = resolveNonRfidQuantityVisualState(10, '10');
  assert.equal(match.state, 'MATCH');
  assert.equal(match.shortageCount, 0);
  assert.equal(match.excessCount, 0);

  const shortage = resolveNonRfidQuantityVisualState(10, '9');
  assert.equal(shortage.state, 'SHORTAGE');
  assert.equal(shortage.shortageCount, 1);
  assert.equal(shortage.excessCount, 0);
  assert.equal(shortage.validation.valid, true);

  const zeroShortage = resolveNonRfidQuantityVisualState(10, '0');
  assert.equal(zeroShortage.state, 'SHORTAGE');
  assert.equal(zeroShortage.shortageCount, 10);
  assert.equal(zeroShortage.validation.valid, true);
  assert.equal(zeroShortage.validation.parsedValue, 0);

  const excess = resolveNonRfidQuantityVisualState(10, '12');
  assert.equal(excess.state, 'EXCESS');
  assert.equal(excess.excessCount, 2);
  assert.equal(excess.shortageCount, 0);

  // Malformed values resolve to INVALID; empty/whitespace values resolve to EMPTY (Refinement #17 B01)
  for (const invalidVal of ['a', '-1', '1.5']) {
    const res = resolveNonRfidQuantityVisualState(10, invalidVal);
    assert.equal(res.state, 'INVALID', `Expected INVALID for "${invalidVal}"`);
    assert.equal(res.validation.valid, false);
    assert.equal(res.shortageCount, 0);
    assert.equal(res.excessCount, 0);
  }
  for (const emptyVal of ['', '   ']) {
    const res = resolveNonRfidQuantityVisualState(10, emptyVal);
    assert.equal(res.state, 'EMPTY', `Expected EMPTY for "${emptyVal}"`);
    assert.equal(res.validation.valid, false);
    assert.equal(res.shortageCount, 0);
    assert.equal(res.excessCount, 0);
  }

  // Rapid sequential editing transitions: 10 -> 9 -> 12 -> a -> 0 -> 10
  const seq = ['10', '9', '12', 'a', '0', '10'].map(
    (v) => resolveNonRfidQuantityVisualState(10, v).state
  );
  assert.deepEqual(seq, [
    'MATCH',
    'SHORTAGE',
    'EXCESS',
    'INVALID',
    'SHORTAGE',
    'MATCH',
  ]);
});

test('REQ-05: NonRfidReceivingEditorView and ReceivingReadOnlyDetailView apply semantic Purple tokens for Shortage', () => {
  const editorSrc = readSource(
    'src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx'
  );
  const readonlySrc = readSource(
    'src/modules/transfer-in/screens/ReceivingReadOnlyDetailView.tsx'
  );

  // Editor purple shortage styling + contextual banner + preserved excess/invalid
  assert.ok(editorSrc.includes('resolveNonRfidQuantityVisualState'));
  assert.ok(editorSrc.includes('border-[#C4B5FD]'));
  assert.ok(editorSrc.includes('bg-[#F5F3FF] border-[#A855F7] text-[#7E22CE]'));
  assert.ok(editorSrc.includes('data-shortage-banner="true"'));
  assert.ok(editorSrc.includes('border-[#DDD6FE]'));
  assert.ok(editorSrc.includes('Nhận thiếu:'));
  assert.ok(editorSrc.includes('border-[#F0B100]'));
  assert.ok(editorSrc.includes('border-[#FFC9C9]'));

  // Read-only detail also distinguishes Match (green), Shortage (purple), Excess (amber)
  assert.ok(readonlySrc.includes('border-[#C4B5FD]'));
  assert.ok(readonlySrc.includes('text-[#7E22CE]'));
});

// =========================================================================
// Runner
// =========================================================================

let passed = 0;
let failed = 0;

for (const t of tests) {
  try {
    t.run();
    passed += 1;
    console.log(`  PASS  ${t.name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${t.name}`);
    console.error(err);
  }
}

console.log(
  `\nPhase 08 Refinement #10 Test Suite: ${passed} passed, ${failed} failed (total ${tests.length})`
);
if (failed > 0) {
  process.exit(1);
}
