import { LightningElement, api } from 'lwc';
import { word, Word, aWord } from 'c/kvellWords';
import { checkTimes } from 'c/coverageRules';
import { spoken, NO_NAME, fineWords } from 'c/kvellGrid';

const focused = new WeakSet(); // panels that have taken focus once (not a field, so no re-render)

/**
 * Assign cover (R14): every active teacher, alphabetically, with plain facts about where they are
 * for the chosen time and what choosing them would do to other rooms (D36). Kvell never ranks,
 * recommends or pre-selects anyone (D23), and never shows an absence reason (D25).
 *
 * Above them, who is already covering the room in that stretch, each with Remove, which asks first
 * in its row ("Remove this cover?" Remove / Keep); Keep sends nothing (ACT-18). A stretch chosen
 * only for its covers (request.assign false) shows just who is covering, with no teachers to choose.
 *
 * As in the approved Option B (D80, U2): headed by the room, with what this is and when in a muted
 * line and a small Collapse; a line saying where the stretch stands and what one more teacher does
 * ("1 of 2 now. One more teacher makes it 2 of 2."); a Find field that narrows the teachers by name
 * as the admin types (the list stays alphabetical, D23), taking focus when Assign cover opens and
 * saying how many are shown; what choosing a teacher would do as a problem tag with the drawn icon;
 * and a fade at the bottom while more of the list lies below.
 *
 * When the room is under there, "It's fine: fewer children" (D92) asks, in place, for which times on
 * this day (the stretch to begin with, any times on the same day) and an optional note, then sends
 * `markfine`; a stretch already marked fine shows who marked it, until when and the note, with
 * Remove the mark, which asks first and sends `removefine` (ACT-60, ACT-61). Both bubble, so the
 * grid around the panel saves them through Kvell's door with the day's date.
 *
 * Inputs: `request` { roomId, start, end, assign?, fine? } (fine: the override marking the stretch,
 * as the plan lists it), `options` from coverageRules.coverOptions,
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
        return this.more ? 'panel kv-card kv-surface panel_more' : 'panel kv-card kv-surface';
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

    /** Offered only in Assign cover, on a stretch that is under and not marked already. */
    get canMarkFine() {
        const { have, need } = this.staffing ?? {};
        return this.isAssign && !this.fine && Number.isInteger(have) && Number.isInteger(need) && have < need;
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

    get chooseHeading() {
        return `Assign ${aWord('teacher', this.words)}`;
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

    /** It opened in place, widening the room's column, so closing it collapses the column. */
    get closeLabel() {
        return 'Collapse';
    }

    get rows() {
        const typed = this.search.trim().toLowerCase();
        return (this.options ?? []).filter((o) => !typed || (o.name?.trim() || NO_NAME).toLowerCase().includes(typed)).map((o) => {
            const name = o.name?.trim() || NO_NAME;
            const effects = o.effects.map((e, i) => ({ key: `e${i}`, ...this.effectText(e) }));
            // A cover during the teacher's absence fills nothing (R3), so choosing them is flagged.
            if (o.facts.some((f) => f.status === 'absent')) effects.push({ key: 'absent', text: `Choosing them fills nothing while they are ${word('absent', this.words)}`, when: '' });
            // The Assign button is described by the teacher's facts and effects, so a screen reader
            // hears where they are and what choosing them would do with the button (ACT-19).
            const factsId = `facts-${o.teacherId}`;
            const effectsId = `effects-${o.teacherId}`;
            return {
                teacherId: o.teacherId,
                factsId,
                effectsId,
                describedBy: effects.length > 0 ? `${factsId} ${effectsId}` : factsId,
                name,
                // "Assign", as the panel is named: one word for the action on every screen (U15).
                chooseLabel: `Assign ${name}`,
                facts: o.facts.map((f, i) => ({ key: `f${i}`, text: `${this.factText(f)}, ${spoken(f.start, f.end)}` })),
                effects,
                hasEffects: effects.length > 0
            };
        });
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
                return `Already in this ${w('room')}`;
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
