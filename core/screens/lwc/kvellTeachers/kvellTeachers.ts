import { LightningElement, api } from 'lwc';
import { openWeekdays, repeatOf, everyFewWeeks, hasLeft, startsOn, teachersAsOf } from 'c/kvellRules';
import { NO_NAME } from 'c/kvellGrid';
import { comparePlaces, compareNames } from 'c/coveragePlaces';
import { monthDay, longDate, isDate } from 'c/kvellDateTime';
import { word, Word, yearWord } from 'c/kvellWords';
import { sheetOf, hasPiece } from 'c/kvellKinds';
import { currentBlocks } from 'c/kvellUsualSchedule';
import { keptKeys } from 'c/kvellDraft';
import { teachersSummary, listed } from 'c/kvellSummary';
import { plain } from 'c/kvellSearch';
import { roleLabel, kindLabel, LIMITS, workingDay } from 'c/kvellTeacherCard';
import { tellBar, focusBar } from 'c/kvellBar';
import type { Records, Id, DateText, Room, UsualBlock } from 'kvell/types';
import type Popup from 'c/kvellPersonPopup';
import type { CenterWords } from 'c/kvellWords';
import type { Person, PersonWork } from 'c/kvellPersonDesk';

export { roleLabel, kindLabel, LIMITS };

/** What the teacher's card last told the screen (its `cardchange`): nothing open, nothing to say. */
const NO_CARD = Object.freeze({ teacherId: null, open: false, title: '', status: '', kept: '' });

/** what the card last told (cardchange) */
export type CardTold = { teacherId: Id | null, open: boolean, title: string, status: string, kept: string };

export type State = { data: Records | undefined, today: DateText | undefined, realToday: DateText | undefined, from: DateText | '',
  query: string, card: CardTold };

/** the teacher's card element, as this screen uses it */
export type Card = HTMLElement & { data?: Records, today?: DateText, from?: DateText | '', saved?: unknown, teacherId?: Id | null,
  open: (id: Id) => void, add: () => void, focusAlso: () => void };

/**
 * One alphabetical staff directory. A name opens the shared person popup.
 * Editing still goes through the existing card or the host's assignment editor.
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error } (the answer
 * to a change sent with a token, passed to the card), `teacherId` (optional: that
 * teacher is chosen when the screen opens, as when a teacher's week sends the admin here), `query` (the
 * screen's one search), and `from`: the first day of a new school year being prepared (TEACH-58, D153). While
 * it is later than today the screen shows the teachers and their usual weeks as they stand on that day, and every
 * change to a usual week takes effect from it, as if it were today; "Back to today" fires
 * `newyear` { from: '' }.
 *
 * `person` (kvellPersonDesk) is what is held of the open teacher's other jobs: while two cards are compared (SHOW-852) they take the
 * place of the list and the card, which stay as they were underneath.
 *
 * Events: `personwork`, what the card or the two cards ask for of it; the card's `save` { change } and `navigate` { screen: 'teacher', teacherId }, passed on; `newyear`.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellTeachers extends LightningElement {
    // today: the day the screen works from (a new school year's first day while one is prepared, TEACH-58); realToday: the center's.
    state: State = { data: undefined, today: undefined, realToday: undefined, from: '', query: '', card: NO_CARD };
    view = buildView(this.state);
    wantedId: Id | null = null; // a teacher asked for by `teacherId` before the card is drawn, handed to it once it is
    _saved: unknown;
    /** SHOW-851: what is held of the open teacher's other jobs; null where nobody asks (the frame gives it). */
    // Keep one list, selection control and side panel. A host can supply its own job editor.
    @api assignmentEditor = false;
    @api person: Person | null | undefined = null;
    asksToCompare: Id | '' = ''; // whose card "See both cards" asked for here, and not cancelled since
    isThere = false;

    connectedCallback() {
        this.isThere = true;
    }

    disconnectedCallback() {
        this.isThere = false;
    }

    /** SHOW-852: the two cards, once both were read, of the teacher whose card is open. */
    get comparing(): boolean {
        const { person } = this;
        return Boolean(this.asksToCompare) && person?.comparing?.other === this.asksToCompare && person?.job === this.state.card.teacherId;
    }

    /** The teacher's card, drawn once the records and today have come. */
    get card() {
        // The template is this component's shadow root; the card is the kvellTeacherCard element (the casts).
        return ((this.template as ShadowRoot).querySelector('c-kvell-teacher-card') as Card | null);
    }

    set(changes: Partial<State>) {
        this.state = { ...this.state, ...changes };
        this.view = buildView(this.state);
    }

    // The card is handed each input at once, so it hears records and answers in the order they come; its
    // template binding gives it the same ones when it is first drawn.

    @api
    get data() {
        return this.state.data;
    }
    set data(value: Records | undefined) {
        this.popup?.close();
        this.set({ data: value });
        const card = this.card;
        if (card) card.data = value;
    }

    @api
    get today() {
        return this.state.realToday;
    }
    set today(value: DateText | undefined) {
        this.set({ realToday: value, today: workingDay(this.state.from, value) });
        const card = this.card;
        if (card) card.today = value;
    }

    /** TEACH-58: a new school year's first day, from which this screen works while it is later than today. */
    @api
    get from() {
        return this.state.from;
    }
    set from(value: DateText | '' | null | undefined) {
        this.set({ from: value || '', today: workingDay(value, this.state.realToday) });
        const card = this.card;
        if (card) card.from = value || '';
    }

    /** The answer to a change sent with a token: { token, ok, error }, for the card, which sent it. */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value: unknown) {
        this._saved = value;
        const card = this.card;
        if (card) card.saved = value;
    }

    @api
    get teacherId() {
        return this.wantedId ?? this.state.card.teacherId;
    }
    set teacherId(value: Id | null | undefined) {
        const card = this.card;
        if (card) card.teacherId = value;
        else this.wantedId = value || null;
    }

    /** What is typed in the screen's one search (D155): the list keeps the teachers it names (TEACH-3). */
    @api
    get query() {
        return this.state.query;
    }
    set query(value: string | null | undefined) {
        if ((value ?? '') !== this.state.query) {
            this.asksToCompare = '';
            this.popup?.close();
        }
        this.set({ query: value ?? '' });
    }

    /** A teacher asked for before the card was drawn: handed to it now that it is. */
    renderedCallback() {
        if (this.view.hasData) tellBar(this, this.bar);
        const card = this.card;
        if (card && this.wantedId) {
            card.teacherId = this.wantedId;
            this.wantedId = null;
        }
    }

    /**
     * The card says what it now shows: the teacher open (chosen in the list), its title (the panel's name),
     * the status line, and the drafts kept (the list's "Not saved yet" marks).
     */
    cardChange(event: CustomEvent<CardTold>) {
        this.set({ card: event.detail });
    }

    /**
     * Where focus goes back to when the card closes (TEACH-18): the teacher's row, while the search shows it,
     * or with no teacher, Add teacher in the top bar (D218), which the frame focuses.
     */
    focusBack = (teacherId: Id | null): Element | { focus(): void } | null => {
        // The template is this component's shadow root (the cast).
        const root = this.template as ShadowRoot;
        return teacherId ? root.querySelector(`.kv-row[data-id="${teacherId}"]`) : { focus: () => focusBar(this, 'add') };
    };

    /** D218: what Teachers puts in the frame's top bar: Add teacher, its one main action. */
    get bar(): import('c/kvellBar').Bar {
        return { actions: [{ key: 'add', label: this.view.addLabel, main: true }] };
    }

    /** A press in the top bar (D218). */
    @api
    barAction(key: string) {
        if (key !== 'add') return;
        this.asksToCompare = '';
        this.addTeacher();
    }

    get popup() {
        return (this.template as ShadowRoot).querySelector<HTMLElement & Popup>('c-kvell-person-popup');
    }

    showPerson(event: MouseEvent) {
        const anchor = event.currentTarget as HTMLElement;
        const row = this.view.rows.find(r => r.id === anchor.dataset['id']);
        if (row) this.popup?.open(anchor, row.person, row.where);
    }

    editPerson(event: CustomEvent<{ id: Id, field: string }>) {
        if (this.view.rows.some(row => row.id === event.detail.id)) this.edit(event.detail.id, event.detail.field);
    }

    // The trail moves with the names. Dragging it covers the whole list in one viewport.
    drag: { y: number, top: number, speed: number } | null = null;
    moved = false;
    startTrail(event: PointerEvent) {
        if (event.button !== 0 || !event.isPrimary) return;
        const trail = event.currentTarget as HTMLElement;
        const height = trail.closest('.list')?.clientHeight || 0;
        this.moved = false;
        this.drag = { y: event.clientY, top: window.scrollY, speed: Math.max(1, height / window.innerHeight - 1) };
        (event.target as HTMLElement).setPointerCapture(event.pointerId);
    }

    moveTrail(event: PointerEvent) {
        if (!this.drag || !event.isPrimary) return;
        const distance = this.drag.y - event.clientY;
        if (!this.moved && Math.abs(distance) < 4) return;
        this.moved = true;
        window.scrollTo(0, this.drag.top + distance * this.drag.speed);
    }

    endTrail() {
        this.drag = null;
    }

    /** Tap a letter to bring that part of the directory into view. */
    jump(event: MouseEvent) {
        if (event.detail && this.moved) return;
        const group = (event.currentTarget as HTMLElement).closest('.group');
        group?.scrollIntoView({ block: 'start' });
    }

    /**
     * @param event a teacher's row, or a name in the summary (data-id)
     */
    choose(event: { currentTarget: { dataset: { id: Id } } }) {
        this.edit(event.currentTarget.dataset.id);
    }

    edit(teacherId: Id, field?: string) {
        if (this.assignmentEditor) {
            this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId, field } }));
            return;
        }
        this.card?.open(teacherId);
    }

    addTeacher() {
        this.card?.add();
    }

    /** TEACH-58: back to working from today: the frame stops preparing the new school year. */
    backToToday() {
        this.dispatchEvent(new CustomEvent('newyear', { detail: { from: '' } }));
    }

    /**
     * @param event the card's `save`
     */
    passSave(event: CustomEvent) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }

    /**
     * @param event the card's `navigate` (Open their week)
     */
    passNavigate(event: CustomEvent) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('navigate', { detail: event.detail }));
    }

    /** SHOW-851: what the card asks for of a person's other jobs, passed on; two cards to compare are shown here. */
    passPersonWork(event: CustomEvent<PersonWork>) {
        event.stopPropagation();
        if (event.detail.do === 'compare') this.asksToCompare = event.detail.other;
        this.dispatchEvent(new CustomEvent('personwork', { detail: event.detail }));
    }

    /** SHOW-852: "Yes, one person", with whose ID number stays. */
    joinThem(event: CustomEvent<{ keep: Id }>) {
        const { person } = this;
        // Shown only while two cards of the open teacher's are compared (the casts).
        const job = person?.job as Id;
        const isThere = () => this.isThere && this.state.card.teacherId === job;
        this.dispatchEvent(new CustomEvent('personwork', { detail: { do: 'join', job, other: person?.comparing?.other as Id, keep: event.detail.keep, isThere } }));
    }

    /** SHOW-852: Cancel or Escape: back on the card, where it was opened from. */
    stopComparing() {
        this.asksToCompare = '';
        void Promise.resolve().then(() => this.card?.focusAlso());
    }

    /**
     * @param event the card's `needdata`: a day of its Week outside the records held (ACT-2)
     */
    passNeedData(event: CustomEvent<{ date: string }>) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('needdata', { detail: event.detail }));
    }
}

// ---------- what the template shows ----------

function weekdayNumber<T>(value: T): T | number {
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

function nameOf(record: { name?: string } | null | undefined): string {
    return record?.name?.trim() || NO_NAME;
}

export function buildView(state: State) {
    const { data, today, query, card } = state;
    const chosenId = card.teacherId;
    // Teachers whose changes are kept, not saved yet (D108): marked on their row.
    const keptIds = new Set(keptKeys('teachers:teacher:').map((k) => k.slice('teachers:teacher:'.length)));
    const words = data?.words;
    // KIND-12: who is called in, and whether there is a "Qualified as lead", are the department's.
    const sheet = sheetOf(data?.center);
    const calledIn = sheet.roles.filter((r) => r.calledIn).map((r) => r.value as string);
    const teachers = data?.teachers ?? [];
    const rooms = data?.rooms ?? [];
    const roomsById = new Map(rooms.map((r) => [r.id, r]));
    // R35: rooms in the center's order; a room that isn't on the list sorts with no order.
    const roomOrder: (a: Id, b: Id) => number = (a, b) => comparePlaces(roomsById.get(a), roomsById.get(b));
    // Only a block in an active room on the list, on a day the center is open, places a teacher: the
    // coverage rules never apply any other, so they are in no room at all. An inactive room is still
    // named, marked inactive.
    const open = openWeekdays(data?.center);
    // A block on chosen dates (R36) places them on those dates, whatever their weekday.
    // has and includes answer false for no room or a day that isn't an open weekday's number (the casts).
    const counts: (b: UsualBlock) => boolean = (b) => b.kind === 'room' && roomsById.has(b.roomId as Id) && (repeatOf(b) === 'dates' || open.includes(weekdayNumber(b.weekday) as number));
    // Before today arrives the screen isn't drawn (hasData), so nothing worked out without it is shown;
    // counts keeps only a block in a room on the list (the casts, here and below).
    const roomsOf: (teacherId: Id) => Id[] = (teacherId) => [...new Set(currentBlocks(data, teacherId, today as DateText).filter(counts).map((b) => (b.roomId as Id)))].sort(roomOrder);
    const isActiveRoom: (id: Id) => boolean = (id) => (roomsById.get(id) as Room).active !== false;

    const wanted = plain(query);
    const allRows = [...teachers]
        .sort((a, b) => compareNames(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : 1))
        .map((t) => {
            const roomIds = roomsOf(t.id);
            const placed = roomIds.some(isActiveRoom);
            // Accessible description. Qualified as lead (separate, D74) is said
            // only when the role doesn't already say it; contact details are in the editor.
            const roomNames = [...roomIds.filter(isActiveRoom), ...roomIds.filter((id) => !isActiveRoom(id))]
                .map((id) => (isActiveRoom(id) ? nameOf(roomsById.get(id)) : `${nameOf(roomsById.get(id))} (inactive)`));
            const where = roomNames.length ? roomNames.join(', ') : `No ${word('room', words)}`;
            const qualified = hasPiece(sheet, 'lead') && t.qualifiedLead && t.role !== 'lead' ? `, qualified as ${word('lead', words)}` : '';
            // TEACH-59: a stop planned for a later day is said.
            const stops = !hasLeft(t, today) && isDate(t.inactiveFrom) ? `, inactive from ${monthDay(t.inactiveFrom)}` : '';
            // TEACH-672: so is a first day still to come; they are in their usual group, never among the inactive.
            const first = startsOn(t, today);
            const starts = first ? `, starts ${monthDay(first)}` : '';
            const chosen = t.id === chosenId;
            const name = nameOf(t);
            const role = roleLabel(t.role, words);
            const firstName = t.erased ? name : name.split(/\s/, 1)[0];
            const active = !hasLeft(t, today);
            return {
                id: t.id,
                name, firstName, rest: name.slice(firstName.length), where,
                person: { id: t.id, name, role, placementFacts: t.placementFacts },
                facts: `${where} · ${role}${qualified}${starts}${stops}${active ? '' : ', inactive'}`,
                // R5: as of the day the screen works from (a new school year's first day, TEACH-58).
                active,
                placed,
                // The role, when those in it are called in: a substitute, or an admin (TEACH-61, D163), with no usual week.
                calledIn: calledIn.includes(t.role as string) ? (t.role as string) : null,
                pressed: String(chosen),
                unsaved: keptIds.has(t.id),
                className: `kv-row kv-focus teacher${chosen ? ' kv-selected' : ''}`
            };
        });
    const rows = allRows.filter((r) => !wanted || plain(r.name).includes(wanted));
    const initials = new Map<string, typeof rows>();
    for (const row of rows) {
        const initial = Array.from(plain(row.name))[0]?.toUpperCase() || '#';
        const band = initials.get(initial);
        if (band) band.push(row);
        else initials.set(initial, [row]);
    }
    const groups = Array.from(initials, ([key, entries]) => ({ key, rows: entries }));

    return {
        hasData: Boolean(data && today),
        // Every list card says what it holds and how many: "Teachers · 95" (U21).
        listTitle: Word('teachers', words),
        listCount: String(teachers.length),
        listName: `${Word('teachers', words)}, ${teachers.length}`, // read as "Teachers, 95", never "dot"
        addLabel: `Add ${word('teacher', words)}`,
        listLabel: Word('teachers', words),
        rows, groups,
        hasGroups: groups.length > 0,
        emptyText: teachers.length ? `No ${word('teachers', words)} match "${query.trim()}".` : `No ${word('teachers', words)} yet.`,
        // The side panel's status line: what the card says (SHOW-134), kept when it closes.
        status: card.status,
        // The shared side panel: beside the list when wide, a drawer over it below 1180px while one is chosen.
        panelClass: `side kv-panel${card.open ? ' kv-panel-open' : ''}`,
        panelLabel: card.open ? card.title : 'Details',
        // SHOW-151: with nothing chosen, what is fixed here, only when there is any (D155); shown only
        // once today has come (hasData); with no records teachersAsOf gives none (the casts).
        summary: card.open ? null : summaryView(teachersAsOf(data as Records, today as DateText), today as DateText, allRows, words),
        // TEACH-58: while a new school year is prepared, said above everything else on the screen.
        newYear: today && state.realToday && today !== state.realToday
            ? `For the new ${yearWord(sheetOf(data?.center), words)}, from ${longDate(today, state.realToday)}: ${word('teachers', words)} show as they will be then, and a change to a ${word('usualSchedule', words)} starts that day. Today's coverage stays as it is.`
            : ''
    };
}

/**
 * SHOW-151 (D155): what Teachers fixes, each part only when it holds someone, the card only when one
 * does: the teachers in no room (placement work), those with a block once set to every 2, 3
 * or 4 weeks (TEACH-62), the rooms with no lead on their usual
 * schedule today, and who has no way to be messaged (teachersSummary). A teacher's name opens them.
 */
function summaryView(data: Readonly<Records> | null | undefined, today: DateText, rows: { id: Id, name: string, active: boolean, calledIn: string | null, placed: boolean }[], words: CenterWords) {
    const unplaced = rows.filter((r) => r.active && !r.calledIn && !r.placed).map((r) => ({ id: r.id, text: r.name }));
    // TEACH-62 (D163): whoever has a block still on the schedule set to every 2, 3 or 4 weeks, which counts on no day until changed.
    const old = new Set(currentBlocks(data, null, today, true).filter((b) => everyFewWeeks(b)).map((b) => b.teacherId));
    const oldRepeats = rows.filter((r) => old.has(r.id)).map((r) => ({ id: r.id, text: r.name }));
    const s = teachersSummary(data, today);
    const parts = [
        { key: 'unplaced', title: `Not placed in ${word('rooms', words)} · ${unplaced.length}`, opens: true, ...listed(unplaced) },
        { key: 'repeats', title: `A repeat to change · ${oldRepeats.length}`, opens: true, ...listed(oldRepeats) },
        { key: 'nolead', title: s.noLeadTitle, opens: false, ...s.noLead },
        { key: 'unreachable', title: s.unreachableTitle, opens: true, ...s.unreachable }
    ]
        .filter((p) => p.rows.length)
        .map((p) => ({ ...p, listKey: `${p.key}-list` }));
    return parts.length ? { parts } : null;
}
