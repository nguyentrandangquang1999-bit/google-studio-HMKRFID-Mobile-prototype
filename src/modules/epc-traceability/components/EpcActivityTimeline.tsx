import { ChevronDown, History, User } from 'lucide-react';
import React from 'react';
import { EpcTimelineEvent } from '../models/epcTraceabilityTypes';

export interface EpcActivityTimelineProps {
  events: readonly EpcTimelineEvent[];
}

/**
 * Vertical Activity History Timeline (SCREEN 02 — Right Frame of Design Reference):
 * - Heading: "Lịch sử hoạt động"
 * - Left rail: Blue circular timeline dot markers + dynamic vertical connector line
 *   with downward directional chevron (`v`) between sequential events (auto-stretches to any card height).
 * - Right card: Timestamp -> Bold Action Name -> Historical Location Context -> Actor (if recorded)
 *   -> Light-blue Source/Operation Type Badge (+ optional document code).
 * - Empty History State: Truthful "Chưa có lịch sử hoạt động" without fabricating events.
 */
export const EpcActivityTimeline: React.FC<EpcActivityTimelineProps> = ({
  events,
}) => {
  return (
    <section aria-labelledby="epc-activity-history-heading" className="space-y-[12px]">
      <h2
        id="epc-activity-history-heading"
        className="text-[15px] font-bold leading-[22px] text-[#101828]"
      >
        Lịch sử hoạt động
      </h2>

      {events.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-[14px] px-[16px] py-[28px] text-center space-y-[8px]">
          <div className="w-[40px] h-[40px] rounded-full bg-[#F3F4F6] text-[#6A7282] mx-auto flex items-center justify-center">
            <History className="w-[20px] h-[20px]" aria-hidden="true" />
          </div>
          <p className="text-[14px] font-semibold leading-[20px] text-[#101828]">
            Chưa có lịch sử hoạt động
          </p>
          <p className="text-[13px] font-normal leading-[18px] text-[#6A7282]">
            Chưa ghi nhận giao dịch nghiệp vụ nào đã hoàn thành cho mã EPC này.
          </p>
        </div>
      ) : (
        <ol className="list-none m-0 p-0 flex flex-col">
          {events.map((event, index) => {
            const isLast = index === events.length - 1;

            return (
              <li
                key={event.eventId}
                className="flex items-stretch gap-[12px]"
              >
                {/* Left Vertical Timeline Rail (auto-stretches to dynamic card height) */}
                <div
                  aria-hidden="true"
                  className="w-[20px] shrink-0 flex flex-col items-center"
                >
                  <span className="w-[10px] h-[10px] rounded-full bg-[#2B7FFF] ring-[3px] ring-[#DBEAFE] mt-[18px] shrink-0" />
                  {!isLast && (
                    <div className="flex-1 w-[1.5px] bg-[#93C5FD] relative flex items-center justify-center my-[3px] min-h-[24px]">
                      <span className="bg-[var(--color-app-background)] py-[1px] flex items-center justify-center">
                        <ChevronDown
                          className="w-[13px] h-[13px] text-[#3B82F6]"
                          strokeWidth={2.2}
                        />
                      </span>
                    </div>
                  )}
                </div>

                {/* Right Activity Event Card */}
                <div
                  className={`flex-1 min-w-0 ${!isLast ? 'pb-[12px]' : ''}`}
                >
                  <div className="bg-white border border-[#E5E7EB] rounded-[14px] p-[16px]">
                    {/* Row 1: Event Timestamp */}
                    <p className="text-[13px] font-normal leading-[18px] text-[#6A7282] tabular-nums">
                      {event.timestampDisplay}
                    </p>

                    {/* Row 2: Event Action Name */}
                    <p className="mt-[6px] text-[16px] font-bold leading-[22px] text-[#101828] break-words">
                      {event.actionName}
                    </p>

                    {/* Row 3: Historical Event Location Context */}
                    <p className="mt-[4px] text-[14px] font-normal leading-[20px] text-[#4A5565] break-words">
                      {event.locationContext}
                    </p>

                    {/* Row 4: Recorded Actor (only rendered when authoritatively present) */}
                    {event.actorDisplay && (
                      <div className="mt-[6px] flex items-center gap-[6px] text-[13px] font-normal leading-[18px] text-[#4A5565]">
                        <User
                          className="w-[14px] h-[14px] text-[#6A7282] shrink-0"
                          aria-hidden="true"
                        />
                        <span className="break-words">{event.actorDisplay}</span>
                      </div>
                    )}

                    {/* Row 5: Light-Blue Source/Operation Type Badge + Optional Document Reference */}
                    <div className="mt-[10px] flex items-center flex-wrap gap-[8px]">
                      <span className="inline-flex items-center px-[10px] py-[4px] rounded-[6px] bg-[#EFF6FF] text-[#1D4ED8] text-[12px] font-semibold leading-[16px] whitespace-nowrap">
                        {event.sourceBadgeLabel}
                      </span>
                      {event.documentCode && (
                        <span className="text-[12px] font-normal leading-[16px] text-[#6A7282] tabular-nums break-all">
                          {event.documentCode}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};
