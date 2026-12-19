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
  P5_AUTO_FULL_COVERAGE_MIXED = 'P5_AUTO_FULL_COVERAGE_MIXED',
  P5_AUTO_DISCREPANCY_WITH_INVALID = 'P5_AUTO_DISCREPANCY_WITH_INVALID',
  P5_AUTO_CLEAN_MIXED_MATCH_EXCESS = 'P5_AUTO_CLEAN_MIXED_MATCH_EXCESS',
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

/**
 * High-coverage automatic scan simulation builder for P5 Stocktake (Phase 08 Refinement #12 REQ-04).
 * Exercises rich realistic coverage across ALL 4 scope levels (Kho / Phòng / Kệ / Ô):
 * - Valid expected EPCs (matched SKUs + partial shortage SKUs + completely unscanned SKUs)
 * - Valid excess EPCs (same warehouse outside scope, foreign warehouse auto-fix candidate, found LOST)
 * - Invalid EPCs (real SOLD / IN_TRANSIT / DISPOSED master EPCs + unknown test EPC)
 * - Duplicate raw reads (verifying raw scanner deduplication)
 * Uses ONLY real master EPCs from `dataset.epcs` + explicit unknown test codes; never fabricates valid EPCs.
 */
export function buildP5AutomaticScanScenarios(
  dataset: SharedDomainDataset,
  params: {
    activeWarehouseId: string;
    document: StocktakeDocument;
    locationEntry: StocktakeLocationEntry;
  }
): P5ScanScenarioDefinition[] {
  const { activeWarehouseId, locationEntry } = params;
  const expectedIdSet = new Set(locationEntry.expectedEpcs.map((e) => e.epcId));

  const rfidSkuIds = new Set(
    dataset.skus
      .filter((s) => s.trackingMode === TrackingMode.RFID)
      .map((s) => s.id)
  );

  // Group expected EPC codes by SKU for structured Đủ / Thiếu / Chưa quét coverage
  const expectedBySku = locationEntry.expectedSkuGroups.map((sg) => ({
    skuId: sg.skuId,
    codes: locationEntry.expectedEpcs
      .filter((e) => e.skuId === sg.skuId)
      .map((e) => e.epcCode),
  }));

  // 1. Valid Excess candidates outside current scope (same WH other location or unassigned)
  const excessSameWh = dataset.epcs.filter(
    (e) =>
      e.warehouseId === activeWarehouseId &&
      e.lifecycleState === 'ACTIVE' &&
      !e.activeTransferId &&
      rfidSkuIds.has(e.skuId) &&
      !expectedIdSet.has(e.id)
  );

  // 2. Valid Excess candidates from another warehouse (Auto-fix candidate)
  const excessOtherWh = dataset.epcs.filter(
    (e) =>
      e.warehouseId !== null &&
      e.warehouseId !== activeWarehouseId &&
      e.lifecycleState === 'ACTIVE' &&
      !e.activeTransferId &&
      rfidSkuIds.has(e.skuId) &&
      !expectedIdSet.has(e.id)
  );

  // 3. Found LOST candidate (excess recovery candidate)
  const lostCandidates = dataset.epcs.filter(
    (e) =>
      e.lifecycleState === 'LOST' &&
      !e.activeTransferId &&
      rfidSkuIds.has(e.skuId) &&
      !expectedIdSet.has(e.id)
  );

  // 4. Invalid master EPCs (SOLD, IN_TRANSIT, DISPOSED)
  const invalidMasterEpcs = dataset.epcs.filter(
    (e) =>
      rfidSkuIds.has(e.skuId) &&
      (e.lifecycleState === 'SOLD' ||
        e.lifecycleState === 'IN_TRANSIT' ||
        e.lifecycleState === 'DISPOSED' ||
        Boolean(e.activeTransferId))
  );

  const pickExcessCodes = (limit: number): string[] => {
    const picked: string[] = [];
    if (excessSameWh[0] && picked.length < limit) {
      picked.push(excessSameWh[0].epcCode);
    }
    if (excessOtherWh[0] && picked.length < limit) {
      picked.push(excessOtherWh[0].epcCode);
    }
    if (lostCandidates[0] && picked.length < limit) {
      picked.push(lostCandidates[0].epcCode);
    }
    if (excessSameWh[1] && picked.length < limit) {
      picked.push(excessSameWh[1].epcCode);
    }
    return picked;
  };

  const pickInvalidCodes = (limit: number): string[] => {
    const picked: string[] = [];
    for (const epc of invalidMasterEpcs) {
      if (picked.length >= Math.max(1, limit - 1)) break;
      if (!picked.includes(epc.epcCode)) {
        picked.push(epc.epcCode);
      }
    }
    if (picked.length < limit) {
      picked.push('EPC-UNKNOWN-P5-404');
    }
    return picked;
  };

  // Build Scenario 1: Full Coverage Mixed (Đủ + Thiếu + Chưa quét + Dư + Không hợp lệ + Duplicate)
  const fullCoverageExpected: string[] = [];
  if (expectedBySku.length >= 3) {
    // SKU 0: scan ALL expected -> Đủ
    fullCoverageExpected.push(...expectedBySku[0].codes);
    // SKU 1: scan partial expected -> Thiếu
    if (expectedBySku[1].codes.length > 1) {
      fullCoverageExpected.push(
        ...expectedBySku[1].codes.slice(0, expectedBySku[1].codes.length - 1)
      );
    }
    // SKU 2: omit all -> Chưa quét (and Thiếu in Summary)
    // Remaining SKUs (for broad Kệ / Phòng / Kho scopes): alternate full & partial for high density
    for (let i = 3; i < expectedBySku.length; i++) {
      const codes = expectedBySku[i].codes;
      if (i % 2 === 1) {
        fullCoverageExpected.push(...codes);
      } else if (codes.length > 1) {
        fullCoverageExpected.push(...codes.slice(0, codes.length - 1));
      }
    }
  } else if (expectedBySku.length === 2) {
    // SKU 0: scan ALL -> Đủ
    fullCoverageExpected.push(...expectedBySku[0].codes);
    // SKU 1: if > 1 EPC scan partial (Thiếu), else omit (Chưa quét)
    if (expectedBySku[1].codes.length > 1) {
      fullCoverageExpected.push(
        ...expectedBySku[1].codes.slice(0, expectedBySku[1].codes.length - 1)
      );
    }
  } else if (expectedBySku.length === 1) {
    const codes = expectedBySku[0].codes;
    if (codes.length > 1) {
      fullCoverageExpected.push(...codes.slice(0, codes.length - 1));
    } else {
      fullCoverageExpected.push(...codes);
    }
  }

  const fullCoverageExcess = pickExcessCodes(3);
  const fullCoverageInvalid = pickInvalidCodes(2);
  const fullCoverageDup =
    fullCoverageExpected[0] ?? fullCoverageExcess[0] ?? null;

  const fullCoverageInitial = [
    ...fullCoverageExpected,
    ...fullCoverageExcess.slice(0, 2),
    ...fullCoverageInvalid,
    ...(fullCoverageDup ? [fullCoverageDup] : []),
  ];
  const fullCoverageResume = [
    ...fullCoverageExcess.slice(2),
    ...(fullCoverageDup ? [fullCoverageDup] : []),
  ];

  // Build Scenario 2: Discrepancy Heavy (Shortage + Excess + Multiple Invalid)
  const discrepancyExpected: string[] = [];
  expectedBySku.forEach((group, idx) => {
    if (idx === expectedBySku.length - 1 && expectedBySku.length >= 2) {
      // Leave last SKU completely unscanned -> Chưa quét
      return;
    }
    if (group.codes.length > 1) {
      discrepancyExpected.push(...group.codes.slice(0, group.codes.length - 1));
    } else if (idx === 0) {
      discrepancyExpected.push(...group.codes);
    }
  });
  const discrepancyExcess = pickExcessCodes(2);
  const discrepancyInvalid = pickInvalidCodes(3);
  const discrepancyInitial = [
    ...discrepancyExpected,
    ...discrepancyExcess,
    ...discrepancyInvalid,
  ];
  const discrepancyResume =
    discrepancyExpected[0] ? [discrepancyExpected[0]] : [];

  // Build Scenario 3: Clean Valid Mixed (Đủ + Thiếu + Dư, 0 invalid — immediate confirm/complete)
  const cleanExpected: string[] = [];
  if (expectedBySku.length >= 2) {
    // SKU 0: 100% matched -> Đủ
    cleanExpected.push(...expectedBySku[0].codes);
    // Remaining SKUs: partial -> Thiếu
    for (let i = 1; i < expectedBySku.length; i++) {
      const codes = expectedBySku[i].codes;
      if (codes.length > 1) {
        cleanExpected.push(...codes.slice(0, codes.length - 1));
      }
    }
  } else if (expectedBySku.length === 1) {
    cleanExpected.push(...expectedBySku[0].codes);
  }
  const cleanExcess = pickExcessCodes(2);
  const cleanInitial = [...cleanExpected, ...cleanExcess];
  const cleanResume = cleanExpected[0] ? [cleanExpected[0]] : [];

  return [
    {
      id: P5ScanScenarioId.P5_AUTO_FULL_COVERAGE_MIXED,
      label: 'Quét kiểm kê tổng hợp (Đủ, Thiếu, Chưa quét, Dư & Lỗi)',
      description:
        'Mô phỏng đầy đủ các nhóm EPC hợp lệ, thiếu/chưa quét, dư sai vị trí/kho khác và EPC không hợp lệ.',
      initialBurst: fullCoverageInitial,
      resumeBurst: fullCoverageResume,
    },
    {
      id: P5ScanScenarioId.P5_AUTO_DISCREPANCY_WITH_INVALID,
      label: 'Quét phát sinh chênh lệch & EPC không hợp lệ',
      description:
        'Mô phỏng quét thiếu, SKU chưa quét, EPC dư và nhiều nguyên nhân EPC không hợp lệ.',
      initialBurst: discrepancyInitial,
      resumeBurst: discrepancyResume,
    },
    {
      id: P5ScanScenarioId.P5_AUTO_CLEAN_MIXED_MATCH_EXCESS,
      label: 'Quét hợp lệ tổng hợp (Đủ, Thiếu, Dư — không có lỗi)',
      description:
        'Mô phỏng phiên quét sạch lỗi gồm SKU Đủ, SKU Thiếu và SKU Dư sẵn sàng xác nhận.',
      initialBurst: cleanInitial,
      resumeBurst: cleanResume,
    },
  ];
}
