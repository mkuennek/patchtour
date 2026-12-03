// Pixels of the screenshots, so the app can show what matters in them: a small PNG reader
// (8-bit grey, grey+alpha, RGB and RGBA, not interlaced; anything else is left alone), the
// crop that removes the uniform page margins both sides of a pair share, and the boxes
// around the regions where two screenshots of the same size differ.
import zlib from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 }; // colour type -> samples per pixel

// Decode a PNG into RGBA bytes. Returns null for anything this reader does not handle
// (another bit depth, a palette, interlacing, a damaged file): the caller then shows the
// image untrimmed.
export function decodePng(buf) {
  try {
    if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(SIGNATURE)) return null;
    let at = 8;
    let header = null, transparent = null;
    const idat = [];
    while (at + 12 <= buf.length) {
      const len = buf.readUInt32BE(at);
      const type = buf.toString('latin1', at + 4, at + 8);
      const body = buf.subarray(at + 8, at + 8 + len);
      if (body.length !== len) return null;
      if (type === 'IHDR') {
        header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], colour: body[9], interlace: body[12] };
      } else if (type === 'tRNS') {
        if (![2, 6].includes(body.length)) return null;
        transparent = Array.from({ length: body.length / 2 }, (_, i) => body.readUInt16BE(i * 2));
      } else if (type === 'acTL') return null; // A single frame cannot identify an animation.
      else if (type === 'IDAT') idat.push(body);
      else if (type === 'IEND') break;
      at += 12 + len;
    }
    if (!header || header.depth !== 8 || header.interlace !== 0 || !CHANNELS[header.colour] || !idat.length) return null;
    const { width, height } = header;
    if (!width || !height || width * height > 40_000_000) return null;
    const bpp = CHANNELS[header.colour];
    const stride = width * bpp;
    const raw = zlib.inflateSync(Buffer.concat(idat));
    if (raw.length < (stride + 1) * height) return null;
    const rows = Buffer.alloc(stride * height);
    let prev = Buffer.alloc(stride);
    for (let y = 0; y < height; y++) {
      const filter = raw[y * (stride + 1)];
      const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      const out = rows.subarray(y * stride, (y + 1) * stride);
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? out[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        let v = line[i];
        if (filter === 1) v += a;
        else if (filter === 2) v += b;
        else if (filter === 3) v += (a + b) >> 1;
        else if (filter === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        } else if (filter !== 0) return null;
        out[i] = v & 255;
      }
      prev = out;
    }
    const data = new Uint8Array(width * height * 4);
    for (let p = 0, s = 0; p < width * height; p++, s += bpp) {
      const o = p * 4;
      if (bpp >= 3) { data[o] = rows[s]; data[o + 1] = rows[s + 1]; data[o + 2] = rows[s + 2]; data[o + 3] = bpp === 4 ? rows[s + 3] : 255; }
      else { data[o] = data[o + 1] = data[o + 2] = rows[s]; data[o + 3] = bpp === 2 ? rows[s + 1] : 255; }
      if (transparent?.length === bpp && transparent.every((v, i) => rows[s + i] === v)) data[o + 3] = 0;
    }
    return { width, height, data };
  } catch {
    return null;
  }
}

const near = (d, i, j, tolerance) => Math.abs(d[i] - d[j]) <= tolerance && Math.abs(d[i + 1] - d[j + 1]) <= tolerance
  && Math.abs(d[i + 2] - d[j + 2]) <= tolerance && Math.abs(d[i + 3] - d[j + 3]) <= tolerance;

// The part of one screenshot that is not page margin: the rows and columns that hold any
// pixel other than the background (the colour of the top-left pixel). Null when blank.
export function contentBox(img, tolerance = 3) {
  const { width, height, data } = img;
  const rowUsed = new Uint8Array(height);
  const colUsed = new Uint8Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (!near(data, i, 0, tolerance)) { rowUsed[y] = 1; colUsed[x] = 1; }
    }
  }
  const first = (a) => a.indexOf(1);
  const last = (a) => a.lastIndexOf(1);
  if (first(rowUsed) < 0) return null;
  return { x: first(colUsed), y: first(rowUsed), width: last(colUsed) - first(colUsed) + 1, height: last(rowUsed) - first(rowUsed) + 1 };
}

const union = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

// One crop for both sides of a pair, so they stay comparable: the union of what each side
// shows, plus a little padding. Outside it every pixel is margin on both sides (each side's
// own background colour), so nothing either side shows is cut away. Null when the margins
// are too thin to be worth trimming.
export function commonCrop(images, { padding = 12, minGain = 0.08 } = {}) {
  const sides = images.filter(Boolean);
  if (!sides.length) return null;
  const width = Math.max(...sides.map((x) => x.width));
  const height = Math.max(...sides.map((x) => x.height));
  let box = null;
  for (const img of sides) box = union(box, contentBox(img));
  if (!box) return null;
  // Where a smaller side ends is part of the comparison: keep its bottom and right edges.
  for (const img of sides) {
    if (img.height < height && img.height > box.y + box.height) box = { ...box, height: img.height - box.y };
    if (img.width < width && img.width > box.x + box.width) box = { ...box, width: img.width - box.x };
  }
  const x = Math.max(0, box.x - padding), y = Math.max(0, box.y - padding);
  const crop = { x, y, width: Math.min(width, box.x + box.width + padding) - x, height: Math.min(height, box.y + box.height + padding) - y };
  return crop.width * crop.height <= (1 - minGain) * width * height ? crop : null;
}

// Boxes around the regions where two screenshots of the same size differ, in pixels. The
// differing pixels are gathered in cells of `cell` pixels; cells closer than a gap join one
// region, and the gap widens until there are at most `max` boxes.
export function diffBoxes(a, b, { tolerance = 8, cell = 8, max = 24 } = {}) {
  if (!a || !b || a.width !== b.width || a.height !== b.height) return null;
  const { width, height } = a;
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell);
  const marked = new Uint8Array(cols * rows);
  let any = false;
  for (let y = 0; y < height; y++) {
    const cy = Math.floor(y / cell) * cols;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (!near2(a.data, b.data, i, tolerance)) { marked[cy + Math.floor(x / cell)] = 1; any = true; }
    }
  }
  if (!any) return [];
  let boxes = [];
  for (const gap of [1, 2, 4, 8, 16, 32, 64]) {
    boxes = regions(marked, cols, rows, gap);
    if (boxes.length <= max) break;
  }
  return boxes.map((r) => {
    const x = r.x0 * cell, y = r.y0 * cell;
    return { x, y, width: Math.min(width, (r.x1 + 1) * cell) - x, height: Math.min(height, (r.y1 + 1) * cell) - y };
  }).sort((p, q) => p.y - q.y || p.x - q.x);
}

function near2(d, e, i, tolerance) {
  return Math.abs(d[i] - e[i]) <= tolerance && Math.abs(d[i + 1] - e[i + 1]) <= tolerance
    && Math.abs(d[i + 2] - e[i + 2]) <= tolerance && Math.abs(d[i + 3] - e[i + 3]) <= tolerance;
}

// Connected regions of marked cells, where cells up to `gap` cells apart belong together:
// dilate the mask by the gap, label its 4-connected parts, then take the bounds of the marked
// cells in each part. Overlapping bounds are merged.
function regions(marked, cols, rows, gap) {
  const grow = (src, along) => {
    const out = new Uint8Array(src.length);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!src[r * cols + c]) continue;
      if (along === 'x') for (let k = Math.max(0, c - gap); k <= Math.min(cols - 1, c + gap); k++) out[r * cols + k] = 1;
      else for (let k = Math.max(0, r - gap); k <= Math.min(rows - 1, r + gap); k++) out[k * cols + c] = 1;
    }
    return out;
  };
  const wide = grow(grow(marked, 'x'), 'y');
  const label = new Int32Array(cols * rows).fill(-1);
  const found = [];
  const stack = [];
  for (let start = 0; start < wide.length; start++) {
    if (!wide[start] || label[start] >= 0) continue;
    const id = found.length;
    const box = { x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const k = stack.pop();
      const r = Math.floor(k / cols), c = k % cols;
      if (marked[k]) { box.x0 = Math.min(box.x0, c); box.y0 = Math.min(box.y0, r); box.x1 = Math.max(box.x1, c); box.y1 = Math.max(box.y1, r); }
      for (const n of [c > 0 ? k - 1 : -1, c < cols - 1 ? k + 1 : -1, r > 0 ? k - cols : -1, r < rows - 1 ? k + cols : -1]) {
        if (n >= 0 && wide[n] && label[n] < 0) { label[n] = id; stack.push(n); }
      }
    }
    if (box.x1 >= 0) found.push(box);
  }
  // Bounds of separate regions can still overlap; merge until none do.
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < found.length && !merged; i++) for (let j = i + 1; j < found.length && !merged; j++) {
      const p = found[i], q = found[j];
      if (p.x0 <= q.x1 && q.x0 <= p.x1 && p.y0 <= q.y1 && q.y0 <= p.y1) {
        found[i] = { x0: Math.min(p.x0, q.x0), y0: Math.min(p.y0, q.y0), x1: Math.max(p.x1, q.x1), y1: Math.max(p.y1, q.y1) };
        found.splice(j, 1);
        merged = true;
      }
    }
  }
  return found;
}

// The part of a pair a compact exhibit shows: the bounds of the regions that differ, with a
// little context around them, when those bounds cover less than `share` of what the trimmed
// pair shows. One rectangle for both sides, so they stay comparable. Null when the sides were
// not compared, nothing differs, or the differences spread over most of the screen: then the
// compact exhibit shows the trimmed screen from the top instead.
export function focusCrop(view, width, height, { share = 0.4, context = 24 } = {}) {
  const boxes = view && view.diff;
  if (!Array.isArray(boxes) || !boxes.length || !width || !height) return null;
  const base = view.crop || { x: 0, y: 0, width, height };
  let box = null;
  for (const b of boxes) {
    const x0 = Math.max(b.x, base.x), y0 = Math.max(b.y, base.y);
    const x1 = Math.min(b.x + b.width, base.x + base.width), y1 = Math.min(b.y + b.height, base.y + base.height);
    if (x1 > x0 && y1 > y0) box = union(box, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }
  if (!box || box.width * box.height >= share * base.width * base.height) return null;
  const x = Math.max(base.x, box.x - context), y = Math.max(base.y, box.y - context);
  return {
    x, y,
    width: Math.min(base.x + base.width, box.x + box.width + context) - x,
    height: Math.min(base.y + base.height, box.y + box.height + context) - y,
  };
}

export const VIEW_VERSION = 2;
export const DEMO_CUT_VERSION = 2;

// Mark a uniform change around the edge (for example, a dialog backdrop), then compare
// the actual contents instead of treating every pixel under the shade as a change.
function backdrop(a, b) {
  if (!a || !b || a.width !== b.width || a.height !== b.height) return 0;
  const { width, height } = a;
  const corners = [0, (width - 1) * 4, (height - 1) * width * 4, (width * height - 1) * 4];
  const shifts = corners.map((i) => b.data[i] - a.data[i]);
  return Math.abs(shifts[0]) >= 24 && shifts.every((v) => Math.abs(v - shifts[0]) <= 4) ? Math.sign(shifts[0]) : 0;
}

function shaded(bright, dark) {
  const ratios = [0, 1, 2].map((i) => dark.data[i] / Math.max(1, bright.data[i]));
  return { ...bright, data: bright.data.map((v, i) => i % 4 === 3 ? v : Math.round(v * ratios[i % 4])) };
}

// A cut keeps a small camera window at viewport scale. For far-reaching changes (e.g.
// removing a table row shifts every row below it), favour the leading edge of the change
// instead of centring the camera halfway down the affected area. A small, separate change
// at the action is more useful than unrelated small movements elsewhere in the frame.
function demoFocus(boxes, point, w, h, opening) {
  const pin = point && { x: point[0], y: point[1], width: 1, height: 1 };
  if (!boxes?.length) return pin;
  const compact = (b) => b.width <= w * 1.25 && b.height <= h;
  const bounds = boxes.reduce(union, null);
  if (!opening && compact(bounds) && (!pin || compact(union(bounds, pin)))) return union(bounds, pin);
  const area = (b) => b.width * b.height;
  const largest = boxes.reduce((a, b) => area(a) >= area(b) ? a : b);
  const substantial = boxes.filter((b) => area(b) >= .30 * area(largest));
  const nearPin = pin && substantial.find((b) => compact(b) && pin.x >= b.x - 16 && pin.x <= b.x + b.width + 16 && pin.y >= b.y - 16 && pin.y <= b.y + b.height + 16);
  if (!opening && nearPin) return union(nearPin, pin);
  let region = opening || substantial.every(compact) ? largest
    : substantial.filter((b) => b.height >= largest.height * .75).sort((a, b) => a.x - b.x)[0];
  if (!opening && compact(region) && pin) {
    // A click can disappear on the result (e.g. closing a dialog). Preserve differences
    // instead of showing the old pointer position alone when it is no longer relevant.
    if (compact(union(region, pin)) && pin.y >= region.y - 60 && pin.y <= region.y + region.height + 60) return union(region, pin);
  }
  // An oversized region does not fit the filmstrip at reading size. Start at its top/left;
  // use a nearby pointer to choose the relevant part of a tall region (not a distant one).
  const local = !opening && pin && pin.x >= region.x - 24 && pin.x <= region.x + region.width + 24 && pin.y >= region.y - 24 && pin.y <= region.y + region.height + 24;
  if (opening) {
    region = { ...region, x: region.x + region.width * .04, y: region.y + region.height * .05 };
  }
  const broad = region.height > h;
  const start = local && broad ? Math.max(region.y, Math.min(region.y + region.height - h, pin.y - h * .35)) : region.y;
  const fullHeight = region.y === 0 && region.height > h * 4;
  return {
    x: local && region.width > w ? Math.max(region.x, Math.min(region.x + region.width - w, pin.x - w * .75)) : region.x + (fullHeight ? w * .24 : 0),
    y: fullHeight ? h * .65 : Math.max(0, start - (broad && !local && !opening && (region.width <= w || !pin) ? h * .35 : 0)),
    width: Math.min(w, region.width), height: Math.min(h, region.height),
  };
}

// One fixed camera per side when its focal regions fit together. Keep the cut in frame
// coordinates; the browser can window it further to fit the available cell at native size.
export function demoCuts(steps, viewport, read) {
  const cuts = {};
  for (const side of ['before', 'after']) {
    const scaleX = (f) => f.width / viewport[0], scaleY = (f) => f.height / viewport[1];
    const points = steps.map((s) => {
      const f = s[side], p = side === 'after' || !s.after ? s.pointer : s.pointer_before;
      return f && p ? p.map((n, i) => Math.floor(n * (i ? scaleY(f) : scaleX(f)))) : null;
    });
    let previous = null, unshaded = null;
    const opensDialog = new Set();
    const regions = steps.map((s, i) => {
      const f = s[side];
      if (!f) return null;
      const current = read(f);
      let boxes = diffBoxes(previous, current);
      const shade = boxes?.some((r) => r.width === f.width && r.height === f.height) ? backdrop(previous, current) : 0;
      if (shade < 0) {
        opensDialog.add(i);
        unshaded = previous;
        boxes = diffBoxes(shaded(previous, current), current, { tolerance: 24 });
      } else if (shade > 0 && unshaded) {
        boxes = diffBoxes(unshaded, current) ?? boxes;
        unshaded = null;
      }
      previous = current;
      // On a narrow screen a scroll may reveal the next target at the edge of a
      // broad change. Keep that target in view when choosing where to cut the result.
      const revealed = boxes?.length && viewport[0] <= 480 ? points[i + 1] : null;
      return demoFocus(boxes, points[i] ?? revealed, 300 * scaleX(f), 170 * scaleY(f), shade < 0);
    });
    const frames = steps.map((s) => s[side]);
    const first = frames.findIndex(Boolean);
    if (first === -1) { cuts[side] = frames; continue; }
    // An opening state without a focus borrows the next cut. If its known action is too
    // far from that cut (e.g. a button opening a centred dialog), show the button instead.
    const fallback = (i) => {
      const f = frames[i], next = regions.findIndex((r, j) => j > i && r);
      const region = next >= 0 ? regions[next] : regions.slice(0, i).findLast(Boolean);
      const p = points[next];
      if (opensDialog.has(next) && p && (p[0] < region.x - 100 * scaleX(f) || p[0] > region.x + region.width + 100 * scaleX(f)
        || p[1] < region.y - 100 * scaleY(f) || p[1] > region.y + region.height + 100 * scaleY(f))) {
        return { x: Math.max(0, p[0] - 98 * scaleX(f)), y: Math.max(0, p[1] - 58 * scaleY(f)), width: 105 * scaleX(f), height: 90 * scaleY(f) };
      }
      return region ?? { x: 0, y: 0, width: 1, height: 1 };
    };
    for (const [i, f] of frames.entries()) if (f && !regions[i]) regions[i] = fallback(i);
    const f = frames[first];
    const all = regions.reduce(union, null);
    const fixed = all.width <= 180 * scaleX(f) && all.height <= 145 * scaleY(f)
      && frames.every((r) => !r || (r.width === f.width && r.height === f.height));
    cuts[side] = frames.map((r, i) => {
      if (!r) return null;
      const box = fixed ? all : regions[i];
      const w = Math.min(r.width, Math.round(390 * scaleX(r)) || 1), h = Math.min(r.height, Math.round(225 * scaleY(r)) || 1);
      const x = Math.max(0, Math.min(r.width - w, Math.floor(box.x - Math.max(12 * scaleX(r), (w - box.width) / 3))));
      const y = Math.max(0, Math.min(r.height - h, Math.floor(box.y - Math.max(12 * scaleY(r), (h - box.height) / 3))));
      return { x, y, width: w, height: h, focus: box };
    });
  }
  return { version: DEMO_CUT_VERSION, ...cuts };
}

// The first row, from the top, in which two images of the same width differ. A storyboard
// picture starts there when the sides cannot be compared box by box (different heights):
// what both sides share above it, typically the page's header, says nothing about the change.
export function firstDifferentRow(a, b, { tolerance = 8 } = {}) {
  if (!a || !b || a.width !== b.width) return null;
  const rows = Math.min(a.height, b.height);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < a.width; x++) {
      if (!near2(a.data, b.data, (y * a.width + x) * 4, tolerance)) return y;
    }
  }
  return a.height === b.height ? null : rows;
}

// What the app needs to show one screenshot pair legibly: the common crop and, where both
// sides have the same size, the boxes that differ. `null` parts mean "show it untrimmed" and
// "no comparison"; `readable` says whether the files could be read at all.
export function shotView(beforeBuf, afterBuf) {
  const before = beforeBuf ? decodePng(beforeBuf) : null;
  const after = afterBuf ? decodePng(afterBuf) : null;
  const readable = (!beforeBuf || before) && (!afterBuf || after);
  if (!readable) return { version: VIEW_VERSION, crop: null, diff: null, readable: false };
  return { version: VIEW_VERSION, crop: commonCrop([before, after]), diff: before && after ? diffBoxes(before, after) : null, start: before && after ? firstDifferentRow(before, after) : null, readable: true };
}
