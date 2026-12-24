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
import type { StreetLights } from './StreetLights';
import { STREET_HORIZON } from './StreetProjection';

/** Behind the residents, in front of the houses. */
const BACK_DEPTH = -66;
/** In front of the residents, but behind every danger: the pillar never hides what lies ahead. */
const FRONT_DEPTH = -52;
/** In front of the courier while she flies through. */
const PASSING_DEPTH = 5;
/** She cannot react to anything closer than this any more. */
const PASSING_REACH = 80;

/** The eye looks straight ahead here, because the gate is taller than the screen. */
const EYE_DISTANCE = 400;
const HALF_HEIGHT = 263;
/** Texture pixels per logical unit: smooth edges on small windows, bounded cost on large ones. */
const PIXELS = { maximum: 3, minimum: 2 } as const;
/** Reaches from the border to both ends of the gate at the edge of the screen. */
const REACH = 90;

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
  readonly side: (typeof SIDES)[number];
  readonly world: GameObjects.World3D;
}

/** A real gate at the border of two places. She flies between its pillars; it touches nothing. */
export class PlaceGatePresentation {
  private readonly shadow: GameObjects.Image;
  private readonly sides: ReadonlyArray<GateSide>;
  /** Where each picture lies beside the middle of the screen, in halves of its width. */
  private readonly sights: Record<(typeof SIDES)[number], number> = { back: 0, front: 0 };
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
        .setDepth(depth)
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
        side,
        world,
      };
    });
  }

  /** `borderX` is where the place `next` begins on the feet line of the screen. */
  render(
    next: District,
    borderX: number,
    playerScreenX: number,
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
    for (const { glow, side, world } of this.sides) {
      const [lampX, lampY, lampZ] = GATE_LAMPS[side];
      const scale = scaleAt(lampZ);
      const screenX = width / 2 + (x + lampX) * scale;
      if (side === 'front') {
        const depth =
          screenX - REACH / 2 < playerScreenX + PASSING_REACH ? PASSING_DEPTH : FRONT_DEPTH;
        if (world.depth !== depth) {
          world.setDepth(depth);
          glow.setDepth(depth + 0.5);
        }
      }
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
      world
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

  hide(): void {
    this.shadow.setVisible(false);
    for (const { glow, world } of this.sides) {
      world.setVisible(false);
      glow.setVisible(false);
    }
  }

  destroy(): void {
    this.shadow.destroy();
    for (const { glow, world } of this.sides) {
      world.destroy();
      glow.destroy();
    }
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
        .setAlpha(0.6);
    }
  }
}
