"""Freeze one moment of World Watch's live data into snap.json for the Backbone mock-up."""
import json, time, urllib.request, sys, ast, math
B = 'http://127.0.0.1:8710'
SP = sys.argv[1]
def get(p, timeout=60):
    return json.load(urllib.request.urlopen(B + p, timeout=timeout))
def feed(n): return get('/api/data/' + n)['payload']
R = lambda x, n=3: None if x is None else round(x, n)
now = time.time()
st = get('/api/status')
feeds = {}
for f in (st.get('feeds') or st.get('states') or []):
    pass
# /api/status shape
raw = st['feeds'] if 'feeds' in st else st
for k, v in (raw.items() if isinstance(raw, dict) else [(x['name'], x) for x in raw]):
    feeds[k] = {x: v.get(x) for x in ('layer', 'source', 'home', 'state', 'fetched', 'data_time', 'data_label', 'items', 'note', 'error', 'interval', 'limit_note')}
snap = {'t': now, 'feeds': feeds}

# aircraft: military (with trails), near Munich (with trails), three live areas (with trails, kept by the server)
vip = feed('vip_aircraft')['aircraft']
def ac(a, trails=True):
    o = {'h': a['hex'], 'f': (a.get('flight') or '').strip(), 'r': a.get('reg') or '', 'ty': a.get('type') or '', 'c': a.get('category') or '',
         'lo': R(a['lon'], 4), 'la': R(a['lat'], 4), 'alt': a.get('alt_ft'), 'gs': R(a.get('gs_kt'), 0), 'trk': R(a.get('track'), 0),
         'sq': a.get('squawk'), 'seen': R(a.get('seen_pos_s'), 1), 'mil': bool(a.get('military')), 'nacp': a.get('nac_p')}
    if a['hex'] in vip: o['vip'] = {k: vip[a['hex']].get(k) for k in ('reg', 'operator', 'type', 'category', 'tags')}
    if trails:
        try:
            pts = get('/api/trail/' + a['hex'])['points']
            o['tr'] = [[round(p[0]), R(p[1], 4), R(p[2], 4), p[3] if len(p) > 3 else None] for p in pts]
        except Exception: o['tr'] = []
    return o
mil = feed('aircraft_military')['aircraft']
near = feed('aircraft_near')['aircraft']
seen = set()
snap['mil'] = []
for a in mil:
    if a.get('lat') is None: continue
    seen.add(a['hex']); snap['mil'].append(ac(a))
areas = []
for lat, lon, r in [(48.6, 10.0, 250), (51.5, 0.5, 250), (50.8, 25.0, 250)]:
    d = get(f'/api/aircraft/area?lat={lat}&lon={lon}&r={r}')
    areas.append({'lat': lat, 'lon': lon, 'r': r, 't': d.get('data_time')})
    for a in d['aircraft']:
        if a['hex'] in seen or a.get('lat') is None: continue
        seen.add(a['hex']); snap.setdefault('live', []).append(ac(a))
for a in near:
    if a['hex'] in seen or a.get('lat') is None: continue
    seen.add(a['hex']); snap['live'].append(ac(a))
snap['areas'] = areas

# ships with the positions recorded while this mock-up was made
ships = feed('ships')
try: tracks = json.load(open(SP + '/bb/shiptracks.json'))
except Exception: tracks = {}
snap['ships'] = [{'m': s['mmsi'], 'n': s.get('name') or '', 'k': s.get('kind') or '', 'lo': R(s['lon'], 4), 'la': R(s['lat'], 4), 'sp': s.get('speed_kn'),
                  'co': s.get('course'), 'hd': s.get('heading'), 't': round(s['time']), 'imo': s.get('imo'), 'dest': s.get('destination') or '',
                  'cs': s.get('callsign') or '', 'dr': s.get('draught_m'), 'tr': tracks.get(str(s['mmsi']), [])} for s in ships['ships']]
try: snap['sanctioned'] = get('/api/sanctioned/live')
except Exception as e: snap['sanctioned'] = {'error': str(e)}

snap['quakes'] = feed('quakes')['quakes']
u = feed('unrest')
for gr in u['groups']:
    arts = sorted(gr.get('articles') or [], key=lambda a: (not a.get('title'), -(a.get('time') or 0)))
    gr['n_articles'] = len(arts); gr['articles'] = [{k: a.get(k) for k in ('url', 'outlet', 'time', 'title')} for a in arts[:8]]
snap['unrest'] = u['groups']
n = feed('news')
snap['news'] = [{'p': p['place'], 'lo': R(p['lon'], 3), 'la': R(p['lat'], 3), 'o': p['outlets'], 'last': p.get('last'),
                 'a': [[x.get('title') if isinstance(x, dict) else x[0], (x.get('outlet') or x.get('source')) if isinstance(x, dict) else None] for x in (p.get('articles') or [])[:4]]}
                for p in n['places']]
snap['news_meta'] = {k: n[k] for k in ('newest', 'oldest', 'files', 'window_h')}
snap['outages'] = feed('outages')['events']
snap['faults'] = feed('cable_faults')['cables']
fr = feed('front_ukraine')
snap['front'] = {'areas': [{'kind': a['kind'], 'name': a['name'], 'tag': a['tag'], 'rings': [[[R(x, 3), R(y, 3)] for x, y in ring] for ring in a['rings']]} for a in fr['areas']],
                 'changes': fr['changes'], 'occupied_km2': fr['occupied_km2'], 'week': fr['week'], 'update': fr['update'],
                 'points': [p for p in fr['points'] if p['kind'] in ('direction', 'unit', 'airfield', 'hq')][:400]}
g = feed('gps'); snap['gps'] = {'day': g['day'], 'features': g['features']}
asp = feed('airspace'); snap['airspace'] = asp
snap['launches'] = feed('launches')['launches']
snap['gdacs'] = feed('gdacs')['events']; snap['eonet'] = feed('eonet')['events']
rs = feed('recon_sats'); sa = feed('satellites')
snap['sats'] = {'omm': sa['omm'], 'families': sa.get('families'), 'recon': rs['omm'], 'manoeuvres': rs['manoeuvres']}
snap['usni'] = feed('usni_fleet')
cf = feed('cf_radar'); snap['cf'] = {'hijacks': cf['hijacks'], 'leaks': cf['leaks'][:40]}
snap['markets'] = feed('markets'); snap['crypto'] = feed('crypto'); snap['fx'] = feed('fx')
sw = feed('space_weather'); snap['kp'] = {'kp': sw['kp'], 'kp_time': sw['kp_time'], 'hist': sw['kp_history']}
for k, p in [('hotspots', '/api/hotspots'), ('spikes', '/api/news/spikes'), ('leaders', '/api/people/today'), ('patterns', '/api/aircraft/patterns')]:
    try: snap[k] = get(p, 120)
    except Exception as e: snap[k] = {'error': str(e)}
# country centres (hijack arcs, outages) from the app's own table
cg = json.load(open('/home/user/OSINT_Dashboard/data/countries-geo.json'))
snap['cc'] = {c['iso']: [round(v, 2) for v in (c['label'] if isinstance(c['label'], list) else ast.literal_eval(c['label']))] + [c['name']] for c in cg['countries'] if c.get('label')}
json.dump(snap, open(SP + '/bb/page/snap.json', 'w'), separators=(',', ':'))
print('ok', {k: (len(v) if isinstance(v, (list, dict)) else v) for k, v in snap.items() if k not in ('t',)})
