// @ts-check
/** @import { Id } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import { fitBar } from 'c/kvellBar';

/**
 * Today's heading card on a wide screen (D151, SHOW-630), and the top bar of every other screen (`bar`, SHOW-740): the
 * screen's title (in the center's words where the list of screens uses them), its day where it has
 * one, the location shown with the way to another (SHOW-136),
 * anything the screen puts in it, and the one search (SHOW-65). Under it the saved line (D194): what
 * the frame says (a change just saved, what Undo did, changes that arrived, an import still saving),
 * with Undo (HIST-7) while a change of this tab was just saved on the screen shown.
 *
 * `bar` (Coverage, D193; every screen, D218): one white bar across the top instead of a card: the way
 * back (the `back` slot), the title, what it is and what the screen puts in the `start` slot (Coverage's
 * views) on the left, its own slot (the date between its arrows) in the middle, then the screen's main
 * actions (the `actions` slot), the location and the search at the right; the day isn't said again
 * under the title.
 *
 * It holds nothing of its own: the frame (kvellApp) gives it everything and answers its events.
 * Inputs: `heading`, `kind` (D218: what the chosen person or room is, after the name), `day`, `words`, `teachers`, `rooms`, `absence` (the search's Record absence, on
 * Today), `undoShown`, `undoDisabled`, `undoTitle`, `note`, `refusal` (words saying a change wasn't saved, after the note, SHOW-134), `locations`, `location`, `overview` (All locations is
 * shown), `leaving`, `bar`.
 * Events: `choose` and `query` (the search's, passed on), `undo`, `location` { id }, `overview`.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ id: Id, name: string }} Location
 * @typedef {HTMLElement & { focusInput(): void, clear(): void }} Search the search (kvellSearch), with its methods
 */
export default class KvellHeading extends LightningElement {
    /** @type {string} */
    @api heading = '';
    /** @type {string} */
    @api day = '';
    /** D218: what the chosen person or room is, said after the name. */
    @api kind = '';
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
    /** @type {string} */
    @api refusal = '';
    /** @type {readonly Location[]} */
    @api locations = [];
    /** @type {Id | undefined} */
    @api location;
    /** @type {boolean} */
    @api overview = false;
    /** @type {boolean} */
    @api leaving = false;
    // In a narrow column (Coverage's 280px), so the search box's words are a step smaller to fit whole (SHOW-175).
    /** @type {boolean} */
    @api narrow = false;
    /** @type {boolean} */
    @api bar = false;
    /** D200: the saved line holds the board's ways on (its `ways` slot), so it takes room even with nothing said. */
    @api ways = false;
    /**
     * D261: the title and what follows it (Setup's tabs) keep one line, never wrapping under the title; what
     * doesn't fit beside the search makes the bar too wide, and the frame moves it to the line under the bar.
     * @type {boolean}
     */
    @api singleRow = false;
    locationsOpen = false;
    pressed = false;
    focusLocation = false;

    /** @type {ResizeObserver | null} watches what the bar holds, so its row is chosen again when any of it changes size */
    fitter = null;

    get sectionClass() {
        if (!this.bar) return 'heading kv-card kv-surface';
        return this.singleRow ? 'heading heading_bar heading_single-row kv-card kv-surface' : 'heading heading_bar kv-card kv-surface';
    }

    get showDay() {
        return Boolean(this.day) && !this.bar;
    }

    /** A refusal, after the note: in the warning's look, never the saved line's quiet words (SHOW-134). */
    get refusalText() {
        return this.refusal ? `${this.note ? ' ' : ''}${this.refusal}` : '';
    }

    /** The saved tick: beside a change saved, never beside a refusal (SHOW-291). */
    get tickShown() {
        return this.undoShown && !this.refusal;
    }

    /** The saved line takes no room while it has nothing to say. */
    get lineClass() {
        return this.note || this.refusal || this.undoShown || this.ways ? 'line' : 'line line_empty';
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
        this.fitter?.disconnect();
        this.fitter = null;
    }

    renderedCallback() {
        this.watchFit();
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
            return { ...l, current: here ? 'true' : null, className: `kv-location-choice kv-focus${here ? ' kv-selected' : ''}` };
        });
    }

    get overviewLabel() {
        return `All ${word('locations', this.words)}`;
    }

    get overviewCurrent() {
        return this.overview ? 'true' : null;
    }

    get overviewClass() {
        return `kv-location-choice location-all kv-focus${this.overview ? ' kv-selected' : ''}`;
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

    // ---------- the bar's one row (SHOW-740) ----------

    /**
     * SHOW-740: the bar chooses its row for what it holds (fitBar, kvellBar), measured as drawn and watched while it
     * shows, so a longer date, an action more or a narrower window chooses again; the saved line, under the bar,
     * changes nothing.
     */
    watchFit() {
        if (!this.bar || typeof ResizeObserver === 'undefined') return;
        // The heading uses shadow DOM, so its template is there (the cast).
        const root = /** @type {ShadowRoot} */ (this.template);
        const section = /** @type {HTMLElement | null} */ (root.querySelector('section'));
        if (!section) return;
        // Measured as drawn, before it is painted; later changes of size are answered on the next frame, never
        // inside the observer's own turn, which would change what it watches as it reports it.
        this.fitter?.disconnect();
        this.fitter = new ResizeObserver(() => requestAnimationFrame(() => this.fit()));
        this.fitter.observe(section);
        for (const part of root.querySelectorAll('.head-row > *, .end > *, .middle > *')) {
            const slotted = part instanceof HTMLSlotElement ? part.assignedElements({ flatten: true }) : [part];
            for (const el of slotted) this.fitter.observe(el);
        }
        this.fit();
    }

    /** Chooses the bar's row (fitBar, kvellBar). */
    fit() {
        // The heading uses shadow DOM, so its template is there (the cast).
        const section = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('section'));
        if (section) fitBar(section);
    }
}
