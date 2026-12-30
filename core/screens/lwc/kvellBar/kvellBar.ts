
/**
 * D218: what a screen puts in the frame's top bar, the same bar Coverage has. The frame draws the bar
 * once for every screen (kvellApp, with kvellHeading): the title, the way back, the search. A screen
 * adds what only it knows, by `tellBar` from its renderedCallback:
 * - `kind`: what the chosen person or room is, said after the name (a teacher's role, a room's facts);
 * - `dates`: the date it shows, the words for its arrows and its Today button, where it moves through dates (a year, a
 *   week), drawn between the same arrow buttons as Coverage's, with the same Today button while away;
 * - `actions`: its main actions, at most one of them `main` (solid blue), the others outlined;
 * - `picks`: pick lists after the title (Rooms' Day and Age group, D260), each the house's own select with its
 *   label in view beside it, showing its `value`.
 * The frame answers a press by calling the screen's `barAction(key)`: an action's key, or `previous`,
 * `next` and `today` for the arrows and the Today button; a choice in a pick list by calling its `barPick(key, value)`.
 *
 */

/** an action; `hint`, words said after its name (its aria-describedby), as a line beside a button would be */
export type BarAction = { key: string, label: string, main?: boolean, disabled?: boolean, name?: string, hint?: string };
export type BarDates = { label: string, previous: string, next: string, group: string, today: string, away: boolean, previousDisabled?: boolean, nextDisabled?: boolean };
/** a pick list; `value` the choice it shows, one of its choices' values */
export type BarPick = { key: string, label: string, value: string, choices: { value: string, label: string }[] };
export type Bar = { kind?: string, dates?: BarDates | null, actions?: BarAction[], picks?: BarPick[] };

const said: WeakMap<EventTarget, string> = new WeakMap();

/**
 * Tells the frame what `host` puts in the top bar, only when it changed since it last said it.
 * @param host the screen
 */
export function tellBar(host: EventTarget, bar: Bar) {
    const text = JSON.stringify(bar);
    if (said.get(host) === text) return;
    said.set(host, text);
    host.dispatchEvent(new CustomEvent('bar', { detail: bar }));
}

/**
 * Asks the frame to put focus on one of `host`'s actions in the top bar (after a question asked from it
 * is answered, or an editor it opened is put away), as the screen did when the button was its own.
 * @param host the screen
 * @param key the action's key
 */
export function focusBar(host: EventTarget, key: string) {
    host.dispatchEvent(new CustomEvent('barfocus', { detail: { key } }));
}

/**
 * SHOW-740: chooses the bar's row for what it holds, not for what changed last (kvellHeading). Wider than 1180px the
 * title side (`.head-row`), the middle and the end (the actions, the location and a search wide enough to read) are
 * measured each on one line (`data-measure`, kvellHeading.css, for a moment, never painted); when they fit side by
 * side the bar keeps them on one row (`data-fit="line"`), else it lays them out as before (the search under the
 * actions). At any width, a name too long to leave the rest room (a bar running past its edge) may then go onto a
 * second line between its words (`data-name-wraps`); any other name keeps its one line.
 * Self-contained, so the layout test can run this same function on the bar it lays out in Chrome.
 * @param section the bar (kvellHeading's section)
 * @returns what it chose: 'line', or '' (as before; always narrower than 1180px)
 */
export function fitBar(section: HTMLElement): string {
    const head = section.querySelector('.head-row');
    const end = section.querySelector('.end');
    if (!head || !end) return '';
    section.removeAttribute('data-name-wraps');
    let fit = '';
    if (window.matchMedia('not all and (max-width: 1179.98px)').matches) {
        const middle = section.querySelector('.middle');
        section.setAttribute('data-measure', '');
        const left = head.getBoundingClientRect().width;
        const right = end.getBoundingClientRect().width;
        const centre = middle ? middle.getBoundingClientRect().width : 0;
        section.removeAttribute('data-measure');
        const style = getComputedStyle(section);
        const room = section.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 2 * parseFloat(style.columnGap);
        fit = left + centre + right <= room ? 'line' : '';
    }
    if ((section.dataset['fit'] ?? '') !== fit) {
        if (fit) section.dataset['fit'] = fit;
        else delete section.dataset['fit'];
    }
    if (section.scrollWidth > section.clientWidth + 1) section.setAttribute('data-name-wraps', '');
    return fit;
}

export type PageTitle = 'daily' | 'section' | 'directory' | 'record';

export function pageTitle(key: string): PageTitle {
    if (key === 'teacher' || key === 'room') return 'record';
    if (key === 'teachers') return 'directory';
    return ['home', 'leave', 'tosend'].includes(key) ? 'daily' : 'section';
}

export type FrameBar =
    | { kind: 'board' | 'plain'; dates: null }
    | { kind: 'week' | 'period'; dates: BarDates };

export function frameBar(key: string, dates?: BarDates | null): FrameBar {
    if (!dates) return { kind: key === 'day' || key === 'rooms' ? 'board' : 'plain', dates: null };
    return { kind: pageTitle(key) === 'daily' ? 'week' : 'period', dates };
}
export type QueueSurface = 'tabs' | 'list';
