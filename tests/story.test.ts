import { describe, expect, it } from 'vitest';
import { CAST, voiceKey } from '../src/story/cast';
import { CUTSCENES, MISSION_SCRIPTS, allLines } from '../src/story/script';

describe('the script', () => {
  it('has a briefing, comms and a debrief for the twelve missions', () => {
    const ids = Object.keys(MISSION_SCRIPTS);
    expect(ids).toEqual(Array.from({ length: 12 }, (_, i) => `m${String(i + 1).padStart(2, '0')}`));
    for (const script of Object.values(MISSION_SCRIPTS)) {
      expect(script.briefing.length).toBeGreaterThanOrEqual(3);
      expect(script.debrief.length).toBeGreaterThanOrEqual(3);
      expect(script.comms.length).toBeGreaterThanOrEqual(2);
    }
    expect(Object.keys(CUTSCENES)).toEqual(['intro', 'act1', 'act2', 'act3', 'act4', 'sever', 'merge']);
  });

  it('only uses moods that have a portrait, and keeps lines short enough to read', () => {
    for (const line of allLines()) {
      expect(CAST[line.who].moods, `${line.who}: ${line.text}`).toContain(line.mood ?? CAST[line.who].mood);
      expect(line.text.length, line.text).toBeLessThanOrEqual(190);
      expect(line.text.trim().length).toBeGreaterThan(0);
    }
  });

  it('gives each distinct line its own voice file', () => {
    const lines = allLines();
    const keys = new Map<string, string>();
    for (const line of lines) {
      const key = voiceKey(line);
      const said = `${line.who}|${line.tts ?? line.text}`;
      expect(keys.get(key) ?? said).toBe(said);
      keys.set(key, said);
    }
    expect(keys.size).toBeGreaterThan(150);
    const characters = [...keys.values()].reduce((sum, said) => sum + said.split('|')[1].length, 0);
    // Voice budget: keep the whole script under 18 000 characters.
    expect(characters).toBeLessThan(18000);
    console.info(`script: ${lines.length} lines, ${keys.size} distinct, ${characters} characters`);
  });
});
