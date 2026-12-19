import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeSelectAllState,
  SelectAllCheckboxState,
  toggleSelectAllVisibleIds,
  toggleSingleEpcSelection,
} from './epcListUtils';

/**
 * PHASE 08 — REFINEMENT #16
 * Cross-Module Bulk Removal of Invalid EPCs at SKU Level.
 *
 * Core Business Contract (Option B — NEVER Option A):
 * Selecting SKU card(s) in tab "Không hợp lệ" removes ONLY the invalid scan-result EPCs
 * inside the selected SKU group(s). Valid EPCs of those SKUs, Expected SKU Snapshots,
 * SKU Master, EPC Master, Inventory, Lifecycle, and Historical Transactions are 100% preserved.
 */
export interface InvalidSkuGroupDescriptor<T> {
  /** Stable group key (e.g. skuKey or packingListLineId) */
  getGroupId: (group: T) => string;
  /**
   * True when the group is an unmapped / unknown EPC bucket ("Không xác định" / "SKU chưa xác định")
   * rather than a resolved SKU Master record. Prevents miscounting unknown groups as real SKUs.
   */
  isUnknownGroup: (group: T) => boolean;
  /** Number of unresolved invalid EPCs currently in this group */
  getInvalidEpcCount: (group: T) => number;
  /**
   * Number of valid EPCs recorded for this SKU across the current working transaction
   * that will be retained untouched after invalid EPCs are removed.
   */
  getRetainedValidEpcCount: (group: T) => number;
  /** Exact invalid EPC codes (or observation IDs in P10) to remove for this group */
  getTargetInvalidIds: (group: T) => readonly string[];
  /**
   * True when this SKU belongs to the transaction's Expected SKU Snapshot / Handoff / Packing List /
   * Destination Unscanned SKU list (so even with 0 valid EPCs, the SKU line itself is preserved in Chưa quét).
   */
  isPreservedExpectedGroup?: (group: T) => boolean;
}

export interface InvalidSkuBulkRemovalImpact {
  selectedGroupIds: string[];
  selectedGroupCount: number;
  selectedRealSkuCount: number;
  selectedUnknownGroupCount: number;
  invalidEpcToDeleteCount: number;
  retainedValidEpcCount: number;
  /**
   * Number of selected groups that will have 0 recorded scan-result EPCs remaining
   * after removing all of their invalid EPCs (retainedValidEpcCount === 0).
   */
  emptiedScanResultGroupCount: number;
  /** Subset of emptied groups that were purely scan-created and disappear from scan results */
  disappearedScanOnlyGroupCount: number;
  /** Subset of emptied groups that belong to an Expected Snapshot and return to tab "Chưa quét" */
  returnedToUnscannedGroupCount: number;
  /** Deduplicated target invalid EPC codes / observation IDs to remove */
  targetInvalidIds: string[];
}

export function computeInvalidSkuBulkRemovalImpact<T>(
  allInvalidGroups: readonly T[],
  selectedGroupIds: ReadonlySet<string>,
  descriptor: InvalidSkuGroupDescriptor<T>
): InvalidSkuBulkRemovalImpact {
  const matchedIds: string[] = [];
  let selectedRealSkuCount = 0;
  let selectedUnknownGroupCount = 0;
  let invalidEpcToDeleteCount = 0;
  let retainedValidEpcCount = 0;
  let emptiedScanResultGroupCount = 0;
  let disappearedScanOnlyGroupCount = 0;
  let returnedToUnscannedGroupCount = 0;
  const targetIdSet = new Set<string>();
  const targetInvalidIds: string[] = [];

  for (const group of allInvalidGroups) {
    const groupId = descriptor.getGroupId(group);
    if (!selectedGroupIds.has(groupId)) continue;

    const invalidCount = Math.max(0, descriptor.getInvalidEpcCount(group));
    if (invalidCount === 0) continue;

    matchedIds.push(groupId);
    if (descriptor.isUnknownGroup(group)) {
      selectedUnknownGroupCount += 1;
    } else {
      selectedRealSkuCount += 1;
    }

    const validCount = Math.max(0, descriptor.getRetainedValidEpcCount(group));
    invalidEpcToDeleteCount += invalidCount;
    retainedValidEpcCount += validCount;

    if (validCount === 0) {
      emptiedScanResultGroupCount += 1;
      const isExpected = descriptor.isPreservedExpectedGroup?.(group) ?? false;
      if (isExpected) {
        returnedToUnscannedGroupCount += 1;
      } else {
        disappearedScanOnlyGroupCount += 1;
      }
    }

    for (const rawId of descriptor.getTargetInvalidIds(group)) {
      const normalized = rawId.trim();
      if (!normalized || targetIdSet.has(normalized)) continue;
      targetIdSet.add(normalized);
      targetInvalidIds.push(normalized);
    }
  }

  return {
    selectedGroupIds: matchedIds,
    selectedGroupCount: matchedIds.length,
    selectedRealSkuCount,
    selectedUnknownGroupCount,
    invalidEpcToDeleteCount,
    retainedValidEpcCount,
    emptiedScanResultGroupCount,
    disappearedScanOnlyGroupCount,
    returnedToUnscannedGroupCount,
    targetInvalidIds,
  };
}

export function formatInvalidSkuSelectionCaption(
  impact: InvalidSkuBulkRemovalImpact
): string {
  if (impact.selectedGroupCount === 0) {
    return 'Đã chọn: 0 SKU';
  }
  if (
    impact.selectedRealSkuCount > 0 &&
    impact.selectedUnknownGroupCount === 0
  ) {
    return `Đã chọn: ${impact.selectedRealSkuCount} SKU · ${impact.invalidEpcToDeleteCount} EPC không hợp lệ`;
  }
  if (
    impact.selectedRealSkuCount === 0 &&
    impact.selectedUnknownGroupCount > 0
  ) {
    return `Đã chọn: ${impact.selectedUnknownGroupCount} nhóm không xác định · ${impact.invalidEpcToDeleteCount} EPC không hợp lệ`;
  }
  return `Đã chọn: ${impact.selectedRealSkuCount} SKU + ${impact.selectedUnknownGroupCount} nhóm không xác định · ${impact.invalidEpcToDeleteCount} EPC không hợp lệ`;
}

export function formatInvalidSkuModalSelectedGroupsLine(
  impact: InvalidSkuBulkRemovalImpact
): string {
  if (
    impact.selectedRealSkuCount > 0 &&
    impact.selectedUnknownGroupCount === 0
  ) {
    return `${impact.selectedRealSkuCount} SKU`;
  }
  if (
    impact.selectedRealSkuCount === 0 &&
    impact.selectedUnknownGroupCount > 0
  ) {
    return `${impact.selectedUnknownGroupCount} nhóm không xác định (chưa gắn SKU)`;
  }
  return `${impact.selectedRealSkuCount} SKU và ${impact.selectedUnknownGroupCount} nhóm không xác định`;
}

export function formatInvalidSkuRemovalSuccessToast(
  removedInvalidCount: number,
  retainedValidCount: number
): string {
  if (retainedValidCount > 0) {
    return `Đã xóa ${removedInvalidCount} EPC không hợp lệ. ${retainedValidCount} EPC hợp lệ được giữ nguyên.`;
  }
  return `Đã xóa ${removedInvalidCount} EPC không hợp lệ.`;
}

/**
 * Canonical cross-module rule for selecting the default scan-result tab when opening
 * or recording a scan session:
 * - If any invalid EPC / SKU exists -> 'INVALID' ("Không hợp lệ")
 * - Else if any valid EPC / SKU exists -> 'VALID' ("Hợp lệ", even when partially scanned)
 * - Else -> 'UNSCANNED' ("Chưa quét")
 */
export function resolveInitialScanResultTab(params: {
  invalidCount: number;
  validCount: number;
}): 'INVALID' | 'VALID' | 'UNSCANNED' {
  if (params.invalidCount > 0) {
    return 'INVALID';
  }
  if (params.validCount > 0) {
    return 'VALID';
  }
  return 'UNSCANNED';
}

/**
 * Canonical cross-module rule after removing invalid EPCs (from either SKU List View
 * or SKU Detail View):
 * Once all invalid EPCs have been removed (previousInvalidCount > 0 && remainingInvalidCount === 0),
 * the active tab MUST transition to 'VALID' ("Hợp lệ") — NEVER jumping back to 'UNSCANNED' ("Chưa quét").
 */
export function resolvePostInvalidRemovalTab<TTab extends string>(params: {
  currentTab: TTab;
  previousInvalidCount: number;
  remainingInvalidCount: number;
  invalidTabKey?: TTab;
  validTabKey?: TTab;
}): TTab {
  const invalidKey = (params.invalidTabKey ?? 'INVALID') as TTab;
  const validKey = (params.validTabKey ?? 'VALID') as TTab;
  if (
    params.previousInvalidCount > 0 &&
    params.remainingInvalidCount === 0 &&
    params.currentTab === invalidKey
  ) {
    return validKey;
  }
  return params.currentTab;
}

export interface UseInvalidSkuBulkSelectionParams<T> {
  allInvalidGroups: readonly T[];
  visibleInvalidGroups: readonly T[];
  descriptor: InvalidSkuGroupDescriptor<T>;
  /**
   * Scope key incorporating documentId + activeTab + searchQuery + sortKey + filters.
   * Resets selection whenever scope/search/filter changes so out-of-filter items are
   * never unexpectedly included in a bulk removal operation (Section 4.3 & AC-13).
   */
  resetKey: string;
}

export interface UseInvalidSkuBulkSelectionResult {
  selectedGroupIds: ReadonlySet<string>;
  visibleGroupIds: string[];
  selectAllState: SelectAllCheckboxState;
  impact: InvalidSkuBulkRemovalImpact;
  dialogOpen: boolean;
  isSubmitting: boolean;
  isSelected: (groupId: string) => boolean;
  toggleGroup: (groupId: string) => void;
  toggleSelectAllVisible: () => void;
  clearSelection: () => void;
  requestOpenDialog: () => void;
  closeDialog: () => void;
  confirmRemoval: (
    onExecute: (impact: InvalidSkuBulkRemovalImpact) => void | Promise<void>
  ) => Promise<void>;
}

export function useInvalidSkuBulkSelection<T>({
  allInvalidGroups,
  visibleInvalidGroups,
  descriptor,
  resetKey,
}: UseInvalidSkuBulkSelectionParams<T>): UseInvalidSkuBulkSelectionResult {
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(
    () => new Set()
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingLockRef = useRef(false);

  // Reset selection & close confirmation dialog whenever search/filter/tab/document scope changes
  useEffect(() => {
    setSelectedGroupIds((prev) => (prev.size === 0 ? prev : new Set()));
    setDialogOpen(false);
    submittingLockRef.current = false;
    setIsSubmitting(false);
  }, [resetKey]);

  // Prune any stale group IDs that no longer exist in allInvalidGroups
  useEffect(() => {
    const liveIds = new Set(
      allInvalidGroups
        .filter((g) => descriptor.getInvalidEpcCount(g) > 0)
        .map((g) => descriptor.getGroupId(g))
    );
    setSelectedGroupIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (liveIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [allInvalidGroups, descriptor]);

  const visibleGroupIds = useMemo(
    () => visibleInvalidGroups.map((g) => descriptor.getGroupId(g)),
    [visibleInvalidGroups, descriptor]
  );

  const selectAllState = useMemo(
    () => computeSelectAllState(visibleGroupIds, selectedGroupIds),
    [visibleGroupIds, selectedGroupIds]
  );

  const impact = useMemo(
    () =>
      computeInvalidSkuBulkRemovalImpact(
        allInvalidGroups,
        selectedGroupIds,
        descriptor
      ),
    [allInvalidGroups, selectedGroupIds, descriptor]
  );

  useEffect(() => {
    if (dialogOpen && impact.invalidEpcToDeleteCount === 0) {
      setDialogOpen(false);
    }
  }, [dialogOpen, impact.invalidEpcToDeleteCount]);

  const isSelected = useCallback(
    (groupId: string) => selectedGroupIds.has(groupId),
    [selectedGroupIds]
  );

  const toggleGroup = useCallback((groupId: string) => {
    setSelectedGroupIds((prev) => toggleSingleEpcSelection(groupId, prev));
  }, []);

  const toggleSelectAllVisible = useCallback(() => {
    setSelectedGroupIds((prev) =>
      toggleSelectAllVisibleIds(visibleGroupIds, prev)
    );
  }, [visibleGroupIds]);

  const clearSelection = useCallback(() => {
    setSelectedGroupIds(new Set());
  }, []);

  const requestOpenDialog = useCallback(() => {
    if (submittingLockRef.current || impact.invalidEpcToDeleteCount === 0) {
      return;
    }
    setDialogOpen(true);
  }, [impact.invalidEpcToDeleteCount]);

  const closeDialog = useCallback(() => {
    if (submittingLockRef.current) return;
    setDialogOpen(false);
  }, []);

  const confirmRemoval = useCallback(
    async (
      onExecute: (
        currentImpact: InvalidSkuBulkRemovalImpact
      ) => void | Promise<void>
    ) => {
      if (submittingLockRef.current || impact.invalidEpcToDeleteCount === 0) {
        return;
      }
      submittingLockRef.current = true;
      setIsSubmitting(true);
      try {
        await onExecute(impact);
        setDialogOpen(false);
        setSelectedGroupIds(new Set());
      } finally {
        submittingLockRef.current = false;
        setIsSubmitting(false);
      }
    },
    [impact]
  );

  return {
    selectedGroupIds,
    visibleGroupIds,
    selectAllState,
    impact,
    dialogOpen,
    isSubmitting,
    isSelected,
    toggleGroup,
    toggleSelectAllVisible,
    clearSelection,
    requestOpenDialog,
    closeDialog,
    confirmRemoval,
  };
}
