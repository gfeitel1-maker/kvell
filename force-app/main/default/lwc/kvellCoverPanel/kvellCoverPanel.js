import { LightningElement, api } from 'lwc';
import { word, Word, aWord } from 'c/kvellWords';
import { checkTimes } from 'c/coverageRules';
import { spoken, NO_NAME, fineWords } from 'c/kvellGrid';
import { groupOptions } from './coverGroups';

const focused = new WeakSet(); // panels that have taken focus once (not a field, so no re-render)
// ACT-66: the teachers ticked "Asked, waiting", kept for as long as this window is open (every
// Assign cover shares it) and never saved, so it is the admin's own note of who they have called.
const asked = new Set();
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
 * ("1 of 2 now. One more teacher makes it 2 of 2."); a Find field that narrows the teachers by name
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
 * as the plan lists it), `options` from coverageRules.coverOptions, `teachers` (their records, for
 * how to reach them), `sheet` (true in a phone's sheet),
 * `covers` [{ id, name, start, end }] (the room's covers in the stretch), `rooms`, `words`,
 * `staffing` { have, need } (the stretch's teachers present and needed, for the summary line).
 * Events: `choose` { teacherId }, `remove` { coverId }, `close`, and, bubbling, `markfine`
 * { roomId, start, end, note } and `removefine` { overrideId }.
 */
export default class KvellCoverPanel extends LightningElement {
    @api request;
    @api options = [];
    @api covers = [];
    @api rooms = [];
    @api words;
    @api staffing;
    @api teachers = [];
    @api sheet = false;
    askedIds = [...asked]; // who is ticked "Asked, waiting", read again on each tick so the rows redraw
    search = ''; // what is typed in Find
    more = false; // more of the list lies below what shows
    confirming = null; // the cover whose Remove is being asked about
    focusNext = null; // where focus goes after the next render
    marking = false; // "It's fine: fewer children" is open, asking for which times
    fineDraft = { start: '', end: '', note: '' }; // what is typed there
    fineError = ''; // why those times can't be used
    askingFine = false; // Remove the mark is being asked about

    get isAssign() {
        return this.request?.assign !== false;
    }

    get heading() {
        const { roomId, start, end } = this.request ?? {};
        const when = start && end ? spoken(start, end) : '';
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

    /** "1 of 2 now. One more teacher makes it 2 of 2.", or just where it stands when nobody is short. */
    get summary() {
        const { have, need } = this.staffing ?? {};
        if (!Number.isInteger(have) || !Number.isInteger(need) || need <= 0) return '';
        const now = `${have} of ${need} now.`;
        const short = need - have;
        if (short <= 0) return now;
        const more = short === 1 ? `One more ${word('teacher', this.words)} makes` : `${short} more ${word('teachers', this.words)} make`;
        return `${now} ${more} it ${need} of ${need}.`;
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
        return `${n} ${word(n === 1 ? 'teacher' : 'teachers', this.words)} shown`;
    }

    get noMatches() {
        return this.hasOptions && this.rows.length === 0;
    }

    get noMatchText() {
        return `No ${word('teacher', this.words)} matches. Clear the search to see everyone.`;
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

    /** "Marked fine by Dana until 10:15 AM: fewer children." */
    get fineText() {
        return `${fineWords(this.fine)}.`;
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
        return this.isAssign && !this.isProgram && !this.fine && Number.isInteger(have) && Number.isInteger(need) && have < need;
    }

    /** "Mark Infants 3 fine: fewer children", heading the times asked for. */
    get markTitle() {
        return `Mark ${this.roomTitle} fine: fewer children`;
    }

    get askFineQuestion() {
        return `Remove the mark? ${this.roomTitle} shows ${word('under', this.words)} again.`;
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

    handleFineInput(event) {
        this.fineDraft = { ...this.fineDraft, [event.target.dataset.fineField]: event.target.value };
    }

    /** Cancel sends nothing and puts focus back on "It's fine: fewer children". */
    handleCancelFine() {
        this.marking = false;
        this.fineError = '';
        this.focusNext = '[data-action="mark-fine"]';
    }

    /** Times are checked here first, in plain words (ACT-62); the door checks them again. */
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
        this.marking = false;
        this.fineError = '';
        const note = (this.fineDraft.note ?? '').trim().slice(0, 255);
        this.dispatchEvent(new CustomEvent('markfine', { bubbles: true, detail: { roomId: this.request.roomId, start, end, note } }));
    }

    handleAskRemoveFine() {
        this.askingFine = true;
        this.focusNext = '[data-action="remove-fine"]';
    }

    handleKeepFine() {
        this.askingFine = false;
        this.focusNext = '[data-action="ask-remove-fine"]';
    }

    handleRemoveFine() {
        this.askingFine = false;
        this.dispatchEvent(new CustomEvent('removefine', { bubbles: true, detail: { overrideId: this.fine.overrideId } }));
    }

    handleFind(event) {
        this.search = event.target.value;
    }

    disconnectedCallback() {
        this.watching?.disconnect();
        this.watching = null;
    }

    /** Whether more of the list lies below, for the fade at the bottom. */
    measure() {
        const body = this.template.querySelector('.body');
        const more = Boolean(body) && body.scrollTop + body.clientHeight < body.scrollHeight - 1;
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
            return { id: c.id, name, times, confirming: this.confirming === c.id, removeLabel: `Remove ${name}'s ${word('cover', this.words)}, ${times}` };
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
        return groupOptions(shown).map((g) => {
            const n = g.options.length;
            const heading = this.groupHeading(g.key);
            const count = `${n} ${word(n === 1 ? 'teacher' : 'teachers', this.words)}`;
            return { key: g.key, headingId: `group-${g.key}`, title: `${heading} · ${n}`, spoken: `${heading}, ${count}`, rows: g.options.map((o) => this.rowOf(o)) };
        });
    }

    /** Each group's heading, in the center's words. */
    groupHeading(key) {
        const w = (k) => word(k, this.words);
        return {
            free: 'Free then',
            away: `On ${aWord('break', this.words)} or ${w('planning')} then`,
            elsewhere: `In another ${w('room')} then`,
            off: 'Not scheduled then',
            here: `Already in this ${this.placeWord} then`,
            absent: `${Word('absent', this.words)} then`
        }[key];
    }

    /** One teacher's row: where they are, what choosing them would take or do, how to reach them. */
    rowOf(o) {
        const name = o.name?.trim() || NO_NAME;
        const effects = o.effects.map((e, i) => ({ key: `e${i}`, ...this.effectText(e) }));
        // A cover during the teacher's absence fills nothing (R3), so choosing them is flagged.
        if (o.facts.some((f) => f.status === 'absent')) effects.push({ key: 'absent', text: `Choosing them fills nothing while they are ${word('absent', this.words)}`, when: '' });
        // The Assign button is described by the teacher's facts and effects, so a screen reader
        // hears where they are and what choosing them would do with the button (ACT-19).
        const factsId = `facts-${o.teacherId}`;
        const effectsId = `effects-${o.teacherId}`;
        const lostId = `lost-${o.teacherId}`;
        const lost = o.facts
            .filter((f) => f.status === 'break' || f.status === 'planning')
            .map((f, i) => ({ key: `l${i}`, text: `Their ${word(f.status, this.words)}, `, when: spoken(f.start, f.end), after: ', would be lost' }));
        // A partial fit says each part on one line (SHOW-101): "Free 10:45 AM to 11:00 AM, then in Threes 2".
        const facts = o.partial
            ? [{ key: 'f0', text: this.partialText(o.facts) }]
            : o.facts.map((f, i) => ({ key: `f${i}`, text: `${this.factText(f)}, ${spoken(f.start, f.end)}` }));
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

    /** "Free 10:45 AM to 11:00 AM, then in Threes 2": each part with its times, the last running to the end. */
    partialText(facts) {
        return facts
            .map((f, i) => {
                const what = this.partWords(f);
                const said = i === 0 ? what.charAt(0).toUpperCase() + what.slice(1) : `then ${what}`;
                return i === facts.length - 1 ? said : `${said} ${spoken(f.start, f.end)}`;
            })
            .join(', ');
    }

    /** One part of a partial fit, in lower case: "free", "in Threes 2", "on break", "not scheduled". */
    partWords(fact) {
        const w = (k) => word(k, this.words);
        switch (fact.status) {
            case 'onShift':
                return 'free';
            case 'notScheduled':
                return 'not scheduled';
            case 'inThisRoom':
                return `already in this ${this.placeWord}`;
            case 'inRoom':
                return `in ${this.roomName(fact.roomId)}`;
            case 'covering':
                return `${w('covering')} ${this.roomName(fact.roomId)}`;
            case 'break':
                return `on ${w('break')}`;
            case 'planning':
                return w('planning');
            case 'absent':
                return w('absent');
            default:
                return 'double-booked';
        }
    }

    /** SHOW-85: their email and mobile from their record, each a link when it can be one. */
    contactOf(teacherId, name) {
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

    /** ACT-66: "Asked, waiting" ticked or cleared, for this window only; nothing is sent. */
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

    factText(fact) {
        const w = (k) => word(k, this.words);
        switch (fact.status) {
            case 'onShift':
                return `On shift, not in ${aWord('room', this.words)}`;
            case 'notScheduled':
                return 'Not scheduled';
            case 'inThisRoom':
                return `Already in this ${this.placeWord}`;
            case 'inRoom':
                return `In ${this.roomName(fact.roomId)}`;
            case 'covering':
                return `${Word('covering', this.words)} ${this.roomName(fact.roomId)}`;
            case 'break':
                return `On ${w('break')}`;
            case 'planning':
                return Word('planning', this.words);
            case 'absent':
                return Word('absent', this.words);
            default:
                return 'Double-booked';
        }
    }

    /** What choosing them would do, with its times apart so they never wrap in the middle (U2). */
    effectText(effect) {
        const room = this.roomName(effect.roomId);
        const when = spoken(effect.start, effect.end);
        const text = effect.kind === 'under' ? `${room} would be ${effect.short} ${word('under', this.words)}, ` : `${room} would have no ${word('lead', this.words)}, `;
        return { text, when };
    }

    roomName(roomId) {
        return (this.rooms ?? []).find((r) => r.id === roomId)?.name?.trim() || NO_NAME;
    }

    // The panel opens with focus in it, so Escape and the keyboard work straight away: on Find when
    // there are teachers to choose from, else on Collapse. Opening never scrolls the grid by itself.
    renderedCallback() {
        this.measure();
        // Opened in place, the panel gets its height only once the grid has laid out the details
        // beside the stretch, after this first render: measured again whenever the list's box
        // changes size, so the fade shows from the start (U4).
        const body = this.template.querySelector('.body');
        if (!this.watching && body && typeof ResizeObserver === 'function') {
            this.watching = new ResizeObserver(() => this.measure());
            this.watching.observe(body);
        }
        if (this.focusNext) {
            const target = this.template.querySelector(this.focusNext);
            this.focusNext = null;
            target?.focus();
        }
        if (focused.has(this)) return;
        focused.add(this);
        (this.template.querySelector('[data-find]') ?? this.template.querySelector('[data-close]'))?.focus({ preventScroll: true });
    }

    /** Remove asks first, in the cover's row. */
    handleAskRemove(event) {
        const id = event.currentTarget.dataset.coverId;
        this.confirming = id;
        this.focusNext = `[data-action="remove"][data-cover-id="${id}"]`;
    }

    /** Keep sends nothing and puts focus back on that cover's Remove. */
    handleKeep() {
        const id = this.confirming;
        this.confirming = null;
        this.focusNext = `[data-action="ask-remove"][data-cover-id="${id}"]`;
    }

    handleRemove(event) {
        this.confirming = null;
        this.dispatchEvent(new CustomEvent('remove', { detail: { coverId: event.currentTarget.dataset.coverId } }));
    }

    handleChoose(event) {
        this.dispatchEvent(new CustomEvent('choose', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }

    handleClose() {
        this.dispatchEvent(new CustomEvent('close'));
    }

    /** Escape answers Keep while Remove is being asked about, cancels marking fine, and closes the panel otherwise. */
    handleKeydown(event) {
        if (event.key !== 'Escape') return;
        if (this.confirming) this.handleKeep();
        else if (this.askingFine) this.handleKeepFine();
        else if (this.marking) this.handleCancelFine();
        else this.handleClose();
    }
}
