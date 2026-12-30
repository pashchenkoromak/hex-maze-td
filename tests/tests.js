// Zero-dependency browser unit tests for HEX and TOWERS
(() => {
  const resultsEl = document.getElementById('results');
  const summaryEl = document.getElementById('summary');
  let passed = 0, failed = 0;

  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'Assertion failed');
  }

  function test(name, fn) {
    const row = document.createElement('div');
    try {
      fn();
      passed++;
      row.className = 'case pass';
      row.textContent = `PASS: ${name}`;
    } catch (err) {
      failed++;
      row.className = 'case fail';
      row.textContent = `FAIL: ${name} -> ${err.message}`;
    }
    resultsEl.appendChild(row);
  }

  // 1. HEX.initGrid shapes, distances, checkpoints, portals & rock connectivity
  test('HEX.initGrid produces all 7 shapes (including donut & bridges) across seeds', () => {
    const seen = new Set();
    for (let s = 1; s <= 120; s++) {
      HEX.initGrid(s, { checkpointCount: 0, rockRatio: 0.12 });
      seen.add(HEX.shapeName);
      if (HEX.shapeName === 'donut') {
        assert(!HEX.hexes.has('0,0'), 'Donut center should be empty');
        assert(HEX.computeFlowField(HEX.goalKey, (nk, nh) => !!nh.rock || (nh.q === 0 && nh.r < 0)).dist.has(HEX.spawnKey), 'Donut bottom arc blocked');
        assert(HEX.computeFlowField(HEX.goalKey, (nk, nh) => !!nh.rock || (nh.q === 0 && nh.r > 0)).dist.has(HEX.spawnKey), 'Donut top arc blocked');
      }
      if (HEX.shapeName === 'bridges') {
        for (const br of [1, 4, 7]) {
          const ok = HEX.computeFlowField(HEX.goalKey, (nk, nh) => !!nh.rock || ((nh.q + Math.floor(nh.r / 2) === 6 || nh.q + Math.floor(nh.r / 2) === 7) && nh.r !== br)).dist.has(HEX.spawnKey);
          assert(ok, `Bridge at row ${br} disconnected for seed ${s}`);
        }
      }
    }
    for (const req of ['compact', 'standard', 'corridor', 'hexagon', 'notched', 'donut', 'bridges']) {
      assert(seen.has(req), `Missing shape: ${req}`);
    }
  });

  test('HEX.initGrid Spawn/Goal dist >= 3, checkpoints 1..4 with gap >= 2', () => {
    for (let s = 100; s < 130; s++) {
      HEX.initGrid(s, { checkpointCount: 0, rockRatio: 0.12 });
      const sh = HEX.hexes.get(HEX.spawnKey), gh = HEX.hexes.get(HEX.goalKey);
      assert(HEX.hexDist(sh, gh) >= 3, 'Spawn-Goal dist < 3');
      const cps = HEX.checkpoints;
      assert(cps.length >= 1 && cps.length <= 4, `Bad cp count: ${cps.length}`);
      assert(new Set(cps).size === cps.length, 'Duplicate CPs');
      for (let i = 0; i < cps.length; i++) {
        const ch = HEX.hexes.get(cps[i]);
        assert(HEX.hexDist(ch, sh) >= 2 && HEX.hexDist(ch, gh) >= 2, 'CP too close to Spawn/Goal');
      }
    }
  });

  test('HEX.initGrid portals 0..2 pairs not on special hexes and rocks preserve connectivity', () => {
    for (let s = 200; s < 230; s++) {
      HEX.initGrid(s, { checkpointCount: 3, rockRatio: 0.15 });
      assert(HEX.portals.length >= 0 && HEX.portals.length <= 2, 'Bad portal count');
      for (const p of HEX.portals) {
        assert(p.inKey !== p.outKey, 'Portal in === out');
        assert(p.inKey !== HEX.spawnKey && p.inKey !== HEX.goalKey, 'Portal on Spawn/Goal');
        assert(!HEX.checkpoints.includes(p.inKey) && !HEX.checkpoints.includes(p.outKey), 'Portal on CP');
        assert(!HEX.hexes.get(p.inKey).rock && !HEX.hexes.get(p.outKey).rock, 'Portal on rock');
      }
      const stops = [HEX.spawnKey, ...HEX.checkpoints, HEX.goalKey];
      for (let i = 0; i < stops.length - 1; i++) {
        const f = HEX.computeFlowField(stops[i + 1]);
        assert(f.dist.has(stops[i]), `Disconnected chain at segment ${i} for seed ${s}`);
      }
    }
  });

  // 2. BFS Pathfinding & blocking detection
  test('HEX.computeFlowField and extractPath find shortest path and detect blocks', () => {
    HEX.initGrid(1337, { checkpointCount: 1, rockRatio: 0 });
    const f = HEX.computeFlowField(HEX.goalKey);
    const path = HEX.extractPath(f.nextMap, HEX.spawnKey, HEX.goalKey);
    assert(Array.isArray(path) && path.length > 2, 'Path missing');
    assert(path[0] === HEX.spawnKey && path[path.length - 1] === HEX.goalKey, 'Path endpoints mismatch');
    const blocked = HEX.computeFlowField(HEX.goalKey, () => true);
    assert(!blocked.dist.has(HEX.spawnKey), 'Blocked field should not reach Spawn');
  });

  // 3. TOWERS upgrades, damage stats & Trench wave rules
  test('TOWERS upgradeCost grows and effDmg/effRate scale', () => {
    const t = TOWERS.create('turret');
    const c0 = TOWERS.upgradeCost(t, 'dmg');
    t.dmgLvl = 1;
    const c1 = TOWERS.upgradeCost(t, 'dmg');
    assert(c1 > c0, 'upgradeCost did not grow');
    assert(TOWERS.effDmg(t) > TOWERS.CATALOG.turret.dmg, 'effDmg did not increase');
    t.rateLvl = 2;
    assert(TOWERS.effRate(t) > TOWERS.CATALOG.turret.rate, 'effRate did not increase');
  });

  test('TOWERS.recordDamage and resetWaveStats track waveDmg and totalDmg', () => {
    HEX.initGrid(1337, { checkpointCount: 1, rockRatio: 0 });
    const k = [...HEX.hexes.keys()].find((hk) => !HEX.isSpecial(hk));
    const h = HEX.hexes.get(k);
    h.tower = TOWERS.create('ring');
    TOWERS.recordDamage(h.tower, 45);
    assert(h.tower.waveDmg === 45 && h.tower.totalDmg === 45, 'Damage not recorded');
    TOWERS.resetWaveStats();
    assert(h.tower.waveDmg === 0 && h.tower.totalDmg === 45, 'resetWaveStats failed');
  });

  test('TOWERS.traceTrench enforces 2-step straight windup and splits on +/-60 deg', () => {
    HEX.initGrid(1337, { shape: 'standard', checkpointCount: 1, rockRatio: 0 });
    HEX.resize(1280, 720);
    const center = HEX.keyOf(4, 4), ch = HEX.hexes.get(center);
    // Block step 1 ahead -> must NOT turn (straightSteps < 2)
    const [dq, dr] = HEX.DIRS[0];
    const step1 = HEX.keyOf(ch.q + dq, ch.r + dr);
    const resShort = TOWERS.traceTrench(center, 0, (nh) => nh && nh.q + ',' + nh.r !== step1, 8, 2);
    assert(resShort.traces.length === 0, 'Trench turned before 2 straight steps');

    // Allow 2 straight steps, block step 3 -> should split into 2 branches
    const step3 = HEX.keyOf(ch.q + dq * 3, ch.r + dr * 3);
    const resSplit = TOWERS.traceTrench(center, 0, (nh) => nh && `${nh.q},${nh.r}` !== step3, 8, 2);
    assert(resSplit.traces.length >= 2, `Expected split (>=2 traces), got ${resSplit.traces.length}`);

    // Edge walls: wall right in front blocks Trench; wall after 2 straight steps causes split
    const step2 = HEX.keyOf(ch.q + dq * 2, ch.r + dr * 2);
    HEX.walls.clear();
    HEX.walls.add(HEX.edgeKey(center, step1));
    assert(TOWERS.traceTrench(center, 0, Boolean, 8, 2).traces.length === 0, 'Trench crossed immediate edge wall');
    HEX.walls.clear();
    HEX.walls.add(HEX.edgeKey(step2, step3));
    assert(TOWERS.traceTrench(center, 0, Boolean, 8, 2).traces.length >= 2, 'Trench did not split off edge wall');
    HEX.walls.clear();
  });

  test('Edge walls reroute BFS flow-field and BUILD.canModifyPlanned prevents enclosing Goal or Portal OUT', () => {
    HEX.initGrid(1337, { checkpointCount: 1, rockRatio: 0 });
    BUILD.reset();
    const baseRes = BUILD.canModifyPlanned();
    assert(baseRes.ok, 'Base layout should be valid');
    const gh = HEX.hexes.get(HEX.goalKey);
    const goalEdges = [];
    for (const [dq, dr] of HEX.DIRS) {
      const nk = HEX.keyOf(gh.q + dq, gh.r + dr);
      if (HEX.hexes.has(nk)) goalEdges.push(HEX.edgeKey(HEX.goalKey, nk));
    }
    assert(goalEdges.length >= 2, 'Goal should have neighbors');
    for (let i = 0; i < goalEdges.length - 1; i++) BUILD.pendingWallsAdd.add(goalEdges[i]);
    assert(BUILD.canModifyPlanned().ok, 'Goal with 1 open edge should still be reachable');
    assert(!BUILD.canModifyPlanned(null, null, goalEdges[goalEdges.length - 1], null).ok, 'Sealing last edge of Goal must be rejected');
    BUILD.reset();
  });

  test('TOWERS.effVolley scales with sqrt(corpses) and necroVolleyScale, and BUILD.commitWaveChanges applies queue', () => {
    HEX.initGrid(1337, { checkpointCount: 1, rockRatio: 0 });
    BUILD.reset();
    const k = [...HEX.hexes.keys()].find((hk) => !HEX.isSpecial(hk));
    const h = HEX.hexes.get(k);
    h.corpses = 16;
    const necro = TOWERS.create('necro');
    assert(TOWERS.effVolley(necro, k, { necroVolleyScale: 1.0 }) === 5, 'Expected volley 5 at 16 corpses (scale 1.0)');
    assert(TOWERS.effVolley(necro, k, { necroVolleyScale: 0.5 }) === 3, 'Expected volley 3 at 16 corpses (scale 0.5)');
    h.pendingBuild = true; h.pendingType = 'turret';
    const res = BUILD.commitWaveChanges(1.0);
    assert(res.changed && h.tower && h.tower.type === 'turret' && !h.pendingBuild, 'commitWaveChanges did not build queued tower');
    h.pendingSell = true;
    const res2 = BUILD.commitWaveChanges(1.0);
    assert(res2.changed && !h.tower && res2.refund === TOWERS.CATALOG.turret.cost, 'commitWaveChanges did not refund queued sell');
  });

  summaryEl.className = `summary ${failed === 0 ? 'ok' : 'fail'}`;
  summaryEl.textContent = `Итог: ${passed} пройдено, ${failed} провалено`;
})();
