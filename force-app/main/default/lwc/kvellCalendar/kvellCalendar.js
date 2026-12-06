import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';
import { addDays } from 'c/coverageRules';

const MOVES = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/**
 * Calendar (D58): a week and a month, each day in the shared marks by its problems and in words (how
 * many are out, how many rooms are under or "All covered", special days named), so no legend is
 * needed (D55). Previous / This / Next move the week and the month. Choosing a day opens it on the grid.
 *
 * Inputs: `data`, `today`. Events: `openday` { date }; `needdata` { date, to } with the first and
 * last date shown when the records held don't cover them all (the frame passes it on), once each.
 */
export default class KvellCalendar extends LightningElement {
    view = emptyView();
    input = { data: undefined, today: undefined, calendar: true, weeks: 0, months: 0 };
    asked = '';
    focusDate = null; // the month's one Tab stop (roving), once the admin has moved it
    focusAfter = false;

    @api
    get data() {
        return this.input.data;
    }
    set data(value) {
        this.change({ data: value });
    }

    @api
    get today() {
        return this.input.today;
    }
    set today(value) {
        this.change({ today: value });
    }

    change(changes) {
        this.input = { ...this.input, ...changes };
        this.view = roundUp(this.input);
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    renderedCallback() {
        if (this.focusAfter) {
            this.focusAfter = false;
            this.template.querySelector(`.month button[tabindex="0"]`)?.focus();
        }
        const shown = this.view.shown;
        const range = this.input.data?.range;
        if (!shown || !range || (shown.from >= range.from && shown.to <= range.to)) return;
        const key = `${shown.from}|${shown.to}`;
        if (key === this.asked) return;
        this.asked = key;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: shown.from, to: shown.to } }));
    }

    get weekTitle() {
        return this.input.weeks === 0 ? 'This week' : 'Week';
    }

    get monthTitle() {
        return this.input.months === 0 ? 'This month' : 'Month';
    }

    /**
     * Already showing today's week or month: "This week" / "This month" is chosen (pressed, shaded
     * with a full outline, D73), the "you are here" look, never a faded button that reads as broken.
     */
    get thisWeekShown() {
        return String(this.input.weeks === 0);
    }

    get thisMonthShown() {
        return String(this.input.months === 0);
    }

    get thisWeekClass() {
        return thisClass(this.input.weeks === 0);
    }

    get thisMonthClass() {
        return thisClass(this.input.months === 0);
    }

    previousWeek() {
        this.change({ weeks: this.input.weeks - 1 });
    }

    thisWeek() {
        this.change({ weeks: 0 });
    }

    nextWeek() {
        this.change({ weeks: this.input.weeks + 1 });
    }

    previousMonth() {
        this.focusDate = null;
        this.change({ months: this.input.months - 1 });
    }

    thisMonth() {
        this.focusDate = null;
        this.change({ months: 0 });
    }

    nextMonth() {
        this.focusDate = null;
        this.change({ months: this.input.months + 1 });
    }

    /** The month's days: only one is a Tab stop, the one moved to, else today, else the first (U18). */
    get monthDays() {
        const days = this.view.month.days.filter((d) => d.number);
        const stop = days.find((d) => d.date === this.focusDate) ?? days.find((d) => d.today) ?? days[0];
        return this.view.month.days.map((d) => ({ ...d, tabIndex: stop && d.date === stop.date ? '0' : '-1' }));
    }

    /** Arrow keys move a day or a week within the month, Home and End to its first and last day. */
    moveInMonth(event) {
        const days = this.view.month.days.filter((d) => d.number).map((d) => d.date);
        const at = event.target.dataset?.date;
        if (!days.includes(at)) return;
        let next;
        if (MOVES[event.key]) next = addDays(at, MOVES[event.key]);
        else if (event.key === 'Home') next = days[0];
        else if (event.key === 'End') next = days[days.length - 1];
        else return;
        event.preventDefault();
        if (!days.includes(next)) return;
        this.focusDate = next;
        this.focusAfter = true;
    }

    openDay(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }
}

/** "This week" / "This month": the small outlined button, chosen while today's shows. */
function thisClass(shown) {
    return `kv-button kv-button_secondary kv-button_small kv-focus${shown ? ' kv-selected' : ''}`;
}
