"""Webcam capture with mirrored frames and display mapping."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Tuple

import cv2
import numpy as np

from .config import TRACK_SIZE


@dataclass
class ViewMap:
    """Maps between camera pixels, tracking pixels, and display pixels."""

    cam_w: int
    cam_h: int
    disp_w: int
    disp_h: int
    scale: float
    offset_x: float
    offset_y: float

    def display_to_camera(self, x: float, y: float) -> Tuple[int, int]:
        cx = (x - self.offset_x) / self.scale
        cy = (y - self.offset_y) / self.scale
        return int(np.clip(cx, 0, self.cam_w - 1)), int(np.clip(cy, 0, self.cam_h - 1))

    def camera_to_display(self, x: float, y: float) -> Tuple[float, float]:
        return x * self.scale + self.offset_x, y * self.scale + self.offset_y

    def norm_to_display(self, nx: float, ny: float) -> Tuple[float, float]:
        """Normalized tracking coords (0-1, already mirrored) to display."""
        cam_x = nx * self.cam_w
        cam_y = ny * self.cam_h
        return self.camera_to_display(cam_x, cam_y)


class Camera:
    def __init__(self, index: int = 0) -> None:
        self.index = index
        self.cap: Optional[cv2.VideoCapture] = None
        self.cam_w = 640
        self.cam_h = 480

    def open(self) -> bool:
        self.cap = cv2.VideoCapture(self.index, cv2.CAP_DSHOW)
        if self.cap is None or not self.cap.isOpened():
            self.cap = cv2.VideoCapture(self.index)
        if self.cap is None or not self.cap.isOpened():
            return False
        self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
        self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
        self.cap.set(cv2.CAP_PROP_FPS, 30)
        ok, frame = self.cap.read()
        if not ok or frame is None:
            return False
        self.cam_h, self.cam_w = frame.shape[:2]
        return True

    def read(self) -> Optional[np.ndarray]:
        if self.cap is None:
            return None
        ok, frame = self.cap.read()
        if not ok or frame is None:
            return None
        return cv2.flip(frame, 1)

    def tracking_image(self, frame: np.ndarray) -> np.ndarray:
        resized = cv2.resize(frame, TRACK_SIZE, interpolation=cv2.INTER_AREA)
        return cv2.cvtColor(resized, cv2.COLOR_BGR2RGB)

    def view_map(self, disp_w: int, disp_h: int) -> ViewMap:
        scale = max(disp_w / self.cam_w, disp_h / self.cam_h)
        draw_w = self.cam_w * scale
        draw_h = self.cam_h * scale
        ox = (disp_w - draw_w) / 2
        oy = (disp_h - draw_h) / 2
        return ViewMap(self.cam_w, self.cam_h, disp_w, disp_h, scale, ox, oy)

    def close(self) -> None:
        if self.cap is not None:
            self.cap.release()
            self.cap = None
