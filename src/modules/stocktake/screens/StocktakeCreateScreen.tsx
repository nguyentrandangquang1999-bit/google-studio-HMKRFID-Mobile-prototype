import {
  Box,
  Building2,
  CheckCircle2,
  ChevronDown,
  DoorOpen,
  Info,
  Layers,
  MapPin,
  ScanLine,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import {
  buildWarehouseScopeLocationId,
  StocktakeSkuAnalysisGroup,
} from '../../../domain/models/stocktake';
import {
  getBinsForShelf,
  getRoomsForWarehouse,
  getShelvesForRoom,
} from '../../location-transfer/services/locationHierarchyService';
import { StocktakeResultTabsPanel } from '../components/StocktakeResultTabsPanel';
import { P5_ROUTE_PATHS } from '../p5Routes';
import { buildLiveLocationInventoryPreview } from '../services/stocktakeSkuReadModel';
import {
  getStocktakeScopeLevelLabel,
  resolveStocktakeLocationScope,
} from '../services/stocktakeSnapshotService';
import { useStocktake } from '../state/StocktakeContext';

/**
 * Create Stocktake Setup Screen (Phase 08 Refinement #12 — REQ-01 & REQ-02).
 * - Flexible 4-level cascading Location Hierarchy: Kho -> Phòng -> Kệ -> Ô.
 * - Initial state: Kho enabled; Phòng, Kệ, Ô disabled until parent is selected.
 * - User may create a Stocktake Document at ANY level (Kho / Phòng / Kệ / Ô).
 * - 1 Stocktake Document = 1 Active Location Scope (deepest selected level).
 * - Live Pre-Create Snapshot SKU Preview updates immediately with active scope;
 *   official Frozen Snapshot is captured only when "Tạo Phiếu" is pressed.
 */
export const StocktakeCreateScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    selectedCreateLocationIds,
    setCreateLocationScope,
    removeCreateLocationId,
    submitCreateStocktake,
    createPreviewLocationId,
    setCreatePreviewLocationId,
    createPreviewTab,
    setCreatePreviewTab,
    openEpcDetail,
    toastMessage,
    showToast,
  } = useStocktake();

  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [selectedShelfId, setSelectedShelfId] = useState<string>('');
  const [selectedBinId, setSelectedBinId] = useState<string>('');
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  // Sync cascading dropdowns whenever selectedCreateLocationIds changes externally (e.g. QR scan or warehouse switch)
  const activeScopeId = selectedCreateLocationIds[0] ?? null;

  useEffect(() => {
    if (!activeScopeId) {
      setSelectedWarehouseId('');
      setSelectedRoomId('');
      setSelectedShelfId('');
      setSelectedBinId('');
      return;
    }
    const resolved = resolveStocktakeLocationScope(
      dataset,
      activeWarehouse.id,
      activeScopeId
    );
    if (!resolved.valid) {
      setSelectedWarehouseId('');
      setSelectedRoomId('');
      setSelectedShelfId('');
      setSelectedBinId('');
      return;
    }
    setSelectedWarehouseId(resolved.warehouseId ?? activeWarehouse.id);
    setSelectedRoomId(resolved.roomId ?? '');
    setSelectedShelfId(resolved.shelfId ?? '');
    setSelectedBinId(resolved.binId ?? '');
  }, [activeScopeId, activeWarehouse.id, dataset]);

  const authorizedWarehouses = useMemo(() => {
    // Strictly constrained to authorized active warehouse context
    return [activeWarehouse];
  }, [activeWarehouse]);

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

  const resolvedSelectedLocations = useMemo(() => {
    return selectedCreateLocationIds
      .map((id) => ({
        id,
        scope: resolveStocktakeLocationScope(dataset, activeWarehouse.id, id),
      }))
      .filter(
        (
          item
        ): item is {
          id: string;
          scope: ReturnType<typeof resolveStocktakeLocationScope> & {
            valid: true;
            scopeId: string;
            displayName: string;
            fullPath: string;
          };
        } =>
          Boolean(
            item.scope.valid &&
              item.scope.scopeId &&
              item.scope.displayName &&
              item.scope.fullPath
          )
      );
  }, [selectedCreateLocationIds, dataset, activeWarehouse.id]);

  const effectivePreviewLocationId = useMemo(() => {
    if (resolvedSelectedLocations.length === 0) return null;
    if (
      createPreviewLocationId &&
      resolvedSelectedLocations.some((l) => l.id === createPreviewLocationId)
    ) {
      return createPreviewLocationId;
    }
    return resolvedSelectedLocations[0].id;
  }, [resolvedSelectedLocations, createPreviewLocationId]);

  const liveLocationPreview = useMemo(() => {
    if (!effectivePreviewLocationId) return null;
    return buildLiveLocationInventoryPreview(
      dataset,
      activeWarehouse.id,
      effectivePreviewLocationId
    );
  }, [dataset, activeWarehouse.id, effectivePreviewLocationId]);

  const handleOpenPreviewSkuDetail = (group: StocktakeSkuAnalysisGroup) => {
    if (!effectivePreviewLocationId) return;
    openEpcDetail({
      origin: 'CREATE_PREVIEW',
      stocktakeId: 'CREATE_PREVIEW',
      locationId: effectivePreviewLocationId,
      skuKey: group.skuKey,
      isLocationScanned: false,
      initialTab: 'EXPECTED',
    });
    onNavigate(P5_ROUTE_PATHS.EPC_DETAIL);
  };

  const applyScopeSelection = (nextScopeId: string | null) => {
    setInlineNotice(null);
    const res = setCreateLocationScope(nextScopeId);
    if (!res.applied) {
      setInlineNotice(res.errorMessage ?? 'Không thể chọn phạm vi kiểm kê này.');
    }
  };

  const handleWarehouseChange = (warehouseId: string) => {
    setSelectedWarehouseId(warehouseId);
    setSelectedRoomId('');
    setSelectedShelfId('');
    setSelectedBinId('');
    if (!warehouseId) {
      applyScopeSelection(null);
      return;
    }
    applyScopeSelection(buildWarehouseScopeLocationId(warehouseId));
  };

  const handleRoomChange = (roomId: string) => {
    setSelectedRoomId(roomId);
    setSelectedShelfId('');
    setSelectedBinId('');
    if (!roomId) {
      applyScopeSelection(
        selectedWarehouseId
          ? buildWarehouseScopeLocationId(selectedWarehouseId)
          : null
      );
      return;
    }
    applyScopeSelection(roomId);
  };

  const handleShelfChange = (shelfId: string) => {
    setSelectedShelfId(shelfId);
    setSelectedBinId('');
    if (!shelfId) {
      applyScopeSelection(
        selectedRoomId ||
          (selectedWarehouseId
            ? buildWarehouseScopeLocationId(selectedWarehouseId)
            : null)
      );
      return;
    }
    applyScopeSelection(shelfId);
  };

  const handleBinChange = (binId: string) => {
    setSelectedBinId(binId);
    if (!binId) {
      applyScopeSelection(
        selectedShelfId ||
          selectedRoomId ||
          (selectedWarehouseId
            ? buildWarehouseScopeLocationId(selectedWarehouseId)
            : null)
      );
      return;
    }
    applyScopeSelection(binId);
  };

  const handleRemoveSelectedScope = (scopeId: string) => {
    removeCreateLocationId(scopeId);
    setSelectedWarehouseId('');
    setSelectedRoomId('');
    setSelectedShelfId('');
    setSelectedBinId('');
    setInlineNotice(null);
  };

  const handleCreateStocktake = () => {
    if (resolvedSelectedLocations.length === 0) return;
    const res = submitCreateStocktake();
    if (!res.success || !res.document) {
      showToast(res.errorMessage ?? 'Không thể tạo phiếu kiểm kê.');
      return;
    }
    onNavigate(P5_ROUTE_PATHS.DETAIL);
  };

  const canCreate = resolvedSelectedLocations.length > 0;
  const sourceNodeId = canCreate ? '2459:250' : '2459:160';

  return (
    <MobileAppShell screenId="P5-STOCKTAKE-CREATE" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Tạo phiếu kiểm"
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại danh sách phiếu kiểm"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] pb-[104px] space-y-[16px]">
        {/* SECTION 01: Thao tác với vị trí đích (Kho -> Phòng -> Kệ -> Ô) */}
        <section aria-labelledby="p5-loc-heading" className="space-y-[10px]">
          <h2
            id="p5-loc-heading"
            className="text-[16px] font-semibold leading-[24px] text-[#101828]"
          >
            Thao tác với vị trí đích
          </h2>

          <p className="text-[14px] font-medium leading-[20px] text-[#364153]">
            Chọn Vị trí đích
          </p>

          <div className="space-y-[10px]">
            {/* Chọn Kho (Enabled initially, strictly authorized active warehouse) */}
            <div className="relative">
              <Building2
                size={18}
                className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 text-[#6A7282]"
                aria-hidden="true"
              />
              <select
                aria-label="Chọn Kho"
                value={selectedWarehouseId}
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

            {/* Chọn Phòng (Disabled until Kho is selected) */}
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
                value={selectedRoomId}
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
                className={`pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 ${
                  selectedWarehouseId ? 'text-[#6A7282]' : 'text-[#99A1AF]'
                }`}
                aria-hidden="true"
              />
            </div>

            {/* Chọn Kệ (Disabled until Phòng is selected) */}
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
                value={selectedShelfId}
                disabled={!selectedRoomId}
                onChange={(e) => handleShelfChange(e.target.value)}
                className={`w-full h-[46px] pl-[42px] pr-[38px] rounded-[14px] border text-[15px] appearance-none focus:outline-none ${
                  selectedRoomId
                    ? 'border-[#E5E7EB] bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:border-[#155DFC] cursor-pointer'
                    : 'border-[#E5E7EB] bg-[#F3F4F6] text-[#99A1AF] cursor-not-allowed'
                }`}
              >
                <option value="">Chọn Kệ</option>
                {shelves.map((shelf) => (
                  <option key={shelf.id} value={shelf.id}>
                    {shelf.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={18}
                className={`pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 ${
                  selectedRoomId ? 'text-[#6A7282]' : 'text-[#99A1AF]'
                }`}
                aria-hidden="true"
              />
            </div>

            {/* Chọn Ô (Disabled until Kệ is selected) */}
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
                value={selectedBinId}
                disabled={!selectedShelfId}
                onChange={(e) => handleBinChange(e.target.value)}
                className={`w-full h-[46px] pl-[42px] pr-[38px] rounded-[14px] border text-[15px] appearance-none focus:outline-none ${
                  selectedShelfId
                    ? 'border-[#E5E7EB] bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:border-[#155DFC] cursor-pointer'
                    : 'border-[#E5E7EB] bg-[#F3F4F6] text-[#99A1AF] cursor-not-allowed'
                }`}
              >
                <option value="">Chọn Ô</option>
                {bins.map((bin) => (
                  <option key={bin.id} value={bin.id}>
                    {bin.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={18}
                className={`pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 ${
                  selectedShelfId ? 'text-[#6A7282]' : 'text-[#99A1AF]'
                }`}
                aria-hidden="true"
              />
            </div>
          </div>

          {inlineNotice && (
            <p className="text-[12px] font-medium text-[#BB4D00]">
              {inlineNotice}
            </p>
          )}
        </section>

        {/* SECTION 02: Quét Vị trí đích */}
        <section className="space-y-[8px]">
          <p className="text-[14px] font-medium leading-[20px] text-[#364153]">
            Quét Vị trí đích
          </p>
          <button
            type="button"
            onClick={() => onNavigate(P5_ROUTE_PATHS.QR_SCANNER)}
            className="w-full min-h-[40px] px-[16px] py-[8px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
          >
            <ScanLine size={18} aria-hidden="true" />
            <span>Quét Vị trí đích</span>
          </button>
        </section>

        <hr className="border-t border-[#E5E7EB]" />

        {/* SECTION 03: Vị trí cần kiểm (Single Active Location Scope — no fixed "(1)" count) */}
        <section className="space-y-[10px]">
          <h2 className="text-[15px] font-semibold leading-[22px] text-[#101828]">
            Vị trí cần kiểm
          </h2>

          {resolvedSelectedLocations.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white px-[16px] py-[32px] flex flex-col items-center text-center">
              <MapPin
                size={36}
                strokeWidth={1.5}
                className="text-[#99A1AF]"
                aria-hidden="true"
              />
              <p className="mt-[10px] text-[14px] font-semibold text-[#364153]">
                Chưa chọn vị trí nào
              </p>
              <p className="mt-[4px] text-[12px] text-[#6A7282]">
                Hãy chọn hoặc quét vị trí bạn nha!
              </p>
            </div>
          ) : (
            <div className="space-y-[8px]">
              {resolvedSelectedLocations.map(({ id, scope }) => (
                <div
                  key={id}
                  className="rounded-[12px] border border-[#155DFC] ring-1 ring-[#155DFC]/15 bg-white px-[14px] py-[12px] flex items-center justify-between gap-[10px]"
                >
                  <div className="flex-1 min-w-0">
                    <span className="inline-block text-[11px] font-semibold text-[#1447E6] uppercase tracking-wide">
                      Cấp {getStocktakeScopeLevelLabel(scope.scopeLevel)}
                    </span>
                    <span className="mt-[2px] block text-[14px] font-medium text-[#101828] break-words leading-[20px]">
                      {scope.fullPath}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveSelectedScope(id)}
                    aria-label={`Xóa vị trí ${scope.fullPath}`}
                    className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] shrink-0 transition-colors cursor-pointer"
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* SECTION 03B: Live Pre-Create 3-Tab Snapshot Preview (REQ-02: hide redundant 'Vị trí đang xem') */}
        {resolvedSelectedLocations.length > 0 && liveLocationPreview && (
          <StocktakeResultTabsPanel
            mode="CREATE_PREVIEW"
            sectionTitle="Danh sách SKU dự kiến"
            hideLocationContext={true}
            locations={resolvedSelectedLocations.map(({ id, scope }) => ({
              locationId: id,
              binName: scope.displayName,
              locationPathSnapshot: scope.fullPath,
            }))}
            viewedLocationId={liveLocationPreview.locationId}
            onChangeViewedLocation={(locId) => {
              setCreatePreviewLocationId(locId);
              setCreatePreviewTab('UNSCANNED');
            }}
            activeTab={createPreviewTab}
            onChangeTab={setCreatePreviewTab}
            unscannedGroups={liveLocationPreview.unscannedGroups}
            validGroups={liveLocationPreview.validGroups}
            invalidGroups={liveLocationPreview.invalidGroups}
            expectedEpcCount={liveLocationPreview.expectedEpcCount}
            isLocationScanned={false}
            onSelectSkuGroup={handleOpenPreviewSkuDetail}
          />
        )}

        {/* SECTION 04: Snapshot Info Banner */}
        <div
          role="note"
          className="rounded-[12px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[12px] flex items-start gap-[10px] text-[#1C398E]"
        >
          <Info
            size={18}
            className="shrink-0 mt-[1px] text-[#1447E6]"
            aria-hidden="true"
          />
          <p className="text-[13px] leading-[19px]">
            Hệ thống sẽ tạo phiếu và chốt Snapshot tồn kho dự kiến trong phạm vi
            vị trí đã chọn
          </p>
        </div>
      </main>

      {/* R2.4 + Refinement #09 Global Floating Action Menu — Tạo Phiếu + Về danh sách */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'p5-create-stocktake',
            label: 'Tạo Phiếu',
            icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
            onClick: handleCreateStocktake,
            variant: 'primary',
            disabled: !canCreate,
            disabledReason: !canCreate
              ? 'Vui lòng chọn phạm vi vị trí để tạo phiếu kiểm kê'
              : undefined,
          },
          createReturnToListFabAction(
            () => onNavigate(P5_ROUTE_PATHS.LIST),
            { id: 'p5-create-return-to-list' }
          ),
        ]}
        ariaLabel="Thao tác tạo phiếu kiểm kê"
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[86px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-lg text-center"
        >
          {toastMessage}
        </div>
      )}
    </MobileAppShell>
  );
};
