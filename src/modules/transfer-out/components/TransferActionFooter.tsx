import { Ban, CheckCircle2, Save } from 'lucide-react';
import React from 'react';
import {
  FloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';

export interface TransferActionFooterProps {
  isEmpty: boolean;
  canComplete: boolean;
  hasInvalidEpcs: boolean;
  onSaveDraft: () => void;
  onComplete: () => void;
  /** Phase 07 R2.5: Persisted DRAFT documents only may show "Hủy phiếu" inside FAB */
  canCancelDraft?: boolean;
  onCancelDraft?: () => void;
  /** Phase 08 Refinement #09: Global Return-to-List navigation action */
  onReturnToList?: () => void;
  /** Updated 29/04 geometry flag preserved for compatibility */
  updatedGeometry?: boolean;
  isBusy?: boolean;
  /** Hide FAB while a confirmation dialog or modal is open */
  hidden?: boolean;
}

/**
 * Phase 07 R2.4 & R2.5 + Phase 08 Refinement #09 — P1 Transfer Action Menu (GlobalFloatingActionMenu).
 * Authorities:
 * - HUMAN_BA_GLOBAL_FLOATING_ACTION_MENU_V1.0
 * - HUMAN_BA_DRAFT_DOCUMENT_CANCELLATION_V1.0
 */
export const TransferActionFooter: React.FC<TransferActionFooterProps> = ({
  isEmpty,
  canComplete,
  hasInvalidEpcs,
  onSaveDraft,
  onComplete,
  canCancelDraft = false,
  onCancelDraft,
  onReturnToList,
  isBusy = false,
  hidden = false,
}) => {
  const completeDisabledReason = isEmpty
    ? 'Vui lòng thêm ít nhất 1 hàng hóa'
    : hasInvalidEpcs
      ? 'Vui lòng xử lý EPC không hợp lệ để hoàn thành'
      : !canComplete
        ? 'Chưa đủ điều kiện hoàn thành phiếu chuyển'
        : undefined;

  const actions: FloatingActionItem[] = [
    {
      id: 'p1-complete',
      label: 'Hoàn thành',
      icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
      onClick: onComplete,
      variant: 'primary',
      disabled: isEmpty || !canComplete || isBusy,
      disabledReason: completeDisabledReason,
    },
  ];

  if (!isEmpty) {
    actions.push({
      id: 'p1-save-draft',
      label: 'Lưu tạm',
      icon: <Save className="w-[18px] h-[18px]" />,
      onClick: onSaveDraft,
      variant: 'dark',
      disabled: isBusy,
    });
  }

  if (canCancelDraft && onCancelDraft) {
    actions.push({
      id: 'p1-cancel-draft',
      label: 'Hủy phiếu',
      icon: <Ban className="w-[18px] h-[18px]" />,
      onClick: onCancelDraft,
      variant: 'destructive',
      disabled: isBusy,
    });
  }

  if (onReturnToList) {
    actions.push(
      createReturnToListFabAction(onReturnToList, {
        id: 'p1-return-to-list',
        disabled: isBusy,
      })
    );
  }

  return (
    <>
      {hasInvalidEpcs && !isEmpty && (
        <div
          role="alert"
          className="mx-[16px] mb-[12px] rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-[12px] py-[8px] text-center text-[12px] font-medium leading-[16px] text-[#C10007]"
        >
          Vui lòng xử lý EPC không hợp lệ để hoàn thành
        </div>
      )}
      <GlobalFloatingActionMenu
        actions={actions}
        hidden={hidden}
        ariaLabel="Thao tác phiếu chuyển hàng"
      />
    </>
  );
};
