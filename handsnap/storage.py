"""JSON persistence for settings and personal records."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, Optional

from .config import Settings

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
SETTINGS_PATH = DATA_DIR / "settings.json"
SCORES_PATH = DATA_DIR / "scores.json"


def _ensure_dir() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)


def load_settings() -> Settings:
    _ensure_dir()
    if not SETTINGS_PATH.exists():
        return Settings()
    try:
        raw = json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
        return Settings(
            difficulty=raw.get("difficulty", "Normal"),
            show_reference=bool(raw.get("show_reference", True)),
            auto_snap=bool(raw.get("auto_snap", True)),
            timed_challenge=bool(raw.get("timed_challenge", False)),
            sound_enabled=bool(raw.get("sound_enabled", True)),
            fullscreen=bool(raw.get("fullscreen", True)),
        )
    except (OSError, json.JSONDecodeError, TypeError, ValueError):
        return Settings()


def save_settings(settings: Settings) -> None:
    _ensure_dir()
    SETTINGS_PATH.write_text(
        json.dumps(settings.__dict__, indent=2),
        encoding="utf-8",
    )


def load_scores() -> Dict[str, Any]:
    _ensure_dir()
    if not SCORES_PATH.exists():
        return {"puzzles_completed": 0, "best_times": {}, "history": []}
    try:
        data = json.loads(SCORES_PATH.read_text(encoding="utf-8"))
        data.setdefault("puzzles_completed", 0)
        data.setdefault("best_times", {})
        data.setdefault("history", [])
        return data
    except (OSError, json.JSONDecodeError, TypeError, ValueError):
        return {"puzzles_completed": 0, "best_times": {}, "history": []}


def record_result(
    difficulty: str,
    seconds: float,
    accuracy: float,
    stars: int,
    incorrect: int,
) -> Dict[str, Any]:
    data = load_scores()
    data["puzzles_completed"] = int(data.get("puzzles_completed", 0)) + 1
    best = data.setdefault("best_times", {})
    prev: Optional[float] = best.get(difficulty)
    is_best = prev is None or seconds < float(prev)
    if is_best:
        best[difficulty] = round(seconds, 2)
    history = data.setdefault("history", [])
    history.append(
        {
            "difficulty": difficulty,
            "seconds": round(seconds, 2),
            "accuracy": round(accuracy, 3),
            "stars": stars,
            "incorrect": incorrect,
        }
    )
    data["history"] = history[-50:]
    SCORES_PATH.write_text(json.dumps(data, indent=2), encoding="utf-8")
    data["_is_best"] = is_best
    return data
