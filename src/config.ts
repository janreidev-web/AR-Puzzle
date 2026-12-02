/** Colors, timing constants, and difficulty tables. */

export const CREAM = "#FFF6E5";
export const SKY = "#7EC8E3";
export const PEACH = "#FFB347";
export const MINT = "#98D8AA";
export const PINK = "#F7A8B8";
export const LAVENDER = "#C3B1E1";
export const SUN = "#FFDD59";
export const CORAL = "#FF7070";
export const NAVY = "#2A365C";
export const WHITE = "#FFFFFF";
export const INK = "#2E3454";

export type Difficulty = "Beginner" | "Easy" | "Normal" | "Hard" | "Expert";

export const DIFFICULTIES: Record<Difficulty, [number, number]> = {
  Beginner: [2, 2],
  Easy: [3, 3],
  Normal: [4, 4],
  Hard: [5, 5],
  Expert: [6, 6],
};

export const EXPECTED_SECONDS: Record<Difficulty, number> = {
  Beginner: 30,
  Easy: 60,
  Normal: 120,
  Hard: 180,
  Expert: 300,
};

export const DIFFICULTY_ORDER: Difficulty[] = [
  "Beginner",
  "Easy",
  "Normal",
  "Hard",
  "Expert",
];

export interface Settings {
  difficulty: Difficulty;
  show_reference: boolean;
  auto_snap: boolean;
  timed_challenge: boolean;
  sound_enabled: boolean;
  fullscreen: boolean;
}

export function defaultSettings(): Settings {
  return {
    difficulty: "Normal",
    show_reference: true,
    auto_snap: true,
    timed_challenge: false,
    sound_enabled: true,
    fullscreen: false,
  };
}

// Gesture thresholds (relative to hand scale)
export const PINCH_ON = 0.38;
export const PINCH_OFF = 0.52;
export const L_ANGLE_MIN = 50.0;
export const L_ANGLE_MAX = 130.0;
export const FINGER_EXTEND_RATIO = 1.12;
export const FINGER_CURL_RATIO = 0.95;

// Timing
export const ACTIVATION_HOLD_S = 0.45;
export const SNAP_HOLD_S = 0.35;
export const BUTTON_HOLD_S = 0.40;
export const COUNTDOWN_S = 3.0;
export const FLASH_S = 0.18;
export const GESTURE_COOLDOWN_S = 0.55;
export const HAND_LOST_GRACE_S = 0.45;
export const EMA_ALPHA = 0.38;

// Capture
export const MIN_FRAME_FRAC = 0.18;
export const MIN_FRAME_PX = 160;

// Puzzle
export const SNAP_FRAC = 0.38;
export const HOVER_PAD = 8;
export const HOVER_GRAB_S = 2.0;

export const TARGET_FPS = 30;
export const TRACK_SIZE: [number, number] = [640, 480];

export const ENCOURAGEMENTS = [
  "You did it!",
  "Amazing work!",
  "Super star!",
  "What a puzzle pro!",
  "Brilliant brain!",
  "High five!",
];
