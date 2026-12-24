import type { GameObjects, Scene } from 'phaser';
import { ART_ATLAS_KEY, addArt, SUPER_COIN_FRAMES } from './GameArt';
import { createSuperPig, type PigShape, type SuperPig } from './SuperPigGeometry';

/** Side of the square picture around the pig, wings and coin included. */
const SIZE = 300;
const EYE_DISTANCE = 520;
/** Texture pixels per logical unit: smooth edges on small windows, bounded cost on large ones. */
const PIXELS = { maximum: 2.5, minimum: 2 } as const;
const OUTLINE = 0x3a1406;
const LOOK = { ambient: 0xd2ccd8, power: 0.32, sun: 0xfff0c8 } as const;
/** The painted wing opens to the back; its root sits on the shoulder. */
const WING = { height: 67, shoulder: [-8, 26, 30], width: 110 } as const;
/** The coin that turns above the slot. */
const COIN = { height: 56, size: 44, x: -10 } as const;

/** Modelled once: the loading screen rehearses the same pig that later flies in the run. */
let model: Readonly<SuperPig> | null = null;

/** The super piggy bank: a real body that rolls and turns in the air. It decides nothing. */
export class SuperPigPresentation {
  private readonly coin: GameObjects.Mesh3D;
  private readonly glow: GameObjects.Image;
  private readonly pig: GameObjects.Mesh3D;
  private readonly wings: ReadonlyArray<Readonly<{ side: number; wing: GameObjects.Mesh3D }>>;
  private readonly world: GameObjects.World3D;

  constructor(
    private readonly scene: Scene,
    depth: number,
  ) {
    this.glow = addArt(scene, 'glow', depth - 1).setTint(0xffd84a);
    this.world = scene.add.world3D(0, 0, 16, 16).setOrigin(0.5).setDepth(depth);
    const { world } = this;
    world.camera
      .setPosition(0, 0, EYE_DISTANCE)
      .setRotation(0, 0, 0)
      .setPerspective((2 * Math.atan(SIZE / 2 / EYE_DISTANCE) * 180) / Math.PI, 20, 1_400);
    world
      .setAmbientColor(LOOK.ambient)
      .setDirectionalLight(0.45, -0.85, -0.5, LOOK.sun, LOOK.power);
    model ??= createSuperPig();
    const { body, outline } = model;
    const addShape = (key: string, { colors, indices, normals, vertices }: PigShape) => {
      world.createGeometry(key, vertices, undefined, indices, normals, colors);
      return world.addMesh(0, 0, 0, key);
    };
    const addPicture = (frame: string, width: number, height: number) =>
      world
        .addMesh(0, 0, 0, 'quad', ART_ATLAS_KEY, frame)
        .setScale(width, height, 1)
        .setDoubleSided(true)
        .setTransparent(true)
        .setLighting(false);
    this.coin = addPicture(SUPER_COIN_FRAMES[0], COIN.size, COIN.size).setPosition(
      COIN.x,
      COIN.height,
      0,
    );
    const [shoulderX, shoulderY, shoulderZ] = WING.shoulder;
    this.wings = [-1, 1].map((side) => {
      const picture = addPicture('super-piggy-wing', WING.width, WING.height).setPosition(
        -WING.width * 0.44,
        WING.height * 0.5,
        0,
      );
      return {
        side,
        wing: world.addContainer(shoulderX, shoulderY, side * shoulderZ, [picture]),
      };
    });
    this.pig = world.addContainer(0, 0, 0, [
      addShape('pig', body),
      addShape('pig-outline', outline).setLighting(false).setTint(OUTLINE),
      this.coin,
      ...this.wings.map(({ wing }) => wing),
    ]);
    this.hide();
  }

  render(x: number, y: number, tilt: number, seconds: number): void {
    const { zoom } = this.scene.cameras.main;
    const pixels = Math.ceil(SIZE * Math.min(PIXELS.maximum, Math.max(PIXELS.minimum, zoom)));
    if (this.world.width !== pixels) this.world.resize(pixels, pixels);
    this.world.setPosition(x, y).setDisplaySize(SIZE, SIZE).setVisible(true);
    this.glow
      .setPosition(x, y)
      .setScale(1.55 + Math.sin(seconds * 5) * 0.05)
      .setAlpha(0.6)
      .setVisible(true);
    // It keeps its face to the viewer and shows both cheeks in turn.
    this.pig.setRotation(
      Math.sin(seconds * 1.7) * 0.12,
      -0.62 + Math.sin(seconds * 1.3) * 0.5,
      Math.sin(seconds * 2.2) * 0.06 - tilt,
    );
    this.coin.setRotation(0, seconds * 3, 0);
    for (const { side, wing } of this.wings) {
      wing.setRotation(side * (0.75 + Math.sin(seconds * 15) * 0.55), 0, 0);
    }
  }

  hide(): void {
    this.glow.setVisible(false);
    this.world.setVisible(false);
  }

  destroy(): void {
    this.glow.destroy();
    this.world.destroy();
  }
}
