import { isEpcBatchDocument } from '../../../domain/models/epcBatch';
import {
  RadarQrResolutionResult,
  RadarTargetLookupResult,
  ResolvedRadarTarget,
} from '../../../domain/models/epcRadar';
import { EPC, SharedDomainDataset } from '../../../domain/models/types';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';

function buildResolvedTarget(
  dataset: SharedDomainDataset,
  epc: EPC
): ResolvedRadarTarget {
  const sku = dataset.skus.find((s) => s.id === epc.skuId);
  return {
    epcId: epc.id,
    epcCode: epc.epcCode,
    skuId: epc.skuId,
    skuCode: sku?.code ?? epc.skuId,
    skuName: sku?.name ?? 'Không xác định',
    warehouseId: epc.warehouseId,
    locationId: epc.locationId,
    lifecycleState: epc.lifecycleState,
  };
}

/**
 * Resolves a manually entered or QR-scanned EPC code against the COMPLETE shared EPC master dataset
 * (NOT restricted to activeWarehouseId, so cross-warehouse, SOLD, LOST, and IN_TRANSIT EPCs remain resolvable).
 * - Trims leading/trailing whitespace.
 * - Prefers exact canonical match.
 * - Falls back to case-insensitive match only when unambiguous.
 * - Never auto-selects a partial match or invents a master EPC.
 */
export function resolveTargetEpcByCode(
  dataset: SharedDomainDataset,
  rawInput: string
): RadarTargetLookupResult {
  const normalizedQuery = rawInput.trim();
  if (!normalizedQuery) {
    return { status: 'EMPTY', normalizedQuery: '' };
  }

  // 1. Exact canonical match
  const exactMatches = dataset.epcs.filter(
    (e) => e.epcCode.trim() === normalizedQuery
  );
  if (exactMatches.length === 1) {
    return {
      status: 'EXACT_MATCH',
      normalizedQuery,
      target: buildResolvedTarget(dataset, exactMatches[0]),
    };
  }
  if (exactMatches.length > 1) {
    return {
      status: 'AMBIGUOUS',
      normalizedQuery,
      ambiguousMatches: exactMatches.map((e) => buildResolvedTarget(dataset, e)),
    };
  }

  // 2. Unambiguous case-insensitive match (never alters stored canonical epcCode)
  const upper = normalizedQuery.toUpperCase();
  const ciMatches = dataset.epcs.filter(
    (e) => e.epcCode.trim().toUpperCase() === upper
  );
  if (ciMatches.length === 1) {
    return {
      status: 'EXACT_MATCH',
      normalizedQuery,
      target: buildResolvedTarget(dataset, ciMatches[0]),
    };
  }
  if (ciMatches.length > 1) {
    return {
      status: 'AMBIGUOUS',
      normalizedQuery,
      ambiguousMatches: ciMatches.map((e) => buildResolvedTarget(dataset, e)),
    };
  }

  return {
    status: 'NOT_FOUND',
    normalizedQuery,
  };
}

/**
 * Contextual read-only lookup used by P10 "Tìm EPC" (Section XXXIV):
 * - First checks Product EPC Master via resolveTargetEpcByCode.
 * - If not yet mapped to a product EPC, checks unique known unbound supplier tags in dataset.epcBatches
 *   WITHOUT ever creating or mutating any Product EPC record.
 */
export function resolveContextualTargetEpcByCode(
  dataset: SharedDomainDataset,
  rawInput: string
): RadarTargetLookupResult {
  const masterLookup = resolveTargetEpcByCode(dataset, rawInput);
  if (masterLookup.status !== 'NOT_FOUND') {
    return masterLookup;
  }

  const upper = rawInput.trim().toUpperCase();
  if (!upper) {
    return { status: 'EMPTY', normalizedQuery: '' };
  }

  const tagMatches: ResolvedRadarTarget[] = [];
  for (const doc of dataset.epcBatches) {
    if (!isEpcBatchDocument(doc)) continue;
    for (const membership of doc.expectedEpcMemberships) {
      if (membership.canonicalEpcCode.trim().toUpperCase() === upper) {
        tagMatches.push({
          epcId: `BATCH-TAG-${membership.tagId}`,
          epcCode: membership.canonicalEpcCode,
          skuId: 'UNBOUND_TAG',
          skuCode: 'Thẻ EPC chưa gán SKU',
          skuName: doc.documentCode,
          warehouseId: doc.warehouseId,
          locationId: null,
          lifecycleState: membership.receiptState,
        });
      }
    }
  }

  if (tagMatches.length === 1) {
    return {
      status: 'EXACT_MATCH',
      normalizedQuery: rawInput.trim(),
      target: tagMatches[0],
    };
  }
  if (tagMatches.length > 1) {
    return {
      status: 'AMBIGUOUS',
      normalizedQuery: rawInput.trim(),
      ambiguousMatches: tagMatches,
    };
  }

  return {
    status: 'NOT_FOUND',
    normalizedQuery: rawInput.trim(),
  };
}

export function resolveTargetEpcById(
  dataset: SharedDomainDataset,
  epcId: string | null | undefined
): ResolvedRadarTarget | null {
  if (!epcId) return null;
  const epc = dataset.epcs.find((e) => e.id === epcId);
  if (!epc) return null;
  return buildResolvedTarget(dataset, epc);
}

/**
 * Searchable dropdown list of existing shared EPCs (Section X).
 * Includes EPCs across all warehouses and lifecycles so the TH3 warning workflow remains reachable,
 * while sorting ACTIVE EPCs in the active warehouse first for operator convenience.
 */
export function searchSelectableRadarEpcs(
  dataset: SharedDomainDataset,
  rawQuery: string,
  activeWarehouseId: string
): ResolvedRadarTarget[] {
  const norm = normalizeVietnameseSearchText(rawQuery);
  const allTargets = dataset.epcs.map((e) => buildResolvedTarget(dataset, e));

  const filtered = norm
    ? allTargets.filter(
        (t) =>
          normalizeVietnameseSearchText(t.epcCode).includes(norm) ||
          normalizeVietnameseSearchText(t.skuCode).includes(norm) ||
          normalizeVietnameseSearchText(t.skuName).includes(norm)
      )
    : allTargets;

  return filtered.sort((a, b) => {
    const aActiveHere =
      a.lifecycleState === 'ACTIVE' && a.warehouseId === activeWarehouseId
        ? 0
        : 1;
    const bActiveHere =
      b.lifecycleState === 'ACTIVE' && b.warehouseId === activeWarehouseId
        ? 0
        : 1;
    if (aActiveHere !== bActiveHere) {
      return aActiveHere - bActiveHere;
    }
    return a.epcCode.localeCompare(b.epcCode);
  });
}

/**
 * Resolves a QR payload strictly for P4 EPC target selection (Sections XI & XII).
 * Completely separate from P3 location QR validation. Never mutates domain data.
 */
export function resolveQrPayloadForRadarTarget(
  dataset: SharedDomainDataset,
  rawQrValue: string
): RadarQrResolutionResult {
  const trimmed = rawQrValue.trim();

  // Reject empty, too-short, whitespace-containing, or malformed QR payloads
  const isMalformed =
    trimmed.length < 3 ||
    /\s/.test(trimmed) ||
    /[^A-Za-z0-9._:-]/.test(trimmed) ||
    trimmed.toUpperCase().startsWith('QR-LOC-') ||
    trimmed.toUpperCase().startsWith('MALFORMED');

  if (isMalformed) {
    return {
      status: 'MALFORMED_QR',
      rawValue: rawQrValue,
      normalizedCode: trimmed,
      message: 'Mã QR không đúng định dạng EPC. Vui lòng thử quét lại.',
    };
  }

  const lookup = resolveTargetEpcByCode(dataset, trimmed);
  if (lookup.status === 'EXACT_MATCH' && lookup.target) {
    return {
      status: 'VALID',
      rawValue: rawQrValue,
      normalizedCode: lookup.target.epcCode,
      target: lookup.target,
    };
  }

  return {
    status: 'UNKNOWN_EPC',
    rawValue: rawQrValue,
    normalizedCode: trimmed,
    message: `EPC [${trimmed}] không tồn tại trong hệ thống.`,
  };
}

export interface RadarDemoCandidates {
  activeInWarehouse: ResolvedRadarTarget | null;
  unassignedActiveInWarehouse: ResolvedRadarTarget | null;
  soldEpc: ResolvedRadarTarget | null;
  wrongWarehouseEpc: ResolvedRadarTarget | null;
  lostOrInTransitEpc: ResolvedRadarTarget | null;
  unknownCode: string;
}

/**
 * Dynamically identifies actual existing EPC candidates from the live shared dataset
 * for P4 prototype demos without fabricating master EPCs or mutating state.
 */
export function pickRadarDemoCandidates(
  dataset: SharedDomainDataset,
  activeWarehouseId: string
): RadarDemoCandidates {
  const targets = dataset.epcs.map((e) => buildResolvedTarget(dataset, e));

  const activeInWarehouse =
    targets.find(
      (t) =>
        t.lifecycleState === 'ACTIVE' &&
        t.warehouseId === activeWarehouseId &&
        t.locationId !== null
    ) ??
    targets.find(
      (t) =>
        t.lifecycleState === 'ACTIVE' && t.warehouseId === activeWarehouseId
    ) ??
    null;

  const unassignedActiveInWarehouse =
    targets.find(
      (t) =>
        t.lifecycleState === 'ACTIVE' &&
        t.warehouseId === activeWarehouseId &&
        t.locationId === null
    ) ?? null;

  const soldEpc =
    targets.find((t) => t.lifecycleState === 'SOLD') ?? null;

  const wrongWarehouseEpc =
    targets.find(
      (t) =>
        t.lifecycleState === 'ACTIVE' &&
        t.warehouseId !== null &&
        t.warehouseId !== activeWarehouseId
    ) ?? null;

  const lostOrInTransitEpc =
    targets.find(
      (t) =>
        t.lifecycleState === 'LOST' || t.lifecycleState === 'IN_TRANSIT'
    ) ?? null;

  return {
    activeInWarehouse,
    unassignedActiveInWarehouse,
    soldEpc,
    wrongWarehouseEpc,
    lostOrInTransitEpc,
    unknownCode: 'EPC-FAKE',
  };
}
