import { LightningElement, api } from 'lwc';
import { checkTimes, toMinutes, weekdayOf } from 'c/coverageRules';
import { DEFAULT_WORDS, word, Word } from 'c/kvellWords';
import { NO_NAME, clock } from 'c/kvellGrid';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WORD_MAX = 40; // a word longer than this breaks headings and buttons
const REASON_MAX = 80; // an absence's Reason__c holds 80 characters
const LABEL_MAX = 80; // a special day's Name holds 80 characters
const byName = new Intl.Collator('en', { numeric: true }).compare;

// What some of Kvell's words mean, so the admin knows what they are renaming.
const WORD_HINTS = {
    rooms: 'more than one',
    teachers: 'more than one',
    float: 'a teacher who moves between rooms',
    usualSchedule: "a teacher's regular week",
    absent: 'as in "2 teachers absent"',
    covering: 'as in "Ana covering Pre-K"',
    under: 'as in "1 under"',
    closedDay: 'a day the center is closed',
    problem: 'something to look at'
};

/** Is this a time zone the browser (and so Kvell's "today") recognises? */
function knownTimeZone(timeZone) {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone });
        return true;
    } catch {
        return false;
    }
}

function isDate(value) {
    try {
        weekdayOf(value);
        return true;
    } catch {
        return false;
    }
}

/** Minutes after midnight, or null for a blank or broken time. */
function minutesOf(time) {
    try {
        return toMinutes(time);
    } catch {
        return null;
    }
}

function longDate(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** One time field: blank (a browser blanks a half-typed time) or off the 5-minute marks, in words; null when fine. */
function timeProblem(time) {
    const refused = checkTimes(time, '24:00');
    if (refused === 'notOnFiveMinutes') return 'Use a time on a 5-minute mark, such as 7:30 or 7:35.';
    return refused ? 'Enter a time.' : null;
}

/**
 * The Setup screen (spec section 5.8): the center's details, its own words (D3, D48), absence
 * reasons and special days (D51). Sections are listed on the left and the chosen one's form sits
 * beside it, like the home's inbox (D68, D72); the chosen section is shaded with a full outline
 * (D73). Nothing is saved until the admin presses Save or Remove; a section's unsaved changes are
 * kept while another section is open.
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`.
 * Events: `save` { change } with { type: 'saveRecord', kind: 'center' | 'specialDay', record } or
 * { type: 'removeRecord', kind: 'specialDay', id }.
 */
export default class KvellSetup extends LightningElement {
    @api today;
    section = 'center';
    centerDraft = { name: '', openTime: '', closeTime: '', openWeekdays: [], timeZone: '' };
    wordsDraft = {};
    reasonsDraft = [];
    newReason = '';
    dirty = { center: false, words: false, reasons: false };
    errors = {};
    status = '';
    saving = false;
    special = null; // the special day being added or edited: a draft, with id when it exists
    removing = null; // the special day asking "Remove?"
    nextKey = 1;
    focusAfter = null; // a selector to focus once the screen has re-rendered
    source;

    @api
    get data() {
        return this.source;
    }
    set data(value) {
        this.source = value;
        const center = value?.center ?? {};
        if (!this.dirty.center) {
            this.centerDraft = {
                name: center.name ?? '',
                openTime: center.openTime ?? '',
                closeTime: center.closeTime ?? '',
                // No days set reads as Monday to Friday, as the rules read it (R2).
                openWeekdays: [...(center.openWeekdays ?? [1, 2, 3, 4, 5])],
                timeZone: center.timeZone ?? ''
            };
        }
        if (!this.dirty.words) this.wordsDraft = { ...(value?.words ?? {}) };
        if (!this.dirty.reasons) this.reasonsDraft = (center.absenceReasons ?? []).map((text) => this.row(text));
        if (this.saving) {
            this.saving = false;
            this.status = 'Saved.';
        }
    }

    row(text) {
        return { key: `reason-${this.nextKey++}`, text };
    }

    get words() {
        return this.source?.words;
    }

    get hasData() {
        return Boolean(this.source);
    }

    get centerId() {
        return this.source?.center?.id;
    }

    // ---------- the list of sections ----------

    get reasonsTitle() {
        return `${Word('absence', this.words)} ${word('reason', this.words)}s`;
    }

    get sections() {
        const changed = this.changedWords;
        const reasons = this.source?.center?.absenceReasons?.length ?? 0;
        const days = this.source?.center?.specialDays?.length ?? 0;
        return [
            { key: 'center', label: 'The center', hint: this.source?.center?.name?.trim() || 'Name, hours, time zone' },
            { key: 'words', label: 'Words', hint: changed ? `${changed} of the center's own` : "Kvell's words" },
            { key: 'reasons', label: this.reasonsTitle, hint: reasons ? `${reasons} on the list` : 'None yet' },
            { key: 'special', label: 'Special days', hint: days ? `${days} on the calendar` : 'None yet' }
        ].map((s) => {
            const current = s.key === this.section;
            return {
                ...s,
                className: `section kv-focus${current ? ' kv-selected' : ''}`,
                current: current ? 'true' : null,
                unsaved: this.dirty[s.key] ? 'Not saved yet' : s.key === 'special' && this.special ? 'Editing, not saved yet' : ''
            };
        });
    }

    get changedWords() {
        return Object.keys(DEFAULT_WORDS).filter((k) => typeof this.source?.words?.[k] === 'string' && this.source.words[k].trim()).length;
    }

    get isCenter() {
        return this.section === 'center';
    }

    get isWords() {
        return this.section === 'words';
    }

    get isReasons() {
        return this.section === 'reasons';
    }

    get isSpecial() {
        return this.section === 'special';
    }

    chooseSection(event) {
        this.section = event.currentTarget.dataset.section;
        this.status = '';
        this.errors = {};
    }

    // ---------- the center ----------

    get weekdays() {
        const open = new Set(this.centerDraft.openWeekdays);
        return WEEKDAYS.map((name, i) => ({ key: String(i + 1), name, checked: open.has(i + 1) }));
    }

    editCenter(event) {
        const { field } = event.target.dataset;
        this.centerDraft = { ...this.centerDraft, [field]: event.target.value };
        this.markDirty('center');
    }

    toggleWeekday(event) {
        const day = Number(event.target.dataset.day);
        const days = new Set(this.centerDraft.openWeekdays);
        if (event.target.checked) days.add(day);
        else days.delete(day);
        this.centerDraft = { ...this.centerDraft, openWeekdays: [...days].sort((a, b) => a - b) };
        this.markDirty('center');
    }

    saveCenter() {
        const d = this.centerDraft;
        const errors = {};
        const name = d.name.trim();
        const timeZone = d.timeZone.trim();
        if (!name) errors.name = 'Give the center a name.';
        const openProblem = timeProblem(d.openTime);
        const closeProblem = timeProblem(d.closeTime);
        if (openProblem) errors.openTime = openProblem;
        if (closeProblem) errors.closeTime = closeProblem;
        if (!openProblem && !closeProblem && checkTimes(d.openTime, d.closeTime)) errors.closeTime = 'Closing must be after opening.';
        if (!d.openWeekdays.length) errors.openWeekdays = 'Choose at least one day the center is open.';
        if (!timeZone) errors.timeZone = "Enter the center's time zone, such as America/New_York.";
        else if (!knownTimeZone(timeZone)) errors.timeZone = `"${timeZone}" isn't a time zone Kvell recognises. Use a name such as America/New_York or America/Chicago.`;
        if (this.refuse(errors)) return;
        const record = { name, openTime: d.openTime, closeTime: d.closeTime, openWeekdays: d.openWeekdays, timeZone };
        if (this.centerId) record.id = this.centerId;
        this.send('center', { type: 'saveRecord', kind: 'center', record });
    }

    // ---------- words ----------

    get wordRows() {
        return Object.entries(DEFAULT_WORDS).map(([key, fallback]) => ({
            key,
            label: fallback.charAt(0).toUpperCase() + fallback.slice(1),
            hint: WORD_HINTS[key] ?? '',
            value: this.wordsDraft[key] ?? '',
            placeholder: fallback,
            error: this.errors[key] ?? '',
            invalid: this.errors[key] ? 'true' : null
        }));
    }

    editWord(event) {
        this.wordsDraft = { ...this.wordsDraft, [event.target.dataset.key]: event.target.value };
        this.markDirty('words');
    }

    defaultWords() {
        this.wordsDraft = {};
        this.errors = {};
        this.markDirty('words');
        this.status = "Kvell's words are filled in. Save to use them.";
    }

    saveWords() {
        if (this.needsCenter()) return;
        const errors = {};
        const words = {};
        for (const key of Object.keys(DEFAULT_WORDS)) {
            const value = (this.wordsDraft[key] ?? '').trim();
            if (value.length > WORD_MAX) errors[key] = `Use ${WORD_MAX} characters or fewer.`;
            else if (value && value !== DEFAULT_WORDS[key]) words[key] = value;
        }
        if (this.refuse(errors)) return;
        this.send('words', { type: 'saveRecord', kind: 'center', record: { id: this.centerId, words } });
    }

    // ---------- absence reasons ----------

    get reasonRows() {
        const last = this.reasonsDraft.length - 1;
        return this.reasonsDraft.map((r, i) => ({
            ...r,
            label: `${Word('reason', this.words)} ${i + 1}`,
            upLabel: `Move ${r.text.trim() || `${word('reason', this.words)} ${i + 1}`} up`,
            downLabel: `Move ${r.text.trim() || `${word('reason', this.words)} ${i + 1}`} down`,
            removeLabel: `Remove ${r.text.trim() || `${word('reason', this.words)} ${i + 1}`}`,
            first: i === 0,
            last: i === last,
            error: this.errors[r.key] ?? '',
            invalid: this.errors[r.key] ? 'true' : null
        }));
    }

    get hasReasons() {
        return this.reasonsDraft.length > 0;
    }

    get newReasonLabel() {
        return `New ${word('reason', this.words)}`;
    }

    get addReasonLabel() {
        return `Add the ${word('reason', this.words)}`;
    }

    get reasonsNote() {
        const w = (k) => word(k, this.words);
        return `The choices offered for each ${w('absence')}. Renaming one doesn't change ${w('absence')} records already made.`;
    }

    editReason(event) {
        const { key } = event.target.dataset;
        this.reasonsDraft = this.reasonsDraft.map((r) => (r.key === key ? { ...r, text: event.target.value } : r));
        this.markDirty('reasons');
    }

    editNewReason(event) {
        this.newReason = event.target.value;
    }

    newReasonKey(event) {
        if (event.key === 'Enter') {
            event.preventDefault();
            this.addReason();
        }
    }

    addReason() {
        const text = this.newReason.trim();
        const problem = !text
            ? `Type a ${word('reason', this.words)} to add.`
            : text.length > REASON_MAX
                ? `Use ${REASON_MAX} characters or fewer.`
                : this.reasonsDraft.some((r) => r.text.trim().toLowerCase() === text.toLowerCase())
                    ? `"${text}" is already on the list.`
                    : null;
        if (this.refuse(problem ? { newReason: problem } : {})) return;
        this.reasonsDraft = [...this.reasonsDraft, this.row(text)];
        this.newReason = '';
        this.status = `Added ${text}. Save to keep it.`;
        this.markDirty('reasons');
    }

    moveReason(event) {
        const { key, by } = event.currentTarget.dataset;
        const list = [...this.reasonsDraft];
        const from = list.findIndex((r) => r.key === key);
        const to = from + Number(by);
        [list[from], list[to]] = [list[to], list[from]];
        this.reasonsDraft = list;
        this.markDirty('reasons');
        // The button may have reached the end of the list and gone disabled: keep focus on the reason's row.
        const edge = to === 0 || to === list.length - 1;
        this.focusAfter = `[data-key="${key}"]${edge ? '.reason-input' : `[data-by="${by}"]`}`;
        this.status = `${list[to].text.trim() || Word('reason', this.words)} is now number ${to + 1} of ${list.length}.`;
    }

    removeReason(event) {
        const { key } = event.currentTarget.dataset;
        const at = this.reasonsDraft.findIndex((r) => r.key === key);
        const gone = this.reasonsDraft[at];
        this.reasonsDraft = this.reasonsDraft.filter((r) => r.key !== key);
        const next = this.reasonsDraft[at] ?? this.reasonsDraft[at - 1];
        this.focusAfter = next ? `.reason-input[data-key="${next.key}"]` : '.new-reason';
        this.status = `Removed ${gone.text.trim() || word('reason', this.words)}. Save to keep the change.`;
        this.markDirty('reasons');
    }

    saveReasons() {
        if (this.needsCenter()) return;
        const errors = {};
        const seen = new Set();
        for (const r of this.reasonsDraft) {
            const text = r.text.trim();
            if (!text) errors[r.key] = `Name this ${word('reason', this.words)} or remove it.`;
            else if (text.length > REASON_MAX) errors[r.key] = `Use ${REASON_MAX} characters or fewer.`;
            else if (seen.has(text.toLowerCase())) errors[r.key] = `"${text}" is on the list twice.`;
            seen.add(text.toLowerCase());
        }
        if (this.refuse(errors)) return;
        const absenceReasons = this.reasonsDraft.map((r) => r.text.trim());
        this.send('reasons', { type: 'saveRecord', kind: 'center', record: { id: this.centerId, absenceReasons } });
    }

    // ---------- special days ----------

    get roomsById() {
        return new Map((this.source.rooms ?? []).map((r) => [r.id, r]));
    }

    roomName(id) {
        return this.roomsById.get(id)?.name?.trim() || NO_NAME;
    }

    get specialRows() {
        const dateOf = (d) => d.date ?? '';
        const days = [...(this.source.center?.specialDays ?? [])].sort((a, b) => (dateOf(a) < dateOf(b) ? 1 : dateOf(a) > dateOf(b) ? -1 : 0));
        return days.map((d) => {
            const editing = this.special?.id === d.id;
            const label = d.label?.trim() || 'Special day';
            return {
                id: d.id,
                date: isDate(d.date) ? longDate(d.date) : d.date || 'No date',
                label,
                change: this.changeWords(d),
                rooms: (d.roomIds ?? []).length ? d.roomIds.map((id) => this.roomName(id)).join(', ') : 'Whole center',
                past: Boolean(this.today && isDate(d.date) && d.date < this.today),
                className: editing ? 'kv-selected' : '',
                editLabel: `Edit ${label}`,
                removeLabel: `Remove ${label}`,
                asking: this.removing === d.id,
                confirmLabel: `Yes, remove ${label}`
            };
        });
    }

    /** What a special day changes, in words: closed all day, opens late, closes early. */
    changeWords(d) {
        if (d.closed) return `${Word('closedDay', this.words)} (closed all day)`;
        const open = minutesOf(d.openTime);
        const close = minutesOf(d.closeTime);
        const parts = [];
        if (open !== null) parts.push(`opens ${clock(d.openTime)}`);
        if (close !== null) parts.push(`closes ${clock(d.closeTime)}`);
        const said = parts.join(', ');
        return said ? said.charAt(0).toUpperCase() + said.slice(1) : 'Changes nothing';
    }

    get hasSpecialDays() {
        return this.specialRows.length > 0;
    }

    get editing() {
        return Boolean(this.special);
    }

    get specialHeading() {
        return this.special?.id ? `Edit ${this.special.original}` : 'Add a special day';
    }

    get closedLabel() {
        return `${Word('closedDay', this.words)}: closed all day`;
    }

    // Read only while a special day is being added or edited.
    get specialOpen() {
        return !this.special.closed;
    }

    get specialRooms() {
        const chosen = new Set(this.special.roomIds);
        const active = (this.source.rooms ?? [])
            .filter((r) => r.active !== false)
            .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || byName(this.roomName(a.id), this.roomName(b.id)))
            .map((r) => r.id);
        // A room no longer in use (or no longer there) stays listed while chosen, so it can be unticked.
        const others = [...chosen].filter((id) => !active.includes(id));
        return [...active, ...others].map((id) => ({
            id,
            name: active.includes(id) ? this.roomName(id) : `${this.roomName(id)} (not in use)`,
            checked: chosen.has(id)
        }));
    }

    get roomsLegend() {
        return Word('rooms', this.words);
    }

    get roomsWord() {
        return word('rooms', this.words);
    }

    get roomsHint() {
        return `Tick the ${word('rooms', this.words)} it applies to. None ticked means the whole center.`;
    }

    addSpecial() {
        this.special = { date: '', label: '', closed: true, openTime: '', closeTime: '', roomIds: [] };
        this.removing = null;
        this.errors = {};
        this.status = '';
        this.focusAfter = '[data-special="date"]';
    }

    editSpecial(event) {
        const d = this.source.center.specialDays.find((x) => x.id === event.currentTarget.dataset.id);
        this.special = {
            id: d.id,
            original: d.label?.trim() || 'Special day',
            date: d.date ?? '',
            label: d.label ?? '',
            closed: Boolean(d.closed),
            openTime: d.openTime ?? '',
            closeTime: d.closeTime ?? '',
            roomIds: [...(d.roomIds ?? [])]
        };
        this.removing = null;
        this.errors = {};
        this.status = '';
        this.focusAfter = '[data-special="date"]';
    }

    editSpecialField(event) {
        const { special } = event.target.dataset;
        this.special = { ...this.special, [special]: event.target.value };
    }

    chooseClosed(event) {
        this.special = { ...this.special, closed: event.target.value === 'closed' };
    }

    toggleSpecialRoom(event) {
        const { id } = event.target.dataset;
        const rooms = this.special.roomIds.filter((r) => r !== id);
        this.special = { ...this.special, roomIds: event.target.checked ? [...rooms, id] : rooms };
    }

    editorKey(event) {
        if (event.key === 'Escape') this.cancelSpecial();
    }

    cancelSpecial() {
        this.special = null;
        this.errors = {};
        this.focusAfter = '.add-special';
    }

    saveSpecial() {
        const d = this.special;
        const errors = {};
        const label = d.label.trim();
        if (!isDate(d.date)) errors.date = 'Choose a date.';
        if (!label) errors.label = 'Give it a name, such as Staff training.';
        else if (label.length > LABEL_MAX) errors.label = `Use ${LABEL_MAX} characters or fewer.`;
        if (!d.closed) Object.assign(errors, this.specialTimeProblems(d));
        if (this.refuse(errors)) return;
        const record = {
            date: d.date,
            label,
            closed: d.closed,
            openTime: d.closed ? null : d.openTime || null,
            closeTime: d.closed ? null : d.closeTime || null,
            roomIds: d.roomIds
        };
        if (d.id) record.id = d.id;
        this.special = null;
        this.focusAfter = '.add-special';
        this.send('special', { type: 'saveRecord', kind: 'specialDay', record });
    }

    /**
     * R11, D51: a special day changes something, on 5-minute marks, close after open, within the
     * center's usual hours (it narrows a day, never widens it), and leaves some open hours.
     */
    specialTimeProblems(d) {
        const errors = {};
        if (!d.openTime && !d.closeTime) {
            errors.change = 'Choose closed all day, or an opening or closing time: a special day must change something.';
            return errors;
        }
        for (const field of ['openTime', 'closeTime']) {
            const problem = d[field] ? timeProblem(d[field]) : null;
            if (problem) errors[field] = problem;
        }
        if (errors.openTime || errors.closeTime) return errors;
        const center = this.source.center ?? {};
        const usualOpen = minutesOf(center.openTime) ?? 0;
        const usualClose = minutesOf(center.closeTime) ?? 24 * 60;
        const open = d.openTime ? toMinutes(d.openTime) : null;
        const close = d.closeTime ? toMinutes(d.closeTime) : null;
        if (open !== null && open < usualOpen) errors.openTime = `The center usually opens at ${clock(center.openTime)}. A special day can open later, not earlier.`;
        if (close !== null && close > usualClose) errors.closeTime = `The center usually closes at ${clock(center.closeTime)}. A special day can close earlier, not later.`;
        if (errors.openTime || errors.closeTime) return errors;
        if ((open ?? usualOpen) === usualOpen && (close ?? usualClose) === usualClose) {
            errors.change = 'Those are the usual hours: a special day must change something.';
            return errors;
        }
        if ((close ?? usualClose) <= (open ?? usualOpen)) {
            errors.closeTime = open !== null && close !== null
                ? 'Closing must be after opening.'
                : `That leaves no open hours. To close for the day, choose "${this.closedLabel}".`;
        }
        return errors;
    }

    askRemove(event) {
        this.removing = event.currentTarget.dataset.id;
        this.focusAfter = `[data-confirm="${this.removing}"]`;
    }

    keepSpecial() {
        const id = this.removing;
        this.removing = null;
        this.focusAfter = `[data-remove="${id}"]`;
    }

    removeSpecial(event) {
        const { id } = event.currentTarget.dataset;
        this.removing = null;
        if (this.special?.id === id) this.special = null;
        this.focusAfter = '.add-special';
        this.send('special', { type: 'removeRecord', kind: 'specialDay', id });
    }

    // ---------- shared ----------

    /** aria-invalid for each field with something to fix. */
    get invalid() {
        return Object.fromEntries(Object.keys(this.errors).map((k) => [k, 'true']));
    }

    get sectionTitle() {
        return this.sections.find((s) => s.key === this.section).label;
    }

    get hasErrors() {
        return Object.keys(this.errors).length > 0;
    }

    get errorSummary() {
        const n = Object.keys(this.errors).length;
        return n === 1 ? 'One thing to fix before saving.' : `${n} things to fix before saving.`;
    }

    markDirty(section) {
        this.dirty = { ...this.dirty, [section]: true };
    }

    /** Words and reasons are saved on the center, so it must exist first. */
    needsCenter() {
        if (this.centerId) return false;
        this.refuse({ center: "Save the center's details first (under The center)." });
        return true;
    }

    /** Show what's wrong, in words; true when anything is. */
    refuse(errors) {
        this.errors = errors;
        if (!Object.keys(errors).length) return false;
        this.status = '';
        // The first field to fix takes focus, so a keyboard or screen reader user lands on it.
        this.focusAfter = '[aria-invalid="true"]';
        return true;
    }

    send(section, change) {
        this.dirty = { ...this.dirty, [section]: false };
        this.errors = {};
        this.saving = true;
        this.status = 'Saving…';
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        const target = this.template.querySelector(this.focusAfter);
        this.focusAfter = null;
        if (target) target.focus();
    }
}
