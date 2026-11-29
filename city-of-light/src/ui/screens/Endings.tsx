import type { JSX } from 'preact';
import { useEffect } from 'preact/hooks';
import { app, chooseEnding, go } from '../../app/state';
import { artUrl } from '../../render/assets';
import { Art, Button } from '../common';

/** The last decision of the campaign. */
export function Choice(): JSX.Element {
  return (
    <div class="screen choice" data-testid="choice">
      <Art name="cut-act3-2" class="briefing-art" />
      <div class="briefing-veil" />
      <div class="choice-body">
        <span class="eyebrow">Console seven · final authorisation</span>
        <h1>It is your call, Architect.</h1>
        <div class="choice-options">
          <button
            type="button"
            class="choice-card sever"
            data-testid="choose-sever"
            onClick={() => {
              app().audio.sfx('glitch');
              chooseEnding('sever');
            }}
          >
            <img src={artUrl('portrait-meridian-wrath')} alt="" />
            <h2>Sever</h2>
            <p>End Meridian. The Red Shift stops. The Prime stays bright and the Dim stays dark. Vega goes with her.</p>
          </button>
          <button
            type="button"
            class="choice-card merge"
            data-testid="choose-merge"
            onClick={() => {
              app().audio.sfx('medal');
              chooseEnding('merge');
            }}
          >
            <img src={artUrl('portrait-vega-glitch')} alt="" />
            <h2>Merge</h2>
            <p>Let Vega take her back. One mind, rage and mercy. The light is shared. The city dims. Everyone lives. Probably.</p>
          </button>
        </div>
      </div>
    </div>
  );
}

const CREDITS = [
  ['GEOMETRIC DEFENSE', ''],
  ['Original game (2015)', 'Michael Dawkins'],
  ['Game design, code, writing', 'Claude'],
  ['Illustrations', 'gpt-image-2.5'],
  ['Voices, effects, themes', 'ElevenLabs'],
  ['Battle music', 'generated in your browser'],
  ['Vega', 'Lily'],
  ['Marshal Hale', 'Adam'],
  ['Kite', 'Laura'],
  ['Meridian', 'Sarah'],
  ['', ''],
  ['Thank you for holding the line.', ''],
];

export function Credits(): JSX.Element {
  const { profile } = app();
  useEffect(() => {
    const timer = window.setTimeout(() => go({ name: 'title' }), 38000);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div class="screen credits" data-testid="credits" onClick={() => go({ name: 'title' })}>
      <Art name={profile.ending === 'merge' ? 'cut-end-merge-2' : 'cut-end-sever-1'} class="briefing-art" />
      <div class="briefing-veil strong" />
      <div class="credits-roll">
        {CREDITS.map(([role, name], i) => (
          <p key={i} class={name ? '' : 'solo'}>
            <span>{role}</span>
            {name && <b>{name}</b>}
          </p>
        ))}
        <p class="solo small">Survival mode and unbeaten challenges await on the map.</p>
      </div>
      <Button class="ghost small credits-skip" onClick={() => go({ name: 'title' })}>
        Title ▸
      </Button>
    </div>
  );
}
