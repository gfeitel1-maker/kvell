import { LightningElement, api } from 'lwc';
import { checkTimes, openWeekdays } from 'c/coverageRules';
import { spoken, NO_NAME, weekDays } from 'c/kvellGrid';
import { comparePlaces } from 'c/coveragePlaces';
import { word, Word } from 'c/kvellWords';
import { BUILT_CHANNELS, CHANNEL_NAMES } from 'c/kvellMessages';
import { planChange, canMove, currentBlocks, startedBefore, blockWhat, kindLabel, moveForm } from 'c/kvellUsualSchedule';

export { kindLabel };

/** Salesforce's own words for what went wrong, without their closing full stop. */
function whyOf(answer) {
    return (typeof answer.error === 'string' ? answer.error.trim().replace(/[.!]+$/, '') : '') || 'it could not be saved';
}

const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ROLES = ['lead', 'assistant', 'float', 'substitute'];
const KINDS = ['room', 'break', 'planning', 'onShift'];
// Close to what Salesforce's Email field takes: letters, digits and the usual symbols before the @,
// with no leading, trailing or doubled dots; domain labels of letters, digits and inner hyphens; a
// top-level domain of two or more letters.
const LOCAL = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const EMAIL = new RegExp(`^${LOCAL}(?:\\.${LOCAL})*@(?:${LABEL}\\.)+[A-Za-z]{2,}$`);
// What Salesforce holds (Name is Text(80), Email__c an Email field, Mobile__c a Phone field).
export const LIMITS = { name: 80, email: 80, mobile: 40 };
const DRAG_START_PX = 4; // a press that moves less than this is a click, not a drag
let tokens = 0; // each save's own token, so only the answer to it settles that save
let formKeys = 0; // each opened block form's own key, so an answer only reaches the form it was sent from

/**
 * The Teachers screen (D76): every teacher in a list on the left, with their usual rooms, their role
 * and, when the role doesn't say it, whether they are qualified as lead (a separate thing, D74),
 * their contact details in the editor beside it; those with no
 * room on their usual schedule gathered as "Not placed in rooms", like the tray of the unplaced on
 * Melding's staff board. Choosing one shows them beside the list to change (the house pattern, D72),
 * with their usual schedule below: blocks by weekday, added, changed and removed.
 *
 * A usual schedule that already applied before today is never edited: the old block ends the day
 * before today and the change starts today as a new block (spec, "Usual block"), so past days keep
 * what they were. What each save, move, copy or remove sends, its words and its refusals come from
 * the usual-schedule rules (kvellUsualSchedule); this screen shows them and sends. Teachers are never deleted, only made inactive (ACCESS-3). Nothing is suggested
 * (D23): the list is in name order.
 *
 * The usual schedule is an editing list by weekday, not a time-down-the-left week (D69): it is where
 * blocks are added and changed. The week with time down the left is "Open their week".
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error } (the answer
 * to a change sent with a token, once it and its reload are done), `teacherId` (optional: that
 * teacher is chosen when the screen opens, as when a teacher's week sends the admin here).
 * A new teacher is sent with a token and Save waits (aria-disabled) until `saved` answers that
 * token, so a second press never adds them twice; only then is the teacher who arrived chosen.
 * A change to a teacher and a usual-schedule block form's save carry a token too: what was typed
 * stays (the block form open) until the answer says yes, and a refusal is said in the status line.
 *
 * Events: `save` { change } with { type: 'saveRecord', kind: 'teacher' | 'usualBlock', record, token? },
 * { type: 'removeRecord', kind: 'usualBlock', id }, or { type: 'saveRecords', changes } when one
 * action changes several blocks (one save, one reload; the new blocks first, so a refusal part way
 * leaves the old schedule standing); `navigate` { screen: 'teacher', teacherId }.
 */
export default class KvellTeachers extends LightningElement {
    state = { data: undefined, today: undefined, query: '', chosenId: null, draft: null, baseline: null, errors: {}, block: null, blockBase: null, blockErrors: {}, copying: false, leaving: false, removing: null, drop: null, justSaved: null, status: '' };
    view = buildView(this.state);
    pendingNew = null; // { known, name, token }: a new teacher sent and not yet answered: the ids known then and the name sent, so that one is chosen
    pendingEdit = null; // { id, name, sent, said, token }: a change to a teacher sent and not yet answered
    pendingBlock = null; // { key, token, said, done, failed, lands }: a block form's save sent and not yet answered
    pendingMove = null; // { token, done, failed, lands }: a block dragged to another day, sent and not yet answered
    rowDrag = null; // a block row being dragged: { id, pointerId, x, y, dragging }
    focusNext = null; // where focus goes after the next render
    wantedId = null; // a teacher asked for by `teacherId`, chosen once they are in the records
    _saved;

    @api
    get data() {
        return this.state.data;
    }
    set data(value) {
        const changes = { data: value };
        const teachers = value?.teachers ?? [];
        // A teacher or block that is no longer in the records can't be edited any more; say so rather than keep a stale form.
        const chosen = this.state.chosenId;
        const record = chosen && teachers.find((t) => t.id === chosen);
        if (chosen && !record) {
            Object.assign(changes, { chosenId: null, draft: null, baseline: null, block: null, blockBase: null, blockErrors: {}, copying: false, status: `That ${word('teacher', value?.words)} is no longer on the list.` });
        } else {
            if (record) Object.assign(changes, this.refreshed(record, value?.words));
            if (this.state.block?.id && !this.blockWaiting() && !(value?.usualBlocks ?? []).some((x) => x.id === this.state.block.id)) {
                Object.assign(changes, { block: null, blockBase: null, blockErrors: {}, status: 'That block was changed elsewhere, so nothing was saved. Look again and change it if needed.' });
            }
        }
        this.update(changes);
        this.chooseWanted();
    }

    /**
     * The answer to a change sent with a token: { token, ok, error }. A new teacher is settled only
     * by the answer to its own token, never by records that arrive for another change; by then the
     * records hold what was saved, so the teacher who arrived is chosen.
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (value && this.pendingEdit?.token === value.token) {
            this.answerEdit(value);
            return;
        }
        if (value && this.pendingBlock?.token === value.token) {
            this.answerBlock(value);
            return;
        }
        if (value && this.pendingMove?.token === value.token) {
            const { done, failed, lands } = this.pendingMove;
            this.pendingMove = null;
            this.update({ status: value.ok ? done : `${failed}: ${whyOf(value)}.`, ...(value.ok ? { justSaved: lands } : {}) });
            return;
        }
        const pending = this.pendingNew;
        if (!pending || !value || value.token !== pending.token) return;
        this.pendingNew = null;
        if (!value.ok) {
            // Salesforce's own words for what went wrong, without their closing full stop; the draft stays to save again.
            this.update({ status: `${pending.name} wasn't added: ${whyOf(value)}.` });
            return;
        }
        const { draft, baseline } = this.state;
        const typed = !sameDraft(draft, baseline);
        // The teacher who arrived: new since the add was sent, with the name sent.
        const arrived = this.teachers().find((t) => !pending.known.has(t.id) && nameOf(t) === pending.name);
        if (!arrived) {
            // Saved, but not found by the name sent: the form closes rather than invite a second add.
            const note = typed ? ' Changes typed since then weren\'t saved.' : '';
            this.focusNext = '[data-action="add"]';
            this.update({ draft: null, baseline: null, errors: {}, status: `Added ${pending.name}: choose them from the list.${note}` });
            return;
        }
        // Typed changes made since the add was sent stay, now aimed at the teacher who arrived.
        const next = typed ? { ...draft, id: arrived.id } : draftOf(arrived);
        this.update({ chosenId: arrived.id, draft: next, baseline: draftOf(arrived), errors: {}, block: null, blockBase: null, blockErrors: {}, status: `Added ${pending.name}.` });
    }

    /**
     * The answer to a change to a teacher. Refused, the typing stays (the old values still the
     * baseline, so the unchanged reload leaves it alone) and the status says why in words.
     */
    answerEdit(value) {
        const pending = this.pendingEdit;
        this.pendingEdit = null;
        if (this.state.chosenId !== pending.id) return;
        if (!value.ok) {
            this.update({ status: `Your changes to ${pending.name} weren't saved: ${whyOf(value)}.` });
            return;
        }
        // Saved: say so, unless the status has moved on to something else meanwhile.
        if (this.state.status === pending.said) this.update({ status: `Saved ${pending.name}.` });
    }

    /** The answer to a block form's save: yes closes the form; refused keeps it open with the typing and says why. */
    answerBlock(value) {
        const pending = this.pendingBlock;
        this.pendingBlock = null;
        const { block } = this.state;
        if (block?.key !== pending.key) return; // that form was closed or replaced meanwhile
        if (value.ok) {
            // The row it landed on says "Saved" (U7), as well as the status line.
            this.closeBlock(pending.done ?? pending.said, this.landedFocus(pending.lands), { justSaved: pending.lands });
            return;
        }
        if (block.id && !this.blockById(block.id)) {
            this.closeBlock('That block was changed elsewhere, so nothing was saved. Look again and change it if needed.');
            return;
        }
        this.update({ status: `${pending.failed}: ${whyOf(value)}.` });
    }

    /** Save waits for the answer to a teacher's token: it can't be used meanwhile, but keeps focus. */
    get saveWaiting() {
        return String(Boolean(this.pendingNew || this.pendingEdit));
    }

    /** The block form's Save waits for the answer to its token in the same way. */
    get blockSaveWaiting() {
        return String(this.blockWaiting());
    }

    blockWaiting() {
        return Boolean(this.pendingBlock && this.state.block?.key === this.pendingBlock.key);
    }

    /**
     * The chosen teacher as the records now have them. With no typed changes the form follows the
     * records; with typed changes the form is kept, and a change made elsewhere is said in words so
     * saving doesn't quietly undo it.
     */
    refreshed(record, words) {
        const { draft, baseline } = this.state;
        const stored = draftOf(record);
        const edit = this.pendingEdit;
        // The change sent has arrived in the records: it is the new baseline, and typing since stays.
        if (edit?.id === record.id && sameDraft(stored, edit.sent)) return { baseline: stored, draft: sameDraft(draft, edit.sent) ? stored : draft };
        if (sameDraft(stored, baseline)) return {};
        if (sameDraft(draft, baseline)) return { draft: stored, baseline: stored };
        const who = nameOf(record) === NO_NAME ? `This ${word('teacher', words)}` : nameOf(record);
        return { baseline: stored, status: `${who} was changed elsewhere; check before saving.` };
    }

    @api
    get teacherId() {
        return this.wantedId ?? this.state.chosenId;
    }
    set teacherId(value) {
        this.wantedId = value || null;
        this.chooseWanted();
    }

    /** Choose the teacher asked for by `teacherId` as soon as they are in the records. */
    chooseWanted() {
        const teacher = this.wantedId && this.teachers().find((t) => t.id === this.wantedId);
        if (!teacher) return;
        this.wantedId = null;
        this.pendingNew = null;
        this.pendingEdit = null;
        this.update({ chosenId: teacher.id, draft: draftOf(teacher), baseline: draftOf(teacher), errors: {}, block: null, blockBase: null, blockErrors: {}, copying: false, status: '' });
    }

    @api
    get today() {
        return this.state.today;
    }
    set today(value) {
        this.update({ today: value });
    }

    update(changes) {
        // "Open their week" with unsaved changes asks again, and a block's "Remove it?" is asked
        // again; anything done meanwhile resets both.
        this.state = { ...this.state, leaving: false, removing: null, ...changes };
        this.view = buildView(this.state);
    }

    /**
     * Each list shows the value being edited. Marking options "selected" isn't enough once the
     * options change or the admin has picked one before, so the value is set after every render.
     */
    renderedCallback() {
        for (const select of this.template.querySelectorAll('select[data-field]')) {
            if (select.value !== select.dataset.value) select.value = select.dataset.value;
        }
        // Keyboard and screen reader users land where the work moved to: a form that opened, the
        // first field refused, or back on the button that opened a form that closed.
        if (this.focusNext) {
            const target = this.template.querySelector(this.focusNext);
            this.focusNext = null;
            if (target) target.focus();
        }
    }

    get words() {
        return this.state.data?.words;
    }

    // ---------- the list ----------

    search(event) {
        this.update({ query: event.target.value });
    }

    choose(event) {
        const teacher = this.teachers().find((t) => t.id === event.currentTarget.dataset.id);
        const status = this.unsavedNote();
        this.pendingNew = null;
        this.pendingEdit = null;
        // Their editor's heading takes focus, which also brings it into view when it sits below the list.
        this.focusNext = '[data-editor-title]';
        this.update({ chosenId: teacher.id, draft: draftOf(teacher), baseline: draftOf(teacher), errors: {}, block: null, blockBase: null, blockErrors: {}, copying: false, status });
    }

    addTeacher() {
        const status = this.unsavedNote();
        const draft = { id: null, name: '', role: 'assistant', qualifiedLead: false, email: '', mobile: '', preferredChannel: '', active: true };
        this.pendingNew = null;
        this.pendingEdit = null;
        this.update({ chosenId: null, draft, baseline: draft, errors: {}, block: null, blockBase: null, blockErrors: {}, copying: false, status });
        this.focusNext = '[data-field="name"]';
    }

    /** Changes typed in either form and not saved, as "Open their week" asks about them: the frame asks before leaving Teachers (SHOW-35). */
    @api
    hasUnsavedChanges() {
        return Boolean(this.unsavedNote());
    }

    /** Moving away drops typed changes that weren't saved; say so rather than lose them silently. */
    unsavedNote() {
        return [this.detailsNote(), this.blockNote()].filter(Boolean).join(' ');
    }

    detailsNote() {
        const { draft, baseline } = this.state;
        if (!draft || sameDraft(draft, baseline)) return '';
        if (!draft.id) return `The new ${word('teacher', this.words)} wasn't added.`;
        return `Your changes to ${baseline.name.trim() || NO_NAME} weren't saved.`;
    }

    /** The open block form's typed changes, said in words when the form is closed without saving. */
    blockNote() {
        const { block, blockBase } = this.state;
        if (!block || sameBlockForm(block, blockBase)) return '';
        if (!block.id) return "The new block wasn't added.";
        if (block.mode === 'copy') return "The copy wasn't added.";
        const day = DAY_NAMES[weekdayNumber(blockBase.weekday)];
        if (block.mode === 'move') return `The block on ${day} wasn't moved.`;
        return `Your change to the block ${day ? `on ${day}` : "that isn't on a weekday"} wasn't saved.`;
    }

    teachers() {
        return this.state.data?.teachers ?? [];
    }

    // ---------- the teacher's details ----------

    /** A field changed: its error goes, so a corrected field isn't still marked wrong (S5); Save checks again. */
    editField(event) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.update({ draft: { ...this.state.draft, [field]: value }, errors: without(this.state.errors, [field]) });
    }

    saveTeacher() {
        if (this.pendingNew || this.pendingEdit) return; // still being saved: a second press sends nothing
        const draft = this.state.draft;
        const name = draft.name.trim();
        const email = draft.email.trim();
        const mobile = draft.mobile.trim();
        const errors = {};
        if (!name) errors.name = `Give the ${word('teacher', this.words)} a name.`;
        else if (name.length > LIMITS.name) errors.name = `Keep the name to ${LIMITS.name} characters.`;
        // Salesforce needs a role; a blank one would be refused.
        if (!draft.role) errors.role = 'Choose a role.';
        if (email.length > LIMITS.email) errors.email = `Keep the email address to ${LIMITS.email} characters.`;
        else if (email && !EMAIL.test(email)) errors.email = "That email address doesn't look right: it needs an @ and a domain, like name@example.org.";
        if (mobile.length > LIMITS.mobile) errors.mobile = `Keep the mobile number to ${LIMITS.mobile} characters.`;
        if (Object.keys(errors).length) {
            this.focusNext = '[data-panel="details"] [aria-invalid="true"]';
            this.update({ errors, status: '' });
            return;
        }
        const record = { name, qualifiedLead: Boolean(draft.qualifiedLead), email: email || null, mobile: mobile || null, active: Boolean(draft.active) };
        // How they get messages (TEACH-25): written only when one is chosen, or one held is set back to the default.
        if (draft.preferredChannel || this.state.baseline?.preferredChannel) record.preferredChannel = draft.preferredChannel || null;
        // A role Kvell doesn't know (as it came from Salesforce) is never written back: Salesforce only
        // takes its own roles, so the stored one is left as it is.
        if (ROLES.includes(draft.role)) record.role = draft.role;
        const change = { type: 'saveRecord', kind: 'teacher', record, token: `teacher-${++tokens}` };
        const sent = { ...draft, name, email, mobile };
        if (draft.id) {
            record.id = draft.id;
            // The old values stay the baseline until the answer, so a refusal never drops the typing.
            this.pendingEdit = { id: draft.id, name, sent, said: `Saving ${name}.`, token: change.token };
            this.send(change);
            this.update({ errors: {}, draft: sent, status: this.pendingEdit.said });
            return;
        }
        this.pendingNew = { known: new Set(this.teachers().map((t) => t.id)), name, token: change.token };
        this.send(change);
        this.update({ errors: {}, draft: sent, baseline: sent, status: `Adding ${name}.` });
    }

    /** Drop the typed changes: back to the teacher as saved, or no new teacher at all. */
    cancelTeacher() {
        const { draft, baseline } = this.state;
        if (!draft.id) {
            this.pendingNew = null;
            this.focusNext = '[data-action="add"]';
            this.update({ draft: null, baseline: null, errors: {}, status: '' });
            return;
        }
        this.pendingEdit = null;
        // Back on their row in the list (first in the page's order), or on the name when a search hides the row.
        this.focusNext = `.kv-row[data-id="${draft.id}"], [data-field="name"]`;
        this.update({ draft: baseline, errors: {}, status: '' });
    }

    /**
     * Close (or Escape anywhere in the panel) puts the teacher away (D68: one panel pattern): nothing
     * is saved, typed changes that go with it are said in words, and focus goes back to their row
     * (or to the search when it hides the row, or to Add for a new teacher).
     */
    closePanel() {
        const { draft } = this.state;
        // A change already sent is being saved, not dropped: say nothing about it.
        const status = this.pendingEdit ? '' : this.unsavedNote();
        this.pendingNew = null;
        const listed = this.view.groups.some((g) => g.rows.some((r) => r.id === draft.id));
        this.focusNext = !draft.id ? '[data-action="add"]' : listed ? `.kv-row[data-id="${draft.id}"]` : '[data-search]';
        this.update({ chosenId: null, draft: null, baseline: null, errors: {}, block: null, blockBase: null, blockErrors: {}, copying: false, status });
    }

    /** Escape in the panel closes it, unless a question or block form inside took the key first. */
    panelKey(event) {
        if (event.key === 'Escape' && this.state.draft) this.closePanel();
    }

    /** Leaving with typed changes says so first and stays; choosing it again leaves without them. */
    openWeek(event) {
        event.preventDefault(); // a link to another screen, never to a page address
        if (!this.state.leaving && this.unsavedNote()) {
            this.update({ leaving: true, status: "Some changes here aren't saved. Save them first, or choose Open their week again to leave without them." });
            return;
        }
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teacher', teacherId: this.state.chosenId } }));
    }

    // ---------- the usual schedule ----------

    startBlock(event) {
        const day = Number(event.currentTarget.dataset.day);
        const status = this.blockNote();
        const block = { key: ++formKeys, id: null, day, weekday: String(day), kind: 'room', roomId: '', start: '', end: '' };
        this.focusNext = '[data-form] [data-field="kind"]';
        this.update({ block, blockBase: block, blockErrors: {}, copying: false, justSaved: null, status });
    }

    /**
     * Change opens the block in place, under its row (U7, D79): its fields, Move…, Copy… and, set
     * apart at the end, Remove. Pressed again while open, it closes, as Cancel does.
     */
    changeBlock(event) {
        const b = this.blockById(event.currentTarget.dataset.id);
        if (this.state.block?.id === b.id) {
            this.cancelBlock();
            return;
        }
        const status = this.blockNote();
        const block = { key: ++formKeys, id: b.id, day: weekdayNumber(b.weekday), weekday: String(b.weekday), kind: b.kind ?? '', roomId: b.roomId ?? '', start: b.start ?? '', end: b.end ?? '' };
        this.focusNext = '[data-form] [data-field="kind"]';
        this.update({ block, blockBase: block, blockErrors: {}, copying: false, justSaved: null, status });
    }

    /**
     * Move… or Copy… (TEACH-44), from the block opened in place: the same small form as on a
     * teacher's week, with the day and times only, in the same place.
     */
    startMove(event) {
        const { id, action } = event.currentTarget.dataset;
        const b = this.blockById(id);
        const open = this.state.block;
        // From this block's own Change form: typed changes there go with it, said in words; untouched,
        // what the status already says stays (such as another form's changes dropped on opening it).
        let status = this.blockNote();
        if (open?.id === b.id) status = sameBlockForm(open, this.state.blockBase) ? this.state.status : `Your change to the block on ${DAY_NAMES[weekdayNumber(b.weekday)]} wasn't saved.`;
        const block = { key: ++formKeys, id: b.id, day: weekdayNumber(b.weekday), weekday: String(b.weekday), kind: b.kind, roomId: b.roomId ?? '', start: b.start, end: b.end, mode: action === 'copy-block' ? 'copy' : 'move' };
        this.focusNext = '[data-form] [data-field="weekday"]';
        this.update({ block, blockBase: block, blockErrors: {}, copying: false, justSaved: null, status });
    }

    /**
     * A block's field changed: its error goes (S5). Start and end share one error; a new kind also
     * clears the room's, which only a room block needs.
     */
    editBlock(event) {
        const { field } = event.target.dataset;
        const gone = field === 'start' || field === 'end' ? ['times'] : field === 'kind' ? ['kind', 'roomId'] : [field];
        this.update({ block: { ...this.state.block, [field]: event.target.value }, blockErrors: without(this.state.blockErrors, gone) });
    }

    /** Cancel drops the form, back on the button that opened it. */
    cancelBlock() {
        this.closeBlock('', this.blockOpener());
    }

    /** Escape closes the form like Cancel, and says in words when typed changes went with it. */
    blockFormKey(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation(); // the form closes, not the whole panel
        this.closeBlock(this.blockNote(), this.blockOpener());
    }

    /** Where focus goes back to when the block's form closes: the block's Change, or its day's add button. */
    blockOpener() {
        const { block } = this.state;
        if (!block.id) return `.day[data-day="${block.day}"] [data-action="add-block"]`;
        return `[data-block="${block.id}"] [data-action="change"]`;
    }

    /** After a save, focus lands on the Change of the row marked Saved, or on its day's add button. */
    landedFocus(lands) {
        return lands ? `[data-day="${lands.weekday}"] .block_saved [data-action="change"], .day[data-day="${lands.weekday}"] [data-action="add-block"]` : undefined;
    }

    /** Close the block form, by default back on its day's add button (a block on no real day has none). */
    closeBlock(status, focus = `.day[data-day="${this.state.block.day}"] [data-action="add-block"]`, more = {}) {
        this.focusNext = focus;
        this.update({ block: null, blockBase: null, blockErrors: {}, status, ...more });
    }

    saveBlock() {
        if (this.blockWaiting()) return; // still being saved: a second press sends nothing
        const b = this.state.block;
        if (b.mode) {
            this.saveMove(b);
            return;
        }
        const plan = planChange(this.state.data, this.state.today, { action: 'save', teacherId: this.state.chosenId, block: b });
        if (!plan.ok) {
            this.focusNext = '[data-form] [aria-invalid="true"], [data-form] [data-invalid="true"]';
            this.update({ blockErrors: plan.errors });
            return;
        }
        if (!plan.change) {
            this.closeBlock(plan.said);
            return;
        }
        this.sendBlock(b.key, plan);
    }

    /** A block form's change sent with its own token; the form stays open with what was typed until the answer says yes (answerBlock). */
    sendBlock(key, plan) {
        const token = `block-${++tokens}`;
        this.pendingBlock = { key, token, said: plan.said, done: plan.done, failed: plan.failed, lands: plan.lands };
        this.send({ ...plan.change, token });
        this.update({ blockErrors: {}, status: plan.said });
    }

    /** Move… or Copy…'s form saved: refused in words by the field (TEACH-41), or sent as one change (TEACH-42). */
    saveMove(form) {
        const to = { weekday: form.weekday, start: form.start, end: form.end };
        const plan = planChange(this.state.data, this.state.today, { action: form.mode, blockId: form.id, to });
        if (!plan.ok) {
            this.focusNext = '[data-form] [aria-invalid="true"], [data-form] [data-invalid="true"]';
            this.update({ blockErrors: plan.errors });
            return;
        }
        if (!plan.change) {
            this.closeBlock(plan.said, this.blockOpener());
            return;
        }
        this.sendBlock(form.key, plan);
    }

    // ---------- dragging a block to another day (TEACH-44) ----------

    /** A block row pressed with a mouse or pen (not on one of its buttons) may be dragged; touch keeps Move… and Copy…. */
    pressBlock(event) {
        if (event.button !== 0 || event.pointerType === 'touch' || event.target.closest('button')) return;
        const id = event.currentTarget.dataset.block;
        if (!canMove(this.blockById(id), this.state.today)) return;
        this.rowDrag = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
        event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    /** Past a few pixels it is a drag: the day under the pointer is the drop target, shown with what dropping there would do. */
    dragBlock(event) {
        const drag = this.rowDrag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (!drag.dragging && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_START_PX) return;
        drag.dragging = true;
        const b = this.blockById(drag.id);
        const copy = event.ctrlKey || event.metaKey;
        const over = [...this.template.querySelectorAll('.day[data-day]')].find((section) => {
            const box = section.getBoundingClientRect();
            return section.dataset.day && event.clientY >= box.top && event.clientY < box.bottom;
        });
        const day = over ? Number(over.dataset.day) : null;
        // Over its own day a move goes nowhere; a copy there is checked like any other.
        if (!day || (day === weekdayNumber(b.weekday) && !copy)) {
            if (this.state.drop) this.update({ drop: null });
            return;
        }
        const drop = { id: b.id, day, copy, refused: this.dropPlan(b, day, copy).why ?? '' };
        const was = this.state.drop;
        if (!was || was.day !== drop.day || was.copy !== drop.copy || was.refused !== drop.refused) this.update({ drop });
    }

    /** Dropped: saved as one change (TEACH-42), or refused in words with nothing sent (TEACH-41). */
    dropBlock(event) {
        const drag = this.rowDrag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        this.rowDrag = null;
        const { drop, block } = this.state;
        if (!drop) return;
        const b = this.blockById(drop.id);
        if (!b) {
            // The block was removed while it was dragged (the records reloaded meanwhile).
            this.update({ drop: null, status: `That block is no longer in the usual schedule. Nothing was ${drop.copy ? 'copied' : 'moved'}.` });
            return;
        }
        const plan = this.dropPlan(b, drop.day, drop.copy);
        if (!plan.ok) {
            this.update({ drop: null, status: `${plan.why} Nothing was ${drop.copy ? 'copied' : 'moved'}.` });
            return;
        }
        if (!plan.change) {
            this.update({ drop: null, status: plan.said });
            return;
        }
        const token = `block-${++tokens}`;
        this.pendingMove = { token, done: plan.done, failed: plan.failed, lands: plan.lands };
        this.send({ ...plan.change, token });
        // An open block form goes with the drop, its typed changes said in words (none for this block's own form).
        const note = block?.id === b.id ? '' : this.blockNote();
        this.update({ drop: null, block: null, blockBase: null, blockErrors: {}, status: [plan.said, note].filter(Boolean).join(' ') });
    }

    /** Block `b` dropped on another day, keeping its times: by the usual-schedule rules (TEACH-41, TEACH-42). */
    dropPlan(b, day, copy) {
        return planChange(this.state.data, this.state.today, { action: copy ? 'copy' : 'move', blockId: b.id, to: { weekday: day, start: b.start, end: b.end } });
    }

    /** Pointer lost, or Escape while dragging: nothing is moved. */
    cancelDrag() {
        if (!this.rowDrag) return;
        this.rowDrag = null;
        if (this.state.drop) this.update({ drop: null });
    }

    dragKey(event) {
        if (event.key === 'Escape' && this.rowDrag) {
            event.stopPropagation(); // the drag stops, not the whole panel
            this.cancelDrag();
        }
    }

    /** Remove asks first ("Remove it?"), in the block's row, like every Remove in Kvell. */
    askRemove(event) {
        this.focusNext = '[data-action="remove-yes"]';
        this.update({ removing: event.currentTarget.dataset.id, justSaved: null });
    }

    keepBlock(event) {
        this.keep(event.currentTarget.dataset.id);
    }

    /** Escape on "Remove it?" keeps the block, as Keep does. */
    removeKey(event) {
        const { id } = event.currentTarget.dataset;
        if (event.key === 'Escape' && this.state.removing === id) {
            event.stopPropagation(); // the question closes, not the whole panel
            this.keep(id);
        }
    }

    keep(id) {
        this.focusNext = `[data-form] [data-action="remove"][data-id="${id}"]`;
        this.update({ removing: null });
    }

    removeBlock(event) {
        const b = this.blockById(event.currentTarget.dataset.id);
        const note = b.id === this.state.block?.id ? '' : this.blockNote();
        const plan = planChange(this.state.data, this.state.today, { action: 'remove', blockId: b.id });
        this.send(plan.change);
        // The Remove button goes with the block: land on its day's add button instead.
        this.focusNext = `.day[data-day="${weekdayNumber(b.weekday)}"] [data-action="add-block"]`;
        this.update({ block: null, blockBase: null, blockErrors: {}, status: [plan.said, note].filter(Boolean).join(' ') });
    }

    askCopy() {
        const refused = this.view.schedule.copy.refused;
        const note = this.blockNote();
        if (refused) {
            this.update({ copying: false, block: null, blockBase: null, blockErrors: {}, status: [note, refused].filter(Boolean).join(' ') });
            return;
        }
        this.focusNext = '[data-action="copy-yes"]';
        this.update({ copying: true, block: null, blockBase: null, blockErrors: {}, status: note });
    }

    cancelCopy() {
        this.focusNext = '[data-action="copy"]';
        this.update({ copying: false });
    }

    /** Escape on the copy question cancels it, as Cancel does. */
    copyKey(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation(); // the question closes, not the whole panel
        this.cancelCopy();
    }

    /** The first open weekday's blocks replace every other open weekday's, from today on. */
    copyFirstDay() {
        // The records may have changed since the question was asked: checked again, nothing is sent
        // rather than empty the other days and then have Salesforce refuse the copies.
        const plan = planChange(this.state.data, this.state.today, { action: 'copyFirstDay', teacherId: this.state.chosenId });
        this.focusNext = '[data-action="copy"]';
        if (!plan.ok) {
            this.update({ copying: false, status: plan.why });
            return;
        }
        this.send(plan.change);
        this.update({ copying: false, status: plan.said });
    }

    blockById(id) {
        return this.state.data.usualBlocks.find((b) => b.id === id);
    }

    send(change) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }
}

// ---------- what the template shows ----------

function draftOf(t) {
    return { id: t.id, name: t.name ?? '', role: t.role ?? '', qualifiedLead: Boolean(t.qualifiedLead), email: t.email ?? '', mobile: t.mobile ?? '', preferredChannel: t.preferredChannel ?? '', active: t.active !== false };
}

function sameBlockForm(a, b) {
    return ['weekday', 'kind', 'roomId', 'start', 'end'].every((k) => a[k] === b[k]);
}

function sameDraft(a, b) {
    return ['name', 'role', 'email', 'mobile'].every((k) => String(a[k]).trim() === String(b[k]).trim()) && (a.preferredChannel ?? '') === (b.preferredChannel ?? '')
        && Boolean(a.qualifiedLead) === Boolean(b.qualifiedLead) && Boolean(a.active) === Boolean(b.active);
}

function weekdayNumber(value) {
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

function isWeekday(n) {
    return Number.isInteger(n) && n >= 1 && n <= 7;
}

function sameBlock(original, fields) {
    return original.kind === fields.kind && (original.roomId ?? null) === fields.roomId && weekdayNumber(original.weekday) === fields.weekday
        && original.start === fields.start && original.end === fields.end;
}

export function roleLabel(role, words) {
    if (ROLES.includes(role)) return Word(role, words);
    return role ? String(role) : 'No role';
}

function nameOf(record) {
    return record?.name?.trim() || NO_NAME;
}

function shortDate(date) {
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
    } catch {
        return String(date);
    }
}

function timesOf(start, end) {
    return checkTimes(start, end) === 'notATime' ? `${start || '?'} to ${end || '?'}` : spoken(start, end);
}

/** Errors without those for some fields; the same object when none of them had one. */
function without(errors, keys) {
    return keys.some((key) => key in errors) ? Object.fromEntries(Object.entries(errors).filter(([key]) => !keys.includes(key))) : errors;
}

export function buildView(state) {
    const { data, today, query, chosenId, draft } = state;
    const words = data?.words;
    const teachers = data?.teachers ?? [];
    const rooms = data?.rooms ?? [];
    const roomsById = new Map(rooms.map((r) => [r.id, r]));
    // R35: rooms in the center's order; a room that isn't on the list sorts with no order.
    const roomOrder = (a, b) => comparePlaces(roomsById.get(a), roomsById.get(b));
    // Only a block in an active room on the list, on a day the center is open, places a teacher: the
    // coverage rules never apply any other, so they are in no room at all. An inactive room is still
    // named, marked inactive.
    const open = openWeekdays(data?.center);
    const counts = (b) => b.kind === 'room' && roomsById.has(b.roomId) && open.includes(weekdayNumber(b.weekday));
    const roomsOf = (teacherId) => [...new Set(currentBlocks(data, teacherId, today).filter(counts).map((b) => b.roomId))].sort(roomOrder);
    const isActiveRoom = (id) => roomsById.get(id).active !== false;

    const wanted = query.trim().toLowerCase();
    const rows = teachers
        .filter((t) => !wanted || nameOf(t).toLowerCase().includes(wanted))
        .sort((a, b) => byName(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : 1))
        .map((t) => {
            const roomIds = roomsOf(t.id);
            const placed = roomIds.some(isActiveRoom);
            // Two lines: the name, then their rooms and role. Qualified as lead (separate, D74) is said
            // only when the role doesn't already say it; contact details are in the editor.
            const roomNames = [...roomIds.filter(isActiveRoom), ...roomIds.filter((id) => !isActiveRoom(id))]
                .map((id) => (isActiveRoom(id) ? nameOf(roomsById.get(id)) : `${nameOf(roomsById.get(id))} (inactive)`));
            const where = roomNames.length ? roomNames.join(', ') : `No ${word('room', words)}`;
            const qualified = t.qualifiedLead && t.role !== 'lead' ? `, qualified as ${word('lead', words)}` : '';
            const chosen = t.id === chosenId;
            return {
                id: t.id,
                name: nameOf(t),
                facts: `${where} · ${roleLabel(t.role, words)}${qualified}`,
                active: t.active !== false,
                placed,
                substitute: t.role === 'substitute',
                pressed: String(chosen),
                className: `kv-row kv-focus teacher${chosen ? ' kv-selected' : ''}`
            };
        });
    // Headed "Placed in rooms · 90", as every list card is (U12), read as "Placed in rooms, 90 teachers".
    const group = (key, title, list, hint) => ({ key, title, hint, rows: list, count: String(list.length), spoken: `${title}, ${list.length} ${word(list.length === 1 ? 'teacher' : 'teachers', words)}` });
    const groups = [
        // One pair, both in the center's plural for rooms, so neither guesses "a" or "an" (TEACH-24).
        group('placed', `Placed in ${word('rooms', words)}`, rows.filter((r) => r.active && !r.substitute && r.placed)),
        group('unplaced', `Not placed in ${word('rooms', words)}`, rows.filter((r) => r.active && !r.substitute && !r.placed), `No active ${word('room', words)} on their ${word('usualSchedule', words)}.`),
        // Substitutes are called in to cover, so they need no usual week and are never "not placed" (TEACH-50).
        group('substitutes', Word('substitutes', words), rows.filter((r) => r.active && r.substitute), `Called in to cover, so no ${word('usualSchedule', words)} is needed.`),
        group('inactive', 'Inactive', rows.filter((r) => !r.active), 'Kept with their past days; nobody is deleted.')
    ].filter((g) => g.rows.length);

    return {
        hasData: Boolean(data && today),
        query,
        usualSchedule: word('usualSchedule', words),
        searchLabel: 'Find by name',
        // Every list card says what it holds and how many: "Teachers · 95" (U21).
        listTitle: Word('teachers', words),
        listCount: String(teachers.length),
        listName: `${Word('teachers', words)}, ${teachers.length}`, // read as "Teachers, 95", never "dot"
        addLabel: `Add ${word('teacher', words)}`,
        listLabel: Word('teachers', words),
        groups,
        hasGroups: groups.length > 0,
        emptyText: teachers.length ? `No ${word('teacher', words)} has a name with "${query.trim()}".` : `No ${word('teachers', words)} yet. Add the first one.`,
        editor: editorView(state, words, data?.center),
        schedule: draft?.id ? scheduleView(state, words, rooms, roomsById) : null,
        status: state.status,
        // The shared side panel: beside the list when wide, a drawer over it below 1180px while one is chosen.
        panelClass: `side kv-panel${draft ? ' kv-panel-open' : ''}`,
        panelLabel: draft ? editorView(state, words, data?.center).title : 'Details'
    };
}

function editorView(state, words, center) {
    const { draft, errors } = state;
    if (!draft) return null;
    const roles = ROLES.map((r) => ({ key: r, value: r, label: roleLabel(r, words), selected: draft.role === r }));
    // A role Kvell doesn't know (as it came from Salesforce) stays shown as it is, not swapped for another.
    if (!ROLES.includes(draft.role)) roles.unshift({ key: 'other', value: draft.role, label: roleLabel(draft.role, words), selected: true });
    const title = draft.id ? draft.name.trim() || NO_NAME : `New ${word('teacher', words)}`;
    return {
        // The panel names the chosen teacher, with the kind under it (D68: one panel header).
        title,
        kind: draft.id ? Word('teacher', words) : '',
        closeLabel: `Close ${title}`,
        hasChanges: !sameDraft(draft, state.baseline),
        draft,
        roles,
        qualifiedLabel: `Qualified as ${word('lead', words)}`,
        qualifiedHint: `Separate from their role: whatever their role, they may be qualified as ${word('lead', words)}.`,
        activeHint: `An inactive ${word('teacher', words)} is kept with their past days; nobody is deleted.`,
        limits: LIMITS,
        nameError: errors.name ?? '',
        roleError: errors.role ?? '',
        emailError: errors.email ?? '',
        mobileError: errors.mobile ?? '',
        nameInvalid: errors.name ? 'true' : 'false',
        roleInvalid: errors.role ? 'true' : 'false',
        emailInvalid: errors.email ? 'true' : 'false',
        mobileInvalid: errors.mobile ? 'true' : 'false',
        weekLabel: 'Open their week',
        // Named by what it saves, since each schedule block below saves on its own (U16).
        saveLabel: draft.id ? `Save the ${word('teacher', words)}'s details` : `Save the new ${word('teacher', words)}`,
        ...channelView(draft, center, words)
    };
}

/**
 * TEACH-25: how this teacher gets messages (R19): the center's default, or one of the channels the
 * center has set up that Kvell can send by. One saved that isn't set up any more is shown as it is,
 * marked, so it is never quietly swapped (Kvell then uses the default, MSG-4).
 */
function channelView(draft, center, words) {
    const set = (center?.channels ?? []).filter((c) => BUILT_CHANNELS.includes(c));
    const fallback = set.includes(center?.defaultChannel) ? center.defaultChannel : 'copy';
    const chosen = draft.preferredChannel ?? '';
    const channels = [
        { key: 'default', value: '', label: `The center's default (${CHANNEL_NAMES[fallback]})`, selected: !chosen },
        ...set.map((c) => ({ key: c, value: c, label: CHANNEL_NAMES[c] ?? c, selected: chosen === c }))
    ];
    if (chosen && !set.includes(chosen)) channels.push({ key: 'other', value: chosen, label: `${CHANNEL_NAMES[chosen] ?? chosen} (not set up)`, selected: true });
    const name = draft.name.trim() || `this ${word('teacher', words)}`;
    return {
        channels,
        channelLabel: `How they get ${word('messages', words)}`,
        channelHint: `How ${name} gets ${word('messages', words)} about changes. Email needs an email address; without one, Kvell offers the text to copy.`
    };
}

function scheduleView(state, words, rooms, roomsById) {
    const { data, today, chosenId, block, blockErrors: errors, copying, drop, justSaved } = state;
    // The days shown are a week's (every day when the center opens on none); a day it doesn't open says so (R34).
    const open = openWeekdays(data?.center);
    const shown = weekDays(data?.center);
    const mine = currentBlocks(data, chosenId, today);
    const days = [...new Set([...shown, ...mine.map((b) => weekdayNumber(b.weekday)).filter(isWeekday)])].sort((a, b) => a - b);
    const rowOf = (b, dayName) => {
        const what = b.kind === 'room' ? (b.roomId ? nameOf(roomsById.get(b.roomId)) : `No ${word('room', words)} chosen`) : kindLabel(b.kind, words);
        const notes = [];
        if (b.kind === 'room' && b.roomId && roomsById.get(b.roomId)?.active === false) notes.push(`${Word('room', words)} inactive`);
        if (b.effectiveFrom && b.effectiveFrom > today) notes.push(`From ${shortDate(b.effectiveFrom)}`);
        if (b.effectiveUntil) notes.push(`Until ${shortDate(b.effectiveUntil)}`);
        const when = timesOf(b.start, b.end);
        const editing = block?.id === b.id;
        // Just saved: the row it landed on says so (U7), until the next thing is opened.
        const saved = Boolean(justSaved && !editing && sameBlock(b, justSaved));
        return {
            id: b.id,
            key: b.id,
            when,
            what,
            note: notes.join(' · '),
            editing,
            expanded: String(editing),
            saved,
            asking: state.removing === b.id,
            // Move… and Copy… (TEACH-44) for a block that can go somewhere else; the row can be dragged too.
            movable: canMove(b, today),
            className: `block${canMove(b, today) ? ' block_movable' : ''}${editing ? ' kv-selected' : ''}${saved ? ' block_saved' : ''}${drop?.id === b.id ? ' block_dragging' : ''}`,
            // The day leads each name, so the same block on five days is never five identical buttons.
            changeLabel: `Change ${dayName}: ${what}, ${when}`,
            moveLabel: `Move ${dayName}: ${what}, ${when}`,
            copyLabel: `Copy ${dayName}: ${what}, ${when}`,
            removeLabel: `Remove ${dayName}: ${what}, ${when}${startedBefore(b, today) ? ', from today on' : ''}`
        };
    };
    const order = (a, b) => String(a.start).localeCompare(String(b.start)) || String(a.end).localeCompare(String(b.end)) || String(a.id).localeCompare(String(b.id));
    const sections = days.map((day) => {
        const blocks = mine.filter((b) => weekdayNumber(b.weekday) === day).sort(order).map((b) => rowOf(b, DAY_NAMES[day]));
        const items = withForm(blocks, Boolean(block && !block.id && block.day === day));
        // The day a dragged block would land on: shaded with a full outline when it can go there
        // (D73), and saying in words what dropping would do, or why it can't (TEACH-44).
        const target = drop?.day === day ? drop : null;
        const dragged = target && data.usualBlocks.find((b) => b.id === target.id);
        let dropNote = '';
        if (target) {
            dropNote = target.refused
                ? `Can't ${target.copy ? 'copy' : 'move'} it here: ${target.refused}`
                : `Drop to ${target.copy ? 'copy' : 'move'} ${blockWhat(dragged, data)}, ${spoken(dragged.start, dragged.end)}, to ${DAY_NAMES[day]}.${target.copy ? '' : ' Hold Ctrl (Cmd on a Mac) to copy it instead.'}`;
        }
        return {
            key: `day-${day}`,
            day: String(day),
            className: `day${target ? ` day_drop${target.refused ? '' : ' kv-selected'}` : ''}`,
            dropNote,
            // Why it can't is said as a warning (the drawn ⚠ and blue words), never by colour alone.
            dropNoteClass: `kv-label drop-note${target?.refused ? ' kv-warning' : ''}`,
            name: DAY_NAMES[day],
            note: open.includes(day) ? '' : 'The center is closed on this day.',
            blocks,
            items,
            hasItems: items.length > 0,
            empty: `Nothing on ${DAY_NAMES[day]}.`,
            addLabel: `Add to ${DAY_NAMES[day]}`,
            canAdd: !(block && !block.id && block.day === day)
        };
    });
    const odd = mine.filter((b) => !isWeekday(weekdayNumber(b.weekday))).sort(order).map((b) => rowOf(b, 'Not on a weekday'));
    if (odd.length) {
        const items = withForm(odd, false);
        sections.push({ key: 'day-odd', day: '', className: 'day', dropNote: '', name: 'Not on a weekday', note: 'These blocks name a day that isn\'t Monday to Sunday, so they never apply. Change or remove them.', blocks: odd, items, hasItems: true, empty: '', canAdd: false });
    }
    // Copy the first day to the others: offered with why it can't be done yet, if it can't.
    const { source, targets, ok, why } = planChange(data, today, { action: 'copyFirstDay', teacherId: chosenId });
    const refused = ok ? '' : why;
    return {
        title: Word('usualSchedule', words),
        sections,
        form: block ? blockForm(block, errors, words, rooms, roomsById, data, open) : null,
        copy: {
            source,
            targets,
            shown: targets.length > 0,
            label: `Copy ${DAY_NAMES[source]} to the other weekdays`,
            refused,
            asking: copying,
            question: `This replaces ${targets.map((d) => DAY_NAMES[d]).join(', ')} with ${DAY_NAMES[source]}'s blocks, from today on. Past days stay as they were.`
        }
    };
}

/**
 * A day's list with the open block form in it (U7, D79): under the row of the block being changed,
 * or at the end for a new block. The form's item carries that block's Move…, Copy… and Remove.
 */
function withForm(rows, addingHere) {
    const items = rows.flatMap((row) => (row.editing ? [row, { ...row, key: `form-${row.id}`, isForm: true, existing: true }] : [row]));
    if (addingHere) items.push({ key: 'form-new', isForm: true, existing: false });
    return items;
}

function blockForm(block, errors, words, rooms, roomsById, data, open) {
    const mode = block.mode ? moveForm(block, data, open) : null;
    const choices = rooms
        .filter((r) => r.active !== false || r.id === block.roomId)
        .sort(comparePlaces)
        .map((r) => ({ key: `room-${r.id}`, value: r.id, label: r.active === false ? `${nameOf(r)} (inactive)` : nameOf(r), selected: r.id === block.roomId }));
    if (block.roomId && !roomsById.has(block.roomId)) choices.unshift({ key: 'other', value: block.roomId, label: `${Word('room', words)} not on the list`, selected: true });
    const knownDay = isWeekday(weekdayNumber(block.weekday));
    const weekdays = DAY_NAMES.slice(1).map((name, i) => ({ key: String(i + 1), value: String(i + 1), label: name, selected: String(i + 1) === String(block.weekday) }));
    if (!knownDay) weekdays.unshift({ key: 'other', value: String(block.weekday), label: 'Choose a day', selected: true });
    const kinds = KINDS.map((k) => ({ key: k, value: k, label: kindLabel(k, words), selected: block.kind === k }));
    // A kind Kvell doesn't know stays shown as it is until the admin chooses another.
    if (!KINDS.includes(block.kind)) kinds.unshift({ key: 'other', value: String(block.kind), label: kindLabel(block.kind, words), selected: true });
    return {
        title: mode?.title ?? (block.id ? 'Change block' : `Add to ${DAY_NAMES[block.day]}`),
        // Move…, Copy… and Remove sit under the Change form only, never under Move or Copy's own (U7).
        showMore: Boolean(block.id && !mode),
        block,
        // A new block's day is the one whose "Add to" opened it; only a block being changed can move.
        showDay: Boolean(block.id),
        // Move… and Copy… ask only for the day and times (TEACH-43, TEACH-44).
        showKind: !mode,
        saveLabel: mode?.saveLabel ?? 'Save the block',
        kinds,
        isRoom: !mode && block.kind === 'room',
        roomLabel: Word('room', words),
        roomPrompt: `Choose the ${word('room', words)}`,
        rooms: choices,
        weekdays: mode?.weekdays ?? weekdays,
        weekdayErrorId: 'block-weekday-error',
        weekdayError: errors.weekday ?? '',
        weekdayInvalid: errors.weekday ? 'true' : 'false',
        kindErrorId: 'block-kind-error',
        roomErrorId: 'block-room-error',
        timesErrorId: 'block-times-error',
        kindError: errors.kind ?? '',
        kindInvalid: errors.kind ? 'true' : 'false',
        roomError: errors.roomId ?? '',
        timesError: errors.times ?? '',
        roomInvalid: errors.roomId ? 'true' : 'false',
        timesInvalid: errors.times ? 'true' : 'false',
        startInvalid: Boolean(errors.times)
    };
}
