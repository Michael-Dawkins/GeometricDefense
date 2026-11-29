// End-to-end smoke test: plays through the first mission in a real browser.
//
//   e2e/run.sh [url]          (default: http://127.0.0.1:20000/, the version chooser)
//
// It needs Playwright and a Chromium with software WebGL; run.sh provides both
// through the local "mimamo-devbox" container.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// The address of the version chooser; the remake is in its city-of-light/ folder.
const root = (process.argv[2] ?? 'http://127.0.0.1:20000/').replace(/\/?$/, '/');
const url = root + 'city-of-light/';
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
let passed = 0;

async function newPage(viewport, extra = {}) {
  const context = await browser.newContext({ viewport, ...extra });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    // Missing music tracks are expected: the generated soundtrack takes over.
    if (message.type() === 'error' && !/music\/|404/.test(message.text())) errors.push(`console: ${message.text().slice(0, 200)}`);
  });
  await page.goto(url);
  await page.waitForFunction(() => window.geometricDefense, null, { timeout: 30000 });
  return page;
}

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (error) {
    errors.push(`${name}: ${String(error.message).split('\n')[0]}`);
    console.log(`  FAIL ${name}`);
  }
}

const cellAt = (page, cx, cy) =>
  page.evaluate(
    ([x, y]) => {
      const layout = window.geometricDefense.battle.layout;
      return { x: layout.originX + (x + 0.5) * 0.4 * layout.scale, y: layout.originY + (layout.mapHeight - y - 0.5) * 0.4 * layout.scale };
    },
    [cx, cy],
  );

// ---------------------------------------------------------------- version chooser
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const chooser = await context.newPage();
  chooser.on('pageerror', (error) => errors.push(`page error: ${error.message}`));
  await chooser.goto(root);

  await check('the chooser offers the three versions, with their pictures', async () => {
    const versions = await chooser.locator('.card a').evaluateAll((links) => links.map((a) => a.dataset.version));
    assert.deepEqual(versions, ['original', 'v2', 'city-of-light']);
    const loaded = await chooser.locator('.shot img').evaluateAll((images) =>
      Promise.all(images.map((img) => img.decode().then(() => img.naturalWidth > 100, () => false))),
    );
    assert.deepEqual(loaded, [true, true, true]);
  });

  for (const version of ['original', 'v2']) {
    await check(`the chooser opens ${version}, which draws its game`, async () => {
      await chooser.goto(root);
      await chooser.locator(`[data-version=${version}]`).click();
      await chooser.waitForURL(root + version + '/');
      await chooser.waitForSelector('canvas', { timeout: 30000 });
      await chooser.waitForTimeout(1500);
      const size = await chooser.locator('canvas').first().evaluate((c) => c.width * c.height);
      assert.ok(size > 10000, 'canvas has a size');
    });
  }

  await check('each version keeps its own saved progress', async () => {
    const keys = await chooser.evaluate(() => Object.keys(localStorage));
    assert.ok(keys.every((key) => /^geometric-defense:(original|v2):/.test(key)), `keys: ${keys.join(', ')}`);
  });
  await context.close();
}

// ---------------------------------------------------------------- desktop
const page = await newPage({ width: 1280, height: 720 });

await check('the title screen links back to the version chooser', async () => {
  await page.waitForSelector('[data-testid=title]');
  assert.equal(await page.getByTestId('versions').evaluate((a) => a.href), root);
});

await check('title screen shows the logo and a new game button', async () => {
  await page.waitForSelector('[data-testid=title]');
  assert.equal(await page.getByTestId('new-game').isVisible(), true);
  const logo = page.locator('.title-logo');
  await logo.waitFor();
  assert.ok(await logo.evaluate((img) => img.complete && img.naturalWidth > 100), 'logo image loaded');
});

await check('new game plays the intro cutscene, then the briefing', async () => {
  await page.getByTestId('new-game').click();
  await page.waitForSelector('[data-testid=cutscene]');
  assert.match(await page.locator('.cutscene-caption').innerText(), /VEGA/);
  await page.getByTestId('skip').click();
  await page.waitForSelector('[data-testid=dialogue]');
  assert.match(await page.locator('.dialogue-name').innerText(), /VEGA/);
  // One click completes the line being typed, the next one moves on.
  await page.locator('.dialogue-box').click();
  await page.waitForTimeout(150);
  await page.locator('.dialogue-box').click();
  await page.waitForFunction(() => /2\s*\/\s*5/.test(document.querySelector('.dialogue-progress')?.textContent ?? ''), null, { timeout: 5000 });
  await page.getByTestId('skip').click();
  await page.waitForSelector('[data-testid=deploy-panel]');
  assert.match(await page.locator('.deploy-panel').innerText(), /Circle tower/);
});

await check('deploying opens the battle with only the circle tower', async () => {
  await page.getByTestId('deploy').click();
  await page.waitForSelector('[data-testid=hud]');
  assert.equal(await page.getByTestId('tower-circle').isVisible(), true);
  assert.equal(await page.getByTestId('tower-square').count(), 0);
  assert.match(await page.getByTestId('money').innerText(), /600/);
});

await check('towers are built by tapping a card then cells, and by dragging', async () => {
  await page.getByTestId('tower-circle').click();
  for (const [x, y] of [[1, 5], [3, 2], [4, 2]]) {
    const p = await cellAt(page, x, y);
    await page.mouse.click(p.x, p.y);
  }
  await page.keyboard.press('Escape');
  const card = await page.getByTestId('tower-circle').boundingBox();
  const target = await cellAt(page, 5, 5);
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await page.mouse.up();
  const towers = await page.evaluate(() => window.geometricDefense.battle.game.towers.length);
  assert.equal(towers, 4);
  await page.waitForFunction(() => /400/.test(document.querySelector('[data-testid=money]').textContent));
});

await check('a tower can be inspected and upgraded', async () => {
  const p = await cellAt(page, 1, 5);
  await page.mouse.click(p.x, p.y);
  await page.waitForSelector('[data-testid=inspector]');
  assert.match(await page.getByTestId('inspector').innerText(), /CIRCLE/i);
  await page.getByTestId('upgrade').click();
  const level = await page.evaluate(() => window.geometricDefense.battle.game.towers[0].level);
  assert.equal(level, 2);
  await page.keyboard.press('Escape');
});

await check('the first wave starts, enemies come and the comms speak', async () => {
  await page.getByTestId('start-wave').click();
  await page.waitForFunction(() => window.geometricDefense.battle.game.enemies.length > 0, null, { timeout: 15000 });
  await page.waitForSelector('[data-testid=comms]', { timeout: 15000 });
  assert.match(await page.getByTestId('wave').innerText(), /1 \/ 6/);
});

await check('pause shows the menu and resume hides it', async () => {
  await page.getByTestId('pause').click();
  await page.waitForSelector('[data-testid=pause-menu]');
  await page.getByTestId('resume').click();
  await page.waitForSelector('[data-testid=pause-menu]', { state: 'detached' });
});

await check('winning leads to the debrief with medals and shards', async () => {
  await page.evaluate(() => {
    const game = window.geometricDefense.battle.game;
    game.money = 99999;
    for (const tower of game.towers) while (game.upgradeTower(tower));
    for (let i = 0; i < 60 * 600 && !game.finished; i++) {
      if (game.canStartWave) game.startNextWave();
      game.step(1 / 60);
    }
  });
  await page.waitForSelector('[data-testid=debrief-talk]', { timeout: 20000 });
  await page.getByTestId('skip').click();
  await page.waitForSelector('[data-testid=debrief]');
  const text = await page.locator('.debrief-panel').innerText();
  assert.match(text, /MISSION COMPLETE/i);
  assert.match(text, /shards/i);
  const shards = await page.evaluate(() => window.geometricDefense.profile.shards);
  assert.ok(shards >= 10);
});

await check('the server answers the taunt request with a line', async () => {
  const response = await page.evaluate(async () => {
    const r = await fetch('./api/taunt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        speaker: 'kite', stage: 1, mission: 'Threshold', outcome: 'win',
        stats: { livesLost: 0, waves: 6, waveReached: 6, seconds: 200, towers: { circle: 4, square: 0, triangle: 0 }, types: { antimatter: 4, plasma: 0, ion: 0 }, abilities: 0, evolutions: 0, sold: 0, bestCombo: 9 },
      }),
    });
    return { status: r.status, body: r.status === 200 ? await r.json() : null };
  });
  assert.equal(response.status, 200);
  assert.ok(response.body.line.length > 5);
  console.log(`       taunt (${response.body.source}): ${response.body.line}`);
});

await check('continue returns to the campaign map with mission 2 open', async () => {
  await page.getByTestId('continue').click();
  await page.waitForSelector('[data-testid=campaign]');
  assert.equal(await page.getByTestId('node-m02').isEnabled(), true);
  assert.equal(await page.getByTestId('node-m03').isEnabled(), false);
  await page.getByTestId('node-m02').click();
  assert.match(await page.locator('.mission-card').innerText(), /THE LONG HALL/i);
});

await check('progress survives a reload', async () => {
  await page.reload();
  await page.waitForFunction(() => window.geometricDefense);
  await page.getByTestId('continue').waitFor();
  assert.equal(await page.evaluate(() => window.geometricDefense.profile.progress), 1);
});

await check('the Lab, the codex, cutscenes and the final choice render', async () => {
  await page.evaluate(() => {
    const gd = window.geometricDefense;
    for (const mission of gd.MISSIONS.slice(1, 11)) gd.profile.completeMission(mission, gd.battle.game.stats, 10, 10, 100, 1000);
    gd.go({ name: 'lab' });
  });
  await page.waitForSelector('[data-testid=lab-screen]');
  await page.getByTestId('lab-funding').click();
  assert.equal(await page.evaluate(() => window.geometricDefense.profile.owns('funding')), true);
  await page.evaluate(() => window.geometricDefense.go({ name: 'codex' }));
  await page.waitForSelector('[data-testid=codex]');
  assert.match(await page.locator('.codex-body').innerText(), /TRIANGLE/i);
  await page.evaluate(() => window.geometricDefense.go({ name: 'choice' }));
  await page.getByTestId('choose-merge').click();
  await page.waitForSelector('[data-testid=cutscene]');
  assert.equal(await page.evaluate(() => window.geometricDefense.profile.ending), 'merge');
  await page.getByTestId('skip').click();
  await page.waitForSelector('[data-testid=credits]');
});

await check('the last mission runs: abilities, evolutions and the final boss', async () => {
  await page.evaluate(() => {
    const gd = window.geometricDefense;
    for (const id of ['circle-range', 'circle-damage', 'circle-evolve']) gd.profile.buy(id);
    gd.deploy(gd.MISSIONS[11]);
  });
  await page.waitForSelector('[data-testid=hud]');
  for (const id of ['overclock', 'stasis', 'lance', 'aegis']) assert.equal(await page.getByTestId(`ability-${id}`).isVisible(), true);
  const state = await page.evaluate(() => {
    const game = window.geometricDefense.battle.game;
    game.money = 50000;
    const tower = game.placeTower('circle', game.grid.at(8, 7));
    while (game.upgradeTower(tower));
    game.startNextWave();
    for (let i = 0; i < 120; i++) game.step(1 / 60);
    const stasis = game.useAbility('stasis');
    const boss = game.spawnNow('hexagon', { final: true });
    game.damageEnemy(boss, boss.maxHp * 0.4, 'plasma');
    return { stasis, phase: boss.phase, level: tower.level };
  });
  assert.deepEqual(state, { stasis: true, phase: 1, level: 4 });
  const p = await cellAt(page, 8, 7);
  await page.mouse.click(p.x, p.y);
  await page.getByTestId('evolve-sniper').click();
  assert.equal(await page.evaluate(() => window.geometricDefense.battle.game.towers[0].evolution), 'sniper');
  await page.waitForSelector('.boss-bar');
});

await check('a defeat offers another try', async () => {
  await page.evaluate(() => {
    const gd = window.geometricDefense;
    gd.deploy(gd.MISSIONS[0]);
    const game = gd.battle.game;
    game.startNextWave();
    for (let i = 0; i < 60 * 200 && !game.finished; i++) game.step(1 / 60);
  });
  await page.waitForSelector('[data-testid=debrief]', { timeout: 20000 });
  assert.match(await page.locator('.debrief-panel').innerText(), /THE PRIME IS DARK/i);
  await page.getByTestId('retry').click();
  await page.waitForSelector('[data-testid=hud]');
  assert.equal(await page.evaluate(() => window.geometricDefense.battle.game.lives), 10);
});

await check('start over erases the progress in one click and replays the intro', async () => {
  await page.evaluate(() => window.geometricDefense.go({ name: 'title' }));
  await page.getByTestId('start-over').click();
  await page.waitForSelector('[data-testid=cutscene]', { timeout: 10000 });
  assert.equal(await page.evaluate(() => Object.keys(window.geometricDefense.profile.data.missions).length), 0);
  await page.evaluate(() => window.geometricDefense.go({ name: 'title' }));
});

await check('settings show the transfer code and keep the volumes', async () => {
  await page.evaluate(() => window.geometricDefense.go({ name: 'title' }));
  await page.getByTestId('settings').click();
  await page.waitForSelector('[data-testid=settings-panel]');
  assert.match(await page.getByTestId('sync-code').innerText(), /^[0-9a-f]{32}$/);
  const saved = await page.evaluate(async () => {
    const gd = window.geometricDefense;
    gd.profile.updateSettings({ music: 0.25 });
    const code = document.querySelector('[data-testid=sync-code]').textContent;
    await new Promise((resolve) => setTimeout(resolve, 3500));
    const r = await fetch(`./api/save/${code}`);
    return r.ok ? (await r.json()).settings.music : null;
  });
  assert.equal(saved, 0.25);
});

// ------------------------------------------------------------------ phone
const phone = await newPage({ width: 390, height: 844 }, { deviceScaleFactor: 2, hasTouch: true, isMobile: true });
await check('on a phone the battle fits and towers can be placed by touch', async () => {
  await phone.evaluate(() => {
    const gd = window.geometricDefense;
    gd.deploy(gd.MISSIONS[0]);
  });
  await phone.waitForSelector('[data-testid=hud]');
  await phone.getByTestId('tower-circle').tap();
  const p = await cellAt(phone, 1, 5);
  await phone.touchscreen.tap(p.x, p.y);
  assert.equal(await phone.evaluate(() => window.geometricDefense.battle.game.towers.length), 1);
  const fits = await phone.evaluate(() => {
    const layout = window.geometricDefense.battle.layout;
    const dock = document.querySelector('.hud-dock').getBoundingClientRect();
    const top = document.querySelector('.hud-top').getBoundingClientRect();
    const mapBottom = layout.originY + layout.mapHeight * 0.4 * layout.scale;
    return layout.originY >= top.bottom - 1 && mapBottom <= dock.top + 1 && layout.originX >= 0;
  });
  assert.equal(fits, true);
});

await browser.close();
console.log(`\n${passed} checks passed, ${errors.length} problems`);
for (const error of errors) console.log(`  - ${error}`);
process.exit(errors.length > 0 ? 1 : 0);
