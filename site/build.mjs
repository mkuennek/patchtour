#!/usr/bin/env node
// Assemble the static GitHub Pages output in _site/ from site/, docs/shots/, and exported demos.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const siteSrc = path.join(repoRoot, 'site');
const outDir = path.resolve(process.argv[2] ?? path.join(repoRoot, '_site'));
const cliBin = path.join(repoRoot, 'bin', 'patchtour.js');

const STATIC_FILES = ['index.html', 'docs.html', 'styles.css', 'site.js', 'favicon.svg'];

const DEMOS = [
  {
    session: 'eval/blind-study/09',
    output: 'demo/p-queue.html',
    label: 'Live sample · p-queue (MIT)',
    otherHref: 'click.html',
    otherLabel: 'Try Click sample',
  },
  {
    session: 'eval/blind-study/01',
    output: 'demo/click.html',
    label: 'Live sample · Click (BSD-3-Clause)',
    otherHref: 'p-queue.html',
    otherLabel: 'Try p-queue sample',
  },
];

function injectDemoBar(html, demo) {
  const barCss = `<style id="site-demo-bar-style">
body { display: flex; flex-direction: column; height: 100dvh; }
#app { flex: 1 1 auto; height: auto; min-height: 0; }
.site-demo-bar { flex: none; display: flex; align-items: center; gap: 12px; min-height: 36px; padding: 6px 16px; background: var(--sunk); border-bottom: 1px solid var(--rule); font: 500 13px/1.3 var(--body); color: var(--muted); }
.site-demo-bar a { color: var(--ink); text-decoration: none; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; padding: 2px 6px; margin: -2px -6px; border-radius: var(--r-sm); }
.site-demo-bar a:hover { color: var(--accent); background: var(--surface); }
.site-demo-bar .demo-back { color: var(--accent); }
.site-demo-bar .demo-sep { color: var(--rule-strong); user-select: none; }
.site-demo-bar .demo-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.site-demo-bar .demo-links { margin-left: auto; display: inline-flex; align-items: center; gap: 14px; flex: none; }
@media (max-width: 640px) { .site-demo-bar .demo-label, .site-demo-bar .demo-sep { display: none; } }
@media print { .site-demo-bar { display: none; } }
</style>`;
  const barHtml = `<nav class="site-demo-bar" aria-label="Patchtour site navigation">
  <a class="demo-back" href="../index.html#demos">← Back to Patchtour</a>
  <span class="demo-sep" aria-hidden="true">·</span>
  <span class="demo-label">${demo.label}</span>
  <span class="demo-links">
    <a href="${demo.otherHref}">${demo.otherLabel}</a>
    <a href="../docs.html">Docs</a>
  </span>
</nav>`;
  const withCss = html.replace('</head>', `${barCss}\n</head>`);
  const withBar = withCss.replace('<div id="app">', `${barHtml}\n<div id="app">`);
  if (withCss === html || withBar === withCss) {
    throw new Error(`Could not inject site navigation bar into ${demo.output}`);
  }
  return withBar;
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'shots'), { recursive: true });
fs.mkdirSync(path.join(outDir, 'demo'), { recursive: true });

for (const file of STATIC_FILES) {
  const from = path.join(siteSrc, file);
  if (!fs.existsSync(from)) {
    throw new Error(`Missing site source file: ${path.relative(repoRoot, from)}`);
  }
  fs.copyFileSync(from, path.join(outDir, file));
}

const shotsSrc = path.join(repoRoot, 'docs', 'shots');
for (const entry of fs.readdirSync(shotsSrc)) {
  if (!entry.endsWith('.png')) continue;
  fs.copyFileSync(path.join(shotsSrc, entry), path.join(outDir, 'shots', entry));
}

for (const demo of DEMOS) {
  const sessionPath = path.join(repoRoot, demo.session);
  const destPath = path.join(outDir, demo.output);
  execFileSync(process.execPath, [cliBin, 'export', sessionPath, '-o', destPath], {
    cwd: repoRoot,
    stdio: 'pipe',
  });
  const exported = fs.readFileSync(destPath, 'utf8');
  fs.writeFileSync(destPath, injectDemoBar(exported, demo));
}

fs.writeFileSync(path.join(outDir, '.nojekyll'), '');

// Verify local href/src targets in built HTML files exist in outDir.
const htmlFiles = ['index.html', 'docs.html'];
const errors = [];
for (const file of htmlFiles) {
  const html = fs.readFileSync(path.join(outDir, file), 'utf8');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const attrRe = /\b(?:href|src)="([^"]+)"/g;
  for (const [, rawTarget] of html.matchAll(attrRe)) {
    if (/^(?:https?:|mailto:|data:|javascript:)/i.test(rawTarget)) continue;
    if (rawTarget === './' || rawTarget === '.') continue;
    if (rawTarget.startsWith('#')) {
      const frag = rawTarget.slice(1);
      if (frag && !ids.has(frag)) {
        errors.push(`${file}: broken anchor ${rawTarget}`);
      }
      continue;
    }
    const [relPath, frag] = rawTarget.split('#');
    const resolved = path.join(outDir, relPath);
    if (!fs.existsSync(resolved)) {
      errors.push(`${file}: missing asset ${rawTarget}`);
      continue;
    }
    if (frag && relPath.endsWith('.html')) {
      const targetHtml = fs.readFileSync(resolved, 'utf8');
      const targetIds = new Set([...targetHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
      if (!targetIds.has(frag)) {
        errors.push(`${file}: broken cross-page anchor ${rawTarget}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error('Site verification failed:');
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

const totalBytes = (dir) => {
  let sum = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    sum += entry.isDirectory() ? totalBytes(p) : fs.statSync(p).size;
  }
  return sum;
};

const mb = (totalBytes(outDir) / (1024 * 1024)).toFixed(2);
console.log(`Built GitHub Pages site in ${path.relative(repoRoot, outDir)} (${mb} MiB, all local links verified).`);
