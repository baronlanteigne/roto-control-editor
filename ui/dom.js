/** document.createElement with properties and children. */
export function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

const closed = new Set();   // the sections folded, by title: kept between redraws

/** A part of the panel with a title to fold it by. */
export function section(className, title, ...children) {
  const d = el('details', { className, open: !closed.has(title) }, el('summary', {}, el('h3', { textContent: title })), ...children);
  d.ontoggle = () => (d.open ? closed.delete(title) : closed.add(title));
  return d;
}

const shown = new WeakMap();   // root → { sig, identity } of what it shows
const armed = new WeakMap();   // input → stops its commitOnLeave

/** A field typed into: a text or number input. */
const isTextField = (e) => e?.tagName === 'INPUT' && (e.type === 'text' || e.type === 'number');

/**
 * Rebuilds root's children only when sig (what it shows) changed, so a redraw doesn't interrupt typing.
 * identity: what the inputs edit (e.g. the doc and slot). While it stays the same, focus stays on the element with the
 * same data-key, and text typed there but not committed yet is kept, caret and selection too; once it changes, neither
 * is: that text was for something else. A redraw never commits: only the person's own change, blur or Enter does.
 * (Builders give inputs a defaultValue; change handlers set defaultValue = value when they commit.)
 */
export function patch(root, sig, build, identity) {
  const last = shown.get(root);
  if (last?.sig === sig) return;
  shown.set(root, { sig, identity });
  const focused = root.contains(document.activeElement) ? document.activeElement : null;
  const active = !!last && last.identity === identity ? focused : null;
  const key = active?.dataset.key;
  const field = isTextField(active);
  const typed = field && active.value !== active.defaultValue ? active.value : null;
  const caret = field ? caretOf(active) : null;
  const children = build();
  if (focused) disarm(focused);
  root.replaceChildren(...children);
  const next = key && root.querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (!next) return;
  if (typed !== null) {
    next.value = typed;
    commitOnLeave(next);
  }
  next.focus();
  if (field && isTextField(next)) putCaret(next, caret);
}

/**
 * The focused element is about to be taken out. Chrome blurs it as it goes, which fires its change (if typed in) and
 * blur: neither may commit, that text is half typed (it lives on in the field built in its place, if there is one).
 */
function disarm(focused) {
  focused.onchange = focused.onblur = focused.onfocusout = null;
  armed.get(focused)?.();
}

/** A text field's selection: [start, end, direction]. Null for a number input: it has no selection API. */
function caretOf(input) {
  try {
    return input.selectionStart == null ? null : [input.selectionStart, input.selectionEnd, input.selectionDirection];
  } catch {
    return null;   // older browsers throw there
  }
}

/** Puts the selection back. A number input's can't be set: setting its value while focused puts the caret at the end. */
function putCaret(input, caret) {
  if (caret) {
    try {
      input.setSelectionRange(...caret);
      return;
    } catch {
      // no selection API after all: the end, as for a number input
    }
  }
  const value = input.value;
  input.value = '';
  input.value = value;
}

/**
 * Text put back by script fires no change event when the person leaves the field (Chrome only fires one after typing),
 * so it would be lost: on the next blur or Enter, fire one. If a real change came first, its handler set
 * defaultValue = value, and this does nothing. A redraw that takes the field out stops this first (disarm).
 */
function commitOnLeave(input) {
  const stop = () => {
    input.removeEventListener('blur', done);
    input.removeEventListener('keydown', enter);
    armed.delete(input);
  };
  const done = () => {
    stop();
    if (input.value !== input.defaultValue) input.dispatchEvent(new Event('change'));
  };
  const enter = (e) => { if (e.key === 'Enter') done(); };
  input.addEventListener('blur', done);
  input.addEventListener('keydown', enter);
  armed.set(input, stop);
}

/**
 * A click or tap into a text or number field that isn't focused selects all of it, so typing replaces it: select() on
 * focus, and the mouseup after it doesn't drop that to a caret. A click into the focused field places the caret as usual;
 * Tab selects all by itself (Chrome); patch's focus puts back the selection there was, as nothing was pressed.
 */
export function selectOnClick() {
  let pressed = null;   // a field pressed while not focused: its focus selects all
  let kept = null;      // the field selected so: the mouseup that follows leaves it selected
  // the field may have been redrawn (patch) between the press and the mouseup: the one with its data-key then
  const same = (a, b) => a === b || (!!a.dataset.key && a.dataset.key === b.dataset?.key);
  document.addEventListener('pointerdown', (e) => {
    pressed = isTextField(e.target) && document.activeElement !== e.target ? e.target : null;
    kept = null;
  }, true);
  document.addEventListener('focusin', (e) => {
    if (e.target !== pressed) return;
    pressed = null;
    e.target.select();
    kept = e.target;
  });
  document.addEventListener('mouseup', (e) => {
    const field = kept;
    kept = null;
    if (!field || !isTextField(e.target) || !same(field, e.target)) return;
    e.preventDefault();
    // a redraw since can't put back a number field's selection (no selection API: patch leaves the caret at the end)
    if (e.target.selectionStart == null || e.target.selectionStart === e.target.selectionEnd) e.target.select();
  }, true);
}
