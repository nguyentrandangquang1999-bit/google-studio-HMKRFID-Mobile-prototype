/**
 * Phase 05B — P8: Non-Destructive Web-Created EPC Batch Seed & Deterministic Scan Scenario Provider
 * (Sections IX & XXIV).
 *
 * Guarantees:
 * - One-time, deterministic, non-destructive seeding into SharedDomainDataset.epcBatches.
 * - Never resets or resurrects completed/reconciling batches across reloads.
 * - Never fabricates SKU IDs, product EPCs, or InventoryRecord quantities.
 * - Zero canonical EPC code collision with P1–P7 product EPC master.
 */

import {
  BatchTagReceiptState,
  EpcBatchDocument,
  EpcBatchStatus,
  ExpectedEpcMembership,
  isEpcBatchDocument,
} from '../../../domain/models/epcBatch';
import { SharedDomainDataset } from '../../../domain/models/types';
import { MockDomainRepository } from '../../../services/repositories/mockRepository';

function makeTag(
  batchId: string,
  index: number,
  prefix: string,
  receiptState: BatchTagReceiptState,
  createdAt: string
): ExpectedEpcMembership {
  const padded = String(index).padStart(4, '0');
  const code = `EPC-${prefix}-${padded}`;
  return {
    tagId: `TAG-${prefix}-${padded}`,
    canonicalEpcCode: code,
    batchId,
    receiptState,
    originalReceiptState: receiptState,
    createdAt,
    confirmedAt: null,
    confirmedSessionId: null,
    previousStateBeforeConfirmation: null,
    cancelledByCompletionId: null,
    futureMappingEligible: true,
  };
}

/**
 * Deterministic Web-created supplier batches (Section IX):
 * - BATCH-001 (Lô 001, WH-A, NCC-X): 12 expected tags (9 CREATED, 1 CANCELLED_BY_BATCH, 1 LOST, 1 CANCELLED_OPERATIONAL).
 * - BATCH-002 (Lô 002, WH-A, NCC-Y): 6 expected tags (all 6 CREATED — clean full-completion & cross-batch fixture).
 * - BATCH-003 (Lô 003, WH-A, NCC-Z): 4 expected tags (all 4 CREATED, receivedDate = null — unknown receivedDate filter fixture).
 * - BATCH-004 (Lô 004, WH-B, NCC-X): 6 expected tags (4 CREATED, 1 CANCELLED_BY_BATCH, 1 LOST — warehouse scoping fixture).
 */
export function buildInitialP8WebCreatedBatches(): EpcBatchDocument[] {
  const batch1Created = '2026-04-25T08:00:00.000Z';
  const batch1Tags: ExpectedEpcMembership[] = [
    ...Array.from({ length: 9 }, (_, i) =>
      makeTag(
        'BATCH-001',
        i + 1,
        'B01',
        BatchTagReceiptState.CREATED,
        batch1Created
      )
    ),
    makeTag(
      'BATCH-001',
      10,
      'B01',
      BatchTagReceiptState.CANCELLED_BY_BATCH,
      batch1Created
    ),
    makeTag('BATCH-001', 11, 'B01', BatchTagReceiptState.LOST, batch1Created),
    makeTag(
      'BATCH-001',
      12,
      'B01',
      BatchTagReceiptState.CANCELLED_OPERATIONAL,
      batch1Created
    ),
  ];

  const batch2Created = '2026-04-26T09:15:00.000Z';
  const batch2Tags: ExpectedEpcMembership[] = Array.from({ length: 6 }, (_, i) =>
    makeTag(
      'BATCH-002',
      i + 1,
      'B02',
      BatchTagReceiptState.CREATED,
      batch2Created
    )
  );

  const batch3Created = '2026-04-27T10:30:00.000Z';
  const batch3Tags: ExpectedEpcMembership[] = Array.from({ length: 4 }, (_, i) =>
    makeTag(
      'BATCH-003',
      i + 1,
      'B03',
      BatchTagReceiptState.CREATED,
      batch3Created
    )
  );

  const batch4Created = '2026-04-28T07:45:00.000Z';
  const batch4Tags: ExpectedEpcMembership[] = [
    ...Array.from({ length: 4 }, (_, i) =>
      makeTag(
        'BATCH-004',
        i + 1,
        'B04',
        BatchTagReceiptState.CREATED,
        batch4Created
      )
    ),
    makeTag(
      'BATCH-004',
      5,
      'B04',
      BatchTagReceiptState.CANCELLED_BY_BATCH,
      batch4Created
    ),
    makeTag('BATCH-004', 6, 'B04', BatchTagReceiptState.LOST, batch4Created),
  ];

  return [
    {
      id: 'BATCH-001',
      documentCode: 'Lô 001',
      documentType: 'EPC_BATCH',
      warehouseId: 'WH-A',
      supplierId: 'SUP-NCC-X',
      supplierCode: 'NCC-X',
      supplierName: 'NCC X',
      status: EpcBatchStatus.SENT_TO_SUPPLIER,
      createdAt: batch1Created,
      updatedAt: batch1Created,
      receivedDate: '2026-04-26',
      reconciliationStartedAt: null,
      expectedEpcMemberships: batch1Tags,
      recordedValidResults: [],
      recordedInvalidResults: [],
      recordedSessionEvidence: [],
      completionHistory: [],
      completedAt: null,
      finalCompletionEvidence: null,
    },
    {
      id: 'BATCH-002',
      documentCode: 'Lô 002',
      documentType: 'EPC_BATCH',
      warehouseId: 'WH-A',
      supplierId: 'SUP-NCC-Y',
      supplierCode: 'NCC-Y',
      supplierName: 'NCC Y',
      status: EpcBatchStatus.SENT_TO_SUPPLIER,
      createdAt: batch2Created,
      updatedAt: batch2Created,
      receivedDate: '2026-04-27',
      reconciliationStartedAt: null,
      expectedEpcMemberships: batch2Tags,
      recordedValidResults: [],
      recordedInvalidResults: [],
      recordedSessionEvidence: [],
      completionHistory: [],
      completedAt: null,
      finalCompletionEvidence: null,
    },
    {
      id: 'BATCH-003',
      documentCode: 'Lô 003',
      documentType: 'EPC_BATCH',
      warehouseId: 'WH-A',
      supplierId: 'SUP-NCC-Z',
      supplierCode: 'NCC-Z',
      supplierName: 'NCC Z',
      status: EpcBatchStatus.SENT_TO_SUPPLIER,
      createdAt: batch3Created,
      updatedAt: batch3Created,
      receivedDate: null,
      reconciliationStartedAt: null,
      expectedEpcMemberships: batch3Tags,
      recordedValidResults: [],
      recordedInvalidResults: [],
      recordedSessionEvidence: [],
      completionHistory: [],
      completedAt: null,
      finalCompletionEvidence: null,
    },
    {
      id: 'BATCH-004',
      documentCode: 'Lô 004',
      documentType: 'EPC_BATCH',
      warehouseId: 'WH-B',
      supplierId: 'SUP-NCC-X',
      supplierCode: 'NCC-X',
      supplierName: 'NCC X',
      status: EpcBatchStatus.SENT_TO_SUPPLIER,
      createdAt: batch4Created,
      updatedAt: batch4Created,
      receivedDate: '2026-04-28',
      reconciliationStartedAt: null,
      expectedEpcMemberships: batch4Tags,
      recordedValidResults: [],
      recordedInvalidResults: [],
      recordedSessionEvidence: [],
      completionHistory: [],
      completedAt: null,
      finalCompletionEvidence: null,
    },
  ];
}

/**
 * Non-destructively ensures Web-created P8 batches exist in SharedDomainDataset.epcBatches
 * ONLY when epcBatches has not been seeded yet.
 * Never overwrites, resets, or resurrects persisted batch progress or completed batches.
 */
export function ensureP8BatchFixturesSeeded(
  repo: MockDomainRepository
): boolean {
  const snap = repo.getSnapshot();
  const existingTyped = snap.epcBatches.filter(isEpcBatchDocument);
  if (existingTyped.length > 0) {
    return false;
  }

  const seedBatches = buildInitialP8WebCreatedBatches();
  const existingWarehouseIds = new Set(snap.warehouses.map((w) => w.id));
  const compatibleBatches = seedBatches.filter((b) =>
    existingWarehouseIds.has(b.warehouseId)
  );
  if (compatibleBatches.length === 0) {
    return false;
  }

  const res = repo.commitDomainUpdateWithResult((working) => {
    if (working.epcBatches.filter(isEpcBatchDocument).length > 0) {
      return working;
    }
    working.epcBatches.push(...compatibleBatches);
    return working;
  });

  return res.committed;
}

export type P8ScanScenarioId =
  | 'P8_DEFAULT_MIXED'
  | 'P8_ALL_EXPECTED'
  | 'P8_PARTIAL_VALID'
  | 'P8_BATCH_CANCELLED_RECOVERY'
  | 'P8_LOST_TAG_RECOVERY'
  | 'P8_OPERATIONAL_CANCELLED'
  | 'P8_OTHER_BATCH'
  | 'P8_DUPLICATE_LOGICAL_CAPTURE'
  | 'P8_PREVIOUSLY_CONFIRMED'
  | 'P8_UNKNOWN_EPC'
  | 'P8_SUPPLEMENTARY_SCAN'
  | 'P8_QR_VALID'
  | 'P8_QR_INVALID';

export interface P8ScenarioEventSpec {
  rawValue: string;
  explicitLogicalDuplicate?: boolean;
}

export interface P8ScanScenarioDefinition {
  id: P8ScanScenarioId;
  label: string;
  description: string;
  available: boolean;
  unavailableReason?: string;
  events: P8ScenarioEventSpec[];
}

/**
 * Builds deterministic live-data P8 scan scenarios from the ACTUAL current batch
 * and repository state (Section XXIV). Never hardcodes outcomes by scenario name.
 */
export function buildP8ScanScenarios(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument
): P8ScanScenarioDefinition[] {
  const allBatches = dataset.epcBatches.filter(isEpcBatchDocument);
  const otherBatches = allBatches.filter((b) => b.id !== batch.id);
  const otherBatchTag =
    otherBatches[0]?.expectedEpcMemberships[0]?.canonicalEpcCode ?? null;

  const createdUnconfirmed = batch.expectedEpcMemberships.filter(
    (m) => m.receiptState === BatchTagReceiptState.CREATED
  );
  const batchCancelled = batch.expectedEpcMemberships.filter(
    (m) => m.receiptState === BatchTagReceiptState.CANCELLED_BY_BATCH
  );
  const lostTags = batch.expectedEpcMemberships.filter(
    (m) => m.receiptState === BatchTagReceiptState.LOST
  );
  const operationalCancelled = batch.expectedEpcMemberships.filter(
    (m) => m.receiptState === BatchTagReceiptState.CANCELLED_OPERATIONAL
  );
  const alreadyConfirmed = batch.expectedEpcMemberships.filter(
    (m) => m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED
  );

  const allEligibleNow = [
    ...createdUnconfirmed,
    ...batchCancelled,
    ...lostTags,
  ];

  // Default mixed scenario (DEMO 02): up to 5 valid (CREATED + CANCELLED_BY_BATCH + LOST) + 4 invalid (other batch + operational cancelled + duplicate + unknown)
  const mixedValid: ExpectedEpcMembership[] = [];
  for (const m of createdUnconfirmed.slice(0, 3)) mixedValid.push(m);
  if (batchCancelled[0]) mixedValid.push(batchCancelled[0]);
  if (lostTags[0]) mixedValid.push(lostTags[0]);
  if (mixedValid.length < 5) {
    for (const m of createdUnconfirmed.slice(3)) {
      if (mixedValid.length >= 5) break;
      mixedValid.push(m);
    }
  }

  const mixedEvents: P8ScenarioEventSpec[] = mixedValid.map((m) => ({
    rawValue: m.canonicalEpcCode,
  }));
  if (otherBatchTag) {
    mixedEvents.push({ rawValue: otherBatchTag });
  }
  if (operationalCancelled[0]) {
    mixedEvents.push({ rawValue: operationalCancelled[0].canonicalEpcCode });
  }
  if (mixedValid[0]) {
    mixedEvents.push({
      rawValue: mixedValid[0].canonicalEpcCode,
      explicitLogicalDuplicate: true,
    });
  }
  mixedEvents.push({ rawValue: 'EPC-UNKNOWN-9999' });

  const supplementaryTags = createdUnconfirmed.slice(0, 3);

  return [
    {
      id: 'P8_DEFAULT_MIXED',
      label: 'Hỗn hợp mặc định (Hợp lệ + Lỗi)',
      description:
        'Quét kết hợp EPC Đã tạo, Hủy (Lô), Mất cùng EPC khác lô, Hủy tác nghiệp, trùng phiên và không tồn tại.',
      available: mixedEvents.length > 0,
      events: mixedEvents,
    },
    {
      id: 'P8_ALL_EXPECTED',
      label: 'Toàn bộ EPC hợp lệ còn lại',
      description:
        'Quét tất cả EPC đủ điều kiện xác nhận nhận còn lại trong lô hiện tại.',
      available: allEligibleNow.length > 0,
      unavailableReason: 'Không còn EPC đủ điều kiện chưa xác nhận trong lô.',
      events: allEligibleNow.map((m) => ({ rawValue: m.canonicalEpcCode })),
    },
    {
      id: 'P8_PARTIAL_VALID',
      label: 'Quét một phần hợp lệ (3 EPC)',
      description: 'Quét tối đa 3 EPC Đã tạo để kiểm chứng đối soát & hoàn thành một phần.',
      available: createdUnconfirmed.length > 0,
      unavailableReason: 'Không còn EPC ở trạng thái Đã tạo.',
      events: createdUnconfirmed
        .slice(0, 3)
        .map((m) => ({ rawValue: m.canonicalEpcCode })),
    },
    {
      id: 'P8_SUPPLEMENTARY_SCAN',
      label: 'Quét bổ sung phiên tiếp theo',
      description:
        'Quét thêm các EPC chưa xác nhận còn lại mà không làm mất tiến độ đã ghi nhận.',
      available: supplementaryTags.length > 0,
      unavailableReason: 'Không còn EPC Đã tạo để quét bổ sung.',
      events: supplementaryTags.map((m) => ({ rawValue: m.canonicalEpcCode })),
    },
    {
      id: 'P8_BATCH_CANCELLED_RECOVERY',
      label: 'Khôi phục EPC Hủy (Lô)',
      description: 'Quét EPC thuộc lô đang ở trạng thái Hủy (Lô) -> Hợp lệ.',
      available: batchCancelled.length > 0,
      unavailableReason: 'Lô hiện tại không còn EPC ở trạng thái Hủy (Lô).',
      events: batchCancelled.map((m) => ({ rawValue: m.canonicalEpcCode })),
    },
    {
      id: 'P8_LOST_TAG_RECOVERY',
      label: 'Khôi phục EPC Mất',
      description:
        'Quét EPC thuộc lô đang ở trạng thái Mất -> Hợp lệ (không cộng tồn sản phẩm).',
      available: lostTags.length > 0,
      unavailableReason: 'Lô hiện tại không còn EPC ở trạng thái Mất.',
      events: lostTags.map((m) => ({ rawValue: m.canonicalEpcCode })),
    },
    {
      id: 'P8_OPERATIONAL_CANCELLED',
      label: 'EPC Hủy tác nghiệp (Lỗi)',
      description: 'Quét EPC đang ở trạng thái Hủy tác nghiệp -> Lỗi không thể xác nhận.',
      available: operationalCancelled.length > 0,
      unavailableReason: 'Lô hiện tại không có EPC Hủy tác nghiệp.',
      events: operationalCancelled.map((m) => ({
        rawValue: m.canonicalEpcCode,
      })),
    },
    {
      id: 'P8_OTHER_BATCH',
      label: 'EPC thuộc Lô khác (Lỗi)',
      description: 'Quét mã EPC thuộc một lô khác trong hệ thống -> Lỗi Khác lô.',
      available: Boolean(otherBatchTag),
      unavailableReason: 'Không tìm thấy lô khác để mô phỏng.',
      events: otherBatchTag ? [{ rawValue: otherBatchTag }] : [],
    },
    {
      id: 'P8_DUPLICATE_LOGICAL_CAPTURE',
      label: 'Quét trùng phiên (1 Hợp lệ + 1 Trùng)',
      description:
        'Quét 1 EPC hợp lệ và 1 lượt quét trùng phiên có chủ đích; giữ nguyên bản ghi hợp lệ.',
      available: allEligibleNow.length > 0,
      unavailableReason: 'Không còn EPC hợp lệ để kiểm chứng trùng phiên.',
      events: allEligibleNow[0]
        ? [
            { rawValue: allEligibleNow[0].canonicalEpcCode },
            {
              rawValue: allEligibleNow[0].canonicalEpcCode,
              explicitLogicalDuplicate: true,
            },
          ]
        : [],
    },
    {
      id: 'P8_PREVIOUSLY_CONFIRMED',
      label: 'EPC đã xác nhận trước đó',
      description:
        'Quét lại EPC đã xác nhận nhận ở phiên trước (không tăng thêm số lượng xác nhận).',
      available: alreadyConfirmed.length > 0,
      unavailableReason: 'Chưa có EPC nào đã được xác nhận nhận trong lô này.',
      events: alreadyConfirmed[0]
        ? [{ rawValue: alreadyConfirmed[0].canonicalEpcCode }]
        : [],
    },
    {
      id: 'P8_UNKNOWN_EPC',
      label: 'EPC không tồn tại trong lô',
      description: 'Quét mã EPC lạ không thuộc lô hiện tại hoặc hệ thống.',
      available: true,
      events: [{ rawValue: 'EPC-UNKNOWN-9999' }],
    },
    {
      id: 'P8_QR_VALID',
      label: 'QR EPC hợp lệ',
      description: 'Mô phỏng quét QR chứa mã EPC hợp lệ của lô hiện tại.',
      available: allEligibleNow.length > 0,
      unavailableReason: 'Không còn EPC hợp lệ để quét QR.',
      events: allEligibleNow[0]
        ? [{ rawValue: allEligibleNow[0].canonicalEpcCode }]
        : [],
    },
    {
      id: 'P8_QR_INVALID',
      label: 'QR EPC lỗi / không thuộc lô',
      description: 'Mô phỏng quét QR chứa mã EPC lạ hoặc thuộc lô khác.',
      available: true,
      events: [
        { rawValue: otherBatchTag ?? 'EPC-QR-MALFORMED-001' },
      ],
    },
  ];
}

/**
 * Phase 08 Refinement #11 (REQ-05):
 * Builds a realistic high-density multi-burst RFID scan plan (~18–24 unique EPCs)
 * for the live batch scanner.
 *
 * Strict integrity guarantees:
 * - Only emits ACTUAL remaining eligible tags from `batch.expectedEpcMemberships`
 *   (CREATED, CANCELLED_BY_BATCH, LOST) — NEVER fabricates valid batch membership
 *   and NEVER alters batch expectedCount.
 * - Supplements with realistic non-eligible / stray RFID reads (operational cancelled,
 *   previously confirmed, other-batch tags, and unknown warehouse stray tags) so bulk
 *   scanning reflects realistic multi-tag RFID reader density without duplicates.
 */
export function buildP8HighDensityScanPlan(
  dataset: SharedDomainDataset,
  batch: EpcBatchDocument
): P8ScenarioEventSpec[] {
  const seen = new Set<string>();
  const batchEligible: P8ScenarioEventSpec[] = [];
  const strayOrInvalid: P8ScenarioEventSpec[] = [];

  const pushUnique = (
    target: P8ScenarioEventSpec[],
    rawValue: string
  ): void => {
    const normalized = rawValue.trim().toUpperCase();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    target.push({ rawValue });
  };

  // 1. Actual remaining eligible tags in this batch (valid membership only)
  for (const m of batch.expectedEpcMemberships) {
    if (
      m.receiptState === BatchTagReceiptState.CREATED ||
      m.receiptState === BatchTagReceiptState.CANCELLED_BY_BATCH ||
      m.receiptState === BatchTagReceiptState.LOST
    ) {
      pushUnique(batchEligible, m.canonicalEpcCode);
    }
  }

  // 2. Operational-cancelled tags in this batch (realistic invalid reads)
  for (const m of batch.expectedEpcMemberships) {
    if (m.receiptState === BatchTagReceiptState.CANCELLED_OPERATIONAL) {
      pushUnique(strayOrInvalid, m.canonicalEpcCode);
    }
  }

  // 3. Up to 2 already-confirmed tags in this batch (realistic duplicate-session re-reads)
  let confirmedReReads = 0;
  for (const m of batch.expectedEpcMemberships) {
    if (
      m.receiptState === BatchTagReceiptState.RECEIPT_CONFIRMED &&
      confirmedReReads < 2
    ) {
      pushUnique(strayOrInvalid, m.canonicalEpcCode);
      confirmedReReads += 1;
    }
  }

  // 4. Tags from other batches in the system (realistic cross-batch stray reads)
  const otherBatches = dataset.epcBatches
    .filter(isEpcBatchDocument)
    .filter((b) => b.id !== batch.id);
  let otherBatchAdded = 0;
  for (const other of otherBatches) {
    for (const m of other.expectedEpcMemberships) {
      if (otherBatchAdded >= 6) break;
      const before = strayOrInvalid.length;
      pushUnique(strayOrInvalid, m.canonicalEpcCode);
      if (strayOrInvalid.length > before) {
        otherBatchAdded += 1;
      }
    }
    if (otherBatchAdded >= 6) break;
  }

  // 5. Realistic unknown stray tags so total high-density scan reaches ~18–22 unique reads
  const TARGET_DENSITY = 20;
  const MAX_DENSITY = 24;
  let strayIndex = 1;
  while (
    batchEligible.length + strayOrInvalid.length < TARGET_DENSITY &&
    strayIndex <= 20
  ) {
    const code = `EPC-STRAY-${String(9000 + strayIndex)}`;
    pushUnique(strayOrInvalid, code);
    strayIndex += 1;
  }

  // Interleave batch eligible reads with stray/other-batch reads (2 eligible : 1 stray)
  // so progressive multi-burst scanning feels organic and realistic.
  const plan: P8ScenarioEventSpec[] = [];
  let eIdx = 0;
  let sIdx = 0;
  while (
    plan.length < MAX_DENSITY &&
    (eIdx < batchEligible.length || sIdx < strayOrInvalid.length)
  ) {
    for (let k = 0; k < 2 && eIdx < batchEligible.length && plan.length < MAX_DENSITY; k += 1) {
      plan.push(batchEligible[eIdx]);
      eIdx += 1;
    }
    if (sIdx < strayOrInvalid.length && plan.length < MAX_DENSITY) {
      plan.push(strayOrInvalid[sIdx]);
      sIdx += 1;
    }
  }

  return plan;
}
