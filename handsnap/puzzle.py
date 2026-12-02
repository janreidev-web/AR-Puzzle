"""Slice a photo into a shuffled free-assembly puzzle."""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from typing import List, Optional, Tuple

import numpy as np

from .config import DIFFICULTIES


@dataclass
class Piece:
    index: int
    row: int
    col: int
    image: np.ndarray
    x: float
    y: float
    w: int
    h: int
    slot_x: float
    slot_y: float
    grabbed_by: Optional[str] = None
    locked: bool = False
    hover: bool = False
    shake: float = 0.0
    grab_dx: float = 0.0
    grab_dy: float = 0.0


@dataclass
class Puzzle:
    rows: int
    cols: int
    source: np.ndarray
    pieces: List[Piece]
    board_x: int
    board_y: int
    board_w: int
    board_h: int
    piece_w: int
    piece_h: int
    placed: int = 0
    incorrect: int = 0
    first_tries: int = 0
    attempts_on_piece: dict = field(default_factory=dict)

    @property
    def total(self) -> int:
        return self.rows * self.cols

    @property
    def complete(self) -> bool:
        return self.placed >= self.total


def _fit_rect(img_w: int, img_h: int, max_w: int, max_h: int) -> Tuple[int, int]:
    scale = min(max_w / img_w, max_h / img_h)
    return max(8, int(img_w * scale)), max(8, int(img_h * scale))


def create_puzzle(
    image_bgr: np.ndarray,
    difficulty: str,
    screen_w: int,
    screen_h: int,
) -> Puzzle:
    rows, cols = DIFFICULTIES.get(difficulty, (4, 4))
    img_h, img_w = image_bgr.shape[:2]
    margin_x = int(screen_w * 0.08)
    margin_top = int(screen_h * 0.16)
    margin_bottom = int(screen_h * 0.28)
    max_w = screen_w - margin_x * 2
    max_h = screen_h - margin_top - margin_bottom
    board_w, board_h = _fit_rect(img_w, img_h, max_w, max_h)
    # Make board divisible by the grid so slices stay aligned.
    board_w = board_w - (board_w % cols)
    board_h = board_h - (board_h % rows)
    board_w = max(board_w, cols * 24)
    board_h = max(board_h, rows * 24)
    board_x = (screen_w - board_w) // 2
    board_y = margin_top + (max_h - board_h) // 2

    resized = _resize(image_bgr, board_w, board_h)
    pw, ph = board_w // cols, board_h // rows

    pieces: List[Piece] = []
    indices = list(range(rows * cols))
    random.shuffle(indices)
    # Guarantee the shuffled order is not already solved.
    if indices == list(range(rows * cols)):
        if len(indices) > 1:
            indices[0], indices[1] = indices[1], indices[0]

    tray_top = board_y + board_h + int(screen_h * 0.04)
    tray_h = max(40, screen_h - tray_top - 20)
    tray_pad = 12
    slots_w = screen_w - 80
    for i, src_index in enumerate(range(rows * cols)):
        r, c = divmod(src_index, cols)
        y0, y1 = r * ph, (r + 1) * ph if r < rows - 1 else board_h
        x0, x1 = c * pw, (c + 1) * pw if c < cols - 1 else board_w
        tile = resized[y0:y1, x0:x1].copy()
        th, tw = tile.shape[:2]
        # Scatter in tray using shuffled order, keep every piece unique.
        place = indices[src_index]
        col_i = place % cols
        row_i = place // cols
        tx = 40 + col_i * (slots_w / cols) + 8
        ty = tray_top + (row_i % max(1, rows // 2 + 1)) * min(th + 8, tray_h * 0.45)
        ty = min(ty, screen_h - th - tray_pad)
        tx = min(max(20, tx), screen_w - tw - 20)
        pieces.append(
            Piece(
                index=src_index,
                row=r,
                col=c,
                image=tile,
                x=float(tx + random.randint(-6, 6)),
                y=float(ty + random.randint(-6, 6)),
                w=tw,
                h=th,
                slot_x=float(board_x + c * pw),
                slot_y=float(board_y + r * ph),
            )
        )

    random.shuffle(pieces)
    return Puzzle(
        rows=rows,
        cols=cols,
        source=resized,
        pieces=pieces,
        board_x=board_x,
        board_y=board_y,
        board_w=board_w,
        board_h=board_h,
        piece_w=pw,
        piece_h=ph,
    )


def _resize(image: np.ndarray, w: int, h: int) -> np.ndarray:
    import cv2

    return cv2.resize(image, (w, h), interpolation=cv2.INTER_AREA)
