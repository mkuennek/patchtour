import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { computeDelta, decisionClaims, diffTexts, reconcileMap, reconcileReviewForRound, snapshotRound } from '../src/delta.js';
import { createSession, loadSession, updateSession, writeJson } from '../src/session.js';
import { finishDigest, formatFeedback, outlineOf, structureClaim } from '../src/shared.js';
import { startServer } from '../src/server.js';
import { analyze, buildView } from '../src/model.js';
import { parseDiff } from '../src/diff.js';

const goals = [
  ['retry', 'Retry failed payments', 'retry.txt', 'The customer had to start again.', 'A failed payment can be retried once.'],
  ['receipt', 'Email a receipt', 'receipt.txt', 'Customers had to save the confirmation page.', 'Customers receive a receipt by email.'],
];
const intents = goals.map(([id, title, file, before, after]) => ({ id, title, before, after,
  behaviour: [{ when: title, before, after, tested: 'no' }],
  changes: [{ id: 'rule', title, note: after, refs: [file] }] }));
const map = { title: 'Payment retries and email receipts', why: 'Customers can recover a failed payment and keep a copy of their receipt.',
  intents, findings: [{ id: 'double', severity: 'high', intent: 'retry', title: 'A retry can charge the card twice', detail: 'The retry repeats the original charge.' }],
  system: { name: 'Checkout', containers: [{ id: 'service', name: 'Payments', components: [{ id: 'rules', name: 'Payment rules', status: 'changed', files: ['*.txt'] }] }] } };
function parsed(name, value, start = 1) {
  return parseDiff(`diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -${start} +${start} @@\n-old\n+${value}\n`)[0];
}
const skeleton = { createdAt: '2026-01-01T00:00:00.000Z', baseSha: 'abc', headSha: 'def', includesWorktree: true };
const files = [parsed('retry.txt', 'yes'), parsed('receipt.txt', 'yes'), parsed('old.txt', 'yes')];
const prev = snapshotRound(1, { skeleton, files, map });

test('round snapshot hashes hunk content independently of line positions', () => {
  const shifted = snapshotRound(2, { skeleton, files: [parsed('retry.txt', 'yes', 28)], map });
  assert.equal(prev.files[0].patchHash, shifted.files[0].patchHash);
  assert.match(prev.files[0].patchHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(prev.intents[1].files, ['receipt.txt']);
  assert.equal(prev.round, 1);
  assert.equal(prev.capturedAt, skeleton.createdAt);
  for (const k of ['baseSha', 'headSha', 'includesWorktree']) assert.equal(prev[k], skeleton[k]);
});

function deltaFixture() {
  const carry = { ...map.findings[0], id: 'carry' };
  const before = { ...prev, findings: [...prev.findings, { ...prev.findings[0], id: 'carry' }] };
  return computeDelta(before, [parsed('retry.txt', 'once'), files[1], parsed('new.txt', 'new')],
    { ...map, intents: [...intents, { ...intents[0], id: 'newgoal' }], findings: [carry, { ...carry, id: 'new' }] });
}

test('delta classifies each file, goal and problem', () => {
  assert.equal(computeDelta(null), null);
  const d = deltaFixture();
  assert.deepEqual(d.files, { added: ['new.txt'], changed: ['retry.txt'], removed: ['old.txt'], unchanged: ['receipt.txt'] });
  assert.deepEqual(d.removedFiles, ['old.txt']);
  assert.deepEqual(d.revertedFiles, [{ path: 'old.txt', prevAdditions: 1, prevDeletions: 1 }]);
  assert.deepEqual(d.goals, { added: ['newgoal'], updated: ['retry'], unchanged: ['receipt'] });
  assert.deepEqual(d.findings.added, ['new']);
  assert.deepEqual(d.findings.carried, ['carry']);
  assert.deepEqual(d.findings.resolved, [{ id: 'double', intent: 'retry', severity: 'high', title: map.findings[0].title }]);
});

test('reconciliation keeps feedback and clears only affected decisions and visits', () => {
  const review = { understood: { a: true, b: true }, visited: { a: true, b: true, c: true }, finishedAt: 'done', finishDeliveredAt: 'done',
    comments: [{ replies: ['reply'] }], delivered: { finished: true, c1: true }, dismissed: { carry: true } };
  const plan = [{ id: 'a', intent: 'retry' }, { id: 'b', intent: 'receipt' }, { id: 'c', kind: 'finding', finding: 'new' }];
  const next = reconcileReviewForRound(review, deltaFixture(), plan, 2);
  assert.deepEqual(next.understood, { b: true });
  assert.deepEqual(next.visited, { b: true });
  assert.deepEqual(next.recheck, { a: 2 });
  assert.equal(next.finishedAt, null);
  assert.equal(next.finishDeliveredAt, null);
  assert.deepEqual(next.delivered, { finished: false, c1: true });
  assert.deepEqual(next.comments, review.comments);
  assert.deepEqual(next.dismissed, review.dismissed);
  assert.equal(review.understood.a, true);
});

function roundRepo(root, initialText = {}) {
  const repo = path.join(root, 'checkout');
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=Reviewer', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'base', '--allow-empty');
  for (const [, , file, , after] of goals) fs.writeFileSync(path.join(repo, file), (initialText[file] ?? after) + '\n');
  const { paths } = createSession({ repo, base: 'main', dir: path.join(repo, 'review') });
  writeJson(paths.map, map);
  return { repo, paths };
}

test('line targets follow their path and become detached on ambiguous content', t => {
  const { paths, repo } = fixture(t);
  const target = { type: 'line', path: 'retry.txt', key: 'line:1:0:0', side: 'new', line: 1, snippet: goals[0][4] };
  writeJson(paths.review, { comments: [{ id: 'c1', target }] });
  fs.writeFileSync(path.join(repo, 'first.txt'), 'first\n');
  updateSession(paths.dir);
  const read = () => JSON.parse(fs.readFileSync(paths.review)).comments[0].target;
  assert.equal(read().key, 'line:2:0:0');
  fs.appendFileSync(path.join(repo, 'retry.txt'), target.snippet + '\n');
  updateSession(paths.dir);
  assert.equal(read().detached, true);
  assert.equal(read().round, 1);
  assert.equal(read().snippet, target.snippet);
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-integrity-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return roundRepo(root);
}

test('updating a session preserves unreadable reviewer feedback', t => {
  const { paths } = fixture(t);
  const skeleton = fs.readFileSync(paths.skeleton);
  for (const damaged of ['{"comments":[', 'null', '{"comments":{}}']) {
    fs.writeFileSync(paths.review, damaged);
    assert.throws(() => updateSession(paths.dir), /Cannot read reviewer feedback.*review\.json/);
    assert.equal(fs.readFileSync(paths.review, 'utf8'), damaged);
    assert.deepEqual(fs.readFileSync(paths.skeleton), skeleton);
  }
});

test('stale decisions and finish are refused but comments survive', async t => {
  const { paths } = fixture(t);
  const server = await startServer(paths.dir);
  try {
    updateSession(paths.dir);
    for (const [operation, status] of [[{ type: 'understood', key: 'behaviour-retry', value: true }, 409],
      [{ type: 'review.visit', id: 'behaviour-retry' }, 409], [{ type: 'send', finish: true }, 409], [{ type: 'comment.add', text: 'keep me' }, 200]]) {
      const res = await fetch(new URL('api/op', server.info.url), {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...operation, round: 1 }),
      });
      assert.equal(res.status, status);
    }
    const { review } = await (await fetch(new URL('api/data', server.info.url))).json();
    assert.equal(review.visited['behaviour-retry'], undefined);
    assert.equal(review.comments.at(-1).text, 'keep me');
  } finally { await server.shutdown(); }
});

test('server rejects approval outside the current scope', async t => {
  const { paths } = fixture(t);
  const changed = structuredClone(map);
  changed.intents[0].behaviour[0].finding = 'double';
  Object.assign(changed.findings[0], { file: 'retry.txt', line: 1 });
  writeJson(paths.map, changed);
  const server = await startServer(paths.dir);
  t.after(server.shutdown);
  const post = op => fetch(server.info.url + 'api/op', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'understood', value: true, ...op }) });
  for (const op of [{ key: 'code-retry' }, { key: 'housekeeping' },
    { key: 'finding-double' }, { key: 'behaviour-receipt', merged: 'code-retry' }]) {
    assert.equal((await post(op)).status, 409);
  }
  // Goals first: a goal whose only case belongs to its live problem keeps its own step, so it can be checked.
  assert.equal((await post({ key: 'behaviour-retry' })).status, 200);
});

async function proofFixture(t) {
  const { paths } = fixture(t);
  const server = await startServer(paths.dir);
  t.after(server.shutdown);
  const data = async () => (await fetch(server.info.url + 'api/data')).json();
  const post = op => fetch(server.info.url + 'api/op', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) });
  const key = 'behaviour-retry';
  const change = (output, onProblem = true, exit = 0) => {
    const changed = structuredClone(map);
    const row = changed.intents[0].behaviour[0];
    row.seen = 'proof';
    if (onProblem) changed.findings[0].seen = 'proof';
    else row.finding = 'double';
    changed.tour = [{ id: 'proof', title: 'Retry result', say: 'See the result.', intent: 'retry', run: 'retry' }];
    fs.mkdirSync(paths.media, { recursive: true });
    writeJson(path.join(paths.media, 'retry.json'), { kind: 'run', id: 'retry', command: 'retry', after: { exit, output, ms: 1, lines: 1, cut: 0 } });
    writeJson(paths.map, changed);
  };
  return { paths, server, key, data, post, change };
}

for (const offline of [false, true]) test('Finish delivers the confirmed decisions across updates ' + (offline ? 'offline' : 'live'), async t => {
  const { paths, server, key, data, post, change } = await proofFixture(t);
  assert.equal((await post({ type: 'understood', key, value: true })).status, 200);
  await post({ type: 'send', finish: true, decisionDigest: finishDigest((await data()).review) });
  const confirmed = await data();
  const expected = formatFeedback(confirmed.review, { comments: [], finished: true }, outlineOf(confirmed.data), paths.dir);
  assert.match(expected, /checked/i);
  change('different');
  assert.ok((await data()).review.understood[key]);
  updateSession(paths.dir);
  let text;
  if (offline) {
    await server.shutdown();
    text = execFileSync(process.execPath, ['bin/patchtour.js', 'wait', paths.dir], { encoding: 'utf8' });
  } else {
    const reply = await (await fetch(server.info.url + 'api/wait?timeout=1')).json();
    assert.equal(reply.status, 'finished');
    text = reply.text;
  }
  assert.ok(text.startsWith(expected + '\n\n'));
  assert.match(text, /Round 2 has since started/);
});

test('Finish compares the decisions displayed before saving the composer', async t => {
  const { post, key, data } = await proofFixture(t);
  await post({ type: 'understood', key, value: true });
  const shown = (await data()).review;
  await post({ type: 'understood', key, value: false });
  await post({ type: 'comment.add', kind: 'question', text: 'Keep this question' });
  const saved = (await data()).review.comments[0];
  const finish = decisionDigest => post({ type: 'send', finish: true, decisionDigest });
  const conflict = await finish(finishDigest({ ...shown, comments: [saved] }));
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, 'The decisions changed. Please confirm them again.');
  const refreshed = (await data()).review;
  assert.equal(refreshed.finishedAt, null);
  assert.deepEqual(refreshed.comments, [saved]);
  await post({ type: 'review.visit', id: key });
  assert.equal((await finish(finishDigest(refreshed))).status, 200);
});

test('finished decision changes from stale tabs are refused', async t => {
  const { post, key, data } = await proofFixture(t);
  await post({ type: 'send', finish: true, decisionDigest: finishDigest((await data()).review) });
  for (const value of [false, true]) for (const op of [{ type: 'understood', key }, { type: 'dismiss', id: 'double' }]) {
    const reply = await post({ ...op, value });
    assert.equal(reply.status, 409);
    assert.equal((await reply.json()).error, 'This review has finished.');
  }
});

test('first proof gives an already checked case a reason', async t => {
  const { post, key, change, data } = await proofFixture(t);
  await post({ type: 'understood', key, value: true });
  change('ok');
  const { review } = await data();
  assert.equal(review.understood[key], undefined);
  assert.equal(review.scopeReason[key], 'added');
});

for (const onProblem of [true, false]) test('dismissal follows proof cited by its ' + (onProblem ? 'problem' : 'case'), async t => {
  const { post, change, data } = await proofFixture(t);
  change('ok', onProblem);
  await post({ type: 'dismiss', id: 'double', value: true });
  change('ok', onProblem);
  assert.ok((await data()).review.dismissed.double);
  change('different', onProblem, 1);
  const { review } = await data();
  assert.equal(review.dismissed.double, undefined);
  assert.equal(review.scopeReason['finding-double'], 'proof');
});

test('checks and dismissals compare only the outcome on each side', async t => {
  const { paths, post, key, data, change } = await proofFixture(t);
  change('original');
  const file = path.join(paths.media, 'retry.json');
  const run = JSON.parse(fs.readFileSync(file));
  run.before = { ...run.after };
  writeJson(file, run);
  await post({ type: 'dismiss', id: 'double', value: true });
  await post({ type: 'understood', key, value: true });
  for (const output of ['entirely different', '✓ good.test.mjs (1 test) 52ms', '✓ good.test.mjs (1 test) 53ms',
    '﹣ courier unavailable (0.29ms) # offline', '﹣ courier unavailable (0.31ms) # offline',
    'TAP version 14\nok 1 - dispatch # time=1.498ms', 'TAP version 14\nok 1 - dispatch # time=2.01ms']) {
    writeJson(file, { ...run, after: { ...run.after, output } });
    const { review } = await data();
    assert.ok(review.understood[key] && review.dismissed.double);
  }
  for (const result of [{ exit: 1 }, { signal: 'SIGTERM' }, { timedOut: true }, { missing: true }, null]) {
    writeJson(file, { ...run, after: result && { ...run.after, ...result } });
    const { review } = await data();
    assert.ok(!review.understood[key] && !review.dismissed.double);
    assert.equal(review.scopeReason[key], 'proof');
    assert.equal(review.scopeReason['finding-double'], 'proof');
    writeJson(file, run);
    const restored = (await data()).review;
    assert.ok(restored.understood[key] && restored.dismissed.double);
  }
});

test('changed screenshot pixels reopen the check and dismissal that cite them', async t => {
  const { paths, key, change } = await proofFixture(t);
  change('ok');
  const session = loadSession(paths.dir);
  const stop = session.map.tour[0];
  delete stop.run;
  stop.shots = 'retry';
  const shot = { kind: 'shots', id: 'retry', after: { width: 1, height: 1, file: 'sample.png', pixelHash: 'red' } };
  const analysis = () => analyze(session.map, session.files, { media: { retry: shot } });
  const review = { understood: {}, dismissed: { double: true } };
  const claims = decisionClaims(analysis(), session.files, review.dismissed);
  review.understood[key] = true;
  review.claims = { understood: { [key]: claims.understood[key] }, dismissed: { double: claims.dismissed.double } };
  shot.after.pixelHash = 'green';
  reconcileMap(review, analysis(), session.files, 1);
  assert.deepEqual(review.understood, {});
  assert.deepEqual(review.dismissed, {});
  assert.equal(review.scopeReason[key], 'proof');
  assert.equal(review.scopeReason['finding-double'], 'proof');
});

test('a saved previous proof digest migrates only when the original capture matches', () => {
  const files = parseDiff('diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n');
  const goal = { id: 'goal', title: 'Sample', before: 'Old', after: 'New', behaviour: [{ when: 'Run', before: 'Old', after: 'New', tested: 'no', seen: 'result' }],
    changes: [{ id: 'one', title: 'Change', note: 'New', refs: ['a'] }] };
  const map = { title: 'Sample', intents: [goal], tour: [{ id: 'result', title: 'Result', say: 'It passed.', run: 'run', intent: 'goal' }] };
  const key = 'behaviour-goal';
  // Recorded by review-loop before proof used pixel and reporter projections.
  const hash = '400108cd895b9e72a37b1ed07f30c69fe579fbbbb7904b3660dea2ba933c9eb8:cc812046fd6ff27d885dcd3c999464b6e2c102a669be19190a9c38f626c07a88';
  for (const output of ['ok', 'changed']) {
    const media = { run: { kind: 'run', id: 'run', command: 'npm test', after: { exit: 0, ms: 12, lines: 1, cut: 0, output } } };
    const review = { understood: { [key]: true }, dismissed: {}, claims: { understood: { [key]: hash } } };
    reconcileMap(review, analyze(map, files, { media }), files, 1);
    assert.equal(!!review.understood[key], output === 'ok');
    if (output === 'ok') assert.match(review.claims.understood[key], /:v4-/);
    else assert.equal(review.scopeReason[key], 'unverified');
  }
});

test('stored a83e874 and b622155 decisions migrate when their proof can be verified', async t => {
  const { paths, key, change } = await proofFixture(t);
  // These two servers recorded the same raw transcript with different version tags.
  for (const version of ['v2', 'v3']) for (const output of ['East: 1', 'unknown']) {
    change(output);
    const proof = ':' + version + '-f51fd5860eb1d759d7760548f7f518c443144cb977cf61b12bb0f7704426bdb6';
    const review = { understood: { [key]: true }, dismissed: { double: true }, claims: {
      understood: { [key]: '2e4932638577b6b5c1f8572f484c31591339a6a378925bb9275905dcf471fe54' + proof },
      dismissed: { double: '3faa19c8336351b99179642559598ce748c9dff4f9fe3a5e1612e93f31344859' + proof },
    } };
    const session = loadSession(paths.dir);
    const analysis = analyze(session.map, session.files, session);
    reconcileMap(review, analysis, session.files, 1);
    assert.equal(!!review.understood[key], output === 'East: 1');
    assert.equal(!!review.dismissed.double, output === 'East: 1');
    if (output === 'East: 1') {
      assert.match(review.claims.understood[key], /:v4-/);
      assert.match(review.claims.dismissed.double, /:v4-/);
    } else {
      assert.equal(review.scopeReason[key], 'unverified');
      assert.equal(review.scopeReason['finding-double'], 'unverified');
    }
    assert.equal(reconcileMap(review, analysis, session.files, 1).changed, false);
  }
});

test('replacing a cited run reopens its case and rejects the old tab', async t => {
  const { paths } = fixture(t);
  const changed = structuredClone(map);
  changed.intents[0].behaviour[0].seen = 'proof';
  changed.tour = [{ id: 'proof', title: 'Retry result', say: 'See the result.', intent: 'retry', run: 'retry' }];
  writeJson(paths.map, changed);
  fs.mkdirSync(paths.media, { recursive: true });
  const run = { kind: 'run', id: 'retry', command: 'npm test', after: { exit: 0, output: '✔ retry (0.15ms)\n✔ receipt (1ms)\nℹ tests 2\nℹ duration_ms 33.1', ms: 10, lines: 2, cut: 0 } };
  const save = () => writeJson(path.join(paths.media, 'retry.json'), run);
  save();
  const server = await startServer(paths.dir);
  t.after(server.shutdown);
  const data = async () => (await fetch(server.info.url + 'api/data')).json();
  const key = 'behaviour-retry', decisionToken = (await data()).data.meta.decisionToken;
  const check = () => fetch(server.info.url + 'api/op', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'understood', key, value: true, decisionToken }) });
  assert.equal((await check()).status, 200);
  run.after.ms++;
  run.after.output = '✔ receipt (0.5ms)\n✔ retry (0.12ms)\nℹ tests 2\nℹ duration_ms 31.0';
  run.capturedAt = new Date().toISOString();
  save();
  assert.equal((await data()).data.meta.decisionToken, decisionToken);
  assert.ok((await data()).review.understood[key]);
  const original = { ...run.after };
  run.after.exit = 1;
  save();
  assert.equal((await check()).status, 409);
  assert.equal((await data()).review.scopeReason[key], 'proof');
  run.after = original;
  save();
  assert.ok((await data()).review.understood[key]);
});

test('slow discovery preserves the serving record', async t => {
  const { paths } = fixture(t);
  let responsive = false;
  const { createdAt } = JSON.parse(fs.readFileSync(paths.skeleton));
  const slow = http.createServer((req, res) => {
    if (responsive) res.end(JSON.stringify({ reviewId: JSON.stringify([paths.dir, createdAt]), generation: 'first', rev: 1, mapRev: 'current', listening: false }));
  });
  await new Promise(resolve => slow.listen(0, '127.0.0.1', resolve));
  t.after(() => { slow.closeAllConnections(); slow.close(); });
  writeJson(paths.server, { port: slow.address().port });
  const { readServerInfo } = await import('../src/session.js');
  await assert.rejects(readServerInfo(paths), /did not answer/);
  assert.ok(fs.existsSync(paths.server));
  responsive = true;
  assert.equal((await readServerInfo(paths)).generation, 'first');
});

test('reset during discovery preserves the sole owner', async t => {
  const { paths } = fixture(t);
  const first = await startServer(paths.dir);
  t.after(first.shutdown);
  first.server.once('connection', socket => socket.destroy());
  const { readServerInfo } = await import('../src/session.js');
  await assert.rejects(readServerInfo(paths), /did not answer/);
  assert.equal((await readServerInfo(paths)).generation, first.info.generation);
  await assert.rejects(startServer(paths.dir), /server/);
});

test('discovery waits for the complete response before discarding the record', async t => {
  const { paths } = fixture(t);
  let status = 200;
  const service = http.createServer((req, res) => {
    res.writeHead(status, { 'content-length': 100 });
    res.write('partial');
    setImmediate(() => res.destroy());
  });
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
  t.after(() => service.close());
  writeJson(paths.server, { port: service.address().port });
  const { readServerInfo } = await import('../src/session.js');
  for (status of [200, 404]) {
    await assert.rejects(readServerInfo(paths), /did not answer/);
    assert.ok(fs.existsSync(paths.server));
  }
});

test('only one server can own a session', async t => {
  const { paths } = fixture(t);
  const first = await startServer(paths.dir);
  t.after(first.shutdown);
  await assert.rejects(async () => {
    const second = await startServer(paths.dir);
    await second.shutdown();
  }, /server/);
});

test('main-format archive compares identical files and recorded claims', () => {
  const legacy = structuredClone(prev);
  delete legacy.identityVersion;
  for (const [i, file] of legacy.files.entries()) {
    delete file.binary;
    delete file.rowHash;
    delete file.metadata;
    delete file.mode;
    const rows = files[i].hunks.map(h => h.rows.map(([op,,,text]) => [op, text]));
    file.patchHash = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  }
  for (const entry of [...legacy.intents, ...legacy.findings]) delete entry.claimHash;
  const d = computeDelta(legacy, files, map);
  assert.deepEqual(d.files.changed, []);
  assert.deepEqual(d.goals.updated, []);
  assert.deepEqual(d.changedFindings, []);
  assert.deepEqual(d.uncomparedGoals, ['retry', 'receipt']);
  assert.deepEqual(d.uncomparedFindings, ['double']);
});

test('recapturing an older text patch with full index lines preserves its status', () => {
  const ids = ['a'.repeat(40), 'b'.repeat(40)];
  const capture = width => ({ ...files[0], metadata: ['index ' + ids.map(id => id.slice(0, width)).join('..') + ' 100644'] });
  const previous = snapshotRound(1, { skeleton, files: [capture(7), files[1]], map });
  const status = () => computeDelta(previous, [capture(40), files[1]], map).fileStatus['retry.txt'];
  assert.equal(status(), 'unchanged');
  // review-loop before identityVersion stored only the combined digest.
  delete previous.identityVersion;
  delete previous.files[0].rowHash;
  delete previous.files[0].metadata;
  assert.equal(status(), 'unchanged');
});

test('a legacy binary without object IDs is counted separately and reopens its goal', () => {
  const binary = { ...files[0], binary: true, hunks: [], additions: 0, deletions: 0 };
  const archive = snapshotRound(1, { skeleton, files: [binary, files[1]], map });
  const old = archive.files[0];
  archive.files[0] = { path: old.path, status: old.status, additions: 0, deletions: 0,
    patchHash: createHash('sha256').update('[]').digest('hex') };
  const delta = computeDelta(archive, [binary, files[1]], map, { understood: { 'behaviour-retry': true } });
  assert.deepEqual(delta.files.changed, []);
  assert.deepEqual(delta.uncomparedFiles, ['retry.txt']);
  assert.deepEqual(delta.goals.updated, []);
  assert.deepEqual(delta.uncomparedGoals, ['retry']);
  assert.deepEqual(delta.recheckSteps, ['behaviour-retry']);
});

test('round update preserves decisions while the map is incomplete', t => {
  const { paths } = fixture(t);
  writeJson(paths.review, { comments: [], understood: { 'behaviour-retry': true }, dismissed: { double: true } });
  writeJson(paths.map, {});
  const saved = fs.readFileSync(paths.review);
  assert.throws(() => updateSession(paths.dir), /complete map/);
  assert.deepEqual(fs.readFileSync(paths.review), saved);
  assert.equal(fs.existsSync(paths.rounds), false);
});

test('matching a main-format verdict requests verification without alleging an edit', async () => {
  const { applyVerdicts, claimHash } = await import('../src/verdicts.js');
  const old = { title: 'Risk', detail: 'Detail', verified: '', severity: 'low', path: null, line: null, seen: null };
  const finding = { ...old, id: 'risk', impact: 'Delay' };
  const record = { hash: claimHash(old), verdict: 'disputed', note: 'Checked', by: 'Reader', at: 'Earlier' };
  const warnings = [];
  const counts = applyVerdicts({ findings: [finding], intents: [] }, { 'finding:risk': record },
    (_, message) => warnings.push(message));
  assert.equal(counts.findings.stale, 0);
  assert.equal(counts.findings.unchecked, 1);
  assert.match(warnings[0], /Check the problem and the case it affects/);
});

test('a foreign HTTP response releases the session record', async t => {
  const { paths } = fixture(t);
  let status, body;
  const service = http.createServer((req, res) => res.writeHead(status).end(body));
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
  t.after(() => service.close());
  const { readServerInfo } = await import('../src/session.js');
  const createdAt = JSON.parse(fs.readFileSync(paths.skeleton)).createdAt;
  const pulse = { reviewId: JSON.stringify([paths.dir, createdAt]), generation: 'departed', rev: 1, mapRev: 'map', listening: false };
  for ([status, body] of [[404, 'other service'], [302, ''], [200, 'other service'], [200, '{}'],
    [200, JSON.stringify({ ...pulse, reviewId: 'invalid' })], [200, JSON.stringify({ ...pulse, rev: -1 })],
    [200, JSON.stringify({ ...pulse, generation: 'other' })]]) {
    writeJson(paths.server, { port: service.address().port, generation: 'departed' });
    assert.equal(await readServerInfo(paths), null);
    assert.equal(fs.existsSync(paths.server), false);
  }
});

test('copied discovery record does not identify this session', async t => {
  const { paths } = fixture(t);
  const server = await startServer(paths.dir);
  try {
    const copy = paths.dir + '-copy';
    fs.cpSync(paths.dir, copy, { recursive: true });
    const { readServerInfo, paths: resolve } = await import('../src/session.js');
    assert.equal(await readServerInfo(resolve(copy)), null);
    assert.equal(fs.existsSync(resolve(copy).server), false);
  } finally { await server.shutdown(); }
});

for (const kind of ['binary tracked', 'binary untracked', 'mode']) test(kind + ' change requires a new file review', async t => {
  const { paths, repo } = fixture(t);
  const file = path.join(repo, 'retry.txt');
  if (kind === 'binary tracked') {
    execFileSync('git', ['add', 'retry.txt'], { cwd: repo });
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@x', 'commit', '-qm', 'tracked'], { cwd: repo });
  }
  fs.writeFileSync(file, kind.startsWith('binary') ? Buffer.from([0, 1]) : 'mode\n');
  updateSession(paths.dir);
  if (kind.startsWith('binary')) {
    const session = loadSession(paths.dir);
    const captured = session.files.find(f => f.path === 'retry.txt');
    assert.ok(captured.metadata.some(line => /^index [a-f0-9]{40,64}\.\.[a-f0-9]{40,64}/.test(line)));
    const { analyze } = await import('../src/model.js');
    const { decisionClaims } = await import('../src/delta.js');
    writeJson(paths.review, { comments: [], understood: { 'behaviour-retry': true },
      claims: decisionClaims(analyze(map, session.files), session.files) });
    assert.equal(updateSession(paths.dir).delta.fileStatus['retry.txt'], 'unchanged');
    assert.equal(JSON.parse(fs.readFileSync(paths.review)).understood['behaviour-retry'], true);
    fs.writeFileSync(file, Buffer.from([0, 2]));
  }
  else fs.chmodSync(file, 0o755);
  const { delta } = updateSession(paths.dir);
  assert.equal(delta.fileStatus['retry.txt'], 'changed');
  assert.equal(delta.goalStatus.retry, 'updated');
  if (kind.startsWith('binary')) assert.ok(delta.recheckSteps.includes('behaviour-retry'));
});

test('goal and behaviour rewrites invalidate a carried approval', () => {
  for (const edit of [x => x.after = 'Drops the record.', x => x.behaviour[0].after = 'Drops the record.']) {
    const next = structuredClone(map);
    edit(next.intents[0]);
    assert.equal(computeDelta(prev, files, next).goalStatus.retry, 'updated');
  }
});

test('the one picture Plain draws binds the relation that exists now, not the removed one listed before it', () => {
  const elements = [{ id: 'a', type: 'component', name: 'A', status: 'changed' }, { id: 'b', type: 'component', name: 'B', status: 'unchanged' }];
  const d = { type: 'structure', show: ['a', 'b'] };
  const removed = { from: 'a', to: 'b', label: 'polls', status: 'removed' }, added = { from: 'a', to: 'b', label: 'writes', status: 'added' };
  const plainEdges = (relations) => structureClaim(d, elements, relations)[1][2][1];
  assert.deepEqual(plainEdges([removed, added]), [['a', 'b', 'writes', 'added']]);
  assert.deepEqual(plainEdges([added, removed]), [['a', 'b', 'writes', 'added']], 'in either order');
  assert.deepEqual(plainEdges([removed]), [['a', 'b', 'polls', 'removed']], 'a removed relation with no replacement is still drawn');
  const [before, after] = structureClaim(d, elements, [removed, added])[1];
  assert.deepEqual([before[1], after[1]], [[['a', 'b', 'polls', 'removed']], [['a', 'b', 'writes', 'added']]], 'Before and Now are as they were');
  // Two boxes and no relation: the one picture has nothing to draw.
  assert.deepEqual(structureClaim(d, elements, [])[1][2], [[], []]);
});

test('a structure picture binds the boxes and arrows it draws: editing only an arrow label reopens its goal', () => {
  // A structure picture stores only which boxes it shows; the label is resolved from system.relations.
  const drawn = structuredClone(map);
  drawn.system.containers.push({ id: 'ledger', name: 'Ledger', status: 'added', description: 'Keeps each charge', components: [{ id: 'charges', name: 'Charges', status: 'added' }] });
  drawn.system.relations = [{ from: 'rules', to: 'ledger', label: 'reads', status: 'added' }];
  drawn.intents[0].picture = { type: 'structure', caption: 'Where a retry is recorded', show: ['rules', 'ledger'] };
  const relabel = structuredClone(drawn);
  relabel.system.relations[0].label = 'writes';
  const before = snapshotRound(1, { skeleton, files, map: drawn });
  assert.equal(computeDelta(before, files, drawn).goalStatus.retry, 'unchanged', 'the same picture is the same goal');
  assert.equal(computeDelta(before, files, relabel).goalStatus.retry, 'updated', 'a relabelled arrow is a changed goal');
  assert.equal(computeDelta(before, files, relabel).goalStatus.receipt, 'unchanged', 'only the goal that draws it');
  const key = 'behaviour-retry';
  const claims = decisionClaims(analyze(drawn, files), files);
  assert.ok(claims.understood[key]);
  assert.notEqual(decisionClaims(analyze(relabel, files), files).understood[key], claims.understood[key], 'the approval no longer matches');
  const review = { understood: { [key]: true }, dismissed: {}, claims: { understood: { [key]: claims.understood[key] }, dismissed: {} } };
  reconcileMap(review, analyze(relabel, files), files, 1);
  assert.equal(review.understood[key], undefined, 'approving the old label does not approve the new one');
  // A box's own words count the same way.
  const renamed = structuredClone(drawn);
  renamed.system.containers.at(-1).description = 'Forgets each charge';
  assert.equal(computeDelta(before, files, renamed).goalStatus.retry, 'updated');
});

test('rewritten problem returns after dismissal', () => {
  const next = structuredClone(map);
  next.findings[0].severity = 'low';
  const d = computeDelta(prev, files, next);
  assert.deepEqual(reconcileReviewForRound({ dismissed: { double: true } }, d, [], 2).dismissed, {});
});

test('impact alone changes a verdict hash', async () => {
  const { claimsOf, claimHash } = await import('../src/verdicts.js');
  const hash = impact => claimHash(claimsOf({ findings: [{ id: 'f', impact }], intents: [] }).get('finding:f'));
  assert.notEqual(hash('One record'), hash('All records'));
});

test('update preserves an invalid archive', t => {
  const { paths } = fixture(t);
  fs.writeFileSync(paths.rounds, '{');
  assert.throws(() => updateSession(paths.dir), /restore/i);
  assert.equal(fs.readFileSync(paths.rounds, 'utf8'), '{');
});

test('idle phase expiry changes pulse and data', async t => {
  const { paths } = fixture(t);
  const now = Date.now();
  writeJson(paths.status, { version: 1, phases: { runs: { startedAt: new Date(now).toISOString() } } });
  const server = await startServer(paths.dir);
  const get = async route => (await fetch(server.info.url + 'api/' + route)).json();
  try {
    const first = await get('data');
    t.mock.method(Date, 'now', () => now + 7_200_001);
    assert.notEqual((await get('pulse')).mapRev, first.mapRev);
    assert.equal((await get('data')).data.meta.enriching, undefined);
  } finally { await server.shutdown(); }
});

test('round diff marks newline-only edits', () => {
  for (const after of ['rule', 'rule\r\n']) {
    const diff = diffTexts('rule\n', after);
    assert.equal(diff.additions, 1);
    assert.match(JSON.stringify(diff.hunks), /No final newline|CRLF/);
  }
});

for (const later of [false, true]) test('valid subset sets decisions aside and restores them, later round: ' + later, async t => {
  const { paths } = fixture(t);
  const server = await startServer(paths.dir);
  t.after(server.shutdown);
  const call = async (op) => {
    const res = await fetch(new URL('api/' + (op ? 'op' : 'data'), server.info.url), op && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) });
    assert.equal(res.status, 200);
    return res.json();
  };
  await call({ type: 'dismiss', id: 'double', value: true });
  await call({ type: 'understood', key: 'behaviour-receipt', value: true });
  const subset = structuredClone(map);
  subset.findings = [];
  subset.intents[1].behaviour = [];
  writeJson(paths.map, subset);
  const middle = await call();
  assert.deepEqual(middle.data.problems.errors, []);
  assert.deepEqual(middle.review.dismissed, {});
  assert.deepEqual(middle.review.understood, {});
  if (later) updateSession(paths.dir);
  writeJson(paths.map, map);
  const restored = await call();
  assert.deepEqual([restored.review.dismissed, restored.review.understood], [{ double: true }, { 'behaviour-receipt': true }]);
  assert.deepEqual(restored.review.recheck, {});
  writeJson(paths.map, subset);
  await call();
  if (later) updateSession(paths.dir);
  const changed = structuredClone(map);
  changed.intents[1].behaviour[0].after = 'A different outcome';
  changed.findings[0].detail = 'A different risk';
  writeJson(paths.map, changed);
  const reopened = (await call()).review;
  assert.deepEqual([reopened.understood, reopened.dismissed], [{}, {}]);
  assert.equal(reopened.recheck['finding-double'], later ? 3 : 1);
  assert.equal(reopened.recheck['behaviour-receipt'], later ? 3 : 1);
});

test('map enrichment after update reopens decisions once and fresh decisions stick', async t => {
  const { paths } = fixture(t);
  const server = await startServer(paths.dir);
  const get = async () => (await fetch(new URL('api/data', server.info.url))).json();
  const decide = async (operation, round) => {
    const res = await fetch(new URL('api/op', server.info.url), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...operation, round }),
    });
    assert.equal(res.status, 200);
  };
  const approve = { type: 'understood', key: 'behaviour-retry', value: true };
  const dismiss = { type: 'dismiss', id: 'double', value: true };
  try {
    await decide(approve, 1);
    await decide(dismiss, 1);
    const good = await get();
    writeJson(paths.map, {});
    const partial = await get();
    assert.equal(partial.data.meta.mapUpdating, true);
    assert.deepEqual(partial.data.intents, good.data.intents);
    writeJson(paths.map, map);
    assert.deepEqual((await get()).review, good.review);
    updateSession(paths.dir);
    assert.equal((await get()).review.dismissed.double, true);
    const next = structuredClone(map);
    next.findings[0].impact = 'Customers lose both payments.';
    writeJson(paths.map, next);
    const reopened = await get();
    assert.deepEqual(reopened.review.dismissed, {});
    assert.deepEqual(reopened.review.understood, {});
    assert.equal(reopened.review.recheck['behaviour-retry'], 2);
    await decide(approve, 2);
    await decide(dismiss, 2);
    writeJson(paths.map, { ...next, why: 'Updated overview.' });
    const fresh = await get();
    assert.equal(fresh.review.understood['behaviour-retry'], true);
    assert.equal(fresh.review.dismissed.double, true);
  } finally { await server.shutdown(); }
});

test('check distinguishes resolved verdicts and update names prior proof', t => {
  const { paths } = fixture(t);
  const cli = (...args) => execFileSync(process.execPath, ['bin/patchtour.js', ...args], { encoding: 'utf8' });
  cli('verdict', paths.dir, 'finding:double', 'confirmed', 'Verified the repeated charge.');
  fs.mkdirSync(paths.media, { recursive: true });
  writeJson(path.join(paths.media, 'retry.json'), { kind: 'run', id: 'retry', command: 'node --test', after: { output: 'ok', ms: 1, lines: 1, cut: 0, exit: 0 } });
  assert.match(cli('update', paths.dir), /Recorded proof from an earlier round: run retry/);
  writeJson(paths.map, { ...map, findings: [] });
  const stored = JSON.parse(fs.readFileSync(paths.verdicts));
  stored.verdicts['finding:typo'] = stored.verdicts['finding:double'];
  writeJson(paths.verdicts, stored);
  const result = JSON.parse(cli('check', paths.dir, '--json'));
  assert.ok(result.info.some(n => n.where === 'verdicts.json finding:double' && n.message.includes('resolved after round 1')));
  assert.ok(result.warnings.some(w => w.where === 'verdicts.json finding:typo'));
  assert.ok(!result.warnings.some(w => w.where === 'verdicts.json finding:double'));
});

test('same live review advances, preserves checked work, and delivers the second finish', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-rounds-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { repo, paths } = roundRepo(root);
  const server = await startServer(paths.dir);
  try {
    const call = async (route, op) => {
      const res = await fetch(new URL('api/' + route, server.info.url), op ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) } : {});
      assert.equal(res.status, 200);
      return res.json();
    };
    const first = await call('data');
    assert.equal(first.data.delta, null);
    for (const [id] of goals) {
      const step = 'behaviour-' + id;
      await call('op', { type: 'review.visit', id: step });
      await call('op', { type: 'understood', key: step, value: true });
    }
    await call('op', { type: 'comment.add', kind: 'question', text: 'Is a retry safe?', target: { type: 'overall', key: 'overall' } });
    await call('op', { type: 'send', finish: true, decisionDigest: finishDigest((await call('data')).review) });
    assert.equal((await call('wait')).status, 'finished');
    // Late browsing history (e.g. queued from another tab) is rejected once the review is finished.
    for (const late of [{ type: 'opened', key: 'retry/a', file: 'retry.txt' }, { type: 'review.visit', id: 'behaviour-receipt' }]) {
      const res = await fetch(new URL('api/op', server.info.url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(late) });
      assert.equal(res.status, 409);
    }
    const frozen = (await call('data')).review;
    assert.equal(frozen.filesRead, undefined);
    assert.deepEqual(frozen.opened, {});
    const old = await call('pulse');
    fs.appendFileSync(path.join(repo, 'retry.txt'), 'Reuse the payment reference.\n');
    updateSession(paths.dir);
    writeJson(paths.map, { ...map, findings: [] });
    const pulse = await call('pulse');
    assert.ok(pulse.rev > old.rev);
    assert.notEqual(pulse.mapRev, old.mapRev);
    const next = await call('data');
    assert.equal(next.reviewId, first.reviewId);
    assert.deepEqual(next.review.understood, { 'behaviour-receipt': true });
    assert.deepEqual(next.review.recheck, { 'behaviour-retry': 2 });
    assert.deepEqual(next.review.visited, { 'behaviour-receipt': true });
    assert.equal(next.review.finishedAt, null);
    assert.ok(next.review.comments[0].deliveredAt);
    assert.equal(next.data.delta.findings.resolved[0].id, 'double');
    assert.deepEqual(next.data.delta.files.added, []);
    assert.deepEqual(next.data.delta.recheckSteps, ['behaviour-retry']);
    const approved = await call('op', { type: 'understood', key: 'behaviour-retry', value: true, round: 2 });
    assert.deepEqual(approved.review.recheck, {});
    await call('op', { type: 'send', finish: true, decisionDigest: finishDigest((await call('data')).review), reviewId: first.reviewId, round: 2 });
    assert.equal((await call('wait')).status, 'finished');
    const cli = execFileSync(process.execPath, ['bin/patchtour.js', 'update', paths.dir, '--json'], { encoding: 'utf8' });
    assert.equal(JSON.parse(cli).round, 3);
    assert.equal(loadSession(paths.dir).rounds.length, 2);
  } finally { await server.shutdown(); }
});

test('round annotations are silent in round one and escape resolved titles', () => {
  const scripts = ['md', 'delta'].map(n => fs.readFileSync(new URL('../app/' + n + '.js', import.meta.url), 'utf8')).join('\n');
  const render = new Function(scripts + "\nreturn (d,r) => [roundBannerHtml(d,r,{ files: '#/contents/files', resolved: '#/?at=round-resolved', goal: id => '#/review/behaviour-' + id }), roundGoalTag('retry',d,r), roundFileTag('retry.txt',d), roundFindingTag('new',d)];")();
  assert.deepEqual(render(null, {}), ['', '', '', '']);
  const delta = deltaFixture();
  delta.findings.resolved[0].title = '<img src=x>';
  const [banner, goal, file, finding] = render(delta, { recheck: { 'behaviour-retry': 2 } });
  assert.match(banner, /Round 2/);
  assert.match(banner, /href="#\/contents\/files"[^>]*>\d+ files? changed/);
  assert.match(banner, /href="#\/review\/behaviour-retry"[^>]*>\d+ goals? updated/);
  assert.match(banner, /href="#\/\?at=round-resolved"[^>]*>\d+ problems? resolved/);
  assert.match(banner, /&lt;img src=x&gt;/);
  assert.match(goal, /Changed in round 2/);
  assert.match(file, /Changed/);
  assert.match(finding, /New in round 2/);
});

test('legacy round tags link to one explanation on each step', () => {
  const scripts = ['md', 'shared', 'delta'].map(n => fs.readFileSync(new URL('../app/' + n + '.js', import.meta.url), 'utf8')).join('\n');
  const { roundRecheckHtml, roundFindingTag, roundBannerHtml } = new Function(scripts + '\nreturn { roundRecheckHtml, roundFindingTag, roundBannerHtml };')();
  const d = deltaFixture();
  d.uncomparedGoals = ['retry'];
  d.goalStatus.retry = 'uncompared';
  d.uncomparedFindings = ['new'];
  const banner = roundBannerHtml(d, {}, { goal: id => '#' + id, finding: id => '#' + id });
  assert.match(banner, /<a href="#retry">1 goal<\/a> and <a href="#new">1 problem<\/a> not compared with round 1/);
  assert.match(roundRecheckHtml({ intent: 'retry' }, d, {}), /compare this goal. Check this goal again/);
  const checked = roundRecheckHtml({ id: 'behaviour-retry', intent: 'retry' }, d, { understood: { 'behaviour-retry': true } });
  assert.match(checked, /did not record enough detail/);
  assert.doesNotMatch(checked, /Check this goal again/);
  for (const [value, label] of Object.entries({ confirmed: 'agreed', disputed: 'disagreed', unclear: 'could not tell' })) {
    d.earlierVerdicts = { new: value };
    assert.equal(roundFindingTag('new', d), '<span class="round-tag round-recheck">Not compared with round 1</span>');
    const note = roundRecheckHtml({ kind: 'finding', finding: 'new' }, d, {});
    assert.ok(note.includes(`A second agent ${label} in an earlier round and has not checked the current wording.`));
  }
});

test('invalid refs preserve the active session and a damaged round archive can still be read', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-rounds-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { paths } = roundRepo(root);
  updateSession(paths.dir);
  const keys = ['patch', 'skeleton', 'rounds', 'review', 'code'];
  const contents = () => keys.map(key => fs.readFileSync(paths[key], 'utf8'));
  const before = contents();
  assert.throws(() => updateSession(paths.dir, { base: 'missing-ref' }), /does not exist/);
  assert.deepEqual(contents(), before);
  fs.writeFileSync(paths.rounds, '{');
  assert.deepEqual(loadSession(paths.dir).rounds, []);
});

test('text diffs preserve line numbers and hunk boundaries', () => {
  for (const [before, after, status, rows, coordinates] of [
    [null, 'A\nB\n', 'added', [['add', null, 1, 'A'], ['add', null, 2, 'B']], [0, 0, 1, 2]],
    ['A\nB\n', null, 'deleted', [['del', 1, null, 'A'], ['del', 2, null, 'B']], [1, 2, 0, 0]],
  ]) {
    const [oldStart, oldLines, newStart, newLines] = coordinates;
    assert.deepEqual(diffTexts(before, after), { status, additions: newLines, deletions: oldLines,
      hunks: [{ context: '', oldStart, oldLines, newStart, newLines, rows }] });
  }
  assert.deepEqual(diffTexts('A\n', 'A\n'), { status: 'modified', additions: 0, deletions: 0, hunks: [] });
  const edit = diffTexts('a\nb\nc\nd\ne\nf\ng', 'a\nB\nc\nd\ne\nF\ng', 1);
  assert.deepEqual(edit.hunks.map(h => h.rows), [
    [['ctx', 1, 1, 'a'], ['del', 2, null, 'b'], ['add', null, 2, 'B'], ['ctx', 3, 3, 'c']],
    [['ctx', 5, 5, 'e'], ['del', 6, null, 'f'], ['add', null, 6, 'F'], ['ctx', 7, 7, 'g']],
  ]);
  assert.deepEqual([edit.status, edit.additions, edit.deletions], ['modified', 2, 2]);
});

test('large replacements retain every removed and added line', () => {
  const lines = prefix => Array.from({ length: 1100 }, (_, i) => prefix + i);
  const before = lines('old'), after = lines('new');
  const edit = diffTexts(before.join('\n'), after.join('\n'));
  assert.deepEqual([edit.additions, edit.deletions], [after.length, before.length]);
  assert.deepEqual(edit.hunks.flatMap(h => h.rows), [
    ...before.map((s, i) => ['del', i + 1, null, s]), ...after.map((s, i) => ['add', null, i + 1, s]),
  ]);
});

function secondRound(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-round-diff-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const lines = ['first-only', 'two', 'three', 'four', 'five', 'six', 'previous'];
  const { paths, repo } = roundRepo(root, { 'retry.txt': lines.join('\n') });
  lines[6] = 'current';
  fs.writeFileSync(path.join(repo, 'retry.txt'), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(repo, 'extra.txt'), 'extra\n');
  updateSession(paths.dir);
  return loadSession(paths.dir);
}

test('round views compare against the previous snapshot and retain only the latest archived text', t => {
  const session = secondRound(t);
  const file = (view, name) => view.files.find(f => f.path === name);
  const archived = session.rounds[0].files.find(f => f.path === 'retry.txt');
  assert.match(archived.after, /previous\n$/);
  const view = buildView(session);
  assert.deepEqual(file(view, 'extra.txt').roundDiff, { status: 'added', sameAsAll: true, additions: 1, deletions: 0 });
  assert.deepEqual(file(view, 'receipt.txt').roundDiff, { status: 'unchanged', hunks: [], additions: 0, deletions: 0 });
  const changed = file(view, 'retry.txt').roundDiff;
  assert.equal(changed.status, 'changed');
  assert.equal(changed.before, archived.after);
  assert.deepEqual(changed.hunks[0].rows.slice(-2), [['del', 7, null, 'previous'], ['add', null, 7, 'current']]);
  delete archived.after;
  assert.deepEqual(file(buildView(session), 'retry.txt').roundDiff, { status: 'changed', unavailable: true, additions: 0, deletions: 0, hunks: [] });
  updateSession(session.paths.dir);
  const rounds = loadSession(session.paths.dir).rounds;
  assert.deepEqual(rounds.map(r => r.round), [1, 2]);
  assert.ok(rounds[0].files.every(f => !Object.hasOwn(f, 'after')));
  assert.equal(rounds[1].files.find(f => f.path === 'retry.txt').after, changed.before.replace('previous', 'current'));
});

test('round scope shows round-only hunks and keeps links on canonical new rows', t => {
  const view = buildView(secondRound(t));
  const i = view.files.findIndex(f => f.path === 'retry.txt');
  const stable = view.files.findIndex(f => f.path === 'receipt.txt');
  const scripts = ['md', 'presentation', 'shared', 'highlight', 'map', 'code', 'code-reader', 'arch', 'app']
    .map(n => fs.readFileSync(new URL('../app/' + n + '.js', import.meta.url), 'utf8')).join('\n').replace(/\nboot\(\);\s*$/, '');
  const app = { addEventListener() {}, querySelector: () => null };
  const render = new Function('document', 'window', 'CSS', scripts + `
    return (view, i, stable) => {
      data = view; review = { comments: [] }; ui.route = { file: i }; ui.codeView = 'diff';
      render = () => {};
      const all = filePeek(i);
      sourceAction('diff-scope', { scope: 'round', file: i });
      const round = filePeek(i), empty = filePeek(stable);
      sourceAction('diff-scope', { scope: 'all', file: stable });
      return [all, round, empty, filePeek(i)];
    };`)({ getElementById: () => app, addEventListener() {} }, { addEventListener() {} }, { escape: String });
  const [all, round, empty, restored] = render(view, i, stable);
  assert.equal(restored, all);
  assert.match(all, /aria-pressed="true">All changes/);
  assert.match(all, /aria-pressed="false">Since Round 1/);
  assert.match(all, /first-only/);
  assert.match(round, /aria-pressed="true">Since Round 1/);
  assert.match(round, />Round 1<\/button>/);
  assert.match(round, />Round 2</);
  assert.match(round, /previous/);
  assert.doesNotMatch(round, /first-only/);
  assert.match(round, new RegExp('<tr class="add" data-row="' + i + ':0:6">(?:(?!</tr>)[\\s\\S])*current'));
  assert.match(empty, /No changes in <code>receipt.txt<\/code> since Round 1/);
  assert.match(empty, /data-scope="all">Show all changes/);
});

test('large rewrites retain separate Git hunks and clean the scratch directory', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-scratch-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scratch = t.mock.method(os, 'tmpdir', () => root);
  const lines = prefix => Array.from({ length: 220 }, (_, i) => prefix + i);
  const shared = ['one', 'two', 'three', 'four', 'five'];
  const version = prefix => [...lines(prefix), ...shared, ...lines(prefix)].join('\r\n');
  const result = diffTexts(version('old'), version('new'), 1);
  assert.ok(scratch.mock.callCount() > 0);
  assert.deepEqual(fs.readdirSync(root), []);
  assert.deepEqual([result.status, result.additions, result.deletions], ['modified', 440, 440]);
  assert.deepEqual(result.hunks.map(h => [h.oldStart, h.oldLines, h.newStart, h.newLines]), [[1, 221, 1, 221], [225, 221, 225, 221]]);
  const replacement = start => [
    ...lines('old').map((s, i) => ['del', start + i, null, s]),
    ...lines('new').map((s, i) => ['add', null, start + i, s]),
  ];
  assert.deepEqual(result.hunks.map(h => h.rows), [
    [...replacement(1), ['ctx', 221, 221, 'one']],
    [['ctx', 225, 225, 'five'], ...replacement(226)],
  ]);
});

test('inter-round renames are not reported as reverted files', () => {
  const prev = {
    round: 1, capturedAt: '2026-01-01T00:00:00Z',
    files: [
      { path: 'old-name.js', status: 'modified', additions: 2, deletions: 1, patchHash: 'h1', after: 'a\nb\n' },
      { path: 'reverted.js', status: 'modified', additions: 3, deletions: 0, patchHash: 'h2', after: 'x\n' },
    ],
    intents: [], findings: [],
  };
  const currentFiles = [
    { path: 'new-name.js', oldPath: 'old-name.js', status: 'renamed', additions: 2, deletions: 1, hunks: [] },
  ];
  const delta = computeDelta(prev, currentFiles, { title: 'Rename', why: 'Rename', intents: [], limits: [], system: { name: 'S', description: 'D', containers: [], relations: [] }, findings: [] });
  assert.deepEqual(delta.removedFiles, ['reverted.js']);
  assert.deepEqual(delta.revertedFiles, [{ path: 'reverted.js', prevAdditions: 3, prevDeletions: 0 }]);
});
