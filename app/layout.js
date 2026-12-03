// Natural-size layered layout. All helpers are private to this plain browser script.
// opts: dir ('down'/'right'/'auto'), nodeW/H, gapNode, gapRank (minimum, 56),
// maxGapRank (cap, 84 down / 170 right), pad, labelH, measure(text), box,
// band(id) -> 'top' | 'bottom' | null (pins surroundings to the first or last row),
// heightOf(id, nodeW) -> a box height for 'down' (null: nodeH); a row is as tall as its tallest box,
// frame: { inside(id), text, measure? } (a C4 boundary around the inside boxes, named inside it;
// a name longer than the frame is cut with an ellipsis, keeping a trailing " · kind").
// Returns { w, h, dir, nodes: [{ id, x, y, w, h }], frame?: { x, y, w, h, text: { x, y, anchor,
// value, full }, label: { x, y, w, h } }, edges: [{ edge, d, label: { x, y, w, h } | null,
// labelAt: { x, y }, spots: [{ x, y, w, h }] }] }. A label that cannot be placed at rest has spots:
// places to show it while its arrow is lit (labelAt is its raw midpoint); inputs are never mutated.
function layoutMap(nodes, edges, opts = {}) {
  const nodeW = opts.nodeW ?? 184, nodeH = opts.nodeH ?? 84;
  const gapRank = opts.gapRank ?? 56, gapNode = opts.gapNode ?? 24, pad = opts.pad ?? 16;
  const labelH = opts.labelH ?? 18, measure = opts.measure ?? ((s) => s.length * 6.6);
  const real = nodes.map((n, i) => ({ id: n.id, order: i, rank: 0, prev: [], next: [] }));
  const byId = new Map(real.map((n) => [n.id, n]));
  const links = edges.filter((e) => e.from !== e.to && byId.has(e.from) && byId.has(e.to))
    .map((edge, i) => ({ edge, order: i, a: byId.get(edge.from), b: byId.get(edge.to),
      lw: edge.label ? Math.max(0, measure(String(edge.label))) + 10 : 0 }));

  // Reverse DFS back edges for ranking only; routing restores the true arrow direction.
  const outgoing = new Map(real.map((n) => [n, []]));
  links.forEach((e) => outgoing.get(e.a).push(e));
  const state = new Map();
  function visit(n) {
    state.set(n, 1);
    for (const e of outgoing.get(n)) {
      if (state.get(e.b) === 1) e.back = true;
      else if (!state.has(e.b)) visit(e.b);
    }
    state.set(n, 2);
  }
  real.forEach((n) => { if (!state.has(n)) visit(n); });
  links.forEach((e) => { if (e.back) [e.a, e.b] = [e.b, e.a]; });
  for (let pass = 0; pass < real.length; pass++) {
    let moved = false;
    for (const e of links) if (e.b.rank <= e.a.rank) {
      e.b.rank = e.a.rank + 1; moved = true;
    }
    if (!moved) break;
  }
  const connected = new Set(links.flatMap((e) => [e.a, e.b]));
  if (opts.band) {
    // Bands keep the surroundings out of the subject's rows: 'top' nodes share the first
    // row, 'bottom' nodes the last, and everything else (the subject) sits between them,
    // with its unconnected nodes in a row of their own. A frame can then be drawn around it.
    const band = (n) => opts.band(n.id) || null;
    const mid = real.filter((n) => !band(n));
    const ranks = mid.filter((n) => connected.has(n)).map((n) => n.rank);
    const lo = ranks.length ? Math.min(...ranks) : 0, depth = ranks.length ? Math.max(...ranks) - lo + 1 : 0;
    const base = real.some((n) => band(n) === 'top') ? 1 : 0;
    const loose = mid.some((n) => !connected.has(n)) ? 1 : 0;
    real.forEach((n) => {
      n.rank = band(n) === 'top' ? 0 : band(n) === 'bottom' ? base + depth + loose : connected.has(n) ? n.rank - lo + base : base + depth;
    });
    // An arrow that now points up a row is routed like a back edge.
    links.forEach((e) => { if (e.b.rank < e.a.rank) { [e.a, e.b] = [e.b, e.a]; e.back = !e.back; } });
  } else {
    const last = Math.max(0, ...real.filter((n) => connected.has(n)).map((n) => n.rank));
    real.forEach((n) => { if (!connected.has(n)) n.rank = connected.size ? last + 1 : 0; });
  }
  const rows = Array.from({ length: real.length ? Math.max(...real.map((n) => n.rank)) + 1 : 0 }, () => []);
  real.forEach((n) => rows[n.rank].push(n));
  let sequence = real.length;
  // Every edge spans at least one rank, including cycle/parallel edges. Each long edge
  // owns a narrow dummy lane at EVERY intermediate rank, never a shortcut behind boxes.
  links.forEach((e) => {
    e.chain = [e.a];
    for (let r = e.a.rank + 1; r < e.b.rank; r++) {
      const dummy = { order: sequence++, rank: r, dummy: true, prev: [], next: [] };
      dummy.lane = e;
      rows[r].push(dummy); e.chain.push(dummy);
    }
    e.chain.push(e.b);
    e.chain.slice(1).forEach((n, i) => { n.prev.push(e.chain[i]); e.chain[i].next.push(n); });
  });

  // Barycentre sweeps, followed by adjacent-swap (transpose) descent. Keep the best
  // complete ordering, so a later sweep cannot reintroduce earlier crossings.
  const positions = () => rows.forEach((row) => row.forEach((n, i) => { n.pos = i; }));
  positions();
  function pairCost(a, b) {
    let cost = 0;
    for (const side of ['prev', 'next']) for (const x of a[side]) for (const y of b[side]) {
      if (x.pos > y.pos) cost++;
    }
    return cost;
  }
  function crossings() {
    let count = 0;
    for (const row of rows) for (let i = 0; i < row.length; i++) for (let j = i + 1; j < row.length; j++) {
      for (const a of row[i].next) for (const b of row[j].next) if (a.pos > b.pos) count++;
    }
    return count;
  }
  // Compact coordinates are also the tie-breaker for crossing-equivalent orders.
  // A long edge's dummy vertices share ONE variable, so its lane cannot wobble.
  function coordinates(down) {
    const across = down ? nodeW : nodeH;
    const width = (n) => n.dummy ? 2 : across;
    let groups, groupOf, order;
    for (const merge of [true, false]) {
      groups = []; groupOf = new Map();
      const lane = new Map();
      for (const row of rows) for (const n of row) {
        const key = merge && n.dummy ? n.lane : n;
        if (!lane.has(key)) {
          const g = { members: [], before: [], after: [], width: width(n), x: width(n) / 2 };
          lane.set(key, g); groups.push(g);
        }
        const g = lane.get(key); g.members.push(n); groupOf.set(n, g);
      }
      for (const row of rows) for (let i = 1; i < row.length; i++) {
        const a = groupOf.get(row[i - 1]), b = groupOf.get(row[i]);
        const gap = row[i - 1].dummy || row[i].dummy ? Math.min(gapNode, 18) : gapNode;
        const distance = (a.width + b.width) / 2 + gap;
        a.after.push({ g: b, distance }); b.before.push({ g: a, distance });
      }
      const pending = new Map(groups.map((g) => [g, g.before.length]));
      order = groups.filter((g) => !pending.get(g));
      for (let i = 0; i < order.length; i++) for (const { g, distance } of order[i].after) {
        g.x = Math.max(g.x, order[i].x + distance);
        pending.set(g, pending.get(g) - 1);
        if (!pending.get(g)) order.push(g);
      }
      // Crossing lanes can impose contradictory straight-line constraints. Only
      // that exceptional ordering needs independent dummy coordinates instead.
      if (order.length === groups.length) break;
    }
    const span = Math.max(0, ...groups.map((g) => g.x + g.width / 2));
    groups.forEach((g) => { g.x -= span / 2; });
    for (let pass = 0; pass < 64; pass++) for (const g of pass % 2 ? order.slice().reverse() : order) {
      const near = g.members.flatMap((n) => [...n.prev, ...n.next]).map((n) => groupOf.get(n)).filter((n) => n !== g);
      const target = near.length ? near.reduce((s, n) => s + n.x, 0) / near.length : 0;
      const lo = Math.max(-span / 2 + g.width / 2, ...g.before.map((n) => n.g.x + n.distance));
      const hi = Math.min(span / 2 - g.width / 2, ...g.after.map((n) => n.g.x - n.distance));
      g.x = Math.max(lo, Math.min(hi, target));
    }
    const xy = new Map([...groupOf].map(([n, g]) => [n, g.x]));
    const length = links.reduce((sum, e) => sum + e.chain.slice(1).reduce((s, n, i) => s + Math.abs(xy.get(n) - xy.get(e.chain[i])), 0), 0);
    return { xy, cost: span * 2 + length };
  }
  const orderingDown = opts.dir !== 'right';
  let best = rows.map((r) => r.slice()), score = crossings(), compactness = coordinates(orderingDown).cost;
  for (let sweep = 0; sweep < 8; sweep++) {
    const down = sweep % 2 === 0, order = down ? rows : rows.slice().reverse();
    for (const row of order) {
      const centre = (n) => {
        const near = n[down ? 'prev' : 'next'];
        return near.length ? near.reduce((s, x) => s + x.pos, 0) / near.length : n.pos;
      };
      const values = new Map(row.map((n) => [n, centre(n)]));
      row.sort((a, b) => values.get(a) - values.get(b) || a.order - b.order);
      positions();
    }
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (const row of rows) for (let i = 0; i + 1 < row.length; i++) {
        const a = row[i], b = row[i + 1];
        if (pairCost(a, b) > pairCost(b, a)) {
          row[i] = b; row[i + 1] = a; positions(); moved = true;
        }
      }
      if (!moved) break;
    }
    const count = crossings(), cost = coordinates(orderingDown).cost;
    if (count < score || (count === score && cost < compactness)) {
      score = count; compactness = cost; best = rows.map((r) => r.slice());
    }
  }
  rows.splice(0, rows.length, ...best);

  function arrange(dir) {
    const down = dir === 'down', across = down ? nodeW : nodeH, along = down ? nodeH : nodeW;
    const { xy } = coordinates(down);
    const maxGapRank = opts.maxGapRank ?? (down ? 84 : 170);
    const tall = (n) => (n.dummy ? 0 : opts.heightOf?.(n.id, nodeW) ?? nodeH);
    const rowAlong = rows.map((row) => down && opts.heightOf ? Math.max(0, ...row.map(tall)) || along : along);
    const rankAt = [0], gaps = [];
    for (let r = 0; r + 1 < rows.length; r++) {
      const crossing = links.filter((e) => e.a.rank <= r && e.b.rank > r && e.lw);
      // Share the gap across the canvas, not one shelf per edge. A hard cap
      // takes precedence if callers give a minimum larger than the maximum.
      const desired = down ? (crossing.length > 1 ? 2 * labelH + 48 : gapRank)
        : Math.max(0, ...crossing.map((e) => e.lw)) + 32;
      gaps[r] = Math.min(maxGapRank, Math.max(gapRank, desired));
      rankAt[r + 1] = rankAt[r] + rowAlong[r] + gaps[r];
    }
    const point = (u, v) => down ? { x: u, y: v } : { x: v, y: u };
    const boxes = real.map((n) => ({ id: n.id, ...point(xy.get(n) - across / 2, rankAt[n.rank]), w: nodeW, h: down ? rowAlong[n.rank] : nodeH }));
    const ports = new Map();
    real.forEach((n) => {
      for (const side of ['a', 'b']) {
        const incident = links.filter((e) => e[side] === n);
        const near = (e) => xy.get(e.chain[side === 'a' ? 1 : e.chain.length - 2]);
        incident.sort((a, b) => near(a) - near(b) || a.order - b.order);
        const step = Math.min(18, Math.max(0, across - 12) / Math.max(1, incident.length - 1));
        incident.forEach((e, i) => {
          if (!ports.has(e)) ports.set(e, {});
          ports.get(e)[side] = xy.get(n) + (i - (incident.length - 1) / 2) * step;
        });
      }
    });
    const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const line = (a, b) => Object.assign([a, mix(a, b, 1 / 3), mix(a, b, 2 / 3), b], { straight: true });
    // Round a short-stub / diagonal / short-stub polyline. Curvature is local
    // (at most 10px per corner), with a truly perpendicular final arrow segment.
    function gapCurves(u, v, start, end) {
      if (Math.abs(u - v) < 0.01) return [line(point(u, start), point(v, end))];
      const stub = Math.min(12, (end - start) / 4);
      const vertices = [point(u, start), point(u, start + stub), point(v, end - stub), point(v, end)];
      const curves = [];
      let previous = vertices[0];
      for (let i = 1; i < vertices.length - 1; i++) {
        const a = vertices[i - 1], b = vertices[i], c = vertices[i + 1];
        const ab = Math.hypot(b.x - a.x, b.y - a.y), bc = Math.hypot(c.x - b.x, c.y - b.y);
        const radius = Math.min(10, ab / 2, bc / 2);
        const enter = mix(b, a, radius / ab), leave = mix(b, c, radius / bc);
        curves.push(line(previous, enter), [enter, mix(enter, b, 2 / 3), mix(leave, b, 2 / 3), leave]);
        previous = leave;
      }
      curves.push(line(previous, vertices.at(-1)));
      return curves;
    }
    const paths = links.map((e) => {
      const curves = [], gaps = [];
      for (let i = 0; i + 1 < e.chain.length; i++) {
        const a = e.chain[i], b = e.chain[i + 1], r = a.rank;
        const u = i === 0 ? ports.get(e).a : xy.get(a);
        const v = i + 2 === e.chain.length ? ports.get(e).b : xy.get(b);
        const start = rankAt[r] + rowAlong[r], end = rankAt[r + 1];
        const gap = gapCurves(u, v, start, end);
        gaps.push({ start, end }); curves.push(...gap);
        if (b.dummy) curves.push(line(point(v, end), point(v, end + rowAlong[r + 1])));
      }
      if (e.back) { curves.reverse(); curves.forEach((c) => c.reverse()); }
      return { edge: e.edge, curves, gaps, lw: e.lw, label: null };
    });
    const at = (c, t) => {
      const s = 1 - t;
      return { x: s ** 3 * c[0].x + 3 * s * s * t * c[1].x + 3 * s * t * t * c[2].x + t ** 3 * c[3].x,
        y: s ** 3 * c[0].y + 3 * s * s * t * c[1].y + 3 * s * t * t * c[2].y + t ** 3 * c[3].y };
    };
    paths.forEach((p) => {
      p.segments = [];
      p.curves.forEach((c) => {
        const length = c.slice(1).reduce((s, v, i) => s + Math.hypot(v.x - c[i].x, v.y - c[i].y), 0);
        const steps = c.straight ? 1 : Math.max(6, Math.ceil(length / 3));
        let a = c[0];
        for (let i = 1; i <= steps; i++) {
          const b = at(c, i / steps); p.segments.push([a, b]); a = b;
        }
      });
    });
    const rect = (p, w, h, margin = 0) => ({ x: p.x - w / 2 - margin, y: p.y - h / 2 - margin, w: w + margin * 2, h: h + margin * 2 });
    const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    function hits(a, b, r) {
      if (Math.max(a.x, b.x) < r.x || Math.min(a.x, b.x) > r.x + r.w || Math.max(a.y, b.y) < r.y || Math.min(a.y, b.y) > r.y + r.h) return false;
      let lo = 0, hi = 1;
      for (const [v, d, min, max] of [[a.x, b.x - a.x, r.x, r.x + r.w], [a.y, b.y - a.y, r.y, r.y + r.h]]) {
        if (!d) { if (v < min || v > max) return false; }
        else { const t1 = (min - v) / d, t2 = (max - v) / d; lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2)); }
      }
      return lo <= hi;
    }
    // Does a path cross rectangle r? Bounding boxes of the whole path and of runs of 16 of its
    // segments rule most of it out at once.
    const boundsOf = (segments) => {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const [a, b] of segments) {
        x1 = Math.min(x1, a.x, b.x); y1 = Math.min(y1, a.y, b.y); x2 = Math.max(x2, a.x, b.x); y2 = Math.max(y2, a.y, b.y);
      }
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    };
    const touches = (a, r) => a.x <= r.x + r.w && a.x + a.w >= r.x && a.y <= r.y + r.h && a.y + a.h >= r.y;
    paths.forEach((p) => {
      p.box = p.segments.length ? boundsOf(p.segments) : null;
      p.runs = [];
      for (let i = 0; i < p.segments.length; i += 16) {
        const list = p.segments.slice(i, i + 16);
        p.runs.push({ box: boundsOf(list), list });
      }
    });
    const crosses = (p, r) => Boolean(p.box) && touches(p.box, r)
      && p.runs.some((run) => touches(run.box, r) && run.list.some(([a, b]) => hits(a, b, r)));
    // Does any drawn path but `own` cross r? The runs are filed in a grid of 64px cells.
    const CELL = 64, cells = new Map();
    const cellsOf = (r, fn) => {
      for (let cx = Math.floor(r.x / CELL); cx <= Math.floor((r.x + r.w) / CELL); cx++) {
        for (let cy = Math.floor(r.y / CELL); cy <= Math.floor((r.y + r.h) / CELL); cy++) fn(`${cx},${cy}`);
      }
    };
    paths.forEach((p) => { if (!p.edge.hidden) p.runs.forEach((run) => cellsOf(run.box, (key) => { if (!cells.has(key)) cells.set(key, []); cells.get(key).push({ p, run }); })); });
    const crossedByOther = (r, own) => {
      let found = false;
      cellsOf(r, (key) => {
        if (!found) found = (cells.get(key) ?? []).some(({ p, run }) => p !== own && touches(run.box, r) && run.list.some(([a, b]) => hits(a, b, r)));
      });
      return found;
    };
    // The C4 boundary (opts.frame): a frame around the subject's boxes, 14px out and 30px below,
    // its name inside the bottom band. The name is placed here, where the fewest arrows cross it,
    // and reserved like a box with room around it: no arrow label can land on or beside it.
    let frame = null;
    const subject = opts.frame ? boxes.filter((b) => opts.frame.inside(b.id)) : [];
    if (subject.length) {
      const x1 = Math.min(...subject.map((b) => b.x)) - 14, y1 = Math.min(...subject.map((b) => b.y)) - 14;
      const x2 = Math.max(...subject.map((b) => b.x + b.w)) + 14, y2 = Math.max(...subject.map((b) => b.y + b.h)) + 30;
      const value = fitText(String(opts.frame.text ?? ''), x2 - x1 - 20, opts.frame.measure ?? measure);
      const tw = (opts.frame.measure ?? measure)(value), base = y2 - 9;
      // Bottom left, else bottom right, else the first place along the band no arrow crosses.
      const at = (left) => ({ x: left - 4, y: base - 14, w: tw + 8, h: 19 });
      const lefts = [x1 + 10, x2 - 10 - tw];
      for (let left = x1 + 50; left < x2 - 50 - tw; left += 24) lefts.push(left);
      const crossed = (r) => paths.filter((p) => crosses(p, r)).length;
      const scores = lefts.map((left) => crossed(at(left)));
      const left = lefts[scores.indexOf(Math.min(...scores))];
      const end = left === lefts[1] && left !== lefts[0];
      frame = { x: x1, y: y1, w: x2 - x1, h: y2 - y1, text: { x: end ? x2 - 10 : left, y: base, anchor: end ? 'end' : 'start', value, full: String(opts.frame.text ?? '') }, label: at(left) };
    }
    // The name keeps clear room around it, so an arrow's label never sits tight beside it.
    const keepOut = frame && { x: frame.label.x - 56, y: frame.label.y - 8, w: frame.label.w + 112, h: frame.label.h + 16 };
    const obstacles = frame ? [...boxes, keepOut] : boxes;
    // Shared text shelves per gap, with small sideways shifts to put text
    // beside its own edge. Generate all safe slots before claiming any: short,
    // constrained edges must not lose their only slot to a flexible long edge.
    const priority = (p) => p.edge.status === 'added' || p.edge.status === 'removed' ? 0 : 1;
    const acrossValues = boxes.flatMap((b) => down ? [b.x, b.x + b.w] : [b.y, b.y + b.h]);
    paths.forEach((p) => p.curves.forEach((c) => c.forEach((v) => acrossValues.push(down ? v.x : v.y))));
    const minAcross = Math.min(0, ...acrossValues), maxAcross = Math.max(0, ...acrossValues);
    for (const p of paths) {
      const middle = p.segments[Math.floor(p.segments.length / 2)];
      p.labelAt = middle ? mix(...middle, 0.5) : at(p.curves[0], 0.5);
      p.candidates = []; p.raw = []; p.hover = null;
      if (!p.lw || (down && p.lw > maxAcross - minAcross + across)) continue;
      const seen = new Set(), beside = (down ? p.lw : labelH) / 2 + 4;
      const shifts = [0];
      for (let shift = 12; shift < (down ? p.lw : labelH); shift += 12) shifts.push(-shift, shift);
      shifts.push(-beside, beside);
      p.gaps.forEach((gap, gi) => {
        // Enough places already, in the gaps nearer its start (they cost less): skip the rest.
        if (p.candidates.length >= 12 && p.raw.length >= 48) return;
        for (const shelf of [0.3, 0.7, 0.5, 0.16, 0.84, 0.4, 0.6, 0.22, 0.78]) {
          const level = gap.start + (gap.end - gap.start) * shelf;
          const coord = (v) => down ? v.y : v.x;
          const segment = p.segments.find(([a, b]) => Math.min(coord(a), coord(b)) <= level && Math.max(coord(a), coord(b)) >= level);
          if (!segment) continue;
          const [a, b] = segment, delta = coord(b) - coord(a);
          const anchor = mix(a, b, delta ? (level - coord(a)) / delta : 0.5);
          for (const shift of shifts) {
            const candidate = { ...anchor };
            if (down) candidate.x += shift; else candidate.y += shift;
            const r = rect(candidate, p.lw, labelH, 3);
            const lo = down ? r.x : r.y, hi = down ? r.x + r.w : r.y + r.h;
            const overhang = Math.max(18, Math.min((down ? p.lw : labelH) / 2, across / 2));
            if (lo < minAcross - overhang || hi > maxAcross + overhang) continue;
            const key = `${Math.round(candidate.x / 3)},${Math.round(candidate.y / 3)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (obstacles.some((b) => overlaps(r, b))) continue;
            const text = rect(candidate, p.lw, labelH);
            const onOwn = crosses(p, text);
            if (!onOwn && !crosses(p, rect(candidate, p.lw, labelH, 6))) continue;
            // A beside-label is at most 6px from its own path, and more than
            // that from every other path; closeness must not imply the wrong edge.
            const clearance = onOwn ? r : rect(candidate, p.lw, labelH, 9);
            const spot = { ...candidate, r, clearance, cost: gi * 2 + Math.abs(shift) / Math.max(20, beside) + Math.abs(shelf - 0.5) };
            p.raw.push(spot);
            if (!crossedByOther(clearance, p)) p.candidates.push(spot);
          }
        }
      });
      p.candidates.sort((a, b) => a.cost - b.cost);
    }
    // Where a label can show while its arrow is lit (a box hovered or focused): the arrows that do
    // not touch that box are dimmed then, so only the lit ones, those sharing an end with the
    // hovered box, must keep clear. Lit from its start, its end, or either. Worked out on first
    // use only (a hover), for the layout that is drawn.
    const hoverOf = (p) => {
      if (p.hover) return p.hover;
      p.hover = { both: [], from: [], to: [] };
      const lit = (end) => paths.filter((o) => o !== p && !o.edge.hidden && [o.edge.from, o.edge.to].includes(p.edge[end]));
      const from = lit('from'), to = lit('to');
      for (const spot of p.raw) {
        const fromOk = !from.some((o) => crosses(o, spot.clearance)), toOk = !to.some((o) => crosses(o, spot.clearance));
        if (fromOk) p.hover.from.push(spot);
        if (toOk) p.hover.to.push(spot);
        if (fromOk && toOk) p.hover.both.push(spot);
      }
      Object.values(p.hover).forEach((list) => list.sort((a, b) => a.cost - b.cost));
      return p.hover;
    };
    const occupied = frame ? [keepOut] : [];
    const pending = paths.filter((p) => p.lw).sort((a, b) => priority(a) - priority(b) || a.candidates.length - b.candidates.length);
    for (const p of pending) {
      const slot = p.candidates.find((c) => occupied.every((b) => !overlaps(c.r, b)));
      if (slot) {
        p.label = { x: slot.x, y: slot.y, w: p.lw, h: labelH };
        p.labelAt = { x: slot.x, y: slot.y }; p.slot = slot.r; occupied.push(slot.r);
      }
    }
    // Include label overhangs in the natural canvas; nothing is scaled to fit box.
    const bounds = boxes.concat(paths.filter((p) => p.label).map((p) => rect(p.label, p.label.w, p.label.h)));
    paths.forEach((p) => p.curves.forEach((c) => c.forEach((v) => bounds.push({ ...v, w: 0, h: 0 }))));
    if (frame) bounds.push(frame);
    const minX = bounds.length ? Math.min(...bounds.map((b) => b.x)) : 0;
    const minY = bounds.length ? Math.min(...bounds.map((b) => b.y)) : 0;
    const dx = pad - minX, dy = pad - minY;
    const w = (bounds.length ? Math.max(...bounds.map((b) => b.x + b.w)) : 0) + dx + pad;
    const h = (bounds.length ? Math.max(...bounds.map((b) => b.y + b.h)) : 0) + dy + pad;
    const move = (p) => ({ x: p.x + dx, y: p.y + dy });
    // A lit label's places: clear of the labels lit with it (the others hide while it shows), and
    // inside the canvas.
    const spotsOf = (p, end = 'both') => p.label || !p.lw ? [] : hoverOf(p)[end].filter((c) => paths.every((o) => !o.slot || !(end === 'both' ? sharesEnd(p.edge, o.edge) : [o.edge.from, o.edge.to].includes(p.edge[end])) || !overlaps(c.r, o.slot)))
      .map((c) => ({ ...move(c), w: p.lw, h: labelH }))
      .filter((c) => c.x - c.w / 2 >= 0 && c.y - c.h / 2 >= 0 && c.x + c.w / 2 <= w && c.y + c.h / 2 <= h).slice(0, 24);
    const fmt = (p) => `${(p.x + dx).toFixed(3)},${(p.y + dy).toFixed(3)}`;
    return { w, h, dir,
      nodes: boxes.map((b) => ({ ...b, ...move(b) })),
      ...(frame ? { frame: { ...frame, ...move(frame), text: { ...frame.text, ...move(frame.text) }, label: { ...frame.label, ...move(frame.label) } } } : {}),
      edges: paths.map((p) => {
        const out = { edge: p.edge,
          d: `M${fmt(p.curves[0][0])} ${p.curves.map((c) => `C${c.slice(1).map(fmt).join(' ')}`).join(' ')}`,
          label: p.label ? { ...p.label, ...move(p.label) } : null,
          labelAt: move(p.labelAt) };
        // An unplaced label's spots (clear of boxes, the boundary name, and the arrows and labels
        // lit with it), best first: a hover shows it at the first one no other lit label holds.
        // spotsFrom / spotsTo: the same while only the box at its start (end) is hovered.
        // Computed when first read.
        const memo = {};
        for (const [key, end] of [['spots', 'both'], ['spotsFrom', 'from'], ['spotsTo', 'to']]) {
          Object.defineProperty(out, key, { enumerable: true, get: () => (memo[key] ??= spotsOf(p, end)) });
        }
        return out;
      }) };
  }
  if (opts.dir === 'down' || opts.dir === 'right') return arrange(opts.dir);
  const down = arrange('down');
  if (!opts.box?.w || !opts.box?.h) return down;
  const right = arrange('right'), aspect = opts.box.w / opts.box.h;
  const mismatch = (l) => Math.abs(Math.log(l.w / l.h / aspect));
  return mismatch(right) + 0.12 < mismatch(down) ? right : down;
}

// Do two arrows share an end (and so light up together when that box is hovered)?
function sharesEnd(a, b) {
  return a.from === b.from || a.from === b.to || a.to === b.from || a.to === b.to;
}

// `text`, cut with an ellipsis to fit `room` px; a trailing " · kind" is kept when it fits.
function fitText(text, room, measure) {
  if (measure(text) <= room) return text;
  const sep = text.lastIndexOf(' · ');
  for (const [head, tail] of sep > 0 ? [[text.slice(0, sep), text.slice(sep)], [text, '']] : [[text, '']]) {
    for (let n = head.length - 1; n > 0; n--) {
      const out = `${head.slice(0, n).trimEnd()}…${tail}`;
      if (measure(out) <= room) return out;
    }
  }
  return '…';
}

// What a level's layouts depend on, as one string: a cache of them is valid while this is equal.
// The boxes and which are inside the boundary, their heights at the widths levelCandidates
// tries, the arrows, and the boundary's name.
function levelCacheKey(nodes, edges, opts, inside) {
  const widths = [opts.nodeW ?? 184, 212, 196];
  return JSON.stringify([nodes.map((n) => [n.id, inside.has(n.id), ...widths.map((w) => opts.heightOf?.(n.id, w) ?? null)]),
    edges.map((e) => [e.from, e.to, e.label, e.status, e.hidden]), opts.frame?.text ?? null]);
}

// The layouts a level can take, whatever the room: as drawn; its widest row split in two (up
// to three times, with invisible ordering arrows); each with narrower boxes; and left to right.
// They do not depend on the stage, so a wider stage can always draw what a narrower one drew.
// `inside` is the set of ids inside the boundary (only their rows are split). Used by map.js.
function levelCandidates(nodes, edges, opts, inside) {
  const out = [];
  let layout = layoutMap(nodes, edges, opts), extra = [];
  out.push({ layout, extra });
  for (let round = 0; round < 3; round++) {
    const rows = new Map();
    for (const n of layout.nodes) if (inside.has(n.id)) rows.set(n.y, [...(rows.get(n.y) ?? []), n]);
    const widest = [...rows.values()].sort((a, b) => b.length - a.length)[0];
    if (!widest || widest.length < 3) break;
    widest.sort((a, b) => a.x - b.x);
    const half = Math.ceil(widest.length / 2), first = widest.slice(0, half);
    extra = [...extra, ...widest.slice(half).map((n, k) => ({ from: first[k % first.length].id, to: n.id, label: '', status: 'unchanged', hidden: true }))];
    layout = layoutMap(nodes, [...edges, ...extra], opts);
    out.push({ layout, extra });
  }
  const narrow = out.map(({ extra: more }) => layoutMap(nodes, [...edges, ...more], { ...opts, nodeW: 212, gapNode: 20 }));
  // A tall chain with several neighbours in its last row needs tighter gaps in both directions.
  const compact = out.map(({ extra: more }) => layoutMap(nodes, [...edges, ...more], { ...opts, nodeW: 196, gapNode: 16, gapRank: 36, maxGapRank: 36 }));
  const across = layoutMap(nodes, edges, { ...opts, dir: 'right', heightOf: undefined, gapRank: 56, maxGapRank: 150, gapNode: 24 });
  return [...out.map((c) => c.layout), ...narrow, ...compact, across];
}
