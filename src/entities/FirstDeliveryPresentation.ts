import type { GameObjects, Scene } from 'phaser';
import { PROTOTYPE_DELIVERY_TUNING } from '../config/DeliveryTuning';
import {
  type PrototypeVerticalProjection,
  projectLogicalYToScreen,
} from '../game/PrototypeFlightLayout';
import {
  PARCEL_HANDOFF_HALF_HEIGHT,
  PARCEL_HANDOFF_HALF_WIDTH,
  type ParcelDeliveryRoute,
  type ParcelDeliveryRunState,
} from '../systems/ParcelDelivery';
import { customerTextureKey } from './PixelSprites';

const DELIVERY_DEPTH = 20;
const PARCEL_SCALE = 0.62;
const CUSTOMER_SCALE = 0.86;
const PLATFORM_OFFSET_Y = 40;
const CUSTOMER_OFFSET_Y = PLATFORM_OFFSET_Y - 35;
const BUBBLE_OFFSET_Y = -56;
const OFFSCREEN_MARGIN = 80;
const EDGE_CUE_INSET = 42;

type StopMood = 'waiting' | 'happy' | 'sad';

const drawStop = (graphics: GameObjects.Graphics): void => {
  // Handoff zone: a soft light column with corner marks, exactly as large as the real footprint.
  const halfWidth = PARCEL_HANDOFF_HALF_WIDTH;
  const halfHeight = PARCEL_HANDOFF_HALF_HEIGHT;
  graphics
    .fillStyle(0xfff3b0, 0.1)
    .fillRect(-halfWidth, -halfHeight, halfWidth * 2, halfHeight * 2);
  graphics.fillStyle(0xfff3b0, 0.9);
  for (const sideX of [-1, 1]) {
    for (const sideY of [-1, 1]) {
      const x = sideX * halfWidth;
      const y = sideY * halfHeight;
      graphics.fillRect(sideX < 0 ? x : x - 14, sideY < 0 ? y : y - 3, 14, 3);
      graphics.fillRect(sideX < 0 ? x : x - 3, sideY < 0 ? y : y - 14, 3, 14);
    }
  }
  // A floating doorstep, so customers read as people waiting above the street.
  const top = PLATFORM_OFFSET_Y;
  graphics.fillStyle(0x1a1230, 1).fillRect(-41, top - 3, 82, 16);
  graphics.fillStyle(0x7b5ba8, 1).fillRect(-38, top, 76, 5);
  graphics.fillStyle(0x553c80, 1).fillRect(-38, top + 5, 76, 5);
  graphics.fillStyle(0x1a1230, 1).fillRect(-26, top + 13, 52, 6);
  graphics.fillStyle(0x3a2a5c, 1).fillRect(-23, top + 13, 46, 3);
};

const drawBubble = (graphics: GameObjects.Graphics): void => {
  graphics.fillStyle(0x1a1230, 1).fillRect(-23, -20, 46, 40).fillRect(-26, -17, 52, 34);
  graphics.fillStyle(0xffffff, 1).fillRect(-20, -17, 40, 34).fillRect(-23, -14, 46, 28);
  graphics.fillStyle(0x1a1230, 1).fillTriangle(-8, 18, 8, 18, 0, 28);
  graphics.fillStyle(0xffffff, 1).fillTriangle(-5, 16, 5, 16, 0, 23);
};

/** One waiting customer with doorstep, handoff zone and wish bubble. */
class CustomerStop {
  private readonly bubble: GameObjects.Graphics;
  private readonly customer: GameObjects.Image;
  private readonly stop: GameObjects.Graphics;
  private readonly wish: GameObjects.Image;

  constructor(scene: Scene) {
    this.stop = scene.add.graphics().setDepth(DELIVERY_DEPTH - 2);
    drawStop(this.stop);
    this.customer = scene.add
      .image(0, 0, customerTextureKey(0))
      .setScale(CUSTOMER_SCALE)
      .setDepth(DELIVERY_DEPTH - 1);
    this.bubble = scene.add.graphics().setDepth(DELIVERY_DEPTH - 1);
    drawBubble(this.bubble);
    this.wish = scene.add.image(0, 0, 'mgd-parcel').setDepth(DELIVERY_DEPTH);
    this.hide();
  }

  show(variant: number, mood: StopMood, x: number, y: number, scaleY: number, beat: number): void {
    // Only a happy customer hops; the wish bubble breathes while someone still waits.
    const hop = mood === 'happy' ? Math.abs(Math.sin(beat * 2.4)) * 12 : 0;
    const float = Math.sin(beat) * 2;
    this.stop.setPosition(x, y).setScale(1, scaleY).setVisible(true);
    this.stop.setAlpha(mood === 'waiting' ? 1 : 0.55);
    this.customer
      .setTexture(customerTextureKey(variant))
      .setPosition(x, y + (CUSTOMER_OFFSET_Y - hop) * scaleY)
      .setAlpha(mood === 'sad' ? 0.6 : 1)
      .setVisible(true);
    const showsWish = mood !== 'sad';
    const bubbleY = y + (BUBBLE_OFFSET_Y + float) * scaleY;
    this.bubble.setPosition(x + 44, bubbleY).setVisible(showsWish);
    this.wish
      .setTexture(mood === 'happy' ? 'mgd-heart' : 'mgd-parcel')
      .setScale(mood === 'happy' ? 0.7 : 0.46)
      .setPosition(x + 44, bubbleY)
      .setVisible(showsWish);
  }

  hide(): void {
    this.stop.setVisible(false);
    this.customer.setVisible(false);
    this.bubble.setVisible(false);
    this.wish.setVisible(false);
  }

  destroy(): void {
    this.stop.destroy();
    this.customer.destroy();
    this.bubble.destroy();
    this.wish.destroy();
  }
}

/** Draws the planned route; the authoritative contact and rewards live in the run. */
export class FirstDeliveryPresentation {
  private readonly arrow: GameObjects.Graphics;
  private readonly cargo: GameObjects.Image;
  private readonly current: CustomerStop;
  private readonly departing: CustomerStop;
  private readonly edgeCue: GameObjects.Image;
  private readonly parcel: GameObjects.Image;
  private departed: {
    mood: StopMood;
    route: Readonly<ParcelDeliveryRoute>;
    variant: number;
  } | null = null;
  private route: Readonly<ParcelDeliveryRoute> | null = null;
  private variant = 0;

  constructor(scene: Scene) {
    this.departing = new CustomerStop(scene);
    this.current = new CustomerStop(scene);
    this.parcel = scene.add
      .image(0, 0, 'mgd-parcel')
      .setScale(PARCEL_SCALE)
      .setDepth(DELIVERY_DEPTH)
      .setVisible(false);
    // The parcel aboard hangs below the courier; behind her, so she stays the clearest shape.
    this.cargo = scene.add
      .image(0, 0, 'mgd-parcel')
      .setScale(PARCEL_SCALE * 0.72)
      .setDepth(-1)
      .setVisible(false);
    this.edgeCue = scene.add
      .image(0, 0, customerTextureKey(0))
      .setScale(0.5)
      .setDepth(DELIVERY_DEPTH)
      .setVisible(false);
    this.arrow = scene.add
      .graphics()
      .setDepth(DELIVERY_DEPTH + 1)
      .setVisible(false);
    this.arrow.fillStyle(0x1a1230, 1).fillTriangle(-15, -11, 15, -11, 0, 13);
    this.arrow.fillStyle(0xffd24a, 1).fillTriangle(-10, -8, 10, -8, 0, 8);
  }

  render(
    route: Readonly<ParcelDeliveryRoute>,
    delivery: Readonly<ParcelDeliveryRunState> | undefined,
    runDistance: number,
    playerScreenX: number,
    viewportWidth: number,
    projection: Readonly<PrototypeVerticalProjection>,
    courierScreenY?: number,
  ): void {
    this.followRoute(route, delivery, runDistance);
    const beat = runDistance / 55;
    const toScreenX = (distance: number): number => playerScreenX + distance - runDistance;
    const isVisible = (x: number): boolean =>
      x >= -OFFSCREEN_MARGIN && x <= viewportWidth + OFFSCREEN_MARGIN;

    const departed = this.departed;
    const departedX = departed ? toScreenX(departed.route.recipient.runDistance) : Number.NaN;
    if (departed && isVisible(departedX)) {
      this.departing.show(
        departed.variant,
        departed.mood,
        departedX,
        projectLogicalYToScreen(departed.route.recipient.y, projection),
        projection.scaleY,
        beat,
      );
    } else {
      this.departing.hide();
    }

    const carrying = delivery?.phase === 'carrying';
    const recipientX = toScreenX(route.recipient.runDistance);
    const recipientY = projectLogicalYToScreen(route.recipient.y, projection);
    if (carrying && isVisible(recipientX)) {
      this.current.show(this.variant, 'waiting', recipientX, recipientY, projection.scaleY, beat);
    } else {
      this.current.hide();
    }

    const parcelX = toScreenX(route.pickup.runDistance);
    const routeOpen = delivery?.routeId !== route.id;
    const parcelVisible = routeOpen && isVisible(parcelX);
    const parcelY = projectLogicalYToScreen(route.pickup.y, projection);
    const bob = Math.sin(beat) * 3;
    this.parcel.setVisible(parcelVisible).setPosition(parcelX, parcelY + bob);
    this.arrow.setVisible(parcelVisible).setPosition(parcelX, parcelY - 36 + bob * 2);

    this.cargo
      .setVisible(carrying && courierScreenY !== undefined)
      .setPosition(
        playerScreenX - 20 + Math.sin(beat * 0.7) * 2,
        (courierScreenY ?? 0) + 40 * projection.scaleY,
      )
      .setRotation(Math.sin(beat * 0.7) * 0.12);

    const distanceToDrop = route.recipient.runDistance - runDistance;
    const announcing =
      carrying &&
      recipientX > viewportWidth - PARCEL_HANDOFF_HALF_WIDTH &&
      distanceToDrop <= PROTOTYPE_DELIVERY_TUNING.dropCueLeadDistance;
    this.edgeCue
      .setVisible(announcing)
      .setTexture(customerTextureKey(this.variant))
      .setPosition(viewportWidth - EDGE_CUE_INSET + Math.sin(beat * 2) * 5, recipientY)
      .setAlpha(Math.sin(beat * 2) > -0.4 ? 1 : 0.45);
  }

  destroy(): void {
    this.arrow.destroy();
    this.cargo.destroy();
    this.current.destroy();
    this.departing.destroy();
    this.edgeCue.destroy();
    this.parcel.destroy();
  }

  /** Keeps the last customer on stage after the authority has already planned the next route. */
  private followRoute(
    route: Readonly<ParcelDeliveryRoute>,
    delivery: Readonly<ParcelDeliveryRunState> | undefined,
    runDistance: number,
  ): void {
    const previous = this.route;
    if (previous?.id === route.id) return;
    this.route = route;
    if (!previous || route.pickup.runDistance < previous.pickup.runDistance) {
      this.departed = null;
      this.variant = 0;
      return;
    }
    const mood = delivery?.phase === 'delivered' ? 'happy' : 'sad';
    this.departed =
      previous.recipient.runDistance > runDistance + PARCEL_HANDOFF_HALF_WIDTH * 2
        ? null
        : { mood, route: previous, variant: this.variant };
    this.variant += 1;
  }
}
