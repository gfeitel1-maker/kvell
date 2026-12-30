import { LightningElement, api } from 'lwc';
import { roundUp, emptyView, startPlace, startDay, weekPlace, weekCounts } from 'c/kvellRoundUp';
import { planText } from 'c/kvellPrintDay';
import { word, Word, Plural, count } from 'c/kvellWords';
import { onRulesBack, dayStatus } from 'c/kvellRules';
import { heldDay, holdsAll } from 'c/coverageHeld';
import { isProgram } from 'c/coveragePlaces';
import { closedDayText } from 'c/kvellGrid';
import { addDays, weekdayOf, shortDate, weekdayName, clock, clockSpan, toMinutes } from 'c/kvellDateTime';
import { tellBar } from 'c/kvellBar';
import { keepTabInside, keepFocusIn } from 'c/kvellKeepFocus';
import type { CoverageOpening, PlaceStretch, Records, Id, DateText } from 'kvell/types';

/** SETUP-94: mail and messages apps cut a link off at about this many characters, so a longer plan is copied instead. */
export const LINK_LIMIT = 2000;

/** SETUP-95: what a link carries when the plan itself was copied for pasting. */
export const PASTE_LINE = "Paste today's plan here.";

/** Opens the admin's mail or messages app at a link, once the long plan is copied (the tests stand in for it). */
export const openApp = {
    go(href: string) {
        window.location.assign(href);
    }
};

export type Input = { data: Records | undefined, today: DateText | undefined, now: string | null };

export type PlanWords = { subject: string, text: string };

export type KeptPlan = { data: Records | undefined, today: DateText | undefined, which: string, words: PlanWords | null };

export type Start = ReturnType<typeof startPlace>;

export type Week = ReturnType<typeof weekPlace>;

type Opening = CoverageOpening & { detail?: string };

export type AssignmentWeek = {
    data: Records, today: DateText, blocked: boolean,
    days: { date: DateText, name: string, line: string, chosen: boolean, missing: string[], absent: string[], checks?: string[], openings?: Opening[] }[],
    plan: { all: string, summary: string }
};

export type WeekStrip = {
    today: DateText,
    days: Pick<AssignmentWeek['days'][number], 'date' | 'name' | 'line' | 'chosen' | 'missing' | 'checks'>[]
};

export type Counts = ReturnType<typeof weekCounts>;

/** one of the lists' pop-ups (D237, D256: 'out', who is out this week) */
export type Sheet = 'messages' | 'requests' | 'out';

export type BarAction = import('c/kvellBar').BarAction;

/**
 * This week (SHOW-630): choose an open day, then open any of its staffing gaps.
 * The first start time groups the people needed across distinct rooms and programs.
 * Later intervals, the chosen day's print and sharing controls (SHOW-644) and
 * the four weekly counts (SHOW-634) follow. Time off, Messages and Requests open
 * their lists here (SHOW-632, SHOW-643). Coverage opens the week.
 *
 * Inputs: `data` (the rules input with its `range`), `today`, `now` (the center's clock, "09:30", or null),
 * `phone`, `saved` (the answer to a change sent with a token, for the stand-in and the two lists), `locations`.
 * Events: `openday` { date, roomId?, start?, end?, view? }: a room short opens its pop-up over This week at its
 * selected gap (start, end) on the chosen day (the frame draws it, SHOW-70); Coverage's count opens
 * the week on Coverage's Week (view 'week'); a day named in a list's note opens on Coverage. `navigate`
 * { screen, teacherId?, startTab? }: Time off's pop-up opens Time off's absences, Requests' its New list, a person's week opens
 * `teacher`, a list's own links their screens. `daychange`: another day or week chosen (ACT-16: what the
 * room's pop-up said goes). `needdata` { date, to }: a week moved to that isn't held, or
 * dates a list asks for. `save` { change }: the stand-in's and the lists' changes, passed on.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellHome extends LightningElement {
    view: ReturnType<typeof roundUp> = emptyView();
    start: Start = emptyStart();
    week: Week = emptyWeek();
    lastOpening?: PlaceStretch;
    counts: Counts = emptyCounts();
    picked: DateText | null = null; // SHOW-641: the day the admin chose; null is the start day (today, or the next open day)
    weekFrom: DateText | null = null; // SHOW-641: the Monday of the week moved to with the arrows; null is the start day's
    focusDate: DateText | null = null; // SHOW-641: the days' one Tab stop (roving), once the admin has moved it with the arrows
    moveFocusToDay = false; // the Tab stop takes focus once drawn
    shown: DateText | null = null; // the chosen day as worked out: the day the rooms short, the counts and the plan are for
    asked = ''; // the week whose records were last asked for (needdata), once each
    input: Input = { data: undefined, today: undefined, now: null };
    // A director-led roster supplies its day summaries without running classroom counts.
    roster?: AssignmentWeek;
    focusDay = this.describeOpenings([]);
    @api
    get assignmentWeek() { return this.roster; }
    set assignmentWeek(value: AssignmentWeek | undefined) {
        this.roster = value;
        if (!value) return;
        const { data, days, today } = value;
        const selected = days.find(d => d.chosen);
        if (!selected) return;
        this.input = { data, today, now: null };
        this.shown = selected.date;
        const out = (data.teachers ?? []).flatMap(t => {
            const dates = days.filter(d => d.absent.includes(t.id)).map(d => ({
                date: d.date, when: d.name, detail: 'All day', allDay: true
            }));
            return dates.length ? [{ id: 'out-' + t.id, teacherId: t.id, name: t.name ?? '', initials: '', label: t.name ?? '', days: dates }] : [];
        });
        this.week = { ...emptyWeek(), out, hasOut: !!out.length, from: days[0].date,
            to: days[days.length - 1].date, chosen: selected.date, roomsShort: new Set(days.flatMap(d => d.missing)).size };
        const short = (data.rooms ?? []).filter(r => selected.missing.includes(r.id)).map(r => ({
            id: r.id, name: r.name ?? '', className: 'room kv-card kv-focus', label: r.name + ', short on coverage',
            start: data.center?.openTime ?? '', end: data.center?.closeTime ?? ''
        }));
        this.start = { ...emptyStart(), open: true, short, title: Word('rooms', data.words) + ' short on ' + selected.name,
            calm: 'Every ' + word('room', data.words) + ' has someone assigned.' };
        this.focusDay = this.describeOpenings(selected.openings ?? short.map(r => ({ roomId: r.id, start: r.start, end: r.end, short: 1 })));
        const drafts = (data.messages ?? []).filter(m => m.status === 'draft').length;
        const requestsWaiting = (data.requests ?? []).filter(r => r.status === 'new').length;
        this.counts = weekCounts({ data, week: this.week, view: { drafts, requestsWaiting, failed: 0 } });
    }
    get planOptions() {
        const value = this.roster;
        if (!value) return this.view.plan;
        const data = value.data;
        return { defaultChoice: 'all', disabled: value.blocked, choices: [
            { label: 'All ' + word('rooms', data.words), value: 'all', note: 'Assignments by ' + word('room', data.words) + '.' },
            { label: 'Daily summary', value: 'summary', note: 'The day on one page.' }
        ] };
    }
    @api queueWeek?: WeekStrip;
    get assignmentDays() { return this.queueWeek?.days ?? this.roster?.days; }
    get plannedDays() {
        if (!this.assignmentDays) return this.week.days;
        return this.assignmentDays.map(({ date, name, line, chosen, missing }) => ({
            date, name, line, short: new Set(missing).size, closed: false, current: String(chosen), label: `${name}, ${line}`,
            className: `day kv-target kv-focus${chosen ? ' kv-selected' : ''}`, nameClass: date === (this.queueWeek?.today ?? this.input.today) ? 'day-name kv-today-name kv-small-strong' : 'day-name kv-small-strong',
            facts: [{ key: 'staff', text: line, className: '' }]
        }));
    }
    @api phone = false;
    /**
     * passed on to the stand-in, which reads it
     */
    @api saved: unknown;
    @api locations: unknown[] = []; // every location the admin can open (the frame passes it to every screen)
    planStatus = '';
    planFailed = ''; // the plan's status while it says a failure (SHOW-190)
    fallback = '';
    printing = false; // the daily plan is drawn, to print once it has rendered
    planChoice: string | null = null; // which plan, as chosen (SETUP-94); null is the default: All rooms
    planKept: { last: KeptPlan | null } = { last: null }; // the plan's text, kept while the records, the day and the choice stay the same
    toPrint = false;
    declare stopRulesBack: (() => boolean) | undefined;
    personId: Id | null = null; // SHOW-633: the person whose pop-up is open
    sheet: Sheet | null = null; // D237: the list whose pop-up is open, Messages' or Requests'
    sheetActions: BarAction[] = []; // D237: the main action of the list in the pop-up (To send's Email N), drawn in its head
    focusAfter: string | null = null; // what takes focus once drawn: 'person' or 'sheet' (a pop-up's title), 'tile:' and a count's key, or 'key:' and a pop-up action's key
    dialogSaid = false; // SHOW-633: whether the frame was last told a person's pop-up is open
    focusedRoom: Id | null = null; // SHOW-70: the room short that has focus, so focus can go to the row's title if it stops being short
    afterPrint = () => {
        this.printing = false;
        this.tellPrinting(false);
    };

    /** D248, PRINT-5: the frame is told while the plan is drawn to print, so its own line heading a printed screen stays off it. */
    tellPrinting(on: boolean) {
        this.dispatchEvent(new CustomEvent('printplan', { detail: { on } }));
    }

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

    /** The center's clock ("09:30"), so a gap that is over isn't counted or listed, on a day or in the week's count (SHOW-631, D289). */
    @api
    get now() {
        return this.input.now;
    }
    set now(value: string | null | undefined) {
        // Only the minute matters; drawn again only when it changes.
        if ((value ?? null) !== this.input.now) this.change({ now: value ?? null });
    }

    change(changes: Partial<Input>) {
        if (this.roster) return;
        this.input = { ...this.input, ...changes };
        const { data, today, now } = this.input;
        if (!data || !today) {
            this.view = emptyView();
            this.start = emptyStart();
            this.focusDay = this.describeOpenings([]);
            this.week = emptyWeek();
            this.counts = emptyCounts();
            this.shown = null;
            return;
        }
        // SHOW-640, SHOW-641: the start day's week and the start day, until the admin chooses or moves.
        const begin = startDay(data, today);
        const week = this.weekFrom ?? mondayOf(this.picked ?? begin);
        const wanted = this.picked ?? (week === mondayOf(begin) ? begin : null);
        this.week = weekPlace({ data, today, week, chosen: wanted, now });
        // A week closed throughout has no day chosen: its Monday stands for it, closed, so nothing shows.
        const day = this.week.chosen ?? week;
        this.shown = this.week.chosen;
        this.view = roundUp({ data, today: day });
        this.start = startPlace({ data, today: day, from: today, now: day === today ? now : null });
        this.counts = weekCounts({ data, week: this.week, view: this.view });
        const plan = heldDay(data, day).plan;
        // The engine splits under when the quantity changes. The grid's problem
        // stretches combine adjacent quantities, which would overstate the first need.
        const openings = this.start.short.flatMap(({ id }) => {
            const room = plan?.rooms.find(r => r.roomId === id);
            return (room?.under ?? []).filter(gap => day !== today || !now || toMinutes(gap.end) > toMinutes(now)).map(gap => {
                const names = plan?.teachers.filter(t => t.homeRoomId === id && t.segments.some(s =>
                    s.place === 'absent' && s.start < gap.end && s.end > gap.start
                )).map(t => data.teachers?.find(person => person.id === t.teacherId)?.name).filter(Boolean);
                return { roomId: id, ...gap, detail: names?.length ? names.join(' & ') + ' out' : '' };
            });
        });
        this.focusDay = this.describeOpenings(openings);
    }

    describeOpenings(openings: Opening[]) {
        const normalized = (time: string) => time ? String(Number(time.slice(0, 2)) % 24).padStart(2, '0') + time.slice(2) : '';
        const names = new Map(this.start.short.map(r => [r.id, r.name]));
        const rows = openings.filter(o => o.short > 0 && names.has(o.roomId))
            .sort((a, b) => a.start.localeCompare(b.start))
            .map(({ roomId: id, start, end, short, detail }) => {
                const name = names.get(id);
                // Overnight shifts keep their extended hours for the placement board.
                const nextDay = end >= '24:00' ? ' next day' : '';
                const range = clockSpan(normalized(start), normalized(end)) + nextDay || 'All day';
                const finish = end === '12:00' ? 'noon' : clock(normalized(end)).replace(':00', '');
                const until = finish ? `${short} needed until ${finish}${nextDay}` : `${short} needed`;
                return { id, start, end, short, name, key: JSON.stringify([id, start, end]), range,
                    detail: detail || '', until, label: `Find cover for ${name}, ${range}, ${short} needed` };
            });
        const first = rows[0]?.start;
        const initial = rows.filter(r => r.start === first);
        const later = rows.slice(initial.length).map(row => row.short > 1
            ? { ...row, detail: [row.detail, row.short + ' needed'].filter(Boolean).join(' · ') } : row);
        const [time, period] = first ? clock(normalized(first)).replace(':00', '').split(' ') : ['All day', ''];
        const total = initial.reduce((n, r) => n + r.short, 0);
        const locations = new Set(initial.map(r => r.id));
        const programs = [...locations].filter(id => isProgram(this.input.data, id)).length;
        const places = [locations.size > programs && count(locations.size - programs, 'room', this.words),
            programs && count(programs, 'program', this.words)].filter(Boolean).join(' and ');
        const day = this.shown && this.shown !== this.input.today ? weekdayName(this.shown) : 'today';
        return { initial, later, hasLater: !!later.length, time, period,
            headline: `${total} needed in ${places}`, laterTitle: `Later ${day}` };
    }

    get words() {
        return this.input.data?.words;
    }

    /**
     * SHOW-640, SHOW-642: which day is shown when it isn't today because today is closed ("Not open today ·
     * showing Mon, Dec 21"), or that the week moved to is closed throughout; '' otherwise.
     */
    get weekNote() {
        if (this.roster) return this.roster.blocked ? 'Check availability before sharing.' : '';
        const { data, today } = this.input;
        if (!data || !today) return '';
        if (!this.shown) return `Not open ${this.week.label}.`;
        const plan = heldDay(data, today).plan;
        if (this.shown === today || !plan || dayStatus(plan) !== 'closed') return '';
        return `${closedDayText(data, today, today).replace(/\.$/, '')} · showing ${shortDate(this.shown, today)}`;
    }

    /** ACT-2, SHOW-121: the chosen day loading, not plannable, or running only special programs: one line about it. */
    get dayNote() {
        return this.shown ? this.view.todayNote : '';
    }

    /** SHOW-641: the week's name for a screen reader, its dates. */
    get weekName() {
        return `Week of ${this.assignmentDays?.[0]?.name ?? this.week.label}`;
    }

    /**
     * D218, SHOW-741: the week in the frame's top bar: its dates between the arrows, and Today while the week
     * shown isn't the start day's (today's, or the next open day's when today is closed, SHOW-640).
     */
    get bar(): import('c/kvellBar').Bar {
        const { data, today } = this.input as { data: Records, today: DateText };
        const begin = startDay(data, today);
        const back = begin === today ? "Back to today's week" : `Back to the week of ${shortDate(begin, today)}`;
        return { dates: { label: this.week.label, previous: 'Previous week', next: 'Next week', group: 'Choose a week', today: back, away: this.week.from !== mondayOf(begin) } };
    }

    /**
     * The top bar's arrows move the week, its first day that opens chosen (SHOW-641); Today goes back to
     * the start day's week with the start day chosen (D214, SHOW-646).
     */
    @api
    barAction(key: string) {
        if (key === 'previous') this.moveWeek(-7);
        else if (key === 'next') this.moveWeek(7);
        else if (key === 'today') {
            this.focusDate = null;
            this.weekFrom = null;
            this.picked = null;
            this.change({});
            this.dayChanged();
        }
    }

    get selectedChecks() {
        return this.assignmentDays?.find(day => day.chosen)?.checks?.join(', ');
    }

    checkSummary(date: DateText, short: number) {
        const count = this.assignmentDays?.find(day => day.date === date)?.checks?.length;
        if (count) return (short ? short + ' short · ' : '') + count + ' to check';
        return undefined;
    }

    /**
     * SHOW-641: the week's days, one Tab stop among them (U18): the day the arrows moved to, else the chosen
     * day, else the first that can be chosen. A closed day is no button, so it is never the Tab stop.
     */
    get days() {
        const open = this.plannedDays.filter((d) => !d.closed).map((d) => d.date);
        const chosen = this.assignmentDays?.find((d) => d.chosen)?.date ?? this.week.chosen;
        const stop = open.includes(this.focusDate as DateText) ? this.focusDate : open.includes(chosen as DateText) ? chosen : open[0];
        return this.plannedDays.map((d) => ({ ...d, nameClass: this.assignmentDays ? d.nameClass : d.nameClass + ' kv-small-strong', weekday: weekdayName(d.date).slice(0, 3),
            number: Number(d.date.slice(-2)), summary: this.checkSummary(d.date, d.short) ?? ( d.short ? `${d.short} short` :
                this.assignmentDays || d.facts[0]?.text === 'Fully staffed' ? 'Covered' : d.facts[0]?.text),
            tabIndex: d.date === stop ? '0' : '-1' }));
    }

    /**
     * SHOW-641: the arrow keys move between the days that can be chosen, Home and End to the first and last
     * (U18), as Coverage's Week; Enter or Space chooses one.
     * @param event a key on a day (data-date)
     */
    moveDay(event: KeyboardEvent & { target: { dataset?: { date?: DateText } } }) {
        const open = this.plannedDays.filter((d) => !d.closed).map((d) => d.date);
        const at = open.indexOf(event.target.dataset?.date as DateText);
        if (at < 0) return;
        const moves: Record<string, number> = { ArrowLeft: at - 1, ArrowUp: at - 1, ArrowRight: at + 1, ArrowDown: at + 1, Home: 0, End: open.length - 1 };
        if (!(event.key in moves)) return;
        event.preventDefault();
        const next = open[moves[event.key]];
        if (!next) return;
        this.focusDate = next;
        this.moveFocusToDay = true;
    }

    moveWeek(days: number) {
        this.focusDate = null;
        this.weekFrom = addDays(this.week.from, days);
        this.picked = null;
        this.change({});
        this.dayChanged();
    }

    /** ACT-16: the frame is told another day or week is chosen, so the saved line about a room's pop-up goes. */
    dayChanged() {
        this.dispatchEvent(new CustomEvent('daychange'));
    }

    /**
     * SHOW-641: another day chosen: the rooms short, the counts and the plan follow it; it doesn't leave the page.
     * @param event a day (data-date)
     */
    chooseDay(event: { currentTarget: { dataset: { date: DateText } } }) {
        if (this.assignmentDays) {
            this.focusDate = event.currentTarget.dataset.date;
            this.dispatchEvent(new CustomEvent('daychange', { detail: { date: event.currentTarget.dataset.date } }));
            return;
        }
        this.picked = event.currentTarget.dataset.date;
        this.focusDate = this.picked;
        this.weekFrom = null;
        this.change({});
        this.dayChanged();
    }

    // ---------- D237, SHOW-634: the four counts ----------

    /** Coverage's count: the week shown on Coverage's Week. */
    openCoverage() {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: this.shown ?? this.week.from, view: 'week' } }));
    }

    /**
     * D252, D256: the way on to the Time off screen from Requests' pop-up (its New list) or Time off's (its
     * Absences, where absences are recorded): the pop-up closes and the frame goes there.
     */
    openTimeOff() {
        const detail = { screen: 'leave', startTab: this.sheet === 'out' ? 'absences' : 'new' };
        this.leaveFor(new CustomEvent('navigate', { detail }));
    }

    /**
     * D252, D256: the link on to Time off in Requests' and Time off's pop-ups, named by the tab it opens, in the
     * center's words: "Open New requests", "Open Absences"; '' in Messages'.
     */
    get timeOffLink() {
        if (this.sheet === 'out') return `Open ${Plural('absence', this.words)}`;
        return this.sheet === 'requests' ? `Open New ${word('requests', this.words)}` : '';
    }

    /**
     * D256: Time off's pop-up is a short list of names, the person's pop-up's width on white; Messages' and
     * Requests' hold a screen's list, wider, on the page's grey (D237).
     */
    get sheetClass() {
        return `kv-card kv-surface kv-dialog${this.sheet === 'out' ? '' : ' kv-dialog_wide'}`;
    }

    get sheetBodyClass() {
        return `kv-dialog-body sheet-body${this.sheet === 'out' ? '' : ' sheet-list'}`;
    }

    get outOpen() {
        return this.sheet === 'out';
    }

    /** D256: Time off's pop-up with no one out in the week shown. */
    get noOneOut() {
        return `No one is ${word('absent', this.words)} ${this.week.label ? `${this.week.label}` : 'this week'}.`;
    }

    /**
     * Messages' or Requests' count: its list in a pop-up over This week (SHOW-643).
     * @param event a count (data-sheet)
     */
    openSheet(event: { currentTarget: { dataset: { sheet: Sheet } } }) {
        this.personId = null;
        this.sheet = event.currentTarget.dataset.sheet;
        this.sheetActions = [];
        this.focusAfter = 'sheet';
    }

    closeSheet() {
        const was = this.sheet;
        this.sheet = null;
        this.sheetActions = [];
        // Time off's pop-up comes from its count (data-count="timeOff").
        this.focusAfter = `tile:${was === 'out' ? 'timeOff' : was}`;
    }

    get messagesOpen() {
        return this.sheet === 'messages';
    }

    get requestsOpen() {
        return this.sheet === 'requests';
    }

    /** The open list's pop-up: its title and its Close's name, in the center's words. */
    get sheetView() {
        const words = this.words;
        const title = this.sheet === 'messages' ? `${Word('messages', words)} to send` : this.sheet === 'out' ? `${Word('absent', words)} this week` : `${Word('timeOff', words)} ${word('requests', words)} to approve`;
        return { title, closeLabel: `Close ${title.charAt(0).toLowerCase()}${title.slice(1)}` };
    }

    /** To send's main action (Email N), which its own screen draws in the top bar (D218), drawn in the pop-up's head. */
    takeSheetBar(event: CustomEvent<import('c/kvellBar').Bar>) {
        this.sheetActions = (event.detail?.actions ?? []).filter((a) => a.main);
    }

    /** The list in the open pop-up, To send's or Time off's own component. */
    get sheetList(): { barAction?: (key: string) => void, hasOpen?: boolean, putAwayOpen?: () => void } | null {
        const root = this.template as unknown as ShadowRoot;
        // The element is the child component's host, which carries its @api members (the casts).
        return (root.querySelector('[data-panel="sheet"] c-kvell-to-send, [data-panel="sheet"] c-kvell-leave') as unknown as { barAction?: (key: string) => void, hasOpen?: boolean, putAwayOpen?: () => void } | null);
    }

    /**
     * @param event one of those actions (data-key)
     */
    pressSheetAction(event: { currentTarget: { dataset: { key: string } } }) {
        this.sheetList?.barAction?.(event.currentTarget.dataset.key);
    }

    /**
     * To send asks for focus on its main action after a question from it is answered (Keep, Send all, MSG-15): in
     * the pop-up that is the action in its head, or its title once the action has gone.
     */
    focusSheetAction(event: CustomEvent<{ key: string }>) {
        // Once drawn: the action may be re-enabled only by the bar To send sends with it.
        this.focusAfter = `key:${event.detail?.key}`;
    }

    /** Messages' pop-up keeps its way on to To send itself. */
    openToSend() {
        this.leaveFor(new CustomEvent('navigate', { detail: { screen: 'tosend' } }));
    }

    /**
     * SHOW-826: their week, where the time is marked: the week This week shows, not always today's.
     * @param event a name under Not available in Time off's pop-up (data-teacher-id, data-week-of)
     */
    openAwayWeek(event: { currentTarget: { dataset: { teacherId: Id, weekOf: DateText } } }) {
        const { teacherId, weekOf } = event.currentTarget.dataset;
        this.leaveFor(new CustomEvent('navigate', { detail: { screen: 'teacher', teacherId, weekOf } }));
    }

    /** A list's own link to another screen, or to a day: the pop-up closes and the frame goes there. */
    passOn(event: CustomEvent) {
        event.stopPropagation();
        this.leaveFor(new CustomEvent(event.type, { detail: event.detail }));
    }

    /** A list asks for dates it doesn't hold: asked for as This week's own. */
    passNeedData(event: CustomEvent) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('needdata', { detail: event.detail }));
    }

    /**
     * Leaving This week from a pop-up: the frame is told now that it is closed, as This week won't be drawn again to tell it.
     * @param event where to
     */
    leaveFor(event: CustomEvent) {
        this.sheet = null;
        this.personId = null;
        this.dialogSaid = false;
        this.dispatchEvent(new CustomEvent('popup', { detail: { open: false, lost: false } }));
        this.dispatchEvent(event);
    }

    /** SHOW-631: whether any room or special program is short on the chosen day; with none, the calm line. */
    get hasShort() {
        return this.start.short.length > 0;
    }

    /** SHOW-6: an open day with no rooms says so. */
    get noRoomsText() {
        return `No ${word('rooms', this.words)} open ${this.shown === this.input.today ? 'today' : `on ${shortDate(this.shown, this.input.today)}`}`;
    }

    /**
     * SHOW-644: the chosen day's plan: "Today's plan", or the day's when it is another ("Plan for Mon, Dec 21");
     * a week closed throughout has none ("Plan for the week", beside "No plan this week.").
     */
    get planName() {
        if (this.roster) return 'Plan for ' + this.assignmentDays?.find(d => d.chosen)?.name;
        const { today } = this.input;
        if (!this.shown) return 'Plan for the week';
        return this.shown === today ? "Today's plan" : `Plan for ${shortDate(this.shown, today)}`;
    }

    get hasData() {
        return Boolean(this.assignmentDays || (this.input.data && this.input.today));
    }

    get homeClass() {
        return `home kv-enter${this.phone ? ' home_phone' : ''}${this.printing ? ' home_printing' : ''}`;
    }

    /**
     * SHOW-631, SHOW-70 (D236): a room short opens its pop-up over This week on the chosen day, at its selected gap; the frame draws the pop-up.
     * @param event a room short
     */
    openRoom(event: { currentTarget: { dataset: PlaceStretch } }) {
        const { roomId, start, end } = event.currentTarget.dataset;
        this.lastOpening = { roomId, start, end };
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: this.shown ?? this.input.today, roomId, start, end } }));
    }

    // ---------- SHOW-633: a person's pop-up ----------

    /**
     * The person whose pop-up is open, while they are still out this week: each day they are out, and the
     * stand-in (SHOW-161) for the chosen day when they are out all of it, else for their first whole day out.
     */
    get person() {
        const found = this.week.out.find((p) => p.teacherId === this.personId);
        if (!found) return null;
        const whole = found.days.find((d) => d.allDay && d.date === this.shown) ?? found.days.find((d) => d.allDay);
        return {
            ...found,
            lines: found.days.map((d) => ({ key: d.date, text: `${d.when}: ${d.detail}` })),
            standIn: whole ? { teacherId: found.teacherId, date: whole.date } : null,
            closeLabel: `Close ${found.name}`
        };
    }

    /**
     * @param event a name in Time off's pop-up (data-teacher-id, D256)
     */
    openPerson(event: { currentTarget: { dataset: { teacherId: Id } } }) {
        this.sheet = null;
        this.personId = event.currentTarget.dataset.teacherId;
        this.focusAfter = 'person';
    }

    /** SHOW-633: closed, focus back on Time off's count, which their name was reached from (D256). */
    closePerson() {
        this.personId = null;
        this.focusAfter = 'tile:timeOff';
    }

    /**
     * While a person's pop-up is open, wherever focus is: Escape closes it, focus back on their mark; Tab and
     * Shift+Tab stay inside it, the stand-in list's controls included, focus outside it brought back in (SHOW-623).
     */
    personKey(event: KeyboardEvent) {
        if (!this.personId && !this.sheet) return;
        if (event.key === 'Escape') {
            // D237: with a request or message open in a list's pop-up, Escape puts that away first, as on its own
            // screen: from inside its panel the list does it itself; from anywhere else (its row) it is asked to.
            if (this.sheet) {
                if (event.composedPath?.().some((el) => (el as Element).classList?.contains('kv-panel-open'))) return;
                const list = this.sheetList;
                if (list?.hasOpen) {
                    event.stopPropagation();
                    list.putAwayOpen?.();
                    return;
                }
            }
            event.stopPropagation();
            if (this.sheet) this.closeSheet();
            else this.closePerson();
            return;
        }
        const root = this.template as unknown as ShadowRoot;
        keepTabInside(event, root.querySelector('.kv-dialog') as HTMLElement | null, root.activeElement);
    }

    onKey = (event: KeyboardEvent) => this.personKey(event);

    /** SHOW-623: a Tab the browser took out of the open person's pop-up, behind the scrim, comes straight back. */
    onFocusIn = (event: FocusEvent) => {
        if (!this.personId && !this.sheet) return;
        const root = this.template as unknown as ShadowRoot;
        keepFocusIn(event, root.querySelector('.kv-dialog') as HTMLElement | null);
    };

    /** SHOW-633: their week, a link away. */
    openWeek() {
        const teacherId = this.personId;
        this.personId = null;
        // Leaving Today: the frame is told now, as Today won't be drawn again to tell it.
        this.dialogSaid = false;
        this.dispatchEvent(new CustomEvent('popup', { detail: { open: false, lost: false } }));
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teacher', teacherId } }));
    }

    /** The stand-in's changes go to the frame, as every screen's do. */
    passSave(event: CustomEvent<{ change: unknown }>) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    /**
     * SHOW-70: after the room's pop-up over This week closes, focus goes back to that room, or to the row's title
     * once the room is no longer short; false when neither is drawn (a day not open).
     */
    @api
    focusAssign(roomId: Id): boolean {
        // The template is this component's shadow root; a room is a button and the title takes focus (the casts).
        const root = this.template as ShadowRoot;
        const buttons = [...root.querySelectorAll<HTMLElement>('.room[data-room-id]')].filter(b => b.dataset['roomId'] === roomId);
        const last = this.lastOpening;
        const target = buttons.find(b => last?.roomId === roomId && last.start === b.dataset['start'] && last.end === b.dataset['end'])
            ?? buttons[0] ?? root.querySelector<HTMLElement>('[data-rooms-title]');
        target?.focus();
        return Boolean(target);
    }

    /**
     * SHOW-70: which room short has focus, if any (focus put back on it after its pop-up closed, or moved there).
     * @param event focus arriving anywhere on the page
     */
    noteFocus(event: { target: { classList?: DOMTokenList, dataset?: { roomId?: Id } } }) {
        const { classList, dataset } = event.target;
        this.focusedRoom = (classList?.contains('room') && dataset?.roomId) || null;
    }

    /**
     * SHOW-70: focus leaving This week (to the search, the top bar's arrows) is no longer on a room, so a reload
     * never pulls it back to the row's title. With nowhere named (the room's button removed by a reload, which
     * Chrome reports as focus going nowhere) the room is kept, so focus can go to the row's title.
     */
    noteFocusOut(event: { relatedTarget: EventTarget | null, currentTarget: { contains: (other: Node | null) => boolean } }) {
        const to = event.relatedTarget as Node | null;
        if (to && !event.currentTarget.contains(to)) this.focusedRoom = null;
    }

    // ---------- SHOW-644: the chosen day's plan ----------

    /** Today's plan (SETUP-94): its two choices, the one chosen checked, and the hint saying what it holds. */
    get plan() {
        const p = this.planOptions;
        const choices = p.choices.map((c) => ({ ...c, checked: c.value === this.chosenPlan }));
        return { ...p, choices, note: choices.find((c) => c.checked)?.note ?? '' };
    }

    /** Which plan: the choice made, while it is still offered, else All rooms. */
    get chosenPlan(): string {
        const p = this.planOptions;
        // A choice offered is one of the plan's values, never null (the cast).
        return p.choices.some((c) => c.value === this.planChoice) ? (this.planChoice as string) : p.defaultChoice;
    }

    /**
     * @param event a plan's radio button
     */
    choosePlan(event: { currentTarget: { value: string } }) {
        this.planChoice = event.currentTarget.value;
        this.planStatus = '';
        this.fallback = '';
    }

    /** The chosen plan as plain text (kvellPrintDay), worked out again only when its records, day or choice change. */
    get planWords(): PlanWords | null {
        const { data } = this.input;
        const day = this.shown ?? undefined;
        const which = this.chosenPlan;
        if (this.roster) return { subject: this.planName, text: which === 'summary' ? this.roster.plan.summary : this.roster.plan.all };
        const kept = this.planKept.last;
        if (kept && kept.data === data && kept.today === day && kept.which === which) return kept.words;
        const words = planText(data, day, which, this.input.today);
        // Kept inside the holder, so keeping it never asks for another render.
        this.planKept.last = { data, today: day, which, words };
        return words;
    }

    /**
     * SETUP-94: Email and Text as links to the admin's own apps: a mailto: link with the plan's title as
     * its subject and the plan as its body, and an sms: link with the plan as its body, each encoded.
     * A link longer than LINK_LIMIT would be cut off, so its body is then PASTE_LINE and pressing it
     * copies the whole plan first (`long`). While the plan can't be given (a day not loaded) Email and
     * Text are unusable buttons, as Print is.
     */
    get share() {
        const words = this.planOptions.disabled ? null : this.planWords;
        if (!words) return { on: false, email: null, text: null, emailLong: false, textLong: false };
        const email = mailtoLink(words.subject, words.text);
        const text = smsLink(words.text);
        const emailLong = email.length > LINK_LIMIT;
        const textLong = text.length > LINK_LIMIT;
        return {
            on: true,
            email: emailLong ? mailtoLink(words.subject, PASTE_LINE) : email,
            text: textLong ? smsLink(PASTE_LINE) : text,
            emailLong,
            textLong
        };
    }

    /**
     * Email or Text pressed: a plan that fits opens the app as the link says. Too long for a link, the
     * whole plan is copied first, and only once it is copied does the app open, saying to paste it; when
     * it can't be copied the app doesn't open: the plan is shown to select and copy, and the status says so.
     * @param event Email or Text (data-action)
     */
    async sharePlan(event: Event & { currentTarget: { dataset: { action: 'email' | 'text' } } }) {
        const how = event.currentTarget.dataset.action;
        const share = this.share;
        this.fallback = '';
        const long = how === 'email' ? share.emailLong : share.textLong;
        if (!long) {
            this.planStatus = '';
            return;
        }
        event.preventDefault();
        // A link too long is only so with the plan given (share.on), when both links are there (the cast).
        const href = (how === 'email' ? share.email : share.text) as string;
        const where = how === 'email' ? 'the email' : 'the message';
        // Too long for a link only with the plan given (share.on) (the cast).
        const text = (this.planWords as PlanWords).text;
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            this.planStatus = "The plan couldn't be copied. Please copy it from below.";
            this.planFailed = this.planStatus;
            this.fallback = text;
            return;
        }
        this.planStatus = `Plan copied. Paste it into ${where}.`;
        openApp.go(href);
    }

    /** SHOW-190: a status line saying a failure is in the warning's look, never small grey words; only while it still says it. */
    get planStatusClass() {
        return `${this.planFailed && this.planFailed === this.planStatus ? 'kv-status kv-warning' : 'kv-status kv-label'} hint`;
    }

    /** D104: a closed day has nothing to print, email or text, so the plan says that instead of its choices. */
    showPlanOptions = false;
    togglePlanOptions() { this.showPlanOptions = !this.showPlanOptions; }

    get planOffered() {
        return Boolean(this.shown) && !this.view.nothingToPrint;
    }

    /** A week closed throughout: no plan to give. */
    get nothingToPrint() {
        return this.shown ? this.view.nothingToPrint : 'No plan this week.';
    }

    connectedCallback() {
        window.addEventListener('afterprint', this.afterPrint);
        // Heard on the window, so a key still reaches the person's pop-up when focus has dropped out of it (SHOW-623).
        window.addEventListener('keydown', this.onKey);
        window.addEventListener('focusin', this.onFocusIn);
        // ACT-2: drawn again once the rules are back after a stop (heldDay said so meanwhile).
        this.stopRulesBack = onRulesBack(() => this.change({}));
    }

    disconnectedCallback() {
        window.removeEventListener('afterprint', this.afterPrint);
        window.removeEventListener('keydown', this.onKey);
        window.removeEventListener('focusin', this.onFocusIn);
        this.stopRulesBack?.();
    }

    /**
     * Print the plan chosen (D43, SETUP-9, SETUP-76): draw it (hidden on screen), then open the
     * browser's print once it has rendered. Today's own parts are hidden on paper; the plan is
     * taken down after printing.
     */
    printPlan() {
        if (this.roster) {
            if (!this.roster.blocked) this.dispatchEvent(new CustomEvent('printassignment', { detail: { text: this.planWords?.text } }));
            return;
        }
        this.planStatus = '';
        this.fallback = '';
        // Already drawn (a browser that never said printing ended): print it again straight away.
        if (this.printing) {
            window.print();
            return;
        }
        this.printing = true;
        this.toPrint = true;
        this.tellPrinting(true);
    }

    renderedCallback() {
        // The template is this component's shadow root, and each is an element that takes focus (the casts).
        const root = this.template as ShadowRoot;
        // D218, SHOW-741: the week's dates, its arrows and Today are in the frame's top bar.
        if (this.input.data && this.input.today && this.week.label) tellBar(this, this.bar);
        if (this.moveFocusToDay) {
            this.moveFocusToDay = false;
            (root.querySelector('.days button[tabindex="0"]') as HTMLElement | null)?.focus();
        }
        // SHOW-70: the room that had focus is no longer short (the cover placed in its pop-up saved): focus goes to the
        // row's title, unless something else has taken it meanwhile.
        if (this.focusedRoom && !root.querySelector(`.room[data-room-id="${this.focusedRoom}"]`)) {
            this.focusedRoom = null;
            if (!root.activeElement) (root.querySelector('[data-rooms-title]') as HTMLElement | null)?.focus();
        }
        // SHOW-633: a person no longer out (a reload) takes their pop-up with them; focus goes back to Time off's count.
        if (this.personId && !this.person) this.closePerson();
        const open = Boolean(this.person) || Boolean(this.sheet);
        // A modal pop-up: the rest of Today out of reach of the keyboard and screen readers, and the frame told,
        // so it does the same for everything around Today, as it does for the room's pop-up (D187).
        for (const part of root.querySelectorAll('.home > *:not(.kv-scrim):not(.kv-dialog)')) (part as HTMLElement).inert = open;
        let lost = false;
        if (this.focusAfter) {
            const to = this.focusAfter;
            this.focusAfter = null;
            const action = to.startsWith('key:') && root.querySelector(`[data-panel="sheet"] [data-key="${to.slice(4)}"]:not([disabled])`);
            const target = (action ? action : to.startsWith('key:') ? root.querySelector('[data-sheet-title]') : to === 'person' ? root.querySelector('[data-person-title]') : to === 'sheet' ? root.querySelector('[data-sheet-title]') : root.querySelector(`[data-count="${to.slice(5)}"]`)) as HTMLElement | null;
            target?.focus();
            // Nothing to take it: the frame puts focus on Today's title.
            lost = !target;
        }
        if (open !== this.dialogSaid || lost) {
            this.dialogSaid = open;
            this.dispatchEvent(new CustomEvent('popup', { detail: { open, lost } }));
        }
        // SHOW-641: a week shown that isn't held asks for its records, once each (ACT-2): one moved to, or
        // the start day's after a long closure (SHOW-640). Today's own week is the frame's to hold.
        const range = this.input.data?.range;
        const today = this.input.today;
        if (range && today && this.week.from && this.week.from !== mondayOf(today) && !holdsAll(range, this.week.from, this.week.to)) {
            const key = `${this.week.from}|${this.week.to}`;
            if (key !== this.asked) {
                this.asked = key;
                this.dispatchEvent(new CustomEvent('needdata', { detail: { date: this.week.from, to: this.week.to } }));
            }
        }
        if (!this.toPrint) return;
        this.toPrint = false;
        window.print();
    }
}

/** Today before its records: nothing drawn. */
function emptyStart(): Start {
    return { open: false, short: [], title: '', calm: '', over: false, overText: '', noRooms: false };
}

/** The counts before the records: nothing drawn. */
function emptyCounts(): Counts {
    const none = { number: '', words: '', go: '', label: '', numberClass: 'kv-figure', also: '' };
    return { coverage: none, timeOff: none, messages: none, requests: none };
}

/** This week before its records: nothing drawn. */
function emptyWeek(): Week {
    return { days: [], out: [], away: [], chosen: null, hasOut: false, hasAway: false, label: '', from: '', to: '', roomsShort: 0, programsShort: 0 };
}

/** The Monday of a date's week. */
function mondayOf(date: DateText): DateText {
    return addDays(date, 1 - weekdayOf(date));
}

/** A mailto: link with no address (the admin chooses who it goes to), its subject and body encoded, lines ending CRLF (RFC 6068). */
export function mailtoLink(subject: string, body: string): string {
    return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(String(body).replace(/\n/g, '\r\n'))}`;
}

/** An sms: link with no number (the admin chooses who it goes to) and its body encoded; "?&body=" opens on both iPhone and Android. */
export function smsLink(body: string): string {
    return `sms:?&body=${encodeURIComponent(body)}`;
}

