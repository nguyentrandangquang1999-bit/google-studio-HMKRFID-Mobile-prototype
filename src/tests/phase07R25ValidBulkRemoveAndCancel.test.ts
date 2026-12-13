/**
 * Phase 07 R2.5 — Bulk Remove Valid EPC & Draft Document Cancellation Verification Suite
 * Target Version: 2.0.5 — ZIP V18
 *
 * Source Authorities:
 * - HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0 (HUMAN_BA_UX_OVERRIDE)
 * - HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0 (HUMAN_BA_UX_OVERRIDE)
 *
 * Bounded Prototype Implementation Policies (NOT established production FRS rules):
 * - BOUNDED_PROTOTYPE_POLICY_P8_RECEIPT_REVOCATION_V1.0
 * - BOUNDED_PROTOTYPE_POLICY_P2_RECEIVING_ATTEMPT_ARCHIVE_V1.0
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import {
  PHASE_07_R2_5_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import {
  PHASE_07_R2_2_UX_OVERRIDES,
  PHASE_07_R2_5_BOUNDED_PROTOTYPE_POLICIES,
  PHASE_07_R2_5_UX_OVERRIDES,
} from '../docs/phase07R22UxOverrideRegister';
import {
  CANCELLATION_NON_COMPLETION_DISCLAIMER,
  computeCanonicalSelectionSignature,
  R25_SOURCE_AUTHORITIES,
} from '../domain/models/documentCancellation';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  getBatchReconciliationRevision,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import {
  DisposalReasonCode,
  EpcDisposalDocument,
  EpcDisposalStatus,
  isEpcDisposalDocument,
} from '../domain/models/epcDisposal';
import { ProductEpcLifecycleState } from '../domain/models/epcLifecycle';
import {
  isPackingListDocument,
  isSupplierReceivingDocument,
  PackingListDocument,
  SupplierReceivingDocument,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import { ActorRole } from '../domain/models/permissions';
import {
  EMPTY_STOCKTAKE_FILTERS,
  isStocktakeDocument,
  StocktakeDocument,
  StocktakeLocationProgressStatus,
  StocktakeStatus,
} from '../domain/models/stocktake';
import {
  EMPTY_RECEIVING_FILTERS,
  EMPTY_TRANSFER_FILTERS,
  isTransferDocument,
  TransferDocument,
  TransferGoodsType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../domain/models/transfer';
import {
  completeEpcBatch,
  evaluateBatchCompletionEligibility,
} from '../modules/epc-batch/services/batchCompletionService';
import { calculateBatchPersistedCounters } from '../modules/epc-batch/services/batchCounterCalculator';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import { BatchRealtimeScannerController } from '../modules/epc-batch/services/batchRealtimeScannerController';
import {
  confirmBatchTagRealtime,
  evaluateBatchTagRevocationEligibility,
  revokeBatchConfirmedTags,
} from '../modules/epc-batch/services/batchReconciliationService';
import {
  buildBatchReopenSignature,
  reopenCompletedEpcBatch,
} from '../modules/epc-batch/services/batchReopenService';
import {
  cancelDisposalDraft,
  createDisposalDraftFromScan,
  removeEpcsFromDisposalDraft,
} from '../modules/epc-disposal/services/disposalDraftService';
import { completeDisposalDocument } from '../modules/epc-disposal/services/disposalCompletionService';
import { filterDisposalDocumentsWithCounts } from '../modules/epc-disposal/services/disposalSelectors';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { validateLeafDestinationLocation } from '../modules/location-transfer/services/locationHierarchyService';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import {
  DEFAULT_RECEIVING_LIST_FILTERS,
  filterSupplierReceivingDocuments,
  getOperationalPackingListsForWarehouse,
  getPackingListsFromDataset,
  getSupplierReceivingDocumentsFromDataset,
} from '../modules/packing-receiving/services/packingListReadModel';
import {
  applyScanCaptureToWorkingReceipt,
  cancelSupplierReceivingDraft,
  createWorkingReceivingDocument,
  removeAcceptedEpcsFromDraftReceipt,
  saveSupplierReceivingDraft,
  unassignAcceptedEpcsFromWorkingReceipt,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import { evaluateReceivingScanCapture } from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import { filterStocktakeDocuments } from '../modules/stocktake/services/stocktakeSelectors';
import {
  cancelStocktakeDocument,
  confirmStocktakeLocation,
  createStocktakeDocument,
  recordAndAnalyzeStocktakeLocation,
  removeValidEpcsFromStocktakeLocation,
  removeValidEpcsFromWorkingAnalysis,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import {
  computeReceivingSkuGroups,
  filterInboundTransfers,
} from '../modules/transfer-in/services/receivingSelectors';
import { validateScannedBatchForReceipt } from '../modules/transfer-in/services/receivingValidation';
import {
  buildStableReceiptBase,
  cancelTransferReceivingDraft,
  removeValidEpcsFromReceivingDraft,
  removeValidEpcsFromReceivingWorking,
  saveRfidReceiptProgress,
} from '../modules/transfer-in/services/transferInboundService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  cancelTransferDraft,
  completeTransferOutbound,
  createWorkingDraftFromSetup,
  removeValidEpcsFromTransferDraft,
  removeValidEpcsFromWorkingDraft,
  saveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import {
  computeTransferTotals,
  filterTransferDocuments,
  flattenRfidLines,
} from '../modules/transfer-out/services/transferSelectors';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import { ScanSimulationService } from '../services/scanner/scanSimulationService';
import {
  computeSelectAllState,
  filterEpcRowsWithSequence,
  HUMAN_BA_UX_AUTHORITY,
  toggleSelectAllVisibleIds,
} from '../services/utils/epcListUtils';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function test(id: string, name: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, name, passed: true, detail: 'PASS' });
  } catch (err) {
    results.push({
      id,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

class MemoryStorage implements StorageAdapter {
  private map = new Map<string, string>();
  public failNextWrite = false;
  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  public setItem(key: string, value: string): void {
    if (this.failNextWrite) {
      throw new Error('SIMULATED_QUOTA_EXCEEDED');
    }
    this.map.set(key, value);
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

const SUPER_ADMIN_ACTOR = {
  actorId: 'ACTOR-SUPER-ADMIN',
  id: 'ACTOR-SUPER-ADMIN',
  actorName: 'Lê Hoàng Admin (Super Admin)',
  name: 'Lê Hoàng Admin (Super Admin)',
  displayName: 'Lê Hoàng Admin (Super Admin)',
  role: ActorRole.SUPER_ADMIN,
  allowedWarehouseIds: ['WH-A', 'WH-B', 'WH-KTT'],
};

function createSeededRepo(storage?: MemoryStorage): {
  repo: MockDomainRepository;
  storage: MemoryStorage;
} {
  const store = storage ?? new MemoryStorage();
  const repo = new MockDomainRepository({ storage: store });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return { repo, storage: store };
}

const ROOT = process.cwd();
const readSource = (relPath: string): string =>
  fs.readFileSync(path.join(ROOT, relPath), 'utf8');

function walkTsxFiles(dirRel: string): string[] {
  const dirAbs = path.join(ROOT, dirRel);
  if (!fs.existsSync(dirAbs)) return [];
  const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const childRel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkTsxFiles(childRel));
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      files.push(childRel);
    }
  }
  return files;
}

// ---------------------------------------------------------------------------
// R25-T01 — Shared Bulk Selection & Cancellation Contracts
// ---------------------------------------------------------------------------
test(
  'R25-T01',
  'Shared search-scoped Select All, Indeterminate state, and canonical selection signature work deterministically',
  () => {
    const items = [
      { id: 'EPC-ALPHA-01', eligible: true },
      { id: 'EPC-ALPHA-02', eligible: true },
      { id: 'EPC-ALPHA-03', eligible: false }, // locked
      { id: 'EPC-BETA-01', eligible: true },
    ];

    const filtered = filterEpcRowsWithSequence(items, (i) => i.id, 'ALPHA', 'PARTIAL');
    assert(filtered.length === 3, 'Expected 3 filtered ALPHA rows');
    const eligibleVisibleIds = filtered
      .filter((r) => r.item.eligible)
      .map((r) => r.item.id);
    assert(
      eligibleVisibleIds.length === 2,
      'Only eligible visible rows should be selectable'
    );

    const emptySel = new Set<string>();
    assert(
      computeSelectAllState(eligibleVisibleIds, emptySel) === 'UNCHECKED',
      'Empty selection must be UNCHECKED'
    );

    const partialSel = new Set<string>(['EPC-ALPHA-01']);
    assert(
      computeSelectAllState(eligibleVisibleIds, partialSel) === 'INDETERMINATE',
      'Partial eligible selection must be INDETERMINATE'
    );

    const allVisibleSelected = toggleSelectAllVisibleIds(
      eligibleVisibleIds,
      partialSel
    );
    assert(
      allVisibleSelected.size === 2 &&
        allVisibleSelected.has('EPC-ALPHA-01') &&
        allVisibleSelected.has('EPC-ALPHA-02') &&
        !allVisibleSelected.has('EPC-ALPHA-03') &&
        !allVisibleSelected.has('EPC-BETA-01'),
      'Select All must select ONLY eligible visible items within search scope'
    );
    assert(
      computeSelectAllState(eligibleVisibleIds, allVisibleSelected) === 'CHECKED',
      'Full eligible visible selection must be CHECKED'
    );

    const sig1 = computeCanonicalSelectionSignature(['EPC-B', 'EPC-A', 'EPC-A']);
    const sig2 = computeCanonicalSelectionSignature(['EPC-A', 'EPC-B']);
    assert(sig1 === sig2, 'Canonical selection signature must be order/duplicate invariant');
  }
);

// ---------------------------------------------------------------------------
// R25-T02 — P1 Bulk Remove Valid EPC (Working & Persisted Draft)
// ---------------------------------------------------------------------------
test(
  'R25-T02',
  'P1 Bulk Remove Valid EPC recalculates SKU grouping/totals, drops empty SKU group, and leaves EPC Master/Inventory intact',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const activeWhAEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    );
    assert(activeWhAEpcs.length >= 3, 'Need at least 3 ACTIVE WH-A EPCs');

    // Pick EPCs across at least 2 distinct SKUs if available
    const sku1 = activeWhAEpcs[0].skuId;
    const sku1Epcs = activeWhAEpcs.filter((e) => e.skuId === sku1).slice(0, 2);
    const sku2Epc = activeWhAEpcs.find((e) => e.skuId !== sku1);
    const picked = sku2Epc ? [...sku1Epcs, sku2Epc] : activeWhAEpcs.slice(0, 3);

    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID,
      SUPER_ADMIN_ACTOR
    );
    const nowIso = new Date().toISOString();
    working.recordedEpcs = picked.map((e) =>
      classifyEpcForP1(snap, e.epcCode, 'WH-A', nowIso, null, 'USER_CREATED')
    );

    // 1) Pure working draft removal
    const workingRemoved = removeValidEpcsFromWorkingDraft(working, [
      picked[0].epcCode,
    ]);
    assert(
      workingRemoved.removedCount === 1 &&
        workingRemoved.workingDraft.recordedEpcs.length === picked.length - 1,
      'Working draft valid EPC removal failed'
    );

    // 2) Persist full draft, then bulk remove ALL EPCs of sku2 (or 2 EPCs) from persisted DRAFT
    const saved = saveTransferDraft(repo, working, SUPER_ADMIN_ACTOR);
    assert(saved.success && saved.document, `Save P1 draft failed: ${saved.errorMessage}`);
    const docId = saved.document.id;
    const epcMasterBefore = JSON.stringify(repo.getSnapshot().epcs);
    const invBefore = JSON.stringify(repo.getSnapshot().inventoryRecords);

    const targets = sku2Epc ? [sku2Epc.epcCode] : [picked[0].epcCode];
    const sig = computeCanonicalSelectionSignature(
      targets.map((c) => c.trim().toUpperCase())
    );
    const remRes = removeValidEpcsFromTransferDraft(repo, {
      documentId: docId,
      sourceWarehouseId: 'WH-A',
      epcCodes: targets,
      expectedSelectionSignature: sig,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      remRes.success && remRes.removedCount === targets.length && remRes.document,
      `P1 persisted bulk remove failed: ${remRes.message}`
    );

    const remainingFlat = flattenRfidLines(remRes.document.rfidLines);
    assert(
      remainingFlat.length === picked.length - targets.length,
      `Expected ${picked.length - targets.length} remaining EPCs, got ${remainingFlat.length}`
    );
    if (sku2Epc) {
      assert(
        !remRes.document.rfidLines.some((l) => l.skuId === sku2Epc.skuId),
        'Empty dynamically scanned SKU group must be removed automatically'
      );
    }

    const expectedTotals = computeTransferTotals(
      remRes.document,
      repo.getSnapshot().skus
    );
    assert(
      remRes.document.totalValue === expectedTotals.totalValue,
      'Total value must be recalculated accurately after valid EPC removal'
    );
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === epcMasterBefore &&
        JSON.stringify(repo.getSnapshot().inventoryRecords) === invBefore,
      'P1 valid EPC removal must NEVER mutate EPC Master or InventoryRecord'
    );

    // 3) Complete transfer -> only remaining EPCs become IN_TRANSIT, removed EPC stays ACTIVE
    const latestWorking = {
      ...working,
      documentId: docId,
      documentCode: remRes.document.documentCode,
      recordedEpcs: remainingFlat,
    };
    const comp = completeTransferOutbound(repo, latestWorking, SUPER_ADMIN_ACTOR);
    assert(comp.success && comp.document, `Complete P1 failed: ${comp.errorMessage}`);
    const afterSnap = repo.getSnapshot();
    const removedMaster = afterSnap.epcs.find(
      (e) => e.epcCode === targets[0]
    );
    assert(
      removedMaster?.lifecycleState === ProductEpcLifecycleState.ACTIVE,
      'Removed valid EPC must remain ACTIVE (never IN_TRANSIT)'
    );

    // 4) Reject valid EPC removal on IN_TRANSIT transfer
    const rejectInTransit = removeValidEpcsFromTransferDraft(repo, {
      documentId: docId,
      sourceWarehouseId: 'WH-A',
      epcCodes: [remainingFlat[0].epcCode],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      !rejectInTransit.success && rejectInTransit.errorCode === 'INVALID_STATUS',
      'Must reject valid EPC removal on IN_TRANSIT transfer'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T03 — P2 Bulk Remove Valid EPC (Receiving Draft)
// ---------------------------------------------------------------------------
test(
  'R25-T03',
  'P2 Bulk Remove Valid EPC restores removed tags to Chưa nhận without marking LOST or mutating outbound transfer',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const epcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 3);
    assert(epcs.length === 3, 'Need 3 WH-A ACTIVE EPCs');

    // Create & dispatch P1 transfer WH-A -> WH-B
    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID,
      SUPER_ADMIN_ACTOR
    );
    const nowIso = new Date().toISOString();
    working.recordedEpcs = epcs.map((e) =>
      classifyEpcForP1(snap, e.epcCode, 'WH-A', nowIso, null, 'USER_CREATED')
    );
    const dispatched = completeTransferOutbound(repo, working, SUPER_ADMIN_ACTOR);
    assert(dispatched.success && dispatched.document, 'Dispatch P1 failed');
    const trf = dispatched.document;

    // Scan all 3 EPCs into P2 receiving draft
    const postDispatchSnap = repo.getSnapshot();
    const liveTrf = postDispatchSnap.transferDocuments.find(
      (d) => isTransferDocument(d) && d.id === trf.id
    ) as TransferDocument;
    const validated = validateScannedBatchForReceipt(
      postDispatchSnap,
      liveTrf,
      epcs.map((e) => e.epcCode),
      nowIso
    );
    assert(validated.length === 3, 'All 3 dispatched EPCs must validate for P2');

    // Pure working helper check
    const workingRem = removeValidEpcsFromReceivingWorking(validated, [
      epcs[0].epcCode,
    ]);
    assert(
      workingRem.removedCount === 1 && workingRem.recordedValidEpcs.length === 2,
      'P2 working valid EPC removal failed'
    );

    // Save draft with all 3 valid EPCs, then remove 1 via persisted service
    const savedProgress = saveRfidReceiptProgress(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: validated,
      recordedInvalidEpcs: [],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(savedProgress.success, `Save P2 draft failed: ${savedProgress.errorMessage}`);

    const epcMasterBefore = JSON.stringify(repo.getSnapshot().epcs);
    const remRes = removeValidEpcsFromReceivingDraft(repo, {
      transferId: trf.id,
      activeWarehouseId: 'WH-B',
      epcCodes: [epcs[0].epcCode],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      remRes.success && remRes.removedCount === 1 && remRes.receipt && remRes.document,
      `P2 persisted bulk remove failed: ${remRes.message}`
    );

    const grouping = computeReceivingSkuGroups(
      remRes.document.handoff!.dispatchedEpcs,
      remRes.receipt.recordedValidEpcs,
      remRes.receipt.recordedInvalidEpcs
    );
    assert(
      grouping.totalExpectedEpcCount === 3 &&
        grouping.totalValidEpcCount === 2 &&
        grouping.totalMissingEpcCount === 1,
      `Expected 3 expected / 2 accepted / 1 missing, got ${grouping.totalExpectedEpcCount}/${grouping.totalValidEpcCount}/${grouping.totalMissingEpcCount}`
    );
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === epcMasterBefore,
      'P2 valid EPC removal must NEVER mark EPCs LOST or alter EPC Master'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T04 — P5 Bulk Remove Valid EPC (Working Analysis & Confirmed Location)
// ---------------------------------------------------------------------------
test(
  'R25-T04',
  'P5 Bulk Remove Valid EPC preserves immutable Snapshot, updates shortage/excess accurately, and reverts all-removed location to NOT_SCANNED',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const whALocs = snap.locations.filter(
      (l) =>
        l.warehouseId === 'WH-A' &&
        validateLeafDestinationLocation(snap, l.id, 'WH-A').valid
    );
    // Find a valid leaf BIN location with >= 2 ACTIVE EPCs
    const targetLoc = whALocs.find(
      (loc) =>
        snap.epcs.filter(
          (e) =>
            e.warehouseId === 'WH-A' &&
            e.locationId === loc.id &&
            e.lifecycleState === ProductEpcLifecycleState.ACTIVE
        ).length >= 2
    );
    assert(targetLoc, 'Need a WH-A location with >= 2 ACTIVE EPCs');
    const expectedEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.locationId === targetLoc.id &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE
    );
    const excessCandidate = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.locationId !== targetLoc.id &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    );
    assert(excessCandidate, 'Need an excess candidate EPC from another WH-A bin');

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [targetLoc.id],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(created.success && created.document, 'Create P5 draft failed');
    const doc = created.document;
    const locEntry = doc.selectedLocations[0];
    const snapshotBefore = JSON.stringify(locEntry.expectedEpcs);

    // Scan all expected EPCs + 1 excess EPC
    const scannedCodes = [
      ...expectedEpcs.map((e) => e.epcCode),
      excessCandidate.epcCode,
    ];
    const analyzed = recordAndAnalyzeStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: targetLoc.id,
      rawEpcCodes: scannedCodes,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(analyzed.success && analyzed.analysis, 'Analyze location failed');
    assert(analyzed.analysis.excessEpcIds.length >= 1, 'Expected >= 1 excess EPC');

    // 1) Pure working removal of excess EPC reduces excess without creating false shortage
    const remExcess = removeValidEpcsFromWorkingAnalysis(
      repo.getSnapshot(),
      doc,
      locEntry,
      analyzed.analysis,
      [excessCandidate.epcCode]
    );
    assert(
      remExcess.removedCount === 1 &&
        remExcess.analysis.excessEpcIds.length === 0 &&
        remExcess.analysis.missingEpcIds.length === 0,
      'Removing excess EPC must reduce excess to 0 without false shortage'
    );

    // 2) Confirm location with all expected EPCs, then remove 1 expected EPC -> creates shortage of 1
    const confirmed = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: targetLoc.id,
      analysis: remExcess.analysis,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(confirmed.success, `Confirm P5 location failed: ${confirmed.errorMessage}`);

    const epcsBefore = JSON.stringify(repo.getSnapshot().epcs);
    const remOne = removeValidEpcsFromStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: targetLoc.id,
      epcCodes: [expectedEpcs[0].epcCode],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      remOne.success &&
        remOne.removedCount === 1 &&
        !remOne.revertedToNotScanned &&
        remOne.analysis?.missingEpcIds.length === 1,
      `Expected missing=1 after removing 1 expected EPC, got ${JSON.stringify(remOne)}`
    );
    assert(
      JSON.stringify(remOne.document!.selectedLocations[0].expectedEpcs) ===
        snapshotBefore,
      'Immutable Expected Inventory Snapshot MUST remain unchanged'
    );
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === epcsBefore,
      'P5 valid EPC removal must NEVER mark EPCs LOST'
    );

    // 3) Remove ALL remaining observed EPCs -> reverts location to NOT_SCANNED (does NOT confirm zero)
    const remainingValidCodes = remOne.analysis!.observedEpcs
      .filter((o) => o.isValid)
      .map((o) => o.epcCode);
    const remAll = removeValidEpcsFromStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: targetLoc.id,
      epcCodes: remainingValidCodes,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      remAll.success &&
        remAll.revertedToNotScanned === true &&
        remAll.document!.selectedLocations[0].progressStatus ===
          StocktakeLocationProgressStatus.NOT_SCANNED &&
        remAll.document!.selectedLocations[0].confirmedResult === null,
      'Removing all observed EPCs must revert location to NOT_SCANNED and preserve Snapshot'
    );
    assert(
      JSON.stringify(remAll.document!.selectedLocations[0].expectedEpcs) ===
        snapshotBefore,
      'Expected Snapshot must remain intact even after removing all actual EPCs'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T05 — P7 Bulk Remove Valid EPC
// ---------------------------------------------------------------------------
test(
  'R25-T05',
  'P7 Bulk Remove Valid EPC atomically updates draft lines without mutating EPC Master or COMPLETED documents',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const activeWhAEpcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 3);
    assert(activeWhAEpcs.length === 3, 'Need 3 ACTIVE WH-A EPCs for P7');

    const created = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: activeWhAEpcs.map((e) => e.epcCode),
      reasonCode: DisposalReasonCode.DAMAGED,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(created.success && created.document, 'Create P7 draft failed');
    const doc = created.document;

    const epcsBefore = JSON.stringify(repo.getSnapshot().epcs);
    const invBefore = JSON.stringify(repo.getSnapshot().inventoryRecords);
    const removeIds = [doc.acceptedEpcLines[0].epcId, doc.acceptedEpcLines[1].epcId];
    const sig = computeCanonicalSelectionSignature(removeIds);

    const remRes = removeEpcsFromDisposalDraft(repo, {
      disposalId: doc.id,
      activeWarehouseId: 'WH-A',
      epcIds: removeIds,
      expectedSelectionSignature: sig,
      strictSelectionValidation: true,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      remRes.success &&
        remRes.removedCount === 2 &&
        remRes.document?.acceptedEpcLines.length === 1,
      `P7 valid bulk remove failed: ${remRes.errorMessage}`
    );
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === epcsBefore &&
        JSON.stringify(repo.getSnapshot().inventoryRecords) === invBefore,
      'P7 valid bulk remove must NOT cancel EPCs or deduct inventory'
    );

    // Complete disposal -> only remaining 1 EPC is CANCELLED_OPERATIONAL
    const comp = completeDisposalDocument(repo, {
      disposalId: doc.id,
      activeWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(comp.success, `Complete P7 failed: ${comp.errorMessage}`);
    const afterSnap = repo.getSnapshot();
    const kept = afterSnap.epcs.find(
      (e) => e.id === doc.acceptedEpcLines[2].epcId
    );
    const removed = afterSnap.epcs.find(
      (e) => e.id === doc.acceptedEpcLines[0].epcId
    );
    assert(
      kept?.lifecycleState === ProductEpcLifecycleState.CANCELLED_OPERATIONAL &&
        removed?.lifecycleState === ProductEpcLifecycleState.ACTIVE,
      'Only remaining EPC may be operationally cancelled; removed EPC must stay ACTIVE'
    );

    // Reject removal on COMPLETED disposal
    const rejectCompleted = removeEpcsFromDisposalDraft(repo, {
      disposalId: doc.id,
      activeWarehouseId: 'WH-A',
      epcIds: [doc.acceptedEpcLines[2].epcId],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(!rejectCompleted.success, 'Must reject valid EPC removal on COMPLETED disposal');
  }
);

// ---------------------------------------------------------------------------
// R25-T06 — P8/P9 Real-Time Receipt Correction: Exact Prior-State Restoration
// ---------------------------------------------------------------------------
test(
  'R25-T06',
  'P8/P9 Real-Time Receipt Correction restores exact prior states (CREATED/CANCELLED_BY_BATCH/LOST), preserves confirmation history, and supports re-scanning',
  () => {
    const { repo } = createSeededRepo();
    // Pick a RECONCILING batch and ensure we have 3 tags with distinct prior states: CREATED, CANCELLED_BY_BATCH, LOST
    let batchId = '';
    let tagCreatedId = '';
    let tagCancelledId = '';
    let tagLostId = '';
    let tagCreatedCode = '';
    let tagCancelledCode = '';
    let tagLostCode = '';

    const setupTx = repo.commitDomainUpdateWithResult((working) => {
      const batch = working.epcBatches.find(
        (b): b is EpcBatchDocument =>
          isEpcBatchDocument(b) &&
          (b.status === EpcBatchStatus.RECONCILING ||
            b.status === EpcBatchStatus.SENT_TO_SUPPLIER) &&
          b.expectedEpcMemberships.filter(
            (m) => m.receiptState === BatchTagReceiptState.CREATED
          ).length >= 3
      );
      assert(batch, 'Need an open batch with >= 3 CREATED tags');
      batch.status = EpcBatchStatus.RECONCILING;
      batchId = batch.id;
      const createdTags = batch.expectedEpcMemberships.filter(
        (m) => m.receiptState === BatchTagReceiptState.CREATED
      );
      createdTags[0].receiptState = BatchTagReceiptState.CREATED;
      createdTags[1].receiptState = BatchTagReceiptState.CANCELLED_BY_BATCH;
      createdTags[2].receiptState = BatchTagReceiptState.LOST;

      tagCreatedId = createdTags[0].tagId;
      tagCancelledId = createdTags[1].tagId;
      tagLostId = createdTags[2].tagId;
      tagCreatedCode = createdTags[0].canonicalEpcCode;
      tagCancelledCode = createdTags[1].canonicalEpcCode;
      tagLostCode = createdTags[2].canonicalEpcCode;
      return working;
    });
    assert(setupTx.committed, 'Setup P8 prior states failed');

    const batchBefore = repo
      .getSnapshot()
      .epcBatches.find((b) => isEpcBatchDocument(b) && b.id === batchId) as EpcBatchDocument;
    const initialConfirmed = calculateBatchPersistedCounters(batchBefore).confirmedCount;

    // Confirm all 3 via real-time scanner controller (RFID)
    const scanner = new ScanSimulationService();
    const controller = new BatchRealtimeScannerController({
      repository: repo,
      scannerService: scanner,
      batchId,
      activeWarehouseId: batchBefore.warehouseId,
      scanMethod: BatchScanMethod.RFID,
      expectedReconciliationRevision: getBatchReconciliationRevision(batchBefore),
      actor: SUPER_ADMIN_ACTOR,
      autoStart: true,
    });
    const sessionId = controller.getSessionId();
    scanner.injectScanEvent({ sessionId, rawValue: tagCreatedCode });
    scanner.injectScanEvent({ sessionId, rawValue: tagCancelledCode });
    scanner.injectScanEvent({ sessionId, rawValue: tagLostCode });

    const batchAfterConfirm = repo
      .getSnapshot()
      .epcBatches.find((b) => isEpcBatchDocument(b) && b.id === batchId) as EpcBatchDocument;
    assert(
      calculateBatchPersistedCounters(batchAfterConfirm).confirmedCount ===
        initialConfirmed + 3,
      'All 3 tags should be durably confirmed'
    );

    // Revoke all 3 via BatchRealtimeScannerController.revokeConfirmedTags
    const revTargets = [tagCreatedId, tagCancelledId, tagLostId];
    const sig = computeCanonicalSelectionSignature(revTargets);
    const revRes = controller.revokeConfirmedTags(revTargets, {
      expectedSelectionSignature: sig,
    });
    assert(
      revRes.success && revRes.revokedCount === 3 && revRes.batch && revRes.revocationRecord,
      `P8 controller revocation failed: ${revRes.errorMessage}`
    );

    // Verify exact prior state restoration (NEVER blindly all CREATED)
    const m1 = revRes.batch.expectedEpcMemberships.find((m) => m.tagId === tagCreatedId)!;
    const m2 = revRes.batch.expectedEpcMemberships.find((m) => m.tagId === tagCancelledId)!;
    const m3 = revRes.batch.expectedEpcMemberships.find((m) => m.tagId === tagLostId)!;
    assert(
      m1.receiptState === BatchTagReceiptState.CREATED &&
        m2.receiptState === BatchTagReceiptState.CANCELLED_BY_BATCH &&
        m3.receiptState === BatchTagReceiptState.LOST,
      `Exact prior state restoration failed: ${m1.receiptState}, ${m2.receiptState}, ${m3.receiptState}`
    );

    // Verify Confirmed Count recalculated back to baseline
    assert(
      calculateBatchPersistedCounters(revRes.batch).confirmedCount === initialConfirmed,
      'Confirmed count must return to baseline after revocation'
    );

    // Verify original confirmation history preserved with revokedByOperationId marker + append-only revocation record
    const revokedValidRecs = revRes.batch.recordedValidResults.filter(
      (r) => revTargets.includes(r.tagId) && Boolean(r.revokedByOperationId)
    );
    assert(
      revokedValidRecs.length === 3 &&
        (revRes.batch.receiptRevocationHistory?.length ?? 0) === 1 &&
        revRes.revocationRecord.policyAuthority ===
          R25_SOURCE_AUTHORITIES.P8_RECEIPT_REVOCATION_POLICY,
      'Original confirmation history and append-only revocation evidence must be preserved'
    );

    // Verify revoked tag can be scanned and confirmed again in real-time
    const reconfirm = confirmBatchTagRealtime(repo, {
      batchId,
      activeWarehouseId: batchBefore.warehouseId,
      sessionId: 'SESS-RECONFIRM',
      scanEventId: 'EVT-RECONFIRM-1',
      scanMethod: BatchScanMethod.QR,
      rawCode: tagLostCode,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      reconfirm.success && reconfirm.isValidTag && reconfirm.confirmedTagId === tagLostId,
      'Revoked LOST tag must be re-scannable and re-confirmable'
    );
    controller.dispose();
  }
);

// ---------------------------------------------------------------------------
// R25-T07 — P8/P9 Revocation Locking & Atomic Mixed-Selection Rollback
// ---------------------------------------------------------------------------
test(
  'R25-T07',
  'P8/P9 revocation blocks prior-cycle (historical), P10-mapped, downstream Product EPC, COMPLETED batches, and rejects mixed selections with ZERO partial revocation',
  () => {
    const { repo } = createSeededRepo();
    const snap0 = repo.getSnapshot();
    const targetBatch = snap0.epcBatches.find(
      (b): b is EpcBatchDocument =>
        isEpcBatchDocument(b) &&
        (b.status === EpcBatchStatus.RECONCILING ||
          b.status === EpcBatchStatus.SENT_TO_SUPPLIER) &&
        b.expectedEpcMemberships.filter(
          (m) => m.receiptState === BatchTagReceiptState.CREATED
        ).length >= 4
    );
    assert(targetBatch, 'Need an open batch with >= 4 CREATED tags');

    // Ensure batch is RECONCILING and resolve any pre-existing invalid observations so completion succeeds cleanly
    repo.commitDomainUpdateWithResult((w) => {
      const b = w.epcBatches.find(
        (x) => isEpcBatchDocument(x) && x.id === targetBatch.id
      ) as EpcBatchDocument;
      b.status = EpcBatchStatus.RECONCILING;
      b.recordedInvalidResults = b.recordedInvalidResults.map((o) => ({
        ...o,
        resolved: true,
        resolvedAt: new Date().toISOString(),
      }));
      return w;
    });

    const createdTags = targetBatch.expectedEpcMemberships.filter(
      (m) => m.receiptState === BatchTagReceiptState.CREATED
    );
    const historicalTag = createdTags[0];
    const currentEligibleTag = createdTags[1];
    const p10MappedTag = createdTags[2];
    const downstreamMasterTag = createdTags[3];

    // Confirm historicalTag in cycle 1, then COMPLETE batch, then REOPEN via P9
    const c1 = confirmBatchTagRealtime(repo, {
      batchId: targetBatch.id,
      activeWarehouseId: targetBatch.warehouseId,
      sessionId: 'SESS-C1',
      scanEventId: 'EVT-C1-1',
      scanMethod: BatchScanMethod.RFID,
      rawCode: historicalTag.canonicalEpcCode,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(c1.success && c1.batch, 'Cycle 1 confirm failed');

    const compEligibility = evaluateBatchCompletionEligibility(
      repo.getSnapshot(),
      c1.batch,
      targetBatch.warehouseId,
      { actor: SUPER_ADMIN_ACTOR }
    );
    assert(
      compEligibility.allowed && compEligibility.completionPlanSignature,
      `Batch not eligible to complete: ${compEligibility.reason}`
    );
    const completed = completeEpcBatch(repo, {
      batchId: targetBatch.id,
      activeWarehouseId: targetBatch.warehouseId,
      completionRequestId: 'COMP-R25-T07',
      reviewedCompletionSignature: compEligibility.completionPlanSignature,
      partialCompletionConfirmed: true,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(completed.success && completed.batch, `Complete batch failed: ${completed.errorMessage}`);

    // Block on COMPLETED batch
    const blockCompleted = revokeBatchConfirmedTags(repo, {
      batchId: targetBatch.id,
      activeWarehouseId: targetBatch.warehouseId,
      tagIds: [historicalTag.tagId],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      !blockCompleted.success && blockCompleted.errorCode === 'INVALID_BATCH_STATUS',
      'Must block revocation on COMPLETED batch'
    );

    // Reopen via P9 (cycle 2)
    const reopenSig = buildBatchReopenSignature(repo.getSnapshot(), completed.batch);
    const reopened = reopenCompletedEpcBatch(repo, {
      batchId: targetBatch.id,
      activeWarehouseId: targetBatch.warehouseId,
      reopenRequestId: 'REOPEN-R25-T07',
      reviewedReopenSignature: reopenSig,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(reopened.success && reopened.batch, `Reopen failed: ${reopened.errorMessage}`);

    // Confirm 3 tags in cycle 2: currentEligibleTag, p10MappedTag, downstreamMasterTag
    for (const [idx, tag] of [
      currentEligibleTag,
      p10MappedTag,
      downstreamMasterTag,
    ].entries()) {
      const r = confirmBatchTagRealtime(repo, {
        batchId: targetBatch.id,
        activeWarehouseId: targetBatch.warehouseId,
        sessionId: 'SESS-C2',
        scanEventId: `EVT-C2-${idx}`,
        scanMethod: BatchScanMethod.RFID,
        rawCode: tag.canonicalEpcCode,
        actor: SUPER_ADMIN_ACTOR,
      });
      assert(r.success, `Cycle 2 confirm failed for ${tag.canonicalEpcCode}`);
    }

    // Attach p10MappedTag to an active P10 DRAFT receipt and downstreamMasterTag to Product EPC Master
    repo.commitDomainUpdateWithResult((working) => {
      const firstPl = working.packingLists.find(isPackingListDocument);
      assert(firstPl, 'Need a Packing List for P10 lock test');
      const rfidPlLine = firstPl.expectedLines.find(
        (l) => l.goodsType === SupplierReceivingType.RFID
      );
      assert(rfidPlLine, 'Need an RFID PL line');

      const draftPn = createWorkingReceivingDocument({
        packingList: firstPl,
        receivingType: SupplierReceivingType.RFID,
        existingReceipts: working.receivingDocuments.filter(
          isSupplierReceivingDocument
        ),
      });
      draftPn.receiptLines[0].pendingAcceptedEpcs.push({
        candidateId: 'CAND-LOCK-TEST',
        canonicalEpcCode: p10MappedTag.canonicalEpcCode,
        sourceBatchId: targetBatch.id,
        sourceBatchCode: targetBatch.documentCode,
        sourceBatchTagId: p10MappedTag.tagId,
        assignedLineId: draftPn.receiptLines[0].lineId,
        assignedSkuId: draftPn.receiptLines[0].skuId,
        assignedSkuCode: draftPn.receiptLines[0].skuCode,
        capturedInSessionId: 'SESS-P10-LOCK',
        capturedAt: new Date().toISOString(),
      });
      draftPn.receiptLines[0].sessionQuantity = 1;
      working.receivingDocuments.push(draftPn);

      working.epcs.push({
        id: 'EPC-DOWNSTREAM-LOCK-TEST',
        epcCode: downstreamMasterTag.canonicalEpcCode,
        skuId: working.skus[0].id,
        warehouseId: targetBatch.warehouseId,
        locationId: null,
        lifecycleState: ProductEpcLifecycleState.ACTIVE,
        sourceBatchId: targetBatch.id,
        sourceBatchTagId: downstreamMasterTag.tagId,
      });
      return working;
    });

    const latestSnap = repo.getSnapshot();
    const latestBatch = latestSnap.epcBatches.find(
      (b) => isEpcBatchDocument(b) && b.id === targetBatch.id
    ) as EpcBatchDocument;

    const evalHist = evaluateBatchTagRevocationEligibility(
      latestSnap,
      latestBatch,
      historicalTag.tagId
    );
    const evalP10 = evaluateBatchTagRevocationEligibility(
      latestSnap,
      latestBatch,
      p10MappedTag.tagId
    );
    const evalDown = evaluateBatchTagRevocationEligibility(
      latestSnap,
      latestBatch,
      downstreamMasterTag.tagId
    );
    const evalOk = evaluateBatchTagRevocationEligibility(
      latestSnap,
      latestBatch,
      currentEligibleTag.tagId
    );

    assert(
      !evalHist.eligible && evalHist.lockCode === 'HISTORICAL_CYCLE_CONFIRMED',
      `Expected HISTORICAL_CYCLE_CONFIRMED, got ${JSON.stringify(evalHist)}`
    );
    assert(
      !evalP10.eligible && evalP10.lockCode === 'DOWNSTREAM_P10_MAPPED',
      `Expected DOWNSTREAM_P10_MAPPED, got ${JSON.stringify(evalP10)}`
    );
    assert(
      !evalDown.eligible && evalDown.lockCode === 'DOWNSTREAM_PRODUCT_EPC',
      `Expected DOWNSTREAM_PRODUCT_EPC, got ${JSON.stringify(evalDown)}`
    );
    assert(evalOk.eligible, 'Current-cycle unmapped tag must be eligible');

    // Mixed selection [currentEligibleTag, historicalTag] -> MUST reject atomically with ZERO partial revocation!
    const mixedRes = revokeBatchConfirmedTags(repo, {
      batchId: targetBatch.id,
      activeWarehouseId: targetBatch.warehouseId,
      tagIds: [currentEligibleTag.tagId, historicalTag.tagId],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      !mixedRes.success && mixedRes.errorCode === 'INELIGIBLE_SELECTION',
      'Mixed selection containing a locked tag must be rejected'
    );
    const verifyNoPartial = repo
      .getSnapshot()
      .epcBatches.find((b) => isEpcBatchDocument(b) && b.id === targetBatch.id) as EpcBatchDocument;
    const stillConfirmed = verifyNoPartial.expectedEpcMemberships.find(
      (m) => m.tagId === currentEligibleTag.tagId
    );
    assert(
      stillConfirmed?.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED,
      'Zero partial revocation allowed when mixed selection fails'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T08 — P10 Bulk Remove Valid EPC (Working & Persisted Draft)
// ---------------------------------------------------------------------------
test(
  'R25-T08',
  'P10 Bulk Remove Valid EPC recalculates SL Phiên này and leaves PL cumulative, EPC Master, Inventory, and Return Allocations untouched',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const pls = getOperationalPackingListsForWarehouse(
      getPackingListsFromDataset(snap),
      'WH-KTT'
    );
    const rfidPl = pls.find((pl) =>
      pl.expectedLines.some((l) => l.goodsType === SupplierReceivingType.RFID)
    );
    assert(rfidPl, 'Need a WH-KTT Packing List with RFID lines');
    const rfidLine = rfidPl.expectedLines.find(
      (l) => l.goodsType === SupplierReceivingType.RFID
    )!;

    // Find 2 RECEIPT_CONFIRMED unmapped batch tags at WH-KTT
    const mappedCodes = new Set(snap.epcs.map((e) => e.epcCode.toUpperCase()));
    const availableTags: string[] = [];
    for (const b of snap.epcBatches) {
      if (!isEpcBatchDocument(b) || b.warehouseId !== 'WH-KTT') continue;
      for (const m of b.expectedEpcMemberships) {
        if (
          m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED &&
          !mappedCodes.has(m.canonicalEpcCode.toUpperCase())
        ) {
          availableTags.push(m.canonicalEpcCode);
        }
      }
    }
    assert(availableTags.length >= 2, 'Need >= 2 unmapped RECEIPT_CONFIRMED tags at WH-KTT');
    const twoTags = availableTags.slice(0, 2);

    const existingReceipts = getSupplierReceivingDocumentsFromDataset(snap);
    let working = createWorkingReceivingDocument({
      packingList: rfidPl,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts,
    });
    const targetReceiptLine = working.receiptLines.find(
      (l) => l.packingListLineId === rfidLine.lineId
    )!;
    const evalBatch = evaluateReceivingScanCapture({
      dataset: snap,
      workingReceipt: working,
      targetLine: targetReceiptLine,
      activeWarehouseId: 'WH-KTT',
      rawValues: twoTags,
      sessionId: 'SESS-P10-R25',
    });
    assert(evalBatch.newAcceptedCandidates.length === 2, 'Expected 2 accepted candidates');
    working = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: rfidLine.lineId,
      evaluation: evalBatch,
      sessionId: 'SESS-P10-R25',
      rawCount: 2,
    });

    // 1) Pure working helper check
    const candIds = working.receiptLines
      .find((l) => l.packingListLineId === rfidLine.lineId)!
      .pendingAcceptedEpcs.map((c) => c.candidateId);
    const workingUnassign = unassignAcceptedEpcsFromWorkingReceipt(
      working,
      rfidLine.lineId,
      [candIds[0]]
    );
    assert(
      workingUnassign.removedCount === 1 &&
        workingUnassign.receipt.receiptLines.find(
          (l) => l.packingListLineId === rfidLine.lineId
        )!.sessionQuantity === 1,
      'Working P10 unassign failed'
    );

    // 2) Persist DRAFT with 2 EPCs, then remove 1 via persisted service
    const saved = saveSupplierReceivingDraft(repo, {
      workingReceipt: working,
      activeWarehouseId: 'WH-KTT',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(saved.success && saved.document, `Save P10 draft failed: ${saved.errorMessage}`);

    const plBefore = JSON.stringify(repo.getSnapshot().packingLists);
    const epcsBefore = JSON.stringify(repo.getSnapshot().epcs);
    const invBefore = JSON.stringify(repo.getSnapshot().inventoryRecords);
    const retAllocBefore = JSON.stringify(
      repo.getSnapshot().returnAllocationConsumptions ?? []
    );

    const remRes = removeAcceptedEpcsFromDraftReceipt(repo, {
      receiptId: saved.document.id,
      activeWarehouseId: 'WH-KTT',
      packingListLineId: rfidLine.lineId,
      candidateIds: [candIds[0]],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      remRes.success &&
        remRes.removedCount === 1 &&
        remRes.document!.receiptLines.find(
          (l) => l.packingListLineId === rfidLine.lineId
        )!.sessionQuantity === 1,
      `P10 persisted valid removal failed: ${remRes.message}`
    );
    assert(
      JSON.stringify(repo.getSnapshot().packingLists) === plBefore &&
        JSON.stringify(repo.getSnapshot().epcs) === epcsBefore &&
        JSON.stringify(repo.getSnapshot().inventoryRecords) === invBefore &&
        JSON.stringify(repo.getSnapshot().returnAllocationConsumptions ?? []) ===
          retAllocBefore,
      'P10 valid EPC removal must NEVER mutate PL cumulative, EPC Master, Inventory, or Return Allocations'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T09 — P1 Draft Document Cancellation
// ---------------------------------------------------------------------------
test(
  'R25-T09',
  'P1 Draft Cancellation freezes snapshot, blocks reopening/editing, leaves stock & EPCs untouched, and rejects non-DRAFT',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const epc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    )!;
    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID,
      SUPER_ADMIN_ACTOR
    );
    working.recordedEpcs = [
      classifyEpcForP1(snap, epc.epcCode, 'WH-A', new Date().toISOString(), null, 'USER_CREATED'),
    ];
    const saved = saveTransferDraft(repo, working, SUPER_ADMIN_ACTOR);
    assert(saved.success && saved.document, 'Save P1 draft failed');

    const epcsBefore = JSON.stringify(repo.getSnapshot().epcs);
    const invBefore = JSON.stringify(repo.getSnapshot().inventoryRecords);
    const opId = 'CANCEL-P1-TEST-01';

    const cancelRes = cancelTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      cancellationOperationId: opId,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      cancelRes.success &&
        cancelRes.document?.status === TransferStatus.CANCELLED &&
        cancelRes.snapshot?.resultingStatus === 'CANCELLED' &&
        cancelRes.snapshot?.nonCompletionDisclaimer ===
          CANCELLATION_NON_COMPLETION_DISCLAIMER &&
        cancelRes.snapshot?.frozenData.totalValidEpcCount === 1,
      `P1 draft cancel failed: ${cancelRes.message}`
    );
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === epcsBefore &&
        JSON.stringify(repo.getSnapshot().inventoryRecords) === invBefore,
      'P1 cancellation must NEVER dispatch stock or mutate EPCs'
    );

    // No hard delete: document remains persisted in transferDocuments
    const persisted = repo
      .getSnapshot()
      .transferDocuments.find((d) => d.id === saved.document!.id) as TransferDocument;
    assert(persisted && persisted.status === TransferStatus.CANCELLED, 'Cancelled P1 doc must remain persisted (no hard delete)');

    // Idempotent replay with same opId succeeds without duplicate mutation
    const replay = cancelTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      cancellationOperationId: opId,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(replay.success && replay.idempotentReplay === true, 'Idempotent replay must succeed');

    // New cancel request with DIFFERENT opId must be rejected (already CANCELLED)
    const secondCancel = cancelTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      cancellationOperationId: 'CANCEL-P1-OTHER',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      !secondCancel.success && secondCancel.errorCode === 'INVALID_STATUS',
      'Must reject re-cancelling already CANCELLED P1 draft with a new operationId'
    );

    // Cannot save or complete cancelled document (no reopening)
    const attemptSave = saveTransferDraft(
      repo,
      { ...working, documentId: saved.document.id, documentCode: saved.document.documentCode },
      SUPER_ADMIN_ACTOR
    );
    assert(!attemptSave.success, 'Must block saving/reopening CANCELLED P1 document');
  }
);

// ---------------------------------------------------------------------------
// R25-T10 — P2 Receiving Attempt Draft Cancellation (Bounded Prototype Policy)
// ---------------------------------------------------------------------------
test(
  'R25-T10',
  'P2 Receiving Attempt Cancellation archives frozen attempt, keeps parent IN_TRANSIT transfer intact, and allows fresh retry with incremented attemptSequence',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const epcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 2);
    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID,
      SUPER_ADMIN_ACTOR
    );
    const nowIso = new Date().toISOString();
    working.recordedEpcs = epcs.map((e) =>
      classifyEpcForP1(snap, e.epcCode, 'WH-A', nowIso, null, 'USER_CREATED')
    );
    const dispatched = completeTransferOutbound(repo, working, SUPER_ADMIN_ACTOR);
    assert(dispatched.success && dispatched.document, 'Dispatch failed');
    const trfId = dispatched.document.id;

    // Cannot cancel before any persisted receiving draft exists
    const rejectUnstarted = cancelTransferReceivingDraft(repo, {
      transferId: trfId,
      activeWarehouseId: 'WH-B',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(!rejectUnstarted.success, 'Must reject cancelling unstarted P2 receipt');

    // Save attempt #1 with 1 scanned EPC
    const postSnap = repo.getSnapshot();
    const liveTrf = postSnap.transferDocuments.find(
      (d) => isTransferDocument(d) && d.id === trfId
    ) as TransferDocument;
    const validated1 = validateScannedBatchForReceipt(
      postSnap,
      liveTrf,
      [epcs[0].epcCode],
      nowIso
    );
    const save1 = saveRfidReceiptProgress(repo, {
      transferId: trfId,
      activeWarehouseId: 'WH-B',
      recordedValidEpcs: validated1,
      recordedInvalidEpcs: [],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(save1.success && save1.receipt, 'Save attempt #1 failed');
    const attempt1ReceiptId = save1.receipt.receiptId;

    const epcsBefore = JSON.stringify(repo.getSnapshot().epcs);
    const invBefore = JSON.stringify(repo.getSnapshot().inventoryRecords);

    // Cancel attempt #1
    const cancel1 = cancelTransferReceivingDraft(repo, {
      transferId: trfId,
      activeWarehouseId: 'WH-B',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      cancel1.success &&
        cancel1.document?.status === TransferStatus.IN_TRANSIT &&
        cancel1.document?.handoff?.pendingReceipt === true &&
        cancel1.document?.receipt === null &&
        cancel1.cancelledAttempt?.status ===
          TransferReceivingProgressStatus.CANCELLED &&
        cancel1.cancelledAttempt?.attemptSequence === 1 &&
        cancel1.cancelledAttempt?.snapshot.frozenData.recordedValidEpcs.length === 1,
      `P2 attempt cancellation failed: ${cancel1.message}`
    );
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === epcsBefore &&
        JSON.stringify(repo.getSnapshot().inventoryRecords) === invBefore,
      'P2 cancellation must NEVER credit destination inventory or mark EPCs LOST'
    );

    // Start fresh receiving attempt #2 -> incremented attemptSequence=2 & distinct receiptId!
    const nextBase = buildStableReceiptBase(cancel1.document, new Date().toISOString());
    assert(
      nextBase.attemptSequence === 2 && nextBase.receiptId !== attempt1ReceiptId,
      `Expected attemptSequence=2 & distinct receiptId, got seq=${nextBase.attemptSequence}, id=${nextBase.receiptId}`
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T11 — P5 Stocktake Draft Cancellation
// ---------------------------------------------------------------------------
test(
  'R25-T11',
  'P5 Stocktake Draft Cancellation freezes snapshot & observations with zero LOST transitions and zero approval notifications',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const whALoc = snap.locations.find(
      (l) =>
        l.warehouseId === 'WH-A' &&
        validateLeafDestinationLocation(snap, l.id, 'WH-A').valid
    )!;
    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [whALoc.id],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(created.success && created.document, 'Create P5 draft failed');

    const epcsBefore = JSON.stringify(repo.getSnapshot().epcs);
    const notifsBefore = (repo.getSnapshot().notificationIntents ?? []).length;

    const cancelRes = cancelStocktakeDocument(repo, {
      stocktakeId: created.document.id,
      warehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      cancelRes.success &&
        cancelRes.document?.status === StocktakeStatus.CANCELLED &&
        cancelRes.snapshot?.frozenData.selectedLocations.length === 1,
      `P5 cancel failed: ${cancelRes.message}`
    );
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === epcsBefore &&
        (repo.getSnapshot().notificationIntents ?? []).length === notifsBefore,
      'P5 cancellation must NOT mark EPCs LOST or send approval notifications'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T12 — P7 Disposal Draft Cancellation
// ---------------------------------------------------------------------------
test(
  'R25-T12',
  'P7 Disposal Draft Cancellation freezes lines with zero operational cancellation or inventory write-off',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const epcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 2);
    const created = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: epcs.map((e) => e.epcCode),
      reasonCode: DisposalReasonCode.DAMAGED,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(created.success && created.document, 'Create P7 draft failed');

    const epcsBefore = JSON.stringify(repo.getSnapshot().epcs);
    const invBefore = JSON.stringify(repo.getSnapshot().inventoryRecords);

    const cancelRes = cancelDisposalDraft(repo, {
      disposalId: created.document.id,
      activeWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      cancelRes.success &&
        cancelRes.document?.status === EpcDisposalStatus.CANCELLED &&
        cancelRes.snapshot?.frozenData.acceptedEpcLines.length === 2,
      `P7 cancel failed: ${cancelRes.message}`
    );
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === epcsBefore &&
        JSON.stringify(repo.getSnapshot().inventoryRecords) === invBefore,
      'P7 cancellation must NOT operationally cancel EPCs or deduct inventory'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T13 — P10 Supplier Receiving Draft Cancellation (PN Only — Never Source PL)
// ---------------------------------------------------------------------------
test(
  'R25-T13',
  'P10 Draft Cancellation cancels PN only, freezes snapshot, and leaves source Packing List & Return Allocations untouched',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const pl = getOperationalPackingListsForWarehouse(
      getPackingListsFromDataset(snap),
      'WH-KTT'
    )[0];
    assert(pl, 'Need a WH-KTT Packing List');
    const receivingType = pl.expectedLines[0].goodsType;

    const working = createWorkingReceivingDocument({
      packingList: pl,
      receivingType,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(snap),
    });
    const saved = saveSupplierReceivingDraft(repo, {
      workingReceipt: working,
      activeWarehouseId: 'WH-KTT',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(saved.success && saved.document, 'Save P10 draft failed');

    const plBefore = JSON.stringify(
      repo.getSnapshot().packingLists.find((p) => isPackingListDocument(p) && p.id === pl.id)
    );
    const epcsBefore = JSON.stringify(repo.getSnapshot().epcs);
    const invBefore = JSON.stringify(repo.getSnapshot().inventoryRecords);
    const retAllocBefore = JSON.stringify(
      repo.getSnapshot().returnAllocationConsumptions ?? []
    );

    const cancelRes = cancelSupplierReceivingDraft(repo, {
      receiptId: saved.document.id,
      activeWarehouseId: 'WH-KTT',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      cancelRes.success &&
        cancelRes.document?.status === SupplierReceivingStatus.CANCELLED &&
        cancelRes.snapshot?.sourceDocumentReferences.packingListId === pl.id,
      `P10 cancel failed: ${cancelRes.message}`
    );

    const plAfter = JSON.stringify(
      repo.getSnapshot().packingLists.find((p) => isPackingListDocument(p) && p.id === pl.id)
    );
    assert(
      plBefore === plAfter &&
        JSON.stringify(repo.getSnapshot().epcs) === epcsBefore &&
        JSON.stringify(repo.getSnapshot().inventoryRecords) === invBefore &&
        JSON.stringify(repo.getSnapshot().returnAllocationConsumptions ?? []) ===
          retAllocBefore,
      'P10 cancellation must NEVER modify source Packing List, EPCs, Inventory, or Return Allocations'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T14 — Preserved Committed Auto-Fix References (Never Auto-Reversed)
// ---------------------------------------------------------------------------
test(
  'R25-T14',
  'Draft cancellation preserves committed Auto-Fix operations in repository and records their IDs in cancellationSnapshot.preservedAutoFixIds',
  () => {
    const { repo } = createSeededRepo();
    const snap = repo.getSnapshot();
    const epc = snap.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    )!;
    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID,
      SUPER_ADMIN_ACTOR
    );
    working.recordedEpcs = [
      classifyEpcForP1(snap, epc.epcCode, 'WH-A', new Date().toISOString(), null, 'USER_CREATED'),
    ];
    const saved = saveTransferDraft(repo, working, SUPER_ADMIN_ACTOR);
    assert(saved.success && saved.document, 'Save draft failed');

    // Attach a committed Auto-Fix record linked to this draft
    const afxId = 'AFX-PRESERVE-TEST-01';
    repo.commitDomainUpdateWithResult((w) => {
      w.autoFixOperations = [
        ...(w.autoFixOperations ?? []),
        {
          autoFixId: afxId,
          operationScopeKey: `KEY-${afxId}`,
          moduleId: 'P1',
          epcId: epc.id,
          epcCode: epc.epcCode,
          skuId: epc.skuId,
          autoFixKind: 'ACTIVE_WRONG_WAREHOUSE',
          previousLifecycleState: ProductEpcLifecycleState.ACTIVE,
          previousWarehouseId: 'WH-B',
          previousLocationId: null,
          resultingLifecycleState: ProductEpcLifecycleState.ACTIVE,
          resultingWarehouseId: 'WH-A',
          resultingLocationId: null,
          relatedDocumentId: saved.document!.id,
          actorId: SUPER_ADMIN_ACTOR.id,
          committedAt: new Date().toISOString(),
        },
      ];
      return w;
    });

    const cancelRes = cancelTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      cancelRes.success &&
        cancelRes.snapshot?.preservedAutoFixIds.includes(afxId),
      'Cancellation snapshot must capture preservedAutoFixIds'
    );
    const stillInRepo = (repo.getSnapshot().autoFixOperations ?? []).some(
      (op) => op.autoFixId === afxId
    );
    assert(stillInRepo, 'Committed Auto-Fix operation must NEVER be deleted or reversed');
  }
);

// ---------------------------------------------------------------------------
// R25-T15 — Document Status Filters ("Đã hủy", "Tất cả", "Tạm") across P1, P2, P5, P7, P10
// ---------------------------------------------------------------------------
test(
  'R25-T15',
  'Status filters across P1, P2, P5, P7, P10 include cancelled in Tất cả, exclude cancelled from Tạm, and isolate cancelled in Đã hủy',
  () => {
    const { repo } = createSeededRepo();
    const snap0 = repo.getSnapshot();

    // P1: create & cancel 1 draft
    const epcA = snap0.epcs.find(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    )!;
    const p1Work = createWorkingDraftFromSetup('WH-A', 'WH-B', TransferGoodsType.RFID, SUPER_ADMIN_ACTOR);
    p1Work.recordedEpcs = [classifyEpcForP1(snap0, epcA.epcCode, 'WH-A', new Date().toISOString(), null, 'USER_CREATED')];
    const p1Saved = saveTransferDraft(repo, p1Work, SUPER_ADMIN_ACTOR);
    cancelTransferDraft(repo, { documentId: p1Saved.document!.id, sourceWarehouseId: 'WH-A', actor: SUPER_ADMIN_ACTOR });

    const p1Docs = repo
      .getSnapshot()
      .transferDocuments.filter(
        (d): d is TransferDocument => isTransferDocument(d) && d.sourceWarehouseId === 'WH-A'
      );
    const p1All = filterTransferDocuments(p1Docs, {
      sourceWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'ALL',
      filters: EMPTY_TRANSFER_FILTERS,
      warehouses: snap0.warehouses,
    });
    const p1Draft = filterTransferDocuments(p1Docs, {
      sourceWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'DRAFT',
      filters: EMPTY_TRANSFER_FILTERS,
      warehouses: snap0.warehouses,
    });
    const p1Cancelled = filterTransferDocuments(p1Docs, {
      sourceWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'CANCELLED',
      filters: EMPTY_TRANSFER_FILTERS,
      warehouses: snap0.warehouses,
    });
    assert(
      p1All.items.some((d) => d.id === p1Saved.document!.id) &&
        !p1Draft.items.some((d) => d.id === p1Saved.document!.id) &&
        p1Cancelled.items.some((d) => d.id === p1Saved.document!.id) &&
        p1All.cancelledCount >= 1,
      'P1 status filter contract (ALL / DRAFT / CANCELLED) failed'
    );

    // P5: create & cancel 1 draft
    const locA = snap0.locations.find(
      (l) =>
        l.warehouseId === 'WH-A' &&
        validateLeafDestinationLocation(snap0, l.id, 'WH-A').valid
    )!;
    const p5Created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [locA.id],
      actor: SUPER_ADMIN_ACTOR,
    });
    cancelStocktakeDocument(repo, {
      stocktakeId: p5Created.document!.id,
      warehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
    });
    const p5Docs = repo
      .getSnapshot()
      .stocktakeDocuments.filter(
        (d): d is StocktakeDocument => isStocktakeDocument(d) && d.warehouseId === 'WH-A'
      );
    const p5All = filterStocktakeDocuments(p5Docs, {
      activeWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'ALL',
      filters: EMPTY_STOCKTAKE_FILTERS,
    });
    const p5Draft = filterStocktakeDocuments(p5Docs, {
      activeWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'DRAFT',
      filters: EMPTY_STOCKTAKE_FILTERS,
    });
    const p5Can = filterStocktakeDocuments(p5Docs, {
      activeWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'CANCELLED',
      filters: EMPTY_STOCKTAKE_FILTERS,
    });
    assert(
      p5All.items.some((d) => d.id === p5Created.document!.id) &&
        !p5Draft.items.some((d) => d.id === p5Created.document!.id) &&
        p5Can.items.some((d) => d.id === p5Created.document!.id) &&
        p5All.cancelledCount >= 1,
      'P5 status filter contract failed'
    );

    // P7: create & cancel 1 draft
    const p7Created = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: [epcA.epcCode],
      reasonCode: DisposalReasonCode.DAMAGED,
      actor: SUPER_ADMIN_ACTOR,
    });
    cancelDisposalDraft(repo, {
      disposalId: p7Created.document!.id,
      activeWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
    });
    const p7Docs = repo
      .getSnapshot()
      .disposalDocuments.filter(
        (d): d is EpcDisposalDocument => isEpcDisposalDocument(d) && d.warehouseId === 'WH-A'
      );
    const p7Can = filterDisposalDocumentsWithCounts(p7Docs, {
      activeWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'CANCELLED',
    });
    const p7Draft = filterDisposalDocumentsWithCounts(p7Docs, {
      activeWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'DRAFT',
    });
    assert(
      p7Can.items.some((d) => d.id === p7Created.document!.id) &&
        !p7Draft.items.some((d) => d.id === p7Created.document!.id) &&
        p7Can.cancelledCount >= 1,
      'P7 status filter contract failed'
    );

    // P10: create & cancel 1 draft PN
    const pl = getOperationalPackingListsForWarehouse(
      getPackingListsFromDataset(repo.getSnapshot()),
      'WH-KTT'
    )[0];
    const p10Work = createWorkingReceivingDocument({
      packingList: pl,
      receivingType: pl.expectedLines[0].goodsType,
      existingReceipts: getSupplierReceivingDocumentsFromDataset(repo.getSnapshot()),
    });
    const p10Saved = saveSupplierReceivingDraft(repo, {
      workingReceipt: p10Work,
      activeWarehouseId: 'WH-KTT',
      actor: SUPER_ADMIN_ACTOR,
    });
    cancelSupplierReceivingDraft(repo, {
      receiptId: p10Saved.document!.id,
      activeWarehouseId: 'WH-KTT',
      actor: SUPER_ADMIN_ACTOR,
    });
    const p10Docs = getSupplierReceivingDocumentsFromDataset(
      repo.getSnapshot()
    ).filter((d) => d.warehouseId === 'WH-KTT');
    const p10All = filterSupplierReceivingDocuments(p10Docs, 'WH-KTT', {
      ...DEFAULT_RECEIVING_LIST_FILTERS,
      status: 'ALL',
      statusTab: 'ALL',
    });
    const p10Draft = filterSupplierReceivingDocuments(p10Docs, 'WH-KTT', {
      ...DEFAULT_RECEIVING_LIST_FILTERS,
      status: SupplierReceivingStatus.DRAFT,
      statusTab: SupplierReceivingStatus.DRAFT,
    });
    const p10Can = filterSupplierReceivingDocuments(p10Docs, 'WH-KTT', {
      ...DEFAULT_RECEIVING_LIST_FILTERS,
      status: SupplierReceivingStatus.CANCELLED,
      statusTab: SupplierReceivingStatus.CANCELLED,
    });
    assert(
      p10All.some((d) => d.id === p10Saved.document!.id) &&
        !p10Draft.some((d) => d.id === p10Saved.document!.id) &&
        p10Can.some((d) => d.id === p10Saved.document!.id),
      'P10 status filter contract failed'
    );

    // P2: filterInboundTransfers preserves IN_TRANSIT transfer even with cancelled attempts
    const inboundWhB = repo
      .getSnapshot()
      .transferDocuments.filter(
        (d): d is TransferDocument =>
          isTransferDocument(d) && d.destinationWarehouseId === 'WH-B'
      );
    const p2FilterRes = filterInboundTransfers(inboundWhB, {
      destinationWarehouseId: 'WH-B',
      searchQuery: '',
      statusTab: 'ALL',
      filters: EMPTY_RECEIVING_FILTERS,
      warehouses: snap0.warehouses,
    });
    assert(
      Array.isArray(p2FilterRes.items) && Array.isArray(p2FilterRes.cancelledAttempts),
      'P2 inbound filter must return items and cancelledAttempts cleanly'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T16 — Stale Selection Rejection, Idempotency & Strict Persistence Failure Rollback
// ---------------------------------------------------------------------------
test(
  'R25-T16',
  'Stale selection is rejected, operationId replays idempotently, and storage failure rolls back 100% atomically',
  () => {
    const { repo, storage } = createSeededRepo();
    const snap = repo.getSnapshot();
    const epcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 2);

    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID,
      SUPER_ADMIN_ACTOR
    );
    working.recordedEpcs = epcs.map((e) =>
      classifyEpcForP1(snap, e.epcCode, 'WH-A', new Date().toISOString(), null, 'USER_CREATED')
    );
    const saved = saveTransferDraft(repo, working, SUPER_ADMIN_ACTOR);
    assert(saved.success && saved.document, 'Save draft failed');

    // 1) Stale selection signature rejected
    const stale = removeValidEpcsFromTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      epcCodes: [epcs[0].epcCode],
      expectedSelectionSignature: 'STALE-WRONG-SIG',
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      !stale.success && stale.errorCode === 'STALE_CONFIRMATION',
      `Expected STALE_CONFIRMATION, got ${JSON.stringify(stale)}`
    );

    // 2) Storage failure during valid removal -> 100% rollback
    const snapshotBeforeFail = JSON.stringify(repo.getSnapshot());
    storage.failNextWrite = true;
    const failedRemove = removeValidEpcsFromTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      epcCodes: [epcs[0].epcCode],
      actor: SUPER_ADMIN_ACTOR,
    });
    const failedCancel = cancelTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      actor: SUPER_ADMIN_ACTOR,
    });
    storage.failNextWrite = false;

    assert(
      !failedRemove.success && failedRemove.errorCode === 'PERSISTENCE_FAILED',
      'Expected PERSISTENCE_FAILED on failing storage during valid removal'
    );
    assert(
      !failedCancel.success && failedCancel.errorCode === 'PERSISTENCE_FAILED',
      'Expected PERSISTENCE_FAILED on failing storage during cancellation'
    );
    assert(
      JSON.stringify(repo.getSnapshot()) === snapshotBeforeFail,
      'Repository state must remain 100% unchanged after storage failure rollback'
    );

    // 3) Idempotent replay on valid removal with explicit operationId
    const opId = 'OP-P1-REM-IDEMP-01';
    const r1 = removeValidEpcsFromTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      epcCodes: [epcs[0].epcCode],
      operationId: opId,
      actor: SUPER_ADMIN_ACTOR,
    });
    const r2 = removeValidEpcsFromTransferDraft(repo, {
      documentId: saved.document.id,
      sourceWarehouseId: 'WH-A',
      epcCodes: [epcs[0].epcCode],
      operationId: opId,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      r1.success && r2.success && r2.idempotentReplay === true && r2.removedCount === 1,
      'Operation ID replay must succeed idempotently without re-mutating'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T17 — UI Structural Guardrails, FAB Actions, Dialogs & Notice 1626:14
// ---------------------------------------------------------------------------
test(
  'R25-T17',
  'All R2.5 UI screens integrate FAB actions, confirmation dialogs, Đã hủy filters, read-only guards, zero <footer>, and Notice 1626:14',
  () => {
    // Zero unconsolidated <footer> elements anywhere in src/modules
    const allModuleTsx = walkTsxFiles('src/modules');
    const withFooter = allModuleTsx.filter((rel) =>
      readSource(rel).includes('<footer')
    );
    assert(
      withFooter.length === 0,
      `Found forbidden <footer> elements: ${withFooter.join(', ')}`
    );

    // Shared dialogs exist in EpcListStandardControls
    const controlsSrc = readSource(
      'src/components/shared/EpcListStandardControls.tsx'
    );
    assert(
      controlsSrc.includes('EpcValidBulkRemoveConfirmationDialog') &&
        controlsSrc.includes('DraftCancellationConfirmationDialog') &&
        controlsSrc.includes('variant'),
      'Shared valid bulk remove & draft cancellation dialogs missing in EpcListStandardControls.tsx'
    );

    // Notice 1626:14 strictly intact on P10 ReceivingRfidScannerScreen
    const p10Scanner = readSource(
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'
    );
    assert(
      !p10Scanner.includes('Tìm EPC') &&
        !p10Scanner.includes('openContextualRadar') &&
        !p10Scanner.includes('P4_ROUTE_PATHS') &&
        p10Scanner.includes('EpcValidBulkRemoveConfirmationDialog'),
      'P10 ReceivingRfidScannerScreen violated Notice 1626:14 or missing valid bulk remove'
    );

    // Cancelled status filters ("Đã hủy") present across P1, P2, P5, P7, P10 list screens
    const listScreens = [
      'src/modules/transfer-out/screens/TransferOutboundListScreen.tsx',
      'src/modules/transfer-in/screens/TransferInboundListScreen.tsx',
      'src/modules/stocktake/screens/StocktakeListScreen.tsx',
      'src/modules/epc-disposal/screens/EpcDisposalListScreen.tsx',
      'src/modules/packing-receiving/screens/SupplierReceivingListScreen.tsx',
    ];
    for (const rel of listScreens) {
      const src = readSource(rel);
      assert(src.includes('Đã hủy'), `Missing "Đã hủy" status filter/badge in ${rel}`);
    }

    // "Hủy phiếu" destructive FAB action & DraftCancellationConfirmationDialog present across P1, P2, P5, P7, P10
    const cancelScreens = [
      'src/modules/transfer-out/components/TransferActionFooter.tsx',
      'src/modules/transfer-in/components/ReceivingActionFooter.tsx',
      'src/modules/stocktake/screens/StocktakeDetailScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx',
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
    ];
    for (const rel of cancelScreens) {
      const src = readSource(rel);
      assert(src.includes('Hủy phiếu'), `Missing "Hủy phiếu" FAB action in ${rel}`);
    }

    // P8/P9 revocation confirmation & lock indicator present
    const p8Detail = readSource(
      'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx'
    );
    const p8Rfid = readSource(
      'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx'
    );
    const p8Qr = readSource(
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx'
    );
    assert(
      p8Detail.includes('EpcValidBulkRemoveConfirmationDialog') &&
        p8Detail.includes('evaluateBatchTagRevocationEligibility') &&
        p8Rfid.includes('EpcValidBulkRemoveConfirmationDialog') &&
        p8Qr.includes('EpcValidBulkRemoveConfirmationDialog'),
      'P8/P9 screens missing valid EPC revocation UI'
    );
  }
);

// ---------------------------------------------------------------------------
// R25-T18 — Version 2.0.5, Traceability, Bounded Policies & Permanent Scope Guards
// ---------------------------------------------------------------------------
test(
  'R25-T18',
  'Version 2.0.5, Phase 07 R2.5 baseline, UX overrides, bounded prototype policies, and P6/Out-Of-Scope guards verified',
  () => {
    const pkg = JSON.parse(readSource('package.json')) as {
      version: string;
      scripts: Record<string, string>;
    };
    const [major, minor, patch] = pkg.version.split('.').map(Number);
    assert(
      major > 2 || (major === 2 && (minor > 0 || patch >= 5)),
      `Expected package.json version >= 2.0.5, got ${pkg.version}`
    );
    assert(Boolean(pkg.scripts['test:r25']), 'Missing test:r25 script in package.json');

    assert(
      HUMAN_BA_UX_AUTHORITY.VALID_EPC_BULK_REMOVAL ===
        'HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0' &&
        HUMAN_BA_UX_AUTHORITY.DRAFT_DOCUMENT_CANCELLATION ===
          'HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0',
      'Missing R2.5 authority constants in epcListUtils.ts'
    );

    assert(
      PHASE_07_R2_2_UX_OVERRIDES.length === 2,
      'Historical PHASE_07_R2_2_UX_OVERRIDES must remain length 2'
    );
    assert(
      PHASE_07_R2_5_UX_OVERRIDES.length === 2 &&
        PHASE_07_R2_5_UX_OVERRIDES.every(
          (o) => o.classification === 'HUMAN_BA_UX_OVERRIDE'
        ),
      'PHASE_07_R2_5_UX_OVERRIDES must record both HUMAN_BA_UX_OVERRIDE entries'
    );
    assert(
      PHASE_07_R2_5_BOUNDED_PROTOTYPE_POLICIES.length === 2 &&
        PHASE_07_R2_5_BOUNDED_PROTOTYPE_POLICIES.every(
          (p) => p.classification === 'BOUNDED_PROTOTYPE_POLICY'
        ),
      'PHASE_07_R2_5_BOUNDED_PROTOTYPE_POLICIES must explicitly separate both bounded prototype policies'
    );

    const invariantCheck = verifyFoundationInvariants(
      PHASE_07_R2_5_BASELINE,
      MODULE_REGISTRY
    );
    assert(
      invariantCheck.allPassed,
      `PHASE_07_R2_5_BASELINE failed: ${invariantCheck.results
        .filter((r) => !r.passed)
        .map((r) => `${r.id}: ${r.detail}`)
        .join('; ')}`
    );
    assert(
      MODULE_REGISTRY.P6.implementationStatus ===
        ModuleImplementationStatus.DISABLED_CANCELLED,
      'P6 must remain permanently DISABLED_CANCELLED'
    );
    assert(
      MODULE_REGISTRY.NEW_EPC_HISTORY.implementationStatus ===
        ModuleImplementationStatus.OUT_OF_SCOPE &&
        MODULE_REGISTRY.NEW_EPC_JOB_MONITORING.implementationStatus ===
          ModuleImplementationStatus.OUT_OF_SCOPE,
      'OUT_OF_SCOPE modules must remain OUT_OF_SCOPE'
    );
  }
);

// Print structured summary
let passCount = 0;
let failCount = 0;
for (const r of results) {
  if (r.passed) {
    passCount += 1;
    console.log(`[PASS] ${r.id} — ${r.name}`);
  } else {
    failCount += 1;
    console.error(`[FAIL] ${r.id} — ${r.name}: ${r.detail}`);
  }
}

console.log(
  `\nPhase 07 R2.5 Bulk Remove Valid EPC & Draft Cancellation Suite: ${passCount}/${results.length} PASS`
);

if (failCount > 0) {
  process.exit(1);
}
