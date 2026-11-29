import type { JSX } from 'preact';
import { app, go, openMission, profileVersion, settingsOpen } from '../../app/state';
import { artUrl } from '../../render/assets';
import { ACTS, actOf } from '../../story/campaign';
import { Art, Button } from '../common';

export function Title(): JSX.Element {
  void profileVersion.value;
  const { profile } = app();
  const next = profile.nextMission;
  const act = ACTS[actOf(next).id - 1];
  return (
    <div class="screen title-screen" data-testid="title">
      <Art name="title" class="title-art" />
      <div class="title-veil" />
      <div class="title-sparks" />
      <div class="title-content">
        <img class="title-logo" src={artUrl('logo')} alt="Geometric Defense" draggable={false} />
        <p class="title-tagline">The city of light is under siege. Draw the line.</p>
        <div class="title-menu">
          {profile.started ? (
            <>
              <Button class="primary big" testId="continue" onClick={() => go({ name: 'campaign', act: act.id })}>
                Continue
                <small>
                  {profile.campaignDone ? 'Campaign complete' : `Act ${act.id} · ${next.title}`}
                </small>
              </Button>
            </>
          ) : (
            <Button class="primary big" testId="new-game" onClick={() => openMission(next)}>
              New game
            </Button>
          )}
          {profile.started && <Button onClick={() => go({ name: 'codex' })}>Codex</Button>}
          {profile.started && (
            // One click: erases the progress (settings are kept) and starts again from the intro.
            <Button
              class="ghost"
              testId="start-over"
              onClick={() => {
                profile.reset();
                openMission(profile.nextMission);
              }}
            >
              Start over
              <small>Erases all progress</small>
            </Button>
          )}
          <Button testId="settings" onClick={() => (settingsOpen.value = true)}>
            Settings
          </Button>
        </div>
      </div>
      <div class="title-foot">
        City of Light · v1 ·{' '}
        <a href="../" data-testid="versions">
          Other versions
        </a>
      </div>
    </div>
  );
}
