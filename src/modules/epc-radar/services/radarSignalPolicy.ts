import { RadarSignalBand } from '../../../domain/models/epcRadar';

export interface RadarSignalPresentation {
  band: RadarSignalBand;
  label: string;
  beepCaption: string | null;
  emojiSymbol: string;
  panelBg: string;
  textColor: string;
  progressFill: string;
  haloColor: string | null;
  haloRadiusPercent: number;
}

/**
 * Validates finite normalized signal strength in [0, 100] (Section XXII).
 * Rejects NaN, Infinity, negative values, or values above 100.
 */
export function normalizeRadarSignalStrength(rawValue: number): number | null {
  if (typeof rawValue !== 'number' || !Number.isFinite(rawValue)) {
    return null;
  }
  if (rawValue < 0 || rawValue > 100) {
    return null;
  }
  return Math.round(rawValue);
}

/**
 * Prototype signal classification policy (Section XXII — P4-DECISION-013):
 * 0 -> NO_SIGNAL
 * 1..49 -> WEAK_SIGNAL
 * 50..99 -> STRONG_SIGNAL
 * 100 -> FOUND
 */
export function classifyRadarSignal(signalStrength: number): RadarSignalBand {
  const normalized = normalizeRadarSignalStrength(signalStrength);
  if (normalized === null || normalized === 0) {
    return RadarSignalBand.NO_SIGNAL;
  }
  if (normalized === 100) {
    return RadarSignalBand.FOUND;
  }
  if (normalized >= 50) {
    return RadarSignalBand.STRONG_SIGNAL;
  }
  return RadarSignalBand.WEAK_SIGNAL;
}

export function getRadarSignalPresentation(
  band: RadarSignalBand
): RadarSignalPresentation {
  switch (band) {
    case RadarSignalBand.WEAK_SIGNAL:
      return {
        band,
        label: 'Tín hiệu yếu',
        beepCaption: '*Bíp chậm*',
        emojiSymbol: '🔉',
        panelBg: '#FEF9C2',
        textColor: '#D08700',
        progressFill: '#F0B100',
        haloColor: 'rgba(250, 204, 21, 0.32)',
        haloRadiusPercent: 34,
      };
    case RadarSignalBand.STRONG_SIGNAL:
      return {
        band,
        label: 'Tín hiệu mạnh',
        beepCaption: '*Bíp nhanh*',
        emojiSymbol: '🔊',
        panelBg: '#FFEDD4',
        textColor: '#F54900',
        progressFill: '#FF6900',
        haloColor: 'rgba(255, 105, 0, 0.28)',
        haloRadiusPercent: 68,
      };
    case RadarSignalBand.FOUND:
      return {
        band,
        label: 'Đã tìm thấy!',
        beepCaption: '*Bíp liên tục*',
        emojiSymbol: '📢',
        panelBg: '#DCFCE7',
        textColor: '#00A63E',
        progressFill: '#00C950',
        haloColor: 'rgba(0, 201, 80, 0.22)',
        haloRadiusPercent: 98,
      };
    case RadarSignalBand.NO_SIGNAL:
    default:
      return {
        band: RadarSignalBand.NO_SIGNAL,
        label: 'Chưa phát hiện tín hiệu',
        beepCaption: null,
        emojiSymbol: '🔇',
        panelBg: '#F3F4F6',
        textColor: '#6A7282',
        progressFill: '#E5E7EB',
        haloColor: null,
        haloRadiusPercent: 0,
      };
  }
}
