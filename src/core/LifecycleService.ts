import type { InputService } from '../input/InputService';
import type { TimeService } from './TimeService';

export type PauseReason = 'blur' | 'hidden' | 'portrait' | 'suspended' | 'user';

export type LifecycleListener = (paused: boolean, reason: PauseReason) => void;

export interface LifecycleSnapshot {
  pauseReasons: readonly PauseReason[];
  paused: boolean;
}

/** Coordinates lifecycle state without letting one resume event override another pause reason. */
export class LifecycleService {
  private readonly pauseReasons = new Set<PauseReason>();
  private listener: LifecycleListener | null = null;

  constructor(
    private readonly timeService: TimeService,
    private readonly inputService: InputService,
  ) {}

  /** One owner, the active scene, may react while the frame loop itself is asleep. */
  setListener(listener: LifecycleListener | null): void {
    this.listener = listener;
  }

  pause(reason: PauseReason): void {
    this.pauseReasons.add(reason);
    this.inputService.releaseAll();
    this.timeService.pause();
    this.listener?.(true, reason);
  }

  resume(reason: PauseReason): void {
    this.pauseReasons.delete(reason);

    if (this.pauseReasons.size === 0) {
      this.timeService.resume();
    }
    this.listener?.(this.isPaused(), reason);
  }

  isPausedBy(reason: PauseReason): boolean {
    return this.pauseReasons.has(reason);
  }

  isPaused(): boolean {
    return this.pauseReasons.size > 0;
  }

  getSnapshot(): LifecycleSnapshot {
    return {
      pauseReasons: [...this.pauseReasons].sort(),
      paused: this.isPaused(),
    };
  }
}
