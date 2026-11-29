import { Application } from 'pixi.js';
import { render } from 'preact';
import { Battle } from './app/battle';
import { deploy, go, initApp, openMission, screen } from './app/state';
import { MISSIONS } from './story/campaign';
import { AudioManager } from './audio/audio';
import { Profile } from './meta/profile';
import { LocalSaveStore } from './meta/save';
import { buildShapeTextures, loadAssets } from './render/assets';
import { Root } from './ui/Root';
import './ui/styles.css';

async function start(): Promise<void> {
  const host = document.getElementById('game') as HTMLElement;
  const pixi = new Application();
  await pixi.init({
    resizeTo: host,
    background: 0x000000,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    preference: 'webgl',
    powerPreference: 'high-performance',
  });
  host.appendChild(pixi.canvas);
  buildShapeTextures(pixi.renderer);

  const profile = new Profile(new LocalSaveStore());
  const audio = new AudioManager();
  const battle = new Battle(pixi, audio, profile);
  initApp({ profile, audio, battle });

  // Browsers only allow sound after a first tap, click or key press.
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });

  render(<Root />, document.getElementById('ui') as HTMLElement);
  document.getElementById('loading')?.remove();
  // Handy for automated tests and for tinkering from the browser console.
  (window as unknown as Record<string, unknown>).geometricDefense = { profile, audio, battle, go, deploy, openMission, screen, MISSIONS };
}

loadAssets()
  .then(start)
  .catch((error: unknown) => {
    console.error(error);
    const loading = document.getElementById('loading');
    if (loading) loading.textContent = 'Could not start the game';
  });
