/** Main game loop and scene orchestration for the browser. */

import { AudioEngine } from "./audio";
import { Camera, ViewMap } from "./camera";
import { CaptureController } from "./capture";
import {
  ACTIVATION_HOLD_S,
  BUTTON_HOLD_S,
  CREAM,
  DIFFICULTIES,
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
  SNAP_HOLD_S,
  SUN,
  Settings,
  WHITE,
} from "./config";
import { GestureEngine, HandGestures, HandLabel, TrackedHand } from "./gestures";
import { cropClean } from "./imageProcessing";
import { PuzzleInteraction } from "./interaction";
import { Confetti } from "./particles";
import { Puzzle, createPuzzle, puzzleComplete, puzzleTotal } from "./puzzle";
import {
  ScoresData,
  loadScores,
  loadSettings,
  recordResult,
  saveSettings,
} from "./storage";
import { HandTracker } from "./tracking";
import {
  GButton,
  RectBox,
  drawButton,
  drawHandCursors,
  drawLandmarks,
  drawProgress,
  drawPuzzle,
  drawStatusPills,
  drawText,
  drawViewfinder,
  formatTime,
  hitButton,
  roundRect,
  shadowRect,
} from "./ui";

type Scene =
  | "loading"
  | "menu"
  | "tutorial"
  | "settings"
  | "capture"
  | "preview"
  | "play"
  | "complete"
  | "no_camera";

interface LastResult {
  time: number;
  accuracy: number;
  stars: number;
  incorrect: number;
  isBest: boolean;
  best?: number;
  message: string;
}

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private settings: Settings;
  private scores: ScoresData;
  private camera = new Camera();
  private tracker: HandTracker | null = null;
  private gestures = new GestureEngine();
  private capture = new CaptureController();
  private interact = new PuzzleInteraction();
  private audio = new AudioEngine();
  private confetti = new Confetti();

  private scene: Scene = "loading";
  private loadingMessage = "Starting camera...";
  private cameraError = "";
  private w = 1280;
  private h = 720;
  private dpr = 1;
  private t = 0;
  private lastTimeMs = 0;
  private rafId: number | null = null;
  private buttonCd = 0;
  private tutorialStep = 0;
  private puzzle: Puzzle | null = null;
  private captured: HTMLCanvasElement | null = null;
  private replayImage: HTMLCanvasElement | null = null;
  private cleanFrame: HTMLCanvasElement | null = null;
  private view: ViewMap | null = null;
  private elapsed = 0;
  private timerRunning = false;
  private lastResult: LastResult | null = null;
  private flashAlpha = 0;
  private btnHold: Record<string, number> = {};
  private btnHover: Record<string, boolean> = {};
  private currentGestures: Partial<Record<HandLabel, HandGestures>> = {};
  private currentHands: Partial<Record<HandLabel, TrackedHand>> = {};
  private pointerDownInPuzzle = false;
  private initializing = false;
  private eventsAbort = new AbortController();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    this.ctx = ctx;

    this.settings = loadSettings();
    this.scores = loadScores();
    this.audio.sync(this.settings);
    this.resize();
    this.bindEvents();
  }

  start(): void {
    this.lastTimeMs = performance.now();
    const loop = (now: number) => {
      this.rafId = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0, (now - this.lastTimeMs) / 1000));
      this.lastTimeMs = now;
      try {
        this.step(dt);
      } catch (err) {
        console.error("[Game] Frame error:", err);
      }
    };
    this.rafId = requestAnimationFrame(loop);
    void this.initHardware();
  }

  destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.eventsAbort.abort();
    this.tracker?.close();
    this.camera.close();
  }

  private async initHardware(): Promise<void> {
    if (this.initializing) return;
    this.initializing = true;
    this.scene = "loading";
    this.cameraError = "";
    this.loadingMessage = "Connecting to your webcam...";

    const camRes = await this.camera.open();
    if (!camRes.ok) {
      this.cameraError =
        camRes.error || "Allow camera access in your browser and try again.";
      this.scene = "no_camera";
      this.initializing = false;
      return;
    }

    if (!this.tracker) {
      try {
        this.tracker = await HandTracker.create((msg) => {
          this.loadingMessage = msg;
        });
      } catch (err) {
        this.cameraError =
          err instanceof Error
            ? `Hand tracker failed to load: ${err.message}`
            : "Hand tracker failed to load.";
        this.camera.close();
        this.scene = "no_camera";
        this.initializing = false;
        return;
      }
    }

    this.tracker.reset();
    this.gestures.reset();
    this.scene = "menu";
    this.initializing = false;
  }

  private resize(): void {
    this.w = Math.max(320, this.canvas.clientWidth || window.innerWidth);
    this.h = Math.max(320, this.canvas.clientHeight || window.innerHeight);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.trunc(this.w * this.dpr);
    this.canvas.height = Math.trunc(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private bindEvents(): void {
    const signal = this.eventsAbort.signal;
    window.addEventListener("resize", () => this.resize(), { signal });

    window.addEventListener(
      "keydown",
      (e) => {
        this.audio.unlock();
        if (e.key === "Escape") {
          if (this.scene !== "menu" && this.scene !== "loading" && this.scene !== "no_camera") {
            this.goMenu();
          }
        } else if ((e.key === "Enter" || e.key === " ") && this.scene === "preview") {
          e.preventDefault();
          this.onButton("confirm", true);
        } else if (e.key === "F11" || (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey)) {
          if (e.key === "F11") e.preventDefault();
          void this.toggleFullscreen();
        }
      },
      { signal }
    );

    document.addEventListener(
      "fullscreenchange",
      () => {
        this.settings.fullscreen = Boolean(document.fullscreenElement);
      },
      { signal }
    );

    const toCanvasCoords = (e: PointerEvent): [number, number] => {
      const rect = this.canvas.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };

    this.canvas.addEventListener(
      "pointerdown",
      (e) => {
        this.audio.unlock();
        const [x, y] = toCanvasCoords(e);
        const buttons = this.sceneButtons();
        const hit = hitButton(buttons, x, y);
        if (hit) {
          this.audio.play("click");
          this.onButton(hit.id, true);
          return;
        }
        if (this.scene === "play" && this.puzzle) {
          if (this.interact.handlePointerDown(this.puzzle, x, y)) {
            this.pointerDownInPuzzle = true;
            this.audio.play("pinch");
          }
        }
      },
      { signal }
    );

    this.canvas.addEventListener(
      "pointermove",
      (e) => {
        const [x, y] = toCanvasCoords(e);
        if (this.pointerDownInPuzzle && this.scene === "play" && this.puzzle) {
          this.interact.handlePointerMove(this.puzzle, x, y);
        }
      },
      { signal }
    );

    const releasePointer = () => {
      if (!this.pointerDownInPuzzle) return;
      this.pointerDownInPuzzle = false;
      if (this.scene === "play" && this.puzzle) {
        const events = this.interact.handlePointerUp(this.puzzle, this.settings.auto_snap);
        if (events.drop === "lock") this.audio.play("snap");
        else if (events.drop === "miss") this.audio.play("error");
        if (puzzleComplete(this.puzzle)) {
          this.finish();
        }
      }
    };

    this.canvas.addEventListener("pointerup", releasePointer, { signal });
    this.canvas.addEventListener("pointercancel", releasePointer, { signal });
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        this.settings.fullscreen = true;
      } else {
        await document.exitFullscreen();
        this.settings.fullscreen = false;
      }
      saveSettings(this.settings);
    } catch {
      // Browsers require a direct click/key gesture for fullscreen API.
    }
  }

  private goMenu(): void {
    this.scene = "menu";
    this.capture.reset();
    this.interact.reset();
    this.puzzle = null;
    this.timerRunning = false;
    this.confetti.particles = [];
  }

  private startCapture(): void {
    this.capture.reset();
    this.captured = null;
    this.scene = "capture";
  }

  private step(dt: number): void {
    this.t += dt;
    this.buttonCd = Math.max(0, this.buttonCd - dt);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 4.1);
    this.confetti.update(dt);

    let frame: HTMLCanvasElement | null = null;
    let isNewFrame = false;
    if (this.scene !== "loading" && this.scene !== "no_camera") {
      const read = this.camera.read();
      if (read) {
        frame = read.frame;
        isNewFrame = read.isNewFrame;
        this.cleanFrame = frame;
      }
    }

    this.update(dt, frame, isNewFrame);
    this.draw(frame);
  }

  private update(
    dt: number,
    frame: HTMLCanvasElement | null,
    isNewFrame: boolean
  ): void {
    if (!frame || !this.tracker) return;

    this.view = this.camera.viewMap(this.w, this.h);
    const trackImg = this.camera.trackingImage(frame);
    const hands = this.tracker.update(trackImg, dt, isNewFrame);
    const g = this.gestures.evaluate(hands);
    this.currentGestures = g;
    this.currentHands = hands;
    const both = this.tracker.bothVisible();

    if (
      this.scene === "menu" ||
      this.scene === "tutorial" ||
      this.scene === "settings" ||
      this.scene === "preview" ||
      this.scene === "complete" ||
      this.scene === "play"
    ) {
      this.updateButtons(g, dt);
    }

    if (this.scene === "capture") {
      const prevPhase = this.capture.state.phase;
      const st = this.capture.update(g, this.view, dt, both);
      if (prevPhase !== "activating" && st.phase === "activating") {
        this.audio.play("pinch");
      }
      if (prevPhase !== "opening" && st.phase === "opening") {
        this.audio.play("pop");
      }
      if (prevPhase !== "adjusting" && st.phase === "adjusting") {
        this.audio.play("activate");
      }
      if (prevPhase !== "countdown" && st.phase === "countdown") {
        this.audio.play("tick");
      }
      if (st.phase === "countdown") {
        if (Math.trunc(st.countdown + dt) !== Math.trunc(st.countdown) && st.countdown > 0) {
          this.audio.play("tick");
        }
      }
      if (prevPhase !== "flash" && st.phase === "flash") {
        this.doSnap();
      }
      if (st.phase === "preview") {
        if (!this.captured) {
          this.doSnap();
        }
        this.scene = "preview";
      }
    } else if (this.scene === "play" && this.puzzle) {
      if (this.timerRunning) {
        this.elapsed += dt;
      }
      const events = this.interact.update(
        this.puzzle,
        g,
        this.view,
        this.settings.auto_snap,
        dt
      );
      if (events.grab_Left || events.grab_Right) {
        this.audio.play("pinch");
      }
      if (events.drop === "lock") {
        this.audio.play("snap");
      } else if (events.drop === "miss") {
        this.audio.play("error");
      }
      if (puzzleComplete(this.puzzle)) {
        this.finish();
      }
    }
  }

  private doSnap(): void {
    const st = this.capture.state;
    const rect = st.lockedRect ?? st.rect ?? [0, 0, this.w, this.h];
    if (!this.cleanFrame || !this.view) return;
    const crop = cropClean(this.cleanFrame, rect, this.view);
    if (!crop) return;
    this.captured = crop;
    this.replayImage = crop;
    this.audio.play("shutter");
    this.flashAlpha = 220 / 255;
  }

  private startPuzzle(image: HTMLCanvasElement): void {
    this.puzzle = createPuzzle(image, this.settings.difficulty, this.w, this.h);
    this.interact.reset();
    this.elapsed = 0;
    this.timerRunning = true;
    this.scene = "play";
    this.audio.play("whoosh");
  }

  private finish(): void {
    if (!this.puzzle) return;
    this.timerRunning = false;
    const total = Math.max(1, puzzleTotal(this.puzzle));
    const accuracy = Math.max(
      0.0,
      1.0 - this.puzzle.incorrect / Math.max(1, this.puzzle.incorrect + total)
    );
    const stars = this.computeStars(this.elapsed, accuracy);
    const data = recordResult(
      this.settings.difficulty,
      this.elapsed,
      accuracy,
      stars,
      this.puzzle.incorrect
    );
    this.scores = data;
    this.lastResult = {
      time: this.elapsed,
      accuracy,
      stars,
      incorrect: this.puzzle.incorrect,
      isBest: Boolean(data._is_best),
      best: data.best_times[this.settings.difficulty],
      message: ENCOURAGEMENTS[Math.floor(Math.random() * ENCOURAGEMENTS.length)],
    };
    this.scene = "complete";
    this.confetti.burst(Math.trunc(this.w / 2), Math.trunc(this.h * 0.25), 160);
    this.audio.play("complete");
  }

  private computeStars(seconds: number, accuracy: number): number {
    let expected = EXPECTED_SECONDS[this.settings.difficulty] ?? 120;
    if (this.settings.timed_challenge) {
      expected *= 0.85;
    }
    if (seconds <= expected && accuracy >= 0.8) return 3;
    if (seconds <= expected * 1.5 || accuracy >= 0.6) return 2;
    return 1;
  }

  private updateButtons(
    gestures: Partial<Record<HandLabel, HandGestures>>,
    dt: number
  ): void {
    const buttons = this.sceneButtons();
    const ids = new Set(buttons.map((b) => b.id));
    for (const key of Object.keys(this.btnHold)) {
      if (!ids.has(key)) {
        delete this.btnHold[key];
        delete this.btnHover[key];
      }
    }
    if (buttons.length === 0 || this.buttonCd > 0) return;

    for (const b of buttons) {
      this.btnHover[b.id] = false;
    }

    const pinchingIds = new Set<string>();
    if (this.view) {
      for (const label of ["Left", "Right"] as const) {
        const g = gestures[label];
        if (!g) continue;
        const handPts: [number, number][] = [];
        if (g.indexTip) {
          handPts.push(this.view.normToDisplay(g.indexTip[0], g.indexTip[1]));
        }
        if (g.pinchPoint) {
          handPts.push(this.view.normToDisplay(g.pinchPoint[0], g.pinchPoint[1]));
        }
        // Use a forgiving hit pad while pinching so fingertip curl doesn't slip off the button.
        const pad = g.pinch ? 14 : 4;
        for (const [x, y] of handPts) {
          const hit = hitButton(buttons, x, y, pad);
          if (hit) {
            this.btnHover[hit.id] = true;
            if (g.pinch) {
              pinchingIds.add(hit.id);
            }
            break;
          }
        }
      }
    }

    for (const b of buttons) {
      if (pinchingIds.has(b.id)) {
        this.btnHold[b.id] = (this.btnHold[b.id] ?? 0) + dt / BUTTON_HOLD_S;
        if (this.btnHold[b.id] >= 1.0) {
          this.btnHold[b.id] = 0.0;
          this.buttonCd = GESTURE_COOLDOWN_S;
          this.audio.play("click");
          this.onButton(b.id, false);
          break;
        }
      } else {
        this.btnHold[b.id] = Math.max(0.0, (this.btnHold[b.id] ?? 0) - dt * 2);
      }
    }
  }

  private onButton(bid: string, fromUserClick: boolean): void {
    if (bid === "play") {
      this.startCapture();
    } else if (bid === "tutorial") {
      this.tutorialStep = 0;
      this.scene = "tutorial";
    } else if (bid === "settings") {
      this.scene = "settings";
    } else if (bid === "fullscreen") {
      if (fromUserClick) {
        void this.toggleFullscreen();
      }
    } else if (bid === "retry_camera") {
      void this.initHardware();
    } else if (bid === "menu") {
      this.goMenu();
    } else if (bid === "tut_next") {
      this.tutorialStep += 1;
      if (this.tutorialStep >= 5) {
        this.scene = "menu";
      }
    } else if (bid === "tut_back") {
      this.tutorialStep = Math.max(0, this.tutorialStep - 1);
    } else if (bid.startsWith("diff_")) {
      const diff = bid.slice(5);
      if ((DIFFICULTY_ORDER as string[]).includes(diff)) {
        this.settings.difficulty = diff as Settings["difficulty"];
        saveSettings(this.settings);
      }
    } else if (bid === "toggle_ref") {
      this.settings.show_reference = !this.settings.show_reference;
      saveSettings(this.settings);
    } else if (bid === "toggle_snap") {
      this.settings.auto_snap = !this.settings.auto_snap;
      saveSettings(this.settings);
    } else if (bid === "toggle_timed") {
      this.settings.timed_challenge = !this.settings.timed_challenge;
      saveSettings(this.settings);
    } else if (bid === "toggle_sound") {
      this.settings.sound_enabled = !this.settings.sound_enabled;
      this.audio.sync(this.settings);
      saveSettings(this.settings);
    } else if (bid === "confirm") {
      const img = this.captured ?? this.cleanFrame;
      if (img) {
        this.startPuzzle(img);
      }
    } else if (bid === "retake") {
      this.startCapture();
    } else if (bid === "new") {
      this.startCapture();
    } else if (bid === "replay") {
      if (this.replayImage) {
        this.startPuzzle(this.replayImage);
      }
    }
  }

  private sceneButtons(): GButton[] {
    const w = this.w;
    const h = this.h;
    const buttons: GButton[] = [];

    if (this.scene === "menu") {
      const bw = Math.min(360, w - 48);
      const cx = Math.trunc(w / 2 - bw / 2);
      const y = Math.max(256, Math.min(Math.trunc(h * 0.40), h - 384));
      buttons.push(
        { id: "play", label: "Play", rect: { x: cx, y, w: bw, h: 74 }, color: MINT, hold: 0, hover: false },
        { id: "tutorial", label: "Tutorial", rect: { x: cx, y: y + 88, w: bw, h: 66 }, color: SKY, hold: 0, hover: false },
        { id: "settings", label: "Settings", rect: { x: cx, y: y + 166, w: bw, h: 66 }, color: LAVENDER, hold: 0, hover: false },
        {
          id: "fullscreen",
          label: this.settings.fullscreen ? "Exit Fullscreen" : "Fullscreen",
          rect: { x: cx, y: y + 244, w: bw, h: 62 },
          color: PINK,
          hold: 0,
          hover: false,
        }
      );
    } else if (this.scene === "tutorial") {
      buttons.push(
        { id: "tut_back", label: "Back", rect: { x: Math.min(80, Math.trunc(w * 0.06)), y: h - 104, w: 200, h: 64 }, color: PINK, hold: 0, hover: false },
        { id: "tut_next", label: this.tutorialStep === 4 ? "Done" : "Next", rect: { x: w - Math.min(80, Math.trunc(w * 0.06)) - 200, y: h - 104, w: 200, h: 64 }, color: MINT, hold: 0, hover: false }
      );
    } else if (this.scene === "settings") {
      buttons.push({ id: "menu", label: "Back", rect: { x: Math.min(80, Math.trunc(w * 0.06)), y: h - 98, w: 190, h: 60 }, color: PINK, hold: 0, hover: false });
      const totalRowW = Math.min(840, w - 40);
      const gap = 12;
      const chipW = Math.trunc((totalRowW - gap * 4) / 5);
      const x0 = Math.trunc(w / 2 - totalRowW / 2);
      for (let i = 0; i < DIFFICULTY_ORDER.length; i++) {
        const name = DIFFICULTY_ORDER[i];
        const col = this.settings.difficulty === name ? MINT : SKY;
        buttons.push({
          id: `diff_${name}`,
          label: name,
          rect: { x: x0 + i * (chipW + gap), y: 158, w: chipW, h: 54 },
          color: col,
          hold: 0,
          hover: false,
        });
      }
      const toggleW = Math.min(520, w - 48);
      const tx = Math.trunc(w / 2 - toggleW / 2);
      const y = 240;
      buttons.push(
        { id: "toggle_ref", label: `Hint picture: ${this.settings.show_reference ? "On" : "Off"}`, rect: { x: tx, y, w: toggleW, h: 56 }, color: PEACH, hold: 0, hover: false },
        { id: "toggle_snap", label: `Auto-snap: ${this.settings.auto_snap ? "On" : "Off"}`, rect: { x: tx, y: y + 68, w: toggleW, h: 56 }, color: PEACH, hold: 0, hover: false },
        { id: "toggle_timed", label: `Timed challenge: ${this.settings.timed_challenge ? "On" : "Off"}`, rect: { x: tx, y: y + 136, w: toggleW, h: 56 }, color: PEACH, hold: 0, hover: false },
        { id: "toggle_sound", label: `Sound: ${this.settings.sound_enabled ? "On" : "Off"}`, rect: { x: tx, y: y + 204, w: toggleW, h: 56 }, color: PEACH, hold: 0, hover: false }
      );
    } else if (this.scene === "preview") {
      const gap = Math.min(60, Math.max(20, Math.trunc(w * 0.04)));
      const leftW = Math.min(240, Math.trunc((w - 64 - gap) * 0.46));
      const rightW = Math.min(280, Math.trunc((w - 64 - gap) * 0.54));
      const startX = Math.trunc((w - (leftW + gap + rightW)) / 2);
      buttons.push(
        { id: "retake", label: "Retake", rect: { x: startX, y: h - 116, w: leftW, h: 68 }, color: PINK, hold: 0, hover: false },
        { id: "confirm", label: "Let's Puzzle!", rect: { x: startX + leftW + gap, y: h - 116, w: rightW, h: 68 }, color: MINT, hold: 0, hover: false }
      );
    } else if (this.scene === "complete") {
      const gap = Math.min(30, Math.max(12, Math.trunc(w * 0.02)));
      const bw = Math.min(230, Math.trunc((w - 48 - gap * 2) / 3));
      const startX = Math.trunc((w - (bw * 3 + gap * 2)) / 2);
      buttons.push(
        { id: "new", label: "New photo", rect: { x: startX, y: h - 108, w: bw, h: 66 }, color: SKY, hold: 0, hover: false },
        { id: "replay", label: "Play again", rect: { x: startX + bw + gap, y: h - 108, w: bw, h: 66 }, color: MINT, hold: 0, hover: false },
        { id: "menu", label: "Menu", rect: { x: startX + (bw + gap) * 2, y: h - 108, w: bw, h: 66 }, color: LAVENDER, hold: 0, hover: false }
      );
    } else if (this.scene === "play") {
      buttons.push({ id: "menu", label: "Menu", rect: { x: 24, y: 20, w: 140, h: 52 }, color: PINK, hold: 0, hover: false });
    } else if (this.scene === "capture") {
      buttons.push({ id: "menu", label: "Menu", rect: { x: 24, y: 20, w: 140, h: 52 }, color: PINK, hold: 0, hover: false });
    } else if (this.scene === "no_camera") {
      buttons.push({ id: "retry_camera", label: "Try Again", rect: { x: Math.trunc(w / 2) - 160, y: Math.trunc(h / 2) + 90, w: 320, h: 70 }, color: MINT, hold: 0, hover: false });
    }

    for (const b of buttons) {
      b.hold = this.btnHold[b.id] ?? 0;
      b.hover = this.btnHover[b.id] ?? false;
    }
    return buttons;
  }

  private draw(frame: HTMLCanvasElement | null): void {
    const ctx = this.ctx;
    ctx.fillStyle = NAVY;
    ctx.fillRect(0, 0, this.w, this.h);

    if (frame && this.view) {
      const dw = this.camera.camW * this.view.scale;
      const dh = this.camera.camH * this.view.scale;
      if (this.scene === "capture" || this.scene === "preview") {
        ctx.drawImage(frame, this.view.offsetX, this.view.offsetY, dw, dh);
      } else if (
        this.scene === "menu" ||
        this.scene === "tutorial" ||
        this.scene === "settings" ||
        this.scene === "complete" ||
        this.scene === "play"
      ) {
        ctx.save();
        ctx.globalAlpha = 70 / 255;
        ctx.drawImage(frame, this.view.offsetX, this.view.offsetY, dw, dh);
        ctx.restore();
      }
    }

    if (this.scene === "loading") {
      drawText(ctx, "title", "HandSnap", [this.w / 2, this.h / 2 - 48], WHITE, true);
      drawText(ctx, "body", this.loadingMessage, [this.w / 2, this.h / 2 + 16], CREAM, true);
    } else if (this.scene === "menu") {
      this.drawMenu(ctx);
    } else if (this.scene === "tutorial") {
      this.drawTutorial(ctx);
    } else if (this.scene === "settings") {
      this.drawSettings(ctx);
    } else if (this.scene === "capture") {
      this.drawCapture(ctx);
    } else if (this.scene === "preview") {
      this.drawPreview(ctx);
    } else if (this.scene === "play") {
      this.drawPlay(ctx);
    } else if (this.scene === "complete") {
      this.drawComplete(ctx);
    } else if (this.scene === "no_camera") {
      drawText(ctx, "title", "Camera needed", [this.w / 2, this.h / 2 - 50], WHITE, true);
      drawText(
        ctx,
        "body",
        this.cameraError || "Allow camera access and try again.",
        [this.w / 2, this.h / 2 + 16],
        CREAM,
        true
      );
    }

    if (this.flashAlpha > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 255, 255, ${this.flashAlpha})`;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.restore();
    }

    this.confetti.draw(ctx);

    if (this.scene !== "no_camera" && this.scene !== "loading" && this.view) {
      if (this.scene === "menu" || this.scene === "tutorial" || this.scene === "settings") {
        drawLandmarks(ctx, this.view, this.currentHands, 0.85);
      } else if (this.scene === "play" || this.scene === "preview") {
        drawLandmarks(ctx, this.view, this.currentHands, 0.5);
      } else if (this.scene === "capture") {
        drawLandmarks(ctx, this.view, this.currentHands, 1.0);
      }
      drawHandCursors(ctx, this.view, this.currentGestures);
      const leftOk = Boolean(this.currentHands.Left && this.currentHands.Left.visible);
      const rightOk = Boolean(this.currentHands.Right && this.currentHands.Right.visible);
      if (
        this.scene === "menu" ||
        this.scene === "capture" ||
        this.scene === "play" ||
        this.scene === "preview"
      ) {
        drawStatusPills(
          ctx,
          this.w,
          leftOk,
          rightOk,
          this.scene === "play" ? 84 : this.scene === "menu" ? 14 : 20,
          this.scene === "play"
        );
      }
    }

    if (this.tracker?.statusMessage) {
      const msgW = Math.min(480, this.w - 48);
      roundRect(ctx, { x: Math.trunc(this.w / 2 - msgW / 2), y: this.h - 44, w: msgW, h: 32 }, CREAM, 16, 0, 0.9);
      drawText(ctx, "small", this.tracker.statusMessage, [this.w / 2, this.h - 28], INK, true);
    }

    for (const b of this.sceneButtons()) {
      drawButton(ctx, b);
    }

    if (this.scene === "play" && this.w >= 980) {
      drawText(ctx, "small", "Esc menu  ·  F11 fullscreen", [this.w - 280, this.h - 28], WHITE);
    }
  }

  private drawMenu(ctx: CanvasRenderingContext2D): void {
    const bw = Math.min(760, this.w - 48);
    const banner: RectBox = {
      x: Math.trunc(this.w / 2 - bw / 2),
      y: 74,
      w: bw,
      h: 162,
    };
    shadowRect(ctx, banner, 32);
    roundRect(ctx, banner, CREAM, 32);
    drawText(ctx, "title", "HandSnap", [banner.x + banner.w / 2, banner.y + 56], INK, true);
    drawText(
      ctx,
      "body",
      "Make puzzles with your hands — pinch or click to start!",
      [banner.x + banner.w / 2, banner.y + 114],
      INK,
      true
    );
    const done = Number(this.scores.puzzles_completed || 0);
    drawText(ctx, "small", `Puzzles finished: ${done}`, [this.w / 2, this.h - 38], WHITE, true);
  }

  private drawTutorial(ctx: CanvasRenderingContext2D): void {
    const steps: [string, string][] = [
      ["Show both hands", "Hold your hands in front of the camera. Pink and blue dots mean we can see you!"],
      ["Pinch both hands", "Pinch thumb and index on BOTH hands, then open your fingers to show the camera frame."],
      ["Adjust by distance", "Move your hands closer or farther to resize the frame, or move together to reposition it."],
      ["Pinch again to snap", "Pinch both hands together to lock the frame and start the 3-2-1 countdown."],
      ["Build the puzzle", "Hover a piece for 2 seconds (or pinch) to grab it, then move it onto its matching square!"],
    ];
    const [title, body] = steps[this.tutorialStep];
    const cw = Math.min(840, this.w - 48);
    const card: RectBox = {
      x: Math.trunc(this.w / 2 - cw / 2),
      y: 72,
      w: cw,
      h: Math.min(390, this.h - 210),
    };
    shadowRect(ctx, card, 28);
    roundRect(ctx, card, CREAM, 28);
    drawText(ctx, "h", `Step ${this.tutorialStep + 1} of 5`, [card.x + card.w / 2, card.y + 44], INK, true);
    drawText(ctx, "title", title, [card.x + card.w / 2, card.y + 124], INK, true);
    this.drawWrapped(ctx, body, card.x + card.w / 2, card.y + 216, cw - 110);

    // Step indicator dots
    const dotGap = 24;
    const dotStart = card.x + card.w / 2 - ((steps.length - 1) * dotGap) / 2;
    const dotY = card.y + card.h - 34;
    for (let i = 0; i < steps.length; i++) {
      ctx.save();
      ctx.fillStyle = i === this.tutorialStep ? PEACH : LAVENDER;
      ctx.beginPath();
      ctx.arc(dotStart + i * dotGap, dotY, i === this.tutorialStep ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawWrapped(
    ctx: CanvasRenderingContext2D,
    msg: string,
    cx: number,
    y: number,
    maxW: number
  ): void {
    ctx.save();
    ctx.font = '700 26px "Segoe UI", "Nunito", system-ui, sans-serif';
    const words = msg.split(" ");
    const lines: string[] = [];
    let cur = "";
    for (const word of words) {
      const trial = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(trial).width <= maxW) {
        cur = trial;
      } else {
        if (cur) lines.push(cur);
        cur = word;
      }
    }
    if (cur) lines.push(cur);
    ctx.restore();

    for (let i = 0; i < lines.length; i++) {
      drawText(ctx, "body", lines[i], [cx, y + i * 34], INK, true);
    }
  }

  private drawSettings(ctx: CanvasRenderingContext2D): void {
    drawText(ctx, "title", "Settings", [this.w / 2, 56], WHITE, true);
    drawText(ctx, "body", "Pinch or click a button to change it", [this.w / 2, 108], CREAM, true);
  }

  private drawCapture(ctx: CanvasRenderingContext2D): void {
    const st = this.capture.state;
    const hints: Record<string, string> = {
      idle: "Pinch thumb + index on BOTH hands to start",
      activating: "Keep pinching…",
      opening: "Now open both hands to show the frame!",
      adjusting: "Move hands apart/closer to resize · Pinch both to snap!",
      countdown: "Hold still…",
      flash: "Snap!",
      preview: "",
    };
    const hint = hints[st.phase] ?? "";
    const barW = Math.min(780, this.w - 48);
    const bar: RectBox = {
      x: Math.trunc(this.w / 2 - barW / 2),
      y: this.h - 90,
      w: barW,
      h: 58,
    };
    roundRect(ctx, bar, CREAM, 20, 0, 235 / 255);
    drawText(ctx, "body", hint, [bar.x + bar.w / 2, bar.y + bar.h / 2], INK, true);

    if (st.phase === "activating") {
      const frac = Math.min(1.0, st.hold / ACTIVATION_HOLD_S);
      ctx.save();
      ctx.strokeStyle = MINT;
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(this.w / 2, 140, 40, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (st.phase === "opening") {
      const pulse = 36 + Math.sin(this.t * 6) * 4;
      ctx.save();
      ctx.strokeStyle = SUN;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(this.w / 2, 140, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (
      st.rect &&
      (st.phase === "adjusting" || st.phase === "countdown" || st.phase === "flash")
    ) {
      const [rx, ry, rw, rh] = st.rect;
      drawViewfinder(ctx, this.w, this.h, { x: rx, y: ry, w: rw, h: rh }, this.t * 3);
      if (st.phase === "adjusting" && st.hold > 0) {
        const frac = Math.min(1.0, st.hold / SNAP_HOLD_S);
        ctx.save();
        ctx.strokeStyle = SUN;
        ctx.lineWidth = 8;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(rx + rw / 2, ry + rh / 2, 42, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (st.phase === "countdown") {
      const n = Math.min(3, Math.max(1, Math.trunc(st.countdown + 0.999)));
      drawText(ctx, "huge", String(n), [this.w / 2, this.h / 2], WHITE, true);
    }
  }

  private drawPreview(ctx: CanvasRenderingContext2D): void {
    const pillBannerH = 92;
    drawText(ctx, "h", "Keep this picture?", [this.w / 2, pillBannerH], WHITE, true);
    drawText(
      ctx,
      "small",
      "Pinch or click \"Let's Puzzle!\" to start",
      [this.w / 2, pillBannerH + 34],
      CREAM,
      true
    );

    if (this.captured) {
      const topY = pillBannerH + 56;
      const bottomY = this.h - 152;
      const maxW = this.w * 0.72;
      const maxH = Math.max(120, bottomY - topY);
      const iw = this.captured.width;
      const ih = this.captured.height;
      const scale = Math.min(maxW / iw, maxH / ih);
      const dw = Math.trunc(iw * scale);
      const dh = Math.trunc(ih * scale);
      const rx = Math.trunc(this.w / 2 - dw / 2);
      const ry = Math.trunc(topY + (maxH - dh) / 2);
      const frameBox: RectBox = { x: rx - 12, y: ry - 12, w: dw + 24, h: dh + 24 };
      shadowRect(ctx, frameBox, 20);
      roundRect(ctx, frameBox, CREAM, 20);
      ctx.drawImage(this.captured, rx, ry, dw, dh);
    }
  }

  private drawPlay(ctx: CanvasRenderingContext2D): void {
    if (!this.puzzle) return;
    drawPuzzle(ctx, this.puzzle, this.settings.show_reference, this.t);
    const hud: RectBox = { x: 180, y: 18, w: Math.max(240, this.w - 210), h: 58 };
    roundRect(ctx, hud, CREAM, 18, 0, 220 / 255);
    drawText(ctx, "h", formatTime(this.elapsed), [208, 28], INK);
    const progX = 340;
    const progW = Math.min(280, Math.max(90, this.w - 690));
    drawProgress(ctx, this.puzzle.placed, puzzleTotal(this.puzzle), progX, 36, progW);
    drawText(
      ctx,
      "small",
      `${this.puzzle.placed}/${puzzleTotal(this.puzzle)} pieces`,
      [progX + progW + 20, 34],
      INK
    );
    if (this.settings.timed_challenge) {
      const exp = EXPECTED_SECONDS[this.settings.difficulty] ?? 120;
      const remain = Math.max(0, exp - this.elapsed);
      drawText(ctx, "small", `Goal ${formatTime(remain)}`, [Math.max(progX + progW + 170, this.w - 175), 34], INK);
    }
    if (this.puzzle.placed === 0) {
      drawText(
        ctx,
        "small",
        "Hover 2s or pinch to grab a piece, then move it to its matching square",
        [24, this.h - 28],
        CREAM
      );
    }
  }

  private drawComplete(ctx: CanvasRenderingContext2D): void {
    const cw = Math.min(780, this.w - 48);
    const ch = Math.min(480, Math.max(360, this.h - 196));
    const card: RectBox = {
      x: Math.trunc(this.w / 2 - cw / 2),
      y: 44,
      w: cw,
      h: ch,
    };
    shadowRect(ctx, card, 30);
    roundRect(ctx, card, CREAM, 30);
    const res = this.lastResult;
    if (!res) return;

    const cx = card.x + card.w / 2;
    drawText(ctx, "title", res.message, [cx, card.y + 46], INK, true);
    const starStr = "★".repeat(res.stars) + "☆".repeat(3 - res.stars);
    drawText(ctx, "huge", starStr, [cx, card.y + 114], SUN, true);

    const acc = (res.accuracy * 100).toFixed(0);
    const [rows, cols] = DIFFICULTIES[this.settings.difficulty] ?? [4, 4];
    let bestTxt =
      res.best !== undefined
        ? `Best: ${formatTime(res.best)}`
        : "First puzzle at this level!";
    if (res.isBest) {
      bestTxt = "New personal best!";
    }

    const contentTop = card.y + 174;
    const contentH = card.h - 198;

    if (this.puzzle && card.w >= 560) {
      // Two-column layout: framed photo on the left, non-overlapping stats & best badge on the right.
      const leftPad = 36;
      const thumbBoxW = Math.trunc(card.w * 0.40);
      const maxTw = thumbBoxW - 24;
      const maxTh = Math.max(100, contentH - 24);
      const scale = Math.min(maxTw / this.puzzle.boardW, maxTh / this.puzzle.boardH);
      const tw = Math.trunc(this.puzzle.boardW * scale);
      const th = Math.trunc(this.puzzle.boardH * scale);
      const tx = card.x + leftPad + Math.trunc((thumbBoxW - tw) / 2);
      const ty = contentTop + Math.trunc((contentH - th) / 2);

      const photoFrame: RectBox = { x: tx - 10, y: ty - 10, w: tw + 20, h: th + 20 };
      shadowRect(ctx, photoFrame, 14);
      roundRect(ctx, photoFrame, WHITE, 14);
      ctx.drawImage(this.puzzle.source, tx, ty, tw, th);

      const rightX = card.x + leftPad + thumbBoxW + Math.trunc((card.w - leftPad - thumbBoxW - 24) / 2);
      const midY = contentTop + Math.trunc(contentH / 2);

      drawText(ctx, "h", `Time  ${formatTime(res.time)}`, [rightX, midY - 68], INK, true);
      drawText(
        ctx,
        "body",
        `Accuracy ${acc}% · Misses ${res.incorrect}`,
        [rightX, midY - 22],
        INK,
        true
      );
      drawText(
        ctx,
        "small",
        `${this.settings.difficulty} (${rows}×${cols})`,
        [rightX, midY + 18],
        INK,
        true
      );

      const badgeW = Math.min(280, Math.trunc(card.w * 0.44));
      const badge: RectBox = {
        x: Math.trunc(rightX - badgeW / 2),
        y: midY + 46,
        w: badgeW,
        h: 44,
      };
      roundRect(ctx, badge, res.isBest ? SUN : MINT, 22);
      drawText(ctx, "small", bestTxt, [rightX, badge.y + badge.h / 2], INK, true);
    } else {
      // Compact stacked layout for narrow screens (no thumbnail overlap).
      drawText(ctx, "h", `Time  ${formatTime(res.time)}`, [cx, contentTop + 26], INK, true);
      drawText(ctx, "body", `Accuracy ${acc}% · Misses ${res.incorrect}`, [cx, contentTop + 74], INK, true);
      const badgeW = Math.min(300, card.w - 48);
      const badge: RectBox = {
        x: Math.trunc(cx - badgeW / 2),
        y: contentTop + 114,
        w: badgeW,
        h: 44,
      };
      roundRect(ctx, badge, res.isBest ? SUN : MINT, 22);
      drawText(ctx, "small", bestTxt, [cx, badge.y + badge.h / 2], INK, true);
    }
  }
}
