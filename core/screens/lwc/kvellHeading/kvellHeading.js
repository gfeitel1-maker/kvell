// @ts-check
/** @import { Id } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';

/**
 * The heading card at the top of every screen's right column on a wide screen (D151, SHOW-149): the
 * screen's title (in the center's words where the list of screens uses them), its day where it has
 * one, the location shown with the way to another (SHOW-136), on Today the day at a glance (SHOW-146),
 * anything the screen puts in it, and the one search (SHOW-65). Under it the saved line (D194): what
 * the frame says (a change just saved, what Undo did, changes that arrived, an import still saving),
 * with Undo (HIST-7) while a change of this tab was just saved on the screen shown.
 *
 * `bar` (Coverage, D193): one white bar across the top instead of a card: the title and what the
 * screen puts in the `start` slot (its views) on the left, its own slot (the date between its arrows)
 * in the middle, the location and the search at the right; the day isn't said again under the title.
 *
 * It holds nothing of its own: the frame (kvellApp) gives it everything and answers its events.
 * Inputs: `heading`, `day`, `words`, `teachers`, `rooms`, `absence` (the search's Record absence, on
 * Today), `undoShown`, `undoDisabled`, `undoTitle`, `note`, `locations`, `location`, `overview` (All locations is
 * shown), `leaving`, `lines` (the day at a glance: { key, text, sub?, label?, to? }), `bar`.
 * Events: `choose` and `query` (the search's, passed on), `undo`, `location` { id }, `overview`, `glance` { to }.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ key: string, text: string, sub?: string, label?: string, to?: string }} GlanceLine a line of the day at a glance
 * @typedef {{ id: Id, name: string }} Location
 * @typedef {HTMLElement & { focusInput(): void, clear(): void }} Search the search (kvellSearch), with its methods
 */
export default class KvellHeading extends LightningElement {
    /** @type {string} */
    @api heading = '';
    /** @type {string} */
    @api day = '';
    /** @type {CenterWords} */
    @api words;
    /**
     * Passed on to the search as they are.
     * @type {readonly object[]}
     */
    @api teachers = [];
    /**
     * Passed on to the search as they are.
     * @type {readonly object[]}
     */
    @api rooms = [];
    /** @type {string} */
    @api absence = '';
    /** @type {boolean} */
    @api undoShown = false;
    /** @type {string} */
    @api undoDisabled = 'true';
    /** @type {string} */
    @api undoTitle = '';
    /** @type {string} */
    @api note = '';
    /** @type {readonly Location[]} */
    @api locations = [];
    /** @type {Id | undefined} */
    @api location;
    /** @type {boolean} */
    @api overview = false;
    /** @type {boolean} */
    @api leaving = false;
    /** @type {readonly GlanceLine[]} */
    @api lines = [];
    // In a narrow column (Coverage's 280px), so the search box's words are a step smaller to fit whole (SHOW-175).
    /** @type {boolean} */
    @api narrow = false;
    /** @type {boolean} */
    @api bar = false;
    /** D200: the saved line holds the board's ways on (its `ways` slot), so it takes room even with nothing said. */
    @api ways = false;
    locationsOpen = false;
    pressed = false;
    focusLocation = false;

    get sectionClass() {
        return this.bar ? 'heading heading_bar kv-card kv-surface' : 'heading kv-card kv-surface';
    }

    get showDay() {
        return Boolean(this.day) && !this.bar;
    }

    /** The saved line takes no room while it has nothing to say. */
    get lineClass() {
        return this.note || this.undoShown || this.ways ? 'line' : 'line line_empty';
    }

    connectedCallback() {
        // A press anywhere else closes the list of locations: a press, since a tap on nothing in iOS clicks nothing (SHOW-139).
        this.onPress = () => {
            if (!this.pressed) this.locationsOpen = false;
            this.pressed = false;
        };
        window.addEventListener('pointerdown', this.onPress);
    }

    disconnectedCallback() {
        // Connected first, so the handler is set.
        window.removeEventListener('pointerdown', /** @type {() => void} */ (this.onPress));
    }

    renderedCallback() {
        if (!this.focusLocation) return;
        this.focusLocation = false;
        // The heading uses shadow DOM, so its template is there; the button may not be.
        /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('[data-action="location"]'))?.focus();
    }

    /** SHOW-67: Ctrl/Cmd+K puts focus in the search. */
    @api
    focusSearch() {
        // The search is always drawn, in the heading's shadow DOM.
        /** @type {Search} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-search')).focusInput();
    }

    /** Empties the search (another screen shown, D155). */
    @api
    clearSearch() {
        // The heading uses shadow DOM, so its template is there.
        /** @type {Search | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-search'))?.clear();
    }

    /** After a move to a screen, focus starts on its title. */
    @api
    focusTitle() {
        // The title is always drawn, in the heading's shadow DOM.
        /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('[data-heading-title]')).focus();
    }

    /** Focus back on the location button (after its list closes). */
    @api
    focusLocationButton() {
        // The heading uses shadow DOM, so its template is there; the button may not be.
        /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('[data-action="location"]'))?.focus();
    }

    undo() {
        this.dispatchEvent(new CustomEvent('undo'));
    }

    /** @param {CustomEvent} event the search's choose, passed on */
    passChoose(event) {
        this.dispatchEvent(new CustomEvent('choose', { detail: event.detail }));
    }

    /**
     * What the search holds, for Rooms and Teachers to narrow their lists to (D155).
     * @param {CustomEvent} event
     */
    passQuery(event) {
        this.dispatchEvent(new CustomEvent('query', { detail: event.detail }));
    }

    get hasLines() {
        return (this.lines ?? []).length > 0;
    }

    get shownLines() {
        return this.lines.map((g) => ({ ...g, subHidden: g.to && g.sub ? 'true' : null }));
    }

    /** @param {{ currentTarget: { dataset: { to: string } } }} event a line's link (data-to) */
    chooseLine(event) {
        this.dispatchEvent(new CustomEvent('glance', { detail: { to: event.currentTarget.dataset.to } }));
    }

    // ---------- locations (SHOW-136, SHOW-139, SHOW-140) ----------

    get hasLocations() {
        return (this.locations ?? []).length > 1;
    }

    get locationName() {
        return this.locations.find((l) => l.id === this.location)?.name ?? Word('location', this.words);
    }

    get locationLabel() {
        return `${Word('location', this.words)}: ${this.locationName}`;
    }

    get locationsExpanded() {
        return String(this.locationsOpen);
    }

    get locationChoices() {
        return this.locations.map((l) => {
            const here = l.id === this.location && !this.overview;
            return { ...l, current: here ? 'true' : null, className: `location-choice kv-focus${here ? ' kv-selected' : ''}` };
        });
    }

    get overviewLabel() {
        return `All ${word('locations', this.words)}`;
    }

    get overviewCurrent() {
        return this.overview ? 'true' : null;
    }

    get overviewClass() {
        return `location-choice location-all kv-focus${this.overview ? ' kv-selected' : ''}`;
    }

    /**
     * Focus goes on the button as the list opens, which Safari leaves to us, so Escape is heard (SHOW-139).
     * @param {{ currentTarget: HTMLElement }} event
     */
    toggleLocations(event) {
        this.locationsOpen = !this.locationsOpen;
        if (this.locationsOpen) event.currentTarget.focus();
    }

    notePress() {
        this.pressed = true;
    }

    /** @param {KeyboardEvent} event */
    locationKey(event) {
        if (event.key !== 'Escape' || !this.locationsOpen) return;
        event.stopPropagation();
        this.closeLocations();
    }

    /**
     * Focus gone elsewhere (a Tab); to nowhere is a press, which is heard itself.
     * @param {{ relatedTarget: Node | null, currentTarget: HTMLElement }} event
     */
    leaveLocations(event) {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) this.locationsOpen = false;
    }

    closeLocations() {
        this.locationsOpen = false;
        this.focusLocation = true;
    }

    /**
     * Another location, or the one shown, chosen: the frame decides; the list closes.
     * @param {{ currentTarget: { dataset: { id: Id } } }} event a location's button (data-id)
     */
    chooseLocation(event) {
        const { id } = event.currentTarget.dataset;
        if (id === this.location && !this.overview) this.closeLocations();
        else this.locationsOpen = false;
        this.dispatchEvent(new CustomEvent('location', { detail: { id } }));
    }

    openOverview() {
        if (this.overview) this.closeLocations();
        else this.locationsOpen = false;
        this.dispatchEvent(new CustomEvent('overview'));
    }
}
