// Alerts from watched areas (draw.js "Watch this area", checked every minute by the server, watch.py). A bell in the
// top bar with the number not yet read; its list opens each item like a click on the map. When the page is open and
// the browser allows notifications, a new alert also shows as a notification. Nothing is sent to any other service.
import {$, ago, esc} from './util.js';
import {suiteOn} from './eyeicons.js';

let ctx = null, since = 0, items = [], unread = 0, lastSeen = 0, open = false, firstLoad = true;
const BELL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>';

function build() {
  const w = document.createElement('div'); w.className = 'alerts'; w.id = 'alerts';
  w.innerHTML = `<button class="wtb-btn bell" id="bell" aria-expanded="false" aria-controls="alert-pop" aria-label="Alerts from watched areas" title="Alerts from watched areas">${BELL}<b id="bell-n" hidden></b></button>
    <div class="glass alert-pop" id="alert-pop" hidden><div class="ap-head"><h3>Alerts</h3><button class="btn sm" id="alert-read">Mark all read</button></div><ul id="alert-list"></ul></div>`;
  return w;
}
function place() {
  const w = $('#alerts'); if (!w) return;
  const slot = suiteOn() ? $('#wtb-feeds-slot') : $('#settings-btn');
  if (slot && w.nextSibling !== slot && w.previousSibling !== slot) suiteOn() ? slot.before(w) : slot.after(w);
}
function badge() {
  const n = $('#bell-n'); if (!n) return;
  n.hidden = !unread; n.textContent = unread > 99 ? '99+' : String(unread);
  $('#bell').setAttribute('aria-label', unread ? `Alerts from watched areas: ${unread} not read` : 'Alerts from watched areas');
}
function list() {
  const ul = $('#alert-list'); if (!ul) return;
  ul.innerHTML = items.length ? items.map(a => `<li data-aid="${a.id}" class="${a.read ? '' : 'new'}"${a.lon != null ? '' : ' aria-disabled="true"'}>
      <span class="ap-area">${esc(a.area || 'Area')} · ${ago(a.time)}</span><b>${esc(a.title)}</b>${a.sub ? `<span>${esc(a.sub)}</span>` : ''}</li>`).join('')
    : '<li class="empty">No alerts. Draw a circle or an area on the map, open it and press "Start watching": anything new inside shows up here.</li>';
}
async function fetchAlerts() {
  try {
    const d = await fetch('/api/alerts' + (since ? '?since=' + since : ''), {cache: 'no-store'}).then(r => r.json());
    const fresh = (d.alerts || []).filter(a => !items.some(b => b.id === a.id));
    items = [...fresh, ...items].sort((a, b) => b.id - a.id).slice(0, 200);
    for (const a of fresh) since = Math.max(since, a.time - 1);   // by time (the server filters on it); a second back, ids dedupe
    unread = d.unread ?? unread;
    if (!firstLoad) notify(fresh.filter(a => !a.read));
    firstLoad = false;
    badge(); if (open) list();
  } catch (e) { /* the status poll asks again */ }
}
function notify(fresh) {
  if (!fresh.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  const n = fresh.length === 1 ? new Notification(`${fresh[0].area || 'Watched area'}: ${fresh[0].title}`, {body: fresh[0].sub || '', tag: 'ww-alert-' + fresh[0].id})
    : new Notification(`${fresh.length} new alerts in watched areas`, {body: fresh.slice(0, 3).map(a => a.title).join(' · '), tag: 'ww-alerts'});
  n.onclick = () => { window.focus(); n.close(); if (fresh.length === 1) openAlert(fresh[0]); else toggle(true); };
}
const mark = body => fetch('/api/alerts', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-WW': '1'}, body: JSON.stringify(body)}).then(r => r.json()).then(d => { unread = d.unread ?? unread; badge(); }).catch(() => {});
function openAlert(a) {
  if (!a.read) { a.read = 1; mark({ids: [a.id]}); }
  if (a.lon != null) ctx.open({layer: a.layer, id: a.item, lon: a.lon, lat: a.lat});
  toggle(false);
}
function toggle(v = !open) {
  open = v; $('#alert-pop').hidden = !v; $('#bell').setAttribute('aria-expanded', v);
  if (v) { list(); fetchAlerts(); }
}

// called by main.js once the map is up; the status poll (every few seconds) carries {unread, last}
export function initAlerts(c) {
  ctx = c;
  if (!$('#alerts')) document.body.append(build());
  place(); document.addEventListener('ww-look', () => requestAnimationFrame(place));
  $('#bell').onclick = e => { e.stopPropagation(); toggle(); };
  $('#alert-read').onclick = () => { items.forEach(a => { a.read = 1; }); mark({all: true}); list(); };
  $('#alert-list').onclick = e => { const li = e.target.closest('li[data-aid]'); const a = li && items.find(x => String(x.id) === li.dataset.aid); if (a) openAlert(a); };
  addEventListener('click', e => { if (open && !e.target.closest('#alerts')) toggle(false); });
  addEventListener('keydown', e => { if (open && e.key === 'Escape') { toggle(false); e.stopImmediatePropagation(); } }, true);
  document.addEventListener('ww-status', e => {
    const s = e.detail?.alerts; if (!s) return;
    if (s.unread !== unread) { unread = s.unread; badge(); }
    if ((s.last || 0) > lastSeen) { lastSeen = s.last; fetchAlerts(); }
  });
  fetchAlerts();
}
