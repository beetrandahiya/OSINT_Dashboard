import json, time, urllib.request
AREAS = [(48.6, 10.0, 250), (51.5, 0.5, 250), (50.8, 25.0, 250)]   # southern Germany, London, Poland/Ukraine border
while True:
    for lat, lon, r in AREAS:
        try:
            urllib.request.urlopen(f'http://127.0.0.1:8710/api/aircraft/area?lat={lat}&lon={lon}&r={r}', timeout=30).read()
        except Exception as e:
            print('err', lat, lon, e, flush=True)
        time.sleep(6)
    time.sleep(12)
