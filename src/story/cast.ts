export type Who = 'vega' | 'orin' | 'kite' | 'meridian';

export interface Character {
  name: string;
  role: string;
  /** CSS colour of the character's name and frame. */
  color: string;
  /** Portrait used when a line gives no mood. */
  mood: string;
  moods: string[];
}

export const CAST: Record<Who, Character> = {
  vega: { name: 'VEGA', role: 'Tactical intelligence', color: '#3adcff', mood: 'neutral', moods: ['neutral', 'concerned', 'glitch'] },
  orin: { name: 'MARSHAL HALE', role: 'Commander of the Wardens', color: '#ffb347', mood: 'stern', moods: ['stern', 'angry', 'weary'] },
  kite: { name: 'KITE', role: 'Field engineer', color: '#fff25a', mood: 'grin', moods: ['grin', 'worried', 'determined'] },
  meridian: { name: 'MERIDIAN', role: 'The Red Shift', color: '#ff4d6d', mood: 'calm', moods: ['calm', 'wrath'] },
};

export interface Line {
  who: Who;
  mood?: string;
  text: string;
  /** What the voice actor reads, when it differs from the text (stage directions in brackets). */
  tts?: string;
}

/** Name of the voice file of a line: the speaker and a hash of what is said. */
export function voiceKey(line: Line): string {
  const source = `${line.who}|${line.tts ?? line.text}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${line.who}-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function portrait(line: Line): string {
  return `portrait-${line.who}-${line.mood ?? CAST[line.who].mood}`;
}
