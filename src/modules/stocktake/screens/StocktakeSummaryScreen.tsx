import { AlertTriangle, ArrowLeft, Check, Info, MapPin } from 'lucide-react';
import React, { useMemo } from 'react';
import { ModuleRouteRendererProps } from '../../../app/Router';
import { GlobalFloatingActionMenu } from '../../../components/shared/GlobalFloatingActionMenu';
import { MobileAppShell } from '../../../components/shared/MobileAppShell';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';
import {
  StocktakeSkuAnalysisGroup,
  StocktakeSummaryTabKey,
} from '../../../domain/models/stocktake';
import { StocktakeGroupedSkuCard } from '../components/StocktakeGroupedSkuCard';
import { StocktakeQuantitySummaryCard } from '../components/StocktakeQuantitySummaryCard';
import { P5_ROUTE_PATHS } from '../p5Routes';
import {
  deriveBreakdownTabGroups,
  reconcileDocumentAcrossLocations,
} from '../services/stocktakeReconciliationService';
import { formatStocktakeDateTime } from '../services/stocktakeSelectors';
import {
  getStocktakeScopeLevelLabel,
  resolveEntryScopeLevel,
} from '../services/stocktakeSnapshotService';
import { useStocktake } from '../state/StocktakeContext';

type CanonicalSummaryTab = 'MATCHED' | 'SHORTAGE' | 'EXCESS';

/**
 * Completed Stocktake Read-Only Summary — Tổng hợp Chênh lệch
 * Phase 08 Refinement #12:
 * - REQ-03: Full Location Path without fixed (1) location counter.
 * - REQ-06: Shared StocktakeQuantitySummaryCard (Snapshot dự kiến | Đã ghi nhận).
 * - REQ-07: 3 Canonical SKU Discrepancy Tabs — Đủ (n) | Thiếu (m) | Dư (k) —
 *   using exact EPC set comparison, counting unique canonical SKUs per tab.
 * - Preserves strictly read-only mode & single Về danh sách FAB action.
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
        <div className="min-h-screen bg-[#F9FAFB] flex flex-col">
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

  // Derive canonical exact-EPC-set Đủ / Thiếu / Dư SKU lists per location breakdown
  // (also gracefully upgrades legacy persisted finalSummary records)
  const derivedBreakdowns = summary.locationBreakdowns.map((breakdown) => ({
    breakdown,
    ...deriveBreakdownTabGroups(breakdown),
  }));

  const matchedSkuKeySet = new Set<string>();
  const shortageSkuKeySet = new Set<string>();
  const excessSkuKeySet = new Set<string>();
  for (const item of derivedBreakdowns) {
    for (const g of item.matchedGroups) matchedSkuKeySet.add(g.skuKey);
    for (const g of item.shortageGroups) shortageSkuKeySet.add(g.skuKey);
    for (const g of item.excessGroups) excessSkuKeySet.add(g.skuKey);
  }

  const matchedTabSkuCount = matchedSkuKeySet.size;
  const shortageTabSkuCount = shortageSkuKeySet.size;
  const excessTabSkuCount = excessSkuKeySet.size;

  // Normalize legacy 'DISCREPANCY' state safely into one of the 3 canonical tabs
  const effectiveSummaryTab: CanonicalSummaryTab =
    activeSummaryTab === 'MATCHED' ||
    activeSummaryTab === 'SHORTAGE' ||
    activeSummaryTab === 'EXCESS'
      ? activeSummaryTab
      : shortageTabSkuCount > 0
        ? 'SHORTAGE'
        : excessTabSkuCount > 0
          ? 'EXCESS'
          : 'MATCHED';

  const totalExpectedCount =
    summary.totalExpectedEpcCount ??
    activeDocument.selectedLocations.reduce(
      (sum, loc) => sum + loc.expectedEpcs.length,
      0
    );
  const totalRecordedCount =
    summary.totalRecordedValidEpcCount ??
    activeDocument.selectedLocations.reduce(
      (sum, loc) => sum + (loc.confirmedResult?.acceptedEpcIds.length ?? 0),
      0
    );

  const handleOpenSkuDetail = (
    locationId: string,
    group: StocktakeSkuAnalysisGroup
  ) => {
    const initialTab =
      effectiveSummaryTab === 'SHORTAGE'
        ? 'MISSING'
        : effectiveSummaryTab === 'EXCESS'
          ? 'EXCESS'
          : 'ACTUAL';
    openEpcDetail({
      origin: 'SUMMARY',
      stocktakeId: activeDocument.id,
      locationId,
      skuKey: group.skuKey,
      isLocationScanned: true,
      initialTab,
      initialShortageTab:
        effectiveSummaryTab === 'SHORTAGE' ? 'MISSING' : 'ACTUAL',
    });
    onNavigate(P5_ROUTE_PATHS.EPC_DETAIL);
  };

  const getTabGroups = (item: (typeof derivedBreakdowns)[number]) => {
    if (effectiveSummaryTab === 'MATCHED') return item.matchedGroups;
    if (effectiveSummaryTab === 'SHORTAGE') return item.shortageGroups;
    return item.excessGroups;
  };

  const hasAnyInActiveTab = derivedBreakdowns.some(
    (item) => getTabGroups(item).length > 0
  );

  const summaryTabs: Array<{
    key: CanonicalSummaryTab;
    label: string;
    count: number;
    badgeClass: string;
  }> = [
    {
      key: 'MATCHED',
      label: 'Đủ',
      count: matchedTabSkuCount,
      badgeClass: 'bg-[#DCFCE7] text-[#008236]',
    },
    {
      key: 'SHORTAGE',
      label: 'Thiếu',
      count: shortageTabSkuCount,
      badgeClass: 'bg-[#FEF2F2] text-[#C10007]',
    },
    {
      key: 'EXCESS',
      label: 'Dư',
      count: excessTabSkuCount,
      badgeClass: 'bg-[#FFF7ED] text-[#CA3500]',
    },
  ];

  const handleSelectTab = (tab: StocktakeSummaryTabKey) => {
    setActiveSummaryTab(tab);
  };

  return (
    <MobileAppShell
      screenId="P5_SUMMARY"
      sourceNodeId={effectiveSummaryTab === 'MATCHED' ? '2459:731' : '2459:777'}
    >
      <div className="min-h-screen bg-[#F9FAFB] flex flex-col">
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

          {/* Confirmed Locations List (Read-only, NO Scan button, NO fixed (1) count) */}
          <section className="space-y-[10px]">
            <h2 className="text-[14px] font-semibold text-[#525252]">
              {isMultiLocation
                ? `Vị trí đã kiểm (${activeDocument.selectedLocations.length})`
                : 'Vị trí đã kiểm'}
            </h2>
            <div className="space-y-[8px]">
              {activeDocument.selectedLocations.map((loc) => {
                const scopeLabel = getStocktakeScopeLevelLabel(
                  resolveEntryScopeLevel(loc)
                );
                return (
                  <div
                    key={loc.locationId}
                    className="rounded-[14px] border border-[#E5E5E5] bg-white px-[14px] py-[12px] flex items-start justify-between gap-[10px]"
                  >
                    <div className="flex items-start gap-[10px] min-w-0 flex-1">
                      <div className="w-[32px] h-[32px] rounded-[10px] bg-[#F5F5F5] text-[#525252] flex items-center justify-center shrink-0 mt-[1px]">
                        <MapPin size={16} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium text-[#737373]">
                          Cấp {scopeLabel}
                        </p>
                        <p className="text-[14px] font-semibold text-[#171717] break-words">
                          {loc.binName}
                        </p>
                        <p className="text-[12px] leading-[17px] text-[#737373] break-words mt-[2px]">
                          {loc.locationPathSnapshot}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-[4px] px-[10px] py-[4px] rounded-[8px] bg-[#00A63E] text-white text-[12px] font-semibold">
                      <Check size={13} strokeWidth={2.5} />
                      Đã quét
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Cross-location conflict warning if detected */}
          {summary.crossLocationConflicts.length > 0 && (
            <div className="rounded-[14px] border border-[#FFD6A8] bg-[#FFF7ED] px-[14px] py-[12px] space-y-[6px]">
              <div className="flex items-start gap-[8px] text-[#CA3500]">
                <AlertTriangle size={16} className="shrink-0 mt-[2px]" />
                <p className="text-[13px] font-semibold">
                  Cảnh báo xung đột đa vị trí (
                  {summary.crossLocationConflicts.length} EPC)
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
                Đã ghi nhận{' '}
                <strong>{totalIntents} đề xuất xử lý chênh lệch</strong> để đối
                soát nghiệp vụ. Chưa điều chỉnh tồn kho tự động ở giai đoạn này.
              </span>
            </div>
          )}

          {/* REQ-06: Unified Stocktake Quantity Summary Block */}
          <StocktakeQuantitySummaryCard
            expectedCount={totalExpectedCount}
            recordedCount={totalRecordedCount}
            isScanned
          />

          {/* REQ-07: Discrepancy Summary Section — 3 Canonical SKU Tabs (Đủ | Thiếu | Dư) */}
          <section className="space-y-[12px]">
            <h2 className="text-[16px] font-semibold text-[#171717]">
              Chênh lệch SKU toàn phiếu
            </h2>

            <div
              role="tablist"
              aria-label="Phân loại SKU kiểm kê"
              className="grid grid-cols-3 gap-[6px] rounded-[12px] bg-[#F3F4F6] p-[4px]"
            >
              {summaryTabs.map((tab) => {
                const isActive = effectiveSummaryTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectTab(tab.key)}
                    className={`h-[40px] rounded-[10px] px-[6px] flex items-center justify-center gap-[5px] text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-white text-[#171717] shadow-xs'
                        : 'text-[#525252]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`inline-flex items-center px-[6px] py-[1px] rounded-[6px] text-[12px] font-semibold tabular-nums ${tab.badgeClass}`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Per-location grouped SKU cards */}
            {!hasAnyInActiveTab ? (
              <div className="rounded-[16px] border border-dashed border-[#D4D4D4] bg-white px-[20px] py-[32px] text-center">
                <p className="text-[14px] font-medium text-[#525252]">
                  {effectiveSummaryTab === 'MATCHED'
                    ? 'Không có SKU khớp đủ trong phiếu kiểm này.'
                    : effectiveSummaryTab === 'SHORTAGE'
                      ? 'Không có SKU thiếu trong phiếu kiểm này.'
                      : 'Không có SKU dư trong phiếu kiểm này.'}
                </p>
              </div>
            ) : (
              <div className="space-y-[16px]">
                {derivedBreakdowns.map((item) => {
                  const groups = getTabGroups(item);
                  if (groups.length === 0) return null;

                  return (
                    <div
                      key={item.breakdown.locationId}
                      className="space-y-[10px]"
                    >
                      {isMultiLocation && (
                        <div className="flex items-center gap-[6px] text-[13px] font-semibold text-[#525252]">
                          <MapPin
                            size={14}
                            className="shrink-0 text-[#737373]"
                          />
                          <span className="break-words">
                            {item.breakdown.locationPathSnapshot}
                          </span>
                        </div>
                      )}
                      <div className="space-y-[10px]">
                        {groups.map((group) => (
                          <StocktakeGroupedSkuCard
                            key={`${item.breakdown.locationId}:${group.skuKey}`}
                            group={group}
                            variant="SUMMARY"
                            onSelect={(g) =>
                              handleOpenSkuDetail(
                                item.breakdown.locationId,
                                g
                              )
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

        {/* Global Floating Action Menu — Read-Only Về danh sách */}
        <GlobalFloatingActionMenu
          actions={[
            createReturnToListFabAction(handleBackToList, {
              id: 'p5-summary-return-to-list',
            }),
          ]}
          ariaLabel="Thao tác tổng hợp kiểm kê"
        />
      </div>
    </MobileAppShell>
  );
};

