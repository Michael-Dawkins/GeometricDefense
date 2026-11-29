import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { app, go, profileVersion, settingsOpen } from '../../app/state';
import { Button } from '../common';

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }): JSX.Element {
  return (
    <label class="slider">
      <span>{label}</span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={value}
        onInput={(event) => onChange(Number((event.target as HTMLInputElement).value))}
      />
      <em>{Math.round(value * 100)}</em>
    </label>
  );
}

export function Settings(): JSX.Element | null {
  void profileVersion.value;
  const { profile, audio } = app();
  const [confirm, setConfirm] = useState(false);
  if (!settingsOpen.value) return null;
  const s = profile.settings;
  const close = () => {
    setConfirm(false);
    settingsOpen.value = false;
  };
  return (
    <div class="modal-backdrop" onClick={(event) => event.target === event.currentTarget && close()} data-testid="settings-panel">
      <div class="modal">
        <h2>Settings</h2>
        <Slider label="Music" value={s.music} onChange={(music) => profile.updateSettings({ music })} />
        <Slider
          label="Effects"
          value={s.sound}
          onChange={(sound) => {
            profile.updateSettings({ sound });
            audio.sfx('ui-click');
          }}
        />
        <Slider label="Voices" value={s.voice} onChange={(voice) => profile.updateSettings({ voice })} />
        <label class="toggle">
          <input type="checkbox" checked={s.reducedEffects} onChange={(e) => profile.updateSettings({ reducedEffects: (e.target as HTMLInputElement).checked })} />
          <span>Lighter visual effects (for slow devices)</span>
        </label>
        <div class="modal-actions">
          {confirm ? (
            <>
              <Button class="ghost" onClick={() => setConfirm(false)}>
                Keep my progress
              </Button>
              <Button
                class="danger"
                testId="reset-confirm"
                onClick={() => {
                  profile.reset();
                  close();
                  go({ name: 'title' });
                }}
              >
                Erase everything
              </Button>
            </>
          ) : (
            <>
              <Button class="ghost small" testId="reset" onClick={() => setConfirm(true)}>
                Reset progress
              </Button>
              <Button class="primary" onClick={close}>
                Done
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
