import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { app, go, profileVersion } from '../../app/state';
import { BRANCHES, LAB, type LabNode } from '../../meta/lab';
import { artUrl } from '../../render/assets';
import { Button, Shards } from '../common';

const QUIPS = [
  'Shards in, upgrades out. Do not ask what happens in between.',
  'Everything here is tested. Mostly on Orin’s patience.',
  'Pick a branch. Or all of them. I love all my children equally.',
  'Evolutions need a level-four tower. And nerve.',
];

export function Lab(): JSX.Element {
  void profileVersion.value;
  const { profile, audio } = app();
  const [quip, setQuip] = useState(QUIPS[0]);
  const [hover, setHover] = useState<LabNode | null>(null);

  const buy = (node: LabNode) => {
    if (profile.buy(node.id)) {
      audio.sfx('evolve');
      setQuip(`${node.name}. Installed. Try not to break it.`);
    } else {
      audio.sfx('glitch');
      setQuip(profile.labBlocker(node.id) ?? 'Hm. No.');
    }
  };

  return (
    <div class="screen lab" data-testid="lab-screen">
      <header class="topbar">
        <Button class="ghost" onClick={() => go({ name: 'campaign' })}>
          ◂ Map
        </Button>
        <div class="topbar-title">
          <span class="eyebrow">Kite’s workshop</span>
          <h1>The Lab</h1>
        </div>
        <div class="topbar-actions">
          <Shards amount={profile.shards} />
        </div>
      </header>

      <div class="lab-kite">
        <img src={artUrl('portrait-kite-grin')} alt="" />
        <div class="bubble">{hover ? `${hover.name}: ${hover.text}. ${profile.labBlocker(hover.id) ?? `${hover.cost} shards.`}` : quip}</div>
      </div>

      <div class="lab-tree">
        {BRANCHES.map((branch) => (
          <section class="lab-branch" key={branch.id} style={{ '--accent': branch.color }}>
            <h3>{branch.name}</h3>
            {LAB.filter((n) => n.branch === branch.id).map((node) => {
              const owned = profile.owns(node.id);
              const blocker = profile.labBlocker(node.id);
              const state = owned ? 'owned' : blocker === null ? 'open' : blocker === 'Not enough shards' ? 'poor' : 'locked';
              return (
                <button
                  key={node.id}
                  type="button"
                  class={`lab-node ${state} ${node.needs ? 'chained' : ''}`}
                  data-testid={`lab-${node.id}`}
                  onMouseEnter={() => setHover(node)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => (owned ? setQuip(`${node.name}: already humming.`) : buy(node))}
                >
                  <b>{node.name}</b>
                  <span>{node.text}</span>
                  <em>{owned ? '✓' : state === 'locked' ? blocker : `✦ ${node.cost}`}</em>
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
