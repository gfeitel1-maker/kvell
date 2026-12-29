import { LightningElement, api } from 'lwc';
import {
    NOT_PLACED, boardOf, cardDays, cardLine, countDay, roomCounts, weekCounts, shortWords, moveCounts, moveLine, countWords, daysWords,
    planPlacing, keptChanges, firstDayOf, holdsDay, found
} from 'c/kvellPlacing';
import { weekDays } from 'c/kvellGrid';
import { plain } from 'c/kvellSearch';
import { word } from 'c/kvellWords';
import { shortDate } from 'c/kvellDateTime';
import { youngestFirst, nameOf } from 'c/kvellRoomFacts';
import type { Records, Id, DateText } from 'kvell/types';
import type { Card, Board, Count } from 'c/kvellPlacing';

// Group consecutive working weeks without changing the source calendar.
function weekLabel(weeks: readonly number[]) {
    const runs: { first: number, last: number }[] = [];
    for (const week of weeks) {
        const prior = runs[runs.length - 1];
        if (prior && prior.last + 1 === week) prior.last = week;
        else runs.push({ first: week, last: week });
    }
    return runs.map(({ first, last }) => first === last ? 'W' + first : 'W' + first + '–' + last).join(', ');
}

const DRAG_PX = 4; // a press moved this far is a drag, not a tap
const HOLD_MS = 300; // Let a swipe start native scrolling before a deliberate touch drag.
const EDGE_PX = 56; // near the board's left or right edge, a drag scrolls it
const EDGE_STEP_PX = 14; // how far each frame of that scroll goes
const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
let tokens = 0;

/** ROOMS-706: the hand changes a move keeps, in words: "2 changes already made on Coverage for those days stay as they are." */
function keptWords(n: number) {
    if (!n) return '';
    return n === 1 ? '1 change already made on Coverage for those days stays as it is.' : `${n} changes already made on Coverage for those days stay as they are.`;
}

export type Drag = { key: string, pointerId: number, x: number, y: number, grabX: number, grabY: number, readyAt: number, moved: boolean, ghost: HTMLElement | null, over: string | null, edge: number, vertical?: number, frame: number, card: HTMLElement };

/** the move's question; `days` the day marks filled */
export type Ask = { key: string, to: Id | null | undefined, from: DateText | '', days: number[], keyboard: boolean, error: string };

export type Pending = { token: string, key: string, to: Id | null, kept: number };

/**
 * The usual-rooms board (D210, D212; ROOMS-700 to ROOMS-711): a column for every room, grouped by age
 * group and scrolling sideways, each holding the teachers who usually work there as square cards (name,
 * role, the days the card covers), with "Not placed" first and always in view. A card is dragged to another
 * room with a mouse, a finger or a pen (pointer events, never the browser's own drag and drop); before it is
 * let go both rooms show what would happen, in counts the rules give (kvellPlacing), on every day or one day as
 * chosen in Rooms' Day list in the top bar (`day`, D215, D260). Letting go asks the day it starts (no day filled in), and, for a card of more
 * than one day, its days as day marks, all filled, unfilling one to leave it where it is (D215); nothing is
 * saved until the day is picked and Move pressed, and Cancel puts the card back. Each
 * card also has "Move to…" for the keyboard, asking the room too. A room's heading opens its details
 * (`openroom`); a card's name opens the teacher's card in the screen's side panel (`openteacher`, D225,
 * ROOMS-712), the same card Teachers shows; what it saves comes back as new records, and the counts with them.
 * `cardName(teacherId)` gives the name focus goes back to when that card closes.
 *
 * Inputs: `data`, `today`, `day` and `ageGroup` (from Rooms' top bar, ROOMS-717, ROOMS-718), `saved` (the answer to a change sent with a token), `query` (the screen's one
 * search: the board jumps to the first room or person it names). Events: `save` { change } (one
 * saveRecords change with a token, ROOMS-705), `openroom` { roomId }, `openteacher` { teacherId },
 * `needdata` { date } when the first day a move applies is outside the records held (ROOMS-707).
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellUsualRooms extends LightningElement {
    _today: DateText | undefined;
    @api
    get today() {
        return this._today;
    }
    set today(value: DateText | undefined) {
        this._today = value;
        this.rebuild();
    }

    // One selected date, no ratio projections. The owner of the day commits the move.
    @api assignmentOnly = false;
    @api homeGroups = false;
    @api query = '';
    _data: Records | undefined;
    board: Board | null = null;
    /**
     * the weekday the counts are for; null for every day (ROOMS-703), picked in the top bar (D260)
     */
    @api day: number | null = null;
    /**
     * the age group whose rooms the board shows; null for all of them (ROOMS-718), picked in the top bar (D260)
     */
    @api ageGroup: Id | null = null;
    drag: Drag | null = null;
    /**
     * the column a dragged card is over
     */
    over: string | null = null;
    dragged = false; // the click that follows a drag isn't a tap
    /**
     * the card being dragged, once it has moved
     */
    lifted: string | null = null;
    ask: Ask | null = null;
    pending: Pending | null = null;
    status = '';
    focusNext: string | null = null;
    lastQuery = '';

    @api
    get data() {
        return this._data;
    }
    set data(value: Records | undefined) {
        this._data = value;
        this.rebuild();
    }

    /** The board from the records and today, whichever came last. */
    rebuild() {
        this.detailKey = null;
        this.board = this._data && this._today ? boardOf(this._data, this._today) : null;
        // A card asked about that is no longer there (moved or removed elsewhere): the question goes.
        if (this.ask && !this.board?.cards.has(this.ask.key)) this.ask = null;
    }

    _saved: { token?: string, ok?: boolean, error?: string } | undefined;
    @api
    get saved() {
        return this._saved;
    }
    set saved(value: { token?: string, ok?: boolean, error?: string } | undefined) {
        const was = this._saved;
        this._saved = value;
        const p = this.pending;
        if (!p || value?.token !== p.token) {
            // Another change answered since (an Undo in the saved line, say): what the board said is old news.
            if (!p && value && value !== was) this.status = '';
            return;
        }
        this.pending = null;
        // Done or refused: said once, by the frame (SHOW-134, D200, SHOW-790); the board adds only the changes
        // already made that the move left in place. Refused, the card goes back where it was.
        this.status = value.ok ? keptWords(p.kept) : '';
    }

    private foldedForPrint?: HTMLDetailsElement[];

    beforePrint = () => {
        if (this.foldedForPrint) return;
        this.foldedForPrint = [...this.root.querySelectorAll<HTMLDetailsElement>('details.group:not([open])')];
        for (const group of this.foldedForPrint) group.open = true;
    };

    afterPrint = () => {
        for (const group of this.foldedForPrint ?? []) group.open = false;
        this.foldedForPrint = undefined;
    };

    connectedCallback() {
        window.addEventListener('beforeprint', this.beforePrint);
        window.addEventListener('afterprint', this.afterPrint);
    }

    disconnectedCallback() {
        window.removeEventListener('beforeprint', this.beforePrint);
        window.removeEventListener('afterprint', this.afterPrint);
        this.afterPrint();
        this.stopFollowing();
        this.sizer?.disconnect();
        this.measured.clear();
        this.endDrag();
    }

    renderedCallback() {
        const q = String(this.query ?? '');
        if (q !== this.lastQuery) {
            this.lastQuery = q;
            this.jump();
        }
        this.watchTracks();
        const popup = this.root.querySelector<HTMLElement>('.kv-placement-details:not([hidden])');
        if (popup && this.detailKey) {
            this.follow(popup);
        } else this.stopFollowing();
        if (!this.focusNext) return;
        const target = (this.template as unknown as ShadowRoot).querySelector(this.focusNext) as HTMLElement | null;
        this.focusNext = null;
        if (target && popup && target.hasAttribute('data-fact')) target.focus({ preventScroll: true });
        else target?.focus();
    }

    // Names and headings may wrap differently after a sidebar, font or viewport change.
    // Observe natural content, never the sized grid tracks, so they can also shrink.
    sizer: ResizeObserver | null = null;
    measured = new Set<HTMLElement>();

    watchTracks() {
        if (typeof ResizeObserver === 'undefined') return;
        this.sizer ??= new ResizeObserver(() => this.fitTracks());
        const nodes = new Set(this.root.querySelectorAll<HTMLElement>('.group .card-name, .group .column-head'));
        for (const old of this.measured) if (!nodes.has(old)) this.sizer.unobserve(old);
        for (const node of nodes) if (!this.measured.has(node)) this.sizer.observe(node);
        const changed = nodes.size !== this.measured.size || [...nodes].some(node => !this.measured.has(node));
        this.measured = nodes;
        if (changed) this.fitTracks();
    }

    fitTracks() {
        const lanes = this.root.querySelector<HTMLElement>('.lanes');
        if (!lanes) return;
        let title = 0;
        let person = 0;
        for (const el of this.measured) {
            if (el.classList.contains('column-head')) title = Math.max(title, el.offsetHeight);
            else person = Math.max(person, el.offsetHeight);
        }
        // Size layout tracks from the shared controls, including the actual border at this zoom.
        const card = lanes.querySelector<HTMLElement>('.group .kv-person');
        const row = person && card ? person + card.offsetHeight - card.clientHeight : 0;
        for (const column of lanes.querySelectorAll<HTMLElement>('.group .column')) {
            column.style.gridTemplateRows = title ? title + 'px auto' : '';
            const slots = column.querySelector<HTMLElement>('.cards');
            if (slots) slots.style.gridAutoRows = row ? row + 'px' : '';
        }
        this.positionPopup();
    }

    get root() {
        return (this.template as unknown as ShadowRoot);
    }

    /** ROOMS-700's move: said in the center's word for a room. */
    get oldRoomHint() {
        return `The old ${word('room', this.words)} keeps the days before it`;
    }

    get words() {
        return this._data?.words;
    }

    get hasData() {
        return Boolean(this.board);
    }

    // ---------- the counts (ROOMS-703, ROOMS-715) ----------

    /** The day the counts are for: one weekday the center opens, or null for every day (where the board starts, D215). */
    get shownDay() {
        const open = weekDays(this._data?.center);
        return this.day && open.includes(this.day) ? this.day : null;
    }

    // ---------- the age groups shown (ROOMS-718, D238) ----------

    /** The age groups the center has, in its order (youngest first, ROOMS-6). */
    get ageGroups() {
        return youngestFirst(this._data?.ageGroups, this._data?.rooms ?? []);
    }

    /** The age group the board is narrowed to, while the center still has it; null for all of them. */
    get shownAgeGroup() {
        return this.ageGroup && this.ageGroups.some((g) => g.id === this.ageGroup) ? this.ageGroup : null;
    }

    /**
     * PRINT-1 (D248): on paper the top bar's Day and Age group are left off, so what they have chosen prints over the
     * board as one plain line, such as "Every day · All age groups" or "Wednesday · Toddlers".
     */
    get printFilters() {
        const day = this.shownDay === null ? 'Every day' : DAY_NAMES[this.shownDay];
        if (!this.ageGroups.length) return day;
        const chosen = this.ageGroups.find((g) => g.id === this.shownAgeGroup);
        return `${day} · ${chosen ? nameOf(chosen) : `All ${word('ageGroups', this.words)}`}`;
    }

    /**
     * ROOMS-718: the search names nothing among the rooms shown but a room or person the age group chosen hides: it
     * says where ("Bumblebees is in Toddlers, not shown."), so the admin knows to choose All.
     */
    get hiddenText() {
        if (!this.board || this.shownAgeGroup === null || this.found.first !== null) return '';
        const all = found(this.board, this.query, plain);
        if (all.first === null) return '';
        const group = this.board.groups.find((g) => g.rooms.some((c) => c.id === all.first));
        const column = group?.rooms.find((c) => c.id === all.first);
        if (!group || !column) return '';
        const card = column.cards.find((c) => all.cards.has(c.key));
        const name = all.rooms.has(column.id) ? column.name : card?.name ?? column.name;
        return `${name} is in ${group.name}, not shown.`;
    }

    get counts(): Map<Id, Count> {
        if (this.assignmentOnly) return new Map();
        if (!this._data || !this.today) return new Map();
        const day = this.shownDay;
        if (day === null) return weekCounts(this._data, this.today, weekDays(this._data.center));
        const date = countDay(this._data, this.today, day);
        return date ? roomCounts(this._data, date) : new Map();
    }

    /** The card being moved (dragged over a room, or asked about), and where to. */
    get moving() {
        if (this.lifted && this.over !== null) return { key: this.lifted, to: this.over };
        if (this.ask && this.ask.to !== undefined) return { key: this.ask.key, to: this.ask.to ?? NOT_PLACED };
        return null;
    }

    /**
     * the last preview, kept for one redraw's several readers
     */
    previewKept: { key: string, data: Records | undefined, value: { counts: ReturnType<typeof moveCounts>, line: string } | null } | null = null;

    /** ROOMS-703: both rooms' counts if the card moving were let go where it is. */
    get preview() {
        if (this.assignmentOnly) return null;
        const m = this.moving;
        const card = m && this.board?.cards.get(m.key);
        if (!m || !card || !this._data || !this.today) return null;
        const to = m.to === NOT_PLACED ? null : m.to;
        if ((card.roomId ?? null) === to) return null;
        // ROOMS-716: while the move is asked, only the days filled move.
        const days = this.ask && this.ask.key === card.key && card.weekdays.length ? this.askDays : undefined;
        // With no day filled nothing moves, so there is nothing to say yet.
        if (days && !days.length) return null;
        const key = [card.key, to, this.shownDay, days?.join(',') ?? '', this.today].join('|');
        const kept = this.previewKept;
        if (kept && kept.key === key && kept.data === this._data) return kept.value;
        const counts = moveCounts(this._data, this.today, card, to, this.shownDay, days);
        const value = { counts, line: moveLine(this._data, counts) };
        this.previewKept = { key, data: this._data, value };
        return value;
    }

    // ---------- the columns (ROOMS-700, ROOMS-701) ----------

    get found(): { rooms: Set<Id>, cards: Set<string>, first: string | null } { // the search's answer, empty when there is no board
        // ROOMS-709, ROOMS-718: the search jumps among the rooms shown.
        return this.board ? found({ ...this.board, groups: this.shownGroups }, this.query, plain) : { rooms: new Set(), cards: new Set(), first: null };
    }

    /**
     * A card as the board draws it.
     * @param pendingHere drawn where it is being moved to, until saved or cancelled
     */
    cardView(card: Card, hits: { cards: Set<string> }, pendingHere: boolean) {
        const days = cardDays(card, this._data);
        const line = cardLine(card, String(this.today));
        const moving = this.lifted === card.key;
        return {
            key: card.key,
            personId: card.teacherId,
            collapsed: this.detailKey !== card.key,
            expanded: this.detailKey === card.key,
            details: this.detailKey === card.key ? this.facts(card, line, days.words) : [],
            name: card.name,
            line,
            // ROOMS-701, ROOMS-717: filled for the days the card covers.
            marks: days.marks.map((m) => ({ ...m, className: m.on ? 'day-mark day-mark_small day-mark_filled' : 'day-mark day-mark_small' })),
            daysWords: days.words,
            className: `card${pendingHere ? ' card_pending' : ''}${moving ? ' card_lifted' : ''}${hits.cards.has(card.key) ? ' card_found' : ''}`,
            label: `${card.name}, ${line}, ${days.words}${pendingHere ? ', moving here, not saved yet' : ''}`,
            moveLabel: `Move ${card.name} to another ${word('room', this.words)}`
        };
    }

    /**
     * The cards a column draws: its own, less one being moved out (asked about or saving), plus one being
     * moved in.
     */
    cardsFor(cards: Card[], id: Id) {
        const hits = this.found;
        const away = this.awayCard;
        const own = cards.filter((c) => !(away && away.key === c.key && away.to !== id)).map((c) => this.cardView(c, hits, false));
        const coming = away && away.to === id ? this.board?.cards.get(away.key) : null;
        if (coming && (coming.roomId ?? NOT_PLACED) !== id) own.push(this.cardView(coming, hits, true));
        return own;
    }

    /** A card the admin is moving (asked about with a room chosen, or saving): drawn in its new room meanwhile. */
    get awayCard() {
        if (this.pending) return { key: this.pending.key, to: this.pending.to ?? NOT_PLACED };
        if (this.ask && this.ask.to !== undefined) return { key: this.ask.key, to: this.ask.to ?? NOT_PLACED };
        return null;
    }

    private collapsedAt?: string;
    private emptyOpen = false;
    private otherRolesOpen = false;

    toggleTray(event: { currentTarget: HTMLElement }) {
        if (event.currentTarget.dataset['tray'] === 'other') this.otherRolesOpen = !this.otherRolesOpen;
        else {
            const tray = this.notPlaced;
            this.emptyOpen = !tray.sections[0].count && !tray.sections[0].expanded;
            this.collapsedAt = tray.sections[0].expanded ? tray.signature : undefined;
        }
    }

    get notPlaced() {
        const cards = this.cardsFor((this.board as Board).notPlaced, NOT_PLACED);
        const other = new Set(this._data?.teachers?.filter(t => t.placementFacts?.otherRole).map(t => t.id));
        const secondary = cards.filter(c => other.has(c.personId));
        const primary = cards.filter(c => !other.has(c.personId));
        const over = this.over === NOT_PLACED && Boolean(this.lifted);
        const signature = JSON.stringify(primary.map(c => c.key));
        const section = (key: string, label: string, items: typeof cards, open: boolean) => {
            const expanded = Boolean(this.foldedForPrint) || open || items.some(c => this.found.cards.has(c.key));
            return {key, label, expanded, empty: expanded && !items.length, hidden: !expanded, count: items.length, cards: expanded ? items : []};
        };
        const sections = [section('unplaced', 'Not placed', primary, over || (this.collapsedAt !== signature && (primary.length > 0 || this.emptyOpen)))];
        if (secondary.length) sections.push(section('other', 'Other roles', secondary, this.otherRolesOpen));
        return {
            sections, signature,
            className: `column column_out${over ? ' column_over' : ''}`,
            would: over ? this.preview?.line ?? '' : ''
        };
    }

    /**
     * ROOMS-718: the board's groups of rooms, narrowed to the age group chosen: only the rooms that have it (a room
     * with several groups under its own heading, "Toddlers, Twos"), and no group left empty.
     */
    get shownGroups() {
        const board = this.board as Board;
        const id = this.shownAgeGroup;
        if (id === null) return board.groups;
        const has = new Set((this._data?.rooms ?? []).filter((r) => (r.ageGroupIds ?? []).includes(id)).map((r) => r.id));
        return board.groups.map((g) => ({ ...g, rooms: g.rooms.filter((col) => has.has(col.id)) })).filter((g) => g.rooms.length);
    }

    get groups() {
        const counts = this.counts;
        const hits = this.found;
        const preview = this.preview;
        const groups = this.shownGroups.map((g, gi) => ({
            key: g.key,
            name: g.name,
            headingId: `group-${gi}`,
            total: g.rooms.length + ' ' + word(g.rooms.length === 1 ? 'room' : 'rooms', this.words),
            rooms: g.rooms.map((col) => {
                const after = preview?.counts.rooms.find((r) => r.id === col.id)?.then ?? null;
                const c = after ?? counts.get(col.id) ?? null;
                const over = this.over === col.id && Boolean(this.lifted);
                return {
                    id: col.id,
                    name: col.name,
                    inactive: col.inactive,
                    cards: this.cardsFor(col.cards, col.id),
                    gaps: [] as string[],
                    countWords: countWords(c),
                    would: after ? `would be ${countWords(after)}${shortWords(after)}` : '',
                    // ROOMS-715: retain shortage detail on paper and in the accessible label.
                    shortLine: !after && c?.shortDays && c.short ? shortWords(c).replace(/^, s/, 'S') : '',
                    className: `column${over ? ' column_over' : ''}${hits.rooms.has(col.id) ? ' column_found' : ''}${after ? ' column_would' : ''}${col.inactive ? ' column_inactive' : ''}`,
                    // PRINT-4 (D248): keep the staffing count on paper, "2 of 3", and short when no line under says so.
                    printCount: countWords(c) + (c?.short && !(!after && c.shortDays) ? shortWords(c) : ''),
                    headLabel: `${col.name}${c ? `, ${countWords(c)}${shortWords(c)}` : ''}${col.inactive ? ', inactive' : ''}. Open its details.`
                };
            })
        }));
        // A blank row is space to drop, never a staffing rule or a synthetic person.
        const rooms = groups.flatMap(group => group.rooms);
        // Four visible places across all departments. Larger rosters grow without hiding staff.
        const rows = rooms.reduce((max, room) => Math.max(max, room.cards.length), 4);
        for (const room of rooms) {
            room.gaps = Array.from({ length: rows - room.cards.length }, (_, i) => 'gap-' + i);
        }
        return groups;
    }

    get moveLineText() {
        return this.lifted ? this.preview?.line ?? '' : '';
    }

    // ---------- search (ROOMS-709) ----------

    jump() {
        const first = this.found.first;
        if (first === null) return;
        const column = this.root.querySelector(`[data-column="${first}"]`) as HTMLElement | null;
        const board = this.root.querySelector('.board') as HTMLElement | null;
        if (!column || !board) return;
        const out = this.root.querySelector('.column_out') as HTMLElement | null;
        for (const group of this.root.querySelectorAll<HTMLDetailsElement>('details.group:not([open])')) {
            if (group.querySelector('.card_found, .column_found')) group.open = true;
        }
        column.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        board.scrollLeft = Math.max(0, column.offsetLeft - (out?.offsetWidth ?? 0) - 8);
    }

    // ---------- opening a room or a teacher (ROOMS-712) ----------

    openRoom(event: Event & { currentTarget: HTMLElement }) {
        this.dispatchEvent(new CustomEvent('openroom', { detail: { roomId: event.currentTarget.dataset['id'] } }));
    }

    /**
     * ROOMS-712 (D225): a card's name opens its summary. Choosing a detail opens the same record
     * Teachers shows. The board remembers which name opened it, for focus to go back to (cardName).
     */
    openCard(event: MouseEvent & { currentTarget: HTMLElement }) {
        if (this.dragged) {
            this.dragged = false;
            return;
        }
        const card = this.board?.cards.get(String(event.currentTarget.dataset['key']));
        if (!card) return;
        this.opener = { key: card.key, teacherId: card.teacherId };
        this.detailKey = this.detailKey === card.key ? null : card.key;
        if (this.detailKey) this.focusNext = '[data-fact]';
    }

    detailKey: string | null = null;
    popup: HTMLElement | null = null;

    // The top layer escapes the scrolling unplaced list without changing the card or its neighbours.
    follow(popup: HTMLElement) {
        if (popup !== this.popup) {
            this.stopFollowing();
            this.popup = popup;
            popup.showPopover?.();
            window.addEventListener('resize', this.positionPopup);
            window.addEventListener('scroll', this.positionPopup, true);
            window.addEventListener('pointerdown', this.dismissOutside, true);
        }
        this.positionPopup();
    }

    dismissOutside = (event: PointerEvent) => {
        const card = this.popup?.closest('li');
        if (card && !event.composedPath().includes(card)) this.detailKey = null;
    };

    stopFollowing() {
        if (!this.popup) return;
        if (this.popup.isConnected) this.popup.hidePopover?.();
        this.popup = null;
        window.removeEventListener('resize', this.positionPopup);
        window.removeEventListener('scroll', this.positionPopup, true);
        window.removeEventListener('pointerdown', this.dismissOutside, true);
    }

    positionPopup = () => {
        const box = this.popup;
        const card = box?.closest('li');
        if (!box || !card) return;
        const r = card.getBoundingClientRect();
        const list = card.closest('.column_out')?.getBoundingClientRect();
        if (r.top > window.innerHeight || r.bottom < 0 || (list && (r.top > list.bottom || r.bottom < list.top))) {
            this.detailKey = null;
            return;
        }
        const gap = parseFloat(getComputedStyle(box).getPropertyValue('--kv-space-2')) || 0;
        const below = r.bottom + gap;
        const above = r.top - gap - box.offsetHeight;
        const top = below + box.offsetHeight <= window.innerHeight - gap ? below : above;
        box.style.left = Math.max(gap, Math.min(r.left, window.innerWidth - box.offsetWidth - gap)) + 'px';
        box.style.top = Math.max(gap, Math.min(top, window.innerHeight - box.offsetHeight - gap)) + 'px';
    };

    facts(card: Card, line: string, days: string) {
        const teacher = this._data?.teachers?.find(t => t.id === card.teacherId);
        const info = teacher?.placementFacts;
        const rows = [{ label: 'Role', value: line }];
        if (info?.workingWeeks) {
            rows.push({ label: '', value: weekLabel(info.workingWeeks) || 'No working weeks' });
        } else if (days) rows.push({ label: 'Schedule', value: days });
        if (info?.preference) rows.push({ label: 'Preference', value: info.preference });
        if (info?.certifications?.length) rows.push({ label: 'Certifications', value: info.certifications.join(' · ') });
        return rows.map(row => ({ ...row, key: row.label || 'Working weeks' }));
    }

    closeDetails(event: FocusEvent) {
        if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) this.detailKey = null;
    }

    openRecord() {
        const card = this.detailKey && this.board?.cards.get(this.detailKey);
        if (!card) return;
        this.detailKey = null;
        this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: card.teacherId } }));
    }

    /** The card name that last opened a teacher's card, by its card and its teacher. */
    opener: { key: string, teacherId: string } | null = null;

    /**
     * ROOMS-712: where focus goes back to when a teacher's card closes: the card name that opened it, or, when a change
     * made there redrew the board under another card (a block changed from a later day), that teacher's card in the
     * same room, else their first card; with none on the board, the board's own heading, so focus is never lost.
     */
    @api
    cardName(teacherId: string): HTMLElement | null {
        const opener = this.opener?.teacherId === teacherId ? this.opener : { key: teacherId, teacherId };
        // The template is this component's shadow root; each card's name is a button with its card's key (the cast).
        const names = [...(this.root.querySelectorAll('.card-name[data-key]') as NodeListOf<HTMLElement>)];
        // A card's key starts with its teacher, then its kind and room (kvellPlacing).
        const placeOf = (key: string) => key.split('|').slice(0, 3).join('|');
        return names.find((n) => n.dataset['key'] === opener.key)
            ?? names.find((n) => placeOf(String(n.dataset['key'])) === placeOf(opener.key))
            ?? names.find((n) => String(n.dataset['key']).split('|')[0] === teacherId)
            // The board itself (tabindex -1), there whenever it is drawn (the cast).
            ?? (this.root.querySelector('.board') as HTMLElement | null);
    }

    /**
     * ROOMS-712: where focus goes back to when a room opened from its heading closes: that heading, or, with the
     * room no longer on the board, the board itself, so focus is never lost.
     */
    @api
    roomHead(roomId: string): HTMLElement | null {
        // The template is this component's shadow root; each heading is a button with its room's id (the cast).
        const heads = [...(this.root.querySelectorAll('.column-head[data-id]') as NodeListOf<HTMLElement>)];
        return heads.find((h) => h.dataset['id'] === roomId)
            // The board itself (tabindex -1), there whenever it is drawn (the cast).
            ?? (this.root.querySelector('.board') as HTMLElement | null);
    }

    // ---------- the move's question (ROOMS-704, ROOMS-705) ----------

    get asking() {
        return Boolean(this.ask);
    }

    get askCard() {
        return this.ask ? this.board?.cards.get(this.ask.key) ?? null : null;
    }

    get askTitle() {
        const card = this.askCard;
        if (!card || !this.ask) return '';
        if (this.ask.to === undefined) return `Move ${card.name}`;
        return `Move ${card.name} to ${this.placeName(this.ask.to)}`;
    }

    placeName(id: Id | null | undefined) {
        if (!id) return 'Not placed';
        return (this._data?.rooms ?? []).find((r) => r.id === id)?.name?.trim() || `(no name)`;
    }

    get asksForStart() {
        return !this.assignmentOnly;
    }

    get askKeyboard() {
        return Boolean(this.ask?.keyboard);
    }

    /** Move to…'s rooms: Not placed, then every active room by its group. */
    get roomChoices() {
        const card = this.askCard;
        const chosen = this.ask?.to;
        const list = [{ value: NOT_PLACED, label: 'Not placed' }];
        for (const g of this.board?.groups ?? []) {
            for (const r of g.rooms) if (!r.inactive) list.push({ value: r.id, label: `${r.name} (${g.name})` });
        }
        return [{ value: '-', label: `Choose a ${word('room', this.words)}`, disabled: true }, ...list]
            .filter((o) => o.value !== (card?.roomId ?? NOT_PLACED))
            .map((o) => ({ ...o, key: `to-${o.value}`, selected: chosen === undefined ? o.value === '-' : o.value === (chosen ?? NOT_PLACED) }));
    }

    chooseTo(event: Event & { target: HTMLSelectElement }) {
        if (!this.ask) return;
        const v = event.target.value;
        this.ask = { ...this.ask, to: v === NOT_PLACED ? null : v, error: '' };
    }

    /** The card asked about, while its question shows (a question whose card went is dropped with it). */
    get asked() {
        return this.askCard as Card;
    }

    get askManyDays() {
        return !this.homeGroups && this.asked.weekdays.length > 1;
    }

    /** ROOMS-704, ROOMS-717: the card's days as day marks, filled for the days that move. */
    get dayMarks() {
        const days = this.ask?.days ?? [];
        return this.asked.weekdays.map((d) => ({
            key: `move-${d}`, day: String(d), short: DAY_SHORT[d], label: DAY_NAMES[d], pressed: String(days.includes(d)), className: 'day-mark kv-focus'
        }));
    }

    /** ROOMS-704: a day mark pressed fills or unfills it; an unfilled day stays where it is. */
    toggleDay(event: Event & { currentTarget: HTMLElement }) {
        if (!this.ask) return;
        const d = Number(event.currentTarget.dataset['day']);
        const days = this.ask.days.includes(d) ? this.ask.days.filter((x) => x !== d) : [...this.ask.days, d];
        this.ask = { ...this.ask, days, error: '' };
        this.askForDay();
    }

    /** The days the move is for: the card's days still filled. */
    get askDays() {
        const card = this.askCard;
        if (!card) return [];
        return card.weekdays.filter((d) => this.ask?.days.includes(d));
    }

    /** ROOMS-704: the days left unfilled stay in the old room, said under the marks; with none filled, that one must be. */
    get daysText() {
        const card = this.askCard;
        if (!card || !this.askManyDays) return '';
        const kept = card.weekdays.filter((d) => !this.ask?.days.includes(d));
        if (!kept.length) return '';
        if (kept.length === card.weekdays.length) return 'Keep at least one day filled.';
        return card.roomId ? `${daysWords(kept)} stay in ${this.placeName(card.roomId)}.` : `${daysWords(kept)} stay where they are.`;
    }

    get daysClass() {
        return this.askManyDays && !this.askDays.length ? 'kv-error' : 'kv-label';
    }

    /** ROOMS-705: the new days for a card with none (on shift nowhere, no room): every day the center opens. */
    get askNoDays() {
        return Boolean(this.askCard && !this.askCard.weekdays.length);
    }

    get noDaysText() {
        const c = this._data?.center;
        return this.askNoDays && c?.openTime && c.closeTime ? `${daysWords(weekDays(c))}, the ${word('center', this.words)}'s hours. Change them on their card after.` : '';
    }

    chooseFrom(event: Event & { target: HTMLInputElement }) {
        if (!this.ask) return;
        this.ask = { ...this.ask, from: event.target.value || '', error: '' };
        this.askForDay();
    }

    /** ROOMS-707: the first day a move applies is read from its own records before it is sent. */
    askForDay() {
        const first = this.askFirstDay;
        if (first && !holdsDay(this._data, first)) this.dispatchEvent(new CustomEvent('needdata', { detail: { date: first } }));
    }

    get askFirstDay() {
        const from = this.ask?.from;
        if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !this.askCard) return null;
        const days = this.askNoDays ? weekDays(this._data?.center) : this.askDays;
        return firstDayOf(this._data, from, days);
    }

    get waitingForDay() {
        if (this.assignmentOnly) return false;
        const first = this.askFirstDay;
        return Boolean(first && !holdsDay(this._data, first));
    }

    get askCounts() {
        return this.preview?.line ?? '';
    }

    /** ROOMS-706: how many hand changes on Coverage the move keeps, said once a day is picked. */
    get askKept() {
        if (this.assignmentOnly) return '';
        const card = this.askCard;
        const from = this.ask?.from;
        if (!card || !from || !/^\d{4}-\d{2}-\d{2}$/.test(from) || this.waitingForDay) return '';
        return keptWords(keptChanges(this._data, card.teacherId, from, card.weekdays.length ? this.askDays : weekDays(this._data?.center)));
    }

    get askNote() {
        if (this.ask?.error) return '';
        if (this.homeGroups) return 'Changes the home group. Daily coverage stays as planned.';
        if (this.waitingForDay) return `Reading ${shortDate(this.askFirstDay, this.today)}'s records…`;
        return '';
    }

    get cannotMove() {
        const a = this.ask;
        return !a || !a.from || a.to === undefined || this.waitingForDay || (Boolean(this.askCard?.weekdays.length) && !this.askDays.length);
    }

    get askError() {
        return this.ask?.error;
    }

    /**
     * ROOMS-704: a card let go over another room, or Move to… pressed: asks the day it starts.
     * @param to undefined: Move to…, which asks the room too
     */
    startAsk(key: string, to: Id | null | undefined) {
        // D215: every day of the card filled to start, so dropping it plainly means every day.
        this.ask = { key, to, from: this.assignmentOnly ? this.today ?? '' : '', days: [...(this.board?.cards.get(key)?.weekdays ?? [])], keyboard: to === undefined, error: '' };
        this.focusNext = to === undefined ? 'select[data-field="to"]' : this.assignmentOnly ? '[data-action="confirm-move"]' : 'c-kvell-date-field[data-field="from"]';
    }

    moveTo(event: Event & { currentTarget: HTMLElement }) {
        const key = String(event.currentTarget.dataset['key']);
        this.detailKey = null;
        this.moveOpener = `[data-key="${key}"] .card-name`;
        this.startAsk(key, undefined);
    }

    moveOpener: string | null = null;

    cancelAsk() {
        const card = this.askCard;
        this.ask = null;
        this.status = '';
        this.focusNext = this.moveOpener ?? (card ? `[data-key="${card.key}"] .card-name` : null);
        this.moveOpener = null;
    }

    askKey(event: KeyboardEvent) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.cancelAsk();
        }
    }

    /** ROOMS-705: Move: one change with its token, said once it is answered. */
    confirmMove() {
        const a = this.ask;
        const card = this.askCard;
        if (!a || !card || !this._data || !this.today || a.to === undefined) return;
        const days = card.weekdays.length ? this.askDays : weekDays(this._data.center);
        if (this.assignmentOnly) {
            this.dispatchEvent(new CustomEvent('placement', { detail: { teacherId: card.teacherId, roomId: a.to, date: this.today } }));
            return;
        }
        const plan = planPlacing(this._data, this.today, { card, to: a.to, from: a.from, weekdays: days });
        if (!plan.ok) {
            this.ask = { ...a, error: plan.why };
            return;
        }
        if (!plan.change) {
            this.ask = null;
            this.status = plan.said;
            return;
        }
        const token = `placing-${++tokens}`;
        this.pending = { token, key: card.key, to: a.to, kept: plan.kept };
        this.ask = null;
        this.status = plan.said;
        this.focusNext = '.board';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { ...plan.change, token } } }));
    }

    // ---------- dragging (ROOMS-702) ----------

    /**
     * A card pressed. The press is followed wherever the pointer goes, on the window, until it is let go or
     * taken back, so a press that leaves the card at once still ends (ROOMS-702). The pointer is held only
     * once the press becomes a drag (moveCard): held from the press, the browser sends the click to the card
     * rather than the name pressed, and a teacher's name never opens their card (ROOMS-712).
     */
    pressCard(event: PointerEvent & { currentTarget: HTMLElement }) {
        // A press never left unfinished: one still going ends before another starts.
        this.endDrag();
        if (event.button !== 0 && event.pointerType === 'mouse') return;
        if (this.pending || this.ask) return;
        // The Move to… button is pressed, not dragged.
        if ((event.target as HTMLElement).closest?.('[data-action="move-to"], [data-fact]')) return;
        this.dragged = false;
        const card = event.currentTarget;
        const at = card.getBoundingClientRect();
        this.drag = { key: String(card.dataset['key']), pointerId: event.pointerId, x: event.clientX, y: event.clientY, grabX: event.clientX - at.left, grabY: event.clientY - at.top,
            readyAt: event.pointerType === 'touch' ? performance.now() + HOLD_MS : 0, moved: false, ghost: null, over: null, edge: 0, frame: 0, card };
        if (event.pointerType === 'touch') window.addEventListener('touchmove', this.keepDrag, { passive: false });
        window.addEventListener('pointermove', this.onPointerMove);
        window.addEventListener('pointerup', this.onPointerUp);
        window.addEventListener('pointercancel', this.onPointerCancel);
    }

    /** The window's pointer events, while a card is pressed (pressCard, endDrag). */
    keepDrag = (event: TouchEvent) => {
        if (this.drag?.moved && event.cancelable) event.preventDefault();
    };
    onPointerMove = (event: PointerEvent) => this.moveCard(event);
    onPointerUp = (event: PointerEvent) => this.releaseCard(event);
    onPointerCancel = (event: PointerEvent) => this.cancelCard(event);

    moveCard(event: PointerEvent) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        // A mouse moving with no button down was let go where the board never heard it (a menu or an alert took
        // the release, a ctrl-click): the press ends there, nothing moved and nothing asked.
        if (event.pointerType === 'mouse' && event.buttons === 0) {
            this.endDrag();
            return;
        }
        if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_PX) return;
        if (performance.now() < drag.readyAt) {
            this.endDrag();
            return;
        }
        event.preventDefault();
        if (!drag.moved) {
            this.detailKey = null;
            drag.moved = true;
            drag.card.setPointerCapture?.(event.pointerId);
            this.lifted = drag.key;
            // A cloned custom element does not carry its rendered shadow tree.
            const ghost = document.createElement('div');
            ghost.className = 'kv-person';
            const name = drag.card.querySelector('.card-name');
            if (name) {
                const label = document.createElement('span');
                label.className = 'kv-person-name';
                label.textContent = name.textContent;
                ghost.appendChild(label);
            }
            ghost.classList.add('kv-drag-ghost');
            ghost.setAttribute('aria-hidden', 'true');
            ghost.style.boxSizing = 'border-box'; // its width is the card's whole width
            ghost.style.width = `${drag.card.getBoundingClientRect().width}px`;
            (this.root.querySelector('.kv-drag-layer') as HTMLElement).appendChild(ghost);
            drag.ghost = ghost;
        }
        if (drag.ghost) drag.ghost.style.transform = `translate(${event.clientX - drag.grabX}px, ${event.clientY - drag.grabY}px)`;
        drag.x = event.clientX;
        drag.y = event.clientY;
        this.hitTest();
        // Near the board's edge, it scrolls on its own while the card is held there.
        const board = this.root.querySelector('.board') as HTMLElement | null;
        const r = board?.getBoundingClientRect();
        drag.vertical = event.clientY > window.innerHeight - EDGE_PX ? 1 : event.clientY < EDGE_PX ? -1 : 0;
        drag.edge = r && event.clientY >= r.top && event.clientY <= r.bottom ? (event.clientX > r.right - EDGE_PX ? 1 : event.clientX < r.left + EDGE_PX + this.outWidth() ? -1 : 0) : 0;
        if ((drag.edge || drag.vertical) && !drag.frame) drag.frame = requestAnimationFrame(() => this.edgeScroll());
    }

    outWidth() {
        return (this.root.querySelector('.column_out') as HTMLElement | null)?.offsetWidth ?? 0;
    }

    edgeScroll() {
        const drag = this.drag;
        if (!drag) return;
        drag.frame = 0;
        const board = this.root.querySelector('.board') as HTMLElement | null;
        if ((!drag.edge && !drag.vertical) || !board) return;
        if (drag.vertical) window.scrollBy(0, drag.vertical * EDGE_STEP_PX);
        board.scrollLeft += drag.edge * EDGE_STEP_PX;
        this.hitTest();
        drag.frame = requestAnimationFrame(() => this.edgeScroll());
    }

    /** Which column the pointer is over: its rectangle as drawn now, so a board scrolled meanwhile still hits true. */
    hitTest() {
        const drag = this.drag;
        if (!drag) return;
        const board = (this.root.querySelector('.board') as HTMLElement | null)?.getBoundingClientRect();
        const inBoard = board && drag.x >= board.left && drag.x <= board.right && drag.y >= board.top && drag.y <= board.bottom;
        let hit: string | null = null;
        if (inBoard) {
            // Not placed is drawn over the rooms scrolled under it, so it is asked first.
            const columns = [...this.root.querySelectorAll('[data-column]')].sort((a, b) => (b.classList.contains('column_out') ? 1 : 0) - (a.classList.contains('column_out') ? 1 : 0));
            for (const el of columns) {
                const r = el.getBoundingClientRect();
                if (drag.x >= r.left && drag.x <= r.right && drag.y >= r.top && drag.y <= r.bottom) {
                    hit = String((el as HTMLElement).dataset['column']);
                    break;
                }
            }
        }
        const card = this.board?.cards.get(drag.key);
        // Over its own room, or an inactive one, a card goes nowhere.
        const inactive = hit && hit !== NOT_PLACED && (this._data?.rooms ?? []).find((r) => r.id === hit)?.active === false;
        if (hit !== null && (inactive || hit === (card?.roomId ?? NOT_PLACED))) hit = null;
        if (hit !== this.over) this.over = hit;
    }

    releaseCard(event: PointerEvent) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        const over = this.over;
        const moved = drag.moved;
        this.endDrag();
        if (!moved) return;
        this.dragged = true;
        setTimeout(() => {
            this.dragged = false;
        });
        if (over !== null) this.startAsk(drag.key, over === NOT_PLACED ? null : over);
    }

    /** The browser took the pointer back (a scroll, a system gesture): nothing moves. */
    cancelCard(event: PointerEvent) {
        if (!this.drag || event.pointerId !== this.drag.pointerId) return;
        if (this.drag.moved) this.dragged = true;
        this.endDrag();
    }

    boardKey(event: KeyboardEvent) {
        if (event.key === 'Escape' && this.detailKey) {
            const key = this.detailKey;
            this.detailKey = null;
            this.cardName(this.board?.cards.get(key)?.teacherId ?? '')?.focus();
            return;
        }
        if (event.key !== 'Escape' || !this.drag) return;
        if (this.drag.moved) this.dragged = true;
        this.endDrag();
    }

    endDrag() {
        window.removeEventListener('touchmove', this.keepDrag);
        window.removeEventListener('pointermove', this.onPointerMove);
        window.removeEventListener('pointerup', this.onPointerUp);
        window.removeEventListener('pointercancel', this.onPointerCancel);
        if (this.drag?.frame) cancelAnimationFrame(this.drag.frame);
        this.drag?.ghost?.remove();
        this.drag = null;
        this.over = null;
        this.lifted = null;
    }

    get hasStatus() {
        return Boolean(this.status);
    }

    get notPlacedLabel() {
        return `Not placed: ${word('teachers', this.words)} in no ${word('room', this.words)}`;
    }

    get boardLabel() {
        const rooms = word('rooms', this.words);
        return `${rooms.charAt(0).toUpperCase()}${rooms.slice(1)}: drag a card to another ${word('room', this.words)}, or use its Move to…`;
    }

    get emptyText() {
        const id = this.shownAgeGroup;
        if (id !== null && this.board?.groups.length) {
            // ROOMS-718: rooms there are, none of them in the age group chosen.
            const name = this.ageGroups.find((g) => g.id === id)?.name;
            return `No ${word('rooms', this.words)} in ${nameOf({ name })}.`;
        }
        return `No ${word('rooms', this.words)} yet. Add a ${word('room', this.words)} to place ${word('teachers', this.words)}.`;
    }

    get hasColumns() {
        return Boolean(this.board && this.shownGroups.length);
    }
}
