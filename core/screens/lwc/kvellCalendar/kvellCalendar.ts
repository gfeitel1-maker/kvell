import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';
import { specialDaysOn, dayStatus, onRulesBack, cycleWeeks, weekOfCycle } from 'c/kvellRules';
import { addDays, weekdayOf, longDate, clockSpan } from 'c/kvellDateTime';
import { heldDay, holdsAll } from 'c/coverageHeld';
import { spoken, daySummary } from 'c/kvellGrid';
import { placesById, placeName, inPlaceOrder } from 'c/coveragePlaces';
import { word, Word, count } from 'c/kvellWords';
import { plannedAway, NOT_AVAILABLE } from 'c/kvellWhere';
import type { Records, Id, DateText, TimeText, Stretch, DayPlan } from 'kvell/types';

// Looked up by a key's name (moveAmong): no key is named like something every object has (constructor),
// so only the four arrows find a move.
const MOVES: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
// Up and Down move a day too, so the week stacked on a phone (SHOW-169) moves as it reads.
const WEEK_MOVES: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 };
// D251 (SHOW-211): how many short rooms a week's day lists, and how many people out, before "+N more", so a
// center with 10 to 30 rooms reads calmly; everything is in the day's spoken name.
const SHORT_SHOWN = 6;
const OUT_SHOWN = 4;

/** The teachers scheduled on a day's plan and out for some of it, as its counts count them (daySummary). */
function absentOn(plan: { readonly teachers: readonly { readonly teacherId: Id, readonly scheduled?: boolean, readonly segments: readonly { readonly place: string }[] }[] }): Id[] {
    return plan.teachers.filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent')).map((t) => t.teacherId);
}

/** A person's name as Kvell says it. */
function personName(data: Records | undefined, id: Id) {
    return (data?.teachers ?? []).find((t) => t.id === id)?.name?.trim() || 'Someone with no name';
}

/** Rooms and special programs counted together: "10 rooms", "1 special program", "2 rooms and 1 special program". */
function placesCounted(rooms: number, programs: number, words: Records['words']) {
    if (!programs) return count(rooms, 'room', words);
    return rooms ? `${count(rooms, 'room', words)} and ${count(programs, 'program', words)}` : count(programs, 'program', words);
}

/** A week's day said in full, as its spoken name starts: "Mon, Dec 21, Today". */
function longDay(tile: { date: DateText, today?: boolean }) {
    return `${longDate(tile.date)}${tile.today ? ', Today' : ''}`;
}

export type Input = { data: Records | undefined, today: DateText | undefined, date: DateText | undefined, kind: 'week' | 'month' };

/** the round-up, or its empty view before there are records */
export type View = ReturnType<typeof roundUp>;

export type Line = { key: string, text: string };

/** a week's tile or a month's cell */
export type Day = { date: DateText, number: string, className: string, label: string, facts: Line[], today?: boolean };

/**
 * Coverage's Week and Month views (D58, D90): the week or the month holding `date`, each day in words (how
 * many are out, which rooms are short or "Fully staffed", special days named), so no legend is needed (D55).
 * D251: no day is striped; a short day says so in words, and choosing a day of either opens it on
 * Coverage's Day view (the frame gives it "‹ Week of …" or "‹ December 2026" back, D222). Coverage's own
 * arrows and Today move `date` (SHOW-41).
 *
 * A day with a special program running (D106) says so ("1 special program"); a closed day with one is
 * no longer just "Closed": "Closed day", the program counted and, when it is short, the program listed as
 * a room short is (SHOW-119).
 *
 * D251 (SHOW-211): the week is one column a day across the full width, with a line for the whole week
 * above them; each open day says its date and short count, its short rooms with their times, and who is
 * out; a closed day is a thin grey column saying "Closed".
 *
 * Inputs: `data`, `today`, `date` (the date Coverage shows; today when not given), `view` ('week',
 * the default, or 'month'). Events: `openday` { date }; `needdata` { date, to } with the first and
 * last date worked out when the records held don't cover them all (the frame passes it on), once each.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellCalendar extends LightningElement {
    @api assignmentDays?: Record<string, { missing: string[], out: string[] }>;

    view: View = emptyView();
    input: Input = { data: undefined, today: undefined, date: undefined, kind: 'week' };
    asked = '';
    focusDate: DateText | null = null; // the week's or the month's one Tab stop (roving), once the admin has moved it
    focusAfter = false;
    declare stopRulesBack: (() => boolean) | undefined;

    @api
    get data() {
        return this.input.data;
    }
    set data(value: Records | undefined) {
        this.change({ data: value });
    }

    @api
    get today() {
        return this.input.today;
    }
    set today(value: DateText | undefined) {
        this.change({ today: value });
    }

    /** The date Coverage shows: the week or month holding it is drawn. */
    @api
    get date() {
        return this.input.date;
    }
    set date(value: DateText | undefined) {
        this.focusDate = null;
        this.change({ date: value });
    }

    /** 'week' or 'month'. */
    @api
    get kind() {
        return this.input.kind;
    }
    set kind(value: string | undefined) {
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

    change(changes: Partial<Input>) {
        this.input = { ...this.input, ...changes };
        const { data, today } = this.input;
        const date = this.input.date || today;
        const monday: (d: DateText) => DateText = (d) => addDays(d, 1 - weekdayOf(d));
        const months: (d: DateText) => number = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
        const weeks = date && today ? Math.round((Date.parse(monday(date)) - Date.parse(monday(today))) / (7 * 86400000)) : 0;
        // Assignment departments supply their own counts. Only calendar geometry is needed here.
        this.view = roundUp({ data: this.assignmentDays ? { words: data?.words } : data, today, calendar: true, weeks, months: date && today ? months(date) - months(today) : 0 });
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
            ((this.template as ShadowRoot).querySelector(`.week button[tabindex="0"], .month button[tabindex="0"]`) as HTMLElement | null)?.focus();
        }
        const shown = this.view.shown;
        const range = this.input.data?.range;
        if (!shown || !range || holdsAll(range, shown.from, shown.to)) return;
        const key = `${shown.from}|${shown.to}`;
        if (key === this.asked) return;
        this.asked = key;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: shown.from, to: shown.to } }));
    }

    /** The one Tab stop among days: the one moved to, else the date shown, else today, else the first (U18). */
    stopIn(days: readonly Day[]): Day | undefined {
        return days.find((d) => d.date === this.focusDate) ?? days.find((d) => d.date === this.input.date) ?? days.find((d) => d.today) ?? days[0];
    }

    /** A day before today is past: its date is quiet, so the days still to come stand out (U18). */
    pastClass(d: Day): string {
        // Drawn only with today (hasData).
        return d.date < (this.input.today as DateText) ? ' past' : '';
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
        /**
         * the rows already marked
         */
        const marked: Set<number> = new Set();
        return this.view.month.days.map((d, i) => {
            const assigned = this.assignmentDays?.[d.date];
            const text = assigned ? (assigned.missing.length ? assigned.missing.length + ' short' : 'Fully staffed') : 'Closed';
            const day = this.assignmentDays && d.number ? {
                ...d, label: longDate(d.date) + ', ' + text,
                className: 'cell kv-focus' + (assigned ? '' : ' kv-mark-closed'),
                facts: [{ key: 'status', text }]
            } : d.number ? this.withPrograms(d) : d;
            const week = weeks > 1 && d.number && d.date ? weekOfCycle(center, d.date) : null;
            const first = week !== null && !marked.has(Math.floor(i / 7));
            if (first) marked.add(Math.floor(i / 7));
            // Read only inside the map over these days, so there is one to stop at.
            return {
                ...day,
                className: d.number ? `${day.className}${this.pastClass(d)}` : d.className,
                // D251: a short day's count in the ink's weight, so it is found by its words, never a stripe.
                facts: day.facts.map((f) => ({ ...f, className: `cell-fact${/ short$/.test(f.text) ? ' cell-fact_short' : ''}` })),
                disabled: Boolean(this.assignmentDays && !assigned),
                tabIndex: d.date === (stop as Day).date ? '0' : '-1',
                week: first ? `Week ${week}` : '',
                label: week === null ? day.label : `${day.label}. Week ${week} of ${weeks}`
            };
        });
    }

    /**
     * D251 (SHOW-211): the week's days, one column each across the full width, Monday to Sunday. An open day
     * (or a closed day with special programs running, R30) says, top to bottom: its date and one line in words
     * ("Mon 21 · 10 rooms short", "Fully staffed"); its short rooms (and programs) by name with when they are short,
     * stretches next to each other joined ("Acorns 8–9 AM, 3–4 PM"), the first SHORT_SHOWN then "+N more"; and who
     * is out ("Out: Kit Marrowfield, Lou Nettlecomb", "No one out"). A closed day is a thin grey column saying
     * "Closed". Words and numbers only: no stripes, no marks (the words carry short, never colour alone). Each day
     * is one button opening it on Coverage's Day view, named with everything it says; the week stays one Tab stop
     * with the arrows moving among its days (U18).
     */
    get weekDays() {
        const days = this.view.week;
        const stop = this.stopIn(days);
        return days.map((tile) => {
            const d = this.weekDay(tile);
            return {
                ...d,
                disabled: Boolean(this.assignmentDays && !this.assignmentDays[tile.date]),
                className: `day kv-card kv-focus${d.short ? ' day_short' : ''}${d.thin ? ' day_closed' : ''}${tile.className.includes('kv-mark-closed') ? ' kv-mark-closed' : ''}${this.pastClass(tile)}`,
                nameClass: `day-name${tile.today ? ' kv-today-name' : ''}`,
                // The date and its line on one line, " · " between; a thin closed day has "Closed" under its date.
                lineShown: d.thin ? d.line : ` · ${d.line}`,
                // Read only inside the map over these days, so there is one to stop at.
                tabIndex: tile.date === (stop as Day).date ? '0' : '-1'
            };
        });
    }

    /**
     * SHOW-211: the columns' widths, an open day sharing the width, a closed one thin; on a phone they stack (CSS).
     */
    get weekStyle() {
        return `--week-columns: ${this.weekDays.map((d) => (d.thin ? 'var(--week-closed)' : 'minmax(0, 1fr)')).join(' ')}`;
    }

    /**
     * D251 (SHOW-211): one line above the columns for the whole week: "Short on 5 of 5 days · 2 people out this
     * week", counting the days with anything running that are planned (open, or closed with a special program), and
     * each person out on any day of it once.
     */
    get weekSummary() {
        if (this.assignmentDays) {
            const days = this.view.week.flatMap(tile => this.assignmentDays?.[tile.date] ?? []);
            return 'Short on ' + days.filter(d => d.missing.length).length + ' of ' + days.length + ' days';
        }
        const { data } = this.input;
        let running = 0;
        let short = 0;
        const out: Set<Id> = new Set();
        for (const tile of this.view.week) {
            const { plan } = heldDay(data, tile.date);
            if (!plan) continue;
            const closed = dayStatus(plan) !== 'open';
            const places = closed ? plan.rooms.filter((r) => r.kind === 'program') : plan.rooms;
            if (closed && !places.length) continue;
            running += 1;
            if (places.some((r) => r.under.length)) short += 1;
            for (const t of absentOn(plan)) out.add(t);
        }
        const people = out.size === 0 ? 'No one out this week' : `${out.size} ${out.size === 1 ? 'person' : 'people'} out this week`;
        if (!running) return people;
        const days = short ? `Short on ${short} of ${running} ${running === 1 ? 'day' : 'days'}` : 'Fully staffed this week';
        return `${days} · ${people}`;
    }

    /**
     * One day of the week as D251 sets it out, from the round-up's tile (its date, name, special day and spoken
     * label) and the day's plan (the same plan its counts come from, D83).
     */
    weekDay(tile: Day & { name?: string, special?: string }) {
        const { data } = this.input;
        const words = data?.words;
        const head = `${tile.name} ${tile.number}`;
        const closedWell = tile.className.includes('kv-mark-closed');
        const base = { key: tile.date, date: tile.date, head, special: tile.special ?? '', rooms: [] as Line[], more: '', out: '', away: '', short: false, thin: false };
        if (this.assignmentDays) {
            const day = this.assignmentDays[tile.date];
            const line = day ? (day.missing.length ? day.missing.length + ' short' : 'Fully staffed') : 'Closed';
            const out = day?.out.length ? 'Out: ' + day.out.join(', ') : '';
            const rooms = day ? day.missing.map((text, i) => ({ key: String(i), text })) : [];
            return { ...base, rooms, line, out, thin: !day, short: Boolean(rooms.length),
                label: [longDay(tile), line, ...day?.missing ?? [], out].filter(Boolean).join(', ') };
        }
        const { plan } = heldDay(data, tile.date);
        if (!plan) {
            // Not loaded yet, or one the rules can't plan: the tile's own words.
            const line = tile.facts.map((f) => f.text).join(' · ');
            return { ...base, line, label: tile.label };
        }
        const closed = dayStatus(plan) !== 'open';
        const programs = plan.rooms.filter((r) => r.kind === 'program');
        if (closed && !programs.length) {
            return { ...base, thin: closedWell, line: 'Closed', label: `${longDay(tile)}: ${Word('closedDay', words)}${tile.special ? `. ${tile.special}` : ''}. Open this day` };
        }
        const under = this.roomsUnder(tile.date);
        const leadCheck = data?.center?.leadRequired === true;
        const summary = daySummary(plan);
        const noLead = leadCheck && !closed ? summary.roomsNoLead : 0;
        const unknown = closed ? 0 : summary.roomsUnknown;
        const shortPrograms = under.filter((r) => r.program).length;
        const said: string[] = [];
        if (closed) said.push(Word('closedDay', words));
        if (under.length) said.push(`${placesCounted(under.length - shortPrograms, shortPrograms, words)} short`);
        else if (unknown) said.push(`Needs ? in ${count(unknown, 'room', words)}`);
        if (noLead) said.push(`${noLead} with no ${word('lead', words)}`);
        // A closed day with programs running all covered says how many run, then "Fully staffed" as an open day does.
        if (closed && !under.length) said.push(count(programs.length, 'program', words), 'Fully staffed');
        else if (!said.length) said.push('Fully staffed');
        // The programs running, said once: only when some aren't already named as short.
        else if (programs.length > shortPrograms && !closed) said.push(count(programs.length, 'program', words));
        const named = (ids: Iterable<Id>) => [...ids].map((id) => personName(data, id)).sort((a, b) => a.localeCompare(b));
        const few = (names: string[]) => `${names.slice(0, OUT_SHOWN).join(', ')}${names.length > OUT_SHOWN ? `, +${names.length - OUT_SHOWN} more` : ''}`;
        const absent = named(absentOn(plan));
        const out = absent.length ? `Out: ${few(absent)}` : 'No one out';
        // SHOW-825: who is planned that day while they aren't available (R61), on a line of its own, only when someone is.
        const notAvailable = named(new Set(plannedAway(plan, data as Records).map((p) => p.teacherId)));
        const away = notAvailable.length ? `${NOT_AVAILABLE}: ${few(notAvailable)}` : '';
        const extra = under.length - SHORT_SHOWN;
        const rooms = (extra > 0 ? under.slice(0, SHORT_SHOWN) : under).map((r) => ({ key: r.id, text: `${r.name} ${r.times.map((t) => clockSpan(t.start, t.end)).join(', ')}` }));
        const heard = under.length ? `. Short: ${under.map((r) => `${r.name}, ${r.times.map((t) => spoken(t.start, t.end)).join(' and ')}`).join('; ')}` : '';
        const label = `${longDay(tile)}: ${said.join(', ')}${heard}. ${absent.length ? `Out: ${absent.join(', ')}` : 'No one out'}${away ? `. ${NOT_AVAILABLE}: ${notAvailable.join(', ')}` : ''}${tile.special ? `. ${tile.special}` : ''}. Open this day`;
        return { ...base, line: said.join(' · '), rooms, more: extra > 0 ? `+${extra} more` : '', out, away, short: under.length > 0, label };
    }

    /**
     * The places short on a date, in the board's order (R35), the special programs after the rooms (and on a closed
     * day only the programs running, R30), each with its stretches short, stretches next to each other joined.
     * Planned by the shared rules, the same plan the day's counts come from, so the list and its count agree (D83).
     */
    roomsUnder(date: DateText): { id: Id, name: string, program: boolean, times: { start: TimeText, end: TimeText }[] }[] {
        const { data } = this.input;
        const { plan } = heldDay(data, date);
        if (!plan) return [];
        const closed = dayStatus(plan) !== 'open';
        return inPlaceOrder(plan.rooms, placesById(data))
            .filter((r) => r.under.length && (!closed || r.kind === 'program'))
            .map((r) => {
                const times = r.under.reduce((joined: Stretch[], s) => {
                    const last = joined[joined.length - 1];
                    if (last && last.end === s.start) last.end = s.end;
                    else joined.push({ start: s.start, end: s.end });
                    return joined;
                }, [] as Stretch[]);
                return { id: r.roomId, name: placeName(data, r.roomId), program: r.kind === 'program', times };
            });
    }

    /**
     * SHOW-119: a month's cell with the special programs running on it. An open day adds "1 special program"
     * (its rooms' count already holds a program short, R27) before any special day's name; a closed day with
     * programs (R30) says how many programs, and how many are short ("1 short"), on the closed well (D251: no
     * stripe; the words say it). A day not loaded, or with none, is as it was.
     */
    withPrograms<D extends Day>(day: D): D {
        const { data } = this.input;
        const { plan } = heldDay(data, day.date);
        if (!plan) return day;
        const programs = plan.rooms.filter((r) => r.kind === 'program');
        if (!programs.length) return day;
        // A day is planned only with its records (heldDay), so they are here past `plan`.
        const words = (data as Records).words;
        const counted = count(programs.length, 'program', words);
        const line: (text: string, i: number) => Line = (text, i) => ({ key: `p${i}`, text });
        if (dayStatus(plan) === 'open') {
            // A special day's name is the cell's last line, so the programs go before it.
            const at = specialDaysOn((data as Records).center?.specialDays, day.date).length ? day.facts.length - 1 : day.facts.length;
            const facts = [...day.facts.slice(0, at), line(counted, 0), ...day.facts.slice(at)];
            const [head, ...rest] = day.label.split('. ');
            return { ...day, facts, label: [`${head}. ${counted}`, ...rest].join('. ') };
        }
        const short = programs.filter((r) => r.under.length).length;
        const facts = [counted, short ? `${short} short` : '', ...day.facts.map((f) => f.text)].filter(Boolean).map(line);
        const status = short ? `${short} ${word('under', words)}` : 'Fully staffed';
        // The label keeps the date and "closed day" it starts with, then the programs, then any special day's name.
        const [head, ...rest] = day.label.split('. ');
        return { ...day, facts, label: [`${head}. ${counted}, ${status}`, ...rest].join('. ') };
    }

    /** Arrow keys move a day (in the month also a week), Home and End to the first and last day. */
    moveInWeek(event: KeyboardEvent & { target: { dataset?: { date?: DateText } } }) {
        this.moveAmong(event, this.view.week.map((d) => d.date), WEEK_MOVES);
    }

    moveInMonth(event: KeyboardEvent & { target: { dataset?: { date?: DateText } } }) {
        this.moveAmong(event, this.view.month.days.filter((d) => d.number).map((d) => d.date), MOVES);
    }

    /**
     * @param event a key on a day's button (data-date)
     */
    moveAmong(event: KeyboardEvent & { target: { dataset?: { date?: DateText } } }, days: DateText[], moves: Record<string, number>) {
        const at = event.target.dataset?.date;
        // A key off a day (no date) is in none of them, so it stops here.
        if (!days.includes(at as DateText)) return;
        let next;
        // Past the check above, `at` is one of the days.
        if (moves[event.key]) next = addDays(at as DateText, moves[event.key]);
        else if (event.key === 'Home') next = days[0];
        else if (event.key === 'End') next = days[days.length - 1];
        else return;
        event.preventDefault();
        if (this.assignmentDays && moves[event.key]) {
            while (days.includes(next) && !this.assignmentDays[next]) next = addDays(next, moves[event.key]);
        }
        if (this.assignmentDays && event.key === 'Home') next = days.find(d => this.assignmentDays?.[d]);
        if (this.assignmentDays && event.key === 'End') next = [...days].reverse().find(d => this.assignmentDays?.[d]);
        if (!next || !days.includes(next)) return;
        this.focusDate = next;
        this.focusAfter = true;
    }

    /**
     * @param event a day's button in the week or the month (data-date): D251, it opens on Coverage's Day view
     */
    openDay(event: { currentTarget: { dataset: { date: DateText } } }) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }
}
