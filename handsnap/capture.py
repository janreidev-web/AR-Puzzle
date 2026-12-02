"""Virtual viewfinder, dual-pinch activation, and snap countdown."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Optional, Tuple

from .camera import ViewMap
from .config import (
    ACTIVATION_HOLD_S,
    COUNTDOWN_S,
    EMA_ALPHA,
    FLASH_S,
    MIN_FRAME_FRAC,
    MIN_FRAME_PX,
    SNAP_HOLD_S,
)
from .gestures import HandGestures, both_l_shape, both_pinching

Rect = Tuple[int, int, int, int]  # x, y, w, h in display pixels


def _clamp_rect(x1: float, y1: float, x2: float, y2: float, vw: int, vh: int) -> Rect:
    xa, xb = sorted((x1, x2))
    ya, yb = sorted((y1, y2))
    min_w = max(MIN_FRAME_PX, int(vw * MIN_FRAME_FRAC))
    min_h = max(MIN_FRAME_PX, int(vh * MIN_FRAME_FRAC * 0.75))
    if xb - xa < min_w:
        mid = (xa + xb) * 0.5
        xa, xb = mid - min_w / 2, mid + min_w / 2
    if yb - ya < min_h:
        mid = (ya + yb) * 0.5
        ya, yb = mid - min_h / 2, mid + min_h / 2
    xa = max(0, min(vw - min_w, xa))
    ya = max(0, min(vh - min_h, ya))
    xb = max(xa + min_w, min(vw, xb))
    yb = max(ya + min_h, min(vh, yb))
    return int(xa), int(ya), int(xb - xa), int(yb - ya)


def _ema_rect(prev: Optional[Rect], cur: Rect, alpha: float) -> Rect:
    if prev is None:
        return cur
    return tuple(int(p + (c - p) * alpha) for p, c in zip(prev, cur))  # type: ignore[return-value]


@dataclass
class CaptureState:
    phase: str = "idle"  # idle, activating, adjusting, countdown, flash, preview
    hold: float = 0.0
    countdown: float = 0.0
    flash: float = 0.0
    rect: Optional[Rect] = None
    locked_rect: Optional[Rect] = None
    captured_bgr: Optional[object] = None


class CaptureController:
    def __init__(self) -> None:
        self.state = CaptureState()

    def reset(self) -> None:
        self.state = CaptureState()

    def update(
        self,
        gestures: Dict[str, HandGestures],
        view: ViewMap,
        dt: float,
        both_visible: bool,
    ) -> CaptureState:
        st = self.state
        if st.phase == "preview":
            return st

        if st.phase == "flash":
            st.flash -= dt
            if st.flash <= 0:
                st.phase = "preview"
            return st

        if st.phase == "countdown":
            st.countdown -= dt
            if st.countdown <= 0:
                st.phase = "flash"
                st.flash = FLASH_S
            return st

        if not both_visible:
            if st.phase == "activating":
                st.phase = "idle"
                st.hold = 0.0
            return st

        if st.phase in ("idle", "activating"):
            if both_pinching(gestures):
                st.phase = "activating"
                st.hold += dt
                if st.hold >= ACTIVATION_HOLD_S:
                    st.phase = "adjusting"
                    st.hold = 0.0
            else:
                st.phase = "idle"
                st.hold = 0.0
            return st

        if st.phase == "adjusting":
            left = gestures.get("Left")
            right = gestures.get("Right")
            if both_l_shape(gestures) or (
                left and right and left.l_corner and right.l_corner and not both_pinching(gestures)
            ):
                c1 = left.l_corner if left else None
                c2 = right.l_corner if right else None
                if c1 and c2:
                    dx1, dy1 = view.norm_to_display(*c1)
                    dx2, dy2 = view.norm_to_display(*c2)
                    raw = _clamp_rect(dx1, dy1, dx2, dy2, view.disp_w, view.disp_h)
                    st.rect = _ema_rect(st.rect, raw, EMA_ALPHA)
                    st.hold = 0.0
            elif both_pinching(gestures) and st.rect is not None:
                st.hold += dt
                if st.hold >= SNAP_HOLD_S:
                    st.locked_rect = st.rect
                    st.phase = "countdown"
                    st.countdown = COUNTDOWN_S
                    st.hold = 0.0
            else:
                st.hold = max(0.0, st.hold - dt * 2)
        return st

    def begin_countdown_lock(self) -> Optional[Rect]:
        return self.state.locked_rect or self.state.rect
