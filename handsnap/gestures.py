"""Pinch, L-shape, and finger-extension recognition."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, Optional, Tuple

from .config import (
    FINGER_CURL_RATIO,
    FINGER_EXTEND_RATIO,
    L_ANGLE_MAX,
    L_ANGLE_MIN,
    PINCH_OFF,
    PINCH_ON,
)
from .tracking import TrackedHand

Point = Tuple[float, float]


def _dist(a: Point, b: Point) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def _angle(u: Point, v: Point) -> float:
    du = math.hypot(u[0], u[1])
    dv = math.hypot(v[0], v[1])
    if du < 1e-6 or dv < 1e-6:
        return 0.0
    cos = max(-1.0, min(1.0, (u[0] * v[0] + u[1] * v[1]) / (du * dv)))
    return math.degrees(math.acos(cos))


def hand_scale(hand: TrackedHand) -> float:
    lm = hand.landmarks
    return max(_dist(lm[0], lm[9]), 1e-4)


def is_finger_extended(hand: TrackedHand, tip: int, pip: int, mcp: int) -> bool:
    lm = hand.landmarks
    return _dist(lm[tip], lm[mcp]) > _dist(lm[pip], lm[mcp]) * FINGER_EXTEND_RATIO


def is_finger_curled(hand: TrackedHand, tip: int, pip: int, mcp: int) -> bool:
    lm = hand.landmarks
    return _dist(lm[tip], lm[mcp]) < _dist(lm[pip], lm[mcp]) * FINGER_CURL_RATIO + _dist(lm[pip], lm[mcp]) * 0.35


@dataclass
class HandGestures:
    label: str
    pinch: bool = False
    pinch_strength: float = 0.0
    l_shape: bool = False
    l_corner: Optional[Point] = None
    index_tip: Optional[Point] = None
    pinch_point: Optional[Point] = None
    pinch_just_on: bool = False
    pinch_just_off: bool = False


@dataclass
class GestureEngine:
    _pinch: Dict[str, bool] = field(default_factory=dict)

    def evaluate(self, hands: Dict[str, TrackedHand]) -> Dict[str, HandGestures]:
        out: Dict[str, HandGestures] = {}
        for label, hand in hands.items():
            out[label] = self._one(hand)
        return out

    def _one(self, hand: TrackedHand) -> HandGestures:
        lm = hand.landmarks
        scale = hand_scale(hand)
        thumb_tip, index_tip = lm[4], lm[8]
        pinch_d = _dist(thumb_tip, index_tip)
        ratio = pinch_d / scale
        prev = self._pinch.get(hand.label, False)
        if prev:
            pinching = ratio < PINCH_OFF
        else:
            pinching = ratio < PINCH_ON
        self._pinch[hand.label] = pinching

        strength = max(0.0, min(1.0, 1.0 - ratio / PINCH_OFF))
        pinch_point = (
            (thumb_tip[0] + index_tip[0]) * 0.5,
            (thumb_tip[1] + index_tip[1]) * 0.5,
        )

        index_ext = is_finger_extended(hand, 8, 6, 5)
        thumb_ext = _dist(lm[4], lm[0]) > _dist(lm[2], lm[0]) * 1.05
        middle_curl = not is_finger_extended(hand, 12, 10, 9)
        ring_curl = not is_finger_extended(hand, 16, 14, 13)

        v_index = (lm[8][0] - lm[5][0], lm[8][1] - lm[5][1])
        v_thumb = (lm[4][0] - lm[2][0], lm[4][1] - lm[2][1])
        ang = _angle(v_index, v_thumb)
        l_shape = (
            index_ext
            and thumb_ext
            and middle_curl
            and ring_curl
            and L_ANGLE_MIN <= ang <= L_ANGLE_MAX
            and not pinching
        )
        corner = ((lm[2][0] + lm[5][0]) * 0.5, (lm[2][1] + lm[5][1]) * 0.5)

        return HandGestures(
            label=hand.label,
            pinch=pinching,
            pinch_strength=strength,
            l_shape=l_shape,
            l_corner=corner,
            index_tip=index_tip,
            pinch_point=pinch_point,
            pinch_just_on=pinching and not prev,
            pinch_just_off=(not pinching) and prev,
        )


def both_pinching(gestures: Dict[str, HandGestures]) -> bool:
    left = gestures.get("Left")
    right = gestures.get("Right")
    return bool(left and right and left.pinch and right.pinch)


def both_l_shape(gestures: Dict[str, HandGestures]) -> bool:
    left = gestures.get("Left")
    right = gestures.get("Right")
    return bool(left and right and left.l_shape and right.l_shape)
