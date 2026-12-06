import json, time, httpx, sys
from worldwatch import cablefaults, config
OUT = sys.argv[1]
c = httpx.Client(timeout=30, follow_redirects=True, headers={"User-Agent": config.USER_AGENT})
cab = c.get("https://www.submarinecablemap.com/api/v3/cable/all.json").json()
items = []
for page in (1, 2, 3):
    r = c.get(cablefaults.RSS, params={"paged": page} if page > 1 else None)
    got = cablefaults.parse_rss(r.text); items += got
    print("page", page, len(got), r.status_code)
    if not got or min(i["time"] for i in got) < time.time() - 60 * 86400: break
    time.sleep(2)
items = [i for i in items if i["time"] >= time.time() - 60 * 86400]
flagged = cablefaults.flag(items, cab)
json.dump({"read": time.time(), "headlines": len(items), "cables": flagged}, open(OUT, "w"))
for k, v in flagged.items(): print(k, v["state"], v["name"], [(i["source"], time.strftime("%d %b", time.gmtime(i["time"])), i["title"][:70]) for i in v["items"]][:2])
