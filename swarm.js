// Swarm Simulation: Spawn (Small + Heavy), Flow-Field Movement, Portals, Asymmetric PBD & Crush
const SWARM = (() => {
  let nextEnemyId = 1;
  let spawnIndex = 0;

  function reset() { spawnIndex = 0; }

  function spawnEnemy(st) {
    const { hexes, PARAMS, wave, enemies } = st;
    const sh = hexes.get(HEX.spawnKey), pos = HEX.hexToPixel(sh.q, sh.r), hs = HEX.hexSize;
    const isHeavy = (spawnIndex++ % 16) === 8;
    const scale = isHeavy ? (0.9 + Math.random() * 0.25) : (0.78 + Math.random() * 0.54);
    const baseR = hs * (isHeavy ? 0.22 : 0.09) * scale;
    const hpMult = isHeavy ? 7 * scale : Math.pow(scale, 1.35);
    const maxHp = Math.max(1, Math.round(PARAMS.enemyBaseHp * hpMult * Math.pow(PARAMS.enemyHpScale, wave - 1)));
    const speed = isHeavy
      ? PARAMS.enemySpeed * 0.55 * (0.94 + Math.random() * 0.12)
      : PARAMS.enemySpeed * (1.16 - 0.28 * scale) * (0.94 + Math.random() * 0.12);
    const ang = Math.random() * Math.PI * 2, rad = Math.sqrt(Math.random()) * hs * 0.36;

    enemies.push({
      id: nextEnemyId++, kind: isHeavy ? 'heavy' : 'small',
      x: pos.x + Math.cos(ang) * rad, y: pos.y + Math.sin(ang) * rad,
      vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
      baseR, r: baseR, scale, speed, goldReward: isHeavy ? PARAMS.goldPerKill * 5 : PARAMS.goldPerKill,
      currKey: HEX.spawnKey, targetKey: null, cpIndex: 0, cpStayTime: 0, hp: maxHp, maxHp,
      hitFlash: 0, overlaps: 0, heavyOverlaps: 0, dead: false,
      inBeams: new Set(), usedPortals: new Set(),
    });
  }

  function damageEnemy(e, dmg, st) {
    if (e.dead) return 0;
    const dealt = Math.min(Math.max(0, e.hp), dmg);
    e.hp -= dmg; e.hitFlash = 1; st.markUiDirty();
    const dh = st.hexes.get(HEX.pixelToHex(e.x, e.y)) || st.hexes.get(e.currKey);
    if (dh) dh.dmgTaken += dealt;
    if (e.hp <= 0) {
      e.dead = true; st.addGold(e.goldReward);
      if (dh) { dh.corpses++; DECALS.stampCorpse(e.x, e.y, HEX.hexSize, e.kind); }
      st.spawnParticles(e.x, e.y, e.kind === 'heavy' ? '#c084fc' : '#fbbf24', e.kind === 'heavy' ? 10 : 4, 110);
      AUDIO.play('kill', st.PARAMS.soundVolume);
    }
    return dealt;
  }

  function stepSwarm(dt, st) {
    const { hexes, enemies, liveFlows, twoWayHexes, PARAMS, spawnParticles } = st;
    const cellMap = new Map();
    for (const e of enemies) {
      if (e.dead) continue;
      e.overlaps = 0; e.heavyOverlaps = 0;
      let list = cellMap.get(e.currKey);
      if (!list) { list = []; cellMap.set(e.currKey, list); }
      list.push(e);
    }

    const hs = HEX.hexSize, steer = Math.min(1, dt * 8.5), stiff = Math.min(0.6, 0.3 * PARAMS.sepForce);
    for (const e of enemies) {
      if (e.dead) continue;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      const flow = liveFlows[e.cpIndex];
      if (!e.targetKey) {
        if (flow && e.currKey === flow.target) {
          e.cpStayTime += dt;
          const fh = hexes.get(flow.target), fp = HEX.hexToPixel(fh.q, fh.r);
          if (Math.hypot(e.x - fp.x, e.y - fp.y) <= Math.max(4, hs * 0.16) || e.cpStayTime >= 2.0) {
            e.cpStayTime = 0;
            if (e.cpIndex < liveFlows.length - 1) { e.cpIndex++; spawnParticles(e.x, e.y, '#c084fc', 5, 55); }
            else {
              const sh = hexes.get(HEX.spawnKey), sp = HEX.hexToPixel(sh.q, sh.r);
              const la = Math.random() * Math.PI * 2, lr = Math.sqrt(Math.random()) * hs * 0.34;
              spawnParticles(e.x, e.y, '#f87171', 6, 80);
              e.currKey = HEX.spawnKey; e.x = sp.x + Math.cos(la) * lr; e.y = sp.y + Math.sin(la) * lr;
              e.vx = (Math.random() - 0.5) * 30; e.vy = (Math.random() - 0.5) * 30;
              e.cpIndex = 0; e.targetKey = null; e.usedPortals.clear(); e.looped = true;
              spawnParticles(e.x, e.y, '#34d399', 6, 80); continue;
            }
          } else { e.targetKey = flow.target; }
        } else { e.cpStayTime = 0; }
        const portal = HEX.portals.find((p) => p.inKey === e.currKey && !e.usedPortals.has(p.id));
        if (portal) {
          e.usedPortals.add(portal.id);
          const oh = hexes.get(portal.outKey), op = HEX.hexToPixel(oh.q, oh.r);
          const pa = Math.random() * Math.PI * 2, pr = Math.sqrt(Math.random()) * hs * 0.34;
          spawnParticles(e.x, e.y, '#22d3ee', 6, 80);
          e.currKey = portal.outKey; e.x = op.x + Math.cos(pa) * pr; e.y = op.y + Math.sin(pa) * pr;
          e.vx = (Math.random() - 0.5) * 30; e.vy = (Math.random() - 0.5) * 30; e.targetKey = null;
          spawnParticles(e.x, e.y, '#22d3ee', 6, 80); AUDIO.play('build', PARAMS.soundVolume); continue;
        }
        if (!e.targetKey) {
          const cf = liveFlows[e.cpIndex];
          e.targetKey = (cf && e.currKey !== cf.target) ? (cf.nextMap.get(e.currKey) || null) : (cf ? cf.target : null);
        }
      }

      if (e.targetKey) {
        const ch0 = hexes.get(e.currKey), th = hexes.get(e.targetKey), tp = HEX.hexToPixel(th.q, th.r);
        const isStop = flow && e.targetKey === flow.target;
        let tx = tp.x, ty = tp.y;
        if (!isStop && ch0 && (twoWayHexes.has(e.currKey) || twoWayHexes.has(e.targetKey))) {
          const cp0 = HEX.hexToPixel(ch0.q, ch0.r), sx = tp.x - cp0.x, sy = tp.y - cp0.y, sl = Math.hypot(sx, sy) || 1;
          tx -= (sy / sl) * hs * 0.24; ty += (sx / sl) * hs * 0.24;
        }
        const dx = tx - e.x, dy = ty - e.y, dist = Math.hypot(dx, dy) || 1;
        e.vx += ((dx / dist) * e.speed - e.vx) * steer;
        e.vy += ((dy / dist) * e.speed - e.vy) * steer;
        const arriveR = isStop ? Math.max(4, hs * 0.16) : (e.r + hs * 0.30);
        if (Math.hypot(tp.x - e.x, tp.y - e.y) <= arriveR) { e.currKey = e.targetKey; e.targetKey = null; }
      }

      // Asymmetric PBD separation across currKey + 6 neighbors
      const ch = hexes.get(e.currKey);
      if (ch && PARAMS.sepForce > 0) {
        const checkKeys = [e.currKey];
        for (const [dq, dr] of HEX.DIRS) {
          const nk = HEX.keyOf(ch.q + dq, ch.r + dr);
          if (!HEX.walls.has(HEX.edgeKey(e.currKey, nk))) checkKeys.push(nk);
        }
        for (const ck of checkKeys) {
          const list = cellMap.get(ck); if (!list) continue;
          for (const o of list) {
            if (o.id <= e.id || o.dead) continue;
            let sdx = e.x - o.x, sdy = e.y - o.y, sd = Math.hypot(sdx, sdy), minD = e.r + o.r + 1.0;
            if (sd < minD) {
              e.overlaps++; o.overlaps++;
              if (o.kind === 'heavy') e.heavyOverlaps++;
              if (e.kind === 'heavy') o.heavyOverlaps++;
              if (sd <= 0.01) { const a = (e.id * 2.399) % 6.283; sdx = Math.cos(a); sdy = Math.sin(a); sd = 1; }
              const headOn = (e.vx * o.vx + e.vy * o.vy) < 0 ? 0.55 : 1;
              const push = Math.min(hs * 0.08, (minD - sd) * stiff * headOn), nx = sdx / sd, ny = sdy / sd;
              const wE = e.kind === o.kind ? 0.5 : (e.kind === 'heavy' ? 0.1 : 0.9), wO = 1 - wE;
              e.x += nx * push * wE; e.y += ny * push * wE; o.x -= nx * push * wO; o.y -= ny * push * wO;
            }
          }
        }
      }

      // Squish & crush: smalls don't squish heavies; heavies crush smalls 4x faster; heavies squish each other
      const minR = e.baseR * 0.55;
      if (e.kind === 'heavy') {
        if (e.heavyOverlaps >= 1) {
          const excess = Math.max(0, e.r - minR);
          e.r -= excess * 0.3 * e.heavyOverlaps * dt;
          e.hp = Math.max(1, e.hp - e.maxHp * 0.03 * e.heavyOverlaps * dt);
        } else e.r += (e.baseR - e.r) * Math.min(1, dt * 3);
      } else {
        const pressure = Math.max(0, e.overlaps - 1) + e.heavyOverlaps * 4;
        if (pressure >= 1) {
          const excess = Math.max(0, e.r - minR);
          e.r -= excess * (0.25 + e.heavyOverlaps * 1.1) * dt;
          if (pressure >= 2) e.hp = Math.max(1, e.hp - e.maxHp * (0.05 + e.heavyOverlaps * 0.22) * dt);
        } else e.r += (e.baseR - e.r) * Math.min(1, dt * 3);
      }

      e.x += e.vx * dt; e.y += e.vy * dt;
      const nk = HEX.pixelToHex(e.x, e.y), nh = hexes.get(nk);
      const wallHit = nk !== e.currKey && HEX.walls.has(HEX.edgeKey(e.currKey, nk));
      if (nh && !nh.rock && !nh.tower && !wallHit) { if (e.currKey !== nk) { e.currKey = nk; e.targetKey = null; } }
      else if (ch) {
        const cp = HEX.hexToPixel(ch.q, ch.r), cdx = cp.x - e.x, cdy = cp.y - e.y, cd = Math.hypot(cdx, cdy);
        const maxOff = wallHit ? hs * 0.34 : hs * 0.48;
        if (cd > maxOff) { e.x += (cdx / cd) * (cd - maxOff); e.y += (cdy / cd) * (cd - maxOff); e.vx *= 0.5; e.vy *= 0.5; }
      }
    }

    let w = 0;
    for (let i = 0; i < enemies.length; i++) if (!enemies[i].dead) enemies[w++] = enemies[i];
    enemies.length = w;
  }

  return { reset, spawnEnemy, damageEnemy, stepSwarm };
})();
