// No DOM access here: compare descriptions from two different documents, not coordinates.
export function matchLiveTarget(want, candidates) {
  const norm = (value) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : '';
  const same = (a, b) => Boolean(a && b && norm(a) === norm(b));
  const compatible = (a, b) => (a.role ? a.role === b.role : a.tag === b.tag)
    && Boolean(a.disclosure) === Boolean(b.disclosure)
    && (!a.inputType || a.inputType === b.inputType);
  const byId = want.id && candidates.filter((c) => c.id === want.id && compatible(want, c));
  if (byId?.length === 1) return byId[0];
  const ranked = [];
  for (const c of candidates) {
    if (!compatible(want, c)) continue;
    const inSameRow = same(want.row?.key, c.row?.key) || same(want.row?.id, c.row?.id);
    if ((want.row || c.row) && !inSameRow) continue;
    if (want.group && !same(want.group, c.group)) continue;
    const label = same(want.label, c.label), name = same(want.name, c.name), text = same(want.text, c.text);
    const localPath = want.row ? want.row.path : want.path;
    const path = localPath && localPath === (want.row ? c.row.path : c.path);
    // Never use position to substitute a different named control, e.g. a newly added button.
    if (!(label || name || text || (!want.label && !want.name && !want.text && !c.label && !c.name && !c.text && path))) continue;
    ranked.push([c, 8 * Number(label) + 5 * Number(name) + 4 * Number(text) + Number(path)]);
  }
  ranked.sort((a, b) => b[1] - a[1]);
  return ranked[0] && ranked[0][1] !== ranked[1]?.[1] ? ranked[0][0] : null;
}

// Read-only description, parameterized by the element/document so it is testable without a browser.
export function describeLiveTarget(el) {
  const attr = (node, name) => node.getAttribute(name) ?? '';
  const tidy = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, 240);
  const inputType = el.localName === 'input' ? el.type : '';
  const role = attr(el, 'role') || ({ button: 'button', a: 'link', select: el.multiple ? 'listbox' : 'combobox', textarea: 'textbox', summary: 'button', form: 'form' }[el.localName]
    ?? ({ button: 'button', submit: 'button', reset: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', search: 'searchbox' }[inputType] || (inputType ? 'textbox' : el.isContentEditable ? 'textbox' : '')));
  const labelled = attr(el, 'aria-labelledby').split(/\s+/).filter(Boolean).map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '').join(' ');
  const label = tidy(attr(el, 'aria-label') || labelled || [...(el.labels ?? [])].map((l) => l.textContent).join(' ') || attr(el, 'title') || attr(el, 'placeholder'));
  const text = tidy((role === 'button' || role === 'link' || !role) ? (el.textContent || (inputType ? attr(el, 'value') : '')) : '');
  const structural = (node, limit = null) => {
    const pieces = [];
    for (; node && node !== limit; node = node.parentElement) {
      let n = 1;
      for (let prior = node.previousElementSibling; prior; prior = prior.previousElementSibling) if (prior.localName === node.localName) n++;
      pieces.unshift(`${node.localName}:nth-of-type(${n})`);
    }
    return pieces.join('>');
  };
  const row = el.closest('tr, li, [role="row"], [role="listitem"], article');
  let key = '';
  if (row) {
    const title = row.querySelector('h1, h2, h3, h4, h5, h6, th[scope="row"], [role="rowheader"]') ?? row.cells?.[0];
    const ownText = () => {
      const copy = row.cloneNode(true);
      copy.querySelectorAll('button, a, input, select, textarea, [role="button"], ul, ol, table').forEach((child) => child.remove());
      return copy.textContent;
    };
    key = tidy(attr(row, 'aria-label') || title?.textContent || ownText());
  }
  const dialog = el.closest('dialog, [role="dialog"], [aria-modal="true"]');
  return {
    tag: el.localName, inputType, role, id: el.id || '', name: tidy(attr(el, 'name')), label, text,
    disclosure: el.hasAttribute('aria-expanded') && el.hasAttribute('aria-controls'), path: structural(el),
    group: dialog ? tidy(attr(dialog, 'aria-label') || dialog.querySelector('h1, h2, h3')?.textContent || 'dialog') : '',
    row: row ? { tag: row.localName, id: row.id || attr(row, 'data-id'), key, path: structural(el, row) } : null,
  };
}
