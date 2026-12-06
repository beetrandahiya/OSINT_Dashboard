// World Watch in the optical-backbone design language, on a frozen capture of the real feeds.
import {S, $, D2R, REDUCE, esc, ago, hhmm, dayStr, num, hav, STATE, STATE_WORD, mapDark, panelDark, pal, palP, rgbVar, hexRgb, feedLine, feedState, stateRgb} from './util.js';
import {initGlyphs, aircraftGlyph, glyphCanvas, glyphSvg, glyphName, clearGlyphCache} from './glyph.js';
import {rimOpen, rimUpdate, rimColour, rimStats} from './rim.js';
import {stats, drawn, place, streak, ahead, onFrame, redraw, setMatrix, draw, rgb, size0, dbg} from './fx.js';
import {initCables, C, L as LAND, buildNet, setOrigin, reached, drawCable, cableIndex} from './cable.js';
import {cardHtml, tipHtml, lightOf} from './cards.js';
import {openHeavy, heavyTick} from './heavy.js';

// ---------- loading, with real byte progress ----------
const FILES = [['glyphs.json', 49], ['land.json', 546], ['cables.json', 272], ['landing.json', 121], ["snap.json", 3500]];
const total = FILES.reduce((a, f) => a + f[1], 0) * 1024;
let got = 0;
async function load(name) {
  const r = await fetch(name); if (!r.ok) throw new Error(name + ': ' + r.status);
  const rd = r.body.getReader(), parts = [];
  for (;;) { const {done, value} = await rd.read(); if (done) break; parts.push(value); got += value.length; $('#ldbar').style.width = Math.min(100, got / total * 100).toFixed(1) + '%'; }
  return JSON.parse(new TextDecoder().decode(await new Blob(parts).arrayBuffer()));
}

// ---------- layers ----------
const LAYERS = [
  {id: 'unrest', t: 'Protests and clashes', grp: 'Conflict', feed: 'unrest', k: 'clash', g: 'clash'},
  {id: 'front', t: 'Front line, Ukraine', grp: 'Conflict', feed: 'front_ukraine', k: 'clash', g: 'occupied'},
  {id: 'spikes', t: 'Breaking', grp: 'Conflict', feed: 'news', k: 'news', g: 'breaking'},
  {id: 'aircraft', t: 'Aircraft, live areas', grp: 'Air', feed: 'aircraft_view', k: 'civil', g: 'narrow'},
  {id: 'military', t: 'Military aircraft', grp: 'Air', feed: 'aircraft_military', k: 'mil', g: 'mil_generic'},
  {id: 'vip', t: 'Government jets', grp: 'Air', feed: 'vip_aircraft', k: 'vip', g: 'vip'},
  {id: 'airspace', t: 'Airspace warnings', grp: 'Air', feed: 'airspace', k: 'clash', g: 'as_avoid'},
  {id: 'gps', t: 'GPS interference', grp: 'Air', feed: 'gps', k: 'warn', g: 'gps', off: true},
  {id: 'ships', t: 'Ships, Baltic', grp: 'Sea', feed: 'ships', k: 'ship', g: 'cargo'},
  {id: 'sanctioned', t: 'Sanctioned ships', grp: 'Sea', feed: 'sanctioned', k: 'ship', g: 'sanctioned'},
  {id: 'carriers', t: 'US carriers', grp: 'Sea', feed: 'usni_fleet', k: 'ship', g: 'carrier'},
  {id: 'satellites', t: 'Satellites', grp: 'Space', feed: 'satellites', k: 'leo', g: 'sat_img'},
  {id: 'launches', t: 'Launches', grp: 'Space', feed: 'launches', k: 'launch', g: 'launch'},
  {id: 'cables', t: 'Undersea cables', grp: 'Networks', feed: 'cables', k: 'cable', g: 'cable'},
  {id: 'outages', t: 'Internet outages', grp: 'Networks', feed: 'outages', k: 'net', g: 'outage'},
  {id: 'hijacks', t: 'Internet hijacks', grp: 'Networks', feed: 'cf_radar', k: 'hijack', g: 'hijack'},
  {id: 'quakes', t: 'Earthquakes', grp: 'Earth', feed: 'quakes', k: 'quake', g: 'quake_m'},
  {id: 'disasters', t: 'Disasters', grp: 'Earth', feed: 'gdacs', k: 'disaster', g: 'cyclone'},
  {id: 'news', t: 'News places', grp: 'People', feed: 'news', k: 'news', g: 'news', off: true},
  {id: 'leaders', t: 'Leaders today', grp: 'People', feed: 'news', k: 'leader', g: 'leader', off: true},
];
for (const l of LAYERS) S.layers[l.id] = Object.assign(l, {on: !l.off, n: 0});

// ---------- items ----------
const add = it => { S.items.set(it.id, it); return it; };
const MOVING = new Set(['aircraft', 'ship', 'sat']);
const CAMEO = {190: 'clash', 191: 'blockade', 192: 'occupy', 193: 'smallarms', 194: 'artillery', 195: 'aerial', 196: 'ceasefire', 180: 'attack', 182: 'attack', 183: 'bombing', 181: 'abduct', 185: 'assassin', 186: 'assassin', 140: 'protest', 141: 'protest', 142: 'strike', 143: 'strike', 144: 'obstruct', 145: 'riot'};
const DIS = {Drought: 'drought', 'Tropical cyclone': 'cyclone', Flood: 'flood', Wildfire: 'wildfire', Iceberg: 'ice', Storm: 'storm', Volcano: 'volcano', Landslide: 'landslide', Dust: 'dust'};
const WAKE_S = 480;          // wakes show the last 8 minutes
function prep() {
  const s = S.snap, T = s.t;
  S.moving = {live: [], mil: [], vip: [], ships: [], sats: []};
  // aircraft
  for (const a of [...s.mil, ...s.live]) {
    const g = aircraftGlyph(a), vip = !!a.vip;
    const k = vip ? (g === 'doomsday' ? 'doom' : 'vip') : a.mil ? (S.G.lib[g]?.k && S.G.lib[g].k !== 'civil' ? S.G.lib[g].k : 'mil') : 'civil';
    const tpos = T - (a.seen || 0), tr = (a.tr || []).filter(p => p[1] != null && p[0] <= tpos + 1);
    const t0 = tr.length ? tr[0][0] : tpos;
    const trail = [...tr.map(p => [p[1], p[2], 0, (p[0] - t0) / Math.max(1, tpos - t0)]), [a.lo, a.la, 0, 1]];
    const w = tr.filter(p => p[0] >= tpos - WAKE_S);
    const wake = w.length ? [...w.map(p => [p[1], p[2], 0, (p[0] - (tpos - WAKE_S)) / WAKE_S]), [a.lo, a.la, 0, 1]] : null;
    const it = add({id: 'ac:' + a.h, kind: 'aircraft', lon: a.lo, lat: a.la, g, k, hd: a.trk, raw: a, trail, wake, vip, mil: a.mil, title: a.f || a.r || a.h.toUpperCase(),
      state: ['7500', '7600', '7700'].includes(a.sq) ? 'danger' : (a.seen || 0) > 60 ? 'late' : 'live', layer: vip ? 'vip' : a.mil ? 'military' : 'aircraft'});
    S.moving[vip ? 'vip' : a.mil ? 'mil' : 'live'].push(it);
  }
  // ships (positions recorded each minute during the capture)
  const sanc = new Map((s.sanctioned.ships || []).map(x => [x.mmsi, x]));
  for (const sh of s.ships) {
    const tr = (sh.tr || []).filter(p => p[0] <= sh.t), t0 = tr.length ? tr[0][0] : sh.t, span = Math.max(1, sh.t - t0);
    const trail = [...tr.map(p => [p[1], p[2], p[0], (p[0] - t0) / span]), [sh.lo, sh.la, sh.t, 1]];
    const w = trail.map(p => [p[0], p[1], 0, p[3]]);
    const kind = (sh.k || '').toLowerCase(), g = sanc.has(sh.m) ? 'sanctioned' : /tank/.test(kind) ? 'tanker_s' : /cargo/.test(kind) ? 'cargo' : /passenger/.test(kind) ? 'passenger' : /fish/.test(kind) ? 'fishing' : /tug|tow/.test(kind) ? 'tug' : /sail/.test(kind) ? 'sailing' : /pleasure/.test(kind) ? 'pleasure' : /high speed/.test(kind) ? 'hsc' : /pilot|search|rescue/.test(kind) ? 'sar' : /military/.test(kind) ? 'warship_s' : 'cargo';
    const it = add({id: 'sh:' + sh.m, kind: 'ship', lon: sh.lo, lat: sh.la, g, k: 'ship', hd: sh.hd != null && sh.hd !== 511 ? sh.hd : sh.co, raw: sh, trail, wake: trail.length > 1 ? w : null, ship: true, sanc: sanc.get(sh.m), title: sh.n || 'MMSI ' + sh.m,
      state: sanc.has(sh.m) ? 'danger' : S.t - sh.t > 900 ? 'late' : 'live', layer: sanc.has(sh.m) ? 'sanctioned' : 'ships'});
    S.moving.ships.push(it);
  }
  // satellites at the moment of the capture (SGP4)
  const fam = {}; for (const [f, n] of Object.entries(s.sats.families || {})) fam[f] = n;
  const seen = new Set(), date = new Date(T * 1000);
  const famOf = o => /^NAVSTAR|GPS/.test(o.OBJECT_NAME) ? 'GPS' : /^GSAT|GALILEO/.test(o.OBJECT_NAME) ? 'Galileo' : 'Space stations and visiting craft';
  for (const [list, spy] of [[s.sats.omm, false], [s.sats.recon, true]]) for (const o of list) {
    if (seen.has(o.NORAD_CAT_ID)) continue; seen.add(o.NORAD_CAT_ID);
    try {
      const sr = satellite.json2satrec(o), pv = satellite.propagate(sr, date); if (!pv || !pv.position) continue;
      const gd = satellite.eciToGeodetic(pv.position, satellite.gstime(date));
      const per = 1440 / o.MEAN_MOTION, e = o.ECCENTRICITY;
      const cls = e > 0.25 ? 'HEO' : per > 1300 ? 'GEO' : per > 225 ? 'MEO' : 'LEO';
      const iss = o.NORAD_CAT_ID === 25544;
      const it = add({id: 'sat:' + o.NORAD_CAT_ID, kind: 'sat', lon: satellite.degreesLong(gd.longitude), lat: satellite.degreesLat(gd.latitude), km: gd.height, sr, raw: o, spy, iss, cls, fam: spy ? '' : famOf(o),
        g: spy ? 'sat_spy' : iss ? 'iss' : cls === 'MEO' ? 'sat_nav' : cls === 'GEO' ? 'sat_com' : 'sat_img', k: spy ? 'spy' : cls.toLowerCase(), title: o.OBJECT_NAME,
        state: (T - Date.parse(o.EPOCH + 'Z') / 1000) > 3 * 86400 ? 'late' : 'live', layer: 'satellites'});
      S.moving.sats.push(it);
    } catch (e) { /* elements SGP4 cannot use */ }
  }
  // static things
  for (const u of s.unrest) {
    if (u.outlets < 2) continue;
    const top = Object.entries(u.codes || {}).sort((a, b) => b[1] - a[1])[0]?.[0];
    const code = +top, g = CAMEO[code] || (code >= 200 ? 'mass' : u.cat === 'protest' ? 'protest' : 'clash');
    const prot = ['protest', 'strike', 'obstruct'].includes(g);
    add({id: 'un:' + u.id, kind: 'unrest', lon: u.lon, lat: u.lat, g, k: prot ? 'protest' : 'clash', raw: u, title: u.place.split(',')[0], state: prot ? 'live' : 'danger', layer: 'unrest', w: u.outlets, t: u.last});
  }
  for (const q of s.quakes) add({id: 'q:' + q.id, kind: 'quake', lon: q.lon, lat: q.lat, g: q.mag >= 6 ? 'quake_l' : q.mag >= 4 ? 'quake_m' : 'quake_s', k: 'quake', raw: q, title: 'M' + num(q.mag, 1) + ' ' + q.place, state: q.mag >= 5 ? 'danger' : 'live', layer: 'quakes', w: q.mag, t: q.time});
  for (const n of s.news) if (n.o >= 3) add({id: 'n:' + n.p, kind: 'news', lon: n.lo, lat: n.la, g: 'news', k: 'news', raw: n, title: n.p.split(',')[0], state: 'live', layer: 'news', w: n.o, t: n.last});
  for (const sp of s.spikes.spikes || []) add({id: sp.id, kind: 'spike', lon: sp.lon, lat: sp.lat, g: 'breaking', k: 'news', raw: sp, title: sp.place.split(',')[0], state: 'late', layer: 'spikes', w: sp.outlets, t: sp.first});
  for (const o of s.outages) {
    const on = o.start + o.duration_s >= T - 1800;
    add({id: 'o:' + o.id, kind: 'outage', lon: o.lon, lat: o.lat, g: 'outage', k: 'net', raw: o, title: o.where, state: on ? 'danger' : 'ok', layer: 'outages', w: Math.log10(o.score || 1), t: o.start});
  }
  for (const l of s.launches) {
    const t = Date.parse(l.net) / 1000; if (t < T - 2 * 86400 || t > T + 10 * 86400) continue;
    add({id: 'l:' + l.id, kind: 'launch', lon: l.lon, lat: l.lat, g: 'launch', k: 'launch', raw: l, title: l.name.split('|').pop().trim(), state: t < T ? 'ok' : 'live', layer: 'launches', t});
  }
  for (const e of [...s.gdacs, ...s.eonet]) add({id: e.id, kind: 'disaster', lon: e.lon, lat: e.lat, g: DIS[e.kind] || 'storm', k: 'disaster', raw: e, title: e.name, state: e.level === 'Red' ? 'danger' : e.level === 'Orange' ? 'late' : 'live', layer: 'disasters', t: e.modified,
    trail: e.track ? e.track.map((p, i, a) => [p[0], p[1], 0, i / Math.max(1, a.length - 1)]) : null});
  for (const c of s.usni.ships || []) add({id: 'cv:' + c.hull, kind: 'carrier', lon: c.lon, lat: c.lat, g: /^CVN/.test(c.hull) ? 'carrier' : 'amphib', k: 'ship', raw: c, title: c.name, state: 'late', layer: 'carriers', ring: c.placed === 'region' ? circle(c.lon, c.lat, 400) : null});
  for (const l of s.leaders.today || []) add({id: 'ld:' + l.qid, kind: 'leader', lon: l.place.lon, lat: l.place.lat, g: 'leader', k: 'leader', raw: l, title: l.name, state: 'live', layer: 'leaders', w: l.place.outlets});
  for (const c of s.front.changes || []) add({id: 'fc:' + c.id, kind: 'front', sub: 'change', lon: c.lon, lat: c.lat, g: 'frontchange', k: 'front', raw: c, title: c.place || 'Front change', state: 'danger', layer: 'front', t: c.time});
  for (const p of s.front.points || []) add({id: 'fp:' + p.kind + p.lon + p.lat, kind: 'front', sub: 'point', lon: p.lon, lat: p.lat, g: p.kind === 'unit' ? 'unit' : p.kind === 'direction' ? 'direction' : p.kind === 'airfield' ? 'airbase' : 'armybase', k: p.kind === 'unit' || p.kind === 'direction' ? 'clash' : 'site', raw: p, title: p.name, state: 'danger', layer: 'front', minzoom: 6});
  // areas: one item per shape
  const occ = s.front.areas.filter(a => a.kind === 'occupied'), big = occ.flatMap(a => a.rings).sort((a, b) => b.length - a.length)[0] || [];
  add({id: 'front:all', kind: 'front', sub: 'area', lon: 37.6, lat: 47.9, g: 'occupied', k: 'clash', raw: {name: 'Occupied, as DeepState draws it'}, title: 'Front line, Ukraine', state: 'danger', layer: 'front', area: true, ring: big});
  s.gps.features.forEach((f, i) => add({id: f.properties.id, kind: 'gps', lon: f.geometry.coordinates[0][0][0], lat: f.geometry.coordinates[0][0][1], g: 'gps', k: 'warn', raw: f.properties, title: 'GPS interference', state: f.properties.level === 'high' ? 'danger' : 'late', layer: 'gps', area: true, ring: f.geometry.coordinates[0]}));
  for (const z of s.airspace.zones || []) for (const [fir, polys] of Object.entries(z.shapes || {})) {
    const ring = polys[0] || []; if (!ring.length) continue;
    const c = centroid(ring);
    add({id: z.id + ':' + fir, kind: 'airspace', sub: 'zone', lon: c[0], lat: c[1], g: z.level === 'avoid' ? 'as_avoid' : 'as_notice', k: z.level === 'avoid' ? 'clash' : 'warn', raw: z, title: z.title, state: z.level === 'avoid' ? 'danger' : 'late', layer: 'airspace', area: true, ring, polys});
  }
  for (const t of s.airspace.tfrs || []) { const ring = t.polys?.[0]; if (!ring) continue; const c = centroid(ring); add({id: t.id, kind: 'airspace', sub: 'tfr', lon: c[0], lat: c[1], g: /SPACE/.test(t.type) ? 'tfr_space' : 'tfr', k: 'warn', raw: t, title: t.name.trim(), state: 'late', layer: 'airspace', area: true, ring, polys: t.polys}); }
  // cables
  C.forEach((c, i) => add({id: 'cb:' + c.id, kind: 'cable', ci: i, lon: c.p[0]?.[0], lat: c.p[0]?.[1], g: c.f ? (c.f.state === 'problem' ? 'cable_fault' : 'cable_fixed') : 'cable', k: c.f ? (c.f.state === 'problem' ? 'clash' : 'ok') : 'cable', raw: c, title: c.n,
    state: c.f ? (c.f.state === 'problem' ? 'danger' : 'ok') : 'live', layer: 'cables'}));
  for (const it of S.items.values()) if (it.area && it.ring?.length) { it.light = true; }
  for (const l of LAYERS) l.n = 0;
  for (const it of S.items.values()) if (S.layers[it.layer] && !(it.kind === 'front' && it.sub === 'point')) S.layers[it.layer].n++;
  S.layers.hijacks.n = 0;   // the feed is dead: nothing of the last 24 h to show
  S.layers.front.n = s.front.changes.length;
}
function circle(lon, lat, km, n = 72) {
  const out = [], d = km / 6371, la = lat * D2R, lo = lon * D2R;
  for (let i = 0; i <= n; i++) {
    const b = i / n * 2 * Math.PI, la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    out.push([(lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2))) / D2R, la2 / D2R]);
  }
  return out;
}
function centroid(r) { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }

// ---------- the map ----------
const SCHEME = {
  dark: {sea: '#0a0e15', land: '#141a23', edge: 'rgba(130,160,205,.22)', grat: 'rgba(120,150,200,.055)', cable: 'rgba(130,165,215,.30)'},
  porcelain: {sea: '#0a0e15', land: '#141a23', edge: 'rgba(130,160,205,.22)', grat: 'rgba(120,150,200,.055)', cable: 'rgba(130,165,215,.30)'},
  paper: {sea: '#d8e0ea', land: '#fbfcfd', edge: 'rgba(15,23,42,.2)', grat: 'rgba(15,23,42,.05)', cable: 'rgba(37,70,140,.32)'},
};
function graticule() {
  const f = [];
  for (let lo = -180; lo < 180; lo += 15) { const c = []; for (let la = -80; la <= 80; la += 2) c.push([lo, la]); f.push({type: 'Feature', geometry: {type: 'LineString', coordinates: c}}); }
  for (let la = -75; la <= 75; la += 15) { const c = []; for (let lo = -180; lo <= 180; lo += 2) c.push([lo, la]); f.push({type: 'Feature', geometry: {type: 'LineString', coordinates: c}}); }
  return {type: 'FeatureCollection', features: f};
}
const fc = features => ({type: 'FeatureCollection', features});
const pt = (it, extra = {}) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [it.lon, it.lat]}, properties: {id: it.id, img: it.g + '|' + it.k, s: 1, ...extra}});
function sources() {
  const by = id => [...S.items.values()].filter(it => it.layer === id && !it.area && it.kind !== 'cable');
  const sz = (it, lo, hi, a, b) => Math.max(a, Math.min(b, a + (b - a) * ((it.w ?? lo) - lo) / (hi - lo)));
  const pts = (id, f = () => 1) => fc(by(id).sort((a, b) => (a.w || 0) - (b.w || 0)).map(it => pt(it, {s: f(it), mz: it.minzoom || 0})));
  return {
    unrest: pts('unrest', it => sz(it, 2, 60, 0.72, 1.3)), quakes: pts('quakes', it => sz(it, 2, 6.5, 0.55, 1.35)), news: pts('news', it => sz(it, 3, 200, 0.6, 1.2)),
    spikes: pts('spikes', () => 1.25), outages: pts('outages', it => sz(it, 3, 7, 0.75, 1.2)), launches: pts('launches'), disasters: pts('disasters', it => it.state === 'danger' ? 1.25 : 1),
    carriers: pts('carriers', () => 1.2), leaders: pts('leaders'),
    front: fc(by('front').filter(it => it.sub === 'change').map(it => pt(it, {s: 1.1}))), frontpts: fc(by('front').filter(it => it.sub === 'point').map(it => pt(it, {s: 0.8}))),
  };
}
function areaFc(layer) {
  return fc([...S.items.values()].filter(it => it.layer === layer && it.area && it.id !== 'front:all').flatMap(it => (it.polys || [it.ring]).map(r => ({type: 'Feature', geometry: {type: 'Polygon', coordinates: [r]}, properties: {id: it.id, st: it.state}}))));
}
function addImage(name) {
  const [g, k] = name.split('|'); if (!S.G.lib[g]) return;
  const d = readback(glyphCanvas(g, pal(k), 64));
  if (S.map.hasImage(name)) S.map.updateImage(name, d); else S.map.addImage(name, d, {pixelRatio: 2});
}
let rb = null;
function readback(c) { if (!rb) { rb = document.createElement('canvas'); rb.width = rb.height = 64; rb.x = rb.getContext('2d', {willReadFrequently: true}); } rb.x.clearRect(0, 0, 64, 64); rb.x.drawImage(c, 0, 0); return rb.x.getImageData(0, 0, 64, 64); }
function addImages() {
  const seen = new Set();
  for (const it of S.items.values()) {
    if (it.kind === 'cable' || it.area || MOVING.has(it.kind)) continue;
    const name = it.g + '|' + it.k; if (seen.has(name)) continue; seen.add(name);
    addImage(name);
  }
}
function buildMap() {
  const sc = SCHEME[S.look.scheme];
  const front = S.snap.front;
  const light = S.look.scheme === 'paper';
  const frontFc = fc(front.areas.flatMap(a => a.rings.map(r => ({type: 'Feature', geometry: {type: 'Polygon', coordinates: [r]}, properties: {kind: a.kind}}))));
  const cables = fc(C.map((c, i) => ({type: 'Feature', properties: {id: 'cb:' + c.id, st: c.f ? c.f.state : ''}, geometry: {type: 'MultiLineString', coordinates: c.p.filter(p => p.length >= 4).map(p => { const o = []; for (let j = 0; j < p.length; j += 2) o.push([p[j], p[j + 1]]); return o; })}})));
  const rings = fc([...S.items.values()].filter(it => it.kind === 'carrier' && it.ring).map(it => ({type: 'Feature', properties: {id: it.id}, geometry: {type: 'LineString', coordinates: it.ring}})));
  const map = new maplibregl.Map({
    container: 'map', attributionControl: false, fadeDuration: 0, maxPitch: 70, center: [16, 47.5], zoom: 3.3, renderWorldCopies: false,
    canvasContextAttributes: {antialias: true},
    style: {version: 8, projection: {type: 'globe'}, sources: {
      land: {type: 'geojson', data: S.land, tolerance: 0.6}, grat: {type: 'geojson', data: graticule()},
      cables: {type: 'geojson', data: cables, tolerance: 0.5}, frontA: {type: 'geojson', data: frontFc}, gpsA: {type: 'geojson', data: areaFc('gps')}, asA: {type: 'geojson', data: areaFc('airspace')},
      rings: {type: 'geojson', data: rings}, ...Object.fromEntries(Object.entries(sources()).map(([k, v]) => [k, {type: 'geojson', data: v}])),
    }, layers: [
      {id: 'bg', type: 'background', paint: {'background-color': sc.sea}},
      {id: 'land', type: 'fill', source: 'land', paint: {'fill-color': sc.land}},
      {id: 'land-edge', type: 'line', source: 'land', paint: {'line-color': sc.edge, 'line-width': 0.6}},
      {id: 'grat', type: 'line', source: 'grat', paint: {'line-color': sc.grat, 'line-width': 0.6}},
      {id: 'gps', type: 'fill', source: 'gpsA', paint: {'fill-color': ['match', ['get', 'st'], 'danger', 'rgba(255,59,92,.34)', 'rgba(255,214,92,.22)']}},
      {id: 'front-fill', type: 'fill', source: 'frontA', paint: {'fill-color': ['match', ['get', 'kind'], 'contested', 'rgba(160,170,190,.16)', 'rgba(255,59,92,.17)']}},
      {id: 'front-line', type: 'line', source: 'frontA', filter: ['==', ['get', 'kind'], 'occupied'], paint: {'line-color': 'rgba(255,90,120,.75)', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 7, 1.4]}},
      {id: 'as-fill', type: 'fill', source: 'asA', paint: {'fill-color': ['match', ['get', 'st'], 'danger', 'rgba(255,59,92,.05)', 'rgba(255,240,170,.03)']}},
      {id: 'as-line', type: 'line', source: 'asA', paint: {'line-color': ['match', ['get', 'st'], 'danger', 'rgba(255,90,120,.62)', 'rgba(255,236,150,.42)'], 'line-width': 0.7, 'line-dasharray': [2, 3]}},
      {id: 'cables', type: 'line', source: 'cables', paint: {'line-color': ['match', ['get', 'st'], 'problem', 'rgba(255,59,92,.95)', 'restored', 'rgba(52,199,89,.9)', sc.cable], 'line-width': ['match', ['get', 'st'], 'problem', 1.6, 'restored', 1.2, 0.7]}},
      {id: 'rings', type: 'line', source: 'rings', paint: {'line-color': 'rgba(95,227,255,.55)', 'line-width': 1, 'line-dasharray': [2, 3]}},
      ...['news', 'disasters', 'outages', 'quakes', 'launches', 'frontpts', 'front', 'unrest', 'leaders', 'carriers', 'spikes'].map(id => ({
        id: 'sym-' + id, type: 'symbol', source: id, ...(id === 'frontpts' ? {minzoom: 6} : {}),
        layout: {'icon-image': ['get', 'img'], 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 0, ['*', 0.36, ['get', 's']], 3, ['*', 0.46, ['get', 's']], 6, ['*', 0.62, ['get', 's']], 9, ['*', 0.78, ['get', 's']]]},
        paint: {'icon-opacity': id === 'news' ? 0.75 : 1},
      })),
    ]},
  });
  S.map = map;
  map.on('styleimagemissing', e => addImage(e.id));
  return new Promise(res => map.once('load', () => {
    map.addLayer({id: 'fx', type: 'custom', renderingMode: '3d', onAdd() {}, render(gl, args) { setMatrix(args.defaultProjectionData?.mainMatrix || null); draw(); }}, 'sym-news');
    paintScheme(); applyLayers(); res();
  }));
}
const MAPLAYERS = {unrest: ['sym-unrest'], quakes: ['sym-quakes'], news: ['sym-news'], spikes: ['sym-spikes'], outages: ['sym-outages'], launches: ['sym-launches'], disasters: ['sym-disasters'],
  carriers: ['sym-carriers', 'rings'], leaders: ['sym-leaders'], front: ['sym-front', 'sym-frontpts', 'front-fill', 'front-line'], gps: ['gps'], airspace: ['as-fill', 'as-line'], cables: ['cables']};
function applyLayers() {
  for (const [id, ls] of Object.entries(MAPLAYERS)) for (const l of ls) S.map.setLayoutProperty(l, 'visibility', S.layers[id].on ? 'visible' : 'none');
  redraw();
}
function paintScheme() {
  const sc = SCHEME[S.look.scheme], m = S.map, light = S.look.scheme === 'paper';
  m.setPaintProperty('bg', 'background-color', sc.sea); m.setPaintProperty('land', 'fill-color', sc.land);
  m.setPaintProperty('land-edge', 'line-color', sc.edge); m.setPaintProperty('grat', 'line-color', sc.grat);
  m.setPaintProperty('cables', 'line-color', ['match', ['get', 'st'], 'problem', light ? 'rgba(214,32,63,.95)' : 'rgba(255,59,92,.95)', 'restored', light ? 'rgba(19,138,94,.95)' : 'rgba(52,199,89,.9)', sc.cable]);
  m.setPaintProperty('front-fill', 'fill-color', ['match', ['get', 'kind'], 'contested', light ? 'rgba(100,116,139,.16)' : 'rgba(160,170,190,.16)', light ? 'rgba(214,32,63,.14)' : 'rgba(255,59,92,.17)']);
  m.setPaintProperty('front-line', 'line-color', light ? 'rgba(214,32,63,.8)' : 'rgba(255,90,120,.75)');
  m.setPaintProperty('as-line', 'line-color', ['match', ['get', 'st'], 'danger', light ? 'rgba(214,32,63,.75)' : 'rgba(255,90,120,.7)', light ? 'rgba(163,123,0,.6)' : 'rgba(255,236,150,.42)']);
  m.setPaintProperty('gps', 'fill-color', ['match', ['get', 'st'], 'danger', light ? 'rgba(214,32,63,.26)' : 'rgba(255,59,92,.34)', light ? 'rgba(163,123,0,.2)' : 'rgba(255,214,92,.22)']);
  m.setPaintProperty('rings', 'line-color', light ? 'rgba(0,137,168,.6)' : 'rgba(95,227,255,.55)');
  clearGlyphCache(); addImages();
}

// ---------- drawing on the fx canvas: selection, streaks, cable light ----------
const ORBIT = new Map();
function orbitPath(it) {
  if (ORBIT.has(it.id)) return ORBIT.get(it.id);
  const per = 1440 / it.raw.MEAN_MOTION * 60, half = Math.min(per / 2, 3 * 3600), n = 140, past = [], next = [];
  for (let i = 0; i <= n; i++) {
    const dt = -half + 2 * half * i / n, d = new Date((S.t + dt) * 1000), pv = satellite.propagate(it.sr, d);
    if (!pv?.position) continue;
    const gd = satellite.eciToGeodetic(pv.position, satellite.gstime(d)), p = [satellite.degreesLong(gd.longitude), satellite.degreesLat(gd.latitude), gd.height, (dt + half) / half];
    if (dt <= 0) past.push(p); if (dt >= 0) next.push(p);
  }
  const o = {past, next}; ORBIT.set(it.id, o); return o;
}
const selRgb = () => S.sel ? edgeRgb(S.sel).join(',') : '';
function edgeRgb(it) { return S.look.edge === 'icon' ? hexRgb(pal(it.k)) : stateRgb(it.state); }
function edgeRgbP(it) { return S.look.edge === 'icon' ? hexRgb(palP(it.k)) : stateRgb(it.state); }
onFrame({
  under(ctx, z, now) {
    if (S.layers.disasters.on) for (const it of S.items.values()) if (it.kind === 'disaster' && it.trail && it !== S.sel) streak(it.trail, rgb(pal('disaster')), {w0: 0.4, w1: 1.8, glow: false, a0: 0.05, a1: 0.55});
    const sel = S.sel;
    if (sel?.kind === 'cable') { const net = buildNet(sel.ci); drawCable(ctx, net, reached(net, now), edgeRgb(sel).join(','), mapDark()); }
  },
  mid(ctx, z) {
    const sel = S.sel; if (!sel) return;
    const c = edgeRgb(sel).join(',');
    if (sel.kind === 'aircraft' || sel.kind === 'ship' || sel.kind === 'disaster') { if (sel.trail?.length > 1) streak(sel.trail, c, {w0: 0.5, w1: sel.kind === 'disaster' ? 3 : 3.6}); }
    else if (sel.kind === 'sat') { const o = orbitPath(sel); streak(o.past, c, {w0: 0.4, w1: 3}); ahead(o.next, c, 0.6); }
  },
  over(ctx, z) {
    const hl = (it, r, a, w) => {
      if (!it) return; const q = place(it.lon, it.lat, it.km || 0); if (!q) return;
      ctx.strokeStyle = `rgba(${edgeRgb(it).join(',')},${a})`; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(q[0], q[1], r, 0, 6.2832); ctx.stroke();
      return q;
    };
    if (S.hover && S.hover !== S.sel && !S.hover.area && S.hover.kind !== 'cable') hl(S.hover, 12, 0.75, 1);
    if (S.sel && !S.sel.area && S.sel.kind !== 'cable') S.selQ = hl(S.sel, 15, 1, 1.3);
    else S.selQ = null;
    labels();
    lightCard(); lightTip();
    if (S.needView) { S.needView = false; setTimeout(inView, 0); }
  },
});
// map labels for the selected and hovered things (HTML over the map; they follow the map, never animate on their own)
function labels() {
  const box = $('#labels'); let html = '';
  const one = (it, cls) => {
    let q = null;
    if (it.kind === 'cable') { const net = buildNet(it.ci); const l = net.far || net.origin; q = l ? place(LAND[l.li][0], LAND[l.li][1], 0) : null; }
    else q = place(it.lon, it.lat, it.km || 0);
    if (!q) return;
    html += `<div class="lab ${cls}" style="left:${q[0].toFixed(1)}px;top:${q[1].toFixed(1)}px;--c:${edgeRgb(it).join(',')}">${esc(it.title)}</div>`;
  };
  if (S.sel) one(S.sel, 'sel');
  if (html !== box._h) { box.innerHTML = html; box._h = html; }
}

// ---------- lit edges ----------
let lastT = performance.now();
function lightCard() {
  const card = $('#card'); if (card.hidden || !S.sel) return;
  const now = performance.now(), dt = (now - lastT) / 1000; lastT = now;
  const pts = []; for (const p of S.selLight) { const q = place(p[0], p[1], p[2]); if (q) pts.push(q); }
  const key = pts.length > 60 ? pts.filter((_, i) => i % 3 === 0).map(q => (q[0] | 0) + ',' + (q[1] | 0)).join(';') : pts.map(q => (q[0] | 0) + ',' + (q[1] | 0)).join(';');
  rimUpdate($('#cardRim'), pts, key, Math.min(dt, 0.1));
}
function lightTip() {
  const tip = $('#tip'); if (tip.hidden || !S.hover) return;
  const q = place(S.hover.lon, S.hover.lat, S.hover.km || 0);
  rimUpdate($('#tipRim'), q ? [q] : [], q ? (q[0] | 0) + ',' + (q[1] | 0) : '', null);
}
// keep painting while something eases or the light runs
let anim = 0;
function tick() {
  anim = 0;
  const pulse = S.sel?.kind === 'cable' && S.look.motion && !REDUCE;
  redraw();
  if (pulse || performance.now() < S.easeUntil) anim = requestAnimationFrame(tick);
}
function kick(ms = 900) { S.easeUntil = Math.max(S.easeUntil || 0, performance.now() + ms); if (!anim) anim = requestAnimationFrame(tick); }

// ---------- selection ----------
function select(it, fly) {
  S.sel = it;
  const card = $('#card');
  if (!it) { card.hidden = true; history.replaceState(null, '', location.pathname + location.search); redraw(); renderLists(); return; }
  S.selLight = lightOf(it);
  $('#cardBody').innerHTML = cardHtml(it);
  card.hidden = false;
  colourCard();
  rimOpen($('#cardRim'));
  if (fly) flyTo(it);
  renderLists(); kick(1200);
}
function colourCard() {
  if (!S.sel) return;
  const card = $('#card'), c = edgeRgbP(S.sel);
  rimColour(card, c);
  card.querySelector('.eyebrow .dot')?.style.setProperty('--c', c.join(','));
}
function flyTo(it) {
  let c = [it.lon, it.lat], z = Math.max(S.map.getZoom(), it.kind === 'sat' ? 1.4 : 4.2);
  if (it.kind === 'cable') { const net = buildNet(it.ci); const xs = net.nodes; let lo = 0, la = 0; for (const n of xs) { lo += n[0]; la += n[1]; } c = [lo / xs.length, la / xs.length]; z = 1.6; }
  if (it.kind === 'sat') { z = it.cls === 'LEO' ? 1.5 : 0.5; c = [it.lon + 25, it.lat > 0 ? it.lat - 32 : it.lat + 32]; }   // off its track, so the orbit shows as a ring, not edge-on
  if (it.area && it.ring?.length) c = centroid(it.ring);
  const free = freePad();
  S.map[S.look.motion && !REDUCE ? 'flyTo' : 'jumpTo']({center: c, zoom: z, padding: free, duration: 1400, essential: false});
}
function freePad() {
  const w = innerWidth;
  if (w <= 900) return {top: 60, bottom: Math.round(innerHeight * 0.5), left: 0, right: 0};
  return {top: 60, bottom: 70, left: w > 1180 ? 304 : 0, right: 368};
}

// ---------- hit testing ----------
const SYM = ['sym-news', 'sym-disasters', 'sym-outages', 'sym-quakes', 'sym-launches', 'sym-front', 'sym-frontpts', 'sym-unrest', 'sym-leaders', 'sym-carriers', 'sym-spikes'];
function hit(x, y) {
  let best = null, bd = 1e9;
  for (const d of drawn) { const e = Math.hypot(d.x - x, d.y - y); if (e < d.r && e < bd) { bd = e; best = d.it; } }
  if (best) return best;
  const m = S.map, vis = l => m.getLayer(l) && m.getLayoutProperty(l, 'visibility') !== 'none';
  const f = m.queryRenderedFeatures([[x - 7, y - 7], [x + 7, y + 7]], {layers: SYM.filter(vis)});
  if (f.length) {
    let b = null, bd2 = 1e9;
    for (const ft of f) { const it = S.items.get(ft.properties.id); if (!it) continue; const q = m.project([it.lon, it.lat]); const e = Math.hypot(q.x - x, q.y - y); if (e < bd2) { bd2 = e; b = it; } }
    if (b) return b;
  }
  const lines = m.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], {layers: ['cables'].filter(vis)});
  if (lines.length) return S.items.get(lines[0].properties.id);
  const areas = m.queryRenderedFeatures([x, y], {layers: ['as-fill', 'gps', 'front-fill'].filter(vis)});
  for (const a of areas) { if (a.layer.id === 'front-fill') return S.items.get('front:all'); const it = S.items.get(a.properties.id); if (it) return it; }
  return null;
}
let hoverReq = 0, hx = 0, hy = 0;
function onHover() {
  hoverReq = 0;
  const it = S.map.isMoving() ? null : hit(hx, hy), tip = $('#tip');
  if (it !== S.hover) {
    S.hover = it;
    S.map.getCanvas().style.cursor = it ? 'pointer' : '';
    if (it) { $('#tipc').innerHTML = tipHtml(it); tip.hidden = false; rimColour(tip, edgeRgbP(it)); rimOpen($('#tipRim')); } else tip.hidden = true;
    redraw();
  }
  if (it) { const w = tip.offsetWidth, h = tip.offsetHeight; let x = hx + 16, y = hy + 16; if (x + w > innerWidth - 8) x = hx - w - 16; if (y + h > innerHeight - 8) y = hy - h - 16; tip.style.left = x + 'px'; tip.style.top = y + 'px'; }
}

// ---------- panels ----------
function rowHtml(it, n, meta) {
  return `<div class="row${S.sel === it ? ' on' : ''}" data-id="${esc(it.id)}">${glyphSvg(it.g, palP(it.k))}<div class="t">${esc(it.title)}</div><div class="n tn">${n ?? ''}</div><div class="m">${meta}</div></div>`;
}
function renderSignals() {
  const its = [...S.items.values()];
  const grp = (t, rows) => rows.length ? `<div class="grp">${t}</div>` + rows.join('') : '';
  const sp = its.filter(i => i.kind === 'spike').map(i => rowHtml(i, i.raw.outlets, `${esc((i.raw.story_words || []).join(' '))} · ${i.raw.story_headlines} headlines · ${ago(i.raw.first)}`));
  const un = its.filter(i => i.kind === 'unrest').sort((a, b) => b.w - a.w).slice(0, 9).map(i => rowHtml(i, i.raw.outlets, `${esc(i.raw.action)} · ${ago(i.raw.last)}`));
  const qk = its.filter(i => i.kind === 'quake' && i.raw.mag >= 5).sort((a, b) => b.t - a.t).map(i => rowHtml(i, 'M' + num(i.raw.mag, 1), `${ago(i.raw.time)} · depth ${num(i.raw.depth_km)} km`));
  const ln = its.filter(i => i.kind === 'launch' && i.state === 'live').sort((a, b) => a.t - b.t).slice(0, 4).map(i => rowHtml(i, '', `${esc(i.raw.provider)} · in ${fmtIn(i.t - S.t)}`));
  $('#siglist').innerHTML = grp('Breaking', sp) + grp('Fighting and protests, 24 h · outlets', un) + grp('Earthquakes M5+', qk) + grp('Launches coming up', ln);
}
const fmtIn = s => s < 3600 ? Math.round(s / 60) + ' min' : s < 172800 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' days';
function renderWatch() {
  const s = S.snap, f = s.feeds, rows = [];
  const w = (st, t, v, m, id) => rows.push(`<div class="w${st === 'dead' ? ' dead' : ''}" ${id ? `data-id="${esc(id)}"` : ''}><span class="dot" style="--c:var(--${STATE[st]})"></span><div class="t">${t}</div><div class="v tn">${v}</div><div class="m">${m}</div></div>`);
  const fr = s.front; w('danger', 'Front line, Ukraine', num(fr.occupied_km2) + ' km²', `occupied · ${(fr.occupied_km2 - fr.week.occupied_km2 >= 0 ? '+' : '') + num(fr.occupied_km2 - fr.week.occupied_km2)} km² since ${dayStr(fr.week.time)} · DeepState`, 'front:all');
  const on = [...S.items.values()].filter(i => i.kind === 'outage' && i.state === 'danger').length; w('danger', 'Internet outages', on + ' ongoing', `country level · ${feedLine('outages')}`);
  const av = (s.airspace.zones || []).filter(z => z.level === 'avoid').length; w('danger', 'Airspace to avoid', av + ' bulletins', `EASA and FAA · ${(s.airspace.tfrs || []).length} US restrictions`);
  const cf = C.filter(c => c.f?.state === 'problem'); if (cf.length) w('danger', 'Cable problems', cf.length, cf.map(c => esc(c.n.replace(/ \(.*/, ''))).join(', ') + ' · SubTel Forum', 'cb:' + cf[0].id);
  w('late', 'US carriers and amphibs', (s.usni.ships || []).length + ' placed', `USNI tracker of ${dayStr(s.usni.published)}: late, no edition since`);
  const gh = s.gps.features.filter(x => x.properties.level === 'high').length; w('late', 'GPS interference', gh + ' hexagons', `over 10 % of aircraft · GPSJAM, ${esc(s.gps.day)}`);
  const cfd = f.cf_radar; w('dead', 'Internet hijacks', 'dead', `Cloudflare Radar answered nothing since ${dayStr(cfd?.data_time || cfd?.fetched || s.t)}: no token on this server`);
  for (const n of ['aircraft_world', 'satellites']) if (f[n] && f[n].state === 'failing') w('dead', esc(f[n].layer), 'failing', `${esc(f[n].source)} · ${esc(f[n].error || '')} · last good ${ago(f[n].data_time || f[n].fetched)}`);
  $('#watchlist').innerHTML = rows.join('');
}
function renderMarkets() {
  const m = S.snap.markets.quotes || [], c = S.snap.crypto.bitcoin, fx = S.snap.fx, kp = S.snap.kp;
  const pct = q => { const d = (q.price - q.previous_close) / q.previous_close * 100; return `<span class="${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '+' : ''}${num(d, 2)} %</span>`; };
  const rows = m.map(q => `<tr><td>${esc(q.name)}</td><td class="tn">${num(q.price, q.price < 10 ? 4 : 2)}</td><td class="tn">${pct(q)}</td></tr>`);
  if (c) rows.push(`<tr><td>Bitcoin</td><td class="tn">$${num(c.usd)}</td><td class="tn"><span class="${c.usd_24h_change >= 0 ? 'up' : 'dn'}">${c.usd_24h_change >= 0 ? '+' : ''}${num(c.usd_24h_change, 2)} %</span></td></tr>`);
  if (kp) rows.push(`<tr><td>Geomagnetic Kp</td><td class="tn">${num(kp.kp, 2)}</td><td class="tn" style="color:var(--ink3)">${ago(kp.kp_time)}</td></tr>`);
  $('#mk').innerHTML = `<table>${rows.join('')}</table><div class="src">Yahoo (unofficial, delayed), CoinGecko, NOAA SWPC. ECB rates of ${esc(fx.date)}: USD ${num(fx.rates.USD, 4)}, INR ${num(fx.rates.INR, 2)}.</div>`;
  $('#mkage').textContent = 'delayed';
}
function inView() {
  const b = S.map.getBounds(), its = [], cnt = {};
  const inside = (lo, la) => { const q = place(lo, la, 0); return q && q[0] > 0 && q[1] > 60 && q[0] < innerWidth && q[1] < innerHeight; };
  for (const it of S.items.values()) {
    const l = S.layers[it.layer]; if (!l?.on || it.kind === 'cable' || (it.minzoom && S.map.getZoom() < it.minzoom)) continue;
    if (!inside(it.lon, it.lat)) continue;
    cnt[it.layer] = (cnt[it.layer] || 0) + 1;
    if (['unrest', 'quake', 'spike', 'outage', 'disaster', 'launch', 'carrier', 'leader'].includes(it.kind) || (it.kind === 'aircraft' && (it.mil || it.vip)) || it.sanc || (it.kind === 'front' && it.sub === 'change')) its.push(it);
  }
  const score = it => (it === S.sel ? 1e9 : 0) + ({spike: 900, unrest: 300 + (it.w || 0), front: 400, quake: 200 + (it.w || 0) * 20, carrier: 250, outage: 150, disaster: 120, launch: 100, leader: 90}[it.kind] || (it.vip ? 160 : it.sanc ? 170 : 60));
  its.sort((a, b) => score(b) - score(a));
  $('#ivsub').textContent = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${num(n)} ${S.layers[k].t.toLowerCase().split(',')[0]}`).join(' · ');
  $('#ivlist').innerHTML = its.slice(0, 40).map(it => rowHtml(it, it.kind === 'unrest' ? it.raw.outlets : it.kind === 'quake' ? 'M' + num(it.raw.mag, 1) : '', esc(lineOf(it)))).join('') || '<div class="grp">Nothing of note in view.</div>';
}
function lineOf(it) {
  const r = it.raw;
  switch (it.kind) {
    case 'aircraft': return `${glyphName(it.g)} · ${r.alt != null ? (typeof r.alt === 'string' ? r.alt : 'FL' + Math.round(r.alt / 100)) : ''}${it.vip ? ' · ' + (r.vip.tags || []).slice(0, 2).join(', ') : ''}`;
    case 'ship': return `${r.k || 'ship'} · sanctioned`;
    case 'unrest': return `${r.action} · ${ago(r.last)}`;
    case 'quake': return `${ago(r.time)} · ${r.place}`;
    case 'spike': return `Breaking · ${(r.story_words || []).join(' ')}`;
    case 'outage': return `Internet outage · ${it.state === 'danger' ? 'ongoing' : 'ended'}`;
    case 'disaster': return `${r.kind}${r.level ? ' · ' + r.level.toLowerCase() + ' alert' : ''}`;
    case 'launch': return `${r.provider} · ${it.t > S.t ? 'in ' + fmtIn(it.t - S.t) : 'launched'}`;
    case 'carrier': return r.placed === 'port' ? 'in port' : 'approximate, ' + r.region;
    case 'front': return `${ago(r.time)} · DeepState`;
    case 'leader': return r.place.place;
    default: return '';
  }
}
function renderTiles() {
  const f = S.snap.feeds;
  $('#tiles').innerHTML = LAYERS.map(l => {
    const fd = f[l.feed] || {}, st = fd.state === 'ok' ? 'live' : fd.state === 'late' ? 'late' : fd.state === 'failing' || l.id === 'hijacks' ? 'dead' : 'late';
    const age = l.id === 'hijacks' ? 'dead since ' + dayStr(fd.data_time || fd.fetched || S.snap.t) : fd.data_time || fd.fetched ? ago(fd.data_time || fd.fetched) : fd.state || '';
    return `<button class="lt${l.on ? '' : ' off'}" data-layer="${l.id}" title="${esc(l.t)}: ${esc(fd.source || '')}${fd.note ? ' · ' + esc(fd.note) : ''}"><div class="top">${glyphSvg(l.g, palP(l.k), 16)}<b class="tn">${num(l.n)}</b><i class="dot" style="--c:var(--${STATE[st]})"></i></div><div class="nm">${esc(l.t)}</div><div class="ag">${esc(age)}</div></button>`;
  }).join('');
}
function renderKey() {
  const ink = 'currentColor', c = rgbVar('blue');
  const sw = (svg, t) => `<span class="k">${svg}${t}</span>`;
  const taper = `<svg width="34" height="10" viewBox="0 0 34 10"><defs><linearGradient id="kt"><stop offset="0" stop-color="rgb(${c})" stop-opacity=".15"/><stop offset="1" stop-color="rgb(${c})"/></linearGradient></defs><path d="M1 4.75Q17 4 33 3.2V6.8Q17 6 1 5.25Z" fill="url(#kt)"/></svg>`;
  const dash = `<svg width="30" height="10" viewBox="0 0 30 10"><path d="M1 5H29" stroke="rgb(${c})" stroke-width="1" stroke-dasharray="3 3"/></svg>`;
  const hair = `<svg width="30" height="10" viewBox="0 0 30 10"><path d="M1 5H29" stroke="${ink}" stroke-opacity=".45" stroke-width=".8"/></svg>`;
  const light = `<svg width="30" height="10" viewBox="0 0 30 10"><defs><linearGradient id="kl"><stop offset="0" stop-color="rgb(${c})" stop-opacity="0"/><stop offset="1" stop-color="rgb(${c})"/></linearGradient></defs><path d="M1 5L27 4.2V5.8Z" fill="url(#kl)"/><circle cx="27" cy="5" r="2.4" fill="rgb(${c})"/></svg>`;
  const states = ['live', 'danger', 'ok', 'late', 'dead'].map(s => `<span class="k"><span class="dot" style="--c:var(--${STATE[s]})"></span>${STATE_WORD[s]}</span>`).join('');
  $('#key').innerHTML = '<div class="hair"></div>' + sw(taper, 'where it has been') + sw(dash, 'ahead, stated or computed') + sw(hair, 'structure') + sw(light, 'light, computed') + states;
}
function renderLists() { renderSignals(); renderWatch(); inView(); }
function renderAll() { renderLists(); renderMarkets(); renderTiles(); renderKey(); renderViews(); feedPill(); clock(); }

// ---------- views ----------
const VIEWS = [
  ['Europe', {center: [16, 47.5], zoom: 3.3, pitch: 0, bearing: 0}],
  ['Whole Earth', {center: [30, 20], zoom: 0.9, pitch: 0, bearing: 0}],
  ['Ukraine front', {center: [36.8, 48.2], zoom: 5.4, pitch: 35, bearing: 0}],
  ['Middle East', {center: [42, 28], zoom: 3.4, pitch: 0, bearing: 0}],
  ['Baltic ships', {center: [23.5, 59.8], zoom: 5.6, pitch: 40, bearing: -10}],
  ['Cables, Asia', {center: [95, 12], zoom: 2.1, pitch: 0, bearing: 0}],
];
function renderViews() {
  $('#views').innerHTML = '<div class="hair"></div>' + VIEWS.map(([n], i) => `<button data-view="${i}">${n}</button>`).join('');
}
function goView(i) {
  const [, v] = VIEWS[i];
  S.map[S.look.motion && !REDUCE ? 'flyTo' : 'jumpTo']({...v, padding: freePad(), duration: 1600});
  document.querySelectorAll('#views button').forEach((b, j) => b.classList.toggle('on', i === j));
}

// ---------- top bar ----------
function clock() {
  const t = S.snap.t, d = new Date(t * 1000);
  $('#clock').innerHTML = `<b class="tn">${hhmm(t)} UTC</b>${d.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'})} · frozen capture`;
}
function feedPill() {
  const f = Object.values(S.snap.feeds), c = {ok: 0, late: 0, failing: 0, other: 0};
  for (const x of f) c[x.state in c ? x.state : 'other']++;
  $('#feedpill').innerHTML = `<span class="dot" style="--c:var(--${c.failing ? 'rose' : 'green'})"></span><span class="tn">${c.ok} live</span><span class="lbl tn" style="color:var(--ink3)">· ${c.late} late · ${c.failing} failing · ${c.other} waiting or not set up</span>`;
}
function feedsSheet() {
  const f = S.snap.feeds, order = {failing: 0, late: 1, waiting: 2, ok: 3};
  const rows = Object.entries(f).sort((a, b) => (order[a[1].state] ?? 2) - (order[b[1].state] ?? 2) || a[1].layer.localeCompare(b[1].layer)).map(([n, x]) => {
    const st = x.state === 'ok' ? 'live' : x.state === 'failing' ? 'dead' : 'late';
    return `<tr><td><span class="dot" style="--c:var(--${STATE[st]});display:inline-block;margin-right:7px"></span>${esc(x.layer)}</td><td>${esc(x.source)}</td><td>${esc(x.state)}</td><td class="tn">${x.data_time || x.fetched ? ago(x.data_time || x.fetched) : '–'}</td><td>${esc(x.error || x.note || '')}</td></tr>`;
  }).join('');
  $('#heavyBody').innerHTML = `<div class="card-h"><h2>Feeds at the moment of the capture</h2><button class="x" data-act="closesheet" aria-label="Close">✕</button></div><p>Captured from World Watch's server in the cloud sandbox at ${hhmm(S.snap.t)} UTC, ${dayStr(S.snap.t)}. Some sources refuse this sandbox (OpenSky, part of CelesTrak) or have no key here (Cloudflare, aisstream, Windy): they are shown as they were, not fixed up.</p><div class="tbl"><table><tr><th>Layer</th><th>Source</th><th>State</th><th>Data age</th><th>Note</th></tr>${rows}</table></div>`;
  $('#heavy').hidden = false;
}

// ---------- options ----------
const OPTS = [
  ['scheme', 'Theme', [['dark', 'Dark', 'Graphite panels, dark globe, blue rim (the video)'], ['paper', 'Paper', 'Light panels, light globe, blue rim drawn darker'], ['porcelain', 'Porcelain', 'Light panels, dark globe on a white page (the icon)']]],
  ['mat', 'Panels', [['solid', 'Solid graphite', 'Opaque, as in the video; cheapest'], ['clear', 'See-through', 'About 76 % opaque, no blur; the map shows faintly, moving things stop at the panel edge'], ['blur', 'See-through with blur', 'Frosted; the costly one in Safari']]],
  ['edge', 'Card edge colour', [['state', 'By state', 'Blue live, rose danger, green restored, yellow late or notice, grey dead'], ['icon', "By the icon's colour", 'Each kind its own colour: aircraft grey-white, military ice, ships aqua, clashes rose…']]],
  ['wakes', 'Wakes', [['all', 'Everything that moves', 'Aircraft and ships draw the last 8 minutes, thin to full width'], ['sel', 'Selected only', 'Only the selected thing draws its path']]],
  ['motion', 'Motion', [[true, 'On', 'Edges light up and settle; the cable light runs'], [false, 'Off', 'Everything still (also with Reduce Motion)']]],
];
function renderOptions() {
  $('#optBody').innerHTML = OPTS.map(([k, t, opts]) => `<h4>${t}</h4><div class="seg">${opts.map(([v, n, d]) => `<button data-opt="${k}" data-v="${v}" class="${String(S.look[k]) === String(v) ? 'on' : ''}"><b>${n}</b>${d}</button>`).join('')}</div>`).join('')
    + `<p>These are the choices to make. The page remembers none of them; each reload starts on Dark, solid, by state.</p>`;
}
function setOpt(k, v) {
  if (k === 'motion') v = v === 'true';
  S.look[k] = v;
  const h = document.documentElement;
  if (k === 'scheme') { h.dataset.scheme = v; paintScheme(); renderAll(); }
  if (k === 'mat') h.dataset.mat = v;
  if (k === 'edge' || k === 'scheme') { colourCard(); if (S.hover) rimColour($('#tip'), edgeRgbP(S.hover)); }
  renderOptions(); kick(900); redraw();
}

// ---------- search ----------
let index = null;
function buildIndex() {
  index = [...S.items.values()].filter(it => !(it.kind === 'front' && it.sub === 'point') && it.kind !== 'gps').map(it => {
    const r = it.raw, extra = it.kind === 'aircraft' ? [r.r, r.h, r.ty] : it.kind === 'ship' ? [r.m, r.imo, r.dest] : it.kind === 'sat' ? [r.NORAD_CAT_ID] : it.kind === 'unrest' ? [r.place] : it.kind === 'news' ? [r.p] : [];
    return [it, [it.title, ...extra].filter(Boolean).join(' ').toLowerCase()];
  });
  for (let i = 0; i < LAND.length; i++) index.push([{landing: i, title: LAND[i][2]}, LAND[i][2].toLowerCase()]);
}
function search(q) {
  if (!index) buildIndex();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) { $('#qres').innerHTML = '<div class="grp">Type a callsign, a ship, a place, a cable or a landing station.</div>'; return; }
  const res = index.filter(([, s]) => words.every(w => s.includes(w))).slice(0, 60);
  const KIND = {aircraft: 'Aircraft', ship: 'Ships', sat: 'Satellites', cable: 'Cables', unrest: 'Protests and clashes', news: 'News places', quake: 'Earthquakes', launch: 'Launches', disaster: 'Disasters', outage: 'Outages', carrier: 'Carriers', airspace: 'Airspace', front: 'Front line', spike: 'Breaking', leader: 'Leaders'};
  const groups = {};
  for (const [it] of res) (groups[it.landing != null ? 'Cable landing stations' : KIND[it.kind] || 'Other'] ||= []).push(it);
  $('#qres').innerHTML = Object.entries(groups).map(([g, its]) => `<div class="grp">${g}</div>` + its.slice(0, 8).map(it => it.landing != null
    ? `<div class="row" data-landing="${it.landing}"><span></span><div class="t">${esc(it.title)}</div><div class="n"></div><div class="m">cables landing here</div></div>`
    : rowHtml(it, '', esc(lineOf(it) || (it.kind === 'cable' ? num(C[it.ci].km) + ' km drawn' : it.kind === 'sat' ? it.cls + ' · ' + num(it.km) + ' km' : '')))).join('')).join('') || '<div class="grp">Nothing in the capture matches.</div>';
}
function openPalette() { const p = $('#palette'); p.hidden = false; rimColour(p, stateRgb('live')); rimOpen($('#palRim')); $('#q').value = ''; search(''); $('#q').focus(); rimUpdate($('#palRim'), [[innerWidth / 2, 20]], 'top', null); }

// ---------- wiring ----------
function wire() {
  const m = S.map;
  m.on('mousemove', e => { hx = e.point.x; hy = e.point.y; if (!hoverReq) hoverReq = requestAnimationFrame(onHover); });
  m.getCanvas().addEventListener('mouseleave', () => { S.hover = null; $('#tip').hidden = true; redraw(); });
  m.on('click', e => { const it = hit(e.point.x, e.point.y); select(it, false); });
  m.on('moveend', () => { S.needView = true; redraw(); });
  m.on('movestart', () => { $('#tip').hidden = true; S.hover = null; });
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-id],[data-layer],[data-view],[data-act],[data-opt],[data-landing]'); if (!t) return;
    if (t.dataset.opt) return setOpt(t.dataset.opt, t.dataset.v);
    if (t.dataset.layer) { const l = S.layers[t.dataset.layer]; l.on = !l.on; applyLayers(); renderTiles(); inView(); if (S.sel && S.sel.layer === l.id && !l.on) select(null); return; }
    if (t.dataset.view) return goView(+t.dataset.view);
    if (t.dataset.landing) { const i = +t.dataset.landing; $('#palette').hidden = true; let cs = C.map((c, j) => j).filter(j => C[j].d?.landing?.some(x => x[0] === LAND[i][3])); if (!cs.length) cs = C.map((c, j) => j).filter(j => !C[j].d && buildNet(j).lands.some(l => l.li === i)); if (cs.length) { select(S.items.get('cb:' + C[cs[0]].id), true); } else S.map.flyTo({center: [LAND[i][0], LAND[i][1]], zoom: 5}); return; }
    if (t.dataset.id) { const it = S.items.get(t.dataset.id); if (it) { $('#palette').hidden = true; if (!S.layers[it.layer].on) { S.layers[it.layer].on = true; applyLayers(); renderTiles(); } select(it, true); } return; }
    const a = t.dataset.act;
    if (a === 'close') return select(null);
    if (a === 'closesheet') { $('#heavy').hidden = true; return; }
    if (a.startsWith('url:')) return window.open(a.slice(4), '_blank', 'noopener');
    if (a.startsWith('origin:')) { const li = +a.slice(7), net = buildNet(S.sel.ci); setOrigin(net, net.lands.find(l => l.li === li), null); const y = $('#cardBody').scrollTop; $('#cardBody').innerHTML = cardHtml(S.sel); $('#cardBody').scrollTop = y; colourCard(); kick(); return; }
    if (a === 'lands') { const net = buildNet(S.sel.ci); const b = new maplibregl.LngLatBounds(); for (const l of net.lands) b.extend([LAND[l.li][0], LAND[l.li][1]]); S.map.fitBounds(b, {padding: freePad(), maxZoom: 5}); return; }
    if (a === 'app') { toast('In the app this opens the real thing; this page is a frozen mock-up.'); return; }
  });
  $('#optbtn').onclick = () => { const p = $('#options'), open = p.hidden; p.hidden = !open; $('#optbtn').setAttribute('aria-expanded', open); if (open) { const b = $('#optbtn').getBoundingClientRect(); p.style.top = (b.bottom + 10) + 'px'; p.style.left = Math.max(12, Math.min(innerWidth - 372, b.right - 360)) + 'px'; renderOptions(); rimColour(p, stateRgb('live')); rimOpen($('#optRim')); rimUpdate($('#optRim'), [[b.left + b.width / 2, b.top + b.height / 2]], 'btn', null); } };
  $('#heavybtn').onclick = () => { $('#heavy').hidden ? openHeavy() : ($('#heavy').hidden = true); };
  $('#feedpill').onclick = feedsSheet;
  $('#search').onclick = openPalette;
  $('#q').oninput = e => search(e.target.value);
  $('#zin').onclick = () => m.zoomIn(); $('#zout').onclick = () => m.zoomOut();
  $('#proj').onclick = () => { const g = m.getProjection()?.type === 'globe'; m.setProjection({type: g ? 'mercator' : 'globe'}); redraw(); };
  document.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement !== $('#q')) { e.preventDefault(); openPalette(); }
    if (e.key === 'Escape') { if (!$('#palette').hidden) $('#palette').hidden = true; else if (!$('#options').hidden) $('#optbtn').click(); else if (!$('#heavy').hidden) $('#heavy').hidden = true; else select(null); }
  });
  addEventListener('resize', () => { redraw(); });
}
let toastT = 0;
function toast(t) { let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'pnl'; document.body.append(el); } el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 2600); }

// ---------- start ----------
async function start() {
  // the look can be set from the address too (?scheme=paper&mat=clear&edge=icon&wakes=sel&motion=off)
  const qs = new URLSearchParams(location.search);
  for (const [k, ok] of [['scheme', ['dark', 'paper', 'porcelain']], ['mat', ['solid', 'clear', 'blur']], ['edge', ['state', 'icon']], ['wakes', ['all', 'sel']]]) if (ok.includes(qs.get(k))) S.look[k] = qs.get(k);
  if (qs.get('motion') === 'off') S.look.motion = false;
  document.documentElement.dataset.scheme = S.look.scheme; document.documentElement.dataset.mat = S.look.mat;
  const [G, land, cj, lj, snap] = await Promise.all(FILES.map(f => load(f[0])));
  S.G = G; S.land = land; S.snap = snap; S.t = snap.t;
  $('#ldtxt').textContent = 'Building the globe…';
  initGlyphs(G); initCables(cj, lj);
  prep();
  await buildMap();
  wire(); renderAll();
  // start on a military aircraft with a long path over Europe
  const len = a => { let d = 0; for (let i = 1; i < a.trail.length; i++) d += hav(a.trail[i - 1][0], a.trail[i - 1][1], a.trail[i][0], a.trail[i][1]); return d; };
  const pick = S.moving.mil.filter(a => !a.vip && a.lon > -10 && a.lon < 35 && a.lat > 38 && a.lat < 62).sort((a, b) => len(b) - len(a))[0] || S.moving.mil[0];
  const q = new URLSearchParams(location.search).get('sel');
  const first = q && S.items.get(q) || pick;
  select(first, false);
  S.map.jumpTo({center: [first.lon - 1.5, first.lat + 0.6], zoom: 4.6, padding: freePad()});
  $('#loader').classList.add('gone');
  setTimeout(() => $('#loader').remove(), 700);
  window.BB = {S, stats, select, setOpt, goView, draw, orbitPath, rimStats, dbg, place};
}
start().catch(e => { console.error(e); const d = document.createElement('div'); d.className = 'err pnl'; d.textContent = 'The mock-up could not start: ' + e.message; document.body.append(d); });
