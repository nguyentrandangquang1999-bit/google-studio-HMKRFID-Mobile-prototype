import { Check, ChevronDown } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  DISPOSAL_REASON_OPTIONS,
  DisposalReasonCode,
} from '../../../domain/models/epcDisposal';

export interface DisposalReasonSelectorProps {
  reasonCode: DisposalReasonCode | null;
  savedCustomReason: string | null;
  onSelectReasonCode: (code: DisposalReasonCode | null) => void;
  onSaveCustomReason: (text: string) => { success: boolean; error?: string };
  onUnsavedCustomReasonChange?: (hasUnsaved: boolean) => void;
  /** Wrap in a bordered white card (used on Draft Detail 2885:478 / 2885:574 / 2892:15) */
  asCard?: boolean;
  sourceNodeId?: string;
}

/**
 * Disposal Reason Selector + Conditional Custom Reason ("Khác") input and "Lưu" button.
 * Matches Sources 2885:5, 2885:478, 2885:574, and 2892:15.
 * Never prepopulates sample text ("Xin chào"); blocks blank save; notifies parent of unsaved edits.
 */
export const DisposalReasonSelector: React.FC<DisposalReasonSelectorProps> = ({
  reasonCode,
  savedCustomReason,
  onSelectReasonCode,
  onSaveCustomReason,
  onUnsavedCustomReasonChange,
  asCard = true,
  sourceNodeId,
}) => {
  const [customDraftText, setCustomDraftText] = useState(
    savedCustomReason ?? ''
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  // Sync local input when persisted savedCustomReason changes externally (e.g. reopen draft or switch reason)
  useEffect(() => {
    setCustomDraftText(savedCustomReason ?? '');
    setValidationError(null);
  }, [savedCustomReason, reasonCode]);

  const isOtherSelected = reasonCode === DisposalReasonCode.OTHER;
  const trimmedDraft = customDraftText.trim();
  const trimmedSaved = (savedCustomReason ?? '').trim();
  const hasUnsavedModification =
    isOtherSelected && trimmedDraft !== trimmedSaved;

  useEffect(() => {
    onUnsavedCustomReasonChange?.(hasUnsavedModification);
  }, [hasUnsavedModification, onUnsavedCustomReasonChange]);

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const raw = e.target.value;
    setValidationError(null);
    setJustSaved(false);
    if (!raw) {
      onSelectReasonCode(null);
      return;
    }
    onSelectReasonCode(raw as DisposalReasonCode);
  };

  const handleSaveCustom = () => {
    setValidationError(null);
    if (!trimmedDraft) {
      setValidationError('Vui lòng nhập lý do cụ thể trước khi lưu.');
      return;
    }
    const res = onSaveCustomReason(trimmedDraft);
    if (!res.success) {
      setValidationError(res.error ?? 'Không thể lưu lý do cụ thể.');
      return;
    }
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  const containerClass = asCard
    ? 'bg-white border border-[#E5E7EB] rounded-[10px] p-[16px]'
    : '';

  return (
    <section
      data-source-node-id={isOtherSelected ? '2892:15' : sourceNodeId}
      className={containerClass}
    >
      <h2 className="text-[16px] font-semibold leading-[22px] text-[#101828]">
        Chọn lý do xuất hủy
      </h2>

      <div className="mt-[12px]">
        <label
          htmlFor="p7-disposal-reason-select"
          className="block text-[13px] font-medium text-[#364153] mb-[6px]"
        >
          <span className="text-[#E7000B] mr-[3px]">*</span>
          Lý do
        </label>

        <div className="relative">
          <select
            id="p7-disposal-reason-select"
            value={reasonCode ?? ''}
            onChange={handleSelectChange}
            className={`w-full h-[50px] pl-[14px] pr-[38px] rounded-[10px] bg-white border border-[#D1D5DC] text-[14px] appearance-none focus:outline-none focus:ring-2 focus:ring-[#155DFC]/30 focus:border-[#155DFC] cursor-pointer ${
              reasonCode ? 'text-[#101828] font-medium' : 'text-[#99A1AF]'
            }`}
          >
            <option value="">Chọn lý do</option>
            {DISPOSAL_REASON_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code} className="text-[#101828]">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown
            size={18}
            className="pointer-events-none absolute right-[12px] top-1/2 -translate-y-1/2 text-[#6A7282]"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Conditional OTHER custom reason field & explicit Lưu action (Source 2892:15) */}
      {isOtherSelected && (
        <div className="mt-[14px]">
          <label
            htmlFor="p7-custom-reason-input"
            className="block text-[13px] font-medium text-[#364153] mb-[6px]"
          >
            Nhập lý do cụ thể
          </label>
          <div className="flex items-center gap-[8px]">
            <input
              id="p7-custom-reason-input"
              type="text"
              value={customDraftText}
              onChange={(e) => {
                setCustomDraftText(e.target.value);
                setValidationError(null);
                setJustSaved(false);
              }}
              placeholder="Nhập lý do xuất hủy..."
              className="flex-1 min-w-0 h-[46px] px-[12px] rounded-[10px] bg-white border border-[#D1D5DC] text-[14px] text-[#101828] placeholder:text-[#99A1AF] focus:outline-none focus:ring-2 focus:ring-[#155DFC]/30 focus:border-[#155DFC]"
            />
            <button
              type="button"
              onClick={handleSaveCustom}
              disabled={!trimmedDraft}
              className={`h-[46px] px-[18px] rounded-[10px] text-[14px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                trimmedDraft
                  ? 'bg-[#155DFC] hover:bg-[#1447E6] text-white cursor-pointer'
                  : 'bg-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
              }`}
            >
              Lưu
            </button>
          </div>

          {validationError && (
            <p className="mt-[6px] text-[12px] text-[#D4183D]">
              {validationError}
            </p>
          )}

          {!validationError && hasUnsavedModification && (
            <p className="mt-[6px] text-[12px] text-[#A65F00]">
              Bạn có thay đổi lý do chưa lưu. Vui lòng nhấn “Lưu” để áp dụng.
            </p>
          )}

          {!validationError &&
            !hasUnsavedModification &&
            trimmedSaved.length > 0 && (
              <p className="mt-[6px] text-[12px] text-[#008236] flex items-center gap-[4px]">
                <Check size={14} aria-hidden="true" />
                <span>
                  {justSaved
                    ? 'Đã lưu lý do cụ thể.'
                    : `Đã lưu: Khác — ${trimmedSaved}`}
                </span>
              </p>
            )}

          {!validationError && trimmedSaved.length === 0 && !hasUnsavedModification && (
            <p className="mt-[6px] text-[12px] text-[#6A7282]">
              Cần nhập và nhấn “Lưu” lý do cụ thể trước khi hoàn thành phiếu.
            </p>
          )}
        </div>
      )}
    </section>
  );
};
