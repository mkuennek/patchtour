// Resolve the agent-authored map against the captured diff: validate it and
// derive everything the review app needs, so the browser never guesses.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { reviewIdentity } from './session.js';
import { computeDelta, computeRoundDiffs } from './delta.js';
import { anchorLines } from './diff.js';
import { MIME, openMediaFile, SIDES, tracePlainWarnings } from './evidence.js';
import { stopProofHashes } from './proof.js';
import { focusCrop } from './pixels.js';
import { plainTermsWarning, plainWordIssue, unpairedRun } from './shared.js';
import { applyVerdicts, emptySecondReading } from './verdicts.js';

export const STATUSES = ['added', 'changed', 'removed', 'unchanged'];
export const SEVERITIES = ['high', 'medium', 'low'];
const CHANGE_LINES_LIMIT = 150;
const FILE_KINDS = ['code', 'test', 'other'];
const SOURCE_EXTENSIONS = new Set('py pyi js mjs cjs jsx ts tsx go rs java kt kts cs c h cpp hpp cc cxx hxx swift php rb scala dart lua sh bash zsh sql vue svelte css scss sass less html ex exs erl hrl hs r pl m mm fs fsi fsx clj cljs cljc zig'.split(' '));

function fileKind(path) {
  const segments = path.split('/');
  const name = segments.at(-1);
  if (segments.some((s) => /^(test|tests|spec|specs|__tests__|testing)$/i.test(s))
    || /^(test_.*\..+|conftest\.py)$/i.test(name)
    || /(_test|\.test|\.spec)\..+$/i.test(name)
    || /(?:Test\.(?:java|kt|cs)|Tests\.(?:cs|swift))$/.test(name)) return 'test';
  const ext = name.includes('.') ? name.split('.').at(-1).toLowerCase() : '';
  return SOURCE_EXTENSIONS.has(ext) ? 'code' : 'other';
}

function emptySplit(withFiles = false) {
  return Object.fromEntries(FILE_KINDS.map((kind) => [kind, { ...(withFiles ? { files: 0 } : {}), additions: 0, deletions: 0 }]));
}

// ---------- refs ----------

// "path", "path#2" (hunk), "path:10-20" (new-side lines), "path@old:10-20" (old-side lines)
export function parseRef(ref, files) {
  if (typeof ref !== 'string' || !ref.trim()) return { error: 'ref must be a non-empty string' };
  const whole = files.findIndex((f) => f.path === ref);
  if (whole >= 0) return { file: whole };

  let m = /^(.+?)(@old)?:(\d+)(?:-(\d+))?$/s.exec(ref);
  if (m) {
    const file = files.findIndex((f) => f.path === m[1]);
    if (file < 0) return { error: `"${m[1]}" is not a changed file` };
    const from = Number(m[3]);
    const to = m[4] === undefined ? from : Number(m[4]);
    if (to < from) return { error: `line range ${from}-${to} is backwards` };
    const side = m[2] || files[file].status === 'deleted' ? 'old' : 'new';
    return { file, from, to, side };
  }
  m = /^(.+)#(\d+)$/s.exec(ref);
  if (m) {
    const file = files.findIndex((f) => f.path === m[1]);
    if (file < 0) return { error: `"${m[1]}" is not a changed file` };
    const hunk = Number(m[2]) - 1;
    if (hunk < 0 || hunk >= files[file].hunks.length) {
      return { error: `"${m[1]}" has ${files[file].hunks.length} hunk(s); #${m[2]} does not exist` };
    }
    return { file, hunk };
  }
  return { error: `"${ref}" is not a changed file` };
}

// Returns runs of consecutive rows: [{ file, hunk, from, to }] (row indexes, inclusive).
export function resolveRef(ref, files) {
  const parsed = parseRef(ref, files);
  if (parsed.error) return parsed;
  const file = files[parsed.file];
  const runs = [];

  file.hunks.forEach((hunk, h) => {
    if (parsed.hunk !== undefined && parsed.hunk !== h) return;
    if (parsed.from === undefined) {
      if (hunk.rows.length) runs.push({ file: parsed.file, hunk: h, from: 0, to: hunk.rows.length - 1 });
      return;
    }
    const anchors = parsed.side === 'new' ? anchorLines(hunk) : null;
    let start = -1;
    hunk.rows.forEach(([type, oldNo, newNo], r) => {
      const line = parsed.side === 'old' ? oldNo : type === 'del' ? anchors[r] : newNo;
      const hit = line !== null && line >= parsed.from && line <= parsed.to;
      if (hit && start < 0) start = r;
      if (!hit && start >= 0) { runs.push({ file: parsed.file, hunk: h, from: start, to: r - 1 }); start = -1; }
    });
    if (start >= 0) runs.push({ file: parsed.file, hunk: h, from: start, to: hunk.rows.length - 1 });
  });

  const wholeFile = parsed.hunk === undefined && parsed.from === undefined;
  if (!runs.length && !(wholeFile && !file.hunks.length)) {
    return { error: `"${ref}" matches no lines of the diff` };
  }
  return { file: parsed.file, runs, wholeFile };
}

function globToRegex(glob) {
  let g = glob.endsWith('/') ? `${glob}**` : glob;
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g.startsWith('**/', i)) { re += '(?:[^/]+/)*'; i += 2; }
      else if (g[i + 1] === '*') { re += '.*'; i++; } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function rowKey(file, hunk, row) {
  return `${file}:${hunk}:${row}`;
}

// The first sentence of a change's note: the outline shows it while the change is closed.
// Ends at the first . ! or ? followed by a space, outside inline code and abbreviations.
export function firstSentence(note) {
  const para = String(note || '').trim().split(/\n\s*\n/)[0].replace(/\s*\n\s*/g, ' ');
  if (!para || para.startsWith('```')) return '';
  let tick = false;
  for (let i = 0; i < para.length; i++) {
    const c = para[i];
    if (c === '`') tick = !tick;
    else if (!tick && '.!?'.includes(c) && /\s/.test(para[i + 1] ?? '') && !/\b(?:e\.g|i\.e|etc|vs|cf|approx)\.$/i.test(para.slice(Math.max(0, i - 6), i + 1))) {
      return para.slice(0, i + 1);
    }
  }
  return para;
}

// Describe changed rows that no change covers, as refs the agent can paste.
function describeUncovered(files, covered) {
  const out = [];
  files.forEach((file, f) => {
    file.hunks.forEach((hunk, h) => {
      const anchors = anchorLines(hunk);
      let run = null;
      const flush = () => {
        if (!run) return;
        const ref = run.newFrom !== null
          ? `${file.path}:${run.newFrom}${run.newTo !== run.newFrom ? `-${run.newTo}` : ''}`
          : `${file.path}@old:${run.oldFrom}${run.oldTo !== run.oldFrom ? `-${run.oldTo}` : ''}`;
        out.push({ ref, lines: run.count, file: f, hunk: h, from: run.from, to: run.to });
        run = null;
      };
      hunk.rows.forEach(([type, oldNo, newNo], r) => {
        if (type === 'ctx' || covered.has(rowKey(f, h, r))) { flush(); return; }
        if (!run) run = { from: r, to: r, count: 0, newFrom: null, newTo: null, oldFrom: null, oldTo: null };
        run.to = r;
        run.count++;
        if (type === 'add') { run.newFrom = run.newFrom ?? newNo; run.newTo = newNo; }
        else {
          run.oldFrom = run.oldFrom ?? oldNo; run.oldTo = oldNo;
          // A deletion next to additions is reachable through the new-side range.
          if (file.status !== 'deleted' && run.newFrom === null && hunk.rows[r + 1]?.[0] === 'add') {
            run.newFrom = anchors[r]; run.newTo = anchors[r];
          }
        }
      });
      flush();
    });
  });
  return out;
}

// ---------- analysis (validation + derived data in one pass) ----------
//
// map.json describes a change by intent: `why` it exists, then `intents`, each one an
// independent goal of the change that a reviewer can accept or reject on its own, with
// its before → now, an optional picture, what behaves differently and the changed lines
// that serve it. `system` is the C4 model (system → containers → components) the changes
// are placed on: components own files, intents own lines.

export function analyze(map, files, { rounds = [], media = {}, mediaProblems = [], verdicts = {}, verdictProblem, codeProblems = [], mapError = null } = {}) {
  const errors = [];
  for (const file of files) if (file.pathError) errors.push({ where: 'diff.patch', message: file.pathError });
  const warnings = [...codeProblems];
  const err = (where, message) => errors.push({ where, message });
  const warn = (where, message) => warnings.push({ where, message });
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const str = (v) => typeof v === 'string' && v.trim().length > 0;
  const list = (v) => (Array.isArray(v) ? v : []);
  const text = (v) => (typeof v === 'string' ? v : '');
  const idOk = (where, id) => {
    if (!str(id)) { err(where, 'is required'); return false; }
    if (!/^[A-Za-z0-9._-]+$/.test(id)) { err(where, `"${id}" may only contain letters, digits, ".", "-" and "_"`); return false; }
    return true;
  };

  const result = { errors, warnings, root: null, start: null, elements: [], relations: [], views: {}, why: '', intents: [], limits: [], terms: [], picture: null, tour: [], findings: [], reviewPlan: [], uncovered: [], inventory: [], fileComponent: files.map(() => null) };
  result.secondReading = emptySecondReading();
  if (verdictProblem) warn('verdicts.json', verdictProblem);
  if (!isObj(map)) { err('map.json', mapError ? mapError.replace(/^map\.json\s*/, '') : 'must be a JSON object'); return result; }
  if (map.verdicts !== undefined) err('verdicts', 'does not belong in map.json; only the second reader records verdicts');
  if (!str(map.title)) err('title', 'is required: a short name for the change');
  else if (map.title.length > 60) warn('title', `is ${map.title.length} characters; name the change in under 60, "why" says the rest`);
  // What the reviewer reads before any code: plain words only.
  const plain = (where, value, limit, need = true, strictLength = false) => {
    if (!str(value)) { if (need) err(where, 'is required'); return ''; }
    const issue = plainWordIssue(value);
    if (issue) (issue.error ? err : warn)(where, issue.message);
    if (value.length > limit) (strictLength ? err : warn)(where, `is ${value.length} characters; use at most ${limit}`);
    return value;
  };
  // Maps written for v0.4 had a summary and code on the components: say where things went.
  if (map.summary !== undefined) err('summary', 'is gone: summary points became "intents" (each with its own changes and behaviour), summary.limits is "limits", summary.picture is "picture"');
  if (map.intent !== undefined) err('intent', 'is now called "why"');
  if (!str(map.why)) err('why', 'is required: why the change exists, in one or two plain sentences');
  else result.why = plain('why', map.why, 240);

  if (map.terms !== undefined && !Array.isArray(map.terms)) err('terms', 'must be a list of words and meanings');
  if (list(map.terms).length > 12) err('terms', 'use at most 12 terms');
  const termNames = new Set();
  list(map.terms).forEach((entry, i) => {
    const where = `terms[${i}]`;
    if (!isObj(entry)) return err(where, 'must be an object with "term" and "means"');
    if (!str(entry.term) || !/[\p{L}\p{N}]/u.test(entry.term) || /[`\r\n]/.test(entry.term)) return err(`${where}.term`, 'is required: a word or short phrase without backticks');
    const term = entry.term.trim(), key = term.toLowerCase();
    if (termNames.has(key)) return err(`${where}.term`, 'is already defined');
    termNames.add(key);
    const means = plain(`${where}.means`, entry.means, 140, true, true);
    if (means) result.terms.push({ term, means });
    return undefined;
  });

  const checkOverview = (where, value) => {
    const message = plainTermsWarning(value, result.terms);
    if (message) warn(where, message);
  };
  checkOverview('title', map.title);
  checkOverview('why', map.why);
  list(map.intents).forEach((x, i) => {
    for (const field of ['title', 'before', 'after']) checkOverview(`intents[${i}].${field}`, x?.[field]);
  });
  list(map.findings).forEach((f, i) => {
    for (const field of ['title', 'impact']) checkOverview(`findings[${i}].${field}`, f?.[field]);
  });
  list(map.limits).forEach((value, i) => checkOverview(`limits[${i}]`, value));
  for (const capture of Object.values(media)) {
    if (capture?.kind === 'demo' && capture.frames === 'text') warnings.push(...tracePlainWarnings(capture.id, capture.steps, result.terms));
  }

  // ----- system: the C4 tree -----
  const byId = new Map();
  const element = (where, raw, type, parent) => {
    if (!isObj(raw)) { err(where, 'must be an object'); return null; }
    if (!idOk(`${where}.id`, raw.id)) return null;
    if (byId.has(raw.id) || raw.id === 'context') { err(`${where}.id`, `"${raw.id}" is used twice (ids are shared by people, externals, containers and components)`); return null; }
    if (!str(raw.name)) err(`${where}.name`, 'is required');
    else if (raw.name.length > 28) warn(`${where}.name`, `is ${raw.name.length} characters; names are drawn inside boxes, keep them under 28`);
    if (text(raw.technology).length > 24) warn(`${where}.technology`, `is ${raw.technology.length} characters; name the technology in under 24 ("Python package", "Helm chart")`);
    if (text(raw.description).length > 60) warn(`${where}.description`, `is ${raw.description.length} characters; it is drawn inside the box, keep it under 60`);
    const el = { id: raw.id, type, parent, name: text(raw.name) || raw.id, description: text(raw.description), before: text(raw.before), technology: text(raw.technology),
      status: 'unchanged', children: [], files: [], additions: 0, deletions: 0, split: emptySplit(), findings: [], intents: [], changes: [] };
    byId.set(el.id, el);
    result.elements.push(el);
    if (parent) byId.get(parent).children.push(el.id);
    return el;
  };

  const sys = isObj(map.system) ? map.system : null;
  if (!sys) err('system', 'is required: the system with its containers and components');
  const rootRaw = { id: str(sys?.id) ? sys.id : 'system', name: sys?.name, description: sys?.description };
  const root = element('system', rootRaw, 'system', null);
  if (!root) return result;
  result.root = root.id;
  list(sys?.people).forEach((p, i) => element(`system.people[${i}]`, p, 'person', null));
  list(sys?.externals).forEach((x, i) => element(`system.externals[${i}]`, x, 'external', null));

  if (!Array.isArray(sys?.containers) || !sys.containers.length) err('system.containers', 'needs at least one container (an application, service or library that is built and run as a unit)');
  list(sys?.containers).forEach((rawContainer, ci) => {
    const cw = `system.containers[${ci}]`;
    const container = element(cw, rawContainer, 'container', root.id);
    if (!container) return;
    if (rawContainer.status !== undefined && !['added', 'removed'].includes(rawContainer.status)) err(`${cw}.status`, 'may only be added or removed; otherwise leave it out and it is derived from the components');
    // An invalid status was reported above; the container then derives its status like any other.
    container.authored = ['added', 'removed'].includes(rawContainer.status) ? rawContainer.status : null;
    if (!Array.isArray(rawContainer.components) || !rawContainer.components.length) err(`${cw}.components`, 'needs at least one component');
    list(rawContainer.components).forEach((raw, i) => {
      const where = `${cw}.components[${i}]`;
      const c = element(where, raw, 'component', container.id);
      if (!c) return;
      if (!STATUSES.includes(raw.status)) err(`${where}.status`, `must be one of ${STATUSES.join(', ')}`);
      else c.status = raw.status;
      for (const field of ['changes', 'behaviour']) {
        if (raw[field] !== undefined) err(`${where}.${field}`, `components no longer carry ${field}: move them into the intent they serve ("intents[].${field}")`);
      }
      if (raw.files !== undefined && (!Array.isArray(raw.files) || raw.files.some((p) => !str(p)))) err(`${where}.files`, 'must be a list of paths or globs');
      const patterns = list(raw.files).filter(str).map(globToRegex);
      files.forEach((file, f) => {
        if (result.fileComponent[f] !== null) return;
        if (patterns.some((re) => re.test(file.path) || (file.oldPath && re.test(file.oldPath)))) { result.fileComponent[f] = c.id; c.files.push(f); }
      });
      for (const f of c.files) {
        const counts = c.split[fileKind(files[f].path)];
        c.additions += files[f].additions; c.deletions += files[f].deletions;
        counts.additions += files[f].additions; counts.deletions += files[f].deletions;
      }
      if (c.status !== 'unchanged' && !c.files.length) warn(where, `"${c.id}" is marked ${c.status} but owns no changed file; set "files" or mark it unchanged`);
      if (c.status === 'unchanged' && c.files.length) warn(where, `"${c.id}" is marked unchanged but owns changed files (${c.files.map((f) => files[f].path).join(', ')})`);
    });
  });
  files.forEach((file, f) => {
    if (result.fileComponent[f] === null) warn('system', `changed file "${file.path}" belongs to no component; add it to a component's "files"`);
  });
  const components = result.elements.filter((x) => x.type === 'component');

  // ----- intents: the goals of the change, each with the lines that serve it -----
  const covered = new Map(); // rowKey -> [change key]
  const wholeFileRefs = new Set();
  const pendingRows = []; // behaviour rows whose finding id is checked once findings are known
  const pendingSeen = []; // behaviour rows whose tour stop is checked once the tour is known
  const pendingShow = []; // authored storyboard choices, checked once the tour is known
  const pendingFindingSeen = []; // findings that cite a tour stop, checked once the tour is known
  const pendingContradicted = []; // contradicted rows, whose finding should cite a capture
  const intentById = new Map();
  let housekeeping = null;
  const numbered = [];
  if (!Array.isArray(map.intents) || !map.intents.length) err('intents', 'needs at least one intent: an independent goal of the change, with its before, now and the changes that serve it');
  const pendingAlso = [];
  list(map.intents).forEach((raw, i) => {
    const where = `intents[${i}]`;
    if (!isObj(raw)) return err(where, 'must be an object');
    if (!idOk(`${where}.id`, raw.id)) return undefined;
    if (intentById.has(raw.id)) return err(`${where}.id`, `"${raw.id}" is used twice`);
    const hk = raw.housekeeping === true;
    if (hk && housekeeping) return err(`${where}.housekeeping`, `"${housekeeping.id}" is already the housekeeping intent; put all housekeeping changes into that one`);
    const intent = { id: raw.id, title: '', before: '', after: '', housekeeping: hk, number: null, picture: null, behaviour: [], changes: [], components: [], files: [], findings: [],
      additions: 0, deletions: 0, split: emptySplit(), where, rawPicture: raw.picture };
    intent.title = plain(`${where}.title`, raw.title, 70) || raw.id;
    intent.before = plain(`${where}.before`, raw.before, 110, !hk);
    intent.after = plain(`${where}.after`, raw.after, 110, !hk);
    if (raw.show !== undefined) pendingShow.push({ where: `${where}.show`, id: raw.show, intent });
    intentById.set(intent.id, intent);
    if (hk) housekeeping = intent; else numbered.push(intent);

    // what behaves differently
    if (raw.behaviour !== undefined && !Array.isArray(raw.behaviour)) err(`${where}.behaviour`, 'must be an array');
    list(raw.behaviour).forEach((row, j) => {
      const bw = `${where}.behaviour[${j}]`;
      if (!isObj(row)) return err(bw, 'must be an object');
      if (row.verdict !== undefined) err(`${bw}.verdict`, 'does not belong in map.json; only the second reader records verdicts');
      for (const field of ['when', 'after']) if (!str(row[field])) err(`${bw}.${field}`, 'is required: non-empty text');
      if (!str(row.before)) err(`${bw}.before`, 'is required: what happened in this situation before. If it could not occur, say why ("No config files were read")');
      if (row.test !== undefined && typeof row.test !== 'string') err(`${bw}.test`, 'must be a string, or be left out');
      if (!['yes', 'partly', 'no'].includes(row.tested)) err(`${bw}.tested`, 'must be yes, partly or no: is the new behaviour pinned by a test?');
      for (const [field, limit] of [['when', 80], ['before', 160], ['after', 160], ['test', 120]]) {
        if (text(row[field]).length > limit) warn(`${bw}.${field}`, `is ${row[field].length} characters; keep it under ${limit}`);
      }
      if (row.finding !== undefined) pendingRows.push({ where: `${bw}.finding`, id: row.finding, intent: intent.id });
      // The author's flag that the capture this row cites shows something else than the row
      // claims. Never guessed by the tool: it needs the capture and the finding that says so.
      if (row.contradicted !== undefined && typeof row.contradicted !== 'boolean') err(`${bw}.contradicted`, 'is true when the capture this row cites contradicts its claim, or is left out');
      else if (row.contradicted === true) {
        if (row.seen === undefined) err(`${bw}.contradicted`, 'needs "seen": the id of the tour stop whose capture contradicts the claim');
        if (row.finding === undefined) err(`${bw}.contradicted`, 'needs "finding": the id of the finding that says what the capture shows instead');
      }
      const entry = { when: text(row.when), before: text(row.before), after: text(row.after), tested: row.tested, test: text(row.test), finding: row.finding ?? null, seen: null, contradicted: row.contradicted === true };
      if (entry.contradicted && row.finding !== undefined) pendingContradicted.push({ where: `${bw}.contradicted`, id: row.finding });
      // The tour stop that shows this behaviour running; checked once the tour is read.
      if (row.seen !== undefined) pendingSeen.push({ where: `${bw}.seen`, id: row.seen, intent: intent.id, row: entry, index: j });
      intent.behaviour.push(entry);
      return undefined;
    });
    if (intent.behaviour.length > 5) warn(`${where}.behaviour`, `has ${intent.behaviour.length} rows; keep the 1-5 a reviewer must know, most important first`);

    // the changes: the lines that serve this goal, in pieces small enough to read
    if (!Array.isArray(raw.changes) || !raw.changes.length) err(`${where}.changes`, 'needs at least one change: the changed lines that serve this goal');
    const seen = new Set();
    const mineAll = new Set();
    list(raw.changes).forEach((p, j) => {
      const pw = `${where}.changes[${j}]`;
      if (!isObj(p)) return err(pw, 'must be an object');
      if (!idOk(`${pw}.id`, p.id)) return undefined;
      if (seen.has(p.id)) return err(`${pw}.id`, `"${p.id}" is used twice in this intent`);
      seen.add(p.id);
      if (!str(p.title)) err(`${pw}.title`, 'is required');
      if (!Array.isArray(p.refs) || !p.refs.length) err(`${pw}.refs`, 'needs at least one ref into the diff');
      const change = { key: `${intent.id}/${p.id}`, id: p.id, intent: intent.id, title: text(p.title) || p.id, note: text(p.note), gist: firstSentence(p.note), mechanical: p.mechanical === true,
        excerpts: [], files: [], components: [], findings: [], also: [], additions: 0, deletions: 0, split: emptySplit() };
      // Code that other intents need too: it lives here, and is listed on their pages as well.
      if (p.also !== undefined) {
        if (!Array.isArray(p.also) || p.also.some((id) => !str(id))) err(`${pw}.also`, 'is a list of ids of other intents that also depend on this change');
        else pendingAlso.push({ where: `${pw}.also`, change, ids: p.also });
      }
      if (p.note !== undefined && typeof p.note !== 'string') err(`${pw}.note`, 'must be markdown text');
      else if (!change.mechanical && !str(p.note)) warn(`${pw}.note`, 'is empty: the outline shows a closed change by its title and the first sentence of its note; say what to notice');
      else if (change.gist.length > 160) warn(`${pw}.note`, `starts with a sentence of ${change.gist.length} characters; the outline shows it while the change is closed, so make it stand alone in under 160`);
      const mine = new Set();
      list(p.refs).forEach((ref, k) => {
        const res = resolveRef(ref, files);
        if (res.error) return err(`${pw}.refs[${k}]`, res.error);
        if (res.wholeFile) wholeFileRefs.add(res.file);
        if (!change.files.includes(res.file)) change.files.push(res.file);
        for (const run of res.runs) {
          change.excerpts.push(run);
          for (let r = run.from; r <= run.to; r++) {
            const rk = rowKey(run.file, run.hunk, r);
            const type = files[run.file].hunks[run.hunk].rows[r][0];
            if (type === 'ctx' || mine.has(rk)) continue;
            mine.add(rk);
            const kind = fileKind(files[run.file].path);
            if (type === 'add') { change.additions++; change.split[kind].additions++; } else { change.deletions++; change.split[kind].deletions++; }
            if (!mineAll.has(rk)) {
              mineAll.add(rk);
              if (type === 'add') { intent.additions++; intent.split[kind].additions++; } else { intent.deletions++; intent.split[kind].deletions++; }
            }
            if (!covered.has(rk)) covered.set(rk, []);
            covered.get(rk).push(change.key);
          }
        }
        return undefined;
      });
      change.excerpts = mergeRuns(change.excerpts);
      // A change belongs to every component that owns one of its files.
      change.components = components.filter((c) => change.files.some((f) => result.fileComponent[f] === c.id)).map((c) => c.id);
      for (const f of change.files) if (!intent.files.includes(f)) intent.files.push(f);
      if (!change.mechanical && change.additions + change.deletions > CHANGE_LINES_LIMIT) {
        warn(pw, `covers ${change.additions + change.deletions} changed lines; split it into changes that each explain one idea (or mark it "mechanical": true)`);
      }
      intent.changes.push(change);
      return undefined;
    });
    intent.components = components.filter((c) => intent.changes.some((x) => x.components.includes(c.id))).map((c) => c.id);
    const touchesCode = intent.changes.some((x) => !x.mechanical && x.files.some((f) => fileKind(files[f].path) === 'code'));
    if (!hk && touchesCode && !intent.behaviour.length) {
      warn(`${where}.behaviour`, 'add behaviour rows: what a user or caller would notice. For a pure refactor write one row saying behaviour is unchanged and how that is tested');
    }
    return undefined;
  });
  if (numbered.length > 6) warn('intents', `has ${numbered.length} intents; a reviewer keeps up to about 6 goals apart. Merge the ones that only make sense together`);
  if (housekeeping && !numbered.length) warn('intents', 'has only a housekeeping intent; describe the change as an ordinary intent with a before and a now');
  numbered.forEach((x, i) => { x.number = i + 1; });
  result.intents = [...numbered, ...(housekeeping ? [housekeeping] : [])];
  // A change may serve other intents too. They list it as shared, so that everything one
  // goal depends on can be seen from that goal's page.
  for (const x of result.intents) x.shared = [];
  for (const { where, change, ids } of pendingAlso) {
    ids.forEach((id, k) => {
      if (!intentById.has(id)) return err(`${where}[${k}]`, `"${id}" is not an intent id`);
      if (id === change.intent) return err(`${where}[${k}]`, 'names its own intent; "also" lists the other intents that depend on this change');
      if (!change.also.includes(id)) { change.also.push(id); intentById.get(id).shared.push(change.key); }
      return undefined;
    });
  }
  // Components learn which intents and changes touch their files, in reading order.
  for (const intent of result.intents) {
    for (const change of intent.changes) {
      for (const id of change.components) {
        const c = byId.get(id);
        if (!c.intents.includes(intent.id)) c.intents.push(intent.id);
        c.changes.push(change.key);
      }
    }
  }
  for (const c of components) {
    if (c.status !== 'unchanged' && c.files.length && !c.changes.length) warn(`system`, `component "${c.id}" owns changed files that no intent's change shows`);
  }

  // coverage: every changed line belongs to a change of some intent
  result.uncovered = describeUncovered(files, covered);
  for (const u of result.uncovered) err('coverage', `${u.ref} (${u.lines} changed line${u.lines === 1 ? '' : 's'}) is not explained by any change; add this ref to a change of the intent it serves`);
  files.forEach((file, f) => {
    if (!file.hunks.length && !wholeFileRefs.has(f)) err('coverage', `${file.path} (${file.binary ? 'binary' : file.status}, no text diff) is not referenced by any change; add "${file.path}" to a change's refs`);
  });

  // relations: who uses whom at run time
  list(sys?.relations).forEach((e, i) => {
    const where = `system.relations[${i}]`;
    if (!isObj(e)) return err(where, 'must be an object');
    for (const end of ['from', 'to']) {
      if (!byId.has(e[end])) return err(`${where}.${end}`, `"${e[end]}" is not the id of a person, external system, container or component`);
      if (e[end] === root.id) return err(`${where}.${end}`, 'point at a container or component inside the system, not at the system itself');
    }
    if (e.from === e.to) return err(where, 'connects an element to itself');
    if (e.status !== undefined && !['added', 'removed', 'unchanged'].includes(e.status)) err(`${where}.status`, 'must be added, removed or unchanged');
    if (text(e.label).length > 28) warn(`${where}.label`, `is ${e.label.length} characters; keep relation labels under 28`);
    result.relations.push({ from: e.from, to: e.to, label: text(e.label), status: ['added', 'removed'].includes(e.status) ? e.status : 'unchanged' });
    return undefined;
  });
  if (result.relations.length > Math.max(components.length, 4) * 2) warn('system.relations', 'the map will be hard to read: keep relations for run-time use (calls, reads, sends) and drop those that only share a data type');

  // ----- findings -----
  const allChanges = result.intents.flatMap((x) => x.changes);
  const locate = (pathName, line) => {
    const f = files.findIndex((x) => x.path === pathName);
    if (f < 0) return { file: null, row: null };
    const side = files[f].status === 'deleted' ? 1 : 2;
    for (let h = 0; h < files[f].hunks.length; h++) {
      const r = files[f].hunks[h].rows.findIndex((row) => row[side] === line);
      if (r >= 0) return { file: f, row: { file: f, hunk: h, row: r } };
    }
    return { file: f, row: null };
  };
  const changeAt = (row) => {
    const keys = covered.get(rowKey(row.file, row.hunk, row.row));
    if (keys) return keys[0];
    const x = allChanges.find((c) => c.excerpts.some((e) => e.file === row.file && e.hunk === row.hunk && row.row >= e.from && row.row <= e.to));
    return x ? x.key : null;
  };
  // A place in the code a diagram step or a finding points at.
  const target = (where, file, line) => {
    if (file === undefined) return null;
    if (!Number.isInteger(line)) { err(`${where}.line`, 'is required with "file"'); return null; }
    const at = locate(file, line);
    if (!at.row) { warn(where, `${file}:${line} is not a line of the diff, so it will not link to the code`); return null; }
    const change = changeAt(at.row);
    return { path: file, line, row: at.row, change, intent: change ? change.split('/')[0] : null, component: result.fileComponent[at.file] };
  };

  const pendingSteps = [];
  // A step of a picture may lead somewhere: to the changes that implement it (on an
  // intent's picture or a finding's diagram), or to an intent (on the whole-change picture).
  // A step that names a line but no changes leads to the change that shows the line.
  const stepLinks = (sw, s, step, ctx) => {
    step.changes = [];
    step.intent = null;
    if (s.changes !== undefined) {
      if (!Array.isArray(s.changes) || s.changes.some((id) => !str(id))) err(`${sw}.changes`, 'is a list of change ids of this intent');
      else if (!ctx.intent) err(`${sw}.changes`, ctx.summary ? 'the whole-change picture leads to intents, not to code: name the step\'s "intent" instead' : 'needs an intent: this diagram belongs to no intent, so its steps cannot lead to changes');
      else {
        s.changes.forEach((id, k) => {
          const change = ctx.intent.changes.find((x) => x.id === id);
          if (!change) err(`${sw}.changes[${k}]`, `"${id}" is not a change of intent "${ctx.intent.id}" (its changes: ${ctx.intent.changes.map((x) => x.id).join(', ')})`);
          else if (!step.changes.includes(change.key)) step.changes.push(change.key);
        });
      }
    }
    if (!step.changes.length && step.target?.change && ctx.intent && step.target.intent === ctx.intent.id) step.changes.push(step.target.change);
    if (s.intent !== undefined) {
      if (!intentById.has(s.intent)) err(`${sw}.intent`, `"${s.intent}" is not an intent id`);
      else step.intent = s.intent;
    }
  };
  // An intent's flow or sequence should lead to its code; the whole-change one to its intents.
  const leads = (where, d, ctx) => {
    if (!d || !['flow', 'sequence'].includes(d.type) || d.steps.length < 2) return;
    if (ctx.summary && !d.steps.some((x) => x.intent)) warn(`${where}.steps`, 'no step names its "intent"; a step that does opens that intent\'s page');
    if (ctx.intent && !ctx.finding && !d.steps.some((x) => x.changes.length)) warn(`${where}.steps`, 'no step names its "changes"; a step that does opens the code that makes it so');
  };
  const diagram = (where, raw, ctx = {}) => {
    if (raw === undefined || raw === null) return null;
    if (!isObj(raw)) { err(where, 'must be an object'); return null; }
    const caption = text(raw.caption);
    if (raw.type === 'shape') {
      plain(`${where}.caption`, raw.caption, 110, true, true);
      const string = (aw, value, limit, { optional = false, empty = false } = {}) => {
        if (optional && value === undefined) return null;
        if (typeof value !== 'string' || (!empty && !value.trim()) || /[\r\n]/.test(value)) {
          err(aw, `must be ${empty ? '' : 'non-empty '}text on one line`);
          return null;
        }
        if (value.length > limit) err(aw, `is ${value.length} characters; use at most ${limit}`);
        return empty ? value : value.trim();
      };
      const of = string(`${where}.of`, raw.of, 60);
      const side = (key) => {
        const fields = new Map();
        if (raw[key] !== undefined && !Array.isArray(raw[key])) err(`${where}.${key}`, 'must be a list of fields');
        list(raw[key]).forEach((field, i) => {
          const aw = `${where}.${key}[${i}]`;
          if (!isObj(field)) return err(aw, 'must be a field object');
          const name = string(`${aw}.name`, field.name, 64);
          if (!name) return;
          if (fields.has(name)) return err(`${aw}.name`, `"${name}" is used twice on this side`);
          const kind = string(`${aw}.kind`, field.kind, 48);
          const example = string(`${aw}.example`, field.example, 100, { optional: true, empty: true });
          const note = field.note === undefined ? '' : plain(`${aw}.note`, field.note, 110, true, true).trim();
          const was = string(`${aw}.was`, field.was, 64, { optional: true });
          if (key === 'before' && field.was !== undefined) err(`${aw}.was`, 'belongs on the renamed field in "now"');
          fields.set(name, { name, kind, example, note, was, where: aw });
        });
        return fields;
      };
      const before = side('before'), now = side('now');
      if (!before.size && !now.size) err(where, 'needs at least one field in "before" or "now"');
      const used = new Set();
      const value = ({ name, kind, example, note }) => ({ name, kind, example, note });
      const fields = [...now.values()].map((field) => {
        let old = before.get(field.name), renamed = false;
        if (field.was) {
          const from = before.get(field.was);
          if (!from || now.has(field.was) || old || used.has(field.was)) err(`${field.where}.was`, 'must name a field in "before" that is matched only by this rename');
          else { old = from; renamed = true; }
        }
        if (old) used.add(old.name);
        const changed = Boolean(old && (old.kind !== field.kind || old.note !== field.note));
        return { status: renamed ? 'renamed' : !old ? 'new' : changed ? 'changed' : 'unchanged', changed, before: old ? value(old) : null, now: value(field) };
      });
      for (const old of before.values()) if (!used.has(old.name)) fields.push({ status: 'removed', changed: false, before: value(old), now: null });
      return { type: 'shape', caption, of, fields };
    }
    if (raw.type === 'flow') {
      // One stage of a process. Used for the single row of `steps` and for both lanes.
      const stage = (sw, s) => {
        if (!isObj(s)) { err(sw, 'must be an object'); return null; }
        if (!str(s.label)) { err(`${sw}.label`, 'is required: the stage in two or three words'); return null; }
        if (s.label.length > 30) warn(`${sw}.label`, `is ${s.label.length} characters; name the stage in under 30`);
        if (text(s.note).length > 80) warn(`${sw}.note`, `is ${s.note.length} characters; say it in under 80`);
        if (s.change !== undefined && !['new', 'changed', 'removed'].includes(s.change)) { err(`${sw}.change`, 'must be new, changed or removed, or be left out for a stage the change does not touch'); return null; }
        if (s.element !== undefined && (!byId.has(s.element) || s.element === root.id)) { err(`${sw}.element`, `"${s.element}" is not the id of a person, external system, container or component`); return null; }
        const step = { id: str(s.id) ? s.id : null, label: s.label, note: text(s.note), change: s.change ?? null, approval: s.approval === true, element: s.element ?? null, finding: null, target: target(sw, s.file, s.line), fails: null };
        stepLinks(sw, s, step, ctx);
        if (s.finding !== undefined) pendingSteps.push({ where: `${sw}.finding`, id: s.finding, step });
        // What happens when the stage fails: a branch drawn under it.
        if (s.else !== undefined) {
          const ew = `${sw}.else`;
          if (!isObj(s.else) || !str(s.else.label)) err(`${ew}.label`, 'is required: what happens when this stage fails, in two or three words');
          else {
            if (s.else.label.length > 30) warn(`${ew}.label`, `is ${s.else.label.length} characters; keep it under 30`);
            if (text(s.else.note).length > 80) warn(`${ew}.note`, `is ${s.else.note.length} characters; say it in under 80`);
            const branch = { label: s.else.label, note: text(s.else.note), finding: null, target: target(ew, s.else.file, s.else.line) };
            stepLinks(ew, s.else, branch, ctx);
            if (s.else.finding !== undefined) pendingSteps.push({ where: `${ew}.finding`, id: s.else.finding, step: branch });
            step.fails = branch;
          }
        }
        return step;
      };
      const row = (key) => list(raw[key]).map((s, i) => stage(`${where}.${key}[${i}]`, s)).filter(Boolean);
      const laned = raw.before !== undefined || raw.now !== undefined;
      if (laned && raw.steps !== undefined) err(`${where}.steps`, 'use either "steps" (one row) or "before" and "now" (two aligned rows), not both');
      if (!laned) {
        const steps = row('steps');
        for (const x of steps) if (!x.change && x.note) x.change = 'changed';
        if (steps.length < 2) err(`${where}.steps`, 'needs at least two stages');
        if (steps.length > 7) warn(`${where}.steps`, `has ${steps.length} stages; a flow is read at a glance up to about 6`);
        if (steps.length && !steps.some((x) => x.change)) warn(`${where}.steps`, 'marks no stage as changed; give the stages the change touches a "note" saying what is different there');
        const d = { type: 'flow', caption, steps, lanes: null };
        leads(where, d, ctx);
        return d;
      }
      // Two lanes: the process before and now. Stages are matched by id, so the picture can
      // line up what stayed, and show what is new, gone, changed or moved.
      const before = row('before'), now = row('now');
      for (const [key, lane] of [['before', before], ['now', now]]) {
        if (lane.length < 1) err(`${where}.${key}`, 'needs at least one stage');
        if (lane.length > 7) warn(`${where}.${key}`, `has ${lane.length} stages; a lane is read at a glance up to about 6`);
        const seen = new Set();
        lane.forEach((x, i) => {
          if (!x.id) err(`${where}.${key}[${i}].id`, 'is required in a two-lane flow: the same id in "before" and "now" marks the same stage');
          else if (seen.has(x.id)) err(`${where}.${key}[${i}].id`, `"${x.id}" is used twice in this lane`);
          seen.add(x.id);
        });
      }
      // Longest common subsequence of ids: the stages that kept their order.
      const n = before.length, m = now.length;
      const lcs = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
        lcs[i][j] = before[i].id && before[i].id === now[j].id ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
      }
      const columns = [];
      let i = 0, j = 0;
      while (i < n || j < m) {
        if (i < n && j < m && before[i].id && before[i].id === now[j].id) { columns.push({ before: i++, now: j++ }); continue; }
        if (j >= m || (i < n && lcs[i + 1][j] > lcs[i][j + 1])) columns.push({ before: i++, now: null });
        else columns.push({ before: null, now: j++ });
      }
      const kept = new Set(columns.filter((c) => c.before !== null && c.now !== null).map((c) => now[c.now].id));
      const inBefore = new Set(before.map((x) => x.id)), inNow = new Set(now.map((x) => x.id));
      for (const x of before) x.change = !inNow.has(x.id) ? 'removed' : kept.has(x.id) ? null : 'moved';
      for (const x of now) x.change = !inBefore.has(x.id) ? 'new' : !kept.has(x.id) ? 'moved' : x.change === 'changed' || x.note ? 'changed' : null;
      if (![...before, ...now].some((x) => x.change)) warn(where, 'before and now are the same; give the stages that behave differently a "note", or leave the picture out');
      const d = { type: 'flow', caption, steps: now, lanes: { before, now, columns } };
      leads(where, d, ctx);
      return d;
    }
    if (raw.type === 'structure') {
      if (!Array.isArray(raw.show) || raw.show.length < 2) { err(`${where}.show`, 'lists the ids of at least two elements to draw, before and after'); return null; }
      const show = [...new Set(raw.show)].filter((id, i) => (byId.has(id) && id !== root.id) || (err(`${where}.show[${i}]`, `"${id}" is not the id of a person, external system, container or component`), false));
      if (show.length > 8) warn(`${where}.show`, `draws ${show.length} boxes; a picture is read at a glance up to about 6`);
      const moved = show.some((id) => ['added', 'removed'].includes(byId.get(id).status))
        || result.relations.some((r) => r.status !== 'unchanged' && show.includes(r.from) && show.includes(r.to));
      if (!moved) warn(where, 'nothing in this picture is added or removed, so before and after look the same; use a "flow", a "sequence", or no picture');
      return { type: 'structure', caption, show };
    }
    if (raw.type === 'sequence') {
      const actors = [];
      list(raw.actors).forEach((a, i) => {
        const actor = typeof a === 'string' ? { id: a, element: a } : a;
        if (!isObj(actor) || !str(actor.id)) return err(`${where}.actors[${i}]`, 'is an element id, or { "id", "element", "label" }');
        const el = byId.get(actor.element ?? actor.id);
        if (!el) return err(`${where}.actors[${i}]`, `"${actor.element ?? actor.id}" is not an element of the system; an actor is always one of its elements`);
        if (actors.some((x) => x.id === actor.id)) return err(`${where}.actors[${i}].id`, `"${actor.id}" is used twice`);
        actors.push({ id: actor.id, element: el.id, label: text(actor.label) || el.name });
        return undefined;
      });
      if (actors.length < 2) err(`${where}.actors`, 'needs at least two actors');
      if (actors.length > 6) warn(`${where}.actors`, `has ${actors.length} actors; a sequence stays readable up to about 5`);
      const steps = [];
      list(raw.steps).forEach((s, i) => {
        const sw = `${where}.steps[${i}]`;
        if (!isObj(s)) return err(sw, 'must be an object');
        if (!str(s.text)) return err(`${sw}.text`, 'is required');
        const has = (id) => actors.some((a) => a.id === id);
        const step = { from: null, to: null, at: null, text: s.text, reply: s.reply === true, alert: s.alert === true, finding: null, target: target(sw, s.file, s.line) };
        if (s.at !== undefined) {
          if (!has(s.at)) return err(`${sw}.at`, `"${s.at}" is not an actor id`);
          step.at = s.at;
        } else {
          for (const end of ['from', 'to']) if (!has(s[end])) return err(`${sw}.${end}`, `"${s[end]}" is not an actor id (a step has "from" and "to", or "at")`);
          if (s.from === s.to) return err(sw, 'goes from an actor to itself; use "at" for something an actor does alone');
          step.from = s.from; step.to = s.to;
        }
        stepLinks(sw, s, step, ctx);
        if (s.finding !== undefined) pendingSteps.push({ where: `${sw}.finding`, id: s.finding, step });
        steps.push(step);
        return undefined;
      });
      if (steps.length < 2) err(`${where}.steps`, 'needs at least two steps');
      if (steps.length > 8) warn(`${where}.steps`, `has ${steps.length} steps; keep a sequence to the 8 that carry the idea`);
      const d = { type: 'sequence', caption, actors, steps };
      leads(where, d, ctx);
      return d;
    }
    err(`${where}.type`, 'must be "flow", "structure", "sequence" or "shape"');
    return null;
  };
  // A picture a reader meets before the code needs a plain caption.
  const picture = (where, raw, ctx) => {
    if (raw === undefined || raw === null) return null;
    const d = diagram(where, raw, ctx);
    if (!d) return null;
    if (d.type !== 'shape') {
      if (!str(d.caption)) err(`${where}.caption`, 'is required: one plain sentence saying what the picture shows');
      else plain(`${where}.caption`, d.caption, 110);
    }
    return d;
  };

  if (map.findings !== undefined && !Array.isArray(map.findings)) err('findings', 'must be a list of problems');
  const findingIds = new Set();
  list(map.findings).forEach((x, i) => {
    const where = `findings[${i}]`;
    if (!isObj(x)) return err(where, 'must be an object');
    if (!idOk(`${where}.id`, x.id)) return undefined;
    if (findingIds.has(x.id)) return err(`${where}.id`, `"${x.id}" is used twice`);
    if (x.verdict !== undefined) err(`${where}.verdict`, 'does not belong in map.json; only the second reader records verdicts');
    findingIds.add(x.id);
    if (!SEVERITIES.includes(x.severity)) err(`${where}.severity`, `must be one of ${SEVERITIES.join(', ')}`);
    if (!str(x.title)) err(`${where}.title`, 'is required');
    if (!str(x.detail)) err(`${where}.detail`, 'is required: what happens, and why it matters');
    const impact = x.impact === undefined ? '' : plain(`${where}.impact`, x.impact, 220, true, true);
    if (x.impact === undefined && ['high', 'medium'].includes(x.severity)) warn(`${where}.impact`, 'say what a user or operator would notice');
    if ((impact.match(/[.!?]+(?=\s|$)/g) ?? []).length > 2) warn(`${where}.impact`, 'say what someone notices in one or two sentences');
    const at = target(where, x.file, x.line);
    const finding = { id: x.id, severity: SEVERITIES.includes(x.severity) ? x.severity : 'low', title: text(x.title) || x.id, impact, detail: text(x.detail), verified: text(x.verified),
      path: str(x.file) ? x.file : null, line: Number.isInteger(x.line) ? x.line : null, row: at?.row ?? null, change: at?.change ?? null, intent: at?.intent ?? null, component: at?.component ?? null, diagram: null };
    if (x.component !== undefined) {
      if (byId.get(x.component)?.type !== 'component') err(`${where}.component`, `"${x.component}" is not a component id`);
      else if (!finding.component) finding.component = x.component;
    }
    if (x.intent !== undefined) {
      if (!intentById.has(x.intent)) err(`${where}.intent`, `"${x.intent}" is not an intent id`);
      else if (!finding.intent) finding.intent = x.intent;
      else if (finding.intent !== x.intent) warn(`${where}.intent`, `the line ${x.file}:${x.line} is shown by intent "${finding.intent}", so the finding is placed there; leave "intent" out or anchor it on a line of "${x.intent}"`);
    }
    // A finding with neither an anchor nor an "intent" belongs to the goal whose case cites it:
    // the first numbered goal in authored order, else the first citing goal.
    if (!finding.intent) {
      const citing = pendingRows.filter((p) => p.id === x.id).map((p) => intentById.get(p.intent)).filter(Boolean);
      finding.intent = (citing.find((i) => !i.housekeeping) ?? citing[0])?.id ?? null;
    }
    if (!finding.intent) warn(where, 'belongs to no intent; give it a "file" and "line" that some change shows, an "intent", or cite it from a behaviour row');
    // The capture that shows the finding: any stop of the tour, checked once the tour is read.
    finding.seen = null;
    if (x.seen !== undefined) pendingFindingSeen.push({ where: `${where}.seen`, id: x.seen, finding });
    finding.raw = x.diagram;
    finding.where = where;
    result.findings.push(finding);
    return undefined;
  });
  const rank = (f) => SEVERITIES.indexOf(f.severity);
  result.findings.sort((a, b) => rank(a) - rank(b));
  for (const f of result.findings) {
    f.diagram = diagram(`${f.where}.diagram`, f.raw, { intent: intentById.get(f.intent) ?? null, finding: true });
    delete f.raw; delete f.where;
    const c = byId.get(f.component);
    if (c) c.findings.push(f.id);
    const intent = intentById.get(f.intent);
    if (intent) intent.findings.push(f.id);
    const change = f.change && allChanges.find((x) => x.key === f.change);
    if (change) change.findings.push(f.id);
  }
  for (const p of pendingRows) if (!findingIds.has(p.id)) err(p.where, `"${p.id}" is not a finding id`);

  // ----- the pictures, the limits -----
  for (const intent of result.intents) {
    intent.picture = picture(`${intent.where}.picture`, intent.rawPicture, { intent });
    delete intent.rawPicture; delete intent.where;
  }
  if (map.limits !== undefined && !Array.isArray(map.limits)) err('limits', 'must be a list of sentences');
  if (list(map.limits).length > 3) warn('limits', `has ${map.limits.length} entries; keep the 1-3 a reader would otherwise assume wrongly`);
  list(map.limits).forEach((l, i) => { if (plain(`limits[${i}]`, l, 130)) result.limits.push(l); });
  result.picture = picture('picture', map.picture, { summary: true });
  result.tour = tour(map, { err, warn, plain, idOk, isObj, str, list, intentById, picture, media, mediaProblems, files, covered, wholePicture: result.picture });
  result.proofHashes = stopProofHashes(result.tour, media);
  result.previousProofHashes = stopProofHashes(result.tour, media, 'original');
  result.rawProofHashes = stopProofHashes(result.tour, media, 'raw');
  for (const { where, id, intent } of pendingShow) {
    if (!str(id)) err(where, 'is the id of a tour stop to show on this goal’s panel');
    else if (!result.tour.some((s) => s.id === id)) err(where, `"${id}" is not a tour stop with a valid exhibit`);
    else intent.show = id;
  }
  // A behaviour row may point at the stop that shows it running. The stop then lists the rows
  // that cite it, so a reader holding the picture knows which claims it is meant to support.
  for (const s of result.tour) s.citedBy = [];
  for (const p of pendingSeen) {
    const stop = typeof p.id === 'string' ? result.tour.find((s) => s.id === p.id) : null;
    if (typeof p.id !== 'string' || !str(p.id)) err(p.where, 'is the id of the tour stop that shows this behaviour running');
    else if (!stop) err(p.where, map.tour === undefined ? `"${p.id}" is not a tour stop: the map has no "tour"` : `"${p.id}" is not a tour stop (stops: ${result.tour.map((s) => s.id).join(', ') || 'none'})`);
    else if (stop.intent && stop.intent !== p.intent) err(p.where, `the stop "${p.id}" belongs to intent "${stop.intent}"; a row may only cite a stop of its own intent or one without an intent`);
    else { p.row.seen = stop.id; stop.citedBy.push({ intent: p.intent, row: p.index }); }
  }
  // A finding may cite the capture that shows it, from any intent; the stop lists it back.
  for (const s of result.tour) s.findings = [];
  for (const p of pendingFindingSeen) {
    const stop = typeof p.id === 'string' ? result.tour.find((s) => s.id === p.id) : null;
    if (typeof p.id !== 'string' || !str(p.id)) err(p.where, 'is the id of the tour stop whose capture shows this finding');
    else if (!stop) err(p.where, map.tour === undefined ? `"${p.id}" is not a tour stop: the map has no "tour"` : `"${p.id}" is not a tour stop (stops: ${result.tour.map((s) => s.id).join(', ') || 'none'})`);
    else { p.finding.seen = stop.id; stop.findings.push(p.finding.id); }
  }
  const findingRank = (id) => result.findings.findIndex((f) => f.id === id);
  for (const s of result.tour) s.findings.sort((a, b) => findingRank(a) - findingRank(b));
  for (const p of pendingContradicted) {
    const f = result.findings.find((x) => x.id === p.id);
    if (f && !f.seen) warn(p.where, `the finding "${p.id}" cites no capture; give it "seen" so the reviewer sees what the capture shows beside it`);
  }

  result.reviewPlan = reviewPlan(result.intents, result.findings, result.tour);
  result.inventory = fileInventory(result.intents, files, result.fileComponent);
  for (const p of pendingSteps) {
    if (!findingIds.has(p.id)) err(p.where, `"${p.id}" is not a finding id`);
    else p.step.finding = p.id;
  }

  result.info = [];
  result.secondReading = applyVerdicts(result, verdicts, warn, rounds, (where, message) => result.info.push({ where, message }));

  // ----- roll up: a container and the system carry the sum of what is inside them -----
  const intentOrder = (ids) => result.intents.map((x) => x.id).filter((id) => ids.has(id));
  for (const container of result.elements.filter((x) => x.type === 'container')) {
    const kids = container.children.map((id) => byId.get(id));
    rollUp(container, kids);
    container.intents = intentOrder(new Set(kids.flatMap((k) => k.intents)));
    const statuses = new Set(kids.map((k) => k.status));
    container.status = container.authored ?? (kids.length && statuses.size === 1 && ['added', 'removed'].includes(kids[0].status) ? kids[0].status : kids.some((k) => k.status !== 'unchanged') ? 'changed' : 'unchanged');
    delete container.authored;
  }
  const containers = root.children.map((id) => byId.get(id));
  rollUp(root, containers);
  root.intents = intentOrder(new Set(containers.flatMap((k) => k.intents)));
  root.status = containers.some((k) => k.status !== 'unchanged') ? 'changed' : 'unchanged';

  // ----- one view per zoom level: what is drawn when you stand in a scope -----
  const ancestors = (id) => { const out = []; for (let x = byId.get(id); x; x = byId.get(x.parent)) out.push(x.id); return out; };
  const view = (key, inside, outside) => {
    const shown = new Set([...inside, ...outside]);
    const lift = (id) => ancestors(id).find((a) => shown.has(a)) ?? null;
    const merged = new Map();
    for (const r of result.relations) {
      const from = lift(r.from), to = lift(r.to);
      if (!from || !to || from === to) continue;
      const k = `${from}>${to}`;
      const hit = merged.get(k);
      // A connection that is both removed and added between the same two boxes still exists.
      if (hit) { if (hit.status !== r.status) hit.status = 'unchanged'; } else merged.set(k, { from, to, label: r.label, status: r.status });
    }
    // Only what touches the inside is drawn: the surroundings are context, not the subject.
    const edges = [...merged.values()].filter((e) => inside.includes(e.from) || inside.includes(e.to));
    const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
    result.views[key] = { scope: key, nodes: [...inside.map((id) => ({ id, inside: true })), ...outside.filter((id) => linked.has(id)).map((id) => ({ id, inside: false }))], edges };
  };
  const outsiders = result.elements.filter((x) => x.type === 'person' || x.type === 'external').map((x) => x.id);
  view('context', [root.id], outsiders);
  view(root.id, root.children, outsiders);
  for (const container of containers) view(container.id, container.children, [...outsiders, ...root.children.filter((id) => id !== container.id)]);

  // Open the map at the first level that offers a choice: skip levels with one changed box.
  let start = root;
  for (;;) {
    const changed = start.children.map((id) => byId.get(id)).filter((k) => k.status !== 'unchanged' && k.type === 'container');
    if (changed.length !== 1) break;
    start = changed[0];
  }
  result.start = start.id;
  return result;
}

// ---------- the review queue ----------

// A plan keeps the fallback rows and changes: dismissing a finding returns its claims and
// code to the later steps, even in a static export. The shared review logic selects the live
// steps from this plan. Addresses use authored IDs, never the current position in the queue.
// The order is goals first: each goal's own step, then that goal's problems (worst first);
// then the problems no numbered goal owns, the housekeeping goal's cases, the remaining code
// and the housekeeping.
function reviewPlan(intents, findings, stops) {
  const step = (id, kind, title, intent, extra) => ({ id, kind, title, intent, opens: [], ...extra });
  const rows = intents.flatMap((x) => x.behaviour.map((r, row) => ({ intent: x.id, row, tested: r.tested, finding: r.finding })));
  const rowRef = ({ intent, row }) => ({ intent, row });
  const findingStep = (f) => step(`finding-${f.id}`, 'finding', f.title, f.intent, {
    finding: f.id, severity: f.severity, rows: rows.filter((r) => r.finding === f.id).map(rowRef),
    opens: f.change ? [f.change] : [],
  });
  const goals = [], house = [], code = [], groups = [];
  const owned = new Set();
  for (const x of intents) {
    const mine = rows.filter((r) => r.intent === x.id);
    const captures = stops.filter((s) => (s.intent ?? s.code[0]?.split('/')[0] ?? intents.find((y) => !y.housekeeping)?.id) === x.id
      && !s.findings.length && !s.citedBy.length).map((s) => s.id);
    const myFindings = x.housekeeping ? [] : findings.filter((f) => f.intent === x.id);
    if (mine.length || captures.length || myFindings.length) (x.housekeeping ? house : goals).push(step(`behaviour-${x.id}`, 'behaviour', 'What else changed', x.id, {
      captures,
      ...(x.housekeeping ? { housekeeping: true } : {}),
      unpinned: mine.filter((r) => r.tested !== 'yes').map(rowRef),
      tested: mine.filter((r) => r.tested === 'yes').map(rowRef),
    }));
    for (const f of myFindings) { goals.push(findingStep(f)); owned.add(f.id); }
    const keys = (mechanical) => x.changes.filter((c) => Boolean(x.housekeeping || c.mechanical) === mechanical).map((c) => c.key);
    const changes = keys(false), mechanical = keys(true);
    if (changes.length) code.push(step(`code-${x.id}`, 'code', 'The rest of its code', x.id, { changes }));
    if (mechanical.length) groups.push({ intent: x.id, changes: mechanical });
  }
  const others = findings.filter((f) => !owned.has(f.id)).map(findingStep);
  return [...goals, ...others, ...house, ...code, ...(groups.length ? [step('housekeeping', 'housekeeping', 'Housekeeping', intents.find((x) => x.housekeeping)?.id ?? groups[0].intent, { groups })] : [])];
}

// ---------- the tour: captured evidence, one stop at a time ----------
//
// Each stop shows exactly one thing: screenshots (`shots`, a capture id or a group of them),
// a demo (`demo`, an id or group), a captured run (`run`) or a diagram (`picture`: a diagram, "change" for the whole-change
// picture, or an intent id for that intent's). `refs` or `changes` name the code behind it.

const TOUR_KINDS = ['shots', 'run', 'demo', 'picture'];

function tour(map, ctx) {
  const { err, warn, plain, idOk, isObj, str, list, intentById, picture, media, mediaProblems, files, covered } = ctx;
  for (const p of mediaProblems) err(p.where, p.message);
  const stops = [];
  const shown = new Set();
  const groups = { shots: new Map(), demo: new Map() };
  for (const m of Object.values(media)) {
    const group = groups[m.kind];
    if (!group) continue;
    if (!group.has(m.group)) group.set(m.group, []);
    group.get(m.group).push(m.id);
  }
  const widest = (id) => media[id].viewport?.[0] ?? Math.max(media[id].before?.width ?? 0, media[id].after?.width ?? 0);
  for (const group of Object.values(groups)) for (const ids of group.values()) ids.sort((a, b) => widest(b) - widest(a) || a.localeCompare(b));
  const captured = () => Object.keys(media).join(', ') || 'none yet';

  if (map.tour === undefined) {
    if (Object.keys(media).length) warn('tour', `${Object.keys(media).length} captures are in media/ but the map has no "tour" to show them`);
    return stops;
  }
  if (!Array.isArray(map.tour)) { err('tour', 'must be a list of stops'); return stops; }
  const seen = new Set();
  map.tour.forEach((raw, i) => {
    const where = `tour[${i}]`;
    if (!isObj(raw)) return err(where, 'must be an object');
    if (!idOk(`${where}.id`, raw.id)) return undefined;
    if (seen.has(raw.id)) return err(`${where}.id`, `"${raw.id}" is used twice`);
    seen.add(raw.id);
    const stop = { id: raw.id, number: 0, title: plain(`${where}.title`, raw.title, 60) || raw.id, say: plain(`${where}.say`, raw.say, 240), intent: null, exhibit: null, code: [] };
    if (stop.say && (stop.say.match(/[.!?](?=\s|$)/g) || []).length > 2) warn(`${where}.say`, 'has more than two sentences; say what to look at and why it matters, in one or two');
    if (raw.intent !== undefined) {
      if (!intentById.has(raw.intent)) err(`${where}.intent`, `"${raw.intent}" is not an intent id`);
      else stop.intent = raw.intent;
    }

    const kinds = TOUR_KINDS.filter((k) => raw[k] !== undefined);
    if (kinds.length !== 1) {
      err(where, kinds.length ? `shows ${kinds.join(' and ')}; a stop shows exactly one thing` : 'shows nothing: give it "shots" (screenshots), "run" (a captured run), "demo" (an action sequence) or "picture" (a diagram)');
    } else if (kinds[0] === 'demo') {
      const id = raw.demo;
      if (!str(id)) err(`${where}.demo`, 'is the id of a demo or group (patchtour demo)');
      else if (groups.demo.has(id) || media[id]?.kind === 'demo') {
        const items = groups.demo.get(id) ?? [id];
        for (const x of items) shown.add(x);
        const first = media[items[0]];
        stop.exhibit = { kind: 'demo', group: first.group, items, ...(first.frames === 'text' ? { frames: 'text' } : {}) };
      } else err(`${where}.demo`, `"${id}" is not a captured demo; import it with \`patchtour demo <session> ${id} --from <dir>\` (captured: ${captured()})`);
    } else if (kinds[0] === 'shots') {
      const id = raw.shots;
      if (!str(id)) err(`${where}.shots`, 'is the id of a screenshot or of a group of them (patchtour attach)');
      else if (media[id]?.kind === 'run') err(`${where}.shots`, `"${id}" is a captured run; show it with "run"`);
      else if (groups.shots.has(id) || media[id]?.kind === 'shots') {
        const items = groups.shots.get(id) ?? [id];
        for (const x of items) shown.add(x);
        stop.exhibit = { kind: 'shots', group: id, items };
      } else err(`${where}.shots`, `"${id}" is not a captured screenshot; store it with \`patchtour attach <session> ${id} --before … --after …\` (captured: ${captured()})`);
    } else if (kinds[0] === 'run') {
      const id = raw.run;
      if (!str(id)) err(`${where}.run`, 'is the id of a captured run (patchtour run)');
      else if (media[id]?.kind === 'shots' || groups.shots.has(id)) err(`${where}.run`, `"${id}" is a screenshot; show it with "shots"`);
      else if (media[id]?.kind !== 'run') err(`${where}.run`, `"${id}" is not a captured run; capture it with \`patchtour run <session> ${id} -- <command>\` (captured: ${captured()})`);
      else {
        shown.add(id); stop.exhibit = { kind: 'run', id };
        // Plain sets the two sides line by line: lines that name the same case or measure pair up.
        if (unpairedRun(media[id].before?.output, media[id].after?.output)) {
          warn(`${where}.run`, `"${id}": no line the old version printed pairs with a line the new one printed, so the reviewer cannot compare them; print each case or measure on its own line, starting with the same name on both sides ("row count: 2" / "row count: 1")`);
        }
      }
    } else if (typeof raw.picture === 'string') {
      const ref = raw.picture;
      const d = ref === 'change' ? ctx.wholePicture : intentById.get(ref)?.picture;
      if (ref !== 'change' && !intentById.has(ref)) err(`${where}.picture`, `"${ref}" is neither "change" (the whole-change picture) nor an intent id`);
      else if (!d) err(`${where}.picture`, ref === 'change' ? 'the map has no whole-change "picture"' : `intent "${ref}" has no picture`);
      else stop.exhibit = { kind: 'picture', ref, diagram: d };
    } else {
      const d = picture(`${where}.picture`, raw.picture, stop.intent ? { intent: intentById.get(stop.intent) } : { summary: true });
      if (d) stop.exhibit = { kind: 'picture', ref: null, diagram: d };
    }

    // The code behind the stop: changes by id, or refs into the diff (the changes showing them).
    const add = (key) => { if (!stop.code.includes(key)) stop.code.push(key); };
    if (raw.changes !== undefined) {
      if (!Array.isArray(raw.changes) || raw.changes.some((x) => !str(x))) err(`${where}.changes`, 'is a list of change ids ("<intent>/<change>", or "<change>" of the stop\'s intent)');
      else {
        raw.changes.forEach((ref, k) => {
          const [a, b] = ref.includes('/') ? ref.split('/') : [stop.intent, ref];
          const intent = a && intentById.get(a);
          const change = intent?.changes.find((c) => c.id === b);
          if (!a) err(`${where}.changes[${k}]`, `"${ref}" needs its intent: write "<intent>/${ref}", or give the stop an "intent"`);
          else if (!change) err(`${where}.changes[${k}]`, `"${ref}" is not a change${intent ? ` of intent "${a}" (its changes: ${intent.changes.map((c) => c.id).join(', ')})` : ''}`);
          else add(change.key);
        });
      }
    }
    if (raw.refs !== undefined) {
      if (!Array.isArray(raw.refs) || raw.refs.some((x) => !str(x))) err(`${where}.refs`, 'is a list of refs into the diff, as changes use them');
      else {
        raw.refs.forEach((ref, k) => {
          const res = resolveRef(ref, files);
          if (res.error) return err(`${where}.refs[${k}]`, res.error);
          const before = stop.code.length;
          for (const run of res.runs) {
            for (let r = run.from; r <= run.to; r++) for (const key of covered.get(rowKey(run.file, run.hunk, r)) ?? []) add(key);
          }
          if (stop.code.length === before && res.runs.length) warn(`${where}.refs[${k}]`, `no change of an intent shows "${ref}", so it leads nowhere`);
          return undefined;
        });
      }
    }
    if (stop.exhibit) stops.push(stop);
    return undefined;
  });
  stops.forEach((s, i) => { s.number = i + 1; });

  if (map.tour.length && (map.tour.length < 3 || map.tour.length > 10)) warn('tour', `has ${map.tour.length} stops; a walkthrough a newcomer can follow has 3 to 10`);
  for (const id of Object.keys(media)) {
    if (!shown.has(id)) warn('tour', `the capture "${id}" is not shown by any stop; show it, or delete media/${id}.json if it was a mistake (not because it looks bad)`);
  }
  if (ctx.wholePicture && !stops.some((s) => s.exhibit.kind === 'picture' && s.exhibit.ref === 'change')) {
    warn('picture', 'with captures, consider making the whole-change picture a stop ("picture": "change") so it also appears on the review path');
  }
  return stops;
}

// The lines this goal owns in each file, with removed files on the old side.
export function intentFiles(changes, files) {
  const byFile = new Map();
  for (const change of changes) {
    const { key } = change;
    for (const f of change.files) {
      if (!byFile.has(f)) byFile.set(f, { file: f, path: files[f].path, status: files[f].status, rows: new Set(), lines: [], changes: [] });
      const entry = byFile.get(f);
      if (!entry.changes.includes(key)) entry.changes.push(key);
    }
    for (const run of change.excerpts) {
      const entry = byFile.get(run.file);
      const file = files[run.file];
      const hunk = file.hunks[run.hunk];
      const anchors = anchorLines(hunk);
      let changedNew = false;
      const deleted = file.status === 'deleted';
      for (let r = run.from; r <= run.to; r++) {
        const [type, oldNo, newNo] = hunk.rows[r];
        if (type === 'ctx') continue;
        entry.rows.add(`${run.hunk}:${r}`);
        if (deleted) entry.lines.push(oldNo);
        else if (type === 'add') { entry.lines.push(newNo); changedNew = true; }
      }
      // Lines only removed here: place them at the new-file line they sat before.
      if (!deleted && !changedNew) {
        const r = hunk.rows.slice(run.from, run.to + 1).findIndex((row) => row[0] === 'del');
        if (r >= 0 && anchors[run.from + r] !== null) entry.lines.push(anchors[run.from + r]);
      }
    }
  }
  const out = [];
  for (const entry of byFile.values()) {
    const rows = [...entry.rows].map((k) => k.split(':').map(Number));
    const additions = rows.filter(([h, r]) => files[entry.file].hunks[h].rows[r][0] === 'add').length;
    const deletions = rows.length - additions;
    const nums = [...new Set(entry.lines.filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);
    // Ranges a few unchanged lines apart read as one place in the file.
    const ranges = [];
    for (const n of nums) {
      const last = ranges[ranges.length - 1];
      if (last && n <= last[1] + 4) last[1] = n; else ranges.push([n, n]);
    }
    out.push({ file: entry.file, path: entry.path, status: entry.status, side: entry.status === 'deleted' ? 'old' : 'new', ranges, additions, deletions, changes: entry.changes });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

// The file inventory of the whole change: one entry per changed file, in the order of the
// diff, with the intents whose own changes show it (the line ranges and changes per intent)
// and the intents that need it through a shared change explained elsewhere.
export function fileInventory(intents, files, fileComponent = []) {
  const allChanges = intents.flatMap((x) => x.changes);
  const out = files.map((f, i) => ({ file: i, path: f.path, oldPath: f.oldPath ?? null, status: f.status, additions: f.additions, deletions: f.deletions,
    component: fileComponent[i] ?? null, intents: [], neededBy: [] }));
  for (const x of intents) {
    for (const entry of intentFiles(x.changes, files)) {
      out[entry.file].intents.push({ intent: x.id, side: entry.side, ranges: entry.ranges, additions: entry.additions, deletions: entry.deletions, changes: entry.changes });
    }
    for (const key of x.shared || []) {
      const change = allChanges.find((c) => c.key === key);
      for (const f of change ? change.files : []) if (!out[f].neededBy.includes(x.id)) out[f].neededBy.push(x.id);
    }
  }
  return out;
}

// Each goal's view of the inventory uses its own ranges, not those of dependencies.
// A revert count partitions files the goal changes; a dependency can make a file shared
// but a file the goal only needs is not part of its revert.
export function buildAtlas(intents, inventory, findings) {
  const changes = new Map(intents.flatMap((x) => x.changes.map((c) => [c.key, c])));
  const flags = new Map();
  for (const f of findings) if (f.row) {
    const key = `${f.intent}:${f.row.file}`;
    if (!flags.has(key)) flags.set(key, []);
    flags.get(key).push(f.id);
  }
  const rowsByGoal = new Map(intents.map((x) => [x.id, []]));
  const files = inventory.map((e) => {
    const goals = [...new Set([...e.intents.map((g) => g.intent), ...e.neededBy])];
    const rows = goals.map((id) => {
      const g = e.intents.find((group) => group.intent === id);
      const keys = g?.changes ?? [];
      const row = { file: e.file, intent: id, ranges: g?.ranges ?? [], side: g?.side ?? null,
        needs: !g, shared: goals.length - 1, changes: keys,
        pieces: keys.filter((k) => !changes.get(k).mechanical),
        mechanical: Boolean(g && keys.every((k) => changes.get(k).mechanical)),
        findings: flags.get(`${id}:${e.file}`) ?? [] };
      rowsByGoal.get(id).push(row);
      return row;
    });
    return { file: e.file, rows, mechanical: e.intents.length > 0 && e.intents.every((g) => g.changes.every((k) => changes.get(k).mechanical)) };
  });
  const goals = intents.map((x) => {
    const rows = rowsByGoal.get(x.id);
    const touched = rows.filter((r) => !r.needs);
    const shared = touched.filter((r) => r.shared).length;
    return { id: x.id, rows, fileCount: touched.length, exclusive: touched.length - shared, shared,
      mechanical: rows.filter((r) => r.mechanical).map((r) => r.file),
      rowCount: rows.filter((r) => !r.mechanical).length + Number(rows.some((r) => r.mechanical)),
      pieces: x.changes.filter((c) => !c.mechanical).map((c) => c.key), findings: x.findings,
      high: findings.filter((f) => f.intent === x.id && f.severity === 'high').map((f) => f.id), housekeeping: x.housekeeping };
  });
  return { goals, files };
}

function rollUp(parent, kids) {
  for (const k of kids) {
    for (const f of k.files) if (!parent.files.includes(f)) parent.files.push(f);
    for (const id of k.findings) if (!parent.findings.includes(id)) parent.findings.push(id);
    for (const key of k.changes) if (!parent.changes.includes(key)) parent.changes.push(key);
    parent.additions += k.additions;
    parent.deletions += k.deletions;
    for (const kind of FILE_KINDS) { parent.split[kind].additions += k.split[kind].additions; parent.split[kind].deletions += k.split[kind].deletions; }
  }
}

function mergeRuns(runs) {
  const sorted = [...runs].sort((a, b) => a.file - b.file || a.hunk - b.hunk || a.from - b.from);
  const out = [];
  for (const run of sorted) {
    const last = out[out.length - 1];
    if (last && last.file === run.file && last.hunk === run.hunk && run.from <= last.to + 1) last.to = Math.max(last.to, run.to);
    else out.push({ ...run });
  }
  return out;
}

// ---------- view model for the app ----------

export const EXPORT_RECORDING_BUDGET = 8 * 1024 * 1024;

// Export all cited frames regardless of size. Skip reading recordings if the encoded video
// alone is too large; buildExportPage also checks the total HTML size.
function mediaView(session, stops, mode) {
  const out = Object.create(null);
  const ids = new Set(stops.flatMap(({ exhibit }) => exhibit.items ?? (exhibit.kind === 'run' ? [exhibit.id] : [])));
  const sources = new Map();
  let videoBytes = 0;
  if (mode === 'static') for (const id of ids) {
    const m = session.media?.[id];
    if (m?.kind !== 'demo') continue;
    for (const item of Object.values(m.recordings ?? {}).filter(Boolean)) {
      if (videoBytes > EXPORT_RECORDING_BUDGET) continue;
      if (sources.has(item.file)) {
        videoBytes += sources.get(item.file)?.length ?? 0;
        continue;
      }
      const fd = openMediaFile(session.paths.dir, item.file);
      let src = null;
      if (fd !== null) {
        try {
          const prefix = `data:${MIME[item.type]};base64,`;
          videoBytes += prefix.length + 4 * Math.ceil(fs.fstatSync(fd).size / 3);
          if (videoBytes <= EXPORT_RECORDING_BUDGET) src = prefix + fs.readFileSync(fd).toString('base64');
        } finally { fs.closeSync(fd); }
      }
      sources.set(item.file, src);
    }
  }
  const omitVideos = videoBytes > EXPORT_RECORDING_BUDGET;
  if (omitVideos) sources.clear();
  for (const id of ids) {
    const m = session.media?.[id];
    if (!m) continue;
    if (m.kind === 'run') { out[id] = m; continue; }
    const side = (x) => {
      if (!x) return null;
      if (!sources.has(x.file)) {
        let src = `media/${encodeURIComponent(x.file)}${x.hash ? `?v=${x.hash}` : ''}`;
        if (mode === 'static') {
          const fd = openMediaFile(session.paths.dir, x.file);
          src = null;
          if (fd !== null) {
            try { src = `data:${MIME[x.type]};base64,${fs.readFileSync(fd).toString('base64')}`; }
            finally { fs.closeSync(fd); }
          }
        }
        sources.set(x.file, src);
      }
      return { ...x, src: sources.get(x.file) };
    };
    if (m.kind === 'demo' && m.frames === 'text') {
      out[id] = { ...m, transcripts: Object.fromEntries(SIDES.map((k) => [k, side(m.transcripts?.[k])])) };
      continue;
    }
    if (m.kind === 'demo') {
      const recordings = Object.fromEntries(SIDES.map((k) => [k, omitVideos ? null : side(m.recordings?.[k])]));
      out[id] = { ...m, steps: m.steps.map((step) => ({ ...step, before: side(step.before), after: side(step.after) })),
        recordings, recordingsOmitted: omitVideos && Object.values(m.recordings ?? {}).some(Boolean) };
      continue;
    }
    // A compact exhibit shows only what differs, where that is a small part of the screen.
    const both = m.before && m.after && m.before.width === m.after.width && m.before.height === m.after.height;
    const focus = both ? focusCrop(m.view, m.after.width, m.after.height) : null;
    out[id] = { ...m, before: side(m.before), after: side(m.after), focus };
  }
  return out;
}

const LANG = { py: 'hash', rb: 'hash', sh: 'hash', bash: 'hash', zsh: 'hash', yml: 'yaml', yaml: 'yaml', toml: 'hash', tf: 'hash', r: 'hash', pl: 'hash', dockerfile: 'hash', makefile: 'hash',
  js: 'slash', mjs: 'slash', cjs: 'slash', jsx: 'jsx', ts: 'ts', mts: 'ts', cts: 'ts', tsx: 'tsx', go: 'slash', rs: 'slash', java: 'slash', kt: 'slash', cs: 'slash', c: 'slash', h: 'slash', cpp: 'slash', hpp: 'slash', swift: 'slash', php: 'slash', scala: 'slash', dart: 'slash', css: 'css', scss: 'css', less: 'css',
  sql: 'dash', lua: 'dash', hs: 'dash', md: 'text', txt: 'text', json: 'data', html: 'markup', htm: 'markup', xml: 'markup', svg: 'markup', vue: 'markup', svelte: 'markup' };

export function buildView(session, mode = 'serve', analysis) {
  const { skeleton, map, files } = session;
  const a = analysis ?? analyze(map, files, session);
  const split = emptySplit(true);
  for (const file of files) {
    const counts = split[fileKind(file.path)];
    counts.files++;
    counts.additions += file.additions;
    counts.deletions += file.deletions;
  }
  const prevRound = session.rounds?.at(-1);
  const delta = computeDelta(prevRound, files, map, session.review, skeleton, a, session.code);
  const roundDiffs = computeRoundDiffs(prevRound, files, session.code, delta);
  const worst = (ids) => SEVERITIES.find((s) => ids.some((id) => a.findings.find((f) => f.id === id)?.severity === s)) ?? null;
  return {
    delta,
    meta: {
      mode,
      session: session.id,
      ...(mode === 'static' ? { reviewId: createHash('sha256').update(reviewIdentity(session.paths.dir, skeleton.createdAt)).digest('hex') } : {}),
      sessionDir: mode === 'serve' ? session.paths.dir : null,
      title: map?.title ?? 'Untitled change',
      repo: skeleton.repo,
      base: skeleton.base,
      head: skeleton.head ?? skeleton.branch,
      branch: skeleton.branch,
      includesWorktree: skeleton.includesWorktree,
      commits: skeleton.commits,
      createdAt: skeleton.createdAt,
      stats: { files: files.length, additions: files.reduce((n, f) => n + f.additions, 0), deletions: files.reduce((n, f) => n + f.deletions, 0) },
      split,
      ...(mode === 'serve' && session.enriching?.length ? { enriching: session.enriching } : {}),
    },
    why: a.why,
    whyLead: firstSentence(a.why),
    terms: a.terms,
    intents: a.intents.map((x) => ({ ...x, heat: worst(x.findings), changes: x.changes.map((c) => ({ ...c, heat: worst(c.findings) })) })),
    limits: a.limits,
    picture: a.picture,
    tour: a.tour,
    proofHashes: a.proofHashes,
    reviewPlan: a.reviewPlan,
    stepFileRanges: Object.fromEntries(a.intents.flatMap((x) => x.changes.map((c) => [c.key, intentFiles([c], files)]))),
    media: mediaView(session, a.tour, mode),
    root: a.root,
    start: a.start,
    elements: a.elements.map((e) => ({ ...e, heat: worst(e.findings) })),
    relations: a.relations,
    views: a.views,
    files: files.map((f, i) => {
      const base = f.path.split('/').pop().toLowerCase();
      const ext = base.includes('.') ? base.split('.').pop() : base;
      return { path: f.path, kind: fileKind(f.path), oldPath: f.oldPath, status: f.status, binary: f.binary, additions: f.additions, deletions: f.deletions, lang: LANG[ext] ?? 'slash', component: a.fileComponent[i], code: session.code?.[i] ?? null,
        ...(roundDiffs?.[i] ? { roundDiff: roundDiffs[i] } : {}),
        hunks: f.hunks.map(({ context, oldStart, oldLines, newStart, newLines, rows }) => ({ context, oldStart, oldLines, newStart, newLines, rows })) };
    }),
    findings: a.findings,
    secondReading: a.secondReading,
    atlas: buildAtlas(a.intents, a.inventory, a.findings),
    uncovered: a.uncovered,
    problems: { errors: a.errors, warnings: a.warnings },
  };
}
