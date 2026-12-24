import sharp from 'sharp';

/** Straight-alpha RGBA image in memory. */
export interface Raster {
  readonly data: Buffer;
  readonly height: number;
  readonly width: number;
}

export const loadRaster = async (path: string): Promise<Raster> => {
  const { data, info } = await sharp(path)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

export const renderSvg = async (svg: string, scale = 1): Promise<Raster> => {
  const { data, info } = await sharp(Buffer.from(svg), {
    density: 72 * scale,
    limitInputPixels: false,
  })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

const toSharp = ({ data, height, width }: Raster) =>
  sharp(data, { raw: { channels: 4, height, width } });

export const encodeWebp = (raster: Raster, quality: number, path: string) =>
  toSharp(raster).webp({ alphaQuality: 95, effort: 4, quality, smartSubsample: true }).toFile(path);

/** `squeeze` narrows the image further, for example while a coin turns away. */
export const resizeRaster = async (raster: Raster, scale: number, squeeze = 1): Promise<Raster> => {
  const width = Math.max(1, Math.round(raster.width * scale * squeeze));
  const height = Math.max(1, Math.round(raster.height * scale));
  const data = await toSharp(raster)
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer();
  return { data, height, width };
};

/** Exact size, for textures whose sides have to be powers of two. */
export const fitRaster = async (
  raster: Raster,
  width: number,
  height: number,
): Promise<Raster> => ({
  data: await toSharp(raster)
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer(),
  height,
  width,
});

/**
 * Normal map of a painted, repeating surface: bright paint counts as high, dark joints as low.
 * Red points to the right and green to the top, as Phaser expects.
 */
export const reliefRaster = async (surface: Raster, strength: number): Promise<Raster> => {
  const { height, width } = surface;
  const soft = await toSharp(surface).blur(1.6).raw().toBuffer();
  const heightAt = (x: number, y: number): number => {
    const i = (((y + height) % height) * width + ((x + width) % width)) * 4;
    return ((soft[i] ?? 0) + (soft[i + 1] ?? 0) + (soft[i + 2] ?? 0)) / 765;
  };
  const data = Buffer.alloc(surface.data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = (heightAt(x - 1, y) - heightAt(x + 1, y)) * strength;
      const dy = (heightAt(x, y + 1) - heightAt(x, y - 1)) * strength;
      const length = Math.hypot(dx, dy, 1);
      const i = (y * width + x) * 4;
      data[i] = Math.round((dx / length / 2 + 0.5) * 255);
      data[i + 1] = Math.round((dy / length / 2 + 0.5) * 255);
      data[i + 2] = Math.round((1 / length / 2 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  return { data, height, width };
};

export type Point = readonly [x: number, y: number];

const isInside = (polygon: ReadonlyArray<Point>, x: number, y: number): boolean => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i] as Point;
    const [xj, yj] = polygon[j] as Point;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/** Keeps (or with `erase` removes) the pixels inside a hand-placed polygon. */
export const maskRaster = (
  { data, height, width }: Raster,
  polygons: ReadonlyArray<ReadonlyArray<Point>>,
  erase = false,
): Raster => {
  const next = Buffer.from(data);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inside = polygons.some((polygon) => isInside(polygon, x + 0.5, y + 0.5));
      if (inside === erase) next[(y * width + x) * 4 + 3] = 0;
    }
  }
  return { data: next, height, width };
};

/** Drops the crumbs a hand-placed cut leaves behind: every blob but the largest one. */
export const keepLargestBlob = ({ data, height, width }: Raster): Raster => {
  const label = new Int32Array(width * height);
  const sizes = [0];
  const queue: number[] = [];
  for (let start = 0; start < label.length; start += 1) {
    if (label[start] || (data[start * 4 + 3] ?? 0) < 40) continue;
    const id = sizes.length;
    let size = 0;
    label[start] = id;
    queue.push(start);
    while (queue.length > 0) {
      const at = queue.pop() as number;
      size += 1;
      const x = at % width;
      for (const next of [
        x > 0 ? at - 1 : -1,
        x < width - 1 ? at + 1 : -1,
        at - width,
        at + width,
      ]) {
        if (next < 0 || next >= label.length || label[next]) continue;
        if ((data[next * 4 + 3] ?? 0) < 40) continue;
        label[next] = id;
        queue.push(next);
      }
    }
    sizes.push(size);
  }
  const largest = sizes.indexOf(Math.max(...sizes));
  const next = Buffer.from(data);
  for (let i = 0; i < label.length; i += 1) if (label[i] !== largest) next[i * 4 + 3] = 0;
  return { data: next, height, width };
};

/** Draws `top` over `bottom`. Both must share one size. */
export const overRaster = (bottom: Raster, top: Raster): Raster => {
  const next = Buffer.from(bottom.data);
  for (let i = 0; i < next.length; i += 4) {
    const a = (top.data[i + 3] ?? 0) / 255;
    const b = (bottom.data[i + 3] ?? 0) / 255;
    const alpha = a + b * (1 - a);
    if (alpha === 0) continue;
    for (let c = 0; c < 3; c += 1) {
      next[i + c] = Math.round(
        ((top.data[i + c] ?? 0) * a + (bottom.data[i + c] ?? 0) * b * (1 - a)) / alpha,
      );
    }
    next[i + 3] = Math.round(alpha * 255);
  }
  return { ...bottom, data: next };
};

/** Adds an even dark contour, so a cut edge looks inked like the rest of the drawing. */
export const outlineRaster = (raster: Raster, radius: number, color: Point3): Raster => {
  const { data, height, width } = raster;
  const solid = new Uint8Array(width * height);
  for (let i = 0; i < solid.length; i += 1) solid[i] = (data[i * 4 + 3] ?? 0) > 127 ? 1 : 0;
  const reach = Math.ceil(radius);
  const contour = Buffer.alloc(data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let nearest = Number.POSITIVE_INFINITY;
      for (let dy = -reach; dy <= reach && nearest > 0; dy += 1) {
        for (let dx = -reach; dx <= reach; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || !solid[ny * width + nx]) continue;
          nearest = Math.min(nearest, dx * dx + dy * dy);
        }
      }
      const coverage = Math.max(0, Math.min(1, radius + 0.5 - Math.sqrt(nearest)));
      if (coverage === 0) continue;
      const i = (y * width + x) * 4;
      contour[i] = color[0];
      contour[i + 1] = color[1];
      contour[i + 2] = color[2];
      contour[i + 3] = Math.round(coverage * 255);
    }
  }
  return overRaster({ data: contour, height, width }, raster);
};

export type Point3 = readonly [number, number, number];

export interface TrimmedRaster extends Raster {
  /** Position of the trimmed image inside the original canvas. */
  readonly x: number;
  readonly y: number;
}

export const trimRaster = ({ data, height, width }: Raster, padding = 0): TrimmedRaster => {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) < 4) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) return { data: Buffer.alloc(4), height: 1, width: 1, x: 0, y: 0 };
  left = Math.max(0, left - padding);
  top = Math.max(0, top - padding);
  right = Math.min(width - 1, right + padding);
  bottom = Math.min(height - 1, bottom + padding);
  const nextWidth = right - left + 1;
  const nextHeight = bottom - top + 1;
  const next = Buffer.alloc(nextWidth * nextHeight * 4);
  for (let y = 0; y < nextHeight; y += 1) {
    const start = ((y + top) * width + left) * 4;
    data.copy(next, y * nextWidth * 4, start, start + nextWidth * 4);
  }
  return { data: next, height: nextHeight, width: nextWidth, x: left, y: top };
};

/** Multiplies the colors, for example to push the far leg behind the near one. */
export const tintRaster = (raster: Raster, factor: Point3): Raster => {
  const next = Buffer.from(raster.data);
  for (let i = 0; i < next.length; i += 4) {
    for (let c = 0; c < 3; c += 1) next[i + c] = Math.round((next[i + c] ?? 0) * (factor[c] ?? 1));
  }
  return { ...raster, data: next };
};

/** Copies images onto one transparent sheet; the caller guarantees that they do not overlap. */
export const placeRasters = (
  width: number,
  height: number,
  placed: ReadonlyArray<Readonly<{ raster: Raster; x: number; y: number }>>,
): Raster => {
  const data = Buffer.alloc(width * height * 4);
  for (const { raster, x, y } of placed) {
    const row = raster.width * 4;
    for (let line = 0; line < raster.height; line += 1) {
      raster.data.copy(data, ((y + line) * width + x) * 4, line * row, (line + 1) * row);
    }
  }
  return { data, height, width };
};

/** Quarter turn to the left: what pointed left now points down. */
export const turnRasterLeft = ({ data, height, width }: Raster): Raster => {
  const next = Buffer.alloc(data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 4;
      data.copy(next, ((width - 1 - x) * height + y) * 4, from, from + 4);
    }
  }
  return { data: next, height: width, width: height };
};
