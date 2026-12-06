import { LightningElement, api } from 'lwc';
import { checkTimes, toMinutes, weekdayOf } from 'c/coverageRules';
import { DEFAULT_WORDS, word, Word, aWord } from 'c/kvellWords';
import { NO_NAME, clock } from 'c/kvellGrid';
import { ALL_CHANNELS, BUILT_CHANNELS, CHANNEL_NAMES } from 'c/kvellMessages';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WORD_MAX = 40; // a word longer than this breaks headings and buttons
const REASON_MAX = 80; // an absence's Reason__c holds 80 characters
const LABEL_MAX = 80; // a special day's Name holds 80 characters
const byName = new Intl.Collator('en', { numeric: true }).compare;
const NOT_SAVED = 'Not saved yet. If Salesforce said no, its message is above; your changes are still here to try again.';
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

const ALL_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
const WEEKDAYS_DEFAULT = [1, 2, 3, 4, 5];

/** The center's open weekdays, Monday (1) to Sunday (7); no days set reads as Monday to Friday (R2). */
function openWeekdaysOf(center) {
    return [...(center?.openWeekdays ?? WEEKDAYS_DEFAULT)].filter((n) => ALL_WEEKDAYS.includes(n));
}

/** The object without one key. */
const named = (x) => x.label?.trim() || 'another special day';
const sentence = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}: a special day must change something.`;

/** "Snow already closes", or "Snow and Early close already close": the special days named, with the verb to match. */
function already(days, one, many) {
    const names = days.map(named);
    return names.length === 1 ? `${names[0]} already ${one}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} already ${many}`;
}

function without(object, key) {
    const left = { ...object };
    delete left[key];
    return left;
}

const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (list) => [...list].sort();

/** What a special day's editor holds, to tell whether anything was changed since it opened. */
const snapshot = (d) => JSON.stringify([d.date, d.label, d.closed, d.openTime, d.closeTime, sorted(d.roomIds)]);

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

/** A date as Kvell writes it everywhere ("Mon, Dec 7"), with the year only when it isn't this year's (U11). */
function shortDate(date, today) {
    const year = typeof today === 'string' && today.slice(0, 4) === date.slice(0, 4) ? undefined : 'numeric';
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year }).format(new Date(`${date}T00:00:00Z`));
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
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error }, the
 * answer to a change sent with a token.
 * Events: `save` { change } with { type: 'saveRecord', kind: 'center' | 'specialDay', record, token }
 * or { type: 'removeRecord', kind: 'specialDay', id, token }; each is answered through `saved`.
 */
export default class KvellSetup extends LightningElement {
    @api today;
    section = 'center';
    centerDraft = { name: '', openTime: '', closeTime: '', openWeekdays: [], timeZone: '' };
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
                timeZone: center.timeZone ?? ''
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
            this.refused = { ...this.refused, [key]: true };
        }
        // "Saved." only once nothing is refused and still unsaved, and nothing else is waiting.
        if (Object.keys(this.refused).some((k) => this.stillRefused(k))) this.status = NOT_SAVED;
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
            { key: 'import', label: 'Import from a spreadsheet' }
        ].map((s) => {
            const current = s.key === this.section;
            return {
                ...s,
                className: `section kv-focus${current ? ' kv-selected' : ''}`,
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
        if (key === 'words') this.askingDefaults = false;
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
        if (this.refuse(errors)) return;
        // Saved by its full name, as the browser spells it ("america/new_york" becomes "America/New_York").
        const record = { name, openTime: d.openTime, closeTime: d.closeTime, openWeekdays: d.openWeekdays, timeZone };
        if (this.centerId) record.id = this.centerId;
        this.send('center', { type: 'saveRecord', kind: 'center', record }, (data) => {
            const c = data.center ?? {};
            return (c.name ?? '') === name && c.openTime === d.openTime && c.closeTime === d.closeTime && c.timeZone === timeZone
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
        this.wordsDraft = { ...this.wordsDraft, [event.target.dataset.key]: event.target.value };
        this.markDirty('words');
        this.clearErrors([event.target.dataset.key]);
    }

    defaultWords() {
        this.askingDefaults = false;
        this.focusAfter = '[data-action="default-words"]';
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
            return {
                id: d.id,
                date: isDate(d.date) ? shortDate(d.date, this.today) : d.date || 'No date',
                label,
                change: this.changeWords(d),
                rooms: (d.roomIds ?? []).length ? d.roomIds.map((id) => this.roomName(id)).join(', ') : 'Whole center',
                past: Boolean(this.today && isDate(d.date) && d.date < this.today),
                className: editing ? 'kv-selected' : '',
                editLabel: `Change ${label}`,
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
        return this.special?.id ? `Change ${this.special.original}` : 'Add special day';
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

    /** The chosen rooms that are no longer in use, or no longer there. */
    unusableRooms(d) {
        const rooms = this.roomsById;
        return d.roomIds.filter((id) => !rooms.has(id) || rooms.get(id).active === false);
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

    addSpecial() {
        this.openEditor({ date: '', label: '', closed: true, openTime: '', closeTime: '', roomIds: [] });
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
            roomIds: [...(d.roomIds ?? [])]
        });
    }

    editSpecialField(event) {
        const { special } = event.target.dataset;
        this.special = { ...this.special, [special]: event.target.value };
        // Times are judged together and with what the day changes; the date also decides what it changes.
        this.clearErrors(TIMES.includes(special) ? [...TIMES, 'change'] : special === 'date' ? ['date', 'change'] : [special]);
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
        const errors = {};
        const label = d.label.trim();
        const dateProblem = isDate(d.date) ? this.beforeHeld(d.date) ?? this.alreadyClosed(d) : 'Choose a date.';
        if (dateProblem) errors.date = dateProblem;
        if (!label) errors.label = 'Give it a name, such as Staff training.';
        else if (label.length > LABEL_MAX) errors.label = `Use ${LABEL_MAX} characters or fewer.`;
        if (!d.closed) Object.assign(errors, this.specialTimeProblems(d));
        // Times that are fine on their own may still change nothing, given the other special days that date.
        if (!d.closed && !Object.keys(errors).length) {
            const same = this.alreadyShortened(d);
            if (same) errors.change = same;
        }
        // The rules treat a special day for a room no longer in use as a problem (R12), so it isn't saved.
        const unusable = this.unusableRooms(d).map((id) => this.roomName(id));
        if (unusable.length === 1) errors.rooms = `${unusable[0]} is no longer in use: untick it to save.`;
        else if (unusable.length) errors.rooms = `${unusable.join(', ')} are no longer in use: untick them to save.`;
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
        // The editor stays open until the special day is in the records, so a refused save loses nothing.
        const before = new Set(this.specialDays.map((x) => x.id));
        const isNew = (x) => (d.id ? x.id === d.id : !before.has(x.id)) && x.date === record.date && (x.label ?? '').trim() === label;
        const found = (data) => (data.center?.specialDays ?? []).find((x) => isNew(x)
            && Boolean(x.closed) === record.closed
            && (x.openTime ?? null) === record.openTime
            && (x.closeTime ?? null) === record.closeTime
            && sameList(sorted(x.roomIds ?? []), sorted(record.roomIds)));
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
        return [...this.specialDays, ...waiting].filter((x) => x.id !== d.id && x.date === d.date);
    }

    /**
     * SETUP-13: the records hold every special day from the first date held onward, however far
     * ahead, but none before it. One dated earlier couldn't be checked against the others, nor seen
     * once saved, so it isn't saved.
     */
    beforeHeld(date) {
        const from = this.source.range?.from;
        if (!isDate(from) || date >= from) return null;
        return `Kvell holds special days from ${longDate(from)} on: choose that date or a later one.`;
    }

    /**
     * D51: a special day must change something, so not one on a day the center is already closed:
     * a weekday it never opens, or a date the other special days, between them, already close for
     * these rooms (for the whole center: one that closes the whole center).
     */
    alreadyClosed(d) {
        const day = weekdayOf(d.date);
        if (!openWeekdaysOf(this.source.center).includes(day)) {
            return `The center is closed on ${WEEKDAYS[day - 1]}s already: a special day must change something.`;
        }
        const others = this.otherSpecialDays(d).filter((x) => x.closed);
        const whole = others.find((x) => !(x.roomIds ?? []).length);
        if (whole) return sentence(`${named(whole)} already closes the center that day`);
        if (!d.roomIds.length) return null;
        const closing = others.filter((x) => x.roomIds.some((r) => d.roomIds.includes(r)));
        if (!d.roomIds.every((r) => closing.some((x) => x.roomIds.includes(r)))) return null;
        return sentence(`${already(closing, 'closes', 'close')} those ${word('rooms', this.words)} that day`);
    }

    /**
     * D51: a special day that only changes the hours must narrow them further than the other special
     * days on that date already do, for at least one of its rooms (for the whole center: than the
     * whole-center ones do). A room another special day already closes isn't changed either.
     */
    alreadyShortened(d) {
        const center = this.source.center ?? {};
        const usualOpen = minutesOf(center.openTime) ?? 0;
        const usualClose = minutesOf(center.closeTime) ?? 24 * 60;
        const open = d.openTime ? toMinutes(d.openTime) : usualOpen;
        const close = d.closeTime ? toMinutes(d.closeTime) : usualClose;
        const others = this.otherSpecialDays(d);
        const applies = (x, room) => !(x.roomIds ?? []).length || (room !== null && x.roomIds.includes(room));
        const used = new Set();
        for (const room of d.roomIds.length ? d.roomIds : [null]) {
            const mine = others.filter((x) => applies(x, room));
            const closing = mine.filter((x) => x.closed);
            if (closing.length) {
                closing.forEach((x) => used.add(x));
                continue;
            }
            const opens = mine.filter((x) => minutesOf(x.openTime) !== null);
            const closes = mine.filter((x) => minutesOf(x.closeTime) !== null);
            const latestOpen = Math.max(usualOpen, ...opens.map((x) => minutesOf(x.openTime)));
            const earliestClose = Math.min(usualClose, ...closes.map((x) => minutesOf(x.closeTime)));
            if (open > latestOpen || close < earliestClose) return null;
            [...opens, ...closes].forEach((x) => used.add(x));
        }
        const days = [...used];
        const verb = days.some((x) => x.closed) ? ['closes or shortens', 'close or shorten'] : ['shortens', 'shorten'];
        const what = d.roomIds.length ? `the hours of those ${word('rooms', this.words)}` : "the center's hours";
        return sentence(`${already(days, ...verb)} ${what} that day at least as much`);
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
        const hinted = this.isSpecial ? ['openTime', 'closeTime'] : ['timeZone'];
        const fields = ['name', 'openTime', 'closeTime', 'openWeekdays', 'timeZone', 'newReason', 'date', 'label', 'change', 'channels', 'defaultChannel'];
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
        this.focusAfter = '[aria-invalid="true"], .focus-error';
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
