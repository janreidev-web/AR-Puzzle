import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

const WASM_SRC = join(ROOT, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const WASM_DEST = join(ROOT, "public", "wasm");

const MODEL_SRC = join(ROOT, "assets", "models", "hand_landmarker.task");
const MODEL_DEST = join(ROOT, "public", "models", "hand_landmarker.task");
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

function ensureWasm() {
  if (!existsSync(WASM_SRC)) {
    console.warn(`[prepare-assets] MediaPipe wasm directory not found at ${WASM_SRC}`);
    return;
  }
  mkdirSync(WASM_DEST, { recursive: true });
  for (const entry of readdirSync(WASM_SRC)) {
    const src = join(WASM_SRC, entry);
    const dest = join(WASM_DEST, entry);
    if (statSync(src).isFile()) {
      copyFileSync(src, dest);
    }
  }
  console.log(`[prepare-assets] Synced MediaPipe WASM files -> public/wasm/`);
}

async function ensureModel() {
  mkdirSync(dirname(MODEL_DEST), { recursive: true });
  if (existsSync(MODEL_DEST) && statSync(MODEL_DEST).size > 1000) {
    console.log(`[prepare-assets] Model already present at public/models/hand_landmarker.task`);
    return;
  }
  if (existsSync(MODEL_SRC) && statSync(MODEL_SRC).size > 1000) {
    copyFileSync(MODEL_SRC, MODEL_DEST);
    console.log(`[prepare-assets] Copied hand_landmarker.task -> public/models/`);
    return;
  }
  console.log(`[prepare-assets] Downloading hand_landmarker.task from MediaPipe CDN...`);
  const res = await fetch(MODEL_URL);
  if (!res.ok) {
    throw new Error(`Failed to download hand_landmarker.task: ${res.status} ${res.statusText}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(MODEL_DEST, buf);
  console.log(`[prepare-assets] Downloaded hand_landmarker.task (${buf.byteLength} bytes)`);
}

ensureWasm();
await ensureModel();
