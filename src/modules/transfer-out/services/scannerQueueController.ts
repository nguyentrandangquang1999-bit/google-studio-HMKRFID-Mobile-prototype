/**
 * Deterministic RFID Simulation Queue Controller (P1-F08C).
 * Guarantees:
 * - Pause stops emission immediately without dropping unemitted items.
 * - Resume continues strictly from the saved cursor (remaining initialBurst, then resumeBurst)
 *   with zero lost events and zero resume-induced duplicate emissions.
 * - Cancel clears pending queue cleanly.
 */

export type ScannerQueuePhase =
  | 'IDLE'
  | 'INITIAL_RUNNING'
  | 'INITIAL_COMPLETE_PAUSED'
  | 'RESUME_RUNNING'
  | 'COMPLETED'
  | 'CANCELLED';

export interface ScannerQueueSnapshot {
  phase: ScannerQueuePhase;
  running: boolean;
  emittedCount: number;
  remainingInitialCount: number;
  remainingResumeCount: number;
  remainingTotal: number;
}

export class ScannerQueueController {
  private initialQueue: string[];
  private resumeQueue: string[];
  private initialCursor = 0;
  private resumeCursor = 0;
  private emittedCount = 0;
  private phase: ScannerQueuePhase = 'IDLE';
  private running = false;

  constructor(initialBurst: readonly string[], resumeBurst: readonly string[]) {
    this.initialQueue = [...initialBurst];
    this.resumeQueue = [...resumeBurst];
  }

  public reset(
    initialBurst: readonly string[],
    resumeBurst: readonly string[]
  ): void {
    this.initialQueue = [...initialBurst];
    this.resumeQueue = [...resumeBurst];
    this.initialCursor = 0;
    this.resumeCursor = 0;
    this.emittedCount = 0;
    this.phase = 'IDLE';
    this.running = false;
  }

  public start(): void {
    if (this.phase === 'CANCELLED' || this.phase === 'COMPLETED') {
      return;
    }
    this.running = true;
    if (this.initialCursor < this.initialQueue.length) {
      this.phase = 'INITIAL_RUNNING';
    } else if (this.resumeCursor < this.resumeQueue.length) {
      this.phase = 'INITIAL_COMPLETE_PAUSED';
    } else {
      this.phase = 'COMPLETED';
      this.running = false;
    }
  }

  public pause(): void {
    if (this.phase === 'CANCELLED' || this.phase === 'COMPLETED') {
      return;
    }
    this.running = false;
    if (
      this.phase === 'INITIAL_RUNNING' &&
      this.initialCursor >= this.initialQueue.length
    ) {
      this.phase = 'INITIAL_COMPLETE_PAUSED';
    }
  }

  public resume(): void {
    if (this.phase === 'CANCELLED' || this.phase === 'COMPLETED') {
      return;
    }
    const remainingTotal = this.getRemainingTotal();
    if (remainingTotal === 0) {
      this.phase = 'COMPLETED';
      this.running = false;
      return;
    }
    this.running = true;
    // Once user resumes after pause, drain any unfinished initialBurst items first,
    // followed seamlessly by resumeBurst items without losing or duplicating any event.
    this.phase = 'RESUME_RUNNING';
  }

  public cancel(): void {
    this.running = false;
    this.phase = 'CANCELLED';
    this.initialQueue = [];
    this.resumeQueue = [];
    this.initialCursor = 0;
    this.resumeCursor = 0;
  }

  /**
   * Emits the next queued EPC code if the controller is actively running.
   * Returns null when paused, idle, cancelled, or no more items remain in the current wave.
   */
  public takeNext(): string | null {
    if (!this.running) {
      return null;
    }

    if (this.phase === 'INITIAL_RUNNING') {
      if (this.initialCursor < this.initialQueue.length) {
        const next = this.initialQueue[this.initialCursor];
        this.initialCursor += 1;
        this.emittedCount += 1;
        if (this.initialCursor >= this.initialQueue.length) {
          this.phase =
            this.resumeCursor < this.resumeQueue.length
              ? 'INITIAL_COMPLETE_PAUSED'
              : 'COMPLETED';
        }
        return next;
      }
      this.phase =
        this.resumeCursor < this.resumeQueue.length
          ? 'INITIAL_COMPLETE_PAUSED'
          : 'COMPLETED';
      return null;
    }

    if (this.phase === 'RESUME_RUNNING') {
      if (this.initialCursor < this.initialQueue.length) {
        const next = this.initialQueue[this.initialCursor];
        this.initialCursor += 1;
        this.emittedCount += 1;
        return next;
      }
      if (this.resumeCursor < this.resumeQueue.length) {
        const next = this.resumeQueue[this.resumeCursor];
        this.resumeCursor += 1;
        this.emittedCount += 1;
        if (this.resumeCursor >= this.resumeQueue.length) {
          this.phase = 'COMPLETED';
          this.running = false;
        }
        return next;
      }
      this.phase = 'COMPLETED';
      this.running = false;
      return null;
    }

    return null;
  }

  public hasNextInActiveWave(): boolean {
    if (!this.running) return false;
    if (this.phase === 'INITIAL_RUNNING') {
      return this.initialCursor < this.initialQueue.length;
    }
    if (this.phase === 'RESUME_RUNNING') {
      return (
        this.initialCursor < this.initialQueue.length ||
        this.resumeCursor < this.resumeQueue.length
      );
    }
    return false;
  }

  public getRemainingInitialCount(): number {
    return Math.max(0, this.initialQueue.length - this.initialCursor);
  }

  public getRemainingResumeCount(): number {
    return Math.max(0, this.resumeQueue.length - this.resumeCursor);
  }

  public getRemainingTotal(): number {
    return this.getRemainingInitialCount() + this.getRemainingResumeCount();
  }

  public getSnapshot(): ScannerQueueSnapshot {
    return {
      phase: this.phase,
      running: this.running,
      emittedCount: this.emittedCount,
      remainingInitialCount: this.getRemainingInitialCount(),
      remainingResumeCount: this.getRemainingResumeCount(),
      remainingTotal: this.getRemainingTotal(),
    };
  }
}
