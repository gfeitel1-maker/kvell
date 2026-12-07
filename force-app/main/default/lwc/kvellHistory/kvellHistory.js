import { LightningElement, api } from 'lwc';
import { addDays } from 'c/coverageRules';
import { Word } from 'c/kvellWords';

// The history's areas (Kvell_Change__c.Area__c), each named in the center's words for its chip.
const AREAS = [
    ['Covers', (w) => `${Word('cover', w)}s`],
    ['Absences', (w) => `${Word('absence', w)}s`],
    ['Schedules', (w) => `${Word('usualSchedule', w)}s`],
    ['Rooms', (w) => Word('rooms', w)],
    ['Teachers', (w) => Word('teachers', w)],
    ['Setup', () => 'Setup'],
    ['Requests', (w) => Word('requests', w)],
    ['Messages', (w) => Word('messages', w)]
];

/**
 * The History screen (R16, HIST-12, HIST-13): every change made in Kvell on one day, newest first,
 * with who made it and when on the center's clock, narrowed to one area if chosen. Only each
 * change's label is shown, so no absence reason appears here (D25). When the day held more than
 * are shown it says "Older entries not shown".
 *
 * Inputs: `data` (the center, for its words and time zone), `today`, and `history` { day, area,
 * entries, more, me, loading, error } from whatever holds the records.
 * Events: `needhistory` { day, area } (area null for all) whenever the day or the area changes.
 */
export default class KvellHistory extends LightningElement {
    @api data;
    @api history;
    chosenDay = null;
    area = 'all';
    _today;

    @api
    get today() {
        return this._today;
    }
    set today(value) {
        const asked = this.day;
        this._today = value;
        if (this.connected && this.day !== asked) this.ask();
    }

    connectedCallback() {
        this.connected = true;
        this.ask();
    }

    disconnectedCallback() {
        this.connected = false;
    }

    get day() {
        return this.chosenDay ?? this._today;
    }

    get words() {
        return this.data?.words;
    }

    ask() {
        if (!this.day) return;
        this.dispatchEvent(new CustomEvent('needhistory', { detail: { day: this.day, area: this.area === 'all' ? null : this.area } }));
    }

    goTo(day) {
        this.chosenDay = day;
        this.ask();
    }

    /** Today, as on Coverage: back to today; shown chosen while today is shown (U10). */
    goToday() {
        this.goTo(this._today);
    }

    get todayInView() {
        return Boolean(this.day && this.day === this._today);
    }

    /** Going to a date is an action, never "pressed": while today shows it is the current date (U11). */
    get todayCurrent() {
        return this.todayInView ? 'date' : null;
    }

    get todayClass() {
        return `kv-button kv-button_secondary kv-button_small kv-focus${this.todayInView ? ' kv-selected' : ''}`;
    }

    previousDay() {
        this.goTo(addDays(this.day, -1));
    }

    nextDay() {
        this.goTo(addDays(this.day, 1));
    }

    /** There is no history after today, so Next day is offered only before it. */
    get canGoNext() {
        return Boolean(this.day && this.day < this._today);
    }

    chooseArea(event) {
        this.area = event.currentTarget.dataset.key;
        this.ask();
    }

    showAll() {
        this.area = 'all';
        this.ask();
    }

    /** Arrow keys move the choice along the chips (a radio group), Home and End to either end. */
    moveChoice(event) {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        const buttons = [...event.currentTarget.querySelectorAll('button')];
        const at = buttons.indexOf(event.target);
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + step + buttons.length) % buttons.length;
        buttons[index].click();
        buttons[index].focus();
    }

    get chips() {
        return [['all', () => 'All'], ...AREAS].map(([key, label]) => {
            const on = this.area === key;
            return { key, label: label(this.words), checked: String(on), tabIndex: on ? '0' : '-1', className: 'kv-chip kv-focus' };
        });
    }

    /** The answer for the day and area shown; one for another day or area isn't this one's. */
    get current() {
        const h = this.history;
        const area = this.area === 'all' ? null : this.area;
        return h && h.day === this.day && (h.area ?? null) === area ? h : null;
    }

    get isLoading() {
        return !this.current || this.current.loading;
    }

    get error() {
        return this.current?.error ?? '';
    }

    get more() {
        return Boolean(this.current?.more);
    }

    /**
     * Each change as a short bold line, what was done ("Added a cover"), with the rest of its label
     * (whom, where, when) on a quiet line under it; the time and who made it in the left column (U10).
     */
    get rows() {
        const me = this.current?.me;
        const clock = clockFormat(this.data?.center?.timeZone);
        return (this.current?.entries ?? []).map((e) => {
            const label = e.label || 'A change';
            const cut = label.indexOf(', ');
            return {
                id: e.id,
                time: e.at ? clock.format(new Date(e.at)) : '',
                who: e.byId && e.byId === me ? 'You' : e.by || 'Someone',
                head: cut > 0 ? label.slice(0, cut) : label,
                detail: cut > 0 ? label.slice(cut + 2) : '',
                tag: e.undone ? 'Undone' : ''
            };
        });
    }

    get hasRows() {
        return this.rows.length > 0;
    }

    get filtered() {
        return this.area !== 'all';
    }

    get emptyText() {
        if (!this.filtered) return 'No changes on this day.';
        const label = AREAS.find(([key]) => key === this.area)[1](this.words);
        return `No changes to ${label.toLowerCase()} on this day.`;
    }

    /** "Monday, December 7"; the year only when it isn't this year's. Today is shown by Today, chosen (U10). */
    get dayLabel() {
        if (!this.day) return 'History';
        const year = this.day.slice(0, 4) !== this._today?.slice(0, 4) ? { year: 'numeric' } : {};
        return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', ...year }).format(new Date(`${this.day}T00:00:00Z`));
    }

    /** The heading as it is read: "Monday, December 7, 3 changes", with no stray space before the comma (U10). */
    get headingLabel() {
        return this.countLabel ? `${this.dayLabel}, ${this.countLabel}` : this.dayLabel;
    }

    /** "3 changes", once they are in. */
    get countLabel() {
        if (this.isLoading || this.error) return '';
        const n = this.rows.length;
        return `${n}${this.more ? '+' : ''} ${n === 1 ? 'change' : 'changes'}`;
    }
}

/** Times on the center's clock ("9:12 AM"); a time zone the browser doesn't know falls back to the browser's. */
function clockFormat(timeZone) {
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
    } catch {
        return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
    }
}
