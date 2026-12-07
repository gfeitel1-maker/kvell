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
 *
 * Plain JavaScript with no Salesforce import.
 */

export const NO_ERRORS = Object.freeze({});

export function clearField(errors, field, groups = []) {
    const gone = groups.find((g) => g.includes(field)) ?? [field];
    if (!gone.some((key) => key in (errors ?? {}))) return errors ?? NO_ERRORS;
    return Object.fromEntries(Object.entries(errors).filter(([key]) => !gone.includes(key)));
}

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

export function hasErrors(errors) {
    return Object.keys(errors ?? {}).length > 0;
}

export function summaryWords(errors) {
    const n = Object.keys(errors ?? {}).length;
    if (!n) return '';
    return n === 1 ? 'One thing to fix before saving.' : `${n} things to fix before saving.`;
}

export function firstInError(order, errors) {
    return (order ?? []).find((key) => errors?.[key]) ?? null;
}
