// Hex Grid (Axial Coordinates, pointy-top), Seeded Shapes, Checkpoints & Rocks, BFS Flow-Field
const HEX = (() => {
  const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const SQRT3 = Math.sqrt(3);

  const hexes = new Map();
  const walls = new Set();
  let spawnKey = '', goalKey = '', checkpoints = [], portals = [], shapeName = 'standard';
  let hexSize = 34, originX = 0, originY = 0;
  let minNX = 0, maxNX = 1, minNY = 0, maxNY = 1;

  const keyOf = (q, r) => `${q},${r}`;
  const edgeKey = (k1, k2) => (k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`);

  function seededRand(seed) {
    let s = (seed >>> 0) || 1;
    s ^= s >>> 16; s = Math.imul(s, 0x85ebca6b);
    s ^= s >>> 13; s = Math.imul(s, 0xc2b2ae35);
    s = ((s ^ (s >>> 16)) >>> 0) || 1;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }

  function addRect(cols, rows, cutoutFn = null) {
    for (let row = 0; row < rows; row++) {
      const qOff = -Math.floor(row / 2);
      for (let col = 0; col < cols; col++) {
        if (cutoutFn && cutoutFn(col, row, cols, rows)) continue;
        hexes.set(keyOf(col + qOff, row), { q: col + qOff, r: row, tower: null, rock: false, corpses: 0, dmgTaken: 0 });
      }
    }
  }

  function addHexagon(radius, holeRadius = 0) {
    for (let q = -radius; q <= radius; q++) {
      const r1 = Math.max(-radius, -q - radius), r2 = Math.min(radius, -q + radius);
      for (let r = r1; r <= r2; r++) {
        if (holeRadius > 0 && hexDist({ q, r }, { q: 0, r: 0 }) <= holeRadius) continue;
        hexes.set(keyOf(q, r), { q, r, tower: null, rock: false, corpses: 0, dmgTaken: 0 });
      }
    }
  }

  function hexDist(a, b) {
    const dq = a.q - b.q, dr = a.r - b.r;
    return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
  }

  function isChainConnected(stops) {
    for (let i = 0; i < stops.length - 1; i++) {
      const f = computeFlowField(stops[i + 1], (nk, nh) => !!nh.rock || !!nh.tower);
      if (!f.dist.has(stops[i])) return false;
    }
    return true;
  }

  function initGrid(mapSeed = 1337, opts = {}) {
    hexes.clear(); walls.clear();
    const rng = seededRand(mapSeed);
    const shapes = ['compact', 'standard', 'corridor', 'hexagon', 'notched', 'donut', 'bridges'];
    shapeName = shapes.includes(opts.shape) ? opts.shape : shapes[Math.floor(rng() * shapes.length)];

    if (shapeName === 'compact') addRect(9, 7);
    else if (shapeName === 'standard') addRect(13, 9);
    else if (shapeName === 'corridor') addRect(16, 7);
    else if (shapeName === 'hexagon') addHexagon(5);
    else if (shapeName === 'donut') addHexagon(6, 2);
    else if (shapeName === 'bridges') addRect(14, 9, (c, r) => (c === 6 || c === 7) && r !== 1 && r !== 4 && r !== 7);
    else addRect(13, 9, (c, r, cols, rows) => (c <= 1 || c >= cols - 2) && (r === 0 || r === rows - 1));

    minNX = Infinity; maxNX = -Infinity; minNY = Infinity; maxNY = -Infinity;
    const allKeys = [];
    for (const [k, h] of hexes) {
      allKeys.push(k);
      const nx = SQRT3 * (h.q + h.r / 2), ny = 1.5 * h.r;
      if (nx < minNX) minNX = nx; if (nx > maxNX) maxNX = nx;
      if (ny < minNY) minNY = ny; if (ny > maxNY) maxNY = ny;
    }

    // Spawn & Goal on opposite sides
    const sortedX = [...allKeys].sort((ka, kb) => {
      const ha = hexes.get(ka), hb = hexes.get(kb);
      return (ha.q + ha.r / 2) - (hb.q + hb.r / 2);
    });
    const leftPool = sortedX.slice(0, Math.max(3, Math.floor(sortedX.length * 0.16)));
    const rightPool = sortedX.slice(-Math.max(3, Math.floor(sortedX.length * 0.16)));
    spawnKey = leftPool[Math.floor(rng() * leftPool.length)];
    const validRight = rightPool.filter((k) => hexDist(hexes.get(spawnKey), hexes.get(k)) >= 3);
    goalKey = (validRight.length ? validRight : rightPool)[Math.floor(rng() * (validRight.length || rightPool.length))];

    // 1..4 Checkpoints (only != Spawn/Goal & each other; edge walls can separate adjacent CPs)
    const cpCount = opts.checkpointCount > 0 ? Math.min(4, opts.checkpointCount) : (1 + Math.floor(rng() * 4));
    const taken = new Set([spawnKey, goalKey]);
    checkpoints = [];
    const sh = hexes.get(spawnKey), gh = hexes.get(goalKey);
    for (let i = 0; i < cpCount; i++) {
      const pool = allKeys.filter((k) => !taken.has(k) && hexDist(hexes.get(k), sh) >= 2 && hexDist(hexes.get(k), gh) >= 2);
      const src = pool.length ? pool : allKeys.filter((k) => !taken.has(k));
      if (!src.length) break;
      const pick = src[Math.floor(rng() * src.length)];
      checkpoints.push(pick); taken.add(pick);
    }

    // 0..2 One-time Portal Pairs (IN -> OUT), ignored by BFS
    portals = [];
    const portalCount = [0, 1, 1, 2, 2][Math.floor(rng() * 5)];
    for (let id = 0; id < portalCount; id++) {
      const avail = allKeys.filter((k) => !taken.has(k));
      if (avail.length < 2) break;
      const inKey = avail[Math.floor(rng() * avail.length)];
      taken.add(inKey);
      const inh = hexes.get(inKey);
      const outPool = avail.filter((k) => k !== inKey && hexDist(inh, hexes.get(k)) >= 3);
      const fbOut = avail.filter((k) => k !== inKey);
      const outSrc = outPool.length ? outPool : fbOut;
      const outKey = outSrc[Math.floor(rng() * outSrc.length)];
      taken.add(outKey);
      portals.push({ id, inKey, outKey });
    }

    // Seeded 1-, 2-, and 3-hex Rock Formations with BFS connectivity validator
    const ROCK_SHAPES = [
      [[0, 0]],
      [[0, 0], [1, 0]],
      [[0, 0], [1, 0], [2, 0]],
      [[0, 0], [1, 0], [1, 1]],
      [[0, 0], [1, 0], [0, 1]],
    ];
    const rotateAxial = (q, r, steps) => {
      let x = q, y = r;
      for (let s = 0; s < steps; s++) { const nx = -y, ny = x + y; x = nx; y = ny; }
      return [x, y];
    };

    const rockRatio = opts.rockRatio ?? 0.10;
    const freeKeys = allKeys.filter((k) => !taken.has(k));
    for (let i = freeKeys.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [freeKeys[i], freeKeys[j]] = [freeKeys[j], freeKeys[i]];
    }
    const targetRocks = Math.floor(allKeys.length * rockRatio);
    const stops = [spawnKey, ...checkpoints, goalKey];
    const openDeg = (k) => {
      const hx = hexes.get(k); if (!hx) return 0;
      let c = 0;
      for (const [dq, dr] of DIRS) { const nh = hexes.get(keyOf(hx.q + dq, hx.r + dr)); if (nh && !nh.rock) c++; }
      return c;
    };
    const isValidLayout = () => {
      if (!isChainConnected(stops)) return false;
      if (shapeName === 'donut') {
        if (!computeFlowField(goalKey, (nk, nh) => !!nh.rock || (nh.q === 0 && nh.r < 0)).dist.has(spawnKey)) return false;
        if (!computeFlowField(goalKey, (nk, nh) => !!nh.rock || (nh.q === 0 && nh.r > 0)).dist.has(spawnKey)) return false;
      } else if (shapeName === 'bridges') {
        for (const br of [1, 4, 7]) {
          const blockOther = (nk, nh) => {
            if (nh.rock) return true;
            const col = nh.q + Math.floor(nh.r / 2);
            return (col === 6 || col === 7) && nh.r !== br;
          };
          if (!computeFlowField(goalKey, blockOther).dist.has(spawnKey)) return false;
        }
      }
      if (!portals.length) return true;
      const { dist } = computeFlowField(spawnKey, (nk, nh) => !!nh.rock || !!nh.tower);
      for (const pr of portals) {
        if (!dist.has(pr.inKey) || !dist.has(pr.outKey)) return false;
        if (openDeg(pr.inKey) < 2 || openDeg(pr.outKey) < 2) return false;
      }
      return true;
    };
    let placed = 0;
    for (const anchorKey of freeKeys) {
      if (placed >= targetRocks) break;
      const anchor = hexes.get(anchorKey);
      if (anchor.rock) continue;
      const shape = ROCK_SHAPES[Math.floor(rng() * ROCK_SHAPES.length)];
      const rot = Math.floor(rng() * 6);
      const group = [];
      let valid = true;
      for (const [dq, dr] of shape) {
        const [rq, rr] = rotateAxial(dq, dr, rot);
        const gk = keyOf(anchor.q + rq, anchor.r + rr);
        const ghx = hexes.get(gk);
        if (!ghx || ghx.rock || taken.has(gk)) { valid = false; break; }
        group.push(ghx);
      }
      if (!valid || placed + group.length > targetRocks + 1) continue;
      for (const ghx of group) ghx.rock = true;
      if (isValidLayout()) placed += group.length;
      else for (const ghx of group) ghx.rock = false;
    }
  }

  function resize(w, h) {
    const usableW = Math.max(200, w - 90), usableH = Math.max(200, h - 140);
    const spanX = (maxNX - minNX) + SQRT3, spanY = (maxNY - minNY) + 2;
    hexSize = Math.max(16, Math.min(usableW / spanX, usableH / spanY, 44));
    originX = w / 2 - ((minNX + maxNX) / 2) * hexSize;
    originY = (h + 24) / 2 - ((minNY + maxNY) / 2) * hexSize;
  }

  function hexToPixel(q, r) {
    return { x: originX + hexSize * SQRT3 * (q + r / 2), y: originY + hexSize * 1.5 * r };
  }

  function pixelToHex(px, py) {
    const x = px - originX, y = py - originY;
    const qf = ((SQRT3 / 3) * x - (1 / 3) * y) / hexSize, rf = ((2 / 3) * y) / hexSize;
    let q = Math.round(qf), r = Math.round(rf), s = Math.round(-qf - rf);
    const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - (-qf - rf));
    if (dq > dr && dq > ds) q = -r - s;
    else if (dr > ds) r = -q - s;
    return keyOf(q, r);
  }

  function edgeEndpoints(k1, k2) {
    const h1 = hexes.get(k1), h2 = hexes.get(k2);
    if (!h1 || !h2) return null;
    const p1 = hexToPixel(h1.q, h1.r), p2 = hexToPixel(h2.q, h2.r);
    const mx = (p1.x + p2.x) * 0.5, my = (p1.y + p2.y) * 0.5;
    const dx = p2.x - p1.x, dy = p2.y - p1.y, d = Math.hypot(dx, dy) || 1;
    const nx = (-dy / d) * hexSize * 0.5, ny = (dx / d) * hexSize * 0.5;
    return { ax: mx - nx, ay: my - ny, bx: mx + nx, by: my + ny };
  }

  function findClosestEdge(px, py) {
    const k1 = pixelToHex(px, py), h1 = hexes.get(k1);
    if (!h1) return null;
    let best = null, bestD = hexSize * 0.36;
    for (const [dq, dr] of DIRS) {
      const k2 = keyOf(h1.q + dq, h1.r + dr);
      if (!hexes.has(k2)) continue;
      const ep = edgeEndpoints(k1, k2), vx = ep.bx - ep.ax, vy = ep.by - ep.ay, l2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((px - ep.ax) * vx + (py - ep.ay) * vy) / l2));
      const d = Math.hypot(px - (ep.ax + t * vx), py - (ep.ay + t * vy));
      if (d < bestD) { bestD = d; best = { edgeKey: edgeKey(k1, k2), k1, k2, ...ep }; }
    }
    return best;
  }

  function computeFlowField(targetKey, isBlockedFn = null, isWallFn = null) {
    const dist = new Map(), nextMap = new Map(), queue = [targetKey];
    dist.set(targetKey, 0);
    for (let i = 0; i < queue.length; i++) {
      const currKey = queue[i], curr = hexes.get(currKey), d = dist.get(currKey);
      for (const [dq, dr] of DIRS) {
        const nk = keyOf(curr.q + dq, curr.r + dr), nh = hexes.get(nk);
        if (!nh || dist.has(nk)) continue;
        if (isBlockedFn ? isBlockedFn(nk, nh) : (!!nh.rock || !!nh.tower)) continue;
        if (isWallFn ? isWallFn(currKey, nk) : walls.has(edgeKey(currKey, nk))) continue;
        dist.set(nk, d + 1); nextMap.set(nk, currKey); queue.push(nk);
      }
    }
    return { dist, nextMap };
  }

  function extractPath(nextMap, startKey, targetKey) {
    if (!nextMap.has(startKey) && startKey !== targetKey) return null;
    const path = [startKey];
    let curr = startKey;
    while (curr !== targetKey) { curr = nextMap.get(curr); if (!curr) return null; path.push(curr); }
    return path;
  }

  function isSpecial(k) {
    const h = hexes.get(k);
    if (!h || h.rock || k === spawnKey || k === goalKey || checkpoints.includes(k)) return true;
    return portals.some((p) => p.inKey === k || p.outKey === k);
  }

  return {
    DIRS, SQRT3, hexes, walls,
    get spawnKey() { return spawnKey; },
    get checkpoints() { return checkpoints; },
    get portals() { return portals; },
    get goalKey() { return goalKey; },
    get shapeName() { return shapeName; },
    get hexSize() { return hexSize; },
    keyOf, edgeKey, edgeEndpoints, findClosestEdge, hexDist, isSpecial, initGrid, resize, hexToPixel, pixelToHex, computeFlowField, extractPath,
  };
})();
