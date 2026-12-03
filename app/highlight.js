// Light, line-based syntax colouring: comments, strings, numbers, keywords, types and tags.
// It runs per diff line, so it stays fast and never needs a parser per language.

const HL_KEYWORDS = new Set(('abstract and as assert async await bool break case catch chan class const continue declare def default defer del do elif else enum '
  + 'except export extends false False final finally fn for from func function go if impl implements import in infer instanceof interface internal is keyof lambda let '
  + 'match mod mut namespace new nil None not null or override package pass private protected pub public raise readonly record return satisfies sealed self static struct '
  + 'super switch this throw throws trait true True try type typeof undefined use using val var virtual void when where while with yield').split(' '));

const HL_TYPES = new Set(('any Array Awaited bigint boolean Date Error Exclude Extract Map never NonNullable number object Omit Parameters Partial Pick Promise '
  + 'Readonly ReadonlyArray Record RegExp Required ReturnType Set string symbol unknown URL WeakMap WeakSet').split(' '));

const HL_STRING = '"(?:\\\\.|[^"\\\\])*"?|\'(?:\\\\.|[^\'\\\\])*\'?';
const HL_PY_TRIPLE = '"""(?:\\\\.|(?!""")[^\\\\])*(?:"""|$)|\'\'\'(?:\\\\.|(?!\'\'\')[^\\\\])*(?:\'\'\'|$)';
const HL_TPL = '`(?:\\\\.|[^`\\\\])*`?';
const HL_SLASH_RE = new RegExp(`(\\/\\/.*$|\\/\\*.*?(?:\\*\\/|$))|(${HL_STRING}|${HL_TPL})|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)`, 'g');
const HL_JSX_RE = new RegExp(`(\\/\\/.*$|\\/\\*.*?(?:\\*\\/|$))|(${HL_STRING}|${HL_TPL})|(</?[A-Za-z][\\w.:-]*)(?=[\\s/>]|$)|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)`, 'g');
const HL_MARKUP_RE = new RegExp(`(<!--.*?(?:-->|$))|(${HL_STRING})|(</?[A-Za-z][\\w.:-]*)(?=[\\s/>]|$)|([A-Za-z_:][\\w.:-]*)(?=\\s*=)`, 'g');
const HL_CSS_RE = new RegExp(`(\\/\\*.*?(?:\\*\\/|$)|\\/\\/.*$)|(${HL_STRING})|(@[A-Za-z-]+)|(#(?:[0-9a-fA-F]{3,8})\\b|\\b\\d+(?:\\.\\d+)?(?:%|px|em|rem|vh|vw|dvh|dvw|ch|fr|s|ms|deg)?\\b)|(--[A-Za-z0-9_-]+)|([A-Za-z-]+)(?=\\s*:(?!:))|([.#][A-Za-z_-][\\w-]*|::?[A-Za-z-]+)`, 'g');
const HL_YAML_VAL_RE = new RegExp(`(#.*$)|(${HL_STRING})|(\\b-?\\d[\\w.]*)|\\b(true|false|null|yes|no)\\b`, 'g');

const HL_RULES = {
  hash: new RegExp(`(#.*$)|(${HL_PY_TRIPLE}|${HL_STRING})|(\\b\\d[\\w.]*)|([A-Za-z_]\\w*)`, 'g'),
  slash: HL_SLASH_RE,
  ts: HL_SLASH_RE,
  jsx: HL_JSX_RE,
  tsx: HL_JSX_RE,
  dash: new RegExp(`(--.*$)|(${HL_STRING})|(\\b\\d[\\w.]*)|([A-Za-z_]\\w*)`, 'g'),
  data: new RegExp(`(^$)|(${HL_STRING})|(\\b-?\\d[\\w.]*)|(true|false|null)`, 'g'),
  markup: HL_MARKUP_RE,
  css: HL_CSS_RE,
};

const HL_TYPE_PREFIX = /(?:[:<|&,]|\b(?:as|extends|implements|satisfies|new|is|keyof|typeof))\s*$/;
const HL_JSX_BEFORE = /^[\s({[=:,?!&|>]$/;

const HL_OPENERS = {
  slash: /\/\/|\/\*|["'`]/g,
  css: /\/\/|\/\*|["']/g,
  markup: /<!--|["']/g,
  hash: /#|"""|'{3}|["']/g,
};
const HL_STATES = {
  '/*': 'block-comment', '<!--': 'html-comment', '`': 'template',
  '"""': 'py-triple-double', "'''": 'py-triple-single',
};
const HL_ENDINGS = {
  'block-comment': '*/', 'html-comment': '-->', template: '`',
  'py-triple-double': '"""', 'py-triple-single': "'''",
};

// Skip a `${ ... }` expression inside a template literal so nested strings,
// comments, or backticks do not terminate the outer template early.
function skipTemplateExpr(text, from) {
  let depth = 1;
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') { depth++; continue; }
    if (ch === '}') { if (--depth === 0) return i + 1; continue; }
    if (ch === '/' && text[i + 1] === '/') return -1;
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return -1;
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = highlightEnd(text, i + 1, ch);
      if (end < 0) return -1;
      i = end - 1;
      continue;
    }
    if (ch === '`') {
      const end = highlightEnd(text, i + 1, 'template');
      if (end < 0) return -1;
      i = end - 1;
    }
  }
  return -1;
}

// Return the first offset after the terminator, or -1 for an open construct.
function highlightEnd(text, from, state) {
  const delimiter = HL_ENDINGS[state] ?? state;
  if (state === 'block-comment' || state === 'html-comment') {
    const at = text.indexOf(delimiter, from);
    return at < 0 ? -1 : at + delimiter.length;
  }
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (state === 'template' && text[i] === '$' && text[i + 1] === '{') {
      const after = skipTemplateExpr(text, i + 2);
      if (after < 0) return -1;
      i = after - 1;
      continue;
    }
    if (text.startsWith(delimiter, i)) return i + delimiter.length;
  }
  return -1;
}

function computeHighlightStates(lines, lang) {
  const rule = HL_OPENERS[['ts', 'jsx', 'tsx'].includes(lang) ? 'slash' : lang];
  if (!rule) return lines.map(() => null);
  let state = null;
  return lines.map(text => {
    const entering = state;
    rule.lastIndex = 0;
    while (true) {
      if (!state) {
        const token = rule.exec(text)?.[0];
        if (!token || token === '//' || token === '#') break;
        state = HL_STATES[token] ?? token;
      }
      const end = highlightEnd(text, rule.lastIndex, state);
      if (end < 0) {
        if (!HL_ENDINGS[state]) state = null; // Ordinary quotes end at the line boundary.
        break;
      }
      state = null;
      rule.lastIndex = end;
    }
    return entering;
  });
}

function highlightLine(text, lang, ranges = null, initialState = null) {
  // Both token spans and diff ranges walk the same source offsets, before escaping.
  let range = 0;
  function segment(from, to) {
    if (!ranges?.length) return esc(text.slice(from, to));
    let html = '';
    while (from < to && range < ranges.length) {
      const { start, end } = ranges[range];
      if (end <= from) { range++; continue; }
      if (start >= to) break;
      if (start > from) html += esc(text.slice(from, start));
      const stop = Math.min(end, to);
      html += `<mark class="diff-word">${esc(text.slice(Math.max(start, from), stop))}</mark>`;
      from = stop;
    }
    return html + esc(text.slice(from, to));
  }
  const emit = (from, to, kind) => {
    const body = segment(from, to);
    return kind ? `<span class="t-${kind}">${body}</span>` : body;
  };
  let out = '', last = 0;
  if (lang === 'yaml') {
    const key = /^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(?=\s*:)/.exec(text);
    if (key) {
      const start = key[1].length;
      out += segment(0, start) + emit(start, start + key[2].length, 'tag');
      last = start + key[2].length;
    }
    const offset = last, rest = text.slice(offset);
    for (const m of rest.matchAll(HL_YAML_VAL_RE)) {
      if (!m[0]) continue;
      const at = offset + m.index, end = at + m[0].length;
      out += segment(last, at);
      const kind = m[1] ? 'com' : m[2] ? 'str' : m[3] ? 'num' : 'key';
      out += emit(at, end, kind);
      last = end;
    }
    return out + segment(last, text.length);
  }
  if (initialState && HL_ENDINGS[initialState]) {
    const end = highlightEnd(text, 0, initialState);
    last = end < 0 ? text.length : end;
    out = emit(0, last, initialState.endsWith('comment') ? 'com' : 'str');
  }
  const offset = last;
  const rule = HL_RULES[lang];
  const isTs = lang === 'ts' || lang === 'tsx';
  const isJsx = lang === 'jsx' || lang === 'tsx';
  if (rule) for (const m of text.slice(offset).matchAll(rule)) {
    if (!m[0]) continue;
    const at = offset + m.index, end = at + m[0].length;
    if (isJsx && m[3]) {
      const prev = at > 0 ? text[at - 1] : '';
      // Distinguish JSX tags (<Button>) from generic type params (Array<string>) or comparisons.
      if (!m[3].startsWith('</') && prev && !HL_JSX_BEFORE.test(prev)) {
        const nameStart = at + 1;
        out += segment(last, nameStart);
        const name = text.slice(nameStart, end);
        const kind = isTs && (HL_TYPES.has(name) || /^[A-Z][A-Za-z0-9_]*$/.test(name)) ? 'type' : HL_KEYWORDS.has(name) ? 'key' : null;
        out += emit(nameStart, end, kind);
        last = end;
        continue;
      }
      const prefix = m[3].startsWith('</') ? 2 : 1;
      out += segment(last, at + prefix) + emit(at + prefix, end, 'tag');
      last = end;
      continue;
    }
    if (lang === 'markup' && m[3]) {
      const prefix = m[3].startsWith('</') ? 2 : 1;
      out += segment(last, at + prefix) + emit(at + prefix, end, 'tag');
      last = end;
      continue;
    }
    out += segment(last, at);
    let kind = null;
    if (lang === 'markup') {
      kind = m[1] ? 'com' : m[2] ? 'str' : m[4] ? 'type' : null;
    } else if (lang === 'css') {
      if (m[1]) kind = 'com';
      else if (m[2]) kind = 'str';
      else if (m[3]) kind = 'key';
      else if (m[4]) kind = 'num';
      else if (m[5] || m[6]) kind = 'type';
      else if (m[7]) kind = 'tag';
    } else {
      const word = isJsx ? m[5] : m[4];
      const num = isJsx ? m[4] : m[3];
      if (m[1]) kind = 'com';
      else if (m[2]) kind = 'str';
      else if (num) kind = 'num';
      else if (lang === 'data' || HL_KEYWORDS.has(word)) kind = 'key';
      else if (isTs && word && (HL_TYPES.has(word) || (/^[A-Z][A-Za-z0-9_]*$/.test(word) && HL_TYPE_PREFIX.test(text.slice(0, at))))) kind = 'type';
    }
    out += emit(at, end, kind);
    last = end;
  }
  return out + segment(last, text.length);
}
