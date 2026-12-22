import {
  AlertTriangle,
  Box,
  Building2,
  CheckCircle2,
  ChevronDown,
  DoorOpen,
  Layers,
  ScanLine,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  FloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import {
  createReturnToListFabAction,
  ReturnToListGuardDialog,
} from '../../../components/shared/ReturnToListControls';
import {
  evaluateReturnToListGuard,
  resolveModuleReturnDestination,
  ReturnToListGuardDecisionKind,
} from '../../../services/navigation/returnToListPolicy';
import { formatInvalidSkuRemovalSuccessToast } from '../../../services/utils/invalidSkuBulkRemovalUtils';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { LocationSkuPickerModal } from '../components/LocationSkuPickerModal';
import { LocationTransferResultPanel } from '../components/LocationTransferResultPanel';
import { P3_ROUTE_PATHS } from '../p3Routes';
import {
  getBinsForShelf,
  getP3ScopeLevelLabel,
  getRoomsForWarehouse,
  getShelvesForRoom,
} from '../services/locationHierarchyService';
import {
  computeP3UnscannedLocalSkus,
  groupP3RecordedEpcsBySku,
} from '../services/locationTransferValidation';
import { useLocationTransfer } from '../state/LocationTransferContext';

/**
 * Phase 08 Refinement #13 (REQ-01, REQ-02, REQ-03):
 * P3 Location Transfer Setup / Editor Screen (/locations/transfer/create).
 * - Flexible 4-level cascading Location Hierarchy: Kho -> Phòng -> Kệ -> Ô (NO hierarchy helper text).
 * - Standalone per-SKU section & standalone SKU dropdown removed; Search-to-add & Bulk SKU
 *   Management now live directly inside the "Chưa quét" tab of "Danh sách SKU cần chuyển".
 * - Manual Search-to-add SKU is strictly scoped to the selected location's canonical snapshot.
 */
export const LocationTransferSetupScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate }) => {
  const {
    dataset,
    selectedWarehouseId,
    selectedRoomId,
    selectedShelfId,
    selectedBinId,
    destinationScopeLevel,
    destinationLocationId,
    destinationLocationPath,
    destinationSnapshot,
    warehouseMovableCatalog,
    setManualWarehouse,
    setManualRoom,
    setManualShelf,
    setManualBin,
    localSelectedSkuIds,
    addLocalScanSkusBatch,
    removeLocalScanSku,
    removeLocalScanSkusBatch,
    prepareGlobalScan,
    prepareLocalScan,
    activeOperation,
    activeResultTab,
    setActiveResultTab,
    openEpcDetail,
    removeInvalidEpcs,
    discardActiveOperation,
    startNewLocationTransfer,
    toastMessage,
    showToast,
  } = useLocationTransfer();

  const [skuPickerOpen, setSkuPickerOpen] = useState(false);
  const [selectedUnscannedSkuIds, setSelectedUnscannedSkuIds] = useState<
    Set<string>
  >(() => new Set());
  const [pendingDestChange, setPendingDestChange] = useState<{
    action: () => void;
  } | null>(null);
  const [pendingSkuRemoval, setPendingSkuRemoval] = useState<{
    skuIds: string[];
    hasRecordedEpcs: boolean;
  } | null>(null);
  const [returnGuardKind, setReturnGuardKind] = useState<Exclude<
    ReturnToListGuardDecisionKind,
    'DIRECT_NAVIGATE'
  > | null>(null);
  const [invalidBulkModalOpen, setInvalidBulkModalOpen] = useState(false);

  const authorizedWarehouses = useMemo(
    () => [activeWarehouse],
    [activeWarehouse]
  );

  const rooms = useMemo(
    () =>
      selectedWarehouseId
        ? getRoomsForWarehouse(dataset, selectedWarehouseId)
        : [],
    [dataset, selectedWarehouseId]
  );

  const shelves = useMemo(
    () =>
      selectedWarehouseId && selectedRoomId
        ? getShelvesForRoom(dataset, selectedWarehouseId, selectedRoomId)
        : [],
    [dataset, selectedWarehouseId, selectedRoomId]
  );

  const bins = useMemo(
    () =>
      selectedWarehouseId && selectedShelfId
        ? getBinsForShelf(dataset, selectedWarehouseId, selectedShelfId)
        : [],
    [dataset, selectedWarehouseId, selectedShelfId]
  );

  const hasValidDestination = Boolean(
    destinationLocationId && destinationLocationPath
  );

  const grouping = useMemo(() => {
    if (!activeOperation) {
      return groupP3RecordedEpcsBySku([], [], {
        dataset,
        activeWarehouseId: activeWarehouse.id,
      });
    }
    return groupP3RecordedEpcsBySku(
      activeOperation.recordedValidEpcs,
      activeOperation.recordedInvalidEpcs,
      {
        dataset,
        activeWarehouseId: activeOperation.activeWarehouseId,
      }
    );
  }, [activeOperation, dataset, activeWarehouse.id]);

  const unscannedLocalSkus = useMemo(
    () =>
      computeP3UnscannedLocalSkus(
        dataset,
        localSelectedSkuIds,
        grouping,
        destinationSnapshot,
        warehouseMovableCatalog
      ),
    [
      dataset,
      localSelectedSkuIds,
      grouping,
      destinationSnapshot,
      warehouseMovableCatalog,
    ]
  );

  // Clear stale selections whenever destination, tab, or unscanned list changes
  useEffect(() => {
    const validIds = new Set(unscannedLocalSkus.map((s) => s.skuId));
    setSelectedUnscannedSkuIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [unscannedLocalSkus, destinationLocationId]);

  useEffect(() => {
    if (activeResultTab !== 'UNSCANNED' && selectedUnscannedSkuIds.size > 0) {
      setSelectedUnscannedSkuIds(new Set());
    }
  }, [activeResultTab, selectedUnscannedSkuIds.size]);

  const alreadyAddedSkuIds = useMemo(() => {
    const set = new Set<string>(localSelectedSkuIds);
    for (const g of grouping.allGroups) {
      if (g.skuId) set.add(g.skuId);
    }
    return Array.from(set);
  }, [localSelectedSkuIds, grouping.allGroups]);

  const guardDestinationChange = (applyChange: () => void) => {
    if (activeOperation || localSelectedSkuIds.length > 0) {
      setPendingDestChange({ action: applyChange });
      return;
    }
    applyChange();
  };

  const handleWarehouseChange = (value: string) => {
    const next = value || null;
    if (next === selectedWarehouseId) return;
    guardDestinationChange(() => setManualWarehouse(next));
  };

  const handleRoomChange = (value: string) => {
    const next = value || null;
    if (next === selectedRoomId) return;
    guardDestinationChange(() => setManualRoom(next));
  };

  const handleShelfChange = (value: string) => {
    const next = value || null;
    if (next === selectedShelfId) return;
    guardDestinationChange(() => setManualShelf(next));
  };

  const handleBinChange = (value: string) => {
    const next = value || null;
    if (next === selectedBinId) return;
    guardDestinationChange(() => setManualBin(next));
  };

  const handleOpenQrScanner = () => {
    guardDestinationChange(() => onNavigate(P3_ROUTE_PATHS.QR_SCANNER));
  };

  const handleStartGlobalScan = () => {
    if (!hasValidDestination) return;
    if (prepareGlobalScan(P3_ROUTE_PATHS.SETUP)) {
      onNavigate(P3_ROUTE_PATHS.EPC_SCANNER);
    }
  };

  const handleStartLocalScan = (skuId: string, skuCode: string) => {
    if (!hasValidDestination) return;
    if (prepareLocalScan(skuId, skuCode, P3_ROUTE_PATHS.SETUP)) {
      onNavigate(P3_ROUTE_PATHS.EPC_SCANNER);
    }
  };

  const handleConfirmAddSkus = (skuIds: string[]) => {
    const added = addLocalScanSkusBatch(skuIds);
    if (added > 0) {
      setActiveResultTab('UNSCANNED');
      showToast(`Đã thêm ${added} SKU vào danh sách cần chuyển.`);
    }
  };

  const checkAnyRecordedEpcsForSkus = (skuIds: readonly string[]): boolean => {
    if (!activeOperation) return false;
    const target = new Set(skuIds);
    return (
      activeOperation.recordedValidEpcs.some(
        (e) => e.skuId !== null && target.has(e.skuId)
      ) ||
      activeOperation.recordedInvalidEpcs.some(
        (e) => e.skuId !== null && target.has(e.skuId)
      )
    );
  };

  const handleRequestRemoveSingleSku = (skuId: string) => {
    const hasRecorded = checkAnyRecordedEpcsForSkus([skuId]);
    if (hasRecorded) {
      setPendingSkuRemoval({ skuIds: [skuId], hasRecordedEpcs: true });
      return;
    }
    removeLocalScanSku(skuId);
    setSelectedUnscannedSkuIds((prev) => {
      if (!prev.has(skuId)) return prev;
      const next = new Set(prev);
      next.delete(skuId);
      return next;
    });
    showToast('Đã xóa 1 SKU khỏi danh sách cần chuyển.');
  };

  const handleRequestBulkRemoveSkus = () => {
    const ids = Array.from(selectedUnscannedSkuIds);
    if (ids.length === 0) return;
    const hasRecorded = checkAnyRecordedEpcsForSkus(ids);
    setPendingSkuRemoval({ skuIds: ids, hasRecordedEpcs: hasRecorded });
  };

  const handleConfirmPendingSkuRemoval = () => {
    if (!pendingSkuRemoval) return;
    const { skuIds, hasRecordedEpcs } = pendingSkuRemoval;
    setPendingSkuRemoval(null);
    const removed = removeLocalScanSkusBatch(skuIds, {
      alsoRemoveRecordedEpcs: hasRecordedEpcs,
    });
    setSelectedUnscannedSkuIds(new Set());
    if (removed > 0) {
      showToast(`Đã xóa ${removed} SKU khỏi danh sách cần chuyển.`);
    }
  };

  const handleToggleSelectUnscannedSku = (skuId: string) => {
    setSelectedUnscannedSkuIds((prev) => {
      const next = new Set(prev);
      if (next.has(skuId)) {
        next.delete(skuId);
      } else {
        next.add(skuId);
      }
      return next;
    });
  };

  const handleToggleSelectAllUnscanned = (visibleIds: string[]) => {
    setSelectedUnscannedSkuIds((prev) => {
      const allSelected =
        visibleIds.length > 0 && visibleIds.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allSelected) {
        for (const id of visibleIds) next.delete(id);
      } else {
        for (const id of visibleIds) next.add(id);
      }
      return next;
    });
  };

  const handleRequestExitToList = () => {
    const hasWork = Boolean(
      activeOperation &&
        (activeOperation.recordedValidEpcs.length > 0 ||
          activeOperation.recordedInvalidEpcs.length > 0)
    );
    const decision = evaluateReturnToListGuard({
      lifecycle: 'NEW_WORKING',
      hasUncompletedWorkingSession: hasWork,
      canSaveDraft: false,
    });
    if (decision.kind === 'DIRECT_NAVIGATE') {
      startNewLocationTransfer();
      onNavigate(resolveModuleReturnDestination('P3'));
      return;
    }
    setReturnGuardKind(decision.kind);
  };

  const selectedBulkCount =
    activeResultTab === 'UNSCANNED' ? selectedUnscannedSkuIds.size : 0;

  const fabActions: FloatingActionItem[] = [
    ...(selectedBulkCount > 0
      ? [
          {
            id: 'p3-setup-bulk-remove-sku',
            label: `Xóa SKU đã chọn (${selectedBulkCount})`,
            icon: <Trash2 className="w-[17px] h-[17px]" />,
            onClick: handleRequestBulkRemoveSkus,
            variant: 'destructive' as const,
          },
        ]
      : []),
    ...(hasValidDestination &&
    destinationLocationId &&
    activeOperation &&
    (grouping.totalValidEpcCount > 0 || grouping.totalInvalidEpcCount > 0)
      ? [
          {
            id: 'p3-setup-continue',
            label: `Tiếp tục hoàn thành chuyển (${grouping.totalValidEpcCount} EPC hợp lệ)`,
            icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
            onClick: () => onNavigate(P3_ROUTE_PATHS.RESULTS),
            variant: 'primary' as const,
          },
        ]
      : []),
    createReturnToListFabAction(handleRequestExitToList, {
      id: 'p3-setup-return-to-list',
    }),
  ];

  const sourceNodeId = !hasValidDestination ? '2458:3047' : '2458:3244';

  return (
    <MobileAppShell screenId="P3-LOCATION-SETUP" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Tạo phiếu chuyển vị trí"
        subtitle={activeWarehouse.name}
        variant="submenu"
        onBack={handleRequestExitToList}
        backAriaLabel="Quay lại danh sách chuyển vị trí"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] pt-[16px] pb-[110px] space-y-[16px]">
        {/* SECTION 1: Flexible 4-Level Cascading Destination Selector (Kho -> Phòng -> Kệ -> Ô) */}
        <section aria-labelledby="p3-dest-heading" className="space-y-[10px]">
          <h2
            id="p3-dest-heading"
            className="text-[16px] font-semibold leading-[24px] text-[#101828]"
          >
            Thao tác với vị trí đích
          </h2>

          <p className="text-[14px] font-medium leading-[20px] text-[#364153]">
            Chọn Vị trí đích
          </p>

          <div className="space-y-[10px]">
            {/* Dropdown 01: Chọn Kho */}
            <div className="relative">
              <Building2
                size={18}
                className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 text-[#6A7282]"
                aria-hidden="true"
              />
              <select
                aria-label="Chọn Kho"
                value={selectedWarehouseId ?? ''}
                onChange={(e) => handleWarehouseChange(e.target.value)}
                className="w-full h-[46px] pl-[42px] pr-[38px] rounded-[14px] border border-[#E5E7EB] bg-white text-[15px] text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.04)] appearance-none focus:outline-none focus:border-[#155DFC] cursor-pointer"
              >
                <option value="">Chọn Kho</option>
                {authorizedWarehouses.map((wh) => (
                  <option key={wh.id} value={wh.id}>
                    {wh.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={18}
                className="pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 text-[#6A7282]"
                aria-hidden="true"
              />
            </div>

            {/* Dropdown 02: Chọn Phòng */}
            <div className="relative">
              <DoorOpen
                size={18}
                className={`pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 ${
                  selectedWarehouseId ? 'text-[#6A7282]' : 'text-[#99A1AF]'
                }`}
                aria-hidden="true"
              />
              <select
                aria-label="Chọn Phòng"
                value={selectedRoomId ?? ''}
                disabled={!selectedWarehouseId}
                onChange={(e) => handleRoomChange(e.target.value)}
                className={`w-full h-[46px] pl-[42px] pr-[38px] rounded-[14px] border text-[15px] appearance-none focus:outline-none ${
                  selectedWarehouseId
                    ? 'border-[#E5E7EB] bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:border-[#155DFC] cursor-pointer'
                    : 'border-[#E5E7EB] bg-[#F3F4F6] text-[#99A1AF] cursor-not-allowed'
                }`}
              >
                <option value="">Chọn Phòng</option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={18}
                className="pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 text-[#99A1AF]"
                aria-hidden="true"
              />
            </div>

            {/* Dropdown 03: Chọn Kệ */}
            <div className="relative">
              <Layers
                size={18}
                className={`pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 ${
                  selectedRoomId ? 'text-[#6A7282]' : 'text-[#99A1AF]'
                }`}
                aria-hidden="true"
              />
              <select
                aria-label="Chọn Kệ"
                value={selectedShelfId ?? ''}
                disabled={!selectedRoomId}
                onChange={(e) => handleShelfChange(e.target.value)}
                className={`w-full h-[46px] pl-[42px] pr-[38px] rounded-[14px] border text-[15px] appearance-none focus:outline-none ${
                  selectedRoomId
                    ? 'border-[#E5E7EB] bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:border-[#155DFC] cursor-pointer'
                    : 'border-[#E5E7EB] bg-[#F3F4F6] text-[#99A1AF] cursor-not-allowed'
                }`}
              >
                <option value="">Chọn Kệ (tùy chọn)</option>
                {shelves.map((shelf) => (
                  <option key={shelf.id} value={shelf.id}>
                    {shelf.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={18}
                className="pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 text-[#99A1AF]"
                aria-hidden="true"
              />
            </div>

            {/* Dropdown 04: Chọn Ô */}
            <div className="relative">
              <Box
                size={18}
                className={`pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 ${
                  selectedShelfId ? 'text-[#6A7282]' : 'text-[#99A1AF]'
                }`}
                aria-hidden="true"
              />
              <select
                aria-label="Chọn Ô"
                value={selectedBinId ?? ''}
                disabled={!selectedShelfId}
                onChange={(e) => handleBinChange(e.target.value)}
                className={`w-full h-[46px] pl-[42px] pr-[38px] rounded-[14px] border text-[15px] appearance-none focus:outline-none ${
                  selectedShelfId
                    ? 'border-[#E5E7EB] bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:border-[#155DFC] cursor-pointer'
                    : 'border-[#E5E7EB] bg-[#F3F4F6] text-[#99A1AF] cursor-not-allowed'
                }`}
              >
                <option value="">Chọn Ô (tùy chọn)</option>
                {bins.map((bin) => (
                  <option key={bin.id} value={bin.id}>
                    {bin.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={18}
                className="pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 text-[#99A1AF]"
                aria-hidden="true"
              />
            </div>
          </div>
        </section>

        {/* SECTION 2: Quét Vị trí đích */}
        <section className="space-y-[8px]">
          <p className="text-[14px] font-medium leading-[20px] text-[#364153]">
            Quét Vị trí đích
          </p>
          <button
            type="button"
            onClick={handleOpenQrScanner}
            className="w-full min-h-[42px] px-[16px] py-[8px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <ScanLine size={18} aria-hidden="true" />
            <span>Quét Vị trí đích</span>
          </button>
        </section>

        <hr className="border-t border-[#E5E7EB]" />

        {/* SECTION 3: Quét EPC để chuyển */}
        <section aria-labelledby="p3-scan-heading" className="space-y-[12px]">
          <h2
            id="p3-scan-heading"
            className="text-[16px] font-semibold leading-[24px] text-[#101828]"
          >
            Quét EPC để chuyển
          </h2>

          {!hasValidDestination ? (
            <div
              role="status"
              className="w-full rounded-[10px] bg-[#FFF7ED] border border-[#FED7AA] px-[12px] py-[10px] flex items-start gap-[8px] text-[#C2410C]"
            >
              <AlertTriangle
                size={18}
                className="shrink-0 mt-[1px]"
                aria-hidden="true"
              />
              <span className="text-[13px] font-medium leading-[19px]">
                {selectedWarehouseId
                  ? 'Vui lòng chọn vị trí đích cụ thể dưới cấp Kho (Phòng, Kệ hoặc Ô) trước khi thêm SKU hoặc quét EPC'
                  : 'Chưa chọn vị trí đích → Không cho quét EPC'}
              </span>
            </div>
          ) : (
            <div
              role="status"
              className="w-full rounded-[10px] bg-[#F0FDF4] border border-[#B9F8CF] px-[12px] py-[10px] flex items-start gap-[8px] text-[#016630]"
            >
              <CheckCircle2
                size={18}
                className="shrink-0 mt-[1px] text-[#00A63E]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#008236]">
                  Vị trí đích · Cấp{' '}
                  {getP3ScopeLevelLabel(destinationScopeLevel ?? undefined)}
                </p>
                <p className="mt-[2px] text-[13px] font-semibold leading-[19px] break-words">
                  {destinationLocationPath}
                </p>
              </div>
            </div>
          )}

          {/* Global Scan */}
          <div
            className={`space-y-[6px] transition-opacity ${
              hasValidDestination ? 'opacity-100' : 'opacity-45'
            }`}
          >
            <h3 className="text-[14px] font-semibold leading-[20px] text-[#101828]">
              Quét hàng loạt
            </h3>
            <button
              type="button"
              disabled={!hasValidDestination}
              onClick={handleStartGlobalScan}
              className={`w-full min-h-[42px] px-[16px] py-[8px] rounded-[10px] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors ${
                hasValidDestination
                  ? 'bg-[#00A63E] hover:bg-[#008236] cursor-pointer'
                  : 'bg-[#00A63E] cursor-not-allowed'
              }`}
            >
              <ScanLine size={18} aria-hidden="true" />
              <span>Quét chung (Global Scan)</span>
            </button>
            <p className="text-[12px] leading-[16px] text-[#6A7282]">
              Quét tất cả EPC, hệ thống sẽ nhóm theo SKU sau
            </p>
          </div>
        </section>

        {/* SECTION 4: Unified 3-Tab "Danh sách SKU cần chuyển" with Bulk SKU Management in Chưa quét */}
        {hasValidDestination && destinationLocationId && (
          <>
            <hr className="border-t border-[#E5E7EB]" />

            <LocationTransferResultPanel
              destinationKey={`${activeWarehouse.id}::${destinationLocationId}`}
              grouping={grouping}
              unscannedLocalSkus={unscannedLocalSkus}
              activeTab={activeResultTab}
              onTabChange={setActiveResultTab}
              onOpenGroupDetail={(group) => {
                openEpcDetail({
                  skuKey: group.skuKey,
                  mode: group.invalidCount > 0 ? 'INVALID' : 'VALID',
                  originPath: P3_ROUTE_PATHS.SETUP,
                });
                onNavigate(P3_ROUTE_PATHS.EPC_DETAIL);
              }}
              onOpenUnscannedSkuDetail={(sku) => {
                openEpcDetail({
                  skuKey: sku.skuId,
                  mode: 'UNSCANNED',
                  originPath: P3_ROUTE_PATHS.SETUP,
                });
                onNavigate(P3_ROUTE_PATHS.EPC_DETAIL);
              }}
              onStartLocalScan={handleStartLocalScan}
              onRemoveLocalSku={handleRequestRemoveSingleSku}
              allowLocalScan
              allowBulkSkuManagement
              onOpenAddSkuPicker={() => setSkuPickerOpen(true)}
              selectedUnscannedSkuIds={selectedUnscannedSkuIds}
              onToggleSelectUnscannedSku={handleToggleSelectUnscannedSku}
              onToggleSelectAllUnscanned={handleToggleSelectAllUnscanned}
              allowBulkInvalidRemoval
              preservedExpectedSkuIds={localSelectedSkuIds}
              onBulkRemoveInvalidEpcs={(epcCodes, impact) => {
                removeInvalidEpcs(epcCodes);
                showToast(
                  formatInvalidSkuRemovalSuccessToast(
                    impact.invalidEpcToDeleteCount,
                    impact.retainedValidEpcCount
                  )
                );
              }}
              onInvalidBulkModalOpenChange={setInvalidBulkModalOpen}
              sectionTitle="Danh sách SKU cần chuyển"
            />
          </>
        )}
      </main>

      {/* Global Floating Action Menu */}
      <GlobalFloatingActionMenu
        actions={fabActions}
        selectionBadgeCount={selectedBulkCount}
        hidden={
          skuPickerOpen ||
          Boolean(pendingDestChange) ||
          Boolean(pendingSkuRemoval) ||
          Boolean(returnGuardKind) ||
          invalidBulkModalOpen
        }
        ariaLabel="Thao tác chuyển vị trí"
      />

      {/* Multi-Select Warehouse-Scoped Movable SKU Picker Modal */}
      <LocationSkuPickerModal
        open={skuPickerOpen}
        movableCatalog={warehouseMovableCatalog}
        snapshot={destinationSnapshot}
        alreadyAddedSkuIds={alreadyAddedSkuIds}
        onClose={() => setSkuPickerOpen(false)}
        onConfirmAdd={handleConfirmAddSkus}
      />

      {/* Confirm Destination Change when Selected SKUs or Active Scans exist */}
      <TransferConfirmationDialog
        open={Boolean(pendingDestChange)}
        title="Đổi vị trí đích?"
        description="Đổi vị trí đích sẽ xóa danh sách SKU đã chọn và kết quả quét chưa hoàn thành hiện tại. Bạn có chắc muốn tiếp tục?"
        confirmLabel="Đổi vị trí"
        cancelLabel="Giữ nguyên"
        confirmTone="danger"
        onCancel={() => setPendingDestChange(null)}
        onConfirm={() => {
          const action = pendingDestChange?.action;
          setPendingDestChange(null);
          action?.();
        }}
      />

      {/* Confirm Bulk / Recorded SKU Removal */}
      <TransferConfirmationDialog
        open={Boolean(pendingSkuRemoval)}
        title={`Xóa ${pendingSkuRemoval?.skuIds.length ?? 0} SKU đã chọn?`}
        description={
          pendingSkuRemoval?.hasRecordedEpcs
            ? 'Một số SKU đã chọn có EPC đã ghi nhận trong phiên tạm này. Xác nhận xóa sẽ gỡ bỏ cả các EPC tạm liên quan (không ảnh hưởng dữ liệu gốc).'
            : 'Các SKU đã chọn sẽ được gỡ khỏi danh sách SKU cần chuyển trong tab Chưa quét.'
        }
        confirmLabel="Xóa SKU"
        cancelLabel="Hủy"
        confirmTone="danger"
        onCancel={() => setPendingSkuRemoval(null)}
        onConfirm={handleConfirmPendingSkuRemoval}
      />

      {/* Return to List Guard Dialog */}
      <ReturnToListGuardDialog
        open={Boolean(returnGuardKind)}
        kind={returnGuardKind}
        canSaveDraft={false}
        customTitle="Về danh sách Chuyển vị trí?"
        customDescription="Kết quả quét chuyển vị trí hiện tại chưa được hoàn thành. Nếu quay về ngay bây giờ, dữ liệu quét tạm sẽ bị hủy."
        discardAndReturnLabel="Rời đi & Về danh sách"
        onStay={() => setReturnGuardKind(null)}
        onDiscardAndReturn={() => {
          setReturnGuardKind(null);
          discardActiveOperation();
          startNewLocationTransfer();
          onNavigate(resolveModuleReturnDestination('P3'));
        }}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[90px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-[0_8px_24px_rgba(16,24,40,0.28)] text-center"
        >
          {toastMessage}
        </div>
      )}
    </MobileAppShell>
  );
};
