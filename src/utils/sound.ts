export type DrumMood = 'calm' | 'auction' | 'tension' | 'victory';

export type SoundEvent =
  | 'roll'
  | 'buy'
  | 'rent'
  | 'money_paid'
  | 'money_earned'
  | 'jail'
  | 'card'
  | 'build'
  | 'auction'
  | 'bankrupt'
  | 'win'
  | 'trade'
  | 'go';

const AUDIO_PREFS_KEY = 'zambia_monopoly_audio_v2';

interface AudioPrefs {
  sfxEnabled: boolean;
  drumsEnabled: boolean;
  drumVolume: number;
}

function loadAudioPrefs(): AudioPrefs {
  try {
    const raw = window.localStorage.getItem(AUDIO_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
      return {
        sfxEnabled: parsed.sfxEnabled ?? true,
        drumsEnabled: parsed.drumsEnabled ?? true,
        drumVolume:
          typeof parsed.drumVolume === 'number'
            ? Math.max(0, Math.min(1, parsed.drumVolume))
            : 0.65,
      };
    }
  } catch {
    // Ignore storage access errors
  }
  return { sfxEnabled: true, drumsEnabled: true, drumVolume: 0.65 };
}

function saveAudioPrefs(prefs: AudioPrefs): void {
  try {
    window.localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Tactile Tabletop Acoustic Foley & Adaptive Zambian Ngoma Percussion Engine.
 * Zero external samples required — runs 100% offline with warm wooden-room
 * convolution reverb, smooth stretched-hide ngoma synthesis, silimba chimes,
 * and an organic 12/8 ngoma + subtle hosho groove.
 */
class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public sfxEnabled = true;
  public drumsEnabled = true;
  public drumVolume = 0.65;

  // Backward-compatible mute getter/setter
  get muted(): boolean {
    return !this.sfxEnabled;
  }
  set muted(val: boolean) {
    this.setSfxEnabled(!val);
  }

  private mood: DrumMood = 'calm';
  private drumTimerId: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private isPlayingDrums = false;
  private readonly maxDrumGain = 0.44;

  private get targetDrumGain(): number {
    return this.drumsEnabled ? Math.max(0, Math.min(1, this.drumVolume)) * this.maxDrumGain : 0;
  }

  constructor() {
    if (typeof window !== 'undefined') {
      const prefs = loadAudioPrefs();
      this.sfxEnabled = prefs.sfxEnabled;
      this.drumsEnabled = prefs.drumsEnabled;
      this.drumVolume = prefs.drumVolume;
    }
  }

  private ensureGraph(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Gentle master glue compressor so drums & foley sit naturally together
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 20;
      comp.ratio.value = 2.6;
      comp.attack.value = 0.012;
      comp.release.value = 0.18;

      const master = ctx.createGain();
      master.gain.value = 0.92;

      const sfx = ctx.createGain();
      sfx.gain.value = this.sfxEnabled ? 0.9 : 0;

      // Warm wooden body tone shaping on the ngoma bus (zero harsh upper-mid screech)
      const musicWarmth = ctx.createBiquadFilter();
      musicWarmth.type = 'lowshelf';
      musicWarmth.frequency.value = 145;
      musicWarmth.gain.value = 3.2;

      const musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 2100;
      musicFilter.Q.value = 0.55;

      const music = ctx.createGain();
      music.gain.value = this.targetDrumGain;

      // Smooth warm wooden-room convolution reverb (low-passed IR, zero white-noise grit)
      const convolver = ctx.createConvolver();
      convolver.buffer = this.createWoodRoomIR(ctx, 0.36);

      const reverbSend = ctx.createGain();
      reverbSend.gain.value = 0.16;

      const musicReverbSend = ctx.createGain();
      musicReverbSend.gain.value = 0.08;

      const reverbFilter = ctx.createBiquadFilter();
      reverbFilter.type = 'lowpass';
      reverbFilter.frequency.value = 1550;

      sfx.connect(master);
      sfx.connect(reverbSend);

      music.connect(musicWarmth);
      musicWarmth.connect(musicFilter);
      musicFilter.connect(master);
      musicFilter.connect(musicReverbSend);
      musicReverbSend.connect(convolver);

      reverbSend.connect(convolver);
      convolver.connect(reverbFilter);
      reverbFilter.connect(master);

      master.connect(comp);
      comp.connect(ctx.destination);

      this.masterGain = master;
      this.sfxGain = sfx;
      this.musicGain = music;
      this.reverbSend = reverbSend;
      this.noiseBuffer = this.createPinkNoiseBuffer(ctx, 1.8);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  private createWoodRoomIR(ctx: AudioContext, duration: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Smooth fade-in + dark wooden decay with 1-pole lowpass so IR never sounds gritty
        const fadeIn = Math.min(1, i / (ctx.sampleRate * 0.008));
        const decay = Math.pow(1 - t, 3.2) * fadeIn;
        const white = Math.random() * 2 - 1;
        lp = lp * 0.82 + white * 0.18;
        data[i] = lp * decay * 0.55;
      }
    }
    return buffer;
  }

  /** Unlock Web Audio on first user gesture and start subtle drums if enabled */
  public unlock(): void {
    const ctx = this.ensureGraph();
    if (!ctx) return;
    if (this.drumsEnabled && !this.isPlayingDrums) {
      this.startDrums();
    }
  }

  public setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
    saveAudioPrefs({
      sfxEnabled: this.sfxEnabled,
      drumsEnabled: this.drumsEnabled,
      drumVolume: this.drumVolume,
    });
    if (this.ctx && this.sfxGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(enabled ? 0.9 : 0, now, 0.03);
    }
  }

  public setDrumsEnabled(enabled: boolean): void {
    this.drumsEnabled = enabled;
    saveAudioPrefs({
      sfxEnabled: this.sfxEnabled,
      drumsEnabled: this.drumsEnabled,
      drumVolume: this.drumVolume,
    });
    const ctx = this.ensureGraph();
    if (!ctx || !this.musicGain) return;
    const now = ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    if (enabled) {
      this.musicGain.gain.setTargetAtTime(this.targetDrumGain, now, 0.18);
      if (!this.isPlayingDrums) this.startDrums();
    } else {
      this.musicGain.gain.setTargetAtTime(0, now, 0.12);
      this.stopDrums();
    }
  }

  public setDrumVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.drumVolume = clamped;
    saveAudioPrefs({
      sfxEnabled: this.sfxEnabled,
      drumsEnabled: this.drumsEnabled,
      drumVolume: this.drumVolume,
    });
    const ctx = this.ensureGraph();
    if (!ctx || !this.musicGain) return;
    const now = ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(this.targetDrumGain, now, 0.05);
  }

  public setMood(nextMood: DrumMood): void {
    this.mood = nextMood;
  }

  /** Smoothly duck the background drums for a moment so key foley reads clearly */
  private duckDrums(depth = 0.62, holdSec = 0.45): void {
    if (!this.ctx || !this.musicGain || !this.drumsEnabled) return;
    const now = this.ctx.currentTime;
    const base = this.targetDrumGain;
    const target = base * depth;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(target, now, 0.035);
    this.musicGain.gain.setTargetAtTime(base, now + holdSec, 0.28);
  }

  // =========================================================================
  // ADAPTIVE ZAMBIAN NGOMA & HOSHO BACKGROUND GROOVE (12/8 organic feel)
  // =========================================================================

  public startDrums(): void {
    if (this.isPlayingDrums || !this.drumsEnabled) return;
    const ctx = this.ensureGraph();
    if (!ctx) return;

    this.isPlayingDrums = true;
    this.nextStepTime = ctx.currentTime + 0.12;
    this.stepIndex = 0;

    if (this.musicGain) {
      this.musicGain.gain.cancelScheduledValues(ctx.currentTime);
      this.musicGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      this.musicGain.gain.setTargetAtTime(this.targetDrumGain, ctx.currentTime, 0.4);
    }

    const scheduleAhead = 0.16;
    const lookaheadMs = 50;

    this.drumTimerId = window.setInterval(() => {
      if (!this.ctx || !this.isPlayingDrums || !this.drumsEnabled) return;
      if (this.ctx.state !== 'running') return;

      const now = this.ctx.currentTime;
      // Guard against browser tab throttling / pause bursts that would stack dozens of hits at once
      if (this.nextStepTime < now - 0.12) {
        this.nextStepTime = now + 0.04;
      }

      let scheduledThisTick = 0;
      while (this.nextStepTime < now + scheduleAhead && scheduledThisTick < 4) {
        this.scheduleNgomaStep(this.stepIndex, this.nextStepTime);
        scheduledThisTick += 1;

        // Tempo adapts smoothly to gameplay mood (12 steps per bar)
        const bpm =
          this.mood === 'auction'
            ? 104
            : this.mood === 'victory'
              ? 110
              : this.mood === 'tension'
                ? 80
                : 88;
        const eighthTripletDur = 60 / bpm / 3;
        // Subtle organic micro-swing so the groove breathes like live hands
        const swing = this.stepIndex % 3 === 1 ? 0.007 : this.stepIndex % 3 === 2 ? -0.005 : 0;
        this.nextStepTime += eighthTripletDur + swing;
        this.stepIndex = (this.stepIndex + 1) % 24; // 2-bar 12/8 phrase
      }
    }, lookaheadMs);
  }

  public stopDrums(): void {
    this.isPlayingDrums = false;
    if (this.drumTimerId !== null) {
      window.clearInterval(this.drumTimerId);
      this.drumTimerId = null;
    }
  }

  private scheduleNgomaStep(step: number, time: number): void {
    if (!this.ctx || !this.musicGain) return;
    const s12 = step % 12;
    const isSecondBar = step >= 12;
    const humanize = 0.9 + Math.random() * 0.2;

    if (this.mood === 'tension') {
      // Sparse deep heartbeat ngoma pulse for debt/jail tension
      if (s12 === 0) this.triggerNgomaBass(time, 0.78 * humanize, 74);
      if (s12 === 5) this.triggerNgomaBass(time, 0.48 * humanize, 68);
      if (s12 === 9 && isSecondBar) this.triggerNgomaTone(time, 0.34 * humanize, true);
      if (s12 === 3 || s12 === 9) this.triggerHosho(time, 0.08 * humanize);
      return;
    }

    if (this.mood === 'auction') {
      // Interlocking lively ngoma groove for live bidding
      if (s12 === 0 || s12 === 6) this.triggerNgomaBass(time, 0.72 * humanize, 80);
      if (s12 === 2 || s12 === 8) this.triggerNgomaTone(time, 0.48 * humanize, false);
      if (s12 === 4 || s12 === 10) this.triggerNgomaTone(time, 0.4 * humanize, true);
      if (isSecondBar && s12 === 11) this.triggerNgomaTone(time, 0.38 * humanize, false);
      if (s12 % 3 === 0) this.triggerHosho(time, 0.14 * humanize);
      if (s12 % 3 === 2) this.triggerHosho(time, 0.09 * humanize);
      return;
    }

    if (this.mood === 'victory') {
      // Celebratory rolling ngoma rhythm
      if (s12 === 0 || s12 === 6) this.triggerNgomaBass(time, 0.76 * humanize, 84);
      if (s12 === 3 || s12 === 9) this.triggerNgomaBass(time, 0.52 * humanize, 76);
      if (s12 === 2 || s12 === 5 || s12 === 8 || s12 === 11) {
        this.triggerNgomaTone(time, 0.48 * humanize, s12 === 5 || s12 === 11);
      }
      if (s12 % 2 === 0) this.triggerHosho(time, 0.12 * humanize);
      return;
    }

    // Default 'calm': warm, clear 12/8 Zambian ngoma & whisper-soft hosho bed
    if (s12 === 0) {
      this.triggerNgomaBass(time, 0.7 * humanize, 78);
    } else if (s12 === 6) {
      this.triggerNgomaBass(time, 0.54 * humanize, 72);
    }

    // Clear wooden open hand-drum conversation on the off-beats
    if (s12 === 3 || s12 === 10) {
      this.triggerNgomaTone(time, 0.38 * humanize, false);
    }
    if (isSecondBar && s12 === 8) {
      this.triggerNgomaTone(time, 0.32 * humanize, true);
    }
    if (!isSecondBar && s12 === 5 && Math.random() > 0.32) {
      this.triggerNgomaTone(time, 0.28 * humanize, false);
    }

    // Very soft, warm dry-seed hosho pulse
    if (s12 === 0 || s12 === 6) {
      this.triggerHosho(time, 0.1 * humanize);
    } else if (s12 === 2 || s12 === 8) {
      this.triggerHosho(time, 0.065 * humanize);
    }
  }

  /** Deep warm stretched-hide Zambian bass ngoma (round fundamental + subtle hide overtone) */
  private triggerNgomaBass(time: number, velocity: number, rootHz: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;

    // 1. Deep resonant drumhead fundamental
    const osc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(rootHz * 1.68, time);
    osc.frequency.exponentialRampToValueAtTime(rootHz, time + 0.048);
    osc.frequency.exponentialRampToValueAtTime(rootHz * 0.89, time + 0.34);

    bodyGain.gain.setValueAtTime(0.0001, time);
    bodyGain.gain.linearRampToValueAtTime(velocity * 0.62, time + 0.008);
    bodyGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.38);

    osc.connect(bodyGain);
    bodyGain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.42);

    // 2. Organic stretched-hide membrane overtone (~1.92x, short natural decay)
    const overtone = ctx.createOscillator();
    const overGain = ctx.createGain();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(rootHz * 2.35, time);
    overtone.frequency.exponentialRampToValueAtTime(rootHz * 1.88, time + 0.075);

    overGain.gain.setValueAtTime(0.0001, time);
    overGain.gain.linearRampToValueAtTime(velocity * 0.14, time + 0.006);
    overGain.gain.exponentialRampToValueAtTime(0.0006, time + 0.11);

    overtone.connect(overGain);
    overGain.connect(this.musicGain);
    overtone.start(time);
    overtone.stop(time + 0.13);

    // 3. Soft low-passed palm thump (smooth attack ramp — zero click/screech)
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 240;
      filter.Q.value = 0.6;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, time);
      nGain.gain.linearRampToValueAtTime(velocity * 0.14, time + 0.005);
      nGain.gain.exponentialRampToValueAtTime(0.0006, time + 0.032);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.musicGain);
      noise.start(time, Math.random() * 1.2, 0.045);
    }
  }

  /** Clear woody mid-pitched open tone or soft muted palm tone ngoma */
  private triggerNgomaTone(time: number, velocity: number, mutedTone: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;

    const jitter = (Math.random() - 0.5) * 6;
    const startHz = (mutedTone ? 238 : 196) + jitter;
    const endHz = (mutedTone ? 164 : 138) + jitter * 0.5;
    const decay = mutedTone ? 0.11 : 0.22;

    // 1. Primary warm wooden drum body (pure sine for unmistakable clarity)
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, time);
    osc.frequency.exponentialRampToValueAtTime(endHz, time + 0.042);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity * 0.44, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + decay);

    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + decay + 0.03);

    // 2. Warm hollow wood shell harmonic (~1.58x, low-passed, gives real acoustic drum character)
    const shell = ctx.createOscillator();
    const shellLp = ctx.createBiquadFilter();
    const shellGain = ctx.createGain();
    shell.type = 'triangle';
    shell.frequency.setValueAtTime(startHz * 1.62, time);
    shell.frequency.exponentialRampToValueAtTime(endHz * 1.54, time + 0.038);

    shellLp.type = 'lowpass';
    shellLp.frequency.value = mutedTone ? 720 : 540;
    shellLp.Q.value = 0.6;

    shellGain.gain.setValueAtTime(0.0001, time);
    shellGain.gain.linearRampToValueAtTime(velocity * (mutedTone ? 0.18 : 0.13), time + 0.005);
    shellGain.gain.exponentialRampToValueAtTime(0.0006, time + (mutedTone ? 0.055 : 0.09));

    shell.connect(shellLp);
    shellLp.connect(shellGain);
    shellGain.connect(this.musicGain);
    shell.start(time);
    shell.stop(time + 0.11);

    // 3. Gentle warm palm skin tap (low-passed at 480 Hz, zero screechy bandpass)
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = mutedTone ? 540 : 380;
      lp.Q.value = 0.5;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, time);
      nGain.gain.linearRampToValueAtTime(velocity * (mutedTone ? 0.13 : 0.09), time + 0.004);
      nGain.gain.exponentialRampToValueAtTime(0.0006, time + 0.024);

      noise.connect(lp);
      lp.connect(nGain);
      nGain.connect(this.musicGain);
      noise.start(time, Math.random() * 1.2, 0.035);
    }
  }

  /** Very soft, warm woven-gourd shaker (hosho) — smooth swell, zero hiss/screech */
  private triggerHosho(time: number, velocity: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || !this.noiseBuffer) return;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850 + Math.random() * 240;
    bp.Q.value = 0.85;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity * 0.11, time + 0.022);
    gain.gain.exponentialRampToValueAtTime(0.0005, time + 0.072);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.musicGain);
    noise.start(time, Math.random() * 1.2, 0.09);
  }

  // =========================================================================
  // ACOUSTIC TABLETOP FOLEY SFX
  // =========================================================================

  /** Helper: play a filtered noise burst */
  private playNoiseBurst(
    freq: number,
    q: number,
    duration: number,
    volume: number,
    delay = 0,
    filterType: BiquadFilterType = 'bandpass',
    endFreq?: number,
  ): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.noiseBuffer || !this.sfxEnabled) return;

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.006, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0006, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);

    src.start(now, Math.random() * 1.1, duration + 0.02);
  }

  /** Helper: warm wooden silimba / marimba bar strike (fundamental + woody 4th overtone) */
  private playSilimbaNote(freq: number, volume = 0.16, delay = 0, decay = 0.36): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.sfxEnabled) return;

    const now = ctx.currentTime + delay;

    // Warm hollow resonator fundamental
    const osc1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(volume, now + 0.004);
    g1.gain.exponentialRampToValueAtTime(0.0006, now + decay);
    osc1.connect(g1);
    g1.connect(this.sfxGain);
    osc1.start(now);
    osc1.stop(now + decay + 0.03);

    // Classic marimba/silimba 4th harmonic mallet click (very short decay)
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 3.98, now);
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(volume * 0.24, now + 0.002);
    g2.gain.exponentialRampToValueAtTime(0.0006, now + 0.038);
    osc2.connect(g2);
    g2.connect(this.sfxGain);
    osc2.start(now);
    osc2.stop(now + 0.05);

    // Subtle rubber-mallet thump
    this.playNoiseBurst(freq * 2.2, 2.5, 0.018, volume * 0.35, delay, 'bandpass');
  }

  /**
   * Warm, muted felt-and-wood dice bounce impact.
   * Filtered below ~850Hz so it sounds like smooth ivory on linen-over-mukwa with zero shrill rattle.
   */
  public playDiceImpact(intensity = 0.85, dieIndex = 0): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.sfxEnabled) return;

    const v = Math.max(0.1, Math.min(1, intensity));
    const now = ctx.currentTime;
    const pitchVar = (dieIndex === 0 ? 1.0 : 1.07) * (0.95 + Math.random() * 0.1);

    // 1. Warm muted wood-and-felt body knock
    const woodOsc = ctx.createOscillator();
    const woodGain = ctx.createGain();
    woodOsc.type = 'sine';
    woodOsc.frequency.setValueAtTime(195 * pitchVar, now);
    woodOsc.frequency.exponentialRampToValueAtTime(84 * pitchVar, now + 0.042);
    woodGain.gain.setValueAtTime(0.0001, now);
    woodGain.gain.linearRampToValueAtTime(v * 0.22, now + 0.004);
    woodGain.gain.exponentialRampToValueAtTime(0.0006, now + 0.052);
    woodOsc.connect(woodGain);
    woodGain.connect(this.sfxGain);
    woodOsc.start(now);
    woodOsc.stop(now + 0.06);

    // 2. Soft low-mid ivory tap (gentle sine, no harsh upper-mid click)
    const tapOsc = ctx.createOscillator();
    const tapGain = ctx.createGain();
    tapOsc.type = 'sine';
    tapOsc.frequency.setValueAtTime(520 * pitchVar, now);
    tapOsc.frequency.exponentialRampToValueAtTime(280 * pitchVar, now + 0.022);
    tapGain.gain.setValueAtTime(0.0001, now);
    tapGain.gain.linearRampToValueAtTime(v * 0.085, now + 0.003);
    tapGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.028);
    tapOsc.connect(tapGain);
    tapGain.connect(this.sfxGain);
    tapOsc.start(now);
    tapOsc.stop(now + 0.034);

    // 3. Muted felt-on-wood lowpass thump (strictly below ~850Hz)
    this.playNoiseBurst(760 * pitchVar, 0.7, 0.024, v * 0.14, 0, 'lowpass', 360);
  }

  /** Soft, warm leather-cup swirl while holding/moving dice in hand (zero shrill rattle) */
  public playDiceRattle(intensity = 0.45): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.sfxEnabled) return;

    const v = Math.max(0.12, Math.min(0.85, intensity));
    const now = ctx.currentTime;
    const pitch = 290 + Math.random() * 80;

    // Gentle muted wooden cup bump
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.62, now + 0.024);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(v * 0.055, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0004, now + 0.03);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.036);

    // Soft low-passed leather/linen brush
    this.playNoiseBurst(580, 0.65, 0.032, v * 0.075, 0, 'lowpass', 320);
  }

  /** Smooth warm palm/cup release before bounces */
  public playDiceRoll(speedMultiplier = 1): void {
    this.unlock();
    this.duckDrums(0.7, 0.65 / speedMultiplier);
    this.playNoiseBurst(520, 0.75, 0.075, 0.11, 0, 'lowpass', 840);
  }

  /** Weighted cast-pewter token step onto linen-over-wood board */
  public playHop(stepIndex = 0, isFinal = false): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.sfxEnabled) return;

    const now = ctx.currentTime;
    const weight = isFinal ? 1.15 : 0.85;
    const pitchJitter = 0.96 + ((stepIndex * 37) % 10) * 0.009;

    // Low weighted board thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(155 * pitchJitter, now);
    thud.frequency.exponentialRampToValueAtTime(66, now + 0.042);
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.linearRampToValueAtTime(0.2 * weight, now + 0.002);
    thudGain.gain.exponentialRampToValueAtTime(0.0006, now + 0.052);
    thud.connect(thudGain);
    thudGain.connect(this.sfxGain);
    thud.start(now);
    thud.stop(now + 0.06);

    // Tiny pewter/copper metallic clink harmonic
    const metal = ctx.createOscillator();
    const metalGain = ctx.createGain();
    metal.type = 'sine';
    metal.frequency.setValueAtTime(1480 * pitchJitter, now);
    metalGain.gain.setValueAtTime(0.0001, now);
    metalGain.gain.linearRampToValueAtTime(0.028 * weight, now + 0.001);
    metalGain.gain.exponentialRampToValueAtTime(0.0004, now + 0.026);
    metal.connect(metalGain);
    metalGain.connect(this.sfxGain);
    metal.start(now);
    metal.stop(now + 0.032);

    // Subtle linen cloth brush
    this.playNoiseBurst(1600, 1.5, 0.018, 0.09 * weight, 0, 'bandpass');
  }

  /** Short, warm muted police cruiser chirp when escorting a player to Jail */
  public playPoliceSiren(): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.sfxEnabled) return;
    this.duckDrums(0.55, 0.9);

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    // Classic gentle two-tone cruiser yelp ("wee-ooo, wee-ooo") filtered warm
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.linearRampToValueAtTime(760, now + 0.19);
    osc.frequency.linearRampToValueAtTime(500, now + 0.38);
    osc.frequency.linearRampToValueAtTime(740, now + 0.56);
    osc.frequency.linearRampToValueAtTime(480, now + 0.78);

    lp.type = 'lowpass';
    lp.frequency.value = 1050;
    lp.Q.value = 0.8;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.04);
    gain.gain.setValueAtTime(0.08, now + 0.62);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.84);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.88);
  }

  /** Crisp cardstock flip for Chance / Community Chest & deeds */
  public playCardFlip(): void {
    this.playNoiseBurst(780, 1.4, 0.085, 0.24, 0, 'bandpass', 2700);
    this.playNoiseBurst(2600, 2.2, 0.022, 0.16, 0.055, 'bandpass');
  }

  /** Subtle metallic copper-brass coin clink for earnings and rent receipts */
  private playCoinClink(delay = 0, volume = 0.085, bright = true): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.sfxEnabled) return;

    const now = ctx.currentTime + delay;
    const partials = bright ? [2420, 3680, 5140] : [1680, 2520];
    partials.forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(volume / (i + 1), now + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0004, now + (bright ? 0.22 : 0.12));
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(now);
      osc.stop(now + 0.25);
    });
  }

  /** Distinct outgoing cash foley: crisp Kwacha note peel + warm descending wood cadence */
  public playMoneyPaid(): void {
    this.duckDrums(0.6, 0.48);
    // Outgoing banknote slide & count
    this.playNoiseBurst(2600, 1.8, 0.048, 0.17, 0, 'bandpass', 1500);
    this.playNoiseBurst(2200, 1.9, 0.045, 0.14, 0.055, 'bandpass', 1200);
    this.playCoinClink(0.06, 0.055, false);
    // Warm descending silimba cadence (G4 -> D4)
    this.playSilimbaNote(392.0, 0.13, 0.03, 0.24);
    this.playSilimbaNote(293.66, 0.14, 0.125, 0.34);
  }

  /** Distinct incoming cash foley: banknote fan + bright copper coin clink + ascending silimba */
  public playMoneyEarned(): void {
    this.duckDrums(0.58, 0.56);
    // Incoming banknote crisp rustle
    this.playNoiseBurst(2400, 1.6, 0.042, 0.15, 0, 'bandpass', 3600);
    this.playNoiseBurst(3000, 1.8, 0.038, 0.13, 0.045, 'bandpass', 4100);
    // Bright copper coin clink pair
    this.playCoinClink(0.06, 0.075, true);
    this.playCoinClink(0.14, 0.06, true);
    // Warm ascending silimba triad (D5 -> F#5 -> A5)
    this.playSilimbaNote(587.33, 0.13, 0.03, 0.26);
    this.playSilimbaNote(739.99, 0.13, 0.11, 0.28);
    this.playSilimbaNote(880.0, 0.14, 0.19, 0.42);
  }

  /** Crisp Kwacha banknote flutter + subtle copper coin chime */
  public playCashTransfer(positive: boolean): void {
    if (positive) {
      this.playMoneyEarned();
    } else {
      this.playMoneyPaid();
    }
  }

  /** Quiet wooden tactile click for UI buttons */
  public playUiTick(): void {
    this.playNoiseBurst(1700, 3.0, 0.014, 0.09, 0, 'bandpass');
  }

  /** Simple construction sound: crisp double wooden hammer tap + timber settle */
  public playBuildSound(): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.sfxEnabled) return;
    this.duckDrums(0.72, 0.32);

    const strike = (delay: number, pitchScale: number, strength: number) => {
      const now = ctx.currentTime + delay;

      // Solid timber knock body
      const wood = ctx.createOscillator();
      const woodGain = ctx.createGain();
      wood.type = 'sine';
      wood.frequency.setValueAtTime(240 * pitchScale, now);
      wood.frequency.exponentialRampToValueAtTime(108 * pitchScale, now + 0.045);
      woodGain.gain.setValueAtTime(0.0001, now);
      woodGain.gain.linearRampToValueAtTime(0.24 * strength, now + 0.0025);
      woodGain.gain.exponentialRampToValueAtTime(0.0006, now + 0.06);
      wood.connect(woodGain);
      woodGain.connect(this.sfxGain!);
      wood.start(now);
      wood.stop(now + 0.068);

      // Crisp hammer-head metallic tap transient
      const nail = ctx.createOscillator();
      const nailGain = ctx.createGain();
      nail.type = 'triangle';
      nail.frequency.setValueAtTime(1680 * pitchScale, now);
      nail.frequency.exponentialRampToValueAtTime(980 * pitchScale, now + 0.022);
      nailGain.gain.setValueAtTime(0.0001, now);
      nailGain.gain.linearRampToValueAtTime(0.11 * strength, now + 0.0015);
      nailGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.028);
      nail.connect(nailGain);
      nailGain.connect(this.sfxGain!);
      nail.start(now);
      nail.stop(now + 0.034);

      // Short dry wood impact transient
      this.playNoiseBurst(1350 * pitchScale, 2.0, 0.018, 0.2 * strength, delay, 'bandpass');
    };

    // Double hammer tap ("tak-tak!")
    strike(0, 0.96, 0.85);
    strike(0.105, 1.08, 1.0);
  }

  public play(event: SoundEvent): void {
    this.unlock();
    if (!this.sfxEnabled) return;

    switch (event) {
      case 'roll':
        this.playDiceRoll(1);
        break;

      case 'buy':
        this.duckDrums(0.62, 0.48);
        // Cardstock deed placement + note rustle + warm silimba fifth
        this.playNoiseBurst(2400, 1.7, 0.04, 0.13, 0, 'bandpass', 1600);
        this.playNoiseBurst(900, 1.5, 0.04, 0.18, 0.03, 'bandpass');
        this.playSilimbaNote(440.0, 0.15, 0.03, 0.32); // A4
        this.playSilimbaNote(659.25, 0.16, 0.11, 0.42); // E5
        break;

      case 'trade':
        // Distinctive Deal Sealed foley: brass seal stamp + dual deed swap + warm silimba triad
        this.duckDrums(0.54, 0.72);
        this.playDiceImpact(0.75, 0); // Solid brass/wood stamp thump
        this.playNoiseBurst(1600, 1.3, 0.06, 0.14, 0.05, 'bandpass', 2400); // Deed slide 1
        this.playNoiseBurst(1900, 1.3, 0.06, 0.12, 0.13, 'bandpass', 1300); // Deed slide 2
        this.playCoinClink(0.14, 0.065, true);
        this.playSilimbaNote(440.0, 0.14, 0.04, 0.3); // A4
        this.playSilimbaNote(554.37, 0.14, 0.13, 0.32); // C#5
        this.playSilimbaNote(659.25, 0.15, 0.22, 0.36); // E5
        this.playSilimbaNote(880.0, 0.15, 0.31, 0.52); // A5
        break;

      case 'go':
        this.duckDrums(0.55, 0.65);
        this.playCoinClink(0.05, 0.075, true);
        this.playCoinClink(0.14, 0.065, true);
        // Bright Zambian silimba salary motif
        this.playSilimbaNote(587.33, 0.14, 0, 0.26); // D5
        this.playSilimbaNote(739.99, 0.14, 0.075, 0.26); // F#5
        this.playSilimbaNote(880.0, 0.15, 0.15, 0.32); // A5
        this.playSilimbaNote(1174.66, 0.14, 0.23, 0.48); // D6
        break;

      case 'rent':
      case 'money_paid':
        this.playMoneyPaid();
        break;

      case 'money_earned':
        this.playMoneyEarned();
        break;

      case 'card':
        this.duckDrums(0.68, 0.38);
        this.playCardFlip();
        this.playSilimbaNote(523.25, 0.1, 0.07, 0.26);
        break;

      case 'auction':
        // Wooden auction gavel tap
        this.playDiceImpact(0.95, 0);
        this.playSilimbaNote(392.0, 0.1, 0.02, 0.18);
        break;

      case 'build':
        this.playBuildSound();
        break;

      case 'jail': {
        this.duckDrums(0.45, 0.65);
        // Heavy muted iron latch clunk (zero harsh sawtooth)
        const ctx = this.ensureGraph();
        if (ctx && this.sfxGain) {
          const now = ctx.currentTime;
          [242, 369, 611].forEach((hz, i) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(hz, now + i * 0.012);
            osc.frequency.exponentialRampToValueAtTime(hz * 0.88, now + 0.28);
            g.gain.setValueAtTime(0.0001, now + i * 0.012);
            g.gain.linearRampToValueAtTime(0.08 / (i + 1), now + i * 0.012 + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0005, now + 0.32);
            osc.connect(g);
            g.connect(this.sfxGain!);
            osc.start(now + i * 0.012);
            osc.stop(now + 0.35);
          });
          this.playNoiseBurst(420, 1.8, 0.08, 0.26, 0, 'lowpass');
          this.playSilimbaNote(196.0, 0.16, 0.08, 0.42);
        }
        break;
      }

      case 'bankrupt':
        this.duckDrums(0.4, 0.85);
        this.playSilimbaNote(293.66, 0.16, 0, 0.36);
        this.playSilimbaNote(261.63, 0.15, 0.16, 0.38);
        this.playSilimbaNote(220.0, 0.16, 0.34, 0.56);
        break;

      case 'win':
        this.duckDrums(0.5, 1.1);
        this.playSilimbaNote(587.33, 0.15, 0, 0.32);
        this.playSilimbaNote(739.99, 0.15, 0.11, 0.32);
        this.playSilimbaNote(880.0, 0.16, 0.22, 0.36);
        this.playSilimbaNote(1174.66, 0.18, 0.34, 0.65);
        this.playSilimbaNote(880.0, 0.12, 0.44, 0.55);
        break;
    }
  }
}

export const soundManager = new SoundManager();
