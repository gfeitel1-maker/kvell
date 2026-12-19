// @ts-check
/** @import { Records, Id, DateText } from 'kvell/types' */
/** @typedef {HTMLElement & { data?: Records, today?: DateText, saved?: unknown, open: (id: Id) => void, close: () => void }} TeacherCard the teacher's card element (kvellTeacherCard), as the board uses it */
/** @import { Card, Board, Count } from 'c/kvellPlacing' */
import { LightningElement, api } from 'lwc';
import {
    NOT_PLACED, boardOf, cardDays, cardLine, countDay, roomCounts, weekCounts, shortWords, moveCounts, moveLine, countWords, dotsOf, daysWords,
    planPlacing, keptChanges, firstDayOf, holdsDay, found
} from 'c/kvellPlacing';
import { weekDays } from 'c/kvellGrid';
import { plain } from 'c/kvellSearch';
import { word } from 'c/kvellWords';
import { shortDate } from 'c/kvellDateTime';

const DRAG_PX = 4; // a press moved this far is a drag, not a tap
const GHOST_GAP_PX = 12; // the dragged card rides this far above the pointer, clear of what it is over
const EDGE_PX = 56; // near the board's left or right edge, a drag scrolls it
const EDGE_STEP_PX = 14; // how far each frame of that scroll goes
const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
let tokens = 0;

/**
 * ROOMS-706: the hand changes a move keeps, in words: "2 changes already made on Coverage for those days stay as they are."
 * @param {number} n
 */
function keptWords(n) {
    if (!n) return '';
    return n === 1 ? '1 change already made on Coverage for those days stays as it is.' : `${n} changes already made on Coverage for those days stay as they are.`;
}

/**
 * The usual-rooms board (D210, D212; ROOMS-700 to ROOMS-711): a column for every room, grouped by age
 * group and scrolling sideways, each holding the teachers who usually work there as square cards (name,
 * role, the days the card covers), with "Not placed" first and always in view. A card is dragged to another
 * room with a mouse, a finger or a pen (pointer events, never the browser's own drag and drop); before it is
 * let go both rooms show what would happen, in counts the rules give (kvellPlacing), on every day or one day as
 * chosen at the top (D215). Letting go asks the day it starts (no day filled in), and, for a card of more
 * than one day, its days as day marks, all filled, unfilling one to leave it where it is (D215); nothing is
 * saved until the day is picked and Move pressed, and Cancel puts the card back. Each
 * card also has "Move to…" for the keyboard, asking the room too. A room's heading opens its details
 * (`openroom`); a card's name opens the teacher's card in place beside it (kvellTeacherCard, the same card
 * Teachers shows, D211, ROOMS-712), to change there: what it saves comes back as new records, and the counts
 * with them.
 *
 * Inputs: `data`, `today`, `saved` (the answer to a change sent with a token), `query` (the screen's one
 * search: the board jumps to the first room or person it names). Events: `save` { change } (one
 * saveRecords change with a token, ROOMS-705; and the teacher's card's own saves), `openroom` { roomId },
 * `navigate` (the teacher's card's "Open their week"),
 * `needdata` { date } when the first day a move applies is outside the records held (ROOMS-707).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ key: string, pointerId: number, x: number, y: number, height: number, moved: boolean, ghost: HTMLElement | null, over: string | null, edge: number, frame: number }} Drag
 * @typedef {{ key: string, to: Id | null | undefined, from: DateText | '', days: number[], keyboard: boolean, error: string }} Ask the move's question; `days` the day marks filled
 * @typedef {{ token: string, key: string, to: Id | null, done: string, kept: number }} Pending
 */
export default class KvellUsualRooms extends LightningElement {
    /** @type {DateText | undefined} */
    _today;
    /**
     * TEACH-58, TEACH-662: a new school year's first day while one is prepared: the teacher's card works from it, as on
     * Teachers, so a change made here starts on the same day.
     * @type {DateText | ''}
     */
    @api from = '';
    @api
    get today() {
        return this._today;
    }
    /** @param {DateText | undefined} value */
    set today(value) {
        this._today = value;
        this.rebuild();
        const card = this.teacherCard;
        if (card) card.today = value;
    }

    @api query = '';
    /** @type {Records | undefined} */
    _data;
    /** @type {Board | null} */
    board = null;
    /** @type {number | null} */
    day = null; // the weekday the counts are for; null for every day (ROOMS-703, D215)
    /** @type {Drag | null} */
    drag = null;
    /** @type {string | null} the column a dragged card is over */
    over = null;
    dragged = false; // the click that follows a drag isn't a tap
    /** @type {string | null} the card being dragged, once it has moved */
    lifted = null;
    /** @type {Ask | null} */
    ask = null;
    /** @type {Pending | null} */
    pending = null;
    peekOpen = false; // the teacher's card is open in place (ROOMS-712)
    peekStyle = '';
    peekTitle = ''; // the open card's title, its pop-up's name
    peekStatus = ''; // what the open card says (Saving…, Saved., why not)
    status = '';
    /** @type {string | null} */
    focusNext = null;
    lastQuery = '';

    @api
    get data() {
        return this._data;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this._data = value;
        this.rebuild();
        // The teacher's card hears records and answers in the order they come (ROOMS-712).
        const card = this.teacherCard;
        if (card) card.data = value;
    }

    /** The board from the records and today, whichever came last. */
    rebuild() {
        this.board = this._data && this._today ? boardOf(this._data, this._today) : null;
        // A card asked about that is no longer there (moved or removed elsewhere): the question goes.
        if (this.ask && !this.board?.cards.has(this.ask.key)) this.ask = null;
    }

    /** @type {{ token?: string, ok?: boolean, error?: string } | undefined} */
    _saved;
    @api
    get saved() {
        return this._saved;
    }
    /** @param {{ token?: string, ok?: boolean, error?: string } | undefined} value */
    set saved(value) {
        const was = this._saved;
        this._saved = value;
        const p = this.pending;
        if (!p || value?.token !== p.token) {
            // Another change answered since (an Undo in the saved line, say): what the board said is old news.
            if (!p && value && value !== was) this.status = '';
            // The teacher's card's own change, maybe: answered there, which says so after the line is cleared (ROOMS-713).
            this.answerCard(value);
            return;
        }
        this.pending = null;
        if (value.ok) {
            this.status = [p.done, keptWords(p.kept)].filter(Boolean).join(' ');
        } else {
            this.status = `${p.done.replace(/^Moved /, '').replace(/\.$/, '')} wasn't saved.`;
        }
    }

    disconnectedCallback() {
        this.endDrag();
    }

    renderedCallback() {
        const q = String(this.query ?? '');
        if (q !== this.lastQuery) {
            this.lastQuery = q;
            this.jump();
        }
        if (!this.focusNext) return;
        const target = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (/** @type {unknown} */ (this.template)).querySelector(this.focusNext));
        this.focusNext = null;
        target?.focus();
    }

    get root() {
        return /** @type {ShadowRoot} */ (/** @type {unknown} */ (this.template));
    }

    get peekHidden() {
        return !this.peekOpen;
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

    /** ROOMS-703, ROOMS-717: "Every day", then each day the center opens, as day marks: every one filled on every day, else the one chosen. */
    get dayChoices() {
        const shown = this.shownDay;
        const every = { key: 'day-every', day: '', short: 'Every day', label: 'Counts on every day', pressed: String(shown === null), className: 'day-mark day-mark_wide kv-focus' };
        // Only the real choice is pressed; on every day the days are filled as well, as a look (ROOMS-717).
        const days = weekDays(this._data?.center).map((d) => ({
            key: `day-${d}`, day: String(d), short: DAY_SHORT[d], label: `Counts on a usual ${DAY_NAMES[d]}`, pressed: String(d === shown),
            className: `day-mark kv-focus${shown === null ? ' day-mark_filled' : ''}`
        }));
        return [every, ...days];
    }

    /** @param {Event & { currentTarget: HTMLElement }} event */
    chooseDay(event) {
        this.day = Number(event.currentTarget.dataset['day']) || null;
    }

    /** @returns {Map<Id, Count>} */
    get counts() {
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

    /** @type {{ key: string, data: Records | undefined, value: { counts: ReturnType<typeof moveCounts>, line: string } | null } | null} the last preview, kept for one redraw's several readers */
    previewKept = null;

    /** ROOMS-703: both rooms' counts if the card moving were let go where it is. */
    get preview() {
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

    get title() {
        return `Usual ${word('rooms', this.words)}`;
    }

    get found() {
        return this.board ? found(this.board, this.query, plain) : { rooms: new Set(), cards: new Set(), first: null };
    }

    /**
     * A card as the board draws it.
     * @param {Card} card
     * @param {{ cards: Set<string> }} hits
     * @param {boolean} pendingHere drawn where it is being moved to, until saved or cancelled
     */
    cardView(card, hits, pendingHere) {
        const days = cardDays(card, this._data);
        const line = cardLine(card, String(this.today));
        const moving = this.lifted === card.key;
        return {
            key: card.key,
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
     * @param {Card[]} cards
     * @param {Id} id
     */
    cardsFor(cards, id) {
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

    get notPlaced() {
        const cards = this.cardsFor(/** @type {Board} */ (this.board).notPlaced, NOT_PLACED);
        const over = this.over === NOT_PLACED && Boolean(this.lifted);
        return {
            cards,
            count: String(cards.length),
            heading: 'Not placed',
            spoken: `Not placed, ${cards.length}`,
            className: `column column_out${over ? ' column_over' : ''}`,
            would: over ? this.preview?.line ?? '' : ''
        };
    }

    get groups() {
        const counts = this.counts;
        const hits = this.found;
        const preview = this.preview;
        return /** @type {Board} */ (this.board).groups.map((g, gi) => ({
            key: g.key,
            name: g.name,
            headingId: `group-${gi}`,
            rooms: g.rooms.map((col) => {
                const after = preview?.counts.rooms.find((r) => r.id === col.id)?.then ?? null;
                const c = after ?? counts.get(col.id) ?? null;
                const over = this.over === col.id && Boolean(this.lifted);
                return {
                    id: col.id,
                    name: col.name,
                    inactive: col.inactive,
                    cards: this.cardsFor(col.cards, col.id),
                    dots: dotsOf(c, col.id),
                    countWords: countWords(c),
                    short: Boolean(c?.short),
                    would: after ? `would be ${countWords(after)}${shortWords(after)}` : '',
                    // ROOMS-715: across the week, the days it is short, in view under its name.
                    shortLine: !after && c?.shortDays && c.short ? shortWords(c).replace(/^, s/, 'S') : '',
                    className: `column${over ? ' column_over' : ''}${hits.rooms.has(col.id) ? ' column_found' : ''}${after ? ' column_would' : ''}${col.inactive ? ' column_inactive' : ''}`,
                    dotsClass: `dots${c?.short ? ' dots_short' : ''}`,
                    headLabel: `${col.name}${c ? `, ${countWords(c)}${shortWords(c)}` : ''}${col.inactive ? ', inactive' : ''}. Open its details.`
                };
            })
        }));
    }

    get moveLineText() {
        return this.lifted ? this.preview?.line ?? '' : '';
    }

    // ---------- search (ROOMS-709) ----------

    jump() {
        const first = this.found.first;
        if (first === null) return;
        const column = /** @type {HTMLElement | null} */ (this.root.querySelector(`[data-column="${first}"]`));
        const board = /** @type {HTMLElement | null} */ (this.root.querySelector('.board'));
        if (!column || !board) return;
        const out = /** @type {HTMLElement | null} */ (this.root.querySelector('.column_out'));
        board.scrollLeft = Math.max(0, column.offsetLeft - (out?.offsetWidth ?? 0) - 8);
    }

    // ---------- opening a room or a teacher (ROOMS-712) ----------

    /** @param {Event & { currentTarget: HTMLElement }} event */
    openRoom(event) {
        this.dispatchEvent(new CustomEvent('openroom', { detail: { roomId: event.currentTarget.dataset['id'] } }));
    }

    /**
     * ROOMS-712: a card's name opens the teacher's card in place, beside the card on the board: to its right when
     * there is room, else to its left. It is the same card Teachers shows (kvellTeacherCard), changed there.
     * @param {MouseEvent & { currentTarget: HTMLElement }} event
     */
    openCard(event) {
        if (this.dragged) {
            this.dragged = false;
            return;
        }
        const card = this.board?.cards.get(String(event.currentTarget.dataset['key']));
        const teacherCard = this.teacherCard;
        if (!card || !teacherCard) return;
        const at = event.currentTarget.getBoundingClientRect();
        const width = 380; // the panel width (--kv-panel-width)
        const left = at.right + 8 + width < window.innerWidth ? at.right + 8 : Math.max(8, at.left - 8 - width);
        const top = Math.max(8, Math.min(at.top, window.innerHeight - 420));
        // Never past the window's bottom: what doesn't fit scrolls inside the pop-up (ROOMS-712).
        this.peekStyle = `left:${left}px;top:${top}px;max-height:${window.innerHeight - top - 8}px`;
        this.peekOpener = { key: card.key, teacherId: card.teacherId };
        teacherCard.open(card.teacherId);
    }

    /**
     * The card name that opened the teacher's card, by its card and its teacher: focus goes back to it, or, when a
     * change made there redrew the board under another card (a block changed from a later day), to that teacher's
     * card in the same room, else their first card (ROOMS-712).
     * @type {{ key: string, teacherId: string } | null}
     */
    peekOpener = null;

    /** The teacher's card, drawn with the board. */
    get teacherCard() {
        return /** @type {TeacherCard | null} */ (this.root?.querySelector('c-kvell-teacher-card') ?? null);
    }

    /**
     * ROOMS-712: where focus goes back to when the teacher's card closes: the card name that opened it.
     * @returns {Element | null}
     */
    peekBack = () => {
        const opener = this.peekOpener;
        if (!opener) return null;
        // The template is this component's shadow root; each card's name is a button with its card's key (the cast).
        const names = [.../** @type {NodeListOf<HTMLElement>} */ (this.root.querySelectorAll('.card-name[data-key]'))];
        // A card's key starts with its teacher, then its kind and room (kvellPlacing).
        const place = opener.key.split('|').slice(0, 3).join('|');
        return names.find((n) => n.dataset['key'] === opener.key)
            ?? names.find((n) => String(n.dataset['key']).split('|').slice(0, 3).join('|') === place)
            ?? names.find((n) => String(n.dataset['key']).split('|')[0] === opener.teacherId)
            ?? null;
    };

    /**
     * The teacher's card says what it shows (cardchange): open or closed, its title, and its status line, said in
     * its pop-up while open and on the board's own line once it closes (a save answered after it closed included).
     * @param {CustomEvent<{ open: boolean, title: string, status: string }>} event
     */
    peekChange(event) {
        const { open, title, status } = event.detail;
        const was = this.peekStatus;
        this.peekOpen = open;
        this.peekTitle = title;
        this.peekStatus = open ? status : '';
        if (!open && status && status !== was) this.status = status;
    }

    /**
     * The answer to a change, for the teacher's card too, which may have sent it.
     * @param {unknown} value
     */
    answerCard(value) {
        const card = this.teacherCard;
        if (card) card.saved = value;
    }

    /** @param {CustomEvent} event the teacher's card's `save`: passed on as the board's own */
    passCardSave(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }

    /** @param {CustomEvent} event */
    passNavigate(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('navigate', { detail: event.detail }));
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

    /** @param {Id | null | undefined} id */
    placeName(id) {
        if (!id) return 'Not placed';
        return (this._data?.rooms ?? []).find((r) => r.id === id)?.name?.trim() || `(no name)`;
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

    /** @param {Event & { target: HTMLSelectElement }} event */
    chooseTo(event) {
        if (!this.ask) return;
        const v = event.target.value;
        this.ask = { ...this.ask, to: v === NOT_PLACED ? null : v, error: '' };
    }

    /** The card asked about, while its question shows (a question whose card went is dropped with it). */
    get asked() {
        return /** @type {Card} */ (this.askCard);
    }

    get askManyDays() {
        return this.asked.weekdays.length > 1;
    }

    /** ROOMS-704, ROOMS-717: the card's days as day marks, filled for the days that move. */
    get dayMarks() {
        const days = this.ask?.days ?? [];
        return this.asked.weekdays.map((d) => ({
            key: `move-${d}`, day: String(d), short: DAY_SHORT[d], label: DAY_NAMES[d], pressed: String(days.includes(d)), className: 'day-mark kv-focus'
        }));
    }

    /**
     * ROOMS-704: a day mark pressed fills or unfills it; an unfilled day stays where it is.
     * @param {Event & { currentTarget: HTMLElement }} event
     */
    toggleDay(event) {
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
        return this.askNoDays && c?.openTime && c.closeTime ? `${daysWords(weekDays(c))}, the center's hours. Change them on their card after.` : '';
    }

    /** @param {Event & { target: HTMLInputElement }} event */
    chooseFrom(event) {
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
        const first = this.askFirstDay;
        return Boolean(first && !holdsDay(this._data, first));
    }

    get askCounts() {
        return this.preview?.line ?? '';
    }

    /** ROOMS-706: how many hand changes on Coverage the move keeps, said once a day is picked. */
    get askKept() {
        const card = this.askCard;
        const from = this.ask?.from;
        if (!card || !from || !/^\d{4}-\d{2}-\d{2}$/.test(from) || this.waitingForDay) return '';
        return keptWords(keptChanges(this._data, card.teacherId, from, card.weekdays.length ? this.askDays : weekDays(this._data?.center)));
    }

    get askNote() {
        if (this.ask?.error) return '';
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
     * @param {string} key
     * @param {Id | null | undefined} to undefined: Move to…, which asks the room too
     */
    startAsk(key, to) {
        // D215: every day of the card filled to start, so dropping it plainly means every day.
        this.ask = { key, to, from: '', days: [...(this.board?.cards.get(key)?.weekdays ?? [])], keyboard: to === undefined, error: '' };
        this.teacherCard?.close();
        this.focusNext = to === undefined ? 'select[data-field="to"]' : 'c-kvell-date-field[data-field="from"]';
    }

    /** @param {Event & { currentTarget: HTMLElement }} event */
    moveTo(event) {
        const key = String(event.currentTarget.dataset['key']);
        this.moveOpener = `[data-key="${key}"] [data-action="move-to"]`;
        this.startAsk(key, undefined);
    }

    /** @type {string | null} */
    moveOpener = null;

    cancelAsk() {
        const card = this.askCard;
        this.ask = null;
        this.status = '';
        this.focusNext = this.moveOpener ?? (card ? `[data-key="${card.key}"] .card-name` : null);
        this.moveOpener = null;
    }

    /** @param {KeyboardEvent} event */
    askKey(event) {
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
        this.pending = { token, key: card.key, to: a.to, done: plan.done, kept: plan.kept };
        this.ask = null;
        this.status = plan.said;
        this.focusNext = '.board-title';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { ...plan.change, token } } }));
    }

    // ---------- dragging (ROOMS-702) ----------

    /** @param {PointerEvent & { currentTarget: HTMLElement }} event */
    pressCard(event) {
        if (event.button !== 0 && event.pointerType === 'mouse') return;
        if (this.pending || this.ask) return;
        // The Move to… button is pressed, not dragged.
        if (/** @type {HTMLElement} */ (event.target).closest?.('[data-action="move-to"]')) return;
        this.dragged = false;
        const card = event.currentTarget;
        const at = card.getBoundingClientRect();
        this.drag = { key: String(card.dataset['key']), pointerId: event.pointerId, x: event.clientX, y: event.clientY, height: at.height, moved: false, ghost: null, over: null, edge: 0, frame: 0 };
        card.setPointerCapture?.(event.pointerId);
    }

    /** @param {PointerEvent & { currentTarget: HTMLElement }} event */
    moveCard(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_PX) return;
        event.preventDefault();
        if (!drag.moved) {
            drag.moved = true;
            this.lifted = drag.key;
            this.teacherCard?.close();
            const ghost = /** @type {HTMLElement} */ (event.currentTarget.cloneNode(true));
            ghost.classList.add('card_ghost');
            ghost.setAttribute('aria-hidden', 'true');
            ghost.style.width = `${event.currentTarget.getBoundingClientRect().width}px`;
            /** @type {HTMLElement} */ (this.root.querySelector('.ghost-layer')).appendChild(ghost);
            drag.ghost = ghost;
        }
        if (drag.ghost) drag.ghost.style.transform = `translate(${event.clientX - GHOST_GAP_PX}px, ${event.clientY - drag.height - GHOST_GAP_PX}px)`;
        drag.x = event.clientX;
        drag.y = event.clientY;
        this.hitTest();
        // Near the board's edge, it scrolls on its own while the card is held there.
        const board = /** @type {HTMLElement | null} */ (this.root.querySelector('.board'));
        const r = board?.getBoundingClientRect();
        drag.edge = r && event.clientY >= r.top && event.clientY <= r.bottom ? (event.clientX > r.right - EDGE_PX ? 1 : event.clientX < r.left + EDGE_PX + this.outWidth() ? -1 : 0) : 0;
        if (drag.edge && !drag.frame) drag.frame = requestAnimationFrame(() => this.edgeScroll());
    }

    outWidth() {
        return /** @type {HTMLElement | null} */ (this.root.querySelector('.column_out'))?.offsetWidth ?? 0;
    }

    edgeScroll() {
        const drag = this.drag;
        if (!drag) return;
        drag.frame = 0;
        const board = /** @type {HTMLElement | null} */ (this.root.querySelector('.board'));
        if (!drag.edge || !board) return;
        board.scrollLeft += drag.edge * EDGE_STEP_PX;
        this.hitTest();
        drag.frame = requestAnimationFrame(() => this.edgeScroll());
    }

    /** Which column the pointer is over: its rectangle as drawn now, so a board scrolled meanwhile still hits true. */
    hitTest() {
        const drag = this.drag;
        if (!drag) return;
        const board = /** @type {HTMLElement | null} */ (this.root.querySelector('.board'))?.getBoundingClientRect();
        const inBoard = board && drag.x >= board.left && drag.x <= board.right && drag.y >= board.top && drag.y <= board.bottom;
        /** @type {string | null} */
        let hit = null;
        if (inBoard) {
            // Not placed is drawn over the rooms scrolled under it, so it is asked first.
            const columns = [...this.root.querySelectorAll('[data-column]')].sort((a, b) => (b.classList.contains('column_out') ? 1 : 0) - (a.classList.contains('column_out') ? 1 : 0));
            for (const el of columns) {
                const r = el.getBoundingClientRect();
                if (drag.x >= r.left && drag.x <= r.right && drag.y >= board.top && drag.y <= board.bottom) {
                    hit = String(/** @type {HTMLElement} */ (el).dataset['column']);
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

    /** @param {PointerEvent} event */
    releaseCard(event) {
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
    cancelCard() {
        if (this.drag?.moved) this.dragged = true;
        this.endDrag();
    }

    /** @param {KeyboardEvent} event */
    boardKey(event) {
        if (event.key !== 'Escape' || !this.drag) return;
        if (this.drag.moved) this.dragged = true;
        this.endDrag();
    }

    endDrag() {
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
        return `Usual ${word('rooms', this.words)}: drag a card to another ${word('room', this.words)}, or use its Move to…`;
    }

    get emptyText() {
        return `No ${word('rooms', this.words)} yet. Add a ${word('room', this.words)} to place ${word('teachers', this.words)}.`;
    }

    get hasColumns() {
        return Boolean(this.board?.groups.length);
    }
}
