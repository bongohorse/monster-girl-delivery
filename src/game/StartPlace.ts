/**
 * Where runs begin: one place further every time, so a retry never looks like a rewind, or always
 * where the player wants. Places are scenery only; they change nothing about a run.
 */
export class StartPlace {
  private place = 0;
  private kept = false;

  constructor(private readonly count: number) {}

  /** Index of the place where the current or, on the title, the coming run begins. */
  get current(): number {
    return this.place;
  }

  /** The place every run begins at, or null while runs move on. */
  get pinned(): number | null {
    return this.kept ? this.place : null;
  }

  /** Keeps every run at this place. Choosing the same place again lets runs move on. */
  choose(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.count) return;
    this.kept = this.pinned !== index;
    this.place = index;
  }

  startNextRun(): void {
    if (!this.kept) this.place = (this.place + 1) % this.count;
  }
}
