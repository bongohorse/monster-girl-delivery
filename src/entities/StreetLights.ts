/** Something that shines on the street, in logical units of the feet line. */
export interface StreetLight {
  readonly color: number;
  /** Above the ground. */
  readonly height: number;
  readonly intensity: number;
  readonly radius: number;
  /** How far behind the feet line it stands, as seen on the screen. */
  readonly rise: number;
  /** On the screen. */
  readonly x: number;
}

const strength = ({ height, intensity, radius }: Readonly<StreetLight>): number =>
  intensity * Math.max(0, 1 - height / radius) ** 2;

/** Collects everything that shines in one frame, and picks what the street can show. */
export class StreetLights {
  private readonly lights: Readonly<StreetLight>[] = [];

  begin(): void {
    this.lights.length = 0;
  }

  /** A light too high above the ground reaches nothing and takes no place. */
  add(light: Readonly<StreetLight>): void {
    if (strength(light) > 0) this.lights.push(light);
  }

  /** The brightest ones first. */
  strongest(count: number): ReadonlyArray<Readonly<StreetLight>> {
    this.lights.sort((first, second) => strength(second) - strength(first));
    return this.lights.slice(0, count);
  }
}
