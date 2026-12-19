// @ts-check
/** @import { Records, Id, DateText, Room, UsualBlock } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { LightningElement, api } from 'lwc';
import { openWeekdays, repeatOf, everyFewWeeks, activeOn, teachersAsOf } from 'c/kvellRules';
import { NO_NAME } from 'c/kvellGrid';
import { comparePlaces, compareNames } from 'c/coveragePlaces';
import { monthDay, longDate, isDate } from 'c/kvellDateTime';
import { word, Word, count } from 'c/kvellWords';
import { currentBlocks } from 'c/kvellUsualSchedule';
import { keptKeys } from 'c/kvellDraft';
import { teachersSummary, listed } from 'c/kvellSummary';
import { plain } from 'c/kvellSearch';
import { roleLabel, kindLabel, LIMITS, workingDay } from 'c/kvellTeacherCard';
import { tellBar, focusBar } from 'c/kvellBar';

export { roleLabel, kindLabel, LIMITS };

/** What the teacher's card last told the screen (its `cardchange`): nothing open, nothing to say. */
const NO_CARD = Object.freeze({ teacherId: null, open: false, title: '', status: '', kept: '' });

/**
 * The Teachers screen (D76): every teacher in a list on the left, with their usual rooms, their role
 * and, when the role doesn't say it, whether they are qualified as lead (a separate thing, D74),
 * their contact details in the editor beside it; those with no
 * room on their usual schedule gathered as "Not placed in rooms", like the tray of the unplaced on
 * Melding's staff board. Choosing one shows their card beside the list to change (the house pattern, D72):
 * the teacher's card (kvellTeacherCard, TEACH-660, D211), the same piece the usual-rooms board opens in place,
 * which holds their details, usual schedule, saving and block forms. This screen holds the list, Add, the
 * summary with nothing chosen, and the side panel's status line, which says what the card tells it.
 * Nothing is suggested (D23): the list is in name order.
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error } (the answer
 * to a change sent with a token, passed to the card), `teacherId` (optional: that
 * teacher is chosen when the screen opens, as when a teacher's week sends the admin here), `query` (the
 * screen's one search), and `from`: the first day of a new school year being prepared (TEACH-58, D153). While
 * it is later than today the screen shows the teachers and their usual weeks as they stand on that day, and every
 * change to a usual week takes effect from it, as if it were today; "Back to today" fires
 * `newyear` { from: '' }.
 *
 * Events: the card's `save` { change } and `navigate` { screen: 'teacher', teacherId }, passed on; `newyear`.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ teacherId: Id | null, open: boolean, title: string, status: string, kept: string }} CardTold what the card last told (cardchange)
 * @typedef {{ data: Records | undefined, today: DateText | undefined, realToday: DateText | undefined, from: DateText | '',
 *   query: string, card: CardTold }} State
 * @typedef {HTMLElement & { data?: Records, today?: DateText, from?: DateText | '', saved?: unknown, teacherId?: Id | null,
 *   open: (id: Id) => void, add: () => void }} Card the teacher's card element, as this screen uses it
 */
export default class KvellTeachers extends LightningElement {
    // today: the day the screen works from (a new school year's first day while one is prepared, TEACH-58); realToday: the center's.
    /** @type {State} */
    state = { data: undefined, today: undefined, realToday: undefined, from: '', query: '', card: NO_CARD };
    view = buildView(this.state);
    /** @type {Id | null} */
    wantedId = null; // a teacher asked for by `teacherId` before the card is drawn, handed to it once it is
    /** @type {unknown} */
    _saved;

    /** The teacher's card, drawn once the records and today have come. */
    get card() {
        // The template is this component's shadow root; the card is the kvellTeacherCard element (the casts).
        return /** @type {Card | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-teacher-card'));
    }

    /** @param {Partial<State>} changes */
    set(changes) {
        this.state = { ...this.state, ...changes };
        this.view = buildView(this.state);
    }

    // The card is handed each input at once, so it hears records and answers in the order they come; its
    // template binding gives it the same ones when it is first drawn.

    @api
    get data() {
        return this.state.data;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.set({ data: value });
        const card = this.card;
        if (card) card.data = value;
    }

    @api
    get today() {
        return this.state.realToday;
    }
    /** @param {DateText | undefined} value */
    set today(value) {
        this.set({ realToday: value, today: workingDay(this.state.from, value) });
        const card = this.card;
        if (card) card.today = value;
    }

    /** TEACH-58: a new school year's first day, from which this screen works while it is later than today. */
    @api
    get from() {
        return this.state.from;
    }
    /** @param {DateText | '' | null | undefined} value */
    set from(value) {
        this.set({ from: value || '', today: workingDay(value, this.state.realToday) });
        const card = this.card;
        if (card) card.from = value || '';
    }

    /** The answer to a change sent with a token: { token, ok, error }, for the card, which sent it. */
    @api
    get saved() {
        return this._saved;
    }
    /** @param {unknown} value */
    set saved(value) {
        this._saved = value;
        const card = this.card;
        if (card) card.saved = value;
    }

    @api
    get teacherId() {
        return this.wantedId ?? this.state.card.teacherId;
    }
    /** @param {Id | null | undefined} value */
    set teacherId(value) {
        const card = this.card;
        if (card) card.teacherId = value;
        else this.wantedId = value || null;
    }

    /** What is typed in the screen's one search (D155): the list keeps the teachers it names (TEACH-3). */
    @api
    get query() {
        return this.state.query;
    }
    /** @param {string | null | undefined} value */
    set query(value) {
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
     * @param {CustomEvent<CardTold>} event
     */
    cardChange(event) {
        this.set({ card: event.detail });
    }

    /**
     * Where focus goes back to when the card closes (TEACH-18): the teacher's row, while the search shows it,
     * or with no teacher, Add teacher in the top bar (D218), which the frame focuses.
     * @param {Id | null} teacherId
     * @returns {Element | { focus(): void } | null}
     */
    focusBack = (teacherId) => {
        // The template is this component's shadow root (the cast).
        const root = /** @type {ShadowRoot} */ (this.template);
        return teacherId ? root.querySelector(`.kv-row[data-id="${teacherId}"]`) : { focus: () => focusBar(this, 'add') };
    };

    /**
     * D218: what Teachers puts in the frame's top bar: Add teacher, its one main action.
     * @returns {import('c/kvellBar').Bar}
     */
    get bar() {
        return { actions: [{ key: 'add', label: this.view.addLabel, main: true }] };
    }

    /**
     * A press in the top bar (D218).
     * @param {string} key
     */
    @api
    barAction(key) {
        if (key === 'add') this.addTeacher();
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event a teacher's row, or a name in the summary (data-id) */
    choose(event) {
        this.card?.open(event.currentTarget.dataset.id);
    }

    addTeacher() {
        this.card?.add();
    }

    /** TEACH-58: back to working from today: the frame stops preparing the new school year. */
    backToToday() {
        this.dispatchEvent(new CustomEvent('newyear', { detail: { from: '' } }));
    }

    /** @param {CustomEvent} event the card's `save` */
    passSave(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }

    /** @param {CustomEvent} event the card's `navigate` (Open their week) */
    passNavigate(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('navigate', { detail: event.detail }));
    }

    /** @param {CustomEvent<{ date: string }>} event the card's `needdata`: a day of its Week outside the records held (ACT-2) */
    passNeedData(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('needdata', { detail: event.detail }));
    }
}

// ---------- what the template shows ----------

/**
 * @template T
 * @param {T} value
 * @returns {T | number}
 */
function weekdayNumber(value) {
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

/**
 * @param {{ name?: string } | null | undefined} record
 * @returns {string}
 */
function nameOf(record) {
    return record?.name?.trim() || NO_NAME;
}

/** @param {State} state */
export function buildView(state) {
    const { data, today, query, card } = state;
    const chosenId = card.teacherId;
    // Teachers whose changes are kept, not saved yet (D108): marked on their row.
    const keptIds = new Set(keptKeys('teachers:teacher:').map((k) => k.slice('teachers:teacher:'.length)));
    const words = data?.words;
    const teachers = data?.teachers ?? [];
    const rooms = data?.rooms ?? [];
    const roomsById = new Map(rooms.map((r) => [r.id, r]));
    // R35: rooms in the center's order; a room that isn't on the list sorts with no order.
    /** @type {(a: Id, b: Id) => number} */
    const roomOrder = (a, b) => comparePlaces(roomsById.get(a), roomsById.get(b));
    // Only a block in an active room on the list, on a day the center is open, places a teacher: the
    // coverage rules never apply any other, so they are in no room at all. An inactive room is still
    // named, marked inactive.
    const open = openWeekdays(data?.center);
    // A block on chosen dates (R36) places them on those dates, whatever their weekday.
    /** @type {(b: UsualBlock) => boolean} */
    // has and includes answer false for no room or a day that isn't an open weekday's number (the casts).
    const counts = (b) => b.kind === 'room' && roomsById.has(/** @type {Id} */ (b.roomId)) && (repeatOf(b) === 'dates' || open.includes(/** @type {number} */ (weekdayNumber(b.weekday))));
    // Before today arrives the screen isn't drawn (hasData), so nothing worked out without it is shown;
    // counts keeps only a block in a room on the list (the casts, here and below).
    /** @type {(teacherId: Id) => Id[]} */
    const roomsOf = (teacherId) => [...new Set(currentBlocks(data, teacherId, /** @type {DateText} */ (today)).filter(counts).map((b) => /** @type {Id} */ (b.roomId)))].sort(roomOrder);
    /** @type {(id: Id) => boolean} */
    const isActiveRoom = (id) => /** @type {Room} */ (roomsById.get(id)).active !== false;

    const wanted = plain(query);
    const allRows = [...teachers]
        .sort((a, b) => compareNames(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : 1))
        .map((t) => {
            const roomIds = roomsOf(t.id);
            const placed = roomIds.some(isActiveRoom);
            // Two lines: the name, then their rooms and role. Qualified as lead (separate, D74) is said
            // only when the role doesn't already say it; contact details are in the editor.
            const roomNames = [...roomIds.filter(isActiveRoom), ...roomIds.filter((id) => !isActiveRoom(id))]
                .map((id) => (isActiveRoom(id) ? nameOf(roomsById.get(id)) : `${nameOf(roomsById.get(id))} (inactive)`));
            const where = roomNames.length ? roomNames.join(', ') : `No ${word('room', words)}`;
            const qualified = t.qualifiedLead && t.role !== 'lead' ? `, qualified as ${word('lead', words)}` : '';
            // TEACH-59: a stop planned for a later day is said.
            const stops = activeOn(t, today) && isDate(t.inactiveFrom) ? `, inactive from ${monthDay(t.inactiveFrom)}` : '';
            const chosen = t.id === chosenId;
            return {
                id: t.id,
                name: nameOf(t),
                facts: `${where} · ${roleLabel(t.role, words)}${qualified}${stops}`,
                // R5: as of the day the screen works from (a new school year's first day, TEACH-58).
                active: activeOn(t, today),
                placed,
                substitute: t.role === 'substitute',
                // TEACH-61 (D163): an admin is called in when needed, with no usual week, as a substitute is.
                admin: t.role === 'admin',
                pressed: String(chosen),
                unsaved: keptIds.has(t.id),
                className: `kv-row kv-focus teacher${chosen ? ' kv-selected' : ''}`
            };
        });
    const rows = allRows.filter((r) => !wanted || plain(r.name).includes(wanted));
    /**
     * Headed "Placed in rooms · 90", as every list card is (U12), read as "Placed in rooms, 90 teachers".
     * @template R
     * @param {string} key
     * @param {string} title
     * @param {R[]} list
     */
    const group = (key, title, list) => ({ key, title, rows: list, count: String(list.length), spoken: `${title}, ${count(list.length, 'teacher', words)}` });
    const groups = [
        // One pair, both in the center's plural for rooms, so neither guesses "a" or "an" (TEACH-24).
        group('placed', `Placed in ${word('rooms', words)}`, rows.filter((r) => r.active && !r.substitute && !r.admin && r.placed)),
        group('unplaced', `Not placed in ${word('rooms', words)}`, rows.filter((r) => r.active && !r.substitute && !r.admin && !r.placed)),
        // Substitutes are called in to cover, so they need no usual week and are never "not placed" (TEACH-50); admins too (TEACH-61).
        group('substitutes', Word('substitutes', words), rows.filter((r) => r.active && r.substitute)),
        group('admins', Word('admins', words), rows.filter((r) => r.active && r.admin)),
        group('inactive', 'Inactive', rows.filter((r) => !r.active))
    ].filter((g) => g.rows.length);

    return {
        hasData: Boolean(data && today),
        // Every list card says what it holds and how many: "Teachers · 95" (U21).
        listTitle: Word('teachers', words),
        listCount: String(teachers.length),
        listName: `${Word('teachers', words)}, ${teachers.length}`, // read as "Teachers, 95", never "dot"
        addLabel: `Add ${word('teacher', words)}`,
        listLabel: Word('teachers', words),
        groups,
        hasGroups: groups.length > 0,
        emptyText: teachers.length ? `No ${word('teachers', words)} match "${query.trim()}".` : `No ${word('teachers', words)} yet.`,
        // The side panel's status line: what the card says (SHOW-134), kept when it closes.
        status: card.status,
        // The shared side panel: beside the list when wide, a drawer over it below 1180px while one is chosen.
        panelClass: `side kv-panel${card.open ? ' kv-panel-open' : ''}`,
        panelLabel: card.open ? card.title : 'Details',
        // SHOW-151: with nothing chosen, what is fixed here, only when there is any (D155); shown only
        // once today has come (hasData); with no records teachersAsOf gives none (the casts).
        summary: card.open ? null : summaryView(teachersAsOf(/** @type {Records} */ (data), /** @type {DateText} */ (today)), /** @type {DateText} */ (today), allRows, words),
        // TEACH-58: while a new school year is prepared, said above everything else on the screen.
        newYear: today && state.realToday && today !== state.realToday
            ? `For the new school year, from ${longDate(today, state.realToday)}: ${word('teachers', words)} show as they will be then, and a change to a ${word('usualSchedule', words)} starts that day. Today's coverage stays as it is.`
            : ''
    };
}

/**
 * SHOW-151 (D155): what Teachers fixes, each part only when it holds someone, the card only when one
 * does: the teachers in no room (the list's own "Not placed" group), those with a block once set to every 2, 3
 * or 4 weeks (TEACH-62), the rooms with no lead on their usual
 * schedule today, and who has no way to be messaged (teachersSummary). A teacher's name opens them.
 * @param {Readonly<Records> | null | undefined} data
 * @param {DateText} today
 * @param {{ id: Id, name: string, active: boolean, substitute: boolean, admin: boolean, placed: boolean }[]} rows
 * @param {CenterWords} words
 */
function summaryView(data, today, rows, words) {
    const unplaced = rows.filter((r) => r.active && !r.substitute && !r.admin && !r.placed).map((r) => ({ id: r.id, text: r.name }));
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
