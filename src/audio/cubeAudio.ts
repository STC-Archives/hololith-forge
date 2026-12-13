/**
 * 基于 Web Audio API 的程序化魔方音效合成器（零外部音频资源依赖）
 *
 * 模拟磁力速拧魔方的塑料摩擦/卡扣回弹声、打乱轻脆连响、单步提示音与还原和弦。
 */
export class CubeAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (!this.muted) {
      this.playUiTick();
    }
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (!this.noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.12);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleRate * 0.025));
      }
      this.noiseBuffer = buffer;
    }

    return this.ctx;
  }

  /**
   * 常规手动转动：磁力魔方清脆塑料“咔哒”声（带微随机音高避免机械重复感）
   */
  public playTurn(intensity = 1.0): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const pitchJitter = 0.94 + Math.random() * 0.12;

    // 1. 塑料边缘摩擦与回弹噪声脉冲
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650 * pitchJitter, now);
    filter.frequency.exponentialRampToValueAtTime(920 * pitchJitter, now + 0.045);
    filter.Q.value = 2.4;

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.001, now);
    noiseGain.gain.linearRampToValueAtTime(0.18 * intensity, now + 0.004);
    noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);

    noise.start(now);
    noise.stop(now + 0.065);

    // 2. 低中频 ABS 腔体“笃”声（磁铁归位质感）
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(270 * pitchJitter, now);
    osc.frequency.exponentialRampToValueAtTime(110 * pitchJitter, now + 0.038);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.11 * intensity, now + 0.003);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.05);
  }

  /**
   * 快速打乱时的轻脆短响
   */
  public playScrambleTick(): void {
    this.playTurn(0.62);
  }

  /**
   * 自动还原单步音效：清脆卡扣 + 柔和音阶提示音
   */
  public playAutoStep(stepIndex: number, totalSteps: number): void {
    this.playTurn(0.85);
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const progress = totalSteps > 1 ? stepIndex / (totalSteps - 1) : 1;
    // 随还原进度轻微上扬的五声音阶频点
    const scaleSemitones = [0, 2, 4, 7, 9, 12, 14, 16];
    const idx = Math.min(scaleSemitones.length - 1, Math.floor(progress * scaleSemitones.length));
    const freq = 440 * Math.pow(2, scaleSemitones[idx] / 12);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + 0.01);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now + 0.01);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now + 0.01);
    osc.stop(now + 0.15);
  }

  /**
   * 魔方完全还原时的温暖上行九和弦琶音
   */
  public playSolvedChime(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66]; // C5 E5 G5 B5 D6

    notes.forEach((freq, i) => {
      const start = now + i * 0.065;
      const osc = ctx.createOscillator();
      osc.type = i === notes.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.085, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + 0.58);
    });
  }

  /**
   * 按钮/界面微交互提示音
   */
  public playUiTick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.025);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.04, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.035);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.noiseBuffer = null;
    }
  }
}
