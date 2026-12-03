import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchorLines, parseDiff } from '../src/diff.js';
import { analyze, buildView, firstSentence, resolveRef } from '../src/model.js';
import { emptyReview } from '../src/session.js';
import { applyReviewOp, formatFeedback, liveReviewQueue, markDelivered, outlineOf, pendingDelivery, restoreReview, reviewSections } from '../src/shared.js';

const PATCH = `diff --git a/src/app.py b/src/app.py
index 1111111..2222222 100644
--- a/src/app.py
+++ b/src/app.py
@@ -1,6 +1,7 @@
 import os
-import sys
+import json
+import time
 
 def main():
-    return 1
+    return 2
@@ -20,3 +21,2 @@ def tail():
 a = 1
-b = 2
 c = 3
diff --git a/src/new.py b/src/new.py
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/src/new.py
@@ -0,0 +1,4 @@
+def one():
+    return 1
+def two():
+    return 2
diff --git a/old.txt b/old.txt
deleted file mode 100644
index 4444444..0000000
--- a/old.txt
+++ /dev/null
@@ -1,2 +0,0 @@
-first
---- not a header
diff --git a/img.png b/img.png
new file mode 100644
index 0000000..5555555
Binary files /dev/null and b/img.png differ
diff --git a/a b.txt b/c d.txt
similarity index 100%
rename from a b.txt
rename to c d.txt
`;

const files = parseDiff(PATCH);
const byPath = (p) => files.find((f) => f.path === p);

test('parseDiff reads files, statuses and line numbers', () => {
  assert.deepEqual(files.map((f) => [f.path, f.status]), [
    ['src/app.py', 'modified'], ['src/new.py', 'added'], ['old.txt', 'deleted'], ['img.png', 'added'], ['c d.txt', 'renamed'],
  ]);
  const app = byPath('src/app.py');
  assert.equal(app.hunks.length, 2);
  assert.equal(app.additions, 3);
  assert.equal(app.deletions, 3);
  assert.deepEqual(app.hunks[0].rows[1], ['del', 2, null, 'import sys']);
  assert.deepEqual(app.hunks[0].rows[2], ['add', null, 2, 'import json']);
  assert.equal(app.hunks[1].context, 'def tail():');
  assert.equal(byPath('img.png').binary, true);
  assert.equal(byPath('c d.txt').oldPath, 'a b.txt');
});

test('a deleted line that looks like a file header stays a deleted line', () => {
  const old = byPath('old.txt');
  assert.equal(old.deletions, 2);
  assert.deepEqual(old.hunks[0].rows[1], ['del', 2, null, '--- not a header']);
});

test('anchorLines ties removed lines to the next new-side line', () => {
  const hunk = byPath('src/app.py').hunks[0];
  assert.deepEqual(anchorLines(hunk).slice(0, 4), [1, 2, 2, 3]);
  assert.equal(anchorLines(byPath('src/app.py').hunks[1])[1], 22);
});

test('resolveRef handles whole files, hunks, new-side and old-side ranges', () => {
  assert.equal(resolveRef('src/app.py', files).runs.length, 2);
  assert.deepEqual(resolveRef('src/app.py#2', files).runs, [{ file: 0, hunk: 1, from: 0, to: 2 }]);
  // New lines 2-3 pull in the removed "import sys" that sits in front of line 2.
  assert.deepEqual(resolveRef('src/app.py:2-3', files).runs, [{ file: 0, hunk: 0, from: 1, to: 3 }]);
  assert.deepEqual(resolveRef('src/app.py@old:21', files).runs, [{ file: 0, hunk: 1, from: 1, to: 1 }]);
  assert.deepEqual(resolveRef('src/new.py:3-4', files).runs, [{ file: 1, hunk: 0, from: 2, to: 3 }]);
  // For a deleted file, plain ranges mean old-side lines.
  assert.deepEqual(resolveRef('old.txt:1-2', files).runs, [{ file: 2, hunk: 0, from: 0, to: 1 }]);
  assert.equal(resolveRef('img.png', files).wholeFile, true);
  assert.match(resolveRef('src/app.py:90-99', files).error, /matches no lines/);
  assert.match(resolveRef('nope.py', files).error, /not a changed file/);
  assert.match(resolveRef('src/app.py#9', files).error, /does not exist/);
});

// ---------- the map: intents + system ----------

const row = { when: 'The caller runs the app', before: 'Returns 1', after: 'Returns 2', tested: 'no' };
// Housekeeping comes first here on purpose: it is always listed after the numbered intents.
const baseMap = () => ({
  title: 'T',
  why: 'I',
  intents: [
    { id: 'files', title: 'Stale files', housekeeping: true, changes: [
      { id: 'files', title: 'Files', mechanical: true, refs: ['old.txt', 'img.png', 'c d.txt'] },
    ] },
    { id: 'two', title: 'The app returns two', before: 'It returned one', after: 'It returns two', behaviour: [row],
      picture: { type: 'sequence', caption: 'One call now', actors: ['user', 'app'], steps: [{ from: 'user', to: 'app', text: 'calls', file: 'src/new.py', line: 1 }, { at: 'app', text: 'thinks', finding: 'f1' }] },
      changes: [{ id: 'core', title: 'Return two', note: 'N', refs: ['src/app.py:6', 'src/new.py'] }] },
    { id: 'tidy', title: 'Unused imports are gone', before: 'One unused import', after: 'Two new ones', behaviour: [{ ...row, when: 'The app starts' }],
      changes: [{ id: 'imports', title: 'Imports', note: 'Only imports move.', refs: ['src/app.py:1-3'] }] },
  ],
  limits: ['It does not touch the database.'],
  picture: { type: 'flow', caption: 'One call now', steps: [
    { label: 'Call', element: 'user' }, { label: 'Compute', element: 'app', note: 'Returns two', finding: 'f1', intent: 'two' }, { label: 'Store', element: 'db', change: 'new', intent: 'tidy' },
  ] },
  system: {
    name: 'Sys', description: 'Does things',
    people: [{ id: 'user', name: 'User' }],
    externals: [{ id: 'db', name: 'DB' }],
    containers: [{ id: 'svc', name: 'Service', components: [
      { id: 'app', name: 'App', description: 'Runs', before: 'Ran', status: 'changed', files: ['src/app.py'] },
      { id: 'lib', name: 'Lib', description: 'Helps', status: 'added', files: ['src/new.py'] },
      { id: 'misc', name: 'Misc', status: 'changed', files: ['*.txt', '*.png'] },
      { id: 'idle', name: 'Idle', status: 'unchanged' },
    ] }],
    relations: [{ from: 'user', to: 'app', label: 'runs' }, { from: 'app', to: 'db', label: 'reads', status: 'added' }, { from: 'app', to: 'idle', status: 'removed' }, { from: 'app', to: 'lib', status: 'added' }],
  },
  findings: [{ id: 'f1', severity: 'high', title: 'F', impact: 'The invoice does not arrive.', detail: 'D', file: 'src/new.py', line: 2 }],
});
const sequence = () => ({ type: 'sequence', actors: ['user', 'app', { id: 'db2', element: 'db', label: 'Replica' }],
  steps: [{ from: 'user', to: 'app', text: 'calls', file: 'src/new.py', line: 1 }, { at: 'app', text: 'thinks', finding: 'f1' }, { from: 'app', to: 'db2', text: 'reads', reply: true }] });

const intent = (map, id) => map.intents.find((x) => x.id === id);
function completeMap() {
  const map = baseMap();
  intent(map, 'tidy').changes[0].refs.push('src/app.py@old:21');
  return map;
}
const comps = (map) => map.system.containers[0].components;

function viewFor(map = completeMap(), changedFiles = files) {
  return buildView({ id: 'session', paths: { dir: '/tmp/session' }, skeleton: {}, map, files: changedFiles });
}
const el = (a, id) => a.elements.find((e) => e.id === id);
const goal = (a, id) => a.intents.find((x) => x.id === id);

test('shape pictures match names, track renames, and derive statuses in every picture slot', () => {
  const field = (name, kind, extra) => ({ name, kind, ...extra });
  const shape = { type: 'shape', of: 'an item', caption: 'What a saved item contains',
    before: [field('id', 'Text', { example: 'A' }), field('quantity', 'Whole number'), field('location', 'Text'), field('store', 'Text'), field('note', 'Text')],
    now: [field('id', 'Text', { example: 'B' }), field('quantity', 'Number'), field('location', 'Text', { note: 'The preferred place.' }),
      field('supplier', 'Text', { was: 'store' }), field('date', 'Date or empty', { example: '' })] };
  const map = completeMap();
  map.picture = intent(map, 'two').picture = map.findings[0].diagram = shape;
  map.tour = [{ id: 'shape', title: 'A saved item', say: 'Compare what is saved.', picture: shape }];
  const a = analyze(map, files);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(a.picture.fields.map(({ status, changed, before, now }) => [status, changed, before?.name, now?.name]), [
    ['unchanged', false, 'id', 'id'], ['changed', true, 'quantity', 'quantity'], ['changed', true, 'location', 'location'],
    ['renamed', false, 'store', 'supplier'], ['new', false, undefined, 'date'], ['removed', false, 'note', undefined],
  ]);
  assert.equal(a.picture.fields[0].now.example, 'B');
  assert.equal(a.picture.fields[4].now.example, '');
  assert.deepEqual(goal(a, 'two').picture, a.picture);
  assert.deepEqual(a.findings[0].diagram, a.picture);
  assert.deepEqual(a.tour[0].exhibit.diagram, a.picture);
});

test('shape validation rejects empty shapes, duplicate names, ambiguous renames, and invalid copy', () => {
  const item = (name, extra) => ({ name, kind: 'Text', ...extra });
  const check = (patch, slot = 'picture') => {
    const map = completeMap();
    const shape = { type: 'shape', caption: 'One record', of: 'an item', before: [item('old')], now: [item('current')], ...patch };
    if (slot === 'picture') map.picture = shape;
    else map.findings[0].diagram = shape;
    return analyze(map, files).errors.map((e) => e.where);
  };
  assert.deepEqual(check({ before: [], now: undefined }), ['picture']);
  assert.deepEqual(check({ before: [], now: [item('new')] }), []);
  assert.deepEqual(check({ now: undefined }), []);
  assert.deepEqual(check({ before: [item('old'), item('old')] }), ['picture.before[1].name']);
  assert.deepEqual(check({ now: [item('dup'), item('dup')] }), ['picture.now[1].name']);
  assert.deepEqual(check({ now: [item('x', { was: 'missing' })] }), ['picture.now[0].was']);
  assert.deepEqual(check({ now: [item('x', { was: 'old' }), item('old')] }), ['picture.now[0].was']);
  assert.deepEqual(check({ now: [item('x', { was: 'old' }), item('y', { was: 'old' })] }), ['picture.now[1].was']);
  assert.deepEqual(check({ before: [item('old', { was: 'current' })] }), ['picture.before[0].was']);
  assert.deepEqual(check({ now: {} }), ['picture.now']);
  assert.deepEqual(check({ caption: '`identifier`' }, 'finding'), ['findings[0].diagram.caption']);
  assert.deepEqual(check({ now: [item('x', { note: '`identifier`' })] }), ['picture.now[0].note']);
  assert.deepEqual(check({ of: 'x'.repeat(61), caption: 'x'.repeat(111), now: [item('x'.repeat(65), { kind: 'x'.repeat(49), example: 'x'.repeat(101), note: 'x'.repeat(111) })] }),
    ['picture.caption', 'picture.of', 'picture.now[0].name', 'picture.now[0].kind', 'picture.now[0].example', 'picture.now[0].note']);
});

test('analyze reports uncovered lines with a ref the agent can paste, pointing at intents', () => {
  const coverage = analyze(baseMap(), files).errors.filter((e) => e.where === 'coverage');
  assert.equal(coverage.length, 1);
  assert.match(coverage[0].message, /^src\/app\.py@old:21 \(1 changed line\) is not explained by any change; add this ref to a change of the intent it serves/);
});

test('every changed line is covered by some change of some intent, across components', () => {
  const map = completeMap();
  // Move the removed line to the other intent: still covered.
  intent(map, 'tidy').changes[0].refs.pop();
  intent(map, 'two').changes[0].refs.push('src/app.py@old:21');
  assert.deepEqual(analyze(map, files).errors, []);
  // A file without a text diff must be named by a ref.
  intent(map, 'files').changes[0].refs = ['old.txt'];
  const where = analyze(map, files).errors.map((e) => e.message);
  assert.ok(where.some((m) => m.startsWith('img.png (binary')));
  assert.ok(where.some((m) => m.startsWith('c d.txt (renamed')));
});

test('a directory wildcard consumes only complete segments', () => {
  const map = completeMap();
  comps(map)[0].files = ['**/z.txt'];
  const probe = ['z.txt', 'nested/deep/z.txt', 'fizz.txt'].map(path => ({ ...files[0], path }));
  assert.deepEqual(analyze(map, probe).fileComponent, ['app', 'app', 'misc']);
});

test('analyze accepts a complete map: ownership, intents, changes, findings', () => {
  const a = analyze(completeMap(), files);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(a.warnings, []);
  assert.deepEqual(a.fileComponent, ['app', 'lib', 'misc', 'misc', 'misc']);
  const app = el(a, 'app');
  assert.deepEqual([app.type, app.parent, app.status, app.before], ['component', 'svc', 'changed', 'Ran']);
  assert.equal(a.why, 'I');
  assert.deepEqual(a.limits, ['It does not touch the database.']);
  assert.deepEqual(a.picture.steps.map((x) => [x.label, x.change, x.element, x.finding]), [['Call', null, 'user', null], ['Compute', 'changed', 'app', 'f1'], ['Store', 'new', 'db', null]]);
  // the numbered intents first, in the authored order; housekeeping last and without a number
  assert.deepEqual(a.intents.map((x) => [x.id, x.number, x.housekeeping]), [['two', 1, false], ['tidy', 2, false], ['files', null, true]]);
  assert.deepEqual(goal(a, 'two').changes.map((c) => c.key), ['two/core']);
  assert.deepEqual(goal(a, 'two').behaviour.map((r) => r.when), ['The caller runs the app']);
  assert.equal(goal(a, 'two').picture.steps[0].target.intent, 'two');
});

test('review walks goals first: each goal, then its live problems by severity, then remaining code and housekeeping', () => {
  const map = completeMap();
  const two = intent(map, 'two');
  two.behaviour = [{ ...row, tested: 'yes' }, { ...row, finding: 'f1' }, { ...row, tested: 'partly' }];
  intent(map, 'tidy').behaviour[0].finding = 'second-high';
  map.findings.unshift({ id: 'low', severity: 'low', title: 'Low', detail: 'D', intent: 'two' });
  map.findings.push({ id: 'second-high', severity: 'high', title: 'Second high', detail: 'D', file: 'src/app.py', line: 2 });
  two.changes.push({ id: 'extra', title: 'Extra', note: 'N', refs: ['src/new.py:4'] });
  const view = viewFor(map);
  const steps = liveReviewQueue(view.reviewPlan);
  assert.deepEqual(view.problems.errors, []);
  // Goal 2's only case belongs to its problem: the goal keeps its own step, its problem follows it.
  assert.deepEqual(steps.map((s) => s.id), ['behaviour-two', 'finding-f1', 'finding-low', 'behaviour-tidy', 'finding-second-high', 'code-two', 'housekeeping']);
  const byId = (list, id) => list.find((s) => s.id === id);
  assert.deepEqual(['finding-f1', 'finding-second-high', 'finding-low'].map((id) => byId(steps, id).opens), [['two/core'], ['tidy/imports'], []]);
  assert.deepEqual(byId(steps, 'finding-f1').rows, [{ intent: 'two', row: 1 }]);
  assert.deepEqual(byId(steps, 'finding-second-high').rows, [{ intent: 'tidy', row: 0 }]);
  assert.deepEqual([steps[0].unpinned.map((r) => r.row), steps[0].tested.map((r) => r.row)], [[2], [0]]);
  assert.deepEqual(byId(steps, 'behaviour-tidy').unpinned, []);
  assert.deepEqual(byId(steps, 'code-two').changes, ['two/extra']);
  assert.deepEqual(byId(steps, 'housekeeping').groups, [{ intent: 'files', changes: ['files/files'] }]);
  assert.deepEqual(steps.filter((s) => s.kind !== 'finding').flatMap((s) => s.opens), []);
  const without = liveReviewQueue(view.reviewPlan, { 'second-high': true });
  assert.deepEqual(without.map((s) => s.id), ['behaviour-two', 'finding-f1', 'finding-low', 'behaviour-tidy', 'code-two', 'code-tidy', 'housekeeping']);
  assert.deepEqual(without[3].unpinned, [{ intent: 'tidy', row: 0 }]);
  assert.deepEqual(without[5].changes, ['tidy/imports']);
  // Plain walks the goals; their problems open from the goal's page. Code lists both, goal by goal.
  assert.deepEqual(reviewSections(view.reviewPlan, {}, 'plain').essential.map((s) => s.id), ['behaviour-two', 'behaviour-tidy']);
  assert.deepEqual(reviewSections(view.reviewPlan, {}, 'code').essential.map((s) => s.id), ['behaviour-two', 'finding-f1', 'finding-low', 'behaviour-tidy', 'finding-second-high']);
  assert.deepEqual(reviewSections(view.reviewPlan, {}, 'code').optional.map((s) => s.id), ['code-two', 'housekeeping']);
});

test('a problem no numbered goal owns comes after the goals and stays a step of its own in Plain', () => {
  const map = completeMap();
  map.findings.push({ id: 'routine', severity: 'high', title: 'Routine problem', detail: 'D', intent: 'files' });
  map.findings.push({ id: 'loose', severity: 'medium', title: 'Loose problem', detail: 'D' });
  const view = viewFor(map);
  const ids = view.reviewPlan.map((s) => s.id);
  const lastGoal = Math.max(...view.reviewPlan.filter((s) => s.kind === 'behaviour' && !s.housekeeping).map((s) => ids.indexOf(s.id)));
  assert.ok(ids.indexOf('finding-routine') > lastGoal && ids.indexOf('finding-loose') > lastGoal);
  assert.ok(ids.indexOf('finding-routine') < ids.indexOf('finding-loose'), 'the standalone problems stay worst first');
  const plain = reviewSections(view.reviewPlan, {}, 'plain').essential.map((s) => s.id);
  assert.ok(plain.includes('finding-routine') && plain.includes('finding-loose'));
  assert.ok(!plain.includes('finding-f1'), 'a numbered goal’s problem opens from its goal');
  assert.deepEqual(reviewSections(view.reviewPlan, { routine: true, loose: true }, 'plain').essential.filter((s) => s.kind === 'finding'), []);
});

test('review shows each finding on a shared change without re-listing its change in a code step', () => {
  const map = completeMap();
  map.findings.push({ ...map.findings[0], id: 'again', line: 3 });
  const steps = liveReviewQueue(analyze(map, files).reviewPlan);
  assert.deepEqual(steps.filter((s) => s.kind === 'finding').map((s) => [s.finding, s.opens]), [['f1', ['two/core']], ['again', ['two/core']]]);
  assert.ok(!steps.some((s) => s.id === 'code-two'));
  const review = emptyReview();
  for (const s of steps) applyReviewOp(review, { type: 'review.visit', id: s.id, keys: s.opens });
  assert.deepEqual(Object.keys(review.opened), ['two/core']);
  assert.deepEqual(Object.keys(review.visited), steps.map((s) => s.id));
});

test('review starts with behaviour without findings and works with a single intent and no evidence', () => {
  const map = completeMap();
  map.intents = [intent(map, 'two')];
  map.intents[0].picture = undefined;
  map.intents[0].changes[0].refs = files.map((f) => f.path);
  map.picture = undefined;
  map.findings = [];
  const view = viewFor(map);
  assert.deepEqual(view.problems.errors, []);
  assert.deepEqual(view.tour, []);
  assert.deepEqual(liveReviewQueue(view.reviewPlan).map((s) => s.id), ['behaviour-two', 'code-two']);
  assert.deepEqual(liveReviewQueue(view.reviewPlan)[1].changes, ['two/core']);
  map.intents[0].behaviour = [];
  assert.deepEqual(liveReviewQueue(viewFor(map).reviewPlan).map((s) => s.id), ['code-two']);
  map.findings = [{ id: 'code-only', severity: 'high', title: 'Code only', detail: 'D', file: 'src/new.py', line: 2 }];
  // A goal with no cases of its own keeps a step while its problem is live; the problem opens its code.
  const [goalStep, finding, ...rest] = liveReviewQueue(viewFor(map).reviewPlan);
  assert.deepEqual([goalStep.id, goalStep.unpinned, goalStep.tested], ['behaviour-two', [], []]);
  assert.deepEqual(rest, []);
  assert.deepEqual(finding.opens, ['two/core']);
  assert.deepEqual(finding.rows, []);
});

test('a change belongs to every component that owns one of its files', () => {
  const a = analyze(completeMap(), files);
  const two = goal(a, 'two');
  assert.deepEqual(two.changes[0].components, ['app', 'lib']);
  assert.deepEqual(two.components, ['app', 'lib']);
  assert.deepEqual(goal(a, 'tidy').components, ['app']);
  assert.deepEqual(goal(a, 'files').components, ['misc']);
});

test('an intent carries its line counts, its code/test/other split and its files', () => {
  const a = analyze(completeMap(), files);
  const two = goal(a, 'two');
  assert.deepEqual([two.additions, two.deletions], [5, 1]);
  assert.deepEqual(two.split.code, { additions: 5, deletions: 1 });
  assert.deepEqual(two.files, [0, 1]);
  const tidy = goal(a, 'tidy');
  assert.deepEqual([tidy.additions, tidy.deletions], [2, 2]);
  const hk = goal(a, 'files');
  assert.deepEqual([hk.additions, hk.deletions, hk.split.other.deletions], [0, 2, 2]);
  // Overlapping changes within one intent are counted once.
  const map = completeMap();
  intent(map, 'two').changes.push({ id: 'again', title: 'Again', refs: ['src/new.py:1-2'] });
  const again = goal(analyze(map, files), 'two');
  assert.deepEqual([again.additions, again.deletions], [5, 1]);
  assert.deepEqual(again.changes.map((c) => c.additions), [5, 2]);
});

test('a component knows the intents and changes that touch its files, and so do its container and the system', () => {
  const a = analyze(completeMap(), files);
  assert.deepEqual([el(a, 'app').intents, el(a, 'app').changes], [['two', 'tidy'], ['two/core', 'tidy/imports']]);
  assert.deepEqual([el(a, 'lib').intents, el(a, 'lib').changes], [['two'], ['two/core']]);
  assert.deepEqual([el(a, 'misc').intents, el(a, 'idle').intents], [['files'], []]);
  assert.deepEqual(el(a, 'svc').intents, ['two', 'tidy', 'files']);
  assert.deepEqual(el(a, 'system').intents, ['two', 'tidy', 'files']);
});

test('a finding belongs to the intent whose change shows its line, or the one it names', () => {
  const map = completeMap();
  map.findings.push(
    { id: 'f2', severity: 'low', title: 'G', detail: 'D', intent: 'tidy' },
    { id: 'f3', severity: 'medium', title: 'H', impact: 'The reader has to try again.', detail: 'D', component: 'misc' },
    { id: 'f4', severity: 'low', title: 'K', detail: 'D', file: 'src/app.py', line: 2, intent: 'two' },
  );
  const a = analyze(map, files);
  assert.deepEqual(a.errors, []);
  const f = (id) => a.findings.find((x) => x.id === id);
  assert.deepEqual([f('f1').intent, f('f1').change, f('f1').component], ['two', 'two/core', 'lib']);
  assert.deepEqual([f('f2').intent, f('f2').component, f('f2').row], ['tidy', null, null]);
  assert.deepEqual([f('f3').intent, f('f3').component], [null, 'misc']);
  assert.equal(f('f4').intent, 'tidy', 'the line decides');
  assert.deepEqual(goal(a, 'two').findings, ['f1']);
  assert.deepEqual(goal(a, 'tidy').findings, ['f2', 'f4'], 'both low: in the authored order');
  assert.deepEqual(goal(a, 'two').changes[0].findings, ['f1']);
  assert.deepEqual(el(a, 'lib').findings, ['f1']);
  assert.deepEqual(a.warnings.map((w) => w.where), ['findings[2]', 'findings[3].intent']);
  map.findings[1].intent = 'nope';
  assert.ok(analyze(map, files).errors.some((e) => e.where === 'findings[1].intent'));
});

test('the view gives each intent its worst finding', () => {
  const view = viewFor();
  assert.deepEqual(view.intents.map((x) => [x.id, x.heat]), [['two', 'high'], ['tidy', null], ['files', null]]);
  assert.equal(view.intents[0].changes[0].heat, 'high');
  assert.equal(view.why, 'I');
  assert.equal(view.picture.type, 'flow');
});

test('housekeeping: at most one, last, no number, no before and after needed, no behaviour warning', () => {
  const map = completeMap();
  map.intents.push({ id: 'more', title: 'More', housekeeping: true, changes: [{ id: 'x', title: 'X', refs: ['src/new.py:1'] }] });
  assert.ok(analyze(map, files).errors.some((e) => e.where === 'intents[3].housekeeping'));
  const code = completeMap();
  intent(code, 'files').changes.push({ id: 'code', title: 'Code', note: 'Some code.', refs: ['src/new.py:3-4'] });
  const a = analyze(code, files);
  assert.deepEqual([a.errors, a.warnings], [[], []]);
  const only = completeMap();
  only.intents = [intent(only, 'files')];
  delete only.picture;
  intent(only, 'files').changes[0].refs.push('src/app.py', 'src/new.py');
  assert.deepEqual(analyze(only, files).warnings.map((w) => w.where), ['intents']);
});

test('intents: count, ids, required fields and changes', () => {
  const errs = (edit) => { const map = completeMap(); edit(map); return analyze(map, files).errors.map((e) => e.where); };
  assert.ok(errs((m) => { m.intents = []; }).includes('intents'));
  assert.ok(errs((m) => { delete m.intents; }).includes('intents'));
  assert.ok(errs((m) => { m.intents[1].id = 'tidy'; }).includes('intents[2].id'));
  assert.ok(errs((m) => { m.intents[1].id = 'a/b'; }).includes('intents[1].id'));
  assert.ok(errs((m) => { delete m.intents[1].before; }).includes('intents[1].before'));
  assert.ok(errs((m) => { m.intents[2].changes = []; }).includes('intents[2].changes'));
  assert.ok(errs((m) => { m.intents[2].changes.push({ id: 'imports', title: 'Twice', refs: ['src/new.py:1'] }); }).includes('intents[2].changes[1].id'));
  const many = completeMap();
  for (let i = 0; i < 5; i++) many.intents.push({ id: `g${i}`, title: 'G', before: 'b', after: 'a', changes: [{ id: 'x', title: 'X', refs: ['img.png'], mechanical: true }] });
  assert.deepEqual(analyze(many, files).warnings.map((w) => w.where), ['intents']);
});

test('maps in the v0.4 shape are refused with a pointer to the new fields', () => {
  const map = completeMap();
  map.intent = 'Old why';
  map.summary = { points: [] };
  comps(map)[0].changes = [];
  comps(map)[0].behaviour = [];
  const where = analyze(map, files).errors.map((e) => e.where);
  for (const w of ['intent', 'summary', 'system.containers[0].components[0].changes', 'system.containers[0].components[0].behaviour']) assert.ok(where.includes(w), w);
});

test('a sequence links its steps to elements, code, intents and findings', () => {
  const map = completeMap();
  map.findings[0].diagram = sequence();
  const a = analyze(map, files);
  assert.deepEqual(a.errors, []);
  const d = a.findings[0].diagram;
  assert.deepEqual([d.steps[0].target.component, d.steps[0].target.change, d.steps[0].target.intent], ['lib', 'two/core', 'two']);
  assert.equal(d.steps[1].finding, 'f1');
  assert.deepEqual(d.actors[2], { id: 'db2', element: 'db', label: 'Replica' });
});

test('a container and the system carry the sum of what is inside them', () => {
  const a = analyze(completeMap(), files);
  const [sys, svc, app, lib, misc] = ['system', 'svc', 'app', 'lib', 'misc'].map((id) => el(a, id));
  assert.deepEqual([svc.additions, svc.deletions], [app.additions + lib.additions + misc.additions, app.deletions + lib.deletions + misc.deletions]);
  assert.deepEqual([sys.status, svc.status, sys.additions], ['changed', 'changed', svc.additions]);
  assert.deepEqual(svc.findings, ['f1']);
  assert.equal(viewFor().elements.find((e) => e.id === 'system').heat, 'high');
  assert.deepEqual(svc.split.code, { additions: app.additions + lib.additions, deletions: app.deletions + lib.deletions });
});

test('each zoom level lifts relations to the boxes it shows', () => {
  const a = analyze(completeMap(), files);
  assert.equal(a.start, 'svc', 'the map opens inside the only changed container');
  const edges = (key) => a.views[key].edges.map((e) => `${e.from}>${e.to}:${e.status}`);
  assert.deepEqual(a.views.context.nodes, [{ id: 'system', inside: true }, { id: 'user', inside: false }, { id: 'db', inside: false }]);
  assert.deepEqual(edges('context'), ['user>system:unchanged', 'system>db:added']);
  assert.deepEqual(edges('system'), ['user>svc:unchanged', 'svc>db:added']);
  assert.deepEqual(a.views.svc.nodes.map((n) => n.id), ['app', 'lib', 'misc', 'idle', 'user', 'db']);
  assert.deepEqual(edges('svc'), ['user>app:unchanged', 'app>db:added', 'app>idle:removed', 'app>lib:added']);
});

test('with two changed containers the map opens one level up, and merged relations keep existing', () => {
  const map = completeMap();
  const moved = comps(map).splice(2, 1)[0];
  map.system.containers.push({ id: 'tools', name: 'Tools', components: [moved] });
  map.system.relations.push({ from: 'app', to: 'misc', status: 'added' }, { from: 'idle', to: 'misc', status: 'removed' });
  const a = analyze(map, files);
  assert.deepEqual(a.errors, []);
  assert.equal(a.start, 'system');
  assert.deepEqual(a.views.system.edges.find((e) => e.from === 'svc' && e.to === 'tools').status, 'unchanged');
  assert.ok(a.views.svc.nodes.some((n) => n.id === 'tools' && !n.inside), 'the other container is context');
  assert.deepEqual(el(a, 'tools').intents, ['files']);
});

test('analyze rejects unknown ids, bad refs and missing fields', () => {
  const map = completeMap();
  map.system.relations.push({ from: 'app', to: 'ghost' }, { from: 'app', to: 'system' });
  intent(map, 'files').changes[0].refs = ['src/missing.py'];
  comps(map)[3].status = 'fresh';
  comps(map).push({ id: 'app', name: 'Twice', status: 'unchanged' });
  map.findings[0].severity = 'urgent';
  map.findings[0].diagram = sequence();
  map.findings[0].diagram.steps.push({ from: 'app', to: 'nobody', text: 'x' }, { at: 'app', text: 'y', finding: 'nope' }, { from: 'app', to: 'app', text: 'z' });
  map.picture.steps.push({ label: 'x', element: 'nobody' }, { label: 'y', change: 'moved' });
  intent(map, 'two').picture.actors.push('nobody');
  delete map.picture.caption;
  delete intent(map, 'two').picture.caption;
  const where = analyze(map, files).errors.map((e) => e.where);
  for (const w of ['system.relations[4].to', 'system.relations[5].to', 'intents[0].changes[0].refs[0]', 'system.containers[0].components[3].status',
    'system.containers[0].components[4].id', 'findings[0].severity', 'findings[0].diagram.steps[3].to', 'findings[0].diagram.steps[4].finding', 'findings[0].diagram.steps[5]', 'picture.steps[3].element', 'picture.steps[4].change',
    'picture.caption', 'intents[1].picture.caption', 'intents[1].picture.actors[2]']) assert.ok(where.includes(w), w);
  assert.ok(analyze({ title: 'T', why: 'I' }, files).errors.some((e) => e.where === 'system'));
  assert.ok(analyze({ title: 'T', why: 'I' }, files).errors.some((e) => e.where === 'intents'));
});

test('a sequence actor is always an element of the system', () => {
  const map = completeMap();
  map.findings[0].diagram = sequence();
  map.findings[0].diagram.actors.push({ id: 'cron', label: 'Cron' });
  assert.ok(analyze(map, files).errors.some((e) => e.where === 'findings[0].diagram.actors[3]'));
});

test('what is read before the code is plain words: code names are refused, long text is flagged', () => {
  const problems = (edit) => { const map = completeMap(); edit(map); const a = analyze(map, files); return [a.errors.map((e) => e.where), a.warnings.map((w) => w.where)]; };
  assert.deepEqual(problems((m) => { m.why = 'Makes `main()` faster.'; }), [['why'], []]);
  assert.deepEqual(problems((m) => { m.intents[1].after = 'Uses `two`'; m.limits[0] = 'No `db`'; m.picture.caption = 'The `flow`'; m.intents[1].picture.caption = 'A `seq`'; }),
    [['intents[1].after', 'intents[1].picture.caption', 'limits[0]', 'picture.caption'], []]);
  assert.deepEqual(problems((m) => { m.intents[1].title = 'main() returns two'; m.intents[1].before = 'per_host_limit was 1'; m.intents[2].after = 'Pass --no-cache'; }),
    [[], ['intents[1].title', 'intents[1].before', 'intents[2].after']]);
  assert.deepEqual(problems((m) => { m.why = 'i'.repeat(241); m.intents[1].title = 't'.repeat(71); m.intents[1].before = 'b'.repeat(111); m.intents[0].title = 'h'.repeat(71); }),
    [[], ['why', 'intents[0].title', 'intents[1].title', 'intents[1].before']]);
  assert.deepEqual(problems((m) => { m.limits.push('x', 'y', 'z'); }), [[], ['limits']]);
});

test('impact and terms validate plain words, shape and length and reach the view', () => {
  const map = completeMap();
  map.terms = [{ term: 'credit note', means: 'a record that reduces what the customer owes' }];
  const view = viewFor(map);
  assert.deepEqual(view.terms, map.terms);
  assert.equal(view.findings[0].impact, 'The invoice does not arrive.');
  for (const [severity, expected] of [['high', true], ['medium', true], ['low', false]]) {
    const copy = structuredClone(map);
    delete copy.findings[0].impact;
    copy.findings[0].severity = severity;
    assert.equal(analyze(copy, files).warnings.some(({ where }) => where === 'findings[0].impact'), expected);
  }
  const errors = (edit) => { const copy = structuredClone(map); edit(copy); return analyze(copy, files).errors.map(({ where }) => where); };
  for (const impact of [false, null, '', 'x'.repeat(221), 'It calls `charge()` twice.']) {
    assert.deepEqual(errors((m) => { m.findings[0].impact = impact; }), ['findings[0].impact']);
  }
  assert.deepEqual(errors((m) => { m.terms = {}; }), ['terms']);
  assert.deepEqual(errors((m) => { m.terms = Array.from({ length: 13 }, (_, i) => ({ term: `word ${i}`, means: 'a word' })); }), ['terms']);
  assert.deepEqual(errors((m) => { m.terms.push(null, { term: ' ' }, { term: 'Credit Note', means: 'a duplicate' }); }), ['terms[1]', 'terms[2].term', 'terms[3].term']);
  for (const means of [false, '', 'x'.repeat(141), 'It calls `charge()` twice.']) {
    assert.deepEqual(errors((m) => { m.terms[0].means = means; }), ['terms[0].means']);
  }
  map.terms[0].means = 'Calls charge() again';
  map.findings[0].impact = 'Set late_flag again.';
  assert.deepEqual(analyze(map, files).warnings.map(({ where }) => where), ['terms[0].means', 'findings[0].impact']);
});

test('check warns once per overview field using a defined newcomer term, not detail', () => {
  const map = completeMap();
  map.terms = [{ term: 'credit note', means: 'a record that reduces what the customer owes' }, { term: 'batch', means: 'a group of payments' }];
  map.title = 'CREDIT NOTES and credit notes in a batch';
  map.why = 'Credit notes are grouped in batches.';
  Object.assign(map.intents[1], { title: 'A credit note is created', before: 'No credit notes', after: 'Two credit notes' });
  map.intents[2].title = 'The credit notebook is unchanged';
  map.intents[1].behaviour[0].when = 'A CREDIT NOTE appears';
  map.intents[1].picture.caption = 'A credit note';
  Object.assign(map.findings[0], { title: 'A credit note is missing', impact: 'Credit notes do not arrive.', detail: 'The batches missed a credit note.' });
  map.limits = ["A batch doesn't check the total.", 'A batchwork report is not sent.'];
  const { warnings, errors } = analyze(map, files);
  assert.deepEqual(errors, []);
  const flagged = warnings.filter(({ message }) => message.includes('your own word list'));
  assert.deepEqual(flagged.map(({ where }) => where), [
    'title', 'why', 'intents[1].title', 'intents[1].before', 'intents[1].after', 'findings[0].title', 'findings[0].impact', 'limits[0]',
  ]);
  const message = (term) => `uses "${term}", which your own word list says a newcomer does not know; say it in plain words here (your "means" is a start) and keep the term for the detail and the code`;
  assert.equal(flagged[0].message, `${message('credit note')}. ${message('batch')}`);
  assert.equal(flagged.at(-1).message, message('batch'));
});

test('a structure picture needs something added or removed, and a flow needs a changed stage', () => {
  const warned = (picture) => { const map = completeMap(); map.picture = { caption: 'A picture', ...picture }; const a = analyze(map, files); assert.deepEqual(a.errors, []); return a.warnings.map((w) => w.where); };
  assert.deepEqual(warned({ type: 'structure', show: ['user', 'app'] }), ['picture']);
  assert.deepEqual(warned({ type: 'structure', show: ['app', 'db', 'app'] }), [], 'app → db is a new relation; a repeated id is dropped');
  assert.deepEqual(warned({ type: 'flow', steps: [{ label: 'A', intent: 'two' }, { label: 'B' }] }), ['picture.steps']);
});

test('a finding can carry a diagram, and can sit on a component without a line', () => {
  const map = completeMap();
  map.findings.push({ id: 'f2', severity: 'low', title: 'G', detail: 'D', component: 'misc', intent: 'files', diagram: { type: 'sequence', actors: ['app', 'db'], steps: [{ from: 'app', to: 'db', text: 'a' }, { at: 'db', text: 'b', alert: true }] } });
  const a = analyze(map, files);
  assert.deepEqual(a.errors, []);
  const f2 = a.findings.find((f) => f.id === 'f2');
  assert.deepEqual([f2.component, f2.intent, f2.row, f2.diagram.steps[1].alert], ['misc', 'files', null, true]);
  assert.deepEqual(el(a, 'misc').findings, ['f2']);
  map.findings[1].component = 'svc';
  assert.ok(analyze(map, files).errors.some((e) => e.where === 'findings[1].component'));
});

test('behaviour validation rejects malformed rows and checks finding ids', () => {
  const cases = [
    ['not an array', 'behaviour'], [[null], 'behaviour[0]'],
    [[{ ...row, when: ' ' }], 'behaviour[0].when'], [[{ ...row, after: 42 }], 'behaviour[0].after'],
    [[{ ...row, before: undefined }], 'behaviour[0].before'], [[{ ...row, tested: 'maybe' }], 'behaviour[0].tested'],
    [[{ ...row, finding: 'missing' }], 'behaviour[0].finding'], [[{ ...row, test: false }], 'behaviour[0].test'],
  ];
  for (const [behaviour, where] of cases) {
    const map = completeMap();
    map.intents[1].behaviour = behaviour;
    assert.ok(analyze(map, files).errors.some((e) => e.where === `intents[1].${where}`), where);
  }
});

test('authoring guidance: missing behaviour, too many rows, long text and long names warn', () => {
  const warned = (edit) => { const map = completeMap(); edit(map); const a = analyze(map, files); assert.deepEqual(a.errors, []); return a.warnings.map((w) => w.where); };
  const c0 = 'system.containers[0].components[0]';
  assert.deepEqual(warned((m) => { delete m.intents[1].behaviour; }), ['intents[1].behaviour']);
  assert.deepEqual(warned((m) => { m.intents[1].behaviour = Array.from({ length: 6 }, () => ({ ...row })); }), ['intents[1].behaviour']);
  assert.deepEqual(warned((m) => { m.intents[1].behaviour = [{ ...row, when: 'w'.repeat(81), test: 't'.repeat(121) }]; }), ['intents[1].behaviour[0].when', 'intents[1].behaviour[0].test']);
  assert.deepEqual(warned((m) => { comps(m)[0].name = 'n'.repeat(29); comps(m)[0].description = 'd'.repeat(61); }), [`${c0}.name`, `${c0}.description`]);
  assert.deepEqual(warned((m) => { m.system.relations[0].label = 'l'.repeat(29); }), ['system.relations[0].label']);
  assert.deepEqual(warned((m) => { m.title = 't'.repeat(61); }), ['title']);
  assert.deepEqual(warned((m) => { m.system.containers[0].technology = 't'.repeat(25); }), ['system.containers[0].technology']);
  // an intent whose code changes are all mechanical needs no behaviour rows
  assert.deepEqual(warned((m) => { delete m.intents[2].behaviour; m.intents[2].changes[0].mechanical = true; }), []);
});

test('file kinds are derived from paths, with test patterns taking precedence over extensions', () => {
  const cases = [
    ['test/data.json', 'test'], ['pkg/tests/helper.py', 'test'], ['spec/fixture.txt', 'test'],
    ['pkg/__tests__/fixture.png', 'test'], ['test_thing.py', 'test'], ['pkg/thing_test.go', 'test'], ['thing.test.js', 'test'],
    ['thing.spec.tsx', 'test'], ['ThingTest.java', 'test'], ['ThingTests.cs', 'test'], ['pkg/conftest.py', 'test'],
    ['README.md', 'other'], ['settings.json', 'other'], ['package-lock.json', 'other'], ['image.png', 'other'], ['LICENSE', 'other'],
    ['src/contest.java', 'code'], ['src/testing_helpers.py', 'code'], ['src/testimony.js', 'code'], ['tests.md', 'other'],
    ...'py js ts tsx go rs java kt cs c cpp swift php rb sh sql vue css html'.split(' ').map((ext) => [`src/x.${ext}`, 'code']),
  ];
  const changedFiles = cases.map(([path]) => ({ path, status: 'added', additions: 0, deletions: 0, hunks: [] }));
  const map = completeMap();
  comps(map)[0].files = ['**'];
  map.intents = [{ id: 'all', title: 'All', before: 'b', after: 'a', behaviour: [row], changes: [{ id: 'all', title: 'All', refs: cases.map(([path]) => path) }] }];
  map.findings = [];
  delete map.picture;
  assert.deepEqual(viewFor(map, changedFiles).files.map((f) => [f.path, f.kind]), cases);
});

test('the view splits lines into code, tests and other', () => {
  const view = viewFor();
  assert.deepEqual(view.meta.split, { code: { files: 2, additions: 7, deletions: 3 }, test: { files: 0, additions: 0, deletions: 0 }, other: { files: 3, additions: 0, deletions: 2 } });
  const app = view.elements.find((e) => e.id === 'app');
  assert.deepEqual(app.split.code, { additions: 3, deletions: 3 });
  assert.equal(view.start, 'svc');
  assert.deepEqual(view.problems, { errors: [], warnings: [] });
});

test('review operations: drafts are sent, delivered once, and replies attach', () => {
  const review = emptyReview();
  applyReviewOp(review, { type: 'comment.add', kind: 'question', target: { type: 'change', key: 'change:two/core', label: 'Return two', context: 'intent "The app returns two"' }, text: 'Why?' });
  applyReviewOp(review, { type: 'comment.add', kind: 'change', target: { type: 'line', key: 'line:1:0:1', path: 'src/new.py', line: 2, side: 'new', snippet: '    return 1', context: 'intent "The app returns two" › change "Return two"' }, text: 'Return 0.' });
  applyReviewOp(review, { type: 'comment.add', kind: 'note', target: { type: 'intent', key: 'intent:tidy', id: 'tidy', label: 'Unused imports are gone' }, text: 'Fine.' });
  assert.equal(pendingDelivery(review), null);
  applyReviewOp(review, { type: 'comment.edit', id: 'c2', text: 'Return zero.' });
  applyReviewOp(review, { type: 'send', finish: false });
  assert.throws(() => applyReviewOp(review, { type: 'comment.edit', id: 'c2', text: 'x' }), /sent comment/);

  const first = pendingDelivery(review);
  assert.equal(first.comments.length, 3);
  const text = formatFeedback(review, first, { intents: [], findings: [] }, '/tmp/s');
  assert.match(text, /^patchtour review: open/);
  assert.match(text, /## Fix requests \(1\)[\s\S]*\[c2\] src\/new\.py:2 \(goal "The app returns two" › change "Return two"\)[\s\S]*> return 1[\s\S]*Return zero\./);
  assert.match(text, /## Questions \(1\)[\s\S]*\[c1\] change "Return two" \(goal "The app returns two"\)/);
  assert.match(text, /## Notes \(1\)[\s\S]*\[c3\] goal "Unused imports are gone"/);
  markDelivered(review, first);
  assert.equal(pendingDelivery(review), null);

  applyReviewOp(review, { type: 'reply', id: 'c1', text: 'Because.' });
  assert.equal(review.comments[0].replies.length, 1);

  applyReviewOp(review, { type: 'opened', key: 'two/core' });
  applyReviewOp(review, { type: 'opened', keys: ['two/core'] });
  assert.deepEqual(review.opened, { 'two/core': true });
  assert.throws(() => applyReviewOp(review, { type: 'opened', key: 'core' }), /intentId/);
  applyReviewOp(review, { type: 'dismiss', id: 'f1', value: true });
  applyReviewOp(review, { type: 'send', finish: true });
  const last = pendingDelivery(review);
  assert.deepEqual([last.comments.length, last.finished], [0, true]);
  const done = formatFeedback(review, last, outlineOf(viewFor()), '/tmp/s');
  assert.match(done, /^patchtour review: finished/);
  assert.match(done, /## Review state\nCode the reviewer opened, per goal:\n- 1 "The app returns two": 1 of 1 piece, all opened\.\n- 2 "Unused imports are gone": 0 of 1 piece\. Not opened: "Imports"\./);
  assert.doesNotMatch(done, /Opened by the reviewer/);
  assert.match(done, /Findings the reviewer dismissed: "F"/);
  assert.throws(() => applyReviewOp(review, { type: 'comment.add', text: 'late' }), /finished/);
});

test('the feedback outline lists each intent with its pieces of code; mechanical changes do not count', () => {
  assert.deepEqual(outlineOf(viewFor()).intents, [
    { key: 'two', number: 1, title: 'The app returns two', changes: [{ key: 'two/core', title: 'Return two' }] },
    { key: 'tidy', number: 2, title: 'Unused imports are gone', changes: [{ key: 'tidy/imports', title: 'Imports' }] },
  ]);
  // Housekeeping is listed only when it has code that counts.
  const map = completeMap();
  intent(map, 'files').changes.push({ id: 'docs', title: 'Docs', note: 'The docs.', refs: ['src/new.py:3-4'] });
  const outline = outlineOf(viewFor(map));
  assert.deepEqual(outline.intents.at(-1), { key: 'files', number: null, title: 'Stale files', changes: [{ key: 'files/docs', title: 'Docs' }] });
  const review = emptyReview();
  applyReviewOp(review, { type: 'send', finish: true });
  assert.match(formatFeedback(review, pendingDelivery(review), outline, null), /- Housekeeping "Stale files": 0 of 1 piece\. Not opened: "Docs"\./);
});

test('a step of a picture leads to the changes that implement it', () => {
  const map = completeMap();
  intent(map, 'two').changes.push({ id: 'more', title: 'More', note: 'More.', refs: ['src/new.py:3-4'] });
  intent(map, 'two').picture = { type: 'flow', caption: 'Two stages', steps: [
    { label: 'Ask', note: 'Asks twice', changes: ['more', 'core', 'more'] },
    { label: 'Answer', note: 'Answers', file: 'src/new.py', line: 1 },
    { label: 'Done' },
  ] };
  const a = analyze(map, files);
  assert.deepEqual(a.errors, []);
  const steps = goal(a, 'two').picture.steps;
  assert.deepEqual(steps.map((s) => s.changes), [['two/more', 'two/core'], ['two/core'], []], 'named, derived from the line, none');
  // A sequence step derives its change from its line, too.
  assert.deepEqual(goal(analyze(completeMap(), files), 'two').picture.steps.map((s) => s.changes), [['two/core'], []]);
  // A finding's diagram may name changes of the finding's intent.
  const withDiagram = completeMap();
  withDiagram.findings[0].diagram = { ...sequence(), steps: [{ from: 'user', to: 'app', text: 'calls', changes: ['core'] }, { at: 'app', text: 'thinks' }] };
  const fa = analyze(withDiagram, files);
  assert.deepEqual(fa.errors, []);
  assert.deepEqual(fa.findings[0].diagram.steps[0].changes, ['two/core']);
});

test('check refuses unknown changes on steps, and changes on the whole-change picture', () => {
  const errs = (edit) => { const map = completeMap(); edit(map); return analyze(map, files).errors.map((e) => [e.where, e.message]); };
  const unknown = errs((m) => { intent(m, 'two').picture.steps[1].changes = ['imports']; });
  assert.deepEqual(unknown.map(([w]) => w), ['intents[1].picture.steps[1].changes[0]']);
  assert.match(unknown[0][1], /"imports" is not a change of intent "two" \(its changes: core\)/);
  assert.deepEqual(errs((m) => { intent(m, 'two').picture.steps[1].changes = 'core'; }).map(([w]) => w), ['intents[1].picture.steps[1].changes']);
  const summary = errs((m) => { m.picture.steps[0].changes = ['core']; });
  assert.deepEqual(summary.map(([w]) => w), ['picture.steps[0].changes']);
  assert.match(summary[0][1], /name the step's "intent"/);
});

test('a step of the whole-change picture names its intent; unknown intents are refused', () => {
  const a = analyze(completeMap(), files);
  assert.deepEqual(a.picture.steps.map((s) => s.intent), [null, 'two', 'tidy']);
  assert.deepEqual(viewFor().picture.steps[1].intent, 'two');
  const map = completeMap();
  map.picture.steps[0].intent = 'nope';
  assert.deepEqual(analyze(map, files).errors.map((e) => e.where), ['picture.steps[0].intent']);
});

test('pictures that lead nowhere are flagged: an intent\'s steps without changes, the summary\'s without intents', () => {
  const warned = (edit) => { const map = completeMap(); edit(map); const a = analyze(map, files); assert.deepEqual(a.errors, []); return a.warnings.map((w) => w.where); };
  assert.deepEqual(warned((m) => { m.picture.steps.forEach((s) => delete s.intent); }), ['picture.steps']);
  assert.deepEqual(warned((m) => { delete intent(m, 'two').picture.steps[0].file; delete intent(m, 'two').picture.steps[0].line; }), ['intents[1].picture.steps']);
});

test('a change\'s note opens with a sentence the outline shows on its own', () => {
  assert.equal(firstSentence('Look at line 66. Every `HTTPError` is retried.'), 'Look at line 66.');
  assert.equal(firstSentence('Calls `a.b()` first, e.g. on start. Then more.'), 'Calls `a.b()` first, e.g. on start.');
  assert.equal(firstSentence('One line\nwrapped here.\n\nSecond paragraph.'), 'One line wrapped here.');
  assert.equal(firstSentence('No full stop'), 'No full stop');
  assert.equal(firstSentence(''), '');
  assert.equal(viewFor().intents[0].changes[0].gist, 'N');
  const warned = (edit) => { const map = completeMap(); edit(map); return analyze(map, files).warnings.map((w) => w.where); };
  assert.deepEqual(warned((m) => { intent(m, 'tidy').changes[0].note = `${'x'.repeat(161)}. Short.`; }), ['intents[2].changes[0].note']);
  assert.deepEqual(warned((m) => { delete intent(m, 'tidy').changes[0].note; }), ['intents[2].changes[0].note']);
  assert.deepEqual(warned((m) => { delete intent(m, 'files').changes[0].note; }), [], 'mechanical changes need no note');
});

test('a two-lane flow lines up before and now by stage id', () => {
  const lanes = (edit) => {
    const map = completeMap();
    map.picture = { type: 'flow', caption: 'Before and now',
      before: [{ id: 'build', label: 'Build' }, { id: 'deploy', label: 'Deploy', approval: true }, { id: 'migrate', label: 'Migrate', note: 'After' }, { id: 'smoke', label: 'Smoke test' }],
      now: [{ id: 'build', label: 'Build' }, { id: 'migrate', label: 'Migrate', note: 'First', intent: 'two' }, { id: 'gate', label: 'Gate', else: { label: 'Rollback', note: 'Undo', finding: 'f1' } }, { id: 'deploy', label: 'Deploy', note: 'Staged' }] };
    if (edit) edit(map.picture);
    return analyze(map, files);
  };
  const a = lanes();
  assert.deepEqual(a.errors, []);
  assert.deepEqual(a.warnings, []);
  const { before, now, columns } = a.picture.lanes;
  assert.deepEqual(before.map((x) => [x.id, x.change]), [['build', null], ['deploy', null], ['migrate', 'moved'], ['smoke', 'removed']]);
  assert.deepEqual(now.map((x) => [x.id, x.change]), [['build', null], ['migrate', 'moved'], ['gate', 'new'], ['deploy', 'changed']]);
  // kept stages share a column; new ones have no before cell, moved and removed ones no now cell
  assert.deepEqual(columns, [{ before: 0, now: 0 }, { before: null, now: 1 }, { before: null, now: 2 }, { before: 1, now: 3 }, { before: 2, now: null }, { before: 3, now: null }]);
  assert.equal(before[1].approval, true);
  assert.deepEqual([now[2].fails.label, now[2].fails.finding], ['Rollback', 'f1']);
  assert.equal(a.picture.steps, now, 'the now lane is what the rest of the model reads as the steps');

  const where = (x) => x.errors.map((e) => e.where);
  assert.ok(where(lanes((p) => { delete p.now[1].id; })).includes('picture.now[1].id'));
  assert.ok(where(lanes((p) => { p.before[1].id = 'build'; })).includes('picture.before[1].id'));
  assert.ok(where(lanes((p) => { p.steps = [{ label: 'A' }, { label: 'B' }]; })).includes('picture.steps'));
  assert.ok(where(lanes((p) => { p.now[2].else = { note: 'no label' }; })).includes('picture.now[2].else.label'));
  assert.ok(where(lanes((p) => { p.now[2].else.finding = 'nope'; })).includes('picture.now[2].else.finding'));
  const same = lanes((p) => { p.before = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]; p.now = [{ id: 'a', label: 'A', intent: 'two' }, { id: 'b', label: 'B' }]; });
  assert.deepEqual(same.warnings.map((w) => w.where), ['picture']);
});

test('a change can also serve other intents, which then list it as shared', () => {
  const map = completeMap();
  intent(map, 'two').changes[0].also = ['tidy', 'tidy'];
  const a = analyze(map, files);
  assert.deepEqual(a.errors, []);
  const by = (id) => a.intents.find((x) => x.id === id);
  assert.deepEqual(by('two').changes[0].also, ['tidy']);
  assert.deepEqual(by('tidy').shared, ['two/core']);
  assert.deepEqual(by('two').shared, []);
  const where = (edit) => { const m = completeMap(); edit(intent(m, 'two').changes[0]); return analyze(m, files).errors.map((e) => e.where); };
  assert.ok(where((c) => { c.also = ['nope']; }).some((w) => w.endsWith('.also[0]')));
  assert.ok(where((c) => { c.also = ['two']; }).some((w) => w.endsWith('.also[0]')));
  assert.ok(where((c) => { c.also = 'tidy'; }).some((w) => w.endsWith('.also')));
});

test('an invalid container status is reported and replaced by the derived one, never kept', () => {
  const map = completeMap();
  map.system.containers[0].status = 'x"><img src=x onerror=alert(1)>';
  const a = analyze(map, files);
  assert.ok(a.errors.some((e) => e.where === 'system.containers[0].status'));
  assert.equal(el(a, 'svc').status, 'changed', 'derived from its components');
  assert.equal(viewFor(map).elements.find((e) => e.id === 'svc').status, 'changed');
  const added = completeMap();
  added.system.containers[0].status = 'added';
  assert.equal(el(analyze(added, files), 'svc').status, 'added', 'a valid authored status is kept');
});

test('a finding keeps only an integer line number and a string path', () => {
  const map = completeMap();
  map.findings[0].line = '2<script>alert(1)</script>';
  const a = analyze(map, files);
  assert.ok(a.errors.some((e) => e.where === 'findings[0].line'));
  const f = a.findings.find((x) => x.id === 'f1');
  assert.equal(f.line, null);
  assert.equal(f.path, 'src/new.py');
  assert.equal(viewFor(map).findings.find((x) => x.id === 'f1').line, null);
  const odd = completeMap();
  odd.findings[0].file = { path: 'src/new.py' };
  assert.equal(analyze(odd, files).findings[0].path, null);
  assert.equal(analyze(completeMap(), files).findings.find((x) => x.id === 'f1').line, 2);
});

test('feedback names a finding without a line number by its file alone', () => {
  const review = emptyReview();
  applyReviewOp(review, { type: 'comment.add', kind: 'note', target: { type: 'finding', key: 'finding:f1', id: 'f1', label: 'F', path: 'src/new.py', line: null }, text: 'Seen.' });
  applyReviewOp(review, { type: 'comment.add', kind: 'note', target: { type: 'finding', key: 'finding:f2', id: 'f2', label: 'G', path: 'src/new.py', line: 2 }, text: 'Seen too.' });
  applyReviewOp(review, { type: 'send', finish: false });
  const text = formatFeedback(review, pendingDelivery(review), { intents: [], findings: [] }, '/tmp/s');
  assert.match(text, /finding "F" at src\/new\.py\n/);
  assert.match(text, /finding "G" at src\/new\.py:2/);
  assert.doesNotMatch(text, /:null/);
});

test('a review read back from browser storage keeps only the shape the page renders', () => {
  const embedded = emptyReview();
  for (const bad of [null, 1, 'x', [], {}, { comments: {} }]) assert.equal(restoreReview(bad, embedded), embedded, `${JSON.stringify(bad)} falls back to the embedded review`);
  const stored = {
    comments: [
      { id: 'c1', kind: 'question', text: 'Why?', target: { type: 'finding', key: 'finding:a', id: 'a', label: 'A', evil: { x: 1 } }, sentAt: null, replies: [{ text: 'Because.' }, { text: 5 }] },
      { id: 'c2"><img src=x onerror=alert(1)>', kind: 'change', text: 'x', target: { type: 'overall' } },
      { id: 'c3', kind: '"><script>', text: 'y', target: { type: 'line', key: 'line:1:2:3', path: 'a.js', line: 4 } },
      { id: 'c4', kind: 'note', text: 'z', target: { type: 'line', key: 'nope' } },
      { id: 'c5', text: 7 },
    ],
    dismissed: { a: true, b: 'yes' }, visited: [], opened: { 'x/y': true }, nextId: 'NaN', finishedAt: 3,
  };
  const r = restoreReview(stored, embedded);
  assert.deepEqual(r.comments.map((c) => c.id), ['c1', 'c3', 'c4'], 'ids that could break out of an attribute are dropped');
  assert.equal(r.comments[1].kind, 'note', 'an unknown kind becomes a note');
  assert.deepEqual(r.comments[0].target, { type: 'finding', key: 'finding:a', id: 'a', label: 'A' });
  assert.deepEqual(r.comments[0].replies, [{ text: 'Because.', at: null }]);
  assert.deepEqual(r.comments[2].target, { type: 'overall', key: 'overall' }, 'a line target without a valid key');
  assert.deepEqual(r.dismissed, { a: true });
  assert.deepEqual(r.visited, {});
  assert.equal(r.nextId, 5, 'the next id never reuses a stored one');
  assert.equal(r.finishedAt, null);
  // What the page does first with it must work.
  assert.equal(r.comments.reduce((n, c) => n + c.replies.length, 0), 1);
  applyReviewOp(r, { type: 'comment.add', text: 'more', kind: 'note' });
  assert.equal(r.comments.at(-1).id, 'c5');
});

test('a previous-version review round-trips and malformed targets keep their comment text', () => {
  const stored = emptyReview();
  const targets = [
    { type: 'line', key: 'line:0:1:2', path: 'src/a.js', line: 7, side: 'old', snippet: 'return;', context: 'intent "Work" › change "Exit"' },
    { type: 'behaviour', key: 'behaviour:a:0', id: 'a', row: 0, label: 'Starts', context: 'intent "Work"' },
    { type: 'finding', key: 'finding:b', id: 'b', label: 'Missing result', path: null, line: null },
    { type: 'overall', key: 'overall', live: { path: '/', width: 'Desktop', actions: ['Clicked Save'] } },
  ];
  for (const target of targets) applyReviewOp(stored, { type: 'comment.add', text: 'Keep this', target });
  applyReviewOp(stored, { type: 'send', finish: true });
  applyReviewOp(stored, { type: 'reply', id: 'c1', text: 'Fixed' });
  assert.deepEqual(restoreReview(stored, emptyReview()), stored);
  for (const changes of [{ context: 9 }, { path: 7 }, { line: '7' }, { key: 22 }]) {
    const broken = structuredClone(stored);
    Object.assign(broken.comments[0].target, changes);
    const restored = restoreReview(broken, emptyReview()).comments[0];
    assert.deepEqual(restored.target, { type: 'overall', key: 'overall' });
    assert.equal(restored.text, 'Keep this');
  }
});
