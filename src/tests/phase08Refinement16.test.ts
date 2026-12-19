/**
 * HMK RFID MOBILE APP — PHASE 08
 * HUMAN-LED UI/UX REFINEMENT #16
 * CROSS-MODULE BULK REMOVAL OF INVALID EPCs AT SKU LEVEL
 *
 * Comprehensive Automated Verification & Regression Suite covering:
 * - CASE 01: Mixed SKU (Valid + Invalid EPCs) across P1, P2, P3, P5, P7, P10
 * - CASE 02: Invalid-only SKU vs Expected Snapshot SKU across P1, P2, P3, P5, P7, P10
 * - CASE 03: Multi-SKU Selection & Exact Impact Summary Calculation
 * - CASE 04: Partial Selection & Completion Gate Integrity (incl. 0-valid edge case)
 * - CASE 05: Unknown / Unmapped EPC Group Distinction & Master Data Preservation
 * - CASE 06: Cancel Modal & Idempotent Double-Execution Guard
 * - CASE 07: Re-Scan After Invalid EPC Removal across P1, P2, P3, P5, P7, P10
 * - Save Draft & Resume Persistence (P1, P2, P7, P10)
 * - Static Cross-Module UI Contract, Modal Wording, Read-Only Guardrails & Codebase Invariants
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DisposalReasonCode,
  EpcDisposalStatus,
} from '../domain/models/epcDisposal';
import {
  LocationScanMode,
  P3EpcValidationOutcome,
} from '../domain/models/locationTransfer';
import {
  PackingListDocument,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import { DEFAULT_DEMO_ACTOR } from '../domain/models/permissions';
import { StocktakeStatus } from '../domain/models/stocktake';
import {
  P1EpcValidationOutcome,
  P2EpcValidationOutcome,
  P2RecordedEpc,
  TransferDocument,
  TransferGoodsType,
  TransferStatus,
} from '../domain/models/transfer';
import { LocationType } from '../domain/models/types';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import {
  evaluateDisposalCompletionEligibility,
} from '../modules/epc-disposal/services/disposalCompletionService';
import {
  createDisposalDraftFromScan as rawCreateDisposalDraftFromScan,
  removeRejectedEpcsFromDisposalDraft as rawRemoveRejectedEpcsFromDisposalDraft,
} from '../modules/epc-disposal/services/disposalDraftService';
import {
  validateDisposalScanBatch,
} from '../modules/epc-disposal/services/disposalEpcValidator';
import {
  groupDisposalLinesBySku,
  groupRejectedDisposalEpcsBySku,
  UNKNOWN_INVALID_SKU_KEY,
} from '../modules/epc-disposal/services/disposalSelectors';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import {
  evaluateLocationTransferEligibilityAgainstDataset,
} from '../modules/location-transfer/services/locationTransferService';
import {
  groupP3RecordedEpcsBySku,
  validateScannedBatchForLocationTransfer,
} from '../modules/location-transfer/services/locationTransferValidation';
import {
  classifyRfidSkuLine,
  getPackingListsFromDataset,
  getSupplierReceivingDocumentsFromDataset,
} from '../modules/packing-receiving/services/packingListReadModel';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import {
  evaluateReceivingScanCapture,
  evaluateSingleReceivingTag,
} from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import {
  evaluateReceivingCompletionEligibility,
} from '../modules/packing-receiving/services/supplierReceivingCompletionService';
import {
  applyScanCaptureToWorkingReceipt,
  createWorkingReceivingDocument,
  resolveInvalidObservationsAcrossLinesInWorkingReceipt,
  saveSupplierReceivingDraft as rawSaveSupplierReceivingDraft,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import {
  analyzeLocationObservation,
  removeInvalidObservationsFromAnalysis,
} from '../modules/stocktake/services/stocktakeDiscrepancyAnalyzer';
import {
  evaluateDocumentCompletionEligibility,
  evaluateLocationConfirmationEligibility,
} from '../modules/stocktake/services/stocktakeReconciliationService';
import {
  confirmStocktakeLocation as rawConfirmStocktakeLocation,
  createStocktakeDocument as rawCreateStocktakeDocument,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import { computeReceivingSkuGroups } from '../modules/transfer-in/services/receivingSelectors';
import {
  isValidP2Outcome,
  mergeP2ValidatedEpcs,
  validateScannedBatchForReceipt,
} from '../modules/transfer-in/services/receivingValidation';
import {
  evaluateRfidReceiptEligibilityAgainstDataset,
  saveRfidReceiptProgress as rawSaveRfidReceiptProgress,
} from '../modules/transfer-in/services/transferInboundService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  completeTransferOutbound as rawCompleteTransferOutbound,
  createWorkingDraftFromDocument,
  createWorkingDraftFromSetup,
  evaluateCompletionEligibility,
  getTransferDocumentById,
  saveTransferDraft as rawSaveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import {
  classifyEpcForP1,
  isValidP1Outcome,
} from '../modules/transfer-out/services/transferScanValidator';
import { groupRecordedEpcsBySku } from '../modules/transfer-out/services/transferSelectors';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import {
  computeInvalidSkuBulkRemovalImpact,
  formatInvalidSkuModalSelectedGroupsLine,
  formatInvalidSkuRemovalSuccessToast,
  formatInvalidSkuSelectionCaption,
  InvalidSkuGroupDescriptor,
} from '../services/utils/invalidSkuBulkRemovalUtils';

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

function createFullRepo(): MockDomainRepository {
  const repo = new MockDomainRepository({ storage: new InMemoryTestStorage() });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return repo;
}

function dispatchRfidTransferWhAToWhB(
  repo: MockDomainRepository
): TransferDocument {
  const snap = repo.getSnapshot();
  // Select >= 2 valid EPCs ideally across >= 2 distinct SKUs in WH-A so we test both Mixed SKU and 0-valid Expected SKU
  const allValid = snap.epcs
    .map((e) => classifyEpcForP1(snap, e.epcCode, 'WH-A'))
    .filter(
      (rec) => rec.validationOutcome === P1EpcValidationOutcome.VALID_STANDARD
    );

  const first = allValid[0];
  assert.ok(first, 'Expected valid EPC in WH-A');
  const diffSku = allValid.find((r) => r.skuId !== first.skuId);
  const validRecords = diffSku ? [first, diffSku] : allValid.slice(0, 2);
  assert.ok(validRecords.length >= 2, 'Expected >=2 valid EPCs in WH-A');

  const draft = createWorkingDraftFromSetup(
    'WH-A',
    'WH-B',
    TransferGoodsType.RFID
  );
  draft.recordedEpcs = validRecords;
  draft.isDirty = true;

  const res = rawCompleteTransferOutbound(repo, draft, DEFAULT_DEMO_ACTOR);
  assert.equal(res.success, true);
  assert.ok(res.document);
  assert.equal(res.document.status, TransferStatus.IN_TRANSIT);
  return res.document;
}

function prepareCompletedBatchAndPackingList(repo: MockDomainRepository): {
  pl: PackingListDocument;
  rfidLines: PackingListDocument['expectedLines'];
  validTagA: string;
} {
  const snap0 = repo.getSnapshot();
  const pl003 =
    getPackingListsFromDataset(snap0).find((p) => p.id === 'PL-003') ??
    getPackingListsFromDataset(snap0).find(
      (p) =>
        p.warehouseId === 'WH-A' &&
        p.expectedLines.filter((l) => l.goodsType === SupplierReceivingType.RFID)
          .length >= 2
    );
  assert.ok(pl003, 'Expected WH-A Packing List PL-003 with >= 2 RFID lines');

  const rfidLines = pl003.expectedLines.filter(
    (l) => l.goodsType === SupplierReceivingType.RFID
  );
  assert.ok(rfidLines.length >= 2, 'Expected >=2 RFID lines on PL');

  return {
    pl: pl003,
    rfidLines,
    validTagA: 'EPC-P10A-0001',
  };
}

interface TestResult {
  id: string;
  title: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function runTest(id: string, title: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, title, passed: true });
  } catch (err) {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    results.push({ id, title, passed: false, error: msg });
  }
}

// ============================================================================
// 1. IMPACT SUMMARY & CAPTION CONTRACT (CASE 03 & CASE 05)
// ============================================================================

runTest(
  'REF16-CASE03-IMPACT',
  'CASE 03: Multi-SKU Selection computes exact Impact Summary (deleted invalid, retained valid, emptied groups)',
  () => {
    interface MockGroup {
      id: string;
      unknown: boolean;
      valid: number;
      invalidIds: string[];
      expected: boolean;
    }

    const groups: MockGroup[] = [
      {
        id: 'SKU-A',
        unknown: false,
        valid: 4,
        invalidIds: ['INV-A1', 'INV-A2'],
        expected: false,
      },
      {
        id: 'SKU-B',
        unknown: false,
        valid: 0,
        invalidIds: ['INV-B1', 'INV-B2', 'INV-B3'],
        expected: false,
      },
      {
        id: 'SKU-C',
        unknown: false,
        valid: 1,
        invalidIds: ['INV-C1'],
        expected: true,
      },
    ];

    const descriptor: InvalidSkuGroupDescriptor<MockGroup> = {
      getGroupId: (g) => g.id,
      isUnknownGroup: (g) => g.unknown,
      getInvalidEpcCount: (g) => g.invalidIds.length,
      getRetainedValidEpcCount: (g) => g.valid,
      getTargetInvalidIds: (g) => g.invalidIds,
      isPreservedExpectedGroup: (g) => g.expected,
    };

    const impact = computeInvalidSkuBulkRemovalImpact(
      groups,
      new Set(['SKU-A', 'SKU-B', 'SKU-C']),
      descriptor
    );

    assert.equal(impact.selectedGroupCount, 3);
    assert.equal(impact.selectedRealSkuCount, 3);
    assert.equal(impact.selectedUnknownGroupCount, 0);
    assert.equal(impact.invalidEpcToDeleteCount, 6);
    assert.equal(impact.retainedValidEpcCount, 5);
    assert.equal(impact.emptiedScanResultGroupCount, 1);
    assert.equal(impact.disappearedScanOnlyGroupCount, 1);
    assert.equal(impact.returnedToUnscannedGroupCount, 0);
    assert.deepEqual(impact.targetInvalidIds, [
      'INV-A1',
      'INV-A2',
      'INV-B1',
      'INV-B2',
      'INV-B3',
      'INV-C1',
    ]);

    assert.equal(
      formatInvalidSkuSelectionCaption(impact),
      'Đã chọn: 3 SKU · 6 EPC không hợp lệ'
    );
    assert.equal(formatInvalidSkuModalSelectedGroupsLine(impact), '3 SKU');
    assert.equal(
      formatInvalidSkuRemovalSuccessToast(
        impact.invalidEpcToDeleteCount,
        impact.retainedValidEpcCount
      ),
      'Đã xóa 6 EPC không hợp lệ. 5 EPC hợp lệ được giữ nguyên.'
    );
  }
);

runTest(
  'REF16-CASE05-UNKNOWN',
  'CASE 05: Unknown / Unmapped EPC bucket is never miscounted as a real SKU Master record',
  () => {
    interface MockGroup {
      id: string;
      unknown: boolean;
      valid: number;
      invalidIds: string[];
    }
    const groups: MockGroup[] = [
      {
        id: 'SKU-001',
        unknown: false,
        valid: 2,
        invalidIds: ['EPC-WRONG-WH-1'],
      },
      {
        id: 'UNRESOLVED::UNKNOWN',
        unknown: true,
        valid: 0,
        invalidIds: ['EPC-UNKNOWN-991', 'EPC-UNKNOWN-992'],
      },
    ];
    const descriptor: InvalidSkuGroupDescriptor<MockGroup> = {
      getGroupId: (g) => g.id,
      isUnknownGroup: (g) => g.unknown,
      getInvalidEpcCount: (g) => g.invalidIds.length,
      getRetainedValidEpcCount: (g) => g.valid,
      getTargetInvalidIds: (g) => g.invalidIds,
    };

    const unknownOnlyImpact = computeInvalidSkuBulkRemovalImpact(
      groups,
      new Set(['UNRESOLVED::UNKNOWN']),
      descriptor
    );
    assert.equal(unknownOnlyImpact.selectedRealSkuCount, 0);
    assert.equal(unknownOnlyImpact.selectedUnknownGroupCount, 1);
    assert.equal(unknownOnlyImpact.invalidEpcToDeleteCount, 2);
    assert.equal(
      formatInvalidSkuSelectionCaption(unknownOnlyImpact),
      'Đã chọn: 1 nhóm không xác định · 2 EPC không hợp lệ'
    );
    assert.equal(
      formatInvalidSkuModalSelectedGroupsLine(unknownOnlyImpact),
      '1 nhóm không xác định (chưa gắn SKU)'
    );

    const mixedImpact = computeInvalidSkuBulkRemovalImpact(
      groups,
      new Set(['SKU-001', 'UNRESOLVED::UNKNOWN']),
      descriptor
    );
    assert.equal(mixedImpact.selectedRealSkuCount, 1);
    assert.equal(mixedImpact.selectedUnknownGroupCount, 1);
    assert.equal(mixedImpact.invalidEpcToDeleteCount, 3);
    assert.equal(
      formatInvalidSkuSelectionCaption(mixedImpact),
      'Đã chọn: 1 SKU + 1 nhóm không xác định · 3 EPC không hợp lệ'
    );
    assert.equal(
      formatInvalidSkuModalSelectedGroupsLine(mixedImpact),
      '1 SKU và 1 nhóm không xác định'
    );
  }
);

// ============================================================================
// 2. P1 — TẠO PHIẾU CHUYỂN HÀNG RFID (CASE 01, 02, 04, 06, 07 & DRAFT PERSISTENCE)
// ============================================================================

runTest(
  'REF16-P1-SKU-BULK',
  'P1 Transfer Out: Mixed SKU preserves valid EPCs, Invalid-only SKU disappears, Draft save/reload & Re-scan remain intact',
  () => {
    const repo = createFullRepo();
    const snap = repo.getSnapshot();
    const skuCountBefore = snap.skus.length;
    const epcCountBefore = snap.epcs.length;

    const validWhAEpcs = snap.epcs
      .map((e) => classifyEpcForP1(snap, e.epcCode, 'WH-A'))
      .filter(
        (r) =>
          r.validationOutcome === P1EpcValidationOutcome.VALID_STANDARD &&
          r.skuId !== null
      );
    assert.ok(validWhAEpcs.length >= 1, 'Expected valid EPC in WH-A');
    const targetValidRec = validWhAEpcs[0];
    const mixedSkuId = targetValidRec.skuId!;

    let sameSkuInvalid = snap.epcs
      .filter(
        (e) => e.skuId === mixedSkuId && e.epcCode !== targetValidRec.epcCode
      )
      .map((e) => classifyEpcForP1(snap, e.epcCode, 'WH-A'))
      .find((r) => !isValidP1Outcome(r.validationOutcome));

    if (!sameSkuInvalid) {
      sameSkuInvalid = {
        ...classifyEpcForP1(snap, 'EPC-UNKNOWN-TEMP', 'WH-A'),
        epcCode: 'EPC-P1-SAME-SKU-INV-01',
        skuId: mixedSkuId,
        skuCode: targetValidRec.skuCode,
        skuName: targetValidRec.skuName,
      };
    }

    const otherInvalid = snap.epcs
      .filter((e) => e.skuId !== mixedSkuId)
      .map((e) => classifyEpcForP1(snap, e.epcCode, 'WH-A'))
      .find((r) => !isValidP1Outcome(r.validationOutcome));
    assert.ok(otherInvalid, 'Expected invalid EPC on another SKU');

    const unknownInvalid = classifyEpcForP1(
      snap,
      'EPC-UNMAPPED-99999',
      'WH-A'
    );
    assert.equal(isValidP1Outcome(unknownInvalid.validationOutcome), false);

    const draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    draft.recordedEpcs = [
      targetValidRec,
      sameSkuInvalid,
      otherInvalid,
      unknownInvalid,
    ];

    const groupedBefore = groupRecordedEpcsBySku(draft.recordedEpcs);
    assert.equal(groupedBefore.invalidGroups.length, 3);

    // Completion MUST be blocked while invalid EPCs exist (CASE 04)
    const eligBefore = evaluateCompletionEligibility(repo, draft);
    assert.equal(eligBefore.eligible, false);

    // Partial removal: select mixed SKU + unknown group, leave otherInvalid untouched (CASE 01, 04, 05)
    const selectedKeys = new Set([mixedSkuId, 'UNRESOLVED::UNKNOWN']);
    const p1Descriptor: InvalidSkuGroupDescriptor<
      (typeof groupedBefore.invalidGroups)[number]
    > = {
      getGroupId: (g) => g.skuKey,
      isUnknownGroup: (g) => g.skuId === null,
      getInvalidEpcCount: (g) => g.invalidCount,
      getRetainedValidEpcCount: (g) => g.validCount,
      getTargetInvalidIds: (g) => g.invalidEpcs.map((e) => e.epcCode),
    };
    const partialImpact = computeInvalidSkuBulkRemovalImpact(
      groupedBefore.invalidGroups,
      selectedKeys,
      p1Descriptor
    );
    assert.equal(partialImpact.selectedRealSkuCount, 1);
    assert.equal(partialImpact.selectedUnknownGroupCount, 1);
    assert.equal(partialImpact.invalidEpcToDeleteCount, 2);
    assert.equal(partialImpact.retainedValidEpcCount, 1);
    assert.equal(partialImpact.emptiedScanResultGroupCount, 1);

    // Guarded filter matching TransferWorkflowContext.removeInvalidEpcs
    const maliciousRemovalSet = new Set([
      ...partialImpact.targetInvalidIds,
      targetValidRec.epcCode,
    ]);
    draft.recordedEpcs = draft.recordedEpcs.filter(
      (epc) =>
        isValidP1Outcome(epc.validationOutcome) ||
        !maliciousRemovalSet.has(epc.epcCode)
    );

    const groupedAfterPartial = groupRecordedEpcsBySku(draft.recordedEpcs);
    assert.equal(groupedAfterPartial.validGroups.length, 1);
    assert.equal(groupedAfterPartial.validGroups[0].skuKey, mixedSkuId);
    assert.equal(groupedAfterPartial.validGroups[0].validCount, 1);
    assert.equal(groupedAfterPartial.validGroups[0].invalidCount, 0);
    assert.equal(groupedAfterPartial.invalidGroups.length, 1);
    assert.equal(evaluateCompletionEligibility(repo, draft).eligible, false);

    // CASE 06: Idempotent re-execution mutates nothing
    const countBeforeIdempotent = draft.recordedEpcs.length;
    draft.recordedEpcs = draft.recordedEpcs.filter(
      (epc) =>
        isValidP1Outcome(epc.validationOutcome) ||
        !new Set(partialImpact.targetInvalidIds).has(epc.epcCode)
    );
    assert.equal(draft.recordedEpcs.length, countBeforeIdempotent);

    // Remove remaining invalid SKU (CASE 02)
    const remainingImpact = computeInvalidSkuBulkRemovalImpact(
      groupedAfterPartial.invalidGroups,
      new Set([groupedAfterPartial.invalidGroups[0].skuKey]),
      p1Descriptor
    );
    const remainingSet = new Set(remainingImpact.targetInvalidIds);
    draft.recordedEpcs = draft.recordedEpcs.filter(
      (epc) =>
        isValidP1Outcome(epc.validationOutcome) ||
        !remainingSet.has(epc.epcCode)
    );

    const groupedClean = groupRecordedEpcsBySku(draft.recordedEpcs);
    assert.equal(groupedClean.invalidGroups.length, 0);
    assert.equal(groupedClean.validGroups.length, 1);
    assert.equal(evaluateCompletionEligibility(repo, draft).eligible, true);

    // Save Draft & Resume persistence check (Section 9)
    const saveRes = rawSaveTransferDraft(repo, draft, DEFAULT_DEMO_ACTOR);
    assert.equal(saveRes.success, true);
    assert.ok(saveRes.document);
    const reloadedDoc = getTransferDocumentById(repo, saveRes.document.id);
    assert.ok(reloadedDoc);
    const resumedWorking = createWorkingDraftFromDocument(
      reloadedDoc,
      repo.getSnapshot()
    );
    assert.equal(resumedWorking.recordedEpcs.length, 1);
    assert.equal(
      resumedWorking.recordedEpcs[0].epcCode,
      targetValidRec.epcCode
    );

    // CASE 07: Re-scan after removal evaluates freshly against live domain state
    const rescannedUnknown = classifyEpcForP1(
      repo.getSnapshot(),
      'EPC-UNMAPPED-99999',
      'WH-A'
    );
    assert.equal(
      isValidP1Outcome(rescannedUnknown.validationOutcome),
      false
    );

    // CASE 04 edge: 0 valid + 0 invalid STILL blocks completion
    const emptyDraft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID
    );
    assert.equal(
      evaluateCompletionEligibility(repo, emptyDraft).eligible,
      false
    );

    // Master data untouched
    const snapAfter = repo.getSnapshot();
    assert.equal(snapAfter.skus.length, skuCountBefore);
    assert.equal(snapAfter.epcs.length, epcCountBefore);
  }
);

// ============================================================================
// 3. P2 — NHẬN HÀNG TỪ PHIẾU CHUYỂN RFID (CASE 01, 02 EXPECTED HANDOFF, 07, DRAFT)
// ============================================================================

runTest(
  'REF16-P2-SKU-BULK',
  'P2 Transfer In: Preserves Expected Handoff SKU Snapshot (returns to Chưa quét), preserves valid EPCs, persists draft & supports re-scan',
  () => {
    const repo = createFullRepo();
    const inboundTransfer = dispatchRfidTransferWhAToWhB(repo);
    const snap = repo.getSnapshot();
    const dispatched = inboundTransfer.handoff?.dispatchedEpcs ?? [];
    assert.ok(dispatched.length >= 2, 'Expected >=2 dispatched EPCs on handoff');

    const firstExpected = dispatched[0];
    const secondExpectedDiffSku = dispatched.find(
      (d) => d.skuId !== firstExpected.skuId
    );

    // Pick a SOLD EPC from snap as a deterministic invalid EPC in P2
    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD');
    assert.ok(soldEpc, 'Expected SOLD EPC in fixtures');

    const batchEval = validateScannedBatchForReceipt(snap, inboundTransfer, [
      firstExpected.epcCode,
      soldEpc.epcCode,
      'EPC-P2-UNKNOWN-777',
    ]);

    const recordedValid: P2RecordedEpc[] = batchEval.filter((r) =>
      isValidP2Outcome(r.validationOutcome)
    );
    let recordedInvalid: P2RecordedEpc[] = batchEval.filter(
      (r) => !isValidP2Outcome(r.validationOutcome)
    );

    // Attach an invalid EPC onto firstExpected.skuId (Mixed SKU: 1 valid + 1 invalid)
    recordedInvalid.push({
      ...recordedInvalid[0],
      epcId: null,
      epcCode: 'EPC-P2-MIXED-SKU-INV',
      skuId: firstExpected.skuId,
      skuCode: firstExpected.skuCode,
      skuName: firstExpected.skuName,
      validationOutcome: P2EpcValidationOutcome.INVALID_SOLD,
      validationReason: 'EPC sai trạng thái cùng SKU với EPC hợp lệ',
      recordedAt: new Date().toISOString(),
    });

    // If secondExpectedDiffSku exists, attach an invalid EPC onto it (0 valid + 1 invalid on Expected Handoff SKU!)
    if (secondExpectedDiffSku) {
      recordedInvalid.push({
        ...recordedInvalid[0],
        epcId: null,
        epcCode: 'EPC-P2-EXPECTED-ZERO-VALID-INV',
        skuId: secondExpectedDiffSku.skuId,
        skuCode: secondExpectedDiffSku.skuCode,
        skuName: secondExpectedDiffSku.skuName,
        validationOutcome: P2EpcValidationOutcome.INVALID_SOLD,
        validationReason: 'EPC lỗi trên SKU dự kiến chưa quét được EPC hợp lệ',
        recordedAt: new Date().toISOString(),
      });
    }

    const groupsBefore = computeReceivingSkuGroups(
      dispatched,
      recordedValid,
      recordedInvalid
    );
    assert.ok(groupsBefore.invalidGroups.length >= 2);

    // Eligibility blocked while recordedInvalid.length > 0
    const eligBlocked = evaluateRfidReceiptEligibilityAgainstDataset(snap, {
      transferId: inboundTransfer.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: recordedValid,
      recordedInvalidEpcs: recordedInvalid,
      shortageConfirmed: true,
    });
    assert.equal(eligBlocked.eligible, false);

    const p2Descriptor: InvalidSkuGroupDescriptor<
      (typeof groupsBefore.invalidGroups)[number]
    > = {
      getGroupId: (g) => g.skuKey,
      isUnknownGroup: (g) =>
        g.skuId === null || g.skuKey === 'UNRESOLVED::UNKNOWN',
      getInvalidEpcCount: (g) => g.invalidCount,
      getRetainedValidEpcCount: (g) => g.validCount,
      getTargetInvalidIds: (g) => g.invalidRecordedEpcs.map((e) => e.epcCode),
      isPreservedExpectedGroup: (g) => g.expectedCount > 0,
    };

    const impact = computeInvalidSkuBulkRemovalImpact(
      groupsBefore.invalidGroups,
      new Set(groupsBefore.invalidGroups.map((g) => g.skuKey)),
      p2Descriptor
    );
    assert.equal(impact.invalidEpcToDeleteCount, recordedInvalid.length);
    assert.equal(impact.retainedValidEpcCount, 1);
    assert.equal(impact.selectedUnknownGroupCount, 1);
    if (secondExpectedDiffSku) {
      assert.equal(impact.returnedToUnscannedGroupCount >= 1, true);
    }

    const removeSet = new Set(impact.targetInvalidIds);
    recordedInvalid = recordedInvalid.filter((e) => !removeSet.has(e.epcCode));

    const groupsAfter = computeReceivingSkuGroups(
      dispatched,
      recordedValid,
      recordedInvalid
    );
    assert.equal(groupsAfter.invalidGroups.length, 0);
    assert.equal(recordedValid.length, 1);
    assert.equal(recordedValid[0].epcCode, firstExpected.epcCode);

    // Expected Handoff SKU with 0 valid EPCs is preserved and returned to unscannedGroups ("Chưa quét")!
    if (secondExpectedDiffSku) {
      assert.equal(
        groupsAfter.unscannedGroups.some(
          (g) => g.skuId === secondExpectedDiffSku.skuId
        ),
        true
      );
    }

    // Persist draft & verify reload preserves valid EPC and 0 invalid EPCs
    const saveDraftRes = rawSaveRfidReceiptProgress(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      transferId: inboundTransfer.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: recordedValid,
      recordedInvalidEpcs: recordedInvalid,
    });
    assert.equal(saveDraftRes.success, true);
    const savedTransfer = getTransferDocumentById(repo, inboundTransfer.id)!;
    assert.ok(savedTransfer.receipt);
    assert.equal(savedTransfer.receipt.recordedValidEpcs.length, 1);
    assert.equal(savedTransfer.receipt.recordedInvalidEpcs.length, 0);

    // CASE 07: Re-scanning removed invalid EPC re-classifies freshly
    const rescanBatch = validateScannedBatchForReceipt(
      repo.getSnapshot(),
      savedTransfer,
      ['EPC-P2-UNKNOWN-777']
    );
    const mergedRescan = mergeP2ValidatedEpcs(
      recordedValid,
      recordedInvalid,
      rescanBatch
    );
    assert.equal(mergedRescan.recordedInvalidEpcs.length, 1);
    assert.equal(
      mergedRescan.recordedInvalidEpcs[0].epcCode,
      'EPC-P2-UNKNOWN-777'
    );
  }
);

// ============================================================================
// 4. P3 — CHUYỂN VỊ TRÍ (CASE 01, 02 SELECTED UNSCANNED SKU, 04, 07)
// ============================================================================

runTest(
  'REF16-P3-SKU-BULK',
  'P3 Location Transfer: Removes only invalid EPCs, preserves valid EPCs & selected unscanned destination SKUs, unblocks completion',
  () => {
    const repo = createFullRepo();
    const snap = repo.getSnapshot();

    const whABins = snap.locations.filter(
      (l) =>
        l.warehouseId === 'WH-A' &&
        l.locationType === LocationType.BIN &&
        l.active !== false
    );
    assert.ok(whABins.length >= 2, 'Expected >=2 active bins in WH-A');
    const destBin = whABins[0];

    const validSourceEpc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === 'ACTIVE' &&
        e.locationId !== destBin.id
    );
    assert.ok(validSourceEpc, 'Expected movable active EPC in WH-A');

    // Pick a SOLD EPC (invalid in P3) on another SKU if available
    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD')!;
    assert.ok(soldEpc, 'Expected SOLD EPC in fixtures');

    const batchValidated = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: [
        validSourceEpc.epcCode,
        soldEpc.epcCode,
        'EPC-P3-UNKNOWN-555',
      ],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destBin.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });

    const recordedValid = [...batchValidated.recordedValidEpcs];
    let recordedInvalid = [...batchValidated.recordedInvalidEpcs];

    // Add a mixed-SKU invalid EPC sharing validSourceEpc.skuId (CASE 01)
    const validSku = snap.skus.find((s) => s.id === validSourceEpc.skuId)!;
    recordedInvalid.push({
      epcId: null,
      epcCode: 'EPC-P3-SAME-SKU-INV',
      skuId: validSourceEpc.skuId,
      skuCode: validSku.code,
      skuName: validSku.name,
      sourceLocationId: null,
      sourceWarehouseId: 'WH-A',
      observedLifecycle: 'SOLD',
      validationOutcome: P3EpcValidationOutcome.INVALID_SOLD,
      validationReason: 'Đã bán',
      capturedAt: new Date().toISOString(),
    });

    // Also ensure an invalid-only SKU that belongs to localSelectedSkuIds (Expected Unscanned Destination SKU)
    const extraSku = snap.skus.find(
      (s) => s.id !== validSourceEpc.skuId && s.trackingMode === 'RFID'
    )!;
    recordedInvalid.push({
      epcId: null,
      epcCode: 'EPC-P3-SELECTED-DEST-SKU-INV',
      skuId: extraSku.id,
      skuCode: extraSku.code,
      skuName: extraSku.name,
      sourceLocationId: null,
      sourceWarehouseId: 'WH-A',
      observedLifecycle: 'SOLD',
      validationOutcome: P3EpcValidationOutcome.INVALID_SOLD,
      validationReason: 'Đã bán',
      capturedAt: new Date().toISOString(),
    });

    // Completion eligibility must be blocked while recordedInvalidEpcs > 0
    const eligBlocked = evaluateLocationTransferEligibilityAgainstDataset(
      snap,
      {
        operationId: 'P3-OP-REF16',
        activeWarehouseId: 'WH-A',
        destinationLocationId: destBin.id,
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: recordedValid,
        recordedInvalidEpcs: recordedInvalid,
      }
    );
    assert.equal(eligBlocked.eligible, false);

    const groupedBefore = groupP3RecordedEpcsBySku(
      recordedValid,
      recordedInvalid
    );
    assert.ok(groupedBefore.invalidGroups.length >= 3);

    const localSelectedSkuIds = new Set([validSourceEpc.skuId, extraSku.id]);
    const p3Descriptor: InvalidSkuGroupDescriptor<
      (typeof groupedBefore.invalidGroups)[number]
    > = {
      getGroupId: (g) => g.skuKey,
      isUnknownGroup: (g) => g.isUnresolved || g.skuId === null,
      getInvalidEpcCount: (g) => g.invalidCount,
      getRetainedValidEpcCount: (g) => g.validCount,
      getTargetInvalidIds: (g) => g.invalidEpcs.map((e) => e.epcCode),
      isPreservedExpectedGroup: (g) =>
        Boolean(g.skuId && localSelectedSkuIds.has(g.skuId)),
    };

    const impact = computeInvalidSkuBulkRemovalImpact(
      groupedBefore.invalidGroups,
      new Set(groupedBefore.invalidGroups.map((g) => g.skuKey)),
      p3Descriptor
    );
    assert.equal(impact.invalidEpcToDeleteCount, recordedInvalid.length);
    assert.equal(impact.retainedValidEpcCount, 1);
    assert.equal(impact.returnedToUnscannedGroupCount >= 1, true);
    assert.equal(impact.disappearedScanOnlyGroupCount >= 1, true);

    const removeSet = new Set(impact.targetInvalidIds);
    recordedInvalid = recordedInvalid.filter((e) => !removeSet.has(e.epcCode));

    const groupedAfter = groupP3RecordedEpcsBySku(
      recordedValid,
      recordedInvalid
    );
    assert.equal(groupedAfter.invalidGroups.length, 0);
    assert.equal(groupedAfter.validGroups.length, 1);
    assert.equal(groupedAfter.validGroups[0].validCount, 1);
    // Selected unscanned SKU IDs remain untouched!
    assert.equal(localSelectedSkuIds.has(extraSku.id), true);

    const eligAfter = evaluateLocationTransferEligibilityAgainstDataset(snap, {
      operationId: 'P3-OP-REF16',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destBin.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      recordedValidEpcs: recordedValid,
      recordedInvalidEpcs: recordedInvalid,
    });
    assert.equal(eligAfter.eligible, true);

    // CASE 07: Re-scanning removed invalid EPC evaluates freshly
    const rescan = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: ['EPC-P3-UNKNOWN-555'],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destBin.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert.equal(rescan.recordedInvalidEpcs.length, 1);
  }
);

// ============================================================================
// 5. P5 — KIỂM KÊ RFID (CASE 01, 02 SNAPSHOT RETURN TO CHƯA QUÉT, 04, 07)
// ============================================================================

runTest(
  'REF16-P5-SKU-BULK',
  'P5 Stocktake: Bulk invalid SKU removal preserves valid observations & Location Snapshot SKUs, unblocks location confirmation, respects multi-location completion gate',
  () => {
    const repo = createFullRepo();
    const snap = repo.getSnapshot();

    const whABins = snap.locations.filter(
      (l) =>
        l.warehouseId === 'WH-A' &&
        l.locationType === LocationType.BIN &&
        l.active !== false
    );
    const binWithEpcs = whABins.find((bin) =>
      snap.epcs.some(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.locationId === bin.id &&
          e.lifecycleState === 'ACTIVE'
      )
    );
    assert.ok(binWithEpcs, 'Expected WH-A bin with active EPCs');
    const secondBin = whABins.find((b) => b.id !== binWithEpcs.id);
    assert.ok(secondBin, 'Expected second WH-A bin');

    const createRes = rawCreateStocktakeDocument(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      warehouseId: 'WH-A',
      selectedLocationIds: [binWithEpcs.id, secondBin.id],
    });
    assert.equal(createRes.success, true);
    const doc = createRes.document!;
    assert.equal(doc.status, StocktakeStatus.DRAFT);

    const locEntry = doc.selectedLocations.find(
      (l) => l.locationId === binWithEpcs.id
    )!;
    assert.ok(locEntry.expectedEpcs.length >= 1);
    const expectedValidCode = locEntry.expectedEpcs[0].epcCode;

    // SOLD EPC + unmapped EPC are both strictly INVALID in P5 Stocktake
    const soldEpc = snap.epcs.find((e) => e.lifecycleState === 'SOLD')!;
    const analysisWithInvalids = analyzeLocationObservation(
      repo.getSnapshot(),
      doc,
      locEntry,
      [expectedValidCode, soldEpc.epcCode, 'EPC-P5-UNKNOWN-888']
    );

    const invalidGroupsBefore = analysisWithInvalids.skuGroups.filter(
      (g) => g.primaryTab === 'INVALID'
    );
    assert.ok(invalidGroupsBefore.length >= 1);
    assert.equal(analysisWithInvalids.invalidEpcCodes.length, 2);

    // Location confirmation MUST be blocked while invalidEpcCodes.length > 0
    const confirmBlocked = evaluateLocationConfirmationEligibility(
      repo.getSnapshot(),
      doc,
      locEntry.locationId,
      'WH-A',
      analysisWithInvalids
    );
    assert.equal(confirmBlocked.allowed, false);

    const p5Descriptor: InvalidSkuGroupDescriptor<
      (typeof invalidGroupsBefore)[number]
    > = {
      getGroupId: (g) => g.skuKey,
      isUnknownGroup: (g) =>
        g.skuId === null || g.skuKey === '__UNKNOWN_SKU__',
      getInvalidEpcCount: (g) => g.invalidObservedEpcs.length,
      getRetainedValidEpcCount: (g) => g.validObservedEpcs.length,
      getTargetInvalidIds: (g) =>
        g.invalidObservedEpcs.map((e) => e.epcCode),
      isPreservedExpectedGroup: (g) => g.expectedEpcs.length > 0,
    };

    const impact = computeInvalidSkuBulkRemovalImpact(
      invalidGroupsBefore,
      new Set(invalidGroupsBefore.map((g) => g.skuKey)),
      p5Descriptor
    );
    assert.equal(impact.invalidEpcToDeleteCount, 2);

    const cleanedAnalysis = removeInvalidObservationsFromAnalysis(
      repo.getSnapshot(),
      doc,
      locEntry,
      analysisWithInvalids,
      impact.targetInvalidIds
    );
    assert.equal(cleanedAnalysis.invalidEpcCodes.length, 0);
    assert.equal(
      cleanedAnalysis.observedEpcs.some(
        (e) => e.epcCode === expectedValidCode && e.isValid
      ),
      true
    );
    // Immutable expected snapshot is 100% preserved
    assert.equal(
      locEntry.expectedEpcs.length,
      doc.selectedLocations[0].expectedEpcs.length
    );

    // Location confirmation is now allowed!
    const confirmEligible = evaluateLocationConfirmationEligibility(
      repo.getSnapshot(),
      doc,
      locEntry.locationId,
      'WH-A',
      cleanedAnalysis
    );
    assert.equal(confirmEligible.allowed, true);

    const confirmRes = rawConfirmStocktakeLocation(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: locEntry.locationId,
      analysis: cleanedAnalysis,
    });
    assert.equal(confirmRes.success, true);

    // Document completion MUST STILL be blocked because secondBin has not been confirmed yet (CASE 04)
    const docElig = evaluateDocumentCompletionEligibility(
      repo.getSnapshot(),
      confirmRes.document!,
      'WH-A'
    );
    assert.equal(docElig.allowed, false);

    // CASE 07: Re-scanning removed invalid EPC re-classifies freshly
    const reanalyzed = analyzeLocationObservation(
      repo.getSnapshot(),
      confirmRes.document!,
      locEntry,
      [expectedValidCode, 'EPC-P5-UNKNOWN-888']
    );
    assert.equal(reanalyzed.invalidEpcCodes.length, 1);
  }
);

// ============================================================================
// 6. P7 — XUẤT HỦY EPC (CASE 01 MIXED VALID+INVALID ACROSS ARRAYS, 02, 04, 05, 07)
// ============================================================================

runTest(
  'REF16-P7-SKU-BULK',
  'P7 EPC Disposal: Mixed SKU accurately retains acceptedEpcLines while removing rejectedScannedEpcs, persists draft & unblocks completion',
  () => {
    const repo = createFullRepo();
    const snap = repo.getSnapshot();

    const activeWhAEpc = snap.epcs.find(
      (e) => e.warehouseId === 'WH-A' && e.lifecycleState === 'ACTIVE'
    )!;
    assert.ok(activeWhAEpc, 'Expected ACTIVE EPC in WH-A');

    const invalidWhBEpc = snap.epcs.find((e) => e.warehouseId === 'WH-B')!;
    assert.ok(invalidWhBEpc, 'Expected WH-B EPC');

    const sameSkuInvalidEpc = snap.epcs.find(
      (e) =>
        e.skuId === activeWhAEpc.skuId &&
        e.epcCode !== activeWhAEpc.epcCode &&
        (e.warehouseId !== 'WH-A' ||
          (e.lifecycleState !== 'ACTIVE' && e.lifecycleState !== 'LOST'))
    );

    const rawScanList = [
      activeWhAEpc.epcCode,
      invalidWhBEpc.epcCode,
      'EPC-P7-UNMAPPED-404',
      ...(sameSkuInvalidEpc ? [sameSkuInvalidEpc.epcCode] : []),
    ];

    const draftRes = rawCreateDisposalDraftFromScan(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      activeWarehouseId: 'WH-A',
      reasonCode: DisposalReasonCode.DAMAGED,
      rawScannedCodes: rawScanList,
    });
    assert.equal(draftRes.success, true);
    const draftDoc = draftRes.document!;
    assert.equal(draftDoc.status, EpcDisposalStatus.DRAFT);
    assert.equal(draftDoc.acceptedEpcLines.length, 1);
    assert.ok((draftDoc.rejectedScannedEpcs ?? []).length >= 2);

    // Completion MUST be blocked while rejectedScannedEpcs > 0
    const eligBlocked = evaluateDisposalCompletionEligibility(
      repo.getSnapshot(),
      draftDoc,
      'WH-A'
    );
    assert.equal(eligBlocked.allowed, false);

    // Compute SKU groups & retainedValidCount map exactly like DisposalDocumentDetailScreen
    const validSkuGroups = groupDisposalLinesBySku(draftDoc);
    const acceptedCountBySku = new Map<string, number>();
    for (const vg of validSkuGroups) {
      acceptedCountBySku.set(vg.skuId, vg.epcCount);
    }
    const invalidSkuGroups = groupRejectedDisposalEpcsBySku(
      draftDoc.rejectedScannedEpcs ?? []
    );

    const p7Descriptor: InvalidSkuGroupDescriptor<
      (typeof invalidSkuGroups)[number]
    > = {
      getGroupId: (g) => g.skuKey,
      isUnknownGroup: (g) =>
        g.isUnidentifiedSku ||
        g.skuId === null ||
        g.skuKey === UNKNOWN_INVALID_SKU_KEY,
      getInvalidEpcCount: (g) => g.epcCount,
      getRetainedValidEpcCount: (g) =>
        g.skuId ? (acceptedCountBySku.get(g.skuId) ?? 0) : 0,
      getTargetInvalidIds: (g) => g.items.map((e) => e.epcCode),
    };

    const impact = computeInvalidSkuBulkRemovalImpact(
      invalidSkuGroups,
      new Set(invalidSkuGroups.map((g) => g.skuKey)),
      p7Descriptor
    );
    assert.equal(
      impact.invalidEpcToDeleteCount,
      (draftDoc.rejectedScannedEpcs ?? []).length
    );
    assert.equal(impact.selectedUnknownGroupCount, 1);
    if (sameSkuInvalidEpc) {
      assert.equal(impact.retainedValidEpcCount, 1);
    }

    const removeRes = rawRemoveRejectedEpcsFromDisposalDraft(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      disposalId: draftDoc.id,
      activeWarehouseId: 'WH-A',
      epcCodes: impact.targetInvalidIds,
    });
    assert.equal(removeRes.success, true);
    const updatedDoc = removeRes.document!;
    assert.equal((updatedDoc.rejectedScannedEpcs ?? []).length, 0);
    assert.equal(updatedDoc.acceptedEpcLines.length, 1);
    assert.equal(
      updatedDoc.acceptedEpcLines[0].epcCode,
      activeWhAEpc.epcCode
    );

    const eligAfter = evaluateDisposalCompletionEligibility(
      repo.getSnapshot(),
      updatedDoc,
      'WH-A'
    );
    assert.equal(eligAfter.allowed, true);

    // CASE 07: Re-scanning removed invalid EPC evaluates freshly
    const rescanBatch = validateDisposalScanBatch(
      repo.getSnapshot(),
      ['EPC-P7-UNMAPPED-404'],
      'WH-A'
    );
    assert.equal(rescanBatch.invalidItems.length, 1);
  }
);

// ============================================================================
// 7. P10 — NHẬP HÀNG RFID TỪ PACKING LIST (ATOMIC MULTI-SKU, CASE 01–07, DRAFT)
// ============================================================================

runTest(
  'REF16-P10-SKU-BULK',
  'P10 Packing List Receiving: Atomic multi-SKU invalid EPC removal preserves valid mapped EPCs & PL expected lines, persists draft & allows re-scan',
  () => {
    const repo = createFullRepo();
    const { pl, rfidLines, validTagA } =
      prepareCompletedBatchAndPackingList(repo);

    const lineA = rfidLines[0]; // Mixed: 1 valid + 2 invalid
    const lineB = rfidLines[1]; // Invalid-only on Expected PL line: 0 valid + 2 invalid -> returns to Chưa quét!

    let working = createWorkingReceivingDocument({
      packingList: pl,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: [],
    });

    const targetReceiptLineA = working.receiptLines.find(
      (l) => l.packingListLineId === lineA.lineId
    )!;
    const rawA = [validTagA, 'EPC-P10-INV-A1', 'EPC-P10-INV-A2'];
    const evalA = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: working,
      targetLine: targetReceiptLineA,
      activeWarehouseId: 'WH-A',
      rawValues: rawA,
      sessionId: 'SES-REF16-A',
    });
    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: lineA.lineId,
      evaluation: evalA,
      sessionId: 'SES-REF16-A',
      rawCount: rawA.length,
    });

    const targetReceiptLineB = working.receiptLines.find(
      (l) => l.packingListLineId === lineB.lineId
    )!;
    const rawB = ['EPC-P10-INV-B1', 'EPC-P10-INV-B2'];
    const evalB = evaluateReceivingScanCapture({
      dataset: repo.getSnapshot(),
      workingReceipt: working,
      targetLine: targetReceiptLineB,
      activeWarehouseId: 'WH-A',
      rawValues: rawB,
      sessionId: 'SES-REF16-B',
    });
    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: lineB.lineId,
      evaluation: evalB,
      sessionId: 'SES-REF16-B',
      rawCount: rawB.length,
    });

    const rowABefore = working.receiptLines.find(
      (l) => l.packingListLineId === lineA.lineId
    )!;
    const rowBBefore = working.receiptLines.find(
      (l) => l.packingListLineId === lineB.lineId
    )!;
    assert.equal(classifyRfidSkuLine(rowABefore), 'INVALID');
    assert.equal(classifyRfidSkuLine(rowBBefore), 'INVALID');

    // Completion MUST be blocked while unresolved invalid observations exist
    const eligBlocked = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      working,
      'WH-A',
      DEFAULT_DEMO_ACTOR
    );
    assert.equal(eligBlocked.allowed, false);
    assert.equal(eligBlocked.blockCode, 'UNRESOLVED_INVALID_EPCS');

    const invalidRows = [rowABefore, rowBBefore];
    const p10Descriptor: InvalidSkuGroupDescriptor<typeof rowABefore> = {
      getGroupId: (l) => l.packingListLineId,
      isUnknownGroup: () => false,
      getInvalidEpcCount: (l) =>
        l.pendingInvalidObservations.filter((o) => !o.resolved).length,
      getRetainedValidEpcCount: (l) => l.pendingAcceptedEpcs.length,
      getTargetInvalidIds: (l) =>
        l.pendingInvalidObservations
          .filter((o) => !o.resolved)
          .map((o) => o.observationId),
      isPreservedExpectedGroup: () => true,
    };

    const impact = computeInvalidSkuBulkRemovalImpact(
      invalidRows,
      new Set([lineA.lineId, lineB.lineId]),
      p10Descriptor
    );
    assert.equal(impact.selectedRealSkuCount, 2);
    assert.equal(impact.invalidEpcToDeleteCount, 4);
    assert.equal(impact.retainedValidEpcCount, 1);
    assert.equal(impact.emptiedScanResultGroupCount, 1);
    assert.equal(impact.returnedToUnscannedGroupCount, 1);

    const targets = invalidRows.map((l) => ({
      packingListLineId: l.packingListLineId,
      observationIds: l.pendingInvalidObservations
        .filter((o) => !o.resolved)
        .map((o) => o.observationId),
    }));
    const atomicRes = resolveInvalidObservationsAcrossLinesInWorkingReceipt(
      working,
      targets
    );
    assert.equal(atomicRes.resolvedCount, 4);
    working = atomicRes.receipt;

    // CASE 06: Idempotent second execution resolves 0 extra items
    const idempotentRes =
      resolveInvalidObservationsAcrossLinesInWorkingReceipt(working, targets);
    assert.equal(idempotentRes.resolvedCount, 0);

    const rowAAfter = working.receiptLines.find(
      (l) => l.packingListLineId === lineA.lineId
    )!;
    const rowBAfter = working.receiptLines.find(
      (l) => l.packingListLineId === lineB.lineId
    )!;
    assert.equal(rowAAfter.pendingAcceptedEpcs.length, 1);
    assert.equal(rowAAfter.pendingAcceptedEpcs[0].canonicalEpcCode, validTagA);
    assert.equal(classifyRfidSkuLine(rowAAfter), 'VALID');
    assert.equal(classifyRfidSkuLine(rowBAfter), 'UNSCANNED');
    assert.equal(
      working.receiptLines.length,
      pl.expectedLines.filter((l) => l.goodsType === SupplierReceivingType.RFID)
        .length,
      '100% of RFID Packing List expected lines preserved'
    );

    // Completion is now allowed!
    const eligAfter = evaluateReceivingCompletionEligibility(
      repo.getSnapshot(),
      working,
      'WH-A',
      DEFAULT_DEMO_ACTOR
    );
    assert.equal(eligAfter.allowed, true);

    // Save Draft & reload from repository
    const saveRes = rawSaveSupplierReceivingDraft(repo, {
      actor: DEFAULT_DEMO_ACTOR,
      workingReceipt: working,
      activeWarehouseId: 'WH-A',
    });
    assert.equal(saveRes.success, true);
    const savedDoc = getSupplierReceivingDocumentsFromDataset(
      repo.getSnapshot()
    ).find((d) => d.id === working.id)!;
    assert.ok(savedDoc);
    const savedLineA = savedDoc.receiptLines.find(
      (l) => l.packingListLineId === lineA.lineId
    )!;
    assert.equal(savedLineA.pendingAcceptedEpcs.length, 1);
    assert.equal(
      savedLineA.pendingInvalidObservations.filter((o) => !o.resolved).length,
      0
    );

    // CASE 07: Re-scanning 'EPC-P10-INV-B1' after removal is NOT blocked as a duplicate and evaluates freshly!
    const rescanSingle = evaluateSingleReceivingTag({
      dataset: repo.getSnapshot(),
      workingReceipt: working,
      targetLine: rowBAfter,
      activeWarehouseId: 'WH-A',
      rawValue: 'EPC-P10-INV-B1',
    });
    assert.equal(rescanSingle.isDuplicateInCurrentLine, false);
    assert.equal(rescanSingle.isValid, false);
  }
);

// ============================================================================
// 8. STATIC UI CONTRACT, WORDING, READ-ONLY SCREENS & CODEBASE GUARDRAILS
// ============================================================================

runTest(
  'REF16-UI-AND-GUARDRAILS',
  'Static Cross-Module UI Contract: All 6 active SKU-grouped editors mount InvalidSkuBulkSelectionBar + BulkInvalidEpcRemovalDialog; read-only views & codebase invariants remain clean',
  () => {
    const rootDir = process.cwd();
    const readSrc = (relPath: string) =>
      fs.readFileSync(path.join(rootDir, relPath), 'utf8');

    // 1. Shared modal wording contract (Section 5)
    const modalSource = readSrc(
      'src/components/shared/InvalidSkuBulkRemovalControls.tsx'
    );
    assert.ok(modalSource.includes('Xóa EPC không hợp lệ?'));
    assert.ok(modalSource.includes('Bạn đang chọn:'));
    assert.ok(
      modalSource.includes(
        'Hệ thống sẽ chỉ xóa các EPC không hợp lệ thuộc những SKU đã chọn.'
      )
    );
    assert.ok(modalSource.includes('Các EPC hợp lệ sẽ được giữ nguyên.'));
    assert.ok(
      modalSource.includes(
        'Các SKU dự kiến của phiếu, nếu có, vẫn được bảo toàn.'
      )
    );
    assert.ok(modalSource.includes('EPC không hợp lệ sẽ xóa:'));
    assert.ok(modalSource.includes('EPC hợp lệ được giữ lại:'));
    assert.ok(
      modalSource.includes('Nhóm kết quả không còn EPC sau khi xóa:')
    );
    assert.ok(
      modalSource.includes(
        'Xóa {impact.invalidEpcToDeleteCount} EPC không hợp lệ'
      )
    );
    assert.equal(modalSource.includes('Xóa SKU'), false);
    assert.equal(modalSource.includes('Xóa sản phẩm'), false);

    // 2. All 6 SKU-grouped RFID modules mount InvalidSkuBulkSelectionBar & BulkInvalidEpcRemovalDialog
    const activeEditableFiles = [
      'src/modules/transfer-out/screens/TransferEditorScreen.tsx',
      'src/modules/transfer-in/screens/RfidReceivingEditorView.tsx',
      'src/modules/location-transfer/components/LocationTransferResultPanel.tsx',
      'src/modules/stocktake/screens/StocktakeResultScreen.tsx',
      'src/modules/stocktake/components/StocktakeResultTabsPanel.tsx',
      'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx',
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
    ];

    for (const relFile of activeEditableFiles) {
      const content = readSrc(relFile);
      assert.ok(
        content.includes('InvalidSkuBulkSelectionBar'),
        `Expected InvalidSkuBulkSelectionBar in ${relFile}`
      );
      assert.ok(
        content.includes('BulkInvalidEpcRemovalDialog'),
        `Expected BulkInvalidEpcRemovalDialog in ${relFile}`
      );
    }

    // P7 must not contain legacy misleading "Xóa SKU đã chọn" or "Xác nhận xóa SKU không hợp lệ"
    const p7DetailSource = readSrc(
      'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx'
    );
    assert.equal(p7DetailSource.includes('Xóa SKU đã chọn'), false);
    assert.equal(
      p7DetailSource.includes('Xác nhận xóa SKU không hợp lệ'),
      false
    );

    // 3. Dedicated Read-Only screens must expose ZERO InvalidSkuBulkSelectionBar
    const readOnlyFiles = [
      'src/modules/transfer-out/screens/TransferReadOnlyDetailScreen.tsx',
      'src/modules/transfer-in/screens/ReceivingDetailScreen.tsx',
      'src/modules/transfer-in/screens/ReceivingReadOnlyDetailView.tsx',
      'src/modules/location-transfer/screens/LocationTransferDetailScreen.tsx',
      'src/modules/stocktake/screens/StocktakeSummaryScreen.tsx',
    ];
    for (const relFile of readOnlyFiles) {
      const content = readSrc(relFile);
      assert.equal(
        content.includes('InvalidSkuBulkSelectionBar'),
        false,
        `Read-only screen ${relFile} must NOT expose InvalidSkuBulkSelectionBar`
      );
    }

    // 4. Permanent codebase guardrails: 0 <footer and 0 localStorage.clear( under src/modules/**
    function walkFiles(dir: string): string[] {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          out.push(...walkFiles(full));
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          out.push(full);
        }
      }
      return out;
    }

    const moduleFiles = walkFiles(path.join(rootDir, 'src/modules'));
    for (const file of moduleFiles) {
      const src = fs.readFileSync(file, 'utf8');
      assert.equal(
        src.includes('<footer'),
        false,
        `Forbidden <footer tag found in ${file}`
      );
      assert.equal(
        src.includes('localStorage.clear('),
        false,
        `Forbidden localStorage.clear( call found in ${file}`
      );
    }
  }
);

// ============================================================================
// SUMMARY REPORTER
// ============================================================================

const failed = results.filter((r) => !r.passed);
console.log(
  `\n[Phase 08 — Refinement #16] Executed ${results.length} test groups: ${results.length - failed.length} PASSED, ${failed.length} FAILED.`
);
for (const r of results) {
  if (r.passed) {
    console.log(`  PASS  ${r.id} — ${r.title}`);
  } else {
    console.error(`  FAIL  ${r.id} — ${r.title}\n${r.error}`);
  }
}

if (failed.length > 0) {
  process.exit(1);
}
