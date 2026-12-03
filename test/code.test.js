import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseDiff } from '../src/diff.js';
import { ensureTrees } from '../src/evidence.js';
import { buildView } from '../src/model.js';
import { buildPage } from '../src/page.js';
import { emptyReview, loadSession, writeJson } from '../src/session.js';

const browser = fs.readFileSync(new URL('../app/code.js', import.meta.url), 'utf8');
const { codeLines, fileBlocks, enclosingBlock, codeRegions, indexCode, codeLocation, translateCodeLine } =
  new Function(`${browser}\nreturn { codeLines, fileBlocks, enclosingBlock, codeRegions, indexCode, codeLocation, translateCodeLine };`)();
const cliPath = fileURLToPath(new URL('../bin/patchtour.js', import.meta.url));
const cli = (...args) => JSON.parse(execFileSync(process.execPath, [cliPath, ...args], { encoding: 'utf8' }));
function snapshot(dir) {
  const { files, code } = loadSession(dir);
  return Object.fromEntries(files.map((f, i) => [f.path, code[i]]));
}

function repoFixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-code-test-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const repo = fs.mkdirSync(path.join(temp, 'repo'), { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' });
  const put = (name, value) => fs.writeFileSync(path.join(repo, name), value);
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.autocrlf', 'false');
  return { temp, repo, git, put };
}

const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}\n`).join('');
const after = before.replace('line 10\n', 'new ten\n');

test('new stores full committed files, skips oversized and binary files with reasons, and exports without a checkout', (t) => {
  const { temp, repo, git, put } = repoFixture(t);
  put('test.txt', before);
  put('deleted.txt', 'removed\n');
  git('add', '-A'); git('commit', '-qm', 'base'); git('switch', '-qc', 'feature');
  put('test.txt', after);
  put('added.js', 'const text = "</script>";\n');
  put('binary.png', Buffer.from([0, 1, 2, 255]));
  put('large.txt', 'x'.repeat(256 * 1024 + 1));
  fs.unlinkSync(path.join(repo, 'deleted.txt'));
  git('add', '-A'); git('commit', '-qm', 'change');
  put('test.txt', 'not part of the recorded commit');
  const dir = path.join(temp, 'session');
  const result = cli('new', '--repo', repo, '--base', 'main', '--head', 'feature', '--dir', dir);
  assert.equal(result.code.stored, 3);
  assert.match(result.code.skipped[0].message, /binary.png: binary file/);
  assert.match(result.code.skipped[1].message, /large.txt: larger than 256 KiB/);
  assert.deepEqual(snapshot(dir), {
    'test.txt': { before, after }, 'deleted.txt': { before: 'removed\n', after: null },
    'added.js': { before: null, after: 'const text = "</script>";\n' }, 'binary.png': null, 'large.txt': null,
  });
  fs.renameSync(repo, path.join(temp, 'offline'));
  const view = buildView(loadSession(dir), 'static');
  const html = buildPage({ data: { data: view, review: emptyReview() } });
  const inline = JSON.parse(html.match(/id="patchtour-data"[^>]*>(.*?)<\/script>/s)[1]);
  assert.deepEqual(inline.data.files.find((f) => f.path === 'added.js').code, snapshot(dir)['added.js']);
  assert.equal(inline.data.files.find((f) => f.path === 'test.txt').code.before, before);
});

test('code rebuilds the worktree session from recorded base and patch, including renamed, deleted and untracked files', (t) => {
  const { temp, repo, git, put } = repoFixture(t);
  git('config', 'diff.noprefix', 'true');
  git('config', 'diff.suppressBlankEmpty', 'true');
  git('config', 'diff.label.textconv', 'git hash-object');
  put('.gitattributes', 'test.txt diff=label\n');
  put('test.txt', before);
  put('deleted.txt', 'removed\n');
  put('rename.txt', 'moved\n');
  git('add', '-A'); git('commit', '-qm', 'base');
  put('test.txt', after);
  git('mv', 'rename.txt', 'moved.txt');
  put('added file.txt', 'untracked');
  fs.unlinkSync(path.join(repo, 'deleted.txt'));
  const dir = path.join(temp, 'session');
  cli('new', '--repo', repo, '--base', 'main', '--dir', dir);
  const original = fs.readFileSync(path.join(dir, 'code.json'));
  const want = {
    'test.txt': { before, after }, 'deleted.txt': { before: 'removed\n', after: null },
    'moved.txt': { before: 'moved\n', after: 'moved\n' }, 'added file.txt': { before: null, after: 'untracked' },
  };
  assert.deepEqual(snapshot(dir), want);
  put('test.txt', 'later checkout content\n');
  put('added file.txt', 'also later\n');
  put('deleted.txt', 'restored later\n');
  const status = git('status', '--porcelain');
  fs.unlinkSync(path.join(dir, 'code.json'));
  assert.deepEqual(cli('code', dir), { stored: 4, skipped: [] });
  assert.deepEqual(fs.readFileSync(path.join(dir, 'code.json')), original);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['code.json', 'diff.patch', 'map.json', 'skeleton.json']);
  assert.equal(git('status', '--porcelain'), status);
  assert.equal(fs.readFileSync(path.join(repo, 'test.txt'), 'utf8'), 'later checkout content\n');
  const trees = ensureTrees(dir);
  for (const [name, versions] of Object.entries(want)) for (const side of ['before', 'after']) {
    const file = path.join(trees[side], side === 'before' && name === 'moved.txt' ? 'rename.txt' : name);
    assert.equal(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null, versions[side]);
  }
});

test('check warns and the classic rows remain when stored code is missing or mismatched', (t) => {
  const { temp, repo, git, put } = repoFixture(t);
  put('test.txt', before); git('add', '.'); git('commit', '-qm', 'base'); put('test.txt', after);
  const dir = path.join(temp, 'session');
  cli('new', '--repo', repo, '--dir', dir);
  const code = path.join(dir, 'code.json');
  writeJson(path.join(dir, 'map.json'), {
    title: 'Line ten', why: 'The tenth label changes.',
    intents: [{ id: 'tenth', title: 'Update the tenth label', before: 'The original label', after: 'The replacement label',
      changes: [{ id: 'label', title: 'New tenth label', note: 'The tenth label changes.', refs: ['test.txt:10'] }] }],
    system: { name: 'Labels', description: 'Lists labels', containers: [{ id: 'list', name: 'List', technology: 'Text', description: 'Stores labels', components: [{ id: 'labels', name: 'Labels', description: 'The labels', status: 'changed', files: ['test.txt'] }] }] },
  });
  const saved = buildView(loadSession(dir)).files[0];
  assert.ok(indexCode(saved, 0));
  fs.unlinkSync(code);
  const checked = cli('check', dir, '--json');
  assert.equal(checked.ok, true);
  assert.match(checked.warnings.find((w) => w.where === 'code.json').message, /stored code is missing.*showing diff hunks/);
  const fallback = buildView(loadSession(dir)).files[0];
  assert.equal(indexCode(fallback, 0), null);
  assert.deepEqual(fallback.hunks, saved.hunks);
  writeJson(code, { version: 1, files: [{ path: 'test.txt', before, after: before }] });
  assert.equal(buildView(loadSession(dir)).files[0].code, null);
  assert.match(cli('check', dir, '--json').warnings.find((w) => w.where === 'code.json').message, /does not match the diff/);
  // A command writing to an agent's pipe must drain its output before exiting.
  const reason = 'x'.repeat(512 * 1024);
  writeJson(code, { version: 1, files: [{ path: 'test.txt', reason }] });
  assert.ok(cli('check', dir, '--json').warnings.some(w => w.message.includes(reason)));
});

const edited = `diff --git a/a.js b/a.js
--- a/a.js
+++ b/a.js
@@ -2,7 +2,6 @@
 keep
-old A
-old B
+new A
+new B
 keep
-cut A
-cut B
+new C
 keep
@@ -80,3 +79,4 @@
 keep
+insert
 keep
 keep
@@ -100,2 +99,0 @@
-tail A
-tail B
`;

test('indexes diff context and edit rows on both sides and maps unchanged lines between hunks', () => {
  const file = parseDiff(edited)[0];
  // The first edit is two lines replaced by two, then two replaced by one.
  const model = indexCode({ ...file, code: { before: before.repeat(5), after: after.repeat(5) } }, 4);
  const replaced = model.rows.get('4:0:2');
  assert.deepEqual([replaced.before, replaced.after], [4, null]);
  assert.deepEqual(codeLocation(replaced, 'after'), { line: 4, gap: false });
  assert.equal(model.after.at.get(3).key, '4:0:3');
  assert.equal(model.before.at.get(2).key, model.after.at.get(2).key);
  assert.equal(translateCodeLine(model, 40, 'before'), 39);
  assert.equal(translateCodeLine(model, 39, 'after'), 40);
});

test('only removals get an exact Now insertion point, including zero-length ranges at EOF', () => {
  const model = indexCode({ ...parseDiff(edited)[0], code: { before: before.repeat(5), after: after.repeat(5) } }, 4);
  assert.deepEqual(model.before.gaps.get(81), ['4:1:1']);
  assert.deepEqual(codeLocation(model.rows.get('4:1:1'), 'before'), { line: 81, gap: true });
  assert.equal(model.after.gaps.has(3), false, 'replacement is marked on its existing lines');
  assert.deepEqual(model.after.gaps.get(100), ['4:2:0', '4:2:1']);
  assert.deepEqual(codeLocation(model.rows.get('4:2:1'), 'after'), { line: 100, gap: true });
});

for (const [name, source, line, expected] of [
  ['mod.py', ['@traced', 'def run(', '    data,', '):', '    if data:', '        handle(data)', '# comment', '    return data', '', 'def other():', '    pass'], 6, [1, 8, 'def run']],
  ['mod.js', ['export function run({ data }) {', '  if (data) {', '    const opts = { size: 2 };', '    return send(opts);', '  }', '  return null;', '}', '', 'function other() {}'], 3, [1, 7, 'run']],
  ['view.js', ['function createView({ button }) {', '  const markup = `example {', '    unfinished brace } }`;', '  button.addEventListener("click", () => {', '    show(markup);', '  });', '}', '', 'function other() {}'], 5, [1, 7, 'createView']],
  ['ci.yml', ['name: CI', '', 'jobs:', '  first:', '    steps:', '', '      - run: build', '', '  second:', '    steps:', '      - run: test'], 7, [4, 7, 'first']],
  ['Thing.cs', ['class Thing', '{', '    private int Read(bool flag)', '    {', '        if (flag) { return 1; }', '        return 0; // }', '    }', '}', 'class Other {}'], 5, [3, 7, 'private int Read(bool flag)']],
]) test(`enclosing block for ${name} keeps nested control flow inside its declaration`, () => {
  const blocks = fileBlocks(source, name);
  const block = enclosingBlock(blocks, line, source.length);
  assert.deepEqual([block.from, block.to, block.name], expected);
  assert.ok(blocks.length >= 2);
  assert.deepEqual(codeRegions({ lines: source, blocks }, [line]).map(({ from, to }) => [from, to]), [[block.from, block.to]]);
});

test('a changed blank between functions does not merge them into a single region', () => {
  const lines = codeLines('def first():\n    pass\n\ndef second():\n    pass\n');
  const blocks = fileBlocks(lines, 'two.py');
  const regions = codeRegions({ lines, blocks }, [2, 3, 4], { anchor: 4 });
  assert.deepEqual(regions.map(({ from, to }) => [from, to]), [[1, 2], [3, 3], [4, 5]]);
});

test('the marked member opens complete even when another edit opens an overlapping parent block', () => {
  const lines = codeLines(`class Example {\n${'  // fill\n'.repeat(39)}  method() {\n${'    work();\n'.repeat(49)}  }\n}\n`);
  const side = { lines, blocks: fileBlocks(lines, 'example.js') };
  const regions = codeRegions(side, [3, 50], { anchor: 50, focusFirst: true });
  assert.deepEqual(regions.map(({ from, to }) => [from, to]), [[41, 91], [1, 40], [92, 92]]);
});

test('long blocks window around distant edits; expansion and whole file reveal the rest', () => {
  const lines = codeLines(`function long() {\n${'  calculate();\n'.repeat(300)}}\n`);
  const side = { lines, blocks: fileBlocks(lines, 'long.js') };
  const edits = [3, 240];
  const regions = codeRegions(side, edits, { anchor: 241 });
  assert.equal(regions.length, 2);
  assert.ok(regions.every((r) => r.to - r.from + 1 <= 80));
  assert.deepEqual(regions.map((r) => edits.some((n) => n >= r.from && n <= r.to)), [true, true]);
  const last = regions.at(-1);
  assert.ok(last.from < 241 && last.to >= 241);
  const bigger = codeRegions(side, edits, { anchor: 241, expanded: { [last.key]: { above: 80 } } });
  assert.equal(bigger.at(-1).from, last.from - 80);
  assert.deepEqual(codeRegions(side, edits, { whole: true }), [{ from: 1, to: 302 }]);
});

const { wordDiffRanges, hunkInlineDiffs, editInlineDiffs, replacementBlockAt, diffWindowSlices, subtractRuns } =
  new Function(`${browser}\nreturn { wordDiffRanges, hunkInlineDiffs, editInlineDiffs, replacementBlockAt, diffWindowSlices, subtractRuns };`)();
const { highlightLine, computeHighlightStates } = new Function(['md', 'highlight'].map((name) =>
  fs.readFileSync(new URL(`../app/${name}.js`, import.meta.url), 'utf8')).join('\n') + '\nreturn { highlightLine, computeHighlightStates };')();
const span = (start, end) => ({ start, end });

test('word changes preserve shared identifiers, operator characters and whitespace', () => {
  assert.deepEqual(wordDiffRanges('a >= b', 'a > b'), { before: [span(3, 4)], after: [] });
  assert.deepEqual(wordDiffRanges('call($old, x)', 'call(new_arg, x)'), { before: [span(5, 9)], after: [span(5, 12)] });
  assert.deepEqual(wordDiffRanges('x < y', 'x <= y'), { before: [], after: [span(3, 4)] });
  assert.deepEqual(wordDiffRanges('x', 'x'), { before: [], after: [] });
});

test('rewrites with only punctuation, indentation or a small shared token are suppressed', () => {
  for (const [a, b] of [['  old(a);', '  write(b);'], ['return_name(z)', 'another_method(z)'], ['', 'fresh()']]) {
    assert.equal(wordDiffRanges(a, b), null);
  }
});

test('long lines and punctuation-heavy lines use bounded common edges', () => {
  for (const prefix of ['identifier '.repeat(80), 'x+'.repeat(116)]) {
    assert.deepEqual(wordDiffRanges(prefix + 'old()', prefix + 'new()'), {
      before: [span(prefix.length, prefix.length + 3)], after: [span(prefix.length, prefix.length + 3)],
    });
  }
  assert.equal(wordDiffRanges('a'.repeat(1000), 'b'.repeat(1000)), null);
});

const oldCalls = ['send(first)', 'save(first)'];
const newCalls = ['send(next)', 'save(next)'];
function replacementRows(oldLines, newLines) {
  return [...oldLines.map((line, i) => ['del', i + 1, null, line]),
    ...newLines.map((line, i) => ['add', null, i + 1, line])];
}

test('replacement blocks align in order and skip inserted or removed lines', () => {
  for (const [oldLines, newLines, expected] of [
    [oldCalls, newCalls, [0, 1, 2, 3]],
    [oldCalls, [newCalls[0], 'log(first)', newCalls[1]], [0, 1, 2, 4]],
    [[oldCalls[0], 'log(next)', oldCalls[1]], newCalls, [0, 2, 3, 4]],
  ]) {
    const rows = replacementRows(oldLines, newLines);
    const ranges = hunkInlineDiffs(rows);
    assert.deepEqual([...ranges.keys()].sort(), expected);
    for (const [i, marks] of ranges) assert.deepEqual(marks, [span(5, rows[i][0] === 'del' ? 10 : 9)]);
  }
  assert.equal(hunkInlineDiffs([['del', 1, null, oldCalls[0]], ['ctx', 2, 1, ''], ['add', null, 2, newCalls[0]]]).size, 0);
});

test('source views share cached ranges keyed by each side’s one-based line numbers', () => {
  const newer = ['audit()', ...newCalls];
  const rows = replacementRows(oldCalls, newer);
  const model = indexCode({ path: 'calls.js', code: { before: oldCalls.join('\n'), after: newer.join('\n') },
    hunks: [{ oldStart: 1, newStart: 1, rows }] }, 0);
  const result = editInlineDiffs(model);
  assert.equal(result, editInlineDiffs(model));
  assert.deepEqual([...result.before], [[1, [span(5, 10)]], [2, [span(5, 10)]]]);
  assert.deepEqual([...result.after], [[2, [span(5, 9)]], [3, [span(5, 9)]]]);
});

test('marks across syntax boundaries stay nested and source characters are escaped once', () => {
  const line = 'return "<&>"';
  const mark = (s) => `<mark class="diff-word">${s}</mark>`;
  assert.equal(highlightLine(line, 'slash', [span(2, 10)]),
    `<span class="t-key">re${mark('turn')}</span>${mark(' ')}<span class="t-str">${mark('&quot;&lt;&amp;')}&gt;&quot;</span>`);
  assert.equal(highlightLine(line, 'slash', [span(8, 9)]),
    `<span class="t-key">return</span> <span class="t-str">&quot;${mark('&lt;')}&amp;&gt;&quot;</span>`);
  assert.equal(highlightLine(line, 'plain', [span(7, 12)]), 'return ' + mark('&quot;&lt;&amp;&gt;&quot;'));
  assert.equal(highlightLine(line, 'slash', []), highlightLine(line, 'slash'));
});

test('extended syntax highlighting covers TypeScript types, JSX/HTML tags, CSS selectors and YAML keys', () => {
  const ts = highlightLine('function load(id: string): Promise<UserRecord> {', 'ts');
  assert.match(ts, /<span class="t-key">function<\/span>/);
  assert.match(ts, /<span class="t-type">string<\/span>/);
  assert.match(ts, /<span class="t-type">Promise<\/span>/);
  assert.match(ts, /<span class="t-type">UserRecord<\/span>/);

  const tsx = highlightLine('const items: Array<string> = <Button kind="primary">Save</Button>;', 'tsx');
  assert.match(tsx, /<span class="t-type">Array<\/span>&lt;<span class="t-type">string<\/span>&gt;/);
  assert.match(tsx, /&lt;<span class="t-tag">Button<\/span>/);
  assert.match(tsx, /&lt;\/<span class="t-tag">Button<\/span>&gt;/);

  const html = highlightLine('<section class="card" aria-label="Sum"><!-- note --></section>', 'markup');
  assert.match(html, /&lt;<span class="t-tag">section<\/span> <span class="t-type">class<\/span>=<span class="t-str">&quot;card&quot;<\/span>/);
  assert.match(html, /<span class="t-com">&lt;!-- note --&gt;<\/span>/);
  assert.match(html, /&lt;\/<span class="t-tag">section<\/span>&gt;/);

  const css = highlightLine('.card:hover { color: #3b5bdb; padding: 12px; --gap: 8px; }', 'css');
  assert.match(css, /<span class="t-tag">\.card<\/span><span class="t-tag">:hover<\/span>/);
  assert.match(css, /<span class="t-type">color<\/span>: <span class="t-num">#3b5bdb<\/span>/);
  assert.match(css, /<span class="t-type">--gap<\/span>: <span class="t-num">8px<\/span>/);

  const yaml = highlightLine('  - deploy_env: "prod" # live', 'yaml', [span(17, 21)]);
  assert.match(yaml, /  - <span class="t-tag">deploy_env<\/span>: <span class="t-str">&quot;<mark class="diff-word">prod<\/mark>&quot;<\/span> <span class="t-com"># live<\/span>/);
});

test('large replacement blocks (~150 del + ~150 add) preserve paired deletions in Diff mode', () => {
  const oldLines = Array.from({ length: 150 }, (_, i) => `old_line_${i + 1}();`);
  const newLines = Array.from({ length: 150 }, (_, i) => `new_line_${i + 1}();`);
  const rows = [['ctx', 1, 1, 'before()'], ...replacementRows(oldLines, newLines), ['ctx', 152, 152, 'after()']];
  // Block is del: 1..150, add: 151..300
  const block = replacementBlockAt(rows, 156);
  assert.deepEqual(block, { delStart: 1, delEnd: 150, addStart: 151, addEnd: 300, delCount: 150, addCount: 150 });
  // Focused finding anchored at add offset 5 (row 156): keeps paired deletion row 6 AND anchor row 156 within 80 rows.
  const focused = diffWindowSlices(rows, { from: 0, to: rows.length - 1 }, { anchor: 156, focused: true });
  assert.equal(focused.length, 2);
  assert.equal(focused[0].side, 'del');
  assert.ok(focused[0].from <= 6 && focused[0].to >= 6, 'includes paired deletion row 6');
  assert.equal(focused[1].side, 'add');
  assert.ok(focused[1].from <= 156 && focused[1].to >= 156, 'includes anchored addition row 156');
  assert.ok((focused[0].to - focused[0].from + 1) + (focused[1].to - focused[1].from + 1) <= 80);
  // Anchor near end of 150-line rewrite (add offset 140 -> row 291): includes paired deletion row 141.
  const tail = diffWindowSlices(rows, { from: 0, to: rows.length - 1 }, { anchor: 291, focused: true });
  assert.equal(tail.length, 2);
  assert.ok(tail[0].from <= 141 && tail[0].to >= 141, 'includes paired deletion row 141');
  assert.ok(tail[1].from <= 291 && tail[1].to >= 291, 'includes anchored addition row 291');
  // Unanchored large hunk opens with both paired deletions and additions (not 80 deletions and 0 additions).
  const unanchored = diffWindowSlices(rows, { from: 0, to: rows.length - 1 });
  assert.equal(unanchored.length, 2);
  assert.equal(unanchored[0].side, 'del');
  assert.equal(unanchored[1].side, 'add');
  assert.equal(unanchored[1].from, 151);
  // Expanding merges the slices once they meet, and whole returns the entire hunk.
  const expanded = diffWindowSlices(rows, { from: 0, to: rows.length - 1 }, {
    anchor: 156, focused: true, expanded: { 'del:1': { below: 160 }, 'add:151': { above: 160 } },
  });
  assert.equal(expanded.length, 1);
  assert.deepEqual(diffWindowSlices(rows, { from: 0, to: rows.length - 1 }, { whole: true }).map((s) => [s.from, s.to]), [[0, 301]]);
  // subtractRuns removes rendered slices without duplicating rows.
  const rest = subtractRuns({ file: 0, hunk: 0, from: 0, to: 301 }, focused);
  const covered = [...focused, ...rest].reduce((n, r) => n + r.to - r.from + 1, 0);
  assert.equal(covered, 302);
});

test('highlight states enter each line, skip quoted and commented delimiters, and resume after closing', () => {
  for (const [lang, opener, closer, state, kind, ignored] of [
    ...['slash', 'ts', 'jsx', 'tsx', 'css'].map(lang => [lang, '/*', '*/', 'block-comment', 'com', '"/*" // /*']),
    ['markup', '<!--', '-->', 'html-comment', 'com', '<a title="<!--">'],
    ['tsx', '`', '`', 'template', 'str', '"`" // `'],
    ['hash', '"""', '"""', 'py-triple-double', 'str', '\'"""\' # """'],
    ['hash', "'''", "'''", 'py-triple-single', 'str', '"\'\'\'" # \'\'\''],
  ]) {
    const close = 'x<&' + closer;
    const lines = [ignored, opener + 'same line' + closer, opener, '', close + ' ' + opener, close + ' return', 'done'];
    assert.deepEqual(computeHighlightStates(lines, lang), [null, null, null, state, state, state, null], lang);
    const escaped = highlightLine(close.slice(3), 'text');
    assert.equal(highlightLine(lines[5], lang, [span(1, 3)], state),
      '<span class="t-' + kind + '">x<mark class="diff-word">&lt;&amp;</mark>' + escaped + '</span>' + highlightLine(' return', lang));
  }
  assert.deepEqual(computeHighlightStates(['`a', 'escaped \\`', 'closed \\\\`', 'done'], 'slash'), [null, 'template', 'template', null]);
  assert.deepEqual(computeHighlightStates(['const s = `outer ${"`"} still', 'inside template', 'end`', 'const x = 1;'], 'slash'), [null, 'template', 'template', null]);
  assert.deepEqual(computeHighlightStates(['const s = `outer ${`nested`} still', 'inside template`', 'after'], 'ts'), [null, 'template', null]);
  const pyOpen = highlightLine('s = """a " if True', 'hash');
  assert.match(pyOpen, /<span class="t-str">&quot;&quot;&quot;a &quot; if True<\/span>/);
  assert.doesNotMatch(pyOpen, /t-key/);
  for (const lang of ['text', 'data', 'yaml', 'dash']) assert.deepEqual(computeHighlightStates(['/*', 'x'], lang), [null, null]);
});
