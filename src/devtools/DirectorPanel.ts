import type { Scene } from 'phaser';
import type { AppServices } from '../core/AppServices';
import type { ViewportSnapshot } from '../core/ViewportService';
import type { GeneratedHazardStreamState } from '../generation/GeneratedHazardStream';
import type { TelegraphedHazardSimulationState } from '../hazards/TelegraphedHazardSimulation';
import {
  DIRECTOR_DIAGNOSTIC_PAGES,
  DirectorEncounterDiagnostics,
} from './DirectorEncounterDiagnostics';
import type { DirectorPanelPlacement } from './DirectorResponsiveLayout';
import { DirectorStagePanel } from './DirectorStagePanel';

const REFRESH_MILLISECONDS = 250;
const RUN_BUTTON_GAP = 8;
const RUN_BUTTON_STYLE = { fontSize: '12px', fontStyle: 'bold', padding: { y: 6 } };

export const fitDirectorDiagnosticLines = (lines: readonly string[], width: number): string[] => {
  const columns = Math.max(1, Math.floor(width / 6.6));
  return lines
    .slice(0, 8)
    .map((line) => (line.length <= columns ? line : `${line.slice(0, columns - 1)}…`));
};

/** Paged, read-only evidence of the generated course at 4 Hz, and two ways to restart it. */
export class DirectorPanel {
  private readonly panel: DirectorStagePanel;
  private readonly text: Phaser.GameObjects.Text;
  private readonly pageButton: Phaser.GameObjects.Text;
  private readonly runButtons: ReadonlyArray<Phaser.GameObjects.Text>;
  private readonly evidence = new DirectorEncounterDiagnostics();
  readonly observeEncounter = this.evidence.observe;
  private elapsedSinceRefresh = Number.POSITIVE_INFINITY;
  private page = 0;
  private textWidth = 0;

  constructor(
    scene: Scene,
    private readonly services: Pick<AppServices, 'input' | 'lifecycle'>,
    restartSameSeed: () => void,
    startNewSeed: () => void,
  ) {
    this.panel = new DirectorStagePanel(scene, services.input);
    this.text = this.panel.addText('', {
      color: '#eaf1ff',
      fontFamily: 'monospace',
      fontSize: '11px',
      lineSpacing: 2,
    });
    this.pageButton = this.panel.addButton(
      '',
      { fontFamily: 'monospace', fontSize: '12px', padding: { y: 4 } },
      () => this.showPage((this.page + 1) % DIRECTOR_DIAGNOSTIC_PAGES.length),
    );
    this.runButtons = [
      this.panel.addButton('Restart same seed', RUN_BUTTON_STYLE, restartSameSeed),
      this.panel.addButton('New random seed', RUN_BUTTON_STYLE, startNewSeed),
    ];
    for (const button of this.runButtons) this.panel.blockUnder(button);
    this.showPage(0);
  }

  reset(): void {
    this.evidence.reset();
    this.elapsedSinceRefresh = Number.POSITIVE_INFINITY;
    this.panel.cancelPress();
  }

  layout(placement: Readonly<DirectorPanelPlacement>): void {
    const { height, width, x, y } = placement;
    this.textWidth = Math.max(1, width - 24);
    this.panel.layout(placement);
    this.pageButton.setPosition(x + 12, y + 8).setFixedSize(Math.max(1, this.textWidth - 36), 24);
    this.text.setPosition(x + 12, y + 40);
    const runButtonWidth = (this.textWidth - RUN_BUTTON_GAP) / 2;
    for (const [index, button] of this.runButtons.entries()) {
      button
        .setPosition(x + 12 + index * (runButtonWidth + RUN_BUTTON_GAP), y + height - 40)
        .setFixedSize(runButtonWidth, 32);
    }
    this.elapsedSinceRefresh = Number.POSITIVE_INFINITY;
  }

  update(
    frameDeltaMilliseconds: number,
    viewport: Readonly<ViewportSnapshot>,
    stream: Readonly<GeneratedHazardStreamState>,
    telegraphs: Readonly<TelegraphedHazardSimulationState>,
  ): void {
    if (this.panel.isHidden()) {
      this.elapsedSinceRefresh = Number.POSITIVE_INFINITY;
      return;
    }
    // The last page is empty and gives the stage back.
    if (this.page === DIRECTOR_DIAGNOSTIC_PAGES.length - 1) return;
    this.elapsedSinceRefresh += frameDeltaMilliseconds;
    if (this.elapsedSinceRefresh < REFRESH_MILLISECONDS) return;
    this.elapsedSinceRefresh = 0;
    const lines = this.evidence.lines(this.page, {
      input: this.services.input.getSnapshot(),
      lifecycle: this.services.lifecycle.getSnapshot(),
      stream,
      telegraphs,
      viewport,
    });
    this.text.setText(fitDirectorDiagnosticLines(lines, this.textWidth));
  }

  private showPage(page: number): void {
    this.page = page;
    this.text.setText('');
    this.pageButton.setText(
      `M5 ${DIRECTOR_DIAGNOSTIC_PAGES[page]} ${page + 1}/${DIRECTOR_DIAGNOSTIC_PAGES.length} ›`,
    );
    this.elapsedSinceRefresh = Number.POSITIVE_INFINITY;
  }
}
