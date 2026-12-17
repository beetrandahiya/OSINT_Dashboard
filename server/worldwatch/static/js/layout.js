// The World Watch layout (theme "suite"; direction A of the Real Earth Suite, owner's pick 28 Nov 2026, folded panels
// with edge tabs and the Views button approved on the boards). A top bar shared with the other pages, a column on each
// side and the photo Earth between them:
//   left   World (the protests and clashes most outlets reported, 24 h; or Munich), Watch (standing situations, each
//          with its source and age, a dead feed said to be dead), Markets (delayed, unofficial)
//   right  the selected item's card, Now (the list, by default only what is in view), the tiles of the layers that are on
//   map    the key strip (areas and lines in a word or two), the camera line, the Views button with its strip, map shape, 3D
// Both columns fold away from buttons in the top bar; small tabs at the screen edges bring them back. Like dense.js, this
// moves the page's existing parts into these places and back, so every listener keeps working in every theme.
import {topBar, startClock, feedsSummary} from './suite.js';
import {suiteOn, glyphSvg} from './eyeicons.js';
import {currentView, strip as viewStrip} from './dense.js';
import {renderKeyStrip} from './legend.js';
import {openSettings} from './look.js';
import {esc, ago, now} from './util.js';

const $ = s => document.querySelector(s);
let ctx = null;                 // {map, CHIPS, byId, on, status(), dark(), repad(), renderList()}
const home = new Map();         // element -> [parent, next sibling] in the Apple Maps layout
const fold = {l: false, r: false};
try { fold.l = localStorage.getItem('ww-fold-l') === '1'; fold.r = localStorage.getItem('ww-fold-r') === '1'; } catch (e) { /* private window */ }
let scope = 'view';             // the Now list: what is in view, or everywhere
try { scope = localStorage.getItem('ww-now-scope') === 'all' ? 'all' : 'view'; } catch (e) { /* ignore */ }
let where = 'world';            // World or Munich in the left column (main.js place())

// ---- moving the page's parts into this layout and back ----
function park(el, parent, before = null) {
  if (!el || !parent) return;
  if (!home.has(el)) home.set(el, [el.parentNode, el.nextSibling]);
  parent.insertBefore(el, before);
}
function unpark() {
  for (const [el, [p, next]] of home) p.insertBefore(el, next && next.parentNode === p ? next : null);
  home.clear();
}

const SUITE = ['#wtb', '#lcol', '#rcol', '#vbar', '#seen'];
export function apply() {
  const on = suiteOn();
  document.body.classList.toggle('suite', on);
  for (const q of SUITE) { const el = $(q); if (el) el.hidden = !on; }
  if (!on) { unpark(); $('#keystrip').hidden = true; for (const h of ['#handle-l', '#handle-r']) $(h).hidden = true; ctx?.repad(); return; }
  const bar = $('#wtb');
  if (!bar.dataset.built) {
    bar.innerHTML = topBar({active: 'Map', ctx: '<span>View</span><b id="wtb-view">Map</b>', folds: true, feeds: 'slot'});
    bar.dataset.built = '1';
    startClock();
    $('#wtb-gear').onclick = () => openSettings();
    $('#fold-l').onclick = () => setFold('l', !fold.l);
    $('#fold-r').onclick = () => setFold('r', !fold.r);
  }
  park($('#find'), $('#wtb-search'));
  park($('#feeds'), $('#wtb-feeds-slot'));
  const r = $('#rcol');
  park($('#detail'), r, $('#p-now'));
  park($('#list'), $('#p-now'));
  park($('#chips'), $('#p-tiles'));
  park($('#munich'), $('#p-world'));
  park($('#sidebar .seg.wide'), $('#world-head'));
  park($('.side-head .seg'), $('#vbar'));
  park($('#three'), $('#vbar'));
  park($('#drawbar'), $('#vbar'));
  park($('#views'), $('#vbar'), $('#vbtn'));
  park($('#spaceweather'), $('#mk-sky'));
  setFold('l', fold.l, false); setFold('r', fold.r, false);
  setScope(scope, false);
  viewName();
  render();
}

// ---- folding ----
function setFold(side, v, save = true) {
  fold[side] = v;
  document.body.classList.toggle('fold-' + side, v);
  const b = $('#fold-' + side); if (b) b.setAttribute('aria-pressed', v);
  const h = $('#handle-' + side); if (h) h.hidden = !v || !suiteOn();
  if (save) try { localStorage.setItem('ww-fold-' + side, v ? '1' : ''); } catch (e) { /* private window */ }
  if (save) { ctx?.repad(); document.dispatchEvent(new Event('ww-place')); }
}
// below 1100 px the left column folds by itself (the map would be a sliver); the choice stored is not changed
const narrow = () => innerWidth < 1100;
// the map's centre is the middle of the part no column covers
export function pads() {
  if (!suiteOn() || innerWidth <= 900) return {left: 0, right: 0, top: 0};
  const w = q => { const el = $(q); return el && !el.hidden && el.getClientRects().length ? el.getBoundingClientRect().width + 32 : 0; };   // fixed elements have no offsetParent
  return {left: fold.l || narrow() ? 0 : w('#lcol'), right: fold.r ? 0 : w('#rcol'), top: 58};
}

// ---- the Now list's scope ----
function setScope(s, save = true) {
  scope = s;
  for (const b of document.querySelectorAll('#now-scope button')) b.setAttribute('aria-pressed', b.dataset.scope === s);
  $('#now-sub').textContent = s === 'view' ? 'in this view' : 'everywhere, newest first';
  if (save) { try { localStorage.setItem('ww-now-scope', s); } catch (e) { /* ignore */ } ctx?.renderList(true); }
}
export const listScope = () => suiteOn() ? scope : 'all';
// in view: inside the map's bounds and, on the globe, on the side facing us (the far side is in the bounds' box too)
export function inViewTest() {
  const m = ctx?.map; if (!m) return () => true;
  const b = m.getBounds(), c = m.getCenter(), globe = m.getProjection?.()?.type === 'globe';
  const rad = Math.PI / 180, sc = Math.sin(c.lat * rad), cc = Math.cos(c.lat * rad);
  const whole = b.getNorth() - b.getSouth() > 170;
  return ([lon, lat]) => {
    if (globe && sc * Math.sin(lat * rad) + cc * Math.cos(lat * rad) * Math.cos((lon - c.lng) * rad) < 0.12) return false;   // more than ~83° from the centre
    if (whole) return true;
    return lat <= b.getNorth() && lat >= b.getSouth() && (b.getEast() - b.getWest() >= 360 || inLon(lon, b.getWest(), b.getEast()));
  };
}
const inLon = (x, w, e) => { const d = ((x - w) % 360 + 360) % 360; return d <= ((e - w) % 360 + 360) % 360 || e - w >= 360; };

// ---- feeds: source, state and age of a layer ----
const AGO = s => s < 90 ? Math.max(1, Math.round(s)) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? (s / 3600).toFixed(s < 36000 ? 1 : 0) + ' h' : Math.round(s / 86400) + ' d';
function feedOf(l) {
  const st = ctx?.status(); if (!st || !l) return null;
  const f = Object.keys(l.feeds || {}).map(n => st.feeds.find(x => x.name === n)).filter(Boolean);
  if (!f.length) return null;
  const worst = f.find(x => x.state === 'failing') || f.find(x => x.state === 'late') || f[0];
  return {state: worst.state, error: worst.error, tried: worst.tried, fetched: worst.fetched, source: worst.source.split(/[,(]/)[0].trim()};
}
const SHORT = s => s < 3600 ? Math.max(1, Math.round(s / 60)) + ' m' : s < 172800 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' d';
// an error as words: an HTML page a server sent back is not shown, only what came before it
const words = e => { const t = String(e || ''); const i = t.search(/[:<]\s*<|<!DOCTYPE|<html/i); return (i > 0 ? t.slice(0, i) : t).replace(/[:\s]+$/, '').slice(0, 90); };
const hm = t => { const d = new Date(t * 1000); return d.toLocaleDateString('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'}) + ' ' + d.toISOString().slice(11, 16); };
const fresh = t => t && now() - t < 86400 ? new Date(t * 1000).toISOString().slice(11, 16) : t ? hm(t) : '';

// ---- left column ----
function renderWorld() {
  const box = $('#world-top'), u = ctx.byId.unrest;
  if (where === 'munich') { box.hidden = true; $('#world-title').textContent = 'Munich'; $('#world-sub').textContent = 'weather, overhead, transport'; $('#world-src').textContent = ''; return; }
  box.hidden = false; $('#world-title').textContent = 'World'; $('#world-sub').textContent = 'unrest, 24 h';
  const f = feedOf(u);
  $('#world-src').textContent = '';
  const foot = f ? `<p class="u-hint wt-foot">${f.state !== 'ok' ? `<span class="u-dot ${esc(f.state)}"></span> ` : ''}GDELT Events, machine-coded from news, not verified · two or more outlets · ${esc(fresh(f.fetched))}</p>` : '';
  if (!ctx.on.unrest) { box.innerHTML = '<p class="u-hint">Protests and clashes are switched off. <button class="u-btn" data-layer-on="unrest">Switch on</button></p>'; return; }
  const rows = u.top?.(innerHeight < 960 ? 4 : 6) || [];   // a short window keeps room for Watch
  if (!rows.length) { box.innerHTML = `<p class="u-hint">${f ? 'No event reported by two or more outlets in the last 24 hours.' : 'Waiting for the first answer.'}</p>`; return; }
  const sel = ctx.picked();
  const html = `<table class="u-dt fx wt"><colgroup><col style="width:24px"><col><col style="width:60px"><col style="width:52px"></colgroup>
    <thead><tr><th></th><th>Place · coded as</th><th class="r">Outlets</th><th class="r">Ago</th></tr></thead><tbody>${rows.map(r => `<tr data-pick="unrest" data-id="${esc(r.id)}" tabindex="0" class="${sel?.layer === 'unrest' && sel.id === r.id ? 'sel' : ''}">
      <td class="g">${glyphSvg(r.glyph, 18, ctx.dark())}</td><td><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></td><td class="r">${r.n}</td><td class="r">${esc(SHORT(now() - r.time))}</td></tr>`).join('')}</tbody></table>${foot}`;
  if (box.innerHTML !== html) box.innerHTML = html;
}

const WATCH = ['hotspots', 'front', 'outages', 'warships', 'airspace', 'quakes', 'hazards'];
function renderWatch() {
  const parts = [];
  for (const id of WATCH) {
    const l = ctx.byId[id]; if (!l?.watch) continue;
    let w = null; try { w = l.watch(); } catch (e) { console.error('watch', id, e); }
    if (!w) continue;
    const f = feedOf(l), dead = f?.state === 'failing', late = f?.state === 'late' || !!w.late;
    // a dead feed is shown as dead: since when, why, and that the words below are its last good answer
    const state = dead ? `<p class="dead">${esc(f.source)} has not answered since ${esc(hm(f.fetched || f.tried))}${f.error ? ` (${esc(words(f.error))})` : ''}. Below: its last good answer.</p>`
      : w.late ? `<p class="dead">${esc(w.late)} ${esc(hm(w.time))}.</p>` : '';
    parts.push(`<div class="wrow${dead ? ' is-dead' : ''}${late ? ' is-late' : ''}" ${w.pick ? `data-pick="${id}" data-id="${esc(w.pick)}" tabindex="0"` : ''}>
      <div class="wh"><i class="g">${glyphSvg(w.glyph, 16, ctx.dark())}</i><b>${esc(w.title)}</b><span class="u-src">${dead ? '<span class="u-dot failing"></span>' : late ? '<span class="u-dot late"></span>' : ''}${esc(w.src)}${w.time ? ' · ' + esc(late || dead ? AGO(now() - w.time) + ' old' : fresh(w.time)) : ''}</span></div>
      ${state}<p>${w.html}</p></div>`);
  }
  const html = parts.join('') || '<p class="u-hint">Nothing standing out in the layers that report here (front line, outages, carriers, airspace, quakes, disaster alerts, hotspots).</p>';
  const box = $('#watch'); if (box.innerHTML !== html) box.innerHTML = html;
}

// ---- right column: the tiles' footer, and the card's place ----
function renderTilesFoot() {
  const box = $('#p-tiles'); let foot = $('#tiles-foot');
  if (!foot) { foot = document.createElement('div'); foot.id = 'tiles-foot'; foot.className = 'tiles-foot'; box.appendChild(foot); }
  const n = ctx.CHIPS.filter(l => ctx.on[l.id]).length;
  const html = `<span>${n} of ${ctx.CHIPS.length} layers on</span><button class="u-btn" data-all>All layers</button>`;
  if (foot.innerHTML !== html) foot.innerHTML = html;
}

// ---- the map: key strip, camera line, view name ----
function viewName() {
  const v = currentView() || (ctx?.map?.getProjection?.()?.type === 'globe' ? 'Globe' : 'Flat map');
  const a = $('#vname'), b = $('#wtb-view');
  if (a && a.textContent !== v) a.textContent = v;
  if (b && b.textContent !== v) b.textContent = v;
}
const deg = (v, p, n) => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? p : n}`;
let seenKey = '';
// where the camera is: MapLibre puts it 1.5 canvas heights (its default 36.87° field of view) from the centre point,
// measured in the centre's pixels, tilted back by the pitch. Exact for the flat map, close on the globe.
function camera(m) {
  const c = m.getCenter(), H = m.getCanvas().clientHeight, fov = (m.transform?.fov || 36.87) * Math.PI / 180;
  const pxPerM = 512 * 2 ** m.getZoom() / (40075016.7 * Math.cos(c.lat * Math.PI / 180));
  const d = H / 2 / Math.tan(fov / 2) / pxPerM, p = m.getPitch() * Math.PI / 180;
  const back = d * Math.sin(p) / 6371008.8, b = (m.getBearing() + 180) * Math.PI / 180, la = c.lat * Math.PI / 180, lo = c.lng * Math.PI / 180;
  const lat = Math.asin(Math.sin(la) * Math.cos(back) + Math.cos(la) * Math.sin(back) * Math.cos(b));
  const lon = lo + Math.atan2(Math.sin(b) * Math.sin(back) * Math.cos(la), Math.cos(back) - Math.sin(la) * Math.sin(lat));
  return {lat: lat * 180 / Math.PI, lng: lon * 180 / Math.PI, alt: d * Math.cos(p)};
}
function renderSeen() {
  const m = ctx.map, el = $('#seen'); if (!m || el.hidden) return;
  const c = m.getCenter(), cam = camera(m), lon = x => ((x + 540) % 360) - 180;
  const parts = [];
  if (cam.alt > 0 && cam.alt < 1e8) parts.push(`<span>Seen from</span> <b>${deg(cam.lat, 'N', 'S')} ${deg(lon(cam.lng), 'E', 'W')}</b> · <b>${Math.round(cam.alt / 1000).toLocaleString('en-GB')} km</b> up`);
  parts.push(`<span>looking at</span> <b>${deg(c.lat, 'N', 'S')} ${deg(lon(c.lng), 'E', 'W')}</b>`);
  if (Math.abs(m.getBearing()) > 1) parts.push(`turned ${Math.round(((m.getBearing() % 360) + 360) % 360)}°`);
  const html = parts.join(' · ');
  if (html !== seenKey) { el.innerHTML = html; seenKey = html; }
}

export function render() {
  if (!ctx || !suiteOn()) return;
  renderWorld(); renderWatch(); renderTilesFoot();
  renderKeyStrip($('#keystrip'), ctx.CHIPS, ctx.on);
  viewName(); renderSeen();
}
export function feeds(status, down) {
  if (!suiteOn()) return false;
  const el = $('#feeds-sum'), html = feedsSummary(status, down);
  if (el && el.innerHTML !== html) el.innerHTML = html;
  return true;
}
export function setWhere(w) { where = w; if (ctx && suiteOn()) renderWorld(); }

export function init(c) {
  ctx = c;
  // clicks in the columns: a row picks its item; "switch on" buttons switch a layer on
  for (const box of ['#lcol', '#keystrip']) $(box).addEventListener('click', e => {
    const on = e.target.closest('[data-layer-on]'); if (on) { ctx.toggle(on.dataset.layerOn, true); return; }
    const row = e.target.closest('[data-pick]'); if (row) ctx.pick({layer: row.dataset.pick, id: row.dataset.id});
  });
  $('#lcol').addEventListener('keydown', e => { const row = e.target.closest('[data-pick]'); if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); ctx.pick({layer: row.dataset.pick, id: row.dataset.id}); } });
  $('#now-scope').addEventListener('click', e => { const b = e.target.closest('[data-scope]'); if (b) setScope(b.dataset.scope); });
  $('#handle-l').onclick = () => setFold('l', false);
  $('#handle-r').onclick = () => setFold('r', false);
  $('#vbtn').onclick = () => { const v = $('#views'), open = v.classList.toggle('open'); $('#vbtn').setAttribute('aria-expanded', open); if (open) viewStrip(); };
  document.addEventListener('click', e => { if (e.target.closest('#views [data-view]')) { $('#views').classList.remove('open'); $('#vbtn').setAttribute('aria-expanded', false); } });
  document.addEventListener('ww-view', viewName);
  // the camera line follows the map, at most once a frame; the Now list (in view) once the map has stopped
  let raf = 0, t = null;
  ctx.map.on('move', () => { if (!raf && suiteOn()) raf = requestAnimationFrame(() => { raf = 0; renderSeen(); }); });
  ctx.map.on('moveend', () => { viewName(); if (scope === 'view' && suiteOn()) { clearTimeout(t); t = setTimeout(() => ctx.renderList(true), 250); } });
  addEventListener('resize', () => { if (suiteOn()) ctx.repad(); });
  apply();
}
