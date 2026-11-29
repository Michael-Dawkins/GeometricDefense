import { MAPS } from '../data/maps';
import { type Progress, UPGRADE_LABELS, type UpgradeName } from '../meta/progress';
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

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The menus drawn in HTML above the game: settings, maps, upgrades, end of game. */
export class Panels {
  private readonly backdrop = el('div', 'backdrop hidden');
  private readonly popup = el('div', 'popup hidden');
  private readonly popupImage = el('img', 'popup-image');
  private current: HTMLElement | null = null;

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
    progress.onChange(() => this.refresh());
  }

  get isOpen(): boolean {
    return this.current !== null || !this.popup.classList.contains('hidden');
  }

  close(): void {
    this.current = null;
    this.backdrop.replaceChildren();
    this.backdrop.classList.add('hidden');
  }

  private refreshCurrent: (() => void) | null = null;

  private refresh(): void {
    if (this.current && this.refreshCurrent) this.refreshCurrent();
  }

  private show(panel: HTMLElement, refresh: (() => void) | null = null): void {
    this.current = panel;
    this.refreshCurrent = refresh;
    this.backdrop.replaceChildren(panel);
    this.backdrop.classList.remove('hidden');
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = el('button', 'item', label);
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
    const mute = this.button('', () => this.progress.toggleSound());
    const label = () => {
      mute.textContent = this.progress.soundEnabled ? 'Mute sounds' : 'Enable sounds';
    };
    label();
    panel.append(
      this.button('Reset game progression', () => this.openResetConfirmation()),
      mute,
    );
    this.show(panel, label);
  }

  private openResetConfirmation(): void {
    const panel = el('div', 'panel');
    panel.append(
      this.button('For real, reset everything', () => {
        this.actions.resetProgress();
        this.close();
      }),
      this.button('Keep my progression', () => this.close()),
    );
    this.show(panel);
  }

  openMaps(): void {
    const panel = el('div', 'panel');
    for (const map of MAPS) {
      panel.append(
        this.button(map.label, () => {
          this.close();
          this.actions.loadMap(map.id);
        }),
      );
    }
    this.show(panel);
  }

  openUpgrades(): void {
    const panel = el('div', 'panel');
    const points = el('div', 'points');
    const buttons = this.progress.upgrades.map((upgrade) => {
      const b = this.button(`${UPGRADE_LABELS[upgrade.name]}: ${upgrade.cost}`, () => {
        if (this.progress.buy(upgrade.name)) this.actions.bought(upgrade.name);
      });
      return { upgrade, b };
    });
    const refresh = () => {
      points.textContent = `Upgrade points: ${this.progress.upgradeMoney}`;
      for (const { upgrade, b } of buttons) {
        b.classList.toggle('bought', upgrade.bought);
        b.classList.toggle('too-expensive', !upgrade.bought && upgrade.cost > this.progress.upgradeMoney);
        b.disabled = upgrade.bought;
      }
    };
    refresh();
    panel.append(points, ...buttons.map(({ b }) => b));
    this.show(panel, refresh);
  }

  openEndGame(won: boolean, message: string): void {
    const panel = el('div', 'panel end');
    const row = el('div', 'row');
    row.append(
      this.button('Play another map', () => this.openMaps()),
      this.button('Play again', () => {
        this.close();
        this.actions.replay();
      }),
      this.button('Upgrades', () => this.openUpgrades()),
    );
    panel.append(el('div', 'title', `Mission ${won ? 'Complete' : 'Failed'}`), el('div', 'reward', message), row);
    this.show(panel);
  }
}
