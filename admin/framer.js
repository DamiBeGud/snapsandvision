// The Frame dialog: tile size, zoom, position and rotation of one photo.
// Used by the admin page and by the home page editor. Same rules as the public wall (frame.js).
window.svFramer = (() => {
document.body.insertAdjacentHTML('beforeend', `<dialog class="frame-dlg" id="frameDlg" aria-labelledby="frameTitle">
  <form method="dialog" id="frameForm">
    <h2 id="frameTitle">Frame photo</h2>
    <div class="seg" id="frameTile" role="radiogroup" aria-label="Tile size">
      <button type="button" data-t="auto">Original</button><button type="button" data-t="land">Landscape</button><button type="button" data-t="port">Portrait</button><button type="button" data-t="tall">Tall</button><button type="button" data-t="big">Big</button>
    </div>
    <div class="frame-box" id="frameBox"><img id="frameImg" alt="" draggable="false"></div>
    <p class="note">Zoom in, then drag the photo to move it inside the frame.</p>
    <label>Zoom <input type="range" id="frameZoom" min="1" max="3" step="0.01"></label>
    <label>Rotate <span id="frameRotVal"></span><input type="range" id="frameRot" min="-180" max="180" step="0.5"></label>
    <div class="frame-btns">
      <button type="button" class="btn ghost sm" id="rotL">↺ 90°</button>
      <button type="button" class="btn ghost sm" id="rotR">↻ 90°</button>
      <button type="button" class="btn ghost sm" id="frameReset">Reset</button>
    </div>
    <p class="status err" id="frameErr" role="alert"></p>
    <div class="frame-btns end">
      <button type="button" class="btn ghost sm" id="frameCancel">Cancel</button>
      <button type="button" class="btn sm" id="frameSave">Save</button>
    </div>
  </form>
</dialog>`);
const dlg = document.getElementById('frameDlg');
const $ = (s) => (s === '#frameDlg' ? dlg : dlg.querySelector(s));
let fr = null;
const framed = () => ({ w: fr.p.w, h: fr.p.h, tile: fr.tile, zoom: fr.zoom, fx: fr.fx, fy: fr.fy, rot: fr.rot });
function drawFrame() {
  const ok = svFrame.allowed(framed());
  if (!ok.includes(fr.tile)) fr.tile = 'auto';
  const f = framed(), r = svFrame.ratio(f);
  dlg.querySelectorAll('#frameTile button').forEach((b) => { b.hidden = !ok.includes(b.dataset.t); b.classList.toggle('on', b.dataset.t === fr.tile); });
  $('#frameBox').style.aspectRatio = r;
  $('#frameBox').style.maxWidth = r < 1 ? '300px' : '';
  $('#frameImg').style.cssText = svFrame.css(f);
  $('#frameZoom').value = fr.zoom; $('#frameRot').value = fr.rot;
  $('#frameRotVal').textContent = `${fr.rot}°`;
}
let opts = {};
function open(p, o) {
  opts = { base: '', ...o };
  $('#frameErr').textContent = '';
  fr = { p, tile: svFrame.tile(p), zoom: +p.zoom || 1, fx: p.fx ?? 50, fy: p.fy ?? 50, rot: +p.rot || 0 };
  $('#frameImg').src = opts.base + p.src;
  drawFrame();
  $('#frameDlg').showModal();
}
$('#frameTile').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; fr.tile = b.dataset.t; drawFrame(); });
$('#frameZoom').addEventListener('input', (e) => { fr.zoom = +e.target.value; drawFrame(); });
$('#frameRot').addEventListener('input', (e) => { fr.rot = +e.target.value; drawFrame(); });
const turn = (d) => { let r = fr.rot + d; if (r > 180) r -= 360; if (r < -180) r += 360; fr.rot = r; drawFrame(); };
$('#rotL').addEventListener('click', () => turn(-90));
$('#rotR').addEventListener('click', () => turn(90));
$('#frameReset').addEventListener('click', () => { Object.assign(fr, { tile: 'auto', zoom: 1, fx: 50, fy: 50, rot: 0 }); drawFrame(); });
$('#frameCancel').addEventListener('click', () => $('#frameDlg').close());
// drag to move the photo inside the frame
let drag = null;
$('#frameBox').addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, fx: fr.fx, fy: fr.fy }; e.currentTarget.setPointerCapture(e.pointerId); });
$('#frameBox').addEventListener('pointermove', (e) => {
  if (!drag) return;
  const box = $('#frameBox').getBoundingClientRect();
  const img = $('#frameImg'), t = (fr.rot * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const mx = e.clientX - drag.x, my = e.clientY - drag.y;
  // How far the photo can slide on each of its own axes before an edge would show.
  const roomX = img.offsetWidth - (box.width * Math.abs(c) + box.height * Math.abs(s));
  const roomY = img.offsetHeight - (box.width * Math.abs(s) + box.height * Math.abs(c));
  const slide = (from, move, room) => (room < 1 ? from : Math.round(Math.min(100, Math.max(0, from - (move / room) * 100)) * 10) / 10);
  fr.fx = slide(drag.fx, mx * c + my * s, roomX);
  fr.fy = slide(drag.fy, my * c - mx * s, roomY);
  drawFrame();
});
['pointerup', 'pointercancel'].forEach((t) => $('#frameBox').addEventListener(t, () => { drag = null; }));
$('#frameSave').addEventListener('click', async () => {
  try {
    await opts.save({ tile: fr.tile, big: fr.tile === 'big', zoom: fr.zoom, fx: fr.fx, fy: fr.fy, rot: fr.rot });
    $('#frameDlg').close();
  } catch (err) { $('#frameErr').textContent = err.message; }
});
return { open };
})();
