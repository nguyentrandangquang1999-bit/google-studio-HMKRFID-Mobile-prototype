import { CheckCircle2, ChevronDown, UserRound, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EpcCopyButton,
  EpcInlineFeedbackToast,
  EpcSequenceBadge,
  useEpcFeedbackToast,
} from '../../../components/shared/EpcListStandardControls';
import {
  RadarTargetSelectionState,
  ResolvedRadarTarget,
} from '../../../domain/models/epcRadar';
import { SharedDomainDataset } from '../../../domain/models/types';
import { formatEpcSequenceNumber } from '../../../services/utils/epcListUtils';
import { formatUnknownEpcErrorMessage } from '../services/radarEligibilityPolicy';
import { searchSelectableRadarEpcs } from '../services/radarTargetResolver';

interface RadarTargetSelectorProps {
  dataset: SharedDomainDataset;
  activeWarehouseId: string;
  inputText: string;
  selectedTarget: ResolvedRadarTarget | null;
  selectionState: RadarTargetSelectionState;
  unknownErrorCode: string | null;
  disabled: boolean;
  onInputChange: (value: string) => void;
  onCommitInput: (overrideValue?: string) => void;
  onSelectTarget: (target: ResolvedRadarTarget) => void;
}

/**
 * Searchable Target EPC selection field (Sections IX, X, XIII — Nodes 438:76, 438:244, 477:39, 438:563).
 * Supports direct EPC entry, searchable dropdown selection across the complete shared EPC dataset,
 * inline green confirmation ("Đã chọn EPC đích"), and inline red blocking error for unknown EPCs.
 */
export const RadarTargetSelector: React.FC<RadarTargetSelectorProps> = ({
  dataset,
  activeWarehouseId,
  inputText,
  selectedTarget,
  selectionState,
  unknownErrorCode,
  disabled,
  onInputChange,
  onCommitInput,
  onSelectTarget,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { feedback, showFeedback } = useEpcFeedbackToast();

  const matchingEpcs = useMemo(
    () => searchSelectableRadarEpcs(dataset, inputText, activeWarehouseId),
    [dataset, inputText, activeWarehouseId]
  );

  // Close dropdown on outside click
  useEffect(() => {
    if (!dropdownOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
        if (inputText.trim() && !selectedTarget) {
          onCommitInput();
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [dropdownOpen, inputText, selectedTarget, onCommitInput]);

  useEffect(() => {
    if (disabled) {
      setDropdownOpen(false);
    }
  }, [disabled]);

  const isSelected =
    selectionState === RadarTargetSelectionState.TARGET_SELECTED &&
    Boolean(selectedTarget);
  const isUnknownError =
    selectionState === RadarTargetSelectionState.TARGET_NOT_FOUND &&
    Boolean(unknownErrorCode);

  const handleSelectItem = (target: ResolvedRadarTarget) => {
    onSelectTarget(target);
    setDropdownOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onCommitInput();
      setDropdownOpen(false);
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
    }
  };

  const formatSecondaryMeta = (target: ResolvedRadarTarget): string => {
    const parts: string[] = [target.skuCode];
    if (target.skuName) {
      parts.push(target.skuName);
    }
    return parts.join(' · ');
  };

  return (
    <div ref={containerRef} className="space-y-[8px]">
      <label
        htmlFor="p4-target-epc-input"
        className={`block text-[14px] leading-[20px] font-medium ${
          disabled ? 'text-[#99A1AF]' : 'text-[#101828]'
        }`}
      >
        Chọn EPC đích
      </label>

      <div className="relative">
        <div
          className={`flex items-center h-[46px] px-[12px] rounded-[10px] border transition-colors ${
            disabled
              ? 'bg-[#F3F4F6] border-[#E5E7EB] text-[#99A1AF] cursor-not-allowed'
              : isUnknownError
                ? 'bg-white border-[#9F0712] focus-within:ring-2 focus-within:ring-[#9F0712]/20'
                : 'bg-white border-[#D1D5DC] focus-within:border-[#155DFC] focus-within:ring-2 focus-within:ring-[#155DFC]/15'
          }`}
        >
          <UserRound
            size={18}
            strokeWidth={1.75}
            className="text-[#99A1AF] shrink-0 mr-[10px]"
            aria-hidden="true"
          />

          <input
            id="p4-target-epc-input"
            type="text"
            role="combobox"
            aria-expanded={dropdownOpen}
            aria-controls="p4-target-epc-listbox"
            aria-invalid={isUnknownError}
            disabled={disabled}
            value={inputText}
            onFocus={() => {
              if (!disabled) setDropdownOpen(true);
            }}
            onChange={(e) => {
              onInputChange(e.target.value);
              if (!disabled) setDropdownOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Nhập mã EPC"
            autoComplete="off"
            spellCheck={false}
            className={`flex-1 min-w-0 bg-transparent outline-none text-[14px] leading-[20px] placeholder:text-[#99A1AF] ${
              disabled
                ? 'text-[#99A1AF] cursor-not-allowed'
                : isSelected
                  ? 'font-bold text-[#101828]'
                  : 'font-normal text-[#101828]'
            }`}
          />

          {!disabled && inputText.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onInputChange('');
                setDropdownOpen(true);
              }}
              aria-label="Xóa mã EPC đang nhập"
              className="w-[28px] h-[28px] flex items-center justify-center rounded-full text-[#99A1AF] hover:text-[#4A5565] hover:bg-[#F3F4F6] shrink-0 cursor-pointer"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={() => setDropdownOpen((prev) => !prev)}
            aria-label="Mở danh sách EPC"
            className={`w-[32px] h-[36px] flex items-center justify-center shrink-0 ${
              disabled
                ? 'text-[#99A1AF] cursor-not-allowed'
                : 'text-[#6A7282] hover:text-[#101828] cursor-pointer'
            }`}
          >
            <ChevronDown
              size={18}
              className={`transition-transform duration-150 ${
                dropdownOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Searchable EPC Selection Dropdown (Section X) */}
        {dropdownOpen && !disabled && (
          <div
            id="p4-target-epc-listbox"
            role="listbox"
            aria-label="Danh sách EPC trong hệ thống"
            className="absolute left-0 right-0 top-[52px] z-30 max-h-[248px] overflow-y-auto rounded-[10px] border border-[#E5E7EB] bg-white shadow-lg"
          >
            {matchingEpcs.length === 0 ? (
              <div className="px-[14px] py-[12px] text-[13px] text-[#6A7282]">
                Không tìm thấy mã EPC khớp với &ldquo;{inputText.trim()}&rdquo;.
              </div>
            ) : (
              matchingEpcs.map((target, idx) => {
                const isCurrent = selectedTarget?.epcId === target.epcId;
                return (
                  <div
                    key={target.epcId}
                    role="option"
                    aria-selected={isCurrent}
                    className={`w-full min-h-[48px] px-[12px] py-[8px] border-b border-[#F3F4F6] last:border-b-0 flex items-center justify-between gap-[8px] transition-colors ${
                      isCurrent
                        ? 'bg-[#EFF6FF] text-[#1C398E]'
                        : 'hover:bg-[#F9FAFB] text-[#101828]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectItem(target)}
                      className="flex-1 min-w-0 text-left flex items-center gap-[8px] cursor-pointer"
                    >
                      <EpcSequenceBadge
                        label={formatEpcSequenceNumber(idx + 1)}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] leading-[18px] font-semibold font-mono truncate">
                          {target.epcCode}
                        </p>
                        <p className="text-[12px] leading-[16px] text-[#6A7282] truncate mt-[2px]">
                          {formatSecondaryMeta(target)}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-[4px] shrink-0">
                      <EpcCopyButton
                        epcCode={target.epcCode}
                        onCopyFeedback={showFeedback}
                      />
                      {isCurrent && (
                        <CheckCircle2
                          size={16}
                          className="text-[#155DFC] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Inline Target Selected Confirmation (Node 438:244 / 477:39) + Copy Raw EPC */}
      {isSelected && selectedTarget && !disabled && (
        <div className="flex items-center justify-between gap-[8px]">
          <div className="flex items-center gap-[6px] text-[13px] leading-[18px] font-medium text-[#016630]">
            <CheckCircle2 size={15} className="shrink-0" aria-hidden="true" />
            <span>Đã chọn EPC đích</span>
          </div>
          <EpcCopyButton
            epcCode={selectedTarget.epcCode}
            onCopyFeedback={showFeedback}
          />
        </div>
      )}

      <EpcInlineFeedbackToast feedback={feedback} />

      {/* Inline Unknown EPC Blocking Error (Section XIII — Node 438:563) */}
      {isUnknownError && unknownErrorCode && !disabled && (
        <p
          role="alert"
          className="text-[15px] leading-[22px] font-medium text-[#9F0712] break-words"
        >
          {formatUnknownEpcErrorMessage(unknownErrorCode)}
        </p>
      )}
    </div>
  );
};
