/** Pinch, L-shape, and finger-extension recognition. */

import {
  FINGER_CURL_RATIO,
  FINGER_EXTEND_RATIO,
  L_ANGLE_MAX,
  L_ANGLE_MIN,
  PINCH_OFF,
  PINCH_ON,
} from "./config";

export type Point = [number, number];
export type LandmarkMap = Record<number, Point>;
export type HandLabel = "Left" | "Right";

export interface TrackedHand {
  label: HandLabel;
  landmarks: LandmarkMap;
  score: number;
  age?: number;
  lostFor: number;
  visible: boolean;
}

export interface HandGestures {
  label: HandLabel;
  pinch: boolean;
  pinchStrength: number;
  lShape: boolean;
  lCorner: Point | null;
  indexTip: Point | null;
  pinchPoint: Point | null;
  pinchJustOn: boolean;
  pinchJustOff: boolean;
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function angleDeg(u: Point, v: Point): number {
  const du = Math.hypot(u[0], u[1]);
  const dv = Math.hypot(v[0], v[1]);
  if (du < 1e-6 || dv < 1e-6) return 0.0;
  const cos = Math.max(-1.0, Math.min(1.0, (u[0] * v[0] + u[1] * v[1]) / (du * dv)));
  return (Math.acos(cos) * 180) / Math.PI;
}

export function handScale(hand: TrackedHand): number {
  const lm = hand.landmarks;
  return Math.max(dist(lm[0], lm[9]), 1e-4);
}

export function isFingerExtended(
  hand: TrackedHand,
  tip: number,
  pip: number,
  mcp: number
): boolean {
  const lm = hand.landmarks;
  return dist(lm[tip], lm[mcp]) > dist(lm[pip], lm[mcp]) * FINGER_EXTEND_RATIO;
}

export function isFingerCurled(
  hand: TrackedHand,
  tip: number,
  pip: number,
  mcp: number
): boolean {
  const lm = hand.landmarks;
  return (
    dist(lm[tip], lm[mcp]) <
    dist(lm[pip], lm[mcp]) * FINGER_CURL_RATIO + dist(lm[pip], lm[mcp]) * 0.35
  );
}

export class GestureEngine {
  private _pinch: Partial<Record<HandLabel, boolean>> = {};

  reset(): void {
    this._pinch = {};
  }

  evaluate(hands: Partial<Record<HandLabel, TrackedHand>>): Partial<Record<HandLabel, HandGestures>> {
    const out: Partial<Record<HandLabel, HandGestures>> = {};
    for (const label of ["Left", "Right"] as const) {
      const hand = hands[label];
      if (hand) {
        out[label] = this._one(hand);
      }
    }
    return out;
  }

  private _one(hand: TrackedHand): HandGestures {
    const lm = hand.landmarks;
    const scale = handScale(hand);
    const thumbTip = lm[4];
    const indexTip = lm[8];
    const pinchD = dist(thumbTip, indexTip);
    const ratio = pinchD / scale;
    const prev = this._pinch[hand.label] ?? false;
    const pinching = prev ? ratio < PINCH_OFF : ratio < PINCH_ON;
    this._pinch[hand.label] = pinching;

    const strength = Math.max(0.0, Math.min(1.0, 1.0 - ratio / PINCH_OFF));
    const pinchPoint: Point = [
      (thumbTip[0] + indexTip[0]) * 0.5,
      (thumbTip[1] + indexTip[1]) * 0.5,
    ];

    const indexExt = isFingerExtended(hand, 8, 6, 5);
    const thumbExt = dist(lm[4], lm[0]) > dist(lm[2], lm[0]) * 1.05;
    const middleCurl = !isFingerExtended(hand, 12, 10, 9);
    const ringCurl = !isFingerExtended(hand, 16, 14, 13);

    const vIndex: Point = [lm[8][0] - lm[5][0], lm[8][1] - lm[5][1]];
    const vThumb: Point = [lm[4][0] - lm[2][0], lm[4][1] - lm[2][1]];
    const ang = angleDeg(vIndex, vThumb);
    const lShape =
      indexExt &&
      thumbExt &&
      middleCurl &&
      ringCurl &&
      ang >= L_ANGLE_MIN &&
      ang <= L_ANGLE_MAX &&
      !pinching;

    const corner: Point = [
      (lm[2][0] + lm[5][0]) * 0.5,
      (lm[2][1] + lm[5][1]) * 0.5,
    ];

    return {
      label: hand.label,
      pinch: pinching,
      pinchStrength: strength,
      lShape,
      lCorner: corner,
      indexTip,
      pinchPoint,
      pinchJustOn: pinching && !prev,
      pinchJustOff: !pinching && prev,
    };
  }
}

export function bothPinching(
  gestures: Partial<Record<HandLabel, HandGestures>>
): boolean {
  const left = gestures.Left;
  const right = gestures.Right;
  return Boolean(left && right && left.pinch && right.pinch);
}

export function bothLShape(
  gestures: Partial<Record<HandLabel, HandGestures>>
): boolean {
  const left = gestures.Left;
  const right = gestures.Right;
  return Boolean(left && right && left.lShape && right.lShape);
}
