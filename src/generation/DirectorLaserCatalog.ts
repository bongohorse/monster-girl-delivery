import { createPrototypeLaserBehavior } from '../hazards/PrototypeLaserHazard';
import {
  createTimedLaserLifecycleConfig,
  PROTOTYPE_TIMED_LASER_CONFIG,
} from '../hazards/TimedLaserLifecycle';
import { createHazardPattern, type HazardPattern } from './HazardPattern';

export interface DirectorLaserSelection {
  readonly label: string;
  readonly pattern: Readonly<HazardPattern>;
}

/** Heights of the beams, from low to high. Even the outer ones leave a usable side. */
const LANES = Object.freeze({ low: 294, 'mid-low': 244, middle: 195, 'mid-high': 146, high: 96 });

type LaneId = keyof typeof LANES;

interface Beam {
  /** A longer charge makes a beam of a group fire later; all of them show from the start. */
  readonly chargeSeconds?: number;
  readonly entryId: string;
  readonly lane: LaneId;
}

const createSelection = (
  label: string,
  id: string,
  beams: ReadonlyArray<Beam>,
): Readonly<DirectorLaserSelection> =>
  Object.freeze({
    label,
    pattern: createHazardPattern({
      id,
      runLength: 600,
      profile: {
        behaviorTags: ['timed-pulse'],
        difficultyTierRange: { minimumTierIndex: 1, maximumTierIndex: null },
        pacingIntensities: ['low', 'medium', 'high', 'peak'],
        pressureCost: beams.length,
        readabilityCost: beams.length === 1 ? 3 : 4,
        varietyFamilyId: 'timed-pulse',
      },
      entries: beams.map(({ chargeSeconds, entryId, lane }) => ({
        behavior: createPrototypeLaserBehavior('horizontal', 'screen', {
          lifecycle: createTimedLaserLifecycleConfig({
            ...PROTOTYPE_TIMED_LASER_CONFIG,
            chargeSeconds: chargeSeconds ?? PROTOTYPE_TIMED_LASER_CONFIG.chargeSeconds,
          }),
        }),
        id: entryId,
        type: 'placeholder-barrier',
        hitbox: { left: 120, right: 184, top: LANES[lane] - 12, bottom: LANES[lane] + 12 },
      })),
    }),
  });

const createLane = (label: string, lane: LaneId): Readonly<DirectorLaserSelection> =>
  lane === 'middle'
    ? createSelection(label, 'prototype-timed-pulse', [{ entryId: 'timed-pulse-1', lane }])
    : createSelection(label, `prototype-laser-${lane}`, [
        { entryId: `timed-pulse-1-${lane}`, lane },
      ]);

const createGroup = (
  label: string,
  id: string,
  beams: ReadonlyArray<readonly [lane: LaneId, chargeSeconds?: number]>,
): Readonly<DirectorLaserSelection> =>
  createSelection(
    label,
    'prototype-timed-pulse',
    beams.map(([lane, chargeSeconds], index) => ({
      chargeSeconds,
      entryId: `timed-pulse-1-${id}-${index + 1}`,
      lane,
    })),
  );

/**
 * What the Director button `L` spawns, one after the other: five single beams, then groups that fire
 * together and leave one clear way past, then groups that fire one beam after the other.
 */
export const DIRECTOR_LASER_VARIANTS: ReadonlyArray<Readonly<DirectorLaserSelection>> =
  Object.freeze([
    createLane('LOW', 'low'),
    createLane('ML', 'mid-low'),
    createLane('MID', 'middle'),
    createLane('MH', 'mid-high'),
    createLane('HIGH', 'high'),
    createGroup('G-LOW', 'bottom-stack', [['low'], ['mid-low'], ['middle']]),
    createGroup('G-HIGH', 'top-stack', [['middle'], ['mid-high'], ['high']]),
    createGroup('G-MID', 'center-corridor', [['low'], ['high']]),
    createGroup('SW-DN', 'sweep-down', [
      ['high', 0.55],
      ['middle', 1.25],
      ['low', 1.95],
    ]),
    createGroup('SW-UP', 'sweep-up', [
      ['low', 0.55],
      ['middle', 1.25],
      ['high', 1.95],
    ]),
    createGroup('ALT', 'alternating-pair', [
      ['low', 0.55],
      ['high', 1.25],
    ]),
  ]);
