/** What the player can choose between. `old` is what the game sounded like up to 0.5.16. */
export const SOUND_SETS = ['new', 'old'] as const;
export type SoundSet = (typeof SOUND_SETS)[number];

/** Music of a run; the old theme brings its own calm version for menus. */
export const SONGS = ['swing', 'folk', 'pop', 'funk', 'old'] as const;
export type Song = (typeof SONGS)[number];
