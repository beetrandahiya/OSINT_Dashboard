import json, time, urllib.request, sys
out = sys.argv[1]
tracks = {}
try: tracks = json.load(open(out))
except Exception: pass
while True:
    try:
        d = json.load(urllib.request.urlopen('http://127.0.0.1:8710/api/data/ships', timeout=20))
        for s in d['payload']['ships']:
            k = str(s['mmsi']); t = tracks.setdefault(k, [])
            p = [round(s['time']), round(s['lon'], 5), round(s['lat'], 5)]
            if not t or t[-1][0] != p[0]: t.append(p)
        json.dump(tracks, open(out + '.tmp', 'w')); import os; os.replace(out + '.tmp', out)
    except Exception as e:
        print('err', e, flush=True)
    time.sleep(60)
