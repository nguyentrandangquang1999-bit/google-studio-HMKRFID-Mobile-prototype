import React from 'react';

interface EpcBatchProgressPanelProps {
  confirmedCount: number;
  expectedCount: number;
  /** Optional projected count during active scanner session before Ghi nhận */
  projectedDelta?: number;
}

/**
 * Light-blue P8 progress panel (#EFF6FF, track #BEDBFF, fill #155DFC)
 * used on Reconciling Detail, RFID Scanner, and Completed Read-Only Detail.
 * Always renders actual confirmedCount / expectedCount ratio (P8-DECISION-031).
 */
export const EpcBatchProgressPanel: React.FC<EpcBatchProgressPanelProps> = ({
  confirmedCount,
  expectedCount,
  projectedDelta = 0,
}) => {
  const effectiveConfirmed = confirmedCount + Math.max(0, projectedDelta);
  const ratio =
    expectedCount > 0 ? Math.min(1, effectiveConfirmed / expectedCount) : 0;
  const percent = Math.round(ratio * 100);

  return (
    <section
      aria-label="Tiến độ xác nhận lô EPC"
      className="bg-[#EFF6FF] border-b border-[#DBEAFE] px-[16px] py-[14px]"
    >
      <div className="flex items-baseline justify-between gap-[10px]">
        <div className="min-w-0">
          <p className="text-[14px] font-medium text-[#364153]">Đã xác nhận:</p>
          {projectedDelta > 0 && (
            <p className="mt-[2px] text-[11px] font-medium text-[#155DFC] tabular-nums">
              Đã lưu: {confirmedCount} • Dự kiến phiên này: +{projectedDelta}
            </p>
          )}
        </div>
        <p className="text-[24px] leading-[30px] font-bold text-[#155DFC] tabular-nums shrink-0">
          {effectiveConfirmed} / {expectedCount}
        </p>
      </div>

      <div
        role="progressbar"
        aria-valuenow={effectiveConfirmed}
        aria-valuemin={0}
        aria-valuemax={expectedCount}
        className="mt-[10px] w-full h-[8px] rounded-full bg-[#BEDBFF] overflow-hidden"
      >
        <div
          className="h-full rounded-full bg-[#155DFC] transition-all duration-200"
          style={{ width: `${percent}%` }}
        />
      </div>
    </section>
  );
};
