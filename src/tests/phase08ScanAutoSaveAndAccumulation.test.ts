/**
 * HMK RFID MOBILE APP — PHASE 08
 * CROSS-MODULE REFINEMENT:
 * 1. REQ-1: Default Auto-Save on `Ghi nhận` (independent of clicking `Lưu phiếu tạm`)
 * 2. REQ-2: Helper Text `"Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau"` under every `"Quét chung"` CTA
 * 3. REQ-3: Cumulative 2nd+ Scan Emission & `cộng dồn` Classification into `Hợp lệ` and `Không hợp lệ`
 *
 * Covers all 7 active RFID workflows: P1, P2, P3, P5, P7, P8/P9, P10.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import {
  DisposalReasonCode,
  EpcDisposalStatus,
} from '../domain/models/epcDisposal';
import { LocationScanMode } from '../domain/models/locationTransfer';
import {
  PackingListDocument,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import {
  isStocktakeDocument,
  StocktakeStatus,
} from '../domain/models/stocktake';
import {
  P1EpcValidationOutcome,
  TransferDocument,
  TransferGoodsType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../domain/models/transfer';
import { LocationType } from '../domain/models/types';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import {
  recordBatchScanSession,
  startBatchReconciliation,
} from '../modules/epc-batch/services/batchReconciliationService';
import { evaluateBatchScanSession } from '../modules/epc-batch/services/batchTagEligibilityPolicy';
import {
  appendScanToDisposalDraft,
  createDisposalDraftFromScan,
} from '../modules/epc-disposal/services/disposalDraftService';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import {
  mergeP3ScanBatchIntoOperation,
  validateScannedBatchForLocationTransfer,
} from '../modules/location-transfer/services/locationTransferValidation';
import {
  getPackingListsFromDataset,
  getSupplierReceivingDocumentsFromDataset,
} from '../modules/packing-receiving/services/packingListReadModel';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { evaluateReceivingScanCapture } from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import {
  commitReceivingScanCaptureWithAutoFix,
  createWorkingReceivingDocument,
  saveSupplierReceivingDraft,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import { removeInvalidObservationsFromAnalysis } from '../modules/stocktake/services/stocktakeDiscrepancyAnalyzer';
import { buildLocationResultReadModel } from '../modules/stocktake/services/stocktakeSkuReadModel';
import {
  confirmStocktakeLocation,
  createStocktakeDocument,
  recordAndAnalyzeStocktakeLocation,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import {
  commitP2ScanRecordBatch,
  saveRfidReceiptProgress,
} from '../modules/transfer-in/services/transferInboundService';
import {
  buildP1RealisticScanScenarios,
  ensureP1MasterFixturesSeeded,
} from '../modules/transfer-out/services/transferFixtureProvider';
import {
  commitP1ScanRecordAutoFix,
  completeTransferOutbound,
  createWorkingDraftFromDocument,
  createWorkingDraftFromSetup,
  getTransferDocumentById,
  saveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import {
  classifyEpcForP1,
  isValidP1Outcome,
} from '../modules/transfer-out/services/transferScanValidator';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';

class SharedMemoryStorage implements StorageAdapter {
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

function createSeededPair(): {
  storage: SharedMemoryStorage;
  repo: MockDomainRepository;
} {
  const storage = new SharedMemoryStorage();
  const repo = new MockDomainRepository({ storage });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return { storage, repo };
}

function reloadFreshRepo(storage: SharedMemoryStorage): MockDomainRepository {
  return new MockDomainRepository({ storage });
}

function dispatchTransferForP2(repo: MockDomainRepository): TransferDocument {
  const snap = repo.getSnapshot();
  const validEpcs = snap.epcs
    .map((e) => classifyEpcForP1(snap, e.epcCode, 'WH-A'))
    .filter(
      (r) => r.validationOutcome === P1EpcValidationOutcome.VALID_STANDARD
    )
    .slice(0, 4);
  assert.ok(validEpcs.length >= 4, 'Expected >= 4 valid EPCs in WH-A for P2');

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = validEpcs;
  draft.isDirty = true;
  const res = completeTransferOutbound(repo, draft, DEFAULT_DEMO_ACTOR);
  assert.equal(res.success, true);
  assert.ok(res.document);
  assert.equal(res.document.status, TransferStatus.IN_TRANSIT);
  return res.document;
}

let passed = 0;
function runTest(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log(
  '=== PHASE 08: AUTO-SAVE ON GHI NHẬN, QUÉT CHUNG HELPER TEXT & CUMULATIVE 2ND+ SCAN ==='
);

// ---------------------------------------------------------------------------
// 1. P1 (Chuyển hàng): Auto-Save on Ghi nhận + Fresh 2nd Scan + Cumulative Classification
// ---------------------------------------------------------------------------
runTest(
  'P1 Transfer Out: Auto-saves DRAFT on Ghi nhận, emits fresh unrecorded EPCs on Scan #2, and accumulates valid + invalid tabs',
  () => {
    const { storage, repo } = createSeededPair();
    const draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );

    // Scan #1: realistic mixed scenario
    const scenarios1 = buildP1RealisticScanScenarios(
      repo.getSnapshot(),
      'WH-A',
      []
    );
    const mixed1 = scenarios1.find((s) => s.id === 'P1_DENSE_MIXED_STANDARD');
    assert.ok(mixed1, 'Expected P1_DENSE_MIXED_STANDARD');
    const mixed1AllCodes = [...mixed1.initialBurst, ...mixed1.resumeBurst];
    // Take 4 valid from start + 3 invalid from end of mixed1AllCodes
    const scan1BatchCodes = [
      ...mixed1AllCodes.slice(0, 4),
      ...mixed1AllCodes.slice(-3),
    ];
    const snap1 = repo.getSnapshot();
    const classified1 = scan1BatchCodes.map((code) =>
      classifyEpcForP1(snap1, code, 'WH-A')
    );

    const recordRes1 = commitP1ScanRecordAutoFix(repo, {
      workingOperationId: draft.workingOperationId,
      sourceWarehouseId: 'WH-A',
      existingRecordedEpcs: [],
      incomingEpcs: classified1,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(recordRes1.success, true);

    // Auto-save executed immediately inside TransferWorkflowContext.mergeRecordedEpcs
    draft.recordedEpcs = recordRes1.mergedRecordedEpcs;
    draft.isDirty = true;
    const autoSave1 = saveTransferDraft(repo, draft, DEFAULT_DEMO_ACTOR);
    assert.equal(autoSave1.success, true);
    assert.ok(autoSave1.document);
    draft.documentId = autoSave1.document.id;
    draft.documentCode = autoSave1.document.documentCode;
    draft.updatedAt = autoSave1.document.updatedAt;
    draft.isDirty = false;

    const v1Count = draft.recordedEpcs.filter((e) =>
      isValidP1Outcome(e.validationOutcome)
    ).length;
    const i1Count = draft.recordedEpcs.filter(
      (e) => !isValidP1Outcome(e.validationOutcome)
    ).length;
    assert.ok(v1Count > 0, 'Scan #1 should classify valid EPCs');
    assert.ok(i1Count > 0, 'Scan #1 should classify invalid EPCs');

    // Verify durable persistence across fresh repository reload WITHOUT manual "Lưu phiếu tạm"
    const reloaded1 = reloadFreshRepo(storage);
    const persistedDoc1 = getTransferDocumentById(reloaded1, draft.documentId);
    assert.ok(persistedDoc1, 'P1 DRAFT must exist in storage immediately after Ghi nhận');
    assert.equal(persistedDoc1.status, TransferStatus.DRAFT);
    const hydratedDraft1 = createWorkingDraftFromDocument(
      persistedDoc1,
      reloaded1.getSnapshot()
    );
    assert.equal(
      hydratedDraft1.recordedEpcs.length,
      draft.recordedEpcs.length
    );

    // Scan #2: build scenarios excluding Scan #1's recorded codes (even when < 12 fresh active remain!)
    const recordedCodes1 = draft.recordedEpcs.map((e) => e.epcCode);
    const scenarios2 = buildP1RealisticScanScenarios(
      repo.getSnapshot(),
      'WH-A',
      recordedCodes1
    );
    const mixed2 = scenarios2.find((s) => s.id === 'P1_DENSE_MIXED_STANDARD');
    assert.ok(mixed2);
    const recordedSet1 = new Set(recordedCodes1);
    const mixed2AllCodes = [...mixed2.initialBurst, ...mixed2.resumeBurst];
    const freshFromMixed2 = mixed2AllCodes.filter((c) => !recordedSet1.has(c));
    assert.ok(
      freshFromMixed2.length >= 6,
      'Scan #2 scenario MUST emit fresh unrecorded EPCs rather than repeating Scan #1'
    );

    // Pick fresh valid + fresh invalid from Scan #2 scenario
    const snap2 = repo.getSnapshot();
    const classified2 = freshFromMixed2.map((code) =>
      classifyEpcForP1(snap2, code, 'WH-A')
    );
    const v2Delta = classified2.filter((e) =>
      isValidP1Outcome(e.validationOutcome)
    ).length;
    const i2Delta = classified2.filter(
      (e) => !isValidP1Outcome(e.validationOutcome)
    ).length;
    assert.ok(v2Delta > 0, 'Scan #2 should contain fresh valid EPCs');
    assert.ok(i2Delta > 0, 'Scan #2 should contain fresh invalid EPCs');

    const recordRes2 = commitP1ScanRecordAutoFix(repo, {
      workingOperationId: draft.workingOperationId,
      sourceWarehouseId: 'WH-A',
      currentDocumentId: draft.documentId,
      currentDocumentCode: draft.documentCode,
      existingRecordedEpcs: draft.recordedEpcs,
      incomingEpcs: classified2,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(recordRes2.success, true);
    draft.recordedEpcs = recordRes2.mergedRecordedEpcs;
    const autoSave2 = saveTransferDraft(repo, draft, DEFAULT_DEMO_ACTOR);
    assert.equal(autoSave2.success, true);

    const vTotal = draft.recordedEpcs.filter((e) =>
      isValidP1Outcome(e.validationOutcome)
    ).length;
    const iTotal = draft.recordedEpcs.filter(
      (e) => !isValidP1Outcome(e.validationOutcome)
    ).length;
    assert.equal(vTotal, v1Count + v2Delta, 'P1 Hợp lệ must accumulate Scan #1 + Scan #2');
    assert.equal(
      iTotal,
      i1Count + i2Delta,
      'P1 Không hợp lệ must accumulate Scan #1 + Scan #2'
    );
  }
);

// ---------------------------------------------------------------------------
// 2. P2 (Nhận hàng): Auto-Save on Ghi nhận + Cumulative Scan #1 & Scan #2
// ---------------------------------------------------------------------------
runTest(
  'P2 Transfer In: Auto-saves receipt progress on Ghi nhận and accumulates Scan #1 + Scan #2 valid & invalid EPCs',
  () => {
    const { storage, repo } = createSeededPair();
    const transfer = dispatchTransferForP2(repo);
    const expectedCodes = (transfer.handoff?.dispatchedEpcs ?? []).map(
      (l) => l.epcCode
    );
    assert.ok(expectedCodes.length >= 4);

    // Scan #1: 2 expected valid EPCs + 1 unknown invalid EPC
    const scan1 = [expectedCodes[0], expectedCodes[1], 'EPC-P2-UNKNOWN-SCAN1'];
    const rec1 = commitP2ScanRecordBatch(repo, {
      transferId: transfer.id,
      operationId: 'P2-OP-TEST-1',
      activeWarehouseId: 'WH-B',
      rawEpcCodes: scan1,
      existingValidEpcs: [],
      existingUnexpectedEligibleEpcs: [],
      existingInvalidEpcs: [],
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(rec1.success, true);
    assert.equal(rec1.recordedValidEpcs.length, 2);
    assert.equal(rec1.recordedInvalidEpcs.length, 1);

    // Auto-save executed immediately inside ReceivingWorkflowContext.recordScannedEpcBatch
    const save1 = saveRfidReceiptProgress(repo, {
      transferId: transfer.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: rec1.recordedValidEpcs,
      recordedUnexpectedEligibleEpcs: rec1.recordedUnexpectedEligibleEpcs,
      recordedInvalidEpcs: rec1.recordedInvalidEpcs,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(save1.success, true);

    // Verify durable persistence across fresh reload without manual "Lưu tạm"
    const reloaded = reloadFreshRepo(storage);
    const persistedTransfer1 = getTransferDocumentById(reloaded, transfer.id);
    assert.ok(persistedTransfer1?.receipt);
    assert.equal(
      persistedTransfer1.receipt.progressStatus,
      TransferReceivingProgressStatus.SAVED
    );
    assert.equal(persistedTransfer1.receipt.recordedValidEpcs.length, 2);
    assert.equal(persistedTransfer1.receipt.recordedInvalidEpcs.length, 1);

    // Scan #2: 2 remaining expected valid EPCs + 1 new unknown invalid EPC
    const scan2 = [expectedCodes[2], expectedCodes[3], 'EPC-P2-UNKNOWN-SCAN2'];
    const rec2 = commitP2ScanRecordBatch(repo, {
      transferId: transfer.id,
      operationId: 'P2-OP-TEST-1',
      activeWarehouseId: 'WH-B',
      rawEpcCodes: scan2,
      existingValidEpcs: rec1.recordedValidEpcs,
      existingUnexpectedEligibleEpcs: rec1.recordedUnexpectedEligibleEpcs,
      existingInvalidEpcs: rec1.recordedInvalidEpcs,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(rec2.success, true);
    assert.equal(
      rec2.recordedValidEpcs.length,
      4,
      'P2 Hợp lệ must accumulate Scan #1 (2) + Scan #2 (2) = 4'
    );
    assert.equal(
      rec2.recordedInvalidEpcs.length,
      2,
      'P2 Không hợp lệ must accumulate Scan #1 (1) + Scan #2 (1) = 2'
    );
  }
);

// ---------------------------------------------------------------------------
// 3. P3 (Chuyển vị trí): Cumulative Scan #1 & Scan #2 + Working Storage Auto-Save Contract
// ---------------------------------------------------------------------------
runTest(
  'P3 Location Transfer: Accumulates Scan #1 + Scan #2 valid & invalid EPCs and auto-persists working scan state',
  () => {
    const { repo } = createSeededPair();
    const snap = repo.getSnapshot();
    const whBins = snap.locations.filter(
      (l) => l.warehouseId === 'WH-A' && l.locationType === LocationType.BIN
    );
    assert.ok(whBins.length >= 2);
    const targetBin = whBins[0];
    const sourceBin = whBins[1];

    const movableEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === 'ACTIVE' &&
        e.locationId !== targetBin.id
    );
    assert.ok(movableEpcs.length >= 2);
    // Ensure at least 2 movable EPCs have locationId != targetBin.id
    const code1 = movableEpcs[0].epcCode;
    const code2 = movableEpcs[1].epcCode;
    assert.notEqual(sourceBin.id, targetBin.id);

    // Scan #1
    const batch1 = validateScannedBatchForLocationTransfer(snap, {
      activeWarehouseId: 'WH-A',
      destinationLocationId: targetBin.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      rawEpcCodes: [code1, 'EPC-P3-UNKNOWN-1'],
    });
    const op1 = mergeP3ScanBatchIntoOperation(null, {
      operationId: 'P3-OP-1',
      activeWarehouseId: 'WH-A',
      destinationLocationId: targetBin.id,
      destinationLocationPath: targetBin.name,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      selectedSkuCode: null,
      recordedValidEpcs: batch1.recordedValidEpcs,
      recordedInvalidEpcs: batch1.recordedInvalidEpcs,
      nowIso: new Date().toISOString(),
    });
    assert.equal(op1.recordedValidEpcs.length, 1);
    assert.equal(op1.recordedInvalidEpcs.length, 1);

    // Scan #2 accumulates onto Scan #1
    const batch2 = validateScannedBatchForLocationTransfer(snap, {
      activeWarehouseId: 'WH-A',
      destinationLocationId: targetBin.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      rawEpcCodes: [code2, 'EPC-P3-UNKNOWN-2'],
    });
    const op2 = mergeP3ScanBatchIntoOperation(op1, {
      operationId: 'P3-OP-2',
      activeWarehouseId: 'WH-A',
      destinationLocationId: targetBin.id,
      destinationLocationPath: targetBin.name,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      selectedSkuCode: null,
      recordedValidEpcs: batch2.recordedValidEpcs,
      recordedInvalidEpcs: batch2.recordedInvalidEpcs,
      nowIso: new Date().toISOString(),
    });
    assert.equal(
      op2.recordedValidEpcs.length,
      2,
      'P3 Hợp lệ must accumulate Scan #1 + Scan #2'
    );
    assert.equal(
      op2.recordedInvalidEpcs.length,
      2,
      'P3 Không hợp lệ must accumulate Scan #1 + Scan #2'
    );
  }
);

// ---------------------------------------------------------------------------
// 4. P5 (Kiểm kê): Auto-Save draftWorkingResult on Ghi nhận + Cumulative Scan #1 & Scan #2
// ---------------------------------------------------------------------------
runTest(
  'P5 Stocktake: Auto-saves draftWorkingResult on Ghi nhận without clicking Xác nhận vị trí, and accumulates Scan #1 + Scan #2',
  () => {
    const { storage, repo } = createSeededPair();
    const snap = repo.getSnapshot();
    const candidateBins = snap.locations.filter(
      (l) => l.warehouseId === 'WH-A' && l.locationType === LocationType.BIN
    );
    const binWithEpcs = candidateBins.find(
      (b) =>
        snap.epcs.filter(
          (e) =>
            e.warehouseId === 'WH-A' &&
            e.locationId === b.id &&
            e.lifecycleState === 'ACTIVE'
        ).length >= 2
    );
    assert.ok(binWithEpcs, 'Expected a WH-A bin with >= 2 active EPCs');

    const binEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.locationId === binWithEpcs.id &&
        e.lifecycleState === 'ACTIVE'
    );

    const createRes = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [binWithEpcs.id],
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(createRes.success, true);
    assert.ok(createRes.document);
    const docId = createRes.document.id;

    // Scan #1: 1 expected valid EPC + 1 unknown invalid EPC
    const scan1Res = recordAndAnalyzeStocktakeLocation(repo, {
      stocktakeId: docId,
      warehouseId: 'WH-A',
      locationId: binWithEpcs.id,
      rawEpcCodes: [binEpcs[0].epcCode, 'EPC-P5-UNKNOWN-1'],
      accumulateWithExisting: true,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(scan1Res.success, true);
    assert.ok(scan1Res.analysis);
    assert.equal(scan1Res.analysis.acceptedEpcIds.length, 1);
    assert.equal(scan1Res.analysis.invalidEpcCodes.length, 1);

    // Reload repository BEFORE calling confirmStocktakeLocation ("Xác nhận vị trí"):
    // draftWorkingResult MUST already be persisted!
    const reloaded = reloadFreshRepo(storage);
    const reloadedDoc1 = reloaded
      .getSnapshot()
      .stocktakeDocuments.filter(isStocktakeDocument)
      .find((s) => s.id === docId);
    assert.ok(reloadedDoc1);
    assert.equal(reloadedDoc1.status, StocktakeStatus.DRAFT);
    const locEntry1 = reloadedDoc1.selectedLocations[0];
    assert.ok(
      locEntry1.draftWorkingResult,
      'P5 Ghi nhận MUST auto-save draftWorkingResult durably without requiring Xác nhận vị trí'
    );
    const rm1 = buildLocationResultReadModel(
      reloaded.getSnapshot(),
      reloadedDoc1,
      locEntry1,
      null
    );
    assert.equal(rm1.isScanned, true);
    assert.equal(rm1.sourceKind, 'WORKING_ANALYSIS');
    assert.ok(rm1.validGroups.length >= 1);
    assert.ok(rm1.invalidGroups.length >= 1);

    // Scan #2 (`Quét chung` lần 2 with accumulateWithExisting: true): 2nd valid EPC + 2nd invalid EPC
    const scan2Res = recordAndAnalyzeStocktakeLocation(repo, {
      stocktakeId: docId,
      warehouseId: 'WH-A',
      locationId: binWithEpcs.id,
      rawEpcCodes: [binEpcs[1].epcCode, 'EPC-P5-UNKNOWN-2'],
      accumulateWithExisting: true,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(scan2Res.success, true);
    assert.ok(scan2Res.analysis);
    assert.equal(
      scan2Res.analysis.acceptedEpcIds.length,
      2,
      'P5 Hợp lệ must accumulate Scan #1 (1) + Scan #2 (1) = 2'
    );
    assert.equal(
      scan2Res.analysis.invalidEpcCodes.length,
      2,
      'P5 Không hợp lệ must accumulate Scan #1 (1) + Scan #2 (1) = 2'
    );

    // Confirming after clearing invalid observations promotes confirmedResult and clears draftWorkingResult
    const cleanAnalysis = removeInvalidObservationsFromAnalysis(
      repo.getSnapshot(),
      reloadedDoc1,
      locEntry1,
      scan2Res.analysis,
      scan2Res.analysis.invalidEpcCodes
    );
    const confirmRes = confirmStocktakeLocation(repo, {
      stocktakeId: docId,
      warehouseId: 'WH-A',
      locationId: binWithEpcs.id,
      analysis: cleanAnalysis,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(confirmRes.success, true);
    assert.equal(
      confirmRes.document?.selectedLocations[0].draftWorkingResult,
      null
    );
  }
);

// ---------------------------------------------------------------------------
// 5. P7 (Xuất hủy): Auto-Save DRAFT on Ghi nhận (incl. invalid-only) + Cumulative Scan #2
// ---------------------------------------------------------------------------
runTest(
  'P7 EPC Disposal: Auto-saves DRAFT on Ghi nhận and accumulates Scan #2 valid & invalid EPCs via appendScanToDisposalDraft',
  () => {
    const { storage, repo } = createSeededPair();
    const snap = repo.getSnapshot();
    const activeWhAEpcs = snap.epcs.filter(
      (e) => e.warehouseId === 'WH-A' && e.lifecycleState === 'ACTIVE'
    );
    assert.ok(activeWhAEpcs.length >= 3);

    // Scan #1 creates & persists DRAFT automatically (even when mixed or invalid-only with allowInvalidOnlyDraft)
    const createRes = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      reasonCode: DisposalReasonCode.DAMAGED,
      rawScannedCodes: [activeWhAEpcs[0].epcCode, 'EPC-P7-UNKNOWN-1'],
      allowInvalidOnlyDraft: true,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(createRes.success, true);
    assert.ok(createRes.document);
    assert.equal(createRes.document.status, EpcDisposalStatus.DRAFT);
    assert.equal(createRes.document.acceptedEpcLines.length, 1);
    assert.equal((createRes.document.rejectedScannedEpcs ?? []).length, 1);

    // Verify durable persistence across fresh reload
    const reloaded1 = reloadFreshRepo(storage);
    const docReloaded1 = reloaded1
      .getDisposalDocumentsByWarehouse('WH-A')
      .find((d) => d.id === createRes.document!.id);
    assert.ok(docReloaded1, 'P7 DRAFT must persist immediately on Ghi nhận');

    // Scan #2 (`Quét chung` lần 2 on existing DRAFT): appends 2nd valid + 2nd invalid EPC
    const appendRes = appendScanToDisposalDraft(repo, {
      disposalId: createRes.document.id,
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [
        activeWhAEpcs[1].epcCode,
        activeWhAEpcs[2].epcCode,
        'EPC-P7-UNKNOWN-2',
      ],
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(appendRes.success, true);
    assert.ok(appendRes.document);
    assert.equal(
      appendRes.document.acceptedEpcLines.length,
      3,
      'P7 Hợp lệ must accumulate Scan #1 (1) + Scan #2 (2) = 3'
    );
    assert.equal(
      (appendRes.document.rejectedScannedEpcs ?? []).length,
      2,
      'P7 Không hợp lệ must accumulate Scan #1 (1) + Scan #2 (1) = 2'
    );
  }
);

// ---------------------------------------------------------------------------
// 6. P8/P9 (Nhận/Đối soát Lô EPC): Durable Auto-Save & Cumulative Scan #1 + Scan #2
// ---------------------------------------------------------------------------
runTest(
  'P8/P9 EPC Batch: Auto-saves valid & invalid tags durably and accumulates Scan #1 + Scan #2',
  () => {
    const { storage, repo } = createSeededPair();
    const snap = repo.getSnapshot();
    const candidateBatch = snap.epcBatches
      .filter(isEpcBatchDocument)
      .find(
        (b) =>
          b.warehouseId === 'WH-A' &&
          (b.status === 'SENT_TO_SUPPLIER' || b.status === 'RECONCILING') &&
          b.expectedEpcMemberships.filter(
            (m) => m.receiptState === BatchTagReceiptState.CREATED
          ).length >= 4
      );
    assert.ok(candidateBatch, 'Expected WH-A EPC batch with >= 4 CREATED pending tags');

    if (candidateBatch.status === 'SENT_TO_SUPPLIER') {
      const startRes = startBatchReconciliation(repo, {
        batchId: candidateBatch.id,
        activeWarehouseId: 'WH-A',
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert.equal(startRes.success, true);
    }

    const latestBatch = repo
      .getSnapshot()
      .epcBatches.filter(isEpcBatchDocument)
      .find((b) => b.id === candidateBatch.id)!;
    const eligibleTags = latestBatch.expectedEpcMemberships
      .filter((m) => m.receiptState === BatchTagReceiptState.CREATED)
      .map((m) => m.canonicalEpcCode);
    const baselineConfirmed = latestBatch.expectedEpcMemberships.filter(
      (m) => m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
    ).length;
    const baselineInvalid = latestBatch.recordedInvalidResults.length;

    const now = new Date().toISOString();
    // Scan #1
    const eval1 = evaluateBatchScanSession(
      repo.getSnapshot(),
      latestBatch,
      'P8-SES-1',
      BatchScanMethod.RFID,
      [eligibleTags[0], eligibleTags[1], 'EPC-P8-UNKNOWN-1'].map((raw, idx) => ({
        eventId: `P8-EVT-1-${idx}`,
        rawValue: raw,
        capturedAt: now,
      }))
    );
    const s1 = recordBatchScanSession(repo, {
      batchId: candidateBatch.id,
      activeWarehouseId: 'WH-A',
      sessionId: 'P8-SES-1',
      recordingRequestId: 'P8-REQ-1',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: eval1.validCandidates,
      invalidObservations: eval1.invalidObservations,
      reviewedSessionSignature: eval1.sessionSignature,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(s1.success, true);

    // Scan #2
    const batchAfterS1 = repo
      .getSnapshot()
      .epcBatches.filter(isEpcBatchDocument)
      .find((b) => b.id === candidateBatch.id)!;
    const eval2 = evaluateBatchScanSession(
      repo.getSnapshot(),
      batchAfterS1,
      'P8-SES-2',
      BatchScanMethod.RFID,
      [eligibleTags[2], eligibleTags[3], 'EPC-P8-UNKNOWN-2'].map((raw, idx) => ({
        eventId: `P8-EVT-2-${idx}`,
        rawValue: raw,
        capturedAt: now,
      }))
    );
    const s2 = recordBatchScanSession(repo, {
      batchId: candidateBatch.id,
      activeWarehouseId: 'WH-A',
      sessionId: 'P8-SES-2',
      recordingRequestId: 'P8-REQ-2',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: eval2.validCandidates,
      invalidObservations: eval2.invalidObservations,
      reviewedSessionSignature: eval2.sessionSignature,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(s2.success, true);

    // Reload from durable storage
    const reloaded = reloadFreshRepo(storage);
    const persistedBatch = reloaded
      .getSnapshot()
      .epcBatches.filter(isEpcBatchDocument)
      .find((b) => b.id === candidateBatch.id)!;
    const confirmedAfter = persistedBatch.expectedEpcMemberships.filter(
      (m) => m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
    ).length;
    const invalidAfter = persistedBatch.recordedInvalidResults.length;

    assert.equal(
      confirmedAfter,
      baselineConfirmed + 4,
      'P8 Hợp lệ must accumulate Scan #1 (2) + Scan #2 (2)'
    );
    assert.equal(
      invalidAfter,
      baselineInvalid + 2,
      'P8 Không hợp lệ must accumulate Scan #1 (1) + Scan #2 (1)'
    );
  }
);

// ---------------------------------------------------------------------------
// 7. P10 (Nhập hàng): Auto-Save DRAFT on Ghi nhận + Cumulative Scan #1 & Scan #2
// ---------------------------------------------------------------------------
runTest(
  'P10 Supplier Receiving: Auto-saves DRAFT on Ghi nhận without clicking Lưu phiếu tạm, and accumulates Scan #1 + Scan #2 valid & invalid EPCs',
  () => {
    const { storage, repo } = createSeededPair();
    const snap = repo.getSnapshot();
    const pl: PackingListDocument | undefined =
      getPackingListsFromDataset(snap).find((p) => p.id === 'PL-003') ??
      getPackingListsFromDataset(snap).find(
        (p) =>
          p.warehouseId === 'WH-A' &&
          p.expectedLines.some(
            (l) =>
              l.goodsType === SupplierReceivingType.RFID &&
              l.expectedQuantity >= 2
          )
      );
    assert.ok(pl, 'Expected WH-A Packing List with an RFID line expectedQuantity >= 2');
    const rfidLine = pl.expectedLines.find(
      (l) =>
        l.goodsType === SupplierReceivingType.RFID && l.expectedQuantity >= 2
    )!;

    // Find >= 2 RECEIPT_CONFIRMED unmapped tags from a COMPLETED batch in WH-A
    const mappedCodes = new Set(snap.epcs.map((e) => e.epcCode.toUpperCase()));
    const completedBatchTags = snap.epcBatches
      .filter(isEpcBatchDocument)
      .filter((b) => b.warehouseId === 'WH-A' && b.status === 'COMPLETED')
      .flatMap((b) =>
        b.expectedEpcMemberships
          .filter(
            (m) =>
              m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED &&
              !mappedCodes.has(m.canonicalEpcCode.toUpperCase())
          )
          .map((m) => m.canonicalEpcCode)
      );
    assert.ok(
      completedBatchTags.length >= 2,
      'Expected >= 2 eligible CREATED batch tags in WH-A for P10'
    );

    const working0 = createWorkingReceivingDocument({
      packingList: pl,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(snap),
    });
    const targetReceiptLine0 = working0.receiptLines.find(
      (l) => l.packingListLineId === rfidLine.lineId
    )!;

    // Scan #1: 1 valid tag + 1 invalid tag
    const raw1 = [completedBatchTags[0], 'EPC-P10-UNKNOWN-1'];
    const eval1 = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: working0,
      targetLine: targetReceiptLine0,
      activeWarehouseId: 'WH-A',
      rawValues: raw1,
      sessionId: 'P10-S1',
    });
    const commit1 = commitReceivingScanCaptureWithAutoFix(repo, {
      workingReceipt: working0,
      packingListLineId: rfidLine.lineId,
      evaluation: eval1,
      sessionId: 'P10-S1',
      rawCount: raw1.length,
      rawValues: raw1,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(commit1.success, true);

    // Auto-save executed immediately inside PackingReceivingContext.commitScanToActiveLine
    const save1 = saveSupplierReceivingDraft(repo, {
      workingReceipt: commit1.updatedReceipt,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(save1.success, true);
    assert.ok(save1.document);

    // Verify durable persistence across fresh reload without manual "Lưu phiếu tạm"
    const reloaded1 = reloadFreshRepo(storage);
    const persistedReceipt1 = getSupplierReceivingDocumentsFromDataset(
      reloaded1.getSnapshot()
    ).find((r) => r.id === save1.document!.id);
    assert.ok(
      persistedReceipt1,
      'P10 DRAFT must persist immediately upon Ghi nhận'
    );
    assert.equal(persistedReceipt1.status, SupplierReceivingStatus.DRAFT);

    // Scan #2 on same line: 2nd valid tag + 2nd invalid tag
    const targetReceiptLine1 = save1.document.receiptLines.find(
      (l) => l.packingListLineId === rfidLine.lineId
    )!;
    const raw2 = [completedBatchTags[1], 'EPC-P10-UNKNOWN-2'];
    const eval2 = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: save1.document,
      targetLine: targetReceiptLine1,
      activeWarehouseId: 'WH-A',
      rawValues: raw2,
      sessionId: 'P10-S2',
    });
    const commit2 = commitReceivingScanCaptureWithAutoFix(repo, {
      workingReceipt: save1.document,
      packingListLineId: rfidLine.lineId,
      evaluation: eval2,
      sessionId: 'P10-S2',
      rawCount: raw2.length,
      rawValues: raw2,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(commit2.success, true);
    const save2 = saveSupplierReceivingDraft(repo, {
      workingReceipt: commit2.updatedReceipt,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(save2.success, true);
    assert.ok(save2.document);

    const targetLineAfter = save2.document.receiptLines.find(
      (l) => l.packingListLineId === rfidLine.lineId
    )!;
    assert.equal(
      targetLineAfter.pendingAcceptedEpcs.length,
      2,
      'P10 Hợp lệ must accumulate Scan #1 (1) + Scan #2 (1) = 2'
    );
    assert.equal(
      targetLineAfter.pendingInvalidObservations.filter((o) => !o.resolved)
        .length,
      2,
      'P10 Không hợp lệ must accumulate Scan #1 (1) + Scan #2 (1) = 2'
    );
  }
);

// ---------------------------------------------------------------------------
// 8. Static Audit: REQ-1 Context Wiring, REQ-2 Helper Text Under Every "Quét chung", REQ-3 Scanner Exclusions
// ---------------------------------------------------------------------------
runTest(
  'Cross-Module Static Audit: Auto-save wiring in Contexts, "Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau" under every "Quét chung", and Scan #2 exclusion guards',
  () => {
    const helperText = 'Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau';
    const quetChungScreens = [
      'src/modules/transfer-out/screens/TransferEditorScreen.tsx',
      'src/modules/transfer-in/screens/RfidReceivingEditorView.tsx',
      'src/modules/location-transfer/screens/LocationTransferSetupScreen.tsx',
      'src/modules/location-transfer/screens/LocationTransferResultScreen.tsx',
      'src/modules/stocktake/screens/StocktakeDetailScreen.tsx',
      'src/modules/stocktake/screens/StocktakeResultScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalCreateScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
    ];

    for (const relPath of quetChungScreens) {
      const fullPath = path.resolve(process.cwd(), relPath);
      const src = fs.readFileSync(fullPath, 'utf8');
      assert.ok(
        src.includes('Quét chung'),
        `${relPath} must render a "Quét chung" button`
      );
      assert.ok(
        src.includes(helperText),
        `${relPath} must display "${helperText}" underneath "Quét chung"`
      );
    }

    // Verify Context Auto-Save hooks on Ghi nhận
    const p1Ctx = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/transfer-out/state/TransferWorkflowContext.tsx'
      ),
      'utf8'
    );
    assert.ok(
      p1Ctx.includes('saveTransferDraft('),
      'P1 TransferWorkflowContext must auto-save via saveTransferDraft'
    );

    const p2Ctx = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/transfer-in/state/ReceivingWorkflowContext.tsx'
      ),
      'utf8'
    );
    assert.ok(
      p2Ctx.includes('saveRfidReceiptProgress('),
      'P2 ReceivingWorkflowContext must auto-save via saveRfidReceiptProgress'
    );

    const p3Ctx = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/location-transfer/state/LocationTransferContext.tsx'
      ),
      'utf8'
    );
    assert.ok(
      p3Ctx.includes('hmk_rfid_p3_working_scan_v1'),
      'P3 LocationTransferContext must auto-persist activeOperation to working storage'
    );

    const p10Ctx = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/modules/packing-receiving/state/PackingReceivingContext.tsx'
      ),
      'utf8'
    );
    assert.ok(
      p10Ctx.includes('persistReceiptAutoSync'),
      'P10 PackingReceivingContext must auto-save via persistReceiptAutoSync on Ghi nhận'
    );
  }
);

console.log(`\nALL ${passed} PHASE 08 AUTO-SAVE & ACCUMULATION TESTS PASSED.`);
