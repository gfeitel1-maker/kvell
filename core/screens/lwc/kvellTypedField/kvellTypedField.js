// @ts-check
/**
 * What Kvell's typed fields (kvellDateField, kvellTimeField) share: a text box that reads what is
 * typed when the admin leaves it or presses Enter, shows it the Kvell way, and keeps text it can't
 * read as the value (never a blank that would wipe a saved one), saying so under the box (U5).
 * LWC can't share a template, so each field keeps its own; this is the JavaScript they share,
 * working on the field itself: its `text` (what the box shows), `_value`, `editing` and `cantRead`.
 *
 *   fieldIds(prefix)                 -> { uid, inputId, hintId, errorId }, unique on the page
 *   shownError(field, unreadable)    -> the screen's error first, else the field's own words while
 *                                       what was typed can't be read, else ''
 *   describedBy(field)               -> the hint's and the shown error's ids, or null
 *   takeValue(field, value, text)    -> a value from the screen; shown as `text` unless the admin is typing,
 *                                       or it is the unreadable text the field just gave the screen
 *   typing(field, event)             -> the box's input: kept as typed, the event kept inside the field
 *   commit(field, read, show)        -> what is typed, read by `read` ('' blank, null unreadable) and
 *                                       shown by `show`; `change` fired when the value changed, and
 *                                       always when it can't be read
 *   focusInput(field)                -> focus the box itself
 *
 * Plain JavaScript with no Salesforce import.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 * @typedef {object} TypedField the field itself (kvellDateField, kvellTimeField)
 * @property {string} text what the box shows
 * @property {string | null | undefined} _value
 * @property {boolean} editing
 * @property {boolean} cantRead
 * @property {string} [error] the screen's error
 * @property {string} [hint]
 * @property {string} [hintId]
 * @property {string} [errorId]
 * @property {string} [shownError]
 * @property {Pick<ParentNode, 'querySelector'> | null} template its shadow root (LWC's type allows null, for a light-DOM component; these fields use shadow DOM)
 * @property {(event: Event) => boolean} dispatchEvent
 */

let nextId = 1;

/** @param {string} prefix */
export function fieldIds(prefix) {
    const uid = `${prefix}-${nextId++}`;
    return { uid, inputId: `${uid}-input`, hintId: `${uid}-hint`, errorId: `${uid}-error` };
}

/**
 * @param {TypedField} field
 * @param {string} unreadable
 * @returns {string}
 */
export function shownError(field, unreadable) {
    return field.error || (field.cantRead ? unreadable : '');
}

/**
 * @param {TypedField} field
 * @returns {string | null}
 */
export function describedBy(field) {
    return [field.hint ? field.hintId : '', field.shownError ? field.errorId : ''].filter(Boolean).join(' ') || null;
}

/**
 * @param {TypedField} field
 * @param {string | null | undefined} value
 * @param {string} text
 */
export function takeValue(field, value, text) {
    // The screen handing back the text the field just said it can't read changes nothing: the box
    // keeps it, and keeps saying how to write it.
    if (field.cantRead && value === field._value) return;
    field._value = value;
    if (!field.editing) {
        field.text = text;
        field.cantRead = false;
    }
}

/**
 * @param {TypedField} field
 * @param {Event & { target: HTMLInputElement }} event
 */
export function typing(field, event) {
    // The box's own input event stays inside: the screen hears one change, with what was typed read.
    event.stopPropagation();
    field.editing = true;
    field.text = event.target.value;
    field.cantRead = false;
}

/**
 * @param {TypedField} field
 * @param {(typed: string) => string | null} read
 * @param {(value: string) => string} show
 */
export function commit(field, read, show) {
    field.editing = false;
    const typedText = String(field.text ?? '').trim();
    const got = typedText ? read(typedText) : '';
    field.cantRead = got === null;
    if (got) field.text = show(got);
    // These fields use shadow DOM, so their template is never null (it is only for light-DOM components).
    const input = /** @type {Pick<ParentNode, 'querySelector'>} */ (field.template).querySelector('input');
    if (input) input.value = field.text;
    // Unreadable text stays the value, as typed: never a blank that would wipe a saved one.
    const next = got ?? typedText;
    if (next !== field._value || got === null) {
        field._value = next;
        field.dispatchEvent(new CustomEvent('change'));
    }
}

/** @param {TypedField} field */
export function focusInput(field) {
    // These fields use shadow DOM, so their template is never null (it is only for light-DOM components).
    /** @type {Pick<ParentNode, 'querySelector'>} */ (field.template).querySelector('input')?.focus();
}
