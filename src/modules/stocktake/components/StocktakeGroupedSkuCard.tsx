import { ChevronRight, Info } from 'lucide-react';
import React from 'react';
import {
  EpcSelectionCheckbox,
  EpcSequenceBadge,
} from '../../../components/shared/EpcListStandardControls';
import { StocktakeSkuAnalysisGroup } from '../../../domain/models/stocktake';

interface StocktakeGroupedSkuCardProps {
  group: StocktakeSkuAnalysisGroup;
  /**
   * 'SCAN_RESULT' = Updated 29/04 Master UI (2695:196, 2695:253, 2695:339)
   * 'SUMMARY' = Cascading 29/04 visual language on Tổng hợp Chênh lệch (2459:731, 2459:777, 2459:1485, 2459:1853)
   */
  variant: 'SCAN_RESULT' | 'SUMMARY';
  onSelect: (group: StocktakeSkuAnalysisGroup) => void;
  sequenceLabel?: string;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
}

/**
 * Updated 29/04 Master SKU Card (Sections XXVIII–XXXIII & XLIV–XLV).
 * Preserves semantic tint, border, badge, aligned quantity rows, and truthful deferred correction strips.
 */
export const StocktakeGroupedSkuCard: React.FC<StocktakeGroupedSkuCardProps> = ({
  group,
  variant,
  onSelect,
  sequenceLabel,
  selectable = false,
  selected = false,
  onToggleSelect,
}) => {
  const expectedCount = group.expectedEpcs.length;
  const validCount = group.validObservedEpcs.length;
  const invalidCount = group.invalidObservedEpcs.length;
  const unobservedCount = group.unobservedExpectedEpcIds.length;
  const missingCount = group.missingEpcIds.length;
  const excessCount = group.excessEpcIds.length;

  // Determine visual surface & badge from discrepancyKind
  let cardClasses = 'bg-[#FAFAFA] border-[#E5E5E5]';
  let badgeClasses = 'bg-[#F5F5F5] text-[#525252]';
  let badgeLabel = 'Chưa quét';
  let sourceNodeId = '2695:196';

  switch (group.discrepancyKind) {
    case 'UNSCANNED':
      cardClasses = 'bg-[#FAFAFA] border-[#E5E5E5]';
      badgeClasses = 'bg-[#F5F5F5] text-[#525252]';
      badgeLabel = 'Chưa quét';
      sourceNodeId = '2695:196';
      break;
    case 'MATCHED':
      cardClasses = 'bg-white border-[#B9F8CF]';
      badgeClasses = 'bg-[#DCFCE7] text-[#008236]';
      badgeLabel = 'Đủ';
      sourceNodeId = variant === 'SUMMARY' ? '2459:731' : '2695:253';
      break;
    case 'SHORTAGE':
      cardClasses = 'bg-[#FFFBEB]/60 border-[#FEE685]';
      badgeClasses = 'bg-[#FFFBEB] text-[#BB4D00]';
      badgeLabel = 'Thiếu';
      sourceNodeId = variant === 'SUMMARY' ? '2459:777' : '2695:253';
      break;
    case 'EXCESS':
      cardClasses = 'bg-[#FFF7ED]/60 border-[#FFD6A8]';
      badgeClasses = 'bg-[#FFF7ED] text-[#CA3500]';
      badgeLabel = 'Dư';
      sourceNodeId = variant === 'SUMMARY' ? '2459:777' : '2695:253';
      break;
    case 'MIXED_DISCREPANCY':
      cardClasses = 'bg-[#FFF7ED]/60 border-[#FFD6A8]';
      badgeClasses = 'bg-[#FFF7ED] text-[#CA3500]';
      badgeLabel = 'Dư & Thiếu';
      sourceNodeId = variant === 'SUMMARY' ? '2459:777' : '2695:253';
      break;
    case 'INVALID':
      cardClasses = 'bg-[#FEF2F2]/70 border-[#FFC9C9]';
      badgeClasses = 'bg-[#FEF2F2] text-[#C10007] border border-[#FFC9C9]';
      badgeLabel = 'Lỗi';
      sourceNodeId = '2695:339';
      break;
  }

  const hasExcessNotes =
    group.foreignWarehouseExcessCount > 0 ||
    group.wrongLocationExcessCount > 0 ||
    group.unassignedLocationExcessCount > 0 ||
    group.foundLostExcessCount > 0;

  const sequenceTone =
    group.discrepancyKind === 'INVALID'
      ? 'danger'
      : group.discrepancyKind === 'UNSCANNED'
        ? 'neutral'
        : 'success';

  const cardInner = (
    <>
      {/* Top Row: STT + SKU Code + Semantic Badge + Upper-Right Arrow */}
      <div className="flex items-start justify-between gap-[10px]">
        <div className="min-w-0">
          <div className="flex items-center gap-[6px] min-w-0">
            {sequenceLabel && (
              <EpcSequenceBadge
                sequenceLabel={sequenceLabel}
                tone={sequenceTone}
              />
            )}
            <p className="text-[16px] font-semibold leading-[22px] text-[#171717] truncate min-w-0">
              {group.skuCode}
            </p>
          </div>
          <p className="mt-[2px] text-[13px] leading-[18px] text-[#525252] truncate">
            {group.productName}
          </p>
        </div>
        <div className="flex items-center gap-[6px] shrink-0 mt-[1px]">
          {!(selectable && group.discrepancyKind === 'INVALID') && (
            <span
              className={`shrink-0 inline-flex items-center px-[10px] py-[4px] rounded-[8px] text-[12px] font-semibold whitespace-nowrap ${badgeClasses}`}
            >
              {badgeLabel}
            </span>
          )}
          <ChevronRight
            size={18}
            data-sku-card-chevron="upper-right"
            className="text-[#99A1AF] shrink-0"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Quantity Rows */}
      <div className="mt-[12px] pt-[10px] border-t border-black/5 space-y-[6px] text-[14px]">
        {variant === 'SCAN_RESULT' ? (
          group.discrepancyKind === 'INVALID' ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[#525252]">Dự kiến:</span>
                <span className="font-semibold text-[#171717] tabular-nums">
                  {expectedCount} EPC
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#525252]">Hợp lệ:</span>
                <span className="font-semibold text-[#008236] tabular-nums">
                  {validCount} EPC
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#525252]">Không hợp lệ:</span>
                <span className="font-semibold text-[#C10007] tabular-nums">
                  {invalidCount} EPC
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#525252]">Chưa quét:</span>
                <span className="font-semibold text-[#525252] tabular-nums">
                  {unobservedCount} EPC
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[#525252]">Dự kiến:</span>
                <span className="font-semibold text-[#171717] tabular-nums">
                  {expectedCount} EPC
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#525252]">Đã quét:</span>
                <span
                  className={`font-semibold tabular-nums ${
                    validCount > 0 ? 'text-[#008236]' : 'text-[#525252]'
                  }`}
                >
                  {validCount} EPC
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#525252]">Chưa quét:</span>
                <span className="font-semibold text-[#525252] tabular-nums">
                  {unobservedCount} EPC
                </span>
              </div>
              {(group.discrepancyKind === 'EXCESS' ||
                group.discrepancyKind === 'MIXED_DISCREPANCY') && (
                <div className="flex items-center justify-between">
                  <span className="text-[#525252]">Dư:</span>
                  <span className="font-semibold text-[#CA3500] tabular-nums">
                    {excessCount} EPC
                  </span>
                </div>
              )}
              {group.discrepancyKind === 'MIXED_DISCREPANCY' &&
                missingCount !== unobservedCount && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#525252]">Thiếu định danh:</span>
                    <span className="font-semibold text-[#BB4D00] tabular-nums">
                      {missingCount} EPC
                    </span>
                  </div>
                )}
            </>
          )
        ) : (
          /* SUMMARY variant preserving Summary semantics (Dự kiến / Thực tế / Thiếu / Dư) */
          <>
            <div className="flex items-center justify-between">
              <span className="text-[#525252]">Dự kiến:</span>
              <span className="font-semibold text-[#171717] tabular-nums">
                {expectedCount} EPC
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#525252]">Thực tế:</span>
              <span
                className={`font-semibold tabular-nums ${
                  validCount > 0 ? 'text-[#008236]' : 'text-[#525252]'
                }`}
              >
                {validCount} EPC
              </span>
            </div>
            {missingCount > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-[#525252]">Thiếu:</span>
                <span className="font-semibold text-[#BB4D00] tabular-nums">
                  {missingCount} EPC
                </span>
              </div>
            )}
            {excessCount > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-[#525252]">Dư:</span>
                <span className="font-semibold text-[#CA3500] tabular-nums">
                  {excessCount} EPC
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Conditional Correction Intent Preview Strips (Deferred — Never Implies Applied Mutation) */}
      {group.discrepancyKind !== 'INVALID' && hasExcessNotes && (
        <div className="mt-[10px] rounded-[10px] border border-[#BEDBFF] bg-[#EFF6FF] px-[12px] py-[9px] space-y-[4px] text-[12px] leading-[17px] text-[#1C398E]">
          {group.foreignWarehouseExcessCount > 0 && (
            <div className="flex items-start gap-[6px]">
              <Info
                size={14}
                className="shrink-0 mt-[2px] text-[#1447E6]"
                aria-hidden="true"
              />
              <span>
                <strong>
                  Auto-fix: {group.foreignWarehouseExcessCount} EPC từ kho khác
                  (tạo PĐC ngầm)
                </strong>
              </span>
            </div>
          )}
          {group.wrongLocationExcessCount > 0 && (
            <p className="pl-[20px]">
              Phát hiện {group.wrongLocationExcessCount} EPC sai vị trí.
            </p>
          )}
          {group.unassignedLocationExcessCount > 0 && (
            <p className="pl-[20px]">
              Phát hiện {group.unassignedLocationExcessCount} EPC chưa gán vị
              trí.
            </p>
          )}
          {group.foundLostExcessCount > 0 && (
            <p className="pl-[20px]">
              Phát hiện {group.foundLostExcessCount} EPC đang ở trạng thái Mất.
            </p>
          )}
          <p className="pl-[20px] text-[11px] text-[#1447E6]/85">
            Dự kiến xử lý — chưa điều chỉnh tồn kho.
          </p>
        </div>
      )}

      {/* Conditional Pending LOST Strip (Summary Shortage / Mixed — Section XLV) */}
      {variant === 'SUMMARY' && group.pendingMarkLostCount > 0 && (
        <div className="mt-[10px] rounded-[10px] border border-[#BEDBFF] bg-[#EFF6FF] px-[12px] py-[9px] flex items-start gap-[6px] text-[12px] leading-[17px] text-[#1C398E]">
          <Info
            size={14}
            className="shrink-0 mt-[2px] text-[#1447E6]"
            aria-hidden="true"
          />
          <span>
            {group.pendingMarkLostCount} EPC &ldquo;Active&rdquo; &amp; ở vị trí
            cũ sẽ &ldquo;Mất&rdquo; khi gửi duyệt
          </span>
        </div>
      )}

      {variant === 'SUMMARY' &&
        missingCount > 0 &&
        group.pendingMarkLostCount === 0 &&
        group.staleStateMissingCount === 0 && (
          <div className="mt-[10px] rounded-[10px] border border-[#BEDBFF] bg-[#EFF6FF] px-[12px] py-[8px] text-[12px] leading-[17px] text-[#1C398E]">
            EPC thiếu đã được ghi nhận tại vị trí kiểm khác trong phiếu — không
            đề xuất đánh dấu Mất.
          </div>
        )}

      {/* P5-F01: Stale Missing EPCs (moved/changed after Snapshot — never proposed as LOST) */}
      {group.discrepancyKind !== 'INVALID' && group.staleStateMissingCount > 0 && (
        <div className="mt-[10px] rounded-[10px] border border-[#FEE685] bg-[#FFFBEB] px-[12px] py-[8px] flex items-start gap-[6px] text-[12px] leading-[17px] text-[#BB4D00]">
          <Info
            size={14}
            className="shrink-0 mt-[2px] text-[#BB4D00]"
            aria-hidden="true"
          />
          <span>
            {group.staleStateMissingCount} EPC thiếu đã thay đổi trạng thái/vị
            trí sau Snapshot — chuyển rà soát thủ công, không đề xuất đánh dấu
            Mất.
          </span>
        </div>
      )}

      {/* P5-F02 / P5-F01B: Expected Snapshot EPCs matched by identity whose live master state drifted */}
      {group.discrepancyKind !== 'INVALID' &&
        (group.staleStateMatchedCount ?? 0) > 0 && (
          <div className="mt-[10px] rounded-[10px] border border-[#FEE685] bg-[#FFFBEB] px-[12px] py-[8px] flex items-start gap-[6px] text-[12px] leading-[17px] text-[#BB4D00]">
            <Info
              size={14}
              className="shrink-0 mt-[2px] text-[#BB4D00]"
              aria-hidden="true"
            />
            <span>
              {group.staleStateMatchedCount} EPC khớp Snapshot nhưng vị trí/trạng
              thái hệ thống hiện tại đã thay đổi — cần rà soát, chưa tự động
              điều chỉnh.
            </span>
          </div>
        )}

      {/* P5-F01B: Accepted excess EPCs whose warehouse/location/lifecycle changed after observation */}
      {group.discrepancyKind !== 'INVALID' &&
        (group.staleStateExcessCount ?? 0) > 0 && (
          <div className="mt-[10px] rounded-[10px] border border-[#FEE685] bg-[#FFFBEB] px-[12px] py-[8px] flex items-start gap-[6px] text-[12px] leading-[17px] text-[#BB4D00]">
            <Info
              size={14}
              className="shrink-0 mt-[2px] text-[#BB4D00]"
              aria-hidden="true"
            />
            <span>
              {group.staleStateExcessCount} EPC dư đã thay đổi kho/vị trí/trạng
              thái sau khi quét — chuyển rà soát hậu kiểm, không đề xuất điều
              chỉnh theo dữ liệu cũ.
            </span>
          </div>
        )}
    </>
  );

  if (selectable && onToggleSelect) {
    return (
      <div
        data-source-node-id={sourceNodeId}
        className={`w-full rounded-[16px] border p-[16px] transition-colors flex items-start gap-[8px] ${
          selected
            ? 'bg-[#FFF5F5] border-[#155DFC]'
            : cardClasses
        }`}
      >
        <div className="shrink-0 -mt-[4px]">
          <EpcSelectionCheckbox
            checked={selected}
            onChange={onToggleSelect}
            ariaLabel={`Chọn SKU ${group.skuCode}`}
          />
        </div>
        <button
          type="button"
          onClick={() => onSelect(group)}
          className="min-w-0 flex-1 text-left cursor-pointer"
        >
          {cardInner}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(group)}
      data-source-node-id={sourceNodeId}
      className={`w-full text-left rounded-[16px] border p-[16px] transition-colors cursor-pointer hover:brightness-[0.99] active:brightness-[0.97] ${cardClasses}`}
    >
      {cardInner}
    </button>
  );
};
