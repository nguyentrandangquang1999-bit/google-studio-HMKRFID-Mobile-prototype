import { RadarSignalBand } from '../../../domain/models/epcRadar';

export interface RadarAudioCadenceSpec {
  band: RadarSignalBand;
  mode: 'SILENT' | 'INTERMITTENT' | 'CONTINUOUS';
  intervalMs: number | null;
  frequencyHz: number | null;
  pulseDurationMs: number | null;
}

export interface RadarAudioStatus {
  available: boolean;
  activeBand: RadarSignalBand;
  playing: boolean;
  unavailableReason: string | null;
}

/**
 * Prototype cadence specification (Section XXV — IMPLEMENTATION_PROPOSAL):
 * - NO_SIGNAL: silent
 * - WEAK_SIGNAL: short beep every 1050ms (*Bíp chậm*)
 * - STRONG_SIGNAL: short beep every 260ms (*Bíp nhanh*)
 * - FOUND: continuous modest-volume tone (*Bíp liên tục*) while found screen remains active
 */
export function getAudioCadenceSpec(
  band: RadarSignalBand
): RadarAudioCadenceSpec {
  switch (band) {
    case RadarSignalBand.WEAK_SIGNAL:
      return {
        band,
        mode: 'INTERMITTENT',
        intervalMs: 1050,
        frequencyHz: 880,
        pulseDurationMs: 95,
      };
    case RadarSignalBand.STRONG_SIGNAL:
      return {
        band,
        mode: 'INTERMITTENT',
        intervalMs: 260,
        frequencyHz: 1180,
        pulseDurationMs: 70,
      };
    case RadarSignalBand.FOUND:
      return {
        band,
        mode: 'CONTINUOUS',
        intervalMs: null,
        frequencyHz: 1420,
        pulseDurationMs: null,
      };
    case RadarSignalBand.NO_SIGNAL:
    default:
      return {
        band: RadarSignalBand.NO_SIGNAL,
        mode: 'SILENT',
        intervalMs: null,
        frequencyHz: null,
        pulseDurationMs: null,
      };
  }
}

type WebAudioContextCtor = typeof AudioContext;

function resolveAudioContextCtor(): WebAudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: WebAudioContextCtor;
    webkitAudioContext?: WebAudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

/**
 * Web Audio API Radar Beep Controller (Section XXV).
 * - Never autoplays before explicit user interaction (Bật radar / Vẫn tìm).
 * - Prevents overlapping audio loops and cleans up immediately on stop/back/unmount/visibility hide.
 * - Reports browser audio unavailability truthfully without throwing or breaking visual Radar.
 */
export class RadarAudioController {
  private audioCtx: AudioContext | null = null;
  private intervalHandle: ReturnType<typeof setInterval> | null = null;
  private continuousOsc: OscillatorNode | null = null;
  private continuousGain: GainNode | null = null;
  private activeBand: RadarSignalBand = RadarSignalBand.NO_SIGNAL;
  private playing = false;
  private unavailableReason: string | null = null;

  public initFromUserGesture(): RadarAudioStatus {
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) {
      this.unavailableReason =
        'Trình duyệt không hỗ trợ Web Audio API; Radar vẫn hoạt động trực quan.';
      return this.getStatus();
    }

    try {
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new Ctor();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {
          this.unavailableReason =
            'Trình duyệt đang chặn phát âm thanh tự động; Radar vẫn hoạt động trực quan.';
        });
      }
      this.unavailableReason = null;
    } catch {
      this.unavailableReason =
        'Không thể khởi tạo âm thanh Radar trên thiết bị hiện tại.';
    }

    return this.getStatus();
  }

  public setSignalBand(band: RadarSignalBand): RadarAudioStatus {
    if (this.activeBand === band && this.playing === (band !== RadarSignalBand.NO_SIGNAL)) {
      return this.getStatus();
    }

    this.stopCurrentLoopOnly();
    this.activeBand = band;

    const spec = getAudioCadenceSpec(band);
    if (spec.mode === 'SILENT') {
      this.playing = false;
      return this.getStatus();
    }

    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.playing = false;
      if (!this.unavailableReason) {
        this.unavailableReason =
          'Âm thanh chưa sẵn sàng hoặc bị trình duyệt chặn; chỉ hiển thị tín hiệu trực quan.';
      }
      return this.getStatus();
    }

    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {
        this.unavailableReason =
          'Trình duyệt đang chặn âm thanh; Radar vẫn cập nhật trực quan.';
      });
    }

    if (
      spec.mode === 'INTERMITTENT' &&
      spec.intervalMs &&
      spec.frequencyHz &&
      spec.pulseDurationMs
    ) {
      const freq = spec.frequencyHz;
      const dur = spec.pulseDurationMs;
      this.playing = true;
      this.playSinglePulse(freq, dur);
      this.intervalHandle = setInterval(() => {
        this.playSinglePulse(freq, dur);
      }, spec.intervalMs);
      return this.getStatus();
    }

    if (spec.mode === 'CONTINUOUS' && spec.frequencyHz) {
      this.startContinuousTone(spec.frequencyHz);
      this.playing = true;
      return this.getStatus();
    }

    return this.getStatus();
  }

  public stopAll(): void {
    this.stopCurrentLoopOnly();
    this.activeBand = RadarSignalBand.NO_SIGNAL;
    this.playing = false;
  }

  public dispose(): void {
    this.stopAll();
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      void this.audioCtx.close().catch(() => undefined);
    }
    this.audioCtx = null;
  }

  public getStatus(): RadarAudioStatus {
    return {
      available: Boolean(this.audioCtx) && !this.unavailableReason,
      activeBand: this.activeBand,
      playing: this.playing,
      unavailableReason: this.unavailableReason,
    };
  }

  private playSinglePulse(frequencyHz: number, durationMs: number): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequencyHz, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationMs / 1000 + 0.01);
    } catch {
      // Ignore transient Web Audio scheduling errors
    }
  }

  private startContinuousTone(frequencyHz: number): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state === 'closed') return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequencyHz, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.055, now + 0.04);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);

      this.continuousOsc = osc;
      this.continuousGain = gain;
    } catch {
      this.unavailableReason =
        'Không thể phát âm thanh liên tục trên trình duyệt hiện tại.';
    }
  }

  private stopCurrentLoopOnly(): void {
    if (this.intervalHandle !== null) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }

    if (this.continuousOsc) {
      try {
        if (this.continuousGain && this.audioCtx) {
          this.continuousGain.gain.setTargetAtTime(
            0.0001,
            this.audioCtx.currentTime,
            0.015
          );
        }
        this.continuousOsc.stop();
        this.continuousOsc.disconnect();
      } catch {
        // Already stopped
      }
      this.continuousOsc = null;
    }

    if (this.continuousGain) {
      try {
        this.continuousGain.disconnect();
      } catch {
        // Already disconnected
      }
      this.continuousGain = null;
    }
  }
}
