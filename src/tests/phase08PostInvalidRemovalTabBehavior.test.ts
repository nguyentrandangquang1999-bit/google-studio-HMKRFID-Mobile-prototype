/**
 * PHASE 08 — CROSS-MODULE SCANNED SKU CLASSIFICATION & POST-INVALID-REMOVAL TAB BEHAVIOR
 *
 * Verifies the Human BA business rules across ALL RFID workflows (P1, P2, P3, P5, P7, P8, P10):
 * 1. Once a SKU has been scanned (validCount > 0 || invalidCount > 0), it can ONLY be classified
 *    into either "Không hợp lệ" (when invalidCount > 0) or "Hợp lệ" (when invalidCount === 0 && validCount > 0) —
 *    EVEN when partially scanned (missingCount > 0). Only SKUs with 0 scanned EPCs belong in "Chưa quét".
 * 2. When all invalid EPCs in tab "Không hợp lệ" are deleted (whether via Bulk SKU Removal on List View
 *    or Single/Bulk EPC Removal inside Detail SKU View), the updated valid SKUs appear in tab "Hợp lệ"
 *    and the active tab transitions directly to "Hợp lệ" ('VALID'), NEVER jumping back to "Chưa quét" ('UNSCANNED').
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BatchScanMethod,
  EpcBatchStatus,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import { DisposalReasonCode } from '../domain/models/epcDisposal';
import { LocationScanMode } from '../domain/models/locationTransfer';
import {
  isPackingListDocument,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import { isStocktakeDocument } from '../domain/models/stocktake';
import { TransferGoodsType } from '../domain/models/transfer';
import { ProductEpcLifecycleState } from '../domain/models/epcLifecycle';
import { LocationType } from '../domain/models/types';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import {
  recordBatchScanSession,
  resolveBatchInvalidObservations,
  startBatchReconciliation,
} from '../modules/epc-batch/services/batchReconciliationService';
import { calculateBatchPersistedCounters } from '../modules/epc-batch/services/batchCounterCalculator';
import { evaluateBatchScanSession } from '../modules/epc-batch/services/batchTagEligibilityPolicy';
import {
  createDisposalDraftFromScan,
  removeRejectedEpcsFromDisposalDraft,
} from '../modules/epc-disposal/services/disposalDraftService';
import {
  groupDisposalLinesBySku,
  groupRejectedDisposalEpcsBySku,
} from '../modules/epc-disposal/services/disposalSelectors';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import {
  computeP3UnscannedLocalSkus,
  groupP3RecordedEpcsBySku,
  mergeP3ScanBatchIntoOperation,
  validateScannedBatchForLocationTransfer,
} from '../modules/location-transfer/services/locationTransferValidation';
import { classifyRfidSkuLine } from '../modules/packing-receiving/services/packingListReadModel';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { evaluateReceivingScanCapture } from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import {
  commitReceivingScanCaptureWithAutoFix,
  createWorkingReceivingDocument,
  resolveInvalidObservationsAcrossLinesInWorkingReceipt,
  resolveInvalidObservationsInWorkingReceipt,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import { removeInvalidObservationsFromAnalysis } from '../modules/stocktake/services/stocktakeDiscrepancyAnalyzer';
import {
  createStocktakeDocument,
  recordAndAnalyzeStocktakeLocation,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import { computeReceivingSkuGroups } from '../modules/transfer-in/services/receivingSelectors';
import {
  commitP2ScanRecordBatch,
  completeRfidReceipt,
} from '../modules/transfer-in/services/transferInboundService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  commitP1ScanRecordAutoFix,
  completeTransferOutbound,
  createWorkingDraftFromSetup,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import { groupRecordedEpcsBySku } from '../modules/transfer-out/services/transferSelectors';
import { MockDomainRepository } from '../services/repositories/mockRepository';
import {
  resolveInitialScanResultTab,
  resolvePostInvalidRemovalTab,
} from '../services/utils/invalidSkuBulkRemovalUtils';

function createTestRepo(): MockDomainRepository {
  const repo = new MockDomainRepository();
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return repo;
}

let passed = 0;

function runTest(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log(
  '=== PHASE 08 — POST-INVALID-REMOVAL TAB & SCANNED SKU CLASSIFICATION TESTS ==='
);

runTest(
  'T01: Pure tab transition helpers select VALID for partially scanned valid results and switch INVALID -> VALID on full invalid removal',
  () => {
    assert.equal(
      resolveInitialScanResultTab({ invalidCount: 2, validCount: 4 }),
      'INVALID'
    );
    assert.equal(
      resolveInitialScanResultTab({ invalidCount: 0, validCount: 1 }),
      'VALID'
    );
    assert.equal(
      resolveInitialScanResultTab({ invalidCount: 0, validCount: 0 }),
      'UNSCANNED'
    );

    // Partial invalid removal keeps INVALID
    assert.equal(
      resolvePostInvalidRemovalTab({
        currentTab: 'INVALID',
        previousInvalidCount: 3,
        remainingInvalidCount: 1,
      }),
      'INVALID'
    );

    // Clearing all invalid EPCs switches directly to VALID (never UNSCANNED)
    assert.equal(
      resolvePostInvalidRemovalTab({
        currentTab: 'INVALID',
        previousInvalidCount: 3,
        remainingInvalidCount: 0,
      }),
      'VALID'
    );
  }
);

runTest(
  'T02: P1 (Chuyển hàng Outbound) — Mixed SKU with valid + invalid EPCs moves to Hợp lệ after removing invalid EPCs',
  () => {
    const repo = createTestRepo();
    const snap = repo.getSnapshot();
    const validWhAEpc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE
    )!;
    const sameSkuSoldEpc = snap.epcs.find(
      (e) =>
        e.skuId === validWhAEpc.skuId &&
        e.lifecycleState === ProductEpcLifecycleState.SOLD
    );
    const invalidCode = sameSkuSoldEpc?.epcCode ?? 'EPC-UNKNOWN-P1-TEST';

    const draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    const incoming = [validWhAEpc.epcCode, invalidCode].map((code) =>
      classifyEpcForP1(snap, code, 'WH-A')
    );
    const rec = commitP1ScanRecordAutoFix(repo, {
      workingOperationId: draft.workingOperationId,
      sourceWarehouseId: 'WH-A',
      existingRecordedEpcs: [],
      incomingEpcs: incoming,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(rec.success, true);

    const beforeGrouping = groupRecordedEpcsBySku(rec.mergedRecordedEpcs);
    assert.ok(beforeGrouping.invalidGroups.length >= 1);

    // Remove all invalid EPCs
    const cleaned = rec.mergedRecordedEpcs.filter(
      (e) => e.epcCode !== invalidCode
    );
    const afterGrouping = groupRecordedEpcsBySku(cleaned);
    assert.equal(afterGrouping.invalidGroups.length, 0);
    assert.equal(afterGrouping.validGroups.length, 1);
    assert.equal(afterGrouping.validGroups[0].skuId, validWhAEpc.skuId);
    assert.equal(afterGrouping.validGroups[0].validCount, 1);
  }
);

runTest(
  'T03: P2 (Nhận hàng Inbound) — Partially scanned multi-SKU transfer moves ALL scanned SKUs to Hợp lệ (0 in Chưa quét) after deleting invalid EPCs, while still enforcing shortage guard',
  () => {
    const repo = createTestRepo();
    const snap0 = repo.getSnapshot();

    // Find a SKU at WH-A with >= 2 ACTIVE EPCs, plus a different SKU with >= 1 ACTIVE EPC
    const activeWhAEpcs = snap0.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE
    );
    const bySku = new Map<string, typeof activeWhAEpcs>();
    for (const e of activeWhAEpcs) {
      bySku.set(e.skuId, [...(bySku.get(e.skuId) ?? []), e]);
    }
    const skuAEntry = Array.from(bySku.entries()).find(
      ([, list]) => list.length >= 2
    )!;
    assert.ok(skuAEntry, 'Expected a SKU with >= 2 active EPCs at WH-A');
    const [skuAId, skuAList] = skuAEntry;
    const skuAEpcs = skuAList.slice(0, 2);

    const skuBEntry = Array.from(bySku.entries()).find(
      ([skuId, list]) => skuId !== skuAId && list.length >= 1
    )!;
    assert.ok(skuBEntry, 'Expected a second SKU with >= 1 active EPC at WH-A');
    const [skuBId, skuBList] = skuBEntry;
    const skuBEpcs = skuBList.slice(0, 1);

    const draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    draft.recordedEpcs = [...skuAEpcs, ...skuBEpcs].map((e) =>
      classifyEpcForP1(snap0, e.epcCode, 'WH-A')
    );
    draft.isDirty = true;

    const dispatchRes = completeTransferOutbound(
      repo,
      draft,
      DEFAULT_DEMO_ACTOR
    );
    assert.equal(dispatchRes.success, true);
    const trf = dispatchRes.document!;

    // At WH-B: scan ONLY 1 of 2 EPCs for SKU-A (partial!) + 1 SOLD invalid EPC of SKU-A + 1 unknown invalid EPC,
    // while leaving SKU-B completely unscanned (0 scanned EPCs).
    const soldSameSku = repo
      .getSnapshot()
      .epcs.find(
        (e) =>
          e.skuId === skuAId &&
          e.lifecycleState === ProductEpcLifecycleState.SOLD
      );
    const invalidSameSkuCode = soldSameSku?.epcCode ?? 'EPC-003';

    const p2Commit = commitP2ScanRecordBatch(repo, {
      transferId: trf.id,
      operationId: `OP-P2-${trf.id}`,
      activeWarehouseId: 'WH-B',
      rawEpcCodes: [
        skuAEpcs[0].epcCode,
        invalidSameSkuCode,
        'EPC-UNKNOWN-P2-999',
      ],
      existingValidEpcs: [],
      existingUnexpectedEligibleEpcs: [],
      existingInvalidEpcs: [],
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(p2Commit.success, true);
    assert.equal(p2Commit.recordedValidEpcs.length, 1);
    assert.equal(p2Commit.recordedInvalidEpcs.length, 2);

    const beforeRemove = computeReceivingSkuGroups(
      trf.handoff!.dispatchedEpcs,
      p2Commit.recordedValidEpcs,
      p2Commit.recordedInvalidEpcs
    );
    assert.ok(beforeRemove.invalidGroups.length >= 1);
    assert.equal(beforeRemove.unscannedGroups.length, 1); // SKU-B (0 scanned)

    // Delete ALL invalid EPCs (simulating List SKU Bulk Delete or Detail SKU Delete)
    const afterRemove = computeReceivingSkuGroups(
      trf.handoff!.dispatchedEpcs,
      p2Commit.recordedValidEpcs,
      []
    );

    // CRITICAL ASSERTIONS:
    // 1. Partially scanned SKU-A (1/2 valid, 0 invalid, 1 missing) MUST be in validGroups ("Hợp lệ"), NOT unscannedGroups ("Chưa quét")!
    assert.equal(afterRemove.invalidGroups.length, 0);
    assert.equal(afterRemove.validGroups.length, 1);
    assert.equal(afterRemove.validGroups[0].skuId, skuAId);
    assert.equal(afterRemove.validGroups[0].validCount, 1);
    assert.equal(afterRemove.validGroups[0].missingCount, 1);

    // 2. Truly unscanned SKU-B (0/1 valid, 0 invalid) stays in unscannedGroups ("Chưa quét")
    assert.equal(afterRemove.unscannedGroups.length, 1);
    assert.equal(afterRemove.unscannedGroups[0].skuId, skuBId);
    assert.equal(afterRemove.unscannedGroups[0].validCount, 0);

    // 3. Completion without shortageConfirmed is STILL guarded because totalMissingEpcCount === 2
    assert.equal(afterRemove.totalMissingEpcCount, 2);
    const blocked = completeRfidReceipt(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: p2Commit.recordedValidEpcs,
      recordedInvalidEpcs: [],
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(blocked.success, false);
    assert.equal(blocked.errorCode, 'MISSING_EXPECTED_EPCS');
  }
);

runTest(
  'T04: P3 (Chuyển vị trí) — Removing invalid EPCs moves scanned SKU to Hợp lệ and never returns a scanned SKU to Chưa quét',
  () => {
    const repo = createTestRepo();
    const snap = repo.getSnapshot();
    const destBin = snap.locations.find(
      (l) => l.warehouseId === 'WH-A' && l.locationType === LocationType.BIN
    )!;
    const validEpc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        e.locationId !== destBin.id
    )!;
    const otherUnscannedSku = snap.skus.find((s) => s.id !== validEpc.skuId)!;

    const batch = validateScannedBatchForLocationTransfer(snap, {
      activeWarehouseId: 'WH-A',
      destinationLocationId: destBin.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      rawEpcCodes: [validEpc.epcCode, 'EPC-003', 'EPC-UNKNOWN-P3-TEST'],
    });

    const op = mergeP3ScanBatchIntoOperation(null, {
      operationId: 'OP-P3-POST-REMOVE',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destBin.id,
      destinationLocationPath: destBin.name,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      selectedSkuCode: null,
      recordedValidEpcs: batch.recordedValidEpcs,
      recordedInvalidEpcs: batch.recordedInvalidEpcs,
      nowIso: new Date().toISOString(),
    });

    // Clear all invalid EPCs
    const afterGrouping = groupP3RecordedEpcsBySku(op.recordedValidEpcs, []);
    const unscannedLocal = computeP3UnscannedLocalSkus(
      repo.getSnapshot(),
      [validEpc.skuId, otherUnscannedSku.id],
      afterGrouping
    );

    assert.equal(afterGrouping.invalidGroups.length, 0);
    assert.equal(afterGrouping.validGroups.length, 1);
    assert.equal(afterGrouping.validGroups[0].skuId, validEpc.skuId);
    // Scanned SKU is NOT in Chưa quét; only 0-scanned SKU remains in Chưa quét
    assert.equal(
      unscannedLocal.some((s) => s.skuId === validEpc.skuId),
      false
    );
    assert.equal(
      unscannedLocal.some((s) => s.skuId === otherUnscannedSku.id),
      true
    );
  }
);

runTest(
  'T05: P5 (Kiểm kê) — Partially scanned SKU with invalid EPCs moves to Hợp lệ (primaryTab === VALID) after removing all invalid observations',
  () => {
    const repo = createTestRepo();
    const snap = repo.getSnapshot();
    const targetBin = snap.locations.find(
      (l) =>
        l.warehouseId === 'WH-A' &&
        l.locationType === LocationType.BIN &&
        snap.epcs.filter(
          (e) =>
            e.warehouseId === 'WH-A' &&
            e.locationId === l.id &&
            e.lifecycleState === ProductEpcLifecycleState.ACTIVE
        ).length >= 1
    )!;
    const expectedAtBin = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.locationId === targetBin.id &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE
    );

    const createRes = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [targetBin.id],
      creationRequestId: 'REQ-P5-POST-INV-TAB',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(createRes.success, true);
    const doc = createRes.document!;

    // Scan 1 valid expected EPC + 1 invalid unknown EPC
    const recRes = recordAndAnalyzeStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: targetBin.id,
      rawEpcCodes: [expectedAtBin[0].epcCode, 'EPC-UNKNOWN-P5-999'],
      accumulateWithExisting: true,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(recRes.success, true);
    const analysisBefore = recRes.analysis!;
    assert.ok(analysisBefore.invalidEpcCodes.length >= 1);

    const freshDoc = repo
      .getSnapshot()
      .stocktakeDocuments.filter(isStocktakeDocument)
      .find((d) => d.id === doc.id)!;
    const locEntry = freshDoc.selectedLocations[0];
    const analysisAfter = removeInvalidObservationsFromAnalysis(
      repo.getSnapshot(),
      freshDoc,
      locEntry,
      analysisBefore,
      analysisBefore.invalidEpcCodes
    );

    assert.equal(analysisAfter.invalidEpcCodes.length, 0);
    assert.equal(
      analysisAfter.skuGroups.filter((g) => g.primaryTab === 'INVALID').length,
      0
    );
    const scannedSkuGroup = analysisAfter.skuGroups.find(
      (g) => g.skuId === expectedAtBin[0].skuId
    )!;
    assert.equal(scannedSkuGroup.primaryTab, 'VALID');
  }
);

runTest(
  'T06: P7 (Xuất hủy) & P8 (Đối soát Lô EPC) & P10 (Nhập hàng) — Removing all invalid EPCs preserves valid EPCs in Hợp lệ and transitions active tab to VALID',
  () => {
    const repo = createTestRepo();
    const snap = repo.getSnapshot();

    // --- P7 Disposal ---
    const validWhA = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE
    )!;
    const p7Res = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [validWhA.epcCode, 'EPC-UNKNOWN-P7-POST'],
      reasonCode: DisposalReasonCode.DAMAGED,
      allowInvalidOnlyDraft: true,
      actorId: DEFAULT_DEMO_ACTOR.actorId,
      actorName: DEFAULT_DEMO_ACTOR.actorName,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(p7Res.success, true);
    assert.equal(
      groupRejectedDisposalEpcsBySku(p7Res.document!.rejectedScannedEpcs ?? [])
        .length,
      1
    );
    const p7After = removeRejectedEpcsFromDisposalDraft(repo, {
      disposalId: p7Res.document!.id,
      activeWarehouseId: 'WH-A',
      epcCodes: ['EPC-UNKNOWN-P7-POST'],
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(p7After.success, true);
    assert.equal((p7After.document!.rejectedScannedEpcs ?? []).length, 0);
    assert.equal(groupDisposalLinesBySku(p7After.document!).length, 1);

    // --- P8 EPC Batch ---
    const batch = repo
      .getSnapshot()
      .epcBatches.filter(isEpcBatchDocument)
      .find(
        (b) =>
          b.warehouseId === 'WH-A' &&
          b.status === EpcBatchStatus.SENT_TO_SUPPLIER &&
          b.expectedEpcMemberships.length >= 2
      )!;
    startBatchReconciliation(repo, {
      batchId: batch.id,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    const reconciling = repo
      .getSnapshot()
      .epcBatches.filter(isEpcBatchDocument)
      .find((b) => b.id === batch.id)!;
    const validBatchTagCode =
      reconciling.expectedEpcMemberships[0].canonicalEpcCode;
    const nowIso = new Date().toISOString();
    const evalP8 = evaluateBatchScanSession(
      repo.getSnapshot(),
      reconciling,
      'SES-P8-POST',
      BatchScanMethod.RFID,
      [
        {
          eventId: 'EVT-P8-POST-1',
          rawValue: validBatchTagCode,
          capturedAt: nowIso,
        },
        {
          eventId: 'EVT-P8-POST-2',
          rawValue: 'EPC-UNKNOWN-P8-POST',
          capturedAt: nowIso,
        },
      ]
    );
    const recP8 = recordBatchScanSession(repo, {
      batchId: batch.id,
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-P8-POST',
      recordingRequestId: 'REQ-P8-POST',
      scanMethod: BatchScanMethod.RFID,
      validCandidates: evalP8.validCandidates,
      invalidObservations: evalP8.invalidObservations,
      reviewedSessionSignature: evalP8.sessionSignature,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(recP8.success, true);
    const unresolvedIds = recP8.batch!.recordedInvalidResults
      .filter((o) => !o.resolved)
      .map((o) => o.observationId);
    assert.equal(unresolvedIds.length, 1);
    const resP8 = resolveBatchInvalidObservations(repo, {
      batchId: batch.id,
      activeWarehouseId: 'WH-A',
      observationIds: unresolvedIds,
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(resP8.success, true);
    const p8Counters = calculateBatchPersistedCounters(resP8.batch!);
    assert.equal(p8Counters.unresolvedInvalidCount, 0);
    assert.ok(p8Counters.confirmedCount >= 1);

    // --- P10 Supplier Receiving ---
    const pl = repo
      .getSnapshot()
      .packingLists.filter(isPackingListDocument)
      .find(
        (p) =>
          p.warehouseId === 'WH-A' &&
          p.expectedLines.some(
            (l) => l.goodsType === SupplierReceivingType.RFID
          )
      )!;
    const rfidPlLine = pl.expectedLines.find(
      (l) => l.goodsType === SupplierReceivingType.RFID
    )!;
    const workingP10 = createWorkingReceivingDocument({
      packingList: pl,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
      actorId: DEFAULT_DEMO_ACTOR.actorId,
      actorName: DEFAULT_DEMO_ACTOR.actorName,
    });
    const targetLine = workingP10.receiptLines.find(
      (l) => l.packingListLineId === rfidPlLine.lineId
    )!;
    // Use the RECEIPT_CONFIRMED unbound supplier tag from P8 + 1 invalid unknown tag
    const rawP10Codes = [validBatchTagCode, 'EPC-UNKNOWN-P10-POST'];
    const evalP10 = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: workingP10,
      targetLine,
      activeWarehouseId: 'WH-A',
      sessionId: 'SES-P10-POST',
      rawValues: rawP10Codes,
    });
    const commitP10 = commitReceivingScanCaptureWithAutoFix(repo, {
      workingReceipt: workingP10,
      packingListLineId: targetLine.packingListLineId,
      evaluation: evalP10,
      sessionId: 'SES-P10-POST',
      rawCount: rawP10Codes.length,
      rawValues: rawP10Codes,
      activeWarehouseId: 'WH-A',
      actor: DEFAULT_DEMO_ACTOR,
    });
    assert.equal(commitP10.success, true);
    const lineBefore = commitP10.updatedReceipt.receiptLines.find(
      (l) => l.packingListLineId === targetLine.packingListLineId
    )!;
    assert.equal(classifyRfidSkuLine(lineBefore), 'INVALID');

    // Resolve via SKU Detail helper AND verify List SKU helper
    const obsIds = lineBefore.pendingInvalidObservations
      .filter((o) => !o.resolved)
      .map((o) => o.observationId);
    const detailCleared = resolveInvalidObservationsInWorkingReceipt(
      commitP10.updatedReceipt,
      targetLine.packingListLineId,
      obsIds
    );
    const listCleared = resolveInvalidObservationsAcrossLinesInWorkingReceipt(
      commitP10.updatedReceipt,
      [
        {
          packingListLineId: targetLine.packingListLineId,
          observationIds: obsIds,
        },
      ]
    );
    assert.equal(detailCleared.resolvedCount, obsIds.length);
    assert.equal(listCleared.resolvedCount, obsIds.length);
    const lineAfter = listCleared.receipt.receiptLines.find(
      (l) => l.packingListLineId === targetLine.packingListLineId
    )!;
    assert.equal(classifyRfidSkuLine(lineAfter), 'VALID');
  }
);

runTest(
  'T07: Source wiring audit — All 7 RFID workflows auto-transition active tab to VALID when all invalid EPCs are cleared',
  () => {
    const root = process.cwd();
    const checks: Array<{ relPath: string; snippet: string }> = [
      {
        relPath: 'src/modules/transfer-out/screens/TransferEditorScreen.tsx',
        snippet: "setActiveTab('VALID')",
      },
      {
        relPath: 'src/modules/transfer-in/state/ReceivingWorkflowContext.tsx',
        snippet: "if (clearedAllInvalid) {\n        setActiveResultTab('VALID');",
      },
      {
        relPath:
          'src/modules/location-transfer/state/LocationTransferContext.tsx',
        snippet: "if (clearedAllInvalid) {\n      setActiveResultTab('VALID');",
      },
      {
        relPath: 'src/modules/stocktake/state/StocktakeContext.tsx',
        snippet:
          "if (hadInvalid && updated.invalidEpcCodes.length === 0) {\n        setActiveResultTab('VALID');\n        setDetailResultTab('VALID');",
      },
      {
        relPath: 'src/modules/epc-disposal/state/EpcDisposalContext.tsx',
        snippet: "setDetailResultTab('VALID');",
      },
      {
        relPath: 'src/modules/epc-batch/state/EpcBatchContext.tsx',
        snippet: "setDetailInitialTab('VALID');",
      },
      {
        relPath: 'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
        snippet: "setActiveTab('VALID');",
      },
      {
        relPath:
          'src/modules/packing-receiving/state/PackingReceivingContext.tsx',
        snippet: "setEditorRfidTab('VALID');",
      },
      {
        relPath:
          'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
        snippet: 'editorRfidTab: rfidTab,',
      },
    ];

    for (const { relPath, snippet } of checks) {
      const content = fs.readFileSync(path.join(root, relPath), 'utf8');
      assert.ok(
        content.includes(snippet),
        `Expected ${relPath} to contain post-invalid-removal VALID tab transition wiring`
      );
    }
  }
);

console.log(
  `\nALL ${passed} POST-INVALID-REMOVAL TAB & CLASSIFICATION TESTS PASSED!`
);
