// The map view of the coins page: every type as a node, gathered around its
// country (and countries around their region), quiet until opened.
// No library. A small spring simulation decides where things go, but it runs out of
// sight, to completion, in one go (solve()); what you see is each node gliding from where
// it was to where it belongs on an eased curve (tween()). That is what makes it smooth:
// no jostling, no slow crawl at the end, and the same short motion on every phone.
//
// Levels: region anchor (unlabelled) → country hub → (sub-group for big countries) → type.
// Under "by decade" the hubs are decades laid out left to right instead.

const NS = 'http://www.w3.org/2000/svg';
const SPLIT = 25;          // a country with more types than this opens into sub-groups first
const CELL = 90;           // spatial grid: nodes only push against near neighbours
const THRESHOLD = 4;       // px a press may wander and still count as a click
const MAXV = 12;           // px per frame: the fastest anything may move (in the solver)
const GROW = 1.3;
// Phones lift a node with a held finger (a swipe scrolls); a mouse just drags.
const dragHint = matchMedia('(hover: none)').matches ? 'Press and hold to drag one around.' : 'Drag anything around.';          // an open country is drawn this much bigger, its contents around it
const HOLD = 260;          // ms a finger must rest on a node before it lifts to be dragged
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Easing: out (decelerate), back (a small overshoot, like a spring), in (accelerate away).
const out = (p) => 1 - (1 - p) ** 3;
const back = (p) => 1 + 2.4 * (p - 1) ** 3 + 1.4 * (p - 1) ** 2;
const inn = (p) => p * p;
// Where each region gathers, as a fraction of the stage: roughly its place on a world map,
// so the layout explains itself (Americas west, Europe north, Asia east, Oceania south-east).
const REGION_AT = {
  'Americas': [0.10, 0.42], 'Europe': [0.34, 0.16], 'Africa': [0.30, 0.72], 'Middle East': [0.48, 0.42],
  'South Asia': [0.62, 0.62], 'East Asia': [0.84, 0.18], 'Southeast Asia': [0.80, 0.52], 'Oceania': [0.86, 0.86],
};
// The same map, taller, for portrait screens (phones).
const REGION_AT_TALL = {
  'Europe': [0.30, 0.10], 'Americas': [0.14, 0.34], 'Middle East': [0.42, 0.34], 'Africa': [0.22, 0.60],
  'East Asia': [0.80, 0.16], 'South Asia': [0.50, 0.62], 'Southeast Asia': [0.80, 0.50], 'Oceania': [0.76, 0.88],
};
const REGIONS = Object.keys(REGION_AT);
// Long names take a lot of room on a phone; these short forms are universally read.
const SHORT_NAMES = { 'United Arab Emirates': 'UAE', 'United Kingdom': 'UK', 'United States': 'USA', 'European Union': 'EU', 'New Zealand': 'NZ' };

export function mountMap(root, { pieceUrl, total, esc, plural, pieces, decade, span, picture }) {
  root.innerHTML = `
    <p class="map-key dim"></p>
    <div class="stage"><svg aria-label="Map of the collection"><g class="regions"></g><g class="edges"></g><g class="nodes"></g></svg></div>
    <aside class="panel" aria-live="polite"></aside>`;
  const svg = root.querySelector('svg');
  const [gRegions, gEdges, gNodes] = svg.children;
  const panel = root.querySelector('.panel');

  // Start from the real size so the first layout already fits the screen.
  let { width: W, height: H } = svg.getBoundingClientRect();
  W ||= 800; H ||= 600;
  let group = 'country', items = [], frame = 0, drag = null, selected = null, anim = null;
  // Nodes shrink on small screens (a phone is ~0.6 of a laptop), never grow past 1.
  const scale = () => Math.max(0.6, Math.min(1, Math.min(W, H) / 700));
  let hubs = [], subs = [], nodes = new Map(), hubCount = 1;
  const open = new Set();

  // ---------------------------------------------------------- build
  function show(list, by) {
    items = list; group = by; open.clear(); selected = null;
    gNodes.replaceChildren(); gEdges.replaceChildren();
    nodes = new Map();

    const keyOf = by === 'country' ? (e) => e.country : decade;
    const groups = Map.groupBy(items, keyOf);
    const names = [...groups.keys()].sort(by === 'country'
      ? (a, b) => pieces(groups.get(b)) - pieces(groups.get(a)) || a.localeCompare(b)
      : (a, b) => (a === 'Undated') - (b === 'Undated') || a.localeCompare(b));

    subs = [];
    hubCount = names.length;
    hubs = names.map((name, i) => {
      const list = groups.get(name);
      const h = node({ id: `hub:${name}`, kind: 'hub', name, items: list, i, r: (10 + Math.sqrt(pieces(list)) * 2.6) * scale() });
      const a = regionAnchor(list[0].region);
      Object.assign(h, { x: a.x + (Math.random() - 0.5) * 60, y: a.y + (Math.random() - 0.5) * 60 });

      // Big countries open into sub-groups (era, or coins / notes) before their pieces.
      const split = by === 'country' && list.length > SPLIT;
      const parents = split
        ? [...Map.groupBy(list, (e) => e.era ?? (e.kind === 'note' ? 'Notes' : 'Coins'))].map(([sname, slist]) => {
            const s = node({ id: `sub:${name}:${sname}`, kind: 'sub', name: sname, items: slist, parent: h, x: h.x, y: h.y, r: (8 + Math.sqrt(pieces(slist)) * 2) * scale() });
            subs.push(s);
            return [s, slist];
          })
        : [[h, list]];
      for (const [p, plist] of parents) for (const e of plist) node({ id: e.id, kind: 'type', e, parent: p, x: h.x, y: h.y, r: (4 + 2.2 * Math.sqrt(e.count)) * scale() });
      return h;
    });

    layoutHomes();   // also places each country at its home
    drawRegions();
    // How to read the map, in plain sentences, so the arrangement explains itself.
    root.querySelector('.map-key').innerHTML = (by === 'country'
      ? 'Countries sit roughly where they are on a world map, grouped by region. The bigger the circle, the more pieces. '
      : 'Decades run left to right. The bigger the circle, the more pieces. ')
      + `Inside, ○ is a coin and ▭ a note.<br>Tap a ${by === 'country' ? 'country' : 'decade'} to open it, tap anywhere else to close. ${dragHint}`;
    draw();
    showPanel();
    // Entrance: everything is solved in place, then the countries pop up in a sweep from
    // west to east, like the map being drawn.
    solve();
    for (const n of live()) Object.assign(n, { fx: n.tx, fy: n.ty, fs: 0, ts: 1, delay: (n.tx / W) * 380 });
    tween(live(), 460, back);
    paint();
  }

  function node(n) {
    Object.assign(n, { vx: 0, vy: 0, s: 1 });
    nodes.set(n.id, n);
    return n;
  }

  // ---------------------------------------------------------- layout
  function regionAnchor(name) {
    const [fx, fy] = (H > W * 1.2 ? REGION_AT_TALL : REGION_AT)[name] ?? [0.5, 0.5];   // unknown region: middle
    return { x: W * fx, y: H * fy };
  }
  // ---- Packed layout ("by country"): each region's countries sit in tidy rows under the
  // region's name, around the region's place on the world map. Regions are pushed apart until
  // none overlap; if they need more height than the stage has, the stage grows.
  // Hubs spring to these homes, so dragging works and everything settles back cleanly.
  let homes = new Map(), boxes = [], baseH = 0;
  const CHAR = 6.6, GAP = 14, TITLE = 22;   // 11px mono label width per character; spacing; region-name row
  function layoutHomes() {
    homes = new Map(); boxes = [];
    if (group !== 'country') return;
    // Measure the stage at its natural (CSS) height, before any growing from a previous layout.
    const stage = root.querySelector('.stage');
    stage.style.height = '';
    const box = svg.getBoundingClientRect();
    if (box.width) { W = box.width; baseH = box.height; } else baseH = H;
    const tall = baseH > W * 1.2;
    const maxRow = Math.min(W - 8, Math.max(W * (tall ? 0.62 : 0.3), 140));
    for (const r of REGIONS) {
      const mine = hubs.filter((h) => h.items[0].region === r);   // biggest first
      if (!mine.length) continue;
      // Each country's cell is at least 44px wide so neighbouring tap areas never overlap.
      const cells = mine.map((h) => ({ h, w: Math.max(2 * h.r, label(h).length * CHAR, 44) + GAP, ht: 2 * h.r + 26 }));
      const rows = [[]];
      for (const c of cells) {
        const row = rows[rows.length - 1];
        if (row.length && row.reduce((s, x) => s + x.w, 0) + c.w > maxRow) rows.push([c]); else row.push(c);
      }
      const [fx, fy] = (tall ? REGION_AT_TALL : REGION_AT)[r];
      boxes.push({ r, rows, cx: W * fx, cy: baseH * fy, fx, fy,
        w: Math.max(...rows.map((row) => row.reduce((s, x) => s + x.w, 0)), r.length * 8.4 + 12),
        h: TITLE + rows.reduce((s, row) => s + Math.max(...row.map((x) => x.ht)), 0) });
    }
    // Push overlapping regions apart along the shorter overlap; keep them inside the sides and top.
    for (let pass = 0; pass < 300; pass++) {
      let moved = false;
      for (const a of boxes) for (const b of boxes) {
        if (a === b) continue;
        const ox = (a.w + b.w) / 2 + 14 - Math.abs(a.cx - b.cx), oy = (a.h + b.h) / 2 + 10 - Math.abs(a.cy - b.cy);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        // Sideways while that can work; after 100 passes (regions pinned against the sides) go
        // vertical, which always converges because the stage can grow downwards.
        // Push in the direction of their places on the world map, so west stays west of east
        // and north stays above south however much they have to move.
        if (ox < oy && pass < 100) { const d = Math.sign(a.fx - b.fx) || Math.sign(a.cx - b.cx) || 1; a.cx += d * ox / 2; b.cx -= d * ox / 2; }
        else { const d = Math.sign(a.fy - b.fy) || Math.sign(a.cy - b.cy) || 1; a.cy += d * oy / 2; b.cy -= d * oy / 2; }
      }
      for (const b of boxes) {
        b.cx = Math.min(W - b.w / 2 - 4, Math.max(b.w / 2 + 4, b.cx));
        b.cy = Math.max(b.h / 2 + 4, b.cy);
      }
      if (!moved) break;
    }
    const need = Math.ceil(Math.max(...boxes.map((b) => b.cy + b.h / 2)) + 8);
    stage.style.height = need > baseH ? `${need}px` : '';   // grow only when the map needs it
    // The solver needs the new height now (the ResizeObserver only reports it a frame later),
    // or it would squeeze the lower regions into the old one.
    H = Math.max(baseH, need);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    for (const b of boxes) {
      let y = b.cy - b.h / 2 + TITLE;   // rows of countries under the region's name
      for (const row of b.rows) {
        let x = b.cx - row.reduce((s, c) => s + c.w, 0) / 2;
        for (const c of row) { homes.set(c.h.id, { x: x + c.w / 2, y: y + c.h.r + 2 }); x += c.w; }
        y += Math.max(...row.map((c) => c.ht));
      }
    }
    // Countries go straight to their places (no drifting across the map after a resize).
    for (const h of hubs) if (drag?.node !== h && homes.has(h.id)) Object.assign(h, homes.get(h.id), { vx: 0, vy: 0 });
  }

  function anchor(h) {
    if (group === 'country') return homes.get(h.id) ?? regionAnchor(h.items[0].region);
    return { x: W * (0.08 + 0.84 * (h.i / Math.max(1, hubCount - 1))), y: H / 2 };
  }

  const isOpen = (n) => open.has(n.id);
  // Size on screen: an open country grows (GROW); everything else is its own size.
  const grow = (n) => (n.kind === 'hub' && open.has(n.id) ? GROW : 1);
  const R = (n) => n.r * grow(n);
  function shown(n) {
    if (n.kind === 'hub') return true;
    if (n.kind === 'sub') return isOpen(n.parent);
    return n.parent.kind === 'sub' ? isOpen(n.parent.parent) && isOpen(n.parent) : isOpen(n.parent);
  }
  const visible = () => [...nodes.values()].filter(shown);

  // ---------------------------------------------------------- physics
  // A hub's personal space: its circle, or half its label's width if that is wider
  // (11px mono ≈ 6.6px a character).
  const label = (h) => (W < 520 && SHORT_NAMES[h.name]) || h.name;   // what is written under a hub
  const room = (h) => Math.max(h.r, label(h).length * 3.3);
  const reach = (s) => Math.max(s.r, s.name.length * 3.3, 22);   // a sub-group's half-width incl. its name
  const TAP = 20;   // a coin's tap radius: 40px targets

  // Springs pull nodes to their parent (hubs to their anchor), nearby pairs
  // push apart, velocity is damped. The loop sleeps once nothing moves.
  function step(vis = visible()) {
    for (const h of hubs) {
      const a = anchor(h), k = group === 'country' ? 0.08 : 0.02;
      h.vx += (a.x - h.x) * k; h.vy += (a.y - h.y) * k;
    }
    for (const n of vis) {
      if (n.kind === 'hub') continue;
      const p = n.parent, dx = n.x - p.x, dy = n.y - p.y, d = Math.hypot(dx, dy) || 1;
      const f = (d - (R(p) + n.r + 10 + Math.sqrt(p.items.length) * 6)) * 0.03;
      n.vx -= (dx / d) * f; n.vy -= (dy / d) * f;
    }
    // Spatial grid with numeric keys (string keys were most of the solver's time).
    const grid = new Map(), key = (cx, cy) => cx * 4096 + cy;
    for (const n of vis) {
      const k = key(Math.floor(n.x / CELL), Math.floor(n.y / CELL));
      (grid.get(k) ?? grid.set(k, []).get(k)).push(n);
    }
    for (const n of vis) {
      const cx = Math.floor(n.x / CELL), cy = Math.floor(n.y / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const cell = grid.get(key(cx + i, cy + j));
        if (cell) for (const m of cell) {
          if (m === n) continue;
          const dx = n.x - m.x, dy = n.y - m.y, d = Math.max(Math.hypot(dx, dy), 1);
          if (group === 'country' && n.kind === 'hub' && m.kind === 'hub') continue;   // packed: homes never overlap
          // An open country's contents only keep clear of each other and their own country,
          // so they settle quickly instead of jostling with the neighbours.
          if (n.kind !== 'hub' && m.kind === 'hub' && m !== topOf(n)) continue;
          if (n.kind === 'hub' && m.kind !== 'hub' && n !== topOf(m)) continue;
          const min = n.kind === 'hub' && m.kind === 'hub'
            ? room(n) + room(m) + 12   // decades: keep their names apart, not just their circles
            : n.kind === 'sub' && m.kind === 'sub'
              ? reach(n) + reach(m) + 6  // sub-groups: their names and tap areas never overlap
              : n.kind === 'type' && m.kind === 'type'
                ? 2 * TAP + 2            // coins: 40px tap areas never overlap
                : R(n) + R(m) + 4;
          if (d < CELL) {
            const f = Math.min(40 / (d * d) + (d < min ? (min - d) * 0.1 : 0), 3); // capped: no flinging
            n.vx += (dx / d) * f; n.vy += (dy / d) * f;
          }
        }
      }
    }
    let moved = 0;   // the largest on-screen movement this frame
    for (const n of vis) {
      if (drag?.node === n) { n.vx = n.vy = 0; continue; }
      n.vx = Math.max(-MAXV, Math.min(MAXV, n.vx * 0.8));
      n.vy = Math.max(-MAXV, Math.min(MAXV, n.vy * 0.8));
      const edge = n.kind === 'hub' ? room(n) : 16;   // keep hub names fully inside the frame
      // Cooling fades out free movement; countries in the packed layout go straight home.
      const k = group === 'country' && n.kind === 'hub' ? 1 : alpha;
      const x0 = n.x, y0 = n.y, x = n.x + n.vx * k, y = n.y + n.vy * k;
      n.x = Math.min(W - edge, Math.max(edge, x));
      n.y = Math.min(H - n.r - 16, Math.max(n.r + 4, y));
      if (n.x !== x) n.vx = 0;   // walls absorb: a node pressed against the edge comes to rest
      if (n.y !== y) n.vy = 0;
      moved = Math.max(moved, Math.hypot(n.x - x0, n.y - y0));   // what actually moved on screen
    }
    return moved;
  }
  // Cooling: the solver's movement fades out (alpha ×0.97 a step) so it always comes to
  // rest, even if forces never quite balance (nodes pressed against a wall, a crowd).
  let alpha = 1;

  // Work out where everything visible belongs: run the simulation to rest, out of sight,
  // and keep the answer as each node's target (tx, ty). Positions are put back afterwards,
  // so the change can then be animated from what is on screen now.
  function solve() {
    const vis = visible();
    const was = vis.map((n) => [n.x, n.y]);
    for (const n of vis) n.vx = n.vy = 0;
    alpha = 1;
    // Nobody watches these steps, so it cools faster than it could on screen (×0.94).
    for (let i = 0; i < 400; i++) { const moved = step(vis); alpha *= 0.94; if (moved < 0.05 && i > 12) break; }
    // Fast cooling can leave things a few pixels closer than they may be: coins closer than
    // their 40px tap areas, sub-groups touching each other or their (enlarged) country.
    // A few direct nudges settle that exactly; a country itself never moves here.
    const inner = vis.filter((n) => n.kind !== 'hub');
    const need = (a, b) => a.kind === 'type' && b.kind === 'type' ? 2 * TAP + 2
      : a.kind === 'sub' && b.kind === 'sub' ? reach(a) + reach(b) + 6 : a.r + b.r + 8;
    for (let pass = 0; pass < 16; pass++) {
      let ok = true;
      for (let i = 0; i < inner.length; i++) {
        const a = inner[i], h = topOf(a);
        // Clear of its own country's circle (and label).
        let dx = a.x - h.x, dy = a.y - h.y, d = Math.hypot(dx, dy) || 0.01, gap = R(h) + a.r + 8 - d;
        if (gap > 0) { ok = false; a.x += (dx / d) * gap; a.y += (dy / d) * gap; }
        for (let j = i + 1; j < inner.length; j++) {
          const b = inner[j];
          dx = b.x - a.x; dy = b.y - a.y; d = Math.hypot(dx, dy) || 0.01; gap = need(a, b) - d;
          if (gap <= 0) continue;
          ok = false;
          a.x -= (dx / d) * gap / 2; a.y -= (dy / d) * gap / 2; b.x += (dx / d) * gap / 2; b.y += (dy / d) * gap / 2;
        }
      }
      for (const n of inner) { n.x = Math.min(W - 16, Math.max(16, n.x)); n.y = Math.min(H - n.r - 16, Math.max(n.r + 4, n.y)); }
      if (ok) break;
    }
    vis.forEach((n, i) => { n.tx = n.x; n.ty = n.y; n.ts = grow(n); [n.x, n.y] = was[i]; n.fx = n.x; n.fy = n.y; n.fs = n.s; n.delay = 0; });
    // Nodes on their way out fold back into their country.
    for (const n of live()) if (n.leaving) Object.assign(n, { fx: n.x, fy: n.y, fs: n.s, tx: topOf(n).tx ?? topOf(n).x, ty: topOf(n).ty ?? topOf(n).y, ts: 0.3, delay: 0 });
  }

  // Glide every listed node from (fx, fy, fs) to (tx, ty, ts) over `ms`, eased; each may
  // start a little later (delay). One requestAnimationFrame loop drives all of it and
  // stops when the last node arrives. With "reduce motion" on, things simply jump.
  function tween(list, ms, ease) {
    anim = { list, ms, ease, t0: performance.now() };
    if (reduceMotion) { finish(); return; }
    frame ||= requestAnimationFrame(loop);
  }
  function finish() {
    if (!anim) return;
    for (const n of anim.list) Object.assign(n, { x: n.tx, y: n.ty, s: n.ts });
    anim = null;
    for (const n of live()) if (n.leaving) { n.leaving = false; n.el.remove(); n.edge?.remove(); n.s = 1; }
    render();
  }
  // Stop a glide mid-flight, leaving everything where it is now (for a drag to take over).
  function halt() {
    if (!anim) return;
    anim = null;
    for (const n of live()) if (n.leaving) { n.leaving = false; n.el.remove(); n.edge?.remove(); n.s = 1; }
    for (const n of live()) n.s = grow(n);
    render();
  }
  function loop(t) {
    frame = 0;
    if (anim) {
      let done = true;
      for (const n of anim.list) {
        const p = Math.min(1, Math.max(0, (t - anim.t0 - n.delay) / anim.ms));
        if (p < 1) done = false;
        const e = anim.ease(p);
        n.x = n.fx + (n.tx - n.fx) * e; n.y = n.fy + (n.ty - n.fy) * e; n.s = n.fs + (n.ts - n.fs) * e;
      }
      if (done) { finish(); return; }
    }
    render();
    if (anim) frame = requestAnimationFrame(loop);
  }
  // Something changed (a country opened or closed): solve, then glide there.
  function settle(ms = 520) {
    solve();
    tween(live(), ms, out);
  }

  // ---------------------------------------------------------- drawing
  function el(name, attrs, parent) {
    const x = document.createElementNS(NS, name);
    for (const k in attrs) x.setAttribute(k, attrs[k]);
    parent?.appendChild(x);
    return x;
  }

  // Region names head their group of countries (placed from layoutHomes()'s boxes).
  // Only under "by country".
  let regionEls = new Map();
  function drawRegions() {
    gRegions.replaceChildren();
    regionEls = new Map();
    if (group !== 'country') return;
    for (const r of REGIONS) {
      if (items.some((e) => e.region === r)) regionEls.set(r, el('text', { class: 'region' }, gRegions));
    }
    for (const [r, t] of regionEls) t.textContent = r;
    placeRegions();
  }
  // Each region's name heads its group (the top row of its box from layoutHomes()).
  function placeRegions() {
    for (const b of boxes) {
      const t = regionEls.get(b.r);
      t?.setAttribute('x', b.cx.toFixed(1));
      t?.setAttribute('y', (b.cy - b.h / 2 + 13).toFixed(1));
    }
  }

  function makeEl(n) {
    const g = el('g', { class: `node ${n.kind}`, tabindex: 0, role: 'button' });
    // An invisible tap area over the circle and its name, never under 44px: the gap between
    // them must not be dead space, and fingers need room.
    const half = Math.max(22, Math.max(n.r, (n.kind === 'hub' ? label(n) : n.name || '').length * 3.3));
    if (n.kind === 'type') el('circle', { class: 'hit', r: Math.max(TAP, n.r + 2) }, g);
    else el('rect', { class: 'hit', x: -half, y: -Math.max(n.r, 14), width: half * 2, height: Math.max(n.r, 14) + n.r + 20 }, g);
    if (n.kind === 'type') {
      const e = n.e;
      if (e.kind === 'coin') el('circle', { class: 'mark', r: n.r }, g);
      else el('rect', { class: 'mark', x: -n.r * 1.4, y: -n.r * 0.8, width: n.r * 2.8, height: n.r * 1.6, rx: 1 }, g);
      if (e.count >= 3) el('text', { class: 'count' }, g).textContent = e.count;
      const label = `${e.denomination}${e.count > 1 ? ` ×${e.count}` : ''}, ${e.country}`;
      el('title', {}, g).textContent = label;
      g.setAttribute('aria-label', label);
    } else {
      el('circle', { class: 'mark', r: n.r }, g);
      el('text', { class: 'count' }, g).textContent = pieces(n.items);
      el('text', { class: 'label', y: n.r + 13 }, g).textContent = n.kind === 'hub' ? label(n) : n.name;
      g.setAttribute('aria-label', `${n.name}, ${plural(pieces(n.items), 'piece')}`);
    }
    g.addEventListener('pointerdown', (ev) => press(ev, n));
    g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); choose(n); } });
    n.el = g;
    n.edge = n.kind === 'hub' ? null : el('line', { class: 'edge' });
  }

  function draw() {
    for (const n of nodes.values()) {
      if (!n.el) makeEl(n);
      const s = shown(n);
      if (s && !n.el.isConnected) {
        gNodes.appendChild(n.el); n.edge && gEdges.appendChild(n.edge);
        if (n.parent) {
          // Burst out of the parent, leaning towards the middle of the map where there is room.
          const dx = W / 2 - n.parent.x, dy = H / 2 - n.parent.y, d = Math.hypot(dx, dy) || 1;
          n.x = n.parent.x + (dx / d) * 12 + (Math.random() - 0.5) * 8;
          n.y = n.parent.y + (dy / d) * 12 + (Math.random() - 0.5) * 8;
          n.s = 0.2;   // and grow to full size on the way
        }
      }
      // Shown again before it finished leaving: it simply turns round.
      if (s && n.leaving) { n.leaving = false; n.el.classList.remove('gone'); n.edge?.classList.remove('gone'); }
      // Hidden: fade and fold back into its country, then go (removed when the glide ends).
      if (!s && n.el.isConnected && !n.leaving) { n.leaving = true; n.el.classList.add('gone'); n.edge?.classList.add('gone'); }
    }
    for (const n of [...subs, ...hubs]) if (n.el.isConnected) gNodes.appendChild(n.el); // groups on top
    // An open country and its contents sit above everything else, so they can always be tapped.
    for (const id of open) {
      const h = nodes.get(id);
      if (h?.kind !== 'hub' || !h.el?.isConnected) continue;
      const inside = [...nodes.values()].filter((n) => n !== h && n.el?.isConnected && !n.leaving && topOf(n) === h);
      for (const n of [...inside.filter((n) => n.kind === 'type'), ...inside.filter((n) => n.kind === 'sub'), h]) gNodes.appendChild(n.el);
    }
    render();
  }

  const topOf = (n) => (n.kind === 'hub' ? n : n.kind === 'sub' ? n.parent : topOf(n.parent));
  // Everything on screen, including nodes still on their way out.
  const live = () => [...nodes.values()].filter((n) => n.el?.isConnected);
  // Per frame: only positions (and size while growing or folding). Nothing else is touched,
  // so the browser repaints as little as possible.
  function render() {
    for (const n of live()) {
      const s = n.s ?? 1;
      n.el.setAttribute('transform', `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})${Math.abs(s - 1) > 0.001 ? ` scale(${s.toFixed(3)})` : ''}`);
      if (n.edge) {
        n.edge.setAttribute('x1', n.parent.x.toFixed(1)); n.edge.setAttribute('y1', n.parent.y.toFixed(1));
        n.edge.setAttribute('x2', n.x.toFixed(1)); n.edge.setAttribute('y2', n.y.toFixed(1));
      }
    }
  }
  // When the selection changes: what is selected, and what fades back (a CSS transition).
  function paint() {
    const root = selected && topOf(selected);
    for (const n of live()) {
      const mine = !root || topOf(n) === root;
      n.el.classList.toggle('on', n === selected);
      n.el.classList.toggle('far', !mine);
      n.edge?.classList.toggle('far', !mine);
    }
  }

  // ---------------------------------------------------------- interaction
  // Mouse: press and move to drag. Touch: a tap opens, a swipe scrolls the page (the map
  // never traps the finger), and a finger held still for a moment lifts the node to drag.
  // A dragged node takes what hangs from it along, and everything springs back on release.
  function point(ev) {
    const r = svg.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) };
  }
  const family = (n) => live().filter((m) => !m.leaving && (m === n || (m.parent && (m.parent === n || m.parent.parent === n))));
  function press(ev, n) {
    if (ev.button !== 0) return;
    const mouse = ev.pointerType === 'mouse';
    drag = { node: n, id: ev.pointerId, sx: ev.clientX, sy: ev.clientY, last: point(ev), moved: false, live: mouse };
    if (!mouse) drag.hold = setTimeout(() => {
      if (drag?.node !== n) return;
      drag.live = true;
      n.el.classList.add('lifted');
      navigator.vibrate?.(8);   // a tick under the finger, where the phone allows it (Android)
    }, HOLD);
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch {}   // keeps the drag if the finger leaves the node
  }
  function release(tap) {
    const d = drag;
    drag = null;
    clearTimeout(d.hold);
    d.node.el.classList.remove('lifted');
    svg.classList.remove('dragging');
    if (d.moved) {
      // Spring home with a little overshoot.
      for (const m of d.group) Object.assign(m, { fx: m.x, fy: m.y, fs: m.s, tx: m.ox, ty: m.oy, ts: grow(m), delay: 0 });
      tween(d.group, 620, back);
    } else if (tap) choose(d.node);
  }
  svg.addEventListener('pointermove', (ev) => {
    if (!drag || drag.id !== ev.pointerId) return;
    const far = Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) > (drag.live && ev.pointerType === 'mouse' ? THRESHOLD : 10);
    if (!drag.live) { if (far) { clearTimeout(drag.hold); drag = null; } return; }   // a swipe: let the page scroll
    if (!drag.moved) {
      if (!far) return;
      drag.moved = true;
      halt();   // a glide still running stops where it is; the finger takes over
      drag.group = family(drag.node);
      for (const m of drag.group) { m.ox = m.x; m.oy = m.y; }
      svg.classList.add('dragging');
    }
    const p = point(ev), dx = p.x - drag.last.x, dy = p.y - drag.last.y;
    drag.last = p;
    for (const m of drag.group) { m.x += dx; m.y += dy; }
    frame ||= requestAnimationFrame(loop);   // drawn on the next frame, at most once a frame
  });
  // Once a node is lifted, the finger moves it instead of scrolling the page.
  svg.addEventListener('touchmove', (ev) => { if (drag?.live) ev.preventDefault(); }, { passive: false });
  svg.addEventListener('pointerup', (ev) => {
    if (!drag || drag.id !== ev.pointerId) return;
    pressed = true;   // swallow the click event this press is about to produce
    release(true);
  });
  let pressed = false;
  // Every new press starts clean. (A mouse press on a node may produce no click at all,
  // since pointer capture moves the release; the flag must not then eat the next click.)
  svg.addEventListener('pointerdown', () => { pressed = false; }, true);
  // The browser or OS took the gesture over (a scroll, a system swipe, a call): end cleanly,
  // without treating it as a tap, so nothing is left frozen mid-air.
  const cancel = (ev) => { if (drag && drag.id === ev.pointerId) release(false); };
  svg.addEventListener('pointercancel', cancel);
  svg.addEventListener('lostpointercapture', cancel);
  svg.addEventListener('click', (ev) => {
    if (pressed) { pressed = false; return; }
    if (!ev.target.closest('.node')) collapse();   // empty space (or a line, a region name) closes
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') collapse(); });

  function choose(n) {
    if (n.kind === 'type') selected = n;
    else if (selected === n && open.has(n.id)) { open.delete(n.id); selected = n.kind === 'sub' ? n.parent : null; } // second click closes
    else {
      // One country open at a time: opening another closes the rest (and their sub-groups).
      const country = topOf(n);
      for (const id of [...open]) if (topOf(nodes.get(id)) !== country) open.delete(id);
      open.add(n.id); if (n.kind === 'sub') open.add(n.parent.id); selected = n;
    }
    draw(); showPanel(); settle(); paint();
  }
  // Close everything: a tap anywhere on the map that is not a node, or Escape.
  function collapse() {
    if (!open.size && !selected) return;
    open.clear(); selected = null;
    draw(); showPanel(); settle(); paint();
  }

  // ---------------------------------------------------------- panel
  function showPanel() {
    if (!selected) {
      panel.innerHTML = `<p class="mono dim">${hubs.length} ${group === 'country' ? 'countries' : 'decades'}</p>
        <p>Pick one on the map to open it; tap anywhere else on the map to close it.</p>`;
      return;
    }
    if (selected.kind !== 'type') {
      const list = [...selected.items].sort((a, b) => b.count - a.count);
      const inner = selected.kind === 'hub' && subs.filter((s) => s.parent === selected);
      const c = pieces(list.filter((e) => e.kind === 'coin')), notes = pieces(list) - c;
      panel.innerHTML = `
        <p class="mono dim">${esc(selected.kind === 'sub' ? selected.parent.name : group === 'country' ? list[0].region : 'decade')}</p>
        <h3>${esc(selected.name)}</h3>
        <p class="mono dim">${[c && plural(c, 'coin'), notes && plural(notes, 'note'), span(list.flatMap((e) => e.years ?? [])), total(list)].filter(Boolean).join(' · ')}</p>
        <div class="list mono">${inner?.length
          ? inner.map((s) => `<button data-id="${esc(s.id)}">[${esc(s.name)} ${pieces(s.items)}]</button>`).join('')
          : list.map((e) => `<a href="${pieceUrl(e)}">[${esc(e.denomination)}${e.count > 1 ? ` ×${e.count}` : ''}]</a>`).join('')}</div>`;
      panel.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => choose(nodes.get(b.dataset.id))));
      return;
    }
    const e = selected.e;
    const pic = picture(e, 0) ?? picture(e, 1);   // the back, if only the back has a picture
    panel.innerHTML = `
      ${pic ? `<img class="panel-pic${e.kind === 'note' ? ' note' : ''}" src="${esc(pic.src)}" alt="">` : ''}
      <p class="mono dim">${esc([e.country, e.era, e.kind].filter(Boolean).join(' · '))}</p>
      <h3>${esc(e.denomination)}${e.count > 1 ? ` ×${e.count}` : ''}</h3>
      ${e.subject ? `<p>${esc(e.subject)}</p>` : ''}
      <p class="mono dim">${esc(e.minted ? `minted ${e.minted}` : span(e.years ?? []) || 'undated')} · ${total([e])}</p>
      <p class="links"><a href="${pieceUrl(e)}">[open →]</a></p>`;
  }

  // The SVG's coordinate space always matches its size on screen.
  // The SVG's coordinate space always matches its size on screen. A new width (rotating a
  // phone, resizing a window) re-packs the layout; a new height alone is the stage growing
  // to fit the layout (set by layoutHomes), which needs no re-pack.
  let lastW = W;   // show() has already laid out at this width
  new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    W = width; H = height;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (width !== lastW) {
      lastW = width;
      // Next frame: re-packing may resize the stage, which must not happen inside this callback.
      // Laid out again at once, without animation: a rotated phone should just look right.
      requestAnimationFrame(() => { layoutHomes(); drawRegions(); solve(); for (const n of live()) Object.assign(n, { x: n.tx ?? n.x, y: n.ty ?? n.y, s: grow(n) }); anim = null; render(); });
    }
    // A new height alone is the stage growing to fit the layout: nothing to redo.
  }).observe(svg);

  return { show };
}
