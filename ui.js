// DOM UI, HUD, Tower Inspector, Stats Panel, Tweak Panel & Debug Overlay
const UI = (() => {
  const $ = (id) => document.getElementById(id);
  let toastTimer = null;
  let debugVisible = false;

  /** Show a temporary toast notification. */
  function showToast(msg, isInfo = false) {
    const el = $('toast');
    el.textContent = msg;
    el.className = `toast show${isInfo ? ' info' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  /** Sync top HUD counters (gold, time, wave, seed, path length, wall cost). */
  function syncHud({ gold, timeLeft, wave, mapSeed, paths, wallCost }) {
    $('ui-gold').textContent = TOWERS.fmtNum(gold);
    const sec = Math.max(0, Math.ceil(timeLeft)), mm = String(Math.floor(sec / 60)).padStart(2, '0'), ss = String(sec % 60).padStart(2, '0');
    const timeEl = $('ui-time');
    timeEl.textContent = `${mm}:${ss}`;
    timeEl.parentElement.classList.toggle('low', timeLeft < 30);
    $('ui-wave').textContent = wave;
    $('ui-seed').textContent = mapSeed;
    $('ui-path').textContent = paths.reduce((s, seg) => s + (seg.length > 1 ? seg.length - 1 : 0), 0) || '∞';
    const wb = document.querySelector('[data-type="wall"]');
    if (wb && wallCost !== undefined) wb.textContent = `Стена ${TOWERS.fmtNum(wallCost)}g [T]`;
  }

  /** Sync selected tower upgrade/stats panel. */
  function syncTowerPanel(selectedKey, sellRefund, PARAMS) {
    const panel = $('tower-panel');
    const h = selectedKey ? HEX.hexes.get(selectedKey) : null;
    if (!h || !h.tower) { panel.classList.remove('visible'); return false; }
    const t = h.tower, def = TOWERS.CATALOG[t.type], isPrism = t.type === 'prism', isTrench = t.type === 'trench', isNecro = t.type === 'necro';
    const dmgCost = TOWERS.upgradeCost(t, 'dmg'), rateCost = TOWERS.upgradeCost(t, 'rate');
    $('tp-title').textContent = `${def.name} (влож. ${t.spent}g)`;
    $('tp-dmg-lbl').textContent = isPrism ? `Урон/с: ${TOWERS.effDmg(t)} (ур.${t.dmgLvl})` : `Урон: ${TOWERS.effDmg(t)} (ур.${t.dmgLvl})`;
    $('tp-rate-lbl').textContent = isPrism ? `Множ.: +${t.rateLvl * 15}% (ур.${t.rateLvl})`
      : isTrench ? `Шир/Дл: ${Math.round(TOWERS.effWidth(t) * 100)}% / ${TOWERS.effLength(t)} (ур.${t.rateLvl})`
      : isNecro ? `Сплеш: +${t.rateLvl * 8}% (залп ${TOWERS.effVolley(t, selectedKey, PARAMS)})`
      : `Скор.: ${TOWERS.effRate(t)}/с (ур.${t.rateLvl})`;
    $('tp-up-dmg').textContent = `+Урон (${dmgCost}g)`;
    $('tp-up-rate').textContent = `${isPrism ? '+Мощь' : isTrench ? '+Волна' : isNecro ? '+Сплеш' : '+Скор.'} (${rateCost}g)`;
    $('tp-sell').textContent = `Продать (+${Math.floor(t.spent * sellRefund)}g)`;
    const ph = isPrism && t.partnerKey ? HEX.hexes.get(t.partnerKey)?.tower : null;
    const fmt = TOWERS.fmtNum;
    const wDmg = t.waveDmg + (ph ? ph.waveDmg : 0), tDmg = t.totalDmg + (ph ? ph.totalDmg : 0);
    $('tp-stats').textContent = `Урон: ${fmt(wDmg)} / ${fmt(tDmg)} (${(tDmg / Math.max(1, t.spent)).toFixed(1)}/g)`;
    panel.classList.add('visible');
    return true;
  }

  /** Sync collapsible per-tower damage leaderboard. */
  function syncStatsPanel(selectedKey, onSelectFn) {
    TOWERS.renderStatsList($('stats-body'), selectedKey, onSelectFn);
  }

  /** Sync hovered hex inspector (corpses & damage taken). */
  function syncHexStats(hoverKey) {
    const el = $('hex-stats'), h = hoverKey ? HEX.hexes.get(hoverKey) : null;
    if (!h) { el.classList.remove('visible'); return; }
    el.textContent = `Гекс: трупов ${TOWERS.fmtNum(h.corpses)} • получено урона ${TOWERS.fmtNum(h.dmgTaken)}`;
    el.classList.add('visible');
  }

  function setTowerBtn(type) {
    document.querySelectorAll('.tower-btn').forEach((b) => b.classList.toggle('on', b.dataset.type === type));
  }
  function setSpeedBtn(spd) {
    document.querySelectorAll('.speed-btn').forEach((b) => b.classList.toggle('on', Number(b.dataset.spd) === spd));
  }
  function setSellBtn(active) { $('btn-sell').classList.toggle('active', active); }
  function setAutoWaveBtn(active) {
    const btn = $('btn-autowave');
    btn.textContent = `Автоволна: ${active ? 'ВКЛ' : 'ВЫКЛ'}`;
    btn.classList.add('speed-btn'); btn.classList.toggle('on', active);
  }
  function setMuteBtn(muted) { $('btn-mute').textContent = muted ? '🔇' : '🔊'; }

  /** Build live parameter sliders in the collapsible Tweak Panel. */
  function initTweakPanel(PARAMS, SLIDERS, onChange) {
    const body = $('tweak-body'), copyBtn = $('btn-copy-params');
    $('tweak-details').addEventListener('keydown', (e) => e.stopPropagation());
    for (const [key, label, min, max, step] of SLIDERS) {
      const row = document.createElement('div'), lbl = document.createElement('label');
      const valSpan = document.createElement('span'), input = document.createElement('input');
      row.className = 'tweak-row'; valSpan.className = 'val'; valSpan.textContent = PARAMS[key];
      lbl.textContent = label; lbl.appendChild(valSpan);
      input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = PARAMS[key];
      input.addEventListener('input', () => { PARAMS[key] = parseFloat(input.value); valSpan.textContent = PARAMS[key]; if (onChange) onChange(); });
      row.append(lbl, input); body.insertBefore(row, copyBtn);
    }
    copyBtn.addEventListener('click', () => {
      navigator.clipboard?.writeText(JSON.stringify(PARAMS, null, 2));
      showToast('PARAMS скопированы в буфер!', true);
    });
  }

  function toggleDebug() {
    debugVisible = !debugVisible;
    $('debug-overlay').classList.toggle('visible', debugVisible);
  }

  function updateDebug({ fps, speedMult, enemiesLen, spawnQueue, projLen, beamsLen, activeP, maxP, paths, mapSeed }) {
    if (!debugVisible) return;
    const pLen = paths.length ? paths.map((s) => Math.max(0, s.length - 1)).join('+') : 'BLOCKED';
    $('debug-overlay').innerHTML = `FPS: ${fps.toFixed(0)} (${speedMult}x)<br>Enemies: ${enemiesLen} (Q:${spawnQueue})<br>` +
      `Proj: ${projLen} | Beams: ${beamsLen} | P: ${activeP}/${maxP}<br>Path: ${pLen} | ${HEX.shapeName} #${mapSeed}`;
  }

  /** Wire HUD and tower-panel buttons to game callbacks. */
  function bindButtons(h) {
    const onBtn = (id, fn) => $(id).addEventListener('click', (e) => { e.target.blur(); fn(e); });
    document.querySelectorAll('.tower-btn').forEach((b) => b.addEventListener('click', (e) => { e.target.blur(); h.onTowerType(b.dataset.type); }));
    document.querySelectorAll('.speed-btn').forEach((b) => b.addEventListener('click', (e) => { e.target.blur(); h.onSpeed(Number(b.dataset.spd)); }));
    onBtn('tp-up-dmg', () => h.onUpgrade('dmg'));
    onBtn('tp-up-rate', () => h.onUpgrade('rate'));
    onBtn('tp-sell', h.onSellSelected);
    onBtn('tp-close', h.onClosePanel);
    onBtn('btn-wave', h.onWave);
    onBtn('btn-autowave', h.onAutoWave);
    onBtn('btn-sell', h.onToggleSell);
    onBtn('btn-undo', h.onUndo);
    onBtn('btn-mute', h.onMute);
    onBtn('btn-seed', h.onNewSeed);
    onBtn('btn-reset', h.onReset);
  }

  return {
    showToast, syncHud, syncTowerPanel, syncStatsPanel, syncHexStats,
    setTowerBtn, setSpeedBtn, setSellBtn, setAutoWaveBtn, setMuteBtn,
    initTweakPanel, toggleDebug, updateDebug, bindButtons,
  };
})();
