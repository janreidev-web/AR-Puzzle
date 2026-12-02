"""Two-hand tracking via MediaPipe Tasks, with EMA smoothing and loss grace."""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Optional, Tuple
from urllib.request import urlretrieve

import numpy as np
from mediapipe import Image, ImageFormat
from mediapipe.tasks.python.core import base_options as mp_base
from mediapipe.tasks.python import vision

from .config import EMA_ALPHA, HAND_LOST_GRACE_S

LM = Dict[int, Tuple[float, float]]

MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
    "hand_landmarker/float16/1/hand_landmarker.task"
)
MODEL_PATH = Path(__file__).resolve().parent.parent / "assets" / "models" / "hand_landmarker.task"


@dataclass
class TrackedHand:
    label: str
    landmarks: LM
    score: float
    age: float = 0.0
    lost_for: float = 0.0
    visible: bool = True


def ensure_model() -> Path:
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not MODEL_PATH.exists() or MODEL_PATH.stat().st_size < 1000:
        urlretrieve(MODEL_URL, MODEL_PATH)
    return MODEL_PATH


def _ema_points(prev: LM, current: LM, alpha: float) -> LM:
    out: LM = {}
    for idx, (x, y) in current.items():
        if idx in prev:
            px, py = prev[idx]
            out[idx] = (px + (x - px) * alpha, py + (y - py) * alpha)
        else:
            out[idx] = (x, y)
    return out


class HandTracker:
    def __init__(self) -> None:
        path = ensure_model()
        options = vision.HandLandmarkerOptions(
            base_options=mp_base.BaseOptions(model_asset_path=str(path)),
            running_mode=vision.RunningMode.VIDEO,
            num_hands=2,
            min_hand_detection_confidence=0.55,
            min_hand_presence_confidence=0.5,
            min_tracking_confidence=0.5,
        )
        self._landmarker = vision.HandLandmarker.create_from_options(options)
        self._hands_state: Dict[str, TrackedHand] = {}
        self._start_ms = int(time.time() * 1000)
        self._last_ts = -1

    def close(self) -> None:
        self._landmarker.close()

    def update(self, rgb_frame: np.ndarray, dt: float) -> Dict[str, TrackedHand]:
        if not rgb_frame.flags["C_CONTIGUOUS"]:
            rgb_frame = np.ascontiguousarray(rgb_frame)
        image = Image(image_format=ImageFormat.SRGB, data=rgb_frame)
        ts = int(time.time() * 1000) - self._start_ms
        if ts <= self._last_ts:
            ts = self._last_ts + 1
        self._last_ts = ts
        result = self._landmarker.detect_for_video(image, ts)

        seen: Dict[str, TrackedHand] = {}
        if result.hand_landmarks:
            for i, landmarks in enumerate(result.hand_landmarks):
                label = "Right"
                score = 1.0
                if result.handedness and i < len(result.handedness) and result.handedness[i]:
                    cat = result.handedness[i][0]
                    name = getattr(cat, "category_name", None) or getattr(cat, "display_name", "Right")
                    # Frame is mirrored; MediaPipe still reports original camera handedness.
                    # After a horizontal flip, swap labels so they match the player's view.
                    raw = "Left" if str(name).lower().startswith("left") else "Right"
                    label = "Right" if raw == "Left" else "Left"
                    score = float(getattr(cat, "score", 1.0))
                pts: LM = {j: (float(lm.x), float(lm.y)) for j, lm in enumerate(landmarks)}
                if label in seen:
                    label = "Left" if label == "Right" else "Right"
                prev = self._hands_state.get(label)
                if prev is not None:
                    pts = _ema_points(prev.landmarks, pts, EMA_ALPHA)
                seen[label] = TrackedHand(label=label, landmarks=pts, score=score, visible=True)

        merged: Dict[str, TrackedHand] = {}
        for label in ("Left", "Right"):
            if label in seen:
                merged[label] = seen[label]
            elif label in self._hands_state:
                old = self._hands_state[label]
                lost = old.lost_for + dt
                if lost < HAND_LOST_GRACE_S:
                    merged[label] = TrackedHand(
                        label=label,
                        landmarks=old.landmarks,
                        score=old.score * 0.85,
                        lost_for=lost,
                        visible=False,
                    )
        self._hands_state = merged
        return merged

    def both_visible(self) -> bool:
        return (
            "Left" in self._hands_state
            and "Right" in self._hands_state
            and self._hands_state["Left"].visible
            and self._hands_state["Right"].visible
        )
