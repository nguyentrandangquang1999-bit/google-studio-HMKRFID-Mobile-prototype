import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Info,
  MapPin,
} from 'lucide-react';
import React, { useEffect, useMemo } from 'react';
import {
  BulkInvalidEpcRemovalDialog,
  InvalidSkuBulkSelectionBar,
} from '../../../components/shared/InvalidSkuBulkRemovalControls';
import {
  StocktakeResultTabKey,
  StocktakeSkuAnalysisGroup,
} from '../../../domain/models/stocktake';
import { formatEpcSequenceNumber } from '../../../services/utils/epcListUtils';
import {
  InvalidSkuBulkRemovalImpact,
  InvalidSkuGroupDescriptor,
  useInvalidSkuBulkSelection,
} from '../../../services/utils/invalidSkuBulkRemovalUtils';
import { formatTabCountTwoDigits } from '../services/stocktakeSkuReadModel';
import { StocktakeGroupedSkuCard } from './StocktakeGroupedSkuCard';

export interface StocktakeViewedLocationOption {
  locationId: string;
  binName: string;
  locationPathSnapshot: string;
  badgeText?: string;
}

export interface StocktakeResultTabsPanelProps {
  /** 'CREATE_PREVIEW' = Pre-create live preview on StocktakeCreateScreen; 'DOCUMENT_DETAIL' = Persisted/Snapshot results on StocktakeDetailScreen */
  mode: 'CREATE_PREVIEW' | 'DOCUMENT_DETAIL';
  sectionTitle: string;
  locations: StocktakeViewedLocationOption[];
  viewedLocationId: string;
  onChangeViewedLocation: (locationId: string) => void;
  activeTab: StocktakeResultTabKey;
  onChangeTab: (tab: StocktakeResultTabKey) => void;
  unscannedGroups: StocktakeSkuAnalysisGroup[];
  validGroups: StocktakeSkuAnalysisGroup[];
  invalidGroups: StocktakeSkuAnalysisGroup[];
  expectedEpcCount: number;
  isLocationScanned: boolean;
  onSelectSkuGroup: (group: StocktakeSkuAnalysisGroup) => void;
  /** Phase 08 Refinement #12 REQ-02: Hide redundant 'Vị trí đang xem' block when single scope is already displayed above */
  hideLocationContext?: boolean;
  /** Phase 08 Refinement #12 REQ-06: Hide header '{N} EPC dự kiến' when unified StocktakeQuantitySummaryCard is shown above */
  hideHeaderExpectedCount?: boolean;
  /** Phase 08 Refinement #16: Optional SKU-level Bulk Invalid EPC Removal on editable DRAFT working analysis */
  allowBulkInvalidRemoval?: boolean;
  onBulkRemoveInvalidEpcs?: (
    epcCodes: string[],
    impact: InvalidSkuBulkRemovalImpact
  ) => void;
  onInvalidBulkModalOpenChange?: (open: boolean) => void;
}

/**
 * Reusable 3-Tab Stocktake Result Panel (Góp ý #1.1 — HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0).
 * Reuses Updated 29/04 Master visual language (2695:196, 2695:253, 2695:339) and StocktakeGroupedSkuCard.
 * - Enforces single-location viewing scope ("Vị trí đang xem") for legacy multi-location documents.
 * - Hides redundant location context block when single Location Scope is already shown above (Refinement #12 REQ-02).
 * - Supports Create Preview mode (read-only live preview + helper banner) and Document Detail mode.
 */
export const StocktakeResultTabsPanel: React.FC<StocktakeResultTabsPanelProps> = ({
  mode,
  sectionTitle,
  locations,
  viewedLocationId,
  onChangeViewedLocation,
  activeTab,
  onChangeTab,
  unscannedGroups,
  validGroups,
  invalidGroups,
  expectedEpcCount,
  isLocationScanned,
  onSelectSkuGroup,
  hideLocationContext = false,
  hideHeaderExpectedCount = false,
  allowBulkInvalidRemoval = false,
  onBulkRemoveInvalidEpcs,
  onInvalidBulkModalOpenChange,
}) => {
  const currentLocation =
    locations.find((l) => l.locationId === viewedLocationId) ?? locations[0];

  const isBulkInvalidEnabled =
    mode === 'DOCUMENT_DETAIL' &&
    allowBulkInvalidRemoval &&
    Boolean(onBulkRemoveInvalidEpcs);

  const p5PanelInvalidDescriptor = useMemo<
    InvalidSkuGroupDescriptor<StocktakeSkuAnalysisGroup>
  >(
    () => ({
      getGroupId: (g) => g.skuKey,
      isUnknownGroup: (g) => !g.skuId || g.skuKey.startsWith('UNKNOWN'),
      getInvalidEpcCount: (g) => g.invalidObservedEpcs.length,
      getRetainedValidEpcCount: (g) => g.validObservedEpcs.length,
      getTargetInvalidIds: (g) => g.invalidObservedEpcs.map((e) => e.epcCode),
      isPreservedExpectedGroup: (g) => g.expectedEpcs.length > 0,
    }),
    []
  );

  const invalidBulkSelection = useInvalidSkuBulkSelection({
    allInvalidGroups: invalidGroups,
    visibleInvalidGroups:
      isBulkInvalidEnabled && activeTab === 'INVALID' ? invalidGroups : [],
    descriptor: p5PanelInvalidDescriptor,
    resetKey: `${mode}::${currentLocation?.locationId ?? 'NONE'}::${activeTab}`,
  });

  useEffect(() => {
    onInvalidBulkModalOpenChange?.(invalidBulkSelection.dialogOpen);
  }, [invalidBulkSelection.dialogOpen, onInvalidBulkModalOpenChange]);

  if (!currentLocation) {
    return null;
  }

  const tabs: Array<{
    key: StocktakeResultTabKey;
    label: string;
    count: number;
  }> = [
    { key: 'UNSCANNED', label: 'Chưa quét', count: unscannedGroups.length },
    { key: 'VALID', label: 'Hợp lệ', count: validGroups.length },
    { key: 'INVALID', label: 'Không hợp lệ', count: invalidGroups.length },
  ];

  const activeGroups =
    activeTab === 'UNSCANNED'
      ? unscannedGroups
      : activeTab === 'VALID'
        ? validGroups
        : invalidGroups;

  const masterSourceNodeId =
    activeTab === 'UNSCANNED'
      ? '2695:196'
      : activeTab === 'INVALID'
        ? '2695:339'
        : '2695:253';

  return (
    <section
      aria-label={sectionTitle}
      data-ux-override="HUMAN_BA_P5_STOCKTAKE_UX_OVERRIDE_V1.0"
      data-source-node-id={masterSourceNodeId}
      className="rounded-[16px] border border-[#E5E7EB] bg-white p-[14px] space-y-[12px]"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-[8px]">
        <h2 className="text-[15px] font-semibold leading-[22px] text-[#101828]">
          {sectionTitle}
        </h2>
        {!hideHeaderExpectedCount && (
          <span className="shrink-0 text-[12px] font-medium text-[#6A7282] tabular-nums">
            {expectedEpcCount} EPC dự kiến
          </span>
        )}
      </div>

      {/* Create Preview Helper Banner (P5-UX-006 / AC-14) */}
      {mode === 'CREATE_PREVIEW' && (
        <div
          role="note"
          className="rounded-[10px] border border-[#BEDBFF] bg-[#EFF6FF] px-[12px] py-[9px] flex items-start gap-[8px] text-[#1C398E]"
        >
          <Info
            size={15}
            className="shrink-0 mt-[2px] text-[#1447E6]"
            aria-hidden="true"
          />
          <p className="text-[12px] leading-[17px]">
            Dữ liệu dự kiến sẽ được chốt khi tạo phiếu.
          </p>
        </div>
      )}

      {/* Viewed Location Scope Indicator (hidden per Refinement #12 REQ-02 when single scope is already shown above) */}
      {!hideLocationContext && (
        <div className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] px-[12px] py-[10px] space-y-[6px]">
          <div className="flex items-center gap-[6px] text-[12px] font-medium text-[#4A5565]">
            <MapPin size={14} className="shrink-0 text-[#155DFC]" aria-hidden="true" />
            <span>Vị trí đang xem:</span>
          </div>

          {locations.length > 1 ? (
            <div className="relative">
              <select
                aria-label="Chọn vị trí đang xem"
                value={currentLocation.locationId}
                onChange={(e) => onChangeViewedLocation(e.target.value)}
                className="w-full h-[38px] pl-[12px] pr-[34px] rounded-[10px] border border-[#BEDBFF] bg-white text-[13px] font-semibold text-[#101828] appearance-none focus:outline-none focus:border-[#155DFC] cursor-pointer"
              >
                {locations.map((loc) => (
                  <option key={loc.locationId} value={loc.locationId}>
                    {loc.locationPathSnapshot}
                    {loc.badgeText ? ` (${loc.badgeText})` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={16}
                className="pointer-events-none absolute right-[10px] top-1/2 -translate-y-1/2 text-[#6A7282]"
                aria-hidden="true"
              />
            </div>
          ) : (
            <p className="text-[13px] font-semibold leading-[19px] text-[#101828] break-words">
              {currentLocation.locationPathSnapshot}
            </p>
          )}
        </div>
      )}

      {/* Three Canonical Updated 29/04 Tabs: Chưa quét | Hợp lệ | Không hợp lệ */}
      <div
        role="tablist"
        aria-label="Phân loại SKU kiểm kê"
        className="grid grid-cols-3 border-b border-[#E5E5E5]"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChangeTab(tab.key)}
              className={`relative pb-[10px] pt-[4px] px-[2px] flex items-center justify-center gap-[4px] text-[12px] sm:text-[13px] whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'text-[#155DFC] font-semibold'
                  : 'text-[#737373] font-medium hover:text-[#171717]'
              }`}
            >
              <span className="truncate">{tab.label}</span>
              <span
                className={`inline-flex items-center justify-center min-w-[22px] h-[20px] px-[5px] rounded-[6px] text-[11px] font-semibold tabular-nums shrink-0 ${
                  isActive
                    ? 'bg-[#DBEAFE] text-[#155DFC]'
                    : 'bg-[#F5F5F5] text-[#737373]'
                }`}
              >
                {formatTabCountTwoDigits(tab.count)}
              </span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-[4px] right-[4px] h-[2px] bg-[#155DFC] rounded-full"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Conditional Invalid Warning Banner when invalid EPCs exist */}
      {activeTab === 'INVALID' && invalidGroups.length > 0 && (
        <div
          role="alert"
          className="rounded-[12px] border border-[#FFC9C9] bg-[#FEF2F2] px-[12px] py-[10px] flex items-start gap-[8px] text-[#9F0712]"
        >
          <AlertCircle
            size={16}
            className="shrink-0 mt-[2px] text-[#C10007]"
            aria-hidden="true"
          />
          <p className="text-[12px] font-medium leading-[18px]">
            Phải xử lý tất cả EPC không hợp lệ trước khi xác nhận kết quả quét
          </p>
        </div>
      )}

      {/* Refinement #16: SKU-Level Bulk Invalid EPC Selection Toolbar (editable DRAFT working analysis only) */}
      {isBulkInvalidEnabled &&
        activeTab === 'INVALID' &&
        invalidGroups.length > 0 && (
          <InvalidSkuBulkSelectionBar
            visibleCount={invalidGroups.length}
            selectAllState={invalidBulkSelection.selectAllState}
            impact={invalidBulkSelection.impact}
            onToggleSelectAll={invalidBulkSelection.toggleSelectAllVisible}
            onRequestBulkRemove={invalidBulkSelection.requestOpenDialog}
          />
        )}

      {/* SKU Card List or Truthful Empty State */}
      {activeGroups.length === 0 ? (
        <div className="rounded-[14px] border border-[#E5E5E5] bg-[#FAFAFA] px-[14px] py-[24px] text-center">
          {activeTab === 'INVALID' ? (
            <div className="flex flex-col items-center">
              <CheckCircle2
                size={24}
                className="text-[#00A63E]"
                aria-hidden="true"
              />
              <p className="mt-[6px] text-[13px] font-semibold text-[#008236]">
                Không có EPC không hợp lệ
              </p>
            </div>
          ) : activeTab === 'UNSCANNED' ? (
            <p className="text-[13px] text-[#737373]">
              {mode === 'CREATE_PREVIEW' ||
              (!isLocationScanned && expectedEpcCount === 0)
                ? 'Không có EPC dự kiến tại vị trí này.'
                : 'Không có SKU nào chưa được quét.'}
            </p>
          ) : (
            <p className="text-[13px] text-[#737373]">
              {mode === 'CREATE_PREVIEW' || !isLocationScanned
                ? 'Chưa có SKU hợp lệ (vị trí chưa được quét).'
                : 'Chưa có SKU hợp lệ trong tab này.'}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-[10px]">
          {activeGroups.map((group, idx) => {
            const showCheckbox = isBulkInvalidEnabled && activeTab === 'INVALID';
            return (
              <StocktakeGroupedSkuCard
                key={`${currentLocation.locationId}:${group.skuKey}`}
                group={group}
                variant="SCAN_RESULT"
                sequenceLabel={formatEpcSequenceNumber(idx + 1)}
                selectable={showCheckbox}
                selected={
                  showCheckbox && invalidBulkSelection.isSelected(group.skuKey)
                }
                onToggleSelect={
                  showCheckbox
                    ? () => invalidBulkSelection.toggleGroup(group.skuKey)
                    : undefined
                }
                onSelect={onSelectSkuGroup}
              />
            );
          })}
        </div>
      )}

      {isBulkInvalidEnabled && onBulkRemoveInvalidEpcs && (
        <BulkInvalidEpcRemovalDialog
          open={invalidBulkSelection.dialogOpen}
          impact={invalidBulkSelection.impact}
          isSubmitting={invalidBulkSelection.isSubmitting}
          onCancel={invalidBulkSelection.closeDialog}
          onConfirm={() => {
            void invalidBulkSelection.confirmRemoval((currentImpact) => {
              onBulkRemoveInvalidEpcs(
                currentImpact.targetInvalidIds,
                currentImpact
              );
            });
          }}
        />
      )}
    </section>
  );
};
