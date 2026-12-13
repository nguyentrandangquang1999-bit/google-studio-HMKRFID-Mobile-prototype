import { AlertTriangle, CheckCircle2, Trash2, X as CloseIcon } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  EpcBulkDeleteConfirmationDialog,
  EpcBulkSelectionBar,
  EpcCopyButton,
  EpcInlineFeedbackToast,
  EpcListSearchBar,
  EpcSearchEmptyState,
  EpcSelectionCheckbox,
  EpcSequenceBadge,
  useEpcFeedbackToast,
} from '../../../components/shared/EpcListStandardControls';
import {
  EpcSortFilterSheet,
  formatActiveEpcSortLabel,
  useScopedEpcPresentation,
} from '../../../components/shared/EpcSortFilterControls';
import {
  FloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  computeSelectAllState,
  countSelectedVisibleIds,
  findSiblingTabEpcMatch,
  toggleSelectAllVisibleIds,
  toggleSingleEpcSelection,
} from '../../../services/utils/epcListUtils';
import {
  buildPresentationScopeKey,
  EpcSortableDescriptor,
  getAvailableEpcFilterGroups,
  getAvailableEpcSortOptions,
  processEpcListPresentation,
} from '../../../services/utils/epcSortFilterUtils';
import { P3_ROUTE_PATHS } from '../p3Routes';
import { formatLocationDisplayLabel } from '../services/locationHierarchyService';
import { groupP3RecordedEpcsBySku } from '../services/locationTransferValidation';
import { useLocationTransfer } from '../state/LocationTransferContext';

/**
 * P3 Valid & Invalid EPC Detail Screen (Sections XXIX–XXXI — Nodes 2458:3571, 2458:3988, 2458:4041).
 * Phase 07 R2.2 (HUMAN_BA_GLOBAL_EPC_LIST_OVERRIDE_V1.0 / HUMAN_BA_UX_OVERRIDE):
 * - VALID mode: Read-only EPC inspection with Search Bar, Sequence Number (#01), Copy EPC icon.
 * - INVALID mode: Search Bar, Sequence Number (#01), Copy EPC icon, 3-state Search-Scoped Select All,
 *   Bulk Delete Confirmation Dialog, and single-row Trash button.
 */
export const LocationEpcDetailScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    activeOperation,
    epcDetailSelection,
    closeEpcDetail,
    removeInvalidEpcs,
  } = useLocationTransfer();

  const scopeKey = buildPresentationScopeKey({
    moduleId: 'P3',
    warehouseId: activeOperation?.activeWarehouseId ?? null,
    documentId: activeOperation?.operationId ?? null,
    subScopeId: epcDetailSelection?.skuKey ?? 'NONE',
    tabId: epcDetailSelection?.mode ?? 'VALID',
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const {
    searchQuery,
    searchMode,
    sortKey,
    filters,
    activeSortFilterCount,
    setManualSearchQuery,
    applyQrSearchResult,
    clearSearch,
    applySortAndFilters,
    resetSortAndFilters,
    qrOpenToken,
    requestOpenQrScanner,
  } = useScopedEpcPresentation(scopeKey, () => setSelectedIds(new Set()));
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [sortFilterSheetOpen, setSortFilterSheetOpen] = useState(false);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const { feedback, showFeedback } = useEpcFeedbackToast();

  // Clear selection whenever search, sort/filter, SKU context, or mode changes (Rule IV.1 & AC-20)
  useEffect(() => {
    setSelectedIds(new Set());
  }, [
    searchQuery,
    sortKey,
    filters,
    epcDetailSelection?.skuKey,
    epcDetailSelection?.mode,
  ]);

  const grouping = useMemo(() => {
    if (!activeOperation) {
      return groupP3RecordedEpcsBySku([], []);
    }
    return groupP3RecordedEpcsBySku(
      activeOperation.recordedValidEpcs,
      activeOperation.recordedInvalidEpcs
    );
  }, [activeOperation]);

  const group = useMemo(() => {
    if (!epcDetailSelection) return null;
    return (
      grouping.allGroups.find((g) => g.skuKey === epcDetailSelection.skuKey) ??
      null
    );
  }, [grouping.allGroups, epcDetailSelection]);

  const handleClose = () => {
    closeEpcDetail();
    onNavigate(P3_ROUTE_PATHS.RESULTS);
  };

  if (!activeOperation || !epcDetailSelection) {
    return (
      <MobileAppShell screenId="P3-EPC-DETAIL-EMPTY" sourceNodeId="2458:3571">
        <AppHeader
          title="Chi tiết EPC"
          variant="submenu"
          onBack={handleClose}
          backAriaLabel="Quay lại kết quả quét"
        />
        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[48px] text-center">
          <p className="text-[14px] text-[#6A7282]">
            Không có nhóm SKU đang chọn để xem chi tiết.
          </p>
          <button
            type="button"
            onClick={handleClose}
            className="mt-[16px] h-[44px] px-[20px] rounded-[10px] bg-[#155DFC] text-white text-[14px] font-semibold cursor-pointer"
          >
            Quay lại Kết quả quét
          </button>
        </main>
      </MobileAppShell>
    );
  }

  const isInvalidMode = epcDetailSelection.mode === 'INVALID';
  const skuMeta = group?.skuId
    ? dataset.skus.find((s) => s.id === group.skuId)
    : null;
  const displaySkuCode =
    group?.skuCode ?? skuMeta?.code ?? epcDetailSelection.skuKey;
  const displaySkuName =
    group?.skuName ?? skuMeta?.name ?? 'Nhóm SKU đã được xử lý';

  // ---- VALID EPC DETAIL MODE (Node 2458:3571) — Read-only, NO checkboxes ----
  if (!isInvalidMode) {
    const validList = group?.validEpcs ?? [];
    const invalidSiblingList = group?.invalidEpcs ?? [];
    const validDescriptor: EpcSortableDescriptor<(typeof validList)[number]> = {
      getId: (e) => e.epcCode,
      getEpcCode: (e) => e.epcCode,
      getScannedAt: (e) => e.capturedAt,
      getLocationLabel: (e) =>
        formatLocationDisplayLabel(dataset, e.sourceLocationId),
    };
    const validPresentation = processEpcListPresentation({
      items: validList,
      descriptor: validDescriptor,
      searchQuery,
      searchMode,
      sortKey,
      filters,
    });
    const filteredValid = validPresentation.visibleRows;
    const validSortOptions = getAvailableEpcSortOptions(validList, validDescriptor);
    const validFilterGroups = getAvailableEpcFilterGroups(validList, validDescriptor);
    const hasSearch = searchQuery.trim().length > 0;
    const hasFilterOrSearch = hasSearch || activeSortFilterCount > 0;
    const validSiblingHint =
      hasSearch && filteredValid.length === 0
        ? findSiblingTabEpcMatch(
            searchQuery,
            'VALID',
            [
              { key: 'VALID', label: 'Hợp lệ', epcCodes: validList.map((e) => e.epcCode) },
              {
                key: 'INVALID',
                label: 'Không hợp lệ',
                epcCodes: invalidSiblingList.map((e) => e.epcCode),
              },
            ],
            searchMode
          )
        : null;
    const validQrCandidates = [
      ...validList.slice(0, 4).map((e) => ({ epcCode: e.epcCode, tabLabel: 'Hợp lệ' })),
      ...invalidSiblingList
        .slice(0, 2)
        .map((e) => ({ epcCode: e.epcCode, tabLabel: 'Không hợp lệ' })),
    ];

    return (
      <MobileAppShell
        screenId="P3-VALID-EPC-DETAIL"
        sourceNodeId="2458:3571"
      >
        <AppHeader
          title="Danh sách EPC hợp lệ"
          subtitle={displaySkuCode}
          variant="submenu"
          onBack={onBack}
          backAriaLabel="Quay lại kết quả quét"
          sourceReference="2458:3571"
        />

        <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[14px] pb-[96px]">
          <EpcInlineFeedbackToast feedback={feedback} />

          {/* Summary Card */}
          <section className="rounded-[14px] bg-white border border-[#B9F8CF] p-[16px] flex items-start justify-between gap-[10px]">
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-[#101828] break-words">
                {displaySkuCode}
              </p>
              <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
                {displaySkuName}
              </p>
            </div>
            <span className="shrink-0 px-[10px] py-[4px] rounded-full bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold">
              Hợp lệ
            </span>
          </section>

          <h2 className="text-[15px] font-semibold text-[#101828] tabular-nums">
            Danh sách EPC hợp lệ ({validList.length})
          </h2>

          {/* Unified Search Bar + R2.4 QR Search + R2.6 Sort/Filter */}
          <EpcListSearchBar
            value={searchQuery}
            onChange={setManualSearchQuery}
            searchMode={searchMode}
            onQrScanResult={applyQrSearchResult}
            qrCandidates={validQrCandidates}
            qrContextLabel={`${displaySkuCode} · Hợp lệ`}
            onQrScannerOpenChange={setQrModalOpen}
            openQrTrigger={qrOpenToken}
            totalCount={validList.length}
            filteredCount={filteredValid.length}
            onOpenSortFilter={() => setSortFilterSheetOpen(true)}
            activeSortFilterCount={activeSortFilterCount}
            sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
            onResetSortFilter={resetSortAndFilters}
          />

          {/* Read-only EPC Cards */}
          <div className="space-y-[8px]">
            {validList.length === 0 ? (
              <p className="py-[24px] text-center text-[13px] text-[#6A7282]">
                Chưa có EPC hợp lệ cho SKU này.
              </p>
            ) : filteredValid.length === 0 && hasFilterOrSearch ? (
              <EpcSearchEmptyState
                onClearSearch={() => {
                  clearSearch();
                  resetSortAndFilters();
                }}
                onRescanQr={requestOpenQrScanner}
                activeTabLabel="Hợp lệ"
                siblingTabHint={
                  validSiblingHint
                    ? {
                        tabLabel: validSiblingHint.tabLabel,
                        onSwitchTab: handleClose,
                      }
                    : null
                }
              />
            ) : (
              filteredValid.map(({ item: epc, sequenceLabel }) => (
                <div
                  key={epc.epcCode}
                  className="rounded-[14px] bg-white border border-[#B9F8CF] p-[14px] flex items-start gap-[10px]"
                >
                  <EpcSequenceBadge label={sequenceLabel} className="mt-[2px]" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold font-mono text-[#101828] break-all">
                      {epc.epcCode}
                    </p>
                    <p className="mt-[4px] text-[12px] text-[#4A5565]">
                      Vị trí hiện tại:{' '}
                      {formatLocationDisplayLabel(dataset, epc.sourceLocationId)}
                    </p>
                  </div>
                  <EpcCopyButton
                    epcCode={epc.epcCode}
                    onCopyFeedback={showFeedback}
                  />
                </div>
              ))
            )}
          </div>
        </main>

        {/* R2.4 Global Floating Action Menu */}
        <GlobalFloatingActionMenu
          actions={[
            {
              id: 'p3-valid-close',
              label: 'Đóng',
              icon: <CloseIcon className="w-[17px] h-[17px]" />,
              onClick: handleClose,
              variant: 'dark',
            },
          ]}
          hidden={qrModalOpen || sortFilterSheetOpen}
          sourceNodeId="2458:3571"
        />

        <EpcSortFilterSheet
          open={sortFilterSheetOpen}
          onClose={() => setSortFilterSheetOpen(false)}
          sortOptions={validSortOptions}
          filterGroups={validFilterGroups}
          appliedSortKey={sortKey}
          appliedFilters={filters}
          onApply={applySortAndFilters}
        />
      </MobileAppShell>
    );
  }

  // ---- INVALID EPC DETAIL MODE (Nodes 2458:3988 & 2458:4041) ----
  const invalidList = group?.invalidEpcs ?? [];
  const validSiblingList = group?.validEpcs ?? [];
  const remainingValidCount = group?.validCount ?? 0;
  const invalidDescriptor: EpcSortableDescriptor<(typeof invalidList)[number]> = {
    getId: (e) => e.epcCode,
    getEpcCode: (e) => e.epcCode,
    getScannedAt: (e) => e.capturedAt,
    getInvalidReason: (e) => e.validationReason ?? 'Không thể xác thực EPC',
  };
  const invalidPresentation = processEpcListPresentation({
    items: invalidList,
    descriptor: invalidDescriptor,
    searchQuery,
    searchMode,
    sortKey,
    filters,
  });
  const filteredInvalid = invalidPresentation.visibleRows;
  const invalidSortOptions = getAvailableEpcSortOptions(
    invalidList,
    invalidDescriptor
  );
  const invalidFilterGroups = getAvailableEpcFilterGroups(
    invalidList,
    invalidDescriptor
  );
  const visibleInvalidCodes = filteredInvalid.map((row) => row.item.epcCode);
  const selectAllState = computeSelectAllState(
    visibleInvalidCodes,
    selectedIds
  );
  const selectedVisibleCount = countSelectedVisibleIds(
    visibleInvalidCodes,
    selectedIds
  );
  const hasSearch = searchQuery.trim().length > 0;
  const hasFilterOrSearch = hasSearch || activeSortFilterCount > 0;
  const invalidSiblingHint =
    hasSearch && filteredInvalid.length === 0
      ? findSiblingTabEpcMatch(
          searchQuery,
          'INVALID',
          [
            { key: 'INVALID', label: 'Không hợp lệ', epcCodes: invalidList.map((e) => e.epcCode) },
            { key: 'VALID', label: 'Hợp lệ', epcCodes: validSiblingList.map((e) => e.epcCode) },
          ],
          searchMode
        )
      : null;
  const invalidQrCandidates = [
    ...invalidList.slice(0, 4).map((e) => ({ epcCode: e.epcCode, tabLabel: 'Không hợp lệ' })),
    ...validSiblingList.slice(0, 2).map((e) => ({ epcCode: e.epcCode, tabLabel: 'Hợp lệ' })),
  ];

  const handleToggleSelectAll = () => {
    setSelectedIds((prev) =>
      toggleSelectAllVisibleIds(visibleInvalidCodes, prev)
    );
  };

  const handleToggleSelectOne = (epcCode: string) => {
    setSelectedIds((prev) => toggleSingleEpcSelection(epcCode, prev));
  };

  const handleRemoveSingle = (epcCode: string) => {
    removeInvalidEpcs([epcCode]);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(epcCode);
      return next;
    });
    showFeedback('success', 'Đã xóa 1 EPC lỗi.');
  };

  const handleConfirmBulkDelete = () => {
    const toDelete = visibleInvalidCodes.filter((code) =>
      selectedIds.has(code)
    );
    if (toDelete.length === 0) {
      setBulkDeleteConfirmOpen(false);
      return;
    }
    removeInvalidEpcs(toDelete);
    setSelectedIds(new Set());
    setBulkDeleteConfirmOpen(false);
    showFeedback('success', `Đã xóa ${toDelete.length} EPC lỗi.`);
  };

  const invalidSourceNode =
    invalidList.length === 0 ? '2458:4041' : '2458:3988';

  return (
    <MobileAppShell
      screenId="P3-INVALID-EPC-DETAIL"
      sourceNodeId={invalidSourceNode}
    >
      <AppHeader
        title="Danh sách EPC lỗi"
        subtitle={displaySkuCode}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại kết quả quét"
        sourceReference={invalidSourceNode}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[14px] pb-[96px]">
        <EpcInlineFeedbackToast feedback={feedback} />

        {/* Summary Card */}
        <section className="rounded-[14px] bg-white border border-[#E5E7EB] p-[16px] flex items-start justify-between gap-[10px]">
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-[#101828] break-words">
              {displaySkuCode}
            </p>
            <p className="mt-[2px] text-[13px] text-[#4A5565] break-words">
              {displaySkuName}
            </p>
            {remainingValidCount > 0 && (
              <p className="mt-[6px] text-[12px] font-medium text-[#008236] tabular-nums">
                Đang giữ nguyên {remainingValidCount} EPC hợp lệ
              </p>
            )}
          </div>
          <span className="shrink-0 px-[10px] py-[4px] rounded-full bg-[#FEE2E2] text-[#E7000B] text-[12px] font-semibold tabular-nums">
            {invalidList.length} EPC lỗi
          </span>
        </section>

        {/* Warning Banner — Hidden once invalidList.length === 0 (Section XXXI) */}
        {invalidList.length > 0 && (
          <div
            role="alert"
            className="rounded-[12px] bg-[#FEF2F2] border border-[#FFC9C9] px-[14px] py-[12px] flex items-start gap-[10px]"
          >
            <AlertTriangle
              size={18}
              className="text-[#E7000B] shrink-0 mt-[1px]"
              aria-hidden="true"
            />
            <p className="text-[13px] font-medium leading-[19px] text-[#82181A]">
              Phải xử lý tất cả EPC lỗi trước khi hoàn thành phiếu chuyển vị trí
            </p>
          </div>
        )}

        {/* Search + Bulk Selection + Invalid EPC List */}
        {invalidList.length === 0 ? (
          <div
            data-source-node-id="2458:4041"
            className="rounded-[14px] bg-white border border-[#B9F8CF] px-[16px] py-[32px] flex flex-col items-center text-center"
          >
            <CheckCircle2
              size={34}
              className="text-[#00A63E]"
              aria-hidden="true"
            />
            <p className="mt-[10px] text-[15px] font-semibold text-[#008236]">
              ✓ Đã xử lý hết EPC không hợp lệ.
            </p>
          </div>
        ) : (
          <>
            <div className="space-y-[10px]">
              <h2 className="text-[15px] font-semibold text-[#101828] tabular-nums">
                Danh sách EPC lỗi ({invalidList.length})
              </h2>

              <EpcListSearchBar
                value={searchQuery}
                onChange={setManualSearchQuery}
                searchMode={searchMode}
                onQrScanResult={applyQrSearchResult}
                qrCandidates={invalidQrCandidates}
                qrContextLabel={`${displaySkuCode} · Không hợp lệ`}
                onQrScannerOpenChange={setQrModalOpen}
                openQrTrigger={qrOpenToken}
                totalCount={invalidList.length}
                filteredCount={filteredInvalid.length}
                onOpenSortFilter={() => setSortFilterSheetOpen(true)}
                activeSortFilterCount={activeSortFilterCount}
                sortFilterActiveLabel={formatActiveEpcSortLabel(sortKey)}
                onResetSortFilter={resetSortAndFilters}
              />

              <EpcBulkSelectionBar
                visibleCount={visibleInvalidCodes.length}
                selectedCount={selectedVisibleCount}
                selectAllState={selectAllState}
                onToggleSelectAll={handleToggleSelectAll}
                onRequestBulkDelete={() => setBulkDeleteConfirmOpen(true)}
                hideInlineDeleteButton
              />
            </div>

            {filteredInvalid.length === 0 && hasFilterOrSearch ? (
              <EpcSearchEmptyState
                onClearSearch={() => {
                  clearSearch();
                  resetSortAndFilters();
                }}
                onRescanQr={requestOpenQrScanner}
                activeTabLabel="Không hợp lệ"
                siblingTabHint={
                  invalidSiblingHint
                    ? {
                        tabLabel: invalidSiblingHint.tabLabel,
                        onSwitchTab: handleClose,
                      }
                    : null
                }
              />
            ) : (
              <div className="space-y-[8px]">
                {filteredInvalid.map(({ item: epc, sequenceLabel }) => {
                  const checked = selectedIds.has(epc.epcCode);
                  return (
                    <div
                      key={epc.epcCode}
                      className="rounded-[14px] bg-white border border-[#FFC9C9] p-[12px] flex items-start gap-[8px]"
                    >
                      <EpcSelectionCheckbox
                        checked={checked}
                        onChange={() => handleToggleSelectOne(epc.epcCode)}
                        ariaLabel={`Chọn EPC lỗi ${epc.epcCode}`}
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-[6px] min-w-0">
                          <EpcSequenceBadge label={sequenceLabel} />
                          <p className="text-[13px] font-semibold font-mono text-[#101828] break-all min-w-0">
                            {epc.epcCode}
                          </p>
                        </div>
                        <p className="mt-[4px] text-[12px] font-medium text-[#E7000B] break-words">
                          Lý do:{' '}
                          {epc.validationReason ?? 'Không thể xác thực EPC'}
                        </p>
                      </div>

                      <div className="flex items-center gap-[4px] shrink-0">
                        <EpcCopyButton
                          epcCode={epc.epcCode}
                          onCopyFeedback={showFeedback}
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveSingle(epc.epcCode)}
                          aria-label={`Xóa EPC lỗi ${epc.epcCode}`}
                          className="w-[36px] h-[36px] shrink-0 rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] active:bg-[#FEE2E2] transition-colors cursor-pointer"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {/* R2.4 Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={
          [
            ...(invalidList.length > 0
              ? [
                  {
                    id: 'p3-invalid-bulk-delete',
                    label: `Xóa đã chọn (${selectedVisibleCount})`,
                    icon: <Trash2 className="w-[17px] h-[17px]" />,
                    onClick: () => setBulkDeleteConfirmOpen(true),
                    variant: 'destructive' as const,
                    disabled: selectedVisibleCount === 0,
                    disabledReason:
                      selectedVisibleCount === 0
                        ? 'Chọn ít nhất 1 EPC không hợp lệ để xóa'
                        : undefined,
                  },
                ]
              : []),
            {
              id: 'p3-invalid-close',
              label: 'Đóng',
              icon: <CloseIcon className="w-[17px] h-[17px]" />,
              onClick: handleClose,
              variant: 'dark' as const,
            },
          ] as FloatingActionItem[]
        }
        selectionBadgeCount={selectedVisibleCount}
        hidden={bulkDeleteConfirmOpen || qrModalOpen || sortFilterSheetOpen}
        sourceNodeId={invalidSourceNode}
      />

      <EpcSortFilterSheet
        open={sortFilterSheetOpen}
        onClose={() => setSortFilterSheetOpen(false)}
        sortOptions={invalidSortOptions}
        filterGroups={invalidFilterGroups}
        appliedSortKey={sortKey}
        appliedFilters={filters}
        onApply={applySortAndFilters}
      />

      <EpcBulkDeleteConfirmationDialog
        open={bulkDeleteConfirmOpen}
        selectedCount={selectedVisibleCount}
        onCancel={() => setBulkDeleteConfirmOpen(false)}
        onConfirm={handleConfirmBulkDelete}
      />
    </MobileAppShell>
  );
};
