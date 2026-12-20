/**
 * What the Time off screen's tests share (kvellLeave*.test.js): its center, rendering it, and finding,
 * setting and reading what is on it. Not a test file itself. Every name here is invented.
 */
import { createElement } from 'lwc';
import KvellLeave from 'c/kvellLeave';
import { MONDAY, leaveCenter } from 'kvell-test/testCenters';
import { flush, watchBar, barButton } from 'kvell-test/testSupport';
import { typeInto, isKvellField, shownError } from 'kvell-test/fieldDriver';

// The center (testCenters' leaveCenter), by the names these tests have always used. MONDAY is 2026-12-07.
export { leaveCenter as center, PRIVATE_REASON as REASON, PRIVATE_MESSAGE as TEXT } from 'kvell-test/testCenters';

export function render(data = leaveCenter(), today = MONDAY) {
    const el = watchBar(createElement('c-kvell-leave', { is: KvellLeave }));
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

// D218: Add request and Record absence are in the frame's top bar, said by the screen (kvellBar).
const BAR = { '[data-action="add"]': 'add', '[data-action="record"]': 'record' };
/** Whether focus was handed to that action in the top bar since this was last asked (it forgets it). */
export function barFocusedOn(el, key) {
    const yes = el.barFocused === key;
    el.barFocused = undefined;
    return yes;
}
export const $ = (el, sel) => (BAR[sel] ? barButton(el, BAR[sel]) : el.shadowRoot.querySelector(sel));
export const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
export const text = (node) => node.textContent.replace(/\s+/g, ' ').trim();
export const panel = (el, key) => $(el, `[data-panel="${key}"]`);
export const rows = (el) => $$(el, '[data-section="requests"] .kv-row');
export async function click(el, sel) {
    $(el, sel).click();
    await flush();
}
export async function choose(el, id) {
    $(el, `.kv-row[data-id="${id}"]`).click();
    await flush();
}
/**
 * Set a field as the admin does. Kvell's own fields (date and time: fieldDriver; teacher: its box)
 * are typed into, then left (a change); a list (select) is left once chosen.
 */
export async function setField(root, sel, value, type = 'change') {
    const host = root.querySelector(sel);
    if (isKvellField(host)) return typeInto(host, value, { how: type });
    // A teacher field (kvellTeacherPicker) is typed into in its own box.
    const node = host.shadowRoot ? host.shadowRoot.querySelector('input') : host;
    if (node.type === 'checkbox') node.checked = value;
    else node.value = value;
    if (host.shadowRoot && type === 'change') node.dispatchEvent(new CustomEvent('input'));
    node.dispatchEvent(new CustomEvent(type));
    // A list's choice is finished when focus leaves it, as the admin tabs on (SHOW-134).
    if (node.tagName === 'SELECT' && type === 'change') node.dispatchEvent(new CustomEvent('blur'));
    await flush();
}
/** Whatever holds the records answers a change sent with a token (the Accept). */
export async function answer(el, change, ok = true, error = null) {
    el.saved = { token: change.token, ok, error };
    await flush();
}
/**
 * Every refusal shown, in order: each field's own error (beside it, LEAVE-24), then whatever the
 * summary says about no one field. The summary's "One thing to fix before saving." line is left out.
 */
/** Every element matching `sel` under `node`, in page order, through the shadow roots of the components inside it. */
export function deepAll(node, sel) {
    const out = [];
    for (const child of node.children ?? []) {
        if (child.matches(sel)) out.push(child);
        if (child.shadowRoot) out.push(...deepAll(child.shadowRoot, sel));
        out.push(...deepAll(child, sel));
    }
    return out;
}
/** Every field error shown under `node`, in page order: Kvell's date and time fields say theirs (fieldDriver), other components' are found inside them. */
export function fieldErrors(node) {
    const out = [];
    for (const child of node.children ?? []) {
        if (isKvellField(child)) {
            out.push(shownError(child));
            continue;
        }
        if (child.matches('.kv-error[id]')) out.push(child.textContent);
        if (child.shadowRoot) out.push(...fieldErrors(child.shadowRoot));
        out.push(...fieldErrors(child));
    }
    return out;
}
export function problems(el, scope = '') {
    const fields = (scope ? $$(el, scope) : [el.shadowRoot]).flatMap(fieldErrors).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
    return [...fields, ...$$(el, `${scope} .errors li:not([data-fields="true"])`).map(text)];
}
/**
 * A teacher field (kvellTeacherPicker): one type-ahead box (U19), the host's `data-chosen` holding the
 * teacher chosen. `options` and `option` are the matches it lists, under a part of the page or in one field.
 */
export const teacherBox = (root) => root.querySelector('[data-field="teacherId"]').shadowRoot.querySelector('input');
/** Something inside a part's teacher field (its list, its error, its "no one is called that"). */
export const inTeacher = (root, sel) => root.querySelector('[data-field="teacherId"]').shadowRoot.querySelector(sel);
export const chosenTeacher = (root) => root.querySelector('[data-field="teacherId"]').dataset.chosen ?? '';
export const pickers = (root) => (root.tagName === 'C-KVELL-TEACHER-PICKER' ? [root] : [...root.querySelectorAll('c-kvell-teacher-picker')]);
export const options = (root) => pickers(root).flatMap((p) => [...p.shadowRoot.querySelectorAll('[role="option"]')]);
export const option = (root, sel) => options(root).find((o) => o.matches(sel));
/** Whatever is marked wrong in a part of the page: a control, or one of Kvell's fields (its host's data-invalid). */
export const marked = (el, scope) => $$(el, `${scope} [aria-invalid="true"], ${scope} [data-invalid="true"]`);
/** The names Record absence's teacher field offers once it has focus, for what is typed in it. */
export async function offered(root) {
    teacherBox(root).dispatchEvent(new CustomEvent('focus'));
    await flush();
    return options(root).map(text);
}
/** Choose a teacher in a teacher field (Record absence's or the request's): empty the box, which lists everyone, and click their name. */
export async function pickTeacher(root, id) {
    await setField(root, '[data-field="teacherId"]', '', 'input');
    option(root, `[data-id="${id}"]`).click();
    await flush();
}
/** The absences filter: a type-ahead whose cleared state is Everyone (U9); '' chooses Everyone. */
export const filterPicker = (el) => $(el, '[data-filter="teacher"]');
export const filterBox = (el) => filterPicker(el).shadowRoot.querySelector('input');
export async function pickFilter(el, id) {
    await setField(el.shadowRoot, '[data-filter="teacher"]', '', 'input');
    option(filterPicker(el), `[data-id="${id}"]`).click();
    await flush();
}
/** The absences tab only: the summary shows until Record absence or Change (D151). */
export async function showAbsenceList(el) {
    await click(el, '[role="tab"][data-section="absences"]');
}
/** The absences tab with Record absence open, as most tests here need it. */
export async function showAbsences(el) {
    await showAbsenceList(el);
    await click(el, '[data-action="record"]');
}

/** The Accepts sent, without the autosaves of the request's fields (SHOW-134). */
export const accepts = (sent) => sent().filter((c) => c.type === 'saveRecords');
/** What the "Not saved yet" line holds, each control and word on its own: ['Cancel', 'Not saved yet']. */
export const held = (el, scope = '[data-panel="request"]') => {
    const line = $(el, `${scope} [data-note="held"]`);
    return line ? [...line.children].map(text) : null;
};
