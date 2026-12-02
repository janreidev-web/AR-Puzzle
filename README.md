# HandSnap

Gesture-controlled AR puzzle game for kids. Capture a real-world photo with your hands, then assemble the pieces using pinches — no mouse, keyboard, or touchscreen during play.

## Run on the Web / Deploy to Vercel

HandSnap includes a browser edition built with Vite, TypeScript, HTML5 Canvas, Web Audio, and `@mediapipe/tasks-vision` so it runs client-side over HTTPS with the player's webcam (`getUserMedia`).

### Local Web Dev

```bash
npm install
npm run dev
```

### Deploy to Vercel

1. Push this repository to GitHub (or deploy directly from the repo root with `npx vercel`).
2. Vercel reads [vercel.json](vercel.json), runs `npm run build` (which copies MediaPipe WASM binaries into `public/wasm/` and fetches/copies `hand_landmarker.task` into `public/models/`, typechecks, and builds `dist/`), and serves the static app over HTTPS with the required `Permissions-Policy: camera=(self)` header.

## Run Desktop (Python)

### Requirements

- Windows, macOS, or Linux
- Python 3.10+ (3.14 is supported via `pygame-ce`)
- A webcam
- Decent lighting so both hands stay visible

### Install

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

### Run

```bash
python main.py
```

- **Esc** — back to menu (quit from the menu)
- **F11** — toggle fullscreen

Gameplay itself is hands-only: hover a button with a fingertip and **pinch** to click.

## How to play

1. Show **both hands**. Pink = left, blue = right.
2. **Pinch both hands** (thumb + index) and hold to wake the viewfinder.
3. Make an **L** with each hand. The two L-corners are opposite corners of the photo box. Move closer/farther to resize, or move together to reposition.
4. **Pinch both hands** again to snap. The last stable frame locks, then a 3-2-1 countdown, flash, and shutter.
5. Pinch **Let's Puzzle!** or **Retake**.
6. Point to hover a piece, pinch to grab, move, open fingers to drop. Close enough pieces auto-snap and lock. Both hands can hold different pieces at once.

## Difficulty

| Level | Grid |
|---|---|
| Beginner | 2×2 |
| Easy | 3×3 |
| Normal | 4×4 |
| Hard | 5×5 |
| Expert | 6×6 |

Settings: hint picture, auto-snap, optional timed challenge (goal time, no harsh countdown), sound.

Scores and best times are stored in `data/scores.json`.

## Project layout

- `src/` — browser edition (TypeScript, Canvas 2D, Web Audio, `@mediapipe/tasks-vision`)
- `scripts/prepare-assets.mjs` — syncs MediaPipe WASM and `hand_landmarker.task` for static builds
- `vercel.json` — Vercel Vite build, asset caching, and camera `Permissions-Policy` config
- `handsnap/camera.py` — webcam, mirroring, coordinate mapping (Python desktop)
- `handsnap/tracking.py` — MediaPipe two-hand landmarks + smoothing
- `handsnap/gestures.py` — pinch (scale-relative) and L-shape
- `handsnap/capture.py` — viewfinder, debounce, countdown
- `handsnap/image_processing.py` — clean crop (no UI)
- `handsnap/puzzle.py` — grid slice + shuffle
- `handsnap/interaction.py` — hover/grab/drag/drop, ownership, lock
- `handsnap/game.py` — scenes, timer, stars, celebration
