import { frameBar, pageTitle } from 'c/kvellBar';
import { LightningElement, api } from 'lwc';
import { closesEarly } from 'c/kvellEarlyBreaks';
import { dayStatus, nextOpenDay, teachersAsOf, onRulesBack, cycleWeeks } from 'c/kvellRules';
import { heldDay, holdsAll, neededForToday } from 'c/coverageHeld';
import { roundUp, sickReason, startDay } from 'c/kvellRoundUp';
import { word, Word } from 'c/kvellWords';
import { NO_NAME, clockIn, closedDayText, unworkableText } from 'c/kvellGrid';
import { placesById, placeName, isProgram, coverPlaceId } from 'c/coveragePlaces';
import { weekLabel, fullDate, shortDate, monthDay, monthYear, addDays, weekdayOf } from 'c/kvellDateTime';
import { NEW_SESSION, assignCover, chooseTeacher, chooseAlso, chooseRemove, chooseTakeOut, answer, quiet, waysOn } from 'c/kvellCoverSession';
import { frameHeard, noteRecords, takeFrameNotes } from 'c/kvellAutosave';

import { setupUnfinished, allMarked } from 'c/kvellFirstSetup';

import { SCREENS, PEOPLE, MOVE, GROUP_LABELS, screenOf, labelOf, targetOf } from './screens';
import type { Records, Id, DateText, TimeText, Cover } from 'kvell/types';
import type { Session, CoverRequest, Saved } from 'c/kvellCoverSession';
import type { AssignmentSection, Section, SetupTab } from 'c/kvellSetup';
import type { Target } from './screens';

let tokens = 0; // each change's own token (a cover added or removed, an Undo), so only the answer to it says whether it saved
// Coverage's views (D90), in the order of its view switch; each moves its date by its own unit.
const VIEWS: readonly View[] = [
    { key: 'rooms', label: 'Day', unit: 'day' },
    { key: 'week', label: 'Week', unit: 'week' },
    { key: 'month', label: 'Month', unit: 'month' }
];
// A phone (D94): below 600px wide the frame becomes a top bar with a menu (SHOW-68).
const PHONE = '(max-width: 599.98px)';
// D151: 900px and narrower the title row stays over the screen; wider, the top bar holds it (D218, SHOW-740).
const NARROW = '(max-width: 900px)';

/** one of Coverage's views */
export type View = { key: string, label: string, unit: 'day' | 'week' | 'month' };

export type State = { data: Records | undefined, today: DateText | undefined, date: DateText | undefined, request: CoverRequest | null,
  screen: string, view: string, focusRoom: Id | null, target: Target };

/** where focus goes once the frame is next drawn */
export type FocusNext = 'title' | 'date' | 'chapter' | 'tab' | 'menu' | 'search' | 'menu-button' | 'location' | { stretch: { roomId: Id, start?: TimeText, end?: TimeText }, also?: undefined }
  | { also: Id, stretch?: undefined } | null;

/** a location the admin can open */
export type Place = { id: Id, name: string };

/** what the room's pop-up is given */
export type Panel = ReturnType<typeof assignCover>;

/** the day shown, planned */
export type Plan = NonNullable<ReturnType<typeof heldDay>['plan']>;

/** an answer to a change sent with a token */
export type Answer = { token?: string, ok?: boolean, error?: string, said?: string };

/** kvellHeading, by its @api */
export type HeadingCard = HTMLElement & { focusSearch(): void, clearSearch(): void, focusTitle(): void, focusLocationButton(): void };

/** kvellSearch, by its @api */
export type SearchBox = HTMLElement & { focusInput(): void, clear(): void };

/** kvellHome, by its @api */
export type HomeScreen = HTMLElement & { focusAssign(roomId: Id): boolean };

/** kvellDailyView, by its @api */
export type DailyView = HTMLElement & { openNextUnder(roomId: Id): void, focusStretch(stretch: { roomId: Id, start?: TimeText, end?: TimeText }): void };

/**
 * Kvell's screens without any Salesforce code, in one frame (D68): the list of screens on the left
 * of every page (D72), and the screen itself. Wider than 900px every screen but Today opens under the
 * frame's one top bar (kvellHeading as a `bar`: the way back, the title, the dates, the screen's main
 * actions, the location, the search and Undo, D218, SHOW-740), and Today keeps its heading card in its
 * `head` slot (SHOW-630); 900px and narrower the title row sits over the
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
 *         { type: 'addCover', cover: { teacherId, roomId, date, start, end }, token } (the room's pop-up;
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
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
/** Focus is on the page itself: nothing, in Kvell or around it, has it. */
function onThePage(): boolean {
    return !document.activeElement || document.activeElement === document.body;
}

export default class KvellApp extends LightningElement {
    /** A host supplies the department's data and content. The frame still owns navigation,
     * the heading, responsive menu, search, dates and the space around every screen. */
    @api directory?: import('c/kvellNav').Directory;

    // On phones the sheet around the rail owns scrolling, and only while open.
    @api get departmentDrawerScroll() {
        return this.template?.querySelector('.side_open')?.scrollTop;
    }
    private pendingDrawerScroll?: number;

    @api openDepartmentPage(screen: string) {
        if (['rooms', 'teachers'].includes(screen) && this.navItems.some(item => item.key === screen)) {
            this.pendingDrawerScroll = this.phone ? this.directory?.menu?.scroll : undefined;
            this.chooseScreen(new CustomEvent('navigate', { detail: { screen } }));
        }
    }

    @api department?: {
        owner?: boolean,
        queueWeek?: import('c/kvellHome').WeekStrip,
        coverage?: { timelineAvailable?: boolean, date: DateText, today: DateText, start: DateText, view: string, summary?: string },
        sections?: SetupTab<AssignmentSection>[],
        title: string, name: string, key: string, bar?: import('c/kvellBar').Bar, badges?: Record<string, number>, records: Pick<Records, 'words' | 'teachers' | 'rooms'>,
        dates?: import('c/kvellBar').BarDates
    };

    departmentAction(key: string, id?: string) {
        this.menuOpen = false;
        this.dispatchEvent(new CustomEvent('departmentaction', { detail: { key, id } }));
    }

    // target: the navigation fields the screen shown takes (screens.ts), e.g. { roomId, ageGroupId } on Rooms.
    state: State = { data: undefined, today: undefined, date: undefined, request: null, screen: 'home', view: 'rooms', focusRoom: null, target: {} };
    plan: ReturnType<typeof heldDay>['plan'] | undefined;
    dayCovers: (Cover & { roomId: Id | null })[] = []; // the cover records on the day shown, for the grid's stretches (ACT-18)
    closedNote = ''; // a closed day shown on Coverage, in one sentence (D104)
    unworkable = false; // the day shown is held but the rules can't plan it (ACT-2)
    rulesStopped = false; // ...because the rules themselves stopped, for this draw (heldDay's `stopped`)
    nextOpen: DateText | null = null; // ... and the next day the center opens, for its "Next open day" link
    panelCovers: Panel['covers'] = []; // who is covering the pop-up's room that day: [{ id, name, start, end }]
    startKept: { last: { data: unknown, today: unknown, start: DateText } | null } = { last: null }; // SHOW-640: the start day, kept for the records and today it was worked out from
    dayChosen = false; // the admin moved the grid to its day (goTo, openDay); after This week it follows the start day again (today, or the next open day, SHOW-640)
    cover: Session = NEW_SESSION; // the pop-up's conversation (kvellCoverSession): the covers waiting, what was said, the ways on
    /**
     * Where focus goes once the frame is next drawn, or null: 'title' (the screen's title, after any
     * move to a screen), 'tab' (the chosen view's tab, after the arrow keys move it), 'menu' (the
     * menu's title), 'search' (the menu's search), 'menu-button' (Menu, once the menu has closed),
     * { stretch: { roomId, start?, end? } } (back where the room's pop-up was opened, once it closes) or
     * { also: roomId } (after an "Also cover": the next one, or the room once none is left).
     */
    focusNext: FocusNext = null;
    panelRequest: (CoverRequest & { fine: Panel['fine'] }) | null = null; // the request the room's pop-up is given, with its mark as the plan has it now
    awaitingCover = false; // arrived with a stretch chosen: the room's pop-up is to take focus as it opens (SHOW-32)
    minute = 0; // the minute now, moved on only while today shows on Coverage or This week shows, so the now line and the gaps that ended follow the clock
    clockTimer: number | null = null;
    declare onKey: ((event: KeyboardEvent) => void) | undefined;
    declare onPress: (() => void) | undefined;
    declare pressedLocations: boolean | undefined;
    declare phoneQuery: MediaQueryList | undefined;
    declare onPhone: ((event: MediaQueryListEvent) => void) | undefined;
    declare narrowQuery: MediaQueryList | undefined;
    declare onNarrow: ((event: MediaQueryListEvent) => void) | undefined;
    declare stopRulesBack: (() => boolean) | undefined;
    phone = false; // the window is a phone's width (SHOW-68): the menu, and Today's phone view
    wide = false; // wider than 900px (D151): each screen's heading card in its right column, no title row
    menuOpen = false; // the phone's menu sheet is open
    homePopupOpen = false; // SHOW-633: Today said a person's pop-up is open
    query = ''; // what the screen's one search holds (D155): Rooms and Teachers narrow their lists to it
    printing = false; // Coverage's Daily summary is drawn, to print once it has rendered (SETUP-96)
    toPrint = false;
    homePrints = false; // This week's plan is drawn to print (D248)
    afterPrint = () => {
        this.printing = false;
    };
    // D248, PRINT-7: the browser's own Print on Coverage's Day view prints what Print day does, the day on one page:
    // the board only works on a screen. Drawn before the browser lays the page out (LWC renders before it goes on).
    beforePrint = () => {
        if (this.isDayView && this.canPrintDay && !this.printing) this.printing = true;
    };

    @api location: Id | undefined; // the id of the location shown (D119)
    @api locations: Place[] = []; // every location the admin can open: [{ id, name }]; its name and the switch show only with several
    /**
     * passed on to All locations, which reads it
     */
    @api overview: unknown; // each location's counts today, for All locations (SHOW-140): [{ id, name, loading, failed, counts }]
    /**
     * passed on to Setup's file panel, which reads it
     */
    @api fileWork: unknown; // the Kvell file being saved or opened (kvellFilePanel)
    /**
     * passed on to Setup, which reads it
     */
    @api access: unknown; // who can open the one shown, for Setup (SETUP-100)
    /**
     * passed on to People and access, which reads it
     */
    @api people: unknown; // the access page and how the last asking went (kvellPeopleDesk)
    @api person: unknown; // the open teacher's jobs in other departments, for Teachers (kvellPersonDesk, SHOW-851)
    @api move: unknown; // the page of the move to People and access, and how the last asking went (kvellMoveDesk)
    /**
     * passed on to Setup, which reads it
     */
    @api formLink: unknown; // the teacher form's link, for Setup (FORM-29)
    @api arrived = false; // shown by switching: focus starts on the title
    _leaving = false;

    /** On the way to another location: the screens go, sending or keeping what they hold (SHOW-137). */
    @api
    get leaving() {
        return this._leaving;
    }
    set leaving(value: boolean) {
        this._leaving = Boolean(value);
        if (!this._leaving) return;
        this.menuOpen = false;
        this.locationsOpen = false;
        this.cover = quiet(this.cover);
        this.update({ request: null });
    }

    /**
     * passed on to Setup's History, which reads it
     */
    @api history: unknown; // Setup's History entries, from whatever holds the records (R16)
    _undoable: { label?: string, entryId?: string } | null | undefined; // what Undo would take back next: { label, entryId }, or null (R15)
    frameNote = ''; // a change just saved, what Undo did, or whose changes just arrived (HIST-9, HIST-11, D194)
    lineUndo = false; // D194: a change of this tab's was saved on the screen shown, so its line offers Undo
    noteRefused = false; // SHOW-134: the line says a change wasn't saved: the warning's look, never the saved tick
    monthOpen = false; // D194: Coverage's month, opened from its date
    focusMonth = false; // the month just opened: focus on the day shown once it is drawn
    undoToken: string | null = null; // the Undo waiting for its answer
    _notice: { text?: string } | null | undefined;
    @api announced = ''; // the location now shown, for screen readers: its name is on screen already (SHOW-139)
    locationsOpen = false; // the list of locations is open

    connectedCallback() {
        if (this.arrived) this.focusNext = 'title';
        this.clockTimer = setInterval(() => {
            const minute = Math.floor(Date.now() / 60000);
            // While today shows on Coverage (the now line) and while This week shows (a gap that ends is put away, D289).
            if (minute !== this.minute && (this.isHome || (this.isDay && this.state.date === this.state.today))) this.minute = minute;
        }, 15000);
        this.onKey = (event: KeyboardEvent) => {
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
        this.measureViewport();
        window.addEventListener('resize', this.measureViewport);
        this.phoneQuery = window.matchMedia?.(PHONE);
        this.phone = Boolean(this.phoneQuery?.matches);
        this.onPhone = (event: MediaQueryListEvent) => {
            this.phone = event.matches;
            if (!event.matches) this.menuOpen = false;
            this.forgetSearch();
        };
        this.phoneQuery?.addEventListener?.('change', this.onPhone);
        this.narrowQuery = window.matchMedia?.(NARROW);
        this.wide = Boolean(this.narrowQuery) && !this.narrowQuery.matches;
        this.onNarrow = (event: MediaQueryListEvent) => {
            this.wide = !event.matches;
            this.dispatchEvent(new CustomEvent('boardresize'));
            this.forgetSearch();
        };
        this.narrowQuery?.addEventListener?.('change', this.onNarrow);
        window.addEventListener('afterprint', this.afterPrint);
        window.addEventListener('beforeprint', this.beforePrint);
        // ACT-2: the day shown planned again once the rules are back after a stop (heldDay said so meanwhile).
        this.stopRulesBack = onRulesBack(() => this.update({}));
    }

    disconnectedCallback() {
        // Disconnected only once connected, which set the timer and every listener (the casts).
        clearInterval(this.clockTimer as number);
        this.stopRulesBack?.();
        window.removeEventListener('keydown', this.onKey as (event: KeyboardEvent) => void);
        window.removeEventListener('pointerdown', this.onPress as () => void);
        window.removeEventListener('afterprint', this.afterPrint);
        window.removeEventListener('beforeprint', this.beforePrint);
        window.removeEventListener('resize', this.measureViewport);
        this.phoneQuery?.removeEventListener?.('change', this.onPhone as (event: MediaQueryListEvent) => void);
        this.narrowQuery?.removeEventListener?.('change', this.onNarrow as (event: MediaQueryListEvent) => void);
    }

    /**
     * SHOW-67: Ctrl+K (Cmd+K on a Mac) puts focus in the search at the top from anywhere; on a phone
     * it opens the menu with focus in its search.
     */
    searchKey(event: KeyboardEvent) {
        if (event.key?.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (this.phone) {
            this.menuOpen = true;
            this.focusNext = 'search';
            return;
        }
        // The template is this component's shadow root; wide, the heading card is drawn, else the title row's search (the casts).
        if (this.wide) ((this.template as ShadowRoot).querySelector('c-kvell-heading') as HeadingCard | null)?.focusSearch();
        else ((this.template as ShadowRoot).querySelector('c-kvell-search.search') as SearchBox).focusInput();
    }

    // ---------- the top bar and Today's heading card (D218, SHOW-740, SHOW-630) ----------

    get appClass() {
        return `app${this.wide ? ' app_wide' : ''}`;
    }

    /** The title row over the screen, 900px and narrower (and the phone's top bar). */
    get showToolbar() {
        return !this.wide;
    }

    /** What the frame says, in the heading card: an import still saving (SHOW-35), what Undo did, changes that arrived. */
    get headNote() {
        return [this.leaveNote, this.noteRefused ? '' : this.frameNote].filter(Boolean).join(' ');
    }

    /** A refusal the frame says in the heading's line, apart from the rest, in the warning's look (SHOW-134). */
    get headRefusal() {
        return this.noteRefused ? this.frameNote : '';
    }

    /** D155: what is typed in the screen's one search, which Rooms and Teachers narrow their lists to (ROOMS-15, TEACH-3). */
    typed(event: CustomEvent<{ text?: string }>) {
        this.setQuery(event.detail.text ?? '');
    }

    setQuery(text: string) {
        this.query = text;
        if (this.department) this.dispatchEvent(new CustomEvent('departmentquery', { detail: { text: this.query } }));
    }

    /**
     * D155: empties the search and what it narrows, so the box shown and the list always agree: on every screen
     * shown, when the window crosses 900px or 600px (another box takes the search's place), and when the phone's
     * menu opens with its own empty box.
     */
    forgetSearch() {
        this.setQuery('');
        // The template is this component's shadow root (the casts).
        ((this.template as ShadowRoot).querySelector('c-kvell-search.search') as SearchBox | null)?.clear();
        ((this.template as ShadowRoot).querySelector('c-kvell-heading') as HeadingCard | null)?.clearSearch();
    }

    // ---------- the top bar on every screen (D218) ----------

    /**
     * What the screen shown put in the top bar (kvellBar): what its chosen person or room is, its dates
     * and its main actions, with the screen that said it, so another screen's never shows.
     */
    screenBar: (import('c/kvellBar').Bar & { screen: string }) | null = null;

    takeBar(event: CustomEvent<import('c/kvellBar').Bar>) {
        event.stopPropagation();
        const bar = { ...event.detail, screen: this.screen };
        // Said as the screen is drawn (its renderedCallback), when a change to the frame would be lost: taken just after.
        void Promise.resolve().then(() => {
            this.screenBar = bar;
            // The screen's latest bar has no such action: focus asked for it waits no longer.
            if (this.barFocus && (this.barFocus.screen !== bar.screen || !(bar.actions ?? []).some((a) => a.key === this.barFocus?.key))) this.barFocus = null;
        });
    }

    get shownBar() {
        if (this.department) return this.department.bar ?? null;
        return this.screenBar?.screen === this.screen ? this.screenBar : null;
    }

    /** Wider than 900px, the bar heads every screen, This week too (D218, SHOW-740). */
    get showBar() {
        return this.wide;
    }

    /** 900px and narrower, the row under the title row, when the screen has anything for it (Coverage has its own). */
    get showNarrowBar() {
        if (this.wide) return false;
        return this.isDay ? Boolean(this.backLabel) : Boolean(this.backLabel || this.toolbarActions || this.hasBarPicks || ((this.isPeople || this.isMove) && this.barKind));
    }

    get barKind() {
        return this.shownBar?.kind ?? '';
    }

    get frame() {
        return frameBar(this.department?.key ?? this.screen, this.department ? this.department.dates : this.shownBar?.dates);
    }

    get barDates() {
        return this.frame.dates;
    }

    compactViewport = false;
    measureViewport = () => { this.compactViewport = window.innerWidth < 360; };

    get compactWeek() {
        const frame = this.frame;
        if (this.compactViewport && frame.dates) {
            const label = frame.dates.label;
            if (frame.kind === 'week' && label.includes(' · ')) return label.split(' · ')[0];
            if (frame.kind === 'period') return label.replace(/^[A-Za-z]+, /, '').replace(/^([A-Za-z]{3})[a-z]+ (\d{4})$/, '$1 $2');
        }
        return frame.kind === 'week' ? frame.dates.label.replace(/^Week [0-9]+ · /, '').replace(/, [0-9]{4}/g, '').replace(' to ', ' – ') : frame.dates?.label;
    }

    get titleKind() {
        const key = this.department?.key ?? this.screen;
        return pageTitle(key);
    }

    get queueScreen() {
        return this.department ? Boolean(this.department.queueWeek) : this.isLeave || this.isToSend;
    }

    get queueActions() {
        return this.hasBarActions && this.queueScreen;
    }

    get toolbarActions() {
        return !this.queueActions && this.hasBarActions;
    }

    get placementBar() {
        return this.department ? this.department.key === 'rooms' : this.isRooms;
    }

    @api get dayActionSlot() { return this.wide ? 'dayactions-wide' : 'dayactions'; }
    private timeline = false;
    get canShowTimeline() {
        return this.isRoomsView && (this.department ? this.department.coverage?.timelineAvailable : this.compactCoverage);
    }
    @api get timelineShown() { return Boolean(this.canShowTimeline && this.timeline); }
    get boardViewLabel() { return this.timelineShown ? 'Timeline' : this.coverageView.label; }
    chooseTimeline() {
        this.timeline = true;
        if (this.department) this.departmentAction('timeline', 'on');
        this.closeViews();
    }
    closeViews() {
        const list = (this.template as ShadowRoot).querySelector<HTMLDetailsElement>('.kv-view-picker');
        if (list) {
            list.open = false;
            list.querySelector('summary')?.focus();
        }
    }

    get boardKind() { return this.placementBar ? 'placement' : this.isDay ? 'coverage' : undefined; }
    get placementActions() { return this.placementBar && this.hasBarActions; }
    get narrowActions() { return !this.placementBar && this.toolbarActions; }
    get boardDate() { return !this.wide && this.isRoomsView ? this.dateLabel.replace(/, [0-9]{4}$/, '') : this.dateLabel; }
    get boardYear() { return this.dateLabel.slice(this.boardDate.length); }

    leaveViews(event: FocusEvent) {
        const list = event.currentTarget as HTMLDetailsElement;
        if (!list.contains(event.relatedTarget as Node | null)) list.open = false;
    }

    escapeViews(event: KeyboardEvent) {
        if (event.key !== 'Escape') return;
        const list = event.currentTarget as HTMLDetailsElement;
        list.open = false;
        list.querySelector('summary')?.focus();
    }

    get actionBarClass() {
        return this.placementBar ? 'kv-actions bar-actions kv-coverage-tools kv-board-actions' : 'kv-actions bar-actions';
    }

    get barActions() {
        return (this.shownBar?.actions ?? []).map((a) => ({
            ...a,
            name: a.name ?? null,
            hint: a.hint ?? '',
            // Its hint, said after its name (aria-describedby), drawn beside it for screen readers only.
            hintId: a.hint ? `bar-hint-${a.key}` : null,
            className: this.placementBar ? 'kv-link kv-focus' : this.queueScreen || this.frame.kind === 'week' ? 'kv-button kv-button_secondary kv-button_small kv-focus' : a.main ? 'kv-button kv-focus' : 'kv-button kv-button_secondary kv-focus'
        }));
    }

    get hasBarActions() {
        return this.barActions.length > 0;
    }

    /**
     * D260: the screen's pick lists after the title (Rooms' Day and Age group), each the house's select with its label
     * beside it; `id` ties the label to its list, `value` is what it shows (set after each render, as the house's lists do).
     */
    get barPicks() {
        return (this.shownBar?.picks ?? []).map((p) => ({
            ...p,
            id: `bar-pick-${p.key}`,
            day: this.placementBar && p.key === 'day',
            choices: p.choices.map((c) => ({ ...c, label: this.placementBar && p.key === 'ageGroup' && c.label === 'All' ? (p.label.toLowerCase() === word('ageGroup') ? 'All ages' : 'All ' + word('ageGroups', this.words)) : c.label, key: `${p.key}-${c.value}`, selected: c.value === p.value }))
        }));
    }

    get hasBarPicks() {
        return this.barPicks.length > 0;
    }

    /** Wide, the pick lists sit after the title where Coverage's views would. */
    get barPicksInBar() {
        return this.hasBarPicks && !this.isDay && !this.isSetup;
    }

    /** A choice in one of the screen's pick lists (D260): passed to the screen shown (its `barPick`). */
    stepPlacementDay(event: {currentTarget: HTMLElement}) {
        const pick = event.currentTarget.parentElement?.querySelector('select');
        if (!pick || !pick.options.length) return;
        const n = pick.options.length;
        pick.selectedIndex = (pick.selectedIndex + (event.currentTarget.dataset['step'] === 'next' ? 1 : -1) + n) % n;
        pick.dispatchEvent(new Event('change'));
    }

    barPick(event: { currentTarget: HTMLSelectElement & { dataset: { pick: string } } }) {
        if (this.department) return this.departmentAction(event.currentTarget.dataset.pick, event.currentTarget.value);
        const tag = screenOf(this.screen)?.component;
        // The template is this component's shadow root; the screen shown is drawn (the casts).
        const screen = (tag ? (this.template as ShadowRoot).querySelector(tag) : null) as (Element & { barPick?: (key: string, value: string) => void }) | null;
        screen?.barPick?.(event.currentTarget.dataset.pick, event.currentTarget.value);
    }

    /** Each pick list shows its choice: marking an option selected isn't enough once options change, so the value is set. */
    showBarPicks() {
        // The template is this component's shadow root; each list carries the value it shows (data-value) (the cast).
        for (const select of ((this.template as ShadowRoot).querySelectorAll('select[data-pick]') as NodeListOf<HTMLSelectElement>)) {
            const value = select.dataset['value'] ?? '';
            if (select.value !== value) select.value = value;
        }
    }

    /**
     * D222, D223: where Coverage was when a day was opened from its Week or Month view, or a room's week
     * from Coverage: its view, its date, the room (focus goes back to it) and what the way back says.
     * Forgotten when another screen or view is chosen.
     */
    cameFrom: { view: string, date: DateText, roomId?: Id, label: string } | null = null;

    /** Where Coverage is now, as the way back to it says it: "Week of Dec 14", "December 2026" or "Tue, Dec 8". */
    coverageNow(): { view: string, date: DateText } & { label: string } | null {
        const { view, date } = this.state;
        if (!date) return null;
        const unit = this.coverageView.unit;
        const label = unit === 'week' ? `Week of ${monthDay(addDays(date, 1 - weekdayOf(date)))}` : unit === 'month' ? monthYear(date) : shortDate(date, this.state.today);
        return { view, date, label };
    }

    /** The screen the menu marks as current: the one a screen sits within, or Coverage for a room's week opened from it (D223). */
    get withinKey() {
        if (this.cameFrom && this.screen === 'room') return 'day';
        if (this.isPeople && !this.listsPeople) return 'setup';
        return screenOf(this.screen)?.within ?? '';
    }

    /**
     * The way back from a chosen person's or room's screen, named by the screen it goes back to ("Teachers");
     * from a room's week opened on Coverage, Coverage and its day ("Coverage, Tue, Dec 8", D223); from a day
     * opened on Coverage's Week or Month, that week or month ("Week of Dec 14", D222).
     */
    get backLabel() {
        if (this.cameFrom) return this.screen === 'room' ? `${labelOf(screenOf('day') as import('./screens').Screen, this.words)}, ${this.cameFrom.label}` : this.cameFrom.label;
        const within = screenOf(this.withinKey);
        return within ? labelOf(within, this.words) ?? '' : '';
    }

    /** Back to where it was reached from: Coverage as it was (D222, D223), or the screen it sits within with the same person or room chosen. */
    goBack() {
        const from = this.cameFrom;
        if (from) {
            if (this.screen !== 'day') this.show({ screen: 'day' });
            this.cover = quiet(this.cover);
            this.update({ view: from.view, request: null, focusRoom: from.roomId ?? null });
            this.goTo(from.date);
            this.cameFrom = null;
            // SHOW-745: back on Coverage's day, focus on the room the week was opened from (its heading).
            this.focusNext = from.roomId && this.screen === 'day' && from.view === 'rooms' ? { stretch: { roomId: from.roomId } } : 'title';
            return;
        }
        const within = this.withinKey;
        if (within) this.show({ ...this.target, teacherId: this.target.teacherId ?? undefined, screen: within });
    }

    /** Passes a press in the bar to the screen shown (its `barAction`): an action's key, or previous, next and today. */
    askScreen(key: string) {
        if (this.department) return this.departmentAction(key);
        const tag = screenOf(this.screen)?.component;
        // The template is this component's shadow root; the screen shown is drawn (the casts).
        const screen = (tag ? (this.template as ShadowRoot).querySelector(tag) : null) as (Element & { barAction?: (key: string) => void }) | null;
        screen?.barAction?.(key);
    }

    /**
     * @param event an action's button (data-bar)
     */
    barAct(event: { currentTarget: { dataset: { bar: string } } }) {
        this.askScreen(event.currentTarget.dataset.bar);
    }

    /** Focus on one of the screen's actions in the bar, once the bar shows it (kvellBar's focusBar). */
    focusBarAction(event: CustomEvent<{ key: string }>) {
        event.stopPropagation();
        // Once the bar shows it: now, if it is already there, else when the bar is drawn again with what the screen just said.
        this.barFocus = { key: event.detail.key, screen: this.screen };
        void Promise.resolve().then(() => this.focusBarNow());
    }

    /**
     * The action in the bar to focus once it shows, on the screen that asked; forgotten once another screen
     * shows or that screen's bar comes without it, so it never takes focus later.
     */
    barFocus: { key: string, screen: string } | null = null;

    focusBarNow() {
        if (!this.barFocus) return;
        if (this.barFocus.screen !== this.screen) {
            this.barFocus = null;
            return;
        }
        // The template is this component's shadow root; a button found is focusable (the casts).
        const button = (this.template as ShadowRoot).querySelector(`[data-bar="${this.barFocus.key}"]`) as HTMLElement | null;
        if (!button) return;
        this.barFocus = null;
        button.focus();
    }

    barPrevious() {
        this.askScreen('previous');
    }

    barNext() {
        this.askScreen('next');
    }

    /** Today goes away as it is pressed: focus goes to the dates shown, as Coverage's does (SHOW-741). */
    barToday() {
        this.askScreen('today');
        // The template is this component's shadow root; the dates are drawn while Today is (the cast).
        ((this.template as ShadowRoot).querySelector('.date-shown') as HTMLElement | null)?.focus();
    }

    /** Focus on the screen's title: in the heading card when wide, else in the title row. */
    focusTitle() {
        // The template is this component's shadow root; wide, the title is the heading card's (the casts).
        const title = this.wide ? (this.template as ShadowRoot).querySelector('c-kvell-heading') : (this.template as ShadowRoot).querySelector('.title');
        if (this.wide) (title as HeadingCard | null)?.focusTitle();
        else (title as HTMLElement | null)?.focus();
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

    /** Escape closes the menu, focus going back to Menu. */
    menuKey(event: KeyboardEvent) {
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
            return { ...l, current: here ? 'true' : null, className: `kv-location-choice kv-focus${here ? ' kv-selected' : ''}` };
        });
    }

    /** Focus goes on the button as the list opens, which Safari leaves to us, so Escape is heard (SHOW-139). */
    toggleLocations(event: { currentTarget: HTMLElement }) {
        this.locationsOpen = !this.locationsOpen;
        if (this.locationsOpen) event.currentTarget.focus();
    }

    /** A press on the list or its button isn't one elsewhere. */
    noteLocationPress() {
        this.pressedLocations = true;
    }

    locationKey(event: KeyboardEvent) {
        if (event.key !== 'Escape' || !this.locationsOpen) return;
        event.stopPropagation();
        this.closeLocations();
    }

    /** Focus gone elsewhere (a Tab); to nowhere is a press, which is heard itself. */
    leaveLocations(event: FocusEvent & { currentTarget: HTMLElement, relatedTarget: Node | null }) {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) this.locationsOpen = false;
    }

    closeLocations() {
        this.locationsOpen = false;
        this.focusNext = 'location';
    }

    /**
     * Another location chosen: whatever holds the records shows it. Only an import still saving says so and stays (SHOW-35).
     * @param event a location's button (data-id)
     */
    chooseLocation(event: { currentTarget: { dataset: { id: Id } } }) {
        this.goLocation(event.currentTarget.dataset.id);
    }

    /** The heading card's list of locations (D151): the same choice. */
    pickLocation(event: CustomEvent<{ id: Id }>) {
        this.goLocation(event.detail.id);
    }

    goLocation(id: Id) {
        const label = this.locations.find((l) => l.id === id)?.name ?? '';
        if (id === this.location && this.isOverview) {
            this.locationsOpen = false;
            this.show({ screen: 'home' }); // where Kvell opens (SHOW-638)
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
        return `kv-location-choice location-all kv-focus${this.isOverview ? ' kv-selected' : ''}`;
    }

    openOverview() {
        if (this.isOverview || this.mustStay('locations', this.overviewLabel)) {
            this.closeLocations();
            return;
        }
        this.locationsOpen = false;
        this.show({ screen: 'locations' });
    }

    /** One chosen there: shown on Today, where Kvell opens (SHOW-638), as from the list. */
    openLocation(event: CustomEvent<{ id: Id }>) {
        const { id } = event.detail;
        if (id === this.location) this.show({ screen: 'home' });
        else this.dispatchEvent(new CustomEvent('switchlocation', { detail: { id } }));
    }

    /** Setup's Who can open this location asks who can (SETUP-100). */
    passNeedAccess() {
        this.dispatchEvent(new CustomEvent('needaccess'));
    }

    /** SHOW-851: what a teacher's card asks for of their jobs in other departments (kvellPersonDesk's PersonWork), passed on as asked. */
    passPersonWork(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('personwork', { detail: event.detail }));
    }

    /** People and access: its page read, or a change asked for (kvellPeopleDesk's PeopleWork), passed on as asked. */
    passPeopleWork(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('peoplework', { detail: event.detail }));
    }

    /**
     * Whether People and access is offered: only where the door's load says so, which it does only for a center whose access Kvell
     * keeps (docs/engineering/access-door.md). Any other center has no such screen, in the list or by asking for it.
     */
    get opensPeople() {
        const may = this.state.data?.['peopleAndAccess'];
        return may === 'all' || may === 'ask' || may === 'one';
    }

    /** Whether the list of screens has it: not while one person runs everything and opens everything, who reaches it from Setup. */
    get listsPeople() {
        return this.opensPeople && this.state.data?.['peopleAndAccess'] !== 'one';
    }

    get isPeople() {
        return this.screen === PEOPLE;
    }

    /** Whether the move to it is offered: only where the door's load says one is open, and theirs to make (docs/engineering/access-move.md). */
    get opensMove() {
        return this.state.data?.['move'] === true;
    }

    get isMove() {
        return this.screen === MOVE;
    }

    /** The move's page: opened, read, answered or said yes to (kvellMoveDesk's MoveWork), passed on as asked. */
    passMoveWork(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('movework', { detail: event.detail }));
    }

    /** Setup's teacher form link asks for it, or for a new one (FORM-29). */
    passNeedFormLink(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('needformlink', { detail: event.detail }));
    }

    /** A Kvell file to save or open, passed on as asked (FILE-1, FILE-5). */
    passFile(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('kvellfile', { detail: event.detail }));
    }

    /** Setup's Add a location, passed on as asked (SETUP-98). */
    passAddLocation(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('addlocation', { detail: event.detail }));
    }

    /** On Today the search offers each teacher found, first, to record their absence (SHOW-90). */
    get absenceOffer() {
        if (this.department) return '';
        return this.isHome ? `Record ${word('absence', this.words)}` : '';
    }

    /**
     * A teacher or room chosen in the search (SHOW-65): their week, at once (changes save as the
     * admin works, SHOW-134); only an import still saving says so and stays (SHOW-35). On Today, a
     * teacher's Record absence opens Time off's Record absence instead (SHOW-90, SHOW-92).
     */
    openFound(event: CustomEvent<{ kind: 'room' | 'teacher', id: Id, action?: string }>) {
        const { kind, id, action } = event.detail;
        if (!this.permitted(kind === 'teacher' ? 'teachers' : 'rooms') || (action === 'absence' && !this.permitted('leave'))) return;
        if (this.department) return this.departmentAction(kind === 'teacher' ? 'teachers' : 'rooms', id);
        this.menuOpen = false;
        if (action === 'absence') {
            // SHOW-92: Time off's Record absence, dated today (or the next open day), the center's own "Sick" reason handed on (never shown on Today, D25).
            // SHOW-640: dated the start day, so a closed today records it for the next open day.
            this.show({ screen: 'leave', recordAbsence: { date: this.startDate, reason: sickReason(this.data ?? {}), teacherId: id } });
            return;
        }
        // D221 (LEAVE-15): on Time off a teacher chosen narrows its lists to them; it stays on Time off.
        const leave = kind === 'teacher' && this.isLeave ? ((this.template as ShadowRoot).querySelector('c-kvell-leave') as unknown as { showPerson(id: Id): void } | null) : null;
        if (leave) {
            leave.showPerson(id);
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
    /**
     * `refused`: the words say a change wasn't saved (the preview's frame, as Salesforce's alert says
     * it): shown in the warning's look, with no tick beside them (SHOW-134, SHOW-291). Undo stays for the
     * last change that did save, as it does in Salesforce beside its alert.
     */
    set notice(value: { text?: string, refused?: boolean } | null | undefined) {
        this._notice = value;
        if (!value?.text) return;
        this.frameNote = value.text;
        this.noteRefused = Boolean(value.refused);
    }

    /**
     * What Undo would take back next, from whatever holds the records (R15). D194: a new one, not
     * answering an Undo, is a change of this tab's just saved: the saved line says what was done,
     * "Saved", with Undo, until the next change or another screen.
     */
    @api
    get undoable() {
        return this._undoable;
    }
    set undoable(value: { label?: string, entryId?: string } | null | undefined) {
        // A new change is a new entry: two changes can be worded the same (SHOW-291).
        const before = this._undoable && (this._undoable.entryId ?? this._undoable.label);
        this._undoable = value;
        if (!value?.label || this.undoToken || (value.entryId ?? value.label) === before) return;
        this.frameNote = `${value.label}. Saved.`;
        this.noteRefused = false;
        this.lineUndo = true;
    }

    /** D194: Undo shows in the saved line while a change saved on this screen can still be taken back. */
    get undoShown() {
        return this.lineUndo && Boolean(this._undoable);
    }

    /** The saved tick: beside a change saved, never beside a refusal (SHOW-291). */
    get tickShown() {
        return this.undoShown && !this.noteRefused;
    }

    /** The saved line under the title row: a refusal in the warning's look (SHOW-134). */
    get frameNoteClass() {
        return `kv-card kv-surface kv-status leave-status kv-small-strong${this.noteRefused ? ' kv-warning' : ''}`;
    }

    /** Undo can't be used: nothing of this tab's to take back, or one Undo is still waiting. */
    get undoDisabled() {
        return String(!this._undoable || Boolean(this.undoToken));
    }

    /** What Undo would take back, said on hover and to a screen reader. */
    get undoTitle() {
        if (this.undoToken) return 'Undo: undoing…';
        return this._undoable?.label ? `Undo: ${this._undoable.label}` : 'Undo: nothing to undo';
    }

    /**
     * R15, HIST-9: Undo takes back the last of this tab's own changes, one at a time. Its answer is
     * said beside it in the frame: what was undone, or why not.
     */
    undo() {
        if (this.undoToken) return;
        if (!this._undoable) {
            this.frameNote = 'Nothing to undo.';
            this.noteRefused = false;
            return;
        }
        this.undoToken = `undo-${++tokens}`;
        this.frameNote = '';
        this.noteRefused = false;
        // What the grid said about the last cover may be what is being undone: it isn't said on.
        this.cover = quiet(this.cover, { ways: true });
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo', token: this.undoToken } } }));
    }

    /** Ctrl+Z (Cmd+Z on a Mac) is Undo anywhere but in a text field, which keeps its own undo. */
    undoKey(event: KeyboardEvent) {
        if (event.key?.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
        // Where the key was pressed: an element, read only for what it is (the cast).
        const target = (event.composedPath?.()[0] ?? event.target) as HTMLElement | null;
        if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName as string)) return;
        event.preventDefault();
        this.undo();
    }

    leaveNote = ''; // said when a screen is chosen while an import is still saving (SHOW-35)
    leavingTo: string | null = null; // that screen: chosen again, the frame goes there, stopping the import part way
    _saved: Answer | null | undefined;

    /**
     * The answer to the last change sent with a token: { token, ok, error } (the Time off screen's
     * Accept, a cover, Undo). Each cover waited for is answered where it was chosen, in the center's
     * words (kvellCoverSession's answer): on Coverage's Day view, or on This week for its room's pop-up;
     * an answer arriving while another screen is shown is not said (the line clears there anyway).
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value: Answer | null | undefined) {
        this.hear(value);
    }

    /** An answer to a change sent with a token, from the host. */
    hear(value: Answer | null | undefined) {
        this._saved = value;
        // A save handed over by a screen that has gone (SHOW-134): answered here, and a change kept
        // after it sent now, so nothing typed is lost with the screen.
        const heard = frameHeard(value);
        if (heard?.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: heard.change } }));
        if (heard) return;
        if (value && value.token === this.undoToken) {
            this.undoToken = null;
            this.frameNote = value.ok ? value.said || 'Undone.' : value.error || "It couldn't be undone.";
            this.noteRefused = false;
            return;
        }
        const where = this.isHome ? 'home' : this.isRoomsView ? 'grid' : null;
        // An answer reaching a cover is to a change sent with a token, over the records, on the date shown (the casts).
        this.cover = answer(this.cover, value as Saved | null | undefined, { data: this.state.data, date: this.state.date as DateText, where });
    }

    /** What the grid says about the covers chosen, once each one's save is answered: only what the saved line doesn't (D200). */
    get coverStatus() {
        return this.cover.board;
    }

    /** What the room's pop-up, still open, says about the covers chosen: all of it, the saved line being behind it. */
    get popupSaid() {
        return this.cover.status;
    }

    /** D200: on Coverage's Day view the saved line carries the ways on after a cover (To send, the next room under). */
    get lineWays() {
        return this.isRoomsView && Boolean(this.cover.board || this.ways.toSend || this.ways.nextUnder);
    }

    /** After a cover saved: the message waiting, the next room under, "Also cover" (U12, ACT-65). */
    get ways() {
        // Runs on every draw of the Day view, but waysOn reads the records and the date only once a cover's answer
        // was said (it guards on the session's status), and that answer comes over the records on the date shown (the casts).
        return waysOn(this.cover, { data: this.state.data as Records, plan: this.plan, date: this.state.date as DateText });
    }

    /** This week's room short on a phone: the room's pop-up as a full-screen sheet over This week (SHOW-70, SHOW-88). */
    get coverSheet() {
        return this.phone && this.isHome && this.hasPanel;
    }

    /** What This week's room pop-up said, on This week, at every width, but what the saved line says (SHOW-70, D236, D200). */
    get homeCoverStatus() {
        return this.isHome ? this.cover.board : '';
    }

    get showHomeToSend() {
        return this.isHome && this.ways.toSend;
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
        // Offered only on the Day view (the daily view drawn) with a next room under (cover.next) (the casts).
        ((this.template as ShadowRoot).querySelector('c-kvell-daily-view') as DailyView).openNextUnder((this.cover.next as NonNullable<Session['next']>).roomId);
    }

    /** ACT-65 in the room's pop-up, while it is open: the same teacher's other times there, after a save. */
    get popupAlso() {
        return this.hasPanel ? this.ways.also ?? null : null;
    }

    /** One "Also cover" pressed in the room's pop-up. */
    popupAlsoCover(event: CustomEvent<{ start: TimeText, end: TimeText }>) {
        this.sendAlso([{ start: event.detail.start, end: event.detail.end }]);
    }

    /** ACT-65: the same teacher offered for the room's other times under, on the Day view. */
    get showAlso() {
        return this.isRoomsView && Boolean(this.ways.also);
    }

    /**
     * One "Also cover" pressed: saved through the door like any cover, answered on the grid.
     * @param event a time's button (data-start, data-end)
     */
    alsoCover(event: { currentTarget: { dataset: { start: TimeText, end: TimeText } } }) {
        const { start, end } = event.currentTarget.dataset;
        this.sendAlso([{ start, end }]);
    }

    /** "Cover all 3 with ...": each time saved as its own cover, one after another. */
    alsoCoverAll() {
        // Offered only with Also cover shown (showAlso) (the cast).
        this.sendAlso((this.ways.also as NonNullable<ReturnType<typeof waysOn>['also']>).rows.map(({ start, end }) => ({ start, end })));
    }

    sendAlso(times: { start: TimeText, end: TimeText }[]) {
        // Pressed only with Also cover offered (waysOn), over the records held, so the session holds its also (the casts).
        const { session, changes } = chooseAlso(this.cover as Session & { also: NonNullable<Session['also']> }, { data: this.state.data as Records, times, newToken: () => `cover-${++tokens}` });
        this.cover = session;
        // With the room's pop-up open, it keeps focus itself; the board behind it is out of reach.
        if (!this.hasPanel) this.focusNext = { also: (session.also as NonNullable<Session['also']>).roomId };
        for (const change of changes) this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }

    /** A room's name chosen on the grid: its week (U14); a special program's: the Calendar, where it is set up (SHOW-113). */
    openRoom(event: CustomEvent<{ roomId: Id }>) {
        const { roomId } = event.detail;
        if (isProgram(this.state.data, roomId)) {
            this.show({ screen: 'calendar' });
            return;
        }
        // D223: opened from Coverage, it stays in Coverage, its way back to the day it came from.
        const from = this.isDay ? this.coverageNow() : null;
        this.show({ screen: 'room', roomId });
        if (from && this.screen === 'room') this.cameFrom = { ...from, roomId };
    }

    @api
    get data() {
        return this.state.data;
    }
    set data(value: Records | undefined) {
        // The records held now, for a change a screen that has gone leaves to the frame (SHOW-134).
        noteRecords(value);
        this.update({ data: value });
        // No longer offered (their access changed): the start page, never a screen that isn't in the list.
        if (value && ((this.isPeople && !this.opensPeople) || (this.isMove && !this.opensMove))) this.show({ screen: 'home' });
    }

    @api
    get today() {
        return this.department?.coverage?.today ?? this.state.today;
    }
    /**
     * A new today (after midnight) moves the chosen day with it while that day was today, unless the
     * admin chose the day themselves (a day moved to on the grid, or opened from another screen). So
     * Grid opens the new today even when the new today arrives after the grid is already showing
     * (SHOW-16).
     */
    set today(value: DateText | undefined) {
        const { date, today } = this.state;
        this.update({ today: value, date: date === undefined || (date === today && !this.dayChosen) ? value : date });
    }

    get words() {
        if (this.department) return this.department.records.words;
        return this.state.data?.words;
    }

    get rooms() {
        if (this.department) return this.department.records.rooms ?? [];
        return this.state.data?.rooms ?? [];
    }

    /** The rooms and the special programs (D106), for the day's screens: plan.rooms holds both (R27). */
    get places() {
        return this.state.data ? [...placesById(this.state.data).values()] : [];
    }

    /** The age groups, for the board's groups of rooms (D184, ROOMS-1's order). */
    get ageGroups() {
        return this.state.data?.ageGroups ?? [];
    }

    get screen() {
        return this.state.screen;
    }

    /** The navigation fields the screen shown takes (screens.ts): its room, teacher, request, … */
    get target() {
        return this.state.target;
    }

    get focusRoom() {
        return this.state.focusRoom;
    }

    chooseQueueDay(event: CustomEvent<{ date: DateText }>) {
        this.departmentAction('queue-day', event.detail.date);
    }

    get slottedPage() {
        return this.department && !this.isDay && !this.isSetup;
    }

    get isWaiting() {
        if (this.department) return false;
        return !this.state.data || this.leaving;
    }

    get isHome() {
        if (this.department) return false;
        return this.screen === 'home';
    }

    get isDay() {
        return this.department ? Boolean(this.department.coverage) : this.screen === 'day';
    }

    get isCalendar() {
        return this.screen === 'calendar';
    }

    /** Coverage's view now (D90, D184): the day's board, the week or the month. */
    get activeView() {
        return this.department?.coverage?.view ?? this.state.view;
    }

    get coverageView(): View {
        // The view is always one of VIEWS' keys: the default, or one of its tabs (setView) (the cast).
        return VIEWS.find((v) => v.key === this.activeView) as View;
    }

    get isRoomsView() {
        return this.isDay && this.activeView === 'rooms';
    }

    /** The Week or Month view: the calendar's days (D58), moved here from Calendar. */
    get isCalendarView() {
        return this.isDay && this.coverageView.unit !== 'day';
    }

    /** Coverage's Day view (the board, D184): where Print day is offered (SETUP-96). */
    get isDayView() {
        return this.isDay && !this.isCalendarView;
    }

    /** The summary is drawn only while printing from a day view, so a print left unfinished never reaches another screen. */
    get printsDay() {
        return this.printing && this.isDayView;
    }

    get assignmentLines() {
        return this.department?.coverage?.summary?.split('\n').map((text, key) => ({ text, key })) ?? [];
    }

    get canPrintDay() {
        return this.department ? Boolean(this.department.coverage?.summary) : Boolean(this.plan);
    }

    get printDayTitle() {
        if (this.department) return this.canPrintDay ? 'The day on one page.' : 'Refresh staff availability before printing.';
        if (!this.plan) return this.isUnworkable ? this.unworkableNote : 'This day is still loading.';
        return 'The day on one page.';
    }

    /** While Print day's summary is drawn, only it prints (the screen's own content is hidden on paper). */
    get mainClass() {
        return `main${this.printsDay ? ' main_printing' : ''}${this.homePrints ? ' main_plan' : ''}`;
    }

    /** D248, PRINT-5: This week's plan is drawn to print, and heads its own pages, so the frame's line stays off them. */
    homePrinting(event: CustomEvent<{ on: boolean }>) {
        this.homePrints = event.detail.on;
    }

    /**
     * SETUP-96: Print day draws the Daily summary (SETUP-76) for the day shown, hidden on screen, then
     * opens the browser's print once it has rendered; it is taken down after printing.
     */
    printDay() {
        if (!this.canPrintDay) return;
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
        return this.department?.coverage?.date ?? this.state.date;
    }

    /** R5 (D153): the teachers as held, for what is about one date (a cover's panel), which judges that date. */
    get allTeachers() {
        return this.state.data?.teachers ?? [];
    }

    /** The search's teachers: a plain list of names, so judged as of today (R5, D153). */
    get standaloneDayLine() { return this.isRoomsView && !this.compactCoverage; }
    get compactCoverage() {
        return Boolean(this.coverageRoster && this.plan && !this.plan.closed && this.plan.rooms.length && !this.isLoading && !this.isUnworkable);
    }
    get roomClosures() {
        return this.compactCoverage ? closesEarly(this.data, this.date ?? '').filter(d => d.roomIds?.length) : [];
    }
    /** Standalone hosts can request the same board without inventing a department directory. */
    @api rosterCoverage = false;
    @api get coverageRoster() { return (this.directory || this.rosterCoverage) && this.permitted('teachers') ? this.teachers : undefined; }
    get searchTeachers() { return this.permitted('teachers') ? this.teachers : []; }
    get searchRooms() { return this.permitted('rooms') ? this.rooms : []; }

    get teachers() {
        if (this.department) return this.department.records.teachers ?? [];
        // teachersAsOf takes records or none, but the checker picks one of its overloads only for either, not both;
        // with records there is today, which comes with them, and with none today isn't read (the casts).
        return teachersAsOf(this.state.data as Records, this.state.today as DateText)?.teachers ?? [];
    }

    /**
     * Coverage's view switch (SHOW-40): the shared tabs (kv-tabs), the chosen one raised and the only
     * Tab stop, the arrow keys moving between them.
     */
    get viewTabs() {
        const tabs: Record<string, { label: string, selected: string, tabIndex: string }> = {};
        for (const v of VIEWS) {
            const chosen = v.key === this.activeView && !this.timelineShown;
            tabs[v.key] = { label: this.viewName(v), selected: String(chosen), tabIndex: chosen ? '0' : '-1' };
        }
        return tabs;
    }

    /** A view's name: Day, Week or Month (D184: one board for the day, no view by teacher). */
    viewName(v: View): string {
        return v.label;
    }

    /** The view's panel is named by its tab: "Day view". */
    get panelLabel() {
        return `${this.viewName(this.coverageView)} view`;
    }

    /**
     * A view chosen: the same date in that view; anything open on the old view closes.
     * @param event a view's tab (data-view)
     */
    chooseView(event: { currentTarget: { dataset: { view: string } } }) {
        this.closeViews();
        if (this.timeline) {
            this.timeline = false;
            if (this.department) this.departmentAction('timeline', 'off');
            if (this.activeView === event.currentTarget.dataset.view) return;
        }
        this.setView(event.currentTarget.dataset.view);
    }

    setView(view: string) {
        if (this.department) return this.departmentAction('view', view);
        if (view === this.state.view) return;
        this.cameFrom = null;
        this.cover = quiet(this.cover);
        this.update({ view, request: null, focusRoom: null });
    }

    /** Arrow keys, Home and End move between the views, choosing as they go (the ARIA tabs pattern). */
    moveView(event: KeyboardEvent) {
        if (this.canShowTimeline && event.currentTarget instanceof HTMLElement && event.currentTarget.closest('details[open]')) {
            const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
            const at = choices.indexOf(event.target as HTMLButtonElement);
            const next = new Map([['ArrowDown', at + 1], ['ArrowRight', at + 1], ['ArrowUp', at - 1], ['ArrowLeft', at - 1], ['Home', 0], ['End', choices.length - 1]]).get(event.key);
            if (next !== undefined) {
                event.preventDefault();
                choices[(next + choices.length) % choices.length].focus();
            }
            return;
        }
        const at = VIEWS.findIndex((v) => v.key === this.activeView);
        // Looked up by the key's name; a keydown's key is never a name every object has (constructor), so
        // only these four find a move (the cast).
        const to = ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: VIEWS.length - 1 } as Record<string, number | undefined>)[event.key];
        if (to === undefined) return;
        event.preventDefault();
        this.setView(VIEWS[(to + VIEWS.length) % VIEWS.length].key);
        this.focusNext = 'tab';
    }

    // ---------- Setup's sections, as tabs in its top bar (D226, SHOW-760) ----------

    /**
     * Setup's sections as it last told them (its `sections` event): each with its name, its short name, whether
     * it is the one shown, and "Not saved yet" while it holds changes not saved.
     */
    setupSections: SetupTab<Section>[] = [];

    takeSetupSections(event: CustomEvent<{ sections: KvellApp['setupSections'] }>) {
        this.setupSections = event.detail.sections;
    }

    // Every route through the deck uses this same access-filtered order.
    get allowedSections() {
        return (this.department?.sections ?? this.setupSections).filter(s => this.permitted(s.key === 'history' ? 'history' : 'setup'));
    }

    get setupTabs() {
        return this.allowedSections.map((s) => {
            const chosen = Boolean(s.current);
            return {
                key: s.key,
                label: s.short || s.label,
                name: s.unsaved ? `${s.label}, ${s.unsaved}` : s.label,
                unsaved: s.unsaved,
                selected: String(chosen),
                tabIndex: chosen ? '0' : '-1'
            };
        });
    }

    /** The section's panel is named by its tab: "Words". */
    get setupPanelLabel() {
        return this.allowedSections.find((s) => s.current)?.label ?? 'Setup';
    }

    /** A section chosen: Setup opens it, finishing the one open as choosing it always has (SETUP-7). */
    openSetupSection(key: string) {
        if (!this.allowedSections.some(section => section.key === key)) return;
        if (this.department) return this.departmentAction(key);
        // c-kvell-setup is drawn with Setup, and has its own openSection (the casts).
        ((this.template as ShadowRoot).querySelector('c-kvell-setup') as unknown as { openSection(key: string): void } | null)?.openSection(key);
        // Marked at once, so the arrow keys' focus finds the new tab even before Setup tells it again.
        this.setupSections = this.setupSections.map((s) => ({ ...s, current: s.key === key ? 'true' : null }));
    }

    /**
     * @param event a section's tab (data-section)
     */
    chooseSetupTab(event: { currentTarget: { dataset: { section: string } } }) {
        this.openSetupSection(event.currentTarget.dataset.section);
        this.focusNext = 'chapter';
    }

    lastChapter?: string;
    swipeStart?: { x: number, y: number };

    beginSetupSwipe(event: TouchEvent) {
        const point = event.touches[0];
        // Leave text selection, controls, dialogs and horizontally scrolling lists alone.
        const interactive = event.composedPath().some(node => node instanceof HTMLElement &&
            (node.matches('button, input, select, textarea, a, [role="dialog"], [contenteditable]') ||
             (node.clientWidth > 0 && node.scrollWidth > node.clientWidth && node !== event.currentTarget)));
        this.swipeStart = point && event.touches.length === 1 && !interactive ? { x: point.clientX, y: point.clientY } : undefined;
    }

    endSetupSwipe(event: TouchEvent) {
        const start = this.swipeStart;
        this.swipeStart = undefined;
        const point = event.changedTouches[0];
        if (!start || !point || event.touches.length) return;
        const dx = start.x - point.clientX;
        if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(start.y - point.clientY)) this.rotateSetup(Math.sign(dx));
    }

    adjacentSetup(step: number) {
        const list = this.allowedSections;
        const at = list.findIndex(s => s.current);
        return list.length > 1 && at >= 0 ? list[(at + step + list.length) % list.length] : undefined;
    }

    get nextSetupLabel() {
        const next = this.adjacentSetup(1);
        return next ? `Next · ${next.short || next.label}` : '';
    }

    rotateSetup(step: number) {
        const next = this.adjacentSetup(step);
        if (!next) return;
        this.openSetupSection(next.key);
        this.focusNext = 'chapter';
    }

    previousSetup() {
        this.rotateSetup(-1);
    }

    nextSetup() {
        this.rotateSetup(1);
    }

    moveSetupHeading(event: KeyboardEvent) {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            this.rotateSetup(event.key === 'ArrowRight' ? 1 : -1);
        }
    }

    /** Arrow keys, Home and End move between Setup's sections, choosing as they go, as Coverage's views do (moveView). */
    moveSetupTab(event: KeyboardEvent) {
        const list = this.allowedSections;
        const at = list.findIndex((s) => s.current);
        // Looked up by the key's name, as moveView does (the cast).
        const to = ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: list.length - 1 } as Record<string, number | undefined>)[event.key];
        if (to === undefined || !list.length) return;
        event.preventDefault();
        this.openSetupSection(list[(to + list.length) % list.length].key);
        this.focusNext = 'tab';
    }

    get isRooms() {
        return this.screen === 'rooms';
    }

    get staffDirectory() { return (this.department?.key ?? this.screen) === 'teachers' ? 'true' : undefined; }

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
        return this.department ? Boolean(this.department.sections) : this.screen === 'setup';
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
    /** D194: History, and on Coverage's Day view Print day, at the foot of the list of screens. */
    permitted(key: string) {
        if (!this.directory) return true;
        if (['setup', PEOPLE, 'history'].includes(key)) return this.directory.administration.includes(key);
        return this.directory.departments.some(d => d.key === this.directory?.active && d.pages.includes(key));
    }

    get navTools() {
        const tools: { key: string, label: string, icon: string, disabled?: boolean, why?: string }[] = this.permitted('history') ? [{ key: 'history', label: 'History', icon: 'history' }] : [];
        if (this.isDayView) tools.push({ key: 'print', label: 'Print day', icon: 'print', disabled: !this.canPrintDay, why: this.printDayTitle });
        return tools;
    }

    /**
     * @param event a tool at the foot of the list
     */
    useTool(event: CustomEvent<{ key: string }>) {
        if (event.detail.key === 'history' && !this.permitted('history')) return;
        if (event.detail.key === 'print') {
            this.menuOpen = false;
            this.printDay();
            return;
        }
        if (this.department) return this.departmentAction(event.detail.key);
        // As a screen chosen from the list: the phone's menu closes, an import still saving says so first (SHOW-35).
        this.menuOpen = false;
        if (this.mustStay('history', 'History')) return;
        this.show({ screen: 'history' });
    }

    get navItems() {
        const items = this.screenItems;
        return this.directory ? items.filter(item => !item.separator && this.permitted(item.key)) : items;
    }

    get screenItems() {
        if (this.department) {
            const { key, name } = this.department;
            const items = SCREENS.filter(s => s.group && s.key !== PEOPLE).map(s => ({
                key: s.key, label: labelOf(s, this.words), current: key === s.key, separator: false,
                ...(this.department?.badges?.[s.key] ? { badge: String(this.department.badges[s.key]), badgeWords: ', ' + this.department.badges[s.key] + ' waiting' } : {})
            }));
            const at = items.findIndex(i => i.key === 'rooms');
            items.splice(at, 0, { key: 'department', label: name, separator: true, current: false });
            if (this.department.owner) items.push({ key: PEOPLE, label: 'Owner review', current: key === PEOPLE, separator: false });
            return items;
        }
        const words = this.words;
        // With records and today the round-up is the full one, never the empty view (the cast).
        const counts: Partial<Exclude<ReturnType<typeof roundUp>, ReturnType<typeof import('c/kvellRoundUp').emptyView>>> = this.state.data && this.state.today ? (roundUp({ data: this.state.data, today: this.state.today }) as Exclude<ReturnType<typeof roundUp>, ReturnType<typeof import('c/kvellRoundUp').emptyView>>) : {};
        const current = screenOf(this.screen);
        const { drafts = 0, failed = 0 } = counts;
        const startAt = this.state.data && this.state.today ? this.startDate : this.state.today;
        const start: Partial<Exclude<ReturnType<typeof roundUp>, ReturnType<typeof import('c/kvellRoundUp').emptyView>>> = startAt === this.state.today ? counts : (roundUp({ data: this.state.data as Records, today: startAt as DateText }) as Exclude<ReturnType<typeof roundUp>, ReturnType<typeof import('c/kvellRoundUp').emptyView>>);
        const startOn = startAt === this.state.today ? 'today' : `on ${shortDate(startAt as DateText, this.state.today as DateText)}`;
        const badge: (n: number | undefined, said: string) => { badge?: string, badgeWords?: string } = (n, said) => (n ? { badge: String(n), badgeWords: `, ${n} ${said}` } : {});
        // Looked up by each screen's key in SCREENS, none named like something every object has.
        const badges: Record<string, { badge?: string, badgeWords?: string }> = {
            // D155: Today has no count of its own: each thing it lists is counted on the screen where it is dealt with.
            // D105: a count of what needs the admin there, never a description; nothing when nothing does.
            // SHOW-122: special programs short today are counted too, and named ("1 room and 1 special program to cover today").
            // SHOW-640: on a closed day, the day Coverage opens on (the next open day), so the badge matches it.
            day: start.roomsShort ? { badge: String(start.roomsShort), badgeWords: `, ${start.shortSaid} to cover ${startOn}` } : {},
            // SHOW-158: each setup need counted once, beside the screen where it is fixed.
            calendar: badge(counts.calendarCount, 'to fix'),
            rooms: badge(counts.roomsCount, 'to fix'),
            teachers: badge(counts.teachersCount, 'to fix'),
            leave: badge(counts.requestsWaiting, 'new'),
            // Drafts waiting for the admin to check and send (R18, MSG-10), and failed sends (R19, U3): what waits there.
            tosend: drafts + failed ? { badge: String(drafts + failed), badgeWords: [drafts && `, ${drafts} to send`, failed && `, ${failed} failed`].filter(Boolean).join('') } : {}
        };
        const items: { key: string, separator?: boolean, label?: string, badge?: string, badgeWords?: string, current?: boolean }[] = [];
        let group: number | null = null;
        for (const screen of SCREENS.filter((s) => s.group && (s.key !== PEOPLE || this.listsPeople))) {
            // A line between groups, and a group's small label when it has one (D208).
            if (group && group !== screen.group) items.push({ key: `sep${group}`, separator: true, label: GROUP_LABELS[(screen.group as number)]?.(words) });
            // Filtered to those with a group (the cast).
            group = screen.group as number;
            items.push({ key: screen.key, label: labelOf(screen, words), ...badges[screen.key], current: screen === current || screen.key === this.withinKey });
        }
        return items;
    }

    /** The screen's title. */
    get title(): string {
        if (this.department) return this.department.title;
        // The screen shown is always one of SCREENS (show returns on any other). The label is used only for a screen
        // with no title of its own, and those all have one (a room's or a teacher's week has a title instead) (the casts).
        const screen = screenOf(this.screen) as import('./screens').Screen;
        return screen.title ? screen.title({ data: this.state.data, target: this.target, words: this.words }) : (labelOf(screen, this.words) as string);
    }

    /** The date shown: the day, or on Week and Month the week or month holding it (SHOW-41). */
    get dateLabel() {
        // This week says its week in the top bar, as its own dates (SHOW-741); only Coverage's date is the frame's.
        const date = this.date;
        if (!date || !this.isDay) return '';
        const unit = this.coverageView.unit;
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
        const { date } = this.state as State & { date: DateText, today: DateText };
        // SHOW-640: on a closed today, the start day stands for today (the next open day).
        const today = this.startDate;
        const unit = this.coverageView.unit;
        if (unit === 'week') return addDays(date, 1 - weekdayOf(date)) === addDays(today, 1 - weekdayOf(today));
        if (unit === 'month') return date.slice(0, 7) === today.slice(0, 7);
        return date === today;
    }

    /** D248, PRINT-5: the line that heads a printed screen: its name, then its date where it moves through dates. */
    get printTitle() {
        const date = this.isDay ? this.dateLabel : this.barDates?.label;
        return date ? `${this.title} · ${date}` : this.title;
    }

    /** The title row's date: Today's; Coverage says its own between its arrows (D193). */
    get toolbarDate() {
        return this.isDay ? '' : this.dateLabel;
    }

    /** SHOW-295: the week of the cycle beside the date, on Coverage's day and week (the month shows it on each week). */
    get showCycleWeek() {
        // D257: only where schedules repeat, so an empty piece never takes a gap beside the date.
        return this.isDay && this.coverageView.unit !== 'month' && cycleWeeks(this.data?.center) > 1;
    }

    /** D194: another day, week or month shown: the mark after the arrow goes back to today. */
    get awayFromToday() {
        if (this.department?.coverage) return this.date !== this.department.coverage.start;
        return Boolean(this.state.date && this.state.today) && !this.todayInView;
    }

    /** SHOW-640: the day Coverage and This week open on: today, or the next open day when today is closed. */
    get startDate(): DateText {
        if (this.department?.coverage) return this.department.coverage.start;
        const { data, today } = this.state;
        // Worked out once for each records and today, so a new today arriving before its records plans nothing (ACT-15).
        const kept = this.startKept.last;
        if (kept && kept.data === data && kept.today === today) return kept.start;
        // Asked only with today (the cast).
        const start = startDay(data, today as DateText);
        this.startKept.last = { data, today, start };
        return start;
    }

    /** D194, SHOW-640: the Today button's spoken name: back to today, or to the next open day when today is closed. */
    get todayLabel() {
        const today = this.today;
        const start = this.startDate;
        return start === today ? 'Back to today' : `Back to ${shortDate(start, today)}`;
    }

    get monthExpanded() {
        return String(this.monthOpen);
    }

    /** The date, said with what choosing it does. */
    get dateButtonLabel() {
        return `${this.dateLabel}. Choose a day`;
    }

    /** D194: the date chosen opens a month with today marked; chosen again, it closes. */
    toggleMonth() {
        this.monthOpen = !this.monthOpen;
        this.focusMonth = this.monthOpen;
    }

    /** Escape in the month: it closes, focus back on the date. */
    closeMonth() {
        this.monthOpen = false;
        this.focusDate();
    }

    /** A day chosen in the month: Coverage moves to it, in the view shown (SHOW-41). */
    pickDate(event: CustomEvent<{ value: DateText }>) {
        this.monthOpen = false;
        if (this.department) return this.departmentAction('pick', event.detail.value);
        this.goTo(event.detail.value);
        this.focusDate();
    }

    /** Focus leaving the date and its month closes the month. */
    leaveMonth(event: FocusEvent) {
        const to = event.relatedTarget as Node | null;
        // The handler is on the date's own wrapper (the cast).
        if (this.monthOpen && !(to && (event.currentTarget as HTMLElement).contains(to))) this.monthOpen = false;
    }

    focusDate() {
        // The template is this component's shadow root; the date is drawn on Coverage (the casts).
        ((this.template as ShadowRoot).querySelector('[data-action="choose-date"]') as HTMLElement | null)?.focus();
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
        const { date, today } = this.state;
        return date && date === today ? this.centerClock : null;
    }

    /**
     * The center's clock whenever today is known, for This week, which keeps its own chosen day and uses the
     * clock only on today (SHOW-631): the frame's date may still be another day a room's pop-up opened on.
     */
    get centerClock() {
        const { today, data } = this.state;
        return this.minute >= 0 && today ? clockIn(data?.center?.timeZone, Date.now()) : null;
    }

    /** ACT-16: another day or week chosen on This week: what the room's pop-up said there is no longer about it. */
    homeDayChanged() {
        this.cover = quiet(this.cover);
    }

    get isLoading() {
        return Boolean(this.state.data && this.state.date) && !this.plan && !this.isCalendarView && !this.unworkable;
    }

    /** ACT-2: the day shown is held but can't be planned: said so, never "Loading…". */
    get isUnworkable() {
        return this.unworkable && !this.isCalendarView;
    }

    get unworkableNote() {
        return unworkableText(this.state.date === this.state.today ? 'Today' : 'This day', { stopped: this.rulesStopped }, this.words);
    }

    /** SHOW-633: a person's pop-up is open on Today (only while Today is shown). */
    get personPopup() {
        return this.isHome && this.homePopupOpen;
    }

    /** SHOW-633: Today says when a person's pop-up opens or closes; when it closed with their mark gone, Today's title takes focus. */
    homePopup(event: CustomEvent<{ open: boolean, lost: boolean }>) {
        this.homePopupOpen = event.detail.open;
        // Nothing the frame draws changes, so it shuts out (or lets back in) now rather than on a render.
        this.shutOut();
        if (event.detail.lost) this.focusTitle();
    }

    /** While a sheet or a pop-up is open, everything behind it is out of reach of the keyboard and screen readers. */
    shutOut() {
        // The template is this component's shadow root, and the frame's main and side are always drawn (the casts).
        const root = this.template as ShadowRoot;
        // The room's pop-up is a dialog of its own over the screen, on any width (D187).
        (root.querySelector('.main') as HTMLElement).inert = this.menuOpen || this.hasPanel;
        (root.querySelector('.side') as HTMLElement).inert = this.hasPanel || this.personPopup;
        // SHOW-633: a person's pop-up on This week is a dialog over the whole frame too: all but This week out of
        // reach (it shuts out the rest of itself), the top bar as well.
        const home = root.querySelector('c-kvell-home');
        for (const part of root.querySelectorAll('.main > *, .screen > *')) {
            if (!part.contains(home)) (part as HTMLElement).inert = this.personPopup;
        }
    }

    /** The room's pop-up is drawn once its day is planned: never over "Loading…" or a day that can't be (SHOW-24). */
    get hasPanel() {
        return Boolean(this.state.request && this.plan);
    }

    /**
     * The title, in the room's pop-up's place, but only when focus is on the page itself: never taken
     * from anything else. Says whether it moved focus.
     */
    fallBackToTitle(): boolean {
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
     */
    chooseScreen(event: CustomEvent<{ screen: string }>) {
        if (this.directory && !this.navItems.some(item => item.key === event.detail.screen)) return;
        if (this.department && event.detail.screen === PEOPLE && !this.department.owner) return;
        if (this.department) return this.departmentAction(event.detail.screen);
        const { screen } = event.detail;
        this.menuOpen = false;
        // Past the check, screenOf finds it; the nav sends only grouped screens, which all have a label (the casts).
        const label = screenOf(screen) ? (labelOf(screenOf(screen) as import('./screens').Screen, this.words) as string) : screen;
        if (this.mustStay(screen, label)) return;
        this.show(event.detail);
    }

    /** While an import is still saving (in Setup), the first choice of `key` says so and stays (SHOW-35). */
    mustStay(key: string, label: string): boolean {
        const tag = screenOf(this.screen)?.editor;
        // The template is this component's shadow root; a screen's editor may say it is still saving (the cast).
        const editor = (tag && (this.template as ShadowRoot).querySelector(tag)) as (Element & { isStillSaving?: () => boolean }) | null | undefined;
        if (!editor?.isStillSaving?.() || this.leavingTo === key) return false;
        // From the phone's menu (now closed), focus goes back to Menu, under the note.
        if (this.phone) this.focusNext = 'menu-button';
        else if (this.focusNext === 'menu-button') this.focusNext = null;
        this.leavingTo = key;
        this.leaveNote = `The import is still saving. Choosing ${label} again will stop it partway.`;
        return true;
    }

    /** A screen asked for by another screen (with the room, teacher or request it is about). */
    navigate(event: CustomEvent<{ screen: string, [field: string]: unknown }>) {
        this.show(event.detail);
    }

    /**
     * SETUP-109, TEACH-58 (D153): the first day of a new school year being prepared, chosen in Setup,
     * or '' to work from today again. Held for this tab only, never saved: Setup's import and Teachers
     * work from it while it is set, each saying so.
     */
    newYearFrom = '';

    setNewYear(event: CustomEvent<{ from?: DateText | null } | null | undefined>) {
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
     */
    show(asked: { screen: string, recordAbsence?: unknown, teacherId?: Id, [field: string]: unknown }) {
        const route = asked['startSection'] === 'history' ? 'history' : asked.screen;
        const permission = screenOf(route)?.within ?? route;
        if (this.directory && permission !== 'locations' && !this.permitted(permission)) return;
        // D151: History is Setup's last section; anything still asking for it opens it there.
        const detail = asked.screen === 'history' ? { screen: 'setup', startSection: 'history' } : asked;
        const { screen, recordAbsence, teacherId } = detail;
        const shown = screenOf(screen);
        if (!shown || (screen === PEOPLE && !this.opensPeople) || (screen === MOVE && !this.opensMove)) return;
        // Stepped aside for "Open a Kvell file" (FILE-9) only while Setup shows: any other screen asked
        // for brings the first setup back while the location still isn't set up (SETUP-180).
        if (screen !== 'setup') this.setupAside = false;
        this.cameFrom = null;
        this.cover = quiet(this.cover);
        this.leaveNote = '';
        this.frameNote = '';
        this.noteRefused = false;
        this.lineUndo = false;
        this.monthOpen = false;
        this.leavingTo = null;
        // Each screen is given the navigation fields it takes (screens.ts), and only those.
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
        // SHOW-640: back on This week, Coverage follows the start day again (update moves it there).
        if (screen === 'home' && date !== today) this.update({ date: today });
        if (screen === 'day') {
            // With today there is a date: the today setter sets it too (the casts).
            if (!this.holds(date as DateText, date as DateText)) this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
        } else if (screen !== 'room') {
            const { from, to } = neededForToday(today);
            if (!this.holds(from, to)) this.dispatchEvent(new CustomEvent('needdata', { detail: { date: today, from, to } }));
        }
    }

    /**
     * The records held cover every day from `from` to `to` (all of them, when no range is given).
     * Asked only past show's check that records are held (the cast).
     */
    holds(from: DateText, to: DateText): boolean {
        return holdsAll((this.state.data as Records).range, from, to);
    }

    /**
     * Open a day on Coverage's Day view: the room chosen, and the room's pop-up if a stretch was chosen.
     * This week's Coverage count asks for the week, on Coverage's Week view (D237, SHOW-634).
     */
    openDay(event: CustomEvent<{ date: DateText, roomId?: Id, start?: TimeText, end?: TimeText, view?: 'week' }>) {
        const { date, roomId, start, end, view } = event.detail;
        // D222: a day opened from Coverage's Week or Month view has its way back to that week or month.
        const from = this.isDay && this.coverageView.unit !== 'day' ? this.coverageNow() : null;
        // This week's room short: its pop-up opens over This week at every width, not on the grid (SHOW-70, D236).
        if (this.isHome && start) {
            this.cover = quiet(this.cover);
            // SHOW-641: a day chosen on This week other than the start day is a day chosen, so it stays.
            this.dayChosen = date !== this.startDate;
            // A stretch chosen (start) comes with its room and its end (the cast).
            this.update({ date, request: { roomId, start, end } as CoverRequest });
            return;
        }
        this.update({ screen: 'day', view: view ?? 'rooms', focusRoom: roomId ?? null });
        this.cameFrom = from;
        // SHOW-32: arriving to open the room's pop-up (a stretch chosen), focus goes there, not to the title,
        // unless it isn't drawn or doesn't take it (SHOW-24).
        this.focusNext = start ? null : 'title';
        this.goTo(date);
        if (start) {
            // A stretch chosen (start) comes with its room and its end (the cast).
            this.update({ request: { roomId, start, end } as CoverRequest });
            this.awaitingCover = true;
        }
    }

    /** D253 (SHOW-620): the board's corner "Switch hours" pressed: the day line's switch opens its form. */
    openSwitchHours() {
        // The element is the child component's host, which carries its @api members (the cast).
        const line = (this.template as unknown as ShadowRoot).querySelector('c-kvell-day-line') as unknown as { openSwitch?: () => void } | null;
        line?.openSwitch?.();
    }

    /** D253: the switch's form closed, or a switch saved or put back: focus back on the corner's "Switch hours". */
    focusSwitchHours() {
        // The element is the child component's host, which carries its @api members (the cast).
        const corner = (this.template as unknown as ShadowRoot).querySelector('c-kvell-shift-switch[slot="corner"]') as unknown as { focusButton?: () => void } | null;
        corner?.focusButton?.();
    }

    /**
     * A screen needs the records for other dates (the Time off screen may add `to`, the last day that
     * must be held with it): passed on as asked. The day chosen on the grid stays as it was.
     */
    passNeedData(event: CustomEvent<{ date: DateText, to?: DateText }>) {
        const { date, to } = event.detail;
        this.dispatchEvent(new CustomEvent('needdata', { detail: to ? { date, to } : { date } }));
    }

    /** Setup's History needs a day's entries: passed on as asked (R16). */
    passNeedHistory(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('needhistory', { detail: event.detail }));
    }

    /** A change from any screen, passed to whatever holds the records. */
    passSave(event: CustomEvent<{ change: unknown }>) {
        const change = event.detail.change as Record<string, unknown> | null | undefined;
        // MSG-60 (D185): nothing done while the center is being set up drafts a message to a teacher.
        const quiet = change && typeof change === 'object' && this.settingUp;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: quiet ? { ...change, firstSetup: true } : change } }));
    }

    // ---------- the first setup (D190, SETUP-170 to SETUP-180) ----------

    setupAside = false; // "Open a Kvell file" from the box: Setup's History, holding Back up or move (D262), shows instead, until another screen is asked for
    wasSettingUp = false; // the first setup was drawn last time: its end opens Coverage

    /**
     * Until the location is set up, the first setup takes the place of every screen (SETUP-180). Once
     * it has opened, it stays until finished (all four marked), even after the records alone would count
     * as set up (a first schedule placed), so it is never cut off halfway. People and access, where it is offered, has nothing
     * to do with whether a department is set up, so it shows all the same; any other screen asked for brings this back.
     */
    get settingUp() {
        if (this.department) return false;
        if (this.setupAside || this.leaving || this.isPeople || this.isMove) return false;
        return setupUnfinished(this.state.data) || (this.wasSettingUp && !allMarked(this.state.data));
    }

    /** The box's "Open a Kvell file": Setup's History, which holds Back up or move (FILE-9, D262). */
    openKvellFile() {
        this.setupAside = true;
        this.show({ screen: 'setup', startSection: 'history' });
    }

    /** The first setup's "People and access", there only where it is offered (`opensPeople`). */
    openPeople() {
        this.show({ screen: PEOPLE });
    }

    /** The first setup's way to the move, there only while one is open (`opensMove`). */
    openMove() {
        this.show({ screen: MOVE });
    }

    /** Setting up finished, said by the first setup: its Coverage card opens Coverage (SETUP-180); later openings are on Today (SHOW-638). */
    setupFinished() {
        this.show({ screen: 'day' });
        this.focusNext = 'title';
    }

    /**
     * The day is planned only for the grid (other screens plan their own days), and only again when
     * the data, the date or the screen changes; the pop-up's covers only when its request does.
     * When new records leave the pop-up's room inactive or gone, the room's pop-up closes and focus goes
     * to the screen's title, so the frame keeps working (SHOW-26).
     */
    update(changes: Partial<State>) {
        const before = this.state;
        this.state = { ...this.state, ...changes };
        // SHOW-640 (D214): until a day is chosen, Coverage shows the start day: today, or the next open day
        // when today is closed (R34); the arrows still go back to the days before it.
        if (!this.dayChosen && this.state.today && this.state.data) {
            const start = this.startDate;
            if (start !== this.state.date) this.state = { ...this.state, date: start };
        }
        const { data, date, request, screen, view } = this.state;
        // Week and Month plan their own days (kvellCalendar), so only the day views plan here.
        const dayView = view === 'rooms';
        // The day is planned on Coverage's day views, and on This week while the room's pop-up is open over it (SHOW-70).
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
        const closed = Boolean(this.plan) && dayStatus(this.plan as Plan) !== 'open';
        if (closed && (data !== before.data || date !== before.date || this.state.today !== before.today || !this.closedNote)) {
            this.closedNote = closedDayText(data, date as DateText, this.state.today);
            this.nextOpen = nextOpenDay(data as Records, date as DateText);
        } else if (!closed) {
            this.closedNote = '';
            this.nextOpen = null;
        }
        if (!held) this.dayCovers = [];
        // A cover for a special program is shown in the program's column, whose id is its roomId in the plan (R29).
        // Held: planned from its records (the cast).
        else if (data !== before.data || date !== before.date || screen !== before.screen || !before.request) this.dayCovers = ((data as Records).covers ?? []).filter((c) => c.date === date).map((c) => ({ ...c, roomId: coverPlaceId(c) }));
        // What the room's pop-up is given: the teachers to choose from, who covers there already, where the stretch stands.
        // With no request or no plan the room's pop-up reads nothing else; a plan comes only from records on a date, so
        // then both are there (the cast).
        const panel = assignCover({ data, date, plan: held ? this.plan : null, dayCovers: this.dayCovers, request } as Parameters<typeof assignCover>[0]);
        this.panelCovers = panel.covers;
        if (panel.refused) {
            this.state = { ...this.state, request: null };
            this.focusNext = 'title';
        }
        // The mark as the plan has it now, never a copy from when the stretch was chosen (ACT-60, ACT-61).
        const asked = this.state.request;
        this.panelRequest = asked ? { ...asked, fine: panel.fine } : null;
        // The room's pop-up gone (another day, Close, a teacher chosen, SHOW-26): nothing is left to wait for.
        if (!this.state.request) this.awaitingCover = false;
    }

    goTo(date: DateText) {
        this.dayChosen = true;
        this.cover = quiet(this.cover);
        this.update({ date, request: null });
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
    }

    /** D104: "Next open day" chosen on a closed day: Coverage moves to it. */
    openNextOpenDay(event: CustomEvent<{ date: DateText }>) {
        this.goTo(event.detail.date);
    }

    /** Previous and Next move the date by the view's unit: a day, a week or a month (SHOW-41). */
    previousDay() {
        if (this.department) return this.departmentAction('previous');
        // Drawn only on Coverage, with records, so with the date shown (the cast).
        this.goTo(moveBy(this.state.date as DateText, this.coverageView.unit, -1));
    }

    nextDay() {
        if (this.department) return this.departmentAction('next');
        // As Previous (the cast).
        this.goTo(moveBy(this.state.date as DateText, this.coverageView.unit, 1));
    }

    /**
     * Back to today chosen on Coverage: it follows the start day again (today, or the next open day when
     * today is closed, SHOW-640), as it does from This week; focus on the date, as the mark goes.
     */
    backToToday() {
        if (this.department) return this.departmentAction('today');
        // Drawn only on Coverage, with records, so with today (the cast).
        const start = this.startDate;
        if (this.state.date !== start) this.goTo(start);
        this.dayChosen = false;
        this.focusNext = 'date';
    }

    openCover(event: CustomEvent<CoverRequest>) {
        this.cover = quiet(this.cover);
        this.update({ request: { ...event.detail } });
    }

    /** A stretch chosen only for its covers: who is covering there, each with Remove (ACT-18). */
    showCovers(event: CustomEvent<CoverRequest>) {
        this.cover = quiet(this.cover);
        this.update({ request: { ...event.detail, assign: false } });
    }

    teacherName(teacherId: Id): string {
        return this.state.data?.teachers?.find((t) => t.id === teacherId)?.name?.trim() || NO_NAME;
    }

    roomName(roomId: Id): string {
        return this.state.data ? placeName(this.state.data, roomId) : NO_NAME;
    }

    /**
     * A cover removed (after Remove was asked and answered): sent with a token, so it is said
     * removed only once its answer comes back, and the room's coverage changes with the reload.
     * The stretch may change, so focus goes to its room, as after a cover is chosen (ACT-18).
     */
    removeCover(event: CustomEvent<{ coverId: Id }>) {
        const record = this.dayCovers.find((c) => c.id === event.detail.coverId);
        if (!record) return;
        // ACT-77 (D163): a stand-in's cover takes that person out of the teacher's place for the day, on any date.
        const choose = record.standsInFor ? chooseTakeOut : chooseRemove;
        // Remove is in the room's pop-up, drawn over the records with its request; a cover there has its place (the casts).
        const { session, change } = choose(this.cover, { data: this.state.data, record, token: `cover-${++tokens}`, home: this.isHome } as { data: Records, record: Cover & { roomId: Id }, token: string, home: boolean });
        this.cover = session;
        this.focusNext = { stretch: { roomId: (this.state.request as CoverRequest).roomId } };
        this.update({ request: null });
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }

    /** ACT-60: a mark made in the room's pop-up, saved for the day shown, and the pop-up closes. */
    markFine(event: CustomEvent<{ roomId: Id, start: TimeText, end: TimeText, note?: string }>) {
        event.stopPropagation();
        const { roomId, start, end, note } = event.detail;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'override', record: { roomId, date: this.state.date, start, end, note } } } }));
        this.closeCover();
    }

    /** The room's pop-up closed without a choice: focus goes back to the stretch that opened it. */
    closeCover() {
        // Closed only from the room's pop-up, open with its request (the cast).
        const { roomId, start, end } = this.state.request as CoverRequest;
        this.focusNext = { stretch: { roomId, start, end } };
        this.update({ request: null });
    }

    /**
     * Someone placed in the room's pop-up (SHOW-209): one cover for each of the times they give, each
     * with its own token, so each is said saved only once its answer comes back (S1).
     */
    placeCover(event: CustomEvent<{ teacherId: Id, times: { start: TimeText, end: TimeText }[], dayChanges?: object[] }>) {
        // Placed only in the pop-up, open with its request over the records on the date shown (the casts).
        const { roomId } = this.state.request as CoverRequest;
        const data = this.state.data as Records;
        const date = this.state.date as DateText;
        const changes = [];
        let session = this.cover;
        for (const { start, end } of event.detail.times) {
            const sent = chooseTeacher(session, { data, date, request: { roomId, start, end }, teacherId: event.detail.teacherId, token: `cover-${++tokens}`, home: this.isHome });
            session = sent.session;
            // ACT-83: a break or planning time skipped or moved for the cover goes with its first piece, as one change.
            changes.push(!changes.length && event.detail.dayChanges?.length ? { ...sent.change, dayChanges: event.detail.dayChanges } : sent.change);
        }
        // On Coverage the pop-up stays open: it says what was saved and moves on to the room's next short time
        // (D191). Over This week it closes, and This week says it (SHOW-70).
        this.cover = session;
        if (this.isHome) {
            this.focusNext = { stretch: { roomId } };
            this.update({ request: null });
        }
        for (const change of changes) this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }

    /** ACT-61: a mark removed in the pop-up, after Remove the mark was asked and answered. */
    removeFine(event: CustomEvent<{ overrideId: Id }>) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'removeRecord', kind: 'override', id: event.detail.overrideId } } }));
        this.closeCover();
    }

    renderedCallback() {
        this.focusBarNow();
        this.showBarPicks();
        if (this.focusMonth) {
            this.focusMonth = false;
            // The template is this component's shadow root; the month is drawn while open (the cast).
            ((this.template as ShadowRoot).querySelector('c-kvell-month') as (HTMLElement & { focusDay(): void }) | null)?.focusDay();
        }
        // The first setup is all there is until the center is set up (SETUP-180): nothing of the frame is drawn.
        if (this.settingUp) {
            this.wasSettingUp = true;
            return;
        }
        // Finished: the holders answer the last save only after its reload, by which time the first
        // setup has gone, so the frame itself opens Coverage, as the card said, focus on its title (SETUP-180).
        if (this.wasSettingUp && !this.isPeople && !this.isMove) {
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
        if (this.isSetup) {
            const tab = this.template?.querySelector<HTMLElement>('.kv-deck [aria-selected="true"]');
            if (tab && this.lastChapter !== tab.dataset['section']) {
                this.lastChapter = tab.dataset['section'];
                const strip = tab.parentElement;
                if (strip) {
                    const edge = tab.getBoundingClientRect();
                    const box = strip.getBoundingClientRect();
                    strip.scrollLeft += Math.min(0, edge.left - box.left) || Math.max(0, edge.right - box.right);
                }
            }
        } else this.lastChapter = undefined;
        // While a sheet is open, everything behind it is out of reach of the keyboard and screen readers.
        // The template is this component's shadow root, and the frame's main and side are always drawn (the casts).
        // The room's pop-up is a dialog of its own over the screen, on any width (D187).
        this.shutOut();
        // A print the browser never said had ended is taken down on leaving the day views (SETUP-96).
        if (this.printing && !this.isDayView) this.printing = false;
        if (this.toPrint) {
            this.toPrint = false;
            window.print();
        }
        // Arriving with a stretch chosen (SHOW-32): the room's pop-up takes focus as it opens (its Search);
        // when it isn't drawn (the records still loading, a day that can't be worked out, closed by SHOW-26),
        // the title. Anything else asked of focus since wins.
        const popup = (this.template as ShadowRoot).querySelector('c-kvell-room-popup');
        if (this.focusNext || (this.awaitingCover && popup)) this.awaitingCover = false;
        else if (this.awaitingCover) {
            this.awaitingCover = false;
            // Not drawn yet (the records loading): the title, until it is (it then takes focus as it opens).
            this.fallBackToTitle();
        }
        const to = this.focusNext;
        if (!to) return;
        this.focusNext = null;
        // Each is asked for only once it is drawn: the chosen tab after the arrow keys, the menu's title and
        // search once it opened, Menu once it closed; the others may be gone, and are asked for with ?. (the casts).
        if (to === 'title') this.focusTitle();
        else if (to === 'chapter') this.template?.querySelector<HTMLElement>('[data-chapter]')?.focus();
        else if (to === 'date') this.focusDate();
        else if (to === 'tab') ((this.template as ShadowRoot).querySelector('.kv-tab[aria-selected="true"]') as HTMLElement).focus();
        else if (to === 'menu') {
            const root = this.template as ShadowRoot;
            const scroll = this.pendingDrawerScroll;
            this.pendingDrawerScroll = undefined;
            const nav = root.querySelector('c-kvell-nav') as (Element & { focusCurrentPage(): boolean }) | null;
            if (scroll && nav?.focusCurrentPage()) {
                (root.querySelector('.side_open') as HTMLElement).scrollTop = scroll;
            } else {
                (root.querySelector('[data-menu-title]') as HTMLElement).focus();
            }
        }
        else if (to === 'search') ((this.template as ShadowRoot).querySelector('[data-search="menu"]') as SearchBox).focusInput();
        else if (to === 'location') {
            if (this.wide) ((this.template as ShadowRoot).querySelector('c-kvell-heading') as HeadingCard | null)?.focusLocationButton();
            else ((this.template as ShadowRoot).querySelector('[data-action="location"]') as HTMLElement | null)?.focus();
        }
        else if (to === 'menu-button') ((this.template as ShadowRoot).querySelector('.menu-button') as HTMLElement).focus();
        else if (to.stretch) {
            const home = (this.template as ShadowRoot).querySelector('c-kvell-home') as HomeScreen | null;
            // The pop-up over This week closed: back to that room, or the row's title once it isn't short (SHOW-70);
            // the page's title when neither is drawn.
            if (home) {
                if (!home.focusAssign(to.stretch.roomId)) this.focusTitle();
            } else {
                ((this.template as ShadowRoot).querySelector('c-kvell-daily-view') as DailyView | null)?.focusStretch(to.stretch);
            }
        } else if (to.also) {
            // An "Also cover" pressed: on to the next one, or to the room once none is left (SHOW-24).
            const next = (this.template as ShadowRoot).querySelector('.also .kv-button') as HTMLElement | null;
            if (next) next.focus();
            else ((this.template as ShadowRoot).querySelector('c-kvell-daily-view') as DailyView | null)?.focusStretch({ roomId: to.also });
        }
    }
}

/**
 * A date moved by days, weeks or months; a month on keeps the day of the month where it can, else the
 * month's last day ("2027-01-31" a month on is "2027-02-28").
 */
function moveBy(date: DateText, unit: View['unit'], n: number): DateText {
    if (unit === 'day') return addDays(date, n);
    if (unit === 'week') return addDays(date, 7 * n);
    const months = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + n;
    const year = Math.floor(months / 12);
    const month = (months % 12) + 1;
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(Number(date.slice(8)), last)).padStart(2, '0')}`;
}
