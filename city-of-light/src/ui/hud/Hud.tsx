import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { HudSnapshot, TowerInfo } from '../../app/battle';
import { app, deploy, go, settingsOpen } from '../../app/state';
import { artUrl } from '../../render/assets';
import { TARGETING_MODES, type AbilityId, type BoosterKind, type TowerType } from '../../sim/types';
import { type Mission, actOf } from '../../story/campaign';
import { CAST, portrait } from '../../story/cast';
import {
  ABILITY_HINT,
  ABILITY_NAME,
  Button,
  ENERGY_COLOR,
  ENERGY_HINT,
  ENERGY_NAME,
  EVOLUTION_HINT,
  EVOLUTION_NAME,
  ShapeIcon,
  TOWER_HINT,
  TOWER_NAME,
} from '../common';

const TOWER_KEYS: Record<TowerType, string> = { circle: '1', square: '2', triangle: '3' };
const ABILITY_KEYS = ['Z', 'X', 'C', 'V'];

function TopBar({ hud, mission, onMenu }: { hud: HudSnapshot; mission: Mission; onMenu: () => void }): JSX.Element {
  const { battle } = app();
  const segments = hud.endless ? 0 : hud.waves;
  return (
    <div class="hud-top">
      <button
        type="button"
        class="hud-btn"
        data-testid="pause"
        // Before the first wave nothing is running yet: the button just opens the menu.
        onClick={() => (hud.wave === 0 ? onMenu() : battle.togglePause())}
        title="Pause (Space)"
      >
        {hud.playing ? '❚❚' : hud.wave === 0 ? '☰' : '▶'}
      </button>
      <div class="hud-wave">
        <span class="eyebrow">{hud.endless ? 'Survival' : mission.title}</span>
        <div class="wave-line">
          <b data-testid="wave">{hud.endless ? `Wave ${hud.wave}` : `Wave ${hud.wave} / ${hud.waves}`}</b>
          {segments > 0 && (
            <div class="wave-pips">
              {Array.from({ length: segments }, (_, i) => (
                <i key={i} class={i < hud.wave - (hud.waveLeft > 0 || hud.enemies > 0 ? 1 : 0) ? 'done' : i === hud.wave - 1 ? 'now' : ''} />
              ))}
            </div>
          )}
        </div>
      </div>
      {hud.boss && (
        <div class={`boss-bar ${hud.boss.shielded ? 'shielded' : ''}`}>
          <span>{hud.boss.name}</span>
          <div>
            <i style={{ width: `${hud.boss.ratio * 100}%` }} />
          </div>
        </div>
      )}
      <div class="hud-stats">
        {hud.combo >= 3 && (
          <span class="combo" key={hud.combo}>
            x{hud.comboMultiplier.toFixed(2)} <small>combo {hud.combo}</small>
          </span>
        )}
        <span class={`stat lives ${hud.lives <= 3 ? 'low' : ''}`} data-testid="lives">
          ♥ {hud.lives}
        </span>
        <span class="stat money" data-testid="money">
          $ {hud.money}
        </span>
        <button type="button" class="hud-btn" onClick={() => battle.cycleSpeed()} title="Speed (F)">
          {hud.timeScale}×
        </button>
      </div>
    </div>
  );
}

function WaveCall({ hud }: { hud: HudSnapshot }): JSX.Element | null {
  const { battle } = app();
  if (!hud.canStartWave || hud.finished) return null;
  const first = hud.wave === 0;
  const ratio = hud.countdown !== null ? Math.max(0, hud.countdown / hud.countdownMax) : 1;
  return (
    <button
      type="button"
      class={`wave-call ${hud.nextIsBoss ? 'boss' : ''} ${first ? 'first' : ''}`}
      data-testid="start-wave"
      onClick={() => battle.startWave()}
      title="Call the next wave (N)"
    >
      <span class="wave-call-ring" style={{ '--ratio': ratio }} />
      <b>{first ? 'Start' : hud.nextIsBoss ? 'Giant' : 'Next wave'}</b>
      {hud.earlyBonus > 0 ? <small>+{hud.earlyBonus} now</small> : <small>{first ? 'when ready' : 'ready'}</small>}
    </button>
  );
}

function Dock({ hud }: { hud: HudSnapshot }): JSX.Element {
  const { battle } = app();
  const color = ENERGY_COLOR[hud.energy];
  const dragCard = (type: TowerType) => (event: PointerEvent) => {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    const move = (e: PointerEvent) => {
      if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
        dragging = true;
        battle.beginDrag({ kind: 'tower', type });
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      // No drag: it was a tap, which arms the tower for tap-to-build.
      if (!dragging) battle.arm(type);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
  };
  const boosters: BoosterKind[] = ['damage', 'range'];
  return (
    <div class="hud-dock" style={{ '--accent': color }}>
      {hud.energies.length > 1 && (
        <div class="energies" title="Energy of the next tower (Q)">
          {hud.energies.map((energy) => (
            <button
              key={energy}
              type="button"
              class={`energy ${energy === hud.energy ? 'on' : ''}`}
              style={{ '--accent': ENERGY_COLOR[energy] }}
              data-testid={`energy-${energy}`}
              onClick={() => battle.setEnergy(energy)}
              title={`${ENERGY_NAME[energy]}: ${ENERGY_HINT[energy]}`}
            >
              <i class="energy-dot" />
              <b>{ENERGY_NAME[energy]}</b>
            </button>
          ))}
        </div>
      )}
      <div class="towers">
        {hud.towers.map((tower) => (
          <button
            key={tower.type}
            type="button"
            class={`tower-card ${hud.armed === tower.type ? 'armed' : ''} ${tower.affordable ? '' : 'poor'}`}
            data-testid={`tower-${tower.type}`}
            onPointerDown={dragCard(tower.type)}
            title={`${TOWER_NAME[tower.type]}: ${TOWER_HINT[tower.type]}`}
          >
            <kbd>{TOWER_KEYS[tower.type]}</kbd>
            <ShapeIcon shape={tower.type} />
            <span class="cost">$ {tower.cost}</span>
          </button>
        ))}
      </div>
      {(hud.boosters.damage > 0 || hud.boosters.range > 0) && (
        <div class="boosters" title="Booster tiles: place one under a tower">
          {boosters
            .filter((kind) => hud.boosters[kind] > 0)
            .map((kind) => (
              <button key={kind} type="button" class={`booster ${kind} ${hud.armedBooster === kind ? 'armed' : ''}`} onClick={() => battle.armBooster(kind)}>
                <i />
                {kind === 'damage' ? 'Damage' : 'Range'} ×{hud.boosters[kind]}
              </button>
            ))}
        </div>
      )}
      {hud.abilities.length > 0 && (
        <div class="abilities">
          {hud.abilities.map((ability, i) => (
            <AbilityButton key={ability.id} ability={ability} aiming={hud.aiming === ability.id} hotkey={ABILITY_KEYS[i]} playing={hud.playing} />
          ))}
        </div>
      )}
    </div>
  );
}

function AbilityButton({
  ability,
  aiming,
  hotkey,
  playing,
}: {
  ability: { id: AbilityId; wait: number; cooldown: number; active: boolean };
  aiming: boolean;
  hotkey: string;
  playing: boolean;
}): JSX.Element {
  const { battle } = app();
  const ready = ability.wait <= 0;
  const ratio = ready ? 0 : ability.wait / ability.cooldown;
  return (
    <button
      type="button"
      class={`ability ${ready ? 'ready' : ''} ${ability.active ? 'active' : ''} ${aiming ? 'aiming' : ''}`}
      disabled={!ready || !playing}
      data-testid={`ability-${ability.id}`}
      onClick={() => battle.useAbility(ability.id)}
      title={`${ABILITY_NAME[ability.id]}: ${ABILITY_HINT[ability.id]} (${hotkey})`}
    >
      <img src={artUrl(`icon-${ability.id}`)} alt="" draggable={false} />
      <span class="cooldown" style={{ '--ratio': ratio }} />
      {!ready && <em>{Math.ceil(ability.wait)}</em>}
      <kbd>{hotkey}</kbd>
      <b>{ABILITY_NAME[ability.id]}</b>
    </button>
  );
}

function Inspector({ tower, money }: { tower: TowerInfo; money: number }): JSX.Element {
  const { battle } = app();
  const color = ENERGY_COLOR[tower.energy];
  const title = tower.evolution ? EVOLUTION_NAME[tower.evolution] : TOWER_NAME[tower.type];
  return (
    <div class="inspector" style={{ '--accent': color }} data-testid="inspector">
      <header>
        <ShapeIcon shape={tower.type} size={34} />
        <div>
          <b>{title}</b>
          <span>
            {ENERGY_NAME[tower.energy]} · {tower.evolution ? 'evolved' : `level ${tower.level}`}
          </span>
        </div>
        <button type="button" class="hud-btn small" onClick={() => battle.cancel()} aria-label="Close">
          ✕
        </button>
      </header>
      <div class="inspector-stats">
        <div>
          <b>{tower.dps}</b>
          <span>{tower.dpsLabel}</span>
        </div>
        <div>
          <b>{tower.range}</b>
          <span>range</span>
        </div>
      </div>
      {tower.jammed && <p class="jammed">Silenced by Meridian</p>}
      {tower.bonuses.length > 0 && (
        <ul class="bonuses">
          {tower.bonuses.map((bonus) => (
            <li key={bonus}>{bonus}</li>
          ))}
        </ul>
      )}
      {tower.charge !== null && (
        <button type="button" class="charge" disabled={tower.charge <= 0} onClick={() => battle.dischargeSelected()} data-testid="discharge">
          <i style={{ width: `${tower.charge * 100}%` }} />
          <span>{tower.charge >= 1 ? 'Release charge!' : 'Release charge'}</span>
        </button>
      )}
      {tower.canTarget && (
        <div class="targeting">
          {TARGETING_MODES.map((mode) => (
            <button key={mode} type="button" class={tower.targeting === mode ? 'on' : ''} onClick={() => battle.setTargeting(mode)}>
              {mode}
            </button>
          ))}
        </div>
      )}
      {tower.evolutions && (
        <div class="evolutions">
          {tower.evolutions.map((evolution) => (
            <button
              key={evolution}
              type="button"
              class="evolution"
              disabled={!tower.canEvolve}
              data-testid={`evolve-${evolution}`}
              onClick={() => battle.evolveSelected(evolution)}
            >
              <img src={artUrl(`codex-evo-${evolution}`)} alt="" />
              <b>{EVOLUTION_NAME[evolution]}</b>
              <span>{EVOLUTION_HINT[evolution]}</span>
              <em>$ {tower.evolveCost}</em>
            </button>
          ))}
        </div>
      )}
      {tower.evolveLocked && <p class="hint">Evolutions are researched in the Lab.</p>}
      <div class="inspector-actions">
        {tower.upgradeCost !== null && (
          <button type="button" class="btn primary" disabled={!tower.canUpgrade} onClick={() => battle.upgradeSelected()} data-testid="upgrade" title="Upgrade (U)">
            Upgrade <small>$ {tower.upgradeCost}</small>
            {!tower.canUpgrade && money < tower.upgradeCost && <i class="lack" />}
          </button>
        )}
        <button type="button" class="btn danger" onClick={() => battle.sellSelected()} data-testid="sell">
          Sell <small>+{tower.sellValue}</small>
        </button>
      </div>
    </div>
  );
}

function Comms(): JSX.Element | null {
  const line = app().battle.comm.value;
  if (!line) return null;
  const who = CAST[line.who];
  return (
    <div class={`comms who-${line.who}`} style={{ '--accent': who.color }} key={line.text} data-testid="comms">
      <img src={artUrl(portrait(line))} alt="" />
      <div>
        <b>{who.name}</b>
        <p>{line.text}</p>
      </div>
    </div>
  );
}

function PauseMenu({ mission, endless, onResume, started }: { mission: Mission; endless: boolean; onResume: () => void; started: boolean }): JSX.Element {
  return (
    <div class="pause-menu" data-testid="pause-menu">
      <span class="eyebrow">{started ? 'Paused' : 'Planning'}</span>
      <h2>{mission.title}</h2>
      <Button class="primary big" testId="resume" onClick={onResume}>
        {started ? 'Resume' : 'Back'}
      </Button>
      <Button onClick={() => deploy(mission, endless)}>Restart</Button>
      <Button onClick={() => (settingsOpen.value = true)}>Settings</Button>
      <Button class="ghost" onClick={() => go({ name: 'campaign', act: actOf(mission).id })}>
        Abandon mission
      </Button>
      <p class="hint">1 2 3 towers · Q energy · Z X C V abilities · N next wave · F speed · U upgrade</p>
    </div>
  );
}

/** Everything drawn over the battle. */
export function Hud({ mission, endless }: { mission: Mission; endless: boolean }): JSX.Element | null {
  const { battle } = app();
  const hud = battle.hud.value;
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [manual, setManual] = useState(false);

  // Tell the field how much room the interface takes, so the map fits between.
  useEffect(() => {
    const measure = () => {
      battle.setInsets({
        top: top.current?.offsetHeight ?? 60,
        bottom: bottom.current?.offsetHeight ?? 120,
        left: 0,
        right: 0,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (top.current) observer.observe(top.current);
    if (bottom.current) observer.observe(bottom.current);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [hud === null]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || settingsOpen.value) return;
      if (battle.key(event.code)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!hud) return null;
  // The pause menu shows once the game has started; before the first wave the player is just planning.
  const started = hud.wave > 0;
  const menu = !hud.finished && (started ? !hud.playing : manual);

  return (
    <div class={`hud ${hud.aiming ? 'aiming' : ''}`} style={{ '--energy': ENERGY_COLOR[hud.energy] }} data-testid="hud">
      <div ref={top} class="hud-top-wrap">
        <TopBar hud={hud} mission={mission} onMenu={() => setManual((open) => !open)} />
      </div>
      <Comms />
      <WaveCall hud={hud} />
      {hud.aiming && <div class="aim-hint">Choose where the lance strikes · Esc to cancel</div>}
      {hud.selected && <Inspector tower={hud.selected} money={hud.money} />}
      <div ref={bottom} class="hud-bottom-wrap">
        <Dock hud={hud} />
      </div>
      {menu && (
        <PauseMenu
          mission={mission}
          endless={endless}
          started={started}
          onResume={() => (started ? battle.togglePause() : setManual(false))}
        />
      )}
    </div>
  );
}
