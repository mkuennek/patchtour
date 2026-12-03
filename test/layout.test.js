import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const source = fs.readFileSync(new URL('../app/layout.js', import.meta.url), 'utf8');
const context = vm.createContext({});
vm.runInContext(source, context);
const { layoutMap, levelCacheKey } = context;

const graph = (name, ids, links) => ({ name, nodes: ids.map((id) => ({ id })),
  edges: links.map(([from, to, label = 'uses', status = 'added']) => ({ from, to, label, status })) });
const sample = graph('sample', ['cli', 'config', 'runner', 'fetch', 'cache', 'renderers', 'report', 'network', 'packaging'], [
  ['cli', 'config', 'loads settings from'], ['cli', 'cache', 'opens'], ['cli', 'runner', 'checks URLs with'],
  ['cli', 'renderers', 'formats report with'], ['cli', 'fetch', 'checked each URL with', 'removed'],
  ['cli', 'report', 'printed report with', 'removed'], ['runner', 'config', 'reads limits from'],
  ['runner', 'cache', 'reads and stores results in'], ['runner', 'fetch', 'checks one URL with'],
  ['fetch', 'network', 'sends HEAD/GET to', 'unchanged'],
]);
const after = graph('after', ['cli', 'runner', 'renderers', 'config', 'fetch', 'cache', 'network'], [
  ['cli', 'config', 'loads settings from'], ['cli', 'cache', 'opens'], ['cli', 'runner', 'checks URLs with'],
  ['cli', 'renderers', 'formats report with'], ['runner', 'config', 'reads limits from'],
  ['runner', 'cache', 'reads/writes results'], ['runner', 'fetch', 'checks one URL with'],
  ['fetch', 'network', 'sends requests to', 'unchanged'],
]);
const before = graph('before', ['cli', 'fetch', 'report', 'network'], [
  ['cli', 'fetch', 'checks each URL with', 'removed'], ['cli', 'report', 'printed report with', 'removed'],
  ['fetch', 'network', 'sends requests to', 'unchanged'],
]);
const fixtures = [sample,
  graph('old sample', sample.nodes.map((n) => n.id), [...sample.edges.map((e) => [e.from, e.to, e.label, e.status]),
    ['cache', 'fetch', 'serialises Result from'], ['renderers', 'fetch', 'renders Result from'],
    ['report', 'fetch', 'rendered Result from', 'removed']]),
  graph('six-node chain', ['A', 'B', 'C', 'D', 'E', 'F'], [['A', 'B'], ['B', 'C'], ['C', 'D'], ['D', 'E'], ['E', 'F']]),
  graph('fan-out', ['A', 'B', 'C', 'D', 'E', 'F'], ['B', 'C', 'D', 'E', 'F'].map((id) => ['A', id, `uses ${id}`])),
  graph('diamond and skip', ['A', 'B', 'C', 'D'], [['A', 'B'], ['B', 'C'], ['C', 'D'], ['A', 'D', 'skips B and C']]),
  graph('cycle and tail', ['A', 'B', 'C'], [['A', 'B', 'calls B'], ['B', 'A', 'calls A', 'removed'], ['B', 'C', 'uses C']]),
  graph('dense', Array.from({ length: 12 }, (_, i) => String(i)), [
    ['0', '1'], ['0', '2'], ['0', '3'], ['1', '4'], ['1', '5'], ['2', '4'], ['2', '6'], ['3', '5'], ['3', '6'],
    ['4', '7'], ['5', '7'], ['5', '8'], ['6', '8'], ['7', '9'], ['8', '9'], ['8', '10'], ['9', '11'], ['0', '11', 'long dependency'],
  ]),
  graph('unconnected nodes', ['A', 'B', 'C', 'D'], []),
  graph('parallel edges', ['A', 'B'], [['A', 'B', 'old relationship', 'removed'], ['A', 'B', 'new relationship', 'added']]),
  after, before,
];

// Sample every cubic at sub-pixel intervals (using its control polygon length).
function samplePath(d) {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi);
  assert.equal(tokens.shift(), 'M');
  let p = { x: Number(tokens.shift()), y: Number(tokens.shift()) };
  const points = [p];
  while (tokens.length) {
    assert.equal(tokens.shift(), 'C', 'smooth cubic path commands');
    const c = [p];
    for (let i = 0; i < 3; i++) c.push({ x: Number(tokens.shift()), y: Number(tokens.shift()) });
    assert.ok(c.every((v) => Number.isFinite(v.x) && Number.isFinite(v.y)));
    const length = c.slice(1).reduce((s, v, i) => s + Math.hypot(v.x - c[i].x, v.y - c[i].y), 0);
    const steps = Math.max(100, Math.ceil(length * 2));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, s = 1 - t;
      points.push({ x: s ** 3 * c[0].x + 3 * s * s * t * c[1].x + 3 * s * t * t * c[2].x + t ** 3 * c[3].x,
        y: s ** 3 * c[0].y + 3 * s * s * t * c[1].y + 3 * s * t * t * c[2].y + t ** 3 * c[3].y });
    }
    p = c[3];
  }
  return points;
}
const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const inside = (p, b, inset = 0) => p.x > b.x + inset && p.x < b.x + b.w - inset && p.y > b.y + inset && p.y < b.y + b.h - inset;
function onBorder(p, n) {
  const near = (a, b) => Math.abs(a - b) < 0.002;
  return ((near(p.x, n.x) || near(p.x, n.x + n.w)) && p.y >= n.y - 0.002 && p.y <= n.y + n.h + 0.002)
    || ((near(p.y, n.y) || near(p.y, n.y + n.h)) && p.x >= n.x - 0.002 && p.x <= n.x + n.w + 0.002);
}
function verify(fixture, dir, options = {}) {
  const opts = { dir, box: { w: 640, h: 560 }, ...options };
  const original = JSON.stringify(fixture);
  const l = layoutMap(fixture.nodes, fixture.edges, opts);
  assert.equal(JSON.stringify(fixture), original, 'inputs are not mutated');
  assert.equal(JSON.stringify(l), JSON.stringify(layoutMap(fixture.nodes, fixture.edges, opts)), 'deterministic');
  assert.ok(Number.isFinite(l.w) && Number.isFinite(l.h));
  assert.equal(l.dir, dir);
  assert.equal(l.nodes.length, fixture.nodes.length);
  const boxes = new Map(l.nodes.map((n) => [n.id, n]));
  const within = (r) => r.x >= -0.002 && r.y >= -0.002 && r.x + r.w <= l.w + 0.002 && r.y + r.h <= l.h + 0.002;
  l.nodes.forEach((n, i) => {
    assert.equal(n.id, fixture.nodes[i].id);
    assert.equal(n.w, opts.nodeW ?? 184, 'natural box width');
    assert.equal(n.h, opts.nodeH ?? 84, 'natural box height');
    assert.ok(within(n), `node ${n.id} in canvas`);
    l.nodes.slice(i + 1).forEach((b) => assert.ok(!overlaps(n, b), `boxes ${n.id}/${b.id} overlap`));
  });
  const valid = fixture.edges.filter((e) => boxes.has(e.from) && boxes.has(e.to) && e.from !== e.to);
  assert.equal(l.edges.length, valid.length);
  const labels = [], sampled = l.edges.map((e) => samplePath(e.d));
  l.edges.forEach((e, i) => {
    assert.equal(e.edge, valid[i], 'input reference and order preserved, one result per edge');
    assert.ok(Number.isFinite(e.labelAt.x) && Number.isFinite(e.labelAt.y), 'always has hover coordinates');
    const points = sampled[i];
    assert.ok(onBorder(points[0], boxes.get(e.edge.from)), 'starts at true source border');
    assert.ok(onBorder(points.at(-1), boxes.get(e.edge.to)), 'ends at true target border');
    const tip = points.at(-1), before = points.at(-2);
    const tangent = dir === 'down' ? [tip.x - before.x, tip.y - before.y] : [tip.y - before.y, tip.x - before.x];
    assert.ok(Math.abs(tangent[0]) < Math.abs(tangent[1]) * 0.05 + 0.001, 'arrow arrives perpendicular to box');
    for (const n of l.nodes) if (n.id !== e.edge.from && n.id !== e.edge.to) {
      assert.ok(!points.some((p) => inside(p, n, 1)), `${e.edge.from}→${e.edge.to} enters ${n.id}`);
    }
    points.forEach((p) => assert.ok(within({ ...p, w: 0, h: 0 }), 'path in canvas'));
    if (e.label) {
      const r = { x: e.label.x - e.label.w / 2, y: e.label.y - e.label.h / 2, w: e.label.w, h: e.label.h };
      assert.ok(within(r), 'label in canvas');
      l.nodes.forEach((n) => assert.ok(!overlaps(r, n), 'label avoids boxes'));
      labels.forEach((other) => assert.ok(!overlaps(r, other), 'labels do not overlap'));
      sampled.forEach((other, j) => {
        if (i !== j) assert.ok(!other.some((p) => inside(p, r)), 'placed label avoids other edge paths');
      });
      labels.push(r);
    }
  });
  return l;
}

for (const fixture of fixtures) for (const dir of ['down', 'right']) {
  test(`layout: ${fixture.name}, ${dir}`, () => verify(fixture, dir));
}
test('sample places at least nine of ten labels without hiding changed relationships', () => {
  const l = layoutMap(sample.nodes, sample.edges, { dir: 'down', box: { w: 640, h: 560 } });
  assert.ok(l.edges.filter((e) => e.label).length >= 9, `only ${l.edges.filter((e) => e.label).length} labels placed`);
});
test('long edges take their own lanes; chains form a straight spine', () => {
  for (const dir of ['down', 'right']) {
    const l = layoutMap(fixtures[2].nodes, fixtures[2].edges, { dir });
    const coordinates = l.nodes.map((n) => dir === 'down' ? n.x : n.y);
    assert.ok(Math.max(...coordinates) - Math.min(...coordinates) < 0.01);
    const skip = layoutMap(fixtures[4].nodes, fixtures[4].edges, { dir });
    assert.ok((skip.edges.at(-1).d.match(/C/g) ?? []).length >= 5, 'one gap curve and dummy slab per intermediate rank');
    const bounds = [...skip.nodes];
    skip.edges.forEach((e) => {
      bounds.push(...samplePath(e.d).map((p) => ({ ...p, w: 0, h: 0 })));
      if (e.label) bounds.push({ x: e.label.x - e.label.w / 2, y: e.label.y - e.label.h / 2, w: e.label.w, h: e.label.h });
    });
    assert.ok(Math.abs(skip.w - Math.max(...bounds.map((b) => b.x + b.w)) - 16) < 0.002, 'compact right boundary');
    assert.ok(Math.abs(skip.h - Math.max(...bounds.map((b) => b.y + b.h)) - 16) < 0.002, 'compact bottom boundary');
  }
});
test('long lanes stay straight between their endpoint gaps and hug nearby boxes', () => {
  for (const dir of ['down', 'right']) for (const fixture of [fixtures[4], fixtures[6]]) {
    const l = verify(fixture, dir);
    const start = l.nodes.find((n) => n.id === (fixture === fixtures[4] ? 'B' : '1'));
    const end = l.nodes.find((n) => n.id === (fixture === fixtures[4] ? 'C' : '9'));
    const lower = dir === 'down' ? start.y : start.x;
    const upper = dir === 'down' ? end.y + end.h : end.x + end.w;
    const points = samplePath(l.edges.at(-1).d).filter((p) => (dir === 'down' ? p.y : p.x) >= lower
      && (dir === 'down' ? p.y : p.x) <= upper);
    const across = points.map((p) => dir === 'down' ? p.x : p.y);
    assert.ok(across.length > 100);
    assert.ok(Math.max(...across) - Math.min(...across) < 0.002, 'no intermediate lane wobble or bend');
    if (fixture === fixtures[4]) {
      const lane = across[0], left = dir === 'down' ? start.x : start.y, size = dir === 'down' ? start.w : start.h;
      const clearance = lane < left ? left - lane : lane - left - size;
      assert.ok(clearance >= 18 && clearance <= 20.002, 'outer lane pulled in to its neighbour');
    }
  }
});
test('parallel and opposing edges have visibly distinct paths', () => {
  for (const fixture of [fixtures[5], fixtures[8]]) for (const dir of ['down', 'right']) {
    const l = layoutMap(fixture.nodes, fixture.edges, { dir });
    const a = samplePath(l.edges[0].d), b = samplePath(l.edges[1].d);
    assert.ok(Math.hypot(a[0].x - b[fixture === fixtures[5] ? b.length - 1 : 0].x,
      a[0].y - b[fixture === fixtures[5] ? b.length - 1 : 0].y) >= 12, 'separate source/target ports');
  }
});
test('unknown endpoints and self loops are ignored; unlabeled edges retain a hover position', () => {
  const fixture = graph('invalid', ['A', 'B'], [['A', 'A'], ['A', 'missing'], ['missing', 'B'], ['A', 'B', '']]);
  for (const dir of ['down', 'right']) {
    const l = verify(fixture, dir);
    assert.equal(l.edges.length, 1); assert.equal(l.edges[0].label, null);
  }
});
test('custom dimensions, measurement and gaps stay natural-sized even in a tiny box', () => {
  for (const dir of ['down', 'right']) {
    const l = verify(fixtures[4], dir, { nodeW: 220, nodeH: 96, gapNode: 30, gapRank: 100, pad: 28,
      labelH: 22, measure: (text) => text.length * 9, box: { w: 10, h: 10 } });
    l.edges.filter((e) => e.label).forEach((e) => {
      assert.equal(e.label.w, e.edge.label.length * 9 + 10); assert.equal(e.label.h, 22);
    });
  }
});
test('auto compares aspect ratios and defaults to down', () => {
  const fixture = fixtures[2];
  assert.equal(layoutMap(fixture.nodes, fixture.edges).dir, 'down');
  assert.equal(layoutMap(fixture.nodes, fixture.edges, { box: { w: 200, h: 1800 } }).dir, 'down');
  assert.equal(layoutMap(fixture.nodes, fixture.edges, { dir: 'auto', box: { w: 1800, h: 200 } }).dir, 'right');
  assert.equal(layoutMap(fixture.nodes, fixture.edges, { dir: 'down', box: { w: 1800, h: 200 } }).dir, 'down');
  const down = layoutMap(fixture.nodes, fixture.edges, { dir: 'down' });
  const right = layoutMap(fixture.nodes, fixture.edges, { dir: 'right' });
  const tiedAspect = Math.sqrt(down.w / down.h * right.w / right.h);
  assert.equal(layoutMap(fixture.nodes, fixture.edges, { box: { w: tiedAspect, h: 1 } }).dir, 'down', 'close fits prefer down');
});
test('separate after and before maps fit beside the review content', () => {
  for (const [fixture, maxW, maxH, minLabels] of [[after, 680, 600, 7], [before, 440, 420, 3]]) {
    const l = verify(fixture, 'down', { nodeW: 184, nodeH: 78 });
    assert.ok(l.w <= maxW && l.h <= maxH, `${fixture.name}: ${l.w} × ${l.h}`);
    assert.ok(l.edges.filter((e) => e.label).length >= minLabels, `${fixture.name}: too few labels`);
  }
});
test('compact sample and dense default map have bounded heights', () => {
  const compact = { ...sample, nodes: sample.nodes.filter((n) => n.id !== 'packaging') };
  const l = verify(compact, 'down', { nodeW: 150, nodeH: 40, gapRank: 44, maxGapRank: 64 });
  assert.ok(l.w <= 700 && l.h <= 420, `compact sample: ${l.w} × ${l.h}`);
  const dense = verify(fixtures[6], 'down');
  assert.ok(dense.h <= 1000, `dense height: ${dense.h}`);
});
test('rank gaps respect the orientation default and explicit maximum', () => {
  for (const dir of ['down', 'right']) for (const maxGapRank of [undefined, 64, 30]) {
    const l = verify(sample, dir, { maxGapRank });
    const starts = [...new Set(l.nodes.map((n) => dir === 'down' ? n.y : n.x))].sort((a, b) => a - b);
    const along = dir === 'down' ? 84 : 184, cap = maxGapRank ?? (dir === 'down' ? 84 : 170);
    starts.slice(1).forEach((v, i) => assert.ok(v - starts[i] - along <= cap + 0.002, 'rank gap is capped'));
  }
});
test('oversized labels use hover rather than expanding a capped map', () => {
  const fixture = graph('oversized label', ['A', 'B'], [['A', 'B', 'a'.repeat(1000)]]);
  for (const dir of ['down', 'right']) {
    const l = verify(fixture, dir);
    assert.equal(l.edges[0].label, null);
    assert.ok(l.w <= 570 && l.h <= 284);
    const hover = l.edges[0].labelAt;
    assert.ok(hover.x >= 0 && hover.x <= l.w && hover.y >= 0 && hover.y <= l.h);
  }
});
test('empty input has a finite canvas', () => {
  for (const dir of ['down', 'right']) verify({ nodes: [], edges: [] }, dir);
});

test('bands pin the surroundings to the first and last row, around the subject', () => {
  // user and ci use the subject; db and queue are used by it; queue also calls back into it.
  const fixture = graph('banded', ['user', 'api', 'worker', 'store', 'idle', 'db', 'queue', 'ci'], [
    ['user', 'api'], ['ci', 'worker'], ['api', 'worker'], ['api', 'db'], ['worker', 'store'], ['store', 'db'],
    ['worker', 'queue'], ['queue', 'api', 'calls back'],
  ]);
  const band = (id) => (['user', 'ci'].includes(id) ? 'top' : ['db', 'queue'].includes(id) ? 'bottom' : null);
  for (const dir of ['down', 'right']) {
    const l = verify(fixture, dir, { band });
    const along = (id) => { const n = l.nodes.find((x) => x.id === id); return dir === 'down' ? n.y : n.x; };
    const subject = ['api', 'worker', 'store', 'idle'].map(along);
    assert.equal(along('user'), along('ci'));
    assert.equal(along('db'), along('queue'));
    assert.ok(along('user') < Math.min(...subject), 'top band comes first');
    assert.ok(along('db') > Math.max(...subject), 'bottom band comes last');
    assert.ok(along('idle') > along('store'), 'an unconnected subject node gets a row inside the subject');
  }
});

test('heightOf gives a row its tallest box and arrows start at each box edge', () => {
  const { nodes, edges } = graph('heights', ['user', 'app', 'db'], [['user', 'app', 'uses'], ['app', 'db', 'reads']]);
  const band = (id) => (id === 'user' ? 'top' : id === 'db' ? 'bottom' : null);
  const L = layoutMap(nodes, edges, { dir: 'down', band, nodeW: 200, nodeH: 120, heightOf: (id) => (id === 'app' ? null : 60) });
  const box = Object.fromEntries(L.nodes.map((n) => [n.id, n]));
  assert.deepEqual([box.user.h, box.app.h, box.db.h], [60, 120, 60]);
  assert.ok(box.app.y >= box.user.y + 60 && box.db.y >= box.app.y + 120, 'rows do not overlap');
  const plain = layoutMap(nodes, edges, { dir: 'down', band, nodeW: 200, nodeH: 120 });
  assert.ok(L.h < plain.h - 100, 'short rows make the picture shorter');
  const start = (d) => Number(d.match(/^M[\d.]+,([\d.]+)/)[1]);
  assert.ok(Math.abs(start(L.edges.find((e) => e.edge.from === 'user').d) - (box.user.y + 60)) < 1, 'an arrow leaves from the bottom of a short box');
});

test('the boundary name is reserved: no arrow label lands on it, and hover spots avoid it too', () => {
  const banded = graph('banded', ['user', 'api', 'worker', 'store', 'idle', 'db', 'queue', 'ci'], [
    ['user', 'api', 'sends requests to'], ['ci', 'worker', 'deploys'], ['api', 'worker', 'queues jobs for'],
    ['api', 'db', 'reads accounts from'], ['worker', 'store', 'writes blobs to'], ['store', 'db', 'indexes in'],
    ['worker', 'queue', 'publishes to'], ['queue', 'api', 'calls back'],
  ]);
  const outer = new Set(['user', 'ci', 'db', 'queue']);
  const band = (id) => (['user', 'ci'].includes(id) ? 'top' : ['db', 'queue'].includes(id) ? 'bottom' : null);
  // As an Architecture level draws it: arrows from the subject down to its surroundings put their
  // labels in the frame's bottom band, right where the name goes unless it is reserved.
  const level = { nodeW: 252, nodeH: 106, maxGapRank: 68, gapRank: 50, gapNode: 28, pad: 14, measure: (s) => s.length * 6.9 };
  const down = (inner, below, links) => [graph('level', [...inner, ...below], links), { ...level, band: (id) => below.includes(id) ? 'bottom' : null }, (id) => inner.includes(id)];
  const cases = [[banded, { band }, (id) => !outer.has(id)],
    down(['api', 'worker'], ['db', 'logs'], [['api', 'db', 'reads accounts from'], ['worker', 'logs', 'writes'], ['api', 'worker', 'queues']]),
    down(['a'], ['x', 'y'], [['a', 'x', 'pushes images to'], ['a', 'y', 'installs']]),
    down(['a', 'b'], ['x'], [['a', 'x', 'pushes images to'], ['b', 'x', 'installs']]),
    ...fixtures.map((f) => [f, {}, (id) => id !== f.nodes[0]?.id])];
  let checked = 0;
  for (const [fixture, extra, inside] of cases) for (const dir of ['down', 'right']) {
    const text = 'Some subject · Container';
    const l = verify(fixture, dir, { ...extra, frame: { inside, text } });
    const subject = l.nodes.filter((n) => inside(n.id));
    if (!subject.length) { assert.equal(l.frame, undefined); continue; }
    const f = l.frame, r = f.label;
    assert.ok(r.w >= text.length * 6.6, 'the name is measured');
    assert.ok(r.x >= f.x && r.x + r.w <= f.x + f.w + 0.002 && r.y >= f.y && r.y + r.h <= f.y + f.h + 0.002, 'the name sits inside its frame');
    assert.ok(f.x >= -0.002 && f.y >= -0.002 && f.x + f.w <= l.w + 0.002 && f.y + f.h <= l.h + 0.002, 'the frame is in the canvas');
    subject.forEach((n) => assert.ok(n.x > f.x && n.y > f.y && n.x + n.w < f.x + f.w && n.y + n.h < f.y + f.h, `${n.id} inside the frame`));
    l.nodes.forEach((n) => assert.ok(!overlaps(r, n), `the name avoids ${n.id}`));
    for (const e of l.edges) {
      if (e.label) {
        const box = { x: e.label.x - e.label.w / 2, y: e.label.y - e.label.h / 2, w: e.label.w, h: e.label.h };
        assert.ok(!overlaps(box, r), `${fixture.name} ${dir}: "${e.edge.label}" lands on the boundary name`);
        // Not tight beside it either: the name keeps clear room around it.
        const room = { x: r.x - 55, y: r.y - 7, w: r.w + 110, h: r.h + 14 };
        assert.ok(!overlaps(box, room), `${fixture.name} ${dir}: "${e.edge.label}" crowds the boundary name`);
        checked++;
      }
      assert.ok(e.label ? e.spots.length === 0 : Array.isArray(e.spots));
      for (const s of e.spots) {
        const box = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
        assert.ok(!overlaps(box, { x: r.x - 55, y: r.y - 7, w: r.w + 110, h: r.h + 14 }), "a hover spot keeps clear of the boundary name");
        l.nodes.forEach((n) => assert.ok(!overlaps(box, n), 'a hover spot avoids boxes'));
      }
    }
  }
  assert.ok(checked > 40, `only ${checked} placed labels checked`);
});

test('a lit label shows on its own arrow: hover spots keep clear only of the arrows lit with it', () => {
  // A hub with a fan of labelled arrows, as an Architecture level draws it: most labels cannot be
  // placed at rest, but while one end is hovered the arrows that do not touch it are dimmed.
  const level = { nodeW: 252, nodeH: 106, maxGapRank: 68, gapRank: 50, gapNode: 28, pad: 14, measure: (s) => s.length * 6.9 };
  const hub = graph('hub', ['web', 'eval', 'tests', 'work', 'live', 'diagrams', 'demo', 'reader', 'rules', 'core'], [
    ['web', 'work', 'runs', 'unchanged'], ['eval', 'work', 'counts words on'], ['tests', 'rules', 'runs'],
    ['work', 'live', 'opens'], ['work', 'diagrams', 'draws pictures with', 'unchanged'], ['work', 'demo', 'plays demos with'],
    ['work', 'reader', 'shows files with'], ['work', 'rules', 'decides layout with'], ['work', 'core', 'loads data from', 'unchanged'],
    ['live', 'core', 'proxies through'], ['reader', 'core', 'reads files from'], ['demo', 'core', 'loads frames from'],
  ]);
  const band = (id) => (['web', 'eval', 'tests'].includes(id) ? 'top' : id === 'core' ? 'bottom' : null);
  let unplaced = 0, lit = 0;
  for (const fixture of [hub, ...fixtures]) for (const dir of ['down', 'right']) {
    const opts = fixture === hub ? { ...level, band, frame: { inside: (id) => !band(id), text: 'Review page · Container' } } : {};
    const l = verify(fixture, dir, opts);
    const sampled = l.edges.map((e) => samplePath(e.d));
    l.edges.forEach((e, i) => {
      if (e.label) return assert.equal(JSON.stringify([e.spots, e.spotsFrom, e.spotsTo]), "[[],[],[]]");
      if (!e.edge.label) return;
      unplaced++;
      if (e.spotsFrom.length || e.spotsTo.length) lit++;
      for (const [end, spots] of [['from', e.spotsFrom], ['to', e.spotsTo], [null, e.spots]]) for (const s of spots) {
        const r = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= l.w + 0.002 && r.y + r.h <= l.h + 0.002, 'a hover spot is in the canvas');
        l.nodes.forEach((n) => assert.ok(!overlaps(r, n), 'a hover spot avoids boxes'));
        if (l.frame) assert.ok(!overlaps(r, l.frame.label), 'a hover spot avoids the boundary name');
        l.edges.forEach((o, j) => {
          if (j === i) return;
          const litWith = end ? [o.edge.from, o.edge.to].includes(e.edge[end]) : [o.edge.from, o.edge.to].some((x) => [e.edge.from, e.edge.to].includes(x));
          if (!litWith) return;
          assert.ok(!sampled[j].some((p) => inside(p, r)), `"${e.edge.label}" lit from its ${end ?? 'ends'} lands on another lit arrow`);
          if (o.label) assert.ok(!overlaps(r, { x: o.label.x - o.label.w / 2, y: o.label.y - o.label.h / 2, w: o.label.w, h: o.label.h }), 'a hover spot avoids lit labels');
        });
      }
      assert.ok(e.spotsFrom.length >= e.spots.length && e.spotsTo.length >= e.spots.length, 'one lit end is never stricter than both');
    });
  }
  assert.ok(unplaced >= 5, `only ${unplaced} labels unplaced at rest`);
  assert.ok(lit / unplaced >= 0.6, `only ${lit} of ${unplaced} unplaced labels can show on their arrow when lit`);
});

test('a boundary name longer than its frame is cut inside it, keeping its kind', () => {
  const name = `${'A very long part name that keeps going '.repeat(2).trim()} · Container`;
  for (const dir of ['down', 'right']) {
    const l = layoutMap([{ id: 'a' }], [], { dir, nodeW: 252, nodeH: 106, pad: 14, measure: (s) => s.length * 6.9,
      frame: { inside: () => true, text: name, measure: (s) => s.length * 7.1 } });
    const f = l.frame;
    assert.equal(f.text.full, name);
    assert.ok(f.text.value.endsWith('… · Container'), f.text.value);
    assert.ok(f.label.w <= f.w - 12, 'the name fits inside the frame');
    assert.ok(f.label.x >= f.x && f.label.x + f.label.w <= f.x + f.w, 'its text stays in the frame');
    assert.ok(f.x + f.w <= l.w && f.label.x + f.label.w <= l.w, 'and in the canvas');
    assert.ok(l.w < 320, `the canvas stays fitted to the box: ${l.w}`);
  }
  const short = layoutMap([{ id: 'a' }], [], { frame: { inside: () => true, text: 'Core · Container' } });
  assert.equal(short.frame.text.value, 'Core · Container', 'a name that fits is kept whole');
  const huge = layoutMap([{ id: 'a' }], [], { frame: { inside: () => true, text: 'x'.repeat(200) } });
  assert.ok(huge.frame.text.value.endsWith('…') && huge.frame.label.w <= huge.frame.w - 12, 'without a kind, the name alone is cut');
});

test('the level cache key changes with the boundary name, membership, heights, boxes and arrows', () => {
  const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const edges = [{ from: 'a', to: 'b', label: 'uses', status: 'added' }];
  const opts = { nodeW: 252, frame: { text: 'Part · Container' }, heightOf: (id, w) => id === 'c' ? (w < 240 ? 90 : 72) : null };
  const inside = new Set(['a', 'b']);
  const key = levelCacheKey(nodes, edges, opts, inside);
  assert.equal(key, levelCacheKey(nodes.map((n) => ({ ...n })), edges.map((e) => ({ ...e })), { ...opts }, new Set(inside)), 'equal inputs, equal key');
  const differs = [
    levelCacheKey(nodes, edges, { ...opts, frame: { text: 'Renamed part · Container' } }, inside),
    levelCacheKey(nodes, edges, opts, new Set(['a'])),
    levelCacheKey(nodes, edges, { ...opts, heightOf: () => 90 }, inside),
    levelCacheKey(nodes.slice(0, 2), edges, opts, inside),
    levelCacheKey(nodes, [{ ...edges[0], label: 'calls' }], opts, inside),
    levelCacheKey(nodes, [{ ...edges[0], status: 'removed' }], opts, inside),
  ];
  differs.forEach((other, i) => assert.notEqual(other, key, `change ${i} keeps the key`));
});

test('a large level stays quick: 30 boxes and 60 arrows, hover spots only when first read', () => {
  // CPU budgets are a local benchmark. Lazy computation and cache reuse run on every host.
  const benchmark = process.env.PATCHTOUR_LAYOUT_BENCHMARK === '1';
  const cpuMillis = (start) => {
    const { user, system } = process.cpuUsage(start);
    return (user + system) / 1000;
  };
  const { layoutMap, levelCandidates } = new Function(source + "\nreturn { layoutMap, levelCandidates };")();
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ids = Array.from({ length: 30 }, (_, i) => `n${i}`), inside = new Set(ids.slice(0, 24));
  const edges = [], seen = new Set();
  while (edges.length < 60) {
    const a = Math.floor(random() * 30), b = Math.floor(random() * 30);
    if (a === b || seen.has(`${a}>${b}`)) continue;
    seen.add(`${a}>${b}`);
    edges.push({ from: ids[a], to: ids[b], label: ['reads data from', 'calls', 'sends events to', 'renders with'][edges.length % 4], status: edges.length % 5 ? 'unchanged' : 'added' });
  }
  const opts = { dir: 'down', nodeW: 252, nodeH: 106, maxGapRank: 68, gapRank: 50, gapNode: 28, pad: 14, measure: (s) => s.length * 6.9,
    band: (id) => inside.has(id) ? null : Number(id.slice(1)) % 2 ? 'top' : 'bottom', frame: { inside: (id) => inside.has(id), text: 'Big system · Container' } };
  const nodes = ids.map((id) => ({ id }));
  let t = process.cpuUsage();
  const one = layoutMap(nodes, edges, opts);
  const single = cpuMillis(t);
  if (benchmark) assert.ok(single < 2000, `one layout took ${Math.round(single)}ms (it took over 6s when every layout scanned its hover spots)`);
  assert.equal(typeof Object.getOwnPropertyDescriptor(one.edges[0], 'spotsFrom').get, 'function', 'hover spots wait until a hover reads them');
  t = process.cpuUsage();
  const all = levelCandidates(nodes, edges, opts, inside);
  const cold = cpuMillis(t);
  assert.ok(all.length > 1);
  if (benchmark) assert.ok(cold < 3000, `all ${all.length} candidate layouts took ${Math.round(cold)}ms of CPU time`);
  const keys = ['spots', 'spotsFrom', 'spotsTo'];
  for (const candidate of all) for (const edge of candidate.edges) for (const key of keys) {
    assert.equal(typeof Object.getOwnPropertyDescriptor(edge, key).get, 'function');
  }
  t = process.cpuUsage();
  let spots = 0;
  for (const edge of one.edges) for (const key of keys) {
    const first = edge[key];
    assert.equal(edge[key], first, 'repeated hovers reuse the same result');
    spots += first.length;
  }
  assert.ok(spots > 0);
  if (benchmark) assert.ok(cpuMillis(t) < 2000, 'reading every hover spot of the drawn layout is quick too');
});
