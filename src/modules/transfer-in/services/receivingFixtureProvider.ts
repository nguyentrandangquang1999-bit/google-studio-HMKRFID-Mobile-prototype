import {
  TransferDocument,
  TransferStatus,
} from '../../../domain/models/transfer';
import { SharedDomainDataset } from '../../../domain/models/types';

export const DEFAULT_P2_ACTOR = {
  id: 'USR-002',
  name: 'Trần Thị B',
} as const;

export enum P2ScanScenarioId {
  P2_ALL_EXPECTED = 'P2_ALL_EXPECTED',
  P2_PARTIAL_RECEIPT = 'P2_PARTIAL_RECEIPT',
  P2_EXPECTED_WITH_INVALID = 'P2_EXPECTED_WITH_INVALID',
  P2_MIXED_SAME_SKU = 'P2_MIXED_SAME_SKU',
  P2_DUPLICATE_SCAN = 'P2_DUPLICATE_SCAN',
  P2_WRONG_TRANSFER = 'P2_WRONG_TRANSFER',
  P2_UNKNOWN_EPC = 'P2_UNKNOWN_EPC',
  P2_ALREADY_RECEIVED = 'P2_ALREADY_RECEIVED',
}

export interface P2ScanScenarioDefinition {
  id: P2ScanScenarioId;
  label: string;
  description: string;
  initialBurst: string[];
  resumeBurst: string[];
}

/**
 * Dynamically builds deterministic P2 scan simulation bursts from the ACTUAL
 * selected P1 TransferDocument's `handoff.dispatchedEpcs` and live repository state.
 * Never hardcodes unrelated dummy expected EPCs.
 */
export function buildP2ScanScenariosForTransfer(
  dataset: SharedDomainDataset,
  transfer: TransferDocument,
  alreadyValidEpcCodes: string[] = []
): Record<P2ScanScenarioId, P2ScanScenarioDefinition> {
  const expectedItems = transfer.handoff?.dispatchedEpcs ?? [];
  const expectedCodes = expectedItems.map((item) => item.epcCode);
  const alreadyValidSet = new Set(
    alreadyValidEpcCodes.map((c) => c.trim().toUpperCase())
  );
  const remainingExpectedCodes = expectedCodes.filter(
    (code) => !alreadyValidSet.has(code.trim().toUpperCase())
  );

  // Pick a real SOLD EPC from shared dataset if present
  const soldEpc =
    dataset.epcs.find((e) => e.lifecycleState === 'SOLD')?.epcCode ?? 'EPC-003';

  // Pick a SOLD EPC matching the first expected SKU for mixed-same-SKU demo
  const firstExpectedSkuId = expectedItems[0]?.skuId ?? null;
  const sameSkuSoldEpc =
    (firstExpectedSkuId
      ? dataset.epcs.find(
          (e) => e.skuId === firstExpectedSkuId && e.lifecycleState === 'SOLD'
        )?.epcCode
      : null) ?? soldEpc;

  // Pick an EPC belonging to another transfer
  const otherTransferEpc =
    dataset.epcs.find(
      (e) =>
        e.lifecycleState === 'IN_TRANSIT' &&
        e.activeTransferId &&
        e.activeTransferId !== transfer.id
    )?.epcCode ?? 'EPC-010';

  // Pick an EPC already received from a completed transfer (or active at destination)
  const completedTransfer = dataset.transferDocuments.find(
    (doc) =>
      doc.documentType === 'TRANSFER' &&
      doc.status === TransferStatus.COMPLETED &&
      doc.id !== transfer.id
  );
  const alreadyReceivedEpc =
    dataset.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        Boolean(e.lastCompletedTransferId) &&
        e.lastCompletedTransferId !== transfer.id
    )?.epcCode ??
    (completedTransfer
      ? dataset.epcs.find(
          (e) => e.lastCompletedTransferId === completedTransfer.id
        )?.epcCode
      : undefined) ??
    dataset.epcs.find(
      (e) =>
        e.lifecycleState === 'ACTIVE' &&
        e.warehouseId === transfer.destinationWarehouseId
    )?.epcCode ??
    'EPC-B001';

  // Partial split: scan first half (at least 1) on initial burst, remaining on resume or next session
  const partialSource =
    remainingExpectedCodes.length > 0 ? remainingExpectedCodes : expectedCodes;
  const partialSplitIndex =
    partialSource.length > 1 ? Math.ceil(partialSource.length / 2) : 1;
  const partialInitial = partialSource.slice(0, partialSplitIndex);
  const partialRemaining = partialSource.slice(partialSplitIndex);

  // Mixed same SKU burst: expected EPCs of first expected SKU + invalid SOLD EPC of same SKU
  const firstSkuExpectedCodes = firstExpectedSkuId
    ? expectedItems
        .filter((item) => item.skuId === firstExpectedSkuId)
        .map((item) => item.epcCode)
    : expectedCodes.slice(0, 1);

  // Duplicate scan burst: repeat expected EPCs multiple times
  const duplicateInitial =
    expectedCodes.length > 0
      ? [
          expectedCodes[0],
          expectedCodes[0],
          ...(expectedCodes[1] ? [expectedCodes[1]] : []),
          expectedCodes[0],
        ]
      : [];
  const duplicateResume = expectedCodes.slice(0, 2);

  return {
    [P2ScanScenarioId.P2_ALL_EXPECTED]: {
      id: P2ScanScenarioId.P2_ALL_EXPECTED,
      label: 'Quét đủ EPC dự kiến (Mặc định)',
      description:
        remainingExpectedCodes.length > 0
          ? `Quét ${remainingExpectedCodes.length} EPC dự kiến còn lại từ phiếu ${transfer.documentCode}.`
          : `Quét toàn bộ ${expectedCodes.length} EPC dự kiến từ phiếu ${transfer.documentCode}.`,
      initialBurst:
        remainingExpectedCodes.length > 0
          ? remainingExpectedCodes
          : expectedCodes,
      resumeBurst: [],
    },
    [P2ScanScenarioId.P2_PARTIAL_RECEIPT]: {
      id: P2ScanScenarioId.P2_PARTIAL_RECEIPT,
      label: 'Quét một phần (Nhận thiếu)',
      description: `Đợt 1: ${partialInitial.length} EPC dự kiến. Tiếp tục quét bổ sung ${partialRemaining.length} EPC còn lại.`,
      initialBurst: partialInitial,
      resumeBurst: partialRemaining,
    },
    [P2ScanScenarioId.P2_EXPECTED_WITH_INVALID]: {
      id: P2ScanScenarioId.P2_EXPECTED_WITH_INVALID,
      label: 'EPC dự kiến + EPC lỗi (Đã bán)',
      description: `Quét toàn bộ EPC dự kiến kèm EPC đã bán (${soldEpc}).`,
      initialBurst: [...expectedCodes, soldEpc],
      resumeBurst: [],
    },
    [P2ScanScenarioId.P2_MIXED_SAME_SKU]: {
      id: P2ScanScenarioId.P2_MIXED_SAME_SKU,
      label: 'Hỗn hợp cùng SKU (Hợp lệ + Lỗi)',
      description: `Quét EPC hợp lệ của ${expectedItems[0]?.skuCode ?? 'SKU'} kèm EPC lỗi (${sameSkuSoldEpc}).`,
      initialBurst: [...firstSkuExpectedCodes, sameSkuSoldEpc],
      resumeBurst: [],
    },
    [P2ScanScenarioId.P2_DUPLICATE_SCAN]: {
      id: P2ScanScenarioId.P2_DUPLICATE_SCAN,
      label: 'Quét trùng lặp EPC',
      description: 'Quét lặp cùng một EPC nhiều lần để kiểm chứng khử trùng.',
      initialBurst: duplicateInitial,
      resumeBurst: duplicateResume,
    },
    [P2ScanScenarioId.P2_WRONG_TRANSFER]: {
      id: P2ScanScenarioId.P2_WRONG_TRANSFER,
      label: 'EPC thuộc phiếu chuyển khác',
      description: `Quét EPC (${otherTransferEpc}) đang gắn với phiếu chuyển khác.`,
      initialBurst: [otherTransferEpc],
      resumeBurst: [],
    },
    [P2ScanScenarioId.P2_UNKNOWN_EPC]: {
      id: P2ScanScenarioId.P2_UNKNOWN_EPC,
      label: 'EPC không tồn tại',
      description: 'Quét EPC không có trong danh mục hệ thống (EPC-UNKNOWN-999).',
      initialBurst: ['EPC-UNKNOWN-999'],
      resumeBurst: [],
    },
    [P2ScanScenarioId.P2_ALREADY_RECEIVED]: {
      id: P2ScanScenarioId.P2_ALREADY_RECEIVED,
      label: 'EPC đã được nhận / ngoài phiếu',
      description: `Quét EPC (${alreadyReceivedEpc}) đã hoàn thành nhận hoặc không còn đang đi.`,
      initialBurst: [alreadyReceivedEpc],
      resumeBurst: [],
    },
  };
}
