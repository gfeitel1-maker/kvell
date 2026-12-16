// @ts-check
/**
 * A form's errors, the same way on every editing screen: each error shown in place under its field
 * and tied to it for a screen reader (aria-invalid, aria-describedby with its hint), a field's error
 * gone as soon as that field changes (with the fields judged together, such as a nap's start and
 * end), and one line above the form counting what is left to fix.
 *
 * Errors are a plain object { field: words }, never changed in place.
 *
 *   clearField(errors, field, groups?) -> errors without that field's (and its group's) errors;
 *                                         the same object when there was nothing to clear
 *   fieldAria(errors, key, hint?)      -> { error, errorId, invalid, hintId, describedBy } for the
 *                                         template ('true'/'false' for aria-invalid; describedBy
 *                                         null when there is nothing to describe it)
 *   hasErrors(errors)                  -> some field has an error
 *   summaryWords(errors)               -> '' | "One thing to fix before saving." | "2 things to fix before saving."
 *   firstInError(order, errors)        -> the first key of `order` (the form's own order) in error, or null
 *   isEmail(text)                      -> shaped as Salesforce's Email field takes an address
 *   emailError(text, limit)            -> '' | the one wording for an address too long for its field
 *                                         (`limit`: that field's Salesforce length) or not shaped as one
 *   lengthOf(text)                     -> how many characters, counted as Salesforce counts them: an
 *                                         emoji is one (JavaScript's .length counts it as two)
 *   clip(text, max)                    -> the first `max` of those characters, never half an emoji
 *   keepLength(event)                  -> a field's beforeinput: typing or pasting stops at its data-max,
 *                                         counted as lengthOf counts (the browser's maxlength counts an
 *                                         emoji as two, so it stopped at half); text being composed
 *                                         with an input method can't be stopped as it is typed
 *
 * Plain JavaScript with no Salesforce import.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 * @typedef {Readonly<Record<string, string>>} FieldErrors each field's error, in words
 */

/** @type {FieldErrors} */
export const NO_ERRORS = Object.freeze({});

/**
 * @param {FieldErrors | null | undefined} errors
 * @param {string} field
 * @param {string[][]} [groups]
 * @returns {FieldErrors}
 */
export function clearField(errors, field, groups = []) {
    const gone = groups.find((g) => g.includes(field)) ?? [field];
    if (!gone.some((key) => key in (errors ?? {}))) return errors ?? NO_ERRORS;
    // No errors give nothing to clear and returned above, so errors is there.
    return Object.fromEntries(Object.entries(/** @type {FieldErrors} */ (errors)).filter(([key]) => !gone.includes(key)));
}

/**
 * @param {FieldErrors | null | undefined} errors
 * @param {string} key
 * @param {string} [hint]
 */
export function fieldAria(errors, key, hint = '') {
    const error = errors?.[key] ?? '';
    const errorId = `error-${key}`;
    const hintId = hint ? `hint-${key}` : null;
    return {
        error,
        errorId,
        invalid: error ? 'true' : 'false',
        hintId,
        describedBy: [error ? errorId : '', hintId ?? ''].filter(Boolean).join(' ') || null
    };
}

/**
 * @param {FieldErrors | null | undefined} errors
 * @returns {boolean}
 */
export function hasErrors(errors) {
    return Object.keys(errors ?? {}).length > 0;
}

/**
 * @param {FieldErrors | null | undefined} errors
 * @returns {string}
 */
export function summaryWords(errors) {
    const n = Object.keys(errors ?? {}).length;
    if (!n) return '';
    return n === 1 ? 'One thing to fix before saving.' : `${n} things to fix before saving.`;
}

/**
 * @param {string[] | null | undefined} order
 * @param {FieldErrors | null | undefined} errors
 * @returns {string | null}
 */
export function firstInError(order, errors) {
    return (order ?? []).find((key) => errors?.[key]) ?? null;
}

// What Salesforce's Email field keeps, as tried on its org (rust-plan follow-up 11), so Kvell is never
// stricter: letters, digits, dots and the usual symbols before the @, not starting with a dot; then two
// or more labels of letters, digits and inner hyphens, split by single dots (a last one of digits, or of
// one letter, too). One rule for every address Kvell keeps (a teacher's, Kvell's own).
const LOCAL = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-][A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]*";
const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const EMAIL = new RegExp(`^${LOCAL}@${LABEL}(?:\\.${LABEL})+$`);

/**
 * @param {unknown} text
 * @returns {boolean}
 */
export function isEmail(text) {
    return EMAIL.test(String(text ?? ''));
}

/**
 * @param {unknown} text
 * @param {number} limit
 * @returns {string}
 */
export function emailError(text, limit) {
    const email = String(text ?? '');
    if (lengthOf(email) > limit) return `Keep the email address to ${limit} characters.`;
    if (email && !isEmail(email)) return 'Enter an email address like name@example.org.';
    return '';
}

/**
 * @param {unknown} text
 * @returns {number}
 */
export function lengthOf(text) {
    return [...String(text ?? '')].length;
}

/**
 * @param {unknown} text
 * @param {number} max
 * @returns {string}
 */
export function clip(text, max) {
    const all = [...String(text ?? '')];
    return all.length <= max ? String(text ?? '') : all.slice(0, max).join('');
}

/**
 * A field's limit, kept as Salesforce counts: what is typed or pasted past its data-max is not taken,
 * and a paste that only partly fits takes the part that fits, as maxlength does. Text being composed
 * with an input method can't be stopped here; where the form checks the length, it says so then.
 * @param {InputEvent} event
 */
export function keepLength(event) {
    // The field the handler is on: an input or a textarea (the cast).
    const field = /** @type {HTMLInputElement} */ (event.target);
    const max = Number(field.dataset?.['max']);
    if (!max || !String(event.inputType ?? '').startsWith('insert') || event.isComposing || event.inputType === 'insertCompositionText') return;
    const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? (event.inputType === 'insertLineBreak' ? '\n' : '');
    const value = field.value ?? '';
    const start = field.selectionStart ?? value.length;
    const end = field.selectionEnd ?? start;
    const room = max - lengthOf(value.slice(0, start) + value.slice(end));
    if (lengthOf(text) <= room) return;
    event.preventDefault();
    const fit = clip(text, Math.max(0, room));
    if (!fit) return;
    field.setRangeText(fit, start, end, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}
