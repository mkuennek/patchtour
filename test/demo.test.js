import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildBrief, formatBrief } from '../src/brief.js';
import { demoAssets, importDemo, readMedia } from '../src/evidence.js';
import { analyze, buildView, EXPORT_RECORDING_BUDGET } from '../src/model.js';
import { buildExportPage, buildPage } from '../src/page.js';
import { startServer } from '../src/server.js';
import { emptyReview, loadSession, writeJson } from '../src/session.js';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X3y0AAAAASUVORK5CYII=', 'base64');
const webm = Buffer.from('1a45dfa39f4286810142f781', 'hex');
const step = (n, before, after, pointer = null) => ({ n, action: `Action ${n}`, pointer, before, after,
  sees_before: before ? `Before ${n}.` : '', sees_after: after ? `Now ${n}.` : '' });

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-demo-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const from = path.join(root, 'source'), dir = path.join(root, 'session');
  fs.mkdirSync(from); fs.mkdirSync(dir);
  writeJson(path.join(dir, 'skeleton.json'), {});
  fs.writeFileSync(path.join(dir, 'diff.patch'), 'diff --git a/a.js b/a.js\nnew file mode 100644\n--- /dev/null\n+++ b/a.js\n@@ -0,0 +1 @@\n+doIt();\n');
  const map = { title: 'Demo', why: 'Show the change.',
    system: { name: 'App', containers: [{ id: 'app', name: 'App', components: [{ id: 'main', name: 'Main', status: 'added', files: ['a.js'] }] }] },
    intents: [{ id: 'goal', title: 'Show the change', before: 'Old', after: 'New', show: 'play',
      changes: [{ id: 'entry', title: 'Call it', note: 'Calls the entry point.', refs: ['a.js'] }],
      behaviour: [{ when: 'Open', before: 'Old', after: 'New', tested: 'no', seen: 'play' }] }],
    findings: [{ id: 'risk', severity: 'high', title: 'A risk', detail: 'Check the last step.', intent: 'goal', seen: 'play' }],
    tour: [{ id: 'play', title: 'Play the demo', say: 'Look at this.', demo: 'example' }],
  };
  writeJson(path.join(dir, 'map.json'), map);
  fs.writeFileSync(path.join(from, 'frame.png'), png);
  fs.writeFileSync(path.join(from, 'not-an-image.png'), 'text');
  fs.writeFileSync(path.join(from, 'before.webm'), webm);
  const raw = { id: 'take', title: 'An example', viewport: [16, 20], steps: [
    step(1, 'frame.png', 'frame.png'), step(2, null, 'frame.png', [4.5, 12]), step(3, 'frame.png', null, [2, 3]),
  ] };
  const write = (value = raw) => writeJson(path.join(from, 'steps.json'), value);
  write();
  return { dir, from, map, raw, write, read: () => loadSession(dir) };
}

test('reimported demo frames compare by pixels while step actions retain their order', t => {
  const { dir, from, raw, write, read } = fixture(t);
  const proof = () => {
    importDemo(dir, 'example', { from });
    return buildView(read()).proofHashes.play;
  };
  const original = proof();
  fs.appendFileSync(path.join(from, 'frame.png'), 'after IEND');
  assert.equal(proof(), original);
  raw.steps[1].action = 'A different action';
  write();
  assert.notEqual(proof(), original);
});

test('copied incompatible demo takes are isolated on ingest', t => {
  const { dir, from, write } = fixture(t);
  importDemo(dir, 'example', { from });
  write({ id: 'trace', title: 'Trace', steps: [1, 2].map(n => ({ n, action: 'Read', before_text: null, after_text: 'done', sees_after: 'Done.' })) });
  const { demo } = importDemo(dir, 'trace', { from });
  writeJson(path.join(dir, 'media/example@phone.json'), { ...demo, id: 'example@phone', group: 'example', variant: 'phone' });
  const { media, problems } = readMedia(dir);
  assert.deepEqual(Object.keys(media), ['example', 'trace']);
  assert.deepEqual(problems.map(p => p.where), ['media/example@phone.json']);
  assert.deepEqual(buildView(loadSession(dir)).tour[0].exhibit.items, ['example']);
});

for (const writer of ['attach', 'demo', 'run']) test(writer + ' refuses a linked media directory before mutation', async t => {
  const { dir, from } = fixture(t);
  fs.symlinkSync(from, path.join(dir, 'media'));
  const { attachShots, captureRun } = await import('../src/evidence.js');
  const before = fs.readdirSync(from);
  const write = {
    attach: () => attachShots(dir, 'example', { after: path.join(from, 'frame.png') }),
    demo: () => importDemo(dir, 'example', { from }),
    run: () => captureRun(dir, 'example', { argv: ['true'] }),
  };
  await assert.rejects(async () => write[writer](), /media must be a directory/);
  assert.deepEqual(fs.readdirSync(from), before);
});

test('media reads retain the opened object across an asset replacement', async t => {
  const { dir, from } = fixture(t);
  const { demo } = importDemo(dir, 'example', { from });
  const name = demo.steps[0].after.file;
  const { openMediaFile } = await import('../src/evidence.js');
  const fd = openMediaFile(dir, name);
  fs.renameSync(path.join(dir, 'media', name), path.join(dir, 'old.png'));
  fs.writeFileSync(path.join(dir, 'media', name), 'replacement');
  try { assert.deepEqual(fs.readFileSync(fd), png); }
  finally { if (typeof fd === 'number') fs.closeSync(fd); }
});

test('demo import checks frames and schema, stores the real dimensions, and replaces cleanly', (t) => {
  const { dir, from, raw, write } = fixture(t);
  const { demo, file } = importDemo(dir, 'example@phone', { from, label: 'Phone' });
  assert.deepEqual([demo.id, demo.group, demo.variant, demo.label], ['example@phone', 'example', 'phone', 'Phone']);
  assert.deepEqual(demo.viewport, [16, 20]);
  assert.deepEqual([demo.steps[0].before.width, demo.steps[0].before.height], [1, 1]);
  assert.equal(demo.steps[1].before, null);
  assert.equal(demo.steps[2].after, null);
  assert.ok(demo.strip.after[0]);
  assert.equal(demo.strip.after[2], null);
  const { strip, ...legacy } = demo;
  writeJson(file, legacy);
  assert.deepEqual(readMedia(dir).media[demo.id].strip, strip);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).strip, strip, 'older imports get their cuts on first read');
  const video = path.join(dir, 'media', demo.recordings.before.file);
  assert.deepEqual(fs.readFileSync(video), webm);
  assert.equal(readMedia(dir).problems.length, 0);

  for (const [steps, error] of [
    [[step(1, 'frame.png', null)], /at least two/],
    [[raw.steps[0], step(2, null, null)], /at least one side/],
    [[raw.steps[0], step(2, 'missing.png', null)], /step 2 before: missing.png is missing/],
    [[raw.steps[0], step(2, 'not-an-image.png', null)], /not a PNG/],
    [[raw.steps[0], step(2, '../frame.png', null)], /relative file inside/],
    [[raw.steps[0], step(4, 'frame.png', null)], /needs n: 2/],
    [[raw.steps[0], step(2, 'frame.png', null, [16, 1])], /inside the viewport/],
  ]) {
    write({ ...raw, steps });
    assert.throws(() => importDemo(dir, 'example@phone', { from }), error);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), demo, 'a failed import cannot replace the previous take');
  }
  write({ ...raw, title: 'Replacement', steps: [step(1, null, 'frame.png'), step(2, null, 'frame.png')] });
  fs.unlinkSync(path.join(from, 'before.webm'));
  const replacement = importDemo(dir, 'example@phone', { from }).demo;
  assert.equal(replacement.title, 'Replacement');
  assert.ok(replacement.steps.every((s) => s.before === null));
  assert.equal(replacement.recordings.before, null);
  assert.equal(fs.existsSync(video), false);
  fs.unlinkSync(path.join(dir, 'media', replacement.steps[0].after.file));
  assert.match(readMedia(dir).problems[0].message, /is missing; import the demo again/);
});

test('replacement demo actions change the cited case fingerprint', async t => {
  const { dir, from, raw, write, read } = fixture(t);
  const { decisionClaims } = await import('../src/delta.js');
  const fingerprint = () => {
    importDemo(dir, 'example', { from });
    const session = read();
    return decisionClaims(analyze(session.map, session.files, session), session.files).understood['behaviour-goal'];
  };
  const original = fingerprint();
  assert.equal(fingerprint(), original);
  raw.steps[1].action = 'Cancel the order';
  write();
  assert.notEqual(fingerprint(), original);
});

test('demo stops resolve exact and grouped variants, validate one exhibit, and accept show and seen links', (t) => {
  const { dir, from, raw, write, read } = fixture(t);
  importDemo(dir, 'example@phone', { from });
  write({ ...raw, viewport: [1280, 800] });
  importDemo(dir, 'example', { from });
  importDemo(dir, 'unused', { from });
  const session = read();
  const { map, files, media } = session;
  const a = analyze(map, files, session);
  assert.deepEqual(a.errors, []);
  assert.equal(a.intents[0].show, 'play');
  assert.deepEqual(a.tour[0].exhibit, { kind: 'demo', group: 'example', items: ['example', 'example@phone'] });
  assert.deepEqual(a.tour[0].citedBy, [{ intent: 'goal', row: 0 }]);
  assert.deepEqual(a.tour[0].findings, ['risk']);
  assert.ok(a.warnings.some((w) => w.message.includes('"unused" is not shown')));
  const brief = buildBrief(session, a);
  assert.equal(brief.captures.play.kind, 'demo');
  assert.match(formatBrief(brief), /Action 2\n    Before: \(no such step\)\n    Now: +.*\.png/);

  map.tour[0].demo = 'example@phone';
  assert.deepEqual(analyze(map, files, { media }).tour[0].exhibit.items, ['example@phone']);
  map.tour.push({ ...map.tour[0], id: 'multiple', shots: 'example' }, { ...map.tour[0], id: 'wrong', demo: 'run' }, { ...map.tour[0], id: 'bad', demo: [] });
  media.run = { id: 'run', kind: 'run' };
  map.intents[0].show = 'missing';
  const errors = analyze(map, files, { media }).errors;
  assert.deepEqual(errors.map((e) => e.where), ['tour[1]', 'tour[2].demo', 'tour[3].demo', 'intents[0].show']);
  map.intents[0].show = 1;
  assert.match(analyze(map, files, { media }).errors.at(-1).message, /is the id of a tour stop/);
});

test('export always embeds the frames, and budgets the total encoded video payload', (t) => {
  const { dir, from, read } = fixture(t);
  importDemo(dir, 'example', { from });
  importDemo(dir, 'example@phone', { from });
  const base = read();
  const small = buildView(base, 'static');
  assert.match(small.media.example.steps[0].after.src, /^data:image\/png;base64,/);
  assert.deepEqual(small.media.example.strip, base.media.example.strip, 'export reuses the crop coordinates');
  assert.equal(small.media.example.steps[1].before, null);
  assert.equal(small.media.example.recordings.before.src, `data:video/webm;base64,${webm.toString('base64')}`);
  const exportData = { data: small, review: emptyReview() };
  const short = buildExportPage({ data: exportData });
  assert.ok(short.includes(small.media.example.steps[0].after.src));
  assert.ok(short.includes('data:video/webm;base64,'));

  // Even when the videos fit in isolation, do not let them push the actual HTML over the cap.
  const filler = 'x'.repeat(EXPORT_RECORDING_BUDGET - Buffer.byteLength(short) + 5);
  const padded = { data: { ...small, filler }, review: exportData.review };
  const tooLarge = buildPage({ data: padded });
  assert.ok(Buffer.byteLength(tooLarge) > EXPORT_RECORDING_BUDGET);
  const underBudget = buildExportPage({ data: padded });
  assert.ok(Buffer.byteLength(underBudget) <= EXPORT_RECORDING_BUDGET);
  assert.ok(underBudget.includes(small.media.example.steps[0].after.src));
  assert.ok(underBudget.includes('"recordingsOmitted":true'));
  assert.ok(!underBudget.includes('data:video/webm;base64,'));

  // Each recording fits alone, but their combined base64 payload does not.
  for (const id of ['example', 'example@phone']) {
    const video = demoAssets(base.media[id]).find((f) => f.type === 'webm');
    fs.truncateSync(path.join(dir, 'media', video.file), EXPORT_RECORDING_BUDGET / 2);
  }
  const big = buildView(read(), 'static');
  for (const id of ['example', 'example@phone']) {
    assert.equal(big.media[id].recordingsOmitted, true);
    assert.equal(big.media[id].recordings.before, null);
    assert.equal(big.media[id].steps[0].after.src, small.media[id].steps[0].after.src);
  }
  assert.match(buildView(read()).media.example.recordings.before.src, /^media\/example\.demo-/);
});

test('text demos preserve output and optional full logs, and share the same tour links', async (t) => {
  const { dir, from, write, read } = fixture(t);
  const before = '  one\t \r\n\r\n  two  \r\n';
  const lines = ['x'.repeat(401), ...Array.from({ length: 13 }, (_, i) => `Line ${i}`)];
  const capture = { id: 'take', title: 'Run reminders', steps: [
    { n: 1, action: 'Run the job', before_text: before, after_text: lines.join('\n'), sees_before: 'One sent.', sees_after: 'Two sent.' },
    { n: 2, action: 'Read the inbox', before_text: null, after_text: '', sees_after: 'The inbox was read.' },
  ] };
  const log = `${lines.join('\r\n')}\r\n`;
  write(capture);
  fs.writeFileSync(path.join(from, 'after.log'), log);
  const { demo, file } = importDemo(dir, 'example', { from });
  assert.equal(demo.kind, 'demo');
  assert.equal(demo.frames, 'text');
  assert.equal(demo.viewport, undefined);
  assert.equal(demo.steps[0].before_text, before);
  const clipped = demo.steps[0].after_text.split('\n');
  assert.deepEqual([clipped.length, clipped[0], clipped.at(-1)], [12, `${'x'.repeat(399)}…`, '… [3 more lines cut]']);
  assert.equal(demo.steps[1].before_text, null);
  assert.equal(demo.steps[1].after_text, '');
  assert.equal(demo.transcripts.before, null);
  const stored = path.join(dir, 'media', demo.transcripts.after.file);
  assert.equal(fs.readFileSync(stored, 'utf8'), log);
  for (const [steps, error] of [
    [[capture.steps[0]], /at least two/],
    [[capture.steps[0], step(2, 'frame.png', null)], /cannot mix/],
    [[{ ...capture.steps[0], before: null }, capture.steps[1]], /cannot mix/],
    [[capture.steps[0], { ...capture.steps[1], after_text: [] }], /after_text: give captured text or null/],
    [[capture.steps[0], { ...capture.steps[1], after_text: undefined }], /after_text: give captured text or null/],
    [[capture.steps[0], { ...capture.steps[1], after_text: null }], /at least one side/],
    [[capture.steps[0], { ...capture.steps[1], sees_after: ' ' }], /give sees_after/],
    [[capture.steps[0], { ...capture.steps[1], n: 3 }], /needs n: 2/],
  ]) {
    write({ ...capture, steps });
    assert.throws(() => importDemo(dir, 'example', { from }), error);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), demo);
  }
  write(capture);
  importDemo(dir, 'unused', { from });
  const session = read();
  const a = analyze(session.map, session.files, session);
  assert.deepEqual(a.errors, []);
  assert.equal(a.intents[0].show, 'play');
  assert.equal(a.tour[0].exhibit.frames, 'text');
  assert.deepEqual(a.tour[0].citedBy, [{ intent: 'goal', row: 0 }]);
  assert.deepEqual(a.tour[0].findings, ['risk']);
  assert.ok(a.warnings.some((w) => w.message.includes('"unused" is not shown')));
  const brief = buildBrief(session, a);
  assert.equal(brief.captures.play.items[0].transcripts.after, stored);
  assert.match(formatBrief(brief), /Trace: Run reminders[\s\S]*one\t [\s\S]*\(no such step\)/);
  const src = buildView(session, 'static').media.example.transcripts.after.src;
  assert.equal(await (await fetch(src)).text(), log);
  const { info, shutdown } = await startServer(dir);
  t.after(shutdown);
  const response = await fetch(`${info.url}media/${demo.transcripts.after.file}`);
  assert.match(response.headers.get('content-type'), /^text\/plain/);
  assert.equal(await response.text(), log);
  fs.unlinkSync(path.join(from, 'after.log'));
  const replacement = importDemo(dir, 'example', { from }).demo;
  assert.equal(replacement.transcripts.after, null);
  assert.equal(fs.existsSync(stored), false);
});

test('trace import notes and check warns about plain words per step and side, not the real lines', (t) => {
  const { dir, from, map, write } = fixture(t);
  map.terms = [{ term: 'credit note', means: 'what lowers the amount owed' }];
  writeJson(path.join(dir, 'map.json'), map);
  write({ id: 'take', title: 'Run reminders', steps: [
    { n: 1, action: 'Run `send`', before_text: 'job --mail', after_text: 'job --send',
      sees_before: 'The job calls send_mail().', sees_after: 'The job finds 2 CREDIT NOTES.' },
    { n: 2, action: 'The job ends', before_text: 'send_mail()', after_text: 'credits.json',
      sees_before: 'The job sends 3 reminders.', sees_after: 'The job sends 2 reminders.' },
  ] });
  const cli = fileURLToPath(new URL('../bin/patchtour.js', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  const imported = run('demo', dir, 'example', '--from', from);
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(JSON.parse(imported.stdout).steps, 2);
  const checked = run('check', dir, '--json');
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  const { errors, warnings } = JSON.parse(checked.stdout);
  assert.deepEqual(errors, []);
  const traceWarnings = warnings.filter((w) => w.where.startsWith('media/example.json step '));
  assert.deepEqual(traceWarnings.map(({ where }) => where), ['action', 'sees_before', 'sees_after'].map((field) => `media/example.json step 1 ${field}`));
  assert.match(traceWarnings[0].message, /without backticks/);
  assert.match(traceWarnings[1].message, /reads like code/);
  assert.match(traceWarnings[2].message, /uses "credit note"/);
  assert.deepEqual(imported.stderr.trimEnd().split('\n'), traceWarnings.map(({ where, message }) => `note     ${where}: ${message}`));
});

test('an asynchronous media read error closes only the affected response', async t => {
  const { dir, from } = fixture(t);
  const { demo } = importDemo(dir, 'example', { from });
  const messages = [];
  const server = await startServer(dir, { log: message => messages.push(message) });
  t.after(server.shutdown);
  const createStream = fs.createReadStream;
  t.mock.method(fs, 'createReadStream', (file, options) => {
    const stream = createStream(file, options);
    process.nextTick(() => stream.destroy(new Error('simulated read failure')));
    return stream;
  });
  await assert.rejects(async () => {
    const response = await fetch(new URL('media/' + demo.recordings.before.file, server.info.url), { signal: AbortSignal.timeout(2000) });
    await response.arrayBuffer();
  });
  const pulse = await fetch(new URL('api/pulse', server.info.url));
  assert.equal(pulse.status, 200);
  assert.ok(messages.some(m => m.includes('simulated read failure')));
});

test('server serves captured recordings with their video type and byte ranges', async (t) => {
  const { dir, from } = fixture(t);
  const { demo } = importDemo(dir, 'example', { from });
  const { info, shutdown } = await startServer(dir);
  t.after(shutdown);
  const res = await fetch(`${info.url}media/${demo.recordings.before.file}`, { headers: { range: 'bytes=2-5' } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-type'), 'video/webm');
  assert.equal(res.headers.get('content-range'), `bytes 2-5/${webm.length}`);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), webm.subarray(2, 6));
});
