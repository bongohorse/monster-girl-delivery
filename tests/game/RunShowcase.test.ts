import type { Scene } from 'phaser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioService } from '../../src/audio/AudioService';
import { SILENT_SOUNDSCAPE } from '../../src/audio/HazardSoundscape';
import { Haptics } from '../../src/core/Haptics';
import { ViewportService } from '../../src/core/ViewportService';
import { RunEffects } from '../../src/entities/RunEffects';
import { RunShowcase, type RunShowcaseFrame } from '../../src/game/RunShowcase';
import { createFirstDeliveryRoute } from '../../src/generation/FirstDeliveryRoute';
import { PROTOTYPE_GEM_VALUE } from '../../src/generation/GeneratedCollectibles';
import { SaveManager } from '../../src/persistence/SaveManager';
import { EMPTY_DRAGON_MOUNT_RUN_STATE } from '../../src/systems/DragonMount';
import { EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE } from '../../src/systems/PrototypeCollectibles';
import { createPrototypeRunResultSnapshot } from '../../src/systems/PrototypeRunResult';
import type { PrototypeRunState } from '../../src/systems/PrototypeRunSimulation';
import { PlacePicker } from '../../src/ui/PlacePicker';
import { RunHud } from '../../src/ui/RunHud';
import { PausePanel, ResultPanel } from '../../src/ui/RunPanels';
import { createAudioDevice, settle } from '../support/AudioDeviceFake';

vi.mock('../../src/entities/RunEffects');
vi.mock('../../src/entities/RecordMark', async (original) => {
  const { RecordMark } = await original<typeof import('../../src/entities/RecordMark')>();
  const image = () => {
    const self = new Proxy({}, { get: () => () => self });
    return self;
  };
  return {
    RecordMark: class extends RecordMark {
      constructor() {
        super({ add: { image } } as unknown as Scene);
      }
    },
  };
});
vi.mock('../../src/ui/RunHud');
vi.mock('../../src/ui/PlacePicker');
vi.mock('../../src/ui/RunPanels');

const BOUNDS = { ceilingY: 28, floorY: 362 };

const createFrame = (overrides: Partial<RunShowcaseFrame> = {}): RunShowcaseFrame => ({
  blastPoints: [],
  burnPoints: [],
  courierGrounded: false,
  courierX: 200,
  courierY: 195,
  crash: null,
  deliveryRoute: createFirstDeliveryRoute(BOUNDS),
  fire: null,
  frozen: false,
  onWater: false,
  runState: {
    phase: 'running',
    motion: { distance: 500 },
    flight: { positionY: 195, velocityY: 0 },
  } satisfies PrototypeRunState,
  scrollSpeed: 350,
  soundscape: SILENT_SOUNDSCAPE,
  stepCount: 0,
  streetY: 416,
  thrusting: false,
  tierIndex: 0,
  ...overrides,
});

const createShowcase = (save = new SaveManager(null)) => {
  const audio = {
    play: vi.fn(),
    preload: vi.fn(),
    preview: vi.fn(),
    setBeam: vi.fn(),
    setHum: vi.fn(),
    setMood: vi.fn(),
    setMuted: vi.fn(),
    setSong: vi.fn<AudioService['setSong']>(),
    setSoundSet: vi.fn<AudioService['setSoundSet']>(),
    setThrust: vi.fn(),
    unlock: vi.fn(),
  };
  const showcase = new RunShowcase(
    {} as Scene,
    { audio: audio as unknown as AudioService, haptics: new Haptics(), save },
    { onPauseToggle: vi.fn(), onPlaceChoice: vi.fn() },
  );
  showcase.layout(new ViewportService(1_040, 480).getSnapshot(), 1);
  return { audio, save, showcase };
};

const latest = <T>(type: new (...args: never[]) => T): T => {
  const instance = vi.mocked(type).mock.instances.slice(-1)[0];
  if (!instance) throw new Error('Expected the showcase to create this part.');
  return instance as T;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('window', new EventTarget());
});
afterEach(() => vi.unstubAllGlobals());

describe('RunShowcase', () => {
  it('uses the saved sounds before it loads any', () => {
    const save = new SaveManager(null);
    save.setSong('folk');
    save.setSoundSet('old');
    const { audio } = createShowcase(save);
    expect(audio.setSong).toHaveBeenCalledWith('folk');
    expect(audio.setSoundSet).toHaveBeenCalledWith('old');
    const [preloaded = 0] = audio.preload.mock.invocationCallOrder;
    expect(audio.setSong.mock.invocationCallOrder[0]).toBeLessThan(preloaded);
    expect(audio.setSoundSet.mock.invocationCallOrder[0]).toBeLessThan(preloaded);
    expect(latest(PausePanel).markSounds).toHaveBeenLastCalledWith('old', 'folk');
  });

  it('saves, marks and plays a sound choice from the pause panel at once', () => {
    const { audio, save } = createShowcase();
    const actions = vi.mocked(PausePanel).mock.lastCall?.[1];
    actions?.onSong('pop');
    expect(audio.setSong).toHaveBeenLastCalledWith('pop', expect.any(Function));
    expect(audio.preview).toHaveBeenCalledTimes(1);
    actions?.onSoundSet('old');
    expect(audio.setSoundSet).toHaveBeenLastCalledWith('old', expect.any(Function));
    expect(audio.preview).toHaveBeenCalledTimes(2);
    expect(latest(PausePanel).markSounds).toHaveBeenLastCalledWith('old', 'pop');
    expect(save.getSnapshot()).toMatchObject({ song: 'pop', soundSet: 'old' });
  });

  it('goes back to the sounds that play on when a choice cannot be loaded', () => {
    const { audio, save } = createShowcase();
    const actions = vi.mocked(PausePanel).mock.lastCall?.[1];
    actions?.onSong('pop');
    actions?.onSoundSet('old');
    audio.setSong.mock.lastCall?.[1]?.('swing');
    expect(latest(PausePanel).markSounds).toHaveBeenLastCalledWith('old', 'swing');
    audio.setSoundSet.mock.lastCall?.[1]?.('new');
    expect(latest(PausePanel).markSounds).toHaveBeenLastCalledWith('new', 'swing');
    expect(save.getSnapshot()).toMatchObject({ song: 'swing', soundSet: 'new' });
  });

  it('asks for missing sounds with every run start', () => {
    const { audio, showcase } = createShowcase();
    audio.preload.mockClear();
    showcase.beginRun(true);
    showcase.beginRun(false);
    expect(audio.preload).toHaveBeenCalledTimes(2);
  });

  it('leaves no click behind that a pause would hold back until the run goes on', async () => {
    const { context, sources } = createAudioDevice();
    const audio = new AudioService({
      createContext: () => context as unknown as AudioContext,
      fetchFile: () => Promise.resolve(new ArrayBuffer(8)),
    });
    new RunShowcase(
      {} as Scene,
      { audio, haptics: new Haptics(), save: new SaveManager(null) },
      { onPauseToggle: () => audio.setPaused(true), onPlaceChoice: vi.fn() },
    );
    window.dispatchEvent(new Event('pointerdown'));
    await settle();
    expect(sources).not.toHaveLength(0);
    sources.length = 0;
    vi.mocked(RunHud).mock.lastCall?.[1].onPauseToggle();
    audio.setPaused(false);
    expect(sources).toHaveLength(0);
  });

  it('mentions the next parcel only once it is close', () => {
    const { showcase } = createShowcase();
    const hud = latest(RunHud);
    const pickup = createFirstDeliveryRoute(BOUNDS).pickup.runDistance;
    const flyAt = (distance: number) => {
      const frame = createFrame();
      showcase.update({ ...frame, runState: { ...frame.runState, motion: { distance } } });
    };
    showcase.beginRun(false);
    flyAt(500);
    expect(hud.update).toHaveBeenLastCalledWith(expect.objectContaining({ distanceToStop: null }));
    flyAt(pickup - 800);
    expect(hud.update).toHaveBeenLastCalledWith(expect.objectContaining({ distanceToStop: 800 }));
  });

  it('celebrates the personal best once, in the moment it falls', () => {
    const { audio, save, showcase } = createShowcase();
    const effects = latest(RunEffects);
    const flyAt = (distance: number) => {
      const frame = createFrame();
      showcase.update({ ...frame, runState: { ...frame.runState, motion: { distance } } });
    };
    showcase.beginRun(false);
    flyAt(4_000);
    expect(effects.recordPassed).not.toHaveBeenCalled();

    save.recordRunDistance(4_000);
    showcase.beginRun(false);
    flyAt(3_990);
    expect(effects.recordPassed).not.toHaveBeenCalled();
    for (const distance of [4_001, 4_300, 9_000]) flyAt(distance);
    expect(effects.recordPassed).toHaveBeenCalledOnce();
    expect(audio.play.mock.calls.filter(([cue]) => cue === 'record')).toHaveLength(1);
  });

  it('announces the speed-up when the run gets faster, not when the tier is reached', () => {
    const { audio, showcase } = createShowcase();
    const effects = latest(RunEffects);
    showcase.beginRun(false);
    showcase.update(createFrame());
    showcase.update(createFrame({ tierIndex: 1 }));
    expect(effects.speedUp).not.toHaveBeenCalled();
    expect(audio.play).not.toHaveBeenCalledWith('speed-up');

    showcase.update(createFrame({ scrollSpeed: 392, tierIndex: 1 }));
    showcase.update(createFrame({ scrollSpeed: 392, tierIndex: 1 }));
    expect(effects.speedUp).toHaveBeenCalledOnce();
    expect(audio.setMood).toHaveBeenLastCalledWith('run', 1);

    // A retry drops back to the first tier and must be able to announce it again.
    showcase.beginRun(false);
    showcase.update(createFrame());
    expect(effects.speedUp).toHaveBeenCalledOnce();
    showcase.update(createFrame({ scrollSpeed: 392, tierIndex: 1 }));
    expect(effects.speedUp).toHaveBeenCalledTimes(2);
  });

  it('plays every hazard moment once and falls silent after a hit', () => {
    const { audio, showcase } = createShowcase();
    showcase.beginRun(false);
    showcase.update(createFrame());
    audio.play.mockClear();
    const warned = createFrame({
      soundscape: { ...SILENT_SOUNDSCAPE, humLevel: 0.4, warnings: 1 },
    });
    showcase.update(warned);
    showcase.update(warned);
    expect(audio.play.mock.calls).toEqual([['warning']]);
    expect(audio.setHum).toHaveBeenLastCalledWith(0.4);

    const beam = { ...SILENT_SOUNDSCAPE, beams: 1 };
    showcase.update(createFrame({ soundscape: beam }));
    expect(audio.setBeam).toHaveBeenLastCalledWith(true);
    const { runState } = createFrame();
    showcase.update(createFrame({ runState: { ...runState, phase: 'dead' }, soundscape: beam }));
    expect(audio.setBeam).toHaveBeenLastCalledWith(false);
    expect(audio.setThrust).toHaveBeenLastCalledWith(false);
  });

  it('plays every contact with the street and the knock on her head once', () => {
    const { audio, showcase } = createShowcase();
    const effects = latest(RunEffects);
    const dead = { ...createFrame().runState, phase: 'dead' as const };
    const crash = (impacts: number, knocked: boolean) =>
      showcase.update(
        createFrame({
          crash: { impacts, knocked, runDistance: 500, scraping: false },
          runState: dead,
        }),
      );
    showcase.beginRun(false);
    showcase.update(createFrame());
    audio.play.mockClear();
    crash(0, false);
    crash(1, false);
    crash(1, false);
    crash(2, false);
    crash(2, true);
    crash(2, true);
    expect(audio.play.mock.calls).toEqual([['land'], ['land'], ['bonk']]);
    expect(effects.impact).toHaveBeenCalledTimes(2);
    expect(effects.knock).toHaveBeenCalledOnce();

    showcase.beginRun(false);
    audio.play.mockClear();
    crash(1, true);
    expect(audio.play.mock.calls).toEqual([['land'], ['bonk']]);
  });

  it('offers the places on the title and with the result, never during a run', () => {
    const { showcase } = createShowcase();
    const picker = latest(PlacePicker);
    showcase.showTitle();
    expect(picker.show).toHaveBeenLastCalledWith('bottom');
    expect(picker.hide).not.toHaveBeenCalled();
    showcase.beginRun(true);
    showcase.update(createFrame());
    expect(picker.hide).toHaveBeenCalledOnce();
    expect(picker.show).toHaveBeenCalledOnce();
    showcase.showResult(createPrototypeRunResultSnapshot(500), 0, false);
    expect(picker.show).toHaveBeenLastCalledWith('top');
  });

  it('lets her footsteps follow the drawn run and hides them in the air', () => {
    const { audio, showcase } = createShowcase();
    showcase.beginRun(false);
    showcase.update(createFrame({ courierGrounded: true, stepCount: 1 }));
    showcase.update(createFrame({ courierGrounded: true, stepCount: 2 }));
    showcase.update(createFrame({ stepCount: 3 }));
    showcase.update(createFrame({ courierGrounded: true, stepCount: 3 }));
    const cues = audio.play.mock.calls.map(([cue]) => cue);
    expect(cues.filter((cue) => cue === 'step')).toHaveLength(2);
    expect(cues.filter((cue) => cue === 'land')).toHaveLength(1);
  });

  it('does not land again when a pause on the street ends', () => {
    const { audio, showcase } = createShowcase();
    showcase.beginRun(false);
    showcase.update(createFrame({ courierGrounded: true }));
    showcase.update(createFrame({ courierGrounded: true, frozen: true }));
    showcase.update(createFrame({ courierGrounded: true }));
    expect(audio.play).not.toHaveBeenCalledWith('land');
    expect(latest(RunEffects).follow).not.toHaveBeenCalledWith(
      expect.objectContaining({ landed: true }),
    );
  });

  it('celebrates a gem louder than coins and announces the dragon', () => {
    const { audio, showcase } = createShowcase();
    const effects = latest(RunEffects);
    showcase.beginRun(false);
    showcase.update(createFrame());
    const { runState } = createFrame();
    const collectibles = {
      ...EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE,
      collectedCount: 1,
      collectedValue: 1,
    };
    showcase.update(createFrame({ runState: { ...runState, collectibles } }));
    expect(audio.play).toHaveBeenLastCalledWith('coin');
    const gem = { ...collectibles, collectedCount: 2, collectedValue: 1 + PROTOTYPE_GEM_VALUE };
    showcase.update(createFrame({ runState: { ...runState, collectibles: gem } }));
    expect(audio.play).toHaveBeenLastCalledWith('gem');
    const mount = { ...EMPTY_DRAGON_MOUNT_RUN_STATE, riding: true };
    showcase.update(createFrame({ runState: { ...runState, collectibles: gem, mount } }));
    expect(effects.mounted).toHaveBeenCalledOnce();
    expect(effects.teachDive).toHaveBeenCalledOnce();
  });

  it('roars once per breath of fire and once for everything it burns', () => {
    const { audio, showcase } = createShowcase();
    const effects = latest(RunEffects);
    const fire = { rotation: 0, x: 380, y: 210 };
    const burnPoints = [{ x: 500, y: 210 }];
    showcase.beginRun(false);
    const count = (cue: string) =>
      audio.play.mock.calls.filter(([played]) => played === cue).length;
    for (const frame of [{}, { fire }, { burnPoints, fire }, { fire }, {}, { fire }]) {
      showcase.update(createFrame(frame));
    }
    expect(count('fire')).toBe(2);
    expect(count('burn')).toBe(1);
    expect(effects.burn).toHaveBeenCalledExactlyOnceWith(burnPoints);
    // A paused run holds its breath.
    showcase.update(createFrame({ fire, frozen: true }));
    expect(effects.breatheFire).toHaveBeenLastCalledWith(null);
  });

  it('points the HUD at the customer who is really waiting after a missed handoff', () => {
    const { showcase } = createShowcase();
    const deliveryRoute = createFirstDeliveryRoute(BOUNDS, 1);
    showcase.beginRun(false);
    showcase.update(
      createFrame({
        deliveryRoute,
        runState: {
          ...createFrame().runState,
          delivery: { completedCount: 0, phase: 'carrying', routeId: deliveryRoute.id },
        },
      }),
    );
    expect(latest(RunHud).update).toHaveBeenLastCalledWith(
      expect.objectContaining({ carrying: true, customerIndex: 1, deliveries: 0 }),
    );
  });

  it('calls a run no record that another open tab has beaten since the pause', () => {
    const { audio, save, showcase } = createShowcase();
    showcase.beginRun(false);
    showcase.saveRecord(1_000);
    vi.spyOn(save, 'getSnapshot').mockReturnValue({ ...save.getSnapshot(), bestDistance: 5_000 });
    const result = createPrototypeRunResultSnapshot(3_000);
    showcase.endRun(result, 200, 195, true);
    showcase.showResult(result, 0, true);
    expect(latest(ResultPanel).show).toHaveBeenLastCalledWith(
      expect.objectContaining({ newRecord: false, previousBest: 5_000 }),
    );
    expect(audio.play).not.toHaveBeenCalledWith('record');
  });

  it('keeps a record that a pause has already saved a record until the run is over', () => {
    const { audio, save, showcase } = createShowcase();
    const effects = latest(RunEffects);
    save.recordRunDistance(4_000);
    showcase.beginRun(false);
    const flyAt = (distance: number) => {
      const frame = createFrame();
      showcase.update({ ...frame, runState: { ...frame.runState, motion: { distance } } });
    };
    flyAt(3_900);
    showcase.saveRecord(3_900);
    expect(save.getSnapshot().bestDistance).toBe(4_000);
    flyAt(4_100);
    showcase.saveRecord(4_100);
    expect(save.getSnapshot().bestDistance).toBe(4_100);
    // The street and the HUD go on showing the best from before this run.
    flyAt(4_200);
    expect(effects.recordPassed).toHaveBeenCalledOnce();
    expect(latest(RunHud).update).toHaveBeenLastCalledWith(
      expect.objectContaining({ bestDistance: 4_000 }),
    );

    // The hit can come in the very frame in which the run goes on.
    const result = createPrototypeRunResultSnapshot(4_100);
    showcase.endRun(result, 200, 195, true);
    audio.play.mockClear();
    showcase.showResult(result, 0, true);
    expect(latest(ResultPanel).show).toHaveBeenLastCalledWith(
      expect.objectContaining({ newRecord: true, previousBest: 4_000 }),
    );
    expect(audio.play).toHaveBeenCalledWith('record');

    showcase.beginRun(false);
    showcase.endRun(createPrototypeRunResultSnapshot(900), 200, 195, true);
    showcase.showResult(createPrototypeRunResultSnapshot(900), 0, true);
    expect(latest(ResultPanel).show).toHaveBeenLastCalledWith(
      expect.objectContaining({ newRecord: false, previousBest: 4_100 }),
    );
  });

  it('stores and announces a record only for runs that count', () => {
    const { audio, save, showcase } = createShowcase();
    const result = createPrototypeRunResultSnapshot(8_000);
    showcase.beginRun(false);
    showcase.endRun(result, 200, 195, false);
    showcase.showResult(result, 0, true);
    expect(save.getSnapshot().bestDistance).toBe(0);
    expect(audio.play).not.toHaveBeenCalledWith('record');

    showcase.beginRun(false);
    showcase.endRun(result, 200, 195, true);
    showcase.showResult(result, 0, true);
    expect(save.getSnapshot().bestDistance).toBe(8_000);
    expect(audio.play).toHaveBeenCalledWith('record');
    expect(latest(ResultPanel).show).toHaveBeenLastCalledWith(
      expect.objectContaining({ newRecord: true, previousBest: 0 }),
    );
  });
});
