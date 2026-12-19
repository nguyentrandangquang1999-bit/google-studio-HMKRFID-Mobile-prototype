import { AlertTriangle, Trash2 } from 'lucide-react';
import React from 'react';
import { SelectAllCheckboxState } from '../../services/utils/epcListUtils';
import {
  formatInvalidSkuModalSelectedGroupsLine,
  formatInvalidSkuSelectionCaption,
  InvalidSkuBulkRemovalImpact,
} from '../../services/utils/invalidSkuBulkRemovalUtils';
import { EpcSelectionCheckbox } from './EpcListStandardControls';

export interface InvalidSkuBulkSelectionBarProps {
  visibleCount: number;
  selectAllState: SelectAllCheckboxState;
  impact: InvalidSkuBulkRemovalImpact;
  onToggleSelectAll: () => void;
  onRequestBulkRemove: () => void;
  disabled?: boolean;
  className?: string;
}

/**
 * PHASE 08 — REFINEMENT #16 (Section 4.1 & 4.3)
 * Canonical SKU-Level Bulk Invalid EPC Selection Toolbar for tab "Không hợp lệ".
 * Placed directly below Search/Filter so it is always accessible without being
 * obscured by GlobalFloatingActionMenu.
 */
export const InvalidSkuBulkSelectionBar: React.FC<
  InvalidSkuBulkSelectionBarProps
> = ({
  visibleCount,
  selectAllState,
  impact,
  onToggleSelectAll,
  onRequestBulkRemove,
  disabled = false,
  className = '',
}) => {
  if (visibleCount <= 0) return null;

  const isSelectAllDisabled = disabled || visibleCount === 0;
  const hasSelection =
    !disabled &&
    impact.selectedGroupCount > 0 &&
    impact.invalidEpcToDeleteCount > 0;

  return (
    <div
      data-ux-authority="HUMAN_BA_REFINEMENT_16_INVALID_SKU_BULK_BAR"
      className={`rounded-[12px] border border-[#E5E7EB] bg-white px-[12px] py-[9px] flex flex-wrap items-center justify-between gap-[8px] ${className}`}
    >
      <div className="flex items-center gap-[6px] min-w-0">
        <EpcSelectionCheckbox
          checked={selectAllState === 'CHECKED'}
          indeterminate={selectAllState === 'INDETERMINATE'}
          onChange={onToggleSelectAll}
          disabled={isSelectAllDisabled}
          ariaLabel={`Chọn tất cả (${visibleCount})`}
        />
        <div className="min-w-0">
          <button
            type="button"
            onClick={onToggleSelectAll}
            disabled={isSelectAllDisabled}
            className="text-[12.5px] font-semibold text-[#101828] leading-[17px] text-left cursor-pointer disabled:opacity-50"
          >
            Chọn tất cả ({visibleCount})
          </button>
          <p className="text-[11px] font-medium text-[#4A5565] tabular-nums leading-[15px] break-words">
            {formatInvalidSkuSelectionCaption(impact)}
          </p>
        </div>
      </div>

      <button
        type="button"
        disabled={!hasSelection}
        onClick={onRequestBulkRemove}
        data-invalid-sku-bulk-delete-cta="true"
        className={`min-h-[36px] px-[12px] py-[6px] rounded-[8px] text-[12px] font-semibold inline-flex items-center gap-[6px] shrink-0 whitespace-nowrap transition-colors ${
          !hasSelection
            ? 'bg-[#F3F4F6] text-[#9CA3AF] border border-[#E5E7EB] cursor-not-allowed'
            : 'bg-[#DC2626] hover:bg-[#B91C1C] active:bg-[#991B1B] text-white cursor-pointer shadow-xs'
        }`}
      >
        <Trash2 className="w-[14px] h-[14px] shrink-0" aria-hidden="true" />
        <span>
          {hasSelection
            ? `Xóa EPC không hợp lệ (${impact.invalidEpcToDeleteCount})`
            : 'Xóa EPC không hợp lệ'}
        </span>
      </button>
    </div>
  );
};

export interface BulkInvalidEpcRemovalDialogProps {
  open: boolean;
  impact: InvalidSkuBulkRemovalImpact;
  isSubmitting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * PHASE 08 — REFINEMENT #16 (Section 5.1, 5.2, 5.3, 5.4)
 * Mandatory Confirmation Modal for SKU-Level Bulk Invalid EPC Removal.
 * Clearly communicates that ONLY invalid EPCs inside the selected SKU groups are removed,
 * while valid EPCs and Expected SKU Snapshots are 100% preserved.
 */
export const BulkInvalidEpcRemovalDialog: React.FC<
  BulkInvalidEpcRemovalDialogProps
> = ({ open, impact, isSubmitting = false, onCancel, onConfirm }) => {
  if (!open || impact.invalidEpcToDeleteCount <= 0) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-invalid-epc-removal-modal-title"
      data-ux-authority="HUMAN_BA_REFINEMENT_16_INVALID_SKU_BULK_MODAL"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-[16px]"
    >
      <div className="w-full max-w-[368px] max-h-[90vh] overflow-y-auto rounded-[16px] bg-white p-[20px] shadow-xl space-y-[14px]">
        {/* 5.1 Modal Title */}
        <div className="flex items-start gap-[10px]">
          <div className="w-[36px] h-[36px] rounded-full bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center shrink-0">
            <AlertTriangle
              className="w-[18px] h-[18px] text-[#DC2626]"
              aria-hidden="true"
            />
          </div>
          <div className="min-w-0 pt-[4px]">
            <h3
              id="bulk-invalid-epc-removal-modal-title"
              className="text-[16px] font-bold text-[#101828] leading-[22px]"
            >
              Xóa EPC không hợp lệ?
            </h3>
          </div>
        </div>

        {/* 5.2 Modal Body Content */}
        <div className="space-y-[10px] text-[13px] text-[#364153] leading-[19px]">
          <div className="space-y-[4px]">
            <p className="font-semibold text-[#101828]">Bạn đang chọn:</p>
            <ul className="list-disc pl-[18px] space-y-[2px] text-[#101828] font-medium">
              <li className="tabular-nums">
                {formatInvalidSkuModalSelectedGroupsLine(impact)}
              </li>
              <li className="tabular-nums text-[#C10007]">
                {impact.invalidEpcToDeleteCount} EPC không hợp lệ
              </li>
            </ul>
          </div>

          <p>
            Hệ thống sẽ chỉ xóa các EPC không hợp lệ thuộc những SKU đã chọn.
            Các EPC hợp lệ sẽ được giữ nguyên.
          </p>
          <p className="text-[12.5px] text-[#4A5565]">
            Nếu một SKU chỉ chứa EPC không hợp lệ, SKU đó sẽ không còn hiển thị
            trong danh sách kết quả quét sau khi xóa hết EPC lỗi.
          </p>
          <p className="text-[12.5px] text-[#4A5565]">
            Các SKU dự kiến của phiếu, nếu có, vẫn được bảo toàn.
          </p>
        </div>

        {/* 5.3 Impact Summary */}
        <div
          data-impact-summary="true"
          className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] px-[12px] py-[10px] space-y-[6px] text-[12.5px]"
        >
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[#4A5565]">EPC không hợp lệ sẽ xóa:</span>
            <span className="font-bold text-[#C10007] tabular-nums shrink-0">
              {impact.invalidEpcToDeleteCount} EPC
            </span>
          </div>
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[#4A5565]">EPC hợp lệ được giữ lại:</span>
            <span className="font-bold text-[#008236] tabular-nums shrink-0">
              {impact.retainedValidEpcCount} EPC
            </span>
          </div>
          <div className="flex items-center justify-between gap-[8px]">
            <span className="text-[#4A5565]">
              Nhóm kết quả không còn EPC sau khi xóa:
            </span>
            <span className="font-bold text-[#101828] tabular-nums shrink-0">
              {impact.emptiedScanResultGroupCount} nhóm
            </span>
          </div>
        </div>

        {/* 5.4 Modal Actions */}
        <div className="flex items-center gap-[10px] pt-[2px]">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="h-[42px] px-[14px] rounded-[10px] border border-[#D1D5DB] bg-white text-[13px] font-semibold text-[#364153] hover:bg-[#F9FAFB] active:bg-[#F3F4F6] cursor-pointer disabled:opacity-50 shrink-0"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            data-confirm-bulk-invalid-epc-removal="true"
            className="flex-1 min-h-[42px] px-[12px] py-[8px] rounded-[10px] bg-[#DC2626] hover:bg-[#B91C1C] active:bg-[#991B1B] text-white text-[13px] font-semibold leading-[18px] cursor-pointer disabled:opacity-50 text-center"
          >
            Xóa {impact.invalidEpcToDeleteCount} EPC không hợp lệ
          </button>
        </div>
      </div>
    </div>
  );
};
