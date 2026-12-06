import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';

/**
 * The home (D64, D71, D72): where the admin enters to know things and start; the grid is the crown
 * jewel. Beside the app's list of screens, two columns like an inbox: what needs attention today,
 * grouped (coverage, time-off requests, setup), with quiet updates; and the chosen item's actions with
 * today's plan. The chosen item is shaded with a full outline (D73). No time grid here (D71). The
 * round-up itself is worked out in kvellRoundUp.
 *
 * Inputs: `data` (the rules input with its `range`), `today`.
 * Events: `openday` { date, roomId?, start?, end? }; with a start and end, the day opens with
 * Assign cover for that stretch. `navigate` { screen, requestId?, roomId?, ageGroupId? }: a time-off request opens on the
 * Time off screen, a setup need on the screen where it is fixed (Rooms, with `roomId` or `ageGroupId`
 * for the one to fix, or Teachers); "Check 2 messages in To send" opens To send.
 */
export default class KvellHome extends LightningElement {
    view = emptyView();
    input = { data: undefined, today: undefined, chosen: null };
    copied = '';
    fallback = '';
    printing = false; // the daily plan is drawn, to print once it has rendered
    toPrint = false;
    afterPrint = () => {
        this.printing = false;
    };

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
        this.view = homeView(roundUp(this.input));
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    choose(event) {
        this.copied = '';
        this.fallback = '';
        this.change({ chosen: event.currentTarget.dataset.id });
    }

    /**
     * An action on the chosen item: go to the screen where it is dealt with (a request on the leave
     * screen, a setup need on Rooms or Teachers), or open the day (with Assign cover for a stretch).
     */
    act(event) {
        const { screen, requestId, roomId, ageGroupId, start, end } = event.currentTarget.dataset;
        if (screen) {
            const detail = { screen };
            if (requestId) detail.requestId = requestId;
            if (roomId) detail.roomId = roomId;
            if (ageGroupId) detail.ageGroupId = ageGroupId;
            this.dispatchEvent(new CustomEvent('navigate', { detail }));
            return;
        }
        const detail = { date: this.input.today };
        if (roomId) detail.roomId = roomId;
        if (start) Object.assign(detail, { start, end });
        this.dispatchEvent(new CustomEvent('openday', { detail }));
    }

    connectedCallback() {
        window.addEventListener('afterprint', this.afterPrint);
    }

    disconnectedCallback() {
        window.removeEventListener('afterprint', this.afterPrint);
    }

    /**
     * One of today's plan actions: go to To send, where the messages to teachers wait (MSG-10),
     * print the daily plan, or copy the summary.
     */
    planAction(event) {
        const action = event.currentTarget.dataset.action;
        if (action === 'email') this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'tosend' } }));
        else if (action === 'print') this.printPlan();
        else this.copySummary();
    }

    /**
     * Print the daily plan (D43): draw it (hidden on screen), then open the browser's print once it
     * has rendered. The home's own columns are hidden on paper; the plan is taken down after printing.
     */
    printPlan() {
        // Already drawn (a browser that never said printing ended): print it again straight away.
        if (this.printing) {
            window.print();
            return;
        }
        this.printing = true;
        this.toPrint = true;
    }

    renderedCallback() {
        if (!this.toPrint) return;
        this.toPrint = false;
        window.print();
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

/**
 * The round-up as the home draws it: a mark only on Coverage rows, where it means under or covered
 * (D55, D62), never an empty square on a request or setup line; and an action that only goes to
 * another screen or the grid is a link, the main action staying a button (buttons do things, links
 * go places).
 */
function homeView(view) {
    const link = (a) => !a.primary && Boolean(a.screen || a.key === 'grid');
    return {
        ...view,
        groups: view.groups.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r, hasMark: g.key === 'coverage' })) })),
        chosen: view.chosen && {
            ...view.chosen,
            actions: view.chosen.actions.map((a) => (link(a) ? { ...a, className: 'kv-link kv-link_forward kv-focus' } : a))
        }
    };
}
