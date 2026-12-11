import React from 'react';

export interface TransferConfirmationDialogProps {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  confirmTone?: 'primary' | 'danger' | 'dark';
  buttonLayout?: 'horizontal' | 'stacked';
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  sourceNodeId?: string;
}

export const TransferConfirmationDialog: React.FC<
  TransferConfirmationDialogProps
> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Hủy',
  confirmTone = 'primary',
  buttonLayout = 'horizontal',
  secondaryActionLabel,
  onSecondaryAction,
  onConfirm,
  onCancel,
  sourceNodeId,
}) => {
  if (!open) return null;

  const confirmButtonClass =
    confirmTone === 'danger'
      ? 'bg-[#E7000B] hover:bg-[#C10007] text-white'
      : confirmTone === 'dark'
        ? 'bg-[#030213] hover:bg-[#1E2939] text-white'
        : 'bg-[#155DFC] hover:bg-[#1447E6] text-white';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="p1-dialog-title"
      data-source-node-id={sourceNodeId}
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-[16px]"
    >
      <div className="w-full max-w-[361px] bg-white rounded-[16px] p-[20px] shadow-xl border border-[#E5E7EB]">
        <h2
          id="p1-dialog-title"
          className="text-[18px] font-semibold leading-[26px] text-[#101828]"
        >
          {title}
        </h2>
        <div className="mt-[8px] text-[14px] leading-[21px] text-[#4A5565]">
          {description}
        </div>

        <div className="mt-[20px] flex flex-col gap-[8px]">
          {buttonLayout === 'stacked' ? (
            <>
              <button
                type="button"
                onClick={onConfirm}
                className={`w-full h-[44px] rounded-[10px] text-[14px] font-semibold transition-colors cursor-pointer ${confirmButtonClass}`}
              >
                {confirmLabel}
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="w-full h-[44px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold hover:bg-[#F9FAFB] transition-colors cursor-pointer"
              >
                {cancelLabel}
              </button>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-[10px]">
              <button
                type="button"
                onClick={onCancel}
                className="h-[42px] rounded-[10px] border border-[#D1D5DC] bg-white text-[#364153] text-[14px] font-semibold hover:bg-[#F9FAFB] transition-colors cursor-pointer"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className={`h-[42px] rounded-[10px] text-[14px] font-semibold transition-colors cursor-pointer ${confirmButtonClass}`}
              >
                {confirmLabel}
              </button>
            </div>
          )}

          {secondaryActionLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="w-full h-[40px] rounded-[10px] bg-[#F3F4F6] text-[#C10007] text-[14px] font-medium hover:bg-[#FEE2E2] transition-colors cursor-pointer"
            >
              {secondaryActionLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
