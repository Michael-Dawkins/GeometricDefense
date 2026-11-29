import { ASSET_BASE } from './render/assets';
import type { SoundKey } from './sim/types';

const KEYS: SoundKey[] = [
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

/** One-shot sound effects through Web Audio. */
export class Sound {
  enabled = true;

  private context: AudioContext | null = null;
  private readonly files = new Map<SoundKey, ArrayBuffer>();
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
    for (const [key, data] of this.files) {
      context
        .decodeAudioData(data.slice(0))
        .then((buffer) => this.buffers.set(key, buffer))
        .catch(() => undefined);
    }
  }

  play(key: SoundKey): void {
    const context = this.context;
    if (!this.enabled || !context) return;
    const buffer = this.buffers.get(key);
    if (!buffer) return;
    const now = context.currentTime;
    if (now - (this.lastPlayed.get(key) ?? -1) < MIN_GAP) return;
    this.lastPlayed.set(key, now);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    gain.gain.value = VOLUME;
    source.connect(gain).connect(context.destination);
    source.start();
  }
}
