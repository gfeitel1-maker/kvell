import { LightningElement, api } from 'lwc';
import { checkTimes, specialDaysOn, specialDayDates } from 'c/coverageRules';
import { DEFAULT_WORDS, word, Word, aWord } from 'c/kvellWords';
import { NO_NAME } from 'c/kvellGrid';
import { ALL_CHANNELS, BUILT_CHANNELS, CHANNEL_NAMES } from 'c/kvellMessages';
import { specialDayProblems, specialDayWords, closedLabel, openWeekdaysOf, isDate, timeProblem, repeats, repeatWords, repeatChoice, repeatFields } from 'c/kvellSchoolYear';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WORD_MAX = 40; // a word longer than this breaks headings and buttons
const REASON_MAX = 80; // an absence's Reason__c holds 80 characters
const byName = new Intl.Collator('en', { numeric: true }).compare;
const NOT_SAVED = 'Not saved yet. Your changes are still here to try again.';
/** Salesforce's own reason, without its closing full stop: "Not saved: …" (ACT-12). */
const notSaved = (why) => (why ? `Not saved: ${why}. Your changes are still here to try again.` : NOT_SAVED);
// Words no screen uses yet, so Setup doesn't offer them. Time off, request and requests (U15) wait for
// the list of screens, the Time off screen and the home to take them; offered before then, renaming
// one would change nothing.
const UNUSED_WORDS = ['timeOff', 'request', 'requests'];
const SHOWN_WORDS = Object.keys(DEFAULT_WORDS).filter((k) => !UNUSED_WORDS.includes(k));
let tokens = 0; // each save's own token, so only the answer to it settles it
const TIMES = ['openTime', 'closeTime']; // judged together, so changing one clears both their errors

// What some of Kvell's words mean, so the admin knows what they are renaming.
const WORD_HINTS = {
    rooms: 'more than one',
    teachers: 'more than one',
    reasons: 'more than one',
    float: 'a teacher who moves between rooms',
    substitute: 'a teacher called in to cover, with no usual week',
    substitutes: 'more than one',
    usualSchedule: "a teacher's regular week",
    absent: 'as in "2 teachers absent"',
    covering: 'as in "Ana covering Pre-K"',
    under: 'as in "1 under"',
    closedDay: 'a day the center is closed',
    message: 'what Kvell drafts for a teacher about a change',
    messages: 'more than one',
    problem: 'something to look at'
};

/**
 * The time zone's full name as the browser (and so Kvell's "today") knows it, such as
 * "America/New_York" for "america/new_york"; null when it isn't one.
 */
function canonicalTimeZone(timeZone) {
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
    } catch {
        return null;
    }
}

// The time zones a center is most likely in, by plain names; each stores its full name (SETUP-2).
const PLAIN_TIME_ZONES = [
    ['America/New_York', 'Eastern (New York)'],
    ['America/Chicago', 'Central (Chicago)'],
    ['America/Denver', 'Mountain (Denver)'],
    ['America/Phoenix', 'Mountain, no daylight saving (Phoenix)'],
    ['America/Los_Angeles', 'Pacific (Los Angeles)'],
    ['America/Anchorage', 'Alaska (Anchorage)'],
    ['Pacific/Honolulu', 'Hawaii (Honolulu)'],
    ['America/Halifax', 'Atlantic (Halifax)'],
    ['UTC', 'UTC (no daylight saving)']
];

/** Every other time zone the browser knows, by its full name; none when the browser can't list them. */
function otherTimeZones() {
    const plain = new Set(PLAIN_TIME_ZONES.map(([value]) => value));
    const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    return all.filter((zone) => !plain.has(zone));
}

const WEEKDAYS_DEFAULT = [1, 2, 3, 4, 5];

/** The object without one key. */
function without(object, key) {
    const left = { ...object };
    delete left[key];
    return left;
}

const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (list) => [...list].sort();

/** What a special day's editor holds, to tell whether anything was changed since it opened. */
const snapshot = (d) => JSON.stringify([d.date, d.label, d.closed, d.openTime, d.closeTime, sorted(d.roomIds), d.repeats, d.repeatUntil]);

/** A date as Kvell writes it everywhere ("Mon, Dec 7"), with the year only when it isn't this year's (U11). */
function shortDate(date, today) {
    const year = typeof today === 'string' && today.slice(0, 4) === date.slice(0, 4) ? undefined : 'numeric';
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * The Setup screen (spec section 5.8): the center's details, its own words (D3, D48), absence
 * reasons and special days (D51). Sections are listed on the left and the chosen one's form sits
 * beside it, like the home's inbox (D68, D72); the chosen section is shaded with a full outline
 * (D73). Nothing is saved until the admin presses Save or Remove; a section's unsaved changes are
 * kept while another section is open.
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error }, the
 * answer to a change sent with a token.
 * Events: `save` { change } with { type: 'saveRecord', kind: 'center' | 'specialDay', record, token }
 * or { type: 'removeRecord', kind: 'specialDay', id, token }; each is answered through `saved`.
 */
export default class KvellSetup extends LightningElement {
    @api today;
    section = 'center';
    centerDraft = { name: '', openTime: '', closeTime: '', openWeekdays: [], timeZone: '', kvellEmail: '' };
    wordsDraft = {};
    reasonsDraft = [];
    channelsDraft = { channels: [], defaultChannel: '' };
    newReason = '';
    dirty = { center: false, words: false, reasons: false, channels: false };
    errors = {};
    status = '';
    special = null; // the special day being added or edited: a draft, with id when it exists
    removing = null; // the special day asking "Remove?"
    askingDefaults = false; // "Back to Kvell's words" asking before it empties every box
    wordsBefore = null; // the words draft before "Back to Kvell's words", for its Undo (U22)
    specialStart = null; // what the editor held when it opened (Escape closes it only unchanged)
    nextKey = 1;
    focusAfter = null; // a selector to focus once the screen has re-rendered
    unknownWeekdays = false; // the records held a weekday Kvell can't read; saving drops it
    // Saves sent and not yet answered, by section: { token, matches(data), done(data), failed(data) }.
    // A section stays "not saved yet" until its own answer says so, so a refused save loses nothing.
    pending = {};
    refused = {}; // sections whose last save was refused, by the same keys as `pending`
    source;
    _saved;

    @api
    get data() {
        return this.source;
    }
    set data(value) {
        this.source = value;
        this.takeRecords();
    }

    /** Each section with no unsaved changes shows what the records hold. */
    takeRecords() {
        const value = this.source;
        const center = value?.center ?? {};
        if (!this.dirty.center) {
            const openWeekdays = openWeekdaysOf(center);
            this.unknownWeekdays = openWeekdays.length !== (center.openWeekdays ?? WEEKDAYS_DEFAULT).length;
            this.centerDraft = {
                name: center.name ?? '',
                openTime: center.openTime ?? '',
                closeTime: center.closeTime ?? '',
                openWeekdays,
                timeZone: center.timeZone ?? '',
                kvellEmail: center.kvellEmail ?? ''
            };
        }
        if (!this.dirty.words) this.wordsDraft = { ...(value?.words ?? {}) };
        if (!this.dirty.reasons) this.reasonsDraft = (center.absenceReasons ?? []).map((text) => this.row(text));
        if (!this.dirty.channels) this.channelsDraft = { channels: [...(center.channels ?? [])], defaultChannel: center.defaultChannel ?? '' };
    }

    /**
     * The answer to a change sent with a token: { token, ok, error }, given once that change and its
     * reload are done. Only the answer to a save's own token settles it, never records that arrive
     * for another change: saved when the answer is yes and the reloaded records hold it; otherwise
     * not (Salesforce may have refused it), and its draft stays to try again. Answered either way,
     * it stops waiting, so its Save works again.
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        const key = Object.keys(this.pending).find((k) => this.pending[k].token === value?.token);
        if (!key) return;
        const p = this.pending[key];
        this.pending = without(this.pending, key);
        const records = this.source ?? {};
        if (value.ok && p.matches(records)) {
            p.done(records);
            this.takeRecords(); // a section saved now shows the records as saved
            this.refused = without(this.refused, key);
        } else {
            p.failed?.(records);
            // Salesforce's words, kept to say until this section saves (a yes without the records has none).
            const why = !value.ok && typeof value.error === 'string' ? value.error.trim().replace(/[.!]+$/, '') : '';
            this.refused = { ...this.refused, [key]: why };
        }
        // "Saved." only once nothing is refused and still unsaved, and nothing else is waiting.
        const standing = Object.keys(this.refused).filter((k) => this.stillRefused(k));
        if (standing.length) this.status = notSaved(standing.map((k) => this.refused[k]).filter(Boolean).at(-1));
        else this.status = Object.keys(this.pending).length ? 'Saving…' : 'Saved.';
    }

    /** A refused save still counts until its section is saved or its special day's editor closes. */
    stillRefused(key) {
        if (key.startsWith('special:')) return `special:${this.special?.token}` === key;
        return Boolean(this.dirty[key]); // a refused removal keeps nothing to try again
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

    // The center's own plural, never one built from its word: "category" + "s" would read wrongly (U15).
    get reasonsTitle() {
        return `${Word('absence', this.words)} ${word('reasons', this.words)}`;
    }

    /** The sections, by name only: navigation, as the screens list is (SETUP-1, U5). */
    get sections() {
        return [
            { key: 'center', label: 'The center' },
            { key: 'words', label: 'Words' },
            { key: 'reasons', label: this.reasonsTitle },
            { key: 'special', label: 'Special days' },
            { key: 'channels', label: Word('messages', this.words) },
            { key: 'import', label: 'Import from a spreadsheet', short: 'Import' }
        ].map((s) => {
            const current = s.key === this.section;
            return {
                ...s,
                className: `section kv-focus${current ? ' kv-selected' : ''}`,
                // A long name gives way to its short one in the narrow row (U15).
                nameClass: s.short ? 'section-name section-name_long' : 'section-name',
                current: current ? 'true' : null,
                unsaved: this.dirty[s.key] || (s.key === 'special' && this.special) ? 'Not saved yet' : ''
            };
        });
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

    get isChannels() {
        return this.section === 'channels';
    }

    get isSpecial() {
        return this.section === 'special';
    }

    /**
     * Import from a spreadsheet (SETUP-64): kept in the page while another section is open, so a
     * file read and its answers aren't lost by looking at another section.
     */
    get importHidden() {
        return this.section !== 'import';
    }

    /** The import's saves go to the frame as every Setup save does; their answers come back through `saved`. */
    passImportSave(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    chooseSection(event) {
        this.section = event.currentTarget.dataset.section;
        this.status = '';
        this.errors = {};
    }

    /**
     * Changes not saved in any section, or a special day open in its form (as the list of sections
     * says them): the frame asks before leaving Setup (SHOW-35).
     */
    @api
    hasUnsavedChanges() {
        return Object.values(this.dirty).some(Boolean) || Boolean(this.special) || Boolean(this.template.querySelector('c-kvell-import')?.hasUnsavedChanges());
    }

    /** The open section has changes not saved yet: said beside its Save, with Cancel to drop them (U12). */
    get sectionUnsaved() {
        return Boolean(this.dirty[this.section]);
    }

    /**
     * Cancel drops the open section's changes and shows what is saved again; nothing is sent. Focus
     * goes to the section's Save, which stays where it was.
     */
    cancelSection() {
        const key = this.section;
        this.dirty = { ...this.dirty, [key]: false };
        if (key === 'reasons') this.newReason = '';
        if (key === 'words') {
            this.askingDefaults = false;
            this.wordsBefore = null;
        }
        this.refused = without(this.refused, key);
        this.errors = {};
        this.takeRecords();
        this.status = 'Your changes were dropped; nothing was saved.';
        this.focusAfter = `[data-save="${key}"]`;
    }

    // ---------- the center ----------

    get weekdays() {
        const open = new Set(this.centerDraft.openWeekdays);
        // The group's error marks its first box, so focus lands there and the error is read with it.
        const problem = this.errors.openWeekdays;
        return WEEKDAYS.map((name, i) => ({
            key: String(i + 1),
            name,
            checked: open.has(i + 1),
            invalid: problem && i === 0 ? 'true' : null,
            describedBy: problem && i === 0 ? 'openWeekdays-error' : null
        }));
    }

    editCenter(event) {
        const { field } = event.target.dataset;
        this.centerDraft = { ...this.centerDraft, [field]: event.target.value };
        this.markDirty('center');
        this.clearErrors(TIMES.includes(field) ? TIMES : [field]);
    }

    toggleWeekday(event) {
        const day = Number(event.target.dataset.day);
        const days = new Set(this.centerDraft.openWeekdays);
        if (event.target.checked) days.add(day);
        else days.delete(day);
        this.centerDraft = { ...this.centerDraft, openWeekdays: [...days].sort((a, b) => a - b) };
        this.markDirty('center');
        this.clearErrors(['openWeekdays']);
    }

    saveCenter() {
        const d = this.centerDraft;
        const errors = {};
        const name = d.name.trim();
        const typed = d.timeZone.trim();
        const timeZone = canonicalTimeZone(typed);
        if (!name) errors.name = 'Give the center a name.';
        const openProblem = timeProblem(d.openTime);
        const closeProblem = timeProblem(d.closeTime);
        if (openProblem) errors.openTime = openProblem;
        if (closeProblem) errors.closeTime = closeProblem;
        if (!openProblem && !closeProblem && checkTimes(d.openTime, d.closeTime)) errors.closeTime = 'Closing must be after opening.';
        if (!d.openWeekdays.length) errors.openWeekdays = 'Choose at least one day the center is open.';
        // Chosen from a list, so only a value the records already held can be wrong.
        if (!typed) errors.timeZone = "Choose the center's time zone.";
        else if (!timeZone) errors.timeZone = `"${typed}" isn't a time zone Kvell recognises. Choose the center's time zone from the list.`;
        // A short form such as EST stands for a place without daylight saving: "today" would be an hour off half the year.
        // So does a fixed offset such as Etc/GMT+5, though it has a slash (Etc/UTC is UTC, and fine).
        else if ((!typed.includes('/') && timeZone !== 'UTC') || timeZone.startsWith('Etc/')) errors.timeZone = `"${typed}" is a short form, which can get daylight saving wrong. Choose the center's time zone from the list.`;
        // Kvell's own email address (ACCESS-36): optional, since it exists only once someone makes it in
        // Salesforce; when typed, it must look like an address, or forwarding to it would go nowhere.
        const kvellEmail = (d.kvellEmail ?? '').trim();
        if (kvellEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(kvellEmail) || kvellEmail.length > 255)) {
            errors.kvellEmail = kvellEmail.length > 255 ? 'An email address can be at most 255 characters.' : "That doesn't look like an email address. Copy it whole, with the @ and everything after it.";
        }
        if (this.refuse(errors)) return;
        // Saved by its full name, as the browser spells it ("america/new_york" becomes "America/New_York").
        const record = { name, openTime: d.openTime, closeTime: d.closeTime, openWeekdays: d.openWeekdays, timeZone };
        // Sent when typed, or to clear one held; a center that never had one sends nothing for it.
        if (kvellEmail || this.source?.center?.kvellEmail) record.kvellEmail = kvellEmail;
        if (this.centerId) record.id = this.centerId;
        this.send('center', { type: 'saveRecord', kind: 'center', record }, (data) => {
            const c = data.center ?? {};
            return (c.name ?? '') === name && c.openTime === d.openTime && c.closeTime === d.closeTime && c.timeZone === timeZone && (c.kvellEmail ?? '') === kvellEmail
                && sameList(openWeekdaysOf(c).sort((a, b) => a - b), d.openWeekdays);
        });
    }

    /**
     * The time zone list: plain names first, then every other zone by its full name. A value the
     * records hold that is on neither list (blank, or one Kvell would refuse) is shown as it is, so
     * the list never quietly shows another zone than the one saved.
     */
    get timeZoneChoices() {
        const held = this.centerDraft.timeZone;
        const at = canonicalTimeZone(held.trim()) ?? held;
        const choice = ([value, label]) => ({ value, label, selected: value === at });
        const first = PLAIN_TIME_ZONES.map(choice);
        const other = otherTimeZones().map((zone) => choice([zone, zone.replace(/_/g, ' ')]));
        const known = [...first, ...other].find((z) => z.selected);
        if (!known) first.unshift({ value: held, label: held.trim() ? `${held} (as saved)` : 'Choose a time zone', selected: true });
        return { first, other, value: known ? known.value : held };
    }

    // ---------- words ----------

    get wordRows() {
        return SHOWN_WORDS.map((key) => {
            const value = this.wordsDraft[key] ?? '';
            // Marked when the center's word is in use, so the admin sees at a glance what differs from Kvell's.
            const changed = Boolean(value.trim()) && value.trim() !== DEFAULT_WORDS[key];
            return {
                key,
                label: DEFAULT_WORDS[key].charAt(0).toUpperCase() + DEFAULT_WORDS[key].slice(1),
                // Kvell's own word under every box, so a blank box never looks like a typed word (U17).
                hint: `Kvell's word: ${DEFAULT_WORDS[key]}${WORD_HINTS[key] ? ` (${WORD_HINTS[key]})` : ''}`,
                inputId: `${key}-word`,
                hintId: `${key}-hint`,
                changed,
                changedId: `${key}-changed`,
                errorId: `${key}-error`,
                describedBy: [changed ? `${key}-changed` : null, `${key}-hint`, this.errors[key] ? `${key}-error` : null].filter(Boolean).join(' '),
                value,
                error: this.errors[key] ?? '',
                invalid: this.errors[key] ? 'true' : null
            };
        });
    }

    /** "Back to Kvell's words" asks first, since it empties every box the center filled in. */
    /** The words in the boxes that differ from Kvell's own: what "Back to Kvell's words" would empty. */
    get changedWordCount() {
        return this.wordRows.filter((row) => row.changed).length;
    }

    /** Offered only while there is a word of the center's own to put back (U22). */
    get canPutWordsBack() {
        return this.changedWordCount > 0;
    }

    get askingDefaultsExpanded() {
        return this.askingDefaults ? 'true' : 'false';
    }

    get defaultsQuestion() {
        const n = this.changedWordCount;
        return `Put ${n === 1 ? "the center's 1 word" : `all ${n} of the center's words`} back to Kvell's? ${n === 1 ? 'It is' : 'They are'} lost once you save.`;
    }

    askDefaultWords() {
        this.askingDefaults = true;
        this.focusAfter = '[data-action="defaults-yes"]';
    }

    keepWords() {
        this.askingDefaults = false;
        this.focusAfter = '[data-action="default-words"]';
    }

    /** Escape on the question keeps the words, as "Keep these" does. */
    defaultsKey(event) {
        if (event.key === 'Escape') this.keepWords();
    }

    editWord(event) {
        this.wordsBefore = null;
        this.wordsDraft = { ...this.wordsDraft, [event.target.dataset.key]: event.target.value };
        this.markDirty('words');
        this.clearErrors([event.target.dataset.key]);
    }

    /** Every box back to Kvell's word; nothing saved, and Undo puts the center's words back (U22). */
    defaultWords() {
        this.askingDefaults = false;
        this.wordsBefore = { draft: this.wordsDraft, dirty: Boolean(this.dirty.words) };
        this.focusAfter = '[data-action="undo-defaults"]';
        this.wordsDraft = {};
        this.errors = {};
        this.markDirty('words');
        this.status = "Kvell's words are filled in. Save to use them, or Undo.";
    }

    undoDefaultWords() {
        const { draft, dirty } = this.wordsBefore;
        this.wordsBefore = null;
        this.wordsDraft = draft;
        this.dirty = { ...this.dirty, words: dirty };
        this.focusAfter = '[data-action="default-words"]';
        this.status = "The center's words are back in their boxes.";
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
        this.wordsBefore = null;
        this.send('words', { type: 'saveRecord', kind: 'center', record: { id: this.centerId, words } }, (data) =>
            Object.keys(DEFAULT_WORDS).every((key) => {
                const now = typeof data.words?.[key] === 'string' ? data.words[key].trim() : '';
                return (now === DEFAULT_WORDS[key] ? '' : now) === (words[key] ?? '');
            }));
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
            errorId: `${r.key}-error`,
            describedBy: this.errors[r.key] ? `${r.key}-error` : null,
            invalid: this.errors[r.key] ? 'true' : null
        }));
    }

    get hasReasons() {
        return this.reasonsDraft.length > 0;
    }

    get saveReasonsLabel() {
        return `Save the ${this.reasonsTitle.toLowerCase()}`;
    }

    get newReasonLabel() {
        return `New ${word('reason', this.words)}`;
    }

    get addReasonLabel() {
        return `Add ${word('reason', this.words)}`;
    }

    get reasonsNote() {
        const w = (k) => word(k, this.words);
        return `The choices offered for each ${w('absence')}. Renaming one doesn't change ${w('absence')} records already made.`;
    }

    editReason(event) {
        const { key } = event.target.dataset;
        this.reasonsDraft = this.reasonsDraft.map((r) => (r.key === key ? { ...r, text: event.target.value } : r));
        this.markDirty('reasons');
        this.clearErrors([key]);
    }

    editNewReason(event) {
        this.newReason = event.target.value;
        this.clearErrors(['newReason']);
        // Typed and cleared again changes nothing, so the list isn't marked unsaved for it.
        const loaded = this.source?.center?.absenceReasons ?? [];
        const changed = Boolean(this.newReason.trim()) || !sameList(this.reasonsDraft.map((r) => r.text), loaded);
        this.dirty = { ...this.dirty, reasons: changed };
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
        // A reason typed but not added would otherwise be dropped without a word.
        if (this.newReason.trim()) errors.newReason = `Add this ${word('reason', this.words)} or clear it before saving.`;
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
        this.send('reasons', { type: 'saveRecord', kind: 'center', record: { id: this.centerId, absenceReasons } }, (data) =>
            sameList(data.center?.absenceReasons ?? [], absenceReasons));
    }

    // ---------- messages: the center's channels (SETUP-12, R19, D29) ----------

    get channelsTitle() {
        return `How ${word('messages', this.words)} go to ${word('teachers', this.words)}`;
    }

    get channelsNote() {
        return `Kvell drafts a ${word('message', this.words)} when a change moves ${aWord('teacher', this.words)}; you check it and send it (To send). Choose the ways this center sends them, and the one used when ${aWord('teacher', this.words)} has no way of their own.`;
    }

    /** Each channel: Email and Copy can be chosen; Outlook, Vonage and Teams are listed as not set up yet (integrations). */
    get channelRows() {
        const on = new Set(this.channelsDraft.channels);
        return ALL_CHANNELS.map((key) => {
            const built = BUILT_CHANNELS.includes(key);
            return {
                key,
                label: CHANNEL_NAMES[key],
                checked: built && on.has(key),
                disabled: !built,
                hintId: `channel-${key}-hint`,
                hint: key === 'email'
                    ? "Salesforce email to each teacher's address, from this Salesforce. Salesforce limits how many emails it sends a day."
                    : key === 'copy'
                        ? 'You copy the text and send it your own way, then mark it sent. Always available.'
                        : 'Not set up yet. It can be connected when the center has it in Salesforce.'
            };
        });
    }

    get defaultChannelChoices() {
        const on = BUILT_CHANNELS.filter((c) => this.channelsDraft.channels.includes(c));
        const at = this.channelsDraft.defaultChannel;
        const choices = on.map((c) => ({ value: c, label: CHANNEL_NAMES[c], selected: c === at }));
        if (!choices.some((c) => c.selected)) choices.unshift({ value: '', label: on.length ? 'Choose one' : 'Choose a way above first', selected: true });
        return choices;
    }

    get savingChannels() {
        return this.isSaving('channels');
    }

    toggleChannel(event) {
        const key = event.target.dataset.channel;
        const on = new Set(this.channelsDraft.channels);
        if (event.target.checked) on.add(key);
        else on.delete(key);
        const channels = ALL_CHANNELS.filter((c) => on.has(c));
        // A default no longer chosen is cleared, so the list never shows one that can't be used.
        const defaultChannel = channels.includes(this.channelsDraft.defaultChannel) ? this.channelsDraft.defaultChannel : channels.length === 1 ? channels[0] : '';
        this.channelsDraft = { channels, defaultChannel };
        this.markDirty('channels');
        this.clearErrors(['channels', 'defaultChannel']);
    }

    chooseDefaultChannel(event) {
        this.channelsDraft = { ...this.channelsDraft, defaultChannel: event.target.value };
        this.markDirty('channels');
        this.clearErrors(['defaultChannel']);
    }

    saveChannels() {
        if (this.needsCenter()) return;
        const { channels, defaultChannel } = this.channelsDraft;
        const errors = {};
        if (!channels.length) errors.channels = `Choose at least one way to send ${word('messages', this.words)}. Copy needs nothing set up.`;
        else if (!channels.includes(defaultChannel)) errors.defaultChannel = 'Choose the default from the ways ticked above.';
        if (this.refuse(errors)) return;
        this.send('channels', { type: 'saveRecord', kind: 'center', record: { id: this.centerId, channels, defaultChannel } }, (data) =>
            sameList([...(data.center?.channels ?? [])].sort(), [...channels].sort()) && data.center?.defaultChannel === defaultChannel);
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
        const days = [...this.specialDays].sort((a, b) => (dateOf(a) < dateOf(b) ? 1 : dateOf(a) > dateOf(b) ? -1 : 0));
        return days.map((d) => {
            const editing = this.special?.id === d.id;
            const label = d.label?.trim() || 'Special day';
            const again = repeats(d);
            const days = again ? specialDayDates(d, d.date, d.repeatUntil).length : 1;
            return {
                id: d.id,
                date: isDate(d.date) ? shortDate(d.date, this.today) : d.date || 'No date',
                // SETUP-70: a repeat says so under its first date.
                repeat: again ? repeatWords(d) : '',
                label,
                change: specialDayWords(d, this.words),
                rooms: (d.roomIds ?? []).length ? d.roomIds.map((id) => this.roomName(id)).join(', ') : 'Whole center',
                // A repeat still to come isn't past, though its first date is (SETUP-70).
                past: Boolean(this.today && isDate(d.date) && (again ? d.repeatUntil : d.date) < this.today),
                className: editing ? 'kv-selected' : '',
                editLabel: `Change ${label}`,
                removeLabel: `Remove ${label}`,
                asking: this.removing === d.id,
                // SETUP-72: removing a repeat here removes every day of it, and says how many.
                ask: again ? `Remove all ${days} days? To take off one day, choose it on the Calendar.` : 'Remove it?',
                confirmLabel: again ? `Yes, remove ${label} on all ${days} days` : `Yes, remove ${label}`
            };
        });
    }

    get hasSpecialDays() {
        return this.specialRows.length > 0;
    }

    get editing() {
        return Boolean(this.special);
    }

    get specialHeading() {
        return this.special?.id ? `Change ${this.special.original}` : 'Add special day';
    }

    get closedLabel() {
        return closedLabel();
    }

    /**
     * D101: Kvell's email address is a placeholder until someone makes it: "Not set up yet." in the box,
     * and help that says only what it is for (how to make it is in skills/deploy-to-org, not here).
     */
    get kvellEmailHint() {
        const when = this.source?.center?.kvellEmail?.trim() ? 'forward' : 'will forward';
        return `Where admins ${when} ${aWord('teacher', this.words)}'s email so it arrives on Time off as a request.`;
    }

    // Read only while a special day is being added or edited.
    get specialOpen() {
        return !this.special.closed;
    }

    /** SETUP-70: "Repeats every Friday", its first date's weekday. */
    get repeatLabel() {
        return repeatChoice(this.special.date);
    }

    toggleRepeat(event) {
        this.special = { ...this.special, repeats: event.target.checked };
        this.clearErrors(['repeatUntil']);
    }

    get specialRooms() {
        const chosen = new Set(this.special.roomIds);
        const active = (this.source.rooms ?? [])
            .filter((r) => r.active !== false)
            .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || byName(this.roomName(a.id), this.roomName(b.id)))
            .map((r) => r.id);
        // A room no longer in use (or no longer there) stays listed while chosen, so it can be unticked.
        const others = [...chosen].filter((id) => !active.includes(id));
        // The group's error marks its first box, so focus lands there and the error is read with it.
        const problem = this.errors.rooms;
        return [...active, ...others].map((id, i) => ({
            id,
            name: active.includes(id) ? this.roomName(id) : `${this.roomName(id)} (not in use)`,
            checked: chosen.has(id),
            invalid: problem && i === 0 ? 'true' : null,
            describedBy: problem && i === 0 ? 'special-rooms-error' : null
        }));
    }

    /** A special day's Save is waiting for its answer. */
    get savingSpecial() {
        return this.isSaving(`special:${this.special?.token}`);
    }

    get savingCenter() {
        return this.isSaving('center');
    }

    get savingWords() {
        return this.isSaving('words');
    }

    get savingReasons() {
        return this.isSaving('reasons');
    }

    isSaving(key) {
        return this.pending[key] ? 'true' : null;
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

    /** The Calendar is where the school year is set up (D91, SETUP-50): a link, since it goes to another screen. */
    openCalendar() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'calendar' } }));
    }

    addSpecial() {
        this.openEditor({ date: '', label: '', closed: true, openTime: '', closeTime: '', roomIds: [], repeats: false, repeatUntil: '' });
    }

    /** Open the editor on a draft; its token stays with it through every change. */
    openEditor(draft) {
        this.special = { ...draft, token: this.nextKey++ };
        this.specialStart = snapshot(this.special);
        this.removing = null;
        this.errors = {};
        this.status = '';
        this.focusAfter = '[data-special="date"]';
    }

    editSpecial(event) {
        const d = this.specialDays.find((x) => x.id === event.currentTarget.dataset.id);
        this.openEditor({
            id: d.id,
            original: d.label?.trim() || 'Special day',
            date: d.date ?? '',
            label: d.label ?? '',
            closed: Boolean(d.closed),
            openTime: d.openTime ?? '',
            closeTime: d.closeTime ?? '',
            roomIds: [...(d.roomIds ?? [])],
            repeats: repeats(d),
            repeatUntil: d.repeatUntil ?? ''
        });
    }

    editSpecialField(event) {
        const { special } = event.target.dataset;
        this.special = { ...this.special, [special]: event.target.value };
        // Times are judged together and with what the day changes; the date also decides what it changes.
        this.clearErrors(TIMES.includes(special) ? [...TIMES, 'change'] : special === 'date' ? ['date', 'change', 'repeatUntil'] : [special]);
    }

    chooseClosed(event) {
        this.special = { ...this.special, closed: event.target.value === 'closed' };
        this.clearErrors([...TIMES, 'change']);
    }

    toggleSpecialRoom(event) {
        const { id } = event.target.dataset;
        const rooms = this.special.roomIds.filter((r) => r !== id);
        this.special = { ...this.special, roomIds: event.target.checked ? [...rooms, id] : rooms };
        this.clearErrors(['rooms', 'change']);
    }

    /**
     * Escape closes an editor with nothing changed. Once something is typed it does nothing (Escape
     * also closes a browser's suggestions or date picker), and Cancel is there to throw it away.
     */
    editorKey(event) {
        if (event.key === 'Escape' && snapshot(this.special) === this.specialStart) this.cancelSpecial();
    }

    cancelSpecial() {
        this.special = null;
        this.errors = {};
        this.focusAfter = '.add-special';
    }

    saveSpecial() {
        const d = this.special;
        // The same checks as the Calendar's (SETUP-6, SETUP-13), against the other special days that date.
        const errors = specialDayProblems(d, { data: this.source, words: this.words, others: this.otherSpecialDays(d) });
        const label = d.label.trim();
        if (this.refuse(errors)) return;
        const record = {
            date: d.date,
            label,
            closed: d.closed,
            openTime: d.closed ? null : d.openTime || null,
            closeTime: d.closed ? null : d.closeTime || null,
            roomIds: d.roomIds,
            ...repeatFields(d, this.specialDays.find((x) => x.id === d.id))
        };
        if (d.id) record.id = d.id;
        // The editor stays open until the special day is in the records, so a refused save loses nothing.
        const before = new Set(this.specialDays.map((x) => x.id));
        const isNew = (x) => (d.id ? x.id === d.id : !before.has(x.id)) && x.date === record.date && (x.label ?? '').trim() === label;
        const found = (data) => (data.center?.specialDays ?? []).find((x) => isNew(x)
            && Boolean(x.closed) === record.closed
            && (x.openTime ?? null) === record.openTime
            && (x.closeTime ?? null) === record.closeTime
            && sameList(sorted(x.roomIds ?? []), sorted(record.roomIds))
            && (x.repeatUntil ?? null) === (record.repeatUntil ?? null));
        // A new day, once made, is edited from then on: another Save changes it rather than making a second.
        const takeId = (x) => {
            this.special = { ...this.special, id: x.id, original: label };
        };
        const sameEditor = () => this.special?.token === d.token;
        this.send(`special:${d.token}`, { type: 'saveRecord', kind: 'specialDay', record }, (data) => Boolean(found(data)), (data) => {
            if (!sameEditor()) return;
            if (this.special === d) {
                this.special = null;
                this.focusAfter = '.add-special';
            } else if (!this.special.id) takeId(found(data));
        }, (data) => {
            if (!sameEditor() || this.special.id) return;
            // Saved in part (the day made, one of its rooms refused): the day made is the one to fix.
            const made = (data.center?.specialDays ?? []).find(isNew);
            if (made) takeId(made);
        });
    }

    get specialDays() {
        return this.source.center?.specialDays ?? [];
    }

    /**
     * The special days a new or changed one is checked against (SETUP-6): those in the records, and
     * new ones sent from another editor and not in the records yet, so a day sent, its editor closed,
     * and the same day entered again is refused rather than made twice.
     */
    otherSpecialDays(d) {
        const waiting = Object.entries(this.pending)
            .filter(([key, p]) => key.startsWith('special:') && key !== `special:${d.token}` && !p.change.record.id && !p.matches(this.source ?? {}))
            .map(([key, p]) => ({ ...p.change.record, id: key }));
        // R23: a repeat counts on every day it applies.
        return specialDaysOn([...this.specialDays, ...waiting], d.date).filter((x) => x.id !== d.id);
    }

    askRemove(event) {
        this.removing = event.currentTarget.dataset.id;
        this.focusAfter = `[data-confirm="${this.removing}"]`;
    }

    /** Escape on "Remove it?" keeps the special day, as Keep it does. */
    removeKey(event) {
        if (event.key === 'Escape' && this.removing === event.currentTarget.dataset.id) this.keepSpecial();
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
        this.send(`remove-${id}`, { type: 'removeRecord', kind: 'specialDay', id }, (data) => !(data.center?.specialDays ?? []).some((x) => x.id === id), () => {});
    }

    // ---------- shared ----------

    /** aria-invalid for each field with something to fix. */
    get invalid() {
        return Object.fromEntries(Object.keys(this.errors).map((k) => [k, 'true']));
    }

    /**
     * aria-describedby for each field: its hint, if it has one, then its error, if any (ids
     * `<field>-hint` and `<field>-error`, with `special-` before them in the special day's editor).
     * Hints and errors sit outside the label, so they describe the field rather than become part of
     * its name.
     */
    get described() {
        const at = this.isSpecial ? 'special-' : '';
        const hinted = this.isSpecial ? [] : ['timeZone', 'kvellEmail'];
        // Times and dates are Kvell's own fields (U5), which hold their hint and error themselves.
        const fields = ['name', 'openWeekdays', 'timeZone', 'kvellEmail', 'newReason', 'label', 'change', 'channels', 'defaultChannel'];
        return Object.fromEntries(fields.map((k) => {
            const ids = [hinted.includes(k) ? `${at}${k}-hint` : null, this.errors[k] ? `${at}${k}-error` : null].filter(Boolean);
            return [k, ids.join(' ') || null];
        }));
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

    /**
     * Fields changed: their errors go, so a corrected field isn't still marked wrong (S5); Save
     * checks everything again. Opening and closing times are judged together, so they go together.
     */
    clearErrors(keys) {
        if (keys.some((key) => key in this.errors)) this.errors = Object.fromEntries(Object.entries(this.errors).filter(([key]) => !keys.includes(key)));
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
        // The first field to fix takes focus, so a keyboard or screen reader user lands on it (or
        // on the message itself, when it is about no one field).
        this.focusAfter = '[aria-invalid="true"], [data-invalid="true"], .focus-error';
        return true;
    }

    /**
     * Ask the app to save, with a token of its own. The section stays marked unsaved, its draft
     * kept, until the answer to that token comes (see `saved`): when it says yes and the records
     * `matches`, `done` runs (by default: the mark clears, unless the draft changed since); otherwise
     * `failed`, if given. While a save waits for its answer, the same Save sends nothing more, so a
     * second press can't make a second record.
     */
    send(key, change, matches, done, failed) {
        if (this.isSaving(key)) {
            this.status = 'Still saving…';
            return;
        }
        const drafts = { center: 'centerDraft', words: 'wordsDraft', reasons: 'reasonsDraft', channels: 'channelsDraft' };
        const draft = this[drafts[key]];
        const finish = done ?? (() => {
            if (this[drafts[key]] === draft) this.dirty = { ...this.dirty, [key]: false };
        });
        const token = `setup-${++tokens}`;
        this.pending = { ...this.pending, [key]: { token, change, matches, done: finish, failed } };
        this.errors = {};
        this.status = 'Saving…';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { ...change, token } } }));
    }

    renderedCallback() {
        // The time zone list shows the value being edited, however the options were drawn.
        const zone = this.template.querySelector('select[data-field="timeZone"]');
        if (zone && zone.value !== zone.dataset.value) zone.value = zone.dataset.value;
        if (!this.focusAfter) return;
        const target = this.template.querySelector(this.focusAfter);
        this.focusAfter = null;
        if (target) target.focus();
    }
}
