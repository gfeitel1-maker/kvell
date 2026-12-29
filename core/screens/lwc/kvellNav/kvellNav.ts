import { LightningElement, api } from 'lwc';
import { recall, keep } from 'c/kvellKept';

export type Directory = {
    center: string;
    active: string;
    menu?: { expanded: string[], scroll: number };
    departments: {key: string, label: string, places: string, pages: string[]}[];
    administration: string[];
};

export type NavItem = { key: string, label?: string, badge?: number | string, badgeWords?: string, current?: boolean, separator?: boolean };
export type NavTool = { key: string, label: string, icon: string, disabled?: boolean, why?: string };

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
 * Types: written in TypeScript (`npm run types`).
 */

/**
 * One line icon set (D206): 16 by 16, drawn as strokes in the words' colour (kvellNav.css), one path each.
 * By screen key, then by tool icon.
 */
const ICONS: Record<string, string> = {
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
    // People and access: a key.
    people: 'M7.5 8a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0M7.5 8H14M10.75 8v2.25M13.25 8v2.25',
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
 */
function recallRail(): { folded: boolean, width: number | null } {
    // any: whatever was kept there; every read is checked.
    const kept = recall(RAIL_KEY) as any;
    const width = Number.isFinite(kept?.width) ? clampWidth(kept.width) : null;
    return { folded: kept?.folded === true, width };
}

function clampWidth(width: number) {
    return Math.round(Math.min(RAIL.MAX, Math.max(RAIL.MIN, width)));
}

export default class KvellNav extends LightningElement {
    private catalog?: Directory;
    private restoreScroll?: number;
    @api get directory() { return this.catalog; }
    set directory(value: Directory | undefined) {
        this.catalog = value;
        // A visit can replace the entire frame. Apply the previous menu once,
        // then let each department toggle independently as usual.
        if (value?.menu) {
            const {expanded, scroll} = value.menu;
            this.toggled = value.departments.filter(d => (d.key === value.active) !== expanded.includes(d.key)).map(d => d.key);
            this.restoreScroll = scroll;
        }
    }

    renderedCallback() {
        if (this.restoreScroll === undefined) return;
        const nav = this.template?.querySelector('nav');
        if (nav) nav.scrollTop = this.restoreScroll;
        this.restoreScroll = undefined;
    }

    private toggled: string[] = [];

    toggleDepartment(event: {currentTarget: {dataset: {department: string}}}) {
        const key = event.currentTarget.dataset.department;
        if (!this.directory?.departments.some(d => d.key === key)) return;
        this.toggled = this.toggled.includes(key) ? this.toggled.filter(k => k !== key) : [...this.toggled, key];
    }

    visitDepartment(event: {currentTarget: {dataset: {destination: string, page: string}}}) {
        const {destination, page} = event.currentTarget.dataset;
        if (!this.directory?.departments.some(d => d.key === destination && d.pages.includes(page)) || !['rooms','teachers'].includes(page)) return;
        const expanded = this.rows.filter(row => row.expanded).map(row => row.departmentKey);
        const scroll = this.template?.querySelector('nav')?.scrollTop ?? 0;
        this.dispatchEvent(new CustomEvent('visitdepartment', {detail: {destination, page, menu:{expanded, scroll}}, bubbles: true, composed: true}));
    }

    @api focusCurrentPage() {
        const current = this.template?.querySelector<HTMLElement>('[aria-current="page"]');
        current?.focus({ preventScroll: true });
        return Boolean(current);
    }

    @api items: NavItem[] = [];
    @api tools: NavTool[] = [];

    folded = false;
    /**
     * the width chosen, or null for the default
     */
    width: number | null = null;
    /**
     * where a drag of the edge started
     */
    drag: { x: number, width: number } | null = null;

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

    get directoryLabel() { return this.directory?.center; }

    get rows() {
        type Entry = NavItem & {departmentKey?: string, expanded?: boolean, destination?: string, page?: string, child?: boolean};
        const source: Entry[] = this.items ?? [];
        const directory = this.directory;
        const entries: Entry[] = [];
        if (directory) {
            const local = (item: Entry) => ['rooms','teachers'].includes(item.key);
            const admin = (item: Entry) => ['setup','people'].includes(item.key);
            entries.push(...source.filter(item => !item.separator && !local(item) && !admin(item)));
            if (directory.departments.some(d => d.pages.some(page => page === 'rooms' || page === 'teachers'))) entries.push({key:'center', separator:true, label:directory.center});
            for (const d of directory.departments) {
                if (!d.pages.some(page => page === 'rooms' || page === 'teachers')) continue;
                const active = d.key === directory.active;
                const expanded = active !== this.toggled.includes(d.key);
                entries.push({key:'unit-'+d.key, departmentKey:d.key, expanded, label:d.label});
                if (!expanded) continue;
                if (active) entries.push(...source.filter(item => local(item) && d.pages.includes(item.key)).map(item => ({...item, child:true})));
                else for (const [page, label] of [['rooms',d.places],['teachers','People']]) {
                    if (d.pages.includes(page)) entries.push({key:d.key+'-'+page, destination:d.key, page, label, child:true});
                }
            }
            if (source.some(admin) || this.tools.some(tool => tool.key === 'history')) {
                entries.push({key:'administration', label:'Administration', separator:true}, ...source.filter(admin));
            }
        } else entries.push(...source);
        return entries.map((i) => ({
            ...i,
            className: `nav-item kv-focus${i.child ? ' kv-nav-child' : ''}${i.current ? ' kv-selected' : ''}`,
            ariaCurrent: i.current ? 'page' : null,
            // With a count, the button's name says it in words: "Today, 9 to check". Hidden words inside
            // the flex row would be read with a stray space before the comma ("Today , 9").
            ariaLabel: i.badge ? `${i.label}${i.badgeWords ?? ''}` : null,
            // Folded, only the icon shows: its name comes up on hover (SHOW-600).
            title: this.folded && !i.separator ? i.label : null,
            icon: i.departmentKey ? (i.expanded ? 'M3 6l5 5 5-5' : 'M6 3l5 5-5 5') : ICONS[i.page ?? i.key] ?? null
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
        keep(RAIL_KEY, { folded: this.folded, width: this.width });
    }

    setWidth(width: number) {
        this.width = clampWidth(width);
    }

    /** The edge by keyboard: the arrow keys narrower or wider a step at a time, Home and End the narrowest and widest. */
    edgeKey(event: KeyboardEvent) {
        const to = { ArrowLeft: this.widthNow - RAIL.STEP, ArrowRight: this.widthNow + RAIL.STEP, Home: RAIL.MIN, End: RAIL.MAX }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        this.setWidth(to);
        this.keep();
    }

    /**
     * @param event the edge pressed
     */
    startDrag(event: PointerEvent) {
        if (event.button !== 0) return;
        event.preventDefault();
        this.drag = { x: event.clientX, width: this.widthNow };
        // The cast: the edge is an element.
        (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    }

    moveDrag(event: PointerEvent) {
        if (!this.drag) return;
        this.setWidth(this.drag.width + event.clientX - this.drag.x);
    }

    endDrag() {
        if (!this.drag) return;
        this.drag = null;
        this.keep();
    }

    /**
     * @param event a tool's button (data-tool)
     */
    useTool(event: { currentTarget: { dataset: { tool: string }, getAttribute(name: string): string | null } }) {
        if (event.currentTarget.getAttribute('aria-disabled') === 'true') return;
        this.dispatchEvent(new CustomEvent('tool', { detail: { key: event.currentTarget.dataset.tool } }));
    }

    /**
     * @param event a screen's button (data-screen)
     */
    choose(event: { currentTarget: { dataset: { screen: string } } }) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: event.currentTarget.dataset.screen } }));
    }
}
