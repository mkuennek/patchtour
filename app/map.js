// The pictures, all made of the system's own elements:
//   graph:    boxes and arrows, laid out by layoutMap. Every zoom level of the map is one,
//             drawn the C4 way: the subject inside a labelled boundary, its surroundings
//             outside. A structure diagram is a before/after pair of them.
//   flow:     the stages of a process in order, with what is different at each.
//   sequence: actors as columns, steps from top to bottom. Plain HTML over an SVG.
//   shape:    the fields of a record before and now.

let graphs = [];        // specs registered while the page HTML is built, drawn afterwards
let sequenceCount = 0;  // keeps SVG marker ids unique across the sequences on a page
let diagramCount = 0;

function resetGraphs() {
  graphs = [];
  sequenceCount = 0;
  diagramCount = 0;
}

function graphHtml(spec, caption = '') {
  graphs.push(spec);
  return `<div class="graph-box graph-${spec.mode}">${caption ? `<p class="graph-cap">${esc(caption)}</p>` : ''}<div class="graph" data-graph="${graphs.length - 1}"></div><div class="loose"></div></div>`;
}

function diagramHtml(d, large = false) {
  if (d.type === 'structure') return structureHtml(d);
  if (d.type === 'shape') return shapeHtml(d);
  const native = d.type === 'sequence' ? sequenceHtml(d) : flowHtml(d);
  if (large || (d.type === 'flow' && !d.lanes)) return native;
  return `<div class="fitted-diagram"><div class="native-diagram">${native}</div><div class="reflow-diagram" hidden>
    ${d.type === 'sequence' ? sequenceList(d) : lanesTable(d)}${largeButton({ diagram: d })}</div></div>`;
}

function shapeHtml(d, { changesOnly = false, caption = true } = {}) {
  const { visible, folded } = shapeRows(d.fields, changesOnly);
  const name = (value) => isPlain() ? esc(value) : `<span class="shape-name-code">${esc(value)}</span>`;
  const value = (field) => `<div class="shape-value"><span>${wordText(field.kind ?? '')}</span>${field.example !== null ? `<span class="shape-example">${field.example === '' ? 'Empty' : esc(field.example)}</span>` : ''}</div>${field.note ? `<div class="shape-note">${wordText(field.note)}</div>` : ''}`;
  const row = ({ status, changed, before, now }) => {
    const label = { new: 'New', removed: 'Removed', changed: 'Changed', renamed: before ? `Renamed from ${name(before.name)}` : '' }[status];
    const values = changed ? `<div class="shape-pair"><div><strong>Before</strong>${value(before)}</div><div><strong>Now</strong>${value(now)}</div></div>` : value(now ?? before);
    return `<tr class="shape-${status}"><th scope="row">${name((now ?? before).name)}${label ? `<span class="shape-status">${label}</span>` : ''}</th><td>${values}</td></tr>`;
  };
  if (changesOnly && !visible.length) return '<p class="shape-note">No fields changed.</p>';
  const kind = 'unchanged-fields', id = `${kind}-${++diagramCount}`;
  const open = folded.length && ui.disclosures.open(kind);
  const fold = folded.length ? `<tr><td colspan="2">${disclosureButton(id, `${plural(folded.length, 'field')} unchanged`, kind, open)}</td></tr>` : '';
  return `<table class="shape-table" aria-label="${esc(`Fields of ${d.of ?? 'the record'}`)}">${caption ? `<caption>${wordText(d.caption)}</caption>` : ''}
    <thead><tr><th scope="col">Field</th><th scope="col">Kind and example</th></tr></thead><tbody>${visible.map(row).join('')}${fold}</tbody>
    ${fold ? `<tbody id="disclose-${id}"${open ? '' : ' hidden'}>${folded.map(row).join('')}</tbody>` : ''}</table>`;
}

function sequenceList(d, limit = Infinity) {
  const name = (id) => authored(d.actors.find((a) => a.id === id)?.label ?? '', 'A part of the system');
  return `<ol class="sequence-list">${d.steps.slice(0, limit).map((s, i) => {
    const go = limit === Infinity && stepHit(s, i + 1, s.text);
    const f = limit === Infinity && !review.dismissed[s.finding] && findingById(s.finding);
    return `<li${s.alert ? ' class="alert"' : ''}>${s.at ? name(s.at) : `${name(s.from)} → ${name(s.to)}`}: ${authoredProse(s.text, 'A technical step. See Code for details.')}${go ? ` <span class="step-cue">${go.cue}</span>${go.hit}` : ''}${f ? ` ${flowFlag(f)}` : ''}</li>`;
  }).join('')}</ol>`;
}

function compactDiagram(d, limit) {
  if (d.type === 'sequence') return d.steps.length ? sequenceList(d, limit) : '';
  let stages;
  if (d.type === 'structure') stages = d.show.map(elementById).filter((e) => e.status !== 'unchanged').map((e) => ({ label: e.name, change: STATUS_LABEL[e.status] }));
  else if (d.lanes) stages = [...d.lanes.before.filter((s) => s.change === 'removed'), ...d.lanes.now.filter((s) => s.change)];
  else stages = d.steps.filter((s) => s.change);
  return stages.length ? `<ul class="story-stages">${stages.slice(0, limit).map((s) => `<li class="ch-${s.change}"><span class="flow-tag">${s.change}</span>${authored(s.label)}</li>`).join('')}</ul>` : '';
}

// The process before and now on a narrow screen: Now as one ordered list of its stages, each
// with what is new, changed or moved there and its problems, and Before folded into one line that
// lists the old stages in order (says which the change removed, and keeps each stage's problem
// and what happens when it fails, as the wide picture does). No empty cells: a stage that
// exists on one side only says so in its own mark.
function lanesTable(d) {
  const id = ++diagramCount;
  const { before, now } = d.lanes;
  const stages = now.map((s, i) => `<li class="reflow-lane-stage">${stageHtml(s, i + 1, 'div')}${failsHtml(s, i + 1)}</li>`).join('');
  const old = before.map((s, i) => {
    const flag = flowFlag(s.finding && !review.dismissed[s.finding] ? findingById(s.finding) : null);
    return `<li${s.change === 'removed' ? ' class="ch-removed"' : ''}><span class="reflow-before-label">${authored(s.label, 'Step')}</span>${s.change === 'removed' ? ' <span class="flow-tag">removed</span>' : ''}${flag ? ` ${flag}` : ''}${failsHtml(s, i + 1)}</li>`;
  }).join('');
  const removed = before.filter((s) => s.change === 'removed').length;
  const label = `Before (${plural(before.length, 'stage')}${removed ? `, ${formatNumber(removed)} removed` : ''})`;
  return `<div class="reflow-lanes">
    <p class="reflow-lane-name">Now</p><ol class="reflow-lane" aria-label="Stages now">${stages}</ol>
    ${before.length ? detailsHtml(`before-stages-${id}`, label, `<ol class="reflow-before" aria-label="Stages before">${old}</ol>`, 'reflow-before-fold', { kind: 'before-stages' }) : ''}</div>`;
}

function positionDiagrams() {
  for (const box of app.querySelectorAll('.fitted-diagram')) {
    if (!box.clientWidth) continue;
    const native = box.querySelector('.native-diagram');
    const smallest = native.querySelector('.flow-tag, .flow-approval, .flow-fails-if') ? 10 : native.querySelector('.step-cue, .seq-no') ? 11 : 12;
    const fit = pictureFit(Number(native.firstElementChild.dataset.natural), box.clientWidth - 2, smallest);
    native.hidden = fit.reflow;
    box.querySelector('.reflow-diagram').hidden = !fit.reflow;
    native.style.zoom = fit.scale;
  }
  drawGraphs();
}

// What makes a step lead somewhere: the whole step is one hit area (a button that opens its
// changes on this page, or a link), with a visible cue to code or a goal. Links
// inside the step (its finding) stay on top of it.
function stepHit(s, n, name) {
  const go = stepAction(s);
  if (!go) return null;
  // Plain's pictures stay a mental model: no stage leads into the code, and none back to the goal
  // being read. A stage of another goal still leads there, and a problem's flag to the problem.
  // (On a problem's page the goal it belongs to is not the page being read: that link stays.)
  if (isPlain() && (go.kind !== 'intent' || (current()?.kind !== 'finding' && go.x.id === current()?.intent))) return null;
  if (go.kind === 'code') {
    const label = esc(`${name}: show the code (${plural(go.keys.length, 'change')})`);
    return { cue: 'Code ›', hit: `<button type="button" class="step-hit" data-act="step" data-step="${n}" data-changes="${esc(go.keys.join(' '))}" data-row="${esc(go.row)}" aria-label="${label}" data-fk="step-${n}-${esc(go.keys[0])}"></button>` };
  }
  if (go.kind === 'intent') {
    const label = esc(`${name}: open ${goalLabel(go.x)}`);
    return { cue: go.x.number ? `Goal ${go.x.number} ›` : 'Open ›', hit: `<a class="step-hit" href="${go.href}" aria-label="${label}"></a>` };
  }
  return { cue: 'Code ›', hit: `<a class="step-hit" href="${go.href}" aria-label="${esc(`${name}: show the code`)}"></a>` };
}

function flowFlag(f) {
  if (!f || (isPlain() && current()?.finding === f.id)) return '';
  const label = SEVERITY_LABEL[f.severity];
  return `<a class="flow-flag" href="${findingHref(f)}" title="${esc(findingLabel(f))}">${findingSeverity(f, disputed(f) ? label : `${label} problem ›`)}</a>`;
}

// One stage of a process: what it is, what is different there, and the way to its code.
function stageHtml(s, n, tag = 'li') {
  const e = s.element && elementById(s.element);
  const go = stepHit(s, n, s.label);
  // A step that leads somewhere is one target; its element is then not a second link.
  const link = !go && e && zoomHref(e);
  const f = s.finding && !review.dismissed[s.finding] ? findingById(s.finding) : null;
  const label = link ? `<a class="flow-label" href="${link}" title="Open ${esc(e.name)} on the map">${authored(s.label)}</a>` : `<span class="flow-label">${authored(s.label, 'Step')}</span>`;
  const flag = flowFlag(f);
  const marks = s.change ? `<span class="flow-tag">${s.change}</span>` : '';
  const approval = s.approval ? '<span class="flow-approval" title="A person must approve this stage before it runs">needs approval</span>' : '';
  return `<${tag} class="flow-step${s.change ? ` ch-${s.change}` : ''}${go ? ' has-go' : ''}">
      ${marks}
      ${label}${approval}
      ${s.note ? `<span class="flow-note">${authoredProse(s.note)}</span>` : ''}
      ${flag || go ? `<span class="flow-foot">${flag}${go ? `<span class="step-cue" aria-hidden="true">${go.cue}</span>` : ''}</span>` : ''}
      ${go ? go.hit : ''}
    </${tag}>`;
}

// What happens when a stage fails: a small branch hanging under it.
function failsHtml(s, n) {
  const x = s.fails;
  if (!x) return '';
  const go = stepHit(x, `${n}×`, x.label);
  const f = x.finding && !review.dismissed[x.finding] ? findingById(x.finding) : null;
  const flag = flowFlag(f);
  return `<div class="flow-fails${go ? ' has-go' : ''}${f ? ' flagged' : ''}">
      <span class="flow-fails-if">if it fails</span>
      <span class="flow-label">${authored(x.label)}</span>
      ${x.note ? `<span class="flow-note">${authoredProse(x.note)}</span>` : ''}
      ${flag || go ? `<span class="flow-foot">${flag}${go ? `<span class="step-cue" aria-hidden="true">${go.cue}</span>` : ''}</span>` : ''}
      ${go ? go.hit : ''}
    </div>`;
}

// A process as a row of stages. A stage the change touches says what is different there;
// the others stay quiet, so the eye lands on the change.
function flowHtml(d) {
  if (d.lanes) return lanesHtml(d);
  return `<ol class="flow">${d.steps.map((s, i) => stageHtml(s, i + 1)).join('')}</ol>`;
}

// The process before and now as two rows, each read left to right from its first stage. Both
// rows share one column width (so a stage reads the same size in both), and each packs to the
// left: no empty cells stand in for stages the other row has. Before marks only what the change
// removed; Now marks what is new, changed or moved. An arrow joins each stage to the next, and
// none trails after the last.
const LANE_COL = 8, LANE_GAP = 1.1;
function lanesHtml(d) {
  const { before, now } = d.lanes;
  const n = Math.max(before.length, now.length, 1);
  const cols = `grid-template-columns: repeat(${n}, minmax(${LANE_COL}rem, 1fr))`;
  const lane = (key, name, stages) => `<div class="lane lane-${key}" role="group" aria-label="${name}">
      <span class="lane-name">${name}</span>
      <div class="lane-row" style="${cols}" role="list">${stages.map((s, i) => {
        const shown = key === 'before' && s.change !== 'removed' ? { ...s, change: null } : s;
        return `<div class="lane-cell" role="listitem">${stageHtml(shown, i + 1, 'div')}${failsHtml(s, i + 1)}</div>`;
      }).join('')}</div>
    </div>`;
  // Its natural width: the narrowest it reads at, so a figure wider than that shares out the rest.
  const width = Math.ceil(16 * (n * LANE_COL + (n - 1) * LANE_GAP) + 4);
  return `<div class="lanes-scroll" data-natural="${width}" style="min-width:${width}px"><div class="lanes">${lane('before', 'Before', before)}${lane('now', 'Now', now)}</div></div>`;
}

// Before and after, from the statuses the map already carries: Before leaves out what
// the change adds, After leaves out what it removes (structureSides, which the approval and delta
// hashes bind too). Plain draws one picture instead: Now with what is new, removed or changed
// marked on its boxes and arrows, only the boxes an arrow reaches, so the goal's picture stays a
// compact mental model and its cases stay on the first screen. With no arrow it draws nothing.
function structureHtml(d) {
  const { before, after, plain, structural } = structureSides(d, data.elements, data.relations);
  if (isPlain()) return plain.edges.length ? graphHtml({ mode: 'after', across: true, ...plain }) : '';
  // A graph too wide to read turns into a list where it is drawn (graphList).
  if (!structural) return graphHtml({ mode: 'after', ...after });
  return `<div class="compare">${graphHtml({ mode: 'before', ...before }, 'Before')}<span class="compare-arrow" aria-hidden="true">→</span>${graphHtml({ mode: 'after', ...after }, 'Now')}</div>`;
}

function zoomHref(e) {
  if (e.type === 'system' || e.type === 'container') return href('map', e.id);
  return e.type === 'component' && e.changes.length ? href('map', e.id) : null;
}

// A box on an Architecture level: what it is, whether and how much it changed, which goals
// reach into it and whether a problem sits inside. The whole box is one link that zooms in.
function levelNodeHtml(e, node, position, spec) {
  const style = position ? ` style="left:${position.x}px;top:${position.y}px;width:${position.w}px;height:${position.h}px"` : '';
  const zoom = zoomHref(e) || (node.inside && ['container', 'component'].includes(e.type) ? href('map', e.id) : null);
  const link = zoom ? archHref(e.id) : null;
  const reach = archState.reach;
  const part = ['system', 'container', 'component'].includes(e.type);
  const dim = reach && part && !reach.elements.has(e.id) ? ' off-goal' : '';
  // Inside a boundary every box is the same kind (its frame says which): a box names only what
  // differs, a container's technology (Code); outside it, what kind of thing it is.
  const kindText = node.inside ? (e.type === 'container' && !isPlain() ? e.technology ?? '' : '')
    : isPlain() ? PLAIN_KIND[e.type] : TYPE_LABEL[e.type];
  const kind = kindText ? `<span class="lv-kind" title="${esc(kindText)}">${esc(kindText)}</span>` : '';
  // One clipped line in a box has no room for a note: the description shows as written here, and
  // What changed here, where it wraps, carries the technical mark.
  const desc = e.description ? `<span class="lv-desc">${authored(e.description)}</span>` : '';
  const plain = isPlain();
  const cue = link ? '<span class="lv-zoom" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" focusable="false"><circle cx="7" cy="7" r="4.5"></circle><path d="M10.4 10.4 14 14M5 7h4M7 5v4"></path></svg></span>' : '';
  // A box that is not a link (a person, an outside system) still takes keyboard focus on the
  // picture, so its arrows can be lit; its name says what it does and what it is connected to.
  const wrap = (inner, label) => link
    ? `<a class="node-link lv-link" href="${link}" data-act="arch" data-arch="zoom" data-fk="level-node-${esc(e.id)}" aria-label="${esc(label)}">${inner}${cue}</a>`
    : `<span class="node-link lv-link" title="${esc(`${e.name}: ${e.description}`)}"${position ? ` tabindex="0" role="group" data-fk="level-node-${esc(e.id)}" aria-label="${esc(levelNodeLinks(e, spec))}"` : ''}>${inner}</span>`;
  if (!node.inside) {
    // Plain gives what it does a second line where the box was made tall enough for it (aroundHeight).
    const two = plain && (!position || position.h >= aroundHeight(e.id, position.w)) ? ' desc-2' : '';
    return `<div class="node lv outside t-${e.type}${dim}${two}"${style} data-element="${esc(e.id)}">${wrap(`${kind}<span class="lv-name">${authored(e.name, 'Part of the system')}</span>${desc}`, `${e.name}: ${archKind(e)}. Open it`)}</div>`;
  }
  const problems = liveFindings(e);
  const changed = e.status !== 'unchanged';
  // The meter says a part changed: only New and Removed get a chip in front of it. Plain says
  // it in a word instead (New, Removed, Not changed): file and line counts wait in Code. "Changed"
  // is said only beside a part that did not change; where every part changed, the word on every
  // box would tell nothing (the box's label still says it).
  const chip = e.status === 'changed' ? '' : chipHtml(e.status);
  const short = position?.w < 240;
  const meter = !changed ? '<span class="lv-same">Not changed</span>'
    : plain ? (chip ? meterNote(chip) : levelAllChanged(spec) ? '' : '<span class="lv-same lv-changed">Changed</span>')
    : e.files.length ? meterHtml(e.additions, e.deletions, spec.largest, { files: e.files.length, lead: chip, short })
    : meterNote(chip || '<span class="lv-same">Changed, no files</span>');

  const goals = (e.intents ?? []).map(intentById).filter((x) => x?.number).map((x) => x.number);
  const label = [`${e.name}: ${archKind(e)}`, changed ? chipWords(e.status) : 'not changed',
    e.files.length && !plain ? `${plural(e.files.length, 'file')}, ${linesWords(e.additions, e.deletions)}` : '',
    problems.length ? plural(problems.length, 'problem') : '', goals.length ? `goals ${goals.join(', ')}` : '', link ? 'Zoom in' : ''].filter(Boolean).join('. ');
  // Four short rows: its problems, kind and goals; its name; what it does, on the full width;
  // how much changed (Plain: whether it changed). The problems pill leads the top row in every box, so it is found in the
  // same place everywhere and never squeezes the description or the numbers.
  const flag = archFlagHtml(problems);
  const room = position ? position.w - (short ? 24 : 28) : Infinity;
  const flagW = flag ? plural(problems.length, 'problem').length * 6.9 + 17 + 8 : 0;
  // The goal badges sit at the right end and give way to the kind ("+N"), never cut it; beside a
  // problems pill the kind leaves unless it fits whole (the box's label and the inspector keep it).
  const kindW = kindText ? kindText.length * 6.7 + 10 : 0;
  const goalW = archAllGoals(goals.length) ? 70 : [0, 19][goals.length] ?? 47;
  const showKind = kindText && (!flag || room - flagW - goalW >= kindW);
  const badgeRoom = room - flagW - (showKind ? kindW : 0);
  // A placed box keeps its top row even when empty, so names line up across a row of boxes; a
  // box in the phone's single column leaves an empty row out instead of a blank band above its name.
  const top = `${flag}${showKind ? kind : ''}${archBadgesHtml(e.intents, badgeRoom)}`;
  const inner = `${top || position ? `<span class="lv-top">${top}</span>` : ''}<span class="lv-name">${authored(e.name, 'Part of the system')}</span>${desc}${meter}`;
  // Plain: what it does takes two lines, where the box has the room (its last row is empty, or
  // the level's boxes were made taller for it: levelPlainHeight).
  const two = plain && (!position || !meter || position.h >= LEVEL_PLAIN_H) ? ' desc-2' : '';
  return `<div class="node lv inside t-${e.type} st-${statusClass(e.status)}${dim}${two}${position ? (position.w < 240 ? ' is-narrow' : '') : ' is-loose'}"${style} data-element="${esc(e.id)}">${wrap(inner, label)}</div>`;
}

// "Coding agent, person. Runs patchtour CLI. Skill and docs: it follows them."
// `state`: what a Before / Now picture says of the box ("new", "removed"), if anything.
function levelNodeLinks(e, spec, description = e.description, state = '') {
  const name = (id) => elementById(id)?.name ?? id;
  const lines = (spec.edges ?? []).filter((r) => !r.hidden && (r.from === e.id || r.to === e.id))
    .map((r) => r.from === e.id ? `${r.label || 'uses'} ${name(r.to)}` : `${name(r.from)} ${r.label || 'uses'} it`);
  const say = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  return [`${e.name}, ${archKind(e).toLowerCase()}${state ? `, ${state}` : ''}`, description, ...lines.map(say)].filter(Boolean).join('. ');
}

function nodeHtml(e, node, mode, position, spec = {}) {
  if (mode === 'level') return levelNodeHtml(e, node, position, spec);
  const style = position ? ` style="left:${position.x}px;top:${position.y}px;width:${position.w}px;height:${position.h}px"` : '';
  const link = zoomHref(e);
  const title = esc(`${e.name}: ${e.description}`);
  // C4 notation: the name, then what kind of thing it is in brackets, then what it does.
  const kind = `<span class="node-kind">[${TYPE_LABEL[e.type]}${e.technology ? `: ${esc(e.technology)}` : ''}]</span>`;
  // Before/after pictures carry no marks: only what exists, and what is new or gone.
  const status = mode === 'before' ? (e.status === 'removed' ? 'removed' : 'unchanged') : statusClass(e.status);
  // On the picture every box takes keyboard focus, as on a level, so its arrows can be lit; its
  // name says what it is, whether it is new or gone, and what it is connected to.
  const body = (description, withKind) => {
    const inner = `<span class="node-name">${authored(e.name, 'Part of the system')}</span>${withKind && !isPlain() ? kind : ''}${position && description ? `<span class="node-desc">${authored(description)}</span>` : ''}`;
    const about = position ? levelNodeLinks(e, spec, description, status === 'unchanged' ? '' : STATUS_LABEL[status]) : '';
    if (link) return `<a class="node-link" href="${link}" title="${title}" data-fk="${mode}-node-${esc(e.id)}"${about ? ` aria-label="${esc(`${about}. Open it on the map`)}"` : ''}>${inner}</a>`;
    return `<span class="node-link" title="${title}"${about ? ` tabindex="0" role="group" data-fk="${mode}-node-${esc(e.id)}" aria-label="${esc(about)}"` : ''}>${inner}</span>`;
  };
  const tag = status === 'unchanged' ? '' : `<span class="node-status">${STATUS_LABEL[status]}</span>`;
  return `<div class="node plain st-${status}${e.type === 'component' ? '' : ' outside'}"${style} data-element="${esc(e.id)}">${body(mode === 'before' ? e.before || e.description : e.description, false)}${tag}</div>`;
}

// A level's boxes: a part is 106px tall; people and outside systems need a name and one line
// (LEVEL_AROUND_H), or a name in two lines (LEVEL_AROUND_WRAP_H, 8px above and below; the name
// never takes a third, arch.css). Rows sit close; labels on the arrows get the room they need up
// to the cap.
// In Plain what a box does may take a second line: a person or outside system whose line is too
// long is LEVEL_DESC_LINE taller, and a level whose parts need their last row (New, Removed, Not
// changed) draws them LEVEL_PLAIN_H tall; where every part just changed, that row is free.
const LEVEL_AROUND_H = 72, LEVEL_AROUND_WRAP_H = 90, LEVEL_DESC_LINE = 17, LEVEL_PLAIN_H = 122;
// Every part of the level changed (a box drawn without its level cannot know, and says its state).
const levelAllChanged = (spec) => { const parts = (spec?.nodes ?? []).filter((n) => n.inside); return parts.length > 0 && parts.every((n) => elementById(n.id)?.status !== 'unchanged'); };
const levelPlainHeight = (spec) => isPlain() && (spec?.nodes ?? []).some((n) => n.inside && elementById(n.id)?.status !== 'changed') ? LEVEL_PLAIN_H : null;
let measureContext = null;
function textWidth(text, font) {
  measureContext ??= document.createElement('canvas').getContext('2d');
  if (!measureContext) return String(text).length * 7.6;
  measureContext.font = font;
  return measureContext.measureText(String(text)).width;
}
// An outside box `w` px wide: does its name (600 14px, 14px padding each side, 12px when narrow)
// need a second line?
function aroundHeight(id, w) {
  const e = elementById(id);
  if (!e) return LEVEL_AROUND_H;
  const family = getComputedStyle(document.documentElement).getPropertyValue('--body').trim() || 'sans-serif';
  const room = w - 2 - (w < 240 ? 24 : 28);
  const bare = (text) => String(text ?? '').replace(/[`*]/g, '');
  const second = isPlain() && textWidth(bare(e.description), `12.5px ${family}`) > room ? LEVEL_DESC_LINE : 0;
  return (textWidth(bare(e.name), `600 14px ${family}`) > room ? LEVEL_AROUND_WRAP_H : LEVEL_AROUND_H) + second;
}
// The boundary's name as drawn on a level (arch.css: 600 12.5px, letter-spacing .02em), measured
// with the real font; without a canvas (node tests) an estimate of 7.1px a character.
function boundaryWidth(text) {
  const s = String(text);
  if (typeof document === 'undefined' || !document.createElement) return s.length * 7.1;
  const family = getComputedStyle(document.documentElement).getPropertyValue('--body').trim() || 'sans-serif';
  return textWidth(s, `600 12.5px ${family}`) + s.length * 0.25;
}
// A box of a before/after picture: its name takes a second line when it does not fit beside its
// New/Changed/Removed tag (app.css: 650 15px, 11px padding, the tag 3.6rem); the row grows by
// that line, so what the box does still shows in full below it.
const PAIR_NAME_LINE = 19;
function pairHeight(id, w, mode) {
  const e = elementById(id), base = GRAPH_SIZE[mode]?.nodeH ?? 72;
  if (!e || typeof document === 'undefined' || !document.createElement) return base;
  const status = mode === 'before' ? (e.status === 'removed' ? 'removed' : 'unchanged') : statusClass(e.status);
  const family = getComputedStyle(document.documentElement).getPropertyValue('--body').trim() || 'sans-serif';
  const room = w - 24 - (status === 'unchanged' ? 0 : 58);
  return textWidth(String(e.name ?? '').replace(/[`*]/g, ''), `650 15px ${family}`) > room ? base + PAIR_NAME_LINE : base;
}
const GRAPH_SIZE = {
  // Arrow labels on a level are 12.5px (arch.css), a little wider than elsewhere.
  level: { nodeW: 252, nodeH: 106, maxGapRank: 68, gapRank: 50, gapNode: 28, pad: 14, measure: (s) => s.length * 6.9 },
  before: { nodeW: 172, nodeH: 72 },
  after: { nodeW: 180, nodeH: 72 },
};

function drawGraph(el, scale) {
  const spec = graphs[Number(el.dataset.graph)];
  const L = spec.layout;
  const mode = spec.mode;
  const markers = ['added', 'removed', 'unchanged'].map((s) => `<marker id="arrow-${el.dataset.graph}-${s}" class="m-${s}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"></path></marker>`).join('');
  // (Reading only these fields: an edge's hover spots are worked out when first read.)
  const shown = L.edges.map(({ edge, d, label }, i) => ({ edge, d, label, i })).filter(({ edge }) => !edge.hidden);
  const group = ({ edge, label, i }) => `class="map-edge${label ? ' labelled' : ''}" data-from="${esc(edge.from)}" data-to="${esc(edge.to)}" data-edge="${i}"`;
  const paths = shown.map((item) => {
    const { edge, d } = item;
    // Before shows what existed: its arrows are neutral unless the change removes them.
    const status = mode === 'before' && edge.status !== 'removed' ? 'unchanged' : edge.status;
    return `<g ${group(item)}>
      <path class="edge e-${status}" d="${d}" marker-end="url(#arrow-${el.dataset.graph}-${status})"><title>${esc(`${elementById(edge.from).name} → ${elementById(edge.to).name}: ${edge.label || 'uses'}`)}</title></path>
    </g>`;
  }).join('');
  // The labels are drawn after every arrow, each on a pill of the canvas colour (sized to the
  // drawn text: settleLabels), so no line runs through a word. A label the layout could not
  // place stays out of the picture: a hover shows it at one of its safe spots (worked out on
  // that first hover: edgeSpots), or in the hovered box's caption, never at the raw midpoint.
  const labels = shown.filter(({ edge }) => edge.label).map((item) => {
    const { edge, label } = item, spare = label ? '' : ' is-spare';
    return `<g ${group(item)}><rect class="edge-pill${spare}" rx="4"></rect><text class="edge-label${spare}"${label ? ` x="${label.x}" y="${label.y + 4}"` : ''} text-anchor="middle">${esc(edge.label)}</text></g>`;
  }).join('');
  const byId = new Map(spec.nodes.map((n) => [n.id, n]));
  // The C4 boundary: a dashed frame around what is inside the box you zoomed into. The layout
  // placed it and its name, and kept every arrow label off that name.
  const F = spec.frame && L.frame;
  // A name too long for the frame is cut there; the whole name is its tooltip.
  const cut = F && F.text.value != null && F.text.value !== spec.frame;
  const frame = F ? `<rect class="boundary" x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}" rx="8"></rect><text class="boundary-label" x="${F.text.x}" y="${F.text.y}" text-anchor="${F.text.anchor}">${esc(cut ? F.text.value : spec.frame)}${cut ? `<title>${esc(spec.frame)}</title>` : ''}</text>` : '';
  el.innerHTML = L.nodes.length ? `<div class="graph-size" style="width:${L.w * scale}px;height:${L.h * scale}px"><div class="graph-stage" style="width:${L.w}px;height:${L.h}px;transform:scale(${scale})">
    <svg width="${L.w}" height="${L.h}" viewBox="0 0 ${L.w} ${L.h}" aria-hidden="true"><defs>${markers}</defs>${frame}${paths}${labels}</svg>
    ${L.nodes.map((n) => nodeHtml(elementById(n.id), byId.get(n.id), mode, n, spec)).join('')}</div></div>` : '';
  if (F) fitBoundary(el.querySelector('.boundary-label'), F, spec.frame);
  settleLabels(el, L, F);
  // Boxes without any arrow would float in the layout; they get a quiet row of their own.
  const loose = spec.nodes.filter((n) => !spec.placed.has(n.id));
  el.nextElementSibling.innerHTML = loose.length ? `${L.nodes.length ? '<span class="loose-label">Not connected</span>' : ''}${loose.map((n) => nodeHtml(elementById(n.id), n, mode, null, spec)).join('')}` : '';
}

// The pill behind an arrow label, as wide as the text as drawn.
function edgePill(text) {
  const pill = text.previousElementSibling;
  if (!pill?.classList.contains('edge-pill') || !text.getBBox) return;
  const b = text.getBBox();
  for (const [key, value] of [['x', b.x - 5], ['y', b.y - 1], ['width', b.width + 10], ['height', b.height + 2]]) pill.setAttribute(key, value.toFixed(1));
}

// The drawn picture's last touches, measured on the real text. The layout keeps every label off
// the boxes, the other arrows and the boundary's name, but not off the boundary's line, and not
// far from its name. So: a label lying on the boundary's line moves to the nearer clear side of
// it, along its own arrow, where that place is free; the boundary's name moves along its band
// when a label stands right beside it and a clear place exists; then every label gets its pill.
const LABEL_H = 16, LABEL_CLEAR = 56;
const edgeSamples = new WeakMap();
function settleLabels(el, L, F) {
  const svg = el.querySelector('svg');
  const texts = [...(svg?.querySelectorAll('.map-edge.labelled .edge-label') ?? [])];
  if (!texts.length || !texts[0].getBBox || !texts[0].getComputedTextLength) return;
  const name = F ? svg.querySelector('.boundary-label') : null;
  if (name) {
    const items = texts.map((text) => {
      const i = Number(text.parentNode.dataset.edge), at = L.edges[i].label;
      return { text, i, x: at.x, y: at.y, w: text.getComputedTextLength() + 8 };
    });
    const box = (c, grow = 0) => ({ x: c.x - c.w / 2 - grow, y: c.y - LABEL_H / 2 - grow, w: c.w + 2 * grow, h: LABEL_H + 2 * grow });
    const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    // An arrow as drawn, as points 4px apart (sampled once for a layout, and only when asked).
    const samplesOf = (i) => {
      let list = edgeSamples.get(L.edges[i]);
      if (list) return list;
      list = [];
      const path = svg.querySelector(`.map-edge[data-edge="${i}"] .edge`), length = path?.getTotalLength?.() ?? 0;
      for (let at = 0; at <= length; at += 4) { const p = path.getPointAtLength(at); list.push({ x: p.x, y: p.y }); }
      edgeSamples.set(L.edges[i], list);
      return list;
    };
    const inside = (list, r) => list.some((p) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
    const drawn = L.edges.map((entry, i) => i).filter((i) => !L.edges[i].edge.hidden);
    const nameBox = () => { const b = name.getBBox(); return { x: b.x - 4, y: b.y - 2, w: b.width + 8, h: b.height + 4 }; };

    // The boundary's name: away from a label standing right beside it on its band.
    const gapTo = (r) => Math.min(Infinity, ...items.filter((o) => { const b = box(o, 3); return b.y < r.y + r.h && b.y + b.h > r.y; })
      .map((o) => Math.max(0, r.x - (o.x + o.w / 2), o.x - o.w / 2 - (r.x + r.w))));
    const now = nameBox();
    if (gapTo(now) < LABEL_CLEAR) {
      const tw = now.w - 8, lefts = [F.x + F.w - 10 - tw];
      for (let left = F.x + 50; left < F.x + F.w - 50 - tw; left += 24) lefts.push(left);
      const left = lefts.find((x) => { const r = { ...now, x: x - 4 }; return gapTo(r) >= LABEL_CLEAR && !drawn.some((i) => inside(samplesOf(i), r)); });
      if (left != null) { name.setAttribute('x', left.toFixed(1)); name.setAttribute('text-anchor', 'start'); }
    }

    // A label on the boundary's line: to the nearer side of the line that is free.
    const lines = [['y', F.y, F.x, F.x + F.w], ['y', F.y + F.h, F.x, F.x + F.w], ['x', F.x, F.y, F.y + F.h], ['x', F.x + F.w, F.y, F.y + F.h]];
    const onLine = (c) => lines.find(([axis, at, lo, hi]) => {
      const r = box(c, 2);
      return axis === 'y' ? r.y < at && r.y + r.h > at && r.x < hi && r.x + r.w > lo : r.x < at && r.x + r.w > at && r.y < hi && r.y + r.h > lo;
    });
    const reserved = nameBox();
    const free = (c, item) => {
      const r = box(c);
      return r.x >= 0 && r.y >= 0 && r.x + r.w <= L.w && r.y + r.h <= L.h && !onLine(c)
        && !L.nodes.some((n) => overlaps(r, n)) && !overlaps(box(c, 2), reserved)
        && items.every((o) => o === item || !overlaps(box(c, 3), box(o)))
        && inside(samplesOf(item.i), box(c, 6))
        && drawn.every((i) => i === item.i || !inside(samplesOf(i), box(c, 2)));
    };
    for (const item of items) {
      const line = onLine(item);
      if (!line) continue;
      const [axis, at] = line, other = axis === 'y' ? 'x' : 'y', half = (axis === 'y' ? LABEL_H : item.w) / 2 + 3;
      const own = samplesOf(item.i).filter((p) => Math.hypot(p.x - item.x, p.y - item.y) < 80);
      const nearest = (list, score) => list.reduce((best, p) => (!best || score(p) < score(best) ? p : best), null);
      const from = nearest(own, (p) => Math.hypot(p.x - item.x, p.y - item.y));
      const tries = [at - half, at + half].sort((a, b) => Math.abs(a - item[axis]) - Math.abs(b - item[axis])).flatMap((value) => {
        // Along its own arrow (keeping its place beside or on it), else straight across.
        const on = from && nearest(own, (p) => Math.abs(p[axis] - value));
        const straight = { ...item, [axis]: value };
        return on ? [{ ...straight, [other]: item[other] + on[other] - from[other] }, straight] : [straight];
      });
      const place = tries.find((c) => free(c, item));
      if (!place) continue;
      item.x = place.x; item.y = place.y;
      item.text.setAttribute('x', place.x.toFixed(1)); item.text.setAttribute('y', (place.y + 4).toFixed(1));
    }
  }
  texts.forEach(edgePill);
}

// The boundary's name as rendered stays inside its frame: should the font measure wider than the
// layout's (a font still loading, a fallback), it is cut again with the drawn text's real length.
function fitBoundary(label, F, full) {
  if (!label?.getComputedTextLength) return;
  const room = (F.text.anchor === 'end' ? F.text.x - F.x : F.x + F.w - F.text.x) - 10;
  const node = label.firstChild;
  if (!node || label.getComputedTextLength() <= room) return;
  const value = fitText(String(full), room, (s) => { node.nodeValue = s; return label.getComputedTextLength(); });
  node.nodeValue = value;
  if (!label.querySelector('title')) label.insertAdjacentHTML('beforeend', `<title>${esc(full)}</title>`);
}

// A level on a phone: its parts as a column of boxes, what surrounds it in one line, and the
// connections behind a disclosure.
function levelList(el, spec) {
  const size = (n) => { const e = elementById(n.id); return e.status === 'unchanged' ? -1 : e.additions + e.deletions; };
  const inside = spec.nodes.filter((n) => n.inside).sort((a, b) => size(b) - size(a)), around = spec.nodes.filter((n) => !n.inside);
  const edges = spec.edges.filter((r) => !r.hidden);
  const name = (id) => { const e = elementById(id), link = zoomHref(e); return link ? `<a href="${archHref(e.id)}">${esc(e.name)}</a>` : esc(e.name); };
  const links = edges.map((r) => `<li>${esc(elementById(r.from).name)} → ${esc(elementById(r.to).name)}${r.label ? `: ${wordText(r.label)}` : ''}${r.status !== 'unchanged' ? ` ${chipHtml(r.status)}` : ''}</li>`).join('');
  el.innerHTML = `<ul class="level-list" role="list">${inside.map((n) => `<li>${levelNodeHtml(elementById(n.id), n, null, spec)}</li>`).join('')}</ul>
    ${around.length ? `<p class="level-around"><span>Around it</span> ${around.map((n) => name(n.id)).join(', ')}</p>` : ''}
    ${links ? detailsHtml(`level-links-${el.dataset.graph}`, `How they connect · ${plural(edges.length, 'arrow')}`, `<ul class="graph-list">${links}</ul>`, 'level-links', { kind: 'level-links' }) : ''}`;
  el.nextElementSibling.innerHTML = '';
}

// A before/after picture too narrow to draw, as lists that say what the drawn boxes say: Before
// marks only what the change removes, Now what is new, changed or removed (nodeHtml, drawGraph),
// and neither carries problem flags, which the drawn boxes do not either.
function graphList(el, spec) {
  if (spec.mode === 'level') return levelList(el, spec);
  const before = spec.mode === 'before';
  const edgeStatus = (r) => before && r.status !== 'removed' ? 'unchanged' : r.status;
  const edges = spec.edges.map((r) => `<li>${esc(elementById(r.from).name)} → ${esc(elementById(r.to).name)}${r.label ? `: ${esc(r.label)}` : ''}${edgeStatus(r) !== 'unchanged' ? ` (${STATUS_LABEL[edgeStatus(r)]})` : ''}</li>`).join('');
  const nodes = spec.nodes.map(({ id }) => {
    const e = elementById(id), link = zoomHref(e);
    const status = before ? (e.status === 'removed' ? 'removed' : 'unchanged') : statusClass(e.status);
    return `<li>${link ? `<a href="${link}">${esc(e.name)}</a>` : esc(e.name)}${status !== 'unchanged' ? ` · ${STATUS_LABEL[status]}` : ''}</li>`;
  }).join('');
  el.innerHTML = `<ul class="graph-list">${nodes}</ul>${edges ? `<ul class="graph-list">${edges}</ul>` : ''}${largeButton({ graph: spec })}`;
  el.nextElementSibling.innerHTML = '';
}

function drawGraphs(root = app, large = false) {
  watchGraphs(root);
  graphs.forEach((spec, i) => {
    if (spec.layout) return;
    const connected = new Set(spec.edges.flatMap((e) => [e.from, e.to]));
    // On the map the subject stays together between its surroundings: who uses it goes
    // above, what it uses goes below. Its unconnected boxes stay inside the boundary.
    const banded = spec.mode === 'level';
    const inside = new Set(spec.nodes.filter((n) => n.inside).map((n) => n.id));
    const used = new Set(spec.edges.filter((e) => inside.has(e.from)).map((e) => e.to));
    const band = banded ? (id) => (inside.has(id) ? null : used.has(id) ? 'bottom' : 'top') : undefined;
    const nodes = spec.nodes.filter((n) => connected.has(n.id) || (banded && n.inside));
    spec.placed = new Set(nodes.map((n) => n.id));
    const frame = spec.frame ? { frame: { inside: (id) => inside.has(id), text: spec.frame, measure: boundaryWidth } } : {};
    const tall = banded ? levelPlainHeight(spec) : null;
    const opts = { dir: 'down', band, ...GRAPH_SIZE[spec.mode], heightOf: banded ? (id, w) => inside.has(id) ? tall : aroundHeight(id, w) : (id, w) => pairHeight(id, w, spec.mode), ...frame };
    const el = banded && !large ? root.querySelector(`.graph[data-graph="${i}"]`) : null;
    const room = el?.clientWidth ?? 0;
    if (room >= LEVEL_MIN_ROOM) {
      // The Architecture picture: of the layouts tried, the one that reads largest here.
      const choice = levelLayout(nodes, spec.edges, opts, inside, archPictureRoom(el) ?? { w: room, h: Infinity });
      spec.layout = choice.layout;
      spec.fit = choice.scale;
    } else if (spec.across) {
      // Plain's one structure picture reads left to right where that fits the width: half as
      // tall, so the goal's cases stay on the first screen. Else top to bottom, as in Code.
      // Across, every box is as tall as the tallest needs (a name in two lines), and the gaps
      // between them hold an arrow's label and no more.
      const room = large ? Infinity : root.querySelector(`.graph[data-graph="${i}"]`)?.clientWidth ?? 0;
      const nodeH = Math.max(opts.nodeH, ...nodes.map((n) => pairHeight(n.id, opts.nodeW, spec.mode)));
      const across = layoutMap(nodes, spec.edges, { ...opts, dir: 'right', nodeH, heightOf: undefined, maxGapRank: 130, pad: 8 });
      spec.layout = across.w <= room ? across : layoutMap(nodes, spec.edges, opts);
    } else spec.layout = room ? levelRows(nodes, spec.edges, opts, inside, room) : layoutMap(nodes, spec.edges, opts);
  });
  const specOf = (el) => graphs[Number(el.dataset.graph)];
  const place = (el, fit) => fit.reflow ? graphList(el, specOf(el)) : drawGraph(el, fit.scale);
  const done = new Set();
  // Stack before reducing text. Reflow an individual graph if it still cannot be read.
  for (const pair of root.querySelectorAll('.compare')) {
    if (!pair.clientWidth) continue;
    const els = [...pair.querySelectorAll('.graph')];
    const widths = els.map((el) => Math.max(specOf(el).layout.w, 200));
    const together = pictureFit(widths[0] + widths[1], pair.clientWidth - 64, 11);
    pair.classList.toggle('stacked', together.reflow || large);
    els.forEach((el, i) => {
      place(el, large ? { scale: 1 } : together.reflow ? pictureFit(widths[i], pair.clientWidth, 11) : together);
      done.add(el);
    });
  }
  for (const el of root.querySelectorAll('.graph')) {
    if (!done.has(el) && el.getClientRects().length) place(el, large ? { scale: 1 } : specOf(el).mode === 'level' ? levelFit(specOf(el), el) : pictureFit(specOf(el).layout.w, el.clientWidth, 11));
  }
}

// The layouts of a level last tried, by their nodes and edges: a re-render (a pane folded, a
// zoom step) only picks again.
let levelCache = { key: '', list: null };
function levelLayout(nodes, edges, opts, inside, box) {
  const key = levelCacheKey(nodes, edges, opts, inside);
  if (levelCache.key !== key) levelCache = { key, list: levelCandidates(nodes, edges, opts, inside) };
  const list = levelCache.list;
  const memo = archState.fitMemo?.place === archPlace() ? archState.fitMemo : null;
  const pick = archPickLayout(list, box, { previous: memo });
  archState.fitMemo = { place: archPlace(), w: box.w, h: box.h, scale: pick.scale };
  return { layout: list[pick.index], scale: pick.scale };
}

// A level on a narrow screen: split its widest row while that makes it fit the width better,
// then narrower boxes before smaller text.
function levelRows(nodes, edges, opts, inside, room) {
  const fit = (L) => Math.min(1, room / Math.max(1, L.w));
  let best = layoutMap(nodes, edges, opts), extra = [];
  for (let round = 0; round < 3 && best.w * LEVEL_MIN_SCALE > room; round++) {
    const rows = new Map();
    for (const n of best.nodes) if (inside.has(n.id)) rows.set(n.y, [...(rows.get(n.y) ?? []), n]);
    const widest = [...rows.values()].sort((a, b) => b.length - a.length)[0];
    if (!widest || widest.length < 3) break;
    widest.sort((a, b) => a.x - b.x);
    const half = Math.ceil(widest.length / 2), first = widest.slice(0, half);
    const more = widest.slice(half).map((n, k) => ({ from: first[k % first.length].id, to: n.id, label: '', status: 'unchanged', hidden: true }));
    const next = layoutMap(nodes, [...edges, ...extra, ...more], opts);
    if (fit(next) <= fit(best) + 0.02) break;
    best = next; extra = [...extra, ...more];
  }
  // Still too wide (usually a long row of surroundings): narrower boxes before smaller text.
  if (best.w * LEVEL_MIN_SCALE > room) {
    const narrow = layoutMap(nodes, [...edges, ...extra], { ...opts, nodeW: 212, gapNode: 20 });
    if (fit(narrow) > fit(best) + 0.02) best = narrow;
  }
  return best;
}

// A map level is the Architecture page's main picture: it fits the stage (archPictureScale:
// width and height, down to a readable floor) or the reader's zoom, and scrolls beyond that.
// Only a genuinely narrow screen gets the list.
const LEVEL_MIN_ROOM = 440, LEVEL_MIN_SCALE = 0.8;
function levelFit(spec, el) {
  const room = el.clientWidth, layout = spec.layout;
  if (room < LEVEL_MIN_ROOM) return pictureFit(layout.w, room, 11);
  if (spec.fit != null) {
    archState.fit = spec.fit;
    archState.scale = archState.zoom ?? spec.fit;
    return { scale: archState.scale, reflow: false };
  }
  const scale = archPictureScale(layout, el);
  return { scale: scale ?? Math.max(LEVEL_MIN_SCALE, Math.min(1, room / Math.max(1, layout.w))), reflow: false };
}

// Hovering a box (or focusing it from the keyboard, or touching it) lights its arrows and dims
// the rest. Each host of graphs (the page, the enlarged picture's dialog) listens once.
const graphHosts = new WeakSet();
function watchGraphs(host) {
  if (!host || graphHosts.has(host)) return;
  graphHosts.add(host);
  let touched = 0;
  // A box keeps its arrows lit while it has keyboard focus, not after a click moved focus there.
  const keyBox = () => {
    const a = document.activeElement;
    return a && host.contains(a) && a.matches(':focus-visible') ? a.closest('.node[data-element]') : null;
  };
  const point = (event) => {
    // A touch is followed by made-up mouse events; lifting the finger already cleared it.
    if (event.type.startsWith('mouse') && Date.now() - touched < 800) return;
    const leaving = event.type === 'mouseout' || event.type === 'focusout';
    const target = leaving ? event.relatedTarget : event.target;
    focusGraphs(target?.closest?.('.node[data-element]') || keyBox(), host);
  };
  for (const type of ['mouseover', 'mouseout', 'focusin', 'focusout']) host.addEventListener(type, point);
  host.addEventListener('touchstart', (event) => {
    touched = Date.now();
    focusGraphs(event.target.closest?.('.node[data-element]') ?? null, host);
  }, { passive: true });
  const lift = () => { touched = Date.now(); focusGraphs(null, host); };
  host.addEventListener('touchend', lift);
  host.addEventListener('touchcancel', lift);
}

// Change classes, not markup, on hover: keyboard focus and scroll stay put.
function focusGraphs(box, host = app) {
  host.querySelectorAll('.edge-dock').forEach((dock) => dock.remove());
  host.querySelectorAll('.graph').forEach((graph) => {
    const id = box && graph.contains(box) ? box.dataset.element : '';
    graph.classList.toggle('has-focus', Boolean(id));
    const near = new Set([id]);
    graph.querySelectorAll('.map-edge').forEach((edge) => {
      const lit = id && (edge.dataset.from === id || edge.dataset.to === id);
      if (lit) { near.add(edge.dataset.from); near.add(edge.dataset.to); }
      edge.classList.toggle('lit', Boolean(lit));
    });
    graph.querySelectorAll('.node').forEach((node) => node.classList.toggle('dim', Boolean(id) && !near.has(node.dataset.element)));
    edgeSpots(graph, id, near);
  });
}

// The lit arrows' unplaced labels: each at its first spot that no other lit label holds. The
// ones that find none are listed in a small dock (edgeDock).
function edgeSpots(graph, id, near = new Set()) {
  const taken = [], told = [];
  const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const box = (x, y, w, h) => ({ x: x - w / 2 - 3, y: y - h / 2 - 3, w: w + 6, h: h + 6 });
  // The boundary's name as drawn (settleLabels may have moved it) is taken too.
  const frameName = id ? graph.querySelector('.boundary-label') : null;
  if (frameName?.getBBox) { const b = frameName.getBBox(); taken.push({ x: b.x - 3, y: b.y - 3, w: b.width + 6, h: b.height + 6 }); }
  if (id) for (const text of graph.querySelectorAll('.map-edge.lit.labelled .edge-label')) {
    const b = text.getBBox();
    taken.push({ x: b.x - 3, y: b.y - 3, w: b.width + 6, h: b.height + 6 });
  }
  for (const text of graph.querySelectorAll('.map-edge .edge-label.is-spare')) {
    const g = text.parentNode, lit = id && g.classList.contains('lit');
    // The hovered box is its start or its end: only the arrows touching that box are lit.
    const edge = lit ? graphs[Number(graph.dataset.graph)]?.layout?.edges[Number(g.dataset.edge)] : null;
    const spots = edge ? (g.dataset.from === id ? edge.spotsFrom : edge.spotsTo) : [];
    const spot = lit && spots.find(({ x, y, w, h }) => taken.every((r) => !overlaps(box(x, y, w, h), r)));
    text.classList.toggle('is-shown', Boolean(spot));
    text.previousElementSibling?.classList.toggle('is-shown', Boolean(spot));
    if (lit && !spot) told.push({ from: g.dataset.from, to: g.dataset.to, label: text.textContent });
    if (!spot) continue;
    const { x, y, w, h } = spot;
    text.setAttribute('x', x); text.setAttribute('y', y + 4);
    edgePill(text);
    taken.push(box(x, y, w, h));
  }
  if (id && told.length) edgeDock(graph, id, told, near);
}

// The connections of the hovered box whose labels found no place on the picture, said in a small
// dock that covers no lit box, no lit label, not the boundary's name and not the open Key: at a
// fixed place of the canvas (bottom left above the key, the other corners, the top and bottom
// centre), else at the free place nearest an edge; only when nothing is free does it cover
// something, and then as little as it can of the dimmed boxes. Narrower on a narrow canvas.
const EDGE_DOCK_LINES = 5;
function edgeDock(graph, id, told, near) {
  const anchor = graph.closest('.arch-canvas') ?? graph.closest('.graph-box');
  if (!anchor) return;
  const name = (x) => esc(elementById(x)?.name ?? x);
  // "→ shows files with Code reader" for its own arrows, "← Web browser runs" for arrows into it.
  const line = (r) => r.from === id ? `<li><span class="edge-dock-dir">→</span><span>${esc(r.label)} <b>${name(r.to)}</b></span></li>`
    : `<li><span class="edge-dock-dir">←</span><span><b>${name(r.from)}</b> ${esc(r.label)}</span></li>`;
  const more = told.length - EDGE_DOCK_LINES;
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const clip = (a, b) => { const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y); return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) }; };
  // The visible part of the canvas: the stage (or the box around the graph) inside the window.
  const scroller = graph.closest('.arch-stage, .lightbox-body');
  let view = clip(rect(anchor), { x: 0, y: 0, w: innerWidth, h: innerHeight });
  if (scroller) view = clip(view, rect(scroller));
  const dock = document.createElement('div');
  dock.className = `edge-dock${view.w < 800 ? ' is-narrow' : ''}`;
  dock.setAttribute('aria-hidden', 'true');
  dock.innerHTML = `<p class="edge-dock-head">${name(id)}</p><ul>${told.slice(0, EDGE_DOCK_LINES).map(line).join('')}</ul>${more > 0 ? `<p class="edge-dock-more">and ${more} more</p>` : ''}`;
  anchor.append(dock);
  const d = rect(dock), gap = 12;
  const foot = anchor.querySelector(':scope > .arch-stage-foot');
  const footTop = foot?.getClientRects().length && getComputedStyle(foot).position === 'absolute' ? rect(foot).y : view.y + view.h;
  const left = view.x + gap, right = view.x + view.w - gap - d.w, centre = view.x + (view.w - d.w) / 2;
  const top = view.y + gap, bottom = Math.min(view.y + view.h, footTop) - gap / 2 - d.h;
  const places = [{ x: left, y: bottom }, { x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: centre, y: top }, { x: centre, y: bottom }];
  // What it must never cover, and what it should cover as little as possible.
  const must = [...graph.querySelectorAll('.node')].filter((n) => near.has(n.dataset.element)).map(rect);
  for (const t of graph.querySelectorAll('.map-edge.lit .edge-label, .boundary-label')) {
    if (getComputedStyle(t).visibility !== 'hidden') must.push(rect(t));
  }
  const key = anchor.querySelector('.arch-key.is-collapsed.is-open .arch-key-list');
  if (key?.getClientRects().length) must.push(rect(key));
  const rest = [...graph.querySelectorAll('.node')].filter((n) => !near.has(n.dataset.element)).map(rect);
  const area = (a, r) => Math.max(0, Math.min(a.x + a.w, r.x + r.w) - Math.max(a.x, r.x)) * Math.max(0, Math.min(a.y + a.h, r.y + r.h) - Math.max(a.y, r.y));
  const covers = (p, list) => list.reduce((s, o) => s + area({ ...p, w: d.w, h: d.h }, o), 0);
  // Fixed places first; then every place on a 16px grid, nearest an edge of the view first.
  const step = 16, scan = [];
  for (let y = top; y <= bottom; y += step) for (let x = left; x <= right; x += step) {
    scan.push({ x, y, edge: Math.min(x - left, right - x, y - top, bottom - y) });
  }
  const ranked = [...places.map((p, i) => ({ ...p, order: i })), ...scan.map((p) => ({ ...p, order: places.length + p.edge }))]
    .map((p) => ({ p, hit: covers(p, must), dim: covers(p, rest) }))
    .sort((a, b) => a.hit - b.hit || a.dim - b.dim || a.p.order - b.p.order);
  const best = ranked[0].p;
  const a = rect(anchor);
  dock.style.left = `${Math.round(best.x - a.x)}px`;
  dock.style.top = `${Math.round(best.y - a.y)}px`;
  dock.classList.add('is-placed');
}

// A sequence: who talks to whom, in order. Row heights follow the text, so a long step
// never runs into the next one.
function sequenceHtml(d) {
  const n = d.actors.length;
  const colW = n >= 5 ? 168 : n === 4 ? 200 : 236;
  const W = n * colW;
  // Every actor's box is as tall as the tallest name needs (14px, two lines at most), so a name in
  // two lines and one in one line sit in boxes of one height, each centred.
  const wraps = d.actors.some((a) => String(a.label ?? '').replace(/[`*]/g, '').length * 7.6 > colW - 36);
  const HEAD = wraps ? 54 : 44;
  const uid = ++sequenceCount;
  const x = (id) => (d.actors.findIndex((a) => a.id === id) + 0.5) * colW;
  const lines = (text, width, extra) => Math.max(1, Math.ceil((text.replace(/[`*]/g, '').length * 7 + 22 + extra) / width));
  let y = HEAD + 14;
  let html = '';
  let svg = '';
  d.steps.forEach((s, i) => {
    // A dismissed problem is no longer flagged on its step (as in sequenceList).
    const finding = s.finding && !review.dismissed[s.finding] && findingById(s.finding);
    const go = stepHit(s, i + 1, s.text.replace(/[`*]/g, ''));
    const alert = `${s.alert ? ' alert' : ''}${go ? ' has-go' : ''}`;
    const flag = finding ? ` <a class="seq-flag" href="${findingHref(finding)}" title="${esc(findingLabel(finding))}">${findingSeverity(finding)}</a>` : '';
    const cue = go ? ` <span class="step-cue" aria-hidden="true">${go.cue}</span>` : '';
    const label = `<span><span class="seq-no" aria-hidden="true">${i + 1}</span>${wordInline(s.text)}${flag}${cue}</span>${go ? go.hit : ''}`;
    const extra = (finding ? (disputed(finding) ? 100 : 80) : 0) + (go ? 48 : 0);
    if (s.at) {
      const width = Math.min(colW * 1.45, W - 8);
      const left = Math.max(4, Math.min(W - width - 4, x(s.at) - width / 2));
      const h = lines(s.text, width - 20, extra) * 18 + 12;
      html += `<div class="seq-note${alert}" style="left:${left}px;top:${y}px;width:${width}px;min-height:${h}px">${label}</div>`;
      y += h + 14;
    } else {
      const a = x(s.from), b = x(s.to);
      const left = Math.min(a, b) + 8, width = Math.abs(a - b) - 16;
      const h = lines(s.text, width, extra) * 18;
      const line = y + h + 5;
      html += `<div class="seq-label${alert}" style="left:${left}px;top:${y}px;width:${width}px;height:${h}px">${label}</div>`;
      svg += `<line class="seq-arrow${s.reply ? ' reply' : ''}${alert}" x1="${a}" y1="${line}" x2="${b + (b > a ? -2 : 2)}" y2="${line}" marker-end="url(#seq-${uid}${s.alert ? '-alert' : ''})"></line>`;
      y = line + 14;
    }
  });
  // The last step's own spacing ends the picture: no empty band below it.
  const H = y - 6;
  const actors = d.actors.map((a, i) => {
    const e = elementById(a.element);
    const link = zoomHref(e);
    const inner = wordText(a.label);
    const attrs = `class="seq-actor st-${statusClass(e.status)}" style="left:${i * colW + 10}px;width:${colW - 20}px;height:${HEAD - 8}px"`;
    return link ? `<a ${attrs} href="${link}" title="Open ${esc(e.name)} on the map">${inner}</a>` : `<span ${attrs}>${inner}</span>`;
  }).join('');
  const lifelines = d.actors.map((a) => `<line class="seq-life" x1="${x(a.id)}" y1="${HEAD - 8}" x2="${x(a.id)}" y2="${H}"></line>`).join('');
  const marker = (id, cls) => `<marker id="${id}" class="${cls}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z"></path></marker>`;
  return `<div class="seq-scroll" data-natural="${W}"><div class="seq" style="width:${W}px;height:${H}px" role="group" aria-label="${esc(`Sequence of ${d.steps.length} steps between ${d.actors.map((a) => a.label).join(', ')}`)}">
    <svg width="${W}" height="${H}" aria-hidden="true"><defs>${marker(`seq-${uid}`, 'seq-head')}${marker(`seq-${uid}-alert`, 'seq-head alert')}</defs>${lifelines}${svg}</svg>
    ${actors}${html}</div></div>`;
}
