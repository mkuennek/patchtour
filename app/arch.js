// Architecture: the zoomable explorer (routes #/map[/<scope>][?file=<path>][&goal=<goal id>]),
// a page of its own in both reading depths. Three regions: the outline of the whole system on
// the left, the picture of the current level in the middle, and "What changed here" on the
// right. Levels: Context › System › Container › Component › File (› changed lines).
// Pure derivations live in arch-model.js; drawing the graphs (graphHtml, drawGraphs,
// layoutMap, the boxes) in map.js and layout.js; targets, comments and routing in app.js.
// Entry points used by app.js: archHtml(scope), archMounted(), archUp(el), archAction(el, event),
// archFilterInput(el).

// What the reader set on this page; survives re-renders, not reloads. `zoom` is the picture's
// scale (null: fit the stage), `tab` the narrow screen's half (main | details), `insp` the
// inspector's state for this place only (closed when a file opens on a narrow desktop), and
// `revealInsp` asks the next render of a new place to open it (a followed comment link).
// `outline` is this render's outline model, `fitMemo` the fitted scale of this place's picture
// in the stage it was drawn in, `more` the goal banner's Before and Now opened in full, and
// `lazy` builds the hidden lines of long changes on demand (archLinesHtml).
const freshArchState = () => ({ open: new Map(), query: '', unchanged: false, browse: false, scope: null, reach: null, revealRow: null,
  zoom: null, fit: 1, scale: 1, tab: 'main', menu: false, insp: null, revealInsp: false, wired: false, outline: null, fitMemo: null,
  more: false, lazy: new Map(), keyOpen: false });
let archState = freshArchState();

// A file's size: its meter, or what it is when it has no text lines to count.
function archFileSize(f, largest, meter = {}) {
  const none = archFileNoLines(f);
  return none ? meterNote(none.text) : meterHtml(f.additions, f.deletions, largest, meter);
}
const archGoal = () => intentById(ui.route.mapGoal)?.id ?? null;
function archFileIndex(scope) {
  const i = ui.route.mapFile;
  return i != null && data.files[i] && data.files[i].component === scope ? i : null;
}
// The file level shows a file By goal (the default) or as the Whole file (Code only).
const archView = () => !isPlain() && ui.route.mapView === 'file' ? 'file' : 'goal';
// A stable address for every level; the highlighted goal and the file view travel along.
function archHref(scope, { file = null, goal = archGoal(), view = archView(), row = null } = {}) {
  return href('map', scope, null, archQuery({ path: file != null ? data.files[file]?.path : null, goal, view, row }));
}
const archFileHref = (i) => archHref(data.files[i].component, { file: i });
// A changed line's number on the file level keeps the reader on this page (see rowsHtml).
function archRowHref(key) {
  const file = Number(String(key).split(':')[0]);
  return data.files[file] ? archHref(data.files[file].component ?? ui.route.map, { file, row: key }) : archHref(ui.route.map);
}
// "Read this goal" leads to the goal's own step; null when this depth has none.
// Plain has no housekeeping step: there it leads to the Code one and says so, as the Summary does.
const archGoalHref = (x) => typeof goalHref === 'function' ? goalHref(x.id) : href('intent', x.id);
const archReadGoal = (x, cls = '', words = null) => {
  const to = archGoalHref(x);
  const attrs = `${cls ? ` class="${cls}"` : ''} data-fk="${cls || 'insp-read'}-${esc(x.id)}"`;
  if (to) return `<a${attrs} href="${to}">${words ?? (x.housekeeping ? `Read the ${houseName().toLowerCase()}` : 'Read this goal')} →</a>`;
  const code = isPlain() && typeof goalHref === 'function' ? goalHref(x.id, 'code') : null;
  return code ? `<a${attrs} href="${code}">${x.housekeeping ? 'Read the routine edits' : 'Read this goal'} · opens in the code →</a>` : '';
};

// The outline (left) and the inspector (right) fold away to a slim rail; the reader's choice
// is remembered for the session, per reading depth: opening a pane in Code does not open it in
// Plain. Until they choose, Plain starts with both folded, so the picture of the parts comes
// first and the lists wait on their rails; Code starts with the outline open and the inspector
// folded below 1280px so the picture gets the width. archState.insp reveals the inspector for
// one place (C opens a comment).
const ARCH_PANES = { outline: { key: '[', name: 'the outline' }, inspector: { key: ']', name: 'details' } };
const archPaneKey = (pane) => `arch-pane-${ui.depth}-${pane}`;
function archPaneOpen(pane) {
  if (pane === 'inspector' && archState.insp != null) return archState.insp;
  const chosen = ui.disclosures?.open(archPaneKey(pane), null);
  if (chosen != null) return chosen;
  if (isPlain()) return false;
  return pane === 'outline' || (window.innerWidth ?? 1440) >= 1280;
}
const ICON_PANE = (side) => `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2"></rect><path d="${side === 'left' ? 'M6 3v10' : 'M10 3v10'}"></path></svg>`;
function archPaneButton(pane, open) {
  const { key, name } = ARCH_PANES[pane];
  const label = `${open ? 'Hide' : 'Show'} ${name}`;
  return `<button type="button" class="arch-pane-btn" data-act="arch" data-arch="pane" data-pane="${pane}" aria-expanded="${open}" aria-controls="arch-${pane}" aria-label="${label}" title="${label} (${key})" aria-keyshortcuts="${key}" data-fk="arch-pane-${pane}-${open ? 'hide' : 'show'}">${ICON_PANE(pane === 'outline' ? 'left' : 'right')}</button>`;
}
function archTogglePane(pane) {
  const open = !archPaneOpen(pane);
  if (pane === 'inspector') archState.insp = null;
  ui.disclosures.set(archPaneKey(pane), open);
  render();
  settleCompare();
  app.querySelector(`[data-fk="arch-pane-${pane}-${open ? 'hide' : 'show'}"]`)?.focus({ preventScroll: true });
}

// Plain depth names the levels in everyday words and leaves out the technology.
const PLAIN_KIND = { system: 'System', container: 'Part', component: 'Part', person: 'Person', external: 'Outside system' };
function archKind(e) {
  if (isPlain()) return PLAIN_KIND[e.type];
  return `${TYPE_LABEL[e.type]}${e.technology ? ` · ${e.technology}` : ''}`;
}

// ---------- goal badges and problem flag (the change meter and status chip are in app.js) ----------

// Goal numbers as quiet badges (the box or card around them is the link). In `room` px (a
// box's top row, beside its kind) the last ones that do not fit become "+N".
// A box that every numbered goal reaches (four or more of them) says "All goals" in one chip
// instead of a row of numbers; its label and tooltip still name each goal.
const ARCH_BADGE = 19, ARCH_BADGE_GAP = 2;
const archAllGoals = (count) => count >= 4 && count === data.intents.filter((x) => x.number).length;
function archBadgesHtml(ids, room = Infinity) {
  const goals = (ids ?? []).map(intentById).filter((x) => x?.number);
  if (!goals.length) return '';
  if (archAllGoals(goals.length)) return `<span class="arch-badges" aria-label="${esc(`All goals: ${goals.map((x) => x.number).join(', ')}`)}"><span class="intent-no is-all" title="${esc(goals.map(goalLabel).join('\n'))}">All goals</span></span>`;
  const width = (n) => n * ARCH_BADGE + Math.max(0, n - 1) * ARCH_BADGE_GAP;
  let shown = goals.length;
  while (shown > 1 && width(shown) > room) shown--;
  if (shown < goals.length) while (shown > 1 && width(shown + 1) > room) shown--;
  const rest = goals.slice(shown);
  const more = rest.length ? `<span class="intent-no is-more" title="${esc(rest.map(goalLabel).join('\n'))}">+${rest.length}</span>` : '';
  return `<span class="arch-badges" aria-label="${esc(`Goals ${goals.map((x) => x.number).join(', ')}`)}">${goals.slice(0, shown).map((x) => `<span class="intent-no" title="${esc(goalLabel(x))}">${x.number}</span>`).join('')}${more}</span>`;
}

const archWorst = (list) => ['high', 'medium', 'low'].find((s) => list.some((f) => f.severity === s));
function archFlagHtml(list) {
  if (!list.length) return '';
  return `<span class="arch-flag">${severityTag(archWorst(list), plural(list.length, 'problem'))}</span>`;
}

// ---------- the level ----------

function archLevel(scope) {
  const file = archFileIndex(scope);
  const e = elementById(scope);
  if (file != null) return { level: 'file', e, file };
  if (e) return { level: e.type, e, file: null };
  return { level: 'context', e: null, file: null };
}

function archTitle({ level, e, file }) {
  if (level === 'file') {
    const f = data.files[file];
    const { base, dir } = archFileName(f.path);
    return { kind: dir ? `File in ${dir}` : 'File', name: base, chip: chipHtml(archFileStatus(f), f) };
  }
  if (level === 'context') {
    const system = elementById(data.root);
    return { kind: '', name: system ? `Who and what ${system.name} works with` : 'System context', chip: '' };
  }
  return { kind: archKind(e), name: e.name, chip: chipHtml(e.status) };
}

function archTrailHtml(scope, file) {
  const trail = archTrail(data, scope, file);
  const last = trail.length - 1;
  const crumb = (c, i) => {
    const link = c.type === 'file' ? archFileHref(c.file) : archHref(c.id);
    const label = c.type === 'context' ? 'Context' : c.type === 'file' ? `File: ${c.name}` : `${isPlain() ? PLAIN_KIND[c.type] : TYPE_LABEL[c.type]}: ${c.name}`;
    return `<li><a href="${link}" aria-label="${esc(label)}"${i === last ? ' aria-current="location"' : ''} data-fk="crumb-${esc(c.type === 'file' ? `file-${c.file}` : c.id)}">${esc(c.name)}</a></li>`;
  };
  return `<nav class="arch-trail" aria-label="Zoom path"><ol>${trail.map(crumb).join('')}</ol></nav>`;
}

// Architecture in the code layer, at every level (the system, a component, a file, a picture
// with no lines): one way back out to the same place in words, at the top of the page.
function archLayerBackHtml(scope, file) {
  if (isPlain()) return '';
  const place = file != null ? archHref(scope, { file }) : archHref(scope);
  const what = file != null ? 'this file' : 'this part of the system';
  return `<div class="arch-zoomout"><a class="layer-back arch-layer-back" href="${depthHash(place, 'plain')}" data-fk="arch-back-plain" aria-label="${esc(`Back to ${what} in plain words`)}" aria-keyshortcuts="D"><span aria-hidden="true">←</span> Back to plain</a></div>`;
}
function archUpHtml(scope, file) {
  const up = archParent(data, scope, file);
  const icon = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M8 13V3.5M3.5 7.5 8 3l4.5 4.5"></path></svg>';
  if (!up) return '';
  return `<a class="arch-up" href="${archHref(up.scope)}" aria-label="Up one level" title="Up one level (U)" aria-keyshortcuts="U" data-fk="arch-up">${icon}<span>Up</span></a>`;
}

// Highlight a goal: All, the numbered goals, then housekeeping. Each pill names its goal for
// screen readers and on hover; on a wide screen the chosen one also shows a short title.
const archGoalList = () => data.intents.filter((x) => x.number || x.housekeeping);
function archGoalsHtml(scope, file) {
  const goals = archGoalList();
  if (!goals.length) return '';
  const chosen = archGoal();
  const link = (goal, inner, aria, extra = '') => `<a class="arch-goal${extra}" href="${archHref(scope, { file, goal })}"${(goal ?? null) === chosen ? ' aria-current="true"' : ''} aria-label="${esc(aria)}" title="${esc(aria)}" data-fk="goal-pick-${esc(goal ?? 'all')}">${inner}</a>`;
  const pill = (x) => x.number
    ? link(x.id, `<span class="arch-goal-no">${x.number}</span>${x.id === chosen ? `<span class="arch-goal-title">${esc(x.title)}</span>` : ''}`, goalLabel(x), ' is-number')
    : link(x.id, houseName(), goalLabel(x));
  return `<div class="arch-goals" role="group" aria-label="Highlight a goal"><span class="arch-goals-label" aria-hidden="true">Highlight a goal</span>
    ${link(null, 'All', 'All goals: highlight none')}${goals.map(pill).join('')}</div>`;
}

// On a narrow screen the goal choice is one compact menu that names every goal.
function archGoalMenuHtml(scope, file) {
  const goals = archGoalList();
  if (!goals.length) return '';
  const x = intentById(archGoal());
  const badge = x ? `<span class="intent-no${x.number ? '' : ' is-house'}">${x.number ?? 'H'}</span>` : '';
  const item = (goal, inner) => `<li><a href="${archHref(scope, { file, goal })}"${(goal ?? null) === (x?.id ?? null) ? ' aria-current="true"' : ''} data-act="arch" data-arch="menu-pick" data-fk="goal-menu-${esc(goal ?? 'all')}">${inner}</a></li>`;
  return `<div class="arch-menu-wrap"><button type="button" class="arch-bar-btn arch-goal-btn" data-act="arch" data-arch="menu" aria-expanded="${archState.menu}" aria-controls="arch-goal-menu" aria-label="${esc(x ? `Highlighted: ${goalLabel(x)}. Choose a goal` : 'Highlight a goal')}" data-fk="arch-goal-menu">Goal${badge}<span class="arch-caret" aria-hidden="true"></span></button>
    <ul class="arch-menu" id="arch-goal-menu" role="list"${archState.menu ? '' : ' hidden'}>${item(null, '<span class="arch-menu-all">All goals</span>')}${goals.map((g) => item(g.id, `<span class="intent-no${g.number ? '' : ' is-house'}">${g.number ?? houseName()[0]}</span><span>${wordText(g.number ? g.title : `${houseName()}: ${g.title}`)}</span>`)).join('')}</ul></div>`;
}

// The highlighted goal. Above a picture it is one compact row: badge, title (two lines at most),
// a Before & now toggle that opens the two full lines in place, Read this goal, Clear. Above a
// file, Before and Now get a line each.
function archBannerHtml(scope, file) {
  const x = intentById(archGoal());
  if (!x) return '';
  const compare = !x.housekeeping && x.before;
  const badge = x.number ? `<span class="intent-no">${x.number}</span>` : '<span class="intent-no is-house" aria-hidden="true">H</span>';
  const name = x.number ? x.title : `${houseName()}: ${x.title}`;
  const title = `<strong${file == null ? ` title="${esc(String(name).replace(/[`*]/g, ''))}"` : ''}>${wordText(name)}</strong>`;
  const actions = (lead = '') => `<p class="arch-banner-actions">${lead}${archReadGoal(x, 'arch-banner-read')}<a class="arch-banner-clear" href="${archHref(scope, { file, goal: null })}" aria-label="Stop highlighting this goal" data-fk="goal-clear">Clear</a></p>`;
  const pair = (id = '') => compare ? `<dl class="arch-banner-compare"${id ? ` id="${id}"` : ''}><div><dt>Before</dt><dd>${wordText(x.before)}</dd></div><div><dt>Now</dt><dd>${wordText(x.after)}</dd></div></dl>` : '';
  if (file != null) {
    return `<div class="arch-banner${compare ? '' : ' is-short'}" role="note" aria-label="Highlighted goal">
      <p class="arch-banner-title">${badge}${title}</p>${pair()}${actions()}</div>`;
  }
  const more = Boolean(compare && archState.more);
  const toggle = compare ? `<button type="button" class="arch-banner-more" data-act="arch" data-arch="banner-more" aria-expanded="${more}"${more ? ' aria-controls="arch-banner-compare"' : ''} data-fk="arch-banner-more">Before &amp; now<span class="arch-banner-caret" aria-hidden="true"></span></button>` : '';
  return `<div class="arch-banner is-row${more ? ' is-more' : ''}" role="note" aria-label="Highlighted goal">
    <p class="arch-banner-title">${badge}${title}</p>${more ? pair('arch-banner-compare') : ''}${actions(toggle)}</div>`;
}

// ---------- 1. the outline ----------

const archDefaultOpen = (n, chain, depth) => depth === 0 || chain.has(n.key);

function outlineHtml(scope, file) {
  const { path: chain, parts, tree } = archState.outline;
  const reach = archState.reach;
  let count = 0;
  const here = file != null ? `file:${file}` : scope;
  // The context (who and what the system works with) is a level too: a quiet first row.
  const contextRow = (n) => `<li class="ol-item is-context" data-node="context"><div class="ol-row" style="--depth:0"><span class="ol-caret-gap" aria-hidden="true"></span><a class="ol-link" href="${archHref('context')}"${here === 'context' ? ' aria-current="location"' : ''} data-fk="ol-context"><span class="ol-mark st-context" aria-hidden="true"></span><span class="ol-name"><span class="ol-base">${esc(n.name)}</span><span class="ol-hint">who and what it works with</span></span></a></div></li>`;
  // Files that share their name with a sibling show their folder: eval/density.mjs and
  // test/density.mjs are two rows, not two "density.mjs".
  const twins = (nodes) => new Set(nodes.filter((n, i) => n.file != null && n.dir && nodes.some((o, j) => j !== i && o.file != null && o.name === n.name)));
  const row = (n, depth, twin = false) => {
    if (n.type === 'context') return contextRow(n);
    const kids = n.children, kidTwins = twins(kids);
    const open = archState.open.has(n.key) ? archState.open.get(n.key) : archDefaultOpen(n, chain, depth);
    const id = `ol-${++count}`;
    const current = n.key === here;
    const dim = reach && !(n.file != null ? reach.files.has(n.file) : reach.elements.has(n.id));
    const link = n.file != null ? archFileHref(n.file) : archHref(n.id);
    // The size beside a changed row already says it changed; the other states are said.
    const words = { added: 'New', removed: n.file != null ? 'Deleted' : 'Removed', renamed: 'Renamed', unchanged: 'Not changed' }[n.status]
      ?? (n.additions + n.deletions ? '' : 'Changed');
    const caret = kids.length
      ? `<button type="button" class="ol-caret" data-act="arch" data-arch="toggle" data-key="${esc(n.key)}" aria-expanded="${open}" aria-controls="${id}" aria-label="${esc(`${n.name}: show what is inside`)}" data-fk="ol-caret-${esc(n.key)}"></button>`
      : '<span class="ol-caret-gap" aria-hidden="true"></span>';
    const size = n.additions + n.deletions ? `<span class="ol-size" title="${esc(linesWords(n.additions, n.deletions))}">${linesDelta(n.additions, n.deletions, formatShort)}</span>` : '';
    const dot = n.problems ? `<span class="ol-dot" role="img" aria-label="${esc(plural(n.problems, 'problem'))}"></span>` : '';
    const name = n.file != null ? `<span class="ol-name"><span class="ol-base">${esc(n.name)}</span>${n.dir ? `<span class="ol-dir">${esc(n.dir)}</span>` : ''}</span>` : `<span class="ol-name"><span class="ol-base">${esc(n.name)}</span></span>`;
    return `<li class="ol-item${n.file != null ? ' is-file' : ''}${twin ? ' is-twin' : ''}${n.status === 'unchanged' ? ' is-quiet' : ''}${dim ? ' off-goal' : ''}" data-node="${esc(n.key)}">
      <div class="ol-row" style="--depth:${depth}">${caret}<a class="ol-link" href="${link}"${current ? ' aria-current="location"' : ''} data-fk="ol-${esc(n.key)}" title="${esc(n.path ?? n.name)}"><span class="ol-mark st-${statusClass(n.status)}" title="${esc(words || 'Changed')}">${words ? `<span class="visually-hidden">${words}: </span>` : ''}</span>${name}${size}${dot}</a></div>
      ${kids.length ? `<ul id="${id}" role="list"${open ? '' : ' hidden'}>${kids.map((c) => row(c, depth + 1, kidTwins.has(c))).join('')}</ul>` : ''}</li>`;
  };
  const quiet = data.elements.some((e) => ['container', 'component'].includes(e.type) && e.status === 'unchanged');
  const body = parts.length && parts.some((n) => n.children.length)
    ? `<ul class="ol-tree" role="list">${tree.map((n) => row(n, 0)).join('')}</ul><p class="ol-none" hidden>No part or file matches.</p>`
    : '<p class="ol-none">The map does not list the parts of this system.</p>';
  const open = archPaneOpen('outline');
  return `<nav class="arch-outline${archState.browse ? ' is-open' : ''}" id="arch-outline" aria-label="Parts and files" data-scroll="arch-outline"${open ? '' : ' data-folded'}>
    <a class="ol-skip" href="#arch-stage" data-act="arch" data-arch="skip" data-fk="arch-skip">${file != null ? 'Skip to the file' : 'Skip to the picture'}</a>
    <div class="ol-head"><div class="ol-title"><h2>Parts and files</h2>${archPaneButton('outline', true)}</div>
      <input type="search" class="ol-filter" data-arch-filter placeholder="Find a part or file" aria-label="Find a part or file" value="${esc(archState.query)}" data-fk="arch-filter" autocomplete="off" spellcheck="false"></div>
    <div class="ol-body">${body}</div>
    ${quiet ? `<div class="ol-foot"><button type="button" class="link quiet" data-act="arch" data-arch="unchanged" aria-pressed="${archState.unchanged}" data-fk="arch-unchanged">${archState.unchanged ? 'Hide unchanged parts' : 'Show unchanged parts'}</button></div>` : ''}
  </nav>`;
}

// Filter rows in place, so focus stays in the field while typing.
function applyOutlineFilter(root = app) {
  const outline = root.querySelector('.arch-outline');
  if (!outline) return;
  const items = [...outline.querySelectorAll('.ol-item')];
  const found = archState.outline && archFilter(archState.outline.tree, archState.query);
  outline.classList.toggle('is-filtering', Boolean(found));
  for (const li of items) {
    const key = li.dataset.node;
    li.hidden = Boolean(found) && !found.keep.has(key);
    li.classList.toggle('is-hit', Boolean(found?.hits.has(key)));
    const base = li.querySelector(':scope > .ol-row .ol-base');
    if (base) {
      base.dataset.name ??= base.textContent;
      base.innerHTML = archMarked(base.dataset.name, found?.hits.has(key) ? archState.query : '');
    }
    const list = li.querySelector(':scope > ul');
    const caret = li.querySelector(':scope > .ol-row > .ol-caret');
    if (!list || !caret) continue;
    const open = found ? true : caret.getAttribute('aria-expanded') === 'true';
    list.hidden = !open;
  }
  const none = outline.querySelector('.ol-none[hidden], .ol-none.is-filter-empty');
  if (none) {
    const empty = Boolean(found) && !found.keep.size;
    none.hidden = !empty;
    none.classList.toggle('is-filter-empty', empty);
    if (empty) none.textContent = `Nothing matches “${archState.query.trim()}”.`;
  }
}

// The name with every searched word marked.
function archMarked(name, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = name.toLowerCase(), on = new Array(name.length).fill(false);
  for (const w of words) for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + 1)) on.fill(true, i, i + w.length);
  let out = '';
  for (let i = 0; i < name.length;) {
    let j = i;
    while (j < name.length && on[j] === on[i]) j++;
    out += on[i] ? `<mark>${esc(name.slice(i, j))}</mark>` : esc(name.slice(i, j));
    i = j;
  }
  return out;
}

function archFilterInput(el) {
  archState.query = el.value;
  applyOutlineFilter();
}

// ---------- 2. the canvas ----------

// The key to the picture (archKeyItems): one row at the stage's bottom left, or, below 1280px
// and wherever the row would reach the zoom control (archKeyFit), a Key button that opens the
// same list in a popover. "+N" (more goals) is listed only when a box shows one (archKeyFit).
const ARCH_KEY_MARK = {
  goal: '<span class="intent-no">1</span>',
  more: '<span class="intent-no is-more">+2</span>',
  lines: '<span class="arch-key-bar"><span></span><span></span></span>',
  added: '<svg width="24" height="8" viewBox="0 0 24 8"><line class="edge e-added" x1="1" y1="4" x2="17" y2="4"></line><path class="arch-key-head e-added" d="M16 0.5 23 4 16 7.5z"></path></svg>',
  removed: '<svg width="24" height="8" viewBox="0 0 24 8"><line class="edge e-removed" x1="1" y1="4" x2="17" y2="4"></line><path class="arch-key-head e-removed" d="M16 0.5 23 4 16 7.5z"></path></svg>',
  faded: '<span class="arch-key-faded"></span>',
};
function levelKey(view, edges) {
  const reach = archState.reach, x = intentById(archGoal());
  // Plain boxes say New, Removed or Not changed in a word and draw no lines bar, so its key does not explain one.
  const plain = isPlain();
  const parts = view.nodes.map((n) => ({ n, e: elementById(n.id) })).filter(({ e }) => e && ARCH_PARTS.includes(e.type)).map(({ n, e }) => ({
    inside: Boolean(n.inside), status: e.status, goals: (e.intents ?? []).map(intentById).filter((g) => g?.number).length,
    problems: liveFindings(e).length, lines: plain || !e.files.length ? 0 : e.additions + e.deletions, off: Boolean(reach && !reach.elements.has(e.id)) }));
  const goal = x ? { number: x.number, housekeeping: Boolean(x.housekeeping), house: houseName() } : null;
  const items = archKeyItems(parts, edges, goal);
  if (!items.length) return '';
  // The phone's list layout draws no arrows: archKeyFit then hides their entries, and the whole
  // key when nothing it explains is shown.
  const listed = new Set(archKeyItems(parts, edges, goal, { list: true }).map((i) => i.key));
  const item = ({ key, label }) => `<li data-key="${key}"${key === 'more' ? ' hidden' : ''}${key !== 'more' && !listed.has(key) ? ' data-arrows' : ''}><span class="arch-key-mark" aria-hidden="true">${ARCH_KEY_MARK[key]}</span>${esc(label)}</li>`;
  const list = items.flatMap((i) => i.key === 'goal' ? [i, { key: 'more', label: 'More goals' }] : [i]);
  const open = archState.keyOpen;
  const narrow = (window.innerWidth ?? 1440) < 1280;
  return `<div class="arch-key${narrow ? ' is-collapsed' : ''}${open ? ' is-open' : ''}"${listed.size ? '' : ' data-arrows-only'}>
    <button type="button" class="arch-key-btn" data-act="arch" data-arch="key" aria-expanded="${open}" aria-controls="arch-key-list" data-fk="arch-key">Key<span class="arch-caret" aria-hidden="true"></span></button>
    <ul class="arch-key-list" id="arch-key-list" role="list" aria-label="Key to the picture">${list.map(item).join('')}</ul></div>`;
}

// After drawing: list "+N" when a box shows it, and fold the row into the Key button when the
// screen is narrow or the row would run into the zoom control.
function archKeyFit() {
  const key = app.querySelector('.arch-key');
  if (!key) return;
  const more = key.querySelector('[data-key="more"]');
  if (more) more.hidden = !app.querySelector('.arch-stage .intent-no.is-more');
  const list = Boolean(app.querySelector('.arch-stage .level-list'));
  for (const li of key.querySelectorAll('[data-arrows]')) li.hidden = list;
  key.hidden = list && key.hasAttribute('data-arrows-only') && (!more || more.hidden);
  if (window.innerWidth < 1280) key.classList.add('is-collapsed');
  else {
    key.classList.remove('is-collapsed');
    const zoom = app.querySelector('.arch-zoom');
    const row = key.querySelector('.arch-key-list');
    const room = zoom?.getClientRects().length ? zoom.getBoundingClientRect().left - 12 : key.parentElement.getBoundingClientRect().right;
    const wraps = row.getBoundingClientRect().height > 40;
    key.classList.toggle('is-collapsed', wraps || row.getBoundingClientRect().right > room);
  }
  // An open popover whose button went away (the key became a row, or has nothing to show) is
  // closed, so it does not take the next Esc; focus it held (lost to the page) goes to the stage.
  if (archState.keyOpen && (key.hidden || !key.classList.contains('is-collapsed'))) {
    const held = [document.body, key.querySelector('.arch-key-btn'), null].includes(document.activeElement);
    archKeyOpen(false);
    if (held) app.querySelector('.arch-stage')?.focus({ preventScroll: true });
  }
}
function archKeyOpen(open, focus = false) {
  archState.keyOpen = open;
  const key = app.querySelector('.arch-key');
  key?.classList.toggle('is-open', open);
  key?.querySelector('.arch-key-btn')?.setAttribute('aria-expanded', open);
  if (focus) key?.querySelector('.arch-key-btn')?.focus({ preventScroll: true });
}

// A level's picture; its legend and the zoom control float in the stage's corners (archHtml).
function graphLevelHtml(scope, e) {
  const view = data.views[scope];
  const inside = view?.nodes.filter((n) => n.inside) ?? [];
  if (!view || !inside.length) return { body: '<p class="arch-empty">The map does not describe any parts here, so there is nothing to zoom into.</p>', legend: '', picture: false };
  const gone = (id) => elementById(id).status === 'removed';
  const edges = view.edges.filter((r) => r.status !== 'removed' || gone(r.from) || gone(r.to));
  const largest = largestChange(inside.map((n) => elementById(n.id)));
  const nothing = e && e.status === 'unchanged' ? `<p class="arch-note">Nothing in ${esc(e.name)} changed.</p>` : '';
  const frame = e ? `${e.name} · ${archKind(e).split(' · ')[0]}` : '';
  return { body: `${nothing}<figure class="level-figure" aria-label="${esc(e ? `The parts of ${e.name}` : 'The system and what it works with')}">${graphHtml({ mode: 'level', frame, nodes: view.nodes, edges, largest })}</figure>`,
    legend: levelKey(view, edges), picture: true };
}

// The zoom control: −, the scale, +, Fit. The scale is filled in once the picture is drawn.
function archZoomHtml() {
  const button = (what, inner, label, keys, extra = '') => `<button type="button" class="arch-zoom-btn" data-act="arch" data-arch="zoom-${what}" aria-label="${label}" title="${label} (${keys})" aria-keyshortcuts="${keys}" data-fk="arch-zoom-${what}"${extra}>${inner}</button>`;
  return `<div class="arch-zoom" role="group" aria-label="Zoom the picture">${button('out', '−', 'Zoom out', '-')}<output class="arch-zoom-level" aria-live="polite" aria-label="Zoom level">100%</output>${button('in', '+', 'Zoom in', '+')}${button('fit', 'Fit', 'Fit the picture to the screen', '0', ` aria-pressed="${archState.zoom == null}"`)}</div>`;
}

const FILE_CARD_LIMIT = 12;
function cardsHtml(e) {
  const files = archFilesOf(data, e);
  if (!files.length) return `<p class="arch-empty">${esc(e.name)} did not change. It is on the map so you can see what the changed parts work with.</p>`;
  const largest = largestChange(files.map((i) => data.files[i]));
  const reach = archState.reach;
  const card = (i) => {
    const f = data.files[i];
    const { base, dir } = archFileName(f.path);
    const titles = archFileChanges(data, i).map((c) => c.title);
    const goals = [...new Set(archFileStory(data, i).goals.map((g) => g.intent.id))];
    const problems = archFileProblems(data, i, review.dismissed);
    const dim = reach && !reach.files.has(i);
    // The meter says a file changed; only New file, Deleted and Renamed get a chip.
    const status = archFileStatus(f);
    const more = titles.length > 2 ? `<li class="card-more">+${titles.length - 2} more</li>` : '';
    return `<li class="arch-card${dim ? ' off-goal' : ''}" data-file="${i}">
      <a class="card-link" href="${archFileHref(i)}" data-act="arch" data-arch="zoom" data-fk="card-${i}" aria-label="${esc(`${base}${dir ? ` in ${dir}` : ''}: ${status === 'changed' ? '' : `${chipWords(status, true)}, `}${linesWords(f.additions, f.deletions)}${problems.length ? `, ${plural(problems.length, 'problem')}` : ''}`)}">
        <span class="card-top">${dir ? `<span class="card-dir">${esc(dir)}</span>` : '<span class="card-dir">Top folder</span>'}${status === 'changed' ? '' : chipHtml(status, f)}</span>
        <span class="card-name">${esc(base)}</span>
        ${archFileSize(f, largest)}
        ${titles.length ? `<ul class="card-changes" role="list">${titles.slice(0, 2).map((t) => `<li>${authored(t, 'A technical change', { links: false })}</li>`).join('')}${more}</ul>` : ''}
        <span class="card-foot">${archBadgesHtml(goals)}${archFlagHtml(problems)}<span class="card-zoom" aria-hidden="true">Open file ›</span></span>
      </a></li>`;
  };
  const first = files.slice(0, FILE_CARD_LIMIT), rest = files.slice(FILE_CARD_LIMIT);
  return `<ul class="arch-cards" role="list" aria-label="${esc(`Files changed in ${e.name}, largest change first`)}">${first.map(card).join('')}</ul>
    ${rest.length ? detailsHtml(`arch-cards-${e.id}`, `Show all ${files.length} files`, `<ul class="arch-cards" role="list">${rest.map(card).join('')}</ul>`, 'arch-more', { kind: 'arch-all-cards' }) : ''}`;
}

function archChangeHtml(item, i) {
  const c = item.change;
  // Plain says what a change does in the author's own first sentence (the one the outline shows),
  // whole, and marked when it reads as technical; Code shows the whole note.
  const text = isPlain() ? (c.gist ? `<p>${plainField(c.gist)}</p>` : '') : c.note ? md(c.note) : '';
  const problems = item.problems.length ? `<ul class="arch-problems" role="list">${item.problems.map((f) => `<li><a href="${findingHref(f)}">${findingSeverity(f)}<span>${isPlain() ? wordText(plainFindingLabel(f)) : wordInlineUnlinked(findingLabel(f))}</span></a></li>`).join('')}</ul>` : '';
  const code = isPlain() || !item.excerpts.length ? '' : archLinesHtml(item, i);
  const reviewLink = archReviewLink(c.key, ` data-fk="arch-change-review-${esc(c.key)}"`);
  return `<article class="arch-change" data-anchor="${esc(reg(tChange(c, item.intent)))}" aria-labelledby="arch-change-${i}">
    <h3 id="arch-change-${i}">${authored(c.title, 'A technical change')}</h3>
    ${text ? `<div class="prose arch-change-text" data-words>${text}</div>` : ''}${problems}${code}
    ${reviewLink ? `<p class="arch-change-foot">${reviewLink}</p>` : ''}
  </article>`;
}

// The changed lines of one change in this file: the first ~30, the rest behind "Show all N
// lines" (opened in place; Expand all / Collapse all in the file bar). Line numbers keep the
// reader here (archRowHref) and the marked line (at=row:…) is highlighted.
function archLinesHtml(item, n) {
  const runs = item.excerpts, file = data.files[runs[0].file];
  const cut = archCapRuns(runs);
  const anchor = ui.route.row;
  const gap = '<div class="excerpt-gap"><span aria-hidden="true">⋯</span><span class="visually-hidden">Lines skipped</span></div>';
  const tables = (list) => list.map((run) => tableHtml(run.file, run.hunk, run.from, run.to, anchor)).join(gap);
  const ranges = runs.map(rangeOf), list = archRangeList(ranges.filter((r) => r !== 'removed'));
  const removed = list.text && ranges.includes('removed') ? ', plus removed lines' : '';
  const range = list.text ? `<span class="range"${list.more ? ` title="${esc(list.full + removed)}"` : ''}>${esc(list.text + removed)}</span>` : '<span class="range">Removed lines</span>';
  const split = cut.rest.length && cut.shown.at(-1).hunk === cut.rest[0].hunk && cut.shown.at(-1).to + 1 === cut.rest[0].from;
  const label = `<span class="when-closed">Show all ${formatNumber(cut.total)} lines</span><span class="when-open">Show the first ${formatNumber(cut.total - cut.hidden)} lines only</span>`;
  // The hidden lines are built when they are first shown (archFillLazy); open already, holding
  // the marked line or a line being commented on, they are built now (and a marked line opens them).
  const kind = `arch-lines:${item.change.key}:${runs[0].file}`;
  const composing = ui.composer?.key?.startsWith('line:') && archRunsHold(cut.rest, ui.composer.key.slice(5));
  if (archState.revealRow && archRunsHold(cut.rest, archState.revealRow)) ui.disclosures.set(kind, true);
  const build = () => (split ? '' : gap) + tables(cut.rest);
  let body = '';
  if (cut.rest.length) {
    if (composing || ui.disclosures.open(kind)) body = build();
    else { archState.lazy.set(`arch-lines-${n}`, build); body = `<div class="arch-lazy" data-arch-lazy="arch-lines-${n}"></div>`; }
  }
  const rest = cut.rest.length ? detailsHtml(`arch-lines-${n}`, label, body, 'arch-lines', { kind }) : '';
  return `<div class="excerpt arch-excerpt"><div class="excerpt-head">${range}${file.status === 'added' ? '<span class="tag">new file</span>' : file.status === 'deleted' ? '<span class="tag">deleted file</span>' : ''}${cut.hidden ? `<span class="tag">${formatNumber(cut.total - cut.hidden)} of ${formatNumber(cut.total)} lines shown below</span>` : ''}</div>${tables(cut.shown)}${rest}</div>`;
}

// Build the hidden lines of the long changes whose panels were opened since the last render
// (by their button, Expand all, X or a revealed line). A mutation observer catches every way.
let archLazyWatch = null;
function archFillLazy(root = app) {
  let filled = false;
  for (const slot of root.querySelectorAll('[data-arch-lazy]')) {
    const panel = slot.closest('.disclosure-body');
    const build = archState.lazy.get(slot.dataset.archLazy);
    if (panel?.hidden || !build) continue;
    archState.lazy.delete(slot.dataset.archLazy);
    slot.outerHTML = build();
    filled = true;
  }
  // The inserted diff tables need their one keyboard stop.
  if (filled) lineStops(root);
}
function archWatchLazy() {
  const panels = [...app.querySelectorAll('[data-arch-lazy]')].map((slot) => slot.closest('.disclosure-body')).filter(Boolean);
  if (!panels.length) return;
  archLazyWatch ??= new MutationObserver(() => archFillLazy());
  for (const panel of panels) archLazyWatch.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
}

// "Open in review" for a change: in Code the step that shows it; in Plain its goal's step (Plain
// steps show goals, not changes). Without one (routine edits have no Plain step) it leads to the
// change's step in Code and says so; nothing when no step shows the change at all.
function archReviewLink(key, attrs = '') {
  const intent = changeByKey(key)?.intent;
  const here = isPlain() ? queue().find((s) => s.kind === 'behaviour' && s.intent === intent) : stepForChange(key);
  if (here) return `<a href="${stepHref(here.id, `change:${key}`)}"${attrs}>Open in review →</a>`;
  const code = stepForChange(key, 'code');
  return code ? `<a href="${href('review', code.id, `change:${key}`, { depth: 'code' })}"${attrs}>Open in review (Code) →</a>` : '';
}

// The file level's sticky bar (Code): By goal | Whole file, then Expand all / Collapse all for
// the long changes, or the reader's Diff · New · Original choice (plus round scope from Round 2).
function archFileBarHtml(i, view, capped) {
  const f = data.files[i];
  const choice = (key, label) => `<a class="seg-btn" href="${archHref(f.component, { file: i, view: key })}"${view === key ? ' aria-current="page"' : ''} data-fk="arch-view-${key}">${label}</a>`;
  const hasCode = Boolean(typeof activeCodeFile === 'function' ? activeCodeFile(i).file?.code : f.code);
  const tools = view === 'file' ? (typeof codeToolsBar === 'function' ? codeToolsBar(i, { hasCode }) : (f.code ? sourceTools(i) : ''))
    : capped ? `<span class="arch-filebar-all">${named('arch', 'Expand all', ' data-arch="lines-all" data-open="true"', 'arch-lines-open')}${named('arch', 'Collapse all', ' data-arch="lines-all" data-open="false"', 'arch-lines-close')}</span>` : '';
  return `<div class="arch-filebar"><nav class="shot-switch arch-viewswitch" aria-label="Show the file">${choice('goal', 'By goal')}${choice('file', 'Whole file')}</nav>${tools}</div>`;
}

// The whole file in the review's code reader (Diff · New · Original), with its line anchors.
function archWholeFileHtml(i) {
  const f = data.files[i];
  if (typeof isRoundScope === 'function' && isRoundScope()) {
    return `<div class="arch-reader">${roundFileDiffHtml(i, ui.route.row, { peek: true })}</div>`;
  }
  const runs = f.hunks.map((h, k) => ({ file: i, hunk: k, from: 0, to: h.rows.length - 1 }));
  if (f.code && !ui.source.has(i)) sourceUI(i).whole = true;
  if (f.code && sourceView(i) !== 'diff') return `<div class="arch-reader">${sourceExcerpt(i, runs, ui.route.row, { peek: true })}</div>`;
  const hunkTable = (h, k) => (typeof diffRunHtml === 'function' ? diffRunHtml(i, k, 0, h.rows.length - 1, ui.route.row) : tableHtml(i, k, 0, h.rows.length - 1, ui.route.row));
  return `<div class="arch-reader">${f.hunks.map((h, k) => `<section class="excerpt"><div class="excerpt-head"><span class="range">Hunk ${k + 1}</span>${h.context ? `<span class="mono muted">${esc(h.context)}</span>` : ''}</div>${hunkTable(h, k)}</section>`).join('') || '<p class="muted">No text diff to show.</p>'}</div>`;
}

// Which view a file level shows: the address's, except that a marked line no change shows
// opens the whole file.
function archFileView(i, story) {
  if (isPlain() || !data.files[i].hunks?.length || data.files[i].binary) return 'goal';
  const row = asRow(ui.route.row);
  if (row && row.file === i && !archStoryShows(story, ui.route.row)) return 'file';
  return archView();
}

// Mount this after the stage exists so side-by-side uses its new content width.
function archWholeStage(i) {
  return archFileBarHtml(i, 'file', false) + `<div class="arch-story is-whole">${archWholeFileHtml(i)}</div>`;
}

function fileStoryHtml(i, story) {
  const f = data.files[i];
  const capped = [...story.goals.flatMap((g) => g.changes), ...story.routine].some((item) => archCapRuns(item.excerpts).hidden);
  const bar = isPlain() || f.binary || !f.hunks?.length ? '' : archFileBarHtml(i, 'goal', capped);
  let n = 0;
  const noText = f.binary ? 'This is a picture or another file that is not text, so there are no lines to show.'
    : !f.hunks?.length ? 'No changed lines were stored for this file.' : '';
  // Layer 2 → Layer 3, as on a goal and a problem: the same card zooms into this file's code.
  const switcher = isPlain() && !f.binary && f.hunks?.length ? `<div class="arch-codeswitch">${zoomCard({ act: 'depth', title: 'Show the code', sub: 'This page explains the file in words; the code shows its changed lines',
    fk: 'arch-show-code', extra: ' data-depth="code" aria-keyshortcuts="D"' })}</div>` : '';
  const groups = story.goals.map((g) => {
    const x = g.intent;
    return `<section class="arch-goal-group" aria-label="${esc(goalLabel(x))}">
      <header class="arch-goal-head">${x.number ? `<span class="intent-no">${x.number}</span>` : `<span class="arch-goal-kind">${houseName()}</span>`}<h2>${wordText(x.title)}</h2>${archReadGoal(x, 'arch-goal-read')}</header>
      ${g.changes.map((item) => archChangeHtml(item, ++n)).join('')}</section>`;
  }).join('');
  const routine = story.routine.length
    ? detailsHtml(`arch-routine-${i}`, `${houseName()} · ${story.routineLines ? plural(story.routineLines, 'line') : plural(story.routine.length, 'change')}`, `<p class="muted">Edits that follow from the rest, such as renames, version numbers and generated files. Safe to skim.</p>${story.routine.map((item) => archChangeHtml(item, ++n)).join('')}`, 'arch-routine',
      story.goals.length ? { kind: 'arch-routine' } : { kind: 'arch-routine-only', initial: true })
    : '';
  const none = !groups && !routine ? '<p class="arch-empty">No change in the map explains this file.</p>' : '';
  return `${bar}<div class="arch-story">${noText ? `<p class="arch-note">${noText}</p>` : ''}${switcher}${groups}${routine}${none}</div>`;
}

// ---------- 3. the inspector ----------

function inspectorSection(title, body, extra = '') {
  return body ? `<section class="insp-section"${extra}><h2>${title}</h2>${body}</section>` : '';
}

function kindsHtml(e) {
  const kinds = archKinds(data, e);
  if (kinds.length < 2) return '';
  return `<div class="insp-kinds">${kindsBarHtml(kinds)}<span class="kinds-caption">${kinds.map((k) => `${formatNumber(k.files)} ${k.label}`).join(' · ')}</span></div>`;
}

// A goal that only needs a file through another goal's shared change says whose change it is.
const archNeedsText = (by) => `Needs the change made for ${sumList(by.map((x) => x.number ? `goal ${x.number}` : houseName().toLowerCase()))}`;
function goalsHere(e, file, story = null) {
  const goals = story
    ? [...[...new Set([...story.goals.map((g) => g.intent), ...story.routine.map((r) => r.intent)])].map((intent) => ({ intent, files: 1 })),
      ...story.needs.map(({ intent, by }) => ({ intent, files: 1, by }))]
    : archGoalsIn(data, e);
  if (!goals.length) return '';
  const chosen = archGoal();
  const scope = file != null ? data.files[file].component : e.id;
  return `<ul class="insp-goals" role="list">${goals.map(({ intent: x, files, by }) => {
    const on = chosen === x.id;
    return `<li class="${on ? 'is-on' : ''}">${x.number ? `<span class="intent-no">${x.number}</span>` : '<span class="intent-no is-house" aria-hidden="true">H</span>'}
      <div class="insp-goal-text"><span class="insp-goal-title">${wordText(x.number ? x.title : `${houseName()}: ${x.title}`)}</span>
      <span class="insp-goal-meta">${file == null && files ? `<span class="insp-goal-files">${plural(files, 'file')} here</span>` : by ? `<span class="insp-goal-files">${archNeedsText(by)}</span>` : ''}<span class="insp-goal-actions"><a href="${archHref(scope, { file, goal: on ? null : x.id })}" data-fk="insp-goal-${esc(x.id)}"${on ? ' aria-current="true" aria-label="Stop highlighting this goal" title="Stop highlighting this goal"' : ' aria-label="Highlight this goal on the picture" title="Highlight this goal on the picture"'}>${on ? 'Clear' : 'Highlight'}</a>${archReadGoal(x, '', x.housekeeping ? 'Read it' : null)}</span></span></div></li>`;
  }).join('')}</ul>`;
}

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };
const archBySeverity = (list) => [...list].sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3));
function problemsHere(list) {
  if (!list.length) return '';
  list = archBySeverity(list);
  return `<ul class="insp-problems" role="list">${list.map((f) => `<li><a href="${findingHref(f)}">${findingSeverity(f)}<span>${isPlain() ? wordText(plainFindingLabel(f)) : wordInlineUnlinked(findingLabel(f))}</span></a></li>`).join('')}</ul>`;
}

const LARGEST = 5;
// The largest files under a system or container. A component's level shows its files as cards
// already, so it has no such list.
function largestHere(e) {
  const files = archFilesOf(data, e);
  if (!files.length) return '';
  const largest = largestChange(files.map((i) => data.files[i]));
  const row = (i) => {
    const f = data.files[i];
    const { base, dir } = archFileName(f.path);
    return `<li><a href="${archFileHref(i)}" title="${esc(f.path)}"><span class="insp-file"><span class="insp-file-base">${esc(base)}</span><span class="insp-file-dir">${esc(dir)}</span></span>${archFileNoLines(f) ? `<span class="insp-file-kind">${archFileNoLines(f).short}</span>` : meterHtml(f.additions, f.deletions, largest)}</a></li>`;
  };
  const rest = files.slice(LARGEST);
  const all = rest.length ? detailsHtml(`arch-largest-${e.id}`, `All ${files.length} files`, `<ul class="insp-files" role="list">${rest.map(row).join('')}</ul>`, 'insp-all', { kind: 'arch-all-files' }) : '';
  return `<ul class="insp-files" role="list">${files.slice(0, LARGEST).map(row).join('')}</ul>${all}`;
}

function connectionsHere(e) {
  const { uses, usedBy } = archConnections(data, e.id);
  if (!uses.length && !usedBy.length) return '';
  // Uses reads "hands tokens to Renderer"; Used by reads "Buyer types into it".
  const item = (c, by) => {
    const other = elementById(c.id);
    if (!other) return '';
    const link = zoomHref(other) ? archHref(other.id) : null;
    const mark = ['added', 'removed'].includes(c.status) ? chipHtml(c.status) : '';
    const where = archElsewhere(data, e.id, other.id);
    const bare = link ? `<a href="${link}">${esc(other.name)}</a>` : `<span>${esc(other.name)}</span>`;
    const name = where ? `<span class="conn-name">${bare} <span class="conn-where">(in ${esc(where)})</span></span>` : bare;
    const label = c.label ? `<span class="conn-label">${wordText(by ? `${c.label} it` : c.label)}</span>` : '';
    return `<li class="conn-${c.status}">${by ? `${name}${label}` : `${label}${name}`}${mark}</li>`;
  };
  const list = (title, items, by) => items.length ? `<div class="insp-conn"><h3>${title}</h3><ul role="list">${items.map((c) => item(c, by)).join('')}</ul></div>` : '';
  return list('Uses', uses, false) + list('Used by', usedBy, true);
}

function inspectorHtml({ level, e, file }, story) {
  if (level === 'file') {
    const f = data.files[file];
    const owner = elementById(f.component);
    const problems = archFileProblems(data, file, review.dismissed);
    const first = [...story.goals.flatMap((g) => g.changes), ...story.routine][0];
    const reviewLink = first && archReviewLink(first.change.key, ' class="btn small primary" data-fk="insp-review"');
    const t = tFile(f);
    const status = archFileStatus(f);
    const about = `<p class="insp-path">${esc(f.path)}</p>${status === 'renamed' && f.oldPath ? `<p class="insp-lead">Renamed from <span class="mono">${esc(f.oldPath)}</span></p>` : ''}
      ${owner ? `<p class="insp-owner">Part of <a href="${archHref(owner.id)}">${esc(owner.name)}</a></p>` : ''}`;
    return `<div class="insp-about" data-anchor="${esc(reg(t))}">${about}<p class="insp-size">${archFileSize(f, 0, { bar: false, unit: 'lines' })}</p>
      ${reviewLink ? `<p class="insp-cta">${reviewLink}</p>` : ''}</div>
      ${inspectorSection('Problems here', problemsHere(problems))}
      ${inspectorSection('Goals this file serves', goalsHere(e, file, story))}
      <div class="insp-comment">${commentButton(t, 'Comment on this file')}${thread(t.key)}</div>`;
  }
  const subject = e ?? elementById(data.root);
  if (!subject) return '<p class="arch-empty">The map does not describe the system.</p>';
  const problems = liveFindings(subject);
  // Here a description wraps, so in Plain it says when it is written in technical wording.
  const say = (text) => isPlain() && typeof authoredProse === 'function' ? authoredProse(text) : wordText(text);
  const before = subject.before ? `<dl class="insp-compare"><div><dt>Before</dt><dd>${say(subject.before)}</dd></div><div><dt>Now</dt><dd>${say(subject.description)}</dd></div></dl>` : (subject.description ? `<p class="insp-lead">${say(subject.description)}</p>` : '');
  const size = subject.files.length
    ? `<p class="insp-size">${meterHtml(subject.additions, subject.deletions, 0, { files: subject.files.length, bar: false, unit: 'lines' })}</p>${kindsHtml(subject)}`
    : '<p class="insp-size muted">No files changed here.</p>';
  const t = level === 'component' ? tComponent(subject) : null;
  return `<div class="insp-about"${t ? ` data-anchor="${esc(reg(t))}"` : ''}>${level === 'context' ? `<p class="insp-kicker">${esc(subject.name)} as a whole</p>` : ''}${before}${size}</div>
    ${inspectorSection('Problems here', problemsHere(problems))}
    ${inspectorSection(level === 'component' ? 'Goals that reach into this part' : 'Goals that reach in here', goalsHere(subject, null))}
    ${level === 'component' ? '' : inspectorSection('Largest changes here', largestHere(subject))}
    ${level === 'component' ? inspectorSection('Connections', connectionsHere(subject)) : ''}
    ${t ? `<div class="insp-comment">${commentButton(t, isPlain() ? 'Comment on this part' : 'Comment on this component')}${thread(t.key)}</div>` : ''}`;
}

// ---------- the page ----------

function archRevealInspector() {
  archState.insp = true;
  archState.tab = 'details';
}

// Leaving a place resets what belongs to it: the zoom, the narrow screen's tab, the goal menu,
// the inspector revealed for a comment, and the scale the picture had.
function archEnter() {
  archState.zoom = null;
  archState.tab = 'main';
  archState.menu = false;
  archState.insp = null;
  archState.fitMemo = null;
  archState.more = false;
  archState.keyOpen = false;
}

function archHtml(scope) {
  const where = archLevel(scope);
  const { level, e, file } = where;
  archState.reach = archGoal() ? archGoalReach(data, archGoal()) : null;
  archState.lazy = new Map();
  // Zooming somewhere re-opens the path to it before the outline is drawn (archMounted then
  // notes the new place).
  if (archState.scope !== archPlace()) { archReopenPath(archState.open, data, scope); archEnter(); }
  // A followed comment link lives in the inspector: show it, folded or on its narrow-screen tab.
  if (archState.revealInsp) { archState.revealInsp = false; archRevealInspector(); }
  archState.outline = archOutlineModel(data, { scope, unchanged: archState.unchanged, dismissed: review.dismissed });
  const title = archTitle(where);
  const key = file != null ? `${scope}-f${file}` : scope;
  const graph = ['context', 'system', 'container'].includes(level) ? graphLevelHtml(scope, e) : null;
  const story = level === 'file' ? archFileStory(data, file, review.dismissed) : null;
  const whole = story && archFileView(file, story) === 'file';
  const body = story ? (whole ? '' : fileStoryHtml(file, story)) : level === 'component' ? cardsHtml(e) : graph.body;
  const outline = archPaneOpen('outline'), inspector = archPaneOpen('inspector');
  const rail = (pane) => `<div class="arch-rail is-${pane}">${archPaneButton(pane, false)}</div>`;
  // Narrow screens: one sticky row with Browse, Up, the goal menu and the Map | details switch.
  const tab = (key, label) => `<button type="button" class="arch-tab" data-act="arch" data-arch="tab" data-tab="${key}" aria-pressed="${archState.tab === key}" data-fk="arch-tab-${key}">${label}</button>`;
  const up = archParent(data, scope, file);
  const bar = `<div class="arch-bar">
    <button type="button" class="arch-bar-btn arch-browse" data-act="arch" data-arch="browse" aria-expanded="${archState.browse}" aria-controls="arch-outline" aria-label="Browse the architecture" title="Browse the architecture" data-fk="arch-browse"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M2.5 4h11M2.5 8h11M2.5 12h7"></path></svg><span class="arch-bar-label">Browse</span></button>
    ${up ? `<a class="arch-bar-btn" href="${archHref(up.scope)}" aria-label="Up one level" title="Up one level" data-fk="arch-bar-up"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M8 13V3.5M3.5 7.5 8 3l4.5 4.5"></path></svg><span class="arch-bar-label">Up</span></a>` : ''}
    ${archGoalMenuHtml(scope, file)}
    <div class="arch-tabs" role="group" aria-label="Show">${tab('main', level === 'file' ? 'File' : 'Map')}${tab('details', '<span class="arch-tab-long">What changed here</span><span class="arch-tab-short">Details</span>')}</div></div>`;
  const zoomable = graph?.picture;
  const stage = `<div class="arch-stage" id="arch-stage" data-scroll="arch-stage-${esc(key)}${whole ? '-whole' : ''}"${whole ? ' data-code-pane' : ''}${zoomable ? ` tabindex="0" data-zoomable aria-label="${esc(`Picture of ${title.name}. Plus and minus zoom, 0 fits it to the screen.`)}" aria-keyshortcuts="+ - 0"` : ' tabindex="-1"'}>${body}</div>`;
  const foot = zoomable ? `<div class="arch-stage-foot">${graph.legend}${archZoomHtml()}</div>` : '';
  return `<div class="arch${archState.reach ? ' has-goal' : ''}${outline ? '' : ' no-outline'}${inspector ? '' : ' no-inspector'}" data-level="${level}" data-tab="${archState.tab}">
    ${bar}${outline ? '' : rail('outline')}${outlineHtml(scope, file)}
    <section class="arch-canvas" aria-labelledby="arch-title">
      <header class="arch-head">${archLayerBackHtml(scope, file)}
        <div class="arch-nav">${archUpHtml(scope, file)}${archTrailHtml(scope, file)}</div>
        <div class="arch-titlebar"><div class="arch-heading"><h1 id="arch-title" tabindex="-1">${esc(title.name)}${title.chip}</h1>${title.kind ? `<p class="arch-kind" title="${esc(title.kind)}">${esc(title.kind)}</p>` : ''}</div>${archGoalsHtml(scope, file)}</div>
        ${archBannerHtml(scope, file)}
      </header>
      ${stage}${foot}
    </section>
    <aside class="arch-inspector" id="arch-inspector" aria-label="What changed here" data-scroll="arch-insp-${esc(key)}"${inspector ? '' : ' data-folded'}><div class="insp-head"><h2 class="insp-title">What changed here</h2>${archPaneButton('inspector', true)}</div>${inspectorHtml(where, story)}</aside>
    ${inspector ? '' : rail('inspector')}
  </div>`;
}

// After the page is in the document: filter, bring the current outline row into view, show the
// picture's scale and wire the stage's dragging (once).
// A place is a level (and file) at one reading depth: switching depth is entering a new place,
// so what was set for one place (the inspector revealed for a comment, the zoom) stays there.
const archPlace = () => `${ui.depth}|${ui.route.map}|${ui.route.mapFile ?? ''}`;
function archMounted() {
  archState.revealRow = null;
  const file = ui.route.mapFile;
  const stage = app.querySelector('.arch-stage');
  // The file's code on screen reads each change's lines in this file, the same per-file record
  // as a goal's code: a change of several files is opened once each of them was read.
  if (!isPlain() && file != null && codeOnScreen(file) && stage?.getClientRects().length && stage.querySelector('tr[data-row], tr.source-row')) {
    for (const goal of data.intents) for (const change of goal.changes) {
      if (change.files.includes(file)) markFileRead(change.key, file);
    }
  }
  const scope = archPlace();
  if (archState.scope !== scope) {
    // On a narrow screen the outline is a menu: picking a row closes it.
    if (archState.scope !== null && archState.browse) {
      archState.browse = false;
      app.querySelector('.arch-outline')?.classList.remove('is-open');
      app.querySelector('.arch-browse')?.setAttribute('aria-expanded', 'false');
    }
  }
  applyOutlineFilter();
  archWatchLazy();
  const row = app.querySelector('.arch-outline [aria-current="location"]');
  const outline = app.querySelector('.arch-outline');
  if (row && outline && outline.scrollHeight > outline.clientHeight && archState.scope !== scope) {
    const a = row.getBoundingClientRect(), b = outline.getBoundingClientRect();
    if (a.top < b.top + 60 || a.bottom > b.bottom - 8) outline.scrollTop += a.top - b.top - b.height / 3;
  }
  archState.scope = scope;
  const level = app.querySelector('.arch-zoom-level');
  if (level) level.textContent = `${Math.round(archState.scale * 100)}%`;
  app.querySelector('.arch-stage[data-zoomable]')?.classList.toggle('is-pannable', archPannable());
  archKeyFit();
  if (!archState.wired) {
    archState.wired = true;
    document.addEventListener('pointerdown', archPanStart);
    document.addEventListener('click', archOutsideClick);
  }
}

// ---------- zooming and panning the picture ----------

// The scale a level's picture is drawn at (map.js drawGraphs): the reader's zoom, else fit.
// The room for the picture: the graph's width, and the stage's height below its top.
function archPictureRoom(el) {
  const stage = el?.closest('.arch-stage');
  if (!stage) return null;
  const css = getComputedStyle(stage);
  // Below 1100px the page scrolls as one: only the width counts.
  if (css.overflowY === 'visible') return { w: el.clientWidth, h: Infinity };
  const top = el.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop;
  return { w: el.clientWidth, h: stage.clientHeight - top - parseFloat(css.paddingBottom) };
}
function archPictureScale(natural, el) {
  const room = archPictureRoom(el);
  if (!room) return null;
  archState.fit = archFitScale(natural, room);
  archState.scale = archState.zoom ?? archState.fit;
  return archState.scale;
}

function archPannable() {
  const stage = app.querySelector('.arch-stage[data-zoomable]');
  return Boolean(stage && (stage.scrollWidth > stage.clientWidth + 1 || stage.scrollHeight > stage.clientHeight + 1));
}

// − and + step through ARCH_ZOOMS around the centre of the view; Fit goes back to fitting.
function archZoom(direction) {
  const stage = app.querySelector('.arch-stage[data-zoomable]');
  const picture = stage?.querySelector('.graph-size');
  if (!picture) return;
  const from = archState.scale;
  const to = direction === 0 ? null : archZoomStep(from, direction);
  const offset = (el, box) => { const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return { x: a.left - b.left + box.scrollLeft, y: a.top - b.top + box.scrollTop }; };
  const before = offset(picture, stage);
  const point = { x: archViewCentre({ scroll: stage.scrollLeft, view: stage.clientWidth, offset: before.x, scale: from }),
    y: archViewCentre({ scroll: stage.scrollTop, view: stage.clientHeight, offset: before.y, scale: from }) };
  archState.zoom = to;
  render();
  const now = app.querySelector('.arch-stage[data-zoomable]'), drawn = now?.querySelector('.graph-size');
  if (!drawn) return;
  const after = offset(drawn, now);
  now.scrollLeft = archScrollTo({ point: point.x, view: now.clientWidth, offset: after.x, scale: archState.scale });
  now.scrollTop = archScrollTo({ point: point.y, view: now.clientHeight, offset: after.y, scale: archState.scale });
}

// Dragging the stage's background pans a picture larger than the view. Boxes, links and
// buttons keep their clicks; only a mouse drags (touch scrolls natively).
let archPan = null;
function archPanStart(event) {
  const stage = event.target.closest?.('.arch-stage.is-pannable');
  if (!stage || event.button !== 0 || event.pointerType !== 'mouse' || event.target.closest('a, button, .node, input, .lv-link')) return;
  archPanEnd();
  archPan = { stage, x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop, id: event.pointerId };
  stage.classList.add('is-panning');
  stage.setPointerCapture?.(event.pointerId);
  for (const [type, fn] of ARCH_PAN_EVENTS) stage.addEventListener(type, fn);
  event.preventDefault();
}
// Only the pointer that started the drag moves or ends it; losing its capture ends it too
// (as does a re-render, before the stage it holds is replaced).
const archPanOwn = (event) => archPan && (event.pointerId == null || event.pointerId === archPan.id);
function archPanMove(event) {
  if (!archPanOwn(event)) return;
  if (!archPan.stage.isConnected) return archPanEnd();
  archPan.stage.scrollLeft = archPan.left - (event.clientX - archPan.x);
  archPan.stage.scrollTop = archPan.top - (event.clientY - archPan.y);
}
function archPanStop(event) { if (archPanOwn(event)) archPanEnd(); }
const ARCH_PAN_EVENTS = [['pointermove', archPanMove], ['pointerup', archPanStop], ['pointercancel', archPanStop], ['lostpointercapture', archPanStop]];
function archPanEnd() {
  if (!archPan) return;
  const { stage, id } = archPan;
  archPan = null;
  stage.classList.remove('is-panning');
  for (const [type, fn] of ARCH_PAN_EVENTS) stage.removeEventListener(type, fn);
  if (stage.hasPointerCapture?.(id)) stage.releasePointerCapture(id);
}

// The goal menu closes on a click outside it.
function archOutsideClick(event) {
  if (archState.menu && !event.target.closest?.('.arch-menu-wrap')) archMenu(false);
  if (archState.keyOpen && !event.target.closest?.('.arch-key')) archKeyOpen(false);
}
function archMenu(open) {
  archState.menu = open;
  const button = app.querySelector('.arch-goal-btn');
  button?.setAttribute('aria-expanded', open);
  const menu = app.querySelector('#arch-goal-menu');
  if (menu) menu.hidden = !open;
  if (open) {
    archState.browse = false;
    app.querySelector('.arch-outline')?.classList.remove('is-open');
    app.querySelector('.arch-browse')?.setAttribute('aria-expanded', 'false');
    (menu?.querySelector('[aria-current]') ?? menu?.querySelector('a'))?.focus({ preventScroll: true });
  }
}

// Keys on this page (called from app.js before its own): [ and ] fold the outline and the
// details; + − 0 zoom the picture when the stage (or a box in it) has focus.
function archKey(key, el) {
  if (key === '[' || key === ']') {
    if (matchMedia('(min-width: 1100px)').matches) archTogglePane(key === '[' ? 'outline' : 'inspector');
    return true;
  }
  if (!['+', '=', '-', '_', '0'].includes(key) || !el?.closest?.('.arch-stage[data-zoomable]')) return false;
  archZoom(key === '0' ? 0 : key === '-' || key === '_' ? -1 : 1);
  app.querySelector('.arch-stage[data-zoomable]')?.focus({ preventScroll: true });
  return true;
}

// What C comments on here. This page draws the threads of a file and of a component only (in
// the inspector, beside their Comment buttons): the focused one of those, else this level's.
// Those threads live in the inspector: when it is folded (or, on a narrow screen, the other
// tab is showing) it is revealed first, so the composer the caller opens next is visible.
function archCommentTarget(el) {
  const shown = (key) => key && app.querySelector(`.arch [data-act="comment"][data-key="${CSS.escape(key)}"]`) ? targets.get(key) : null;
  const target = shown(el?.dataset?.key) ?? shown(el?.closest?.('[data-anchor]')?.dataset.anchor)
    ?? shown(app.querySelector('.arch-inspector [data-act="comment"]')?.dataset.key) ?? null;
  const inspector = app.querySelector('.arch-inspector');
  if (target && !review.finishedAt && inspector && !inspector.getClientRects().length) {
    if (matchMedia('(min-width: 1100px)').matches) archState.insp = true;
    else archState.tab = 'details';
  }
  return target;
}

const archSheetOpen = () => !matchMedia('(min-width: 1100px)').matches && (archState.browse || archState.tab === 'details');

// Esc and U go up one level; Esc in a filled filter clears it first.
function archUp(el = null) {
  if (archState.menu) {
    archMenu(false);
    app.querySelector('.arch-goal-btn')?.focus({ preventScroll: true });
    return null;
  }
  if (archState.keyOpen) {
    archKeyOpen(false, true);
    return null;
  }
  if (archSheetOpen()) {
    const browse = archState.browse;
    if (browse) archState.browse = false;
    else archState.tab = 'main';
    render();
    app.querySelector(browse ? '.arch-browse' : '[data-fk="arch-tab-details"]')?.focus({ preventScroll: true });
    return null;
  }
  if (el?.matches?.('[data-arch-filter]') && el.value) {
    el.value = '';
    archState.query = '';
    applyOutlineFilter();
    return null;
  }
  const up = archParent(data, ui.route.map, archFileIndex(ui.route.map));
  return up ? archHref(up.scope) : null;
}

function archAction(el, event) {
  const what = el.dataset.arch;
  if (what === 'toggle') {
    const open = el.getAttribute('aria-expanded') !== 'true';
    archState.open.set(el.dataset.key, open);
    el.setAttribute('aria-expanded', open);
    const list = document.getElementById(el.getAttribute('aria-controls'));
    if (list && !archState.query.trim()) list.hidden = !open;
    return;
  }
  if (what === 'unchanged') { archState.unchanged = !archState.unchanged; return render(); }
  if (what === 'browse') {
    if (archState.menu) archMenu(false);
    archState.browse = !archState.browse;
    el.setAttribute('aria-expanded', archState.browse);
    app.querySelector('.arch-outline')?.classList.toggle('is-open', archState.browse);
    if (archState.browse) {
      app.querySelector('.arch-pane')?.scrollTo?.({ top: 0 });
      app.querySelector('.ol-filter')?.focus({ preventScroll: true });
    }
    return;
  }
  if (what === 'zoom') return archZoomInto(el, event);
  if (what === 'zoom-in' || what === 'zoom-out' || what === 'zoom-fit') return archZoom(what === 'zoom-in' ? 1 : what === 'zoom-out' ? -1 : 0);
  if (what === 'pane') return archTogglePane(el.dataset.pane);
  if (what === 'menu') return archMenu(!archState.menu);
  if (what === 'key') return archKeyOpen(!archState.keyOpen);
  if (what === 'menu-pick') {
    // Any choice, the current goal included, closes the menu and returns to its button.
    event.preventDefault();
    const to = el.getAttribute('href');
    archMenu(false);
    if (to !== location.hash) { history.pushState(null, '', to); onRoute(); }
    app.querySelector('.arch-goal-btn')?.focus({ preventScroll: true });
    return;
  }
  if (what === 'banner-more') {
    archState.more = !archState.more;
    render();
    app.querySelector('[data-fk="arch-banner-more"]')?.focus({ preventScroll: true });
    return;
  }
  if (what === 'tab') {
    archState.tab = el.dataset.tab;
    render();
    app.querySelector('.arch-pane')?.scrollTo?.({ top: 0 });
    return;
  }
  if (what === 'skip') {
    event.preventDefault();
    const stage = app.querySelector('.arch-stage');
    stage?.focus({ preventScroll: true });
    stage?.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (what === 'lines-all') {
    const open = el.dataset.open === 'true';
    for (const button of app.querySelectorAll('.arch-story [data-disclosure^="arch-lines:"]')) setDisclosure(button, open);
    archFillLazy();
    afterDisclosures();
  }
}

// Zooming feels like zooming: the box grows into the canvas (where the browser can).
function archZoomInto(el, event) {
  const to = el.getAttribute('href');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!to || !document.startViewTransition || reduced || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
  event.preventDefault();
  const from = el.closest('.node, .arch-card') ?? el;
  from.style.viewTransitionName = 'arch-zoom';
  // This transition's own stage: a later zoom may have drawn a newer one by the time it ends.
  let stage = null;
  const t = document.startViewTransition(() => {
    history.pushState(null, '', to);
    onRoute();
    stage = app.querySelector('.arch-stage');
    if (stage) stage.style.viewTransitionName = 'arch-zoom';
  });
  t.finished.finally(() => { if (stage) stage.style.viewTransitionName = ''; });
}
