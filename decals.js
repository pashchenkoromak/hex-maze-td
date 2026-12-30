// Offscreen Decal Canvas (Blood/Corpses with wave fade & spread) + Cached Enemy Sprites
const DECALS = (() => {
  function makeEnemySprite(kind, isFlash) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(32, 35, 22, 0, Math.PI * 2); g.fill();
    if (kind === 'heavy') {
      g.fillStyle = isFlash ? '#ffffff' : '#7c3aed'; g.strokeStyle = isFlash ? '#fde68a' : '#f59e0b'; g.lineWidth = 4; g.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, r = i % 2 === 0 ? 26 : 20, x = 32 + Math.cos(a) * r, y = 32 + Math.sin(a) * r; if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.closePath(); g.fill(); g.stroke();
      if (!isFlash) { g.fillStyle = '#fde68a'; g.beginPath(); g.arc(25, 28, 3.5, 0, Math.PI * 2); g.arc(39, 28, 3.5, 0, Math.PI * 2); g.fill(); }
    } else {
      g.fillStyle = isFlash ? '#ffffff' : '#f43f5e'; g.strokeStyle = isFlash ? '#bae6fd' : '#881337'; g.lineWidth = 4;
      g.beginPath(); g.arc(32, 32, 22, 0, Math.PI * 2); g.fill(); g.stroke();
      if (!isFlash) { g.fillStyle = '#fecdd3'; g.beginPath(); g.arc(25, 27, 3.2, 0, Math.PI * 2); g.arc(39, 27, 3.2, 0, Math.PI * 2); g.fill(); }
    }
    return c;
  }

  const enemySpr = makeEnemySprite('small', false), enemyFlashSpr = makeEnemySprite('small', true);
  const heavySpr = makeEnemySprite('heavy', false), heavyFlashSpr = makeEnemySprite('heavy', true);

  const decalCanvas = document.createElement('canvas');
  const decalCtx = decalCanvas.getContext('2d');
  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');
  const corpseMarks = [];

  const SMALL_SHADES = ['rgba(127, 29, 29, 0.52)', 'rgba(153, 27, 27, 0.58)', 'rgba(185, 28, 28, 0.48)', 'rgba(105, 16, 16, 0.62)'];
  const HEAVY_SHADES = ['rgba(92, 16, 16, 0.65)', 'rgba(127, 29, 29, 0.62)', 'rgba(69, 10, 10, 0.68)'];

  function drawCorpseOn(dctx, cx, cy, hs, m) {
    dctx.save(); dctx.translate(cx, cy); dctx.rotate(m.ang);
    const sc = m.sc;
    dctx.fillStyle = m.col1;
    dctx.beginPath(); dctx.ellipse(0, 0, hs * 0.21 * sc, hs * 0.14 * sc, 0, 0, Math.PI * 2); dctx.fill();
    dctx.fillStyle = m.col2;
    dctx.beginPath(); dctx.ellipse(hs * 0.04 * sc, 0, hs * 0.12 * sc, hs * 0.08 * sc, m.tilt, 0, Math.PI * 2); dctx.fill();
    // Random blood droplets
    for (let i = 0; i < 2; i++) {
      const da = m.dropA[i], dr = hs * (0.16 + i * 0.07) * sc;
      dctx.beginPath(); dctx.arc(Math.cos(da) * dr, Math.sin(da) * dr, hs * 0.045 * sc, 0, Math.PI * 2); dctx.fill();
    }
    dctx.fillStyle = 'rgba(31, 41, 55, 0.72)';
    dctx.beginPath(); dctx.ellipse(0, 0, hs * 0.095 * sc, hs * 0.065 * sc, 0, 0, Math.PI * 2); dctx.fill();
    dctx.restore();
  }

  function stampCorpse(x, y, hs, kind = 'small') {
    const k = HEX.pixelToHex(x, y), h = HEX.hexes.get(k); if (!h) return;
    const hp = HEX.hexToPixel(h.q, h.r);
    const shades = kind === 'heavy' ? HEAVY_SHADES : SMALL_SHADES;
    const m = {
      k, ox: (x - hp.x) / hs, oy: (y - hp.y) / hs,
      ang: Math.random() * Math.PI * 2, tilt: Math.random() * 1.2 - 0.6,
      sc: (kind === 'heavy' ? 1.25 : 0.7) + Math.random() * 0.55,
      col1: shades[Math.floor(Math.random() * shades.length)],
      col2: shades[Math.floor(Math.random() * shades.length)],
      dropA: [Math.random() * 6.28, Math.random() * 6.28],
    };
    if (corpseMarks.length >= 500) corpseMarks.shift();
    corpseMarks.push(m);
    drawCorpseOn(decalCtx, x, y, hs, m);
  }

  /** Fade and slightly spread old blood decals on each wave start. */
  function fadeDecals() {
    const w = decalCanvas.width, h = decalCanvas.height;
    if (!w || !h) return;
    tempCanvas.width = w; tempCanvas.height = h;
    tempCtx.clearRect(0, 0, w, h);
    tempCtx.drawImage(decalCanvas, 0, 0);

    decalCtx.save();
    decalCtx.setTransform(1, 0, 0, 1, 0, 0);
    decalCtx.clearRect(0, 0, w, h);
    decalCtx.globalAlpha = 0.42;
    decalCtx.drawImage(tempCanvas, -1.5, -1, w + 3, h + 2);
    decalCtx.globalAlpha = 0.42;
    decalCtx.drawImage(tempCanvas, 1.5, 1, w - 3, h - 2);
    decalCtx.globalCompositeOperation = 'destination-out';
    decalCtx.globalAlpha = 1;
    decalCtx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    decalCtx.fillRect(0, 0, w, h);
    decalCtx.restore();
  }

  function clearDecals() {
    corpseMarks.length = 0;
    decalCtx.clearRect(0, 0, decalCanvas.width, decalCanvas.height);
  }

  function resizeDecals(w, h, dpr) {
    decalCanvas.width = Math.max(1, Math.floor(w * dpr));
    decalCanvas.height = Math.max(1, Math.floor(h * dpr));
    decalCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const hs = HEX.hexSize;
    for (const m of corpseMarks) {
      const hx = HEX.hexes.get(m.k); if (!hx) continue;
      const hp = HEX.hexToPixel(hx.q, hx.r);
      drawCorpseOn(decalCtx, hp.x + m.ox * hs, hp.y + m.oy * hs, hs, m);
    }
  }

  function draw(ctx, w, h) {
    ctx.drawImage(decalCanvas, 0, 0, w, h);
  }

  return { enemySpr, enemyFlashSpr, heavySpr, heavyFlashSpr, stampCorpse, fadeDecals, clearDecals, resizeDecals, draw };
})();
