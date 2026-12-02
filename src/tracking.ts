/** Two-hand tracking via MediaPipe Tasks Vision, with proximity identity lock, adaptive EMA, and CPU fallback. */

import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { EMA_ALPHA, HAND_LOST_GRACE_S } from "./config";
import { HandLabel, LandmarkMap, TrackedHand } from "./gestures";

const LOCAL_WASM_PATH = "/wasm";
const CDN_WASM_PATH = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const LOCAL_MODEL_PATH = "/models/hand_landmarker.task";
const CDN_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

export interface RawDetectedHand {
  /** Predicted label in mirrored viewer coordinates ("Left" or "Right"). */
  label: HandLabel;
  score: number;
  landmarks: LandmarkMap;
}

function wristDist(a: LandmarkMap, b: LandmarkMap): number {
  const wa = a[0] ?? a[9];
  const wb = b[0] ?? b[9];
  if (!wa || !wb) return Infinity;
  return Math.hypot(wa[0] - wb[0], wa[1] - wb[1]);
}

/**
 * Velocity-adaptive EMA: steady when still to suppress jitter, fast when moving to eliminate bone lag.
 * Resets immediately if the hand jumped far (e.g. re-entry or reassignment).
 */
export function smoothLandmarks(
  prev: LandmarkMap,
  current: LandmarkMap,
  baseAlpha = EMA_ALPHA
): LandmarkMap {
  if (wristDist(prev, current) > 0.25) {
    return current;
  }
  const out: LandmarkMap = {};
  for (const key of Object.keys(current)) {
    const idx = Number(key);
    const [x, y] = current[idx];
    if (prev[idx] !== undefined) {
      const [px, py] = prev[idx];
      const delta = Math.hypot(x - px, y - py);
      // Ramp alpha from baseAlpha (when still) up to 0.90 (fast motion).
      const speedFactor = Math.min(1, delta / 0.035);
      const alpha = Math.max(baseAlpha, 0.45 + speedFactor * 0.45);
      out[idx] = [px + (x - px) * alpha, py + (y - py) * alpha];
    } else {
      out[idx] = [x, y];
    }
  }
  return out;
}

/**
 * Assign detections stably to "Left"/"Right" using spatial proximity to prior hands
 * (preventing handedness classifier flickers from swapping left/right bones across the screen).
 */
export function mergeTrackedHands(
  prevState: Partial<Record<HandLabel, TrackedHand>>,
  detections: RawDetectedHand[],
  dt: number
): Partial<Record<HandLabel, TrackedHand>> {
  const assigned: Partial<Record<HandLabel, RawDetectedHand>> = {};
  const remaining = [...detections];

  // 1. Lock onto previously tracked hands by wrist proximity when reasonably close.
  const pairs: { label: HandLabel; detIdx: number; dist: number }[] = [];
  for (const label of ["Left", "Right"] as const) {
    const prev = prevState[label];
    if (!prev) continue;
    for (let i = 0; i < remaining.length; i++) {
      const d = wristDist(prev.landmarks, remaining[i].landmarks);
      if (d < 0.25) {
        pairs.push({ label, detIdx: i, dist: d });
      }
    }
  }
  pairs.sort((a, b) => a.dist - b.dist);

  const usedDet = new Set<number>();
  for (const p of pairs) {
    if (assigned[p.label] || usedDet.has(p.detIdx)) continue;
    assigned[p.label] = remaining[p.detIdx];
    usedDet.add(p.detIdx);
  }

  // 2. Assign any remaining new detections using predicted label (or x-position if two hands collide on label).
  const leftovers = remaining.filter((_, i) => !usedDet.has(i));
  if (leftovers.length === 2 && !assigned.Left && !assigned.Right) {
    if (leftovers[0].label !== leftovers[1].label) {
      assigned[leftovers[0].label] = leftovers[0];
      assigned[leftovers[1].label] = leftovers[1];
    } else {
      const sorted = [...leftovers].sort(
        (a, b) => (a.landmarks[0]?.[0] ?? 0.5) - (b.landmarks[0]?.[0] ?? 0.5)
      );
      assigned.Left = sorted[0];
      assigned.Right = sorted[1];
    }
  } else {
    for (const det of leftovers) {
      let label = det.label;
      if (assigned[label]) {
        label = label === "Right" ? "Left" : "Right";
      }
      if (!assigned[label]) {
        assigned[label] = det;
      }
    }
  }

  // 3. Smooth visible detections and apply brief loss grace for missing hands.
  const merged: Partial<Record<HandLabel, TrackedHand>> = {};
  for (const label of ["Left", "Right"] as const) {
    const cur = assigned[label];
    if (cur) {
      const prev = prevState[label];
      const pts = prev ? smoothLandmarks(prev.landmarks, cur.landmarks) : cur.landmarks;
      merged[label] = {
        label,
        landmarks: pts,
        score: cur.score,
        lostFor: 0,
        visible: true,
      };
    } else {
      const old = prevState[label];
      if (old) {
        const lost = old.lostFor + dt;
        if (lost < HAND_LOST_GRACE_S) {
          merged[label] = {
            label,
            landmarks: old.landmarks,
            score: old.score * 0.85,
            lostFor: lost,
            visible: false,
          };
        }
      }
    }
  }

  return merged;
}

async function createLandmarkerInstance(
  delegate: "GPU" | "CPU",
  wasmBasePath: string,
  modelAssetPath: string
): Promise<HandLandmarker> {
  const vision = await FilesetResolver.forVisionTasks(wasmBasePath);
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath, delegate },
    runningMode: "VIDEO",
    numHands: 2,
    minHandDetectionConfidence: 0.45,
    minHandPresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  });
}

async function initWithFallbacks(
  preferDelegate: "GPU" | "CPU",
  onProgress?: (msg: string) => void
): Promise<{ landmarker: HandLandmarker; delegate: "GPU" | "CPU"; wasmPath: string; modelPath: string }> {
  const delegates: ("GPU" | "CPU")[] = preferDelegate === "GPU" ? ["GPU", "CPU"] : ["CPU"];
  const wasmPaths = [LOCAL_WASM_PATH, CDN_WASM_PATH];
  const modelPaths = [LOCAL_MODEL_PATH, CDN_MODEL_URL];

  let lastErr: unknown = null;
  for (const wasmPath of wasmPaths) {
    for (const modelPath of modelPaths) {
      for (const delegate of delegates) {
        try {
          onProgress?.(`Loading hand tracker (${delegate})...`);
          const landmarker = await createLandmarkerInstance(delegate, wasmPath, modelPath);
          return { landmarker, delegate, wasmPath, modelPath };
        } catch (err) {
          lastErr = err;
          console.warn(`[HandTracker] Failed (${delegate}, ${wasmPath}, ${modelPath}):`, err);
        }
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Could not initialize HandLandmarker");
}

export class HandTracker {
  private landmarker: HandLandmarker | null;
  private delegate: "GPU" | "CPU";
  private wasmPath: string;
  private modelPath: string;
  private handsState: Partial<Record<HandLabel, TrackedHand>> = {};
  private lastTs = 0;
  private recovering = false;
  statusMessage: string | null = null;

  private constructor(
    landmarker: HandLandmarker,
    delegate: "GPU" | "CPU",
    wasmPath: string,
    modelPath: string
  ) {
    this.landmarker = landmarker;
    this.delegate = delegate;
    this.wasmPath = wasmPath;
    this.modelPath = modelPath;
  }

  static async create(onProgress?: (msg: string) => void): Promise<HandTracker> {
    onProgress?.("Loading vision WASM runtime...");
    const { landmarker, delegate, wasmPath, modelPath } = await initWithFallbacks("GPU", onProgress);
    return new HandTracker(landmarker, delegate, wasmPath, modelPath);
  }

  close(): void {
    this.landmarker?.close();
    this.landmarker = null;
  }

  reset(): void {
    this.handsState = {};
  }

  private async fallbackToCpu(): Promise<void> {
    if (this.recovering || this.delegate === "CPU") return;
    this.recovering = true;
    this.statusMessage = "Switching hand tracker to CPU mode...";
    try {
      this.landmarker?.close();
      this.landmarker = null;
      const lm = await createLandmarkerInstance("CPU", this.wasmPath, this.modelPath);
      this.landmarker = lm;
      this.delegate = "CPU";
      this.lastTs = Math.max(this.lastTs, Math.round(performance.now()));
      this.statusMessage = null;
    } catch (err) {
      console.error("[HandTracker] CPU fallback failed:", err);
      this.statusMessage = "Hand tracking error — reload page to retry";
    } finally {
      this.recovering = false;
    }
  }

  update(
    trackCanvas: HTMLCanvasElement,
    dt: number,
    runInference: boolean
  ): Partial<Record<HandLabel, TrackedHand>> {
    if (!runInference || !this.landmarker || this.recovering) {
      return this.handsState;
    }

    let ts = Math.max(1, Math.round(performance.now()));
    if (ts <= this.lastTs) {
      ts = this.lastTs + 1;
    }
    this.lastTs = ts;

    let result;
    try {
      result = this.landmarker.detectForVideo(trackCanvas, ts);
    } catch (err) {
      console.warn("[HandTracker] detectForVideo failed:", err);
      if (this.delegate === "GPU") {
        void this.fallbackToCpu();
      }
      return this.handsState;
    }

    const detections: RawDetectedHand[] = [];
    if (result.landmarks && result.landmarks.length > 0) {
      for (let i = 0; i < result.landmarks.length; i++) {
        const landmarks = result.landmarks[i];
        let label: HandLabel = "Right";
        let score = 1.0;
        const handednessArr = result.handedness?.[i];
        if (handednessArr && handednessArr.length > 0) {
          const cat = handednessArr[0];
          const name = cat.categoryName || cat.displayName || "Right";
          // Frame is mirrored; MediaPipe reports subject's original handedness.
          // Swap labels so they match the player's mirrored view.
          const raw: HandLabel = name.toLowerCase().startsWith("left") ? "Left" : "Right";
          label = raw === "Left" ? "Right" : "Left";
          score = Number(cat.score ?? 1.0);
        }

        const pts: LandmarkMap = {};
        for (let j = 0; j < landmarks.length; j++) {
          pts[j] = [landmarks[j].x, landmarks[j].y];
        }
        detections.push({ label, score, landmarks: pts });
      }
    }

    this.handsState = mergeTrackedHands(this.handsState, detections, dt);
    return this.handsState;
  }

  bothVisible(): boolean {
    return Boolean(
      this.handsState.Left &&
        this.handsState.Right &&
        this.handsState.Left.visible &&
        this.handsState.Right.visible
    );
  }
}
