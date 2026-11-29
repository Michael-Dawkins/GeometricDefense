import type { JSX } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { app } from '../app/state';
import { artUrl } from '../render/assets';
import { CAST, type Line } from '../story/cast';
import { CUTSCENES } from '../story/script';
import { useSpokenLines, useTypewriter } from './Dialogue';

/** Illustrated story panels: slow pan, narration, glitch between panels. */
export function Cutscene({ id, onDone }: { id: string; onDone: () => void }): JSX.Element {
  const panels = CUTSCENES[id] ?? [];
  // One flat list of lines, each remembering its panel.
  const flat = useMemo(() => panels.flatMap((panel, p) => panel.lines.map((line) => ({ line, p }))), [id]);
  const lines = useMemo<Line[]>(() => flat.map((f) => f.line), [flat]);
  const { index, line, next } = useSpokenLines(lines, onDone);
  const panelIndex = flat[Math.min(index, flat.length - 1)]?.p ?? 0;
  const { shown, done, finish } = useTypewriter(line.text, index);
  const [glitch, setGlitch] = useState(0);

  useEffect(() => {
    setGlitch((g) => g + 1);
    app().audio.sfx('glitch');
  }, [panelIndex]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.code === 'Enter') {
        event.preventDefault();
        if (!done) finish();
        else next();
      } else if (event.code === 'Escape') {
        onDone();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const who = CAST[line.who];
  return (
    <div class="cutscene" data-testid="cutscene" onClick={() => (done ? next() : finish())}>
      {panels.map((panel, p) => (
        <div
          key={panel.art}
          class={`cutscene-panel ${p === panelIndex ? 'on' : ''} pan-${p % 4}`}
          style={{ backgroundImage: `url(${artUrl(panel.art)})` }}
        />
      ))}
      <div key={glitch} class="cutscene-glitch" />
      <div class="cutscene-bars" />
      <div class="cutscene-caption" style={{ '--accent': who.color }}>
        <span class="cutscene-who">{who.name}</span>
        <p>
          {shown}
          <span class="dialogue-ghost">{line.text.slice(shown.length)}</span>
        </p>
      </div>
      <button
        type="button"
        class="btn ghost small cutscene-skip"
        data-testid="skip"
        onClick={(event) => {
          event.stopPropagation();
          app().audio.sfx('ui-click');
          onDone();
        }}
      >
        Skip ▸▸
      </button>
    </div>
  );
}
