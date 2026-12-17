// @ts-check
/** @import { Id, TimeText, Teacher, CoverOption, Override, Frozen } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
/** @import { Places } from 'c/kvellWhere' */
/** @import { CoverRequest } from 'c/kvellCoverSession' */
import { LightningElement, api } from 'lwc';
import { word, aWord, count } from 'c/kvellWords';
import { factLines, groupHeading, effectText, lostTimes, absentText, availableText } from 'c/kvellWhere';
import { groupCoverOptions } from 'c/kvellRules';
import { checkTimes } from 'c/kvellDateTime';
import { spoken, NO_NAME, fineWords } from 'c/kvellGrid';
import { lengthOf } from 'c/kvellFieldErrors';

/**
 * SHOW-32: each panel's latest opening (not a field, so no re-render): the stretch it opened for
 * (`key`, its room, start and end), where focus was when it opened (`from`), and whether taking
 * focus for it is over (`done`).
 * @type {WeakMap<KvellCoverPanel, { key: string, from: Element | null, done: boolean }>}
 */
const openings = new WeakMap();

/** Where focus is, through every shadow root: the element itself, or null for the page itself. */
function focusedNow() {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return !at || at === document.body ? null : at;
}
// ACT-66: the teachers ticked "Asked, waiting", kept for as long as this window is open (every
// Assign cover shares it) and never saved, so it is the admin's own note of who they have called.
/** @type {Set<Id>} */
const asked = new Set();

/** Forget who was ticked "Asked, waiting", as closing the window does: for tests, each of which is a window of its own. */
export function forgetAsked() {
    asked.clear();
}

// An email address Kvell can open a message to: one @, no spaces, nothing that would add to the link.
const EMAIL = /^[^\s@?&#]+@[^\s@?&#]+$/;

/**
 * Assign cover (R14): every active teacher, grouped by the facts for the chosen time (D98, SHOW-100:
 * free, on a break or planning time, in another room, not scheduled, already in this room, absent),
 * alphabetically within each group, with plain facts about where they are and what choosing them
 * would do to other rooms (D36). Kvell never ranks, recommends or pre-selects anyone (D23), and
 * never shows an absence reason (D25).
 *
 * Above them, who is already covering the room in that stretch, each with Remove, which asks first
 * in its row ("Remove this cover?" Remove / Keep); Keep sends nothing (ACT-18). A stretch chosen
 * only for its covers (request.assign false) shows just who is covering, with no teachers to choose.
 *
 * As in the approved Option B (D80, U2): headed by the room, with what this is and when in a muted
 * line and a small Collapse; a line saying where the stretch stands and what one more teacher does
 * ("1 of 2 teachers"); a Find field that narrows the teachers by name
 * as the admin types (across every group, keeping their headings, SHOW-102), taking focus when Assign cover opens and
 * saying how many are shown; what choosing a teacher would do as a problem tag with the drawn icon;
 * and a fade at the bottom while more of the list lies below.
 *
 * When the room is under there, "It's fine: fewer children" (D92) asks, in place, for which times on
 * this day (the stretch to begin with, any times on the same day) and an optional note, then sends
 * `markfine`; a stretch already marked fine shows who marked it, until when and the note, with
 * Remove the mark, which asks first and sends `removefine` (ACT-60, ACT-61). Both bubble, so the
 * grid around the panel saves them through Kvell's door with the day's date.
 *
 * Each teacher's row also says, as a fact, when choosing them would take their break or planning
 * time ("Their break, 1:00 PM to 1:30 PM, would be lost", SHOW-86, D26); shows how to reach them
 * from their record, their email and mobile as links, so the admin can call someone in (SHOW-85);
 * and has "Asked, waiting", a tick for the admin alone, kept while this window is open and never
 * saved (ACT-66). Nobody is hidden or ranked (D23, D98).
 *
 * Opened in place on the grid it closes with Collapse; opened as a phone's full-screen sheet
 * (`sheet`) it fills the screen and closes with Close (SHOW-88).
 *
 * Inputs: `request` { roomId, start, end, assign?, fine? } (fine: the override marking the stretch,
 * as the plan lists it), `options` from the doorway's coverFor, `teachers` (their records, for
 * how to reach them), `sheet` (true in a phone's sheet),
 * `covers` [{ id, name, start, end }] (the room's covers in the stretch), `rooms`, `words`,
 * `staffing` { have, need } (the stretch's teachers present and needed, for the summary line).
 * Events: `choose` { teacherId }, `remove` { coverId }, `close`, and, bubbling, `markfine`
 * { roomId, start, end, note } and `removefine` { overrideId }.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {CoverRequest & { fine?: Override | null }} PanelRequest the stretch asked about, with the override marking it fine, if any
 * @typedef {{ id: Id, name?: string, start: TimeText, end: TimeText, standIn?: string }} PanelCover who is covering the room in the stretch (kvellCoverSession's assignCover)
 * @typedef {{ id: Id, name?: string, kind?: string }} PanelPlace a room or a special program, as the frame's places list them
 * @typedef {{ have: number, need: number }} Staffing the stretch's teachers present and needed (assignCover gives it only with a need)
 */
export default class KvellCoverPanel extends LightningElement {
    /** @type {PanelRequest | undefined} */
    @api request;
    /** @type {readonly (CoverOption | Frozen<CoverOption>)[]} */
    @api options = [];
    /** @type {readonly PanelCover[]} */
    @api covers = [];
    /** @type {readonly PanelPlace[]} */
    @api rooms = [];
    /** @type {CenterWords} */
    @api words;
    /** @type {Staffing | null | undefined} */
    @api staffing;
    /** @type {readonly Teacher[]} */
    @api teachers = [];
    /** @type {boolean | string} */
    @api sheet = false;

    /** The day, in words ("Thu, Dec 10"), when it isn't today; said in the region's label (SHOW-32). */
    @api day = '';

    /**
     * Asked before it takes focus as it opens (SHOW-32): the frame may say no (none given: it may).
     * @type {(() => boolean) | undefined}
     */
    @api mayTakeFocus;
    askedIds = [...asked]; // who is ticked "Asked, waiting", read again on each tick so the rows redraw
    search = ''; // what is typed in Find
    more = false; // more of the list lies below what shows
    /** @type {Id | null} */
    confirming = null; // the cover whose Remove is being asked about
    /** @type {string | null} */
    focusNext = null; // where focus goes after the next render
    /** @type {HTMLElement | null} */
    lastFocused = null; // what last had focus here, to keep focus here when a redraw takes it away (SHOW-24)
    marking = false; // "It's fine: fewer children" is open, asking for which times
    fineDraft = { start: '', end: '', note: '' }; // what is typed there
    fineError = ''; // why those times can't be used
    /** @type {Id | null} */
    askingFine = null; // the mark whose Remove is being asked about

    get isAssign() {
        return this.request?.assign !== false;
    }

    get heading() {
        const { roomId, start, end } = this.request ?? {};
        const when = [this.day, start && end ? spoken(start, end) : ''].filter(Boolean).join(', ');
        return this.isAssign
            ? `Assign ${word('cover', this.words)}: ${this.roomName(roomId)}, ${when}`
            : `Who is ${word('covering', this.words)} ${this.roomName(roomId)}, ${when}`;
    }

    get roomTitle() {
        return this.roomName(this.request?.roomId);
    }

    /** "Assign cover · 10:45 AM to 11:15 AM", or "Who is covering · …". */
    get kindLine() {
        const { start, end } = this.request ?? {};
        const what = this.isAssign ? `Assign ${word('cover', this.words)}` : `Who is ${word('covering', this.words)}`;
        return start && end ? `${what} · ${spoken(start, end)}` : what;
    }

    /** Where the stretch stands: "1 of 2 teachers", "0 of 1 teacher". */
    get summary() {
        const { have, need } = this.staffing ?? {};
        // Number.isInteger has just said it is a number (the cast).
        if (!Number.isInteger(have) || !Number.isInteger(need) || /** @type {number} */ (need) <= 0) return '';
        return `${have} of ${need} ${word(need === 1 ? 'teacher' : 'teachers', this.words)}`;
    }

    /** Only in Assign cover: who is covering alone has nothing to add. */
    get summaryShown() {
        return this.isAssign && Boolean(this.summary);
    }

    get hasOptions() {
        return (this.options ?? []).length > 0;
    }

    /** Find, set apart from who is already covering when they are listed above it (U4). */
    get findClass() {
        return `find kv-field${this.hasCovers ? ' find_after' : ''}`;
    }

    get findLabel() {
        return `Find ${aWord('teacher', this.words)}`;
    }

    /** Said while a search narrows the list: "3 teachers shown". */
    get shownText() {
        if (!this.search.trim()) return '';
        const n = this.rows.length;
        return `${count(n, 'teacher', this.words)} shown`;
    }

    get noMatches() {
        return this.hasOptions && this.rows.length === 0;
    }

    get noMatchText() {
        return `No ${word('teachers', this.words)} match.`;
    }

    /** The panel, with the fade over its bottom edge while more of the list lies below. */
    get panelClass() {
        return `panel kv-card kv-surface${this.isSheet ? ' panel_sheet' : ''}${this.more ? ' panel_more' : ''}`;
    }

    /** In a phone's full-screen sheet (SHOW-88), not in place on the grid. */
    get isSheet() {
        return this.sheet === true || this.sheet === '' || this.sheet === 'true';
    }

    /** Opened in place on the grid: its close is Collapse, with the drawn icon. */
    get inPlace() {
        return !this.isSheet;
    }

    // ---------- marking the room fine (D92, ACT-60, ACT-61) ----------

    /** The override marking this stretch fine, as the plan lists it, or null. */
    get fine() {
        return this.isAssign ? this.request?.fine ?? null : null;
    }

    /** Remove the mark is being asked about, for the mark shown now (not one gone since, or another). */
    get asksRemoveFine() {
        return this.askingFine !== null && this.fine?.overrideId === this.askingFine;
    }

    /** "Marked fine by Dana until 10:15 AM: fewer children." */
    get fineText() {
        // Drawn only inside the fine mark's box (lwc:if={fine}).
        return `${fineWords(/** @type {Override} */ (this.fine))}.`;
    }

    get fineNote() {
        return this.fine?.note?.trim() ? `Note: ${this.fine.note.trim()}` : '';
    }

    /**
     * The place is a special program (D106), not a room: a program's need is what it says it needs,
     * so it is never marked fine (overrides are a room's, R20), and "this room" reads "this special
     * program" (ACT-71).
     */
    get isProgram() {
        return (this.rooms ?? []).find((r) => r.id === this.request?.roomId)?.kind === 'program';
    }

    /** "room", or "special program" for a program, in the center's words. */
    get placeWord() {
        return word(this.isProgram ? 'program' : 'room', this.words);
    }

    /** Offered only in Assign cover, on a room's stretch that is under and not marked already. */
    get canMarkFine() {
        const { have, need } = this.staffing ?? {};
        // Number.isInteger has just said both are numbers (the casts).
        return this.isAssign && !this.isProgram && !this.fine && Number.isInteger(have) && Number.isInteger(need) && /** @type {number} */ (have) < /** @type {number} */ (need);
    }

    /** "Mark Infants 3 fine: fewer children", heading the times asked for. */
    get markTitle() {
        return `Mark ${this.roomTitle} fine: fewer children`;
    }

    get fineErrorShown() {
        return Boolean(this.fineError);
    }

    get fineInvalid() {
        return this.fineError ? 'true' : 'false';
    }

    handleMarkFine() {
        const { start, end } = this.request ?? {};
        this.fineDraft = { start: start ?? '', end: end ?? '', note: '' };
        this.fineError = '';
        this.marking = true;
        this.focusNext = '[data-fine-field="start"]';
    }

    /** @param {{ target: { dataset: { fineField: 'start' | 'end' | 'note' }, value: string } }} event a From, Until or note box */
    handleFineInput(event) {
        this.fineDraft = { ...this.fineDraft, [event.target.dataset.fineField]: event.target.value };
    }

    /** Cancel sends nothing and puts focus back on "It's fine: fewer children". */
    handleCancelFine() {
        this.marking = false;
        this.fineError = '';
        this.focusNext = '[data-action="mark-fine"]';
    }

    /**
     * Times are checked here first, in plain words (ACT-62); the door checks them again.
     * @param {Event} event the form's submit
     */
    handleSaveFine(event) {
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
            this.fineError = 'Keep the note to 255 characters.';
            this.focusNext = '[data-fine-field="note"]';
            return;
        }
        this.marking = false;
        this.fineError = '';
        // The frame draws the panel only with a request (hasPanel, coverSheet) (the cast).
        this.dispatchEvent(new CustomEvent('markfine', { bubbles: true, detail: { roomId: /** @type {PanelRequest} */ (this.request).roomId, start, end, note } }));
    }

    handleAskRemoveFine() {
        this.askingFine = /** @type {Override} */ (this.fine).overrideId;
        this.focusNext = '[data-action="remove-fine"]';
    }

    handleKeepFine() {
        this.askingFine = null;
        this.focusNext = '[data-action="ask-remove-fine"]';
    }

    handleRemoveFine() {
        this.askingFine = null;
        // Remove the mark is drawn only inside the fine mark's box (lwc:if={fine}) (the cast).
        this.dispatchEvent(new CustomEvent('removefine', { bubbles: true, detail: { overrideId: /** @type {Override} */ (this.fine).overrideId } }));
    }

    /** @param {{ target: { value: string } }} event the Find box */
    handleFind(event) {
        this.search = event.target.value;
    }

    disconnectedCallback() {
        this.watching?.disconnect();
        this.watching = null;
    }

    /** Whether more of the list lies below, for the fade at the bottom. */
    measure() {
        // The template is this component's shadow root, and .body is the list's box (the casts).
        const body = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.body'));
        // Boolean(body) has just said the box is there (the casts).
        const more = Boolean(body) && /** @type {HTMLElement} */ (body).scrollTop + /** @type {HTMLElement} */ (body).clientHeight < /** @type {HTMLElement} */ (body).scrollHeight - 1;
        if (more !== this.more) this.more = more;
    }

    get hasCovers() {
        return (this.covers ?? []).length > 0;
    }

    get coversHeading() {
        return `Already ${word('covering', this.words)} here`;
    }

    get removeQuestion() {
        return `Remove this ${word('cover', this.words)}?`;
    }

    get coverRows() {
        return (this.covers ?? []).map((c) => {
            const name = c.name?.trim() || NO_NAME;
            const times = spoken(c.start, c.end);
            // ACT-77 (D163): a stand-in's cover is taken out with the rest of their day in that teacher's place.
            if (c.standIn) {
                const label = `Take ${name} out of ${c.standIn}'s place`;
                return { id: c.id, name, times, place: `In ${c.standIn}'s place`, confirming: this.confirming === c.id, asking: String(this.confirming === c.id), removeLabel: label, question: `${label}?`, button: 'Take out' };
            }
            return { id: c.id, name, times, place: '', confirming: this.confirming === c.id, asking: String(this.confirming === c.id), removeLabel: `Remove ${name}'s ${word('cover', this.words)}, ${times}`, question: this.removeQuestion, button: 'Remove' };
        });
    }

    /** In place it widened the room's column, so closing collapses it; a phone's sheet closes (SHOW-88). */
    get closeLabel() {
        return this.isSheet ? 'Close' : 'Collapse';
    }

    /** Every teacher shown (Find narrows them), in their groups' order (D98). */
    get rows() {
        return this.groups.flatMap((g) => g.rows);
    }

    /**
     * SHOW-100: the teachers grouped by the facts for the stretch, alphabetical within each group,
     * each group with its heading and count and named as a list for a screen reader ("Free then, 3
     * teachers"). Find narrows every group by name and keeps the headings of those with anyone left
     * (SHOW-102). Nobody is ranked, starred, suggested or hidden (D23, SHOW-103).
     */
    get groups() {
        const typed = this.search.trim().toLowerCase();
        const shown = (this.options ?? []).filter((o) => !typed || (o.name?.trim() || NO_NAME).toLowerCase().includes(typed));
        return groupCoverOptions(shown).map((g) => {
            const n = g.options.length;
            const heading = this.groupHeading(g.key);
            const counted = count(n, 'teacher', this.words);
            return { key: g.key, headingId: `group-${g.key}`, title: `${heading} · ${n}`, spoken: `${heading}, ${counted}`, rows: g.options.map((o) => this.rowOf(o)) };
        });
    }

    /**
     * Each group's heading, in the center's words.
     * @param {string} key
     * @returns {string | undefined}
     */
    groupHeading(key) {
        return groupHeading(key, this.words, this.placeWord);
    }

    /**
     * How the places are named in a teacher's facts: by the panel's rooms, "this room" for the one covered.
     * @returns {Places}
     */
    get places() {
        return { name: (id) => this.roomName(id), here: this.placeWord };
    }

    /**
     * One teacher's row: where they are, what choosing them would take or do, how to reach them.
     * @param {(CoverOption | Frozen<CoverOption>) & { partial: boolean }} o
     */
    rowOf(o) {
        const name = o.name?.trim() || NO_NAME;
        const effects = o.effects.map((e, i) => ({ key: `e${i}`, ...effectText(e, this.words, (id) => this.roomName(id)) }));
        // A cover during the teacher's absence fills nothing (R3), so choosing them is flagged.
        const absent = absentText(o.facts, this.words);
        if (absent) effects.push({ key: 'absent', text: absent, when: '' });
        // The Assign button is described by the teacher's facts and effects, so a screen reader
        // hears where they are and what choosing them would do with the button (ACT-19).
        const factsId = `facts-${o.teacherId}`;
        const effectsId = `effects-${o.teacherId}`;
        const lostId = `lost-${o.teacherId}`;
        const lost = lostTimes(o.facts, this.words).map((l, i) => ({ key: `l${i}`, ...l }));
        // A partial fit says each part on one line (SHOW-101): "Free 10:45 AM to 11:00 AM, then in Threes 2".
        // SHOW-159: when they said they can be called in that day, one more plain fact; never an order or a mark (D23).
        const available = availableText(o.available);
        // SHOW-160 (D163): someone with no place on the plan then, who said when they are available, reads
        // just "Available 7:30 AM to 12:30 PM": "Not scheduled" before it says nothing more.
        const offOnly = (o.facts ?? []).length > 0 && o.facts.every((f) => f.status === 'notScheduled');
        const facts = available && offOnly ? [] : factLines(o.facts, o.partial, this.words, this.places).map((text, i) => ({ key: `f${i}`, text }));
        if (available) facts.push({ key: 'available', text: available });
        return {
            teacherId: o.teacherId,
            factsId,
            effectsId,
            lostId,
            describedBy: [factsId, lost.length > 0 ? lostId : '', effects.length > 0 ? effectsId : ''].filter(Boolean).join(' '),
            name,
            lost,
            hasLost: lost.length > 0,
            ...this.contactOf(o.teacherId, name),
            asked: this.askedIds.includes(o.teacherId),
            // "Assign", as the panel is named: one word for the action on every screen (U15).
            chooseLabel: `Assign ${name}`,
            facts,
            effects,
            hasEffects: effects.length > 0
        };
    }

    /**
     * SHOW-85: their email and mobile from their record, each a link when it can be one.
     * @param {Id} teacherId
     * @param {string} name
     */
    contactOf(teacherId, name) {
        /** @type {Partial<Teacher>} */
        const record = (this.teachers ?? []).find((t) => t.id === teacherId) ?? {};
        const email = typeof record.email === 'string' ? record.email.trim() : '';
        const mobile = typeof record.mobile === 'string' ? record.mobile.trim() : '';
        const dial = mobile.replace(/[^\d+]/g, '');
        return {
            email,
            mobile,
            hasContact: Boolean(email || mobile),
            emailHref: EMAIL.test(email) ? `mailto:${email}` : null,
            emailLabel: `Email ${name}, ${email}`,
            // Said whole on the tick itself, with no space before the colon (U4).
            askedLabel: `Asked, waiting: ${name}`,
            mobileHref: /\d/.test(dial) ? `tel:${dial}` : null,
            mobileLabel: `Call ${name}, ${mobile}`
        };
    }

    /**
     * ACT-66: "Asked, waiting" ticked or cleared, for this window only; nothing is sent.
     * @param {{ target: { dataset: { asked: Id }, checked: boolean } }} event a teacher's tick
     */
    handleAsked(event) {
        const id = event.target.dataset.asked;
        if (event.target.checked) asked.add(id);
        else asked.delete(id);
        this.askedIds = [...asked];
    }

    get isEmpty() {
        return this.isAssign ? (this.options ?? []).length === 0 : !this.hasCovers;
    }

    get emptyText() {
        return this.isAssign ? `No active ${word('teachers', this.words)}.` : `Nobody is ${word('covering', this.words)} here now.`;
    }

    /**
     * @param {Id | null | undefined} roomId
     * @returns {string}
     */
    roomName(roomId) {
        return (this.rooms ?? []).find((r) => r.id === roomId)?.name?.trim() || NO_NAME;
    }

    // The panel opens with focus in it, so Escape and the keyboard work straight away: on Find when
    // there are teachers to choose from, else on Collapse. Opening never scrolls the grid by itself.
    renderedCallback() {
        // "It's fine: fewer children" asked for times, and the stretch was marked elsewhere since (or
        // is no longer under): the form is gone, with what was typed, and Escape closes the panel (ACT-60).
        if (this.marking && !this.canMarkFine) {
            this.marking = false;
            this.fineError = '';
        }
        this.measure();
        // Opened in place, the panel gets its height only once the grid has laid out the details
        // beside the stretch, after this first render: measured again whenever the list's box
        // changes size, so the fade shows from the start (U4).
        // The template is this component's shadow root, and .body is the list's box (the casts).
        const body = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.body'));
        if (!this.watching && body && typeof ResizeObserver === 'function') {
            this.watching = new ResizeObserver(() => {
                this.measure();
                this.focusOnceLaidOut();
            });
            this.watching.observe(body);
        }
        this.keepFocusIn();
        if (this.focusNext) {
            // The template is this component's shadow root, and focusNext names a field or a button (the casts).
            const target = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(this.focusNext));
            this.focusNext = null;
            target?.focus();
        }
        // A new opening: the panel's first render, or another stretch chosen while it is open (the same
        // panel, kept). Watched afresh, so the grid's laying it out for that stretch is heard.
        const key = `${this.request?.roomId ?? ''}|${this.request?.start ?? ''}|${this.request?.end ?? ''}`;
        if (openings.get(this)?.key === key) return;
        const again = openings.has(this);
        openings.set(this, { key, from: focusedNow(), done: false });
        if (again && body && this.watching) {
            this.watching.unobserve(body);
            this.watching.observe(body);
        }
        this.takeFirstFocus();
    }

    /**
     * SHOW-32: Assign cover opens with focus on Find, else on Collapse. Opened in place, its first
     * render can come before the grid has drawn the place it goes (its slot beside the chosen
     * stretch), where nothing can take focus, and the stretch's own button, which held focus, is
     * then drawn anew, leaving focus on the page itself. So it tries at the opening and, when that
     * didn't land, once more when the grid has laid it out (focusOnceLaidOut); after that, never
     * again for that opening.
     */
    takeFirstFocus() {
        const opening = openings.get(this);
        if (!opening || opening.done) return;
        if (this.mayTakeFocus && !this.mayTakeFocus()) {
            this.endOpening(false);
            return;
        }
        // The template is this component's shadow root, and Find and Collapse/Close are a box and a button (the casts, all three).
        const root = /** @type {ShadowRoot} */ (this.template);
        const target = /** @type {HTMLElement | null} */ (root.querySelector('[data-find]') ?? root.querySelector('[data-close]'));
        target?.focus({ preventScroll: true });
        if (target && root.activeElement === target) this.endOpening(true);
    }

    /**
     * Taking focus for this opening is over: the frame is told whether it landed, so that, arriving
     * from another screen, it can put focus on the title instead (SHOW-24, SHOW-32).
     * @param {boolean} landed
     */
    endOpening(landed) {
        const opening = openings.get(this);
        if (!opening || opening.done) return;
        opening.done = true;
        this.dispatchEvent(new CustomEvent('opened', { detail: { landed } }));
    }

    /**
     * The one try after the opening's, at the first size the grid gives the list's box: only while
     * focus is on the page itself, or still where it was at the opening (the stretch chosen, about to
     * be drawn anew), so it never takes focus from anything the admin, or the screen, moved it to.
     * Landed or not, taking focus for this opening is then over.
     */
    focusOnceLaidOut() {
        const opening = openings.get(this);
        if (!opening || opening.done) return;
        const now = focusedNow();
        if (!now || now === opening.from) this.takeFirstFocus();
        this.endOpening(false);
    }

    /** @param {{ currentTarget: { dataset: { coverId: Id } } }} event a cover's Remove: it asks first, in the cover's row */
    handleAskRemove(event) {
        const id = event.currentTarget.dataset.coverId;
        this.confirming = id;
        this.focusNext = `[data-action="remove"][data-cover-id="${id}"]`;
    }

    /** @param {FocusEvent} event focus arriving anywhere in the panel */
    handleFocusIn(event) {
        this.lastFocused = /** @type {HTMLElement} */ (event.target);
    }

    /**
     * Focus leaving on purpose (a click on the page, Tab out of the panel, never only another window or
     * tab chosen) forgets what had it, so a later
     * redraw never pulls focus back here (on a tablet that would open the keyboard). Checked after the
     * event: what left is still on the page then, and nothing here took focus since; one drawn away by a
     * redraw is not, and is kept for keepFocusIn.
     * @param {FocusEvent} event
     */
    handleFocusOut(event) {
        const left = /** @type {HTMLElement} */ (event.target);
        setTimeout(() => {
            // Another window or tab chosen: focusout comes, but the element keeps focus here for when the
            // admin comes back; only focus that really moved is forgotten.
            // The template is this component's shadow root (the cast).
            const still = /** @type {ShadowRoot} */ (this.template).activeElement === left;
            if (this.lastFocused === left && left.isConnected && document.hasFocus() && !still) this.lastFocused = null;
        }, 0);
    }

    /**
     * SHOW-24: what held focus here taken away by a redraw (a Remove question about a cover or a mark
     * gone since, after a reload) leaves focus on Find, else Collapse, never on the page, so Escape
     * still works. Only when focus is on the page itself: anywhere else, it was moved on purpose.
     */
    keepFocusIn() {
        const was = this.lastFocused;
        if (!was || was.isConnected || this.focusNext || focusedNow()) return;
        this.lastFocused = null;
        // The template is this component's shadow root, and Find and Collapse/Close are a box and a button (the casts, all three).
        const root = /** @type {ShadowRoot} */ (this.template);
        /** @type {HTMLElement | null} */ (root.querySelector('[data-find]') ?? root.querySelector('[data-close]'))?.focus({ preventScroll: true });
    }

    /** Keep sends nothing and puts focus back on that cover's Remove. */
    handleKeep() {
        const id = this.confirming;
        this.confirming = null;
        this.focusNext = `[data-action="ask-remove"][data-cover-id="${id}"]`;
    }

    /** @param {{ currentTarget: { dataset: { coverId: Id } } }} event the cover's Remove, asked about */
    handleRemove(event) {
        this.confirming = null;
        this.dispatchEvent(new CustomEvent('remove', { detail: { coverId: event.currentTarget.dataset.coverId } }));
    }

    /** @param {{ currentTarget: { dataset: { teacherId: Id } } }} event a teacher's Assign */
    handleChoose(event) {
        this.dispatchEvent(new CustomEvent('choose', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }

    handleClose() {
        this.dispatchEvent(new CustomEvent('close'));
    }

    /**
     * Escape answers Keep while Remove is being asked about, cancels marking fine, and closes the panel otherwise.
     * @param {KeyboardEvent} event
     */
    handleKeydown(event) {
        if (event.key !== 'Escape') return;
        // A question about a cover or a mark gone since (removed elsewhere, then a reload) is no longer asked.
        if (this.confirming && this.covers.some((c) => c.id === this.confirming)) this.handleKeep();
        else if (this.asksRemoveFine) this.handleKeepFine();
        else if (this.marking && this.canMarkFine) this.handleCancelFine();
        else this.handleClose();
    }
}
