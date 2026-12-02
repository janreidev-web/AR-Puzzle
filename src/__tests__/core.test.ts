import { describe, expect, it, vi } from "vitest";
import { ViewMap } from "../camera";
import { CaptureController, clampRect, frameRectFromHands } from "../capture";
import { ACTIVATION_HOLD_S, COUNTDOWN_S, FLASH_S, SNAP_HOLD_S } from "../config";
import {
  GestureEngine,
  HandGestures,
  HandLabel,
  LandmarkMap,
  TrackedHand,
  bothLShape,
  bothPinching,
} from "../gestures";
import { PuzzleInteraction } from "../interaction";
import { Puzzle, createPuzzle, puzzleComplete, puzzleTotal } from "../puzzle";
import { loadScores, loadSettings, recordResult, saveSettings } from "../storage";
import { mergeTrackedHands, smoothLandmarks } from "../tracking";
import { formatTime, hitButton } from "../ui";

function makeLHand(label: HandLabel, cx: number, cy: number, pinchDist = 0.12): TrackedHand {
  // Wrist at (cx, cy + 0.2), middle MCP (9) at (cx, cy) => handScale = 0.20
  const landmarks: LandmarkMap = {
    0: [cx, cy + 0.2],
    1: [cx + 0.03, cy + 0.16],
    2: [cx + 0.05, cy + 0.12],
    3: [cx + 0.11, cy + 0.12],
    4: [cx + 0.16, cy + 0.12],
    5: [cx, cy + 0.06],
    6: [cx, cy - 0.02],
    7: [cx, cy - 0.08],
    8: [cx, cy - 0.14],
    9: [cx, cy],
    10: [cx - 0.02, cy + 0.04],
    11: [cx - 0.02, cy + 0.06],
    12: [cx - 0.02, cy + 0.02], // curled middle (closer to MCP 9 than PIP 10)
    13: [cx - 0.05, cy + 0.02],
    14: [cx - 0.05, cy + 0.06],
    15: [cx - 0.05, cy + 0.08],
    16: [cx - 0.05, cy + 0.03], // curled ring (closer to MCP 13 than PIP 14)
    17: [cx - 0.08, cy + 0.04],
    18: [cx - 0.08, cy + 0.07],
    19: [cx - 0.08, cy + 0.09],
    20: [cx - 0.08, cy + 0.07],
  };
  if (pinchDist < 0.08) {
    // Move thumb tip close to index tip
    landmarks[4] = [landmarks[8][0] + pinchDist, landmarks[8][1]];
  }
  return { label, landmarks, score: 0.99, lostFor: 0, visible: true };
}

describe("ViewMap", () => {
  it("maps normalized coords through camera cover scaling to display and back", () => {
    const view = new ViewMap(1280, 720, 1280, 720, 1.0, 0, 0);
    expect(view.normToDisplay(0.5, 0.5)).toEqual([640, 360]);
    expect(view.displayToCamera(640, 360)).toEqual([640, 360]);

    const cover = new ViewMap(640, 480, 1280, 720, 2.0, 0, -120);
    expect(cover.normToDisplay(0.5, 0.5)).toEqual([640, 360]);
    expect(cover.displayToCamera(640, 360)).toEqual([320, 240]);
  });
});

describe("GestureEngine", () => {
  it("recognizes pinch with hysteresis and L-shape", () => {
    const engine = new GestureEngine();

    // Open L-shape hand: index pointing up, thumb pointing right (~90 deg)
    const open = makeLHand("Left", 0.3, 0.5, 0.2);
    const g1 = engine.evaluate({ Left: open });
    expect(g1.Left?.pinch).toBe(false);
    expect(g1.Left?.lShape).toBe(true);

    // Pinch on (ratio = 0.03 / 0.20 = 0.15 < 0.38)
    const pinched = makeLHand("Left", 0.3, 0.5, 0.03);
    const g2 = engine.evaluate({ Left: pinched });
    expect(g2.Left?.pinch).toBe(true);
    expect(g2.Left?.pinchJustOn).toBe(true);
    expect(g2.Left?.lShape).toBe(false);

    // Hysteresis zone (ratio = 0.085 / 0.20 = 0.425: between 0.38 and 0.52 -> stays pinched)
    const holdHyst = makeLHand("Left", 0.3, 0.5, 0.075);
    const g3 = engine.evaluate({ Left: holdHyst });
    expect(g3.Left?.pinch).toBe(true);
    expect(g3.Left?.pinchJustOn).toBe(false);

    // Release (ratio = 0.2 / 0.2 = 1.0 >= 0.52)
    const released = makeLHand("Left", 0.3, 0.5, 0.2);
    const g4 = engine.evaluate({ Left: released });
    expect(g4.Left?.pinch).toBe(false);
    expect(g4.Left?.pinchJustOff).toBe(true);
  });

  it("detects bothPinching and bothLShape", () => {
    const gPinch: Partial<Record<HandLabel, HandGestures>> = {
      Left: {
        label: "Left",
        pinch: true,
        pinchStrength: 1,
        lShape: false,
        lCorner: [0.3, 0.3],
        indexTip: [0.3, 0.3],
        pinchPoint: [0.3, 0.3],
        pinchJustOn: false,
        pinchJustOff: false,
      },
      Right: {
        label: "Right",
        pinch: true,
        pinchStrength: 1,
        lShape: false,
        lCorner: [0.7, 0.7],
        indexTip: [0.7, 0.7],
        pinchPoint: [0.7, 0.7],
        pinchJustOn: false,
        pinchJustOff: false,
      },
    };
    expect(bothPinching(gPinch)).toBe(true);
    expect(bothLShape(gPinch)).toBe(false);
  });
});

describe("CaptureController", () => {
  it("walks through activating -> opening -> adjusting -> countdown -> flash -> preview", () => {
    const ctrl = new CaptureController();
    const view = new ViewMap(1280, 720, 1280, 720, 1.0, 0, 0);
    const engine = new GestureEngine();

    const bothPinch = engine.evaluate({
      Left: makeLHand("Left", 0.25, 0.5, 0.03),
      Right: makeLHand("Right", 0.75, 0.5, 0.03),
    });

    ctrl.update(bothPinch, view, 0.15, true);
    expect(ctrl.state.phase).toBe("activating");

    // Holding pinch enters "opening" and waits for hands to open before showing frame
    ctrl.update(bothPinch, view, ACTIVATION_HOLD_S, true);
    expect(ctrl.state.phase).toBe("opening");
    expect(ctrl.state.rect).toBeNull();

    // Opening both hands shows the frame immediately
    const bothOpen = engine.evaluate({
      Left: makeLHand("Left", 0.25, 0.5, 0.2),
      Right: makeLHand("Right", 0.75, 0.5, 0.2),
    });
    ctrl.update(bothOpen, view, 0.05, true);
    expect(ctrl.state.phase).toBe("adjusting");
    expect(ctrl.state.rect).not.toBeNull();

    // Settle adjusting for > 0.15s and adjust distance
    ctrl.update(bothOpen, view, 0.2, true);

    // Pinch again to lock and capture
    const snapPinch = engine.evaluate({
      Left: makeLHand("Left", 0.25, 0.5, 0.03),
      Right: makeLHand("Right", 0.75, 0.5, 0.03),
    });
    ctrl.update(snapPinch, view, SNAP_HOLD_S + 0.05, true);
    expect(ctrl.state.phase).toBe("countdown");

    ctrl.update(snapPinch, view, COUNTDOWN_S + 0.05, true);
    expect(ctrl.state.phase).toBe("flash");

    ctrl.update(snapPinch, view, FLASH_S + 0.05, true);
    expect(ctrl.state.phase).toBe("preview");
  });

  it("scales frame height proportionally when hands adjust distance side-by-side", () => {
    const narrow = frameRectFromHands(500, 360, 780, 360, 1280, 720);
    const wide = frameRectFromHands(240, 360, 1040, 360, 1280, 720);
    expect(wide[2]).toBeGreaterThan(narrow[2]);
    expect(wide[3]).toBeGreaterThan(narrow[3]);
  });

  it("clamps viewfinder rectangle inside screen bounds with minimum size", () => {
    const r = clampRect(100, 100, 110, 110, 1280, 720);
    expect(r[2]).toBeGreaterThanOrEqual(160);
    expect(r[3]).toBeGreaterThanOrEqual(160);
    expect(r[0]).toBeGreaterThanOrEqual(0);
    expect(r[1]).toBeGreaterThanOrEqual(0);
    expect(r[0] + r[2]).toBeLessThanOrEqual(1280);
    expect(r[1] + r[3]).toBeLessThanOrEqual(720);
  });
});

describe("PuzzleInteraction", () => {
  it("grabs, drags, and auto-snaps pieces into slots", () => {
    const view = new ViewMap(1000, 1000, 1000, 1000, 1.0, 0, 0);
    const puzzle: Puzzle = {
      rows: 1,
      cols: 2,
      source: {} as HTMLCanvasElement,
      boardX: 100,
      boardY: 100,
      boardW: 200,
      boardH: 100,
      pieceW: 100,
      pieceH: 100,
      placed: 0,
      incorrect: 0,
      firstTries: 0,
      attemptsOnPiece: {},
      pieces: [
        {
          index: 0,
          row: 0,
          col: 0,
          image: {} as HTMLCanvasElement,
          x: 100,
          y: 500,
          w: 100,
          h: 100,
          slotX: 100,
          slotY: 100,
          grabbedBy: null,
          locked: false,
          hover: false,
          hoverHold: 0,
          shake: 0,
          grabDx: 0,
          grabDy: 0,
        },
        {
          index: 1,
          row: 0,
          col: 1,
          image: {} as HTMLCanvasElement,
          x: 200,
          y: 500,
          w: 100,
          h: 100,
          slotX: 200,
          slotY: 100,
          grabbedBy: null,
          locked: false,
          hover: false,
          hoverHold: 0,
          shake: 0,
          grabDx: 0,
          grabDy: 0,
        },
      ],
    };

    const interact = new PuzzleInteraction();

    // Grab piece 0 with Left hand at (150, 550) -> norm (0.15, 0.55)
    const grabEvents = interact.update(
      puzzle,
      {
        Left: {
          label: "Left",
          pinch: true,
          pinchStrength: 1,
          lShape: false,
          lCorner: null,
          indexTip: [0.15, 0.55],
          pinchPoint: [0.15, 0.55],
          pinchJustOn: true,
          pinchJustOff: false,
        },
      },
      view,
      true,
      0.016
    );
    expect(grabEvents.grab_Left).toBe("grab");
    expect(puzzle.pieces.find((p) => p.index === 0)?.grabbedBy).toBe("Left");

    // Drag piece 0 close to its slot at (150, 150) -> norm (0.15, 0.15)
    interact.update(
      puzzle,
      {
        Left: {
          label: "Left",
          pinch: true,
          pinchStrength: 1,
          lShape: false,
          lCorner: null,
          indexTip: [0.15, 0.15],
          pinchPoint: [0.15, 0.15],
          pinchJustOn: false,
          pinchJustOff: false,
        },
      },
      view,
      true,
      0.016
    );

    // Release to auto-snap
    const dropEvents = interact.update(
      puzzle,
      {
        Left: {
          label: "Left",
          pinch: false,
          pinchStrength: 0,
          lShape: false,
          lCorner: null,
          indexTip: [0.15, 0.15],
          pinchPoint: [0.15, 0.15],
          pinchJustOn: false,
          pinchJustOff: true,
        },
      },
      view,
      true,
      0.016
    );
    expect(dropEvents.drop).toBe("lock");
    expect(puzzle.placed).toBe(1);
    expect(puzzleComplete(puzzle)).toBe(false);

    // Snap piece 1 via pointer support
    expect(interact.handlePointerDown(puzzle, 250, 550)).toBe(true);
    interact.handlePointerMove(puzzle, 250, 150);
    const pDrop = interact.handlePointerUp(puzzle, true);
    expect(pDrop.drop).toBe("lock");
    expect(puzzleComplete(puzzle)).toBe(true);
  });

  it("grabs a piece after hovering for 2 seconds, moves it, and places it on the matching slot", () => {
    const view = new ViewMap(1000, 1000, 1000, 1000, 1.0, 0, 0);
    const puzzle: Puzzle = {
      rows: 1,
      cols: 1,
      source: {} as HTMLCanvasElement,
      boardX: 100,
      boardY: 100,
      boardW: 100,
      boardH: 100,
      pieceW: 100,
      pieceH: 100,
      placed: 0,
      incorrect: 0,
      firstTries: 0,
      attemptsOnPiece: {},
      pieces: [
        {
          index: 0,
          row: 0,
          col: 0,
          image: {} as HTMLCanvasElement,
          x: 100,
          y: 500,
          w: 100,
          h: 100,
          slotX: 100,
          slotY: 100,
          grabbedBy: null,
          locked: false,
          hover: false,
          hoverHold: 0,
          shake: 0,
          grabDx: 0,
          grabDy: 0,
        },
      ],
    };

    const interact = new PuzzleInteraction();
    const hoverAt = (nx: number, ny: number): Partial<Record<HandLabel, HandGestures>> => ({
      Right: {
        label: "Right",
        pinch: false,
        pinchStrength: 0,
        lShape: false,
        lCorner: null,
        indexTip: [nx, ny],
        pinchPoint: [nx, ny],
        pinchJustOn: false,
        pinchJustOff: false,
      },
    });

    // Hover for 1.0s -> not grabbed yet, progress is ~0.5
    const ev1 = interact.update(puzzle, hoverAt(0.15, 0.55), view, true, 1.0);
    expect(ev1.grab_Right).toBeUndefined();
    expect(puzzle.pieces[0].hover).toBe(true);
    expect(puzzle.pieces[0].hoverHold).toBeCloseTo(0.5, 2);
    expect(puzzle.pieces[0].grabbedBy).toBeNull();

    // Hover another 1.05s (total 2.05s >= 2.0s) -> automatically grabbed!
    const ev2 = interact.update(puzzle, hoverAt(0.15, 0.55), view, true, 1.05);
    expect(ev2.grab_Right).toBe("grab");
    expect(puzzle.pieces[0].grabbedBy).toBe("Right");

    // Move halfway toward slot -> piece moves with finger, stays grabbed
    const ev3 = interact.update(puzzle, hoverAt(0.15, 0.35), view, true, 0.05);
    expect(puzzle.pieces[0].y).toBeCloseTo(300, 1);
    expect(puzzle.pieces[0].locked).toBe(false);
    expect(ev3.drop).toBeUndefined();

    // Move onto matching slot (150, 150) -> placed and locked automatically
    const ev4 = interact.update(puzzle, hoverAt(0.15, 0.15), view, true, 0.05);
    expect(ev4.drop).toBe("lock");
    expect(puzzle.pieces[0].locked).toBe(true);
    expect(puzzle.pieces[0].x).toBe(100);
    expect(puzzle.pieces[0].y).toBe(100);
    expect(puzzleComplete(puzzle)).toBe(true);
  });
});

describe("Storage and UI helpers", () => {
  it("handles missing localStorage gracefully and formats times", () => {
    const s = loadSettings();
    expect(s.difficulty).toBe("Normal");
    saveSettings(s);
    const scores = loadScores();
    expect(scores.puzzles_completed).toBe(0);
    const updated = recordResult("Easy", 42.5, 0.9, 3, 1);
    expect(updated.puzzles_completed).toBe(1);
    expect(updated.best_times.Easy).toBe(42.5);
    expect(updated._is_best).toBe(true);

    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(75)).toBe("01:15");
    const btns = [
      { id: "play", label: "Play", rect: { x: 10, y: 20, w: 100, h: 50 }, color: "#fff", hold: 0, hover: false },
    ];
    expect(hitButton(btns, 50, 40)?.id).toBe("play");
    expect(hitButton(btns, 2, 20, 12)?.id).toBe("play");
  });

  it("createPuzzle builds aligned board and non-empty tray pieces", () => {
    const fakeCtx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low",
      drawImage: vi.fn(),
    };
    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => fakeCtx,
      }),
    });

    const inputImg = { width: 640, height: 480 } as HTMLCanvasElement;
    const puzzle = createPuzzle(inputImg, "Easy", 1280, 720);
    expect(puzzle.rows).toBe(3);
    expect(puzzle.cols).toBe(3);
    expect(puzzleTotal(puzzle)).toBe(9);
    expect(puzzle.pieces).toHaveLength(9);
    expect(puzzle.boardW % puzzle.cols).toBe(0);
    expect(puzzle.boardH % puzzle.rows).toBe(0);
    for (const piece of puzzle.pieces) {
      expect(piece.w).toBeGreaterThanOrEqual(24);
      expect(piece.h).toBeGreaterThanOrEqual(24);
      expect(piece.x).toBeGreaterThanOrEqual(14);
      expect(piece.y).toBeGreaterThan(puzzle.boardY);
    }

    vi.unstubAllGlobals();
  });
});

describe("Hand tracking stability", () => {
  it("keeps left/right hand identity locked by proximity when MediaPipe handedness flickers", () => {
    const leftPts = makeLHand("Left", 0.2, 0.5).landmarks;
    const rightPts = makeLHand("Right", 0.8, 0.5).landmarks;

    // Frame 1: normal labels
    const s1 = mergeTrackedHands(
      {},
      [
        { label: "Left", score: 0.95, landmarks: leftPts },
        { label: "Right", score: 0.95, landmarks: rightPts },
      ],
      0.033
    );
    expect(s1.Left?.landmarks[0][0]).toBeCloseTo(0.2, 2);
    expect(s1.Right?.landmarks[0][0]).toBeCloseTo(0.8, 2);

    // Frame 2: MediaPipe accidentally flips both labels to "Right" while hands moved slightly
    const leftMoved = makeLHand("Left", 0.22, 0.5).landmarks;
    const rightMoved = makeLHand("Right", 0.78, 0.5).landmarks;
    const s2 = mergeTrackedHands(
      s1,
      [
        { label: "Right", score: 0.6, landmarks: leftMoved },
        { label: "Right", score: 0.9, landmarks: rightMoved },
      ],
      0.033
    );
    expect(s2.Left?.landmarks[0][0]).toBeLessThan(0.3);
    expect(s2.Right?.landmarks[0][0]).toBeGreaterThan(0.7);
  });

  it("snaps immediately on large jumps and adapts smoothing speed for fast hand motion", () => {
    const prev = makeLHand("Left", 0.2, 0.5).landmarks;
    const fastMove = makeLHand("Left", 0.3, 0.5).landmarks; // +0.10 wrist delta (smooths aggressively)
    const smoothed = smoothLandmarks(prev, fastMove);
    expect(smoothed[0][0]).toBeGreaterThan(0.28);

    const jumped = makeLHand("Left", 0.7, 0.5).landmarks; // +0.50 jump (resets instead of dragging)
    const snapped = smoothLandmarks(prev, jumped);
    expect(snapped[0][0]).toBe(0.7);
  });
});
