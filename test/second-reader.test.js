import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { VIEW_VERSION } from '../src/pixels.js';
import { buildView } from '../src/model.js';
import { startServer } from '../src/server.js';
import { emptyReview, loadSession, paths, writeJson } from '../src/session.js';
import { applyReviewOp, formatFeedback, liveReviewQueue, outlineOf, summaryFindings } from '../src/shared.js';

const CLI = fileURLToPath(new URL('../bin/patchtour.js', import.meta.url));
const PATCH = `diff --git a/wait.txt b/wait.txt
--- a/wait.txt
+++ b/wait.txt
@@ -1,3 +1,3 @@
 starts
-wait 1
+wait 2
 ends
`;
const makeMap = () => ({
  title: 'Private title', why: 'Private rationale', limits: ['Private limit'],
  system: { name: 'Timer', containers: [{ id: 'app', name: 'App', components: [{ id: 'timer', name: 'Timer', files: ['wait.txt'], status: 'changed' }] }] },
  intents: [{ id: 'delay', title: 'Private intent title', before: 'Private intent before', after: 'Private intent after',
    changes: [{ id: 'code', title: 'Private change title', note: 'Private change note.', refs: ['wait.txt:2'] }],
    behaviour: [
      { when: 'A timer starts', before: 'One second', after: 'Two seconds', tested: 'yes', test: 'Timer test', finding: 'three', seen: 'run' },
      { when: 'A timer ends', before: 'One tick', after: 'Two ticks', tested: 'no', seen: 'screen' },
    ] }],
  findings: [
    { id: 'two', title: 'The timer waits two seconds', detail: 'The wait lasts for two seconds.', severity: 'medium', file: 'wait.txt', line: 2, seen: 'screen' },
    { id: 'three', title: 'The timer waits three seconds', detail: 'The caller waits three seconds for a result.', severity: 'high', file: 'wait.txt', line: 2, verified: 'Ran the timer.', seen: 'run' },
    { id: 'loose', title: 'There may be another path', detail: 'Check the tests.', severity: 'low', intent: 'delay' },
  ],
  tour: [
    { id: 'run', title: 'Timer output', say: 'Private capture note', run: 'test-wait', intent: 'delay', changes: ['code'] },
    { id: 'screen', title: 'Clock display', say: 'Private screenshot note', shots: 'clock', intent: 'delay' },
  ],
});

function fixture(t) {
  // A space and a quote also exercise the copy-paste command in the brief.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "patchtour-reader's test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const p = paths(dir), map = makeMap();
  fs.writeFileSync(p.patch, PATCH);
  writeJson(p.skeleton, { repo: 'r', base: 'main', branch: 'work' });
  writeJson(p.map, map);
  fs.mkdirSync(p.media);
  writeJson(path.join(p.media, 'test-wait.json'), { id: 'test-wait', kind: 'run', command: 'timer --test', cwd: 'app',
    before: { output: 'start\n1', lines: 2, cut: 0, ms: 1, exit: 0 }, after: { output: 'start\n2', lines: 2, cut: 0, ms: 1, exit: 1 } });
  for (const [variant, width] of [['phone', 390], ['desktop', 1280]]) {
    const id = `clock@${variant}`;
    fs.writeFileSync(path.join(p.media, `${id}.after.png`), 'image placeholder');
    writeJson(path.join(p.media, `${id}.json`), { id, kind: 'shots', group: 'clock', variant, after: { file: `${id}.after.png`, width, height: 800, type: 'png' }, view: { version: VIEW_VERSION } });
  }
  const run = (command, ...args) => spawnSync(process.execPath, [CLI, command, dir, ...args], { encoding: 'utf8' });
  const cli = (...args) => {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout;
  };
  const rejects = (pattern, ...args) => {
    const result = run(...args);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, pattern);
  };
  return { p, map, cli, rejects };
}

test('brief includes every claim, the exact marked excerpt, linked rows and raw captures but not the author’s notes', (t) => {
  const { p, map, cli } = fixture(t);
  // These are written only after the second reading; the brief must work without them.
  delete map.title; delete map.why;
  delete map.intents[0].before; delete map.intents[0].after;
  writeJson(p.map, map);
  const text = cli('brief');
  const json = JSON.parse(cli('brief', '--json'));
  const refs = [...map.findings.map((f) => `finding:${f.id}`), 'row:delay/1', 'row:delay/2'];
  for (const ref of refs) assert.ok(text.includes(`## ${ref}\n`));
  assert.deepEqual(json.claims.map((c) => c.ref), ['finding:three', 'finding:two', 'finding:loose', 'row:delay/1', 'row:delay/2']);
  const [finding] = json.claims;
  assert.match(text, /^>\s+2 \+ wait 2$/m);
  assert.match(text, /Verified \(author’s word\):\n  Ran the timer\./);
  assert.match(text, /Linked behaviour: row:delay\/1\nWhen:\n  A timer starts/);
  assert.match(text, /Command: timer --test[\s\S]+Before \(exit 0\):\n  start\n  1\nAfter \(exit 1\):\n  start\n  2/);
  assert.match(text, /patchtour trees .*'\\''s test-/);
  assert.equal(json.trees.after, path.join(p.dir, 'trees', 'after'));
  assert.match(finding.hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(finding.code[0].lines.map((l) => [l.old, l.now, l.marked]), [[1, 1, false], [2, null, false], [null, 2, true], [3, 3, false]]);
  assert.deepEqual(finding.linkedRows, ['row:delay/1']);
  assert.equal(finding.capture, 'run');
  assert.equal(json.captures.run.after.output, 'start\n2');
  assert.deepEqual(json.captures.screen.items.map((item) => item.after), ['desktop', 'phone'].map((v) => path.join(p.media, `clock@${v}.after.png`)));
  assert.doesNotMatch(text + JSON.stringify(json), /Private /);
});

test('verdict validates, replaces, detects a stale claim and clears without editing map.json', (t) => {
  const { p, map, cli, rejects } = fixture(t);
  const original = fs.readFileSync(p.map, 'utf8');
  for (const ref of ['finding:missing', 'row:delay/0', 'row:delay/3', 'row:other/1', '__proto__']) rejects(/unknown claim ref/, 'verdict', ref, 'confirmed', 'Check.');
  rejects(/must be confirmed, disputed, unclear/, 'verdict', 'finding:three', 'verified', 'No.');
  rejects(/note is empty/, 'verdict', 'finding:three', 'confirmed', '   ');
  rejects(/label is empty/, 'verdict', 'finding:three', 'confirmed', 'Check.', '--by', ' ');
  rejects(/cannot be combined/, 'verdict', 'finding:three', 'confirmed', 'Check.', '--clear');
  assert.equal(fs.existsSync(p.verdicts), false);
  const [{ hash }] = JSON.parse(cli('brief', '--json')).claims;
  cli('verdict', 'finding:three', 'unclear', 'First look.', '--claim-hash', hash);
  assert.equal(loadSession(p.dir).verdicts['finding:three'].by, 'second reader');
  cli('verdict', 'finding:three', 'disputed', 'It waits two seconds.', '--by', 'Fresh agent', '--claim-hash', hash);
  cli('verdict', 'finding:two', 'confirmed', 'The wait is two seconds.');
  cli('verdict', 'row:delay/1', 'confirmed', 'The run shows it.');
  const recorded = loadSession(p.dir).verdicts;
  assert.equal(Object.keys(recorded).length, 3);
  assert.deepEqual(recorded['finding:three'], { verdict: 'disputed', note: 'It waits two seconds.', by: 'Fresh agent', at: recorded['finding:three'].at, hash });
  assert.ok(Number.isFinite(Date.parse(recorded['finding:three'].at)));
  assert.equal(fs.readFileSync(p.map, 'utf8'), original);

  map.why = 'The summary wording is ready.';
  writeJson(p.map, map);
  assert.match(cli('check'), /1 confirmed, 1 disputed, 0 unclear, 0 stale, 1 unchecked/);
  map.findings[1].verified = 'Ran the timer again.';
  map.intents[0].behaviour[0].test = 'New test';
  writeJson(p.map, map);
  rejects(/does not match the brief/, 'verdict', 'finding:three', 'confirmed', 'N/A', '--claim-hash', hash);
  const check = JSON.parse(cli('check', '--json'));
  assert.ok(check.ok);
  assert.equal(check.warnings.filter((w) => /claim changed after it was checked/.test(w.message)).length, 2);
  assert.deepEqual(check.secondReading, { findings: { total: 3, confirmed: 1, disputed: 0, unclear: 0, stale: 1, unchecked: 1 }, rows: { total: 2, confirmed: 0, disputed: 0, unclear: 0, stale: 1, unchecked: 1 } });
  map.findings.splice(1, 1);
  delete map.intents[0].behaviour[0].finding;
  writeJson(p.map, map);
  assert.match(cli('check'), /finding:three: claim no longer exists/);
  cli('verdict', '--clear');
  cli('verdict', '--clear');
  assert.equal(fs.existsSync(p.verdicts), false);
  assert.match(cli('check'), /0 confirmed, 0 disputed, 0 unclear, 0 stale, 2 unchecked/);
});

test('only separate, current verdicts affect the view, and disputes do not change queue order', (t) => {
  const { p, map, cli } = fixture(t);
  cli('verdict', 'finding:three', 'disputed', 'Two seconds, not three.');
  cli('verdict', 'finding:loose', 'unclear', 'There is no anchor.');
  cli('verdict', 'row:delay/2', 'disputed', 'Only one tick.');
  map.findings[0].verdict = { verdict: 'confirmed', note: 'Author wrote this.' };
  writeJson(p.map, map);
  const view = buildView(loadSession(p.dir));
  const [three, two, loose] = view.findings;
  assert.equal(two.verdict, undefined);
  assert.match(view.problems.errors[0].where, /\.verdict$/);
  assert.equal(view.intents[0].behaviour[1].verdict.verdict, 'disputed');
  assert.deepEqual(view.secondReading.findings, { total: 3, confirmed: 0, disputed: 1, unclear: 1, stale: 0, unchecked: 1 });
  assert.deepEqual(summaryFindings(view.findings), { top: two, leadingDisputes: [three], others: [loose] });
  assert.deepEqual(summaryFindings([three]), { top: null, leadingDisputes: [three], others: [] });
  assert.equal(liveReviewQueue(view.reviewPlan).find((s) => s.kind === 'finding').id, 'finding-three');
  delete map.findings[0].verdict;
  writeJson(p.map, map);
  const file = path.join(p.dir, 'export.html');
  cli('export', '-o', file);
  const embedded = fs.readFileSync(file, 'utf8').match(/<script[^>]+id="patchtour-data"[^>]*>(.*?)<\/script>/s);
  assert.equal(JSON.parse(embedded[1]).data.findings[0].verdict.note, 'Two seconds, not three.');
});

test('finished feedback says what the reviewer did with every current dispute', (t) => {
  const { p, map, cli } = fixture(t);
  for (const id of ['three', 'two', 'loose']) cli('verdict', `finding:${id}`, 'disputed', 'Second-reader note.');
  const review = emptyReview();
  applyReviewOp(review, { type: 'dismiss', id: 'three', value: true });
  applyReviewOp(review, { type: 'comment.add', kind: 'change', target: { type: 'finding', id: 'two' }, text: 'Please fix this.' });
  applyReviewOp(review, { type: 'review.visit', id: 'finding-loose' });
  const outline = () => outlineOf(buildView(loadSession(p.dir)));
  const open = formatFeedback(review, { comments: [], finished: false }, outline(), p.dir);
  assert.doesNotMatch(open, /disputed by the second reader/);
  // Test the same path static Copy Feedback uses: include the draft in the delivery.
  const feedback = () => formatFeedback(review, { comments: review.comments, finished: true }, outline(), p.dir);
  assert.match(feedback(), /finding:three .*dismissed the finding/);
  assert.match(feedback(), /finding:two .*requested a fix/);
  assert.match(feedback(), /finding:loose .*visited the step; no action recorded/);
  map.findings[2].title += ' (updated)';
  writeJson(p.map, map);
  assert.doesNotMatch(feedback(), /finding:loose/);
});

test('server notices verdict writes and clears without a map edit', async (t) => {
  const { p, cli } = fixture(t);
  const { info, shutdown } = await startServer(p.dir);
  t.after(shutdown);
  const get = async (route) => (await fetch(new URL(route, info.url))).json();
  const first = await get('/api/data');
  cli('verdict', 'finding:three', 'disputed', 'Check the anchor.');
  const next = await get('/api/pulse');
  assert.notEqual(next.mapRev, first.mapRev);
  assert.equal((await get('/api/data')).data.findings[0].verdict.verdict, 'disputed');
  cli('verdict', '--clear');
  const cleared = await get('/api/data');
  assert.notEqual(cleared.mapRev, next.mapRev);
  assert.equal(cleared.data.findings[0].verdict, undefined);
});

test('verdicts recorded at the same time are all kept', async (t) => {
  const { p, cli } = fixture(t);
  const claims = JSON.parse(cli('brief', '--json')).claims;
  assert.ok(claims.length >= 2);
  // Twelve writers over the same few claims: the last write per claim wins, none is lost.
  const jobs = Array.from({ length: 12 }, (_, i) => claims[i % claims.length]).map((c, i) => new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, 'verdict', p.dir, c.ref, 'confirmed', `Writer ${i}.`], { stdio: 'ignore' });
    child.on('exit', resolve);
  }));
  assert.deepEqual(await Promise.all(jobs), Array(12).fill(0));
  assert.deepEqual(Object.keys(loadSession(p.dir).verdicts).sort(), claims.map((c) => c.ref).sort());
  assert.equal(fs.existsSync(`${p.verdicts}.lock`), false);
});
