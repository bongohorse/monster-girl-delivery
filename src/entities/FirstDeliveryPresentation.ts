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
import { ART_UNIT, addArt, residentFrame } from './GameArt';

const DELIVERY_DEPTH = 20;
const CUSTOMER_SIZE = 0.72;
/** Top of the doorstep below the contact anchor. */
const DOORSTEP_OFFSET_Y = 42;
/** Feet of the drawn residents below the center of their sprite, in logical units. */
const RESIDENT_FEET = 49;
const BUBBLE_OFFSET = { x: 46, y: -50 } as const;
const OFFSCREEN_MARGIN = 90;
const EDGE_CUE_INSET = 44;
const CARGO_OFFSET = { x: -8, y: 42 } as const;

type StopMood = 'waiting' | 'happy' | 'sad';

/** One waiting customer with doorstep, handoff frame and wish bubble. */
class CustomerStop {
  private readonly bubble: GameObjects.Image;
  private readonly corners: ReadonlyArray<GameObjects.Image>;
  private readonly customer: GameObjects.Image;
  private readonly glow: GameObjects.Image;
  private readonly step: GameObjects.Image;
  private readonly wish: GameObjects.Image;

  constructor(scene: Scene) {
    this.glow = addArt(scene, 'glow', DELIVERY_DEPTH - 3).setTint(0xffd98a);
    this.corners = [0, 1, 2, 3].map((index) =>
      addArt(scene, 'zone-corner', DELIVERY_DEPTH - 2).setRotation((index * Math.PI) / 2),
    );
    this.step = addArt(scene, 'doorstep', DELIVERY_DEPTH - 2);
    this.customer = addArt(scene, residentFrame(0, 'wave'), DELIVERY_DEPTH - 1);
    this.bubble = addArt(scene, 'bubble', DELIVERY_DEPTH - 1);
    this.wish = addArt(scene, 'parcel', DELIVERY_DEPTH);
    this.hide();
  }

  show(variant: number, mood: StopMood, x: number, y: number, scaleY: number, beat: number): void {
    // Only a happy customer hops; the wish bubble breathes while someone still waits.
    const hop = mood === 'happy' ? Math.abs(Math.sin(beat * 2.4)) * 16 : 0;
    const float = Math.sin(beat) * 2.5;
    const stepY = y + (DOORSTEP_OFFSET_Y + float) * scaleY;
    const waiting = mood === 'waiting';
    // The frame is exactly as large as the authoritative handoff footprint.
    const breathe = 1 + Math.sin(beat * 2) * 1.5;
    this.corners.forEach((corner, index) => {
      const right = index === 1 || index === 2;
      const bottom = index >= 2;
      corner
        .setPosition(
          x + (right ? 1 : -1) * (PARCEL_HANDOFF_HALF_WIDTH - 4 + breathe),
          y + (bottom ? 1 : -1) * (PARCEL_HANDOFF_HALF_HEIGHT - 4 + breathe) * scaleY,
        )
        .setVisible(waiting);
    });
    this.glow
      .setPosition(x, y)
      .setScale(ART_UNIT * 1.5)
      .setAlpha(waiting ? 0.5 + Math.sin(beat * 2) * 0.1 : 0.25)
      .setVisible(true);
    this.step.setPosition(x, stepY + 14).setVisible(true);
    this.customer
      .setFrame(residentFrame(variant, mood === 'happy' ? 'happy' : waiting ? 'wave' : 'walk'))
      .setScale(ART_UNIT * CUSTOMER_SIZE)
      .setPosition(x, stepY + 3 - (RESIDENT_FEET * CUSTOMER_SIZE + hop) * scaleY)
      .setRotation(waiting ? Math.sin(beat * 1.6) * 0.05 : 0)
      .setAlpha(mood === 'sad' ? 0.65 : 1)
      .setVisible(true);
    const showsWish = mood !== 'sad';
    const bubbleY = y + (BUBBLE_OFFSET.y + float) * scaleY;
    this.bubble.setPosition(x + BUBBLE_OFFSET.x, bubbleY).setVisible(showsWish);
    this.wish
      .setFrame(mood === 'happy' ? 'heart' : 'parcel')
      .setScale(ART_UNIT * (mood === 'happy' ? 0.85 : 0.66))
      .setPosition(x + BUBBLE_OFFSET.x, bubbleY - 5)
      .setVisible(showsWish);
  }

  hide(): void {
    for (const image of this.all()) image.setVisible(false);
  }

  destroy(): void {
    for (const image of this.all()) image.destroy();
  }

  private all(): ReadonlyArray<GameObjects.Image> {
    return [this.bubble, ...this.corners, this.customer, this.glow, this.step, this.wish];
  }
}

/** Draws the planned route; the authoritative contact and rewards live in the run. */
export class FirstDeliveryPresentation {
  private readonly arrow: GameObjects.Image;
  private readonly cargo: GameObjects.Image;
  private readonly current: CustomerStop;
  private readonly departing: CustomerStop;
  private readonly edgeBubble: GameObjects.Image;
  private readonly edgeCue: GameObjects.Image;
  private readonly parcel: GameObjects.Image;
  private readonly parcelGlow: GameObjects.Image;
  private departed: {
    mood: StopMood;
    route: Readonly<ParcelDeliveryRoute>;
  } | null = null;
  private route: Readonly<ParcelDeliveryRoute> | null = null;

  constructor(scene: Scene) {
    const add = (frame: string, depth: number) => addArt(scene, frame, depth).setVisible(false);
    this.departing = new CustomerStop(scene);
    this.current = new CustomerStop(scene);
    this.parcelGlow = add('glow', DELIVERY_DEPTH - 1).setTint(0xffd24a);
    this.parcel = add('parcel', DELIVERY_DEPTH);
    // The parcel aboard hangs below the courier; behind her, so she stays the clearest shape.
    this.cargo = add('parcel', -1).setScale(ART_UNIT * 0.72);
    this.edgeBubble = add('bubble', DELIVERY_DEPTH).setRotation(-Math.PI / 2);
    this.edgeCue = add(residentFrame(0, 'wave'), DELIVERY_DEPTH + 1).setScale(ART_UNIT * 0.34);
    this.arrow = add('arrow-down', DELIVERY_DEPTH + 1);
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
        departed.route.customerIndex,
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
      this.current.show(
        route.customerIndex,
        'waiting',
        recipientX,
        recipientY,
        projection.scaleY,
        beat,
      );
    } else {
      this.current.hide();
    }

    const parcelX = toScreenX(route.pickup.runDistance);
    const routeOpen = delivery?.routeId !== route.id;
    const parcelVisible = routeOpen && isVisible(parcelX);
    const parcelY = projectLogicalYToScreen(route.pickup.y, projection);
    const bob = Math.sin(beat) * 4;
    this.parcel
      .setVisible(parcelVisible)
      .setPosition(parcelX, parcelY + bob)
      .setRotation(Math.sin(beat * 0.8) * 0.09);
    this.parcelGlow
      .setVisible(parcelVisible)
      .setPosition(parcelX, parcelY + bob)
      .setAlpha(0.65 + Math.sin(beat * 2) * 0.2);
    this.arrow.setVisible(parcelVisible).setPosition(parcelX, parcelY - 46 + bob * 1.8);

    this.cargo
      .setVisible(carrying && courierScreenY !== undefined)
      .setPosition(
        playerScreenX + CARGO_OFFSET.x + Math.sin(beat * 0.7) * 2,
        (courierScreenY ?? 0) + CARGO_OFFSET.y * projection.scaleY,
      )
      .setRotation(Math.sin(beat * 0.7) * 0.12);

    const distanceToDrop = route.recipient.runDistance - runDistance;
    const announcing =
      carrying &&
      recipientX > viewportWidth - PARCEL_HANDOFF_HALF_WIDTH &&
      distanceToDrop <= PROTOTYPE_DELIVERY_TUNING.dropCueLeadDistance;
    const cueX = viewportWidth - EDGE_CUE_INSET + Math.sin(beat * 2) * 5;
    this.edgeBubble.setVisible(announcing).setPosition(cueX, recipientY);
    this.edgeCue
      .setVisible(announcing)
      .setFrame(residentFrame(route.customerIndex, 'wave'))
      .setPosition(cueX - 4, recipientY);
  }

  destroy(): void {
    this.arrow.destroy();
    this.cargo.destroy();
    this.current.destroy();
    this.departing.destroy();
    this.edgeBubble.destroy();
    this.edgeCue.destroy();
    this.parcel.destroy();
    this.parcelGlow.destroy();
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
      return;
    }
    const mood = delivery?.phase === 'delivered' ? 'happy' : 'sad';
    this.departed =
      previous.recipient.runDistance > runDistance + PARCEL_HANDOFF_HALF_WIDTH * 2
        ? null
        : { mood, route: previous };
  }
}
