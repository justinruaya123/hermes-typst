// A local, per-editor completion; no project or text cache.
globalThis.TypstEditor = (() => {
  'use strict';
  // Keep original offsets and line endings. Only literal Typst headings count;
  // do not interpret examples in raw blocks or nested comments as headings.
  function outline(text) {
    const rows = [];
    let raw = '', comments = 0, math = false;
    for (const match of text.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
      const line = match[0].replace(/[\r\n]+$/, '');
      const markup = !raw && !comments && !math;
      const heading = markup && line.match(/^[ \t]*(=+)(?=[ \t]|$)/);
      rows.push({ start: match.index, end: match.index + line.length,
        computed: markup && /^\s*#heading\s*[(\[]/.test(line),
        blank: !line.trim(), depth: heading ? heading[1].length : 0 });
      for (const [token] of line.matchAll(/`+|\/\*|\*\/|\/\/|\\.|\$/g)) {
        if (raw) {
          if (token === raw) raw = '';
        } else if (token === '/*') comments++;
        else if (comments) { if (token === '*/') comments--; }
        else if (token === '//') break;
        else if (token === '$') math = !math;
        else if (token.startsWith('`')) raw = token;
      }
    }
    if (raw || comments || math) throw Error('Ambiguous scope: unclosed raw block, equation or comment. Select the exact text instead.');
    return rows;
  }

  // Nonempty half-open UTF-16 range. Expansion must contain the entire
  // selection; never silently shrink it or fall back to a larger scope.
  function scope(text, start, end, kind) {
    const splitsPair = i => /[\uD800-\uDBFF]/.test(text[i - 1]) && /[\uDC00-\uDFFF]/.test(text[i]);
    if (typeof text !== 'string' || !Number.isInteger(start) || !Number.isInteger(end) ||
        start < 0 || end > text.length || start >= end || splitsPair(start) || splitsPair(end) ||
        !text.slice(start, end).trim()) throw Error('Select a nonempty source range with valid offsets.');
    if (kind === 'selection') return { start, end };
    if (kind !== 'nearby' && kind !== 'section') throw Error('Unknown edit scope.');

    const rows = outline(text);
    let first = rows.findLastIndex(row => row.start <= start), last = first;
    if (kind === 'nearby') {
      const body = row => row && !row.blank && !row.depth && !row.computed;
      if (body(rows[first])) {
        while (body(rows[first - 1])) first--;
        while (body(rows[last + 1])) last++;
      }
      if (end > rows[last].end) throw Error('Select text within a single paragraph.');
    } else {
      while (first >= 0 && !rows[first].depth) first--;
      if (first < 0) throw Error('No enclosing Typst heading. Select text inside a section.');
      while (last + 1 < rows.length && (!rows[last + 1].depth || rows[last + 1].depth > rows[first].depth)) last++;
      while (rows[last].blank) last--;
      if (rows.slice(first, last + 1).some(row => row.computed)) throw Error('Computed heading: select the exact section instead.');
      if (end > rows[last].end) throw Error('Select text within a single section.');
    }
    return { start: rows[first].start, end: rows[last].end };
  }

  const markup = ['#set text(size: 11pt)', '#set page(margin: 2cm)', '#set par(justify: true)',
    '#show heading: set text(weight: "bold")', '#let ', '#import ""', '#include ""',
    '#figure()', '#image("")', '#table(columns: 2)', '#heading[]', '#align(center)[]',
    '#text[]', '#strong[]', '#emph[]', '#link("")[]', '#pagebreak()', '#bibliography("")', '#outline()'];
  const code = ['rgb("")', 'range()', 'calc.', 'str()', 'int()', 'float()', 'true', 'false', 'none', 'auto', 'return '];
  const math = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'theta', 'lambda', 'sigma', 'omega', 'sqrt()', 'frac(, )', 'infinity', 'integral'];

  // A suffix only, never a replacement. Inline overlays need empty space to
  // the right, so do not offer text over existing characters or indent.
  function predict(text, at = text.length) {
    if (!Number.isInteger(at) || at <= 0 || at > text.length || (at < text.length && !/[\r\n]/.test(text[at]))) return '';
    const line = text.slice(Math.max(0, at - 512), at).split(/[\r\n]/).pop();
    const word = line.match(/[\p{L}_][\p{L}\p{M}\p{N}_-]*$/u)?.[0];
    if (!word || word.length < 2 || word.length > 64) return '';
    const command = line.slice(line.lastIndexOf('#'));
    if (command.startsWith('#')) {
      const snippet = markup.find(item => item.startsWith(command));
      if (snippet) return snippet.slice(command.length);
    }
    const inMath = line.split('$').length % 2 === 0;
    const options = inMath ? math : /#(?:let|if|for|set|show|context)\s|#\{|#\w+\(/.test(line) ? code : [];
    const snippet = options.find(item => item.startsWith(word));
    if (snippet) return snippet.slice(word.length);
    if (word.length < 3) return '';

    // Match a repeated phrase before a nearer but unrelated word. Bound work
    // to a window of rendered text, including lines below the caret.
    const from = Math.max(0, at - 24000), sample = text.slice(from, at + 24000);
    const previous = i => sample.slice(Math.max(0, i - 96), i).match(/([\p{L}\p{M}\p{N}_-]+)[ \t]+$/u)?.[1];
    const context = previous(at - from - word.length);
    let best = '', distance = Infinity;
    for (const match of sample.matchAll(/[\p{L}_][\p{L}\p{M}\p{N}_-]*/gu)) {
      const value = match[0];
      if (!value.startsWith(word) || value.length <= word.length || value.length > 64) continue;
      const rank = Math.abs(from + match.index - at) + (context && context !== previous(match.index) ? sample.length : 0);
      if (rank < distance) { best = value; distance = rank; }
    }
    return best.slice(word.length);
  }
  // Match the panel's visible UTF-16 coordinates: a newline between rendered
  // CodeMirror lines, no invented text for virtualized gaps. Plain fixtures
  // and native preformatted editors may instead have one text container.
  function source(editor, range) {
    if (editor.querySelector('[hidden],.cm-foldPlaceholder,.cm-line [contenteditable=false]')) return {};
    const lines = [...editor.children].filter(el => el.classList.contains('cm-line'));
    if (!lines.length) lines.push(editor);
    let text = '', start;
    for (const line of lines) {
      if (line !== lines[0]) text += '\n';
      if (range && line.contains(range.startContainer)) {
        const prefix = range.cloneRange();
        prefix.selectNodeContents(line);
        prefix.setEnd(range.startContainer, range.startOffset);
        start = text.length + prefix.toString().length;
      }
      const content = line.textContent;
      if (line.childElementCount && line.innerText.replace(/\n$/, '') !== content && line.innerText !== content) return {};
      text += content;
    }
    return { text, start };
  }

  function identity(editor) {
    const file = editor.closest('[data-file-path]');
    const tab = document.querySelector('[role=tab][aria-selected=true],[data-file-path][aria-current=true],.file.active,.file.selected');
    return JSON.stringify([location.href, document.title, file?.dataset.filePath, editor.ariaLabel,
      tab?.dataset.filePath, tab?.title, tab?.textContent]);
  }

  function nativeSuggestion(editor) {
    if (editor.matches('[aria-expanded=true],[aria-activedescendant]:not([aria-activedescendant=""])') ||
        editor.querySelector('.cm-snippetField,.cm-snippetFieldPosition')) return true;
    const area = editor.closest('.cm-editor');
    if (area?.querySelectorAll('.cm-cursor').length > 1) return true;
    return [...document.querySelectorAll('.cm-tooltip-autocomplete,.cm-completionListBox,[role=listbox]')]
      .some(menu => menu.getClientRects().length && getComputedStyle(menu).visibility !== 'hidden');
  }

  /**
   * project is the mounted pathname; enabled() owns review/sidebar eligibility.
   * onInsert({before, after, start, editor}) receives both entire rendered
   * source strings, the insertion offset in before (UTF-16), and the original
   * contenteditable element. Only called for a verified native insertion.
   */
  function mount({ root, listen, enabled, project, info, onInsert }) {
    const ghost = document.createElement('span');
    ghost.id = 'ghost';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = 'position:fixed;pointer-events:none;user-select:none;white-space:pre;opacity:.52';
    ghost.hidden = true;
    root.append(ghost);
    let disposed = false, composing = false, inserting = false, offer, timer, frame;
    const watch = new MutationObserver(dismiss);
    function dismiss() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      watch.disconnect();
      offer = null;
      ghost.hidden = true;
      ghost.textContent = '';
    }
    function eligible(editor) {
      const path = editor.closest?.('[data-file-path]')?.dataset.filePath;
      return !disposed && !composing && !inserting && ghost.isConnected && document.hasFocus() &&
        location.pathname === project && enabled() && document.activeElement === editor &&
        editor.isContentEditable && editor.matches('[contenteditable=true],[contenteditable=plaintext-only]') &&
        (!path || /\.typ$/i.test(path)) && editor.closest('.cm-editor,.cm-content,[data-file-path$=".typ" i]') &&
        !editor.closest('[aria-readonly=true],[aria-disabled=true]') && !nativeSuggestion(editor);
    }
    function snapshot(editor) {
      if (!eligible(editor)) return;
      const selection = document.getSelection();
      if (selection?.rangeCount !== 1 || !selection.isCollapsed || !editor.contains(selection.anchorNode)) return;
      const range = selection.getRangeAt(0);
      const { text, start } = source(editor, range);
      if (start === undefined || !start) return;
      return { editor, text, start, file: identity(editor), node: range.startContainer,
        offset: range.startOffset, range };
    }
    function unchanged(previous, allowRedraw = false) {
      const now = snapshot(previous.editor);
      return now && now.file === previous.file && now.start === previous.start && now.text === previous.text &&
        (allowRedraw || (now.node === previous.node && now.offset === previous.offset)) && now;
    }
    function visible(item) {
      if (ghost.hidden || ghost.textContent !== item.suffix ||
          !ghost.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      const r = ghost.getBoundingClientRect(), caret = item.range.getBoundingClientRect();
      const y = r.top + r.height / 2;
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth &&
        Math.abs(r.left - caret.left) < 1 && Math.abs(r.top - caret.top) < 1 &&
        item.editor.contains(document.elementFromPoint(r.left, y)) &&
        item.editor.contains(document.elementFromPoint(r.right - 1, y));
    }
    function show(previous) {
      // Highlighting may replace text nodes just after input. Rebind only
      // before showing anything; a painted offer is tied to exact DOM nodes.
      const item = unchanged(previous, true);
      if (!item) return;
      item.suffix = predict(item.text, item.start);
      if (!item.suffix.trim()) return;
      const rect = item.range.getBoundingClientRect();
      if (!rect.height) return;
      const style = getComputedStyle(item.editor);
      Object.assign(ghost.style, { left: rect.left + 'px', top: rect.top + 'px', color: style.color,
        fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight,
        letterSpacing: style.letterSpacing, lineHeight: rect.height + 'px' });
      ghost.textContent = item.suffix;
      ghost.hidden = false;
      if (!visible(item)) return dismiss();
      watch.observe(item.editor, { subtree: true, characterData: true, childList: true,
        attributeFilter: ['aria-expanded', 'aria-activedescendant', 'data-file-path', 'contenteditable'] });
      // A queued suggestion cannot consume Tab before it has been painted.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => { offer = item; });
      });
    }
    async function accept(item) {
      const { editor, text: before, start, suffix, file, node, offset } = item;
      inserting = true;
      try {
        // End Chromium's previous typing group without writing to the DOM.
        // Inserting via the native command keeps the editor's own undo path.
        const selection = document.getSelection();
        selection.removeAllRanges();
        selection.collapse(node, offset);
        const ok = document.execCommand('insertText', false, suffix);
        // Allow CodeMirror to reconcile the native edit before auditing it.
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        if (disposed || location.pathname !== project) return;
        const after = source(editor).text;
        if (!ok || !editor.isConnected || file !== identity(editor) ||
            after !== before.slice(0, start) + suffix + before.slice(start)) {
          info('Check the editor. Could not verify the completion.');
          return;
        }
        onInsert({ before, after, start, editor });
      } finally { inserting = false; }
    }
    function keydown(event) {
      if (!event.isTrusted || disposed) return;
      const item = offer;
      if (!item || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat ||
          event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.target !== item.editor ||
          !['Tab', 'Escape'].includes(event.key) || watch.takeRecords().length || !unchanged(item) || !visible(item)) {
        dismiss();
        return;
      }
      dismiss();
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Tab') accept(item).catch(error => info(error.message));
    }
    function input(event) {
      if (!event.isTrusted || event.isComposing || event.inputType !== 'insertText' || !event.data || inserting) return;
      dismiss();
      const item = snapshot(event.target);
      if (item && item.text.slice(0, item.start).endsWith(event.data)) timer = setTimeout(() => show(item), 95);
    }
    function moved() {
      if (offer && !unchanged(offer)) dismiss();
    }
    const handlers = [
      [document, 'input', input], [document, 'keydown', keydown], [document, 'selectionchange', moved],
      [document, 'compositionstart', () => { composing = true; dismiss(); }],
      [document, 'compositionend', () => { composing = false; dismiss(); }],
      [document, 'pointerdown', dismiss], [document, 'scroll', dismiss], [document, 'focusout', dismiss],
      [window, 'blur', dismiss], [window, 'resize', dismiss]
    ];
    for (const [target, type, fn] of handlers) listen(target, type, fn, true);
    return { dispose() {
      disposed = true;
      dismiss();
      ghost.remove();
      for (const [target, type, fn] of handlers) target.removeEventListener(type, fn, true);
    } };
  }
  return { scope, predict, mount };
})();
if (typeof module !== 'undefined') module.exports = globalThis.TypstEditor;
