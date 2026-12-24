import type { GameObjects, Scene } from 'phaser';
import type { StageView } from '../core/ViewportService';
import { getStreetTop } from '../game/Stage';
import { DISTRICT_LOOKS } from './DistrictLooks';
import { type District, districtPavementKey, districtWallKey, STREET_WALL_SCALE } from './GameArt';
import type { StreetLights } from './StreetLights';
import {
  getStreetDepth,
  getStreetScale,
  PAVEMENT_BACK,
  PAVEMENT_FRONT,
  STREET_BOTTOM,
  STREET_CAMERA,
} from './StreetProjection';

const DEPTH = -70;
/** The wall below the front edge; most of it lies below the screen on phones. */
const WALL_HEIGHT = 72;
/** Always the same number, because every other one needs a shader program of its own. */
const LIGHT_COUNT = 4;
const SHAKE_MARGIN = 16;
/** Two districts meet on the screen at most. */
const PART_COUNT = 2;

/** One district's share of the street, as run distances on the feet line. */
export interface StreetPart {
  readonly district: District;
  readonly from: number;
  readonly to: number;
}

interface StreetPiece {
  readonly pavement: GameObjects.Mesh3D;
  readonly wall: GameObjects.Mesh3D;
  district: District;
}

const mixChannel = (first: number, second: number, share: number, shift: number): number => {
  const from = (first >> shift) & 0xff;
  return Math.round(from + (((second >> shift) & 0xff) - from) * share) << shift;
};
/** Color between two others; `share` 0 is the first one. */
export const mixColor = (first: number, second: number, share: number): number =>
  mixChannel(first, second, share, 16) |
  mixChannel(first, second, share, 8) |
  mixChannel(first, second, share, 0);

/** The pavement as a real surface with a real camera; lanterns, rockets and fire light it. */
export class StreetFloorPresentation {
  private readonly lights: GameObjects.Light3D[];
  private readonly pieces: ReadonlyArray<StreetPiece>;
  private readonly world: GameObjects.World3D;
  private ambient = -1;

  constructor(private readonly scene: Scene) {
    const height = PAVEMENT_BACK - STREET_BOTTOM;
    this.world = scene.add.world3D(0, 0, 16, 16).setOrigin(0, 0).setDepth(DEPTH);
    this.world.camera
      .setPosition(0, STREET_CAMERA.y, STREET_CAMERA.z)
      .setRotation(STREET_CAMERA.pitch, 0, 0)
      .setPerspective(STREET_CAMERA.fieldOfView, 20, 2_000);
    const back = getStreetDepth(PAVEMENT_BACK + 1);
    const front = getStreetDepth(PAVEMENT_FRONT);
    const district = 'oldtown';
    this.pieces = Array.from({ length: PART_COUNT }, () => ({
      district,
      pavement: this.world.addPlane(
        0,
        0,
        (back + front) / 2,
        1,
        front - back,
        districtPavementKey(district),
      ),
      wall: this.world.addQuad(
        0,
        -WALL_HEIGHT / 2,
        front,
        1,
        WALL_HEIGHT,
        districtWallKey(district),
      ),
    }));
    this.lights = Array.from({ length: LIGHT_COUNT }, () =>
      this.world.addLight(0, 0, 0, 1, 0, 0.001),
    );
    this.world.setDisplaySize(1, height);
  }

  /** `distance` is the run distance on the feet line in the middle of the screen. */
  render(
    distance: number,
    parts: ReadonlyArray<StreetPart>,
    ambient: number,
    viewport: Readonly<StageView>,
  ): void {
    const { height, width } = viewport;
    // A shaken camera shows a little of what lies beside the screen.
    const picture = width + SHAKE_MARGIN * 2;
    const reach = (picture / getStreetScale(PAVEMENT_BACK) / 2) * 1.02;
    let shown = false;
    this.pieces.forEach((piece, index) => {
      const part = parts[index];
      const from = Math.max(-reach, (part?.from ?? 0) - distance);
      const to = Math.min(reach, (part?.to ?? 0) - distance);
      const visible =
        part !== undefined && DISTRICT_LOOKS[part.district].ground === 'street' && to > from;
      piece.pavement.setVisible(visible);
      piece.wall.setVisible(visible);
      if (!visible) return;
      shown = true;
      if (piece.district !== part.district) {
        piece.district = part.district;
        piece.pavement.setTexture(districtPavementKey(part.district));
        piece.wall.setTexture(districtWallKey(part.district));
      }
      const depth = getStreetDepth(PAVEMENT_FRONT) - getStreetDepth(PAVEMENT_BACK + 1);
      const wallWidth = piece.wall.frame.width / STREET_WALL_SCALE;
      this.lay(piece.pavement, distance, from, to, DISTRICT_LOOKS[part.district].pavementWidth);
      piece.pavement.setSize(to - from, 1, depth);
      this.lay(piece.wall, distance, from, to, wallWidth);
      piece.wall.setSize(to - from, WALL_HEIGHT, 1);
    });
    this.world.setVisible(shown);
    if (!shown) return;
    if (ambient !== this.ambient) {
      this.ambient = ambient;
      this.world.setAmbientColor(ambient);
    }
    const stageHeight = PAVEMENT_BACK - STREET_BOTTOM;
    const pixels = this.scene.cameras.main.zoom;
    const textureWidth = Math.ceil(picture * pixels);
    const textureHeight = Math.ceil(stageHeight * pixels);
    if (this.world.width !== textureWidth || this.world.height !== textureHeight) {
      this.world.resize(textureWidth, textureHeight);
    }
    this.world
      .setPosition(-SHAKE_MARGIN, getStreetTop(height) - PAVEMENT_BACK)
      .setDisplaySize(picture, stageHeight);
  }

  /** The last call of a frame, when everything that shines has its place. */
  light(lights: Readonly<StreetLights>, width: number): void {
    if (!this.world.visible) return;
    const sources = lights.strongest(LIGHT_COUNT);
    this.lights.forEach((light, index) => {
      const source = sources[index];
      if (!source) {
        light.setIntensity(0.001).setRadius(1);
        return;
      }
      light
        .setPosition(
          (source.x - width / 2) / getStreetScale(source.rise),
          source.height,
          getStreetDepth(source.rise),
        )
        .setColor(source.color)
        .setIntensity(source.intensity)
        .setRadius(source.radius);
    });
  }

  destroy(): void {
    this.world.destroy();
  }

  /** Moves a surface with the run: its paving belongs to the place, not to the screen. */
  private lay(
    mesh: GameObjects.Mesh3D,
    distance: number,
    from: number,
    to: number,
    tile: number,
  ): void {
    mesh.setPosition((from + to) / 2, mesh.y, mesh.z);
    mesh
      .setTextureRepeat((to - from) / tile, 1)
      .setTextureScroll(((distance + from) / tile) % 1, 0);
  }
}
