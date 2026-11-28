// The markets strip: a few numbers, each with its own age. Yahoo's quotes are unofficial and delayed;
// the change is simply the price against the previous close that Yahoo itself reports.
import {every} from './prefs.js';
import {$, ago, api, esc} from './util.js';

const SHORT = {'^GSPC': 'S&P 500', '^GDAXI': 'DAX', '^N225': 'Nikkei', '^NSEI': 'Nifty 50', 'BZ=F': 'Brent', 'GC=F': 'Gold', 'EURUSD=X': 'EUR/USD'};
const num = (v, d = 2) => v.toLocaleString('en-GB', {minimumFractionDigits: d, maximumFractionDigits: d});
const pct = c => `<span class="${c >= 0 ? 'up' : 'down'}">${c >= 0 ? '+' : '−'}${Math.abs(c).toFixed(2)}%</span>`;
let got = {};

async function load(name) { try { got[name] = await api('/api/data/' + name); } catch (e) { /* the feeds card reports failures */ } }

function render() {
  const out = [], m = got.markets, c = got.crypto, f = got.fx;
  if (m?.payload) for (const q of m.payload.quotes) {
    const ch = q.previous_close ? (q.price / q.previous_close - 1) * 100 : null;
    out.push(`<span class="quote" title="${esc(q.exchange || '')} via Yahoo Finance, unofficial and delayed. Change is against the previous close.">
      <b>${SHORT[q.symbol] || esc(q.name)}</b>${num(q.price, q.symbol === 'EURUSD=X' ? 4 : 2)} ${ch == null ? '' : pct(ch)}<i>${ago(q.time)}</i></span>`);
  }
  if (c?.payload) { const b = c.payload.bitcoin;
    out.push(`<span class="quote" title="CoinGecko. Change is over 24 hours, as CoinGecko reports it."><b>Bitcoin</b>$${num(b.usd, 0)} ${b.usd_24h_change == null ? '' : pct(b.usd_24h_change)}<i>${ago(b.last_updated_at)}</i></span>`); }
  if (f?.payload?.rates?.INR) out.push(`<span class="quote" title="European Central Bank reference rate, published once per working day."><b>EUR/INR</b>${num(f.payload.rates.INR)}<i>ECB, ${esc(f.payload.date.slice(5).split('-').reverse().join('.'))}</i></span>`);
  $('#markets').innerHTML = out.join('') || '<span class="quote"><i>No market data yet</i></span>';
  table();
}

// World Watch's Markets panel: the same numbers as a table (name, price, change, the quote's own time)
const when = t => { const d = new Date(t * 1000); return Date.now() / 1000 - t < 86400 ? d.toTimeString().slice(0, 5) : d.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}); };
function table() {
  const el = $('#mk-table'); if (!el) return;
  const m = got.markets, c = got.crypto, f = got.fx, rows = [];
  const row = (name, price, ch, t, title) => `<tr title="${esc(title)}"><td>${esc(name)}</td><td class="r">${price}</td><td class="r ${ch == null ? '' : ch >= 0 ? 'up' : 'dn'}">${ch == null ? '' : (ch >= 0 ? '+' : '−') + Math.abs(ch).toFixed(1) + '%'}</td><td class="r q">${esc(t)}</td></tr>`;
  if (m?.payload) for (const q of m.payload.quotes) {
    const ch = q.previous_close ? (q.price / q.previous_close - 1) * 100 : null;
    rows.push(row(SHORT[q.symbol] || q.name, num(q.price, q.symbol === 'EURUSD=X' ? 4 : 2), ch, when(q.time), `${q.exchange || ''} via Yahoo Finance, unofficial and delayed. Change against the previous close.`));
  }
  if (c?.payload) { const b = c.payload.bitcoin; rows.push(row('Bitcoin', '$' + num(b.usd, 0), b.usd_24h_change, when(b.last_updated_at), 'CoinGecko. Change over 24 hours.')); }
  if (f?.payload?.rates?.INR) rows.push(row('EUR/INR', num(f.payload.rates.INR), null, 'ECB ' + f.payload.date.slice(5).split('-').reverse().join('.'), 'European Central Bank reference rate, once per working day.'));
  const html = `<colgroup><col><col style="width:84px"><col style="width:58px"><col style="width:56px"></colgroup><tbody>${rows.join('') || '<tr><td class="q">No market data yet</td></tr>'}</tbody>`;
  if (el.innerHTML !== html) el.innerHTML = html;
}

export function start() {
  const go = async () => { await Promise.all(['markets', 'crypto', 'fx'].map(load)); render(); };
  go(); every(60, go); every(20, render, {scaled: false});
}
