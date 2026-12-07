import { LightningElement, api } from 'lwc';
import { planDay, coverOptions, addDays, weekdayOf } from 'c/coverageRules';
import { roundUp } from 'c/kvellRoundUp';
import { word, Word } from 'c/kvellWords';
import { NO_NAME, spoken, coverRemovedText, clockIn, alsoCoverTimes, closedDayText, nextOpenDay, placesById, placeName } from 'c/kvellGrid';
import { weekLabel } from 'c/kvellDates';

let tokens = 0; // each cover's own token (added or removed), so only the answer to it says whether it saved
const alsoCaches = new WeakMap(); // each frame's "Also cover" times, worked out once per records and plan (not a field, so no re-render)

const SCREENS = ['home', 'day', 'calendar', 'rooms', 'teachers', 'leave', 'tosend', 'history', 'setup', 'room', 'teacher'];
// The screens whose editors can hold changes not saved, and the component that knows (SHOW-35).
const EDITORS = { setup: 'c-kvell-setup', rooms: 'c-kvell-rooms', teachers: 'c-kvell-teachers', home: 'c-kvell-first-run' };
// Coverage's views (D90), in the order of its view switch; each moves its date by its own unit.
const VIEWS = [
    { key: 'rooms', unit: 'day' },
    { key: 'teachers', unit: 'day' },
    { key: 'week', label: 'Week', unit: 'week' },
    { key: 'month', label: 'Month', unit: 'month' }
];
// A phone (D94): below 600px wide the frame becomes a top bar with a menu (SHOW-68).
const PHONE = '(max-width: 599.98px)';

/**
 * Kvell's screens without any Salesforce code, in one frame (D68): the list of screens on the left
 * of every page (D72), the screen's title and date above it, and the screen itself. Whatever holds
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
 *         `needhistory` { day, area } from the History screen (R16), answered through `history`.
 * Also: `undoable` ({ label } of what Undo would take back, or null), `notice` ({ text }: changes
 * made elsewhere that just arrived, D93) and `history` ({ day, area, entries, more, me, loading,
 * error }), each said or shown by the frame.
 * Every screen may send `save`, `navigate` { screen, roomId?, ageGroupId?, teacherId?, requestId?, recordAbsence?, messageId? } and
 * `openday`; the Time off screen, a room's week and a teacher's week also `needdata` { date, to? },
 * passed on as they are: asking for other dates never changes the day chosen on the grid.
 */
export default class KvellApp extends LightningElement {
    state = { data: undefined, today: undefined, date: undefined, request: null, screen: 'home', view: 'rooms', focusRoom: null, roomId: null, ageGroupId: null, teacherId: null, requestId: null, recordAbsence: null, messageId: null };
    plan;
    options = [];
    dayCovers = []; // the cover records on the day shown, for the grid's stretches (ACT-18)
    closedNote = ''; // a closed day shown on Coverage, in one sentence (D104)
    nextOpen = null; // ... and the next day the center opens, for its "Next open day" link
    panelCovers = []; // who is covering Assign cover's room in its stretch: [{ id, name, start, end }]
    focusTitle = false; // focus the new screen's title once drawn (after any move to a screen)
    returnFocus = null; // { roomId, start?, end? }: where focus goes back to once Assign cover closes
    dayChosen = false; // the admin moved the grid to its day (goTo, openDay); after Today or the home it follows today again
    pendingCovers = new Map(); // covers sent (added or removed) and not yet answered, by token: { removing?, teacher, room, date, start, end }
    coverStatus = ''; // what the grid says about the covers chosen, once each one's save is answered
    coverNext = null; // after a cover saved: { roomId, message } (the room covered; whether a message to the teacher waits in To send), for the ways on (U12)
    staffing = null; // Assign cover's stretch: { have, need }, for its summary line
    also = null; // after a cover saved: { teacherId, teacher, roomId, date, sent }, to offer the same teacher for the room's other times under (ACT-65)
    focusAlso = false; // after an "Also cover" was pressed: focus the next one, or the room once none is left
    minute = 0; // the minute now, moved on only while today shows on Coverage, so the now line follows the clock
    focusTab = false; // focus the chosen view's tab once drawn (after the arrow keys move it)
    clockTimer = null;
    phone = false; // the window is a phone's width (SHOW-68): the menu, and Today's phone view
    menuOpen = false; // the phone's menu sheet is open
    focusMenu = null; // what takes focus once the menu is drawn: 'title' or 'search'
    focusMenuButton = false; // focus goes back to Menu once the menu has closed

    @api history; // the History screen's entries, from whatever holds the records (R16)
    @api undoable; // what Undo would take back next: { label }, or null (R15)
    frameNote = ''; // what Undo did, or whose changes just arrived (HIST-9, HIST-11)
    undoToken = null; // the Undo waiting for its answer
    _notice;

    connectedCallback() {
        this.clockTimer = setInterval(() => {
            const minute = Math.floor(Date.now() / 60000);
            if (minute !== this.minute && this.isDay && this.state.date === this.state.today) this.minute = minute;
        }, 15000);
        this.onKey = (event) => {
            this.undoKey(event);
            this.searchKey(event);
        };
        window.addEventListener('keydown', this.onKey);
        this.phoneQuery = window.matchMedia?.(PHONE);
        this.phone = Boolean(this.phoneQuery?.matches);
        this.onPhone = (event) => {
            this.phone = event.matches;
            if (!event.matches) this.menuOpen = false;
        };
        this.phoneQuery?.addEventListener?.('change', this.onPhone);
    }

    disconnectedCallback() {
        clearInterval(this.clockTimer);
        window.removeEventListener('keydown', this.onKey);
        this.phoneQuery?.removeEventListener?.('change', this.onPhone);
    }

    /**
     * SHOW-67: Ctrl+K (Cmd+K on a Mac) puts focus in the search at the top from anywhere; on a phone
     * it opens the menu with focus in its search.
     */
    searchKey(event) {
        if (event.key?.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (this.phone) {
            this.menuOpen = true;
            this.focusMenu = 'search';
            return;
        }
        this.template.querySelector('c-kvell-search.search').focusInput();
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
        this.focusMenu = 'title';
    }

    closeMenu() {
        this.menuOpen = false;
        this.focusMenuButton = true;
    }

    /** Escape closes the menu, focus going back to Menu. */
    menuKey(event) {
        if (event.key !== 'Escape' || !this.menuOpen) return;
        event.stopPropagation();
        this.closeMenu();
    }

    /**
     * A teacher or room chosen in the search (SHOW-65): their week. With changes here not saved it
     * says so and stays, as choosing a screen does (SHOW-35).
     */
    openFound(event) {
        const { kind, id } = event.detail;
        this.menuOpen = false;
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
        return this.undoable?.label ? `Undo: ${this.undoable.label}` : 'Undo: nothing to undo since you opened Kvell';
    }

    /**
     * R15, HIST-9: Undo takes back the last of this tab's own changes, one at a time. Its answer is
     * said beside it in the frame: what was undone, or why not.
     */
    undo() {
        if (this.undoToken) return;
        if (!this.undoable) {
            this.frameNote = 'Nothing to undo since you opened Kvell.';
            return;
        }
        this.undoToken = `undo-${++tokens}`;
        this.frameNote = '';
        // What the grid said about the last cover may be what is being undone: it isn't said on.
        this.coverStatus = '';
        this.coverNext = null;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo', token: this.undoToken } } }));
    }

    /** Ctrl+Z (Cmd+Z on a Mac) is Undo anywhere but in a text field, which keeps its own undo. */
    undoKey(event) {
        if (event.key?.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
        const target = event.composedPath?.()[0] ?? event.target;
        if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName)) return;
        event.preventDefault();
        this.undo();
    }

    firstRun = false; // the first setup shows on Today: the center had no rooms or no teachers (SETUP-60)
    firstRunFinished = false; // Open Today was pressed: the first setup doesn't come back in this tab

    leaveNote = ''; // said when a screen is chosen in the list while Setup, Rooms or Teachers has changes not saved
    leavingTo = null; // that screen: chosen again, the frame goes there without the changes (SHOW-35)
    _saved;

    /**
     * The answer to the last change sent with a token: { token, ok, error } (the Time off screen's
     * Accept, a cover). Each cover waited for is answered on the grid, in the center's words: that it
     * saved, or why it didn't, added to what the grid already says, so two covers chosen quickly are
     * both answered. A cover for a day other than the one shown names its day; an answer arriving
     * while another screen is shown is not said (the line clears there anyway).
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (value && value.token === this.undoToken) {
            this.undoToken = null;
            this.frameNote = value.ok ? value.said || 'Undone.' : value.error || "It couldn't be undone.";
            return;
        }
        const pending = value && this.pendingCovers.get(value.token);
        if (!pending) return;
        this.pendingCovers.delete(value.token);
        const here = pending.home ? this.isHome : this.screen === 'day' && this.state.view === 'rooms';
        if (!here) return;
        const words = this.words;
        const on = pending.date === this.state.date ? '' : ` on ${longDate(pending.date)}`;
        let said;
        if (pending.removing) {
            said = coverRemovedText({ ...pending, on }, value, words);
        } else if (value.ok) {
            said = `${pending.teacher} is now ${word('covering', words)} ${pending.room}${on}, ${spoken(pending.start, pending.end)}.`;
            // The records held now are those after the save: a draft to that teacher for that day waits in To send.
            const waiting = (this.state.data?.messages ?? []).some((m) => m.teacherId === pending.teacherId && m.date === pending.date && (m.status === 'draft' || m.status === 'failed'));
            if (waiting) said += ` A ${word('message', words)} to ${pending.teacher} is waiting in To send.`;
            this.coverNext = { roomId: pending.roomId, message: waiting };
            if (!pending.home) {
                const same = this.also?.teacherId === pending.teacherId && this.also?.roomId === pending.roomId && this.also?.date === pending.date;
                this.also = { teacherId: pending.teacherId, teacher: pending.teacher, roomId: pending.roomId, date: pending.date, sent: same ? this.also.sent : [] };
            }
        } else {
            const why = (typeof value.error === 'string' ? value.error.trim().replace(/[.!]+$/, '') : '') || 'it could not be saved';
            said = `${Word('cover', words)} for ${pending.teacher} in ${pending.room}${on} wasn't saved: ${why}.`;
        }
        if (pending.removing || !value.ok) this.coverNext = null;
        if (pending.removing) this.also = null;
        // An "Also cover" that didn't save is offered again.
        else if (!value.ok && this.also) this.also = { ...this.also, sent: this.also.sent.filter((t) => t.start !== pending.start || t.end !== pending.end) };
        this.coverStatus = this.coverStatus ? `${this.coverStatus} ${said}` : said;
    }

    /** After a cover saved: the link to To send while a message to its teacher waits there (U12). */
    get showToSend() {
        return Boolean(this.coverStatus && this.coverNext?.message);
    }

    /** What Today's Assign cover (a phone's sheet) said, on Today (SHOW-70). */
    get homeCoverStatus() {
        return this.isHome ? this.coverStatus : '';
    }

    get showHomeToSend() {
        return this.isHome && this.showToSend;
    }

    /** Today's Assign cover on a phone: a full-screen sheet over Today (SHOW-70). */
    get coverSheet() {
        return this.isHome && this.hasPanel;
    }

    get sheetLabel() {
        return `Assign ${word('cover', this.words)}, ${this.roomName(this.state.request.roomId)}`;
    }

    /** The way to the messages waiting: checking them is "check" everywhere (U19). */
    get toSendLabel() {
        return 'Check in To send';
    }

    /** After a cover saved: the link that opens the next room under, while one is (U12). */
    get showNextUnder() {
        return Boolean(this.coverStatus && this.coverNext && this.plan?.rooms?.some((r) => r.under.length > 0));
    }

    /** SHOW-132: names what opens next, a room or a special program, in the center's words. */
    get nextUnderLabel() {
        const next = this.nextUnderPlace();
        return `Next ${word(next?.kind === 'program' ? 'program' : 'room', this.words)} ${word('under', this.words)}`;
    }

    /**
     * The place under that "Next … under" opens: the first under after the one just covered, in the
     * grid's order (the rooms by their order and name, then the special programs as planned), else the first.
     */
    nextUnderPlace() {
        const places = placesById(this.state.data);
        const byName = new Intl.Collator('en', { numeric: true }).compare;
        const name = (r) => places.get(r.roomId)?.name?.trim() || NO_NAME;
        const isProgram = (r) => r.kind === 'program';
        const order = (this.plan?.rooms ?? [])
            .map((r, i) => ({ r, i }))
            .sort((a, b) => Number(isProgram(a.r)) - Number(isProgram(b.r))
                || (isProgram(a.r) ? a.i - b.i : (places.get(a.r.roomId)?.displayOrder ?? 0) - (places.get(b.r.roomId)?.displayOrder ?? 0) || byName(name(a.r), name(b.r))))
            .map(({ r }) => r);
        const after = order.findIndex((r) => r.roomId === this.coverNext?.roomId);
        const under = (r) => r.under.length > 0;
        return order.slice(after + 1).find(under) ?? order.find(under) ?? null;
    }

    openToSend() {
        this.show({ screen: 'tosend' });
    }

    /** The next stretch under after the room just covered opens in place, as if chosen on the grid. */
    openNextUnder() {
        this.template.querySelector('c-kvell-daily-view').openNextUnder(this.coverNext.roomId);
    }

    /**
     * ACT-65: after a cover saved on Coverage, the same room's other times under that day for which
     * the facts show the same teacher free (alsoCoverTimes), each offered as "Also cover Toddlers
     * 1:00 PM to 1:30 PM with Cara Float", leaving out those already sent. Worked out again from the
     * records held, so a time covered meanwhile drops out.
     */
    get alsoRows() {
        const { also, plan } = this;
        const data = this.state.data;
        if (!also || !plan || also.date !== this.state.date) return [];
        const cached = alsoCaches.get(this);
        if (cached && cached.also === also && cached.plan === plan && cached.data === data) return cached.rows;
        const room = this.roomName(also.roomId);
        const rows = alsoCoverTimes(data, plan, also.roomId, also.teacherId)
            .filter((t) => !also.sent.some((x) => x.start < t.end && x.end > t.start))
            .map((t) => ({ key: `${t.start}-${t.end}`, start: t.start, end: t.end, label: `Also cover ${room} ${spoken(t.start, t.end)} with ${also.teacher}` }));
        alsoCaches.set(this, { also, plan, data, rows });
        return rows;
    }

    get showAlso() {
        return this.isRoomsView && Boolean(this.coverStatus) && this.alsoRows.length > 0;
    }

    get alsoAllShown() {
        return this.alsoRows.length > 1;
    }

    get alsoAllLabel() {
        return `Cover all ${this.alsoRows.length} with ${this.also.teacher}`;
    }

    get alsoGroupLabel() {
        return `Also cover ${this.roomName(this.also.roomId)} with ${this.also.teacher}`;
    }

    /** One "Also cover" pressed: saved through the door like any cover, answered on the grid. */
    alsoCover(event) {
        const { start, end } = event.currentTarget.dataset;
        this.sendAlso([{ start, end }]);
    }

    /** "Cover all 3 with ...": each time saved as its own cover, one after another. */
    alsoCoverAll() {
        this.sendAlso(this.alsoRows.map(({ start, end }) => ({ start, end })));
    }

    sendAlso(times) {
        const { teacherId, roomId, date } = this.also;
        this.also = { ...this.also, sent: [...this.also.sent, ...times] };
        this.focusAlso = true;
        for (const { start, end } of times) this.sendCover({ teacherId, roomId, date, start, end });
    }

    /** A room's name chosen on the grid: its week (U14); a special program's: the Calendar, where it is set up (SHOW-113). */
    openRoom(event) {
        const { roomId } = event.detail;
        if ((this.state.data?.programs ?? []).some((p) => p.id === roomId)) this.show({ screen: 'calendar' });
        else this.show({ screen: 'room', roomId });
    }

    @api
    get data() {
        return this.state.data;
    }
    set data(value) {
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

    get roomId() {
        return this.state.roomId;
    }

    get ageGroupId() {
        return this.state.ageGroupId;
    }

    get teacherId() {
        return this.state.teacherId;
    }

    get requestId() {
        return this.state.requestId;
    }

    /** Today's "Record an absence" asked Time off for Record absence: { date, reason } (SHOW-92), else null. */
    get recordAbsence() {
        return this.state.recordAbsence;
    }

    /** Today's failed message asked To send to open it (MSG-14, U3), else null. */
    get messageId() {
        return this.state.messageId;
    }

    get focusRoom() {
        return this.state.focusRoom;
    }

    get isWaiting() {
        return !this.state.data;
    }

    get isHome() {
        return this.screen === 'home';
    }

    /** Today shows the first setup while it is open, the round-up otherwise (SETUP-60). */
    get isFirstRun() {
        return this.isHome && this.firstRun;
    }

    get isRoundUp() {
        return this.isHome && !this.firstRun;
    }

    /** Open Today in the first setup: the round-up from now on, with focus on its title. */
    finishFirstRun() {
        this.firstRun = false;
        this.firstRunFinished = true;
        this.focusTitle = true;
    }

    get isDay() {
        return this.screen === 'day';
    }

    get isCalendar() {
        return this.screen === 'calendar';
    }

    /** Coverage's view now (D90): the day by room, the day by teacher, the week or the month. */
    get coverageView() {
        return VIEWS.find((v) => v.key === this.state.view);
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

    get calendarKind() {
        return this.state.view;
    }

    get date() {
        return this.state.date;
    }

    get teachers() {
        return this.state.data?.teachers ?? [];
    }

    /**
     * Coverage's view switch (SHOW-40): the shared tabs (kv-tabs), the chosen one raised and the only
     * Tab stop, the arrow keys moving between them.
     */
    get viewTabs() {
        const tabs = {};
        for (const v of VIEWS) {
            const chosen = v.key === this.state.view;
            tabs[v.key] = { label: this.viewName(v), selected: String(chosen), tabIndex: chosen ? '0' : '-1' };
        }
        return tabs;
    }

    /** A view's name: Rooms and Teachers in the center's words. */
    viewName(v) {
        return v.unit === 'day' ? Word(v.key, this.words) : v.label;
    }

    /** The view's panel is named by its tab: "Rooms view". */
    get panelLabel() {
        return `${this.viewName(this.coverageView)} view`;
    }

    /** A view chosen: the same date in that view; anything open on the old view closes. */
    chooseView(event) {
        this.setView(event.currentTarget.dataset.view);
    }

    setView(view) {
        if (view === this.state.view) return;
        this.coverStatus = '';
        this.update({ view, request: null, focusRoom: null });
    }

    /** Arrow keys, Home and End move between the views, choosing as they go (the ARIA tabs pattern). */
    moveView(event) {
        const at = VIEWS.findIndex((v) => v.key === this.state.view);
        const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: VIEWS.length - 1 }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        this.setView(VIEWS[(to + VIEWS.length) % VIEWS.length].key);
        this.focusTab = true;
    }

    /** A teacher's name on the Teachers view: their week. */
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

    get isHistory() {
        return this.screen === 'history';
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
        const counts = this.state.data && this.state.today ? roundUp({ data: this.state.data, today: this.state.today }) : {};
        const at = (key) => this.screen === key || (key === 'rooms' && this.screen === 'room') || (key === 'teachers' && this.screen === 'teacher');
        const messages = this.state.data?.messages ?? [];
        const drafts = messages.filter((m) => m.status === 'draft').length;
        const failed = messages.filter((m) => m.status === 'failed').length;
        const badge = (n, said) => (n ? { badge: String(n), badgeWords: `, ${n} ${said}` } : {});
        // To send counts what waits there (U3): the drafts to check and the messages that failed to send.
        const toSend = drafts + failed ? { badge: String(drafts + failed), badgeWords: [drafts && `, ${drafts} to check`, failed && `, ${failed} failed`].filter(Boolean).join('') } : {};
        return [
            // Today's count holds rooms and setup needs, so it is said as what Today asks: "3 to check" (U19).
            { key: 'home', label: 'Today', ...badge(counts.needs, 'to check') },
            // D105: a count of what needs the admin there, never a description; nothing when nothing does.
            // SHOW-122: special programs short today are counted too, and named ("1 room and 1 special program to cover today").
            { key: 'day', label: 'Coverage', ...(counts.roomsShort ? { badge: String(counts.roomsShort), badgeWords: `, ${counts.shortSaid} to cover today` } : {}) },
            { key: 'calendar', label: 'Calendar' },
            { key: 'sep1', separator: true },
            { key: 'rooms', label: Word('rooms', words), ...badge(counts.roomsCount, 'to fix') },
            { key: 'teachers', label: Word('teachers', words), ...badge(counts.teachersCount, 'to fix') },
            { key: 'leave', label: 'Time off', ...badge(counts.requestsWaiting, 'new') },
            // Drafts waiting for the admin to check and send (R18, MSG-10), and failed sends (R19, U3).
            { key: 'tosend', label: 'To send', ...toSend },
            // Every change, who made it and when (R16).
            { key: 'history', label: 'History' },
            { key: 'sep2', separator: true },
            { key: 'setup', label: 'Setup' }
        ].map((i) => ({ ...i, current: at(i.key) }));
    }

    get title() {
        const words = this.words;
        const data = this.state.data;
        switch (this.screen) {
            case 'day':
                return 'Coverage';
            case 'calendar':
                return 'Calendar';
            case 'rooms':
                return Word('rooms', words);
            case 'teachers':
                return Word('teachers', words);
            case 'leave':
                return 'Time off';
            case 'tosend':
                return 'To send';
            case 'history':
                return 'History';
            case 'setup':
                return 'Setup';
            case 'room':
                return data?.rooms?.find((r) => r.id === this.roomId)?.name?.trim() || Word('room', words);
            case 'teacher':
                return data?.teachers?.find((t) => t.id === this.teacherId)?.name?.trim() || Word('teacher', words);
            default:
                return this.firstRun ? 'Set up Kvell' : 'Today';
        }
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
        if (unit === 'month') return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
        return longDate(date, true);
    }

    /**
     * The day, week or month shown holds today: Today is shown chosen (shaded with a full outline,
     * D73), never faded. It is an action that goes to a date, not an on/off switch, so it is never
     * "pressed": a screen reader hears it as the current date instead (U11, SHOW-34).
     */
    get todayInView() {
        const { date, today } = this.state;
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
        return Boolean(this.state.data && this.state.date) && !this.plan && !this.isCalendarView;
    }

    get hasPanel() {
        return Boolean(this.state.request);
    }

    get request() {
        return this.state.request;
    }

    /**
     * A screen chosen in the list of screens: focus moves to the new screen's title, so it never
     * stays in the list looking like a second chosen screen, and the keyboard goes on into the screen.
     * While Setup, Rooms or Teachers has changes not saved, the frame says so and stays; that screen
     * chosen again goes there without them, as "Open their week" does (SHOW-35, TEACH-4).
     */
    chooseScreen(event) {
        const { screen } = event.detail;
        this.menuOpen = false;
        if (this.mustStay(screen, this.navItems.find((i) => i.key === screen)?.label ?? screen)) return;
        this.show(event.detail);
    }

    /** While Setup, Rooms or Teachers has changes not saved, the first choice of `key` says so and stays (SHOW-35). */
    mustStay(key, label) {
        const editor = EDITORS[this.screen] && this.template.querySelector(EDITORS[this.screen]);
        if (!editor?.hasUnsavedChanges() || this.leavingTo === key) return false;
        // From the phone's menu (now closed), focus goes back to Menu, under the note.
        this.focusMenuButton = this.phone;
        this.leavingTo = key;
        this.leaveNote = `Some changes here aren't saved. Save them first, or choose ${label} again to leave without them.`;
        return true;
    }

    /** A screen asked for by another screen (with the room, teacher or request it is about). */
    navigate(event) {
        this.show(event.detail);
    }

    /**
     * Show a screen, with focus on its title: from inside the old screen the button pressed goes with
     * it, and from the list of screens focus moves on into the screen. The home is always about today. Whatever the screen shows must be held: the
     * day chosen for the grid, today's records for the rest (a room's week asks for its own).
     * Today's "Record an absence" sends `recordAbsence`: Time off opens Record absence with focus on
     * its teacher field instead of the title (SHOW-92); a teacher's week sends `teacherId`, and focus
     * goes to the date (LEAVE-23).
     */
    show({ screen, roomId, ageGroupId, teacherId, requestId, recordAbsence, messageId }) {
        if (!SCREENS.includes(screen)) return;
        this.coverStatus = '';
        this.leaveNote = '';
        this.frameNote = '';
        this.leavingTo = null;
        this.update({ screen, request: null, focusRoom: null, roomId: roomId ?? null, ageGroupId: ageGroupId ?? null, teacherId: teacherId ?? null, requestId: requestId ?? null, recordAbsence: recordAbsence ?? null, messageId: messageId ?? null });
        // Time off puts focus in Record absence itself when it is asked to record one, from Today
        // (SHOW-92, the teacher field) or from a teacher's week (LEAVE-23, the date); the title mustn't take it back.
        this.focusTitle = !recordAbsence && !(screen === 'leave' && teacherId);
        if (screen === 'home') this.dayChosen = false;
        this.dispatchEvent(new CustomEvent('shown', { detail: { screen } }));
        const { data, today, date } = this.state;
        if (!data || !today) return;
        if (screen === 'home' && date !== today) this.update({ date: today });
        if (screen === 'day') {
            if (!this.holds(date, date)) this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
        } else if (screen !== 'room') {
            const monday = addDays(today, 1 - weekdayOf(today));
            const monthStart = `${today.slice(0, 7)}-01`;
            const from = monthStart < monday ? monthStart : monday;
            const to = addDays(today, 31);
            if (!this.holds(from, to)) this.dispatchEvent(new CustomEvent('needdata', { detail: { date: today, from, to } }));
        }
    }

    /** The records held cover every day from `from` to `to` (all of them, when no range is given). */
    holds(from, to) {
        const range = this.state.data.range;
        return !range || (from >= range.from && to <= range.to);
    }

    /** Open a day on Coverage's Rooms view: the room chosen, and Assign cover if a stretch was chosen. */
    openDay(event) {
        const { date, roomId, start, end } = event.detail;
        // A phone's Today: Assign cover opens over Today as a sheet, not on the grid (SHOW-70).
        if (this.phone && this.isHome && start && date === this.state.today) {
            this.coverStatus = '';
            this.update({ date, request: { roomId, start, end } });
            return;
        }
        this.update({ screen: 'day', view: 'rooms', focusRoom: roomId ?? null });
        this.focusTitle = true;
        this.goTo(date);
        if (start) this.update({ request: { roomId, start, end } });
    }

    /**
     * A screen needs the records for other dates (the Time off screen may add `to`, the last day that
     * must be held with it): passed on as asked. The day chosen on the grid stays as it was.
     */
    passNeedData(event) {
        const { date, to } = event.detail;
        this.dispatchEvent(new CustomEvent('needdata', { detail: to ? { date, to } : { date } }));
    }

    /** The History screen needs a day's entries: passed on as asked (R16). */
    passNeedHistory(event) {
        this.dispatchEvent(new CustomEvent('needhistory', { detail: event.detail }));
    }

    /** A change from any screen, passed to whatever holds the records. */
    passSave(event) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    /**
     * The day is planned only for the grid (other screens plan their own days), and only again when
     * the data, the date or the screen changes; Assign cover's options only when its request does.
     * When new records leave Assign cover's room inactive or gone, Assign cover closes and focus goes
     * to the screen's title, so the frame keeps working (SHOW-26).
     */
    update(changes) {
        const before = this.state;
        this.state = { ...this.state, ...changes };
        const { data, date, request, screen, view } = this.state;
        // Week and Month plan their own days (kvellCalendar), so only the day views plan here.
        const dayView = view === 'rooms' || view === 'teachers';
        // A center with no rooms or no teachers opens on the first setup instead of an empty day; it
        // stays open (as rooms and teachers arrive) until Open Today is pressed (SETUP-60).
        if (data && data !== before.data && !this.firstRunFinished && (!(data.rooms ?? []).length || !(data.teachers ?? []).length)) this.firstRun = true;
        // The day is planned on Coverage's day views, and on Today while a phone's Assign cover is open (SHOW-70).
        const planned = (screen === 'day' && dayView) || (screen === 'home' && Boolean(request));
        const held = data && date && planned && (!data.range || (date >= data.range.from && date <= data.range.to));
        if (!held) this.plan = undefined;
        else if (!this.plan || data !== before.data || date !== before.date || screen !== before.screen) this.plan = planDay(data, date);
        // D104: a closed day says why, and offers the next day the center opens.
        if (this.plan?.closed && (data !== before.data || date !== before.date || this.state.today !== before.today || !this.closedNote)) {
            this.closedNote = closedDayText(data, date, this.state.today);
            this.nextOpen = nextOpenDay(data, date);
        } else if (!this.plan?.closed) {
            this.closedNote = '';
            this.nextOpen = null;
        }
        if (!held) this.dayCovers = [];
        // A cover for a special program is shown in the program's column, whose id is its roomId in the plan (R29).
        else if (data !== before.data || date !== before.date || screen !== before.screen || !before.request) this.dayCovers = (data.covers ?? []).filter((c) => c.date === date).map((c) => (c.programId ? { ...c, roomId: c.programId } : c));
        this.options = [];
        this.panelCovers = [];
        this.staffing = null;
        if (!held || !request) return;
        // Where Assign cover's stretch stands, for its summary line ("1 of 2 now.").
        const at = this.plan.rooms.find((r) => r.roomId === request.roomId)?.staffing?.find((s) => s.start <= request.start && s.end > request.start);
        if (at && Number.isInteger(at.need)) this.staffing = { have: at.have, need: at.need };
        this.panelCovers = this.dayCovers
            .filter((c) => c.roomId === request.roomId && typeof c.start === 'string' && typeof c.end === 'string' && c.start < request.end && c.end > request.start)
            .map((c) => ({ id: c.id, name: this.teacherName(c.teacherId), start: c.start, end: c.end }))
            .sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
        if (request.assign === false) return;
        try {
            this.options = coverOptions(data, date, request.roomId, request.start, request.end);
        } catch (e) {
            if (!String(e?.message).startsWith('Refused:')) throw e;
            this.state = { ...this.state, request: null };
            this.focusTitle = true;
        }
    }

    goTo(date) {
        this.dayChosen = true;
        this.coverStatus = '';
        this.update({ date, request: null });
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
    }

    /** D104: "Next open day" chosen on a closed day: Coverage moves to it. */
    openNextOpenDay(event) {
        this.goTo(event.detail.date);
    }

    /** Previous and Next move the date by the view's unit: a day, a week or a month (SHOW-41). */
    previousDay() {
        this.goTo(moveBy(this.state.date, this.coverageView.unit, -1));
    }

    nextDay() {
        this.goTo(moveBy(this.state.date, this.coverageView.unit, 1));
    }

    /** Today chosen on Coverage: it follows today again, as it does from the home. */
    backToToday() {
        if (this.state.date !== this.state.today) this.goTo(this.state.today);
        this.dayChosen = false;
    }

    openCover(event) {
        this.coverStatus = '';
        this.update({ request: { ...event.detail } });
    }

    /** A stretch chosen only for its covers: who is covering there, each with Remove (ACT-18). */
    showCovers(event) {
        this.coverStatus = '';
        this.update({ request: { ...event.detail, assign: false } });
    }

    teacherName(teacherId) {
        return this.state.data?.teachers?.find((t) => t.id === teacherId)?.name?.trim() || NO_NAME;
    }

    roomName(roomId) {
        return this.state.data ? placeName(this.state.data, roomId) : NO_NAME;
    }

    /**
     * A cover removed (after Remove was asked and answered): sent with a token, so the grid says it
     * was removed only once its answer comes back, and the room's coverage changes with the reload.
     * The stretch may change, so focus goes to its room, as after a cover is chosen (ACT-18).
     */
    removeCover(event) {
        const cover = this.dayCovers.find((c) => c.id === event.detail.coverId);
        if (!cover) return;
        const token = `cover-${++tokens}`;
        this.pendingCovers.set(token, { removing: true, home: this.isHome, teacher: this.teacherName(cover.teacherId), room: this.roomName(cover.roomId), date: cover.date, start: cover.start, end: cover.end });
        this.coverStatus = '';
        this.returnFocus = { roomId: this.state.request.roomId };
        this.update({ request: null });
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'removeRecord', kind: 'cover', id: cover.id, token } } }));
    }

    /** Assign cover closed without a choice: focus goes back to the stretch that opened it. */
    /** ACT-60, ACT-61 on a phone: the sheet's Assign cover isn't in the grid, so its mark is saved here, for the sheet's day. */
    markFine(event) {
        event.stopPropagation();
        const { roomId, start, end, note } = event.detail;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'override', record: { roomId, date: this.state.date, start, end, note } } } }));
        this.closeCover();
    }

    removeFine(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'removeRecord', kind: 'override', id: event.detail.overrideId } } }));
        this.closeCover();
    }

    closeCover() {
        const { roomId, start, end } = this.state.request;
        this.returnFocus = { roomId, start, end };
        this.update({ request: null });
    }

    /**
     * A teacher chosen: the stretch will change once the cover saves, so focus goes to its room. The
     * cover goes with a token, so the grid says it saved only once its answer comes back (S1).
     */
    chooseCover(event) {
        const { roomId, start, end } = this.state.request;
        this.coverStatus = '';
        this.returnFocus = { roomId };
        this.update({ request: null });
        this.sendCover({ teacherId: event.detail.teacherId, roomId, date: this.state.date, start, end });
    }

    /** One cover sent through the door with its own token, so only the answer to it says whether it saved. */
    sendCover(cover) {
        const { roomId, start, end } = cover;
        const token = `cover-${++tokens}`;
        this.pendingCovers.set(token, {
            home: this.isHome,
            teacher: this.teacherName(cover.teacherId),
            teacherId: cover.teacherId,
            roomId,
            room: this.roomName(roomId),
            date: cover.date,
            start,
            end
        });
        // ACT-67: a cover for a special program names it (programId), never as a room.
        const program = (this.state.data?.programs ?? []).some((p) => p.id === roomId);
        const { roomId: placeId, ...rest } = cover;
        const sent = program ? { ...rest, programId: placeId } : cover;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'addCover', cover: sent, token } } }));
    }

    renderedCallback() {
        // While a sheet is open, everything behind it is out of reach of the keyboard and screen readers.
        this.template.querySelector('.main').inert = this.menuOpen || this.coverSheet;
        this.template.querySelector('.side').inert = this.coverSheet;
        if (this.focusTab) {
            this.focusTab = false;
            this.template.querySelector('.kv-tab[aria-selected="true"]').focus();
        }
        if (this.focusTitle) {
            this.focusTitle = false;
            this.template.querySelector('.title').focus();
        }
        if (this.returnFocus) {
            const at = this.returnFocus;
            this.returnFocus = null;
            const home = this.template.querySelector('c-kvell-home');
            if (home) {
                // Today's sheet closed: back to that room's Assign cover, or the title once the room is covered.
                if (!home.focusAssign(at.roomId)) this.template.querySelector('.title').focus();
            } else {
                this.template.querySelector('c-kvell-daily-view')?.focusStretch(at);
            }
        }
        if (this.focusAlso) {
            // An "Also cover" pressed: on to the next one, or to the room once none is left (SHOW-24).
            this.focusAlso = false;
            const next = this.template.querySelector('.also .kv-button');
            if (next) next.focus();
            else this.template.querySelector('c-kvell-daily-view')?.focusStretch({ roomId: this.also.roomId });
        }
        if (this.focusMenu) {
            const what = this.focusMenu;
            this.focusMenu = null;
            if (what === 'search') this.template.querySelector('[data-search="menu"]').focusInput();
            else this.template.querySelector('[data-menu-title]').focus();
        }
        if (this.focusMenuButton) {
            this.focusMenuButton = false;
            this.template.querySelector('.menu-button').focus();
        }
    }
}

/**
 * A date moved by days, weeks or months; a month on keeps the day of the month where it can, else the
 * month's last day ("2027-01-31" a month on is "2027-02-28").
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

/** "2026-12-08" as "Tuesday, December 8", with ", 2026" when `withYear`. */
function longDate(date, withYear = false) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) })
        .format(new Date(`${date}T00:00:00Z`));
}
