import type { Scene } from 'phaser';
import type { FlightTuningValues } from '../config/FlightTuningConfig';
import type { RunMotionValues } from '../config/RunMotionConfig';
import type { AppServices } from '../core/AppServices';
import type { DirectorPanelPlacement } from './DirectorResponsiveLayout';
import { DIRECTOR_FONT, DirectorStagePanel } from './DirectorStagePanel';

type TuningKey = keyof FlightTuningValues | keyof RunMotionValues;

interface ControlDefinition {
  readonly key: TuningKey;
  readonly label: string;
  readonly minimum: number;
  readonly step: number;
  readonly unit: string;
}

/** Prototype adjustment steps for rapid Director playtesting. */
const CONTROLS: ReadonlyArray<ControlDefinition> = [
  { key: 'gravity', label: 'Gravity', minimum: 0, step: 100, unit: 'px/s²' },
  { key: 'thrust', label: 'Thrust', minimum: 0, step: 100, unit: 'px/s²' },
  { key: 'maxFallVelocity', label: 'Max fall', minimum: 0, step: 25, unit: 'px/s' },
  { key: 'maxRiseVelocity', label: 'Max rise', minimum: 0, step: 25, unit: 'px/s' },
  // Hazards are planned from the time she needs to reach them, so a run must never stand still.
  { key: 'baseScrollSpeed', label: 'Scroll', minimum: 25, step: 25, unit: 'px/s' },
];
const STEPPER_STYLE = { fixedWidth: 32, fontSize: '20px', padding: { y: 2 } };

/**
 * Temporary Director controls for live PROTOTYPE flight and run-motion tuning.
 * The shared runtime configs remain the single sources of truth.
 */
export class DirectorTuningControls {
  private readonly panel: DirectorStagePanel;
  private readonly title: Phaser.GameObjects.Text;
  private readonly rows: ReadonlyArray<
    Readonly<Record<'label' | 'minus' | 'plus', Phaser.GameObjects.Text>>
  >;

  constructor(
    scene: Scene,
    private readonly services: Pick<AppServices, 'flightTuning' | 'input' | 'runMotion'>,
  ) {
    this.panel = new DirectorStagePanel(scene, services.input);
    this.title = this.panel.addText('DIRECTOR TUNING — PROTOTYPE', {
      color: '#ffffff',
      fontFamily: DIRECTOR_FONT,
      fontSize: '13px',
      fontStyle: 'bold',
    });
    this.rows = CONTROLS.map((control) => {
      const label = this.panel.addText(this.describe(control), {
        color: '#eaf1ff',
        fontFamily: DIRECTOR_FONT,
        fontSize: '13px',
      });
      const adjust = (step: number) => (): void => {
        const value = Math.max(control.minimum, this.getValue(control.key) + step);
        if (control.key === 'baseScrollSpeed') services.runMotion.update({ [control.key]: value });
        else services.flightTuning.update({ [control.key]: value });
        label.setText(this.describe(control));
      };
      return {
        label,
        minus: this.panel.addStepper('−', STEPPER_STYLE, adjust(-control.step)),
        plus: this.panel.addStepper('+', STEPPER_STYLE, adjust(control.step)),
      };
    });
  }

  layout(placement: Readonly<DirectorPanelPlacement>): void {
    const { width, x, y } = placement;
    this.panel.layout(placement);
    this.title.setPosition(x + 12, y + 10);
    for (const [index, { label, minus, plus }] of this.rows.entries()) {
      const rowY = y + 44 + index * 34;
      label.setPosition(x + 12, rowY);
      minus.setPosition(x + width - 72, rowY - 4);
      plus.setPosition(x + width - 34, rowY - 4);
    }
  }

  private describe({ key, label, unit }: Readonly<ControlDefinition>): string {
    return `${label}: ${this.getValue(key)} ${unit}`;
  }

  private getValue(key: TuningKey): number {
    return key === 'baseScrollSpeed'
      ? this.services.runMotion.getSnapshot().baseScrollSpeed
      : this.services.flightTuning.getSnapshot()[key];
  }
}
