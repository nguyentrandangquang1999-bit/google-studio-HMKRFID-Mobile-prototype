/**
 * Phase 07 R2.2 & R2.4 — Global EPC List UX Utilities
 * Source Authorities:
 * - HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 (R2.2)
 * - HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0 (R2.2)
 * - HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0 (R2.4)
 * - HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0 (R2.4)
 *
 * Pure, side-effect-free helpers for:
 * - Sequence Number formatting (#01..#99, #100..), preserving original index during search
 * - Case-insensitive trimmed substring (PARTIAL) & exact canonical (EXACT) EPC search filtering
 * - Strict read-only EPC_LIST_SEARCH QR payload validation & extraction
 * - Cross-tab EPC lookup hint without auto-switching tabs
 * - 3-state Search-Scoped Checkbox selection (UNCHECKED / INDETERMINATE / CHECKED)
 * - Raw EPC clipboard copy (never copies sequence numbers, statuses, SKUs, or error reasons)
 * - Canonical EPC Result Tab labels (Chưa quét / Hợp lệ / Không hợp lệ)
 */

import { computeCanonicalSelectionSignature } from '../../domain/models/documentCancellation';

export const buildBulkSelectionSignature = computeCanonicalSelectionSignature;

export const HUMAN_BA_UX_AUTHORITY = {
  GLOBAL_EPC_LIST: 'HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0',
  P3_DESTINATION_RESULT_TABS: 'HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0',
  GLOBAL_FLOATING_ACTION_MENU: 'HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0',
  QR_ASSISTED_EPC_SEARCH: 'HUMAN_BA_QR_ASSISTED_EPC_SEARCH_V1.0',
  VALID_EPC_BULK_REMOVAL: 'HUMAN_BA_VALID_EPC_BULK_REMOVAL_V1.0',
  DRAFT_DOCUMENT_CANCELLATION: 'HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0',
  R26_CANCELLATION_INTEGRITY: 'HUMAN_BA_R26_CANCELLATION_INTEGRITY_V1.0',
  P2_NON_RFID_DRAFT: 'HUMAN_BA_P2_NON_RFID_DRAFT_V1.0',
  GLOBAL_SORT_FILTER: 'HUMAN_BA_GLOBAL_SORT_FILTER_V1.0',
  DRAFT_RECOVERY: 'HUMAN_BA_DRAFT_RECOVERY_V1.0',
  GLOBAL_RAW_SCANNING_UI: 'HUMAN_BA_GLOBAL_RAW_SCANNING_UI_V1.0',
  SCANNER_SINGLE_BULK_REMOVAL: 'HUMAN_BA_SCANNER_SINGLE_BULK_REMOVAL_V1.0',
  GLOBAL_SCANNING_UI_MICRO_PATCH: 'HUMAN_BA_GLOBAL_SCANNING_UI_MICRO_PATCH_V1.0',
} as const;

export const CANONICAL_EPC_RESULT_TAB_LABELS = {
  UNSCANNED: 'Chưa quét',
  VALID: 'Hợp lệ',
  INVALID: 'Không hợp lệ',
} as const;

export const EPC_QR_SEARCH_INTENT = 'EPC_LIST_SEARCH' as const;

export const EPC_QR_INVALID_MESSAGE =
  'Mã QR không chứa EPC hợp lệ. Vui lòng quét lại.';

export type EpcSearchMatchMode = 'PARTIAL' | 'EXACT';

export type SelectAllCheckboxState = 'UNCHECKED' | 'INDETERMINATE' | 'CHECKED';

export interface IndexedEpcRow<T> {
  item: T;
  /** Original 1-based position in the unfiltered list (preserved while searching). */
  originalSequence: number;
  /** Presentation label: #01, #02, ..., #99, #100, #101 */
  sequenceLabel: string;
}

export interface EpcQrSearchParseResult {
  valid: boolean;
  intent: typeof EPC_QR_SEARCH_INTENT;
  rawPayload: string;
  epcCode: string | null;
  canonicalEpc: string | null;
  rejectedReason?:
    | 'EMPTY'
    | 'URL_PAYLOAD'
    | 'LOCATION_QR'
    | 'SKU_QR'
    | 'DOCUMENT_QR'
    | 'MALFORMED_EPC';
  errorMessage?: string;
}

export type SiblingTabEpcSource<TTabKey extends string = string> =
  | {
      key: TTabKey;
      label: string;
      epcCodes: readonly string[];
      tabId?: TTabKey;
      tabLabel?: string;
    }
  | {
      tabId: TTabKey;
      tabLabel: string;
      epcCodes: readonly string[];
      key?: TTabKey;
      label?: string;
    };

export interface SiblingTabEpcMatch<TTabKey extends string = string> {
  tabKey: TTabKey;
  tabId: TTabKey;
  tabLabel: string;
  matchCount: number;
}

/**
 * Formats a 1-based row index into canonical sequence badge format:
 * 1 -> "#01", 9 -> "#09", 10 -> "#10", 99 -> "#99", 100 -> "#100".
 */
export function formatEpcSequenceNumber(oneBasedIndex: number): string {
  const safe =
    Number.isFinite(oneBasedIndex) && oneBasedIndex >= 1
      ? Math.floor(oneBasedIndex)
      : 1;
  return safe < 10 ? `#0${safe}` : `#${safe}`;
}

/**
 * Normalizes an EPC search query (trims leading/trailing whitespace and lowercases).
 */
export function normalizeEpcSearchQuery(
  query: string | null | undefined
): string {
  return (query ?? '').trim().toLowerCase();
}

/**
 * Filters EPC rows by either:
 * - PARTIAL (default, manual text typing): case-insensitive trimmed substring match
 * - EXACT (QR-assisted search): exact canonical EPC identity match (EPC-001 does NOT match EPC-0010)
 *
 * Always preserves each row's original 1-based sequence number from the full list
 * and never deduplicates duplicate invalid observations.
 */
export function filterEpcRowsWithSequence<T>(
  items: readonly T[],
  getEpcCode: (item: T) => string,
  searchQuery: string,
  matchMode: EpcSearchMatchMode = 'PARTIAL'
): IndexedEpcRow<T>[] {
  const normalized = normalizeEpcSearchQuery(searchQuery);
  const result: IndexedEpcRow<T>[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const code = (getEpcCode(item) ?? '').trim().toLowerCase();
    const matched = !normalized
      ? true
      : matchMode === 'EXACT'
        ? code === normalized
        : code.includes(normalized);
    if (matched) {
      const originalSequence = i + 1;
      result.push({
        item,
        originalSequence,
        sequenceLabel: formatEpcSequenceNumber(originalSequence),
      });
    }
  }
  return result;
}

/**
 * Strict read-only QR payload parser & validator for EPC_LIST_SEARCH intent.
 * - Never triggers RFID scans, mutations, auto-fix, or external URL opens.
 * - Rejects empty payloads, URLs, Location QRs, SKU QRs, Document QRs, and malformed strings.
 * - Returns the exact canonical raw EPC code (trimmed uppercase) when valid.
 */
export function parseAndValidateEpcQrSearchPayload(
  rawPayload: string | null | undefined
): EpcQrSearchParseResult {
  const raw = rawPayload ?? '';
  const trimmed = raw.trim();

  if (!trimmed) {
    return {
      valid: false,
      intent: EPC_QR_SEARCH_INTENT,
      rawPayload: raw,
      epcCode: null,
      canonicalEpc: null,
      rejectedReason: 'EMPTY',
      errorMessage: EPC_QR_INVALID_MESSAGE,
    };
  }

  // Reject URLs immediately (never open external links)
  if (
    /^https?:\/\//i.test(trimmed) ||
    /^www\./i.test(trimmed) ||
    /^[a-z]+:\/\//i.test(trimmed) ||
    /^mailto:/i.test(trimmed)
  ) {
    return {
      valid: false,
      intent: EPC_QR_SEARCH_INTENT,
      rawPayload: raw,
      epcCode: null,
      canonicalEpc: null,
      rejectedReason: 'URL_PAYLOAD',
      errorMessage: EPC_QR_INVALID_MESSAGE,
    };
  }

  // Support structured JSON payload ONLY if it explicitly carries an epc/epcCode field
  let candidate = trimmed;
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const epcField =
        typeof parsed.epcCode === 'string'
          ? parsed.epcCode
          : typeof parsed.epc === 'string'
            ? parsed.epc
            : null;
      if (!epcField) {
        const isLocJson =
          typeof parsed.locationId === 'string' ||
          typeof parsed.locationCode === 'string';
        const isSkuJson =
          typeof parsed.skuId === 'string' || typeof parsed.skuCode === 'string';
        return {
          valid: false,
          intent: EPC_QR_SEARCH_INTENT,
          rawPayload: raw,
          epcCode: null,
          canonicalEpc: null,
          rejectedReason: isLocJson
            ? 'LOCATION_QR'
            : isSkuJson
              ? 'SKU_QR'
              : 'MALFORMED_EPC',
          errorMessage: EPC_QR_INVALID_MESSAGE,
        };
      }
      candidate = epcField.trim();
    } catch {
      return {
        valid: false,
        intent: EPC_QR_SEARCH_INTENT,
        rawPayload: raw,
        epcCode: null,
        canonicalEpc: null,
        rejectedReason: 'MALFORMED_EPC',
        errorMessage: EPC_QR_INVALID_MESSAGE,
      };
    }
  } else if (/^EPC:/i.test(trimmed)) {
    candidate = trimmed.slice(4).trim();
  }

  const upper = candidate.toUpperCase();

  // Reject Location QRs
  if (
    upper.startsWith('QR-LOC-') ||
    upper.startsWith('LOC-') ||
    upper.startsWith('LOCATION:') ||
    upper.startsWith('BIN-') ||
    upper.startsWith('WH-')
  ) {
    return {
      valid: false,
      intent: EPC_QR_SEARCH_INTENT,
      rawPayload: raw,
      epcCode: null,
      canonicalEpc: null,
      rejectedReason: 'LOCATION_QR',
      errorMessage: EPC_QR_INVALID_MESSAGE,
    };
  }

  // Reject SKU-only QRs
  if (
    upper.startsWith('SKU-') ||
    upper.startsWith('QR-SKU-') ||
    upper.startsWith('SKU:')
  ) {
    return {
      valid: false,
      intent: EPC_QR_SEARCH_INTENT,
      rawPayload: raw,
      epcCode: null,
      canonicalEpc: null,
      rejectedReason: 'SKU_QR',
      errorMessage: EPC_QR_INVALID_MESSAGE,
    };
  }

  // Reject Document QRs
  if (
    upper.startsWith('PL-') ||
    upper.startsWith('PN-') ||
    upper.startsWith('PKK-') ||
    upper.startsWith('KK-') ||
    upper.startsWith('PXH-') ||
    upper.startsWith('LOT-') ||
    upper.startsWith('CK-') ||
    upper.startsWith('BATCH-') ||
    upper.startsWith('XH-')
  ) {
    return {
      valid: false,
      intent: EPC_QR_SEARCH_INTENT,
      rawPayload: raw,
      epcCode: null,
      canonicalEpc: null,
      rejectedReason: 'DOCUMENT_QR',
      errorMessage: EPC_QR_INVALID_MESSAGE,
    };
  }

  // Must match canonical EPC token syntax (no whitespace, no illegal symbols, min length 4)
  // Valid HMK EPC formats include: EPC-..., EPC7966..., E280..., 3034..., hex/alphanumeric EPC tags
  const hasInvalidChars =
    candidate.length < 4 ||
    candidate.length > 96 ||
    /\s/.test(candidate) ||
    /[^A-Za-z0-9._-]/.test(candidate) ||
    upper.startsWith('MALFORMED') ||
    upper.startsWith('INVALID_QR');

  const matchesRecognizedEpcShape =
    upper.startsWith('EPC-') ||
    upper.startsWith('EPC_') ||
    /^EPC[A-Z0-9_-]{4,}$/.test(upper) ||
    /^[0-9A-F]{12,32}$/.test(upper) ||
    /^[A-Z]{2,6}-[A-Z0-9-]{3,}$/.test(upper);

  if (hasInvalidChars || !matchesRecognizedEpcShape) {
    return {
      valid: false,
      intent: EPC_QR_SEARCH_INTENT,
      rawPayload: raw,
      epcCode: null,
      canonicalEpc: null,
      rejectedReason: 'MALFORMED_EPC',
      errorMessage: EPC_QR_INVALID_MESSAGE,
    };
  }

  return {
    valid: true,
    intent: EPC_QR_SEARCH_INTENT,
    rawPayload: raw,
    epcCode: upper,
    canonicalEpc: upper,
  };
}

/**
 * Checks sibling tabs of the same scoped SKU/document when the active tab yields 0 results.
 * Never auto-switches tabs; returns metadata so the UI can show a helpful manual switch hint.
 */
export function findSiblingTabEpcMatch<TTabKey extends string>(
  searchQuery: string,
  siblingTabs: readonly SiblingTabEpcSource<TTabKey>[],
  matchMode?: EpcSearchMatchMode
): SiblingTabEpcMatch<TTabKey> | null;
export function findSiblingTabEpcMatch<TTabKey extends string>(
  searchQuery: string,
  activeTabKey: TTabKey,
  siblingTabs: readonly SiblingTabEpcSource<TTabKey>[],
  matchMode?: EpcSearchMatchMode
): SiblingTabEpcMatch<TTabKey> | null;
export function findSiblingTabEpcMatch<TTabKey extends string>(
  searchQuery: string,
  activeTabOrSiblingTabs: TTabKey | readonly SiblingTabEpcSource<TTabKey>[],
  siblingTabsOrMatchMode?:
    | readonly SiblingTabEpcSource<TTabKey>[]
    | EpcSearchMatchMode,
  maybeMatchMode: EpcSearchMatchMode = 'EXACT'
): SiblingTabEpcMatch<TTabKey> | null {
  const normalized = normalizeEpcSearchQuery(searchQuery);
  if (!normalized) return null;

  let activeTabKey: TTabKey | null = null;
  let siblingTabs: readonly SiblingTabEpcSource<TTabKey>[];
  let matchMode: EpcSearchMatchMode;

  if (Array.isArray(activeTabOrSiblingTabs)) {
    siblingTabs = activeTabOrSiblingTabs;
    matchMode =
      siblingTabsOrMatchMode === 'PARTIAL' || siblingTabsOrMatchMode === 'EXACT'
        ? siblingTabsOrMatchMode
        : 'EXACT';
  } else {
    activeTabKey = activeTabOrSiblingTabs as TTabKey;
    siblingTabs = Array.isArray(siblingTabsOrMatchMode)
      ? siblingTabsOrMatchMode
      : [];
    matchMode = maybeMatchMode;
  }

  for (const tab of siblingTabs) {
    const resolvedKey = (tab.key ?? tab.tabId) as TTabKey;
    const resolvedLabel = tab.label ?? tab.tabLabel ?? String(resolvedKey);
    if (activeTabKey !== null && resolvedKey === activeTabKey) continue;
    let matchCount = 0;
    for (const rawCode of tab.epcCodes) {
      const code = (rawCode ?? '').trim().toLowerCase();
      if (matchMode === 'EXACT' ? code === normalized : code.includes(normalized)) {
        matchCount += 1;
      }
    }
    if (matchCount > 0) {
      return {
        tabKey: resolvedKey,
        tabId: resolvedKey,
        tabLabel: resolvedLabel,
        matchCount,
      };
    }
  }
  return null;
}

/**
 * Computes the 3-state Select All checkbox state strictly scoped to currently visible IDs.
 */
export function computeSelectAllState(
  visibleIds: readonly string[],
  selectedIds: ReadonlySet<string>
): SelectAllCheckboxState {
  if (visibleIds.length === 0) {
    return 'UNCHECKED';
  }
  let matchedCount = 0;
  for (const id of visibleIds) {
    if (selectedIds.has(id)) {
      matchedCount += 1;
    }
  }
  if (matchedCount === 0) return 'UNCHECKED';
  if (matchedCount === visibleIds.length) return 'CHECKED';
  return 'INDETERMINATE';
}

/**
 * Toggles Select All strictly over `visibleIds`.
 * Never selects hidden items filtered out by an active search query.
 */
export function toggleSelectAllVisibleIds(
  visibleIds: readonly string[],
  selectedIds: ReadonlySet<string>
): Set<string> {
  const state = computeSelectAllState(visibleIds, selectedIds);
  if (state === 'CHECKED') {
    const next = new Set(selectedIds);
    for (const id of visibleIds) {
      next.delete(id);
    }
    return next;
  }
  // Select ONLY currently visible IDs (clear any stale/hidden selection for safety)
  return new Set(visibleIds);
}

/**
 * Toggles selection of a single invalid observation ID.
 */
export function toggleSingleEpcSelection(
  targetId: string,
  selectedIds: ReadonlySet<string>
): Set<string> {
  const next = new Set(selectedIds);
  if (next.has(targetId)) {
    next.delete(targetId);
  } else {
    next.add(targetId);
  }
  return next;
}

/**
 * Counts how many IDs from `visibleIds` are currently selected.
 */
export function countSelectedVisibleIds(
  visibleIds: readonly string[],
  selectedIds: ReadonlySet<string>
): number {
  let count = 0;
  for (const id of visibleIds) {
    if (selectedIds.has(id)) count += 1;
  }
  return count;
}

/**
 * Extracts strictly the raw EPC code without sequence numbers, whitespace, SKU, or reason.
 */
export function extractRawEpcForClipboard(rawEpcCode: string): string {
  return (rawEpcCode ?? '').trim();
}

export interface CopyEpcResult {
  success: boolean;
  copiedText: string;
  message: string;
}

/**
 * Copies strictly the raw EPC code to the system clipboard.
 * Returns honest failure when clipboard API is unavailable or denied (never fakes success).
 */
export async function copyRawEpcToClipboard(
  rawEpcCode: string,
  customWriter?: (text: string) => Promise<void>
): Promise<CopyEpcResult> {
  const cleanCode = extractRawEpcForClipboard(rawEpcCode);
  if (!cleanCode) {
    return {
      success: false,
      copiedText: '',
      message: 'Không có mã EPC hợp lệ để sao chép.',
    };
  }

  try {
    if (customWriter) {
      await customWriter(cleanCode);
      return {
        success: true,
        copiedText: cleanCode,
        message: 'Đã sao chép mã EPC.',
      };
    }

    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(cleanCode);
      return {
        success: true,
        copiedText: cleanCode,
        message: 'Đã sao chép mã EPC.',
      };
    }

    // Safe fallback for iframe/non-secure contexts where document.execCommand('copy') works
    if (
      typeof document !== 'undefined' &&
      typeof document.execCommand === 'function' &&
      document.body
    ) {
      const textarea = document.createElement('textarea');
      textarea.value = cleanCode;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (copied) {
        return {
          success: true,
          copiedText: cleanCode,
          message: 'Đã sao chép mã EPC.',
        };
      }
    }

    return {
      success: false,
      copiedText: '',
      message: 'Trình duyệt không hỗ trợ hoặc đã chặn quyền sao chép Clipboard.',
    };
  } catch {
    return {
      success: false,
      copiedText: '',
      message: 'Không thể sao chép mã EPC vào Clipboard.',
    };
  }
}
