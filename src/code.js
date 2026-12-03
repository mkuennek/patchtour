// A portable snapshot of just the changed files. Worktree sessions replay the patch,
// not whatever happens to be checked out when the reviewer asks for surrounding code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDiff } from './diff.js';
import { applyCapturedPatch, git } from './git.js';
import { paths, writeJson } from './session.js';

const LIMIT = 256 * 1024;
const TOO_LARGE = 'larger than 256 KiB';
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const safePath = (p) => typeof p === 'string' && !path.isAbsolute(p) && p.split('/').every((part) => part && !['.', '..', '.git'].includes(part.toLowerCase()));
const issue = (file, reason) => ({ where: 'code.json', message: `${file}: ${reason}; showing diff hunks instead` });

function blobs(repo, sha) {
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(sha)) throw new Error('skeleton.json must name a full commit SHA');
  const list = git(repo, ['ls-tree', '-rlz', sha]).split('\0').filter(Boolean);
  return new Map(list.map((entry) => {
    const at = entry.indexOf('\t');
    const [mode, , oid, size] = entry.slice(0, at).split(/\s+/);
    return [entry.slice(at + 1), { mode, oid, size: Number(size) }];
  }));
}

function asText(bytes) {
  if (bytes.length > LIMIT) throw new Error(TOO_LARGE);
  if (bytes.includes(0)) throw new Error('binary file');
  try { return utf8.decode(bytes); } catch { throw new Error('not UTF-8 text'); }
}

function snapshot(p, skeleton, patch, files) {
  const { root, includesWorktree, baseSha, headSha } = skeleton;
  const base = blobs(root, baseSha);
  const head = includesWorktree ? null : blobs(root, headSha);
  const sections = patch.split(/(?=^diff --git )/m).filter((part) => part.startsWith('diff --git '));
  const read = (tree, name) => {
    const entry = tree.get(name);
    if (!entry) throw new Error('path missing at the recorded commit');
    if (!/^100[0-7]{3}$/.test(entry.mode)) throw new Error('not a regular file');
    if (entry.size > LIMIT) throw new Error(TOO_LARGE);
    return asText(git(root, ['cat-file', 'blob', entry.oid], { encoding: null }));
  };
  const recorded = files.map((file, i) => {
    const old = file.oldPath ?? file.path;
    try {
      if (file.binary) throw new Error('binary file');
      if (!safePath(old) || !safePath(file.path)) throw new Error('unsupported file path');
      const before = file.status === 'added' ? null : read(base, old);
      let after = null;
      if (file.status !== 'deleted' || includesWorktree) {
        if (head) after = read(head, file.path);
        else {
          const section = sections[i];
          if (!section) throw new Error('missing patch for this file');
          const header = section.split(/^@@ /m, 1)[0];
          if (/^(?:new file mode|new mode) (?!100[0-7]{3}$)/m.test(header)) throw new Error('not a regular file');
          // Stage each file alone so binary/oversized neighbours and renames don't
          // interfere. Nothing is extracted from the checkout, including symlinks.
          const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-code-'));
          try {
            const tree = fs.mkdirSync(path.join(scratch, 'tree'), { recursive: true });
            if (before !== null) {
              const start = path.join(tree, old);
              fs.mkdirSync(path.dirname(start), { recursive: true });
              fs.writeFileSync(start, before, { mode: base.get(old).mode === '100755' ? 0o755 : 0o644 });
            }
            try { applyCapturedPatch(tree, section); } catch { throw new Error('captured patch did not apply to the recorded base'); }
            if (file.status !== 'deleted') {
              const end = path.join(tree, file.path);
              const stats = fs.lstatSync(end);
              if (!stats.isFile()) throw new Error('not a regular file');
              if (stats.size > LIMIT) throw new Error(TOO_LARGE);
              after = asText(fs.readFileSync(end));
            }
          } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
        }
      }
      if (!matchesRows(file, { before, after })) throw new Error('stored code does not match the diff');
      return { path: file.path, before, after };
    } catch (err) {
      return { path: file.path, reason: err.message };
    }
  });
  writeJson(p.code, { version: 1, files: recorded });
  return { stored: recorded.filter((f) => !f.reason).length, skipped: recorded.filter((f) => f.reason).map((f) => issue(f.path, f.reason)) };
}

export function captureCode(dir) {
  const p = paths(dir);
  const skeleton = JSON.parse(fs.readFileSync(p.skeleton, 'utf8'));
  const patch = fs.readFileSync(p.patch, 'utf8');
  return snapshot(p, skeleton, patch, parseDiff(patch));
}

function matchesRows(file, { before, after }) {
  const old = before?.split('\n'), now = after?.split('\n');
  return file.hunks.every((h) => h.rows.every(([, a, b, text]) =>
    (a === null || old?.[a - 1] === text) && (b === null || now?.[b - 1] === text)));
}

export function readCode(p, files) {
  const codeProblems = [];
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(p.code, 'utf8'));
    if (saved.version !== 1 || !Array.isArray(saved.files)) throw new Error('invalid snapshot');
  } catch (err) {
    codeProblems.push({ where: 'code.json', message: `${err.code === 'ENOENT' ? 'stored code is missing' : 'could not read stored code'}; showing diff hunks instead. Rebuild with \`patchtour code <session>\`.` });
    return { code: [], codeProblems };
  }
  const entries = new Map(saved.files.filter((f) => typeof f?.path === 'string').map((f) => [f.path, f]));
  const code = files.map((file) => {
    const f = entries.get(file.path);
    if (f && !f.reason && (file.status === 'added' ? f.before === null : typeof f.before === 'string')
      && (file.status === 'deleted' ? f.after === null : typeof f.after === 'string')) {
      if (matchesRows(file, f)) return { before: f.before, after: f.after };
      codeProblems.push(issue(file.path, 'stored code does not match the diff; rebuild with `patchtour code <session>`'));
    } else codeProblems.push(issue(file.path, typeof f?.reason === 'string' ? f.reason : 'stored code is missing; rebuild with `patchtour code <session>`'));
    return null;
  });
  return { code, codeProblems };
}
