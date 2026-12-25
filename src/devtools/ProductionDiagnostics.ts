import { Input, type Scene } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import type { InputService, PrimaryActionSource } from '../input/InputService';
import { DiagnosticsAccess } from './DiagnosticsAccess';
import { DiagnosticsGestureOverlay } from './DiagnosticsGestureOverlay';

/** The lines of the gesture stay for a moment after it has worked. */
const COMPLETED_GESTURE_MILLISECONDS = 400;

/**
 * The hidden way to the Director bar in a published build: Shift+D at any time, or four fingers held
 * on the screen after a run has ended. Create it before the input adapter, so that a second finger
 * belongs to the gesture before it could become a press.
 */
export class ProductionDiagnostics {
  private readonly access = new DiagnosticsAccess();
  private badge?: Phaser.GameObjects.Text;
  private overlay?: DiagnosticsGestureOverlay;
  private hideOverlayAt: number | null = null;
  /** A touch after a run may still become the gesture, so it only retries once it is lifted. */
  private touchRetryPending = false;
  private viewport?: Readonly<ViewportSnapshot>;

  constructor(
    private readonly scene: Scene,
    private readonly inputService: InputService,
    private readonly onToggle: (enabled: boolean) => void,
  ) {
    const { input } = scene;
    input.on(Input.Events.POINTER_DOWN, this.handlePointerDown);
    input.on(Input.Events.POINTER_UP, this.handlePointerUp);
    input.on(Input.Events.POINTER_UP_OUTSIDE, this.handlePointerUp);
    input.keyboard?.on('keydown-D', this.handleKey);
    this.syncBadge();
  }

  isEnabled(): boolean {
    return this.access.isEnabled();
  }

  isGestureClaimed(): boolean {
    return this.access.isGestureClaimed();
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    this.viewport = viewport;
    const { height, safeArea, width } = viewport;
    const left = Math.min(width, safeArea.left);
    const right = width - Math.min(width - left, safeArea.right);
    const top = Math.min(height, safeArea.top);
    this.badge?.setPosition(Math.max(left + 8, right - 8), top + 56);
    this.overlay?.layout(left, top);
  }

  /** A run is on: every finger flies, and nothing of an earlier gesture remains. */
  rest(): void {
    this.access.setEligible(false);
    this.dropOverlay();
    this.touchRetryPending = false;
  }

  /** A run has ended. Fingers count from now on, but the switch waits until a retry is possible. */
  listen(paused: boolean): void {
    this.access.setEligible(!paused);
    this.dropOverlay();
    this.touchRetryPending = false;
  }

  update(paused: boolean, retryReady: boolean): void {
    this.access.setEligible(!paused);
    const toggled = retryReady ? this.access.update(performance.now()) : null;
    if (toggled !== null) this.handleToggle(toggled);
    this.renderGesture();
  }

  /** Decides whether this press, or the touch that was waiting, starts the next run now. */
  confirmsRetry(source: PrimaryActionSource | null): boolean {
    const claimed = this.access.isGestureClaimed();
    if (source === 'touch') this.touchRetryPending = !claimed;
    else if (source !== null) return true;
    if (!this.touchRetryPending || claimed) return false;
    if (this.inputService.getSnapshot().pointerHeld) return false;
    this.touchRetryPending = false;
    return true;
  }

  forgetTouch(): void {
    this.touchRetryPending = false;
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (event.shiftKey && !event.repeat) this.handleToggle(this.access.toggle());
  };

  private readonly handlePointerDown = (pointer: Phaser.Input.Pointer): void => {
    if (!pointer.wasTouch) return;
    this.access.pointerDown(pointer.id, performance.now());
    if (this.access.isGestureClaimed()) {
      this.touchRetryPending = false;
      this.inputService.releaseAll();
    }
    this.renderGesture();
  };

  private readonly handlePointerUp = (pointer: Phaser.Input.Pointer): void => {
    if (!pointer.wasTouch) return;
    // The system took the touch away, for example for an edge swipe. That is no wish to fly again.
    if (pointer.wasCanceled) this.touchRetryPending = false;
    this.access.pointerUp(pointer.id);
    this.renderGesture();
  };

  private handleToggle(enabled: boolean): void {
    this.hideOverlayAt = performance.now() + COMPLETED_GESTURE_MILLISECONDS;
    this.touchRetryPending = false;
    this.inputService.releaseAll();
    this.syncBadge();
    this.onToggle(enabled);
  }

  private syncBadge(): void {
    if (this.access.isEnabled()) {
      this.badge = this.scene.add
        .text(0, 0, 'DIAG', {
          color: '#ffd166',
          fontFamily: 'Arial, sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
        })
        .setOrigin(1, 0)
        .setDepth(10_000);
    } else {
      this.badge?.destroy();
      this.badge = undefined;
    }
  }

  private renderGesture(): void {
    if (!this.access.isGestureClaimed()) {
      this.hideOverlayAt = null;
      this.dropOverlay();
      return;
    }
    if (this.hideOverlayAt !== null && performance.now() >= this.hideOverlayAt) {
      this.dropOverlay();
      return;
    }
    if (!this.overlay) {
      this.overlay = new DiagnosticsGestureOverlay(this.scene);
      if (this.viewport) this.layout(this.viewport);
    }
    this.overlay.render(this.access.getGestureSnapshot(performance.now()));
  }

  private dropOverlay(): void {
    this.overlay?.destroy();
    this.overlay = undefined;
  }
}
