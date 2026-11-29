import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { app, deploy, go, profileVersion } from '../../app/state';
import { artUrl } from '../../render/assets';
import { type Mission, type Unlock, actOf, challengeText } from '../../story/campaign';
import { MISSION_SCRIPTS } from '../../story/script';
import { ABILITY_HINT, ABILITY_NAME, Art, Button, ENERGY_COLOR, ENERGY_HINT, ENERGY_NAME, Medal, ShapeIcon, TOWER_HINT, TOWER_NAME } from '../common';
import { Dialogue } from '../Dialogue';
import { ENEMY_INFO } from './Codex';

function UnlockCard({ unlock }: { unlock: Unlock }): JSX.Element | null {
  switch (unlock.kind) {
    case 'tower':
      return (
        <div class="unlock">
          <ShapeIcon shape={unlock.id} size={44} />
          <div>
            <b>{TOWER_NAME[unlock.id]} tower</b>
            <span>{TOWER_HINT[unlock.id]}</span>
          </div>
        </div>
      );
    case 'energy':
      return (
        <div class="unlock" style={{ color: ENERGY_COLOR[unlock.id] }}>
          <i class="energy-dot big" />
          <div>
            <b>{ENERGY_NAME[unlock.id]} energy</b>
            <span>{ENERGY_HINT[unlock.id]}</span>
          </div>
        </div>
      );
    case 'ability':
      return (
        <div class="unlock">
          <img src={artUrl(`icon-${unlock.id}`)} alt="" width="48" height="48" />
          <div>
            <b>{ABILITY_NAME[unlock.id]}</b>
            <span>{ABILITY_HINT[unlock.id]}</span>
          </div>
        </div>
      );
    case 'targeting':
      return (
        <div class="unlock">
          <span class="glyph">◎</span>
          <div>
            <b>Targeting modes</b>
            <span>First, last, strongest or weakest</span>
          </div>
        </div>
      );
    case 'lab':
      return (
        <div class="unlock">
          <span class="glyph">✦</span>
          <div>
            <b>The Lab opens after this mission</b>
            <span>Spend shards on permanent boosts</span>
          </div>
        </div>
      );
  }
}

export function Briefing({ mission }: { mission: Mission }): JSX.Element {
  void profileVersion.value;
  const { profile } = app();
  const replay = profile.won(mission.id);
  const [talking, setTalking] = useState(!replay);
  const act = actOf(mission);
  const record = profile.record(mission.id);

  return (
    <div class="screen briefing" style={{ '--accent': act.color }} data-testid="briefing">
      <Art name={`loc-${mission.id}`} class="briefing-art" />
      <div class="briefing-veil" />
      <header class="briefing-head">
        <span class="eyebrow">
          Act {act.id} · {act.name} · Mission {mission.index}
        </span>
        <h1>{mission.title}</h1>
        <p class="tagline">{mission.tagline}</p>
      </header>

      {talking ? (
        <Dialogue lines={MISSION_SCRIPTS[mission.id].briefing} label="Briefing" onDone={() => setTalking(false)} />
      ) : (
        <div class="deploy-panel" data-testid="deploy-panel">
          <div class="deploy-columns">
            <section>
              <h3>Objectives</h3>
              <ul class="objectives">
                <li>
                  <Medal kind="victory" on={record?.medals.victory ?? false} />
                  Hold through {mission.rules.waves} waves
                </li>
                <li>
                  <Medal kind="flawless" on={record?.medals.flawless ?? false} />
                  Let nothing through
                </li>
                <li>
                  <Medal kind="challenge" on={record?.medals.challenge ?? false} />
                  {challengeText(mission.challenge)}
                </li>
              </ul>
            </section>
            {mission.unlocks.length > 0 && (
              <section>
                <h3>New</h3>
                <div class="unlocks">
                  {mission.unlocks.map((u, i) => (
                    <UnlockCard key={i} unlock={u} />
                  ))}
                </div>
              </section>
            )}
            {mission.newEnemies.length > 0 && (
              <section>
                <h3>New threats</h3>
                <div class="unlocks">
                  {mission.newEnemies.map((kind) => (
                    <div class="unlock threat" key={kind}>
                      <img src={artUrl(`codex-enemy-${kind}`)} alt="" width="56" height="56" />
                      <div>
                        <b>{ENEMY_INFO[kind].name}</b>
                        <span>{ENEMY_INFO[kind].short}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
          <div class="deploy-actions">
            <Button class="ghost" onClick={() => go({ name: 'campaign', act: act.id })}>
              ◂ Map
            </Button>
            {!talking && (
              <Button class="ghost" onClick={() => setTalking(true)}>
                Hear the briefing
              </Button>
            )}
            <Button class="primary big" testId="deploy" onClick={() => deploy(mission)}>
              Deploy
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
