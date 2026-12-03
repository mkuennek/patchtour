import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const read = (name) => fs.readFileSync(new URL(`../app/${name}`, import.meta.url), 'utf8');
const { meterBar, largestChange, fileKinds, statusClass, archFileName, archFileStatus, archOutline, archFilter, archGoalReach, archGoalsIn, archFileStory, archFileChanges, archTrail, archParent, archConnections, archKinds, archFilesOf, archFileNoLines, archReopenPath, archQuery, archStoryShows, archCapRuns, archFitScale, archZoomStep, archViewCentre, archScrollTo, archOutlineModel, archRoute, archRunsHold, archRangeList, archPickLayout, archKeyItems, archElsewhere, ARCH_FLOOR } = new Function(
  `${read('presentation.js')}\n${read('arch-model.js')}\nreturn { meterBar, largestChange, fileKinds, statusClass, archFileName, archFileStatus, archOutline, archFilter, archGoalReach, archGoalsIn, archFileStory, archFileChanges, archTrail, archParent, archConnections, archKinds, archFilesOf, archFileNoLines, archReopenPath, archQuery, archStoryShows, archCapRuns, archFitScale, archZoomStep, archViewCentre, archScrollTo, archOutlineModel, archRoute, archRunsHold, archRangeList, archPickLayout, archKeyItems, archElsewhere, ARCH_FLOOR };`,
)();

// A small system: one container with two changed components and one unchanged one,
// a person, and three files. Goal "fast" touches the parser; "tidy" is housekeeping.
const el = (id, type, parent, status, extra = {}) => ({ id, type, parent, name: extra.name ?? id, description: '', status, children: [], files: [],
  additions: 0, deletions: 0, findings: [], intents: [], changes: [], ...extra });
function sample() {
  const elements = [
    el('sys', 'system', null, 'changed', { name: 'Shop', children: ['web'], files: [0, 1, 2], additions: 70, deletions: 12, findings: ['f1', 'f2'], intents: ['fast', 'tidy'] }),
    el('user', 'person', null, 'unchanged', { name: 'Buyer' }),
    el('web', 'container', 'sys', 'changed', { name: 'Web app', children: ['parser', 'render', 'legacy'], files: [0, 1, 2], additions: 70, deletions: 12, findings: ['f1', 'f2'], intents: ['fast', 'tidy'] }),
    el('parser', 'component', 'web', 'changed', { name: 'Parser', files: [0, 1], additions: 60, deletions: 10, findings: ['f1', 'f2'], intents: ['fast', 'tidy'] }),
    el('render', 'component', 'web', 'added', { name: 'Renderer', files: [2], additions: 10, deletions: 2, intents: ['tidy'] }),
    el('legacy', 'component', 'web', 'unchanged', { name: 'Legacy' }),
  ];
  const files = [
    { path: 'src/parse.js', status: 'modified', kind: 'code', additions: 50, deletions: 10, component: 'parser' },
    { path: 'test/parse.test.js', status: 'added', kind: 'test', additions: 10, deletions: 0, component: 'parser' },
    { path: 'src/view/render.js', oldPath: 'src/render.js', status: 'renamed', kind: 'code', additions: 10, deletions: 2, component: 'render' },
  ];
  const intents = [
    { id: 'fast', number: 1, title: 'Parsing is fast', changes: [
      { key: 'fast/loop', title: 'One pass over the input', files: [0], excerpts: [{ file: 0, hunk: 0, from: 0, to: 9 }, { file: 0, hunk: 1, from: 2, to: 5 }] },
      { key: 'fast/tests', title: 'Tests for the single pass', files: [1], excerpts: [{ file: 1, hunk: 0, from: 0, to: 9 }] },
    ] },
    { id: 'tidy', number: null, housekeeping: true, title: 'Renames', changes: [
      { key: 'tidy/rename', title: 'Move the renderer', mechanical: true, files: [0, 2], excerpts: [{ file: 0, hunk: 2, from: 0, to: 2 }, { file: 2, hunk: 0, from: 0, to: 11 }] },
    ] },
  ];
  const findings = [
    { id: 'f1', severity: 'high', title: 'Drops the last token', change: 'fast/loop', path: 'src/parse.js', row: { file: 0, hunk: 0, row: 3 } },
    { id: 'f2', severity: 'low', title: 'Slower on tiny inputs', change: 'fast/loop', path: 'src/parse.js', row: null },
  ];
  const relations = [
    { from: 'user', to: 'parser', label: 'types into', status: 'unchanged' },
    { from: 'parser', to: 'render', label: 'hands tokens to', status: 'added' },
    { from: 'parser', to: 'legacy', label: 'called', status: 'removed' },
    { from: 'parser', to: 'render', label: 'duplicate', status: 'added' },
  ];
  return { elements, files, intents, findings, relations, root: 'sys', start: 'web', views: { context: {}, sys: {}, web: {} } };
}

test('the change meter is relative to the largest sibling, with a visible minimum', () => {
  assert.deepEqual(meterBar(0, 0, 100), { total: 0, width: 0, added: 0, removed: 0 });
  const half = meterBar(30, 20, 100);
  assert.equal(half.width, 0.5);
  assert.equal(half.added, 0.6);
  assert.equal(half.removed, 0.4);
  assert.equal(meterBar(1, 0, 1000).width, 0.06, 'anything changed is at least 6% long');
  assert.equal(meterBar(200, 0, 100).width, 1, 'never longer than the track');
  assert.equal(largestChange([{ additions: 3, deletions: 4 }, { additions: 10, deletions: 0 }]), 10);
  assert.equal(largestChange([]), 0);
});

test('a status reaches a class attribute only as one of the fixed words', () => {
  for (const s of ['added', 'changed', 'removed', 'renamed', 'unchanged']) assert.equal(statusClass(s), s);
  assert.equal(statusClass('x" onmouseover="alert(1)'), 'unchanged');
  assert.equal(statusClass('constructor'), 'unchanged');
  assert.equal(statusClass(undefined, 'changed'), 'changed');
});

test('file names split into base and directory; file statuses use the map words', () => {
  assert.deepEqual(archFileName('src/view/render.js'), { base: 'render.js', dir: 'src/view/' });
  assert.deepEqual(archFileName('README.md'), { base: 'README.md', dir: '' });
  const { files } = sample();
  assert.deepEqual(files.map(archFileStatus), ['changed', 'added', 'renamed']);
  assert.equal(archFileStatus({ status: 'deleted', path: 'x' }), 'removed');
});

test('the outline is system › containers › components › files, changed parts only by default', () => {
  const data = sample();
  const [sys] = archOutline(data);
  assert.equal(sys.name, 'Shop');
  assert.deepEqual(sys.children.map((n) => n.name), ['Web app'], 'people are left out');
  const web = sys.children[0];
  assert.deepEqual(web.children.map((n) => n.name), ['Parser', 'Renderer'], 'largest first, unchanged left out');
  const parser = web.children[0];
  assert.deepEqual(parser.children.map((n) => [n.type, n.name, n.dir, n.key]), [['file', 'parse.js', 'src/', 'file:0'], ['file', 'parse.test.js', 'test/', 'file:1']]);
  assert.equal(parser.problems, 2);
  assert.equal(parser.children[0].problems, 2, 'a problem anchored in a file counts for that file');
  const all = archOutline(data, { unchanged: true, dismissed: { f1: true } });
  assert.deepEqual(all[0].children[0].children.map((n) => n.name), ['Parser', 'Renderer', 'Legacy'], 'unchanged parts last');
  assert.equal(all[0].children[0].children[0].problems, 1, 'dismissed problems do not count');
});

test('the outline filter keeps matches and their ancestors', () => {
  const tree = archOutline(sample());
  assert.equal(archFilter(tree, '  '), null);
  const found = archFilter(tree, 'RENDER');
  assert.deepEqual([...found.hits].sort(), ['file:2', 'render']);
  assert.deepEqual([...found.keep].sort(), ['file:2', 'render', 'sys', 'web']);
  const path = archFilter(tree, 'test/ parse');
  assert.deepEqual([...path.hits], ['file:1'], 'every word must match the name or path');
  assert.equal(archFilter(tree, 'nothing like this').keep.size, 0);
});

test('a goal reaches the parts and files its changes touch', () => {
  const data = sample();
  const fast = archGoalReach(data, 'fast');
  assert.deepEqual([...fast.files].sort(), [0, 1]);
  assert.ok(fast.elements.has('parser') && fast.elements.has('web') && fast.elements.has('sys'));
  assert.ok(!fast.elements.has('render') && !fast.elements.has('legacy') && !fast.elements.has('user'));
  assert.equal(archGoalReach(data, 'missing'), null);
  const goals = archGoalsIn(data, data.elements.find((e) => e.id === 'parser'));
  assert.deepEqual(goals.map((g) => [g.intent.id, g.files]), [['fast', 2], ['tidy', 1]]);
});

test('a file is explained goal by goal, with its excerpts, problems and routine edits apart', () => {
  const data = sample();
  const story = archFileStory(data, 0, {});
  assert.deepEqual(story.goals.map((g) => g.intent.id), ['fast']);
  const [loop] = story.goals[0].changes;
  assert.equal(loop.change.key, 'fast/loop');
  assert.equal(loop.excerpts.length, 2, 'only the excerpts in this file');
  assert.equal(loop.lines, 14);
  assert.deepEqual(loop.problems.map((f) => f.id), ['f1', 'f2']);
  assert.deepEqual(story.routine.map((r) => r.change.key), ['tidy/rename']);
  assert.equal(story.routineLines, 3);
  assert.deepEqual(archFileStory(data, 0, { f2: true }).goals[0].changes[0].problems.map((f) => f.id), ['f1']);
  assert.deepEqual(archFileChanges(data, 0).map((c) => c.title), ['One pass over the input', 'Move the renderer'], 'routine edits last');
  const tests = archFileStory(data, 1, {});
  assert.deepEqual(tests.goals[0].changes[0].problems, [], 'a problem in another file is not shown here');
  assert.deepEqual(archFileStory(data, 99), { goals: [], routine: [], routineLines: 0, needs: [] });
});

test('the breadcrumb runs from the context to the file; up goes one level at a time', () => {
  const data = sample();
  assert.deepEqual(archTrail(data, 'parser').map((c) => c.name), ['Context', 'Shop', 'Web app', 'Parser']);
  assert.deepEqual(archTrail(data, 'parser', 0).at(-1), { id: 'parser', file: 0, name: 'parse.js', type: 'file' });
  assert.deepEqual(archTrail(data, 'context').map((c) => c.id), ['context']);
  assert.deepEqual(archParent(data, 'parser', 0), { scope: 'parser', file: null });
  assert.deepEqual(archParent(data, 'parser'), { scope: 'web', file: null });
  assert.deepEqual(archParent(data, 'sys'), { scope: 'context', file: null });
  assert.equal(archParent(data, 'context'), null);
  assert.equal(archParent({ ...data, views: {} }, 'sys'), null, 'without a context view the system is the top');
});

test('Uses and Used by come from the relations, one entry per neighbour', () => {
  const { uses, usedBy } = archConnections(sample(), 'parser');
  assert.deepEqual(uses.map((c) => [c.id, c.status]), [['render', 'added'], ['legacy', 'removed']]);
  assert.deepEqual(usedBy.map((c) => [c.id, c.label]), [['user', 'types into']]);
  assert.deepEqual(archConnections(sample(), 'legacy').uses, []);
});

test('files by kind and by size', () => {
  const data = sample();
  const web = data.elements.find((e) => e.id === 'web');
  assert.deepEqual(archKinds(data, web), [{ kind: 'code', files: 2, label: 'code' }, { kind: 'test', files: 1, label: 'test' }]);
  assert.deepEqual(fileKinds({ other: 3, toString: 2, test: 2 }), [{ kind: 'test', files: 2, label: 'tests' }, { kind: 'other', files: 3, label: 'other' }], 'only the three kinds, in order');
  assert.deepEqual(archFilesOf(data, web), [0, 2, 1]);
  assert.deepEqual(archFilesOf(data, null), []);
});

test('a goal that declares it needs another goal\'s change reaches that change\'s files, marked as needed', () => {
  const data = sample();
  // "tidy/rename" is housekeeping's change; goal "fast" says it also needs it ("also" in the map).
  data.intents[0].shared = ['tidy/rename'];
  const fast = archGoalReach(data, 'fast');
  assert.deepEqual([...fast.files].sort(), [0, 1, 2], 'the renamed renderer is lit when goal 1 is highlighted');
  assert.deepEqual([...fast.needs], [2], 'file 0 is goal 1\'s own change, file 2 only needed');
  assert.ok(fast.elements.has('render'));
  const story = archFileStory(data, 2);
  assert.deepEqual(story.needs.map(({ intent, by }) => [intent.id, by.map((x) => x.id)]), [['fast', ['tidy']]]);
  assert.deepEqual(archFileStory(data, 0).needs, [], 'a goal with its own change here is not listed again as needing it');
  assert.deepEqual(archGoalsIn(data, data.elements.find((e) => e.id === 'render')).map((g) => [g.intent.id, g.files]), [['fast', 1], ['tidy', 1]]);
  assert.deepEqual([...archGoalReach(sample(), 'fast').needs], [], 'nothing needed without a declaration');
});

test('a file without changed lines says what it is', () => {
  const kind = (f) => archFileNoLines({ status: 'modified', additions: 0, deletions: 0, ...f })?.text ?? null;
  assert.equal(kind({ path: 'logo.png', binary: true }), 'Image, no lines to count');
  assert.equal(kind({ path: 'app.wasm', binary: true }), 'Not a text file, no lines to count');
  assert.equal(archFileNoLines({ path: 'app.wasm', binary: true }).short, 'Binary file');
  assert.equal(kind({ path: 'src/a.js', oldPath: 'src/b.js', status: 'renamed' }), 'Renamed, no lines changed', 'a rename-only text file is not "Not a text file"');
  assert.equal(kind({ path: 'src/empty.js', status: 'added' }), 'New empty file');
  assert.equal(kind({ path: 'run.sh' }), 'No lines changed');
  assert.equal(kind({ path: 'src/a.js', additions: 3 }), null, 'a text file with changed lines gets its meter');
});

test('zooming somewhere forgets the reader\'s collapsed state along the path to it', () => {
  const data = sample();
  const open = new Map([['web', false], ['sys', false], ['render', false]]);
  archReopenPath(open, data, 'parser');
  assert.deepEqual([...open], [['render', false]], 'the containers above the destination open again; others keep their state');
});

test('an Architecture address carries the file, goal, whole-file view and a changed line', () => {
  assert.deepEqual(archQuery(), {});
  assert.deepEqual(archQuery({ path: 'src/parse.js', goal: 'fast', view: 'file', row: '0:1:4' }),
    { file: 'src/parse.js', goal: 'fast', view: 'file', at: 'row:0:1:4' });
  assert.deepEqual(archQuery({ path: 'src/parse.js', view: 'goal' }), { file: 'src/parse.js' }, 'By goal is the default and stays out of the address');
  const story = archFileStory(sample(), 0);
  assert.ok(archStoryShows(story, '0:0:3'), 'a row inside an excerpt of a change');
  assert.ok(archStoryShows(story, '0:2:1'), 'routine edits count too');
  assert.ok(!archStoryShows(story, '0:1:9'), 'a row of the file no change shows');
  assert.ok(!archStoryShows(story, 'nonsense'));
});

test('a long change piece shows its first lines, cut between hunks where it can', () => {
  const run = (hunk, from, to) => ({ file: 0, hunk, from, to });
  const short = [run(0, 0, 19), run(1, 0, 14)];
  assert.deepEqual(archCapRuns(short), { shown: short, rest: [], total: 35, hidden: 0 }, 'a few lines over the cap are not hidden');
  const hunks = [run(0, 0, 11), run(1, 0, 11), run(2, 0, 11), run(3, 0, 99)];
  const cut = archCapRuns(hunks);
  assert.deepEqual(cut.shown, hunks.slice(0, 2), 'whole hunks, as many as fit in 30 lines');
  assert.deepEqual(cut.rest, hunks.slice(2));
  assert.equal(cut.total, 136);
  assert.equal(cut.hidden, 112);
  const one = archCapRuns([run(0, 5, 1404)]);
  assert.deepEqual(one.shown, [run(0, 5, 34)], 'one long hunk is cut at the cap');
  assert.deepEqual(one.rest, [run(0, 35, 1404)]);
  assert.equal(one.hidden, 1370);
  const small = archCapRuns([run(0, 0, 4), run(1, 0, 199)]);
  assert.deepEqual(small.shown, [run(0, 0, 4), run(1, 0, 24)], 'too little before a long hunk: fill up to the cap');
  assert.equal(small.shown.concat(small.rest).reduce((n, r) => n + r.to - r.from + 1, 0), small.total, 'no line lost or repeated');
});

test('a level fits the stage down to a readable floor, then fits the width and scrolls', () => {
  assert.equal(ARCH_FLOOR.toFixed(2), '0.74', 'the 12.5px box text stays about 9.5px on screen');
  assert.equal(archFitScale({ w: 800, h: 600 }, { w: 1000, h: 800 }), 1, 'never enlarged');
  assert.equal(archFitScale({ w: 1000, h: 1000 }, { w: 900, h: 800 }), 0.8, 'width and height');
  assert.equal(archFitScale({ w: 800, h: 2000 }, { w: 1000, h: 800 }), 1, 'too tall to fit readably: full width, the stage scrolls');
  assert.equal(archFitScale({ w: 2000, h: 2000 }, { w: 1000, h: 800 }), ARCH_FLOOR, 'never below the floor');
  assert.equal(archFitScale({ w: 1200, h: 2000 }, { w: 1000, h: 800 }).toFixed(3), '0.833');
});

test('of several layouts, the one shown whole at the largest scale wins; else the one that scrolls least', () => {
  const wide = { w: 1200, h: 500 }, tall = { w: 700, h: 1000 }, square = { w: 900, h: 760 };
  assert.deepEqual(archPickLayout([wide, tall, square], { w: 1000, h: 800 }), { index: 2, scale: 1, whole: true });
  const small = archPickLayout([wide, tall, square], { w: 800, h: 600 });
  assert.equal(small.index, 2, 'a whole picture at 79% beats a wide one at 67% and a tall one at 60%');
  assert.ok(small.whole && small.scale >= ARCH_FLOOR);
  const none = archPickLayout([{ w: 900, h: 1600 }, { w: 1400, h: 1300 }], { w: 800, h: 600 });
  assert.deepEqual([none.index, none.whole], [0, false], 'nothing fits whole: fit the width and scroll the least');
  assert.equal(none.scale.toFixed(3), '0.889');
  assert.equal(archPickLayout([], { w: 10, h: 10 }), null);
});

test('folding a pane never draws the picture smaller', () => {
  // A level's layouts (a tall split one, a wide one, and both narrower), as levelCandidates makes them.
  const sizes = [{ w: 1240, h: 760 }, { w: 880, h: 1010 }, { w: 1100, h: 760 }, { w: 780, h: 1010 }, { w: 1700, h: 430 }];
  let previous = null;
  for (let w = 520; w <= 1400; w += 20) {
    const pick = archPickLayout(sizes, { w, h: 640 }, { previous });
    if (previous) assert.ok(pick.scale >= previous.scale - 1e-9, `at ${w}px the picture is not smaller than at ${w - 20}px`);
    previous = { w, h: 640, scale: pick.scale };
  }
  // Without the narrower stage's scale, a wider stage could prefer a smaller whole picture.
  const pair = [{ w: 560, h: 1000 }, { w: 1200, h: 700 }];
  const narrow = archPickLayout(pair, { w: 600, h: 520 });
  assert.deepEqual([narrow.index, narrow.scale], [0, 1], 'narrow: the tall one fits the width at 100% and scrolls');
  const fresh = archPickLayout(pair, { w: 900, h: 520 });
  assert.ok(fresh.index === 1 && fresh.whole && fresh.scale < 0.75, 'a fresh wide stage shows the wide one whole, smaller');
  const kept = archPickLayout(pair, { w: 900, h: 520 }, { previous: { w: 600, h: 520, scale: 1 } });
  assert.equal(kept.scale, 1, 'after folding a pane it keeps the scale it had');
  const again = archPickLayout(pair, { w: 900, h: 520 }, { previous: { w: 900, h: 520, scale: kept.scale } });
  assert.equal(again.scale, kept.scale, 'the next render at the same width keeps that scale too');
  const taller = archPickLayout(pair, { w: 900, h: 400 }, { previous: { w: 600, h: 520, scale: 1 } });
  assert.ok(taller.scale < 1, 'a stage that lost height (an opened banner) may draw it smaller');
});

test('a row address resolves its file: inferred when missing, and the row wins a conflict', () => {
  const data = sample();
  data.files[0].hunks = [{ rows: [['add', null, 1, 'a'], ['add', null, 2, 'b']] }];
  data.files[2].hunks = [{ rows: [['ctx', 1, 1, 'x']] }];
  assert.deepEqual(archRoute(data, { row: '0:0:1' }), { file: 0, scope: 'parser', row: '0:0:1' }, 'no file= in the address: the row names it');
  assert.deepEqual(archRoute(data, { path: 'src/view/render.js', row: '0:0:1' }), { file: 0, scope: 'parser', row: '0:0:1' }, 'file and row disagree: the row wins');
  assert.deepEqual(archRoute(data, { path: 'src/view/render.js', row: '0:5:0' }), { file: 2, scope: 'render', row: null }, 'a row that does not exist is dropped');
  assert.deepEqual(archRoute(data, { path: 'src/view/render.js' }), { file: 2, scope: 'render', row: null });
  assert.deepEqual(archRoute(data, { path: 'nope.js', row: 'row:0:0:1' }), { file: null, scope: null, row: null });
  data.files[1].component = null;
  data.files[1].hunks = [{ rows: [['add', null, 1, 't']] }];
  assert.deepEqual(archRoute(data, { row: '1:0:0' }), { file: null, scope: null, row: null }, 'a file outside every part has no page here');
});

test('the outline model holds Context, is filtered as drawn, and knows the path to the current place', () => {
  const data = sample();
  const model = archOutlineModel(data, { scope: 'parser' });
  assert.deepEqual(model.tree.map((n) => n.key), ['context', 'sys']);
  assert.deepEqual([...model.path], ['context', 'sys', 'web', 'parser']);
  assert.deepEqual(model.parts.map((n) => n.key), ['sys']);
  const found = archFilter(model.tree, 'context');
  assert.deepEqual([...found.hits], ['context'], 'typing Context finds the Context row');
  assert.deepEqual([...archFilter(model.tree, 'parse').keep].sort(), ['file:0', 'file:1', 'parser', 'sys', 'web']);
  const quiet = archOutlineModel(data, { scope: 'legacy' });
  assert.ok(quiet.tree[1].children[0].children.some((n) => n.key === 'legacy'), 'an unchanged part you stand in is listed');
  assert.deepEqual(archOutlineModel({ ...data, views: {} }).tree.map((n) => n.key), ['sys'], 'no context view, no Context row');
});

test('the hidden lines of a long change keep their row addresses', () => {
  const run = (hunk, from, to) => ({ file: 3, hunk, from, to });
  const cut = archCapRuns([run(0, 0, 11), run(1, 0, 11), run(2, 0, 11), run(3, 0, 99)]);
  assert.ok(archRunsHold(cut.shown, '3:1:11') && !archRunsHold(cut.rest, '3:1:11'), 'a shown row is drawn at once');
  assert.ok(archRunsHold(cut.rest, '3:3:57') && !archRunsHold(cut.shown, '3:3:57'), 'a hidden row is found in the rest, so a link to it opens it');
  assert.ok(!archRunsHold(cut.rest, '4:3:57') && !archRunsHold(cut.rest, 'nonsense'));
  const keys = (runs) => runs.flatMap((r) => Array.from({ length: r.to - r.from + 1 }, (_, i) => `${r.file}:${r.hunk}:${r.from + i}`));
  const all = keys([...cut.shown, ...cut.rest]);
  assert.equal(new Set(all).size, cut.total, 'every row once, shown or waiting');
});

test('line ranges in a heading: the first three, then how many more', () => {
  assert.deepEqual(archRangeList(['1–18', '21–29', '32–38', '40', '52–60']), { text: 'Changed lines 1–18, 21–29, 32–38 and 2 more places', full: 'Changed lines 1–18, 21–29, 32–38, 40, 52–60', more: 2 });
  assert.equal(archRangeList(['1–18', '21–29', '32–38', '40']).text, 'Changed lines 1–18, 21–29, 32–38 and 1 more place');
  assert.deepEqual(archRangeList(['7']), { text: 'Changed line 7', full: 'Changed line 7', more: 0 });
  assert.equal(archRangeList(['3–4']).text, 'Changed lines 3–4');
  assert.equal(archRangeList([]).text, '');
});

test('zoom steps and zooming around the centre of the view', () => {
  assert.equal(archZoomStep(1, 1), 1.15);
  assert.equal(archZoomStep(1, -1), 0.9);
  assert.equal(archZoomStep(0.83, 1), 0.9, 'from a fitted scale to the next step');
  assert.equal(archZoomStep(0.83, -1), 0.8);
  assert.equal(archZoomStep(2, 1), 2, 'the largest step is the end');
  assert.equal(archZoomStep(0.4, -1), 0.4);
  // A 1000px picture at 0.5 in a 400px view scrolled to 100: the centre shows picture point 600.
  const point = archViewCentre({ scroll: 100, view: 400, offset: 0, scale: 0.5 });
  assert.equal(point, 600);
  assert.equal(archScrollTo({ point, view: 400, offset: 0, scale: 1 }), 400, 'at 1 the same point is centred again');
  assert.equal(archScrollTo({ point: 50, view: 400, offset: 24, scale: 1 }), 0, 'never a negative scroll');
});

function architecturePage() {
  const view = sample();
  view.reviewPlan = [];
  view.findings = [];
  view.files[0].hunks = [{ rows: Array.from({ length: 80 }, (_, n) => ['add', null, n + 1, 'line']) }];
  const source = ['shared.js', 'presentation.js', 'highlight.js', 'md.js', 'arch-model.js', 'arch.js', 'app.js']
    .map(read).join('\n').replace(/\nboot\(\);\s*$/, '');
  const page = new Function('document', 'window', 'view', source + `
    data = view;
    review = { dismissed: {}, comments: [] };
    ui.depth = 'code';
    ui.disclosures = disclosureState(null, 'test');
    const item = { change: { key: 'fast/loop' }, excerpts: [{ file: 0, hunk: 0, from: 0, to: 79 }] };
    return {
      route(hash, depth) { ui.depth = depth; return parseRoute(hash); },
      excerpt(hash) {
        ui.route = parseRoute(hash);
        archState.revealRow = ui.route.row;
        archState.lazy = new Map();
        return archLinesHtml(item, 1);
      },
      mount(depth) {
        ui.depth = depth;
        op = async () => true;
        archMounted();
        return { ...review.opened };
      },
      collapse() {
        ui.disclosures.set('arch-lines:fast/loop:0', false);
        return archLinesHtml(item, 1);
      },
      expand: () => archState.lazy.get('arch-lines-1')(),
    };
  `);
  const stage = { getClientRects: () => [{}], querySelector: () => ({}) };
  const target = { addEventListener() {}, querySelectorAll: () => [], querySelector: (s) => s === '.arch-stage' ? stage : null };
  return page({ ...target, getElementById: () => target }, target, view);
}

test('Architecture parses a line permalink without a path and with a conflicting path', () => {
  const page = architecturePage();
  for (const query of ['', '&file=src/view/render.js']) {
    for (const depth of ['code', 'plain']) {
      const route = page.route(`#/map?depth=${depth}&at=row:0:0:1${query}`, depth);
      assert.deepEqual([route.map, route.mapFile, route.row, route.file, route.id],
        ['parser', 0, depth === 'code' ? '0:0:1' : null, null, null]);
    }
  }
});

test('a Review peek with a conflicting file opens the row’s file', () => {
  const r = architecturePage().route('#/review/overview?depth=code&file=src/view/render.js&at=row:0:0:1', 'code');
  assert.equal(r.file, 0);
  assert.equal(r.row, '0:0:1');
});

test('a closed excerpt defers its rows until expanded, and a permalink renders its marked row immediately', () => {
  const page = architecturePage();
  const path = '#/map/parser?depth=code&file=src/parse.js';
  const initial = page.excerpt(path);
  assert.match(initial, /data-row="0:0:29"/);
  assert.doesNotMatch(initial, /data-row="0:0:30"/);
  const expanded = page.expand();
  assert.match(expanded, /data-row="0:0:30"/);
  assert.match(expanded, /at=row%3A0%3A0%3A79/);
  assert.match(page.excerpt(path + '&at=row:0:0:79'), /data-row="0:0:79" aria-current="location"/);
  assert.deepEqual(page.mount('plain'), {});
  assert.deepEqual(page.mount('code'), { 'fast/loop': true }, 'reading the file counts its non-routine changes');
  assert.doesNotMatch(page.collapse(), /data-row="0:0:79"/, 'the next render respects Collapse all');
  assert.match(page.excerpt(path + '&at=row:0:0:79'), /data-row="0:0:79"/, 'navigating again reveals the row');
});

test('the key lists only the marks a level shows', () => {
  const part = (extra = {}) => ({ inside: true, status: 'changed', goals: 0, problems: 0, lines: 0, off: false, ...extra });
  const keys = (...args) => archKeyItems(...args).map((i) => i.key);
  assert.deepEqual(keys([], []), [], 'nothing drawn, no key');
  assert.deepEqual(keys([part({ goals: 2, problems: 1, lines: 40 })], [{ status: 'added' }, { status: 'removed' }, { status: 'unchanged' }]),
    ['goal', 'lines', 'added', 'removed'], 'a problem needs no key: its pill says it in words');
  assert.deepEqual(keys([part({ goals: 2, lines: 40 })], [{ status: 'added' }, { status: 'removed' }], null, { list: true }), ['goal', 'lines'], 'the phone list draws no arrows');
  assert.deepEqual(keys([part({ problems: 3 })], [{ status: 'added' }], null, { list: true }), [], 'nothing left to explain: no key at all');
  assert.deepEqual(keys([part({ inside: false, goals: 3, problems: 2, lines: 9 })], [{ status: 'unchanged' }]), [], 'outside boxes show no badges, pills or meters');
  assert.deepEqual(keys([part(), part({ status: 'unchanged' })], [{ status: 'added', hidden: true }]), ['faded'], 'an ordering arrow is not drawn');
  assert.equal(archKeyItems([part({ status: 'unchanged' })], []).at(-1).label, 'Faded: not changed');
  // With a goal highlighted, faded means outside the goal, outside boxes included.
  assert.deepEqual(keys([part({ status: 'unchanged' })], [], { number: 2 }), [], 'nothing is faded when every part serves the goal');
  assert.equal(archKeyItems([part(), part({ inside: false, off: true })], [], { number: 2 }).at(-1).label, 'Faded: not part of goal 2');
  assert.equal(archKeyItems([part({ off: true })], [], { housekeeping: true }).at(-1).label, 'Faded: not part of the housekeeping');
  // Plain words only.
  const labels = archKeyItems([part({ goals: 1, problems: 1, lines: 1, off: true })], [{ status: 'added' }, { status: 'removed' }], { number: 1 }).map((i) => i.label).join(' ');
  assert.doesNotMatch(labels, /intent|finding|heat|atlas|relation/i);
});

test('a connection to another container names that container', () => {
  const data = { elements: [
    { id: 'app', type: 'container' }, { id: 'core', type: 'container', name: 'Core library' },
    { id: 'page', type: 'component', parent: 'app' }, { id: 'view', type: 'component', parent: 'app' },
    { id: 'server', type: 'component', parent: 'core', name: 'Review server' }, { id: 'user', type: 'person' },
  ] };
  assert.equal(archElsewhere(data, 'page', 'server'), 'Core library', 'outside the current container: say where');
  assert.equal(archElsewhere(data, 'page', 'view'), null, 'a neighbour in the same container needs no hint');
  assert.equal(archElsewhere(data, 'page', 'core'), null, 'a container is found by its own name');
  assert.equal(archElsewhere(data, 'page', 'user'), null, 'a person sits in no container');
});

test('the change meter leaves out a zero side, in numbers and in words', () => {
  const app = read('app.js');
  const lines = ['const linesWords', 'const linesDelta'].map((head) => app.slice(app.indexOf(head), app.indexOf(';\n', app.indexOf(head)) + 1));
  const { linesDelta, linesWords } = new Function('formatNumber', `${lines.join('\n')}\nreturn { linesDelta, linesWords };`)((n) => n.toLocaleString('en-US'));
  const shown = (a, d) => linesDelta(a, d).replace(/<span class="visually-hidden">.*$/, '').replace(/<[^>]+>/g, '');
  assert.equal(shown(843, 0), '+843');
  assert.equal(shown(0, 120), '−120');
  assert.equal(shown(2080, 1950), '+2,080 −1,950');
  assert.equal(shown(0, 0), '+0');
  assert.equal(linesWords(843, 0), '843 lines added');
  assert.equal(linesWords(0, 1), '1 line removed');
  assert.equal(linesWords(1, 3), '1 line added, 3 removed');
});

test('a folded Architecture pane is remembered per reading depth, and Plain starts with both folded', () => {
  const store = new Map();
  const ui = { depth: 'plain', disclosures: { open: (key, fallback) => store.has(key) ? store.get(key) : fallback, set: (key, open) => store.set(key, open) } };
  const window = { innerWidth: 1440 };
  const { archPaneOpen, archTogglePane, archState } = new Function('app', 'ui', 'window', 'render', 'settleCompare', 'isPlain',
    `${read('arch.js')}\nreturn { archPaneOpen, archTogglePane, archState };`)({ querySelector() {} }, ui, window, () => {}, () => {}, () => ui.depth === 'plain');
  const open = (depth) => { ui.depth = depth; return [archPaneOpen('outline'), archPaneOpen('inspector')]; };

  assert.deepEqual(open('plain'), [false, false], 'Plain opens on the picture');
  assert.deepEqual(open('code'), [true, true]);
  window.innerWidth = 1279;
  assert.deepEqual(open('code'), [true, false], 'below 1280px Code folds the details');
  assert.deepEqual(open('plain'), [false, false]);
  window.innerWidth = 1440;

  ui.depth = 'code';
  archTogglePane('outline');
  archTogglePane('inspector');
  assert.deepEqual([...store], [['arch-pane-code-outline', false], ['arch-pane-code-inspector', false]]);
  assert.deepEqual(open('plain'), [false, false]);
  ui.depth = 'plain';
  archTogglePane('outline');
  assert.deepEqual(open('plain'), [true, false]);
  assert.deepEqual(open('code'), [false, false], 'opening the outline in Plain leaves Code as the reader set it');

  // A comment opened with C shows the details in either depth, until the reader folds them.
  archState.insp = true;
  assert.deepEqual(open('plain'), [true, true]);
  archTogglePane('inspector');
  assert.equal(archState.insp, null);
  assert.deepEqual(open('plain'), [true, false]);
});

test('an Architecture place is a scope at one reading depth, so a revealed inspector stays in its depth', () => {
  const ui = { depth: 'code', route: { map: 'parser', mapFile: null } };
  const { archPlace } = new Function('ui', `${read('arch.js')}\nreturn { archPlace };`)(ui);
  const code = archPlace();
  ui.depth = 'plain';
  assert.notEqual(archPlace(), code, 'switching depth enters a new place (archHtml then resets archState.insp)');
  ui.depth = 'code';
  assert.equal(archPlace(), code);
  ui.route.mapFile = 0;
  assert.notEqual(archPlace(), code, 'a file is a place of its own');
});

// The boxes of a level as Plain and Code draw them (map.js levelNodeHtml), outside a browser.
function levelBoxes() {
  const view = sample();
  view.reviewPlan = [];
  for (const [n, id] of [[2, 'safe'], [3, 'small'], [4, 'clear']]) view.intents.push({ id, number: n, title: `Goal ${n}`, changes: [] });
  view.elements.find((e) => e.id === 'parser').intents = ['fast', 'safe', 'small', 'clear', 'tidy'];
  view.elements.find((e) => e.id === 'render').intents = ['fast', 'safe'];
  const source = ['shared.js', 'presentation.js', 'highlight.js', 'md.js', 'map.js', 'arch-model.js', 'arch.js', 'app.js']
    .map(read).join('\n;\n').replace(/\nboot\(\);\s*$/, '');
  const target = { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null };
  return new Function('document', 'window', 'view', source + `
    data = view;
    review = { dismissed: {}, comments: [] };
    ui.disclosures = disclosureState(null, 'test');
    ui.route = { map: 'web' };
    return (depth, ids) => {
      ui.depth = depth;
      const spec = { mode: 'level', nodes: ids.map((id) => ({ id, inside: true })), edges: [], largest: 70 };
      return Object.fromEntries(spec.nodes.map((n) => [n.id, levelNodeHtml(elementById(n.id), n, null, spec)]));
    };
  `)({ ...target, getElementById: () => target }, target, view);
}

test('a Plain box says Changed only beside a part that did not change, and keeps it in its label', () => {
  const boxes = levelBoxes();
  const all = boxes('plain', ['parser', 'render']);
  assert.doesNotMatch(all.parser, />Changed</, 'every part changed: the word on each box tells nothing');
  assert.match(all.parser, /aria-label="Parser: Part\. Changed\./, 'a screen reader still hears it');
  assert.match(all.render, />New</);
  const mixed = boxes('plain', ['parser', 'render', 'legacy']);
  assert.match(mixed.parser, /class="lv-same lv-changed">Changed</);
  assert.match(mixed.render, />New</);
  assert.match(mixed.legacy, /class="lv-same">Not changed</);
  assert.match(mixed.parser, /class="node lv inside [^"]*\bdesc-2\b/, 'Plain gives the description a second line');
  assert.doesNotMatch(boxes('code', ['parser', 'render', 'legacy']).parser, /desc-2|lv-changed/, 'Code keeps its meter and one line');
});

test('a box every numbered goal reaches says All goals in one chip, and names each goal in its label', () => {
  const boxes = levelBoxes()('plain', ['parser', 'render']);
  assert.match(boxes.parser, /<span class="arch-badges" aria-label="All goals: 1, 2, 3, 4"><span class="intent-no is-all" title="[^"]*Parsing is fast[^"]*Goal 4[^"]*">All goals<\/span><\/span>/);
  assert.match(boxes.parser, /aria-label="Parser: Part\. Changed\.[^"]*goals 1, 2, 3, 4\./);
  assert.match(boxes.render, /aria-label="Goals 1, 2"><span class="intent-no" title="[^"]*">1<\/span><span class="intent-no" title="[^"]*">2<\/span><\/span>/, 'some of the goals: their numbers');
  assert.doesNotMatch(boxes.render, /All goals/);
});
