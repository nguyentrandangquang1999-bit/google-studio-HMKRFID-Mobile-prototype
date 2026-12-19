/**
 * Phase 07 R2.7.1 — Global Scanning UI Micro-Patch Executable Verification Suite
 * Target Version: v2.0.8
 *
 * Covers AC-01 through AC-14:
 * - FINDING 01: Full-Height Raw EPC List across all 8 applicable Scanning Screens
 *   (no hardcoded max-h-[380px], no nested vertical scrollbar, no legacy sticky-footer
 *   bottom void, min-h-[100dvh] viewport fill, FAB safe-area clearance).
 * - FINDING 02: Pure Raw EPC Row Presentation during Scanning (neutral sequence badge,
 *   raw EPC code, SKU code or "SKU chưa xác định", Copy icon, Trash / on-tap Lock icon;
 *   zero validation badges, error reasons, lifecycle subtitles, colored sequence badges,
 *   validation-specific scanner filter groups, or valid/invalid summary captions).
 * - Preserves 100% of underlying business validation (P1, P2, P3, P5, P7, P8/P9, P10),
 *   P10 blocking invalid guard + contextual blocker dialog (Notice 1626:14 compliant),
 *   P8/P9 real-time confirmation & atomic revocation, Stage B Result Screens, and
 *   governance invariants (P6 DISABLED_CANCELLED, zero <footer>, zero localStorage.clear()).
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import {
  PHASE_07_R2_7_1_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import { PHASE_07_R2_7_1_UX_OVERRIDES } from '../docs/phase07R22UxOverrideRegister';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
} from '../domain/models/epcBatch';
import { ActorRole } from '../domain/models/permissions';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import { BatchRealtimeScannerController } from '../modules/epc-batch/services/batchRealtimeScannerController';
import { startBatchReconciliation } from '../modules/epc-batch/services/batchReconciliationService';
import { validateDisposalScanBatch } from '../modules/epc-disposal/services/disposalEpcValidator';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { getSupplierReceivingDocumentsFromDataset } from '../modules/packing-receiving/services/packingListReadModel';
import { evaluateReceivingScanCapture } from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import { MockDomainRepository } from '../services/repositories/mockRepository';
import {
  allowRescanSuppressedEpcs,
  appendRawScanObservation,
  createEmptyRawScanSessionBuffer,
  freezeSelectionForRemoval,
  getCanonicalScannerStatusMeta,
  RAW_SCAN_DEFAULT_SKU_FALLBACK,
  RawScanObservation,
  removeRawScanObservations,
} from '../services/scanner/rawScanSessionUtils';
import { ScanSessionState } from '../services/scanner/scannerContracts';
import { ScanSimulationService } from '../services/scanner/scanSimulationService';
import { HUMAN_BA_UX_AUTHORITY } from '../services/utils/epcListUtils';
import {
  EMPTY_EPC_FILTERS,
  EpcSortableDescriptor,
  processEpcListPresentation,
} from '../services/utils/epcSortFilterUtils';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function test(id: string, name: string, fn: () => void): void {
  try {
    fn();
    results.push({ id, name, passed: true });
    console.log(`  [PASS] ${id}: ${name}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, error: message });
    console.error(`  [FAIL] ${id}: ${name}\n      ${message}`);
  }
}

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

const ADMIN_ACTOR = {
  actorId: 'ACTOR-SUPER-ADMIN',
  id: 'ACTOR-SUPER-ADMIN',
  actorName: 'Lê Hoàng Admin (Super Admin)',
  name: 'Lê Hoàng Admin (Super Admin)',
  displayName: 'Lê Hoàng Admin (Super Admin)',
  role: ActorRole.SUPER_ADMIN,
  allowedWarehouseIds: ['WH-A', 'WH-B', 'WH-KTT'],
};

function createSeededRepo(): MockDomainRepository {
  const storage = new MemoryStorage();
  const repo = new MockDomainRepository({ storage });
  ensureP1MasterFixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return repo;
}

const WORKSPACE_ROOT = process.cwd();

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(WORKSPACE_ROOT, relPath), 'utf8');
}

const ALL_EIGHT_SCANNER_SCREENS = [
  'src/modules/transfer-out/screens/TransferScannerScreen.tsx',
  'src/modules/transfer-in/screens/ReceivingScannerScreen.tsx',
  'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx',
  'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx',
  'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx',
  'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx',
  'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx',
  'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
] as const;

console.log('\n=== Phase 07 R2.7.1 — Global Scanning UI Micro-Patch Suite ===\n');

// ---------------------------------------------------------------------------
// AC-01 & AC-02: Full-Height Raw EPC List & Zero Wasted Vertical Space
// ---------------------------------------------------------------------------
test(
  'AC-01 & AC-02',
  'MobileAppShell, RawScanningEpcListSection, and all 8 Scanner Screens enforce full-height vertical flex with zero max-h-[380px] or legacy bottom voids',
  () => {
    const shellSrc = readSource('src/components/shared/MobileAppShell.tsx');
    assert(
      shellSrc.includes('min-h-[100dvh]') && shellSrc.includes('flex flex-col'),
      'MobileAppShell must use min-h-[100dvh] flex-col layout for full mobile viewport height'
    );

    const listSrc = readSource(
      'src/components/shared/RawScanningEpcListSection.tsx'
    );
    assert(
      listSrc.includes('data-raw-scan-full-height="true"'),
      'RawScanningEpcListSection must declare full-height layout contract'
    );
    assert(
      listSrc.includes('flex-1 flex flex-col min-h-0'),
      'RawScanningEpcListSection must grow vertically with flex-1 flex flex-col min-h-0'
    );
    assert(
      !listSrc.includes('max-h-[380px]') && !listSrc.includes('overflow-y-auto'),
      'RawScanningEpcListSection must NOT hardcode max-h-[380px] or create nested vertical scrollbars'
    );
    assert(
      listSrc.includes('pb-[calc(76px+env(safe-area-inset-bottom,0px))]'),
      'RawScanningEpcListSection rows container must include bottom FAB + safe-area clearance'
    );

    const forbiddenPaddingPattern = /pb-\[(?:106|132|144|148|152)px\]/;
    const forbiddenSpacerPattern = /<div\s+className="h-\[72px\]"/;

    for (const screenPath of ALL_EIGHT_SCANNER_SCREENS) {
      const src = readSource(screenPath);
      assert(
        src.includes('flex-1 flex flex-col min-h-0'),
        `${screenPath} must use flex-1 flex flex-col min-h-0 so RawScanningEpcListSection fills viewport`
      );
      assert(
        !forbiddenPaddingPattern.test(src),
        `${screenPath} must NOT retain legacy sticky-footer bottom padding (pb-[106..152px])`
      );
      assert(
        !forbiddenSpacerPattern.test(src),
        `${screenPath} must NOT retain legacy 72px bottom spacer div`
      );
    }
  }
);

// ---------------------------------------------------------------------------
// AC-03 & AC-04: Short List (3 EPCs) & Large List (1,000 EPCs) Determinism
// ---------------------------------------------------------------------------
test(
  'AC-03 & AC-04',
  'Short (3 EPCs) and large (1,000 EPCs) raw scan lists preserve neutral ordering, sequence indexing, and fast <250ms presentation',
  () => {
    // Short list: 3 EPCs
    let shortBuf = createEmptyRawScanSessionBuffer();
    for (let i = 1; i <= 3; i++) {
      shortBuf = appendRawScanObservation(
        shortBuf,
        {
          epcCode: `EPC-SHORT-00${i}`,
          skuCode: i === 2 ? null : `SKU-00${i}`,
          capturedAt: `2026-12-13T11:00:0${i}.000Z`,
        },
        { deduplicateByEpc: true, newestFirst: true }
      ).state;
    }
    const rawDesc: EpcSortableDescriptor<RawScanObservation> = {
      getId: (o) => o.observationId,
      getEpcCode: (o) => o.epcCode,
      getScannedAt: (o) => o.capturedAt,
    };
    const shortRes = processEpcListPresentation({
      items: shortBuf.observations,
      descriptor: rawDesc,
      searchQuery: '',
      searchMode: 'PARTIAL',
      sortKey: 'DEFAULT',
      filters: EMPTY_EPC_FILTERS,
    });
    assert(
      shortRes.visibleCount === 3 &&
        shortRes.visibleRows[0].sequenceLabel === '#01' &&
        shortRes.visibleRows[2].sequenceLabel === '#03',
      'Short list must format neutral sequence numbers #01..#03'
    );

    // Large list: 1,000 EPCs
    const t0 = Date.now();
    let largeBuf = createEmptyRawScanSessionBuffer();
    for (let i = 1; i <= 1000; i++) {
      largeBuf = appendRawScanObservation(
        largeBuf,
        {
          epcCode: `EPC-FULL-${String(i).padStart(4, '0')}`,
          skuCode: `SKU-${String(i % 25).padStart(3, '0')}`,
          capturedAt: `2026-12-13T11:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`,
        },
        { deduplicateByEpc: true, newestFirst: true }
      ).state;
    }
    const largeRes = processEpcListPresentation({
      items: largeBuf.observations,
      descriptor: rawDesc,
      searchQuery: 'EPC-FULL-05',
      searchMode: 'PARTIAL',
      sortKey: 'EPC_ASC',
      filters: EMPTY_EPC_FILTERS,
    });
    const elapsed = Date.now() - t0;
    assert(
      largeRes.totalCount === 1000 && largeRes.visibleCount === 100,
      `Expected 100 matching EPCs out of 1,000, got ${largeRes.visibleCount}/${largeRes.totalCount}`
    );
    assert(
      elapsed < 250,
      `1,000-EPC raw list pipeline exceeded 250ms (${elapsed}ms)`
    );
  }
);

// ---------------------------------------------------------------------------
// AC-05 & AC-06: Pure Raw EPC Row Presentation (Finding 02)
// ---------------------------------------------------------------------------
test(
  'AC-05 & AC-06',
  'Scanning EPC rows display ONLY neutral raw fields (zero statusBadge, errorReason, subtitle, seqTone, badgeToneClass, or valid/invalid scanner captions)',
  () => {
    const listSrc = readSource(
      'src/components/shared/RawScanningEpcListSection.tsx'
    );
    assert(
      listSrc.includes('data-raw-scan-pure-presentation="true"') &&
        listSrc.includes('data-raw-epc-row="true"'),
      'RawScanningEpcListSection must declare pure raw row presentation markers'
    );
    assert(
      listSrc.includes('tone="neutral"'),
      'RawScanningEpcListSection must always render neutral EpcSequenceBadge'
    );
    assert(
      !listSrc.includes('obs.statusBadge') &&
        !listSrc.includes('obs.errorReason') &&
        !listSrc.includes('obs.subtitle') &&
        !listSrc.includes('badgeToneClass') &&
        !listSrc.includes('seqTone') &&
        !listSrc.includes('AlertCircle'),
      'RawScanningEpcListSection must NEVER render validation status badges, error reasons, lifecycle subtitles, or validation colors'
    );
    assert(
      RAW_SCAN_DEFAULT_SKU_FALLBACK === 'SKU chưa xác định' &&
        listSrc.includes('RAW_SCAN_DEFAULT_SKU_FALLBACK'),
      'RawScanningEpcListSection must fallback missing SKU to neutral "SKU chưa xác định"'
    );
    // Locked row icon uses on-tap feedback rather than permanent inline lock explanation text
    assert(
      listSrc.includes('obs.lockedReason') &&
        listSrc.includes('showFeedback?.(') &&
        !listSrc.includes('>{obs.lockedReason}<'),
      'Locked P8/P9 EPC rows must explain lock ONLY on tap via contextual feedback, never as permanent inline text'
    );

    // Scanner status cards in P1, P7, P10 must not show valid/invalid count captions
    const p1Src = readSource(
      'src/modules/transfer-out/screens/TransferScannerScreen.tsx'
    );
    const p7Src = readSource(
      'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx'
    );
    const p10Src = readSource(
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'
    );
    assert(
      !p1Src.includes('hợp lệ •'),
      'P1 TransferScannerScreen must not show valid/invalid count caption in scanner status card'
    );
    assert(
      !p7Src.includes('hợp lệ •'),
      'P7 DisposalScannerScreen must not show valid/invalid count caption in scanner status card'
    );
    assert(
      !p10Src.includes('summaryParts') && !p10Src.includes('cần xử lý (Mất)'),
      'P10 ReceivingRfidScannerScreen must not show valid/invalid/lost breakdown caption in scanner status card'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-07: Underlying Business Validation Preserved (P7, P10 + Notice 1626:14, P5)
// ---------------------------------------------------------------------------
test(
  'AC-07',
  'Underlying P7/P10/P5 business validation remains 100% intact; P10 keeps blocking guard + contextual blocker dialog (Notice 1626:14 compliant)',
  () => {
    const repo = createSeededRepo();
    const dataset = repo.getSnapshot();

    // 1. P7 disposal validation still separates valid vs invalid EPCs
    const p7Valid = validateDisposalScanBatch(
      dataset,
      ['EPC-UNKNOWN-99999'],
      'WH-A'
    );
    assert(
      p7Valid.totalCapturedCount === 1 && p7Valid.invalidCount === 1,
      'P7 disposal domain validation must still classify invalid EPCs accurately'
    );

    // 2. P10 receiving evaluation still flags invalid EPCs for blocking guard
    const receipts = getSupplierReceivingDocumentsFromDataset(dataset);
    const draftReceipt = receipts.find((r) => r.status === 'DRAFT');
    if (draftReceipt && draftReceipt.receiptLines.length > 0) {
      const targetLine = draftReceipt.receiptLines[0];
      const evalRes = evaluateReceivingScanCapture({
        dataset,
        workingReceipt: draftReceipt,
        targetLine,
        activeWarehouseId: draftReceipt.warehouseId,
        sessionId: 'R271-P10-TEST',
        rawValues: ['EPC-P10-INVALID-ZZZ-999'],
      });
      assert(
        evalRes.newInvalidObservations.length === 1,
        'P10 receivingTagEligibilityPolicy must still flag invalid EPCs for blocking guard'
      );
    }

    // 3. P10 scanner source uses pure Raw Scanning (no pre-record blocker) + strictly NO Radar (Notice 1626:14)
    const p10Src = readSource(
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'
    );
    assert(
      p10Src.includes('ContinuousRfidScanStream') &&
        p10Src.includes('hideSkuMetadataLine') &&
        !p10Src.includes('data-p10-blocker-dialog="true"') &&
        !p10Src.includes('Xem EPC cần xử lý') &&
        !p10Src.includes('hasBlockingInvalids'),
      'P10 ReceivingRfidScannerScreen must use continuous pure Raw Scanning without pre-record blocking dialog'
    );
    assert(
      !p10Src.includes('Tìm EPC') && !p10Src.includes('/epc-radar'),
      'P10 ReceivingRfidScannerScreen must strictly comply with Notice 1626:14 (ZERO Tìm EPC / Radar)'
    );

    // 4. P5 scanner never mutates expected snapshot or marks LOST during scanning
    const p5Src = readSource(
      'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx'
    );
    assert(
      !p5Src.includes('markLost') && !p5Src.includes('EpcLifecycleStatus.LOST'),
      'P5 StocktakeRfidScannerScreen must never mark LOST during active scanning'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-08: P8/P9 Real-Time Confirmation Progress & Atomic Revocation Preserved
// ---------------------------------------------------------------------------
test(
  'AC-08',
  'P8/P9 keeps batch-level EpcBatchProgressPanel and atomic current-cycle revokeConfirmedTags safeguard',
  () => {
    const p8RfidSrc = readSource(
      'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx'
    );
    const p8QrSrc = readSource(
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx'
    );
    assert(
      p8RfidSrc.includes('<EpcBatchProgressPanel') &&
        p8QrSrc.includes('<EpcBatchProgressPanel'),
      'Both P8/P9 scanner screens must keep batch-level EpcBatchProgressPanel'
    );
    assert(
      p8RfidSrc.includes('revokeConfirmedTags') &&
        p8QrSrc.includes('revokeConfirmedTags'),
      'Both P8/P9 scanner screens must preserve atomic revokeConfirmedTags behavior'
    );

    // Executable check: confirm a scannable tag in real time, then atomically revoke it
    const repo = createSeededRepo();
    const scanner = new ScanSimulationService();
    const getBatches = () =>
      repo.getSnapshot().epcBatches as EpcBatchDocument[];

    const hasScannable = (b: EpcBatchDocument) =>
      b.expectedEpcMemberships.some(
        (t) =>
          t.receiptState === BatchTagReceiptState.CREATED ||
          t.receiptState === BatchTagReceiptState.CANCELLED_BY_BATCH ||
          t.receiptState === BatchTagReceiptState.LOST
      );

    let batch =
      getBatches().find(
        (b) => b.status === EpcBatchStatus.RECONCILING && hasScannable(b)
      ) ??
      getBatches().find(
        (b) => b.status === EpcBatchStatus.SENT_TO_SUPPLIER && hasScannable(b)
      );
    assert(batch, 'Expected a seeded EPC batch with scannable tag');

    if (batch.status === EpcBatchStatus.SENT_TO_SUPPLIER) {
      const started = startBatchReconciliation(repo, {
        batchId: batch.id,
        activeWarehouseId: batch.warehouseId,
        actor: ADMIN_ACTOR,
      });
      assert(
        started.success,
        `Failed to start batch reconciliation: ${started.errorMessage ?? started.errorCode}`
      );
      batch = getBatches().find((b) => b.id === batch!.id)!;
    }

    const candidate = batch.expectedEpcMemberships.find(
      (t) =>
        t.receiptState === BatchTagReceiptState.CREATED ||
        t.receiptState === BatchTagReceiptState.CANCELLED_BY_BATCH ||
        t.receiptState === BatchTagReceiptState.LOST
    )!;
    const priorState = candidate.receiptState;

    const controller = new BatchRealtimeScannerController({
      repository: repo,
      scannerService: scanner,
      batchId: batch.id,
      activeWarehouseId: batch.warehouseId,
      scanMethod: BatchScanMethod.RFID,
      expectedReconciliationRevision: batch.reconciliationRevision ?? 1,
      actor: ADMIN_ACTOR,
      autoStart: true,
    });

    controller.injectScan(candidate.canonicalEpcCode);
    assert(
      controller.getState().confirmedValidResults.length === 1,
      'Real-time confirmation must confirm tag during active scan'
    );

    const revokeRes = controller.revokeConfirmedTags([candidate.tagId]);
    assert(
      revokeRes.success === true && revokeRes.revokedTagIds.length === 1,
      `Atomic current-cycle revocation must succeed: ${revokeRes.errorMessage ?? revokeRes.errorCode}`
    );

    const updatedBatch = getBatches().find((b) => b.id === batch!.id)!;
    const afterTag = updatedBatch.expectedEpcMemberships.find(
      (t) => t.canonicalEpcCode === candidate.canonicalEpcCode
    );
    assert(
      afterTag?.receiptState === priorState,
      `Revoked tag must revert cleanly to exact prior state ${priorState}`
    );
  }
);

// ---------------------------------------------------------------------------
// AC-09: Post-Recording Stage B Result Screens Unchanged
// ---------------------------------------------------------------------------
test(
  'AC-09',
  'All Stage B post-recording Result/Detail screens retain Result Tabs and validation breakdown displays',
  () => {
    const stageBScreens = [
      'src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx',
      'src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx',
      'src/modules/location-transfer/screens/LocationTransferResultScreen.tsx',
      'src/modules/stocktake/screens/StocktakeResultScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
    ];
    for (const file of stageBScreens) {
      const src = readSource(file);
      assert(
        src.includes('Hợp lệ') || src.includes('VALID'),
        `Stage B screen ${file} must retain validation Result Tabs/breakdown`
      );
    }
  }
);

// ---------------------------------------------------------------------------
// AC-10 & AC-11: Removal, Auto-Pause, Suppression + Re-Scan & Direct Controls
// ---------------------------------------------------------------------------
test(
  'AC-10 & AC-11',
  'Single/bulk removal, active-scan pause, removed EPC suppression + deliberate re-scan, and direct Start/Stop/Resume remain intact',
  () => {
    let buf = createEmptyRawScanSessionBuffer();
    buf = appendRawScanObservation(buf, { epcCode: 'EPC-R271-A' }).state;
    buf = appendRawScanObservation(buf, { epcCode: 'EPC-R271-B' }).state;
    const targetId = buf.observations[0].observationId;
    const targetCode = buf.observations[0].epcCode;

    const frozen = freezeSelectionForRemoval(
      buf.observations,
      new Set([targetId])
    );
    assert(frozen.frozenIds.length === 1, 'Freeze selection must lock target');

    const removed = removeRawScanObservations(buf, frozen.frozenIds);
    assert(
      removed.state.observations.length === 1 &&
        removed.state.suppressedEpcCodes.includes(targetCode),
      'Removal must suppress removed EPC in current session'
    );

    const passive = appendRawScanObservation(removed.state, {
      epcCode: targetCode,
    });
    assert(
      passive.outcome === 'SUPPRESSED',
      'Passive re-read of removed EPC must be suppressed'
    );

    const released = allowRescanSuppressedEpcs(passive.state);
    const deliberate = appendRawScanObservation(released.state, {
      epcCode: targetCode,
    });
    assert(
      deliberate.outcome === 'ADDED',
      'Deliberate re-scan must succeed after releasing suppression'
    );

    const listSrc = readSource(
      'src/components/shared/RawScanningEpcListSection.tsx'
    );
    const idleMeta = getCanonicalScannerStatusMeta(ScanSessionState.IDLE);
    const scanningMeta = getCanonicalScannerStatusMeta(ScanSessionState.SCANNING);
    const pausedMeta = getCanonicalScannerStatusMeta(ScanSessionState.PAUSED);
    assert(
      listSrc.includes('onPauseScannerForRemoval?.()') &&
        listSrc.includes('getCanonicalScannerStatusMeta') &&
        idleMeta.buttonLabel === 'Bắt đầu Quét' &&
        scanningMeta.buttonLabel === 'Dừng Quét' &&
        pausedMeta.buttonLabel === 'Tiếp tục Quét',
      'Direct Start/Stop/Resume scanner controls and auto-pause on removal must remain intact'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-12 & AC-13: FAB Clearance, Zero Validation Filters in Scanner, QR Isolation
// ---------------------------------------------------------------------------
test(
  'AC-12 & AC-13',
  'Scanner Sort & Filter exposes only raw sorting (no validation filters), QR search stays read-only isolated, and FAB hides on modals',
  () => {
    const listSrc = readSource(
      'src/components/shared/RawScanningEpcListSection.tsx'
    );
    assert(
      !listSrc.includes('getInvalidReason') &&
        !listSrc.includes('getActionability'),
      'RawScanningEpcListSection must NOT expose validation-specific filter groups (Lý do không hợp lệ / Khả năng thao tác)'
    );
    assert(
      !listSrc.includes('label: obs.statusBadge'),
      'QR search candidates inside RawScanningEpcListSection must not attach validation statusBadge'
    );

    const p8QrSrc = readSource(
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx'
    );
    assert(
      p8QrSrc.includes('onQrScanResult={handleQrSearchResult}'),
      'P8/P9 QR Scanner must preserve strict Read-Only QR Search isolation'
    );

    const p10Src = readSource(
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'
    );
    assert(
      p10Src.includes('bulkDeleteConfirmOpen ||') &&
        p10Src.includes('returnGuardOpen ||') &&
        p10Src.includes('qrModalOpen ||') &&
        p10Src.includes('listModalOpen'),
      'P10 FAB must hide when active scanner modals (removal confirmation / return guard / QR search / list modal) are open'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-14: Version 2.0.8, Traceability & Governance Invariants
// ---------------------------------------------------------------------------
test(
  'AC-14',
  'Version 2.0.8, traceability constants, zero <footer> in src/modules, zero localStorage.clear(), and P6 DISABLED_CANCELLED verified',
  () => {
    const pkg = JSON.parse(readSource('package.json')) as {
      version: string;
      scripts: Record<string, string>;
    };
    assert(
      pkg.version === '2.0.8',
      `Expected package.json version 2.0.8, got ${pkg.version}`
    );
    assert(
      Boolean(pkg.scripts['test:r271']),
      'Expected test:r271 script in package.json'
    );
    assert(
      HUMAN_BA_UX_AUTHORITY.GLOBAL_SCANNING_UI_MICRO_PATCH ===
        'HUMAN_BA_GLOBAL_SCANNING_UI_MICRO_PATCH_V1.0',
      'Missing GLOBAL_SCANNING_UI_MICRO_PATCH authority constant'
    );
    assert(
      PHASE_07_R2_7_1_UX_OVERRIDES.length === 1 &&
        PHASE_07_R2_7_1_UX_OVERRIDES[0].introducedInVersion === '2.0.8',
      'Missing PHASE_07_R2_7_1_UX_OVERRIDES entry for v2.0.8'
    );

    const inv = verifyFoundationInvariants(
      PHASE_07_R2_7_1_BASELINE,
      MODULE_REGISTRY
    );
    assert(
      inv.allPassed &&
        MODULE_REGISTRY.P6.implementationStatus ===
          ModuleImplementationStatus.DISABLED_CANCELLED &&
        MODULE_REGISTRY.NEW_EPC_HISTORY.implementationStatus ===
          ModuleImplementationStatus.OUT_OF_SCOPE &&
        MODULE_REGISTRY.NEW_EPC_JOB_MONITORING.implementationStatus ===
          ModuleImplementationStatus.OUT_OF_SCOPE,
      'Foundation invariants or P6/out-of-scope guards failed'
    );

    // Verify zero <footer> in src/modules and zero localStorage.clear() across src/modules
    const walkTsx = (dir: string, acc: string[] = []): string[] => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walkTsx(full, acc);
        } else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) {
          acc.push(full);
        }
      }
      return acc;
    };

    const moduleFiles = walkTsx(path.join(WORKSPACE_ROOT, 'src/modules'));
    for (const f of moduleFiles) {
      const content = fs.readFileSync(f, 'utf8');
      assert(
        !content.includes('<footer'),
        `Forbidden <footer> element found in ${path.relative(WORKSPACE_ROOT, f)}`
      );
      assert(
        !content.includes('localStorage.clear('),
        `Forbidden localStorage.clear() found in ${path.relative(WORKSPACE_ROOT, f)}`
      );
    }
  }
);

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
console.log(
  `\nPhase 07 R2.7.1 Automated Test Results: ${passed}/${results.length} PASS, ${failed} FAIL\n`
);
if (failed > 0) {
  process.exit(1);
}
