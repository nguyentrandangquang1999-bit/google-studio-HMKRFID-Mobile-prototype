import {
  P3ListFilterCriteria,
  P3LocationScopeLevel,
} from '../../../domain/models/locationTransfer';
import {
  LocationTransferMovedEpcSnapshot,
  LocationTransferOperationRecord,
  SharedDomainDataset,
} from '../../../domain/models/types';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import {
  formatLocationDisplayLabel,
  getP3ScopeLevelLabel,
  resolveP3DestinationScope,
} from './locationHierarchyService';

export interface NormalizedLocationTransferSummary {
  operationId: string;
  documentCode: string;
  warehouseId: string;
  destinationLocationId: string;
  destinationLocationPath: string;
  destinationScopeLevel: P3LocationScopeLevel;
  destinationScopeLabel: string;
  sourceLocationSummary: string;
  actorId: string | null;
  actorName: string;
  completedAt: string;
  movedCount: number;
  distinctSkuCount: number;
  movedEpcDetails: LocationTransferMovedEpcSnapshot[];
  record: LocationTransferOperationRecord;
}

export interface P3HistorySkuGroup {
  skuId: string;
  skuCode: string;
  skuName: string;
  epcs: LocationTransferMovedEpcSnapshot[];
  count: number;
}

export function normalizeLocationTransferRecord(
  dataset: SharedDomainDataset,
  record: LocationTransferOperationRecord,
  fallbackSequence: number
): NormalizedLocationTransferSummary {
  const documentCode =
    record.documentCode && record.documentCode.trim().length > 0
      ? record.documentCode.trim()
      : `CVT-${String(fallbackSequence).padStart(3, '0')}`;

  const resolvedScope = resolveP3DestinationScope(
    dataset,
    record.warehouseId,
    record.destinationLocationId
  );
  const destinationScopeLevel: P3LocationScopeLevel =
    record.destinationScopeLevel ??
    (resolvedScope.valid && resolvedScope.scope
      ? resolvedScope.scope.scopeLevel
      : 'BIN');

  const destinationLocationPath =
    record.destinationLocationPath && record.destinationLocationPath.trim()
      ? record.destinationLocationPath
      : resolvedScope.valid && resolvedScope.scope
      ? resolvedScope.scope.fullPath
      : formatLocationDisplayLabel(dataset, record.destinationLocationId);

  const skuById = new Map(dataset.skus.map((s) => [s.id, s]));
  const epcById = new Map(dataset.epcs.map((e) => [e.id, e]));
  const epcByCode = new Map(
    dataset.epcs.map((e) => [e.epcCode.trim().toUpperCase(), e])
  );

  let movedEpcDetails: LocationTransferMovedEpcSnapshot[];
  if (Array.isArray(record.movedEpcDetails) && record.movedEpcDetails.length > 0) {
    movedEpcDetails = record.movedEpcDetails;
  } else {
    movedEpcDetails = record.movedEpcCodes.map((code, idx) => {
      const epcId = record.movedEpcIds[idx] ?? '';
      const epc =
        (epcId ? epcById.get(epcId) : undefined) ??
        epcByCode.get(code.trim().toUpperCase());
      const sku = epc ? skuById.get(epc.skuId) : undefined;
      return {
        epcId: epc?.id ?? (epcId || code),
        epcCode: code,
        skuId: sku?.id ?? epc?.skuId ?? 'UNKNOWN',
        skuCode: sku?.code ?? 'Không xác định',
        skuName: sku?.name ?? 'Sản phẩm RFID',
        sourceLocationId: null,
        sourceLocationPath: 'Không ghi nhận vị trí nguồn',
        lifecycleState: epc?.lifecycleState ?? 'ACTIVE',
      };
    });
  }

  const distinctSkuIds = new Set(movedEpcDetails.map((d) => d.skuId));

  const sourceLocationSummary =
    record.sourceLocationSummary && record.sourceLocationSummary.trim().length > 0
      ? record.sourceLocationSummary
      : 'Không ghi nhận vị trí nguồn';

  const actorName =
    record.actorName && record.actorName.trim().length > 0
      ? record.actorName
      : 'Nhân viên kho';

  return {
    operationId: record.operationId,
    documentCode,
    warehouseId: record.warehouseId,
    destinationLocationId: record.destinationLocationId,
    destinationLocationPath,
    destinationScopeLevel,
    destinationScopeLabel: getP3ScopeLevelLabel(destinationScopeLevel),
    sourceLocationSummary,
    actorId: record.actorId ?? null,
    actorName,
    completedAt: record.completedAt,
    movedCount: record.movedCount,
    distinctSkuCount: distinctSkuIds.size,
    movedEpcDetails,
    record,
  };
}

export function getNormalizedLocationTransfersForWarehouse(
  dataset: SharedDomainDataset,
  activeWarehouseId: string
): NormalizedLocationTransferSummary[] {
  const rawList = dataset.locationTransferOperations ?? [];
  const inWarehouse = rawList
    .map((record, index) => ({
      record,
      sequence: index + 1,
    }))
    .filter((entry) => entry.record.warehouseId === activeWarehouseId);

  return inWarehouse
    .map((entry) =>
      normalizeLocationTransferRecord(dataset, entry.record, entry.sequence)
    )
    .sort((a, b) => {
      const timeDiff =
        new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime();
      if (timeDiff !== 0) return timeDiff;
      return b.documentCode.localeCompare(a.documentCode);
    });
}

export function countActiveP3ListFilters(filters: P3ListFilterCriteria): number {
  let count = 0;
  if (filters.dateFrom.trim()) count += 1;
  if (filters.dateTo.trim()) count += 1;
  if (filters.destinationScopeId.trim()) count += 1;
  if (filters.actorName.trim()) count += 1;
  return count;
}

export function validateP3ListFilterRange(
  filters: P3ListFilterCriteria
): string | null {
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) {
    return 'Ngày bắt đầu không được lớn hơn ngày kết thúc.';
  }
  return null;
}

function toLocalDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function filterLocationTransferRecords(
  dataset: SharedDomainDataset,
  params: {
    activeWarehouseId: string;
    searchQuery: string;
    filters: P3ListFilterCriteria;
  }
): {
  allItems: NormalizedLocationTransferSummary[];
  filteredItems: NormalizedLocationTransferSummary[];
  activeFilterCount: number;
  availableActors: string[];
  availableDestinations: Array<{ scopeId: string; fullPath: string }>;
} {
  const allItems = getNormalizedLocationTransfersForWarehouse(
    dataset,
    params.activeWarehouseId
  );

  const actorSet = new Set<string>();
  const destMap = new Map<string, string>();
  for (const item of allItems) {
    if (item.actorName) actorSet.add(item.actorName);
    if (item.destinationLocationId && !destMap.has(item.destinationLocationId)) {
      destMap.set(item.destinationLocationId, item.destinationLocationPath);
    }
  }

  const normQuery = normalizeVietnameseSearchText(params.searchQuery);
  const { dateFrom, dateTo, destinationScopeId, actorName } = params.filters;

  const filteredItems = allItems.filter((item) => {
    if (destinationScopeId && item.destinationLocationId !== destinationScopeId) {
      return false;
    }
    if (actorName && item.actorName !== actorName) {
      return false;
    }
    if (dateFrom || dateTo) {
      const dateKey = toLocalDateKey(item.completedAt);
      if (dateFrom && dateKey < dateFrom) return false;
      if (dateTo && dateKey > dateTo) return false;
    }

    if (normQuery) {
      const haystackParts = [
        item.documentCode,
        item.operationId,
        item.destinationLocationPath,
        item.sourceLocationSummary,
        item.actorName,
        ...item.movedEpcDetails.flatMap((d) => [
          d.epcCode,
          d.skuCode,
          d.skuName,
          d.sourceLocationPath,
        ]),
      ];
      const matches = haystackParts.some((p) =>
        normalizeVietnameseSearchText(p).includes(normQuery)
      );
      if (!matches) return false;
    }

    return true;
  });

  return {
    allItems,
    filteredItems,
    activeFilterCount: countActiveP3ListFilters(params.filters),
    availableActors: Array.from(actorSet).sort((a, b) => a.localeCompare(b)),
    availableDestinations: Array.from(destMap.entries())
      .map(([scopeId, fullPath]) => ({ scopeId, fullPath }))
      .sort((a, b) => a.fullPath.localeCompare(b.fullPath)),
  };
}

export function groupMovedEpcsBySku(
  summary: NormalizedLocationTransferSummary
): P3HistorySkuGroup[] {
  const map = new Map<string, P3HistorySkuGroup>();

  for (const detail of summary.movedEpcDetails) {
    let group = map.get(detail.skuId);
    if (!group) {
      group = {
        skuId: detail.skuId,
        skuCode: detail.skuCode,
        skuName: detail.skuName,
        epcs: [],
        count: 0,
      };
      map.set(detail.skuId, group);
    }
    group.epcs.push(detail);
    group.count += 1;
  }

  return Array.from(map.values()).sort((a, b) =>
    a.skuCode.localeCompare(b.skuCode)
  );
}
