import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDiff } from './diff.js';
import { git } from './git.js';
import { findingClaim, claimHash } from './verdicts.js';
import { goalDisplayedChanges, liveSteps, reviewSections, structureClaim } from './shared.js';
import { analyze } from './model.js';

function splitLines(text) {
  if (text == null || text === '') return [];
  const lines = text.match(/[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$/g) ?? [];
  // Encode the terminator as a single non-newline byte for the Git fallback.
  return lines.map(s => s.endsWith('\r\n') ? s.slice(0, -2) + 'C' : s.endsWith('\n') ? s.slice(0, -1) + 'L' : s.endsWith('\r') ? s.slice(0, -1) + 'R' : s + 'N');
}

export function diffTexts(before, after, context = 3) {
  if (before === after) return { status: 'modified', additions: 0, deletions: 0, hunks: [] };
  const a = splitLines(before), b = splitLines(after);
  const status = before === null ? 'added' : after === null ? 'deleted' : 'modified';
  const result = diffLines(a, b, context, status);
  const sides = [new Set(a), new Set(b)];
  for (const h of result.hunks) for (const row of h.rows) {
    const encoded = row[3], text = encoded.slice(0, -1), end = encoded.at(-1);
    const other = sides[row[0] === 'del' ? 1 : 0];
    const marked = row[0] !== 'ctx' && (text === '' || ['C', 'L', 'R', 'N'].some(e => e !== end && other.has(text + e)));
    row[3] = text;
    if (marked) row.push({ C: 'CRLF', L: 'LF', R: 'CR', N: 'No final newline' }[end]);
  }
  return result;
}

function diffLines(a, b, context, status) {
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  const aMid = a.slice(prefix, a.length - suffix), bMid = b.slice(prefix, b.length - suffix);
  let middle = myersOps(aMid, bMid, prefix);
  if (!middle) {
    const diff = gitTextDiff(a, b, context);
    if (diff) {
      const { additions, deletions, hunks } = diff;
      return { status, additions, deletions, hunks };
    }
    middle = [
      ...aMid.map((text, i) => ['del', prefix + i + 1, null, text]),
      ...bMid.map((text, i) => ['add', null, prefix + i + 1, text]),
    ];
  }
  const ops = [];
  for (let i = 0; i < prefix; i++) ops.push(['ctx', i + 1, i + 1, a[i]]);
  for (const op of middle) ops.push(op);
  for (let i = 0; i < suffix; i++) {
    const oldNo = a.length - suffix + i + 1, newNo = b.length - suffix + i + 1;
    ops.push(['ctx', oldNo, newNo, a[oldNo - 1]]);
  }
  const hunks = groupHunks(ops, context);
  let additions = 0, deletions = 0;
  for (const h of hunks) for (const [type] of h.rows) {
    if (type === 'add') additions++;
    else if (type === 'del') deletions++;
  }
  return { status, additions, deletions, hunks };
}

function gitTextDiff(a, b, context) {
  let dir;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-diff-'));
    fs.writeFileSync(path.join(dir, 'before'), a.join('\n') + '\n');
    fs.writeFileSync(path.join(dir, 'after'), b.join('\n') + '\n');
    const patch = git(dir, ['diff', '--no-index', '--no-color', `-U${context}`, '--', 'before', 'after'], { okCodes: [0, 1] });
    const [file] = parseDiff(patch);
    return file?.hunks.length ? file : null;
  } catch {
    return null;
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

function myersOps(a, b, offset) {
  const n = a.length, m = b.length;
  if (!n && !m) return [];
  if (!n) return b.map((text, i) => ['add', null, offset + i + 1, text]);
  if (!m) return a.map((text, i) => ['del', offset + i + 1, null, text]);
  const max = Math.min(n + m, 400);
  const v = new Int32Array(2 * max + 1);
  const trace = [];
  let found = -1;
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice(max - d, max + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[max + k - 1] < v[max + k + 1])) ? v[max + k + 1] : v[max + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[max + k] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
    if (found >= 0) break;
  }
  if (found < 0) return null;
  const rev = [];
  let x = n, y = m;
  for (let d = found; d > 0; d--) {
    const prev = trace[d];
    const k = x - y;
    const prevK = (k === -d || (k !== d && prev[d + k - 1] < prev[d + k + 1])) ? k + 1 : k - 1;
    const prevX = prev[d + prevK], prevY = prevX - prevK;
    while (x > prevX && y > prevY) { rev.push(['ctx', offset + x, offset + y, a[x - 1]]); x--; y--; }
    if (x === prevX) { rev.push(['add', null, offset + y, b[y - 1]]); y--; }
    else { rev.push(['del', offset + x, null, a[x - 1]]); x--; }
  }
  while (x > 0 && y > 0) { rev.push(['ctx', offset + x, offset + y, a[x - 1]]); x--; y--; }
  rev.reverse();
  return rev;
}

function groupHunks(ops, context) {
  const changed = [];
  for (let i = 0; i < ops.length; i++) if (ops[i][0] !== 'ctx') changed.push(i);
  if (!changed.length) return [];
  const groups = [];
  let start = Math.max(0, changed[0] - context);
  let end = Math.min(ops.length - 1, changed[0] + context);
  for (let i = 1; i < changed.length; i++) {
    const nextStart = Math.max(0, changed[i] - context);
    const nextEnd = Math.min(ops.length - 1, changed[i] + context);
    if (nextStart <= end + 1) end = nextEnd;
    else { groups.push([start, end]); start = nextStart; end = nextEnd; }
  }
  groups.push([start, end]);
  return groups.map(([from, to]) => {
    const rows = ops.slice(from, to + 1);
    let oldStart = 0, oldLines = 0, newStart = 0, newLines = 0;
    for (const [type, oldNo, newNo] of rows) {
      if (type !== 'add') { if (!oldLines) oldStart = oldNo; oldLines++; }
      if (type !== 'del') { if (!newLines) newStart = newNo; newLines++; }
    }
    if (!oldLines) {
      const prevOld = ops.slice(0, from).findLast(r => r[1] != null)?.[1] ?? 0;
      oldStart = prevOld;
    }
    if (!newLines) {
      const prevNew = ops.slice(0, from).findLast(r => r[2] != null)?.[2] ?? 0;
      newStart = prevNew;
    }
    return { context: '', oldStart, oldLines, newStart, newLines, rows };
  });
}

function hunkContent(hunks) {
  return hunks.map(h => h.rows.map(([op, , , text]) => [op, text]));
}

function fileSummary({ path, oldPath, status, additions, deletions, hunks, metadata, binary }, code) {
  const rows = hunkContent(hunks);
  const patchHash = claimHash([rows, status, oldPath, metadata]);
  const stored = code && (code.after === null || typeof code.after === 'string') ? { after: code.after } : {};
  const mode = metadata?.find(line => /^(new mode|new file mode) /.test(line))?.split(' ').at(-1)
    ?? metadata?.find(line => /^index .* [0-7]{6}$/.test(line))?.split(' ').at(-1);
  return { path, mode, binary, rowHash: claimHash(rows), metadata, ...(oldPath && { oldPath }), status, additions, deletions, patchHash, ...stored };
}

// A structure picture stores only which boxes it shows; what those boxes and their arrows say comes
// from the system. Bind what is drawn, so a changed arrow label counts as a changed picture.
// (Empty for any other picture: those hashes stay what they were.)
function pictureClaim(goal, map) {
  const claim = structureClaim(goal.picture, map.elements ?? [], map.relations ?? []);
  return claim ? [claim] : [];
}

// Every problem a goal's page lists: the ones it owns and the ones its cases cite, in finding order.
function goalFindings(goal, map) {
  return map.findings.filter(f => f.intent === goal.id || goal.behaviour.some(r => r.finding === f.id));
}

function goalSummary(goal, files, map) {
  const { id, number, title, housekeeping } = goal;
  const paths = map.inventory.filter(entry => goal.files.includes(entry.file) || entry.neededBy.includes(id)).map(entry => files[entry.file].path);
  const fingerprint = claimHash([title, goal.before, goal.after, housekeeping, paths, goal.picture,
    goal.behaviour.map(({ verdict, ...row }) => row), goal.changes.map(c => [c.id, c.title, c.note, c.mechanical, c.also, c.files.map(i => files[i].path), c.excerpts.map(e => [files[e.file].path, e.hunk, e.from, e.to])]),
    goal.components, goalFindings(goal, map).map(f => [f.id, findingClaim(f, map.intents)]), ...pictureClaim(goal, map)]);
  return { id, number, title, housekeeping, claimHash: fingerprint, files: paths };
}

// Bind saved decisions to the claims displayed when the decision was made.
function legacyDecisionClaims(map, files) {
  const goals = new Map(map.intents.map(g => [g.id, goalSummary(g, files, map).claimHash]));
  const problems = Object.fromEntries(map.findings.map(f => [f.id, claimHash(findingClaim(f, map.intents))]));
  const checks = Object.fromEntries(map.reviewPlan.map(step => [step.id, claimHash([
    (step.groups ?? [step]).map(g => goals.get(g.intent)), step.finding && problems[step.finding],
  ])]));
  return { understood: checks, dismissed: problems };
}

export function decisionClaims(map, files, dismissed = {}) {
  const legacy = legacyDecisionClaims(map, files);
  const goals = new Map(map.intents.map(goal => [goal.id, goal]));
  const fileClaims = files.map(f => [f.path, f.oldPath, f.status, f.binary, f.metadata, claimHash(hunkContent(f.hunks))]);
  const { essential, optional } = reviewSections(map, dismissed, 'code');
  const folded = [...essential, ...optional].filter(s => s.merged);
  const foldedRows = new Set(folded.map(s => s.kind === 'behaviour' ? s.id : s.merged));
  const foldedCode = new Set(folded.filter(s => s.kind === 'behaviour').map(s => s.merged));
  const runStops = new Set(map.tour?.filter(stop => stop.exhibit.kind === 'run').map(stop => stop.id));
  const previous = { understood: {}, dismissed: {} };
  const withProof = (field, id, base, stops) => {
    const ids = [...new Set(stops.filter(Boolean))];
    if (!ids.length) return base;
    const digest = hashes => claimHash(ids.map(id => hashes?.[id]));
    const run = ids.some(id => runStops.has(id));
    const aliases = [];
    if (map.previousProofHashes) aliases.push(base + ':' + digest(map.previousProofHashes));
    if (run && map.rawProofHashes) {
      const raw = digest(map.rawProofHashes);
      aliases.push(base + ':v2-' + raw, base + ':v3-' + raw);
    }
    previous[field][id] = aliases;
    return base + (run ? ':v4-' : ':v2-') + digest(map.proofHashes);
  };
  const problemsWithProof = Object.fromEntries(map.findings.map(f => {
    const rows = map.intents.flatMap(g => g.behaviour.filter(row => row.finding === f.id));
    return [f.id, withProof('dismissed', f.id, legacy.dismissed[f.id], [f.seen, ...rows.map(row => row.seen)])];
  }));
  const indexedCode = {};
  const live = liveSteps(map.reviewPlan, dismissed);
  const liveIds = new Set(live.map(s => s.id));
  const changeClaim = (g, key, byPath) => {
    const c = g.changes.find(change => change.key === key);
    const excerpts = byPath ? c.excerpts.map(e => ({ ...e, file: files[e.file].path })) : c.excerpts;
    return [key, c.title, c.note, c.also, c.mechanical, excerpts, c.files.map(i => fileClaims[i])];
  };
  const checks = Object.fromEntries(live.map(step => {
    const goal = goals.get(step.intent);
    // Keep the proof digest separately identifiable so a re-check can say why.
    let parts, stops = [];
    if (step.kind === 'behaviour') {
      const selected = [...step.unpinned, ...step.tested].map(({ row }) => {
        const { verdict, ...claim } = goal.behaviour[row];
        return claim;
      });
      stops = [...selected.map(row => row.seen), ...step.captures];
      const problems = goalFindings(goal, map).map(f => legacy.dismissed[f.id]);
      // The situations portion of a folded approval is independent of its source text.
      const paths = goal.files.map(i => {
        const f = files[i];
        return foldedRows.has(step.id) && !f.binary
          ? [f.path, f.status, f.metadata?.filter(m => m.includes('mode '))] : fileClaims[i];
      });
      // When every displayed change is opened by a live problem, no separate code step exists, so
      // this step's Looks good is the only check on the goal's code outline.
      const shownOnlyHere = !goal.housekeeping && !liveIds.has(`code-${goal.id}`)
        ? goalDisplayedChanges(goal).map(c => changeClaim(goal, c.key, true))
        : [];
      parts = [goal.title, goal.before, goal.after, goal.picture, goal.housekeeping, paths, selected, step.captures, problems, ...pictureClaim(goal, map), ...shownOnlyHere];
    } else if (step.kind === 'code' || step.kind === 'housekeeping') {
      const codeParts = byPath => (step.groups ?? [step]).map(group => {
        const g = goals.get(group.intent);
        const own = new Set(group.changes);
        // Layer 3 of a goal displays every non-routine change, including ones opened by a live
        // problem: bind Code looks good to those displayed changes too so a note edit re-opens it.
        const extra = step.kind === 'code' ? goalDisplayedChanges(g).map(c => c.key).filter(k => !own.has(k)) : [];
        const claims = group.changes.map(key => changeClaim(g, key, byPath));
        return extra.length ? [g.title, claims, extra.map(key => changeClaim(g, key, byPath))] : [g.title, claims];
      });
      // Standalone code and housekeeping steps display the goal's problems above Looks good;
      // folded code steps leave problem coverage to their parent goal step.
      const standalone = step.kind === 'code' && !foldedCode.has(step.id);
      const stepProblems = (standalone || (step.kind === 'housekeeping' && goal?.housekeeping))
        ? goalFindings(goal, map).map(f => legacy.dismissed[f.id]) : [];
      // A standalone code step also shows the goal's Before and Now beside its Looks good.
      const shown = byPath => {
        const code = stepProblems.length ? [codeParts(byPath), stepProblems] : codeParts(byPath);
        return standalone && goal ? [code, { before: goal.before, after: goal.after }] : code;
      };
      parts = shown(true);
      indexedCode[step.id] = claimHash(shown(false));
    } else parts = legacy.understood[step.id];
    return [step.id, withProof('understood', step.id, claimHash(parts), stops)];
  }));
  return { understood: checks, previous, indexedCode, dismissed: problemsWithProof, legacyUnderstood: legacy.understood, mapToken: claimHash([legacy, fileClaims, map.reviewPlan, map.proofHashes]) };
}

export function reconcileClaims(review, claims, round, fields = ['dismissed', 'understood']) {
  let changed = false;
  for (const field of fields) {
    const saved = review.claims?.[field] ?? {};
    const active = claims[field];
    for (const id of Object.keys(review[field] ?? {})) {
      if (active[id] && saved[id] === active[id]) continue;
      const aliases = claims.previous?.[field]?.[id] ?? [];
      if (active[id] && saved[id] && (aliases.includes(saved[id]) || (field === 'understood' && !active[id].includes(':')
        && (saved[id] === claims.legacyUnderstood?.[id] || saved[id] === claims.indexedCode?.[id])))) {
        saved[id] = active[id];
      } else {
        if (saved[id]) {
          const dormant = ((review.dormant ??= {})[field] ??= {});
          dormant[JSON.stringify([id, saved[id]])] = review[field][id];
        }
        const step = field === 'understood' ? id : 'finding-' + id;
        const oldProof = saved[id]?.split(':')[1], newProof = active[id]?.split(':')[1];
        if (active[id] && oldProof !== newProof) {
          const previousRun = /^v[23]-/.test(oldProof) && newProof?.startsWith('v4-');
          const unknown = !saved[id] || previousRun || (oldProof && !/^v[234]-/.test(oldProof)) || saved[id] === active[id].split(':')[0];
          (review.scopeReason ??= {})[step] = unknown ? 'unverified' : oldProof ? 'proof' : 'added';
        }
        delete review[field][id];
        delete saved[id];
        delete review.visited?.[step];
        (review.recheck ??= {})[step] = round;
      }
      changed = true;
    }
    const dormant = review.dormant?.[field];
    if (!dormant) continue;
    for (const [id, hash] of Object.entries(active)) {
      let key = JSON.stringify([id, hash]);
      // A pre-path code approval may be set aside when the map is first reopened.
      if (!Object.hasOwn(dormant, key)) {
        const aliases = claims.previous?.[field]?.[id] ?? [];
        const candidates = field === 'understood' ? [...aliases, claims.indexedCode?.[id]] : aliases;
        for (const old of candidates) {
          if (old && Object.hasOwn(dormant, JSON.stringify([id, old]))) {
            key = JSON.stringify([id, old]);
            break;
          }
        }
      }
      const step = field === 'understood' ? id : 'finding-' + id;
      if (!Object.hasOwn(dormant, key)) {
        if (!review[field]?.[id] && review.recheck?.[step] && review.recheck[step] !== round) {
          review.recheck[step] = round;
          changed = true;
        }
        continue;
      }
      review[field][id] = dormant[key];
      ((review.claims ??= {})[field] ??= {})[id] = hash;
      delete review.scopeReason?.[step];
      delete dormant[key];
      delete review.recheck?.[step];
      changed = true;
    }
  }
  return changed;
}

// Restore dismissals first: they determine which situations and changes the goal shows.
export function reconcileMap(review, map, files, round) {
  let claims = decisionClaims(map, files, review.dismissed);
  // Membership alone is enough inside a fixed export. Across map revisions use the
  // claim fingerprint, so the same row positions cannot restore a different claim.
  let scopesChanged = false;
  if (review.scopedChecks && review.scopeMap !== claims.mapToken) {
    if (review.scopeMap) {
      for (const [id, scopes] of Object.entries(review.scopedChecks)) {
        for (const hash of Object.values(scopes)) if (hash) {
          const dormant = (review.dormant ??= {}).understood ??= {};
          dormant[JSON.stringify([id, hash])] = true;
        }
      }
      delete review.scopedChecks;
      delete review.scopeMap;
    } else review.scopeMap = claims.mapToken;
    scopesChanged = true;
  }
  const dismissalsChanged = reconcileClaims(review, claims, round, ['dismissed']);
  if (dismissalsChanged) claims = decisionClaims(map, files, review.dismissed);
  const checksChanged = reconcileClaims(review, claims, round, ['understood']);
  return { claims, changed: scopesChanged || dismissalsChanged || checksChanged };
}

export function snapshotRound(round, session) {
  const { skeleton, files, code } = session;
  const map = analyze(session.map, files, session);
  const { baseSha, headSha, includesWorktree } = skeleton;
  return { identityVersion: 2, round, capturedAt: skeleton.updatedAt ?? skeleton.createdAt, baseSha, headSha, includesWorktree,
    files: files.map((file, i) => fileSummary(file, code?.[i])), intents: map.intents.map(g => goalSummary(g, files, map)),
    findings: map.findings.map(f => ({ id: f.id, title: f.title, severity: f.severity, intent: f.intent, path: f.path, line: f.line, claimHash: claimHash(findingClaim(f, map.intents)) })) };
}

export function computeRoundDiffs(prev, currentFiles, currentCode, delta) {
  if (!prev || !delta) return null;
  const prevByPath = new Map(prev.files.map(f => [f.path, f]));
  return currentFiles.map((file, i) => {
    const status = delta.fileStatus[file.path];
    if (status === 'uncompared') return { status, unavailable: true, additions: 0, deletions: 0, hunks: [] };
    if (status === 'unchanged') return { status: 'unchanged', additions: 0, deletions: 0, hunks: [] };
    const curr = currentCode?.[i];
    if (status === 'added') {
      const prevRenamed = file.oldPath && prevByPath.get(file.oldPath);
      if (prevRenamed && Object.hasOwn(prevRenamed, 'after') && curr && (curr.after === null || typeof curr.after === 'string')) {
        const d = diffTexts(prevRenamed.after, curr.after);
        return { status: 'changed', diffStatus: d.status, additions: d.additions, deletions: d.deletions, before: prevRenamed.after, hunks: d.hunks };
      }
      return { status: 'added', sameAsAll: true, additions: file.additions, deletions: file.deletions };
    }
    const old = prevByPath.get(file.path);
    if (old && Object.hasOwn(old, 'after') && curr && (curr.after === null || typeof curr.after === 'string')) {
      const d = diffTexts(old.after, curr.after);
      return { status: 'changed', diffStatus: d.status, additions: d.additions, deletions: d.deletions, before: old.after, hunks: d.hunks };
    }
    return { status: 'changed', unavailable: true, additions: 0, deletions: 0, hunks: [] };
  });
}

function needsAttention(step, delta) {
  if (!step) return true;
  if (step.kind === 'finding') return delta.findingStatus[step.finding] !== 'carried' || delta.changedFindings?.includes(step.finding) || delta.uncomparedFindings?.includes(step.finding) || delta.goalStatus[step.intent] === 'updated';
  return (step.groups ?? [step]).some(g => delta.goalStatus[g.intent] !== 'unchanged');
}

// The first review-loop format folded the literal index line into an opaque hash.
// Try Git's abbreviated spellings without rehashing the hunk text for each width.
function matchesAbbreviatedIndex(file, digest) {
  const index = file.metadata?.find(line => line.startsWith('index '));
  const match = /^index ([a-f0-9]+)\.\.([a-f0-9]+)(.*)$/.exec(index ?? '');
  if (!match) return false;
  const [, before, after, mode] = match;
  const fields = JSON.stringify([hunkContent(file.hunks), file.status, file.oldPath]);
  const prefix = createHash('sha256').update(fields.slice(0, -1) + ',');
  for (let width = 4; width < Math.max(before.length, after.length); width++) {
    const line = `index ${before.slice(0, width)}..${after.slice(0, width)}${mode}`;
    const metadata = file.metadata.map(value => value === index ? line : value);
    if (prefix.copy().update(JSON.stringify(metadata) + ']').digest('hex') === digest) return true;
  }
  return false;
}

function compareFile(old, current, file) {
  if (!old) return 'added';
  if (['oldPath', 'status', 'additions', 'deletions'].some(k => old[k] !== current[k]) ||
    (Object.hasOwn(old, 'after') && Object.hasOwn(current, 'after') && old.after !== current.after)) return 'changed';
  if (!Object.hasOwn(old, 'binary')) {
    if (old.patchHash !== current.rowHash) return 'changed';
    if (current.binary && typeof old.after === 'string') return 'changed';
    return current.binary ? 'uncompared' : 'unchanged';
  }
  if (old.binary !== current.binary || (old.mode && current.mode && old.mode !== current.mode)) return 'changed';
  const ids = entry => entry.metadata?.find(line => line.startsWith('index '))?.split(' ')[1].split('..');
  const currentIds = ids(current);
  if (old.rowHash) {
    if (old.rowHash !== current.rowHash) return 'changed';
    const modes = entry => entry.metadata?.filter(line => !line.startsWith('index '));
    if (JSON.stringify(modes(old)) !== JSON.stringify(modes(current))) return 'changed';
    const previousIds = ids(old);
    if (previousIds && currentIds && previousIds.some((id, i) => !id.startsWith(currentIds[i]) && !currentIds[i].startsWith(id))) return 'changed';
    if (current.binary && ![previousIds, currentIds].every(pair => pair?.every(id => [40, 64].includes(id.length)))) return 'uncompared';
    return 'unchanged';
  }
  if (current.binary && !currentIds?.every(id => [40, 64].includes(id.length))) return 'uncompared';
  if (old.patchHash === current.patchHash) return 'unchanged';
  if (matchesAbbreviatedIndex(file, old.patchHash)) return current.binary ? 'uncompared' : 'unchanged';
  if (current.binary) {
    const modes = file.metadata?.filter(line => !line.startsWith('index '));
    if (old.patchHash === claimHash([[], file.status, file.oldPath, modes])) return 'uncompared';
  }
  return 'changed';
}

export function computeDelta(prev, currentFiles, currentMap, review = {}, skeleton = {}, analyzed, code = [], currentClaims) {
  if (!prev) return null;
  const map = analyzed ?? analyze(currentMap, currentFiles);
  const round = prev.round + 1;
  const files = { added: [], changed: [], removed: [], unchanged: [] };
  const oldFiles = new Map(prev.files.map(f => [f.path, f]));
  const fileStatus = Object.create(null);
  const fileReasons = new Map();
  const uncomparedFiles = [];
  for (const [i, file] of currentFiles.entries()) {
    const old = oldFiles.get(file.path);
    const current = fileSummary(file, code[i]);
    const status = compareFile(old, current, file);
    if (status === 'changed') {
      const reason = old.mode && current.mode && old.mode !== current.mode ? 'File mode changed'
        : file.binary ? 'Binary file changed' : 'File changed';
      fileReasons.set(file.path, `${reason}: ${file.path}.`);
    }
    (status === 'uncompared' ? uncomparedFiles : files[status]).push(file.path);
    fileStatus[file.path] = status;
    oldFiles.delete(file.path);
  }
  const renamedFrom = new Set(currentFiles.map(f => f.oldPath).filter(Boolean));
  for (const path of [...oldFiles.keys()]) {
    if (renamedFrom.has(path)) { oldFiles.delete(path); continue; }
    files.removed.push(path);
    fileStatus[path] = 'removed';
  }
  const goals = { added: [], updated: [], unchanged: [] };
  const goalReasons = Object.create(null);
  const goalStatus = Object.create(null);
  const previousGoals = new Map(prev.intents.map(g => [g.id, g]));
  const uncomparedGoals = [];
  for (const goal of map.intents) {
    const old = previousGoals.get(goal.id);
    const current = goalSummary(goal, currentFiles, map);
    const paths = [...(old?.files ?? []), ...current.files];
    const changedClaim = old && (old.claimHash ? old.claimHash !== current.claimHash :
      old.title !== current.title || old.housekeeping !== current.housekeeping ||
      JSON.stringify([...old.files].sort()) !== JSON.stringify([...current.files].sort()));
    const changedFile = paths.some(p => !['unchanged', 'uncompared'].includes(fileStatus[p]));
    const status = !old ? 'added' : changedClaim || changedFile ? 'updated' :
      !old.claimHash || paths.some(p => fileStatus[p] === 'uncompared') ? 'uncompared' : 'unchanged';
    if (status === 'updated') goalReasons[goal.id] = paths.map(p => fileReasons.get(p)).find(Boolean) ?? 'The goal, its claims or its files changed.';
    if (status === 'uncompared') goalReasons[goal.id] = 'The earlier round did not record enough information to compare this goal.';
    (status === 'uncompared' ? uncomparedGoals : goals[status]).push(goal.id);
    goalStatus[goal.id] = status;
  }
  const findings = { added: [], carried: [], resolved: [] };
  const findingStatus = Object.create(null);
  const previousFindings = new Map(prev.findings.map(f => [f.id, f]));
  const changedFindings = [];
  const uncomparedFindings = [];
  for (const finding of map.findings) {
    const { id } = finding;
    const old = previousFindings.get(id);
    if (old) {
      const changed = old.claimHash ? old.claimHash !== claimHash(findingClaim(finding, map.intents)) :
        ['title', 'severity', 'intent', 'path', 'line'].some(k => old[k] !== finding[k]);
      if (changed) changedFindings.push(id);
      else if (!old.claimHash) uncomparedFindings.push(id);
    }
    const status = previousFindings.delete(id) ? 'carried' : 'added';
    findings[status].push(id);
    findingStatus[id] = status;
  }
  for (const { id, title, severity, intent } of previousFindings.values()) findings.resolved.push({ id, title, severity, intent });
  const delta = { round, previousRound: prev.round, capturedAt: skeleton.updatedAt ?? skeleton.createdAt ?? prev.capturedAt,
    removedFiles: files.removed,
    revertedFiles: Array.from(oldFiles.values(), f => ({ path: f.path, prevAdditions: f.additions, prevDeletions: f.deletions })),
    earlierVerdicts: Object.fromEntries(map.findings.filter(f => f.earlierVerdict).map(f => [f.id, f.earlierVerdict.verdict])),
    uncomparedFiles, uncomparedGoals, uncomparedFindings, files, fileStatus, goals, goalStatus, goalReasons, findings, findingStatus, changedFindings };
  const steps = new Map(map.reviewPlan.map(step => [step.id, step]));
  const decisions = new Set([...Object.keys(review.understood ?? {}), ...Object.keys(review.recheck ?? {})]);
  const claims = currentClaims ?? decisionClaims(map, currentFiles, review.dismissed);
  delta.recheckSteps = [...decisions].filter(id => review.recheck?.[id] === round || (review.understood?.[id] &&
    (review.claims?.understood?.[id] ? claims.understood[id] !== review.claims.understood[id] : needsAttention(steps.get(id), delta))));
  return delta;
}

export function reconcileReviewForRound(review, delta, prevPlan, nextRound, currentClaims) {
  const next = { ...review, finishedAt: null, finishDeliveredAt: null, closedAt: null, delivered: { ...review.delivered, finished: false },
    understood: { ...review.understood }, visited: { ...review.visited }, recheck: { ...review.recheck } };
  const steps = new Map(prevPlan.map(s => [s.id, s]));
  for (const id of Object.keys(next.understood)) {
    if (review.claims?.understood?.[id] ? !delta.recheckSteps.includes(id) : !needsAttention(steps.get(id), delta)) continue;
    delete next.understood[id];
    next.recheck[id] = nextRound;
  }
  for (const id of Object.keys(next.visited)) if (needsAttention(steps.get(id), delta)) delete next.visited[id];
  next.dismissed = { ...review.dismissed };
  for (const id of Object.keys(next.dismissed)) {
    if (currentClaims?.dismissed[id] && currentClaims.dismissed[id] === review.claims?.dismissed?.[id]) continue;
    if (delta.findingStatus[id] !== 'carried' || delta.changedFindings.includes(id) || delta.uncomparedFindings?.includes(id)) {
      delete next.dismissed[id];
      next.recheck['finding-' + id] = nextRound;
    }
  }
  return next;
}
