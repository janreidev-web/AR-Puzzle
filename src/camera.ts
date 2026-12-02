/** Webcam capture with mirrored frames and display coordinate mapping. */

import { TRACK_SIZE } from "./config";

export class ViewMap {
  readonly camW: number;
  readonly camH: number;
  readonly dispW: number;
  readonly dispH: number;
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;

  constructor(
    camW: number,
    camH: number,
    dispW: number,
    dispH: number,
    scale: number,
    offsetX: number,
    offsetY: number
  ) {
    this.camW = camW;
    this.camH = camH;
    this.dispW = dispW;
    this.dispH = dispH;
    this.scale = scale;
    this.offsetX = offsetX;
    this.offsetY = offsetY;
  }

  displayToCamera(x: number, y: number): [number, number] {
    const cx = (x - this.offsetX) / this.scale;
    const cy = (y - this.offsetY) / this.scale;
    return [
      Math.trunc(Math.max(0, Math.min(this.camW - 1, cx))),
      Math.trunc(Math.max(0, Math.min(this.camH - 1, cy))),
    ];
  }

  cameraToDisplay(x: number, y: number): [number, number] {
    return [x * this.scale + this.offsetX, y * this.scale + this.offsetY];
  }

  normToDisplay(nx: number, ny: number): [number, number] {
    const camX = nx * this.camW;
    const camY = ny * this.camH;
    return this.cameraToDisplay(camX, camY);
  }
}

type VideoWithRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export class Camera {
  camW = 640;
  camH = 480;
  private video: VideoWithRVFC | null = null;
  private stream: MediaStream | null = null;
  private mirrorCanvas: HTMLCanvasElement;
  private mirrorCtx: CanvasRenderingContext2D;
  private trackCanvas: HTMLCanvasElement;
  private trackCtx: CanvasRenderingContext2D;
  private hasFrame = false;
  private pendingVideoFrame = false;
  private rvfcHandle: number | null = null;
  private lastDrawMs = 0;

  constructor() {
    this.mirrorCanvas = document.createElement("canvas");
    this.mirrorCanvas.width = this.camW;
    this.mirrorCanvas.height = this.camH;
    const mCtx = this.mirrorCanvas.getContext("2d", { willReadFrequently: false });
    if (!mCtx) throw new Error("2D canvas context unavailable");
    this.mirrorCtx = mCtx;

    this.trackCanvas = document.createElement("canvas");
    this.trackCanvas.width = TRACK_SIZE[0];
    this.trackCanvas.height = TRACK_SIZE[1];
    const tCtx = this.trackCanvas.getContext("2d", { willReadFrequently: false });
    if (!tCtx) throw new Error("2D canvas context unavailable");
    this.trackCtx = tCtx;
  }

  async open(): Promise<{ ok: boolean; error?: string }> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        ok: false,
        error: "Camera API unavailable. Make sure you are on HTTPS or localhost.",
      };
    }

    this.close();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });
      this.stream = stream;

      const video = document.createElement("video") as VideoWithRVFC;
      video.playsInline = true;
      video.muted = true;
      video.autoplay = true;
      // Keep attached in the DOM with tiny non-zero opacity so browsers never throttle decoding.
      video.style.position = "fixed";
      video.style.left = "0";
      video.style.top = "0";
      video.style.width = "2px";
      video.style.height = "2px";
      video.style.opacity = "0.001";
      video.style.pointerEvents = "none";
      video.style.zIndex = "-1";
      document.body.appendChild(video);

      video.srcObject = stream;
      await video.play();

      await new Promise<void>((resolve) => {
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          resolve();
          return;
        }
        const onReady = () => {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            video.removeEventListener("loadeddata", onReady);
            video.removeEventListener("loadedmetadata", onReady);
            resolve();
          }
        };
        video.addEventListener("loadeddata", onReady);
        video.addEventListener("loadedmetadata", onReady);
        setTimeout(resolve, 2000);
      });

      this.video = video;
      this.camW = video.videoWidth || 1280;
      this.camH = video.videoHeight || 720;
      this.mirrorCanvas.width = this.camW;
      this.mirrorCanvas.height = this.camH;
      this.syncTrackCanvasSize();
      this.hasFrame = false;
      this.pendingVideoFrame = true;
      this.lastDrawMs = 0;

      if (typeof video.requestVideoFrameCallback === "function") {
        const scheduleFrame = () => {
          if (this.video !== video) return;
          this.pendingVideoFrame = true;
          this.rvfcHandle = video.requestVideoFrameCallback?.(scheduleFrame) ?? null;
        };
        this.rvfcHandle = video.requestVideoFrameCallback(scheduleFrame);
      }

      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  }

  private syncTrackCanvasSize(): void {
    const tw = TRACK_SIZE[0];
    const th = Math.max(240, Math.round((tw * this.camH) / Math.max(1, this.camW)));
    if (this.trackCanvas.width !== tw || this.trackCanvas.height !== th) {
      this.trackCanvas.width = tw;
      this.trackCanvas.height = th;
    }
  }

  /** Capture a mirrored frame from the webcam if ready. Returns the mirrored canvas. */
  read(): { frame: HTMLCanvasElement; isNewFrame: boolean } | null {
    const video = this.video;
    if (!video || video.readyState < 2 || video.videoWidth === 0) {
      return null;
    }

    if (video.videoWidth !== this.camW || video.videoHeight !== this.camH) {
      this.camW = video.videoWidth;
      this.camH = video.videoHeight;
      this.mirrorCanvas.width = this.camW;
      this.mirrorCanvas.height = this.camH;
      this.syncTrackCanvasSize();
    }

    const now = performance.now();
    const timerElapsed = now - this.lastDrawMs >= 33;
    const isNewFrame = !this.hasFrame || this.pendingVideoFrame || timerElapsed;

    if (isNewFrame) {
      this.pendingVideoFrame = false;
      this.lastDrawMs = now;
      this.hasFrame = true;
      const ctx = this.mirrorCtx;
      ctx.save();
      ctx.translate(this.camW, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, this.camW, this.camH);
      ctx.restore();
    }

    return { frame: this.mirrorCanvas, isNewFrame };
  }

  trackingImage(mirroredFrame: HTMLCanvasElement): HTMLCanvasElement {
    this.syncTrackCanvasSize();
    this.trackCtx.drawImage(
      mirroredFrame,
      0,
      0,
      this.trackCanvas.width,
      this.trackCanvas.height
    );
    return this.trackCanvas;
  }

  viewMap(dispW: number, dispH: number): ViewMap {
    const scale = Math.max(dispW / this.camW, dispH / this.camH);
    const drawW = this.camW * scale;
    const drawH = this.camH * scale;
    const ox = (dispW - drawW) / 2;
    const oy = (dispH - drawH) / 2;
    return new ViewMap(this.camW, this.camH, dispW, dispH, scale, ox, oy);
  }

  close(): void {
    if (this.video) {
      if (this.rvfcHandle !== null && typeof this.video.cancelVideoFrameCallback === "function") {
        this.video.cancelVideoFrameCallback(this.rvfcHandle);
      }
      this.rvfcHandle = null;
      this.video.pause();
      this.video.srcObject = null;
      this.video.remove();
      this.video = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.hasFrame = false;
    this.pendingVideoFrame = false;
  }
}
