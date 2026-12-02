/** Crop the clean camera frame using a locked display rectangle. */

import { ViewMap } from "./camera";
import { Rect } from "./capture";

export function cropClean(
  frameCanvas: HTMLCanvasElement,
  rect: Rect,
  view: ViewMap
): HTMLCanvasElement | null {
  const [x, y, w, h] = rect;
  const [x0, y0] = view.displayToCamera(x, y);
  const [x1, y1] = view.displayToCamera(x + w, y + h);

  let xa = Math.min(x0, x1);
  let xb = Math.max(x0, x1);
  let ya = Math.min(y0, y1);
  let yb = Math.max(y0, y1);

  xa = Math.max(0, Math.min(view.camW - 2, Math.trunc(xa)));
  ya = Math.max(0, Math.min(view.camH - 2, Math.trunc(ya)));
  xb = Math.max(xa + 2, Math.min(view.camW, Math.trunc(xb)));
  yb = Math.max(ya + 2, Math.min(view.camH, Math.trunc(yb)));

  const cw = xb - xa;
  const ch = yb - ya;
  if (cw <= 0 || ch <= 0) return null;

  const out = document.createElement("canvas");
  out.width = cw;
  out.height = ch;
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(frameCanvas, xa, ya, cw, ch, 0, 0, cw, ch);
  return out;
}
