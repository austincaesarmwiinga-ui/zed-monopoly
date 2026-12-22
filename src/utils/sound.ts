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
}

function loadAudioPrefs(): AudioPrefs {
  try {
    const raw = window.localStorage.getItem(AUDIO_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
      return {
        sfxEnabled: parsed.sfxEnabled ?? true,
        drumsEnabled: parsed.drumsEnabled ?? true,
      };
    }
  } catch {
    // Ignore storage access errors
  }
  return { sfxEnabled: true, drumsEnabled: true };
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
 * convolution reverb, filtered noise transients, silimba/marimba chimes,
 * and a subtle organic 12/8 ngoma + hosho groove.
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
  private baseDrumVolume = 0.24;

  constructor() {
    if (typeof window !== 'undefined') {
      const prefs = loadAudioPrefs();
      this.sfxEnabled = prefs.sfxEnabled;
      this.drumsEnabled = prefs.drumsEnabled;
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
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 3;
      comp.attack.value = 0.008;
      comp.release.value = 0.16;

      const master = ctx.createGain();
      master.gain.value = 0.92;

      const sfx = ctx.createGain();
      sfx.gain.value = this.sfxEnabled ? 0.9 : 0;

      // Warm low-pass on music bus so drums sit softly underneath gameplay
      const musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 2800;
      musicFilter.Q.value = 0.5;

      const music = ctx.createGain();
      music.gain.value = this.drumsEnabled ? this.baseDrumVolume : 0;

      // Short wooden-room convolution reverb
      const convolver = ctx.createConvolver();
      convolver.buffer = this.createWoodRoomIR(ctx, 0.44);

      const reverbSend = ctx.createGain();
      reverbSend.gain.value = 0.22;

      const reverbFilter = ctx.createBiquadFilter();
      reverbFilter.type = 'lowpass';
      reverbFilter.frequency.value = 2400;

      sfx.connect(master);
      sfx.connect(reverbSend);

      music.connect(musicFilter);
      musicFilter.connect(master);
      musicFilter.connect(reverbSend);

      reverbSend.connect(convolver);
      convolver.connect(reverbFilter);
      reverbFilter.connect(master);

      master.connect(comp);
      comp.connect(ctx.destination);

      this.masterGain = master;
      this.sfxGain = sfx;
      this.musicGain = music;
      this.reverbSend = reverbSend;
      this.noiseBuffer = this.createPinkNoiseBuffer(ctx, 1.6);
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
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Early wood reflection + smooth exponential room tail
        const early = i < ctx.sampleRate * 0.018 ? 0.5 : 1;
        const decay = Math.pow(1 - t, 2.8) * early;
        data[i] = (Math.random() * 2 - 1) * decay * 0.45;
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
    saveAudioPrefs({ sfxEnabled: this.sfxEnabled, drumsEnabled: this.drumsEnabled });
    if (this.ctx && this.sfxGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(enabled ? 0.9 : 0, now, 0.03);
    }
  }

  public setDrumsEnabled(enabled: boolean): void {
    this.drumsEnabled = enabled;
    saveAudioPrefs({ sfxEnabled: this.sfxEnabled, drumsEnabled: this.drumsEnabled });
    const ctx = this.ensureGraph();
    if (!ctx || !this.musicGain) return;
    const now = ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    if (enabled) {
      this.musicGain.gain.setTargetAtTime(this.baseDrumVolume, now, 0.18);
      if (!this.isPlayingDrums) this.startDrums();
    } else {
      this.musicGain.gain.setTargetAtTime(0, now, 0.12);
      this.stopDrums();
    }
  }

  public setMood(nextMood: DrumMood): void {
    this.mood = nextMood;
  }

  /** Smoothly duck the background drums for a moment so key foley reads clearly */
  private duckDrums(depth = 0.58, holdSec = 0.45): void {
    if (!this.ctx || !this.musicGain || !this.drumsEnabled) return;
    const now = this.ctx.currentTime;
    const target = this.baseDrumVolume * depth;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(target, now, 0.03);
    this.musicGain.gain.setTargetAtTime(this.baseDrumVolume, now + holdSec, 0.28);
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
      this.musicGain.gain.setValueAtTime(0.001, ctx.currentTime);
      this.musicGain.gain.setTargetAtTime(this.baseDrumVolume, ctx.currentTime, 0.45);
    }

    const scheduleAhead = 0.18;
    const lookaheadMs = 55;

    this.drumTimerId = window.setInterval(() => {
      if (!this.ctx || !this.isPlayingDrums || !this.drumsEnabled) return;
      if (this.ctx.state !== 'running') return;

      while (this.nextStepTime < this.ctx.currentTime + scheduleAhead) {
        this.scheduleNgomaStep(this.stepIndex, this.nextStepTime);

        // Tempo adapts smoothly to gameplay mood (12 steps per bar)
        const bpm =
          this.mood === 'auction'
            ? 106
            : this.mood === 'victory'
              ? 112
              : this.mood === 'tension'
                ? 82
                : 90;
        const eighthTripletDur = 60 / bpm / 3;
        // Subtle organic micro-swing so the groove breathes like live hands
        const swing = this.stepIndex % 3 === 1 ? 0.008 : this.stepIndex % 3 === 2 ? -0.006 : 0;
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
    const humanize = 0.88 + Math.random() * 0.24;

    if (this.mood === 'tension') {
      // Sparse deep heartbeat ngoma pulse for debt/jail tension
      if (s12 === 0) this.triggerNgomaBass(time, 0.72 * humanize, 72);
      if (s12 === 5) this.triggerNgomaBass(time, 0.42 * humanize, 66);
      if (s12 === 9 && isSecondBar) this.triggerNgomaTone(time, 0.28 * humanize, true);
      if (s12 === 3 || s12 === 9) this.triggerHosho(time, 0.1 * humanize);
      return;
    }

    if (this.mood === 'auction') {
      // Interlocking lively ngoma groove for live bidding
      if (s12 === 0 || s12 === 6) this.triggerNgomaBass(time, 0.65 * humanize, 78);
      if (s12 === 2 || s12 === 8) this.triggerNgomaTone(time, 0.42 * humanize, false);
      if (s12 === 4 || s12 === 10) this.triggerNgomaTone(time, 0.36 * humanize, true);
      if (isSecondBar && s12 === 11) this.triggerNgomaTone(time, 0.34 * humanize, false);
      if (s12 % 3 === 0) this.triggerHosho(time, 0.22 * humanize);
      if (s12 % 3 === 2) this.triggerHosho(time, 0.14 * humanize);
      return;
    }

    if (this.mood === 'victory') {
      // Celebratory rolling ngoma rhythm
      if (s12 === 0 || s12 === 6) this.triggerNgomaBass(time, 0.7 * humanize, 82);
      if (s12 === 3 || s12 === 9) this.triggerNgomaBass(time, 0.45 * humanize, 76);
      if (s12 === 2 || s12 === 5 || s12 === 8 || s12 === 11) {
        this.triggerNgomaTone(time, 0.44 * humanize, s12 === 5 || s12 === 11);
      }
      if (s12 % 2 === 0) this.triggerHosho(time, 0.2 * humanize);
      return;
    }

    // Default 'calm': warm, unobtrusive 12/8 Zambian ngoma & soft hosho bed
    if (s12 === 0) {
      this.triggerNgomaBass(time, 0.58 * humanize, 76);
    } else if (s12 === 6) {
      this.triggerNgomaBass(time, 0.44 * humanize, 71);
    }

    // Gentle open hand-drum reply on the off-beats
    if (s12 === 3 || s12 === 10) {
      this.triggerNgomaTone(time, 0.26 * humanize, false);
    }
    if (isSecondBar && s12 === 8) {
      this.triggerNgomaTone(time, 0.24 * humanize, true);
    }
    if (!isSecondBar && s12 === 5 && Math.random() > 0.35) {
      this.triggerNgomaTone(time, 0.18 * humanize, false);
    }

    // Whisper-soft hosho shaker pulse
    if (s12 === 0 || s12 === 6) {
      this.triggerHosho(time, 0.14 * humanize);
    } else if (s12 === 2 || s12 === 8) {
      this.triggerHosho(time, 0.09 * humanize);
    }
  }

  /** Deep warm stretched-hide Zambian bass ngoma */
  private triggerNgomaBass(time: number, velocity: number, rootHz: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;

    const osc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(rootHz * 1.75, time);
    osc.frequency.exponentialRampToValueAtTime(rootHz, time + 0.055);
    osc.frequency.exponentialRampToValueAtTime(rootHz * 0.86, time + 0.34);

    bodyGain.gain.setValueAtTime(0.0001, time);
    bodyGain.gain.linearRampToValueAtTime(velocity * 0.55, time + 0.007);
    bodyGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.38);

    osc.connect(bodyGain);
    bodyGain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.42);

    // Warm palm skin attack
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(velocity * 0.24, time);
      nGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.032);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.musicGain);
      noise.start(time, Math.random() * 0.8, 0.04);
    }
  }

  /** Mid-pitched open tone or muted hand-slap ngoma */
  private triggerNgomaTone(time: number, velocity: number, mutedSlap: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const startHz = mutedSlap ? 265 : 195;
    const endHz = mutedSlap ? 158 : 138;
    const decay = mutedSlap ? 0.095 : 0.19;

    osc.frequency.setValueAtTime(startHz + (Math.random() - 0.5) * 8, time);
    osc.frequency.exponentialRampToValueAtTime(endHz, time + 0.045);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = mutedSlap ? 1150 : 680;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity * 0.36, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + decay);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + decay + 0.03);

    if (this.noiseBuffer && mutedSlap) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1150;
      bp.Q.value = 1.6;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(velocity * 0.26, time);
      nGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.025);
      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.musicGain);
      noise.start(time, Math.random() * 0.9, 0.035);
    }
  }

  /** Soft woven gourd shaker (hosho) */
  private triggerHosho(time: number, velocity: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain || !this.noiseBuffer) return;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200 + Math.random() * 450;
    bp.Q.value = 1.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity * 0.22, time + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0006, time + 0.075);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.musicGain);
    noise.start(time, Math.random() * 1.1, 0.09);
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
   * Real physics-synced ivory-on-mukwa dice bounce impact.
   * Called dynamically on every physical bounce collision of each die.
   */
  public playDiceImpact(intensity = 0.85, dieIndex = 0): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.sfxEnabled) return;

    const v = Math.max(0.08, Math.min(1, intensity));
    const now = ctx.currentTime;
    const pitchVar = (dieIndex === 0 ? 1.0 : 1.09) * (0.94 + Math.random() * 0.14);

    // 1. Crisp ivory resin click (dual woody/resin modes)
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(1750 * pitchVar, now);
    clickOsc.frequency.exponentialRampToValueAtTime(820 * pitchVar, now + 0.019);
    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.linearRampToValueAtTime(v * 0.16, now + 0.0015);
    clickGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.024);
    clickOsc.connect(clickGain);
    clickGain.connect(this.sfxGain);
    clickOsc.start(now);
    clickOsc.stop(now + 0.03);

    // 2. Hardwood board body knock
    const woodOsc = ctx.createOscillator();
    const woodGain = ctx.createGain();
    woodOsc.type = 'sine';
    woodOsc.frequency.setValueAtTime(215 * pitchVar, now);
    woodOsc.frequency.exponentialRampToValueAtTime(88 * pitchVar, now + 0.036);
    woodGain.gain.setValueAtTime(0.0001, now);
    woodGain.gain.linearRampToValueAtTime(v * 0.24, now + 0.002);
    woodGain.gain.exponentialRampToValueAtTime(0.0006, now + 0.044);
    woodOsc.connect(woodGain);
    woodGain.connect(this.sfxGain);
    woodOsc.start(now);
    woodOsc.stop(now + 0.05);

    // 3. Sharp wooden clack noise transient
    this.playNoiseBurst(1900 * pitchVar, 2.2, 0.016, v * 0.32, 0, 'bandpass');
  }

  /** Subtle ivory-against-ivory click while shaking/swirling dice in hand */
  public playDiceRattle(intensity = 0.5): void {
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain || !this.sfxEnabled) return;

    const v = Math.max(0.15, Math.min(1, intensity));
    const now = ctx.currentTime;
    const pitch = 1950 + Math.random() * 650;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.58, now + 0.015);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(v * 0.09, now + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0004, now + 0.018);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.022);

    this.playNoiseBurst(2300, 2.6, 0.012, v * 0.14, 0, 'bandpass');
  }

  /** Initial dice shake/release flick before bounces */
  public playDiceRoll(speedMultiplier = 1): void {
    this.unlock();
    this.duckDrums(0.68, 0.7 / speedMultiplier);
    // Subtle palm/cup release rustle
    this.playNoiseBurst(1200, 1.2, 0.055, 0.14, 0, 'bandpass', 2400);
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

  public play(event: SoundEvent): void {
    this.unlock();
    if (!this.sfxEnabled) return;

    switch (event) {
      case 'roll':
        this.playDiceRoll(1);
        break;

      case 'buy':
      case 'trade':
        this.duckDrums(0.62, 0.48);
        // Cardstock deed placement + note rustle + warm silimba fifth
        this.playNoiseBurst(2400, 1.7, 0.04, 0.13, 0, 'bandpass', 1600);
        this.playNoiseBurst(900, 1.5, 0.04, 0.18, 0.03, 'bandpass');
        this.playSilimbaNote(440.0, 0.15, 0.03, 0.32); // A4
        this.playSilimbaNote(659.25, 0.16, 0.11, 0.42); // E5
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
        // Solid wooden house block drop
        this.duckDrums(0.7, 0.32);
        this.playDiceImpact(0.9, 1);
        this.playSilimbaNote(329.63, 0.14, 0.03, 0.22);
        this.playSilimbaNote(493.88, 0.15, 0.095, 0.32);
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
