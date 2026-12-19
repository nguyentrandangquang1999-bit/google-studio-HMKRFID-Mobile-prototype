import { Ban, CheckCircle2, Save } from 'lucide-react';
import React from 'react';
import {
  FloatingActionItem,
  GlobalFloatingActionMenu,
} from '../../../components/shared/GlobalFloatingActionMenu';
import { createReturnToListFabAction } from '../../../components/shared/ReturnToListControls';

export interface ReceivingActionFooterProps {
  canComplete: boolean;
  isBusy?: boolean;
  blockingHelperText?: string | null;
  onSaveDraft: () => void;
  onComplete: () => void;
  /** Phase 07 R2.5: Only persisted receiving drafts may show "Hủy phiếu" inside FAB */
  canCancelDraft?: boolean;
  onCancelDraft?: () => void;
  /** Phase 08 Refinement #09: Global Return-to-List navigation action */
  onReturnToList?: () => void;
  /** Hide FAB while confirmation/loading/error dialogs are open. */
  hidden?: boolean;
}

/**
 * Phase 07 R2.4 & R2.5 + Phase 08 Refinement #09 — P2 RFID Receiving Action Menu (GlobalFloatingActionMenu).
 */
export const ReceivingActionFooter: React.FC<ReceivingActionFooterProps> = ({
  canComplete,
  isBusy = false,
  blockingHelperText,
  onSaveDraft,
  onComplete,
  canCancelDraft = false,
  onCancelDraft,
  onReturnToList,
  hidden = false,
}) => {
  const actions: FloatingActionItem[] = [
    {
      id: 'p2-complete',
      label: 'Hoàn thành',
      icon: <CheckCircle2 className="w-[18px] h-[18px]" />,
      onClick: onComplete,
      variant: 'primary',
      disabled: !canComplete || isBusy,
      disabledReason: !canComplete
        ? blockingHelperText ?? 'Chưa đủ điều kiện hoàn thành phiếu nhận'
        : undefined,
    },
    {
      id: 'p2-save-draft',
      label: 'Lưu tạm',
      icon: <Save className="w-[18px] h-[18px]" />,
      onClick: onSaveDraft,
      variant: 'dark',
      disabled: isBusy,
    },
  ];

  if (canCancelDraft && onCancelDraft) {
    actions.push({
      id: 'p2-cancel-draft',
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
        id: 'p2-return-to-list',
        disabled: isBusy,
      })
    );
  }

  return (
    <>
      {!canComplete && blockingHelperText && (
        <div
          role="alert"
          className="mx-[16px] mb-[12px] rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-[12px] py-[8px] text-[12px] leading-[17px] text-[#C10007] text-center font-medium"
        >
          {blockingHelperText}
        </div>
      )}
      <GlobalFloatingActionMenu
        actions={actions}
        hidden={hidden}
        ariaLabel="Thao tác phiếu nhận hàng"
      />
    </>
  );
};
