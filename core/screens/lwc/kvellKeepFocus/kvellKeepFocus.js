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
 * The controls Tab reaches inside `dialog`, in the page's order.
 * @param {ParentNode} dialog
 * @returns {HTMLElement[]}
 */
export function reachable(dialog) {
    return /** @type {HTMLElement[]} */ ([...dialog.querySelectorAll(REACHABLE)]).filter((el) => el.tabIndex >= 0 && !el.closest('[hidden], [inert]'));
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
    const to = !inside ? (event.shiftKey ? last : first) : event.shiftKey && active === first ? last : !event.shiftKey && active === last ? first : null;
    if (!to) return false;
    event.preventDefault();
    to.focus();
    return true;
}
