// Tower Catalog, Combat Mechanics (Turret, Ring, Trench Wave, Prism Beams) & Upgrades
const TOWERS = (() => {
  const CATALOG = {
    turret: { id: 'turret', name: 'Турель', key: 'Q', cost: 25, dmg: 5,  rate: 5.0,  range: 2.6, dmgStep: 2, rateStep: 0.8, color: '#38bdf8' },
    ring:   { id: 'ring',   name: 'Кольцо', key: 'W', cost: 45, dmg: 14, rate: 0.9,  range: 2.0, dmgStep: 6, rateStep: 0.2, color: '#a78bfa' },
    trench: { id: 'trench', name: 'Волна',  key: 'E', cost: 55, dmg: 16, rate: 0.95, range: 2.0, dmgStep: 7, rateStep: 0.2, color: '#fb923c' },
    prism:  { id: 'prism',  name: 'Призма', key: 'R', cost: 70, dmg: 45, rate: 1.0,  range: 0,   dmgStep: 18, rateStep: 0.2, color: '#f472b6' },
    necro:  { id: 'necro',  name: 'Некро',  key: 'G', cost: 400, upgradeBase: 150, dmg: 18, rate: 1.0, range: 5.0, dmgStep: 8, rateStep: 1, color: '#4ade80' },
  };
  let beamTickTimer = 0;

  function effVolley(t, hexKey, PARAMS) {
    const h = HEX.hexes.get(hexKey), corpses = h ? h.corpses : 0;
    return 1 + Math.floor((PARAMS?.necroVolleyScale ?? 1.0) * Math.sqrt(corpses));
  }

  function effDmg(t) {
    const d = CATALOG[t.type];
    const base = d.dmg + t.dmgLvl * d.dmgStep;
    return t.type === 'prism' ? Math.round(base * (1 + t.rateLvl * 0.15)) : base;
  }

  function effRate(t) {
    const d = CATALOG[t.type];
    return (t.type === 'trench' || t.type === 'necro') ? d.rate : +(d.rate + t.rateLvl * d.rateStep).toFixed(2);
  }

  function effWidth(t) {
    return t.type === 'trench' ? +(0.10 + t.rateLvl * 0.14).toFixed(2) : 1;
  }

  function effLength(t) {
    return t.type === 'trench' ? 4 + Math.floor(t.rateLvl / 2) : 0;
  }

  function upgradeCost(t, kind) {
    const d = CATALOG[t.type];
    const lvl = kind === 'dmg' ? t.dmgLvl : t.rateLvl;
    return Math.round((d.upgradeBase ?? d.cost * 0.65) * Math.pow(1.38, lvl));
  }

  function create(type) {
    const d = CATALOG[type] || CATALOG.turret;
    return { type: d.id, dmgLvl: 0, rateLvl: 0, cooldown: 0, angle: 0, spent: d.cost, waveDmg: 0, totalDmg: 0 };
  }

  function resetWaveStats() {
    for (const h of HEX.hexes.values()) { if (h.tower) h.tower.waveDmg = 0; }
  }

  function recordDamage(t, dealt) {
    if (!t || !dealt) return;
    t.waveDmg += dealt; t.totalDmg += dealt;
  }

  function rebuildBeams() {
    const beams = [];
    for (const [k, h] of HEX.hexes) {
      const t = h.tower;
      if (!t || t.type !== 'prism' || !t.partnerKey || k > t.partnerKey) continue;
      const ph = HEX.hexes.get(t.partnerKey);
      if (!ph || !ph.tower || ph.tower.type !== 'prism') continue;
      const pa = HEX.hexToPixel(h.q, h.r), pb = HEX.hexToPixel(ph.q, ph.r);
      beams.push({ id: `${k}|${t.partnerKey}`, ax: pa.x, ay: pa.y, bx: pb.x, by: pb.y, dps: effDmg(t), hitR: HEX.hexSize * 0.26, t1: t, t2: ph.tower });
    }
    return beams;
  }

  function distToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function advanceTrenchStep(w, trenchWaves, enemies, damageEnemyFn, spawnParticlesFn) {
    const currKey = w.currKey, curr = HEX.hexes.get(currKey);
    if (!curr || w.steps >= w.maxSteps) return false;
    const isFree = (d) => {
      const [dq, dr] = HEX.DIRS[d], nk = HEX.keyOf(curr.q + dq, curr.r + dr), nh = HEX.hexes.get(nk);
      return (nh && !nh.rock && !nh.tower && !HEX.walls.has(HEX.edgeKey(currKey, nk))) ? nk : null;
    };

    const moveTo = (wave, nk, nextDir, straight) => {
      wave.currKey = nk; wave.dirIdx = nextDir; wave.steps++; wave.straightSteps = straight;
      const nh = HEX.hexes.get(nk), pos = HEX.hexToPixel(nh.q, nh.r);
      wave.x = pos.x; wave.y = pos.y;
      wave.trail.push({ x: pos.x, y: pos.y });
      if (wave.trail.length > 5) wave.trail.shift();
      spawnParticlesFn(pos.x, pos.y, '#fb923c', 5, 75);
      spawnParticlesFn(pos.x, pos.y, '#fef08a', 2, 45);
      const hitR = HEX.hexSize * 0.95 * (wave.width ?? 1);
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        if (!wave.hitSet.has(e) && !e.dead && Math.hypot(e.x - pos.x, e.y - pos.y) <= hitR + e.r) {
          wave.hitSet.add(e); recordDamage(wave.tower, damageEnemyFn(e, wave.dmg));
        }
      }
    };

    const straightK = isFree(w.dirIdx);
    if (straightK) { moveTo(w, straightK, w.dirIdx, w.straightSteps + 1); return true; }
    if (w.straightSteps < 2) return false;

    const d1 = (w.dirIdx + 1) % 6, d2 = (w.dirIdx + 5) % 6;
    const k1 = isFree(d1), k2 = isFree(d2);
    if (k1 && k2 && w.splitsLeft > 0) {
      w.width = (w.width ?? 1) * 0.5;
      if (w.width < 0.03) return false;
      const branch = {
        ...w, splitsLeft: w.splitsLeft - 1, trail: w.trail.map((p) => ({ ...p })), hitSet: new Set(w.hitSet),
      };
      w.splitsLeft--;
      moveTo(branch, k2, d2, 0);
      trenchWaves.push(branch);
      moveTo(w, k1, d1, 0);
      return true;
    }
    const turnDir = k1 ? d1 : (k2 ? d2 : -1);
    if (turnDir === -1) return false;
    w.width = (w.width ?? 1) * 0.75;
    if (w.width < 0.03) return false;
    moveTo(w, k1 || k2, turnDir, 0);
    return true;
  }

  function traceTrench(startKey, startDir, isFreeFn, maxSteps = 12, maxSplits = 2, isEdgeBlockedFn = null) {
    const edgeBlocked = isEdgeBlockedFn || ((k1, k2) => HEX.walls.has(HEX.edgeKey(k1, k2)));
    const traces = [], allHexes = new Set();
    const q = [{ key: startKey, dir: startDir, straight: 0, steps: 0, splits: maxSplits, pts: [startKey] }];
    while (q.length) {
      const b = q.shift();
      let currKey = b.key, curr = HEX.hexes.get(currKey);
      while (curr && b.steps < maxSteps) {
        const nextOf = (d) => {
          const [dq, dr] = HEX.DIRS[d], nk = HEX.keyOf(curr.q + dq, curr.r + dr), nh = HEX.hexes.get(nk);
          return (isFreeFn(nh) && nk !== startKey && !edgeBlocked(currKey, nk)) ? nk : null;
        };
        const sk = nextOf(b.dir);
        if (sk) { b.pts.push(sk); allHexes.add(sk); currKey = sk; curr = HEX.hexes.get(sk); b.steps++; b.straight++; continue; }
        if (b.straight < 2) break;
        const d1 = (b.dir + 1) % 6, d2 = (b.dir + 5) % 6, k1 = nextOf(d1), k2 = nextOf(d2);
        if (k1 && k2 && b.splits > 0) {
          allHexes.add(k2);
          q.push({ key: k2, dir: d2, straight: 0, steps: b.steps + 1, splits: b.splits - 1, pts: [b.pts[b.pts.length - 1], k2] });
          b.pts.push(k1); allHexes.add(k1); currKey = k1; curr = HEX.hexes.get(k1); b.dir = d1; b.steps++; b.straight = 0; b.splits--;
        } else if (k1 || k2) {
          const nd = k1 ? d1 : d2, nk = k1 || k2;
          b.pts.push(nk); allHexes.add(nk); currKey = nk; curr = HEX.hexes.get(nk); b.dir = nd; b.steps++; b.straight = 0;
        } else break;
      }
      if (b.pts.length > 1) traces.push(b.pts);
    }
    return { traces, allHexes };
  }

  function updateCombat(dt, state) {
    const { enemies, projectiles, beams, ringPulses, trenchWaves, enemyDistRemaining, damageEnemy, spawnParticles, soundVolume, PARAMS } = state;
    const hs = HEX.hexSize;
    let hexCounts = null;
    for (const [k, h] of HEX.hexes) {
      const t = h.tower;
      if (!t || t.type === 'prism') continue;
      if (t.cooldown > 0) t.cooldown -= dt;
      if (t.cooldown > 0 || enemies.length === 0) continue;
      const tp = HEX.hexToPixel(h.q, h.r), dmg = effDmg(t), rate = effRate(t);

      if (t.type === 'necro') {
        if (!hexCounts) {
          hexCounts = new Map();
          for (const e of enemies) if (!e.dead) hexCounts.set(e.currKey, (hexCounts.get(e.currKey) || 0) + 1);
        }
        const minR = PARAMS?.necroMinRange ?? 2, maxR = PARAMS?.necroMaxRange ?? 5;
        let bestHex = null, bestCnt = 0;
        for (const [ek, cnt] of hexCounts) {
          const eh = HEX.hexes.get(ek);
          if (!eh) continue;
          const d = HEX.hexDist(h, eh);
          if (d >= minR && d <= maxR && cnt > bestCnt) { bestCnt = cnt; bestHex = eh; }
        }
        if (bestHex) {
          const bp = HEX.hexToPixel(bestHex.q, bestHex.r);
          t.angle = Math.atan2(bp.y - tp.y, bp.x - tp.x);
          t.cooldown = 1 / rate;
          const volley = effVolley(t, k, PARAMS), scatter = (PARAMS?.necroScatter ?? 0.65) * hs;
          const splashR = (PARAMS?.necroSplash ?? 0.75) * (1 + t.rateLvl * 0.08) * hs, dur = PARAMS?.necroFlightTime ?? 0.75;
          for (let i = 0; i < volley; i++) {
            const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * scatter;
            projectiles.push({
              kind: 'mortar', sx: tp.x, sy: tp.y, tx: bp.x + Math.cos(a) * r, ty: bp.y + Math.sin(a) * r,
              delay: Math.random() * 0.2, t: 0, dur, arcH: hs * 1.8, dmg, splashR, tower: t,
            });
          }
          AUDIO.play('shoot', soundVolume);
        }
        continue;
      }

      if (t.type === 'ring') {
        const hits = [];
        for (const e of enemies) {
          if (e.dead) continue;
          const eh = HEX.hexes.get(HEX.pixelToHex(e.x, e.y));
          if (eh && HEX.hexDist(h, eh) === 2) hits.push(e);
        }
        if (hits.length) {
          t.cooldown = 1 / rate;
          ringPulses.push({ x: tp.x, y: tp.y, r: hs * 1.4, maxR: 2.35 * hs * HEX.SQRT3, life: 0.28, maxLife: 0.28 });
          for (const e of hits) { spawnParticles(e.x, e.y, '#c4b5fd', 5, 70); recordDamage(t, damageEnemy(e, dmg)); }
          AUDIO.play('shoot', soundVolume);
        }
        continue;
      }

      if (t.type === 'trench') {
        const isLiveFree = (nh) => nh && !nh.rock && !nh.tower;
        let bestDir = -1, bestHits = 0, bestGoalDist = Infinity, bestEnemy = null;
        const len = effLength(t);
        for (let d = 0; d < 6; d++) {
          const [dq, dr] = HEX.DIRS[d], fk = HEX.keyOf(h.q + dq, h.r + dr), fh = HEX.hexes.get(fk);
          if (!isLiveFree(fh) || HEX.walls.has(HEX.edgeKey(k, fk))) continue;
          const { allHexes } = traceTrench(k, d, isLiveFree, len, 2);
          let cnt = 0, minGd = Infinity, lead = null;
          for (const e of enemies) {
            if (!e.dead && allHexes.has(HEX.pixelToHex(e.x, e.y))) {
              cnt++;
              const gd = enemyDistRemaining(e);
              if (gd < minGd) { minGd = gd; lead = e; }
            }
          }
          if (cnt > bestHits || (cnt === bestHits && cnt > 0 && minGd < bestGoalDist)) {
            bestHits = cnt; bestGoalDist = minGd; bestDir = d; bestEnemy = lead;
          }
        }
        if (bestDir !== -1) {
          t.angle = Math.atan2(bestEnemy.y - tp.y, bestEnemy.x - tp.x);
          t.cooldown = 1 / rate;
          trenchWaves.push({
            currKey: k, dirIdx: bestDir, x: tp.x, y: tp.y, trail: [{ x: tp.x, y: tp.y }], width: effWidth(t),
            dmg, timer: 0.01, steps: 0, straightSteps: 0, splitsLeft: 2, maxSteps: effLength(t), hitSet: new Set(), tower: t,
          });
          AUDIO.play('trench', soundVolume);
        }
        continue;
      }

      const rangePx = CATALOG[t.type].range * hs * HEX.SQRT3;
      let best = null, bestGoalDist = Infinity;
      for (const e of enemies) {
        if (!e.dead && Math.hypot(e.x - tp.x, e.y - tp.y) <= rangePx) {
          const gd = enemyDistRemaining(e);
          if (gd < bestGoalDist) { bestGoalDist = gd; best = e; }
        }
      }
      if (!best) continue;
      t.angle = Math.atan2(best.y - tp.y, best.x - tp.x);
      t.cooldown = 1 / rate;
      projectiles.push({ x: tp.x, y: tp.y, target: best, dmg, tower: t });
      AUDIO.play('shoot', soundVolume);
    }

    // Prism beams: 10 ticks/sec, DPS distributed evenly across all touching enemies
    beamTickTimer += dt;
    while (beamTickTimer >= 0.1) {
      beamTickTimer -= 0.1;
      for (const b of beams) {
        const hits = [];
        for (const e of enemies) {
          if (!e.dead && distToSegment(e.x, e.y, b.ax, b.ay, b.bx, b.by) <= b.hitR + e.r) hits.push(e);
        }
        if (!hits.length) continue;
        const perEnemy = (b.dps * 0.1) / hits.length;
        for (const e of hits) {
          spawnParticles(e.x, e.y, '#f472b6', 2, 45);
          const dealt = damageEnemy(e, perEnemy), half = dealt * 0.5;
          recordDamage(b.t1, half); recordDamage(b.t2, dealt - half);
        }
      }
    }

    for (let i = trenchWaves.length - 1; i >= 0; i--) {
      const tw = trenchWaves[i]; tw.timer -= dt;
      if (tw.timer <= 0) { tw.timer = 0.085; if (!advanceTrenchStep(tw, trenchWaves, enemies, damageEnemy, spawnParticles)) trenchWaves.splice(i, 1); }
    }
    for (let i = ringPulses.length - 1; i >= 0; i--) {
      const rp = ringPulses[i]; rp.life -= dt;
      rp.r = rp.maxR * (1 - Math.max(0, rp.life / rp.maxLife) * (rp.color ? 0.85 : 0.45));
      if (rp.life <= 0) ringPulses.splice(i, 1);
    }
  }

  function getZonePreview(k, type, isEdgeBlockedFn = null) {
    const h = HEX.hexes.get(k);
    if (!h) return {};
    const isFree = (nh) => nh && !nh.rock && (!nh.tower || nh.pendingSell) && !nh.pendingBuild;

    if (type === 'trench') {
      const traces = [], len = h.tower ? effLength(h.tower) : 4;
      for (let startDir = 0; startDir < 6; startDir++) {
        const res = traceTrench(k, startDir, isFree, len, 2, isEdgeBlockedFn);
        traces.push(...res.traces);
      }
      return { traces };
    }

    if (type === 'prism' && h.tower && h.tower.partnerKey) {
      const ph = HEX.hexes.get(h.tower.partnerKey);
      if (ph) {
        const p0 = HEX.hexToPixel(h.q, h.r), p1 = HEX.hexToPixel(ph.q, ph.r);
        return { bridges: [{ ax: p0.x, ay: p0.y, bx: p1.x, by: p1.y }] };
      }
    }
    return {};
  }

  function fmtNum(n) {
    const v = Math.round(n);
    if (v >= 1e6) return `${(v / 1e6).toFixed(1).replace(/\.0$/, '')}млн`;
    if (v >= 1e4) return `${(v / 1e3).toFixed(1).replace(/\.0$/, '')}к`;
    return `${v}`;
  }

  function renderStatsList(containerEl, selectedKey, onSelectFn) {
    if (!containerEl) return;
    const list = [];
    for (const [k, h] of HEX.hexes) {
      const t = h.tower;
      if (!t) continue;
      if (t.type === 'prism' && t.partnerKey && k > t.partnerKey) continue;
      const ph = t.partnerKey ? HEX.hexes.get(t.partnerKey)?.tower : null;
      const waveDmg = t.waveDmg + (ph ? ph.waveDmg : 0);
      const totalDmg = t.totalDmg + (ph ? ph.totalDmg : 0);
      list.push({ k, t, waveDmg, totalDmg, eff: totalDmg / Math.max(1, t.spent) });
    }
    list.sort((a, b) => (b.waveDmg - a.waveDmg) || (b.totalDmg - a.totalDmg));
    if (!list.length) { containerEl.innerHTML = '<div style="color:#8b949e">Нет башен</div>'; return; }
    containerEl.innerHTML = '';
    for (const item of list) {
      const { k, t, waveDmg, totalDmg, eff } = item;
      const isSel = k === selectedKey || (t.partnerKey && t.partnerKey === selectedKey);
      const row = document.createElement('div');
      row.className = `stats-row${isSel ? ' sel' : ''}`;
      row.innerHTML = `<span>${CATALOG[t.type].name} <small>D${t.dmgLvl}/S${t.rateLvl}</small></span><span><b>${fmtNum(waveDmg)}</b> / ${fmtNum(totalDmg)} <small style="color:#94a3b8">(${eff.toFixed(1)}/g)</small></span>`;
      row.addEventListener('click', () => onSelectFn(k));
      containerEl.appendChild(row);
    }
  }

  return {
    CATALOG, fmtNum, effDmg, effRate, effWidth, effLength, effVolley, upgradeCost, create, resetWaveStats, recordDamage, rebuildBeams, updateCombat, getZonePreview, renderStatsList, traceTrench,
  };
})();
