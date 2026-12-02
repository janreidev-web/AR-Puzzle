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

export class Camera {
  camW = 640;
  camH = 480;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private mirrorCanvas: HTMLCanvasElement;
  private mirrorCtx: CanvasRenderingContext2D;
  private trackCanvas: HTMLCanvasElement;
  private trackCtx: CanvasRenderingContext2D;
  private lastVideoTime = -1;
  private hasFrame = false;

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
      const video = document.createElement("video");
      video.playsInline = true;
      video.muted = true;
      video.autoplay = true;
      video.srcObject = stream;
      await video.play();

      await new Promise<void>((resolve) => {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          resolve();
          return;
        }
        const onMeta = () => {
          video.removeEventListener("loadedmetadata", onMeta);
          resolve();
        };
        video.addEventListener("loadedmetadata", onMeta);
        setTimeout(resolve, 1500);
      });

      this.video = video;
      this.camW = video.videoWidth || 1280;
      this.camH = video.videoHeight || 720;
      this.mirrorCanvas.width = this.camW;
      this.mirrorCanvas.height = this.camH;
      this.lastVideoTime = -1;
      this.hasFrame = false;
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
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
    }

    const isNewFrame = video.currentTime !== this.lastVideoTime || !this.hasFrame;
    if (isNewFrame) {
      this.lastVideoTime = video.currentTime;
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
    this.trackCtx.drawImage(
      mirroredFrame,
      0,
      0,
      TRACK_SIZE[0],
      TRACK_SIZE[1]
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
      this.video.pause();
      this.video.srcObject = null;
      this.video = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.hasFrame = false;
  }
}
