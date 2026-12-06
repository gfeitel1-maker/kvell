import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';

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
        this.change({ months: this.input.months - 1 });
    }

    thisMonth() {
        this.change({ months: 0 });
    }

    nextMonth() {
        this.change({ months: this.input.months + 1 });
    }

    openDay(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }
}

/** "This week" / "This month": the small outlined button, chosen while today's shows. */
function thisClass(shown) {
    return `kv-button kv-button_secondary kv-button_small kv-focus${shown ? ' kv-selected' : ''}`;
}
