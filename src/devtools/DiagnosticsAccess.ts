export const DIAGNOSTICS_STORAGE_KEY = 'mgd:diagnostics-enabled';
export const DIAGNOSTICS_REQUIRED_TOUCH_COUNT = 4;
export const DIAGNOSTICS_JOIN_WINDOW_MILLISECONDS = 1_000;
export const DIAGNOSTICS_HOLD_MILLISECONDS = 2_000;

type DiagnosticsGesturePhase =
  'idle' | 'joining' | 'holding' | 'failed-await-release' | 'completed-await-release';

export interface DiagnosticsGestureSnapshot {
  readonly phase: DiagnosticsGesturePhase;
  readonly touchCount: number;
  readonly joinElapsedMilliseconds: number;
  readonly holdElapsedMilliseconds: number;
}

const readPersistedDiagnosticsEnabled = (): boolean => {
  try {
    return window.localStorage.getItem(DIAGNOSTICS_STORAGE_KEY) === 'true';
  } catch {
    // A locked-down browser refuses even to hand out its storage.
    return false;
  }
};

/** Owns the switch for production diagnostics and its touch sequence on the death screen. */
export class DiagnosticsAccess {
  private readonly touches = new Set<number>();
  private eligible = false;
  private enabled = readPersistedDiagnosticsEnabled();
  private claimed = false;
  private phase: DiagnosticsGesturePhase = 'idle';
  private startedAt = 0;
  private holdStartedAt = 0;
  private joinElapsed = 0;
  private holdElapsed = 0;

  isEnabled(): boolean {
    return this.enabled;
  }

  isGestureClaimed(): boolean {
    return this.claimed;
  }

  setEligible(eligible: boolean): void {
    this.eligible = eligible;
    if (!eligible) this.resetGesture();
  }

  pointerDown(pointerId: number, nowMilliseconds: number): void {
    if (!this.eligible || this.touches.has(pointerId)) return;
    this.expireJoin(nowMilliseconds);
    if (this.touches.size === 0) {
      this.phase = 'joining';
      this.startedAt = nowMilliseconds;
    }
    this.touches.add(pointerId);
    if (this.touches.size >= 2) this.claimed = true;

    if (this.phase === 'failed-await-release' || this.phase === 'completed-await-release') return;
    if (this.touches.size > DIAGNOSTICS_REQUIRED_TOUCH_COUNT) {
      this.fail();
    } else if (this.touches.size === DIAGNOSTICS_REQUIRED_TOUCH_COUNT) {
      this.joinElapsed = nowMilliseconds - this.startedAt;
      this.phase = 'holding';
      this.holdStartedAt = nowMilliseconds;
    }
  }

  pointerUp(pointerId: number): void {
    if (!this.touches.delete(pointerId)) return;
    if (this.touches.size === 0) {
      this.resetGesture();
    } else if (this.phase === 'holding') {
      this.fail();
    }
  }

  /** Returns the new state of the switch when the hold has just worked. */
  update(nowMilliseconds: number): boolean | null {
    this.expireJoin(nowMilliseconds);
    if (this.phase !== 'holding') return null;
    this.holdElapsed = Math.min(
      DIAGNOSTICS_HOLD_MILLISECONDS,
      nowMilliseconds - this.holdStartedAt,
    );
    if (this.holdElapsed < DIAGNOSTICS_HOLD_MILLISECONDS) return null;
    this.phase = 'completed-await-release';
    return this.toggle();
  }

  /** Straight switch for a keyboard; touch goes through the hold gesture. */
  toggle(): boolean {
    this.enabled = !this.enabled;
    try {
      window.localStorage.setItem(DIAGNOSTICS_STORAGE_KEY, String(this.enabled));
    } catch {
      // Diagnostics remain usable for the current session when storage is unavailable.
    }
    return this.enabled;
  }

  getGestureSnapshot(nowMilliseconds: number): DiagnosticsGestureSnapshot {
    this.expireJoin(nowMilliseconds);
    return {
      phase: this.phase,
      touchCount: this.touches.size,
      joinElapsedMilliseconds:
        this.phase === 'joining' ? nowMilliseconds - this.startedAt : this.joinElapsed,
      holdElapsedMilliseconds: this.holdElapsed,
    };
  }

  private expireJoin(nowMilliseconds: number): void {
    if (
      this.phase === 'joining' &&
      nowMilliseconds - this.startedAt > DIAGNOSTICS_JOIN_WINDOW_MILLISECONDS
    ) {
      this.joinElapsed = DIAGNOSTICS_JOIN_WINDOW_MILLISECONDS;
      this.fail();
    }
  }

  private fail(): void {
    this.phase = 'failed-await-release';
    this.holdElapsed = 0;
  }

  private resetGesture(): void {
    this.touches.clear();
    this.claimed = false;
    this.phase = 'idle';
    this.joinElapsed = 0;
    this.holdElapsed = 0;
  }
}
