// Captured evidence and the tour: the model's validation, and trees, run and attach against
// a temporary git repository (as the loop test does).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseDiff } from '../src/diff.js';
import { attachShots, captureRun, cleanOutput, ensureTrees, imageInfo, readMedia } from '../src/evidence.js';
import { analyze, buildView, fileInventory, intentFiles } from '../src/model.js';
import { startServer } from '../src/server.js';
import { createSession, emptyReview, loadSession, writeJson } from '../src/session.js';
import { applyReviewOp, formatFeedback } from '../src/shared.js';

// ---------- the model: a tour of captured evidence ----------

const PATCH = `diff --git a/src/app.py b/src/app.py
index 1111111..2222222 100644
--- a/src/app.py
+++ b/src/app.py
@@ -1,3 +1,3 @@
 import os
-WAIT = 1
+WAIT = 2
 print(WAIT)
diff --git a/src/list.py b/src/list.py
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/src/list.py
@@ -0,0 +1,2 @@
+def show():
+    return []
`;
const files = parseDiff(PATCH);

const MEDIA = {
  main: { kind: 'run', id: 'main', command: 'app', before: { exit: 0, ms: 10, output: 'one', lines: 1, cut: 0 }, after: { exit: 1, ms: 20, output: 'two', lines: 1, cut: 0 } },
  'list@desktop': { kind: 'shots', id: 'list@desktop', group: 'list', variant: 'desktop', before: null, after: { file: 'list@desktop.after.png', type: 'png', width: 1280, height: 800 } },
  'list@phone': { kind: 'shots', id: 'list@phone', group: 'list', variant: 'phone', before: null, after: { file: 'list@phone.after.png', type: 'png', width: 390, height: 844 } },
};

function baseMap(extra = {}) {
  return {
    title: 'Longer wait and a list',
    why: 'The app waits longer and shows a list.',
    intents: [
      { id: 'wait', title: 'The app waits two seconds', before: 'One second', after: 'Two seconds',
        behaviour: [{ when: 'Always', before: 'One second', after: 'Two seconds', tested: 'no' }],
        changes: [{ id: 'const', title: 'The constant', note: 'Doubled.', refs: ['src/app.py'] }] },
      { id: 'list', title: 'A list screen', before: 'No list', after: 'An empty list',
        behaviour: [{ when: 'Opening the list', before: 'No such screen', after: 'An empty list', tested: 'no' }],
        changes: [{ id: 'screen', title: 'The screen', note: 'Always empty.', refs: ['src/list.py'] }] },
    ],
    picture: { type: 'flow', caption: 'Start, then wait', steps: [{ label: 'Start', intent: 'wait' }, { label: 'Wait', note: 'Two seconds', intent: 'wait' }] },
    system: { name: 'App', containers: [{ id: 'app', name: 'App', components: [{ id: 'main', name: 'Main', status: 'changed', files: ['src/**'] }] }] },
    ...extra,
  };
}

const TOUR = [
  { id: 'run', title: 'The app, before and now', say: 'It now prints two. Look at the exit code.', intent: 'wait', run: 'main', changes: ['const'] },
  { id: 'screen', title: 'The new list', say: 'A new screen.', intent: 'list', shots: 'list', refs: ['src/list.py:1'] },
  { id: 'flow', title: 'How it runs', say: 'Start, then wait.', picture: 'change' },
];

test('a tour validates: stops, media by id or group, intents, code behind a stop', () => {
  const a = analyze(baseMap({ tour: TOUR }), files, { media: MEDIA });
  assert.deepEqual(a.errors, []);
  assert.deepEqual(a.warnings, []);
  assert.deepEqual(a.tour.map((s) => [s.number, s.id, s.exhibit.kind]), [[1, 'run', 'run'], [2, 'screen', 'shots'], [3, 'flow', 'picture']]);
  // A group lists its widths, widest first; refs lead to the changes that show them.
  assert.deepEqual(a.tour[1].exhibit.items, ['list@desktop', 'list@phone']);
  assert.deepEqual(a.tour[1].code, ['list/screen']);
  assert.deepEqual(a.tour[0].code, ['wait/const']);
  assert.equal(a.tour[2].exhibit.diagram, a.picture);
});

test('a map without a tour behaves as before, and captures without a tour are flagged', () => {
  const plain = analyze(baseMap(), files);
  assert.deepEqual(plain.errors, []);
  assert.deepEqual(plain.tour, []);
  assert.ok(!plain.warnings.some((w) => w.where === 'tour'));
  const loose = analyze(baseMap(), files, { media: MEDIA });
  assert.match(loose.warnings.find((w) => w.where === 'tour').message, /3 captures are in media\/ but the map has no "tour"/);
});

test('a stop refuses unknown media, the wrong kind, unknown intents and changes, and code words', () => {
  const tour = [
    { id: 'a', title: 'Missing run', say: 'Look.', run: 'nope' },
    { id: 'b', title: 'Wrong kind', say: 'Look.', run: 'list' },
    { id: 'c', title: 'Wrong kind again', say: 'Look.', shots: 'main' },
    { id: 'd', title: 'Two things', say: 'Look.', run: 'main', shots: 'list' },
    { id: 'e', title: 'Nothing', say: 'Look.' },
    { id: 'f', title: 'Unknown intent', say: 'Look.', intent: 'nope', run: 'main' },
    { id: 'g', title: 'Unknown change', say: 'Look.', intent: 'wait', run: 'main', changes: ['nope', 'list/screen', 'orphan'] },
    { id: 'h', title: 'Code words', say: 'Run `app --fast` now.', run: 'main' },
    { id: 'h', title: 'Twice', say: 'Look.', run: 'main' },
    { id: 'i', title: 'No picture', say: 'Look.', picture: 'list' },
  ];
  const a = analyze(baseMap({ tour }), files, { media: MEDIA });
  const at = (where) => a.errors.filter((e) => e.where === where).map((e) => e.message).join(' | ');
  assert.match(at('tour[0].run'), /"nope" is not a captured run; capture it with `patchtour run <session> nope -- <command>` \(captured: main, list@desktop, list@phone\)/);
  assert.match(at('tour[1].run'), /is a screenshot; show it with "shots"/);
  assert.match(at('tour[2].shots'), /is a captured run; show it with "run"/);
  assert.match(at('tour[3]'), /shows shots and run; a stop shows exactly one thing/);
  assert.match(at('tour[4]'), /shows nothing/);
  assert.match(at('tour[5].intent'), /"nope" is not an intent id/);
  assert.match(at('tour[6].changes[0]'), /"nope" is not a change of intent "wait"/);
  assert.equal(at('tour[6].changes[1]'), '');
  assert.match(at('tour[7].say'), /plain words/);
  assert.match(at('tour[8].id'), /used twice/);
  assert.match(at('tour[9].picture'), /intent "list" has no picture/);
  // A stop without a valid exhibit is left out; the others are numbered in order.
  assert.deepEqual(a.tour.map((s) => `${s.number} ${s.id}`), ['1 f', '2 g', '3 h']);
});

test('a behaviour row may cite the stop that shows it running; the stop lists the rows that cite it', () => {
  const map = baseMap({ tour: TOUR });
  map.intents[0].behaviour[0].seen = 'run';
  map.intents[1].behaviour.push({ when: 'Opening the list twice', before: 'No such screen', after: 'The same empty list', tested: 'no', seen: 'flow' });
  const a = analyze(map, files, { media: MEDIA });
  assert.deepEqual(a.errors, []);
  assert.deepEqual(a.warnings, []);
  assert.equal(a.intents[0].behaviour[0].seen, 'run');
  assert.equal(a.intents[1].behaviour[0].seen, null);
  // A stop of no intent may be cited by any intent's row.
  assert.deepEqual(a.tour.map((x) => [x.id, x.citedBy]), [['run', [{ intent: 'wait', row: 0 }]], ['screen', []], ['flow', [{ intent: 'list', row: 1 }]]]);
  // The view carries both, for the app.
  const v = buildView({ skeleton: { repo: 'r' }, map, files, media: MEDIA, mediaProblems: [], id: 's', paths: { dir: '/s' } }, 'serve');
  assert.equal(v.intents[0].behaviour[0].seen, 'run');
  assert.deepEqual(v.tour[0].citedBy, [{ intent: 'wait', row: 0 }]);
});

test('a cited stop must exist and belong to the row\'s intent or to none', () => {
  const map = baseMap({ tour: TOUR });
  map.intents[0].behaviour.push(
    { when: 'A', before: 'a', after: 'b', tested: 'no', seen: 'screen' },
    { when: 'B', before: 'a', after: 'b', tested: 'no', seen: 'nope' },
    { when: 'C', before: 'a', after: 'b', tested: 'no', seen: 3 },
  );
  const a = analyze(map, files, { media: MEDIA });
  const at = (where) => a.errors.filter((e) => e.where === where).map((e) => e.message).join(' | ');
  assert.match(at('intents[0].behaviour[1].seen'), /the stop "screen" belongs to intent "list"; a row may only cite a stop of its own intent or one without an intent/);
  assert.match(at('intents[0].behaviour[2].seen'), /"nope" is not a tour stop \(stops: run, screen, flow\)/);
  assert.match(at('intents[0].behaviour[3].seen'), /is the id of the tour stop that shows this behaviour running/);
  assert.deepEqual(a.tour.map((x) => x.citedBy.length), [0, 0, 0]);
  // Without a tour there is nothing to cite.
  const bare = baseMap();
  bare.intents[0].behaviour[0].seen = 'run';
  assert.match(analyze(bare, files).errors.map((e) => `${e.where}: ${e.message}`).join('\n'), /intents\[0\]\.behaviour\[0\]\.seen: "run" is not a tour stop: the map has no "tour"/);
});

test('a finding may cite the capture that shows it, from any intent; the stop lists the findings that cite it', () => {
  const map = baseMap({ tour: TOUR });
  map.findings = [
    { id: 'slow', severity: 'low', title: 'Slower', detail: 'Two seconds.', intent: 'wait', seen: 'run' },
    // A stop of another intent may be cited: a finding shows whatever capture shows it.
    { id: 'empty', severity: 'high', title: 'Always empty', impact: 'The list has no entries.', detail: 'No rows.', intent: 'wait', seen: 'screen' },
    { id: 'plain', severity: 'medium', title: 'No capture', impact: 'There is nothing to compare.', detail: 'Read only.', intent: 'list' },
  ];
  const a = analyze(map, files, { media: MEDIA });
  assert.deepEqual(a.errors, []);
  assert.deepEqual(a.warnings, []);
  assert.deepEqual(a.findings.map((f) => [f.id, f.seen]), [['empty', 'screen'], ['plain', null], ['slow', 'run']]);
  assert.deepEqual(a.tour.map((s) => [s.id, s.findings]), [['run', ['slow']], ['screen', ['empty']], ['flow', []]]);
  const v = buildView({ skeleton: { repo: 'r' }, map, files, media: MEDIA, mediaProblems: [], id: 's', paths: { dir: '/s' } }, 'serve');
  assert.equal(v.findings.find((f) => f.id === 'slow').seen, 'run');
  assert.deepEqual(v.tour[1].findings, ['empty']);
});

test('a cited capture must be a stop of the tour', () => {
  const map = baseMap({ tour: TOUR });
  map.findings = [
    { id: 'a', severity: 'low', title: 'A', detail: 'x', intent: 'wait', seen: 'nope' },
    { id: 'b', severity: 'low', title: 'B', detail: 'x', intent: 'wait', seen: 7 },
    { id: 'c', severity: 'low', title: 'C', detail: 'x', intent: 'wait', seen: '' },
  ];
  const a = analyze(map, files, { media: MEDIA });
  const at = (where) => a.errors.filter((e) => e.where === where).map((e) => e.message).join(' | ');
  assert.match(at('findings[0].seen'), /"nope" is not a tour stop \(stops: run, screen, flow\)/);
  assert.match(at('findings[1].seen'), /is the id of the tour stop whose capture shows this finding/);
  assert.match(at('findings[2].seen'), /is the id of the tour stop whose capture shows this finding/);
  assert.deepEqual(a.findings.map((f) => f.seen), [null, null, null]);
  const bare = baseMap();
  bare.findings = [{ id: 'a', severity: 'low', title: 'A', detail: 'x', intent: 'wait', seen: 'run' }];
  assert.match(analyze(bare, files).errors.map((e) => `${e.where}: ${e.message}`).join('\n'), /findings\[0\]\.seen: "run" is not a tour stop: the map has no "tour"/);
});

test('a row the author marks contradicted needs the capture and the finding; the finding should cite a capture', () => {
  const map = baseMap({ tour: TOUR });
  map.findings = [
    { id: 'wrong', severity: 'high', title: 'Waits one second', detail: 'The run shows one.', intent: 'wait', seen: 'run' },
    { id: 'blind', severity: 'low', title: 'Not seen', detail: 'x', intent: 'wait' },
  ];
  map.intents[0].behaviour = [
    { when: 'Always', before: 'One second', after: 'Two seconds', tested: 'no', seen: 'run', finding: 'wrong', contradicted: true },
    { when: 'B', before: 'a', after: 'b', tested: 'no', contradicted: true },
    { when: 'C', before: 'a', after: 'b', tested: 'no', seen: 'run', contradicted: 'yes' },
    { when: 'D', before: 'a', after: 'b', tested: 'no', seen: 'run', finding: 'blind', contradicted: true },
    { when: 'E', before: 'a', after: 'b', tested: 'no', seen: 'run', contradicted: false },
  ];
  const a = analyze(map, files, { media: MEDIA });
  const at = (where) => a.errors.filter((e) => e.where === where).map((e) => e.message).join(' | ');
  assert.equal(at('intents[0].behaviour[0].contradicted'), '');
  assert.match(at('intents[0].behaviour[1].contradicted'), /needs "seen"/);
  assert.match(at('intents[0].behaviour[1].contradicted'), /needs "finding"/);
  assert.match(at('intents[0].behaviour[2].contradicted'), /is true when the capture this row cites contradicts its claim/);
  assert.equal(at('intents[0].behaviour[3].contradicted'), '');
  assert.equal(at('intents[0].behaviour[4].contradicted'), '');
  assert.deepEqual(a.intents[0].behaviour.map((r) => r.contradicted), [true, true, false, true, false]);
  const warned = a.warnings.filter((w) => /contradicted/.test(w.where));
  assert.deepEqual(warned.map((w) => w.where), ['intents[0].behaviour[3].contradicted']);
  assert.match(warned[0].message, /the finding "blind" cites no capture/);
});

test('the file inventory: every changed file once, the intents whose own changes show it with their ranges, and who needs it through shared code', () => {
  const patch = `diff --git a/a.js b/a.js
index 1111111..2222222 100644
--- a/a.js
+++ b/a.js
@@ -1,3 +1,4 @@
 one
-two
+TWO
 three
+four
diff --git a/b.js b/b.js
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/b.js
@@ -0,0 +1,3 @@
+x
+y
+z
diff --git a/README.md b/README.md
index 4444444..5555555 100644
--- a/README.md
+++ b/README.md
@@ -1 +1 @@
-old
+new
`;
  const f = parseDiff(patch);
  const map = {
    title: 'Small', why: 'A test.',
    intents: [
      { id: 'a', title: 'First goal', before: 'Old', after: 'New', behaviour: [{ when: 'Always', before: 'x', after: 'y', tested: 'no' }],
        changes: [{ id: 'two', title: 'Two becomes TWO', note: 'Look.', refs: ['a.js:2'] }, { id: 'helper', title: 'A helper', note: 'Look.', refs: ['b.js:1-2'], also: ['b'] }] },
      { id: 'b', title: 'Second goal', before: 'Old', after: 'New', behaviour: [{ when: 'Always', before: 'x', after: 'y', tested: 'no' }],
        changes: [{ id: 'four', title: 'Four', note: 'Look.', refs: ['a.js:4', 'b.js:3'] }] },
      { id: 'hk', housekeeping: true, title: 'Docs', changes: [{ id: 'readme', title: 'README', mechanical: true, refs: ['README.md'] }] },
    ],
    system: { name: 'S', containers: [{ id: 'app', name: 'App', components: [{ id: 'main', name: 'Main', status: 'changed', files: ['*.js'] }, { id: 'docs', name: 'Docs', status: 'changed', files: ['README.md'] }] }] },
  };
  const a = analyze(map, f);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(a.inventory, [
    { file: 0, path: 'a.js', oldPath: null, status: 'modified', additions: 2, deletions: 1, component: 'main', neededBy: [],
      intents: [
        { intent: 'a', side: 'new', ranges: [[2, 2]], additions: 1, deletions: 1, changes: ['a/two'] },
        { intent: 'b', side: 'new', ranges: [[4, 4]], additions: 1, deletions: 0, changes: ['b/four'] },
      ] },
    { file: 1, path: 'b.js', oldPath: null, status: 'added', additions: 3, deletions: 0, component: 'main', neededBy: ['b'],
      intents: [
        { intent: 'a', side: 'new', ranges: [[1, 2]], additions: 2, deletions: 0, changes: ['a/helper'] },
        { intent: 'b', side: 'new', ranges: [[3, 3]], additions: 1, deletions: 0, changes: ['b/four'] },
      ] },
    { file: 2, path: 'README.md', oldPath: null, status: 'modified', additions: 1, deletions: 1, component: 'docs', neededBy: [],
      intents: [{ intent: 'hk', side: 'new', ranges: [[1, 1]], additions: 1, deletions: 1, changes: ['hk/readme'] }] },
  ]);
  assert.deepEqual(fileInventory(a.intents, f, a.fileComponent), a.inventory);
  const v = buildView({ skeleton: { repo: 'r' }, map, files: f, media: {}, mediaProblems: [], id: 's', paths: { dir: '/s' } }, 'serve');
  assert.deepEqual(v.atlas.goals[1].rows.map((r) => r.ranges), [[[4, 4]], [[3, 3]]]);
  assert.deepEqual(v.atlas.goals.map((g) => [g.exclusive, g.shared]), [[0, 2], [0, 2], [1, 0]]);
  assert.deepEqual(v.atlas.goals[2].mechanical, [2]);
});

test('the ranges owned by a goal, including removals and deleted files', () => {
  const patch = `diff --git a/a.js b/a.js
index 1111111..2222222 100644
--- a/a.js
+++ b/a.js
@@ -1,6 +1,6 @@
 one
-two
+TWO
 three
 four
-five
 six
+seven
@@ -20,2 +20,3 @@
 x
+y
 z
diff --git a/old.txt b/old.txt
deleted file mode 100644
index 3333333..0000000
--- a/old.txt
+++ /dev/null
@@ -1,2 +0,0 @@
-gone
-too
`;
  const f = parseDiff(patch);
  const map = {
    title: 'Small', why: 'A test.',
    intents: [
      { id: 'a', title: 'First goal', before: 'Old', after: 'New',
        behaviour: [{ when: 'Always', before: 'x', after: 'y', tested: 'no' }],
        changes: [
          { id: 'c1', title: 'Two becomes TWO', note: 'Look.', refs: ['a.js:1-4'] },
          { id: 'c2', title: 'Five goes', note: 'Look.', refs: ['a.js@old:5'] },
          { id: 'c4', title: 'Old file goes', note: 'Look.', refs: ['old.txt'] },
        ] },
      { id: 'b', title: 'Second goal', before: 'Old', after: 'New',
        behaviour: [{ when: 'Always', before: 'x', after: 'y', tested: 'no' }],
        changes: [{ id: 'c3', title: 'Seven and y', note: 'Look.', refs: ['a.js:6', 'a.js#2'], also: ['a'] }] },
    ],
    system: { name: 'S', containers: [{ id: 'app', name: 'App', components: [{ id: 'main', name: 'Main', status: 'changed', files: ['**'] }] }] },
  };
  const a = analyze(map, f);
  assert.deepEqual(a.errors, []);
  const [first, second] = a.intents;
  // The removed line 5 sits at new line 5; ranges a few lines apart join. The other
  // goal's owned ranges stay out of this one's atlas.
  assert.deepEqual(intentFiles(first.changes, f), [
    { file: 0, path: 'a.js', status: 'modified', side: 'new', ranges: [[2, 5]], additions: 1, deletions: 2, changes: ['a/c1', 'a/c2'] },
    { file: 1, path: 'old.txt', status: 'deleted', side: 'old', ranges: [[1, 2]], additions: 0, deletions: 2, changes: ['a/c4'] },
  ]);
  assert.deepEqual(intentFiles(second.changes, f), [{ file: 0, path: 'a.js', status: 'modified', side: 'new', ranges: [[6, 6], [21, 21]], additions: 2, deletions: 0, changes: ['b/c3'] }]);
});

test('check names a run whose two sides print lines that cannot be compared one to one', () => {
  const side = (output) => ({ exit: 0, ms: 10, output, lines: output.split('\n').length, cut: 0 });
  const media = (before, after) => ({ ...MEDIA, main: { ...MEDIA.main, before: side(before), after: side(after) } });
  const unpaired = analyze(baseMap({ tour: TOUR }), files, { media: media('ran\nran', 'TypeError\nok\nok') });
  assert.ok(unpaired.warnings.some((w) => w.where === 'tour[0].run' && /"main": no line the old version printed pairs with a line the new one printed[\s\S]*"row count: 2" \/ "row count: 1"/.test(w.message)));
  for (const [before, after] of [['row count: 2\nopened: /query/', 'row count: 1\nsaved: x'], ['one', 'two'], ['same', 'same'], ['FAILED test_sample.py\n1 failed in 0.03s', '1 passed in 0.03s']]) {
    assert.deepEqual(analyze(baseMap({ tour: TOUR }), files, { media: media(before, after) }).warnings, [], `${before} / ${after}`);
  }
});

test('authoring guidance for captures: stop count, long words, unshown captures, and putting the picture on the review path', () => {
  const a = analyze(baseMap({ tour: [{ id: 'only', title: 'One', say: 'One. Two. Three sentences here.', run: 'main' }] }), files, { media: MEDIA });
  const msgs = a.warnings.map((w) => `${w.where}: ${w.message}`).join('\n');
  assert.match(msgs, /tour: has 1 stops; a walkthrough a newcomer can follow has 3 to 10/);
  assert.match(msgs, /tour\[0\]\.say: has more than two sentences/);
  assert.match(msgs, /the capture "list@desktop" is not shown by any stop/);
  assert.match(msgs, /picture: with captures, consider making the whole-change picture a stop/);
  const coded = analyze(baseMap({ tour: [...TOUR.slice(0, 2), { ...TOUR[2], say: 'Call show_list() first.' }] }), files, { media: MEDIA });
  assert.ok(coded.warnings.some((w) => w.where === 'tour[2].say' && /reads like code/.test(w.message)));
});

test('feedback names the capture a comment is about', () => {
  const review = emptyReview();
  applyReviewOp(review, { type: 'comment.add', kind: 'question', target: { type: 'stop', key: 'stop:run', id: 'run', number: 1, label: 'The app, before and now', shows: 'the run "main"', context: 'intent "The app waits two seconds"' }, text: 'Why exit 1?' });
  applyReviewOp(review, { type: 'send' });
  const text = formatFeedback(review, { comments: review.comments, finished: false }, null, '/s');
  assert.match(text, /\[c1\] capture "The app, before and now" \(goal "The app waits two seconds"\)\n {4}Why exit 1\?/);
});

// ---------- the CLI side: trees, run, attach ----------

function makeRepo({ binary = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-evidence-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\ntwo\nthree\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('switch', '-q', '-c', 'feature');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n2\nthree\n');
  git('commit', '-q', '-am', 'change two');
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'new.txt'), 'untracked\n'); // uncommitted work is part of the review
  if (binary) fs.writeFileSync(path.join(dir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 0, 0xff]));
  return dir;
}

const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');

test('trees: before is the base commit, after is exactly the reviewed state; nothing in the repository changes', () => {
  const repo = makeRepo();
  try {
    const { paths: p } = createSession({ repo, base: 'main' });
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' });
    const trees = ensureTrees(p.dir);
    assert.equal(trees.built, true);
    assert.equal(read(trees.before, 'a.txt'), 'one\ntwo\nthree\n');
    assert.equal(fs.existsSync(path.join(trees.before, 'sub', 'new.txt')), false);
    assert.equal(read(trees.after, 'a.txt'), 'one\n2\nthree\n');
    assert.equal(read(trees.after, 'sub', 'new.txt'), 'untracked\n');
    // The session lives inside the repository here: applying the patch must not touch it.
    assert.equal(read(repo, 'a.txt'), 'one\n2\nthree\n');
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }), status);
    // Idempotent: a second call reuses the trees, --fresh rebuilds them.
    fs.writeFileSync(path.join(trees.after, 'scratch'), 'left by a run');
    assert.equal(ensureTrees(p.dir).built, false);
    assert.ok(fs.existsSync(path.join(trees.after, 'scratch')));
    assert.equal(ensureTrees(p.dir, { fresh: true }).built, true);
    assert.ok(!fs.existsSync(path.join(trees.after, 'scratch')));
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('trees: a patch that cannot be applied fails with what to do', () => {
  const repo = makeRepo({ binary: true });
  try {
    const { paths: p } = createSession({ repo, base: 'main' });
    assert.throws(() => ensureTrees(p.dir), /binary files \(logo\.png\) and diff\.patch does not carry their content.*patchtour attach/s);
    assert.ok(!fs.existsSync(path.join(p.dir, 'trees')));

    const other = makeRepo();
    const { paths: q } = createSession({ repo: other, base: 'main' });
    fs.writeFileSync(q.patch, fs.readFileSync(q.patch, 'utf8').replace('-two', '-TWO'));
    assert.throws(() => ensureTrees(q.dir), /diff\.patch does not apply to [0-9a-f]+: .*capture the change again with `patchtour new`/s);
    const skeleton = JSON.parse(fs.readFileSync(q.skeleton, 'utf8'));
    writeJson(q.skeleton, { ...skeleton, root: path.join(other, 'gone') });
    assert.throws(() => ensureTrees(q.dir, { fresh: true }), /the repository named in skeleton\.json .* does not exist/);
    fs.rmSync(other, { recursive: true, force: true });
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('run: the same command on both sides, one stream, exit codes, durations, tree paths hidden', async () => {
  const repo = makeRepo();
  try {
    const { paths: p } = createSession({ repo, base: 'main' });
    const { capture } = await captureRun(p.dir, 'show', { argv: ['cat a.txt; echo "in $(pwd)"; printf "\\033[31mred\\033[0m\\n" >&2; test -f sub/new.txt'] });
    assert.equal(capture.command, 'cat a.txt; echo "in $(pwd)"; printf "\\033[31mred\\033[0m\\n" >&2; test -f sub/new.txt');
    assert.equal(capture.before.output, 'one\ntwo\nthree\nin <tree>\nred');
    assert.equal(capture.after.output, 'one\n2\nthree\nin <tree>\nred');
    assert.equal(capture.before.exit, 1); // the file is new: a failure is evidence too
    assert.equal(capture.after.exit, 0);
    assert.ok(capture.before.ms >= 0 && capture.after.ms >= 0);
    assert.deepEqual(readMedia(p.dir).media.show.after.output, capture.after.output);

    // Arguments run without a shell; --cwd, --env and --only.
    const sub = await captureRun(p.dir, 'sub', { argv: ['sh', '-c', 'echo "$GREETING from $PATCHTOUR_SIDE"; ls'], cwd: 'sub', env: { GREETING: 'hi' }, only: 'after' });
    assert.equal(sub.capture.before, null);
    assert.equal(sub.capture.after.output, 'hi from after\nnew.txt');
    assert.equal(sub.capture.command, "sh -c 'echo \"$GREETING from $PATCHTOUR_SIDE\"; ls'");
    const missing = await captureRun(p.dir, 'sub2', { argv: ['ls'], cwd: 'sub' });
    assert.equal(missing.capture.before.missing, true);
    assert.match(missing.capture.before.output, /the directory sub does not exist on this side/);

    // A command that does not finish is stopped, and that is recorded.
    const slow = await captureRun(p.dir, 'slow', { argv: ['echo start; sleep 5; echo never'], timeout: 0.5, only: 'before' });
    assert.equal(slow.capture.before.timedOut, true);
    assert.equal(slow.capture.before.output, 'start');

    await assert.rejects(captureRun(p.dir, 'bad id', { argv: ['true'] }), /may only contain/);
    await assert.rejects(captureRun(p.dir, 'x', { argv: ['true'], cwd: '../..' }), /inside the trees/);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('run output: carriage returns, control codes and long output are cleaned', () => {
  assert.equal(cleanOutput('10%\r50%\r100%\ndone\r\n\n').output, '100%\ndone');
  assert.equal(cleanOutput('/x/before/a and /x/after/b', [['/x/before', '<tree>'], ['/x/after', '<tree>']]).output, '<tree>/a and <tree>/b');
  const long = cleanOutput(Array.from({ length: 500 }, (_, i) => `line ${i + 1}`).join('\n'));
  assert.equal(long.lines, 500);
  assert.equal(long.cut, 300);
  const lines = long.output.split('\n');
  assert.equal(lines.length, 201);
  assert.equal(lines[139], 'line 140');
  assert.equal(lines[140], '[patchtour: 300 lines cut]');
  assert.equal(lines[200], 'line 500');
});

// Smallest headers the size reader understands.
const png = (w, h) => {
  const b = Buffer.alloc(33);
  b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
};
const jpeg = (w, h) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const webp = (w, h) => {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0, 'latin1'); b.write('WEBP', 8, 'latin1'); b.write('VP8X', 12, 'latin1');
  b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3);
  return b;
};

test('imageInfo reads the pixel size of png, jpeg and webp, and nothing else', () => {
  assert.deepEqual(imageInfo(png(1280, 800)), { type: 'png', width: 1280, height: 800 });
  assert.deepEqual(imageInfo(jpeg(390, 844)), { type: 'jpeg', width: 390, height: 844 });
  assert.deepEqual(imageInfo(webp(1440, 900)), { type: 'webp', width: 1440, height: 900 });
  assert.equal(imageInfo(Buffer.from('GIF89a......................')), null);
});

test('attach: screenshots are copied with their size, one side may be missing, widths form a group', async () => {
  const repo = makeRepo();
  try {
    const { paths: p } = createSession({ repo, base: 'main' });
    const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-shots-'));
    const file = (name, buf) => { fs.writeFileSync(path.join(shots, name), buf); return path.join(shots, name); };
    const desk = attachShots(p.dir, 'list@desktop', { before: file('b.png', png(1280, 800)), after: file('a.png', png(1280, 900)), label: 'Desktop' });
    assert.deepEqual([desk.shot.group, desk.shot.variant, desk.shot.before.width, desk.shot.after.height], ['list', 'desktop', 1280, 900]);
    attachShots(p.dir, 'list@phone', { after: file('p.jpg', jpeg(390, 844)) });
    assert.ok(fs.existsSync(path.join(p.media, 'list@phone.after.jpg')));
    // Attaching again replaces both sides.
    attachShots(p.dir, 'list@desktop', { after: file('a2.webp', webp(1280, 800)) });
    assert.deepEqual(fs.readdirSync(p.media).filter((n) => n.startsWith('list@desktop.')).sort(), ['list@desktop.after.webp', 'list@desktop.json']);

    assert.throws(() => attachShots(p.dir, 'x', {}), /give --before <image>, --after <image> or both/);
    assert.throws(() => attachShots(p.dir, 'a@b@c', { after: file('c.png', png(1, 1)) }), /may only contain/);
    assert.throws(() => attachShots(p.dir, 'y', { after: file('n.gif', Buffer.from('GIF89a')) }), /is not a png, jpeg or webp image/);
    await captureRun(p.dir, 'run', { argv: ['true'] });
    assert.throws(() => attachShots(p.dir, 'run', { after: file('d.png', png(1, 1)) }), /already a captured run/);

    // The tour shows them: served from /media/, exported inline.
    writeJson(p.map, {
      title: 'Two', why: 'A test change.',
      intents: [{ id: 'digits', title: 'Digits replace words', before: 'The word two', after: 'The digit 2',
        behaviour: [{ when: 'Always', before: 'two', after: '2', tested: 'no' }],
        changes: [{ id: 'p', title: 'Line two', note: 'Two becomes 2.', refs: ['a.txt', 'sub/new.txt'] }] }],
      system: { name: 'Notes', containers: [{ id: 'files', name: 'Files', components: [{ id: 'text', name: 'Text', status: 'changed', files: ['**'] }] }] },
      tour: [
        { id: 'list', title: 'The list', say: 'Look at the rows.', shots: 'list', intent: 'digits' },
        { id: 'run', title: 'The run', say: 'Nothing printed.', run: 'run' },
        { id: 'end', title: 'The end', say: 'That was it.', run: 'run' },
      ],
    });
    const session = loadSession(p.dir);
    const check = analyze(session.map, session.files, { media: session.media });
    assert.deepEqual(check.errors, []);
    assert.deepEqual(check.warnings, []);
    const served = buildView(session, 'serve');
    assert.deepEqual(served.tour[0].exhibit.items, ['list@desktop', 'list@phone']);
    assert.match(served.media['list@phone'].after.src, /^media\/list%40phone\.after\.jpg\?v=[a-f0-9]{64}$/);
    const exported = buildView(session, 'static');
    assert.match(exported.media['list@phone'].after.src, /^data:image\/jpeg;base64,/);

    const { info, shutdown } = await startServer(p.dir);
    try {
      const res = await fetch(new URL(served.media['list@phone'].after.src, info.url));
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'image/jpeg');
      assert.equal(Buffer.from(await res.arrayBuffer()).length, jpeg(390, 844).length);
      assert.equal((await fetch(new URL('/media/..%2Fmap.json', info.url))).status, 404);
      assert.equal((await fetch(new URL('/media/list@phone.json', info.url))).status, 404);
      fs.unlinkSync(path.join(p.media, 'list@phone.after.jpg'));
      fs.symlinkSync(path.join(shots, 'p.jpg'), path.join(p.media, 'list@phone.after.jpg'));
      assert.equal((await fetch(new URL(served.media['list@phone'].after.src, info.url))).status, 404);
      const copied = buildView(loadSession(p.dir), 'static');
      assert.equal(copied.media['list@phone'], undefined);
      assert.ok(copied.media['list@desktop'].after.src.startsWith('data:image/'));
      assert.ok(copied.problems.errors.some(e => e.where === 'media/list@phone.json'));
    } finally {
      shutdown();
    }
    // A missing image is an error for check.
    fs.rmSync(path.join(p.media, 'list@phone.after.jpg'));
    const broken = loadSession(p.dir);
    assert.match(analyze(broken.map, broken.files, { media: broken.media, mediaProblems: broken.mediaProblems }).errors.map((e) => e.message).join('\n'), /the after image list@phone\.after\.jpg is missing/);
    fs.rmSync(shots, { recursive: true, force: true });
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('the CLI: trees, run (with --env, --cwd, --only and --), attach and check', () => {
  const repo = makeRepo();
  const bin = fileURLToPath(new URL('../bin/patchtour.js', import.meta.url));
  const cli = (...args) => execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const { paths: p } = createSession({ repo, base: 'main' });
    const trees = JSON.parse(cli('trees', p.dir));
    assert.equal(read(trees.after, 'a.txt'), 'one\n2\nthree\n');
    assert.deepEqual(JSON.parse(cli('trees', p.dir)), trees);
    const run = JSON.parse(cli('run', p.dir, 'greet', '--env', 'WHO=you', '--cwd', 'sub', '--only', 'after', '--timeout', '5', '--', 'sh', '-c', 'echo hello $WHO --not-a-flag'));
    assert.deepEqual([run.before, run.after.exit, run.after.lines], [null, 0, 1]);
    assert.equal(readMedia(p.dir).media.greet.after.output, 'hello you --not-a-flag');
    assert.deepEqual(readMedia(p.dir).media.greet.env, { WHO: 'you' });
    const shot = path.join(p.dir, 'shot.png');
    fs.writeFileSync(shot, png(390, 844));
    assert.equal(JSON.parse(cli('attach', p.dir, 'home@phone', '--after', shot, '--label', 'Phone')).after, '390x844 png');
    assert.throws(() => cli('run', p.dir, 'nothing'), /give the command after --/);
    writeJson(p.map, {
      title: 'Two', why: 'A test change.',
      intents: [{ id: 'digits', title: 'Digits replace words', before: 'The word two', after: 'The digit 2',
        behaviour: [{ when: 'Always', before: 'two', after: '2', tested: 'no' }],
        changes: [{ id: 'p', title: 'Line two', note: 'Two becomes 2.', refs: ['a.txt', 'sub/new.txt'] }] }],
      system: { name: 'Notes', containers: [{ id: 'files', name: 'Files', components: [{ id: 'text', name: 'Text', status: 'changed', files: ['**'] }] }] },
      tour: [{ id: 'greet', title: 'Greeting', say: 'It greets.', run: 'greet' }, { id: 'home', title: 'Home', say: 'New.', shots: 'nope' }],
    });
    const failed = (() => { try { cli('check', p.dir); return null; } catch (err) { return err.stdout; } })();
    assert.match(failed, /error {4}tour\[1\]\.shots: "nope" is not a captured screenshot/);
    assert.match(failed, /warning  tour: has 2 stops/);
    assert.match(failed, /warning  tour: the capture "home@phone" is not shown by any stop/);
    assert.match(failed, /FAILED: 1 intents, 1 changes, 1 components, 0 findings, 1 tour stops; 1 error\(s\), 2 warning\(s\)/);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});
