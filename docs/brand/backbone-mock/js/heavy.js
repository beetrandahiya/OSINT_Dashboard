// "How heavy": live meters of what this page spends, a measurement you can run on your own computer, and what each
// part would cost in the app. The table's sandbox numbers were measured in headless Chromium with software GL (no
// graphics card), so they are upper bounds; the button measures on the machine you are using.
import {S, $, esc, num, REDUCE} from './util.js';
import {stats} from './fx.js';
import {rimStats} from './rim.js';

// filled in from the sandbox measurement (see notes.md); null = not measured
export const SANDBOX = {
  // headless Chromium, software rendering, 1440x900, Europe at zoom 4.6, RCH198 selected (6 Dec 2026). Two runs:
  // pixel ratio 1 under heavy machine load, pixel ratio 2 under lighter load; software timings swing with load.
  fxWakesAll: [29.3, 19.7], fxWakesSel: [8.0, 3.3], items: 1068, segs: 12366, rimMs: [0.39, 0.42], orbitMs: [0.8, 1.9],
  // selected-cable glow (8 Dec): time to issue its strokes per redraw, worst of 8 views, pixel ratio 1 and 2
  glowMs: [0.8, 0.3],
};
let open = false, timer = 0, renders = 0, lastR = 0, lastF = 0, lastRim = 0, lastRimMs = 0, lastFxMs = 0;
function meters() {
  const now = performance.now(), dt = (now - lastR) / 1000 || 1;
  const fr = (stats.frames - lastF) / dt, fxms = stats.frames > lastF ? (stats.ms - lastFxMs) / (stats.frames - lastF) : 0;
  const ru = (rimStats.updates - lastRim) / dt, rms = rimStats.updates > lastRim ? (rimStats.ms - lastRimMs) / (rimStats.updates - lastRim) : 0;
  lastR = now; lastF = stats.frames; lastFxMs = stats.ms; lastRim = rimStats.updates; lastRimMs = rimStats.ms;
  const el = $('#hm'); if (!el) return;
  el.innerHTML = [
    [num(fr, 0), 'globe frames drawn per second now (0 when nothing moves)'],
    [num(fxms, 2) + ' ms', 'drawing moving things, wakes and light, per frame'],
    [num(stats.items) + ' · ' + num(stats.segs), 'things drawn · wake points this frame'],
    [num(ru, 1) + '/s · ' + num(rms, 2) + ' ms', 'lit-edge recomputes, and their cost'],
  ].map(([b, s]) => `<div class="tile"><b class="tn">${b}</b><span>${s}</span></div>`).join('');
}
export function heavyTick() { if (open) meters(); }

async function spin(label, set) {
  const m = S.map, out = $('#hres');
  set();
  await new Promise(r => setTimeout(r, 350));
  const start = m.getCenter(), gaps = [], fx0 = stats.ms, f0 = stats.frames;
  let last = performance.now(), run = true;
  const loop = t => { gaps.push(t - last); last = t; if (run) requestAnimationFrame(loop); };
  requestAnimationFrame(t => { last = t; requestAnimationFrame(loop); });
  await new Promise(r => { m.easeTo({center: [start.lng + 50, start.lat], duration: 3000, easing: x => x}); m.once('moveend', r); });
  run = false;
  m.jumpTo({center: start});
  gaps.sort((a, b) => a - b);
  const avg = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length), p95 = gaps[Math.floor(gaps.length * 0.95)] || 0;
  const fxms = stats.frames > f0 ? (stats.ms - fx0) / (stats.frames - f0) : 0;
  out.insertAdjacentHTML('beforeend', `<tr><td>${esc(label)}</td><td class="tn">${num(1000 / avg, 0)} fps</td><td class="tn">${num(avg, 1)} ms</td><td class="tn">${num(p95, 1)} ms</td><td class="tn">${num(fxms, 2)} ms</td></tr>`);
}
async function measureAll() {
  const btn = $('#hrun'); btn.disabled = true; btn.textContent = 'Measuring… (about 20 s, the globe turns)';
  $('#hres').innerHTML = '';
  const keep = {...S.look};
  const set = o => () => { for (const [k, v] of Object.entries(o)) BB.setOpt(k, v); };
  try {
    await spin('As set now', () => {});
    await spin('Panels solid, wakes for everything', set({mat: 'solid', wakes: 'all'}));
    await spin('Panels solid, wakes for the selected only', set({mat: 'solid', wakes: 'sel'}));
    await spin('Panels see-through, no blur', set({mat: 'clear', wakes: 'all'}));
    await spin('Panels see-through with blur', set({mat: 'blur', wakes: 'all'}));
  } finally {
    for (const [k, v] of Object.entries(keep)) BB.setOpt(k, v);
    btn.disabled = false; btn.textContent = 'Measure again';
  }
}
const v = (x, unit = ' ms', d = 2) => x == null ? '<span style="color:var(--ink3)">not measured</span>' : Array.isArray(x) ? x.map(y => num(y, d)).join(' and ') + unit : num(x, d) + unit;
export function openHeavy() {
  open = true;
  const s = SANDBOX;
  const rows = [
    ['Lit card edges', 'CSS only: an inset glow and a 1 px rim, masked by a conic gradient of 72 brightnesses. Recomputed only when the item moves on screen (while the map moves).', `${v(s.rimMs, ' ms', 2)} per recompute`, 'Cheap. Port the module as it is.', 'ok'],
    ['Graphite panels, solid', 'Plain opaque fill. The map is not repainted under them.', 'nothing measurable', 'Cheapest choice.', 'ok'],
    ['See-through panels, no blur', 'The browser blends a 76 % fill over the map (moving things are cut at the panel edge so text stays readable): one extra blend per panel pixel while the map moves.', 'not measurable without a graphics card: use Measure now', 'Cheap.', 'ok'],
    ['See-through with blur', 'The browser re-blurs everything under each panel on every frame the map moves. This is why the app removed blur in November.', 'not measurable without a graphics card: use Measure now', 'Costly in Safari. Avoid for the panels beside the map.', 'no'],
    ['Path of the selected thing, thin to thick', 'One small canvas shape per piece, up to a few hundred pieces.', `inside the ${v(s.fxWakesSel, ' ms', 1)} for moving things (next row); not timed on its own`, 'Cheap. Built into the app (aircraft, ships, satellites, routes).', 'ok'],
    ['Wakes for everything that moves', 'One gradient ribbon per aircraft or ship on screen, the last 8 minutes.', `${v(s.fxWakesAll, ' ms', 1)} a frame for ${num(s.items)} things and ${num(s.segs)} wake points (${v(s.fxWakesSel, ' ms', 1)} with wakes for the selected only)`, 'Medium. Fine for the live areas and the military feed; keep it off for the 6,000 world aircraft (they are 20 minutes old anyway).', 'mid'],
    ['Blue rim on the globe', 'One cached image drawn per frame, remade only when the globe changes size.', 'one image draw a frame; not timed on its own', 'Cheap.', 'ok'],
    ['Selected cable glow', 'Three soft strokes and the line, drawn with the rest only while a cable card is open; nothing moves, so nothing redraws on its own.', `${v(s.glowMs, ' ms', 1)} per redraw at most (the time to issue its strokes; the painting itself happens later, on the graphics side, and is not in this number)`, 'Cheap: one cable, redrawn only when the map moves. In the app it is two blurred map lines under the route (no canvas).', 'ok'],
    ['Satellite orbit for the selected one', '140 positions computed once per selection.', `${v(s.orbitMs)} once`, 'Cheap.', 'ok'],
  ];
  $('#heavyBody').innerHTML = `<div class="card-h"><h2>How heavy would this be?</h2><button class="x" data-act="closesheet" aria-label="Close">✕</button></div>
  <p>What this page spends right now, measured in your browser:</p><div class="meters" id="hm"></div>
  <h3>Measure on this computer</h3>
  <p>Turns the globe for 3 seconds in each setting and times every frame. Numbers from the sandbox were taken without a graphics card, so this is the one that counts for your Mac.</p>
  <button class="act pri" id="hrun" style="--c:var(--blue)">Measure now</button>
  <div class="tbl" style="margin-top:10px"><table><tr><th>Setting</th><th>Frame rate</th><th>Average frame</th><th>Slowest 5 %</th><th>Moving things, per frame</th></tr><tbody id="hres"></tbody></table></div>
  <h3>Part by part, and what it would cost in World Watch</h3>
  <div class="tbl"><table><tr><th>Part</th><th>How it works</th><th>Cost measured here</th><th>Verdict for the app</th></tr>
  ${rows.map(([a, b, c, d, k]) => `<tr><td>${a}</td><td>${b}</td><td class="tn">${c}</td><td class="v-${k}">${d}</td></tr>`).join('')}</table></div>
  <h3>The work to bring it into the app</h3>
  <p>Medium. The card anatomy and the panel colours exist already; the lit edge is one small module; the thin-to-thick paths and the cable light-time are already in the app (the selected cable glows there now, the moving light is gone). New: wakes for aircraft and ships (a canvas over the map, the way satellites are drawn now), the globe rim, and re-colouring every layer's card by state or by icon colour. Nothing here needs a new library or a key.</p>
  <p style="color:var(--ink3)">Sandbox numbers: two runs in headless Chromium without a graphics card, 1440 x 900, Europe at zoom 4.6 with 1,068 moving things on screen; the first under heavy machine load at pixel ratio 1, the second at pixel ratio 2 with less load. Every part is slower there than on a Mac; the proportions are what to read.</p>`;
  $('#heavy').hidden = false;
  $('#hrun').onclick = measureAll;
  lastR = performance.now(); lastF = stats.frames; lastFxMs = stats.ms; lastRim = rimStats.updates; lastRimMs = rimStats.ms;
  meters();
  clearInterval(timer);
  timer = setInterval(() => { if ($('#heavy').hidden || !$('#hm')) { open = false; clearInterval(timer); return; } meters(); }, 700);
}
