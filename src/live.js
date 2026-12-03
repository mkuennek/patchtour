// A live recipe is separate from the captured proof. Only its label goes into the page.
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { cleanOutput, ensureTrees, SIDES } from './evidence.js';
import { makeProxy } from './live-proxy.js';

const LOOPBACK = '127.0.0.1';
const urlOf = (port) => `http://${LOOPBACK}:${port}`;
const sideName = (side) => side === 'before' ? 'Before' : 'Now';

function relative(value, field) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f]/.test(value) || path.isAbsolute(value)
    || /^[a-z]:/i.test(value) || value.includes('\\') || value.split('/').includes('..')) {
    throw new Error(`${field} must be a relative path inside the tree`);
  }
  return value;
}

export function validateLive(raw) {
  if (!raw || raw.version !== 1) throw new Error('live.json must be a version 1 recipe');
  const { start, beforeStart, cwd = '.', data, ready = '/', label } = raw;
  for (const [flag, command] of [['--start', start], ...(beforeStart === undefined ? [] : [['--before-start', beforeStart]])]) {
    if (typeof command !== 'string' || !command.includes('{port}')) throw new Error(`${flag} needs a command with {port}`);
    if (command.includes('{data}') !== (data !== undefined)) throw new Error(`${flag}: give --data and use {data} together`);
  }
  relative(cwd, '--cwd');
  if (data !== undefined) relative(data, '--data');
  if (typeof ready !== 'string' || !/^\/(?!\/)[^\s\\#]*$/.test(ready)) throw new Error('--ready must be a path on this app, such as /health');
  if (label !== undefined && (typeof label !== 'string' || !label.trim() || /[\x00-\x1f]/.test(label) || label.length > 120)) throw new Error('--label must be one line, up to 120 characters');
  return { version: 1, start, ...(beforeStart === undefined ? {} : { beforeStart }), cwd, ...(data === undefined ? {} : { data }), ready, ...(label === undefined ? {} : { label }) };
}

export function readLive(file) {
  try { return { recipe: validateLive(JSON.parse(fs.readFileSync(file, 'utf8'))) }; }
  catch (err) { return err.code === 'ENOENT' ? {} : { error: `Could not read live.json: ${err.message}` }; }
}

function treePath(tree, relativePath, directory, flag) {
  try {
    const root = fs.realpathSync(tree), resolved = fs.realpathSync(path.join(root, relativePath));
    const stat = fs.statSync(resolved);
    if ((resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) || !(directory ? stat.isDirectory() : stat.isFile())) throw new Error();
    return resolved;
  } catch { throw new Error(`${flag}: ${relativePath} must be ${directory ? 'a directory' : 'a file'} inside the tree`); }
}

export function liveTrees(dir, recipe) {
  const trees = ensureTrees(dir);
  const cwd = Object.fromEntries(SIDES.map((side) => [side, treePath(trees[side], recipe.cwd, true, `--cwd (${sideName(side)})`)]));
  // Always seed both sides from the same captured file in Now. A start never writes it.
  const seed = recipe.data === undefined ? null : treePath(trees.after, recipe.data, false, '--data (Now)');
  return { trees, cwd, seed };
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const error = (err) => { server.off('listening', ready); reject(err); };
    const ready = () => { server.off('error', error); resolve(server.address().port); };
    server.once('error', error).once('listening', ready).listen(port, LOOPBACK);
  });
}

// Normally the OS chooses ephemeral ports. A bounded range is useful for local QA.
async function listenFree(server) {
  const range = /^(\d+)-(\d+)$/.exec(process.env.PATCHTOUR_LIVE_PORTS ?? '');
  if (!range) return listen(server, 0);
  const first = Number(range[1]), last = Number(range[2]);
  if (first < 1 || last > 65535 || first > last) throw new Error('Invalid PATCHTOUR_LIVE_PORTS range');
  for (let port = first; port <= last; port++) {
    try { return await listen(server, port); } catch (err) { if (err.code !== 'EADDRINUSE') throw err; }
  }
  throw new Error('No free port in PATCHTOUR_LIVE_PORTS');
}

function close(server) {
  if (!server) return Promise.resolve();
  return new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections?.();
  });
}

function probe(port, ready, signal) {
  return new Promise((resolve) => {
    const req = http.get(`${urlOf(port)}${ready}`, { signal, agent: false }, (res) => {
      const ok = res.statusCode >= 200 && res.statusCode < 400;
      res.destroy();
      resolve(ok);
    });
    const timer = setTimeout(() => req.destroy(), 650);
    req.on('error', () => resolve(false));
    req.on('close', () => { clearTimeout(timer); resolve(false); });
  });
}

function runSide(command, cwd, side, tree, port, dataDir) {
  const child = fork(new URL('./live-child.js', import.meta.url), [], { silent: true, execArgv: [] });
  const app = { child, port, tail: '', exited: false };
  const log = (chunk) => { app.tail = (app.tail + chunk).slice(-16_000); };
  child.stdout.on('data', log);
  child.stderr.on('data', log);
  app.closed = new Promise((resolve) => {
    // On some Node versions the fork's `close` never follows a parent-side IPC disconnect.
    const done = () => { app.exited = true; resolve(); app.onExit?.(); };
    child.once('exit', done);
    child.once('error', (err) => { log(err.message); done(); });
  });
  child.send({ command, cwd, side, tree, dataDir }, (err) => { if (err) log(err.message); });
  return app;
}

export function liveManager({ dir, recipe: getRecipe, readyMs = 25_000, idleMs = 15 * 60_000, proxies = true, origins = () => [] }) {
  let active = null, queue = Promise.resolve(), state = { state: 'stopped' }, requested = null;
  const serial = (fn) => {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  };
  const release = async (run) => {
    if (!run) return;
    clearTimeout(run.idle);
    run.abort.abort();
    if (active === run) active = null;
    const work = Object.values(run.apps).map((app) => {
      if (app.child.connected) app.child.disconnect();
      return Promise.all([app.closed, close(app.proxy)]);
    });
    await Promise.all([...work, ...run.reservations.map(close)]);
    if (run.tmp) fs.rmSync(run.tmp, { force: true, recursive: true });
  };
  const outputOf = (run) => Object.fromEntries(Object.entries(run.apps).map(([side, app]) => [side, cleanOutput(app.tail).output.split('\n').slice(-12).join('\n')]));
  const stop = () => {
    requested?.abort();
    active?.abort.abort();
    return serial(async () => { await release(active); return (state = { state: 'stopped' }); });
  };
  const start = ({ restart = false } = {}) => {
    if (!restart && requested && !requested.signal.aborted) return requested.result;
    if (restart) { requested?.abort(); active?.abort.abort(); }
    const abort = new AbortController();
    requested = abort;
    abort.result = serial(async () => {
      if (abort.signal.aborted) return state;
      if (!restart && active && state.state === 'running' && !active.abort.signal.aborted) return state;
      await release(active);
      if (abort.signal.aborted) return state;
      const run = { abort, apps: {}, reservations: [] };
      const { signal } = abort;
      active = run;
      state = { state: 'starting' };
      const touch = () => {
        if (active !== run || signal.aborted || state.state !== 'running') return;
        clearTimeout(run.idle);
        run.idle = setTimeout(stop, idleMs).unref();
      };
      try {
        const recipe = getRecipe();
        const { trees, cwd, seed } = liveTrees(dir, recipe);
        if (seed) run.tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-live-'));
        const ports = [];
        for (const side of SIDES) {
          const reservation = net.createServer((socket) => socket.destroy());
          run.reservations.push(reservation);
          ports.push(await listenFree(reservation));
        }
        await Promise.all(run.reservations.map(close));
        run.reservations = [];
        signal.throwIfAborted();
        const drafts = seed ? Object.fromEntries(SIDES.map((side) => {
          const dataDir = fs.mkdirSync(path.join(run.tmp, side), { recursive: true });
          const file = path.join(dataDir, 'data' + path.extname(seed));
          fs.copyFileSync(seed, file);
          fs.chmodSync(file, 0o600);
          return [side, { file, dataDir }];
        })) : {};
        SIDES.forEach((side, i) => {
          let command = (side === 'before' ? recipe.beforeStart ?? recipe.start : recipe.start).replaceAll('{port}', String(ports[i]));
          const draft = drafts[side];
          // The placeholder is a shell word; authors need not add quoting around it.
          if (draft) command = command.replaceAll('{data}', () => `'${draft.file.replaceAll("'", "'\\''")}'`);
          run.apps[side] = runSide(command, cwd[side], side, trees[side], ports[i], draft?.dataDir);
        });
        const deadline = Date.now() + readyMs;
        await Promise.all(SIDES.map(async (side) => {
          const app = run.apps[side];
          while (Date.now() < deadline) {
            signal.throwIfAborted();
            if (app.exited) throw new Error(`${sideName(side)} stopped before it was ready.`);
            if (await probe(app.port, recipe.ready, signal)) return;
            await delay(100, undefined, { signal });
          }
          throw new Error(`${sideName(side)} did not answer ${recipe.ready} within ${readyMs / 1000} seconds.`);
        }));
        for (const side of SIDES) if (proxies) {
          const app = run.apps[side];
          app.proxy = makeProxy(app.port, { origins: origins(), touch });
          app.proxyPort = await listenFree(app.proxy);
        }
        signal.throwIfAborted();
        for (const side of SIDES) {
          const app = run.apps[side];
          if (app.exited) throw new Error(`${sideName(side)} stopped before it was ready.`);
          app.onExit = () => {
            if (active !== run || signal.aborted) return;
            const error = { state: 'error', error: `${sideName(side)} stopped unexpectedly.`, output: outputOf(run) };
            serial(async () => { if (active === run) { await release(run); state = error; } });
          };
        }
        state = { state: 'running', generation: randomUUID(), urls: Object.fromEntries(SIDES.map((side) => [side, urlOf(run.apps[side].proxyPort ?? run.apps[side].port)])) };
        touch();
      } catch (err) {
        const failure = signal.aborted ? { state: 'stopped' } : { state: 'error', error: err.message, output: outputOf(run) };
        await release(run);
        state = failure;
      }
      return state;
    }).finally(() => { if (requested === abort) requested = null; });
    return abort.result;
  };
  return { start, stop, status: () => state };
}
