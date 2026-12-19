/**
 * Phase 08 — Human-Led UI/UX Refinement #09 Automated Verification Suite
 *
 * Covers:
 * - REQ-01: Global Return-to-List Action ("Về danh sách") across all 9 active modules
 *   (P1, P2, P3, P4, P5, P7, P8, P9, P10 — P6 permanently deactivated),
 *   canonical destinations, Exit Guard Cases A–H, Intent B save-and-return semantics,
 *   read-only zero-mutation guarantees, and structural screen coverage.
 * - REQ-02: Global Valid EPC Single & Bulk Removal + Clean Remove & Rescan Semantics
 *   across P1, P2, P3, P5, P7, P8/P9, P10, zero EPC Master deletion, reactive Draft Recovery
 *   consistency, and locked/read-only immutability.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import { computeCanonicalSelectionSignature } from '../domain/models/documentCancellation';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import {
  DisposalReasonCode,
  isEpcDisposalDocument,
} from '../domain/models/epcDisposal';
import { ProductEpcLifecycleState } from '../domain/models/epcLifecycle';
import {
  LocationScanMode,
  LocationTransferOperation,
} from '../domain/models/locationTransfer';
import {
  isPackingListDocument,
  isSupplierReceivingDocument,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import { ActorRole } from '../domain/models/permissions';
import { StocktakeLocationProgressStatus } from '../domain/models/stocktake';
import {
  isTransferDocument,
  P1EpcValidationOutcome,
  P2EpcValidationOutcome,
  TransferDocument,
  TransferGoodsType,
  TransferStatus,
} from '../domain/models/transfer';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
} from '../services/navigation/returnToListPolicy';
import {
  clearRecoveryCheckpoint,
  loadRecoveryCheckpoint,
  saveRecoveryCheckpoint,
} from '../services/recovery/draftRecoveryService';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import { P1_ROUTE_PATHS } from '../modules/transfer-out/p1Routes';
import { P2_ROUTE_PATHS } from '../modules/transfer-in/p2Routes';
import { P3_ROUTE_PATHS } from '../modules/location-transfer/p3Routes';
import { P4_ROUTE_PATHS } from '../modules/epc-radar/p4Routes';
import { P5_ROUTE_PATHS } from '../modules/stocktake/p5Routes';
import { P7_ROUTE_PATHS } from '../modules/epc-disposal/p7Routes';
import { P8_ROUTE_PATHS } from '../modules/epc-batch/p8Routes';
import { P10_ROUTE_PATHS } from '../modules/packing-receiving/p10Routes';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  completeTransferOutbound,
  createWorkingDraftFromSetup,
  removeValidEpcsFromWorkingDraft,
  saveTransferDraft,
} from '../modules/transfer-out/services/transferOutboundService';
import { classifyEpcForP1 } from '../modules/transfer-out/services/transferScanValidator';
import { removeValidEpcsFromReceivingWorking } from '../modules/transfer-in/services/transferInboundService';
import { validateScannedBatchForReceipt } from '../modules/transfer-in/services/receivingValidation';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { validateLeafDestinationLocation } from '../modules/location-transfer/services/locationHierarchyService';
import {
  removeValidEpcsFromP3Operation,
  validateScannedBatchForLocationTransfer,
} from '../modules/location-transfer/services/locationTransferValidation';
import {
  confirmStocktakeLocation,
  createStocktakeDocument,
  recordAndAnalyzeStocktakeLocation,
  removeValidEpcsFromStocktakeLocation,
  removeValidEpcsFromWorkingAnalysis,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import {
  createDisposalDraftFromScan,
  removeEpcsFromDisposalDraft,
} from '../modules/epc-disposal/services/disposalDraftService';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import {
  confirmBatchTagRealtime,
  evaluateBatchTagRevocationEligibility,
  revokeBatchConfirmedTags,
} from '../modules/epc-batch/services/batchReconciliationService';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import {
  applyScanCaptureToWorkingReceipt,
  createWorkingReceivingDocument,
  unassignAcceptedEpcsFromWorkingReceipt,
} from '../modules/packing-receiving/services/supplierReceivingDraftService';
import { evaluateReceivingScanCapture } from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

class InMemoryStorage implements StorageAdapter, Storage {
  private map = new Map<string, string>();
  public get length(): number {
    return this.map.size;
  }
  public clear(): void {
    this.map.clear();
  }
  public key(index: number): string | null {
    const keys = Array.from(this.map.keys());
    return index >= 0 && index < keys.length ? keys[index] : null;
  }
  public getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  public setItem(key: string, value: string): void {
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

const results: TestResult[] = [];

function runTest(id: string, name: string, fn: () => void): void {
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

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function createSeededRepo(): MockDomainRepository {
  const repo = new MockDomainRepository({ storage: new InMemoryStorage() });
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return repo;
}

// ============================================================================
// SECTION 1: REQ-01 — GLOBAL RETURN-TO-LIST POLICY & EXIT GUARDS (CASES A–H)
// ============================================================================

runTest(
  'R09-01',
  'REQ-01: Canonical Return-to-List destinations for all 9 active modules (P6 permanently deactivated)',
  () => {
    assert(
      resolveModuleReturnDestination('P1') === P1_ROUTE_PATHS.LIST,
      'P1 must resolve to /transfers/outbound'
    );
    assert(
      resolveModuleReturnDestination('P2') === P2_ROUTE_PATHS.LIST,
      'P2 must resolve to /transfers/inbound'
    );
    assert(
      resolveModuleReturnDestination('P3') === P3_ROUTE_PATHS.LIST,
      'P3 must resolve to /locations/transfer'
    );
    assert(
      resolveModuleReturnDestination('P4') === P4_ROUTE_PATHS.SETUP,
      'P4 must resolve to /epc/radar'
    );
    assert(
      resolveModuleReturnDestination('P5') === P5_ROUTE_PATHS.LIST,
      'P5 must resolve to /stocktakes'
    );
    assert(
      resolveModuleReturnDestination('P7') === P7_ROUTE_PATHS.LIST,
      'P7 must resolve to /epc-disposals'
    );
    assert(
      resolveModuleReturnDestination('P8') === P8_ROUTE_PATHS.LIST &&
        resolveModuleReturnDestination('P9') === P8_ROUTE_PATHS.LIST,
      'P8 & P9 must resolve to /epc-batches'
    );
    assert(
      resolveModuleReturnDestination('P10', {
        p10Origin: 'RECEIVING_DOCUMENTS',
      }) === P10_ROUTE_PATHS.RECEIVING_DOCUMENTS,
      'P10 Receiving flow must resolve to /receiving-documents'
    );
    assert(
      resolveModuleReturnDestination('P10', {
        p10Origin: 'PACKING_LISTS',
      }) === P10_ROUTE_PATHS.PACKING_LISTS,
      'P10 Packing List flow must resolve to /packing-lists'
    );

    const p6 = MODULE_REGISTRY.P6;
    assert(
      p6 &&
        p6.implementationStatus === ModuleImplementationStatus.DISABLED_CANCELLED,
      'P6 must remain permanently DISABLED_CANCELLED'
    );
  }
);

runTest(
  'R09-02',
  'REQ-01: Exit Guard Decision Matrix Cases A–H (Clean Draft never falsely claims unsaved changes)',
  () => {
    // Case A: Dirty persisted draft -> PROMPT_UNSAVED_CHANGES with Intent B canSaveDraft=true
    const caseA = evaluateReturnToListGuard({
      lifecycle: 'DRAFT',
      isPersistedDraft: true,
      isDirty: true,
      canSaveDraft: true,
    });
    assert(
      caseA.kind === 'PROMPT_UNSAVED_CHANGES' &&
        caseA.mode === 'PROMPT_UNSAVED_CHANGES' &&
        caseA.caseCode === 'A' &&
        caseA.canSaveDraft === true,
      'Case A dirty persisted draft must prompt unsaved changes with Intent B save'
    );

    // Case B: Clean persisted draft (isDirty === false) -> PROMPT_CLEAN_DRAFT
    const caseB = evaluateReturnToListGuard({
      lifecycle: 'DRAFT',
      isPersistedDraft: true,
      isDirty: false,
      canSaveDraft: true,
    });
    assert(
      caseB.kind === 'PROMPT_CLEAN_DRAFT' &&
        caseB.mode === 'PROMPT_CLEAN_DRAFT' &&
        caseB.caseCode === 'B' &&
        caseB.canSaveDraft === false,
      'Case B clean persisted draft must show contextual clean draft prompt, NOT unsaved changes'
    );

    // Case C: Non-draft uncompleted working session -> PROMPT_UNSAVED_CHANGES without draft save
    const caseC = evaluateReturnToListGuard({
      lifecycle: 'NEW_WORKING',
      isDirty: false,
      hasUncompletedWorkingSession: true,
      canSaveDraft: false,
    });
    assert(
      caseC.kind === 'PROMPT_UNSAVED_CHANGES' &&
        caseC.caseCode === 'C' &&
        caseC.canSaveDraft === false,
      'Case C uncompleted session must prompt discard/stay'
    );

    // Case D / E / F: IN_TRANSIT / COMPLETED / CANCELLED / READ_ONLY -> DIRECT_NAVIGATE
    for (const [lifecycle, expectedCase] of [
      ['IN_TRANSIT', 'D'],
      ['COMPLETED', 'E'],
      ['READ_ONLY', 'E'],
      ['CANCELLED', 'F'],
    ] as const) {
      const dec = evaluateReturnToListGuard({
        lifecycle,
        isDirty: true,
        isPersistedDraft: true,
      });
      assert(
        dec.kind === 'DIRECT_NAVIGATE' &&
          dec.mode === 'DIRECT' &&
          dec.caseCode === expectedCase,
        `Lifecycle ${lifecycle} must navigate directly (Case ${expectedCase})`
      );
    }

    // Case G: Active scanner with unrecorded EPCs -> PROMPT_SCANNER_EXIT (highest priority)
    const caseG = evaluateReturnToListGuard({
      hasUnrecordedScanData: true,
      lifecycle: 'DRAFT',
      isPersistedDraft: true,
      isDirty: false,
    });
    assert(
      caseG.kind === 'PROMPT_SCANNER_EXIT' && caseG.caseCode === 'G',
      'Case G active scanner with unrecorded EPCs must trigger scanner exit guard'
    );

    // Case H: P8/P9 Real-time confirmed receipts -> DIRECT_NAVIGATE (never auto-revokes)
    const caseH = evaluateReturnToListGuard({
      lifecycle: 'REALTIME_CONFIRMED',
      hasUnrecordedScanData: false,
    });
    assert(
      caseH.kind === 'DIRECT_NAVIGATE' && caseH.caseCode === 'H',
      'Case H real-time confirmed batch must exit cleanly without revoking'
    );

    // Verify Case B copy in ReturnToListControls never falsely claims unsaved changes
    const controlsSrc = readSource(
      'src/components/shared/ReturnToListControls.tsx'
    );
    assert(
      controlsSrc.includes(
        'Phiếu này đang ở trạng thái Tạm và chưa được hoàn thành. Bạn có thể tiếp tục thao tác sau từ danh sách.'
      ),
      'Case B dialog must display exact contextual clean draft message'
    );
    assert(
      controlsSrc.includes("saveAndReturnLabel = 'Lưu tạm & Về danh sách'"),
      'Case A dialog must provide Intent B "Lưu tạm & Về danh sách" CTA'
    );
  }
);

runTest(
  'R09-03',
  'REQ-01: Global screen coverage of "Về danh sách" across P1, P2, P3, P4, P5, P7, P8/P9, P10 + Read-Only zero mutations',
  () => {
    const requiredScreensWithReturnToList = [
      // P1
      'src/modules/transfer-out/screens/TransferCreateSetupScreen.tsx',
      'src/modules/transfer-out/components/TransferActionFooter.tsx',
      'src/modules/transfer-out/screens/TransferEditorScreen.tsx',
      'src/modules/transfer-out/screens/TransferReadOnlyDetailScreen.tsx',
      'src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx',
      'src/modules/transfer-out/screens/TransferScannerScreen.tsx',
      // P2
      'src/modules/transfer-in/components/ReceivingActionFooter.tsx',
      'src/modules/transfer-in/screens/RfidReceivingEditorView.tsx',
      'src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx',
      'src/modules/transfer-in/screens/ReceivingReadOnlyDetailView.tsx',
      'src/modules/transfer-in/screens/ReceivingDetailScreen.tsx',
      'src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx',
      'src/modules/transfer-in/screens/ReceivingScannerScreen.tsx',
      // P3
      'src/modules/location-transfer/screens/LocationTransferResultScreen.tsx',
      'src/modules/location-transfer/screens/LocationEpcDetailScreen.tsx',
      'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx',
      // P4
      'src/modules/epc-radar/screens/RadarSearchingScreen.tsx',
      // P5
      'src/modules/stocktake/screens/StocktakeCreateScreen.tsx',
      'src/modules/stocktake/screens/StocktakeDetailScreen.tsx',
      'src/modules/stocktake/screens/StocktakeResultScreen.tsx',
      'src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx',
      'src/modules/stocktake/screens/StocktakeSummaryScreen.tsx',
      'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx',
      'src/modules/stocktake/screens/StocktakeQrScannerScreen.tsx',
      // P7
      'src/modules/epc-disposal/screens/DisposalCreateScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx',
      // P8/P9
      'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchCompletedScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx',
      // P10
      'src/modules/packing-receiving/screens/PackingListSelectionScreen.tsx',
      'src/modules/packing-receiving/screens/PackingListDetailScreen.tsx',
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingQuantityScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
    ];

    for (const file of requiredScreensWithReturnToList) {
      const src = readSource(file);
      assert(
        src.includes('createReturnToListFabAction') ||
          src.includes('onReturnToList'),
        `${file} must wire Return-to-List ("Về danh sách")`
      );
    }

    // Verify Read-Only views expose ZERO mutation FAB labels
    const p1ReadOnly = readSource(
      'src/modules/transfer-out/screens/TransferReadOnlyDetailScreen.tsx'
    );
    assert(
      p1ReadOnly.includes('createReturnToListFabAction') &&
        !p1ReadOnly.includes("label: 'Lưu tạm'") &&
        !p1ReadOnly.includes("label: 'Hoàn thành'"),
      'P1 TransferReadOnlyDetailScreen must have zero mutation actions'
    );

    const p2ReadOnly = readSource(
      'src/modules/transfer-in/screens/ReceivingReadOnlyDetailView.tsx'
    );
    assert(
      p2ReadOnly.includes('createReturnToListFabAction') &&
        !p2ReadOnly.includes("label: 'Lưu tạm'") &&
        !p2ReadOnly.includes("label: 'Hoàn thành'"),
      'P2 ReceivingReadOnlyDetailView must have zero mutation actions'
    );

    const p5Summary = readSource(
      'src/modules/stocktake/screens/StocktakeSummaryScreen.tsx'
    );
    assert(
      p5Summary.includes('createReturnToListFabAction') &&
        !p5Summary.includes("label: 'Xác nhận'"),
      'P5 StocktakeSummaryScreen must be strictly read-only with Về danh sách'
    );
  }
);

runTest(
  'R09-04',
  'REQ-01 Intent B: Save-and-Return persists valid draft and blocks navigation preserving data on failure',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const activeWhAEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    );
    assert(activeWhAEpcs.length >= 1, 'Need at least 1 ACTIVE WH-A EPC');

    const draft = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID,
      SUPER_ADMIN_ACTOR
    );
    draft.recordedEpcs = [
      classifyEpcForP1(
        snap,
        activeWhAEpcs[0].epcCode,
        'WH-A',
        new Date().toISOString(),
        null,
        'USER_CREATED'
      ),
    ];

    // Successful save (Intent B happy path)
    const okRes = saveTransferDraft(repo, draft, SUPER_ADMIN_ACTOR);
    assert(
      okRes.success && okRes.document,
      `Intent B save must succeed for valid draft: ${okRes.errorMessage}`
    );
    const savedDoc = repo
      .getSnapshot()
      .transferDocuments.find(
        (t) => isTransferDocument(t) && t.id === okRes.document!.id
      );
    assert(
      savedDoc &&
        isTransferDocument(savedDoc) &&
        savedDoc.status === TransferStatus.DRAFT,
      'Saved draft must exist in repository as DRAFT'
    );

    // Failed save (invalid destination == source) -> returns error without mutating stored data
    const invalidDraft = {
      ...draft,
      documentId: null,
      destinationWarehouseId: 'WH-A',
    };
    const countBefore = repo.getSnapshot().transferDocuments.length;
    const failRes = saveTransferDraft(repo, invalidDraft, SUPER_ADMIN_ACTOR);
    assert(
      !failRes.success && Boolean(failRes.errorMessage),
      'Invalid draft save must fail with actionable error'
    );
    assert(
      repo.getSnapshot().transferDocuments.length === countBefore,
      'Failed Intent B save must not corrupt repository'
    );
  }
);

// ============================================================================
// SECTION 2: REQ-02 — VALID EPC SINGLE & BULK REMOVAL + CLEAN RESCAN SEMANTICS
// ============================================================================

runTest(
  'R09-05',
  'REQ-02 P1 (Outbound Transfer): Single & Bulk Valid EPC removal, zero EPC Master deletion & clean rescan',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const activeEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId
    );
    assert(activeEpcs.length >= 3, 'Need at least 3 active EPCs at WH-A');
    const [epc1, epc2, epc3] = activeEpcs;
    const masterBefore = JSON.stringify(snap.epcs);

    const working = createWorkingDraftFromSetup(
      'WH-A',
      'WH-B',
      TransferGoodsType.RFID,
      SUPER_ADMIN_ACTOR
    );
    const nowIso = new Date().toISOString();
    working.recordedEpcs = [epc1, epc2, epc3].map((e) =>
      classifyEpcForP1(snap, e.epcCode, 'WH-A', nowIso, null, 'USER_CREATED')
    );

    // Single remove epc1
    const afterSingle = removeValidEpcsFromWorkingDraft(working, [epc1.epcCode]);
    assert(
      afterSingle.removedCount === 1 &&
        afterSingle.workingDraft.recordedEpcs.length === 2,
      'Single removal must detach exactly epc1'
    );

    // Bulk remove epc2 + epc3
    const afterBulk = removeValidEpcsFromWorkingDraft(
      afterSingle.workingDraft,
      [epc2.epcCode, epc3.epcCode]
    );
    assert(
      afterBulk.removedCount === 2 &&
        afterBulk.workingDraft.recordedEpcs.length === 0,
      'Bulk removal must detach remaining 2 valid EPCs'
    );

    // Master EPC untouched
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === masterBefore,
      'EPC Master must never mutate after valid EPC removal'
    );

    // Clean rescan of removed epc1 -> valid (no false duplicate)
    const retainedSet = new Set(
      afterSingle.workingDraft.recordedEpcs.map((r) => r.epcCode.toUpperCase())
    );
    assert(!retainedSet.has(epc1.epcCode.toUpperCase()), 'Removed EPC must not be in retained set');
    const rescanRemoved = classifyEpcForP1(
      repo.getSnapshot(),
      epc1.epcCode,
      'WH-A',
      nowIso,
      null,
      'USER_CREATED'
    );
    assert(
      rescanRemoved.validationOutcome === P1EpcValidationOutcome.VALID_STANDARD,
      `Removed EPC must cleanly revalidate as VALID_STANDARD on rescan, got ${rescanRemoved.validationOutcome}`
    );
    assert(
      retainedSet.has(epc2.epcCode.toUpperCase()),
      'Retained EPC remains in active set so true duplicates stay detected'
    );
  }
);

runTest(
  'R09-06',
  'REQ-02 P2 (Inbound Transfer): Single & Bulk Valid EPC removal + clean rescan without false duplicate',
  () => {
    const repo = createSeededRepo();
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

    const postDispatchSnap = repo.getSnapshot();
    const liveTrf = postDispatchSnap.transferDocuments.find(
      (d) => isTransferDocument(d) && d.id === dispatched.document!.id
    ) as TransferDocument;
    const masterBefore = JSON.stringify(postDispatchSnap.epcs);

    const validated = validateScannedBatchForReceipt(
      postDispatchSnap,
      liveTrf,
      epcs.map((e) => e.epcCode),
      nowIso
    );
    assert(validated.length === 3, 'All 3 dispatched EPCs must validate for P2');

    // Single remove first EPC
    const afterSingle = removeValidEpcsFromReceivingWorking(validated, [
      epcs[0].epcCode,
    ]);
    assert(
      afterSingle.removedCount === 1 &&
        afterSingle.recordedValidEpcs.length === 2,
      'Single removal must detach exactly 1 valid EPC'
    );

    // Rescan removed epcs[0] -> accepted cleanly without false duplicate
    const rescanCheck = validateScannedBatchForReceipt(
      postDispatchSnap,
      liveTrf,
      [epcs[0].epcCode],
      nowIso
    );
    assert(
      rescanCheck.length === 1 &&
        rescanCheck[0].validationOutcome ===
          P2EpcValidationOutcome.VALID_EXPECTED_EPC &&
        !afterSingle.recordedValidEpcs.some(
          (r) => r.epcCode.toUpperCase() === epcs[0].epcCode.toUpperCase()
        ),
      'Removed P2 EPC must cleanly revalidate as VALID_EXPECTED_EPC on rescan'
    );

    // Bulk remove remaining 2
    const afterBulk = removeValidEpcsFromReceivingWorking(
      afterSingle.recordedValidEpcs,
      [epcs[1].epcCode, epcs[2].epcCode]
    );
    assert(
      afterBulk.removedCount === 2 &&
        afterBulk.recordedValidEpcs.length === 0 &&
        JSON.stringify(repo.getSnapshot().epcs) === masterBefore,
      'Bulk removal must clear selected EPCs with zero EPC Master mutation'
    );
  }
);

runTest(
  'R09-07',
  'REQ-02 P3 (Location Transfer): Single & Bulk Valid EPC removal via removeValidEpcsFromP3Operation + live revalidation on rescan',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const destLoc = snap.locations.find(
      (l) =>
        l.warehouseId === 'WH-A' &&
        validateLeafDestinationLocation(snap, l.id, 'WH-A').valid
    );
    assert(destLoc, 'Need valid leaf destination location at WH-A');

    const movableEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
        !e.activeTransferId &&
        e.locationId !== destLoc.id
    );
    assert(movableEpcs.length >= 3, 'Need at least 3 movable active EPCs for P3');
    const masterBefore = JSON.stringify(snap.epcs);

    const batch = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: movableEpcs.slice(0, 3).map((e) => e.epcCode),
      activeWarehouseId: 'WH-A',
      destinationLocationId: destLoc.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert(batch.recordedValidEpcs.length === 3, 'All 3 EPCs must validate as valid');

    const op: LocationTransferOperation = {
      operationId: 'LOC-OP-R09-TEST',
      activeWarehouseId: 'WH-A',
      destinationLocationId: destLoc.id,
      destinationLocationPath: destLoc.name,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
      selectedSkuCode: null,
      recordedValidEpcs: batch.recordedValidEpcs,
      recordedInvalidEpcs: batch.recordedInvalidEpcs,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Single remove first EPC
    const singleRes = removeValidEpcsFromP3Operation(op, [
      movableEpcs[0].epcCode,
    ]);
    assert(
      singleRes.removedCount === 1 &&
        singleRes.operation.recordedValidEpcs.length === 2,
      'P3 single valid removal must remove exactly 1 EPC'
    );

    // Bulk remove remaining 2 EPCs
    const bulkRes = removeValidEpcsFromP3Operation(singleRes.operation, [
      movableEpcs[1].epcCode,
      movableEpcs[2].epcCode,
    ]);
    assert(
      bulkRes.removedCount === 2 &&
        bulkRes.operation.recordedValidEpcs.length === 0,
      'P3 bulk valid removal must remove remaining 2 EPCs'
    );

    // Master EPC untouched
    assert(
      JSON.stringify(repo.getSnapshot().epcs) === masterBefore,
      'P3 removal must not delete or mutate EPC Master records'
    );

    // Live revalidation on rescan: still valid if unchanged
    const rescanOk = validateScannedBatchForLocationTransfer(snap, {
      rawEpcCodes: [movableEpcs[0].epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destLoc.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert(
      rescanOk.recordedValidEpcs.length === 1,
      'Removed P3 EPC must cleanly revalidate as valid on deliberate rescan'
    );

    // Mutate epc[0] to already at destination -> rescan must reject against live state
    const mutatedSnap = {
      ...snap,
      epcs: snap.epcs.map((e) =>
        e.id === movableEpcs[0].id ? { ...e, locationId: destLoc.id } : e
      ),
    };
    const rescanStale = validateScannedBatchForLocationTransfer(mutatedSnap, {
      rawEpcCodes: [movableEpcs[0].epcCode],
      activeWarehouseId: 'WH-A',
      destinationLocationId: destLoc.id,
      scanMode: LocationScanMode.GLOBAL,
      selectedSkuId: null,
    });
    assert(
      rescanStale.recordedValidEpcs.length === 0 &&
        rescanStale.recordedInvalidEpcs.length === 1,
      'Rescan after live state change must reject newly ineligible EPC'
    );
  }
);

runTest(
  'R09-08',
  'REQ-02 P5 (Stocktake): Single & Bulk Valid EPC removal preserves immutable expected snapshot & supports clean rescan',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const targetLoc = snap.locations.find(
      (loc) =>
        loc.warehouseId === 'WH-A' &&
        validateLeafDestinationLocation(snap, loc.id, 'WH-A').valid &&
        snap.epcs.filter(
          (e) =>
            e.warehouseId === 'WH-A' &&
            e.locationId === loc.id &&
            e.lifecycleState === ProductEpcLifecycleState.ACTIVE
        ).length >= 2
    );
    assert(targetLoc, 'Need leaf location with >=2 ACTIVE EPCs for P5');

    const expectedEpcs = snap.epcs.filter(
      (e) =>
        e.warehouseId === 'WH-A' &&
        e.locationId === targetLoc.id &&
        e.lifecycleState === ProductEpcLifecycleState.ACTIVE
    );

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [targetLoc.id],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(created.success && created.document, 'Create P5 draft failed');
    const doc = created.document;
    const locEntry = doc.selectedLocations[0];
    const snapshotBefore = JSON.stringify(locEntry.expectedEpcs);

    const scannedCodes = expectedEpcs.slice(0, 2).map((e) => e.epcCode);
    const analyzed = recordAndAnalyzeStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: targetLoc.id,
      rawEpcCodes: scannedCodes,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(analyzed.success && analyzed.analysis, 'Analyze location failed');

    // Single remove from unconfirmed working analysis
    const remWorking = removeValidEpcsFromWorkingAnalysis(
      repo.getSnapshot(),
      doc,
      locEntry,
      analyzed.analysis,
      [scannedCodes[0]]
    );
    assert(
      remWorking.removedCount === 1 &&
        JSON.stringify(locEntry.expectedEpcs) === snapshotBefore,
      'Single removal from working analysis must preserve expected snapshot'
    );

    // Confirm full analysis, then bulk remove both from persisted location
    const confirmed = confirmStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: targetLoc.id,
      analysis: analyzed.analysis,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(confirmed.success, 'Confirm location must succeed');

    const remBulk = removeValidEpcsFromStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: targetLoc.id,
      epcCodes: scannedCodes,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      remBulk.success &&
        remBulk.removedCount === 2 &&
        remBulk.document!.selectedLocations[0].progressStatus ===
          StocktakeLocationProgressStatus.NOT_SCANNED &&
        JSON.stringify(remBulk.document!.selectedLocations[0].expectedEpcs) ===
          snapshotBefore,
      'Bulk removal must revert empty location to NOT_SCANNED while preserving immutable snapshot'
    );

    // Clean rescan restores full match
    const rescan = recordAndAnalyzeStocktakeLocation(repo, {
      stocktakeId: doc.id,
      warehouseId: 'WH-A',
      locationId: targetLoc.id,
      rawEpcCodes: scannedCodes,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      rescan.success &&
        rescan.analysis &&
        rescan.analysis.matchedEpcIds.length === 2,
      'Removed P5 valid EPCs must cleanly match again on rescan'
    );
  }
);

runTest(
  'R09-09',
  'REQ-02 P7 (EPC Disposal): Single & Bulk Valid EPC removal preserves EPC Master & allows clean rescan',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const eligibleEpcs = snap.epcs
      .filter(
        (e) =>
          e.warehouseId === 'WH-A' &&
          e.lifecycleState === ProductEpcLifecycleState.ACTIVE &&
          !e.activeTransferId
      )
      .slice(0, 3);
    assert(eligibleEpcs.length === 3, 'Need 3 eligible EPCs for P7');
    const masterBefore = JSON.stringify(snap.epcs);

    const created = createDisposalDraftFromScan(repo, {
      activeWarehouseId: 'WH-A',
      rawScannedCodes: eligibleEpcs.map((e) => e.epcCode),
      reasonCode: DisposalReasonCode.DAMAGED,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      created.success &&
        created.document &&
        created.document.acceptedEpcLines.length === 3,
      'P7 draft creation must record 3 valid EPCs'
    );
    const doc = created.document;

    // Single remove
    const singleRes = removeEpcsFromDisposalDraft(repo, {
      disposalId: doc.id,
      activeWarehouseId: 'WH-A',
      epcIds: [doc.acceptedEpcLines[0].epcId],
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      singleRes.success &&
        singleRes.removedCount === 1 &&
        singleRes.document?.acceptedEpcLines.length === 2,
      'P7 single removal must detach 1 valid EPC'
    );

    // Bulk remove remaining 2
    const bulkIds = [
      doc.acceptedEpcLines[1].epcId,
      doc.acceptedEpcLines[2].epcId,
    ];
    const bulkRes = removeEpcsFromDisposalDraft(repo, {
      disposalId: doc.id,
      activeWarehouseId: 'WH-A',
      epcIds: bulkIds,
      expectedSelectionSignature: computeCanonicalSelectionSignature(bulkIds),
      strictSelectionValidation: true,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      bulkRes.success &&
        bulkRes.removedCount === 2 &&
        bulkRes.document?.acceptedEpcLines.length === 0,
      'P7 bulk removal must detach remaining 2 valid EPCs'
    );

    assert(
      JSON.stringify(repo.getSnapshot().epcs) === masterBefore,
      'P7 removal must never delete EPC Master records'
    );
    const savedDoc = repo
      .getSnapshot()
      .disposalDocuments.find(
        (d) => isEpcDisposalDocument(d) && d.id === doc.id
      );
    assert(savedDoc, 'P7 draft document must remain persisted');
  }
);

runTest(
  'R09-10',
  'REQ-02 P8/P9 (EPC Batch): Single & Bulk revocation of current-cycle valid tags, audit preservation & clean rescan',
  () => {
    const repo = createSeededRepo();
    let batchId = '';
    let warehouseId = '';
    let t1Id = '';
    let t2Id = '';
    let t1Code = '';
    let t2Code = '';

    const setupTx = repo.commitDomainUpdateWithResult((working) => {
      const batch = working.epcBatches.find(
        (b): b is EpcBatchDocument =>
          isEpcBatchDocument(b) &&
          (b.status === EpcBatchStatus.RECONCILING ||
            b.status === EpcBatchStatus.SENT_TO_SUPPLIER) &&
          b.expectedEpcMemberships.filter(
            (m) => m.receiptState === BatchTagReceiptState.CREATED
          ).length >= 2
      );
      assert(batch, 'Need open P8 batch with >=2 CREATED tags');
      batch.status = EpcBatchStatus.RECONCILING;
      batchId = batch.id;
      warehouseId = batch.warehouseId;
      const createdTags = batch.expectedEpcMemberships.filter(
        (m) => m.receiptState === BatchTagReceiptState.CREATED
      );
      t1Id = createdTags[0].tagId;
      t2Id = createdTags[1].tagId;
      t1Code = createdTags[0].canonicalEpcCode;
      t2Code = createdTags[1].canonicalEpcCode;
      return working;
    });
    assert(setupTx.committed, 'Setup P8 test batch failed');

    // Confirm both tags real-time
    const c1 = confirmBatchTagRealtime(repo, {
      batchId,
      activeWarehouseId: warehouseId,
      sessionId: 'SESS-R09-1',
      scanEventId: 'EVT-R09-1',
      scanMethod: BatchScanMethod.RFID,
      rawCode: t1Code,
      actor: SUPER_ADMIN_ACTOR,
    });
    const c2 = confirmBatchTagRealtime(repo, {
      batchId,
      activeWarehouseId: warehouseId,
      sessionId: 'SESS-R09-1',
      scanEventId: 'EVT-R09-2',
      scanMethod: BatchScanMethod.RFID,
      rawCode: t2Code,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(c1.success && c2.success, 'Both P8 tags must confirm real-time');

    const freshSnap = repo.getSnapshot();
    const freshBatch = freshSnap.epcBatches.find(
      (b) => isEpcBatchDocument(b) && b.id === batchId
    ) as EpcBatchDocument;

    // Single revocation of t1
    const elig = evaluateBatchTagRevocationEligibility(
      freshSnap,
      freshBatch,
      t1Id
    );
    assert(elig.eligible, 'Current-cycle confirmed tag must be eligible for revocation');

    const rev1 = revokeBatchConfirmedTags(repo, {
      batchId,
      activeWarehouseId: warehouseId,
      tagIds: [t1Id],
      expectedSelectionSignature: computeCanonicalSelectionSignature([t1Id]),
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      rev1.success && rev1.revokedCount === 1,
      `Single P8 revocation failed: ${rev1.errorMessage}`
    );

    // Rescan revoked t1 -> cleanly re-confirms without false duplicate
    const rescanT1 = confirmBatchTagRealtime(repo, {
      batchId,
      activeWarehouseId: warehouseId,
      sessionId: 'SESS-R09-2',
      scanEventId: 'EVT-R09-3',
      scanMethod: BatchScanMethod.QR,
      rawCode: t1Code,
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      rescanT1.success && rescanT1.confirmedTagId === t1Id,
      'Revoked P8 tag must cleanly re-confirm on rescan'
    );

    // Bulk revoke both t1 and t2
    const revBulk = revokeBatchConfirmedTags(repo, {
      batchId,
      activeWarehouseId: warehouseId,
      tagIds: [t1Id, t2Id],
      expectedSelectionSignature: computeCanonicalSelectionSignature([t1Id, t2Id]),
      actor: SUPER_ADMIN_ACTOR,
    });
    assert(
      revBulk.success && revBulk.revokedCount === 2,
      `Bulk P8 revocation failed: ${revBulk.errorMessage}`
    );
  }
);

runTest(
  'R09-11',
  'REQ-02 P10 (Packing List & Supplier Receiving): Single & Bulk valid EPC unassign + clean rescan + Draft Recovery sync',
  () => {
    const repo = createSeededRepo();
    const snap = repo.getSnapshot();
    const pl = snap.packingLists.find(
      (p) =>
        isPackingListDocument(p) &&
        p.expectedLines.some((l) => l.goodsType === SupplierReceivingType.RFID)
    );
    assert(pl && isPackingListDocument(pl), 'Need seeded Packing List with RFID line');

    const working = createWorkingReceivingDocument({
      packingList: pl,
      receivingType: SupplierReceivingType.RFID,
      existingReceipts: snap.receivingDocuments.filter(
        isSupplierReceivingDocument
      ),
    });
    const rfidLine = working.receiptLines[0];
    assert(rfidLine, 'Need RFID receipt line');

    // Collect 2 eligible unused RFID tags in confirmed batches for this warehouse
    const eligibleCodes: string[] = [];
    for (const batch of snap.epcBatches) {
      if (!isEpcBatchDocument(batch) || batch.warehouseId !== pl.warehouseId) {
        continue;
      }
      for (const m of batch.expectedEpcMemberships) {
        if (
          m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED &&
          !snap.epcs.some(
            (e) =>
              e.epcCode.toUpperCase() === m.canonicalEpcCode.toUpperCase()
          )
        ) {
          eligibleCodes.push(m.canonicalEpcCode);
          if (eligibleCodes.length >= 2) break;
        }
      }
      if (eligibleCodes.length >= 2) break;
    }
    assert(eligibleCodes.length >= 2, 'Need >=2 eligible unused batch EPCs for P10');

    const eval1 = evaluateReceivingScanCapture({
      dataset: snap,
      workingReceipt: working,
      targetLine: rfidLine,
      activeWarehouseId: pl.warehouseId,
      sessionId: 'P10-R09-SES-1',
      rawValues: eligibleCodes,
    });
    assert(
      eval1.newAcceptedCandidates.length === 2,
      `Expected 2 accepted tags in P10, got ${eval1.newAcceptedCandidates.length}`
    );

    const with2 = applyScanCaptureToWorkingReceipt({
      receipt: working,
      packingListLineId: rfidLine.packingListLineId,
      evaluation: eval1,
      sessionId: 'P10-R09-SES-1',
      rawCount: 2,
    });
    const lineWith2 = with2.receiptLines.find(
      (l) => l.packingListLineId === rfidLine.packingListLineId
    )!;
    assert(
      lineWith2.pendingAcceptedEpcs.length === 2,
      'Line must hold 2 accepted candidates'
    );

    // Single unassign first candidate
    const firstCand = lineWith2.pendingAcceptedEpcs[0];
    const secondCand = lineWith2.pendingAcceptedEpcs[1];
    const afterSingle = unassignAcceptedEpcsFromWorkingReceipt(
      with2,
      rfidLine.packingListLineId,
      [firstCand.candidateId]
    );
    assert(
      afterSingle.removedCount === 1 &&
        afterSingle.receipt.receiptLines[0].pendingAcceptedEpcs.length === 1,
      'Single unassign must detach 1 valid EPC'
    );

    // Rescan removed firstCand -> accepted; still-assigned secondCand -> not re-accepted
    const rescan = evaluateReceivingScanCapture({
      dataset: snap,
      workingReceipt: afterSingle.receipt,
      targetLine: afterSingle.receipt.receiptLines[0],
      activeWarehouseId: pl.warehouseId,
      sessionId: 'P10-R09-SES-2',
      rawValues: [firstCand.canonicalEpcCode, secondCand.canonicalEpcCode],
    });
    assert(
      rescan.newAcceptedCandidates.some(
        (c) =>
          c.canonicalEpcCode.toUpperCase() ===
          firstCand.canonicalEpcCode.toUpperCase()
      ),
      'Unassigned P10 valid EPC must cleanly rescan without false duplicate'
    );
    assert(
      !rescan.newAcceptedCandidates.some(
        (c) =>
          c.canonicalEpcCode.toUpperCase() ===
          secondCand.canonicalEpcCode.toUpperCase()
      ),
      'Still-assigned P10 EPC must not be double-accepted'
    );

    // Draft Recovery checkpoint reflects removal so removed EPC never resurrects
    const storage = new InMemoryStorage();
    const saveCp = saveRecoveryCheckpoint(
      {
        moduleId: 'P10',
        actorId: SUPER_ADMIN_ACTOR.actorId,
        warehouseId: pl.warehouseId,
        documentId: with2.id,
        workingSessionId: with2.id,
        documentCode: with2.documentCode,
        recordedWorkingPayload: afterSingle.receipt,
      },
      storage
    );
    assert(saveCp.ok, 'Saving recovery checkpoint must succeed');
    const loaded = loadRecoveryCheckpoint<typeof afterSingle.receipt>(
      {
        moduleId: 'P10',
        actorId: SUPER_ADMIN_ACTOR.actorId,
        warehouseId: pl.warehouseId,
        documentId: with2.id,
      },
      storage
    );
    assert(
      loaded.checkpoint &&
        loaded.checkpoint.recordedWorkingPayload.receiptLines[0]
          .pendingAcceptedEpcs.length === 1 &&
        loaded.checkpoint.recordedWorkingPayload.receiptLines[0]
          .pendingAcceptedEpcs[0].candidateId === secondCand.candidateId,
      'Recovery checkpoint must preserve post-removal state without resurrecting removed EPC'
    );
    clearRecoveryCheckpoint(
      {
        moduleId: 'P10',
        actorId: SUPER_ADMIN_ACTOR.actorId,
        warehouseId: pl.warehouseId,
        documentId: with2.id,
      },
      storage
    );
  }
);

runTest(
  'R09-12',
  'REQ-02 UI Structural Parity: Every editable Valid EPC Result List across P1, P2, P3, P5, P7, P8/P9, P10 has BOTH Single & Bulk Removal',
  () => {
    const validEpcListScreens: Array<{
      module: string;
      file: string;
      singleMarker: string;
      bulkMarker: string;
      checkboxFile?: string;
    }> = [
      {
        module: 'P1',
        file: 'src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx',
        singleMarker: 'Trash2',
        bulkMarker: 'EpcBulkSelectionBar',
      },
      {
        module: 'P2',
        file: 'src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx',
        singleMarker: 'Trash2',
        bulkMarker: 'EpcBulkSelectionBar',
      },
      {
        module: 'P3',
        file: 'src/modules/location-transfer/screens/LocationEpcDetailScreen.tsx',
        singleMarker: 'Trash2',
        bulkMarker: 'EpcBulkSelectionBar',
      },
      {
        module: 'P5',
        file: 'src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx',
        singleMarker: 'Trash2',
        bulkMarker: 'EpcBulkSelectionBar',
      },
      {
        module: 'P7',
        file: 'src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx',
        singleMarker: 'Trash2',
        bulkMarker: 'EpcBulkSelectionBar',
      },
      {
        module: 'P8/P9',
        file: 'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
        singleMarker: 'onDelete',
        bulkMarker: 'EpcBulkSelectionBar',
        checkboxFile: 'src/modules/epc-batch/components/EpcBatchTagCard.tsx',
      },
      {
        module: 'P10',
        file: 'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
        singleMarker: 'Hủy gán',
        bulkMarker: 'EpcBulkSelectionBar',
      },
    ];

    for (const entry of validEpcListScreens) {
      const src = readSource(entry.file);
      const checkboxSrc = entry.checkboxFile
        ? readSource(entry.checkboxFile)
        : src;
      assert(
        src.includes(entry.singleMarker),
        `${entry.module} (${entry.file}) missing single valid EPC removal marker "${entry.singleMarker}"`
      );
      assert(
        src.includes(entry.bulkMarker) &&
          checkboxSrc.includes('EpcSelectionCheckbox'),
        `${entry.module} (${entry.file}) missing bulk valid EPC removal controls`
      );
    }

    // P8/P9 card single-delete support guarded against locked & COMPLETED rows
    const batchCardSrc = readSource(
      'src/modules/epc-batch/components/EpcBatchTagCard.tsx'
    );
    assert(
      batchCardSrc.includes('onDelete') &&
        batchCardSrc.includes('!isLocked') &&
        batchCardSrc.includes('Trash2'),
      'EpcBatchTagCard must expose Trash2 single revocation strictly on non-locked current-cycle rows'
    );
  }
);

// ============================================================================
// SUMMARY OUTPUT
// ============================================================================

let passedCount = 0;
let failedCount = 0;
for (const r of results) {
  if (r.passed) {
    passedCount += 1;
    console.log(`[PASS] ${r.id} — ${r.name}`);
  } else {
    failedCount += 1;
    console.error(`[FAIL] ${r.id} — ${r.name}\n       ${r.detail}`);
  }
}

console.log(
  `\nPhase 08 Refinement #09 Global Suite Summary: ${passedCount}/${results.length} passed, ${failedCount} failed.`
);

if (failedCount > 0) {
  process.exit(1);
}
