/** Two-hand tracking via MediaPipe Tasks Vision, with EMA smoothing and loss grace. */

import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { EMA_ALPHA, HAND_LOST_GRACE_S } from "./config";
import { HandLabel, LandmarkMap, TrackedHand } from "./gestures";

const LOCAL_WASM_PATH = "/wasm";
const LOCAL_MODEL_PATH = "/models/hand_landmarker.task";
const CDN_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

function emaPoints(prev: LandmarkMap, current: LandmarkMap, alpha: number): LandmarkMap {
  const out: LandmarkMap = {};
  for (const key of Object.keys(current)) {
    const idx = Number(key);
    const [x, y] = current[idx];
    if (prev[idx] !== undefined) {
      const [px, py] = prev[idx];
      out[idx] = [px + (x - px) * alpha, py + (y - py) * alpha];
    } else {
      out[idx] = [x, y];
    }
  }
  return out;
}

export class HandTracker {
  private landmarker: HandLandmarker;
  private handsState: Partial<Record<HandLabel, TrackedHand>> = {};
  private startMs = performance.now();
  private lastTs = -1;

  private constructor(landmarker: HandLandmarker) {
    this.landmarker = landmarker;
  }

  static async create(onProgress?: (msg: string) => void): Promise<HandTracker> {
    onProgress?.("Loading vision WASM runtime...");
    const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_PATH);

    const createWith = async (modelAssetPath: string, delegate: "GPU" | "CPU") =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath, delegate },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

    onProgress?.("Loading hand landmarker model...");
    try {
      const lm = await createWith(LOCAL_MODEL_PATH, "GPU");
      return new HandTracker(lm);
    } catch {
      try {
        const lm = await createWith(LOCAL_MODEL_PATH, "CPU");
        return new HandTracker(lm);
      } catch {
        const lm = await createWith(CDN_MODEL_URL, "CPU");
        return new HandTracker(lm);
      }
    }
  }

  close(): void {
    this.landmarker.close();
  }

  reset(): void {
    this.handsState = {};
  }

  update(
    trackCanvas: HTMLCanvasElement,
    dt: number,
    runInference: boolean
  ): Partial<Record<HandLabel, TrackedHand>> {
    if (!runInference) {
      return this.handsState;
    }

    let ts = Math.round(performance.now() - this.startMs);
    if (ts <= this.lastTs) {
      ts = this.lastTs + 1;
    }
    this.lastTs = ts;

    const result = this.landmarker.detectForVideo(trackCanvas, ts);
    const seen: Partial<Record<HandLabel, TrackedHand>> = {};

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

        let pts: LandmarkMap = {};
        for (let j = 0; j < landmarks.length; j++) {
          pts[j] = [landmarks[j].x, landmarks[j].y];
        }

        if (seen[label] !== undefined) {
          label = label === "Right" ? "Left" : "Right";
        }
        const prev = this.handsState[label];
        if (prev) {
          pts = emaPoints(prev.landmarks, pts, EMA_ALPHA);
        }
        seen[label] = {
          label,
          landmarks: pts,
          score,
          lostFor: 0,
          visible: true,
        };
      }
    }

    const merged: Partial<Record<HandLabel, TrackedHand>> = {};
    for (const label of ["Left", "Right"] as const) {
      const cur = seen[label];
      if (cur) {
        merged[label] = cur;
      } else {
        const old = this.handsState[label];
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

    this.handsState = merged;
    return merged;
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
