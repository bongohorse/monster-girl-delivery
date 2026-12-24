import { DISTRICTS, type District } from './GameArt';

/** PROTOTYPE stretch of each district. Later ones are longer, because the world runs faster. */
const DISTRICT_LENGTHS = [6_500, 7_500, 8_500, 10_000, 11_500, 13_000] as const;
export const LAST_DISTRICT_LENGTH = 15_000;

export interface DistrictStretch {
  readonly district: District;
  /** Run distance where the next district begins. */
  readonly end: number;
  /** How many districts came before it in this run. */
  readonly index: number;
  readonly next: District;
  readonly start: number;
}

/** Which backdrop a run distance shows. `firstDistrict` rotates, so runs start in new places. */
export const resolveDistrictStretch = (
  runDistance: number,
  firstDistrict = 0,
  districts: ReadonlyArray<District> = DISTRICTS,
): Readonly<DistrictStretch> => {
  const districtAt = (at: number): District => districts[at % districts.length] ?? 'oldtown';
  let index = 0;
  let start = 0;
  let end: number = DISTRICT_LENGTHS[0];
  while (runDistance >= end) {
    index += 1;
    start = end;
    end += DISTRICT_LENGTHS[index] ?? LAST_DISTRICT_LENGTH;
  }
  return {
    district: districtAt(firstDistrict + index),
    end,
    index,
    next: districtAt(firstDistrict + index + 1),
    start,
  };
};
