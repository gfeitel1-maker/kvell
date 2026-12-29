import { roleWord } from 'c/kvellPlacing';
import { LightningElement, api } from 'lwc';
import { dayStatus } from 'c/kvellRules';
import { word, Word, count, closedDaySentence } from 'c/kvellWords';
import { PX_PER_MINUTE, NO_NAME, GUTTER_PX, COLUMN_PX, timeRange, hourMarks, coverageColumn, shownColumns, fillColumns, spoken } from 'c/kvellGrid';
import { clock, longDate, toMinutes } from 'c/kvellDateTime';
import { inPlaceOrder, nextPlaceUnder, coverPlaceId } from 'c/coveragePlaces';
import { youngestFirst, groupNames } from 'c/kvellRoomFacts';
import type { Id, DateText, TimeText, Cover, AgeGroup } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';
import type { Plan, Planned, GridStretch } from 'c/kvellGrid';
import type { Change } from 'c/kvellChangeWords';

type RosterPerson = { id?: Id, name: string, note: string, duty?: string };

const EXPAND_PX = 360; // the least room a widened column gives its details (Assign cover, who is covering)
const EXPAND_NARROW_PX = 240; // ... in a window too narrow for that
const SNUG_PX = 300; // the least the details take when one column fewer keeps the rooms before them in view (U4)
const DETAILS_MAX_PX = 560; // the tallest the details get (the old Assign cover's limit; used only with `chosen`, which the frame no longer passes, D188), for placing them
const GAP_PX = 8;
const ROW_PAD_PX = 24; // the count's side padding in the age-group row: --kv-space-2 and --kv-space-4 (kvellDailyView.css)
const PROGRAMS_ONLY_PX = 2 * COLUMN_PX; // the widest a column gets on a closed day with only special programs running
const PROGRAMS_ONLY_SPAN = 6 * 60; // the least of the day drawn then, in minutes
const DOT_PX = 12; // one staffing dot and the gap after it (D184): a stretch shows dots while they fit, else "1 of 2"
const DOTS_PAD_PX = 42; // the column's line, the stretch's inset, padding and dashed edge, and the dots' backing, either side
const BEFORE_NOW = 30; // minutes shown above now when today opens on it (D184)

/** a room or special program, as placesById gives it (or as the plan names one it doesn't hold) */
export type DayPlace = { id: Id, name?: string, place?: string, napStart?: TimeText | null, napEnd?: TimeText | null, ageGroupIds?: readonly Id[] | null, kind?: string, displayOrder?: number | null };
/** a stretch of a room's day */
export type Chosen = { roomId: Id, start: TimeText, end: TimeText };
/** what the grid is drawn from */
export type Input = { plan?: Plan, rooms?: readonly DayPlace[], ageGroups?: readonly AgeGroup[], words?: CenterWords, covers?: readonly Cover[], chosen: Chosen | null,
  now: TimeText | null, width: number, view: number, active: string | null, focusRoom?: Id | null };
/** a stretch as the grid draws it: its staffing as dots while they fit (D184), else its label */
export type Seg = GridStretch & { open: boolean, nav: string, isFine: string, expanded: string | undefined, tabIndex?: string,
  dots: { key: string, className: string }[] };
/** a room's or program's column */
export type Column = { id: Id, name: string, program: boolean, needs: string, needsTitle: string, weekLabel: string, segments: Seg[],
  listLabel: string, widthPx: number, headNav: string,
  wideLabel: string, headClass: string, columnClass: string, columnStyle: string, headTabIndex?: string, group: string,
  groupStart: boolean, nap: { style: string } | null };
/** a group of rooms over their names (D184) */
export type Group = { key: string, name: string, className: string, style: string };
/** the chosen room's column, split around its details */
export type ChosenColumn = Column & { before: Seg[], after: Seg[] };
/** where the details beside the chosen stretch sit */
export type Expand = { roomId: Id, start: TimeText, left: number, right: number, stretchTop: number, top: number, style: string };
/** everything the template draws */
export type Layout = { columns: Column[], groups: Group[], lead: Column[], chosen: ChosenColumn | null, rest: Column[], widths: number[],
  hourLabels: { key: string, label: string, style: string, className: string }[], hourLines: { key: string, className: string, style: string }[],
  gridStyle: string, bodyStyle: string, expand: Expand | null, nowLine: { style: string, label: string } | null,
  firstUnder: { left: number, right: number, top: number } | null, nowTop: number | null, start: string | null, active?: string | null };
/** a room marked fine, from the details */
export type FineDetail = { roomId: Id, start: TimeText, end: TimeText, note?: string };
/** an element of the grid, with what its data- attributes say */
export type Stamped = HTMLElement & { dataset: { roomId?: Id, start?: TimeText, end?: TimeText, nav?: string } };

/**
 * The daily view (D42): one day, every room, showing what a decision needs and letting the admin
 * make it (D61). Time runs down the left, rooms across the top (D31), with faint lines at each hour
 * and half hour like a spreadsheet (D56). Each room is one column of its coverage, no teachers
 * (D67), in the shared marks: quiet until it matters (D80), in the calendar's white (D81). It is the
 * Coverage board (D184): the rooms in the center's order, each run sharing their age groups named
 * once over them; colour only where a room is short or marked fine, where its staffing shows as dots (filled
 * for each there, hollow for each missing; "1 of 2" where they don't fit), and on a room's nap, a pale
 * band with a small moon (D182). The rest is on hover and for screen readers, and on today a line
 * marks now. It only shows what the coverage rules worked out (`plan` from planDay) and never
 * suggests anyone (D23).
 *
 * Choosing a stretch that opens something widens its room's column in place (D79, D80): the chosen
 * stretch is shaded with a full outline (D73) and stays in view, and its details sit beside it, in
 * the slot named "expand" (the frame puts Assign cover there). The time scale never changes.
 * Choosing the stretch again, or Escape, asks for it to collapse. Columns share the grid's width as
 * whole columns, sideways scrolling snaps to them, and a shade at the right edge says more rooms lie
 * that way.
 *
 * For a screen reader each room is a list named by the room and what it needs, without the stretches
 * before opening and after closing. Today opens scrolled to now (SHOW-200); another day with rooms
 * under opens on the first of them (SHOW-87); there is no link above the grid to them (D155). With more rooms than
 * fit, a note says which are in view ("Rooms 1–10 of 30") as the grid scrolls sideways.
 *
 * A room's head is its name only, with no line under it (D103, D184): what it needs and its day are
 * said on hover and to a screen reader. A closed day says so in one sentence
 * (D104, D152, `closedText` from the frame, "Not open today."),
 * with a link to the next day the center opens when the frame gives one (`nextOpenDay`).
 *
 * A special program running that day (D106, R27) is one more column after the rooms, in the plan's
 * order: headed by its name only, where it is said on hover and to a screen reader ("Saturday
 * Family Gym, Gym: Needs 2"), its name a link to the Calendar where programs are set up; its
 * stretches are drawn, counted and opened exactly as a room's, grey outside its hours. On a closed
 * day with a program running (`dayStatus` "programsOnly", R30) the closed-day sentence is followed by one
 * line for each program ("Saturday Family Gym runs 9:00 AM to 12:00 PM.") and the grid of the
 * programs alone (SHOW-113 to SHOW-116).
 *
 * Inputs: `plan`, `rooms` (the rooms and the special programs, as placesById gives them), `words`, `focusRoom`, `covers` (the day's cover records, so a stretch
 * with a cover in it can be chosen to see who is covering and remove one, ACT-18), `chosen`
 * { roomId, start, end } (the stretch whose details are open) and `now` ("10:20", the center's clock,
 * only when the day shown is today).
 * A stretch the admin marked fine (D92) is calm with a small drawn mark; choosing it opens Assign
 * cover (`assigncover`), where the frame gives the mark as the records have it, so it can be removed (ACT-61).
 * Marking a room fine or removing a mark in the details beside the grid (the panel's bubbling
 * `markfine` and `removefine`) is saved from here, with the day's date, as one change through Kvell's
 * door (a `save` that bubbles out of the frame, as every screen's save reaches whatever holds the
 * records), and the details collapse (ACT-60, ACT-61).
 *
 * Events: `assigncover` { roomId, start, end } when an under, no-lead or marked-fine stretch is chosen;
 * `openroom` { roomId } when a room's name is chosen (its week, U14);
 * `showcovers` { roomId, start, end } when any other stretch with a cover in it is chosen;
 * `collapse` when the chosen stretch is chosen again or Escape is pressed on the grid;
 * `opennextday` when "Next open day" is chosen on a closed day.
 * Methods: `focusStretch({ roomId, start, end })`; `openNextUnder(roomId)`.
 */
export default class KvellDailyView extends LightningElement {
    @api closures: readonly {roomIds?: Id[], label?: string, closeTime?: TimeText | null}[] = [];
    @api roster?: readonly { id: Id, name: string, role?: string | null }[];
    @api managedView = false;
    @api timeline = false;
    hourly = false;
    get hasRoster() {
        return Boolean(this.roster || this.plan?.rooms.some(room => 'staffNames' in room));
    }
    get showRoster() { return this.hasRoster && !(this.managedView ? this.timeline : this.hourly) && !this.chosen; }
    @api receipt?: { roomId: string, label: string, undo: boolean };
    @api initialGaps?: readonly string[];
    private firstGaps: string[] = [];
    get showLocalToggle() { return !this.managedView; }
    get toggleLabel() { return this.showRoster ? 'Timeline' : 'Staff'; }
    revert() { this.dispatchEvent(new CustomEvent('revertassignment')); }
    toggleView() {
        if (this.showRoster) {
            this.hourly = true;
            return;
        }
        if (this.chosen) this.dispatchEvent(new CustomEvent('collapse'));
        this.hourly = false;
    }

    openPerson(event: {currentTarget: HTMLElement}) {
        const anchor = event.currentTarget;
        const person = this.roster?.find(p => p.id === anchor.dataset['id']);
        if (!person) return;
        const popup = (this.template as ShadowRoot).querySelector('c-kvell-person-popup') as HTMLElement & {
            open(trigger: HTMLElement, record: typeof person, group: string): void
        };
        popup.open(anchor, { ...person, role: roleWord(person.role, this.words) }, anchor.dataset['group'] ?? '');
    }

    editPerson(event: CustomEvent<{id: Id, field: string}>) {
        const teacherId = event.detail.id;
        if (this.roster?.some(p => p.id === teacherId)) {
            this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers', teacherId, field: event.detail.field } }));
        }
    }

    get places() {
        const names = new Map(this.roster?.map(person => [person.id, person.name]));
        const people = new Map<Id, Map<Id, RosterPerson>>();
        for (const shift of this.plan?.teachers ?? []) {
            const name = names.get(shift.teacherId);
            if (!name) continue;
            const note = shift.segments.filter(s => s.place === 'absent').map(s => {
                if (s === shift.segments[0]) return 'Out until ' + (s.end === '12:00' ? 'noon' : clock(s.end));
                return 'Out ' + clock(s.start) + '–' + clock(s.end);
            }).join(', ');
            for (const segment of shift.segments) {
                if (!segment.roomId || segment.place !== 'room') continue;
                const set = people.get(segment.roomId) ?? new Map<Id, RosterPerson>();
                set.set(shift.teacherId, { id: shift.teacherId, name, note });
                people.set(segment.roomId, set);
            }
        }
        const priority = new Set(this.initialGaps ?? this.firstGaps);
        return this.layout.columns.map(column => {
            const room = this.plan?.rooms.find(r => r.roomId === column.id) as { staffNames?: RosterPerson[] } | undefined;
            const notice = this.closures.filter(d => d.roomIds?.includes(column.id) && d.closeTime).map(d => {
                const label = d.label?.trim() ?? '';
                const event = label.startsWith(column.name + ' ') ? label.slice(column.name.length + 1) : label;
                return (event ? event[0].toUpperCase() + event.slice(1) + ' · ' : '') + 'Closes at ' + clock(d.closeTime as TimeText);
            }).join(' · ');
            const staff = room?.staffNames ?? [...(people.get(column.id)?.values() ?? [])];
            const gaps = column.segments.filter(s => s.under && !s.hidden && !s.fine).map(s => ({
                ...s, time: clock(s.start) + '–' + clock(s.end)
            }));
            return { unit: column.group, id: column.id, name: column.name, receipt: this.receipt?.roomId === column.id ? this.receipt : undefined, gaps, open: gaps.length ? 'true' : undefined,
                empty: !staff.length && !gaps.length, notice, staff: staff.map((person, i) => ({ ...person, editable: person.id && names.has(person.id), key: column.id + '-' + i })) };
        }).sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)));
    }

    get rosterUnits() {
        const places = this.places;
        const units = new Map<string, typeof places>();
        for (const place of places) {
            const list = units.get(place.unit) ?? [];
            list.push(place);
            units.set(place.unit, list);
        }
        return Array.from(units, ([name, rooms]) => ({
            name, rooms, total: rooms.length + ' ' + word(rooms.length === 1 ? 'room' : 'rooms', this.words)
        }));
    }

    layout = focusable(emptyLayout(), null);
    base = emptyLayout(); // the layout before the one Tab stop is placed (focusable)
    input: Input = { plan: undefined, rooms: [], ageGroups: [], words: undefined, covers: [], chosen: null, now: null, width: 0, view: 0, active: null };
    shown: { first: number, last: number, count: number } | null = null; // the rooms wholly in view, from shownColumns, or null when all fit
    moreRight = false; // more rooms lie to the right, out of view
    countAbove = false; // the count would hide an age group's name in its row, so it sits just above the board (SHOW-621)
    scrolledToChosen: string | null = null; // the chosen stretch last scrolled into view
    openedOn: DateText | null = null; // the day the grid last opened on its first room under (SHOW-87)
    declare scrolledTo: Id | null | undefined;
    onResize = () => this.measure();
    sizer: ResizeObserver | null = null; // the board's width changing without the window's (the menu folded, SHOW-621): measured again
    sized: Element | null = null; // the scroller it watches
    // Added only for the details' markfine and removefine, each a CustomEvent with its detail (connectedCallback).
    onMarkFine = (event: Event) => this.markFine(event as CustomEvent<FineDetail>);
    onRemoveFine = (event: Event) => this.removeFine(event as CustomEvent<{ overrideId: Id }>);

    @api
    get plan() {
        return this.input.plan;
    }
    set plan(value) {
        if (value?.date !== this.plan?.date) {
            this.firstGaps = value?.rooms.filter(r => r.under.length).map(r => r.roomId) ?? [];
        }
        this.change('plan', value);
    }

    @api
    get rooms() {
        return this.input.rooms;
    }
    set rooms(value) {
        this.change('rooms', value);
    }

    /** The age groups, so each run of rooms is named by its age groups as the Rooms screen names a group (D184, ROOMS-1). */
    @api
    get ageGroups() {
        return this.input.ageGroups;
    }
    set ageGroups(value) {
        this.change('ageGroups', value ?? []);
    }

    @api
    get covers() {
        return this.input.covers;
    }
    set covers(value) {
        this.change('covers', value);
    }

    @api
    get words() {
        return this.input.words;
    }
    set words(value) {
        this.change('words', value);
    }

    /** A room to bring into view, chosen on the home (D64). Setting it redraws, so it scrolls. */
    @api
    get focusRoom() {
        return this.input.focusRoom;
    }
    set focusRoom(value) {
        this.change('focusRoom', value);
    }

    /** The stretch whose details are open in place: its room's column widens beside it. */
    @api
    get chosen() {
        return this.input.chosen;
    }
    set chosen(value) {
        this.change('chosen', value ?? null);
    }

    /** D104: the closed day in one sentence, from the frame; without it, the center's word in a sentence. */
    @api closedText: string | undefined;

    /** The next day the center opens (a date), offered as a link on a closed day (D104). */
    @api nextOpenDay: DateText | undefined;

    /** The center's clock now ("10:20"), given only when the day shown is today: the now line. */
    @api
    get now() {
        return this.input.now;
    }
    set now(value) {
        this.change('now', value ?? null);
    }

    change<K extends keyof Input>(key: K, value: Input[K]) {
        this.input = { ...this.input, [key]: value };
        // Moving the one Tab stop (SHOW-96) only moves it; anything else lays the grid out again.
        if (key !== 'active') this.base = layOut(this.input);
        this.layout = focusable(this.base, this.input.active);
    }

    connectedCallback() {
        window.addEventListener('resize', this.onResize);
        // The details beside the chosen stretch are slotted in, so their events reach this host.
        this.addEventListener('markfine', this.onMarkFine);
        this.addEventListener('removefine', this.onRemoveFine);
    }

    disconnectedCallback() {
        window.removeEventListener('resize', this.onResize);
        this.sizer?.disconnect();
        this.sizer = null;
        this.sized = null;
        this.removeEventListener('markfine', this.onMarkFine);
        this.removeEventListener('removefine', this.onRemoveFine);
    }

    /** ACT-60: a room marked fine for a time on the day shown, saved as one Kvell Override. */
    markFine(event: CustomEvent<FineDetail>) {
        event.stopPropagation();
        const { roomId, start, end, note } = event.detail;
        // The details beside a stretch are drawn only on a day planned.
        this.save({ type: 'saveRecord', kind: 'override', record: { roomId, date: (this.plan as Plan).date, start, end, note } });
    }

    /** ACT-61: a mark removed, after Remove the mark was asked and answered. */
    removeFine(event: CustomEvent<{ overrideId: Id }>) {
        event.stopPropagation();
        this.save({ type: 'removeRecord', kind: 'override', id: event.detail.overrideId });
    }

    save(change: Change) {
        this.dispatchEvent(new CustomEvent('save', { bubbles: true, composed: true, detail: { change } }));
        this.dispatchEvent(new CustomEvent('collapse'));
    }

    renderedCallback() {
        if (this.showRoster) return;
        this.watchWidth();
        this.scrollToRoom();
        const drawn = this.input;
        this.measure();
        // Only once the grid is drawn at the width just measured, so the columns are where they will be:
        // arriving with a stretch chosen (SHOW-32), the first render's columns aren't yet.
        if (this.input !== drawn) return;
        this.scrollToChosen();
        this.openOnFirstUnder();
    }

    /**
     * SHOW-87, SHOW-200: today opens on now (D184), half an hour above it in view below the sticky head;
     * another day with rooms under opens on the first of them, its first stretch under down the grid.
     * Either way the first room under is brought into view sideways when it is out of sight. Done once
     * for each day shown, once the grid's width is known, and not when a room or a stretch was chosen to
     * open on (the home, a room's week). Focus never moves.
     */
    openOnFirstUnder() {
        const date = this.plan?.date;
        if (!date || date === this.openedOn || !this.input.width) return;
        this.openedOn = date;
        const first = this.layout.firstUnder;
        const now = this.layout.nowTop;
        if ((!first && now === null) || this.focusRoom || this.chosen) return;
        // Past this.input.width, measured from the scroller, so it is drawn.
        const scroller = (this.template as ShadowRoot).querySelector('.scroller') as HTMLElement;
        const view = scroller.clientWidth - GUTTER_PX;
        if (first && (first.right > scroller.scrollLeft + view || first.left < scroller.scrollLeft)) scroller.scrollLeft = first.left;
        if (now !== null) {
            scroller.scrollTop = Math.max(0, now - BEFORE_NOW * PX_PER_MINUTE);
            return;
        }
        // No now (not today) and so a first under (the return above).
        const at = (first as { top: number }).top;
        const top = scroller.scrollTop;
        if (at < top || at + 24 > top + this.input.view) scroller.scrollTop = Math.max(0, at - GAP_PX);
    }

    scrollToRoom() {
        if (!this.focusRoom || this.focusRoom === this.scrolledTo) return;
        // Each a column or the scroller, both elements the template draws (or none yet).
        const column = (this.template as ShadowRoot).querySelector(`.column[data-room-id="${this.focusRoom}"]`) as HTMLElement | null;
        const scroller = (this.template as ShadowRoot).querySelector('.scroller') as HTMLElement | null;
        if (!column || !scroller) return;
        this.scrolledTo = this.focusRoom;
        scroller.scrollLeft = Math.max(0, column.offsetLeft - GUTTER_PX);
    }

    /**
     * Once a stretch's details open, its room's column and the details beside it are brought into
     * view sideways (the column first at the left when they don't fit as they are), and the stretch
     * down the grid, clear of the sticky head. Done once for each stretch chosen.
     */
    scrollToChosen() {
        const expand = this.layout.expand;
        const key = expand ? `${expand.roomId}|${expand.start}` : null;
        if (key === this.scrolledToChosen) return;
        this.scrolledToChosen = key;
        const scroller = (this.template as ShadowRoot).querySelector('.scroller') as HTMLElement | null; // the grid's card, or none yet
        if (!expand || !scroller) return;
        const view = scroller.clientWidth - GUTTER_PX;
        const left = scroller.scrollLeft;
        // Sideways only as far as needed (U2): the rooms before it stay in view unless the widened
        // column would be cut, and then only to the first column start that shows all of it.
        if (expand.right > left + view) {
            let start = 0;
            for (const w of this.layout.widths) {
                if (start >= expand.right - view || start >= expand.left) break;
                start += w;
            }
            scroller.scrollLeft = Math.min(start, expand.left);
        } else if (expand.left < left) scroller.scrollLeft = expand.left;
        // Down the grid: the stretch and its details wholly in view below the sticky head. The grid
        // keeps where it is when they already show (U4); a stretch out of view comes to the top, and
        // details cut at the bottom move up only as far as needed, never taking the stretch out of view.
        // Drawn while a stretch's details are open (expand, above).
        const shown = ((this.template as ShadowRoot).querySelector('.expand') as HTMLElement).offsetHeight;
        const top = scroller.scrollTop;
        const bottom = top + this.input.view;
        const highest = Math.max(0, Math.min(expand.stretchTop, expand.top) - GAP_PX);
        if (expand.stretchTop < top || expand.stretchTop + 24 > bottom) scroller.scrollTop = highest;
        else if (expand.top + shown > bottom) scroller.scrollTop = Math.min(highest, expand.top + shown + GAP_PX - this.input.view);
    }

    /**
     * The grid's width (columns share it as whole columns), which rooms are wholly in view, and
     * whether more lie to the right, worked out again as the grid scrolls or the window resizes.
     */
    measure() {
        const scroller = (this.template as ShadowRoot).querySelector('.scroller') as HTMLElement | null; // the grid's card, or none yet
        const width = scroller ? scroller.clientWidth : 0;
        if (width !== this.input.width) {
            this.change('width', width);
            return;
        }
        // The height of the grid below its sticky head, so open details fit within it.
        // The head is drawn with the scroller.
        const view = scroller ? Math.max(0, scroller.clientHeight - ((this.template as ShadowRoot).querySelector('.head') as HTMLElement).offsetHeight) : 0;
        if (view !== this.input.view) {
            this.change('view', view);
            return;
        }
        const { widths } = this.layout;
        const next = scroller ? shownColumns({ scrollLeft: scroller.scrollLeft, width, count: widths.length, widths }) : null;
        if (JSON.stringify(next) !== JSON.stringify(this.shown)) this.shown = next;
        // Past Boolean(scroller) (the casts).
        const more = Boolean(scroller) && (scroller as HTMLElement).scrollLeft + width < (scroller as HTMLElement).scrollWidth - 1;
        if (more !== this.moreRight) this.moreRight = more;
        const above = this.countCovers();
        if (above !== this.countAbove) this.countAbove = above;
    }

    /**
     * SHOW-621: the board's own width can change while the window's doesn't (the menu folded or opened),
     * so the rooms in view and where their count sits are worked out again then too.
     */
    watchWidth() {
        const scroller = (this.template as ShadowRoot).querySelector('.scroller');
        if (scroller === this.sized || typeof ResizeObserver === 'undefined') return;
        this.sizer ??= new ResizeObserver(() => this.measure());
        if (this.sized) this.sizer.unobserve(this.sized);
        if (scroller) this.sizer.observe(scroller);
        this.sized = scroller;
    }

    /**
     * SHOW-621 (D209): whether the count, at the right end of the age-group row, would hide part of an age
     * group's name shown there. Measured where the count would sit in the row, wherever it is now, so
     * moving it never changes the answer; the board's height never changes either way.
     */
    countCovers(): boolean {
        const root = this.template as ShadowRoot;
        const frame = root.querySelector('.frame') as HTMLElement | null;
        const count = root.querySelector('.shown') as HTMLElement | null;
        if (!frame || !count) return false;
        const box = frame.getBoundingClientRect();
        if (!box.width) return false; // not laid out (a test page)
        // In the row the count has its side padding (ROW_PAD_PX); above the board, none.
        const left = box.right - 1 - count.offsetWidth - (this.countAbove ? ROW_PAD_PX : 0);
        return [...(root.querySelectorAll('.room-group-name') as NodeListOf<HTMLElement>)].some((name) => {
            const cell = (name.parentElement as HTMLElement).getBoundingClientRect();
            const own = name.getBoundingClientRect();
            const right = Math.min(own.right, cell.right);
            return own.width > 0 && right > left && own.left < box.right;
        });
    }

    /** The count in the age-group row, or just above the board where it would hide a group's name (SHOW-621). */
    get shownClass() {
        return `shown kv-label${this.countAbove ? ' shown_above' : ''}`;
    }

    /**
     * "Rooms 1–10 of 30", while some rooms are out of view; the special programs, after the rooms,
     * are counted apart ("Rooms 1–10 of 30 · 1 special program", SHOW-117), never as rooms; scrolled
     * past every room, "Special programs 1–1 of 1".
     */
    get shownText() {
        const s = this.shown;
        if (!s) return '';
        const programs = this.layout.columns.filter((c) => c.program).length;
        const rooms = s.count - programs;
        const also = programs ? ` · ${count(programs, 'program', this.words)}` : '';
        if (!rooms) return `${Word('programs', this.words)} ${s.first}–${s.last} of ${s.count}`;
        const last = Math.min(s.last, rooms);
        // Scrolled past every room: the programs in view, counted among the programs.
        if (s.first > rooms) return `${Word('programs', this.words)} ${s.first - rooms}–${s.last - rooms} of ${programs}`;
        return `${Word('rooms', this.words)} ${s.first}–${last} of ${rooms}${also}`;
    }

    /**
     * The grid's scrolling card. While details are open in place it doesn't snap sideways (U4):
     * snapping again on any change of size would jump to the widened column and push the rooms
     * before it out of view.
     */
    get scrollerClass() {
        return `scroller kv-card kv-surface kv-grid${this.layout.expand ? ' grid_open' : ''}`;
    }

    /** The grid's card, with the shade at its right edge while more rooms lie that way. */
    get frameClass() {
        return `frame kv-scroll-cue${this.moreRight ? ' kv-scroll-cue_right' : ''}`;
    }

    get hasPlan() {
        return Boolean(this.plan);
    }

    get isClosed() {
        return Boolean(this.plan) && dayStatus(this.plan as Plan) !== 'open'; // past Boolean(this.plan)
    }

    /** The grid shows on an open day, and on a closed day with a special program running (R30, R34). */
    get showsGrid() {
        return !this.plan || dayStatus(this.plan) !== 'closed';
    }

    /** SHOW-114: on a closed day, each program running, in one line: "Saturday Family Gym runs 9:00 AM to 12:00 PM." */
    get programLines() {
        if (!this.plan || dayStatus(this.plan) !== 'programsOnly') return [];
        const byId = new Map((this.rooms ?? []).map((r) => [r.id, r]));
        return this.plan.rooms
            .filter((r) => r.kind === 'program' && r.hours)
            // Kept only with its hours, just above.
            .map((r) => ({ key: r.roomId, text: `${byId.get(r.roomId)?.name?.trim() || r.name?.trim() || NO_NAME} runs ${spoken((r.hours as NonNullable<Planned['hours']>).open, (r.hours as NonNullable<Planned['hours']>).close)}.` }));
    }

    get hasNoRooms() {
        // Only asked while a plan is shown; planDay always lists rooms, even none.
        return (this.plan as Plan).rooms.length === 0;
    }

    get noRoomsText() {
        // planDay leaves out inactive rooms, so rooms that exist but are all inactive say so.
        return this.rooms?.length
            ? `No active ${word('rooms', this.words)}.`
            : `No ${word('rooms', this.words)} set up yet.`;
    }

    /** D104, D152: "Not open today. …" from the frame; on its own, the date in the same sentence. */
    get closedSentence() {
        // Asked only on a closed day (isClosed), which needs a plan.
        return this.closedText || closedDaySentence(dayName((this.plan as Plan).date), this.words);
    }

    /** D104: "Next open day" chosen on a closed day: the frame moves to it. */
    goToNextOpenDay() {
        this.dispatchEvent(new CustomEvent('opennextday', { detail: { date: this.nextOpenDay } }));
    }

    /** A room's name chosen: its week (U14); a special program's: the Calendar, where it is set up (the frame decides). */
    openRoom(event: { currentTarget: { dataset: { roomId?: Id } } }) {
        this.dispatchEvent(new CustomEvent('openroom', { detail: { roomId: event.currentTarget.dataset.roomId } }));
    }

    /**
     * Open the next stretch under after the room given, in the places' order and starting again from
     * the first (U12, R35): its first stretch under, as if it were chosen. The frame's "Next … under"
     * names the same place (nextPlaceUnder). Returns false when nothing is under.
     */
    @api
    openNextUnder(roomId: Id | null | undefined): boolean {
        const next = this.plan ? nextPlaceUnder(this.plan.rooms, this.rooms, roomId) : null;
        // The stretches are buttons (button.seg), each with its room.
        const stretch = next && [...((this.template as ShadowRoot).querySelectorAll('button.seg.kv-mark-under, button[data-gap]') as NodeListOf<HTMLButtonElement & Stamped>)].find((b) => b.dataset.roomId === next.roomId);
        if (!stretch) return false;
        stretch.click();
        return true;
    }

    /** A stretch chosen: its details open in place, or, chosen again, they collapse. */
    handleStretch(event: { currentTarget: { dataset: { roomId?: Id, start?: TimeText, end?: TimeText, assign?: string, expanded?: string, fine?: string } } }) {
        const { roomId, start, end, assign, expanded, fine } = event.currentTarget.dataset;
        if (expanded === 'true') {
            this.dispatchEvent(new CustomEvent('collapse'));
            return;
        }
        if (fine === 'true') {
            // Marked fine: Assign cover, where the frame gives the mark to see and remove (ACT-61).
            this.dispatchEvent(new CustomEvent('assigncover', { detail: { roomId, start, end } }));
            return;
        }
        this.dispatchEvent(new CustomEvent(assign === 'true' ? 'assigncover' : 'showcovers', { detail: { roomId, start, end } }));
    }

    /**
     * Escape on the grid collapses the open details (the details handle their own Escape). The arrow
     * keys, Home and End move the one Tab stop through the grid (SHOW-96); keys pressed in the
     * details beside a stretch are theirs.
     */
    handleKeydown(event: KeyboardEvent & { target: Stamped }) {
        if (event.key === 'Escape' && this.layout.expand) this.dispatchEvent(new CustomEvent('collapse'));
        const from = event.target.dataset?.nav;
        if (!from || !MOVES.includes(event.key)) return;
        event.preventDefault();
        const next = moveFrom(this.layout.columns, from, event.key);
        if (next === from) return;
        // Every Tab stop moveFrom gives is drawn, as an element.
        ((this.template as ShadowRoot).querySelector(`[data-nav="${next}"]`) as HTMLElement).focus();
        this.change('active', next);
    }

    /** Wherever focus lands in the grid (a press, the link to the rooms under) becomes its Tab stop. */
    handleFocus(event: FocusEvent & { target: Stamped }) {
        const at = event.target.dataset?.nav;
        if (at && at !== this.layout.active) this.change('active', at);
    }

    /**
     * Put keyboard focus back where the admin was (after Assign cover closes): the stretch with that
     * start and end in that room, or, when it is gone (a cover just placed), that room's heading.
     */
    @api
    focusStretch({ roomId, start, end }: Chosen) {
        // The stretches are buttons, and the room headings elements, that the template draws.
        const stretch = [...((this.template as ShadowRoot).querySelectorAll('button.seg, button[data-gap]') as NodeListOf<HTMLButtonElement & Stamped>)].find((b) => b.dataset.roomId === roomId && b.dataset.start === start && b.dataset.end === end);
        const heading = [...((this.template as ShadowRoot).querySelectorAll('.room-head, .place-name') as NodeListOf<Stamped>)].find((h) => h.dataset.roomId === roomId);
        (stretch ?? heading)?.focus();
    }
}

/** "Saturday, December 12", as a sentence names a day. */
function dayName(date: DateText): string {
    return longDate(date);
}

function emptyLayout(): Layout {
    return { columns: [], groups: [], lead: [], chosen: null, rest: [], widths: [], hourLabels: [], hourLines: [], gridStyle: '', bodyStyle: '', expand: null, nowLine: null, firstUnder: null, nowTop: null, start: null };
}

const MOVES = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

/**
 * SHOW-96: the grid is one Tab stop. It is the stretch or room name last moved to or focused, else
 * the chosen stretch, else the first stretch under, else the first room's first open stretch.
 */
function focusable(base: Layout, active: string | null): Layout {
    const ids = new Set(base.columns.flatMap((c) => [c.headNav, ...c.segments.filter((s) => !s.hidden).map((s) => s.nav)]));
    // A Tab stop that isn't among the grid's (or none) isn't kept.
    const at = ids.has(active as string) ? active : base.start;
    const seg: (s: Seg) => Seg = (s) => ({ ...s, tabIndex: s.nav === at ? '0' : '-1' });
    const column: (c: Column) => Column = (c) => ({ ...c, headTabIndex: c.headNav === at ? '0' : '-1', segments: c.segments.map(seg) });
    const columns = base.columns.map(column);
    const byId = new Map(columns.map((c) => [c.id, c]));
    const chosen = base.chosen && { ...column(base.chosen), before: base.chosen.before.map(seg), after: base.chosen.after.map(seg) };
    // The lead and the rest are among the columns.
    return { ...base, active: at, columns, chosen, lead: base.lead.map((c) => (byId.get(c.id) as Column)), rest: base.rest.map((c) => (byId.get(c.id) as Column)) };
}

/**
 * Where a key moves the Tab stop from `from` (SHOW-96): up and down a room (its name, then its open
 * stretches), across to the next room at the same time (name to name), Home and End to a room's
 * first and last stretch. At an edge it stays put.
 */
function moveFrom(columns: Column[], from: string, key: string): string {
    const at = columns.findIndex((c) => c.headNav === from || c.segments.some((s) => s.nav === from));
    const open: (c: Column) => Seg[] = (c) => c.segments.filter((s) => !s.hidden);
    const items: (c: Column) => string[] = (c) => [c.headNav, ...open(c).map((s) => s.nav)];
    const list = items(columns[at]);
    const i = list.indexOf(from);
    if (key === 'ArrowDown') return list[Math.min(i + 1, list.length - 1)];
    if (key === 'ArrowUp') return list[Math.max(i - 1, 0)];
    if (key === 'Home') return list[Math.min(1, list.length - 1)];
    if (key === 'End') return list[list.length - 1];
    const next = columns[at + (key === 'ArrowRight' ? 1 : -1)];
    if (!next) return from;
    if (i === 0 || !open(next).length) return next.headNav;
    const time = open(columns[at])[i - 1].from;
    const nearest: (a: Seg, b: Seg) => Seg = (a, b) => (Math.abs(b.from - time) < Math.abs(a.from - time) ? b : a);
    return (open(next).find((s) => s.from <= time && time < s.to) ?? open(next).reduce(nearest)).nav;
}

const px: (n: number) => string = (n) => `${n}px`;

/** Everything the template draws, from the inputs. */
function layOut({ plan, rooms, ageGroups, words, covers, chosen, now, width, view }: Input): Layout {
    if (!plan) return emptyLayout();
    const drawn = timeRange(plan);
    // A closed day with only a short special program running still draws enough of the day for
    // Assign cover to open beside it (its details are as tall as the grid allows): at least 6 hours.
    const programsOnly = dayStatus(plan) === 'programsOnly';
    const range = programsOnly ? { start: drawn.start, end: Math.min(24 * 60, Math.max(drawn.end, drawn.start + PROGRAMS_ONLY_SPAN)) } : drawn;
    const height = (range.end - range.start) * PX_PER_MINUTE;
    const byId: Map<Id, DayPlace> = new Map((rooms ?? []).map((r) => [r.id, r]));
    // R35: the rooms in their order, then the special programs in the plan's own (by start time, R27).
    const isProgram: (planned: Planned) => boolean = (planned) => planned.kind === 'program';
    // D184: the rooms in the center's order (R35), each run of rooms sharing their age groups named once over
    // them, as the Rooms screen names a group (ROOMS-1); the special programs after, together. A group is told
    // by its kind and name, so a group named like the programs' heading never joins it.
    const youngest = youngestFirst(ageGroups ?? [], (rooms ?? []).filter((r) => r.kind !== 'program') as import('kvell/types').Room[]);
    const sorted = inPlaceOrder(plan.rooms, byId).map((planned) => {
        const room = byId.get(planned.roomId) ?? { id: planned.roomId, name: planned.name };
        const group = isProgram(planned) ? Word('programs', words) : groupNames(room, youngest, words);
        return { planned, room, name: room.name?.trim() || NO_NAME, group, groupKey: `${isProgram(planned) ? 'program' : 'room'}|${group}` };
    });

    // Whole columns that fill the width; the chosen room's column widens by whole columns too.
    // On a closed day with only special programs, a column or two doesn't stretch across the whole width.
    const columnPx = programsOnly ? Math.min(fillColumns(width, sorted.length), PROGRAMS_ONLY_PX) : fillColumns(width, sorted.length);
    const room = width - GUTTER_PX;
    const wantPx = room > 0 && room < columnPx + EXPAND_PX + GAP_PX ? Math.max(EXPAND_NARROW_PX, room - columnPx - GAP_PX) : EXPAND_PX;
    // One whole column fewer when that is still roomy enough and lets the widened column fit without
    // scrolling the rooms before it out of view (U4).
    const before = sorted.findIndex((r) => r.room.id === chosen?.roomId);
    const fits: (n: number) => boolean = (n) => (before + 1 + n) * columnPx <= room;
    let extraColumns = Math.ceil(wantPx / columnPx);
    if (before >= 0 && !fits(extraColumns) && fits(extraColumns - 1) && (extraColumns - 1) * columnPx - 2 * GAP_PX >= SNUG_PX) extraColumns -= 1;
    const extraPx = extraColumns * columnPx;
    // Past Boolean(chosen) (the casts).
    const isChosen: (id: Id, seg: GridStretch) => boolean = (id, seg) => Boolean(chosen) && (chosen as Chosen).roomId === id && seg.button && seg.start >= (chosen as Chosen).start && seg.end <= (chosen as Chosen).end;

    let at = 0;
    // Set inside the columns' map below, which the checker doesn't follow.
    let expand = null as Expand | null;
    const columns = sorted.map(({ planned, room: record, name, group, groupKey }, index) => {
        const column = coverageColumn({ planned, room: record, roomName: name, range, words, covers: (covers ?? []).filter((c) => coverPlaceId(c) === planned.roomId) });
        let opened = false;
        const segments = column.segments.map((seg) => {
            const on = isChosen(record.id, seg);
            // The details follow the first chosen stretch's button (U20).
            const open = on && !opened;
            opened = opened || on;
            // Every open stretch can take focus (SHOW-96): a stretch that isn't a button says its facts.
            const className = `${seg.className}${seg.button || seg.hidden ? '' : ' kv-focus'}${on ? ' kv-selected' : ''}`;
            return { ...seg, ...staffing(seg, columnPx), open, nav: `${record.id}|${seg.start}`, isFine: String(Boolean(seg.fine)), className, expanded: seg.button ? String(on) : undefined };
        });
        // The chosen room widens even when no stretch matches the time chosen exactly, so its details always show.
        const wide = Boolean(chosen) && (chosen as Chosen).roomId === record.id; // past Boolean(chosen)
        const widthPx = columnPx + (wide ? extraPx : 0);
        if (wide) {
            const start = segments.find((s) => s.expanded === 'true')?.start ?? (chosen as Chosen).start; // wide, so chosen
            const stretchTop = Math.max(0, (toMinutes(start) - range.start) * PX_PER_MINUTE);
            // At most as tall as the grid shows at once, and placed so it fits above the day's end.
            const tallest = view > 0 ? Math.min(DETAILS_MAX_PX, view - 2 * GAP_PX) : DETAILS_MAX_PX;
            const top = Math.max(GAP_PX, Math.min(stretchTop, height - tallest - GAP_PX));
            expand = {
                roomId: record.id,
                start,
                left: at,
                right: at + widthPx,
                stretchTop,
                top,
                style: `left:${px(columnPx + GAP_PX)};width:${px(extraPx - 2 * GAP_PX)};top:${px(top)};max-height:${px(Math.max(160, Math.min(tallest, height - top - GAP_PX)))}`
            };
        }
        at += widthPx;
        const groupStart = index === 0 || sorted[index - 1].groupKey !== groupKey;
        // SHOW-113: a special program's head is its name only; where it is joins what it needs, on hover and to a screen reader.
        const program = isProgram(planned);
        const where = program ? planned.place?.trim() || record.place?.trim() || '' : '';
        const said = where ? `${name}, ${where}` : name;
        return {
            id: record.id,
            name,
            program,
            needs: where ? `${where}. ${column.needs}` : column.needs,
            // What it needs and its day, on hover over its head (D103, D184: shown in its stretches, never in the head).
            needsTitle: `${said}: ${dayWords(column)}`,
            weekLabel: program ? `${said}: open the Calendar` : `${name}: open its week`,
            segments,
            listLabel: `${said}, ${dayWords(column)}`,
            group,
            groupStart,
            nap: program ? null : napBand(record, range),
            widthPx,
            headNav: `${record.id}|head`,
            // The widened part of the head names what is open beside the stretch (U4): "Infants 3 · Cover".
            wideLabel: wide ? `${name} · ${Word('cover', words)}` : '',
            headClass: `room-head${wide ? ' room-head_wide' : ''}${program ? ' room-head_program' : ''}${groupStart ? ' room-head_first' : ''}`,
            columnClass: `column${wide ? ' column_wide' : ''}${program ? ' column_program' : ''}${groupStart ? ' column_first' : ''}`,
            columnStyle: `--kv-col:${px(columnPx)}`
        };
    });
    const widths = columns.map((c) => c.widthPx);
    // D184: each group of rooms named once over its rooms, spanning their columns.
    const runs: { key: string, name: string, span: number }[] = [];
    for (const c of columns) {
        const last = runs.at(-1);
        if (last && !c.groupStart) last.span += 1;
        else runs.push({ key: `group-${c.id}`, name: c.group, span: 1 });
    }
    const groups: Group[] = runs.map((g) => ({ key: g.key, name: g.name, className: 'room-group', style: `grid-column:span ${g.span}` }));
    // Drawn as the rooms before the chosen one, the chosen room (its stretches split around its
    // details, right after the chosen stretch, U20), and the rest. A time that matches no single
    // stretch puts the details after all of its room's stretches.
    const chosenAt = expand ? columns.findIndex((c) => c.id === (expand as Expand).roomId) : -1; // past expand ?
    let chosenColumn: ChosenColumn | null = null;
    if (chosenAt >= 0) {
        const c = columns[chosenAt];
        const cut = c.segments.findIndex((s) => s.open) + 1 || c.segments.length;
        chosenColumn = { ...c, before: c.segments.slice(0, cut), after: c.segments.slice(cut) };
    }
    // Fixed widths keep the header's columns exactly over the body's.
    const gridStyle = `grid-template-columns:${GUTTER_PX}px ${widths.map(px).join(' ')}`;
    const headStyle = `${gridStyle};grid-template-rows:auto auto`;
    const marks = hourMarks(range);
    const nowAt = now ? (toMinutes(now) - range.start) * PX_PER_MINUTE : null;
    const nowLine = nowAt !== null && nowAt >= 0 && nowAt <= height ? { style: `top:${px(nowAt)}`, label: clock(now).replace(/ [AP]M$/, '') } : null;
    // SHOW-87: the first room under, in the rooms' order, and its first stretch under, for opening the day on.
    const firstAt = columns.findIndex((c) => c.segments.some((s) => s.actionable));
    let firstUnder: Layout['firstUnder'] = null;
    if (firstAt >= 0) {
        const left = widths.slice(0, firstAt).reduce((a, b) => a + b, 0);
        // firstAt is a column with a stretch under.
        const seg = columns[firstAt].segments.find((s) => s.actionable) as Seg;
        firstUnder = { left, right: left + widths[firstAt], top: (toMinutes(seg.start) - range.start) * PX_PER_MINUTE };
    }
    // The grid's Tab stop before any is moved to (SHOW-96): the chosen stretch, the first under, the first open stretch.
    // firstAt is a column with a stretch under (the cast).
    const firstOpen = columns[0]?.segments.find((s) => !s.hidden) ?? null;
    const start = chosenColumn?.segments.find((s) => s.open)?.nav ?? (firstAt >= 0 ? (columns[firstAt].segments.find((s) => s.actionable) as Seg).nav : (firstOpen?.nav ?? columns[0]?.headNav ?? null));
    return {
        columns,
        groups,
        lead: chosenAt >= 0 ? columns.slice(0, chosenAt) : columns,
        chosen: chosenColumn,
        rest: chosenAt >= 0 ? columns.slice(chosenAt + 1) : [],
        widths,
        // An hour label the now pill would sit on is left out, so the two never overlap. A now line has its place (nowAt).
        hourLabels: marks.labels.map((h) => ({ ...h, className: nowLine && Math.abs(parseFloat(h.style.slice(4)) + 9 - (nowAt as number)) < 14 ? 'hour kv-label hour_hidden' : 'hour kv-label' })),
        hourLines: marks.lines,
        gridStyle: headStyle,
        bodyStyle: `${gridStyle};height:${height}px`,
        expand,
        nowLine,
        firstUnder,
        nowTop: nowLine ? nowAt : null,
        start
    };
}


/**
 * D184, SHOW-201: what a stretch shows of its staffing. A problem stretch (short, or without its lead) shows a
 * dot for each person it needs, filled for each there and hollow for each missing, while they fit across the
 * column; else its count ("1 of 2", never "1/2"). A calm stretch, covered or marked fine, shows nothing: it is
 * calm, its words on hover and to a screen reader. A need that can't be worked out keeps its count ("1 of ?");
 * closed time shows nothing (D103).
 */
function staffing(seg: GridStretch, columnPx: number): { label: string, dots: { key: string, className: string }[] } {
    const { have, need } = seg;
    const problem = seg.under || seg.className.includes('kv-mark-nolead');
    if (seg.closed || have === null) return { label: '', dots: [] };
    if (need === null) return { label: seg.label, dots: [] };
    if (!problem) return { label: '', dots: [] };
    const shown = Math.max(have, need);
    if (shown * DOT_PX + DOTS_PAD_PX > columnPx) return { label: `${have} of ${need}`, dots: [] };
    return { label: '', dots: Array.from({ length: shown }, (_, i) => ({ key: `dot-${i}`, className: i < have ? 'kv-dot kv-dot_there' : 'kv-dot' })) };
}

/** What a column needs, then its day in words, said once when they are the same ("Closed today."). */
function dayWords({ needs, strip }: { needs: string, strip: { words: string } }): string {
    const said = needs.endsWith('.') ? needs : `${needs}.`;
    return strip.words && strip.words !== needs && strip.words !== said ? `${said} ${strip.words}` : said;
}

/**
 * D182, D184, SHOW-202: a room's nap, seen on the board as a pale band down its column with a small moon,
 * where its nap window falls in the hours drawn; none without one. Seen only: it opens nothing, and its
 * need at nap is said with the room's (SHOW-3).
 */
function napBand(room: DayPlace, range: { start: number, end: number }): { style: string } | null {
    if (!room.napStart || !room.napEnd || !TIME.test(room.napStart) || !TIME.test(room.napEnd)) return null;
    const from = Math.max(toMinutes(room.napStart), range.start);
    const to = Math.min(toMinutes(room.napEnd), range.end);
    if (to <= from) return null;
    return { style: `top:${px((from - range.start) * PX_PER_MINUTE)};height:${px((to - from) * PX_PER_MINUTE)}` };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
