// The keyboard stops and the one floating comment button of the diff tables, driven through the
// page's own handlers on a small stand-in for the DOM (tables, rows, cells, links, buttons).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { emptyReview } from '../src/session.js';

// ---------- a small DOM: enough elements and selectors for the diff tables ----------

const camel = (k) => k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase());
class El {
  constructor(tag, attrs = {}) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.dataset = {};
    this.attrs = {};
    this.listeners = {};
    this.hidden = false;
    this.tabIndex = -1;
    for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
  }
  get className() { return this.attrs.class ?? ''; }
  set className(v) { this.attrs.class = v; }
  get classList() { const el = this; return { contains: (c) => el.className.split(/\s+/).includes(c) }; }
  setAttribute(k, v) {
    if (k.startsWith('data-')) this.dataset[camel(k)] = String(v);
    else if (k === 'tabindex') this.tabIndex = Number(v);
    else this.attrs[k] = String(v);
  }
  getAttribute(k) { return k.startsWith('data-') ? this.dataset[camel(k)] ?? null : this.attrs[k] ?? null; }
  hasAttribute(k) { return this.getAttribute(k) !== null; }
  append(...kids) { for (const kid of kids) { kid.remove(); kid.parentElement = this; this.children.push(kid); } return this; }
  prepend(kid) { kid.remove(); kid.parentElement = this; this.children.unshift(kid); }
  remove() { if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); this.parentElement = null; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  getClientRects() { for (let el = this; el; el = el.parentElement) if (el.hidden) return []; return [{}]; }
  get textContent() { return this.text ?? this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.text = v; }
  focus() { doc.activeElement = this; }
  contains(el) { for (; el; el = el.parentElement) if (el === this) return true; return false; }
  descendants() { return this.children.flatMap((c) => [c, ...c.descendants()]); }
  // Compound selectors (tag, .class, [attr], [attr="v"], :focus-visible) joined by spaces or
  // `:scope >`; a comma list matches any of its parts.
  matches(selector) { return selector.split(',').some((part) => matchChain(this, part.trim().split(/\s+/), null)); }
  closest(selector) { for (let el = this; el; el = el.parentElement) if (el.matches(selector)) return el; return null; }
  querySelectorAll(selector) {
    const scoped = selector.match(/^:scope > (.+)$/);
    if (scoped) return this.children.filter((c) => c.matches(scoped[1]));
    return this.descendants().filter((el) => selector.split(',').some((part) => matchChain(el, part.trim().split(/\s+/), this)));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}
function matchSimple(el, simple) {
  const tag = simple.match(/^[a-z]+/i)?.[0];
  if (tag && el.tagName !== tag.toUpperCase()) return false;
  for (const [, c] of simple.matchAll(/\.([\w-]+)/g)) if (!el.classList.contains(c)) return false;
  for (const [, k, v] of simple.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
    const got = el.getAttribute(k);
    if (got === null || (v !== undefined && got !== v)) return false;
  }
  if (simple.includes(':focus-visible') && doc.activeElement !== el) return false;
  return true;
}
function matchChain(el, parts, root) {
  if (!matchSimple(el, parts.at(-1))) return false;
  const rest = parts.slice(0, -1);
  if (!rest.length) return true;
  for (let up = el.parentElement; up && up !== root; up = up.parentElement) if (matchChain(up, rest, root)) return true;
  return false;
}
const doc = {
  activeElement: null,
  createElement: (tag) => new El(tag),
  addEventListener() {},
  querySelectorAll: (selector) => app.querySelectorAll(selector),
  querySelector: (selector) => app.querySelector(selector),
  getElementById: (id) => (id === 'app' ? app : null),
};
let app = new El('main');

// A diff table of `n` rows, each with its line number (a link, out of the tab order) and its code.
function diffTable(name, n) {
  const table = new El('table', { class: 'diff' });
  for (let r = 0; r < n; r++) {
    const row = new El('tr', { class: 'add', 'data-row': `${name}:0:${r}` });
    const link = new El('a', { class: 'line-link', tabindex: -1 });
    link.text = String(r + 1);
    row.append(new El('td', { class: 'ln old' }), new El('td', { class: 'ln new' }).append(link), new El('td', { class: 'code' }));
    table.append(row);
  }
  return table;
}
const links = (table) => table.querySelectorAll('tr[data-row] .line-link');
const stops = (table) => links(table).filter((link) => link.tabIndex === 0).length;

function page() {
  app = new El('main');
  doc.activeElement = null;
  const names = ['shared', 'presentation', 'md', 'highlight', 'map', 'code', 'code-reader', 'demo', 'delta', 'summary-model', 'summary', 'arch-model', 'arch', 'live-sync', 'app'];
  const source = names.map((name) => fs.readFileSync(new URL(`../app/${name}.js`, import.meta.url), 'utf8').replace(/\nboot\(\);\s*$/, '')).join('\n;\n');
  return new Function('document', 'window', 'matchMedia', 'location', 'CSS', `${source}
    review = arguments[5]; data = { files: [], tour: [], intents: [], findings: [], reviewPlan: [], meta: {} };
    ui.disclosures = disclosureState(null, 'test');
    return { afterDisclosures, archFillLazy, archState, lineAddFor };`)(doc, { addEventListener() {} }, () => ({ matches: false }), { hash: '' }, { escape: String }, emptyReview());
}
const fire = (type, target) => { for (const fn of app.listeners[type] ?? []) fn({ target }); };

test('a diff table revealed by a disclosure gets its one keyboard stop', () => {
  const p = page();
  const body = new El('div', { class: 'disclosure-body' });
  body.hidden = true;
  const table = diffTable('a', 3);
  app.append(body.append(table));
  p.afterDisclosures();
  assert.equal(stops(table), 0, 'a hidden table has no stop');
  body.hidden = false;
  p.afterDisclosures();
  assert.equal(stops(table), 1);
  assert.equal(links(table)[0].tabIndex, 0, 'the first line, without a marked one');
  p.afterDisclosures();
  assert.equal(stops(table), 1, 'never a second stop');
});

test('a diff table Architecture builds lazily gets its one keyboard stop', () => {
  const p = page();
  const body = new El('div', { class: 'disclosure-body' });
  const slot = new El('div', { 'data-arch-lazy': 'change-a' });
  app.append(body.append(slot));
  const table = diffTable('b', 2);
  // The page builds the hidden lines as HTML; the stand-in swaps the slot for the built table.
  Object.defineProperty(slot, 'outerHTML', { set() { const parent = slot.parentElement; slot.remove(); parent.append(table); } });
  p.archState.lazy.set('change-a', () => '<table class="diff"></table>');
  p.archFillLazy();
  assert.equal(table.parentElement, body);
  assert.equal(stops(table), 1);
});

test('the pointer leaves the comment button on the row that has keyboard focus', () => {
  const p = page();
  const table = diffTable('c', 3);
  app.append(table);
  const [first, second, third] = table.querySelectorAll('tr[data-row]');
  const button = () => app.querySelector('button.line-add');
  // Without keyboard focus on a line the button follows the pointer.
  fire('pointerover', second.querySelector('td.code'));
  assert.equal(button().closest('tr[data-row]'), second);
  // Focus on the first line number: hovering another row does not move the button away.
  first.querySelector('.line-link').focus();
  fire('focusin', first.querySelector('.line-link'));
  assert.equal(button().closest('tr[data-row]'), first);
  fire('pointerover', third.querySelector('td.code'));
  assert.equal(button().closest('tr[data-row]'), first, 'still on the focused row');
  // Tab on to the button itself: it stays, so focus is not dropped.
  button().focus();
  fire('pointerover', second.querySelector('td.code'));
  assert.equal(button().closest('tr[data-row]'), first);
  assert.equal(doc.activeElement, button());
  // Focus leaves the line controls: the pointer leads again.
  doc.activeElement = null;
  fire('pointerover', third.querySelector('td.code'));
  assert.equal(button().closest('tr[data-row]'), third);
});
