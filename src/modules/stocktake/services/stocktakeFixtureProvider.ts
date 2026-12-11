import {
  StocktakeDocument,
  StocktakeLocationEntry,
  StocktakeLocationProgressStatus,
} from '../../../domain/models/stocktake';
import {
  SharedDomainDataset,
  TrackingMode,
} from '../../../domain/models/types';

export enum P5ScanScenarioId {
  P5_ALL_EXPECTED = 'P5_ALL_EXPECTED',
  P5_PARTIAL = 'P5_PARTIAL',
  P5_UNSCANNED_SKU = 'P5_UNSCANNED_SKU',
  P5_EXCESS_SAME_WAREHOUSE = 'P5_EXCESS_SAME_WAREHOUSE',
  P5_EXCESS_OTHER_WAREHOUSE = 'P5_EXCESS_OTHER_WAREHOUSE',
  P5_SOLD_INVALID = 'P5_SOLD_INVALID',
  P5_MIXED_SKU = 'P5_MIXED_SKU',
  P5_DUPLICATE = 'P5_DUPLICATE',
  P5_UNKNOWN_EPC = 'P5_UNKNOWN_EPC',
  P5_EMPTY_LOCATION = 'P5_EMPTY_LOCATION',
  P5_FOUND_LOST = 'P5_FOUND_LOST',
  P5_AFTER_P3 = 'P5_AFTER_P3',
  P5_MULTI_LOCATION_CONFLICT = 'P5_MULTI_LOCATION_CONFLICT',
  P5_ANALYSIS_FAILURE = 'P5_ANALYSIS_FAILURE',
}

export interface P5ScanScenarioDefinition {
  id: P5ScanScenarioId;
  label: string;
  description: string;
  initialBurst: string[];
  resumeBurst: string[];
  injectAnalysisFailure?: boolean;
}

/**
 * Dynamically derives all 14 required deterministic P5 Stocktake scan scenarios
 * directly from the LIVE shared dataset and immutable location snapshot (Section XXI).
 * Never mutates shared EPC or inventory data and never fabricates validation outcomes.
 */
export function buildP5ScanScenarios(
  dataset: SharedDomainDataset,
  params: {
    activeWarehouseId: string;
    document: StocktakeDocument;
    locationEntry: StocktakeLocationEntry;
  }
): P5ScanScenarioDefinition[] {
  const { activeWarehouseId, document, locationEntry } = params;
  const expectedCodes = locationEntry.expectedEpcs.map((e) => e.epcCode);
  const expectedIdSet = new Set(locationEntry.expectedEpcs.map((e) => e.epcId));

  const rfidSkuIds = new Set(
    dataset.skus
      .filter((s) => s.trackingMode === TrackingMode.RFID)
      .map((s) => s.id)
  );

  // ACTIVE EPC in same warehouse but NOT expected at this location
  const activeSameWhOtherLoc = dataset.epcs.filter(
    (e) =>
      e.warehouseId === activeWarehouseId &&
      e.lifecycleState === 'ACTIVE' &&
      !e.activeTransferId &&
      rfidSkuIds.has(e.skuId) &&
      !expectedIdSet.has(e.id) &&
      e.locationId !== null
  );

  // ACTIVE EPC from another warehouse (for Auto-fix hidden transfer candidate)
  const activeOtherWh = dataset.epcs.filter(
    (e) =>
      e.warehouseId !== null &&
      e.warehouseId !== activeWarehouseId &&
      e.lifecycleState === 'ACTIVE' &&
      !e.activeTransferId &&
      rfidSkuIds.has(e.skuId)
  );

  // Known SOLD EPCs (prefer same SKU as one expected SKU if available for mixed SKU demo)
  const expectedSkuIdSet = new Set(
    locationEntry.expectedEpcs.map((e) => e.skuId)
  );
  const soldEpcs = dataset.epcs.filter(
    (e) => e.lifecycleState === 'SOLD' && rfidSkuIds.has(e.skuId)
  );
  const soldMatchingExpectedSku = soldEpcs.find((e) =>
    expectedSkuIdSet.has(e.skuId)
  );
  const primarySold = soldMatchingExpectedSku ?? soldEpcs[0];

  // Known LOST EPC
  const lostEpc = dataset.epcs.find(
    (e) =>
      e.lifecycleState === 'LOST' &&
      !e.activeTransferId &&
      rfidSkuIds.has(e.skuId)
  );

  // EPC moved here through P3 (if any in locationTransferOperations)
  const p3OpsAtLocation = (dataset.locationTransferOperations ?? []).filter(
    (op) =>
      op.warehouseId === activeWarehouseId &&
      op.destinationLocationId === locationEntry.locationId
  );
  const p3MovedCodes = Array.from(
    new Set(p3OpsAtLocation.flatMap((op) => op.movedEpcCodes))
  );

  // EPC already confirmed at another location in THIS stocktake document (for multi-location conflict)
  const confirmedOtherLocEpcCodes: string[] = [];
  for (const otherLoc of document.selectedLocations) {
    if (otherLoc.locationId === locationEntry.locationId) continue;
    if (
      otherLoc.progressStatus === StocktakeLocationProgressStatus.CONFIRMED &&
      otherLoc.confirmedResult
    ) {
      for (const obs of otherLoc.confirmedResult.observedEpcs) {
        if (obs.isValid) {
          confirmedOtherLocEpcCodes.push(obs.epcCode);
        }
      }
    }
  }

  // Unscanned SKU scenario: drop all EPCs of one expected SKU if >= 2 SKUs exist
  let unscannedSkuBurst = expectedCodes;
  if (locationEntry.expectedSkuGroups.length >= 2) {
    const skippedSkuId = locationEntry.expectedSkuGroups[0].skuId;
    unscannedSkuBurst = locationEntry.expectedEpcs
      .filter((e) => e.skuId !== skippedSkuId)
      .map((e) => e.epcCode);
  } else if (expectedCodes.length > 0 && activeSameWhOtherLoc[0]) {
    unscannedSkuBurst = [activeSameWhOtherLoc[0].epcCode];
  } else {
    unscannedSkuBurst = [];
  }

  // Partial scan: omit at least one expected EPC
  const partialCodes =
    expectedCodes.length > 1
      ? expectedCodes.slice(0, expectedCodes.length - 1)
      : [];

  // Mixed SKU: valid expected EPCs + SOLD EPC of same SKU (or fallback valid + sold)
  const mixedSkuBurst: string[] = [];
  if (expectedCodes.length > 0) {
    mixedSkuBurst.push(...expectedCodes);
  } else if (activeSameWhOtherLoc[0]) {
    mixedSkuBurst.push(activeSameWhOtherLoc[0].epcCode);
  }
  if (primarySold) {
    mixedSkuBurst.push(primarySold.epcCode);
  }

  const primaryAnyValid =
    expectedCodes[0] ?? activeSameWhOtherLoc[0]?.epcCode ?? 'EPC-0008';

  return [
    {
      id: P5ScanScenarioId.P5_ALL_EXPECTED,
      label: 'Đủ toàn bộ EPC dự kiến (Khớp 100%)',
      description:
        expectedCodes.length > 0
          ? `Quét đúng toàn bộ ${expectedCodes.length} EPC trong Snapshot của ${locationEntry.binName}.`
          : 'Ô này hiện có 0 EPC dự kiến trong Snapshot.',
      initialBurst: expectedCodes.slice(0, Math.max(1, expectedCodes.length - 1)),
      resumeBurst:
        expectedCodes.length > 1
          ? expectedCodes.slice(expectedCodes.length - 1)
          : [],
    },
    {
      id: P5ScanScenarioId.P5_PARTIAL,
      label: 'Quét thiếu EPC (Thiếu hàng)',
      description:
        'Chỉ quét một phần EPC dự kiến để kiểm chứng thẻ Hợp lệ / Thiếu và chi tiết EPC thiếu.',
      initialBurst: partialCodes,
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_UNSCANNED_SKU,
      label: 'Bỏ sót hoàn toàn 01 SKU (Tab Chưa quét)',
      description:
        'Không quét bất kỳ EPC nào của 01 SKU dự kiến để hiển thị ở tab Chưa quét.',
      initialBurst: unscannedSkuBurst,
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_EXCESS_SAME_WAREHOUSE,
      label: 'Dư EPC sai vị trí cùng kho',
      description:
        'Quét EPC dự kiến kèm 01 EPC ACTIVE thuộc vị trí khác trong cùng kho hiện tại.',
      initialBurst: [
        ...expectedCodes,
        ...(activeSameWhOtherLoc[0] ? [activeSameWhOtherLoc[0].epcCode] : []),
      ],
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_EXCESS_OTHER_WAREHOUSE,
      label: 'Dư EPC từ kho khác (Auto-fix PĐC ngầm)',
      description:
        'Quét EPC ACTIVE thuộc kho khác để kiểm chứng ứng viên Auto-fix (chưa điều chỉnh tồn kho).',
      initialBurst: [
        ...expectedCodes,
        ...(activeOtherWh[0] ? [activeOtherWh[0].epcCode] : []),
      ],
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_SOLD_INVALID,
      label: 'Phát hiện EPC Đã bán (Lỗi)',
      description:
        'Quét kèm EPC ở trạng thái SOLD để chặn Xác nhận cho tới khi xóa khỏi kết quả quét.',
      initialBurst: [
        ...expectedCodes,
        ...(primarySold ? [primarySold.epcCode] : ['EPC-003']),
      ],
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_MIXED_SKU,
      label: 'SKU Hỗn hợp (Hợp lệ + Không hợp lệ)',
      description:
        'Cùng SKU vừa có EPC hợp lệ vừa có EPC lỗi; xóa lỗi phải giữ nguyên EPC hợp lệ.',
      initialBurst: mixedSkuBurst,
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_DUPLICATE,
      label: 'Quét trùng lặp nhiều lần (Khử trùng)',
      description:
        'Phát lại cùng EPC nhiều lần cả trước và sau khi Tạm dừng để kiểm chứng khử trùng.',
      initialBurst: [primaryAnyValid, primaryAnyValid, primaryAnyValid],
      resumeBurst: [primaryAnyValid],
    },
    {
      id: P5ScanScenarioId.P5_UNKNOWN_EPC,
      label: 'EPC không tồn tại trong hệ thống',
      description:
        'Quét kèm mã EPC lạ để phân loại Không hợp lệ (EPC không tồn tại).',
      initialBurst: [...expectedCodes.slice(0, 1), 'EPC-UNKNOWN-P5-404'],
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_EMPTY_LOCATION,
      label: 'Ô trống — Không bắt được EPC nào (0 EPC)',
      description:
        'Hoàn tất phiên quét với 0 EPC để kiểm chứng hộp thoại xác nhận kiểm kê rỗng.',
      initialBurst: [],
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_FOUND_LOST,
      label: 'Tìm thấy EPC đang trạng thái Mất (LOST)',
      description:
        'Quan sát EPC LOST thực tế để ghi nhận ứng viên phục hồi (chưa tự động kích hoạt lại).',
      initialBurst: [
        ...expectedCodes,
        ...(lostEpc ? [lostEpc.epcCode] : []),
      ],
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_AFTER_P3,
      label: 'Quét EPC vừa chuyển vị trí từ P3',
      description:
        p3MovedCodes.length > 0
          ? `Quét ${p3MovedCodes.length} EPC vừa được chuyển vào ${locationEntry.binName} qua P3.`
          : 'Quét các EPC hiện nằm trong Snapshot của vị trí này (ưu tiên EPC từ P3).',
      initialBurst:
        p3MovedCodes.length > 0 ? p3MovedCodes : expectedCodes,
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_MULTI_LOCATION_CONFLICT,
      label: 'Xung đột EPC xuất hiện ở 2 vị trí',
      description:
        confirmedOtherLocEpcCodes.length > 0
          ? `Quét lại EPC ${confirmedOtherLocEpcCodes[0]} đã xác nhận ở vị trí khác trong cùng phiếu.`
          : 'Quét cùng EPC đã xác nhận ở vị trí khác để kích hoạt cảnh báo xung đột đa vị trí.',
      initialBurst:
        confirmedOtherLocEpcCodes.length > 0
          ? [confirmedOtherLocEpcCodes[0]]
          : [primaryAnyValid],
      resumeBurst: [],
    },
    {
      id: P5ScanScenarioId.P5_ANALYSIS_FAILURE,
      label: 'Mô phỏng lỗi Ghi nhận & Phân tích',
      description:
        'Tiêm lỗi phân tích có kiểm soát để kiểm chứng bảo toàn dữ liệu quét và cho phép thử lại.',
      initialBurst:
        expectedCodes.length > 0 ? expectedCodes : [primaryAnyValid],
      resumeBurst: [],
      injectAnalysisFailure: true,
    },
  ];
}
