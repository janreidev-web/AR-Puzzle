"""Child-friendly drawing helpers, buttons, HUD, and overlays."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import math
import pygame

from .config import (
    CREAM,
    INK,
    LAVENDER,
    MINT,
    NAVY,
    PEACH,
    PINK,
    SKY,
    SUN,
    WHITE,
)
from .gestures import HandGestures
from .puzzle import Puzzle

Color = Tuple[int, int, int]


def round_rect(
    surface: pygame.Surface,
    rect: pygame.Rect,
    color: Color,
    radius: int = 22,
    width: int = 0,
    alpha: Optional[int] = None,
) -> None:
    if alpha is None:
        pygame.draw.rect(surface, color, rect, width=width, border_radius=radius)
        return
    overlay = pygame.Surface((rect.w, rect.h), pygame.SRCALPHA)
    pygame.draw.rect(overlay, (*color, alpha), overlay.get_rect(), width=width, border_radius=radius)
    surface.blit(overlay, rect.topleft)


def shadow_rect(surface: pygame.Surface, rect: pygame.Rect, radius: int = 22) -> None:
    sh = pygame.Rect(rect.x + 4, rect.y + 6, rect.w, rect.h)
    round_rect(surface, sh, (0, 0, 0), radius, alpha=40)


def _font(size: int) -> pygame.font.Font:
    for name in ("segoeui", "calibri", "arial", "verdana"):
        path = pygame.font.match_font(name, bold=True)
        if path:
            return pygame.font.Font(path, size)
    return pygame.font.SysFont("arial", size, bold=True)


class Fonts:
    def __init__(self) -> None:
        self.huge = _font(72)
        self.title = _font(54)
        self.h = _font(36)
        self.body = _font(26)
        self.small = _font(20)


def text(
    surface: pygame.Surface,
    fonts: Fonts,
    kind: str,
    msg: str,
    pos: Tuple[int, int],
    color: Color = INK,
    center: bool = False,
) -> pygame.Rect:
    font = getattr(fonts, kind)
    surf = font.render(msg, True, color)
    rect = surf.get_rect(center=pos) if center else surf.get_rect(topleft=pos)
    surface.blit(surf, rect)
    return rect


@dataclass
class GButton:
    id: str
    label: str
    rect: pygame.Rect
    color: Color = SKY
    hold: float = 0.0
    hover: bool = False


def hit_button(buttons: List[GButton], x: float, y: float) -> Optional[GButton]:
    for b in buttons:
        if b.rect.collidepoint(x, y):
            return b
    return None


def draw_button(surface: pygame.Surface, fonts: Fonts, button: GButton) -> None:
    shadow_rect(surface, button.rect)
    fill = button.color
    round_rect(surface, button.rect, fill, 28)
    inner = button.rect.inflate(-8, -8)
    round_rect(surface, inner, WHITE, 24, width=3)
    if button.hover:
        round_rect(surface, button.rect, SUN, 28, width=6)
    text(surface, fonts, "body", button.label, button.rect.center, INK, center=True)
    if button.hold > 0:
        frac = min(1.0, button.hold)
        ring = pygame.Rect(button.rect)
        pygame.draw.arc(
            surface,
            PEACH,
            ring.inflate(10, 10),
            math.pi / 2,
            math.pi / 2 + frac * math.pi * 2,
            6,
        )


def draw_hand_cursors(
    surface: pygame.Surface,
    view,
    gestures: Dict[str, HandGestures],
) -> None:
    colors = {"Left": PINK, "Right": SKY}
    for label, g in gestures.items():
        color = colors.get(label, WHITE)
        if g.index_tip:
            x, y = view.norm_to_display(*g.index_tip)
            pygame.draw.circle(surface, color, (int(x), int(y)), 16, 4)
            pygame.draw.circle(surface, WHITE, (int(x), int(y)), 6)
        if g.pinch_point:
            x, y = view.norm_to_display(*g.pinch_point)
            radius = 22 if g.pinch else 14
            pygame.draw.circle(surface, color, (int(x), int(y)), radius, 5 if g.pinch else 3)
            if g.pinch:
                pygame.draw.circle(surface, WHITE, (int(x), int(y)), 8)


def draw_landmarks(surface: pygame.Surface, view, hands) -> None:
    pairs = [
        (0, 1), (1, 2), (2, 3), (3, 4),
        (0, 5), (5, 6), (6, 7), (7, 8),
        (0, 9), (9, 10), (10, 11), (11, 12),
        (0, 13), (13, 14), (14, 15), (15, 16),
        (0, 17), (17, 18), (18, 19), (19, 20),
        (5, 9), (9, 13), (13, 17),
    ]
    for hand in hands.values():
        pts = {}
        for i, (nx, ny) in hand.landmarks.items():
            pts[i] = view.norm_to_display(nx, ny)
        color = PINK if hand.label == "Left" else SKY
        for a, b in pairs:
            if a in pts and b in pts:
                pygame.draw.line(surface, color, pts[a], pts[b], 3)
        for p in pts.values():
            pygame.draw.circle(surface, WHITE, (int(p[0]), int(p[1])), 4)


def dim_outside(surface: pygame.Surface, rect: pygame.Rect, alpha: int = 140) -> None:
    overlay = pygame.Surface(surface.get_size(), pygame.SRCALPHA)
    overlay.fill((20, 24, 48, alpha))
    overlay.fill((0, 0, 0, 0), rect)
    surface.blit(overlay, (0, 0))


def draw_viewfinder(surface: pygame.Surface, rect: pygame.Rect, pulse: float = 0.0) -> None:
    dim_outside(surface, rect)
    color = tuple(min(255, int(c + 20 * math.sin(pulse))) for c in MINT)
    pygame.draw.rect(surface, color, rect, width=8, border_radius=16)
    # Corner ticks
    for cx, cy, dx, dy in (
        (rect.left, rect.top, 1, 1),
        (rect.right, rect.top, -1, 1),
        (rect.left, rect.bottom, 1, -1),
        (rect.right, rect.bottom, -1, -1),
    ):
        pygame.draw.line(surface, WHITE, (cx, cy), (cx + dx * 36, cy), 6)
        pygame.draw.line(surface, WHITE, (cx, cy), (cx, cy + dy * 36), 6)


def draw_status_pills(
    surface: pygame.Surface,
    fonts: Fonts,
    left_ok: bool,
    right_ok: bool,
    y: int = 24,
) -> None:
    w = surface.get_width()
    pills = [
        ("Left hand", left_ok, PINK, w // 2 - 250),
        ("Right hand", right_ok, SKY, w // 2 + 14),
    ]
    for label, ok, color, x in pills:
        rect = pygame.Rect(x, y, 236, 48)
        round_rect(surface, rect, color if ok else (180, 180, 190), 24)
        mark = "✓" if ok else "○"
        text(surface, fonts, "small", f"{mark}  {label}", rect.center, INK if ok else WHITE, center=True)


def draw_progress(surface: pygame.Surface, fonts: Fonts, placed: int, total: int, x: int, y: int, w: int) -> None:
    rect = pygame.Rect(x, y, w, 22)
    round_rect(surface, rect, WHITE, 12)
    frac = 0 if total == 0 else placed / total
    fill = pygame.Rect(x + 3, y + 3, max(8, int((w - 6) * frac)), 16)
    round_rect(surface, fill, MINT, 10)
    text(surface, fonts, "small", f"{placed}/{total}", (x + w + 16, y - 2), WHITE)


def draw_puzzle(
    surface: pygame.Surface,
    puzzle: Puzzle,
    show_reference: bool,
    piece_surfs: Dict[int, pygame.Surface],
    ref_surf: Optional[pygame.Surface],
    t: float,
) -> None:
    board = pygame.Rect(puzzle.board_x, puzzle.board_y, puzzle.board_w, puzzle.board_h)
    shadow_rect(surface, board, 18)
    round_rect(surface, board, WHITE, 18)
    if show_reference and ref_surf is not None:
        faded = ref_surf.copy()
        faded.set_alpha(70)
        surface.blit(faded, board.topleft)

    for r in range(puzzle.rows):
        for c in range(puzzle.cols):
            slot = pygame.Rect(
                puzzle.board_x + c * puzzle.piece_w,
                puzzle.board_y + r * puzzle.piece_h,
                puzzle.piece_w,
                puzzle.piece_h,
            )
            pygame.draw.rect(surface, LAVENDER, slot, width=2)

    for piece in puzzle.pieces:
        shake_x = math.sin(t * 40) * 8 if piece.shake > 0 else 0
        dest = pygame.Rect(int(piece.x + shake_x), int(piece.y), piece.w, piece.h)
        img = piece_surfs.get(piece.index)
        if img:
            surface.blit(img, dest)
        border = MINT if piece.locked else (SUN if piece.hover or piece.grabbed_by else WHITE)
        width = 5 if piece.hover or piece.grabbed_by else (4 if piece.locked else 2)
        pygame.draw.rect(surface, border, dest, width=width, border_radius=6)


def format_time(seconds: float) -> str:
    seconds = max(0, int(seconds))
    return f"{seconds // 60:02d}:{seconds % 60:02d}"
