/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Selectors, Formatting, SKU Grouping & List Search (Sections XIV, XXIII, XXXVI)
 */

import {
  DisposalDraftRevalidationSummary,
  DisposalReasonCode,
  DisposalScannedEpc,
  DisposalSkuGroup,
  EpcDisposalDocument,
  EpcDisposalStatus,
  isEpcDisposalDocument,
} from '../../../domain/models/epcDisposal';
import { DocumentReference } from '../../../domain/models/types';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';

/**
 * Formats ISO timestamp to HH:mm dd/MM/yyyy (Section XIV example: "10:30 01/06/2026").
 */
export function formatDisposalTimestamp(isoString: string | null | undefined): string {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const mo = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();

  return `${hh}:${mm} ${dd}/${mo}/${yyyy}`;
}

export type DisposalListStatusTab = 'ALL' | 'DRAFT' | 'COMPLETED' | 'CANCELLED';
export type DisposalSortOption = 'CREATED_DESC' | 'CREATED_ASC' | 'CODE_ASC';

export interface DisposalListAdvancedFilters {
  reasonCode: 'ALL' | DisposalReasonCode;
  dateFrom: string; // YYYY-MM-DD or ''
  dateTo: string; // YYYY-MM-DD or ''
  sortBy: DisposalSortOption;
}

export const DEFAULT_DISPOSAL_LIST_FILTERS: DisposalListAdvancedFilters = {
  reasonCode: 'ALL',
  dateFrom: '',
  dateTo: '',
  sortBy: 'CREATED_DESC',
};

export function countActiveDisposalFilters(
  filters?: DisposalListAdvancedFilters | null
): number {
  if (!filters) return 0;
  let count = 0;
  if (filters.reasonCode !== 'ALL') count += 1;
  if (filters.dateFrom || filters.dateTo) count += 1;
  if (filters.sortBy !== 'CREATED_DESC') count += 1;
  return count;
}

export interface FilteredDisposalListResult {
  items: EpcDisposalDocument[];
  allCount: number;
  draftCount: number;
  completedCount: number;
  cancelledCount: number;
  activeFilterCount: number;
}

/**
 * Extracts and filters P7 disposal documents strictly scoped to creating warehouse
 * and searchable by actual documentCode (Section XIV + Phase 07 R2.5 status tab + Phase 08 R11 filters).
 */
export function filterDisposalDocuments(
  allDocs: DocumentReference[],
  params: {
    activeWarehouseId: string;
    searchQuery: string;
    statusTab?: DisposalListStatusTab;
    filters?: DisposalListAdvancedFilters;
  }
): EpcDisposalDocument[] {
  const scoped = allDocs
    .filter(isEpcDisposalDocument)
    .filter((doc) => doc.warehouseId === params.activeWarehouseId);

  const normalizedQuery = normalizeVietnameseSearchText(params.searchQuery);
  const adv = params.filters;

  const matched = scoped.filter((doc) => {
    if (
      normalizedQuery &&
      !normalizeVietnameseSearchText(doc.documentCode).includes(normalizedQuery) &&
      !normalizeVietnameseSearchText(doc.reasonDisplay ?? '').includes(normalizedQuery)
    ) {
      return false;
    }

    if (adv) {
      if (adv.reasonCode !== 'ALL' && doc.reasonCode !== adv.reasonCode) {
        return false;
      }
      const createdDate = doc.createdAt.includes('T')
        ? doc.createdAt.slice(0, 10)
        : doc.createdAt;
      if (adv.dateFrom && createdDate < adv.dateFrom) {
        return false;
      }
      if (adv.dateTo && createdDate > adv.dateTo) {
        return false;
      }
    }

    return true;
  });

  const statusTab = params.statusTab ?? 'ALL';
  const filteredByStatus = matched.filter((doc) => {
    if (statusTab === 'DRAFT') return doc.status === EpcDisposalStatus.DRAFT;
    if (statusTab === 'COMPLETED')
      return doc.status === EpcDisposalStatus.COMPLETED;
    if (statusTab === 'CANCELLED')
      return doc.status === EpcDisposalStatus.CANCELLED;
    return true;
  });

  const sortBy = adv?.sortBy ?? 'CREATED_DESC';
  return filteredByStatus.sort((a, b) => {
    if (sortBy === 'CODE_ASC') {
      return a.documentCode.localeCompare(b.documentCode, 'vi');
    }
    const timeDiff =
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    if (sortBy === 'CREATED_ASC') {
      if (timeDiff !== 0) return -timeDiff;
      return a.documentCode.localeCompare(b.documentCode);
    }
    if (timeDiff !== 0) return timeDiff;
    return b.documentCode.localeCompare(a.documentCode);
  });
}

export function filterDisposalDocumentsWithCounts(
  allDocs: DocumentReference[],
  params: {
    activeWarehouseId: string;
    searchQuery: string;
    statusTab: DisposalListStatusTab;
    filters?: DisposalListAdvancedFilters;
  }
): FilteredDisposalListResult {
  const allMatched = filterDisposalDocuments(allDocs, {
    activeWarehouseId: params.activeWarehouseId,
    searchQuery: params.searchQuery,
    statusTab: 'ALL',
    filters: params.filters,
  });
  let draftCount = 0;
  let completedCount = 0;
  let cancelledCount = 0;
  for (const doc of allMatched) {
    if (doc.status === EpcDisposalStatus.DRAFT) draftCount += 1;
    else if (doc.status === EpcDisposalStatus.COMPLETED) completedCount += 1;
    else if (doc.status === EpcDisposalStatus.CANCELLED) cancelledCount += 1;
  }
  const items =
    params.statusTab === 'ALL'
      ? allMatched
      : allMatched.filter((doc) => {
          if (params.statusTab === 'DRAFT')
            return doc.status === EpcDisposalStatus.DRAFT;
          if (params.statusTab === 'COMPLETED')
            return doc.status === EpcDisposalStatus.COMPLETED;
          if (params.statusTab === 'CANCELLED')
            return doc.status === EpcDisposalStatus.CANCELLED;
          return true;
        });

  return {
    items,
    allCount: allMatched.length,
    draftCount,
    completedCount,
    cancelledCount,
    activeFilterCount: countActiveDisposalFilters(params.filters),
  };
}

/**
 * Groups accepted EPC lines of a disposal document by canonical SKU across all originating warehouses
 * (Section XXIII & XXXVI).
 * - For COMPLETED documents: uses frozen historical evidence without live invalidation flags.
 * - For DRAFT documents: attaches live revalidation warnings if any EPC changed state or became invalid.
 */
export function groupDisposalLinesBySku(
  doc: EpcDisposalDocument,
  revalidation?: DisposalDraftRevalidationSummary
): DisposalSkuGroup[] {
  const revalByEpcId = new Map(
    (revalidation?.items ?? []).map((item) => [item.epcId, item])
  );
  const evidenceByEpcId = new Map(
    doc.finalDisposalEvidence.map((ev) => [ev.epcId, ev])
  );

  const groupMap = new Map<string, DisposalSkuGroup>();

  const sourceLines =
    doc.status === EpcDisposalStatus.CANCELLED &&
    doc.cancellationSnapshot?.frozenData?.acceptedEpcLines
      ? doc.cancellationSnapshot.frozenData.acceptedEpcLines
      : doc.acceptedEpcLines;

  for (const line of sourceLines) {
    const existing = groupMap.get(line.skuId);
    const ev = evidenceByEpcId.get(line.epcId);

    if (existing) {
      existing.lines.push(line);
      if (ev) existing.evidenceLines.push(ev);
      existing.epcCount = existing.lines.length;
    } else {
      groupMap.set(line.skuId, {
        skuId: line.skuId,
        skuCode: line.skuCode,
        productName: line.productName,
        lines: [line],
        evidenceLines: ev ? [ev] : [],
        epcCount: 1,
        hasBlockingInvalid: false,
        hasMaterialChange: false,
        warningSummary: null,
      });
    }
  }

  const groups = Array.from(groupMap.values());

  if (doc.status === EpcDisposalStatus.DRAFT && revalidation) {
    for (const group of groups) {
      let invalidCount = 0;
      let changedCount = 0;
      for (const line of group.lines) {
        const rev = revalByEpcId.get(line.epcId);
        if (!rev) continue;
        if (!rev.isStillValid) invalidCount += 1;
        else if (rev.hasMaterialChange) changedCount += 1;
      }
      group.hasBlockingInvalid = invalidCount > 0;
      group.hasMaterialChange = changedCount > 0;
      if (invalidCount > 0) {
        group.warningSummary = `${invalidCount} EPC không còn hợp lệ — cần mở chi tiết để xóa`;
      } else if (changedCount > 0) {
        group.warningSummary = `${changedCount} EPC thay đổi trạng thái/vị trí sau khi ghi nhận`;
      }
    }
  }

  groups.sort((a, b) => a.skuCode.localeCompare(b.skuCode));
  return groups;
}

export const UNKNOWN_INVALID_SKU_KEY = '__UNKNOWN_SKU__';

export interface DisposalInvalidSkuGroup {
  skuKey: string;
  skuId: string | null;
  skuCode: string;
  productName: string;
  isUnidentifiedSku: boolean;
  epcCount: number;
  items: DisposalScannedEpc[];
  distinctReasons: string[];
  primaryReasonSummary: string;
}

/**
 * Groups rejected/invalid scanned EPCs by SKU for the "Không hợp lệ" tab
 * on DisposalDocumentDetailScreen. EPCs without a resolved SKU (e.g. supplier batch
 * tags or unknown EPCs) are grouped into the canonical unidentified-SKU bucket.
 */
export function groupRejectedDisposalEpcsBySku(
  rejectedEpcs: readonly DisposalScannedEpc[]
): DisposalInvalidSkuGroup[] {
  const map = new Map<string, DisposalInvalidSkuGroup>();

  for (const item of rejectedEpcs) {
    const skuKey = item.skuId ?? UNKNOWN_INVALID_SKU_KEY;
    const isUnidentified = !item.skuId;
    const existing = map.get(skuKey);
    const reasonText = (item.validationReason ?? 'EPC không hợp lệ').trim();

    if (existing) {
      existing.items.push(item);
      existing.epcCount = existing.items.length;
      if (reasonText && !existing.distinctReasons.includes(reasonText)) {
        existing.distinctReasons.push(reasonText);
      }
    } else {
      map.set(skuKey, {
        skuKey,
        skuId: item.skuId,
        skuCode: item.skuCode ?? 'SKU chưa xác định',
        productName:
          item.productName ??
          'Tem lô NCC / EPC chưa gắn sản phẩm trong hệ thống',
        isUnidentifiedSku: isUnidentified,
        epcCount: 1,
        items: [item],
        distinctReasons: reasonText ? [reasonText] : [],
        primaryReasonSummary: reasonText,
      });
    }
  }

  const groups = Array.from(map.values());
  for (const g of groups) {
    if (g.distinctReasons.length <= 1) {
      g.primaryReasonSummary = g.distinctReasons[0] ?? 'EPC không hợp lệ';
    } else {
      g.primaryReasonSummary = `${g.distinctReasons[0]} (+${g.distinctReasons.length - 1} lý do khác)`;
    }
  }

  groups.sort((a, b) => {
    if (a.isUnidentifiedSku !== b.isUnidentifiedSku) {
      return a.isUnidentifiedSku ? 1 : -1;
    }
    return a.skuCode.localeCompare(b.skuCode, 'vi');
  });

  return groups;
}

export function getDocumentUniqueEpcCount(doc: EpcDisposalDocument): number {
  if (
    doc.status === EpcDisposalStatus.COMPLETED &&
    doc.finalDisposalEvidence.length > 0
  ) {
    return doc.finalDisposalEvidence.length;
  }
  if (
    doc.status === EpcDisposalStatus.CANCELLED &&
    doc.cancellationSnapshot?.frozenData?.acceptedEpcLines
  ) {
    return doc.cancellationSnapshot.frozenData.acceptedEpcLines.length;
  }
  return doc.acceptedEpcLines.length;
}
