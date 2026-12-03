// Pure file-reading helpers, also exercised in Node by test/code.test.js.
const CODE_WINDOW = 80;
const codeLines = (text) => text == null || text === '' ? [] : text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
const codeIndent = (line) => line.match(/^\s*/)[0].replace(/\t/g, '    ').length;

// Find readable units, not grammar nodes. Prefer declarations over control flow (the
// enclosing function, not its if/try). An outlined class can also contain named methods.
function fileBlocks(lines, path) {
  const python = /\.pyi?$/i.test(path), yaml = /\.ya?ml$/i.test(path);
  const css = /\.(?:s?css|less)$/i.test(path), shell = /\.(?:sh|bash|zsh)$/i.test(path) || /^#!.*\b(?:ba|z)?sh\b/.test(lines[0] ?? '');
  const markup = /\.(?:html?|xml|vue|svelte)$/i.test(path);
  const blocks = [];
  const add = (from, to, name, named = true) => blocks.push({ from: from + 1, to: to + 1, name: name.slice(0, 64), named });
  const bodyEnd = (i, headerEnd = i) => {
    const indent = codeIndent(lines[i]);
    let last = headerEnd;
    for (let j = headerEnd + 1; j < lines.length; j++) {
      const text = lines[j].trim();
      if (!text) continue;
      if (codeIndent(lines[j]) <= indent) {
        // A dedented comment doesn't end a Python suite or a YAML mapping.
        if (text.startsWith('#')) continue;
        break;
      }
      last = j;
    }
    return last;
  };
  if (python || yaml) {
    let jobIndent = null;
    const suites = [];
    lines.forEach((line, i) => {
      const text = line.trim();
      if (!text || text.startsWith('#')) return;
      const indent = codeIndent(line);
      if (python) {
        const match = /^(?:async\s+)?(def|class)\s+(\w+)/.exec(text);
        if (!match) return;
        while (suites.length && suites.at(-1).to < i) suites.pop();
        if (suites.at(-1)?.kind === 'def') return;
        let headerEnd = i;
        // A multiline signature can end with a closing paren at the declaration's indent.
        if (!/:\s*(?:#.*)?$/.test(text)) for (let j = i + 1; j < Math.min(i + 20, lines.length); j++) {
          if (/^\s*\).*:\s*(?:#.*)?$/.test(lines[j])) { headerEnd = j; break; }
          if (lines[j].trim() && codeIndent(lines[j]) <= indent) break;
        }
        let start = i;
        while (start > 0 && codeIndent(lines[start - 1]) === indent && /^\s*@/.test(lines[start - 1])) start--;
        const to = bodyEnd(i, headerEnd);
        suites.push({ to, kind: match[1] });
        add(start, to, `${match[1]} ${match[2]}`);
      } else {
        const key = /^([\w.-]+):(?:\s|$)/.exec(text)?.[1];
        if (!indent) {
          jobIndent = key === 'jobs' ? -1 : null;
          if (key) add(i, bodyEnd(i), key);
        } else if (jobIndent !== null && key) {
          if (jobIndent === -1) jobIndent = indent;
          if (indent === jobIndent) add(i, bodyEnd(i), key);
        }
      }
    });
  } else if (markup) {
    const stack = [];
    const voidTag = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;
    const sections = /^(?:main|section|article|aside|header|footer|form|nav|script|style|template|table|ul|ol|details)$/;
    const source = lines.join('\n').replace(/<!--[\s\S]*?(?:-->|$)/g, (comment) => comment.replace(/[^\n]/g, ' '));
    source.split('\n').forEach((line, i) => {
      for (const tag of line.matchAll(/<(\/?)([\w:-]+)\b([^<>]*)>/g)) {
        const name = tag[2].toLowerCase();
        if (tag[1]) {
          const at = stack.findLastIndex((x) => x.name === name);
          if (at < 0) continue;
          const start = stack[at];
          stack.length = at;
          if (sections.test(name) || start.id || (name === 'div' && !stack.some((x) => x.name === 'div' || sections.test(x.name)))) {
            add(start.line, i, `<${name}${start.id ? `#${start.id}` : ''}>`);
          }
        } else if (!voidTag.test(name) && !tag[3].endsWith('/')) {
          stack.push({ name, line: i, id: /\bid=["']([\w-]+)["']/.exec(tag[3])?.[1] });
        }
      }
    });
  } else {
    const braces = [], shellBlocks = [];
    const declarationPattern = /\b(class|struct|enum|interface|namespace|impl|trait|function|func|fn)\s+([\w$]+)/;
    let inComment = false, quote = '', parens = 0;
    const mask = (line) => {
      let clean = '';
      for (let i = 0; i < line.length; i++) {
        const c = line[i], next = line[i + 1];
        if (inComment) {
          if (c === '*' && next === '/') { inComment = false; i++; clean += '  '; }
          else clean += ' ';
        } else if (quote) {
          if (c === '\\' && next !== undefined) { i++; clean += '  '; }
          else { if (c === quote) quote = ''; clean += ' '; }
        } else if (c === '/' && next === '/') break;
        else if (c === '/' && next === '*') { inComment = true; i++; clean += '  '; }
        else if (c === '"' || c === "'" || c === '`') { quote = c; clean += ' '; }
        else clean += c;
      }
      if (quote !== '`') quote = '';
      return clean;
    };
    lines.forEach((line, i) => {
      const text = line.trim();
      if (shell && /^#/.test(text)) return;
      // Ignore punctuation in comments and strings (including multiline JS templates).
      const clean = mask(line);
      const declaration = declarationPattern.exec(clean);
      const assignment = /^(?:(?:export\s+)?(?:default\s+)?(?:const|let|var)\s+)?([\w$]+)\s*=(?!=)/.exec(clean.trim())?.[1];
      const signature = /^(?:[\w$*<&>:[\]]+\s+)*[\s*&]*([\w$]+)\s*\(/.exec(clean.trim())?.[1];
      const callback = /^([\w$]+(?:\.[\w$]+)+)\s*\(/.exec(clean.trim())?.[1];
      const control = /^(?:}\s*)?(?:if|else|for|while|switch|try|catch|finally|do|with|match)\b/.test(text);
      let used = false;
      for (let j = 0; j < clean.length; j++) {
        if (clean[j] === '(') parens++;
        else if (clean[j] === ')') parens = Math.max(0, parens - 1);
        else if (clean[j] === '{') {
          const prefix = clean.slice(0, j).trim();
          const prev = lines[i - 1]?.trim() ?? '';
          const prevDecl = !prefix && /\)\s*(?:=>\s*)?$/.test(prev) && !/^(?:if|for|while|switch|catch)\b/.test(prev);
          const kind = declaration ?? (!prefix && declarationPattern.exec(prev));
          // An object in a parameter list is not the function's opening brace.
          const allowed = css || (braces.every((b) => b.container) && (!parens || /(?:=>|\))$/.test(prefix)));
          let name = !used && !control && allowed ? (css ? text.split('{')[0].trim() : kind?.[2] ?? assignment
            ?? (prefix.includes(')') ? signature : null)
            ?? (prefix.includes('=>') ? callback : null) ?? (prevDecl ? prev : null)) : null;
          const start = !prefix && name ? i - 1 : i;
          if (/^[.$]/.test(prefix) && !css) name = null;
          const container = !!name && Boolean(kind && !/^(function|func|fn)$/.test(kind[1]));
          braces.push({ from: start, name, container });
          used ||= !!name;
        } else if (clean[j] === '}') {
          const brace = braces.pop();
          if (brace?.name) add(brace.from, i, brace.name);
        }
      }
      if (shell) {
        const start = /^(if|for|while|until|case)\b/.exec(text)?.[1];
        if (start) shellBlocks.push({ from: i, name: text, end: start === 'if' ? 'fi' : start === 'case' ? 'esac' : 'done' });
        if (shellBlocks.length && text.split(/[;\s]/)[0] === shellBlocks.at(-1).end) {
          const block = shellBlocks.pop();
          if (!shellBlocks.length && !braces.some((b) => b.name)) add(block.from, i, block.name);
        }
      }
    });
  }
  blocks.sort((a, b) => a.from - b.from || b.to - a.to);
  // Give ordinary statements, imports, documentation and unfamiliar syntax a place too.
  // Fill gaps between outer blocks, splitting at blank lines before baseline indentation.
  const roots = blocks.filter((b, i) => !i || b.from > blocks[i - 1].from).reduce((all, b) => {
    if (!all.length || b.from > all.at(-1).to) all.push({ ...b });
    else all.at(-1).to = Math.max(b.to, all.at(-1).to);
    return all;
  }, []);
  const fallback = (start, end) => {
    let from = start, last = start - 1, indent = Infinity;
    for (let i = start; i < end; i++) {
      const text = lines[i].trim();
      if (!text) continue;
      const depth = codeIndent(lines[i]);
      if (last < from) { from = i; indent = depth; }
      else if (i > last + 1 && depth <= indent) {
        add(from, last, lines[from].trim(), false);
        from = i; indent = depth;
      }
      last = i;
    }
    if (last >= from) add(from, last, lines[from].trim(), false);
  };
  let next = 0;
  for (const block of roots) { fallback(next, block.from - 1); next = block.to; }
  fallback(next, lines.length);
  return blocks.sort((a, b) => a.from - b.from || b.to - a.to).filter((b, i, all) => i === 0 || b.from !== all[i - 1].from);
}

// Coordinates are one-based. Edits hold insertion points and row counts on both
// sides. Unchanged lines (including those outside hunks) map by exact offset.
function indexCode(file, index) {
  if (!file.code) return null;
  const sides = Object.fromEntries(['before', 'after'].map((side) => {
    const lines = codeLines(file.code[side]);
    const name = side === 'before' ? file.oldPath ?? file.path : file.path;
    return [side, { lines, blocks: fileBlocks(lines, name), at: new Map(), gaps: new Map() }];
  }));
  const rows = new Map(), edits = [];
  for (const [h, hunk] of file.hunks.entries()) {
    let before = hunk.oldStart + Number(hunk.oldLines === 0);
    let after = hunk.newStart + Number(hunk.newLines === 0);
    let edit = null;
    const finish = () => {
      if (!edit) return;
      edits.push(edit);
      if (!edit.add.length || !edit.del.length) {
        const side = edit.add.length ? 'before' : 'after';
        sides[side].gaps.set(edit[side], edit.add.length ? edit.add : edit.del);
      }
      edit = null;
    };
    for (const [r, [type, oldNo, newNo]] of hunk.rows.entries()) {
      const key = `${index}:${h}:${r}`;
      if (type === 'ctx') finish();
      else {
        edit ??= { before, after, add: [], del: [] };
        edit[type].push(key);
      }
      const loc = { key, type, before: oldNo, after: newNo, edit };
      rows.set(key, loc);
      if (oldNo != null) { sides.before.at.set(oldNo, loc); before = oldNo + 1; }
      if (newNo != null) { sides.after.at.set(newNo, loc); after = newNo + 1; }
    }
    finish();
  }
  return { ...sides, rows, edits };
}

const oppositeCodeSide = (side) => side === 'before' ? 'after' : 'before';
function translateCodeLine(model, line, from) {
  const to = oppositeCodeSide(from);
  let offset = 0;
  for (const edit of model.edits) {
    if (line < edit[from]) break;
    const inCount = edit[from === 'before' ? 'del' : 'add'].length;
    const outCount = edit[to === 'before' ? 'del' : 'add'].length;
    if (line < edit[from] + inCount) return edit[to] + Math.max(0, Math.min(outCount - 1, line - edit[from]));
    offset = edit[to] + outCount - edit[from] - inCount;
  }
  return line + offset;
}

function codeLocation(row, side) {
  if (row[side] != null) return { line: row[side], gap: false };
  const edit = row.edit, from = oppositeCodeSide(side);
  const count = edit[side === 'before' ? 'del' : 'add'].length;
  return { line: edit[side] + Math.max(0, Math.min(count - 1, row[from] - edit[from])), gap: count === 0 };
}

function enclosingBlock(blocks, line, count) {
  let lo = 0, hi = blocks.length;
  while (lo < hi) {
    const i = (lo + hi) >>> 1;
    if (blocks[i].from <= line) lo = i + 1; else hi = i;
  }
  let from = Math.max(1, line - 3);
  for (let i = lo - 1; i >= 0; i--) {
    if (line <= blocks[i].to) return blocks[i];
    from = Math.max(from, blocks[i].to + 1);
  }
  // A changed blank line between declarations must not glue independently
  // readable blocks together or put a different function ahead of the mark.
  return { from, to: Math.min(count, line + 3, (blocks[lo]?.from ?? count + 1) - 1) };
}

// One initial window per touched block. Keep the marked line in a long block's window,
// not just its start, and allow the rest to be expanded without losing one's place.
function codeRegions(side, points, { anchor, jump, whole = false, expanded = {}, focusFirst = false } = {}) {
  const count = side.lines.length;
  if (!count) return [];
  if (whole) return [{ from: 1, to: count }];
  const byBlock = new Map();
  const clamp = (n) => Math.min(count, Math.max(1, n));
  const priorities = [jump, anchor].filter(Number.isInteger).map(clamp);
  for (const point of [...new Set([...points, ...priorities].filter(Number.isInteger).map(clamp))].sort((a, b) => a - b)) {
    const block = enclosingBlock(side.blocks, point, count);
    if (!byBlock.has(block.from)) byBlock.set(block.from, { block, ranges: [] });
    const ranges = byBlock.get(block.from).ranges;
    if (ranges.at(-1)?.to === point - 1) ranges.at(-1).to = point;
    else ranges.push({ from: point, to: point });
  }
  if (!byBlock.size) byBlock.set(1, { block: enclosingBlock(side.blocks, 1, count), ranges: [{ from: 1, to: 1 }] });
  const out = [];
  for (const { block, ranges } of byBlock.values()) {
    const windows = [];
    const add = (point) => {
      const from = Math.max(block.from, Math.min(point - 12, block.to - CODE_WINDOW + 1));
      const to = Math.min(block.to, from + CODE_WINDOW - 1);
      const key = `${block.from}:${from}`;
      const extra = expanded[key] ?? {};
      windows.push({ from: Math.max(block.from, from - (extra.above ?? 0)), to: Math.min(block.to, to + (extra.below ?? 0)), block, key });
    };
    for (const point of priorities) if (block.from <= point && point <= block.to && !windows.some((w) => w.from <= point && point <= w.to)) add(point);
    for (const range of ranges) if (!windows.some((w) => w.from <= range.to && range.from <= w.to)) add(range.from);
    out.push(...windows);
  }
  // A class/job and a member may overlap. Prefer the smaller unit for a lone change;
  // when both windows are needed don't repeat the shared lines.
  const merge = (regions) => regions.sort((a, b) => a.from - b.from || b.to - a.to).reduce((all, region) => {
    const last = all.at(-1);
    if (!last || last.to < region.from) all.push({ ...region });
    else if (region.to > last.to) {
      // Overlapping capped windows shouldn't turn into an unbounded one.
      if (region.to - last.from >= CODE_WINDOW && region.key !== last.key) all.push({ ...region, from: last.to + 1 });
      else {
        last.to = region.to;
        if (region.block.to > last.block.to) { last.block = region.block; last.key = region.key; }
      }
    }
    return all;
  }, []);
  const ordered = merge(out);
  const focus = priorities[0];
  if (!focusFirst || focus === undefined) return ordered;
  const block = enclosingBlock(side.blocks, focus, count);
  const primary = out.find((r) => r.from <= focus && focus <= r.to && r.block.from === block.from);
  if (!primary) return ordered;
  const intact = ordered.findIndex((r) => r.from <= primary.from && primary.to <= r.to);
  if (intact >= 0) return [...ordered.splice(intact, 1), ...ordered];
  // If deduplication would clip the marked block, preserve it and trim its neighbors.
  const others = ordered.flatMap((r) => {
    if (r.to < primary.from || r.from > primary.to) return [r];
    return [
      ...(r.from < primary.from ? [{ ...r, to: primary.from - 1 }] : []),
      ...(r.to > primary.to ? [{ ...r, from: primary.to + 1 }] : []),
    ];
  });
  return [primary, ...others];
}

// Ranges use UTF-16 offsets so they can slice the original line directly.
function wordDiffRanges(before, after) {
  const ranges = { before: [], after: [] };
  if (before === after) return ranges;
  const size = (text) => text.replace(/\s/g, '').length;
  const minShared = 0.35 * Math.min(size(before), size(after));
  let shared = 0, meaningful = false;
  function match(token) {
    shared += size(token);
    meaningful ||= /[\p{L}\p{N}_$+*/%<>=!&|^-]/u.test(token);
  }
  function gap(side, start, end) {
    if (start < end) ranges[side].push({ start, end });
  }
  const tokens = (line) => line.match(/[A-Za-z0-9_$]+|\s+|[^\s]/gu) ?? [];
  const short = Math.max(before.length, after.length) <= 500;
  const a = short && tokens(before), b = short && tokens(after);
  if (!short || Math.max(a.length, b.length) > 200) {
    let left = 0, right = 0;
    const limit = Math.min(before.length, after.length);
    while (left < limit && before[left] === after[left]) left++;
    while (right < limit - left && before.at(-1 - right) === after.at(-1 - right)) right++;
    // Keep surrogate pairs together if the common edges split a character.
    if (left && /[\uD800-\uDBFF]/.test(before[left - 1])) left--;
    if (right && /[\uDC00-\uDFFF]/.test(before[before.length - right])) right--;
    match(before.slice(0, left));
    match(before.slice(before.length - right));
    gap('before', left, before.length - right);
    gap('after', left, after.length - right);
  } else {
    const lcs = Array.from({ length: a.length + 1 }, () => new Uint8Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? 1 + lcs[i + 1][j + 1] : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
    let i = 0, j = 0, oldPos = 0, newPos = 0, oldStart = 0, newStart = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        gap('before', oldStart, oldPos);
        gap('after', newStart, newPos);
        match(a[i]);
        oldStart = oldPos += a[i++].length;
        newStart = newPos += b[j++].length;
      } else if (lcs[i + 1][j] >= lcs[i][j + 1]) oldPos += a[i++].length;
      else newPos += b[j++].length;
    }
    gap('before', oldStart, before.length);
    gap('after', newStart, after.length);
  }
  return meaningful && shared >= minShared ? ranges : null;
}

// Align small replacement blocks in order, maximizing total line similarity.
// Cap the candidate matrix for large edits and compare corresponding lines there.
function pairInlineLines(before, after, emit) {
  if (!before.length || !after.length) return;
  if (before.length * after.length > 64 || (before.length === 1 && after.length === 1)) {
    for (let i = 0; i < Math.min(before.length, after.length); i++) {
      const ranges = wordDiffRanges(before[i], after[i]);
      if (ranges) emit(i, i, ranges);
    }
    return;
  }
  const pairs = before.map((line) => after.map((other) => wordDiffRanges(line, other)));
  const scores = Array.from({ length: before.length + 1 }, () => new Float64Array(after.length + 1));
  const choices = before.map(() => []);
  for (let i = before.length - 1; i >= 0; i--) for (let j = after.length - 1; j >= 0; j--) {
    const ranges = pairs[i][j];
    let paired = -1;
    if (ranges) {
      const changed = [...ranges.before, ...ranges.after].reduce((n, r) => n + r.end - r.start, 0);
      const length = Math.max(1, before[i].length + after[j].length);
      // A preserved statement prefix (e.g. the callee) helps distinguish an
      // inserted call that happens to reuse the old argument.
      const prefix = Math.min(ranges.before[0]?.start ?? before[i].length,
        ranges.after[0]?.start ?? after[j].length);
      paired = scores[i + 1][j + 1] + 1 + (before[i].slice(0, prefix).trim().length - changed) / length;
    }
    scores[i][j] = Math.max(paired, scores[i + 1][j], scores[i][j + 1]);
    choices[i][j] = paired === scores[i][j] ? 'pair' : scores[i + 1][j] === scores[i][j] ? 'del' : 'add';
  }
  let i = 0, j = 0;
  while (i < before.length && j < after.length) {
    const choice = choices[i][j];
    if (choice === 'pair') emit(i, j, pairs[i][j]);
    if (choice !== 'add') i++;
    if (choice !== 'del') j++;
  }
}

// Captured rows are immutable and may be rendered in several slices of one hunk.
const inlineHunks = new WeakMap();
function hunkInlineDiffs(rows) {
  if (inlineHunks.has(rows)) return inlineHunks.get(rows);
  const result = new Map();
  let r = 0;
  while (r < rows.length) {
    if (rows[r][0] !== 'del') { r++; continue; }
    const start = r;
    while (rows[r]?.[0] === 'del') r++;
    const middle = r;
    while (rows[r]?.[0] === 'add') r++;
    const lines = (from, to) => rows.slice(from, to).map((row) => row[3]);
    pairInlineLines(lines(start, middle), lines(middle, r), (i, j, ranges) => {
      if (ranges.before.length) result.set(start + i, ranges.before);
      if (ranges.after.length) result.set(middle + j, ranges.after);
    });
  }
  inlineHunks.set(rows, result);
  return result;
}

function editInlineDiffs(model) {
  if (model.inlineDiffs) return model.inlineDiffs;
  const result = { before: new Map(), after: new Map() };
  for (const edit of model.edits) {
    const lines = (side, count) => model[side].lines.slice(edit[side] - 1, edit[side] - 1 + count);
    pairInlineLines(lines('before', edit.del.length), lines('after', edit.add.length), (i, j, ranges) => {
      if (ranges.before.length) result.before.set(edit.before + i, ranges.before);
      if (ranges.after.length) result.after.set(edit.after + j, ranges.after);
    });
  }
  return model.inlineDiffs = result;
}

// Find a contiguous del+add replacement block containing `index` within `bounds`.
function replacementBlockAt(rows, index, bounds = null) {
  const min = bounds?.from ?? 0, max = bounds?.to ?? rows.length - 1;
  if (index < min || index > max) return null;
  const kind = rows[index]?.[0];
  if (kind !== 'del' && kind !== 'add') return null;
  let delStart, delEnd, addStart, addEnd;
  if (kind === 'del') {
    delStart = delEnd = index;
    while (delStart > min && rows[delStart - 1][0] === 'del') delStart--;
    while (delEnd < max && rows[delEnd + 1][0] === 'del') delEnd++;
    addStart = delEnd + 1;
    addEnd = delEnd;
    while (addEnd < max && rows[addEnd + 1][0] === 'add') addEnd++;
  } else {
    addStart = addEnd = index;
    while (addStart > min && rows[addStart - 1][0] === 'add') addStart--;
    while (addEnd < max && rows[addEnd + 1][0] === 'add') addEnd++;
    delEnd = addStart - 1;
    delStart = addStart;
    while (delStart > min && rows[delStart - 1][0] === 'del') delStart--;
  }
  const delCount = delEnd - delStart + 1, addCount = addEnd - addStart + 1;
  return delCount > 0 && addCount > 0 ? { delStart, delEnd, addStart, addEnd, delCount, addCount } : null;
}

// Window a diff hunk or anchored excerpt so large replacement blocks (~150 del + ~150 add)
// keep the paired deletions alongside the additions instead of slicing one side off.
function diffWindowSlices(rows, range, { anchor = null, windowSize = CODE_WINDOW, whole = false, expanded = {}, focused = false } = {}) {
  const min = Math.max(0, range?.from ?? 0), max = Math.min(rows.length - 1, range?.to ?? rows.length - 1);
  if (min > max) return [];
  const total = max - min + 1;
  const applyExtra = (from, to, bFrom, bTo, key) => {
    const extra = expanded?.[key] ?? {};
    return { from: Math.max(bFrom, from - (extra.above ?? 0)), to: Math.min(bTo, to + (extra.below ?? 0)), blockFrom: bFrom, blockTo: bTo, key };
  };
  const pairedSlices = (block, delFocus, addFocus, outerMin, outerMax) => {
    const half = Math.max(8, Math.floor(windowSize / 2));
    const lead = Math.min(12, Math.floor(half / 3));
    const dFrom0 = Math.max(block.delStart, Math.min(delFocus - lead, block.delEnd - half + 1));
    const dTo0 = Math.min(block.delEnd, dFrom0 + half - 1);
    const aFrom0 = Math.max(block.addStart, Math.min(addFocus - lead, block.addEnd - half + 1));
    const aTo0 = Math.min(block.addEnd, aFrom0 + half - 1);
    const d = applyExtra(dFrom0, dTo0, outerMin, block.delEnd, `del:${block.delStart}`);
    const a = applyExtra(aFrom0, aTo0, block.addStart, outerMax, `add:${block.addStart}`);
    if (d.to + 1 >= a.from) return [{ from: d.from, to: a.to, blockFrom: outerMin, blockTo: outerMax, key: `rep:${block.delStart}`, side: 'both' }];
    return [{ ...d, side: 'del' }, { ...a, side: 'add' }];
  };
  const hasAnchor = Number.isInteger(anchor) && anchor >= min && anchor <= max;
  if (focused && hasAnchor) {
    const block = replacementBlockAt(rows, anchor, { from: min, to: max });
    if (!block) {
      return [{ ...applyExtra(Math.max(min, anchor - 3), Math.min(max, anchor + 3), min, max, `focus:${min}`), side: 'both' }];
    }
    if (block.delCount + block.addCount <= windowSize) {
      const pad = Math.min(2, Math.floor((windowSize - (block.delCount + block.addCount)) / 2));
      const from = Math.max(min, block.delStart - pad);
      const to = Math.min(max, block.addEnd + pad);
      return [{ ...applyExtra(from, to, min, max, `rep:${block.delStart}`), side: 'both' }];
    }
    const k = anchor >= block.addStart ? anchor - block.addStart : anchor - block.delStart;
    const delFocus = anchor >= block.addStart ? block.delStart + Math.min(block.delCount - 1, k) : anchor;
    const addFocus = anchor >= block.addStart ? anchor : block.addStart + Math.min(block.addCount - 1, k);
    return pairedSlices(block, delFocus, addFocus, block.delStart, block.addEnd);
  }
  if (whole || total <= windowSize) {
    return [{ from: min, to: max, blockFrom: min, blockTo: max, key: `h:${min}`, side: 'both' }];
  }
  if (hasAnchor) {
    const block = replacementBlockAt(rows, anchor, { from: min, to: max });
    if (block && block.delCount + block.addCount > windowSize) {
      const k = anchor >= block.addStart ? anchor - block.addStart : anchor - block.delStart;
      const delFocus = anchor >= block.addStart ? block.delStart + Math.min(block.delCount - 1, k) : anchor;
      const addFocus = anchor >= block.addStart ? anchor : block.addStart + Math.min(block.addCount - 1, k);
      return pairedSlices(block, delFocus, addFocus, min, max);
    }
    const from = Math.max(min, Math.min(anchor - 12, max - windowSize + 1));
    return [{ ...applyExtra(from, Math.min(max, from + windowSize - 1), min, max, `h:${min}`), side: 'both' }];
  }
  // Unanchored large hunk: if a large replacement starts inside the opening window,
  // show paired slices of both deletions and additions instead of cutting off additions.
  for (let i = min; i < Math.min(max + 1, min + windowSize); i++) {
    if (rows[i][0] === 'del') {
      const block = replacementBlockAt(rows, i, { from: min, to: max });
      if (block && block.delCount + block.addCount > windowSize) {
        return pairedSlices(block, block.delStart, block.addStart, min, max);
      }
      if (block) i = block.addEnd;
    }
  }
  return [{ ...applyExtra(min, Math.min(max, min + windowSize - 1), min, max, `h:${min}`), side: 'both' }];
}

function subtractRuns(run, slices) {
  const ordered = [...slices].sort((a, b) => a.from - b.from);
  const rest = [];
  let cursor = run.from;
  for (const s of ordered) {
    if (s.to < cursor) continue;
    if (s.from > run.to) break;
    if (s.from > cursor) rest.push({ ...run, from: cursor, to: Math.min(run.to, s.from - 1) });
    cursor = Math.max(cursor, s.to + 1);
  }
  if (cursor <= run.to) rest.push({ ...run, from: cursor, to: run.to });
  return rest;
}
