import { DISTRICTS, type District } from './GameArt';

/** PROTOTYPE stretch of each district. Later ones are longer, because the world runs faster. */
const DISTRICT_LENGTHS = [9_000, 11_500, 14_000, 16_000] as const;
const LAST_DISTRICT_LENGTH = 18_000;

export interface DistrictStretch {
  readonly district: District;
  /** Run distance where the next district begins; a gate marks it if that is another one. */
  readonly end: number;
  readonly next: District;
}

/** Which backdrop a run distance shows. `firstDistrict` rotates, so runs start in new places. */
export const resolveDistrictStretch = (
  runDistance: number,
  firstDistrict = 0,
  districts: ReadonlyArray<District> = DISTRICTS,
): Readonly<DistrictStretch> => {
  const districtAt = (at: number): District => districts[at % districts.length] ?? 'oldtown';
  let index = 0;
  let end: number = DISTRICT_LENGTHS[0];
  while (runDistance >= end) {
    index += 1;
    end += DISTRICT_LENGTHS[index] ?? LAST_DISTRICT_LENGTH;
  }
  return {
    district: districtAt(firstDistrict + index),
    end,
    next: districtAt(firstDistrict + index + 1),
  };
};
