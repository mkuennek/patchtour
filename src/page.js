// The whole app as one HTML document. Served as-is, or exported with the data inlined.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { EXPORT_RECORDING_BUDGET } from './model.js';

const SCRIPTS = ['shared.js', 'presentation.js', 'md.js', 'highlight.js', 'code.js', 'layout.js', 'map.js', 'code-reader.js', 'demo.js', 'summary-model.js', 'delta.js', 'summary.js', 'arch-model.js', 'arch.js', 'live-sync.js', 'app.js'];
// Shared tokens and base components first, then each area's own rules.
const STYLES = ['app.css', 'summary.css', 'arch.css', 'delta.css'];
const read = (name) => fs.readFileSync(new URL(`../app/${name}`, import.meta.url), 'utf8');
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// Keep every frame even if the result is large. Recordings are optional, and only travel
// with an export if the actual HTML (including code, frames, and base64) stays in budget.
export function buildExportPage({ data, title }) {
  const page = buildPage({ data, title });
  if (Buffer.byteLength(page) <= EXPORT_RECORDING_BUDGET) return page;
  const media = Object.entries(data.data.media);
  const hasVideo = (m) => m.kind === 'demo' && Object.values(m.recordings ?? {}).some((v) => v?.src);
  if (!media.some(([, m]) => hasVideo(m))) return page;
  const withoutVideo = Object.fromEntries(media.map(([id, m]) => [id, hasVideo(m)
    ? { ...m, recordings: { before: null, after: null }, recordingsOmitted: true } : m]));
  return buildPage({ data: { ...data, data: { ...data.data, media: withoutVideo } }, title });
}

// `data` null: the page fetches /api/data. Otherwise { data, review } is embedded (static export).
export function buildPage({ data, title = 'patchtour' }) {
  const revision = data && createHash('sha256').update(JSON.stringify(data)).digest('hex');
  const boot = data
    ? `<script id="patchtour-data" type="application/json">${JSON.stringify({ ...data, revision }).replace(/</g, '\\u003c')}</script>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${STYLES.map(read).join('\n')}${data ? '' : read('live.css')}
</style>
</head>
<body>
<div id="app"><p class="boot">Loading the review…</p></div>
${boot}
<script>
${(data ? SCRIPTS : ['live.js', ...SCRIPTS]).map(read).join('\n;\n')}
</script>
</body>
</html>
`;
}
