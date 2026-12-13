import {
  Box,
  CheckCircle2,
  ChevronDown,
  DoorOpen,
  Info,
  Layers,
  MapPin,
  ScanLine,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { StocktakeSkuAnalysisGroup } from '../../../domain/models/stocktake';
import {
  getBinsForShelf,
  getRoomsForWarehouse,
  getShelvesForRoom,
  resolveLeafLocationHierarchy,
} from '../../location-transfer/services/locationHierarchyService';
import { StocktakeResultTabsPanel } from '../components/StocktakeResultTabsPanel';
import { P5_ROUTE_PATHS } from '../p5Routes';
import { buildLiveLocationInventoryPreview } from '../services/stocktakeSkuReadModel';
import { useStocktake } from '../state/StocktakeContext';

/**
 * Create Stocktake Setup Screen (Sections XIV & XV — Sources 2459:160, 2459:250).
 * - Multi-location selection via Room -> Shelf -> Bin dropdowns OR QR scanner.
 * - Deduplicated canonical selectedCreateLocationIds list with removal before Tạo Phiếu.
 * - Captures immutable expected inventory snapshot when Tạo Phiếu is pressed.
 */
export const StocktakeCreateScreen: React.FC<ModuleRouteRendererProps> = ({
  activeWarehouse,
  onNavigate,
  onBack,
}) => {
  const {
    dataset,
    selectedCreateLocationIds,
    addCreateLocationId,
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

  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [selectedShelfId, setSelectedShelfId] = useState<string>('');
  const [selectedBinId, setSelectedBinId] = useState<string>('');
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  const rooms = useMemo(
    () => getRoomsForWarehouse(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  const shelves = useMemo(
    () => getShelvesForRoom(dataset, activeWarehouse.id, selectedRoomId || null),
    [dataset, activeWarehouse.id, selectedRoomId]
  );

  const bins = useMemo(
    () => getBinsForShelf(dataset, activeWarehouse.id, selectedShelfId || null),
    [dataset, activeWarehouse.id, selectedShelfId]
  );

  const resolvedSelectedLocations = useMemo(() => {
    return selectedCreateLocationIds
      .map((id) => ({
        id,
        hierarchy: resolveLeafLocationHierarchy(dataset, id),
      }))
      .filter(
        (item): item is { id: string; hierarchy: NonNullable<typeof item.hierarchy> } =>
          Boolean(item.hierarchy)
      );
  }, [selectedCreateLocationIds, dataset]);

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

  const handleRoomChange = (roomId: string) => {
    setSelectedRoomId(roomId);
    setSelectedShelfId('');
    setSelectedBinId('');
    setInlineNotice(null);
  };

  const handleShelfChange = (shelfId: string) => {
    setSelectedShelfId(shelfId);
    setSelectedBinId('');
    setInlineNotice(null);
  };

  const handleBinChange = (binId: string) => {
    setSelectedBinId(binId);
    setInlineNotice(null);
    if (!binId) return;

    const res = addCreateLocationId(binId);
    if (!res.added) {
      setInlineNotice(res.errorMessage ?? 'Không thể thêm vị trí này.');
    } else {
      // Reset dropdowns cleanly so user can immediately pick additional bins
      setSelectedRoomId('');
      setSelectedShelfId('');
      setSelectedBinId('');
    }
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
        {/* SECTION 01: Thao tác với vị trí đích */}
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
            {/* Chọn Phòng */}
            <div className="relative">
              <DoorOpen
                size={18}
                className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 text-[#6A7282]"
                aria-hidden="true"
              />
              <select
                aria-label="Chọn Phòng"
                value={selectedRoomId}
                onChange={(e) => handleRoomChange(e.target.value)}
                className="w-full h-[46px] pl-[42px] pr-[38px] rounded-[14px] border border-[#E5E7EB] bg-white text-[15px] text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.04)] appearance-none focus:outline-none focus:border-[#155DFC] cursor-pointer"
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
                className="pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 text-[#6A7282]"
                aria-hidden="true"
              />
            </div>

            {/* Chọn Kệ */}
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
                className="pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 text-[#99A1AF]"
                aria-hidden="true"
              />
            </div>

            {/* Chọn Ô */}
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
                    {selectedCreateLocationIds.includes(bin.id)
                      ? ' (Đã chọn)'
                      : ''}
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

          {inlineNotice && (
            <p className="text-[12px] font-medium text-[#BB4D00]">
              {inlineNotice}
            </p>
          )}

          <p className="text-[12px] leading-[16px] text-[#6A7282]">
            Chọn từ cấu trúc phân cấp: Chi nhánh &gt; Phòng &gt; Kệ &gt; Ô
          </p>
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

        {/* SECTION 03: Vị trí cần kiểm (N) */}
        <section className="space-y-[10px]">
          <h2 className="text-[15px] font-semibold leading-[22px] text-[#101828] tabular-nums">
            Vị trí cần kiểm ({resolvedSelectedLocations.length})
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
              {resolvedSelectedLocations.map(({ id, hierarchy }) => {
                const isViewed = id === effectivePreviewLocationId;
                return (
                  <div
                    key={id}
                    className={`rounded-[10px] border bg-white px-[14px] py-[12px] flex items-center justify-between gap-[10px] transition-colors ${
                      isViewed
                        ? 'border-[#155DFC] ring-1 ring-[#155DFC]/15'
                        : 'border-[#BEDBFF]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setCreatePreviewLocationId(id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <span className="block text-[14px] font-medium text-[#101828] break-words">
                        {hierarchy.fullPath}
                      </span>
                      {resolvedSelectedLocations.length > 1 && isViewed && (
                        <span className="mt-[2px] inline-block text-[11px] font-semibold text-[#155DFC]">
                          Đang xem trước tồn kho dự kiến
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCreateLocationId(id)}
                      aria-label={`Xóa vị trí ${hierarchy.fullPath}`}
                      className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] shrink-0 transition-colors cursor-pointer"
                    >
                      <Trash2 size={18} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* SECTION 03B (Góp ý #1.1 — HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0): Live Pre-Create 3-Tab Preview */}
        {resolvedSelectedLocations.length > 0 && liveLocationPreview && (
          <StocktakeResultTabsPanel
            mode="CREATE_PREVIEW"
            sectionTitle="Danh sách SKU dự kiến"
            locations={resolvedSelectedLocations.map(({ id, hierarchy }) => ({
              locationId: id,
              binName: hierarchy.binName,
              locationPathSnapshot: hierarchy.fullPath,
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
            Hệ thống sẽ tạo phiếu và lấy Snapshot tồn kho dự kiến trong các vị
            trí đã chọn
          </p>
        </div>
      </main>

      {/* R2.4 Global Floating Action Menu — Tạo Phiếu */}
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
              ? 'Vui lòng chọn ít nhất 1 vị trí để tạo phiếu kiểm kê'
              : undefined,
          },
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
