"""Procedural sound effects via pygame mixer."""

from __future__ import annotations

import math
from typing import Dict

import numpy as np
import pygame

from .config import Settings

SAMPLE_RATE = 22050


def _sound(wave: np.ndarray) -> pygame.mixer.Sound:
    wave = np.clip(wave, -1.0, 1.0)
    stereo = np.column_stack((wave, wave))
    return pygame.sndarray.make_sound((stereo * 32767).astype(np.int16))


def _tone(freq: float, duration: float, volume: float = 0.28, decay: bool = True) -> np.ndarray:
    n = max(1, int(SAMPLE_RATE * duration))
    t = np.linspace(0.0, duration, n, endpoint=False)
    wave = np.sin(2 * math.pi * freq * t) * volume
    if decay:
        wave *= np.linspace(1.0, 0.05, n)
    attack = min(200, n // 8)
    wave[:attack] *= np.linspace(0.0, 1.0, attack)
    return wave


def _noise(duration: float, volume: float = 0.22) -> np.ndarray:
    n = max(1, int(SAMPLE_RATE * duration))
    wave = (np.random.rand(n) * 2 - 1) * volume
    wave *= np.linspace(1.0, 0.0, n)
    return wave


class Audio:
    def __init__(self) -> None:
        self.enabled = True
        self._sounds: Dict[str, pygame.mixer.Sound] = {}
        self._ready = False

    def init(self) -> None:
        if pygame.mixer.get_init() is None:
            pygame.mixer.init(frequency=SAMPLE_RATE, size=-16, channels=2, buffer=512)
        self._sounds = {
            "click": _sound(_tone(880, 0.08, 0.22)),
            "pop": _sound(_tone(520, 0.12, 0.25) + _tone(780, 0.12, 0.12)),
            "pinch": _sound(_tone(640, 0.07, 0.18)),
            "activate": _sound(np.concatenate([_tone(392, 0.10, 0.2), _tone(523, 0.14, 0.2)])),
            "tick": _sound(_tone(740, 0.09, 0.2)),
            "shutter": _sound(_noise(0.12, 0.28) * 0.7 + _tone(180, 0.12, 0.15)),
            "snap": _sound(_tone(523, 0.1, 0.22) + _tone(784, 0.1, 0.12)),
            "error": _sound(_tone(220, 0.16, 0.18)),
            "star": _sound(
                np.concatenate(
                    [
                        _tone(523, 0.12, 0.2),
                        _tone(659, 0.12, 0.2),
                        _tone(784, 0.18, 0.22),
                    ]
                )
            ),
            "complete": _sound(
                np.concatenate(
                    [
                        _tone(392, 0.12, 0.2),
                        _tone(523, 0.12, 0.2),
                        _tone(659, 0.12, 0.2),
                        _tone(784, 0.28, 0.24),
                    ]
                )
            ),
            "whoosh": _sound(_noise(0.16, 0.12) + _tone(300, 0.16, 0.08)),
        }
        self._ready = True

    def sync(self, settings: Settings) -> None:
        self.enabled = settings.sound_enabled

    def play(self, name: str) -> None:
        if not self.enabled or not self._ready:
            return
        sound = self._sounds.get(name)
        if sound is not None:
            sound.play()
