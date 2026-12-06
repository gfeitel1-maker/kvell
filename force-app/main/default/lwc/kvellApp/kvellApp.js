import { LightningElement, api } from 'lwc';
import { planDay, coverOptions, addDays } from 'c/coverageRules';

/**
 * Kvell's screens without any Salesforce code: the round-up home it opens on (D64), the chosen
 * date, the toolbar, the daily view and the Assign cover panel. Whatever holds the records sits outside it and answers its events, so
 * the same shell runs in Salesforce (kvellSalesforceApp) and in the local preview.
 *
 * Inputs: `data` (the rules input, docs/data.md, with the center's `words`, and optionally the
 * `range` { from, to } of dates it holds records for) and `today`. A date outside the range shows
 * "Loading" instead of a plan made without its absences and covers.
 * Events: `needdata` { date } when another date is chosen, so the holder can load it;
 *         `save` { change } when the admin makes a change. Changes so far:
 *         { type: 'addCover', cover: { teacherId, roomId, date, start, end } }.
 */
export default class KvellApp extends LightningElement {
    state = { data: undefined, today: undefined, date: undefined, request: null, view: 'home', focusRoom: null };
    plan;
    options = [];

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

    get dateLabel() {
        const date = this.state.date;
        if (!date) return '';
        return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
            .format(new Date(`${date}T00:00:00Z`));
    }

    get isWaiting() {
        return !this.state.data;
    }

    get isHome() {
        return this.state.view === 'home';
    }

    get homePressed() {
        return String(this.isHome);
    }

    get dayPressed() {
        return String(!this.isHome);
    }

    get focusRoom() {
        return this.state.focusRoom;
    }

    /** The home is always about today: coming back to it returns to today and its records. */
    showHome() {
        this.update({ view: 'home', request: null, focusRoom: null });
        if (this.state.date !== this.state.today) this.goTo(this.state.today);
    }

    showDay() {
        this.update({ view: 'day', focusRoom: null });
    }

    /** From the home: open a day, the room chosen there, and Assign cover if a stretch was chosen. */
    openDay(event) {
        const { date, roomId, start, end } = event.detail;
        this.update({ view: 'day', focusRoom: roomId ?? null });
        this.goTo(date);
        if (start) this.update({ request: { roomId, start, end } });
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

    /**
     * The day is planned only for the day view (the home plans its own days), and only again when
     * the data, the date or the view changes; Assign cover's options only when its request does.
     */
    update(changes) {
        const before = this.state;
        this.state = { ...this.state, ...changes };
        const { data, date, request, view } = this.state;
        const held = data && date && view === 'day' && (!data.range || (date >= data.range.from && date <= data.range.to));
        if (!held) this.plan = undefined;
        else if (!this.plan || data !== before.data || date !== before.date || view !== before.view) this.plan = planDay(data, date);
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
