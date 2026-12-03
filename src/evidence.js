// Captured evidence: the code before and after the change as two plain directories, runs of
// the same command in both, and screenshots and demos the agent took. The tool captures; the
// agent never types what a run printed.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDiff } from './diff.js';
import { applyCapturedPatch } from './git.js';
import { DEMO_CUT_VERSION, VIEW_VERSION, decodePng, demoCuts, shotView } from './pixels.js';
import { paths, writeJson } from './session.js';
import { traceCopyWarnings } from './shared.js';

export const RUN_ID = /^[A-Za-z0-9._-]+$/;
export const SHOT_ID = /^[A-Za-z0-9._-]+(?:@[A-Za-z0-9._-]+)?$/;
export const SIDES = ['before', 'after'];
const MAX_LINES = 200;
const HEAD_LINES = 140;
const MAX_LINE_CHARS = 400;
const MAX_BYTES = 4 * 1024 * 1024;
const TAIL_BYTES = 256 * 1024;
export const TREE_PLACEHOLDER = '<tree>';

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const mediaDir = (dir) => path.join(paths(dir).dir, 'media');
const treesDir = (dir) => path.join(paths(dir).dir, 'trees');

// All callbacks are synchronous. A usable descriptor path anchors child lookups.
// Without one, chdir pins the verified directory until the callback returns.
function withMediaRoot(dir, create, action) {
  const root = mediaDir(dir);
  if (create) {
    try { fs.mkdirSync(root); } catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  const stat = fs.lstatSync(root, { throwIfNoEntry: false });
  if (!stat && !create) return null;
  const invalid = () => new Error('media must be a directory inside the session');
  if (!stat?.isDirectory()) throw invalid();
  if (fs.existsSync('/proc/self/fd')) {
    const fd = fs.openSync(root, fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW);
    try {
      const anchor = `/proc/self/fd/${fd}`;
      let pinned;
      try { pinned = fs.statSync(anchor, { throwIfNoEntry: false }); }
      catch (err) { if (!['EACCES', 'EPERM', 'ENOTDIR'].includes(err.code)) throw err; }
      if (pinned) {
        if (pinned.dev !== stat.dev || pinned.ino !== stat.ino) throw invalid();
        return action(anchor);
      }
    } finally { fs.closeSync(fd); }
  }
  const previous = process.cwd();
  process.chdir(root);
  try {
    const pinned = fs.statSync('.');
    if (pinned.dev !== stat.dev || pinned.ino !== stat.ino) throw invalid();
    return action('.');
  } finally { process.chdir(previous); }
}

function openRegular(root, name) {
  const file = path.join(root, name);
  const before = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!before?.isFile()) return null;
  const fd = fs.openSync(file, fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (stat.isFile() && before.dev === stat.dev && before.ino === stat.ino) return fd;
  } catch (err) { fs.closeSync(fd); throw err; }
  fs.closeSync(fd);
  return null;
}

function readRegular(root, name) {
  const fd = openRegular(root, name);
  if (fd === null) throw new Error('must be a regular file inside the media directory');
  try { return fs.readFileSync(fd); } finally { fs.closeSync(fd); }
}

function publish(root, name, data) {
  const temp = path.join(root, crypto.randomUUID() + '.tmp');
  const fd = fs.openSync(temp, 'wx');
  try {
    try { fs.writeFileSync(fd, data); } finally { fs.closeSync(fd); }
    fs.renameSync(temp, path.join(root, name));
  } finally { fs.rmSync(temp, { force: true }); }
}

function publishManifest(root, name, record) {
  publish(root, name, JSON.stringify(record, null, 2) + '\n');
}

// ---------- before and after trees ----------

// `before` is the base commit, from `git archive`; `after` is `before` with the captured
// patch applied, which is exactly what was reviewed, uncommitted work included. Nothing is
// written into the reviewed repository. Rebuilt only when the base or the patch changed.
export function ensureTrees(dir, { fresh = false } = {}) {
  const p = paths(dir);
  if (!fs.existsSync(p.skeleton) || !fs.existsSync(p.patch)) throw new Error(`${p.dir} is not a Patchtour session (run \`patchtour new\` first)`);
  const skeleton = readJson(p.skeleton);
  const patch = fs.readFileSync(p.patch);
  const root = treesDir(dir);
  const out = { before: path.join(root, 'before'), after: path.join(root, 'after') };
  const stampFile = path.join(root, 'trees.json');
  const want = { baseSha: skeleton.baseSha, patch: crypto.createHash('sha256').update(patch).digest('hex') };
  if (!fresh && fs.existsSync(stampFile) && fs.existsSync(out.before) && fs.existsSync(out.after)) {
    try {
      const have = readJson(stampFile);
      if (have.baseSha === want.baseSha && have.patch === want.patch) return { ...out, built: false };
    } catch { /* rebuild */ }
  }

  const repo = skeleton.root;
  if (!repo || !fs.existsSync(repo)) throw new Error(`the repository named in skeleton.json ("root": ${JSON.stringify(repo)}) does not exist; point "root" at a clone that contains commit ${skeleton.baseSha}`);
  const binary = parseDiff(patch.toString('utf8')).filter((f) => f.binary).map((f) => f.path);
  if (binary.length) {
    throw new Error(`the change has binary files (${binary.join(', ')}) and diff.patch does not carry their content, so the after tree cannot be built from it. `
      + 'Capture what does not need them: build both versions yourself from the repository, take the screenshots there and store them with `patchtour attach`.');
  }

  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(out.before, { recursive: true });
  try {
    let tar;
    try {
      tar = execFileSync('git', ['-C', repo, 'archive', '--format=tar', skeleton.baseSha], { maxBuffer: 2 * 1024 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      throw new Error(`git archive ${skeleton.baseSha} failed in ${repo}: ${String(err.stderr || err.message).trim()}`);
    }
    execFileSync('tar', ['-xf', '-', '-C', out.before], { input: tar, stdio: ['pipe', 'ignore', 'pipe'] });
    fs.cpSync(out.before, out.after, { recursive: true, verbatimSymlinks: true });
    if (patch.length) {
      try {
        applyCapturedPatch(out.after, patch);
      } catch (err) {
        throw new Error(`diff.patch does not apply to ${skeleton.baseSha}: ${String(err.stderr || err.message).trim()}\n`
          + 'The session no longer matches the repository. Check that "root" in skeleton.json is the repository the change was captured from, or capture the change again with `patchtour new`.');
      }
    }
  } catch (err) {
    fs.rmSync(root, { recursive: true, force: true });
    throw err;
  }
  writeJson(stampFile, { ...want, builtAt: new Date().toISOString() });
  return { ...out, built: true };
}

// ---------- captured runs ----------

const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

// What a terminal would show: no colour codes, a carriage return overwrites its line, tree
// paths become one placeholder so both sides line up, and long output keeps its head and tail.
export function cleanOutput(raw, replace = []) {
  let text = String(raw).replace(ANSI, '').replace(/\r\n/g, '\n');
  const pairs = [...replace].filter(([from]) => from).sort((a, b) => b[0].length - a[0].length);
  for (const [from, to] of pairs) text = text.split(from).join(to);
  let lines = text.split('\n').map((line) => {
    const visible = line.includes('\r') ? line.split('\r').filter(Boolean).pop() ?? '' : line;
    const plain = visible.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
    return plain.length > MAX_LINE_CHARS ? `${plain.slice(0, MAX_LINE_CHARS)}…` : plain;
  });
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const total = lines.length;
  let cut = 0;
  if (total > MAX_LINES) {
    const tail = MAX_LINES - HEAD_LINES;
    cut = total - HEAD_LINES - tail;
    lines = [...lines.slice(0, HEAD_LINES), `[patchtour: ${cut} lines cut]`, ...lines.slice(total - tail)];
  }
  return { output: lines.join('\n'), lines: total, cut };
}

function realOrSame(p) {
  try { return fs.realpathSync(p); } catch { return p; }
}

function runSide({ argv, cwd, env, timeoutMs }) {
  return new Promise((resolve) => {
    const started = process.hrtime.bigint();
    // One stream, in the order the process wrote it: stderr joins stdout at the descriptor.
    const args = argv.length === 1 ? ['-c', `exec 2>&1\n${argv[0]}`] : ['-c', 'exec 2>&1; exec "$@"', 'sh', ...argv];
    const child = spawn('/bin/sh', args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let head = [], headBytes = 0, tail = Buffer.alloc(0), overflow = false;
    let timedOut = false, exit = null, signal = null, done = false;
    const take = (chunk) => {
      if (timedOut) return; // nothing printed after the deadline counts
      if (!overflow && headBytes + chunk.length <= MAX_BYTES) { head.push(chunk); headBytes += chunk.length; return; }
      overflow = true;
      tail = Buffer.concat([tail, chunk]);
      if (tail.length > TAIL_BYTES) tail = tail.subarray(tail.length - TAIL_BYTES);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const killGroup = (sig) => { try { process.kill(-child.pid, sig); } catch { /* gone */ } };
    // At the deadline the whole process group stops at once, so nothing runs on after it.
    const timer = setTimeout(() => { timedOut = true; killGroup('SIGKILL'); }, timeoutMs);
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      killGroup('SIGKILL'); // whatever the command left running in the background
      const ms = Number((process.hrtime.bigint() - started) / 1_000_000n);
      const text = Buffer.concat(head).toString('utf8') + (overflow ? `\n[patchtour: output too long, the middle was dropped]\n${tail.toString('utf8')}` : '');
      resolve({ exit, signal, timedOut, ms, text });
    };
    child.on('error', (err) => { take(Buffer.from(`patchtour: could not start the command: ${err.message}\n`)); finish(); });
    child.on('exit', (code, sig) => {
      exit = code; signal = sig;
      // Give the pipes a moment to drain; a background process holding them is not waited for.
      setTimeout(finish, 500).unref();
    });
    child.on('close', finish);
  });
}

const shellQuote = (s) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

// Run the same command in both trees and store what each side printed.
export async function captureRun(dir, id, { argv, cwd = '.', timeout = 60, env = {}, only = null, fresh = false, log = () => {} }) {
  if (!RUN_ID.test(String(id))) throw new Error(`run id "${id}" may only contain letters, digits, ".", "-" and "_"`);
  if (!argv || !argv.length) throw new Error('give the command after --, for example: patchtour run <session> list -- npm test');
  if (only && !SIDES.includes(only)) throw new Error('--only takes before or after');
  if (path.isAbsolute(cwd) || path.normalize(cwd).split(path.sep).includes('..')) throw new Error('--cwd is a directory inside the trees, relative to their root');
  const seconds = Number(timeout);
  if (!(seconds > 0)) throw new Error('--timeout takes a number of seconds');
  const existing = readMedia(dir, { forWrite: true }).media[id];
  if (existing && existing.kind !== 'run') throw new Error(`"${id}" is already a ${existing.kind === 'shots' ? 'screenshot' : 'demo'}; choose another id`);

  const trees = ensureTrees(dir, { fresh });
  const replace = [];
  for (const side of SIDES) for (const p of new Set([trees[side], realOrSame(trees[side])])) replace.push([p, TREE_PLACEHOLDER]);
  if (os.homedir() && os.homedir() !== '/') replace.push([os.homedir(), '~']);
  const capture = {
    kind: 'run', id, command: argv.length === 1 ? argv[0] : argv.map(shellQuote).join(' '), cwd: cwd === '.' ? null : cwd,
    env: Object.keys(env).length ? env : null, timeout: seconds, only, capturedAt: new Date().toISOString(), before: null, after: null,
  };
  for (const side of SIDES) {
    if (only && only !== side) continue;
    const where = path.join(trees[side], cwd);
    if (!fs.existsSync(where) || !fs.statSync(where).isDirectory()) {
      capture[side] = { exit: null, signal: null, timedOut: false, ms: 0, missing: true, ...cleanOutput(`patchtour: the directory ${cwd} does not exist on this side`) };
      continue;
    }
    log(`${side}: running in ${where}`);
    const res = await runSide({ argv, cwd: where, env: { ...process.env, ...env, PATCHTOUR_SIDE: side, PATCHTOUR_TREE: trees[side] }, timeoutMs: seconds * 1000 });
    capture[side] = { exit: res.exit, signal: res.signal, timedOut: res.timedOut, ms: res.ms, ...cleanOutput(res.text, replace) };
  }
  const file = path.join(mediaDir(dir), `${id}.json`);
  withMediaRoot(dir, true, root => publishManifest(root, `${id}.json`, capture));
  return { file, capture };
}

// ---------- screenshots ----------

// Pixel size and type from the file's own header: png, jpeg, webp.
export function imageInfo(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a && buf.toString('latin1', 12, 16) === 'IHDR') {
    return { type: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: 'jpeg', width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      i += 2 + len;
    }
    return null;
  }
  if (buf.length >= 30 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = buf.toString('latin1', 12, 16);
    if (chunk === 'VP8 ') return { type: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const b = buf.subarray(21, 25);
      return { type: 'webp', width: 1 + (((b[1] & 0x3f) << 8) | b[0]), height: 1 + (((b[3] & 0x0f) << 10) | (b[2] << 2) | ((b[1] & 0xc0) >> 6)) };
    }
    if (chunk === 'VP8X') return { type: 'webp', width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  }
  return null;
}

const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };
export const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', webm: 'video/webm', mp4: 'video/mp4', log: 'text/plain;charset=utf-8' };

// Store screenshots the agent took of the old and the new code. `list@phone` is the screen
// "list" at another width: the attachments of one screen form a group the app switches between.
// "x,y,width,height" in the pixels of the Now image (the Before image for a removed screen).
function parseLook(text, size) {
  const n = String(text).split(',').map((v) => Number(v.trim()));
  if (n.length !== 4 || n.some((v) => !Number.isInteger(v) || v < 0) || !n[2] || !n[3]) throw new Error('--look takes x,y,width,height in whole pixels of the Now image, for example --look 200,150,600,300');
  const [x, y, width, height] = n;
  if (size && (x + width > size.width || y + height > size.height)) throw new Error(`--look ${text} does not fit the ${size.width}x${size.height} image`);
  return { x, y, width, height };
}

export function attachShots(dir, id, { before = null, after = null, label = null, look = null }) {
  if (!SHOT_ID.test(String(id))) throw new Error(`screenshot id "${id}" may only contain letters, digits, ".", "-" and "_", with one "@" before the variant (list@phone)`);
  const existing = readMedia(dir, { forWrite: true }).media[id];
  // Only --look: point an existing attachment at the part of the screen that shows the change.
  if (!before && !after && look && existing && existing.kind === 'shots') {
    existing.look = parseLook(look, existing.after ?? existing.before);
    const file = path.join(mediaDir(dir), `${id}.json`);
    withMediaRoot(dir, true, root => publishManifest(root, `${id}.json`, existing));
    return { file, shot: existing };
  }
  if (!before && !after) throw new Error('give --before <image>, --after <image> or both (a new screen has no before, a removed one no after)');
  if (existing && existing.kind !== 'shots') throw new Error(`"${id}" is already a ${existing.kind === 'run' ? 'captured run' : 'demo'}; choose another id`);
  const [group, variant = null] = String(id).split('@');
  const shot = { kind: 'shots', id, group, variant, label: label || null, capturedAt: new Date().toISOString(), before: null, after: null };
  const files = {};
  for (const side of SIDES) {
    const src = side === 'before' ? before : after;
    if (!src) continue;
    if (!fs.existsSync(src)) throw new Error(`${src} does not exist`);
    const buf = fs.readFileSync(src);
    const info = imageInfo(buf);
    if (!info || !info.width || !info.height) throw new Error(`${src} is not a png, jpeg or webp image`);
    files[side] = { name: `${id}.${side}.${EXT[info.type]}`, buf };
    shot[side] = { file: files[side].name, type: info.type, width: info.width, height: info.height, bytes: buf.length };
  }
  // How the app shows the pair legibly: the margins both sides share trimmed, the regions that differ boxed.
  shot.view = shotView(files.before?.buf ?? null, files.after?.buf ?? null);
  if (look) shot.look = parseLook(look, shot.after ?? shot.before);
  const file = path.join(mediaDir(dir), `${id}.json`);
  withMediaRoot(dir, true, root => {
    for (const f of Object.values(files)) publish(root, f.name, f.buf);
    publishManifest(root, `${id}.json`, shot);
    for (const name of fs.readdirSync(root)) {
      if ((name.startsWith(`${id}.before.`) || name.startsWith(`${id}.after.`)) &&
        !Object.values(files).some(f => f.name === name)) fs.unlinkSync(path.join(root, name));
    }
  });
  return { file, shot };
}

// Cache migrations through an exclusively-created file in the checked media directory.
function cacheManifest(root, name, m) {
  try { publishManifest(root, name, m); } catch { /* read-only session */ }
}

// Screenshots attached before the tool computed their view get it on first read, and keep it.
function ensureShotView(root, name, m) {
  if (m.view && m.view.version === VIEW_VERSION) return;
  const buf = (side) => {
    if (!m[side]) return null;
    try { return readRegular(root, m[side].file); } catch { return undefined; }
  };
  const before = buf('before'), after = buf('after');
  if (before === undefined || after === undefined) return; // a missing image is reported elsewhere
  m.view = shotView(before, after);
  cacheManifest(root, name, m);
}

// ---------- demos ----------

export function demoAssets(demo) {
  const assets = demo.frames === 'text' ? SIDES.map((side) => demo.transcripts?.[side])
    : [...demo.steps.flatMap((s) => SIDES.map((side) => s[side])), ...SIDES.map((side) => demo.recordings?.[side])];
  return assets.filter(Boolean);
}

export function tracePlainWarnings(id, steps, terms) {
  return steps.flatMap((step, i) => ['action', ...SIDES.map((side) => `sees_${side}`)].flatMap((field) =>
    traceCopyWarnings(step[field], terms).map((message) => ({ where: `media/${id}.json step ${i + 1} ${field}`, message }))));
}

const TRACE_LINES = 12;
function traceExcerpt(value) {
  const parts = value.split(/(\r\n|\n|\r)/);
  const count = (parts.length - 1) / 2 + Number(parts.at(-1) !== '');
  for (let i = 0; i < Math.min(parts.length, TRACE_LINES * 2); i += 2) {
    const chars = Array.from(parts[i]);
    if (chars.length > MAX_LINE_CHARS) parts[i] = chars.slice(0, MAX_LINE_CHARS - 1).join('') + '…';
  }
  return count > TRACE_LINES ? `${parts.slice(0, (TRACE_LINES - 1) * 2).join('')}… [${count - TRACE_LINES + 1} more lines cut]` : parts.join('');
}

export function importDemo(dir, id, { from, label = null }) {
  if (!SHOT_ID.test(id)) throw new Error(`invalid demo id "${id}"; use letters, digits, ".", "-", "_" and one "@" before a variant`);
  const p = paths(dir);
  if (!fs.existsSync(p.skeleton) || !fs.existsSync(p.patch)) throw new Error(`${p.dir} is not a Patchtour session (run \`patchtour new\` first)`);
  const { media } = readMedia(dir, { forWrite: true });
  const existing = media[id];
  if (existing && existing.kind !== 'demo') throw new Error(`"${id}" is already another kind of capture; choose another id`);
  const root = fs.realpathSync(from);
  const raw = readJson(path.join(root, 'steps.json'));
  const text = (v) => typeof v === 'string' && v.trim();
  if (!raw || typeof raw.id !== 'string' || !SHOT_ID.test(raw.id) || !text(raw.title)) throw new Error('steps.json needs a demo id and title');
  if (!Array.isArray(raw.steps) || raw.steps.length < 2) throw new Error('a demo needs at least two steps');
  const isTrace = raw.steps.some((step) => SIDES.some((side) => step?.[`${side}_text`] !== undefined));
  if (isTrace && raw.steps.some((step) => SIDES.some((side) => step?.[side] !== undefined))) {
    throw new Error('a demo cannot mix image and text frames');
  }
  const [group, variant = null] = id.split('@');
  if (Object.values(media).some((m) => m.kind === 'demo' && m.id !== id && m.group === group && (m.frames === 'text') !== isTrace)) {
    throw new Error(`demo group "${group}" cannot mix image and text takes`);
  }
  const readAsset = (name, where) => {
    if (typeof name !== 'string' || !name || path.isAbsolute(name) || name.split(/[/\\]/).includes('..')) throw new Error(`${where}: use a relative file inside the demo directory`);
    let file;
    try { file = fs.realpathSync(path.join(root, name)); } catch { throw new Error(`${where}: ${name} is missing`); }
    const relative = path.relative(root, file);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || !fs.statSync(file).isFile()) throw new Error(`${where}: ${name} must be a file inside the demo directory`);
    return fs.readFileSync(file);
  };
  const assets = new Map();
  const store = (buf, info) => {
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24);
    const file = `${id}.demo-${hash}.${EXT[info.type] ?? info.type}`;
    assets.set(file, buf);
    return { ...info, file, bytes: buf.length };
  };
  const save = (fields) => {
    const demo = { kind: 'demo', id, group, variant, label: label || null, title: raw.title, ...fields, capturedAt: new Date().toISOString() };
    const file = path.join(p.media, `${id}.json`);
    withMediaRoot(dir, true, root => {
      for (const [name, bytes] of assets) publish(root, name, bytes);
      publishManifest(root, `${id}.json`, demo);
      if (existing) for (const { file: name } of demoAssets(existing)) {
        if (assetName(name) && name.startsWith(`${id}.demo-`) && !assets.has(name)) fs.rmSync(path.join(root, name), { force: true });
      }
    });
    return { file, demo };
  };
  const alignSteps = (frame) => raw.steps.map((step, i) => {
    const n = i + 1;
    if (step?.n !== n || !text(step.action)) throw new Error(`step ${n}: needs n: ${n} and a plain action`);
    return frame(step, n);
  });
  if (isTrace) {
    const steps = alignSteps((step, n) => {
      const s = { n, action: step.action };
      for (const side of SIDES) {
        const field = `${side}_text`, sees = `sees_${side}`;
        const value = step[field];
        if (value !== null && typeof value !== 'string') throw new Error(`step ${n} ${field}: give captured text or null`);
        if (value !== null && !text(step[sees])) throw new Error(`step ${n}: give ${sees}, a literal sentence about the frame`);
        s[field] = value === null ? null : traceExcerpt(value);
        s[sees] = value === null ? '' : step[sees];
      }
      if (s.before_text === null && s.after_text === null) throw new Error(`step ${n}: give a frame on at least one side`);
      return s;
    });
    const transcripts = Object.fromEntries(SIDES.map((side) => {
      const name = `${side}.log`;
      return [side, fs.existsSync(path.join(root, name)) ? store(readAsset(name, 'transcript'), { type: 'log' }) : null];
    }));
    let terms;
    try { terms = readJson(p.map)?.terms; } catch { /* a missing or unfinished map does not block capture */ }
    return { ...save({ frames: 'text', steps, transcripts }), warnings: tracePlainWarnings(id, raw.steps, terms) };
  }
  const { viewport } = raw;
  if (!Array.isArray(viewport) || viewport.length !== 2 || viewport.some((v) => !Number.isSafeInteger(v) || v <= 0)) throw new Error('viewport must be [width, height] in positive whole pixels');
  const steps = alignSteps((step, n) => {
    const point = (value, field) => {
      if (value == null) return null;
      if (!Array.isArray(value) || value.length !== 2 || value.some((v, j) => !Number.isFinite(v) || v < 0 || v >= viewport[j])) throw new Error(`step ${n} ${field}: use [x, y] inside the viewport or null`);
      return value;
    };
    const s = { n, action: step.action, pointer: point(step.pointer, 'pointer') };
    if (step.pointer_before != null) s.pointer_before = point(step.pointer_before, 'pointer_before');
    for (const side of SIDES) {
      const name = step[side];
      const sees = step[`sees_${side}`];
      s[side] = null;
      s[`sees_${side}`] = '';
      if (name === null) continue;
      const buf = readAsset(name, `step ${n} ${side}`);
      const info = imageInfo(buf);
      if (!info?.width || !info.height) throw new Error(`step ${n} ${side}: ${name} is not a PNG, JPEG or WebP image`);
      if (!text(sees)) throw new Error(`step ${n}: give sees_${side}, a literal sentence about the frame`);
      // Keep the real dimensions when the capture's device scale differs from the viewport.
      s[side] = store(buf, info);
      s[`sees_${side}`] = sees;
    }
    if (!s.before && !s.after) throw new Error(`step ${n}: give a frame on at least one side`);
    return s;
  });
  const recordings = Object.fromEntries(SIDES.map((side) => {
    const types = ['webm', 'mp4'].filter((ext) => fs.existsSync(path.join(root, `${side}.${ext}`)));
    if (types.length > 1) throw new Error(`give one ${side} recording, not both WebM and MP4`);
    if (!types.length) return [side, null];
    const [type] = types;
    const name = `${side}.${type}`;
    const buf = readAsset(name, 'recording');
    if (buf.length < 12 || (type === 'webm' ? buf.readUInt32BE(0) !== 0x1a45dfa3 : buf.toString('ascii', 4, 8) !== 'ftyp')) throw new Error(`${name} is not a ${type} recording`);
    return [side, store(buf, { type })];
  }));
  const buf = (frame) => frame && assets.get(frame.file);
  const frames = Object.fromEntries(SIDES.map((side) => [side, steps.filter((s) => s[side]).map((s) => s[side])]));
  const allFrames = [...frames.before, ...frames.after];
  // Use one trim for the whole sequence so the target stays put between action and result.
  const dims = allFrames[0];
  let crop = null;
  if (allFrames.every((f) => f.width === dims.width && f.height === dims.height)) {
    const cuts = allFrames.map((f) => shotView(buf(f), null).crop);
    if (cuts.every(Boolean)) {
      const points = steps.flatMap((s) => [s.pointer, s.pointer_before].filter(Boolean));
      const edges = (axis, dim, i) => {
        const pos = points.map((point) => point[i] * dims[dim] / viewport[i]);
        const lo = Math.max(0, Math.floor(Math.min(...cuts.map((r) => r[axis]), ...pos.map((p) => p - 16))));
        const hi = Math.min(dims[dim], Math.ceil(Math.max(...cuts.map((r) => r[axis] + r[dim]), ...pos.map((p) => p + 16))));
        return [lo, hi - lo];
      };
      const [x, width] = edges('x', 'width', 0), [y, height] = edges('y', 'height', 1);
      crop = { x, y, width, height };
    }
  }
  const posters = Object.fromEntries(SIDES.map((side) => {
    const last = frames[side].at(-1);
    const prior = frames[side].at(-2);
    return [side, last ? shotView(buf(prior), buf(last)) : null];
  }));
  const strip = demoCuts(steps, viewport, (frame) => decodePng(buf(frame)));
  return save({ viewport, steps, recordings, crop, posters, strip });
}

// ---------- reading the media of a session ----------

const whole = n => Number.isSafeInteger(n) && n >= 0;
const string = s => typeof s === 'string';
const optional = (value, check) => value == null || check(value);
const rect = r => r && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(r[k]) && r[k] >= 0);
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const viewInfo = v => record(v) && optional(v.crop, rect) && optional(v.diff, d => Array.isArray(d) && d.every(rect)) && optional(v.start, whole);
const pair = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
function validCapture(m, id) {
  if (!m || m.id !== id || !SHOT_ID.test(id) || !['label', 'group', 'variant', 'capturedAt'].every(k => optional(m[k], string))) return false;
  const sides = obj => SIDES.map(k => obj?.[k]).filter(v => v != null);
  const asset = (a, types) => a && types.includes(a.type) && typeof a.file === 'string'
    && a.file.endsWith('.' + (EXT[a.type] ?? a.type)) && optional(a.bytes, whole);
  const image = a => asset(a, ['png', 'jpeg', 'webp']) && whole(a.width) && a.width > 0 && whole(a.height) && a.height > 0;
  if (m.kind === 'run') return RUN_ID.test(id) && string(m.command) && optional(m.timeout, n => Number.isFinite(n) && n > 0)
    && optional(m.cwd, string) && optional(m.env, env => record(env) && Object.values(env).every(string))
    && sides(m).length > 0 && sides(m).every(s => string(s.output) && [s.ms, s.lines, s.cut].every(whole) && s.cut <= s.lines && (s.exit === null || whole(s.exit))
      && optional(s.signal, string) && [s.missing, s.timedOut].every(v => optional(v, b => typeof b === 'boolean')));
  if (m.kind === 'shots') return m.viewport == null && sides(m).length > 0 && sides(m).every(image) && optional(m.look, rect) && optional(m.view, viewInfo);
  if (m.kind !== 'demo' || !string(m.title) || !Array.isArray(m.steps) || m.steps.length < 2) return false;
  if (!m.steps.every((s, i) => s && s.n === i + 1 && string(s.action) && SIDES.every(k => optional(s['sees_' + k], string)))) return false;
  if (m.frames === 'text') return m.steps.every(s => SIDES.some(k => string(s[k + '_text'])) && SIDES.every(k => optional(s[k + '_text'], string))) && sides(m.transcripts).every(a => asset(a, ['log']));
  return pair(m.viewport) && m.viewport.every(n => whole(n) && n > 0) && m.steps.every(s => sides(s).length && sides(s).every(image)
    && optional(s.pointer, pair) && optional(s.pointer_before, pair)) && sides(m.recordings).every(a => asset(a, ['webm', 'mp4']))
    && optional(m.crop, rect) && sides(m.posters).every(viewInfo)
    && sides(m.strip).every(list => Array.isArray(list) && list.every(r => !r || (rect(r) && optional(r.focus, rect))));
}

function readCapture(root, name) {
  const id = name.slice(0, -5);
  const bytes = readRegular(root, name);
  let m;
  try { m = JSON.parse(bytes); } catch (err) { throw new Error(`is not valid JSON: ${err.message}`); }
  if (!validCapture(m, id)) throw new Error('is not a capture made by patchtour run, attach or demo; capture it again');
  if (m.kind === 'demo') {
    for (const asset of demoAssets(m)) {
      if (!hasAsset(root, asset.file)) throw new Error(`${asset.file} is missing; import the demo again`);
    }
    if (m.frames !== 'text' && m.strip?.version !== DEMO_CUT_VERSION) {
      m.strip = demoCuts(m.steps, m.viewport, frame => decodePng(readRegular(root, frame.file)));
      cacheManifest(root, name, m);
    }
  }
  if (m.kind === 'shots') {
    for (const side of SIDES) {
      if (m[side] && !hasAsset(root, m[side].file)) throw new Error(`the ${side} image ${m[side].file} is missing; attach it again`);
    }
    ensureShotView(root, name, m);
  }
  const images = m.kind === 'shots' ? SIDES.map(side => m[side])
    : m.kind === 'demo' ? m.steps.flatMap(step => SIDES.map(side => step[side])) : [];
  const hashes = new Map();
  for (const image of images.filter(Boolean)) {
    if (!hashes.has(image.file)) {
      const bytes = readRegular(root, image.file);
      const digest = data => crypto.createHash('sha256').update(data).digest('hex');
      const pixels = decodePng(bytes);
      hashes.set(image.file, { hash: digest(bytes), pixelHash: pixels ? digest(pixels.data) : null });
    }
    Object.assign(image, hashes.get(image.file));
  }
  return m;
}

export function readMedia(dir, { forWrite = false } = {}) {
  const media = Object.create(null);
  const problems = [];
  const demoFormats = new Map();
  try {
    withMediaRoot(dir, false, root => {
      for (const name of fs.readdirSync(root).sort()) {
        if (!name.endsWith('.json')) continue;
        try {
          const capture = readCapture(root, name);
          if (capture.kind === 'demo') {
            const text = capture.frames === 'text';
            if (demoFormats.has(capture.group) && demoFormats.get(capture.group) !== text) {
              throw new Error(`demo group "${capture.group}" cannot mix image and text takes`);
            }
            demoFormats.set(capture.group, text);
          }
          media[capture.id] = capture;
        } catch (err) { problems.push({ where: `media/${name}`, message: err.message }); }
      }
    });
  } catch (err) {
    if (forWrite) throw err;
    problems.push({ where: 'media', message: 'must be a directory inside the session' });
  }
  return { media, problems };
}

const assetName = name => typeof name === 'string' && /^[A-Za-z0-9._@-]+\.(png|jpg|webp|webm|mp4|log)$/.test(name);

function hasAsset(root, name) {
  if (!assetName(name)) return false;
  const fd = openRegular(root, name);
  if (fd === null) return false;
  fs.closeSync(fd);
  return true;
}

export function mediaStamp(dir) {
  try {
    return withMediaRoot(dir, false, root => {
      const stamp = stat => `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
      const entries = fs.readdirSync(root).sort().map(name => {
        const stat = fs.lstatSync(path.join(root, name), { throwIfNoEntry: false });
        return `${name}=${stat ? stamp(stat) : '-'}`;
      });
      return `${stamp(fs.statSync(root))}:${entries.join(',')}`;
    }) ?? '-';
  } catch { return 'invalid'; }
}

// Caller owns the verified descriptor.
export function openMediaFile(dir, name) {
  if (!assetName(name)) return null;
  try { return withMediaRoot(dir, false, root => openRegular(root, name)); } catch { return null; }
}

// Paths in the second reader's brief are labels for the reader to open.
export function mediaFile(dir, name) {
  const fd = openMediaFile(dir, name);
  if (fd === null) return null;
  fs.closeSync(fd);
  return path.join(mediaDir(dir), name);
}
