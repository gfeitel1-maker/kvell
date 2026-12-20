/**
 * What the screens' tests share, so each test file holds only what is its own:
 *
 *   flush()                  one microtask: LWC re-renders after a property or a handled event
 *   flushTask()              one timer turn: for screens that wait on a timer or on a promise chain
 *                            (a held save, a file read) before re-rendering
 *   settle(turns = 6)        several timer turns: a chain of saves, reloads and re-renders
 *   mount(tag, is, props)    a component made, its properties set, and put on the page
 *   clearPage()              everything taken off the page
 *   resetPage()              clearPage, and the drafts and orphaned saves a screen keeps for the tab
 *                            (kvellDraft, kvellAutosave) forgotten, so each test starts afresh
 *   listen(el, name)         a jest.fn handler for an event; changes(handler) is each save's change
 *   deepText(node)           every text under a node, through the shadow roots inside it
 *   saves(el)                () -> every change sent in a `save` event, in order
 *   tokenedSaves(el, re?)    the same, each change's token checked and taken off
 *   withCard(el)             a screen holding the teacher's card (TEACH-660): $ and $$ over the screen's own
 *                            elements and then the card's, and focused(), what has focus in either
 *
 * A file that needs another strength of flush keeps its own, with a comment saying why.
 * Plain test code, for Jest only (it uses `jest`).
 */
import { createElement } from 'lwc';
import { forgetKept } from 'c/kvellDraft';
import { forgetOrphans } from 'c/kvellAutosave';

export const flush = () => Promise.resolve();
export const flushTask = () => new Promise((resolve) => setTimeout(resolve, 0));
export async function settle(turns = 6) {
    for (let i = 0; i < turns; i++) await flushTask();
}

/** A screen put on the page with its inputs, what it says to the top bar heard (watchBar). */
export function mount(tag, is, props = {}) {
    const el = watchBar(createElement(tag, { is }));
    Object.assign(el, props);
    document.body.appendChild(el);
    return el;
}

/**
 * Kvell opens on Today (SHOW-638): a test that starts on Today chooses it again, as the admin
 * does from the list of screens.
 */
export async function openToday(el) {
    el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'home' } }));
    await flush();
    el.shadowRoot.activeElement?.blur(); // as Kvell opens, focus on the page itself
    return el;
}

export function clearPage() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

export function resetPage() {
    clearPage();
    forgetKept(); // drafts kept while away last the tab
    forgetOrphans(); // so do saves handed to the frame when a screen went
}

export function listen(el, name) {
    const handler = jest.fn();
    el.addEventListener(name, handler);
    return handler;
}

export const changes = (handler) => handler.mock.calls.map((c) => c[0].detail.change);

export function saves(el) {
    const handler = listen(el, 'save');
    return () => changes(handler);
}

/** As saves, for screens whose every change carries its own token: checked (against `pattern` when given) and taken off, leaving what was asked for. */
export function tokenedSaves(el, pattern) {
    const handler = listen(el, 'save');
    return () =>
        changes(handler).map(({ token, ...change }) => {
            if (pattern) expect(token).toMatch(pattern);
            else expect(token).toBeTruthy();
            return change;
        });
}

/** Every text under a node, through the shadow roots of the components inside it. */
export function deepText(node) {
    let out = node.nodeType === 3 ? node.textContent : '';
    if (node.shadowRoot) out += deepText(node.shadowRoot);
    for (const child of node.childNodes ?? []) out += deepText(child);
    return out;
}

/**
 * Put someone in through the room's pop-up (`c-kvell-room-popup`) for the whole stretch it was opened on,
 * as a card dropped on its gap sends it (SHOW-209).
 */
export function placeIn(popup, teacherId) {
    popup.dispatchEvent(new CustomEvent('place', { detail: { teacherId, times: [{ start: popup.request.start, end: popup.request.end }] } }));
}

/** Escape pressed: the room's pop-up listens on the window, as a dialog over the screen does. */
export function pressEscape() {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
}

/**
 * D218: hears what a screen puts in the frame's top bar (kvellBar), before it is drawn: its last
 * `bar` as `el.barSaid`, and the action it last asked the frame to focus as `el.barFocused`.
 * @param {HTMLElement & { barSaid?: object, barFocused?: string }} el
 */
export function watchBar(el) {
    el.addEventListener('bar', (event) => {
        el.barSaid = event.detail;
    });
    el.addEventListener('barfocus', (event) => {
        el.barFocused = event.detail.key;
    });
    return el;
}

/**
 * One of a screen's actions in the top bar, as a stand-in for its button there: its words, whether it
 * is unavailable or the main one, and a press (the frame calls the screen's barAction). Null when the
 * screen doesn't offer it now.
 * @param {HTMLElement & { barSaid?: { actions?: { key: string, label: string, main?: boolean, disabled?: boolean }[] }, barAction(key: string): void }} el
 * @param {string} key
 */
export function barButton(el, key) {
    const action = el.barSaid?.actions?.find((a) => a.key === key);
    if (!action) return null;
    return { textContent: action.label, disabled: Boolean(action.disabled), main: Boolean(action.main), click: () => el.barAction(key) };
}

/**
 * A screen that holds the teacher's card (kvellTeacherCard, TEACH-660): its own elements, then the card's
 * (the card is the last thing in the screen, its side panel), and what has focus in either. Elements inside
 * the card's own fields (a time field) are not looked into: they are found as the field's element.
 */
export function withCard(el) {
    const card = () => el.shadowRoot.querySelector('c-kvell-teacher-card');
    const roots = () => [el.shadowRoot, card()?.shadowRoot].filter(Boolean);
    return {
        $: (selector) => roots().map((r) => r.querySelector(selector)).find(Boolean) ?? null,
        $$: (selector) => roots().flatMap((r) => [...r.querySelectorAll(selector)]),
        focused: () => {
            const active = el.shadowRoot.activeElement;
            return active && active === card() ? active.shadowRoot.activeElement : active;
        }
    };
}
