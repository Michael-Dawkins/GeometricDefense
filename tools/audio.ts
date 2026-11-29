// Generates the game's voices, sound effects and music with ElevenLabs.
//
//   npx vite-node tools/audio.ts voices [--limit 4]   every line of src/story/script.ts
//   npx vite-node tools/audio.ts sfx                  the effects listed below
//   npx vite-node tools/audio.ts music                the tracks listed below
//
// Files that already exist are skipped, so the script can be re-run safely and
// only pays for what changed. The key is read from ELEVENLABS_API_KEY or from
// ~/.config/mimamo/elevenlabs_api_key and never printed.
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { type Who, voiceKey } from '../src/story/cast';
import { allLines } from '../src/story/script';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'public/assets');
const LOG = join(ROOT, 'tools/audio-log.jsonl');
const API = 'https://api.elevenlabs.io/v1';

const VOICES: Record<Who, { id: string; stability: number }> = {
  vega: { id: 'pFZP5JQG7iQjIQuC4Bku', stability: 0.5 }, // Lily, velvety, British
  orin: { id: 'pNInz6obpgDQGcFmaJgB', stability: 0.5 }, // Adam, dominant, firm
  kite: { id: 'FGY2WhTYpPnrIDTdsKH5', stability: 0.5 }, // Laura, enthusiast, quirky
  meridian: { id: 'EXAVITQu4vr4xnSDxMaL', stability: 0.5 }, // Sarah, mature, confident
};

const SFX: Record<string, { text: string; seconds: number }> = {
  'ability-overclock': { text: 'electric power surge, turbine spinning up fast, bright sci-fi energy whine', seconds: 2 },
  'ability-stasis': { text: 'time freezing: deep reversed whoosh ending in an icy crystalline shimmer', seconds: 2.5 },
  'ability-aegis': { text: 'energy shield dome activating, resonant harmonic hum swelling, protective', seconds: 2.5 },
  'lance-charge': { text: 'orbital laser charging up, rising high-pitched electric tone', seconds: 1 },
  'lance-impact': { text: 'massive orbital laser strike impact, huge deep bass boom with electric crackle', seconds: 3 },
  'boss-arrive': { text: 'ominous deep cinematic braam horn hit, dark sci-fi threat, long tail', seconds: 4 },
  'boss-phase': { text: 'huge pane of glass shattering mixed with a distorted digital glitch scream', seconds: 3 },
  evolve: { text: 'power-up transformation, rising synth sparkle and shimmer, magical technology', seconds: 2 },
  'wave-start': { text: 'short futuristic alert: two descending synth alarm tones', seconds: 1.5 },
  medal: { text: 'bright rewarding chime, crystal bell arpeggio, achievement', seconds: 1.5 },
  'ui-open': { text: 'soft futuristic interface whoosh, panel sliding open', seconds: 0.7 },
  'ui-click': { text: 'clean short futuristic interface click, soft digital tick', seconds: 0.5 },
  'comms-open': { text: 'short radio transmission chirp, digital comms beep', seconds: 0.5 },
  glitch: { text: 'digital glitch burst, data corruption stutter, short', seconds: 0.8 },
};

const STYLE = 'instrumental, no vocals, high production value, analog synthesizers, cinematic synthwave score';
const MUSIC: Record<string, { prompt: string; seconds: number }> = {
  title: { prompt: `Main theme of a neon sci-fi game: melancholic yet heroic, slow build, warm pads, a memorable lead melody over pulsing arpeggios, 92 bpm, ${STYLE}`, seconds: 80 },
  map: { prompt: `Calm contemplative ambient synth music for a campaign map, soft pads, distant arpeggio, hopeful and mysterious, 80 bpm, ${STYLE}`, seconds: 60 },
  act1: { prompt: `Driving synthwave battle music, neon city at night, determined and hopeful tension, steady kick, bright arpeggios, 110 bpm, loopable, ${STYLE}`, seconds: 90 },
  act2: { prompt: `Industrial synthwave battle music in a giant foundry, heavy metallic percussion, gritty bass, relentless momentum, 118 bpm, loopable, ${STYLE}`, seconds: 90 },
  act3: { prompt: `Mysterious melancholic electronic battle music in a cathedral of data, glassy arpeggios, deep sub bass, aching chords, steady pulse, 106 bpm, loopable, ${STYLE}`, seconds: 90 },
  act4: { prompt: `Urgent epic electronic battle music for a last stand, soaring pads like a choir, fast arpeggios, powerful drums, emotional, 126 bpm, loopable, ${STYLE}`, seconds: 90 },
  boss: { prompt: `Intense dark boss battle music, aggressive distorted bass, pounding drums, tragic melody, relentless, 132 bpm, loopable, ${STYLE}`, seconds: 90 },
  victory: { prompt: `Short triumphant victory fanfare, bright synth brass and arpeggios resolving warmly, ${STYLE}`, seconds: 12 },
  defeat: { prompt: `Short sombre defeat sting, descending synth pads fading into darkness, ${STYLE}`, seconds: 10 },
  ending: { prompt: `Emotional ending theme, gentle piano with warm analog pads, bittersweet and peaceful, slow, 70 bpm, ${STYLE}`, seconds: 70 },
};

function apiKey(): string {
  const key = process.env.ELEVENLABS_API_KEY ?? readFileSync(join(homedir(), '.config/mimamo/elevenlabs_api_key'), 'utf8');
  return key.trim();
}

async function post(path: string, body: unknown): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'xi-api-key': apiKey(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    const detail = (await response.text()).slice(0, 300);
    if (attempt >= 3 || (response.status < 500 && response.status !== 429)) {
      throw new Error(`ElevenLabs ${path} -> ${response.status}: ${detail}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
  }
}

function log(entry: Record<string, unknown>): void {
  appendFileSync(LOG, `${JSON.stringify({ time: new Date().toISOString(), ...entry })}\n`);
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    }),
  );
}

async function voices(limit: number): Promise<void> {
  const dir = join(OUT, 'voice');
  mkdirSync(dir, { recursive: true });
  const seen = new Set<string>();
  const todo = allLines().filter((line) => {
    const key = voiceKey(line);
    if (seen.has(key) || existsSync(join(dir, `${key}.mp3`))) return false;
    seen.add(key);
    return true;
  });
  const batch = todo.slice(0, limit);
  const characters = batch.reduce((sum, line) => sum + (line.tts ?? line.text).length, 0);
  console.log(`${todo.length} lines to voice, doing ${batch.length} now (${characters} characters)`);
  await pool(batch, 3, async (line) => {
    const voice = VOICES[line.who];
    const text = line.tts ?? line.text;
    const audio = await post(`/text-to-speech/${voice.id}?output_format=mp3_44100_64`, {
      text,
      model_id: 'eleven_v3',
      voice_settings: { stability: voice.stability },
    });
    writeFileSync(join(dir, `${voiceKey(line)}.mp3`), audio);
    log({ kind: 'voice', who: line.who, characters: text.length, bytes: audio.length });
  });
}

async function sfx(): Promise<void> {
  const dir = join(OUT, 'sfx');
  mkdirSync(dir, { recursive: true });
  const todo = Object.entries(SFX).filter(([name]) => !existsSync(join(dir, `${name}.mp3`)));
  console.log(`${todo.length} effects to make`);
  await pool(todo, 3, async ([name, spec]) => {
    const audio = await post('/sound-generation?output_format=mp3_44100_128', {
      text: spec.text,
      duration_seconds: spec.seconds,
      prompt_influence: 0.45,
    });
    writeFileSync(join(dir, `${name}.mp3`), audio);
    log({ kind: 'sfx', name, seconds: spec.seconds, bytes: audio.length });
  });
}

async function music(): Promise<void> {
  const dir = join(OUT, 'music');
  mkdirSync(dir, { recursive: true });
  const todo = Object.entries(MUSIC).filter(([name]) => !existsSync(join(dir, `${name}.mp3`)));
  console.log(`${todo.length} tracks to compose`);
  await pool(todo, 2, async ([name, spec]) => {
    const audio = await post('/music?output_format=mp3_44100_128', {
      prompt: spec.prompt,
      music_length_ms: Math.round(spec.seconds * 1000),
    });
    writeFileSync(join(dir, `${name}.mp3`), audio);
    log({ kind: 'music', name, seconds: spec.seconds, bytes: audio.length });
    console.log(`  ${name} done`);
  });
}

const [command, ...rest] = process.argv.slice(2);
const limitIndex = rest.indexOf('--limit');
const limit = limitIndex >= 0 ? Number(rest[limitIndex + 1]) : Infinity;
const run = command === 'voices' ? voices(limit) : command === 'sfx' ? sfx() : command === 'music' ? music() : null;
if (!run) {
  console.error('usage: audio.ts voices [--limit n] | sfx | music');
  process.exit(1);
}
run.then(
  () => console.log('done'),
  (error: unknown) => {
    console.error(String(error));
    process.exit(1);
  },
);
