import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderEffects } from './effects';
import { renderMusic } from './music';
import { encodeWav, SAMPLE_RATE, seconds, type Track } from './synth';

/**
 * Renders music and effects into `public/assets/audio`. The results are committed, so building or
 * testing the game never needs this step. It requires ffmpeg on the PATH or in `FFMPEG`.
 */
const OUTPUT = 'public/assets/audio';
const MARKERS = 'src/audio/soundSprite.json';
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

try {
  await mkdir(OUTPUT, { recursive: true });
  const effects = renderEffects().map(({ loop = false, name, track }) => {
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
    effects.reduce((total, { samples }) => total + samples.length + gap, gap),
  );
  const markers: Record<string, { duration: number; loop: boolean; start: number }> = {};
  let cursor = gap;
  for (const { loop, name, samples, seconds: duration } of effects) {
    sprite.set(samples, cursor);
    markers[name] = {
      duration: Number(duration.toFixed(4)),
      loop,
      start: Number((cursor / SAMPLE_RATE + (loop ? LOOP_PADDING_SECONDS : 0)).toFixed(4)),
    };
    cursor += samples.length + gap;
  }
  const { groove, melody } = renderMusic();
  await encode('effects', [sprite], 128);
  await encode('music-groove', [padLoop(groove.left), padLoop(groove.right)], 128);
  await encode('music-melody', [padLoop(melody.left), padLoop(melody.right)], 112);
  await writeFile(
    MARKERS,
    `${JSON.stringify(
      {
        effects: markers,
        music: { duration: groove.length / SAMPLE_RATE, start: LOOP_PADDING_SECONDS },
      },
      null,
      2,
    )}\n`,
  );
  process.stdout.write(`effects: ${effects.length} cues, ${(cursor / SAMPLE_RATE).toFixed(1)} s\n`);
} finally {
  await rm(scratch, { force: true, recursive: true });
}
