// @ts-check
/** @import { Id, TimeText, DateText, Records, DayPlan, PlannedPlace, PlannedTeacher, Segment, Stretch, CouldGoIn, CoverOption, Override, Frozen } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { LightningElement, api } from 'lwc';
import { word, Word, aWord } from 'c/kvellWords';
import { couldGoIn, coverFor, compareNames, blockAppliesOn } from 'c/kvellRules';
import { toMinutes, toTime, clock, checkTimes } from 'c/kvellDateTime';
import { spoken, NO_NAME, fineWords } from 'c/kvellGrid';
import { plain } from 'c/kvellSearch';
import { lostTimes, availableText, absentText } from 'c/kvellWhere';
import { lengthOf } from 'c/kvellFieldErrors';
import { keepTabInside, keepFocusIn } from 'c/kvellKeepFocus';

/**
 * The Coverage board's room view (D184, D187, D191, D192, SHOW-203 to SHOW-215): a pop-up over the board,
 * the room's day on one clock, people across it as rows, then a "Short" row for each person missing,
 * striped exactly where someone is needed (the gaps). Built for a computer; on a phone the same pop-up
 * fills the screen, its day scrolling sideways (D192). People are put in by dragging a square card onto a gap with a mouse,
 * a finger or a pen (pointer events, never the browser's own drag and drop), or by choosing the card and
 * then the gap (a tap, a click or the keyboard). While a card is over a gap it shows what placing does,
 * before letting go: the time they would cover in this room, what it does to the room they leave, and
 * that a message to them is drafted, in a line the dragged card never covers. Once placed it stays open,
 * says what was saved (with "also cover" for the same person's other times, ACT-65) and moves on to the
 * room's next short time. Close returns to the board (D180).
 *
 * Who to put in: one box whose only word is "Search" (D187). Typing shows every active person whose name
 * matches, A to Z, each with one plain fact for the gap chosen (R41); nobody is scored, starred or picked
 * (D23). A center may turn on the short list (a later setting): then the empty box offers it.
 *
 * It keeps Assign cover's other jobs (D188): who is covering the room then, each taken out after asking
 * first (ACT-18, ACT-77); "It's fine: fewer children" for a room under, and a mark's Remove, asked first
 * (ACT-60, ACT-61); a person's availability as its own line (SHOW-159); a break or planning time placing
 * would take, said before (SHOW-86). A special program is a place like a room (R29), never marked fine.
 *
 * ACT-83 (D195, R43): putting in someone whose break or planning time falls in the times they would cover
 * asks first: "Skip their break, 12:30 to 1:00 PM?". Skip it saves the skip and the cover as one change;
 * Move it… asks for the break's times that day and saves them with the cover; Leave it places the cover
 * over the break, which stays a problem (R10); Cancel places nobody. Only for that day: the usual week is
 * never touched.
 *
 * Inputs: `data` (the records), `date`, `plan` (the day's plan), `request` { roomId, start, end, fine? } (the
 * stretch chosen on the board, with the mark over it as the plan has it), `covers` [{ id, name, start, end,
 * standIn? }] (the room's covers there), `rooms` (places, for names), `teachers` (for a phone number),
 * `words`, `sheet` (Today's room on a phone: the whole screen; on Coverage a narrow window does the same), `now` ("HH:MM" on today, for the line marking now), `said` (what
 * the frame says about the covers placed, once saved), `also` ({ label, rows: [{ key, start, end, label }],
 * allLabel } after a save, ACT-65).
 * Events: `place` { teacherId, times: [{ start, end }], dayChanges? (ACT-83) }, `remove` { coverId }, `close`, `markfine`
 * { roomId, start, end, note }, `removefine` { overrideId }, `also` { start, end }, `alsoall`.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ id: Id, name?: string, kind?: string }} PopupPlace a room or special program, as the frame lists them
 * @typedef {{ id: Id, name?: string, mobile?: string | null }} PopupTeacher
 * @typedef {{ key: string, className: string, style: string, label: string, title: string }} Bar one stretch on a row
 * @typedef {{ key: string, name: string, sub: string, className: string, bars: Bar[] }} PersonRow
 * @typedef {{ key: string, start: TimeText, end: TimeText, className: string, style: string, label: string, title: string, ariaLabel: string, chosen: boolean, preview: string }} GapBar
 * @typedef {{ key: string, className: string }} Dot one person needed: filled when there, hollow when missing
 * @typedef {{ label: string, rows: { key: string, start: TimeText, end: TimeText, label: string }[], allLabel: string | null }} Also
 * @typedef {{ key: string, label: string, bars: GapBar[] }} GapRow
 * @typedef {{ teacherId: Id, key: string, name: string, fact: string, available: string, className: string, pressed: string, ariaLabel: string }} Card
 * @typedef {{ id: Id, name?: string, start: TimeText, end: TimeText, standIn?: string, locked?: boolean }} PopupCover
 * @typedef {{ teacherId: Id, x: number, y: number, height: number, moved: boolean, pointerId: number, rects: { key: string, rect: DOMRect }[], view: { left: number, right: number, top: number, bottom: number } | null, ghost: HTMLElement | null }} Drag
 * @typedef {{ kind: string, start: TimeText, end: TimeText, usualStart: TimeText | null, usualEnd: TimeText | null, dayChangeId: Id | null }} Away
 *   a break or planning time placing would take (ACT-83): its times that day, its usual times, and the one-day change it comes from
 * @typedef {{ teacherId: Id, times: Stretch[], gapStart: TimeText, asked: string, away: Away[], moving: boolean, form: { start: TimeText, end: TimeText }, error: string }} SkipAsk
 *   placing someone over their break or planning time, asked first (ACT-83)
 */

const PX_PER_MINUTE = 160 / 60; // the pop-up's clock across: 160px an hour, so a half hour's time fits its block
const LABEL_PX = 140; // the names down the left
const DRAG_PX = 4; // a press moved this far is a drag, not a tap
const GHOST_GAP_PX = 12; // the dragged card rides this far above the pointer, clear of what it is over and of the lines below

/**
 * A stretch's times written short, for a block too small for the words: "10:45–11:15", or "11:30 AM–12:30 PM"
 * across noon; the whole times are its label for a screen reader and on hover. SHOW-207.
 * @param {TimeText} start
 * @param {TimeText} end
 * @returns {string}
 */
export function shortTimes(start, end) {
    const a = clock(start);
    const b = clock(end);
    const half = (/** @type {string} */ t) => t.slice(-2);
    const bare = (/** @type {string} */ t) => t.slice(0, -3);
    return half(a) === half(b) ? `${bare(a)}–${bare(b)}` : `${bare(a)} ${half(a)}–${bare(b)} ${half(b)}`;
}

/**
 * One dot for each person needed, filled for each there, hollow for each missing (SHOW-201), as on the board.
 * @param {number | null | undefined} have
 * @param {number | null | undefined} need
 * @param {string} key
 * @returns {Dot[]}
 */
function dotsOf(have, need, key) {
    if (!Number.isInteger(need) || !Number.isInteger(have)) return [];
    const n = Math.max(/** @type {number} */ (need), /** @type {number} */ (have));
    return Array.from({ length: n }, (_, i) => ({ key: `${key}-${i}`, className: `kv-dot${i < /** @type {number} */ (have) ? ' kv-dot_there' : ''}` }));
}

/**
 * R41's fact, in plain words, for one person and the gap (SHOW-206). `spareSaid` holds the places whose
 * "to spare" was said already, so it is said once for each place, not on every teacher from it.
 * @param {CouldGoIn | Frozen<CouldGoIn>} option
 * @param {(id: Id | undefined) => string} placeName
 * @param {CenterWords | undefined} words
 * @param {Set<Id>} spareSaid
 * @param {string} [phone]
 * @returns {string}
 */
export function factText(option, placeName, words, spareSaid, phone = '') {
    const { fact } = option;
    const room = placeName(fact.roomId);
    /** @type {string} */
    let said;
    switch (fact.kind) {
        case 'spare': {
            const first = !spareSaid.has(/** @type {Id} */ (fact.roomId));
            spareSaid.add(/** @type {Id} */ (fact.roomId));
            said = first ? `In ${room}, ${fact.spare === 1 ? 'one' : fact.spare} to spare${fact.nap ? ` during ${word('nap', words)}` : ''}` : `In ${room}`;
            break;
        }
        case 'free':
            said = 'Free';
            break;
        case 'notScheduled':
            said = phone ? `Not scheduled · ${phone}` : 'Not scheduled';
            break;
        case 'absent':
            said = 'Absent';
            break;
        case 'here':
            said = `Already in ${room || 'this room'}`;
            break;
        case 'short':
            said = `${room} would be ${fact.short} short`;
            break;
        case 'onlyLead':
            said = `${room}'s only lead`;
            break;
        case 'meeting':
            // R44: in a meeting then, so not free to go in.
            said = `In ${aWord('meeting', words)}`;
            break;
        case 'break':
            said = 'On a break then';
            break;
        case 'doubleBooked':
            said = 'Double-booked then';
            break;
        case 'inRoom':
            said = `In ${room}`;
            break;
        default:
            said = '';
    }
    // Who can go in for part of the gap says when (the settled call: the times, never "Free then").
    if (option.can && !option.whole) said = `${said} · ${option.gives.map((g) => spoken(g.start, g.end)).join(', ')}`;
    return said;
}

/**
 * The times a person placed on a gap covers (SHOW-209): what they can give of it, or, when they can't go in
 * at all, the whole gap, so its effect is shown and the admin decides.
 * @param {CouldGoIn | Frozen<CouldGoIn> | undefined} option
 * @param {Stretch} gap
 * @returns {Stretch[]}
 */
export function timesFor(option, gap) {
    if (!option?.can) return [{ start: gap.start, end: gap.end }];
    const from = toMinutes(gap.start);
    const to = toMinutes(gap.end);
    return option.gives
        .map((g) => ({ start: toTime(Math.max(from, toMinutes(g.start))), end: toTime(Math.min(to, toMinutes(g.end))) }))
        .filter((g) => toMinutes(g.start) < toMinutes(g.end));
}

export default class KvellRoomPopup extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {DateText | undefined} */
    @api date;
    /** @type {DayPlan | Frozen<DayPlan> | undefined} */
    @api plan;
    /** @type {{ roomId: Id, start: TimeText, end: TimeText, fine?: Override | null } | undefined} */
    @api request;
    /** @type {readonly PopupCover[]} */
    @api covers = [];
    /** @type {readonly PopupPlace[]} */
    @api rooms = [];
    /** @type {readonly PopupTeacher[]} */
    @api teachers = [];
    /** @type {CenterWords | undefined} */
    @api words;
    /** @type {boolean | string} */
    @api sheet = false;
    /** @type {string | null | undefined} */
    @api now;
    /** @type {string | undefined} */
    @api said;
    /** @type {Also | null | undefined} */
    @api also;

    search = ''; // what is typed in Search
    /** @type {Id | null} */
    picked = null; // the card chosen by a tap or the keyboard, to put on a gap next
    /** @type {{ teacherId: Id, gapKey: string } | null} */
    over = null; // a card held over a gap, so the gap shows what placing does
    /** @type {Drag | null} */
    drag = null;
    /** @type {string | null} */
    chosenGap = null; // the gap the list is about: the one asked for, or one chosen in the pop-up
    /** @type {Id | null} */
    confirming = null; // the cover whose Remove is being asked about
    marking = false; // "It's fine: fewer children" is open, asking for which times
    fineDraft = { start: '', end: '', note: '' };
    fineError = '';
    askingFine = false; // Remove the mark is being asked about
    /** @type {SkipAsk | null} */
    skipAsk = null; // ACT-83: placing someone over their break or planning time, asked first
    /** @type {TimeText | null} */
    after = null; // once someone is placed: the start of that gap, so the room's next short time comes next (that one again while still short)

    connectedCallback() {
        this.onKey = (/** @type {KeyboardEvent} */ event) => this.key(event);
        window.addEventListener('keydown', this.onKey);
        // SHOW-623: a Tab the browser took out of the pop-up, behind the scrim, comes straight back.
        this.onFocusIn = (/** @type {FocusEvent} */ event) => keepFocusIn(event, /** @type {HTMLElement | null} */ (this.root.querySelector('[role="dialog"]')));
        window.addEventListener('focusin', this.onFocusIn);
    }

    disconnectedCallback() {
        window.removeEventListener('keydown', this.onKey);
        window.removeEventListener('focusin', this.onFocusIn);
        this.endDrag();
    }

    /** @type {(event: KeyboardEvent) => void} */
    onKey = () => {};

    /** @type {(event: FocusEvent) => void} */
    onFocusIn = () => {};

    renderedCallback() {
        // A question or form whose subject a reload took away (a cover or a mark gone, the room no longer
        // under) is no longer asked, so Escape closes and nothing typed comes back (ACT-18, ACT-60, ACT-61).
        if (this.confirming && !(this.covers ?? []).some((c) => c.id === this.confirming)) this.confirming = null;
        if (this.askingFine && !this.fine) this.askingFine = false;
        // ACT-83: a skip question about another room or stretch than the one shown is no longer asked.
        if (this.skipAsk && this.skipAsk.asked !== this.askedKey) this.skipAsk = null;
        if (this.marking && !this.canMarkFine) this.marking = false;
        // Focus asked for by the last step, once it is drawn: never dropped to the page (SHOW-24, SHOW-135).
        const next = this.focusNext;
        if (next) {
            this.focusNext = null;
            /** @type {HTMLElement | null} */ (this.root.querySelector(next) ?? this.root.querySelector('input.search'))?.focus();
        }
        // Moved on to the next short time (SHOW-209): the day scrolls to it, as it did on opening.
        const key = this.gap?.key ?? null;
        if (this.focused && key !== this.shownGap) this.showGap();
        this.shownGap = key;
        if (this.focused) return;
        this.focused = true;
        // Opening: focus goes to Search, so typing a name starts at once (SHOW-205), and the room's day is
        // scrolled sideways to the gap asked about, an hour before it in view (SHOW-207).
        /** @type {HTMLInputElement | null} */ (this.root.querySelector('input.search'))?.focus();
        this.showGap();
    }
    focused = false;
    /** @type {string | null} */
    shownGap = null; // the gap the day was last scrolled to

    /** The room's day scrolled sideways to the gap the list is about, an hour before it in view (SHOW-207). */
    showGap() {
        const across = /** @type {HTMLElement | null} */ (this.root.querySelector('.clock'));
        const gap = this.gap;
        if (across && gap) across.scrollLeft = Math.max(0, (toMinutes(gap.start) - this.range.start - 60) * PX_PER_MINUTE);
    }
    /** @type {string | null} */
    focusNext = null; // where focus goes once the pop-up is drawn again

    /** The pop-up's own part of the page (LWC gives every component one). */
    get root() {
        return /** @type {ShadowRoot} */ (this.template);
    }

    /** @param {Id | undefined} id */
    placeName = (id) => {
        if (!id) return '';
        return this.rooms.find((r) => r.id === id)?.name?.trim() || NO_NAME;
    };

    get roomId() {
        return this.request?.roomId;
    }

    get placed() {
        return /** @type {PlannedPlace | undefined} */ (this.plan?.rooms?.find((r) => r.roomId === this.roomId));
    }

    get roomName() {
        return this.placeName(this.roomId);
    }

    get dialogClass() {
        return `kv-dialog kv-dialog_wide kv-card kv-surface${this.sheet ? ' kv-dialog_sheet' : ''}`;
    }

    get closeLabel() {
        return `Close ${this.roomName}`;
    }

    get heading() {
        return this.roomName;
    }

    /** The gap the list is about, by its times: "10:45 AM to 11:15 AM", or that nothing here is short. */
    get subline() {
        const gap = this.gap;
        return gap ? spoken(gap.start, gap.end) : 'Nothing short here.';
    }

    /** @param {{ start: TimeText }} gap where the room stands at the gap's start: { have, need } */
    staffingAt(gap) {
        const at = this.placed?.staffing?.find((s) => s.start <= gap.start && s.end > gap.start);
        return { have: at?.have, need: at?.need };
    }

    /** The gap's staffing as dots beside its times (SHOW-201), with the words for a screen reader. */
    get subDots() {
        const gap = this.gap;
        if (!gap) return [];
        const { have, need } = this.staffingAt(gap);
        return dotsOf(have, need, 'sub');
    }

    get subCount() {
        const gap = this.gap;
        if (!gap) return '';
        const { have, need } = this.staffingAt(gap);
        return Number.isInteger(have) && Number.isInteger(need) ? `${have} of ${need} ${word(need === 1 ? 'teacher' : 'teachers', this.words)}` : '';
    }

    get range() {
        const open = this.plan?.hours?.open ?? '07:00';
        const close = this.plan?.hours?.close ?? '18:00';
        return { start: toMinutes(open), end: toMinutes(close) };
    }

    get gridStyle() {
        return `grid-template-columns:${LABEL_PX}px ${(this.range.end - this.range.start) * PX_PER_MINUTE}px`;
    }

    /** @param {string} from @param {string} to */
    at(from, to) {
        const { start } = this.range;
        return `left:${(toMinutes(from) - start) * PX_PER_MINUTE}px;width:${(toMinutes(to) - toMinutes(from)) * PX_PER_MINUTE}px`;
    }

    get hours() {
        const { start, end } = this.range;
        const out = [];
        for (let m = Math.ceil(start / 60) * 60; m <= end; m += 60) {
            const h = m / 60;
            out.push({ key: `h-${m}`, label: `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`, style: `left:${(m - start) * PX_PER_MINUTE}px` });
        }
        return out;
    }

    /** The room's nap, a pale band across every row (D182), as on the board. */
    get napStyle() {
        const room = /** @type {{ napStart?: string | null, napEnd?: string | null } | undefined} */ (this.data?.rooms?.find((r) => r.id === this.roomId));
        if (!room?.napStart || !room?.napEnd) return '';
        return `left:${LABEL_PX + (toMinutes(room.napStart) - this.range.start) * PX_PER_MINUTE}px;width:${(toMinutes(room.napEnd) - toMinutes(room.napStart)) * PX_PER_MINUTE}px`;
    }

    /** Today: the line marking now down the room's day, as on the board. */
    get nowStyle() {
        if (!this.now) return '';
        const m = toMinutes(this.now);
        if (!(m >= this.range.start && m <= this.range.end)) return '';
        return `left:${LABEL_PX + (m - this.range.start) * PX_PER_MINUTE}px`;
    }

    /**
     * SHOW-204: the people in this room on the day, each a row: those whose usual room it is first, then
     * anyone covering or placed in it, each by name; their time here, covering here, and, for those whose
     * room it is, their breaks and absence, in words on hover.
     * @returns {PersonRow[]}
     */
    get people() {
        const id = this.roomId;
        /** @type {(PlannedTeacher | Frozen<PlannedTeacher>)[]} */
        const here = (this.plan?.teachers ?? []).filter((t) => t.homeRoomId === id || t.segments.some((s) => s.roomId === id));
        const name = (/** @type {Id} */ teacherId) => this.data?.teachers?.find((t) => t.id === teacherId)?.name?.trim() || NO_NAME;
        return [...here]
            .sort((a, b) => Number(b.homeRoomId === id) - Number(a.homeRoomId === id) || compareNames(name(a.teacherId), name(b.teacherId)))
            .map((t) => {
                const home = t.homeRoomId === id;
                const bars = t.segments.flatMap((/** @type {Segment | Frozen<Segment>} */ s) => {
                    const when = spoken(s.start, s.end);
                    if (s.roomId === id) {
                        const covering = Boolean(s.coverId);
                        return [{ key: `${t.teacherId}-${s.start}`, className: `bar ${covering ? 'bar_cover' : 'bar_here'}`, style: this.at(s.start, s.end), label: covering ? Word('covering', this.words) : '', title: `${name(t.teacherId)}, ${when}: ${covering ? word('covering', this.words) : 'here'}` }];
                    }
                    if (!home) return [];
                    if (s.place === 'absent' || s.place === 'break' || s.place === 'planning' || s.place === 'meeting') {
                        // R44: a meeting is named for itself, as on their week.
                        const meeting = s.place === 'meeting' ? (this.data?.meetings ?? []).find((m) => m.id === s.meetingId)?.name?.trim() || word('meeting', this.words) : '';
                        const what = s.place === 'absent' ? 'absent' : s.place === 'break' ? word('break', this.words) : s.place === 'planning' ? word('planning', this.words) : meeting;
                        return [{ key: `${t.teacherId}-${s.start}`, className: `bar bar_away${s.place === 'absent' ? ' bar_absent' : ''}`, style: this.at(s.start, s.end), label: what, title: `${name(t.teacherId)}, ${when}: ${what}` }];
                    }
                    if (s.roomId) return [{ key: `${t.teacherId}-${s.start}`, className: 'bar bar_away', style: this.at(s.start, s.end), label: this.placeName(s.roomId), title: `${name(t.teacherId)}, ${when}: in ${this.placeName(s.roomId)}` }];
                    return [];
                });
                // Away for the gap the list is about, said under their name (the clock shows when).
                const gap = this.gap;
                const away = home && gap ? t.segments.find((s) => s.place === 'absent' && s.start < gap.end && s.end > gap.start) : undefined;
                return { key: t.teacherId, name: name(t.teacherId), sub: away ? Word('absent', this.words) : '', className: `row${home ? '' : ' row_guest'}`, bars };
            });
    }

    /** The gaps: the room's stretches under, each with how many it is short, and any with no lead (R13a), in time order. */
    get gaps() {
        const under = (this.placed?.under ?? []).map((u) => ({ key: `${u.start}-${u.end}`, start: u.start, end: u.end, short: u.short, noLead: false }));
        // A stretch with no lead, less any part of it already under (that part is a gap already).
        const noLead = (this.placed?.noLead ?? []).flatMap((n) => {
            let parts = [{ start: toMinutes(n.start), end: toMinutes(n.end) }];
            for (const u of under) {
                const from = toMinutes(u.start);
                const to = toMinutes(u.end);
                parts = parts.flatMap((p) => (to <= p.start || from >= p.end ? [p] : [{ start: p.start, end: from }, { start: to, end: p.end }].filter((q) => q.start < q.end)));
            }
            return parts.map((p) => ({ key: `${toTime(p.start)}-${toTime(p.end)}`, start: toTime(p.start), end: toTime(p.end), short: 0, noLead: true }));
        });
        return [...under, ...noLead].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
    }

    /**
     * The gap the list is about: the one chosen in the pop-up; once someone is placed, the room's next short
     * time after it (else its first); else the one asked for, else the first.
     * @returns {{ key: string, start: TimeText, end: TimeText, short: number, noLead: boolean } | null}
     */
    get gap() {
        const gaps = this.gaps;
        const asked = this.request;
        const after = this.after;
        const chosen = gaps.find((g) => g.key === this.chosenGap);
        if (chosen) return chosen;
        if (after) return gaps.find((g) => toMinutes(g.start) >= toMinutes(after)) ?? gaps[0] ?? null;
        return gaps.find((g) => asked && toMinutes(g.start) < toMinutes(asked.end) && toMinutes(g.end) > toMinutes(asked.start)) ?? gaps[0] ?? null;
    }

    /**
     * SHOW-207: one row for each person missing, striped exactly where someone is needed: row k holds the
     * gaps short by more than k. Each gap is a button (choose it; with a card picked, put that person
     * there) and a place to drop a card. Over one, it shows what placing does. A stretch with enough people
     * but no lead (R13a) is in a row of its own, "No lead".
     * @returns {GapRow[]}
     */
    get gapRows() {
        const most = Math.max(0, ...this.gaps.map((g) => g.short));
        const chosen = this.gap;
        /** @type {GapRow[]} */
        const rows = [];
        const noLead = this.gaps.some((g) => g.noLead);
        for (let k = 0; k < most + (noLead ? 1 : 0); k++) {
            const lead = k === most;
            const name = lead ? 'No lead' : 'Short';
            const bars = this.gaps
                .filter((g) => (lead ? g.noLead : g.short > k))
                .map((g) => {
                    const key = `${g.key}#${k}`;
                    const isOver = this.over?.gapKey === key;
                    const picked = this.picked ? this.optionOf(this.picked) : undefined;
                    const who = this.over ? this.optionOf(this.over.teacherId) : undefined;
                    const label = spoken(g.start, g.end);
                    const put = picked ? `Put ${picked.name} here: ${label}` : `${name} ${label}`;
                    return {
                        key,
                        start: g.start,
                        end: g.end,
                        className: `gap kv-mark-under kv-focus${chosen && chosen.key === g.key ? ' gap_chosen' : ''}${isOver ? ' gap_over' : ''}`,
                        style: this.at(g.start, g.end),
                        label: shortTimes(g.start, g.end),
                        title: label,
                        ariaLabel: put,
                        chosen: Boolean(chosen && chosen.key === g.key),
                        preview: isOver && who ? who.name : ''
                    };
                });
            rows.push({ key: `gaps-${k}`, label: name, bars });
        }
        return rows;
    }

    get hasGaps() {
        return this.gaps.length > 0;
    }


    /** R41 for the gap the list is about; nobody when there is no gap or the rules refuse it. */
    get options() {
        const gap = this.gap;
        if (!gap || !this.data || !this.date || !this.roomId) return [];
        try {
            return couldGoIn(this.data, this.date, this.roomId, gap.start, gap.end);
        } catch {
            return [];
        }
    }

    /** @param {Id} teacherId */
    optionOf(teacherId) {
        return this.options.find((o) => o.teacherId === teacherId);
    }

    /**
     * Assign cover's answer for a person and a gap (R14): their effects, facts and availability.
     * @param {Id} teacherId
     * @param {{ start: TimeText, end: TimeText } | null} [gap]
     * @returns {CoverOption | Frozen<CoverOption> | undefined}
     */
    coverOption(teacherId, gap = this.gap) {
        if (!gap || !this.data || !this.date || !this.roomId) return undefined;
        try {
            return coverFor(this.data, this.date, this.roomId, gap.start, gap.end).options.find((o) => o.teacherId === teacherId);
        } catch {
            return undefined;
        }
    }

    // ---------- who is covering, taken out after asking first (ACT-18, ACT-77) ----------

    get hasCovers() {
        return (this.covers ?? []).length > 0;
    }

    get coversHeading() {
        return `${Word('covering', this.words)} here`;
    }

    get coverRows() {
        return (this.covers ?? []).map((c) => {
            const name = c.name?.trim() || NO_NAME;
            const times = spoken(c.start, c.end);
            const confirming = this.confirming === c.id;
            // TEACH-670: a cover of an erased person's, or in their place, is read only.
            const removable = !c.locked;
            // ACT-77 (D163): a stand-in's cover is taken out with the rest of their day in that teacher's place.
            if (c.standIn) {
                const label = `Take ${name} out of ${c.standIn}'s place`;
                return { id: c.id, name, times, place: `In ${c.standIn}'s place`, confirming, removable, removeLabel: label, question: `${label}?`, button: 'Take out' };
            }
            return { id: c.id, name, times, place: '', confirming, removable, removeLabel: `Remove ${name}'s ${word('cover', this.words)}, ${times}`, question: `Remove this ${word('cover', this.words)}?`, button: 'Remove' };
        });
    }

    /** @param {{ currentTarget: { dataset: { coverId: Id } } }} event */
    askRemove(event) {
        this.confirming = event.currentTarget.dataset.coverId;
        this.focusNext = `[data-action="remove"][data-cover-id="${this.confirming}"]`;
    }

    /** Keep sends nothing, and puts focus back on the Remove asked (SHOW-135). */
    keep() {
        if (this.confirming) this.focusNext = `[data-action="ask-remove"][data-cover-id="${this.confirming}"]`;
        this.confirming = null;
    }

    /** @param {{ currentTarget: { dataset: { coverId: Id } } }} event */
    remove(event) {
        this.confirming = null;
        this.focusNext = 'input.search';
        this.dispatchEvent(new CustomEvent('remove', { detail: { coverId: event.currentTarget.dataset.coverId } }));
    }

    // ---------- marking the room fine (D92, ACT-60, ACT-61) ----------

    /** The mark over the stretch first chosen, while the pop-up is still on it (not moved on to another gap). */
    get fine() {
        return this.after || this.chosenGap ? null : this.request?.fine ?? null;
    }

    /** "Marked fine by Dana until 10:15 AM." */
    get fineText() {
        return this.fine ? `${fineWords(this.fine)}.` : '';
    }

    get fineNote() {
        return this.fine?.note?.trim() ? `Note: ${this.fine.note.trim()}` : '';
    }

    get isProgram() {
        return this.rooms.find((r) => r.id === this.roomId)?.kind === 'program';
    }

    /** Offered on a room (never a special program, R20) under at the stretch asked about, not marked already. */
    get canMarkFine() {
        return !this.isProgram && !this.fine && Boolean(this.gap);
    }

    get markTitle() {
        return `Mark ${this.roomName} fine: fewer children`;
    }

    get fineInvalid() {
        return this.fineError ? 'true' : 'false';
    }

    markFine() {
        const gap = this.gap;
        this.fineDraft = { start: gap?.start ?? '', end: gap?.end ?? '', note: '' };
        this.fineError = '';
        this.marking = true;
        this.focusNext = '[data-fine-field="start"]';
    }

    /** @param {{ target: { dataset: { fineField: 'start' | 'end' | 'note' }, value: string } }} event */
    fineInput(event) {
        this.fineDraft = { ...this.fineDraft, [event.target.dataset.fineField]: event.target.value };
    }

    cancelFine() {
        this.marking = false;
        this.fineError = '';
        this.focusNext = '[data-action="mark-fine"]';
    }

    /**
     * Times checked here first, in plain words (ACT-62); the door checks them again.
     * @param {Event} event
     */
    saveFine(event) {
        event.preventDefault();
        const start = (this.fineDraft.start ?? '').slice(0, 5);
        const end = (this.fineDraft.end ?? '').slice(0, 5);
        const refused = checkTimes(start, end);
        if (refused) {
            this.fineError = {
                notATime: 'Enter a time for From and Until, such as 9:00 AM.',
                notOnFiveMinutes: 'Use times on 5-minute marks, such as 9:05 AM.',
                endNotAfterStart: 'Until must be after From.'
            }[refused];
            this.focusNext = '[data-fine-field="start"]';
            return;
        }
        const note = (this.fineDraft.note ?? '').trim();
        // SHOW-178: the mark's note holds 255 characters, counted as Salesforce counts.
        if (lengthOf(note) > 255) {
            this.fineError = 'Use 255 characters or fewer.';
            this.focusNext = '[data-fine-field="note"]';
            return;
        }
        this.marking = false;
        this.fineError = '';
        this.dispatchEvent(new CustomEvent('markfine', { detail: { roomId: this.roomId, start, end, note } }));
    }

    askRemoveFine() {
        this.askingFine = true;
        this.focusNext = '[data-action="remove-fine"]';
    }

    keepFine() {
        this.askingFine = false;
        this.focusNext = '[data-action="ask-remove-fine"]';
    }

    removeFine() {
        this.askingFine = false;
        this.focusNext = 'input.search';
        const fine = this.fine;
        if (fine) this.dispatchEvent(new CustomEvent('removefine', { detail: { overrideId: fine.overrideId } }));
    }

    /**
     * SHOW-205, SHOW-206: the cards. Nothing until something is typed (default, D187: type a name); typed,
     * every active person whose name matches, A to Z, each with one plain fact.
     * @returns {Card[]}
     */
    get cards() {
        const query = plain(this.search);
        if (!query) return [];
        const spareSaid = new Set();
        return this.options
            .filter((o) => plain(o.name ?? '').includes(query))
            .map((o) => {
                const phone = o.fact.kind === 'notScheduled' ? this.teachers.find((t) => t.id === o.teacherId)?.mobile?.trim() ?? '' : '';
                // SHOW-159 (D188): when they said they can be called in that day, its own line; never an order or a mark (D23).
                let available = availableText(this.coverOption(o.teacherId)?.available);
                // "Already in" names this room or program when the fact names no other place (ACT-71).
                let fact = factText(o, (id) => this.placeName(id ?? this.roomId), this.words, spareSaid, phone);
                // R41 says "break" for a break or planning time: the plan says which, so planning time is named.
                if (o.fact.kind === 'break' && this.awayOnlyPlanning(o.teacherId)) fact = `On ${word('planning', this.words)} then`;
                // SHOW-160: someone not scheduled who said when they can come reads just that, with their phone.
                if (available && o.fact.kind === 'notScheduled' && o.whole) {
                    fact = phone ? `${available} · ${phone}` : available;
                    available = '';
                }
                const picked = this.picked === o.teacherId;
                return {
                    teacherId: o.teacherId,
                    key: o.teacherId,
                    name: o.name?.trim() || NO_NAME,
                    fact,
                    available,
                    className: `card kv-focus${picked ? ' card_picked' : ''}`,
                    pressed: String(picked),
                    ariaLabel: `${o.name?.trim() || NO_NAME}: ${fact}.${available ? ` ${available}.` : ''} ${picked ? 'Chosen: now choose a gap.' : 'Choose, then choose a gap, or drag onto a gap.'}`
                };
            });
    }

    /**
     * Whether a person's time away during the gap is all planning time, no break (the plan's segments).
     * @param {Id} teacherId
     */
    awayOnlyPlanning(teacherId) {
        const gap = this.gap;
        const t = this.plan?.teachers?.find((p) => p.teacherId === teacherId);
        if (!gap || !t) return false;
        const away = t.segments.filter((/** @type {Segment | Frozen<Segment>} */ s) => (s.place === 'break' || s.place === 'planning') && s.start < gap.end && s.end > gap.start);
        return away.length > 0 && away.every((s) => s.place === 'planning');
    }

    get hasCards() {
        return this.cards.length > 0;
    }

    get noMatch() {
        return Boolean(plain(this.search)) && !this.hasCards;
    }

    get noMatchText() {
        return `No ${word('teachers', this.words)} match.`;
    }

    /**
     * SHOW-208: what placing the card held over a gap (or picked) does, before letting go: when they would
     * cover here, what it does to the room they leave (coverFor's effects, D36), and that a message to them
     * is drafted (the frame sends it to To send).
     * @returns {{ lines: string[], message: string, put: string } | null}
     */
    get preview() {
        const who = this.over?.teacherId ?? this.picked;
        if (!who) return null;
        const option = this.optionOf(who);
        const gapKey = this.over?.gapKey;
        const gap = gapKey ? this.gaps.find((g) => gapKey.startsWith(`${g.key}#`)) : this.gap;
        if (!option || !gap) return null;
        const times = timesFor(option, gap);
        const lines = [`${option.name} covers ${this.roomName} ${times.map((t) => spoken(t.start, t.end)).join(', ')}`];
        if (!option.can) {
            // Placed for the whole gap: what it does to the room they leave (D36), and a break or planning
            // time it would take (SHOW-86).
            const cover = this.coverOption(who, gap);
            for (const e of cover?.effects ?? []) {
                lines.push(e.kind === 'noLead' ? `${this.placeName(e.roomId)} has no lead ${spoken(e.start, e.end)}` : `${this.placeName(e.roomId)} goes ${e.short} short ${spoken(e.start, e.end)}`);
            }
            for (const l of lostTimes(cover?.facts, /** @type {CenterWords} */ (this.words))) lines.push(`${l.text}${l.when}${l.after}`);
            // SHOW-27: someone absent then fills nothing (R3).
            const absent = absentText(cover?.facts, /** @type {CenterWords} */ (this.words));
            if (absent) lines.push(absent);
        } else if (option.fact.kind === 'spare') {
            lines.push(`${this.placeName(option.fact.roomId)} keeps its ratio`);
        }
        return { lines, message: `Drafts a message to ${option.name}`, put: this.over ? '' : `Put in, ${times.map((x) => spoken(x.start, x.end)).join(', ')}` };
    }

    /** A card chosen (not held): "Put in, 10:45 AM to 11:15 AM" places them on the gap the list is about. */
    get putLabel() {
        return this.preview?.put ?? '';
    }

    /** Nothing held or chosen: what was saved, else a word on what to do; the space is kept so nothing moves. */
    get idleText() {
        if (this.preview) return '';
        if (this.said) return this.said;
        return this.hasGaps ? 'Choose a striped time, then drag someone onto it or choose them.' : '';
    }

    get showAlso() {
        return !this.preview && Boolean(this.also?.rows?.length);
    }

    /** @param {{ currentTarget: { dataset: { start: TimeText, end: TimeText } } }} event */
    alsoCover(event) {
        const { start, end } = event.currentTarget.dataset;
        // The button pressed goes once sent: focus to the next one offered, else Search (SHOW-24).
        this.focusNext = `[data-action="also"]:not([data-start="${start}"])`;
        this.dispatchEvent(new CustomEvent('also', { detail: { start, end } }));
    }

    alsoCoverAll() {
        this.focusNext = 'input.search';
        this.dispatchEvent(new CustomEvent('alsoall'));
    }

    putIn() {
        const gap = this.gap;
        if (this.picked && gap) this.place(this.picked, gap.key);
    }

    unpick() {
        this.picked = null;
    }

    get previewLines() {
        return (this.preview?.lines ?? []).map((text, i) => ({ key: `p-${i}`, text }));
    }

    get previewMessage() {
        return this.preview?.message ?? '';
    }

    /** @param {Event & { target: HTMLInputElement }} event */
    typed(event) {
        this.search = event.target.value;
    }

    /**
     * A gap chosen: with a card picked, that person is put there; else the list is about this gap.
     * @param {{ currentTarget: { dataset: { key: string } } }} event
     */
    chooseGap(event) {
        const key = event.currentTarget.dataset.key;
        // ACT-83: choosing anything else lets the skip question go unanswered.
        this.skipAsk = null;
        if (this.picked) {
            this.place(this.picked, key);
            return;
        }
        this.chosenGap = key.split('#')[0];
    }

    /**
     * A card chosen by a click, a tap or the keyboard (not a drag): picked, or let go when chosen again.
     * @param {{ currentTarget: { dataset: { teacherId: Id } } }} event
     */
    chooseCard(event) {
        if (this.dragged) {
            this.dragged = false;
            return;
        }
        const id = event.currentTarget.dataset.teacherId;
        this.skipAsk = null;
        this.picked = this.picked === id ? null : id;
    }
    dragged = false;

    /**
     * Put a person on a gap: `place` with the times they cover (SHOW-209).
     * @param {Id} teacherId
     * @param {string} gapKey
     */
    place(teacherId, gapKey) {
        const gap = this.gaps.find((g) => gapKey.startsWith(`${g.key}#`) || gapKey === g.key);
        if (!gap) return;
        const times = timesFor(this.optionOf(teacherId), gap);
        // ACT-83: a break or planning time in those times is asked about first.
        const away = this.awayIn(teacherId, times);
        if (away.length) {
            const first = away[0];
            this.picked = null;
            this.over = null;
            this.skipAsk = { teacherId, times, gapStart: gap.start, asked: this.askedKey, away, moving: false, form: { start: first.start, end: first.end }, error: '' };
            this.focusNext = '[data-action="skip-yes"]';
            return;
        }
        this.send(teacherId, times, [], gap.start);
    }

    /**
     * ACT-83: the breaks and planning times of a person that fall in the times they would cover, each with
     * the usual times it has that day (from their usual block), or the one-day change it comes from.
     * @param {Id} teacherId
     * @param {readonly Stretch[]} times
     * @returns {Away[]}
     */
    awayIn(teacherId, times) {
        const t = this.plan?.teachers?.find((p) => p.teacherId === teacherId);
        const date = this.date;
        if (!t || !date) return [];
        /** @type {Away[]} */
        const found = [];
        for (const s of t.segments) {
            if (s.place !== 'break' && s.place !== 'planning') continue;
            if (!times.some((x) => s.start < x.end && s.end > x.start)) continue;
            if (s.dayChangeId) {
                const d = (this.data?.dayChanges ?? []).find((x) => x.id === s.dayChangeId);
                // A break moved by a shift switch (R46) belongs to the switch: not asked about, so the switch
                // is never overwritten; a cover over it stays a problem (R10), as Leave it.
                if (d?.kind === 'hours') continue;
                if (d?.start && d.end && !found.some((f) => f.dayChangeId === d.id)) found.push({ kind: s.place, start: d.start, end: d.end, usualStart: d.usualStart ?? null, usualEnd: d.usualEnd ?? null, dayChangeId: d.id });
                continue;
            }
            const at = toMinutes(s.start);
            const block = (this.data?.usualBlocks ?? []).find((b) => b.teacherId === teacherId && b.kind === s.place && blockAppliesOn(b, date, this.data?.center)
                && !checkTimes(b.start, b.end) && toMinutes(b.start) <= at && at < toMinutes(b.end));
            if (block && !found.some((f) => f.usualStart === block.start && f.kind === block.kind)) {
                found.push({ kind: s.place, start: block.start, end: block.end, usualStart: block.start, usualEnd: block.end, dayChangeId: null });
            }
        }
        return found;
    }

    /** What the pop-up is about: its room, stretch and day, so a question about another is never answered here. */
    get askedKey() {
        const r = this.request;
        return `${this.date}|${r?.roomId}|${r?.start}|${r?.end}`;
    }

    /** ACT-83: the question, in the center's words. */
    get skipView() {
        const ask = this.skipAsk;
        if (!ask) return null;
        const name = this.data?.teachers?.find((t) => t.id === ask.teacherId)?.name?.trim() || NO_NAME;
        const list = ask.away.map((a) => `${word(a.kind === 'planning' ? 'planning' : 'break', this.words)}, ${spoken(a.start, a.end)}`);
        const said = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0];
        const one = ask.away.length === 1 ? word(ask.away[0].kind === 'planning' ? 'planning' : 'break', this.words) : '';
        return {
            question: `Skip their ${said}?`,
            label: `${name}: skip their ${said}?`,
            canMove: ask.away.length === 1,
            moving: ask.moving,
            moveTitle: `${one.charAt(0).toUpperCase()}${one.slice(1)} for ${name} on this day only`,
            values: ask.form,
            error: ask.error,
            invalid: String(Boolean(ask.error))
        };
    }

    /** Skip it: the skip and the cover saved as one change. */
    skipYes() {
        const ask = /** @type {SkipAsk} */ (this.skipAsk);
        this.skipAsk = null;
        this.send(ask.teacherId, ask.times, /** @type {object[]} */ (ask.away.map((a) => this.dayChangeOf(ask.teacherId, a, null, null))), ask.gapStart);
    }

    /** Leave it: the cover placed over the break, which stays a problem (R10). */
    skipNo() {
        const ask = /** @type {SkipAsk} */ (this.skipAsk);
        this.skipAsk = null;
        this.send(ask.teacherId, ask.times, [], ask.gapStart);
    }

    /** Move it…: the break's times that day. */
    skipMove() {
        this.skipAsk = { .../** @type {SkipAsk} */ (this.skipAsk), moving: true };
        this.focusNext = '[data-skip-field="start"]';
    }

    /** @param {{ target: { dataset: { skipField: 'start' | 'end' }, value: string } }} event */
    skipInput(event) {
        const ask = /** @type {SkipAsk} */ (this.skipAsk);
        this.skipAsk = { ...ask, form: { ...ask.form, [event.target.dataset.skipField]: event.target.value }, error: '' };
    }

    /** The moved break saved with the cover, refused in words when its times aren't times (R11). */
    skipSaveMove() {
        const ask = /** @type {SkipAsk} */ (this.skipAsk);
        const { start, end } = ask.form;
        const refused = !start || !end ? 'notATime' : checkTimes(start, end);
        if (refused) {
            this.skipAsk = { ...ask, error: refused === 'notOnFiveMinutes' ? 'Use times on 5-minute marks.' : refused === 'endNotAfterStart' ? 'The end must be after the start.' : 'Enter a start and an end.' };
            this.focusNext = '[data-skip-field="start"]';
            return;
        }
        this.skipAsk = null;
        const change = this.dayChangeOf(ask.teacherId, ask.away[0], start, end);
        this.send(ask.teacherId, ask.times, change ? [change] : [], ask.gapStart);
    }

    /** Cancel: nobody placed. */
    skipCancel() {
        this.skipAsk = null;
        this.focusNext = 'input.search';
    }

    /**
     * The one-day change for a break or planning time: new times, or skipped (null). One added for the day
     * and skipped is removed.
     * @param {Id} teacherId
     * @param {Away} a
     * @param {TimeText | null} start
     * @param {TimeText | null} end
     */
    dayChangeOf(teacherId, a, start, end) {
        if (a.dayChangeId && !a.usualStart && !start) return { type: 'removeRecord', kind: 'dayChange', id: a.dayChangeId };
        // Its usual times again: nothing to keep for the day (as TEACH-65).
        if (start && start === a.usualStart && end === a.usualEnd) return a.dayChangeId ? { type: 'removeRecord', kind: 'dayChange', id: a.dayChangeId } : null;
        return {
            type: 'saveRecord',
            kind: 'dayChange',
            record: { ...(a.dayChangeId ? { id: a.dayChangeId } : {}), teacherId, date: this.date, kind: a.kind, usualStart: a.usualStart, usualEnd: a.usualEnd, start, end }
        };
    }

    /**
     * The cover sent, with any one-day changes to go with it (ACT-83).
     * @param {Id} teacherId
     * @param {Stretch[]} times
     * @param {object[]} dayChanges
     * @param {TimeText} gapStart the gap's start, so the room's next short time comes next
     */
    send(teacherId, times, dayChanges, gapStart) {
        this.skipAsk = null;
        this.picked = null;
        this.over = null;
        // It stays open and moves on to the room's next short time once this one is saved (D191, option A).
        this.chosenGap = null;
        this.after = gapStart;
        this.search = '';
        // What was pressed goes once placed: focus to Search, for the next person (SHOW-24).
        this.focusNext = 'input.search';
        this.dispatchEvent(new CustomEvent('place', { detail: dayChanges.length ? { teacherId, times, dayChanges } : { teacherId, times } }));
    }

    close() {
        this.dispatchEvent(new CustomEvent('close'));
    }

    /**
     * Tab and Shift+Tab stay inside the pop-up while it is open (SHOW-623); Escape steps back, then closes.
     * @param {KeyboardEvent} event
     */
    key(event) {
        if (event.key === 'Tab') {
            keepTabInside(event, /** @type {HTMLElement | null} */ (this.root.querySelector('[role="dialog"]')), this.root.activeElement);
            return;
        }
        if (event.key !== 'Escape') return;
        // Escape lets go of a card being dragged, then of one picked, then closes.
        if (this.drag) {
            // The click that follows letting go is not a tap.
            if (this.drag.moved) this.dragged = true;
            this.endDrag();
            return;
        }
        if (this.picked) {
            this.picked = null;
            return;
        }
        if (this.skipAsk) {
            this.skipCancel();
            return;
        }
        // Only a question or form still drawn is answered by Escape; else it closes (ACT-18, ACT-61).
        const covered = (this.covers ?? []).some((c) => c.id === this.confirming);
        if (covered || (this.askingFine && this.fine) || (this.marking && this.canMarkFine)) {
            this.confirming = null;
            this.askingFine = false;
            this.marking = false;
            return;
        }
        this.close();
    }

    /**
     * SHOW-210: a card pressed with a mouse, a finger or a pen. Moved past a few pixels it is a drag: a copy
     * follows the pointer and each gap under it shows what placing does; let go over a gap, it is placed.
     * @param {PointerEvent & { currentTarget: HTMLElement }} event
     */
    pressCard(event) {
        if (event.button !== 0 && event.pointerType === 'mouse') return;
        // A drop that took its card away leaves the click that follows it nowhere to land: a new press starts afresh.
        this.dragged = false;
        const card = event.currentTarget;
        const rects = [...this.root.querySelectorAll('[data-gap]')].map((el) => ({ key: /** @type {HTMLElement} */ (el).dataset['key'] ?? '', rect: el.getBoundingClientRect() }));
        const at = card.getBoundingClientRect();
        // Only the part of the day in view counts: not under the names, not scrolled out of sight.
        const clockRect = /** @type {HTMLElement | null} */ (this.root.querySelector('.clock'))?.getBoundingClientRect();
        const view = clockRect && clockRect.width > 0 ? { left: clockRect.left + LABEL_PX, right: clockRect.right, top: clockRect.top, bottom: clockRect.bottom } : null;
        this.drag = { teacherId: card.dataset['teacherId'] ?? '', x: event.clientX, y: event.clientY, height: at.height, moved: false, pointerId: event.pointerId, rects, view, ghost: null };
        card.setPointerCapture?.(event.pointerId);
    }

    /** @param {PointerEvent & { currentTarget: HTMLElement }} event */
    moveCard(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < DRAG_PX) return;
        event.preventDefault();
        if (!drag.moved) {
            drag.moved = true;
            const ghost = /** @type {HTMLElement} */ (event.currentTarget.cloneNode(true));
            ghost.classList.add('kv-drag-ghost');
            ghost.setAttribute('aria-hidden', 'true');
            /** @type {HTMLElement} */ (this.root.querySelector('.kv-drag-layer')).appendChild(ghost);
            drag.ghost = ghost;
        }
        // The copy rides above the pointer, so the gap under it and the lines saying what placing does stay in view.
        if (drag.ghost) drag.ghost.style.transform = `translate(${event.clientX - GHOST_GAP_PX}px, ${event.clientY - drag.height - GHOST_GAP_PX}px)`;
        const v = drag.view;
        const inView = !v || (event.clientX >= v.left && event.clientX <= v.right && event.clientY >= v.top && event.clientY <= v.bottom);
        const hit = inView && drag.rects.find(({ rect: r }) => event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom);
        const next = hit ? { teacherId: drag.teacherId, gapKey: hit.key } : null;
        if (next?.gapKey !== this.over?.gapKey) this.over = next;
    }

    /** @param {PointerEvent} event */
    releaseCard(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        const over = this.over;
        const moved = drag.moved;
        this.endDrag();
        if (!moved) return;
        // The click that follows a drag is not a tap; one that never comes (the card gone) is not waited for.
        this.dragged = true;
        setTimeout(() => {
            this.dragged = false;
        });
        if (over) this.place(over.teacherId, over.gapKey);
    }

    /** The browser took the pointer back (a scroll, a system gesture): nobody is placed. */
    cancelCard() {
        if (this.drag?.moved) this.dragged = true;
        this.endDrag();
    }

    endDrag() {
        this.drag?.ghost?.remove();
        this.drag = null;
        this.over = null;
    }
}
