// The source reader shares line anchors and threads with Diff; it doesn't create
// review targets on lines that were not in the captured patch.
const CODE_SIDE_NAME = { before: 'Original', after: 'New' };
const isRoundScope = () => Boolean(ui.diffScope === 'round' && data?.delta);
const codeSideName = (side) => isRoundScope()
  ? (side === 'before' ? `Round ${data.delta.previousRound}` : `Round ${data.delta.round}`)
  : CODE_SIDE_NAME[side];

const sourceIndexes = new WeakMap();
const roundSourceIndexes = new WeakMap();
function baseSourceIndex(i) {
  const file = data.files[i];
  if (!sourceIndexes.has(file)) sourceIndexes.set(file, indexCode(file, i));
  return sourceIndexes.get(file);
}
function canonicalLineKey(i, newNo) {
  if (!Number.isInteger(newNo)) return null;
  const file = data.files[i];
  if (file?.code) return baseSourceIndex(i).after.at.get(newNo)?.key ?? null;
  for (let h = 0; h < (file?.hunks?.length ?? 0); h++) {
    const rows = file.hunks[h].rows;
    for (let r = 0; r < rows.length; r++) {
      if (rows[r][0] !== 'del' && rows[r][2] === newNo) return `${i}:${h}:${r}`;
    }
  }
  return null;
}
function activeCodeFile(i) {
  const file = data.files[i];
  if (!file || !isRoundScope() || !file.roundDiff || file.roundDiff.sameAsAll) {
    return { file, isRound: false, roundEmpty: null };
  }
  const rd = file.roundDiff;
  if (rd.status === 'unchanged') {
    return { file: { ...file, status: 'unchanged', additions: 0, deletions: 0, hunks: [], code: null }, isRound: true, roundEmpty: 'unchanged' };
  }
  if (rd.unavailable) {
    return { file: { ...file, additions: 0, deletions: 0, hunks: [], code: null }, isRound: true, roundEmpty: 'unavailable' };
  }
  const code = file.code && (rd.before === null || typeof rd.before === 'string') ? { before: rd.before, after: file.code.after } : null;
  return { file: { ...file, status: rd.diffStatus ?? 'modified', additions: rd.additions, deletions: rd.deletions, hunks: rd.hunks, code }, isRound: true, roundEmpty: null };
}
function sourceIndex(i) {
  const { file, isRound } = activeCodeFile(i);
  if (!isRound) return baseSourceIndex(i);
  const rd = data.files[i].roundDiff;
  if (!roundSourceIndexes.has(rd)) {
    const model = indexCode(file, i);
    for (const loc of model.rows.values()) {
      loc.canonicalKey = loc.type === 'del' ? null : canonicalLineKey(i, loc.after);
    }
    roundSourceIndexes.set(rd, model);
  }
  return roundSourceIndexes.get(rd);
}
// The reader's root, for finding its rows: a review step's code pane, or Architecture's
// whole-file stage.
const codePane = () => app.querySelector('.evidence-pane, [data-code-pane]');
// What actually scrolls the reader. Architecture's stage scrolls itself on a desktop; below
// 1100px the page scrolls as one, so it is the nearest ancestor that scrolls.
function codeScroller(pane) {
  if (!pane?.matches('[data-code-pane]')) return pane;
  for (let el = pane; el && el !== document.body; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return document.scrollingElement;
}
// The top edge of what the reader can see in it: below the bars that stick to its top.
function codeViewTop(scroller) {
  let top = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
  for (const bar of scroller.querySelectorAll('.arch-bar, .arch-filebar')) {
    if (bar.getClientRects().length && getComputedStyle(bar).position === 'sticky') top += bar.offsetHeight;
  }
  return top;
}
const codeViewBottom = (scroller) => scroller === document.scrollingElement ? innerHeight : scroller.getBoundingClientRect().bottom;
const sourceUI = (i) => { if (!ui.source.has(i)) ui.source.set(i, { whole: false, jump: {}, expanded: {}, diffExpanded: {} }); return ui.source.get(i); };
const defaultSourceSide = (i) => activeCodeFile(i).file.status === 'deleted' ? 'before' : 'after';
// Match the two pane container queries on the content box.
function compareFits() {
  const pane = codePane();
  const css = pane && getComputedStyle(pane);
  return Boolean(pane) && pane.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) >= 700;
}
// Layer 3 reads the change as a Diff until the reviewer picks a version: New, Original or both.
function sourceView(i) {
  if (ui.codeView !== 'both') return ui.codeView ?? 'diff';
  return compareFits() ? 'both' : defaultSourceSide(i);
}

function diffScopeTools(i = 0) {
  if (!data?.delta) return '';
  const round = isRoundScope();
  const prev = data.delta.previousRound;
  return `<div class="diff-scope shot-switch" role="group" aria-label="Changes shown">
    <button class="seg-btn" type="button" data-act="diff-scope" data-scope="all" data-file="${i}" data-fk="diff-scope-all" aria-pressed="${!round}">All changes</button>
    <button class="seg-btn" type="button" data-act="diff-scope" data-scope="round" data-file="${i}" data-fk="diff-scope-round" aria-pressed="${round}">Since Round ${esc(prev)}</button>
  </div>`;
}

function sourceTools(i) {
  const mode = sourceView(i);
  const afterLabel = codeSideName('after'), beforeLabel = codeSideName('before');
  return `<div class="source-tools shot-switch" role="group" aria-label="Code version">${[['diff', 'Diff'], ['after', afterLabel], ['before', beforeLabel], ['both', 'Side by side']].map(([key, label]) =>
    `<button class="seg-btn${key === 'both' ? ' code-compare' : ''}" type="button" data-act="code-view" data-file="${i}" data-view="${key}" data-fk="code-view-${key}" aria-pressed="${mode === key}"${key === 'both' ? ` title="Compare ${esc(beforeLabel)} and ${esc(afterLabel)}"` : ''}>${esc(label)}</button>`).join('')}</div>`;
}

function codeToolsBar(i, { hasCode = true } = {}) {
  const scope = diffScopeTools(i);
  const tools = hasCode ? sourceTools(i) : '';
  if (!scope) return tools;
  return `<div class="code-tools-bar">${scope}${tools}</div>`;
}

function roundDiffEmptyHtml(file, roundEmpty) {
  const prev = data.delta?.previousRound ?? 1;
  const note = roundEmpty === 'unavailable'
    ? `Round ${esc(prev)} snapshot is not stored for <code>${esc(file.path)}</code>.`
    : `No changes in <code>${esc(file.path)}</code> since Round ${esc(prev)}.`;
  return `<p class="round-diff-empty muted">${note}<button type="button" class="link quiet" data-act="diff-scope" data-scope="all">Show all changes</button></p>`;
}

// Each line's highlighter state at its start, so comments and strings that span lines
// keep their colour. Optional: highlight.js may not offer it.
const highlightStates = new WeakMap();
function sourceHighlightStates(lines, lang) {
  if (typeof computeHighlightStates !== 'function' || !Array.isArray(lines)) return null;
  const cached = highlightStates.get(lines);
  if (cached?.lang === lang) return cached.states;
  let states = null;
  try { states = computeHighlightStates(lines, lang); } catch { states = null; }
  highlightStates.set(lines, { lang, states });
  return states;
}

function sourceRow(i, side, n, text, loc, marked, ranges, isRound = false, hlState = null) {
  const file = data.files[i];
  if (isRound && loc) {
    const [, h, r] = loc.key.split(':');
    const ending = file.roundDiff.hunks[h].rows[r][4];
    if (ending) text += `  [${ending}]`;
  }
  const key = isRound ? (loc?.canonicalKey ?? null) : loc?.key;
  const title = key ? `${side === 'before' ? 'Original line' : 'Line'} ${n} in ${file.path}` : isRound ? `${codeSideName(side)} line ${n} in ${file.path}` : 'Unchanged context outside the diff; line comments are unavailable.';
  // The line's comment button is not rendered per row: one floating button follows the pointer or focus (lineAddFor).
  const link = key ? `<a class="line-link" href="${ui.route.map ? archRowHref(key) : ui.route.file != null ? peekHref(i, `row:${key}`) : stepHref(ui.route.id, `row:${key}`)}" tabindex="-1" data-fk="line-${key}" aria-label="${esc(title)}">${n}</a>` : n;
  return `<tr class="source-row${loc && loc.type !== 'ctx' ? ` source-changed ${side === 'before' ? 'source-deleted' : 'source-added'}` : ''}${marked ? ' review-anchor' : ''}" data-line="${n}" data-side="${isRound ? 'after' : side}"${key ? ` data-row="${key}"` : ''}${marked ? ' aria-current="location"' : ''}>
    <td class="ln" title="${esc(title)}">${key ? `<span class="line-number">${n}</span>` : ''}${link}</td><td class="source-gutter"${!key ? ` title="${esc(title)}"` : ''}></td><td class="code">${(hlState == null ? highlightLine(text, file.lang, ranges) : highlightLine(text, file.lang, ranges, hlState)) || ' '}</td></tr>${key ? lineAnnotations(key, marked, 3, side) : ''}`;
}

function sourceGap(i, side, n, keys, marked) {
  const count = keys.length;
  const label = `${plural(count, 'line')} ${side === 'after' ? 'removed' : 'added'} here`;
  const other = oppositeCodeSide(side);
  return `<tr class="source-gap${marked ? ' review-anchor' : ''}" data-gap="${n}"${marked ? ' aria-current="location"' : ''}><td colspan="3"><button class="link quiet" type="button" data-act="code-gap" data-file="${i}" data-view="${other}" data-line="${n}" data-fk="source-gap-${i}-${side}-${n}" aria-label="Show ${esc(codeSideName(other))}: ${label}">${label}</button></td></tr>`;
}

function sourcePane(i, model, side, runs, anchor, paired, compact, collect, additional = false) {
  const s = model[side];
  const { file, isRound } = activeCodeFile(i);
  const prefs = sourceUI(i);
  const marked = anchor && (isRound ? [...model.rows.values()].find((r) => r.canonicalKey === anchor) : model.rows.get(anchor));
  const here = marked && codeLocation(marked, side);
  const points = new Set(), touched = new Set();
  for (const run of runs) {
    let changes = false;
    for (let r = run.from; r <= run.to; r++) {
      const row = model.rows.get(`${i}:${run.hunk}:${r}`);
      if (row && row.type !== 'ctx') {
        const n = codeLocation(row, side).line;
        points.add(n); touched.add(Math.min(s.lines.length, n)); changes = true;
      }
    }
    if (!changes) {
      const row = model.rows.get(`${i}:${run.hunk}:${run.from}`);
      if (row) points.add(codeLocation(row, side).line);
    }
  }
  const absent = file.code[side] === null;
  const sideLabel = codeSideName(side);
  const pane = (body) => `<section class="source-side" data-source-file="${i}" data-source-side="${side}" aria-label="${esc(sideLabel)} code">${paired ? `<h3 class="source-side-name">${esc(sideLabel)}</h3>` : ''}<div class="source-content">${body}</div></section>`;
  if (!s.lines.length) {
    const body = pane(`<p class="source-empty muted">${absent ? side === 'before' ? `New file. There was no ${esc(codeSideName('before'))} version.` : `File deleted. ${plural(model.before.lines.length, 'line')} removed.` : 'This file is empty.'}</p>${!absent && s.gaps.has(1) ? `<table class="diff source-lines"><tbody>${sourceGap(i, side, 1, s.gaps.get(1), here?.gap)}</tbody></table>` : ''}`);
    if (!additional) return body;
    collect.others.push({ file: i, from: 0, to: 0, range: '', lines: 0, body });
    return '';
  }
  const diffs = editInlineDiffs(model)[side];
  const hlStates = sourceHighlightStates(s.lines, file.lang);
  const anchorLine = prefs.jump[side] ?? here?.line;
  const activeBlock = anchorLine && enclosingBlock(s.blocks, Math.min(anchorLine, s.lines.length), s.lines.length);
  const touchedLines = [...touched].sort((a, b) => a - b);
  let touchIndex = 0;
  const named = s.blocks.filter((b) => b.named);
  const outline = named.length < 2 ? '' : `<nav class="source-outline" aria-label="${esc(sideLabel)} file outline"><span>Outline</span><div class="source-outline-items" data-scroll="outline-${i}-${side}">${named.map((b) => {
    while (touchedLines[touchIndex] < b.from) touchIndex++;
    const hit = touchedLines[touchIndex] <= b.to;
    const current = b === activeBlock;
    return `<button type="button" class="link quiet${hit ? ' touched' : ''}" data-act="code-jump" data-file="${i}" data-side="${side}" data-line="${b.from}" data-fk="outline-${i}-${side}-${b.from}"${current ? ' aria-current="location"' : ''} title="${esc(`${b.name} · ${plural(b.to - b.from + 1, 'line')} from ${b.from}${hit ? ' · touched by this change' : ''}`)}">${esc(b.name)}${hit ? '<span class="visually-hidden"> (changed)</span>' : ''}</button>`;
  }).join('')}</div></nav>`;
  if (outline) collect.outlines.push(outline);
  const regions = codeRegions(s, points, { anchor: here?.line, jump: prefs.jump[side], whole: prefs.whole, expanded: prefs.expanded[side], focusFirst: compact });
  const focus = prefs.jump[side] ?? here?.line;
  if (!compact && !prefs.whole && focus) {
    const line = Math.min(focus, s.lines.length);
    const primary = regions.findIndex((r) => r.from <= line && line <= r.to);
    if (primary > 0) regions.unshift(...regions.splice(primary, 1));
  }
  const length = (r) => r.to - r.from + 1;
  const more = (r, dir, count) => `<button type="button" class="link quiet source-more" data-act="code-expand" data-file="${i}" data-side="${side}" data-block="${r.key}" data-direction="${dir}" data-fk="more-${i}-${side}-${r.key}-${dir}">Show ${plural(Math.min(count, CODE_WINDOW), 'more line')} ${dir}</button>`;
  const region = (r, index, main = false) => {
    const above = r.block && r.from > r.block.from ? more(r, 'above', r.from - r.block.from) : '';
    const below = r.block && r.to < r.block.to ? more(r, 'below', r.block.to - r.to) : '';
    if (main) collect.extensions.push(above, below);
    let rows = '';
    for (let n = r.from; n <= r.to; n++) {
      if (s.gaps.has(n)) rows += sourceGap(i, side, n, s.gaps.get(n), here?.gap && here.line === n);
      const loc = s.at.get(n);
      rows += sourceRow(i, side, n, s.lines[n - 1], paired && side === 'before' && loc?.type === 'ctx' ? null : loc, !here?.gap && here?.line === n, diffs.get(n), isRound, hlStates?.[n - 1] ?? null);
    }
    if (r.to === s.lines.length && s.gaps.has(r.to + 1)) rows += sourceGap(i, side, r.to + 1, s.gaps.get(r.to + 1), here?.gap && here.line === r.to + 1);
    const viewport = main ? ` class="code-scroll source-window" data-scroll="source-${i}-${side}" tabindex="0" role="region" aria-label="${esc(sideLabel)} code, lines ${r.from} to ${r.to}"` : ' class="code-scroll"';
    return `${index ? `<div class="excerpt-gap">${r.block?.named ? `${esc(r.block.name)} · ` : ''}Lines ${r.from}–${r.to}</div>` : ''}${main ? '' : above}
      <div${viewport}><table class="diff source-lines"><tbody>${rows}</tbody></table></div>${main ? '' : below}`;
  };
  if (compact && (!prefs.whole || additional)) {
    const blocks = regions.splice(additional ? 0 : 1);
    for (const r of blocks) collect.others.push({ file: i, from: r.from, to: r.to, range: r.from === r.to ? `${r.from}` : `${r.from}–${r.to}`,
      lines: length(r), title: r.block?.named ? r.block.name : '', body: pane(region(r, false)) });
  }
  if (compact) collect.lines += regions.reduce((n, r) => n + length(r), 0);
  return regions.length ? pane(regions.map((r, index) => region(r, index, compact && !prefs.whole && !index)).join('')) : '';
}

function sourceExcerpt(i, runs, anchor = null, { peek = false, compact = false, step = null, additional = false } = {}) {
  const { file, isRound, roundEmpty } = activeCodeFile(i);
  if (roundEmpty) return additional ? '' : roundDiffEmptyHtml(file, roundEmpty);
  const model = sourceIndex(i);
  const mode = sourceView(i);
  const state = sourceUI(i);
  const paired = mode === 'both';
  const tag = isRound
    ? `Since Round ${data.delta.previousRound}`
    : file.status === 'added' ? 'New file' : file.status === 'deleted' ? 'Deleted file' : file.status === 'renamed' ? `Renamed from ${file.oldPath}` : '';
  const effectiveRuns = isRound ? file.hunks.map((h, k) => ({ file: i, hunk: k, from: 0, to: h.rows.length - 1 })) : runs;
  const collect = { outlines: [], others: [], extensions: [], lines: 0 };
  const sides = paired ? ['before', 'after'] : [mode];
  const panes = sides.map((side) => sourcePane(i, model, side, effectiveRuns, anchor, paired, compact, collect, additional)).join('');
  if (step) { step.blocks.push(...collect.others); step.lines += collect.lines; }
  if (additional) return '';
  const count = sides.reduce((n, side) => n + model[side].lines.length, 0);
  const whole = `<button class="link quiet source-whole" type="button" data-act="code-whole" data-file="${i}" aria-pressed="${state.whole}" data-fk="whole-${i}" title="Toggle whole file (W)">${state.whole ? 'Changed regions' : 'Whole file'}</button>`;
  const options = detailsHtml(`file-more-${i}`, `More of this file (${plural(count, 'line')})`, whole + collect.outlines.join('') + collect.extensions.join(''), 'file-more', { kind: 'source-file-options' });
  return `<section class="excerpt source-excerpt${compact && !state.whole && !paired ? ' compact-source' : ''}" data-source="${i}">
    ${peek || compact ? '' : `<div class="excerpt-head"><a class="path" href="${peekHref(i)}" data-act="peek" aria-label="${esc(`Peek at file ${file.path}`)}">${esc(file.path)}</a>${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</div>`}
    ${options}<div class="source-panes${paired ? ' paired' : ''}">${panes}</div></section>`;
}

// Diff-mode rendering with paired replacement-block windowing and inter-round diff support.
function diffTableForFile(file, f, h, from, to, anchor = null, { isRound = false, readOnly = false } = {}) {
  const rows = file.hunks[h].rows;
  const slice = rows.slice(from, to + 1);
  const diffs = typeof hunkInlineDiffs === 'function' ? hunkInlineDiffs(rows) : null;
  let out = '';
  for (let r = from; r <= to; r++) {
    const [type, oldNo, newNo, source, ending] = rows[r];
    const text = ending ? `${source}  [${ending}]` : source;
    const key = isRound ? (type === 'del' ? null : canonicalLineKey(f, newNo)) : `${f}:${h}:${r}`;
    const sign = type === 'add' ? '+' : type === 'del' ? '−' : '';
    const lineNo = type === 'del' ? oldNo : newNo;
    const old = type === 'del';
    const marked = Boolean(anchor && key && anchor === key);
    let permalink = lineNo ?? '';
    if (!readOnly && key) {
      const path = ui.route.map ? archRowHref(key) : ui.route.file != null ? peekHref(f, `row:${key}`) : stepHref(ui.route.id, `row:${key}`);
      permalink = `<a class="line-link" href="${path}" tabindex="-1" data-fk="line-${key}" aria-label="${esc(`${old ? 'Original line' : 'Line'} ${lineNo} in ${file.path}`)}">${lineNo}</a>`;
    }
    out += `<tr class="${type}${marked ? ' review-anchor' : ''}"${key && !readOnly ? ` data-row="${key}"` : ''}${marked ? ' aria-current="location"' : ''}>
      <td class="ln old">${old ? permalink : oldNo ?? ''}</td><td class="ln new">${old ? newNo ?? '' : permalink}</td><td class="sign">${sign}</td>
      <td class="code">${highlightLine(text, file.lang, diffs?.get(r)) || ' '}</td></tr>`;
    if (!readOnly && key) out += lineAnnotations(key, marked, 4);
  }
  const aria = !readOnly && anchor && asRow(anchor)?.hunk === h ? ' tabindex="0" role="region" aria-label="Diff around the marked line"' : '';
  return `<div class="code-scroll"${aria}><table class="diff${file.status === 'added' ? ' new-file' : ''}${sideClass(slice)}"><tbody>${out}</tbody></table></div>`;
}

// A line's address is its key in the whole change; "Since Round N" lists its own rows, so the
// window centres on the inter-round row that carries that key.
function roundAnchorRow(f, rows, anchor) {
  const at = rows.findIndex((row) => row[0] !== 'del' && canonicalLineKey(f, row[2]) === anchor);
  return at < 0 ? null : at;
}
// Whether "Since Round N" shows the line at this address at all.
function roundShowsLine(f, anchor) {
  const { file, isRound, roundEmpty } = activeCodeFile(f);
  if (!isRound) return true;
  return !roundEmpty && file.hunks.some((hunk) => roundAnchorRow(f, hunk.rows, anchor) != null);
}

function diffRunHtml(f, h, from, to, anchor = null, { isRound = false, focus = false, fileObj = null } = {}) {
  const file = fileObj ?? (isRound ? activeCodeFile(f).file : data.files[f]);
  const rows = file.hunks[h].rows;
  const state = sourceUI(f);
  const hunkKey = `${isRound ? 'r' : 'a'}:${h}:${from}:${to}`;
  const anchorRow = !anchor ? null : isRound ? roundAnchorRow(f, rows, anchor)
    : asRow(anchor)?.file === f && asRow(anchor)?.hunk === h ? asRow(anchor).row : null;
  const slices = typeof diffWindowSlices === 'function'
    ? diffWindowSlices(rows, { from, to }, { anchor: anchorRow, windowSize: CODE_WINDOW, whole: state.whole, expanded: state.diffExpanded?.[hunkKey], focused: focus })
    : [{ from, to, blockFrom: from, blockTo: to, key: `h:${from}`, side: 'both' }];
  const moreBtn = (slice, dir, count) => `<button type="button" class="link quiet diff-more" data-act="diff-expand" data-file="${f}" data-hunk-key="${esc(hunkKey)}" data-slice="${esc(slice.key)}" data-direction="${dir}" data-fk="diff-more-${f}-${h}-${slice.key}-${dir}">Show ${plural(Math.min(count, CODE_WINDOW), 'more line')} ${dir}</button>`;
  const parts = [];
  slices.forEach((s, idx) => {
    const prev = slices[idx - 1];
    const above = s.from > s.blockFrom ? moreBtn(s, 'above', s.from - s.blockFrom) : '';
    const below = s.to < s.blockTo ? moreBtn(s, 'below', s.blockTo - s.to) : '';
    const gap = prev && s.from > prev.to + 1 ? '<div class="excerpt-gap"><span aria-hidden="true">⋯</span><span class="visually-hidden">Lines skipped</span></div>' : '';
    parts.push(`${gap}${above}${diffTableForFile(file, f, h, s.from, s.to, anchor, { isRound })}${below}`);
  });
  return parts.join('');
}

function roundFileDiffHtml(i, anchor = null, { peek = false, path = true } = {}) {
  const { file, isRound, roundEmpty } = activeCodeFile(i);
  if (roundEmpty) return roundDiffEmptyHtml(file, roundEmpty);
  const runs = file.hunks.map((h, k) => ({ file: i, hunk: k, from: 0, to: h.rows.length - 1 }));
  if (file.code && sourceView(i) !== 'diff') {
    return sourceExcerpt(i, runs, anchor, { peek });
  }
  if (!file.hunks.length) return '<p class="muted">No text diff to show.</p>';
  const hunks = file.hunks.map((h, k) => `<section class="excerpt"><div class="excerpt-head">${peek || !path ? `<span class="range">Hunk ${k + 1}</span>` : `<a class="path" href="${peekHref(i)}" data-act="peek" aria-label="${esc(`Peek at file ${file.path}`)}">${esc(file.path)}</a><span class="range">Hunk ${k + 1}</span>`}${isRound ? `<span class="tag">Since Round ${esc(data.delta.previousRound)}</span>` : ''}${h.context ? `<span class="mono muted">${esc(h.context)}</span>` : ''}</div>${diffRunHtml(i, k, 0, h.rows.length - 1, anchor, { isRound, fileObj: file })}</section>`).join('');
  return hunks;
}

// Preserve a logical line, not scrollTop: the other version can have different line
// counts, wrapping, and comment threads. Keep the line at its old viewport offset.
function sourcePosition(i) {
  const pane = codePane();
  if (!pane) return null;
  const scroller = codeScroller(pane);
  const sides = [...pane.querySelectorAll(`[data-source-file="${i}"]`)].filter((el) => el.getClientRects().length);
  const visible = sides.find((s) => s.contains(document.activeElement)) ?? sides.find((s) => s.querySelector('.source-window')) ?? sides.at(-1);
  if (!visible?.getClientRects().length) return null;
  const window = visible.querySelector('.source-window') ?? scroller;
  const top = Math.max(window === scroller ? -Infinity : window.getBoundingClientRect().top, codeViewTop(scroller));
  const rows = [...visible.querySelectorAll('[data-line].source-row, tr[data-gap]')];
  const bottom = Math.min(window === scroller ? Infinity : window.getBoundingClientRect().bottom, codeViewBottom(scroller));
  const mark = !scroller.scrollTop && !window.scrollTop && visible.querySelector('.review-anchor');
  const row = mark && mark.getBoundingClientRect().bottom <= bottom ? mark : rows.find((r) => r.getBoundingClientRect().bottom > top);
  if (!row || row.getBoundingClientRect().top >= bottom) return null;
  return { index: i, side: visible.dataset.sourceSide, line: Number(row.dataset.line ?? row.dataset.gap), gap: row.dataset.gap !== undefined, offset: row.getBoundingClientRect().top - top };
}

function placeSource({ index, side, line, gap, offset }, focus = false) {
  const pane = codePane();
  if (!pane) return false;
  const scroller = codeScroller(pane);
  const sides = [...pane.querySelectorAll(`[data-source-file="${index}"]`)].filter((el) => el.getClientRects().length);
  const target = sides.find((s) => s.dataset.sourceSide === side) ?? sides.at(-1);
  if (!target) return false;
  const model = sourceIndex(index);
  const targetSide = target.dataset.sourceSide;
  const cross = side !== targetSide;
  const rowAt = cross ? gap ? model[side].gaps.get(line)?.[0] : model[side].at.get(line)?.key : null;
  const match = rowAt && codeLocation(model.rows.get(rowAt), targetSide);
  const translated = match?.line ?? (cross ? translateCodeLine(model, line, side) : line);
  const n = Math.min(model[targetSide].lines.length, translated);
  const row = ((match?.gap || gap) && target.querySelector(`tr[data-gap="${translated}"]`)) || target.querySelector(`.source-row[data-line="${n}"]`);
  if (!row) return false;
  const window = row.closest('.source-window') ?? scroller;
  window.scrollTop += row.getBoundingClientRect().top - Math.max(window === scroller ? -Infinity : window.getBoundingClientRect().top, codeViewTop(scroller)) - offset;
  if (focus) { row.tabIndex = -1; row.focus({ preventScroll: true }); }
  return true;
}

function positionSourcePanes(pane, saved) {
  for (const list of pane.querySelectorAll('.source-outline-items')) {
    if (saved.has(list.dataset.scroll)) continue;
    const active = list.querySelector('[aria-current]');
    if (active && active.getBoundingClientRect().right > list.getBoundingClientRect().right) list.scrollLeft = active.offsetLeft - list.firstElementChild.offsetLeft;
  }
  for (const pair of pane.querySelectorAll('.source-panes.paired')) {
    const [before, after] = [...pair.children].map((side) => side.querySelector('.review-anchor'));
    if (!before || !after) continue;
    const delta = before.getBoundingClientRect().top - after.getBoundingClientRect().top;
    if (Math.abs(delta) < pane.clientHeight / 2) {
      (delta > 0 ? after : before).closest('.source-content').style.paddingTop = `${Math.abs(delta)}px`;
    }
  }
}

function openSource() { ui.mode = 'code'; ui.phone = 'code'; }
function switchSource(view, i, jump = null) {
  const state = sourceUI(i), old = sourceView(i);
  const scrollTop = () => (codeScroller(codePane())?.scrollTop ?? 0) + (app.querySelector('.source-window')?.scrollTop ?? 0);
  const flipping = ['before', 'after'].includes(old) && view === oppositeCodeSide(old);
  // Replacements can map several lines to one. A flip back without scrolling should
  // return to the exact place the reader left, not just the start of the replacement.
  const back = state.flip;
  const pos = jump ?? (flipping && back?.from === view && back.to === old && Math.abs(back.top - scrollTop()) < 1 ? back.pos : null)
    ?? sourcePosition(i) ?? (old === 'diff' ? state.beforeDiff : null);
  const leaving = flipping ? sourcePosition(i) : null;
  if (old === 'before' || old === 'after') ui.lastCodeSide = old;
  if (view === 'diff') state.beforeDiff = pos;
  if (view === 'both' && !compareFits()) {
    if (ui.route.map) {
      archState.insp = false;
      app.querySelector('.arch')?.classList.add('no-inspector');
    } else app.querySelector('.workbench')?.classList.add('compare-room');
  }
  ui.codeView = view;
  openSource();
  if (pos && view !== 'diff' && activeCodeFile(i).file.code) {
    const model = sourceIndex(i);
    const key = pos.gap && model[pos.side].gaps.get(pos.line)?.[0];
    for (const side of view === 'both' ? ['before', 'after'] : [view]) {
      state.jump[side] = side === pos.side ? pos.line : key ? model.rows.get(key)[side] : translateCodeLine(model, pos.line, pos.side);
    }
  }
  render({ resetEvidence: !pos || view === 'diff' });
  if (view === 'diff') ensureMarkedVisible({ classic: true });
  else if (pos && !placeSource(pos, !!jump)) ensureMarkedVisible();
  state.flip = leaving && { from: old, to: view, top: scrollTop(), pos: leaving };
  if (!jump && !app.querySelector('.source-tools')?.contains(document.activeElement)) {
    const pane = codePane(), scroller = codeScroller(pane);
    const button = pane?.querySelector(`[data-fk="code-view-${view}"]`) ?? app.querySelector(`[data-fk="code-view-${view}"]`);
    const rect = button?.getBoundingClientRect();
    const top = !scroller || scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
    if (rect && rect.top >= top && rect.bottom <= (scroller ? codeViewBottom(scroller) : innerHeight)) button.focus({ preventScroll: true });
    else if (document.activeElement === document.body && (!pos || !placeSource(pos, true))) pane?.focus({ preventScroll: true });
  }
}

function sourceAction(act, d) {
  if (act === 'diff-scope') {
    ui.diffScope = d.scope === 'round' && data?.delta ? 'round' : 'all';
    openSource();
    render({ resetEvidence: true });
    return focusWithKey(`diff-scope-${ui.diffScope}`);
  }
  const i = Number(d.file);
  if (act === 'diff-expand') {
    const state = sourceUI(i);
    const bucket = ((state.diffExpanded[d.hunkKey] ??= {})[d.slice] ??= {});
    bucket[d.direction] = (bucket[d.direction] ?? 0) + CODE_WINDOW;
    render();
    return;
  }
  if (act === 'code-view') return switchSource(d.view, i);
  const state = sourceUI(i);
  const pos = sourcePosition(i);
  if (act === 'code-gap') return switchSource(d.view, i, { index: i, side: oppositeCodeSide(d.view), gap: true, line: Number(d.line), offset: 110 });
  state.flip = null;
  if (act === 'code-jump') state.jump[d.side] = Number(d.line);
  if (act === 'code-expand') {
    const expanded = ((state.expanded[d.side] ??= {})[d.block] ??= {});
    expanded[d.direction] = (expanded[d.direction] ?? 0) + CODE_WINDOW;
  }
  if (act === 'code-whole') { state.whole = !state.whole; openSource(); }
  render();
  if (act === 'code-jump') return placeSource({ index: i, side: d.side, line: Number(d.line), offset: 46 }, true);
  if (!pos || !placeSource(pos)) ensureMarkedVisible();
  if (act === 'code-expand' && !app.querySelector(`[data-fk="${d.fk}"]`) && pos) placeSource(pos, true);
}

function sourceShortcut(key) {
  // Architecture: the reader is the Whole file view of a file. From By goal, B and W open it
  // first (keeping the marked line), then go on: B flips the side, W shows the whole source.
  if (ui.route.map) {
    const i = ui.route.mapFile;
    if (i == null || isPlain() || !activeCodeFile(i).file?.code) return false;
    if (!codePane()) {
      history.pushState(null, '', archHref(data.files[i].component, { file: i, view: 'file', row: ui.route.row }));
      onRoute();
      if (!codePane()) return true;
    }
  }
  const active = document.activeElement;
  const fileFromFocus = active?.closest?.('[data-source], [data-act="code-view"]');
  const i = Number(fileFromFocus?.dataset.source ?? fileFromFocus?.dataset.file ?? app.querySelector('.source-tools [data-file]')?.dataset.file);
  const e = evidenceState(current());
  const file = Number.isInteger(i) ? i : ui.route.map ? ui.route.mapFile : storedCodeFiles(e)[0];
  if (file == null) return false;
  if (key === 'b') {
    const side = sourceView(file);
    switchSource(oppositeCodeSide(side === 'diff' || side === 'both' ? ui.lastCodeSide ?? defaultSourceSide(file) : side), file);
  } else {
    // From the Diff, W opens the whole file in the version last read (New at first).
    if (sourceView(file) === 'diff') { ui.codeView = ui.lastCodeSide ?? defaultSourceSide(file); sourceUI(file).whole = false; }
    sourceAction('code-whole', { file });
  }
  return true;
}
