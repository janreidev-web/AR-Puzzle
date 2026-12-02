/** Virtual viewfinder, dual-pinch activation, and snap countdown. */

import { ViewMap } from "./camera";
import {
  ACTIVATION_HOLD_S,
  COUNTDOWN_S,
  EMA_ALPHA,
  FLASH_S,
  MIN_FRAME_FRAC,
  MIN_FRAME_PX,
  SNAP_HOLD_S,
} from "./config";
import { HandGestures, HandLabel, bothLShape, bothPinching } from "./gestures";

export type Rect = [number, number, number, number]; // x, y, w, h in display pixels

export type CapturePhase =
  | "idle"
  | "activating"
  | "adjusting"
  | "countdown"
  | "flash"
  | "preview";

export interface CaptureState {
  phase: CapturePhase;
  hold: number;
  countdown: number;
  flash: number;
  rect: Rect | null;
  lockedRect: Rect | null;
}

export function clampRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  vw: number,
  vh: number
): Rect {
  let [xa, xb] = x1 <= x2 ? [x1, x2] : [x2, x1];
  let [ya, yb] = y1 <= y2 ? [y1, y2] : [y2, y1];
  const minW = Math.min(vw, Math.max(MIN_FRAME_PX, Math.trunc(vw * MIN_FRAME_FRAC)));
  const minH = Math.min(vh, Math.max(MIN_FRAME_PX, Math.trunc(vh * MIN_FRAME_FRAC * 0.75)));

  if (xb - xa < minW) {
    const mid = (xa + xb) * 0.5;
    xa = mid - minW / 2;
    xb = mid + minW / 2;
  }
  if (yb - ya < minH) {
    const mid = (ya + yb) * 0.5;
    ya = mid - minH / 2;
    yb = mid + minH / 2;
  }

  xa = Math.max(0, Math.min(vw - minW, xa));
  ya = Math.max(0, Math.min(vh - minH, ya));
  xb = Math.max(xa + minW, Math.min(vw, xb));
  yb = Math.max(ya + minH, Math.min(vh, yb));
  return [Math.trunc(xa), Math.trunc(ya), Math.trunc(xb - xa), Math.trunc(yb - ya)];
}

function emaRect(prev: Rect | null, cur: Rect, alpha: number): Rect {
  if (!prev) return cur;
  return [
    Math.trunc(prev[0] + (cur[0] - prev[0]) * alpha),
    Math.trunc(prev[1] + (cur[1] - prev[1]) * alpha),
    Math.trunc(prev[2] + (cur[2] - prev[2]) * alpha),
    Math.trunc(prev[3] + (cur[3] - prev[3]) * alpha),
  ];
}

export class CaptureController {
  state: CaptureState = {
    phase: "idle",
    hold: 0,
    countdown: 0,
    flash: 0,
    rect: null,
    lockedRect: null,
  };

  reset(): void {
    this.state = {
      phase: "idle",
      hold: 0,
      countdown: 0,
      flash: 0,
      rect: null,
      lockedRect: null,
    };
  }

  update(
    gestures: Partial<Record<HandLabel, HandGestures>>,
    view: ViewMap,
    dt: number,
    bothVisible: boolean
  ): CaptureState {
    const st = this.state;
    if (st.phase === "preview") return st;

    if (st.phase === "flash") {
      st.flash -= dt;
      if (st.flash <= 0) {
        st.phase = "preview";
      }
      return st;
    }

    if (st.phase === "countdown") {
      st.countdown -= dt;
      if (st.countdown <= 0) {
        st.phase = "flash";
        st.flash = FLASH_S;
      }
      return st;
    }

    if (!bothVisible) {
      if (st.phase === "activating") {
        st.phase = "idle";
        st.hold = 0.0;
      }
      return st;
    }

    if (st.phase === "idle" || st.phase === "activating") {
      if (bothPinching(gestures)) {
        st.phase = "activating";
        st.hold += dt;
        if (st.hold >= ACTIVATION_HOLD_S) {
          st.phase = "adjusting";
          st.hold = 0.0;
        }
      } else {
        st.phase = "idle";
        st.hold = 0.0;
      }
      return st;
    }

    if (st.phase === "adjusting") {
      const left = gestures.Left;
      const right = gestures.Right;
      if (
        bothLShape(gestures) ||
        (left && right && left.lCorner && right.lCorner && !bothPinching(gestures))
      ) {
        const c1 = left?.lCorner ?? null;
        const c2 = right?.lCorner ?? null;
        if (c1 && c2) {
          const [dx1, dy1] = view.normToDisplay(c1[0], c1[1]);
          const [dx2, dy2] = view.normToDisplay(c2[0], c2[1]);
          const raw = clampRect(dx1, dy1, dx2, dy2, view.dispW, view.dispH);
          st.rect = emaRect(st.rect, raw, EMA_ALPHA);
          st.hold = 0.0;
        }
      } else if (bothPinching(gestures) && st.rect !== null) {
        st.hold += dt;
        if (st.hold >= SNAP_HOLD_S) {
          st.lockedRect = st.rect;
          st.phase = "countdown";
          st.countdown = COUNTDOWN_S;
          st.hold = 0.0;
        }
      } else {
        st.hold = Math.max(0.0, st.hold - dt * 2);
      }
    }

    return st;
  }

  beginCountdownLock(): Rect | null {
    return this.state.lockedRect ?? this.state.rect;
  }
}
