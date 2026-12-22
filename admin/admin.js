// Photo admin: log in, drop photos, sort them into galleries, reorder, pick the home page wall.
{
const GAL = [['on-stage', 'On Stage'], ['crowd-venue', 'Crowd & Venue'], ['off-stage', 'Portraits']];
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let site = { photos: [], settings: {} };
let current = 'on-stage';
// One extra list besides the galleries: the photos on the home page. They are arranged on the
// home page itself (edit.js).
const LISTS = { home: ['Home page', 'highlight', 'hlOrder'] };

async function api(url, opts = {}) {
  const r = await fetch('../api/' + url, { ...opts, headers: opts.body instanceof FormData ? {} : { 'Content-Type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== 'login') { show(false); throw new Error('Please log in again.'); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}
const json = (method, body) => ({ method, body: JSON.stringify(body) });

function show(loggedIn) {
  $('#login').hidden = loggedIn; $('#app').hidden = !loggedIn; $('#logout').hidden = !loggedIn;
  if (!loggedIn) $('#pw').focus();
}
async function reload() { site = await api('site'); renderTabs(); renderCards(); renderArtists(); renderSettings(); loadMsgs(); }

// ---------- login ----------
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('login', json('POST', { password: $('#pw').value })); $('#pw').value = ''; show(true); reload(); }
  catch (err) { $('#loginStatus').textContent = err.message; $('#loginStatus').className = 'status err'; }
});
$('#logout').addEventListener('click', async () => { await api('logout', json('POST', {})); show(false); });

// ---------- main tabs ----------
$('#mainTabs').addEventListener('click', (e) => {
  const a = e.target.closest('a'); if (!a) return; e.preventDefault();
  document.querySelectorAll('#mainTabs a').forEach((x) => x.classList.toggle('on', x === a));
  document.querySelectorAll('[data-p]').forEach((p) => { p.hidden = p.dataset.p !== a.dataset.t; });
});

// ---------- upload ----------
$('#upGallery').innerHTML = GAL.map(([id, n]) => `<option value="${id}">${n}</option>`).join('');
const drop = $('#drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files));
$('#files').addEventListener('change', (e) => { handleFiles(e.target.files); e.target.value = ''; });

function toBlob(canvas, q) { return new Promise((r) => canvas.toBlob(r, 'image/jpeg', q)); }
async function resize(bmp, max, q) {
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
  return { blob: await toBlob(c, q), w: c.width, h: c.height };
}
function tone(bmp) {
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const x = c.getContext('2d'); x.drawImage(bmp, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data;
  let r = 0, g = 0, b = 0, sat = 0;
  for (let i = 0; i < d.length; i += 4) {
    const R = d[i], G = d[i + 1], B = d[i + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    r += R; g += G; b += B; sat += mx ? (mx - mn) / mx : 0;
  }
  const n = d.length / 4; r /= n; g /= n; b /= n;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let hue = 0;
  if (mx !== mn) hue = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn);
  return { bw: sat / n < 0.04, hue: Math.round(((hue * 60) + 360) % 360) };
}
function ymd(d) { return d instanceof Date && !isNaN(d) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : ''; }

async function handleFiles(list) {
  const files = [...list].filter((f) => /^image\//.test(f.type));
  const gallery = $('#upGallery').value, artist = $('#upArtist').value.trim();
  for (const f of files) {
    const li = document.createElement('li');
    li.innerHTML = `<span>${esc(f.name)}</span><span>Preparing…</span>`;
    $('#queue').prepend(li);
    const st = li.lastChild;
    try {
      let date = '';
      try { const ex = await window.exifr.parse(f, ['DateTimeOriginal', 'CreateDate']); date = ymd(ex?.DateTimeOriginal || ex?.CreateDate); } catch {}
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const large = await resize(bmp, 2500, 0.9), thumb = await resize(bmp, 900, 0.82), t = tone(bmp);
      bmp.close?.();
      const fd = new FormData();
      fd.append('large', large.blob, 'large.jpg'); fd.append('thumb', thumb.blob, 'thumb.jpg');
      Object.entries({ gallery, artist, date, w: large.w, h: large.h, bw: t.bw, hue: t.hue, filename: f.name }).forEach(([k, v]) => fd.append(k, String(v)));
      st.textContent = 'Uploading…';
      await api('photos', { method: 'POST', body: fd });
      st.textContent = `Added${date ? `, ${date}` : ', no date found'}`; st.className = 'ok';
    } catch (err) { st.textContent = err.message; st.className = 'err'; }
  }
  if (files.length) { current = gallery; reload(); }
}

// ---------- galleries ----------
function renderTabs() {
  const tab = (id, n, count) => `<a href="#" data-g="${id}" class="${id === current ? 'on' : ''}">${n}<small>${count}</small></a>`;
  $('#galTabs').innerHTML = GAL.map(([id, n]) => tab(id, n, site.photos.filter((p) => p.gallery === id).length)).join('')
    + '<span class="sep"></span>'
    + Object.entries(LISTS).map(([id, [n, flag]]) => tab(id, n, site.photos.filter((p) => p[flag]).length)).join('');
  $('#arrange').hidden = !!LISTS[current];
  $('#listHint').textContent = current === 'home' ? 'These photos are on the home page. To change where they sit, press Arrange on the home page.' : '';
}
$('#galTabs').addEventListener('click', (e) => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); current = a.dataset.g; renderTabs(); renderCards(); });

const inGallery = () => {
  const l = LISTS[current];
  return l ? site.photos.filter((p) => p[l[1]]).sort((a, b) => (a[l[2]] ?? 0) - (b[l[2]] ?? 0))
    : site.photos.filter((p) => p.gallery === current).sort((a, b) => a.order - b.order);
};
function renderCards() {
  const list = inGallery();
  $('#cards').innerHTML = list.length ? list.map((p) => `
    <div class="card" draggable="${!LISTS[current]}" data-id="${p.id}">
      <img src="../${esc(p.thumb)}" alt="" loading="lazy" draggable="false">
      <div class="body">
        <input aria-label="Artist" data-f="artist" value="${esc(p.artist)}" placeholder="Artist">
        <input aria-label="Date" data-f="date" type="date" value="${esc(p.date)}">
        <select aria-label="Gallery" data-f="gallery">${GAL.map(([id, n]) => `<option value="${id}" ${id === p.gallery ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <div class="flags">
          <button class="chip ${p.highlight ? 'on' : ''}" data-flag="highlight" aria-pressed="${p.highlight}" title="Show or hide this photo on the home page">${p.highlight ? 'On home page' : 'Hidden from home'}</button>
          <button class="chip" data-frame title="Tile size, zoom, position and rotation on the wall">Frame</button>
          <button class="chip del" data-del>Delete</button>
        </div>
        ${LISTS[current] ? '' : '<div class="move"><button data-mv="-1" aria-label="Move earlier">←</button><button data-mv="1" aria-label="Move later">→</button></div>'}
        <div class="meta">${p.bw ? 'Black and white' : 'Colour'}${p.file ? ` · ${esc(p.file)}` : ''}</div>
      </div>
    </div>`).join('') : `<p class="note">${LISTS[current] ? 'Nothing picked yet.' : 'No photos in this gallery yet.'}</p>`;
}

async function patch(id, body) {
  const p = await api('photos/' + id, json('PATCH', body));
  Object.assign(site.photos.find((x) => x.id === id), p);
}
$('#cards').addEventListener('change', async (e) => {
  const f = e.target.dataset.f; if (!f) return;
  const id = e.target.closest('.card').dataset.id;
  try { await patch(id, { [f]: e.target.value }); if (f === 'gallery') { renderTabs(); renderCards(); } } catch (err) { alertBox(err.message); }
});
$('#cards').addEventListener('click', async (e) => {
  const card = e.target.closest('.card'); if (!card) return;
  const id = card.dataset.id, p = site.photos.find((x) => x.id === id);
  try {
    if (e.target.dataset.flag) { const k = e.target.dataset.flag; await patch(id, { [k]: !p[k] }); site = await api('site'); renderTabs(); renderCards(); }
    if ('frame' in e.target.dataset) { svFramer.open(p, { base: '../', save: (v) => patch(p.id, v) }); return; }
    if ('del' in e.target.dataset) {
      if (e.target.dataset.sure) { await api('photos/' + id, { method: 'DELETE' }); site.photos = site.photos.filter((x) => x.id !== id); renderTabs(); renderCards(); }
      else { e.target.dataset.sure = '1'; e.target.textContent = 'Tap again to delete'; setTimeout(() => { if (e.target.isConnected) { delete e.target.dataset.sure; e.target.textContent = 'Delete'; } }, 4000); }
    }
    if (e.target.dataset.mv) {
      const ids = inGallery().map((x) => x.id), i = ids.indexOf(id), j = i + Number(e.target.dataset.mv);
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      await saveOrder(ids);
    }
  } catch (err) { alertBox(err.message); }
});
async function saveOrder(ids) {
  ids.forEach((id, i) => { site.photos.find((x) => x.id === id).order = i; });
  renderCards();
  await api('order', json('POST', { gallery: current, ids }));
}
// drag to reorder (mouse)
let dragId = null;
$('#cards').addEventListener('dragstart', (e) => { const c = e.target.closest('.card'); if (!c) return; dragId = c.dataset.id; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
$('#cards').addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.card').forEach((c) => c.classList.remove('drag', 'target')); });
$('#cards').addEventListener('dragover', (e) => { const c = e.target.closest('.card'); if (!c || !dragId) return; e.preventDefault(); document.querySelectorAll('.card.target').forEach((x) => x.classList.remove('target')); c.classList.add('target'); });
$('#cards').addEventListener('drop', async (e) => {
  const c = e.target.closest('.card'); if (!c || !dragId) return; e.preventDefault();
  const ids = inGallery().map((x) => x.id).filter((x) => x !== dragId);
  ids.splice(ids.indexOf(c.dataset.id), 0, dragId);
  try { await saveOrder(ids); } catch (err) { alertBox(err.message); }
});
$('#arrange').addEventListener('click', async () => {
  try { await api('arrange', json('POST', { gallery: current })); site = await api('site'); renderCards(); } catch (err) { alertBox(err.message); }
});

// ---------- artist names ----------
function renderArtists() {
  const count = {};
  for (const p of site.photos) if (p.artist) count[p.artist] = (count[p.artist] || 0) + 1;
  const names = Object.keys(count).sort((a, b) => a.localeCompare(b)), was = $('#renFrom').value;
  $('#artistNames').innerHTML = names.map((n) => `<option value="${esc(n)}">`).join('');
  $('#renFrom').innerHTML = names.map((n) => `<option value="${esc(n)}">${esc(n)} (${count[n]})</option>`).join('');
  if (names.includes(was)) $('#renFrom').value = was;
}
$('#renameForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const from = $('#renFrom').value, to = $('#renTo').value.trim(), st = $('#renStatus');
  try {
    const { count } = await api('rename-artist', json('POST', { from, to }));
    $('#renTo').value = ''; await reload(); $('#renFrom').value = to;
    st.textContent = `Renamed "${from}" to "${to}" on ${count} photo${count === 1 ? '' : 's'}.`; st.className = 'status ok';
  } catch (err) { st.textContent = err.message; st.className = 'status err'; }
});

// ---------- settings ----------
function renderSettings() {
  for (const k of ['email', 'instagram', 'location', 'bio']) $('#s-' + k).value = site.settings[k] || '';
  $('#aboutImg').src = `../photos/about.jpg?v=${site.settings.aboutV || 1}`;
}
$('#setForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { site.settings = await api('settings', json('PUT', Object.fromEntries(new FormData(e.target)))); $('#setStatus').textContent = 'Saved.'; $('#setStatus').className = 'status ok'; }
  catch (err) { $('#setStatus').textContent = err.message; $('#setStatus').className = 'status err'; }
});
$('#aboutFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const { blob } = await resize(bmp, 1400, 0.88);
    const fd = new FormData(); fd.append('photo', blob, 'about.jpg');
    await api('about-photo', { method: 'POST', body: fd });
    site = await api('site'); renderSettings();
  } catch (err) { alertBox(err.message); }
});

// ---------- messages ----------
async function loadMsgs() {
  const msgs = await api('messages');
  $('#msgCount').textContent = msgs.length || '';
  $('#msgs').innerHTML = msgs.length ? msgs.map((m) => `
    <div class="msg" data-id="${m.id}">
      <h3>${esc(m.name)}${m.org ? `, ${esc(m.org)}` : ''}</h3>
      <div class="meta"><a href="mailto:${esc(m.email)}">${esc(m.email)}</a> · ${new Date(m.at).toLocaleString()}${m.dates ? ` · ${esc(m.dates)}` : ''}${m.city ? ` · ${esc(m.city)}` : ''}</div>
      <p>${esc(m.message)}</p>
      <button class="chip del" data-delmsg>Delete</button>
    </div>`).join('') : '<p class="note">No booking requests yet.</p>';
}
$('#msgs').addEventListener('click', async (e) => {
  if (!('delmsg' in e.target.dataset)) return;
  await api('messages/' + e.target.closest('.msg').dataset.id, { method: 'DELETE' }); loadMsgs();
});

function alertBox(msg) {
  const li = document.createElement('li'); li.innerHTML = `<span class="err">${esc(msg)}</span>`;
  $('#queue').prepend(li);
  li.scrollIntoView({ block: 'nearest' });
}

api('me').then(() => { show(true); reload(); }).catch(() => show(false));
}
