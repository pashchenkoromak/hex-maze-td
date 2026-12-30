// Maze Path Planning, Anti-Blocking, Wave Build Queue, Upgrades & Undo Stack
const BUILD = (() => {
  const undoStack = [];
  const pendingWallsAdd = new Set(), pendingWallsRemove = new Set(), wallPaid = new Map();

  function reset() {
    undoStack.length = 0;
    pendingWallsAdd.clear(); pendingWallsRemove.clear(); wallPaid.clear();
  }

  function getWallCost() {
    return Math.round(20 * Math.pow(20, Math.max(0, HEX.walls.size + pendingWallsAdd.size - pendingWallsRemove.size)));
  }

  const getStops = () => [HEX.spawnKey, ...HEX.checkpoints, HEX.goalKey];

  const isPlannedWall = (extraBlocks, extraUnblock = null) => {
    const bSet = new Set(Array.isArray(extraBlocks) ? extraBlocks : (extraBlocks ? [extraBlocks] : []));
    return (nk, nh) => {
      if (nh.rock || bSet.has(nk)) return true;
      if (nk === extraUnblock) return false;
      return (!!nh.tower && !nh.pendingSell) || !!nh.pendingBuild;
    };
  };

  const isPlannedEdgeWall = (extraEdgeBlock = null, extraEdgeUnblock = null) => (k1, k2) => {
    const ek = HEX.edgeKey(k1, k2);
    if (ek === extraEdgeBlock) return true;
    if (ek === extraEdgeUnblock) return false;
    return (HEX.walls.has(ek) && !pendingWallsRemove.has(ek)) || pendingWallsAdd.has(ek);
  };

  function canModifyPlanned(extraBlock = null, extraUnblock = null, extraEdgeBlock = null, extraEdgeUnblock = null) {
    const wallFn = isPlannedWall(extraBlock, extraUnblock), edgeFn = isPlannedEdgeWall(extraEdgeBlock, extraEdgeUnblock);
    const stops = getStops(), segPaths = [];
    for (let i = 0; i < stops.length - 1; i++) {
      const f = HEX.computeFlowField(stops[i + 1], wallFn, edgeFn);
      if (!f.dist.has(stops[i])) {
        const fromLbl = i === 0 ? 'Spawn' : `CP${i}`, toLbl = i + 1 === stops.length - 1 ? 'Goal' : `CP${i + 1}`;
        return { ok: false, reason: `Путь ${fromLbl} → ${toLbl} заблокирован!` };
      }
      const segPath = HEX.extractPath(f.nextMap, stops[i], stops[i + 1]);
      for (const pr of HEX.portals) {
        if (segPath.includes(pr.inKey) && !f.dist.has(pr.outKey)) {
          return { ok: false, reason: `Нельзя запереть выход портала OUT${pr.id + 1}!` };
        }
      }
      segPaths.push(segPath);
    }
    return { ok: true, segPaths };
  }

  function computePaths() {
    const stops = getStops(), liveFlows = [], livePaths = [];
    for (let i = 0; i < stops.length - 1; i++) {
      const f = HEX.computeFlowField(stops[i + 1], (nk, nh) => !!nh.rock || !!nh.tower);
      liveFlows.push({ target: stops[i + 1], dist: f.dist, nextMap: f.nextMap });
      livePaths.push(HEX.extractPath(f.nextMap, stops[i], stops[i + 1]) || []);
    }
    const seen = new Set(), twoWayHexes = new Set();
    for (const seg of livePaths) for (const k of seg) { if (seen.has(k)) twoWayHexes.add(k); else seen.add(k); }
    const planned = canModifyPlanned(null);
    return { liveFlows, paths: planned.ok ? planned.segPaths : livePaths, twoWayHexes };
  }

  function computeHoverPreview({ hoverKey, hoverEdge, sellMode, selectedType, prismAnchor }) {
    if (hoverEdge) {
      const ek = hoverEdge.edgeKey;
      const isBuilt = HEX.walls.has(ek) && !pendingWallsRemove.has(ek), isQueued = pendingWallsAdd.has(ek);
      if (sellMode || isQueued || isBuilt) return { previewPaths: null, previewBlocked: false };
      const res = canModifyPlanned(null, null, ek, null);
      return res.ok ? { previewPaths: res.segPaths, previewBlocked: false } : { previewPaths: null, previewBlocked: true };
    }
    if (!hoverKey || sellMode || selectedType === 'wall') return { previewPaths: null, previewBlocked: false };
    const h = HEX.hexes.get(hoverKey);
    if (!h || h.tower || h.pendingBuild || HEX.isSpecial(hoverKey)) return { previewPaths: null, previewBlocked: false };
    const checkKeys = (selectedType === 'prism' && prismAnchor) ? [prismAnchor, hoverKey] : hoverKey;
    const res = canModifyPlanned(checkKeys);
    return res.ok ? { previewPaths: res.segPaths, previewBlocked: false } : { previewPaths: null, previewBlocked: true };
  }

  function commitWaveChanges(sellRefund) {
    let changed = false, refund = 0;
    for (const [k, h] of HEX.hexes) {
      if (h.pendingBuild) {
        h.tower = TOWERS.create(h.pendingType || 'turret');
        if (h.pendingPartner) { h.tower.partnerKey = h.pendingPartner; h.pendingPartner = null; }
        h.pendingBuild = false; h.pendingType = null; changed = true;
      }
      if (h.pendingSell && h.tower) {
        if (h.tower.type !== 'prism' || !h.tower.partnerKey || k < h.tower.partnerKey) {
          refund += Math.floor(h.tower.spent * sellRefund);
        }
        h.tower = null; h.pendingSell = false; changed = true;
      }
    }
    for (const ek of pendingWallsAdd) { HEX.walls.add(ek); changed = true; }
    for (const ek of pendingWallsRemove) {
      HEX.walls.delete(ek); refund += Math.floor((wallPaid.get(ek) ?? 20) * sellRefund);
      wallPaid.delete(ek); changed = true;
    }
    pendingWallsAdd.clear(); pendingWallsRemove.clear();
    undoStack.length = 0;
    return { changed, refund };
  }

  function undoLast(st) {
    const act = undoStack.pop();
    if (!act) return UI.showToast('Нечего отменять', true);
    if (act.costNeed && st.gold < act.costNeed) { undoStack.push(act); return UI.showToast('Недостаточно золота для отмены'); }
    st.gold += act.goldDelta || 0; act.apply();
    AUDIO.play('sell', st.PARAMS.soundVolume); st.refreshMainPath();
  }

  function upgradeSelected(kind, st) {
    const h = st.selectedKey ? HEX.hexes.get(st.selectedKey) : null;
    if (!h || !h.tower) return;
    const cost = TOWERS.upgradeCost(h.tower, kind);
    if (st.gold < cost) { AUDIO.play('error', st.PARAMS.soundVolume); return UI.showToast(`Нужно ${cost} золота!`); }
    st.gold -= cost; h.tower.spent += cost;
    if (kind === 'dmg') h.tower.dmgLvl++; else h.tower.rateLvl++;
    if (h.tower.type === 'prism' && h.tower.partnerKey) {
      const ph = HEX.hexes.get(h.tower.partnerKey);
      if (ph && ph.tower) { ph.tower.dmgLvl = h.tower.dmgLvl; ph.tower.rateLvl = h.tower.rateLvl; ph.tower.spent = h.tower.spent; }
      st.rebuildBeams();
    }
    AUDIO.play('build', st.PARAMS.soundVolume);
    const p = HEX.hexToPixel(h.q, h.r); st.spawnParticles(p.x, p.y, '#fde047', 8, 80);
    st.refreshAllUI();
  }

  function sellTowerAt(k, st) {
    const h = HEX.hexes.get(k);
    if (!h || !h.tower) return;
    const pk = h.tower.type === 'prism' ? h.tower.partnerKey : null, ph = pk ? HEX.hexes.get(pk) : null;
    const pair = ph ? [[k, h], [pk, ph]] : [[k, h]];
    if (st.isWaveActive()) {
      if (!h.pendingSell) {
        pair.forEach(([, hx]) => { hx.pendingSell = true; });
        undoStack.push({ goldDelta: 0, apply: () => pair.forEach(([, hx]) => { hx.pendingSell = false; }) });
      } else {
        const check = canModifyPlanned(pair.map(([kk]) => kk));
        if (!check.ok) { AUDIO.play('error', st.PARAMS.soundVolume); return UI.showToast(check.reason); }
        pair.forEach(([, hx]) => { hx.pendingSell = false; });
      }
      AUDIO.play('sell', st.PARAMS.soundVolume); st.refreshMainPath(); return;
    }
    const oldTowers = pair.map(([, hx]) => hx.tower), refund = Math.floor(h.tower.spent * st.PARAMS.sellRefund);
    pair.forEach(([, hx]) => { hx.tower = null; });
    st.gold += refund;
    undoStack.push({ goldDelta: -refund, costNeed: refund, apply: () => pair.forEach(([, hx], i) => { hx.tower = oldTowers[i]; }) });
    const pos = HEX.hexToPixel(h.q, h.r); st.spawnParticles(pos.x, pos.y, '#fbbf24', 10, 90);
    AUDIO.play('sell', st.PARAMS.soundVolume); st.refreshMainPath();
  }

  function handleEdgeClick(edge, isRightClick, st) {
    const ek = edge.edgeKey, mx = (edge.ax + edge.bx) * 0.5, my = (edge.ay + edge.by) * 0.5;
    if (pendingWallsAdd.has(ek)) {
      const paid = wallPaid.get(ek) ?? 20;
      pendingWallsAdd.delete(ek); wallPaid.delete(ek); st.gold += paid;
      undoStack.push({ goldDelta: -paid, costNeed: paid, apply: () => { pendingWallsAdd.add(ek); wallPaid.set(ek, paid); } });
      AUDIO.play('sell', st.PARAMS.soundVolume); st.refreshMainPath(); return;
    }
    if (isRightClick || st.sellMode) {
      if (!HEX.walls.has(ek)) return;
      if (st.isWaveActive()) {
        if (!pendingWallsRemove.has(ek)) {
          pendingWallsRemove.add(ek); undoStack.push({ goldDelta: 0, apply: () => pendingWallsRemove.delete(ek) });
        } else {
          const chk = canModifyPlanned(null, null, ek, null);
          if (!chk.ok) { AUDIO.play('error', st.PARAMS.soundVolume); return UI.showToast(chk.reason); }
          pendingWallsRemove.delete(ek);
        }
      } else {
        const paid = wallPaid.get(ek) ?? 20, ref = Math.floor(paid * st.PARAMS.sellRefund);
        HEX.walls.delete(ek); wallPaid.delete(ek); st.gold += ref;
        undoStack.push({ goldDelta: -ref, costNeed: ref, apply: () => { HEX.walls.add(ek); wallPaid.set(ek, paid); } });
      }
      st.spawnParticles(mx, my, '#fbbf24', 6, 70); AUDIO.play('sell', st.PARAMS.soundVolume); st.refreshMainPath(); return;
    }
    if (HEX.walls.has(ek)) return;
    const cost = getWallCost();
    if (st.gold < cost) { AUDIO.play('error', st.PARAMS.soundVolume); return UI.showToast(`Нужно ${TOWERS.fmtNum(cost)} золота!`); }
    const chk = canModifyPlanned(null, null, ek, null);
    if (!chk.ok) { AUDIO.play('error', st.PARAMS.soundVolume); return UI.showToast(chk.reason); }
    st.gold -= cost; wallPaid.set(ek, cost);
    if (st.isWaveActive()) {
      pendingWallsAdd.add(ek); undoStack.push({ goldDelta: cost, apply: () => { pendingWallsAdd.delete(ek); wallPaid.delete(ek); } });
    } else {
      HEX.walls.add(ek); undoStack.push({ goldDelta: cost, apply: () => { HEX.walls.delete(ek); wallPaid.delete(ek); } });
    }
    st.spawnParticles(mx, my, '#94a3b8', 7, 75); AUDIO.play('build', st.PARAMS.soundVolume); st.refreshMainPath();
  }

  function handleHexClick(k, isRightClick, px, py, st) {
    if (isRightClick && st.prismAnchor) { st.prismAnchor = null; st.updateHoverPreview(); return; }
    if (st.selectedType === 'wall' || st.sellMode || isRightClick) {
      const edge = HEX.findClosestEdge(px, py);
      if (edge && (st.selectedType === 'wall' || HEX.walls.has(edge.edgeKey) || pendingWallsAdd.has(edge.edgeKey))) {
        handleEdgeClick(edge, isRightClick, st); return;
      }
      if (st.selectedType === 'wall' && !isRightClick && !st.sellMode) {
        if (HEX.hexes.get(k)?.tower) { st.selectedKey = k; st.refreshAllUI(); }
        return;
      }
    }
    const h = HEX.hexes.get(k);
    if (!h || HEX.isSpecial(k)) { st.selectedKey = null; st.refreshAllUI(); return; }

    if (h.pendingBuild) {
      const tType = h.pendingType || 'turret', cost = TOWERS.CATALOG[tType].cost, pk = h.pendingPartner, ph = pk ? HEX.hexes.get(pk) : null;
      const pair = ph ? [[k, h, pk], [pk, ph, k]] : [[k, h, null]];
      pair.forEach(([, hx]) => { hx.pendingBuild = false; hx.pendingType = null; hx.pendingPartner = null; });
      st.gold += cost;
      undoStack.push({ goldDelta: -cost, costNeed: cost, apply: () => pair.forEach(([, hx, pt]) => { hx.pendingBuild = true; hx.pendingType = tType; hx.pendingPartner = pt; }) });
      AUDIO.play('sell', st.PARAMS.soundVolume); st.refreshMainPath(); return;
    }

    if (isRightClick || st.sellMode) { if (h.tower) sellTowerAt(k, st); return; }
    if (h.tower) { st.prismAnchor = null; st.selectedKey = (st.selectedKey === k ? null : k); st.updateHoverPreview(); st.refreshAllUI(); return; }

    st.selectedKey = null; st.refreshAllUI();
    const def = TOWERS.CATALOG[st.selectedType];
    if (st.gold < def.cost) { AUDIO.play('error', st.PARAMS.soundVolume); return UI.showToast(`Нужно ${def.cost} золота!`); }

    if (st.selectedType === 'prism' && !st.prismAnchor) {
      const c1 = canModifyPlanned(k);
      if (!c1.ok) { AUDIO.play('error', st.PARAMS.soundVolume); return UI.showToast(c1.reason); }
      st.prismAnchor = k; st.updateHoverPreview(); UI.showToast('Клик 2: выберите вторую точку моста', true); return;
    }
    if (st.selectedType === 'prism' && k === st.prismAnchor) { st.prismAnchor = null; st.updateHoverPreview(); return; }

    const keys = (st.selectedType === 'prism' && st.prismAnchor) ? [st.prismAnchor, k] : [k];
    const check = canModifyPlanned(keys);
    if (!check.ok) { AUDIO.play('error', st.PARAMS.soundVolume); return UI.showToast(check.reason); }
    const pair = keys.length === 2 ? [[keys[0], HEX.hexes.get(keys[0]), keys[1]], [keys[1], HEX.hexes.get(keys[1]), keys[0]]] : [[k, h, null]];
    st.gold -= def.cost;
    if (st.isWaveActive()) {
      pair.forEach(([, hx, pt]) => { hx.pendingBuild = true; hx.pendingType = st.selectedType; hx.pendingPartner = pt; });
      undoStack.push({ goldDelta: def.cost, apply: () => pair.forEach(([, hx]) => { hx.pendingBuild = false; hx.pendingType = null; hx.pendingPartner = null; }) });
    } else {
      pair.forEach(([, hx, pt]) => { hx.tower = TOWERS.create(st.selectedType); if (pt) hx.tower.partnerKey = pt; });
      undoStack.push({ goldDelta: def.cost, apply: () => pair.forEach(([, hx]) => { hx.tower = null; }) });
    }
    pair.forEach(([, hx]) => { const p = HEX.hexToPixel(hx.q, hx.r); st.spawnParticles(p.x, p.y, def.color, 9, 85); });
    st.prismAnchor = null; AUDIO.play('build', st.PARAMS.soundVolume); st.refreshMainPath();
  }

  return {
    pendingWallsAdd, pendingWallsRemove, wallPaid, undoStack,
    reset, getWallCost, getStops, canModifyPlanned, computePaths, computeHoverPreview,
    commitWaveChanges, undoLast, upgradeSelected, sellTowerAt, handleEdgeClick, handleHexClick,
  };
})();
