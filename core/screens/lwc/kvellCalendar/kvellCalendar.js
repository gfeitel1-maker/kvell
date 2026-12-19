// @ts-check
/** @import { Records, Id, DateText, Stretch } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';
import { specialDaysOn, dayStatus, onRulesBack, cycleWeeks, weekOfCycle } from 'c/kvellRules';
import { addDays, weekdayOf, fullDate } from 'c/kvellDateTime';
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
// SHOW-211 (D222): a day's marks, taken off the whole day and drawn small beside the count they mark.
const DAY_MARKS = / kv-mark-(?:under|nolead)| day_heavy/g;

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
 * D222 (SHOW-211): the week's days are plain cards saying their date and counts in words, the day's
 * mark small beside the count it marks, today's date in Coverage's today blue; choosing a day (a
 * click, or Enter) puts its short rooms with their times in the week's panel, with "Open this day".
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
    /** @type {DateText | null} */
    chosen = null; // D222: the week's day whose short rooms are in the panel
    /** @type {string | null} */
    focusPanel = null; // where focus goes once the panel is drawn: its title, or back on a day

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
        this.chosen = null;
        this.change({ date: value });
    }

    /** 'week' or 'month'. */
    @api
    get kind() {
        return this.input.kind;
    }
    /** @param {string | undefined} value */
    set kind(value) {
        const kind = value === 'month' ? 'month' : 'week';
        // D222: another view leaves no day chosen, so coming back to the week opens no panel by itself.
        if (kind !== this.input.kind) this.chosen = null;
        this.change({ kind });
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
        if (this.focusPanel) {
            const at = this.focusPanel;
            this.focusPanel = null;
            // The template is this component's shadow root.
            /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(at))?.focus();
        }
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
     * its rooms under by name and time said in full in its name. SHOW-211 (D222): each a plain card
     * saying its date and counts in words, the day's mark (under, no lead) small beside the count it
     * marks, never filling the day; no rooms listed in it (they are in the panel once it is chosen);
     * today's date in Coverage's today blue, with no pill.
     */
    get weekDays() {
        const days = this.view.week;
        const stop = this.stopIn(days);
        const words = this.input.data?.words;
        const under = ` ${word('under', words)}`;
        const noLead = ` with no ${word('lead', words)}`;
        return days.map((tile) => {
            const d = this.withPrograms(tile, true);
            /** @type {string[]} */
            const marks = d.className.match(/kv-mark-(?:under|nolead)/g) ?? [];
            /** @type {(text: string) => string} */
            const markOf = (text) => {
                if (marks.includes('kv-mark-under') && text.endsWith(under)) return 'fact-mark kv-mark-under';
                if (marks.includes('kv-mark-nolead') && text.endsWith(noLead)) return 'fact-mark kv-mark-nolead';
                return '';
            };
            const rooms = this.roomsUnder(d.date);
            const said = rooms.length ? `. Under: ${rooms.map((r) => `${r.name}, ${r.time}`).join('; ')}` : '';
            const chosen = d.date === this.chosen;
            // A closed day keeps its sunken well, even with a special program short on it (SHOW-211): its count carries the mark.
            const closed = tile.className.includes('kv-mark-closed') && !d.className.includes('kv-mark-closed') ? ' kv-mark-closed' : '';
            return {
                ...d,
                className: `${d.className.replace(DAY_MARKS, '')}${closed}${this.pastClass(d)}${chosen ? ' kv-selected' : ''}`,
                nameClass: `day-name${d.today ? ' day-name_today' : ''}`,
                facts: d.facts.map((f) => ({ ...f, mark: markOf(f.text) })),
                pressed: chosen ? 'true' : 'false',
                label: `${d.label.replace(/^\S+ \d+( Today)?, ([^:.]+)/, (/** @type {string} */ all, /** @type {string | undefined} */ today, /** @type {string} */ date) => `${date}${today ? ', Today' : ''}`)}${said}`,
                // Read only inside the map over these days, so there is one to stop at.
                tabIndex: d.date === /** @type {Day} */ (stop).date ? '0' : '-1'
            };
        });
    }

    /**
     * D222 (SHOW-211): the day chosen in the week, for its panel: its date, its counts, its short
     * rooms with their times (the same plan the counts come from, D83), and any special day's name.
     */
    get chosenDay() {
        const day = this.chosen && this.weekDays.find((d) => d.date === this.chosen);
        if (!day) return null;
        const words = this.input.data?.words;
        const title = fullDate(day.date);
        // A day not loaded yet, or one the rules can't plan, says so in its counts: no "No rooms under." as if it were known.
        const known = Boolean(heldDay(this.input.data, day.date).plan);
        return {
            date: day.date,
            title,
            kind: day.facts.map((f) => f.text).join(', '),
            special: day.special,
            rooms: this.roomsUnder(day.date).map((r) => ({ key: r.id, name: r.name, time: r.time })),
            roomsLabel: `${Word('rooms', words)} ${word('under', words)}`,
            none: known ? `No ${word('rooms', words)} ${word('under', words)}.` : '',
            closeLabel: `Close ${title}`
        };
    }

    get emptyNote() {
        return `Choose a day to see its ${word('rooms', this.input.data?.words)} ${word('under', this.input.data?.words)}.`;
    }

    get panelClass() {
        return `kv-panel week-panel${this.chosenDay ? ' kv-panel-open' : ''}`;
    }

    get panelLabel() {
        const day = this.chosenDay;
        return day ? `${day.title}: details` : "A day's details";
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

    /**
     * D222: a week's day chosen (a click, or Enter on it): its short rooms go in the panel, focus on its title.
     * @param {{ currentTarget: { dataset: { date: DateText } } }} event a day's button (data-date)
     */
    chooseDay(event) {
        const date = event.currentTarget.dataset.date;
        if (date === this.chosen) {
            // Chosen already: focus goes to its panel's title again, drawn as it is.
            /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.kv-panel-title'))?.focus();
            return;
        }
        this.chosen = date;
        this.focusDate = date;
        this.focusPanel = '.kv-panel-title';
    }

    /** SHOW-180: the panel's Close, or Escape in it: focus back on the day it was. */
    closeDay() {
        const date = this.chosen;
        this.chosen = null;
        this.focusPanel = `.week .day[data-date="${date}"]`;
    }

    /** @param {KeyboardEvent} event */
    panelKey(event) {
        if (event.key !== 'Escape' || !this.chosen) return;
        event.preventDefault();
        this.closeDay();
    }

    /** @param {{ currentTarget: { dataset: { date: DateText } } }} event a day's button in the month, or the panel's "Open this day" (data-date) */
    openDay(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }
}
