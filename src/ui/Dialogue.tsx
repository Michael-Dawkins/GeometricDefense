import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { app } from '../app/state';
import { artUrl } from '../render/assets';
import { CAST, type Line, portrait } from '../story/cast';

const CHARS_PER_SECOND = 42;

/** Reveals a text letter by letter. Returns the visible part and a way to show it all. */
export function useTypewriter(text: string, key: unknown): { shown: string; done: boolean; finish: () => void } {
  const [count, setCount] = useState(0);
  const timer = useRef(0);
  useEffect(() => {
    setCount(0);
    const started = performance.now();
    timer.current = window.setInterval(() => {
      const n = Math.floor(((performance.now() - started) / 1000) * CHARS_PER_SECOND);
      setCount(n);
      if (n >= text.length) window.clearInterval(timer.current);
    }, 30);
    return () => window.clearInterval(timer.current);
  }, [text, key]);
  return {
    shown: text.slice(0, count),
    done: count >= text.length,
    finish: () => {
      window.clearInterval(timer.current);
      setCount(text.length);
    },
  };
}

/** Speaks the lines one after the other and calls `onDone` after the last. */
export function useSpokenLines(lines: Line[], onDone: () => void): { index: number; line: Line; next: () => void } {
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const advance = (from: number) => {
    if (indexRef.current !== from) return;
    if (from + 1 >= lines.length) {
      indexRef.current = -1;
      doneRef.current();
    } else {
      indexRef.current = from + 1;
      setIndex(from + 1);
    }
  };

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    void app()
      .audio.speak(lines[index])
      .then(() => {
        if (cancelled) return;
        // A breath between two lines, then on to the next by itself.
        timer = window.setTimeout(() => advance(index), 650);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [index, lines]);

  useEffect(() => () => app().audio.stopVoice(), []);

  return {
    index,
    line: lines[Math.min(index, lines.length - 1)],
    next: () => {
      app().audio.stopVoice();
      advance(indexRef.current);
    },
  };
}

interface DialogueProps {
  lines: Line[];
  onDone: () => void;
  /** Shown above the box, e.g. "BRIEFING". */
  label?: string;
}

/** A conversation: portrait, name, text typed out and voiced. Click or Space for the next line. */
export function Dialogue({ lines, onDone, label }: DialogueProps): JSX.Element {
  const { index, line, next } = useSpokenLines(lines, onDone);
  const { shown, done, finish } = useTypewriter(line.text, index);
  const who = CAST[line.who];
  const side = line.who === 'vega' || line.who === 'kite' ? 'left' : 'right';

  const onAdvance = () => {
    if (!done) finish();
    else next();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.code === 'Enter') {
        event.preventDefault();
        onAdvance();
      } else if (event.code === 'Escape') {
        onDone();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div class={`dialogue side-${side}`} onClick={onAdvance} data-testid="dialogue">
      <img key={`${line.who}-${line.mood ?? ''}`} class={`dialogue-portrait who-${line.who}`} src={artUrl(portrait(line))} alt="" draggable={false} />
      <div class="dialogue-box" style={{ '--accent': who.color }}>
        {label && <div class="dialogue-label">{label}</div>}
        <div class="dialogue-name">
          {who.name}
          <span class="dialogue-role">{who.role}</span>
        </div>
        <div class="dialogue-text">
          {shown}
          <span class="dialogue-ghost">{line.text.slice(shown.length)}</span>
        </div>
        <div class="dialogue-foot">
          <span class="dialogue-progress">
            {index + 1} / {lines.length}
          </span>
          <button
            type="button"
            class="btn ghost small"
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
      </div>
    </div>
  );
}
