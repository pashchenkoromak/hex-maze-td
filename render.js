// Canvas Renderer for Hex Maze TD (uses DECALS for offscreen blood & sprites)
const RENDER = (() => {
  const PATH_COLORS = ['rgba(251, 191, 36, 0.78)', 'rgba(192, 132, 252, 0.78)', 'rgba(52, 211, 153, 0.78)', 'rgba(251, 113, 133, 0.80)'];
  const PREVIEW_COLORS = ['#34d399', '#fde047', '#d8b4fe', '#6ee7b7', '#fda4af'];

  function drawHexPath(ctx, cx, cy, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 30);
      const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function drawRockTile(ctx, h, p, hs) {
    // Full-radius base fill so adjacent rock hexes merge with zero seams
    drawHexPath(ctx, p.x, p.y, hs + 0.4);
    ctx.fillStyle = '#334155';
    ctx.fill();

    // 6-neighbor autotiling: bevel + cliff edge only on non-rock boundaries
    for (let i = 0; i < 6; i++) {
      const [dq, dr] = HEX.DIRS[i];
      const nh = HEX.hexes.get(HEX.keyOf(h.q + dq, h.r + dr));
      if (nh && nh.rock) continue;

      const np = HEX.hexToPixel(h.q + dq, h.r + dr);
      const ang = Math.atan2(np.y - p.y, np.x - p.x);
      const a1 = ang - Math.PI / 6, a2 = ang + Math.PI / 6;
      const v1x = p.x + hs * Math.cos(a1), v1y = p.y + hs * Math.sin(a1);
      const v2x = p.x + hs * Math.cos(a2), v2y = p.y + hs * Math.sin(a2);
      const ir = hs * 0.78;
      const iv1x = p.x + ir * Math.cos(a1), iv1y = p.y + ir * Math.sin(a1);
      const iv2x = p.x + ir * Math.cos(a2), iv2y = p.y + ir * Math.sin(a2);

      const isTop = Math.sin(ang) < 0;
      ctx.fillStyle = isTop ? '#475569' : '#1e293b';
      ctx.beginPath();
      ctx.moveTo(v1x, v1y); ctx.lineTo(v2x, v2y); ctx.lineTo(iv2x, iv2y); ctx.lineTo(iv1x, iv1y);
      ctx.closePath(); ctx.fill();

      ctx.strokeStyle = isTop ? '#94a3b8' : '#0f172a';
      ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(v1x, v1y); ctx.lineTo(v2x, v2y); ctx.stroke();
    }

    // Subtle deterministic internal rock relief/cracks
    const hash = Math.abs((h.q * 73856093) ^ (h.r * 19349663));
    const rAng = ((hash % 6) * Math.PI) / 3;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(rAng);
    ctx.fillStyle = 'rgba(71, 85, 105, 0.45)';
    ctx.beginPath(); ctx.moveTo(-hs * 0.28, -hs * 0.18); ctx.lineTo(hs * 0.22, -hs * 0.25); ctx.lineTo(hs * 0.08, hs * 0.12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-hs * 0.3, hs * 0.08); ctx.lineTo(0, hs * 0.22); ctx.lineTo(hs * 0.26, -hs * 0.05); ctx.stroke();
    ctx.restore();
  }

  function drawPathLine(ctx, path, color, width, now, arrows = false) {
    if (!path || path.length < 2) return;
    const pts = path.map((k) => { const h = HEX.hexes.get(k); return HEX.hexToPixel(h.q, h.r); });
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.setLineDash([7, 7]);
    ctx.lineDashOffset = -(now * 0.045);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach((p, idx) => { if (idx === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.stroke();

    if (arrows) {
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      const phase = (now * 0.0022) % 1;
      const sz = Math.max(4, HEX.hexSize * 0.145);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const mx = a.x + (b.x - a.x) * phase, my = a.y + (b.y - a.y) * phase;
        ctx.save(); ctx.translate(mx, my); ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
        ctx.beginPath(); ctx.moveTo(sz, 0); ctx.lineTo(-sz * 0.72, -sz * 0.68); ctx.lineTo(-sz * 0.72, sz * 0.68); ctx.closePath();
        ctx.fill(); ctx.restore();
      }
    }
    ctx.restore();
  }

  function drawCross(ctx, x, y, r, color) {
    ctx.strokeStyle = color; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.stroke();
  }

  function drawTowerShape(ctx, t, hs) {
    const def = TOWERS.CATALOG[t.type] || TOWERS.CATALOG.turret;
    const col = t.pendingSell ? '#f97316' : def.color;
    ctx.fillStyle = t.pendingSell ? '#7f1d1d' : '#1e293b';
    ctx.strokeStyle = col; ctx.lineWidth = 2;

    if (t.type === 'ring') {
      ctx.beginPath(); ctx.arc(0, 0, hs * 0.46, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, hs * 0.22, 0, Math.PI * 2); ctx.strokeStyle = '#ddd6fe'; ctx.stroke();
    } else if (t.type === 'trench') {
      const r = hs * 0.46;
      ctx.beginPath(); ctx.rect(-r * 0.82, -r * 0.82, r * 1.64, r * 1.64); ctx.fill(); ctx.stroke();
      ctx.rotate(t.angle);
      ctx.fillStyle = '#fed7aa'; ctx.beginPath(); ctx.moveTo(r * 0.75, 0); ctx.lineTo(-r * 0.3, -r * 0.42); ctx.lineTo(-r * 0.3, r * 0.42); ctx.closePath(); ctx.fill();
    } else if (t.type === 'prism') {
      const r = hs * 0.5;
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.87, r * 0.5); ctx.lineTo(-r * 0.87, r * 0.5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fbcfe8'; ctx.beginPath(); ctx.arc(0, 0, hs * 0.14, 0, Math.PI * 2); ctx.fill();
    } else if (t.type === 'necro') {
      ctx.beginPath(); ctx.arc(0, 0, hs * 0.46, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#86efac'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, hs * 0.25, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#4ade80'; ctx.beginPath(); ctx.arc(0, 0, hs * 0.12, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0, 0, hs * 0.46, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.rotate(t.angle);
      ctx.fillStyle = '#bae6fd'; ctx.fillRect(0, -3.2, hs * 0.54, 6.4);
    }
  }

  function drawTowerZone(ctx, k, type, hs, isSell, PARAMS, edgeBlockedFn = null) {
    const h = HEX.hexes.get(k);
    if (!h) return;
    const p = HEX.hexToPixel(h.q, h.r), def = TOWERS.CATALOG[type] || TOWERS.CATALOG.turret;

    if (type === 'necro') {
      const minR = PARAMS?.necroMinRange ?? 2, maxR = PARAMS?.necroMaxRange ?? 5;
      for (const [ok, oh] of HEX.hexes) {
        const d = HEX.hexDist(h, oh);
        if (d < 1 || d > maxR || oh.rock) continue;
        const op = HEX.hexToPixel(oh.q, oh.r);
        drawHexPath(ctx, op.x, op.y, hs - 2);
        if (d < minR) {
          ctx.fillStyle = 'rgba(248, 113, 113, 0.14)'; ctx.fill();
          ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)'; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
        } else {
          ctx.fillStyle = isSell ? 'rgba(248, 113, 113, 0.12)' : 'rgba(74, 222, 128, 0.16)'; ctx.fill();
        }
      }
    } else if (type === 'turret') {
      const outerR = def.range * hs * HEX.SQRT3;
      for (const [ok, oh] of HEX.hexes) {
        if (oh.rock) continue;
        const op = HEX.hexToPixel(oh.q, oh.r);
        if (ok !== k && Math.hypot(op.x - p.x, op.y - p.y) <= outerR) {
          drawHexPath(ctx, op.x, op.y, hs - 2);
          ctx.fillStyle = isSell ? 'rgba(248, 113, 113, 0.12)' : 'rgba(56, 189, 248, 0.14)'; ctx.fill();
        }
      }
      ctx.beginPath(); ctx.arc(p.x, p.y, outerR, 0, Math.PI * 2);
      ctx.strokeStyle = isSell ? 'rgba(248, 113, 113, 0.55)' : 'rgba(56, 189, 248, 0.55)'; ctx.lineWidth = 1.5; ctx.stroke();
    } else if (type === 'ring') {
      for (const [ok, oh] of HEX.hexes) {
        const d = HEX.hexDist(h, oh);
        if (d < 1 || d > 2 || oh.rock) continue;
        const op = HEX.hexToPixel(oh.q, oh.r);
        drawHexPath(ctx, op.x, op.y, hs - 2);
        ctx.fillStyle = d === 2 ? 'rgba(167, 139, 250, 0.28)' : 'rgba(248, 113, 113, 0.18)'; ctx.fill();
        ctx.strokeStyle = d === 2 ? '#a78bfa' : 'rgba(248, 113, 113, 0.65)';
        ctx.lineWidth = 1.5; if (d === 1) ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
      }
    } else if (type === 'trench') {
      for (const [ok, oh] of HEX.hexes) {
        const d = HEX.hexDist(h, oh);
        if (d >= 1 && d <= 2 && !oh.rock) {
          const op = HEX.hexToPixel(oh.q, oh.r);
          drawHexPath(ctx, op.x, op.y, hs - 2);
          ctx.fillStyle = 'rgba(251, 146, 60, 0.16)'; ctx.fill();
        }
      }
      const { traces } = TOWERS.getZonePreview(k, 'trench', edgeBlockedFn);
      ctx.save(); ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 4]); ctx.lineCap = 'round';
      for (const tr of traces || []) {
        ctx.beginPath();
        tr.forEach((tk, i) => { const th = HEX.hexes.get(tk), tp = HEX.hexToPixel(th.q, th.r); if (i === 0) ctx.moveTo(tp.x, tp.y); else ctx.lineTo(tp.x, tp.y); });
        ctx.stroke();
        const last = HEX.hexes.get(tr[tr.length - 1]), lp = HEX.hexToPixel(last.q, last.r);
        ctx.fillStyle = '#fdba74'; ctx.beginPath(); ctx.arc(lp.x, lp.y, 3.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else if (type === 'prism') {
      const { rays, bridges } = TOWERS.getZonePreview(k, 'prism');
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.32)'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
      for (const r of rays || []) { ctx.beginPath(); ctx.moveTo(r.ax, r.ay); ctx.lineTo(r.bx, r.by); ctx.stroke(); }
      ctx.setLineDash([7, 5]);
      for (const b of bridges || []) {
        ctx.strokeStyle = 'rgba(244, 114, 182, 0.45)'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(b.ax, b.ay); ctx.lineTo(b.bx, b.by); ctx.stroke();
        ctx.strokeStyle = '#fbcfe8'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(b.ax, b.ay); ctx.lineTo(b.bx, b.by); ctx.stroke();
      }
      ctx.restore();
    }
  }

  function frame(ctx, state) {
    const hs = HEX.hexSize, cps = HEX.checkpoints, portals = HEX.portals;
    const { hoverKey, hoverEdge, selectedKey, selectedType, prismAnchor, previewBlocked, sellMode, paths, previewPaths, pendingWallsAdd, pendingWallsRemove, beams, ringPulses, trenchWaves, enemies, projectiles, particles, PARAMS } = state;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    const portalMap = new Map();
    portals.forEach((pr) => { portalMap.set(pr.inKey, { id: pr.id, role: 'IN' }); portalMap.set(pr.outKey, { id: pr.id, role: 'OUT' }); });

    for (const [k, h] of HEX.hexes) {
      if (h.rock || h.tower) continue;
      const p = HEX.hexToPixel(h.q, h.r), cpIdx = cps.indexOf(k), pInfo = portalMap.get(k);
      drawHexPath(ctx, p.x, p.y, hs - 1.5);
      if (k === HEX.spawnKey) ctx.fillStyle = '#064e3b';
      else if (cpIdx !== -1) ctx.fillStyle = '#4c1d95';
      else if (k === HEX.goalKey) ctx.fillStyle = '#7f1d1d';
      else if (pInfo) ctx.fillStyle = pInfo.id === 0 ? '#083344' : '#500724';
      else if (h.tower) ctx.fillStyle = h.pendingSell ? '#3b1d1d' : '#1e293b';
      else if (h.pendingBuild) ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      else if (k === hoverKey && previewBlocked) ctx.fillStyle = 'rgba(248, 113, 113, 0.35)';
      else if (k === hoverKey && !sellMode) ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      else ctx.fillStyle = '#111827';
      ctx.fill();

      ctx.strokeStyle = h.pendingSell ? '#f97316' : h.pendingBuild ? '#38bdf8'
        : k === hoverKey ? (previewBlocked ? '#f87171' : '#38bdf8')
        : pInfo ? (pInfo.id === 0 ? '#06b6d4' : '#ec4899')
        : cpIdx !== -1 ? '#a78bfa' : '#1f2937';
      ctx.lineWidth = (k === hoverKey || cpIdx !== -1 || pInfo || h.pendingBuild || h.pendingSell) ? 2 : 1;
      ctx.stroke();

      if (pInfo) {
        const pCol = pInfo.id === 0 ? '#22d3ee' : '#f472b6';
        ctx.save(); ctx.strokeStyle = pCol; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, hs * 0.52, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.arc(p.x, p.y, hs * 0.34, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    }

    DECALS.draw(ctx, window.innerWidth, window.innerHeight);

    // Hex-edge Walls (built, pending add/remove, and hover preview)
    const drawEdge = (ek, col, w, dash = false) => {
      const [k1, k2] = ek.split('|'), ep = HEX.edgeEndpoints(k1, k2);
      if (!ep) return;
      ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round';
      if (dash) ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(ep.ax, ep.ay); ctx.lineTo(ep.bx, ep.by); ctx.stroke();
      ctx.restore();
    };
    for (const ek of HEX.walls) {
      const rem = pendingWallsRemove && pendingWallsRemove.has(ek);
      drawEdge(ek, rem ? '#f97316' : '#94a3b8', 5.5, rem);
      if (!rem) drawEdge(ek, '#334155', 2.2, false);
    }
    if (pendingWallsAdd) for (const ek of pendingWallsAdd) drawEdge(ek, '#38bdf8', 4.5, true);
    if (hoverEdge) {
      const col = previewBlocked ? '#f87171' : (sellMode ? '#fb923c' : '#34d399');
      drawEdge(hoverEdge.edgeKey, col, 5, true);
    }
    for (const [k, h] of HEX.hexes) {
      if (h.rock) { drawRockTile(ctx, h, HEX.hexToPixel(h.q, h.r), hs); continue; }
      if (!h.tower) continue;
      const p = HEX.hexToPixel(h.q, h.r);
      drawHexPath(ctx, p.x, p.y, hs - 1.5);
      ctx.fillStyle = h.pendingSell ? '#3b1d1d' : '#1e293b'; ctx.fill();
      ctx.strokeStyle = h.pendingSell ? '#f97316' : k === hoverKey ? '#38bdf8' : '#1f2937';
      ctx.lineWidth = (h.pendingSell || k === hoverKey) ? 2 : 1; ctx.stroke();
    }

    const now = performance.now();
    paths.forEach((seg, i) => drawPathLine(ctx, seg, PATH_COLORS[i % PATH_COLORS.length], 2.2, now, true));
    if (previewPaths) previewPaths.forEach((seg, i) => drawPathLine(ctx, seg, PREVIEW_COLORS[i % PREVIEW_COLORS.length], 2.5, now * 1.4, false));

    // Portal IN -> OUT curved dashed arcs
    for (const pr of portals) {
      const ih = HEX.hexes.get(pr.inKey), oh = HEX.hexes.get(pr.outKey);
      if (!ih || !oh) continue;
      const a = HEX.hexToPixel(ih.q, ih.r), b = HEX.hexToPixel(oh.q, oh.r);
      const hot = hoverKey === pr.inKey || hoverKey === pr.outKey;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
      const cx = mx - dy * 0.18, cy = my + dx * 0.18;
      ctx.save();
      ctx.strokeStyle = pr.id === 0 ? `rgba(34, 211, 238, ${hot ? 0.92 : 0.28})` : `rgba(244, 114, 182, ${hot ? 0.92 : 0.28})`;
      ctx.lineWidth = hot ? 2.5 : 1.5; ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(cx, cy, b.x, b.y); ctx.stroke();
      const ang = Math.atan2(b.y - cy, b.x - cx), sz = hot ? 7 : 5;
      ctx.setLineDash([]); ctx.fillStyle = ctx.strokeStyle;
      ctx.save(); ctx.translate(b.x - Math.cos(ang) * hs * 0.45, b.y - Math.sin(ang) * hs * 0.45); ctx.rotate(ang);
      ctx.beginPath(); ctx.moveTo(sz, 0); ctx.lineTo(-sz * 0.7, -sz * 0.65); ctx.lineTo(-sz * 0.7, sz * 0.65); ctx.closePath(); ctx.fill();
      ctx.restore(); ctx.restore();
    }

    // Draw SPAWN / CP1..CP4 / GOAL / IN / OUT labels on top of path lines with dark outline
    const labelKeys = [HEX.spawnKey, ...cps, HEX.goalKey, ...portals.flatMap((pr) => [pr.inKey, pr.outKey])];
    ctx.save();
    ctx.font = `bold ${Math.round(hs * 0.38)}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(11, 15, 23, 0.92)'; ctx.lineWidth = 4; ctx.lineJoin = 'round';
    labelKeys.forEach((k) => {
      const h = HEX.hexes.get(k); if (!h) return;
      const p = HEX.hexToPixel(h.q, h.r), cpIdx = cps.indexOf(k), pInfo = portalMap.get(k);
      const txt = k === HEX.spawnKey ? 'SPAWN' : cpIdx !== -1 ? `CP${cpIdx + 1}` : pInfo ? `${pInfo.role}${pInfo.id + 1}` : 'GOAL';
      ctx.fillStyle = k === HEX.spawnKey ? '#34d399' : cpIdx !== -1 ? '#ddd6fe' : pInfo ? (pInfo.id === 0 ? '#67e8f9' : '#f9a8d4') : '#fca5a5';
      ctx.strokeText(txt, p.x, p.y);
      ctx.fillText(txt, p.x, p.y);
    });
    ctx.restore();

    if (hoverKey && previewBlocked) {
      const hh = HEX.hexes.get(hoverKey), hp = HEX.hexToPixel(hh.q, hh.r);
      drawCross(ctx, hp.x, hp.y, hs * 0.32, '#f87171');
    }

    // Live Prism pair anchor & arbitrary-angle bridge preview
    if (prismAnchor) {
      const ah = HEX.hexes.get(prismAnchor);
      if (ah) {
        const ap = HEX.hexToPixel(ah.q, ah.r);
        drawHexPath(ctx, ap.x, ap.y, hs - 2);
        ctx.fillStyle = 'rgba(244, 114, 182, 0.28)'; ctx.fill();
        ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2.5; ctx.stroke();
        if (hoverKey && hoverKey !== prismAnchor) {
          const hh = HEX.hexes.get(hoverKey), hp = HEX.hexToPixel(hh.q, hh.r);
          ctx.save();
          ctx.strokeStyle = previewBlocked ? '#f87171' : '#f472b6';
          ctx.lineWidth = previewBlocked ? 2.5 : 3.5; ctx.setLineDash([7, 5]);
          ctx.beginPath(); ctx.moveTo(ap.x, ap.y); ctx.lineTo(hp.x, hp.y); ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Active Prism laser bridges (and planned pendingBuild prism pairs)
    for (const b of beams) {
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.28)'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(b.ax, b.ay); ctx.lineTo(b.bx, b.by); ctx.stroke();
      ctx.strokeStyle = '#f9a8d4'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(b.ax, b.ay); ctx.lineTo(b.bx, b.by); ctx.stroke();
      ctx.restore();
    }
    for (const [k, h] of HEX.hexes) {
      if (!h.pendingBuild || h.pendingType !== 'prism' || !h.pendingPartner || k > h.pendingPartner) continue;
      const ph = HEX.hexes.get(h.pendingPartner);
      if (!ph) continue;
      const pa = HEX.hexToPixel(h.q, h.r), pb = HEX.hexToPixel(ph.q, ph.r);
      ctx.save(); ctx.strokeStyle = 'rgba(244, 114, 182, 0.5)'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke(); ctx.restore();
    }

    // Attack-zone preview for selected tower & hovered hex (existing or new placement)
    const isEdgeBlocked = (k1, k2) => { const ek = HEX.edgeKey(k1, k2); return (HEX.walls.has(ek) && !pendingWallsRemove?.has(ek)) || !!pendingWallsAdd?.has(ek); };
    if (selectedKey) {
      const sh = HEX.hexes.get(selectedKey);
      if (sh && sh.tower) drawTowerZone(ctx, selectedKey, sh.tower.type, hs, sellMode || sh.pendingSell, PARAMS, isEdgeBlocked);
    }
    if (hoverKey && hoverKey !== selectedKey && selectedType !== 'wall') {
      const hh = HEX.hexes.get(hoverKey);
      if (hh && hh.tower) drawTowerZone(ctx, hoverKey, hh.tower.type, hs, sellMode || hh.pendingSell, PARAMS, isEdgeBlocked);
      else if (hh && !hh.rock && !hh.pendingBuild && !sellMode && !previewBlocked &&
        hoverKey !== HEX.spawnKey && hoverKey !== HEX.goalKey && !cps.includes(hoverKey)) {
        drawTowerZone(ctx, hoverKey, selectedType || 'turret', hs, false, PARAMS, isEdgeBlocked);
      }
    }

    for (const [k, h] of HEX.hexes) {
      if (!h.tower && !h.pendingBuild) continue;
      const p = HEX.hexToPixel(h.q, h.r);
      const tObj = h.tower || { type: h.pendingType || 'turret', angle: 0, pendingSell: false };
      const def = TOWERS.CATALOG[tObj.type] || TOWERS.CATALOG.turret;
      if (k === selectedKey) {
        drawHexPath(ctx, p.x, p.y, hs - 2);
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2.5; ctx.stroke();
      }
      ctx.save(); ctx.translate(p.x, p.y);
      if (h.pendingBuild) {
        ctx.globalAlpha = 0.55; ctx.setLineDash([4, 3]);
        ctx.fillStyle = '#0ea5e9'; ctx.beginPath(); ctx.arc(0, 0, hs * 0.44, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = def.color; ctx.lineWidth = 2; ctx.stroke();
      } else if (tObj.type === 'necro') {
        ctx.fillStyle = h.pendingSell ? '#7f1d1d' : '#052e16'; ctx.strokeStyle = h.pendingSell ? '#fb923c' : '#4ade80'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, hs * 0.46, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#86efac'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(0, 0, hs * 0.25, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#4ade80'; ctx.beginPath(); ctx.arc(0, 0, hs * 0.12, 0, Math.PI * 2); ctx.fill();
      } else {
        drawTowerShape(ctx, { ...tObj, pendingSell: h.pendingSell }, hs);
      }
      ctx.restore();
      if (h.pendingSell) drawCross(ctx, p.x, p.y, hs * 0.25, '#fb923c');
    }

    // Ring pulses & Trench shockwaves
    for (const rp of ringPulses) {
      const a = Math.max(0, rp.life / rp.maxLife);
      ctx.save(); ctx.globalAlpha = a * 0.85;
      ctx.strokeStyle = rp.color || '#c4b5fd'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    for (const tw of trenchWaves) {
      ctx.save();
      if (tw.trail && tw.trail.length > 1) {
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const drawTrail = (col, w) => {
          ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
          tw.trail.forEach((pt, idx) => { if (idx === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y); });
          ctx.stroke();
        };
        const ws = Math.max(0.08, tw.width ?? 1);
        drawTrail('rgba(249, 115, 22, 0.42)', Math.max(1.5, hs * 0.65 * ws));
        drawTrail('rgba(251, 191, 36, 0.78)', Math.max(1.0, hs * 0.34 * ws));
        drawTrail('rgba(254, 249, 195, 0.92)', Math.max(0.7, hs * 0.14 * ws));
      }
      const ws = Math.max(0.10, tw.width ?? 1);
      ctx.fillStyle = 'rgba(251, 146, 60, 0.75)'; ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(tw.x, tw.y, Math.max(2, hs * 0.36 * ws), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    for (const e of enemies) {
      if (e.dead) continue;
      const r = e.r || hs * 0.16, sz = r * 1.35;
      const spr = e.kind === 'heavy' ? (e.hitFlash > 0 ? DECALS.heavyFlashSpr : DECALS.heavySpr) : (e.hitFlash > 0 ? DECALS.enemyFlashSpr : DECALS.enemySpr);
      ctx.drawImage(spr, e.x - sz, e.y - sz, sz * 2, sz * 2);
      if (e.kind === 'heavy' && e.hp < e.maxHp) {
        const bw = Math.max(18, r * 2.4), ratio = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = '#1f2937'; ctx.fillRect(e.x - bw / 2, e.y - r - 6, bw, 3.5);
        ctx.fillStyle = ratio > 0.5 ? '#c084fc' : ratio > 0.25 ? '#fbbf24' : '#f87171';
        ctx.fillRect(e.x - bw / 2, e.y - r - 6, bw * ratio, 3.5);
      }
    }

    for (const pr of projectiles) {
      if (pr.kind === 'mortar') {
        if (pr.delay > 0) continue;
        const u = Math.min(1, pr.t / pr.dur), gx = pr.sx + (pr.tx - pr.sx) * u, gy = pr.sy + (pr.ty - pr.sy) * u, py = gy - 4 * pr.arcH * u * (1 - u);
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'; ctx.beginPath(); ctx.arc(gx, gy, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#4ade80'; ctx.strokeStyle = '#dcfce7'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(gx, py, 4.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      } else { ctx.fillStyle = '#7dd3fc'; ctx.beginPath(); ctx.arc(pr.x, pr.y, 4, 0, Math.PI * 2); ctx.fill(); }
    }
    for (const p of particles) {
      if (!p.active) continue;
      const a = Math.max(0, p.life / p.maxLife); ctx.globalAlpha = a; ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size * a + 1, p.size * a + 1);
    }
    ctx.globalAlpha = 1;
  }
  return { frame };
})();
