import type { Raster } from './raster';

/** Tools for painted strips that repeat along the run. */

/** Night gathers at the foot of a wall; it also hides where houses and pavement slide apart. */
export const shadeFoot = (raster: Raster, height: number): Raster => {
  const next = Buffer.from(raster.data);
  for (let y = Math.max(0, raster.height - height); y < raster.height; y += 1) {
    const share = 1 - (raster.height - y) / height;
    const light = 1 - 0.55 * share * share;
    for (let i = y * raster.width * 4; i < (y + 1) * raster.width * 4; i += 4) {
      for (let c = 0; c < 3; c += 1) next[i + c] = Math.round((next[i + c] ?? 0) * light);
    }
  }
  return { ...raster, data: next };
};

/** Takes out light that changes along a wide painting; darker towards the top or bottom stays. */
export const evenLight = (raster: Raster): Raster => {
  const { data, height, width } = raster;
  const columns = 14;
  const rows = 6;
  const light = new Float64Array(columns * rows);
  const count = new Float64Array(columns * rows);
  const row = (y: number): number => Math.min(rows - 1, Math.floor((y / height) * rows));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const cell = row(y) * columns + Math.min(columns - 1, Math.floor((x / width) * columns));
      const at = (y * width + x) * 4;
      light[cell] =
        (light[cell] ?? 0) + (data[at] ?? 0) + (data[at + 1] ?? 0) + (data[at + 2] ?? 0);
      count[cell] = (count[cell] ?? 0) + 1;
    }
  }
  const factors = light.map((sum, cell) => {
    const start = Math.floor(cell / columns) * columns;
    const whole = light.slice(start, start + columns).reduce((total, part) => total + part, 0);
    return whole / columns / Math.max(1, sum);
  });
  const factorAt = (column: number, line: number): number =>
    factors[
      Math.max(0, Math.min(rows - 1, line)) * columns + Math.max(0, Math.min(columns - 1, column))
    ] ?? 1;
  const next = Buffer.from(data);
  for (let y = 0; y < height; y += 1) {
    const line = (y / height) * rows - 0.5;
    const down = line - Math.floor(line);
    for (let x = 0; x < width; x += 1) {
      const column = (x / width) * columns - 0.5;
      const across = column - Math.floor(column);
      const mix = (at: number): number =>
        factorAt(Math.floor(column), at) * (1 - across) +
        factorAt(Math.floor(column) + 1, at) * across;
      const factor = mix(Math.floor(line)) * (1 - down) + mix(Math.floor(line) + 1) * down;
      const at = (y * width + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        next[at + c] = Math.min(255, Math.round((data[at + c] ?? 0) * factor));
      }
    }
  }
  return { ...raster, data: next };
};

/** Mirrors the overlap of both ends into each other, so the strip repeats without a seam. */
export const closeSeam = ({ data, height, width }: Raster, overlap: number): Raster => {
  const nextWidth = width - overlap;
  const next = Buffer.alloc(nextWidth * height * 4);
  for (let y = 0; y < height; y += 1) {
    data.copy(next, y * nextWidth * 4, y * width * 4, (y * width + nextWidth) * 4);
    for (let x = 0; x < overlap; x += 1) {
      const share = x / overlap;
      const inner = (y * width + x) * 4;
      const outer = (y * width + nextWidth + x) * 4;
      const a = (data[inner + 3] ?? 0) * share;
      const b = (data[outer + 3] ?? 0) * (1 - share);
      const at = (y * nextWidth + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        next[at + c] =
          a + b > 0
            ? Math.round(((data[inner + c] ?? 0) * a + (data[outer + c] ?? 0) * b) / (a + b))
            : 0;
      }
      next[at + 3] = Math.round(a + b);
    }
  }
  return { data: next, height, width: nextWidth };
};

export const joinRasters = (left: Raster, right: Raster): Raster => {
  const width = left.width + right.width;
  const data = Buffer.alloc(width * left.height * 4);
  for (const [raster, offset] of [
    [left, 0],
    [right, left.width],
  ] as const) {
    for (let y = 0; y < left.height; y += 1) {
      raster.data.copy(
        data,
        (y * width + offset) * 4,
        y * raster.width * 4,
        (y + 1) * raster.width * 4,
      );
    }
  }
  return { data, height: left.height, width };
};

export const mirrorRaster = ({ data, height, width }: Raster): Raster => {
  const next = Buffer.alloc(data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.copy(
        next,
        (y * width + width - 1 - x) * 4,
        (y * width + x) * 4,
        (y * width + x + 1) * 4,
      );
    }
  }
  return { data: next, height, width };
};

export const cropRows = (raster: Raster, height: number, top = 0): Raster => ({
  ...raster,
  data: raster.data.subarray(raster.width * top * 4, raster.width * (top + height) * 4),
  height,
});

/** Soft copy of a mask; three passes of a box come close to a round blur. The strip repeats. */
export const blurStrip = (mask: Float32Array, width: number, height: number, radius: number) => {
  const size = radius * 2 + 1;
  let from = mask;
  for (let pass = 0; pass < 3; pass += 1) {
    const rows = new Float32Array(mask.length);
    const next = new Float32Array(mask.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        for (let d = -radius; d <= radius; d += 1) {
          sum += from[y * width + ((x + d + width) % width)] ?? 0;
        }
        rows[y * width + x] = sum / size;
      }
    }
    for (let x = 0; x < width; x += 1) {
      for (let y = 0; y < height; y += 1) {
        let sum = 0;
        for (let d = Math.max(-radius, -y); d <= Math.min(radius, height - 1 - y); d += 1) {
          sum += rows[(y + d) * width + x] ?? 0;
        }
        next[y * width + x] = sum / size;
      }
    }
    from = next;
  }
  return from;
};

/** Repeats the last row of paint below a strip, so that it looks over something in front of it. */
export const raiseStrip = (strip: Raster, rows: number): Raster => {
  const row = strip.width * 4;
  const ground = strip.data.subarray((strip.height - 3) * row, (strip.height - 2) * row);
  return {
    data: Buffer.concat([strip.data, ...Array.from({ length: rows }, () => ground)]),
    height: strip.height + rows,
    width: strip.width,
  };
};
