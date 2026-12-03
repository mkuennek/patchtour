// Capture the change under review from a git repository.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// The parser and git apply consume this patch. Keep the machine format stable even
// when the user's interactive diff has custom prefixes or a text conversion filter.
const DIFF_ARGS = [
  '-c', 'core.quotepath=off', '-c', 'diff.suppressBlankEmpty=false',
  'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/',
  '--full-index', '-M', '-U3',
];

export function git(repo, args, { allowFail = false, okCodes = [0], encoding = 'utf8' } = {}) {
  try {
    return execFileSync('git', args, { cwd: repo, encoding, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    if (okCodes.includes(err.status)) return err.stdout ?? '';
    if (allowFail) return null;
    const detail = (err.stderr || err.message || '').toString().trim();
    throw new Error(`git ${args.join(' ')} failed: ${detail}`);
  }
}

// Outside any repository (including one above the scratch directory),
// git apply works like patch(1) on the directory it runs in.
export function applyCapturedPatch(dir, patch) {
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(dir) };
  delete env.GIT_DIR; delete env.GIT_WORK_TREE; delete env.GIT_INDEX_FILE;
  execFileSync('git', ['apply', '--whitespace=nowarn', '-'], { cwd: dir, env, input: patch, stdio: ['pipe', 'ignore', 'pipe'] });
}

export function repoRoot(dir) {
  const out = git(dir, ['rev-parse', '--show-toplevel'], { allowFail: true });
  if (out === null) throw new Error(`${dir} is not inside a git repository`);
  return out.trim();
}

function resolves(repo, ref) {
  return git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { allowFail: true }) !== null;
}

export function detectBase(repo) {
  const candidates = [];
  const originHead = git(repo, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { allowFail: true });
  if (originHead) candidates.push(originHead.trim());
  candidates.push('main', 'master', 'develop', 'trunk');
  return candidates.find((ref) => resolves(repo, ref)) ?? null;
}

// Returns { patch, base, head, baseSha, headSha, branch, commits, includesWorktree }.
export function captureChange({ repo, base, head, excludeDir }) {
  const root = repoRoot(repo);
  const baseRef = base ?? detectBase(root);
  if (!baseRef) throw new Error('could not detect a base branch; pass --base <ref>');
  if (!resolves(root, baseRef)) throw new Error(`base ref "${baseRef}" does not exist`);
  if (head && !resolves(root, head)) throw new Error(`head ref "${head}" does not exist`);

  const tip = head ?? 'HEAD';
  const mergeBase = (git(root, ['merge-base', baseRef, tip], { allowFail: true }) ?? git(root, ['rev-parse', baseRef])).trim();
  const branch = (git(root, ['rev-parse', '--abbrev-ref', tip], { allowFail: true }) ?? tip).trim();

  // An explicitly located session can be inside the checkout and outside .patchtour.
  const rel = excludeDir && path.relative(root, excludeDir);
  const scope = rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
    ? ['--', `:(exclude,literal)${rel.split(path.sep).join('/')}`] : [];
  let patch;
  if (head) {
    patch = git(root, [...DIFF_ARGS, mergeBase, head, ...scope]);
  } else {
    patch = git(root, [...DIFF_ARGS, mergeBase, ...scope]);
    const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z', ...scope]).split('\0').filter(Boolean);
    for (const file of untracked) {
      // Skip nested repositories, directories and dangling symlinks.
      if (!fs.statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile()) continue;
      // --no-index exits 1 when the files differ, which is always the case here.
      patch += git(root, [...DIFF_ARGS, '--no-index', '--', '/dev/null', file], { okCodes: [0, 1] });
    }
  }

  const log = git(root, ['log', '--format=%h%x09%s', `${mergeBase}..${tip}`]);
  const commits = log.split('\n').filter(Boolean).map((l) => {
    const [sha, ...rest] = l.split('\t');
    return { sha, subject: rest.join('\t') };
  });

  return {
    root,
    patch,
    base: baseRef,
    head: head ?? null,
    baseSha: mergeBase,
    headSha: git(root, ['rev-parse', tip]).trim(),
    branch: branch === 'HEAD' ? git(root, ['rev-parse', '--short', tip]).trim() : branch,
    commits,
    includesWorktree: !head,
  };
}

// Keep session directories out of `git status` without touching tracked files.
export function ignoreLocally(root, entry) {
  if (git(root, ['check-ignore', '-q', entry], { allowFail: true }) !== null) return;
  const exclude = path.resolve(root, git(root, ['rev-parse', '--git-path', 'info/exclude']).trim());
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  const current = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
  fs.writeFileSync(exclude, `${current}${current && !current.endsWith('\n') ? '\n' : ''}${entry}\n`);
}
