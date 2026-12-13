import { AlertTriangle, ArrowLeft, Check, Info, MapPin } from 'lucide-react';
import React, { useMemo } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { StocktakeSkuAnalysisGroup } from '../../../domain/models/stocktake';
import { StocktakeGroupedSkuCard } from '../components/StocktakeGroupedSkuCard';
import { P5_ROUTE_PATHS } from '../p5Routes';
import { reconcileDocumentAcrossLocations } from '../services/stocktakeReconciliationService';
import { formatStocktakeDateTime } from '../services/stocktakeSelectors';
import { useStocktake } from '../state/StocktakeContext';

/**
 * Completed Stocktake Read-Only Summary — Tổng hợp Chênh lệch
 * Cascading Updated 29/04 visual language onto 2459:731, 2459:777, 2459:1485, 2459:1853.
 * Preserves Summary screen purpose: Đủ / Chênh lệch tabs with EPC counts, read-only cards,
 * and ONLY a single "Quay lại" footer button (never reintroducing removed Xác nhận / approval CTAs).
 */
export const StocktakeSummaryScreen: React.FC<ModuleRouteRendererProps> = ({
  onNavigate,
}) => {
  const {
    dataset,
    activeDocument,
    activeSummaryTab,
    setActiveSummaryTab,
    openEpcDetail,
  } = useStocktake();

  const summary = useMemo(() => {
    if (!activeDocument) return null;
    return (
      activeDocument.finalSummary ??
      reconcileDocumentAcrossLocations(dataset, activeDocument)
    );
  }, [dataset, activeDocument]);

  const handleBackToList = () => {
    onNavigate(P5_ROUTE_PATHS.LIST);
  };

  if (!activeDocument || !summary) {
    return (
      <MobileAppShell screenId="P5_SUMMARY" sourceNodeId="2459:731">
        <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
          <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] h-[56px] flex items-center gap-[12px]">
            <button
              type="button"
              onClick={handleBackToList}
              aria-label="Quay lại danh sách"
              className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer"
            >
              <ArrowLeft size={20} />
            </button>
            <h1 className="text-[18px] font-semibold text-[#171717]">
              Tổng hợp Chênh lệch
            </h1>
          </header>
          <div className="flex-1 flex flex-col items-center justify-center px-[24px] text-center">
            <p className="text-[15px] font-medium text-[#525252]">
              Không tìm thấy phiếu kiểm kê để xem tổng hợp.
            </p>
            <button
              type="button"
              onClick={handleBackToList}
              className="mt-[16px] h-[44px] px-[20px] rounded-[12px] bg-[#171717] text-white text-[14px] font-medium cursor-pointer"
            >
              Quay lại danh sách
            </button>
          </div>
        </div>
      </MobileAppShell>
    );
  }

  const isMultiLocation = activeDocument.selectedLocations.length > 1;
  const totalIntents = activeDocument.correctionIntents.length;

  const handleOpenSkuDetail = (
    locationId: string,
    group: StocktakeSkuAnalysisGroup
  ) => {
    openEpcDetail({
      origin: 'SUMMARY',
      stocktakeId: activeDocument.id,
      locationId,
      skuKey: group.skuKey,
      isLocationScanned: true,
      initialTab:
        group.discrepancyKind === 'SHORTAGE'
          ? 'MISSING'
          : group.discrepancyKind === 'EXCESS'
            ? 'EXCESS'
            : 'ACTUAL',
      initialShortageTab:
        group.discrepancyKind === 'SHORTAGE' ? 'MISSING' : 'ACTUAL',
    });
    onNavigate(P5_ROUTE_PATHS.EPC_DETAIL);
  };

  const hasAnyInActiveTab = summary.locationBreakdowns.some((b) =>
    activeSummaryTab === 'MATCHED'
      ? b.matchedGroups.length > 0
      : b.discrepancyGroups.length > 0
  );

  return (
    <MobileAppShell
      screenId="P5_SUMMARY"
      sourceNodeId={activeSummaryTab === 'MATCHED' ? '2459:731' : '2459:777'}
    >
      <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-10 bg-white border-b border-[#E5E5E5] px-[16px] h-[56px] flex items-center gap-[12px]">
        <button
          type="button"
          onClick={handleBackToList}
          aria-label="Quay lại danh sách phiếu kiểm"
          className="w-[36px] h-[36px] -ml-[6px] rounded-[10px] flex items-center justify-center text-[#171717] hover:bg-[#F5F5F5] cursor-pointer shrink-0"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0">
          <h1 className="text-[18px] font-semibold leading-[22px] text-[#171717] truncate">
            Tổng hợp Chênh lệch
          </h1>
          <p className="text-[12px] text-[#737373] truncate">
            {activeDocument.documentCode}
          </p>
        </div>
      </header>

      <div className="flex-1 px-[16px] py-[16px] space-y-[16px]">
        {/* Status Card */}
        <section className="rounded-[16px] border border-[#E5E5E5] bg-white p-[16px] space-y-[10px]">
          <div className="flex items-center justify-between gap-[12px]">
            <span className="text-[14px] text-[#525252]">Trạng thái</span>
            <span className="inline-flex items-center px-[10px] py-[4px] rounded-[8px] bg-[#EFF6FF] text-[#1447E6] text-[12px] font-semibold">
              Đã hoàn thành
            </span>
          </div>
          <div className="pt-[10px] border-t border-[#F5F5F5] flex items-center justify-between text-[13px] text-[#525252]">
            <span>Hoàn thành lúc</span>
            <span className="font-medium text-[#171717] tabular-nums">
              {formatStocktakeDateTime(
                activeDocument.completedAt ?? activeDocument.updatedAt
              )}
            </span>
          </div>
        </section>

        {/* Confirmed Locations List (Read-only, NO Scan button) */}
        <section className="space-y-[10px]">
          <h2 className="text-[14px] font-semibold text-[#525252]">
            Vị trí đã kiểm ({activeDocument.selectedLocations.length})
          </h2>
          <div className="space-y-[8px]">
            {activeDocument.selectedLocations.map((loc) => (
              <div
                key={loc.locationId}
                className="rounded-[14px] border border-[#E5E5E5] bg-white px-[14px] py-[12px] flex items-center justify-between gap-[10px]"
              >
                <div className="flex items-start gap-[10px] min-w-0">
                  <div className="w-[32px] h-[32px] rounded-[10px] bg-[#F5F5F5] text-[#525252] flex items-center justify-center shrink-0 mt-[1px]">
                    <MapPin size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#171717] truncate">
                      {loc.binName}
                    </p>
                    <p className="text-[12px] text-[#737373] truncate mt-[1px]">
                      {loc.parentLocationPath}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 inline-flex items-center gap-[4px] px-[10px] py-[4px] rounded-[8px] bg-[#00A63E] text-white text-[12px] font-semibold">
                  <Check size={13} strokeWidth={2.5} />
                  Đã quét
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Cross-location conflict warning if detected */}
        {summary.crossLocationConflicts.length > 0 && (
          <div className="rounded-[14px] border border-[#FFD6A8] bg-[#FFF7ED] px-[14px] py-[12px] space-y-[6px]">
            <div className="flex items-start gap-[8px] text-[#CA3500]">
              <AlertTriangle size={16} className="shrink-0 mt-[2px]" />
              <p className="text-[13px] font-semibold">
                Cảnh báo xung đột đa vị trí ({summary.crossLocationConflicts.length}{' '}
                EPC)
              </p>
            </div>
            <div className="pl-[24px] space-y-[4px]">
              {summary.crossLocationConflicts.map((c) => (
                <p
                  key={c.epcId}
                  className="text-[12px] leading-[17px] text-[#9A3412]"
                >
                  {c.message}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Deferred Correction Intents Clarification */}
        {totalIntents > 0 && (
          <div className="rounded-[14px] border border-[#BEDBFF] bg-[#EFF6FF] px-[14px] py-[12px] flex items-start gap-[8px] text-[12px] leading-[18px] text-[#1C398E]">
            <Info size={16} className="shrink-0 mt-[1px] text-[#1447E6]" />
            <span>
              Đã ghi nhận <strong>{totalIntents} đề xuất xử lý chênh lệch</strong>{' '}
              để đối soát nghiệp vụ. Chưa điều chỉnh tồn kho tự động ở giai đoạn
              này.
            </span>
          </div>
        )}

        {/* Discrepancy Summary Section */}
        <section className="space-y-[12px]">
          <h2 className="text-[16px] font-semibold text-[#171717]">
            Chênh lệch EPC toàn phiếu
          </h2>

          {/* 2 Tabs with EPC-identity counts */}
          <div className="grid grid-cols-2 gap-[8px] rounded-[12px] bg-[#E5E5E5]/70 p-[4px]">
            <button
              type="button"
              onClick={() => setActiveSummaryTab('MATCHED')}
              className={`h-[40px] rounded-[10px] px-[8px] flex items-center justify-center gap-[6px] text-[13px] font-semibold transition-colors cursor-pointer ${
                activeSummaryTab === 'MATCHED'
                  ? 'bg-white text-[#171717] shadow-xs'
                  : 'text-[#525252]'
              }`}
            >
              <span>Đủ</span>
              <span className="inline-flex items-center px-[7px] py-[1px] rounded-[6px] bg-[#DCFCE7] text-[#008236] text-[12px] font-semibold tabular-nums">
                {summary.matchedEpcCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSummaryTab('DISCREPANCY')}
              className={`h-[40px] rounded-[10px] px-[8px] flex items-center justify-center gap-[6px] text-[13px] font-semibold transition-colors cursor-pointer ${
                activeSummaryTab === 'DISCREPANCY'
                  ? 'bg-white text-[#171717] shadow-xs'
                  : 'text-[#525252]'
              }`}
            >
              <span>Chênh lệch</span>
              <span className="inline-flex items-center px-[7px] py-[1px] rounded-[6px] bg-[#FEF2F2] text-[#C10007] text-[12px] font-semibold tabular-nums">
                {summary.uniqueDiscrepantEpcCount}
              </span>
            </button>
          </div>

          {/* Per-location grouped SKU cards (Updated 29/04 cascading card language) */}
          {!hasAnyInActiveTab ? (
            <div className="rounded-[16px] border border-dashed border-[#D4D4D4] bg-white px-[20px] py-[32px] text-center">
              <p className="text-[14px] font-medium text-[#525252]">
                {activeSummaryTab === 'MATCHED'
                  ? 'Không có SKU khớp đủ trong phiếu kiểm này.'
                  : 'Không phát hiện chênh lệch EPC trong phiếu kiểm này.'}
              </p>
            </div>
          ) : (
            <div className="space-y-[16px]">
              {summary.locationBreakdowns.map((breakdown) => {
                const groups =
                  activeSummaryTab === 'MATCHED'
                    ? breakdown.matchedGroups
                    : breakdown.discrepancyGroups;
                if (groups.length === 0) return null;

                return (
                  <div key={breakdown.locationId} className="space-y-[10px]">
                    {isMultiLocation && (
                      <div className="flex items-center gap-[6px] text-[13px] font-semibold text-[#525252]">
                        <MapPin size={14} className="shrink-0 text-[#737373]" />
                        <span className="truncate">
                          {breakdown.locationPathSnapshot}
                        </span>
                      </div>
                    )}
                    <div className="space-y-[10px]">
                      {groups.map((group) => (
                        <StocktakeGroupedSkuCard
                          key={`${breakdown.locationId}:${group.skuKey}`}
                          group={group}
                          variant="SUMMARY"
                          onSelect={(g) =>
                            handleOpenSkuDetail(breakdown.locationId, g)
                          }
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        <div className="h-[72px]" aria-hidden="true" />
      </div>

      {/* R2.4 Global Floating Action Menu — Read-Only Quay lại */}
      <GlobalFloatingActionMenu
        actions={[
          {
            id: 'p5-summary-back',
            label: 'Quay lại',
            icon: <ArrowLeft className="w-[17px] h-[17px]" />,
            onClick: handleBackToList,
            variant: 'dark',
          },
        ]}
        ariaLabel="Thao tác tổng hợp kiểm kê"
      />
    </div>
    </MobileAppShell>
  );
};
