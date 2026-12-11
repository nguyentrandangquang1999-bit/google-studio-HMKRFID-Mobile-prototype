import { ChevronDown, ChevronUp } from 'lucide-react';
import React, { useState } from 'react';
import {
  RadarScanScenarioId,
  RadarSearchState,
} from '../../../domain/models/epcRadar';

interface RadarSimulationControlsProps {
  activeScenario: RadarScanScenarioId;
  searchState: RadarSearchState;
  currentSignal: number;
  onSelectScenario: (scenarioId: RadarScanScenarioId) => void;
  onInjectManualSignal: (signalStrength: number) => void;
}

const SCENARIO_BUTTONS: Array<{ id: RadarScanScenarioId; label: string }> = [
  { id: RadarScanScenarioId.P4_STANDARD_FIND, label: 'Tự động tìm (0→100%)' },
  {
    id: RadarScanScenarioId.P4_SIGNAL_FLUCTUATION,
    label: 'Dao động (30→80→30→0)',
  },
  { id: RadarScanScenarioId.P4_NO_SIGNAL, label: 'Không có tín hiệu (0%)' },
  { id: RadarScanScenarioId.P4_MANUAL_SIGNAL, label: 'Chỉnh tay' },
];

const QUICK_SIGNAL_PRESETS = [0, 30, 80, 100];

/**
 * Compact collapsible prototype-only Radar Signal Simulator controls (Section XXIV).
 * Allows deterministic BA/QC testing of 0%, 30%, 80%, 100%, fluctuation, and no-signal scenarios
 * without claiming physical RFID hardware integration.
 */
export const RadarSimulationControls: React.FC<
  RadarSimulationControlsProps
> = ({
  activeScenario,
  searchState,
  currentSignal,
  onSelectScenario,
  onInjectManualSignal,
}) => {
  const [expanded, setExpanded] = useState(false);
  const isFound = searchState === RadarSearchState.FOUND;

  return (
    <div className="rounded-[10px] border border-[#E5E7EB] bg-white overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full min-h-[44px] px-[14px] py-[10px] flex items-center justify-between gap-[8px] text-left text-[13px] font-semibold text-[#364153] hover:bg-[#F9FAFB] cursor-pointer"
      >
        <span>Mô phỏng tín hiệu Radar (Prototype)</span>
        {expanded ? (
          <ChevronUp size={16} aria-hidden="true" />
        ) : (
          <ChevronDown size={16} aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="px-[14px] pb-[14px] pt-[8px] border-t border-[#F3F4F6] space-y-[12px]">
          {isFound ? (
            <p className="text-[12px] leading-[18px] text-[#4A5565]">
              Đã đạt 100% (Hoàn thành). Nhấn &ldquo;Dừng tìm&rdquo; hoặc
              &ldquo;Tìm EPC khác&rdquo; để bắt đầu phiên mô phỏng mới.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-[8px]">
                {SCENARIO_BUTTONS.map((btn) => {
                  const active = activeScenario === btn.id;
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => onSelectScenario(btn.id)}
                      className={`min-h-[38px] px-[10px] py-[6px] rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EFF6FF] border-[#155DFC] text-[#155DFC]'
                          : 'bg-white border-[#D1D5DC] text-[#364153] hover:bg-[#F9FAFB]'
                      }`}
                    >
                      {btn.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-[6px]">
                <div className="flex items-center justify-between text-[12px] text-[#4A5565]">
                  <span>Đặt mức tín hiệu trực tiếp:</span>
                  <span className="font-semibold tabular-nums">
                    {currentSignal}%
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-[6px]">
                  {QUICK_SIGNAL_PRESETS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onInjectManualSignal(val)}
                      className={`h-[36px] rounded-[8px] border text-[12px] font-semibold tabular-nums transition-colors cursor-pointer ${
                        currentSignal === val
                          ? 'bg-[#101828] border-[#101828] text-white'
                          : 'bg-white border-[#D1D5DC] text-[#364153] hover:bg-[#F9FAFB]'
                      }`}
                    >
                      {val}%
                    </button>
                  ))}
                </div>

                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={currentSignal}
                  aria-label="Thanh trượt cường độ tín hiệu mô phỏng"
                  onChange={(e) => onInjectManualSignal(Number(e.target.value))}
                  className="w-full accent-[#155DFC] cursor-pointer mt-[4px]"
                />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
