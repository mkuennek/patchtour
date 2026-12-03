(() => {
  const vh = innerHeight, vw = innerWidth; let words = 0, chars = 0; const seen = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.nodeValue.trim(); if (!t) continue;
    const el = n.parentElement; if (!el || el.closest('[hidden], script, style')) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    const r = document.createRange(); r.selectNodeContents(n); let vis = false;
    for (const b of r.getClientRects()) if (b.width > 1 && b.height > 1 && b.bottom > 0 && b.top < vh && b.right > 0 && b.left < vw) { vis = true; break; }
    if (!vis) continue;
    // clipped by a scrolling ancestor?
    let a = el, clipped = false; const rr = r.getBoundingClientRect();
    for (; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (/(auto|scroll|hidden)/.test(s.overflowY + s.overflowX)) { const p = a.getBoundingClientRect(); if (rr.bottom <= p.top || rr.top >= p.bottom || rr.right <= p.left || rr.left >= p.right) { clipped = true; break; } } }
    if (clipped) continue;
    words += t.split(/\s+/).length; chars += t.length;
  }
  const interactive = [...document.querySelectorAll('a, button, select, [role=button]')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.bottom > 0 && b.top < vh && getComputedStyle(e).visibility !== 'hidden'; }).length;
  return JSON.stringify({ words, controls: interactive });
})()
