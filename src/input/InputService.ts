export type PointerSource = 'mouse' | 'touch' | 'pen' | 'unknown';
export type PrimaryActionSource = PointerSource | 'keyboard';

export interface InputSnapshot {
  activePointerId: number | null;
  gameplayBlocked: boolean;
  pointerHeld: boolean;
  pointerSource: PointerSource | null;
  spaceHeld: boolean;
  thrustHeld: boolean;
}

interface PrimaryAction {
  readonly pointerId: number | null;
  readonly source: PrimaryActionSource;
}

/** Converts device state into gameplay intent without exposing Phaser input objects. */
export class InputService {
  private gameplayBlocked = false;
  /** Every accepted pointer that is still down, oldest first. The oldest one is the active pointer. */
  private readonly heldPointers = new Map<number, PointerSource>();
  /** A fresh press that nobody has consumed yet. */
  private primaryAction: PrimaryAction | null = null;
  private spaceHeld = false;

  pressPointer(pointerId: number, source: PointerSource): void {
    if (this.gameplayBlocked || this.heldPointers.has(pointerId)) {
      return;
    }

    // A further finger only takes the thrust over; it never counts as a press of its own.
    if (this.heldPointers.size === 0) this.primaryAction = { pointerId, source };
    this.heldPointers.set(pointerId, source);
  }

  releasePointer(pointerId: number): void {
    this.heldPointers.delete(pointerId);
  }

  /** The system took the touch away, so a press that nobody has consumed yet was not meant for us. */
  cancelPointer(pointerId: number): void {
    this.releasePointer(pointerId);
    if (this.primaryAction?.pointerId === pointerId) this.primaryAction = null;
  }

  setSpaceHeld(held: boolean): void {
    if (!held) {
      this.spaceHeld = false;
      return;
    }

    if (!this.gameplayBlocked) {
      if (!this.spaceHeld) {
        this.primaryAction = { pointerId: null, source: 'keyboard' };
      }
      this.spaceHeld = true;
    }
  }

  /** Consumes a fresh accepted touch, primary-mouse, or Space press exactly once. */
  consumePrimaryActionPress(): boolean {
    return this.consumePrimaryActionPressSource() !== null;
  }

  /** Returns the accepted action source so run-end touch retry can wait for pointer release. */
  consumePrimaryActionPressSource(): PrimaryActionSource | null {
    const source = this.primaryAction?.source ?? null;
    this.primaryAction = null;
    return source;
  }

  setGameplayBlocked(blocked: boolean): void {
    if (this.gameplayBlocked === blocked) {
      return;
    }

    this.gameplayBlocked = blocked;

    if (blocked) {
      this.releaseAll();
    }
  }

  releaseAll(): void {
    this.heldPointers.clear();
    this.primaryAction = null;
    this.spaceHeld = false;
  }

  isThrustHeld(): boolean {
    return !this.gameplayBlocked && (this.heldPointers.size > 0 || this.spaceHeld);
  }

  getSnapshot(): InputSnapshot {
    const [activePointerId = null] = this.heldPointers.keys();
    const [pointerSource = null] = this.heldPointers.values();
    return {
      activePointerId,
      gameplayBlocked: this.gameplayBlocked,
      pointerHeld: this.heldPointers.size > 0,
      pointerSource,
      spaceHeld: this.spaceHeld,
      thrustHeld: this.isThrustHeld(),
    };
  }
}
