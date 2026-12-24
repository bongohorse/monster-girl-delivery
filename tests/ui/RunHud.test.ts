import { describe, expect, it, vi } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import { residentFrame } from '../../src/entities/GameArt';
import { createPrototypeRunResultSnapshot } from '../../src/systems/PrototypeRunResult';
import { GAME_TEXT } from '../../src/ui/GameText';
import { RunHud, type RunHudState } from '../../src/ui/RunHud';
import { ResultPanel, TitlePanel } from '../../src/ui/RunPanels';
import { createDisplayScene } from '../support/DisplayObjectFake';

const viewport = new ViewportService(1_040, 480).getSnapshot();

const createState = (overrides: Partial<RunHudState> = {}): RunHudState => ({
  bestDistance: 0,
  carrying: false,
  coins: 0,
  customerIndex: 0,
  deliveries: 0,
  distanceToStop: 1_000,
  runDistance: 0,
  ...overrides,
});

describe('RunHud', () => {
  it('leads from the parcel to the customer and names a beaten record', () => {
    const { scene, shown, texts } = createDisplayScene();
    const hud = new RunHud(scene, { onMuteToggle: vi.fn(), onPauseToggle: vi.fn() });
    hud.layout(viewport);
    hud.setRunning(true);

    hud.update(createState({ bestDistance: 5_000 }));
    expect(texts()).toEqual(expect.arrayContaining(['0 m', '500 m', '100 m']));
    expect(shown(residentFrame(2, 'wave'))).toHaveLength(0);

    hud.update(
      createState({
        bestDistance: 5_000,
        carrying: true,
        customerIndex: 2,
        distanceToStop: 420,
        runDistance: 5_400,
      }),
    );
    expect(shown(residentFrame(2, 'wave'))).toHaveLength(1);
    expect(texts()).toEqual(expect.arrayContaining(['540 m', GAME_TEXT.newRecord, '42 m']));

    hud.update(createState({ bestDistance: 5_000, distanceToStop: null, runDistance: 5_500 }));
    expect(texts()).not.toContain('42 m');
  });

  it('offers the sound button everywhere but above a running flight', () => {
    const { scene, shown } = createDisplayScene();
    const hud = new RunHud(scene, { onMuteToggle: vi.fn(), onPauseToggle: vi.fn() });
    const offered = () => shown('button-sound').length === 1;
    hud.setRunning(false);
    expect(offered()).toBe(true);
    hud.setRunning(true);
    expect(offered()).toBe(false);
    hud.setPaused(true);
    expect(offered()).toBe(true);
    hud.setPaused(false);
    expect(offered()).toBe(false);
  });
});

describe('ResultPanel', () => {
  it('adds each revealed delivery bonus until the total matches the immutable result', () => {
    const { scene, texts } = createDisplayScene();
    const panel = new ResultPanel(scene);
    panel.layout(viewport);
    const result = createPrototypeRunResultSnapshot(12_340, {
      collectedCount: 7,
      collectedValue: 7,
      deliveryCount: 2,
      earnedReward: 7,
      grazeCount: 3,
    });
    const base = { newRecord: false, previousBest: 20_000, result, retryReady: false };

    panel.show({ ...base, revealedDeliveries: 0 });
    expect(texts()).toEqual(expect.arrayContaining(['1,234 m', '2,000 m', '7', '0', '3']));
    expect(texts()).not.toContain(GAME_TEXT.retry);
    expect(texts()).not.toContain(GAME_TEXT.newRecord);

    panel.show({ ...base, retryReady: true, revealedDeliveries: 2 });
    expect(texts()).toContain(String(result.earnedReward));
    expect(texts()).toContain(GAME_TEXT.retry);
  });
});

describe('TitlePanel', () => {
  it('teaches the control on the button until the first run is over', () => {
    const { scene, texts } = createDisplayScene();
    const panel = new TitlePanel(scene);
    panel.show(0);
    expect(texts()).toEqual([GAME_TEXT.firstStart]);
    panel.show(12_340);
    expect(texts()).toEqual(expect.arrayContaining([GAME_TEXT.start, '1,234 m']));
  });
});
