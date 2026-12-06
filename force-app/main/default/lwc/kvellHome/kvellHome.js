import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';
import { word, Word } from 'c/kvellWords';

/**
 * The home (D64, D71, D72): where the admin enters to know things and start; the grid is the crown
 * jewel. Beside the app's list of screens, two columns like an inbox: what needs attention today,
 * grouped (coverage, time-off requests, setup), with quiet updates; and the chosen item's actions with
 * today's plan. The chosen item is shaded with a full outline (D73). No time grid here (D71). The
 * round-up itself is worked out in kvellRoundUp.
 *
 * On a phone (`phone`, SHOW-69) it is one column of what needs the admin now: Record absence (find a
 * teacher by name), the rooms under today, the messages waiting, the time-off requests, setup needs
 * and updates, each item with its actions right under it, a thumb's height.
 *
 * Inputs: `data` (the rules input with its `range`), `today`, `phone`.
 * Events: `openday` { date, roomId?, start?, end? }; with a start and end, the day opens with
 * Assign cover for that stretch. `navigate` { screen, requestId?, roomId?, ageGroupId? }: a time-off request opens on the
 * Time off screen, a setup need on the screen where it is fixed (Rooms, with `roomId` or `ageGroupId`
 * for the one to fix, or Teachers); "Check 2 messages in To send" opens To send.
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
        this.view = homeView(roundUp(this.input), this.input.data);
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

    /** On a phone each item's actions sit under it, so the chosen item's card is not shown. */
    get chosenShown() {
        return Boolean(this.view.chosen) && !this.phone;
    }

    /**
     * On a phone the messages waiting and Record absence sit near the top, so Today's plan leaves them
     * out. Print carries its choices (SETUP-75, SETUP-76), the one chosen checked, its button and note
     * naming what will print.
     */
    get planShown() {
        const plan = this.phone ? this.view.plan.filter((a) => a.key !== 'email' && a.key !== 'absence') : this.view.plan;
        return plan.map((a) => {
            if (!a.choices) return a;
            const chosen = this.chosenPrint;
            const summary = chosen === 'summary';
            return {
                ...a,
                label: summary ? a.summaryLabel : a.label,
                note: summary ? a.summaryNote : a.note,
                choices: a.choices.map((c) => ({ ...c, checked: c.value === chosen, id: `print-${c.value}` }))
            };
        });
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

    /** A teacher found in Record absence (SHOW-69): Time off's Record absence, with them chosen. */
    recordAbsence(event) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', teacherId: event.detail.id } }));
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
        else if (action === 'absence') this.startAbsence();
        else if (action === 'print') this.printPlan();
        else this.copySummary();
    }

    /**
     * SHOW-90: Record an absence opens Time off's Record absence dated today, with the center's "Sick"
     * reason chosen when its list has one (the frame hands both on; the home never shows the reason).
     */
    startAbsence() {
        const action = this.view.plan.find((a) => a.key === 'absence');
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', recordAbsence: { date: this.input.today, reason: action.reason } } }));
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
function homeView(view, data) {
    const link = (a) => !a.primary && Boolean(a.screen || a.key === 'grid');
    const groups = view.groups.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r, hasMark: g.key === 'coverage', phoneActions: phoneActions(r, link) })) }));
    return {
        ...view,
        phoneBlocks: phoneBlocks(groups, data),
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
 * The phone's order (SHOW-69): today's coverage, then the messages waiting in To send (only while
 * drafts wait, R18), then time-off requests and setup needs.
 */
function phoneBlocks(groups, data) {
    const drafts = (data?.messages ?? []).filter((m) => m.status === 'draft').length;
    const w = (k) => word(k, data?.words);
    const messages = drafts && {
        key: 'messages',
        isMessages: true,
        title: `${Word(drafts === 1 ? 'message' : 'messages', data?.words)} waiting`,
        count: `· ${drafts}`,
        name: `${Word(drafts === 1 ? 'message' : 'messages', data?.words)} waiting, ${drafts} to review`,
        label: `Check ${drafts} ${w(drafts === 1 ? 'message' : 'messages')} in To send`
    };
    const coverage = groups.filter((g) => g.key === 'coverage');
    const rest = groups.filter((g) => g.key !== 'coverage');
    return [...coverage, messages, ...rest].filter(Boolean);
}

