// @ts-check
/** @import { Records, Id, DateText, TimeText, Cover } from 'kvell/types' */
/** @import { Session, CoverRequest, Saved } from 'c/kvellCoverSession' */
/** @import { Target } from './screens' */
import { LightningElement, api } from 'lwc';
import { dayStatus, nextOpenDay, teachersAsOf, onRulesBack } from 'c/kvellRules';
import { heldDay, holdsAll, neededForToday } from 'c/coverageHeld';
import { roundUp, sickReason } from 'c/kvellRoundUp';
import { word, Word } from 'c/kvellWords';
import { NO_NAME, clockIn, closedDayText, unworkableText } from 'c/kvellGrid';
import { placesById, placeName, isProgram, coverPlaceId } from 'c/coveragePlaces';
import { weekLabel, fullDate, monthYear, addDays, weekdayOf, shortDate } from 'c/kvellDateTime';
import { NEW_SESSION, assignCover, chooseTeacher, chooseAlso, chooseRemove, chooseTakeOut, answer, quiet, waysOn } from 'c/kvellCoverSession';
import { frameHeard, noteRecords, takeFrameNotes } from 'c/kvellAutosave';

import { setupUnfinished, allMarked } from 'c/kvellFirstSetup';

import { SCREENS, screenOf, labelOf, targetOf } from './screens';

let tokens = 0; // each change's own token (a cover added or removed, an Undo), so only the answer to it says whether it saved
// Coverage's views (D90), in the order of its view switch; each moves its date by its own unit.
/** @type {readonly View[]} */
const VIEWS = [
    { key: 'rooms', unit: 'day' },
    { key: 'teachers', unit: 'day' },
    { key: 'week', label: 'Week', unit: 'week' },
    { key: 'month', label: 'Month', unit: 'month' }
];
// A phone (D94): below 600px wide the frame becomes a top bar with a menu (SHOW-68).
const PHONE = '(max-width: 599.98px)';
// D151: 900px and narrower the title row stays over the screen; wider, each screen's heading card holds it (SHOW-149).
const NARROW = '(max-width: 900px)';

/**
 * Kvell's screens without any Salesforce code, in one frame (D68): the list of screens on the left
 * of every page (D72), and the screen itself. Wider than 900px each screen's right column opens with
 * its heading card (kvellHeading: the title and day, the location, the search and Undo, D151,
 * SHOW-149), given to the screen in its `head` slot; 900px and narrower the title row sits over the
 * screen (SHOW-143), and on a phone it is the top bar (SHOW-68). Whatever holds
 * the records sits outside it and answers its events, so the same frame runs in Salesforce
 * (kvellSalesforceApp) and in the local preview.
 *
 * Inputs: `data` (the rules input, docs/data.md, with the center's `words`, and optionally the
 * `range` { from, to } of dates it holds records for) and `today`. A date outside the range shows
 * "Loading" instead of a plan made without its absences and covers.
 * Events: `needdata` { date, from?, to? } when records are needed that may not be held, so the
 *         holder can load around `date` (`from` and `to`: the first and last days that must be
 *         held with it). The frame asks for the date chosen on Coverage, and for today's records
 *         (its week, its month and the 31 days after it) on every other screen but a room's week,
 *         which asks for its own dates, as the Time off screen does;
 *         `save` { change } when the admin makes a change:
 *         { type: 'addCover', cover: { teacherId, roomId, date, start, end }, token } (Assign cover;
 *           the grid says it saved, or why not, once `saved` answers its token),
 *         { type: 'saveRecord', kind, record } (a record in the rules' shape; no id creates it; a
 *           room's ageGroupIds and a special day's roomIds set its links),
 *         { type: 'removeRecord', kind, id, token? } (a cover removed on the grid goes with a token,
 *           and the grid says it was removed, or why not, once `saved` answers it, ACT-18),
 *         { type: 'saveRecords', changes, token? } (several saveRecord or removeRecord changes
 *           saved in order, each only after the one before it has saved, with one reload; the
 *           Time off screen's Accept, and a teacher's usual schedule changed in one action). A change with a
 *           token is answered through `saved` { token, ok, error } once it and its reload are done.
 *         `shown` { screen } whenever a screen is chosen, so the holder can work out today again
 *           (after midnight, B42).
 *         { type: 'undo', token } from Undo or Ctrl/Cmd+Z (R15): the holder takes back the last of
 *           this tab's own changes and answers `saved` { token, ok, error, said }.
 *         `needhistory` { day, area } from Setup's History (R16, D151), answered through `history`.
 * Also: `undoable` ({ label } of what Undo would take back, or null), `notice` ({ text }: changes
 * made elsewhere that just arrived, D93) and `history` ({ day, area, entries, more, me, loading,
 * error }), each said or shown by the frame.
 * Every screen may send `save`, `navigate` { screen, roomId?, ageGroupId?, teacherId?, requestId?, recordAbsence?, messageId?, write? } and
 * `openday`; the Time off screen, a room's week and a teacher's week also `needdata` { date, to? },
 * passed on as they are: asking for other dates never changes the day chosen on the grid.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ key: string, label?: string, unit: 'day' | 'week' | 'month' }} View one of Coverage's views
 * @typedef {{ data: Records | undefined, today: DateText | undefined, date: DateText | undefined, request: CoverRequest | null,
 *   screen: string, view: string, focusRoom: Id | null, target: Target }} State
 * @typedef {'title' | 'tab' | 'menu' | 'search' | 'menu-button' | 'location' | { stretch: { roomId: Id, start?: TimeText, end?: TimeText }, also?: undefined }
 *   | { also: Id, stretch?: undefined } | null} FocusNext where focus goes once the frame is next drawn
 * @typedef {{ id: Id, name: string }} Place a location the admin can open
 * @typedef {ReturnType<typeof assignCover>} Panel what Assign cover is given
 * @typedef {NonNullable<ReturnType<typeof heldDay>['plan']>} Plan the day shown, planned
 * @typedef {{ token?: string, ok?: boolean, error?: string, said?: string }} Answer an answer to a change sent with a token
 * @typedef {HTMLElement & { focusSearch(): void, clearSearch(): void, focusTitle(): void, focusLocationButton(): void }} HeadingCard kvellHeading, by its @api
 * @typedef {HTMLElement & { focusInput(): void, clear(): void }} SearchBox kvellSearch, by its @api
 * @typedef {HTMLElement & { showGroup(to: string): void, focusAssign(roomId: Id): boolean }} HomeScreen kvellHome, by its @api
 * @typedef {HTMLElement & { openNextUnder(roomId: Id): void, focusStretch(stretch: { roomId: Id, start?: TimeText, end?: TimeText }): void }} DailyView kvellDailyView, by its @api
 */
/**
 * Focus is on the page itself: nothing, in Kvell or around it, has it.
 * @returns {boolean}
 */
function onThePage() {
    return !document.activeElement || document.activeElement === document.body;
}

export default class KvellApp extends LightningElement {
    // target: the navigation fields the screen shown takes (screens.js), e.g. { roomId, ageGroupId } on Rooms.
    /** @type {State} */
    state = { data: undefined, today: undefined, date: undefined, request: null, screen: 'day', view: 'rooms', focusRoom: null, target: {} };
    /** @type {ReturnType<typeof heldDay>['plan'] | undefined} */
    plan;
    /** @type {Panel['options']} */
    options = [];
    /** @type {(Cover & { roomId: Id | null })[]} */
    dayCovers = []; // the cover records on the day shown, for the grid's stretches (ACT-18)
    closedNote = ''; // a closed day shown on Coverage, in one sentence (D104)
    unworkable = false; // the day shown is held but the rules can't plan it (ACT-2)
    rulesStopped = false; // ...because the rules themselves stopped, for this draw (heldDay's `stopped`)
    /** @type {DateText | null} */
    nextOpen = null; // ... and the next day the center opens, for its "Next open day" link
    /** @type {Panel['covers']} */
    panelCovers = []; // who is covering Assign cover's room in its stretch: [{ id, name, start, end }]
    /** @type {Panel['staffing'] | null} */
    staffing = null; // Assign cover's stretch: { have, need }, for its summary line
    dayChosen = false; // the admin moved the grid to its day (goTo, openDay); after Today or the home it follows today again
    /** @type {Session} */
    cover = NEW_SESSION; // Assign cover's conversation (kvellCoverSession): the covers waiting, what was said, the ways on
    /**
     * Where focus goes once the frame is next drawn, or null: 'title' (the screen's title, after any
     * move to a screen), 'tab' (the chosen view's tab, after the arrow keys move it), 'menu' (the
     * menu's title), 'search' (the menu's search), 'menu-button' (Menu, once the menu has closed),
     * { stretch: { roomId, start?, end? } } (back where Assign cover was opened, once it closes) or
     * { also: roomId } (after an "Also cover": the next one, or the room once none is left).
     * @type {FocusNext}
     */
    focusNext = null;
    /** @type {(CoverRequest & { fine: Panel['fine'] }) | null} */
    panelRequest = null; // the request Assign cover is given, with its mark as the plan has it now
    awaitingCover = false; // arrived with a stretch chosen: Assign cover's opening is to take focus (SHOW-32)
    fellBack = false; // that arrival put focus on the title instead (SHOW-24)
    titleHeld = false; // and focus hasn't moved inside Kvell since
    /**
     * Whether Assign cover may take focus as it opens (SHOW-32): always, unless its arrival fell back
     * to the title; then only while focus is still on the title or on the page itself, so it never
     * takes focus from what the admin moved to while the records loaded ("Next day", say).
     */
    // The template is this component's shadow root (the cast).
    mayTakeFocus = () => !this.fellBack || onThePage() || (this.titleHeld && Boolean(/** @type {ShadowRoot} */ (this.template).activeElement));
    minute = 0; // the minute now, moved on only while today shows on Coverage, so the now line follows the clock
    /** @type {number | null} */
    clockTimer = null;
    phone = false; // the window is a phone's width (SHOW-68): the menu, and Today's phone view
    wide = false; // wider than 900px (D151): each screen's heading card in its right column, no title row
    menuOpen = false; // the phone's menu sheet is open
    query = ''; // what the screen's one search holds (D155): Rooms and Teachers narrow their lists to it
    printing = false; // Coverage's Daily summary is drawn, to print once it has rendered (SETUP-96)
    toPrint = false;
    afterPrint = () => {
        this.printing = false;
    };

    /** @type {Id | undefined} */
    @api location; // the id of the location shown (D119)
    /** @type {Place[]} */
    @api locations = []; // every location the admin can open: [{ id, name }]; its name and the switch show only with several
    /** @type {unknown} passed on to All locations, which reads it */
    @api overview; // each location's counts today, for All locations (SHOW-140): [{ id, name, loading, failed, counts }]
    /** @type {unknown} passed on to Setup's file panel, which reads it */
    @api fileWork; // the Kvell file being saved or opened (kvellFilePanel)
    /** @type {unknown} passed on to Setup, which reads it */
    @api access; // who can open the one shown, for Setup (SETUP-100)
    @api arrived = false; // shown by switching: focus starts on the title
    _leaving = false;

    /** On the way to another location: the screens go, sending or keeping what they hold (SHOW-137). */
    @api
    get leaving() {
        return this._leaving;
    }
    /** @param {boolean} value */
    set leaving(value) {
        this._leaving = Boolean(value);
        if (!this._leaving) return;
        this.menuOpen = false;
        this.locationsOpen = false;
        this.cover = quiet(this.cover);
        this.update({ request: null });
    }

    /** @type {unknown} passed on to Setup's History, which reads it */
    @api history; // Setup's History entries, from whatever holds the records (R16)
    /** @type {{ label?: string } | null | undefined} */
    @api undoable; // what Undo would take back next: { label }, or null (R15)
    frameNote = ''; // what Undo did, or whose changes just arrived (HIST-9, HIST-11)
    /** @type {string | null} */
    undoToken = null; // the Undo waiting for its answer
    /** @type {{ text?: string } | null | undefined} */
    _notice;
    @api announced = ''; // the location now shown, for screen readers: its name is on screen already (SHOW-139)
    locationsOpen = false; // the list of locations is open

    connectedCallback() {
        if (this.arrived) this.focusNext = 'title';
        // Anything inside Kvell taking focus after the title did means the admin moved on (mayTakeFocus).
        // The template is this component's shadow root (the cast).
        /** @type {ShadowRoot} */ (this.template).addEventListener('focusin', () => {
            this.titleHeld = false;
        });
        this.clockTimer = setInterval(() => {
            const minute = Math.floor(Date.now() / 60000);
            if (minute !== this.minute && this.isDay && this.state.date === this.state.today) this.minute = minute;
        }, 15000);
        /** @param {KeyboardEvent} event */
        this.onKey = (event) => {
            this.undoKey(event);
            this.searchKey(event);
        };
        window.addEventListener('keydown', this.onKey);
        // A press anywhere else closes the list of locations: a press, since a tap on nothing in iOS clicks nothing (SHOW-139).
        this.onPress = () => {
            if (!this.pressedLocations) this.locationsOpen = false;
            this.pressedLocations = false;
        };
        window.addEventListener('pointerdown', this.onPress);
        this.phoneQuery = window.matchMedia?.(PHONE);
        this.phone = Boolean(this.phoneQuery?.matches);
        /** @param {MediaQueryListEvent} event */
        this.onPhone = (event) => {
            this.phone = event.matches;
            if (!event.matches) this.menuOpen = false;
            this.forgetSearch();
        };
        this.phoneQuery?.addEventListener?.('change', this.onPhone);
        this.narrowQuery = window.matchMedia?.(NARROW);
        this.wide = Boolean(this.narrowQuery) && !this.narrowQuery.matches;
        /** @param {MediaQueryListEvent} event */
        this.onNarrow = (event) => {
            this.wide = !event.matches;
            this.forgetSearch();
        };
        this.narrowQuery?.addEventListener?.('change', this.onNarrow);
        window.addEventListener('afterprint', this.afterPrint);
        // ACT-2: the day shown planned again once the rules are back after a stop (heldDay said so meanwhile).
        this.stopRulesBack = onRulesBack(() => this.update({}));
    }

    disconnectedCallback() {
        // Disconnected only once connected, which set the timer and every listener (the casts).
        clearInterval(/** @type {number} */ (this.clockTimer));
        this.stopRulesBack?.();
        this.headObserver?.disconnect();
        if (this.onWindowSize) window.removeEventListener('resize', this.onWindowSize);
        this.onWindowSize = null;
        /** @type {Element | null} */
        this.headWatched = null; // re-attached later, the next render watches the heading card again
        window.removeEventListener('keydown', /** @type {(event: KeyboardEvent) => void} */ (this.onKey));
        window.removeEventListener('pointerdown', /** @type {() => void} */ (this.onPress));
        window.removeEventListener('afterprint', this.afterPrint);
        this.phoneQuery?.removeEventListener?.('change', /** @type {(event: MediaQueryListEvent) => void} */ (this.onPhone));
        this.narrowQuery?.removeEventListener?.('change', /** @type {(event: MediaQueryListEvent) => void} */ (this.onNarrow));
    }

    /**
     * D151, SHOW-133: the heading card's height, as --kv-head-height, so the rest of the right column
     * stays in view right under it (each screen's column reads it). Measured again whenever it changes.
     */
    watchHead() {
        // The template is this component's shadow root (the casts).
        /** @type {Element | null} */
        const head = /** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-heading');
        if (head === this.headWatched) return;
        this.headObserver?.disconnect();
        if (this.onWindowSize) window.removeEventListener('resize', this.onWindowSize);
        this.onWindowSize = null;
        this.headWatched = head;
        if (!head || typeof ResizeObserver !== 'function') return;
        // The frame's main is always drawn (the cast).
        const main = /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.main'));
        // SHOW-185: the room the column under the card keeps for its scrollbar (none where scrollbars
        // float over, as on a Mac), so the card keeps the same and their right edges line up. Measured
        // with the card, and again whenever the window's size or zoom changes, which changes it too.
        const probe = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.scrollbar-probe'));
        // The frame's main holds no other inline style. Measured at once, then on every change.
        const measure = () => {
            const gutter = probe ? Math.max(0, probe.offsetWidth - probe.clientWidth) : 0;
            main.setAttribute('style', `--kv-head-height:${Math.ceil(head.getBoundingClientRect().height)}px;--kv-scrollbar:${gutter}px`);
        };
        measure();
        this.headObserver = new ResizeObserver(measure);
        this.headObserver.observe(head);
        if (probe) this.headObserver.observe(probe);
        this.onWindowSize = measure;
        window.addEventListener('resize', measure);
    }

    /**
     * SHOW-67: Ctrl+K (Cmd+K on a Mac) puts focus in the search at the top from anywhere; on a phone
     * it opens the menu with focus in its search.
     * @param {KeyboardEvent} event
     */
    searchKey(event) {
        if (event.key?.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (this.phone) {
            this.menuOpen = true;
            this.focusNext = 'search';
            return;
        }
        // The template is this component's shadow root; wide, the heading card is drawn, else the title row's search (the casts).
        if (this.wide) /** @type {HeadingCard | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-heading'))?.focusSearch();
        else /** @type {SearchBox} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-search.search')).focusInput();
    }

    // ---------- the heading card (D151, SHOW-149) ----------

    get appClass() {
        return `app${this.wide ? ' app_wide' : ''}`;
    }

    /** The title row over the screen, 900px and narrower (and the phone's top bar). */
    get showToolbar() {
        return !this.wide;
    }

    /** What the frame says, in the heading card: an import still saving (SHOW-35), what Undo did, changes that arrived. */
    get headNote() {
        return [this.leaveNote, this.frameNote].filter(Boolean).join(' ');
    }

    /** SHOW-146: on Today the heading card holds the day at a glance (D155: the places fully staffed), leading to Coverage today. */
    get headLines() {
        if (!this.isHome || !this.state.data || !this.state.today) return [];
        return roundUp({ data: this.state.data, today: this.state.today }).glance;
    }

    /**
     * A line of Today's glance: Today moves to its group.
     * @param {CustomEvent<{ to: string }>} event
     */
    headGlance(event) {
        // The template is this component's shadow root (the cast).
        /** @type {HomeScreen | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-home'))?.showGroup(event.detail.to);
    }

    /**
     * D155: what is typed in the screen's one search, which Rooms and Teachers narrow their lists to (ROOMS-15, TEACH-3).
     * @param {CustomEvent<{ text?: string }>} event
     */
    typed(event) {
        this.query = event.detail.text ?? '';
    }

    /**
     * D155: empties the search and what it narrows, so the box shown and the list always agree: on every screen
     * shown, when the window crosses 900px or 600px (another box takes the search's place), and when the phone's
     * menu opens with its own empty box.
     */
    forgetSearch() {
        this.query = '';
        // The template is this component's shadow root (the casts).
        /** @type {SearchBox | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-search.search'))?.clear();
        /** @type {HeadingCard | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-heading'))?.clearSearch();
    }

    /** A screen with no right column of its own (a room's or teacher's week, All locations): the frame gives it one, wide. */
    get pageClass() {
        return this.wide ? 'page page_wide' : 'page';
    }

    /** Focus on the screen's title: in the heading card when wide, else in the title row. */
    focusTitle() {
        // The template is this component's shadow root; wide, the title is the heading card's (the casts).
        const title = this.wide ? /** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-heading') : /** @type {ShadowRoot} */ (this.template).querySelector('.title');
        if (this.wide) /** @type {HeadingCard | null} */ (title)?.focusTitle();
        else /** @type {HTMLElement | null} */ (title)?.focus();
    }

    /** The list of screens: the left column, or on a phone the menu sheet while it is open (SHOW-68). */
    get sideClass() {
        return `side${this.menuOpen ? ' side_open' : ''}`;
    }

    get menuRole() {
        return this.menuOpen ? 'dialog' : null;
    }

    get menuModal() {
        return this.menuOpen ? 'true' : null;
    }

    get menuLabelledBy() {
        return this.menuOpen ? 'menu-title' : null;
    }

    get menuExpanded() {
        return String(this.menuOpen);
    }


    openMenu() {
        this.menuOpen = true;
        this.focusNext = 'menu';
        // The menu's search is a new, empty box: the list it narrows shows all again (D155).
        this.forgetSearch();
    }

    closeMenu() {
        this.menuOpen = false;
        this.focusNext = 'menu-button';
    }

    /**
     * Escape closes the menu, focus going back to Menu.
     * @param {KeyboardEvent} event
     */
    menuKey(event) {
        if (event.key !== 'Escape' || !this.menuOpen) return;
        event.stopPropagation();
        this.closeMenu();
    }

    // ---------- locations (SHOW-136, SHOW-137) ----------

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
            const here = l.id === this.location && !this.isOverview;
            return { ...l, current: here ? 'true' : null, className: `location-choice kv-focus${here ? ' kv-selected' : ''}` };
        });
    }

    /**
     * Focus goes on the button as the list opens, which Safari leaves to us, so Escape is heard (SHOW-139).
     * @param {{ currentTarget: HTMLElement }} event
     */
    toggleLocations(event) {
        this.locationsOpen = !this.locationsOpen;
        if (this.locationsOpen) event.currentTarget.focus();
    }

    /** A press on the list or its button isn't one elsewhere. */
    noteLocationPress() {
        this.pressedLocations = true;
    }

    /** @param {KeyboardEvent} event */
    locationKey(event) {
        if (event.key !== 'Escape' || !this.locationsOpen) return;
        event.stopPropagation();
        this.closeLocations();
    }

    /**
     * Focus gone elsewhere (a Tab); to nowhere is a press, which is heard itself.
     * @param {FocusEvent & { currentTarget: HTMLElement, relatedTarget: Node | null }} event
     */
    leaveLocations(event) {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) this.locationsOpen = false;
    }

    closeLocations() {
        this.locationsOpen = false;
        this.focusNext = 'location';
    }

    /**
     * Another location chosen: whatever holds the records shows it. Only an import still saving says so and stays (SHOW-35).
     * @param {{ currentTarget: { dataset: { id: Id } } }} event a location's button (data-id)
     */
    chooseLocation(event) {
        this.goLocation(event.currentTarget.dataset.id);
    }

    /**
     * The heading card's list of locations (D151): the same choice.
     * @param {CustomEvent<{ id: Id }>} event
     */
    pickLocation(event) {
        this.goLocation(event.detail.id);
    }

    /** @param {Id} id */
    goLocation(id) {
        const label = this.locations.find((l) => l.id === id)?.name ?? '';
        if (id === this.location && this.isOverview) {
            this.locationsOpen = false;
            this.show({ screen: 'day' }); // where Kvell opens (SHOW-240)
            return;
        }
        if (id === this.location || this.mustStay(`location:${id}`, label)) {
            this.closeLocations();
            return;
        }
        this.locationsOpen = false;
        this.dispatchEvent(new CustomEvent('switchlocation', { detail: { id } }));
    }

    // ---------- every location (SHOW-140) ----------

    get isOverview() {
        return this.screen === 'locations';
    }

    get overviewLabel() {
        return `All ${word('locations', this.words)}`;
    }

    get overviewCurrent() {
        return this.isOverview ? 'true' : null;
    }

    get overviewClass() {
        return `location-choice location-all kv-focus${this.isOverview ? ' kv-selected' : ''}`;
    }

    openOverview() {
        if (this.isOverview || this.mustStay('locations', this.overviewLabel)) {
            this.closeLocations();
            return;
        }
        this.locationsOpen = false;
        this.show({ screen: 'locations' });
    }

    /**
     * One chosen there: shown on Coverage, where Kvell opens (SHOW-240), as from the list.
     * @param {CustomEvent<{ id: Id }>} event
     */
    openLocation(event) {
        const { id } = event.detail;
        if (id === this.location) this.show({ screen: 'day' });
        else this.dispatchEvent(new CustomEvent('switchlocation', { detail: { id } }));
    }

    /** Setup's Who can open this location asks who can (SETUP-100). */
    passNeedAccess() {
        this.dispatchEvent(new CustomEvent('needaccess'));
    }

    /**
     * A Kvell file to save or open, passed on as asked (FILE-1, FILE-5).
     * @param {CustomEvent} event
     */
    passFile(event) {
        this.dispatchEvent(new CustomEvent('kvellfile', { detail: event.detail }));
    }

    /**
     * Setup's Add a location, passed on as asked (SETUP-98).
     * @param {CustomEvent} event
     */
    passAddLocation(event) {
        this.dispatchEvent(new CustomEvent('addlocation', { detail: event.detail }));
    }

    /** On Today the search offers each teacher found, first, to record their absence (SHOW-90). */
    get absenceOffer() {
        return this.isHome ? `Record ${word('absence', this.words)}` : '';
    }

    /**
     * A teacher or room chosen in the search (SHOW-65): their week, at once (changes save as the
     * admin works, SHOW-134); only an import still saving says so and stays (SHOW-35). On Today, a
     * teacher's Record absence opens Time off's Record absence instead (SHOW-90, SHOW-92).
     * @param {CustomEvent<{ kind: 'room' | 'teacher', id: Id, action?: string }>} event
     */
    openFound(event) {
        const { kind, id, action } = event.detail;
        this.menuOpen = false;
        if (action === 'absence') {
            // SHOW-92: Time off's Record absence, dated today, the center's own "Sick" reason handed on (never shown on Today, D25).
            this.show({ screen: 'leave', recordAbsence: { date: this.today, reason: sickReason(this.data ?? {}), teacherId: id } });
            return;
        }
        const target = kind === 'room' ? { screen: 'room', roomId: id } : { screen: 'teacher', teacherId: id };
        const label = kind === 'room' ? this.roomName(id) : this.teacherName(id);
        if (this.mustStay(`${kind}:${id}`, label)) return;
        this.show(target);
    }

    /** Changes made elsewhere that just arrived (D93): said in the frame until the next screen. */
    @api
    get notice() {
        return this._notice;
    }
    /** @param {{ text?: string } | null | undefined} value */
    set notice(value) {
        this._notice = value;
        if (value?.text) this.frameNote = value.text;
    }

    /** Undo can't be used: nothing of this tab's to take back, or one Undo is still waiting. */
    get undoDisabled() {
        return String(!this.undoable || Boolean(this.undoToken));
    }

    /** What Undo would take back, said on hover and to a screen reader. */
    get undoTitle() {
        if (this.undoToken) return 'Undo: undoing…';
        return this.undoable?.label ? `Undo: ${this.undoable.label}` : 'Undo: nothing to undo';
    }

    /**
     * R15, HIST-9: Undo takes back the last of this tab's own changes, one at a time. Its answer is
     * said beside it in the frame: what was undone, or why not.
     */
    undo() {
        if (this.undoToken) return;
        if (!this.undoable) {
            this.frameNote = 'Nothing to undo.';
            return;
        }
        this.undoToken = `undo-${++tokens}`;
        this.frameNote = '';
        // What the grid said about the last cover may be what is being undone: it isn't said on.
        this.cover = quiet(this.cover, { ways: true });
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo', token: this.undoToken } } }));
    }

    /**
     * Ctrl+Z (Cmd+Z on a Mac) is Undo anywhere but in a text field, which keeps its own undo.
     * @param {KeyboardEvent} event
     */
    undoKey(event) {
        if (event.key?.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
        // Where the key was pressed: an element, read only for what it is (the cast).
        const target = /** @type {HTMLElement | null} */ (event.composedPath?.()[0] ?? event.target);
        if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(/** @type {string} */ (target?.tagName))) return;
        event.preventDefault();
        this.undo();
    }

    leaveNote = ''; // said when a screen is chosen while an import is still saving (SHOW-35)
    /** @type {string | null} */
    leavingTo = null; // that screen: chosen again, the frame goes there, stopping the import part way
    /** @type {Answer | null | undefined} */
    _saved;

    /**
     * The answer to the last change sent with a token: { token, ok, error } (the Time off screen's
     * Accept, a cover, Undo). Each cover waited for is answered where it was chosen, in the center's
     * words (kvellCoverSession's answer): on Coverage's Rooms view, or on Today for a phone's sheet;
     * an answer arriving while another screen is shown is not said (the line clears there anyway).
     */
    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | null | undefined} value */
    set saved(value) {
        this.hear(value);
    }

    /**
     * An answer to a change sent with a token, from the host.
     * @param {Answer | null | undefined} value
     */
    hear(value) {
        this._saved = value;
        // A save handed over by a screen that has gone (SHOW-134): answered here, and a change kept
        // after it sent now, so nothing typed is lost with the screen.
        const heard = frameHeard(value);
        if (heard?.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: heard.change } }));
        if (heard) return;
        if (value && value.token === this.undoToken) {
            this.undoToken = null;
            this.frameNote = value.ok ? value.said || 'Undone.' : value.error || "It couldn't be undone.";
            return;
        }
        const where = this.isHome ? 'home' : this.isRoomsView ? 'grid' : null;
        // An answer reaching a cover is to a change sent with a token, over the records, on the date shown (the casts).
        this.cover = answer(this.cover, /** @type {Saved | null | undefined} */ (value), { data: this.state.data, date: /** @type {DateText} */ (this.state.date), where });
    }

    /** What the grid says about the covers chosen, once each one's save is answered. */
    get coverStatus() {
        return this.cover.status;
    }

    /** After a cover saved: the message waiting, the next room under, "Also cover" (U12, ACT-65). */
    get ways() {
        // Runs on every draw of the Rooms view, but waysOn reads the records and the date only once a cover's answer
        // was said (it guards on the session's status), and that answer comes over the records on the date shown (the casts).
        return waysOn(this.cover, { data: /** @type {Records} */ (this.state.data), plan: this.plan, date: /** @type {DateText} */ (this.state.date) });
    }

    /** What Today's Assign cover (a phone's sheet) said, on Today (SHOW-70). */
    get homeCoverStatus() {
        return this.isHome ? this.cover.status : '';
    }

    get showHomeToSend() {
        return this.isHome && this.ways.toSend;
    }

    /** Today's Assign cover on a phone: a full-screen sheet over Today (SHOW-70). */
    get coverSheet() {
        return this.isHome && this.hasPanel;
    }

    get sheetLabel() {
        // Drawn only with Assign cover's sheet open (coverSheet), so with a request (the cast).
        return `Assign ${word('cover', this.words)}, ${this.roomName(/** @type {CoverRequest} */ (this.state.request).roomId)}`;
    }

    /** The way to the messages waiting, said the same as on Today: "Open in To send" (U19, D113, SHOW-182). */
    get toSendLabel() {
        return 'Open in To send';
    }

    openToSend() {
        this.show({ screen: 'tosend' });
    }

    /** The next stretch under after the room just covered opens in place, as if chosen on the grid. */
    openNextUnder() {
        // Offered only on the Rooms view (the daily view drawn) with a next room under (cover.next) (the casts).
        /** @type {DailyView} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-daily-view')).openNextUnder(/** @type {NonNullable<Session['next']>} */ (this.cover.next).roomId);
    }

    /** ACT-65: the same teacher offered for the room's other times under, on the Rooms view. */
    get showAlso() {
        return this.isRoomsView && Boolean(this.ways.also);
    }

    /**
     * One "Also cover" pressed: saved through the door like any cover, answered on the grid.
     * @param {{ currentTarget: { dataset: { start: TimeText, end: TimeText } } }} event a time's button (data-start, data-end)
     */
    alsoCover(event) {
        const { start, end } = event.currentTarget.dataset;
        this.sendAlso([{ start, end }]);
    }

    /** "Cover all 3 with ...": each time saved as its own cover, one after another. */
    alsoCoverAll() {
        // Offered only with Also cover shown (showAlso) (the cast).
        this.sendAlso(/** @type {NonNullable<ReturnType<typeof waysOn>['also']>} */ (this.ways.also).rows.map(({ start, end }) => ({ start, end })));
    }

    /** @param {{ start: TimeText, end: TimeText }[]} times */
    sendAlso(times) {
        // Pressed only with Also cover offered (waysOn), over the records held, so the session holds its also (the casts).
        const { session, changes } = chooseAlso(/** @type {Session & { also: NonNullable<Session['also']> }} */ (this.cover), { data: /** @type {Records} */ (this.state.data), times, newToken: () => `cover-${++tokens}` });
        this.cover = session;
        this.focusNext = { also: /** @type {NonNullable<Session['also']>} */ (session.also).roomId };
        for (const change of changes) this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }

    /**
     * A room's name chosen on the grid: its week (U14); a special program's: the Calendar, where it is set up (SHOW-113).
     * @param {CustomEvent<{ roomId: Id }>} event
     */
    openRoom(event) {
        const { roomId } = event.detail;
        if (isProgram(this.state.data, roomId)) this.show({ screen: 'calendar' });
        else this.show({ screen: 'room', roomId });
    }

    @api
    get data() {
        return this.state.data;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        // The records held now, for a change a screen that has gone leaves to the frame (SHOW-134).
        noteRecords(value);
        this.update({ data: value });
    }

    @api
    get today() {
        return this.state.today;
    }
    /**
     * A new today (after midnight) moves the chosen day with it while that day was today, unless the
     * admin chose the day themselves (a day moved to on the grid, or opened from another screen). So
     * Grid opens the new today even when the new today arrives after the grid is already showing
     * (SHOW-16).
     * @param {DateText | undefined} value
     */
    set today(value) {
        const { date, today } = this.state;
        this.update({ today: value, date: date === undefined || (date === today && !this.dayChosen) ? value : date });
    }

    get words() {
        return this.state.data?.words;
    }

    get rooms() {
        return this.state.data?.rooms ?? [];
    }

    /** The rooms and the special programs (D106), for the day's screens: plan.rooms holds both (R27). */
    get places() {
        return this.state.data ? [...placesById(this.state.data).values()] : [];
    }

    get screen() {
        return this.state.screen;
    }

    /** The navigation fields the screen shown takes (screens.js): its room, teacher, request, … */
    get target() {
        return this.state.target;
    }

    get focusRoom() {
        return this.state.focusRoom;
    }

    get isWaiting() {
        return !this.state.data || this.leaving;
    }

    get isHome() {
        return this.screen === 'home';
    }

    get isDay() {
        return this.screen === 'day';
    }

    get isCalendar() {
        return this.screen === 'calendar';
    }

    /**
     * Coverage's view now (D90): the day by room, the day by teacher, the week or the month.
     * @returns {View}
     */
    get coverageView() {
        // The view is always one of VIEWS' keys: the default, or one of its tabs (setView) (the cast).
        return /** @type {View} */ (VIEWS.find((v) => v.key === this.state.view));
    }

    get isRoomsView() {
        return this.isDay && this.state.view === 'rooms';
    }

    get isTeachersView() {
        return this.isDay && this.state.view === 'teachers';
    }

    /** The Week or Month view: the calendar's days (D58), moved here from Calendar. */
    get isCalendarView() {
        return this.isDay && this.coverageView.unit !== 'day';
    }

    /** Coverage's Rooms or Teachers view: the day views, where Print day is offered (SETUP-96). */
    get isDayView() {
        return this.isDay && !this.isCalendarView;
    }

    /** Print day can't be used until the day shown is loaded and planned; a closed day still prints. */
    get printDayDisabled() {
        return String(!this.plan);
    }

    /** Its name, with why it can't be used when it can't, so a keyboard or screen reader hears it too. */
    get printDayLabel() {
        return this.plan ? 'Print day' : `Print day. ${this.printDayTitle}`;
    }

    /** The summary is drawn only while printing from a day view, so a print left unfinished never reaches another screen. */
    get printsDay() {
        return this.printing && this.isDayView;
    }

    get printDayTitle() {
        if (!this.plan) return this.isUnworkable ? this.unworkableNote : 'This day is still loading.';
        return 'The day on one page.';
    }

    /** While Print day's summary is drawn, only it prints (the screen's own content is hidden on paper). */
    get mainClass() {
        return `main${this.printsDay ? ' main_printing' : ''}`;
    }

    /**
     * SETUP-96: Print day draws the Daily summary (SETUP-76) for the day shown, hidden on screen, then
     * opens the browser's print once it has rendered; it is taken down after printing.
     */
    printDay() {
        if (!this.plan) return;
        // Already drawn (a browser that never said printing ended): print it again straight away.
        if (this.printing) {
            window.print();
            return;
        }
        this.printing = true;
        this.toPrint = true;
    }

    get calendarKind() {
        return this.state.view;
    }

    get date() {
        return this.state.date;
    }

    /** R5 (D153): the teachers as held, for what is about one date (Coverage's Teachers view, a cover's panel), which judges that date. */
    get allTeachers() {
        return this.state.data?.teachers ?? [];
    }

    /** The search's teachers: a plain list of names, so judged as of today (R5, D153). */
    get teachers() {
        // teachersAsOf takes records or none, but the checker picks one of its overloads only for either, not both;
        // with records there is today, which comes with them, and with none today isn't read (the casts).
        return teachersAsOf(/** @type {Records} */ (this.state.data), /** @type {DateText} */ (this.state.today))?.teachers ?? [];
    }

    /**
     * Coverage's view switch (SHOW-40): the shared tabs (kv-tabs), the chosen one raised and the only
     * Tab stop, the arrow keys moving between them.
     */
    get viewTabs() {
        /** @type {Record<string, { label: string, selected: string, tabIndex: string }>} */
        const tabs = {};
        for (const v of VIEWS) {
            const chosen = v.key === this.state.view;
            tabs[v.key] = { label: this.viewName(v), selected: String(chosen), tabIndex: chosen ? '0' : '-1' };
        }
        return tabs;
    }

    /**
     * A view's name: Rooms and Teachers in the center's words.
     * @param {View} v
     * @returns {string}
     */
    viewName(v) {
        // Only Week and Month are named by their own label; the day views by their key (the cast).
        return v.unit === 'day' ? Word(v.key, this.words) : /** @type {string} */ (v.label);
    }

    /** The view's panel is named by its tab: "Rooms view". */
    get panelLabel() {
        return `${this.viewName(this.coverageView)} view`;
    }

    /**
     * A view chosen: the same date in that view; anything open on the old view closes.
     * @param {{ currentTarget: { dataset: { view: string } } }} event a view's tab (data-view)
     */
    chooseView(event) {
        this.setView(event.currentTarget.dataset.view);
    }

    /** @param {string} view */
    setView(view) {
        if (view === this.state.view) return;
        this.cover = quiet(this.cover);
        this.update({ view, request: null, focusRoom: null });
    }

    /**
     * Arrow keys, Home and End move between the views, choosing as they go (the ARIA tabs pattern).
     * @param {KeyboardEvent} event
     */
    moveView(event) {
        const at = VIEWS.findIndex((v) => v.key === this.state.view);
        // Looked up by the key's name; a keydown's key is never a name every object has (constructor), so
        // only these four find a move (the cast).
        const to = /** @type {Record<string, number | undefined>} */ ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: VIEWS.length - 1 })[event.key];
        if (to === undefined) return;
        event.preventDefault();
        this.setView(VIEWS[(to + VIEWS.length) % VIEWS.length].key);
        this.focusNext = 'tab';
    }

    /** Coverage's page: wide, the view beside its right column (D151). */
    get coverageClass() {
        return this.wide ? 'coverage-page coverage-page_wide' : 'coverage-page';
    }

    /** Coverage's view switch: wide, alone in a card head at the top of the middle (D151). */
    get viewBarClass() {
        return this.wide ? 'view-bar view-card kv-card kv-surface' : 'view-bar';
    }

    /**
     * A teacher's name on the Teachers view: their week.
     * @param {CustomEvent<{ teacherId: Id }>} event
     */
    openTeacher(event) {
        this.show({ screen: 'teacher', teacherId: event.detail.teacherId });
    }

    get isRooms() {
        return this.screen === 'rooms';
    }

    get isTeachers() {
        return this.screen === 'teachers';
    }

    get isLeave() {
        return this.screen === 'leave';
    }

    get isToSend() {
        return this.screen === 'tosend';
    }

    get isSetup() {
        return this.screen === 'setup';
    }

    get isRoom() {
        return this.screen === 'room';
    }

    get isTeacher() {
        return this.screen === 'teacher';
    }

    /**
     * The list of screens, with what's waiting beside them (from the home's round-up), each count on
     * the screen where it is dealt with: setup needs on Rooms or Teachers, where they are fixed.
     */
    get navItems() {
        const words = this.words;
        // With records and today the round-up is the full one, never the empty view (the cast).
        /** @type {Partial<Exclude<ReturnType<typeof roundUp>, ReturnType<typeof import('c/kvellRoundUp').emptyView>>>} */
        const counts = this.state.data && this.state.today ? /** @type {Exclude<ReturnType<typeof roundUp>, ReturnType<typeof import('c/kvellRoundUp').emptyView>>} */ (roundUp({ data: this.state.data, today: this.state.today })) : {};
        const current = screenOf(this.screen);
        const { drafts = 0, failed = 0 } = counts;
        /** @type {(n: number | undefined, said: string) => { badge?: string, badgeWords?: string }} */
        const badge = (n, said) => (n ? { badge: String(n), badgeWords: `, ${n} ${said}` } : {});
        // Looked up by each screen's key in SCREENS, none named like something every object has.
        /** @type {Record<string, { badge?: string, badgeWords?: string }>} */
        const badges = {
            // D155: Today has no count of its own: each thing it lists is counted on the screen where it is dealt with.
            // D105: a count of what needs the admin there, never a description; nothing when nothing does.
            // SHOW-122: special programs short today are counted too, and named ("1 room and 1 special program to cover today").
            day: counts.roomsShort ? { badge: String(counts.roomsShort), badgeWords: `, ${counts.shortSaid} to cover today` } : {},
            // SHOW-158: each setup need counted once, beside the screen where it is fixed.
            calendar: badge(counts.calendarCount, 'to fix'),
            rooms: badge(counts.roomsCount, 'to fix'),
            teachers: badge(counts.teachersCount, 'to fix'),
            leave: badge(counts.requestsWaiting, 'new'),
            // Drafts waiting for the admin to check and send (R18, MSG-10), and failed sends (R19, U3): what waits there.
            tosend: drafts + failed ? { badge: String(drafts + failed), badgeWords: [drafts && `, ${drafts} to send`, failed && `, ${failed} failed`].filter(Boolean).join('') } : {}
        };
        /** @type {{ key: string, separator?: boolean, label?: string, badge?: string, badgeWords?: string, current?: boolean }[]} */
        const items = [];
        /** @type {number | null} */
        let group = null;
        for (const screen of SCREENS.filter((s) => s.group)) {
            if (group && group !== screen.group) items.push({ key: `sep${group}`, separator: true });
            // Filtered to those with a group (the cast).
            group = /** @type {number} */ (screen.group);
            items.push({ key: screen.key, label: labelOf(screen, words), ...badges[screen.key], current: screen === current || screen.key === current?.within });
        }
        return items;
    }

    /**
     * The screen's title.
     * @returns {string}
     */
    get title() {
        // The screen shown is always one of SCREENS (show returns on any other). The label is used only for a screen
        // with no title of its own, and those all have one (a room's or a teacher's week has a title instead) (the casts).
        const screen = /** @type {import('./screens').Screen} */ (screenOf(this.screen));
        return screen.title ? screen.title({ data: this.state.data, target: this.target, words: this.words }) : /** @type {string} */ (labelOf(screen, this.words));
    }

    /** The date shown: the day, or on Week and Month the week or month holding it (SHOW-41). */
    get dateLabel() {
        const date = this.isHome ? this.state.today : this.state.date;
        if (!date || !(this.isHome || this.isDay)) return '';
        const unit = this.isHome ? 'day' : this.coverageView.unit;
        if (unit === 'week') {
            const monday = addDays(date, 1 - weekdayOf(date));
            return weekLabel(monday, addDays(monday, 6));
        }
        if (unit === 'month') return monthYear(date);
        return fullDate(date);
    }

    /**
     * The day, week or month shown holds today: Today is shown chosen (shaded with a full outline,
     * D73), never faded. It is an action that goes to a date, not an on/off switch, so it is never
     * "pressed": a screen reader hears it as the current date instead (U11, SHOW-34).
     */
    get todayInView() {
        // Drawn only on Coverage, with records, so with the date shown and today (the casts).
        const { date, today } = /** @type {State & { date: DateText, today: DateText }} */ (this.state);
        const unit = this.coverageView.unit;
        if (unit === 'week') return addDays(date, 1 - weekdayOf(date)) === addDays(today, 1 - weekdayOf(today));
        if (unit === 'month') return date.slice(0, 7) === today.slice(0, 7);
        return date === today;
    }

    get todayCurrent() {
        return this.todayInView ? 'date' : null;
    }

    get todayClass() {
        return `kv-button kv-button_secondary kv-button_small kv-focus${this.todayInView ? ' kv-selected' : ''}`;
    }

    /** Previous and Next in the view's unit: "Previous day", "Next week", "Previous month". */
    get previousLabel() {
        return `Previous ${this.coverageView.unit}`;
    }

    get nextLabel() {
        return `Next ${this.coverageView.unit}`;
    }

    get navLabel() {
        return `Choose a ${this.coverageView.unit}`;
    }

    /**
     * The center's clock now, for the grid's now line, only while the day shown is today. Read
     * fresh each time the frame draws; the minute (moved on by the timer) only makes it draw again.
     */
    get nowClock() {
        const { date, today, data } = this.state;
        return this.minute >= 0 && date && date === today ? clockIn(data?.center?.timeZone, Date.now()) : null;
    }

    get isLoading() {
        return Boolean(this.state.data && this.state.date) && !this.plan && !this.isCalendarView && !this.unworkable;
    }

    /** ACT-2: the day shown is held but can't be planned: said so, never "Loading…". */
    get isUnworkable() {
        return this.unworkable && !this.isCalendarView;
    }

    get unworkableNote() {
        return unworkableText(this.state.date === this.state.today ? 'Today' : 'This day', { stopped: this.rulesStopped });
    }

    get hasPanel() {
        return Boolean(this.state.request);
    }

    /** Assign cover's day, said in its label when it isn't today (SHOW-32). */
    get panelDay() {
        const { date, today } = this.state;
        return date && date !== today ? shortDate(date, today) : '';
    }

    /**
     * Assign cover's opening ended (SHOW-32). Arriving from another screen, focus was left for it to
     * take; when it didn't, focus goes to the title, so it never stays on the page (SHOW-24).
     * @param {CustomEvent} event
     */
    coverOpened(event) {
        // The arrival's restriction (mayTakeFocus) was for that opening only: another stretch chosen
        // later takes focus as usual.
        this.fellBack = false;
        this.titleHeld = false;
        if (!this.awaitingCover) return;
        this.awaitingCover = false;
        if (!event.detail.landed) this.fallBackToTitle();
    }

    /**
     * The title, in Assign cover's place, but only when focus is on the page itself: never taken from
     * anything else. Says whether it moved focus.
     * @returns {boolean}
     */
    fallBackToTitle() {
        if (!onThePage()) return false;
        this.focusTitle();
        return true;
    }

    get request() {
        return this.state.request;
    }

    /**
     * A screen chosen in the list of screens: focus moves to the new screen's title, so it never
     * stays in the list looking like a second chosen screen, and the keyboard goes on into the screen.
     * Nothing asks about changes not saved: they save as the admin works (D108, SHOW-134). Only an
     * import still saving says so and stays; that screen chosen again goes there (SHOW-35).
     * @param {CustomEvent<{ screen: string }>} event
     */
    chooseScreen(event) {
        const { screen } = event.detail;
        this.menuOpen = false;
        // Past the check, screenOf finds it; the nav sends only grouped screens, which all have a label (the casts).
        const label = screenOf(screen) ? /** @type {string} */ (labelOf(/** @type {import('./screens').Screen} */ (screenOf(screen)), this.words)) : screen;
        if (this.mustStay(screen, label)) return;
        this.show(event.detail);
    }

    /**
     * While an import is still saving (in Setup), the first choice of `key` says so and stays (SHOW-35).
     * @param {string} key
     * @param {string} label
     * @returns {boolean}
     */
    mustStay(key, label) {
        const tag = screenOf(this.screen)?.editor;
        // The template is this component's shadow root; a screen's editor may say it is still saving (the cast).
        const editor = /** @type {(Element & { isStillSaving?: () => boolean }) | null | undefined} */ (tag && /** @type {ShadowRoot} */ (this.template).querySelector(tag));
        if (!editor?.isStillSaving?.() || this.leavingTo === key) return false;
        // From the phone's menu (now closed), focus goes back to Menu, under the note.
        if (this.phone) this.focusNext = 'menu-button';
        else if (this.focusNext === 'menu-button') this.focusNext = null;
        this.leavingTo = key;
        this.leaveNote = `The import is still saving. Choosing ${label} again will stop it partway.`;
        return true;
    }

    /**
     * A screen asked for by another screen (with the room, teacher or request it is about).
     * @param {CustomEvent<{ screen: string, [field: string]: unknown }>} event
     */
    navigate(event) {
        this.show(event.detail);
    }

    /**
     * SETUP-109, TEACH-58 (D153): the first day of a new school year being prepared, chosen in Setup,
     * or '' to work from today again. Held for this tab only, never saved: Setup's import and Teachers
     * work from it while it is set, each saying so.
     */
    newYearFrom = '';

    /** @param {CustomEvent<{ from?: DateText | null } | null | undefined>} event */
    setNewYear(event) {
        event.stopPropagation();
        this.newYearFrom = event.detail?.from || '';
        // DATA-43: the frame reads the first month's covers with every load while it is held.
        this.dispatchEvent(new CustomEvent('newyear', { detail: { from: this.newYearFrom } }));
    }

    /**
     * Show a screen, with focus on its title: from inside the old screen the button pressed goes with
     * it, and from the list of screens focus moves on into the screen. The home is always about today. Whatever the screen shows must be held: the
     * day chosen for the grid, today's records for the rest (a room's week asks for its own).
     * Today's "Record an absence" sends `recordAbsence`: Time off opens Record absence with focus on
     * its teacher field instead of the title (SHOW-92); a teacher's week sends `teacherId`, and focus
     * goes to the date (LEAVE-23).
     * @param {{ screen: string, recordAbsence?: unknown, teacherId?: Id, [field: string]: unknown }} asked
     */
    show(asked) {
        // D151: History is Setup's last section; anything still asking for it opens it there.
        const detail = asked.screen === 'history' ? { screen: 'setup', startSection: 'history' } : asked;
        const { screen, recordAbsence, teacherId } = detail;
        const shown = screenOf(screen);
        if (!shown) return;
        this.cover = quiet(this.cover);
        this.leaveNote = '';
        this.frameNote = '';
        this.leavingTo = null;
        // Each screen is given the navigation fields it takes (screens.js), and only those.
        this.update({ screen, request: null, focusRoom: null, target: targetOf(shown, detail) });
        // D155: the search starts empty on every screen shown, so no list opens narrowed.
        this.forgetSearch();
        // Time off puts focus in Record absence itself when it is asked to record one, from Today
        // (SHOW-92, the teacher field) or from a teacher's week (LEAVE-23, the date); the title mustn't take it back.
        const focusTitle = !recordAbsence && !(screen === 'leave' && teacherId);
        if (focusTitle) this.focusNext = 'title';
        else if (this.focusNext === 'title') this.focusNext = null;
        if (screen === 'home') this.dayChosen = false;
        this.dispatchEvent(new CustomEvent('shown', { detail: { screen } }));
        const { data, today, date } = this.state;
        if (!data || !today) return;
        if (screen === 'home' && date !== today) this.update({ date: today });
        if (screen === 'day') {
            // With today there is a date: the today setter sets it too (the casts).
            if (!this.holds(/** @type {DateText} */ (date), /** @type {DateText} */ (date))) this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
        } else if (screen !== 'room') {
            const { from, to } = neededForToday(today);
            if (!this.holds(from, to)) this.dispatchEvent(new CustomEvent('needdata', { detail: { date: today, from, to } }));
        }
    }

    /**
     * The records held cover every day from `from` to `to` (all of them, when no range is given).
     * Asked only past show's check that records are held (the cast).
     * @param {DateText} from
     * @param {DateText} to
     * @returns {boolean}
     */
    holds(from, to) {
        return holdsAll(/** @type {Records} */ (this.state.data).range, from, to);
    }

    /**
     * Open a day on Coverage's Rooms view: the room chosen, and Assign cover if a stretch was chosen.
     * @param {CustomEvent<{ date: DateText, roomId?: Id, start?: TimeText, end?: TimeText }>} event
     */
    openDay(event) {
        const { date, roomId, start, end } = event.detail;
        // A phone's Today: Assign cover opens over Today as a sheet, not on the grid (SHOW-70).
        if (this.phone && this.isHome && start && date === this.state.today) {
            this.cover = quiet(this.cover);
            // A stretch chosen (start) comes with its room and its end (the cast).
            this.update({ date, request: /** @type {CoverRequest} */ ({ roomId, start, end }) });
            return;
        }
        this.update({ screen: 'day', view: 'rooms', focusRoom: roomId ?? null });
        // SHOW-32: arriving to open Assign cover (a stretch chosen), focus goes there, not to the title,
        // unless it isn't drawn or doesn't take it (SHOW-24).
        this.focusNext = start ? null : 'title';
        this.goTo(date);
        if (start) {
            // A stretch chosen (start) comes with its room and its end (the cast).
            this.update({ request: /** @type {CoverRequest} */ ({ roomId, start, end }) });
            this.awaitingCover = true;
        }
    }

    /**
     * A screen needs the records for other dates (the Time off screen may add `to`, the last day that
     * must be held with it): passed on as asked. The day chosen on the grid stays as it was.
     * @param {CustomEvent<{ date: DateText, to?: DateText }>} event
     */
    passNeedData(event) {
        const { date, to } = event.detail;
        this.dispatchEvent(new CustomEvent('needdata', { detail: to ? { date, to } : { date } }));
    }

    /**
     * Setup's History needs a day's entries: passed on as asked (R16).
     * @param {CustomEvent} event
     */
    passNeedHistory(event) {
        this.dispatchEvent(new CustomEvent('needhistory', { detail: event.detail }));
    }

    /**
     * A change from any screen, passed to whatever holds the records.
     * @param {CustomEvent<{ change: unknown }>} event
     */
    passSave(event) {
        const change = /** @type {Record<string, unknown> | null | undefined} */ (event.detail.change);
        // MSG-60 (D185): nothing done while the center is being set up drafts a message to a teacher.
        const quiet = change && typeof change === 'object' && this.settingUp;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: quiet ? { ...change, firstSetup: true } : change } }));
    }

    // ---------- the first setup (D190, SETUP-170 to SETUP-180) ----------

    setupAside = false; // "Open a Kvell file" from the box: Setup's Back up or move shows instead, for this tab
    wasSettingUp = false; // the first setup was drawn last time: its end opens Coverage

    /**
     * Until the location is set up, the first setup takes the place of every screen (SETUP-180). Once
     * it has opened, it stays until finished (all four marked), even after the records alone would count
     * as set up (a first schedule placed), so it is never cut off halfway.
     */
    get settingUp() {
        if (this.setupAside || this.leaving) return false;
        return setupUnfinished(this.state.data) || (this.wasSettingUp && !allMarked(this.state.data));
    }

    /** The box's "Open a Kvell file": Setup's Back up or move (FILE-9). */
    openKvellFile() {
        this.setupAside = true;
        this.show({ screen: 'setup', startSection: 'file' });
    }

    /** Setting up finished, said by the first setup: Kvell opens on Coverage (SHOW-240). */
    setupFinished() {
        this.show({ screen: 'day' });
        this.focusNext = 'title';
    }

    /**
     * The day is planned only for the grid (other screens plan their own days), and only again when
     * the data, the date or the screen changes; Assign cover's options only when its request does.
     * When new records leave Assign cover's room inactive or gone, Assign cover closes and focus goes
     * to the screen's title, so the frame keeps working (SHOW-26).
     * @param {Partial<State>} changes
     */
    update(changes) {
        const before = this.state;
        this.state = { ...this.state, ...changes };
        const { data, date, request, screen, view } = this.state;
        // Week and Month plan their own days (kvellCalendar), so only the day views plan here.
        const dayView = view === 'rooms' || view === 'teachers';
        // The day is planned on Coverage's day views, and on Today while a phone's Assign cover is open (SHOW-70).
        const planned = (screen === 'day' && dayView) || (screen === 'home' && Boolean(request));
        // ACT-2: planned only when its records are held; asked again only when what it depends on changed.
        const again = !this.plan || data !== before.data || date !== before.date || screen !== before.screen;
        if (!planned) {
            this.plan = undefined;
            this.unworkable = false;
            this.rulesStopped = false;
        } else if (again) {
            const day = heldDay(data, date);
            this.plan = day.plan ?? undefined;
            this.unworkable = day.status === 'unworkable';
            this.rulesStopped = Boolean(day.stopped);
        }
        const held = Boolean(this.plan);
        // D104: a closed day says why, and offers the next day the center opens (R34).
        // Past Boolean(plan) there is one; a day is planned only from its records, on a date (the casts).
        const closed = Boolean(this.plan) && dayStatus(/** @type {Plan} */ (this.plan)) !== 'open';
        if (closed && (data !== before.data || date !== before.date || this.state.today !== before.today || !this.closedNote)) {
            this.closedNote = closedDayText(data, /** @type {DateText} */ (date), this.state.today);
            this.nextOpen = nextOpenDay(/** @type {Records} */ (data), /** @type {DateText} */ (date));
        } else if (!closed) {
            this.closedNote = '';
            this.nextOpen = null;
        }
        if (!held) this.dayCovers = [];
        // A cover for a special program is shown in the program's column, whose id is its roomId in the plan (R29).
        // Held: planned from its records (the cast).
        else if (data !== before.data || date !== before.date || screen !== before.screen || !before.request) this.dayCovers = (/** @type {Records} */ (data).covers ?? []).filter((c) => c.date === date).map((c) => ({ ...c, roomId: coverPlaceId(c) }));
        // What Assign cover is given: the teachers to choose from, who covers there already, where the stretch stands.
        // With no request or no plan Assign cover reads nothing else; a plan comes only from records on a date, so
        // then both are there (the cast).
        const panel = assignCover(/** @type {Parameters<typeof assignCover>[0]} */ ({ data, date, plan: held ? this.plan : null, dayCovers: this.dayCovers, request }));
        this.options = panel.options;
        this.panelCovers = panel.covers;
        this.staffing = panel.staffing;
        if (panel.refused) {
            this.state = { ...this.state, request: null };
            this.focusNext = 'title';
        }
        // The mark as the plan has it now, never a copy from when the stretch was chosen (ACT-60, ACT-61).
        const asked = this.state.request;
        this.panelRequest = asked ? { ...asked, fine: panel.fine } : null;
        // Assign cover gone (another day, Close, a teacher chosen, SHOW-26): nothing is left to wait for.
        if (!this.state.request) {
            this.awaitingCover = false;
            this.fellBack = false;
            this.titleHeld = false;
        }
    }

    /** @param {DateText} date */
    goTo(date) {
        this.dayChosen = true;
        this.cover = quiet(this.cover);
        this.update({ date, request: null });
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
    }

    /**
     * D104: "Next open day" chosen on a closed day: Coverage moves to it.
     * @param {CustomEvent<{ date: DateText }>} event
     */
    openNextOpenDay(event) {
        this.goTo(event.detail.date);
    }

    /** Previous and Next move the date by the view's unit: a day, a week or a month (SHOW-41). */
    previousDay() {
        // Drawn only on Coverage, with records, so with the date shown (the cast).
        this.goTo(moveBy(/** @type {DateText} */ (this.state.date), this.coverageView.unit, -1));
    }

    nextDay() {
        // As Previous (the cast).
        this.goTo(moveBy(/** @type {DateText} */ (this.state.date), this.coverageView.unit, 1));
    }

    /** Today chosen on Coverage: it follows today again, as it does from the home. */
    backToToday() {
        // Drawn only on Coverage, with records, so with today (the cast).
        if (this.state.date !== this.state.today) this.goTo(/** @type {DateText} */ (this.state.today));
        this.dayChosen = false;
    }

    /** @param {CustomEvent<CoverRequest>} event */
    openCover(event) {
        this.cover = quiet(this.cover);
        this.update({ request: { ...event.detail } });
    }

    /**
     * A stretch chosen only for its covers: who is covering there, each with Remove (ACT-18).
     * @param {CustomEvent<CoverRequest>} event
     */
    showCovers(event) {
        this.cover = quiet(this.cover);
        this.update({ request: { ...event.detail, assign: false } });
    }

    /**
     * @param {Id} teacherId
     * @returns {string}
     */
    teacherName(teacherId) {
        return this.state.data?.teachers?.find((t) => t.id === teacherId)?.name?.trim() || NO_NAME;
    }

    /**
     * @param {Id} roomId
     * @returns {string}
     */
    roomName(roomId) {
        return this.state.data ? placeName(this.state.data, roomId) : NO_NAME;
    }

    /**
     * A cover removed (after Remove was asked and answered): sent with a token, so it is said
     * removed only once its answer comes back, and the room's coverage changes with the reload.
     * The stretch may change, so focus goes to its room, as after a cover is chosen (ACT-18).
     * @param {CustomEvent<{ coverId: Id }>} event
     */
    removeCover(event) {
        const record = this.dayCovers.find((c) => c.id === event.detail.coverId);
        if (!record) return;
        // ACT-77 (D163): a stand-in's cover takes that person out of the teacher's place for the day, on any date.
        const choose = record.standsInFor ? chooseTakeOut : chooseRemove;
        // Remove is in Assign cover, drawn over the records with its request; a cover there has its place (the casts).
        const { session, change } = choose(this.cover, /** @type {{ data: Records, record: Cover & { roomId: Id }, token: string, home: boolean }} */ ({ data: this.state.data, record, token: `cover-${++tokens}`, home: this.isHome }));
        this.cover = session;
        this.focusNext = { stretch: { roomId: /** @type {CoverRequest} */ (this.state.request).roomId } };
        this.update({ request: null });
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }

    /** ACT-60 on a phone (SHOW-70): the sheet's Assign cover isn't in the grid, so its mark is saved here, for the sheet's day. */
    /** @param {CustomEvent<{ roomId: Id, start: TimeText, end: TimeText, note?: string }>} event */
    markFine(event) {
        event.stopPropagation();
        const { roomId, start, end, note } = event.detail;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'override', record: { roomId, date: this.state.date, start, end, note } } } }));
        this.closeCover();
    }

    /** Assign cover closed without a choice: focus goes back to the stretch that opened it. */
    closeCover() {
        // Closed only from Assign cover, open with its request (the cast).
        const { roomId, start, end } = /** @type {CoverRequest} */ (this.state.request);
        this.focusNext = { stretch: { roomId, start, end } };
        this.update({ request: null });
    }

    /**
     * A teacher chosen: the stretch will change once the cover saves, so focus goes to its room. The
     * cover goes with a token, so it is said saved only once its answer comes back (S1).
     * @param {CustomEvent<{ teacherId: Id }>} event
     */
    chooseCover(event) {
        // Chosen only in Assign cover, open with its request over the records on the date shown (the casts).
        const request = /** @type {CoverRequest} */ (this.state.request);
        const { session, change } = chooseTeacher(this.cover, { data: /** @type {Records} */ (this.state.data), date: /** @type {DateText} */ (this.state.date), request, teacherId: event.detail.teacherId, token: `cover-${++tokens}`, home: this.isHome });
        this.cover = session;
        this.focusNext = { stretch: { roomId: request.roomId } };
        this.update({ request: null });
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }

    renderedCallback() {
        // The first setup is all there is until the center is set up (SETUP-180): nothing of the frame is drawn.
        if (this.settingUp) {
            this.wasSettingUp = true;
            return;
        }
        // Finished: the holders answer the last save only after its reload, by which time the first
        // setup has gone, so the frame itself opens Coverage, focus on its title (SHOW-240).
        if (this.wasSettingUp) {
            this.wasSettingUp = false;
            // Not on the way to another location, which opens its own frame.
            if (!this.setupAside && !this.leaving) {
                this.show({ screen: 'day' });
                this.focusNext = 'title';
            }
        }
        // Words a screen left as it went (a Send it didn't make): said in the frame (SHOW-134).
        // Not on the way to another location: the frame there says them.
        const notes = this.leaving ? [] : takeFrameNotes();
        if (notes.length) this.frameNote = [this.frameNote, ...notes].filter(Boolean).join(' ');
        this.watchHead();
        // While a sheet is open, everything behind it is out of reach of the keyboard and screen readers.
        // The template is this component's shadow root, and the frame's main and side are always drawn (the casts).
        /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.main')).inert = this.menuOpen || this.coverSheet;
        /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.side')).inert = this.coverSheet;
        // A print the browser never said had ended is taken down on leaving the day views (SETUP-96).
        if (this.printing && !this.isDayView) this.printing = false;
        if (this.toPrint) {
            this.toPrint = false;
            window.print();
        }
        // Arriving with a stretch chosen (SHOW-32): Assign cover takes focus as it opens; when it isn't
        // drawn (the records still loading, a day that can't be worked out, closed by SHOW-26), the title.
        // Anything else asked of focus since wins.
        if (this.focusNext) this.awaitingCover = false;
        else if (this.awaitingCover && !/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-cover-panel.cover')) {
            this.awaitingCover = false;
            // Not drawn yet (the records loading): when it is, its opening takes focus only from the title or the page.
            if (this.fallBackToTitle()) {
                this.fellBack = true;
                this.titleHeld = true;
            }
        }
        const to = this.focusNext;
        if (!to) return;
        this.focusNext = null;
        // Each is asked for only once it is drawn: the chosen tab after the arrow keys, the menu's title and
        // search once it opened, Menu once it closed; the others may be gone, and are asked for with ?. (the casts).
        if (to === 'title') this.focusTitle();
        else if (to === 'tab') /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.kv-tab[aria-selected="true"]')).focus();
        else if (to === 'menu') /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('[data-menu-title]')).focus();
        else if (to === 'search') /** @type {SearchBox} */ (/** @type {ShadowRoot} */ (this.template).querySelector('[data-search="menu"]')).focusInput();
        else if (to === 'location') {
            if (this.wide) /** @type {HeadingCard | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-heading'))?.focusLocationButton();
            else /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('[data-action="location"]'))?.focus();
        }
        else if (to === 'menu-button') /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.menu-button')).focus();
        else if (to.stretch) {
            const home = /** @type {HomeScreen | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-home'));
            // Today's sheet closed: back to that room's Assign cover, or the title once the room is covered.
            if (home) {
                if (!home.focusAssign(to.stretch.roomId)) this.focusTitle();
            } else {
                /** @type {DailyView | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-daily-view'))?.focusStretch(to.stretch);
            }
        } else if (to.also) {
            // An "Also cover" pressed: on to the next one, or to the room once none is left (SHOW-24).
            const next = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.also .kv-button'));
            if (next) next.focus();
            else /** @type {DailyView | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-daily-view'))?.focusStretch({ roomId: to.also });
        }
    }
}

/**
 * A date moved by days, weeks or months; a month on keeps the day of the month where it can, else the
 * month's last day ("2027-01-31" a month on is "2027-02-28").
 * @param {DateText} date
 * @param {View['unit']} unit
 * @param {number} n
 * @returns {DateText}
 */
function moveBy(date, unit, n) {
    if (unit === 'day') return addDays(date, n);
    if (unit === 'week') return addDays(date, 7 * n);
    const months = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + n;
    const year = Math.floor(months / 12);
    const month = (months % 12) + 1;
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(Number(date.slice(8)), last)).padStart(2, '0')}`;
}
