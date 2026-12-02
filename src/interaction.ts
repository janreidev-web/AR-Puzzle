/** Hover, grab, drag, drop, auto-snap, and two-hand ownership. */

import { ViewMap } from "./camera";
import { SNAP_FRAC } from "./config";
import { HandGestures, HandLabel, Point } from "./gestures";
import { Piece, Puzzle } from "./puzzle";

function contains(piece: Piece, x: number, y: number, pad = 0): boolean {
  return (
    x >= piece.x - pad &&
    x <= piece.x + piece.w + pad &&
    y >= piece.y - pad &&
    y <= piece.y + piece.h + pad
  );
}

function normToDisp(view: ViewMap, pt: Point | null): Point | null {
  if (!pt) return null;
  return view.normToDisplay(pt[0], pt[1]);
}

export class PuzzleInteraction {
  private owned: Partial<Record<string, number>> = {};

  reset(): void {
    this.owned = {};
  }

  update(
    puzzle: Puzzle,
    gestures: Partial<Record<HandLabel, HandGestures>>,
    view: ViewMap,
    autoSnap: boolean,
    dt: number
  ): Record<string, string> {
    const events: Record<string, string> = {};

    for (const piece of puzzle.pieces) {
      piece.hover = false;
      if (piece.shake > 0) {
        piece.shake = Math.max(0.0, piece.shake - dt);
      }
    }

    // Hover using index tips (non-grabbing).
    for (const label of ["Left", "Right"] as const) {
      const g = gestures[label];
      if (!g || g.pinch) continue;
      const tip = normToDisp(view, g.indexTip);
      if (!tip) continue;
      for (let i = puzzle.pieces.length - 1; i >= 0; i--) {
        const piece = puzzle.pieces[i];
        if (piece.locked || piece.grabbedBy) continue;
        if (contains(piece, tip[0], tip[1], 10)) {
          piece.hover = true;
          break;
        }
      }
    }

    for (const label of ["Left", "Right"] as const) {
      const g = gestures[label];
      if (!g) continue;
      const pinchPt = normToDisp(view, g.pinchPoint ?? g.indexTip);
      const ownedIdx = this.owned[label];

      if (g.pinchJustOn && pinchPt && ownedIdx === undefined) {
        const target = this.pick(puzzle, pinchPt, label);
        if (target) {
          target.grabbedBy = label;
          target.grabDx = pinchPt[0] - target.x;
          target.grabDy = pinchPt[1] - target.y;
          this.owned[label] = target.index;
          events[`grab_${label}`] = "grab";
          this.bringToFront(puzzle, target);
        }
      }

      if (g.pinch && this.owned[label] !== undefined && pinchPt) {
        const piece = this.byIndex(puzzle, this.owned[label]!);
        if (piece && !piece.locked) {
          piece.x = pinchPt[0] - piece.grabDx;
          piece.y = pinchPt[1] - piece.grabDy;
        }
      }

      if (g.pinchJustOff && this.owned[label] !== undefined) {
        const idx = this.owned[label]!;
        delete this.owned[label];
        const piece = this.byIndex(puzzle, idx);
        if (!piece) continue;
        piece.grabbedBy = null;
        Object.assign(events, this.drop(puzzle, piece, autoSnap));
      }
    }

    return events;
  }

  /** Optional direct mouse/touch pointer support so users can also drag pieces if needed. */
  handlePointerDown(puzzle: Puzzle, x: number, y: number): boolean {
    if (this.owned.Pointer !== undefined) return false;
    const target = this.pick(puzzle, [x, y], "Pointer");
    if (!target) return false;
    target.grabbedBy = "Pointer";
    target.grabDx = x - target.x;
    target.grabDy = y - target.y;
    this.owned.Pointer = target.index;
    this.bringToFront(puzzle, target);
    return true;
  }

  handlePointerMove(puzzle: Puzzle, x: number, y: number): void {
    const idx = this.owned.Pointer;
    if (idx === undefined) return;
    const piece = this.byIndex(puzzle, idx);
    if (piece && !piece.locked) {
      piece.x = x - piece.grabDx;
      piece.y = y - piece.grabDy;
    }
  }

  handlePointerUp(puzzle: Puzzle, autoSnap: boolean): Record<string, string> {
    const idx = this.owned.Pointer;
    if (idx === undefined) return {};
    delete this.owned.Pointer;
    const piece = this.byIndex(puzzle, idx);
    if (!piece) return {};
    piece.grabbedBy = null;
    return this.drop(puzzle, piece, autoSnap);
  }

  private pick(puzzle: Puzzle, pt: Point, label: string): Piece | null {
    for (let i = puzzle.pieces.length - 1; i >= 0; i--) {
      const piece = puzzle.pieces[i];
      if (piece.locked) continue;
      if (piece.grabbedBy && piece.grabbedBy !== label) continue;
      if (contains(piece, pt[0], pt[1], 14)) {
        return piece;
      }
    }
    return null;
  }

  private drop(puzzle: Puzzle, piece: Piece, autoSnap: boolean): Record<string, string> {
    const dx = piece.x + piece.w / 2 - (piece.slotX + piece.w / 2);
    const dy = piece.y + piece.h / 2 - (piece.slotY + piece.h / 2);
    const thresh = (piece.w + piece.h) * 0.5 * SNAP_FRAC;
    const close = Math.hypot(dx, dy) <= thresh;
    const key = piece.index;
    puzzle.attemptsOnPiece[key] = (puzzle.attemptsOnPiece[key] ?? 0) + 1;

    if (close && autoSnap) {
      piece.x = piece.slotX;
      piece.y = piece.slotY;
      piece.locked = true;
      puzzle.placed += 1;
      if (puzzle.attemptsOnPiece[key] === 1) {
        puzzle.firstTries += 1;
      }
      return { drop: "lock" };
    }

    if (close && !autoSnap) {
      if (Math.abs(dx) < piece.w * 0.22 && Math.abs(dy) < piece.h * 0.22) {
        piece.x = piece.slotX;
        piece.y = piece.slotY;
        piece.locked = true;
        puzzle.placed += 1;
        if (puzzle.attemptsOnPiece[key] === 1) {
          puzzle.firstTries += 1;
        }
        return { drop: "lock" };
      }
    }

    if (Math.abs(dx) < piece.w * 0.9 && Math.abs(dy) < piece.h * 0.9) {
      puzzle.incorrect += 1;
      piece.shake = 0.35;
      return { drop: "miss" };
    }

    return { drop: "place" };
  }

  private byIndex(puzzle: Puzzle, index: number): Piece | null {
    return puzzle.pieces.find((p) => p.index === index) ?? null;
  }

  private bringToFront(puzzle: Puzzle, piece: Piece): void {
    const idx = puzzle.pieces.indexOf(piece);
    if (idx !== -1) {
      puzzle.pieces.splice(idx, 1);
      puzzle.pieces.push(piece);
    }
  }
}
