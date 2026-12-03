// patchtour site: theme, copy buttons, heading anchors, docs TOC (filter, scroll-spy, mobile
// toggle), product tour tabs and screenshot lightbox. No dependencies; every feature is
// optional and only wires up when its markup is present.
(() => {
  'use strict';

  const THEME_KEY = 'patchtour-site-theme';
  const root = document.documentElement;
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const store = {
    get() { try { return localStorage.getItem(THEME_KEY); } catch { return null; } },
    set(v) { try { localStorage.setItem(THEME_KEY, v); } catch { /* private mode */ } },
  };
  const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── Theme ─────────────────────────────────────────────── */
  function effectiveTheme() {
    const set = root.dataset.theme;
    if (set === 'light' || set === 'dark') return set;
    return darkQuery && darkQuery.matches ? 'dark' : 'light';
  }
  function syncThemeButton() {
    const btn = $('#theme-toggle');
    if (!btn) return;
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    const label = `Switch to ${next} theme`;
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }
  function initTheme() {
    const saved = store.get();
    if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
    syncThemeButton();
    const btn = $('#theme-toggle');
    if (btn) {
      btn.addEventListener('click', () => {
        const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
        root.dataset.theme = next;
        store.set(next);
        syncThemeButton();
      });
    }
    if (darkQuery) {
      const onChange = () => { if (!store.get()) syncThemeButton(); };
      if (darkQuery.addEventListener) darkQuery.addEventListener('change', onChange);
      else if (darkQuery.addListener) darkQuery.addListener(onChange);
    }
  }

  /* ── Header border once the page scrolls ───────────────── */
  function initHeader() {
    const header = $('.site-header');
    if (!header) return;
    const update = () => header.classList.toggle('is-scrolled', window.scrollY > 4);
    update();
    window.addEventListener('scroll', update, { passive: true });
  }

  /* ── Copy buttons ──────────────────────────────────────── */
  function textFor(btn) {
    const explicit = btn.getAttribute('data-copy');
    if (explicit) return explicit;
    const block = btn.closest('.code-block') || btn.parentElement;
    const code = block && (block.querySelector('pre code') || block.querySelector('pre'));
    if (!code) return '';
    const clone = code.cloneNode(true);
    // Prompts, output and annotations are for reading, not for pasting.
    clone.querySelectorAll('.prompt, .p, [data-nocopy]').forEach((el) => el.remove());
    return clone.textContent.replace(/\n+$/, '');
  }
  async function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } finally { ta.remove(); }
  }
  function initCopy() {
    let live = $('#copy-status');
    if (!live && $('.copy-btn')) {
      live = document.createElement('div');
      live.id = 'copy-status';
      live.className = 'visually-hidden';
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      document.body.appendChild(live);
    }
    document.addEventListener('click', async (event) => {
      const btn = event.target.closest('.copy-btn');
      if (!btn) return;
      const text = textFor(btn);
      if (!text) return;
      // A button may hold its label in .copy-label (beside an icon) or be plain text.
      const label = btn.querySelector('.copy-label') || (btn.children.length ? null : btn);
      if (label && label._copyOriginal == null) label._copyOriginal = label.textContent;
      const original = label ? label._copyOriginal : null;
      try {
        await writeClipboard(text);
        btn.classList.add('is-copied');
        if (label) label.textContent = 'Copied';
        if (live) live.textContent = 'Copied to clipboard';
      } catch {
        if (label) label.textContent = 'Press Ctrl+C';
        if (live) live.textContent = 'Copy failed; select the text and copy it manually';
      }
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(() => {
        btn.classList.remove('is-copied');
        if (label && original !== null) label.textContent = original;
        if (live) live.textContent = '';
      }, 1800);
    });
  }

  /* ── Heading anchors (added where the markup does not already have one) ── */
  function initAnchors() {
    $$('.docs-article :is(h2, h3)[id], [data-anchors] :is(h2, h3)[id]').forEach((h) => {
      if (h.querySelector('.heading-anchor')) return;
      const a = document.createElement('a');
      a.className = 'heading-anchor';
      a.href = `#${h.id}`;
      a.textContent = '#';
      a.setAttribute('aria-label', `Link to “${h.textContent.trim()}”`);
      h.appendChild(a);
    });
  }

  /* ── Docs table of contents ────────────────────────────── */
  function initDocsToc() {
    const nav = $('#docs-toc-nav');
    const toggle = $('#docs-toc-toggle');
    const mobile = window.matchMedia('(max-width: 959.98px)');

    const setOpen = (open) => {
      if (!nav || !toggle) return;
      nav.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };
    if (toggle && nav) {
      if (!toggle.hasAttribute('aria-controls')) toggle.setAttribute('aria-controls', 'docs-toc-nav');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.addEventListener('click', () => {
        const open = !nav.classList.contains('is-open');
        setOpen(open);
        if (open) { const f = $('#docs-filter'); if (f && !mobile.matches) f.focus(); }
      });
      nav.addEventListener('click', (e) => { if (e.target.closest('a') && mobile.matches) setOpen(false); });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && nav.classList.contains('is-open') && mobile.matches) { setOpen(false); toggle.focus(); }
      });
    }

    // Live filter
    const filter = $('#docs-filter');
    const toc = $('.docs-toc');
    if (filter && toc) {
      let empty = $('.docs-toc-empty', toc);
      if (!empty) {
        empty = document.createElement('p');
        empty.className = 'docs-toc-empty';
        empty.hidden = true;
        empty.textContent = 'No sections match.';
        toc.appendChild(empty);
      }
      const items = $$('li', toc);
      const groups = $$('.toc-group', toc);
      const apply = () => {
        const q = filter.value.trim().toLowerCase();
        items.forEach((li) => {
          const own = li.querySelector(':scope > a');
          const text = (own ? own.textContent : li.textContent).toLowerCase();
          const childMatch = q && $$('li > a', li).some((a) => a.textContent.toLowerCase().includes(q));
          li.hidden = Boolean(q) && !text.includes(q) && !childMatch;
        });
        let any = false;
        groups.forEach((g) => {
          const title = $('.toc-group-title', g);
          const titleMatch = q && title && title.textContent.toLowerCase().includes(q);
          if (titleMatch) $$('li', g).forEach((li) => { li.hidden = false; });
          const visible = $$('li', g).some((li) => !li.hidden);
          g.hidden = Boolean(q) && !visible;
          if (!g.hidden) any = true;
        });
        if (!groups.length) any = items.some((li) => !li.hidden);
        empty.hidden = any || !q;
      };
      filter.addEventListener('input', apply);
      filter.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && filter.value) { filter.value = ''; apply(); e.stopPropagation(); }
        if (e.key === 'Enter') {
          const first = $$('a', toc).find((a) => !a.closest('[hidden]'));
          if (first) { e.preventDefault(); first.click(); }
        }
      });
      // "/" focuses the filter, as in most docs sites.
      document.addEventListener('keydown', (e) => {
        if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
        const t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        e.preventDefault();
        if (mobile.matches) setOpen(true);
        filter.focus();
      });
    }

    // Scroll-spy
    const links = $$('.docs-toc a[href^="#"]');
    if (!links.length) return;
    const byId = new Map();
    links.forEach((a) => {
      const id = decodeURIComponent(a.getAttribute('href').slice(1));
      const target = id && document.getElementById(id);
      if (target) byId.set(target, a);
    });
    const targets = Array.from(byId.keys());
    if (!targets.length) return;
    const current = $('#docs-toc-toggle .current');
    const activate = (a) => {
      links.forEach((l) => { l.classList.toggle('is-active', l === a); if (l === a) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current'); });
      if (current && a) current.textContent = a.textContent.trim();
      if (a && !mobile.matches) {
        const sidebar = a.closest('.docs-sidebar');
        if (sidebar) {
          const r = a.getBoundingClientRect(), s = sidebar.getBoundingClientRect();
          if (r.top < s.top + 60 || r.bottom > s.bottom - 20) a.scrollIntoView({ block: 'nearest' });
        }
      }
    };
    const pick = () => {
      // The last target whose top has passed the reading line wins.
      const line = (parseFloat(getComputedStyle(root).getPropertyValue('--header-h')) || 60) + 40;
      let best = null;
      for (const t of targets) { if (t.getBoundingClientRect().top - line <= 0) best = t; else break; }
      if (!best) best = targets[0];
      if ((window.innerHeight + window.scrollY) >= document.documentElement.scrollHeight - 2) best = targets[targets.length - 1];
      activate(byId.get(best));
    };
    let ticking = false;
    window.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { ticking = false; pick(); });
    }, { passive: true });
    pick();
  }

  /* ── Product tour tabs ─────────────────────────────────── */
  function initTour() {
    const tabs = $$('[data-shot-tab]');
    if (!tabs.length) return;
    const panels = $$('[data-shot-panel]');
    const select = (tab, focus) => {
      const key = tab.getAttribute('data-shot-tab');
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
      });
      panels.forEach((p) => { p.hidden = p.getAttribute('data-shot-panel') !== key; });
      if (focus) {
        tab.focus();
        tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
      }
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(tab, false));
      tab.addEventListener('keydown', (e) => {
        let next = null;
        if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
        else if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
        else if (e.key === 'Home') next = tabs[0];
        else if (e.key === 'End') next = tabs[tabs.length - 1];
        if (next) { e.preventDefault(); select(next, true); }
      });
    });
    const initial = tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0];
    select(initial, false);
  }

  /* ── Screenshot lightbox ───────────────────────────────── */
  function initLightbox() {
    const dialog = $('#lightbox');
    const triggers = $$('[data-lightbox]');
    if (!dialog || !triggers.length) return;
    const img = $('.lightbox-figure img', dialog);
    const title = $('.lightbox-caption strong', dialog);
    const text = $('.lightbox-caption span', dialog);
    const count = $('.lightbox-count', dialog);
    const prev = $('.lightbox-nav.prev', dialog);
    const next = $('.lightbox-nav.next', dialog);
    const close = $('.lightbox-close', dialog);
    const supportsDialog = typeof dialog.showModal === 'function';
    let index = 0;
    let opener = null;

    const show = (i) => {
      index = (i + triggers.length) % triggers.length;
      const t = triggers[index];
      const source = t.querySelector('img');
      img.src = t.getAttribute('data-full') || (source && source.currentSrc) || (source && source.src) || '';
      img.alt = (source && source.alt) || '';
      if (title) title.textContent = t.getAttribute('data-title') || '';
      if (text) text.textContent = t.getAttribute('data-caption') || '';
      if (count) count.textContent = `${index + 1} / ${triggers.length}`;
    };
    const open = (i, from) => {
      opener = from || document.activeElement;
      show(i);
      if (supportsDialog) dialog.showModal(); else dialog.setAttribute('open', '');
      document.body.classList.add('lightbox-open');
      if (close) close.focus();
    };
    const shut = () => {
      if (supportsDialog && dialog.open) dialog.close();
      else dialog.removeAttribute('open');
    };
    dialog.addEventListener('close', () => {
      document.body.classList.remove('lightbox-open');
      if (opener && opener.focus) opener.focus();
    });
    triggers.forEach((t, i) => t.addEventListener('click', () => open(i, t)));
    if (prev) prev.addEventListener('click', () => show(index - 1));
    if (next) next.addEventListener('click', () => show(index + 1));
    if (close) close.addEventListener('click', shut);
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); show(index - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); show(index + 1); }
      else if (e.key === 'Escape' && !supportsDialog) { e.preventDefault(); shut(); }
    });
    // Clicking the backdrop (outside the picture and controls) closes it.
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog || e.target.classList.contains('lightbox-stage') || e.target.classList.contains('lightbox-inner')) shut();
    });
  }

  const start = () => {
    initTheme();
    initHeader();
    initCopy();
    initAnchors();
    initDocsToc();
    initTour();
    initLightbox();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
