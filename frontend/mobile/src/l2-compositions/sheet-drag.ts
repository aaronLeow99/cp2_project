// When a dragged sheet closes. Runs in the gesture (a worklet) and in tests/mobile/sheet.test.mjs.

/** Dragged further than this share of its height, or faster than this (dp/s), a sheet closes. */
const CLOSE_SHARE = 0.4;
const CLOSE_SPEED = 800;

export function dragCloses(distance: number, speed: number, height: number): boolean {
  "worklet";
  return distance > height * CLOSE_SHARE || speed > CLOSE_SPEED;
}

/** The owner of the sheet decides. One that is still wanted after a drag asked to close goes back up. */
export function goesBackUp(asked: number, visible: boolean): boolean {
  return asked > 0 && visible;
}
