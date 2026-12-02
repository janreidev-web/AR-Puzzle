"""Main game loop and scene orchestration."""

from __future__ import annotations

import random
from typing import Dict, List, Optional

import numpy as np
import pygame

from .audio import Audio
from .camera import Camera, ViewMap
from .capture import CaptureController
from .config import (
    BUTTON_HOLD_S,
    CREAM,
    DIFFICULTY_ORDER,
    ENCOURAGEMENTS,
    EXPECTED_SECONDS,
    GESTURE_COOLDOWN_S,
    INK,
    LAVENDER,
    MINT,
    NAVY,
    PEACH,
    PINK,
    SKY,
    SUN,
    TARGET_FPS,
    WHITE,
)
from .gestures import GestureEngine, HandGestures
from .image_processing import bgr_to_surface, crop_clean
from .interaction import PuzzleInteraction
from .particles import Confetti
from .puzzle import Puzzle, create_puzzle
from .storage import load_scores, load_settings, record_result, save_settings
from .tracking import HandTracker
from .ui import (
    Fonts,
    GButton,
    draw_button,
    draw_hand_cursors,
    draw_landmarks,
    draw_progress,
    draw_puzzle,
    draw_status_pills,
    draw_viewfinder,
    format_time,
    hit_button,
    round_rect,
    shadow_rect,
    text,
)

MENU = "menu"
TUTORIAL = "tutorial"
SETTINGS = "settings"
CAPTURE = "capture"
PREVIEW = "preview"
PLAY = "play"
COMPLETE = "complete"
NO_CAMERA = "no_camera"


class Game:
    def __init__(self) -> None:
        self.settings = load_settings()
        self.scores = load_scores()
        self.camera = Camera()
        self.tracker: Optional[HandTracker] = None
        self.gestures = GestureEngine()
        self.capture = CaptureController()
        self.interact = PuzzleInteraction()
        self.audio = Audio()
        self.confetti = Confetti()
        self.scene = MENU
        self.clock = pygame.time.Clock()
        self.fonts: Optional[Fonts] = None
        self.screen: Optional[pygame.Surface] = None
        self.w = 1280
        self.h = 720
        self.t = 0.0
        self.button_cd = 0.0
        self.tutorial_step = 0
        self.puzzle: Optional[Puzzle] = None
        self.piece_surfs: Dict[int, pygame.Surface] = {}
        self.ref_surf: Optional[pygame.Surface] = None
        self.preview_surf: Optional[pygame.Surface] = None
        self.captured: Optional[np.ndarray] = None
        self.elapsed = 0.0
        self.timer_running = False
        self.last_result: Dict[str, object] = {}
        self.clean_frame: Optional[np.ndarray] = None
        self.view: Optional[ViewMap] = None
        self.running = True
        self.flash_alpha = 0
        self.replay_image: Optional[np.ndarray] = None
        self._btn_hold: Dict[str, float] = {}
        self._btn_hover: Dict[str, bool] = {}
        self._gestures: Dict[str, HandGestures] = {}
        self._hands = {}

    def run(self) -> None:
        pygame.init()
        pygame.display.set_caption("HandSnap — Gesture Puzzle")
        self._set_display(self.settings.fullscreen)
        self.fonts = Fonts()
        self.audio.init()
        self.audio.sync(self.settings)

        if not self.camera.open():
            self.scene = NO_CAMERA
        else:
            try:
                self.tracker = HandTracker()
            except Exception:
                self.scene = NO_CAMERA

        while self.running:
            dt = self.clock.tick(TARGET_FPS) / 1000.0
            dt = min(dt, 0.05)
            self.t += dt
            self.button_cd = max(0.0, self.button_cd - dt)
            self._events()
            frame = self.camera.read() if self.scene != NO_CAMERA else None
            if frame is not None:
                self.clean_frame = frame
            self._update(dt, frame)
            self._draw(frame)
            pygame.display.flip()

        self._shutdown()

    def _set_display(self, fullscreen: bool) -> None:
        flags = pygame.FULLSCREEN if fullscreen else pygame.RESIZABLE
        info = pygame.display.Info()
        if fullscreen:
            self.w, self.h = info.current_w or 1280, info.current_h or 720
            self.screen = pygame.display.set_mode((self.w, self.h), flags)
        else:
            self.w, self.h = 1280, 720
            self.screen = pygame.display.set_mode((self.w, self.h), flags)
        self.settings.fullscreen = fullscreen

    def _events(self) -> None:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                self.running = False
            elif event.type == pygame.KEYDOWN:
                if event.key == pygame.K_ESCAPE:
                    if self.scene == MENU:
                        self.running = False
                    else:
                        self._go_menu()
                elif event.key == pygame.K_F11:
                    self._set_display(not self.settings.fullscreen)
                    save_settings(self.settings)
            elif event.type == pygame.VIDEORESIZE and not self.settings.fullscreen:
                self.w, self.h = event.w, event.h
                self.screen = pygame.display.set_mode((self.w, self.h), pygame.RESIZABLE)

    def _shutdown(self) -> None:
        save_settings(self.settings)
        if self.tracker:
            self.tracker.close()
        self.camera.close()
        pygame.quit()

    def _go_menu(self) -> None:
        self.scene = MENU
        self.capture.reset()
        self.interact.reset()
        self.puzzle = None
        self.timer_running = False
        self.confetti.particles.clear()

    def _start_capture(self) -> None:
        self.capture.reset()
        self.captured = None
        self.preview_surf = None
        self.scene = CAPTURE

    def _update(self, dt: float, frame: Optional[np.ndarray]) -> None:
        self.confetti.update(dt)
        if frame is None or self.tracker is None:
            return
        self.view = self.camera.view_map(self.w, self.h)
        rgb = self.camera.tracking_image(frame)
        hands = self.tracker.update(rgb, dt)
        g = self.gestures.evaluate(hands)
        self._gestures = g
        self._hands = hands
        both = self.tracker.both_visible()

        if self.scene in (MENU, TUTORIAL, SETTINGS, PREVIEW, COMPLETE, PLAY, NO_CAMERA):
            self._update_buttons(g, dt)

        if self.scene == CAPTURE:
            prev_phase = self.capture.state.phase
            st = self.capture.update(g, self.view, dt, both)
            if prev_phase != "activating" and st.phase == "activating":
                self.audio.play("pinch")
            if prev_phase != "adjusting" and st.phase == "adjusting":
                self.audio.play("activate")
            if prev_phase != "countdown" and st.phase == "countdown":
                self.audio.play("tick")
            if st.phase == "countdown":
                left = int(st.countdown) + 1
                # tick once per whole second
                if int(st.countdown + dt) != int(st.countdown) and st.countdown > 0:
                    self.audio.play("tick")
            if prev_phase != "flash" and st.phase == "flash":
                self._do_snap()
            if st.phase == "preview":
                self.scene = PREVIEW
        elif self.scene == PLAY and self.puzzle is not None:
            if self.timer_running:
                self.elapsed += dt
            events = self.interact.update(self.puzzle, g, self.view, self.settings.auto_snap, dt)
            if "grab_Left" in events or "grab_Right" in events:
                self.audio.play("pinch")
            drop = events.get("drop")
            if drop == "lock":
                self.audio.play("snap")
            elif drop == "miss":
                self.audio.play("error")
            if self.puzzle.complete:
                self._finish()

    def _do_snap(self) -> None:
        st = self.capture.state
        rect = st.locked_rect or st.rect
        if rect is None or self.clean_frame is None or self.view is None:
            return
        crop = crop_clean(self.clean_frame, rect, self.view)
        if crop is None:
            return
        self.captured = crop
        self.replay_image = crop.copy()
        self.preview_surf = bgr_to_surface(crop)
        self.audio.play("shutter")
        self.flash_alpha = 220

    def _start_puzzle(self, image: np.ndarray) -> None:
        self.puzzle = create_puzzle(image, self.settings.difficulty, self.w, self.h)
        self.piece_surfs = {p.index: bgr_to_surface(p.image) for p in self.puzzle.pieces}
        self.ref_surf = bgr_to_surface(self.puzzle.source)
        self.interact.reset()
        self.elapsed = 0.0
        self.timer_running = True
        self.scene = PLAY
        self.audio.play("whoosh")

    def _finish(self) -> None:
        if not self.puzzle:
            return
        self.timer_running = False
        total = max(1, self.puzzle.total)
        accuracy = max(0.0, 1.0 - self.puzzle.incorrect / max(1, self.puzzle.incorrect + total))
        stars = self._stars(self.elapsed, accuracy)
        data = record_result(
            self.settings.difficulty,
            self.elapsed,
            accuracy,
            stars,
            self.puzzle.incorrect,
        )
        self.scores = data
        self.last_result = {
            "time": self.elapsed,
            "accuracy": accuracy,
            "stars": stars,
            "incorrect": self.puzzle.incorrect,
            "is_best": data.get("_is_best", False),
            "best": data.get("best_times", {}).get(self.settings.difficulty),
            "message": random.choice(ENCOURAGEMENTS),
        }
        self.scene = COMPLETE
        self.confetti.burst(self.w // 2, int(self.h * 0.25), 160)
        self.audio.play("complete")

    def _stars(self, seconds: float, accuracy: float) -> int:
        expected = EXPECTED_SECONDS.get(self.settings.difficulty, 120)
        if self.settings.timed_challenge:
            expected *= 0.85
        if seconds <= expected and accuracy >= 0.8:
            return 3
        if seconds <= expected * 1.5 or accuracy >= 0.6:
            return 2
        return 1

    def _update_buttons(self, gestures: Dict[str, HandGestures], dt: float) -> None:
        buttons = self._scene_buttons()
        ids = {b.id for b in buttons}
        for key in list(self._btn_hold):
            if key not in ids:
                self._btn_hold.pop(key, None)
                self._btn_hover.pop(key, None)
        if not buttons or self.button_cd > 0:
            return
        pts = []
        pinching = False
        if self.view:
            for g in gestures.values():
                if g.index_tip:
                    pts.append(self.view.norm_to_display(*g.index_tip))
                if g.pinch:
                    pinching = True
                    if g.pinch_point:
                        pts.append(self.view.norm_to_display(*g.pinch_point))
        hovered: Optional[GButton] = None
        for b in buttons:
            self._btn_hover[b.id] = False
        for x, y in pts:
            hit = hit_button(buttons, x, y)
            if hit:
                self._btn_hover[hit.id] = True
                hovered = hit
                break
        for b in buttons:
            if hovered is not None and b.id == hovered.id and pinching:
                self._btn_hold[b.id] = self._btn_hold.get(b.id, 0.0) + dt / BUTTON_HOLD_S
                if self._btn_hold[b.id] >= 1.0:
                    self._btn_hold[b.id] = 0.0
                    self.button_cd = GESTURE_COOLDOWN_S
                    self.audio.play("click")
                    self._on_button(b.id)
                    break
            else:
                self._btn_hold[b.id] = max(0.0, self._btn_hold.get(b.id, 0.0) - dt * 2)

    def _on_button(self, bid: str) -> None:
        if bid == "play":
            self._start_capture()
        elif bid == "tutorial":
            self.tutorial_step = 0
            self.scene = TUTORIAL
        elif bid == "settings":
            self.scene = SETTINGS
        elif bid == "quit":
            self.running = False
        elif bid == "menu":
            self._go_menu()
        elif bid == "tut_next":
            self.tutorial_step += 1
            if self.tutorial_step >= 5:
                self.scene = MENU
        elif bid == "tut_back":
            self.tutorial_step = max(0, self.tutorial_step - 1)
        elif bid.startswith("diff_"):
            self.settings.difficulty = bid[5:]
            save_settings(self.settings)
        elif bid == "toggle_ref":
            self.settings.show_reference = not self.settings.show_reference
            save_settings(self.settings)
        elif bid == "toggle_snap":
            self.settings.auto_snap = not self.settings.auto_snap
            save_settings(self.settings)
        elif bid == "toggle_timed":
            self.settings.timed_challenge = not self.settings.timed_challenge
            save_settings(self.settings)
        elif bid == "toggle_sound":
            self.settings.sound_enabled = not self.settings.sound_enabled
            self.audio.sync(self.settings)
            save_settings(self.settings)
        elif bid == "confirm":
            if self.captured is not None:
                self._start_puzzle(self.captured)
        elif bid == "retake":
            self._start_capture()
        elif bid == "new":
            self._start_capture()
        elif bid == "replay":
            if self.replay_image is not None:
                self._start_puzzle(self.replay_image.copy())

    def _scene_buttons(self) -> List[GButton]:
        w, h = self.w, self.h
        buttons: List[GButton] = []
        if self.scene == MENU:
            cx, y = w // 2 - 180, int(h * 0.42)
            buttons = [
                GButton("play", "Play", pygame.Rect(cx, y, 360, 78), MINT),
                GButton("tutorial", "Tutorial", pygame.Rect(cx, y + 96, 360, 70), SKY),
                GButton("settings", "Settings", pygame.Rect(cx, y + 180, 360, 70), LAVENDER),
                GButton("quit", "Quit", pygame.Rect(cx, y + 264, 360, 64), PINK),
            ]
        elif self.scene == TUTORIAL:
            buttons = [
                GButton("tut_back", "Back", pygame.Rect(80, h - 110, 200, 64), PINK),
                GButton("tut_next", "Next", pygame.Rect(w - 280, h - 110, 200, 64), MINT),
            ]
        elif self.scene == SETTINGS:
            buttons = [GButton("menu", "Back", pygame.Rect(80, h - 110, 200, 64), PINK)]
            x0 = w // 2 - 420
            for i, name in enumerate(DIFFICULTY_ORDER):
                col = MINT if self.settings.difficulty == name else SKY
                buttons.append(GButton(f"diff_{name}", name, pygame.Rect(x0 + i * 168, 210, 156, 58), col))
            y = 320
            buttons.append(GButton("toggle_ref", f"Hint picture: {'On' if self.settings.show_reference else 'Off'}", pygame.Rect(w // 2 - 260, y, 520, 60), PEACH))
            buttons.append(GButton("toggle_snap", f"Auto-snap: {'On' if self.settings.auto_snap else 'Off'}", pygame.Rect(w // 2 - 260, y + 78, 520, 60), PEACH))
            buttons.append(GButton("toggle_timed", f"Timed challenge: {'On' if self.settings.timed_challenge else 'Off'}", pygame.Rect(w // 2 - 260, y + 156, 520, 60), PEACH))
            buttons.append(GButton("toggle_sound", f"Sound: {'On' if self.settings.sound_enabled else 'Off'}", pygame.Rect(w // 2 - 260, y + 234, 520, 60), PEACH))
        elif self.scene == PREVIEW:
            buttons = [
                GButton("retake", "Retake", pygame.Rect(w // 2 - 340, h - 130, 240, 72), PINK),
                GButton("confirm", "Let's Puzzle!", pygame.Rect(w // 2 + 40, h - 130, 280, 72), MINT),
            ]
        elif self.scene == COMPLETE:
            buttons = [
                GButton("new", "New photo", pygame.Rect(w // 2 - 400, h - 130, 230, 70), SKY),
                GButton("replay", "Play again", pygame.Rect(w // 2 - 140, h - 130, 230, 70), MINT),
                GButton("menu", "Menu", pygame.Rect(w // 2 + 120, h - 130, 230, 70), LAVENDER),
            ]
        elif self.scene == PLAY:
            buttons = [GButton("menu", "Menu", pygame.Rect(24, 20, 140, 52), PINK)]
        elif self.scene == NO_CAMERA:
            buttons = [GButton("quit", "Quit", pygame.Rect(w // 2 - 160, h // 2 + 80, 320, 70), PINK)]
        for b in buttons:
            b.hold = self._btn_hold.get(b.id, 0.0)
            b.hover = self._btn_hover.get(b.id, False)
        return buttons

    def _draw(self, frame: Optional[np.ndarray]) -> None:
        assert self.screen and self.fonts
        screen = self.screen
        fonts = self.fonts
        screen.fill(NAVY)

        cam_surf = None
        if frame is not None and self.view is not None:
            dw = int(self.camera.cam_w * self.view.scale)
            dh = int(self.camera.cam_h * self.view.scale)
            cam_surf = bgr_to_surface(frame, (dw, dh))

        gestures = self._gestures
        hands = self._hands

        if self.scene in (CAPTURE, PREVIEW) and cam_surf is not None and self.view is not None:
            screen.blit(cam_surf, (int(self.view.offset_x), int(self.view.offset_y)))
        elif self.scene in (MENU, TUTORIAL, SETTINGS, COMPLETE, PLAY) and cam_surf is not None and self.view is not None:
            faded = cam_surf.copy()
            faded.set_alpha(70)
            screen.blit(faded, (int(self.view.offset_x), int(self.view.offset_y)))

        if self.scene == MENU:
            self._draw_menu(screen, fonts)
        elif self.scene == TUTORIAL:
            self._draw_tutorial(screen, fonts)
        elif self.scene == SETTINGS:
            self._draw_settings(screen, fonts)
        elif self.scene == CAPTURE:
            self._draw_capture(screen, fonts, gestures, hands)
        elif self.scene == PREVIEW:
            self._draw_preview(screen, fonts)
        elif self.scene == PLAY:
            self._draw_play(screen, fonts)
        elif self.scene == COMPLETE:
            self._draw_complete(screen, fonts)
        elif self.scene == NO_CAMERA:
            text(screen, fonts, "title", "Camera needed", (self.w // 2, self.h // 2 - 40), WHITE, True)
            text(screen, fonts, "body", "Plug in a webcam and restart HandSnap.", (self.w // 2, self.h // 2 + 20), CREAM, True)

        if self.flash_alpha > 0:
            flash = pygame.Surface((self.w, self.h), pygame.SRCALPHA)
            flash.fill((255, 255, 255, int(self.flash_alpha)))
            screen.blit(flash, (0, 0))
            self.flash_alpha = max(0, self.flash_alpha - 35)

        self.confetti.draw(screen)

        if self.scene not in (NO_CAMERA,) and self.view is not None:
            draw_hand_cursors(screen, self.view, gestures)
            left_ok = "Left" in hands and hands["Left"].visible
            right_ok = "Right" in hands and hands["Right"].visible
            if self.scene in (CAPTURE, PLAY, PREVIEW):
                draw_status_pills(screen, fonts, left_ok, right_ok)

        for b in self._scene_buttons():
            draw_button(screen, fonts, b)

        if self.scene == PLAY:
            text(screen, fonts, "small", "Esc menu  ·  F11 fullscreen", (self.w - 280, self.h - 28), WHITE)

    def _draw_menu(self, screen: pygame.Surface, fonts: Fonts) -> None:
        banner = pygame.Rect(self.w // 2 - 380, 70, 760, 170)
        shadow_rect(screen, banner, 32)
        round_rect(screen, banner, CREAM, 32)
        text(screen, fonts, "title", "HandSnap", (banner.centerx, banner.y + 58), INK, True)
        text(screen, fonts, "body", "Make puzzles with your hands — no mouse needed!", (banner.centerx, banner.y + 118), INK, True)
        done = int(self.scores.get("puzzles_completed", 0))
        text(screen, fonts, "small", f"Puzzles finished: {done}", (self.w // 2, self.h - 40), WHITE, True)

    def _draw_tutorial(self, screen: pygame.Surface, fonts: Fonts) -> None:
        steps = [
            ("Show both hands", "Hold your hands in front of the camera. Pink and blue dots mean we can see you!"),
            ("Wake the frame", "Pinch thumb and pointer on BOTH hands until the frame wakes up."),
            ("Make an L", "Make an L with each hand. Move them to grow, shrink, or slide the picture box."),
            ("Snap!", "Pinch both hands together to take the photo. Stay still for 3-2-1."),
            ("Build the puzzle", "Point to hover, pinch to grab, move, then open your fingers to drop. Pieces snap in when they are close!"),
        ]
        title, body = steps[self.tutorial_step]
        card = pygame.Rect(self.w // 2 - 420, 80, 840, 360)
        shadow_rect(screen, card, 28)
        round_rect(screen, card, CREAM, 28)
        text(screen, fonts, "h", f"Step {self.tutorial_step + 1} of 5", (card.centerx, card.y + 40), INK, True)
        text(screen, fonts, "title", title, (card.centerx, card.y + 130), INK, True)
        self._blit_wrapped(screen, fonts, body, card.centerx, card.y + 230, 720)

    def _blit_wrapped(self, screen, fonts, msg, cx, y, max_w) -> None:
        words = msg.split()
        lines, cur = [], ""
        for word in words:
            trial = (cur + " " + word).strip()
            if fonts.body.size(trial)[0] <= max_w:
                cur = trial
            else:
                lines.append(cur)
                cur = word
        if cur:
            lines.append(cur)
        for i, line in enumerate(lines):
            text(screen, fonts, "body", line, (cx, y + i * 34), INK, True)

    def _draw_settings(self, screen: pygame.Surface, fonts: Fonts) -> None:
        text(screen, fonts, "title", "Settings", (self.w // 2, 90), WHITE, True)
        text(screen, fonts, "body", "Pinch a button to change it", (self.w // 2, 150), CREAM, True)

    def _draw_capture(self, screen: pygame.Surface, fonts: Fonts, gestures, hands) -> None:
        st = self.capture.state
        if self.view and hands:
            draw_landmarks(screen, self.view, hands)
        hint = {
            "idle": "Show both hands, then pinch with both to start",
            "activating": "Keep pinching… waking the frame",
            "adjusting": "Make L shapes to frame. Pinch both hands to snap!",
            "countdown": "Hold still…",
            "flash": "Snap!",
            "preview": "",
        }.get(st.phase, "")
        bar = pygame.Rect(self.w // 2 - 360, self.h - 92, 720, 58)
        round_rect(screen, bar, CREAM, 20, alpha=230)
        text(screen, fonts, "body", hint, (bar.centerx, bar.centery), INK, True)

        if st.phase == "activating":
            frac = min(1.0, st.hold / 0.45)
            pygame.draw.arc(screen, MINT, pygame.Rect(self.w // 2 - 40, 90, 80, 80), 0, frac * 6.28, 8)
        if st.rect and st.phase in ("adjusting", "countdown", "flash"):
            draw_viewfinder(screen, pygame.Rect(*st.rect), self.t * 3)
        if st.phase == "countdown":
            n = min(3, max(1, int(st.countdown + 0.999)))
            text(screen, fonts, "huge", str(n), (self.w // 2, self.h // 2), WHITE, True)

    def _draw_preview(self, screen: pygame.Surface, fonts: Fonts) -> None:
        if self.preview_surf:
            img = self.preview_surf
            max_w, max_h = int(self.w * 0.7), int(self.h * 0.55)
            iw, ih = img.get_size()
            scale = min(max_w / iw, max_h / ih)
            img = pygame.transform.smoothscale(img, (int(iw * scale), int(ih * scale)))
            r = img.get_rect(center=(self.w // 2, int(self.h * 0.42)))
            shadow_rect(screen, r.inflate(24, 24), 20)
            round_rect(screen, r.inflate(24, 24), CREAM, 20)
            screen.blit(img, r)
        text(screen, fonts, "h", "Keep this picture?", (self.w // 2, 48), WHITE, True)

    def _draw_play(self, screen: pygame.Surface, fonts: Fonts) -> None:
        if not self.puzzle:
            return
        draw_puzzle(screen, self.puzzle, self.settings.show_reference, self.piece_surfs, self.ref_surf, self.t)
        hud = pygame.Rect(180, 18, self.w - 210, 58)
        round_rect(screen, hud, CREAM, 18, alpha=220)
        text(screen, fonts, "h", format_time(self.elapsed), (220, 28), INK)
        draw_progress(screen, fonts, self.puzzle.placed, self.puzzle.total, 380, 36, 280)
        text(screen, fonts, "small", f"{self.puzzle.placed}/{self.puzzle.total} pieces", (680, 34), INK)
        if self.settings.timed_challenge:
            exp = EXPECTED_SECONDS.get(self.settings.difficulty, 120)
            remain = max(0, exp - self.elapsed)
            text(screen, fonts, "small", f"Goal {format_time(remain)}", (920, 34), INK)

    def _draw_complete(self, screen: pygame.Surface, fonts: Fonts) -> None:
        card = pygame.Rect(self.w // 2 - 380, 70, 760, 430)
        shadow_rect(screen, card, 30)
        round_rect(screen, card, CREAM, 30)
        res = self.last_result
        text(screen, fonts, "title", str(res.get("message", "You did it!")), (card.centerx, card.y + 50), INK, True)
        stars = int(res.get("stars", 1))
        star_str = "★" * stars + "☆" * (3 - stars)
        text(screen, fonts, "huge", star_str, (card.centerx, card.y + 150), SUN, True)
        text(screen, fonts, "h", f"Time  {format_time(float(res.get('time', 0)))}", (card.centerx, card.y + 240), INK, True)
        acc = float(res.get("accuracy", 1)) * 100
        text(screen, fonts, "body", f"Accuracy  {acc:.0f}%   ·   Misses  {res.get('incorrect', 0)}", (card.centerx, card.y + 300), INK, True)
        best = res.get("best")
        best_txt = f"Best  {format_time(float(best))}" if best is not None else "First puzzle at this level!"
        if res.get("is_best"):
            best_txt = "New personal best!"
        text(screen, fonts, "body", best_txt, (card.centerx, card.y + 350), INK, True)
        if self.puzzle and self.ref_surf:
            thumb = pygame.transform.smoothscale(self.ref_surf, (160, int(160 * self.puzzle.board_h / max(1, self.puzzle.board_w))))
            screen.blit(thumb, thumb.get_rect(center=(card.centerx, card.bottom - 40)))
