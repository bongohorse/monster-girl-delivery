import type { GameObjects } from 'phaser';

/** Far beside the picture, wherever the camera shakes to. */
const NOWHERE = -10_000;

/**
 * Hides a 3D picture, but not before it was drawn once, so call it in every frame. Phaser compiles
 * a shader for each world when it first draws it, which holds the game up for several frames. This
 * way that happens beside the title and not in the middle of a run.
 */
export const hideWorld = (world: GameObjects.World3D): void => {
  const isDrawn = world.drawCalls !== 0;
  if (!isDrawn) world.setPosition(NOWHERE, NOWHERE);
  world.setVisible(!isDrawn);
};
