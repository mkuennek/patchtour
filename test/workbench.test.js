import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildAtlas, intentFiles } from '../src/model.js';
import { liveReviewQueue, reviewSections } from '../src/shared.js';

const { filesInStep } = new Function(`${readFileSync(new URL('../app/presentation.js', import.meta.url), 'utf8')}\nreturn { filesInStep };`)();

const change = (key, mechanical = false) => ({ key, mechanical });
const group = (intent, ranges, ...changes) => ({ intent, ranges, side: 'new', changes });

test('atlas distinguishes owned ranges, shared dependency, mechanical files, and the revert partition', () => {
  const intents = [
    { id: 'one', changes: [change('one/core'), change('one/move', true), change('one/tests')], findings: ['issue'] },
    { id: 'two', changes: [change('two/entry')], findings: [] },
    { id: 'hk', housekeeping: true, changes: [change('hk/update', true)], findings: [] },
  ];
  const atlas = buildAtlas(intents, [
    { file: 0, neededBy: ['two'], intents: [group('one', [[1, 3], [12, 12]], 'one/core', 'one/move')] },
    { file: 1, neededBy: [], intents: [group('one', [[21, 25]], 'one/core'), group('two', [[8, 9]], 'two/entry')] },
    { file: 2, neededBy: [], intents: [group('one', [[1, 3]], 'one/move'), group('hk', [[12, 20]], 'hk/update')] },
    { file: 3, neededBy: [], intents: [group('one', [[3, 5]], 'one/tests')] },
    { file: 4, neededBy: [], intents: [group('one', [[1, 1]], 'one/move')] },
  ], [{ id: 'issue', intent: 'one', severity: 'high', row: { file: 0 } }]);
  const [one, two, hk] = atlas.goals;
  assert.deepEqual(one.rows[0], { file: 0, intent: 'one', ranges: [[1, 3], [12, 12]], side: 'new', needs: false, shared: 1,
    changes: ['one/core', 'one/move'], pieces: ['one/core'], mechanical: false, findings: ['issue'] });
  assert.deepEqual(two.rows[0], { file: 0, intent: 'two', ranges: [], side: null, needs: true, shared: 1,
    changes: [], pieces: [], mechanical: false, findings: [] });
  assert.deepEqual(two.rows[1].ranges, [[8, 9]]);
  assert.deepEqual(one.mechanical, [2, 4]);
  assert.equal(one.rowCount, 4, 'two mechanical files use one row');
  assert.deepEqual(atlas.files.map((f) => f.mechanical), [false, false, true, false, true]);
  assert.deepEqual(atlas.goals.map((g) => [g.fileCount, g.exclusive, g.shared]), [[5, 2, 3], [1, 0, 1], [1, 0, 1]]);
  assert.deepEqual(one.high, ['issue']);
  assert.ok(hk.housekeeping);
});

test('In this step uses the active pieces’ ranges rather than whole goal files or ranges', () => {
  const file = (path, status, rows) => ({ path, status, hunks: [{ rows }] });
  const files = [file('src/shared.js', 'changed', [['add', null, 2], ['add', null, 30], ['add', null, 31]]),
    file('tests/shared.js', 'changed', [['add', null, 6]]), file('old.js', 'deleted', [['del', 9, null]])];
  const change = (key, file, from, to) => ({ key, files: [file], excerpts: [{ file, hunk: 0, from, to }] });
  const changes = [change('one/start', 0, 0, 0), change('one/end', 0, 1, 2), change('one/tests', 1, 0, 0), change('two/remove', 2, 0, 0)];
  const ranges = Object.fromEntries(changes.map((c) => [c.key, intentFiles([c], files)]));
  const compact = (step, anchor) => filesInStep(step, ranges, anchor).map(({ path, side, ranges, changes }) => [path, side, ranges, changes]);
  assert.deepEqual(compact({ opens: ['one/start'] }), [['src/shared.js', 'new', [[2, 2]], ['one/start']]]);
  assert.deepEqual(compact({ changes: ['one/start', 'one/end', 'one/start'], groups: [{ changes: ['two/remove'] }] }), [
    ['old.js', 'old', [[9, 9]], ['two/remove']], ['src/shared.js', 'new', [[2, 2], [30, 31]], ['one/start', 'one/end']],
  ]);
  assert.deepEqual(compact({ opens: [] }, { file: 1, line: 6, path: 'tests/shared.js', side: 'new' }), [['tests/shared.js', 'new', [[6, 6]], []]]);
  assert.deepEqual(compact(null), []);
});

test('an uncited capture keeps its behaviour step even when its claim is on a finding step', () => {
  const row = { intent: 'one', row: 0 };
  const finding = { kind: 'finding', finding: 'a', rows: [row], opens: [] };
  const behaviour = { kind: 'behaviour', unpinned: [row], tested: [], captures: ['unlinked'] };
  assert.deepEqual(liveReviewQueue([finding, behaviour]), [finding, { ...behaviour, unpinned: [] }]);
  assert.deepEqual(liveReviewQueue([finding, { ...behaviour, captures: [] }]), [finding]);
});

test('Plain lists only essential steps, Code adds optional steps, and dismissal changes both lists', () => {
  const row = { intent: 'one', row: 0 };
  const finding = { id: 'finding-a', kind: 'finding', finding: 'a', rows: [row], opens: ['one/core'] };
  const goal = { id: 'behaviour-one', kind: 'behaviour', unpinned: [row], tested: [] };
  const housekeeping = { ...goal, id: 'behaviour-tidy', housekeeping: true, unpinned: [], captures: ['tidy'] };
  const code = { id: 'code-one', kind: 'code', changes: ['one/core', 'one/extra'] };
  const plan = [finding, goal, housekeeping, code];
  assert.deepEqual(reviewSections(plan, {}, 'plain'), { essential: [finding], optional: [] });
  assert.deepEqual(reviewSections(plan, {}, 'code'), { essential: [finding], optional: [housekeeping, { ...code, changes: ['one/extra'] }] });
  assert.deepEqual(reviewSections(plan, { a: true }, 'plain'), { essential: [goal], optional: [] });
  assert.deepEqual(reviewSections(plan, { a: true }, 'code'), { essential: [goal], optional: [housekeeping, code] });
});
