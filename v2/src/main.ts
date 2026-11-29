import { Application } from 'pixi.js';
import { App } from './app';
import { Progress } from './meta/progress';
import { LocalSaveStore } from './meta/save';
import { buildShapeTextures, loadAssets } from './render/assets';
import './ui/style.css';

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

  const app = new App(pixi, new Progress(new LocalSaveStore()));
  await app.sound.load();
  document.getElementById('loading')?.remove();
  // Handy for automated tests and for tinkering from the browser console.
  (window as unknown as { geometricDefense: App }).geometricDefense = app;
}

loadAssets()
  .then(start)
  .catch((error: unknown) => {
    console.error(error);
    const loading = document.getElementById('loading');
    if (loading) loading.textContent = 'Could not start the game';
  });
