import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';

/**
 * The home (D64, D71, D72): where the admin enters to know things and start; the grid is the crown
 * jewel. Beside the app's list of screens, two columns like an inbox: what needs attention today,
 * grouped (coverage, leave requests, setup), with quiet updates; and the chosen item's actions with
 * today's plan. The chosen item is shaded with a full outline (D73). No time grid here (D71). The
 * round-up itself is worked out in kvellRoundUp.
 *
 * Inputs: `data` (the rules input with its `range`), `today`.
 * Event: `openday` { date, roomId?, start?, end? }; with a start and end, the day opens with
 * Assign cover for that stretch.
 */
export default class KvellHome extends LightningElement {
    view = emptyView();
    input = { data: undefined, today: undefined, chosen: null };
    copied = '';
    fallback = '';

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

    choose(event) {
        this.copied = '';
        this.fallback = '';
        this.change({ chosen: event.currentTarget.dataset.id });
    }

    /** An action on the chosen item: open the day (with Assign cover for a stretch). */
    openDay(event) {
        const { roomId, start, end } = event.currentTarget.dataset;
        const detail = { date: this.input.today };
        if (roomId) detail.roomId = roomId;
        if (start) Object.assign(detail, { start, end });
        this.dispatchEvent(new CustomEvent('openday', { detail }));
    }

    /** Copy the day's summary (D43): covers and rooms under, no absence reasons. */
    async copySummary() {
        try {
            await navigator.clipboard.writeText(this.view.summaryText);
            this.copied = 'Copied.';
        } catch {
            this.copied = "Couldn't copy here. The summary is below; select it and copy.";
            this.fallback = this.view.summaryText;
        }
    }
}
