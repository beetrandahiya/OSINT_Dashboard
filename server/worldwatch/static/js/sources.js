// The Sources page (/feeds), direction A: every feed with its state, source, ages and the last day of tries, and the
// selected feed's last answers on the right. Data: /api/status every 10 s (what the collector knows now), /api/sources
// and the selected feed's tries every 30 s (what the collector log says). Nothing is asked while the tab is hidden.
import {mountTopBar, feedsSummary, esc} from './suite.js';

// every feed name from /api/status belongs to one group; a name not listed here goes to "Other", so nothing is hidden
const GROUPS = [
  ['Conflict and politics', ['unrest', 'news', 'news_translated', 'front_ukraine', 'airspace', 'navwarn', 'travel_advice', 'courts_icc']],
  ['Air', ['aircraft_near', 'aircraft_view', 'aircraft_military', 'aircraft_world', 'vip_aircraft', 'gps_live', 'gps']],
  ['Sea', ['ships', 'ships_world', 'usni_fleet', 'sanctioned']],
  ['Space', ['satellites', 'sat_catalog', 'recon_sats', 'launches', 'space_weather']],
  ['Networks', ['outages', 'cf_radar', 'cables', 'cable_faults']],
  ['Earth', ['quakes', 'gdacs', 'eonet', 'fires', 'radar', 'ems', 'maxar_events']],
  ['Sites, people, pictures', ['sites', 'cameras', 'windy', 'sdr', 'icij', 'postal', 'flags']],
  ['Markets and Munich', ['markets', 'crypto', 'fx', 'munich_weather', 'mvg']],
];
const LEFT = 4;                                   // groups in the left table when there are two
const TWO = matchMedia('(min-width: 1660px)');    // the same width as in sources.css
const TRIES = 12;

const WORD = {ok: 'ok', late: 'late', failing: 'failing', notset: 'not set up', request: 'on request', waiting: 'waiting'};
const DOT = {ok: 'ok', late: 'late', failing: 'failing', notset: 'off', request: 'waiting', waiting: 'waiting'};
const STATES = ['ok', 'late', 'failing', 'notset', 'request', 'waiting'];
const RESTORED = 'not known until the next fetch: a copy saved by an earlier run keeps its data time, not how the source words it';

let S = null;            // the last /api/status
let X = null;            // the last /api/sources
let skew = 0;            // server clock minus ours, so "ago" is measured on the server's clock
let lastOk = 0, fails = 0;
let sel = null;                   // the selected feed (from the link's #name, a click, or the default in render)
let words = [], only = null;      // search words; a state tile pressed
const tries = {};                 // feed -> {at, body} or {at, error}
const asking = new Set();         // feeds whose tries are being fetched
const $ = id => document.getElementById(id);

try { sel = decodeURIComponent(location.hash.slice(1)) || null; } catch (e) { /* a malformed #link */ }

// ---- formatting ----
const now = () => Date.now() / 1000 + skew;
const two = n => String(n).padStart(2, '0');
const utc = t => new Date(t * 1000);
const hm = t => { const d = utc(t); return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
const hms = t => `${hm(t)}:${two(utc(t).getUTCSeconds())}`;
const day = t => utc(t).toISOString().slice(0, 10);
const longDay = t => new Intl.DateTimeFormat('en-GB', {timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric'}).format(utc(t));
const stamp = t => (day(t) === day(now()) ? '' : day(t) + ' ') + hm(t) + ' UTC';
function age(s) {
  if (s < -30) return 'in ' + age(-s);
  s = Math.max(0, s);
  if (s < 90) return Math.round(s) + ' s';
  if (s < 5400) return Math.round(s / 60) + ' min';
  if (s < 36000) return (s / 3600).toFixed(1).replace(/\.0$/, '') + ' h';
  if (s < 172800) return Math.round(s / 3600) + ' h';
  return Math.round(s / 86400) + ' d';
}
const ago = t => { const a = age(now() - t); return a.startsWith('in ') ? a : a + ' ago'; };
const every = i => i == null ? '–' : i < 120 ? i + ' s' : i < 3600 ? Math.round(i / 60) + ' min' : i < 86400 ? Math.round(i / 3600) + ' h' : Math.round(i / 86400) + ' d';
function size(b) {
  if (b == null) return '–';
  const u = [[1073741824, 'GB'], [1048576, 'MB'], [1024, 'KB']].find(([n]) => b >= n);
  if (!u) return b + ' B';
  const v = b / u[0];
  return (v < 10 ? v.toFixed(1) : Math.round(v)) + ' ' + u[1];
}
const count = n => n == null ? '–' : n < 1e6 ? n.toLocaleString('en-US') : (n / 1e6).toFixed(2) + ' M';
const took = ms => ms == null ? '' : ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + ' s';
const host = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch (e) { return u || ''; } };

// ---- what a feed is ----
const kind = f => X?.feeds?.[f.name]?.kind || (f.interval == null ? 'request' : 'timer');
function shown(f) {
  if (f.state === 'failing') return 'failing';
  if (f.state === 'waiting' && /^not set up/i.test(f.note || '')) return 'notset';   // an optional key nobody put in
  if (kind(f) === 'request') return 'request';
  return STATES.includes(f.state) ? f.state : 'waiting';
}
function grouped() {
  const by = new Map(S.feeds.map(f => [f.name, f])), used = new Set();
  const out = GROUPS.map(([g, names], i) => ({i, g, feeds: names.filter(n => by.has(n)).map(n => (used.add(n), by.get(n)))}));
  const other = S.feeds.filter(f => !used.has(f.name));
  if (other.length) out.push({i: out.length, g: 'Other', feeds: other});
  return out;
}
const matches = (f, g) => (!only || shown(f) === only) &&
  words.every(w => `${f.layer} ${f.source} ${f.name} ${g} ${WORD[shown(f)]} ${host(f.home)}`.toLowerCase().includes(w));

// ---- the top bar ----
mountTopBar($('top'), {
  active: 'Sources', feeds: 'slot',     // the pill is fed by this page's own 10-second poll, not a second one
  ctx: '<span class="sx-ctx">Feeds <b>…</b> · this server</span>',
  search: '<input id="q" type="search" placeholder="Find a feed or source" aria-label="Find a feed or source" autocomplete="off" spellcheck="false">',
});
const pill = document.createElement('button');
pill.className = 'wtb-feeds'; pill.id = 'wtb-feeds'; pill.title = 'Select the first failing feed';
pill.innerHTML = feedsSummary(null);
$('wtb-feeds-slot')?.replaceWith(pill);
pill.addEventListener('click', () => {
  if (!S) return;
  only = null; words = []; $('q').value = '';
  const first = flat().find(f => shown(f) === 'failing') || flat().find(f => shown(f) === 'late');
  render(); if (first) select(first.name, true);
});
$('q').addEventListener('input', e => { words = e.target.value.toLowerCase().split(/\s+/).filter(Boolean); render(); });
$('q').addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.value) { e.target.value = ''; words = []; render(); e.stopPropagation(); } });
addEventListener('keydown', e => {
  if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) { e.preventDefault(); $('q').focus(); }
});

// ---- totals ----
const TILES = [
  ['ok', 'ok', 'The last fetch worked and the data is as fresh as the source can be'],
  ['late', 'late', 'The fetch worked, but the source\'s own time on its data is older than expected'],
  ['failing', 'failing', 'The last fetch failed; the last good copy is kept and its age keeps counting'],
  ['notset', 'not set up', 'Needs a free key or file this server does not have'],
  ['request', 'on request', 'Fetched only when a page asks (the area on screen), not on a timer'],
  ['waiting', 'waiting', 'Not fetched yet since this server started; older saved data is shown with its real age'],
];
$('sum').insertAdjacentHTML('beforeend', TILES.map(([k, w, t]) =>
  `<button class="pnl sx-tile" data-only="${k}" aria-pressed="false" title="${esc(t)}. Click to show only these."><b>–</b><span><i class="u-dot ${DOT[k]}"></i>${w}</span></button>`).join('')
  + `<div class="pnl sx-tile" id="t-bytes"><b>–</b><span>downloaded, 24 h</span></div>
     <div class="pnl sx-tile" id="t-tries"><b>–</b><span>fetches, 24 h</span></div>
     <button class="pnl sx-tile" id="t-keys"><b>–</b><span>keys set<span class="w"> on this server</span></span></button>`);
$('t-keys').addEventListener('click', () => { sideBox(); $('side-keys').scrollIntoView({block: 'start', behavior: 'smooth'}); });
$('sum').addEventListener('click', e => {
  const b = e.target.closest('[data-only]'); if (!b) return;
  only = only === b.dataset.only ? null : b.dataset.only; render();
});
function tiles() {
  const c = Object.fromEntries(STATES.map(k => [k, 0]));
  S.feeds.forEach(f => c[shown(f)]++);
  for (const b of $('sum').querySelectorAll('[data-only]')) {
    const k = b.dataset.only;
    b.querySelector('b').textContent = c[k];
    b.setAttribute('aria-pressed', String(only === k));
    b.hidden = k === 'waiting' && !c.waiting && only !== 'waiting';      // shown only after a start, while feeds wait
  }
  const set = (id, v, label, title) => { const el = $(id); el.querySelector('b').textContent = v; if (label) el.querySelector('span').textContent = label; el.title = title || ''; };
  if (!X) return;
  const t = X.now - X.window, short = (X.oldest && X.oldest > t ? `last ${age(X.now - X.oldest)}` : '24 h').replace(/ (?=\S+$)/, ' ');   // "6 h" never breaks across lines
  const scope = X.oldest && X.oldest > t ? `The collector log starts ${stamp(X.oldest)}, so these cover less than a day. ` : '';
  set('t-bytes', size(X.totals.bytes), `downloaded, ${short}`, scope + 'What the timed feeds downloaded, compressed, as it crossed the network. Lookups on request (area aircraft, photos, cards) are not in the log.');
  set('t-tries', X.totals.tries.toLocaleString('en-US'), `fetches, ${short}`, scope + 'Fetch attempts in the collector log, good and failed. One fetch can make several requests (a feed reading five sources is one fetch).');
  const keys = X.keys.filter(k => k.key);
  set('t-keys', `${keys.filter(k => k.set).length} of ${keys.length}`, null, 'Optional free keys set on this server. Click to add or change them (on the right)');
}

// ---- the tables ----
let struct = '';
const rowEl = new Map(), rowHtml = new Map();
const COLS = '<colgroup><col class="c-st"><col><col class="c-fe"><col class="c-da"><col class="c-it"><col class="c-sz"><col class="c-ev"><col class="c-24"></colgroup>';
const HEAD = `<thead><tr><th scope="col">State</th><th scope="col">Feed · source</th><th scope="col" class="r" title="When this server last got a good answer">Fetched</th>
  <th scope="col" class="r" title="The time the source puts on its own data">Data</th><th scope="col" class="r">Items</th><th scope="col" class="r" title="Bytes of the last fetch, compressed, as they crossed the network">Size</th>
  <th scope="col" class="r">Every</th><th scope="col" class="r" title="Good and failed tries in the collector log over the last 24 hours">24 h</th></tr></thead>`;
const HINT = `<p class="u-hint">Fetched: when this server last got a good answer. Data: the time the source itself puts on its data; where it
  gives none, the row says so. Size: what the last fetch downloaded, compressed. Items: in the last good copy. 24 h: good tries, then failed
  ones in red, from the collector log. All times are UTC.</p>`;

function cells(f) {
  const st = shown(f), k = kind(f), x = X?.feeds?.[f.name], n = now();
  const fetched = f.fetched ? `<span title="Last good answer ${esc(stamp(f.fetched))}${f.from_disk ? ', saved by an earlier run of the server' : ''}">${age(n - f.fetched)}</span>` : '–';
  const data = f.data_time ? `<span title="${esc(f.data_label ? f.data_label + ' ' : 'Source time ')}${esc(stamp(f.data_time))}">${age(n - f.data_time)}</span>`
    : f.data_label ? `<span class="lbl" title="${esc(f.data_label)}">${esc(f.data_label)}</span>`
    : f.from_disk ? `<span title="${esc(RESTORED)}">–</span>`        // labels are not saved, so "no time given" would be a guess
    : f.fetched ? '<span class="lbl" title="The source puts no time on its data">no time given</span>' : '–';
  const ev = k === 'request' ? '<span title="Fetched when a page asks, not on a timer">–</span>' : k === 'stream' ? '<span title="A live stream, not timed fetches">stream</span>'
    : `<span title="${esc(f.limit_note || '')}">${every(f.interval)}</span>`;
  const d = !x ? '' : k === 'request' ? '<span title="Asked on request: these tries are not written to the collector log">–</span>'
    : k === 'stream' ? '<span title="A live stream: nothing is written to the collector log">–</span>'
    : `<span title="${x.tries} tries in the last 24 h: ${x.ok} good, ${x.failed} failed${st === 'notset' ? ' (no key, so each try stops at once)' : ''}">${
      x.failed ? `${x.ok} / <span class="${st === 'notset' ? '' : 'bad'}">${x.failed}</span>` : x.ok}</span>`;
  return `<td class="st"><i class="u-dot ${DOT[st]}"></i>${WORD[st]}</td>
    <td title="${esc(f.layer)} · ${esc(f.source)}"><span class="fn">${esc(f.layer)}</span><span class="fs">${esc(f.source)}</span></td>
    <td class="r">${fetched}</td><td class="r">${data}</td><td class="r" title="${f.items == null ? '' : f.items.toLocaleString('en-US')}">${count(f.items)}</td>
    <td class="r">${f.last_bytes == null ? '<span title="No fetch in this run of the server yet">–</span>' : size(f.last_bytes)}</td><td class="r">${ev}</td><td class="r">${d}</td>`;
}

// the groups each table shows now (filtered), in reading order
function layout() {
  const gs = grouped().map(g => ({...g, feeds: g.feeds.filter(f => matches(f, g.g))})).filter(g => g.feeds.length);
  const two = TWO.matches;
  if (!two) return {two, a: gs, b: []};
  if (!words.length && !only) return {two, a: gs.filter(g => g.i < LEFT), b: gs.filter(g => g.i >= LEFT)};   // the same place every time
  // a search or a state tile: fill the left table to about half the rows, the rest on the right
  const half = gs.reduce((n, g) => n + g.feeds.length, 0) / 2;
  let n = 0, cut = gs.findIndex(g => (n += g.feeds.length) >= half) + 1;
  if (cut <= 0) cut = gs.length;
  return {two, a: gs.slice(0, cut), b: gs.slice(cut)};
}
const flat = () => { const l = layout(); return [...l.a, ...l.b].flatMap(g => g.feeds); };

function tableHtml(groups, hint) {
  if (!groups.length) return '';
  return `<table class="u-dt fx">${COLS}${HEAD}${groups.map(g => `<tbody><tr class="sx-g"><th colspan="8" scope="colgroup">${esc(g.g)}</th></tr>${g.feeds.map(f =>
    `<tr data-pick="${esc(f.name)}" tabindex="-1"></tr>`).join('')}</tbody>`).join('')}</table>${hint ? HINT : ''}`;
}

function tables() {
  const l = layout();
  const key = JSON.stringify([l.two, l.a.map(g => [g.g, g.feeds.map(f => f.name)]), l.b.map(g => [g.g, g.feeds.map(f => f.name)])]);
  if (key !== struct) {                      // the rows themselves changed: rebuild, and keep the keyboard where it was
    const had = document.activeElement?.dataset?.pick;
    struct = key; rowEl.clear(); rowHtml.clear();
    const none = !l.a.length && !l.b.length;
    $('tA').innerHTML = none ? `<p class="sx-empty">No feed matches${words.length ? ` “${esc(words.join(' '))}”` : ''}${only ? ` among the ${WORD[only]} ones` : ''}.</p>` : tableHtml(l.a, true);
    $('tB').innerHTML = tableHtml(l.b, false);
    $('sx').classList.toggle('wide', l.two && !l.b.length);
    for (const tr of document.querySelectorAll('.sx-tab tr[data-pick]')) rowEl.set(tr.dataset.pick, tr);
    if (had && rowEl.has(had)) rowEl.get(had).focus({preventScroll: true});
  }
  const visible = [...rowEl.keys()];
  const focusable = rowEl.has(sel) ? sel : visible[0];
  for (const f of S.feeds) {
    const tr = rowEl.get(f.name); if (!tr) continue;
    const html = cells(f), cls = `st-${shown(f)}${f.name === sel ? ' sel' : ''}`;
    if (rowHtml.get(f.name) !== html) { tr.innerHTML = html; rowHtml.set(f.name, html); }
    if (tr.className !== cls) tr.className = cls;
    tr.tabIndex = f.name === focusable ? 0 : -1;          // one tab stop for the table; arrows move inside it
    if (f.name === sel) tr.setAttribute('aria-current', 'true'); else tr.removeAttribute('aria-current');
  }
}

function select(name, focus) {
  if (!name || !S?.feeds.some(f => f.name === name)) return;
  sel = name;
  try { history.replaceState(null, '', '#' + encodeURIComponent(name)); } catch (e) { /* file:// or sandboxed */ }
  render();
  if (focus) { const tr = rowEl.get(name); tr?.focus({preventScroll: true}); tr?.scrollIntoView({block: 'nearest'}); }
  loadTries(false);
}
for (const id of ['tA', 'tB']) {
  $(id).addEventListener('click', e => { const tr = e.target.closest('tr[data-pick]'); if (tr) select(tr.dataset.pick, true); });
  $(id).addEventListener('keydown', e => {
    const tr = e.target.closest('tr[data-pick]'); if (!tr) return;
    const list = [...rowEl.keys()], i = list.indexOf(tr.dataset.pick);
    const to = {ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1, PageDown: i + 10, PageUp: i - 10}[e.key];
    if (to != null) { e.preventDefault(); select(list[Math.max(0, Math.min(list.length - 1, to))], true); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(tr.dataset.pick, true); }
  });
}
TWO.addEventListener('change', () => render());

// ---- the selected feed ----
function swap(el, html) {       // replace a panel only when it changed, keeping the focused link focused
  if (el._html === html) return;
  const f = el.contains(document.activeElement) ? document.activeElement.dataset?.f : null;
  el.innerHTML = html; el._html = html;
  if (f) el.querySelector(`[data-f="${f}"]`)?.focus({preventScroll: true});
}

function triesHtml(f) {
  const k = kind(f);
  if (k === 'request') return `<p class="u-small">Asked on request, so its tries are counted in memory and not written to the collector log.
    In this run of the server: ${f.ok_count ?? 0} good, ${f.fail_count ?? 0} failed${f.tried ? `, the last ${ago(f.tried)} (${stamp(f.tried)})` : ', not asked yet'}.</p>`;
  if (k === 'stream') return '<p class="u-small">A live stream that stays open, not a fetch on a timer: nothing is written to the collector log.</p>';
  const c = tries[f.name];
  if (!c) { loadTries(false); return '<p class="u-small">Reading the collector log…</p>'; }
  if (!c.body) return `<p class="u-small bad">The collector log could not be read (${esc(c.error || 'no answer')}).</p>`;
  const t = c.body.tries;
  if (!t.length) return '<p class="u-small">No tries in the collector log yet.</p>';
  return `<table class="u-dt fx sx-tries"><colgroup><col style="width:${t.some(x => day(x.started) !== day(now())) ? 92 : 62}px"><col style="width:22px"><col><col style="width:54px"></colgroup>
    <tbody>${t.map(x => {
      const what = x.ok ? `ok · ${count(x.items)} ${x.items === 1 ? 'item' : 'items'} · ${size(x.bytes)}` : esc(x.error || 'failed, no reason recorded');
      const full = `${day(x.started)} ${hms(x.started)} UTC · ${x.ok ? `ok, ${x.items ?? 'no'} items, ${x.bytes.toLocaleString('en-US')} bytes` : x.error || 'failed'}`;
      return `<tr class="${x.ok ? '' : 'no'}" title="${esc(full)}"><td class="when">${day(x.started) === day(now()) ? hms(x.started) : `${day(x.started).slice(5)} ${hm(x.started)}`}</td>
        <td><i class="u-dot ${x.ok ? 'ok' : 'failing'}"></i></td><td class="what">${what}</td><td class="r">${took(x.ms)}</td></tr>`;
    }).join('')}</tbody></table>`;
}

// ---- keys: their own part of the right-hand panel, rebuilt only when the keys change, so typing is never wiped ----
let keysShown = '', keyOpen = null, keyMsg = null;          // what is drawn; the row with its box open; the last answer
const GROUPS_K = [['services', 'Services'], ['cameras', 'Camera lists · one free sign-up each']];
function sideBox() {               // the right panel: the selected feed, the keys, the footer
  if (!$('side-feed')) $('side').innerHTML = '<div id="side-feed"></div><section id="side-keys" aria-label="Keys"></section><div id="side-foot"></div>';
  return $('side-feed');
}
function keyRow(k) {
  const how = k.problem ? k.problem : k.set ? (k.via === 'environment' ? `set from the variable ${k.env}` : `set, in ${k.file}`) : 'not set';
  const env = k.via === 'environment';
  const form = keyOpen === k.id ? `<form class="sx-kf" data-k="${esc(k.id)}" autocomplete="off">
      ${k.url ? `<p class="u-small"><a href="${esc(k.url)}" target="_blank" rel="noopener noreferrer">Get a key at ${esc(host(k.url))} ↗</a>${k.how ? `<br>${esc(k.how)}.` : ''}</p>` : ''}
      <input class="sx-kin" type="${k.id === 'contact' ? 'text' : 'password'}" name="v" spellcheck="false" autocapitalize="off"
        placeholder="${k.id === 'contact' ? 'Email or web address' : 'Paste the key'}" aria-label="${esc(k.name)} key">
      <div class="sx-kb"><button class="u-btn ink" type="submit">Save</button>
        ${k.set ? '<button class="u-btn danger" type="button" data-rm>Remove</button>' : ''}
        <button class="u-btn" type="button" data-cancel>Cancel</button></div>
      ${keyMsg && keyMsg.id === k.id ? `<p class="u-small ${keyMsg.bad ? 'bad' : 'sx-ok'}" role="status">${esc(keyMsg.text)}</p>` : ''}
      <p class="u-hint">Saved in ${esc(X.data_dir)}/${esc(k.file)} on the server, readable only by its user. Never shown again here.</p>
    </form>` : keyMsg && keyMsg.id === k.id && !keyMsg.bad ? `<p class="u-small sx-ok sx-kmsg" role="status">${esc(keyMsg.text)}</p>` : '';
  return `<li class="${k.set ? 'on' : ''}${keyOpen === k.id ? ' op' : ''}">
    <div class="sx-kr"><span class="ks" title="${esc(how)}"><i class="u-dot ${k.problem ? 'failing' : k.set ? 'ok' : 'off'}"></i>${k.problem ? 'problem' : k.set ? 'set' : 'not set'}</span>
      <span class="kn">${esc(k.name)}<small>${esc(k.problem || k.unlocks)}</small></span>
      ${env ? `<span class="u-hint kv" title="Change it in the variable ${esc(k.env)}">variable</span>`
        : `<button class="u-btn sx-kbtn" type="button" data-open="${esc(k.id)}" aria-expanded="${keyOpen === k.id}">${k.set ? 'Change' : 'Add'}</button>`}</div>
    ${form}</li>`;
}
function keysSection(force) {
  sideBox();
  const el = $('side-keys');
  if (!X) { if (!el.innerHTML) el.innerHTML = '<h3 class="ph2">Keys</h3><p class="u-small">Reading which keys this server has…</p>'; return; }
  const sig = JSON.stringify([X.keys.map(k => [k.id, k.set, k.via, k.problem]), keyOpen, keyMsg]);
  if (!force && sig === keysShown) return;
  const typed = el.querySelector('.sx-kin')?.value;
  if (!force && typed) return;                         // someone is typing: leave it alone until they save or cancel
  keysShown = sig;
  el.innerHTML = `<h3 class="ph2">Keys <span>all free; files stay out of git</span></h3>
    ${GROUPS_K.map(([g, title]) => { const ks = X.keys.filter(k => k.group === g); return ks.length ? `
      <p class="sx-kg">${esc(title)} <span>${ks.filter(k => k.set).length} of ${ks.length} set</span></p>
      <ul class="sx-keys">${ks.map(keyRow).join('')}</ul>` : ''; }).join('')}
    <p class="u-hint">This page only says whether a key is there, never what it is. A key can also go in the data folder by hand
      (<span class="u-mono">${esc(X.data_dir)}</span>), or in the variable named in its row.</p>`;
  el.querySelector('.sx-kin')?.focus({preventScroll: true});
}
async function sendKey(id, value) {
  try {
    const r = await fetch('/api/sources/key', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-WW': '1'},
      body: JSON.stringify({id, value})});
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { keyMsg = {id, bad: true, text: d.error || `The server answered ${r.status}.`}; keysSection(true); return; }
    X = {...X, keys: d.keys}; keyOpen = null; keyMsg = {id, text: (value == null ? 'Removed. ' : 'Saved. ') + (value == null ? '' : d.note || '')};
    keysSection(true); if (S) tiles();
    setTimeout(() => { if (keyMsg?.id === id && !keyMsg.bad) { keyMsg = null; keysSection(true); } }, 12000);
  } catch (e) { keyMsg = {id, bad: true, text: 'The server did not answer.'}; keysSection(true); }
}
document.addEventListener('click', e => {
  const o = e.target.closest('#side-keys [data-open]');
  if (o) { keyOpen = keyOpen === o.dataset.open ? null : o.dataset.open; keyMsg = null; keysSection(true); return; }
  if (e.target.closest('#side-keys [data-cancel]')) { keyOpen = null; keyMsg = null; keysSection(true); return; }
  const rm = e.target.closest('#side-keys [data-rm]');
  if (rm) {
    const f = rm.closest('form');
    if (rm.dataset.sure) sendKey(f.dataset.k, null);
    else { rm.dataset.sure = '1'; rm.textContent = 'Remove: are you sure?'; }
  }
});
document.addEventListener('submit', e => {
  const f = e.target.closest('#side-keys form'); if (!f) return;
  e.preventDefault();
  const v = f.elements.v.value.trim();
  if (!v) { keyMsg = {id: f.dataset.k, bad: true, text: 'Paste the key first.'}; keysSection(true); return; }
  f.querySelector('[type=submit]').disabled = true;
  sendKey(f.dataset.k, v);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && e.target.closest?.('#side-keys form')) { keyOpen = null; keyMsg = null; keysSection(true); e.stopPropagation(); }
});

function processLine() {
  const p = S.process, up = S.now - S.started, c = S.clock;
  const parts = [`up ${age(up)}`];
  if (p) parts.push(`peak memory ${Math.round(p.peak_memory_mb)} MB`, `${(p.cpu_seconds / Math.max(up, 1) * 100).toFixed(1)} % of one core on average`);
  parts.push(c ? (Math.abs(c.offset_s) < 1.5 ? 'clock within a second of the feeds\' servers' : `clock ${c.offset_s > 0 ? 'behind' : 'ahead'} by ${Math.abs(c.offset_s)} s`) : 'clock not checked yet');
  return 'This server: ' + parts.join(' · ') + '.';
}

function side() {
  const f = S.feeds.find(x => x.name === sel);
  if (!f) { swap(sideBox(), '<p class="u-small">Select a feed.</p>'); keysSection(); return; }
  const st = shown(f), k = kind(f), x = X?.feeds?.[f.name], n = now();
  const line = [esc(f.source), k === 'request' ? 'fetched on request' : k === 'stream' ? 'a live stream' : `every ${every(f.interval)}`];
  if (x?.stale_after) line.push(`late after ${every(x.stale_after)}`);
  const failedTile = k === 'timer' ? [x ? x.failed : '–', 'failed, 24 h'] : [f.fail_count ?? 0, 'failed in this run (not logged)'];
  const dl = [];
  if (f.tried) dl.push(['Last tried', `${ago(f.tried)} · ${stamp(f.tried)}` + (f.next_at && k === 'timer' ? ` · next ${f.next_at > n ? 'in ' + age(f.next_at - n) : 'due now'}` : '')]);
  dl.push(['Good copy', f.fetched ? `${stamp(f.fetched)} · ${ago(f.fetched)}${f.from_disk ? ' · saved by an earlier run' : ''}` : 'none yet']);
  dl.push(['Data time', f.data_time ? `${f.data_label ? esc(f.data_label) + ' ' : ''}${stamp(f.data_time)} · ${age(n - f.data_time)} old`
    : f.data_label ? esc(f.data_label) : f.from_disk ? RESTORED : f.fetched ? 'the source puts no time on its data' : '–']);
  if (k === 'timer') dl.push(['Tries', `this run ${f.ok_count} good, ${f.fail_count} failed, ${size(f.total_bytes)}` + (x ? ` · 24 h: ${x.tries}, ${size(x.bytes)}` : '')]);
  const c = tries[f.name]?.body;
  const triesNote = k === 'timer' && c?.tries?.length ? `newest ${c.tries.length} of ${c.total.toLocaleString('en-US')} kept` : '';
  swap(sideBox(), `<p class="u-eyebrow"><i class="u-dot ${DOT[st]}"></i>Feed · ${WORD[st]}</p>
    <h2 class="u-title">${esc(f.layer)}</h2>
    <p class="u-small sx-line">${line.join(' · ')}</p>
    ${f.error ? `<div class="u-chips"><span class="u-chip red">${esc(f.error)}</span></div>` : ''}
    <div class="u-kv"><div><b>${failedTile[0]}</b><span>${failedTile[1]}</span></div>
      <div><b title="${f.items == null ? '' : f.items.toLocaleString('en-US')}">${count(f.items)}</b><span>items in the last good copy</span></div>
      <div><b>${f.fetched ? age(n - f.fetched) : '–'}</b><span>age of that copy</span></div></div>
    <dl class="sx-dl">${dl.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>
    <h3 class="ph2">Last tries <span>${triesNote}</span></h3>
    ${triesHtml(f)}
    ${f.note ? `<p class="u-small sx-note">${esc(f.note)}</p>` : ''}
    ${f.limit_note ? `<p class="u-hint">Limit: ${esc(f.limit_note)}</p>` : ''}
    ${f.home ? `<p class="sx-src">Source: <a data-f="home" href="${esc(f.home)}" target="_blank" rel="noopener noreferrer">${esc(host(f.home))} ↗</a></p>` : ''}`);
  keysSection();
  swap($('side-foot'), `<p class="u-hint sx-foot">${esc(processLine())}<br>Collector log, ${Math.round((X?.kept || 604800) / 86400)} days kept · times in UTC</p>`);
}

// ---- drawing ----
function render() {
  const down = fails >= 2;
  const d = $('down');
  d.hidden = !down;
  if (down) d.textContent = lastOk ? `The World Watch server is not answering (last answer ${hms(S.now)} UTC). The numbers below are frozen at that answer; only the ages keep counting.`
    : 'The World Watch server is not answering, so there is nothing to show yet.';
  pill.innerHTML = feedsSummary(S && {feeds: S.feeds.map(f => ({state: shown(f) === 'request' ? 'request' : f.state}))}, down);
  if (!S) return;
  const ctx = $('wtb-ctx');
  const c = `<span class="sx-ctx">Feeds <b>${S.feeds.length}</b> · this server · <span class="d">${longDay(S.now)} </span>${hms(S.now)} UTC</span>`;
  if (ctx && ctx.innerHTML !== c) ctx.innerHTML = c;
  if (!sel || !S.feeds.some(f => f.name === sel)) {      // the default: the first failing feed, else the first late, else the first
    const all = grouped().flatMap(g => g.feeds);
    sel = (all.find(f => shown(f) === 'failing') || all.find(f => shown(f) === 'late') || all[0])?.name || null;
  }
  tiles(); tables(); side();
}

// ---- asking the server ----
async function pollStatus() {
  if (document.hidden) return;
  const t0 = Date.now();
  try {
    const r = await fetch('/api/status', {cache: 'no-store'});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const s = await r.json();
    skew = s.now - (t0 + Date.now()) / 2000; S = s; lastOk = Date.now(); fails = 0;
  } catch (e) { fails++; }
  render();
}
async function pollSources() {
  if (document.hidden) return;
  try { const r = await fetch('/api/sources', {cache: 'no-store'}); if (r.ok) X = await r.json(); } catch (e) { /* keep the last answer */ }
  render();
}
async function loadTries(force) {
  const name = sel;
  if (!name || document.hidden || !S) return;
  const f = S.feeds.find(x => x.name === name);
  if (!f || kind(f) !== 'timer') return;
  const c = tries[name];
  if (asking.has(name) || (!force && c && Date.now() - c.at < 30000)) return;
  asking.add(name);
  try {
    const r = await fetch(`/api/sources/${encodeURIComponent(name)}/tries?n=${TRIES}`, {cache: 'no-store'});
    tries[name] = r.ok ? {at: Date.now(), body: await r.json()} : {...c, at: Date.now(), error: 'HTTP ' + r.status};
  } catch (e) { tries[name] = {...c, at: Date.now(), error: 'no answer'}; }
  asking.delete(name);
  if (sel === name && S) side();
}

(async () => {
  await Promise.all([pollStatus(), pollSources()]);   // both first, so on-request feeds do not flash as "ok"
  loadTries(true);
  setInterval(pollStatus, 10000);
  setInterval(async () => { await pollSources(); loadTries(true); }, 30000);
  setInterval(() => { if (!document.hidden && S) { tiles(); tables(); } }, 5000);    // ages move on between answers
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { pollStatus(); pollSources().then(() => loadTries(true)); } });
})();
