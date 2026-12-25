import { assertNonNegativeFinite } from './NumberChecks';

export interface RunMotionValues {
  /** Horizontal world-scroll speed magnitude in pixels per second. */
  baseScrollSpeed: number;
}

/** Prototype starting value only; it must remain adjustable through playtesting. */
export const PROTOTYPE_RUN_MOTION_DEFAULTS: Readonly<RunMotionValues> = Object.freeze({
  baseScrollSpeed: 300,
});

/** Owns the live horizontal run-motion tuning state shared by the application. */
export class RunMotionConfig {
  private snapshot: Readonly<RunMotionValues> = PROTOTYPE_RUN_MOTION_DEFAULTS;

  update({ baseScrollSpeed }: Readonly<RunMotionValues>): void {
    assertNonNegativeFinite(baseScrollSpeed, 'baseScrollSpeed');
    if (baseScrollSpeed === this.snapshot.baseScrollSpeed) {
      return;
    }
    this.snapshot = Object.freeze({ baseScrollSpeed });
  }

  getSnapshot(): Readonly<RunMotionValues> {
    return this.snapshot;
  }
}
