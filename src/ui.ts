/** Child-friendly Canvas 2D drawing helpers, buttons, HUD, and overlays. */

import { ViewMap } from "./camera";
import { INK, LAVENDER, MINT, NAVY, PEACH, PINK, SKY, SUN, WHITE } from "./config";
import { HandGestures, HandLabel, TrackedHand } from "./gestures";
import { Puzzle } from "./puzzle";

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GButton {
  id: string;
  label: string;
  rect: RectBox;
  color: string;
  hold: number;
  hover: boolean;
}

export type FontKind = "huge" | "title" | "h" | "body" | "small";

const FONT_CSS: Record<FontKind, string> = {
  huge: '700 72px "Segoe UI", "Nunito", system-ui, sans-serif',
  title: '700 54px "Segoe UI", "Nunito", system-ui, sans-serif',
  h: '700 36px "Segoe UI", "Nunito", system-ui, sans-serif',
  body: '700 26px "Segoe UI", "Nunito", system-ui, sans-serif',
  small: '700 20px "Segoe UI", "Nunito", system-ui, sans-serif',
};

export function roundRect(
  ctx: CanvasRenderingContext2D,
  rect: RectBox,
  color: string,
  radius = 22,
  lineWidth = 0,
  alpha?: number
): void {
  ctx.save();
  if (alpha !== undefined) {
    ctx.globalAlpha = alpha;
  }
  const r = Math.min(radius, rect.w / 2, rect.h / 2);
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.w, rect.h, r);
  if (lineWidth > 0) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
}

export function shadowRect(
  ctx: CanvasRenderingContext2D,
  rect: RectBox,
  radius = 22
): void {
  roundRect(
    ctx,
    { x: rect.x + 4, y: rect.y + 6, w: rect.w, h: rect.h },
    "#000000",
    radius,
    0,
    40 / 255
  );
}

export function drawText(
  ctx: CanvasRenderingContext2D,
  kind: FontKind,
  msg: string,
  pos: [number, number],
  color: string = INK,
  center = false
): void {
  ctx.save();
  ctx.font = FONT_CSS[kind];
  ctx.fillStyle = color;
  ctx.textAlign = center ? "center" : "left";
  ctx.textBaseline = center ? "middle" : "top";
  ctx.fillText(msg, pos[0], pos[1]);
  ctx.restore();
}

export function hitButton(
  buttons: GButton[],
  x: number,
  y: number,
  pad = 0
): GButton | null {
  for (const b of buttons) {
    if (
      x >= b.rect.x - pad &&
      x <= b.rect.x + b.rect.w + pad &&
      y >= b.rect.y - pad &&
      y <= b.rect.y + b.rect.h + pad
    ) {
      return b;
    }
  }
  return null;
}

export function drawButton(ctx: CanvasRenderingContext2D, button: GButton): void {
  shadowRect(ctx, button.rect);
  roundRect(ctx, button.rect, button.color, 28);
  const inner: RectBox = {
    x: button.rect.x + 4,
    y: button.rect.y + 4,
    w: button.rect.w - 8,
    h: button.rect.h - 8,
  };
  roundRect(ctx, inner, WHITE, 24, 3);
  if (button.hover) {
    roundRect(ctx, button.rect, SUN, 28, 6);
  }
  drawText(
    ctx,
    "body",
    button.label,
    [button.rect.x + button.rect.w / 2, button.rect.y + button.rect.h / 2],
    INK,
    true
  );

  if (button.hold > 0) {
    const frac = Math.min(1.0, button.hold);
    const pad = 5;
    const rx = button.rect.w / 2 + pad;
    const ry = button.rect.h / 2 + pad;
    const cx = button.rect.x + button.rect.w / 2;
    const cy = button.rect.y + button.rect.h / 2;

    ctx.save();
    ctx.strokeStyle = PEACH;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

export function drawHandCursors(
  ctx: CanvasRenderingContext2D,
  view: ViewMap,
  gestures: Partial<Record<HandLabel, HandGestures>>
): void {
  const colors: Record<HandLabel, string> = { Left: PINK, Right: SKY };
  for (const label of ["Left", "Right"] as const) {
    const g = gestures[label];
    if (!g) continue;
    const color = colors[label] ?? WHITE;

    if (g.indexTip) {
      const [x, y] = view.normToDisplay(g.indexTip[0], g.indexTip[1]);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = WHITE;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (g.pinchPoint) {
      const [x, y] = view.normToDisplay(g.pinchPoint[0], g.pinchPoint[1]);
      const radius = g.pinch ? 22 : 14;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = g.pinch ? 5 : 3;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();

      if (g.pinch) {
        ctx.fillStyle = WHITE;
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

const HAND_PAIRS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];

export function drawLandmarks(
  ctx: CanvasRenderingContext2D,
  view: ViewMap,
  hands: Partial<Record<HandLabel, TrackedHand>>,
  alpha = 1
): void {
  for (const label of ["Left", "Right"] as const) {
    const hand = hands[label];
    if (!hand || !hand.visible) continue;
    const pts: Record<number, [number, number]> = {};
    for (const key of Object.keys(hand.landmarks)) {
      const idx = Number(key);
      const [nx, ny] = hand.landmarks[idx];
      pts[idx] = view.normToDisplay(nx, ny);
    }
    const color = hand.label === "Left" ? PINK : SKY;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Outer dark outline so hand bones stay crisp on bright backgrounds
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 6;
    for (const [a, b] of HAND_PAIRS) {
      if (pts[a] && pts[b]) {
        ctx.beginPath();
        ctx.moveTo(pts[a][0], pts[a][1]);
        ctx.lineTo(pts[b][0], pts[b][1]);
        ctx.stroke();
      }
    }

    // Inner bright color bone lines
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    for (const [a, b] of HAND_PAIRS) {
      if (pts[a] && pts[b]) {
        ctx.beginPath();
        ctx.moveTo(pts[a][0], pts[a][1]);
        ctx.lineTo(pts[b][0], pts[b][1]);
        ctx.stroke();
      }
    }

    // Joint dots + slightly larger thumb/index tip dots
    for (const key of Object.keys(pts)) {
      const idx = Number(key);
      const p = pts[idx];
      const isTip = idx === 4 || idx === 8;
      ctx.fillStyle = NAVY;
      ctx.beginPath();
      ctx.arc(p[0], p[1], isTip ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isTip ? color : WHITE;
      ctx.beginPath();
      ctx.arc(p[0], p[1], isTip ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function dimOutside(
  ctx: CanvasRenderingContext2D,
  dispW: number,
  dispH: number,
  rect: RectBox,
  alpha = 140 / 255
): void {
  ctx.save();
  ctx.fillStyle = `rgba(20, 24, 48, ${alpha})`;
  ctx.beginPath();
  ctx.rect(0, 0, dispW, dispH);
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.fill("evenodd");
  ctx.restore();
}

export function drawViewfinder(
  ctx: CanvasRenderingContext2D,
  dispW: number,
  dispH: number,
  rect: RectBox,
  pulse = 0
): void {
  dimOutside(ctx, dispW, dispH, rect);

  const delta = Math.trunc(20 * Math.sin(pulse));
  const r = Math.max(0, Math.min(255, 152 + delta));
  const g = Math.max(0, Math.min(255, 216 + delta));
  const b = Math.max(0, Math.min(255, 170 + delta));
  roundRect(ctx, rect, `rgb(${r}, ${g}, ${b})`, 16, 8);

  const right = rect.x + rect.w;
  const bottom = rect.y + rect.h;
  const corners: [number, number, number, number][] = [
    [rect.x, rect.y, 1, 1],
    [right, rect.y, -1, 1],
    [rect.x, bottom, 1, -1],
    [right, bottom, -1, -1],
  ];

  ctx.save();
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + dx * 36, cy);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy + dy * 36);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawStatusPills(
  ctx: CanvasRenderingContext2D,
  dispW: number,
  leftOk: boolean,
  rightOk: boolean,
  y = 24,
  compact = false
): void {
  const maxTotal = Math.min(500, dispW - 360);
  const pillW = Math.min(236, Math.max(120, Math.trunc((Math.max(260, maxTotal) - 24) / 2)));
  const pillH = compact ? 38 : 46;
  const gap = compact ? 18 : 24;
  const startX = Math.trunc(dispW / 2 - pillW - gap / 2);
  const pills: [string, boolean, string, number][] = [
    ["Left hand", leftOk, PINK, startX],
    ["Right hand", rightOk, SKY, startX + pillW + gap],
  ];
  for (const [label, ok, color, x] of pills) {
    const rect: RectBox = { x, y, w: pillW, h: pillH };
    roundRect(ctx, rect, ok ? color : "#B4B4BE", pillH / 2);
    const mark = ok ? "✓" : "○";
    drawText(
      ctx,
      "small",
      `${mark}  ${label}`,
      [rect.x + rect.w / 2, rect.y + rect.h / 2],
      ok ? INK : WHITE,
      true
    );
  }
}

export function drawProgress(
  ctx: CanvasRenderingContext2D,
  placed: number,
  total: number,
  x: number,
  y: number,
  w: number
): void {
  roundRect(ctx, { x, y, w, h: 22 }, WHITE, 12);
  const frac = total === 0 ? 0 : placed / total;
  const fillW = Math.max(8, Math.trunc((w - 6) * frac));
  roundRect(ctx, { x: x + 3, y: y + 3, w: fillW, h: 16 }, MINT, 10);
}

export function drawPuzzle(
  ctx: CanvasRenderingContext2D,
  puzzle: Puzzle,
  showReference: boolean,
  t: number
): void {
  const board: RectBox = {
    x: puzzle.boardX,
    y: puzzle.boardY,
    w: puzzle.boardW,
    h: puzzle.boardH,
  };
  shadowRect(ctx, board, 18);
  roundRect(ctx, board, WHITE, 18);

  if (showReference) {
    ctx.save();
    ctx.globalAlpha = 70 / 255;
    ctx.drawImage(puzzle.source, board.x, board.y);
    ctx.restore();
  }

  ctx.save();
  ctx.strokeStyle = LAVENDER;
  ctx.lineWidth = 2;
  for (let r = 0; r < puzzle.rows; r++) {
    for (let c = 0; c < puzzle.cols; c++) {
      ctx.strokeRect(
        puzzle.boardX + c * puzzle.pieceW,
        puzzle.boardY + r * puzzle.pieceH,
        puzzle.pieceW,
        puzzle.pieceH
      );
    }
  }
  ctx.restore();

  for (const piece of puzzle.pieces) {
    const shakeX = piece.shake > 0 ? Math.sin(t * 40) * 8 : 0;
    const dx = Math.trunc(piece.x + shakeX);
    const dy = Math.trunc(piece.y);
    ctx.drawImage(piece.image, dx, dy);

    const border = piece.locked
      ? MINT
      : piece.hover || piece.grabbedBy
        ? SUN
        : WHITE;
    const width = piece.hover || piece.grabbedBy ? 5 : piece.locked ? 4 : 2;
    roundRect(ctx, { x: dx, y: dy, w: piece.w, h: piece.h }, border, 6, width);

    if (piece.hoverHold > 0 && !piece.locked && !piece.grabbedBy) {
      const cx = dx + piece.w / 2;
      const cy = dy + piece.h / 2;
      const r = Math.max(10, Math.min(24, Math.min(piece.w, piece.h) * 0.32));
      ctx.save();
      ctx.fillStyle = "rgba(42, 54, 92, 0.55)";
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = PEACH;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        r,
        -Math.PI / 2,
        -Math.PI / 2 + Math.min(1, piece.hoverHold) * Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }
  }
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.trunc(seconds));
  const mm = String(Math.trunc(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}
