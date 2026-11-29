import { Music } from './music';
import { ASSET_BASE } from './render/assets';
import type { SoundKey } from './sim/types';

type FileKey = Exclude<SoundKey, 'Pop' | 'BigPop' | 'Build' | 'Sell' | 'Bonus'>;

const KEYS: FileKey[] = [
  'ButtonClick',
  'CircleIonCharge',
  'CircleShoot',
  'EnemyToBase',
  'IonChargeSquare',
  'IonCharging',
  'SquareAttackStart',
  'SquareHealing',
  'TowerUpgrade',
  'TriangleIonCharge',
  'TriangleShoot',
];

const VOLUME = 0.4;
/** The same sound is not restarted more often than this (seconds). */
const MIN_GAP = 0.04;

/** Sounds whose pitch varies a little from one play to the next, so they do not get tiring. */
const VARIED: ReadonlySet<SoundKey> = new Set<SoundKey>(['CircleShoot', 'TriangleShoot', 'EnemyToBase']);

/** One-shot sound effects through Web Audio, plus the generated music. */
export class Sound {
  enabled = true;
  readonly music = new Music();

  private context: AudioContext | null = null;
  private readonly files = new Map<FileKey, ArrayBuffer>();
  private readonly buffers = new Map<SoundKey, AudioBuffer>();
  private readonly lastPlayed = new Map<SoundKey, number>();

  /** Downloads the files; decoding waits for the first user gesture. */
  async load(): Promise<void> {
    await Promise.all(
      KEYS.map(async (key) => {
        try {
          const response = await fetch(`${ASSET_BASE}sounds/${key}.wav`);
          if (response.ok) this.files.set(key, await response.arrayBuffer());
        } catch {
          // A missing sound must never stop the game.
        }
      }),
    );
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
    this.music.start(context, context.destination);
    for (const [key, data] of this.files) {
      context
        .decodeAudioData(data.slice(0))
        .then((buffer) => this.buffers.set(key, buffer))
        .catch(() => undefined);
    }
  }

  play(key: SoundKey): void {
    const context = this.context;
    if (!this.enabled || !context || context.state !== 'running') return;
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
    const buffer = this.buffers.get(key);
    if (!buffer) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    if (VARIED.has(key)) source.playbackRate.value = 0.92 + Math.random() * 0.16;
    const gain = context.createGain();
    gain.gain.value = VOLUME;
    source.connect(gain).connect(context.destination);
    source.start();
  }

  /** A short synthesised tone gliding from one pitch to another. */
  private blip(at: number, from: number, to: number, duration: number, wave: OscillatorType, volume: number): void {
    const context = this.context;
    if (!context) return;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain).connect(context.destination);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }
}
