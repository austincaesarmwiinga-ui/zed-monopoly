class SoundManager {
  private ctx: AudioContext | null = null;
  public muted = false;

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.08,
    delay = 0,
    endFreq?: number,
  ) {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /** Crisp tabletop metallic token clack for each tile step */
  playHop(stepIndex = 0) {
    const base = 360 + (stepIndex % 6) * 28;
    this.playTone(base, 0.055, 'triangle', 0.075, 0, base * 0.72);
    this.playTone(base * 2.1, 0.03, 'sine', 0.035, 0.01);
  }

  /** Multi-bounce wooden dice tumble sound */
  playDiceRoll(speedMultiplier = 1) {
    const s = 1 / speedMultiplier;
    this.playTone(195, 0.05, 'triangle', 0.08, 0.05 * s, 140);
    this.playTone(280, 0.045, 'triangle', 0.07, 0.19 * s, 210);
    this.playTone(230, 0.055, 'triangle', 0.075, 0.36 * s, 165);
    this.playTone(310, 0.04, 'triangle', 0.06, 0.54 * s, 240);
    this.playTone(260, 0.05, 'triangle', 0.05, 0.72 * s, 200);
    this.playTone(340, 0.06, 'sine', 0.045, 0.88 * s, 290);
  }

  play(
    event:
      | 'roll'
      | 'buy'
      | 'rent'
      | 'jail'
      | 'card'
      | 'build'
      | 'auction'
      | 'bankrupt'
      | 'win'
      | 'trade'
      | 'go',
  ) {
    switch (event) {
      case 'roll':
        this.playDiceRoll(1);
        break;
      case 'buy':
      case 'trade':
        this.playTone(523.25, 0.1, 'sine', 0.08, 0);
        this.playTone(659.25, 0.14, 'sine', 0.08, 0.08);
        break;
      case 'go':
        this.playTone(523.25, 0.09, 'sine', 0.085, 0);
        this.playTone(659.25, 0.09, 'sine', 0.085, 0.08);
        this.playTone(783.99, 0.18, 'sine', 0.095, 0.16);
        this.playTone(1046.5, 0.22, 'triangle', 0.07, 0.25);
        break;
      case 'rent':
        this.playTone(392, 0.09, 'sawtooth', 0.04, 0);
        this.playTone(311, 0.14, 'sawtooth', 0.04, 0.09);
        break;
      case 'jail':
      case 'bankrupt':
        this.playTone(220, 0.16, 'sawtooth', 0.06, 0);
        this.playTone(165, 0.28, 'sawtooth', 0.06, 0.15);
        break;
      case 'card':
      case 'auction':
        this.playTone(440, 0.07, 'triangle', 0.07, 0);
        this.playTone(554, 0.11, 'triangle', 0.07, 0.06);
        break;
      case 'build':
        this.playTone(330, 0.08, 'square', 0.05, 0);
        this.playTone(494, 0.12, 'square', 0.05, 0.07);
        break;
      case 'win':
        this.playTone(523.25, 0.12, 'triangle', 0.09, 0);
        this.playTone(659.25, 0.12, 'triangle', 0.09, 0.12);
        this.playTone(783.99, 0.12, 'triangle', 0.09, 0.24);
        this.playTone(1046.5, 0.35, 'triangle', 0.1, 0.36);
        break;
    }
  }
}

export const soundManager = new SoundManager();
