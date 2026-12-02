"""Confetti burst for puzzle completion."""

from __future__ import annotations

import random
from dataclasses import dataclass
from typing import List, Tuple

import pygame

from .config import CORAL, LAVENDER, MINT, PEACH, PINK, SUN


COLORS = [PINK, PEACH, SUN, MINT, LAVENDER, CORAL, (255, 255, 255)]


@dataclass
class Particle:
    x: float
    y: float
    vx: float
    vy: float
    life: float
    color: Tuple[int, int, int]
    size: int
    rot: float
    spin: float


class Confetti:
    def __init__(self) -> None:
        self.particles: List[Particle] = []

    def burst(self, x: int, y: int, count: int = 120) -> None:
        for _ in range(count):
            ang = random.uniform(-3.2, 0.2)
            spd = random.uniform(80, 420)
            self.particles.append(
                Particle(
                    x=float(x + random.randint(-40, 40)),
                    y=float(y),
                    vx=spd * random.uniform(-0.8, 0.8),
                    vy=-spd * random.uniform(0.4, 1.0),
                    life=random.uniform(1.4, 2.6),
                    color=random.choice(COLORS),
                    size=random.randint(6, 14),
                    rot=random.uniform(0, 6),
                    spin=random.uniform(-8, 8),
                )
            )

    def update(self, dt: float) -> None:
        alive: List[Particle] = []
        for p in self.particles:
            p.life -= dt
            p.vy += 520 * dt
            p.x += p.vx * dt
            p.y += p.vy * dt
            p.rot += p.spin * dt
            if p.life > 0:
                alive.append(p)
        self.particles = alive

    def draw(self, surface: pygame.Surface) -> None:
        for p in self.particles:
            alpha = max(0, min(255, int(255 * min(1.0, p.life / 0.4))))
            s = pygame.Surface((p.size * 2, p.size), pygame.SRCALPHA)
            pygame.draw.rect(s, (*p.color, alpha), s.get_rect(), border_radius=3)
            rotated = pygame.transform.rotate(s, p.rot * 20)
            surface.blit(rotated, rotated.get_rect(center=(p.x, p.y)))
