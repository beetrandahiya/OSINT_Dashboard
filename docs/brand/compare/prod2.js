// Production side of the comparison: World Watch as it ships (default theme), 1920x1080 dark, globe.
// Freezes the Backbone capture (capture.py) at the same moment, then shoots the same views and items.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const D = __dirname, SP = D;   // capture.py writes SP/bb/page/snap.json
const CAP = '/home/user/OSINT_Dashboard/docs/brand/backbone-mock/tools/capture.py';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  const p = await ctx.newPage(), errs = [];
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text().slice(0, 300)); });
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  // pictures from outlets, planespotters, Wikimedia and cameras are third-party: masked as grey slots (layout unchanged)
  await p.addInitScript(() => {
    const own = s => /^\/(s\/[^/]+\/)?(static\/)?(flags|brand|views|vendor|models)\//.test(new URL(s, location.href).pathname);
    const mask = img => { const src = img.currentSrc || img.src || ''; if (src && !own(src) && !img.classList.contains('cmpm')) img.classList.add('cmpm'); };
    new MutationObserver(ms => { for (const m of ms) { if (m.type === 'attributes') { if (m.target.tagName === 'IMG') mask(m.target); continue; } for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.tagName === 'IMG') mask(n); n.querySelectorAll?.('img').forEach(mask); } } })
      .observe(document, {subtree: true, childList: true, attributes: true, attributeFilter: ['src']});
    addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = 'img.cmpm{object-position:99999px 0 !important;background:repeating-linear-gradient(135deg,rgba(128,128,128,.22) 0 6px,rgba(128,128,128,.12) 6px 12px) !important}'; document.head.appendChild(st); });
  });
  await p.addInitScript(l => { try { localStorage.setItem('ww-layers', l); localStorage.setItem('ww-globe', '1'); } catch (e) {} }, '{"aircraft": true, "military": true, "vip": true, "doomsday": false, "airspace": true, "cables": true, "cameras": false, "fires": false, "front": true, "gps": false, "gpslive": false, "hazards": true, "hotspots": false, "maxar": false, "navwarn": false, "hijacks": true, "news": false, "outages": true, "orbits": false, "tankers": false, "people": false, "leaders": false, "quakes": true, "sanctioned": true, "sdr": false, "ships": true, "warships": true, "bases": false, "nuclear": false, "rain": false, "night": false, "aurora": false, "photo": false, "lightning": false, "livephoto": false, "sharp": false, "satellites": true, "launches": true, "spikes": true, "unrest": true, "unrest1": false}');
  const tiles = {n: 0, bytes: 0};
  p.on('response', async r => { const u = r.url(); if (/gibs\.earthdata|arcgisonline|arcgis\.com/.test(u)) { try { const b = await r.body(); tiles.n++; tiles.bytes += b.length; } catch (e) {} } });
  await p.goto('http://127.0.0.1:8710/');
  await p.waitForFunction(() => window.wwMap && window.wwMap.loaded(), null, { timeout: 300000 });
  await p.waitForTimeout(40000);
  const look = await p.evaluate(() => ({theme: document.documentElement.dataset.theme, ground: document.documentElement.dataset.ground, proj: wwMap.getProjection?.()?.type}));
  console.log('look', JSON.stringify(look));
  const choice = JSON.parse(fs.readFileSync(D + '/choice.json'));
  console.log('layers on', await p.evaluate(() => document.querySelector('.u-tiles, #tiles')?.textContent?.slice(0, 0) ?? ''));
  const shot = async (name, wait) => { await p.waitForTimeout(wait); await p.screenshot({ path: `${D}/same-${name}.png`, timeout: 200000 }); console.log('shot', name, new Date().toISOString()); };
  const jump = (c, z) => p.evaluate(([c, z]) => wwMap.jumpTo({center: c, zoom: z, pitch: 0, bearing: 0}), [c, z]);
  const pick = (layer, id) => p.evaluate(([layer, id]) => dispatchEvent(new CustomEvent('ww-pick', {detail: {layer, id}})), [layer, id]);
  // 1 overview, nothing selected
  await jump([25, 28], 1.75); await shot('overview', 12000);
  console.log('ground tiles after overview', JSON.stringify(tiles));
  // 2 the military aircraft
  if (choice.ac) { const now = await p.evaluate(async h => { const d = await fetch('/api/data/aircraft_military').then(r => r.json()); const a = d.payload.aircraft.find(a => a.hex === h); return a && [a.lon, a.lat]; }, choice.ac.hex); console.log('ac now', now); await pick('military', choice.ac.hex); await p.waitForTimeout(4000); await jump(now || [choice.ac.lon, choice.ac.lat], 5.2); await shot('ac', 18000); }
  // 3 the most-reported clash
  if (choice.un) { await pick('unrest', choice.un.id); await p.waitForTimeout(4000); await jump([choice.un.lon, choice.un.lat], 5.5); await shot('unrest', 15000); }
  // 4 a cable
  await pick('cables', 'cable:2africa'); await p.waitForTimeout(4000); await jump([30, 10], 2.2); await shot('cable', 20000);
  console.log('ground tiles at end', JSON.stringify(tiles));
  console.log(errs.length ? errs.slice(0, 10).join('\n') : 'no errors');
  await b.close();
})();
