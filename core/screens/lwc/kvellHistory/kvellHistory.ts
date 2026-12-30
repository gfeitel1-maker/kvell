import { LightningElement, api } from 'lwc';
import { Plural } from 'c/kvellWords';
import { longDate, addDays } from 'c/kvellDateTime';
import { moveChoice as moveAlong } from 'c/kvellChoiceKeys';
import type { Records, Id, DateText } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';

// The history's areas (Kvell_Change__c.Area__c), each named in the center's words for its chip.
const AREAS: [string, (w: CenterWords) => string][] = [
    ['Covers', (w) => Plural('cover', w)],
    ['Absences', (w) => Plural('absence', w)],
    ['Schedules', (w) => Plural('usualSchedule', w)],
    ['Rooms', (w) => Plural('room', w)],
    ['Teachers', (w) => Plural('teacher', w)],
    ['Setup', () => 'Setup'],
    ['Requests', (w) => Plural('request', w)],
    ['Messages', (w) => Plural('message', w)]
];

type HistoryDateBar = {
    day: DateText;
    label: string;
    group: 'Choose a day';
    previous: 'Previous day';
    next: 'Next day';
    nextDisabled: boolean;
    today: 'Today';
    away: boolean;
};

export function historyDates(shown: DateText, today: DateText, action?: 'previous' | 'next' | 'today'): HistoryDateBar {
    let day = shown;
    if (action === 'previous') day = addDays(shown, -1);
    if (action === 'next' && shown < today) day = addDays(shown, 1);
    if (action === 'today') day = today;
    return {
        day, label: longDate(day, today), group: 'Choose a day',
        previous: 'Previous day', next: 'Next day', nextDisabled: day >= today,
        today: 'Today', away: day !== today
    };
}

type HistoryBody = {
    kind: 'department' | 'standalone';
    className: string;
    labelledBy?: string;
    label?: string;
};

/** a change in the history */
export type Entry = { id: Id, label?: string, at?: string | number, byId?: Id, by?: string, from?: string, undone?: boolean };

export type History = { day: DateText, area?: string | null, entries?: Entry[], more?: boolean, me?: Id, loading?: boolean, error?: string };

/**
 * History, Setup's last section (D151; R16, HIST-12, HIST-13): every change made in Kvell on one day, newest first,
 * with who made it and when on the center's clock, narrowed to one area if chosen. Only each
 * change's label is shown, and the file and rows an import came from (IMPORT-15), so no absence reason appears here (D25). When the day held more than
 * are shown it says "Older entries not shown".
 *
 * Inputs: `data` (the center, for its words and time zone), `today`, and `history` { day, area,
 * entries, more, me, loading, error } from whatever holds the records.
 * Events: `needhistory` { day, area } (area null for all) whenever the day or the area changes.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellHistory extends LightningElement {
    @api data: Records | undefined;
    @api history: History | undefined;
    chosenDay: DateText | null | undefined = null;
    area = 'all';
    declare connected: boolean | undefined;
    _today: DateText | undefined;

    @api
    get today() {
        return this._today;
    }
    set today(value: DateText | undefined) {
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

    private frameDay?: DateText;

    /** Department screens choose the day in the frame and keep the area selected here. */
    @api
    get historyDay() {
        return this.frameDay;
    }
    set historyDay(value: DateText | undefined) {
        const asked = this.day;
        this.frameDay = value;
        if (this.connected && this.day !== asked) this.ask();
    }

    get body(): HistoryBody {
        return this.frameDay
            ? { kind: 'department', className: 'history-body', label: this.dayLabel }
            : { kind: 'standalone', className: 'kv-card kv-surface list kv-records', labelledBy: 'history-title' };
    }

    get inFrame() {
        return this.body.kind === 'department';
    }

    get day() {
        return this.frameDay ?? this.chosenDay ?? this._today;
    }

    get words() {
        return this.data?.words;
    }

    ask() {
        if (!this.day) return;
        this.dispatchEvent(new CustomEvent('needhistory', { detail: { day: this.day, area: this.area === 'all' ? null : this.area } }));
    }

    goTo(day: DateText | undefined) {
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
        // Always offered, with no check of its own: every host gives today before the frame draws a
        // screen (it waits for the records), so a day is shown. With none, addDays throws "Not a date".
        this.goTo(addDays(this.day as DateText, -1));
    }

    nextDay() {
        // Offered only with a day shown (canGoNext).
        this.goTo(addDays(this.day as DateText, 1));
    }

    /** There is no history after today, so Next day is offered only before it. */
    get canGoNext() {
        // A missing today compares false, as before.
        return Boolean(this.day && this.day < (this._today as DateText));
    }

    /**
     * @param event an area's chip (data-key)
     */
    chooseArea(event: { currentTarget: { dataset: { key: string } } }) {
        this.area = event.currentTarget.dataset.key;
        this.ask();
    }

    selectArea(event: { currentTarget: HTMLSelectElement }) {
        this.area = event.currentTarget.value;
        this.ask();
    }

    showAll() {
        this.area = 'all';
        this.ask();
    }

    /** Arrow keys move the choice along the chips (a radio group), Home and End to either end. */
    moveChoice(event: KeyboardEvent & { currentTarget: HTMLElement }) {
        moveAlong(event);
    }

    get chips() {
        // The cast says the literal is a pair, as each of AREAS is, not an array of either.
        return [['all', () => 'All'] as [string, (w: CenterWords) => string], ...AREAS].map(([key, label]) => {
            const on = this.area === key;
            return { key, selected: on, label: this.inFrame && key === 'all' ? 'All changes' : label(this.words), checked: String(on), tabIndex: on ? '0' : '-1', className: 'kv-chip kv-focus' };
        });
    }

    /** PRINT-1 (D248): on paper the chips are left off and what is chosen prints as one plain line, "Show: All". */
    get printFilter() {
        return `Show: ${this.chips.find((c) => c.checked === 'true')?.label ?? 'All'}`;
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
                from: e.from ? `From ${e.from}` : '',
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
        // The area is always one of AREAS here (filtered: not 'all').
        const label = (AREAS.find(([key]) => key === this.area) as [string, (w: CenterWords) => string])[1](this.words);
        return `No changes to ${label.toLowerCase()} on this day.`;
    }

    /** "Monday, December 7"; the year only when it isn't this year's. Today is shown by Today, chosen (U10). */
    get dayLabel() {
        if (!this.day) return 'History';
        return longDate(this.day, this._today);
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
function clockFormat(timeZone: string | undefined): Intl.DateTimeFormat {
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
    } catch {
        return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
    }
}
