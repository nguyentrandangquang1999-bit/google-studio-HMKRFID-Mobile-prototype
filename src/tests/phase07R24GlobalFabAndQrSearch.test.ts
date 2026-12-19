/**
 * Phase 07 R2.4 — Global Floating Action Menu & QR-Assisted EPC Search Verification Suite
 * Target Version: 2.0.4
 *
 * Verifies:
 * - Góp ý #2.1: HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0 (AC-01..AC-11, AC-24)
 * - Góp ý #2.2: HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0 (AC-12..AC-22, AC-25..AC-26)
 * - Zero regressions on Notice 1626:14, P6 DISABLED_CANCELLED, Completed read-only isolation,
 *   and zero domain mutation invariants across P5/P8/P9/P10/Full Repository.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import {
  PHASE_07_R2_4_BASELINE,
  verifyFoundationInvariants,
} from '../docs/implementationStatus';
import {
  PHASE_07_R2_2_UX_OVERRIDES,
  PHASE_07_R2_4_COVERAGE_MATRIX,
  PHASE_07_R2_4_UX_OVERRIDES,
} from '../docs/phase07R22UxOverrideRegister';
import { MockDomainRepository } from '../services/repositories/mockRepository';
import {
  EPC_QR_INVALID_MESSAGE,
  EPC_QR_SEARCH_INTENT,
  filterEpcRowsWithSequence,
  findSiblingTabEpcMatch,
  HUMAN_BA_UX_AUTHORITY,
  parseAndValidateEpcQrSearchPayload,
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
// R24-T01 — Strict QR EPC Payload Parsing & Validation (AC-15)
// ---------------------------------------------------------------------------
test(
  'R24-T01',
  'QR payload validator accepts canonical EPCs and rejects Location/URL/SKU/Document/malformed payloads',
  () => {
    assert(
      EPC_QR_SEARCH_INTENT === 'EPC_LIST_SEARCH',
      `Expected EPC_LIST_SEARCH intent, got ${EPC_QR_SEARCH_INTENT}`
    );
    assert(
      EPC_QR_INVALID_MESSAGE ===
        'Mã QR không chứa EPC hợp lệ. Vui lòng quét lại.',
      `Unexpected invalid QR message: ${EPC_QR_INVALID_MESSAGE}`
    );

    // Valid EPC formats
    const valid1 = parseAndValidateEpcQrSearchPayload('  epc-001  ');
    assert(valid1.valid && valid1.canonicalEpc === 'EPC-001', 'Failed simple EPC');

    const valid2 = parseAndValidateEpcQrSearchPayload(
      'EPC-3034257BF7194E4000000001'
    );
    assert(
      valid2.valid && valid2.canonicalEpc === 'EPC-3034257BF7194E4000000001',
      'Failed hex-like EPC'
    );

    const valid3 = parseAndValidateEpcQrSearchPayload('EPC79661087');
    assert(valid3.valid && valid3.canonicalEpc === 'EPC79661087', 'Failed compact EPC');

    const valid4 = parseAndValidateEpcQrSearchPayload('3034257BF7194E4000000001');
    assert(
      valid4.valid && valid4.canonicalEpc === '3034257BF7194E4000000001',
      'Failed 24-hex raw EPC'
    );

    // Non-EPC payloads that MUST be rejected
    const invalidPayloads = [
      '',
      '   ',
      'QR-LOC-WH-A-SHELF-01',
      'LOC-A-01-02',
      'https://hmk.vn/locations/LOC-01',
      'http://example.com/epc/123',
      'SKU-GK-001',
      'PL-2026-001',
      'KK-2026-0001',
      'PXH-2026-0001',
      'PN-2026-0001',
      'LOT-2026-0001',
      'HELLO WORLD WITH SPACES',
      '###@@@!!!',
    ];

    for (const payload of invalidPayloads) {
      const parsed = parseAndValidateEpcQrSearchPayload(payload);
      assert(
        !parsed.valid,
        `Expected invalid QR payload to be rejected: "${payload}"`
      );
      assert(
        parsed.errorMessage === EPC_QR_INVALID_MESSAGE,
        `Expected canonical error message for "${payload}", got "${parsed.errorMessage}"`
      );
      assert(
        parsed.canonicalEpc === null,
        `Expected null canonicalEpc for rejected payload "${payload}"`
      );
    }
  }
);

// ---------------------------------------------------------------------------
// R24-T02 — Exact-Match QR Search vs Partial Manual Search & Sequence Integrity (AC-17, AC-18)
// ---------------------------------------------------------------------------
test(
  'R24-T02',
  'EXACT QR search matches only exact canonical EPC while preserving #01.. sequence numbers & duplicate invalid rows',
  () => {
    const rows = [
      { id: 'r1', epc: 'EPC-0010' },
      { id: 'r2', epc: 'EPC-001' },
      { id: 'r3', epc: 'EPC-0011' },
      { id: 'r4', epc: 'EPC-001' }, // duplicate invalid observation
      { id: 'r5', epc: 'EPC-002' },
    ];

    // QR EXACT match for EPC-001 MUST NOT match EPC-0010 or EPC-0011, MUST preserve both r2 (#02) and r4 (#04)
    const exactResult = filterEpcRowsWithSequence(
      rows,
      (r) => r.epc,
      'epc-001',
      'EXACT'
    );
    assert(
      exactResult.length === 2,
      `Expected 2 exact rows (including duplicate observation), got ${exactResult.length}`
    );
    assert(
      exactResult[0].item.id === 'r2' && exactResult[0].sequenceLabel === '#02',
      `Expected #02 for r2, got ${exactResult[0].sequenceLabel}`
    );
    assert(
      exactResult[1].item.id === 'r4' && exactResult[1].sequenceLabel === '#04',
      `Expected #04 for r4, got ${exactResult[1].sequenceLabel}`
    );

    // Manual PARTIAL match for EPC-001 returns r1, r2, r3, r4
    const partialResult = filterEpcRowsWithSequence(
      rows,
      (r) => r.epc,
      'EPC-001',
      'PARTIAL'
    );
    assert(
      partialResult.length === 4,
      `Expected 4 partial matches, got ${partialResult.length}`
    );

    // Original source array untouched (counters invariant AC-18)
    assert(rows.length === 5, 'Source list must remain unmodified');
  }
);

// ---------------------------------------------------------------------------
// R24-T03 — Sibling-Tab Cross-Check Hint Without Auto-Switching (AC-13, AC-14)
// ---------------------------------------------------------------------------
test(
  'R24-T03',
  'findSiblingTabEpcMatch locates EPC in sibling tabs for manual hint without auto-switching',
  () => {
    const siblingTabs = [
      {
        tabId: 'VALID',
        tabLabel: 'Hợp lệ',
        epcCodes: ['EPC-A-001', 'EPC-A-002'],
      },
      {
        tabId: 'INVALID',
        tabLabel: 'Không hợp lệ',
        epcCodes: ['EPC-ERR-999'],
      },
    ];

    const matchValid = findSiblingTabEpcMatch('epc-a-002', siblingTabs);
    assert(matchValid !== null, 'Expected sibling tab match in Hợp lệ');
    assert(
      matchValid.tabId === 'VALID' &&
        matchValid.tabLabel === 'Hợp lệ' &&
        matchValid.matchCount === 1,
      `Unexpected sibling match: ${JSON.stringify(matchValid)}`
    );

    const matchNone = findSiblingTabEpcMatch('EPC-NOT-EXIST-404', siblingTabs);
    assert(matchNone === null, 'Expected null when EPC exists in no sibling tab');

    // Exact match does not falsely suggest EPC-A-0010 when querying EPC-A-001
    const noPrefixFalsePositive = findSiblingTabEpcMatch('EPC-A-00', siblingTabs);
    assert(
      noPrefixFalsePositive === null,
      'Sibling tab hint must use canonical exact match'
    );
  }
);

// ---------------------------------------------------------------------------
// R24-T04 — Zero Domain Mutation Invariant across P5/P8/P9/P10 & Repository (AC-19..AC-22, AC-25)
// ---------------------------------------------------------------------------
test(
  'R24-T04',
  'QR-assisted EPC search causes ZERO mutations to repository, P5 snapshot, P8/P9 batch, P10 receiving, or inventory',
  () => {
    const repo = new MockDomainRepository({ storage: null });
    const snapshotBefore = JSON.stringify(repo.getSnapshot());
    const snap = repo.getSnapshot();

    // Simulate QR search operations across every entity family in the snapshot
    const probeCodes = [
      ...snap.epcs.slice(0, 5).map((e) => e.epcCode),
      'EPC-UNKNOWN-PROBE-999',
      'QR-LOC-WH-A-01',
    ];
    for (const raw of probeCodes) {
      const parsed = parseAndValidateEpcQrSearchPayload(raw);
      if (parsed.valid && parsed.canonicalEpc) {
        filterEpcRowsWithSequence(
          snap.epcs,
          (e) => e.epcCode,
          parsed.canonicalEpc,
          'EXACT'
        );
        findSiblingTabEpcMatch(parsed.canonicalEpc, [
          {
            tabId: 'ALL',
            tabLabel: 'Hợp lệ',
            epcCodes: snap.epcs.map((e) => e.epcCode),
          },
        ]);
      }
    }

    const snapshotAfter = JSON.stringify(repo.getSnapshot());
    assert(
      snapshotBefore === snapshotAfter,
      'Repository snapshot fingerprint changed after read-only QR EPC search!'
    );
  }
);

// ---------------------------------------------------------------------------
// R24-T05 — Shared GlobalFloatingActionMenu, EpcQrSearchModal & EpcListSearchBar Contracts
// ---------------------------------------------------------------------------
test(
  'R24-T05',
  'Shared FAB, QR Search Modal, and Search Bar implement all design & safety specifications',
  () => {
    const fabSource = readSource(
      'src/components/shared/GlobalFloatingActionMenu.tsx'
    );
    assert(
      fabSource.includes('#155DFC') &&
        fabSource.includes('w-[54px] h-[54px]') &&
        fabSource.includes('MoreHorizontal') &&
        fabSource.includes("ariaLabel = 'Thao tác'") &&
        fabSource.includes('aria-label={open ?') &&
        fabSource.includes('selectionBadgeCount') &&
        fabSource.includes('disabledReason') &&
        fabSource.includes('useAdaptiveFloatingMenu'),
      'GlobalFloatingActionMenu missing required HMK Blue 54px FAB / MoreHorizontal / aria-label / disabledReason / adaptive hook spec'
    );
    assert(
      !/import[^;]*\bPlus\b|<Plus\b/.test(fabSource),
      'GlobalFloatingActionMenu must NOT import or render Plus (+) icon for the FAB trigger'
    );
    assert(
      !fabSource.includes('bg-black/') &&
        !fabSource.includes('global-fab-backdrop') &&
        fabSource.includes('data-adaptive-fab="true"'),
      'GlobalFloatingActionMenu must operate as Adaptive Floating Action Menu without a darkened backdrop (Phase 08 Refinement #03 REQ-03)'
    );

    const qrModalSource = readSource(
      'src/components/shared/EpcQrSearchModal.tsx'
    );
    assert(
      qrModalSource.includes('EPC_QR_SEARCH_INTENT') &&
        qrModalSource.includes('parseAndValidateEpcQrSearchPayload') &&
        qrModalSource.includes('scanSimulationService') &&
        qrModalSource.includes('Quét QR tìm EPC'),
      'EpcQrSearchModal missing strict EPC_LIST_SEARCH intent or payload validator'
    );
    assert(
      !qrModalSource.includes('mockDomainRepository'),
      'EpcQrSearchModal must remain strictly read-only and never import mockDomainRepository'
    );

    const controlsSource = readSource(
      'src/components/shared/EpcListStandardControls.tsx'
    );
    assert(
      controlsSource.includes('useEpcSearchState') &&
        controlsSource.includes('Quét QR tìm EPC') &&
        controlsSource.includes('EpcQrSearchModal') &&
        controlsSource.includes('Khớp chính xác QR') &&
        controlsSource.includes('Không tìm thấy EPC phù hợp.') &&
        controlsSource.includes('Quét lại') &&
        controlsSource.includes('siblingTabHint') &&
        controlsSource.includes('hideInlineDeleteButton'),
      'EpcListStandardControls missing R2.4 QR search button, exact-match badge, empty-state actions, or hideInlineDeleteButton'
    );
  }
);

// ---------------------------------------------------------------------------
// R24-T06 — Global Footer Consolidation Audit across ALL 9 Modules (P1–P5, P7–P10)
// ---------------------------------------------------------------------------
test(
  'R24-T06',
  'All bottom business footers across P1–P5 & P7–P10 are replaced by GlobalFloatingActionMenu',
  () => {
    const allModuleTsx = walkTsxFiles('src/modules');
    const filesWithFooter = allModuleTsx.filter((rel) =>
      readSource(rel).includes('<footer')
    );
    assert(
      filesWithFooter.length === 0,
      `Found unconsolidated <footer> elements in: ${filesWithFooter.join(', ')}`
    );

    const requiredFabFiles = [
      // P1
      'src/modules/transfer-out/components/TransferActionFooter.tsx',
      'src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx',
      'src/modules/transfer-out/screens/TransferScannerScreen.tsx',
      // P2
      'src/modules/transfer-in/components/ReceivingActionFooter.tsx',
      'src/modules/transfer-in/screens/NonRfidReceivingEditorView.tsx',
      'src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx',
      'src/modules/transfer-in/screens/ReceivingScannerScreen.tsx',
      // P3
      'src/modules/location-transfer/screens/LocationTransferSetupScreen.tsx',
      'src/modules/location-transfer/screens/LocationTransferResultScreen.tsx',
      'src/modules/location-transfer/screens/LocationEpcDetailScreen.tsx',
      'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx',
      // P5
      'src/modules/stocktake/screens/StocktakeCreateScreen.tsx',
      'src/modules/stocktake/screens/StocktakeQrScannerScreen.tsx',
      'src/modules/stocktake/screens/StocktakeDetailScreen.tsx',
      'src/modules/stocktake/screens/StocktakeResultScreen.tsx',
      'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx',
      'src/modules/stocktake/screens/StocktakeSummaryScreen.tsx',
      'src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx',
      // P7
      'src/modules/epc-disposal/screens/DisposalCreateScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalDocumentDetailScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx',
      // P8 & P9
      'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchCompletedScreen.tsx',
      // P10
      'src/modules/packing-receiving/screens/PackingListDetailScreen.tsx',
      'src/modules/packing-receiving/screens/SupplierReceivingEditorScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingQuantityScreen.tsx',
    ];

    for (const rel of requiredFabFiles) {
      const src = readSource(rel);
      assert(
        src.includes('GlobalFloatingActionMenu'),
        `Missing GlobalFloatingActionMenu in ${rel}`
      );
    }

    // Verify all EpcBulkSelectionBar instances (direct + R2.7 shared RawScanningEpcListSection)
    // hide inline delete so FAB menu is sole bulk-delete trigger
    const bulkBarFiles = allModuleTsx.filter((rel) =>
      readSource(rel).includes('<EpcBulkSelectionBar')
    );
    const rawScannerFiles = allModuleTsx.filter((rel) =>
      readSource(rel).includes('<RawScanningEpcListSection')
    );
    const sharedRawSrc = readSource(
      'src/components/shared/RawScanningEpcListSection.tsx'
    );
    assert(
      sharedRawSrc.includes('<EpcBulkSelectionBar') &&
        sharedRawSrc.includes('hideInlineDeleteButton'),
      'RawScanningEpcListSection.tsx must render EpcBulkSelectionBar with hideInlineDeleteButton'
    );
    assert(
      bulkBarFiles.length + rawScannerFiles.length >= 10,
      `Expected >= 10 screens using EpcBulkSelectionBar (direct or via RawScanningEpcListSection), got ${bulkBarFiles.length + rawScannerFiles.length}`
    );
    for (const rel of bulkBarFiles) {
      const src = readSource(rel);
      assert(
        src.includes('hideInlineDeleteButton'),
        `Missing hideInlineDeleteButton on EpcBulkSelectionBar in ${rel}`
      );
    }
  }
);

// ---------------------------------------------------------------------------
// R24-T07 — Mandatory Direct Controls, Notice 1626:14, QR Isolation & Read-Only Guards
// ---------------------------------------------------------------------------
test(
  'R24-T07',
  'Mandatory direct scan/radar/P9-reopen controls, Notice 1626:14, QR isolation, and read-only safety remain intact',
  () => {
    // P10 Notice 1626:14 — ReceivingRfidScannerScreen MUST NOT expose Radar / Tìm EPC
    const p10Scanner = readSource(
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx'
    );
    assert(
      !p10Scanner.includes('Tìm EPC') &&
        !p10Scanner.includes('openContextualRadar') &&
        !p10Scanner.includes('P4_ROUTE_PATHS'),
      'Notice 1626:14 violated on ReceivingRfidScannerScreen.tsx!'
    );

    // P9 EpcBatchCompletedScreen — direct orange Reopen button preserved + strictly read-only
    const p9Completed = readSource(
      'src/modules/epc-batch/screens/EpcBatchCompletedScreen.tsx'
    );
    assert(
      p9Completed.includes('Mở lại Lô (Gỡ lỗi)') &&
        p9Completed.includes('#F54900') &&
        p9Completed.includes('EpcListSearchBar') &&
        p9Completed.includes('applyQrSearchResult') &&
        !p9Completed.includes('EpcSelectionCheckbox') &&
        !p9Completed.includes('EpcBulkSelectionBar'),
      'P9 EpcBatchCompletedScreen violated direct Reopen or read-only constraints!'
    );

    // P8 EpcBatchQrScannerScreen — QR EPC search strictly isolated from controller.injectScan
    const p8QrScanner = readSource(
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx'
    );
    assert(
      p8QrScanner.includes('onQrScanResult={handleQrSearchResult}') &&
        p8QrScanner.includes('applyQrSearchResult(epcCode)'),
      'P8 EpcBatchQrScannerScreen must route EpcListSearchBar QR results strictly to handleQrSearchResult'
    );

    // P3 LocationTransferResultPanel — QR search disabled on SKU-only UNSCANNED tab
    const p3Panel = readSource(
      'src/modules/location-transfer/components/LocationTransferResultPanel.tsx'
    );
    assert(
      p3Panel.includes("enableQrSearch={activeTab !== 'UNSCANNED'}"),
      'P3 LocationTransferResultPanel must disable QR EPC search on SKU-only UNSCANNED tab'
    );

    // P10 ReceivingEpcDetailScreen preserves P4 Radar Tìm EPC + Hủy gán
    const p10Detail = readSource(
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx'
    );
    assert(
      p10Detail.includes('Tìm EPC') &&
        p10Detail.includes('Hủy gán') &&
        p10Detail.includes('onQrScanResult={handleQrSearchResult}'),
      'P10 ReceivingEpcDetailScreen missing inline Tìm EPC / Hủy gán or QR search wiring'
    );

    // All individual EPC list screens wire onQrScanResult
    const epcSearchScreens = [
      'src/modules/transfer-out/screens/TransferEpcDetailScreen.tsx',
      'src/modules/transfer-out/screens/TransferScannerScreen.tsx',
      'src/modules/transfer-in/screens/ReceivingEpcDetailScreen.tsx',
      'src/modules/transfer-in/screens/ReceivingScannerScreen.tsx',
      'src/modules/location-transfer/screens/LocationEpcDetailScreen.tsx',
      'src/modules/location-transfer/screens/LocationRfidScannerScreen.tsx',
      'src/modules/stocktake/screens/StocktakeRfidScannerScreen.tsx',
      'src/modules/stocktake/screens/StocktakeEpcDetailScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalScannerScreen.tsx',
      'src/modules/epc-disposal/screens/DisposalEpcDetailScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchDetailScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchRfidScannerScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchQrScannerScreen.tsx',
      'src/modules/epc-batch/screens/EpcBatchCompletedScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingRfidScannerScreen.tsx',
      'src/modules/packing-receiving/screens/ReceivingEpcDetailScreen.tsx',
    ];
    for (const rel of epcSearchScreens) {
      const src = readSource(rel);
      assert(
        src.includes('onQrScanResult=') && src.includes('searchMode={searchMode}'),
        `Missing exact-match QR search wiring in ${rel}`
      );
    }
  }
);

// ---------------------------------------------------------------------------
// R24-T08 — Version Bump (2.0.4), UX Override Register & Permanent Scope Guards
// ---------------------------------------------------------------------------
test(
  'R24-T08',
  'Version 2.0.4, Phase 07 R2.4 baseline, UX Override Register, and P6/Out-Of-Scope guards verified',
  () => {
    const pkg = JSON.parse(readSource('package.json')) as {
      version: string;
      scripts: Record<string, string>;
    };
    const [major, minor, patch] = pkg.version.split('.').map(Number);
    assert(
      major > 2 || (major === 2 && (minor > 0 || patch >= 4)),
      `Expected package.json version >= 2.0.4, got ${pkg.version}`
    );
    assert(
      Boolean(pkg.scripts['test:r24']),
      'Missing test:r24 script in package.json'
    );

    assert(
      HUMAN_BA_UX_AUTHORITY.GLOBAL_FLOATING_ACTION_MENU ===
        'HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0' &&
        HUMAN_BA_UX_AUTHORITY.QR_ASSISTED_EPC_SEARCH ===
          'HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0',
      'Missing R2.4 authority constants in epcListUtils.ts'
    );

    assert(
      PHASE_07_R2_2_UX_OVERRIDES.length === 2,
      'Historical PHASE_07_R2_2_UX_OVERRIDES must remain length 2'
    );
    assert(
      PHASE_07_R2_4_UX_OVERRIDES.length === 2 &&
        PHASE_07_R2_4_UX_OVERRIDES.every(
          (o) => o.classification === 'HUMAN_BA_UX_OVERRIDE'
        ),
      'PHASE_07_R2_4_UX_OVERRIDES must record both HUMAN_BA_UX_OVERRIDE entries'
    );
    assert(
      PHASE_07_R2_4_COVERAGE_MATRIX.length === 9,
      `Expected 9 modules in PHASE_07_R2_4_COVERAGE_MATRIX, got ${PHASE_07_R2_4_COVERAGE_MATRIX.length}`
    );

    const invariantCheck = verifyFoundationInvariants(
      PHASE_07_R2_4_BASELINE,
      MODULE_REGISTRY
    );
    assert(
      invariantCheck.allPassed,
      `PHASE_07_R2_4_BASELINE failed: ${invariantCheck.results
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
  `\nPhase 07 R2.4 Global FAB & QR EPC Search Suite: ${passCount}/${results.length} PASS`
);

if (failCount > 0) {
  process.exit(1);
}
