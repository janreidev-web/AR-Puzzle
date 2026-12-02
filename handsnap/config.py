"""Colors, timing constants, and difficulty tables."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Tuple

Color = Tuple[int, int, int]
ColorA = Tuple[int, int, int, int]

# Playful pastel palette
CREAM = (255, 246, 229)
SKY = (126, 200, 227)
PEACH = (255, 179, 71)
MINT = (152, 216, 170)
PINK = (247, 168, 184)
LAVENDER = (195, 177, 225)
SUN = (255, 221, 89)
CORAL = (255, 112, 112)
NAVY = (42, 54, 92)
WHITE = (255, 255, 255)
INK = (46, 52, 84)
SOFT_SHADOW = (0, 0, 0)

DIFFICULTIES: Dict[str, Tuple[int, int]] = {
    "Beginner": (2, 2),
    "Easy": (3, 3),
    "Normal": (4, 4),
    "Hard": (5, 5),
    "Expert": (6, 6),
}

EXPECTED_SECONDS = {
    "Beginner": 30,
    "Easy": 60,
    "Normal": 120,
    "Hard": 180,
    "Expert": 300,
}

DIFFICULTY_ORDER = ["Beginner", "Easy", "Normal", "Hard", "Expert"]


@dataclass
class Settings:
    difficulty: str = "Normal"
    show_reference: bool = True
    auto_snap: bool = True
    timed_challenge: bool = False
    sound_enabled: bool = True
    fullscreen: bool = True


# Gesture thresholds (relative to hand scale)
PINCH_ON = 0.38
PINCH_OFF = 0.52
L_ANGLE_MIN = 50.0
L_ANGLE_MAX = 130.0
FINGER_EXTEND_RATIO = 1.12
FINGER_CURL_RATIO = 0.95

# Timing
ACTIVATION_HOLD_S = 0.45
SNAP_HOLD_S = 0.35
BUTTON_HOLD_S = 0.40
COUNTDOWN_S = 3.0
FLASH_S = 0.18
GESTURE_COOLDOWN_S = 0.55
HAND_LOST_GRACE_S = 0.45
EMA_ALPHA = 0.38

# Capture
MIN_FRAME_FRAC = 0.18
MIN_FRAME_PX = 160

# Puzzle
SNAP_FRAC = 0.38
HOVER_PAD = 8

TARGET_FPS = 30
TRACK_SIZE = (640, 480)

ENCOURAGEMENTS = [
    "You did it!",
    "Amazing work!",
    "Super star!",
    "What a puzzle pro!",
    "Brilliant brain!",
    "High five!",
]
