const {chromium} = require('playwright');
const BASE = 'http://127.0.0.1:8710';
(async () => {
  const b = await chromium.launch();
  const out = {};
  for (const scheme of ['dark', 'light']) for (const [name, path, act] of [
    ['connections', '/connections?q=Lufthansa', async p => { await p.waitForTimeout(8000); const r = await p.$('#results li, .res li, [data-ref]'); if (r) { await r.click(); await p.waitForTimeout(12000); } }],
    ['connections-map', '/connections?ref=lei:529900PH63HYJ86ASW55&view=map', async p => { await p.waitForTimeout(20000); }],
    ['investigate', '/lookup', async p => { await p.waitForTimeout(5000); for (const t of await p.$$('[role=tab], .tabs button')) { await t.click().catch(() => {}); await p.waitForTimeout(800); } }],
    ['sources', '/feeds', async p => { await p.waitForTimeout(6000); const r = await p.$('tr[data-feed], tbody tr'); if (r) { await r.click(); await p.waitForTimeout(2000); } }],
  ]) {
    const ctx = await b.newContext({viewport: {width: 1440, height: 900}, colorScheme: scheme});
    const page = await ctx.newPage();
    const errs = [], bad = [];
    page.on('pageerror', e => errs.push('pageerror: ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')));
    page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300) + ' @ ' + (m.location().url || '').slice(0, 120)); });
    page.on('response', r => { const u = r.url(); if (u.startsWith(BASE) && r.status() >= 400) bad.push(r.status() + ' ' + u.replace(BASE, '').slice(0, 160)); });
    await page.goto(BASE + path);
    await act(page).catch(e => errs.push('act: ' + e.message.slice(0, 200)));
    await page.screenshot({path: `${name}-${scheme}.png`});
    out[name + '-' + scheme] = {errs: [...new Set(errs)], bad: [...new Set(bad)]};
    await ctx.close();
  }
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})();
