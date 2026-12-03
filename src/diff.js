// Parse `git diff` output into files → hunks → rows.
// A row is [type, oldNo, newNo, text] with type 'add' | 'del' | 'ctx'.

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

export function parseDiff(text) {
  const files = [];
  let file = null;
  let hunk = null;
  let oldNo = 0;
  let newNo = 0;

  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('diff --git ')) {
      file = {
        path: null,
        oldPath: null,
        status: 'modified',
        binary: false,
        additions: 0,
        deletions: 0,
        hunks: [],
        _header: line,
      };
      files.push(file);
      hunk = null;
      continue;
    }
    if (!file) continue;

    if (!hunk || !/^[ +\-\\]/.test(line)) {
      // File header section (before the first hunk, or between hunks and the next file).
      if (line.startsWith('new file mode')) { file.status = 'added'; continue; }
      if (line.startsWith('deleted file mode')) { file.status = 'deleted'; continue; }
      if (line.startsWith('rename from ')) { file.oldPath = gitPath(line.slice(12)); file.status = 'renamed'; continue; }
      if (line.startsWith('rename to ')) { file.path = gitPath(line.slice(10)); file.status = 'renamed'; continue; }
      if (line.startsWith('Binary files ') || line === 'GIT binary patch') { file.binary = true; continue; }
      if (line.startsWith('--- ') && !hunk) {
        const p = stripPrefix(line.slice(4), 'a/');
        if (p !== null) file.oldPath = file.oldPath ?? p;
        continue;
      }
      if (line.startsWith('+++ ') && !hunk) {
        const p = stripPrefix(line.slice(4), 'b/');
        if (p !== null) file.path = file.path ?? p;
        continue;
      }
      const m = HUNK.exec(line);
      if (m) {
        hunk = {
          oldStart: Number(m[1]),
          oldLines: m[2] === undefined ? 1 : Number(m[2]),
          newStart: Number(m[3]),
          newLines: m[4] === undefined ? 1 : Number(m[4]),
          context: m[5] || '',
          rows: [],
        };
        file.hunks.push(hunk);
        oldNo = hunk.oldStart;
        newNo = hunk.newStart;
      }
      continue;
    }

    const sign = line[0];
    const body = line.slice(1);
    if (sign === '+') {
      hunk.rows.push(['add', null, newNo++, body]);
      file.additions++;
    } else if (sign === '-') {
      hunk.rows.push(['del', oldNo++, null, body]);
      file.deletions++;
    } else if (sign === ' ') {
      hunk.rows.push(['ctx', oldNo++, newNo++, body]);
    }
    // '\ No newline at end of file' is ignored.
    // A finished hunk hands control back to the header branch for the next "@@" or "diff --git".
    if (isHunkComplete(hunk, oldNo, newNo)) hunk = null;
  }

  for (const f of files) finishFile(f);
  return files;
}

function isHunkComplete(hunk, oldNo, newNo) {
  return oldNo - hunk.oldStart >= hunk.oldLines && newNo - hunk.newStart >= hunk.newLines;
}

// Git quotes path bytes using C escapes, including octal UTF-8 sequences.
function gitPath(raw) {
  if (!raw.startsWith('"')) return raw;
  if (!/^"(?:[^"\\]|\\(?:[abtnvfr"\\]|[0-3][0-7]{2}))*"$/.test(raw)) return null;
  const escapes = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };
  const chunks = raw.slice(1, -1).match(/[^\\]+|\\(?:[0-3][0-7]{2}|.)/g) ?? [];
  const bytes = Buffer.concat(chunks.map(chunk => chunk[0] === '\\'
    ? Buffer.from([escapes[chunk[1]] ?? parseInt(chunk.slice(1), 8)]) : Buffer.from(chunk)));
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return null; }
}

function stripPrefix(raw, prefix) {
  const p = gitPath(raw.replace(/\t.*$/, ''));
  if (p === '/dev/null' || !p) return null;
  return p.startsWith(prefix) ? p.slice(prefix.length) : p;
}

function finishFile(f) {
  if (!f.path || !f.oldPath) {
    const header = f._header.slice('diff --git '.length);
    const pairs = [];
    for (const match of header.matchAll(/ (?="b\/|b\/)/g)) {
      const a = gitPath(header.slice(0, match.index)), b = gitPath(header.slice(match.index + 1));
      if (a?.startsWith('a/') && b?.startsWith('b/')) pairs.push([a.slice(2), b.slice(2)]);
    }
    const pair = pairs.find(([a, b]) => a === b) ?? (pairs.length === 1 && pairs[0]);
    if (pair) {
      f.oldPath ??= pair[0];
      f.path ??= pair[1];
    }
  }
  if (f.status === 'deleted') f.path = f.oldPath;
  if (f.status === 'added') f.oldPath = null;
  if (f.oldPath === f.path) f.oldPath = null;
  if (!f.path) {
    f.pathError = 'Could not parse the file path in ' + f._header;
    f.path = '(unreadable file path)';
  }
  delete f._header;
}
// For a deleted row, the new-side line it sits in front of. Lets a new-side line range
// like "cache.py:20-30" pick up the lines that were removed inside that range.
export function anchorLines(hunk) {
  const anchors = new Array(hunk.rows.length);
  let next = hunk.newStart + hunk.newLines;
  for (let i = hunk.rows.length - 1; i >= 0; i--) {
    const [type, , newNo] = hunk.rows[i];
    if (type === 'del') anchors[i] = next;
    else { anchors[i] = newNo; next = newNo; }
  }
  return anchors;
}
