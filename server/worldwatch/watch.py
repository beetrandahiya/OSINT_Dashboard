"""Saved shapes (lines, circles, areas drawn on the map) and watch areas with their alerts.

A shape can be watched: every minute the server looks at what is inside it (index.py) for the kinds of thing chosen,
and something that was not inside before becomes an alert. Rules, kept plain:
  - when a watch starts, what is already inside is noted and not alerted (the first look is the baseline);
  - an event (quake, clash, warning...) alerts once, the first time it is seen inside;
  - a moving thing (aircraft, ship) alerts when it enters, and again only after it was gone for REENTER seconds.
Alerts are kept ALERT_DAYS days. Nothing is sent anywhere: the page shows them (and the browser's own notification
when the person allowed it). Stored in data/watch.db.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time

from . import index as ix

REENTER = 30 * 60
ALERT_DAYS = 14
PER_CHECK = 25          # at most this many alerts per area per check; the rest is counted in one summary alert

SCHEMA = """
create table if not exists shapes (id integer primary key, name text not null, geom text not null, watch integer not null default 0,
  kinds text not null default '[]', created real not null, updated real not null, base_at real);
create table if not exists seen (shape integer not null, layer text not null, item text not null, first real not null, last real not null,
  primary key (shape, layer, item));
create table if not exists alerts (id integer primary key, shape integer not null, layer text, item text, title text, sub text,
  lon real, lat real, time real not null, read integer not null default 0, kind text);
create index if not exists alerts_time on alerts(time);
"""


class Store:
    def __init__(self, path):
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.executescript(SCHEMA)
        self.lock = threading.Lock()
        self.changed = time.time()

    def _row(self, r):
        return {"id": r[0], "name": r[1], "shape": json.loads(r[2]), "watch": bool(r[3]), "kinds": json.loads(r[4]),
                "created": r[5], "updated": r[6], "watching_since": r[7]}

    def shapes(self):
        with self.lock:
            rows = self.db.execute("select id, name, geom, watch, kinds, created, updated, base_at from shapes order by id").fetchall()
        return [self._row(r) for r in rows]

    def save(self, d: dict) -> dict:
        shape = ix.valid_shape(d.get("shape"))
        if not shape:
            raise ValueError("Not a shape this map can keep.")
        name = str(d.get("name") or "").strip()[:80] or {"circle": "Circle", "polygon": "Area", "line": "Line"}[shape["type"]]
        kinds = [k for k in (d.get("kinds") or []) if k in ix.KINDS]
        watch = bool(d.get("watch")) and shape["type"] != "line" and bool(kinds)
        now = time.time()
        with self.lock, self.db:
            sid = d.get("id")
            old = self.db.execute("select geom, watch, kinds from shapes where id = ?", (sid,)).fetchone() if sid else None
            if old:
                # a new outline or new kinds start a new baseline: no flood of "entered" alerts for what was already there
                fresh = json.loads(old[0]) != shape or sorted(json.loads(old[2])) != sorted(kinds) or not old[1]
                self.db.execute("update shapes set name = ?, geom = ?, watch = ?, kinds = ?, updated = ?" + (", base_at = null" if fresh else "") + " where id = ?",
                                (name, json.dumps(shape), int(watch), json.dumps(kinds), now, sid))
                if fresh:
                    self.db.execute("delete from seen where shape = ?", (sid,))
            else:
                sid = self.db.execute("insert into shapes (name, geom, watch, kinds, created, updated) values (?, ?, ?, ?, ?, ?)",
                                      (name, json.dumps(shape), int(watch), json.dumps(kinds), now, now)).lastrowid
            self.changed = now
        return next(s for s in self.shapes() if s["id"] == sid)

    def delete(self, sid: int):
        with self.lock, self.db:
            self.db.execute("delete from shapes where id = ?", (sid,))
            self.db.execute("delete from seen where shape = ?", (sid,))
            self.db.execute("delete from alerts where shape = ?", (sid,))
            self.changed = time.time()

    def alerts(self, limit=200, since=None):
        q, args = "select a.id, a.shape, s.name, a.layer, a.item, a.title, a.sub, a.lon, a.lat, a.time, a.read, a.kind from alerts a left join shapes s on s.id = a.shape", []
        if since:
            q += " where a.time > ?"
            args.append(since)
        q += " order by a.time desc, a.id desc limit ?"
        args.append(limit)
        with self.lock:
            rows = self.db.execute(q, args).fetchall()
        return [{"id": r[0], "shape": r[1], "area": r[2], "layer": r[3], "item": r[4], "title": r[5], "sub": r[6], "lon": r[7], "lat": r[8],
                 "time": r[9], "read": bool(r[10]), "kind": r[11]} for r in rows]

    def summary(self):
        with self.lock:
            unread, last = self.db.execute("select count(*), max(time) from alerts where read = 0").fetchone()
            watching = self.db.execute("select count(*) from shapes where watch = 1").fetchone()[0]
        return {"unread": unread, "last": last, "watching": watching}

    def mark(self, ids=None, all_=False):
        with self.lock, self.db:
            if all_:
                self.db.execute("update alerts set read = 1 where read = 0")
            elif ids:
                self.db.executemany("update alerts set read = 1 where id = ?", [(int(i),) for i in ids])

    # ---- the check ----
    def check(self, index: ix.Index, now=None):
        """One look at every watched area. Runs in a worker thread."""
        now = now or time.time()
        made = 0
        for s in [s for s in self.shapes() if s["watch"]]:
            found = index.inside(s["shape"], kinds=set(s["kinds"])) or []
            with self.lock:
                seen = {(r[0], r[1]): r[2] for r in self.db.execute("select layer, item, last from seen where shape = ?", (s["id"],))}
            base = s["watching_since"] is None
            new = []
            for e in found:
                key = (e[0], str(e[1]))
                last = seen.get(key)
                moving = e[9] in ix.MOVING
                if last is None or (moving and now - last > REENTER):
                    new.append(e)
            with self.lock, self.db:
                self.db.executemany("insert into seen (shape, layer, item, first, last) values (?, ?, ?, ?, ?) on conflict(shape, layer, item) do update set last = excluded.last",
                                    [(s["id"], e[0], str(e[1]), now, now) for e in found])
                if base:
                    self.db.execute("update shapes set base_at = ? where id = ?", (now, s["id"]))
                    continue
                rows = [(s["id"], e[0], str(e[1]), e[2], e[3], e[4], e[5], now, e[9]) for e in new[:PER_CHECK]]
                if len(new) > PER_CHECK:
                    rows.append((s["id"], None, None, f"{len(new) - PER_CHECK} more", "Too many at once to list one by one; open the area to see them all.",
                                 None, None, now, None))
                self.db.executemany("insert into alerts (shape, layer, item, title, sub, lon, lat, time, kind) values (?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)
                made += len(rows)
        with self.lock, self.db:
            # moving things are forgotten a day after they were last inside; events a week (they never re-alert meanwhile)
            self.db.execute("delete from seen where last < ? and layer in ('military','vip','doomsday','aircraft','warships','ships')", (now - 86400,))
            self.db.execute("delete from seen where last < ?", (now - 7 * 86400,))
            self.db.execute("delete from alerts where time < ?", (now - ALERT_DAYS * 86400,))
        return made
