import type { CarModelSpec } from './types';

function createSoftClipCurve(amount = 1.9, samples = 512): Float32Array<ArrayBuffer> {
  const buf = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buf);
  const norm = Math.tanh(amount);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * amount) / norm;
  }
  return curve;
}

function createPinkNoiseBuffer(ctx: AudioContext, seconds = 2.0): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return buf;
}

function createWhiteNoiseBuffer(ctx: AudioContext, seconds = 1.4): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);
  for (let i = 0; i < len; i++) out[i] = Math.random() * 2 - 1;
  return buf;
}

interface VoiceProfile {
  idleHz: number;
  redlineHz: number;
  subRatio: number;
  hasTurbo: boolean;
}

function getProfile(family: CarModelSpec['engineFamily']): VoiceProfile {
  switch (family) {
    case 'rb26':
      return { idleHz: 54, redlineHz: 215, subRatio: 0.5, hasTurbo: true };
    case '13b':
      return { idleHz: 78, redlineHz: 295, subRatio: 0.5, hasTurbo: true };
    case 'vtec':
      return { idleHz: 62, redlineHz: 255, subRatio: 0.5, hasTurbo: false };
    case 'sr20':
    default:
      return { idleHz: 56, redlineHz: 218, subRatio: 0.5, hasTurbo: true };
  }
}

/**
 * Clean Single-Voice JDM Engine Audio Synthesizer (Web Audio API)
 * - Strictly ONE AudioContext & ONE active engine voice (zero doubling / chorus clash!)
 * - Clean single sawtooth + warm sub-octave body -> dynamic LPF -> gentle soft-clip
 * - Keeps smooth Turbo Spool whistle (>3,500 RPM) & Blow-Off Valve ("stututu / psshh")
 * - Keeps dynamic pink-noise tire screech & wind rush
 */
export class EngineRevAudio {
  private ctx: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private whiteBuf: AudioBuffer | null = null;
  private pinkBuf: AudioBuffer | null = null;
  private muted = false;

  // Single continuous Test Drive engine voice
  private driveActive = false;
  private dOsc: OscillatorNode | null = null;
  private dSub: OscillatorNode | null = null;
  private dFilter: BiquadFilterNode | null = null;
  private dShaper: WaveShaperNode | null = null;
  private dEngineGain: GainNode | null = null;
  private dTurboOsc: OscillatorNode | null = null;
  private dTurboOscGain: GainNode | null = null;
  private dTurboAir: AudioBufferSourceNode | null = null;
  private dTurboAirFilter: BiquadFilterNode | null = null;
  private dTurboAirGain: GainNode | null = null;
  private dTireNoise: AudioBufferSourceNode | null = null;
  private dTireFilter: BiquadFilterNode | null = null;
  private dTireGain: GainNode | null = null;
  private dWindNoise: AudioBufferSourceNode | null = null;
  private dWindFilter: BiquadFilterNode | null = null;
  private dWindGain: GainNode | null = null;

  // Single active Garage REV blip (prevents stacking if clicked rapidly!)
  private activeRevStop: (() => void) | null = null;
  private bovTimeoutId: number | null = null;

  // BOV state tracking
  private boostPressure = 0;
  private prevThrottle = false;
  private prevGear = 1;
  private bovCooldown = 0;

  private ensureContext(): AudioContext | null {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.whiteBuf = createWhiteNoiseBuffer(this.ctx, 1.4);
      this.pinkBuf = createPinkNoiseBuffer(this.ctx, 2.0);

      const master = this.ctx.createGain();
      master.gain.value = this.muted ? 0.0001 : 0.85;

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 16;
      comp.ratio.value = 4;
      comp.attack.value = 0.005;
      comp.release.value = 0.12;

      master.connect(comp);
      comp.connect(this.ctx.destination);
      this.masterBus = master;
      this.compressor = comp;
    }

    if (this.ctx.state === 'suspended' && !this.muted) {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public unlock() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (this.masterBus && this.ctx) {
      this.masterBus.gain.setTargetAtTime(m ? 0.0001 : 0.85, this.ctx.currentTime, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private cancelPendingRev() {
    if (this.bovTimeoutId !== null) {
      window.clearTimeout(this.bovTimeoutId);
      this.bovTimeoutId = null;
    }
    if (this.activeRevStop) {
      this.activeRevStop();
      this.activeRevStop = null;
    }
  }

  private triggerBov(intensity: number, hasTurbo: boolean) {
    if (this.muted || !this.ctx || !this.masterBus || !this.whiteBuf) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(1, Math.max(0.25, intensity));

    if (hasTurbo) {
      // Crisp "stututu" compressor flutter bursts
      for (let k = 0; k < 4; k++) {
        const t = now + k * 0.072;
        const src = this.ctx.createBufferSource();
        src.buffer = this.whiteBuf;

        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2400 - k * 270, t);
        bp.frequency.exponentialRampToValueAtTime(1150 - k * 120, t + 0.068);
        bp.Q.value = 3.2;

        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.13 * vol * (1 - k * 0.2), t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.072);

        src.connect(bp);
        bp.connect(g);
        g.connect(this.masterBus);
        src.start(t);
        src.stop(t + 0.08);
      }
    }

    // Soft pressurized "psshh" air release
    const tail = this.ctx.createBufferSource();
    tail.buffer = this.whiteBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3200, now);
    bp.frequency.exponentialRampToValueAtTime(1700, now + 0.26);
    bp.Q.value = 1.6;

    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(0.07 * vol, now + 0.016);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    tail.connect(bp);
    bp.connect(tg);
    tg.connect(this.masterBus);
    tail.start(now);
    tail.stop(now + 0.3);
  }

  public startDrivingLoop(spec: CarModelSpec) {
    // Always stop any garage rev & existing loop so ZERO double oscillators ever run!
    this.cancelPendingRev();
    this.stopDrivingLoop();

    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus || !this.pinkBuf || !this.whiteBuf) return;

    const now = ctx.currentTime;
    const p = getProfile(spec.engineFamily);

    const engineGain = ctx.createGain();
    engineGain.gain.setValueAtTime(0.0001, now);
    engineGain.connect(this.masterBus);

    // Subtle soft-clip saturation for warm exhaust body
    const shaper = ctx.createWaveShaper();
    shaper.curve = createSoftClipCurve(1.8);
    shaper.oversample = '2x';
    shaper.connect(engineGain);

    // Dynamic lowpass filter (260 Hz idle -> 2,400 Hz redline)
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 280;
    filter.Q.value = 1.8;
    filter.connect(shaper);

    // Clean SINGLE primary sawtooth oscillator + clean sub-octave sine (NO detune clash!)
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = p.idleHz;
    const oscG = ctx.createGain();
    oscG.gain.value = 0.55;
    osc.connect(oscG);
    oscG.connect(filter);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = p.idleHz * p.subRatio;
    const subG = ctx.createGain();
    subG.gain.value = 0.32;
    sub.connect(subG);
    subG.connect(filter);

    osc.start(now);
    sub.start(now);

    // Turbo spool whistle (sine + filtered air rush)
    const turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 2300;
    const turboOscGain = ctx.createGain();
    turboOscGain.gain.value = 0.0001;
    turboOsc.connect(turboOscGain);
    turboOscGain.connect(this.masterBus);
    turboOsc.start(now);

    const turboAir = ctx.createBufferSource();
    turboAir.buffer = this.whiteBuf;
    turboAir.loop = true;
    const turboAirFilter = ctx.createBiquadFilter();
    turboAirFilter.type = 'bandpass';
    turboAirFilter.frequency.value = 3100;
    turboAirFilter.Q.value = 2.6;
    const turboAirGain = ctx.createGain();
    turboAirGain.gain.value = 0.0001;
    turboAir.connect(turboAirFilter);
    turboAirFilter.connect(turboAirGain);
    turboAirGain.connect(this.masterBus);
    turboAir.start(now);

    // Natural pink-noise tire screech
    const tireNoise = ctx.createBufferSource();
    tireNoise.buffer = this.pinkBuf;
    tireNoise.loop = true;
    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.value = 1380;
    tireFilter.Q.value = 3.2;
    const tireGain = ctx.createGain();
    tireGain.gain.value = 0.0001;
    tireNoise.connect(tireFilter);
    tireFilter.connect(tireGain);
    tireGain.connect(this.masterBus);
    tireNoise.start(now);

    // Speed-driven pink-noise wind rush
    const windNoise = ctx.createBufferSource();
    windNoise.buffer = this.pinkBuf;
    windNoise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 320;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    windNoise.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.masterBus);
    windNoise.start(now);

    this.dOsc = osc;
    this.dSub = sub;
    this.dFilter = filter;
    this.dShaper = shaper;
    this.dEngineGain = engineGain;
    this.dTurboOsc = turboOsc;
    this.dTurboOscGain = turboOscGain;
    this.dTurboAir = turboAir;
    this.dTurboAirFilter = turboAirFilter;
    this.dTurboAirGain = turboAirGain;
    this.dTireNoise = tireNoise;
    this.dTireFilter = tireFilter;
    this.dTireGain = tireGain;
    this.dWindNoise = windNoise;
    this.dWindFilter = windFilter;
    this.dWindGain = windGain;

    this.boostPressure = 0;
    this.prevThrottle = false;
    this.prevGear = 1;
    this.bovCooldown = 0;
    this.driveActive = true;
  }

  public updateDrivingEngine(
    rpm: number,
    throttle: boolean,
    limiterCut: boolean,
    slipAmount: number,
    speedKmh: number,
    gear: number,
    dt: number,
    spec: CarModelSpec
  ) {
    if (!this.driveActive) {
      if (this.muted) return;
      this.startDrivingLoop(spec);
      if (!this.driveActive) return;
    }

    const ctx = this.ctx;
    if (!ctx || !this.dOsc || !this.dSub || !this.dFilter || !this.dEngineGain) return;

    const now = ctx.currentTime;
    const p = getProfile(spec.engineFamily);
    const norm = Math.max(0, Math.min(1, (rpm - 900) / 7100));

    const freq = p.idleHz + norm * (p.redlineHz - p.idleHz);
    this.dOsc.frequency.setTargetAtTime(freq, now, 0.03);
    this.dSub.frequency.setTargetAtTime(freq * p.subRatio, now, 0.03);

    const lpf = limiterCut
      ? 310
      : 260 + Math.pow(norm, 1.1) * (throttle ? 2150 : 1200);
    this.dFilter.frequency.setTargetAtTime(lpf, now, 0.035);

    const targetGain = limiterCut
      ? 0.06
      : throttle
        ? 0.24 + norm * 0.16
        : 0.11 + norm * 0.06;
    this.dEngineGain.gain.setTargetAtTime(targetGain, now, 0.03);

    // Smooth Turbo Spool (>3,500 RPM + throttle)
    if (this.bovCooldown > 0) this.bovCooldown -= dt;
    const spoolZone = p.hasTurbo && rpm > 3500 && throttle ? Math.min(1, (rpm - 3500) / 3800) : 0;
    const rate = spoolZone > this.boostPressure ? 2.2 : 3.6;
    this.boostPressure += (spoolZone - this.boostPressure) * (1 - Math.exp(-rate * Math.min(dt, 0.05)));

    if (this.dTurboOsc && this.dTurboOscGain && this.dTurboAirFilter && this.dTurboAirGain) {
      this.dTurboOsc.frequency.setTargetAtTime(2150 + this.boostPressure * 3200, now, 0.055);
      this.dTurboOscGain.gain.setTargetAtTime(this.boostPressure * 0.022, now, 0.055);
      this.dTurboAirFilter.frequency.setTargetAtTime(2600 + this.boostPressure * 2200, now, 0.055);
      this.dTurboAirGain.gain.setTargetAtTime(this.boostPressure * 0.04, now, 0.055);
    }

    // Trigger Blow-Off Valve on lift-off or gear upshift
    const liftedOff = this.prevThrottle && !throttle && rpm > 3600 && this.boostPressure > 0.22;
    const upshifted = gear > this.prevGear && gear >= 2 && this.prevGear >= 1 && rpm > 3200;
    if ((liftedOff || upshifted) && this.bovCooldown <= 0) {
      this.triggerBov(Math.max(0.45, this.boostPressure), p.hasTurbo);
      this.boostPressure *= 0.25;
      this.bovCooldown = 0.28;
    }
    this.prevThrottle = throttle;
    this.prevGear = gear;

    // Tire screech (smooth pink noise)
    if (this.dTireGain && this.dTireFilter) {
      const screech = slipAmount > 0.2 ? Math.min(1, (slipAmount - 0.18) / 0.82) : 0;
      this.dTireGain.gain.setTargetAtTime(screech * 0.14, now, 0.045);
      this.dTireFilter.frequency.setTargetAtTime(1260 + screech * 420, now, 0.05);
    }

    // Wind rush
    if (this.dWindGain && this.dWindFilter) {
      const wind = Math.min(1, Math.max(0, (speedKmh - 26) / 170));
      this.dWindFilter.frequency.setTargetAtTime(300 + wind * 1050, now, 0.08);
      this.dWindGain.gain.setTargetAtTime(wind * 0.08, now, 0.08);
    }
  }

  public stopDrivingLoop() {
    if (!this.driveActive) return;
    const stopList: Array<OscillatorNode | AudioBufferSourceNode | null> = [
      this.dOsc, this.dSub, this.dTurboOsc, this.dTurboAir, this.dTireNoise, this.dWindNoise,
    ];
    for (const n of stopList) {
      if (n) {
        try { n.stop(); } catch { /* already stopped */ }
        n.disconnect();
      }
    }
    const discList: Array<AudioNode | null> = [
      this.dFilter, this.dShaper, this.dEngineGain,
      this.dTurboOscGain, this.dTurboAirFilter, this.dTurboAirGain,
      this.dTireFilter, this.dTireGain, this.dWindFilter, this.dWindGain,
    ];
    for (const n of discList) n?.disconnect();

    this.dOsc = null; this.dSub = null; this.dFilter = null; this.dShaper = null;
    this.dEngineGain = null; this.dTurboOsc = null; this.dTurboOscGain = null;
    this.dTurboAir = null; this.dTurboAirFilter = null; this.dTurboAirGain = null;
    this.dTireNoise = null; this.dTireFilter = null; this.dTireGain = null;
    this.dWindNoise = null; this.dWindFilter = null; this.dWindGain = null;
    this.driveActive = false;
  }

  /**
   * Clean single-voice Garage REV ENGINE blip with Turbo Spool + BOV ("stututu / psshh").
   * Cancels any previous rev immediately so voices never double up!
   */
  public triggerRev(spec: CarModelSpec, aggressiveExhaust: boolean) {
    this.stopDrivingLoop();
    this.cancelPendingRev();

    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus || !this.whiteBuf) return;

    const now = ctx.currentTime;
    const p = getProfile(spec.engineFamily);
    const volScale = aggressiveExhaust ? 1.15 : 1.0;

    const revGain = ctx.createGain();
    revGain.gain.setValueAtTime(0.0001, now);
    revGain.gain.linearRampToValueAtTime(0.32 * volScale, now + 0.08);
    revGain.gain.setValueAtTime(0.32 * volScale, now + 0.84);
    revGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.02);
    revGain.connect(this.masterBus);

    const shaper = ctx.createWaveShaper();
    shaper.curve = createSoftClipCurve(1.8);
    shaper.oversample = '2x';
    shaper.connect(revGain);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.value = 1.9;
    lpf.frequency.setValueAtTime(260, now);
    lpf.frequency.exponentialRampToValueAtTime(2400, now + 0.68);
    lpf.frequency.exponentialRampToValueAtTime(290, now + 1.94);
    lpf.connect(shaper);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const sub = ctx.createOscillator();
    sub.type = 'sine';

    const oscG = ctx.createGain(); oscG.gain.value = 0.55;
    const subG = ctx.createGain(); subG.gain.value = 0.32;
    osc.connect(oscG); oscG.connect(lpf);
    sub.connect(subG); subG.connect(lpf);

    const peak = p.redlineHz * 0.94;
    osc.frequency.setValueAtTime(p.idleHz, now);
    osc.frequency.exponentialRampToValueAtTime(peak, now + 0.7);
    osc.frequency.exponentialRampToValueAtTime(p.idleHz * 1.1, now + 1.94);

    sub.frequency.setValueAtTime(p.idleHz * p.subRatio, now);
    sub.frequency.exponentialRampToValueAtTime(peak * p.subRatio, now + 0.7);
    sub.frequency.exponentialRampToValueAtTime(p.idleHz * 1.1 * p.subRatio, now + 1.94);

    osc.start(now); sub.start(now);
    osc.stop(now + 2.06); sub.stop(now + 2.06);

    // Optional single smooth Turbo Spool whistle during blip
    let tOsc: OscillatorNode | null = null;
    if (p.hasTurbo) {
      tOsc = ctx.createOscillator();
      tOsc.type = 'sine';
      tOsc.frequency.setValueAtTime(2150, now + 0.14);
      tOsc.frequency.exponentialRampToValueAtTime(5100, now + 0.74);
      tOsc.frequency.exponentialRampToValueAtTime(2450, now + 1.15);
      const tG = ctx.createGain();
      tG.gain.setValueAtTime(0.0001, now + 0.12);
      tG.gain.linearRampToValueAtTime(0.025 * volScale, now + 0.68);
      tG.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
      tOsc.connect(tG); tG.connect(this.masterBus);
      tOsc.start(now + 0.12); tOsc.stop(now + 1.2);
    }

    this.activeRevStop = () => {
      try { osc.stop(); } catch { /* ignore */ }
      try { sub.stop(); } catch { /* ignore */ }
      try { tOsc?.stop(); } catch { /* ignore */ }
      revGain.disconnect();
      shaper.disconnect();
      lpf.disconnect();
    };

    // Lift-off BOV flutter
    this.bovTimeoutId = window.setTimeout(() => {
      this.bovTimeoutId = null;
      this.triggerBov(0.95, p.hasTurbo);
    }, 840);
  }

  public playToolSound(kind: 'click' | 'ratchet' | 'land') {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterBus || !this.whiteBuf) return;
    const now = ctx.currentTime;

    if (kind === 'land') {
      // Soft rubber-tire thump on floor/carpet
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(g);
      g.connect(this.masterBus);
      osc.start(now);
      osc.stop(now + 0.17);
      return;
    }

    // Crisp metallic click / miniature RC hex ratchet burst
    const count = kind === 'ratchet' ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const t = now + i * 0.048;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(kind === 'ratchet' ? 2600 + i * 320 : 1950, t);
      bp.Q.value = 5.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(kind === 'ratchet' ? 0.11 : 0.12, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterBus);
      src.start(t);
      src.stop(t + 0.042);
    }
  }

  public dispose() {
    this.cancelPendingRev();
    this.stopDrivingLoop();
    this.masterBus?.disconnect();
    this.compressor?.disconnect();
    this.masterBus = null;
    this.compressor = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
