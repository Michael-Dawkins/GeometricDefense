import { MAPS, type MapEntry } from '../data/maps';
import { type Progress, UPGRADE_HINTS, UPGRADE_LABELS, type UpgradeName } from '../meta/progress';
import { ASSET_BASE } from '../render/assets';

export interface PanelActions {
  blip(): void;
  loadMap(id: string): void;
  replay(): void;
  resetProgress(): void;
  /** Called when an upgrade has just been bought. */
  bought(name: UpgradeName): void;
}

export type Tutorial = 'ion-charge' | 'plasma' | 'damage-booster' | 'range-booster';

export interface EndGame {
  won: boolean;
  stars: number;
  score: number;
  newBest: boolean;
  lines: string[];
  /** The next map, when this victory has just opened it. */
  next: MapEntry | null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function starRow(count: number, animated = false): HTMLElement {
  const row = el('div', animated ? 'stars animated' : 'stars');
  for (let i = 0; i < 3; i++) {
    const star = el('span', i < count ? 'star on' : 'star', '★');
    star.style.animationDelay = `${0.25 + i * 0.3}s`;
    row.append(star);
  }
  return row;
}

/** A small drawing of a map: walls, booster tiles, spawner and base. */
function minimap(map: MapEntry): HTMLCanvasElement {
  const { width, height } = map.data.dimensions;
  const cell = Math.floor(Math.min(168 / width, 104 / height));
  const canvas = document.createElement('canvas');
  canvas.width = width * cell;
  canvas.height = height * cell;
  canvas.className = 'minimap';
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = '#161616';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const paint = (cells: { x: number; y: number }[] | undefined, color: string) => {
    ctx.fillStyle = color;
    for (const c of cells ?? []) ctx.fillRect(c.x * cell + 0.5, (height - 1 - c.y) * cell + 0.5, cell - 1, cell - 1);
  };
  paint(map.data.cells.walls, '#a01010');
  paint(map.data.cells.damageBoosters, '#19d9ff');
  paint(map.data.cells.rangeBoosters, '#f5e63c');
  const dot = (c: { x: number; y: number }, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, cell / 5);
    ctx.beginPath();
    ctx.arc((c.x + 0.5) * cell, (height - 0.5 - c.y) * cell, cell * 0.36, 0, Math.PI * 2);
    ctx.stroke();
  };
  dot(map.data.cells.spawners[0], '#ff4040');
  dot(map.data.cells.goals[0], '#ffffff');
  return canvas;
}

/** The menus drawn in HTML above the game. */
export class Panels {
  private readonly backdrop = el('div', 'backdrop hidden');
  private readonly popup = el('div', 'popup hidden');
  private readonly popupImage = el('img', 'popup-image');
  private current: HTMLElement | null = null;
  private refreshCurrent: (() => void) | null = null;

  constructor(
    parent: HTMLElement,
    private readonly progress: Progress,
    private readonly actions: PanelActions,
  ) {
    parent.append(this.backdrop, this.popup);
    this.backdrop.addEventListener('click', (event) => {
      if (event.target === this.backdrop) this.close();
    });
    this.popupImage.alt = 'How it works';
    this.popup.append(this.popupImage);
    this.popup.addEventListener('click', () => this.popup.classList.add('hidden'));
    progress.onChange(() => {
      if (this.current && this.refreshCurrent) this.refreshCurrent();
    });
  }

  get isOpen(): boolean {
    return this.current !== null || !this.popup.classList.contains('hidden');
  }

  close(): void {
    this.current = null;
    this.backdrop.replaceChildren();
    this.backdrop.classList.add('hidden');
  }

  private show(panel: HTMLElement, refresh: (() => void) | null = null): void {
    this.current = panel;
    this.refreshCurrent = refresh;
    this.backdrop.replaceChildren(panel);
    this.backdrop.classList.remove('hidden');
  }

  private button(label: string, onClick: () => void, className = 'item'): HTMLButtonElement {
    const b = el('button', className, label);
    b.type = 'button';
    b.addEventListener('click', () => {
      this.actions.blip();
      onClick();
    });
    return b;
  }

  showTutorial(name: Tutorial): void {
    this.popupImage.src = `${ASSET_BASE}tutorials/tutorial-${name}.png`;
    this.popup.classList.remove('hidden');
  }

  openSettings(): void {
    const panel = el('div', 'panel');
    const sound = this.button('', () => this.progress.toggleSound());
    const music = this.button('', () => this.progress.toggleMusic());
    const label = () => {
      sound.textContent = this.progress.soundEnabled ? 'Sounds: on' : 'Sounds: off';
      music.textContent = this.progress.musicEnabled ? 'Music: on' : 'Music: off';
    };
    label();
    panel.append(
      el('div', 'heading', 'Settings'),
      music,
      sound,
      this.button('Reset game progression', () => this.openResetConfirmation(), 'item small'),
    );
    this.show(panel, label);
  }

  private openResetConfirmation(): void {
    const panel = el('div', 'panel');
    panel.append(
      el('div', 'heading', 'Erase everything?'),
      this.button('For real, reset everything', () => {
        this.actions.resetProgress();
        this.close();
      }),
      this.button('Keep my progression', () => this.close()),
    );
    this.show(panel);
  }

  openMaps(): void {
    const panel = el('div', 'panel wide');
    const grid = el('div', 'cards');
    const ids = MAPS.map((m) => m.id);
    MAPS.forEach((map, index) => {
      const unlocked = this.progress.mapUnlocked(ids, index);
      const card = this.button('', () => {
        if (!unlocked) return;
        this.close();
        this.actions.loadMap(map.id);
      }, unlocked ? 'card' : 'card locked');
      const record = this.progress.records[map.id];
      card.append(
        minimap(map),
        el('div', 'card-title', map.label),
        unlocked ? starRow(record?.stars ?? 0) : el('div', 'card-note', `Win ${MAPS[index - 1].label} first`),
        el('div', 'card-note', record ? `Best ${record.score}` : unlocked ? 'Not won yet' : ''),
      );
      if (map.id === this.progress.lastMap) card.classList.add('current');
      grid.append(card);
    });
    panel.append(el('div', 'heading', 'Maps'), grid);
    this.show(panel);
  }

  openUpgrades(): void {
    const panel = el('div', 'panel');
    const points = el('div', 'points');
    const rows = this.progress.upgrades.map((upgrade) => {
      const b = this.button('', () => {
        if (this.progress.buy(upgrade.name)) this.actions.bought(upgrade.name);
      }, 'upgrade');
      const price = el('span', 'price');
      const text = el('span', 'upgrade-text');
      text.append(el('span', 'upgrade-name', UPGRADE_LABELS[upgrade.name]), el('span', 'upgrade-hint', UPGRADE_HINTS[upgrade.name]));
      b.append(text, price);
      return { upgrade, b, price };
    });
    const refresh = () => {
      points.textContent = `Upgrade points: ${this.progress.upgradeMoney}`;
      for (const { upgrade, b, price } of rows) {
        price.textContent = upgrade.bought ? '✓' : String(upgrade.cost);
        b.classList.toggle('bought', upgrade.bought);
        b.classList.toggle('too-expensive', !upgrade.bought && upgrade.cost > this.progress.upgradeMoney);
        b.disabled = upgrade.bought;
      }
    };
    refresh();
    panel.append(
      el('div', 'heading', 'Upgrades'),
      points,
      ...rows.map(({ b }) => b),
      el('div', 'card-note', 'Win maps to earn points: 10 per victory, plus 5 per star.'),
    );
    this.show(panel, refresh);
  }

  openGuide(): void {
    const panel = el('div', 'panel wide guide');
    const section = (title: string, lines: [string, string, string][]) => {
      const box = el('div', 'guide-section');
      box.append(el('div', 'guide-title', title));
      for (const [color, name, text] of lines) {
        const line = el('div', 'guide-line');
        const strong = el('b', '', name);
        strong.style.color = color;
        line.append(strong, document.createTextNode(` ${text}`));
        box.append(line);
      }
      return box;
    };
    const cyan = '#3adcff';
    const purple = '#d85cff';
    const yellow = '#ffff5a';
    const white = '#ffffff';
    const red = '#ff6a6a';
    panel.append(
      el('div', 'heading', 'Guide'),
      section('Towers', [
        [white, 'Circle', 'shoots guided bullets at one enemy.'],
        [white, 'Square', 'burns every enemy around it.'],
        [white, 'Triangle', 'turns to its target and fires three lasers that go through everything.'],
      ]),
      section('Damage types', [
        [purple, 'Antimatter', 'slows enemies down, but hits a little softer.'],
        [cyan, 'Plasma', 'hits harder.'],
        [yellow, 'Ion charge', 'stores energy while it fights: press and hold the tower to release it.'],
      ]),
      section('Towers that touch work together', [
        [cyan, 'Next to plasma', 'more damage.'],
        [purple, 'Next to antimatter', 'its hits slow enemies too.'],
        [yellow, 'Next to ion', 'its damage also fills the ion tower.'],
        [white, 'Trinity', 'a tower touching both other shapes gets +20 % damage.'],
      ]),
      section('Enemies', [
        [red, 'Triangle', 'sprints when badly hurt.'],
        [red, 'Square', 'heals the enemies around it.'],
        [red, 'Circle', 'hides behind a shield that grows back.'],
        [red, 'Diamond', 'splits into two fast shards.'],
        [red, 'Hexagon', 'is heavy and cannot be slowed.'],
        [red, 'Giants', 'close waves 5 and 10 and cost 5 lives.'],
      ]),
      section('Good to know', [
        [white, 'Build', 'by dragging a tower onto the map, or tap it then tap cells.'],
        [white, 'Waves', 'come by themselves. Call the next one early for a bonus.'],
        [white, 'Maze', 'the dots show the enemies’ route: towers can bend it, never block it.'],
        [white, 'Stars', 'three for a flawless defence. Stars give upgrade points.'],
        [white, 'Keys', '1 2 3 towers · Q damage type · N next wave · F speed · U upgrade · Space pause.'],
      ]),
    );
    this.show(panel);
  }

  openEndGame(end: EndGame): void {
    const panel = el('div', end.won ? 'panel end won' : 'panel end');
    const row = el('div', 'row');
    if (end.next) {
      const next = end.next;
      row.append(
        this.button(`Next: ${next.label}`, () => {
          this.close();
          this.actions.loadMap(next.id);
        }, 'item primary'),
      );
    }
    row.append(
      this.button(end.won ? 'Play again' : 'Try again', () => {
        this.close();
        this.actions.replay();
      }),
      this.button('Maps', () => this.openMaps()),
      this.button('Upgrades', () => this.openUpgrades()),
    );
    panel.append(el('div', 'title', `Mission ${end.won ? 'Complete' : 'Failed'}`));
    if (end.won) {
      panel.append(starRow(end.stars, true), el('div', 'score', `Score ${end.score}${end.newBest ? '  ·  new best!' : ''}`));
    }
    for (const line of end.lines) panel.append(el('div', 'reward', line));
    panel.append(row);
    this.show(panel);
  }
}
