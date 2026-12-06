import { LightningElement, api } from 'lwc';
import { planDay, coverOptions, addDays } from 'c/coverageRules';
import { roundUp } from 'c/kvellRoundUp';
import { Word } from 'c/kvellWords';

const SCREENS = ['home', 'day', 'calendar', 'rooms', 'teachers', 'leave', 'setup', 'room', 'teacher'];

/**
 * Kvell's screens without any Salesforce code, in one frame (D68): the list of screens on the left
 * of every page (D72), the screen's title and date above it, and the screen itself. Whatever holds
 * the records sits outside it and answers its events, so the same frame runs in Salesforce
 * (kvellSalesforceApp) and in the local preview.
 *
 * Inputs: `data` (the rules input, docs/data.md, with the center's `words`, and optionally the
 * `range` { from, to } of dates it holds records for) and `today`. A date outside the range shows
 * "Loading" instead of a plan made without its absences and covers.
 * Events: `needdata` { date } when another date is chosen, so the holder can load it;
 *         `save` { change } when the admin makes a change:
 *         { type: 'addCover', cover: { teacherId, roomId, date, start, end } },
 *         { type: 'saveRecord', kind, record } (a record in the rules' shape; no id creates it; a
 *           room's ageGroupIds and a special day's roomIds set its links),
 *         { type: 'removeRecord', kind, id },
 *         { type: 'saveRecords', changes, token? } (several saveRecord or removeRecord changes
 *           saved in order, each only after the one before it has saved, with one reload; the
 *           leave screen's Accept, and a teacher's usual schedule changed in one action). A change with a
 *           token is answered through `saved` { token, ok, error } once it and its reload are done.
 * Every screen may send `save`, `navigate` { screen, roomId?, teacherId? } and `openday`; the
 * leave screen and one teacher's week also `needdata` { date, to? }, to check days outside the records held (`to`: the
 * last day that must be held with `date`).
 */
export default class KvellApp extends LightningElement {
    state = { data: undefined, today: undefined, date: undefined, request: null, screen: 'home', focusRoom: null, roomId: null, teacherId: null };
    plan;
    options = [];
    /** The answer to the last change sent with a token: { token, ok, error } (the leave screen's Accept). */
    @api saved;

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
    set today(value) {
        this.update({ today: value, date: this.state.date ?? value });
    }

    get words() {
        return this.state.data?.words;
    }

    get rooms() {
        return this.state.data?.rooms ?? [];
    }

    get screen() {
        return this.state.screen;
    }

    get roomId() {
        return this.state.roomId;
    }

    get teacherId() {
        return this.state.teacherId;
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

    get isDay() {
        return this.screen === 'day';
    }

    get isCalendar() {
        return this.screen === 'calendar';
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

    get isSetup() {
        return this.screen === 'setup';
    }

    get isRoom() {
        return this.screen === 'room';
    }

    get isTeacher() {
        return this.screen === 'teacher';
    }

    /** The list of screens, with what's waiting beside them (from the home's round-up). */
    get navItems() {
        const words = this.words;
        const counts = this.state.data && this.state.today ? roundUp({ data: this.state.data, today: this.state.today }) : {};
        const at = (key) => this.screen === key || (key === 'rooms' && this.screen === 'room') || (key === 'teachers' && this.screen === 'teacher');
        const badge = (n) => (n ? String(n) : '');
        return [
            { key: 'home', label: 'Today', badge: badge(counts.needs) },
            { key: 'day', label: 'Grid', hint: 'day by room' },
            { key: 'calendar', label: 'Calendar', hint: 'week, month' },
            { key: 'sep1', separator: true },
            { key: 'rooms', label: Word('rooms', words) },
            { key: 'teachers', label: Word('teachers', words) },
            { key: 'leave', label: 'Leave requests', badge: badge(counts.requestsWaiting) },
            { key: 'sep2', separator: true },
            { key: 'setup', label: 'Setup', badge: badge(counts.setupCount) }
        ].map((i) => ({ ...i, current: at(i.key) }));
    }

    get title() {
        const words = this.words;
        const data = this.state.data;
        switch (this.screen) {
            case 'day':
                return 'Grid';
            case 'calendar':
                return 'Calendar';
            case 'rooms':
                return Word('rooms', words);
            case 'teachers':
                return Word('teachers', words);
            case 'leave':
                return 'Leave requests';
            case 'setup':
                return 'Setup';
            case 'room':
                return data?.rooms?.find((r) => r.id === this.roomId)?.name?.trim() || Word('room', words);
            case 'teacher':
                return data?.teachers?.find((t) => t.id === this.teacherId)?.name?.trim() || Word('teacher', words);
            default:
                return 'Today';
        }
    }

    get dateLabel() {
        const date = this.isHome ? this.state.today : this.state.date;
        if (!date || !(this.isHome || this.isDay)) return '';
        return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
            .format(new Date(`${date}T00:00:00Z`));
    }

    get isToday() {
        return this.state.date === this.state.today;
    }

    get isLoading() {
        return Boolean(this.state.data && this.state.date) && !this.plan;
    }

    get hasPanel() {
        return Boolean(this.state.request);
    }

    get request() {
        return this.state.request;
    }

    /** A screen from the list, or from another screen (with the room or teacher it is about). */
    navigate(event) {
        const { screen, roomId, teacherId } = event.detail;
        if (!SCREENS.includes(screen)) return;
        this.update({ screen, request: null, focusRoom: null, roomId: roomId ?? null, teacherId: teacherId ?? null });
        // The home is always about today: coming back to it returns to today and its records.
        if (screen === 'home' && this.state.date !== this.state.today) this.goTo(this.state.today);
    }

    /** Open a day on the grid: the room chosen, and Assign cover if a stretch was chosen. */
    openDay(event) {
        const { date, roomId, start, end } = event.detail;
        this.update({ screen: 'day', focusRoom: roomId ?? null });
        this.goTo(date);
        if (start) this.update({ request: { roomId, start, end } });
    }

    /**
     * A screen needs the records for a date: that date becomes the one chosen, as when a day is
     * chosen on the grid, so going back to the home reloads today's. The leave screen may add `to`,
     * the last day that must be held with it.
     */
    passNeedData(event) {
        const { date, to } = event.detail;
        if (!to) {
            this.goTo(date);
            return;
        }
        this.update({ date, request: null });
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date, to } }));
    }

    /** A change from any screen, passed to whatever holds the records. */
    passSave(event) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    /**
     * The day is planned only for the grid (other screens plan their own days), and only again when
     * the data, the date or the screen changes; Assign cover's options only when its request does.
     */
    update(changes) {
        const before = this.state;
        this.state = { ...this.state, ...changes };
        const { data, date, request, screen } = this.state;
        const held = data && date && screen === 'day' && (!data.range || (date >= data.range.from && date <= data.range.to));
        if (!held) this.plan = undefined;
        else if (!this.plan || data !== before.data || date !== before.date || screen !== before.screen) this.plan = planDay(data, date);
        this.options = held && request ? coverOptions(data, date, request.roomId, request.start, request.end) : [];
    }

    goTo(date) {
        this.update({ date, request: null });
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
    }

    previousDay() {
        this.goTo(addDays(this.state.date, -1));
    }

    nextDay() {
        this.goTo(addDays(this.state.date, 1));
    }

    backToToday() {
        this.goTo(this.state.today);
    }

    openCover(event) {
        this.update({ request: { ...event.detail } });
    }

    closeCover() {
        this.update({ request: null });
    }

    chooseCover(event) {
        const { roomId, start, end } = this.state.request;
        const cover = { teacherId: event.detail.teacherId, roomId, date: this.state.date, start, end };
        this.update({ request: null });
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'addCover', cover } } }));
    }
}
