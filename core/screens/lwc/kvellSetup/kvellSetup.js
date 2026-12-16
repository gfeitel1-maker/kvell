import { LightningElement, api } from 'lwc';
import { setupDoneOf } from 'c/kvellSetupItems';
import { specialDayDates, openWeekdays as openWeekdaysOf } from 'c/kvellRules';
import { DEFAULT_WORDS, word, Word, aWord, Plural, singularKey } from 'c/kvellWords';
import { nameOf } from 'c/coveragePlaces';
import { ALL_CHANNELS, BUILT_CHANNELS, CHANNEL_NAMES } from 'c/kvellMessages';
import { specialDayWords, specialDayDraft, timeProblem, repeats, repeatWords } from 'c/kvellCalendarRules';
import { isDate, shortDate, checkTimes } from 'c/kvellDateTime';
import { start, resume, typed, finish, answer, cancel, follow, notSaved, heldReason, isWaiting, SAVING, SAVED, NOT_SAVED_YET, keptOf, handOff, undid } from 'c/kvellAutosave';
import { NO_SESSION, arrive, say, inSlot, withAway, hearAway, failedAway, moved } from 'c/kvellEditorSession';
import { edited, hasChanges, keep, kept, letGo, sameValues } from 'c/kvellDraft';
import { NO_SAVES, send, settle, merge, aboutFor, madeBy, outcomeUnknown } from 'c/kvellSaveTracker';
import { NO_ERRORS, hasErrors, summaryWords, emailError, lengthOf } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked, escapeKeeps } from 'c/kvellAskFirst';
import { checkSpecialDay, openSpecial, finishSpecial, answerSpecial, confirmSpecial, followSpecial, sentDays, specialKey, clearsFor, takeBack, madeSpecial } from 'c/kvellSpecialDayEditor';

let locationTokens = 0; // each location added's own token, so only the answer to it says whether it was
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WORD_MAX = 40; // a word longer than this breaks headings and buttons
const REASON_MAX = 80; // an absence's Reason__c holds 80 characters
const NAME_MAX = 80; // a location's name, as a Salesforce record name holds (SHOW-178)
const KVELL_EMAIL_LENGTH = 255; // the center's Kvell_Email__c is Text(255)
// Words no screen uses yet, so Setup doesn't offer them. Time off, request and requests (U15) wait for
// the list of screens, the Time off screen and the home to take them; offered before then, renaming
// one would change nothing.
const UNUSED_WORDS = ['timeOff', 'request', 'requests'];
const LOCATION_WORDS = ['location', 'locations'];
const SHOWN_WORDS = Object.keys(DEFAULT_WORDS).filter((k) => !UNUSED_WORDS.includes(k));

// What some of Kvell's words mean, so the admin knows what they are renaming.
const WORD_HINTS = {
    rooms: 'more than one',
    teachers: 'more than one',
    reasons: 'more than one',
    float: 'a teacher who moves between rooms',
    substitute: 'a teacher called in to cover, with no usual week',
    substitutes: 'more than one',
    admin: 'someone from the office put in a room when needed, with no usual week',
    admins: 'more than one',
    usualSchedule: "a teacher's regular week",
    absent: 'as in "2 teachers absent"',
    covering: 'as in "Ana covering Pre-K"',
    under: 'as in "1 under"',
    closedDay: 'a day the center is closed',
    message: 'what Kvell drafts for a teacher about a change',
    messages: 'more than one',
    location: 'a site with its own rooms and teachers',
    locations: 'more than one',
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

/** What each section's draft is, from the records. A reasons list keeps its order, so it is held as one text. */
function storedOf(section, data) {
    const center = data?.center ?? {};
    if (section === 'center') {
        return {
            name: center.name ?? '',
            openTime: center.openTime ?? '',
            closeTime: center.closeTime ?? '',
            openWeekdays: openWeekdaysOf(center),
            timeZone: center.timeZone ?? '',
            kvellEmail: center.kvellEmail ?? ''
        };
    }
    if (section === 'words') return Object.fromEntries(Object.keys(DEFAULT_WORDS).map((k) => [k, data?.words?.[k] ?? '']));
    if (section === 'reasons') return { reasons: JSON.stringify(center.absenceReasons ?? []) };
    return { channels: [...(center.channels ?? [])], defaultChannel: center.defaultChannel ?? '' };
}

const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const SECTIONS = ['center', 'words', 'reasons', 'channels'];
const FOCUS_ERROR = '[aria-invalid="true"], [data-invalid="true"], .focus-error';
// Fields judged together: a change to one clears the others' errors too.
const GROUPS = {
    center: [['openTime', 'closeTime']],
    channels: [['channels', 'defaultChannel']]
};
const reasonsOf = (draft) => JSON.parse(draft?.reasons ?? '[]');

/**
 * The Setup screen (spec section 5.8): the center's details, its own words (D3, D48), absence
 * reasons and special days (D51). Sections are listed on the left and the chosen one's form sits
 * beside it, like the home's inbox (D68, D72); the chosen section is shaded with a full outline
 * (D73). Every section saves as the admin works (D108, SHOW-134): a change is sent when the admin
 * finishes it (leaves a box, ticks or picks something, presses Enter), as the one change its Save
 * used to send, with a token of its own (kvellAutosave). What can't be saved yet stays, its errors
 * shown, marked "Not saved yet" in the list of sections and beside Cancel, and is kept while the
 * admin is away (kvellDraft). Removing a special day or a reason still asks first (SHOW-135).
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error }, the
 * answer to a change sent with a token.
 * Events: `save` { change } with { type: 'saveRecord', kind: 'center' | 'specialDay', record, token }
 * or { type: 'removeRecord', kind: 'specialDay', id, token }; each is answered through `saved`.
 */
export default class KvellSetup extends LightningElement {
    @api today;
    @api from = ''; // SETUP-109: the first day of a new school year being prepared (the frame holds it), or ''
    @api history; // Setup's History section's entries, from whatever holds the records (R16, D151)
    @api locations = []; // every location the admin can open: [{ id, name, limited (kept to the people chosen) }]
    @api fileWork; // the Kvell file being saved or opened (kvellFilePanel)
    @api access; // who can open this one (kvellWhoOpens)
    newLocation = null; // Add a location: the name being typed, or null while it isn't open
    locationError = '';
    locationToken = null; // the one sent, waiting for its answer
    locationSent = ''; // ... and its name
    section = 'center';
    newReason = '';
    newReasonTaken = false; // the new reason kept from before was taken back
    addErrors = {}; // the new reason's own error (it isn't part of the list until added)
    removing = NOT_ASKING; // the special day or reason asking "Remove it?" (kvellAskFirst)
    askingDefaults = false; // "Back to Kvell's words" asking before it empties every box
    focusAfter = null; // a selector to focus once the screen has re-rendered
    editorFocus = null; // 'first' or 'error': where focus goes in the special-day editor once drawn
    unknownWeekdays = false; // the records held a weekday Kvell can't read; saving drops it
    resumeLater = []; // sections whose kept draft came back, finished once the screen is in the page
    source;
    _saved;

    // The editor session (kvellEditorSession): each section's editor and the special day's, each in
    // its slot; the removals and the saves of special-day editors since closed (`saves`); and the one
    // status line, which never says "Saved." while a save waits or one isn't saved and isn't dealt
    // with (SHOW-134). The fields below are read from it and set through it; the editors are the
    // screen's, the session's copy drawn from them at every change.
    session = { ...NO_SESSION, slots: { special: { key: '', editing: null } } };
    _edits = {};
    _special = null;

    /** Each section's editor (kvellAutosave): center, words, reasons, channels. */
    get edits() {
        return this._edits;
    }
    set edits(value) {
        this._edits = value;
        this.syncSession();
    }

    /** The special day's editor (kvellAutosave), or null. */
    get special() {
        return this._special;
    }
    set special(st) {
        this._special = st;
        this.syncSession();
    }

    /** Removals sent and not yet answered, and saves of special-day editors since closed. */
    get saves() {
        return this.session.away;
    }
    set saves(value) {
        this.session = withAway(this.session, value);
    }

    /** The one status line. */
    get status() {
        return this.session.status;
    }
    set status(words) {
        this.session = say(this.session, words);
        this.holdSaved();
    }

    /**
     * "Saved." never stands while a section or the special day holds a change that can't be saved
     * yet (its error shown, "Not saved yet" beside it): the line says "Not saved yet" too (SHOW-134).
     */
    holdSaved() {
        if (this.session.status !== SAVED) return;
        const held = [...Object.values(this._edits), this._special].some((st) => notSaved(st) && heldReason(st));
        if (held) this.session = say(this.session, NOT_SAVED_YET);
    }

    /** The editors into the session, each under the key its drafts and saves are kept by. */
    syncSession() {
        let s = this.session;
        for (const [key, st] of Object.entries(this._edits)) {
            s = inSlot(s, `section:${key}`, (v) => ({ ...v, key: st ? `setup:${key}` : '', editing: st ?? null }));
        }
        const sp = this._special;
        this.session = inSlot(s, 'special', (v) => ({ ...v, key: sp ? specialKey(sp.ed.draft) : '', editing: sp }));
    }

    @api
    get data() {
        return this.source;
    }
    set data(value) {
        this.source = value;
        this.takeRecords();
    }

    /**
     * Each section's draft follows the records (SHOW-134): fields not typed in show what they hold,
     * typed ones stay and a change made elsewhere is said. A section first drawn takes back a draft
     * kept from before (the admin left with it not saved).
     */
    takeRecords() {
        const value = this.source;
        const center = value?.center ?? {};
        this.unknownWeekdays = openWeekdaysOf(center).length !== (center.openWeekdays ?? WEEKDAYS_DEFAULT).length;
        const edits = { ...this.edits };
        for (const key of this.keys) {
            const stored = storedOf(key, value);
            if (edits[key]) {
                const st = follow(edits[key], stored, this.sectionLabel(key));
                if (st.status !== edits[key].status) this.status = st.status;
                edits[key] = st;
                continue;
            }
            const back = kept(`setup:${key}`);
            if (back) {
                letGo(`setup:${key}`); // held here now; kept again on leaving, so an older one never comes back
                edits[key] = follow(resume(back), stored, this.sectionLabel(key));
                this.resumeLater = [...this.resumeLater, key];
            } else {
                edits[key] = start(stored);
            }
        }
        this.edits = edits;
        if (this.special) this.special = followSpecial(this.special, value);
        this.sendAdopted();
        if (!this.newReasonTaken) {
            this.newReasonTaken = true;
            this.newReason = kept('setup:newReason')?.draft?.text ?? '';
        }
    }

    /** The section to open on, when another screen asks for one (Today's "Set up Kvell", SETUP-105). */
    @api
    get startSection() {
        return this.section;
    }
    set startSection(value) {
        if (!value || value === this.section || ![...SECTIONS, 'special', 'import', 'newYear', 'file', 'firstSetup', 'history'].includes(value)) return;
        // As choosing a section does: what can be saved in the one open is, the rest kept (SHOW-134).
        if (SECTIONS.includes(this.section) && heldReason(this.edits[this.section]) !== 'refused') this.finishSection(this.section);
        this.section = value;
    }

    sectionLabel(key) {
        return { center: 'The center', words: 'The list of words', reasons: `The list of ${word('reasons', this.words)}`, channels: `The list of ${word('message', this.words)} settings` }[key];
    }

    /**
     * The answer to a change sent with a token: { token, ok, error }, given once that change and its
     * reload are done. Only the answer to a save's own token settles it, never records that arrive
     * for another change: saved when the answer is yes and the reloaded records hold it; otherwise
     * not (Salesforce may have refused it), and what was typed stays, "Not saved yet", to try again.
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (undid(value) && this.status === SAVED) this.status = ''; // SHOW-134: an Undo makes "Saved." stale
        if (!value?.token) return;
        if (value.token === this.locationToken) {
            this.locationToken = null;
            this.status = outcomeUnknown(value.error)
                ? `${this.locationSent} may not have been added. Please check the list above before trying again.`
                : `${this.locationSent} wasn't added.`;
            return;
        }
        const records = this.source ?? {};
        for (const key of this.keys) {
            const st = this.edits[key];
            const about = aboutFor(st?.saves, value);
            if (!about) continue;
            const confirmed = value.ok && !about.matches(records) ? { ...value, ok: false, error: "Salesforce didn't confirm it" } : value;
            const stored = storedOf(key, records);
            // Refused (perhaps over someone else's change): the fields not typed take what the records
            // hold now, so Try again never writes back old values (D93).
            const out = answer(st, confirmed, stored);
            let next = out.settled.ok ? follow(out.st, stored, this.sectionLabel(key)) : out.st;
            // Saved with nothing typed since: the form shows the records as they now hold it.
            if (out.settled.ok && !hasChanges(next.ed)) next = { ...next, ed: edited(stored) };
            this.edits = { ...this.edits, [key]: next };
            if (out.settled.again) this.finishSection(key);
            this.status = this.edits[key].status === SAVING ? SAVING : out.st.status;
            return;
        }
        if (this.special) {
            const out = answerSpecial(this.special, value, records);
            if (out.settled) {
                this.special = followSpecial(out.st, records);
                this.status = out.st.status;
                if (out.settled.again) this.finishSpecialNow(false);
                return;
            }
        }
        // A special day's save from an editor since closed is still answered here (SHOW-134): "Saved.",
        // or not saved, its draft kept as typed to open again.
        const away = aboutFor(this.saves, value);
        if (away?.specialDay) {
            const out = hearAway(this.session, confirmSpecial(away, value, records));
            this.session = out.session;
            this.holdSaved();
            if (out.kept) keep(away.key, out.kept);
            if (out.settled.ok && out.settled.isNew) this.rekeyMade(out.settled, records);
            // A change finished after it, kept when the editor closed, goes now (SHOW-134).
            if (out.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
            return;
        }
        const { saves, settled } = settle(this.saves, value);
        if (!settled) return;
        this.saves = saves;
        if (settled.remove) {
            const gone = !(records.center?.specialDays ?? []).some((x) => x.id === settled.remove);
            this.status = settled.ok && gone ? SAVED : `${settled.name} wasn't removed.`;
        } else {
            this.status = settled.ok ? SAVED : `${settled.name} wasn't saved.`;
        }
    }

    /**
     * A new special day made after its editor closed, with a change kept after it: that draft now
     * belongs to the day made, so opening the day brings it back (never added twice).
     */
    rekeyMade(settled, records) {
        const later = kept(settled.key);
        if (!later) return;
        const record = specialDayRecordOf(settled.draft);
        const made = madeBy(records.center?.specialDays, settled.known, (x) => x.date === record.date && (x.label ?? '').trim() === record.label);
        if (!made) return;
        letGo(settled.key);
        const stored = specialDayDraft(made);
        keep(specialKey(stored), { draft: { ...later.draft, id: made.id, original: stored.original }, baseline: stored });
        // Its words on the line ("Your last change … isn't saved yet") follow it, so opening the day made ends them.
        this.session = moved(this.session, settled.key, specialKey(stored));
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

    /** A section's draft (or the records' before its editor exists). */
    draftOf(key) {
        return this.edits[key]?.ed?.draft ?? storedOf(key, this.source);
    }

    get centerDraft() {
        return this.draftOf('center');
    }

    get wordsDraft() {
        return this.draftOf('words');
    }

    get channelsDraft() {
        return this.draftOf('channels');
    }

    get reasonsDraft() {
        return reasonsOf(this.draftOf('reasons')).map((text, i) => ({ key: `reason-${i}`, text }));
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
            // SETUP-100: only where there are several to keep apart, or the one isn't every admin's.
            ...(this.hasWhoOpens ? [{ key: 'whoOpens', label: `Who can open this ${word('location', this.words)}` }] : []),
            { key: 'import', label: 'Import from a spreadsheet', short: 'Import' },
            // SETUP-109 (D153): next year prepared ahead of time, from a chosen first day.
            { key: 'newYear', label: 'New school year', short: 'New year' },
            { key: 'file', label: 'Back up or move', short: 'Back up' },
            // SETUP-107 (D155): First setup, once an item of it is marked done on Today (or while it is open).
            ...(this.hasFirstSetup ? [{ key: 'firstSetup', label: 'First setup' }] : []),
            // D151: History, moved here from the list of screens, last.
            { key: 'history', label: 'History' }
        ].map((s) => {
            const current = s.key === this.section;
            // "Not saved yet" only for changes held unsent: they can't be saved yet, or were refused (SHOW-134).
            const held = s.key === 'special' ? heldReason(this.special) : heldReason(this.edits[s.key]);
            return {
                ...s,
                className: `section kv-focus${current ? ' kv-selected' : ''}`,
                // A long name gives way to its short one in the narrow row (U15).
                nameClass: s.short ? 'section-name section-name_long' : 'section-name',
                current: current ? 'true' : null,
                unsaved: held ? NOT_SAVED_YET : ''
            };
        });
    }

    /** The sections whose drafts this screen holds. */
    get keys() {
        return SECTIONS;
    }

    get isCenter() {
        return this.section === 'center';
    }

    /** D151: History, Setup's last section (HIST-12). */
    get isHistory() {
        return this.section === 'history';
    }

    /** The form is put out of sight, not taken away, while History shows: the import in it may still be saving (SHOW-35). */
    get formClass() {
        return `form kv-card kv-surface${this.isHistory ? ' form_away' : ''}`;
    }

    /** History needs a day's entries: passed on to the frame as asked (R16). */
    passNeedHistory(event) {
        this.dispatchEvent(new CustomEvent('needhistory', { detail: event.detail }));
    }

    /** SETUP-107 (D155): First setup is a section once an item of it is marked done; it stays while open. */
    get hasFirstSetup() {
        return setupDoneOf(this.data).length > 0 || this.section === 'firstSetup';
    }

    get isFirstSetup() {
        return this.section === 'firstSetup';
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

    get hasLocations() {
        return (this.locations ?? []).length > 1;
    }

    /** Once open it stays, though the only location has just been opened to every admin there. */
    get hasWhoOpens() {
        return this.hasLocations || this.section === 'whoOpens' || Boolean(this.locations?.[0]?.limited);
    }

    get isWhoOpens() {
        return this.section === 'whoOpens';
    }

    passNeedAccess() {
        this.dispatchEvent(new CustomEvent('needaccess'));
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

    get isFile() {
        return this.section === 'file';
    }

    get isNewYear() {
        return this.section === 'newYear';
    }

    /** SETUP-109: the first day chosen, or none: the frame holds it, for the import and Teachers too. */
    passNewYear(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('newyear', { detail: event.detail }));
    }

    /** SETUP-109: "Import … for it" opens the import, which then works from that day (IMPORT-39). */
    openImport() {
        this.section = 'import';
    }

    passFile(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('kvellfile', { detail: event.detail }));
    }

    /** The import's saves, and the message wording's (MSG-44), go to the frame as every Setup save does; their answers come back through `saved`. */
    passImportSave(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    /**
     * Another section: what can be saved in this one is (its change finished), the rest kept as it is
     * (SHOW-134). A refused change isn't sent again by moving on: Try again does that.
     */
    chooseSection(event) {
        if (SECTIONS.includes(this.section) && heldReason(this.edits[this.section]) !== 'refused') this.finishSection(this.section);
        this.section = event.currentTarget.dataset.section;
        this.status = '';
        this.addErrors = {};
        this.removing = NOT_ASKING;
    }

    /** Only an import still saving holds the frame (SHOW-35, IMPORT-14): nothing else ever asks before leaving. */
    @api
    isStillSaving() {
        return Boolean(this.template.querySelector('c-kvell-import')?.isStillSaving());
    }

    /**
     * Leaving: each draft not saved is kept for when the admin comes back, and every save still
     * waiting goes to the frame, which answers it (SHOW-134): nothing is lost with the screen.
     */
    disconnectedCallback() {
        let away = this.saves;
        for (const key of this.keys) {
            const st = this.edits[key];
            if (notSaved(st)) keep(`setup:${key}`, keptOf(st));
            else letGo(`setup:${key}`);
            away = merge(away, st?.saves);
        }
        if (this.special) {
            this.keepSpecial(this.special);
            away = merge(away, this.special.saves);
        }
        keep('setup:newReason', { draft: { text: this.newReason }, baseline: { text: '' } });
        handOff(away);
        this.saves = NO_SAVES;
    }

    /**
     * Back on Setup: saves handed to the frame when it last went, still waiting, come back here, so a
     * section or special day takes its own back and nothing is sent twice (SHOW-134).
     */
    connectedCallback() {
        this.takeSaves();
        // Setup may be closing in this same step, and hands over what it held only once it has gone:
        // look again then.
        Promise.resolve().then(() => this.isConnected && this.takeLate());
    }

    takeLate() {
        this.takeSaves();
        for (const key of this.keys) {
            const st = this.edits[key];
            const back = kept(`setup:${key}`);
            if (!st || !back || isWaiting(st) || hasChanges(st.ed)) continue;
            letGo(`setup:${key}`);
            this.edits = { ...this.edits, [key]: follow(resume(back), storedOf(key, this.source), this.sectionLabel(key)) };
            this.resumeLater = [...this.resumeLater, key];
        }
    }

    takeSaves() {
        this.session = arrive(this.session, (key) => key.startsWith('setup:') || key.startsWith('specialDay:'));
        const edits = { ...this.edits };
        let taken = false;
        for (const key of this.keys) {
            const back = takeBack(this.saves, `setup:${key}`, edits[key]?.ed?.baseline ?? storedOf(key, this.source));
            if (!back.st) continue;
            this.saves = back.saves;
            edits[key] = back.st;
            this.resumeLater = this.resumeLater.filter((k) => k !== key);
            taken = true;
        }
        if (taken) {
            this.edits = edits;
            this.status = SAVING;
        }
    }

    /** A special day's editor going: a draft not saved is kept, by the day it is about (SHOW-134). */
    keepSpecial(st) {
        const key = specialKey(st.ed.draft);
        if (notSaved(st)) keep(key, keptOf(st));
        else letGo(key);
    }

    /** Changes held unsent in the open section: "Not saved yet" beside Cancel, and Try again when refused. */
    get sectionUnsaved() {
        return Boolean(heldReason(this.edits[this.section]));
    }

    get sectionRefused() {
        return heldReason(this.edits[this.section]) === 'refused';
    }

    get notSavedYet() {
        return NOT_SAVED_YET;
    }

    /**
     * Cancel drops the open section's changes that weren't saved and shows what is saved again;
     * nothing is sent. Focus goes to the section's heading.
     */
    cancelSection() {
        const key = this.section;
        this.edits = { ...this.edits, [key]: cancel(this.edits[key]) };
        letGo(`setup:${key}`);
        if (key === 'words') this.askingDefaults = false;
        if (key === 'reasons') this.addErrors = {};
        this.status = 'Changes discarded.';
        this.focusAfter = '[data-heading]';
    }

    tryAgain() {
        this.finishSection(this.section, true);
    }

    // ---------- autosave ----------

    /** A section's check, run on `draft` in place of what the section holds (a change sent later). */
    checkDraft(section, draft, check) {
        const held = this.edits;
        const st = held[section];
        this.edits = { ...held, [section]: { ...st, ed: { ...st.ed, draft } } };
        try {
            return check();
        } finally {
            this.edits = held;
        }
    }

    /** One field typed in: kept in the section's draft, its errors (and its group's) gone; nothing sent. */
    typeIn(section, field, value) {
        this.edits = { ...this.edits, [section]: typed(this.edits[section], field, value, GROUPS[section] ?? []) };
    }

    /**
     * A change finished: sent when the section's draft can be saved, as the one change its Save sent;
     * otherwise its errors show where they are (focus goes to the first only when asked: Enter, Try again).
     */
    finishSection(section, focus = false) {
        const st = this.edits[section];
        if (!st) return;
        const checks = { center: () => this.checkCenter(), words: () => this.checkWords(), reasons: () => this.checkReasons(), channels: () => this.checkChannels() };
        const made = checks[section]();
        // Asked for by hand (Enter, Try again) with nothing changed, what is held is still checked, so its problems are said.
        if (focus && !hasChanges(st.ed) && hasErrors(made.errors)) {
            this.edits = { ...this.edits, [section]: { ...st, errors: made.errors } };
            this.status = '';
            this.focusAfter = FOCUS_ERROR;
            return;
        }
        const out = finish(st, {
            // Enter and Try again are presses: they also send a draft held over a refusal or a change made elsewhere.
            byHand: focus,
            // The draft given is checked (the one finished, or a change sent after it once the section
            // has gone), never one worked out before (SHOW-134).
            check: (d) => (sameValues(d, st.ed.draft) ? made : this.checkDraft(section, d, checks[section])),
            change: (record) => ({ type: 'saveRecord', kind: 'center', record }),
            // `key`: where the section's draft is kept, so a save answered after Setup has gone keeps it there.
            about: { matches: made.matches ?? (() => true), key: `setup:${section}` },
            name: this.sectionLabel(section),
            prefix: 'setup'
        });
        this.edits = { ...this.edits, [section]: out.st };
        if (out.change) {
            letGo(`setup:${section}`);
            this.status = out.st.status;
            this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
        } else if (hasErrors(out.st.errors)) {
            this.status = '';
            if (focus) this.focusAfter = FOCUS_ERROR;
        }
    }

    /** Enter in a box finishes the section's change at once, focus going to anything left to fix. */
    sectionKey(event) {
        const target = event.target;
        if (target?.classList?.contains('new-location')) return;
        if (event.key !== 'Enter' || !SECTIONS.includes(this.section) || target?.classList?.contains('new-reason') || target?.tagName === 'BUTTON') return;
        event.preventDefault();
        this.finishSection(this.section, true);
    }

    /** The open section's errors (and the new reason's, on the reasons). */
    get errors() {
        const own = SECTIONS.includes(this.section) ? this.edits[this.section]?.errors ?? NO_ERRORS : NO_ERRORS;
        return this.isReasons ? { ...own, ...this.addErrors } : own;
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

    typeCenter(event) {
        this.typeIn('center', event.target.dataset.field, event.target.value);
    }

    /** A box left, a time read or a time zone picked: the center's change is finished. */
    finishCenter(event) {
        const { field } = event.target.dataset;
        if (event.target.value !== this.centerDraft[field]) this.typeIn('center', field, event.target.value);
        this.finishSection('center');
    }

    toggleWeekday(event) {
        const day = Number(event.target.dataset.day);
        const days = new Set(this.centerDraft.openWeekdays);
        if (event.target.checked) days.add(day);
        else days.delete(day);
        this.typeIn('center', 'openWeekdays', [...days].sort((a, b) => a - b));
        this.finishSection('center');
    }

    // ---------- adding a location (SETUP-98) ----------

    get canAddLocation() {
        return Boolean(this.centerId);
    }

    get addingLocation() {
        return this.newLocation !== null;
    }

    get addLocationLabel() {
        return `Add ${aWord('location', this.words)}`;
    }

    get newLocationLabel() {
        return `Name of the new ${word('location', this.words)} (required)`;
    }

    get locationInvalid() {
        return this.locationError ? 'true' : null;
    }

    get locationDescribed() {
        return this.locationError ? 'location-error' : null;
    }

    openLocation() {
        this.newLocation = '';
        this.focusAfter = '.new-location';
    }

    closeLocation() {
        this.newLocation = null;
        this.locationError = '';
        this.focusAfter = '[data-action="open-location"]';
    }

    typeLocation(event) {
        this.newLocation = event.target.value;
        this.locationError = '';
    }

    locationKey(event) {
        if (event.key === 'Enter') {
            event.preventDefault();
            this.addLocation();
        } else if (event.key === 'Escape') {
            event.stopPropagation();
            this.closeLocation();
        }
    }

    /** Another location than the one shown has this name already. */
    isLocation(name) {
        return (this.locations ?? []).some((l) => l.id !== this.centerId && sameName(l.name, name));
    }

    alreadyCalled(name) {
        return `There is already ${aWord('location', this.words)} called ${name}.`;
    }

    /** Added by its name alone: whatever holds the records makes it and shows it. */
    addLocation() {
        if (this.locationToken) return;
        const name = this.newLocation.trim();
        const taken = this.isLocation(name) || sameName(this.source?.center?.name, name);
        const long = lengthOf(name) > NAME_MAX;
        if (!name || taken || long) {
            this.locationError = !name ? `Give the ${word('location', this.words)} a name.` : long ? `Use ${NAME_MAX} characters or fewer.` : this.alreadyCalled(name);
            this.focusAfter = '.new-location';
            return;
        }
        this.locationToken = `location-${++locationTokens}`;
        this.locationSent = name;
        this.status = SAVING;
        this.dispatchEvent(new CustomEvent('addlocation', { detail: { name, token: this.locationToken } }));
    }

    checkCenter() {
        const d = this.centerDraft;
        const errors = {};
        const name = d.name.trim();
        const typedZone = d.timeZone.trim();
        const timeZone = canonicalTimeZone(typedZone);
        if (!name) errors.name = 'Give the center a name.';
        else if (lengthOf(name) > NAME_MAX) errors.name = `Use ${NAME_MAX} characters or fewer.`;
        // Two of one name couldn't be told apart; one named so already never blocks the section.
        else if (!sameName(this.source?.center?.name, name) && this.isLocation(name)) errors.name = this.alreadyCalled(name);
        const openProblem = timeProblem(d.openTime);
        const closeProblem = timeProblem(d.closeTime);
        if (openProblem) errors.openTime = openProblem;
        if (closeProblem) errors.closeTime = closeProblem;
        if (!openProblem && !closeProblem && checkTimes(d.openTime, d.closeTime)) errors.closeTime = 'Closing must be after opening.';
        if (!d.openWeekdays.length) errors.openWeekdays = 'Choose at least one day the center is open.';
        // Chosen from a list, so only a value the records already held can be wrong.
        if (!typedZone) errors.timeZone = "Choose the center's time zone.";
        // One the browser doesn't know, or a short form: a short form such as EST stands for a place without daylight saving: "today" would be an hour off half the year.
        // So does a fixed offset such as Etc/GMT+5, though it has a slash (Etc/UTC is UTC, and fine).
        else if (!timeZone || (!typedZone.includes('/') && timeZone !== 'UTC') || timeZone.startsWith('Etc/')) errors.timeZone = 'Choose a time zone from the list.';
        // Kvell's own email address (ACCESS-36): optional, since it exists only once someone makes it in
        // Salesforce; when typed, it must look like an address, or forwarding to it would go nowhere.
        const kvellEmail = (d.kvellEmail ?? '').trim();
        // Kvell_Email__c is Text(255); the address is checked as a teacher's is (one rule, one wording).
        // One already held is left alone, so an address saved under an older check never blocks the section.
        const held = (this.source?.center?.kvellEmail ?? '').trim();
        if (kvellEmail !== held && emailError(kvellEmail, KVELL_EMAIL_LENGTH)) errors.kvellEmail = emailError(kvellEmail, KVELL_EMAIL_LENGTH);
        if (hasErrors(errors)) return { errors, record: null };
        // Saved by its full name, as the browser spells it ("america/new_york" becomes "America/New_York").
        const record = { name, openTime: d.openTime, closeTime: d.closeTime, openWeekdays: d.openWeekdays, timeZone };
        // Sent when typed, or to clear one held; a center that never had one sends nothing for it.
        if (kvellEmail || this.source?.center?.kvellEmail) record.kvellEmail = kvellEmail;
        if (this.centerId) record.id = this.centerId;
        const matches = (data) => {
            const c = data.center ?? {};
            return (c.name ?? '') === name && c.openTime === d.openTime && c.closeTime === d.closeTime && c.timeZone === timeZone && (c.kvellEmail ?? '') === kvellEmail
                && sameList(openWeekdaysOf(c).sort((a, b) => a - b), d.openWeekdays);
        };
        return { errors: NO_ERRORS, record, matches };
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

    /**
     * A plural box left blank while its singular is renamed: the screens use a plural made from the
     * center's singular (kvellWords' one plural rule), so the hint says which. Only
     * said, never saved: the box stays blank.
     */
    madePlural(key, value) {
        const one = singularKey(key);
        if (!one || value.trim()) return '';
        const made = word(key, this.wordsDraft);
        return made === DEFAULT_WORDS[key] ? '' : `Shown as "${made}"`;
    }

    get wordRows() {
        // A center with one location never meets the word for it (SHOW-136).
        return SHOWN_WORDS.filter((key) => this.hasLocations || !LOCATION_WORDS.includes(key)).map((key) => {
            const value = this.wordsDraft[key] ?? '';
            // Marked when the center's word is in use, so the admin sees at a glance what differs from Kvell's.
            const changed = Boolean(value.trim()) && value.trim() !== DEFAULT_WORDS[key];
            // What the word means, where its label alone doesn't say, and the plural made for a blank box.
            const meaning = WORD_HINTS[key] ? WORD_HINTS[key].charAt(0).toUpperCase() + WORD_HINTS[key].slice(1) : '';
            const hint = [meaning, this.madePlural(key, value)].filter(Boolean).join('. ');
            return {
                key,
                label: DEFAULT_WORDS[key].charAt(0).toUpperCase() + DEFAULT_WORDS[key].slice(1),
                hint,
                inputId: `${key}-word`,
                hintId: `${key}-hint`,
                changed,
                changedId: `${key}-changed`,
                errorId: `${key}-error`,
                describedBy: [changed ? `${key}-changed` : null, hint ? `${key}-hint` : null, this.errors[key] ? `${key}-error` : null].filter(Boolean).join(' '),
                value,
                error: this.errors[key] ?? '',
                invalid: this.errors[key] ? 'true' : null
            };
        });
    }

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

    /** "Back to Kvell's words" asks first, since it empties every box the center filled in; Undo brings them back. */
    get defaultsQuestion() {
        const n = this.changedWordCount;
        return `Replace your ${n === 1 ? 'word' : `${n} words`} with Kvell's?`;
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
        if (escapeKeeps(event)) this.keepWords();
    }

    typeWord(event) {
        this.typeIn('words', event.target.dataset.key, event.target.value);
    }

    finishWord(event) {
        const { key } = event.target.dataset;
        if (event.target.value !== (this.wordsDraft[key] ?? '')) this.typeIn('words', key, event.target.value);
        this.finishSection('words');
    }

    /** Every box back to Kvell's word, saved as one change; the frame's Undo puts the center's words back (U22, SHOW-134). */
    defaultWords() {
        this.askingDefaults = false;
        const st = this.edits.words;
        const blank = Object.fromEntries(Object.keys(st.ed.draft).map((k) => [k, '']));
        this.edits = { ...this.edits, words: { ...st, ed: { ...st.ed, draft: blank }, errors: NO_ERRORS } };
        this.focusAfter = '[data-heading]';
        this.finishSection('words');
    }

    /** Words are saved on the center, so it must exist first (SETUP-4). */
    needsCenter() {
        return this.centerId ? null : { errors: { center: "Save the center's details first." }, record: null };
    }

    checkWords() {
        const missing = this.needsCenter();
        if (missing) return missing;
        const errors = {};
        const words = {};
        for (const key of Object.keys(DEFAULT_WORDS)) {
            const value = (this.wordsDraft[key] ?? '').trim();
            if (lengthOf(value) > WORD_MAX) errors[key] = `Use ${WORD_MAX} characters or fewer.`;
            else if (value && value !== DEFAULT_WORDS[key]) words[key] = value;
        }
        if (hasErrors(errors)) return { errors, record: null };
        const matches = (data) => Object.keys(DEFAULT_WORDS).every((key) => {
            const now = typeof data.words?.[key] === 'string' ? data.words[key].trim() : '';
            return (now === DEFAULT_WORDS[key] ? '' : now) === (words[key] ?? '');
        });
        return { errors: NO_ERRORS, record: { id: this.centerId, words }, matches };
    }

    // ---------- absence reasons ----------

    get reasonRows() {
        const list = this.reasonsDraft;
        const last = list.length - 1;
        return list.map((r, i) => {
            const name = r.text.trim() || `${word('reason', this.words)} ${i + 1}`;
            const asking = isAsked(this.removing, r.key);
            return {
                ...r,
                label: `${Word('reason', this.words)} ${i + 1}`,
                upLabel: `Move ${name} up`,
                downLabel: `Move ${name} down`,
                removeLabel: `Remove ${name}`,
                confirmLabel: `Yes, remove ${name}`,
                asking,
                first: i === 0,
                last: i === last,
                error: this.errors[r.key] ?? '',
                errorId: `${r.key}-error`,
                describedBy: this.errors[r.key] ? `${r.key}-error` : null,
                invalid: this.errors[r.key] ? 'true' : null
            };
        });
    }

    get hasReasons() {
        return this.reasonsDraft.length > 0;
    }

    get newReasonLabel() {
        return `New ${word('reason', this.words)}`;
    }

    get addReasonLabel() {
        return `Add ${word('reason', this.words)}`;
    }

    get reasonsNote() {
        return `${Plural('absence', this.words)} already recorded won't change.`;
    }

    /** The list changed as a whole (a reason added, moved or removed). */
    setReasons(texts) {
        this.typeIn('reasons', 'reasons', JSON.stringify(texts));
    }

    typeReason(event) {
        const at = Number(event.target.dataset.key.replace('reason-', ''));
        const texts = reasonsOf(this.draftOf('reasons'));
        texts[at] = event.target.value;
        this.edits = { ...this.edits, reasons: typed(this.edits.reasons, 'reasons', JSON.stringify(texts), [[event.target.dataset.key, 'reasons']]) };
    }

    finishReason() {
        this.finishSection('reasons');
    }

    editNewReason(event) {
        this.newReason = event.target.value;
        if ('newReason' in this.addErrors) this.addErrors = {};
    }

    newReasonKey(event) {
        if (event.key === 'Enter') {
            event.preventDefault();
            this.addReason();
        }
    }

    /** Add puts the reason on the list and saves the list (SHOW-134). */
    addReason() {
        if (this.needsCenter()) {
            this.addErrors = this.needsCenter().errors;
            this.focusAfter = FOCUS_ERROR;
            return;
        }
        const text = this.newReason.trim();
        const texts = reasonsOf(this.draftOf('reasons'));
        const problem = !text
            ? `Type a ${word('reason', this.words)} to add.`
            : lengthOf(text) > REASON_MAX
                ? `Use ${REASON_MAX} characters or fewer.`
                : texts.some((r) => r.trim().toLowerCase() === text.toLowerCase())
                    ? `"${text}" is already on the list.`
                    : null;
        if (problem) {
            this.addErrors = { newReason: problem };
            this.focusAfter = FOCUS_ERROR;
            return;
        }
        this.addErrors = {};
        this.setReasons([...texts, text]);
        this.newReason = '';
        this.finishSection('reasons');
        if (this.edits.reasons.status !== SAVING) this.status = `Added ${text}, but not saved yet.`;
    }

    moveReason(event) {
        const { key, by } = event.currentTarget.dataset;
        const list = reasonsOf(this.draftOf('reasons'));
        const from = Number(key.replace('reason-', ''));
        const to = from + Number(by);
        [list[from], list[to]] = [list[to], list[from]];
        this.setReasons(list);
        this.finishSection('reasons');
        // The button may have reached the end of the list and gone disabled: keep focus on the reason's row.
        const edge = to === 0 || to === list.length - 1;
        const moved = `reason-${to}`;
        this.focusAfter = `[data-key="${moved}"]${edge ? '.reason-input' : `[data-by="${by}"]`}`;
        this.status = `${list[to].trim() || Word('reason', this.words)} is now number ${to + 1} of ${list.length}.`;
    }

    /** Removing a reason saves the list, so it asks first, on its line (SHOW-135). */
    askRemoveReason(event) {
        const { key } = event.currentTarget.dataset;
        this.removing = ask(key, 'Remove it?');
        this.focusAfter = `[data-confirm-reason="${key}"]`;
    }

    keepReason() {
        const key = this.removing?.id;
        this.removing = NOT_ASKING;
        this.focusAfter = `[data-remove-reason="${key}"]`;
    }

    removeReasonKey(event) {
        if (this.removing && escapeKeeps(event)) this.keepReason();
    }

    removeReason(event) {
        const { key } = event.currentTarget.dataset;
        this.removing = NOT_ASKING;
        const texts = reasonsOf(this.draftOf('reasons'));
        const at = Number(key.replace('reason-', ''));
        const gone = texts[at];
        texts.splice(at, 1);
        this.setReasons(texts);
        this.finishSection('reasons');
        const next = texts.length ? `reason-${Math.min(at, texts.length - 1)}` : null;
        this.focusAfter = next ? `.reason-input[data-key="${next}"]` : '.new-reason';
        if (this.edits.reasons.status !== SAVING) this.status = `Removed ${gone.trim() || word('reason', this.words)}, but not saved yet.`;
    }

    checkReasons() {
        const missing = this.needsCenter();
        if (missing) return missing;
        const errors = {};
        const seen = new Set();
        const texts = reasonsOf(this.draftOf('reasons'));
        texts.forEach((raw, i) => {
            const text = raw.trim();
            const key = `reason-${i}`;
            if (!text) errors[key] = `Name this ${word('reason', this.words)} or remove it.`;
            else if (lengthOf(text) > REASON_MAX) errors[key] = `Use ${REASON_MAX} characters or fewer.`;
            else if (seen.has(text.toLowerCase())) errors[key] = `"${text}" is on the list twice.`;
            seen.add(text.toLowerCase());
        });
        if (hasErrors(errors)) return { errors, record: null };
        const absenceReasons = texts.map((t) => t.trim());
        return { errors: NO_ERRORS, record: { id: this.centerId, absenceReasons }, matches: (data) => sameList(data.center?.absenceReasons ?? [], absenceReasons) };
    }

    // ---------- messages: the center's channels (SETUP-12, R19, D29) ----------

    get channelsTitle() {
        return `How ${word('messages', this.words)} go to ${word('teachers', this.words)}`;
    }

    get defaultChannelLabel() {
        return 'Usual way to send (required)';
    }

    get reasonsEmpty() {
        return `No ${word('reasons', this.words)} yet.`;
    }

    get channelsNote() {
        return `You review every ${word('message', this.words)} before it's sent.`;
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
                    ? 'Sent through Salesforce, which has a daily limit.'
                    : key === 'copy'
                        ? 'Copy the text and send it yourself.'
                        : 'Not set up yet'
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

    toggleChannel(event) {
        const key = event.target.dataset.channel;
        const on = new Set(this.channelsDraft.channels);
        if (event.target.checked) on.add(key);
        else on.delete(key);
        const channels = ALL_CHANNELS.filter((c) => on.has(c));
        // A default no longer chosen is cleared, so the list never shows one that can't be used.
        const defaultChannel = channels.includes(this.channelsDraft.defaultChannel) ? this.channelsDraft.defaultChannel : channels.length === 1 ? channels[0] : '';
        this.typeIn('channels', 'channels', channels);
        this.typeIn('channels', 'defaultChannel', defaultChannel);
        this.finishSection('channels');
    }

    /** The default way picked: kept as the list moves (arrow keys step through it); saved once the list is left. */
    chooseDefaultChannel(event) {
        this.typeIn('channels', 'defaultChannel', event.target.value);
    }

    leaveDefaultChannel() {
        this.finishSection('channels');
    }

    /** The time zone list left: its choice is finished (SHOW-134), not each step through it. */
    leaveTimeZone() {
        this.finishSection('center');
    }

    checkChannels() {
        const missing = this.needsCenter();
        if (missing) return missing;
        const { channels, defaultChannel } = this.channelsDraft;
        const errors = {};
        if (!channels.length) errors.channels = `Choose at least one way to send ${word('messages', this.words)}.`;
        else if (!channels.includes(defaultChannel)) errors.defaultChannel = 'Choose one of the ways ticked above.';
        if (hasErrors(errors)) return { errors, record: null };
        return {
            errors: NO_ERRORS,
            record: { id: this.centerId, channels, defaultChannel },
            matches: (data) => sameList([...(data.center?.channels ?? [])].sort(), [...channels].sort()) && data.center?.defaultChannel === defaultChannel
        };
    }

    // ---------- special days ----------

    roomName(id) {
        return nameOf((this.source.rooms ?? []).find((r) => r.id === id));
    }

    get specialRows() {
        const dateOf = (d) => d.date ?? '';
        const days = [...this.specialDays].sort((a, b) => (dateOf(a) < dateOf(b) ? 1 : dateOf(a) > dateOf(b) ? -1 : 0));
        return days.map((d) => {
            const editing = this.special?.ed?.draft?.id === d.id;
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
                asking: isAsked(this.removing, d.id),
                // SETUP-72: removing a repeat here removes every day of it, and says how many.
                ask: again ? `Remove all ${days} days? You can remove just one on the Calendar.` : 'Remove it?',
                confirmLabel: again ? `Yes, remove ${label} on all ${days} days` : `Yes, remove ${label}`
            };
        });
    }

    get addSpecialClass() {
        return `kv-button${this.hasSpecialDays || this.editing ? ' kv-button_secondary' : ''} kv-focus add-special`; // SHOW-142
    }

    get addReasonClass() {
        return `kv-button${this.reasonsDraft.length ? ' kv-button_secondary' : ''} kv-focus`; // SHOW-142
    }

    get hasSpecialDays() {
        return this.specialRows.length > 0;
    }

    get editing() {
        return Boolean(this.special);
    }

    /** What the one special-day editor shows (D109). */
    get specialDraft() {
        return this.special?.ed?.draft;
    }

    get specialErrors() {
        return this.special?.errors ?? NO_ERRORS;
    }

    get specialHeld() {
        return heldReason(this.special);
    }

    /**
     * D101: Kvell's email address is a placeholder until someone makes it: "Not set up yet." in the box,
     * and help that says only what it is for, once there is one (how to make it is in salesforce/skills/deploy-to-org, not here).
     */
    get kvellEmailHint() {
        return this.source?.center?.kvellEmail?.trim() ? 'Admins can forward time-off emails here.' : '';
    }

    get roomsLegend() {
        return Word('rooms', this.words);
    }

    /** SETUP-107: First setup's links go where each item is filled in. */
    passNavigate(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('navigate', { detail: event.detail }));
    }

    /** FILE-9: before there is a center there is nothing to back up, so Back up or move only opens a file. */
    get openOnly() {
        return !this.centerId;
    }

    /** The Calendar is where the school year is set up (D91, SETUP-50): a link, since it goes to another screen. */
    openCalendar() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'calendar' } }));
    }

    addSpecial() {
        this.openEditor(null);
    }

    editSpecial(event) {
        const id = event.currentTarget.dataset.id;
        if (this.special?.ed?.draft?.id === id) return;
        this.openEditor(this.specialDays.find((x) => x.id === id));
    }

    /**
     * Open the shared special-day editor (D109) on a day (or a new one). One open already gives way
     * without a word: what can be saved in it is, the rest kept for when it is opened again (SHOW-134).
     */
    openEditor(held) {
        this.closeSpecialEditor();
        this.removing = NOT_ASKING;
        this.editorFocus = 'first';
        // Its save still waiting from before it was closed comes back to it: never sent twice (SHOW-134).
        const fresh = specialDayDraft(held ?? null, '');
        const back = takeBack(this.saves, specialKey(fresh, ''), fresh);
        if (back.st) {
            this.saves = back.saves;
            this.special = back.st;
            this.status = SAVING;
            return;
        }
        // A new day pressed before the admin left: the day made since, never a second Add (SHOW-134).
        const made = held ? { st: null, lost: false } : madeSpecial('', this.source);
        if (made.st) {
            this.special = followSpecial(made.st, this.source);
            this.status = '';
            this.finishSpecialNow(false);
            return;
        }
        this.special = followSpecial(openSpecial(held, ''), this.source);
        this.status = made.lost ? "The new special day may not have been added. Please check before adding it again." : '';
        // A draft kept from before is checked again: its errors show, or it is sent.
        if (hasChanges(this.special.ed) && heldReason(this.special) !== 'refused') this.finishSpecialNow(false);
    }

    /** The editor goes: its change is finished, a draft that can't be saved is kept, and a save still waiting is still counted (SETUP-7). */
    closeSpecialEditor() {
        if (!this.special) return;
        if (heldReason(this.special) !== 'refused') this.finishSpecialNow(false);
        const st = this.special;
        this.keepSpecial(st);
        // Its save still waiting is still counted (SETUP-7) and still answered here.
        if (isWaiting(st)) this.saves = merge(this.saves, st.saves);
        this.special = null;
        // Refused and put away: not saved for the status line until it is opened again (SHOW-134).
        if (heldReason(st) === 'refused' && !isWaiting(st)) {
            this.session = failedAway(this.session, specialKey(st.ed.draft), `${st.ed.draft.label?.trim() || 'The special day'} wasn't saved. Open it again to finish.`);
        }
    }

    editDraft(event) {
        const { draft, clears } = event.detail;
        let st = this.special;
        for (const field of Object.keys(draft)) {
            if (draft[field] !== st.ed.draft[field]) st = typed(st, field, draft[field], [clearsFor(field)]);
        }
        this.special = { ...st, errors: Object.fromEntries(Object.entries(st.errors).filter(([k]) => !clears.includes(k))) };
    }

    finishSpecialEvent(event) {
        this.finishSpecialNow(event.detail.focus, event.detail.byHand);
    }

    /**
     * The editor's change finished: sent when it can be saved (SETUP-6), its errors shown otherwise.
     * A new day is made only by its press, Add special day (`byHand`).
     */
    /**
     * A new special day refused (or its outcome unknown) and found in the records since: adopted as
     * that day (SHOW-134); what was typed after its press is sent to it now.
     */
    sendAdopted() {
        if (!this.special?.adopted) return;
        this.special = { ...this.special, adopted: false };
        this.finishSpecialNow(false);
    }

    finishSpecialNow(focus, byHand = false) {
        if (!this.special) return;
        if (focus && !hasChanges(this.special.ed)) {
            const { errors } = checkSpecialDay(this.special.ed.draft, { data: this.source, words: this.words, sent: this.sentDays });
            if (hasErrors(errors)) {
                this.special = { ...this.special, errors };
                this.status = '';
                this.editorFocus = 'error';
                return;
            }
        }
        const out = finishSpecial(this.special, { data: this.source, words: this.words, sent: this.sentDays, byHand });
        this.special = out.st;
        if (out.change) {
            letGo(specialKey(out.st.ed.draft));
            this.status = out.st.status;
            this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
        } else if (hasErrors(out.st.errors)) {
            this.status = '';
            if (focus) this.editorFocus = 'error';
        }
    }

    /** Cancel drops what wasn't saved: a day back as saved, a new one never made closes. */
    cancelSpecial() {
        const st = cancel(this.special);
        letGo(specialKey(st.ed.draft));
        if (!st.ed.draft.id) {
            this.special = isWaiting(st) ? st : null;
            if (!this.special) this.focusAfter = '.add-special';
        } else {
            this.special = st;
            this.editorFocus = 'first';
        }
        this.status = 'Changes discarded.';
    }

    closeSpecial() {
        const id = this.special?.ed?.draft?.id;
        this.closeSpecialEditor();
        this.focusAfter = id && this.specialDays.some((x) => x.id === id) ? `[data-edit="${id}"]` : '.add-special';
    }

    get specialDays() {
        return this.source.center?.specialDays ?? [];
    }

    /**
     * The new special days sent and not in the records yet, which the editor checks against
     * (SETUP-6, SETUP-7): a day sent, its editor closed, and the same day entered again is refused
     * rather than made twice. The open editor's own are left out.
     */
    get sentDays() {
        return sentDays([this.saves], this.source);
    }

    askRemove(event) {
        const { id } = event.currentTarget.dataset;
        this.removing = ask(id, 'Remove it?');
        this.focusAfter = `[data-confirm="${id}"]`;
    }

    /** Escape on "Remove it?" keeps the special day, as Keep does. */
    removeKey(event) {
        if (isAsked(this.removing, event.currentTarget.dataset.id) && escapeKeeps(event)) this.keepSpecialDay();
    }

    keepSpecialDay() {
        const id = this.removing?.id;
        this.removing = NOT_ASKING;
        this.focusAfter = `[data-remove="${id}"]`;
    }

    /** Removed after the yes, with a token of its own (SHOW-135). */
    removeSpecial(event) {
        const { id } = event.currentTarget.dataset;
        const label = this.specialDays.find((x) => x.id === id)?.label?.trim() || 'Special day';
        this.removing = NOT_ASKING;
        if (this.special?.ed?.draft?.id === id) {
            letGo(specialKey(this.special.ed.draft));
            this.special = null;
        }
        this.focusAfter = '.add-special';
        const out = send(this.saves, { type: 'removeRecord', kind: 'specialDay', id }, { remove: id, name: label }, 'setup');
        this.saves = out.saves;
        this.status = SAVING;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    // ---------- shared ----------

    /** aria-invalid for each field with something to fix. */
    get invalid() {
        return Object.fromEntries(Object.keys(this.errors).map((k) => [k, 'true']));
    }

    /**
     * aria-describedby for each field: its hint, if it has one, then its error, if any (ids
     * `<field>-hint` and `<field>-error`).
     * Hints and errors sit outside the label, so they describe the field rather than become part of
     * its name.
     */
    get described() {
        const hinted = this.kvellEmailHint ? ['kvellEmail'] : [];
        // Times and dates are Kvell's own fields (U5), which hold their hint and error themselves.
        const fields = ['name', 'openWeekdays', 'timeZone', 'kvellEmail', 'newReason', 'channels', 'defaultChannel'];
        return Object.fromEntries(fields.map((k) => {
            const ids = [hinted.includes(k) ? `${k}-hint` : null, this.errors[k] ? `${k}-error` : null].filter(Boolean);
            return [k, ids.join(' ') || null];
        }));
    }

    get sectionTitle() {
        return this.sections.find((s) => s.key === this.section)?.label;
    }

    get hasErrors() {
        return hasErrors(this.errors);
    }

    get errorSummary() {
        return summaryWords(this.errors);
    }

    renderedCallback() {
        // A draft kept from before came back: checked again, so its errors show or it is sent (SHOW-134).
        if (this.resumeLater.length) {
            const later = this.resumeLater;
            this.resumeLater = [];
            // One refused before comes back refused: nothing is sent until it is edited or Try again.
            later.forEach((key) => heldReason(this.edits[key]) !== 'refused' && this.finishSection(key));
        }
        // The time zone list shows the value being edited, however the options were drawn.
        const zone = this.template.querySelector('select[data-field="timeZone"]');
        if (zone && zone.value !== zone.dataset.value) zone.value = zone.dataset.value;
        if (this.editorFocus) {
            this.template.querySelector('c-kvell-special-day-editor')?.focusOn(this.editorFocus);
            this.editorFocus = null;
        }
        if (!this.focusAfter) return;
        const target = this.template.querySelector(this.focusAfter);
        this.focusAfter = null;
        if (target) target.focus();
    }
}

/** Two names an admin couldn't tell apart. */
function sameName(a, b) {
    return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
}

/** A special day's draft as the record it sends (label trimmed), for finding the one it made. */
function specialDayRecordOf(draft) {
    return { date: draft.date, label: (draft.label ?? '').trim() };
}
