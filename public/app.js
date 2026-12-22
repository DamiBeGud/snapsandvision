// snapsandvisions public site. Everything is drawn from /api/site (photos + settings),
// so photos added in the admin page show up here without touching code.
{
const SRC = window.SITE_DATA_URL || 'api/site';
const PREVIEW = !!window.PREVIEW;
// Artists named in the "Shot from the pit" list even before their photos are uploaded.
// Never add Sting here (contract-bound).
const NAMES = ['Jason Derulo', 'Simple Minds', 'Judas Priest', 'Moby', 'Jean-Michel Jarre', 'Bryan Adams', 'Ricky Martin', 'Tom Jones', 'Tom Odell', 'Parni Valjak', 'Zabranjeno Pušenje', 'Edo Maajka', 'Goran Bare', 'Prljavo Kazalište', 'Plavi Orkestar', 'Vlatko Stefanovski', 'Bajaga', 'Damir Urban', 'Miach'];

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const year = (p) => (p.date || '').slice(0, 4);
const cap = (p) => [p.artist, year(p)].filter(Boolean).join(', ');
let data = { photos: [], settings: {} };
let lbList = [];

const byOrder = (key) => (a, b) => ((a[key] ?? -1) < 0 ? 999 : a[key]) - ((b[key] ?? -1) < 0 ? 999 : b[key]) || a.order - b.order;
const slug = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Band shoots (the admin's Portraits group) have their own page, apart from the concerts.
const isPortrait = (p) => p.gallery === 'off-stage';
const concertPhotos = () => data.photos.filter((p) => !isPortrait(p));
const hasPhotos = (name) => concertPhotos().some((p) => p.artist === name);
const gallery = (g) => data.photos.filter((p) => p.gallery === g).sort((a, b) => a.order - b.order);

// ---------- photo wall ----------
// Two independent columns with even gaps. Photos keep their own proportions, so nothing is
// cropped unless a tile size or zoom was set in the admin (see frame.js).
const span = (p) => 1 / svFrame.ratio(p) + 0.1; // height of a photo plus its gap, in column widths

// Splits a list into blocks: { big: photo } or { cols: [[...], [...]] }. A photo goes to the
// column it was placed in by hand (0 or 1), otherwise under whichever column is shorter so far.
function layout(list, colOf = () => null) {
  const blocks = [];
  let cur = null, h;
  for (const p of list) {
    if (svFrame.tile(p) === 'big') { blocks.push({ big: p }); cur = null; continue; }
    if (!cur) { blocks.push(cur = { cols: [[], []] }); h = [0, 0]; }
    const own = colOf(p), c = own === 0 || own === 1 ? own : h[0] <= h[1] ? 0 : 1;
    cur.cols[c].push(p); h[c] += span(p);
  }
  return blocks;
}
function figure(p, i) {
  return `
    <figure class="ph" tabindex="0" style="--r:${svFrame.ratio(p).toFixed(4)}" data-i="${i}" data-id="${esc(p.id)}">
      <img src="${esc(p.thumb)}" srcset="${esc(p.thumb)} 900w, ${esc(p.src)} 2500w" sizes="(max-width:640px) 300px, ${svFrame.tile(p) === 'big' ? '80vw' : '40vw'}" alt="${esc(p.artist ? `${p.artist} live` : 'Concert photo')}" loading="lazy" style="${svFrame.css(p)}">
      ${cap(p) ? `<figcaption>${esc(cap(p))}</figcaption>` : ''}
    </figure>`;
}
function columns(blocks, list) {
  const fig = (p) => figure(p, list.indexOf(p));
  return `<div class="wall wall-2">${blocks.map((b) => (b.big ? fig(b.big)
    : `<div class="cols">${b.cols.map((c) => `<div class="col">${c.map(fig).join('')}</div>`).join('')}</div>`)).join('')}</div>`;
}
function wall(list, colOf) {
  // Phones get one column in list order.
  return `${columns(layout(list, colOf), list)}<div class="wall wall-1">${list.map(figure).join('')}</div>`;
}
function bindWall(root, list) {
  root.querySelectorAll('.ph').forEach((el) => {
    const open = () => openLb(list, +el.dataset.i);
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
}

// ---------- views ----------
const homeList = () => data.photos.filter((p) => p.highlight).sort(byOrder('hlOrder'));
function home() {
  // The wall is exactly the photos picked with "Home page" in the admin, in that order.
  let list = homeList();
  if (!list.length) list = data.photos.slice(0, 36);
  const names = [...new Set([...NAMES, ...concertPhotos().map((p) => p.artist).filter(Boolean)])];
  return {
    html: `<div id="homeWall">${wall(list, (p) => p.hlCol)}</div>
    <section class="names-block">
      <h2>Shot from the pit</h2>
      <div class="names">${names.map((n) => (hasPhotos(n) ? `<a href="#artist/${slug(n)}">${esc(n)}</a>` : `<span>${esc(n)}</span>`)).join('')}</div>
    </section>`,
    after(root) { bindWall(root, list); },
  };
}

// Artists overview: one cover per artist, newest show first.
function artistList() {
  const by = new Map();
  for (const p of concertPhotos()) { if (p.artist) (by.get(p.artist) || by.set(p.artist, []).get(p.artist)).push(p); }
  return [...by.entries()].map(([name, list]) => {
    const sorted = list.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    // Prefer a photo of the artist over a crowd shot, and a home page pick over the rest.
    const best = (p) => (p.gallery !== 'crowd-venue' ? 0 : 2) + (p.highlight ? 0 : 1);
    const cover = list.slice().sort((a, b) => best(a) - best(b) || byOrder('hlOrder')(a, b))[0];
    const years = [...new Set(list.map(year).filter(Boolean))].sort();
    return { name, cover, years, latest: sorted[0].date || '' };
  }).sort((a, b) => b.latest.localeCompare(a.latest) || a.name.localeCompare(b.name));
}
function artists() {
  const list = artistList();
  return {
    html: `<header class="head"><h1>Concerts</h1><p class="lead">Pick an artist to see the full set from the show.</p></header>
      <div class="artists cols">${[0, 1].map((c) => `<div class="col">${list.filter((_, i) => i % 2 === c).map((a) => `
        <a class="artist-card" href="#artist/${slug(a.name)}">
          <img src="${esc(a.cover.thumb)}" alt="${esc(a.name)}" loading="lazy" width="${a.cover.w}" height="${a.cover.h}">
          <b>${esc(a.name)}</b><small>${a.years.join(', ')}</small>
        </a>`).join('')}</div>`).join('')}</div>`,
  };
}

// One page per artist: every photo of them, newest show first.
function artist(id) {
  const list = concertPhotos().filter((p) => slug(p.artist || '') === id)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.order - b.order);
  if (!list.length) return artists();
  const name = list[0].artist;
  const years = [...new Set(list.map(year).filter(Boolean))].sort().join(', ');
  return {
    html: `<header class="head"><p class="crumb"><a href="#concerts">Concerts</a> /</p><h1>${esc(name)}</h1><p class="lead">${years}</p></header>
      ${wall(list)}`,
    after(root) { bindWall(root, list); },
  };
}

// Band shoots, one section per band, newest first.
function portraits() {
  const by = new Map();
  data.photos.filter(isPortrait).sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.order - b.order)
    .forEach((p) => { const k = p.artist || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(p); });
  const bands = [...by.entries()];
  return {
    html: `<header class="head"><h1>Portraits</h1><p class="lead">Band shoots away from the stage.</p></header>
      ${bands.length ? bands.map(([name, list]) => `<section class="shoot">${name ? `<h2>${esc(name)}</h2>` : ''}${wall(list)}</section>`).join('') : '<p class="note">Photos are coming soon.</p>'}`,
    after(root) { root.querySelectorAll('.shoot').forEach((el, i) => bindWall(el, bands[i][1])); },
  };
}

function about() {
  return {
    html: `<section class="about">
      <img src="photos/about.jpg?v=${esc(data.settings.aboutV || 1)}" alt="Muhamed Talić holding a 70-200mm lens" loading="lazy">
      <div>
        <h1>About</h1>
        <p class="lead">I'm Muhamed Talić, a concert photographer based in ${esc(data.settings.location || 'Bihać, Bosnia and Herzegovina')}. I've been photographing for seven years, and for almost four of them I've shot concerts for music-box.hr, where I learned to compose fast, work in tight photo pits and get the shot in the few songs you're given.</p>
        <p>Music has always been at the centre of my life, and concert photography puts me right inside it. I've photographed Jason Derulo, Simple Minds, Judas Priest, Moby, Jean-Michel Jarre, Bryan Adams and Ricky Martin, along with leading Balkan artists including Parni Valjak, Zabranjeno Pušenje, Edo Maajka, Goran Bare, Plavi Orkestar and Miach, and many more shows than this site can hold. Off stage, I shoot band portraits too, like my session with Pula speed rock band Liquid Supercharge.</p>
        <p>I treat photography as a craft, and I'm always working to grow as an artist and as a photographer. Now I want to take it on the road, touring with a band or working with an agency.</p>
        <p style="margin-top:28px"><a class="btn" href="#contact">Get in touch</a></p>
      </div>
    </section>`,
  };
}

function work() {
  const pick = (pred) => data.photos.find(pred) || data.photos[0] || {};
  const live = pick((p) => p.highlight && !p.bw && p.gallery === 'on-stage' && p.w > p.h);
  const tour = pick((p) => p.gallery === 'crowd-venue' && !p.bw && p.w > p.h);
  const band = pick((p) => p.gallery === 'off-stage' && p.w > p.h);
  const svc = [
    ['Live coverage', 'Single shows and festival sets, from the pit, the floor and the back of the room. Artist, crowd and venue in one set.', live],
    ['Touring', 'I\'m available to join a band on the road and photograph the shows, soundchecks, travel days and life backstage.', tour],
    ['Band portraits', 'Press and promo shoots with character, on location or in your own space.', band],
  ];
  return {
    html: `<header class="head"><h1>Work with me</h1>
      <p class="lead">Concert photographer based in Bihać, Bosnia and Herzegovina. Almost four years in the photo pit for music-box.hr. Available for tours, bands and agencies.</p></header>
      <div class="services">${svc.map(([t, d, p]) => `
        <article class="svc"><img src="${esc(p.thumb)}" alt="${esc(cap(p))}" loading="lazy"><h3>${t}</h3><p>${d}</p></article>`).join('')}</div>
      <p style="margin-top:40px"><a class="btn" href="#contact">Send a booking request</a></p>`,
  };
}

function contact() {
  const s = data.settings;
  const ig = (s.instagram || '').replace(/^@/, '');
  return {
    html: `<section class="contact">
      <div>
        <h1>Contact</h1>
        <p class="lead">Touring soon or need a photographer for a show? Tell me about it.</p>
        <dl>
          <dt>Based in</dt><dd>${esc(s.location || 'Bihać, Bosnia and Herzegovina')}</dd>
          ${s.email ? `<dt>Email</dt><dd><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></dd>` : ''}
          ${ig ? `<dt>Instagram</dt><dd><a href="https://instagram.com/${esc(ig)}">@${esc(ig)}</a></dd>` : ''}
        </dl>
      </div>
      <form class="form" id="form" novalidate>
        <label>Your name<input id="f-name" name="name" autocomplete="name" required></label>
        <label>Email<input id="f-email" name="email" type="email" autocomplete="email" required></label>
        <label>Band or agency<input id="f-org" name="org" autocomplete="organization"></label>
        <label>Dates<input id="f-dates" name="dates" placeholder="e.g. 12–20 June 2027"></label>
        <label class="full">Cities<input id="f-city" name="city"></label>
        <label class="full">Message<textarea id="f-message" name="message" required></textarea></label>
        <label class="hp" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
        <div class="full"><button class="btn" type="submit">Send request</button></div>
        <p class="status" id="status" role="status"></p>
      </form>
    </section>`,
    after(root) {
      const form = $('#form', root), st = $('#status', root);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(form));
        st.className = 'status';
        if (!body.name || !/^\S+@\S+\.\S+$/.test(body.email) || !body.message) { st.textContent = 'Please add your name, a valid email and a message.'; st.classList.add('err'); return; }
        if (PREVIEW) { st.textContent = 'This is a preview, so nothing was sent. The form works once the site is live.'; st.classList.add('err'); return; }
        try {
          const r = await fetch('api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error || 'Something went wrong.');
          form.reset(); st.textContent = 'Thanks, your request is in. I will get back to you soon.'; st.classList.add('ok');
        } catch (err) { st.textContent = err.message; st.classList.add('err'); }
      });
    },
  };
}

// ---------- lightbox ----------
const lb = $('#lb'), track = $('#lbTrack');
let lbFrom = null;
function openLb(list, i) {
  saveScroll();
  lbList = list; lbFrom = document.activeElement;
  track.innerHTML = list.map((p) => `<div class="lb-slide"><img src="${esc(p.src)}" alt="${esc(cap(p))}" loading="lazy"><p>${esc(cap(p))}</p></div>`).join('');
  lb.hidden = false; document.body.style.overflow = 'hidden';
  // The viewer gets its own history step, so Back closes it instead of leaving the page.
  try { history.pushState({ ...history.state, viewer: true }, ''); } catch {}
  requestAnimationFrame(() => { track.children[i]?.scrollIntoView({ behavior: 'instant', inline: 'center' }); $('#lbClose').focus(); });
}
function hideLb() {
  if (lb.hidden) return;
  lb.hidden = true; track.innerHTML = ''; document.body.style.overflow = '';
  lbFrom?.focus({ preventScroll: true });
}
function closeLb() { if (history.state?.viewer) history.back(); else hideLb(); }
addEventListener('popstate', () => { if (!history.state?.viewer) hideLb(); });

// ---------- scroll position ----------
// Remembered on each history step, so Back returns to the same spot.
try { history.scrollRestoration = 'manual'; } catch {}
function saveScroll() { try { history.replaceState({ ...history.state, y: Math.round(scrollY) }, ''); } catch {} }
let scrollTimer;
addEventListener('scroll', () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(saveScroll, 200); }, { passive: true });
addEventListener('click', (e) => { if (e.target.closest('a')) { clearTimeout(scrollTimer); saveScroll(); } }, true);

function step(d) { const w = track.clientWidth; track.scrollTo({ left: Math.round(track.scrollLeft / w + d) * w, behavior: 'smooth' }); }
$('#lbClose').addEventListener('click', closeLb);
$('#lbPrev').addEventListener('click', () => step(-1));
$('#lbNext').addEventListener('click', () => step(1));
addEventListener('keydown', (e) => {
  if (lb.hidden) return;
  if (e.key === 'Escape') closeLb();
  if (e.key === 'ArrowLeft') step(-1);
  if (e.key === 'ArrowRight') step(1);
});

// ---------- side menu ----------
const side = $('#side'), subBtn = $('#subBtn'), artistMenu = $('#artistMenu');
function fillArtistMenu() {
  const names = [...new Set(concertPhotos().map((p) => p.artist).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  artistMenu.innerHTML = `<a href="#concerts" class="all" data-a="all">All artists</a>${names.map((n) => `<a href="#artist/${slug(n)}" data-a="${slug(n)}">${esc(n)}</a>`).join('')}`;
}
function openSub(open) { subBtn.setAttribute('aria-expanded', String(open)); artistMenu.hidden = !open; }
subBtn.addEventListener('click', () => openSub(artistMenu.hidden));
$('#menuBtn').addEventListener('click', () => {
  const open = side.classList.toggle('open');
  $('#menuBtn').setAttribute('aria-expanded', String(open));
});

// ---------- router ----------
function route() {
  clearTimeout(scrollTimer);
  hideLb();
  let h = location.hash.slice(1) || 'home';
  // A band with only portraits has no concert page, so its link opens Portraits.
  const own = data.photos.filter((p) => `artist/${slug(p.artist || '')}` === h);
  if (own.length && own.every(isPortrait)) h = 'portraits';
  const art = h.startsWith('artist/') ? h.slice(7) : null;
  // Old gallery links (on-stage etc.) land on the artists overview.
  const isConcerts = art || ['concerts', 'artists', 'on-stage', 'crowd-venue'].includes(h);
  const page = h === 'off-stage' ? 'portraits' : h;
  const key = isConcerts ? 'concerts' : (['portraits', 'about', 'work', 'contact'].includes(page) ? page : 'home');
  const v = art ? () => artist(art) : isConcerts ? artists : { home, portraits, about, work, contact }[key];
  const out = v();
  const root = $('#view');
  root.innerHTML = out.html;
  out.after?.(root);
  document.querySelectorAll('nav>a, .sub-row a').forEach((a) => a.classList.toggle('on', a.dataset.r === key));
  artistMenu.querySelectorAll('a').forEach((a) => a.classList.toggle('on', a.dataset.a === (art || (isConcerts ? 'all' : ''))));
  openSub(!!isConcerts);
  side.classList.remove('open'); $('#menuBtn').setAttribute('aria-expanded', 'false');
  // A new page starts at the top; Back and Forward return to where you were.
  scrollTo(0, history.state?.y || 0);
  dispatchEvent(new CustomEvent('sv:page', { detail: key }));
}
addEventListener('hashchange', route);
// Tapping the page you're already on closes the phone menu and goes to the top.
side.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || a.getAttribute('href') !== (location.hash || '#home')) return;
  side.classList.remove('open'); $('#menuBtn').setAttribute('aria-expanded', 'false');
  scrollTo(0, 0);
});

// Used by the home page editor (admin/edit.js), which only loads for a logged-in admin.
window.svSite = { get photos() { return data.photos; }, set photos(p) { data.photos = p; }, homeList, layout, columns, span, cap, route };

fetch(SRC).then((r) => r.json()).then((d) => {
  data = d;
  const s = d.settings || {};
  const links = [];
  if (s.instagram) links.push(`<a href="https://instagram.com/${esc(s.instagram.replace(/^@/, ''))}">Instagram @${esc(s.instagram.replace(/^@/, ''))}</a>`);
  if (s.email) links.push(`<a href="mailto:${esc(s.email)}">${esc(s.email)}</a>`);
  $('#sideLinks').innerHTML = links.join('');
  if (s.location) $('#sideLoc').textContent = `based in ${s.location.split(',')[0]}`;
  $('#copy').textContent = `© ${new Date().getFullYear()} Muhamed Talić`;
  fillArtistMenu();
  route();
}).catch(() => { $('#view').innerHTML = '<p class="loading">Could not load the photos. Please refresh the page.</p>'; });
}
