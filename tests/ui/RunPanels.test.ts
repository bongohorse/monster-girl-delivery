import { describe, expect, it } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import { LARGEST_SHAKE } from '../../src/game/Stage';
import { PausePanel } from '../../src/ui/RunPanels';
import { createDisplayScene } from '../support/DisplayObjectFake';

describe('PausePanel', () => {
  // A jackpot still shakes the picture when the player pauses right then.
  it('dims the whole picture, also while it shakes', () => {
    const viewport = new ViewportService(1_040, 480).getSnapshot();
    const { objects, scene } = createDisplayScene();
    const panel = new PausePanel(scene, { onSong: () => undefined, onSoundSet: () => undefined });
    panel.layout(viewport);
    panel.setVisible(true);

    const shade = objects.find(({ kind }) => kind === 'rectangle');
    const { height = 0, visible, width = 0, x = 0, y = 0 } = shade ?? {};
    expect(visible).toBe(true);
    expect(x).toBeLessThanOrEqual(-LARGEST_SHAKE);
    expect(y).toBeLessThanOrEqual(-LARGEST_SHAKE);
    expect(x + width).toBeGreaterThanOrEqual(viewport.width + LARGEST_SHAKE);
    expect(y + height).toBeGreaterThanOrEqual(viewport.height + LARGEST_SHAKE);
  });
});
