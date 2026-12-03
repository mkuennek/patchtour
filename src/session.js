// A session is a directory: the captured diff, the agent's map, and the reviewer's state.
import fs from 'node:fs';
import path from 'node:path';
import { captureCode, readCode } from './code.js';
import { parseDiff } from './diff.js';
import { readMedia } from './evidence.js';
import { captureChange, ignoreLocally } from './git.js';
import { validVerdict } from './verdicts.js';

import { snapshotFinish, outlineOf } from './shared.js';
import { analyze } from './model.js';
import { reconcileMap, computeDelta, reconcileReviewForRound, snapshotRound } from './delta.js';

// A positional key is only valid for the file list in which it was created.
export function remapLine(target, files, previousRound, priorFiles) {
  if (target?.type !== 'line' || target.detached) return target;
  const origin = { ...target, round: target.round ?? previousRound, originalLine: target.originalLine ?? target.line };
  const detached = { ...origin, key: 'detached:' + origin.key, line: origin.originalLine, detached: true };
  if (target.ambiguous || (priorFiles && remapLine(target, priorFiles, previousRound).detached)) return detached;
  const f = files.findIndex(file => file.path === target.path);
  const matches = [];
  files[f]?.hunks.forEach((hunk, h) => hunk.rows.forEach(([, oldNo, newNo, text], r) => {
    const line = target.side === 'old' ? oldNo : target.side === 'new' ? newNo : null;
    if (line != null && text === target.snippet) matches.push({ key: `line:${f}:${h}:${r}`, line });
  }));
  return matches.length === 1 ? { ...origin, ...matches[0] }
    : detached;
}

export const SESSION_ROOT = '.patchtour';

export function paths(dir) {
  const abs = path.resolve(dir);
  return {
    dir: abs,
    patch: path.join(abs, 'diff.patch'),
    skeleton: path.join(abs, 'skeleton.json'),
    map: path.join(abs, 'map.json'),
    code: path.join(abs, 'code.json'),
    rounds: path.join(abs, 'rounds.json'),
    review: path.join(abs, 'review.json'),
    verdicts: path.join(abs, 'verdicts.json'),
    server: path.join(abs, 'server.json'),
    log: path.join(abs, 'server.log'),
    live: path.join(abs, 'live.json'),
    status: path.join(abs, 'status.json'),
    media: path.join(abs, 'media'),
  };
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

export function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

// The empty shape `patchtour guide` describes; the agent fills it in.
const MAP_TEMPLATE = {
  title: '',
  why: '',
  intents: [],
  limits: [],
  system: { name: '', description: '', people: [], externals: [], containers: [], relations: [] },
  findings: [],
};

export function createSession({ repo, base, head, dir }) {
  const change = captureChange({ repo, base, head });
  const files = capturedFiles(change.patch);
  if (!files.length) throw new Error(`no changes between ${change.base} and ${change.head ?? 'the working tree'}`);

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const slug = change.branch.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'change';
  const target = dir ? path.resolve(dir) : path.join(change.root, SESSION_ROOT, `${stamp}-${slug}`);
  if (fs.existsSync(target) && fs.readdirSync(target).length) throw new Error(`${target} already exists and is not empty`);
  fs.mkdirSync(target, { recursive: true });
  if (!dir) ignoreLocally(change.root, `${SESSION_ROOT}/`);

  const p = paths(target);
  const skeleton = makeSkeleton(change, files);
  fs.writeFileSync(p.patch, change.patch);
  writeJson(p.skeleton, skeleton);
  writeJson(p.map, MAP_TEMPLATE);
  return { paths: p, skeleton, files, code: captureCode(target) };
}

// Git records blob identities and modes in the patch, including for untracked binaries.
function capturedFiles(patch) {
  const sections = patch.split(/(?=^diff --git )/m).filter(s => s.startsWith('diff --git '));
  return parseDiff(patch).map((file, index) => {
    const header = sections[index].split(/^@@ /m, 1)[0];
    const metadata = header.match(/^(?:index |(?:new file|deleted file|old|new) mode ).+$/gm) ?? [];
    return { ...file, metadata };
  });
}

function makeSkeleton(change, files) {
  return {
    version: 1,
    repo: path.basename(change.root),
    root: change.root,
    base: change.base,
    head: change.head,
    branch: change.branch,
    baseSha: change.baseSha,
    headSha: change.headSha,
    includesWorktree: change.includesWorktree,
    createdAt: new Date().toISOString(),
    commits: change.commits,
    files: files.map((f) => ({
      path: f.path,
      ...(f.oldPath ? { oldPath: f.oldPath } : {}),
      status: f.status,
      ...(f.binary ? { binary: true } : {}),
      additions: f.additions,
      deletions: f.deletions,
      hunks: f.hunks.map((h, i) => ({
        ref: `${f.path}#${i + 1}`,
        ...(f.status === 'deleted' ? { oldLines: [h.oldStart, h.oldStart + h.oldLines - 1] } : { lines: [h.newStart, h.newStart + Math.max(h.newLines, 1) - 1] }),
        additions: h.rows.filter((r) => r[0] === 'add').length,
        deletions: h.rows.filter((r) => r[0] === 'del').length,
        ...(h.context ? { context: h.context } : {}),
      })),
    })),
  };
}

function readRounds(p, expectedRound) {
  try {
    const { version, rounds } = readJson(p.rounds);
    const valid = r => Number.isInteger(r?.round) && r.round > 0
      && Array.isArray(r.files) && r.files.every(f => typeof f?.path === 'string' && /^[a-f0-9]{64}$/.test(f.patchHash) && (!Object.hasOwn(f, 'after') || f.after === null || typeof f.after === 'string'))
      && Array.isArray(r.intents) && r.intents.every(g => typeof g?.id === 'string' && Array.isArray(g.files) && g.files.every(path => typeof path === 'string'))
      && Array.isArray(r.findings) && r.findings.every(f => typeof f?.id === 'string');
    if (version === 1 && Array.isArray(rounds) && rounds.length && rounds.every((r, i) => valid(r) && r.round === i + 1)
      && (expectedRound == null || rounds.length + 1 === expectedRound)) return rounds;
  } catch (err) {
    if (err.code === 'ENOENT' && !(expectedRound > 1) && !fs.lstatSync(p.rounds, { throwIfNoEntry: false })) return [];
  }
  if (expectedRound != null) throw new Error('Cannot read the rounds archive. Restore rounds.json from a backup of this session before updating.');
  return [];
}

// Capture diagnostics are independent of whether the map describes a complete review.
export function authoritativeMap(session, analysis) {
  return !session.mapError && !analysis.errors.some(e => e.where !== 'media' && !e.where.startsWith('media/'));
}

export function updateSession(dir, { repo, base, head } = {}) {
  const p = paths(dir);
  const session = withFileLock(p.rounds, () => {
    const session = loadSession(dir);
    session.rounds = readRounds(p, session.skeleton.round ?? 1);
    return session;
  });
  const { skeleton: old, rounds } = session;
  const archived = snapshotRound((rounds.at(-1)?.round ?? 0) + 1, session);
  const round = archived.round + 1;
  const change = captureChange({ repo: repo ?? old.root, base: base ?? old.base, head: head ?? old.head, excludeDir: p.dir });
  const files = capturedFiles(change.patch);
  const skeleton = { ...makeSkeleton(change, files), createdAt: old.createdAt, updatedAt: new Date().toISOString(), round };
  const staged = fs.mkdtempSync(path.join(p.dir, '.round-'));
  try {
    const temp = paths(staged);
    fs.writeFileSync(temp.patch, change.patch);
    writeJson(temp.skeleton, skeleton);
    const code = captureCode(staged);
    const current = analyze(session.map, files, session);
    const prior = analyze(session.map, session.files, session);
    return withFileLock(p.rounds, () => {
      if (JSON.stringify(readRounds(p, old.round ?? 1)) !== JSON.stringify(rounds)) throw new Error('another update advanced this round');
      const review = loadReview(p);
      const usable = authoritativeMap(session, prior);
      if (!usable && [review.understood, review.dismissed, review.visited].some(field => Object.keys(field ?? {}).length)) {
        throw new Error('Restore a complete map before updating this review.');
      }
      // Older servers saved the Finish time and decisions without a formatted snapshot.
      if (review.finishedAt && !review.finishDeliveredAt && !review.finishes?.length) {
        snapshotFinish(review, outlineOf(prior), p.dir, archived.round);
      }
      let currentClaims;
      if (usable) {
        reconcileMap(review, prior, session.files, round);
        currentClaims = reconcileMap(review, current, files, round).claims;
      }
      const delta = computeDelta(archived, files, session.map, review, skeleton, current, readCode(temp, files).code, currentClaims);
      const next = reconcileReviewForRound(review, delta, prior.reviewPlan, round, currentClaims);
      next.comments = next.comments.map(c => ({ ...c, target: remapLine(c.target, files, archived.round, session.files) }));
      next.rev = (review.rev ?? 0) + 1;
      writeJson(temp.review, next);
      // Only the immediately preceding round needs full file text for the inter-round diff.
      const compactPrior = rounds.map((r) => ({ ...r, files: r.files.map(({ after: _drop, ...f }) => f) }));
      writeJson(temp.rounds, { version: 1, rounds: [...compactPrior, archived] });
      // Keep the old files until the archive (the live server's commit marker) is visible.
      const keys = ['patch', 'skeleton', 'code', 'review', 'rounds'];
      const published = [];
      for (const key of keys) if (fs.existsSync(p[key])) fs.linkSync(p[key], temp[key] + '.previous');
      try {
        for (const key of keys) {
          fs.renameSync(temp[key], p[key]);
          published.push(key);
        }
      } catch (err) {
        for (const key of published.reverse()) {
          const backup = temp[key] + '.previous';
          if (fs.existsSync(backup)) fs.renameSync(backup, p[key]);
          else fs.unlinkSync(p[key]);
        }
        throw err;
      }
      const previousCaptures = Object.values(session.media).map(m => `${m.kind === 'shots' ? 'screenshots' : m.kind} ${m.id}`);
      return { paths: p, skeleton, files, code, round, delta, previousCaptures };
    });
  } finally { fs.rmSync(staged, { recursive: true, force: true }); }
}

const STATUS_TTL_MS = 2 * 60 * 60 * 1000;

export function loadStatus(p) {
  try {
    const raw = readJson(p.status);
    if (raw?.version !== 1 || !raw.phases || typeof raw.phases !== 'object' || Array.isArray(raw.phases)) return [];
    const now = Date.now();
    return Object.entries(raw.phases)
      .filter(([phase, entry]) => typeof phase === 'string' && phase.trim() && entry && typeof entry === 'object'
        && (!entry.startedAt || Number.isNaN(Date.parse(entry.startedAt)) || now - Date.parse(entry.startedAt) < STATUS_TTL_MS))
      .map(([phase, entry]) => ({ phase, ...(typeof entry.message === 'string' && entry.message.trim() ? { message: entry.message.trim() } : {}), startedAt: entry.startedAt ?? null }))
      .sort((a, b) => (a.startedAt ?? '').localeCompare(b.startedAt ?? '') || a.phase.localeCompare(b.phase));
  } catch { return []; }
}

export function updateStatus(p, change) {
  return withFileLock(p.status, () => {
    let phases = {};
    try {
      const raw = readJson(p.status);
      if (raw?.version === 1 && raw.phases && typeof raw.phases === 'object' && !Array.isArray(raw.phases)) phases = { ...raw.phases };
    } catch { /* missing or invalid */ }
    const next = change(phases) ?? {};
    if (!Object.keys(next).length) {
      fs.rmSync(p.status, { force: true });
      return [];
    }
    writeJson(p.status, { version: 1, phases: next });
    return loadStatus(p);
  });
}

export function clearStatus(p) {
  return withFileLock(p.status, () => {
    fs.rmSync(p.status, { force: true });
    return [];
  });
}

export function loadSession(dir) {
  const p = paths(dir);
  if (!fs.existsSync(p.skeleton) || !fs.existsSync(p.patch)) throw new Error(`${p.dir} is not a Patchtour session (run \`patchtour new\` first)`);
  const skeleton = readJson(p.skeleton);
  const files = capturedFiles(fs.readFileSync(p.patch, 'utf8'));
  let map = null;
  let mapError = null;
  try {
    map = readJson(p.map);
  } catch (err) {
    mapError = err.code === 'ENOENT' ? 'map.json is missing' : `map.json is not valid JSON: ${err.message}`;
  }
  // Captured evidence (run, attach, demo), shown by the map's tour.
  const { media, problems: mediaProblems } = readMedia(p.dir);
  const { verdicts, verdictProblem } = loadVerdicts(p);
  return { id: path.basename(p.dir), paths: p, rounds: readRounds(p), enriching: loadStatus(p), skeleton, files, map, mapError, media, mediaProblems, verdicts, verdictProblem, ...readCode(p, files) };
}

function loadVerdicts(p) {
  try {
    const { version, verdicts } = readJson(p.verdicts);
    if (version !== 1 || !verdicts || typeof verdicts !== 'object' || Array.isArray(verdicts)
      || !Object.values(verdicts).every(validVerdict)) throw new Error('invalid verdict file');
    return { verdicts };
  } catch (err) {
    if (err.code === 'ENOENT') return { verdicts: {} };
    return { verdicts: {}, verdictProblem: `could not read second-reader verdicts: ${err.message}` };
  }
}

export function saveVerdicts(p, verdicts) {
  writeJson(p.verdicts, { version: 1, verdicts });
}

// Several verdicts may be recorded at once (a second reader running commands in parallel).
// Read, change and write under a lock, so that no verdict is lost.
export function updateVerdicts(p, change) {
  return withFileLock(p.verdicts, () => {
    const { verdicts, verdictProblem } = loadVerdicts(p);
    if (verdictProblem) throw new Error(verdictProblem);
    const next = change(verdicts);
    saveVerdicts(p, next);
    return next;
  });
}

export function withFileLock(file, action) {
  const lock = `${file}.lock`;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  for (let tries = 0; ; tries++) {
    try { fs.mkdirSync(lock); break; } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      // A lock older than ten seconds was left behind by a process that died.
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 10000) { fs.rmdirSync(lock); continue; } } catch { continue; }
      if (tries > 400) throw new Error(`could not lock ${file}; try again`);
      Atomics.wait(wait, 0, 0, 25);
    }
  }
  try { return action(); } finally { fs.rmdirSync(lock); }
}

// ---------- review state ----------

export function reviewIdentity(dir, createdAt) {
  return JSON.stringify([dir, createdAt]);
}

export function emptyReview() {
  return { version: 1, comments: [], understood: {}, opened: {}, dismissed: {}, visited: {}, finishedAt: null, finishDeliveredAt: null, closedAt: null, nextId: 1 };
}

export function loadReview(p) {
  let review;
  try {
    const saved = readJson(p.review);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('expected a JSON object');
    review = { ...emptyReview(), ...saved };
    if (!Array.isArray(review.comments)) throw new Error('expected a comments array');
  } catch (err) {
    if (err.code === 'ENOENT' && !fs.lstatSync(p.review, { throwIfNoEntry: false })) return emptyReview();
    throw new Error(`Cannot read reviewer feedback in ${p.review}: ${err.message}`);
  }
  if (review.comments.some(c => c.target?.type === 'line' && !c.target.round && !c.target.detached)) {
    const skeleton = readJson(p.skeleton);
    if (skeleton.round > 1) {
      const rounds = readRounds(p);
      const files = capturedFiles(fs.readFileSync(p.patch, 'utf8'));
      for (const c of review.comments) {
        if (c.target?.type !== 'line' || c.target.round || c.target.detached) continue;
        const authored = c.createdAt >= skeleton.updatedAt ? skeleton.round
          : rounds.findLast(r => r.capturedAt <= c.createdAt)?.round;
        if (authored === skeleton.round) c.target.round = authored;
        else {
          const archived = rounds.find(r => r.round === authored)?.files.find(f => f.path === c.target.path);
          const lines = c.target.side === 'new' && typeof archived?.after === 'string' ? archived.after.split('\n') : [];
          const known = lines[c.target.line - 1] === c.target.snippet && lines.filter(s => s === c.target.snippet).length === 1;
          c.target = remapLine(c.target, known ? files : [], authored);
        }
      }
    }
  }
  return review;
}

export function saveReview(p, review) {
  writeJson(p.review, review);
}

export async function readServerInfo(p) {
  let record;
  try { record = fs.readFileSync(p.server, 'utf8'); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
  const info = JSON.parse(record);
  if (!Number.isInteger(info.port) || info.port < 1 || info.port > 65535) throw new Error('Invalid port in server.json.');
  const url = `http://127.0.0.1:${info.port}/`;
  const timeout = AbortSignal.timeout(2000);
  let body, pulse, identity;
  try {
    const res = await fetch(url + 'api/pulse', { redirect: 'manual', signal: timeout });
    const text = await res.text();
    if (res.ok) body = text;
  } catch (err) {
    if (err.cause?.code !== 'ECONNREFUSED') throw new Error('The review server did not answer the session check. Try again.');
  }
  if (body) {
    try {
      pulse = JSON.parse(body);
      identity = JSON.parse(pulse.reviewId);
    } catch { /* A completed response from a different service. */ }
  }
  if (Array.isArray(identity) && identity.length === 2 && typeof identity[0] === 'string' && path.isAbsolute(identity[0])
    && typeof pulse.generation === 'string' && pulse.generation && (!info.generation || info.generation === pulse.generation)
    && Number.isSafeInteger(pulse.rev) && pulse.rev >= 0 && (typeof pulse.mapRev === 'string' || Number.isSafeInteger(pulse.mapRev)) && typeof pulse.listening === 'boolean'
    && identity[1] === (readJson(p.skeleton).createdAt ?? null)
    && (identity[0] === p.dir || (fs.existsSync(identity[0]) && fs.realpathSync(identity[0]) === fs.realpathSync(p.dir)))) {
    return { ...info, url, generation: pulse.generation };
  }
  const removed = withFileLock(p.rounds, () => {
    if (!fs.existsSync(p.server)) return true;
    if (fs.readFileSync(p.server, 'utf8') !== record) return false;
    fs.unlinkSync(p.server);
    console.error('Discarded server.json because the server could not confirm this session.');
    return true;
  });
  return removed ? null : readServerInfo(p);
}

export function withOfflineReview(p, action) {
  return withFileLock(p.rounds, () => {
    if (fs.existsSync(p.server)) throw new Error('This session already has a server.json record. Retry discovery before writing.');
    return action();
  });
}
