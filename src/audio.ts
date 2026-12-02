/** Procedural sound effects via Web Audio API. */

import { Settings } from "./config";

export type SoundName =
  | "click"
  | "pop"
  | "pinch"
  | "activate"
  | "tick"
  | "shutter"
  | "snap"
  | "error"
  | "star"
  | "complete"
  | "whoosh";

export class AudioEngine {
  enabled = true;
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  init(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 0.25);
    }
  }

  unlock(): void {
    if (!this.ctx) this.init();
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
  }

  sync(settings: Settings): void {
    this.enabled = settings.sound_enabled;
  }

  play(name: SoundName): void {
    if (!this.enabled) return;
    if (!this.ctx) this.init();
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    switch (name) {
      case "click":
        this.tone(ctx, now, 880, 0.08, 0.22);
        break;
      case "pop":
        this.tone(ctx, now, 520, 0.12, 0.25);
        this.tone(ctx, now, 780, 0.12, 0.12);
        break;
      case "pinch":
        this.tone(ctx, now, 640, 0.07, 0.18);
        break;
      case "activate":
        this.tone(ctx, now, 392, 0.10, 0.2);
        this.tone(ctx, now + 0.10, 523, 0.14, 0.2);
        break;
      case "tick":
        this.tone(ctx, now, 740, 0.09, 0.2);
        break;
      case "shutter":
        this.noise(ctx, now, 0.12, 0.2);
        this.tone(ctx, now, 180, 0.12, 0.15);
        break;
      case "snap":
        this.tone(ctx, now, 523, 0.10, 0.22);
        this.tone(ctx, now, 784, 0.10, 0.12);
        break;
      case "error":
        this.tone(ctx, now, 220, 0.16, 0.18);
        break;
      case "star":
        this.tone(ctx, now, 523, 0.12, 0.2);
        this.tone(ctx, now + 0.12, 659, 0.12, 0.2);
        this.tone(ctx, now + 0.24, 784, 0.18, 0.22);
        break;
      case "complete":
        this.tone(ctx, now, 392, 0.12, 0.2);
        this.tone(ctx, now + 0.12, 523, 0.12, 0.2);
        this.tone(ctx, now + 0.24, 659, 0.12, 0.2);
        this.tone(ctx, now + 0.36, 784, 0.28, 0.24);
        break;
      case "whoosh":
        this.noise(ctx, now, 0.16, 0.12);
        this.tone(ctx, now, 300, 0.16, 0.08);
        break;
    }
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private tone(
    ctx: AudioContext,
    start: number,
    freq: number,
    duration: number,
    volume: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);

    const attack = Math.min(0.01, duration / 8);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume * 0.05), start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.01);
  }

  private noise(
    ctx: AudioContext,
    start: number,
    duration: number,
    volume: number
  ): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.linearRampToValueAtTime(0.0001, start + duration);

    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(start);
    src.stop(start + duration + 0.01);
  }
}
