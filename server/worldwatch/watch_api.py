"""Routes for search (/api/find), what is inside a shape (/api/area), saved shapes and watch areas (/api/shapes) and
their alerts (/api/alerts), plus the once-a-minute check of the watched areas. See index.py and watch.py."""
from __future__ import annotations

import asyncio
import json
import time
from urllib.parse import urlsplit

from starlette.responses import JSONResponse
from starlette.routing import Route

from . import config
from . import index as ix
from .watch import Store

CHECK_EVERY = 60
MAX_BODY = 64_000


def _refuse(request, write: bool):
    """Other websites may neither read nor change these: Origin (or Referer) must be absent or this page's own, and a
    change must be JSON with our X-WW header (a cross-site form cannot add either without a preflight we never grant)."""
    host = request.headers.get("host", "")
    src = request.headers.get("origin") or request.headers.get("referer")
    if src is not None and (src == "null" or urlsplit(src).netloc.lower() != host.lower()):
        return JSONResponse({"error": "Only World Watch's own pages may ask this."}, status_code=403)
    if write:
        ctype = request.headers.get("content-type", "").split(";")[0].strip().lower()
        if request.headers.get("x-ww") != "1" or (request.method == "POST" and ctype != "application/json"):
            return JSONResponse({"error": "Only World Watch's own pages may ask this."}, status_code=403)
    return None


async def _body(request) -> dict:
    raw = await request.body()
    if len(raw) > MAX_BODY:
        raise ValueError("The request is too large.")
    d = json.loads(raw or b"{}")
    if not isinstance(d, dict):
        raise ValueError("Expected a JSON object.")
    return d


def make(collector, ais, derived):
    """derived: async () -> {"spikes": [...], "hotspots": [...]}, the computed layers web.py keeps."""
    store = Store(config.DATA / "watch.db")
    extras = {"v": {}}
    index = ix.Index(collector, ais, lambda: extras["v"])
    lock = asyncio.Lock()
    state = {"checked": None, "error": None, "took": None}

    async def fresh():
        try:
            extras["v"] = await derived()
        except Exception:
            pass

    def guarded(fn, write=False):
        async def wrapped(request):
            bad = _refuse(request, write or request.method not in ("GET", "HEAD"))
            if bad:
                return bad
            try:
                return await fn(request)
            except ValueError as e:
                return JSONResponse({"error": str(e)}, status_code=400)
        return wrapped

    async def find(request):
        q = request.query_params.get("q", "").strip()[:80]
        if len(q) < 2:
            return JSONResponse({"results": [], "counts": {}, "total": 0})
        await fresh()
        async with lock:
            out = await asyncio.to_thread(index.find, q)
        return JSONResponse(out, headers={"Cache-Control": "no-store"})

    async def area(request):
        d = await _body(request)
        shape = ix.valid_shape(d.get("shape"))
        if not shape or shape["type"] == "line":
            raise ValueError("Draw a circle or an area first.")
        await fresh()
        async with lock:
            found = await asyncio.to_thread(index.inside, shape)
        counts, items = {}, {}
        for e in found or []:
            counts[e[0]] = counts.get(e[0], 0) + 1
            lst = items.setdefault(e[0], [])
            if len(lst) < 60:
                lst.append(ix.view(e))
        return JSONResponse({"counts": counts, "items": items, "total": len(found or []), "now": time.time(),
                             "note": "Satellites are not counted: their positions are worked out in the browser."})

    async def shapes(request):
        if request.method == "POST":
            return JSONResponse(store.save(await _body(request)))
        return JSONResponse({"shapes": store.shapes(), "kinds": [{"id": k, "label": v[0], "note": v[1]} for k, v in ix.KINDS.items()],
                             "check": state, "every": CHECK_EVERY}, headers={"Cache-Control": "no-store"})

    async def shape_delete(request):
        store.delete(int(request.path_params["sid"]))
        return JSONResponse({"ok": True})

    async def alerts(request):
        if request.method == "POST":
            d = await _body(request)
            store.mark(d.get("ids"), bool(d.get("all")))
            return JSONResponse(store.summary())
        since = request.query_params.get("since")
        return JSONResponse({"alerts": store.alerts(since=float(since) if since else None), **store.summary(), "check": state},
                            headers={"Cache-Control": "no-store"})

    async def loop():
        while True:
            await asyncio.sleep(CHECK_EVERY)
            if not any(s["watch"] for s in store.shapes()):
                continue
            t0 = time.time()
            try:
                await fresh()
                async with lock:
                    await asyncio.to_thread(store.check, index)
                state.update(checked=time.time(), error=None, took=round(time.time() - t0, 2))
            except Exception as e:   # one bad check must not stop the next
                state.update(checked=time.time(), error=f"{type(e).__name__}: {e}"[:200])

    routes = [
        Route("/api/find", guarded(find)),
        Route("/api/area", guarded(area, write=True), methods=["POST"]),
        Route("/api/shapes", guarded(shapes), methods=["GET", "POST"]),
        Route("/api/shapes/{sid:int}", guarded(shape_delete), methods=["DELETE"]),
        Route("/api/alerts", guarded(alerts), methods=["GET", "POST"]),
    ]
    return routes, loop, store
