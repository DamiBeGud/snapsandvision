// Arranging photos on the home page itself. The server only adds this to the page for a
// logged-in admin, so visitors never load it. Every change saves by itself and can be undone.
{
const site = window.svSite;
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FRAME = ['tile', 'big', 'zoom', 'fx', 'fy', 'rot'];
let on = new URLSearchParams(location.search).has('edit');
let small = false, trayOpen = false, page = '', blocks = [], undo = [], pending = 0, drag = null;

// ---------- the bar ----------
document.body.insertAdjacentHTML('beforeend', `
  <div class="ed-tray" id="edTray" hidden>
    <div class="ed-filters">
      <select id="edArtist" aria-label="Artist"></select>
      <select id="edShape" aria-label="Shape"><option value="">All shapes</option><option value="up">Upright</option><option value="wide">Wide</option></select>
      <select id="edColour" aria-label="Colour"><option value="">Colour and B&amp;W</option><option value="c">Colour</option><option value="bw">Black and white</option></select>
    </div>
    <p>Hidden from the home page, but still on their artist page. Drag a photo onto the page or click it to show it. Drag one here to hide it.</p>
    <div class="ed-strip" id="edStrip"></div>
  </div>
  <div class="ed-bar" id="edBar" hidden>
    <span class="ed-status" id="edStatus" role="status"></span>
    <button class="btn ghost sm" data-ed="undo">Undo</button>
    <button class="btn ghost sm" data-ed="zoom"></button>
    <button class="btn ghost sm" data-ed="tray" aria-expanded="false"></button>
    <a class="btn ghost sm" href="admin/">Admin</a>
    <button class="btn sm" data-ed="toggle"></button>
  </div>`);
const bar = $('#edBar'), tray = $('#edTray'), status = $('#edStatus');
const btn = (n) => $(`[data-ed="${n}"]`, bar);
function say(text, err) { status.textContent = text; status.classList.toggle('err', !!err); }

function drawBar() {
  const editing = on && page === 'home';
  bar.hidden = page !== 'home';
  document.body.classList.toggle('ed-on', editing);
  document.body.classList.toggle('ed-tray-open', editing && trayOpen);
  for (const n of ['undo', 'zoom', 'tray']) btn(n).style.display = editing ? '' : 'none';
  status.hidden = !editing;
  if (trayOpen && editing) btn('zoom').style.display = 'none'; // the page is already small next to the grid
  btn('undo').disabled = !undo.length;
  btn('zoom').textContent = small ? 'Full size' : 'Zoom out';
  btn('tray').textContent = `Hidden photos (${site.photos.filter((p) => !p.highlight).length})`;
  btn('tray').setAttribute('aria-expanded', String(trayOpen));
  btn('toggle').textContent = editing ? 'Done' : 'Edit photos';
  tray.hidden = !(editing && trayOpen);
}
bar.addEventListener('click', (e) => {
  const act = e.target.dataset.ed;
  if (act === 'toggle') { on = !on; trayOpen = false; keepPlace(() => (on ? start() : site.route())); if (!on) history.replaceState(history.state, '', location.pathname + location.hash); }
  if (act === 'zoom') { small = !small; keepPlace(draw); drawBar(); }
  if (act === 'tray') { trayOpen = !trayOpen; if (trayOpen) { mixed = []; drawTray(); } keepPlace(drawBar); }
  if (act === 'undo') stepBack();
});
// Keeps the same photo in view when the wall changes size.
function keepPlace(change) {
  const mid = innerHeight / 2;
  const ref = [...document.querySelectorAll('.wall-2 .ph, .wall-1 .ph')].filter((f) => f.offsetHeight)
    .map((f) => ({ id: f.dataset.id, d: Math.abs(f.getBoundingClientRect().top + f.offsetHeight / 2 - mid) })).sort((a, b) => a.d - b.d)[0];
  change();
  const f = ref && [...document.querySelectorAll('#homeWall .ph')].find((x) => x.dataset.id === ref.id && x.offsetHeight);
  if (f && scrollY > 0) f.scrollIntoView({ block: 'center', behavior: 'instant' });
}

// ---------- drawing ----------
// While editing there is always a (possibly empty) pair of columns around each big photo,
// so a photo can be dropped above or below it.
function readBlocks() {
  blocks = [{ cols: [[], []] }];
  for (const b of site.layout(site.homeList(), (p) => p.hlCol)) {
    if (b.big) blocks.push(b, { cols: [[], []] }); else blocks[blocks.length - 1] = b;
  }
}
function draw() {
  const root = $('#homeWall'); if (!root) return;
  const y = scrollY, old = new Map([...root.querySelectorAll('.wall-2 .ph')].map((f) => [f.dataset.id, f]));
  const box = document.createElement('div');
  box.innerHTML = site.columns(blocks, []);
  box.querySelectorAll('.ph').forEach((f) => {
    // Reuse the photo already on screen, so nothing flickers. Photos from the normal page are
    // not reused, because clicking those opens the viewer.
    const was = old.get(f.dataset.id);
    const same = was && $('.ed-tools', was) && was.getAttribute('style') === f.getAttribute('style') && $('img', was).getAttribute('style') === $('img', f).getAttribute('style');
    if (same) { was.classList.remove('ed-moving', 'ed-placed'); f.replaceWith(was); f = was; }
    if (!$('.ed-tools', f)) f.insertAdjacentHTML('beforeend', '<div class="ed-tools"><button class="ed-grip" aria-label="Drag to move">⠿</button><button data-act="frame">Frame</button><button data-act="hide" title="Hide from the home page. It stays on the artist page.">Hide</button></div>');
  });
  root.classList.toggle('small', small);
  root.replaceChildren(...box.childNodes);
  scrollTo({ top: y, behavior: 'instant' });
}
// The hidden photos, mixed so that neighbours are by different artists. Artists with the fewest
// photos on the home page come first. The order stays put while the grid is open.
let mixed = [];
function mix() {
  const shown = {}, by = new Map();
  for (const p of site.photos) {
    if (p.highlight) shown[p.artist] = (shown[p.artist] || 0) + 1;
    if (!by.has(p.artist)) by.set(p.artist, []);
    by.get(p.artist).push(p.id);
  }
  const lists = [...by].sort((a, b) => (shown[a[0]] || 0) - (shown[b[0]] || 0) || String(a[0]).localeCompare(b[0])).map((x) => x[1]);
  const out = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}
const tiles = new Map();
function drawTray() {
  const known = new Set(mixed);
  if (!mixed.length || site.photos.some((p) => !known.has(p.id))) mixed = mix();
  const hidden = site.photos.filter((p) => !p.highlight), count = {};
  for (const p of hidden) count[p.artist] = (count[p.artist] || 0) + 1;
  const pick = $('#edArtist'), was = pick.value;
  pick.innerHTML = `<option value="">All artists, mixed (${hidden.length})</option>` + Object.keys(count).sort((a, b) => a.localeCompare(b)).map((a) => `<option value="a:${esc(a)}">${esc(a || 'No artist')} (${count[a]})</option>`).join('');
  pick.value = was; if (pick.selectedIndex < 0) pick.value = '';
  const shape = $('#edShape').value, colour = $('#edColour').value;
  const byId = new Map(hidden.map((p) => [p.id, p]));
  const list = mixed.map((id) => byId.get(id)).filter((p) => p
    && (!pick.value || pick.value === `a:${p.artist}`)
    && (!shape || (p.w > p.h ? 'wide' : 'up') === shape)
    && (!colour || (p.bw ? 'bw' : 'c') === colour));
  const strip = $('#edStrip'), y = strip.scrollTop;
  strip.replaceChildren(...list.map((p) => {
    if (!tiles.has(p.id)) {
      const b = document.createElement('button');
      b.dataset.id = p.id; b.title = site.cap(p); b.style.setProperty('--r', (p.w / p.h).toFixed(3));
      b.innerHTML = `<img src="${esc(p.thumb)}" alt="${esc(site.cap(p) || 'Photo')}" loading="lazy" draggable="false"><span>${esc(site.cap(p))}</span>`;
      tiles.set(p.id, b);
    }
    return tiles.get(p.id);
  }));
  if (!list.length) strip.textContent = hidden.length ? 'No hidden photos match these filters.' : 'No photos are hidden.';
  strip.scrollTop = y;
}
tray.addEventListener('change', () => { drawTray(); $('#edStrip').scrollTop = 0; });
function refresh() { readBlocks(); draw(); if (trayOpen) drawTray(); drawBar(); }
function start() { refresh(); if (!undo.length && !pending) say('Drag photos to move them'); }
function mark(id) {
  const f = $(`#homeWall .ph[data-id="${id}"]`); if (!f) return;
  f.classList.add('ed-placed'); setTimeout(() => f.classList.remove('ed-placed'), 1200);
  return f;
}
addEventListener('sv:page', (e) => { page = e.detail; if (page === 'home' && on) start(); else drawBar(); });

// ---------- saving ----------
let chain = Promise.resolve();
function send(url, method, body) {
  pending++; say('Saving…');
  chain = chain.then(async () => {
    const r = await fetch('api/' + url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
    if (r.status === 401) throw new Error('Not saved. Please log in again in the admin.');
    if (!r.ok) throw new Error('Not saved. Please try again.');
  }).then(() => { pending--; if (!pending) say('Saved'); }, async (err) => {
    pending--; undo = [];
    try { await reload(); } catch {}
    say(/^Not saved/.test(err.message) ? err.message : 'Not saved. Is the site still running?', true);
  });
  return chain;
}
async function reload() {
  const d = await (await fetch('api/site')).json();
  site.photos = d.photos; tiles.clear();
  if (on && page === 'home') refresh();
}
// Pick up changes made in the admin in another tab.
addEventListener('focus', () => { if (on && page === 'home' && !pending && !drag && !$('dialog[open]')) reload().catch(() => {}); });

const items = () => site.homeList().map((p) => ({ id: p.id, col: p.hlCol ?? null }));
const snapshot = () => {
  // Columns as they are on screen, also for photos that were never placed by hand.
  const col = new Map();
  blocks.forEach((b) => b.cols?.forEach((c, i) => c.forEach((p) => col.set(p.id, i))));
  return { items: site.homeList().map((p) => ({ id: p.id, col: col.get(p.id) ?? null })) };
};
function apply(list) {
  const at = new Map(list.map((x, i) => [x.id, { i, col: x.col }]));
  for (const p of site.photos) { const a = at.get(p.id); p.highlight = !!a; p.hlOrder = a ? a.i : -1; p.hlCol = a ? a.col : null; }
}
// Reads the blocks back into one list. Photos are listed from top to bottom, which is also
// the order on phones.
function commit() {
  const out = [];
  for (const b of blocks) {
    if (b.big) { out.push({ id: b.big.id, col: null }); continue; }
    const at = [0, 0], h = [0, 0];
    while (at[0] < b.cols[0].length || at[1] < b.cols[1].length) {
      const c = at[1] >= b.cols[1].length || (at[0] < b.cols[0].length && h[0] <= h[1]) ? 0 : 1;
      const p = b.cols[c][at[c]++]; h[c] += site.span(p); out.push({ id: p.id, col: c });
    }
  }
  apply(out); refresh(); send('home', 'PUT', { items: out });
}
function stepBack() {
  const s = undo.pop(); if (!s) return;
  if (s.frame) { Object.assign(site.photos.find((p) => p.id === s.frame.id), s.frame.values); send('photos/' + s.frame.id, 'PATCH', s.frame.values); }
  apply(s.items); refresh(); send('home', 'PUT', { items: items() });
}

// ---------- moving ----------
const photo = (id) => site.photos.find((p) => p.id === id);
function lift(id) {
  for (const b of blocks) {
    if (b.big?.id === id) b.gone = true;
    b.cols = b.cols?.map((c) => c.map((p) => (p?.id === id ? null : p)));
  }
}
function place(id, spot) {
  const p = photo(id), b = blocks[spot.b];
  undo.push(snapshot());
  lift(id);
  if (svFrame.tile(p) === 'big') {
    // A full-width photo splits the two columns at the line.
    const cut = (f) => ({ cols: b.cols.map((c, i) => f(c, spot.cut[i])) });
    blocks.splice(spot.b, 1, cut((c, n) => c.slice(0, n)), { big: p }, cut((c, n) => c.slice(n)));
  } else b.cols[spot.c].splice(spot.i, 0, p);
  blocks = blocks.filter((x) => !x.gone);
  blocks.forEach((x) => { if (x.cols) x.cols = x.cols.map((c) => c.filter(Boolean)); });
  commit(); return mark(id);
}
function hide(id) {
  undo.push(snapshot()); lift(id);
  blocks = blocks.filter((x) => !x.gone);
  blocks.forEach((x) => { if (x.cols) x.cols = x.cols.map((c) => c.filter(Boolean)); });
  commit();
}
// Where a photo would land for a point on the screen, and where to draw the line.
function spotAt(x, y, big) {
  const pairs = [...document.querySelectorAll('#homeWall .cols')];
  const far = (r) => Math.max(r.top - y, y - r.bottom, 0);
  let n = 0, best = Infinity;
  pairs.forEach((el, i) => { const d = far(el.getBoundingClientRect()); if (d < best) { best = d; n = i; } });
  const colEls = [...pairs[n].children], c = Math.abs(x - mid(colEls[0])) <= Math.abs(x - mid(colEls[1])) ? 0 : 1;
  const above = (el, at) => [...el.children].filter((f) => { const r = f.getBoundingClientRect(); return r.top + r.height / 2 < at; }).length;
  const i = above(colEls[c], y), figs = [...colEls[c].children], pr = pairs[n].getBoundingClientRect(), cr = colEls[c].getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(pairs[n]).rowGap) || 0;
  const line = figs[i] ? figs[i].getBoundingClientRect().top - gap / 2 : figs.length ? figs[figs.length - 1].getBoundingClientRect().bottom + gap / 2 : pr.top;
  const area = big ? pr : cr;
  const cut = colEls.map((el, k) => (k === c ? i : above(el, line)));
  return { b: blocks.map((b, k) => (b.cols ? k : -1)).filter((k) => k >= 0)[n], c, i, cut, line, left: area.left, width: area.width };
}
const mid = (el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };

function startDrag() {
  const p = photo(drag.id);
  drag.big = svFrame.tile(p) === 'big';
  document.documentElement.classList.add('ed-dragging');
  $(`#homeWall .ph[data-id="${drag.id}"]`)?.classList.add('ed-moving');
  drag.ghost = document.createElement('div'); drag.ghost.className = 'ed-ghost';
  drag.ghost.innerHTML = `<img src="${esc(p.thumb)}" alt="">`;
  drag.line = document.createElement('div'); drag.line.className = 'ed-line';
  document.body.append(drag.ghost, drag.line);
  drag.live = true; tick();
}
// The grid sits beside the page, or on phones along the bottom.
const overTray = (x, y) => { if (tray.hidden) return false; const r = tray.getBoundingClientRect(); return x >= r.left && y >= r.top; };
const floor = () => { const r = tray.getBoundingClientRect(); return tray.hidden || r.left > 0 ? innerHeight : r.top; };
function tick() {
  if (!drag?.live) return;
  // Scroll when the photo is held near the top or bottom of the screen.
  const edge = 110, low = floor(), over = overTray(drag.x, drag.y);
  const push = over ? 0 : drag.y < edge ? drag.y - edge : drag.y > low - edge && drag.y < low ? drag.y - (low - edge) : 0;
  if (push) scrollBy({ top: push / 4, behavior: 'instant' });
  drag.ghost.style.transform = `translate(${drag.x + 14}px,${drag.y + 14}px)`;
  drag.spot = over ? null : spotAt(drag.x, drag.y, drag.big);
  tray.classList.toggle('over', over && !!photo(drag.id).highlight);
  drag.line.style.display = drag.spot ? '' : 'none';
  if (drag.spot) Object.assign(drag.line.style, { top: `${drag.spot.line}px`, left: `${drag.spot.left}px`, width: `${drag.spot.width}px` });
  requestAnimationFrame(tick);
}
function endDrag(drop) {
  const d = drag; drag = null;
  if (!d?.live) return false;
  d.ghost.remove(); d.line.remove();
  document.documentElement.classList.remove('ed-dragging');
  document.querySelectorAll('.ed-moving').forEach((f) => f.classList.remove('ed-moving'));
  tray.classList.remove('over');
  if (drop && d.spot) place(d.id, d.spot);
  else if (drop && overTray(d.x, d.y) && photo(d.id).highlight) hide(d.id);
  return true;
}
document.addEventListener('pointerdown', (e) => {
  if (!document.body.classList.contains('ed-on') || e.button) return;
  const el = e.target.closest('#homeWall .ph, .ed-strip button'); if (!el) return;
  const grip = e.target.closest('.ed-grip');
  if (e.target.closest('.ed-tools') && !grip) return;
  // Fingers scroll the page, so touch dragging starts from the handle only.
  if (e.pointerType !== 'mouse' && !grip) return;
  drag = { id: el.dataset.id, pid: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
  if (e.pointerType === 'mouse') e.preventDefault();
});
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pid) return;
  drag.x = e.clientX; drag.y = e.clientY;
  if (!drag.live && Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 6) startDrag();
});
let dragged = false;
addEventListener('pointerup', (e) => {
  if (!drag || e.pointerId !== drag.pid) return;
  if (drag.live) { drag.x = e.clientX; drag.y = e.clientY; drag.spot = overTray(drag.x, drag.y) ? null : spotAt(drag.x, drag.y, drag.big); }
  dragged = endDrag(true); setTimeout(() => { dragged = false; });
});
addEventListener('pointercancel', () => endDrag(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) endDrag(false); });

// ---------- buttons on each photo, the tray, and the keyboard ----------
document.addEventListener('click', (e) => {
  if (!document.body.classList.contains('ed-on') || dragged) return;
  const act = e.target.dataset?.act, fig = e.target.closest('#homeWall .ph'), pick = e.target.closest('.ed-strip button');
  if (act === 'hide') hide(fig.dataset.id);
  if (act === 'frame') {
    const p = photo(fig.dataset.id);
    svFramer.open(p, { save: async (v) => {
      const defaults = { tile: 'auto', big: false, zoom: 1, fx: 50, fy: 50, rot: 0 };
      undo.push({ ...snapshot(), frame: { id: p.id, values: Object.fromEntries(FRAME.map((k) => [k, p[k] ?? defaults[k]])) } });
      const now = snapshot().items;
      Object.assign(p, v); apply(now); refresh(); mark(p.id);
      send('photos/' + p.id, 'PATCH', v); send('home', 'PUT', { items: snapshot().items });
    } });
  }
  if (pick) {
    const p = photo(pick.dataset.id), r = $('#homeWall').getBoundingClientRect(), y = floor() * 0.45;
    // Click to add: goes into the column with the nearest gap to the middle of the screen.
    const s = [0.25, 0.75].map((k) => spotAt(r.left + r.width * k, y, svFrame.tile(p) === 'big')).sort((a, b) => Math.abs(a.line - y) - Math.abs(b.line - y))[0];
    place(p.id, s)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
});
document.addEventListener('keydown', (e) => {
  const f = e.target; if (!document.body.classList.contains('ed-on') || !f.matches?.('#homeWall .ph') || !/^Arrow/.test(e.key)) return;
  const id = f.dataset.id, col = f.parentElement; if (!col.classList.contains('col')) return;
  e.preventDefault();
  const pair = col.parentElement, c = [...pair.children].indexOf(col), i = [...col.children].indexOf(f);
  const b = blocks.findIndex((x) => x.cols?.[c].some((p) => p.id === id));
  let to = null;
  if (e.key === 'ArrowUp') to = i > 0 ? { b, c, i: i - 1 } : blocks[b - 2] && { b: b - 2, c, i: blocks[b - 2].cols[c].length };
  if (e.key === 'ArrowDown') to = i < col.children.length - 1 ? { b, c, i: i + 2 } : blocks[b + 2] && { b: b + 2, c, i: 0 };
  if ((e.key === 'ArrowLeft' && c === 1) || (e.key === 'ArrowRight' && c === 0)) {
    const r = f.getBoundingClientRect();
    to = { b, c: 1 - c, i: [...pair.children[1 - c].children].filter((x) => { const q = x.getBoundingClientRect(); return q.top + q.height / 2 < r.top + r.height / 2; }).length };
  }
  if (to) { const n = place(id, to); n?.focus({ preventScroll: true }); n?.scrollIntoView({ block: 'nearest' }); }
});
drawBar();
}
