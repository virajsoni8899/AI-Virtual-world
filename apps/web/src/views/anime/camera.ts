/** 2.5D camera maths: a fixed pitch, four diagonal views, orthographic framing in metres. */

export const YAWS_DEG = [45, 135, 225, 315] as const;
export const PITCH_DEG = 35;
export const MIN_VIEW_M = 25;
export const MAX_VIEW_M = 140;
export const DEFAULT_VIEW_M = 90;

const rad = (d: number) => (d * Math.PI) / 180;

/** Camera position relative to the point it looks at, for view `yawIndex` (wraps every 4). */
export function isoOffset(yawIndex: number, distance = 200): [number, number, number] {
  const yaw = rad(YAWS_DEG[((yawIndex % 4) + 4) % 4]);
  const pitch = rad(PITCH_DEG);
  const flat = Math.cos(pitch) * distance;
  return [Math.sin(yaw) * flat, Math.sin(pitch) * distance, Math.cos(yaw) * flat];
}

/** Orthographic frustum (in metres) that shows `viewWidthM` across a canvas of this aspect. */
export function frustumFor(viewWidthM: number, aspect: number) {
  const halfW = viewWidthM / 2;
  const halfH = halfW / Math.max(aspect, 1e-3);
  return { left: -halfW, right: halfW, top: halfH, bottom: -halfH };
}

export function clampViewWidth(w: number): number {
  return Math.min(MAX_VIEW_M, Math.max(MIN_VIEW_M, w));
}
