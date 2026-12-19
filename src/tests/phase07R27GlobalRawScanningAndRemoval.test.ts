/**
 * Phase 07 R2.7 — Global Raw Scanning UI Standardization & Single/Bulk EPC Removal During Scanning
 * Executable Automated Test Suite (AC-01 .. AC-25)
 *
 * Verifies:
 * - Góp ý #9.1 (HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0): Unified Raw Scanning List across all 8
 *   applicable scanning screens (P1, P2, P3, P5, P7, P8/P9 RFID, P8/P9 QR, P10), modeled on P3,
 *   while strictly preserving Result Tabs on Stage B Result/Detail/Summary screens.
 * - Góp ý #9.2 (HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0): Single Trash + Bulk Checkbox/FAB
 *   removal with mandatory Vietnamese confirmation dialogs, active-scan auto-pause, frozen
 *   selection snapshots, session-level removed EPC suppression + deliberate re-scan, P8/P9
 *   atomic current-cycle revocation & storage failure rollback, P10 Notice 1626:14 preservation,
 *   Read-Only QR Search isolation, Draft Recovery non-resurrection, 1,000-EPC performance, and
 *   v2.0.7 traceability.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import {
  PHASE_07_R2_7_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import {
  PHASE_07_R2_7_PROTOTYPE_POLICIES,
  PHASE_07_R2_7_SCANNER_COVERAGE_MATRIX,
  PHASE_07_R2_7_UX_OVERRIDES,
} from '../docs/phase07R22UxOverrideRegister';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
} from '../domain/models/epcBatch';
import { ActorRole } from '../domain/models/permissions';
import { StocktakeDocument, StocktakeStatus } from '../domain/models/stocktake';
import { TransferStatus } from '../domain/models/transfer';
import { LocationType } from '../domain/models/types';
import { MockDomainRepository } from '../services/repositories/mockRepository';
import {
  allowRescanSuppressedEpcs,
  appendRawScanObservation,
  createEmptyRawScanSessionBuffer,
  extractRetainedEpcCodes,
  freezeSelectionForRemoval,
  getCanonicalScannerStatusMeta,
  RAW_SCAN_DEFAULT_SKU_FALLBACK,
  reconcileRawScanRecoveryPayload,
  removeRawScanObservations,
  RawScanObservation,
} from '../services/scanner/rawScanSessionUtils';
import { ScanSessionState } from '../services/scanner/scannerContracts';
import { ScanSimulationService } from '../services/scanner/scanSimulationService';
import {
  DRAFT_RECOVERY_STORAGE_PREFIX,
  loadRecoveryCheckpoint,
  saveRecoveryCheckpoint,
} from '../services/recovery/draftRecoveryService';
import {
  computeSelectAllState,
  HUMAN_BA_UX_AUTHORITY,
  toggleSelectAllVisibleIds,
} from '../services/utils/epcListUtils';
import {
  EMPTY_EPC_FILTERS,
  EpcSortableDescriptor,
  processEpcListPresentation,
} from '../services/utils/epcSortFilterUtils';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import { BatchRealtimeScannerController } from '../modules/epc-batch/services/batchRealtimeScannerController';
import {
  evaluateBatchTagRevocationEligibility,
  startBatchReconciliation,
} from '../modules/epc-batch/services/batchReconciliationService';
import { validateDisposalScanBatch } from '../modules/epc-disposal/services/disposalEpcValidator';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { getSupplierReceivingDocumentsFromDataset } from '../modules/packing-receiving/services/packingListReadModel';
import { evaluateReceivingScanCapture } from '../modules/packing-receiving/services/receivingTagEligibilityPolicy';
import {
  createStocktakeDocument,
  recordAndAnalyzeStocktakeLocation,
} from '../modules/stocktake/services/stocktakeWorkflowService';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function assert(condition: unknown, message: string): void {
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
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, error: msg });
    console.error(`  [FAIL] ${id}: ${name} -> ${msg}`);
  }
}

const ROOT = process.cwd();

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function collectTsxFiles(dirRel: string): string[] {
  const full = path.join(ROOT, dirRel);
  const out: string[] = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const childRel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsxFiles(childRel));
    } else if (entry.name.endsWith('.tsx')) {
      out.push(childRel);
    }
  }
  return out;
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public failWrites = false;
  public clearCalled = false;

  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.clearCalled = true;
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new Error('QuotaExceededError: Simulated persistent storage failure');
    }
    this.map.set(key, value);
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

const APPLICABLE_SCANNER_FILES = [
  'src/modules/transfer-out/screens/TransferScannerScreen.tsx',
  'src/modules/transfer-in/screens/ReceivingScannerScreen.tsx',
  'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx',
  'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx',
  'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx',
  'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx',
  'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx',
  'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
] as const;

console.log(
  '\n=== Phase 07 R2.7 — Global Raw Scanning UI & Single/Bulk Removal Tests ===\n'
);

// ---------------------------------------------------------------------------
// AC-01: Unified Raw Scanning List across all 8 applicable scanner screens
// ---------------------------------------------------------------------------
test(
  'AC-01',
  'All 8 applicable scanner screens use RawScanningEpcListSection with ZERO Result Tabs and canonical scanner status wording',
  () => {
    for (const file of APPLICABLE_SCANNER_FILES) {
      const src = readSource(file);
      assert(
        src.includes('RawScanningEpcListSection'),
        `${file} must render RawScanningEpcListSection`
      );
      if (file.endsWith('EpcBatchQrScannerScreen.tsx')) {
        assert(
          src.includes('getCanonicalScannerStatusMeta'),
          `${file} must render canonical scanner status metadata`
        );
      } else {
        assert(
          src.includes('RawScannerStatusCard'),
          `${file} must render RawScannerStatusCard`
        );
      }
      assert(
        src.includes('GlobalFloatingActionMenu'),
        `${file} must preserve GlobalFloatingActionMenu`
      );
      // Must NOT render Result Tabs during scanning
      assert(
        !src.includes('TransferEpcResultTabs') &&
          !src.includes('EpcBatchResultTabs') &&
          !src.includes('LiveScannerTab'),
        `${file} must NOT contain Result Tabs during scanning`
      );
      assert(
        src.includes('onPauseScannerForRemoval'),
        `${file} must wire onPauseScannerForRemoval for AC-08`
      );
      assert(
        src.includes('onAllowRescanSuppressed'),
        `${file} must wire onAllowRescanSuppressed for AC-11`
      );
    }

    // Canonical scanner status wording
    assert(
      getCanonicalScannerStatusMeta(ScanSessionState.IDLE).statusLabel ===
        'Sẵn sàng quét',
      'IDLE must map to Sẵn sàng quét'
    );
    assert(
      getCanonicalScannerStatusMeta(ScanSessionState.SCANNING).statusLabel ===
        'Đang quét',
      'SCANNING must map to Đang quét'
    );
    assert(
      getCanonicalScannerStatusMeta(ScanSessionState.PAUSED).statusLabel ===
        'Đã tạm dừng',
      'PAUSED must map to Đã tạm dừng'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-02: Stage B Result / Detail screens preserve Result Tabs; excluded screens untouched
// ---------------------------------------------------------------------------
test(
  'AC-02',
  'Stage B post-scan Result/Detail/Summary screens strictly preserve Result Tabs; excluded QR/Radar screens untouched',
  () => {
    const stageBChecks: Array<{ file: string; mustContain: string[] }> = [
      {
        file: 'src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx',
        mustContain: ['Hợp lệ', 'Không hợp lệ'],
      },
      {
        file: 'src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx',
        mustContain: ['activeTabLabel="Hợp lệ"', 'activeTabLabel="Không hợp lệ"'],
      },
      {
        file: 'src/modules/location-transfer/components/LocationTransferResultPanel.tsx',
        mustContain: ['Chưa quét', 'Hợp lệ', 'Không hợp lệ'],
      },
      {
        file: 'src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx',
        mustContain: ['Dự kiến', 'Thực tế'],
      },
      {
        file: 'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
        mustContain: ['EpcBatchResultTabs'],
      },
      {
        file: 'src/modules/epc-batch/screens/EpcBatchCompletedScreen.tsx',
        mustContain: ['Danh sách EPC hợp lệ', 'EpcListSearchBar'],
      },
      {
        file: 'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
        mustContain: ['Hợp lệ', 'Không hợp lệ'],
      },
    ];

    for (const check of stageBChecks) {
      const src = readSource(check.file);
      for (const token of check.mustContain) {
        assert(
          src.includes(token),
          `Stage B screen ${check.file} lost expected token "${token}"`
        );
      }
      assert(
        !src.includes('RawScanningEpcListSection'),
        `Stage B screen ${check.file} must NOT replace Result Tabs with RawScanningEpcListSection`
      );
    }

    // Excluded utility scanners must NOT use RawScanningEpcListSection
    const excludedScreens = [
      'src/modules/epc-radar/screens/RadarTargetQrScannerScreen.tsx',
      'src/modules/location-transfer/screens/LocationQrScannerScreen.tsx',
      'src/modules/stocktake/screens/StocktakeQrScannerScreen.tsx',
    ];
    for (const file of excludedScreens) {
      const src = readSource(file);
      assert(
        !src.includes('RawScanningEpcListSection'),
        `Excluded non-EPC-list scanner ${file} must remain untouched`
      );
    }
  }
);

// ---------------------------------------------------------------------------
// AC-03: Single EPC removal during scanning & SKU fallback
// ---------------------------------------------------------------------------
test(
  'AC-03',
  'Single EPC removal removes exact observation, updates count, preserves SKU fallback and leaves EPC Master untouched',
  () => {
    const { repo } = createSeededRepo();
    const masterBefore = JSON.stringify(repo.getSnapshot().epcs);

    let buffer = createEmptyRawScanSessionBuffer();
    buffer = appendRawScanObservation(buffer, {
      epcCode: 'EPC-R27-SINGLE-001',
      skuCode: 'SKU-GK-001',
      capturedAt: '2026-12-13T10:00:01.000Z',
    }).state;
    buffer = appendRawScanObservation(buffer, {
      epcCode: 'EPC-R27-SINGLE-002',
      skuCode: null,
      capturedAt: '2026-12-13T10:00:02.000Z',
    }).state;

    assert(buffer.observations.length === 2, 'Expected 2 observations');
    assert(
      RAW_SCAN_DEFAULT_SKU_FALLBACK === 'SKU chưa xác định',
      'Default fallback SKU text must match specification'
    );

    const targetId = buffer.observations[0].observationId;
    const removed = removeRawScanObservations(buffer, [targetId]);
    assert(
      removed.removedObservations.length === 1 &&
        removed.state.observations.length === 1 &&
        removed.state.observations[0].epcCode === 'EPC-R27-SINGLE-001',
      'Expected exact single removal leaving surviving EPC intact'
    );

    const masterAfter = JSON.stringify(repo.getSnapshot().epcs);
    assert(
      masterBefore === masterAfter,
      'Single scanner removal must NEVER mutate EPC Master records'
    );

    // Verify canonical single removal confirmation copy in shared component
    const sharedSrc = readSource(
      'src/components/shared/RawScanningEpcListSection.tsx'
    );
    assert(
      sharedSrc.includes('Xóa EPC khỏi phiên quét?') &&
        sharedSrc.includes('Việc này không xóa mã EPC khỏi hệ thống.'),
      'Missing canonical single-remove confirmation copy in RawScanningEpcListSection'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-04: Bulk EPC removal with frozen selection set & locked exclusion
// ---------------------------------------------------------------------------
test(
  'AC-04',
  'Bulk EPC removal freezes exact eligible selected IDs, skips locked items, and removes atomically',
  () => {
    let buffer = createEmptyRawScanSessionBuffer();
    buffer = appendRawScanObservation(buffer, {
      epcCode: 'EPC-R27-BULK-001',
      skuCode: 'SKU-A',
      removable: true,
    }).state;
    buffer = appendRawScanObservation(buffer, {
      epcCode: 'EPC-R27-BULK-002',
      skuCode: 'SKU-A',
      removable: false,
      lockedReason: 'EPC đã được sử dụng trong nghiệp vụ khác',
    }).state;
    buffer = appendRawScanObservation(buffer, {
      epcCode: 'EPC-R27-BULK-003',
      skuCode: 'SKU-B',
      removable: true,
    }).state;

    const allIds = new Set(buffer.observations.map((o) => o.observationId));
    const frozen = freezeSelectionForRemoval(buffer.observations, allIds);
    assert(
      frozen.frozenIds.length === 2,
      `Frozen selection must exclude locked items (expected 2, got ${frozen.frozenIds.length})`
    );

    const afterBulk = removeRawScanObservations(buffer, frozen.frozenIds);
    assert(
      afterBulk.removedObservations.length === 2 &&
        afterBulk.state.observations.length === 1 &&
        afterBulk.state.observations[0].epcCode === 'EPC-R27-BULK-002',
      'Bulk removal must remove exact frozen IDs while keeping locked row'
    );

    const sharedSrc = readSource(
      'src/components/shared/RawScanningEpcListSection.tsx'
    );
    assert(
      sharedSrc.includes('Xác nhận xóa EPC') &&
        sharedSrc.includes('khỏi phiên quét hiện tại?'),
      'Missing canonical bulk-remove confirmation copy'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-05, AC-06, AC-07: Search, Exact QR Search, Sort/Filter, Select All, Reset
// ---------------------------------------------------------------------------
test(
  'AC-05 & AC-06 & AC-07',
  'Search, Exact QR Search, Sort & Filter, visible-eligible Select All, and sequence preservation work deterministically',
  () => {
    const items: RawScanObservation[] = [
      {
        observationId: 'OBS-1',
        epcCode: 'EPC-AAA-001',
        skuCode: 'SKU-1',
        capturedAt: '2026-12-13T10:00:01.000Z',
        sequenceOrder: 1,
        statusTone: 'valid',
        removable: true,
      },
      {
        observationId: 'OBS-2',
        epcCode: 'EPC-BBB-002',
        skuCode: 'SKU-2',
        capturedAt: '2026-12-13T10:00:03.000Z',
        sequenceOrder: 2,
        statusTone: 'invalid',
        errorReason: 'Sai kho',
        removable: true,
      },
      {
        observationId: 'OBS-3',
        epcCode: 'EPC-AAA-0019',
        skuCode: 'SKU-1',
        capturedAt: '2026-12-13T10:00:02.000Z',
        sequenceOrder: 3,
        statusTone: 'valid',
        removable: false,
      },
    ];

    const descriptor: EpcSortableDescriptor<RawScanObservation> = {
      getId: (o) => o.observationId,
      getEpcCode: (o) => o.epcCode,
      getScannedAt: (o) => o.capturedAt,
      getInvalidReason: (o) => o.errorReason ?? undefined,
      getActionability: (o) => (o.removable === false ? 'LOCKED' : 'REMOVABLE'),
    };

    // Partial search matches both EPC-AAA-001 and EPC-AAA-0019
    const partial = processEpcListPresentation({
      items,
      descriptor,
      searchQuery: 'EPC-AAA-001',
      searchMode: 'PARTIAL',
      sortKey: 'EPC_ASC',
      filters: EMPTY_EPC_FILTERS,
    });
    assert(
      partial.visibleCount === 2,
      `Expected 2 partial matches, got ${partial.visibleCount}`
    );

    // Exact QR search matches ONLY EPC-AAA-001
    const exact = processEpcListPresentation({
      items,
      descriptor,
      searchQuery: 'EPC-AAA-001',
      searchMode: 'EXACT',
      sortKey: 'EPC_ASC',
      filters: EMPTY_EPC_FILTERS,
    });
    assert(
      exact.visibleCount === 1 &&
        exact.visibleRows[0].item.epcCode === 'EPC-AAA-001',
      'Exact QR search must match exact EPC only'
    );

    // Filter by invalid reason preserves sorted sequence number
    const filtered = processEpcListPresentation({
      items,
      descriptor,
      searchQuery: '',
      searchMode: 'PARTIAL',
      sortKey: 'EPC_ASC',
      filters: { ...EMPTY_EPC_FILTERS, invalidReasons: ['Sai kho'] },
    });
    assert(
      filtered.visibleCount === 1 &&
        filtered.visibleRows[0].item.observationId === 'OBS-2' &&
        filtered.visibleRows[0].sequenceLabel === '#03',
      `Expected sorted sequence #03 preserved during filter, got ${filtered.visibleRows[0]?.sequenceLabel}`
    );

    // Select All only checks visible eligible IDs (skips locked OBS-3 and hidden OBS-2)
    const visibleEligible = partial.visibleRows
      .map((r) => r.item)
      .filter((o) => o.removable !== false)
      .map((o) => o.observationId);
    assert(
      visibleEligible.length === 1 && visibleEligible[0] === 'OBS-1',
      'Visible eligible must exclude locked and hidden rows'
    );
    const nextSel = toggleSelectAllVisibleIds(visibleEligible, new Set());
    assert(
      nextSel.size === 1 &&
        nextSel.has('OBS-1') &&
        computeSelectAllState(visibleEligible, nextSel) === 'CHECKED',
      'Select All must select only visible eligible items'
    );

    // Source verification: Reset Filters preserves Search Query and scope change clears selection
    const sharedSrc = readSource(
      'src/components/shared/RawScanningEpcListSection.tsx'
    );
    assert(
      sharedSrc.includes('viewSignature') &&
        sharedSrc.includes('onSelectionChange(new Set())'),
      'Selection must clear automatically when search/QR/sort/filter changes'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-08 & AC-09: Active-scan auto-pause & new incoming reads never auto-select
// ---------------------------------------------------------------------------
test(
  'AC-08 & AC-09',
  'Active scanner pauses on removal confirmation, stays PAUSED after close, and newly arriving reads never auto-select',
  () => {
    const sharedSrc = readSource(
      'src/components/shared/RawScanningEpcListSection.tsx'
    );
    assert(
      sharedSrc.includes('if (isScanning)') &&
        sharedSrc.includes('onPauseScannerForRemoval?.()'),
      'RawScanningEpcListSection must pause active scanner on removal confirmation open'
    );
    // Must NEVER auto-resume scanning inside RawScanningEpcListSection
    assert(
      !sharedSrc.includes('resume(') && !sharedSrc.includes('onResumeScanner'),
      'Scanner must remain PAUSED after Confirm or Cancel until explicit user resume'
    );

    // Newly arriving observation after freeze is never part of frozen set or selectedIds
    let buffer = createEmptyRawScanSessionBuffer();
    buffer = appendRawScanObservation(buffer, {
      epcCode: 'EPC-LIVE-001',
    }).state;
    const selected = new Set([buffer.observations[0].observationId]);
    const frozen = freezeSelectionForRemoval(buffer.observations, selected);

    // Simulate a late incoming RFID read while confirmation is open
    buffer = appendRawScanObservation(buffer, {
      epcCode: 'EPC-LIVE-002-NEW',
    }).state;
    assert(
      !selected.has(buffer.observations[0].observationId) &&
        !frozen.frozenIds.includes(buffer.observations[0].observationId),
      'Newly arriving EPC must never auto-select or enter frozen removal set'
    );

    const afterConfirm = removeRawScanObservations(buffer, frozen.frozenIds);
    assert(
      afterConfirm.state.observations.length === 1 &&
        afterConfirm.state.observations[0].epcCode === 'EPC-LIVE-002-NEW',
      'Confirming frozen bulk removal must preserve newly arrived EPC'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-10 & AC-11: Session-level removed EPC suppression & deliberate re-scan
// ---------------------------------------------------------------------------
test(
  'AC-10 & AC-11',
  'Removed EPC is suppressed from passive re-capture until deliberate Cho phép quét lại EPC đã loại bỏ',
  () => {
    let buffer = createEmptyRawScanSessionBuffer();
    buffer = appendRawScanObservation(buffer, {
      epcCode: 'EPC-SUPP-001',
      capturedAt: '2026-12-13T10:00:01.000Z',
    }).state;
    const firstId = buffer.observations[0].observationId;

    // Remove EPC -> added to suppressedEpcCodes
    const rm = removeRawScanObservations(buffer, [firstId]);
    buffer = rm.state;
    assert(
      buffer.observations.length === 0 &&
        buffer.suppressedEpcCodes.includes('EPC-SUPP-001'),
      'Removed EPC must be recorded in suppressedEpcCodes'
    );

    // Passive antenna re-read while suppressed -> blocked
    const passive = appendRawScanObservation(buffer, {
      epcCode: '  epc-supp-001 ',
      capturedAt: '2026-12-13T10:00:05.000Z',
    });
    assert(
      passive.outcome === 'SUPPRESSED' &&
        passive.state.observations.length === 0 &&
        passive.state.suppressedReadCount === 1,
      'Passive antenna re-read must be suppressed and not resurrect removed EPC'
    );

    // User clicks "Cho phép quét lại EPC đã loại bỏ" -> clears suppression without resurrecting old row
    const released = allowRescanSuppressedEpcs(passive.state);
    buffer = released.state;
    assert(
      released.releasedCount === 1 &&
        buffer.suppressedEpcCodes.length === 0 &&
        buffer.observations.length === 0,
      'Allowing re-scan must clear suppression without resurrecting deleted observations'
    );

    // Deliberate re-scan now succeeds with fresh observationId
    const deliberate = appendRawScanObservation(buffer, {
      epcCode: 'EPC-SUPP-001',
      capturedAt: '2026-12-13T10:00:10.000Z',
    });
    assert(
      deliberate.outcome === 'ADDED' &&
        deliberate.state.observations.length === 1 &&
        deliberate.state.observations[0].observationId !== firstId,
      'Deliberate re-scan must create a fresh observation'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-12, AC-13, AC-22: Ghi nhận excludes removed EPCs; prior sessions preserved
// ---------------------------------------------------------------------------
test(
  'AC-12 & AC-13 & AC-22',
  'extractRetainedEpcCodes excludes removed EPCs on Ghi nhận across P7 Disposal & preserves prior sessions',
  () => {
    const { repo } = createSeededRepo();
    const dataset = repo.getSnapshot();
    const whAEpcs = dataset.epcs.filter((e) => e.warehouseId === 'WH-A');
    assert(whAEpcs.length >= 2, 'Expected >= 2 seeded WH-A EPCs');

    let buffer = createEmptyRawScanSessionBuffer();
    buffer = appendRawScanObservation(buffer, {
      epcCode: whAEpcs[0].epcCode,
    }).state;
    buffer = appendRawScanObservation(buffer, {
      epcCode: whAEpcs[1].epcCode,
    }).state;
    buffer = appendRawScanObservation(buffer, {
      epcCode: 'EPC-UNKNOWN-INVALID-999',
    }).state;

    // Remove the invalid EPC and second valid EPC before Ghi nhận
    const toRemove = buffer.observations
      .filter((o) => o.epcCode !== whAEpcs[0].epcCode)
      .map((o) => o.observationId);
    buffer = removeRawScanObservations(buffer, toRemove).state;

    const retained = extractRetainedEpcCodes(buffer.observations);
    assert(
      retained.length === 1 && retained[0] === whAEpcs[0].epcCode,
      'Retained EPC codes must contain only surviving EPC'
    );

    const disposalCheck = validateDisposalScanBatch(dataset, retained, 'WH-A');
    assert(
      disposalCheck.items.length === 1 &&
        disposalCheck.items[0].epcCode === whAEpcs[0].epcCode &&
        disposalCheck.invalidCount === 0,
      'Removed EPCs must be completely excluded from downstream validation on Ghi nhận'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-14 & AC-15: P5 Stocktake Expected Snapshot immutability & empty-scan guard
// ---------------------------------------------------------------------------
test(
  'AC-14 & AC-15',
  'P5 Stocktake removing EPCs during scanning preserves Immutable Expected Snapshot, never marks LOST, and supports empty-scan guard',
  () => {
    const { repo } = createSeededRepo();
    const dataset = repo.getSnapshot();
    const parentIds = new Set(
      dataset.locations
        .map((l) => l.parentLocationId)
        .filter((id): id is string => Boolean(id))
    );
    const whALocation =
      dataset.locations.find(
        (l) =>
          l.warehouseId === 'WH-A' &&
          l.active !== false &&
          !parentIds.has(l.id) &&
          Boolean(l.parentLocationId)
      ) ??
      dataset.locations.find(
        (l) => l.warehouseId === 'WH-A' && l.active !== false && !parentIds.has(l.id)
      );
    assert(whALocation, 'Expected leaf location in WH-A');

    const created = createStocktakeDocument(repo, {
      warehouseId: 'WH-A',
      selectedLocationIds: [whALocation!.id],
      actor: ADMIN_ACTOR,
    });
    assert(
      created.success && created.document,
      `Failed to create P5 stocktake: ${created.errorMessage ?? created.errorCode}`
    );

    const docId = created.document!.id;
    const findStocktake = () =>
      (repo.getSnapshot().stocktakeDocuments as StocktakeDocument[]).find(
        (s) => s.id === docId
      )!;
    const expectedSnapshotBefore = JSON.stringify(
      findStocktake().selectedLocations.map((l) => l.expectedEpcs)
    );

    // Scan 2 EPCs into raw buffer then remove 1 before Ghi nhận
    const expectedEpcs = created.document!.selectedLocations.flatMap((l) =>
      l.expectedEpcs.map((e) => e.epcCode)
    );
    let buffer = createEmptyRawScanSessionBuffer();
    const epcA = expectedEpcs[0] ?? 'EPC-P5-SAMPLE-A';
    const epcB = expectedEpcs[1] ?? 'EPC-P5-SAMPLE-B';
    buffer = appendRawScanObservation(buffer, { epcCode: epcA }).state;
    buffer = appendRawScanObservation(buffer, { epcCode: epcB }).state;

    // Remove epcB during scanning
    const obsB = buffer.observations.find((o) => o.epcCode === epcB)!;
    buffer = removeRawScanObservations(buffer, [obsB.observationId]).state;

    // Record only surviving epcA
    const rec = recordAndAnalyzeStocktakeLocation(repo, {
      stocktakeId: docId,
      warehouseId: 'WH-A',
      locationId: whALocation!.id,
      rawEpcCodes: extractRetainedEpcCodes(buffer.observations),
      actor: ADMIN_ACTOR,
    });
    assert(rec.success, `Stocktake record failed: ${rec.errorMessage ?? rec.errorCode}`);

    const updatedDoc = findStocktake();
    assert(
      updatedDoc.status !== StocktakeStatus.COMPLETED &&
        updatedDoc.status !== StocktakeStatus.CANCELLED,
      `Stocktake must remain open/editable after recording scan (got ${updatedDoc.status})`
    );
    assert(
      JSON.stringify(
        updatedDoc.selectedLocations.map((l) => l.expectedEpcs)
      ) === expectedSnapshotBefore,
      'Expected Snapshot must remain 100% immutable after scanner removal'
    );
    // No EPC in repository should have been auto-marked LOST during scanning
    const epcBRecord = repo
      .getSnapshot()
      .epcs.find((e) => e.epcCode === epcB);
    if (epcBRecord) {
      assert(
        epcBRecord.lifecycleState !== 'LOST',
        'Removing an EPC during P5 scanning must NEVER auto-mark it LOST'
      );
    }

    // Empty-scan guard verified in StocktakeRfidScannerScreen
    const p5ScannerSrc = readSource(
      'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx'
    );
    assert(
      p5ScannerSrc.includes('zeroConfirmOpen') &&
        p5ScannerSrc.includes('isZeroCaptureConfirmed'),
      'P5 scanner must retain explicit empty-scan confirmation when all EPCs are removed'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-16, AC-17, AC-19: P8/P9 Real-Time Confirmation, Atomic Revocation, Suppression,
// Locked Historical/Mapped Tags, & Storage Persistence Failure Safety
// ---------------------------------------------------------------------------
test(
  'AC-16 & AC-17 & AC-19',
  'P8/P9 real-time confirmation + atomic revokeConfirmedTags restores exact prior states, suppresses passive re-reads, blocks locked tags, and rolls back on storage error',
  () => {
    const { repo, storage: memStorage } = createSeededRepo();
    const scanner = new ScanSimulationService();

    const getBatches = () =>
      repo.getSnapshot().epcBatches as EpcBatchDocument[];

    // Find a RECONCILING or SENT_TO_SUPPLIER batch with >= 2 scannable tags
    let batch = getBatches().find(
      (b) =>
        (b.status === EpcBatchStatus.RECONCILING ||
          b.status === EpcBatchStatus.SENT_TO_SUPPLIER) &&
        b.expectedEpcMemberships.filter(
          (t) =>
            t.receiptState === BatchTagReceiptState.CREATED ||
            t.receiptState === BatchTagReceiptState.CANCELLED_BY_BATCH ||
            t.receiptState === BatchTagReceiptState.LOST
        ).length >= 2
    );
    assert(batch, 'Expected seeded EPC Batch with >= 2 scannable tags');

    if (batch!.status === EpcBatchStatus.SENT_TO_SUPPLIER) {
      const started = startBatchReconciliation(repo, {
        batchId: batch!.id,
        activeWarehouseId: batch!.warehouseId,
        actor: ADMIN_ACTOR,
      });
      assert(
        started.success,
        `Failed to start reconciliation: ${started.errorMessage}`
      );
      batch = getBatches().find((b) => b.id === batch!.id)!;
    }

    const candidateTags = batch!.expectedEpcMemberships.filter(
      (t) =>
        t.receiptState === BatchTagReceiptState.CREATED ||
        t.receiptState === BatchTagReceiptState.CANCELLED_BY_BATCH ||
        t.receiptState === BatchTagReceiptState.LOST
    );
    const tag1 = candidateTags[0];
    const tag2 = candidateTags[1];
    const priorState1 = tag1.receiptState;
    const priorState2 = tag2.receiptState;

    const controller = new BatchRealtimeScannerController({
      repository: repo,
      scannerService: scanner,
      batchId: batch!.id,
      activeWarehouseId: batch!.warehouseId,
      scanMethod: BatchScanMethod.RFID,
      expectedReconciliationRevision: batch!.reconciliationRevision ?? 1,
      actor: ADMIN_ACTOR,
      autoStart: true,
    });

    // 1. Real-time confirmation of tag1 & tag2
    controller.injectScan(tag1.canonicalEpcCode);
    controller.injectScan(tag2.canonicalEpcCode);
    assert(
      controller.getState().confirmedValidResults.length === 2,
      'Expected 2 real-time confirmed tags'
    );

    // Verify eligibility for current-cycle confirmed tag
    const liveBatchAfterConfirm = getBatches().find((b) => b.id === batch!.id)!;
    const elig1 = evaluateBatchTagRevocationEligibility(
      repo.getSnapshot(),
      liveBatchAfterConfirm,
      tag1.tagId
    );
    assert(
      elig1.eligible === true,
      `Current-cycle confirmed tag must be eligible for revocation: ${elig1.lockReason}`
    );

    // 2. Inject storage persistence failure during revocation (AC-19) -> ZERO partial mutation or fake success
    memStorage.failWrites = true;
    const failedRevoke = controller.revokeConfirmedTags([tag1.tagId]);
    assert(
      failedRevoke.success === false,
      'Revocation MUST fail when durable storage write throws'
    );
    assert(
      controller.getState().confirmedValidResults.length === 2,
      'Failed revocation must NOT remove tag from scanner state'
    );
    const liveTag1AfterFail = getBatches()
      .find((b) => b.id === batch!.id)!
      .expectedEpcMemberships.find((t) => t.tagId === tag1.tagId)!;
    assert(
      liveTag1AfterFail.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED,
      'Failed revocation must NOT mutate repository state'
    );
    memStorage.failWrites = false;

    // 3. Atomic revocation succeeds once storage is healthy (AC-16)
    const okRevoke = controller.revokeConfirmedTags([tag1.tagId, tag2.tagId]);
    assert(
      okRevoke.success === true && okRevoke.revokedTagIds.length === 2,
      `Atomic revocation failed: ${okRevoke.errorMessage ?? okRevoke.errorCode}`
    );

    const afterBatch = getBatches().find((b) => b.id === batch!.id)!;
    const liveTag1 = afterBatch.expectedEpcMemberships.find(
      (t) => t.tagId === tag1.tagId
    )!;
    const liveTag2 = afterBatch.expectedEpcMemberships.find(
      (t) => t.tagId === tag2.tagId
    )!;
    assert(
      liveTag1.receiptState === priorState1 &&
        liveTag2.receiptState === priorState2,
      'Atomic revocation must restore EXACT prior receipt states'
    );
    // Confirmation evidence preserved + revocation evidence appended
    assert(
      afterBatch.recordedValidResults.some(
        (r) => r.tagId === tag1.tagId && Boolean(r.revokedAt)
      ),
      'Original confirmation evidence must be preserved with non-destructive revocation marker'
    );

    // 4. Passive antenna re-read is suppressed (AC-10) until allowRescanSuppressedEpcs (AC-11)
    assert(
      controller.getState().suppressedEpcCodes.includes(tag1.canonicalEpcCode),
      'Revoked EPC must be automatically suppressed in active scanner session'
    );
    controller.injectScan(tag1.canonicalEpcCode);
    assert(
      controller.getState().confirmedValidResults.length === 0 &&
        controller.getState().suppressedReadCount >= 1,
      'Passive re-read of revoked EPC must be suppressed and not silently re-confirm'
    );

    // 5. Deliberate allow re-scan enables clean re-confirmation
    controller.allowRescanSuppressedEpcs();
    assert(
      controller.getState().suppressedEpcCodes.length === 0,
      'allowRescanSuppressedEpcs must clear suppression list'
    );
    controller.injectScan(tag1.canonicalEpcCode);
    assert(
      controller.getState().confirmedValidResults.length === 1 &&
        controller.getState().confirmedValidResults[0].tagId === tag1.tagId,
      'Deliberate re-scan after allowRescanSuppressedEpcs must confirm cleanly'
    );

    // 6. Verify locked prior-cycle / mapped tag rejection (AC-17)
    const snapshot = repo.getSnapshot();
    const mappedOrPrior = (snapshot.epcBatches as EpcBatchDocument[])
      .flatMap((b) => b.expectedEpcMemberships.map((t) => ({ batch: b, tag: t })))
      .find(({ batch: b, tag: t }) => {
        if (b.status !== EpcBatchStatus.RECONCILING) return false;
        if (t.receiptState !== BatchTagReceiptState.RECEIPT_CONFIRMED)
          return false;
        const e = evaluateBatchTagRevocationEligibility(snapshot, b, t.tagId);
        return !e.eligible;
      });
    if (mappedOrPrior) {
      const check = evaluateBatchTagRevocationEligibility(
        snapshot,
        mappedOrPrior.batch,
        mappedOrPrior.tag.tagId
      );
      assert(
        !check.eligible && Boolean(check.lockReason),
        'Locked historical/mapped batch tag must be non-revocable with lockReason'
      );
    }

    controller.dispose();
  }
);

// ---------------------------------------------------------------------------
// AC-18: P10 Receiving pure Raw Scanning, post-record classification & strict Notice 1626:14
// ---------------------------------------------------------------------------
test(
  'AC-18',
  'P10 Receiving uses continuous pure Raw Scanning without pre-record invalid blockers, classifies on Ghi nhận, and preserves Notice 1626:14 (zero Radar)',
  () => {
    const p10ScannerSrc = readSource(
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'
    );
    assert(
      !p10ScannerSrc.includes('Tìm EPC') &&
        !p10ScannerSrc.includes('openContextualRadar') &&
        !p10ScannerSrc.includes('P4_ROUTE_PATHS'),
      'Notice 1626:14 VIOLATION: ReceivingRfidScannerScreen must have ZERO Radar/Tìm EPC links'
    );
    assert(
      p10ScannerSrc.includes('ContinuousRfidScanStream') &&
        p10ScannerSrc.includes('hideSkuMetadataLine') &&
        p10ScannerSrc.includes('EpcValidBulkRemoveConfirmationDialog') &&
        !p10ScannerSrc.includes('hasBlockingInvalids') &&
        !p10ScannerSrc.includes('data-p10-blocker-dialog'),
      'P10 scanner must use continuous pure Raw Scanning without pre-record invalid blockers and keep bulk remove confirmation dialog'
    );

    // Functional check against evaluateReceivingScanCapture
    const { repo } = createSeededRepo();
    const ds = repo.getSnapshot();
    const receipts = getSupplierReceivingDocumentsFromDataset(ds);
    const draftReceipt = receipts.find(
      (r) =>
        r.status === 'DRAFT' &&
        r.receiptLines.some((l) => l.goodsType === 'RFID')
    );
    const rfidLine = draftReceipt?.receiptLines.find(
      (l) => l.goodsType === 'RFID'
    );

    const unmappedTag = (ds.epcBatches as EpcBatchDocument[])
      .flatMap((b) => b.expectedEpcMemberships)
      .find((t) => t.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED);
    if (draftReceipt && rfidLine && unmappedTag) {
      const withInvalid = evaluateReceivingScanCapture({
        dataset: ds,
        workingReceipt: draftReceipt,
        targetLine: rfidLine,
        activeWarehouseId: draftReceipt.warehouseId,
        sessionId: 'SES-P10-R27',
        rawValues: [unmappedTag.canonicalEpcCode, 'INVALID-MALFORMED-!!!'],
      });
      assert(
        withInvalid.newInvalidObservations.length > 0,
        'Expected invalid observation before removal'
      );

      const afterRemovingInvalid = evaluateReceivingScanCapture({
        dataset: ds,
        workingReceipt: draftReceipt,
        targetLine: rfidLine,
        activeWarehouseId: draftReceipt.warehouseId,
        sessionId: 'SES-P10-R27',
        rawValues: [unmappedTag.canonicalEpcCode],
      });
      assert(
        afterRemovingInvalid.newInvalidObservations.length === 0,
        'After removing invalid EPC from raw scan buffer, blocking invalids must clear'
      );
    }
  }
);

// ---------------------------------------------------------------------------
// AC-20: Read-Only QR Search strict isolation across all 8 scanner screens
// ---------------------------------------------------------------------------
test(
  'AC-20',
  'Read-Only QR Search is wired across all 8 scanner screens and strictly isolated in P8 QR scanner',
  () => {
    for (const file of APPLICABLE_SCANNER_FILES) {
      const src = readSource(file);
      assert(
        src.includes('onQrScanResult=') && src.includes('searchMode={searchMode}'),
        `${file} must wire read-only QR search props (onQrScanResult & searchMode)`
      );
    }

    const p8QrSrc = readSource(
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx'
    );
    assert(
      p8QrSrc.includes('onQrScanResult={handleQrSearchResult}') &&
        p8QrSrc.includes('applyQrSearchResult(epcCode)'),
      'P8 QR scanner must keep read-only QR Search strictly isolated from QR reconciliation capture'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-21: Draft Recovery Alignment — never resurrect removed scanner EPCs
// ---------------------------------------------------------------------------
test(
  'AC-21',
  'Draft Recovery persists removedObservationIds & suppressedEpcCodes and NEVER resurrects removed EPCs on reload/restore',
  () => {
    const storage = new MemoryStorage();

    const saved = saveRecoveryCheckpoint(
      {
        moduleId: 'P1',
        actorId: ADMIN_ACTOR.actorId,
        warehouseId: 'WH-A',
        documentId: 'TR-R27-DRAFT',
        workingSessionId: 'WS-R27-1',
        recordedWorkingPayload: { note: 'working' },
        pendingScannerPayload: {
          tag: 'UNRECORDED',
          epcCodes: ['EPC-KEEP-001', 'EPC-REMOVED-002', 'EPC-KEEP-003'],
          removedObservationIds: ['OBS-RM-002'],
          suppressedEpcCodes: ['EPC-REMOVED-002'],
          capturedAt: '2026-12-13T10:15:00.000Z',
        },
      },
      storage
    );

    assert(saved.ok, 'Saving recovery checkpoint must succeed');
    assert(
      saved.storageKey.startsWith(DRAFT_RECOVERY_STORAGE_PREFIX),
      'Checkpoint must be saved in dedicated recovery namespace'
    );
    assert(
      !storage.clearCalled,
      'Draft recovery must NEVER call localStorage.clear()'
    );

    const loaded = loadRecoveryCheckpoint(
      {
        actorId: ADMIN_ACTOR.actorId,
        warehouseId: 'WH-A',
        moduleId: 'P1',
        documentId: 'TR-R27-DRAFT',
        workingSessionId: 'WS-R27-1',
      },
      storage
    );

    assert(
      loaded.checkpoint !== null &&
        loaded.checkpoint.pendingScannerPayload?.tag === 'UNRECORDED',
      'Loaded scanner payload must stay tagged UNRECORDED'
    );
    const restoredCodes = loaded.checkpoint!.pendingScannerPayload!.epcCodes;
    assert(
      restoredCodes.length === 2 &&
        restoredCodes.includes('EPC-KEEP-001') &&
        restoredCodes.includes('EPC-KEEP-003') &&
        !restoredCodes.includes('EPC-REMOVED-002'),
      `Removed/suppressed EPC must NEVER resurrect on restore (got ${restoredCodes.join(', ')})`
    );
    assert(
      loaded.checkpoint!.pendingScannerPayload!.suppressedEpcCodes?.includes(
        'EPC-REMOVED-002'
      ) &&
        loaded.checkpoint!.pendingScannerPayload!.removedObservationIds?.includes(
          'OBS-RM-002'
        ),
      'removedObservationIds and suppressedEpcCodes must survive reload'
    );

    // Direct helper verification
    const reconciled = reconcileRawScanRecoveryPayload({
      epcCodes: ['EPC-A', 'EPC-B', 'EPC-C'],
      removedObservationIds: ['OBS-2'],
      suppressedEpcCodes: ['epc-b'],
      capturedAt: '2026-12-13T10:15:00.000Z',
    });
    assert(
      reconciled.retainedEpcCodes.length === 2 &&
        !reconciled.retainedEpcCodes.includes('EPC-B') &&
        reconciled.excludedCount === 1 &&
        reconciled.suppressedEpcCodes[0] === 'EPC-B',
      'reconcileRawScanRecoveryPayload must strip suppressed EPCs case-insensitively'
    );
  }
);

// ---------------------------------------------------------------------------
// AC-23, AC-24, AC-25: Governance, Zero <footer>, 1,000-EPC performance, v2.0.7
// ---------------------------------------------------------------------------
test(
  'AC-23 & AC-24 & AC-25',
  'Zero <footer> in src/modules, P6 DISABLED_CANCELLED, 1,000-EPC determinism (<250ms), and v2.0.7 traceability',
  () => {
    // 1. Zero <footer> across all modules
    const moduleTsxFiles = collectTsxFiles('src/modules');
    for (const file of moduleTsxFiles) {
      const src = readSource(file);
      assert(
        !/<footer[\s>]/i.test(src),
        `Found forbidden <footer> element in ${file}`
      );
    }

    // 2. 1,000-EPC scale determinism & performance
    const startMs = Date.now();
    let buffer = createEmptyRawScanSessionBuffer();
    for (let i = 1; i <= 1000; i += 1) {
      const code = `EPC-SCALE-${String(i).padStart(4, '0')}`;
      buffer = appendRawScanObservation(
        buffer,
        {
          epcCode: code,
          skuCode: `SKU-${(i % 20) + 1}`,
          capturedAt: `2026-12-13T10:00:${String(i % 60).padStart(2, '0')}.000Z`,
          statusTone: i % 5 === 0 ? 'invalid' : 'valid',
          errorReason: i % 5 === 0 ? 'Sai kho' : null,
          removable: true,
        },
        { deduplicateByEpc: true, newestFirst: true }
      ).state;
    }
    assert(buffer.observations.length === 1000, 'Expected 1,000 raw observations');

    const desc: EpcSortableDescriptor<RawScanObservation> = {
      getId: (o) => o.observationId,
      getEpcCode: (o) => o.epcCode,
      getScannedAt: (o) => o.capturedAt,
      getInvalidReason: (o) => o.errorReason ?? undefined,
    };
    const filtered = processEpcListPresentation({
      items: buffer.observations,
      descriptor: desc,
      searchQuery: '',
      searchMode: 'PARTIAL',
      sortKey: 'EPC_ASC',
      filters: { ...EMPTY_EPC_FILTERS, invalidReasons: ['Sai kho'] },
    });
    assert(
      filtered.visibleCount === 200,
      `Expected 200 invalid rows in 1,000-EPC dataset, got ${filtered.visibleCount}`
    );

    // Bulk remove all 200 visible invalid rows
    const bulkIds = filtered.visibleRows.map((r) => r.item.observationId);
    const afterBulk = removeRawScanObservations(buffer, bulkIds);
    const elapsedMs = Date.now() - startMs;
    assert(
      afterBulk.state.observations.length === 800 &&
        afterBulk.state.suppressedEpcCodes.length === 200,
      'Bulk removal of 200/1,000 EPCs must leave exactly 800 observations and 200 suppressed EPCs'
    );
    assert(
      elapsedMs < 250,
      `1,000-EPC pipeline + bulk remove exceeded budget (${elapsedMs}ms >= 250ms)`
    );

    // 3. Version >= 2.0.7 & Traceability
    const pkg = JSON.parse(readSource('package.json')) as {
      version: string;
      scripts: Record<string, string>;
    };
    const [maj, min, pat] = pkg.version.split('.').map(Number);
    const isAtLeast207 =
      maj > 2 || (maj === 2 && (min > 0 || (min === 0 && pat >= 7)));
    assert(
      isAtLeast207,
      `Expected package.json version >= 2.0.7, got ${pkg.version}`
    );
    assert(
      Boolean(pkg.scripts['test:r27']),
      'Missing test:r27 script in package.json'
    );

    assert(
      HUMAN_BA_UX_AUTHORITY.GLOBAL_RAW_SCANNING_UI ===
        'HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0' &&
        HUMAN_BA_UX_AUTHORITY.SCANNER_SINGLE_BULK_REMOVAL ===
          'HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0',
      'Missing Phase 07 R2.7 authority constants in epcListUtils.ts'
    );
    assert(
      PHASE_07_R2_7_UX_OVERRIDES.length === 2 &&
        PHASE_07_R2_7_PROTOTYPE_POLICIES.length === 2 &&
        PHASE_07_R2_7_SCANNER_COVERAGE_MATRIX.length === 8,
      'Missing R2.7 overrides, prototype policies, or 8-row coverage matrix'
    );

    const inv = verifyFoundationInvariants(
      PHASE_07_R2_7_BASELINE,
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

    // TransferStatus still intact
    assert(
      TransferStatus.CANCELLED === 'CANCELLED',
      'TransferStatus.CANCELLED preserved'
    );
  }
);

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
console.log(
  `\nPhase 07 R2.7 Automated Test Results: ${passed}/${results.length} PASS, ${failed} FAIL\n`
);
if (failed > 0) {
  process.exit(1);
}
