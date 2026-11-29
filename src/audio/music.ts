/**
 * Procedural synthwave soundtrack, generated entirely with the Web Audio API.
 *
 * Key of A minor, 108 BPM, 16-bar loop: two 8-bar sections, each a 4-chord
 * progression (2 bars per chord). Layers come in and out with `setIntensity`.
 * Everything is scheduled a fraction of a second ahead by a look-ahead timer.
 */

export type Stinger = 'wave' | 'boss' | 'win' | 'lose' | 'lifeLost';

const BPM = 108;
const MASTER_GAIN = 0.22; // music sits under the sound effects
const TICK_MS = 25; // how often the scheduler wakes up
const LOOKAHEAD = 0.18; // seconds of music scheduled in advance
const STEPS_PER_BAR = 16; // one step = a 16th note
const LOOP_STEPS = STEPS_PER_BAR * 16; // 16 bars

// Intensity thresholds at which each layer joins in.
const BASS_AT = 0.25;
const DRUMS_AT = 0.45;
const DRIVE_AT = 0.7; // snare, 16th-note arpeggio, brighter pad
const LEAD_AT = 0.88; // lead hook + octave-jumping bass

interface Chord {
  /** MIDI note of the bass root (all between E1 = 41 Hz and C2 = 65 Hz). */
  root: number;
  minor: boolean;
}
const Am: Chord = { root: 33, minor: true };
const F: Chord = { root: 29, minor: false };
const C: Chord = { root: 36, minor: false };
const G: Chord = { root: 31, minor: false };
const Em: Chord = { root: 28, minor: true };

/** Two alternating 8-bar sections; each chord lasts 2 bars. */
const PROGRESSIONS: Chord[][] = [
  [Am, F, C, G],
  [F, G, Em, Am],
];

// Arpeggio patterns, one entry per 16th step. Values index the chord "ladder"
// (root, third, fifth, then the same an octave up); -1 is a rest.
const ARP_CALM: number[][] = [
  [0, -1, -1, -1, 2, -1, -1, -1, 3, -1, -1, -1, 1, -1, -1, -1],
  [-1, -1, 2, -1, -1, -1, 4, -1, -1, -1, 3, -1, -1, -1, 1, -1],
];
const ARP_DRIVE: number[][] = [
  [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 4, 3, 2, 1],
  [0, 2, 1, 3, 2, 4, 3, 5, 4, 3, 2, 3, 1, 2, 0, 2],
];
/** Bass line: semitones above the chord root, one entry per eighth note. */
const BASS: number[] = [0, 0, 0, 0, 0, 0, 7, 0];
/** Lead hooks over a 2-bar chord: [start step 0..31, ladder index, length in steps]. */
const HOOKS: number[][][] = [
  [[0, 4, 3], [3, 5, 3], [6, 4, 2], [8, 3, 6], [16, 2, 3], [19, 3, 3], [22, 4, 2], [24, 3, 8]],
  [[0, 2, 2], [2, 3, 2], [4, 4, 4], [12, 5, 4], [16, 4, 6], [24, 3, 2], [26, 2, 2], [28, 3, 4]],
];

/** Semitones added to every note: each act plays the theme in its own key. */
let transpose = 0;
const midiToHz = (n: number): number => 440 * 2 ** ((n + transpose - 69) / 12);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
/** Move a note by octaves so that it lands in [lo, lo + 12). */
const fold = (note: number, lo: number): number => lo + ((((note - lo) % 12) + 12) % 12);

/** Chord tones as a rising ladder of 6 MIDI notes, the root folded into [lo, lo + 12). */
function ladder(chord: Chord, lo: number): number[] {
  const r = fold(chord.root, lo);
  const third = chord.minor ? 3 : 4;
  return [r, r + third, r + 7, r + 12, r + 12 + third, r + 19];
}

interface ToneSpec {
  type: OscillatorType;
  hz: number;
  at: number; // start time (AudioContext clock)
  dur: number; // time until the release begins
  gain: number; // peak level
  attack?: number;
  release?: number;
  detune?: number; // cents
  glideTo?: number; // Hz reached at the end of `dur`
}

interface NoiseSpec {
  at: number;
  gain: number;
  attack?: number;
  decay: number;
  filter: BiquadFilterType;
  hz: number;
  q?: number;
  sweepTo?: number; // filter frequency reached at the end
}

/** The fixed part of the audio graph (per-note nodes are created on the fly). */
interface Graph {
  ctx: AudioContext;
  master: GainNode;
  mix: AudioNode; // compressor input: every layer ends up here
  duck: GainNode; // "side-chain": pad and bass dip on each beat
  padFilter: BiquadFilterNode;
  bassFilter: BiquadFilterNode;
  arpFilter: BiquadFilterNode;
  leadFilter: BiquadFilterNode;
  drums: GainNode;
  stingBright: BiquadFilterNode;
  stingDark: BiquadFilterNode;
  delay: DelayNode;
  noise: AudioBuffer;
}

export class Music {
  private graph: Graph | null = null;
  private on = true;
  private timer: ReturnType<typeof setInterval> | null = null;
  private target = 0; // intensity requested by the game
  private level = 0; // intensity in use, latched at each bar line
  private tempoScale = 1;
  private styleTempo = 1;
  private step = 0; // position in the 16-bar loop, in 16th notes
  private nextTime = 0; // AudioContext time of the next unscheduled step

  /** Master on/off. Fades the music in or out and starts/stops the scheduler. */
  get enabled(): boolean {
    return this.on;
  }
  set enabled(value: boolean) {
    if (value === this.on) return;
    this.on = value;
    this.applyEnabled();
  }

  start(context: AudioContext, destination: AudioNode): void {
    if (this.graph?.ctx === context) return;
    this.stopTimer();
    this.graph = this.build(context, destination);
    this.applyEnabled();
  }

  setIntensity(level: number): void {
    this.target = clamp(Number.isFinite(level) ? level : 0, 0, 1);
  }

  /** Key (in semitones from A minor) and tempo factor of the current act. */
  setStyle(semitones: number, tempo: number): void {
    transpose = clamp(Math.round(semitones), -6, 6);
    this.styleTempo = clamp(tempo, 0.7, 1.4);
  }

  setSpeed(multiplier: number): void {
    // 1 -> 100 %, 2 -> 108 %, 3 -> 116 %
    this.tempoScale = 1 + 0.08 * (clamp(multiplier, 1, 3) - 1);
    const g = this.graph;
    if (g) g.delay.delayTime.setTargetAtTime(this.stepDur() * 3, g.ctx.currentTime, 0.3);
  }

  stinger(kind: Stinger): void {
    const g = this.graph;
    if (!g || !this.on || g.ctx.state !== 'running') return;
    const now = g.ctx.currentTime;
    // Land on the next 16th note when the loop is running, otherwise play right away.
    const onGrid = this.nextTime > now && this.nextTime - now < 0.25;
    const t = kind === 'lifeLost' || !onGrid ? now + 0.02 : this.nextTime;
    const hi = g.stingBright;
    const lo = g.stingDark;
    switch (kind) {
      case 'wave': // rising A minor arpeggio + soft whoosh
        [69, 72, 76, 81].forEach((n, i) =>
          this.tone(hi, { type: 'triangle', hz: midiToHz(n), at: t + i * 0.075, dur: 0.07, gain: 0.16, release: 0.3 }));
        this.noise(g, hi, { at: t, gain: 0.05, attack: 0.3, decay: 0.3, filter: 'bandpass', hz: 500, q: 1.2, sweepTo: 2500 });
        break;
      case 'boss': // low detuned saws sliding down an octave over a sub thump
        for (const cents of [-18, 18]) {
          this.tone(lo, { type: 'sawtooth', hz: 110, glideTo: 55, at: t, dur: 0.9, gain: 0.3, attack: 0.01, release: 0.5, detune: cents });
        }
        this.tone(lo, { type: 'sine', hz: 90, glideTo: 41, at: t, dur: 0.25, gain: 0.6, attack: 0.004, release: 0.7 });
        this.tone(lo, { type: 'triangle', hz: midiToHz(51), glideTo: midiToHz(50), at: t, dur: 0.8, gain: 0.12, release: 0.4 }); // tritone colour
        break;
      case 'win': // C major (relative major) fanfare, ending on a held chord
        [72, 76, 79, 84].forEach((n, i) =>
          this.tone(hi, { type: 'sawtooth', hz: midiToHz(n), at: t + i * 0.11, dur: 0.1, gain: 0.11, release: 0.25 }));
        for (const n of [72, 76, 79, 84]) {
          this.tone(hi, { type: 'triangle', hz: midiToHz(n), at: t + 0.48, dur: 0.5, gain: 0.09, attack: 0.02, release: 0.6 });
        }
        break;
      case 'lose': // descending A minor phrase, last note held
        [69, 67, 64, 62, 60, 57].forEach((n, i) =>
          this.tone(hi, { type: 'triangle', hz: midiToHz(n), at: t + i * 0.2, dur: i === 5 ? 0.35 : 0.17, gain: 0.15, attack: 0.01, release: i === 5 ? 0.5 : 0.2 }));
        this.tone(lo, { type: 'sawtooth', hz: midiToHz(45), glideTo: midiToHz(33), at: t, dur: 1.1, gain: 0.14, attack: 0.05, release: 0.4 });
        break;
      case 'lifeLost': // short thud with a minor-second rub
        this.tone(lo, { type: 'sine', hz: 110, glideTo: 50, at: t, dur: 0.08, gain: 0.5, attack: 0.003, release: 0.22 });
        for (const n of [45, 46]) {
          this.tone(lo, { type: 'square', hz: midiToHz(n), at: t, dur: 0.1, gain: 0.1, release: 0.18 });
        }
        break;
    }
  }

  // ---------------------------------------------------------------- graph

  private build(ctx: AudioContext, destination: AudioNode): Graph {
    const gain = (value: number): GainNode => {
      const node = ctx.createGain();
      node.gain.value = value;
      return node;
    };
    const filter = (type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode => {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.frequency.value = hz;
      node.Q.value = q;
      return node;
    };

    // Everything -> compressor (keeps stacked layers from clipping) -> master -> out.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    const master = gain(0);
    comp.connect(master).connect(destination);

    const duck = gain(1);
    duck.connect(comp);
    const padFilter = filter('lowpass', 800);
    const bassFilter = filter('lowpass', 300, 1);
    padFilter.connect(duck);
    bassFilter.connect(duck);

    // Dotted-eighth feedback echo for arpeggio, lead and bright stingers.
    const echoSend = gain(0.28);
    const delay = ctx.createDelay(1);
    delay.delayTime.value = this.stepDur() * 3;
    const echoTone = filter('lowpass', 1800);
    const feedback = gain(0.32);
    echoSend.connect(delay).connect(echoTone).connect(comp);
    echoTone.connect(feedback).connect(delay);

    const arpFilter = filter('lowpass', 1400);
    const leadFilter = filter('lowpass', 2400);
    const stingBright = filter('lowpass', 3000);
    for (const node of [arpFilter, leadFilter, stingBright]) {
      node.connect(comp);
      node.connect(echoSend);
    }
    const stingDark = filter('lowpass', 500);
    stingDark.connect(comp);
    const drums = gain(1);
    drums.connect(comp);

    // One second of white noise shared by hats, snares and whooshes.
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    return { ctx, master, mix: comp, duck, padFilter, bassFilter, arpFilter, leadFilter, drums, stingBright, stingDark, delay, noise };
  }

  private applyEnabled(): void {
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;
    g.master.gain.cancelScheduledValues(now);
    g.master.gain.setTargetAtTime(this.on ? MASTER_GAIN : 0, now, 0.1); // ~0.3 s fade
    if (!this.on) {
      this.stopTimer();
    } else if (this.timer === null) {
      // Restart cleanly on a chord change so the pad comes in straight away.
      this.step = (Math.ceil(this.step / 32) * 32) % LOOP_STEPS;
      this.nextTime = 0;
      this.timer = setInterval(this.tick, TICK_MS);
      this.tick();
    }
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  // ------------------------------------------------------------ scheduler

  private stepDur(): number {
    return 60 / (BPM * this.tempoScale * this.styleTempo) / 4;
  }

  private tick = (): void => {
    const g = this.graph;
    if (!g || g.ctx.state !== 'running') return;
    const now = g.ctx.currentTime;
    // Fell behind (first run, hidden tab, suspended context): pick up from
    // "now" instead of firing a burst of late notes.
    if (this.nextTime < now) this.nextTime = now + 0.05;
    while (this.nextTime < now + LOOKAHEAD) {
      const dur = this.stepDur();
      this.scheduleStep(g, this.step, this.nextTime, dur);
      this.nextTime += dur;
      this.step = (this.step + 1) % LOOP_STEPS;
    }
  };

  /** Schedule everything that starts on one 16th-note step. */
  private scheduleStep(g: Graph, step: number, t: number, dur: number): void {
    const s = step % STEPS_PER_BAR;
    const bar = Math.floor(step / STEPS_PER_BAR);
    const section = Math.floor(bar / 8) % 2;
    const chord = PROGRESSIONS[section][Math.floor(bar / 2) % 4];

    if (s === 0) {
      // Layers only change at bar lines; filters glide to their new brightness.
      this.level = this.target;
      g.padFilter.frequency.setTargetAtTime(800 + 1500 * this.level, t, 0.5);
      g.arpFilter.frequency.setTargetAtTime(1400 + 2000 * this.level, t, 0.5);
    }
    const L = this.level;
    const beat = s % 4 === 0;

    // Pad: a new chord every 2 bars, slow attack and release so chords overlap.
    if (step % 32 === 0) {
      for (const tone of [0, chord.minor ? 3 : 4, 7]) {
        const hz = midiToHz(fold(chord.root + tone, 53));
        for (const cents of [-9, 9]) {
          this.tone(g.padFilter, { type: 'sawtooth', hz, at: t, dur: dur * 32, gain: 0.05, attack: 0.6, release: 1.4, detune: cents });
        }
      }
    }

    // Arpeggio: sparse soft bell when calm, bright 16ths in combat.
    const driving = L >= DRIVE_AT;
    const arpIndex = (driving ? ARP_DRIVE : ARP_CALM)[section][s];
    if (arpIndex >= 0) {
      const hz = midiToHz(ladder(chord, 57)[arpIndex]);
      if (driving) {
        this.tone(g.arpFilter, { type: 'sawtooth', hz, at: t, dur: dur * 0.7, gain: beat ? 0.065 : 0.05, release: 0.12 });
      } else {
        this.tone(g.arpFilter, { type: 'triangle', hz, at: t, dur: 0.05, gain: 0.09, release: 0.9 });
      }
    }

    // Bass: eighth notes, louder off the beat so the kick has room.
    if (L >= BASS_AT && s % 2 === 0) {
      const eighth = s / 2;
      const offset = L >= LEAD_AT && eighth % 2 === 1 ? 12 : BASS[eighth];
      const hz = midiToHz(chord.root + offset);
      const level = beat ? 0.2 : 0.28;
      this.tone(g.bassFilter, { type: 'sawtooth', hz, at: t, dur: dur * 1.4, gain: level, attack: 0.008, release: 0.08 });
      this.tone(g.bassFilter, { type: 'sine', hz, at: t, dur: dur * 1.4, gain: level * 0.8, attack: 0.008, release: 0.08 });
    }

    // Side-chain pump on every beat (deeper once the kick is playing).
    if (L >= BASS_AT && beat) {
      g.duck.gain.setTargetAtTime(L >= DRUMS_AT ? 0.5 : 0.75, t, 0.008);
      g.duck.gain.setTargetAtTime(1, t + 0.05, 0.09);
    }

    if (L >= DRUMS_AT) {
      if (beat) this.tone(g.drums, { type: 'sine', hz: 150, glideTo: 45, at: t, dur: 0.1, gain: 0.8, attack: 0.002, release: 0.2 });
      if (s % 2 === 0) {
        this.noise(g, g.drums, { at: t, gain: beat ? 0.045 : 0.08, decay: 0.04, filter: 'highpass', hz: 7000 });
      } else if (driving) {
        this.noise(g, g.drums, { at: t, gain: 0.03, decay: 0.03, filter: 'highpass', hz: 7500 });
      }
      if (driving) {
        // Snare on beats 2 and 4, plus a small fill at the end of each section.
        const fill = bar % 8 === 7 && s >= 14;
        if (s === 4 || s === 12 || fill) {
          const level = fill ? 0.16 : 0.3;
          this.noise(g, g.drums, { at: t, gain: level, decay: 0.16, filter: 'bandpass', hz: 1800, q: 0.8 });
          this.tone(g.drums, { type: 'triangle', hz: 190, glideTo: 140, at: t, dur: 0.03, gain: level * 0.5, attack: 0.002, release: 0.08 });
        }
      }
    }

    // Lead hook, only at full intensity.
    if (L >= LEAD_AT) {
      for (const [start, index, length] of HOOKS[section]) {
        if (start !== step % 32) continue;
        const hz = midiToHz(ladder(chord, 60)[index]);
        for (const cents of [-7, 7]) {
          this.tone(g.leadFilter, { type: 'sawtooth', hz, at: t, dur: dur * length * 0.9, gain: 0.04, attack: 0.02, release: 0.15, detune: cents });
        }
      }
    }
  }

  // --------------------------------------------------------------- voices

  /** One oscillator note with an attack/release envelope; cleans itself up. */
  private tone(dest: AudioNode, n: ToneSpec): void {
    const ctx = dest.context;
    const attack = n.attack ?? 0.005;
    const release = n.release ?? 0.1;
    const releaseAt = n.at + Math.max(attack, n.dur);
    const osc = ctx.createOscillator();
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.hz, n.at);
    if (n.glideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(n.glideTo, releaseAt);
    if (n.detune !== undefined) osc.detune.value = n.detune;
    const env = ctx.createGain();
    this.envelope(env.gain, n.at, attack, releaseAt, release, n.gain);
    osc.connect(env).connect(dest);
    osc.start(n.at);
    osc.stop(releaseAt + release + 0.02);
    osc.onended = () => env.disconnect();
  }

  /** A burst of filtered noise (hats, snare, whoosh) from the shared buffer. */
  private noise(g: Graph, dest: AudioNode, n: NoiseSpec): void {
    const attack = n.attack ?? 0.002;
    const end = n.at + attack + n.decay;
    const src = g.ctx.createBufferSource();
    src.buffer = g.noise;
    src.loop = true;
    const filter = g.ctx.createBiquadFilter();
    filter.type = n.filter;
    filter.frequency.setValueAtTime(n.hz, n.at);
    if (n.sweepTo !== undefined) filter.frequency.exponentialRampToValueAtTime(n.sweepTo, end);
    filter.Q.value = n.q ?? 0.7;
    const env = g.ctx.createGain();
    this.envelope(env.gain, n.at, attack, n.at + attack, n.decay, n.gain);
    src.connect(filter).connect(env).connect(dest);
    src.start(n.at, Math.random() * 0.5);
    src.stop(end + 0.02);
    src.onended = () => env.disconnect();
  }

  /** Click-free envelope: linear attack, hold, then an exponential release. */
  private envelope(param: AudioParam, at: number, attack: number, releaseAt: number, release: number, peak: number): void {
    param.setValueAtTime(0, at);
    param.linearRampToValueAtTime(peak, at + attack);
    param.setTargetAtTime(0, releaseAt, release / 5); // ~1 % left after `release`
  }
}
