// The pixels of screenshots: the PNG reader, the common crop of a pair, the boxes around what
// differs, and how attach and reading the media store them. PNGs are made here with zlib.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { attachShots, readMedia } from '../src/evidence.js';
import { VIEW_VERSION, commonCrop, contentBox, decodePng, demoCuts, diffBoxes, focusCrop, shotView } from '../src/pixels.js';
import { createSession } from '../src/session.js';

// ---------- a small PNG writer for the tests ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const paeth = (a, b, c) => {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

// `pixels(x, y)` returns the samples of one pixel ([r, g, b], [r, g, b, a], [grey] ...).
// Rows use filters 0-4 in turn, so the reader has to undo every one of them.
function encodePng(width, height, pixels, { colour = 2, depth = 8, interlace = 0, filters = [0, 1, 2, 3, 4] } = {}) {
  const bpp = { 0: 1, 2: 3, 4: 2, 6: 4 }[colour] ?? 1;
  const stride = width * bpp;
  const raw = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const line = Buffer.from(Array.from({ length: width }, (_, x) => pixels(x, y)).flat());
    const filter = filters[y % filters.length];
    const out = Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];
      out[i] = (line[i] - pred) & 255;
    }
    raw.push(Buffer.from([filter]), out);
    prev = line;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = depth; ihdr[9] = colour; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = interlace;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(raw))), chunk('IEND', Buffer.alloc(0))]);
}

// A page: a uniform margin colour, and rectangles of content drawn on it, later ones on top.
const PAPER = [242, 238, 232];
function page(width, height, boxes, { bg = PAPER, alpha = false } = {}) {
  return (x, y) => {
    const hit = boxes.findLast((b) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height);
    const rgb = hit ? hit.colour ?? [((x * 7) ^ (y * 3)) & 255, (x + y) & 255, 40] : bg;
    return alpha ? [...rgb, 255] : rgb;
  };
}
const toImage = (width, height, pixels) => decodePng(encodePng(width, height, pixels));

test('demo cuts combine the action point and local pixel changes, independently per side', () => {
  const width = 520, height = 320;
  const frame = { width, height };
  const blank = toImage(width, height, page(width, height, []));
  const changed = toImage(width, height, page(width, height, [{ x: 416, y: 248, width: 40, height: 16 }]));
  for (const [image, pointer, want] of [
    [blank, [470, 270], { x: 470, y: 270, width: 1, height: 1 }],
    [changed, null, { x: 416, y: 248, width: 40, height: 16 }],
    [changed, [470, 270], { x: 416, y: 248, width: 55, height: 23 }],
  ]) {
    const steps = [{ after: { ...frame, image: blank }, before: null }, { after: { ...frame, image }, before: null, pointer }];
    const { before, after } = demoCuts(steps, [width, height], (f) => f.image);
    assert.deepEqual(before, [null, null]);
    assert.deepEqual(after[0], after[1], 'opening state borrows the following cut');
    const { x, y, width: w, height: h, focus } = after[1];
    assert.deepEqual(focus, want);
    assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height);
    assert.ok(x <= focus.x && y <= focus.y && x + w >= focus.x + focus.width && y + h >= focus.y + focus.height);
  }
});

test('nearby targets share a fixed cut; far-apart targets keep their own cuts in image pixels', () => {
  const get = (point) => demoCuts([null, [40, 25], point].map((pointer) => ({
    after: { width: 1200, height: 800 }, before: null, pointer,
  })), [600, 400], () => null).after;
  const near = get([82, 70]);
  assert.deepEqual(near[1], near[2]);
  assert.deepEqual(near[2].focus, { x: 80, y: 50, width: 85, height: 91 });
  const far = get([590, 395]);
  assert.deepEqual(far[0], far[1]);
  assert.notDeepEqual(far[1], far[2]);
  assert.deepEqual(far[2].focus, { x: 1180, y: 790, width: 1, height: 1 });
  assert.equal(far[2].x + far[2].width, 1200);
  assert.equal(far[2].y + far[2].height, 800);
});

// ---------- the reader ----------

test('decodePng reads 8-bit RGB, RGBA, grey and grey+alpha, undoing every row filter', () => {
  const w = 13, h = 11;
  const rgb = (x, y) => [(x * 37 + y * 11) & 255, (x * y * 5) & 255, (255 - x * 9) & 255];
  const img = decodePng(encodePng(w, h, rgb));
  assert.equal(img.width, w);
  assert.equal(img.height, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    assert.deepEqual([...img.data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)], [...rgb(x, y), 255], `pixel ${x},${y}`);
  }
  const transparent = chunk('tRNS', Buffer.from([0, 0, 0, 0, 0, 255]));
  const blue = encodePng(1, 1, () => [0, 0, 255]);
  assert.equal(decodePng(Buffer.concat([blue.subarray(0, 33), transparent, blue.subarray(33)])).data[3], 0);
  const rgba = (x, y) => [x * 10, y * 10, (x + y) * 5, (x * 31) & 255];
  const withAlpha = decodePng(encodePng(w, h, rgba, { colour: 6 }));
  assert.deepEqual([...withAlpha.data.subarray(((4 * w) + 7) * 4, ((4 * w) + 7) * 4 + 4)], rgba(7, 4));
  const grey = decodePng(encodePng(w, h, (x, y) => [(x * 19 + y) & 255], { colour: 0 }));
  assert.deepEqual([...grey.data.subarray((3 * w + 2) * 4, (3 * w + 2) * 4 + 4)], [41, 41, 41, 255]);
  const greyAlpha = decodePng(encodePng(w, h, (x) => [x * 10, 128], { colour: 4 }));
  assert.deepEqual([...greyAlpha.data.subarray(5 * 4, 5 * 4 + 4)], [50, 50, 50, 128]);
});

test('decodePng leaves everything else to the untrimmed view: other depths, palettes, interlacing, damage, other formats', () => {
  const px = () => [1, 2, 3];
  assert.equal(decodePng(encodePng(4, 4, () => [0, 1, 0, 2, 0, 3], { depth: 16 })), null);
  assert.equal(decodePng(encodePng(4, 4, () => [1], { colour: 3 })), null);
  assert.equal(decodePng(encodePng(4, 4, px, { interlace: 1 })), null);
  const good = encodePng(4, 4, px);
  assert.equal(decodePng(good.subarray(0, 40)), null);
  assert.equal(decodePng(Buffer.from('GIF89a...........................')), null);
  assert.equal(decodePng(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), null);
  const unknownFilter = Buffer.from(good);
  // A row filter that does not exist is damage, not an image.
  const idat = unknownFilter.indexOf('IDAT', 0, 'latin1');
  const len = unknownFilter.readUInt32BE(idat - 4);
  const raw = zlib.inflateSync(unknownFilter.subarray(idat + 4, idat + 4 + len));
  raw[0] = 9;
  const broken = Buffer.concat([good.subarray(0, 33), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  assert.equal(decodePng(broken), null);
});

// ---------- the crop both sides share ----------

test('contentBox finds what is not page margin; a blank page has none', () => {
  const img = toImage(60, 40, page(60, 40, [{ x: 10, y: 5, width: 30, height: 20 }]));
  assert.deepEqual(contentBox(img), { x: 10, y: 5, width: 30, height: 20 });
  assert.equal(contentBox(toImage(8, 8, page(8, 8, []))), null);
});

test('commonCrop is one rectangle for both sides: the union of their content, padded, margins of either side kept where the other has content', () => {
  const before = toImage(200, 100, page(200, 100, [{ x: 50, y: 10, width: 60, height: 50 }]));
  // The new side has a dimmed margin (a dialog's backdrop) and content further right.
  const after = toImage(200, 100, page(200, 100, [{ x: 60, y: 20, width: 80, height: 60 }], { bg: [120, 118, 115] }));
  const crop = commonCrop([before, after], { padding: 4 });
  assert.deepEqual(crop, { x: 46, y: 6, width: 98, height: 78 });
  // Nothing either side shows lies outside the crop.
  for (const img of [before, after]) {
    const box = contentBox(img);
    assert.ok(box.x >= crop.x && box.y >= crop.y && box.x + box.width <= crop.x + crop.width && box.y + box.height <= crop.y + crop.height);
  }
  // Padding stops at the image's edges.
  const edge = commonCrop([toImage(100, 100, page(100, 100, [{ x: 2, y: 30, width: 20, height: 20 }]))], { padding: 12 });
  assert.deepEqual(edge, { x: 0, y: 18, width: 34, height: 44 });
});

test('commonCrop trims nothing when the margins are thin or the page is full, and keeps where a smaller side ends', () => {
  const full = toImage(100, 100, page(100, 100, [{ x: 0, y: 0, width: 100, height: 100 }]));
  assert.equal(commonCrop([full, full]), null);
  // Trimming 2 pixels on each side would gain less than 8% of the area.
  const thin = toImage(100, 100, page(100, 100, [{ x: 2, y: 2, width: 96, height: 96 }]));
  assert.equal(commonCrop([thin], { padding: 0 }), null);
  assert.equal(commonCrop([null, null]), null);
  // A shorter page on one side: its bottom edge stays in the crop, so the difference in length shows.
  const tall = toImage(100, 200, page(100, 200, [{ x: 30, y: 10, width: 40, height: 40 }]));
  const short = toImage(100, 120, page(100, 120, [{ x: 30, y: 10, width: 40, height: 40 }]));
  assert.deepEqual(commonCrop([short, tall], { padding: 0 }), { x: 30, y: 10, width: 40, height: 110 });
});

// ---------- what differs ----------

test('diffBoxes outlines each region that differs; identical sides have none; different sizes are not compared', () => {
  const base = [{ x: 10, y: 10, width: 100, height: 80, colour: [250, 250, 250] }];
  const a = toImage(160, 120, page(160, 120, base));
  const b = toImage(160, 120, page(160, 120, [...base, { x: 20, y: 20, width: 10, height: 6, colour: [200, 0, 0] }, { x: 120, y: 95, width: 20, height: 10, colour: [0, 0, 200] }]));
  const boxes = diffBoxes(a, b, { cell: 4 });
  assert.equal(boxes.length, 2);
  const covers = (box, r) => box.x <= r.x && box.y <= r.y && box.x + box.width >= r.x + r.width && box.y + box.height >= r.y + r.height;
  assert.ok(covers(boxes[0], { x: 20, y: 20, width: 10, height: 6 }), JSON.stringify(boxes));
  assert.ok(covers(boxes[1], { x: 120, y: 95, width: 20, height: 10 }), JSON.stringify(boxes));
  // Boxes stay close to what changed: within one cell of it.
  assert.ok(boxes[0].width <= 10 + 8 && boxes[0].height <= 6 + 8);
  assert.deepEqual(diffBoxes(a, a), []);
  assert.equal(diffBoxes(a, toImage(160, 100, page(160, 100, base))), null);
  assert.equal(diffBoxes(a, null), null);
});

test('diffBoxes joins scattered differences until at most a few boxes remain', () => {
  const a = toImage(200, 200, page(200, 200, []));
  const dots = [];
  for (let y = 4; y < 200; y += 20) for (let x = 4; x < 200; x += 20) dots.push({ x, y, width: 2, height: 2, colour: [0, 0, 0] });
  const b = toImage(200, 200, page(200, 200, dots));
  const boxes = diffBoxes(a, b, { cell: 4, max: 6 });
  assert.ok(boxes.length >= 1 && boxes.length <= 6, `${boxes.length} boxes`);
  for (const d of dots) assert.ok(boxes.some((box) => box.x <= d.x && box.y <= d.y && box.x + box.width >= d.x + d.width && box.y + box.height >= d.y + d.height));
});

test('shotView: a pair gets a crop and its boxes; one side gets a crop only; unreadable files get neither', () => {
  const before = encodePng(120, 80, page(120, 80, [{ x: 30, y: 10, width: 40, height: 30, colour: [10, 10, 10] }]));
  const after = encodePng(120, 80, page(120, 80, [{ x: 30, y: 10, width: 40, height: 30, colour: [10, 10, 10] }, { x: 35, y: 15, width: 5, height: 5, colour: [200, 0, 0] }]));
  const v = shotView(before, after);
  assert.equal(v.readable, true);
  assert.deepEqual(v.crop, { x: 18, y: 0, width: 64, height: 52 });
  assert.equal(v.diff.length, 1);
  const fresh = shotView(null, after);
  assert.deepEqual(fresh.crop, v.crop);
  assert.equal(fresh.diff, null);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]);
  assert.deepEqual(shotView(jpeg, after), { version: VIEW_VERSION, crop: null, diff: null, readable: false });
  // The first row in which the sides differ: where a storyboard picture starts when the
  // heights differ and boxes cannot be computed.
  assert.equal(v.start, 15);
  const taller = encodePng(120, 100, page(120, 100, [{ x: 30, y: 10, width: 40, height: 30, colour: [10, 10, 10] }, { x: 10, y: 60, width: 20, height: 10, colour: [0, 0, 200] }]));
  assert.equal(shotView(before, taller).diff, null);
  assert.equal(shotView(before, taller).start, 60);
  assert.equal(shotView(null, after).start, null);
});

// ---------- stored with the capture ----------

test('attach stores the view with the screenshots, and media attached before gets it on first read', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-pixels-'));
  const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'patchtour-pixels-shots-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'Test'); git('config', 'commit.gpgsign', 'false');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
    git('add', '-A'); git('commit', '-q', '-m', 'base');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'two\n');
    const { paths: p } = createSession({ repo, base: 'main' });
    const file = (name, buf) => { fs.writeFileSync(path.join(shots, name), buf); return path.join(shots, name); };
    const content = [{ x: 40, y: 20, width: 100, height: 60, colour: [30, 30, 30] }];
    const b = file('b.png', encodePng(200, 120, page(200, 120, content)));
    const a = file('a.png', encodePng(200, 120, page(200, 120, [...content, { x: 50, y: 30, width: 10, height: 10, colour: [255, 0, 0] }])));
    const { shot } = attachShots(p.dir, 'list@desktop', { before: b, after: a, label: 'Desktop' });
    assert.deepEqual(shot.view.crop, { x: 28, y: 8, width: 124, height: 84 });
    assert.equal(shot.view.diff.length, 1);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(p.media, 'list@desktop.json'), 'utf8')).view, shot.view);

    // Same filename, dimensions and byte count can describe different pixels.
    const attachPixel = rgb => {
      attachShots(p.dir, 'pixel', { after: file('one.png', encodePng(1, 1, () => rgb)) });
      return readMedia(p.dir).media.pixel.after;
    };
    const red = attachPixel([255, 0, 0]), green = attachPixel([0, 255, 0]);
    assert.equal(red.bytes, green.bytes);
    assert.notEqual(red.hash, green.hash);
    assert.notEqual(red.pixelHash, green.pixelHash);
    attachShots(p.dir, 'pixel', { after: file('one.png', encodePng(1, 1, () => [255, 0, 0], { filters: [1] })) });
    assert.equal(readMedia(p.dir).media.pixel.after.pixelHash, red.pixelHash);

    // A capture from before the view existed: computed when read, and written back.
    const stored = path.join(p.media, 'list@desktop.json');
    const old = JSON.parse(fs.readFileSync(stored, 'utf8'));
    delete old.view;
    fs.writeFileSync(stored, JSON.stringify(old));
    const { media } = readMedia(p.dir);
    assert.deepEqual(media['list@desktop'].view, shot.view);
    assert.deepEqual(JSON.parse(fs.readFileSync(stored, 'utf8')).view, shot.view);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(shots, { recursive: true, force: true });
  }
});

test('focusCrop: a compact exhibit shows the regions that differ with some context, only when they are a small part of the trimmed pair', () => {
  const crop = { x: 100, y: 20, width: 800, height: 600 };
  // One small change: its bounds, 24 px of context, inside the trimmed area.
  assert.deepEqual(focusCrop({ crop, diff: [{ x: 300, y: 200, width: 100, height: 40 }] }, 1000, 700), { x: 276, y: 176, width: 148, height: 88 });
  // Two changes: the bounds of both; context stops at the edge of the trimmed area.
  assert.deepEqual(focusCrop({ crop, diff: [{ x: 110, y: 30, width: 50, height: 20 }, { x: 400, y: 100, width: 60, height: 30 }] }, 1000, 700), { x: 100, y: 20, width: 384, height: 134 });
  // Differences outside the trimmed area do not count.
  assert.deepEqual(focusCrop({ crop, diff: [{ x: 0, y: 0, width: 50, height: 10 }, { x: 300, y: 200, width: 100, height: 40 }] }, 1000, 700), { x: 276, y: 176, width: 148, height: 88 });
  // Without a crop the whole image is the base.
  assert.deepEqual(focusCrop({ crop: null, diff: [{ x: 0, y: 0, width: 10, height: 10 }] }, 200, 100), { x: 0, y: 0, width: 34, height: 34 });
  // 40% or more of what is shown: no focus, the compact exhibit shows the screen from the top.
  assert.equal(focusCrop({ crop, diff: [{ x: 100, y: 20, width: 800, height: 240 }] }, 1000, 700), null);
  assert.notEqual(focusCrop({ crop, diff: [{ x: 100, y: 20, width: 800, height: 230 }] }, 1000, 700), null);
  // Nothing differs, or the sides were not compared.
  assert.equal(focusCrop({ crop, diff: [] }, 1000, 700), null);
  assert.equal(focusCrop({ crop, diff: null }, 1000, 700), null);
  assert.equal(focusCrop(null, 1000, 700), null);
});
