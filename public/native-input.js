import { nativeWindow } from '../shared/native-context.js';
import { compose, decompose, isHangul, startsWith } from '../shared/hangul-jamo.js';

const isReturn = type => type === 'insertLineBreak' || type === 'insertParagraph';
const isCellDelete = type => type === 'deleteContentBackward' || type === 'deleteContentForward';
const insertTextTypes = new Set(['insertText','insertCompositionText','insertFromComposition','insertReplacementText','insertTranspose']);
const isTextEdit = type => insertTextTypes.has(type) || type.startsWith('delete');

/**
 * A modern contenteditable editing host, not a keyboard decoder.
 * InputEvent target ranges describe UTF-16 edits; the browser owns composition
 * and its DOM until completion. No keyCode, timer or language-specific rules.
 */
export function createNativeInput(
  input,
  {
    onEdit,
    onPreedit = () => {},
    onCommand = () => {},
    onUnsupported = () => {},
    onCompositionChange = () => {},
    onInvalidated = () => {},
    onReset = () => {},
    // iOS edits Hangul by replacing the character before the caret and keeps
    // that syllable across script DOM changes. A lead character before the
    // projected text mirrors what the keyboard still believes is there.
    replacementLead = false
  }
) {
  let committed = input.textContent,
    pending = null,
    session = null,
    preview = '',
    lead = null,
    cut = null,
    cutTimer = 0;
  const SENTINEL = '\u200B';
  const leadText = () => lead?.dom ?? '';
  const dom = () => (lead ? lead.dom + committed.slice(lead.own.length) : committed);
  // DOM offset to projected offset. A merged lead character also carries
  // `own`, projected text the keyboard fused into its remembered syllable.
  const project = point => (lead ? (point < lead.dom.length ? 0 : point - lead.dom.length + lead.own.length) : point);
  function makeLead(previous, keep) {
    if (!replacementLead) return null;
    const last = [...previous].at(-1);
    return keep && isHangul(last) ? { dom: last, keys: decompose(last), own: '' } : { dom: SENTINEL, keys: [], own: '' };
  }
  if (replacementLead) {
    committed = '';
    lead = makeLead('', false);
    input.textContent = lead.dom;
  }

  function offset(node, index) {
    if (node !== input && !input.contains(node)) return null;
    const range = document.createRange();
    range.selectNodeContents(input);
    try {
      range.setEnd(node, index);
    } catch {
      return null;
    }
    return range.toString().length;
  }
  function selection() {
    const selected = document.getSelection();
    const length = dom().length;
    if (!selected?.rangeCount) return { selectionStart: project(length), selectionEnd: project(length) };
    const range = selected.getRangeAt(0);
    const start = offset(range.startContainer, range.startOffset),
      end = offset(range.endContainer, range.endOffset);
    return { selectionStart: project(start ?? length), selectionEnd: project(end ?? length) };
  }
  function target(event) {
    const ranges = event.getTargetRanges();
    if (ranges.length !== 1) return null;
    const range = ranges[0],
      start = offset(range.startContainer, range.startOffset),
      end = offset(range.endContainer, range.endOffset);
    return start === null || end === null ? null : { start, end };
  }
  function show(text = '', range = { start: 0, end: 0, before: committed }) {
    preview = text;
    onPreedit(text, range);
  }
  function replaceDOM(projected, caret = projected.length, anchor = caret) {
    const shift = lead ? lead.dom.length - lead.own.length : 0;
    const text = leadText() + (lead ? projected.slice(lead.own.length) : projected);
    caret += shift; anchor += shift;
    input.textContent = text;
    // Resetting a background input context must not move focus out of help or
    // another control. A focused editing host still receives its native caret.
    if (document.activeElement !== input && !input.contains(document.activeElement)) return;
    const range = document.createRange();
    if (input.firstChild) {
      range.setStart(input.firstChild, Math.max(0, Math.min(anchor, text.length)));
      range.setEnd(input.firstChild, Math.max(0, Math.min(caret, text.length)));
    } else {
      range.setStart(input, 0);
      range.collapse(true);
    }
    const selected = document.getSelection();
    selected.removeAllRanges();
    selected.addRange(range);
  }
  function clearDOM(previous = '', keep = false) {
    committed = '';
    pending = null;
    lead = makeLead(previous, keep);
    replaceDOM('');
  }
  function descriptor(before, after, range, inputType) {
    if (!range) return null;
    const { start, end } = range;
    const length = after.length - before.length + end - start;
    if (
      start < 0 ||
      end < start ||
      end > before.length ||
      length < 0 ||
      !after.startsWith(before.slice(0, start)) ||
      !after.endsWith(before.slice(end))
    )
      return null;
    const edit = { before, start, end, text: after.slice(start, start + length), after, inputType, ...selection() };
    if (!lead) return edit;
    const L = lead.dom.length;
    if (start < L || !before.startsWith(lead.dom) || !after.startsWith(lead.dom)) return null;
    const own = lead.own;
    return { ...edit, before: own + before.slice(L), after: own + after.slice(L), start: start - L + own.length, end: end - L + own.length };
  }
  function accept(edit) {
    if (!edit || edit.before !== committed) {
      replaceDOM(committed);
      onUnsupported('missingNativeRange');
      return false;
    }
    if (edit.after !== edit.before && onEdit(edit) === false) {
      replaceDOM(committed, edit.start);
      onUnsupported(edit.inputType);
      return false;
    }
    committed = edit.after;
    // Compact only after a completed edit, never while an IME owns the DOM.
    // Keep recent graphemes and the selection; clearing the whole host would
    // detach a provisional Korean syllable just before native reconversion.
    const window = nativeWindow(committed, edit.selectionStart, edit.selectionEnd);
    if (window) {
      if (lead && window.start > 0) lead = makeLead('', false);
      committed = committed.slice(window.start, window.end);
      replaceDOM(committed, edit.selectionEnd - window.start, edit.selectionStart - window.start);
    }
    return true;
  }
  function finish() {
    const ended = session;
    if (!ended) return;
    session = null;
    pending = null;
    onCompositionChange(false);
    show();
    if (!ended.valid) {
      clearDOM();
      onInvalidated();
      return;
    }
    const after = input.textContent;
    if (after === ended.before) return;
    accept(descriptor(ended.before, after, ended.range, 'insertCompositionText'));
  }
  function reset(keep = true) {
    if (cut) settle();
    const previous = input.textContent;
    pending = null;
    committed = '';
    show();
    onReset();
    if (session) {
      // Changing the native DOM while IME owns it destroys its replacement range.
      session.valid = false;
    } else clearDOM(previous, keep);
  }
  // Projected text [0, own) becomes `text`; the DOM already shows the result.
  function replaceOwn(own, next, text) {
    const before = committed,
      after = text + before.slice(own.length);
    lead = next;
    if (after !== before) {
      const edit = { before, start: 0, end: own.length, text, after, inputType: 'insertReplacementText', selectionStart: text.length, selectionEnd: text.length };
      if (onEdit(edit) === false) {
        committed = '';
        lead = makeLead('', false);
        replaceDOM('');
        onUnsupported('insertReplacementText');
        return false;
      }
    }
    committed = after;
    if (input.textContent !== dom()) replaceDOM(committed, text.length);
    return true;
  }
  function eraseBefore() {
    committed = '';
    if (input.textContent !== dom()) replaceDOM('');
    onCommand('deleteContentBackward');
  }
  const keysOf = text => {
    const keys = [];
    for (const ch of text) {
      const part = decompose(ch);
      if (!part) return null;
      keys.push(...part);
    }
    return keys;
  };
  // The keyboard rewrote the lead region (lead.dom is what the DOM now shows
  // there). Only keys beyond the remembered syllable are projected; fewer
  // keys than remembered mean Backspace reached the character before.
  function settle() {
    clearTimeout(cutTimer);
    cut = null;
    const { dom: region, keys: held, own } = lead,
      keys = keysOf(region);
    if (keys && held.length && startsWith(keys, held)) {
      const chars = [...region];
      for (let i = 1; i <= chars.length; i++) {
        const prefix = chars.slice(0, i).join('');
        if (keysOf(prefix).length === held.length) {
          replaceOwn(own, { dom: prefix, keys: held, own: '' }, region.slice(prefix.length));
          return;
        }
      }
      const fresh = compose(keys.slice(held.length));
      replaceOwn(own, { dom: region, keys: held, own: fresh }, fresh);
    } else if (keys && startsWith(held, keys)) {
      if (own) replaceOwn(own, { ...lead, own: '' }, '');
      lead = keys.length ? { dom: region, keys, own: '' } : makeLead('', false);
      eraseBefore();
    } else {
      if (own) replaceOwn(own, { ...lead, own: '' }, '');
      lead = makeLead('', false);
      eraseBefore();
      if (!region) return;
      replaceDOM(region);
      accept({ before: '', start: 0, end: 0, text: region, after: region, inputType: 'insertText', selectionStart: region.length, selectionEnd: region.length });
    }
  }
  function command(type) {
    if (session) return false;
    reset(false);
    onCommand(type);
    return true;
  }
  function addCompositionRange(range, before) {
    if (!session.range) {
      session.range = range;
      return;
    }
    const old = session.range;
    const draftEnd = before.length - (session.before.length - old.end);
    const original = (point, end) =>
      point <= old.start ? point : point >= draftEnd ? point + old.end - draftEnd : end ? old.end : old.start;
    session.range = {
      start: Math.min(old.start, original(range.start, false)),
      end: Math.max(old.end, original(range.end, true))
    };
  }
  // The caret never stands inside the lead: typing there would edit text the
  // keyboard believes is behind it.
  function keepCaretAfterLead() {
    if (!lead?.dom || session || cut || document.activeElement !== input) return;
    const { selectionStart, selectionEnd } = selection();
    const selected = document.getSelection(), range = selected?.rangeCount && selected.getRangeAt(0);
    const start = range && offset(range.startContainer, range.startOffset);
    if (start === null || start === undefined || start >= lead.dom.length) return;
    replaceDOM(committed, Math.max(selectionEnd, lead.own.length), Math.max(selectionStart, lead.own.length));
  }
  input.addEventListener('focus', keepCaretAfterLead);
  document.addEventListener('selectionchange', keepCaretAfterLead);
  input.addEventListener('compositionstart', () => {
    if (session?.ending) finish();
    if (cut) settle();
    session = { before: dom(), range: null, valid: input.textContent === dom(), ending: false };
    pending = null;
    onCompositionChange(true);
  });
  input.addEventListener('compositionend', (event) => {
    if (!session) return;
    session.ending = true;
    if (!session.valid) {
      finish();
      return;
    }
    const edit = descriptor(session.before, input.textContent, session.range, 'insertCompositionText');
    // UI Events allows the final input before or after compositionend. The DOM
    // is authoritative; data only tells us whether that final change is here.
    if (input.textContent === session.before && !event.data) finish();
    else if (edit?.text === event.data) finish();
  });
  // Clipboard and drag data never enter the browser's rich-editing algorithm.
  function insertTransfer(event, transfer, range, type) {
    event.preventDefault();
    pending = null;
    if (session || !range) return;
    if (transfer && !transfer.types.includes('text/plain')) return;
    const text = transfer ? transfer.getData('text/plain') : event.data;
    if (!text) return;
    const before = input.textContent;
    if (before !== dom()) return;
    const after = before.slice(0, range.start) + text + before.slice(range.end);
    const edit = descriptor(before, after, range, type);
    if (!edit) return;
    const caret = edit.start + edit.text.length;
    replaceDOM(edit.after, caret);
    accept({ ...edit, selectionStart: caret, selectionEnd: caret });
  }
  function selectionRange() {
    const { selectionStart: start, selectionEnd: end } = selection();
    return { start, end };
  }
  input.addEventListener('paste', (e) => insertTransfer(e, e.clipboardData, selectionRange(), 'insertFromPaste'));
  input.addEventListener('dragover', (e) => e.preventDefault());
  input.addEventListener('drop', (e) => insertTransfer(e, e.dataTransfer, selectionRange(), 'insertFromDrop'));
  input.addEventListener('beforeinput', (event) => {
    const type = event.inputType;
    if (/^insertFrom(?:Paste|Drop|Yank)/.test(type) || event.dataTransfer) {
      if (event.cancelable) insertTransfer(event, event.dataTransfer, target(event), type);
      return;
    }
    if (!isTextEdit(type) && !isReturn(type)) {
      if (event.cancelable) event.preventDefault();
      pending = null;
      onUnsupported(type);
      return;
    }
    if (session?.ending && (isReturn(type) || isCellDelete(type))) finish();
    const before = input.textContent,
      range = target(event);
    if (cut) {
      // The replacement half of the keyboard's delete-then-insert.
      if (insertTextTypes.has(type) && range && range.start === lead.dom.length && range.end === range.start && before === lead.dom) {
        pending = { before, range, inputType: type, cut: true };
        return;
      }
      settle();
      if (event.cancelable) event.preventDefault();
      pending = null;
      if (isCellDelete(type)) eraseBefore();
      return;
    }
    if (lead?.dom && !session && range && range.start < lead.dom.length) {
      const L = lead.dom.length;
      if (type === 'deleteContentBackward' && range.end === L && before === lead.dom && lead.keys.length) {
        // Wait for the replacement the keyboard may insert at once.
        pending = { before, range, inputType: type, cut: true };
        return;
      }
      if (event.cancelable) {
        event.preventDefault();
        pending = null;
        if (isCellDelete(type)) eraseBefore();
      } else pending = { before, range, inputType: type, rejected: true };
      return;
    }
    if (!session && (event.isComposing || type === 'insertCompositionText')) {
      // The browser says this is a draft, but we did not observe its start.
      // Never reinterpret an unknown native composition as committed text.
      session = { before: dom(), range: null, valid: false, ending: false };
      onCompositionChange(true);
      onUnsupported('compositionLifecycle');
    }
    if (session) {
      if (!range) session.valid = false;
      else if (session.valid) addCompositionRange(range, before);
      pending = { before, range, inputType: type, composition: true };
      return;
    }
    if (isReturn(type) || (isCellDelete(type) && range && range.start === range.end)) {
      if (event.cancelable) {
        event.preventDefault();
        command(type);
      } else pending = { before, range, inputType: type, command: true };
      return;
    }
    if (!isTextEdit(type) || type === 'insertFromDrop' || !range) {
      if (event.cancelable) event.preventDefault();
      pending = { before, range, inputType: type, rejected: true };
      onUnsupported(!range ? 'missingNativeRange' : type);
      return;
    }
    pending = { before, range, inputType: type };
  });
  input.addEventListener('input', (event) => {
    const transaction = pending;
    pending = null;
    const after = input.textContent;
    if (session) {
      if (!transaction || !descriptor(transaction.before, after, transaction.range, event.inputType))
        session.valid = false;
      if (session.ending) {
        finish();
        return;
      }
      if (session.valid) {
        const edit = descriptor(session.before, after, session.range, 'insertCompositionText');
        if (edit) show(edit.text, { start: edit.start, end: edit.end, before: edit.before });
        else session.valid = false;
      }
      return;
    }
    if (transaction?.cut) {
      // The DOM after the lead is empty, so the whole host is the region.
      lead = { ...lead, dom: after };
      if (transaction.inputType.startsWith('delete')) {
        cut = true;
        clearTimeout(cutTimer);
        cutTimer = setTimeout(() => cut && settle(), 60);
      } else settle();
      return;
    }
    if (!transaction) {
      if (after !== dom()) {
        replaceDOM(committed);
        onUnsupported('missingNativeRange');
      }
      return;
    }
    if (transaction.command) {
      replaceDOM(committed);
      command(transaction.inputType);
      return;
    }
    if (transaction.rejected) {
      replaceDOM(committed);
      return;
    }
    accept(descriptor(transaction.before, after, transaction.range, transaction.inputType));
  });
  for (const type of ['copy', 'cut'])
    input.addEventListener(type, (event) => {
      if (session) return;
      event.preventDefault();
      onUnsupported('selection');
    });
  return {
    get composing() {
      return !!session;
    },
    get preedit() {
      return preview;
    },
    get text() {
      return committed;
    },
    get lead() {
      return lead ? lead.dom : '';
    },
    cancel: reset,
    reset,
    command
  };
}
