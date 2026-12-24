import { spawnSync } from 'node:child_process';
import { renderEffects, type SoundEffect } from './effects';
import { drive, SAMPLE_RATE, seconds, Track } from './synth';

/**
 * Prepares the recordings in `assets/source/audio`, which a sound model made from the captions in
 * the README there. Every effect takes the level of the composed one it can replace, so the mix of
 * the game stays as it was tuned.
 */
const SOURCE = 'assets/source/audio';

/** One bar is four beats. The songs keep their tempo exactly, so bars alone give the loop length. */
interface SongCut {
  readonly bars: number;
  readonly beatsPerMinute: number;
  /** Brings the song to a loudness of -16 LUFS. */
  readonly decibels: number;
  readonly name: string;
  /** A beat that sounds the same `bars` later; the loop jumps back to it. */
  readonly loopFrom: number;
}
const SONGS: ReadonlyArray<SongCut> = [
  { name: 'swing', decibels: -0.9, beatsPerMinute: 128, bars: 28, loopFrom: 1.172 },
  { name: 'folk', decibels: -2.3, beatsPerMinute: 120, bars: 24, loopFrom: 9.5 },
  { name: 'pop', decibels: -0.7, beatsPerMinute: 160, bars: 34, loopFrom: 4.125 },
  { name: 'funk', decibels: -0.4, beatsPerMinute: 136, bars: 32, loopFrom: 2.18 },
  { name: 'menu', decibels: 3.7, beatsPerMinute: 102, bars: 16, loopFrom: 6.447 },
];

export interface PreparedSong {
  readonly loopEnd: number;
  readonly loopStart: number;
  readonly name: string;
  readonly track: Track;
}

/** The jump lands just before the beat, so its attack stays whole and covers the join. */
const BEFORE_BEAT_SECONDS = 0.012;
const SONG_JOIN_SECONDS = 0.05;
const LOOP_JOIN_SECONDS = 0.12;
/** Steady recordings still swell in and out at their ends. */
const LOOP_MARGIN_SECONDS = 0.4;
const LEVEL_WINDOW_SECONDS = 0.05;
/** A charge is only as long as the laser needs; it has to peak in the moment the beam appears. */
const LAST_SECONDS: Readonly<Partial<Record<string, number>>> = { charge: 0.85 };

const decode = (file: string): Track => {
  const { status, stderr, stdout } = spawnSync(
    process.env.FFMPEG ?? 'ffmpeg',
    ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(SAMPLE_RATE), '-'],
    { maxBuffer: 2 ** 28 },
  );
  if (status !== 0) throw new Error(`ffmpeg could not decode ${file}: ${stderr}`);
  const samples = new Float32Array(new Uint8Array(stdout).buffer);
  const track = new Track(samples.length / 2);
  for (let index = 0; index < track.length; index += 1) {
    track.left[index] = samples[index * 2] ?? 0;
    track.right[index] = samples[index * 2 + 1] ?? 0;
  }
  return track;
};

const slice = (track: Track, from: number, to: number): Track => {
  const part = new Track(to - from);
  part.left.set(track.left.subarray(from, to));
  part.right.set(track.right.subarray(from, to));
  return part;
};

/** Effects are played in mono. */
const foldToMono = (track: Track): Track => {
  for (let index = 0; index < track.length; index += 1) {
    const value = ((track.left[index] ?? 0) + (track.right[index] ?? 0)) / 2;
    track.left[index] = value;
    track.right[index] = value;
  }
  return track;
};

/** Loudest short stretch: hits with different tails compare fairly. */
const loudestWindow = ({ left }: Track): number => {
  const size = seconds(LEVEL_WINDOW_SECONDS);
  const step = Math.floor(size / 2);
  let loudest = 0;
  for (let start = 0; start < Math.max(1, left.length - step); start += step) {
    const window = left.subarray(start, start + size);
    let sum = 0;
    for (const value of window) sum += value * value;
    loudest = Math.max(loudest, sum / window.length);
  }
  return Math.sqrt(loudest);
};

const average = ({ left }: Track): number => {
  let sum = 0;
  for (const value of left) sum += value * value;
  return Math.sqrt(sum / left.length);
};

/** Blends the `length` samples before `end` into those before `start`, so the jump is no jump. */
const join = (track: Track, start: number, end: number, length: number): void => {
  for (const channel of [track.left, track.right]) {
    for (let index = 0; index < length; index += 1) {
      const share = (((index + 1) / length) * Math.PI) / 2;
      const at = end - length + index;
      channel[at] =
        (channel[at] ?? 0) * Math.cos(share) +
        (channel[start - length + index] ?? 0) * Math.sin(share);
    }
  }
};

/** Evens out slow swells, which would turn into a pulse once the recording repeats. */
const steady = (track: Track): void => {
  const size = seconds(0.2);
  const target = average(track);
  const gains = Array.from({ length: Math.ceil(track.length / size) + 1 }, (_, index) => {
    const from = Math.max(0, Math.min(track.length - size, (index - 0.5) * size));
    return (target / Math.max(1e-5, average(slice(track, from, from + size)))) ** 0.8;
  });
  track.map((value, index) => {
    const at = Math.floor(index / size);
    const share = index / size - at;
    return value * ((gains[at] ?? 1) * (1 - share) + (gains[at + 1] ?? 1) * share);
  });
};

const cutLoop = (recording: Track): Track => {
  const margin = seconds(LOOP_MARGIN_SECONDS);
  const body = slice(recording, margin, recording.length - margin);
  steady(body);
  const length = seconds(LOOP_JOIN_SECONDS);
  join(body, length, body.length, length);
  return slice(body, length, body.length);
};

const cutHit = (recording: Track, name: string): Track => {
  const { left } = recording;
  const peak = left.reduce((loudest, value) => Math.max(loudest, Math.abs(value)), 0);
  const begin = left.findIndex((value) => Math.abs(value) > peak * 0.03) - seconds(0.003);
  let end = recording.length;
  while (end > 0 && Math.abs(left[end - 1] ?? 0) <= peak * 0.004) end -= 1;
  const last = LAST_SECONDS[name];
  const hit = slice(recording, Math.max(0, begin, last ? end - seconds(last) : 0), end);
  const rise = seconds(last ? 0.08 : 0.002);
  const fall = seconds(0.03);
  hit.map((value, index) => value * Math.min(1, index / rise, (hit.length - index) / fall));
  return hit;
};

export const prepareEffects = (): ReadonlyArray<SoundEffect> =>
  renderEffects().map(({ loop = false, name, track: composed }) => {
    const recording = foldToMono(decode(`${SOURCE}/effects/${name}.flac`));
    const track = loop ? cutLoop(recording) : cutHit(recording, name);
    const measure = loop ? average : loudestWindow;
    drive(track, measure(foldToMono(composed)), measure);
    return { loop, name, track };
  });

export const prepareSongs = (): ReadonlyArray<PreparedSong> =>
  SONGS.map(({ bars, beatsPerMinute, decibels, loopFrom, name }) => {
    const recording = decode(`${SOURCE}/songs/${name}.opus`);
    const start = seconds(loopFrom - BEFORE_BEAT_SECONDS);
    const end = start + seconds((bars * 4 * 60) / beatsPerMinute);
    join(recording, start, end, seconds(SONG_JOIN_SECONDS));
    // Playback past the end meets the same music again, so a late jump is not heard either.
    const padding = seconds(0.1);
    const track = slice(recording, 0, end + padding);
    track.left.set(recording.left.subarray(start, start + padding), end);
    track.right.set(recording.right.subarray(start, start + padding), end);
    const gain = 10 ** (decibels / 20);
    track.map((value) => value * gain);
    return { loopEnd: end / SAMPLE_RATE, loopStart: start / SAMPLE_RATE, name, track };
  });
