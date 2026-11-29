import { ASSET_BASE } from '../render/assets';
import type { SoundKey } from '../sim/types';
import { type Line, voiceKey } from '../story/cast';
import { Music, type Stinger } from './music';

/** Effects that come from a file. The first eleven are the original game's. */
const FILES = {
  ButtonClick: 'sounds/ButtonClick.wav',
  CircleIonCharge: 'sounds/CircleIonCharge.wav',
  CircleShoot: 'sounds/CircleShoot.wav',
  EnemyToBase: 'sounds/EnemyToBase.wav',
  IonChargeSquare: 'sounds/IonChargeSquare.wav',
  IonCharging: 'sounds/IonCharging.wav',
  SquareAttackStart: 'sounds/SquareAttackStart.wav',
  SquareHealing: 'sounds/SquareHealing.wav',
  TowerUpgrade: 'sounds/TowerUpgrade.wav',
  TriangleIonCharge: 'sounds/TriangleIonCharge.wav',
  TriangleShoot: 'sounds/TriangleShoot.wav',
  'ability-overclock': 'sfx/ability-overclock.mp3',
  'ability-stasis': 'sfx/ability-stasis.mp3',
  'ability-aegis': 'sfx/ability-aegis.mp3',
  'lance-charge': 'sfx/lance-charge.mp3',
  'lance-impact': 'sfx/lance-impact.mp3',
  'boss-arrive': 'sfx/boss-arrive.mp3',
  'boss-phase': 'sfx/boss-phase.mp3',
  evolve: 'sfx/evolve.mp3',
  'wave-start': 'sfx/wave-start.mp3',
  medal: 'sfx/medal.mp3',
  'ui-open': 'sfx/ui-open.mp3',
  'ui-click': 'sfx/ui-click.mp3',
  'comms-open': 'sfx/comms-open.mp3',
  glitch: 'sfx/glitch.mp3',
} as const;

export type Sfx = keyof typeof FILES | SoundKey;

const VOLUME: Partial<Record<Sfx, number>> = {
  'lance-impact': 0.9,
  'boss-arrive': 0.9,
  'boss-phase': 0.8,
  'ui-click': 0.35,
  'ui-open': 0.4,
  'comms-open': 0.35,
  medal: 0.6,
};
const DEFAULT_VOLUME = 0.45;
/** The same sound is not restarted more often than this (seconds). */
const MIN_GAP = 0.04;
const VARIED: ReadonlySet<Sfx> = new Set<Sfx>(['CircleShoot', 'TriangleShoot', 'EnemyToBase']);

/** Key and tempo of the generated battle music, per track name. */
const STYLES: Record<string, { semitones: number; tempo: number }> = {
  act1: { semitones: 0, tempo: 1 },
  act2: { semitones: -2, tempo: 1.08 },
  act3: { semitones: 3, tempo: 0.96 },
  act4: { semitones: -4, tempo: 1.14 },
  boss: { semitones: -5, tempo: 1.22 },
};

export interface Volumes {
  music: number;
  sound: number;
  voice: number;
}

/**
 * All the game's audio: effects, voices and music. Music tracks are files when
 * they exist (`assets/music/<name>.mp3`) and fall back to the generated
 * soundtrack otherwise, so a missing track never means silence.
 */
export class AudioManager {
  private context: AudioContext | null = null;
  private soundBus: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private duck: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private readonly generated = new Music();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private readonly lastPlayed = new Map<string, number>();
  private volumes: Volumes = { music: 0.7, sound: 0.8, voice: 1 };

  private wanted: string | null = null;
  private playing: { name: string; source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private voice: { source: AudioBufferSourceNode; done: () => void } | null = null;
  private intensity = 1;

  setVolumes(volumes: Volumes): void {
    this.volumes = volumes;
    const now = this.context?.currentTime ?? 0;
    this.soundBus?.gain.setTargetAtTime(volumes.sound, now, 0.05);
    this.voiceBus?.gain.setTargetAtTime(volumes.voice, now, 0.05);
    this.musicBus?.gain.setTargetAtTime(volumes.music, now, 0.05);
    this.generated.enabled = volumes.music > 0.01 && this.playing === null && this.wantsGenerated();
  }

  get unlocked(): boolean {
    return this.context !== null && this.context.state === 'running';
  }

  /** Browsers only allow audio after a tap or a click. */
  unlock(): void {
    if (this.context) {
      if (this.context.state === 'suspended') void this.context.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const context = new Ctor();
    this.context = context;
    const bus = (volume: number, to: AudioNode) => {
      const gain = context.createGain();
      gain.gain.value = volume;
      gain.connect(to);
      return gain;
    };
    this.soundBus = bus(this.volumes.sound, context.destination);
    this.voiceBus = bus(this.volumes.voice, context.destination);
    this.musicBus = bus(this.volumes.music, context.destination);
    this.duck = bus(1, this.musicBus);
    this.filter = context.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 20000;
    this.filter.connect(this.duck);
    this.generated.enabled = false;
    this.generated.start(context, this.duck);
    for (const key of Object.keys(FILES)) void this.load(FILES[key as keyof typeof FILES]);
    if (this.wanted) this.music(this.wanted);
  }

  private load(path: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(path);
    if (cached) return Promise.resolve(cached);
    let pending = this.loading.get(path);
    if (!pending) {
      const context = this.context;
      pending = !context
        ? Promise.resolve(null)
        : fetch(`${ASSET_BASE}${path}`)
            .then((response) => (response.ok ? response.arrayBuffer() : null))
            .then((data) => (data ? context.decodeAudioData(data) : null))
            .then((buffer) => {
              if (buffer) this.buffers.set(path, buffer);
              return buffer;
            })
            .catch(() => null);
      this.loading.set(path, pending);
    }
    return pending;
  }

  // ---------------------------------------------------------------- effects

  sfx(key: Sfx): void {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.soundBus || this.volumes.sound <= 0.01) return;
    const now = context.currentTime;
    if (now - (this.lastPlayed.get(key) ?? -1) < MIN_GAP) return;
    this.lastPlayed.set(key, now);
    switch (key) {
      case 'Pop':
        this.blip(now, 520 + Math.random() * 260, 90, 0.16, 'triangle', 0.22);
        return;
      case 'BigPop':
        this.blip(now, 220, 38, 0.5, 'sawtooth', 0.3);
        this.blip(now, 660, 80, 0.35, 'triangle', 0.2);
        return;
      case 'Build':
        this.blip(now, 240, 720, 0.12, 'square', 0.1);
        return;
      case 'Sell':
        this.blip(now, 620, 180, 0.18, 'square', 0.1);
        return;
      case 'Bonus':
        this.blip(now, 660, 660, 0.09, 'triangle', 0.2);
        this.blip(now + 0.09, 990, 990, 0.16, 'triangle', 0.2);
        return;
      default:
        break;
    }
    const buffer = this.buffers.get(FILES[key as keyof typeof FILES]);
    if (!buffer) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    if (VARIED.has(key)) source.playbackRate.value = 0.92 + Math.random() * 0.16;
    const gain = context.createGain();
    gain.gain.value = VOLUME[key] ?? DEFAULT_VOLUME;
    source.connect(gain).connect(this.soundBus);
    source.start();
  }

  /** A short synthesised tone gliding from one pitch to another. */
  private blip(at: number, from: number, to: number, duration: number, wave: OscillatorType, volume: number): void {
    const context = this.context;
    if (!context || !this.soundBus) return;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain).connect(this.soundBus);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  // ------------------------------------------------------------------ music

  private wantsGenerated(): boolean {
    return this.wanted !== null && this.wanted in STYLES;
  }

  /** Switches to a track by name ('title', 'map', 'act1'…); null fades the music out. */
  music(name: string | null): void {
    this.wanted = name;
    const context = this.context;
    if (!context || !this.filter) return;
    if (name === null) {
      this.fadeOutTrack();
      this.generated.enabled = false;
      return;
    }
    if (this.playing?.name === name) return;
    const style = STYLES[name];
    if (style) this.generated.setStyle(style.semitones, style.tempo);
    void this.load(`music/${name}.mp3`).then((buffer) => {
      if (this.wanted !== name || !this.filter) return;
      this.fadeOutTrack();
      if (!buffer) {
        // No recorded track: the generated soundtrack takes over (battle themes only).
        this.generated.enabled = this.volumes.music > 0.01 && style !== undefined;
        return;
      }
      this.generated.enabled = false;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.9, context.currentTime + 1.5);
      source.connect(gain).connect(this.filter);
      source.start();
      this.playing = { name, source, gain };
    });
  }

  /** Plays a short recorded piece once, over the current music (victory, defeat). */
  jingle(name: string): void {
    const context = this.context;
    if (!context || !this.musicBus) return;
    void this.load(`music/${name}.mp3`).then((buffer) => {
      if (!buffer || !this.musicBus || !this.duck) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      const gain = context.createGain();
      gain.gain.value = 0.9;
      source.connect(gain).connect(this.musicBus);
      // The looping music steps back while the jingle plays.
      this.duck.gain.setTargetAtTime(0.15, context.currentTime, 0.1);
      source.onended = () => this.duck?.gain.setTargetAtTime(1, context.currentTime, 0.8);
      source.start();
    });
  }

  private fadeOutTrack(): void {
    const context = this.context;
    const playing = this.playing;
    if (!context || !playing) return;
    this.playing = null;
    playing.gain.gain.cancelScheduledValues(context.currentTime);
    playing.gain.gain.setTargetAtTime(0.0001, context.currentTime, 0.4);
    playing.source.stop(context.currentTime + 2);
  }

  /** 0 = calm (planning, paused) … 1 = full combat. Recorded tracks are muffled when calm. */
  setIntensity(level: number): void {
    const clamped = Math.min(1, Math.max(0, level));
    this.generated.setIntensity(clamped);
    if (Math.abs(clamped - this.intensity) < 0.02) return;
    this.intensity = clamped;
    const context = this.context;
    if (!context || !this.filter) return;
    const cutoff = 700 * (20000 / 700) ** Math.min(1, clamped * 1.6);
    this.filter.frequency.setTargetAtTime(cutoff, context.currentTime, 0.6);
  }

  setSpeed(multiplier: number): void {
    this.generated.setSpeed(multiplier);
  }

  stinger(kind: Stinger): void {
    this.generated.stinger(kind);
  }

  // ------------------------------------------------------------------ voice

  /** Says a line. Resolves when the voice ends, is cut, or cannot be played. */
  async speak(line: Line): Promise<void> {
    this.stopVoice();
    const context = this.context;
    const fallback = 900 + line.text.length * 55;
    // Right after the first tap the context may still be waking up: wait for it.
    if (context && context.state === 'suspended') {
      await Promise.race([context.resume().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 600))]);
    }
    if (!context || context.state !== 'running' || !this.voiceBus || this.volumes.voice <= 0.01) {
      return new Promise((resolve) => {
        const timer = setTimeout(() => finish(), fallback);
        const finish = () => {
          clearTimeout(timer);
          resolve();
        };
        this.voice = { source: null as unknown as AudioBufferSourceNode, done: finish };
      });
    }
    return this.load(`voice/${voiceKey(line)}.mp3`).then(
      (buffer) =>
        new Promise<void>((resolve) => {
          if (!buffer || !this.voiceBus || !this.duck) {
            setTimeout(resolve, fallback);
            return;
          }
          const source = context.createBufferSource();
          source.buffer = buffer;
          const target = line.who === 'meridian' ? this.meridianChain(context, this.voiceBus) : this.voiceBus;
          source.connect(target);
          this.duck.gain.setTargetAtTime(0.38, context.currentTime, 0.08);
          let finished = false;
          const done = () => {
            if (finished) return;
            finished = true;
            if (this.voice?.source === source) this.voice = null;
            this.duck?.gain.setTargetAtTime(1, context.currentTime, 0.4);
            resolve();
          };
          source.onended = done;
          this.voice = { source, done };
          source.start();
        }),
    );
  }

  stopVoice(): void {
    const voice = this.voice;
    if (!voice) return;
    this.voice = null;
    try {
      voice.source?.stop();
    } catch {
      // Already stopped.
    }
    voice.done();
  }

  /** Meridian speaks through an echoing, slightly hollow channel. */
  private meridianChain(context: AudioContext, out: AudioNode): AudioNode {
    const input = context.createGain();
    const dry = context.createGain();
    dry.gain.value = 0.9;
    const delay = context.createDelay(0.5);
    delay.delayTime.value = 0.105;
    const feedback = context.createGain();
    feedback.gain.value = 0.38;
    const wet = context.createGain();
    wet.gain.value = 0.42;
    const tone = context.createBiquadFilter();
    tone.type = 'highpass';
    tone.frequency.value = 500;
    input.connect(dry).connect(out);
    input.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(tone).connect(wet).connect(out);
    return input;
  }
}
