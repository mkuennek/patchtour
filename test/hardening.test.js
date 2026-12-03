import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDiff } from '../src/diff.js';
import { mediaFile, readMedia } from '../src/evidence.js';
import { remapLine } from '../src/session.js';
import { formatFeedback, restoreReview } from '../src/shared.js';
import { analyze } from '../src/model.js';

function mediaFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-media-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'media'));
  return dir;
}

test('malformed run and shot metadata are isolated to their manifests', t => {
  const dir = mediaFixture(t);
  const run = { kind: 'run', command: 'example', after: { output: 'sample', lines: 1, ms: 0, cut: 0, exit: 0 } };
  const records = { good: run, run: { ...run, after: { ...run.after, lines: 'invalid' } }, shot: { kind: 'shots', after: {} } };
  for (const [id, record] of Object.entries(records)) {
    fs.writeFileSync(path.join(dir, 'media', id + '.json'), JSON.stringify({ ...record, id }));
  }
  const { media, problems } = readMedia(dir);
  assert.deepEqual(Object.keys(media), ['good']);
  assert.deepEqual(problems.map(p => p.where), ['media/run.json', 'media/shot.json']);
});

test('media uses the descriptor path when available', { skip: !fs.existsSync('/proc/self/fd') }, t => {
  const dir = mediaFixture(t), target = path.join(dir, 'media', 'x.png');
  fs.writeFileSync(target, 'fixture');
  const calls = t.mock.method(fs, 'lstatSync');
  assert.equal(mediaFile(dir, 'x.png'), target);
  assert.ok(calls.mock.calls.some(call => /^\/proc\/self\/fd\/\d+\/x\.png$/.test(call.arguments[0])));
});

test('media fallback pins the directory when proc descriptors are unavailable', t => {
  const dir = mediaFixture(t);
  const target = path.join(dir, 'media', 'x.png');
  fs.writeFileSync(target, 'fixture');
  const lstat = fs.lstatSync, stat = fs.statSync;
  const unavailable = fn => (name, ...args) => String(name).startsWith('/proc/self/fd') ? undefined : fn(name, ...args);
  t.mock.method(fs, 'statSync', unavailable(stat));
  t.mock.method(fs, 'lstatSync', unavailable(lstat));
  assert.equal(mediaFile(dir, 'x.png'), target);
});

test('a linked asset or linked media root cannot escape the session', t => {
  const dir = mediaFixture(t);
  const other = mediaFixture(t);
  const target = path.join(other, 'media', 'x.png');
  fs.writeFileSync(target, 'fixture');
  fs.symlinkSync(target, path.join(dir, 'media', 'x.png'));
  assert.equal(mediaFile(dir, 'x.png'), null);
  fs.writeFileSync(path.join(dir, 'media', 'shot.json'), JSON.stringify({ kind: 'shots', id: 'shot', after: { file: 'x.png', type: 'png', width: 1, height: 1 } }));
  const read = readMedia(dir);
  assert.equal(read.media.shot, undefined);
  assert.match(read.problems[0].message, /is missing/);
  fs.rmSync(path.join(dir, 'media'), { recursive: true });
  fs.symlinkSync(path.dirname(target), path.join(dir, 'media'));
  assert.equal(mediaFile(dir, 'x.png'), null);
});

test('quoted git paths decode in binary, text, deletion and rename records', () => {
  const name = String.raw`x\t\042\303\251`;
  const header = `diff --git "a/${name}" "b/${name}"\n`;
  for (const body of ['Binary files differ', `--- "a/${name}"\n+++ "b/${name}"`, 'deleted file mode 100644', `rename from source\nrename to "${name}"`]) {
    assert.equal(parseDiff(header + body)[0].path, 'x\t"é');
  }
  const files = parseDiff('diff --git malformed\nBinary files differ');
  assert.ok(analyze({}, files).errors.some(e => e.where === 'diff.patch'));
});

test('both Architecture pane toggles settle comparison after rendering', () => {
  const script = fs.readFileSync(new URL('../app/arch.js', import.meta.url), 'utf8');
  const calls = [];
  const toggle = new Function('app', 'ui', 'window', 'render', 'settleCompare', script + '\nreturn archTogglePane;')(
    { querySelector() {} }, { disclosures: { open: () => true, set() {} } }, {}, () => calls.push('render'), () => calls.push('settle'));
  toggle('outline');
  toggle('inspector');
  assert.deepEqual(calls, ['render', 'settle', 'render', 'settle']);
});

test('Escape closes the active Architecture sheet and focuses its opener', () => {
  const script = fs.readFileSync(new URL('../app/arch.js', import.meta.url), 'utf8');
  const close = new Function('app', 'matchMedia', 'render', script + `
    return sheet => {
      archState.browse = sheet === 'browse';
      archState.tab = sheet === 'details' ? 'details' : 'main';
      return [archUp(), archState.browse, archState.tab];
    };
  `);
  let focused;
  const up = close({ querySelector(selector) { return { focus() { focused = selector; } }; } }, () => ({ matches: false }), () => {});
  for (const sheet of ['browse', 'details']) {
    assert.deepEqual(up(sheet), [null, false, 'main']);
    assert.equal(focused, sheet === 'browse' ? '.arch-browse' : '[data-fk="arch-tab-details"]');
  }
});

test('detached provenance survives restore and delivery', () => {
  const line = { type: 'line', key: 'line:0:0:1', path: 'a.js', side: 'old', line: 12, snippet: 'old text' };
  const target = remapLine(line, [], 1);
  const review = restoreReview({ comments: [{ id: 'c1', kind: 'change', text: 'fix', target, replies: [{ id: 'r2', author: 'reviewer', text: 'still missing' }] }] }, null);
  const [comment] = review.comments;
  assert.deepEqual(comment.target, target);
  for (const delivery of [{ comments: [comment] }, { comments: [], replies: comment.replies }]) {
    assert.match(formatFeedback(review, delivery), /a.js:12 \(original line\) \(written in round 1, line could not be located\)\n    > old text/);
  }
});

test('an updated export recovers a kind-only edit', () => {
  const source = ['shared', 'live-sync'].map(name => fs.readFileSync(new URL('../app/' + name + '.js', import.meta.url), 'utf8')).join('\n');
  const restore = new Function(source + '\nreturn restoreExportReview;')();
  const baseline = { nextId: 2, comments: [{ id: 'c1', kind: 'question', text: 'Why?', replies: [], target: { type: 'overall', key: 'overall' } }] };
  const review = structuredClone(baseline);
  review.comments[0].kind = 'change';
  assert.deepEqual(restore({ review, baseline, revision: 'old' }, baseline, 'new').comments.map(c => c.kind), ['change']);
});

test('a newer export retains embedded feedback and recovers earlier browser comments separately', () => {
  const scripts = ['shared', 'live-sync'].map(name => fs.readFileSync(new URL('../app/' + name + '.js', import.meta.url), 'utf8'));
  const restore = new Function(scripts.join('\n') + '\nreturn restoreExportReview;')();
  const comment = text => ({ id: 'c1', kind: 'note', text, replies: [], target: { type: 'overall', key: 'overall' } });
  const embedded = { nextId: 2, comments: [comment('server')], understood: {} };
  const old = { nextId: 2, comments: [comment('browser')], understood: { goal: true } };
  const result = restore(old, embedded, 'new');
  assert.deepEqual(result.understood, {});
  assert.equal(result.comments[0].text, 'server');
  assert.match(result.comments[1].text, /earlier version.*browser/s);
  assert.notEqual(result.comments[1].id, 'c1');
});
