import { PROTOTYPE_WAVE_TUNING } from '../config/DeliveryTuning';
import type { HazardPattern } from './HazardPattern';
import { stepSeededPrng } from './SeededPrng';

/** Kinds of danger a wave is made of. `restless` are zappers that turn or switch on and off. */
export type EncounterIngredient = 'laser' | 'mine' | 'missile' | 'restless' | 'zapper';

type Pair = readonly [EncounterIngredient, EncounterIngredient];

/** Every wave is built around one of these pairs, so two waves in a row never feel alike. */
const WAVE_PAIRS: ReadonlyArray<Pair> = Object.freeze([
  ['mine', 'zapper'],
  ['restless', 'zapper'],
  ['mine', 'restless'],
  ['laser', 'mine'],
  ['missile', 'zapper'],
  ['laser', 'restless'],
  ['mine', 'missile'],
  ['laser', 'zapper'],
  ['missile', 'restless'],
  ['laser', 'missile'],
]);
/** The first waves of the list also open a run: nothing in them needs a warning sign. */
const OPENING_PAIRS = 3;

const readIngredients = (pattern: Readonly<HazardPattern>): ReadonlySet<EncounterIngredient> => {
  const ingredients = new Set<EncounterIngredient>();
  // A coin picture is a present and fits every wave.
  if (pattern.collectiblePaths?.some(({ rigid }) => rigid)) return ingredients;
  for (const { behavior, type } of pattern.entries) {
    if (type === 'molten-spike') ingredients.add('mine');
    else if (behavior.kind === 'laser') ingredients.add('laser');
    else if (behavior.kind === 'target-lock-strike') ingredients.add('missile');
    else if (behavior.kind === 'zapper' && (behavior.rotation || behavior.timing)) {
      ingredients.add('restless');
    } else ingredients.add('zapper');
  }
  return ingredients;
};

const ingredientCache = new WeakMap<Readonly<HazardPattern>, ReadonlySet<EncounterIngredient>>();

export const getEncounterIngredients = (
  pattern: Readonly<HazardPattern>,
): ReadonlySet<EncounterIngredient> => {
  let ingredients = ingredientCache.get(pattern);
  if (!ingredients) {
    ingredients = readIngredients(pattern);
    ingredientCache.set(pattern, ingredients);
  }
  return ingredients;
};

const drawBelow = (state: number, limit: number): Readonly<{ index: number; state: number }> => {
  const step = stepSeededPrng(state);
  return { index: Math.floor((step.value / 0x1_0000_0000) * limit), state: step.state };
};

/** All ten pairs in the order of one round, before its start is fitted to the round before. */
const shufflePairs = (seed: number, round: number): Pair[] => {
  const deck = [...WAVE_PAIRS];
  let state = (seed + Math.imul(round + 1, 0x51ed_270b)) >>> 0;
  let from = 0;
  if (round === 0) {
    const opening = drawBelow(state, OPENING_PAIRS);
    state = opening.state;
    deck.unshift(...deck.splice(opening.index, 1));
    from = 1;
  }
  for (let last = deck.length - 1; last > from; last -= 1) {
    const draw = drawBelow(state, last - from + 1);
    state = draw.state;
    const other = from + draw.index;
    const kept = deck[last];
    const moved = deck[other];
    if (kept && moved) {
      deck[last] = moved;
      deck[other] = kept;
    }
  }
  return deck;
};

/**
 * Pair of one wave. All ten pairs appear before one returns; the seed decides their order. A round
 * that would open with the pair the last one closed with starts with its second pair instead.
 */
export const getWaveIngredients = (seed: number, runDistance: number): Pair => {
  const wave = Math.max(0, Math.floor(runDistance / PROTOTYPE_WAVE_TUNING.distance));
  const round = Math.floor(wave / WAVE_PAIRS.length);
  const deck = shufflePairs(seed, round);
  const [first, second] = deck;
  if (first && second && round > 0 && first === shufflePairs(seed, round - 1)[deck.length - 1]) {
    deck[0] = second;
    deck[1] = first;
  }
  return deck[wave % deck.length] ?? ['mine', 'zapper'];
};

export const fitsWaveIngredients = (pattern: Readonly<HazardPattern>, pair: Pair): boolean => {
  for (const ingredient of getEncounterIngredients(pattern)) {
    if (!pair.includes(ingredient)) return false;
  }
  return true;
};

/** Both ingredients of the wave in one encounter: what the wave has been building up to. */
export const combinesWaveIngredients = (pattern: Readonly<HazardPattern>, pair: Pair): boolean => {
  const ingredients = getEncounterIngredients(pattern);
  return pair.every((ingredient) => ingredients.has(ingredient));
};
