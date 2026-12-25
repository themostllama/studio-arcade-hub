// FeedPulse — Eye-Tracker / Gaze Mode Controller (OFF / POINTER / CAM)
// On-device lightweight head/eye centroid tracker via getUserMedia with graceful fallback to POINTER.

export class GazeController {
  constructor({ onStatus }) {
    this.mode = "POINTER"; // "OFF" | "POINTER" | "CAM"
    this.onStatus = onStatus || (() => {});
    this.targetX = 0.5;
    this.targetY = 0.5;
    this.x = 0.5;
    this.y = 0.5;

    this.stream = null;
    this.video = null;
    this.sampleCanvas = null;
    this.sampleCtx = null;
    this.camTimer = null;
    this.baseCx = 0.5;
    this.baseCy = 0.5;
    this.calibrated = false;
  }

  async setMode(nextMode) {
    const m = String(nextMode || "POINTER").toUpperCase();
    if (m === this.mode && m !== "CAM") return this.mode;

    if (this.mode === "CAM" && m !== "CAM") {
      this.stopCamera();
    }

    if (m === "CAM") {
      const ok = await this.startCamera();
      if (ok) {
        this.mode = "CAM";
        this.onStatus("CAM GAZE LIVE · MOVE HEAD/EYES");
        return "CAM";
      }
      this.mode = "POINTER";
      this.onStatus("CAM UNAVAILABLE · POINTER GAZE");
      return "POINTER";
    }

    this.mode = m === "OFF" ? "OFF" : "POINTER";
    this.onStatus(this.mode === "OFF" ? "GAZE OFF (TAP/DRAG IN EYE-LOCK)" : "POINTER GAZE ACTIVE");
    return this.mode;
  }

  cycleMode() {
    const order = ["POINTER", "CAM", "OFF"];
    const next = order[(order.indexOf(this.mode) + 1) % order.length];
    return this.setMode(next);
  }

  updatePointer(nx, ny) {
    if (this.mode === "CAM") return;
    this.targetX = Math.max(0.04, Math.min(0.96, nx));
    this.targetY = Math.max(0.04, Math.min(0.96, ny));
  }

  step(dtMs) {
    const alpha = Math.min(1, (dtMs / 1000) * 14);
    this.x += (this.targetX - this.x) * alpha;
    this.y += (this.targetY - this.y) * alpha;
    return { x: this.x, y: this.y };
  }

  async startCamera() {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 160 }, height: { ideal: 120 } },
        audio: false
      });
      this.video = document.createElement("video");
      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();

      this.sampleCanvas = document.createElement("canvas");
      this.sampleCanvas.width = 48;
      this.sampleCanvas.height = 36;
      this.sampleCtx = this.sampleCanvas.getContext("2d", { willReadFrequently: true });
      this.calibrated = false;

      this.camTimer = window.setInterval(() => this.sampleCamera(), 55);
      return true;
    } catch {
      this.stopCamera();
      return false;
    }
  }

  sampleCamera() {
    if (!this.video || !this.sampleCtx || this.video.readyState < 2) return;
    const w = this.sampleCanvas.width;
    const h = this.sampleCanvas.height;
    this.sampleCtx.drawImage(this.video, 0, 0, w, h);
    const frame = this.sampleCtx.getImageData(0, 0, w, h).data;

    let sumX = 0;
    let sumY = 0;
    let totalW = 0;

    // Weight skin-tone + foreground luminous pixels inside central crop
    for (let y = 4; y < h - 4; y++) {
      for (let x = 6; x < w - 6; x++) {
        const idx = (y * w + x) * 4;
        const r = frame[idx];
        const g = frame[idx + 1];
        const b = frame[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const skinLike = r > 70 && g > 40 && r > g * 0.95 && r > b * 1.05;
        const weight = skinLike ? lum * 2.2 : lum * 0.35;
        sumX += x * weight;
        sumY += y * weight;
        totalW += weight;
      }
    }

    if (totalW <= 0) return;
    const cx = sumX / totalW / w;
    const cy = sumY / totalW / h;

    if (!this.calibrated) {
      this.baseCx = cx;
      this.baseCy = cy;
      this.calibrated = true;
    }

    // Mirror X so turning head/eyes right moves reticle right
    const dx = (this.baseCx - cx) * 3.8;
    const dy = (cy - this.baseCy) * 3.8;
    this.targetX = Math.max(0.08, Math.min(0.92, 0.5 + dx));
    this.targetY = Math.max(0.10, Math.min(0.90, 0.5 + dy));
  }

  stopCamera() {
    if (this.camTimer) {
      clearInterval(this.camTimer);
      this.camTimer = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    this.video = null;
  }
}
