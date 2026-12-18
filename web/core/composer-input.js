/* WizComposerInput — the one implementation of what a person expects from any chat box's input, shared by
 * Chats (shell) and every app with its own human-messaging composer (apps reach it only as WizardApp.composer).
 * It owns: file paste (generic "image.png" renamed pasted-<time>.png), text paste inserted from the paste
 * event's own snapshot, the empty-paste hint, file drag highlight + drop, and the Enter policy.
 * It never reads the clipboard, never uploads and never stores: what to do with files is the caller's onFiles.
 *
 * Why text paste is handled here: dictation apps (Wispr Flow, Superwhisper, MacWhisper) paste with a synthetic
 * Cmd+V and restore the old clipboard straight after; Chrome's default paste re-reads the system clipboard, so
 * on a busy page a long take vanished (Novaire, 21 Oct 2026; wizard-ux #243).
 * Enter policy (one rule, everywhere): with a hardware keyboard Enter sends and Shift+Enter is a new line; touch
 * keyboards keep Enter = new line; Ctrl/Cmd+Enter always sends; IME composition is never interrupted.
 * The zone gets the class `is-file-drag` while files hover over it; each app styles that class with its tokens. */
(() => {
  'use strict';
  if (window.WizComposerInput) return;
  const files = dt => {
    const items = [...(dt?.items || [])].filter(it => it.kind === 'file').map(it => it.getAsFile()).filter(Boolean);
    return items.length ? items : [...(dt?.files || [])];
  };
  const hasFiles = dt => !!dt && ([...(dt.items || [])].some(it => it.kind === 'file') || [...(dt.types || [])].includes('Files') || (dt.files?.length || 0) > 0);
  const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  // Screenshots arrive as "image.png" (or unnamed); give them a name a person can tell apart later.
  const named = list => list.map((f, i) => f.name && f.name !== 'image.png' ? f
    : new File([f], `pasted-${stamp()}${list.length > 1 ? '-' + (i + 1) : ''}.${(String(f.type).split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type }));
  const isMac = () => /Mac|iP(hone|ad)/.test(navigator.platform || navigator.userAgent);
  const EMPTY_PASTE = () => `Paste arrived empty · Wispr Flow: ${isMac() ? '⌃⌘V' : 'Alt+Shift+Z'} pastes your last take`;

  // Insert text at the caret as a paste would: execCommand keeps native undo; setRangeText is the fallback and
  // dispatches the same input event so draft savers and autosize listeners run on both paths.
  function insertText(field, text) {
    if (!field || text == null) return false;
    text = String(text).replace(/\r\n?/g, '\n');
    const doc = field.ownerDocument || document;
    if (doc.activeElement !== field) field.focus({ preventScroll: true });
    const before = field.value;
    let ok = false; try { ok = doc.execCommand('insertText', false, text); } catch (_) {}
    if (!ok || field.value === before) {
      const a = field.selectionStart ?? field.value.length, b = field.selectionEnd ?? a;
      field.setRangeText(text, a, b, 'end');
      field.dispatchEvent(new (doc.defaultView || window).InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: text }));
    }
    return true;
  }

  // A block added to the reply (wizard-ux#2527): always after everything already in the box, never at the caret.
  // A draft keeps exactly one empty line above it, two line breaks (wizard-ux#2783; its trailing whitespace evened
  // out); an empty box gets none.
  // The caret ends after the block. Returns { at, text, removed } so an Undo can put back exactly what was there.
  function appendText(field, block) {
    if (!field || !block) return null;
    const v = field.value, at = v.replace(/\s+$/, '').length, text = (at ? '\n\n' : '') + String(block).replace(/\r\n?/g, '\n'), removed = v.slice(at);
    field.setRangeText(text, at, v.length, 'end');
    const n = field.value.length; try { field.setSelectionRange(n, n); } catch (_) {}
    field.dispatchEvent(new ((field.ownerDocument || document).defaultView || window).InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: text }));
    showEnd(field);
    return { at, text, removed };
  }

  // Text added at the end (a quote, a reply shortcut, a shared item): show the bottom of the box, where the caret and
  // the line to type on are (wizard-ux#3085). The box's own autosize keeps the old scroll on purpose, so this runs
  // after it (the input event), and keeps the bottom in view for the next ~40 frames while the box settles (a width
  // change a moment later re-wraps the text one line taller), until the person scrolls or types.
  function showEnd(field) { keepInView(field, () => { field.scrollTop = field.scrollHeight; return [field]; }); }

  // Words put in at the caret from outside (orb dictation, the native dictation bridge; wizard-ux#3130): show the
  // caret, as typing does. The caret at the end of a textarea is the bottom of the box (showEnd's rule); a caret in the
  // middle of a long draft keeps its own line in view, not the bottom. An input scrolls sideways to the caret; a
  // contenteditable region (and each box around it that scrolls) to the caret's line. Same settle-and-stop rule as
  // showEnd: kept for the next frames while the box grows, ended by the person scrolling or typing.
  function showCaret(field) {
    if (!field) return;
    if (field.isContentEditable) return keepInView(field, () => caretRegion(field), () => field.textContent);
    if (typeof field.selectionEnd !== 'number') return showEnd(field);
    keepInView(field, () => {
      const at = field.selectionEnd, n = field.value.length, input = field.tagName === 'INPUT';
      if (at >= n) { if (input) field.scrollLeft = field.scrollWidth; else field.scrollTop = field.scrollHeight; return [field]; }
      const c = caretAt(field, at); if (!c) return [field];
      if (input) {
        if (c.left < field.scrollLeft) field.scrollLeft = Math.max(0, c.left - c.pad);
        else if (c.left + 2 > field.scrollLeft + field.clientWidth) field.scrollLeft = c.left + 2 + c.pad - field.clientWidth;
      } else if (c.top < field.scrollTop) field.scrollTop = Math.max(0, c.top - c.pad);
      else if (c.top + c.line > field.scrollTop + field.clientHeight) field.scrollTop = c.top + c.line + c.pad - field.clientHeight;
      return [field];
    });
  }
  // One pin for both: place() scrolls and returns the boxes it moved; kept while nothing changed under it.
  function keepInView(field, place, content = () => field.value) {
    if (!field) return;
    const win = (field.ownerDocument || document).defaultView || window, raf = win.requestAnimationFrame, was = content();
    let set = null, frames = 0;
    const pin = () => {
      if (field.isConnected === false || content() !== was) return; // gone, or typed into: the browser shows the caret
      if (set && set.some(([el, top, left]) => el.scrollTop !== top || (el.scrollLeft ?? 0) !== left)) return; // the person scrolled
      set = (place() || []).map(el => [el, el.scrollTop, el.scrollLeft ?? 0]);
      if (typeof raf === 'function' && ++frames < 40) raf.call(win, pin);
    };
    pin();
  }
  // The caret's place inside a textarea or input, in its scroll coordinates: a hidden copy of the field with the same
  // box and font, holding the text up to the caret, then a marker.
  function caretAt(field, at) {
    const doc = field.ownerDocument || document, win = doc.defaultView || window, cs = win.getComputedStyle?.(field);
    if (!cs || !doc.body) return null;
    const input = field.tagName === 'INPUT', m = doc.createElement('div'), mark = doc.createElement('span');
    for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontStretch', 'letterSpacing', 'wordSpacing', 'lineHeight', 'textTransform', 'textIndent', 'tabSize', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'direction']) m.style[k] = cs[k];
    Object.assign(m.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', boxSizing: 'border-box', border: '0', overflow: 'hidden',
      width: field.clientWidth + 'px', whiteSpace: input ? 'pre' : 'pre-wrap', overflowWrap: input ? 'normal' : 'break-word', wordBreak: cs.wordBreak });
    m.textContent = field.value.slice(0, at); mark.textContent = field.value.slice(at, at + 1).replace(/\n/, '') || '.'; m.appendChild(mark);
    doc.body.appendChild(m);
    try { return { top: mark.offsetTop, left: mark.offsetLeft, line: mark.offsetHeight || parseFloat(cs.lineHeight) || 20, pad: parseFloat(input ? cs.paddingRight : cs.paddingBottom) || 0 }; }
    finally { m.remove(); }
  }
  // A contenteditable caret: its line's rectangle, and each scrolling box from the region outwards brought to it.
  // Returns every scrolling box it looked at (moved or not), so the person scrolling any of them ends the keeping.
  function caretRegion(field) {
    const doc = field.ownerDocument || document, win = doc.defaultView || window, sel = win.getSelection?.();
    if (!sel?.rangeCount || !field.contains(sel.focusNode)) return [];
    const range = sel.getRangeAt(0).cloneRange(); range.collapse(false);
    const rect = () => {
      const r = range.getClientRects?.()[0] || range.getBoundingClientRect?.();
      if (r && (r.height || r.top)) return r;
      const n = range.startContainer, el = n.nodeType === 1 ? n.childNodes[range.startOffset - 1] || n : n.parentElement; // an empty line
      return el?.getBoundingClientRect?.() || null;
    };
    const boxes = [];
    for (let el = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement; el; el = el.parentElement) {
      const page = el === doc.scrollingElement, y = page ? 'auto' : win.getComputedStyle(el).overflowY;
      if (el.scrollHeight > el.clientHeight + 1 && (page || /auto|scroll|overlay/.test(y))) {
        const r = rect(); if (!r) break;
        const box = page ? { top: 0, bottom: win.innerHeight } : el.getBoundingClientRect(), top = page ? 0 : box.top + el.clientTop, bottom = page ? box.bottom : top + el.clientHeight;
        if (r.top < top) el.scrollTop -= top - r.top + 4; else if (r.bottom > bottom) el.scrollTop += r.bottom - bottom + 4;
        boxes.push(el);
      }
      if (page) break;
    }
    return boxes;
  }

  // A Ctrl/Cmd+Enter or hardware-keyboard Enter that should send.
  function isSendKey(e) {
    return e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.shiftKey
      && (e.metaKey || e.ctrlKey || !matchMedia('(pointer: coarse)').matches);
  }

  // Delegated on a stable root, so composers that re-render keep working. field/zone are selectors matched with
  // closest() (or elements). Returns unbind().
  function bind(root, opts = {}) {
    if (!root?.addEventListener) throw new TypeError('WizComposerInput.bind needs a root element');
    const match = (t, sel) => !t || !sel ? null : typeof sel === 'string' ? t.closest?.(sel) || null : sel.contains?.(t) ? sel : null;
    const fieldOf = t => { const f = match(t, opts.field || 'textarea'); return f && (f.tagName === 'TEXTAREA' || f.tagName === 'INPUT' || f.isContentEditable) ? f : null; };
    const zoneOf = t => match(t, opts.zone) || fieldOf(t)?.form || null;
    const fieldIn = zone => typeof opts.field === 'string' ? zone?.querySelector(opts.field) : opts.field || zone?.querySelector('textarea');
    const notice = typeof opts.notice === 'function' ? opts.notice : () => {};
    const submit = typeof opts.onSubmit === 'function' ? opts.onSubmit : f => f.form?.requestSubmit();
    const give = (list, field) => { if (typeof opts.onFiles === 'function') opts.onFiles(named(list), field); };

    const onPaste = e => {
      const field = fieldOf(e.target); if (!field) return;
      const got = files(e.clipboardData);
      if (got.length) { e.preventDefault(); give(got, field); return; }
      let text = ''; try { text = e.clipboardData?.getData('text/plain') || ''; } catch (_) {}
      if (text) { e.preventDefault(); insertText(field, text); return; }
      // Empty paste: the dictation app restored its clipboard before the page saw the words. Nothing on the page
      // can recover them; say how to get the take back instead of failing silently.
      const before = field.value;
      setTimeout(() => { if (field.isConnected && field.value === before && field.ownerDocument.activeElement === field) notice(EMPTY_PASTE()); }, 400);
    };
    // File drags over the zone are always claimed (otherwise the browser navigates to the dropped file); text and
    // link drags keep their normal behaviour.
    const onOver = e => {
      const zone = zoneOf(e.target); if (!zone || !hasFiles(e.dataTransfer)) return;
      e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      zone.classList.add('is-file-drag');
    };
    const onLeave = e => {
      const zone = zoneOf(e.target); if (!zone || (e.relatedTarget && zone.contains(e.relatedTarget))) return;
      zone.classList.remove('is-file-drag');
    };
    const onDrop = e => {
      const zone = zoneOf(e.target); if (!zone || !hasFiles(e.dataTransfer)) return;
      e.preventDefault(); zone.classList.remove('is-file-drag');
      const got = files(e.dataTransfer); if (got.length) give(got, fieldOf(e.target) || fieldIn(zone));
    };
    const onKey = e => {
      if (e.defaultPrevented || !isSendKey(e)) return;
      const field = fieldOf(e.target); if (!field || field.tagName === 'INPUT') return;
      e.preventDefault(); submit(field, e);
    };
    const on = [['paste', onPaste], ['dragover', onOver], ['dragleave', onLeave], ['drop', onDrop], ['keydown', onKey]];
    for (const [t, fn] of on) root.addEventListener(t, fn);
    return () => { for (const [t, fn] of on) root.removeEventListener(t, fn); };
  }

  window.WizComposerInput = Object.freeze({ bind, insertText, appendText, showEnd, showCaret, isSendKey, emptyPasteNotice: EMPTY_PASTE });
})();
