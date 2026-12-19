import {
  AlertCircle,
  Check,
  Minus,
  Package,
  Search,
  X,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { BulkSkuSelectionCard } from '../components/BulkSkuSelectionCard';
import { P1_ROUTE_PATHS } from '../p1Routes';
import {
  applyScopedSelectAllToggle,
  buildBulkNonRfidCatalog,
  BulkNonRfidCatalogEntry,
  BulkSkuPickerTab,
  computeScopedSelectAllState,
  evaluateBulkSelectionSummary,
  filterCatalogForPickerTab,
  PendingBulkSkuQuantities,
  togglePendingSkuSelection,
  updatePendingSkuRawQuantity,
} from '../services/nonRfidBulkSelectionService';
import { useTransferWorkflow } from '../state/TransferWorkflowContext';

/**
 * Non-RFID Bulk SKU Selection & Inline Quantity Editing Screen
 * (Phase 08 Refinement #08 REQ-01..REQ-05):
 * - Multi-select Checkboxes replacing single Radio Button selection.
 * - Inline Quantity Stepper per selected SKU Card (replaces bottom single-SKU sheet).
 * - Two Tabs: "Tất cả (n)" and "Đã chọn (m)" derived from a single canonical selection map.
 * - Scoped Select All / Deselect All toolbar (Unchecked / Indeterminate / Checked / Disabled).
 * - Compact Batch Selection Summary (Selected SKU count + Total product quantity, NO monetary total)
 *   and single atomic all-or-nothing batch confirmation ("Thêm vào phiếu (k SKU)").
 */
export const SkuPickerScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
  onBack,
}) => {
  const { dataset, workingDraft, batchAddNonRfidLines } = useTransferWorkflow();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<BulkSkuPickerTab>('ALL');
  const [selectedQuantities, setSelectedQuantities] =
    useState<PendingBulkSkuQuantities>({});
  const [liveCommitErrorsBySkuId, setLiveCommitErrorsBySkuId] = useState<
    Record<string, string>
  >({});
  const [batchErrorBanner, setBatchErrorBanner] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingLockRef = useRef(false);

  // Authoritative full-scope catalog (independent of current search query) for accurate
  // "Tất cả (n)" count and global pending selection summary/validation across all tabs.
  const fullCatalog = useMemo(() => {
    if (!workingDraft) return [];
    return buildBulkNonRfidCatalog({
      dataset,
      sourceWarehouseId: workingDraft.sourceWarehouseId,
      existingLines: workingDraft.nonRfidLines,
      selectedQuantities,
      searchQuery: '',
    });
  }, [dataset, workingDraft, selectedQuantities]);

  // Search-filtered catalog (preserves pending selections outside current search result)
  const searchedCatalog = useMemo(() => {
    if (!workingDraft) return [];
    if (!searchQuery.trim()) return fullCatalog;
    return buildBulkNonRfidCatalog({
      dataset,
      sourceWarehouseId: workingDraft.sourceWarehouseId,
      existingLines: workingDraft.nonRfidLines,
      selectedQuantities,
      searchQuery,
    });
  }, [dataset, workingDraft, selectedQuantities, searchQuery, fullCatalog]);

  // Visible entries derived from canonical state + active tab ("ALL" vs "SELECTED")
  const visibleEntries = useMemo(
    () =>
      filterCatalogForPickerTab(searchedCatalog, selectedQuantities, activeTab),
    [searchedCatalog, selectedQuantities, activeTab]
  );

  // Scoped Select All state for the currently visible result set
  const selectAllState = useMemo(
    () =>
      computeScopedSelectAllState(visibleEntries, selectedQuantities, activeTab),
    [visibleEntries, selectedQuantities, activeTab]
  );

  // Aggregate summary & per-SKU live validation across ALL pending selections
  const selectionSummary = useMemo(
    () =>
      evaluateBulkSelectionSummary(
        fullCatalog,
        selectedQuantities,
        liveCommitErrorsBySkuId
      ),
    [fullCatalog, selectedQuantities, liveCommitErrorsBySkuId]
  );

  if (!workingDraft) {
    return (
      <MobileAppShell screenId="P1-SKU-PICKER-FALLBACK">
        <AppHeader
          title="Thêm SKU"
          variant="submenu"
          onBack={() => onNavigate(P1_ROUTE_PATHS.LIST)}
        />
        <main className="flex-1 flex flex-col items-center justify-center px-[20px] text-center">
          <p className="text-[15px] font-semibold text-[#101828]">
            Chưa có phiếu chuyển hàng đang mở
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P1_ROUTE_PATHS.LIST)}
            className="mt-[14px] px-[16px] h-[42px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Về danh sách Chuyển hàng
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const clearCommitErrorForSku = (skuId: string) => {
    setBatchErrorBanner(null);
    setLiveCommitErrorsBySkuId((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, skuId)) return prev;
      const next = { ...prev };
      delete next[skuId];
      return next;
    });
  };

  const handleToggleSelect = (entry: BulkNonRfidCatalogEntry) => {
    if (submittingLockRef.current) return;
    clearCommitErrorForSku(entry.sku.id);
    setSelectedQuantities((prev) => togglePendingSkuSelection(prev, entry));
  };

  const handleChangeQuantity = (skuId: string, rawValue: string) => {
    if (submittingLockRef.current) return;
    clearCommitErrorForSku(skuId);
    setSelectedQuantities((prev) =>
      updatePendingSkuRawQuantity(prev, skuId, rawValue)
    );
  };

  const handleToggleSelectAll = () => {
    if (submittingLockRef.current || selectAllState.disabled) return;
    setBatchErrorBanner(null);
    setLiveCommitErrorsBySkuId({});
    setSelectedQuantities((prev) =>
      applyScopedSelectAllToggle(prev, visibleEntries, activeTab)
    );
  };

  const handleCancelAndReturn = () => {
    if (submittingLockRef.current) return;
    // Pending selections live solely in local state — zero working-draft mutation on Cancel/Back
    onNavigate(P1_ROUTE_PATHS.EDITOR);
  };

  const handleBatchConfirm = () => {
    if (submittingLockRef.current || !selectionSummary.canConfirm) return;
    submittingLockRef.current = true;
    setIsSubmitting(true);
    setBatchErrorBanner(null);

    try {
      const outcome = batchAddNonRfidLines(selectedQuantities);
      if (!outcome.valid) {
        setLiveCommitErrorsBySkuId(outcome.errorsBySkuId);
        setBatchErrorBanner(
          outcome.errorMessage ??
            'Một số SKU không đủ điều kiện hoặc vượt quá tồn kho hiện tại. Vui lòng kiểm tra lại.'
        );
        submittingLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      // Single atomic working-state update succeeded -> navigate cleanly back to Transfer Editor
      onNavigate(P1_ROUTE_PATHS.EDITOR);
    } catch {
      setBatchErrorBanner(
        'Không thể cập nhật danh sách SKU vào phiếu chuyển. Vui lòng thử lại.'
      );
      submittingLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const pickerSourceNodeId =
    selectionSummary.selectedSkuCount > 0
      ? '192:1666'
      : fullCatalog.length === 0
        ? '192:1771'
        : '192:1594';

  const hasHiddenInvalidSelection =
    selectionSummary.hasInvalidSelection &&
    selectionSummary.invalidItems.some(
      (inv) => !visibleEntries.some((entry) => entry.sku.id === inv.skuId)
    );

  return (
    <MobileAppShell
      screenId="P1-SKU-PICKER"
      sourceNodeId={pickerSourceNodeId}
    >
      <AppHeader
        title="Thêm SKU"
        variant="submenu"
        onBack={() => {
          if (submittingLockRef.current) return;
          if (onBack) {
            onBack();
          } else {
            onNavigate(P1_ROUTE_PATHS.EDITOR);
          }
        }}
        backAriaLabel="Quay lại phiếu chuyển"
        sourceReference={pickerSourceNodeId}
      />

      {/* Sticky Search + Two-Tab Bar + Scoped Select All Toolbar */}
      <div className="sticky top-[61px] z-10 bg-white border-b border-[#E5E7EB]">
        {/* Search Input */}
        <div className="px-[16px] pt-[12px] pb-[10px]">
          <div className="relative">
            <Search
              size={18}
              className="absolute left-[12px] top-1/2 -translate-y-1/2 text-[#6A7282] pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo mã SKU hoặc tên sản phẩm..."
              aria-label="Tìm kiếm SKU"
              className="w-full h-[42px] pl-[38px] pr-[34px] rounded-[10px] bg-[#F3F4F6] text-[14px] text-[#101828] placeholder:text-[#6A7282] focus:outline-none focus:ring-2 focus:ring-[#155DFC]/30"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Xóa tìm kiếm SKU"
                className="absolute right-[8px] top-1/2 -translate-y-1/2 w-[26px] h-[26px] rounded-full flex items-center justify-center text-[#6A7282] hover:bg-[#E5E7EB] cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* REQ-03: Two Tabs — Tất cả (n) | Đã chọn (m) */}
        <div
          role="tablist"
          aria-label="Bộ lọc danh sách SKU"
          className="grid grid-cols-2 border-b border-[#E5E7EB] px-[16px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ALL'}
            onClick={() => setActiveTab('ALL')}
            className={`relative py-[10px] text-[14px] font-semibold text-center transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              activeTab === 'ALL'
                ? 'text-[#155DFC]'
                : 'text-[#6A7282] hover:text-[#101828]'
            }`}
          >
            Tất cả ({fullCatalog.length})
            {activeTab === 'ALL' && (
              <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#155DFC] rounded-t-full" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'SELECTED'}
            onClick={() => setActiveTab('SELECTED')}
            className={`relative py-[10px] text-[14px] font-semibold text-center transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              activeTab === 'SELECTED'
                ? 'text-[#155DFC]'
                : 'text-[#6A7282] hover:text-[#101828]'
            }`}
          >
            Đã chọn ({selectionSummary.selectedSkuCount})
            {activeTab === 'SELECTED' && (
              <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#155DFC] rounded-t-full" />
            )}
          </button>
        </div>

        {/* REQ-04: Scoped Select All Toolbar */}
        <div
          data-bulk-select-all-bar="true"
          className="px-[16px] py-[10px] bg-[#F9FAFB] flex items-center justify-between gap-[8px]"
        >
          <button
            type="button"
            role="checkbox"
            aria-checked={
              selectAllState.indeterminate
                ? 'mixed'
                : selectAllState.checked
            }
            disabled={selectAllState.disabled || isSubmitting}
            onClick={handleToggleSelectAll}
            className={`flex items-center gap-[8px] min-h-[32px] text-[13px] font-medium transition-colors ${
              selectAllState.disabled || isSubmitting
                ? 'text-[#99A1AF] cursor-not-allowed'
                : 'text-[#101828] hover:text-[#155DFC] cursor-pointer'
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-[18px] h-[18px] rounded-[5px] border-2 flex items-center justify-center shrink-0 transition-colors ${
                selectAllState.checked || selectAllState.indeterminate
                  ? 'bg-[#155DFC] border-[#155DFC] text-white'
                  : selectAllState.disabled
                    ? 'bg-[#F3F4F6] border-[#D1D5DC]'
                    : 'bg-white border-[#99A1AF]'
              }`}
            >
              {selectAllState.checked && <Check size={12} strokeWidth={3} />}
              {selectAllState.indeterminate && (
                <Minus size={12} strokeWidth={3} />
              )}
            </span>
            <span className="tabular-nums truncate">
              {activeTab === 'SELECTED' && selectAllState.checked
                ? `Bỏ chọn tất cả (${selectAllState.eligibleScopeCount})`
                : `Chọn tất cả (${selectAllState.eligibleScopeCount})`}
            </span>
          </button>

          <span className="text-[12px] font-semibold text-[#4A5565] tabular-nums shrink-0 whitespace-nowrap">
            Đã chọn: {selectionSummary.selectedSkuCount} SKU
          </span>
        </div>
      </div>

      {/* Scrollable Full-Height SKU List */}
      <main
        data-bulk-sku-list-container="true"
        className="flex-1 flex flex-col min-h-0 px-[16px] py-[14px] gap-[10px]"
      >
        {visibleEntries.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-[20px] py-[32px]">
            <div className="w-[52px] h-[52px] rounded-full bg-[#F3F4F6] text-[#6A7282] flex items-center justify-center mb-[12px]">
              <Package size={24} />
            </div>
            <p className="text-[15px] font-semibold text-[#101828]">
              {activeTab === 'SELECTED'
                ? searchQuery.trim()
                  ? 'Không tìm thấy SKU đã chọn phù hợp'
                  : 'Chưa chọn SKU nào'
                : searchQuery.trim()
                  ? 'Không tìm thấy SKU phù hợp'
                  : 'Chưa có SKU khả dụng'}
            </p>
            <p className="mt-[4px] text-[13px] text-[#6A7282]">
              {activeTab === 'SELECTED'
                ? searchQuery.trim()
                  ? 'Thử xóa từ khóa tìm kiếm để xem toàn bộ SKU đã chọn.'
                  : 'Chọn SKU ở tab Tất cả để bắt đầu thêm hàng loạt.'
                : searchQuery.trim()
                  ? 'Thử nhập từ khóa khác hoặc kiểm tra tồn kho khả dụng.'
                  : 'Kho đi hiện chưa có SKU hàng thường khả dụng.'}
            </p>
            {searchQuery.trim() && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-[12px] px-[14px] h-[36px] rounded-[8px] border border-[#D1D5DC] bg-white text-[13px] font-semibold text-[#101828] hover:bg-[#F9FAFB] cursor-pointer"
              >
                Xóa từ khóa tìm kiếm
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-[10px] pb-[8px]">
            {visibleEntries.map((entry) => {
              const isSelected = Object.prototype.hasOwnProperty.call(
                selectedQuantities,
                entry.sku.id
              );
              return (
                <BulkSkuSelectionCard
                  key={entry.sku.id}
                  entry={entry}
                  selected={isSelected}
                  rawQuantity={selectedQuantities[entry.sku.id] ?? '1'}
                  validation={selectionSummary.validationBySkuId[entry.sku.id]}
                  onToggleSelect={handleToggleSelect}
                  onChangeQuantity={handleChangeQuantity}
                  disabled={isSubmitting}
                />
              );
            })}
          </div>
        )}
      </main>

      {/* REQ-05: Compact Batch Selection Summary & Confirmation Area (NO monetary total) */}
      <div
        data-bulk-selection-summary="true"
        className="sticky bottom-0 z-20 bg-white border-t border-[#E5E7EB] shadow-[0_-4px_16px_rgba(16,24,40,0.06)] px-[16px] pt-[12px] pb-[calc(12px+env(safe-area-inset-bottom,0px))] space-y-[10px]"
      >
        {(batchErrorBanner || selectionSummary.hasInvalidSelection) && (
          <div
            role="alert"
            className="rounded-[10px] bg-[#FEF2F2] border border-[#FFC9C9] px-[10px] py-[8px] flex items-start justify-between gap-[8px] text-[12px] text-[#C10007]"
          >
            <div className="flex items-start gap-[6px] min-w-0">
              <AlertCircle size={15} className="shrink-0 mt-[1px]" />
              <span className="break-words">
                {batchErrorBanner ??
                  `Có ${selectionSummary.invalidItems.length} SKU có số lượng không hợp lệ (${selectionSummary.invalidItems
                    .slice(0, 2)
                    .map((i) => i.skuCode)
                    .join(', ')}${
                    selectionSummary.invalidItems.length > 2 ? ', ...' : ''
                  }). Vui lòng điều chỉnh trước khi xác nhận.`}
              </span>
            </div>
            {hasHiddenInvalidSelection && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setActiveTab('SELECTED');
                }}
                className="shrink-0 font-semibold underline text-[#B91C1C] cursor-pointer whitespace-nowrap"
              >
                Xem lỗi
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[4px] text-[13px]">
          <span className="text-[#4A5565] tabular-nums">
            Đã chọn:{' '}
            <strong className="text-[#101828]">
              {selectionSummary.selectedSkuCount} SKU
            </strong>
          </span>
          <span className="text-[#4A5565] tabular-nums">
            Tổng số lượng:{' '}
            <strong className="text-[#101828]">
              {selectionSummary.hasInvalidSelection
                ? 'Cần kiểm tra'
                : `${selectionSummary.totalAdditionalQuantity} SP`}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-[10px]">
          <button
            type="button"
            onClick={handleCancelAndReturn}
            disabled={isSubmitting}
            className="h-[44px] px-[16px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold hover:bg-[#F9FAFB] disabled:opacity-50 cursor-pointer shrink-0"
          >
            Hủy
          </button>

          <button
            type="button"
            onClick={handleBatchConfirm}
            disabled={!selectionSummary.canConfirm || isSubmitting}
            className="flex-1 min-w-0 h-[44px] px-[14px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold hover:bg-[#1447E6] active:bg-[#193CB8] disabled:bg-[#D1D5DC] disabled:text-[#6A7282] disabled:cursor-not-allowed cursor-pointer transition-colors truncate tabular-nums"
          >
            {isSubmitting
              ? 'Đang thêm vào phiếu...'
              : `Thêm vào phiếu (${selectionSummary.selectedSkuCount} SKU)`}
          </button>
        </div>
      </div>
    </MobileAppShell>
  );
};
