"""Routes of the Sources page (/feeds): what the collector log says about each feed over the last 24 hours, one
feed's newest tries, and which optional keys this server has. Read-only.

Keys: only whether a key is present (file or environment variable) ever leaves this module, never its value."""
import asyncio
import os
import time
from pathlib import Path

from starlette.responses import JSONResponse
from starlette.routing import Route

from . import ais, config, db
from .feeds import FEEDS

DAY = 86400
KEPT = 7 * DAY                 # db.log_fetch deletes older rows

# How a feed is fetched. Timed feeds write every try to the collector log. A feed without a fetch function is
# either asked on request (its tries are counted in memory, not logged) or the aisstream live stream.
STREAMS = {"ships_world"}
EXTRA = {"windy": "request"}   # added by web.status(), not in FEEDS: asked for the area on screen only
KIND = {f.name: ("timer" if f.fetch else "stream" if f.name in STREAMS else "request") for f in FEEDS} | EXTRA
STALE = {f.name: f.stale_after for f in FEEDS}

# (name, file in the data folder, environment variable, what it unlocks, how the server reads it)
KEYS = [
    ("aisstream.io", "aisstream-key.txt", "WW_AISSTREAM_KEY", "Ships worldwide", ais.key),
    ("Cloudflare Radar", "cloudflare-token.txt", "WW_CLOUDFLARE_TOKEN", "Hijacks, route leaks, outage notes", config.cloudflare_token),
    ("OpenSanctions", "opensanctions-key.txt", "WW_OPENSANCTIONS_KEY", "Sanctions check in dossiers", config.opensanctions_key),
    ("Windy", "windy-key.txt", "WW_WINDY_KEY", "Public webcams worldwide", config.windy_key),
    ("Brave Search", "brave-key.txt", "WW_BRAVE_KEY", "Ship photos (VesselFinder)", config.brave_key),
    ("GitHub", "github-token.txt", "WW_GITHUB_TOKEN", "Investigate: 5,000 GitHub requests an hour, not 60", config.github_token),
    ("Contact address", "contact.txt", "WW_CONTACT", "Aircraft photos (planespotters.net asks for one)", config.contact),
]


def _home(p: Path) -> str:
    """The data folder as the owner would type it: ~/worldwatch-data on the M1, ~/OSINT_Dashboard/data here."""
    s, h = str(p), str(Path.home())
    return "~" + s[len(h):] if s == h or s.startswith(h + os.sep) else s


def _keys() -> list[dict]:
    out = []
    for name, file, env, unlocks, read in KEYS:
        try:
            present, problem = bool(read()), None      # the value is dropped right here
        except OSError:
            present, problem = False, "the file is there but could not be read"
        out.append({"name": name, "file": file, "env": env, "unlocks": unlocks, "set": present, "key": file != "contact.txt",
                    "via": ("environment" if os.environ.get(env, "").strip() else "file") if present else None, "problem": problem})
    return out


def _day_counts(since: float):
    with db._lock:
        c = db.conn()
        # INDEXED BY: without statistics the planner walks the whole (feed, started) index to group by feed;
        # the started index reads only the last day
        rows = c.execute("SELECT feed, COUNT(*), SUM(ok), SUM(bytes) FROM fetches INDEXED BY fetches_started "
                         "WHERE started > ? GROUP BY feed", (since,)).fetchall()
        oldest = c.execute("SELECT MIN(started) FROM fetches").fetchone()[0]
    return rows, oldest


async def sources(request):
    now = time.time()
    rows, oldest = await asyncio.to_thread(_day_counts, now - DAY)
    seen = {r[0]: r for r in rows}
    feeds = {}
    for name, kind in KIND.items():
        r = seen.get(name) or (name, 0, 0, 0)
        feeds[name] = {"tries": r[1], "ok": r[2] or 0, "failed": r[1] - (r[2] or 0), "bytes": r[3] or 0,
                       "kind": kind, "stale_after": STALE.get(name)}
    body = {"now": now, "window": DAY, "kept": KEPT, "oldest": oldest, "feeds": feeds,
            "totals": {"tries": sum(r[1] for r in rows), "bytes": sum(r[3] or 0 for r in rows)},
            "keys": _keys(), "data_dir": _home(config.DATA)}
    return JSONResponse(body, headers={"Cache-Control": "no-store"})


def _tries(feed: str, n: int):
    with db._lock:
        c = db.conn()
        rows = c.execute("SELECT started, ms, ok, bytes, items, data_time, error FROM fetches WHERE feed = ? "
                         "ORDER BY started DESC LIMIT ?", (feed, n)).fetchall()
        total = c.execute("SELECT COUNT(*) FROM fetches WHERE feed = ?", (feed,)).fetchone()[0]
    return rows, total


async def tries(request):
    feed = request.path_params["feed"]
    if feed not in KIND:
        return JSONResponse({"error": "no such feed"}, status_code=404)
    try:
        n = max(1, min(50, int(request.query_params.get("n", 20))))
    except ValueError:
        n = 20
    rows, total = await asyncio.to_thread(_tries, feed, n)
    return JSONResponse({"now": time.time(), "feed": feed, "kind": KIND[feed], "kept": KEPT, "total": total,
                         "tries": [{"started": r[0], "ms": r[1], "ok": bool(r[2]), "bytes": r[3], "items": r[4],
                                    "data_time": r[5], "error": r[6]} for r in rows]},
                        headers={"Cache-Control": "no-store"})


routes = [
    Route("/api/sources", sources),
    Route("/api/sources/{feed}/tries", tries),
]
