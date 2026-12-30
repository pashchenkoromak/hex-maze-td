// Core Game Loop, State, Combat Simulation & Input Wiring
(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const { hexes, pixelToHex } = HEX;

  const PARAMS = {
    sellRefund: 1.0, projSpeed: 540, enemySpeed: 95, enemyBaseHp: 11, enemyHpScale: 1.25,
    waveBaseCount: 180, spawnInterval: 0.032, goldPerKill: 1, sepForce: 1.1, runTimeSec: 360,
    necroMinRange: 2, necroMaxRange: 5, necroFlightTime: 0.75, necroScatter: 0.65, necroSplash: 0.75, necroVolleyScale: 1.0,
    soundVolume: 0.14, checkpointCount: 0, rockRatio: 0.10,
  };
  const SLIDERS = [
    ['sellRefund', 'Возврат при продаже', 0.25, 1.0, 0.05], ['projSpeed', 'Скорость снаряда', 250, 900, 20],
    ['enemySpeed', 'Скорость врагов', 40, 200, 5], ['enemyBaseHp', 'Базовое HP врага', 4, 100, 1],
    ['enemyHpScale', 'Рост HP за волну', 1.05, 1.8, 0.05], ['waveBaseCount', 'Врагов в 1-й волне', 40, 400, 10],
    ['spawnInterval', 'Интервал спавна (с)', 0.01, 0.4, 0.01], ['goldPerKill', 'Золото за врага', 1, 10, 1],
    ['sepForce', 'Толкание роя', 0, 2.0, 0.05], ['runTimeSec', 'Время забега (с)', 120, 600, 30],
    ['necroMinRange', 'Некро мин. дистанция', 1, 3, 1], ['necroMaxRange', 'Некро макс. дистанция', 3, 7, 1],
    ['necroFlightTime', 'Некро время полёта (с)', 0.3, 1.5, 0.05], ['necroScatter', 'Некро разброс', 0.1, 1.2, 0.05],
    ['necroSplash', 'Некро сплеш-радиус', 0.3, 1.4, 0.05], ['necroVolleyScale', 'Некро залп (√трупов)', 0.1, 1.0, 0.05],
    ['soundVolume', 'Громкость звука', 0, 0.4, 0.02], ['checkpointCount', 'Чекпоинты (0=авто)', 0, 4, 1],
    ['rockRatio', 'Доля камней', 0, 0.25, 0.02],
  ];

  let liveFlows = [], paths = [], previewPaths = null, previewBlocked = false, twoWayHexes = new Set();
  let mapSeed = Math.floor(Math.random() * 90000) + 10000, speedMult = 1, autoWave = false, autoWaveTimer = 0, waveRunning = false;
  let gold = 150, timeLeft = PARAMS.runTimeSec, wave = 0, sellMode = false, gameOver = false, uiDirty = false, uiTimer = 0;
  let hoverKey = null, hoverEdge = null, selectedKey = null, selectedType = 'turret', prismAnchor = null, spawnQueue = 0, spawnTimer = 0;
  const enemies = [], projectiles = [], ringPulses = [], trenchWaves = [];
  let beams = [];
  const isWaveActive = () => spawnQueue > 0 || enemies.length > 0;

  // --- Fixed-size Particle Pool (zero GC) ---
  const MAX_PARTICLES = 256;
  const particles = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 3, color: '#fff',
  }));
  let particleCursor = 0;
  function spawnParticles(x, y, color, count = 8, speed = 110) {
    for (let i = 0; i < count; i++) {
      const p = particles[particleCursor]; particleCursor = (particleCursor + 1) % MAX_PARTICLES;
      const a = Math.random() * Math.PI * 2, s = (0.3 + Math.random() * 0.7) * speed;
      p.active = true; p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s;
      p.maxLife = 0.25 + Math.random() * 0.25; p.life = p.maxLife; p.size = 2 + Math.random() * 3; p.color = color;
    }
  }

  function refreshAllUI() {
    UI.syncHud({ gold, timeLeft, wave, mapSeed, paths, wallCost: BUILD.getWallCost() });
    if (!UI.syncTowerPanel(selectedKey, PARAMS.sellRefund, PARAMS)) selectedKey = null;
    UI.syncStatsPanel(selectedKey, (k) => { selectedKey = k; refreshAllUI(); });
    UI.syncHexStats(hoverKey);
  }

  function updateHoverPreview() {
    const res = BUILD.computeHoverPreview({ hoverKey, hoverEdge, sellMode, selectedType, prismAnchor });
    previewPaths = res.previewPaths;
    previewBlocked = res.previewBlocked;
  }

  function refreshMainPath() {
    const res = BUILD.computePaths();
    liveFlows = res.liveFlows; paths = res.paths; twoWayHexes = res.twoWayHexes;
    beams = TOWERS.rebuildBeams();
    for (const e of enemies) {
      const flow = liveFlows[e.cpIndex];
      if (flow && e.targetKey && !flow.dist.has(e.targetKey) && e.targetKey !== flow.target) e.targetKey = null;
    }
    updateHoverPreview();
    refreshAllUI();
  }

  const buildCtx = {
    PARAMS, spawnParticles, isWaveActive, updateHoverPreview, refreshAllUI, refreshMainPath,
    rebuildBeams: () => { beams = TOWERS.rebuildBeams(); },
    get gold() { return gold; }, set gold(v) { gold = v; },
    get sellMode() { return sellMode; },
    get selectedType() { return selectedType; },
    get selectedKey() { return selectedKey; }, set selectedKey(v) { selectedKey = v; },
    get prismAnchor() { return prismAnchor; }, set prismAnchor(v) { prismAnchor = v; },
  };

  function setTowerType(type) {
    selectedType = type; prismAnchor = null; sellMode = false;
    UI.setTowerBtn(type); UI.setSellBtn(false); updateHoverPreview();
  }
  function setSpeed(spd) { speedMult = spd; UI.setSpeedBtn(spd); }
  function toggleSellMode() { prismAnchor = null; sellMode = !sellMode; UI.setSellBtn(sellMode); updateHoverPreview(); }
  function toggleAutoWave() {
    autoWave = !autoWave; UI.setAutoWaveBtn(autoWave);
    if (autoWave && !isWaveActive() && !gameOver && wave > 0) autoWaveTimer = 0.5;
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr; canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    HEX.resize(window.innerWidth, window.innerHeight);
    DECALS.resizeDecals(window.innerWidth, window.innerHeight, dpr);
  }

  function startWave(isAuto = false) {
    if (gameOver) return;
    if (isWaveActive()) return UI.showToast('Дождитесь окончания текущей волны', true);
    wave++; spawnQueue = Math.round(PARAMS.waveBaseCount * Math.pow(1.15, wave - 1)); spawnTimer = 0.05;
    if (isAuto && wave >= 2) {
      const bonus = 15 + wave * 10; gold += bonus;
      UI.showToast(`Автоволна! Бонус +${bonus}g`, true);
    }
    waveRunning = true; autoWaveTimer = 0; TOWERS.resetWaveStats(); DECALS.fadeDecals();
    AUDIO.play('wave', PARAMS.soundVolume); refreshAllUI();
  }

  function resetGame(newSeed = null) {
    if (newSeed !== null) mapSeed = newSeed;
    gold = 150; timeLeft = PARAMS.runTimeSec; wave = 0; gameOver = false; spawnQueue = 0; waveRunning = false; autoWaveTimer = 0; selectedKey = null; prismAnchor = null;
    enemies.length = 0; projectiles.length = 0; ringPulses.length = 0; trenchWaves.length = 0;
    BUILD.reset();
    for (const p of particles) p.active = false;
    HEX.initGrid(mapSeed, { checkpointCount: PARAMS.checkpointCount, rockRatio: PARAMS.rockRatio });
    HEX.resize(window.innerWidth, window.innerHeight); SWARM.reset(); DECALS.clearDecals(); refreshMainPath();
    UI.showToast(newSeed !== null ? `Новый сид: ${mapSeed} (${HEX.shapeName})` : 'Игра сброшена', true);
  }

  // --- Combat & Simulation ---
  const swarmCtx = {
    hexes, enemies, PARAMS, spawnParticles,
    get wave() { return wave; },
    get liveFlows() { return liveFlows; },
    get twoWayHexes() { return twoWayHexes; },
    markUiDirty: () => { uiDirty = true; },
    addGold: (g) => { gold += g; },
  };
  const damageEnemy = (e, dmg) => SWARM.damageEnemy(e, dmg, swarmCtx);

  function enemyDistRemaining(e) {
    const flow = liveFlows[e.cpIndex];
    let d = flow ? (flow.dist.get(e.currKey) ?? 999) : 0;
    for (let i = e.cpIndex + 1; i < liveFlows.length; i++) d += liveFlows[i].dist.get(liveFlows[i - 1].target) ?? 999;
    return d;
  }

  function update(dt) {
    if (gameOver) return;
    if (isWaveActive()) {
      timeLeft = Math.max(0, timeLeft - dt); uiDirty = true;
      if (timeLeft <= 0) {
        gameOver = true; UI.showToast(`Время вышло! Волн пройдено: ${Math.max(0, wave - 1)}`);
        refreshAllUI(); return;
      }
    }
    if (spawnQueue > 0) {
      const iv = Math.max(0.004, PARAMS.spawnInterval / Math.pow(1.2, Math.max(0, wave - 1)));
      spawnTimer -= dt;
      while (spawnQueue > 0 && spawnTimer <= 0) { SWARM.spawnEnemy(swarmCtx); spawnQueue--; spawnTimer += iv; }
    }

    SWARM.stepSwarm(dt, swarmCtx);
    TOWERS.updateCombat(dt, { enemies, projectiles, beams, ringPulses, trenchWaves, enemyDistRemaining, damageEnemy, spawnParticles, soundVolume: PARAMS.soundVolume, PARAMS });

    for (let i = projectiles.length - 1; i >= 0; i--) {
      const pr = projectiles[i];
      if (pr.kind === 'mortar') {
        if (pr.delay > 0) { pr.delay -= dt; continue; }
        pr.t += dt;
        if (pr.t >= pr.dur) {
          for (const e of enemies) {
            if (!e.dead && Math.hypot(e.x - pr.tx, e.y - pr.ty) <= pr.splashR + e.r) {
              TOWERS.recordDamage(pr.tower, damageEnemy(e, pr.dmg));
            }
          }
          spawnParticles(pr.tx, pr.ty, '#4ade80', 5, 75);
          ringPulses.push({ x: pr.tx, y: pr.ty, r: pr.splashR * 0.3, maxR: pr.splashR, life: 0.18, maxLife: 0.18, color: '#4ade80' });
          projectiles.splice(i, 1);
        }
        continue;
      }
      if (pr.target.dead) { projectiles.splice(i, 1); continue; }
      const dx = pr.target.x - pr.x, dy = pr.target.y - pr.y, d = Math.hypot(dx, dy), step = PARAMS.projSpeed * dt;
      if (d <= step + 6) { spawnParticles(pr.x, pr.y, '#7dd3fc', 3, 60); TOWERS.recordDamage(pr.tower, damageEnemy(pr.target, pr.dmg)); projectiles.splice(i, 1); }
      else { pr.x += (dx / d) * step; pr.y += (dy / d) * step; }
    }

    for (const p of particles) { if (p.active) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94; if ((p.life -= dt) <= 0) p.active = false; } }
    if (waveRunning && !isWaveActive()) {
      waveRunning = false;
      const { changed, refund } = BUILD.commitWaveChanges(PARAMS.sellRefund);
      gold += refund;
      if (changed) { refreshMainPath(); UI.showToast('План строительства применён', true); } else refreshAllUI();
      if (autoWave && !gameOver) autoWaveTimer = 0.5;
    }
  }

  // --- Input & Boot ---
  canvas.addEventListener('mousemove', (e) => {
    const k = pixelToHex(e.clientX, e.clientY), next = hexes.has(k) ? k : null;
    const nextEdge = (selectedType === 'wall' || sellMode) ? HEX.findClosestEdge(e.clientX, e.clientY) : null;
    const edgeChanged = (nextEdge?.edgeKey || null) !== (hoverEdge?.edgeKey || null);
    if (next !== hoverKey || edgeChanged) { hoverKey = next; hoverEdge = nextEdge; updateHoverPreview(); UI.syncHexStats(hoverKey); }
  });
  canvas.addEventListener('mouseleave', () => { hoverKey = null; hoverEdge = null; updateHoverPreview(); UI.syncHexStats(null); });
  canvas.addEventListener('mousedown', (e) => {
    AUDIO.unlock();
    if (!gameOver) BUILD.handleHexClick(pixelToHex(e.clientX, e.clientY), e.button === 2, e.clientX, e.clientY, buildCtx);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const keyMap = { KeyQ: () => setTowerType('turret'), KeyW: () => setTowerType('ring'), KeyE: () => setTowerType('trench'), KeyR: () => setTowerType('prism'), KeyG: () => setTowerType('necro'),
    KeyT: () => setTowerType('wall'), KeyX: toggleSellMode, Digit1: () => setSpeed(1), Digit2: () => setSpeed(2), Digit3: () => setSpeed(3), KeyF: () => setSpeed((speedMult % 3) + 1) };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F1') { e.preventDefault(); UI.toggleDebug(); }
    else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); BUILD.undoLast(buildCtx); }
    else if (e.code === 'Space') { e.preventDefault(); startWave(); }
    else if (e.code === 'Escape') { prismAnchor = null; selectedKey = null; updateHoverPreview(); refreshAllUI(); }
    else if (keyMap[e.code]) keyMap[e.code]();
  });

  UI.bindButtons({
    onTowerType: setTowerType, onSpeed: setSpeed, onUpgrade: (kind) => BUILD.upgradeSelected(kind, buildCtx),
    onSellSelected: () => { if (selectedKey) { BUILD.sellTowerAt(selectedKey, buildCtx); selectedKey = null; refreshAllUI(); } },
    onClosePanel: () => { selectedKey = null; refreshAllUI(); },
    onWave: () => { AUDIO.unlock(); startWave(); }, onAutoWave: () => { AUDIO.unlock(); toggleAutoWave(); },
    onToggleSell: toggleSellMode, onUndo: () => BUILD.undoLast(buildCtx),
    onMute: () => { AUDIO.unlock(); AUDIO.setMuted(!AUDIO.isMuted()); UI.setMuteBtn(AUDIO.isMuted()); },
    onNewSeed: () => resetGame(Math.floor(Math.random() * 90000) + 10000), onReset: () => resetGame(),
  });
  window.addEventListener('resize', resize);
  HEX.initGrid(mapSeed, { checkpointCount: PARAMS.checkpointCount, rockRatio: PARAMS.rockRatio });
  resize(); UI.initTweakPanel(PARAMS, SLIDERS, refreshAllUI); refreshMainPath();
  let lastTime = performance.now(), fps = 60, statsTimer = 0;
  (function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000); lastTime = now;
    if (dt > 0) fps = fps * 0.9 + (1 / dt) * 0.1;
    if (autoWave && !waveRunning && !isWaveActive() && !gameOver && autoWaveTimer > 0 && (autoWaveTimer -= dt * speedMult) <= 0) startWave(true);
    for (let s = 0; s < speedMult; s++) update(dt);
    if (uiDirty) {
      if ((uiTimer -= dt) <= 0) { uiTimer = 0.15; UI.syncHud({ gold, timeLeft, wallCost: BUILD.getWallCost(), wave, mapSeed, paths }); UI.syncHexStats(hoverKey); }
      if ((statsTimer -= dt) <= 0) { statsTimer = 1.0; uiDirty = false; UI.syncTowerPanel(selectedKey, PARAMS.sellRefund, PARAMS); UI.syncStatsPanel(selectedKey, (k) => { selectedKey = k; refreshAllUI(); }); }
    }
    RENDER.frame(ctx, { hoverKey, hoverEdge, selectedKey, selectedType, prismAnchor, previewBlocked, sellMode, paths, previewPaths, pendingWallsAdd: BUILD.pendingWallsAdd, pendingWallsRemove: BUILD.pendingWallsRemove, beams, ringPulses, trenchWaves, enemies, projectiles, particles, PARAMS });
    let activeP = 0; for (const p of particles) if (p.active) activeP++;
    UI.updateDebug({ fps, speedMult, enemiesLen: enemies.length, spawnQueue, projLen: projectiles.length, beamsLen: beams.length, activeP, maxP: MAX_PARTICLES, paths, mapSeed });
    requestAnimationFrame(loop);
  })(lastTime);
})();
