/**
 * The screens' tests drive Kvell's own date and time fields (kvellDateField, kvellTimeField) only
 * through here, so restyling a field (its markup, its classes) changes this file and no screen's
 * test. What a field offers a screen is its interface: `value`, `label`, `hint`, `error`,
 * `invalid`, `unreadable`, and a `change` event; a person types into its one text box and hears its
 * error through that box's accessible description. This file is the one place that finds the box.
 *
 *   isKvellField(node)                  a Kvell date or time field
 *   typeInto(control, text, options)    type as a person does and leave the box (a `change`), or press
 *                                       Enter (`{ how: 'enter' }`), or Escape (`{ how: 'escape' }`, which
 *                                       bubbles out to whatever closes), or keep typing (`{ how: 'input' }`).
 *                                       A plain control (input, select, textarea) gets its value (or a
 *                                       checkbox its `checked`) and the events in `native` (default
 *                                       ['input']): screens differ in what a plain box's change does.
 *                                       `settle` is how long to wait after (default one microtask, flush);
 *                                       a screen that re-renders after a timer passes testSupport's flushTask.
 *                                       Any other `how` throws, so a typo never types without leaving.
 *   pressIn(field, key)                 a key pressed in the box (it bubbles out, as a person's does)
 *   shownError(field)                   the error the field shows, read from the page (its box's description,
 *                                       less its hint and any error shared from its pair); '' when none
 *   descriptionOf(field)                the words the box is described by: hint, error, a shared error
 *   shownText(field)                    what the box shows ("7:30 AM", or text as typed)
 *   labelOf(field)                      the label tied to the box
 *   shownHint(field)                    the hint the box is described by, or ''
 *   markedWrong(field)                  the box is marked invalid for a screen reader
 *   ariaInvalidOf(field)                the box's aria-invalid exactly as written ('true', 'false' or null)
 *   markedRequired(field)               the box is marked required for a screen reader
 *   errorsOf(nodes)                     each node's error words, in order: a field's shownError (none when
 *                                       it shows none), otherwise the node's text
 */
import { flush } from './testSupport';

export const isKvellField = (node) => /^C-KVELL-(DATE|TIME)-FIELD$/.test(node?.tagName ?? '');

/** The field's one text box. */
function boxOf(field) {
    return field.shadowRoot.querySelector('input');
}

const HOWS = ['change', 'enter', 'escape', 'input'];

export async function typeInto(control, text, { how = 'change', native = ['input'], settle = flush } = {}) {
    if (!HOWS.includes(how)) throw new Error(`typeInto: how must be one of ${HOWS.join(', ')}, not "${how}".`);
    if (isKvellField(control)) {
        const box = boxOf(control);
        box.value = text;
        box.dispatchEvent(new CustomEvent('input'));
        if (how === 'enter') box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        else if (how === 'escape') box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        else if (how === 'change') box.dispatchEvent(new CustomEvent('change'));
    } else {
        if (control.type === 'checkbox') control.checked = text;
        else control.value = text;
        for (const name of native) control.dispatchEvent(new CustomEvent(name));
    }
    await settle();
}

export async function pressIn(field, key) {
    boxOf(field).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }));
    await flush();
}

/** The words the box's description points at, in order (hint, error, an error shared with its pair). */
export function descriptionOf(field) {
    const box = boxOf(field);
    return (box.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .filter(Boolean)
        .map((id) => field.shadowRoot.querySelector(`[id="${id}"]`)?.textContent ?? '');
}

export function shownError(field) {
    // What the page says, in the order the field describes its box: hint, its own error, a pair's error.
    const words = descriptionOf(field);
    if (field.hint && words[0] === field.hint) words.shift();
    // An error shared from the other box of a pair is read with this one but shown under the other.
    if (words.length === 1 && field.sharedError && words[0] === field.sharedError && words[0] !== field.error) return '';
    return words[0] ?? '';
}

export const shownText = (field) => boxOf(field).value;

export const labelOf = (field) => field.shadowRoot.querySelector(`label[for="${boxOf(field).id}"]`)?.textContent ?? '';

export const shownHint = (field) => (field.hint ? descriptionOf(field)[0] ?? '' : '');

export const markedWrong = (field) => boxOf(field).getAttribute('aria-invalid') === 'true';

export const ariaInvalidOf = (field) => boxOf(field).getAttribute('aria-invalid');

export const markedRequired = (field) => boxOf(field).getAttribute('aria-required') === 'true';

export const errorsOf = (nodes) => nodes.flatMap((n) => (isKvellField(n) ? [shownError(n)].filter(Boolean) : [n.textContent]));
