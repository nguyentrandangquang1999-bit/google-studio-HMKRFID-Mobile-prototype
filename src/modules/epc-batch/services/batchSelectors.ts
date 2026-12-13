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

export type BatchStatusFilterValue = 'ALL' | EpcBatchStatus;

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
}

export const DEFAULT_BATCH_LIST_FILTERS: BatchListFilterCriteria = {
  searchQuery: '',
  statusFilter: 'ALL',
  receivedDateFrom: '',
  receivedDateTo: '',
  includeUnknownReceivedDate: false,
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
  const dateRangeActive = Boolean(
    criteria.receivedDateFrom || criteria.receivedDateTo
  );

  return batches.filter((batch) => {
    if (batch.warehouseId !== activeWarehouseId) {
      return false;
    }

    if (
      criteria.statusFilter !== 'ALL' &&
      batch.status !== criteria.statusFilter
    ) {
      return false;
    }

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

    if (dateRangeActive || criteria.includeUnknownReceivedDate) {
      const recDate = batch.receivedDate;
      if (!recDate) {
        // Unknown receivedDate is excluded from specific date filters unless explicitly opted in
        return criteria.includeUnknownReceivedDate;
      }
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

    return true;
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
