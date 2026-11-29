import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { BattleResult } from '../../app/battle';
import { type Taunt, afterVictory, app, deploy, fetchTaunt, go } from '../../app/state';
import { SHARDS, type MissionOutcome } from '../../meta/profile';
import { artUrl } from '../../render/assets';
import { actOf, challengeText } from '../../story/campaign';
import { CAST, type Line } from '../../story/cast';
import { BARKS, MISSION_SCRIPTS } from '../../story/script';
import { Art, Button, Medal, Shards, formatTime } from '../common';
import { Dialogue, useTypewriter } from '../Dialogue';

function TauntLine({ taunt }: { taunt: Taunt }): JSX.Element {
  const { shown } = useTypewriter(taunt.line, taunt.line);
  const who = CAST[taunt.who];
  return (
    <div class="taunt" style={{ '--accent': who.color }} data-testid="taunt">
      <img src={artUrl(`portrait-${taunt.who}-${who.mood}`)} alt="" />
      <div>
        <span class="eyebrow">Incoming · {who.name}</span>
        <p>{shown}</p>
      </div>
    </div>
  );
}

interface Props {
  result: BattleResult;
  outcome: MissionOutcome | null;
  survivalBest: boolean;
}

export function Debrief({ result, outcome, survivalBest }: Props): JSX.Element {
  const { mission, won, endless } = result;
  const { audio, profile } = app();
  const act = actOf(mission);
  const story = won && !endless;
  const [talking, setTalking] = useState(story);
  const [taunt, setTaunt] = useState<Taunt | null>(null);
  const [defeatLine] = useState<Line>(() => {
    const pool = mission.index >= 3 && Math.random() < 0.5 ? BARKS.defeatMeridian : BARKS.defeat;
    return pool[Math.floor(Math.random() * pool.length)];
  });

  useEffect(() => {
    if (endless) return;
    let alive = true;
    void fetchTaunt(result).then((t) => {
      if (alive) setTaunt(t);
    });
    return () => {
      alive = false;
    };
  }, [result]);

  useEffect(() => {
    if (talking) return;
    if (won) audio.sfx('medal');
    else if (!endless) void audio.speak(defeatLine);
  }, [talking]);

  if (talking) {
    return (
      <div class="screen briefing" style={{ '--accent': act.color }} data-testid="debrief-talk">
        <Art name={`loc-${mission.id}`} class="briefing-art" />
        <div class="briefing-veil" />
        <header class="briefing-head">
          <span class="eyebrow">Mission {mission.index} · Debrief</span>
          <h1>{mission.title}</h1>
        </header>
        <Dialogue lines={MISSION_SCRIPTS[mission.id].debrief} label="Debrief" onDone={() => setTalking(false)} />
      </div>
    );
  }

  const stats = result.stats;
  const medals = outcome?.medals;
  return (
    <div class={`screen debrief ${won ? 'won' : 'lost'}`} style={{ '--accent': won ? '#3adcff' : '#ff4d6d' }} data-testid="debrief">
      <Art name={endless ? `loc-${mission.id}` : won ? 'victory' : 'defeat'} class="debrief-art" />
      <div class="briefing-veil" />
      <div class="debrief-panel">
        <span class="eyebrow">
          {endless ? 'Survival' : `Mission ${mission.index}`} · {mission.title}
        </span>
        <h1 class="debrief-title">{endless ? `Wave ${result.wave}` : won ? 'Mission complete' : 'The Prime is dark'}</h1>
        {endless && <p class="tagline">{survivalBest ? 'A new record on this map.' : `Best: wave ${profile.survivalBest(mission.map)}`}</p>}

        {medals && outcome && (
          <ul class="medal-list">
            <li class={medals.victory ? 'on' : ''}>
              <Medal kind="victory" on fresh={outcome.fresh.victory} />
              <span>Victory</span>
              {outcome.fresh.victory && <em>+{SHARDS.victory}</em>}
            </li>
            <li class={medals.flawless ? 'on' : ''}>
              <Medal kind="flawless" on={medals.flawless} fresh={outcome.fresh.flawless} />
              <span>Flawless: nothing got through</span>
              {outcome.fresh.flawless && <em>+{SHARDS.flawless}</em>}
            </li>
            <li class={medals.challenge ? 'on' : ''}>
              <Medal kind="challenge" on={medals.challenge} fresh={outcome.fresh.challenge} />
              <span>{challengeText(mission.challenge)}</span>
              {outcome.fresh.challenge && <em>+{SHARDS.challenge}</em>}
            </li>
          </ul>
        )}

        {outcome && (outcome.shards > 0 || outcome.booster !== null || outcome.unlockedNext !== null) && (
          <div class="rewards">
            {outcome.shards > 0 && (
              <div class="reward">
                <Shards amount={outcome.shards} /> shards for the Lab
              </div>
            )}
            {outcome.booster && <div class="reward">+1 {outcome.booster} booster tile</div>}
            {outcome.unlockedNext && <div class="reward">Next: {outcome.unlockedNext.title}</div>}
            {outcome.fresh.victory && mission.index === 3 && <div class="reward">The Lab is open</div>}
          </div>
        )}

        {!won && !endless && (
          <p class="defeat-line" style={{ '--accent': CAST[defeatLine.who].color }}>
            <b>{CAST[defeatLine.who].name}</b> {defeatLine.text}
          </p>
        )}

        <div class="stat-row">
          <div>
            <b>{result.score}</b>
            <span>score{outcome?.newBest ? ' · best' : ''}</span>
          </div>
          <div>
            <b>{formatTime(result.seconds)}</b>
            <span>time</span>
          </div>
          <div>
            <b>{stats.kills}</b>
            <span>kills</span>
          </div>
          <div>
            <b>x{stats.bestCombo}</b>
            <span>best combo</span>
          </div>
          <div>
            <b>{result.maxLives - result.lives}</b>
            <span>lives lost</span>
          </div>
        </div>

        {taunt && <TauntLine taunt={taunt} />}

        <div class="deploy-actions">
          {won && !endless ? (
            <>
              <Button class="ghost" onClick={() => deploy(mission)}>
                Play again
              </Button>
              {profile.labOpen && mission.index !== 12 && (
                <Button onClick={() => go({ name: 'lab' })}>Lab</Button>
              )}
              <Button class="primary big" testId="continue" onClick={() => afterVictory(mission)}>
                Continue
              </Button>
            </>
          ) : (
            <>
              <Button class="ghost" onClick={() => go({ name: 'campaign', act: act.id })}>
                ◂ Map
              </Button>
              {profile.labOpen && <Button onClick={() => go({ name: 'lab' })}>Lab</Button>}
              <Button class="primary big" testId="retry" onClick={() => deploy(mission, endless)}>
                {endless ? 'Again' : 'Try again'}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
