// Backbone side of the comparison: the mock-up with the owner's picks (its defaults), on the capture prod.js froze,
// same views and items, 1920x1080 dark.
const { chromium } = require('playwright');
const fs = require('fs');
const D = __dirname, T = D + '/../bb/test';
const choice = JSON.parse(fs.readFileSync(D + '/choice.json'));
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  const p = await ctx.newPage(), errs = [];
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await p.route('https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.1/**', r => r.fulfill({ body: fs.readFileSync(T + '/maplibre-gl.js'), contentType: 'application/javascript' }));
  await p.route('https://cdn.jsdelivr.net/npm/satellite.js@6.0.1/**', r => r.fulfill({ body: fs.readFileSync(T + '/satellite.min.js'), contentType: 'application/javascript' }));
  await p.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  await p.goto('http://127.0.0.1:8942/index.html');
  await p.waitForFunction(() => window.BB, null, { timeout: 400000 });
  await p.waitForTimeout(5000);
  console.log('look', JSON.stringify(await p.evaluate(() => BB.S.look)));
  const pad = {top: 60, bottom: 70, left: 304, right: 368};
  const go = (id, c, z) => p.evaluate(([id, c, z, pad]) => { BB.select(id ? BB.S.items.get(id) : null, false); BB.S.map.jumpTo({center: c, zoom: z, pitch: 0, bearing: 0, padding: pad}); return !!(id && BB.S.items.get(id)); }, [id, c, z, pad]);
  const shot = async (name, wait) => { await p.waitForTimeout(wait); await p.screenshot({ path: `${D}/bb-${name}.png`, timeout: 200000 }); console.log('shot', name); };
  await go(null, [25, 28], 1.75); await shot('overview', 8000);
  if (choice.ac) { console.log('ac found', await go('ac:' + choice.ac.hex, [choice.ac.lon, choice.ac.lat], 5.2)); await shot('ac', 8000); }
  if (choice.un) { console.log('un found', await go('un:' + choice.un.id, [choice.un.lon, choice.un.lat], 5.5)); await shot('unrest', 8000); }
  console.log('cable found', await go('cb:2africa', [30, 10], 2.2)); await shot('cable', 8000);
  console.log(errs.length ? errs.slice(0, 10).join('\n') : 'no errors');
  await b.close();
})();
