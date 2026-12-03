// End to end without a browser: capture a real git change, serve it, and run the
// reviewer ↔ agent exchange over the same HTTP API the page and the CLI use.
import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { analyze, buildView } from '../src/model.js';
import { finishDigest } from '../src/shared.js';
import { startServer } from '../src/server.js';
import { createSession, loadSession, updateSession, writeJson } from '../src/session.js';

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-test-'));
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
  fs.writeFileSync(path.join(dir, 'new file.txt'), 'untracked\n'); // uncommitted, with a space
  return dir;
}

const digitsMap = {
  title: 'Two becomes 2',
  why: 'A test change.',
  intents: [{ id: 'digits', title: 'Digits replace words', before: 'The word two', after: 'The digit 2',
    changes: [{ id: 'p', title: 'Line two', note: 'two → 2', refs: ['a.txt:2', 'new file.txt'] }] }],
  system: { name: 'Notes', containers: [{ id: 'files', name: 'Files', components: [
    { id: 'text', name: 'Text', status: 'changed', files: ['*.txt'] },
  ] }] },
};

test('capture, serve, comment, wait, reply, finish', async () => {
  const repo = makeRepo();
  const { paths: p } = createSession({ repo, base: 'main' });
  assert.match(fs.readFileSync(path.join(repo, '.git/info/exclude'), 'utf8'), /\.patchtour\//);

  const session = loadSession(p.dir);
  assert.deepEqual(session.files.map((f) => [f.path, f.status]), [['a.txt', 'modified'], ['new file.txt', 'added']]);

  writeJson(p.map, digitsMap);
  assert.deepEqual(analyze(loadSession(p.dir).map, session.files).errors, []);

  const { info, shutdown } = await startServer(p.dir);
  const call = async (method, route, body) => {
    const res = await fetch(new URL(route, info.url), { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  try {
    const page = await (await fetch(info.url)).text();
    assert.match(page, /id="app"/);
    assert.match(page, /@media \(max-width: 699px\)\s*\{[^@]*?\.band \.btn\s*\{[^}]*min-height: 32px/, 'the served phone band gives every button a 32px target');
    const first = await call('GET', '/api/data');
    assert.equal(first.body.data.meta.title, 'Two becomes 2');
    assert.equal(first.body.data.intents[0].changes[0].additions, 2);
    assert.deepEqual(first.body.data.elements.find((e) => e.id === 'text').changes, ['digits/p']);
    assert.equal(first.body.data.meta.sessionDir, p.dir);

    // Requests that do not come from this origin are refused.
    const foreign = await fetch(new URL('/api/op', info.url), { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
    assert.equal(foreign.status, 403);

    // The agent listens first; the reviewer's send wakes it up.
    const waiting = call('GET', '/api/wait?timeout=20');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await call('GET', '/api/pulse')).body.listening, true);
    await call('POST', '/api/op', { type: 'comment.add', kind: 'question', target: { type: 'change', key: 'change:digits/p', label: 'Line two', context: 'intent "Digits replace words"' }, text: 'Why a digit?' });
    await call('POST', '/api/op', { type: 'send', finish: false });
    const delivered = (await waiting).body;
    assert.equal(delivered.status, 'open');
    assert.match(delivered.text, /\[c1\] change "Line two" \(goal "Digits replace words"\)\n\s+Why a digit\?/);

    assert.equal((await call('POST', '/api/op', { type: 'reply', id: 'c1', text: 'x' })).status, 400);
    await call('POST', '/api/reply', { id: 'c1', text: 'Shorter.' });
    assert.equal((await call('GET', '/api/review')).body.review.comments[0].replies[0].text, 'Shorter.');

    const change = async (type, fields = {}) => {
      const response = await call('POST', '/api/op', { type, id: 'c1', ...fields });
      assert.equal(response.status, 200);
      return response.body.review;
    };
    await change('comment.add', { text: 'Separate draft' });
    const nextTurn = call('GET', '/api/wait?timeout=5');
    await change('reply.add', { text: 'Is that easier to read?', send: true });
    const followUp = (await nextTurn).body.text;
    assert.match(followUp, /## Follow-ups \(1\)[\s\S]+\[c1\] change "Line two"[\s\S]+Reviewer: Why a digit\?[\s\S]+Agent: Shorter\.[\s\S]+New follow-up — Reviewer: Is that easier to read\?/);
    assert.match(followUp, /patchtour reply <session> <id>/);
    assert.doesNotMatch(followUp, /Separate draft/);
    await call('POST', '/api/reply', { id: 'c1', text: 'It matches the surrounding numbers.' });
    const draft = await change('reply.add', { text: 'Another question' });
    assert.equal(draft.comments[1].sentAt, null);
    assert.ok(draft.comments[0].replies[1].deliveredAt);
    const replyId = draft.comments[0].replies.at(-1).id;
    await change('reply.edit', { replyId, text: 'Please keep that convention.' });
    const extra = await change('reply.add', { text: 'Discard this' });
    await change('reply.delete', { replyId: extra.comments[0].replies.at(-1).id });
    await change('send');
    const batch = (await call('GET', '/api/wait?timeout=5')).body.text;
    assert.match(batch, /Separate draft/);
    assert.match(batch, /Reviewer: Is that easier to read\?[\s\S]+Agent: It matches[\s\S]+New follow-up — Reviewer: Please keep that convention/);
    assert.doesNotMatch(batch, /Discard this|Another question/);
    assert.equal((await call('GET', '/api/wait?timeout=1')).body.status, 'pending');
    await call('POST', '/api/op', { type: 'opened', reviewId: first.body.reviewId, keys: ['digits/p'] });
    assert.deepEqual((await call('GET', '/api/review')).body.review.opened, { 'digits/p': true });
    const shown = (await call('GET', '/api/review')).body.review;
    await call('POST', '/api/op', { type: 'send', finish: true, decisionDigest: finishDigest(shown) });
    const done = (await call('GET', '/api/wait?timeout=5')).body;
    assert.equal(done.status, 'finished');
    assert.match(done.text, /Code the reviewer opened, per goal:\n- 1 "Digits replace words": 1 of 1 piece, all opened\./);
    assert.ok(JSON.parse(fs.readFileSync(p.review, 'utf8')).finishDeliveredAt);
    assert.equal((await call('GET', '/api/wait?timeout=1')).body.status, 'delivered');
  } finally {
    shutdown();
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('a replacement server on the same port rejects writes from a same-named review', async () => {
  const repo = makeRepo();
  const first = createSession({ repo, base: 'main', dir: path.join(repo, 'one', 'review') }).paths;
  const second = path.join(repo, 'two', 'review');
  fs.cpSync(first.dir, second, { recursive: true });
  const a = await startServer(first.dir);
  const url = a.info.url;
  try {
    const exportId = (dir) => buildView(loadSession(dir), 'static').meta.reviewId;
    assert.ok(exportId(first.dir));
    assert.equal(exportId(first.dir), exportId(first.dir));
    assert.notEqual(exportId(first.dir), exportId(second));
    const { reviewId } = await (await fetch(new URL('/api/data', url))).json();
    await a.shutdown();
    const b = await startServer(second, { port: Number(new URL(url).port) });
    try {
      const pulse = await (await fetch(new URL('/api/pulse', url))).json();
      assert.ok(reviewId && pulse.reviewId && pulse.reviewId !== reviewId);
      const response = await fetch(new URL('/api/op', url), { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reviewId, type: 'send', finish: true }) });
      assert.equal(response.status, 409);
      assert.match(await response.text(), /different review/);
      const after = await (await fetch(new URL('/api/data', url))).json();
      assert.equal(after.reviewId, pulse.reviewId);
      assert.equal(after.rev, pulse.rev);
      assert.equal(after.review.finishedAt, null);
    } finally { await b.shutdown(); }
  } finally { await a.shutdown(); fs.rmSync(repo, { recursive: true, force: true }); }
});

test('restarting the same review preserves revisions and starts a new generation', async () => {
  const repo = makeRepo();
  const { paths } = createSession({ repo, base: 'main' });
  let server = await startServer(paths.dir);
  const read = async (route) => (await fetch(new URL(route, server.info.url), { headers: { connection: 'close' } })).json();
  const write = async (operation) => {
    const res = await fetch(new URL('/api/op', server.info.url), { method: 'POST',
      headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify(operation) });
    assert.equal(res.status, 200);
    return res.json();
  };
  try {
    const first = await read('/api/data');
    await write({ type: 'dismiss', id: 'problem', value: true });
    await write({ type: 'opened', key: 'goal/change' });
    const before = await write({ type: 'review.visit', id: 'finding-problem' });
    await server.shutdown();
    server = await startServer(paths.dir, { port: server.info.port });
    const pulse = await read('/api/pulse');
    assert.ok(pulse.generation && pulse.generation !== first.generation);
    assert.equal(pulse.reviewId, first.reviewId);
    assert.ok(pulse.rev >= before.rev);
    const after = await read('/api/data');
    assert.equal(after.generation, pulse.generation);
    assert.deepEqual(after.review, before.review);
    const saved = await write({ reviewId: pulse.reviewId, type: 'comment.add', text: 'After restart' });
    assert.ok(saved.rev > pulse.rev);
    await write({ type: 'send' });
    assert.match((await read('/api/wait?timeout=1')).text, /After restart/);
  } finally { await server.shutdown(); fs.rmSync(repo, { recursive: true, force: true }); }
});

test('progressive open and status commands update the live review and media revision', async t => {
  const repo = makeRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const { paths } = createSession({ repo, base: 'main' });
  writeJson(paths.map, digitsMap);
  const { info, shutdown } = await startServer(paths.dir);
  try {
    const cli = async (command, ...args) => (await promisify(execFile)(process.execPath,
      ['bin/patchtour.js', command, paths.dir, ...args], { encoding: 'utf8' })).stdout.trim();
    const get = async route => (await fetch(new URL('api/' + route, info.url))).json();
    const revision = async () => (await get('pulse')).mapRev;
    const initial = await revision();
    assert.match(await cli('open', '--no-open', '--no-wait', '--enriching', 'captures,second-agent'), /Review open at/);
    assert.equal(await cli('status'), 'captures\nsecond-agent');
    assert.notEqual(await revision(), initial);
    const live = (await get('data')).data.meta.enriching;
    assert.deepEqual(live.map(e => e.phase), ['captures', 'second-agent']);
    assert.ok(live.every(e => Number.isFinite(Date.parse(e.startedAt))));
    assert.deepEqual(buildView(loadSession(paths.dir), 'serve').meta.enriching, live);
    assert.equal(Object.hasOwn(buildView(loadSession(paths.dir), 'static').meta, 'enriching'), false);

    await cli('status', 'start', 'runs', 'Verifying', 'receipts');
    await cli('status', 'done', 'captures');
    assert.deepEqual(JSON.parse(await cli('status', '--json')).enriching.map(({ phase, message }) => [phase, message]).sort(),
      [['runs', 'Verifying receipts'], ['second-agent', undefined]]);
    await cli('status', 'clear');
    assert.equal(await cli('status'), 'No active enrichment.');
    assert.equal(Object.hasOwn((await get('data')).data.meta, 'enriching'), false);

    fs.mkdirSync(paths.media, { recursive: true });
    const media = path.join(paths.media, 'receipt.png');
    fs.writeFileSync(media, 'first');
    const before = await revision();
    fs.writeFileSync(media, 'other');
    // Make the timestamp distinct even on filesystems with coarse clock resolution.
    fs.utimesSync(media, new Date(0), new Date(0));
    assert.notEqual(await revision(), before);
  } finally { await shutdown(); }
});

test('live data retains the last valid map during partial writes and loads the completed revision', async t => {
  const repo = makeRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const { paths: p } = createSession({ repo, base: 'main' });
  fs.writeFileSync(p.map, '{');
  const { info, shutdown } = await startServer(p.dir);
  t.after(shutdown);
  const get = async route => {
    const res = await fetch(new URL('api/' + route, info.url));
    assert.equal(res.status, 200);
    return res.json();
  };
  const initial = await get('data');
  assert.equal(initial.data.meta.title, 'Untitled change');
  assert.equal(initial.data.meta.mapUpdating, undefined);
  assert.ok(initial.data.problems.errors.some(e => e.where === 'map.json' && /not valid JSON/.test(e.message)), 'cold startup preserves parse diagnostic');
  writeJson(p.map, digitsMap);
  const valid = await get('data');
  fs.writeFileSync(p.map, '{"title":');
  const broken = await get('data');
  assert.notEqual(broken.mapRev, valid.mapRev);
  assert.equal((await get('pulse')).mapRev, broken.mapRev);
  assert.deepEqual(broken.data, { ...valid.data, meta: { ...valid.data.meta, mapUpdating: true } });
  writeJson(p.map, { ...digitsMap, title: 'Updated title', intents: [{ ...digitsMap.intents[0], after: 'Updated claim' }] });
  const restored = await get('data');
  assert.notEqual(restored.mapRev, broken.mapRev);
  assert.equal(restored.data.meta.mapUpdating, undefined);
  assert.equal(restored.data.meta.title, 'Updated title');
  assert.equal(restored.data.intents[0].after, 'Updated claim');

  // Round transition invalidates cached view so Round 1 map is never paired with Round 2 review state.
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n22\nthree\n');
  updateSession(p.dir, { repo, base: 'main' });
  fs.writeFileSync(p.map, '{"title":');
  const roundBroken = await get('data');
  assert.equal(roundBroken.data.meta.mapUpdating, undefined);
  assert.equal(roundBroken.data.meta.title, 'Untitled change');
  assert.equal(roundBroken.data.delta?.round, 2);
});

test('follow-up wait stays connected after finish until reply, reopen, close, or page exit', async t => {
  const repo = makeRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const { paths: p } = createSession({ repo, base: 'main' });
  writeJson(p.map, digitsMap);
  const { info, shutdown } = await startServer(p.dir, { pulseGraceMs: 120 });
  t.after(shutdown);
  const call = async (method, route, body) => {
    const res = await fetch(new URL(route, info.url), {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };

  // Finish with a question -> feedback directs the agent to reply and wait with --follow-up.
  await call('POST', '/api/op', { type: 'comment.add', kind: 'question', target: { type: 'overall', key: 'overall' }, text: 'Why 2 instead of two?' });
  const beforeFinish = (await call('GET', '/api/review')).body.review;
  await call('POST', '/api/op', { type: 'send', finish: true, decisionDigest: finishDigest(beforeFinish) });
  const done = (await call('GET', '/api/wait?timeout=5')).body;
  assert.equal(done.status, 'finished');
  assert.match(done.text, /patchtour wait <session> --follow-up/);

  // Plain wait still returns delivered immediately, while followUp=1 stays connected.
  assert.equal((await call('GET', '/api/wait?timeout=1')).body.status, 'delivered');
  await call('POST', '/api/reply', { id: 'c1', text: 'Matches the rest of the file.' });
  const followWait = call('GET', '/api/wait?timeout=5&followUp=1');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await call('GET', '/api/pulse')).body.listening, true);

  // Stale round cannot reopen or close a finished review.
  assert.equal((await call('POST', '/api/op', { type: 'reopen', round: 99 })).status, 409);
  assert.equal((await call('POST', '/api/op', { type: 'finish.close', round: 99 })).status, 409);
  assert.equal((await call('POST', '/api/op', { type: 'reply.add', id: 'c1', text: 'Stale', send: true, reopen: true, round: 99 })).status, 409);

  // Replying with reopen:true clears finishedAt and immediately wakes the follow-up waiter.
  const replied = await call('POST', '/api/op', { type: 'reply.add', id: 'c1', text: 'Should we update line 1 too?', send: true, reopen: true, round: 1 });
  assert.equal(replied.status, 200);
  assert.equal(replied.body.review.finishedAt, null);
  const wake = (await followWait).body;
  assert.equal(wake.status, 'open');
  assert.match(wake.text, /New follow-up — Reviewer: Should we update line 1 too\?/);

  // Finish again with no new comments -> explicit All done (finish.close) releases the follow-up waiter.
  const secondBefore = (await call('GET', '/api/review')).body.review;
  await call('POST', '/api/op', { type: 'send', finish: true, decisionDigest: finishDigest(secondBefore) });
  const secondDone = (await call('GET', '/api/wait?timeout=5')).body;
  assert.equal(secondDone.status, 'finished');
  assert.match(secondDone.text, /The review is over\. Summarize the outcome for the user\./);

  const cliWait = new Promise((resolve, reject) => {
    execFile(process.execPath, ['bin/patchtour.js', 'wait', p.dir, '--timeout', '5', '--follow-up'], (err, stdout) => {
      if (err) reject(err); else resolve(stdout);
    });
  });
  for (let i = 0; i < 40 && !(await call('GET', '/api/pulse')).body.listening; i++) await new Promise((r) => setTimeout(r, 15));
  assert.equal((await call('GET', '/api/pulse')).body.listening, true);
  const closed = await call('POST', '/api/op', { type: 'finish.close', round: 1 });
  assert.equal(closed.status, 200);
  assert.ok(closed.body.review.closedAt);
  assert.match(await cliWait, /reviewer ended follow-up/);
  assert.deepEqual((await call('GET', '/api/wait?timeout=1&followUp=1')).body, { status: 'delivered', closed: true, reason: 'closed' });

  // Explicit reopen clears closedAt & finishedAt; a new finish followed by page exit releases followUp=1.
  const reopened = await call('POST', '/api/op', { type: 'reopen', round: 1 });
  assert.equal(reopened.status, 200);
  assert.equal(reopened.body.review.finishedAt, null);
  assert.equal(reopened.body.review.closedAt, null);
  const thirdBefore = (await call('GET', '/api/review')).body.review;
  await call('POST', '/api/op', { type: 'send', finish: true, decisionDigest: finishDigest(thirdBefore) });
  assert.equal((await call('GET', '/api/wait?timeout=5')).body.status, 'finished');
  const exitWait = await call('GET', '/api/wait?timeout=5&followUp=1');
  assert.deepEqual(exitWait.body, { status: 'delivered', closed: true, reason: 'page-closed' });
});
