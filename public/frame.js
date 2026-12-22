// How a photo sits inside its tile. Shared by the public wall and the admin's Frame editor,
// so what you see in the editor is what visitors get.
window.svFrame = (() => {
  const SIZES = { land: 3 / 2, port: 4 / 5, tall: 2 / 3, big: 16 / 9 };
  const turned = (rot) => Math.round((+rot || 0) / 90) % 2 !== 0;
  // Shape of the photo as displayed (a quarter turn swaps width and height).
  const shape = (p) => (turned(p.rot) ? p.h / p.w : p.w / p.h);
  // Wide photos only get wide tiles, upright photos only get upright ones.
  const allowed = (p) => (shape(p) >= 1 ? ['auto', 'land', 'big'] : ['auto', 'port', 'tall']);
  const tile = (p) => {
    const t = p.tile && p.tile !== 'auto' ? p.tile : p.big ? 'big' : 'auto';
    return allowed(p).includes(t) ? t : 'auto';
  };
  // "auto" keeps the photo's own proportions, so nothing is cut off.
  const ratio = (p) => SIZES[tile(p)] || shape(p);
  // Position of the <img> in percent of the tile. The photo always covers the tile,
  // whatever the zoom, rotation or position, so no empty corners can show.
  const css = (p) => {
    const t = ratio(p), own = p.w / p.h;
    const a = ((+p.rot || 0) * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const needW = t * c + s, needH = t * s + c;
    const k = Math.max(needW / own, needH) * Math.max(1, +p.zoom || 1);
    const x = (0.5 - (p.fx ?? 50) / 100) * (k * own - needW);
    const y = (0.5 - (p.fy ?? 50) / 100) * (k - needH);
    const dx = x * Math.cos(a) - y * Math.sin(a), dy = x * Math.sin(a) + y * Math.cos(a);
    const n = (v) => `${+(v * 100).toFixed(3)}%`;
    return `width:${n((k * own) / t)};height:${n(k)};left:${n(0.5 + dx / t)};top:${n(0.5 + dy)};transform:translate(-50%,-50%) rotate(${+p.rot || 0}deg)`;
  };
  return { tile, ratio, css, allowed };
})();
