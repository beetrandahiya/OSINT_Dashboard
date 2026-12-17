// Public road and traffic cameras that their operators publish openly: road and traffic authorities in North America,
// Europe, Asia and Oceania (the list is in cams.py). Pictures are fetched through our server when a card opens and
// refreshed while it stays open; live streams and clips play from the operator's own server. No private or unsecured
// cameras, ever.
import {eyeImages, eyeSwap, addEye} from './eyeicons.js';
import {ago, esc} from './util.js';

let cams = [], byId = new Map(), info = null, timer = null, windy = [], windyNote = null;
const SRC = {tfl: ['London', 'Transport for London JamCams', 'Powered by TfL Open Data'],
  nyc: ['New York', 'NYC DOT traffic cameras', 'NYC DOT'],
  caltrans: ['California', 'Caltrans CCTV', 'Caltrans'],
  sg: ['Singapore', 'Land Transport Authority traffic images', 'Singapore Open Data Licence'],
  hk: ['Hong Kong', 'Transport Department traffic snapshots', 'DATA.GOV.HK'],
  fi: ['Finland', 'Fintraffic road weather cameras (Digitraffic)', 'CC BY 4.0']};
// the other operators: the place on the card's first line; their names and websites come with the list (cams.SOURCES)
const PLACE = {wsdot: 'Washington', oh: 'Ohio', mi: 'Michigan', tx: 'Texas', mn: 'Minnesota', co: 'Colorado', ny: 'New York State', ne: 'Nebraska',
  ks: 'Kansas', ia: 'Iowa', in: 'Indiana', or: 'Oregon', nd: 'North Dakota', sd: 'South Dakota', mt: 'Montana', sc: 'South Carolina', va: 'Virginia',
  md: 'Maryland', de: 'Delaware', mo: 'Missouri', al: 'Alabama', bc: 'British Columbia', cgy: 'Calgary', tor: 'Toronto', ott: 'Ottawa', es: 'Spain',
  mad: 'Madrid', it: 'Italy', hr: 'Croatia', lt: 'Lithuania', ee: 'Estonia', no: 'Norway', is: 'Iceland', ie: 'Ireland', gva: 'Geneva', ad: 'Andorra',
  lu: 'Luxembourg', tw: 'Taiwan', nz: 'New Zealand', qld: 'Queensland', jp: 'Japan'};
// how often each operator publishes a new still (their pages / our measurement), so the card does not ask more often
const EVERY = {nyc: 3, hk: 60, sg: 20, fi: 60, tfl: 60, caltrans: 30, tx: 60, jp: 120, ee: 60, qld: 60, is: 60, no: 60, lt: 60, ad: 60};
const STILL = {nyc: 'NYC DOT cameras publish a new still picture every second or two; there is no video.', hk: 'The Transport Department publishes a new still every two minutes.',
  sg: 'The LTA publishes a new still every 20 seconds or so.', fi: 'Fintraffic weather cameras take a picture about every 10 minutes.',
  tx: 'TxDOT sends the camera\'s newest snapshot when asked.', jp: 'MLIT\'s road cameras publish a new still about every 15 minutes.',
  ad: 'Each picture is a short animated loop of the last minutes.'};
// cameras whose picture address changes (or comes inside JSON) are asked by camera id; the server looks the picture up
const BY_ID = new Set(['sg', 'tx', 'jp', 'ee']);
const imgUrl = (c, u) => BY_ID.has(c.src) ? `/api/cam/image?${c.src}=` + encodeURIComponent(c.id.slice(c.src.length + 1)) : '/api/cam/image?u=' + encodeURIComponent(u);

export default {
  id: 'cameras', title: 'Cameras', color: ['#0071a4', '#64d2ff'], feeds: {cameras: 21600}, defaultOff: true,
  layers: ['ww-cams', 'ww-cams-windy', 'ww-cams-eye', 'ww-cams-windy-eye'],
  still: true,
  about: () => 'Public cameras: road and traffic cameras their operators publish openly, from road authorities in North America (22 US states, British Columbia, Calgary, Toronto, Ottawa), Europe (London, Spain, Madrid, Italy, Croatia, the Baltics, the Nordics, Ireland, Geneva, Andorra, Luxembourg), Asia (Singapore, Hong Kong, Taiwan, Japan) and Oceania (New Zealand, Queensland), and, with a free key, Windy\'s public webcams worldwide (from zoom 3).',
  addTo(map) {
    map.addSource('ww-cams', {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
    map.addLayer({id: 'ww-cams', type: 'circle', source: 'ww-cams',
      paint: {'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2, 10, 5.5, 14, 8], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0, 9, 1.2]}});
    // Windy's public webcams worldwide (free key): asked for the box on screen from zoom 5, up to 50 at a time
    map.addSource('ww-cams-windy', {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
    map.addLayer({id: 'ww-cams-windy', type: 'circle', source: 'ww-cams-windy', minzoom: 3,
      layout: {'circle-sort-key': ['case', ['==', ['get', 'live'], true], 1, 0]},
      paint: {'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, ['case', ['==', ['get', 'live'], true], 5, 3.5], 10, ['case', ['==', ['get', 'live'], true], 8, 6], 14, 9], 'circle-stroke-width': ['case', ['==', ['get', 'live'], true], 2, 1.2]}});
    let busy = false, again = false;
    const pull = async () => {
      if (map.getZoom() < 3 || map.getLayoutProperty('ww-cams', 'visibility') === 'none') return;
      if (busy) { again = true; return; }
      busy = true;
      const b = map.getBounds();
      try {
        const r = await fetch(`/api/cam/windy?n=${b.getNorth()}&e=${b.getEast()}&s=${b.getSouth()}&w=${b.getWest()}`).then(x => x.json());
        windyNote = r.error || (r.total > (r.cams || []).length ? `${r.total} Windy cameras in this area; the ${(r.cams || []).length} most popular are shown (the free key gives 50 at a time). Zoom in for others.` : null);
        if (r.cams?.length || !r.error) {
          windy = r.cams || [];
          for (const c of windy) byId.set(c.id, c);
          map.getSource('ww-cams-windy').setData({type: 'FeatureCollection', features: windy.map(c => ({type: 'Feature', geometry: {type: 'Point', coordinates: [c.lon, c.lat]}, properties: {id: c.id, live: !!c.live}}))});
        }
      } catch (e) { /* next move asks again */ }
      busy = false;
      if (again) { again = false; pull(); }
    };
    let wait = null; map.on('moveend', () => { clearTimeout(wait); wait = setTimeout(pull, 400); });   // the chase camera moves the map every frame
    this.pull = pull;
  },
  visible(on) { if (on) setTimeout(() => this.pull?.(), 0); },   // after main.js has made the layer visible
  paint(map, dark) {
    if (!map.getLayer('ww-cams-eye')) { addEye(map, 'ww-cams-eye', 'ww-cams', 'eye-camera', ['interpolate', ['linear'], ['zoom'], 2, 0.22, 8, 0.42, 12, 0.55]);
      addEye(map, 'ww-cams-windy-eye', 'ww-cams-windy', ['case', ['==', ['get', 'live'], true], 'eye-camlive', 'eye-camera'], ['interpolate', ['linear'], ['zoom'], 3, 0.26, 8, 0.45, 12, 0.55], {minzoom: 3}); }
    eyeImages(map, dark); eyeSwap(map, ['ww-cams-eye', 'ww-cams-windy-eye'], ['ww-cams', 'ww-cams-windy']);
    map.setPaintProperty('ww-cams', 'circle-color', this.color[+dark]);
    map.setPaintProperty('ww-cams', 'circle-stroke-color', dark ? '#1c1c1e' : '#ffffff');
    map.setPaintProperty('ww-cams-windy', 'circle-color', ['case', ['==', ['get', 'live'], true], dark ? '#30d158' : '#248a3d', dark ? '#5ac8fa' : '#0a84ff']);
    map.setPaintProperty('ww-cams-windy', 'circle-stroke-color', dark ? '#1c1c1e' : '#ffffff');
  },
  onData(feed, d) { info = d; cams = d.payload.cameras || []; byId = new Map([...cams, ...windy].map(c => [c.id, c])); },
  render(map) {
    map.getSource('ww-cams').setData({type: 'FeatureCollection', features: cams.map(c => ({type: 'Feature', geometry: {type: 'Point', coordinates: [c.lon, c.lat]}, properties: {id: c.id}}))});
  },
  count: () => cams.length,
  rows: () => [],
  owns: id => byId.has(id),
  locate(id) { const c = byId.get(id); return c && [c.lon, c.lat]; },
  ring: () => 10,
  detail(id) {
    const c = byId.get(id); if (!c) return null;
    if (c.src === 'windy') {
      // a live stream plays right here; otherwise the camera's newest still, asked again every minute while open
      // (Windy cameras without a stream upload a picture every few minutes), with today's time-lapse one click away
      const pic = c.preview ? `<img class="windy-pic" src="${esc(c.preview)}" alt="Webcam picture">` : '<p class="pic-wait">Loading the picture…</p>';
      return `<p class="eyebrow">Public webcam · Windy${c.live ? ' · <span class="live-dot">Live</span>' : ''}</p><h2>${esc(c.name || 'Webcam')}</h2><p class="where">${esc(c.area || '')}</p>
        ${c.live ? `<iframe class="windy-player" src="${esc(c.live)}" title="Windy live stream" allow="autoplay; fullscreen"></iframe>`
          : `<div id="windycam" data-wid="${esc(c.id.slice(6))}">${pic}</div>
             <p class="soft" id="windystamp">${c.updated ? 'Newest picture taken ' + ago(Date.parse(c.updated) / 1000) + '. ' : ''}This camera sends still pictures, not a stream; checked again every minute while this card is open.</p>
             ${c.day ? `<p class="links"><button class="link" type="button" id="windyday" data-src="${esc(c.day)}">Play today's time-lapse</button></p>` : ''}`}
        ${c.status && c.status !== 'active' ? `<p class="soft">Windy lists this camera as ${esc(c.status)}.</p>` : ''}
        <p class="links">${c.page ? `<a class="link" href="${esc(c.page)}" target="_blank" rel="noopener">This webcam on Windy</a>` : ''}</p>
        <p class="soft">Green dots on the map have a live stream; blue ones send pictures every few minutes. The free Windy key gives small pictures only.</p>
        ${windyNote ? `<p class="source">${esc(windyNote)}</p>` : ''}
        <p class="source">Webcams provided by <a class="link" href="https://windy.com" target="_blank" rel="noopener">Windy.com</a> — <a class="link" href="https://www.windy.com/webcams/add" target="_blank" rel="noopener">add a webcam</a>. Public webcams their owners chose to share on Windy.</p>`;
    }
    const op = info?.payload?.sources?.[c.src];
    const s = SRC[c.src] || [PLACE[c.src] || c.src, op?.[0] || c.src, ''];
    const credit = SRC[c.src] ? `${esc(s[1])} (${esc(s[2])})` : (op?.[1] ? `<a class="link" href="${esc(op[1])}" target="_blank" rel="noopener">${esc(s[1])}</a>` : esc(s[1]));
    const img = c.img || [];
    const pics = img.map((u, i) => `<div class="photo cam-pic"><img data-cam="${esc(imgUrl(c, u))}" src="${esc(imgUrl(c, u))}&t=${Date.now()}" alt="Camera picture${img.length > 1 ? ' ' + (i + 1) : ''}" onerror="this.closest('.cam-pic').innerHTML='<p class=pic-wait>The camera did not send a picture just now.</p>'"></div>`).join('');
    // Moving pictures play right here: live streams (HLS) and the short clips of TfL and Autostrade start by themselves
    // (muted, as browsers require for autoplay); the still is shown underneath until they load, when there is one
    const who = c.src === 'tfl' ? 'TfL' : s[1];
    const poster = img.length ? ` poster="${esc(imgUrl(c, img[0]))}"` : '';
    const video = c.video ? (/\.m3u8$/.test(c.video)
      ? `<video class="cam-video" src="${esc(c.video)}"${poster} autoplay muted playsinline controls></video><p class="source">Live stream from ${esc(who)}'s own server (HLS: plays in Safari; ${img.length ? 'other browsers may show only the still' : 'other browsers may not play it, and this camera has no still picture'}).</p>`
      : `<video class="cam-video" src="${esc(c.video)}"${poster} autoplay muted playsinline loop controls></video><p class="source">A short clip ${esc(who)} replaces every few minutes, played from ${esc(who)}'s own server.</p>`) : '';
    return `<p class="eyebrow">Public camera · ${esc(s[0])}</p><h2>${esc(c.name || 'Camera')}</h2>
      <p class="where">${[c.area, c.view && 'facing ' + c.view].filter(Boolean).map(esc).join(' · ')}</p>
      ${video || `<div id="camwrap" data-every="${EVERY[c.src] || 30}">${pics}</div>
      <p class="soft" id="camstamp">${esc(STILL[c.src] || 'This camera publishes still pictures.')} Refreshed here every ${EVERY[c.src] || 30} seconds while this card is open.</p>`}
      <p class="source">Source: ${credit}; camera list read ${ago(info?.fetched)}. Fetched through this server. Only cameras their operators publish for everyone are shown.</p>`;
  },
  async fill(id) {
    clearInterval(timer);
    const wc = document.getElementById('windycam');
    if (wc) {
      const day = document.getElementById('windyday');
      if (day) day.onclick = () => { wc.innerHTML = `<iframe class="windy-player" src="${esc(day.dataset.src)}" title="Windy time-lapse" allow="autoplay; fullscreen"></iframe>`; day.remove(); clearInterval(timer); document.getElementById('windystamp')?.remove(); };
      // picture links expire after ~10 minutes and the camera uploads new pictures: ask Windy again now and every minute
      const fresh = async () => {
        if (!document.body.contains(wc) || wc.querySelector('iframe')) { clearInterval(timer); return; }
        try {
          const c = await fetch('/api/cam/windy/' + wc.dataset.wid).then(r => r.json());
          if (!c.preview || !document.body.contains(wc) || wc.querySelector('iframe')) return;
          const n = new Image(); n.onload = () => { wc.innerHTML = `<img class="windy-pic" src="${esc(n.src)}" alt="Webcam picture">`; };
          n.src = c.preview;
          const st = document.getElementById('windystamp');
          if (st && c.updated) st.textContent = `Newest picture taken ${ago(Date.parse(c.updated) / 1000)}. This camera sends still pictures, not a stream; checked again every minute while this card is open.`;
        } catch (e) { /* keep the picture we have */ }
      };
      fresh(); timer = setInterval(fresh, 60000);
      return;
    }
    const wrap = document.getElementById('camwrap'); if (!wrap) return;
    const every = +wrap.dataset.every || 30;
    timer = setInterval(() => {
      const imgs = document.querySelectorAll('#camwrap img[data-cam]');
      if (!imgs.length) { clearInterval(timer); return; }
      // load the next picture off-screen and swap it in when complete, so the picture never flashes blank
      imgs.forEach(im => { const n = new Image(); n.onload = () => { im.src = n.src; }; n.src = im.dataset.cam + '&t=' + Date.now(); });
    }, every * 1000);
  },
};
