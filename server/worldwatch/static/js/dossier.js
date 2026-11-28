// The dossier: everything a scan found, read and arranged into one document.
// Every line says where it came from. Nothing is scored or guessed: a name or picture is listed with the
// pages that show it, a count is a count of findings, and a page that could not be opened says so.
import {esc} from './util.js';
import {chips, proxied, head, PIC_FAIL} from './investigate-views.js';

const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
const siteOf = f => f.site || (f.kind === 'account' ? f.key.split(':')[0] : (f.page?.site || host(f.url || '') || f.title));   // site: named by the server from the address
const yr = s => s ? String(s).slice(0, 10) : '';
const isImg = u => typeof u === 'string' && /^https:\/\//.test(u);
const num = n => Number(n).toLocaleString('en-GB');
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
// Every link and picture here comes from strangers' pages and tools' output: only plain web addresses become
// links (no javascript:, data:, vbscript:...). Anything else is shown as text, or not at all.
export const safeUrl = u => typeof u === 'string' && /^https?:\/\/[^\s]/i.test(u) ? u : null;
const ext = (u, inner, cls = '') => safeUrl(u) ? `<a${cls ? ` class="${cls}"` : ''} href="${esc(u)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner;

// The same value seen on several pages becomes one line, with all the pages that show it.
function tally(items) {
  const m = new Map();
  for (const [value, site, url] of items) {
    if (!value) continue;
    const k = String(value).trim().toLowerCase(); if (!k || k.length > 120) continue;
    const e = m.get(k) || {value: String(value).trim(), seen: []};
    if (!e.seen.some(s => s.site === site)) e.seen.push({site, url});
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.seen.length - a.seen.length);
}
const seenOn = e => e.seen.slice(0, 6).map(s => ext(s.url, esc(s.site))).join(', ') + (e.seen.length > 6 ? ` and ${e.seen.length - 6} more` : '');

// GitHub and others give a website as "example.com": a bare domain name is a web address too
const web = v => typeof v === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(v.trim()) ? 'https://' + v.trim() : v;

// Did an email check run on every email address after it was added, without that service failing? Otherwise
// "0" or "none found" would be a claim nobody checked.
function emailChecked(S, service) {
  const mails = S.identifiers.filter(i => i.kind === 'email'), run = (S.checks_run || {}).services;
  if (!mails.length) return 'no email address';
  if (!run || mails.some(i => i.added > run.started)) return 'not checked';
  return run.problems.some(p => p.startsWith(service + ':')) ? 'failed' : 'ok';
}

// plain words for a kind of finding, counted (the "Checks run" table)
const WORDS = {breach: ['breach', 'breaches'], exposure: ['malware record', 'malware records'], registration: ['registration record', 'registration records'],
  host: ['host name', 'host names'], account: ['account', 'accounts'], profile: ['profile', 'profiles'], key: ['public key', 'public keys'], code: ['code finding', 'code findings'],
  email: ['address found', 'addresses found'], mention: ['web mention', 'web mentions'], registered: ['sign-up hit', 'sign-up hits'], record: ['research record', 'research records'],
  phone: ['number plan', 'number plans'], url: ['web address', 'web addresses'], website: ['website', 'websites'], note: ['note', 'notes']};
const words = (k, n) => plural(n, ...(WORDS[k] || ['finding', 'findings']));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : ''; };

// Breaches by the year the data leaked: one bar per year from the first to the last year in the list, with an empty
// slot for a year with none. A single series, so one colour and no legend; each bar names its count on hover.
function yearChart(breaches) {
  const by = {};
  for (const f of breaches) { const y = /^\d{4}/.exec(String(f.detail?.year || ''))?.[0]; if (y) by[y] = (by[y] || 0) + 1; }
  const ys = Object.keys(by).map(Number);
  if (!ys.length) return '<p class="u-small">XposedOrNot gave no years for these breaches.</p>';
  const lo = Math.min(...ys), hi = Math.max(...ys), max = Math.max(...Object.values(by)), n = hi - lo + 1, every = Math.max(1, Math.ceil(n / 7));
  let bars = '', ticks = '';
  for (let y = lo; y <= hi; y++) {
    const c = by[y] || 0;
    bars += `<div class="lk-col" data-tip="${y}: ${c ? plural(c, 'breach', 'breaches') : 'none'}">${c ? `<i style="height:${Math.max(3, c / max * 100).toFixed(1)}%"></i>` : ''}</div>`;
    ticks += `<span>${(y - lo) % every === 0 || y === hi ? y : ''}</span>`;
  }
  return `<div class="lk-years" role="img" aria-label="Breaches per year, ${lo} to ${hi}, at most ${max} in one year"><div class="lk-cols">${bars}</div><div class="lk-ticks">${ticks}</div></div>`;
}

// What leaked: how many of the breaches hold each kind of data (as XposedOrNot names them), the eight most common.
function leakBars(breaches) {
  const c = {};
  for (const f of breaches) for (const t of new Set(String(f.detail?.leaked || '').split(';').map(s => s.trim()).filter(Boolean))) c[t] = (c[t] || 0) + 1;
  const top = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (!top.length) return '<p class="u-small">XposedOrNot named no kinds of data for these breaches.</p>';
  const max = top[0][1];
  return `<ul class="lk-hbars">` + top.map(([t, n]) => `<li title="${esc(t)}: ${plural(n, 'breach', 'breaches')}"><span>${esc(t)}</span><i><b style="width:${(n / max * 100).toFixed(1)}%"></b></i><em>${num(n)}</em></li>`).join('') + `</ul>`;
}

export function render(S, G, kinds, figures = {}, figNote = '', picked = null) {
  const filtered = !!S.filtered;   // a search narrowed G: a missing item then means "does not match", never "not found"
  // the owner's own case says "you"; anyone else's case talks about "them"
  const self = !!S.subject?.is_self, W = self ? {you: 'you', your: 'your', yourself: 'yourself', who: 'you'} : {you: 'them', your: 'their', yourself: 'themselves', who: 'they'};
  const live = G.filter(f => !f.not_me);
  const pages = live.filter(f => f.url && ['account', 'profile', 'code', 'registered', 'mention'].includes(f.kind));
  const ok = pages.filter(f => f.page?.alive === true), dead = pages.filter(f => f.page?.alive === false),
        unsure = pages.filter(f => f.page && f.page.alive == null), unread = pages.filter(f => !f.page);
  const breaches = live.filter(f => f.kind === 'breach'), exposure = live.filter(f => f.kind === 'exposure');
  const hosts = live.filter(f => f.kind === 'host'), regs = live.filter(f => f.kind === 'registration');
  const codeMail = live.filter(f => f.kind === 'email' || (f.kind === 'code' && !f.url)), keys = live.filter(f => f.kind === 'key');
  const accounts = live.filter(f => ['account', 'profile', 'website'].includes(f.kind) && f.url);
  const shown = [...ok, ...unsure];   // pages that are, or may be, there; dead ones are left out of the picture below
  const has = k => S.identifiers.some(i => i.kind === k);
  const mails = S.identifiers.filter(i => i.kind === 'email').length, domains = S.identifiers.filter(i => i.kind === 'domain');

  // ---- as the internet shows you ----
  const d = f => f.detail || {}, p = f => f.page || {};
  const names = tally(shown.flatMap(f => [[d(f).fullname, siteOf(f), f.url], [d(f).name, siteOf(f), f.url], [p(f).name, siteOf(f), f.url], [p(f).alternate_name, siteOf(f), f.url]]));
  const pics = tally(shown.flatMap(f => [[isImg(d(f).image) && d(f).image, siteOf(f), f.url], [isImg(d(f).photo) && d(f).photo, siteOf(f), f.url], [isImg(p(f).image) && p(f).image, siteOf(f), f.url]].map(x => x[0] ? x : [null])))
    .filter(e => !/logo|favicon|default|placeholder|og-image|social-card|banner|share/i.test(e.value)).slice(0, 24);
  const places = tally(shown.flatMap(f => [[d(f).location, siteOf(f), f.url], [d(f).city, siteOf(f), f.url], [d(f).country, siteOf(f), f.url], [p(f).location, siteOf(f), f.url]]));
  const bios = tally(shown.flatMap(f => [[d(f).bio, siteOf(f), f.url], [d(f).about, siteOf(f), f.url], [f.kind === 'account' && p(f).description, siteOf(f), f.url]])).slice(0, 8);
  const work = tally(shown.flatMap(f => [[d(f).company, siteOf(f), f.url], [p(f).works_for, siteOf(f), f.url]]));
  const sites = tally(shown.flatMap(f => [[web(d(f).website), siteOf(f), f.url], [web(d(f).blog), siteOf(f), f.url], ...[].concat(p(f).same_as || []).map(u => [u, siteOf(f), f.url])])).filter(e => /^https?:/.test(e.value));

  const sec = (title, sub, body, note, cls = '') => body ? `<section class="lk-sec ${cls}"><h3 class="ph2">${title}${sub ? `<span>${sub}</span>` : ''}</h3>${body}${note ? `<p class="u-hint">${note}</p>` : ''}</section>` : '';
  const rows = list => `<ul class="lk-tally">` + list.map(e => `<li><b>${esc(e.value)}</b><span>on ${seenOn(e)}</span></li>`).join('') + `</ul>`;
  const card = f => `<li class="lk-card" data-fid="${f.id}">
      ${isImg(p(f).image || d(f).image) ? `<img class="lk-av" src="${esc(proxied(S, p(f).image || d(f).image))}" alt="" loading="lazy" ${PIC_FAIL}>` : `<span class="lk-av">${esc(siteOf(f).slice(0, 1).toUpperCase())}</span>`}
      <span class="lk-card-t">${ext(f.url, `<b>${esc(siteOf(f))}</b>`)}
        <span>${esc(p(f).title && p(f).title !== siteOf(f) ? p(f).title : f.title)}</span>
        ${p(f).description ? `<small class="lk-clip">${esc(p(f).description.slice(0, 140))}</small>` : ''}
        ${f.evidence?.length ? `<span class="lk-evs">${chips(f.evidence, 3)}</span>` : ''}
        <small>${f.page?.alive === true ? 'opened and read' : f.page ? esc(f.page.why || 'could not be checked') : 'not read yet'}${f.archive?.first ? ` · archived since ${yr(f.archive.first)}` : ''} · found by ${esc(f.tools.join(', '))}</small></span></li>`;

  const ls = S.last_scan, xon = emailChecked(S, 'XposedOrNot'), hr = emailChecked(S, 'Hudson Rock');
  const checked = ls ? new Date(ls.finished * 1000).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : '';
  const infections = exposure.flatMap(f => d(f).infections || []);

  // ---- four fact tiles: counts of what was found, or why there is no count ----
  const theAddr = mails > 1 ? 'the addresses' : 'the address';
  const regYears = regs.map(f => /^\d{4}/.exec(d(f).registered || '')?.[0]).filter(Boolean).sort();
  // why a count is missing: never show 0 for a service that was not asked or did not answer
  const UNSURE = {'no email address': ['no email', () => ': no address in this case'], 'not checked': ['not checked', () => ''], failed: ['failed', s => `: ${s} did not answer`]};
  const tile = (v, label, quiet) => `<div><b${quiet ? ' class="q"' : ''}>${v}</b><span>${label}</span></div>`;
  const tiles = filtered ? `<div class="u-kv k4 lk-tiles">${tile(num(breaches.length), 'breaches match')}${tile(num(infections.length), 'infected computers match')}${tile(num(accounts.length), 'accounts match')}${tile(num(regs.length), 'domain records match')}</div>`
    : `<div class="u-kv k4 lk-tiles">
      ${breaches.length || xon === 'ok' ? tile(num(breaches.length), `breaches name ${theAddr}`) : tile(UNSURE[xon][0], 'breaches' + UNSURE[xon][1]('XposedOrNot'), true)}
      ${infections.length ? tile(num(infections.length), `infected computer${infections.length === 1 ? '' : 's'} had ${mails > 1 ? 'an address' : 'it'} saved`)
        : exposure.length ? tile('yes', 'malware exposure (no details given)') : hr === 'ok' ? tile('0', 'infected computers had it saved') : tile(UNSURE[hr][0], 'infected computers' + UNSURE[hr][1]('Hudson Rock'), true)}
      ${tile(num(accounts.length), `accounts${has('username') ? ` · ${ok.length} live pages read` : ' (no username seed)'}`)}
      ${regYears.length ? tile(regYears[0], domains.length > 1 ? `earliest of ${domains.length} domains registered` : 'domain registered')
        : tile(domains.length ? 'not found' : 'no domain', domains.length ? 'registration record' : 'in this case', true)}
    </div>
    <p class="u-hint lk-tight">${ls ? `Last scan ${esc(checked)}.` : 'No scan yet.'} ${unread.length ? `${unread.length} pages have not been read yet: run a scan with “Open every page found” ticked, or press “Read the pages”.` : ''} Items marked “Not me” are left out.</p>`;

  // ---- a public figure's record, when a full name matches one ----
  const figs = Object.entries(figures).filter(([, l]) => l.length);
  const figHtml = (figNote ? `<p class="u-hint">${esc(figNote)}</p>` : '') + (figs.length ? sec('Public figure record', 'Wikidata', `
      <p class="u-small lk-intro">A full name you entered matches people on Wikidata. For a public figure, the full record (offices held with dates, companies, family and ties, sanctions lists, recent news) is in their profile; the sweeps below only find accounts and web pages.</p>
      <ul class="lk-cards">` + figs.flatMap(([, list]) => list.map(x => `<li class="lk-card lk-fig" data-qid="${esc(x.qid)}"><span class="lk-av">${esc(x.name.slice(0, 1))}</span>
        <span class="lk-card-t"><b>${esc(x.name)}</b><small>${esc(x.description)}</small><span class="lk-link">Open the full profile</span></span></li>`)).join('') + `</ul>`) : '');

  // ---- breaches: by year, what leaked, the largest ones ----
  const bySize = breaches.slice().sort((a, b) => (+d(b).records || 0) - (+d(a).records || 0));
  const brow = f => `<tr data-fid="${f.id}"${f.id === picked ? ' class="sel"' : ''}><td>${ext(f.url, esc(f.title))}</td><td>${esc(String(d(f).year || ''))}</td><td class="r">${d(f).records != null && d(f).records !== '' ? num(+d(f).records) : ''}</td><td class="lk-types">${esc(String(d(f).leaked || '').replace(/;/g, ', '))}</td></tr>`;
  const btable = list => `<table class="u-dt fx lk-btab"><colgroup><col class="c1"><col class="c2"><col class="c3"><col></colgroup><thead><tr><th>Breach</th><th>Year</th><th class="r">Records</th><th>Data types</th></tr></thead><tbody>${list.map(brow).join('')}</tbody></table>`;
  const breachHtml = breaches.length ? `<div class="lk-two">
        ${sec('Breaches by the year the data leaked', 'XposedOrNot', yearChart(breaches))}
        ${sec('What leaked', 'breaches holding each kind of data', leakBars(breaches))}
      </div>
      ${sec('Largest breaches', 'names and data types only; no records are downloaded', btable(bySize.slice(0, 8))
        + (bySize.length > 8 ? `<details class="lk-all"><summary>Show all ${num(bySize.length)} breaches</summary>${btable(bySize.slice(8))}</details>` : ''))}`
    : mails && !filtered ? sec('Breaches', 'XposedOrNot', `<p class="u-small">${xon === 'ok' ? `XposedOrNot lists no breach for ${theAddr}.` : xon === 'failed' ? 'XposedOrNot did not answer in the last scan, so breaches are unknown.' : 'Not checked yet: run a scan with “Breach and profile services”.'}</p>`) : '';

  // ---- three small blocks: info-stealer logs, domain, checks run ----
  const range = (() => {
    const ds = infections.map(i => String(i.date || '').slice(0, 10)).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s)).sort();
    return !ds.length ? '' : ds[0] === ds[ds.length - 1] ? `, compromised on ${day(ds[0])}` : `, compromised between ${day(ds[0])} and ${day(ds[ds.length - 1])}`;
  })();
  const stealer = (!mails || filtered) && !exposure.length ? '' : sec('Info-stealer logs', 'Hudson Rock', infections.length
    ? `<p class="u-small">${plural(infections.length, 'computer', 'computers')} infected by password-stealing malware had ${mails > 1 ? 'an address of this case' : 'this address'} saved${range} (Hudson Rock). Saved logins are not shown.</p>`
      + exposure.filter(f => d(f).what).map(f => `<p class="u-hint">Hudson Rock: “${esc(d(f).what)}”</p>`).join('')
    : exposure.length ? exposure.map(f => `<p class="u-small">${esc(d(f).what || f.title)}</p>`).join('')
    : `<p class="u-small">${hr === 'ok' ? 'Hudson Rock has no record of an infected computer that had this address saved.' : hr === 'failed' ? 'Hudson Rock did not answer in the last scan.' : 'Not checked yet: run a scan with “Breach and profile services”.'}</p>`);
  const domainHtml = (!domains.length || filtered) && !regs.length && !hosts.length ? '' : sec('Domain', 'RDAP and certificate logs',
    (regs.map(f => `<p class="u-small"><b>${esc(f.title.replace('Registration record of ', ''))}</b>: registered ${esc(d(f).registered || '?')}, expires ${esc(d(f).expires || '?')}${d(f).last_changed ? `, last changed ${esc(d(f).last_changed)}` : ''}.${d(f).name_servers ? ` Name servers ${esc(d(f).name_servers)}.` : ''} Contacts shown: ${esc(d(f).listed_contacts || 'none')}.</p>`).join('')
      || '<p class="u-small">No registration record yet: run a scan with “Registry and certificate records”.</p>')
    + (hosts.length ? `<details class="lk-all"><summary>${plural(hosts.length, 'host name', 'host names')} in public certificate logs</summary><p class="lk-hosts">${hosts.slice(0, 120).map(f => esc(f.title)).join(' · ')}${hosts.length > 120 ? ` and ${hosts.length - 120} more (all in the JSON export)` : ''}</p></details>` : ''));

  // Checks run: what answered, per source and kind of identifier, from the stored findings; problems from the last scan
  const kindOfIdent = new Map(S.identifiers.map(i => [i.id, i.kind]));
  const per = new Map();
  for (const f of S.findings) {
    if (f.not_me) continue;
    const key = f.tool + '|' + (kindOfIdent.get(f.identifier) || '') + '|' + f.kind;
    per.set(key, (per.get(key) || 0) + 1);
  }
  const runNames = Object.entries(S.checks_run || {}).sort((a, b) => b[1].started - a[1].started)
    .map(([id]) => (S.plan?.checks || []).find(c => c.id === id)?.name || id);
  const probs = ls?.summary?.problems || [];
  const checksHtml = !per.size && !runNames.length ? '' : sec('Checks run', runNames.length ? esc(runNames.join(', ')) : '',
    `<table class="u-dt lk-checks"><tbody>${[...per.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => { const [tool, ik, fk] = k.split('|');
      return `<tr><td><span class="u-dot ok"></span>${esc(tool)}</td><td>${esc(ik === 'github' ? 'GitHub' : ik)}</td><td class="r">${esc(words(fk, n))}</td></tr>`; }).join('')}
      ${probs.map(t => `<tr class="bad"><td colspan="3"><span class="u-dot fail"></span>${esc(t)}</td></tr>`).join('')}</tbody></table>`,
    probs.length ? 'Red: problems the last scan reported. A source that failed is listed, never skipped silently.' : '');
  const smallRow = [stealer, domainHtml, checksHtml].filter(Boolean);

  const extra = [
    keys.length && sec('Public encryption keys', 'keys.openpgp.org', keys.map(f => `<p class="u-small">${ext(f.url, esc(f.title))}</p>`).join('')),
    codeMail.length && sec('The address in public code', 'GitHub', `<ul class="lk-plain">` + codeMail.map(f => `<li>${ext(f.url, esc(f.title))}</li>`).join('') + `</ul>`),
  ].filter(Boolean);

  return head('Dossier', esc(S.subject?.label || '') + ' · ' + (self ? 'what public sources show' : 'what public sources show about them'), ls ? `<span class="u-src">checked ${esc(checked)}</span>` : '')
    + tiles + figHtml + breachHtml
    + (smallRow.length ? `<div class="lk-three n${smallRow.length}">${smallRow.join('')}</div>` : '')
    + (extra.length ? `<div class="lk-two">${extra.join('')}</div>` : '')
    + ((breaches.length || exposure.length || keys.length || codeMail.length) ? `<p class="u-hint">Breaches from XposedOrNot, malware records from Hudson Rock, keys from keys.openpgp.org, code from GitHub. No leaked passwords or files are downloaded, only what kind of data leaked.</p>` : '')
    + sec('As the internet shows ' + W.you, '', [
      names.length && `<h4>Names shown</h4>` + rows(names.slice(0, 10)),
      pics.length && `<h4>Pictures shown</h4><div class="lk-pics">` + pics.map(e => `<a href="${esc(safeUrl(e.seen[0].url) || '#')}" target="_blank" rel="noopener noreferrer" title="On ${esc(e.seen.map(s => s.site).join(', '))}"><img src="${esc(proxied(S, e.value))}" alt="" loading="lazy" onerror="this.parentElement.remove()"><span>${esc(e.seen[0].site)}</span></a>`).join('') + `</div>`,
      places.length && `<h4>Places given</h4>` + rows(places.slice(0, 8)),
      work.length && `<h4>Work given</h4>` + rows(work.slice(0, 6)),
      bios.length && `<h4>How ${W.who} describe ${W.yourself}</h4>` + rows(bios),
      sites.length && `<h4>Links to ${W.your} other pages</h4>` + rows(sites.slice(0, 12)),
    ].filter(Boolean).join('') || null, `Read from the pages themselves: what each one shows to any visitor. A name or picture on many pages is more likely ${self ? 'yours' : 'theirs'}; a stranger with the same username shows up here too until it is marked “Not me”.`)
    + sec('Accounts and pages', `${ok.length} live${unsure.length + unread.length ? `, ${unsure.length + unread.length} unchecked` : ''}${dead.length ? `, ${dead.length} dead links left out` : ''}`,
      ok.length + unsure.length + unread.length ? `<ul class="lk-cards">` + [...ok, ...unsure, ...unread].map(card).join('') + `</ul>` : null,
      'A page counts as live only when it opened and showed the account. Some sites refuse automated visits; those are listed as unchecked, not as proof either way.')
    + (dead.length ? `<details class="lk-all lk-dead"><summary>${dead.length} dead links left out</summary><ul class="lk-plain">` + dead.map(f => `<li>${esc(siteOf(f))}: ${esc(f.page.why)}</li>`).join('') + `</ul></details>` : '')
    + (!G.length ? `<p class="lk-empty">${filtered ? 'Nothing in the dossier matches the search.' : S.identifiers.length ? 'Nothing found yet. Run a scan to see what public sources show about these identifiers.' : 'Add identifiers on the left, then scan.'}</p>` : '');
}
