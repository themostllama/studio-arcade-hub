/**
 * KazeGiri — 3-Mode Seamless Tilt Controller
 * 1. TOUCH / KEYS (Instant zero-permission default)
 * 2. HEAD CAM (100% on-device front-camera head centroid tilt tracker, zero CDN deps)
 * 3. GYRO (DeviceOrientationEvent with iOS requestPermission support)
 */
export class TiltTracker {
  constructor({ onStance, onStatus }) {
    this.mode = "TOUCH"; // TOUCH | CAM | GYRO
    this.onStance = onStance || (() => {});
    this.onStatus = onStatus || (() => {});

    this.videoEl = null;
    this.stream = null;
    this.offCanvas = document.createElement("canvas");
    this.offCanvas.width = 64;
    this.offCanvas.height = 48;
    this.offCtx = this.offCanvas.getContext("2d", { willReadFrequently: true });
    this.rafId = null;

    this.neutralX = 0.5;
    this.neutralY = 0.45;
    this.smoothX = 0.5;
    this.smoothY = 0.45;
    this.calibSamples = 0;
    this.calibSumX = 0;
    this.calibSumY = 0;

    this.gyroNeutralBeta = null;
    this.tiltNormX = 0; // -1 (left) .. +1 (right)
    this.tiltNormY = 0; // 0 (neutral) .. +1 (duck)
    this.sensitivity = "HIGH";
    this.prevLuma = null;
    this.faceX = 0.5;
    this.faceY = 0.45;
    this._boundGyro = this._handleGyro.bind(this);
  }

  setSensitivity(level) {
    this.sensitivity = level === "MED" ? "MED" : "HIGH";
    return this.sensitivity;
  }

  recenter() {
    this.calibSamples = 0;
    this.calibSumX = 0;
    this.calibSumY = 0;
    this.gyroNeutralBeta = null;
    this.tiltNormX = 0;
    this.tiltNormY = 0;
    this.onStatus("Re-centered neutral head stance");
  }

  async setMode(nextMode) {
    this.stopSensors();
    if (nextMode === "TOUCH") {
      this.mode = "TOUCH";
      this.tiltNormX = 0;
      this.tiltNormY = 0;
      this.onStatus("Touch / Keyboard active");
      return { ok: true, mode: "TOUCH" };
    }

    if (nextMode === "CAM") {
      const ok = await this._startHeadCam();
      if (ok) {
        this.mode = "CAM";
        this.onStatus("Head-Cam Tilt active — lean Left, Right, or Duck!");
        return { ok: true, mode: "CAM" };
      }
      this.mode = "TOUCH";
      this.onStatus("Camera unavailable — using Touch / Keys");
      return { ok: false, mode: "TOUCH" };
    }

    if (nextMode === "GYRO") {
      const ok = await this._startGyro();
      if (ok) {
        this.mode = "GYRO";
        this.onStatus("Phone Gyro active — tilt Left, Right, or forward to Duck!");
        return { ok: true, mode: "GYRO" };
      }
      this.mode = "TOUCH";
      this.onStatus("Gyroscope unavailable — using Touch / Keys");
      return { ok: false, mode: "TOUCH" };
    }

    return { ok: false, mode: this.mode };
  }

  stopSensors() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
    window.removeEventListener("deviceorientation", this._boundGyro);
  }

  async _startHeadCam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 160 }, height: { ideal: 120 } },
        audio: false
      });
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      v.srcObject = this.stream;
      await v.play();
      this.videoEl = v;
      this.calibSamples = 0;
      this.calibSumX = 0;
      this.calibSumY = 0;
      this._loopHeadCam();
      return true;
    } catch {
      this.stopSensors();
      return false;
    }
  }

  _loopHeadCam() {
    if (!this.videoEl || !this.stream) return;
    const w = this.offCanvas.width;
    const h = this.offCanvas.height;
    try {
      this.offCtx.save();
      this.offCtx.scale(-1, 1);
      this.offCtx.drawImage(this.videoEl, -w, 0, w, h);
      this.offCtx.restore();

      const img = this.offCtx.getImageData(0, 0, w, h).data;
      const luma = new Float32Array(w * h);
      for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
        luma[i] = img[p] * 0.299 + img[p + 1] * 0.587 + img[p + 2] * 0.114;
      }

      // Center 65% face box ignores edge glare, windows, and car lights.
      const x0 = Math.floor(w * 0.175);
      const x1 = Math.ceil(w * 0.825);
      const y0 = Math.floor(h * 0.12);
      const y1 = Math.ceil(h * 0.88);

      let sumX = 0;
      let sumY = 0;
      let weightTotal = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = y * w + x;
          const p = idx * 4;
          const r = img[p];
          const g = img[p + 1];
          const b = img[p + 2];
          const isSkin =
            r > 70 && g > 35 && b > 18 &&
            r > g && r >= b &&
            (r - g) > 8 &&
            r < 250;
          let motion = 0;
          if (this.prevLuma) motion = Math.min(40, Math.abs(luma[idx] - this.prevLuma[idx]));
          const contrast = Math.abs(luma[idx] - (this.prevLuma ? this.prevLuma[idx] : luma[idx]));
          if (!isSkin && motion < 8) continue;
          const weight = (isSkin ? 2.2 : 0.4) + motion * 0.04 + contrast * 0.01;
          sumX += x * weight;
          sumY += y * weight;
          weightTotal += weight;
        }
      }
      this.prevLuma = luma;

      if (weightTotal > 8) {
        const cx = sumX / weightTotal / w;
        const cy = sumY / weightTotal / h;
        this.smoothX = this.smoothX * 0.72 + cx * 0.28;
        this.smoothY = this.smoothY * 0.72 + cy * 0.28;
        this.faceX = this.smoothX;
        this.faceY = this.smoothY;

        if (this.calibSamples < 16) {
          this.calibSumX += this.smoothX;
          this.calibSumY += this.smoothY;
          this.calibSamples += 1;
          this.neutralX = this.calibSumX / this.calibSamples;
          this.neutralY = this.calibSumY / this.calibSamples;
        } else {
          const dx = this.smoothX - this.neutralX;
          const dy = this.smoothY - this.neutralY;
          const xThresh = this.sensitivity === "MED" ? 0.09 : 0.06;
          const yThresh = this.sensitivity === "MED" ? 0.11 : 0.08;
          this.tiltNormX = Math.max(-1, Math.min(1, dx / xThresh));
          this.tiltNormY = Math.max(0, Math.min(1, dy / yThresh));

          if (dy > yThresh) this.onStance("duck");
          else if (dx < -xThresh) this.onStance("left");
          else if (dx > xThresh) this.onStance("right");
          else this.onStance("center");
        }
      }
    } catch {
      // Ignore transient frame read issues
    }
    this.rafId = requestAnimationFrame(() => this._loopHeadCam());
  }

  async _startGyro() {
    if (typeof window.DeviceOrientationEvent === "undefined") {
      return false;
    }
    try {
      if (typeof window.DeviceOrientationEvent.requestPermission === "function") {
        const perm = await window.DeviceOrientationEvent.requestPermission();
        if (perm !== "granted") return false;
      }
      this.gyroNeutralBeta = null;
      window.addEventListener("deviceorientation", this._boundGyro, true);
      return true;
    } catch {
      return false;
    }
  }

  _handleGyro(e) {
    if (this.mode !== "GYRO") return;
    if (e.gamma == null || e.beta == null) return;
    if (this.gyroNeutralBeta == null) {
      this.gyroNeutralBeta = e.beta;
    }
    const gamma = e.gamma; // -90..90 left/right roll
    const dBeta = e.beta - this.gyroNeutralBeta; // forward tilt to duck

    this.tiltNormX = Math.max(-1, Math.min(1, gamma / 22));
    this.tiltNormY = Math.max(0, Math.min(1, -dBeta / 20));

    if (dBeta < -16) {
      this.onStance("duck");
    } else if (gamma < -14) {
      this.onStance("left");
    } else if (gamma > 14) {
      this.onStance("right");
    } else {
      this.onStance("center");
    }
  }
}
