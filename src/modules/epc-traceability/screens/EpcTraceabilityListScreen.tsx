import {
  AlertCircle,
  ScanLine,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { AppHeader } from '../../../components/shared/AppHeader';
import {
  EpcQrSearchCandidate,
  EpcQrSearchModal,
} from '../../../components/shared/EpcQrSearchModal';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { Warehouse } from '../../../domain/models/types';
import { useActorPermission } from '../../../state/auth/ActorPermissionContext';
import { EpcTraceabilityCard } from '../components/EpcTraceabilityCard';
import { queryTraceableEpcs } from '../services/epcTraceabilityService';
import { useEpcTraceability } from '../state/EpcTraceabilityContext';

export interface EpcTraceabilityListScreenProps {
  activeWarehouse: Warehouse;
  onBack: () => void;
}

const INITIAL_PAGE_LIMIT = 25;
const PAGE_STEP = 25;

/**
 * SCREEN 01 — Truy vết EPC (List View)
 * Aligned with Left Frame of Refinement #15 Design Reference & HMK Design Language:
 * - Header: Back Arrow (<), Title "Truy vết EPC", Subtitle "Kho làm việc: {activeWarehouse.name}"
 * - Search Input ("Nhập hoặc quét mã EPC...") + Primary Blue "Quét" button (Single-EPC QR/Barcode)
 * - Helper Text: "Bạn có thể nhập tay hoặc quét QR/Barcode EPC."
 * - Read-only EPC Result Cards showing canonical EPC Code, Lifecycle Status Badge,
 *   actual current Warehouse/Location, latest recorded activity timestamp, and right Chevron (>).
 */
export const EpcTraceabilityListScreen: React.FC<
  EpcTraceabilityListScreenProps
> = ({ activeWarehouse, onBack }) => {
  const { activeActor } = useActorPermission();
  const {
    dataset,
    loadError,
    retryLoadDataset,
    searchQuery,
    setSearchQuery,
    clearSearchQuery,
    listScrollTop,
    openEpcDetail,
  } = useEpcTraceability();

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_PAGE_LIMIT);

  // Reset pagination cap whenever search query changes
  useEffect(() => {
    setVisibleLimit(INITIAL_PAGE_LIMIT);
  }, [searchQuery]);

  // Restore scroll position smoothly when returning from EPC Detail View
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (listScrollTop > 0) {
      window.scrollTo({
        top: listScrollTop,
        behavior: 'instant' as ScrollBehavior,
      });
    }
  }, [listScrollTop]);

  const queryResult = useMemo(
    () =>
      queryTraceableEpcs(dataset, {
        searchQuery,
        activeWarehouseId: activeWarehouse.id,
        actor: activeActor,
        limit: visibleLimit,
      }),
    [dataset, searchQuery, activeWarehouse.id, activeActor, visibleLimit]
  );

  // Build representative real QR simulation candidates across distinct canonical lifecycle states
  const qrSimulationCandidates = useMemo<EpcQrSearchCandidate[]>(() => {
    const fullAuthorized = queryTraceableEpcs(dataset, {
      searchQuery: '',
      activeWarehouseId: activeWarehouse.id,
      actor: activeActor,
      limit: 120,
    });

    const picked: EpcQrSearchCandidate[] = [];
    const seenStates = new Set<string>();

    for (const item of fullAuthorized.items) {
      if (!seenStates.has(item.statusLabel)) {
        seenStates.add(item.statusLabel);
        picked.push({
          epcCode: item.canonicalEpcCode,
          tabLabel: item.statusLabel,
        });
      }
      if (picked.length >= 6) break;
    }

    if (picked.length < 6) {
      for (const item of fullAuthorized.items) {
        if (picked.some((p) => p.epcCode === item.canonicalEpcCode)) continue;
        picked.push({
          epcCode: item.canonicalEpcCode,
          tabLabel: item.statusLabel,
        });
        if (picked.length >= 6) break;
      }
    }

    return picked;
  }, [dataset, activeWarehouse.id, activeActor]);

  const handleSelectEpcCard = (epcCode: string) => {
    const currentScroll =
      typeof window !== 'undefined' ? window.scrollY : listScrollTop;
    openEpcDetail(epcCode, currentScroll);
  };

  const handleValidQrScanned = (scannedEpcCode: string) => {
    setSearchQuery(scannedEpcCode);
  };

  const remainingCount = Math.max(
    0,
    queryResult.totalMatchedCount - queryResult.items.length
  );

  return (
    <MobileAppShell screenId="EPC-TRACEABILITY-LIST">
      <AppHeader
        variant="submenu"
        title="Truy vết EPC"
        subtitle={`Kho làm việc: ${activeWarehouse.name}`}
        backAriaLabel="Quay lại màn hình chính"
        onBack={onBack}
      />

      {/* Search & Single-EPC QR/Barcode Lookup Section */}
      <section
        aria-label="Tìm kiếm và quét mã EPC"
        className="px-[16px] pt-[16px] pb-[4px]"
      >
        <div className="flex items-center gap-[10px]">
          <div className="relative flex-1 min-w-0">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Nhập hoặc quét mã EPC..."
              aria-label="Nhập hoặc quét mã EPC"
              autoComplete="off"
              spellCheck={false}
              className="w-full h-[46px] pl-[14px] pr-[40px] rounded-[12px] border border-[#D1D5DC] bg-white text-[14px] font-normal text-[#101828] placeholder:text-[#6A7282] focus:outline-none focus:border-[#2B7FFF] focus:ring-2 focus:ring-[#2B7FFF]/20 transition-colors"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={clearSearchQuery}
                aria-label="Xóa từ khóa tìm kiếm EPC"
                className="absolute right-[3px] top-1/2 -translate-y-1/2 w-[40px] h-[40px] rounded-[10px] flex items-center justify-center text-[#6A7282] hover:text-[#101828] hover:bg-[#F3F4F6] transition-colors cursor-pointer"
              >
                <X className="w-[16px] h-[16px]" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setQrModalOpen(true)}
            aria-label="Quét QR hoặc Barcode EPC"
            className="h-[46px] px-[16px] rounded-[12px] bg-[#155DFC] hover:bg-[#1447E6] active:bg-[#004AAD] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-[8px] shrink-0 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B7FFF] cursor-pointer"
          >
            <ScanLine className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            <span>Quét</span>
          </button>
        </div>

        <p className="mt-[8px] text-[13px] font-normal leading-[18px] text-[#6A7282]">
          Bạn có thể nhập tay hoặc quét QR/Barcode EPC.
        </p>
      </section>

      {/* EPC Lookup Results */}
      <main className="flex-1 px-[16px] pt-[12px] pb-[32px] space-y-[12px]">
        {loadError ? (
          <div
            role="alert"
            className="bg-white border border-[#FECACA] rounded-[14px] p-[20px] text-center space-y-[10px]"
          >
            <div className="w-[40px] h-[40px] rounded-full bg-[#FEF2F2] text-[#DC2626] mx-auto flex items-center justify-center">
              <AlertCircle className="w-[20px] h-[20px]" aria-hidden="true" />
            </div>
            <p className="text-[14px] font-semibold text-[#101828]">
              Không thể tải danh sách EPC
            </p>
            <p className="text-[13px] text-[#6A7282] leading-[18px]">
              {loadError}
            </p>
            <button
              type="button"
              onClick={retryLoadDataset}
              className="min-h-[44px] px-[16px] rounded-[10px] bg-[#155DFC] hover:bg-[#1447E6] text-white text-[13.5px] font-semibold cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : (
          <>
            {/* Case E: Unauthorized Exact EPC Lookup Warning (zero data leak) */}
            {queryResult.unauthorizedExactMatchCode && (
              <div
                role="alert"
                className="rounded-[14px] border border-[#FCD34D] bg-[#FFFBEB] p-[16px] flex items-start gap-[10px]"
              >
                <ShieldAlert
                  className="w-[18px] h-[18px] text-[#B45309] shrink-0 mt-[2px]"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1 space-y-[4px]">
                  <p className="text-[14px] font-semibold leading-[20px] text-[#92400E]">
                    Không có quyền truy vết mã{' '}
                    {queryResult.unauthorizedExactMatchCode}
                  </p>
                  <p className="text-[13px] leading-[18px] text-[#78350F]">
                    {queryResult.unauthorizedMessage}
                  </p>
                </div>
              </div>
            )}

            {/* Case C / Empty Search Match */}
            {queryResult.items.length === 0 &&
              !queryResult.unauthorizedExactMatchCode && (
                <div className="bg-white border border-[#E5E7EB] rounded-[14px] px-[16px] py-[32px] text-center space-y-[8px]">
                  <div className="w-[40px] h-[40px] rounded-full bg-[#F3F4F6] text-[#6A7282] mx-auto flex items-center justify-center">
                    <Search className="w-[20px] h-[20px]" aria-hidden="true" />
                  </div>
                  <p className="text-[14px] font-semibold leading-[20px] text-[#101828]">
                    Không tìm thấy EPC phù hợp.
                  </p>
                  {searchQuery.trim().length > 0 && (
                    <p className="text-[13px] font-normal leading-[18px] text-[#6A7282]">
                      Vui lòng kiểm tra lại mã EPC vừa nhập hoặc quét mã QR/Barcode
                      EPC khác.
                    </p>
                  )}
                </div>
              )}

            {/* Authorized EPC Result Cards */}
            {queryResult.items.length > 0 && (
              <div className="space-y-[12px]">
                {queryResult.items.map((item) => (
                  <EpcTraceabilityCard
                    key={item.canonicalEpcCode}
                    summary={item}
                    onSelect={handleSelectEpcCard}
                  />
                ))}

                {remainingCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleLimit((prev) => prev + PAGE_STEP)
                    }
                    className="w-full min-h-[44px] px-[16px] py-[10px] rounded-[12px] border border-[#D1D5DC] bg-white hover:bg-[#F9FAFB] active:bg-[#F3F4F6] text-[13.5px] font-semibold text-[#364153] transition-colors cursor-pointer"
                  >
                    Xem thêm ({remainingCount} EPC)
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Strict Single-EPC QR/Barcode Lookup Modal (READ-ONLY — never triggers RFID batch scanning) */}
      <EpcQrSearchModal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        onValidEpcScanned={handleValidQrScanned}
        candidates={qrSimulationCandidates}
        contextLabel="Truy vết lịch sử EPC"
      />
    </MobileAppShell>
  );
};
