import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderEffects, type SoundEffect } from './effects';
import { prepareEffects, prepareSongs } from './generated';
import { renderMusic } from './music';
import { encodeWav, SAMPLE_RATE, seconds, type Track } from './synth';

/**
 * Writes the sounds of the game into `public/assets/audio`: `composed` renders the ones written in
 * code, `generated` prepares the recordings, and no argument does both. The results are committed,
 * so building or testing the game never needs this step. It requires ffmpeg on the PATH or in
 * `FFMPEG`.
 */
const OUTPUT = 'public/assets/audio';
const MARKERS = 'src/audio';
/** Padding that hides codec delay: loops repeat into it, single effects leave silence. */
export const LOOP_PADDING_SECONDS = 0.1;
const EFFECT_GAP_SECONDS = 0.1;

const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const scratch = await mkdtemp(join(tmpdir(), 'mgd-audio-'));

const encode = async (
  name: string,
  channels: ReadonlyArray<Float32Array>,
  kilobits: number,
): Promise<void> => {
  const source = join(scratch, `${name}.wav`);
  await writeFile(source, encodeWav(channels));
  const target = `${OUTPUT}/${name}.mp3`;
  const { status, stderr } = spawnSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-y',
      '-i',
      source,
      '-map_metadata',
      '-1',
      '-c:a',
      'libmp3lame',
      '-b:a',
      `${kilobits}k`,
      target,
    ],
    { encoding: 'utf8' },
  );
  if (status !== 0) throw new Error(`ffmpeg could not encode ${name}: ${stderr}`);
};

/** Surrounds a loop with its own ends, so playback between the marks never meets a seam. */
const padLoop = (channel: Float32Array): Float32Array => {
  const padding = seconds(LOOP_PADDING_SECONDS);
  const padded = new Float32Array(channel.length + padding * 2);
  padded.set(channel.subarray(channel.length - padding), 0);
  padded.set(channel, padding);
  padded.set(channel.subarray(0, padding), padding + channel.length);
  return padded;
};

const toMono = ({ left, right }: Track): Float32Array =>
  left.map((value, index) => (value + (right[index] ?? 0)) / 2);

const writeJson = (name: string, content: unknown): Promise<void> =>
  writeFile(`${MARKERS}/${name}.json`, `${JSON.stringify(content, null, 2)}\n`);

/** Lines all effects up in one file and returns where each of them sits. */
const encodeSprite = async (file: string, effects: ReadonlyArray<SoundEffect>) => {
  const parts = effects.map(({ loop = false, name, track }) => {
    const mono = toMono(track);
    return {
      loop,
      name,
      samples: loop ? padLoop(mono) : mono,
      seconds: track.length / SAMPLE_RATE,
    };
  });
  const gap = seconds(EFFECT_GAP_SECONDS);
  const sprite = new Float32Array(
    parts.reduce((total, { samples }) => total + samples.length + gap, gap),
  );
  const markers: Record<string, { duration: number; loop: boolean; start: number }> = {};
  let cursor = gap;
  for (const { loop, name, samples, seconds: duration } of parts) {
    sprite.set(samples, cursor);
    markers[name] = {
      duration: Number(duration.toFixed(4)),
      loop,
      start: Number((cursor / SAMPLE_RATE + (loop ? LOOP_PADDING_SECONDS : 0)).toFixed(4)),
    };
    cursor += samples.length + gap;
  }
  await encode(file, [sprite], 128);
  process.stdout.write(`${file}: ${parts.length} cues, ${(cursor / SAMPLE_RATE).toFixed(1)} s\n`);
  return markers;
};

const buildComposed = async (): Promise<void> => {
  const effects = await encodeSprite('effects', renderEffects());
  const { groove, melody } = renderMusic();
  await encode('music-groove', [padLoop(groove.left), padLoop(groove.right)], 128);
  await encode('music-melody', [padLoop(melody.left), padLoop(melody.right)], 112);
  await writeJson('soundSprite', {
    effects,
    music: { duration: groove.length / SAMPLE_RATE, start: LOOP_PADDING_SECONDS },
  });
};

const buildGenerated = async (): Promise<void> => {
  const effects = await encodeSprite('effects-new', prepareEffects());
  const songs: Record<string, { loopEnd: number; loopStart: number }> = {};
  for (const { loopEnd, loopStart, name, track } of prepareSongs()) {
    await encode(`song-${name}`, [track.left, track.right], 160);
    songs[name] = { loopEnd, loopStart };
  }
  await writeJson('generatedSounds', { effects, songs });
};

const target = process.argv[2];
if (target && target !== 'composed' && target !== 'generated') {
  throw new Error(`Unknown sounds "${target}". Use composed, generated or nothing for both.`);
}
try {
  await mkdir(OUTPUT, { recursive: true });
  if (target !== 'generated') await buildComposed();
  if (target !== 'composed') await buildGenerated();
} finally {
  await rm(scratch, { force: true, recursive: true });
}
