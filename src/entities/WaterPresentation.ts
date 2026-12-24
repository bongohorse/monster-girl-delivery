import type { GameObjects, Scene, Textures } from 'phaser';
import { ART_UNIT, ArtPool, DISTRICT_LAYER_SCALES, districtLayerKey } from './GameArt';
import type { StreetLights } from './StreetLights';
import { getWaterScale, PAVEMENT_BACK, WATER_HORIZON } from './StreetProjection';

/** Waves repeat after this run distance, so long runs keep precise shader numbers. */
const WAVE_PERIOD = 2_000 * Math.PI;
/** Lamps, rockets and fire draw long streaks on the water. */
const STREAKS = { alpha: 0.5, count: 5, height: 0.62, width: 0.34 } as const;

/**
 * A mirror for the painted sky, the shore and the moon. Rows of waves run towards the viewer, wide
 * and slow in front, narrow and dense at the shore, and pull the mirror image apart.
 */
const FRAGMENT = `
#pragma phaserTemplate(shaderName)
precision highp float;
uniform sampler2D uSky;
uniform sampler2D uShore;
uniform sampler2D uFigure;
uniform vec4 uView;    // left edge, width, height, height of the shore above the feet line
uniform vec3 uSkyMap;  // shift, width, height
uniform vec3 uShoreMap;
uniform vec3 uMoon;    // place, height above the shore, radius
uniform vec4 uEdge;    // fades in between x and y, out between z and w
uniform vec4 uRun;     // run distance, middle of the screen, seconds, vanishing height
uniform vec4 uFigureMap; // middle, size, height below the feet line, strength
uniform float uBank;   // height above which the water fades with the scenery
varying vec2 outTexCoord;

void main ()
{
  float x = uView.x + outTexCoord.x * uView.y;
  float below = (1.0 - outTexCoord.y) * uView.z;
  float rise = uView.w - below;
  float scale = 1.0 - rise / uRun.w;
  float along = uRun.x + (x - uRun.y) / scale;
  float away = 300.0 / scale;
  float time = uRun.z;
  float near = smoothstep(0.24, 0.8, scale);

  float slow = sin(away * 0.13 + along * 0.012 + time * 1.3);
  float wide = sin(away * 0.071 - along * 0.019 - time * 0.9 + 1.3);
  float fine = sin(away * 0.31 + along * 0.031 + time * 2.3 + wide * 1.4);
  float wave = slow * 0.45 + wide * 0.35 + fine * 0.3 * near;
  float pull = 0.6 + below * 0.055;
  float up = max(0.0, below + wave * pull * 1.6);
  float side = x + (wide * 0.8 + fine * 0.5) * pull * 1.5;

  vec2 skyAt = vec2(fract((uSkyMap.x + side) / uSkyMap.y), (uView.w + up) / uSkyMap.z);
  vec3 color = texture2D(uSky, skyAt).rgb;
  float shoreV = up / uShoreMap.z;
  if (shoreV < 0.99) {
    vec2 shoreAt = vec2(fract((uShoreMap.x + side) / uShoreMap.y), shoreV);
    vec4 shore = texture2D(uShore, shoreAt);
    color = color * (1.0 - shore.a) + shore.rgb;
  }
  float share = below / uView.z;
  color = color * mix(vec3(0.74, 0.8, 0.92), vec3(0.5, 0.62, 0.86), share);
  color += vec3(0.012, 0.045, 0.1);
  color *= 1.0 + wave * 0.2;

  float disc = 1.0 - smoothstep(uMoon.z * 0.8, uMoon.z, length(vec2(side - uMoon.x, (up - uMoon.y) * 1.1)));
  color = mix(color, vec3(0.86, 0.84, 1.0), disc * 0.72);
  float path = 1.0 - smoothstep(0.2, 1.0, abs(side - uMoon.x) / (26.0 + below * 0.42));
  float sparkle = smoothstep(-0.1, 0.55, slow * 0.4 + fine * 0.5 + wide * 0.2);
  color += vec3(0.62, 0.6, 0.78) * path * (0.12 + sparkle * 0.5) * (1.0 - disc * 0.6);

  float standing = -rise + wave * 2.2;
  vec2 figureAt = vec2((side - uFigureMap.x) / uFigureMap.y + 0.5, (standing + uFigureMap.z) / uFigureMap.y);
  if (uFigureMap.w > 0.0 && standing > 0.0 && figureAt.x > 0.0 && figureAt.x < 1.0 && figureAt.y < 1.0) {
    vec4 figure = texture2D(uFigure, figureAt) * uFigureMap.w * (1.0 - share * 0.4);
    color = color * (1.0 - figure.a) + figure.rgb * vec3(0.72, 0.78, 1.0);
  }

  float crest = smoothstep(0.62, 0.98, wave + fine * 0.2) * near;
  color += vec3(0.12, 0.2, 0.34) * crest;
  color += vec3(0.1, 0.15, 0.26) * (1.0 - smoothstep(0.0, 2.2, below));

  float fade = smoothstep(uEdge.x, uEdge.y, x) * (1.0 - smoothstep(uEdge.z, uEdge.w, x));
  float alpha = rise < uBank ? 1.0 : fade;
  gl_FragColor = vec4(color * alpha, alpha);
}
`;

export interface WaterView {
  /** Bottom of the window. */
  readonly bottom: number;
  /** Run distance in the middle of the screen, on the feet line. */
  readonly distance: number;
  /** Screen range in which the lake fades in and out with its district. */
  readonly edge: readonly [number, number, number, number];
  readonly feetY: number;
  readonly moon: Readonly<{ x: number; y: number }>;
  readonly parallax: Readonly<{ far: number; mid: number }>;
  readonly seconds: number;
  readonly width: number;
}

/** On the water, but below everyone who runs on it. */
const RIPPLE_DEPTH = -62;
/** Behind every sky. */
const HIDDEN_DEPTH = -200;
const MOON_RADIUS = 50;
/** The moon hangs too high for its mirror image to fit on the screen, so the lake lifts it up. */
const MOON_DIP = 0.55;

/** Square picture of the courier for the mirror; the waves blur it anyway. */
const FIGURE = {
  below: 10,
  key: 'mgd-lake-figure',
  pixels: 1.5,
  size: 150,
  strength: 0.62,
} as const;
/** Higher above the lake her mirror image lies below the screen. */
const FIGURE_REACH = 120;
/** Rings that run away from every step on the water. */
const RIPPLE = { alpha: 0.7, flat: 0.26, from: 0.16, seconds: 0.75, to: 1.05 } as const;

export interface WaterFigure {
  readonly figure: GameObjects.GameObject;
  readonly grounded: boolean;
  /** Counts her footfalls. */
  readonly steps: number;
  readonly x: number;
  readonly y: number;
}

interface Ripple {
  /** Run distance and moment of the step. */
  readonly at: number;
  readonly since: number;
}

/** The lake: everything between its shore and the lower edge of the screen. */
export class WaterPresentation {
  private readonly figure: Textures.DynamicTexture | null;
  private readonly mirror: GameObjects.Shader;
  private readonly rings: ArtPool;
  private readonly streaks: ArtPool;
  private feetY = 0;
  private distance = 0;
  /** Drawn once below everything else, because compiling its shader takes several frames. */
  private prepared = false;
  private ripples: Ripple[] = [];
  private seconds = 0;
  private steps = 0;
  private uniforms: Readonly<Record<string, number | ReadonlyArray<number>>> = {
    uFigure: 2,
    uShore: 1,
    uSky: 0,
  };
  private width = 0;

  constructor(
    scene: Scene,
    private readonly depth: number,
  ) {
    const side = FIGURE.size * FIGURE.pixels;
    this.figure = scene.textures.addDynamicTexture(FIGURE.key, side, side);
    this.figure?.camera.setOrigin(0, 0).setZoom(FIGURE.pixels);
    this.mirror = scene.add
      .shader(
        {
          fragmentSource: FRAGMENT,
          name: 'Lake',
          setupUniforms: (setUniform: (name: string, value: unknown) => void) => {
            for (const [name, value] of Object.entries(this.uniforms)) setUniform(name, value);
          },
        },
        0,
        0,
        1,
        1,
        [districtLayerKey('lake', 'far'), districtLayerKey('lake', 'mid'), FIGURE.key],
      )
      .setOrigin(0, 0)
      .setDepth(HIDDEN_DEPTH);
    this.streaks = new ArtPool(scene, depth + 0.5);
    this.rings = new ArtPool(scene, RIPPLE_DEPTH);
  }

  render(view: Readonly<WaterView>): void {
    const { bottom, distance, edge, feetY, moon, parallax, seconds, width } = view;
    const top = feetY - WATER_HORIZON;
    const height = Math.max(1, bottom - top);
    const leftEdge = distance - width / 2;
    this.feetY = feetY;
    this.distance = distance;
    this.seconds = seconds;
    this.width = width;
    const [sky, shore] = this.mirror.textures;
    const measure = (texture: typeof sky, layer: 'far' | 'mid'): readonly [number, number] => {
      const { height: h = 1, width: w = 1 } = texture?.get() ?? {};
      return [w / DISTRICT_LAYER_SCALES[layer], h / DISTRICT_LAYER_SCALES[layer]];
    };
    const [skyWidth, skyHeight] = measure(sky, 'far');
    const [shoreWidth, shoreHeight] = measure(shore, 'mid');
    this.mirror.setPosition(0, top).setSize(width, height).setVisible(true);
    if (this.mirror.depth !== this.depth) this.mirror.setDepth(this.depth);
    this.prepared = true;
    this.uniforms = {
      uBank: PAVEMENT_BACK,
      uEdge: edge,
      uFigure: 2,
      uFigureMap: [0, 1, 0, 0],
      uMoon: [moon.x, (top - moon.y) * MOON_DIP, MOON_RADIUS],
      uRun: [distance % WAVE_PERIOD, width / 2, seconds, 1 / (1 - getWaterScale(1))],
      uShore: 1,
      uShoreMap: [(leftEdge * parallax.mid) % shoreWidth, shoreWidth, shoreHeight],
      uSky: 0,
      uSkyMap: [(leftEdge * parallax.far) % skyWidth, skyWidth, skyHeight],
      uView: [0, width, height, WATER_HORIZON],
    };
  }

  /** Her mirror image, and the rings around her steps. */
  reflect(
    { figure, grounded, steps, x, y }: Readonly<WaterFigure>,
    from: number,
    to: number,
  ): void {
    const onWater = this.mirror.visible && x > from && x < to;
    if (onWater && grounded && steps !== this.steps) {
      this.ripples.push({ at: this.distance + x - this.width / 2, since: this.seconds });
    }
    this.steps = steps;
    this.rings.begin();
    this.ripples = this.ripples.filter(({ at, since }) => {
      const share = (this.seconds - since) / RIPPLE.seconds;
      if (!this.mirror.visible || share < 0 || share >= 1) return false;
      const size = RIPPLE.from + (RIPPLE.to - RIPPLE.from) * Math.sqrt(share);
      this.rings
        .next('ring')
        .setPosition(at - this.distance + this.width / 2, this.feetY + 4)
        .setScale(ART_UNIT * size, ART_UNIT * size * RIPPLE.flat)
        .setTint(0xbfdcff)
        .setAlpha(RIPPLE.alpha * (1 - share));
      return true;
    });
    this.rings.finish();
    if (!onWater || !this.figure || this.feetY - y > FIGURE_REACH) return;
    this.figure
      .clear()
      .draw(figure, FIGURE.size / 2 - x, FIGURE.size - FIGURE.below - this.feetY)
      .render();
    this.uniforms = {
      ...this.uniforms,
      uFigureMap: [x, FIGURE.size, FIGURE.below, FIGURE.strength],
    };
  }

  /** Streaks below everything that shines, where the lake is what lies below it. */
  light(lights: Readonly<StreetLights>, from: number, to: number): void {
    this.streaks.begin();
    if (this.mirror.visible) {
      for (const { color, height, intensity, radius, rise, x } of lights.strongest(STREAKS.count)) {
        if (x < from || x > to) continue;
        const near = Math.max(0, 1 - height / radius);
        this.streaks
          .next('glow')
          .setBlendMode('ADD')
          .setOrigin(0.5, 0.2)
          .setPosition(x, this.feetY - rise)
          .setScale(ART_UNIT * STREAKS.width * (1 + near), ART_UNIT * STREAKS.height)
          .setTint(color)
          .setAlpha(Math.min(0.8, near * intensity * 0.3) * STREAKS.alpha * 2);
      }
    }
    this.streaks.finish();
  }

  hide(): void {
    this.mirror.setVisible(!this.prepared);
    this.prepared = true;
  }

  destroy(): void {
    this.mirror.destroy();
    this.figure?.destroy();
    this.rings.destroy();
    this.streaks.destroy();
  }
}
