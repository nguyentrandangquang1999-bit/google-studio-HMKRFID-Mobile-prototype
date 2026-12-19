/**
 * Phase 05B — P8: Read-Only Selectors, Warehouse Scoping, Search & Filter Utilities
 * (Sections XII, XIII, XXXIX).
 */

import {
  EpcBatchDocument,
  EpcBatchStatus,
  RecordedBatchValidResult,
} from '../../../domain/models/epcBatch';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import { calculateBatchPersistedCounters } from './batchCounterCalculator';

export type BatchStatusFilterValue = 'ALL' | EpcBatchStatus;
export type BatchProgressFilterValue =
  | 'ALL'
  | 'NOT_STARTED'
  | 'IN_PROGRESS'
  | 'FULLY_CONFIRMED';
export type BatchSortOption =
  | 'CREATED_DESC'
  | 'CREATED_ASC'
  | 'CODE_ASC'
  | 'PROGRESS_DESC';

export interface BatchListFilterCriteria {
  searchQuery: string;
  statusFilter: BatchStatusFilterValue;
  receivedDateFrom: string; // YYYY-MM-DD or ''
  receivedDateTo: string; // YYYY-MM-DD or ''
  /**
   * Explicit option for unknown receivedDate batches when a date filter is active (Section XIII).
   * Never fabricates createdAt as receivedDate.
   */
  includeUnknownReceivedDate: boolean;
  /** Optional authoritative filters added in Phase 08 Refinement #11 (REQ-03) */
  supplierId?: string;
  createdDateFrom?: string; // YYYY-MM-DD or ''
  createdDateTo?: string; // YYYY-MM-DD or ''
  progressFilter?: BatchProgressFilterValue;
  sortBy?: BatchSortOption;
}

export const DEFAULT_BATCH_LIST_FILTERS: BatchListFilterCriteria = {
  searchQuery: '',
  statusFilter: 'ALL',
  receivedDateFrom: '',
  receivedDateTo: '',
  includeUnknownReceivedDate: false,
  supplierId: '',
  createdDateFrom: '',
  createdDateTo: '',
  progressFilter: 'ALL',
  sortBy: 'CREATED_DESC',
};

export function validateBatchDateFilterRange(
  from: string,
  to: string
): { valid: boolean; error?: string } {
  if (from && to && from > to) {
    return {
      valid: false,
      error: 'Ngày bắt đầu không được lớn hơn ngày kết thúc.',
    };
  }
  return { valid: true };
}

export function hasActiveDateFilter(criteria: BatchListFilterCriteria): boolean {
  return Boolean(
    criteria.receivedDateFrom ||
      criteria.receivedDateTo ||
      criteria.includeUnknownReceivedDate
  );
}

export function countActiveBatchAdvancedFilters(
  criteria: BatchListFilterCriteria
): number {
  let count = 0;
  if (criteria.supplierId && criteria.supplierId !== 'ALL') count += 1;
  if (criteria.createdDateFrom || criteria.createdDateTo) count += 1;
  if (
    criteria.receivedDateFrom ||
    criteria.receivedDateTo ||
    criteria.includeUnknownReceivedDate
  ) {
    count += 1;
  }
  if (criteria.progressFilter && criteria.progressFilter !== 'ALL') count += 1;
  if (criteria.sortBy && criteria.sortBy !== 'CREATED_DESC') count += 1;
  return count;
}

export interface BatchSupplierOption {
  supplierId: string;
  label: string;
}

export function extractBatchSupplierOptions(
  batches: readonly EpcBatchDocument[],
  activeWarehouseId: string
): BatchSupplierOption[] {
  const map = new Map<string, string>();
  for (const b of batches) {
    if (b.warehouseId !== activeWarehouseId) continue;
    if (!map.has(b.supplierId)) {
      map.set(
        b.supplierId,
        b.supplierName?.trim() || b.supplierCode?.trim() || b.supplierId
      );
    }
  }
  return Array.from(map.entries())
    .map(([supplierId, label]) => ({ supplierId, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'vi'));
}

function matchesBatchNonStatusCriteria(
  batch: EpcBatchDocument,
  criteria: BatchListFilterCriteria,
  normalizedQuery: string
): boolean {
  if (normalizedQuery) {
    const codeNorm = normalizeVietnameseSearchText(batch.documentCode);
    const supCodeNorm = normalizeVietnameseSearchText(batch.supplierCode);
    const supNameNorm = normalizeVietnameseSearchText(batch.supplierName);
    if (
      !codeNorm.includes(normalizedQuery) &&
      !supCodeNorm.includes(normalizedQuery) &&
      !supNameNorm.includes(normalizedQuery)
    ) {
      return false;
    }
  }

  if (criteria.supplierId && criteria.supplierId !== 'ALL') {
    if (batch.supplierId !== criteria.supplierId) {
      return false;
    }
  }

  const createdDateOnly = batch.createdAt.includes('T')
    ? batch.createdAt.slice(0, 10)
    : batch.createdAt;
  if (criteria.createdDateFrom && createdDateOnly < criteria.createdDateFrom) {
    return false;
  }
  if (criteria.createdDateTo && createdDateOnly > criteria.createdDateTo) {
    return false;
  }

  const dateRangeActive = Boolean(
    criteria.receivedDateFrom || criteria.receivedDateTo
  );
  if (dateRangeActive || criteria.includeUnknownReceivedDate) {
    const recDate = batch.receivedDate;
    if (!recDate) {
      // Unknown receivedDate is excluded from specific date filters unless explicitly opted in
      if (!criteria.includeUnknownReceivedDate) {
        return false;
      }
    } else {
      if (!dateRangeActive && criteria.includeUnknownReceivedDate) {
        // User opted only to inspect unknown-date batches
        return false;
      }
      if (criteria.receivedDateFrom && recDate < criteria.receivedDateFrom) {
        return false;
      }
      if (criteria.receivedDateTo && recDate > criteria.receivedDateTo) {
        return false;
      }
    }
  }

  if (criteria.progressFilter && criteria.progressFilter !== 'ALL') {
    const counters = calculateBatchPersistedCounters(batch);
    if (
      criteria.progressFilter === 'NOT_STARTED' &&
      counters.confirmedCount !== 0
    ) {
      return false;
    }
    if (
      criteria.progressFilter === 'IN_PROGRESS' &&
      !(
        counters.confirmedCount > 0 &&
        counters.confirmedCount < counters.expectedCount
      )
    ) {
      return false;
    }
    if (
      criteria.progressFilter === 'FULLY_CONFIRMED' &&
      !(
        counters.expectedCount > 0 &&
        counters.confirmedCount >= counters.expectedCount
      )
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Computes per-status counts scoped to warehouse + search + advanced filters (excluding statusFilter itself).
 */
export function computeBatchStatusCounts(
  batches: readonly EpcBatchDocument[],
  activeWarehouseId: string,
  criteria: BatchListFilterCriteria
): Record<BatchStatusFilterValue, number> {
  const normalizedQuery = normalizeVietnameseSearchText(criteria.searchQuery);
  const counts: Record<BatchStatusFilterValue, number> = {
    ALL: 0,
    [EpcBatchStatus.SENT_TO_SUPPLIER]: 0,
    [EpcBatchStatus.RECONCILING]: 0,
    [EpcBatchStatus.COMPLETED]: 0,
  };

  for (const batch of batches) {
    if (batch.warehouseId !== activeWarehouseId) continue;
    if (!matchesBatchNonStatusCriteria(batch, criteria, normalizedQuery)) {
      continue;
    }
    counts.ALL += 1;
    counts[batch.status] += 1;
  }

  return counts;
}

/**
 * Pure read-only warehouse-scoped batch filtering & Vietnamese diacritic-insensitive search.
 * Never mutates source batches and never substitutes createdAt for receivedDate.
 */
export function filterEpcBatches(
  batches: readonly EpcBatchDocument[],
  activeWarehouseId: string,
  criteria: BatchListFilterCriteria
): EpcBatchDocument[] {
  const normalizedQuery = normalizeVietnameseSearchText(criteria.searchQuery);

  const filtered = batches.filter((batch) => {
    if (batch.warehouseId !== activeWarehouseId) {
      return false;
    }

    if (
      criteria.statusFilter !== 'ALL' &&
      batch.status !== criteria.statusFilter
    ) {
      return false;
    }

    return matchesBatchNonStatusCriteria(batch, criteria, normalizedQuery);
  });

  if (!criteria.sortBy) {
    return filtered;
  }

  return [...filtered].sort((a, b) => {
    switch (criteria.sortBy) {
      case 'CREATED_ASC':
        return a.createdAt.localeCompare(b.createdAt);
      case 'CODE_ASC':
        return a.documentCode.localeCompare(b.documentCode, 'vi');
      case 'PROGRESS_DESC': {
        const ca = calculateBatchPersistedCounters(a);
        const cb = calculateBatchPersistedCounters(b);
        const pa = ca.expectedCount > 0 ? ca.confirmedCount / ca.expectedCount : 0;
        const pb = cb.expectedCount > 0 ? cb.confirmedCount / cb.expectedCount : 0;
        if (pb !== pa) return pb - pa;
        return b.createdAt.localeCompare(a.createdAt);
      }
      case 'CREATED_DESC':
      default:
        return b.createdAt.localeCompare(a.createdAt);
    }
  });
}

/**
 * Presentation-only search filter for Completed Read-Only Detail valid EPC list (Section XXXIX).
 * Never mutates confirmed counts or underlying evidence.
 */
export function filterCompletedValidEvidence(
  evidence: readonly RecordedBatchValidResult[],
  rawQuery: string
): RecordedBatchValidResult[] {
  const activeEvidence = evidence.filter((item) => !item.revokedByOperationId);
  const normalized = normalizeVietnameseSearchText(rawQuery);
  if (!normalized) {
    return [...activeEvidence];
  }
  return activeEvidence.filter((item) =>
    normalizeVietnameseSearchText(item.canonicalEpcCode).includes(normalized)
  );
}

export function formatBatchDisplayDate(isoOrDate: string | null): string {
  if (!isoOrDate) return 'Chưa có ngày nhận';
  const dateOnly = isoOrDate.includes('T')
    ? isoOrDate.slice(0, 10)
    : isoOrDate;
  return dateOnly;
}
