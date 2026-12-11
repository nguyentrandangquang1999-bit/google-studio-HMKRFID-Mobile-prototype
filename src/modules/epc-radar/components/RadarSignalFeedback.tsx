import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import React from 'react';
import {
  RadarSearchState,
  RadarSignalBand,
} from '../../../domain/models/epcRadar';
import { getRadarSignalPresentation } from '../services/radarSignalPolicy';

/**
 * Target EPC Panel (Section XVII — Normal blue #EFF6FF/#BEDBFF vs Warning yellow #FEFCE8/#FFF085).
 * Preserves yellow warning appearance throughout search, even at 100% FOUND.
 */
interface RadarTargetPanelProps {
  epcCode: string;
  warningMode: boolean;
}

export const RadarTargetPanel: React.FC<RadarTargetPanelProps> = ({
  epcCode,
  warningMode,
}) => {
  if (warningMode) {
    return (
      <div
        data-warning-mode="true"
        className="min-h-[70px] px-[14px] py-[12px] rounded-[10px] border border-[#FFF085] bg-[#FEFCE8] flex items-center gap-[12px]"
      >
        <AlertTriangle
          size={20}
          strokeWidth={2}
          className="text-[#894B00] shrink-0"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="text-[12px] leading-[16px] font-medium text-[#894B00]">
            EPC đích:
          </p>
          <p className="text-[16px] leading-[22px] font-semibold text-[#A65F00] break-all mt-[2px]">
            {epcCode}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      data-warning-mode="false"
      className="min-h-[70px] px-[14px] py-[12px] rounded-[10px] border border-[#BEDBFF] bg-[#EFF6FF] flex flex-col justify-center"
    >
      <p className="text-[12px] leading-[16px] font-medium text-[#155DFC]">
        EPC đích:
      </p>
      <p className="text-[16px] leading-[22px] font-semibold text-[#1C398E] break-all mt-[2px]">
        {epcCode}
      </p>
    </div>
  );
};

/**
 * Search Status Indicator (Section XVII — Đang tìm... vs Hoàn thành).
 */
interface RadarSearchStatusProps {
  searchState: RadarSearchState;
}

export const RadarSearchStatus: React.FC<RadarSearchStatusProps> = ({
  searchState,
}) => {
  const isFound = searchState === RadarSearchState.FOUND;

  return (
    <div className="space-y-[8px]">
      <h2 className="text-[14px] leading-[20px] font-bold text-[#101828]">
        Trạng thái tìm
      </h2>
      <div className="min-h-[42px] px-[14px] py-[8px] rounded-[8px] border border-[#E5E7EB] bg-white flex items-center gap-[8px]">
        {isFound ? (
          <>
            <CheckCircle2
              size={18}
              strokeWidth={2.2}
              className="text-[#059669] shrink-0"
              aria-hidden="true"
            />
            <span className="text-[14px] leading-[20px] font-semibold text-[#059669]">
              Hoàn thành
            </span>
          </>
        ) : (
          <>
            <Loader2
              size={18}
              strokeWidth={2.2}
              className="text-[#155DFC] animate-spin shrink-0"
              aria-hidden="true"
            />
            <span className="text-[14px] leading-[20px] font-semibold text-[#155DFC]">
              Đang tìm...
            </span>
          </>
        )}
      </div>
    </div>
  );
};

/**
 * Signal Strength Row + Full-Width Progress Bar (Sections XVII–XXI).
 */
interface RadarSignalProgressProps {
  signalStrength: number;
  signalBand: RadarSignalBand;
}

export const RadarSignalProgress: React.FC<RadarSignalProgressProps> = ({
  signalStrength,
  signalBand,
}) => {
  const presentation = getRadarSignalPresentation(signalBand);
  const clamped = Math.max(0, Math.min(100, Math.round(signalStrength)));

  return (
    <div className="space-y-[8px]">
      <div className="flex items-center justify-between gap-[12px]">
        <span className="text-[16px] leading-[22px] font-medium text-[#101828]">
          Cường độ tín hiệu
        </span>
        <span
          className="text-[16px] leading-[22px] font-bold tabular-nums"
          style={{ color: presentation.textColor }}
        >
          {clamped}%
        </span>
      </div>

      <div
        role="progressbar"
        aria-label="Cường độ tín hiệu"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        className="w-full h-[16px] rounded-full bg-[#E5E7EB] overflow-hidden"
      >
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${clamped}%`,
            backgroundColor: presentation.progressFill,
          }}
        />
      </div>
    </div>
  );
};

/**
 * Semantic Audio/Status Feedback Panel (Sections XVII–XXI).
 */
interface RadarAudioFeedbackPanelProps {
  signalBand: RadarSignalBand;
  audioUnavailableReason?: string | null;
}

export const RadarAudioFeedbackPanel: React.FC<
  RadarAudioFeedbackPanelProps
> = ({ signalBand, audioUnavailableReason }) => {
  const presentation = getRadarSignalPresentation(signalBand);

  return (
    <div
      className="min-h-[144px] px-[16px] py-[20px] rounded-[10px] flex flex-col items-center justify-center text-center transition-colors duration-200"
      style={{ backgroundColor: presentation.panelBg }}
    >
      <span
        className="text-[36px] leading-[40px] select-none"
        aria-hidden="true"
      >
        {presentation.emojiSymbol}
      </span>

      <p
        className="mt-[10px] text-[18px] leading-[24px] font-bold"
        style={{ color: presentation.textColor }}
      >
        {presentation.label}
      </p>

      {presentation.beepCaption && (
        <p className="mt-[4px] text-[13px] leading-[18px] text-[#4A5565] italic">
          {presentation.beepCaption}
        </p>
      )}

      {audioUnavailableReason && signalBand !== RadarSignalBand.NO_SIGNAL && (
        <p className="mt-[6px] text-[11px] leading-[15px] text-[#6A7282] max-w-[280px]">
          {audioUnavailableReason}
        </p>
      )}
    </div>
  );
};

/**
 * Radar Action Buttons (Sections XVII, XXVII, XXVIII — Dừng tìm #894B00 & Tìm EPC khác #000000).
 */
interface RadarActionFooterProps {
  onStopSearch: () => void;
  onFindAnotherEpc: () => void;
}

export const RadarActionFooter: React.FC<RadarActionFooterProps> = ({
  onStopSearch,
  onFindAnotherEpc,
}) => {
  return (
    <div className="space-y-[12px]">
      <button
        type="button"
        onClick={onStopSearch}
        className="w-full h-[54px] px-[16px] rounded-[10px] bg-[#894B00] hover:bg-[#733E00] text-white text-[16px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
      >
        Dừng tìm
      </button>
      <button
        type="button"
        onClick={onFindAnotherEpc}
        className="w-full h-[54px] px-[16px] rounded-[10px] bg-[#000000] hover:bg-[#1F2937] text-white text-[16px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
      >
        Tìm EPC khác
      </button>
    </div>
  );
};
