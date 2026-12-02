/** Slice a photo into a shuffled free-assembly puzzle. */

import { DIFFICULTIES, Difficulty } from "./config";

export interface Piece {
  index: number;
  row: number;
  col: number;
  image: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
  slotX: number;
  slotY: number;
  grabbedBy: string | null;
  locked: boolean;
  hover: boolean;
  hoverHold: number;
  shake: number;
  grabDx: number;
  grabDy: number;
}

export interface Puzzle {
  rows: number;
  cols: number;
  source: HTMLCanvasElement;
  pieces: Piece[];
  boardX: number;
  boardY: number;
  boardW: number;
  boardH: number;
  pieceW: number;
  pieceH: number;
  placed: number;
  incorrect: number;
  firstTries: number;
  attemptsOnPiece: Record<number, number>;
}

export function puzzleTotal(p: Puzzle): number {
  return p.rows * p.cols;
}

export function puzzleComplete(p: Puzzle): boolean {
  return p.placed >= puzzleTotal(p);
}

function fitRect(imgW: number, imgH: number, maxW: number, maxH: number): [number, number] {
  const scale = Math.min(maxW / imgW, maxH / imgH);
  return [Math.max(8, Math.trunc(imgW * scale)), Math.max(8, Math.trunc(imgH * scale))];
}

function shuffleArray<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

export function createPuzzle(
  imageCanvas: HTMLCanvasElement,
  difficulty: Difficulty,
  screenW: number,
  screenH: number
): Puzzle {
  const [rows, cols] = DIFFICULTIES[difficulty] ?? [4, 4];
  const imgW = imageCanvas.width;
  const imgH = imageCanvas.height;

  const marginX = Math.trunc(screenW * 0.08);
  const marginTop = Math.max(132, Math.trunc(screenH * 0.19));
  const marginBottom = Math.trunc(screenH * 0.27);
  const maxW = Math.max(cols * 24, screenW - marginX * 2);
  const maxH = Math.max(rows * 24, screenH - marginTop - marginBottom);

  let [boardW, boardH] = fitRect(imgW, imgH, maxW, maxH);
  boardW = boardW - (boardW % cols);
  boardH = boardH - (boardH % rows);
  boardW = Math.max(boardW, cols * 24);
  boardH = Math.max(boardH, rows * 24);

  const boardX = Math.trunc((screenW - boardW) / 2);
  const boardY = marginTop + Math.trunc((maxH - boardH) / 2);

  const source = document.createElement("canvas");
  source.width = boardW;
  source.height = boardH;
  const sCtx = source.getContext("2d");
  if (sCtx) {
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = "high";
    sCtx.drawImage(imageCanvas, 0, 0, boardW, boardH);
  }

  const pw = Math.trunc(boardW / cols);
  const ph = Math.trunc(boardH / rows);

  const indices = Array.from({ length: rows * cols }, (_, i) => i);
  shuffleArray(indices);
  if (indices.every((v, i) => v === i) && indices.length > 1) {
    [indices[0], indices[1]] = [indices[1], indices[0]];
  }

  const trayTop = boardY + boardH + Math.trunc(screenH * 0.04);
  const trayH = Math.max(40, screenH - trayTop - 20);
  const trayPad = 12;
  const slotsW = Math.max(120, screenW - 80);

  const pieces: Piece[] = [];
  for (let srcIndex = 0; srcIndex < rows * cols; srcIndex++) {
    const r = Math.trunc(srcIndex / cols);
    const c = srcIndex % cols;
    const y0 = r * ph;
    const y1 = r < rows - 1 ? (r + 1) * ph : boardH;
    const x0 = c * pw;
    const x1 = c < cols - 1 ? (c + 1) * pw : boardW;
    const tw = x1 - x0;
    const th = y1 - y0;

    const tile = document.createElement("canvas");
    tile.width = tw;
    tile.height = th;
    const tCtx = tile.getContext("2d");
    if (tCtx) {
      tCtx.drawImage(source, x0, y0, tw, th, 0, 0, tw, th);
    }

    const place = indices[srcIndex];
    const colI = place % cols;
    const rowI = Math.trunc(place / cols);
    let tx = 40 + colI * (slotsW / cols) + 8;
    let ty =
      trayTop +
      (rowI % Math.max(1, Math.trunc(rows / 2) + 1)) * Math.min(th + 8, trayH * 0.45);
    ty = Math.min(ty, screenH - th - trayPad);
    tx = Math.min(Math.max(20, tx), screenW - tw - 20);

    const jitterX = Math.floor(Math.random() * 13) - 6;
    const jitterY = Math.floor(Math.random() * 13) - 6;

    pieces.push({
      index: srcIndex,
      row: r,
      col: c,
      image: tile,
      x: tx + jitterX,
      y: ty + jitterY,
      w: tw,
      h: th,
      slotX: boardX + c * pw,
      slotY: boardY + r * ph,
      grabbedBy: null,
      locked: false,
      hover: false,
      hoverHold: 0,
      shake: 0,
      grabDx: 0,
      grabDy: 0,
    });
  }

  shuffleArray(pieces);
  return {
    rows,
    cols,
    source,
    pieces,
    boardX,
    boardY,
    boardW,
    boardH,
    pieceW: pw,
    pieceH: ph,
    placed: 0,
    incorrect: 0,
    firstTries: 0,
    attemptsOnPiece: {},
  };
}
