// The Investigate page (/lookup): cases with their consent records, identifiers, scans that pivot from what they
// find, same-person evidence, and the views: accounts (the main view), leads, timeline, dossier and a graph.
// Boundaries: public sources only; no face recognition or face search; nothing that infers where a person lives,
// is or goes; no breach contents; nothing past a login or bot shield; no scan without a consent record.
// Layout (direction A, 28 Nov 2026): the shared top bar, cases and scans on the left, the views in the middle, the open
// finding's card and the case's dated facts on the right.
import {mountTopBar} from './suite.js';
import {$, ago, esc, local} from './util.js';
import {render as dossier, safeUrl} from './dossier.js';
import {openProfile} from './profile.js';
import {renderList, renderLeads, renderTimeline, renderSideTimeline, chips, proxied, picOf, siteOf, isAccount} from './investigate-views.js';
import {fingerprintAll} from './investigate-hash.js';

// colours of the graph's dots, by kind of finding (Tailwind steps as in porcelain.css; no orange)
const KIND = {account: ['Account', 'light-dark(#4f46e5, #a5b4fc)'], breach: ['Breach', 'light-dark(#e11d48, #fb7185)'], exposure: ['Malware exposure', 'light-dark(#ca8a04, #facc15)'],
  registered: ['Registered with this address', 'light-dark(#7c3aed, #c4b5fd)'], profile: ['Profile', 'light-dark(#16a34a, #4ade80)'], key: ['Public key', 'light-dark(#0891b2, #67e8f9)'],
  code: ['Code', 'light-dark(#71717a, #a1a1aa)'], host: ['Host name', 'light-dark(#0284c7, #7dd3fc)'], email: ['Email address found', 'light-dark(#db2777, #f472b6)'],
  registration: ['Registration record', 'light-dark(#475569, #94a3b8)'], phone: ['Phone number', 'light-dark(#059669, #34d399)'], mention: ['Web mention', 'light-dark(#71717a, #a1a1aa)'],
  url: ['Web address', 'light-dark(#71717a, #a1a1aa)'], note: ['Note', 'light-dark(#d4d4d8, #52525b)'], website: ['Website', 'light-dark(#1d4ed8, #93c5fd)'],
  record: ['Research record', 'light-dark(#64748b, #cbd5e1)']};
const kindOf = k => KIND[k] || KIND.code;
const ACCOUNTISH = ['account', 'profile', 'website'];
const PLACEHOLDER = {username: 'Add a username', email: 'Add an email address', name: 'Add a full name', phone: 'Add a phone number', domain: 'Add a domain', github: 'Add a GitHub account'};

// The same page found by several tools, or under several identifiers of the case, becomes one item listing them all.
const norm = u => (u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[/?#]+$/, '');
let S = null, G = [], gOf = new Map(), fOf = new Map();
function grouped() {
  const groups = new Map();
  for (const f of S.findings) {
    const key = ACCOUNTISH.includes(f.kind) && f.url ? 'u|' + norm(f.url) : f.identifier + '|' + f.tool + '|' + f.key;
    const g = groups.get(key) || {id: f.id, items: []};
    g.items.push(f); groups.set(key, g);
  }
  gOf = new Map(); fOf = new Map(S.findings.map(f => [f.id, f]));
  return [...groups.values()].map(g => {
    const best = g.items.slice().sort((a, b) => Object.keys(b.detail || {}).length - Object.keys(a.detail || {}).length)[0];
    const withPage = g.items.find(x => x.page?.alive === true) || g.items.find(x => x.page) || best;
    const ev = [], seen = new Set();
    for (const x of g.items) for (const c of S.evidence?.[x.id] || []) if (!seen.has(c.text)) { seen.add(c.text); ev.push(c); }
    const tools = [...new Set(g.items.map(x => x.tool))];
    if (tools.length > 1) ev.push({code: 'tools', text: `Found by ${tools.length} tools`});
    for (const x of g.items) gOf.set(x.id, g.id);
    return {...best, page: withPage.page, archive: g.items.find(x => x.archive?.first)?.archive || withPage.archive, history: g.items.find(x => x.history)?.history,
            id: g.id, ids: g.items.map(x => x.id), tools, identifier: g.items[0].identifier, identifiers: [...new Set(g.items.map(x => x.identifier))],
            not_me: g.items.every(x => x.not_me), confirmed: g.items.some(x => x.confirmed), bound: g.items.some(x => x.detail?.bound), evidence: ev,
            first_seen: Math.min(...g.items.map(x => x.first_seen)), last_seen: Math.max(...g.items.map(x => x.last_seen))};
  });
}

const store = (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch (e) { /* private window */ } };
const read = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
let tab = read('ww-investigate-tab', 'list'), filter = 'all', tlConfirmed = false, caseId = read('ww-investigate-case', null);
let picked = null, showHidden = false, view = {x: 0, y: 0, k: 1}, sheetOpen = false, chosen = null, onlyNew = false, query = '';
try { chosen = JSON.parse(read('ww-lookup-run', 'null')); } catch (e) { chosen = null; }

// ---- the shared top bar: page switcher, the case as context, "Find in this case", fold buttons, feeds, Settings ----
mountTopBar($('#top'), {active: 'Investigate', folds: true,
  search: '<input id="find" type="search" placeholder="Find in this case" aria-label="Find in this case" autocomplete="off" spellcheck="false">'});

// Changes go out as JSON with the X-WW header: the server refuses anything else, so other websites cannot drive this API.
async function call(path, method = 'GET', body) {
  if (method === 'POST') body = body || {};
  const r = await fetch(path, {method, cache: 'no-store', headers: method === 'GET' ? {} : {'X-WW': '1', ...(body ? {'Content-Type': 'application/json'} : {})},
    body: body ? JSON.stringify(body) : undefined});
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'The server answered ' + r.status);
  return d;
}
const sid = () => S?.subject?.id;

// The state is asked for on load, after every action, when the tab comes back, and every 2 s only while a scan
// runs. An answer equal to the last one redraws nothing (a rebuilt card would lose a text selection).
let lastSig = '', pollTimer = 0, wasRunning = false;
async function load() {
  try {
    const d = await call('/api/lookup/state' + (caseId ? '?subject=' + encodeURIComponent(caseId) : '')), sig = JSON.stringify({...d, now: 0});
    if (d.subject && String(d.subject.id) !== String(caseId)) { caseId = String(d.subject.id); store('ww-investigate-case', caseId); }
    if (sig !== lastSig) { lastSig = sig; S = d; G = S.subject ? grouped() : []; render(); }
  } catch (e) { $('#main').innerHTML = `<p class="lk-empty lk-bad">${esc(e.message)}</p>`; $('#main').dataset.html = ''; }
  clearTimeout(pollTimer);
  const running = !!S?.job.running;
  if (running) pollTimer = setTimeout(load, 2000);
  if (S?.subject && !running && (wasRunning || !fpTried.has(S.subject.id))) {   // pictures of the case without a fingerprint: compare them once a scan is done
    fpTried.add(S.subject.id);
    fingerprintAll(S, (s, items) => call('/api/lookup/fingerprints', 'POST', {subject: s, items})).then(n => { if (n) load(); }).catch(() => {});
  }
  wasRunning = running;
}
const fpTried = new Set();
const setHtml = (el, html) => { if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } };

// "Find in this case": every typed word must appear somewhere in the finding (site, title, address, page text,
// evidence, the identifier it was found for), a lead or a dated fact. Only what the current tab shows is filtered.
const words = () => query.toLowerCase().split(/\s+/).filter(Boolean);
const hit = text => { const t = text.toLowerCase(); return words().every(w => t.includes(w)); };
const gText = g => [siteOf(g), g.title, g.url, g.page?.title, g.page?.description, g.detail?.bio, g.detail?.leaked, g.detail?.year, kindOf(g.kind)[0], g.tools.join(' '),
  ...g.evidence.map(c => c.text), ...g.identifiers.map(id => S.identifiers.find(i => i.id === id)?.value || '')].filter(Boolean).join(' ');
function filtered() {
  if (!words().length) return {Sv: S, Gv: G, note: ''};
  const Gv = G.filter(g => hit(gText(g)));
  const leads = (S.leads || []).filter(l => hit([l.kind, l.value, ...l.evidence.map(e => e.text)].join(' ')));
  const timeline = (S.timeline || []).filter(e => hit([e.t, e.what, e.src].join(' ')));
  const shown = tab === 'leads' ? `${leads.length} of ${(S.leads || []).length} leads` : tab === 'timeline' ? `${timeline.length} of ${(S.timeline || []).length} dated facts` : `${Gv.length} of ${G.length} findings`;
  return {Sv: {...S, leads, timeline, filtered: query}, Gv, note: `<p class="lk-qnote">Showing what matches “${esc(query)}”: ${shown}. <button class="u-btn sm" data-clearq>Clear</button></p>`};
}

// ---- left panel and everything around the views ----
function render() {
  const busy = !!S.job.running, sub = S.subject;
  renderCases(); context();
  $('#case-body').hidden = !sub;
  $('.lk-tabbar').hidden = !sub;
  $('#find').disabled = !sub;
  if (!sub) {
    setHtml($('#main'), `<header class="ph lk-vhead"><h2>Start with a case</h2></header>
      <p class="lk-empty">Every look-up belongs to a case, and a case starts with its consent record: yourself (a self-test), or a person who agreed to be looked up, with who agreed, when, how and to what. Press “New case” on the left.</p>`);
    $('#main').hidden = false; $('#graph').setAttribute('hidden', ''); $('#graph-head').hidden = true; $('#empty').hidden = true; $('#detail').hidden = true; $('#legend').hidden = true;
    setHtml($('#tl-panel'), renderSideTimeline({timeline: []}, () => null));
    return;
  }
  if (!$('#kind').options.length) { $('#kind').innerHTML = Object.entries(S.kinds).map(([k, v]) => `<option value="${k}">${v}</option>`).join(''); kindChanged(); }
  const ids = S.identifiers.map(i => {
    const pic = i.kind === 'picture', state = i.scanned ? 'ok' : pic ? 'ok' : 'off';
    const sub2 = [esc(S.kinds[i.kind].toLowerCase()), pic ? 'compared as a file, in this browser' : i.scanned ? 'checked ' + esc(local(i.scanned)) : 'not checked yet',
      i.source === 'pivot' ? `from a lead, step ${i.hop}` : ''].filter(Boolean).join(' · ');
    return `<li><span class="u-dot ${state}" title="${i.scanned || pic ? 'checked' : 'not checked yet'}"></span><div class="lk-id-t">`
      + (pic ? `<span class="lk-idv"><img class="lk-seedpic" src="/api/lookup/picture/${esc(i.value)}?s=${sub.id}" alt="">${esc(i.detail?.name || i.value.slice(0, 12) + '…')}</span>`
        + (i.detail?.location_meta ? `<em class="lk-warn">This picture carries location metadata. It was not read and is never shown.</em>` : '') : `<span class="lk-idv">${esc(i.value)}</span>`)
      + `<small>${sub2}</small></div>`
      + `<button class="lk-x" data-id="${i.id}" aria-label="Remove ${esc(pic ? 'this picture' : i.value)}" title="${busy ? 'Wait for the scan to finish' : 'Remove'}"${busy ? ' disabled' : ''}></button></li>`;
  }).join('') || `<li class="lk-none"><small>Nothing yet. Add a username, an email address, a full name or a picture file${sub.is_self ? ' of yours' : ''}.</small></li>`;
  setHtml($('#ids'), ids);
  times();
  const consent = sub.consent_ok;
  $('#run-test').disabled = busy; $('#plan').disabled = busy || !S.identifiers.length || !consent; $('#wipe').disabled = busy;
  $('#gate').hidden = consent;
  $('#progress').hidden = !busy;
  if (busy) {
    const other = S.job.subject && S.job.subject !== sub.id ? ` (case “${(S.subjects.find(s => s.id === S.job.subject) || {}).label || '?'}”)` : '';
    $('#bar').style.width = S.job.total ? Math.round(S.job.done / S.job.total * 100) + '%' : '8%';
    $('#step').textContent = S.job.step + (S.job.total ? ` (${S.job.done} of ${S.job.total})` : '') + other;
  }
  const ls = S.last_scan;
  setHtml($('#problems'), (busy ? S.job.problems : ls?.summary.problems || []).map(p => `<li>${esc(p)}</li>`).join(''));
  setHtml($('#followed'), !busy && ls?.summary.followed?.length ? `<p class="u-hint">Followed in the last scan: ${esc(ls.summary.followed.join(', '))}.</p>` : '');
  $('#stored').textContent = `${S.identifiers.length} identifiers, ${S.findings.length} findings (${G.length} after joining the same page found by several tools), ${(S.leads || []).length} leads.`;
  $('#read-pages').disabled = busy || !S.findings.length || !consent;
  if (sheetOpen) renderSheet();
  $('#n-leads').textContent = (S.leads || []).filter(l => l.state === 'new').length;
  $('#n-accounts').textContent = G.filter(g => isAccount(g) && !g.not_me).length;
  $('#exp-json').href = `/api/lookup/subjects/${sub.id}/export.json`; $('#exp-html').href = `/api/lookup/subjects/${sub.id}/case-file`;
  for (const b of document.querySelectorAll('.lk-tabs [data-tab]')) b.setAttribute('aria-pressed', b.dataset.tab === tab);
  renderMain();
  renderDetail(); legend();
  setHtml($('#tl-panel'), renderSideTimeline(S, id => fOf.get(id)));
}

// the case in the top bar: its name and a short consent summary
function context() {
  const sub = S.subject, el = $('#wtb-ctx');
  if (!el) return;
  setHtml(el, !sub ? '<span>No case open</span>' : `<span>Case</span><b>${esc(sub.label)}</b><span class="lk-cons">· ${sub.is_self ? 'self-test' : sub.consent_ok
    ? `${esc(S.how[sub.consent_how])}, ${esc(sub.consent_at)}` : '<em class="lk-bad">no consent record</em>'}</span>`);
}

function renderCases() {
  const sub = S.subject;
  const html = (S.subjects || []).map(s => `<li data-case="${s.id}"${sub && s.id === sub.id ? ' class="sel" aria-selected="true"' : ''}><span class="rn"><b>${esc(s.label)}</b></span>
      <small>consent: ${!s.consent_ok ? '<em class="lk-bad">no record</em>' : s.is_self ? 'self-test' : esc(S.how[s.consent_how])} · ${s.n_identifiers} identifiers, ${s.n_confirmed} confirmed${s.n_leads ? `, ${s.n_leads} leads` : ''}</small></li>`).join('')
    || '<li class="lk-none"><small>No cases yet.</small></li>';
  setHtml($('#cases'), html);
  const info = !sub ? '' : `<p class="lk-consent${sub.consent_ok ? '' : ' bad'}">${sub.is_self ? `<b>Self-test.</b> The owner looks up his own public footprint.`
      : sub.consent_ok ? `<b>Consent:</b> ${esc(S.how[sub.consent_how])} from ${esc(sub.consent_by)} on ${esc(sub.consent_at)}. <b>Scope:</b> ${esc(sub.consent_scope)}`
      : '<b>No complete consent record.</b> Nothing can be checked for this case.'}</p>${sub.note ? `<p class="u-hint lk-tight">${esc(sub.note)}</p>` : ''}
    <div class="u-acts"><button class="u-btn danger sm" id="del-case">${armedCase === sub.id ? 'Click again: delete this case and everything in it' : 'Delete this case'}</button></div>`;
  setHtml($('#case-info'), info);
}

function renderMain() {
  const m = $('#main'), graph = tab === 'graph';
  $('#graph').toggleAttribute('hidden', !graph);   // SVG has no .hidden property, only the attribute
  $('#graph-head').hidden = !graph;
  m.hidden = graph;
  $('#main-panel').classList.toggle('graphing', graph);
  if (graph) { draw(); return; }
  $('#empty').hidden = true;
  findFigures();
  const {Sv, Gv, note} = filtered();
  const html = note + (tab === 'leads' ? renderLeads(Sv) : tab === 'timeline' ? renderTimeline(Sv, tlConfirmed) : tab === 'dossier' ? dossier(Sv, Gv, S.kinds, figures, figNote, picked) : renderList(Sv, Gv, filter, picked));
  const y = m.scrollTop;
  if (m.dataset.html !== html || m.dataset.tab !== tab) { m.innerHTML = html; m.dataset.html = html; m.scrollTop = m.dataset.tab === tab ? y : 0; m.dataset.tab = tab; }
}

// the texts with an age in them; refreshed on their own, since the state is not polled while nothing runs
function times() {
  if (!S?.subject) return;
  const t = S.selftest;
  $('#test').textContent = t ? `${t.trusted} of ${t.total} sites trusted on this computer, ${t.blind} blind (blocked, slow or changed), ${t.false_alarm} false alarm${t.false_alarm === 1 ? '' : 's'}${t.false_alarm ? ' (sites that claim a made-up name exists)' : ''} · tested ${local(t.tested)}. Only trusted sites are asked in a scan.`
    : 'Not tested on this computer yet. The test asks every site about an account known to exist and about a made-up name, and keeps only the sites that get both right. It takes about a minute.';
  const ls = S.last_scan;
  $('#scan-line').textContent = !ls ? 'No scan yet for this case.' : !(ls.summary.checks || []).length && ls.summary.pages_read != null ? `Pages read ${ago(ls.finished)}: ${ls.summary.pages_read} opened, ${ls.summary.pages_dead} dead.`
    : `Last scan ${ago(ls.finished)}: ${ls.summary.findings ?? 0} findings from ${(ls.summary.checks || []).length} checks${ls.summary.pages_read != null ? `, ${ls.summary.pages_read} pages read` : ''}.`;
}
setInterval(times, 30000);

// A full name may belong to a public figure. Their real record (offices, companies, ties) is in the People
// profile, not in username sweeps; offer it at the top of the dossier.
const figures = {}, asked = new Set();
let figNote = '';
function findFigures() {
  if (tab !== 'dossier') return;
  for (const i of S.identifiers.filter(i => i.kind === 'name')) {
    if (asked.has(i.value)) continue;
    asked.add(i.value);
    fetch('/api/people/search?q=' + encodeURIComponent(i.value), {cache: 'no-store'})
      .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Wikidata search failed (' + r.status + ')'); return d; })
      .then(d => { figures[i.value] = (d.results || []).filter(x => x.description).slice(0, 3); figNote = ''; render(); })
      .catch(e => {   // Wikidata often limits requests for a minute: say so and ask again, instead of never showing the record
        figNote = `Public figure record: ${e.message}. Asking again in a minute.`; render();
        setTimeout(() => { asked.delete(i.value); if (S) render(); }, 60000);
      });
  }
  for (const k of Object.keys(figures)) if (!S.identifiers.some(i => i.kind === 'name' && i.value === k)) { delete figures[k]; asked.delete(k); }
}
function setTab(t) { tab = t; store('ww-investigate-tab', t); render(); }

// the scan sheet: every check that would run, what it sends where, and the options; nothing starts before "Start"
function renderSheet() {
  const p = S.plan, el = $('#sheet');
  if (!chosen) chosen = Object.fromEntries(p.checks.map(c => [c.id, true]));
  for (const k of ['read_pages', 'follow_strong', 'history']) if (!(k in chosen)) chosen[k] = true;
  for (const c of p.checks) if (!(c.id in chosen)) chosen[c.id] = true;
  $('#scan-modal').hidden = false;
  const off = c => (c.id === 'wmn' && p.needs_test) || c.needs;
  el.innerHTML = `<div class="lk-form-head"><h2>Choose what runs for “${esc(S.subject.label)}”</h2><button class="u-close" id="cancel-x" aria-label="Cancel"></button></div>` + (p.checks.length ? `<h3 class="ph2">Checks</h3>` + p.checks.map(c => `<label class="lk-pick"><input type="checkbox" data-run="${c.id}" ${chosen[c.id] && !off(c) ? 'checked' : ''}${off(c) ? ' disabled' : ''}>
        <span><strong>${esc(c.name)}</strong> on ${c.count} identifier${c.count > 1 ? 's' : ''}<br>Sends ${esc(c.id === 'wmn' && p.trusted_sites ? 'the username to ' + p.trusted_sites + ' websites that passed the test' : c.sends)}.${c.note ? ' <em>Downloads ' + esc(c.note) + '.</em>' : ''}${c.id === 'wmn' && p.needs_test ? ' <em>Needs "Test the checker" first.</em>' : ''}${c.needs ? ' <em>Needs ' + esc(c.needs) + '.</em>' : ''}</span></label>`).join('')
      + `<h3 class="ph2">Options</h3>` + Object.entries(p.options).filter(([k]) => ['read_pages', 'follow_strong', 'history'].includes(k) || p.checks.some(c => k.startsWith(c.id))).map(([k, v]) => `<label class="lk-pick opt"><input type="checkbox" data-run="${k}" ${chosen[k] ? 'checked' : ''}><span>${esc(v)}</span></label>`).join('')
      + (p.unscanned ? `<label class="lk-pick opt"><input type="checkbox" id="only-new" ${onlyNew ? 'checked' : ''}><span>Only the ${p.unscanned} identifiers not scanned yet</span></label>` : '')
      : '<p class="u-small">Add an identifier first.</p>') +
    `<p class="u-hint">Maigret, Sherlock, Holehe and theHarvester are the standard open-source tools, run unchanged as separate programs. They are downloaded on first use. Picture files are not sent anywhere: they are compared as files, in this browser.</p>
    <div class="u-acts"><button class="u-btn ink" id="go" ${p.checks.length ? '' : 'disabled'}>Start</button><button class="u-btn" id="cancel">Cancel</button></div>`;
}
function closeSheet() { sheetOpen = false; $('#scan-modal').hidden = true; }

// ---- graph: the subject in the middle, identifiers around, findings fanned out behind their identifier ----
// Labels only for the identifiers, confirmed accounts and the dot under the pointer, so a large case stays readable.
function layout(Gv) {
  const ids = S.identifiers.filter(i => i.kind !== 'picture'), center = S.subject.is_self ? 'You' : S.subject.label;
  const nodes = [{id: 'me', x: 0, y: 0, r: 16, label: center, big: true, color: 'var(--u-ink)'}], links = [];
  const n = Math.max(ids.length, 1), R1 = ids.length > 1 ? 150 : 0;
  ids.forEach((it, i) => {
    const a0 = -Math.PI / 2 + i * 2 * Math.PI / n, ix = R1 * Math.cos(a0), iy = R1 * Math.sin(a0);
    const idNode = {id: 'i' + it.id, x: ix, y: iy, r: 11, label: it.value, sub: S.kinds[it.kind], big: true, color: 'var(--u-link)', ident: it};
    if (ids.length > 1) { nodes.push(idNode); links.push(['me', idNode.id]); } else { nodes[0] = {...idNode, id: 'me', r: 16}; }
    const mine = Gv.filter(f => f.identifier === it.id && (showHidden || !f.not_me)).sort((a, b) => (b.confirmed || b.bound) - (a.confirmed || a.bound) || a.kind.localeCompare(b.kind) || b.tools.length - a.tools.length);
    const sector = ids.length > 1 ? Math.min(2 * Math.PI / n, Math.PI) * 0.92 : 2 * Math.PI;
    let k = 0, ring = 0;
    while (k < mine.length) {
      const R = R1 + 150 + ring * 110, room = Math.max(1, Math.floor(sector * R / 22)), take = mine.slice(k, k + room);
      take.forEach((f, j) => {
        const a = a0 + (take.length === 1 ? 0 : (j / (ids.length > 1 ? take.length - 1 : take.length) - (ids.length > 1 ? 0.5 : 0)) * sector);
        nodes.push({id: 'f' + f.id, x: R * Math.cos(a), y: R * Math.sin(a), r: 4 + Math.min(3, f.tools.length) * 1.1, a, anchor: f.confirmed || f.bound,
          label: ACCOUNTISH.includes(f.kind) ? siteOf(f) : f.title, color: kindOf(f.kind)[1], finding: f, dim: !!f.not_me});
        links.push([ids.length > 1 ? idNode.id : 'me', 'f' + f.id]);
      });
      k += room; ring++;
    }
  });
  return {nodes, links};
}
function draw() {
  const {Gv} = filtered(), svg = $('#graph'), {nodes, links} = layout(Gv), by = Object.fromEntries(nodes.map(n => [n.id, n]));
  const w = svg.clientWidth, h = svg.clientHeight, cx = w / 2 + view.x, cy = h / 2 + view.y;
  $('#empty').hidden = Gv.length > 0;
  if (!$('#empty').hidden) $('#empty').textContent = words().length ? `Nothing in this case matches “${query}”.` : S.identifiers.length ? 'Nothing found yet. Run a scan to see what public sources show about these identifiers.' : 'Add identifiers on the left, then scan. What is found will be drawn here, linked to the identifier it belongs to.';
  const html = `<g transform="translate(${cx},${cy}) scale(${view.k})">` +
    links.map(([a, b]) => `<line x1="${by[a].x}" y1="${by[a].y}" x2="${by[b].x}" y2="${by[b].y}"/>`).join('') +
    nodes.map(n => {
      const deg = n.a == null ? 0 : n.a * 180 / Math.PI, flip = Math.cos(n.a ?? 0) < 0, show = n.big || n.anchor || picked === n.finding?.id;
      const text = n.big ? `<text class="big" x="${n.x}" y="${n.y + n.r + 15}" text-anchor="middle">${esc(n.label)}</text>${n.sub ? `<text class="sub" x="${n.x}" y="${n.y + n.r + 29}" text-anchor="middle">${esc(n.sub)}</text>` : ''}`
        : `<text class="${show ? '' : 'lbl'}" transform="translate(${n.x},${n.y}) rotate(${flip ? deg + 180 : deg})" x="${flip ? -11 : 11}" y="4" text-anchor="${flip ? 'end' : 'start'}">${esc(n.label.length > 30 ? n.label.slice(0, 29) + '…' : n.label)}</text>`;
      return `<g class="${n.dim ? 'dim' : ''}"><circle data-node="${n.id}" class="${picked === n.finding?.id ? 'sel' : ''}${n.anchor ? ' anchor' : ''}" cx="${n.x}" cy="${n.y}" r="${n.r}" style="fill:${n.color}"/>${text}</g>`;
    }).join('') + '</g>';
  if (svg.dataset.html !== html) { svg.innerHTML = html; svg.dataset.html = html; }
}
function legend() {
  const hidden = G.filter(f => f.not_me).length, used = [...new Set(G.map(f => f.kind))];
  $('#legend').hidden = !G.length || tab !== 'graph';
  setHtml($('#legend'), used.map(k => `<span><i style="background:${kindOf(k)[1]}"></i>${kindOf(k)[0]}</span>`).join('') + '<span class="lk-soft">ring: confirmed · larger: found by more tools · labels: confirmed, selected or under the pointer</span>' +
    (hidden ? `<button class="u-btn sm" id="toggle-hidden">${showHidden ? 'Hide' : 'Show'} ${hidden} marked not me</button>` : ''));
}

const nice = k => k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const SKIP = ['what', 'image', 'photo', 'bound', 'email_verified_by', 'linked_from', 'via_account'];
function renderDetail() {
  const el = $('#detail'), f = picked != null && G.find(x => x.id === picked);
  el.hidden = !f; document.body.classList.toggle('lk-picked', !!f); if (!f) return;
  const d = f.detail || {}, idents = f.identifiers.map(id => S.identifiers.find(i => i.id === id)).filter(Boolean);
  const rows = Object.entries(d).filter(([k, v]) => v != null && v !== '' && !SKIP.includes(k) && typeof v !== 'object').map(([k, v]) => `<dt>${esc(nice(k))}</dt><dd>${esc(v)}</dd>`).join('');
  const lists = Object.entries(d).filter(([k, v]) => v && typeof v === 'object' && !SKIP.includes(k)).map(([k, v]) => `<p class="u-hint">${esc(nice(k))}: ${(Array.isArray(v) ? v : [v]).map(x => esc(typeof x === 'object' ? Object.values(x).filter(Boolean).join(', ') : x)).join('; ')}</p>`).join('');
  const pic = picOf(f), fp = pic && S.fingerprints?.[pic];
  const hist = f.history ? `<p class="u-hint">Internet Archive: ${f.history.first ? `oldest copy ${esc(f.history.first)}` : 'no copy found'}${f.history.last && f.history.last !== f.history.first ? `, newest ${esc(f.history.last)}` : ''}.
      ${f.history.bio_then ? `Its description then: “${esc(f.history.bio_then)}”${f.page?.description ? `; now: “${esc(f.page.description)}”` : ''}.` : f.history.bio_note ? esc(f.history.bio_note) + '.' : ''}</p>` : '';
  const html = `<div class="lk-dhead"><p class="u-eyebrow">${esc(kindOf(f.kind)[0])}${f.confirmed ? ' · confirmed' : f.bound ? ' · tied to the case' : f.not_me ? ' · not me' : ''}</p><button class="u-close" id="close" aria-label="Close"></button></div>
    ${pic ? `<img class="lk-face" src="${esc(proxied(S, pic))}" alt="Picture shown on that page" loading="lazy">` : ''}
    <h2 class="lk-dtitle">${esc(ACCOUNTISH.includes(f.kind) ? siteOf(f) : f.title)}</h2>
    <p class="u-small">${ACCOUNTISH.includes(f.kind) ? esc(f.title) + '<br>' : ''}Found for ${idents.map(i => esc(S.kinds[i.kind].toLowerCase() + ' ' + (i.kind === 'picture' ? 'file' : i.value))).join(', ') || '?'}</p>
    ${f.evidence.length ? `<div class="lk-evs lk-dev">${chips(f.evidence, 20)}</div>` : ACCOUNTISH.includes(f.kind) ? '<p class="u-hint">No evidence ties this to the subject yet; it was found because an identifier matched.</p>' : ''}
    ${d.what ? `<p class="u-small lk-what">${esc(d.what)}</p>` : ''}
    ${rows ? `<dl class="lk-dl">${rows}</dl>` : ''}${lists}${hist}
    ${fp ? `<p class="u-hint">${fp.hash ? `Picture fingerprint <span class="u-mono">${esc(fp.hash)}</span> (compared as a file, not as a face).` : 'The picture could not be read for comparison.'}${fp.location_meta ? ' This picture carries location metadata; it was not read.' : ''}</p>` : ''}
    ${safeUrl(f.url) ? `<p class="lk-open"><a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">Open the page</a></p>` : ''}
    <p class="u-hint">Found by: ${f.tools.map(esc).join(', ')}. First seen ${local(f.first_seen)}, last confirmed ${ago(f.last_seen)}.</p>
    <div class="u-acts">${f.not_me ? `<button class="u-btn" data-act="undo-notme">This is them after all</button>` : f.confirmed ? `<button class="u-btn" data-act="unconfirm">Unconfirm</button>`
      : `${f.bound ? '' : `<button class="u-btn ok" data-act="confirm">Confirmed: same person</button>`}<button class="u-btn" data-act="notme">Not me</button>`}</div>`;
  if (el.dataset.html === html) return;           // unchanged: keep the card as it is, selection and scroll included
  const fresh = el.dataset.fid !== String(f.id);
  el.innerHTML = html; el.dataset.html = html; el.dataset.fid = f.id;
  if (fresh) $('#right').scrollTop = 0;   // a newly opened card is shown from its top; an updated one stays where it was
}

// ---- actions ----
const act = async (fn) => { $('#err').hidden = true; $('#note').hidden = true; try { await fn(); } catch (e) { $('#err').hidden = false; $('#err').textContent = e.message; } await load(); };
async function markGroup(g, what) {
  const body = {subject: sid(), ids: g.ids};
  if (what === 'confirm') body.confirmed = true; else if (what === 'unconfirm') body.confirmed = false;
  else if (what === 'notme') body.not_me = true; else body.not_me = false;
  await call('/api/lookup/mark', 'POST', body);
  if (what === 'notme' && picked === g.id) picked = null;
}
function onAct(e) {
  const b = e.target.closest('button[data-act]'); if (!b) return false;
  const fidEl = e.target.closest('[data-fid]'), g = G.find(x => x.id === (fidEl ? +fidEl.dataset.fid : picked));
  if (g) act(() => markGroup(g, b.dataset.act));
  return true;
}
function goto(e) {
  const c = e.target.closest('[data-goto]'); if (!c) return false;
  const g = gOf.get(+c.dataset.goto); if (g != null) { picked = g; render(); }
  return true;
}
const pick = fid => { picked = gOf.get(fid) ?? fid; render(); };

function kindChanged() { const k = $('#kind').value, pic = k === 'picture'; $('#value').hidden = pic; $('#file').hidden = !pic; $('#value').placeholder = PLACEHOLDER[k] || 'Add an identifier'; }
$('#add').addEventListener('submit', e => {
  e.preventDefault();
  act(async () => {
    const kind = $('#kind').value;
    if (kind === 'picture') {
      const file = $('#file').files[0];
      if (!file) throw new Error('Choose a picture file first.');
      if (file.size > 5e6) throw new Error('The picture is larger than 5 MB.');
      const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(new Error('The file could not be read.')); r.readAsDataURL(file); });
      const d = await call('/api/lookup/identifiers', 'POST', {subject: sid(), kind, data, name: file.name});
      $('#file').value = ''; fpTried.delete(sid());
      if (d.location_meta) { $('#note').hidden = false; $('#note').textContent = 'This picture carries location metadata. It was not read, is not shown and is never sent anywhere.'; }
      return;
    }
    await call('/api/lookup/identifiers', 'POST', {subject: sid(), kind, value: $('#value').value}); $('#value').value = '';
  });
});
$('#kind').addEventListener('change', kindChanged);
$('#ids').addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b) act(() => call('/api/lookup/identifiers/' + b.dataset.id, 'DELETE')); });
$('#run-test').onclick = () => act(() => call('/api/lookup/run/selftest', 'POST'));
$('#read-pages').onclick = () => act(async () => { const d = await call('/api/lookup/run/read', 'POST', {subject: sid()}); $('#note').hidden = !d.note; $('#note').textContent = d.note || ''; });
$('.lk-tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
$('#main').addEventListener('click', e => {
  if (e.target.closest('[data-clearq]')) { setQuery(''); return; }
  const fig = e.target.closest('[data-qid]'); if (fig) { openProfile(fig.dataset.qid); return; }
  const fb = e.target.closest('[data-filter]'); if (fb) { filter = fb.dataset.filter; render(); return; }
  const tb = e.target.closest('[data-tl]'); if (tb) { tlConfirmed = tb.dataset.tl === 'confirmed'; render(); return; }
  const lb = e.target.closest('button[data-lact]');
  if (lb) { const id = lb.closest('[data-lead]').dataset.lead; act(() => call('/api/lookup/leads/' + id, 'POST', {subject: sid(), action: lb.dataset.lact})); return; }
  if (onAct(e) || goto(e) || e.target.closest('a') || e.target.closest('summary')) return;
  const c = e.target.closest('[data-fid]'); if (c) pick(+c.dataset.fid);
});
$('#tl-panel').addEventListener('click', e => { if (e.target.closest('a')) return; const c = e.target.closest('[data-fid]'); if (c) pick(+c.dataset.fid); });
$('#plan').onclick = () => { sheetOpen = true; renderSheet(); };
$('#sheet').addEventListener('change', e => {
  if (e.target.id === 'only-new') { onlyNew = e.target.checked; return; }
  const k = e.target.dataset.run; if (k) { chosen[k] = e.target.checked; store('ww-lookup-run', chosen); }
});
$('#sheet').addEventListener('click', e => {
  if (e.target.id === 'cancel' || e.target.id === 'cancel-x') closeSheet();
  if (e.target.id === 'go') {
    closeSheet();
    const run = Object.keys(chosen).filter(k => chosen[k] && !S.plan.checks.some(c => c.id === k && ((k === 'wmn' && S.plan.needs_test) || c.needs)));
    act(() => call('/api/lookup/run/scan', 'POST', {subject: sid(), run, only_new: onlyNew && !!S.plan.unscanned}));
  }
});
$('#scan-modal').addEventListener('click', e => { if (e.target.id === 'scan-modal') closeSheet(); });   // a click beside the sheet cancels it
let armed = 0, armedCase = null;
$('#wipe').onclick = () => {   // two clicks within five seconds: the page cannot show a system confirm box everywhere
  if (Date.now() - armed < 5000) { armed = 0; $('#wipe').textContent = 'Delete all cases'; picked = null; act(() => call('/api/lookup/wipe', 'POST')); }
  else { armed = Date.now(); $('#wipe').textContent = 'Click again to delete every case'; setTimeout(() => { if (armed) { armed = 0; $('#wipe').textContent = 'Delete all cases'; } }, 5000); }
};
$('#case-info').addEventListener('click', e => {
  if (e.target.id !== 'del-case') return;
  const id = sid();
  if (armedCase === id) { armedCase = null; picked = null; act(async () => { await call('/api/lookup/subjects/' + id, 'DELETE'); caseId = null; store('ww-investigate-case'); }); }
  else { armedCase = id; renderCases(); setTimeout(() => { if (armedCase === id) { armedCase = null; if (S) renderCases(); } }, 5000); }
});
$('#cases').addEventListener('click', e => {
  const li = e.target.closest('[data-case]'); if (!li) return;
  caseId = li.dataset.case; store('ww-investigate-case', caseId); picked = null; closeSheet(); lastSig = ''; load();
});
// the new-case sheet: a case exists only with its consent record
$('#new-case').onclick = () => {
  const hasSelf = (S?.subjects || []).some(s => s.is_self);
  $('#cf-self').checked = false; $('#cf-self').disabled = hasSelf; $('#cf-self-note').textContent = hasSelf ? 'There is already a self-test case.' : '';
  $('#cf-at').value = new Date().toISOString().slice(0, 10); $('#cf-at').max = $('#cf-at').value;
  $('#case-err').hidden = true; selfToggle(); $('#case-sheet').hidden = false; $('#cf-label').focus();
};
function selfToggle() { const me = $('#cf-self').checked; $('#cf-consent').disabled = me; }
$('#cf-self').addEventListener('change', selfToggle);
$('#cf-cancel').onclick = $('#cf-close').onclick = () => { $('#case-sheet').hidden = true; };
$('#case-form').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    const d = await call('/api/lookup/subjects', 'POST', {label: $('#cf-label').value, self: $('#cf-self').checked, consent_by: $('#cf-by').value, consent_at: $('#cf-at').value,
      consent_how: $('#cf-how').value, consent_scope: $('#cf-scope').value, note: $('#cf-note').value});
    $('#case-sheet').hidden = true; $('#case-form').reset();
    caseId = String(d.id); store('ww-investigate-case', caseId); picked = null; lastSig = ''; load();
  } catch (err) { $('#case-err').hidden = false; $('#case-err').textContent = err.message; }
});
$('#detail').addEventListener('click', e => {
  if (e.target.id === 'close') { picked = null; render(); return; }
  if (goto(e)) return;
  onAct(e);
});
$('#legend').addEventListener('click', e => { if (e.target.id === 'toggle-hidden') { showHidden = !showHidden; render(); } });

// "Find in this case" in the top bar
let qTimer = 0;
function setQuery(q) { query = q; const f = $('#find'); if (f && f.value !== q) f.value = q; if (S?.subject) { renderMain(); } }
$('#find').addEventListener('input', e => { clearTimeout(qTimer); qTimer = setTimeout(() => setQuery(e.target.value.trim()), 120); });
$('#find').addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.value) { e.stopPropagation(); setQuery(''); } });

// fold the side columns away (top bar buttons) and back (the small edge tabs); remembered on this computer
let folds = {l: false, r: false};
try { folds = {...folds, ...JSON.parse(read('ww-investigate-folds', '{}'))}; } catch (e) { /* keep the default */ }
function applyFolds() {
  document.body.classList.toggle('fold-l', folds.l); document.body.classList.toggle('fold-r', folds.r);
  $('#fold-l')?.setAttribute('aria-pressed', folds.l); $('#fold-r')?.setAttribute('aria-pressed', folds.r);
  $('#handle-l').hidden = !folds.l; $('#handle-r').hidden = !folds.r;
  if (S?.subject && tab === 'graph') requestAnimationFrame(draw);   // the graph's middle moved
}
const fold = (side, v) => { folds[side] = v; store('ww-investigate-folds', folds); applyFolds(); };
$('#fold-l')?.addEventListener('click', () => fold('l', !folds.l));
$('#fold-r')?.addEventListener('click', () => fold('r', !folds.r));
$('#handle-l').onclick = () => fold('l', false); $('#handle-r').onclick = () => fold('r', false);
applyFolds();

// pan with drag, zoom with the wheel or a pinch; a dot's hidden label shows under the pointer (CSS only, no redraw)
const svg = $('#graph'); let drag = null;
svg.addEventListener('pointerdown', e => { const n = e.target.dataset?.node; if (n) { picked = n.startsWith('f') ? gOf.get(+n.slice(1)) ?? +n.slice(1) : null; render(); return; } drag = {x: e.clientX - view.x, y: e.clientY - view.y}; svg.setPointerCapture(e.pointerId); });
svg.addEventListener('pointermove', e => { if (drag) { view.x = e.clientX - drag.x; view.y = e.clientY - drag.y; draw(); } });
svg.addEventListener('pointerup', () => { drag = null; });
svg.addEventListener('wheel', e => { e.preventDefault(); view.k = Math.min(4, Math.max(0.2, view.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); draw(); }, {passive: false});
addEventListener('resize', () => S?.subject && tab === 'graph' && draw());
// Escape closes the top-most thing only: a sheet, else the person dossier (profile.js closes it), else Settings
// (suite.js), else the open card
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('#case-sheet').hidden) { $('#case-sheet').hidden = true; return; }
  if (!$('#scan-modal').hidden) { closeSheet(); return; }
  if (document.getElementById('profile') && !document.getElementById('profile').hidden) return;
  if (document.getElementById('settings') && !document.getElementById('settings').hidden) return;
  if (picked != null) { picked = null; render(); }
});

load();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });
addEventListener('focus', () => load());
