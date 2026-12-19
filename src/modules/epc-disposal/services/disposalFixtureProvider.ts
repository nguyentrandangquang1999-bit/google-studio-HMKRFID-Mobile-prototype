/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Deterministic Scan Simulation Scenarios using LIVE SharedDomainDataset (Sections XVIII & XL)
 *
 * Rules:
 * - Uses actual current EPC master records from SharedDomainDataset.
 * - Never resurrects already-disposed EPCs to reset a demo scenario.
 * - Never fabricates persistent inventory solely to match illustrative Figma strings.
 */

import { isProductEpcOperationallyCancelled } from '../../../domain/models/epcLifecycle';
import { isSkuOperationalForTransactions } from '../../../domain/models/parentProduct';
import {
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';

export enum P7ScanScenarioId {
  P7_DEFAULT_MIXED = 'P7_DEFAULT_MIXED',
  P7_ALL_VALID = 'P7_ALL_VALID',
  P7_ACTIVE_CURRENT_WAREHOUSE = 'P7_ACTIVE_CURRENT_WAREHOUSE',
  P7_ACTIVE_OTHER_WAREHOUSE = 'P7_ACTIVE_OTHER_WAREHOUSE',
  P7_LOST = 'P7_LOST',
  P7_SOLD_INVALID = 'P7_SOLD_INVALID',
  P7_IN_TRANSIT_INVALID = 'P7_IN_TRANSIT_INVALID',
  P7_ALREADY_DISPOSED = 'P7_ALREADY_DISPOSED',
  P7_UNKNOWN_EPC = 'P7_UNKNOWN_EPC',
  P7_ALL_INVALID = 'P7_ALL_INVALID',
  P7_DUPLICATE_SCAN = 'P7_DUPLICATE_SCAN',
  P7_AFTER_P3_LOCATION_TRANSFER = 'P7_AFTER_P3_LOCATION_TRANSFER',
  P7_AFTER_P2_RECEIPT = 'P7_AFTER_P2_RECEIPT',
}

export interface P7ScanScenarioDefinition {
  id: P7ScanScenarioId;
  label: string;
  description: string;
  epcCodes: string[];
  available: boolean;
  unavailableReason?: string;
}

export function buildP7ScanScenarios(
  dataset: SharedDomainDataset,
  activeWarehouseId: string
): P7ScanScenarioDefinition[] {
  const rfidSkuIds = new Set(
    dataset.skus
      .filter(
        (s) =>
          s.trackingMode === TrackingMode.RFID &&
          isSkuOperationalForTransactions(s)
      )
      .map((s) => s.id)
  );

  const activeCurrentWh = dataset.epcs.filter(
    (e) =>
      rfidSkuIds.has(e.skuId) &&
      e.lifecycleState === 'ACTIVE' &&
      !e.activeTransferId &&
      e.warehouseId === activeWarehouseId
  );

  const activeOtherWh = dataset.epcs.filter(
    (e) =>
      rfidSkuIds.has(e.skuId) &&
      e.lifecycleState === 'ACTIVE' &&
      !e.activeTransferId &&
      Boolean(e.warehouseId) &&
      e.warehouseId !== activeWarehouseId
  );

  const lostEpcs = dataset.epcs.filter(
    (e) =>
      rfidSkuIds.has(e.skuId) &&
      e.lifecycleState === 'LOST' &&
      !e.activeTransferId &&
      (e.warehouseId ?? e.lastKnownSourceWarehouseId ?? activeWarehouseId) ===
        activeWarehouseId
  );

  const soldEpcs = dataset.epcs.filter(
    (e) => rfidSkuIds.has(e.skuId) && e.lifecycleState === 'SOLD'
  );

  const inTransitEpcs = dataset.epcs.filter(
    (e) =>
      rfidSkuIds.has(e.skuId) &&
      (e.lifecycleState === 'IN_TRANSIT' || Boolean(e.activeTransferId))
  );

  const disposedEpcs = dataset.epcs.filter(
    (e) =>
      rfidSkuIds.has(e.skuId) &&
      isProductEpcOperationallyCancelled(e.lifecycleState)
  );

  const p2ReceivedEpcs = activeCurrentWh.filter((e) =>
    Boolean(e.lastCompletedTransferId)
  );

  const p3MovedEpcs = (() => {
    const movedIds = new Set(
      (dataset.locationTransferOperations ?? []).flatMap((op) => op.movedEpcIds)
    );
    return activeCurrentWh.filter((e) => movedIds.has(e.id));
  })();

  // Build 5-valid + 2-invalid mixed batch using live master EPCs of the active warehouse
  const mixedValidPool = [
    ...activeCurrentWh.slice(0, 4),
    ...lostEpcs.slice(0, 1),
    ...activeCurrentWh.slice(4, 6),
  ];
  const uniqueMixedValid: string[] = [];
  const seenMixed = new Set<string>();
  for (const epc of mixedValidPool) {
    if (seenMixed.has(epc.id)) continue;
    seenMixed.add(epc.id);
    uniqueMixedValid.push(epc.epcCode);
    if (uniqueMixedValid.length >= 5) break;
  }

  const mixedInvalidCodes: string[] = [];
  if (soldEpcs[0]) mixedInvalidCodes.push(soldEpcs[0].epcCode);
  if (activeOtherWh[0]) mixedInvalidCodes.push(activeOtherWh[0].epcCode);
  if (mixedInvalidCodes.length < 2 && inTransitEpcs[0]) {
    mixedInvalidCodes.push(inTransitEpcs[0].epcCode);
  }
  if (mixedInvalidCodes.length < 2) {
    mixedInvalidCodes.push('EPC-UNKNOWN-9999');
  }
  if (mixedInvalidCodes.length < 2) {
    mixedInvalidCodes.push('EPC-UNKNOWN-8888');
  }

  const defaultMixedCodes = [
    ...uniqueMixedValid,
    ...mixedInvalidCodes.slice(0, 2),
  ];

  const allValidCodes = uniqueMixedValid.slice(0, 3);
  const duplicateSample = activeCurrentWh[0]?.epcCode
    ? [
        activeCurrentWh[0].epcCode,
        activeCurrentWh[0].epcCode,
        activeCurrentWh[0].epcCode,
      ]
    : [];

  return [
    {
      id: P7ScanScenarioId.P7_DEFAULT_MIXED,
      label: 'Hỗn hợp chuẩn (5 Hợp lệ + 2 Lỗi)',
      description:
        'Gồm EPC Active & Mất thuộc kho hiện tại cùng 2 EPC không hợp lệ để kiểm chứng cảnh báo chỉ ghi nhận EPC hợp lệ.',
      epcCodes: defaultMixedCodes,
      available: uniqueMixedValid.length > 0,
      unavailableReason:
        uniqueMixedValid.length === 0
          ? 'Không còn EPC hợp lệ trong kho dữ liệu hiện tại.'
          : undefined,
    },
    {
      id: P7ScanScenarioId.P7_ALL_VALID,
      label: 'Toàn bộ Hợp lệ',
      description: 'Tất cả EPC đều đủ điều kiện — ghi nhận trực tiếp không cần popup cảnh báo.',
      epcCodes: allValidCodes,
      available: allValidCodes.length > 0,
      unavailableReason: 'Không còn EPC hợp lệ để mô phỏng.',
    },
    {
      id: P7ScanScenarioId.P7_ACTIVE_CURRENT_WAREHOUSE,
      label: 'Active tại kho hiện tại',
      description: 'EPC Active thuộc kho đang làm việc (trừ tồn kho tại đúng vị trí hiện tại).',
      epcCodes: activeCurrentWh.slice(0, 2).map((e) => e.epcCode),
      available: activeCurrentWh.length > 0,
      unavailableReason: 'Không còn EPC Active tại kho hiện tại.',
    },
    {
      id: P7ScanScenarioId.P7_ACTIVE_OTHER_WAREHOUSE,
      label: 'Active tại kho khác (Lỗi — Không Auto-Fix)',
      description: 'EPC Active thuộc kho khác bị từ chối xuất hủy theo FRS APP-M4-F3 (P7 không thực hiện Auto-Fix chuyển kho).',
      epcCodes: activeOtherWh.slice(0, 2).map((e) => e.epcCode),
      available: activeOtherWh.length > 0,
      unavailableReason: 'Không còn EPC Active tại kho khác.',
    },
    {
      id: P7ScanScenarioId.P7_LOST,
      label: 'EPC Mất (LOST)',
      description: 'EPC đang ở trạng thái Mất — hợp lệ xuất hủy và trừ 0 tồn kho khả dụng.',
      epcCodes: lostEpcs.slice(0, 2).map((e) => e.epcCode),
      available: lostEpcs.length > 0,
      unavailableReason: 'Không còn EPC trạng thái Mất trong dữ liệu.',
    },
    {
      id: P7ScanScenarioId.P7_SOLD_INVALID,
      label: 'EPC Đã bán (Lỗi)',
      description: 'EPC trạng thái Đã bán bị chặn với lý do "Đã bán".',
      epcCodes: soldEpcs.slice(0, 2).map((e) => e.epcCode),
      available: soldEpcs.length > 0,
      unavailableReason: 'Không có EPC Đã bán trong dữ liệu.',
    },
    {
      id: P7ScanScenarioId.P7_IN_TRANSIT_INVALID,
      label: 'EPC Đang điều chuyển (Lỗi)',
      description: 'EPC đang điều chuyển hoặc gắn với phiếu chuyển đang mở bị từ chối.',
      epcCodes: inTransitEpcs.slice(0, 2).map((e) => e.epcCode),
      available: inTransitEpcs.length > 0,
      unavailableReason: 'Không có EPC đang điều chuyển trong dữ liệu.',
    },
    {
      id: P7ScanScenarioId.P7_ALREADY_DISPOSED,
      label: 'EPC Đã xuất hủy (Lỗi)',
      description: 'EPC đã xuất hủy trước đó bị chặn, không cho xuất hủy lần hai.',
      epcCodes: disposedEpcs.slice(0, 2).map((e) => e.epcCode),
      available: disposedEpcs.length > 0,
      unavailableReason:
        'Chưa có EPC nào đã xuất hủy (hãy hoàn thành 1 phiếu xuất hủy trước).',
    },
    {
      id: P7ScanScenarioId.P7_UNKNOWN_EPC,
      label: 'EPC Không tồn tại (Lỗi)',
      description: 'Mã EPC không có trong danh mục hệ thống.',
      epcCodes: ['EPC-UNKNOWN-9999'],
      available: true,
    },
    {
      id: P7ScanScenarioId.P7_ALL_INVALID,
      label: 'Toàn bộ Lỗi (0 Hợp lệ)',
      description: 'Chỉ gồm EPC lỗi — nút Ghi nhận (0 EPC) bị vô hiệu hóa, không tạo phiếu rỗng.',
      epcCodes: [
        ...(soldEpcs[0] ? [soldEpcs[0].epcCode] : []),
        'EPC-UNKNOWN-9999',
      ],
      available: true,
    },
    {
      id: P7ScanScenarioId.P7_DUPLICATE_SCAN,
      label: 'Quét trùng lặp cùng 1 EPC',
      description: 'Đọc cùng 1 EPC 3 lần liên tiếp — chỉ tính 1 EPC duy nhất.',
      epcCodes: duplicateSample,
      available: duplicateSample.length > 0,
      unavailableReason: 'Không còn EPC Active để mô phỏng quét trùng.',
    },
    {
      id: P7ScanScenarioId.P7_AFTER_P3_LOCATION_TRANSFER,
      label: 'EPC vừa chuyển vị trí (P3)',
      description: 'Quét EPC vừa được P3 chuyển sang ô mới để xác minh trừ đúng ô hiện tại.',
      epcCodes: p3MovedEpcs.slice(0, 2).map((e) => e.epcCode),
      available: p3MovedEpcs.length > 0,
      unavailableReason: 'Chưa có EPC nào vừa chuyển vị trí ở kho này qua P3.',
    },
    {
      id: P7ScanScenarioId.P7_AFTER_P2_RECEIPT,
      label: 'EPC vừa nhận hàng (P2)',
      description: 'Quét EPC vừa được P2 nhận về kho hiện tại.',
      epcCodes: p2ReceivedEpcs.slice(0, 2).map((e) => e.epcCode),
      available: p2ReceivedEpcs.length > 0,
      unavailableReason: 'Chưa có EPC nào vừa nhận hàng tại kho này qua P2.',
    },
  ];
}

export interface P7ContinuousScanProfile {
  id: string;
  label: string;
  seedCodes: string[];
  available: boolean;
}

function interleavePools(
  primary: string[],
  secondary: string[],
  primaryPerCycle: number
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (code: string) => {
    const norm = code.trim().toUpperCase();
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    result.push(code.trim());
  };

  let pIdx = 0;
  let sIdx = 0;
  while (pIdx < primary.length || sIdx < secondary.length) {
    for (let k = 0; k < primaryPerCycle && pIdx < primary.length; k += 1) {
      pushUnique(primary[pIdx++]);
    }
    if (sIdx < secondary.length) {
      pushUnique(secondary[sIdx++]);
    }
  }
  return result;
}

/**
 * Builds rich automatic scan profiles for P7 continuous RFID simulation.
 * Each profile interleaves ALL live dataset EPCs (valid ACTIVE/LOST in activeWarehouseId
 * plus realistic invalid EPCs such as foreign-warehouse, SOLD, IN_TRANSIT, RETURNED,
 * DISPOSED, and unmapped supplier tags) so scanning always feels dense and realistic,
 * then hands off to continuous synthetic raw EPC emission until the user taps "Dừng Quét".
 */
export function buildP7ContinuousScanProfiles(
  dataset: SharedDomainDataset,
  activeWarehouseId: string
): P7ContinuousScanProfile[] {
  const rfidSkuIds = new Set(
    dataset.skus
      .filter(
        (s) =>
          s.trackingMode === TrackingMode.RFID &&
          isSkuOperationalForTransactions(s)
      )
      .map((s) => s.id)
  );

  const activeCurrentWh = dataset.epcs
    .filter(
      (e) =>
        rfidSkuIds.has(e.skuId) &&
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        e.warehouseId === activeWarehouseId
    )
    .map((e) => e.epcCode);

  const lostCurrentWh = dataset.epcs
    .filter(
      (e) =>
        rfidSkuIds.has(e.skuId) &&
        e.lifecycleState === 'LOST' &&
        !e.activeTransferId &&
        (e.warehouseId ?? e.lastKnownSourceWarehouseId ?? activeWarehouseId) ===
          activeWarehouseId
    )
    .map((e) => e.epcCode);

  const validCodes = [...activeCurrentWh, ...lostCurrentWh];

  const foreignActive = dataset.epcs
    .filter(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        !e.activeTransferId &&
        Boolean(e.warehouseId) &&
        e.warehouseId !== activeWarehouseId
    )
    .map((e) => e.epcCode);

  const foreignLost = dataset.epcs
    .filter(
      (e) =>
        e.lifecycleState === 'LOST' &&
        !e.activeTransferId &&
        Boolean(e.warehouseId ?? e.lastKnownSourceWarehouseId) &&
        (e.warehouseId ?? e.lastKnownSourceWarehouseId) !== activeWarehouseId
    )
    .map((e) => e.epcCode);

  const soldCodes = dataset.epcs
    .filter((e) => e.lifecycleState === 'SOLD')
    .map((e) => e.epcCode);

  const inTransitCodes = dataset.epcs
    .filter(
      (e) => e.lifecycleState === 'IN_TRANSIT' || Boolean(e.activeTransferId)
    )
    .map((e) => e.epcCode);

  const returnedCodes = dataset.epcs
    .filter((e) => e.lifecycleState === 'RETURNED')
    .map((e) => e.epcCode);

  const disposedCodes = dataset.epcs
    .filter((e) => isProductEpcOperationallyCancelled(e.lifecycleState))
    .map((e) => e.epcCode);

  const otherInvalidDatasetCodes = dataset.epcs
    .filter(
      (e) =>
        !validCodes.includes(e.epcCode) &&
        !foreignActive.includes(e.epcCode) &&
        !foreignLost.includes(e.epcCode) &&
        !soldCodes.includes(e.epcCode) &&
        !inTransitCodes.includes(e.epcCode) &&
        !returnedCodes.includes(e.epcCode) &&
        !disposedCodes.includes(e.epcCode)
    )
    .map((e) => e.epcCode);

  // Pick diverse unmapped supplier batch tags across receipt states (CREATED / SENT_TO_SUPPLIER / CANCELLED_BY_BATCH / RECEIPT_CONFIRMED)
  const unmappedBatchCodes: string[] = [];
  const mappedCodeSet = new Set(
    dataset.epcs.map((e) => e.epcCode.trim().toUpperCase())
  );
  const seenStates = new Set<string>();
  for (const rawBatch of dataset.epcBatches ?? []) {
    const memberships = (
      rawBatch as {
        status?: string;
        expectedEpcMemberships?: Array<{
          canonicalEpcCode: string;
          receiptState?: string;
        }>;
      }
    ).expectedEpcMemberships;
    const batchStatus = (rawBatch as { status?: string }).status ?? '';
    if (!Array.isArray(memberships)) continue;
    for (const m of memberships) {
      if (
        !m.canonicalEpcCode ||
        mappedCodeSet.has(m.canonicalEpcCode.trim().toUpperCase())
      ) {
        continue;
      }
      const stateKey = `${batchStatus}::${m.receiptState ?? 'UNKNOWN'}`;
      if (!seenStates.has(stateKey) || unmappedBatchCodes.length < 6) {
        seenStates.add(stateKey);
        if (!unmappedBatchCodes.includes(m.canonicalEpcCode)) {
          unmappedBatchCodes.push(m.canonicalEpcCode);
        }
      }
      if (unmappedBatchCodes.length >= 10) break;
    }
    if (unmappedBatchCodes.length >= 10) break;
  }

  const invalidBalanced = [
    ...soldCodes.slice(0, 2),
    ...foreignActive.slice(0, 3),
    ...foreignLost.slice(0, 2),
    ...returnedCodes.slice(0, 2),
    ...disposedCodes.slice(0, 2),
    ...unmappedBatchCodes.slice(0, 4),
    ...inTransitCodes.slice(0, 2),
    ...soldCodes.slice(2),
    ...foreignActive.slice(3),
    ...foreignLost.slice(2),
    ...inTransitCodes.slice(2),
    ...returnedCodes.slice(2),
    ...disposedCodes.slice(2),
    ...unmappedBatchCodes.slice(4),
    ...otherInvalidDatasetCodes,
  ];

  const rotatedValid =
    validCodes.length > 2
      ? [...validCodes.slice(2), ...validCodes.slice(0, 2)]
      : [...validCodes];

  const lostFirstValid = [...lostCurrentWh, ...activeCurrentWh];

  return [
    {
      id: 'P7_CONTINUOUS_MIXED_STANDARD',
      label: 'Luồng quét liên tục hỗn hợp chuẩn',
      seedCodes: interleavePools(validCodes, invalidBalanced, 2),
      available: true,
    },
    {
      id: 'P7_CONTINUOUS_ACTIVE_HEAVY',
      label: 'Luồng quét liên tục ưu tiên EPC Active',
      seedCodes: interleavePools(rotatedValid, invalidBalanced, 3),
      available: true,
    },
    {
      id: 'P7_CONTINUOUS_DIVERSE_LIFECYCLE',
      label: 'Luồng quét liên tục đa trạng thái',
      seedCodes: interleavePools(
        lostFirstValid,
        [...foreignActive, ...soldCodes, ...inTransitCodes, ...returnedCodes, ...disposedCodes, ...unmappedBatchCodes],
        2
      ),
      available: true,
    },
  ];
}

/**
 * Continuous RFID EPC generator for P7 Disposal Scanner.
 * - First yields live dataset EPCs from the chosen profile (skipping already-captured / suppressed codes).
 * - Once finite dataset EPCs are exhausted, continues generating realistic unique raw RFID EPC codes
 *   indefinitely on every tick until the operator explicitly presses "Dừng Quét".
 * - Strictly ephemeral: NEVER mutates SharedDomainDataset or localStorage.
 */
export class P7ContinuousScanStream {
  private readonly seedCodes: string[];
  private readonly knownDatasetCodes: Set<string>;
  private readonly sessionTag: string;
  private seedCursor = 0;
  private syntheticCounter = 1;

  constructor(
    seedCodes: readonly string[],
    knownDatasetCodes: readonly string[],
    sessionTag?: string
  ) {
    this.seedCodes = [...seedCodes];
    this.knownDatasetCodes = new Set(
      knownDatasetCodes.map((c) => c.trim().toUpperCase())
    );
    this.sessionTag =
      sessionTag ??
      String(Math.floor(100 + Math.random() * 900));
  }

  public nextCode(excludedNormalizedCodes: ReadonlySet<string>): string {
    while (this.seedCursor < this.seedCodes.length) {
      const candidate = this.seedCodes[this.seedCursor].trim();
      this.seedCursor += 1;
      const norm = candidate.toUpperCase();
      if (norm && !excludedNormalizedCodes.has(norm)) {
        return candidate;
      }
    }

    // Dataset pool exhausted — continue generating unique ephemeral raw RFID codes indefinitely
    // so scanning NEVER stops prematurely before the user clicks "Dừng Quét".
    for (;;) {
      const seq = String(this.syntheticCounter).padStart(4, '0');
      this.syntheticCounter += 1;
      const candidate = `EPC-RAW-${this.sessionTag}-${seq}`;
      const norm = candidate.toUpperCase();
      if (
        !this.knownDatasetCodes.has(norm) &&
        !excludedNormalizedCodes.has(norm)
      ) {
        return candidate;
      }
    }
  }
}

