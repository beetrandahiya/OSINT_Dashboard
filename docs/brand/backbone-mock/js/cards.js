// One card per kind of thing, built from the capture's own fields. Every card has the same anatomy: eyebrow (what it
// is, whose data, how fresh), title, one plain line, three key numbers, one row of actions, facts, and a source line.
import {S, esc, ago, hhmm, dayStr, num, hav, palP, feedLine, STATE_WORD} from './util.js';
import {glyphSvg, glyphName} from './glyph.js';
import {C, buildNet, msOf, cablePoints, KMMS} from './cable.js';

const NACP = {11: 'under 3 m', 10: 'under 10 m', 9: 'under 30 m', 8: 'under 93 m', 7: 'under 185 m', 6: 'under 556 m', 5: 'under 926 m', 4: 'under 1.9 km', 3: 'under 3.7 km'};
const alt = a => a.alt == null ? 'not reported' : typeof a.alt === 'string' ? a.alt : a.alt >= 18000 ? 'FL' + Math.round(a.alt / 100) : num(a.alt) + ' ft';
const tile = (b, s) => `<div class="tile"><b class="tn">${b}</b><span>${s}</span></div>`;
const tiles = (...t) => `<div class="tiles">${t.join('')}</div>`;
const facts = rows => `<dl class="facts">${rows.filter(r => r && r[1] != null && r[1] !== '').map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
const act = (label, what, pri) => `<button class="act${pri ? ' pri' : ''}" data-act="${what}">${label}</button>`;
const acts = (...a) => `<div class="acts">${a.join('')}</div>`;
const src = s => `<div class="src">${s}</div>`;
const link = (u, t) => u && /^https?:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t);
function head(it, eyebrow, title, lede) {
  return `<div class="eyebrow"><span class="dot"></span>${eyebrow}</div>
  <div class="card-h">${glyphSvg(it.g, palP(it.k), 26)}<h2>${esc(title)}</h2><button class="x" data-act="close" aria-label="Close">✕</button></div>
  ${lede ? `<div class="lede">${lede}</div>` : ''}`;
}
const SW = {live: 'live', danger: 'alert', ok: 'ended or restored', late: 'late or a notice', dead: 'feed dead'};
function stateLine(it) {
  const r = it.raw;
  if (it.kind === 'aircraft') return it.state === 'danger' ? 'emergency squawk ' + esc(r.sq) : r.seen > 60 ? `last report ${num(r.seen)} s before the capture` : 'reporting';
  if (it.kind === 'ship') return it.sanc ? 'on a sanctions list' : it.state === 'late' ? 'not heard for ' + ago(r.t).replace(' ago', '') : 'reporting';
  if (it.kind === 'sat') return it.state === 'late' ? 'orbit data over 3 days old' : 'position computed';
  return SW[it.state];
}
const fmtT = t => t ? `${dayStr(t)} ${hhmm(t)} UTC` : '';

// ---------- light sources: the points a card is lit from (lon, lat, km) ----------
export function lightOf(it) {
  if (it.area && it.ring?.length) return it.ring.filter((_, i) => i % Math.max(1, Math.ceil(it.ring.length / 120)) === 0).map(p => [p[0], p[1], 0]);
  switch (it.kind) {
    case 'aircraft': case 'ship': { const p = [[it.lon, it.lat, 0]]; const w = (it.trail || []).slice(-40); for (const q of w) p.push([q[0], q[1], 0]); return p; }
    case 'sat': return [[it.lon, it.lat, it.km]];
    case 'cable': return cablePoints(it.ci);
    case 'area': return it.ring.filter((_, i) => i % Math.max(1, Math.ceil(it.ring.length / 120)) === 0).map(p => [p[0], p[1], 0]);
    default: return [[it.lon, it.lat, 0]];
  }
}

// ---------- per kind ----------
function aircraft(it) {
  const a = it.raw, vip = a.vip, mil = a.mil;
  const name = a.f || a.r || a.h.toUpperCase();
  const tr = a.tr || [], span = tr.length > 1 ? (tr[tr.length - 1][0] - tr[0][0]) / 60 : 0;
  const what = vip ? `${esc(vip.type || glyphName(it.g))} · ${esc(vip.operator || '')}` : `${esc(glyphName(it.g))}${a.ty ? ' · type code ' + esc(a.ty) : ''}`;
  return head(it, `${vip ? 'Government jet' : mil ? 'Military aircraft' : 'Aircraft'} · ${stateLine(it)}`, name, what)
    + tiles(tile(alt(a), 'altitude, reported'), tile(a.gs != null ? num(a.gs) + ' kt' : '–', 'ground speed'), tile(a.trk != null ? Math.round(a.trk) + '°' : '–', 'track'))
    + acts(act('Follow it', 'app', true), act('Who owns it', 'app'), act('Flown path from OpenSky', 'app'))
    + `<div class="photo">The photo loads in the app from planespotters.net, credited to its photographer. It is not copied into this mock-up.</div>`
    + facts([
      ['Address', `<span class="tn">${esc(a.h)}</span>`], ['Registration', esc(a.r || vip?.reg || '')], ['Callsign', esc(a.f)],
      vip ? ['Listed as', esc((vip.tags || []).join(', ')) + ` <span style="color:var(--ink3)">(plane-alert-db, ${esc(vip.category)})</span>`] : null,
      ['Squawk', esc(a.sq || '')], ['Position accuracy', a.nacp != null ? (NACP[a.nacp] || 'NACp ' + a.nacp) + ', as the aircraft reports it' : null],
      ['Last report', a.seen != null ? `${num(a.seen, 1)} s before the capture` : null],
      ['Path drawn', tr.length > 1 ? `${tr.length} positions this server received over ${num(span)} min, thin at the oldest, full width at the newest` : 'no positions kept yet'],
    ])
    + src(`${mil ? feedLine('aircraft_military') : feedLine('aircraft_view')}. Positions as broadcast (ADS-B), drawn where they were reported: nothing is moved forward in this frozen copy.`);
}
function ship(it) {
  const s = it.raw, tr = it.trail || [], span = tr.length > 1 ? (tr[tr.length - 1][2] - tr[0][2]) / 60 : 0;
  const lists = it.sanc?.lists || [];
  return head(it, `${it.sanc ? 'Sanctioned ship' : 'Ship'} · ${stateLine(it)}`, s.n || 'MMSI ' + s.m, `${esc(s.k || 'kind not broadcast')}${s.dest ? ' · bound for ' + esc(s.dest) : ''}`)
    + tiles(tile(s.sp != null ? num(s.sp, 1) + ' kn' : '–', 'speed'), tile(s.co != null ? Math.round(s.co) + '°' : '–', 'course'), tile(s.dr != null ? num(s.dr, 1) + ' m' : '–', 'draught, stated'))
    + acts(act('Follow it', 'app', true), act('Who owns it', 'app'), act('VesselFinder photo', 'app'))
    + (it.sanc ? `<div class="note">Listed${it.sanc.listed_as && it.sanc.listed_as !== s.n ? ` as <b>${esc(it.sanc.listed_as)}</b> (ships get renamed; matched by IMO number)` : ''} on ${lists.length} list${lists.length === 1 ? '' : 's'}: ${lists.slice(0, 4).map(l => esc(l.title)).join('; ')}${lists.length > 4 ? '…' : ''}</div>` : '')
    + facts([['MMSI', `<span class="tn">${s.m}</span>`], ['IMO', s.imo ? `<span class="tn">${s.imo}</span>` : 'not broadcast'], ['Call sign', esc(s.cs)], ['Heading', s.hd != null && s.hd !== 511 ? s.hd + '°' : 'not broadcast'],
      ['Last report', ago(s.t)], ['Path drawn', tr.length > 1 ? `${tr.length} positions recorded every minute while this capture was made (${num(span)} min)` : 'one position only (it did not move while recorded)']])
    + src(`${feedLine('ships')}. Finland's open AIS feed covers the northern Baltic; ships elsewhere need the aisstream.io key.${it.sanc ? ' Sanctions: OpenSanctions.' : ''}`);
}
function sat(it) {
  const o = it.raw, per = 1440 / o.MEAN_MOTION, age = (S.t - Date.parse(o.EPOCH + 'Z') / 1000) / 3600;
  const man = (S.snap.sats.manoeuvres || []).filter(m => m.norad === o.NORAD_CAT_ID);
  return head(it, `Satellite · ${it.cls} · ${stateLine(it)}`, o.OBJECT_NAME, `${it.spy ? 'Military reconnaissance or early warning (UCS / amateur list)' : esc(it.fam || '')}${o.OWNER ? ' · owner ' + esc(o.OWNER) : ''}`)
    + tiles(tile(num(it.km) + ' km', 'height now, computed'), tile(per < 200 ? num(per) + ' min' : num(per / 60, 1) + ' h', 'one orbit'), tile(num(o.INCLINATION, 1) + '°', 'inclination'))
    + acts(act('Look down from it', 'app', true), act('Spy passes here', 'app'))
    + (man.length ? `<div class="note">Orbit change seen: ${man.map(m => `${esc(m.kinds.join(', '))} over ${num(m.days, 1)} days`).join('; ')} (from our 45-day history of its orbits).</div>` : '')
    + facts([['NORAD number', `<span class="tn">${o.NORAD_CAT_ID}</span>`], ['Launch id', esc(o.OBJECT_ID)], ['Orbit data', `${num(age, 1)} h old at the capture`], ['Eccentricity', num(o.ECCENTRICITY, 4)],
      ['Path drawn', 'half an orbit back (thin to full width) and half ahead (dashed), computed from these elements']])
    + src(`${feedLine(it.spy ? 'recon_sats' : 'satellites')}. Positions are computed with SGP4 from published orbital elements, not observed.`);
}
function quake(it) {
  const q = it.raw;
  return head(it, `Earthquake · ${stateLine(it)}`, `M${num(q.mag, 1)} · ${q.place}`, `${esc(q.type)} · ${fmtT(q.time)}`)
    + tiles(tile('M' + num(q.mag, 1), 'magnitude'), tile(num(q.depth_km) + ' km', 'depth'), tile(ago(q.time), 'before the capture'))
    + acts(act('USGS page', 'url:' + q.url, true), act('Spy passes here', 'app'))
    + src(`${feedLine('quakes')}. USGS updates its list every minute; magnitudes can still be revised.`);
}
const CAT = {clash: 'Armed clash', attack: 'Attack', protest: 'Protest', riot: 'Riot', 'mass violence': 'Mass violence'};
function unrest(it) {
  const u = it.raw, arts = (u.articles || []).slice().sort((a, b) => (b.time || 0) - (a.time || 0));
  const heads = arts.filter(a => a.title).slice(0, 6);
  return head(it, `${CAT[u.cat] || u.cat} · GDELT · ${stateLine(it)}`, u.place.split(',')[0], `${esc(u.action)} · ${esc((u.actors || []).slice(0, 4).join(', '))}`)
    + tiles(tile(num(u.outlets), 'outlets reported it'), tile(num(u.events), 'coded events'), tile(ago(u.last), 'newest report'))
    + acts(act('Country dossier', 'app', true), act('Spy passes', 'app'), act('Photographed from orbit', 'app'))
    + (heads.length ? `<div class="sec">What the reports said</div><ul class="heads">${heads.map(a => `<li>${link(a.url, a.title)}<span>${esc(a.outlet)} · ${ago(a.time)}</span></li>`).join('')}</ul>` : '')
    + (arts.length > heads.length ? `<div class="src">${arts.length - heads.length} more reports without a headline in our window.</div>` : '')
    + src(`${feedLine('unrest')}. Machine-coded from news reports by GDELT, not verified. Groups with one outlet are hidden.`);
}
function news(it) {
  const n = it.raw;
  return head(it, `News place · GDELT · last 6 h`, n.p.split(',')[0], esc(n.p))
    + tiles(tile(num(n.o), 'outlets'), tile(ago(n.last), 'newest'), tile(num(n.a.length), 'headlines here'))
    + `<div class="sec">Headlines</div><ul class="heads">${n.a.filter(a => a[0]).map(a => `<li>${esc(a[0])}<span>${esc(a[1] || '')}</span></li>`).join('')}</ul>`
    + src(`${feedLine('news')}. Places are extracted from the article text by GDELT's software.`);
}
function spike(it) {
  const s = it.raw;
  return head(it, `Breaking · ${stateLine(it)}`, s.place.split(',')[0], `About ${esc((s.story_words || []).join(' '))}: ${s.story_headlines} headlines from ${s.story_outlets} outlets share these words`)
    + tiles(tile(num(s.headlines), 'headlines, last hour'), tile(num(s.outlets), 'outlets'), tile('×' + num(s.times, 1), 'its usual hourly rate'))
    + `<div class="sec">Headlines</div><ul class="heads">${(s.articles || []).slice(0, 6).map(a => `<li>${link(a.url, a.title)}<span>${esc(a.outlet)}</span></li>`).join('')}</ul>`
    + src(`${feedLine('news')}. Rule: 8+ different headlines from 8+ outlets, 3× the place's own rate, and a shared story.`);
}
function outage(it) {
  const o = it.raw, end = o.start + o.duration_s, on = it.state === 'danger';
  return head(it, `Internet outage · IODA · ${on ? 'ongoing' : 'ended'}`, o.where, `Signal: ${esc(o.signal)}`)
    + tiles(tile(fmtDur(o.duration_s), on ? 'so far' : 'long'), tile(dayStr(o.start), 'started'), tile(on ? 'ongoing' : ago(end), on ? 'at the capture' : 'ended'))
    + acts(act('Country dossier', 'app', true))
    + src(`${feedLine('outages')}. IODA's own score and signal; a drop in one signal is not proof of a shutdown.`);
}
const fmtDur = s => s < 3600 ? Math.round(s / 60) + ' min' : s < 172800 ? num(s / 3600, 1) + ' h' : num(s / 86400) + ' days';
function launch(it) {
  const l = it.raw, t = Date.parse(l.net) / 1000, d = t - S.t;
  return head(it, `Launch · Launch Library 2 · ${esc(l.status)}`, l.name.split('|').pop().trim(), `${esc(l.name.split('|')[0])} · ${esc(l.provider)}`)
    + tiles(tile(d > 0 ? 'in ' + fmtDur(d) : fmtDur(-d) + ' ago', fmtT(t)), tile(esc(ORB[l.orbit] || l.orbit || '–'), ORB[l.orbit] ? 'target orbit · ' + esc(l.orbit) : 'target orbit'), tile(esc(l.pad.split(' ').slice(-1)[0]), 'pad'))
    + (l.mission ? `<div class="lede">${esc(l.mission)}</div>` : '')
    + facts([['Pad', esc(l.pad)], ['Site', esc(l.site)], ['Updated', esc(l.updated)]])
    + `<div class="note">No ascent path is drawn: nobody publishes one, and drawing one would be invented.</div>`
    + src(feedLine('launches'));
}
function disaster(it) {
  const e = it.raw;
  return head(it, `${esc(e.kind)} · ${e.source || 'GDACS'}${e.level ? ' · ' + esc(e.level.toLowerCase()) + ' alert' : ''}`, e.name, esc(e.severity || ''))
    + tiles(tile(e.from ? dayStr(e.from) : '–', 'since'), tile(e.to ? dayStr(e.to) : 'ongoing', 'until'), tile(e.track ? num(e.track.length) : '–', e.track ? 'positions in its track' : 'no track'))
    + (e.countries ? facts([['Countries', esc(e.countries)]]) : '')
    + (e.track ? `<div class="note">The track is drawn thin at its first reported position and full width at the newest, in the order the source lists them.</div>` : '')
    + acts(act('Source page', 'url:' + e.url, true), act('Photographed from orbit', 'app'))
    + src(feedLine(e.source === 'NASA EONET' ? 'eonet' : 'gdacs'));
}
function front(it) {
  const f = S.snap.front;
  if (it.sub === 'change') {
    const c = it.raw;
    return head(it, `Front-line change · DeepState`, c.place || 'Change', esc(c.text))
      + tiles(tile(ago(c.time), 'reported'), tile(c.advance ? 'advance' : '–', c.ukr ? 'Ukrainian' : 'Russian'), tile(num(f.occupied_km2), 'km² occupied now'))
      + src(`${feedLine('front_ukraine')}. A Ukrainian OSINT team's assessment, hours to a day behind.`);
  }
  if (it.sub === 'point') {
    const p = it.raw;
    return head(it, `${esc({unit: 'Unit', airfield: 'Airfield', hq: 'Headquarters', direction: 'Direction of attack'}[p.kind] || p.kind)} · DeepState`, p.name, esc(p.note || ''))
      + src(`${feedLine('front_ukraine')}. Positions as DeepState marks them.`);
  }
  const ch = (f.changes || []).slice().sort((a, b) => b.time - a.time);
  return head(it, `Front line · DeepState · ${stateLine(it)}`, it.title, esc(it.raw.name))
    + tiles(tile(num(f.occupied_km2) + '', 'km² occupied, summed on a sphere'), tile((f.occupied_km2 - f.week.occupied_km2 >= 0 ? '+' : '−') + num(Math.abs(f.occupied_km2 - f.week.occupied_km2)), 'km² occupied, change since ' + dayStr(f.week.time)), tile(ago(f.update.time), 'last update'))
    + `<div class="sec">Latest changes</div><ul class="heads">${ch.slice(0, 6).map(c => `<li>${esc(c.text)}<span>${ago(c.time)}</span></li>`).join('')}</ul>`
    + src(`${feedLine('front_ukraine')}. A Ukrainian OSINT team's assessment, hours to a day behind.`);
}
function gps(it) {
  const p = it.raw;
  const share = p.bad / (p.good + p.bad) * 100;
  return head(it, `GPS interference · GPSJAM · ${esc(S.snap.gps.day)}`, `${num(share)} % of aircraft with poor accuracy`, 'One hexagon of about 1,800 km²')
    + tiles(tile(num(p.bad), 'aircraft with poor accuracy'), tile(num(p.good + p.bad), 'aircraft seen'), tile(p.level === 'high' ? 'over 10 %' : '2-10 %', "GPSJAM's band"))
    + src(`${feedLine('gps')}. GPSJAM's analysis of a past day, derived from what aircraft report; not a measurement of jamming.`);
}
function airspace(it) {
  const z = it.raw;
  if (it.sub === 'tfr') return head(it, `US flight restriction · FAA · ${esc(z.type)}`, z.name.trim(), esc(z.where))
    + facts([['NOTAM', esc(z.notam)]]) + `<div class="note">${esc(z.text.slice(0, 420))}${z.text.length > 420 ? '…' : ''}</div>` + src(feedLine('airspace'));
  return head(it, `Airspace ${z.level === 'avoid' ? 'to avoid' : 'notice'} · ${esc(z.source)}`, z.title, esc(z.affected || ''))
    + tiles(tile(esc(z.revised || z.issued || '–'), 'issued or revised'), tile(esc(z.valid_until || '–'), 'valid until'), tile(esc((z.firs || []).join(' ') || '–'), 'regions (FIR)'))
    + (z.advice ? `<div class="note">${esc(z.advice.slice(0, 520))}${z.advice.length > 520 ? '…' : ''}</div>` : '')
    + acts(act('Bulletin', 'url:' + z.link, true))
    + src(`${feedLine('airspace')}. Region outlines from VATSpy (community-drawn, approximate).`);
}
function carrier(it) {
  const c = it.raw, u = S.snap.usni;
  return head(it, `${esc(c.kind)} · USNI News · ${stateLine(it)}`, `${c.name} (${c.hull})`, c.placed === 'port' ? `In port: ${esc(c.port)}` : `Somewhere in ${esc(c.region)}: placed at the region's centre (the ring is the uncertainty)`)
    + `<div class="sec">What USNI wrote</div><ul class="heads">${c.said.map(s => `<li>“${esc(s)}”</li>`).join('')}</ul>`
    + `<div class="note warn">USNI's newest tracker is from ${dayStr(u.published)} (${ago(u.published)}); they have not published since.</div>`
    + acts(act('USNI tracker', 'url:' + u.link, true))
    + src(feedLine('usni_fleet'));
}
function leader(it) {
  const l = it.raw;
  return head(it, `Leader in the news · GDELT + Wikidata`, l.name, `${esc(l.role)}, ${esc(l.country)}`)
    + tiles(tile(num(l.place.outlets), 'outlets'), tile(num(l.place.headlines), 'headlines'), tile(ago(l.place.last), 'newest'))
    + facts([['Reported at', esc(l.place.place)]]) + acts(act('Person dossier', 'app', true))
    + src(`${feedLine('news')}. "Reported at" is where the news placed them, not a track.`);
}
// cables: the light-time view
function cable(it) {
  const c = C[it.ci], net = buildNet(it.ci), d = c.d || {}, f = c.f;
  const owners = d.owners ? d.owners.split(',').map(s => s.trim()).filter(Boolean) : [];
  const ms = msOf(net.total);
  const lands = net.order.map(l => {
    const km = net.dist[l.node], t = isFinite(km) ? msOf(km) : null;
    return `<li data-land="${l.li}"${net.origin === l ? ' class="on"' : ''}><span>${esc(l.name)}${l.iso ? ` <span class="flag">${esc(l.iso)}</span>` : ''}</span><b class="tn">${t == null ? '–' : num(t, 1) + ' ms'}</b><button data-act="origin:${l.li}">${net.origin === l ? 'light starts here' : 'send light from here'}</button></li>`;
  }).join('');
  return head(it, `Undersea cable · TeleGeography · ${stateLine(it)}`, c.n, `${d.length || num(c.km) + ' km drawn'}${d.rfs ? ' · in service since ' + esc(d.rfs) : ''}`)
    + (f ? `<div class="note${f.state === 'problem' ? ' warn' : ''}">${f.state === 'problem' ? 'Reported problem' : 'Reported restored'}: ${f.items.slice(0, 2).map(x => `${link(x.u, x.t)} (${esc(x.s)}, ${dayStr(x.at)})`).join('; ')}. The report does not say where on the cable.</div>` : '')
    + `<div class="big tn" id="lt">${net.gapKm > 0 ? '≥ ' : ''}${num(ms, 1)}<small>ms one way, computed</small></div>`
    + `<div class="lede" id="ltsub">Light in glass from ${esc(net.origin?.name || 'one end')} to ${esc(net.far?.name || 'the far end')}: ${num(net.total)} km of the drawn route at ${num(KMMS * 1000)} km/s (c / 1.4682). Computed, not measured${net.gapKm > 0 ? `; ${num(net.gapKm)} km of gaps in the drawing are bridged straight, so it is at least this` : ''}. Shown slowed ${num(6500 / Math.max(ms, 0.1))} times.</div>`
    + acts(act('Who owns it', 'app', true), act('Landing points on the map', 'lands'))
    + `<div class="sec">Landings, in light-time from the start</div><ul class="lands">${lands}</ul>`
    + facts([['Owners', owners.length ? esc(owners.slice(0, 8).join(', ')) + (owners.length > 8 ? ` and ${owners.length - 8} more` : '') : (d.owners === undefined ? 'details load in the app' : 'not listed')],
      ['Suppliers', esc(d.suppliers || '')], ['Drawn length', num(c.km) + ' km']])
    + src(`TeleGeography submarine cable map (read ${dayStr(S.snap.feeds.cables?.fetched || S.t)}). Problems: SubTel Forum and news headlines matched by name.`);
}

const ORB = {'Low Earth Orbit': 'LEO', 'Sun-Synchronous Orbit': 'SSO', 'Geostationary Transfer Orbit': 'GTO', 'Geostationary Orbit': 'GEO', 'Medium Earth Orbit': 'MEO', 'Polar Orbit': 'Polar', 'Highly Elliptical Orbit': 'HEO', 'Lunar Orbit': 'Moon', 'Heliocentric N/A': 'Sun'};
export function cardHtml(it) {
  return ({aircraft, ship, sat, quake, unrest, news, spike, outage, launch, disaster, front, gps, airspace, carrier, leader, cable}[it.kind] || (() => head(it, '', it.title, '')))(it);
}
// a one-line hover text
export function tipHtml(it) {
  const r = it.raw;
  const line = {
    aircraft: () => [r.f || r.r || r.h, `${glyphName(it.g)} · ${alt(r)} · ${r.gs != null ? num(r.gs) + ' kt' : ''}`],
    ship: () => [r.n || 'MMSI ' + r.m, `${r.k || 'ship'} · ${r.sp != null ? num(r.sp, 1) + ' kn' : ''}`],
    sat: () => [r.OBJECT_NAME, `${it.cls} · ${num(it.km)} km up`],
    quake: () => ['M' + num(r.mag, 1) + ' earthquake', `${r.place} · ${ago(r.time)}`],
    unrest: () => [r.place.split(',')[0], `${CAT[r.cat] || r.cat} · ${r.outlets} outlets · ${ago(r.last)}`],
    news: () => [r.p.split(',')[0], `${r.o} outlets in 6 h`],
    spike: () => [r.place.split(',')[0], `Breaking · ${r.headlines} headlines in an hour`],
    outage: () => [r.where, `Internet outage · ${it.state === 'danger' ? 'ongoing' : 'ended'}`],
    launch: () => [r.name.split('|').pop().trim(), `${r.provider} · ${r.net.slice(0, 16).replace('T', ' ')} UTC`],
    disaster: () => [r.name, `${r.kind}${r.level ? ' · ' + r.level.toLowerCase() : ''}`],
    cable: () => [C[it.ci].n, `${num(C[it.ci].km)} km drawn${C[it.ci].f ? ' · ' + (C[it.ci].f.state === 'problem' ? 'reported problem' : 'restored') : ''}`],
    front: () => [it.title, it.sub === 'change' ? ago(r.time) : 'DeepState'],
    gps: () => ['GPS interference', `${r.bad} of ${r.good + r.bad} aircraft with poor accuracy`],
    airspace: () => [it.title, it.sub === 'tfr' ? 'FAA flight restriction' : r.level === 'avoid' ? 'Do not operate (EASA/FAA)' : 'Notice'],
    carrier: () => [`${r.name} (${r.hull})`, r.placed === 'port' ? 'in port, ' + r.port : 'approximate: ' + r.region],
    leader: () => [r.name, r.place.place],
  }[it.kind];
  const [b, s] = line ? line() : [it.title, ''];
  return `<b>${esc(b)}</b><span>${esc(s)}</span>`;
}
