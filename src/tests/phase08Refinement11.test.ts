/**
 * Phase 08 — Human-Led UI/UX Refinement #11 Automated Verification Suite
 *
 * Covers:
 * - Group A (REQ-01): Unified Batch Card Layout (EpcBatchListCard.tsx)
 * - Group B (REQ-02): Confirmed Quantity Presentation in P8/P9 Scanners
 * - Group C (REQ-03): Global Search & Filter Standard across ALL applicable list screens (Matrix A)
 * - Group D (REQ-04): Remove Redundant EPC Status Badges (EpcBatchTagCard.tsx)
 * - Group E (REQ-05 & REQ-06): High-Density Batch Scan Simulation Integrity & Global Raw Scanning Consistency (Matrix B)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BatchTagReceiptState,
  EpcBatchStatus,
  isEpcBatchDocument,
} from '../domain/models/epcBatch';
import { DisposalReasonCode, EpcDisposalStatus } from '../domain/models/epcDisposal';
import {
  buildInitialP8WebCreatedBatches,
  buildP8HighDensityScanPlan,
  ensureP8BatchFixturesSeeded,
} from '../modules/epc-batch/services/batchFixtureProvider';
import {
  computeBatchStatusCounts,
  countActiveBatchAdvancedFilters,
  DEFAULT_BATCH_LIST_FILTERS,
  extractBatchSupplierOptions,
  filterEpcBatches,
} from '../modules/epc-batch/services/batchSelectors';
import {
  countActiveDisposalFilters,
  DEFAULT_DISPOSAL_LIST_FILTERS,
  filterDisposalDocumentsWithCounts,
} from '../modules/epc-disposal/services/disposalSelectors';
import { MockDomainRepository } from '../services/repositories/mockRepository';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    results.push({ name, passed: true });
    console.log(`  PASS  ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, passed: false, error: msg });
    console.error(`  FAIL  ${name}\n        ${msg}`);
  }
}

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

console.log('\n=== Phase 08 Refinement #11 Verification Suite ===\n');

// ---------------------------------------------------------------------------
// GROUP A — REQ-01: Unified Batch Card Layout
// ---------------------------------------------------------------------------
runTest(
  'A1: EpcBatchListCard separates NCC (full width, non-truncated) and Ngày tạo on independent lines and unifies 2-row Đã xác nhận / Dự kiến summary across all statuses',
  () => {
    const src = readSource('src/modules/epc-batch/components/EpcBatchListCard.tsx');
    assert.ok(src.includes('NCC:'), 'Must render NCC: label');
    assert.ok(src.includes('Ngày tạo:'), 'Must render Ngày tạo: label');
    assert.ok(
      src.includes('break-words'),
      'Supplier line must wrap naturally without truncation'
    );
    assert.ok(
      !src.includes('NCC: {batch.supplierCode} • Ngày:'),
      'Legacy single-line NCC • Ngày layout must be removed'
    );
    assert.ok(
      !src.includes('Đã xác nhận/Dự kiến:'),
      'Legacy combined Đã xác nhận/Dự kiến format must be removed'
    );
    assert.ok(
      src.includes('Đã xác nhận:') && src.includes('Dự kiến:'),
      'Must render separate Đã xác nhận: and Dự kiến: rows'
    );
    assert.ok(
      src.includes('{counters.confirmedCount} EPC') &&
        src.includes('{counters.expectedCount} EPC'),
      'Must render actual dynamic confirmedCount and expectedCount EPC values'
    );
  }
);

// ---------------------------------------------------------------------------
// GROUP B — REQ-02: Confirmed Quantity Presentation in P8/P9 Scanners
// ---------------------------------------------------------------------------
runTest(
  'B1: EpcBatchRfidScannerScreen snapshots baselineConfirmedCount and removes live confirmed caption while preserving EpcBatchProgressPanel & revokeConfirmedTags',
  () => {
    const src = readSource(
      'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx'
    );
    assert.ok(
      src.includes('baselineConfirmedCount'),
      'Must snapshot pre-session baselineConfirmedCount'
    );
    assert.ok(
      src.includes('<EpcBatchProgressPanel') &&
        src.includes('confirmedCount={baselineConfirmedCount}'),
      'EpcBatchProgressPanel must display frozen baselineConfirmedCount during scanning'
    );
    assert.ok(
      !src.includes('Đã xác nhận trực tiếp:'),
      'Must NOT display live Đã xác nhận trực tiếp counter during raw scanning'
    );
    assert.ok(
      src.includes('revokeConfirmedTags'),
      'Must preserve atomic receipt revocation contract'
    );
    assert.ok(
      src.includes('Đóng (giữ nguyên EPC đã xác nhận)'),
      'Must preserve durable close-with-retention action label'
    );
  }
);

runTest(
  'B2: EpcBatchQrScannerScreen snapshots baselineConfirmedCount and removes live (xác nhận: X) caption while preserving isolated QR search',
  () => {
    const src = readSource(
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx'
    );
    assert.ok(
      src.includes('baselineConfirmedCount') &&
        src.includes('confirmedCount={baselineConfirmedCount}'),
      'QR scanner EpcBatchProgressPanel must display frozen baselineConfirmedCount'
    );
    assert.ok(
      !src.includes('(xác nhận:'),
      'Must NOT leak live (xác nhận: X) count in QR scanner header'
    );
    assert.ok(
      src.includes('Phiên này: {sessionObservationCount} EPC đã quét'),
      'QR scanner header must show neutral raw scanned count'
    );
    assert.ok(
      src.includes('onQrScanResult={handleQrSearchResult}'),
      'Must keep read-only QR search strictly isolated from QR reconciliation capture'
    );
  }
);

// ---------------------------------------------------------------------------
// GROUP C — REQ-03: Global Search & Filter Standard (Matrix A)
// ---------------------------------------------------------------------------
runTest(
  'C1: Shared GlobalListFilterBar and GlobalFilterBottomSheet exist with standard Search, Lọc button, rounded Status Filter Tags, and Đặt lại / Áp dụng actions',
  () => {
    const barSrc = readSource('src/components/shared/GlobalListFilterBar.tsx');
    const sheetSrc = readSource(
      'src/components/shared/GlobalFilterBottomSheet.tsx'
    );
    assert.ok(barSrc.includes('data-global-list-filter-bar="true"'));
    assert.ok(barSrc.includes('<span>Lọc</span>'));
    assert.ok(barSrc.includes('bg-[#155DFC] text-white'));
    assert.ok(barSrc.includes('bg-[#F3F4F6] text-[#4A5565]'));
    assert.ok(sheetSrc.includes('data-global-filter-sheet="true"'));
    assert.ok(sheetSrc.includes('Đặt lại') && sheetSrc.includes('Áp dụng'));
    assert.ok(sheetSrc.includes('bg-[#155DFC]'));
  }
);

runTest(
  'C2: ALL 8 applicable document list screens across P1, P2, P5, P7, P8/P9, P10 adopt GlobalListFilterBar (Matrix A)',
  () => {
    const applicableListScreens = [
      'src/modules/transfer-out/screens/TransferOutboundListScreen.tsx',
      'src/modules/transfer-in/screens/TransferInboundListScreen.tsx',
      'src/modules/stocktake/screens/StocktakeListScreen.tsx',
      'src/modules/epc-disposal/screens/EpcDisposalListScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchListScreen.tsx',
      'src/modules/packing-receiving/screens/SupplierReceivingListScreen.tsx',
      'src/modules/packing-receiving/screens/PackingListScreen.tsx',
      'src/modules/packing-receiving/screens/PackingListSelectionScreen.tsx',
    ];

    for (const filePath of applicableListScreens) {
      const src = readSource(filePath);
      assert.ok(
        src.includes('<GlobalListFilterBar'),
        `${filePath} must adopt GlobalListFilterBar`
      );
      assert.ok(
        src.includes('onOpenFilter='),
        `${filePath} must expose Lọc filter sheet trigger`
      );
    }

    // PackingListSelectionScreen must NOT fabricate fake status tags (eligible-only contract)
    const selectPlSrc = readSource(
      'src/modules/packing-receiving/screens/PackingListSelectionScreen.tsx'
    );
    assert.ok(
      !selectPlSrc.includes('statusTags='),
      'PackingListSelectionScreen must not invent fake status tags'
    );

    // P8 and P7 wire their new standardized filter sheets
    assert.ok(
      readSource('src/modules/epc-batch/screens/EpcBatchListScreen.tsx').includes(
        '<EpcBatchFilterSheet'
      ),
      'EpcBatchListScreen must render EpcBatchFilterSheet'
    );
    assert.ok(
      readSource(
        'src/modules/epc-disposal/screens/EpcDisposalListScreen.tsx'
      ).includes('<DisposalFilterSheet'),
      'EpcDisposalListScreen must render DisposalFilterSheet'
    );
  }
);

runTest(
  'C3: P8 batchSelectors supports supplier, createdDate, receivedDate (with unknown-date integrity), progressFilter, sortBy, status counts, and active filter count',
  () => {
    const batches = buildInitialP8WebCreatedBatches();
    // Warehouse WH-A has BATCH-001 (SUP-NCC-X), BATCH-002 (SUP-NCC-Y), BATCH-003 (SUP-NCC-Z, receivedDate null)
    const suppliers = extractBatchSupplierOptions(batches, 'WH-A');
    assert.equal(suppliers.length, 3);

    const supFiltered = filterEpcBatches(batches, 'WH-A', {
      ...DEFAULT_BATCH_LIST_FILTERS,
      supplierId: 'SUP-NCC-Y',
    });
    assert.equal(supFiltered.length, 1);
    assert.equal(supFiltered[0].id, 'BATCH-002');

    const dateFiltered = filterEpcBatches(batches, 'WH-A', {
      ...DEFAULT_BATCH_LIST_FILTERS,
      createdDateFrom: '2026-04-26',
      createdDateTo: '2026-04-27',
    });
    assert.equal(dateFiltered.length, 2);

    const counts = computeBatchStatusCounts(
      batches,
      'WH-A',
      DEFAULT_BATCH_LIST_FILTERS
    );
    assert.equal(counts.ALL, 3);
    assert.equal(counts[EpcBatchStatus.SENT_TO_SUPPLIER], 3);
    assert.equal(counts[EpcBatchStatus.RECONCILING], 0);
    assert.equal(counts[EpcBatchStatus.COMPLETED], 0);

    assert.equal(
      countActiveBatchAdvancedFilters({
        ...DEFAULT_BATCH_LIST_FILTERS,
        supplierId: 'SUP-NCC-X',
        createdDateFrom: '2026-04-25',
        progressFilter: 'NOT_STARTED',
        sortBy: 'CODE_ASC',
      }),
      4
    );
  }
);

runTest(
  'C4: P7 disposalSelectors supports authoritative reasonCode, createdAt date range, sorting, and activeFilterCount',
  () => {
    const docs = [
      {
        id: 'DSP-1',
        documentCode: 'XH-0001',
        documentType: 'EPC_DISPOSAL' as const,
        warehouseId: 'WH-A',
        status: EpcDisposalStatus.DRAFT,
        createdAt: '2026-05-01T08:00:00.000Z',
        updatedAt: '2026-05-01T08:00:00.000Z',
        createdById: 'U1',
        createdByName: 'User 1',
        reasonCode: DisposalReasonCode.DAMAGED,
        customReason: null,
        reasonDisplay: 'Hư hỏng',
        acceptedEpcLines: [],
        completedAt: null,
        completedById: null,
        completedByName: null,
        finalDisposalEvidence: [],
      },
      {
        id: 'DSP-2',
        documentCode: 'XH-0002',
        documentType: 'EPC_DISPOSAL' as const,
        warehouseId: 'WH-A',
        status: EpcDisposalStatus.COMPLETED,
        createdAt: '2026-05-03T08:00:00.000Z',
        updatedAt: '2026-05-03T08:00:00.000Z',
        createdById: 'U1',
        createdByName: 'User 1',
        reasonCode: DisposalReasonCode.EXPIRED,
        customReason: null,
        reasonDisplay: 'Hết hạn',
        acceptedEpcLines: [],
        completedAt: '2026-05-03T09:00:00.000Z',
        completedById: 'U1',
        completedByName: 'User 1',
        finalDisposalEvidence: [],
      },
    ];

    const res = filterDisposalDocumentsWithCounts(docs, {
      activeWarehouseId: 'WH-A',
      searchQuery: '',
      statusTab: 'ALL',
      filters: {
        ...DEFAULT_DISPOSAL_LIST_FILTERS,
        reasonCode: DisposalReasonCode.EXPIRED,
        dateFrom: '2026-05-02',
      },
    });

    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].id, 'DSP-2');
    assert.equal(res.activeFilterCount, 2);
    assert.equal(countActiveDisposalFilters(DEFAULT_DISPOSAL_LIST_FILTERS), 0);
  }
);

// ---------------------------------------------------------------------------
// GROUP D — REQ-04: Remove Redundant EPC Status Badges
// ---------------------------------------------------------------------------
runTest(
  'D1: EpcBatchTagCard removes redundant Chưa quét, Hợp lệ, and Lỗi badges while preserving lifecycle copy, invalid reasons, lockedReason, copy button, and Trash2 delete',
  () => {
    const src = readSource('src/modules/epc-batch/components/EpcBatchTagCard.tsx');
    assert.ok(!src.includes('>Chưa quét<') && !src.includes('\n            Chưa quét\n'));
    assert.ok(!src.includes('\n            Hợp lệ\n') && !src.includes('\n          Hợp lệ\n'));
    assert.ok(!src.includes('\n            Lỗi\n'));

    // Meaningful metadata & controls MUST remain intact
    assert.ok(src.includes('getBatchTagReceiptStateLabel('));
    assert.ok(src.includes('formatReceiptTransitionLabel('));
    assert.ok(src.includes('Lý do: {props.reason}'));
    assert.ok(src.includes('props.lockedReason'));
    assert.ok(src.includes('<EpcCopyButton'));
    assert.ok(src.includes('<Trash2'));
  }
);

// ---------------------------------------------------------------------------
// GROUP E — REQ-05 & REQ-06: High-Density Batch Simulation & Global Raw Scanning Consistency
// ---------------------------------------------------------------------------
runTest(
  'E1: buildP8HighDensityScanPlan produces high-density (>=18, <=24) unique EPC observations without fabricating valid batch membership or altering expectedCount',
  () => {
    const repo = new MockDomainRepository();
    ensureP8BatchFixturesSeeded(repo);
    const snap = repo.getSnapshot();
    const batch1 = snap.epcBatches
      .filter(isEpcBatchDocument)
      .find((b) => b.id === 'BATCH-001')!;
    const expectedBefore = batch1.expectedEpcMemberships.length;

    const plan = buildP8HighDensityScanPlan(snap, batch1);
    assert.ok(
      plan.length >= 18 && plan.length <= 24,
      `Expected 18..24 high-density observations, got ${plan.length}`
    );

    // Zero duplicate EPCs in the plan
    const uniqueNormalized = new Set(
      plan.map((e) => e.rawValue.trim().toUpperCase())
    );
    assert.equal(
      uniqueNormalized.size,
      plan.length,
      'High-density scan plan must not contain duplicate EPCs'
    );

    // All actual eligible batch tags (CREATED + CANCELLED_BY_BATCH + LOST = 11) must be present
    const actualEligibleCodes = batch1.expectedEpcMemberships
      .filter(
        (m) =>
          m.receiptState === BatchTagReceiptState.CREATED ||
          m.receiptState === BatchTagReceiptState.CANCELLED_BY_BATCH ||
          m.receiptState === BatchTagReceiptState.LOST
      )
      .map((m) => m.canonicalEpcCode);

    for (const code of actualEligibleCodes) {
      assert.ok(
        uniqueNormalized.has(code),
        `Eligible batch tag ${code} should be included in high-density plan`
      );
    }

    // Batch expectedEpcMemberships count must NOT be mutated
    assert.equal(batch1.expectedEpcMemberships.length, expectedBefore);
  }
);

runTest(
  'E2: EpcBatchRecordDialog and ValidOnlyRecordingDialog conform to Global Raw Scanning Confirmation Standard (neutral total count, zero valid/invalid leak, HMK Primary Blue CTA)',
  () => {
    const p8Dialogs = readSource(
      'src/modules/epc-batch/components/EpcBatchDialogs.tsx'
    );
    assert.ok(p8Dialogs.includes('Ghi nhận EPC đã quét?'));
    assert.ok(p8Dialogs.includes('Bạn đã quét'));
    assert.ok(
      !p8Dialogs.includes('• Hợp lệ:') && !p8Dialogs.includes('• Lỗi:'),
      'EpcBatchRecordDialog must NOT display valid/invalid breakdown'
    );
    assert.ok(
      !p8Dialogs.includes('bg-[#030213]'),
      'EpcBatchRecordDialog must use HMK Primary Blue instead of black #030213'
    );

    const p7Dialog = readSource(
      'src/modules/epc-disposal/components/ValidOnlyRecordingDialog.tsx'
    );
    assert.ok(
      !p7Dialog.includes('Sẽ ghi nhận {validCount} EPC hợp lệ'),
      'ValidOnlyRecordingDialog must NOT leak valid/invalid counts'
    );
    assert.ok(
      p7Dialog.includes('bg-[#155DFC]') && !p7Dialog.includes('bg-[#030213]'),
      'ValidOnlyRecordingDialog must use HMK Primary Blue confirm CTA'
    );
  }
);

runTest(
  'E3: P8 RFID/QR, P7 Disposal, and P5 Stocktake raw scanners maintain neutral raw observation tone and Primary Blue confirmation styling (Matrix B)',
  () => {
    const p8Rfid = readSource(
      'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx'
    );
    const p8Qr = readSource(
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx'
    );
    const p7Scan = readSource(
      'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx'
    );
    const p5Scan = readSource(
      'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx'
    );

    for (const [label, src] of [
      ['P8 RFID', p8Rfid],
      ['P8 QR', p8Qr],
      ['P7 Disposal', p7Scan],
    ] as const) {
      assert.ok(
        !src.includes("statusTone: 'valid'") &&
          !src.includes("statusTone: 'invalid'"),
        `${label} raw scanner must use neutral statusTone during scanning`
      );
      assert.ok(
        !src.includes('statusBadge:'),
        `${label} raw scanner must not attach valid/invalid statusBadge during scanning`
      );
    }

    assert.ok(
      p7Scan.includes('Ghi nhận (${batchValidation.totalCapturedCount} EPC)'),
      'P7 Disposal FAB must show neutral total captured EPC count'
    );
    assert.ok(
      !p5Scan.includes('confirmTone="dark"'),
      'P5 StocktakeRfidScannerScreen must not use dark confirmTone on confirmation dialog'
    );
  }
);

// Summary
const passedCount = results.filter((r) => r.passed).length;
const failedCount = results.length - passedCount;
console.log(
  `\nSummary: ${passedCount}/${results.length} passed, ${failedCount} failed.\n`
);

if (failedCount > 0) {
  process.exit(1);
}
