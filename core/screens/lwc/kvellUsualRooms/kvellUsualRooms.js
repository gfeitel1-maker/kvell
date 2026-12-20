// @ts-check
/** @import { Records, Id, DateText } from 'kvell/types' */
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
import { youngestFirst, nameOf } from 'c/kvellRoomFacts';
import { moveChoice } from 'c/kvellChoiceKeys';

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
 * (`openroom`); a card's name opens the teacher's card in the screen's side panel (`openteacher`, D225,
 * ROOMS-712), the same card Teachers shows; what it saves comes back as new records, and the counts with them.
 * `cardName(teacherId)` gives the name focus goes back to when that card closes.
 *
 * Inputs: `data`, `today`, `saved` (the answer to a change sent with a token), `query` (the screen's one
 * search: the board jumps to the first room or person it names). Events: `save` { change } (one
 * saveRecords change with a token, ROOMS-705), `openroom` { roomId }, `openteacher` { teacherId },
 * `needdata` { date } when the first day a move applies is outside the records held (ROOMS-707).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ key: string, pointerId: number, x: number, y: number, height: number, moved: boolean, ghost: HTMLElement | null, over: string | null, edge: number, frame: number, card: HTMLElement }} Drag
 * @typedef {{ key: string, to: Id | null | undefined, from: DateText | '', days: number[], keyboard: boolean, error: string }} Ask the move's question; `days` the day marks filled
 * @typedef {{ token: string, key: string, to: Id | null, done: string, kept: number }} Pending
 */
export default class KvellUsualRooms extends LightningElement {
    /** @type {DateText | undefined} */
    _today;
    @api
    get today() {
        return this._today;
    }
    /** @param {DateText | undefined} value */
    set today(value) {
        this._today = value;
        this.rebuild();
    }

    @api query = '';
    /** @type {Records | undefined} */
    _data;
    /** @type {Board | null} */
    board = null;
    /** @type {number | null} */
    day = null; // the weekday the counts are for; null for every day (ROOMS-703, D215)
    /** @type {Id | null} */
    ageGroup = null; // the age group whose rooms the board shows; null for all of them (ROOMS-718, D238)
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

    /**
     * ROOMS-703, ROOMS-717 (D215, D238): "Every day", then each day the center opens, as day marks in one choice (a
     * radio group): every one filled on every day, else the one chosen. Only the real choice is checked and takes Tab;
     * on every day the days are filled as well, as a look.
     */
    get dayChoices() {
        const shown = this.shownDay;
        const every = this.choice('day-every', '', 'Every day', 'Every day', shown === null, shown === null, ' board-choice_wide');
        const days = weekDays(this._data?.center).map((d) => this.choice(`day-${d}`, String(d), DAY_SHORT[d], DAY_NAMES[d], d === shown, shown === null, ' board-choice_day'));
        return [every, ...days];
    }

    /**
     * One choice in the bar above the board (ROOMS-717, ROOMS-718): a day mark that is a radio, filled when chosen or
     * as the look of "Every day" or "All", focused by Tab only when it is the one chosen (the arrow keys move along).
     * @param {string} key
     * @param {string} value
     * @param {string} short what it shows
     * @param {string} label what a screen reader hears
     * @param {boolean} checked
     * @param {boolean} filledAll the bar's first choice is chosen, so every choice is filled as its look
     * @param {string} size
     */
    choice(key, value, short, label, checked, filledAll, size) {
        return {
            key, value, short, label, checked: String(checked), tabIndex: checked ? '0' : '-1',
            className: `day-mark board-choice${size} kv-focus${checked || filledAll ? ' day-mark_filled' : ''}`
        };
    }

    /** ROOMS-717: on a phone the days stay on one row for a week of five or fewer; more than five wrap (board-days_many). */
    get countsOnClass() {
        return `board-days board-choices${weekDays(this._data?.center).length > 5 ? ' board-days_many' : ''}`;
    }

    /** @param {Event & { currentTarget: HTMLElement }} event */
    chooseDay(event) {
        this.day = Number(event.currentTarget.dataset['value']) || null;
    }

    /**
     * ROOMS-717, ROOMS-718: the arrow keys, Home and End move along a row of the bar's choices and choose, as the house
     * chip groups do (kvellChoiceKeys); Tab leaves the row.
     * @param {KeyboardEvent & { currentTarget: HTMLElement }} event
     */
    moveChoice(event) {
        moveChoice(event);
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

    get hasAgeGroups() {
        return this.ageGroups.length > 0;
    }

    get ageGroupsLabel() {
        const w = word('ageGroups', this.words);
        return w.charAt(0).toUpperCase() + w.slice(1);
    }

    /** ROOMS-718: "All", then a choice for each age group in the center's order. */
    get ageGroupChoices() {
        const shown = this.shownAgeGroup;
        const all = this.choice('group-all', '', 'All', `All ${word('ageGroups', this.words)}`, shown === null, shown === null, ' board-choice_wide');
        // A group with no name is "(no name)", as Move to… says it, never a blank button.
        const groups = this.ageGroups.map((g) => this.choice(`group-${g.id}`, g.id, nameOf(g), nameOf(g), g.id === shown, shown === null, ' board-choice_wide'));
        return [all, ...groups];
    }

    /**
     * PRINT-1 (D248): on paper the bar of choices is left off and what is chosen prints as one plain line, such as
     * "Every day · All age groups".
     */
    get printFilters() {
        const day = this.dayChoices.find((c) => c.checked === 'true')?.label;
        const group = this.hasAgeGroups ? this.ageGroupChoices.find((c) => c.checked === 'true')?.label : undefined;
        return [day, group].filter(Boolean).join(' · ');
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

    /** @param {Event & { currentTarget: HTMLElement }} event */
    chooseAgeGroup(event) {
        this.ageGroup = event.currentTarget.dataset['value'] || null;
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
        // ROOMS-709, ROOMS-718: the search jumps among the rooms shown.
        return this.board ? found({ ...this.board, groups: this.shownGroups }, this.query, plain) : { rooms: new Set(), cards: new Set(), first: null };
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

    /**
     * ROOMS-718: the board's groups of rooms, narrowed to the age group chosen: only the rooms that have it (a room
     * with several groups under its own heading, "Toddlers, Twos"), and no group left empty.
     */
    get shownGroups() {
        const board = /** @type {Board} */ (this.board);
        const id = this.shownAgeGroup;
        if (id === null) return board.groups;
        const has = new Set((this._data?.rooms ?? []).filter((r) => (r.ageGroupIds ?? []).includes(id)).map((r) => r.id));
        return board.groups.map((g) => ({ ...g, rooms: g.rooms.filter((col) => has.has(col.id)) })).filter((g) => g.rooms.length);
    }

    get groups() {
        const counts = this.counts;
        const hits = this.found;
        const preview = this.preview;
        return this.shownGroups.map((g, gi) => ({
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
                    // PRINT-4 (D248): on paper the dots' meaning in words beside them, "2 of 3", and short when no line under says so.
                    printCount: countWords(c) + (c?.short && !(!after && c.shortDays) ? shortWords(c) : ''),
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
     * ROOMS-712 (D225): a card's name opens the teacher's card in the screen's side panel, the same panel and card
     * Teachers shows. The board remembers which name opened it, for focus to go back to (cardName).
     * @param {MouseEvent & { currentTarget: HTMLElement }} event
     */
    openCard(event) {
        if (this.dragged) {
            this.dragged = false;
            return;
        }
        const card = this.board?.cards.get(String(event.currentTarget.dataset['key']));
        if (!card) return;
        this.opener = { key: card.key, teacherId: card.teacherId };
        this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: card.teacherId } }));
    }

    /**
     * The card name that last opened a teacher's card, by its card and its teacher.
     * @type {{ key: string, teacherId: string } | null}
     */
    opener = null;

    /**
     * ROOMS-712: where focus goes back to when a teacher's card closes: the card name that opened it, or, when a change
     * made there redrew the board under another card (a block changed from a later day), that teacher's card in the
     * same room, else their first card; with none on the board, the board's own heading, so focus is never lost.
     * @param {string} teacherId
     * @returns {HTMLElement | null}
     */
    @api
    cardName(teacherId) {
        const opener = this.opener?.teacherId === teacherId ? this.opener : { key: teacherId, teacherId };
        // The template is this component's shadow root; each card's name is a button with its card's key (the cast).
        const names = [.../** @type {NodeListOf<HTMLElement>} */ (this.root.querySelectorAll('.card-name[data-key]'))];
        // A card's key starts with its teacher, then its kind and room (kvellPlacing).
        const placeOf = (/** @type {string} */ key) => key.split('|').slice(0, 3).join('|');
        return names.find((n) => n.dataset['key'] === opener.key)
            ?? names.find((n) => placeOf(String(n.dataset['key'])) === placeOf(opener.key))
            ?? names.find((n) => String(n.dataset['key']).split('|')[0] === teacherId)
            // The board's heading (tabindex -1), there whenever the board is drawn (the cast).
            ?? /** @type {HTMLElement | null} */ (this.root.querySelector('.board-title'));
    }

    /**
     * ROOMS-712: where focus goes back to when a room opened from its heading closes: that heading, or, with the
     * room no longer on the board, the board's own heading, so focus is never lost.
     * @param {string} roomId
     * @returns {HTMLElement | null}
     */
    @api
    roomHead(roomId) {
        // The template is this component's shadow root; each heading is a button with its room's id (the cast).
        const heads = [.../** @type {NodeListOf<HTMLElement>} */ (this.root.querySelectorAll('.column-head[data-id]'))];
        return heads.find((h) => h.dataset['id'] === roomId)
            // The board's heading (tabindex -1), there whenever the board is drawn (the cast).
            ?? /** @type {HTMLElement | null} */ (this.root.querySelector('.board-title'));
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

    /**
     * A card pressed. The press is followed wherever the pointer goes, on the window, until it is let go or
     * taken back, so a press that leaves the card at once still ends (ROOMS-702). The pointer is held only
     * once the press becomes a drag (moveCard): held from the press, the browser sends the click to the card
     * rather than the name pressed, and a teacher's name never opens their card (ROOMS-712).
     * @param {PointerEvent & { currentTarget: HTMLElement }} event
     */
    pressCard(event) {
        // A press never left unfinished: one still going ends before another starts.
        this.endDrag();
        if (event.button !== 0 && event.pointerType === 'mouse') return;
        if (this.pending || this.ask) return;
        // The Move to… button is pressed, not dragged.
        if (/** @type {HTMLElement} */ (event.target).closest?.('[data-action="move-to"]')) return;
        this.dragged = false;
        const card = event.currentTarget;
        const at = card.getBoundingClientRect();
        this.drag = { key: String(card.dataset['key']), pointerId: event.pointerId, x: event.clientX, y: event.clientY, height: at.height, moved: false, ghost: null, over: null, edge: 0, frame: 0, card };
        window.addEventListener('pointermove', this.onPointerMove);
        window.addEventListener('pointerup', this.onPointerUp);
        window.addEventListener('pointercancel', this.onPointerCancel);
    }

    /** The window's pointer events, while a card is pressed (pressCard, endDrag). */
    onPointerMove = (/** @type {PointerEvent} */ event) => this.moveCard(event);
    onPointerUp = (/** @type {PointerEvent} */ event) => this.releaseCard(event);
    onPointerCancel = (/** @type {PointerEvent} */ event) => this.cancelCard(event);

    /** @param {PointerEvent} event */
    moveCard(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        // A mouse moving with no button down was let go where the board never heard it (a menu or an alert took
        // the release, a ctrl-click): the press ends there, nothing moved and nothing asked.
        if (event.pointerType === 'mouse' && event.buttons === 0) {
            this.endDrag();
            return;
        }
        if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_PX) return;
        event.preventDefault();
        if (!drag.moved) {
            drag.moved = true;
            drag.card.setPointerCapture?.(event.pointerId);
            this.lifted = drag.key;
            const ghost = /** @type {HTMLElement} */ (drag.card.cloneNode(true));
            ghost.classList.add('card_ghost');
            ghost.setAttribute('aria-hidden', 'true');
            ghost.style.width = `${drag.card.getBoundingClientRect().width}px`;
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

    /**
     * The browser took the pointer back (a scroll, a system gesture): nothing moves.
     * @param {PointerEvent} event
     */
    cancelCard(event) {
        if (!this.drag || event.pointerId !== this.drag.pointerId) return;
        if (this.drag.moved) this.dragged = true;
        this.endDrag();
    }

    /** @param {KeyboardEvent} event */
    boardKey(event) {
        if (event.key !== 'Escape' || !this.drag) return;
        if (this.drag.moved) this.dragged = true;
        this.endDrag();
    }

    endDrag() {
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
        return `Usual ${word('rooms', this.words)}: drag a card to another ${word('room', this.words)}, or use its Move to…`;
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
