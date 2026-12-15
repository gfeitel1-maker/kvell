// @ts-check
/**
 * Arrow keys along a row of choices: a tab list (Time off, To send) or a row of filter chips (a
 * radio group: Time off's filters, History's areas). Right and Down move to the next, Left and Up
 * to the one before, round the ends; Home and End go to either end. The choice landed on is chosen
 * (clicked) and takes focus, as a tab list and a radio group do; Tab leaves the row. Any other key
 * is left alone. One copy for every screen (U5, U17).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 */

/** @type {Readonly<Record<string, number>>} */
const STEPS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Where a key moves from choice `at` of `count`: the index to choose, or null for a key it doesn't take.
 * @param {string} key
 * @param {number} at
 * @param {number} count
 * @returns {number | null}
 */
export function nextChoice(key, at, count) {
    if (!count) return null;
    if (key === 'Home') return 0;
    if (key === 'End') return count - 1;
    const step = STEPS[key];
    if (!step) return null;
    return (at + step + count) % count;
}

/**
 * The keydown handler, on the element around the choices (the tab list or the radio group): its buttons are the choices.
 * A key pressed on anything else inside the row (not one of its choices) is left alone (LEAVE-77, MSG-10, HIST-12).
 * @param {KeyboardEvent & { currentTarget: HTMLElement }} event
 */
export function moveChoice(event) {
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    // The element the key was pressed on: indexOf answers -1 for anything not one of the buttons.
    const at = buttons.indexOf(/** @type {HTMLButtonElement} */ (event.target));
    if (at === -1) return;
    const index = nextChoice(event.key, at, buttons.length);
    if (index === null) return;
    event.preventDefault();
    buttons[index].click();
    buttons[index].focus();
}
