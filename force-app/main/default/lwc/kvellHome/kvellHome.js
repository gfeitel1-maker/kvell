import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';
import { word } from 'c/kvellWords';

/**
 * The home (D64, D71, D72): where the admin enters to know things and start; the grid is the crown
 * jewel. Beside the app's list of screens, two columns like an inbox: what needs attention today,
 * grouped (coverage, time-off requests, setup), with quiet updates; and the chosen item's actions with
 * today's plan. Nothing is chosen until the admin chooses an item (D102); the chosen item is shaded
 * with a full outline (D73), and choosing it again or Escape puts it back. No time grid here (D71). The
 * round-up itself is worked out in kvellRoundUp.
 *
 * Record absence (find a teacher by name) heads the actions column (U8); messages to check and
 * those that failed to send are a group in the middle like the others (U3, U8); today's plan is only
 * what to print and the summary to copy.
 *
 * On a phone (`phone`, SHOW-69) it is one column of what needs the admin now: Record absence, the
 * rooms under today, the messages, the time-off requests, setup needs and updates, each item with its
 * actions right under it, a thumb's height.
 *
 * Inputs: `data` (the rules input with its `range`), `today`, `phone`.
 * Events: `openday` { date, roomId?, start?, end? }; with a start and end, the day opens with
 * Assign cover for that stretch. `navigate` { screen, requestId?, roomId?, ageGroupId?, messageId?, recordAbsence? }:
 * a time-off request opens on the Time off screen, a setup need on the screen where it is fixed
 * (Rooms, with `roomId` or `ageGroupId` for the one to fix, or Teachers); "Check in To send" opens
 * To send, and a failed message opens there with its `messageId`; a teacher found in Record absence
 * opens Time off's Record absence with `recordAbsence` { date, reason, teacherId }.
 */
export default class KvellHome extends LightningElement {
    view = emptyView();
    input = { data: undefined, today: undefined, chosen: null };
    @api phone = false;
    copied = '';
    fallback = '';
    printing = false; // the daily plan is drawn, to print once it has rendered
    printChoice = null; // what to print, as chosen (SETUP-75); null is the default: the changed rooms when there are any
    toPrint = false;
    focusRow = null; // the row to focus once drawn, after Escape puts its item back (D102)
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

    get words() {
        return this.input.data?.words;
    }

    get teachers() {
        return this.input.data?.teachers ?? [];
    }

    get absenceTitle() {
        return `Record ${word('absence', this.words)}`;
    }

    get absenceHint() {
        return 'Opens Time off with them chosen, dated today.';
    }

    /** Not a phone: Record absence sits in the actions column (U8); on a phone it heads the one column. */
    get wide() {
        return !this.phone;
    }

    /** On a phone each item's actions sit under it, so the chosen item's card is not shown. */
    get chosenShown() {
        return Boolean(this.view.chosen) && !this.phone;
    }

    /** Print, with its choices (SETUP-75, SETUP-76), the one chosen checked, its label and hint naming what will print. */
    get print() {
        const a = this.view.plan.find((p) => p.key === 'print') ?? { choices: [], label: '', note: '', disabled: true };
        const summary = this.chosenPrint === 'summary';
        return {
            ...a,
            label: summary ? a.summaryLabel : a.label,
            note: summary ? a.summaryNote : a.note,
            choices: a.choices.map((c) => ({ ...c, checked: c.value === this.chosenPrint }))
        };
    }

    get copy() {
        return this.view.plan.find((p) => p.key === 'copy') ?? { label: '', note: '', disabled: true };
    }

    /** What Print prints: the choice made, while it is still offered, else the first offered. */
    get chosenPrint() {
        const print = this.view.plan.find((a) => a.key === 'print');
        if (!print) return 'all';
        return print.choices.some((c) => c.value === this.printChoice) ? this.printChoice : print.defaultChoice;
    }

    choosePrint(event) {
        this.printChoice = event.currentTarget.value;
    }

    /**
     * A teacher found in Record absence (SHOW-69, SHOW-90): Time off's Record absence with them chosen,
     * dated today, the center's own "Sick" reason handed on when its list has one (never shown here, D25).
     */
    recordAbsence(event) {
        const recordAbsence = { date: this.input.today, reason: this.view.absenceReason, teacherId: event.detail.id };
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', recordAbsence } }));
    }

    /**
     * Focus on a room's Assign cover (after a phone's Assign cover sheet closes, SHOW-70), or its row;
     * false when the room is no longer listed (covered now).
     */
    @api
    focusAssign(roomId) {
        const target = this.template.querySelector(`[data-action="assign"][data-room-id="${roomId}"]`) ?? this.template.querySelector(`.kv-row[data-id="under-${roomId}"]`);
        target?.focus();
        return Boolean(target);
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    /** D102: choosing an item shows its actions; choosing it again puts it back, nothing chosen. */
    choose(event) {
        this.copied = '';
        this.fallback = '';
        const id = event.currentTarget.dataset.id;
        this.change({ chosen: this.view.chosen?.id === id ? null : id });
    }

    /** D102: Escape puts the chosen item back, nothing chosen, and focus returns to its row. */
    homeKey(event) {
        if (event.key !== 'Escape' || !this.view.chosen) return;
        const id = this.view.chosen.id;
        this.change({ chosen: null });
        this.focusRow = id;
    }

    /** D104: on a closed day, the next day the center opens, said as the link's words promise. */
    get nextOpenDay() {
        return this.view.nextOpenDay;
    }

    /** D104: the next open day opens in Coverage. */
    openNextDay() {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: this.view.nextOpenDay } }));
    }

    /** D104: a closed day has nothing to print or copy, so Today's plan says that instead of its choices. */
    get planOffered() {
        return !this.view.nothingToPrint;
    }

    /**
     * An action on the chosen item: go to the screen where it is dealt with (a request on the leave
     * screen, a setup need on Rooms or Teachers), or open the day (with Assign cover for a stretch).
     */
    act(event) {
        const { screen, requestId, roomId, ageGroupId, messageId, start, end } = event.currentTarget.dataset;
        if (screen) {
            const detail = { screen };
            if (requestId) detail.requestId = requestId;
            if (messageId) detail.messageId = messageId;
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

    /** One of today's plan actions: print the daily plan, or copy the summary. */
    planAction(event) {
        if (event.currentTarget.dataset.action === 'print') this.printPlan();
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
        if (this.focusRow) {
            const id = this.focusRow;
            this.focusRow = null;
            this.template.querySelector(`.kv-row[data-id="${id}"]`)?.focus();
        }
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
    const groups = view.groups.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r, hasMark: g.key === 'coverage', phoneActions: phoneActions(r, link) })) }));
    return {
        ...view,
        phoneBlocks: phoneBlocks(groups),
        groups,
        chosen: view.chosen && {
            ...view.chosen,
            actions: view.chosen.actions.map((a) => (link(a) ? { ...a, className: 'kv-link kv-link_forward kv-focus' } : a))
        }
    };
}

/**
 * A row's actions on a phone (SHOW-69), each named with its item: what is done here (Assign cover) a
 * full-width outlined button, so a card of several rooms never holds several solid buttons (D45);
 * anything that goes to another screen (Open in Time off, Open in Coverage) a link.
 */
function phoneActions(row, link) {
    return row.actions.map((a) => ({
        ...a,
        className: link(a) || a.screen ? 'kv-link kv-link_forward kv-focus' : 'kv-button kv-button_secondary kv-focus full-width',
        ariaLabel: `${a.label}, ${row.title}`
    }));
}

/**
 * The phone's order (SHOW-69): today's coverage, then the messages (only while one waits to be
 * checked or failed to send, R18, R19), then time-off requests and setup needs.
 */
function phoneBlocks(groups) {
    const coverage = groups.filter((g) => g.key === 'coverage');
    const messages = groups.filter((g) => g.key === 'messages' && g.hasRows);
    const rest = groups.filter((g) => g.key !== 'coverage' && g.key !== 'messages');
    return [...coverage, ...messages, ...rest];
}

