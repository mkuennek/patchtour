import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { describeLiveTarget, matchLiveTarget } from '../app/live-match.js';
import { validateLive } from '../src/live.js';
import { startServer } from '../src/server.js';
import { createSession, readServerInfo, writeJson } from '../src/session.js';

const cli = fileURLToPath(new URL('../bin/patchtour.js', import.meta.url));
const template = { version: 1, start: 'node server.cjs {port} {data}', data: 'data/seed.json', ready: '/health' };
const fixture = `const fs = require('node:fs'), http = require('node:http'), { gzipSync } = require('node:zlib');
const [port, data] = process.argv.slice(2);
http.createServer(async (req, res) => {
  if (req.url === '/health') return res.end('up');
  if (req.url === '/state') {
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({
      port: Number(port), data, side: process.env.PATCHTOUR_SIDE, tree: process.env.PATCHTOUR_TREE,
      legacySide: process.env.CHANGEMAP_SIDE, legacyTree: process.env.CHANGEMAP_TREE,
      value: fs.readFileSync(data, 'utf8'),
    }));
  }
  if (req.url === '/write?keep=1') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    fs.writeFileSync(data, Buffer.concat(chunks));
    res.setHeader('content-type', 'text/plain');
    return res.end(req.method + ' ' + req.url + ' ' + req.headers.host + ' ' + fs.readFileSync(data, 'utf8'));
  }
  const doc = gzipSync('<!doctype html><html><body>Hello</body></html>');
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip', 'content-length': doc.length,
    'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'; frame-ancestors 'none'; form-action 'self'",
    'referrer-policy': 'no-referrer', 'x-custom': 'unchanged' });
  res.end(doc);
}).listen(Number(port), '127.0.0.1');`;

function session(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-live-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(path.join(repo, 'data'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'server.cjs'), fixture);
  fs.writeFileSync(path.join(repo, 'data/seed.json'), 'old seed');
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'old');
  fs.writeFileSync(path.join(repo, 'data/seed.json'), 'new seed');
  return createSession({ repo, base: 'main', dir: path.join(root, 'session with spaces') }).paths;
}

const request = async (info, action) => {
  const route = action === 'stop-server' ? '/api/stop' : `/api/live/${action}`;
  const options = action === 'status' ? {} : { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } };
  const response = await fetch(new URL(route, info.url), options);
  return { status: response.status, body: await response.json() };
};
const readState = async (url) => (await fetch(`${url}/state`)).json();
const portOf = (url) => Number(new URL(url).port);
const connect = (port) => new Promise((resolve) => {
  const socket = net.connect(port, '127.0.0.1', () => { socket.destroy(); resolve(true); });
  socket.on('error', () => resolve(false));
});
async function eventually(check, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await delay(30);
  }
  assert.fail('condition did not become true');
}
async function assertClosed(...ports) {
  await eventually(async () => (await Promise.all(ports.map(connect))).every((v) => !v));
  for (const port of ports) assert.equal(await connect(port), false, `port ${port} is still listening`);
}

function check(p) {
  // The generated map has no claims yet, so the check exits 1 but still reports live state.
  try { execFileSync(process.execPath, [cli, 'check', p.dir, '--json']); }
  catch (err) { return JSON.parse(err.stdout); }
  assert.fail('unexpectedly valid blank map');
}

test('live recipe validation and registration (no-test does not start a command)', (t) => {
  assert.equal(validateLive(template).cwd, '.');
  for (const [fields, error] of [
    [{ start: 'node server.cjs' }, /--start.*\{port\}/],
    [{ beforeStart: 'node server.cjs {port}' }, /--before-start.*\{data\}/],
    [{ data: undefined }, /--data/],
    [{ cwd: '../elsewhere' }, /--cwd/],
    [{ data: '/tmp/file' }, /--data/],
    [{ ready: '//example.test' }, /--ready/],
    [{ label: '\n' }, /--label/],
  ]) assert.throws(() => validateLive({ ...template, ...fields }), error);
  const p = session(t);
  assert.equal(check(p).live, false);
  assert.equal(check(p).warnings.some((problem) => problem.where === 'live.json'), false);
  const output = execFileSync(process.execPath, [cli, 'live', p.dir, '--start', 'exit 33 # {port} {data}', '--data', 'data/seed.json', '--no-test'], { encoding: 'utf8' });
  assert.match(output, /Registered/);
  assert.equal(fs.existsSync(path.join(p.dir, 'trees/trees.json')), true);
  assert.equal(check(p).live, true);
});

test('live review starts, restarts with separate fresh data, stops explicitly and stops when idle', async (t) => {
  const p = session(t);
  writeJson(p.live, { ...template, label: 'Tiny app' });
  const { info, shutdown } = await startServer(p.dir, { liveIdleMs: 1400 });
  try {
    assert.deepEqual((await request(info, 'status')).body, { state: 'stopped' });
    const data = await (await fetch(new URL('/api/data', info.url))).json();
    assert.deepEqual(data.data.meta.live, { label: 'Tiny app' });
    const [{ body: a }, { body: concurrent }] = await Promise.all([request(info, 'start'), request(info, 'start')]);
    assert.equal(a.state, 'running');
    assert.deepEqual(a, concurrent);
    const before = await readState(a.urls.before), after = await readState(a.urls.after);
    for (const [side, state] of [['before', before], ['after', after]]) {
      assert.equal(state.side, side);
      assert.equal(state.legacySide, side);
      assert.equal(state.tree, path.join(p.dir, 'trees', side));
      assert.equal(state.legacyTree, state.tree);
    }
    assert.equal(before.value, 'new seed');
    assert.equal(after.value, before.value);
    assert.notEqual(before.data, after.data);
    const ports = [before.port, after.port, portOf(a.urls.before), portOf(a.urls.after)];
    assert.equal(new Set(ports).size, 4);

    const page = await fetch(a.urls.after);
    assert.equal(page.headers.get('x-frame-options'), null);
    assert.equal(page.headers.get('content-security-policy'), "default-src 'self'; form-action 'self'");
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(page.headers.get('x-custom'), 'unchanged');
    const html = await page.text();
    assert.match(html, /^<!doctype html>/);
    const script = html.match(/<script src="([^"]+)"><\/script>/)?.[1];
    assert.ok(script);
    assert.match(await (await fetch(a.urls.after + script)).text(), /function liveBridge/);
    const text = await fetch(`${a.urls.after}/write?keep=1`, { method: 'POST', duplex: 'half', body: Readable.from(['new ', 'value']) });
    assert.equal(await text.text(), `POST /write?keep=1 ${new URL(a.urls.after).host} new value`);
    assert.equal((await readState(a.urls.before)).value, before.value);
    assert.equal((await readState(a.urls.after)).value, 'new value');
    assert.equal((await fetch(a.urls.before, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);

    const { body: restarted } = await request(info, 'restart');
    assert.equal(restarted.state, 'running');
    assert.notEqual(restarted.generation, a.generation);
    assert.equal(fs.existsSync(before.data), false);
    const next = await readState(restarted.urls.after), other = await readState(restarted.urls.before);
    assert.notEqual(next.data, after.data);
    assert.equal(next.value, 'new seed');
    assert.equal((await request(info, 'stop')).body.state, 'stopped');
    await assertClosed(...ports, next.port, other.port, ...Object.values(restarted.urls).map(portOf));

    const { body: idle } = await request(info, 'start');
    const idleBefore = await readState(idle.urls.before), idleAfter = await readState(idle.urls.after);
    await delay(800);
    await readState(idle.urls.after);
    await delay(800);
    assert.equal((await request(info, 'status')).body.state, 'running');
    await eventually(async () => (await request(info, 'status')).body.state === 'stopped');
    await assertClosed(idleBefore.port, idleAfter.port, ...Object.values(idle.urls).map(portOf));

    const { body: last } = await request(info, 'start');
    const lastApps = await Promise.all(Object.values(last.urls).map(readState));
    assert.equal((await request(info, 'stop-server')).body.ok, true);
    await assertClosed(portOf(info.url), ...lastApps.map((app) => app.port), ...Object.values(last.urls).map(portOf));
  } finally { await shutdown(); }
});

test('live failure identifies the side that never became ready and keeps its output tail', async (t) => {
  const p = session(t);
  writeJson(p.live, { ...template, beforeStart: 'echo before output; exec sleep 30 # {port} {data}' });
  const { info, shutdown } = await startServer(p.dir, { liveReadyMs: 500 });
  try {
    const { status, body } = await request(info, 'start');
    assert.equal(status, 422);
    assert.match(body.error, /Before did not answer \/health/);
    assert.match(body.output.before, /before output/);
    assert.equal((await request(info, 'status')).body.state, 'error');
  } finally { await shutdown(); }
});

test('process groups are stopped when the review process is killed without a shutdown handler', async (t) => {
  const p = session(t);
  writeJson(p.live, template);
  const server = spawn(process.execPath, [cli, 'serve', p.dir], { stdio: 'ignore' });
  try {
    const info = await eventually(() => readServerInfo(p));
    const { body } = await request(info, 'start');
    const apps = await Promise.all(Object.values(body.urls).map(readState));
    server.kill('SIGKILL');
    await assertClosed(info.port, ...apps.map((a) => a.port), ...Object.values(body.urls).map(portOf));
    await eventually(() => apps.every((a) => !fs.existsSync(a.data)));
  } finally { if (server.exitCode === null && server.signalCode === null) server.kill('SIGTERM'); }
});

// The DOM adapter needs only read access; use small immutable-by-convention element trees.
function el(localName, attrs = {}, textContent = '', children = []) {
  const node = {
    localName, textContent, id: attrs.id, parentElement: null, previousElementSibling: null,
    getAttribute: (key) => attrs[key], hasAttribute: (key) => Object.hasOwn(attrs, key),
    ownerDocument: { getElementById: () => null },
    closest(selector) { return this.localName === 'tr' && selector.includes('tr,') ? this : this.parentElement?.closest(selector) ?? null; },
    querySelector: () => null,
  };
  for (const [i, child] of children.entries()) { child.parentElement = node; child.previousElementSibling = children[i - 1]; }
  if (localName === 'tr') node.cells = children;
  return node;
}
function row(title, id) {
  const button = el('button', { 'aria-label': 'Remove' }, 'Delete');
  return [el('tr', { 'data-id': id }, '', [el('td', {}, title), el('td', {}, '', [button])]), button];
}

test('target descriptions and matches use id, accessible names and the row key rather than order', () => {
  const byId = describeLiveTarget(el('button', { id: 'save' }, 'Save'));
  const renamed = describeLiveTarget(el('button', { id: 'save' }, 'Save changes'));
  assert.equal(matchLiveTarget(byId, [renamed]), renamed);
  const label = describeLiveTarget(el('button', { 'aria-label': 'Details' }, 'Open'));
  const candidate = describeLiveTarget(el('button', { 'aria-label': 'Details' }, 'Show'));
  assert.equal(matchLiveTarget(label, [byId, candidate]), candidate);

  const [butter, deleteButter] = row('Butter', 'b');
  const [rice] = row('Rice', 'r');
  el('tbody', {}, '', [butter, rice]);
  const [otherButter, otherDeleteButter] = row('Butter', 'invalidated-id');
  const [otherRice, otherDeleteRice] = row('Rice', 'r');
  el('tbody', {}, '', [otherRice, otherButter]);
  const want = describeLiveTarget(deleteButter), best = describeLiveTarget(otherDeleteButter), wrong = describeLiveTarget(otherDeleteRice);
  assert.equal(want.row.key, 'Butter');
  assert.notEqual(want.path, best.path);
  assert.equal(matchLiveTarget(want, [wrong, best]), best);
  assert.equal(matchLiveTarget(want, [wrong]), null);
  const blank = describeLiveTarget(el('div'));
  const samePath = describeLiveTarget(el('div'));
  assert.equal(matchLiveTarget(blank, [samePath]), samePath);
  assert.equal(matchLiveTarget(describeLiveTarget(el('button', {}, 'Add item')), [describeLiveTarget(el('button', {}, 'Add'))]), null);
});
