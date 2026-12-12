import { NO_NAME } from 'c/kvellGrid';
import { compareNames } from 'c/coveragePlaces';
import { Word } from 'c/kvellWords';
import { NOT_SAVED_YET, heldReason } from 'c/kvellAutosave';
import { firstInError, summaryWords } from 'c/kvellFieldErrors';

/**
 * What Time off's two parts (requests, and absence records) share: the request statuses, the
 * teachers, the fields' order and errors, and the tabs, chips and panels they sit in. Plain
 * functions of what they are given; the screen (kvellLeave) holds the state.
 */

export const STATUSES = [
    { key: 'new', label: 'New' },
    { key: 'setAside', label: 'Set aside' },
    { key: 'accepted', label: 'Accepted' },
    { key: 'replaced', label: 'Replaced' }
];
/** Where a request came from, in words; the teacher form in the center's word for teacher (D48). */
export const sourceLabel = (source, words) => ({ email: 'Forwarded by email', paste: 'Pasted', upload: 'From a file', form: `${Word('teacher', words)} form` })[source] ?? 'Pasted';
export const statusLabel = (key) => STATUSES.find((s) => s.key === key)?.label ?? 'New';

// The fields judged together: whole day and both times share the times' error.
export const ERROR_GROUPS = [['wholeDay', 'start', 'end', 'times']];
// The order the fields come in each form, so Enter moves focus to the first one in error.
export const REQUEST_ORDER = ['teacherId', 'startDate', 'endDate', 'times'];
export const RECORD_ORDER = ['teacherId', 'date', 'times'];

/** A form's refusals ({ field, text }, field null for none) as one error per field, its texts joined; 'note' is about no field. */
export function errorsOf(list) {
    const errors = {};
    for (const { field, text } of list) {
        const key = field ?? 'note';
        errors[key] = errors[key] ? `${errors[key]} ${text}` : text;
    }
    return errors;
}

export function teacherName(teachers, id) {
    return teachers.find((t) => t.id === id)?.name?.trim() || NO_NAME;
}

/** Active teachers by name, for choosing one. */
export function activeTeachers(teachers) {
    return teachers
        .filter((t) => t.active !== false)
        .map((t) => ({ id: t.id, name: t.name?.trim() || NO_NAME }))
        .sort((a, b) => compareNames(a.name, b.name));
}

/** The center's absence reasons, as Record absence offers them. */
export function centerReasons(data) {
    return (data?.center?.absenceReasons ?? []).filter((r) => typeof r === 'string' && r.trim());
}

/** A tab: the shared tabs show the chosen one by aria-selected (raised white), never kv-selected, the chosen-item look. */
export function tabView(on) {
    return { selected: String(on), tabIndex: on ? '0' : '-1', className: 'kv-tab kv-focus' };
}

/** A filter in its row (a radio group): the shared filter chip (kv-chip), its tick drawn when chosen (D73), and only it is in the Tab order. */
export function chipView(item, on) {
    return { ...item, checked: String(on), tabIndex: on ? '0' : '-1', className: 'kv-chip kv-focus chip' };
}

/**
 * The panel beside a list (the shared side-panel rule): kv-panel is the sticky panel at wide
 * widths and, below 1180px, a drawer over the right side shown only while something is open
 * (kv-panel-open). The "Choose one…" card has no kv-panel-open, so a narrow window hides it.
 */
export function panelClass(open) {
    return `kv-card kv-surface kv-panel${open ? ' kv-panel-open' : ''}`;
}

/** The selector for the first field in error in a form's own order, or null: an error about no field leaves focus where it is. */
export function firstErrorSelector(panelKey, order, errors) {
    return firstInError(order, errors) ? `[data-panel="${panelKey}"] [aria-invalid="true"], [data-panel="${panelKey}"] [data-invalid="true"]` : null;
}

/** "Not saved yet", Cancel and (after a refusal) Try again: shown only while changes are held (SHOW-134). */
export function heldView(st) {
    const held = heldReason(st);
    return { held: Boolean(held), heldText: NOT_SAVED_YET, refused: held === 'refused' };
}

/**
 * Each field's error, beside it and describing it ({field}Error, {field}Invalid), and a short
 * summary to announce, as every editor words it (kvellFieldErrors: "One thing to fix before
 * saving."), and whatever is about no one field ('note').
 */
export function errorView(byField, fields) {
    const errors = Object.entries(byField ?? {}).map(([key, text]) => ({ field: key === 'note' ? null : key, text }));
    const view = {};
    for (const field of fields) {
        const text = errors
            .filter((e) => e.field === field)
            .map((e) => e.text)
            .join(' ');
        view[`${field}Error`] = text;
        view[`${field}Invalid`] = String(Boolean(text));
    }
    const marked = summaryWords(Object.fromEntries(errors.filter((e) => e.field).map((e) => [e.field, e.text])));
    const summary = [
        ...(marked ? [{ key: 'fields', text: marked, fields: 'true' }] : []),
        ...errors.filter((e) => !e.field).map((e, i) => ({ key: String(i), text: e.text, fields: 'false' }))
    ];
    return { ...view, hasErrors: summary.length > 0, errors: summary };
}
