/**
 * Phase 05A — P7: M4-F3 Tạo phiếu Xuất hủy EPC (Mobile)
 * Selectors, Formatting, SKU Grouping & List Search (Sections XIV, XXIII, XXXVI)
 */

import {
  DisposalDraftRevalidationSummary,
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

export interface FilteredDisposalListResult {
  items: EpcDisposalDocument[];
  allCount: number;
  draftCount: number;
  completedCount: number;
  cancelledCount: number;
}

/**
 * Extracts and filters P7 disposal documents strictly scoped to creating warehouse
 * and searchable by actual documentCode (Section XIV + Phase 07 R2.5 status tab).
 */
export function filterDisposalDocuments(
  allDocs: DocumentReference[],
  params: {
    activeWarehouseId: string;
    searchQuery: string;
    statusTab?: DisposalListStatusTab;
  }
): EpcDisposalDocument[] {
  const scoped = allDocs
    .filter(isEpcDisposalDocument)
    .filter((doc) => doc.warehouseId === params.activeWarehouseId);

  const normalizedQuery = normalizeVietnameseSearchText(params.searchQuery);
  const matched = normalizedQuery
    ? scoped.filter((doc) =>
        normalizeVietnameseSearchText(doc.documentCode).includes(normalizedQuery)
      )
    : scoped;

  const statusTab = params.statusTab ?? 'ALL';
  const filteredByStatus = matched.filter((doc) => {
    if (statusTab === 'DRAFT') return doc.status === EpcDisposalStatus.DRAFT;
    if (statusTab === 'COMPLETED')
      return doc.status === EpcDisposalStatus.COMPLETED;
    if (statusTab === 'CANCELLED')
      return doc.status === EpcDisposalStatus.CANCELLED;
    return true;
  });

  return filteredByStatus.sort((a, b) => {
    const timeDiff =
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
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
  }
): FilteredDisposalListResult {
  const allMatched = filterDisposalDocuments(allDocs, {
    activeWarehouseId: params.activeWarehouseId,
    searchQuery: params.searchQuery,
    statusTab: 'ALL',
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
