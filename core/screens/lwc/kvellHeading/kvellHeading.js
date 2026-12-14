import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';

/**
 * The heading card at the top of every screen's right column on a wide screen (D151, SHOW-149): the
 * screen's title (in the center's words where the list of screens uses them), its day where it has
 * one, the location shown with the way to another (SHOW-136), on Today the day at a glance (SHOW-146),
 * anything the screen puts in it (Coverage's day buttons), the one search (SHOW-65) and Undo (HIST-7),
 * with what the frame says (what Undo did, changes that arrived, an import still saving).
 *
 * It holds nothing of its own: the frame (kvellApp) gives it everything and answers its events.
 * Inputs: `heading`, `day`, `words`, `teachers`, `rooms`, `absence` (the search's Record absence, on
 * Today), `undoDisabled`, `undoTitle`, `note`, `locations`, `location`, `overview` (All locations is
 * shown), `leaving`, `lines` (the day at a glance: { key, text, sub?, label?, to? }).
 * Events: `choose` and `query` (the search's, passed on), `undo`, `location` { id }, `overview`, `glance` { to }.
 */
export default class KvellHeading extends LightningElement {
    @api heading = '';
    @api day = '';
    @api words;
    @api teachers = [];
    @api rooms = [];
    @api absence = '';
    @api undoDisabled = 'true';
    @api undoTitle = '';
    @api note = '';
    @api locations = [];
    @api location;
    @api overview = false;
    @api leaving = false;
    @api lines = [];
    // In a narrow column (Coverage's 280px), so the search box's words are a step smaller to fit whole (SHOW-175).
    @api narrow = false;
    locationsOpen = false;
    pressed = false;
    focusLocation = false;

    connectedCallback() {
        // A press anywhere else closes the list of locations: a press, since a tap on nothing in iOS clicks nothing (SHOW-139).
        this.onPress = () => {
            if (!this.pressed) this.locationsOpen = false;
            this.pressed = false;
        };
        window.addEventListener('pointerdown', this.onPress);
    }

    disconnectedCallback() {
        window.removeEventListener('pointerdown', this.onPress);
    }

    renderedCallback() {
        if (!this.focusLocation) return;
        this.focusLocation = false;
        this.template.querySelector('[data-action="location"]')?.focus();
    }

    /** SHOW-67: Ctrl/Cmd+K puts focus in the search. */
    @api
    focusSearch() {
        this.template.querySelector('c-kvell-search').focusInput();
    }

    /** Empties the search (another screen shown, D155). */
    @api
    clearSearch() {
        this.template.querySelector('c-kvell-search')?.clear();
    }

    /** After a move to a screen, focus starts on its title. */
    @api
    focusTitle() {
        this.template.querySelector('[data-heading-title]').focus();
    }

    /** Focus back on the location button (after its list closes). */
    @api
    focusLocationButton() {
        this.template.querySelector('[data-action="location"]')?.focus();
    }

    undo() {
        this.dispatchEvent(new CustomEvent('undo'));
    }

    passChoose(event) {
        this.dispatchEvent(new CustomEvent('choose', { detail: event.detail }));
    }

    /** What the search holds, for Rooms and Teachers to narrow their lists to (D155). */
    passQuery(event) {
        this.dispatchEvent(new CustomEvent('query', { detail: event.detail }));
    }

    get hasLines() {
        return (this.lines ?? []).length > 0;
    }

    get shownLines() {
        return this.lines.map((g) => ({ ...g, subHidden: g.to && g.sub ? 'true' : null }));
    }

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

    /** Focus goes on the button as the list opens, which Safari leaves to us, so Escape is heard (SHOW-139). */
    toggleLocations(event) {
        this.locationsOpen = !this.locationsOpen;
        if (this.locationsOpen) event.currentTarget.focus();
    }

    notePress() {
        this.pressed = true;
    }

    locationKey(event) {
        if (event.key !== 'Escape' || !this.locationsOpen) return;
        event.stopPropagation();
        this.closeLocations();
    }

    /** Focus gone elsewhere (a Tab); to nowhere is a press, which is heard itself. */
    leaveLocations(event) {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) this.locationsOpen = false;
    }

    closeLocations() {
        this.locationsOpen = false;
        this.focusLocation = true;
    }

    /** Another location, or the one shown, chosen: the frame decides; the list closes. */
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
