/** Hover-dwell (2s), pinch grab, drag, drop, auto-snap, and two-hand ownership. */

import { ViewMap } from "./camera";
import { HOVER_GRAB_S, SNAP_FRAC } from "./config";
import { HandGestures, HandLabel, Point } from "./gestures";
import { Piece, Puzzle } from "./puzzle";

interface OwnedPiece {
  index: number;
  mode: "pinch" | "hover";
}

interface HoverDwell {
  index: number;
  elapsed: number;
}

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
  private owned: Partial<Record<string, OwnedPiece>> = {};
  private dwell: Partial<Record<HandLabel, HoverDwell>> = {};

  reset(): void {
    this.owned = {};
    this.dwell = {};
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
      piece.hoverHold = 0;
      if (piece.shake > 0) {
        piece.shake = Math.max(0.0, piece.shake - dt);
      }
    }

    // Hover + 2-second dwell pickup using index tips (when hand does not own a piece and isn't pinching).
    for (const label of ["Left", "Right"] as const) {
      const g = gestures[label];
      if (!g || g.pinch || this.owned[label] !== undefined) {
        delete this.dwell[label];
        continue;
      }
      const tip = normToDisp(view, g.indexTip);
      if (!tip) {
        delete this.dwell[label];
        continue;
      }

      let hovered: Piece | null = null;
      for (let i = puzzle.pieces.length - 1; i >= 0; i--) {
        const piece = puzzle.pieces[i];
        if (piece.locked || piece.grabbedBy) continue;
        if (contains(piece, tip[0], tip[1], 10)) {
          hovered = piece;
          break;
        }
      }

      if (!hovered) {
        delete this.dwell[label];
        continue;
      }

      hovered.hover = true;
      const prev = this.dwell[label];
      const elapsed = prev && prev.index === hovered.index ? prev.elapsed + dt : dt;
      if (elapsed >= HOVER_GRAB_S) {
        delete this.dwell[label];
        hovered.hoverHold = 0;
        hovered.grabbedBy = label;
        hovered.grabDx = tip[0] - hovered.x;
        hovered.grabDy = tip[1] - hovered.y;
        this.owned[label] = { index: hovered.index, mode: "hover" };
        events[`grab_${label}`] = "grab";
        this.bringToFront(puzzle, hovered);
      } else {
        this.dwell[label] = { index: hovered.index, elapsed };
        hovered.hoverHold = Math.max(hovered.hoverHold, Math.min(1, elapsed / HOVER_GRAB_S));
      }
    }

    // Release hover-grabbed pieces cleanly if hand disappears past tracker grace period.
    for (const label of ["Left", "Right"] as const) {
      const own = this.owned[label];
      if (own && !gestures[label]) {
        delete this.owned[label];
        const piece = this.byIndex(puzzle, own.index);
        if (piece) {
          piece.grabbedBy = null;
        }
      }
    }

    for (const label of ["Left", "Right"] as const) {
      const g = gestures[label];
      if (!g) continue;
      const pinchPt = normToDisp(view, g.pinchPoint ?? g.indexTip);
      const tipPt = normToDisp(view, g.indexTip ?? g.pinchPoint);
      const owned = this.owned[label];

      // Immediate pinch grab when free.
      if (g.pinchJustOn && pinchPt && owned === undefined) {
        delete this.dwell[label];
        const target = this.pick(puzzle, pinchPt, label);
        if (target) {
          target.grabbedBy = label;
          target.hoverHold = 0;
          target.grabDx = pinchPt[0] - target.x;
          target.grabDy = pinchPt[1] - target.y;
          this.owned[label] = { index: target.index, mode: "pinch" };
          events[`grab_${label}`] = "grab";
          this.bringToFront(puzzle, target);
        }
        continue;
      }

      if (!owned) continue;

      const piece = this.byIndex(puzzle, owned.index);
      if (!piece || piece.locked) {
        delete this.owned[label];
        continue;
      }

      if (owned.mode === "pinch") {
        if (g.pinch && pinchPt) {
          piece.x = pinchPt[0] - piece.grabDx;
          piece.y = pinchPt[1] - piece.grabDy;
        }
        if (g.pinchJustOff) {
          delete this.owned[label];
          piece.grabbedBy = null;
          Object.assign(events, this.drop(puzzle, piece, autoSnap));
        }
      } else {
        // Hover-grabbed mode: move smoothly with index tip and auto-place when over the matching slot (or pinch to drop).
        const movePt = tipPt ?? pinchPt;
        if (movePt) {
          piece.x = movePt[0] - piece.grabDx;
          piece.y = movePt[1] - piece.grabDy;
        }

        if (this.isOverTargetSlot(piece, autoSnap)) {
          delete this.owned[label];
          piece.grabbedBy = null;
          Object.assign(events, this.drop(puzzle, piece, autoSnap));
        } else if (g.pinchJustOn) {
          delete this.owned[label];
          piece.grabbedBy = null;
          Object.assign(events, this.drop(puzzle, piece, autoSnap));
        }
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
    target.hoverHold = 0;
    target.grabDx = x - target.x;
    target.grabDy = y - target.y;
    this.owned.Pointer = { index: target.index, mode: "pinch" };
    this.bringToFront(puzzle, target);
    return true;
  }

  handlePointerMove(puzzle: Puzzle, x: number, y: number): void {
    const own = this.owned.Pointer;
    if (own === undefined) return;
    const piece = this.byIndex(puzzle, own.index);
    if (piece && !piece.locked) {
      piece.x = x - piece.grabDx;
      piece.y = y - piece.grabDy;
    }
  }

  handlePointerUp(puzzle: Puzzle, autoSnap: boolean): Record<string, string> {
    const own = this.owned.Pointer;
    if (own === undefined) return {};
    delete this.owned.Pointer;
    const piece = this.byIndex(puzzle, own.index);
    if (!piece) return {};
    piece.grabbedBy = null;
    return this.drop(puzzle, piece, autoSnap);
  }

  private isOverTargetSlot(piece: Piece, autoSnap: boolean): boolean {
    const dx = piece.x + piece.w / 2 - (piece.slotX + piece.w / 2);
    const dy = piece.y + piece.h / 2 - (piece.slotY + piece.h / 2);
    const thresh = (piece.w + piece.h) * 0.5 * SNAP_FRAC;
    if (autoSnap) {
      return Math.hypot(dx, dy) <= thresh;
    }
    return Math.abs(dx) < piece.w * 0.22 && Math.abs(dy) < piece.h * 0.22;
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
