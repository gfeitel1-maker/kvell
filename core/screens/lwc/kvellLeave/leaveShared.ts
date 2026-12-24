import { NO_NAME } from 'c/kvellGrid';
import { compareNames } from 'c/coveragePlaces';
import { Word, aWord } from 'c/kvellWords';
import { NOT_SAVED_YET, heldReason } from 'c/kvellAutosave';
import { firstInError, summaryWords } from 'c/kvellFieldErrors';
import { choosable, onTheList } from 'c/kvellRules';
import type { Records, Teacher, Id, DateText } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';
import type { FieldErrors } from 'c/kvellFieldErrors';
import type { Held } from 'c/kvellAutosave';

export type Refusal = { field?: string | null, text: string };

/**
 * What Time off's two parts (requests, and absence records) share: the request statuses, the
 * teachers, the fields' order and errors, and the tabs and panels they sit in. Plain
 * functions of what they are given; the screen (kvellLeave) holds the state.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */

export const STATUSES = [
    { key: 'new', label: 'New' },
    { key: 'setAside', label: 'Set aside' },
    { key: 'accepted', label: 'Accepted' },
    { key: 'replaced', label: 'Replaced' },
    { key: 'notApproved', label: 'Not approved' }
];
/** Where a request came from, in words; the teacher form in the center's word for teacher (D48). */
// Looked up by name: a source not listed (or none) gives undefined, so 'Pasted'.
export const sourceLabel: (source: string | null | undefined, words?: CenterWords) => string = (source, words) => ({ email: 'Forwarded by email', paste: 'Pasted', upload: 'From a file', form: `${Word('teacher', words)} form`, teacherEmail: `Emailed by ${aWord('teacher', words)}` } as Record<string, string>)[(source as string)] ?? 'Pasted';
export const statusLabel: (key: string | null | undefined) => string = (key) => STATUSES.find((s) => s.key === key)?.label ?? 'New';

// The fields judged together: whole day and both times share the times' error.
export const ERROR_GROUPS = [['wholeDay', 'start', 'end', 'times']];
// The order the fields come in each form, so Enter moves focus to the first one in error.
export const REQUEST_ORDER = ['teacherId', 'startDate', 'endDate', 'times'];
export const RECORD_ORDER = ['teacherId', 'date', 'times'];

/** A form's refusals ({ field, text }, field null for none) as one error per field, its texts joined; 'note' is about no field. */
export function errorsOf(list: readonly Refusal[]): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const { field, text } of list) {
        const key = field ?? 'note';
        errors[key] = errors[key] ? `${errors[key]} ${text}` : text;
    }
    return errors;
}

export function teacherName(teachers: readonly Teacher[], id: Id | null | undefined): string {
    return teachers.find((t) => t.id === id)?.name?.trim() || NO_NAME;
}

/** Active teachers by name, for choosing one: active on `date` (R5: one inactive from a later day still is, D153). */
export function activeTeachers(teachers: readonly Teacher[], date: DateText): { id: Id, name: string }[] {
    return namesOf(teachers.filter((t) => choosable(t, date)));
}

/** Who a request can be from: active on its first day; with no day yet, anyone who hasn't left by `today` (DATA-68: one who starts later among them). */
export function requestTeachers(teachers: readonly Teacher[], startDate: DateText | '' | null | undefined, today: DateText): { id: Id, name: string }[] {
    return startDate ? activeTeachers(teachers, startDate) : namesOf(teachers.filter((t) => onTheList(t, today)));
}

/** Teachers as a choice's options, by name. */
function namesOf(teachers: readonly Teacher[]): { id: Id, name: string }[] {
    return teachers
        .map((t) => ({ id: t.id, name: t.name?.trim() || NO_NAME }))
        .sort((a, b) => compareNames(a.name, b.name));
}

/** The center's absence reasons, as Record absence offers them. */
export function centerReasons(data: Records | null | undefined): string[] {
    // The filter keeps only strings with words in them, which the checker can't see through.
    return (data?.center?.absenceReasons ?? []).filter((r) => typeof r === 'string' && r.trim()) as string[];
}

/** A tab: the shared tabs show the chosen one by aria-selected (raised white), never kv-selected, the chosen-item look. */
export function tabView(on: boolean): { selected: string, tabIndex: string, className: string } {
    return { selected: String(on), tabIndex: on ? '0' : '-1', className: 'kv-tab kv-focus' };
}

/**
 * The panel beside a list (the shared side-panel rule): kv-panel is the sticky panel at wide
 * widths and, below 1180px, a drawer over the right side shown only while something is open
 * (kv-panel-open). The "Choose one…" card has no kv-panel-open, so a narrow window hides it.
 */
export function panelClass(open: boolean): string {
    // The panel holds its status line, then its card (kv-panel-card), as Rooms' does (SHOW-190).
    return `kv-panel${open ? ' kv-panel-open' : ''}`;
}

/** The selector for the first field in error in a form's own order, or null: an error about no field leaves focus where it is. */
export function firstErrorSelector(panelKey: string, order: string[], errors: FieldErrors | null | undefined): string | null {
    return firstInError(order, errors) ? `[data-panel="${panelKey}"] [aria-invalid="true"], [data-panel="${panelKey}"] [data-invalid="true"]` : null;
}

/**
 * "Not saved yet", Cancel and (after a refusal) Try again: shown only while changes are held (SHOW-134).
 * @param st the editor (kvellAutosave), of which only `held` is read
 */
export function heldView(st: { held?: Held } | null | undefined): { held: boolean, heldText: string, refused: boolean } {
    const held = heldReason(st);
    return { held: Boolean(held), heldText: NOT_SAVED_YET, refused: held === 'refused' };
}

/**
 * Each field's error, beside it and describing it ({field}Error, {field}Invalid), and a short
 * summary to announce, as every editor words it (kvellFieldErrors: "One thing to fix before
 * saving."), and whatever is about no one field ('note').
 */
export function errorView(byField: Readonly<Record<string, string>> | null | undefined, fields: readonly string[]): { [field: string]: unknown, hasErrors: boolean, errors: { key: string, text: string, fields: string }[] } {
    const errors = Object.entries(byField ?? {}).map(([key, text]) => ({ field: key === 'note' ? null : key, text }));
    const view: Record<string, string> = {};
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
