/** localStorage persistence for settings and personal records. */

import { Difficulty, DIFFICULTY_ORDER, Settings, defaultSettings } from "./config";

const SETTINGS_KEY = "handsnap_settings_v1";
const SCORES_KEY = "handsnap_scores_v1";

export interface ScoreEntry {
  difficulty: Difficulty;
  seconds: number;
  accuracy: number;
  stars: number;
  incorrect: number;
}

export interface ScoresData {
  puzzles_completed: number;
  best_times: Partial<Record<Difficulty, number>>;
  history: ScoreEntry[];
  _is_best?: boolean;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted frames.
  }
  return null;
}

function isDifficulty(val: unknown): val is Difficulty {
  return typeof val === "string" && (DIFFICULTY_ORDER as string[]).includes(val);
}

export function loadSettings(): Settings {
  const def = defaultSettings();
  const store = getStorage();
  if (!store) return def;
  try {
    const rawStr = store.getItem(SETTINGS_KEY);
    if (!rawStr) return def;
    const raw = JSON.parse(rawStr) as Record<string, unknown>;
    return {
      difficulty: isDifficulty(raw.difficulty) ? raw.difficulty : def.difficulty,
      show_reference:
        raw.show_reference !== undefined ? Boolean(raw.show_reference) : def.show_reference,
      auto_snap: raw.auto_snap !== undefined ? Boolean(raw.auto_snap) : def.auto_snap,
      timed_challenge:
        raw.timed_challenge !== undefined ? Boolean(raw.timed_challenge) : def.timed_challenge,
      sound_enabled:
        raw.sound_enabled !== undefined ? Boolean(raw.sound_enabled) : def.sound_enabled,
      fullscreen: false,
    };
  } catch {
    return def;
  }
}

export function saveSettings(settings: Settings): void {
  const store = getStorage();
  if (!store) return;
  try {
    store.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota/private-mode errors.
  }
}

export function loadScores(): ScoresData {
  const empty: ScoresData = { puzzles_completed: 0, best_times: {}, history: [] };
  const store = getStorage();
  if (!store) return empty;
  try {
    const rawStr = store.getItem(SCORES_KEY);
    if (!rawStr) return empty;
    const data = JSON.parse(rawStr) as Partial<ScoresData>;
    return {
      puzzles_completed: Number(data.puzzles_completed ?? 0),
      best_times: data.best_times && typeof data.best_times === "object" ? data.best_times : {},
      history: Array.isArray(data.history) ? data.history : [],
    };
  } catch {
    return empty;
  }
}

export function recordResult(
  difficulty: Difficulty,
  seconds: number,
  accuracy: number,
  stars: number,
  incorrect: number
): ScoresData {
  const data = loadScores();
  data.puzzles_completed = Number(data.puzzles_completed || 0) + 1;
  const prev = data.best_times[difficulty];
  const isBest = prev === undefined || seconds < Number(prev);
  if (isBest) {
    data.best_times[difficulty] = Math.round(seconds * 100) / 100;
  }
  data.history.push({
    difficulty,
    seconds: Math.round(seconds * 100) / 100,
    accuracy: Math.round(accuracy * 1000) / 1000,
    stars,
    incorrect,
  });
  data.history = data.history.slice(-50);

  const store = getStorage();
  if (store) {
    try {
      store.setItem(SCORES_KEY, JSON.stringify({
        puzzles_completed: data.puzzles_completed,
        best_times: data.best_times,
        history: data.history,
      }));
    } catch {
      // Ignore quota errors.
    }
  }
  data._is_best = isBest;
  return data;
}
