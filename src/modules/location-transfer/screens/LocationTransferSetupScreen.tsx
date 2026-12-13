import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  DoorOpen,
  Layers,
  ScanLine,
  Search,
  X,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { AppHeader } from '../../../components/shared/AppHeader';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { TransferConfirmationDialog } from '../../transfer-out/components/TransferConfirmationDialog';
import { LocationTransferResultPanel } from '../components/LocationTransferResultPanel';
import { P3_ROUTE_PATHS } from '../p3Routes';
import {
  getBinsForShelf,
  getRoomsForWarehouse,
  getShelvesForRoom,
} from '../services/locationHierarchyService';
import {
  computeP3UnscannedLocalSkus,
  getEligibleLocalScanSkus,
  groupP3RecordedEpcsBySku,
} from '../services/locationTransferValidation';
import { useLocationTransfer } from '../state/LocationTransferContext';

const ILLUSTRATIVE_DISABLED_SKUS = ['SKU-A', 'SKU-B', 'SKU-C'] as const;

/**
 * P3 Location Transfer Setup Screen (Section XI — Nodes 2458:3047, 2458:3244, 2458:4294, 2458:3349, 2458:4175).
 * - Hierarchical dropdown selection (Phòng -> Kệ -> Ô) strictly scoped to activeWarehouse.
 * - Full-width blue "Quét Vị trí đích" QR button.
 * - Blocks Global & Local RFID scanning until a valid leaf BIN destination is selected.
 * - Supports searchable RFID SKU selector + selected SKU cards for Local Scan.
 */
export const LocationTransferSetupScreen: React.FC<
  ModuleRouteRendererProps
> = ({ activeWarehouse, onNavigate, onBack }) => {
  const {
    dataset,
    selectedRoomId,
    selectedShelfId,
    selectedBinId,
    destinationLocationId,
    destinationLocationPath,
    setManualRoom,
    setManualShelf,
    setManualBin,
    localSelectedSkuIds,
    addLocalScanSku,
    removeLocalScanSku,
    prepareGlobalScan,
    prepareLocalScan,
    activeOperation,
    activeResultTab,
    setActiveResultTab,
    openEpcDetail,
    toastMessage,
  } = useLocationTransfer();

  const [skuSearchQuery, setSkuSearchQuery] = useState('');
  const [skuDropdownOpen, setSkuDropdownOpen] = useState(false);
  const [pendingDestChange, setPendingDestChange] = useState<{
    action: () => void;
  } | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const rooms = useMemo(
    () => getRoomsForWarehouse(dataset, activeWarehouse.id),
    [dataset, activeWarehouse.id]
  );

  const shelves = useMemo(
    () => getShelvesForRoom(dataset, activeWarehouse.id, selectedRoomId),
    [dataset, activeWarehouse.id, selectedRoomId]
  );

  const bins = useMemo(
    () => getBinsForShelf(dataset, activeWarehouse.id, selectedShelfId),
    [dataset, activeWarehouse.id, selectedShelfId]
  );

  const hasValidDestination = Boolean(
    destinationLocationId && destinationLocationPath
  );

  const eligibleSkuOptions = useMemo(
    () =>
      getEligibleLocalScanSkus(
        dataset,
        activeWarehouse.id,
        skuSearchQuery,
        localSelectedSkuIds
      ),
    [dataset, activeWarehouse.id, skuSearchQuery, localSelectedSkuIds]
  );

  const selectedSkus = useMemo(() => {
    return localSelectedSkuIds
      .map((id) => dataset.skus.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
  }, [localSelectedSkuIds, dataset.skus]);

  const grouping = useMemo(() => {
    if (!activeOperation) {
      return groupP3RecordedEpcsBySku([], []);
    }
    return groupP3RecordedEpcsBySku(
      activeOperation.recordedValidEpcs,
      activeOperation.recordedInvalidEpcs
    );
  }, [activeOperation]);

  const unscannedLocalSkus = useMemo(
    () =>
      computeP3UnscannedLocalSkus(dataset, localSelectedSkuIds, grouping),
    [dataset, localSelectedSkuIds, grouping]
  );

  const guardDestinationChange = (applyChange: () => void) => {
    if (activeOperation) {
      setPendingDestChange({ action: applyChange });
      return;
    }
    applyChange();
  };

  const handleRoomChange = (value: string) => {
    const next = value || null;
    guardDestinationChange(() => setManualRoom(next));
  };

  const handleShelfChange = (value: string) => {
    const next = value || null;
    guardDestinationChange(() => setManualShelf(next));
  };

  const handleBinChange = (value: string) => {
    const next = value || null;
    guardDestinationChange(() => setManualBin(next));
  };

  const handleOpenQrScanner = () => {
    guardDestinationChange(() => onNavigate(P3_ROUTE_PATHS.QR_SCANNER));
  };

  const handleStartGlobalScan = () => {
    if (!hasValidDestination) return;
    if (prepareGlobalScan()) {
      onNavigate(P3_ROUTE_PATHS.EPC_SCANNER);
    }
  };

  const handleStartLocalScan = (skuId: string, skuCode: string) => {
    if (!hasValidDestination) return;
    if (prepareLocalScan(skuId, skuCode)) {
      onNavigate(P3_ROUTE_PATHS.EPC_SCANNER);
    }
  };

  const handleSelectSkuFromDropdown = (skuId: string) => {
    addLocalScanSku(skuId);
    setSkuSearchQuery('');
    setSkuDropdownOpen(false);
  };

  const sourceNodeId = !hasValidDestination
    ? '2458:3047'
    : selectedSkus.length > 0
      ? '2458:3349'
      : '2458:3244';

  return (
    <MobileAppShell screenId="P3-LOCATION-SETUP" sourceNodeId={sourceNodeId}>
      <AppHeader
        title="Chuyển vị trí"
        subtitle={activeWarehouse.name}
        variant="submenu"
        onBack={onBack}
        backAriaLabel="Quay lại trang chủ"
        sourceReference={sourceNodeId}
      />

      <main className="flex-1 bg-[#F9FAFB] px-[16px] py-[16px] space-y-[16px]">
        {/* SECTION 1: Thao tác với vị trí đích */}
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
            {/* Dropdown 01: Chọn Phòng */}
            <div className="relative">
              <DoorOpen
                size={18}
                className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 text-[#6A7282]"
                aria-hidden="true"
              />
              <select
                aria-label="Chọn Phòng"
                value={selectedRoomId ?? ''}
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

            {/* Dropdown 02: Chọn Kệ */}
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

            {/* Dropdown 03: Chọn Ô */}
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
                <option value="">Chọn Ô</option>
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

          <p className="text-[12px] leading-[16px] text-[#6A7282]">
            Chọn từ cấu trúc phân cấp: Chi nhánh &gt; Phòng &gt; Kệ &gt; Ô
          </p>
        </section>

        {/* SECTION 2: Quét Vị trí đích */}
        <section className="space-y-[8px]">
          <p className="text-[14px] font-medium leading-[20px] text-[#364153]">
            Quét Vị trí đích
          </p>
          <button
            type="button"
            onClick={handleOpenQrScanner}
            className="w-full min-h-[40px] px-[16px] py-[8px] rounded-[8px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors cursor-pointer"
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
                Chưa chọn vị trí đích → Không cho quét EPC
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
              <span className="text-[13px] font-semibold leading-[19px] break-words">
                Vị trí chọn: {destinationLocationPath}
              </span>
            </div>
          )}

          {/* SECTION 4: Quét hàng loạt (Global Scan) */}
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
              className={`w-full min-h-[40px] px-[16px] py-[8px] rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-[8px] transition-colors ${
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

          {/* SECTION 5: Quét cụ thể (Local Scan) */}
          <div
            className={`pt-[6px] space-y-[10px] transition-opacity ${
              hasValidDestination ? 'opacity-100' : 'opacity-45'
            }`}
          >
            <div>
              <h3 className="text-[14px] font-semibold leading-[20px] text-[#101828]">
                Quét cụ thể
              </h3>
              <p className="mt-[2px] text-[12px] leading-[16px] text-[#6A7282]">
                Nhấn SKU cụ thể để &ldquo;Quét theo SKU&rdquo; (Local Scan)
              </p>
            </div>

            {!hasValidDestination ? (
              /* Disabled illustrative rows per Figma 2458:3047 — strictly non-interactive */
              <div
                aria-disabled="true"
                className="space-y-[8px] pointer-events-none select-none"
              >
                {ILLUSTRATIVE_DISABLED_SKUS.map((sampleCode) => (
                  <div
                    key={sampleCode}
                    className="h-[56px] rounded-[10px] border border-[#E5E7EB] bg-white px-[14px] flex items-center justify-between"
                  >
                    <span className="text-[14px] font-semibold text-[#6A7282]">
                      {sampleCode}
                    </span>
                    <span className="h-[32px] px-[14px] rounded-[8px] border border-[#00A63E]/40 text-[#00A63E]/70 text-[13px] font-semibold inline-flex items-center">
                      Quét
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-[10px]">
                {/* Searchable SKU Dropdown (Node 2458:4294) */}
                <div className="relative">
                  <Search
                    size={18}
                    className="pointer-events-none absolute left-[14px] top-1/2 -translate-y-1/2 text-[#6A7282]"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={skuSearchQuery}
                    onFocus={() => setSkuDropdownOpen(true)}
                    onChange={(e) => {
                      setSkuSearchQuery(e.target.value);
                      setSkuDropdownOpen(true);
                    }}
                    placeholder="Tìm và Thêm SKU"
                    aria-label="Tìm và Thêm SKU"
                    className="w-full h-[46px] pl-[42px] pr-[38px] rounded-[10px] border border-[#D1D5DC] bg-white text-[14px] text-[#101828] placeholder:text-[#6A7282] focus:outline-none focus:border-[#155DFC]"
                  />
                  <button
                    type="button"
                    aria-label={
                      skuDropdownOpen
                        ? 'Đóng danh sách SKU'
                        : 'Mở danh sách SKU'
                    }
                    onClick={() => setSkuDropdownOpen((prev) => !prev)}
                    className="absolute right-[6px] top-1/2 -translate-y-1/2 w-[34px] h-[34px] flex items-center justify-center text-[#6A7282] cursor-pointer"
                  >
                    <ChevronDown
                      size={18}
                      className={`transition-transform ${
                        skuDropdownOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {skuDropdownOpen && (
                    <div
                      data-source-node-id="2458:4294"
                      className="absolute left-0 right-0 top-[50px] z-30 max-h-[240px] overflow-y-auto rounded-[10px] border border-[#E5E7EB] bg-white shadow-lg"
                    >
                      {eligibleSkuOptions.length === 0 ? (
                        <p className="px-[14px] py-[12px] text-[13px] text-[#6A7282] text-center">
                          Không tìm thấy SKU RFID phù hợp.
                        </p>
                      ) : (
                        eligibleSkuOptions.map((opt) => (
                          <button
                            key={opt.sku.id}
                            type="button"
                            onClick={() =>
                              handleSelectSkuFromDropdown(opt.sku.id)
                            }
                            className="w-full min-h-[44px] px-[14px] py-[8px] border-b last:border-b-0 border-[#F3F4F6] hover:bg-[#F9FAFB] flex items-center justify-between gap-[8px] text-left cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-[14px] font-semibold text-[#101828] truncate">
                                {opt.sku.code}
                              </p>
                              <p className="text-[12px] text-[#6A7282] truncate">
                                {opt.sku.name}
                              </p>
                            </div>
                            <span className="shrink-0 text-[12px] font-medium tabular-nums text-[#4A5565]">
                              {opt.activeEpcCountInWarehouse} EPC
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Selected SKU Cards or Empty Prompt */}
                {selectedSkus.length === 0 ? (
                  <p className="py-[16px] px-[12px] text-[13px] leading-[19px] text-[#6A7282] text-center">
                    Chưa có SKU nào được chọn. Sử dụng ô tìm kiếm để thêm SKU.
                  </p>
                ) : (
                  <div className="space-y-[8px]">
                    {selectedSkus.map((sku) => (
                      <div
                        key={sku.id}
                        className="min-h-[64px] rounded-[10px] border border-[#E5E7EB] bg-white px-[14px] py-[10px] flex items-center justify-between gap-[10px]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] font-semibold text-[#101828] truncate">
                            {sku.code}
                          </p>
                          <p className="text-[12px] text-[#6A7282] truncate">
                            {sku.name}
                          </p>
                        </div>

                        <div className="flex items-center gap-[8px] shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleStartLocalScan(sku.id, sku.code)
                            }
                            className="h-[36px] px-[14px] rounded-[8px] border border-[#00A63E] bg-white hover:bg-[#F0FDF4] text-[#00A63E] text-[13px] font-semibold inline-flex items-center gap-[6px] transition-colors cursor-pointer"
                          >
                            <ScanLine size={15} aria-hidden="true" />
                            <span>Quét</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeLocalScanSku(sku.id)}
                            aria-label={`Bỏ chọn ${sku.code}`}
                            className="w-[36px] h-[36px] rounded-[8px] flex items-center justify-center text-[#E7000B] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                          >
                            <X size={18} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* SECTION 6 (HUMAN_BA_P3_DESTINATION_RESULT_TABS_V1.0): Immediate 3-Tab EPC List upon Valid Destination Selection */}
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
                });
                onNavigate(P3_ROUTE_PATHS.EPC_DETAIL);
              }}
              onStartLocalScan={handleStartLocalScan}
              onRemoveLocalSku={removeLocalScanSku}
            />

            {activeOperation && <div className="h-[72px]" aria-hidden="true" />}
          </>
        )}
      </main>

      {hasValidDestination && destinationLocationId && activeOperation && (
        <GlobalFloatingActionMenu
          actions={[
            {
              id: 'p3-setup-continue',
              label: `Tiếp tục hoàn thành chuyển (${grouping.totalValidEpcCount} EPC hợp lệ)`,
              icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
              onClick: () => onNavigate(P3_ROUTE_PATHS.RESULTS),
              variant: 'primary',
            },
          ]}
          hidden={Boolean(pendingDestChange)}
          ariaLabel="Thao tác chuyển vị trí"
        />
      )}

      {/* Confirm destination change if an uncompleted result set exists (Section XII) */}
      <TransferConfirmationDialog
        open={Boolean(pendingDestChange)}
        title="Đổi vị trí đích?"
        description="Đổi vị trí đích sẽ xóa kết quả quét chuyển vị trí chưa hoàn thành hiện tại. Bạn có chắc muốn tiếp tục?"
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

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[24px] left-1/2 -translate-x-1/2 z-50 max-w-[380px] w-[calc(100%-32px)] bg-[#101828] text-white text-[13px] font-medium px-[16px] py-[12px] rounded-[12px] shadow-[0_8px_24px_rgba(16,24,40,0.28)] text-center"
        >
          {toastMessage}
        </div>
      )}
    </MobileAppShell>
  );
};
