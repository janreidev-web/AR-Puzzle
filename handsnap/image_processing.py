"""Crop the clean camera frame using a locked display rectangle."""

from __future__ import annotations

from typing import Optional

import cv2
import numpy as np

from .camera import ViewMap
from .capture import Rect


def crop_clean(frame_bgr: np.ndarray, rect: Rect, view: ViewMap) -> Optional[np.ndarray]:
    x, y, w, h = rect
    x0, y0 = view.display_to_camera(x, y)
    x1, y1 = view.display_to_camera(x + w, y + h)
    xa, xb = sorted((x0, x1))
    ya, yb = sorted((y0, y1))
    xa = int(np.clip(xa, 0, view.cam_w - 2))
    ya = int(np.clip(ya, 0, view.cam_h - 2))
    xb = int(np.clip(xb, xa + 2, view.cam_w))
    yb = int(np.clip(yb, ya + 2, view.cam_h))
    crop = frame_bgr[ya:yb, xa:xb]
    if crop.size == 0:
        return None
    return crop.copy()


def bgr_to_surface(image: np.ndarray, size=None):
    import pygame

    rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    if size is not None:
        rgb = cv2.resize(rgb, size, interpolation=cv2.INTER_AREA)
    h, w = rgb.shape[:2]
    surf = pygame.image.frombuffer(rgb.tobytes(), (w, h), "RGB")
    return surf.convert()
