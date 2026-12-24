/** Small deterministic hash (0 to 1) for decoration; gameplay seeds stay untouched. */
export const decorHash = (value: number): number => {
  let mixed = Math.imul(value ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35) >>> 0;
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4_294_967_296;
};
