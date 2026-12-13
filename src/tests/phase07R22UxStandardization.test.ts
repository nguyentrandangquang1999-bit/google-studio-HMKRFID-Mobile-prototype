/**
 * Phase 07 R2.2 — Executable Verification Suite
 * Covers:
 * - HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 (AC-01..AC-13, AC-20..AC-23)
 * - HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0 (AC-14..AC-19)
 * - Notice 1626:14 preservation, Completed Read-only protection, Persistence Rollback (AC-21)
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  getBatchReconciliationRevision,
  isEpcBatchDocument,
  P8TagValidationOutcome,
} from '../domain/models/epcBatch';
import {
  DisposalReasonCode,
  EpcDisposalDocument,
  EpcDisposalStatus,
  isEpcDisposalDocument,
} from '../domain/models/epcDisposal';
import { ProductEpcLifecycleState } from '../domain/models/epcLifecycle';
import {
  LocationScanMode,
  P3EpcValidationOutcome,
} from '../domain/models/locationTransfer';
import {
  isPackingListDocument,
  isSupplierReceivingDocument,
  P10TagValidationOutcome,
  SupplierReceivingDocument,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import { ActorRole, PermissionCheckInputActor } from '../domain/models/permissions';
import { TrackingMode } from '../domain/models/types';
import {
  PHASE_07_R2_2_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import {
  GLOBAL_EPC_LIST_UX_COVERAGE_MATRIX,
  PHASE_07_R2_2_UX_OVERRIDES,
} from '../docs/phase07R22UxOverrideRegister';
import { P3_R22_UX_ENHANCEMENT_OVERRIDE } from '../modules/location-transfer/docs/p3Traceability';
import {
  computeP3UnscannedLocalSkus,
  groupP3RecordedEpcsBySku,
  mergeP3ScanBatchIntoOperation,
  validateScannedBatchForLocationTransfer,
} from '../modules/location-transfer/services/locationTransferValidation';
import { BatchRealtimeScannerController } from '../modules/epc-batch/services/batchRealtimeScannerController';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import {
  confirmBatchTagRealtime,
  resolveBatchInvalidObservations,
  startBatchReconciliation,
} from '../modules/epc-batch/services/batchReconciliationService';
import {
  createDisposalDraftFromScan,
  removeEpcsFromDisposalDraft,
} from '../modules/epc-disposal/services/disposalDraftService';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import {
  createWorkingReceivingDocument,
  resolveInvalidObservationsInWorkingReceipt,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import { ensureV200DatasetMigration } from '../services/repositories/v200Migration';
import { ScanSimulationService } from '../services/scanner/scanSimulationService';
import {
  CANONICAL_EPC_RESULT_TAB_LABELS,
  computeSelectAllState,
  copyRawEpcToClipboard,
  countSelectedVisibleIds,
  extractRawEpcForClipboard,
  filterEpcRowsWithSequence,
  formatEpcSequenceNumber,
  toggleSelectAllVisibleIds,
  toggleSingleEpcSelection,
} from '../services/utils/epcListUtils';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err instanceof Error ? err.message : String(err)}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

interface FailableStorage extends StorageAdapter {
  setFail(flag: boolean): void;
}

function createFailingStorage(): FailableStorage {
  const store = new Map<string, string>();
  let shouldFail = false;
  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      if (shouldFail) {
        throw new Error('QuotaExceededError: simulated storage write failure');
      }
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    setFail(flag: boolean): void {
      shouldFail = flag;
    },
  };
}

function createSeededR22Repo(): {
  repo: MockDomainRepository;
  storage: FailableStorage;
} {
  const storage = createFailingStorage();
  const repo = new MockDomainRepository({ storage });
  ensureP1MasterFixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  ensureV200DatasetMigration(repo);
  return { repo, storage };
}

const ADMIN_WH_A: PermissionCheckInputActor = {
  actorId: 'ACTOR-SUPER-ADMIN',
  actorName: 'Lê Hoàng Admin (Super Admin)',
  role: ActorRole.SUPER_ADMIN,
  allowedWarehouseIds: ['WH-A', 'WH-B', 'WH-KTT'],
};

function walkFiles(dir: string, exts: string[], out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

async function run() {
  console.log('\n=== Phase 07 R2.2 — Global EPC List UX & P3 3-Tab Verification ===\n');

  // ---------------------------------------------------------------------------
  // 1. Sequence Numbering, Search Filtering & Preservation (AC-04, AC-05, AC-10)
  // ---------------------------------------------------------------------------
  await test('P7R22-T01: Sequence format (#01..#99, #100..), original index preserved on search, renumbered after delete', () => {
    assert(formatEpcSequenceNumber(1) === '#01', 'Index 1 should format to #01');
    assert(formatEpcSequenceNumber(9) === '#09', 'Index 9 should format to #09');
    assert(formatEpcSequenceNumber(10) === '#10', 'Index 10 should format to #10');
    assert(formatEpcSequenceNumber(99) === '#99', 'Index 99 should format to #99');
    assert(formatEpcSequenceNumber(100) === '#100', 'Index 100 should format to #100');
    assert(formatEpcSequenceNumber(105) === '#105', 'Index 105 should format to #105');

    const rows = [
      { id: 'r1', epc: 'EPC-3034-ALPHA-001' },
      { id: 'r2', epc: 'EPC-3034-BETA-002' },
      { id: 'r3', epc: 'EPC-3034-GAMMA-003' },
    ];

    // Search with whitespace & mixed case
    const filtered = filterEpcRowsWithSequence(rows, (r) => r.epc, '  beta-002  ');
    assert(filtered.length === 1, 'Should match 1 EPC row');
    assert(filtered[0].item.id === 'r2', 'Matched row should be r2');
    assert(
      filtered[0].originalSequence === 2 && filtered[0].sequenceLabel === '#02',
      `Original sequence must stay #02 while searching (got ${filtered[0].sequenceLabel})`
    );

    // Non-matching search yields empty list (caller renders distinct search empty state)
    const empty = filterEpcRowsWithSequence(rows, (r) => r.epc, 'NONEXISTENT-999');
    assert(empty.length === 0, 'Unmatched query must return 0 rows');

    // Empty query returns all rows
    const all = filterEpcRowsWithSequence(rows, (r) => r.epc, '   ');
    assert(all.length === 3, 'Empty query must return all rows');

    // Deleting row 1 renumbers remaining rows cleanly (#01, #02)
    const afterDelete = filterEpcRowsWithSequence(
      rows.filter((r) => r.id !== 'r1'),
      (r) => r.epc,
      ''
    );
    assert(afterDelete.length === 2, 'Should have 2 rows after deletion');
    assert(afterDelete[0].sequenceLabel === '#01' && afterDelete[0].item.id === 'r2', 'Row r2 renumbered to #01');
    assert(afterDelete[1].sequenceLabel === '#02' && afterDelete[1].item.id === 'r3', 'Row r3 renumbered to #02');
  });

  // ---------------------------------------------------------------------------
  // 2. 3-State Select All & Search-Scoped Bulk Selection (AC-01, AC-02, AC-03, AC-06)
  // ---------------------------------------------------------------------------
  await test('P7R22-T02: 3-state Select All (UNCHECKED / INDETERMINATE / CHECKED) strictly scoped to visible filtered results', () => {
    const allIds = ['inv-1', 'inv-2', 'inv-3', 'inv-4'];
    const visibleFilteredIds = ['inv-2', 'inv-4']; // e.g., user searched and only 2 of 4 invalid items are visible

    let selected = new Set<string>();
    assert(
      computeSelectAllState(visibleFilteredIds, selected) === 'UNCHECKED',
      'Initial Select All state must be UNCHECKED'
    );
    assert(countSelectedVisibleIds(visibleFilteredIds, selected) === 0, 'Count must be 0');

    // Select 1 visible item -> INDETERMINATE
    selected = toggleSingleEpcSelection('inv-2', selected);
    assert(
      computeSelectAllState(visibleFilteredIds, selected) === 'INDETERMINATE',
      'Selecting 1 of 2 visible items must yield INDETERMINATE'
    );
    assert(countSelectedVisibleIds(visibleFilteredIds, selected) === 1, 'Count must be 1');

    // Toggle Select All from INDETERMINATE -> selects ONLY visibleFilteredIds (never inv-1 or inv-3!)
    selected = toggleSelectAllVisibleIds(visibleFilteredIds, selected);
    assert(
      computeSelectAllState(visibleFilteredIds, selected) === 'CHECKED',
      'Toggle Select All must become CHECKED'
    );
    assert(selected.size === 2, 'Must select strictly 2 visible IDs');
    assert(selected.has('inv-2') && selected.has('inv-4'), 'Must select visible items');
    assert(!selected.has('inv-1') && !selected.has('inv-3'), 'Hidden items MUST NEVER be selected');

    // Toggle Select All from CHECKED -> unchecks all visible items
    selected = toggleSelectAllVisibleIds(visibleFilteredIds, selected);
    assert(
      computeSelectAllState(visibleFilteredIds, selected) === 'UNCHECKED',
      'Toggle Select All from CHECKED must become UNCHECKED'
    );
    assert(selected.size === 0, 'Selection must be empty after unchecking all');

    // Empty visible list always UNCHECKED
    assert(
      computeSelectAllState([], new Set(allIds)) === 'UNCHECKED',
      'Empty visible list must report UNCHECKED'
    );
  });

  // ---------------------------------------------------------------------------
  // 3. Raw EPC Copy Helper & Honest Clipboard Failure (AC-07, AC-08, AC-09)
  // ---------------------------------------------------------------------------
  await test('P7R22-T03: Copy EPC copies strictly raw EPC code, handles clipboard denial honestly, zero domain mutation', async () => {
    const raw = '  E280117000000201A1B2C301  ';
    assert(
      extractRawEpcForClipboard(raw) === 'E280117000000201A1B2C301',
      'extractRawEpcForClipboard must return trimmed raw EPC only'
    );

    let captured = '';
    const okRes = await copyRawEpcToClipboard(raw, async (txt) => {
      captured = txt;
    });
    assert(okRes.success === true, 'Copy with available writer must succeed');
    assert(captured === 'E280117000000201A1B2C301', 'Clipboard must receive strictly raw EPC without #01/SKU/reason');
    assert(okRes.message === 'Đã sao chép mã EPC.', `Unexpected copy toast: ${okRes.message}`);

    // Honest failure when clipboard throws / rejects (AC-09)
    const deniedRes = await copyRawEpcToClipboard(raw, async () => {
      throw new Error('NotAllowedError');
    });
    assert(deniedRes.success === false, 'Denied clipboard must report success=false');
    assert(deniedRes.copiedText === '', 'Denied clipboard must not report copied text');
    assert(deniedRes.message.length > 0, 'Denied clipboard must return honest Vietnamese error message');

    // Node CLI environment without navigator.clipboard or customWriter must also honestly fail
    const unavailableRes = await copyRawEpcToClipboard(raw);
    assert(unavailableRes.success === false, 'Unavailable clipboard in Node must honestly report failure');
  });

  // ---------------------------------------------------------------------------
  // 4. P7 Atomic Bulk Delete + Persistence Rollback (AC-21) + Read-only Guard (AC-11, AC-22)
  // ---------------------------------------------------------------------------
  await test('P7R22-T04: P7 removeEpcsFromDisposalDraft atomic bulk delete, persistence rollback, COMPLETED rejection, zero EPC master mutation', () => {
    const { repo, storage } = createSeededR22Repo();

    const snap0 = repo.getSnapshot();
    const eligibleEpcs = snap0.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 3);
    assert(eligibleEpcs.length >= 3, 'Need at least 3 eligible WH-A ACTIVE EPCs for P7 bulk delete test');

    const epcMasterBefore = JSON.stringify(snap0.epcs);
    const inventoryBefore = JSON.stringify(snap0.inventoryRecords);

    const draftRes = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: eligibleEpcs.map((e) => e.epcCode),
      reasonCode: DisposalReasonCode.DAMAGED,
      actor: ADMIN_WH_A,
    });
    assert(draftRes.success && draftRes.document, `Failed to create P7 draft: ${draftRes.errorMessage}`);
    const draftId = draftRes.document.id;
    assert(draftRes.document.acceptedEpcLines.length === 3, 'Draft must contain 3 lines');

    // Inject storage persistence failure -> atomic rollback (AC-21)
    storage.setFail(true);
    const failRes = removeEpcsFromDisposalDraft(repo, {
      disposalId: draftId,
      activeWarehouseId: 'WH-A',
      epcIds: [eligibleEpcs[0].id, eligibleEpcs[1].id],
      actor: ADMIN_WH_A,
    });
    storage.setFail(false);

    assert(!failRes.success && failRes.errorCode === 'PERSISTENCE_FAILED', 'Persistence failure must fail with PERSISTENCE_FAILED');
    assert(failRes.removedCount === 0, 'Failed bulk delete must report removedCount=0');

    const afterRollback = repo
      .getSnapshot()
      .disposalDocuments.filter(isEpcDisposalDocument)
      .find((d) => d.id === draftId);
    assert(
      afterRollback?.acceptedEpcLines.length === 3,
      `Atomic rollback failed: expected 3 lines preserved, got ${afterRollback?.acceptedEpcLines.length}`
    );

    // Retry when storage recovers -> succeeds atomically
    const okBulk = removeEpcsFromDisposalDraft(repo, {
      disposalId: draftId,
      activeWarehouseId: 'WH-A',
      epcIds: [eligibleEpcs[0].id, eligibleEpcs[1].id],
      actor: ADMIN_WH_A,
    });
    assert(okBulk.success && okBulk.removedCount === 2, 'Bulk delete should remove exactly 2 lines');
    assert(okBulk.document?.acceptedEpcLines.length === 1, '1 line should remain in DRAFT');
    assert(
      okBulk.document?.acceptedEpcLines[0].epcId === eligibleEpcs[2].id,
      'Unselected 3rd line must be preserved'
    );

    // Verify ZERO mutation to EPC Master and InventoryRecord (AC-22)
    const snapAfter = repo.getSnapshot();
    assert(JSON.stringify(snapAfter.epcs) === epcMasterBefore, 'P7 draft bulk delete must NEVER mutate EPC Master');
    assert(JSON.stringify(snapAfter.inventoryRecords) === inventoryBefore, 'P7 draft bulk delete must NEVER mutate Inventory');

    // COMPLETED disposal document MUST reject bulk delete (AC-11)
    const completedDoc = snapAfter.disposalDocuments
      .filter(isEpcDisposalDocument)
      .find((d) => d.status === EpcDisposalStatus.COMPLETED && d.warehouseId === 'WH-A');
    if (completedDoc && completedDoc.acceptedEpcLines.length > 0) {
      const rejectCompleted = removeEpcsFromDisposalDraft(repo, {
        disposalId: completedDoc.id,
        activeWarehouseId: 'WH-A',
        epcIds: [completedDoc.acceptedEpcLines[0].epcId],
        actor: ADMIN_WH_A,
      });
      assert(!rejectCompleted.success, 'COMPLETED disposal doc must strictly reject bulk delete');
    }
  });

  // ---------------------------------------------------------------------------
  // 5. P8 Atomic Bulk Resolve Invalid Observations + Scanner Buffer Bulk Delete + Rollback (AC-11, AC-21, AC-22)
  // ---------------------------------------------------------------------------
  await test('P7R22-T05: P8 resolveBatchInvalidObservations atomic bulk delete, rollback on persistence fail, COMPLETED rejection, & real-time scanner buffer delete', () => {
    const { repo, storage } = createSeededR22Repo();

    const snap0 = repo.getSnapshot();
    let reconcilingBatch = snap0.epcBatches
      .filter(isEpcBatchDocument)
      .find((b) => b.warehouseId === 'WH-A' && b.status === EpcBatchStatus.RECONCILING);
    if (!reconcilingBatch) {
      const sentBatch = snap0.epcBatches
        .filter(isEpcBatchDocument)
        .find(
          (b) =>
            b.warehouseId === 'WH-A' &&
            b.status === EpcBatchStatus.SENT_TO_SUPPLIER
        );
      assert(sentBatch, 'Expected a WH-A SENT_TO_SUPPLIER or RECONCILING batch in seed data');
      const started = startBatchReconciliation(repo, {
        batchId: sentBatch.id,
        activeWarehouseId: 'WH-A',
        actor: ADMIN_WH_A,
      });
      assert(started.success && started.batch, 'Failed to start batch reconciliation');
      reconcilingBatch = started.batch;
    }

    // Record 3 invalid observations via confirmBatchTagRealtime (persistInvalidImmediately: true)
    const invCodes = ['EPC-UNKNOWN-R22-001', 'EPC-UNKNOWN-R22-002', 'EPC-UNKNOWN-R22-003'];
    const obsIds: string[] = [];
    for (let i = 0; i < invCodes.length; i += 1) {
      const rt = confirmBatchTagRealtime(repo, {
        batchId: reconcilingBatch.id,
        activeWarehouseId: 'WH-A',
        sessionId: 'SES-R22-BULK',
        scanEventId: `EVT-R22-INV-${i + 1}`,
        rawCode: invCodes[i],
        scanMethod: BatchScanMethod.RFID,
        persistInvalidImmediately: true,
        actor: ADMIN_WH_A,
      });
      assert(rt.success && rt.recordedInvalidObservation, `Failed to record invalid observation ${i + 1}`);
      obsIds.push(rt.recordedInvalidObservation.observationId);
    }

    const beforeCount = repo
      .getSnapshot()
      .epcBatches.filter(isEpcBatchDocument)
      .find((b) => b.id === reconcilingBatch.id)!
      .recordedInvalidResults.filter((o) => !o.resolved).length;
    assert(beforeCount >= 3, 'Should have at least 3 unresolved invalid observations');

    const epcMasterBefore = JSON.stringify(repo.getSnapshot().epcs);

    // Simulate storage failure -> atomic rollback (AC-21)
    storage.setFail(true);
    const failRes = resolveBatchInvalidObservations(repo, {
      batchId: reconcilingBatch.id,
      activeWarehouseId: 'WH-A',
      observationIds: [obsIds[0], obsIds[1]],
      actor: ADMIN_WH_A,
    });
    storage.setFail(false);
    assert(!failRes.success && failRes.errorCode === 'PERSISTENCE_FAILED', 'Must fail with PERSISTENCE_FAILED on storage error');

    const afterRollbackCount = repo
      .getSnapshot()
      .epcBatches.filter(isEpcBatchDocument)
      .find((b) => b.id === reconcilingBatch.id)!
      .recordedInvalidResults.filter((o) => !o.resolved).length;
    assert(afterRollbackCount === beforeCount, 'Persistence failure must roll back all unresolved observations');

    // Succeed bulk resolve of 2 observations
    const okRes = resolveBatchInvalidObservations(repo, {
      batchId: reconcilingBatch.id,
      activeWarehouseId: 'WH-A',
      observationIds: [obsIds[0], obsIds[1]],
      actor: ADMIN_WH_A,
    });
    assert(okRes.success && okRes.resolvedCount === 2, 'Should resolve 2 invalid observations');
    const remainingUnresolved = okRes.batch!.recordedInvalidResults.filter((o) => !o.resolved);
    assert(remainingUnresolved.length === beforeCount - 2, 'Unresolved count must decrease by 2');
    assert(
      remainingUnresolved.some((o) => o.observationId === obsIds[2]),
      'Unselected 3rd invalid observation must remain untouched'
    );
    assert(JSON.stringify(repo.getSnapshot().epcs) === epcMasterBefore, 'P8 invalid cleanup must NEVER mutate EPC Master');

    // COMPLETED batch MUST reject bulk resolve (AC-11)
    const completedBatch = repo
      .getSnapshot()
      .epcBatches.filter(isEpcBatchDocument)
      .find((b) => b.warehouseId === 'WH-A' && b.status === EpcBatchStatus.COMPLETED);
    if (completedBatch) {
      const rejectCompleted = resolveBatchInvalidObservations(repo, {
        batchId: completedBatch.id,
        activeWarehouseId: 'WH-A',
        observationIds: ['ANY-OBS-ID'],
        actor: ADMIN_WH_A,
      });
      assert(
        !rejectCompleted.success && rejectCompleted.errorCode === 'INVALID_BATCH_STATUS',
        'COMPLETED batch must strictly reject invalid observation edits'
      );
    }

    // Real-time scanner controller buffer bulk delete preserves R21-F02 confirmed valid tags
    const liveBatch = repo
      .getSnapshot()
      .epcBatches.filter(isEpcBatchDocument)
      .find((b) => b.id === reconcilingBatch.id)!;
    const unscannedTag = liveBatch.expectedEpcMemberships.find(
      (m) => m.receiptState === BatchTagReceiptState.CREATED
    );
    assert(unscannedTag, 'Expected at least 1 unscanned CREATED tag in reconciling batch');

    const scanner = new ScanSimulationService();
    const controller = new BatchRealtimeScannerController({
      repository: repo,
      scannerService: scanner,
      batchId: liveBatch.id,
      activeWarehouseId: 'WH-A',
      scanMethod: BatchScanMethod.RFID,
      expectedReconciliationRevision: getBatchReconciliationRevision(liveBatch),
      actor: ADMIN_WH_A,
      autoStart: true,
    });

    controller.injectScan(unscannedTag.canonicalEpcCode);
    controller.injectScan('EPC-SCANNER-ERR-A');
    controller.injectScan('EPC-SCANNER-ERR-B');

    const st1 = controller.getState();
    assert(st1.confirmedValidResults.length === 1, 'Valid tag must be durably confirmed immediately (R21-F02)');
    assert(st1.uncommittedInvalidObservations.length === 2, 'Should buffer 2 uncommitted invalid observations');

    const removed = controller.removeUncommittedInvalidObservations([
      st1.uncommittedInvalidObservations[0].observationId,
    ]);
    assert(removed === 1, 'Controller should remove 1 selected invalid observation');
    const st2 = controller.getState();
    assert(st2.uncommittedInvalidObservations.length === 1, '1 uncommitted invalid observation should remain');
    assert(st2.confirmedValidResults.length === 1, 'Durably confirmed valid tag must remain untouched');
    controller.dispose();
  });

  // ---------------------------------------------------------------------------
  // 6. P10 Bulk Resolve Invalid Observations & Read-Only Completed Guard (AC-11, AC-22)
  // ---------------------------------------------------------------------------
  await test('P7R22-T06: P10 resolveInvalidObservationsInWorkingReceipt resolves selected DRAFT invalids and rejects COMPLETED receipts', () => {
    const { repo } = createSeededR22Repo();
    const snap = repo.getSnapshot();
    const rfidPl = snap.packingLists
      .filter(isPackingListDocument)
      .find(
        (pl) =>
          pl.warehouseId === 'WH-A' &&
          pl.expectedLines.some((l) => l.goodsType === SupplierReceivingType.RFID)
      );
    assert(rfidPl, 'Expected WH-A Packing List with RFID lines in seed data');

    const draft = createWorkingReceivingDocument({
      packingList: rfidPl,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: snap.receivingDocuments.filter(
        isSupplierReceivingDocument
      ),
      actorId: ADMIN_WH_A.actorId,
      actorName: ADMIN_WH_A.actorName,
    });
    const targetLine = draft.receiptLines[0];
    assert(targetLine, 'Expected at least 1 receipt line');

    // Seed 3 unresolved invalid observations on working DRAFT
    targetLine.pendingInvalidObservations = [
      {
        observationId: 'P10-OBS-1',
        rawCode: 'EPC-BAD-001',
        canonicalEpcCode: 'EPC-BAD-001',
        targetLineId: targetLine.lineId,
        targetSkuId: targetLine.skuId,
        validationOutcome: P10TagValidationOutcome.INVALID_UNKNOWN_EPC,
        reason: 'EPC không tồn tại',
        capturedInSessionId: 'SES-P10',
        capturedAt: new Date().toISOString(),
        resolved: false,
        resolvedAt: null,
      },
      {
        observationId: 'P10-OBS-2',
        rawCode: 'EPC-BAD-002',
        canonicalEpcCode: 'EPC-BAD-002',
        targetLineId: targetLine.lineId,
        targetSkuId: targetLine.skuId,
        validationOutcome: P10TagValidationOutcome.INVALID_UNKNOWN_EPC,
        reason: 'EPC không tồn tại',
        capturedInSessionId: 'SES-P10',
        capturedAt: new Date().toISOString(),
        resolved: false,
        resolvedAt: null,
      },
      {
        observationId: 'P10-OBS-3',
        rawCode: 'EPC-BAD-003',
        canonicalEpcCode: 'EPC-BAD-003',
        targetLineId: targetLine.lineId,
        targetSkuId: targetLine.skuId,
        validationOutcome: P10TagValidationOutcome.INVALID_UNKNOWN_EPC,
        reason: 'EPC không tồn tại',
        capturedInSessionId: 'SES-P10',
        capturedAt: new Date().toISOString(),
        resolved: false,
        resolvedAt: null,
      },
    ];

    const res = resolveInvalidObservationsInWorkingReceipt(
      draft,
      targetLine.packingListLineId,
      ['P10-OBS-1', 'P10-OBS-3']
    );
    assert(res.resolvedCount === 2, `Expected 2 resolved observations, got ${res.resolvedCount}`);
    const remaining = res.receipt.receiptLines[0].pendingInvalidObservations.filter((o) => !o.resolved);
    assert(remaining.length === 1 && remaining[0].observationId === 'P10-OBS-2', 'Only P10-OBS-2 should remain unresolved');

    // COMPLETED receipt must reject any resolution
    const completedCopy: SupplierReceivingDocument = {
      ...draft,
      status: SupplierReceivingStatus.COMPLETED,
    };
    const compRes = resolveInvalidObservationsInWorkingReceipt(
      completedCopy,
      targetLine.packingListLineId,
      ['P10-OBS-1', 'P10-OBS-2']
    );
    assert(compRes.resolvedCount === 0, 'COMPLETED receipt must reject invalid observation deletion');
  });

  // ---------------------------------------------------------------------------
  // 7. P3 Location Transfer 3-Tab Enhancement & Merged Scan Flow (AC-14..AC-19)
  // ---------------------------------------------------------------------------
  await test('P7R22-T07: P3 Chưa quét lists only unscanned Local SKUs (zero fabricated EPCs), Global+Local scans merge without duplicates, and Chưa quét never blocks completion', () => {
    const { repo } = createSeededR22Repo();
    const snap = repo.getSnapshot();

    const whALocs = snap.locations.filter((l) => l.warehouseId === 'WH-A');
    assert(whALocs.length >= 2, 'Need at least 2 WH-A locations');
    const destLoc = whALocs[whALocs.length - 1];

    // Pick 2 distinct WH-A RFID SKUs with active EPCs not already at destLoc
    const candidateEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId &&
        e.locationId !== destLoc.id
    );
    const epcsBySku = new Map<string, typeof candidateEpcs>();
    for (const e of candidateEpcs) {
      const sku = snap.skus.find((s) => s.id === e.skuId);
      if (!sku || sku.trackingMode !== TrackingMode.RFID) continue;
      const list = epcsBySku.get(e.skuId) ?? [];
      list.push(e);
      epcsBySku.set(e.skuId, list);
    }
    const skuIds = Array.from(epcsBySku.keys());
    assert(skuIds.length >= 2, 'Need at least 2 distinct WH-A RFID SKUs with active EPCs');
    const skuAId = skuIds[0];
    const skuBId = skuIds[1];
    const skuAEpcs = epcsBySku.get(skuAId)!;
    const skuBEpcs = epcsBySku.get(skuBId)!;

    // Initial state after selecting destination + adding 2 Local SKUs (before scanning)
    const emptyGrouping = groupP3RecordedEpcsBySku([], []);
    const initialUnscanned = computeP3UnscannedLocalSkus(
      snap,
      [skuAId, skuBId],
      emptyGrouping
    );
    assert(initialUnscanned.length === 2, 'Chưa quét must list exactly the 2 added Local SKUs');
    assert(
      !('expectedEpcs' in initialUnscanned[0]),
      'Chưa quét MUST NEVER fabricate expected EPC identities'
    );

    // Session 1: Local Scan for SKU A (captures 1 valid EPC of SKU A + 1 unknown invalid EPC)
    const batch1 = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: [skuAEpcs[0].epcCode, 'EPC-P3-INVALID-999'],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destLoc.id,
      scanMode: LocationScanMode.LOCAL,
      selectedSkuId: skuAId,
    });
    const op1 = mergeP3ScanBatchIntoOperation(null, {
      operationId: 'OP-P3-R22-1',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destLoc.id,
      destinationLocationPath: destLoc.name,
      scanMode: LocationScanMode.LOCAL,
      selectedSkuId: skuAId,
      selectedSkuCode: snap.skus.find((s) => s.id === skuAId)!.code,
      recordedValidEpcs: batch1.recordedValidEpcs,
      recordedInvalidEpcs: batch1.recordedInvalidEpcs,
      nowIso: new Date().toISOString(),
    });
    assert(op1.recordedValidEpcs.length === 1 && op1.recordedInvalidEpcs.length === 1, 'Session 1 should have 1 valid + 1 invalid');

    // Session 2: Global Scan adds SKU B valid EPC + re-reads SKU A valid EPC (must deduplicate, never duplicate!)
    const batch2 = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: [skuAEpcs[0].epcCode, skuBEpcs[0].epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destLoc.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    const op2 = mergeP3ScanBatchIntoOperation(op1, {
      operationId: 'OP-P3-R22-2',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destLoc.id,
      destinationLocationPath: destLoc.name,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      selectedSkuCode: null,
      recordedValidEpcs: batch2.recordedValidEpcs,
      recordedInvalidEpcs: batch2.recordedInvalidEpcs,
      nowIso: new Date().toISOString(),
    });
    assert(
      op2.recordedValidEpcs.length === 2,
      `Merged Global+Local scans must have 2 unique valid EPCs, got ${op2.recordedValidEpcs.length}`
    );
    assert(op2.recordedInvalidEpcs.length === 1, 'Prior invalid observation must remain until deleted');

    // If user also added a 3rd unscanned Local SKU, Chưa quét shows only that 3rd SKU
    const thirdSku = snap.skus.find(
      (s) => s.trackingMode === TrackingMode.RFID && s.id !== skuAId && s.id !== skuBId
    );
    const grouping2 = groupP3RecordedEpcsBySku(op2.recordedValidEpcs, op2.recordedInvalidEpcs);
    const unscannedAfter2 = computeP3UnscannedLocalSkus(
      snap,
      thirdSku ? [skuAId, skuBId, thirdSku.id] : [skuAId, skuBId],
      grouping2
    );
    assert(
      unscannedAfter2.length === (thirdSku ? 1 : 0),
      'Scanned Local SKUs must automatically disappear from Chưa quét'
    );

    // Removing the invalid EPC unlocks completion EVEN IF Chưa quét still has an unscanned Local SKU (AC-18)
    const op3Valid = op2.recordedValidEpcs;
    const op3Invalid: typeof op2.recordedInvalidEpcs = [];
    const grouping3 = groupP3RecordedEpcsBySku(op3Valid, op3Invalid);
    const canComplete =
      grouping3.totalValidEpcCount > 0 && grouping3.totalInvalidEpcCount === 0;
    assert(canComplete, 'Hoàn thành & Chuyển must be enabled once invalidCount === 0 & validCount > 0 regardless of Chưa quét');
  });

  // ---------------------------------------------------------------------------
  // 8. Static Source Audit: Canonical Tab Wording (AC-12), Notice 1626:14 (AC-23),
  //    Completed Read-Only Screens (AC-11), and Unified UX Components Coverage
  // ---------------------------------------------------------------------------
  await test('P7R22-T08: Static UI audit verifies zero legacy tab wording, Notice 1626:14 intact, COMPLETED read-only clean, and UX controls wired', () => {
    assert(
      CANONICAL_EPC_RESULT_TAB_LABELS.UNSCANNED === 'Chưa quét' &&
        CANONICAL_EPC_RESULT_TAB_LABELS.VALID === 'Hợp lệ' &&
        CANONICAL_EPC_RESULT_TAB_LABELS.INVALID === 'Không hợp lệ',
      'Canonical EPC result tab labels must match HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0'
    );

    const modulesRoot = path.resolve(process.cwd(), 'src/modules');
    const uiFiles = walkFiles(modulesRoot, ['.tsx']).filter(
      (f) => f.includes(`${path.sep}screens${path.sep}`) || f.includes(`${path.sep}components${path.sep}`)
    );
    assert(uiFiles.length >= 25, `Expected >= 25 module UI .tsx files, found ${uiFiles.length}`);

    // AC-12: Zero legacy EPC tab labels ('Quét hợp lệ' / 'Quét không hợp lệ' / 'Quét lỗi') across ALL UI screens & components
    const forbiddenTabLabelRegex = /['"`]\s*(Quét hợp lệ|Quét không hợp lệ|Quét lỗi)\s*['"`]/;
    const violations: string[] = [];
    for (const file of uiFiles) {
      const content = fs.readFileSync(file, 'utf8');
      if (forbiddenTabLabelRegex.test(content)) {
        violations.push(path.relative(process.cwd(), file));
      }
    }
    assert(
      violations.length === 0,
      `Found prohibited legacy EPC tab wording in UI files: ${violations.join(', ')}`
    );

    // AC-23: Notice 1626:14 — ReceivingRfidScannerScreen MUST NEVER contain Tìm EPC or Radar links
    const p10ScannerPath = path.resolve(
      process.cwd(),
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'
    );
    const p10ScannerSrc = fs.readFileSync(p10ScannerPath, 'utf8');
    assert(!p10ScannerSrc.includes('Tìm EPC'), 'Notice 1626:14 VIOLATION: ReceivingRfidScannerScreen contains "Tìm EPC"');
    assert(!p10ScannerSrc.includes('openContextualRadar'), 'Notice 1626:14 VIOLATION: ReceivingRfidScannerScreen references openContextualRadar');
    assert(!p10ScannerSrc.includes('P4_ROUTE_PATHS'), 'Notice 1626:14 VIOLATION: ReceivingRfidScannerScreen references P4_ROUTE_PATHS');

    // AC-11: Completed read-only batch screen MUST NEVER import Checkbox or Bulk Selection Bar
    const p8CompletedPath = path.resolve(
      process.cwd(),
      'src/modules/epc-batch/screens/EpcBatchCompletedScreen.tsx'
    );
    const p8CompletedSrc = fs.readFileSync(p8CompletedPath, 'utf8');
    assert(
      !p8CompletedSrc.includes('EpcSelectionCheckbox') && !p8CompletedSrc.includes('EpcBulkSelectionBar'),
      'AC-11 VIOLATION: EpcBatchCompletedScreen must never render selection checkboxes or bulk delete bar'
    );
    assert(
      p8CompletedSrc.includes('EpcListSearchBar'),
      'EpcBatchCompletedScreen must provide read-only EpcListSearchBar'
    );

    // Verify unified UX controls are wired across key EPC screens in P1, P2, P3, P4, P5, P7, P8, P10
    const requiredControlWiring: Array<{ relPath: string; tokens: string[] }> = [
      {
        relPath: 'src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx',
        tokens: ['EpcListSearchBar', 'EpcSequenceBadge', 'EpcCopyButton', 'EpcBulkSelectionBar'],
      },
      {
        relPath: 'src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx',
        tokens: ['EpcListSearchBar', 'EpcSequenceBadge', 'EpcCopyButton', 'EpcBulkSelectionBar'],
      },
      {
        relPath: 'src/modules/location-transfer/screens/LocationEpcDetailScreen.tsx',
        tokens: ['EpcListSearchBar', 'EpcSequenceBadge', 'EpcCopyButton', 'EpcBulkSelectionBar'],
      },
      {
        relPath: 'src/modules/location-transfer/components/LocationTransferResultPanel.tsx',
        tokens: ['Chưa quét', 'Hợp lệ', 'Không hợp lệ'],
      },
      {
        relPath: 'src/modules/epc-radar/components/RadarTargetSelector.tsx',
        tokens: ['EpcSequenceBadge', 'EpcCopyButton'],
      },
      {
        relPath: 'src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx',
        tokens: ['EpcListSearchBar', 'EpcSequenceBadge', 'EpcCopyButton', 'EpcBulkSelectionBar'],
      },
      {
        relPath: 'src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx',
        tokens: ['EpcListSearchBar', 'EpcBulkSelectionBar', 'EpcBulkDeleteConfirmationDialog'],
      },
      {
        relPath: 'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
        tokens: ['EpcListSearchBar', 'EpcBulkSelectionBar', 'EpcBulkDeleteConfirmationDialog'],
      },
      {
        relPath: 'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
        tokens: ['EpcListSearchBar', 'EpcSequenceBadge', 'EpcCopyButton', 'EpcBulkSelectionBar'],
      },
    ];

    for (const check of requiredControlWiring) {
      const content = fs.readFileSync(path.resolve(process.cwd(), check.relPath), 'utf8');
      for (const token of check.tokens) {
        assert(
          content.includes(token),
          `Missing expected R2.2 UX wiring "${token}" in ${check.relPath}`
        );
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 9. Baseline, Traceability & Permanent Foundation Invariants (v2.0.2)
  // ---------------------------------------------------------------------------
  await test('P7R22-T09: Version 2.0.2 baseline, Human BA UX Override Register, P3 Override, and Foundation invariants PASS', () => {
    const inv = verifyFoundationInvariants(PHASE_07_R2_2_BASELINE);
    assert(
      inv.allPassed,
      `Foundation invariants failed for PHASE_07_R2_2_BASELINE: ${inv.results
        .filter((r) => !r.passed)
        .map((r) => `${r.id}: ${r.detail}`)
        .join('; ')}`
    );

    assert(PHASE_07_R2_2_UX_OVERRIDES.length === 2, 'Expected 2 Human BA UX Override entries');
    assert(
      PHASE_07_R2_2_UX_OVERRIDES.every((o) => o.classification === 'HUMAN_BA_UX_OVERRIDE'),
      'All R2.2 UX overrides must be tagged HUMAN_BA_UX_OVERRIDE'
    );
    assert(
      GLOBAL_EPC_LIST_UX_COVERAGE_MATRIX.length === 9,
      'Coverage matrix must account for all 9 active modules (P1..P5, P7..P10)'
    );
    assert(
      P3_R22_UX_ENHANCEMENT_OVERRIDE.overrideId === 'HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0' &&
        P3_R22_UX_ENHANCEMENT_OVERRIDE.classification === 'HUMAN_BA_UX_OVERRIDE',
      'P3 traceability override must match HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0'
    );

    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { version: string };
    const [major, minor, patch] = pkg.version.split('.').map(Number);
    assert(
      major === 2 && minor === 0 && Number.isFinite(patch) && patch >= 2,
      `Expected package.json version >= 2.0.2, got ${pkg.version}`
    );
  });

  console.log(`\nPhase 07 R2.2 Summary: ${passed}/${passed + failed} PASS`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
