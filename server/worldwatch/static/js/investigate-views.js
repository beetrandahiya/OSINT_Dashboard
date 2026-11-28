// The Investigate page's main views: accounts grouped by the evidence that ties them to the subject, the leads
// queue, and the timeline. Nothing here is scored: an account is grouped by the kind of reason a source states,
// and every reason is listed as written. Only http(s) addresses become links.
import {esc} from './util.js';
import {safeUrl} from './dossier.js';

const ext = (u, inner, cls = '') => safeUrl(u) ? `<a${cls ? ` class="${cls}"` : ''} href="${esc(u)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner;
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u || ''; } };
export const siteOf = f => f.site || (f.kind === 'account' ? f.key.split(':')[0] : (f.page?.site || host(f.url || '') || f.title));
export const proxied = (S, u) => typeof u === 'string' && /^https?:\/\//.test(u) ? `/api/lookup/img?s=${S.subject.id}&u=${encodeURIComponent(u)}` : null;
export const picOf = f => [f.page?.image, f.detail?.image, f.detail?.photo].find(u => typeof u === 'string' && /^https?:\/\//.test(u) && !/logo|favicon|placeholder|banner/i.test(u));
// a picture that fails to load becomes the plain letter tile, so a dead avatar never shows a broken image
export const PIC_FAIL = `onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'lk-av',textContent:'·'}))"`;

const STRONG = new Set(['confirmed', 'bound', 'reciprocal', 'rel_me', 'keybase_proof', 'same_gravatar', 'same_email']);
export const strongChip = c => STRONG.has(c.code) || (c.code === 'same_picture' && c.distance === 0);
export function chips(list, max = 6) {
  return list.slice(0, max).map(c => `<span class="lk-ev${strongChip(c) ? ' strong' : ''}"${c.fid ? ` data-goto="${c.fid}"` : ''} title="${esc(c.text)}">${esc(c.text)}</span>`).join('')
    + (list.length > max ? `<span class="lk-ev more">and ${list.length - max} more</span>` : '');
}

// one panel header for every view: title, a line of context, and controls on the right
export const head = (title, sub, right = '') => `<header class="ph lk-vhead"><h2>${title}</h2>${sub ? `<span>${sub}</span>` : ''}${right ? `<div class="lk-vright">${right}</div>` : ''}</header>`;
export const seg = (attr, opts) => `<div class="u-seg" role="group">` + opts.map(([k, t, on, n]) =>
  `<button data-${attr}="${k}" aria-pressed="${on}">${t}${n != null ? ` <small>${n}</small>` : ''}</button>`).join('') + `</div>`;

// which evidence group an account belongs to (the headings say what each group means)
export function band(g) {
  if (g.not_me) return 'notme';
  if (g.confirmed || g.bound) return 'confirmed';
  if (g.evidence.some(strongChip)) return 'strong';
  if (g.evidence.length) return 'some';
  return 'none';
}
const BANDS = [
  ['confirmed', 'Confirmed', 'You confirmed these, or they are an identifier of this case itself (the GitHub account entered, the Gravatar of an address entered, an account that signed a proof for one).'],
  ['strong', 'Tied by a stated reason', 'Not confirmed yet, but a source states a reason that ties each one to a confirmed account: links both ways, a signed proof, the same address, an identical picture file.'],
  ['some', 'Some evidence', 'One-way links, the same display name or website, a similar picture, or found by several tools. Namesakes can share all of these.'],
  ['none', 'No evidence yet', 'Found only because the username matched. Each may well belong to someone else.'],
  ['notme', 'Marked “not me”', 'Left out of everything else.'],
];
export const isAccount = g => ['account', 'profile', 'website'].includes(g.kind) && !!g.url;

export function renderList(S, G, filter, picked) {
  const accounts = G.filter(isAccount);
  const others = G.filter(g => !accounts.includes(g) && !g.not_me && g.kind !== 'note');
  const want = b => filter === 'all' ? b !== 'notme' : filter === 'confirmed' ? b === 'confirmed' : filter === 'unconfirmed' ? ['strong', 'some', 'none'].includes(b) : b === 'notme';
  const n = b => accounts.filter(g => band(g) === b).length;
  const filt = seg('filter', [['all', 'All', filter === 'all', accounts.length - n('notme')], ['confirmed', 'Confirmed', filter === 'confirmed', n('confirmed')],
    ['unconfirmed', 'Unconfirmed', filter === 'unconfirmed', n('strong') + n('some') + n('none')], ['notme', 'Not me', filter === 'notme', n('notme')]]);
  const row = g => {
    const pic = picOf(g), p = g.page || {};
    const status = p.alive === true ? 'opened and read' : p.alive === false ? 'dead: ' + (p.why || '') : g.page ? (p.why || 'could not be checked') : 'not read yet';
    return `<li class="lk-acc${picked === g.id ? ' sel' : ''}" data-fid="${g.id}">
      ${pic ? `<img class="lk-av" src="${esc(proxied(S, pic))}" alt="" loading="lazy" ${PIC_FAIL}>` : `<span class="lk-av">${esc(siteOf(g).slice(0, 1).toUpperCase())}</span>`}
      <div class="lk-acc-t"><div class="lk-acc-h">${ext(g.url, `<b>${esc(siteOf(g))}</b>`)}<span>${esc(p.title && p.title !== siteOf(g) ? p.title : g.title)}</span></div>
        ${p.description || g.detail?.bio ? `<span class="lk-clip">${esc(String(p.description || g.detail.bio).slice(0, 160))}</span>` : ''}
        ${g.evidence.length ? `<div class="lk-evs">${chips(g.evidence, 4)}</div>` : ''}
        <small>${esc(status)}${g.archive?.first || g.history?.first ? ` · archived since ${esc((g.history?.first || g.archive.first).slice(0, 10))}` : ''} · found by ${esc(g.tools.join(', '))}</small></div>
      <div class="lk-acc-b">${g.not_me ? `<button class="u-btn sm" data-act="undo-notme">Undo</button>` : g.confirmed ? `<button class="u-btn sm" data-act="unconfirm">Unconfirm</button>`
        : `${g.bound ? '' : `<button class="u-btn sm ok" data-act="confirm">Confirm</button>`}<button class="u-btn sm" data-act="notme">Not me</button>`}</div></li>`;
  };
  const groups = BANDS.filter(([b]) => want(b)).map(([b, title, note]) => {
    const list = accounts.filter(g => band(g) === b);
    return list.length ? `<section class="lk-sec"><h3 class="ph2">${title}<span>${list.length}</span></h3><p class="u-hint lk-note">${esc(note)}</p><ul class="lk-accs">${list.map(row).join('')}</ul></section>` : '';
  }).join('');
  const OK = {breach: 'Breaches (names and kinds of data only)', exposure: 'Malware exposure', key: 'Public keys', code: 'Address in public code', email: 'Email addresses found',
    host: 'Host names', registration: 'Domain records', record: 'Research records (name search; namesakes are common)', mention: 'Web pages from searches', registered: 'Registered with the address',
    phone: 'Phone number plan', url: 'Web addresses'};
  const byKind = {};
  for (const g of others) (byKind[g.kind] = byKind[g.kind] || []).push(g);
  const other = filter === 'all' && others.length ? `<section class="lk-sec"><h3 class="ph2">Other findings<span>${others.length}</span></h3>` + Object.entries(byKind).map(([k, list]) =>
    `<details class="lk-other"${list.length <= 6 ? ' open' : ''}><summary>${esc(OK[k] || k)} <small>${list.length}</small></summary><ul class="u-rows lk-olist">` + list.slice(0, 200).map(g =>
      `<li data-fid="${g.id}"${picked === g.id ? ' class="sel"' : ''}><span class="rn"><b>${esc(g.title)}</b></span><small>${esc(g.tools.join(', '))}</small>${g.evidence.length ? `<div class="lk-evs">${chips(g.evidence, 3)}</div>` : ''}</li>`).join('')
      + (list.length > 200 ? `<li class="lk-more-row"><small>and ${list.length - 200} more (all in the JSON export)</small></li>` : '') + `</ul></details>`).join('') + `</section>` : '';
  const empty = !accounts.length && !others.length ? `<p class="lk-empty">${S.filtered ? 'Nothing in this case matches the search.' : S.identifiers.length ? 'Nothing found yet. Run a scan to see what public sources show about these identifiers.'
    : 'Add identifiers on the left (a username, an email address, a full name, a picture file...), then scan.'}</p>` : '';
  return head('Accounts', esc(S.subject.label) + ' · grouped by the evidence that ties them to the case', filt) + empty
    + (groups || (accounts.length && !empty ? '<p class="lk-empty">Nothing in this filter.</p>' : '')) + other;
}

const KIND_WORD = {username: 'Username', email: 'Email address', name: 'Full name', domain: 'Domain', github: 'GitHub account'};
export function renderLeads(S) {
  const L = S.leads || [], fresh = L.filter(l => l.state === 'new');
  const strong = fresh.filter(l => l.strength === 'strong'), weak = fresh.filter(l => l.strength === 'weak'), done = L.filter(l => l.state !== 'new');
  const card = l => `<li class="lk-lead" data-lead="${l.id}">
      <div class="lk-lead-h"><span class="lk-tag ${l.strength}">${l.strength}</span><b>${esc(KIND_WORD[l.kind] || l.kind)}: ${esc(l.value)}</b><small>step ${l.hop} from what was entered</small></div>
      <ul class="lk-lead-ev">${l.evidence.map(e => `<li${e.strong ? ' class="strong"' : ''}>${ext(e.url, esc(e.text))}</li>`).join('')}</ul>
      <div class="lk-lead-b">${l.state === 'new' ? `<button class="u-btn sm ok" data-lact="approve">${l.strength === 'strong' ? 'Add now' : 'Approve'}</button><button class="u-btn sm" data-lact="reject">Reject</button>`
        : l.state === 'rejected' ? `<small>Rejected: never proposed again.</small><button class="u-btn sm" data-lact="undo">Undo</button>`
        : `<small>${l.state === 'followed' ? 'Followed automatically' : 'Approved'}: now an identifier of this case.</small>`}</div></li>`;
  const sec = (title, note, list) => list.length ? `<section class="lk-sec"><h3 class="ph2">${title}<span>${list.length}</span></h3><p class="u-hint lk-note">${note}</p><ul class="lk-leads">${list.map(card).join('')}</ul></section>` : '';
  return head('Leads', 'what else may belong to ' + esc(S.subject.label))
    + `<p class="u-small lk-intro">Leads come only from confirmed accounts and from searches, never from unconfirmed pages. Strong leads are followed at the next scan (at most 2 steps from what you entered); weak ones wait for you. Rejected leads are remembered and never proposed again.${S.plan?.unscanned ? ` <b>${S.plan.unscanned} identifiers are not scanned yet</b>: use “Scan” on the left with “Only identifiers not scanned yet”.` : ''}</p>`
    + (L.length ? '' : S.filtered ? '<p class="lk-empty">No lead matches the search.</p>' : `<p class="lk-empty">No leads yet. They appear after a scan, and when you confirm an account whose page links elsewhere.</p>`)
    + sec('Strong, waiting', 'Each has a stated reason that ties it to an identifier or a confirmed account of this case. Followed automatically at the next scan; reject any you do not want followed.', strong)
    + sec('Weak, waiting for you', 'Display names, one-way links, similar usernames and search results. Namesakes are common: approve only what you can tell is the same person.', weak)
    + (done.length ? `<details class="lk-sec lk-done"><summary class="ph2">Decided<span>${done.length}</span></summary><ul class="lk-leads">${done.map(card).join('')}</ul></details>` : '');
}

export function renderTimeline(S, onlyConfirmed) {
  const ev = (S.timeline || []).filter(e => !onlyConfirmed || e.confirmed);
  return head('Timeline', 'dated facts only', seg('tl', [['all', 'Everything', !onlyConfirmed], ['confirmed', 'Confirmed accounts only', onlyConfirmed]]))
    + `<p class="u-small lk-intro">Only facts that carry a date: account creation dates the sites publish, the Internet Archive's oldest and newest copies, breach years, domain registrations. Nothing is estimated.</p>`
    + (ev.length ? `<ol class="lk-tline">` + ev.map(e => `<li data-fid="${e.fid}"${e.confirmed ? '' : ' class="unconf"'}><span class="lk-t">${esc(e.t)}</span><span>${esc(e.what)}${e.confirmed ? '' : ' <small>(not confirmed)</small>'} <small>· ${ext(e.url, esc(e.src))}</small></span></li>`).join('') + `</ol>`
      : `<p class="lk-empty">${S.filtered ? 'No dated fact matches the search.' : 'No dated facts yet.'}</p>`);
}

// The right-hand column: the same dated facts, compact. Breaches of one year become one entry (216 breaches would
// otherwise be 216 lines), each naming the breaches; the last scan is the newest fact. Faded: accounts nobody has
// confirmed yet, which may belong to someone else. Facts about an entered address or domain itself are not faded.
const IDENTITY = new Set(['account', 'profile', 'website', 'mention', 'record', 'url']);
export function renderSideTimeline(S, findingOf) {
  const out = [];
  for (const e of S.timeline || []) {
    const f = findingOf(e.fid) || {}, k = f.kind, last = out[out.length - 1];
    if (k === 'breach' && last?.breach && last.t === e.t.slice(0, 4)) { last.names.push(f.title); continue; }
    if (k === 'breach') { out.push({t: e.t.slice(0, 4), breach: true, names: [f.title], src: e.src}); continue; }
    if (last && !last.breach && last.t === e.t && last.what === e.what && last.src === e.src) { last.n = (last.n || 1) + 1; continue; }
    out.push({...e, faded: IDENTITY.has(k) && !e.confirmed});
  }
  const ls = S.last_scan;
  const items = out.map(e => {
    if (e.breach) {
      const shown = e.names.slice(0, 3).map(esc).join(', ') + (e.names.length > 3 ? ` and ${e.names.length - 3} more` : '');
      return `<li><span class="lk-t">${esc(e.t)}</span><span class="lk-w">${e.names.length === 1 ? `${shown} breach lists the address` : `${e.names.length} breaches list the address: ${shown}`}</span><small>${esc(e.src)}</small></li>`;
    }
    return `<li data-fid="${e.fid}"${e.faded ? ' class="faded"' : ''}><span class="lk-t">${esc(e.t)}</span><span class="lk-w">${esc(e.what)}${e.n ? ` · ${e.n} entries` : ''}</span><small>${ext(e.url, esc(e.src))}</small></li>`;
  });
  if (ls) {
    const d = new Date(ls.finished * 1000), pad = n => String(n).padStart(2, '0');
    items.push(`<li class="now"><span class="lk-t">${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}</span><span class="lk-w">Last scan by World Watch, ${pad(d.getHours())}:${pad(d.getMinutes())}</span><small>this case</small></li>`);
  }
  return head('Timeline', 'dated facts only')
    + (items.length ? `<ol class="lk-side-tl">${items.join('')}</ol>` : `<p class="u-small">No dated facts yet. They come from scans: breach years, account creation dates, archived copies, domain registrations.</p>`)
    + `<p class="u-hint">Dates come from the sources. Undated findings are left out.${out.some(e => e.faded) ? ' Faded: accounts not confirmed yet, which may belong to someone else.' : ''}</p>`;
}
