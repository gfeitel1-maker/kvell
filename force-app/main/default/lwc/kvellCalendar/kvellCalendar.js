import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';

/**
 * Calendar (D58): this week and this month, each day in the shared marks by its problems, how many
 * teachers are out, and special days marked. Choosing a day opens it on the grid.
 *
 * Inputs: `data`, `today`. Event: `openday` { date }.
 */
export default class KvellCalendar extends LightningElement {
    view = emptyView();
    input = { data: undefined, today: undefined, calendar: true };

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

    openDay(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }
}
