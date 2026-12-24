import type { HazardSpan } from './HazardPlaces';

/** The most places that open on their own; more of them at once open the whole pillar. */
export const GATE_OPENING_LIMIT = 8;
/** Beyond its drawn shape every place needs this much for the edge of its opening. */
export const GATE_OPENING_EDGE = 26;

/** Lines and radii in the form a shader takes them; unused places lie far away. */
export interface GateOpenings {
  /** From x, from y, to x, to y for each place. */
  readonly lines: ReadonlyArray<number>;
  readonly radii: ReadonlyArray<number>;
}

const NOWHERE = -9_999;

/** What lies behind the picture of the front pillar between `left` and `right` on the screen. */
export const resolveGateOpenings = (
  spans: ReadonlyArray<Readonly<HazardSpan>>,
  left: number,
  right: number,
  height: number,
): Readonly<GateOpenings> => {
  const behind = spans.filter(({ from, radius, to }) => {
    const reach = radius + GATE_OPENING_EDGE;
    return Math.max(from.x, to.x) + reach > left && Math.min(from.x, to.x) - reach < right;
  });
  const middle = (left + right) / 2;
  const everything: Readonly<HazardSpan> = {
    from: { x: middle, y: 0 },
    radius: right - left,
    to: { x: middle, y: height },
  };
  const open = behind.length > GATE_OPENING_LIMIT ? [everything] : behind;
  const places = Array.from({ length: GATE_OPENING_LIMIT }, (_, index) => open[index]);
  return {
    lines: places.flatMap((place) =>
      place
        ? [place.from.x, place.from.y, place.to.x, place.to.y]
        : [NOWHERE, NOWHERE, NOWHERE, NOWHERE],
    ),
    radii: places.map((place) => place?.radius ?? 0),
  };
};
