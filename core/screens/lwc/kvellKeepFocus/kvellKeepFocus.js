// @ts-check
/**
 * A pop-up keeps the keyboard inside it while it is open (SHOW-623): Tab from its last control goes to its
 * first, and Shift+Tab from its first to its last, so focus never reaches the page behind the scrim. A
 * pop-up calls `keepTabInside` from its keydown handler with the event and its dialog; Escape stays the
 * pop-up's own (it closes and gives focus back to what opened it). Plain JavaScript with no Salesforce imports.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 */

/** What Tab can reach inside a pop-up: its enabled controls and anything given a place in the Tab order. */
const REACHABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * The controls Tab reaches inside `dialog`, in the page's order, those of a screen piece inside it (its own
 * shadow root, such as This week's stand-in list) included, where the piece sits.
 * @param {ParentNode} dialog
 * @returns {HTMLElement[]}
 */
export function reachable(dialog) {
    /** @type {HTMLElement[]} */
    const found = [];
    /** @param {ParentNode} root */
    const walk = (root) => {
        for (const el of /** @type {HTMLElement[]} */ ([...root.children])) {
            if (el.matches(REACHABLE) && el.tabIndex >= 0 && !el.closest('[hidden], [inert]')) found.push(el);
            if (el.hidden || el.hasAttribute('inert')) continue;
            if (el.shadowRoot) walk(el.shadowRoot);
            walk(el);
        }
    };
    walk(dialog);
    return found;
}

/**
 * What has focus, followed down through any screen piece's shadow root to the control itself.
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
 * back in. Any other key, or Tab within, is left alone. Returns whether it moved focus.
 * @param {KeyboardEvent} event
 * @param {HTMLElement | null | undefined} dialog
 * @param {Element | null | undefined} active what has focus in the pop-up's own part of the page (its shadow root's activeElement)
 * @returns {boolean}
 */
export function keepTabInside(event, dialog, active) {
    if (event.key !== 'Tab' || !dialog) return false;
    const all = reachable(dialog);
    if (!all.length) {
        event.preventDefault();
        return false;
    }
    const first = all[0];
    const last = all[all.length - 1];
    const inside = !!active && dialog.contains(active);
    const at = deepest(active);
    /** @type {HTMLElement | null} */
    let to;
    if (!inside) to = event.shiftKey ? last : first;
    else if (at && all.includes(/** @type {HTMLElement} */ (at))) to = event.shiftKey && at === first ? last : !event.shiftKey && at === last ? first : null;
    else {
        // Inside but on no control (its title, where focus lands as it opens): wrap when nothing is before (Shift+Tab) or after it (Tab).
        const tree = dialog.getRootNode();
        /** @param {Node} el */
        const top = (el) => {
            let n = el;
            while (n.getRootNode() !== tree && /** @type {ShadowRoot} */ (n.getRootNode()).host) n = /** @type {ShadowRoot} */ (n.getRootNode()).host;
            return n;
        };
        const here = /** @type {Node} */ (active);
        const before = all.some((el) => top(el) !== here && Boolean(top(el).compareDocumentPosition(here) & Node.DOCUMENT_POSITION_FOLLOWING));
        const after = all.some((el) => top(el) !== here && Boolean(here.compareDocumentPosition(top(el)) & Node.DOCUMENT_POSITION_FOLLOWING));
        to = event.shiftKey ? (before ? null : last) : after ? null : first;
    }
    if (!to) return false;
    event.preventDefault();
    to.focus();
    return true;
}
