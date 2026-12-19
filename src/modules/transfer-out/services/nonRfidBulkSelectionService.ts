import { isSkuSelectableForNewDocument } from '../../../domain/models/parentProduct';
import {
  NonRfidTransferLine,
  TransferGoodsType,
  TransferWorkingDraft,
} from '../../../domain/models/transfer';
import {
  SharedDomainDataset,
  SKU,
  TrackingMode,
} from '../../../domain/models/types';
import { normalizeVietnameseSearchText } from '../../foundation/searchUtils';
import { validateNonRfidQuantity } from './transferOutboundService';
import { getAvailableStockForSku } from './transferSelectors';

export type BulkSkuPickerTab = 'ALL' | 'SELECTED';

/**
 * Canonical pending selection map keyed strictly by canonical `sku.id`.
 * Raw string values are stored verbatim so invalid user inputs are never silently
 * clamped or overwritten before the user corrects or deselects them.
 */
export type PendingBulkSkuQuantities = Record<string, string>;

export interface BulkNonRfidCatalogEntry {
  sku: SKU;
  /** Authoritative live physical available stock at source warehouse. */
  physicalAvailableStock: number;
  /** Quantity already present on the active Transfer Editor working draft. */
  existingQuantity: number;
  /** Remaining additional quantity selectable in this picker session without double-subtracting. */
  remainingSelectableStock: number;
  /** Whether the SKU is currently eligible to be selected for additional quantity. */
  selectable: boolean;
  /** Human-readable reason when `selectable === false`. */
  unavailableReason: string | null;
}

export interface BulkSkuItemValidation {
  skuId: string;
  skuCode: string;
  skuName: string;
  rawValue: string;
  valid: boolean;
  parsedQuantity: number | null;
  errorMessage: string | null;
  maxAllowed: number;
  existingQuantity: number;
  physicalAvailableStock: number;
}

export interface BulkSelectionSummary {
  selectedSkuCount: number;
  totalAdditionalQuantity: number;
  hasInvalidSelection: boolean;
  invalidItems: BulkSkuItemValidation[];
  validationBySkuId: Record<string, BulkSkuItemValidation>;
  canConfirm: boolean;
}

export interface ScopedSelectAllState {
  eligibleScopeCount: number;
  selectedInScopeCount: number;
  checked: boolean;
  indeterminate: boolean;
  disabled: boolean;
}

export interface BulkNonRfidBatchCommitItem {
  skuId: string;
  skuCode: string;
  skuName: string;
  additionalQuantity: number;
  previousQuantity: number;
  mergedQuantity: number;
  availableStock: number;
  unitValue: number;
}

export interface BulkNonRfidBatchValidationResult {
  valid: boolean;
  errorMessage?: string;
  errorsBySkuId: Record<string, string>;
  approvedItems: BulkNonRfidBatchCommitItem[];
  mergedLines: NonRfidTransferLine[];
  totalAddedSkuCount: number;
  totalAddedQuantity: number;
}

/**
 * Builds the authoritative Non-RFID picker catalog for P1 Bulk Selection.
 * Preserves existing P1 business rules:
 * - Only NON_RFID SKUs.
 * - Preserves ACTIVE and DISCONTINUED eligibility (`isSkuSelectableForNewDocument`);
 *   DEACTIVATED SKUs are never selectable.
 * - Uses authoritative `getAvailableStockForSku` (physical stock) minus existing working
 *   quantity ONCE (zero double subtraction).
 * - Includes SKUs already in the working draft even if remaining selectable stock is 0
 *   so operators can transparently see "Đã thêm: X SP" with disabled checkbox.
 */
export function buildBulkNonRfidCatalog(params: {
  dataset: SharedDomainDataset;
  sourceWarehouseId: string;
  existingLines: NonRfidTransferLine[];
  selectedQuantities?: PendingBulkSkuQuantities;
  searchQuery?: string;
}): BulkNonRfidCatalogEntry[] {
  const {
    dataset,
    sourceWarehouseId,
    existingLines,
    selectedQuantities = {},
    searchQuery = '',
  } = params;

  const existingQtyBySkuId = new Map<string, number>();
  for (const line of existingLines) {
    existingQtyBySkuId.set(
      line.skuId,
      (existingQtyBySkuId.get(line.skuId) ?? 0) + line.requestedQuantity
    );
  }

  const normalizedQuery = normalizeVietnameseSearchText(searchQuery);
  const entries: BulkNonRfidCatalogEntry[] = [];

  for (const sku of dataset.skus) {
    if (sku.trackingMode !== TrackingMode.NON_RFID) {
      continue;
    }

    const existingQuantity = existingQtyBySkuId.get(sku.id) ?? 0;
    const isCurrentlySelected = Object.prototype.hasOwnProperty.call(
      selectedQuantities,
      sku.id
    );
    const skuBusinessEligible = isSkuSelectableForNewDocument(sku);
    const physicalAvailableStock = getAvailableStockForSku(
      dataset,
      sourceWarehouseId,
      sku.id
    );

    // Existing list scope: selectable SKUs with physical stock > 0, plus any SKU already
    // present in the current working transfer or pending selection (e.g. if live stock changed)
    const inScope =
      (skuBusinessEligible && physicalAvailableStock > 0) ||
      existingQuantity > 0 ||
      isCurrentlySelected;

    if (!inScope) {
      continue;
    }

    if (normalizedQuery) {
      const codeMatch = normalizeVietnameseSearchText(sku.code).includes(
        normalizedQuery
      );
      const nameMatch = normalizeVietnameseSearchText(sku.name).includes(
        normalizedQuery
      );
      if (!codeMatch && !nameMatch) {
        continue;
      }
    }

    const remainingSelectableStock = Math.max(
      0,
      physicalAvailableStock - existingQuantity
    );

    let selectable = true;
    let unavailableReason: string | null = null;

    if (!skuBusinessEligible) {
      selectable = false;
      unavailableReason = 'SKU đã ngừng hoạt động';
    } else if (physicalAvailableStock <= 0) {
      selectable = false;
      unavailableReason = 'Hết tồn kho khả dụng';
    } else if (remainingSelectableStock <= 0) {
      selectable = false;
      unavailableReason = 'Đã chọn hết tồn kho khả dụng';
    }

    entries.push({
      sku,
      physicalAvailableStock,
      existingQuantity,
      remainingSelectableStock,
      selectable,
      unavailableReason,
    });
  }

  return entries;
}

/**
 * Toggles a single SKU in pending selection using canonical `skuId`.
 * - Selecting defaults quantity to "1".
 * - Deselecting removes the SKU and its pending quantity cleanly.
 * - Never touches other selected SKUs.
 */
export function togglePendingSkuSelection(
  current: PendingBulkSkuQuantities,
  entry: BulkNonRfidCatalogEntry
): PendingBulkSkuQuantities {
  const isSelected = Object.prototype.hasOwnProperty.call(current, entry.sku.id);
  if (isSelected) {
    const next = { ...current };
    delete next[entry.sku.id];
    return next;
  }
  if (!entry.selectable) {
    return current;
  }
  return {
    ...current,
    [entry.sku.id]: '1',
  };
}

/**
 * Updates raw quantity text for a single selected SKU without affecting any other SKU
 * and without silently clamping user input.
 */
export function updatePendingSkuRawQuantity(
  current: PendingBulkSkuQuantities,
  skuId: string,
  rawValue: string
): PendingBulkSkuQuantities {
  if (!Object.prototype.hasOwnProperty.call(current, skuId)) {
    return current;
  }
  return {
    ...current,
    [skuId]: rawValue,
  };
}

/**
 * Derives the visible list for the active tab ("ALL" or "SELECTED") from the
 * canonical catalog and canonical pending selection state (no duplicate store).
 */
export function filterCatalogForPickerTab(
  catalogEntries: BulkNonRfidCatalogEntry[],
  selectedQuantities: PendingBulkSkuQuantities,
  activeTab: BulkSkuPickerTab
): BulkNonRfidCatalogEntry[] {
  if (activeTab === 'ALL') {
    return catalogEntries;
  }
  return catalogEntries.filter((entry) =>
    Object.prototype.hasOwnProperty.call(selectedQuantities, entry.sku.id)
  );
}

/**
 * Computes tri-state Select All status strictly scoped to the currently visible
 * result entries.
 * - On ALL tab: scoped to visible `entry.selectable` items.
 * - On SELECTED tab: scoped to visible selected items so bulk deselect affects
 *   only the current search/filter result set.
 */
export function computeScopedSelectAllState(
  visibleEntries: BulkNonRfidCatalogEntry[],
  selectedQuantities: PendingBulkSkuQuantities,
  activeTab: BulkSkuPickerTab
): ScopedSelectAllState {
  const scopedEntries =
    activeTab === 'SELECTED'
      ? visibleEntries.filter((e) =>
          Object.prototype.hasOwnProperty.call(selectedQuantities, e.sku.id)
        )
      : visibleEntries.filter((e) => e.selectable);

  const eligibleScopeCount = scopedEntries.length;
  if (eligibleScopeCount === 0) {
    return {
      eligibleScopeCount: 0,
      selectedInScopeCount: 0,
      checked: false,
      indeterminate: false,
      disabled: true,
    };
  }

  let selectedInScopeCount = 0;
  for (const entry of scopedEntries) {
    if (Object.prototype.hasOwnProperty.call(selectedQuantities, entry.sku.id)) {
      selectedInScopeCount += 1;
    }
  }

  return {
    eligibleScopeCount,
    selectedInScopeCount,
    checked: selectedInScopeCount === eligibleScopeCount,
    indeterminate:
      selectedInScopeCount > 0 && selectedInScopeCount < eligibleScopeCount,
    disabled: false,
  };
}

/**
 * Applies scoped Select All / Deselect All strictly to the currently visible scope:
 * - When not all eligible items in scope are selected -> selects all eligible items
 *   in scope, defaulting newly selected items to "1" while PRESERVING existing
 *   quantities of already-selected SKUs and preserving all selections outside scope.
 * - When all eligible items in scope are already selected -> deselects ONLY items
 *   inside the current scope, preserving all selections outside the current scope.
 */
export function applyScopedSelectAllToggle(
  current: PendingBulkSkuQuantities,
  visibleEntries: BulkNonRfidCatalogEntry[],
  activeTab: BulkSkuPickerTab
): PendingBulkSkuQuantities {
  const state = computeScopedSelectAllState(
    visibleEntries,
    current,
    activeTab
  );
  if (state.disabled) {
    return current;
  }

  const scopedEntries =
    activeTab === 'SELECTED'
      ? visibleEntries.filter((e) =>
          Object.prototype.hasOwnProperty.call(current, e.sku.id)
        )
      : visibleEntries.filter((e) => e.selectable);

  const next: PendingBulkSkuQuantities = { ...current };

  if (state.checked) {
    // Deselect ONLY entries within the current visible scope
    for (const entry of scopedEntries) {
      delete next[entry.sku.id];
    }
    return next;
  }

  // Select all eligible entries within current visible scope; keep existing quantities
  for (const entry of scopedEntries) {
    if (!Object.prototype.hasOwnProperty.call(next, entry.sku.id)) {
      next[entry.sku.id] = '1';
    }
  }
  return next;
}

/**
 * Evaluates live validation and aggregate summary across ALL pending selected SKUs
 * (regardless of active tab or current search filter).
 */
export function evaluateBulkSelectionSummary(
  fullCatalogEntries: BulkNonRfidCatalogEntry[],
  selectedQuantities: PendingBulkSkuQuantities,
  liveCommitErrorsBySkuId: Record<string, string> = {}
): BulkSelectionSummary {
  const entryById = new Map<string, BulkNonRfidCatalogEntry>();
  for (const entry of fullCatalogEntries) {
    entryById.set(entry.sku.id, entry);
  }

  const selectedSkuIds = Object.keys(selectedQuantities);
  const validationBySkuId: Record<string, BulkSkuItemValidation> = {};
  const invalidItems: BulkSkuItemValidation[] = [];
  let totalAdditionalQuantity = 0;

  for (const skuId of selectedSkuIds) {
    const rawValue = selectedQuantities[skuId] ?? '';
    const entry = entryById.get(skuId);

    if (!entry) {
      const item: BulkSkuItemValidation = {
        skuId,
        skuCode: skuId,
        skuName: 'SKU không còn khả dụng',
        rawValue,
        valid: false,
        parsedQuantity: null,
        errorMessage: 'SKU không còn tồn tại hoặc không đủ điều kiện chuyển hàng.',
        maxAllowed: 0,
        existingQuantity: 0,
        physicalAvailableStock: 0,
      };
      validationBySkuId[skuId] = item;
      invalidItems.push(item);
      continue;
    }

    if (!entry.selectable) {
      const item: BulkSkuItemValidation = {
        skuId,
        skuCode: entry.sku.code,
        skuName: entry.sku.name,
        rawValue,
        valid: false,
        parsedQuantity: null,
        errorMessage:
          liveCommitErrorsBySkuId[skuId] ??
          entry.unavailableReason ??
          'SKU không còn đủ điều kiện chuyển hàng.',
        maxAllowed: entry.remainingSelectableStock,
        existingQuantity: entry.existingQuantity,
        physicalAvailableStock: entry.physicalAvailableStock,
      };
      validationBySkuId[skuId] = item;
      invalidItems.push(item);
      continue;
    }

    const qtyCheck = validateNonRfidQuantity(
      rawValue,
      entry.remainingSelectableStock
    );
    const externalErr = liveCommitErrorsBySkuId[skuId] ?? null;

    if (!qtyCheck.valid || !qtyCheck.parsedQuantity || externalErr) {
      const item: BulkSkuItemValidation = {
        skuId,
        skuCode: entry.sku.code,
        skuName: entry.sku.name,
        rawValue,
        valid: false,
        parsedQuantity: qtyCheck.parsedQuantity ?? null,
        errorMessage:
          externalErr ?? qtyCheck.errorMessage ?? 'Số lượng không hợp lệ.',
        maxAllowed: entry.remainingSelectableStock,
        existingQuantity: entry.existingQuantity,
        physicalAvailableStock: entry.physicalAvailableStock,
      };
      validationBySkuId[skuId] = item;
      invalidItems.push(item);
      continue;
    }

    totalAdditionalQuantity += qtyCheck.parsedQuantity;
    validationBySkuId[skuId] = {
      skuId,
      skuCode: entry.sku.code,
      skuName: entry.sku.name,
      rawValue,
      valid: true,
      parsedQuantity: qtyCheck.parsedQuantity,
      errorMessage: null,
      maxAllowed: entry.remainingSelectableStock,
      existingQuantity: entry.existingQuantity,
      physicalAvailableStock: entry.physicalAvailableStock,
    };
  }

  const selectedSkuCount = selectedSkuIds.length;
  const hasInvalidSelection = invalidItems.length > 0;

  return {
    selectedSkuCount,
    totalAdditionalQuantity,
    hasInvalidSelection,
    invalidItems,
    validationBySkuId,
    canConfirm: selectedSkuCount > 0 && !hasInvalidSelection,
  };
}

/**
 * All-or-nothing live revalidation & merge builder for batch-adding Non-RFID SKUs
 * into a TransferWorkingDraft (Working State only — zero inventory deduction,
 * zero document persistence).
 *
 * Enforces:
 * - Canonical SKU identity (no duplicate lines in `workingDraft.nonRfidLines`).
 * - Additive merge for SKUs already in `workingDraft.nonRfidLines`:
 *   `mergedQuantity = existingQuantity + additionalQuantity <= livePhysicalStock`.
 * - All-or-nothing integrity: if ANY selected SKU fails live eligibility or stock
 *   revalidation, returns `valid: false` with actionable per-SKU errors and ZERO
 *   partial line updates.
 */
export function validateAndBuildBulkNonRfidBatch(params: {
  liveDataset: SharedDomainDataset;
  workingDraft: TransferWorkingDraft;
  selectedQuantities: PendingBulkSkuQuantities;
}): BulkNonRfidBatchValidationResult {
  const { liveDataset, workingDraft, selectedQuantities } = params;

  if (workingDraft.goodsType !== TransferGoodsType.NON_RFID) {
    return {
      valid: false,
      errorMessage: 'Chỉ có thể thêm SKU hàng thường cho Phiếu Chuyển Thường.',
      errorsBySkuId: {},
      approvedItems: [],
      mergedLines: workingDraft.nonRfidLines,
      totalAddedSkuCount: 0,
      totalAddedQuantity: 0,
    };
  }

  const selectedEntries = Object.entries(selectedQuantities);
  if (selectedEntries.length === 0) {
    return {
      valid: false,
      errorMessage: 'Vui lòng chọn ít nhất 1 SKU để thêm vào phiếu.',
      errorsBySkuId: {},
      approvedItems: [],
      mergedLines: workingDraft.nonRfidLines,
      totalAddedSkuCount: 0,
      totalAddedQuantity: 0,
    };
  }

  const skuById = new Map<string, SKU>();
  for (const sku of liveDataset.skus) {
    skuById.set(sku.id, sku);
  }

  const existingBySkuId = new Map<string, NonRfidTransferLine>();
  for (const line of workingDraft.nonRfidLines) {
    existingBySkuId.set(line.skuId, line);
  }

  const errorsBySkuId: Record<string, string> = {};
  const approvedItems: BulkNonRfidBatchCommitItem[] = [];
  let totalAddedQuantity = 0;

  for (const [skuId, rawValue] of selectedEntries) {
    const sku = skuById.get(skuId);
    if (!sku || sku.trackingMode !== TrackingMode.NON_RFID) {
      errorsBySkuId[skuId] = 'SKU không tồn tại hoặc không thuộc loại hàng Thường.';
      continue;
    }

    if (!isSkuSelectableForNewDocument(sku)) {
      errorsBySkuId[skuId] = `${sku.code} đã ngừng hoạt động và không thể thêm vào phiếu.`;
      continue;
    }

    const liveStock = getAvailableStockForSku(
      liveDataset,
      workingDraft.sourceWarehouseId,
      sku.id
    );
    const existingLine = existingBySkuId.get(sku.id);
    const previousQuantity = existingLine?.requestedQuantity ?? 0;
    const remainingAllowed = Math.max(0, liveStock - previousQuantity);

    if (liveStock <= 0) {
      errorsBySkuId[skuId] = `${sku.code} hiện đã hết tồn kho khả dụng tại kho đi.`;
      continue;
    }

    if (remainingAllowed <= 0) {
      errorsBySkuId[skuId] =
        `${sku.code} đã đạt tối đa tồn kho khả dụng (${previousQuantity}/${liveStock} SP trong phiếu).`;
      continue;
    }

    const qtyCheck = validateNonRfidQuantity(rawValue, remainingAllowed);
    if (!qtyCheck.valid || !qtyCheck.parsedQuantity) {
      errorsBySkuId[skuId] =
        previousQuantity > 0 && qtyCheck.parsedQuantity === undefined
          ? qtyCheck.errorMessage ?? `Số lượng thêm của ${sku.code} không hợp lệ.`
          : qtyCheck.errorMessage ??
            `${sku.code}: Số lượng tối đa có thể thêm là ${remainingAllowed} sản phẩm.`;
      continue;
    }

    const additionalQuantity = qtyCheck.parsedQuantity;
    const mergedQuantity = previousQuantity + additionalQuantity;

    if (mergedQuantity > liveStock) {
      errorsBySkuId[skuId] =
        `${sku.code}: Tồn khả dụng chỉ còn ${liveStock} SP (đã có ${previousQuantity} SP trong phiếu, tối đa thêm ${remainingAllowed} SP).`;
      continue;
    }

    totalAddedQuantity += additionalQuantity;
    approvedItems.push({
      skuId: sku.id,
      skuCode: sku.code,
      skuName: sku.name,
      additionalQuantity,
      previousQuantity,
      mergedQuantity,
      availableStock: liveStock,
      unitValue: sku.unitValue ?? 0,
    });
  }

  const errorKeys = Object.keys(errorsBySkuId);
  if (errorKeys.length > 0) {
    const firstCodes = errorKeys
      .slice(0, 3)
      .map((id) => skuById.get(id)?.code ?? id)
      .join(', ');
    const moreSuffix = errorKeys.length > 3 ? ` và ${errorKeys.length - 3} SKU khác` : '';
    return {
      valid: false,
      errorMessage: `Không thể thêm vào phiếu vì ${errorKeys.length} SKU có số lượng hoặc tồn kho không hợp lệ (${firstCodes}${moreSuffix}). Vui lòng kiểm tra lại.`,
      errorsBySkuId,
      approvedItems: [],
      mergedLines: workingDraft.nonRfidLines,
      totalAddedSkuCount: 0,
      totalAddedQuantity: 0,
    };
  }

  // Atomic all-or-nothing merge into workingDraft.nonRfidLines (unique canonical skuId)
  const nextLines: NonRfidTransferLine[] = workingDraft.nonRfidLines.map((l) => ({
    ...l,
  }));
  const indexBySkuId = new Map<string, number>();
  nextLines.forEach((line, idx) => {
    indexBySkuId.set(line.skuId, idx);
  });

  for (const item of approvedItems) {
    const nextLine: NonRfidTransferLine = {
      skuId: item.skuId,
      skuCode: item.skuCode,
      skuName: item.skuName,
      requestedQuantity: item.mergedQuantity,
      inventorySnapshotAtCreation: item.availableStock,
      unitValueSnapshot: item.unitValue,
    };
    const existingIdx = indexBySkuId.get(item.skuId);
    if (existingIdx !== undefined) {
      nextLines[existingIdx] = nextLine;
    } else {
      indexBySkuId.set(item.skuId, nextLines.length);
      nextLines.push(nextLine);
    }
  }

  return {
    valid: true,
    errorsBySkuId: {},
    approvedItems,
    mergedLines: nextLines,
    totalAddedSkuCount: approvedItems.length,
    totalAddedQuantity,
  };
}
