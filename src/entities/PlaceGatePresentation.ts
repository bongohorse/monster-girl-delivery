import type { GameObjects, Scene } from 'phaser';
import type { StageView } from '../core/ViewportService';
import { getStreetTop } from '../game/Stage';
import { ART_UNIT, addArt, type District, districtPavementKey } from './GameArt';
import {
  createGateHalf,
  GATE_BACK,
  GATE_HALF_WIDTH,
  GATE_LAMPS,
  GATE_REACH,
  type GateHalf,
} from './GateGeometry';
import {
  GATE_OPENING_EDGE,
  GATE_OPENING_LIMIT,
  type GateOpenings,
  getGapToSpans,
  resolveGateOpenings,
} from './GateOpenings';
import type { HazardSpan } from './HazardPlaces';
import type { StreetLights } from './StreetLights';
import { STREET_HORIZON } from './StreetProjection';

/** Behind the residents, in front of the houses. */
const BACK_DEPTH = -66;
/** In front of dangers, coins, courier and parcel, but below the warnings. */
const FRONT_DEPTH = 27;
/** Below the sky, where the front half is only worked out for its screen. */
const HIDDEN_DEPTH = -200;

/**
 * The front half is drawn like the walls in old games: where a danger or the courier passes behind
 * it, the stone dissolves into a grid of small cells and the street behind it shows through. So the
 * pillar stands in front of everything and still hides nothing she has to react to.
 */
const SCREEN = { cell: 1.5, share: 0.125 } as const;

/** Each cell of a fixed 4 x 4 pattern is either stone or completely open. */
const SCREEN_FRAGMENT = `
#pragma phaserTemplate(shaderName)
precision highp float;
uniform sampler2D uPicture;
uniform float uCell;    // size of a cell in pixels of the screen
uniform float uEdge;    // width of the edge of an opening
uniform float uShare;   // stone that is left in an opening
uniform vec4 uPlace;    // left, top, width and height of the picture
uniform vec4 uLines[${GATE_OPENING_LIMIT}];
uniform float uRadii[${GATE_OPENING_LIMIT}];
varying vec2 outTexCoord;

float rankOfTwo (vec2 cell)
{
  return mod(cell.x * 2.0 + cell.y * 3.0, 4.0);
}

void main ()
{
  vec2 at = uPlace.xy + vec2(outTexCoord.x, 1.0 - outTexCoord.y) * uPlace.zw;
  float away = 1e5;
  for (int i = 0; i < ${GATE_OPENING_LIMIT}; i++) {
    vec2 from = at - uLines[i].xy;
    vec2 way = uLines[i].zw - uLines[i].xy;
    float along = clamp(dot(from, way) / max(dot(way, way), 1e-4), 0.0, 1.0);
    away = min(away, length(from - way * along) - uRadii[i]);
  }
  float stone = mix(uShare, 1.0, smoothstep(0.0, uEdge, away));
  vec2 cell = floor(gl_FragCoord.xy / uCell);
  float rank = rankOfTwo(mod(cell, 2.0)) * 4.0 + rankOfTwo(mod(floor(cell / 2.0), 2.0));
  gl_FragColor = (rank + 0.5) / 16.0 < stone ? texture2D(uPicture, outTexCoord) : vec4(0.0);
}
`;

/** The eye looks straight ahead here, because the gate is taller than the screen. */
const EYE_DISTANCE = 400;
const HALF_HEIGHT = 263;
/** Texture pixels per logical unit: smooth edges on small windows, bounded cost on large ones. */
const PIXELS = { maximum: 3, minimum: 2 } as const;
/** Reaches from the border to both ends of the gate at the edge of the screen. */
const REACH = 90;

/** Halo of a lamp in its own light. The front one gives way to a danger this close to it. */
const GLOW = { alpha: 0.6, reach: 70 } as const;

const SHADOW = { height: 26, width: 104 } as const;

/** What a gate into a place is made of. */
interface GateLook {
  readonly ambient: number;
  /** Lies on everything that faces up; without it the stones stay bare. */
  readonly cap?: number;
  readonly lamp: number;
  readonly outline: number;
  /** One painted stone within the pavement of a place: left, top, width, height. */
  readonly stone: readonly [District, number, number, number, number];
  readonly sun: number;
  readonly tint: number;
}

const WARM = 0xffb45e;
const SPIRIT = 0x5cffb4;

const GATE_LOOKS: Readonly<Record<District, GateLook>> = {
  bridge: {
    ambient: 0x9a9cc4,
    lamp: WARM,
    outline: 0x1b2048,
    stone: ['bridge', 0.385, 0.69, 0.1, 0.27],
    sun: 0xc8d0ff,
    tint: 0xffffff,
  },
  castle: {
    ambient: 0xa09cc0,
    cap: 0x8c2f5a,
    lamp: SPIRIT,
    outline: 0x14122a,
    stone: ['castle', 0.545, 0.69, 0.07, 0.12],
    sun: 0xd0c8f0,
    tint: 0xffffff,
  },
  cave: {
    ambient: 0x9cb0aa,
    cap: 0x5c8a2e,
    lamp: SPIRIT,
    outline: 0x071e22,
    stone: ['cave', 0.57, 0.36, 0.1, 0.27],
    sun: 0xc8f0dc,
    tint: 0xffffff,
  },
  forest: {
    ambient: 0xa4b0b4,
    cap: 0x427a34,
    lamp: 0xcfff8e,
    outline: 0x10202a,
    stone: ['forest', 0.465, 0.24, 0.075, 0.15],
    sun: 0xe0f0d8,
    tint: 0xffffff,
  },
  lake: {
    ambient: 0x8f9cc8,
    cap: 0x3f8f86,
    lamp: 0xbfe2ff,
    outline: 0x0a1440,
    stone: ['bridge', 0.385, 0.69, 0.1, 0.27],
    sun: 0xb8ccff,
    tint: 0xb8c4f0,
  },
  oldtown: {
    ambient: 0xa09ac0,
    lamp: WARM,
    outline: 0x1c1538,
    stone: ['oldtown', 0.33, 0.37, 0.16, 0.25],
    sun: 0xd8ccff,
    tint: 0xffffff,
  },
  rooftops: {
    ambient: 0xc8b8d0,
    cap: 0xf08a8a,
    lamp: WARM,
    outline: 0x5a3a72,
    stone: ['rooftops', 0.38, 0.36, 0.25, 0.28],
    sun: 0xffe4d0,
    tint: 0xffffff,
  },
  winter: {
    ambient: 0xb0b8e0,
    cap: 0xf4f8ff,
    lamp: WARM,
    outline: 0x23418c,
    stone: ['winter', 0.44, 0.36, 0.12, 0.27],
    sun: 0xe8f0ff,
    tint: 0xffffff,
  },
};

/** Size on the screen of something `z` in front of the feet line. */
const scaleAt = (z: number): number => EYE_DISTANCE / (EYE_DISTANCE - z);

const SIDES = ['back', 'front'] as const;

interface GateSide {
  readonly glow: GameObjects.Image;
  readonly lamp: GameObjects.Light3D;
  readonly parts: Readonly<Record<keyof GateHalf, GameObjects.Mesh3D>>;
  /** What the player sees of this half. */
  readonly picture: GameObjects.Shader | GameObjects.World3D;
  readonly side: (typeof SIDES)[number];
  readonly world: GameObjects.World3D;
}

/** A real gate at the border of two places. She flies between its pillars; it touches nothing. */
export class PlaceGatePresentation {
  private readonly shadow: GameObjects.Image;
  private readonly sides: ReadonlyArray<GateSide>;
  /** Where each picture lies beside the middle of the screen, in halves of its width. */
  private readonly sights: Record<(typeof SIDES)[number], number> = { back: 0, front: 0 };
  private openings: Readonly<GateOpenings> = resolveGateOpenings([], 0, 0, 0);
  private place: District | null = null;

  constructor(private readonly scene: Scene) {
    this.shadow = addArt(scene, 'shadow', BACK_DEPTH - 0.5)
      .setAlpha(0.6)
      .setVisible(false);
    this.sides = SIDES.map((side) => {
      const depth = side === 'back' ? BACK_DEPTH : FRONT_DEPTH;
      const world = scene.add
        .world3D(0, 0, 16, 16)
        .setOrigin(0, 0)
        .setDepth(side === 'back' ? depth : HIDDEN_DEPTH)
        .setVisible(false);
      world.camera
        .setPosition(0, STREET_HORIZON, EYE_DISTANCE)
        .setRotation(0, 0, 0)
        .setPerspective((2 * Math.atan(HALF_HEIGHT / EYE_DISTANCE) * 180) / Math.PI, 20, 1_200);
      this.lookBeside(world.camera, side);
      const half = createGateHalf(side);
      const add = (part: keyof GateHalf): GameObjects.Mesh3D => {
        const { colors, normals, uvs, vertices } = half[part];
        world.createGeometry(part, vertices, uvs, undefined, normals, colors);
        return part === 'stones'
          ? world.addMesh(0, 0, 0, part, districtPavementKey('oldtown'))
          : world.addMesh(0, 0, 0, part);
      };
      const parts = {
        caps: add('caps'),
        lamps: add('lamps').setLighting(false),
        outlines: add('outlines').setLighting(false),
        stones: add('stones'),
      };
      const [lampX, lampY, lampZ] = GATE_LAMPS[side];
      const lamp = world.addLight(lampX, lampY, lampZ + 14, 260, 0xffffff, 1.6);
      return {
        glow: addArt(scene, 'glow', depth + 0.5).setVisible(false),
        lamp,
        parts,
        picture: side === 'back' ? world : this.createScreen(world),
        side,
        world,
      };
    });
  }

  /** `borderX` is where the place `next` begins on the feet line of the screen. */
  render(
    next: District,
    borderX: number,
    viewport: Readonly<StageView>,
    streetLights: StreetLights,
  ): void {
    const { height, width } = viewport;
    const x = borderX - width / 2;
    if (Math.abs(x) > (width / 2) * 1.25 + REACH) {
      this.hide();
      return;
    }
    this.dress(next);
    const feetY = getStreetTop(height);
    const pixels = Math.min(PIXELS.maximum, Math.max(PIXELS.minimum, this.scene.cameras.main.zoom));
    const edge = width / 2 + REACH;
    const textureHeight = Math.ceil(HALF_HEIGHT * 2 * pixels);
    const backScale = scaleAt(GATE_BACK);
    this.shadow
      .setPosition(width / 2 + x * backScale, feetY - STREET_HORIZON * (1 - backScale))
      .setDisplaySize(SHADOW.width, SHADOW.height)
      .setVisible(true);
    for (const { glow, picture, side, world } of this.sides) {
      const [lampX, lampY, lampZ] = GATE_LAMPS[side];
      const scale = scaleAt(lampZ);
      const screenX = width / 2 + (x + lampX) * scale;
      // A narrow picture that follows the gate, instead of one as large as the screen.
      const [far, near] = GATE_REACH[side];
      const sizes = [scaleAt(far), scaleAt(near)];
      const strip = Math.ceil(
        scaleAt(near) * GATE_HALF_WIDTH * 2 + (width / 2) * (scaleAt(near) - scaleAt(far)),
      );
      const left = Math.max(-edge, Math.min(...sizes.map((size) => (x - GATE_HALF_WIDTH) * size)));
      const right = Math.min(edge, Math.max(...sizes.map((size) => (x + GATE_HALF_WIDTH) * size)));
      const middle = (left + right) / 2;
      this.sights[side] = middle / (strip / 2);
      const textureWidth = Math.ceil(strip * pixels);
      if (world.width !== textureWidth || world.height !== textureHeight) {
        world.resize(textureWidth, textureHeight);
      }
      // A 3D world is only worked out while it is on the screen; one pixel below the sky will do.
      if (picture !== world) world.setDisplaySize(1, 1).setVisible(true);
      picture
        .setPosition(width / 2 + middle - strip / 2, feetY - STREET_HORIZON - HALF_HEIGHT)
        .setDisplaySize(strip, HALF_HEIGHT * 2)
        .setVisible(true);
      // The gate stands still and the eye passes it: moving its stones would cost far more.
      world.camera.setPosition(-x, STREET_HORIZON, EYE_DISTANCE);
      glow
        .setPosition(screenX, feetY - STREET_HORIZON - (lampY - STREET_HORIZON) * scale)
        .setVisible(true);
      const look = GATE_LOOKS[next];
      if (side === 'back') {
        streetLights.add({
          color: look.lamp,
          height: 80,
          intensity: 2.6,
          radius: 230,
          rise: 14,
          x: width / 2 + x,
        });
      }
    }
  }

  /**
   * Opens the front pillar where something passes behind it and keeps the halo of its lamp off
   * there. Asks only while the pillar is in sight.
   */
  open(getSpans: () => ReadonlyArray<Readonly<HazardSpan>>): void {
    const { glow, picture } = this.sides[1] as GateSide;
    if (!picture.visible) return;
    const spans = getSpans();
    glow.setAlpha(GLOW.alpha * Math.min(1, getGapToSpans(glow, spans) / GLOW.reach));
    const right = picture.x + picture.displayWidth;
    this.openings = resolveGateOpenings(spans, picture.x, right, picture.y + picture.displayHeight);
  }

  hide(): void {
    this.shadow.setVisible(false);
    for (const { glow, picture, world } of this.sides) {
      world.setVisible(false);
      picture.setVisible(false);
      glow.setVisible(false);
    }
  }

  destroy(): void {
    this.shadow.destroy();
    for (const { glow, picture, world } of this.sides) {
      if (picture !== world) picture.destroy();
      world.destroy();
      glow.destroy();
    }
  }

  private createScreen(world: GameObjects.World3D): GameObjects.Shader {
    const screen: GameObjects.Shader = this.scene.add
      .shader(
        {
          fragmentSource: SCREEN_FRAGMENT,
          name: 'GateScreen',
          setupUniforms: (setUniform: (name: string, value: unknown) => void) => {
            const { displayHeight, displayWidth, x, y } = screen;
            setUniform('uPicture', 0);
            setUniform(
              'uCell',
              Math.max(1, Math.round(SCREEN.cell * this.scene.cameras.main.zoom)),
            );
            setUniform('uEdge', GATE_OPENING_EDGE);
            setUniform('uShare', SCREEN.share);
            setUniform('uPlace', [x, y, displayWidth, displayHeight]);
            setUniform('uLines[0]', this.openings.lines);
            setUniform('uRadii[0]', this.openings.radii);
          },
        },
        0,
        0,
        1,
        1,
        [world.texture],
      )
      .setOrigin(0, 0)
      .setDepth(FRONT_DEPTH)
      .setVisible(false);
    return screen;
  }

  /**
   * The eye stays in the middle of the screen while its picture shows only a part beside it. A
   * camera has no setting for that, so it is added each time it works out its matrices.
   */
  private lookBeside(camera: GameObjects.Camera3D, side: (typeof SIDES)[number]): void {
    const update = camera.update.bind(camera);
    camera.update = () => {
      update();
      camera.projectionMatrix.val[8] = this.sights[side];
      camera.matrix.multiplyMatrices(camera.projectionMatrix, camera.viewMatrix);
      return camera;
    };
  }

  private dress(place: District): void {
    if (place === this.place) return;
    this.place = place;
    const { ambient, cap, lamp: color, outline, stone, sun, tint } = GATE_LOOKS[place];
    const [from, left, top, width, height] = stone;
    for (const { glow, lamp, parts, world } of this.sides) {
      world.setAmbientColor(ambient).setDirectionalLight(0.5, -0.8, -0.55, sun, 0.55);
      parts.stones
        .setTexture(districtPavementKey(from))
        .setTextureRepeat(width, height)
        .setTextureScroll(left, top)
        .setTint(tint);
      parts.outlines.setTint(outline);
      parts.caps.setVisible(cap !== undefined).setTint(cap ?? 0xffffff);
      parts.lamps.setTint(color);
      lamp.setColor(color);
      glow
        .setTint(color)
        .setScale(ART_UNIT * 1.1)
        .setAlpha(GLOW.alpha);
    }
  }
}
