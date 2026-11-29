import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { app, deploy, go, openMission, profileVersion, settingsOpen } from '../../app/state';
import { ACTS, MISSIONS, type Mission, challengeText } from '../../story/campaign';
import { Art, Button, Medal, Shards } from '../common';

export function Campaign({ act: initialAct }: { act?: number }): JSX.Element {
  void profileVersion.value;
  const { profile } = app();
  const reachedAct = ACTS[Math.min(3, Math.floor(Math.min(profile.progress, 11) / 3))].id;
  const [actId, setActId] = useState(initialAct ?? reachedAct);
  const act = ACTS[actId - 1];
  const missions = MISSIONS.filter((m) => m.act === actId);
  const suggested = missions.find((m) => profile.unlocked(m) && !profile.won(m.id)) ?? missions.find((m) => profile.unlocked(m));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected: Mission | undefined = missions.find((m) => m.id === selectedId) ?? suggested;

  const path = missions.map((m, i) => `${i === 0 ? 'M' : 'L'} ${m.node.x} ${m.node.y}`).join(' ');

  return (
    <div class="screen campaign" style={{ '--accent': act.color }} data-testid="campaign">
      <Art key={act.map} name={act.map} class="campaign-art" />
      <div class="campaign-veil" />

      <header class="topbar">
        <Button class="ghost" onClick={() => go({ name: 'title' })}>
          ◂ Title
        </Button>
        <div class="topbar-title">
          <span class="eyebrow">Act {act.id}</span>
          <h1>{act.name}</h1>
          <span class="eyebrow dim">{act.place}</span>
        </div>
        <div class="topbar-actions">
          <Shards amount={profile.shards} />
          {profile.labOpen && (
            <Button testId="lab" onClick={() => go({ name: 'lab' })}>
              Lab
            </Button>
          )}
          <Button onClick={() => go({ name: 'codex' })}>Codex</Button>
          <Button class="ghost" onClick={() => (settingsOpen.value = true)}>
            ⚙
          </Button>
        </div>
      </header>

      <nav class="act-tabs">
        {ACTS.map((a) => {
          const open = profile.progress >= (a.id - 1) * 3;
          return (
            <button
              key={a.id}
              type="button"
              class={`act-tab ${a.id === actId ? 'on' : ''}`}
              disabled={!open}
              style={{ '--accent': a.color }}
              onClick={() => {
                app().audio.sfx('ui-click');
                setActId(a.id);
                setSelectedId(null);
              }}
            >
              <span>{['I', 'II', 'III', 'IV'][a.id - 1]}</span>
              {open ? a.name : 'Locked'}
            </button>
          );
        })}
      </nav>

      <div class="campaign-map">
        <svg class="campaign-path" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d={path} class="path-glow" />
          <path d={path} class="path-line" />
        </svg>
        {missions.map((m) => {
          const record = profile.record(m.id);
          const open = profile.unlocked(m);
          return (
            <button
              key={m.id}
              type="button"
              class={`node ${open ? '' : 'locked'} ${record?.medals.victory ? 'won' : ''} ${selected?.id === m.id ? 'on' : ''}`}
              style={{ left: `${m.node.x}%`, top: `${m.node.y}%` }}
              disabled={!open}
              data-testid={`node-${m.id}`}
              onClick={() => {
                app().audio.sfx('ui-click');
                setSelectedId(m.id);
              }}
            >
              <span class="node-ring">
                <span class="node-number">{m.index}</span>
              </span>
              <span class="node-label">{open ? m.title : '???'}</span>
              <span class="node-medals">
                <Medal kind="victory" on={record?.medals.victory ?? false} />
                <Medal kind="flawless" on={record?.medals.flawless ?? false} />
                <Medal kind="challenge" on={record?.medals.challenge ?? false} />
              </span>
            </button>
          );
        })}
      </div>

      {selected && (
        <aside class="mission-card" key={selected.id}>
          <Art name={`loc-${selected.id}`} class="mission-card-art" />
          <div class="mission-card-body">
            <span class="eyebrow">Mission {selected.index}</span>
            <h2>{selected.title}</h2>
            <p class="tagline">{selected.tagline}</p>
            <ul class="objectives">
              <li>
                <Medal kind="victory" on={profile.record(selected.id)?.medals.victory ?? false} />
                Hold through {selected.rules.waves} waves
              </li>
              <li>
                <Medal kind="flawless" on={profile.record(selected.id)?.medals.flawless ?? false} />
                Let nothing through
              </li>
              <li>
                <Medal kind="challenge" on={profile.record(selected.id)?.medals.challenge ?? false} />
                {challengeText(selected.challenge)}
              </li>
            </ul>
            {profile.record(selected.id) && <p class="best">Best score {profile.record(selected.id)?.score}</p>}
            <div class="mission-card-actions">
              <Button class="primary" testId="open-mission" onClick={() => openMission(selected)}>
                {profile.won(selected.id) ? 'Replay' : 'Briefing'}
              </Button>
              {profile.won(selected.id) && (
                <Button title="Endless waves on this map" onClick={() => deploy(selected, true)}>
                  Survival
                  {profile.survivalBest(selected.map) > 0 && <small>best wave {profile.survivalBest(selected.map)}</small>}
                </Button>
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
