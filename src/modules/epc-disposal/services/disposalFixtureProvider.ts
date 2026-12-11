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
