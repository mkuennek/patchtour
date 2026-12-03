import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { pipeline, Transform } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

import { describeLiveTarget, matchLiveTarget } from '../app/live-match.js';

const source = fs.readFileSync(new URL('../app/live-bridge.js', import.meta.url), 'utf8');
const decoders = { br: createBrotliDecompress, gzip: createGunzip, deflate: createInflate };

function endToEnd(headers) {
  const out = { ...headers };
  for (const name of ['connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', ...(headers.connection ?? '').toLowerCase().split(/\s*,\s*/)]) delete out[name];
  return out;
}

function embeddable(headers) {
  delete headers['x-frame-options'];
  for (const key of ['content-security-policy', 'content-security-policy-report-only']) {
    if (headers[key]) {
      const value = headers[key].split(',').map((policy) => policy.split(';').filter((part) => !/^\s*frame-ancestors(?:\s|$)/i.test(part)).join(';').trim()).filter(Boolean).join(', ');
      if (value) headers[key] = value;
      else delete headers[key];
    }
  }
}

export function makeProxy(port, { origins, touch = () => {} }) {
  const bridgePath = `/.patchtour-live-${crypto.randomBytes(12).toString('hex')}.js`;
  const script = `(() => { ${describeLiveTarget}; ${matchLiveTarget}; (${source.trim()})(${JSON.stringify(origins)}); })();`;
  // Leave the rest of the app's CSP alone. If it uses a nonce, reuse that nonce;
  // otherwise this same-origin external script works with policies allowing 'self'.
  const bridgeTag = (headers) => {
    const policies = (headers['content-security-policy'] ?? '').split(',');
    const nonce = policies.map((policy) => {
      const directives = policy.split(';').map((part) => part.trim());
      const rule = ['script-src-elem', 'script-src', 'default-src'].map((name) => directives.find((part) => part.split(/\s+/, 1)[0].toLowerCase() === name)).find(Boolean);
      return /'nonce-([A-Za-z0-9+/_=-]+)'/.exec(rule ?? '')?.[1];
    }).find(Boolean);
    return `\n<script src="${bridgePath}"${nonce ? ` nonce="${nonce}"` : ''}></script>\n`;
  };
  const server = http.createServer((req, res) => {
    const authority = req.headers.host;
    const { port: bound } = server.address();
    const origin = req.headers.origin;
    if (![ `127.0.0.1:${bound}`, `localhost:${bound}` ].includes(authority) || !req.url?.startsWith('/') || req.headers['sec-fetch-site'] === 'cross-site'
      || (origin && origin !== `http://${authority}` && !origins.includes(origin))) {
      res.writeHead(403).end('This preview only accepts local review requests.');
      return;
    }
    touch();
    if (req.url === bridgePath && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(script);
      return;
    }
    const upstream = http.request({ hostname: '127.0.0.1', port, method: req.method, path: req.url, headers: endToEnd(req.headers), agent: false }, (body) => {
      const headers = endToEnd(body.headers);
      embeddable(headers);
      const encoding = headers['content-encoding']?.toLowerCase();
      const type = headers['content-type'] ?? '';
      const inject = req.method !== 'HEAD' && body.statusCode >= 200 && ![204, 205, 206, 304].includes(body.statusCode)
        && /^text\/html(?:\s*;|$)/i.test(type) && !headers['content-range'] && (!encoding || encoding === 'identity' || Object.hasOwn(decoders, encoding));
      const streams = [body];
      if (inject) {
        if (Object.hasOwn(decoders, encoding)) streams.push(decoders[encoding]());
        for (const name of ['content-length', 'content-encoding', 'etag', 'content-md5', 'content-digest', 'digest', 'accept-ranges']) delete headers[name];
        const tag = bridgeTag(headers);
        // Append an ASCII script after the document. No need to decode, parse or buffer the page.
        streams.push(new Transform({ transform(chunk, _, cb) { cb(null, chunk); }, flush(cb) { cb(null, tag); } }));
      }
      res.writeHead(body.statusCode, headers);
      pipeline(...streams, res, () => {});
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502).end('This version is no longer running.'); else res.destroy(); });
    res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
    req.on('error', () => upstream.destroy());
    req.on('aborted', () => upstream.destroy());
    req.pipe(upstream);
  });
  return server;
}
