import {
  isStocktakeFinalized,
  StocktakeDocument,
  StocktakeFilterCriteria,
  StocktakeListStatusTab,
  StocktakeLocationProgressStatus,
  StocktakeStatus,
} from '../../../domain/models/stocktake';
import { SharedDomainDataset } from '../../../domain/models/types';
import { reconcileDocumentAcrossLocations } from './stocktakeReconciliationService';

export function normalizeVietnameseText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function formatStocktakeDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export function formatTwoDigits(count: number): string {
  const safe = Math.max(0, Math.floor(count));
  return String(safe).padStart(2, '0');
}

export function validateStocktakeFilterDateRange(
  filters: StocktakeFilterCriteria
): string | null {
  if (filters.createdFrom && filters.createdTo) {
    const fromTime = Date.parse(`${filters.createdFrom}T00:00:00`);
    const toTime = Date.parse(`${filters.createdTo}T23:59:59`);
    if (Number.isNaN(fromTime) || Number.isNaN(toTime)) {
      return 'Định dạng ngày lọc không hợp lệ.';
    }
    if (fromTime > toTime) {
      return 'Ngày tạo từ không được lớn hơn ngày tạo đến.';
    }
  }
  return null;
}

export function countActiveStocktakeFilters(
  filters: StocktakeFilterCriteria
): number {
  let count = 0;
  if (filters.createdFrom.trim()) count += 1;
  if (filters.createdTo.trim()) count += 1;
  if (filters.status) count += 1;
  if (filters.locationId.trim()) count += 1;
  return count;
}

export interface StocktakeListCardMetrics {
  confirmedLocationCount: number;
  totalLocationCount: number;
  hasAnyConfirmedLocation: boolean;
  matchedSkuCount: number;
  excessSkuCount: number;
  shortageSkuCount: number;
}

/**
 * Computes list-card SKU metrics & location progress counters (Sections XII & XLII).
 * Uses frozen finalSummary for finalized (SUBMITTED_FOR_APPROVAL / COMPLETED) documents and live reconciled progress for DRAFT.
 */
export function getStocktakeListCardMetrics(
  dataset: SharedDomainDataset,
  doc: StocktakeDocument
): StocktakeListCardMetrics {
  const totalLocationCount = doc.selectedLocations.length;
  const confirmedLocationCount = doc.selectedLocations.filter(
    (l) => l.progressStatus === StocktakeLocationProgressStatus.CONFIRMED
  ).length;

  if (
    doc.status === StocktakeStatus.CANCELLED &&
    doc.cancellationSnapshot?.frozenData
  ) {
    const frozen = doc.cancellationSnapshot.frozenData;
    if (frozen.summaryAtCancellation) {
      return {
        confirmedLocationCount: frozen.summaryAtCancellation.confirmedLocations,
        totalLocationCount: frozen.summaryAtCancellation.totalLocations,
        hasAnyConfirmedLocation:
          frozen.summaryAtCancellation.confirmedLocations > 0,
        matchedSkuCount: frozen.summaryAtCancellation.matchedSkuCount,
        excessSkuCount: frozen.summaryAtCancellation.excessSkuCount,
        shortageSkuCount: frozen.summaryAtCancellation.shortageSkuCount,
      };
    }
    const frozenConfirmedCount = frozen.selectedLocations.filter(
      (l) => l.progressStatus === StocktakeLocationProgressStatus.CONFIRMED
    ).length;
    return {
      confirmedLocationCount: frozenConfirmedCount,
      totalLocationCount: frozen.selectedLocations.length,
      hasAnyConfirmedLocation: frozenConfirmedCount > 0,
      matchedSkuCount: 0,
      excessSkuCount: 0,
      shortageSkuCount: 0,
    };
  }

  if (isStocktakeFinalized(doc.status) && doc.finalSummary) {
    return {
      confirmedLocationCount: doc.finalSummary.confirmedLocations,
      totalLocationCount: doc.finalSummary.totalLocations,
      hasAnyConfirmedLocation: doc.finalSummary.confirmedLocations > 0,
      matchedSkuCount: doc.finalSummary.matchedSkuCount,
      excessSkuCount: doc.finalSummary.excessSkuCount,
      shortageSkuCount: doc.finalSummary.shortageSkuCount,
    };
  }

  if (confirmedLocationCount === 0) {
    return {
      confirmedLocationCount: 0,
      totalLocationCount,
      hasAnyConfirmedLocation: false,
      matchedSkuCount: 0,
      excessSkuCount: 0,
      shortageSkuCount: 0,
    };
  }

  const live = reconcileDocumentAcrossLocations(dataset, doc);
  return {
    confirmedLocationCount: live.confirmedLocations,
    totalLocationCount: live.totalLocations,
    hasAnyConfirmedLocation: live.confirmedLocations > 0,
    matchedSkuCount: live.matchedSkuCount,
    excessSkuCount: live.excessSkuCount,
    shortageSkuCount: live.shortageSkuCount,
  };
}

export interface FilteredStocktakeListResult {
  items: StocktakeDocument[];
  allCount: number;
  draftCount: number;
  confirmedCount: number;
  cancelledCount: number;
  activeFilterCount: number;
}

/**
 * Filters stocktake documents strictly scoped to activeWarehouseId.
 * - Tab `CONFIRMED` ("Đã xác nhận") maps to SUBMITTED_FOR_APPROVAL / COMPLETED documents.
 * - Search matches documentCode and selected location paths (case & accent insensitive).
 */
export function filterStocktakeDocuments(
  documents: StocktakeDocument[],
  params: {
    activeWarehouseId: string;
    searchQuery: string;
    statusTab: StocktakeListStatusTab;
    filters: StocktakeFilterCriteria;
  }
): FilteredStocktakeListResult {
  const { activeWarehouseId, searchQuery, statusTab, filters } = params;
  const normalizedQuery = normalizeVietnameseText(searchQuery);

  // 1. Strict warehouse scope
  const scoped = documents.filter(
    (doc) => doc.warehouseId === activeWarehouseId
  );

  // 2. Apply search + non-tab filters first so tab counters stay accurate
  const matchedBase = scoped.filter((doc) => {
    if (normalizedQuery) {
      const codeMatch = normalizeVietnameseText(doc.documentCode).includes(
        normalizedQuery
      );
      const locMatch = doc.selectedLocations.some((loc) =>
        normalizeVietnameseText(loc.locationPathSnapshot).includes(
          normalizedQuery
        )
      );
      if (!codeMatch && !locMatch) return false;
    }

    if (filters.status) {
      if (isStocktakeFinalized(filters.status)) {
        if (!isStocktakeFinalized(doc.status)) return false;
      } else if (doc.status !== filters.status) {
        return false;
      }
    }

    if (filters.locationId) {
      const hasLoc = doc.selectedLocations.some(
        (loc) => loc.locationId === filters.locationId
      );
      if (!hasLoc) return false;
    }

    if (filters.createdFrom) {
      const fromTs = Date.parse(`${filters.createdFrom}T00:00:00`);
      const docTs = Date.parse(doc.createdAt);
      if (!Number.isNaN(fromTs) && !Number.isNaN(docTs) && docTs < fromTs) {
        return false;
      }
    }

    if (filters.createdTo) {
      const toTs = Date.parse(`${filters.createdTo}T23:59:59.999`);
      const docTs = Date.parse(doc.createdAt);
      if (!Number.isNaN(toTs) && !Number.isNaN(docTs) && docTs > toTs) {
        return false;
      }
    }

    return true;
  });

  // Sort newest first
  matchedBase.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const draftDocs = matchedBase.filter(
    (d) => d.status === StocktakeStatus.DRAFT
  );
  const completedDocs = matchedBase.filter((d) => isStocktakeFinalized(d.status));
  const cancelledDocs = matchedBase.filter(
    (d) => d.status === StocktakeStatus.CANCELLED
  );

  let items = matchedBase;
  if (statusTab === 'DRAFT') {
    items = draftDocs;
  } else if (statusTab === 'CONFIRMED') {
    items = completedDocs;
  } else if (statusTab === 'CANCELLED') {
    items = cancelledDocs;
  }

  return {
    items,
    allCount: matchedBase.length,
    draftCount: draftDocs.length,
    confirmedCount: completedDocs.length,
    cancelledCount: cancelledDocs.length,
    activeFilterCount: countActiveStocktakeFilters(filters),
  };
}
