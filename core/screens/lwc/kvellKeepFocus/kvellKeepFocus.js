// @ts-check
/**
 * A pop-up keeps the keyboard inside it while it is open (SHOW-623): Tab from its last control goes to its
 * first, and Shift+Tab from its first to its last, so focus never reaches the page behind the scrim. A
 * pop-up calls `keepTabInside` from its keydown handler with the event and its dialog, and `keepFocusIn`
 * from a focusin handler on the window: a Tab the pop-up let the browser take (from inside a screen piece it
 * can't see into) that lands focus behind the scrim is brought straight back. Escape stays the pop-up's own
 * (it closes and gives focus back to what opened it). Plain JavaScript with no Salesforce imports.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 */

/** What Tab can reach inside a pop-up: its enabled controls and anything given a place in the Tab order. */
const REACHABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * The Tab being taken now, while the browser moves focus for it: which pop-up, and which way. Kept only until
 * the browser has moved focus (the next task), so focus moved by the screen itself (closing, opening a
 * teacher) is never pulled back.
 * @type {{ dialog: HTMLElement, shift: boolean } | null}
 */
let tabbing = null;

/**
 * @typedef {{ el: HTMLElement, opaque: boolean }} Stop a control Tab reaches, or a screen piece whose inside
 *   can't be seen (its shadow root closed to this pop-up, as a parent's view of a child can be in Salesforce)
 */

/**
 * One walk through the pop-up in the page's order, into each screen piece's shadow root where it can be seen:
 * the stops Tab passes, and how many come before `at` (-1 when the walk never meets it).
 * @param {ParentNode} dialog
 * @param {Element | null | undefined} [at]
 * @returns {{ stops: Stop[], atIndex: number }}
 */
function scan(dialog, at) {
    /** @type {Stop[]} */
    const stops = [];
    let atIndex = -1;
    /** @param {ParentNode} root */
    const walk = (root) => {
        for (const el of /** @type {HTMLElement[]} */ ([...root.children])) {
            if (el === at) atIndex = stops.length;
            if (el.matches(REACHABLE) && el.tabIndex >= 0 && !el.closest('[hidden], [inert]')) stops.push({ el, opaque: false });
            if (el.hidden || el.hasAttribute('inert')) continue;
            const inner = el.shadowRoot;
            if (inner) walk(inner);
            // A screen piece (a custom element) whose inside this pop-up can't see: a stop of its own, when it
            // draws anything at all (one that draws nothing holds nothing Tab can reach).
            else if (el.localName.includes('-') && el.getClientRects().length > 0) stops.push({ el, opaque: true });
            walk(el);
        }
    };
    walk(dialog);
    return { stops, atIndex };
}

/**
 * The controls Tab reaches inside `dialog`, in the page's order, those of a screen piece inside it (its own
 * shadow root, such as This week's stand-in list) included, where the piece sits.
 * @param {ParentNode} dialog
 * @returns {HTMLElement[]}
 */
export function reachable(dialog) {
    return scan(dialog).stops.filter((s) => !s.opaque).map((s) => s.el);
}

/**
 * What has focus, followed down through any screen piece's shadow root to the control itself (as far as it
 * can be seen).
 * @param {Element | null | undefined} active
 * @returns {Element | null | undefined}
 */
function deepest(active) {
    let el = active;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
}

/**
 * Tab or Shift+Tab at the pop-up's edge wraps to its other end; focus outside it (or nowhere) is brought
 * back in. Any other key, or Tab within, is left alone, as is Tab from inside a piece this pop-up can't see
 * into. Returns whether it moved focus.
 * @param {KeyboardEvent} event
 * @param {HTMLElement | null | undefined} dialog
 * @param {Element | null | undefined} active what has focus in the pop-up's own part of the page (its shadow root's activeElement)
 * @returns {boolean}
 */
export function keepTabInside(event, dialog, active) {
    if (event.key !== 'Tab' || !dialog) return false;
    const taking = { dialog, shift: event.shiftKey };
    tabbing = taking;
    setTimeout(() => {
        if (tabbing === taking) tabbing = null;
    }, 0);
    const at = deepest(active);
    const { stops, atIndex } = scan(dialog, at);
    const controls = stops.filter((s) => !s.opaque).map((s) => s.el);
    if (!controls.length) {
        // Nothing at all Tab can reach: it stays where it is. Controls only inside a piece it can't see
        // into: the browser's own Tab, keepFocusIn bringing back whatever lands outside.
        if (!stops.length) event.preventDefault();
        return false;
    }
    const first = controls[0];
    const last = controls[controls.length - 1];
    const inside = !!active && dialog.contains(active);
    /** @type {HTMLElement | null} */
    let to = null;
    if (!inside) to = event.shiftKey ? last : first;
    else if (atIndex >= 0 && !stops[atIndex]?.opaque) {
        // On a control, or on no control (a title, a heading focus was put on): wrap only where no stop is
        // before it (Shift+Tab) or after it (Tab). A stop of its own counts itself as neither.
        const self = stops[atIndex]?.el === at ? 1 : 0;
        to = event.shiftKey ? (atIndex === 0 ? last : null) : atIndex + self >= stops.length ? first : null;
    }
    if (!to) return false;
    event.preventDefault();
    to.focus();
    return true;
}

/**
 * Focus landed somewhere (a focusin heard on the window): when a Tab taken in this open pop-up has just put it
 * outside, as Tab from the last control of a piece it can't see into does, it goes back in: to the first
 * control for Tab, the last for Shift+Tab, else the pop-up's title. Returns whether it moved focus.
 * @param {FocusEvent} event
 * @param {HTMLElement | null | undefined} dialog
 * @returns {boolean}
 */
export function keepFocusIn(event, dialog) {
    if (!dialog || !tabbing || tabbing.dialog !== dialog) return false;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
    if (path.includes(dialog)) return false;
    const { shift } = tabbing;
    tabbing = null;
    const controls = reachable(dialog);
    const to = (shift ? controls[controls.length - 1] : controls[0]) ?? /** @type {HTMLElement | null} */ (dialog.querySelector('[tabindex="-1"]'));
    if (!to) return false;
    to.focus();
    return true;
}
