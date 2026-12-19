// @ts-check
import { LightningElement, api } from 'lwc';

/**
 * The app's list of screens, on every page (D68, D72): where the admin is, and where they can go.
 * The current screen is shaded with a full outline (D73); a count beside a screen is what waits there,
 * and a screen with nothing waiting shows only its name (D105).
 *
 * A count is shown for the eye and read aloud with what it means (`badgeWords`, ", 3 to check"), as
 * part of the button's name.
 *
 * At the foot of the list, the frame's tools (D194): History, and Print day on Coverage, each with
 * its drawn icon; one that can't be used yet says why on hover and to a screen reader.
 *
 * Wider than 720px it is a rail the full height of Kvell's area (D206, SHOW-600): each screen with
 * its line icon and name; the fold button at its top folds it to icons only (the names kept for
 * screen readers and as hover text, the counts as small badges on the icons) and opens it again,
 * and its right edge can be dragged, or moved with the arrow keys, to make it wider or narrower.
 * Folded and the width are remembered in this browser (SHOW-602), where it lets Kvell keep them.
 *
 * Input: `items` [{ key, label, badge?, badgeWords?, current?, separator? (with a group's `label`) }],
 * `tools` [{ key, label, icon, disabled?, why? }].
 * Events: `navigate` { screen }, `tool` { key }.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 * @typedef {{ key: string, label?: string, badge?: number | string, badgeWords?: string, current?: boolean, separator?: boolean }} NavItem
 * @typedef {{ key: string, label: string, icon: string, disabled?: boolean, why?: string }} NavTool
 */

/**
 * One line icon set (D206): 16 by 16, drawn as strokes in the words' colour (kvellNav.css), one path each.
 * By screen key, then by tool icon.
 * @type {Record<string, string>}
 */
const ICONS = {
    // Today: a sun.
    home: 'M10.5 8a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M3.6 12.4l1.05-1.05M11.35 4.65l1.05-1.05',
    // Coverage: the board, rooms side by side.
    day: 'M2.5 3h11v10h-11zM6.17 3v10M9.83 3v10',
    // Calendar: a page of days.
    calendar: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3',
    // Time off: a suitcase.
    leave: 'M2.5 5.5h11v8h-11zM6 5.5v-2h4v2M2.5 9h11',
    // To send: a paper plane.
    tosend: 'M14 2 7.25 8.75M14 2 9.75 14l-2.5-5.25L2 6.25z',
    // Rooms: a door.
    rooms: 'M4 14V2.5h8V14M2.5 14h11M9.75 8.25v.01',
    // Teachers: a person.
    teachers: 'M10.5 5a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0M3 14c0-2.75 2.25-4.5 5-4.5s5 1.75 5 4.5',
    // Setup: two sliders.
    setup: 'M2.5 5h11M2.5 11h11M5.5 3.25v3.5M10.5 9.25v3.5',
    // History: a clock.
    history: 'M14.25 8a6.25 6.25 0 1 1-12.5 0a6.25 6.25 0 1 1 12.5 0M8 4.5V8l2.5 1.5',
    // Print day: a printer.
    print: 'M4.5 6V2.5h7V6M4.5 11.5h-2V6h11v5.5h-2M4.5 9.5h7v4h-7z'
};

/** The fold button's drawing: a panel with its side column, the side's chevron pointing the way it will go. */
const FOLD_ICON = 'M2.5 2.5h11v11h-11zM6 2.5v11M10.75 6 8.75 8l2 2';
const UNFOLD_ICON = 'M2.5 2.5h11v11h-11zM6 2.5v11M8.75 6l2 2-2 2';

/**
 * The rail's widths in px (SHOW-602): the default is the frame's --kv-nav-width (220px); dragging or the arrow
 * keys move it between MIN and MAX, STEP at a time by keyboard. Folded it is --kv-nav-folded wide.
 */
export const RAIL = Object.freeze({ DEFAULT: 220, MIN: 180, MAX: 360, STEP: 20 });
/** Where this browser keeps the rail's choice: { folded, width }. */
export const RAIL_KEY = 'kvell.rail';

/**
 * The rail's choice kept in this browser, or none: where storage can't be read (Salesforce's Locker, a private
 * window) or holds something else, the rail opens unfolded at its default width.
 * @returns {{ folded: boolean, width: number | null }}
 */
function recallRail() {
    try {
        const kept = JSON.parse(window.localStorage.getItem(RAIL_KEY) ?? 'null');
        const width = Number.isFinite(kept?.width) ? clampWidth(kept.width) : null;
        return { folded: kept?.folded === true, width };
    } catch {
        return { folded: false, width: null };
    }
}

/** @param {{ folded: boolean, width: number | null }} rail */
function keepRail(rail) {
    try {
        window.localStorage.setItem(RAIL_KEY, JSON.stringify(rail));
    } catch {
        // Kept for this page only.
    }
}

/** @param {number} width */
function clampWidth(width) {
    return Math.round(Math.min(RAIL.MAX, Math.max(RAIL.MIN, width)));
}

export default class KvellNav extends LightningElement {
    /** @type {NavItem[]} */
    @api items = [];
    /** @type {NavTool[]} */
    @api tools = [];

    folded = false;
    /** @type {number | null} the width chosen, or null for the default */
    width = null;
    /** @type {{ x: number, width: number } | null} where a drag of the edge started */
    drag = null;

    connectedCallback() {
        const kept = recallRail();
        this.folded = kept.folded;
        this.width = kept.width;
    }

    get navClass() {
        return `nav${this.folded ? ' nav_folded' : ''}`;
    }

    /** The chosen width, set on the rail for its styles to use (unset: the frame's --kv-nav-width). */
    get navStyle() {
        return this.width === null ? null : `--kv-rail-width: ${this.width}px`;
    }

    get rows() {
        return (this.items ?? []).map((i) => ({
            ...i,
            className: `nav-item kv-focus${i.current ? ' kv-selected' : ''}`,
            ariaCurrent: i.current ? 'page' : null,
            // With a count, the button's name says it in words: "Today, 9 to check". Hidden words inside
            // the flex row would be read with a stray space before the comma ("Today , 9").
            ariaLabel: i.badge ? `${i.label}${i.badgeWords ?? ''}` : null,
            // Folded, only the icon shows: its name comes up on hover (SHOW-600).
            title: this.folded && !i.separator ? i.label : null,
            icon: ICONS[i.key] ?? null
        }));
    }

    get hasTools() {
        return Boolean(this.tools?.length);
    }

    get toolRows() {
        return (this.tools ?? []).map((t) => ({
            ...t,
            icon: ICONS[t.icon] ?? null,
            disabled: t.disabled ? 'true' : null,
            // Unusable, its name says why, so a keyboard or a screen reader hears it too.
            ariaLabel: t.disabled && t.why ? `${t.label}. ${t.why}` : null,
            title: t.why ?? (this.folded ? t.label : null)
        }));
    }

    // ---------- folding and width (D206) ----------

    get foldLabel() {
        return this.folded ? 'Open the menu' : 'Fold the menu';
    }

    get foldExpanded() {
        return this.folded ? 'false' : 'true';
    }

    get foldIcon() {
        return this.folded ? UNFOLD_ICON : FOLD_ICON;
    }

    /** The edge to drag: open only; folded, the rail is icons wide. */
    get edgeShown() {
        return !this.folded;
    }

    get widthNow() {
        return this.width ?? RAIL.DEFAULT;
    }

    get widthMin() {
        return RAIL.MIN;
    }

    get widthMax() {
        return RAIL.MAX;
    }

    get widthText() {
        return `${this.widthNow} pixels wide`;
    }

    toggleFold() {
        this.folded = !this.folded;
        this.keep();
    }

    keep() {
        keepRail({ folded: this.folded, width: this.width });
    }

    /** @param {number} width */
    setWidth(width) {
        this.width = clampWidth(width);
    }

    /**
     * The edge by keyboard: the arrow keys narrower or wider a step at a time, Home and End the narrowest and widest.
     * @param {KeyboardEvent} event
     */
    edgeKey(event) {
        const to = { ArrowLeft: this.widthNow - RAIL.STEP, ArrowRight: this.widthNow + RAIL.STEP, Home: RAIL.MIN, End: RAIL.MAX }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        this.setWidth(to);
        this.keep();
    }

    /** @param {PointerEvent} event the edge pressed */
    startDrag(event) {
        if (event.button !== 0) return;
        event.preventDefault();
        this.drag = { x: event.clientX, width: this.widthNow };
        // The cast: the edge is an element.
        /** @type {Element} */ (event.currentTarget).setPointerCapture?.(event.pointerId);
    }

    /** @param {PointerEvent} event */
    moveDrag(event) {
        if (!this.drag) return;
        this.setWidth(this.drag.width + event.clientX - this.drag.x);
    }

    endDrag() {
        if (!this.drag) return;
        this.drag = null;
        this.keep();
    }

    /** @param {{ currentTarget: { dataset: { tool: string }, getAttribute(name: string): string | null } }} event a tool's button (data-tool) */
    useTool(event) {
        if (event.currentTarget.getAttribute('aria-disabled') === 'true') return;
        this.dispatchEvent(new CustomEvent('tool', { detail: { key: event.currentTarget.dataset.tool } }));
    }

    /** @param {{ currentTarget: { dataset: { screen: string } } }} event a screen's button (data-screen) */
    choose(event) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: event.currentTarget.dataset.screen } }));
    }
}
