// Browser smoke test: the real animation loop, a real click on the start screen, then hold W for 4 s.
// Fails if the player died, didn't move, or the page threw. Needs Playwright (`npm i -D playwright`).
// Usage: npm run build && npx vite preview --port 4173 &  then  node scripts/smoke-test.cjs
// (Uses WebGL2 via SwiftShader so it runs headless; WebGPU can't present to a canvas headless.)
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 480, height: 300 } });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(process.env.URL || 'http://localhost:4173/?webgl&dpr=1');
  await page.waitForFunction(() => window.__gp);
  await page.evaluate(() => {
    const g = window.__gp.game;
    window.__stats = { deaths: 0, respawns: 0 };
    const emit = g.emit.bind(g);
    g.emit = (type, data) => { if (type === 'death') __stats.deaths++; if (type === 'respawn') __stats.respawns++; emit(type, data); };
  });
  await page.waitForTimeout(3000); // sit on the menu a while, like a person reading the controls
  await page.mouse.click(8, 8);
  await page.waitForTimeout(1500);
  const before = await page.evaluate(() => window.__gp.game.player.center.toArray());
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(4000);
  await page.keyboard.up('KeyW');
  const r = await page.evaluate(() => {
    const g = window.__gp.game;
    return { state: g.state, time: +g.time.toFixed(2), health: Math.round(g.player.health), pos: g.player.center.toArray().map((x) => +x.toFixed(2)),
      overlayHidden: document.querySelector('#overlay').classList.contains('hidden'), ...window.__stats };
  });
  console.log(JSON.stringify({ before: before.map((x) => +x.toFixed(2)), ...r, errors: errors.slice(0, 3) }));
  await browser.close();
  const moved = Math.hypot(r.pos[0] - before[0], r.pos[1] - before[1], r.pos[2] - before[2]);
  const ok = r.deaths === 0 && r.state === 'play' && r.overlayHidden && moved > 1 && errors.length === 0 && r.time < 30;
  console.log(ok ? 'SMOKE OK' : 'SMOKE FAILED');
  process.exit(ok ? 0 : 1);
})();
