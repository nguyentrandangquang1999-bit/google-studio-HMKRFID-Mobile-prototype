/**
 * Phase 08 — Human-Led UI/UX Refinement #15 Automated Verification Suite
 * Feature: EPC HISTORY TRACEABILITY — LIST VIEW & EPC DETAIL VIEW (READ-ONLY)
 *
 * Covers:
 * - AC-01..AC-21 & Verification Scenarios TC-01..TC-10:
 *   1. Main Menu item "Truy vết lịch sử EPC" -> /epc/history wiring, Return-to-List policy,
 *      P6 permanent deactivation preservation, and strict UI source invariants (zero <footer>,
 *      zero localStorage.clear, zero hardcoded screenshot sample records, zero bulk RFID/Radar).
 *   2. TC-01: Active EPC lookup, exact-match #1 ranking, and working-warehouse independence.
 *   3. TC-02: Non-active EPC lookup across SOLD, LOST, IN_TRANSIT, RETURNED, CANCELLED_OPERATIONAL,
 *      and unmapped Supplier Batch Tag states (RECEIPT_CONFIRMED, CREATED).
 *   4. TC-03: Single-EPC QR/Barcode payload resolution & strict invalid QR payload rejection.
 *   5. TC-04: Unknown EPC lookup ("Không tìm thấy EPC phù hợp.") without record fabrication.
 *   6. TC-05: EPC without recorded activity history ("Chưa có lịch sử hoạt động") without
 *      fabricating events or timestamps from current state.
 *   7. TC-06: Live P3 Location Transfer integration updating hierarchical location & timeline.
 *   8. TC-07: Full multi-module chronological timeline ordering (Oldest -> Latest), historical
 *      event location preservation, and strict exclusion of DRAFT / CANCELLED documents.
 *   9. TC-08: Exact canonical EPC clipboard copy & honest failure reporting.
 *  10. TC-09: Strict Read-Only Zero-Mutation guarantee over repository & persisted storage.
 *  11. TC-10: RBAC warehouse-scope enforcement without leaking restricted EPC location/history.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  MODULE_REGISTRY,
  ModuleImplementationStatus,
} from '../app/ModuleRegistry';
import { defaultRouteRegistry } from '../app/RouteRegistry';
import {
  BatchScanMethod,
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
} from '../domain/models/epcBatch';
import {
  DisposalReasonCode,
  EpcDisposalDocument,
  EpcDisposalStatus,
} from '../domain/models/epcDisposal';
import { ProductEpcLifecycleState } from '../domain/models/epcLifecycle';
import { LocationScanMode } from '../domain/models/locationTransfer';
import {
  PackingListStatus,
  SupplierReceivingDocument,
  SupplierReceivingStatus,
  SupplierReceivingType,
} from '../domain/models/packingReceiving';
import {
  DEFAULT_DEMO_ACTOR,
  DEMO_ACTOR_PROFILES,
} from '../domain/models/permissions';
import {
  StocktakeDocument,
  StocktakeEpcValidationOutcome,
  StocktakeLocationProgressStatus,
  StocktakeStatus,
} from '../domain/models/stocktake';
import {
  PendingCorrectionIntent,
  TransferDocument,
  TransferGoodsType,
  TransferReceivingProgressStatus,
  TransferStatus,
} from '../domain/models/transfer';
import { EPC_TRACEABILITY_MODULE_RENDERERS } from '../modules/epc-traceability/epcTraceabilityModuleRenderers';
import {
  getTraceableEpcDetail,
  projectEpcActivityTimeline,
  queryTraceableEpcs,
  TRACEABILITY_NO_TIMESTAMP_CARD_LABEL,
} from '../modules/epc-traceability/services/epcTraceabilityService';
import { ensureP8BatchFixturesSeeded } from '../modules/epc-batch/services/batchFixtureProvider';
import { MAIN_MENU_ITEMS } from '../modules/foundation/menuRegistry';
import { ensureP3FixturesSeeded } from '../modules/location-transfer/services/locationFixtureProvider';
import { completeLocationTransfer } from '../modules/location-transfer/services/locationTransferService';
import { validateScannedBatchForLocationTransfer } from '../modules/location-transfer/services/locationTransferValidation';
import { ensureP10FixturesSeeded } from '../modules/packing-receiving/services/packingReceivingFixtureProvider';
import { ensureP1MasterFixturesSeeded } from '../modules/transfer-out/services/transferFixtureProvider';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
} from '../services/navigation/returnToListPolicy';
import {
  MockDomainRepository,
  StorageAdapter,
} from '../services/repositories/mockRepository';
import { ensureV200DatasetMigration } from '../services/repositories/v200Migration';
import {
  copyRawEpcToClipboard,
  EPC_QR_INVALID_MESSAGE,
  parseAndValidateEpcQrSearchPayload,
} from '../services/utils/epcListUtils';

class MemoryStorage implements StorageAdapter {
  private readonly store = new Map<string, string>();
  public writeCount = 0;

  public getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  public setItem(key: string, value: string): void {
    this.store.set(key, value);
    this.writeCount += 1;
  }

  public removeItem(key: string): void {
    this.store.delete(key);
  }
}

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function recordTest(
  id: string,
  name: string,
  fn: () => string | void
): void {
  try {
    const detail = fn();
    results.push({
      id,
      name,
      passed: true,
      detail: detail ?? 'PASS',
    });
  } catch (err) {
    results.push({
      id,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

async function recordAsyncTest(
  id: string,
  name: string,
  fn: () => Promise<string | void>
): Promise<void> {
  try {
    const detail = await fn();
    results.push({
      id,
      name,
      passed: true,
      detail: detail ?? 'PASS',
    });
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

function createSeededTestRepo(): {
  repo: MockDomainRepository;
  storage: MemoryStorage;
} {
  const storage = new MemoryStorage();
  const repo = new MockDomainRepository({ storage });
  ensureV200DatasetMigration(repo);
  ensureP1MasterFixturesSeeded(repo);
  ensureP3FixturesSeeded(repo);
  ensureP8BatchFixturesSeeded(repo);
  ensureP10FixturesSeeded(repo);
  return { repo, storage };
}

function collectModuleFiles(dirPath: string): string[] {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectModuleFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

async function runSuite(): Promise<void> {
  const staffWhB = DEMO_ACTOR_PROFILES.find(
    (a) => a.actorId === 'ACTOR-STAFF-WHB'
  )!;
  const managerAB = DEMO_ACTOR_PROFILES.find(
    (a) => a.actorId === 'ACTOR-MANAGER-AB'
  )!;

  // -------------------------------------------------------------------------
  // 1. Structural & Navigation Wiring Invariants (AC-01, AC-02, AC-19..AC-21)
  // -------------------------------------------------------------------------
  recordTest(
    'R15-STRUCT-01',
    'Main Menu item "Truy vết lịch sử EPC", ROUTE_EPC_HISTORY renderer, Return-to-List policy, and P6 deactivation preserved',
    () => {
      const menuEntry = MAIN_MENU_ITEMS.find(
        (m) => m.id === 'MENU_EPC_HISTORY'
      );
      assert(menuEntry, 'MENU_EPC_HISTORY must exist in MAIN_MENU_ITEMS');
      assert(
        menuEntry.title === 'Truy vết lịch sử EPC',
        `Expected menu title "Truy vết lịch sử EPC", got "${menuEntry.title}"`
      );
      assert(
        menuEntry.entryRoute === '/epc/history',
        `Expected entryRoute "/epc/history", got "${menuEntry.entryRoute}"`
      );

      const routeDef = defaultRouteRegistry.resolveRouteDefinition('/epc/history');
      assert(
        routeDef.routeId === 'ROUTE_EPC_HISTORY' &&
          routeDef.warehouseRequired === true &&
          routeDef.parentPath === '/',
        'Foundation route /epc/history must require active warehouse and parentPath "/"'
      );
      assert(
        typeof EPC_TRACEABILITY_MODULE_RENDERERS.ROUTE_EPC_HISTORY ===
          'function',
        'ROUTE_EPC_HISTORY must map to EPC_TRACEABILITY_MODULE_RENDERERS'
      );

      assert(
        resolveModuleReturnDestination('NEW_EPC_HISTORY') === '/epc/history',
        'Return-to-List destination for NEW_EPC_HISTORY must resolve to /epc/history'
      );
      const readOnlyGuard = evaluateReturnToListGuard({
        lifecycle: 'READ_ONLY',
        isReadOnly: true,
      });
      assert(
        readOnlyGuard.kind === 'DIRECT_NAVIGATE',
        'Read-only EPC Traceability must navigate directly without draft warning dialogs'
      );
      assert(
        MODULE_REGISTRY.P6.implementationStatus ===
          ModuleImplementationStatus.DISABLED_CANCELLED,
        'P6 must remain permanently DISABLED_CANCELLED'
      );

      return 'Verified Main Menu -> ROUTE_EPC_HISTORY renderer, Return-to-List destination, and P6 deactivation';
    }
  );

  recordTest(
    'R15-STRUCT-02',
    'UI source audit: Design Reference Vietnamese labels, Single-EPC QR modal, zero <footer>, zero localStorage.clear, zero hardcoded screenshot records',
    () => {
      const moduleDir = path.resolve(
        process.cwd(),
        'src/modules/epc-traceability'
      );
      const files = collectModuleFiles(moduleDir);
      assert(files.length >= 7, 'Expected modular epc-traceability files');

      const combinedSource = files
        .map((f) => fs.readFileSync(f, 'utf8'))
        .join('\n');

      const requiredLabels = [
        'Truy vết EPC',
        'Kho làm việc:',
        'Nhập hoặc quét mã EPC...',
        'Bạn có thể nhập tay hoặc quét QR/Barcode EPC.',
        'Không tìm thấy EPC phù hợp.',
        'Mã EPC đang truy vết:',
        'Kho/Chi nhánh hiện tại:',
        'Vị trí hiện tại:',
        'Sao chép EPC',
        'Đã sao chép EPC',
        'Lịch sử hoạt động',
        'Chưa có lịch sử hoạt động',
        'EpcQrSearchModal',
        'createReturnToListFabAction',
      ];
      for (const label of requiredLabels) {
        assert(
          combinedSource.includes(label),
          `Missing required label or contract "${label}" in epc-traceability module`
        );
      }

      const forbiddenTokens = [
        '<footer',
        'localStorage.clear(',
        'EPC-1000',
        'EPC-1001',
        'EPC-1002',
        'HMK Q7',
        'Quầy thu ngân',
        'EpcRadar',
        'ScannerMode.RFID',
      ];
      for (const token of forbiddenTokens) {
        assert(
          !combinedSource.includes(token),
          `Forbidden token "${token}" detected inside epc-traceability module`
        );
      }

      const appSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/App.tsx'),
        'utf8'
      );
      assert(
        appSource.includes('EpcTraceabilityProvider') &&
          appSource.includes('EPC_TRACEABILITY_MODULE_RENDERERS'),
        'App.tsx must mount EpcTraceabilityProvider and EPC_TRACEABILITY_MODULE_RENDERERS'
      );

      return `Audited ${files.length} epc-traceability files: all labels & anti-regression guardrails verified`;
    }
  );

  // -------------------------------------------------------------------------
  // 2. TC-01 — Active EPC Lookup & Working Warehouse Independence
  // -------------------------------------------------------------------------
  recordTest(
    'R15-TC-01',
    'Active EPC lookup ranks exact match #1 and preserves actual EPC warehouse regardless of active working warehouse',
    () => {
      const { repo } = createSeededTestRepo();
      const dataset = repo.getSnapshot();

      // Working in Kho B while looking up EPC-0008 (which physically belongs to Kho A)
      const listInWhB = queryTraceableEpcs(dataset, {
        searchQuery: 'epc-0008',
        activeWarehouseId: 'WH-B',
        actor: managerAB,
      });

      assert(
        listInWhB.items.length === 1,
        `Expected 1 match for epc-0008, got ${listInWhB.items.length}`
      );
      const card = listInWhB.items[0];
      assert(card.canonicalEpcCode === 'EPC-0008', 'Canonical code preserved');
      assert(
        card.statusLabel === 'Active' && card.statusTone === 'GREEN',
        `Expected Active GREEN badge, got ${card.statusLabel}/${card.statusTone}`
      );
      assert(
        card.currentWarehouseId === 'WH-A' &&
          card.cardLocationDisplay === 'Kho A - Khu vực A-01',
        `Expected actual warehouse "Kho A - Khu vực A-01", got "${card.cardLocationDisplay}"`
      );

      const detail = getTraceableEpcDetail(dataset, {
        epcCode: '  epc-0008 ',
        actor: managerAB,
      });
      assert(
        detail.kind === 'FOUND' && detail.summary !== null,
        'Detail lookup for EPC-0008 must succeed'
      );
      assert(
        detail.summary.detailWarehouseDisplay === 'Kho A',
        `Detail warehouse must remain "Kho A" when working in Kho B, got "${detail.summary.detailWarehouseDisplay}"`
      );
      assert(
        detail.summary.detailLocationDisplay === 'Khu vực A-01',
        `Expected location "Khu vực A-01", got "${detail.summary.detailLocationDisplay}"`
      );

      // Exact match priority check: searching "EPC-002" must rank exact "EPC-002" #1
      const partialSearch = queryTraceableEpcs(dataset, {
        searchQuery: 'EPC-00',
        activeWarehouseId: 'WH-A',
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert(
        partialSearch.items.length >= 4,
        'Expected partial matches for prefix "EPC-00"'
      );
      const exactSearch = queryTraceableEpcs(dataset, {
        searchQuery: 'EPC-002',
        activeWarehouseId: 'WH-A',
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert(
        exactSearch.items[0]?.canonicalEpcCode === 'EPC-002',
        'Exact canonical match EPC-002 must rank #1'
      );

      return 'Active EPC lookup & working-warehouse independence verified';
    }
  );

  // -------------------------------------------------------------------------
  // 3. TC-02 — Non-Active EPC Lookup Across All Canonical States
  // -------------------------------------------------------------------------
  recordTest(
    'R15-TC-02',
    'Non-active product EPCs (SOLD, LOST, IN_TRANSIT, RETURNED, CANCELLED_OPERATIONAL) and unmapped Supplier Batch Tags (RECEIPT_CONFIRMED, CREATED) are fully traceable',
    () => {
      const { repo } = createSeededTestRepo();
      // Add RETURNED and CANCELLED_OPERATIONAL EPCs in detached test repository
      repo.commitDomainUpdate((draft) => {
        draft.epcs.push(
          {
            id: 'EPC-ID-RET-901',
            epcCode: 'EPC-RET-901',
            skuId: 'SKU-RFID-A',
            warehouseId: 'WH-A',
            locationId: 'LOC-A-01',
            lifecycleState: ProductEpcLifecycleState.RETURNED,
          },
          {
            id: 'EPC-ID-CAN-902',
            epcCode: 'EPC-CAN-902',
            skuId: 'SKU-RFID-B',
            warehouseId: 'WH-A',
            locationId: null,
            lifecycleState: ProductEpcLifecycleState.CANCELLED_OPERATIONAL,
            operationalCancelledAt: '2026-04-10T09:15:00.000Z',
          }
        );
        return draft;
      });

      const dataset = repo.getSnapshot();

      // Find an unmapped RECEIPT_CONFIRMED tag and a CREATED tag from seeded P8 batches
      let confirmedSupplierTagCode: string | null = null;
      let createdSupplierTagCode: string | null = null;
      const productCodes = new Set(
        dataset.epcs.map((e) => e.epcCode.toUpperCase())
      );

      for (const rawBatch of dataset.epcBatches) {
        const b = rawBatch as EpcBatchDocument;
        for (const m of b.expectedEpcMemberships ?? []) {
          if (productCodes.has(m.canonicalEpcCode.toUpperCase())) continue;
          if (
            !confirmedSupplierTagCode &&
            m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
          ) {
            confirmedSupplierTagCode = m.canonicalEpcCode;
          }
          if (
            !createdSupplierTagCode &&
            m.receiptState === BatchTagReceiptState.CREATED
          ) {
            createdSupplierTagCode = m.canonicalEpcCode;
          }
        }
      }

      assert(
        confirmedSupplierTagCode && createdSupplierTagCode,
        'Expected seeded P8 unmapped RECEIPT_CONFIRMED and CREATED supplier tags'
      );

      const cases: Array<{
        code: string;
        expectedLabel: string;
        locationMustNotPretendActiveShelf?: boolean;
      }> = [
        {
          code: 'EPC-003',
          expectedLabel: 'Đã bán',
          locationMustNotPretendActiveShelf: true,
        },
        {
          code: 'EPC-005',
          expectedLabel: 'Thất lạc',
          locationMustNotPretendActiveShelf: true,
        },
        {
          code: 'EPC-010',
          expectedLabel: 'Đang vận chuyển',
          locationMustNotPretendActiveShelf: true,
        },
        { code: 'EPC-RET-901', expectedLabel: 'Hàng trả' },
        {
          code: 'EPC-CAN-902',
          expectedLabel: 'Hủy tác nghiệp',
          locationMustNotPretendActiveShelf: true,
        },
        {
          code: confirmedSupplierTagCode,
          expectedLabel: 'Đã xác nhận nhận',
        },
        {
          code: createdSupplierTagCode,
          expectedLabel: 'Đã tạo',
        },
      ];

      for (const c of cases) {
        const listRes = queryTraceableEpcs(dataset, {
          searchQuery: c.code,
          activeWarehouseId: 'WH-A',
          actor: DEFAULT_DEMO_ACTOR,
        });
        assert(
          listRes.items.some((i) => i.canonicalEpcCode === c.code),
          `Non-active EPC ${c.code} (${c.expectedLabel}) must appear in List View lookup`
        );

        const detailRes = getTraceableEpcDetail(dataset, {
          epcCode: c.code,
          actor: DEFAULT_DEMO_ACTOR,
        });
        assert(
          detailRes.kind === 'FOUND' &&
            detailRes.summary?.statusLabel === c.expectedLabel,
          `Expected detail statusLabel "${c.expectedLabel}" for ${c.code}, got "${detailRes.summary?.statusLabel}"`
        );

        if (c.locationMustNotPretendActiveShelf) {
          assert(
            !detailRes.summary!.detailLocationDisplay.includes('Khu vực A-01'),
            `Non-active EPC ${c.code} (${c.expectedLabel}) must not display stale active shelf location`
          );
        }
      }

      return `Verified all ${cases.length} non-active & supplier-batch lifecycle states in List & Detail Views`;
    }
  );

  // -------------------------------------------------------------------------
  // 4. TC-03 — Single-EPC QR / Barcode Scan Resolution & Rejection
  // -------------------------------------------------------------------------
  recordTest(
    'R15-TC-03',
    'Single-EPC QR/Barcode payload resolves canonical EPC lookup while rejecting Location, SKU, Document, and URL QRs',
    () => {
      const { repo } = createSeededTestRepo();
      const dataset = repo.getSnapshot();

      const validPayloads = [
        { raw: 'EPC-004', expected: 'EPC-004' },
        { raw: 'epc:epc-003', expected: 'EPC-003' },
        { raw: '{"epcCode":"EPC-0008"}', expected: 'EPC-0008' },
      ];

      for (const vp of validPayloads) {
        const parsed = parseAndValidateEpcQrSearchPayload(vp.raw);
        assert(
          parsed.valid && parsed.epcCode === vp.expected,
          `Expected QR payload "${vp.raw}" to decode to "${vp.expected}"`
        );
        const lookup = queryTraceableEpcs(dataset, {
          searchQuery: parsed.epcCode!,
          activeWarehouseId: 'WH-A',
          actor: DEFAULT_DEMO_ACTOR,
        });
        assert(
          lookup.items[0]?.canonicalEpcCode === vp.expected,
          `Decoded QR "${vp.expected}" must resolve matching EPC #1`
        );
      }

      const invalidPayloads = [
        '',
        '   ',
        'QR-LOC-A-R1-S1-B1',
        'SKU-RFID-A',
        'PN-001',
        'https://hmk.vn/epc/EPC-0008',
      ];
      for (const bad of invalidPayloads) {
        const parsed = parseAndValidateEpcQrSearchPayload(bad);
        assert(
          !parsed.valid &&
            parsed.epcCode === null &&
            parsed.errorMessage === EPC_QR_INVALID_MESSAGE,
          `Invalid QR payload "${bad}" must be rejected cleanly`
        );
      }

      return 'Verified valid QR/Barcode EPC resolution and strict non-EPC QR rejection';
    }
  );

  // -------------------------------------------------------------------------
  // 5. TC-04 — Unknown EPC Lookup (Zero Record Fabrication)
  // -------------------------------------------------------------------------
  recordTest(
    'R15-TC-04',
    'Unknown EPC lookup returns empty list & NOT_FOUND detail without fabricating records',
    () => {
      const { repo } = createSeededTestRepo();
      const dataset = repo.getSnapshot();

      const listRes = queryTraceableEpcs(dataset, {
        searchQuery: 'EPC-UNKNOWN-DOES-NOT-EXIST-404',
        activeWarehouseId: 'WH-A',
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert(
        listRes.items.length === 0 &&
          listRes.totalMatchedCount === 0 &&
          listRes.unauthorizedExactMatchCode === null,
        'Unknown EPC must return 0 list items and no false unauthorized flag'
      );

      const detailRes = getTraceableEpcDetail(dataset, {
        epcCode: 'EPC-UNKNOWN-DOES-NOT-EXIST-404',
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert(
        detailRes.kind === 'NOT_FOUND' &&
          detailRes.summary === null &&
          detailRes.timelineEvents.length === 0 &&
          detailRes.errorMessage === 'Không tìm thấy EPC phù hợp.',
        'Unknown EPC detail lookup must return NOT_FOUND with "Không tìm thấy EPC phù hợp."'
      );

      return 'Unknown EPC lookup verified with zero fabricated state';
    }
  );

  // -------------------------------------------------------------------------
  // 6. TC-05 — EPC Exists Without Recorded Activity History (Case B)
  // -------------------------------------------------------------------------
  recordTest(
    'R15-TC-05',
    'Existing EPCs with zero recorded transactions display empty timeline and never fabricate timestamps or lifecycle events',
    () => {
      const { repo } = createSeededTestRepo();
      const dataset = repo.getSnapshot();

      // EPC-003 is SOLD in baseline P1 fixtures with zero recorded historical transactions
      const soldDetail = getTraceableEpcDetail(dataset, {
        epcCode: 'EPC-003',
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert(
        soldDetail.kind === 'FOUND' && soldDetail.summary !== null,
        'EPC-003 must exist'
      );
      assert(
        soldDetail.summary.statusLabel === 'Đã bán',
        'EPC-003 status must be "Đã bán"'
      );
      assert(
        soldDetail.timelineEvents.length === 0,
        `Must NEVER fabricate Tạo/Nhập/Bán events for SOLD fixture without history; got ${soldDetail.timelineEvents.length} events`
      );
      assert(
        soldDetail.summary.latestActivityAt === null &&
          soldDetail.summary.latestActivityDisplay ===
            TRACEABILITY_NO_TIMESTAMP_CARD_LABEL,
        `Must NEVER fabricate current lookup timestamp when history is empty; got "${soldDetail.summary.latestActivityDisplay}"`
      );

      return 'Verified zero fabricated events and zero fabricated timestamps for history-less EPCs';
    }
  );

  // -------------------------------------------------------------------------
  // 7. TC-06 — Live P3 Location Transfer Integration & Full Hierarchy Path
  // -------------------------------------------------------------------------
  recordTest(
    'R15-TC-06',
    'Completing a real P3 Location Transfer immediately updates EPC current hierarchical location and appends "Chuyển vị trí" timeline event',
    () => {
      const { repo } = createSeededTestRepo();
      const targetBinId = 'LOC-A-R1-S1-B1'; // Phòng 1 > Kệ 1 > Ô 1.1 in WH-A

      const batchValidation = validateScannedBatchForLocationTransfer(
        repo.getSnapshot(),
        {
          rawEpcCodes: ['EPC-0008'],
          activeWarehouseId: 'WH-A',
          destinationLocationId: targetBinId,
          scanMode: LocationScanMode.GLOBAL,
          selectedSkuId: null,
        }
      );
      assert(
        batchValidation.recordedValidEpcs.length === 1,
        'EPC-0008 must validate as eligible for P3 location transfer to LOC-A-R1-S1-B1'
      );

      const moveRes = completeLocationTransfer(repo, {
        operationId: 'OP-P3-R15-TEST-01',
        activeWarehouseId: 'WH-A',
        destinationLocationId: targetBinId,
        scanMode: LocationScanMode.GLOBAL,
        selectedSkuId: null,
        recordedValidEpcs: batchValidation.recordedValidEpcs,
        recordedInvalidEpcs: [],
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert(
        moveRes.success,
        `P3 completeLocationTransfer failed: ${moveRes.errorMessage}`
      );

      const detailAfterMove = getTraceableEpcDetail(repo.getSnapshot(), {
        epcCode: 'EPC-0008',
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert(
        detailAfterMove.kind === 'FOUND' && detailAfterMove.summary !== null,
        'EPC-0008 detail must resolve after P3 transfer'
      );
      assert(
        detailAfterMove.summary.detailWarehouseDisplay === 'Kho A' &&
          detailAfterMove.summary.detailLocationDisplay ===
            'Phòng 1 > Kệ 1 > Ô 1.1',
        `Expected hierarchical location "Phòng 1 > Kệ 1 > Ô 1.1", got "${detailAfterMove.summary.detailLocationDisplay}"`
      );
      assert(
        detailAfterMove.timelineEvents.length === 1,
        `Expected 1 timeline event after P3 move, got ${detailAfterMove.timelineEvents.length}`
      );
      const evt = detailAfterMove.timelineEvents[0];
      assert(
        evt.actionName === 'Chuyển vị trí' &&
          evt.sourceBadgeLabel === 'LOCATION TRANSFER' &&
          evt.documentCode === 'CVT-001' &&
          evt.locationContext.includes('Khu vực A-01') &&
          evt.locationContext.includes('Phòng 1 > Kệ 1 > Ô 1.1'),
        `Unexpected P3 timeline event payload: ${JSON.stringify(evt)}`
      );

      return `Verified live P3 integration: current location "${detailAfterMove.summary.detailLocationDisplay}" + timeline event "${evt.actionName}" (${evt.documentCode})`;
    }
  );

  // -------------------------------------------------------------------------
  // 8. TC-07 — Multi-Event Chronological Ordering & Historical Preservation
  // -------------------------------------------------------------------------
  recordTest(
    'R15-TC-07',
    'Multi-module lifecycle events sort Oldest -> Latest, preserve historical locations/actors, and exclude DRAFT/CANCELLED documents',
    () => {
      const { repo } = createSeededTestRepo();
      const traceCode = 'EPC-TRACE-FULL-01';
      const traceEpcId = 'EPC-ID-TRACE-FULL-01';

      repo.commitDomainUpdate((draft) => {
        // 1. P8 Completed Supplier Batch (Created T1, Confirmed T2)
        const batchDoc: EpcBatchDocument = {
          id: 'BATCH-R15-01',
          documentCode: 'Lô R15-01',
          documentType: 'EPC_BATCH',
          status: EpcBatchStatus.COMPLETED,
          warehouseId: 'WH-A',
          supplierId: 'SUP-01',
          supplierCode: 'NCC-01',
          supplierName: 'NCC Kính Mắt Việt',
          createdAt: '2026-04-01T08:00:00.000Z',
          updatedAt: '2026-04-01T09:30:00.000Z',
          receivedDate: '2026-04-01',
          reconciliationStartedAt: '2026-04-01T09:00:00.000Z',
          completedAt: '2026-04-01T09:30:00.000Z',
          expectedEpcMemberships: [
            {
              tagId: 'TAG-R15-01',
              canonicalEpcCode: traceCode,
              batchId: 'BATCH-R15-01',
              receiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
              originalReceiptState: BatchTagReceiptState.CREATED,
              createdAt: '2026-04-01T08:00:00.000Z',
              confirmedAt: '2026-04-01T09:15:00.000Z',
              confirmedSessionId: 'SES-P8-R15',
              previousStateBeforeConfirmation: BatchTagReceiptState.CREATED,
              cancelledByCompletionId: null,
            },
          ],
          recordedValidResults: [
            {
              recordId: 'REC-P8-R15-01',
              tagId: 'TAG-R15-01',
              canonicalEpcCode: traceCode,
              sessionId: 'SES-P8-R15',
              scanMethod: BatchScanMethod.RFID,
              previousReceiptState: BatchTagReceiptState.CREATED,
              resultingReceiptState: BatchTagReceiptState.RECEIPT_CONFIRMED,
              recordedAt: '2026-04-01T09:15:00.000Z',
            },
          ],
          recordedInvalidResults: [],
          recordedSessionEvidence: [],
          completionHistory: [],
          finalCompletionEvidence: null,
        };
        draft.epcBatches.push(batchDoc);

        // 2. P10 Completed Supplier Receiving & SKU Mapping at WH-A (T3)
        const p10Completed: SupplierReceivingDocument = {
          id: 'PN-R15-01',
          documentCode: 'PN-R15-01',
          documentType: 'PACKING_LIST_RECEIPT',
          packingListId: 'PL-R15-01',
          packingListCode: 'PL-R15-01',
          warehouseId: 'WH-A',
          supplierId: 'SUP-01',
          supplierCode: 'NCC-01',
          supplierName: 'NCC Kính Mắt Việt',
          receivingType: SupplierReceivingType.RFID,
          status: SupplierReceivingStatus.COMPLETED,
          createdAt: '2026-04-02T10:00:00.000Z',
          updatedAt: '2026-04-02T10:20:00.000Z',
          completedAt: '2026-04-02T10:20:00.000Z',
          createdById: 'ACTOR-STAFF-WHA',
          createdByName: 'Nguyễn Văn Kho A',
          receiptLines: [],
          recordedScanEvidence: [],
          completionEvidence: {
            completionId: 'CMP-P10-R15',
            completionOperationId: 'OP-P10-R15',
            reviewedCompletionSignature: 'SIG-R15',
            completedAt: '2026-04-02T10:20:00.000Z',
            completedById: 'ACTOR-STAFF-WHA',
            completedByName: 'Nguyễn Văn Kho A',
            totalReceivedUnits: 1,
            totalPositiveSkuLines: 1,
            totalReceiptValue: 850000,
            packingListPreviousStatus: PackingListStatus.WAITING_RECEIPT,
            packingListResultingStatus: PackingListStatus.RECEIVING,
            committedMappedEpcs: [
              {
                productEpcId: traceEpcId,
                canonicalEpcCode: traceCode,
                sourceBatchId: 'BATCH-R15-01',
                sourceBatchCode: 'Lô R15-01',
                sourceBatchTagId: 'TAG-R15-01',
                packingListLineId: 'LINE-01',
                mappedSkuId: 'SKU-RFID-A',
                mappedSkuCode: 'SKU-RFID-A',
                assignedLocationId: 'RECEIVING-BAY-A',
                mappedAt: '2026-04-02T10:20:00.000Z',
              },
            ],
            inventoryMutations: [],
            excessLinesSummary: [],
          },
        };
        draft.receivingDocuments.push(
          p10Completed as unknown as (typeof draft.receivingDocuments)[number]
        );

        // Uncommitted DRAFT P10 receipt that MUST BE EXCLUDED
        const p10Draft: SupplierReceivingDocument = {
          ...p10Completed,
          id: 'PN-R15-DRAFT-IGNORED',
          documentCode: 'PN-R15-DRAFT',
          status: SupplierReceivingStatus.DRAFT,
          completedAt: null,
        };
        draft.receivingDocuments.push(
          p10Draft as unknown as (typeof draft.receivingDocuments)[number]
        );

        // 3. P3 Location Transfer in WH-A (T4)
        draft.locationTransferOperations = [
          ...(draft.locationTransferOperations ?? []),
          {
            operationId: 'OP-P3-R15-HIST',
            documentCode: 'CVT-099',
            warehouseId: 'WH-A',
            destinationLocationId: 'LOC-A-01',
            destinationLocationPath: 'Kho A > Khu vực A-01',
            scanMode: 'GLOBAL',
            selectedSkuId: null,
            movedEpcIds: [traceEpcId],
            movedEpcCodes: [traceCode],
            movedCount: 1,
            completedAt: '2026-04-03T11:00:00.000Z',
            actorId: 'ACTOR-STAFF-WHA',
            actorName: 'Nguyễn Văn Kho A',
            movedEpcDetails: [
              {
                epcId: traceEpcId,
                epcCode: traceCode,
                skuId: 'SKU-RFID-A',
                skuCode: 'SKU-RFID-A',
                skuName: 'Gọng nhựa ABC',
                sourceLocationId: 'RECEIVING-BAY-A',
                sourceLocationPath: 'Kho A > Khu nhận hàng A',
                lifecycleState: 'ACTIVE',
              },
            ],
          },
        ];

        // 4 & 5. P1 Outbound Transfer WH-A -> WH-B (T5) & P2 Inbound Receipt at WH-B (T6)
        const completedTransfer: TransferDocument = {
          id: 'TRF-R15-01',
          documentCode: 'PC-R15-01',
          documentType: 'TRANSFER',
          warehouseId: 'WH-A',
          sourceWarehouseId: 'WH-A',
          destinationWarehouseId: 'WH-B',
          goodsType: TransferGoodsType.RFID,
          status: TransferStatus.COMPLETED,
          createdAt: '2026-04-04T13:30:00.000Z',
          updatedAt: '2026-04-04T16:00:00.000Z',
          createdById: 'ACTOR-MANAGER-AB',
          createdByName: 'Phạm Quản Lý',
          outboundCompletedAt: '2026-04-04T14:00:00.000Z',
          receivedById: 'ACTOR-STAFF-WHB',
          receivedByName: 'Trần Thị Kho B',
          receivedAt: '2026-04-04T16:00:00.000Z',
          rfidLines: [],
          nonRfidLines: [],
          totalValue: 850000,
          dispatchReference: null,
          handoff: {
            transferId: 'TRF-R15-01',
            documentCode: 'PC-R15-01',
            sourceWarehouseId: 'WH-A',
            destinationWarehouseId: 'WH-B',
            goodsType: TransferGoodsType.RFID,
            outboundCompletedAt: '2026-04-04T14:00:00.000Z',
            status: TransferStatus.COMPLETED,
            dispatchedEpcs: [
              {
                epcId: traceEpcId,
                epcCode: traceCode,
                skuId: 'SKU-RFID-A',
                skuCode: 'SKU-RFID-A',
                skuName: 'Gọng nhựa ABC',
                correctionApplied: PendingCorrectionIntent.NONE,
                originalObservedWarehouseId: 'WH-A',
              },
            ],
            dispatchedNonRfidLines: [],
            pendingReceipt: false,
          },
          receipt: {
            receiptId: 'RCP-TRF-R15-01',
            receiptCode: 'PN-R15-01-IN',
            transferId: 'TRF-R15-01',
            sourceWarehouseId: 'WH-A',
            destinationWarehouseId: 'WH-B',
            goodsType: TransferGoodsType.RFID,
            progressStatus: TransferReceivingProgressStatus.COMPLETED,
            recordedValidEpcs: [
              {
                epcId: traceEpcId,
                epcCode: traceCode,
                skuId: 'SKU-RFID-A',
                skuCode: 'SKU-RFID-A',
                skuName: 'Gọng nhựa ABC',
                validationOutcome: 'VALID_EXPECTED_EPC' as never,
                sharedOutcome: 'VALID' as never,
                validationReason: 'Hợp lệ',
                observedWarehouseId: null,
                observedLifecycle: 'IN_TRANSIT',
                observedActiveTransferId: 'TRF-R15-01',
                recordedAt: '2026-04-04T15:55:00.000Z',
              },
            ],
            recordedInvalidEpcs: [],
            nonRfidActualLines: [],
            discrepancies: [],
            updatedAt: '2026-04-04T16:00:00.000Z',
            completedAt: '2026-04-04T16:00:00.000Z',
            receivedById: 'ACTOR-STAFF-WHB',
            receivedByName: 'Trần Thị Kho B',
          },
        };
        draft.transferDocuments.push(completedTransfer);

        // CANCELLED P1 draft transfer that MUST BE EXCLUDED
        const cancelledTransfer: TransferDocument = {
          ...completedTransfer,
          id: 'TRF-R15-CANCELLED',
          documentCode: 'PC-R15-CANCELLED',
          status: TransferStatus.CANCELLED,
          receipt: null,
        };
        draft.transferDocuments.push(cancelledTransfer);

        // 6. P5 Finalized Stocktake at WH-B (T7)
        const finalizedStocktake: StocktakeDocument = {
          id: 'STK-R15-01',
          documentCode: 'PKK-R15-01',
          documentType: 'STOCKTAKE',
          status: StocktakeStatus.COMPLETED,
          warehouseId: 'WH-B',
          createdAt: '2026-04-05T08:00:00.000Z',
          updatedAt: '2026-04-05T08:45:00.000Z',
          snapshotCapturedAt: '2026-04-05T08:00:00.000Z',
          completedAt: '2026-04-05T08:45:00.000Z',
          finalSummary: null,
          correctionIntents: [],
          selectedLocations: [
            {
              locationId: 'RECEIVING-BAY-B',
              binName: 'Khu nhận hàng B',
              parentLocationPath: 'Khu Tiếp Nhận Kho B > Kệ Tiếp Nhận B',
              locationPathSnapshot:
                'Kho B > Khu Tiếp Nhận Kho B > Kệ Tiếp Nhận B > Khu nhận hàng B',
              expectedEpcs: [],
              expectedSkuGroups: [],
              snapshotIntegrityIssues: [],
              progressStatus: StocktakeLocationProgressStatus.CONFIRMED,
              confirmedAt: '2026-04-05T08:40:00.000Z',
              confirmedResult: {
                locationId: 'RECEIVING-BAY-B',
                locationPathSnapshot:
                  'Kho B > Khu Tiếp Nhận Kho B > Kệ Tiếp Nhận B > Khu nhận hàng B',
                analyzedAt: '2026-04-05T08:39:00.000Z',
                isZeroCaptureConfirmed: false,
                rawObservedEpcCodes: [traceCode],
                observedEpcs: [
                  {
                    epcId: traceEpcId,
                    epcCode: traceCode,
                    skuId: 'SKU-RFID-A',
                    skuCode: 'SKU-RFID-A',
                    productName: 'Gọng nhựa ABC',
                    outcome: StocktakeEpcValidationOutcome.VALID_EXPECTED,
                    isValid: true,
                    reason: null,
                    sourceWarehouseIdAtObservation: 'WH-B',
                    sourceLocationIdAtObservation: 'RECEIVING-BAY-B',
                    lifecycleStateAtObservation: 'ACTIVE',
                  },
                ],
                acceptedEpcIds: [traceEpcId],
                invalidEpcCodes: [],
                matchedEpcIds: [traceEpcId],
                missingEpcIds: [],
                excessEpcIds: [],
                skuGroups: [],
                correctionIntents: [],
                staleWarnings: [],
              },
            },
          ],
        };
        draft.stocktakeDocuments.push(finalizedStocktake);

        // 7. P7 Completed Disposal at WH-B (T8) -> Final state CANCELLED_OPERATIONAL
        const completedDisposal: EpcDisposalDocument = {
          id: 'PXH-R15-01',
          documentCode: 'PXH-R15-01',
          documentType: 'EPC_DISPOSAL',
          status: EpcDisposalStatus.COMPLETED,
          warehouseId: 'WH-B',
          createdAt: '2026-04-06T10:00:00.000Z',
          updatedAt: '2026-04-06T10:30:00.000Z',
          createdById: 'ACTOR-MANAGER-AB',
          createdByName: 'Phạm Quản Lý',
          reasonCode: DisposalReasonCode.DAMAGED,
          customReason: null,
          reasonDisplay: 'Hư hỏng',
          acceptedEpcLines: [],
          completedAt: '2026-04-06T10:30:00.000Z',
          completedById: 'ACTOR-MANAGER-AB',
          completedByName: 'Phạm Quản Lý',
          finalDisposalEvidence: [
            {
              epcId: traceEpcId,
              epcCode: traceCode,
              skuId: 'SKU-RFID-A',
              skuCode: 'SKU-RFID-A',
              productName: 'Gọng nhựa ABC',
              previousLifecycle: 'ACTIVE',
              previousWarehouseId: 'WH-B',
              previousWarehouseName: 'Kho B',
              previousLocationId: 'RECEIVING-BAY-B',
              previousLocationName: 'Khu nhận hàng B',
              inventoryDeduction: 1,
              resultingLifecycle: 'CANCELLED_OPERATIONAL',
              disposedAt: '2026-04-06T10:30:00.000Z',
            },
          ],
        };
        draft.disposalDocuments.push(completedDisposal);

        // Final current Product EPC state in WH-B
        draft.epcs.push({
          id: traceEpcId,
          epcCode: traceCode,
          skuId: 'SKU-RFID-A',
          warehouseId: 'WH-B',
          locationId: null,
          lifecycleState: ProductEpcLifecycleState.CANCELLED_OPERATIONAL,
          sourceBatchId: 'BATCH-R15-01',
          sourceBatchTagId: 'TAG-R15-01',
          firstReceivingDocumentId: 'PN-R15-01',
          mappedAt: '2026-04-02T10:20:00.000Z',
          operationalCancelledAt: '2026-04-06T10:30:00.000Z',
        });

        return draft;
      });

      const detail = getTraceableEpcDetail(repo.getSnapshot(), {
        epcCode: traceCode,
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert(
        detail.kind === 'FOUND' && detail.summary !== null,
        'Full-journey EPC must resolve'
      );
      assert(
        detail.summary.statusLabel === 'Hủy tác nghiệp',
        `Expected current status "Hủy tác nghiệp", got "${detail.summary.statusLabel}"`
      );

      const events = detail.timelineEvents;
      assert(
        events.length === 8,
        `Expected 8 committed chronological events (with DRAFT & CANCELLED excluded), got ${events.length}: ${events.map((e) => e.actionName).join(' -> ')}`
      );

      const expectedBadges = [
        'EPC BATCH',
        'EPC BATCH',
        'RECEIPT',
        'LOCATION TRANSFER',
        'TRANSFER',
        'RECEIPT',
        'STOCKTAKE',
        'DISPOSAL',
      ];
      assert(
        JSON.stringify(events.map((e) => e.sourceBadgeLabel)) ===
          JSON.stringify(expectedBadges),
        `Chronological badge order mismatch: ${events.map((e) => e.sourceBadgeLabel).join(', ')}`
      );

      // Verify ascending timestamps Oldest -> Latest
      for (let i = 1; i < events.length; i += 1) {
        assert(
          events[i - 1].sortEpochMs <= events[i].sortEpochMs,
          `Timeline event ${i - 1} (${events[i - 1].occurredAt}) must not be newer than event ${i} (${events[i].occurredAt})`
        );
      }

      // Verify historical event locations were NOT overwritten by current WH-B disposed state!
      assert(
        events[2].locationContext === 'Khu nhận hàng A - Kho A',
        `P10 historical location must remain "Khu nhận hàng A - Kho A", got "${events[2].locationContext}"`
      );
      assert(
        events[4].locationContext === 'Kho A → Kho B',
        `P1 transfer location must be "Kho A → Kho B", got "${events[4].locationContext}"`
      );
      assert(
        events[7].locationContext === 'Khu nhận hàng B - Kho B' &&
          events[7].actorDisplay === 'Phạm Quản Lý',
        `P7 disposal event must preserve previous location & actor, got "${events[7].locationContext}" / "${events[7].actorDisplay}"`
      );

      return `Verified 8-step full lifecycle timeline in strict Oldest -> Latest order with historical locations preserved`;
    }
  );

  // -------------------------------------------------------------------------
  // 9. TC-08 — Copy Canonical EPC Code Only & Honest Failure Handling
  // -------------------------------------------------------------------------
  await recordAsyncTest(
    'R15-TC-08',
    'Copy EPC copies strictly the canonical EPC code without labels/badges and reports clipboard failure honestly',
    async () => {
      const { repo } = createSeededTestRepo();
      const detail = getTraceableEpcDetail(repo.getSnapshot(), {
        epcCode: 'EPC-0008',
        actor: DEFAULT_DEMO_ACTOR,
      });
      assert(detail.summary !== null, 'EPC-0008 summary required');

      let capturedClipboardText = '';
      const okCopy = await copyRawEpcToClipboard(
        detail.summary.canonicalEpcCode,
        async (text) => {
          capturedClipboardText = text;
        }
      );
      assert(
        okCopy.success && capturedClipboardText === 'EPC-0008',
        `Expected exact clipboard string "EPC-0008", got "${capturedClipboardText}"`
      );

      const failedCopy = await copyRawEpcToClipboard(
        detail.summary.canonicalEpcCode,
        async () => {
          throw new Error('Clipboard denied');
        }
      );
      assert(
        failedCopy.success === false && failedCopy.copiedText === '',
        'Clipboard failure must report success=false without faking success'
      );

      return 'Verified exact canonical EPC clipboard payload and honest failure reporting';
    }
  );

  // -------------------------------------------------------------------------
  // 10. TC-09 — Strict Zero-Mutation Read-Only Repository Guarantee
  // -------------------------------------------------------------------------
  await recordAsyncTest(
    'R15-TC-09',
    'All EPC Traceability queries, QR decodes, timeline projections, and clipboard operations cause ZERO domain or storage mutations',
    async () => {
      const { repo, storage } = createSeededTestRepo();
      const snapshotBefore = JSON.stringify(repo.getSnapshot());
      const persistedBefore = storage.getItem('hmk-rfid-prototype:v1:domain');
      const writesBefore = storage.writeCount;

      // Execute full suite of read-only traceability operations
      const dataset = repo.getSnapshot();
      queryTraceableEpcs(dataset, {
        searchQuery: '',
        activeWarehouseId: 'WH-A',
        actor: DEFAULT_DEMO_ACTOR,
      });
      queryTraceableEpcs(dataset, {
        searchQuery: 'EPC-0008',
        activeWarehouseId: 'WH-B',
        actor: managerAB,
      });
      queryTraceableEpcs(dataset, {
        searchQuery: 'NOT-FOUND-XYZ',
        activeWarehouseId: 'WH-A',
        actor: staffWhB,
      });
      parseAndValidateEpcQrSearchPayload('EPC-004');
      parseAndValidateEpcQrSearchPayload('QR-LOC-A-R1-S1-B1');
      getTraceableEpcDetail(dataset, {
        epcCode: 'EPC-0008',
        actor: DEFAULT_DEMO_ACTOR,
      });
      getTraceableEpcDetail(dataset, {
        epcCode: 'EPC-010',
        actor: DEFAULT_DEMO_ACTOR,
      });
      projectEpcActivityTimeline(dataset, 'EPC-B01-0001');
      await copyRawEpcToClipboard('EPC-0008', async () => undefined);

      const snapshotAfter = JSON.stringify(repo.getSnapshot());
      const persistedAfter = storage.getItem('hmk-rfid-prototype:v1:domain');

      assert(
        snapshotAfter === snapshotBefore,
        'In-memory domain dataset must remain 100% byte-identical after all traceability operations'
      );
      assert(
        persistedAfter === persistedBefore &&
          storage.writeCount === writesBefore,
        `Storage must receive 0 writes during traceability operations (writesBefore=${writesBefore}, writesAfter=${storage.writeCount})`
      );

      return 'Verified 100% byte-identical repository snapshot and 0 storage writes';
    }
  );

  // -------------------------------------------------------------------------
  // 11. TC-10 — RBAC Warehouse-Scope Protection Without Data Leak (Case E)
  // -------------------------------------------------------------------------
  recordTest(
    'R15-TC-10',
    'Warehouse-scoped staff cannot view or leak location/history of an EPC belonging exclusively to an unauthorized warehouse',
    () => {
      const { repo } = createSeededTestRepo();
      const dataset = repo.getSnapshot();

      // ACTOR-STAFF-WHB only has ['WH-B']; EPC-0008 belongs exclusively to 'WH-A'
      const listRes = queryTraceableEpcs(dataset, {
        searchQuery: 'EPC-0008',
        activeWarehouseId: 'WH-B',
        actor: staffWhB,
      });
      assert(
        listRes.items.length === 0 &&
          listRes.unauthorizedExactMatchCode === 'EPC-0008' &&
          Boolean(listRes.unauthorizedMessage),
        'Exact lookup of WH-A EPC by WH-B-only staff must return 0 items with unauthorizedExactMatchCode'
      );

      const detailRes = getTraceableEpcDetail(dataset, {
        epcCode: 'EPC-0008',
        actor: staffWhB,
      });
      assert(
        detailRes.kind === 'UNAUTHORIZED' &&
          detailRes.summary === null &&
          detailRes.timelineEvents.length === 0,
        'Unauthorized detail lookup must return UNAUTHORIZED with null summary and 0 timeline events'
      );

      return 'Verified strict RBAC warehouse-scope enforcement with zero history/location leak';
    }
  );

  // Print deterministic summary
  console.log('\n============================================================');
  console.log('PHASE 08 — REFINEMENT #15 (EPC HISTORY TRACEABILITY) REPORT');
  console.log('============================================================');
  for (const r of results) {
    console.log(
      `[${r.passed ? 'PASS' : 'FAIL'}] ${r.id} — ${r.name}\n       ${r.detail}`
    );
  }
  const failed = results.filter((r) => !r.passed);
  console.log('------------------------------------------------------------');
  console.log(
    `TOTAL: ${results.length} | PASSED: ${results.length - failed.length} | FAILED: ${failed.length}`
  );
  console.log('============================================================\n');

  if (failed.length > 0) {
    process.exit(1);
  }
}

void runSuite();
