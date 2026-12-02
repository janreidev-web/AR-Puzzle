"""Hover, grab, drag, drop, auto-snap, and two-hand ownership."""

from __future__ import annotations

from typing import Dict, Optional, Tuple

from .camera import ViewMap
from .config import SNAP_FRAC
from .gestures import HandGestures
from .puzzle import Piece, Puzzle

Point = Tuple[float, float]


def _contains(piece: Piece, x: float, y: float, pad: float = 0.0) -> bool:
    return piece.x - pad <= x <= piece.x + piece.w + pad and piece.y - pad <= y <= piece.y + piece.h + pad


def _norm_to_disp(view: ViewMap, pt: Optional[Point]) -> Optional[Point]:
    if pt is None:
        return None
    return view.norm_to_display(pt[0], pt[1])


class PuzzleInteraction:
    def __init__(self) -> None:
        self._owned: Dict[str, int] = {}

    def reset(self) -> None:
        self._owned.clear()

    def update(
        self,
        puzzle: Puzzle,
        gestures: Dict[str, HandGestures],
        view: ViewMap,
        auto_snap: bool,
        dt: float,
    ) -> Dict[str, str]:
        events: Dict[str, str] = {}
        for piece in puzzle.pieces:
            piece.hover = False
            if piece.shake > 0:
                piece.shake = max(0.0, piece.shake - dt)

        # Hover using index tips (non-grabbing).
        for label, g in gestures.items():
            tip = _norm_to_disp(view, g.index_tip)
            if tip is None or g.pinch:
                continue
            for piece in reversed(puzzle.pieces):
                if piece.locked or piece.grabbed_by:
                    continue
                if _contains(piece, *tip, pad=10):
                    piece.hover = True
                    break

        for label, g in gestures.items():
            pinch_pt = _norm_to_disp(view, g.pinch_point or g.index_tip)
            owned_idx = self._owned.get(label)

            if g.pinch_just_on and pinch_pt is not None and owned_idx is None:
                target = self._pick(puzzle, pinch_pt, label)
                if target is not None:
                    target.grabbed_by = label
                    target.grab_dx = pinch_pt[0] - target.x
                    target.grab_dy = pinch_pt[1] - target.y
                    self._owned[label] = target.index
                    events[f"grab_{label}"] = "grab"
                    self._bring_to_front(puzzle, target)

            if g.pinch and label in self._owned and pinch_pt is not None:
                piece = self._by_index(puzzle, self._owned[label])
                if piece and not piece.locked:
                    piece.x = pinch_pt[0] - piece.grab_dx
                    piece.y = pinch_pt[1] - piece.grab_dy

            if g.pinch_just_off and label in self._owned:
                piece = self._by_index(puzzle, self._owned.pop(label))
                if piece is None:
                    continue
                piece.grabbed_by = None
                events.update(self._drop(puzzle, piece, auto_snap))

        # If a hand disappears, keep ownership until drop; interaction caller
        # retains last gestures via tracker grace period.

        return events

    def _pick(self, puzzle: Puzzle, pt: Point, label: str) -> Optional[Piece]:
        other = "Right" if label == "Left" else "Left"
        for piece in reversed(puzzle.pieces):
            if piece.locked:
                continue
            if piece.grabbed_by and piece.grabbed_by != label:
                continue
            if piece.grabbed_by == other:
                continue
            if _contains(piece, *pt, pad=14):
                return piece
        return None

    def _drop(self, puzzle: Puzzle, piece: Piece, auto_snap: bool) -> Dict[str, str]:
        dx = (piece.x + piece.w / 2) - (piece.slot_x + piece.w / 2)
        dy = (piece.y + piece.h / 2) - (piece.slot_y + piece.h / 2)
        thresh = ((piece.w + piece.h) * 0.5) * SNAP_FRAC
        close = (dx * dx + dy * dy) ** 0.5 <= thresh
        key = piece.index
        puzzle.attempts_on_piece[key] = puzzle.attempts_on_piece.get(key, 0) + 1

        if close and auto_snap:
            piece.x, piece.y = piece.slot_x, piece.slot_y
            piece.locked = True
            puzzle.placed += 1
            if puzzle.attempts_on_piece[key] == 1:
                puzzle.first_tries += 1
            return {"drop": "lock"}

        if close and not auto_snap:
            # Still accept if mostly overlapping the correct slot.
            if abs(dx) < piece.w * 0.22 and abs(dy) < piece.h * 0.22:
                piece.x, piece.y = piece.slot_x, piece.slot_y
                piece.locked = True
                puzzle.placed += 1
                if puzzle.attempts_on_piece[key] == 1:
                    puzzle.first_tries += 1
                return {"drop": "lock"}

        # Incorrect: gentle shake, leave where dropped.
        if abs(dx) < piece.w * 0.9 and abs(dy) < piece.h * 0.9:
            puzzle.incorrect += 1
            piece.shake = 0.35
            return {"drop": "miss"}
        return {"drop": "place"}

    @staticmethod
    def _by_index(puzzle: Puzzle, index: int) -> Optional[Piece]:
        for piece in puzzle.pieces:
            if piece.index == index:
                return piece
        return None

    @staticmethod
    def _bring_to_front(puzzle: Puzzle, piece: Piece) -> None:
        puzzle.pieces.remove(piece)
        puzzle.pieces.append(piece)
