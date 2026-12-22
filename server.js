// snapsandvisions: portfolio site + photo admin.
// Data lives in DATA_DIR (photos as plain JPG files, everything else in JSON),
// so moving hosts means copying that one folder.
const express = require('express');
const multer = require('multer');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('sv:' + ADMIN_PASSWORD).digest('hex');
const GALLERIES = ['on-stage', 'crowd-venue', 'off-stage'];

fs.mkdirSync(PHOTO_DIR, { recursive: true });
if (!ADMIN_PASSWORD) console.warn('ADMIN_PASSWORD is not set: the admin page will refuse every login.');

// ---------- tiny JSON store ----------
const file = (n) => path.join(DATA_DIR, n);
function load(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
}
function save(name, value) {
  const tmp = file(name + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file(name));
}
const getPhotos = () => load('photos.json', []);
// Shown on the About page until a bio is saved in Settings.
const BIO = [
  "I'm Muhamed Talić, a concert photographer from Bihać, Bosnia and Herzegovina. I've been taking photos for seven years, almost four of them from the pit for music-box.hr. You get a few songs, no second takes and very little room to move. That's where I learned to be fast.",
  "We photographers freeze things that were never meant to stand still: a singer halfway through a scream, a drumstick in mid-air, a whole crowd shouting the same word. Through my lens I've captured Judas Priest, Nick Cave, Simple Minds, Moby, Jean-Michel Jarre, Bryan Adams, Ricky Martin and Jason Derulo. From closer to home, there's Parni Valjak, Zabranjeno Pušenje, Edo Maajka, Goran Bare, Gibonni, Plavi Orkestar and Miach.",
  'The song is over in four minutes. The photo stays.',
].join('\n\n');
const getSettings = () => ({ email: '', instagram: '', location: 'Bihać, Bosnia and Herzegovina', bio: BIO, ...load('settings.json', {}) });

// ---------- auth: one password, signed cookie ----------
const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('hex');
function makeToken() {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 30; // 30 days
  return `${exp}.${sign(String(exp))}`;
}
function validToken(t) {
  if (!t || !t.includes('.')) return false;
  const [exp, mac] = t.split('.');
  const good = sign(exp);
  return mac.length === good.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good)) && Number(exp) > Date.now();
}
function cookie(req, name) {
  const m = (req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}
function auth(req, res, next) {
  if (validToken(cookie(req, 'sv_admin'))) return next();
  res.status(401).json({ error: 'Not logged in' });
}

// ---------- arranging: ~2 colour to 1 B&W, similar moods side by side ----------
function arrange(list) {
  const colour = list.filter((p) => !p.bw).sort((a, b) => (a.hue ?? 0) - (b.hue ?? 0));
  const mono = list.filter((p) => p.bw);
  const out = [];
  let c = 0, m = 0, run = 0;
  while (c < colour.length || m < mono.length) {
    const wantMono = m < mono.length && (run >= 2 || c >= colour.length);
    if (wantMono) { out.push(mono[m++]); run = 0; } else { out.push(colour[c++]); run++; }
  }
  return out;
}
function applyOrder(photos, gallery, ids) {
  ids.forEach((id, i) => { const p = photos.find((x) => x.id === id && x.gallery === gallery); if (p) p.order = i; });
}

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.get('/healthz', (req, res) => {
  try {
    fs.accessSync(DATA_DIR, fs.constants.W_OK | fs.constants.X_OK);
    fs.accessSync(PHOTO_DIR, fs.constants.W_OK | fs.constants.X_OK);
    res.sendStatus(ADMIN_PASSWORD ? 200 : 503);
  } catch {
    res.sendStatus(503);
  }
});

app.get('/api/site', (req, res) => {
  const photos = getPhotos().sort((a, b) => a.order - b.order);
  res.json({ photos, settings: getSettings() });
});

app.post('/api/login', (req, res) => {
  const pw = String(req.body?.password || '');
  const ok = ADMIN_PASSWORD && pw.length === ADMIN_PASSWORD.length &&
    crypto.timingSafeEqual(Buffer.from(pw), Buffer.from(ADMIN_PASSWORD));
  if (!ok) return res.status(401).json({ error: 'Wrong password' });
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sv_admin=${makeToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}`);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'sv_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/me', auth, (req, res) => res.json({ ok: true }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 2 } });
app.post('/api/photos', auth, upload.fields([{ name: 'large', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]), (req, res) => {
  const large = req.files?.large?.[0], thumb = req.files?.thumb?.[0];
  if (!large || !thumb) return res.status(400).json({ error: 'Missing image' });
  const isJpeg = (b) => b[0] === 0xff && b[1] === 0xd8;
  if (!isJpeg(large.buffer) || !isJpeg(thumb.buffer)) return res.status(400).json({ error: 'Images must be JPEG' });
  const b = req.body;
  const gallery = GALLERIES.includes(b.gallery) ? b.gallery : 'on-stage';
  const id = crypto.randomBytes(6).toString('hex');
  fs.writeFileSync(path.join(PHOTO_DIR, `${id}.jpg`), large.buffer);
  fs.writeFileSync(path.join(PHOTO_DIR, `${id}-t.jpg`), thumb.buffer);
  const photos = getPhotos();
  const photo = {
    id, src: `photos/${id}.jpg`, thumb: `photos/${id}-t.jpg`,
    w: Number(b.w) || 2500, h: Number(b.h) || 1667,
    gallery, artist: String(b.artist || '').slice(0, 120), date: /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : '',
    bw: b.bw === 'true', hue: Number(b.hue) || 0,
    hero: false, highlight: false,
    order: Math.max(-1, ...photos.filter((p) => p.gallery === gallery).map((p) => p.order)) + 1,
    added: new Date().toISOString(), file: String(b.filename || '').slice(0, 200),
  };
  photos.push(photo);
  save('photos.json', photos);
  res.json(photo);
});

app.patch('/api/photos/:id', auth, (req, res) => {
  const photos = getPhotos();
  const p = photos.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  if (typeof b.artist === 'string') p.artist = b.artist.slice(0, 120);
  if (typeof b.date === 'string' && (b.date === '' || /^\d{4}-\d{2}-\d{2}$/.test(b.date))) p.date = b.date;
  // Newly picked hero / home photos go to the end of their list; reorder them in the admin.
  const nextOf = (flag, key) => Math.max(-1, ...photos.filter((x) => x[flag] && x !== p).map((x) => x[key] ?? -1)) + 1;
  if (typeof b.hero === 'boolean' && b.hero !== p.hero) { p.hero = b.hero; p.heroOrder = b.hero ? nextOf('hero', 'heroOrder') : -1; }
  if (typeof b.big === 'boolean') p.big = b.big;
  // Framing on the wall: tile size, zoom, focus point (percent) and rotation (degrees).
  if (['auto', 'land', 'port', 'tall', 'big'].includes(b.tile)) p.tile = b.tile;
  const num = (x, lo, hi) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : undefined);
  if (num(b.zoom, 1, 4) !== undefined) p.zoom = num(b.zoom, 1, 4);
  if (num(b.fx, 0, 100) !== undefined) p.fx = num(b.fx, 0, 100);
  if (num(b.fy, 0, 100) !== undefined) p.fy = num(b.fy, 0, 100);
  if (num(b.rot, -180, 180) !== undefined) p.rot = num(b.rot, -180, 180);
  if (typeof b.highlight === 'boolean' && b.highlight !== p.highlight) { p.highlight = b.highlight; p.hlOrder = b.highlight ? nextOf('highlight', 'hlOrder') : -1; delete p.hlCol; }
  if (GALLERIES.includes(b.gallery) && b.gallery !== p.gallery) {
    p.gallery = b.gallery;
    p.order = Math.max(-1, ...photos.filter((x) => x.gallery === b.gallery && x !== p).map((x) => x.order)) + 1;
  }
  save('photos.json', photos);
  res.json(p);
});

// Renames an artist on every photo. Using a name that already exists joins the two.
app.post('/api/rename-artist', auth, (req, res) => {
  const from = req.body?.from, to = String(req.body?.to || '').trim().slice(0, 120);
  if (typeof from !== 'string' || !to) return res.status(400).json({ error: 'Please type the new name.' });
  const photos = getPhotos(), hit = photos.filter((p) => p.artist === from);
  if (!hit.length) return res.status(404).json({ error: 'No photos have that name any more.' });
  hit.forEach((p) => { p.artist = to; });
  save('photos.json', photos);
  res.json({ count: hit.length });
});

app.delete('/api/photos/:id', auth, (req, res) => {
  const photos = getPhotos();
  const i = photos.findIndex((x) => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Not found' });
  const [p] = photos.splice(i, 1);
  for (const f of [p.src, p.thumb]) fs.rmSync(path.join(DATA_DIR, f), { force: true });
  save('photos.json', photos);
  res.json({ ok: true });
});

app.post('/api/order', auth, (req, res) => {
  const { gallery, ids } = req.body || {};
  if (!Array.isArray(ids)) return res.status(400).json({ error: 'Bad order' });
  const photos = getPhotos();
  const lists = { home: ['highlight', 'hlOrder'], hero: ['hero', 'heroOrder'] };
  if (lists[gallery]) {
    const [flag, key] = lists[gallery];
    ids.forEach((id, i) => { const p = photos.find((x) => x.id === id && x[flag]); if (p) p[key] = i; });
  } else if (GALLERIES.includes(gallery)) applyOrder(photos, gallery, ids);
  else return res.status(400).json({ error: 'Bad order' });
  save('photos.json', photos);
  res.json({ ok: true });
});

// The whole home page wall at once: which photos, in what order, and in which column (0 or 1).
app.put('/api/home', auth, (req, res) => {
  const items = req.body?.items;
  if (!Array.isArray(items)) return res.status(400).json({ error: 'Bad order' });
  const photos = getPhotos();
  const place = new Map(items.map((x, i) => [x?.id, { i, col: x?.col }]));
  for (const p of photos) {
    const at = place.get(p.id);
    p.highlight = !!at;
    p.hlOrder = at ? at.i : -1;
    if (at && (at.col === 0 || at.col === 1)) p.hlCol = at.col; else delete p.hlCol;
  }
  save('photos.json', photos);
  res.json({ ok: true });
});

app.post('/api/arrange', auth, (req, res) => {
  const { gallery } = req.body || {};
  if (!GALLERIES.includes(gallery)) return res.status(400).json({ error: 'Bad gallery' });
  const photos = getPhotos();
  applyOrder(photos, gallery, arrange(photos.filter((p) => p.gallery === gallery)).map((p) => p.id));
  save('photos.json', photos);
  res.json({ ok: true });
});

const aboutUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
app.post('/api/about-photo', auth, aboutUpload.single('photo'), (req, res) => {
  const f = req.file;
  if (!f || f.buffer[0] !== 0xff || f.buffer[1] !== 0xd8) return res.status(400).json({ error: 'Please upload a JPEG' });
  fs.writeFileSync(path.join(PHOTO_DIR, 'about.jpg'), f.buffer);
  const s = getSettings(); s.aboutV = Date.now(); save('settings.json', s);
  res.json({ ok: true });
});

app.put('/api/settings', auth, (req, res) => {
  const s = getSettings();
  for (const k of ['email', 'instagram', 'location']) if (typeof req.body?.[k] === 'string') s[k] = req.body[k].slice(0, 200);
  if (typeof req.body?.bio === 'string') s.bio = req.body.bio.replace(/\r\n/g, '\n').trim().slice(0, 5000);
  save('settings.json', s);
  res.json(s);
});

// Booking requests are kept in data/messages.json and shown in the admin page. With MAIL_USER and
// MAIL_PASS set, each one is also emailed to the booking email from Settings.
const { MAIL_USER, MAIL_PASS, MAIL_HOST = 'smtp.gmail.com' } = process.env;
const MAIL_PORT = Number(process.env.MAIL_PORT) || 465;
const mailer = MAIL_USER && MAIL_PASS
  ? nodemailer.createTransport({ host: MAIL_HOST, port: MAIL_PORT, secure: MAIL_PORT === 465, requireTLS: MAIL_PORT !== 465 && MAIL_HOST !== 'localhost', auth: { user: MAIL_USER, pass: MAIL_PASS }, connectionTimeout: 15000 })
  : null;
if (!mailer) console.warn('MAIL_USER and MAIL_PASS are not set: booking requests only show in the admin page.');
function mailBooking(m) {
  if (!mailer) return;
  const rows = [['Name', m.name], ['Email', m.email], ['Band or agency', m.org], ['Dates', m.dates], ['Cities', m.city]];
  mailer.sendMail({
    from: { name: 'snapsandvisions website', address: MAIL_USER },
    to: getSettings().email || MAIL_USER,
    replyTo: { name: m.name, address: m.email },
    subject: `Booking request from ${[m.name, m.org].filter(Boolean).join(', ')}`,
    text: `${rows.filter((x) => x[1]).map((x) => x.join(': ')).join('\n')}\n\n${m.message}\n\nReply to this email to answer them.`,
  }).catch((err) => console.error('Booking email not sent (the request is saved in the admin):', err.message));
}

// Limits go by the sender's email address: behind a proxy every visitor can share one IP address.
let recent = [];
app.post('/api/contact', (req, res) => {
  const now = Date.now(), b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot field for bots
  const msg = {};
  for (const k of ['name', 'email', 'org', 'dates', 'city', 'message']) msg[k] = String(b[k] || '').replace(k === 'message' ? /\0/g : /[\r\n\0]+/g, ' ').slice(0, k === 'message' ? 4000 : 200).trim();
  if (!msg.name || !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(msg.email) || !msg.message) return res.status(400).json({ error: 'Please add your name, a valid email and a message.' });
  recent = recent.filter((r) => now - r.at < 600000);
  if (recent.length >= 30 || recent.some((r) => r.email === msg.email.toLowerCase() && now - r.at < 20000)) return res.status(429).json({ error: 'Please wait a moment before sending again.' });
  recent.push({ email: msg.email.toLowerCase(), at: now });
  const all = load('messages.json', []);
  all.unshift({ ...msg, id: crypto.randomBytes(4).toString('hex'), at: new Date().toISOString() });
  save('messages.json', all.slice(0, 1000));
  mailBooking(msg);
  res.json({ ok: true });
});
app.get('/api/messages', auth, (req, res) => res.json(load('messages.json', [])));
app.delete('/api/messages/:id', auth, (req, res) => {
  save('messages.json', load('messages.json', []).filter((m) => m.id !== req.params.id));
  res.json({ ok: true });
});

app.use('/photos', express.static(PHOTO_DIR, { maxAge: '7d' }));
app.use('/vendor/exifr.js', (req, res) => res.sendFile(require.resolve('exifr/dist/full.umd.js')));
app.use('/admin', express.static(path.join(__dirname, 'admin')));
// Link previews (WhatsApp, Instagram, Facebook) need full addresses, so the page is served
// with the site's own address filled in. Set SITE_URL if the server can't tell it from the request.
const INDEX = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
const EDITOR = '<link rel="stylesheet" href="admin/edit.css"><script src="admin/framer.js"></script><script src="admin/edit.js"></script>\n';
app.get(['/', '/index.html'], (req, res) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim() === 'https' ? 'https' : 'http';
  const host = /^[\w.:[\]-]+$/.test(req.headers.host || '') ? req.headers.host : 'localhost';
  const url = /^https?:\/\/[^\s"'<>]+$/.test(process.env.SITE_URL || '') ? process.env.SITE_URL.replace(/\/+$/, '') : `${proto}://${host}`;
  // Only a logged-in admin gets the home page editor.
  const admin = validToken(cookie(req, 'sv_admin'));
  const page = INDEX.replaceAll('{{SITE_URL}}', url);
  res.type('html').set({ 'Cache-Control': admin ? 'no-store' : 'no-cache', Vary: 'Cookie' })
    .send(admin ? page.replace('</body>', EDITOR + '</body>') : page);
});
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => console.log(`snapsandvisions running on http://localhost:${PORT}`));
