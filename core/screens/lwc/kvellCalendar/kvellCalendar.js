// @ts-check
/** @import { Records, Id, DateText, Stretch } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';
import { specialDaysOn, dayStatus, onRulesBack, cycleWeeks, weekOfCycle } from 'c/kvellRules';
import { addDays, weekdayOf } from 'c/kvellDateTime';
import { heldDay, holdsAll } from 'c/coverageHeld';
import { spoken } from 'c/kvellGrid';
import { placesById, placeName, inPlaceOrder } from 'c/coveragePlaces';
import { word, Word, count } from 'c/kvellWords';

// Looked up by a key's name (moveAmong): no key is named like something every object has (constructor),
// so only the four arrows find a move.
/** @type {Record<string, number>} */
const MOVES = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
// Up and Down move a day too, so the week stacked on a phone (SHOW-169) moves as it reads.
/** @type {Record<string, number>} */
const WEEK_MOVES = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 };
// The rooms under a week's day lists by name; more than this and the rest are counted ("+2 more", U18).
const ROOMS_LISTED = 3;

/**
 * Coverage's Week and Month views (D58, D90): the week or the month holding `date`, each day in the
 * shared marks by its problems and in words (how many are out, how many rooms are under or "All
 * covered", special days named), so no legend is needed (D55). Coverage's own arrows and Back to
 * today move `date` (SHOW-41); choosing a day opens it.
 *
 * A day with a special program running (D106) says so ("1 special program"); a closed day with one
 * is no longer just "Closed day": "Closed day", "1 special program" and, when it is short, "1 under",
 * striped like any day under, with the program listed by name and time in the week (SHOW-119).
 *
 * Inputs: `data`, `today`, `date` (the date Coverage shows; today when not given), `view` ('week',
 * the default, or 'month'). Events: `openday` { date }; `needdata` { date, to } with the first and
 * last date worked out when the records held don't cover them all (the frame passes it on), once each.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ data: Records | undefined, today: DateText | undefined, date: DateText | undefined, kind: 'week' | 'month' }} Input
 * @typedef {ReturnType<typeof roundUp>} View the round-up, or its empty view before there are records
 * @typedef {{ key: string, text: string }} Line
 * @typedef {{ date: DateText, number: string, className: string, label: string, facts: Line[], today?: boolean }} Day a week's tile or a month's cell
 */
export default class KvellCalendar extends LightningElement {
    /** @type {View} */
    view = emptyView();
    /** @type {Input} */
    input = { data: undefined, today: undefined, date: undefined, kind: 'week' };
    asked = '';
    /** @type {DateText | null} */
    focusDate = null; // the week's or the month's one Tab stop (roving), once the admin has moved it
    focusAfter = false;

    @api
    get data() {
        return this.input.data;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.change({ data: value });
    }

    @api
    get today() {
        return this.input.today;
    }
    /** @param {DateText | undefined} value */
    set today(value) {
        this.change({ today: value });
    }

    /** The date Coverage shows: the week or month holding it is drawn. */
    @api
    get date() {
        return this.input.date;
    }
    /** @param {DateText | undefined} value */
    set date(value) {
        this.focusDate = null;
        this.change({ date: value });
    }

    /** 'week' or 'month'. */
    @api
    get kind() {
        return this.input.kind;
    }
    /** @param {string | undefined} value */
    set kind(value) {
        this.change({ kind: value === 'month' ? 'month' : 'week' });
    }

    /** The week and month holding the date, as offsets from today's for the round-up. */
    // ACT-2: drawn again once the rules are back after a stop (heldDay said so meanwhile).
    connectedCallback() {
        this.stopRulesBack = onRulesBack(() => this.change({}));
    }

    disconnectedCallback() {
        this.stopRulesBack?.();
    }

    /** @param {Partial<Input>} changes */
    change(changes) {
        this.input = { ...this.input, ...changes };
        const { data, today } = this.input;
        const date = this.input.date || today;
        /** @type {(d: DateText) => DateText} */
        const monday = (d) => addDays(d, 1 - weekdayOf(d));
        /** @type {(d: DateText) => number} */
        const months = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
        const weeks = date && today ? Math.round((Date.parse(monday(date)) - Date.parse(monday(today))) / (7 * 86400000)) : 0;
        this.view = roundUp({ data, today, calendar: true, weeks, months: date && today ? months(date) - months(today) : 0 });
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    get isWeek() {
        return this.input.kind !== 'month';
    }

    get weekName() {
        return `Week, ${this.view.weekLabel}`;
    }

    get monthName() {
        return `Month, ${this.view.month.label}`;
    }

    renderedCallback() {
        if (this.focusAfter) {
            this.focusAfter = false;
            // The template is this component's shadow root, and the selector names a day's button (the casts).
            /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`.week button[tabindex="0"], .month button[tabindex="0"]`))?.focus();
        }
        const shown = this.view.shown;
        const range = this.input.data?.range;
        if (!shown || !range || holdsAll(range, shown.from, shown.to)) return;
        const key = `${shown.from}|${shown.to}`;
        if (key === this.asked) return;
        this.asked = key;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: shown.from, to: shown.to } }));
    }

    /**
     * The one Tab stop among days: the one moved to, else the date shown, else today, else the first (U18).
     * @param {readonly Day[]} days
     * @returns {Day | undefined}
     */
    stopIn(days) {
        return days.find((d) => d.date === this.focusDate) ?? days.find((d) => d.date === this.input.date) ?? days.find((d) => d.today) ?? days[0];
    }

    /**
     * A day before today is past: its date is quiet, so the days still to come stand out (U18).
     * @param {Day} d
     * @returns {string}
     */
    pastClass(d) {
        // Drawn only with today (hasData).
        return d.date < /** @type {DateText} */ (this.input.today) ? ' past' : '';
    }

    /**
     * The month's days: one Tab stop (roving), the arrow keys moving between them (U18). SHOW-296 (D197, R45):
     * where schedules repeat over several weeks, each row's first day says its week of the cycle ("Week 2"),
     * and every day's name says it.
     */
    get monthDays() {
        const stop = this.stopIn(this.view.month.days.filter((d) => d.number));
        const center = this.input.data?.center;
        const weeks = cycleWeeks(center);
        /** @type {Set<number>} the rows already marked */
        const marked = new Set();
        return this.view.month.days.map((d, i) => {
            const day = d.number ? this.withPrograms(d, false) : d;
            const week = weeks > 1 && d.number && d.date ? weekOfCycle(center, d.date) : null;
            const first = week !== null && !marked.has(Math.floor(i / 7));
            if (first) marked.add(Math.floor(i / 7));
            // Read only inside the map over these days, so there is one to stop at.
            return {
                ...day,
                className: d.number ? `${day.className}${this.pastClass(d)}` : d.className,
                tabIndex: d.date === /** @type {Day} */ (stop).date ? '0' : '-1',
                week: first ? `Week ${week}` : '',
                label: week === null ? day.label : `${day.label}. Week ${week} of ${weeks}`
            };
        });
    }

    /**
     * The week's days, as the month's (U18): one Tab stop, the left and right arrows moving between
     * them; each named once, as the month names it ("Monday, December 7, Today: 3 rooms under"), with
     * the rooms under listed by name and time ("Infants 3", "10:45 AM to 11:15 AM"), the first three
     * and then how many more, and said in full in its name.
     */
    get weekDays() {
        const days = this.view.week;
        const stop = this.stopIn(days);
        return days.map((tile) => {
            const d = this.withPrograms(tile, true);
            const under = this.roomsUnder(d.date);
            const listed = under.slice(0, ROOMS_LISTED).map((r) => ({ key: r.id, name: r.name, time: r.time }));
            const said = under.length ? `. Under: ${under.map((r) => `${r.name}, ${r.time}`).join('; ')}` : '';
            return {
                ...d,
                className: `${d.className}${this.pastClass(d)}`,
                label: `${d.label.replace(/^\S+ \d+( Today)?, ([^:.]+)/, (/** @type {string} */ all, /** @type {string | undefined} */ today, /** @type {string} */ date) => `${date}${today ? ', Today' : ''}`)}${said}`,
                // Read only inside the map over these days, so there is one to stop at.
                tabIndex: d.date === /** @type {Day} */ (stop).date ? '0' : '-1',
                under: listed,
                more: under.length > ROOMS_LISTED ? `+${under.length - ROOMS_LISTED} more` : ''
            };
        });
    }

    /**
     * The rooms under on a date, in the rooms' order, each with its first time under (stretches next
     * to each other joined) and how many other times ("and 1 more time"). Planned by the shared rules,
     * the same plan the day's counts come from, so the list and "3 under" always agree (D83).
     * @param {DateText} date
     * @returns {{ id: Id, name: string, time: string }[]}
     */
    roomsUnder(date) {
        const { data } = this.input;
        const { plan } = heldDay(data, date);
        if (!plan) return [];
        // A closed day lists only the special programs running on it (R30).
        if (dayStatus(plan) === 'closed') return [];
        // The rooms and the special programs, programs after the rooms, in the shared order (R27, R35).
        /** @type {(id: Id) => string} */
        const name = (id) => placeName(data, id);
        return inPlaceOrder(plan.rooms, placesById(data))
            .filter((r) => r.under.length)
            .map((r) => {
                const times = r.under.reduce((/** @type {Stretch[]} */ joined, s) => {
                    const last = joined[joined.length - 1];
                    if (last && last.end === s.start) last.end = s.end;
                    else joined.push({ start: s.start, end: s.end });
                    return joined;
                }, /** @type {Stretch[]} */ ([]));
                const others = times.length - 1;
                const more = others ? ` and ${others} more ${others === 1 ? 'time' : 'times'}` : '';
                return { id: r.roomId, name: name(r.roomId), time: `${spoken(times[0].start, times[0].end)}${more}` };
            });
    }

    /**
     * SHOW-119: a day's tile (week) or cell (month) with the special programs running on it. An open
     * day adds "1 special program" (its rooms' count already holds a program short, R27); a closed
     * day with programs (R30) says "Closed day" (the week), how many programs, and how many are
     * short ("1 under"), striped as a day under when one is. A day not loaded, or with none, is as it was.
     * @template {Day} D
     * @param {D} day
     * @param {boolean} isWeek
     * @returns {D}
     */
    withPrograms(day, isWeek) {
        const { data } = this.input;
        const { plan } = heldDay(data, day.date);
        if (!plan) return day;
        const programs = plan.rooms.filter((r) => r.kind === 'program');
        if (!programs.length) return day;
        // A day is planned only with its records (heldDay), so they are here past `plan`.
        const words = /** @type {Records} */ (data).words;
        const counted = count(programs.length, 'program', words);
        /** @type {(text: string, i: number) => Line} */
        const line = (text, i) => ({ key: `p${i}`, text });
        if (dayStatus(plan) === 'open') {
            // In the month a special day's name is the cell's last line, so the programs go before it.
            const at = !isWeek && specialDaysOn(/** @type {Records} */ (data).center?.specialDays, day.date).length ? day.facts.length - 1 : day.facts.length;
            const facts = [...day.facts.slice(0, at), line(counted, 0), ...day.facts.slice(at)];
            const [head, ...rest] = day.label.split('. ');
            return { ...day, facts, label: [`${head}. ${counted}`, ...rest].join('. ') };
        }
        const short = programs.filter((r) => r.under.length).length;
        // The week says "Closed day" in words (its special day's name has its own line); the month keeps any special day's name after.
        const before = isWeek ? [Word('closedDay', words)] : [];
        const after = isWeek ? [] : day.facts.map((f) => f.text);
        const facts = [...before, counted, short ? `${short} ${word('under', words)}` : '', ...after].filter(Boolean).map(line);
        const className = short ? day.className.replace(' kv-mark-closed', ' kv-mark-under') : day.className;
        const status = short ? `${short} ${word('under', words)}` : 'Fully staffed';
        // The label keeps the date and "closed day" it starts with, then the programs, then any special day's name.
        const [head, ...rest] = day.label.split('. ');
        return { ...day, className, facts, label: [`${head}. ${counted}, ${status}`, ...rest].join('. ') };
    }

    /**
     * Arrow keys move a day (in the month also a week), Home and End to the first and last day.
     * @param {KeyboardEvent & { target: { dataset?: { date?: DateText } } }} event
     */
    moveInWeek(event) {
        this.moveAmong(event, this.view.week.map((d) => d.date), WEEK_MOVES);
    }

    /** @param {KeyboardEvent & { target: { dataset?: { date?: DateText } } }} event */
    moveInMonth(event) {
        this.moveAmong(event, this.view.month.days.filter((d) => d.number).map((d) => d.date), MOVES);
    }

    /**
     * @param {KeyboardEvent & { target: { dataset?: { date?: DateText } } }} event a key on a day's button (data-date)
     * @param {DateText[]} days
     * @param {Record<string, number>} moves
     */
    moveAmong(event, days, moves) {
        const at = event.target.dataset?.date;
        // A key off a day (no date) is in none of them, so it stops here.
        if (!days.includes(/** @type {DateText} */ (at))) return;
        let next;
        // Past the check above, `at` is one of the days.
        if (moves[event.key]) next = addDays(/** @type {DateText} */ (at), moves[event.key]);
        else if (event.key === 'Home') next = days[0];
        else if (event.key === 'End') next = days[days.length - 1];
        else return;
        event.preventDefault();
        if (!days.includes(next)) return;
        this.focusDate = next;
        this.focusAfter = true;
    }

    /** @param {{ currentTarget: { dataset: { date: DateText } } }} event a day's button (data-date) */
    openDay(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }
}
