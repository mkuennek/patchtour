// Architecture explorer: pure derivations from the view data, with no DOM and no globals,
// so that node --test can load this file with presentation.js (see test/arch.test.js). Every function
// takes the `data` object buildView() produces; `dismissed` is review.dismissed.

const ARCH_PARTS = ['system', 'container', 'component'];

const archSize = (x) => (x?.additions || 0) + (x?.deletions || 0);


function archFileName(path) {
  const cut = String(path).lastIndexOf('/');
  return cut < 0 ? { base: String(path), dir: '' } : { base: path.slice(cut + 1), dir: path.slice(0, cut + 1) };
}

// What a file is when there are no changed lines to count, in words; null when there are.
const ARCH_IMAGE = /\.(png|jpe?g|gif|webp|svg|ico|avif|bmp|tiff?)$/i;
function archFileNoLines(file) {
  if (file.binary) return ARCH_IMAGE.test(file.path) ? { short: 'Image', text: 'Image, no lines to count' } : { short: 'Binary file', text: 'Not a text file, no lines to count' };
  if (file.additions || file.deletions) return null;
  return {
    added: { short: 'Empty file', text: 'New empty file' },
    removed: { short: 'Empty file', text: 'Deleted empty file' },
    renamed: { short: 'Renamed', text: 'Renamed, no lines changed' },
  }[archFileStatus(file)] ?? { short: 'No lines', text: 'No lines changed' };
}

// Zooming somewhere re-opens the path to it: forget the reader's open/closed choice for every
// part on the trail, so the outline shows where you are.
function archReopenPath(open, data, scope) {
  for (const c of archTrail(data, scope)) open.delete(c.id);
  return open;
}

// added | changed | removed | renamed, in the words of the map's element statuses.
function archFileStatus(file) {
  if (file.status === 'added') return 'added';
  if (file.status === 'deleted') return 'removed';
  if (file.status === 'renamed' || (file.oldPath && file.oldPath !== file.path)) return 'renamed';
  return 'changed';
}

function archFileProblems(data, index, dismissed = {}) {
  const file = data.files[index];
  return data.findings.filter((f) => !dismissed[f.id] && (f.row ? f.row.file === index : f.path === file?.path));
}

// The files an element owns directly (a component's files; a container's own loose files).
const archOwnFiles = (data, e) => e.files.filter((i) => data.files[i]?.component === e.id);

// Files of an element and everything inside it, largest change first.
function archFilesOf(data, e) {
  return [...(e?.files ?? [])].filter((i) => data.files[i])
    .sort((a, b) => archSize(data.files[b]) - archSize(data.files[a]) || data.files[a].path.localeCompare(data.files[b].path));
}

// System › containers › components › files. People and external systems are left out.
// Unchanged parts appear only with { unchanged: true } or when listed in `keep` (the part you
// stand in); files are changed by definition.
function archOutline(data, { unchanged = false, dismissed = {}, keep = new Set() } = {}) {
  const byId = new Map(data.elements.map((e) => [e.id, e]));
  const live = (ids) => (ids ?? []).filter((id) => !dismissed[id]).length;
  const order = (a, b) => (a.status === 'unchanged') - (b.status === 'unchanged') || archSize(b) - archSize(a) || a.name.localeCompare(b.name);
  const fileNode = (i) => {
    const f = data.files[i];
    const { base, dir } = archFileName(f.path);
    return { key: `file:${i}`, file: i, type: 'file', name: base, dir, path: f.path, status: archFileStatus(f),
      additions: f.additions, deletions: f.deletions, problems: archFileProblems(data, i, dismissed).length, children: [] };
  };
  const node = (e) => {
    const parts = (e.children ?? []).map((id) => byId.get(id))
      .filter((c) => c && ARCH_PARTS.includes(c.type) && (unchanged || c.status !== 'unchanged' || keep.has(c.id)))
      .map(node).sort(order);
    const files = archOwnFiles(data, e).map(fileNode).sort(order);
    return { key: e.id, id: e.id, type: e.type, name: e.name, status: e.status, additions: e.additions, deletions: e.deletions,
      files: e.files.length, problems: live(e.findings), children: [...parts, ...files] };
  };
  return data.elements.filter((e) => e.type === 'system' && !e.parent).map(node);
}

// The outline as drawn: Context first (when the map has a context view), then the tree.
// One model per render serves the rows, the filter and the path to the current place.
function archOutlineModel(data, { scope = null, unchanged = false, dismissed = {} } = {}) {
  const path = new Set(archTrail(data, scope).map((c) => c.id));
  const context = data.views?.context ? [{ key: 'context', id: 'context', type: 'context', name: 'Context', status: 'context', additions: 0, deletions: 0, problems: 0, children: [] }] : [];
  const parts = archOutline(data, { unchanged, dismissed, keep: path });
  return { path, parts, tree: [...context, ...parts] };
}

// Text filter over the outline: every word must occur in a row's name or path. Returns the
// keys to keep (matches and their ancestors) and the matches themselves; null for no query.
function archFilter(tree, query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const keep = new Set(), hits = new Set();
  const walk = (n) => {
    const text = `${n.name} ${n.path ?? ''}`.toLowerCase();
    const self = words.every((w) => text.includes(w));
    let any = self;
    for (const c of n.children) if (walk(c)) any = true;
    if (self) hits.add(n.key);
    if (any) keep.add(n.key);
    return any;
  };
  tree.forEach(walk);
  return { keep, hits };
}

const archChangeFiles = (c) => [...(c.files ?? []), ...(c.excerpts ?? []).map((r) => r.file)];
const archChange = (data, key) => data.intents.flatMap((x) => x.changes).find((c) => c.key === key);

// The changes another goal made that this goal declares it needs ("also" in the map, `shared`
// in the view), with the goal that made each one.
function archNeeded(data, x) {
  return (x.shared ?? []).map((key) => {
    const owner = data.intents.find((i) => i.changes.some((c) => c.key === key));
    return owner && owner.id !== x.id ? { change: archChange(data, key), owner } : null;
  }).filter(Boolean);
}

// What a goal touches, for dimming everything else: element ids (parts and their
// ancestors, as the map aggregates them) and file indices, including the files of shared
// changes the goal needs (`needs`: those it only needs, without a change of its own there).
function archGoalReach(data, intentId) {
  const x = data.intents.find((i) => i.id === intentId);
  if (!x) return null;
  const own = new Set(x.changes.flatMap(archChangeFiles));
  const needs = new Set(archNeeded(data, x).flatMap(({ change }) => archChangeFiles(change)).filter((i) => !own.has(i)));
  const files = new Set([...own, ...needs]);
  const elements = new Set(data.elements.filter((e) => e.intents?.includes(x.id) || e.files.some((i) => files.has(i))).map((e) => e.id));
  return { elements, files, needs };
}

// Goals that reach into an element, with how many of its files serve each one.
function archGoalsIn(data, e) {
  const own = new Set(e.files);
  return data.intents.map((x) => {
    const reach = archGoalReach(data, x.id);
    const files = [...reach.files].filter((i) => own.has(i)).length;
    return { intent: x, files, reaches: reach.elements.has(e.id) || files > 0 };
  }).filter((g) => g.reaches).map(({ intent, files }) => ({ intent, files }));
}

// Lines a set of diff excerpts shows (context included: this is a size hint, not a count).
const archExcerptLines = (runs) => runs.reduce((sum, r) => sum + (r.to - r.from + 1), 0);

// The explanation of one file: per goal the changes that touch it, each with its excerpts
// in this file and the live problems anchored here; routine edits separately; and the goals
// that only need the file through another goal's shared change (`needs`, with that change's goal).
function archFileStory(data, index, dismissed = {}) {
  const file = data.files[index];
  if (!file) return { goals: [], routine: [], routineLines: 0, needs: [] };
  const goals = [], routine = [], needs = [];
  for (const x of data.intents) {
    const changes = [];
    for (const c of x.changes) {
      const excerpts = (c.excerpts ?? []).filter((r) => r.file === index);
      if (!excerpts.length && !(c.files ?? []).includes(index)) continue;
      const problems = data.findings.filter((f) => !dismissed[f.id] && f.change === c.key && (f.row ? f.row.file === index : !f.path || f.path === file.path));
      const item = { change: c, intent: x, excerpts, lines: archExcerptLines(excerpts), problems };
      (c.mechanical ? routine : changes).push(item);
    }
    if (changes.length) goals.push({ intent: x, changes });
  }
  const serves = new Set([...goals, ...routine].map((g) => g.intent.id));
  for (const x of data.intents) {
    if (serves.has(x.id)) continue;
    const by = archNeeded(data, x).filter(({ change }) => archChangeFiles(change).includes(index)).map(({ owner }) => owner);
    if (by.length) needs.push({ intent: x, by: [...new Set(by)] });
  }
  const shown = routine.reduce((sum, r) => sum + r.lines, 0);
  const routineLines = routine.length ? shown || (goals.length ? 0 : archSize(file)) : 0;
  return { goals, routine, routineLines, needs };
}

// Titles of the changes that touch a file, routine edits last.
function archFileChanges(data, index) {
  const { goals, routine } = archFileStory(data, index);
  return [...goals.flatMap((g) => g.changes), ...routine].map((c) => c.change);
}

// Context › system › container › component (› file), as crumbs.
function archTrail(data, scope, fileIndex = null) {
  const byId = new Map(data.elements.map((e) => [e.id, e]));
  const chain = [];
  for (let e = byId.get(scope), guard = 0; e && guard < 32; e = byId.get(e.parent), guard++) chain.unshift({ id: e.id, name: e.name, type: e.type });
  const trail = data.views?.context ? [{ id: 'context', name: 'Context', type: 'context' }] : [];
  trail.push(...chain);
  const file = fileIndex == null ? null : data.files[fileIndex];
  if (file) trail.push({ id: scope, file: fileIndex, name: archFileName(file.path).base, type: 'file' });
  return trail;
}

// Where Up one level leads: file → its part, part → its parent, system → context.
function archParent(data, scope, fileIndex = null) {
  if (fileIndex != null && data.files[fileIndex]) return { scope, file: null };
  if (!scope || scope === 'context') return null;
  const e = data.elements.find((x) => x.id === scope);
  if (e?.parent) return { scope: e.parent, file: null };
  return data.views?.context ? { scope: 'context', file: null } : null;
}

// Uses / Used by for a component, from the map's relations. One entry per neighbour.
function archConnections(data, id) {
  const uses = new Map(), usedBy = new Map();
  for (const r of data.relations ?? []) {
    if (r.from === id && r.to !== id && !uses.has(r.to)) uses.set(r.to, { id: r.to, label: r.label, status: r.status });
    if (r.to === id && r.from !== id && !usedBy.has(r.from)) usedBy.set(r.from, { id: r.from, label: r.label, status: r.status });
  }
  return { uses: [...uses.values()], usedBy: [...usedBy.values()] };
}

// The container an element sits in (itself when it is one), or null.
function archContainerOf(data, id) {
  const byId = new Map((data.elements ?? []).map((e) => [e.id, e]));
  const seen = new Set();
  for (let e = byId.get(id); e && !seen.has(e.id); e = byId.get(e.parent)) {
    if (e.type === 'container') return e;
    seen.add(e.id);
  }
  return null;
}
// A connection's other end sits in another container than `here`: that container's name, so
// the reader can find it on the picture ("Review server (in Core library)"); else null.
function archElsewhere(data, here, other) {
  const a = archContainerOf(data, here), b = archContainerOf(data, other);
  return b && b.id !== other && b.id !== a?.id ? b.name : null;
}

// ---------- addresses ----------

// The query of an Architecture address: the file (by path), the highlighted goal, the file
// view (`view=file` for the whole file; By goal is the default and stays out of the address)
// and a changed line to scroll to (`at=row:<file>:<hunk>:<row>`). Every key is optional.
function archQuery({ path = null, goal = null, view = null, row = null } = {}) {
  const query = {};
  if (path) query.file = path;
  if (goal) query.goal = goal;
  if (view === 'file') query.view = 'file';
  if (row) query.at = `row:${row}`;
  return query;
}

// Where an Architecture address stands: the file (from `file=<path>`) and the marked diff row
// (`row`, `<file>:<hunk>:<row>`). A valid row names its file, so a missing file is inferred
// from it and a conflicting one gives way to it. A file outside every part has no page here.
// Returns { file, scope, row }: the file's index and its part, or nulls.
function archRoute(data, { path = null, row = null } = {}) {
  const m = /^(\d+):(\d+):(\d+)$/.exec(String(row ?? ''));
  const at = m && m.slice(1).map(Number);
  const valid = at && data.files[at[0]]?.hunks?.[at[1]]?.rows?.[at[2]] && data.files[at[0]].component ? at : null;
  const named = path == null ? -1 : data.files.findIndex((f) => f.path === path);
  const file = valid ? valid[0] : named >= 0 && data.files[named].component ? named : null;
  return { file, scope: file == null ? null : data.files[file].component, row: valid ? valid.join(':') : null };
}

// Do these runs of diff rows hold the row `<file>:<hunk>:<row>`?
function archRunsHold(runs, key) {
  const [file, hunk, row] = String(key ?? '').split(':').map(Number);
  return runs.some((r) => r.file === file && r.hunk === hunk && row >= r.from && row <= r.to);
}

// Does the By goal view of a file show this diff row (`<file>:<hunk>:<row>`)?
function archStoryShows(story, key) {
  return [...story.goals.flatMap((g) => g.changes), ...story.routine].some((item) => archRunsHold(item.excerpts, key));
}

// A list of changed line ranges for a heading: the first `max`, then "and N more places"; `full`
// for a tooltip.
function archRangeList(ranges, max = 3) {
  const list = ranges.filter(Boolean);
  const word = list.length === 1 && !String(list[0]).includes('–') ? 'Changed line' : 'Changed lines';
  const shown = list.slice(0, max), more = list.length - shown.length;
  const rest = more ? ` and ${more} more ${more === 1 ? 'place' : 'places'}` : '';
  return { text: list.length ? `${word} ${shown.join(', ')}${rest}` : '', full: list.length ? `${word} ${list.join(', ')}` : '', more };
}

// The key to a level's picture: only the marks it shows, in reading order. `parts` are the boxes
// that are parts of the system ({ inside, status, goals: numbered goals shown, problems, lines:
// lines added + removed, off: outside the highlighted goal }), `edges` the arrows drawn, `goal`
// the highlighted goal ({ number } or { housekeeping: true }) or null. Returns [{ key, label }].
// Problems need no entry: a box says them in words ("3 problems"). `list`: the phone's list
// layout, which draws no arrows (its connections are listed in words, with chips).
function archKeyItems(parts, edges, goal = null, { list = false } = {}) {
  const inside = parts.filter((p) => p.inside);
  const status = new Set(edges.filter((r) => !r.hidden).map((r) => r.status));
  const faded = goal ? parts.some((p) => p.off) : inside.some((p) => p.status === 'unchanged');
  const goalName = goal?.number ? `goal ${goal.number}` : `the ${(goal?.house ?? 'housekeeping').toLowerCase()}`;
  return [
    inside.some((p) => p.goals > 0) && { key: 'goal', label: 'Goal' },
    inside.some((p) => p.lines > 0) && { key: 'lines', label: 'Lines added / removed' },
    !list && status.has('added') && { key: 'added', label: 'New connection' },
    !list && status.has('removed') && { key: 'removed', label: 'Removed connection' },
    faded && { key: 'faded', label: goal ? `Faded: not part of ${goalName}` : 'Faded: not changed' },
  ].filter(Boolean);
}

// ---------- long change pieces ----------

// A change piece shows its first `cap` lines; the rest waits behind "Show all N lines".
// Whole hunks (runs) are kept together where possible: the cut falls between runs unless the
// runs before it would show less than half of `cap`, then the next run is cut at `cap`.
// Less than `slack` lines more than the cap are shown rather than hidden.
function archCapRuns(runs, cap = 30, slack = 10) {
  const size = (r) => r.to - r.from + 1;
  const total = runs.reduce((sum, r) => sum + size(r), 0);
  if (total <= cap + slack) return { shown: runs.slice(), rest: [], total, hidden: 0 };
  const shown = [];
  let lines = 0, i = 0;
  for (; i < runs.length && lines + size(runs[i]) <= cap; i++) { shown.push(runs[i]); lines += size(runs[i]); }
  const rest = runs.slice(i);
  if (lines < cap / 2 && rest.length) {
    const run = rest.shift(), take = cap - lines;
    shown.push({ ...run, to: run.from + take - 1 });
    rest.unshift({ ...run, from: run.from + take });
    lines = cap;
  }
  return { shown, rest, total, hidden: total - lines };
}

// ---------- fitting and zooming a level's picture ----------

// The smallest text in a box on a level is ARCH_SMALLEST px at scale 1 (arch.css); below
// ARCH_FLOOR (74%) it would be smaller than about 9.5px on screen (9.25px: a picture that
// misses by a hair is better whole than scrolling by a few pixels).
const ARCH_SMALLEST = 12.5;
const ARCH_FLOOR = 9.25 / ARCH_SMALLEST;

// The scale that shows the whole picture in the stage, never above 1. Below `floor` the
// picture would be too small to read: it then fits the width (or stays at the floor) and the
// stage scrolls instead.
function archFitScale(natural, room, floor = ARCH_FLOOR) {
  const w = Math.max(1, natural.w), h = Math.max(1, natural.h);
  const both = Math.min(1, room.w / w, room.h / h);
  if (both >= floor) return both;
  return Math.max(floor, Math.min(1, room.w / w));
}

// Which of several layouts of one level to draw in `room` ({ w, h }; h may be Infinity):
// the one whose whole picture shows at the largest scale not below the floor. When none
// does, each fits the width (not below the floor) and the stage scrolls: the one that then
// shows the largest part of itself wins (scrolling sideways counts double), then the larger
// scale, then the shorter picture.
// `previous` ({ w, h, scale }) is what the same level had in a narrower stage: a wider stage
// never draws it smaller. Returns { index, scale, whole }.
function archPickLayout(sizes, room, { floor = ARCH_FLOOR, previous = null } = {}) {
  const wider = previous && room.w > previous.w + 0.5 && room.h >= previous.h - 0.5;
  const sameRoom = previous && room.w === previous.w && room.h === previous.h;
  const min = wider || sameRoom ? Math.max(floor, Math.min(1, previous.scale)) : floor;
  const near = (a, b) => Math.abs(a - b) <= 1e-9;
  let best = null;
  sizes.forEach((size, index) => {
    const w = Math.max(1, size.w), h = Math.max(1, size.h);
    const both = Math.min(1, room.w / w, room.h / h);
    const whole = both >= min - 1e-9;
    const scale = whole ? both : Math.max(min, Math.min(1, room.w / w));
    const shown = whole ? 1 : Math.min(1, room.w / (w * scale)) ** 2 * Math.min(1, room.h / (h * scale));
    const better = !best || (near(shown, best.shown) ? (near(scale, best.scale) ? h < best.h : scale > best.scale) : shown > best.shown);
    if (better) best = { index, scale, whole, h, shown };
  });
  return best ? { index: best.index, scale: best.scale, whole: best.whole } : null;
}

// Zoom steps for − and +, and the step after `scale` in a direction (1 larger, −1 smaller).
const ARCH_ZOOMS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];
function archZoomStep(scale, direction) {
  const next = direction > 0 ? ARCH_ZOOMS.find((z) => z > scale + 0.01) : ARCH_ZOOMS.findLast((z) => z < scale - 0.01);
  return next ?? (direction > 0 ? ARCH_ZOOMS.at(-1) : ARCH_ZOOMS[0]);
}

// Zooming around the centre of the view: the picture point under the centre (in unscaled
// picture units), then the scroll offset that puts that point back under the centre.
// `offset` is where the picture starts inside the scrolled content, along one axis.
const archViewCentre = ({ scroll, view, offset, scale }) => (scroll + view / 2 - offset) / scale;
const archScrollTo = ({ point, view, offset, scale }) => Math.max(0, point * scale + offset - view / 2);

// The files of an element by kind, for the thin stacked bar (see fileKinds in presentation.js).
function archKinds(data, e) {
  const count = {};
  for (const i of e?.files ?? []) {
    const kind = data.files[i]?.kind;
    if (kind) count[kind] = (count[kind] ?? 0) + 1;
  }
  return fileKinds(count);
}
