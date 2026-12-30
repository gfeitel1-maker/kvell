import { LightningElement, api } from 'lwc';
import { openWeekdays as openWeekdaysOf, cycleWeeks } from 'c/kvellRules';
import { DEFAULT_WORDS, word, Word, aWord, Plural, singularKey, wordsFor } from 'c/kvellWords';
import { sheetOf, hasPiece, ROLES } from 'c/kvellKinds';
import { ALL_CHANNELS, BUILT_CHANNELS, channelName, EMAIL_IN, markedNotAvailable, notAvailableLine, notAvailableNow, wayLabel } from 'c/kvellMessages';
import { PART } from 'c/kvellPart';
import { timeProblem } from 'c/kvellCalendarRules';
import { isDate, checkTimes } from 'c/kvellDateTime';
import { PAY_PERIOD_NAMES, payPeriodOf } from 'c/kvellHours';
import { start, resume, typed, finish, answer, cancel, follow, notSaved, heldReason, isWaiting, lineWords, SAVING, SAVED, NOT_SAVED_YET, keptOf, handOff, undid } from 'c/kvellAutosave';
import { NO_SESSION, arrive, say, inSlot, withAway } from 'c/kvellEditorSession';
import { edited, hasChanges, keep, kept, letGo, sameValues } from 'c/kvellDraft';
import { NO_SAVES, merge, aboutFor, outcomeUnknown } from 'c/kvellSaveTracker';
import { NO_ERRORS, hasErrors, summaryWords, emailError, lengthOf } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked, escapeKeeps } from 'c/kvellAskFirst';
import { takeBack } from 'c/kvellSpecialDayEditor';
import type { Records, Id, DateText, Room, Center } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';
import type { Sheet } from 'c/kvellKinds';
import type { Editor, Checked, Kept } from 'c/kvellAutosave';
import type { Saves, Answer, About } from 'c/kvellSaveTracker';
import type { Session } from 'c/kvellEditorSession';
import type { Asking } from 'c/kvellAskFirst';
import type { FieldErrors } from 'c/kvellFieldErrors';

let locationTokens = 0; // each location added's own token, so only the answer to it says whether it was
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// The open days' marks (D215's day marks, D227): their short names, as the usual-rooms board's.
const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WORD_MAX = 40; // a word longer than this breaks headings and buttons
const REASON_MAX = 80; // an absence's Reason__c holds 80 characters
const NAME_MAX = 80; // a location's name, as a Salesforce record name holds (SHOW-178)
const KVELL_EMAIL_LENGTH = 255; // the center's Kvell_Email__c is Text(255)
const FORM_WORDS_LENGTH = 255; // the center's Form_Words__c is Text(255)
const CONTACT_LENGTH = 255; // the center's Center_Contact__c is Text(255)
// Words no screen uses yet, so Setup doesn't offer them. Time off, request and requests (U15) wait for
// the list of screens, the Time off screen and the home to take them; offered before then, renaming
// one would change nothing. No screen says more than one center (D265); its plural is made from the word.
// Child, children, school year and school are the sheet's alone (SETUP-3).
const UNUSED_WORDS = ['timeOff', 'request', 'requests', 'centers', 'child', 'children', 'schoolYear', 'school'];
const LOCATION_WORDS = ['location', 'locations'];
// Object.keys gives DEFAULT_WORDS's own keys, each a word of Kvell's (the cast).
const SHOWN_WORDS = (Object.keys(DEFAULT_WORDS) as WordKey[]).filter((k) => !UNUSED_WORDS.includes(k));

/** The words a sheet has a use for: none for a role it hasn't, nor for a nap where there is none. */
function wordsOffered(sheet: Sheet): WordKey[] {
    const without = ROLES.filter((value) => !sheet.roles.some((r) => r.value === value)).flatMap((value) => [value, `${value}s`]);
    if (!hasPiece(sheet, 'nap')) without.push('nap');
    return SHOWN_WORDS.filter((k) => !without.includes(k));
}

/**
 * What some of Kvell's words mean, so the admin knows what they are renaming. `kvells`: the sheet's words, not
 * the center's own, as a hint says what Kvell's word is (SETUP-191).
 * Looked up only by a key of DEFAULT_WORDS (SHOWN_WORDS), never by a name every object has.
 */
function wordHints(kvells: CenterWords, sheet: Sheet): Readonly<Record<string, string>> {
    const w: (key: string) => string = (key) => word(key, kvells);
    return {
        center: `what Kvell calls your whole organization, as in "the ${w('center')} is closed"`,
        rooms: 'more than one',
        teachers: 'more than one',
        reasons: 'more than one',
        float: `${aWord('teacher', kvells)} who moves between ${w('rooms')}`,
        substitute: `${aWord('teacher', kvells)} called in to cover, with no usual week`,
        substitutes: 'more than one',
        admin: `someone from the office put in ${aWord('room', kvells)} when needed, with no usual week`,
        admins: 'more than one',
        usualSchedule: `${aWord('teacher', kvells)}'s regular week`,
        absent: `as in "2 ${w('teachers')} absent"`,
        covering: `as in "Ana covering ${sheet.examples.ageGroups[1]}"`,
        under: 'as in "1 under"',
        closedDay: `a day the ${w('center')} is closed`,
        meeting: `people out of their ${w('rooms')} together for a time`,
        message: `what Kvell drafts for ${aWord('teacher', kvells)} about a change`,
        messages: 'more than one',
        location: `a site with its own ${w('rooms')} and ${w('teachers')}`,
        locations: 'more than one',
        problem: 'something to look at'
    };
}

/**
 * The time zone's full name as the browser (and so Kvell's "today") knows it, such as
 * "America/New_York" for "america/new_york"; null when it isn't one.
 */
export function canonicalTimeZone(timeZone: string): string | null {
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
    } catch {
        return null;
    }
}

// The time zones a center is most likely in, by plain names; each stores its full name (SETUP-2).
export const PLAIN_TIME_ZONES: [string, string][] = [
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
function otherTimeZones(): string[] {
    const plain = new Set(PLAIN_TIME_ZONES.map(([value]) => value));
    const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    return all.filter((zone) => !plain.has(zone));
}

const WEEKDAYS_DEFAULT = [1, 2, 3, 4, 5];

/**
 * What the center typed as its own words, the only ones its boxes show and a save keeps (KIND-4). Records
 * built by hand (a test's) have them in `words`.
 */
const typedWords: (data: Records | null | undefined) => Readonly<Record<string, string>> | undefined = (data) => data?.ownWords ?? data?.words;

/** What each section's draft is, from the records. A reasons list keeps its order, so it is held as one text. */
function storedOf(section: SectionKey, data: Records | null | undefined): CenterValues | WordsValues | ReasonsValues | ChannelsValues {
    const center: Center = data?.center ?? {};
    if (section === 'center') {
        return {
            name: center.name ?? '',
            openTime: center.openTime ?? '',
            closeTime: center.closeTime ?? '',
            openWeekdays: openWeekdaysOf(center),
            timeZone: center.timeZone ?? '',
            kvellEmail: center.kvellEmail ?? '',
            // SETUP-183 (D197, R45): how many weeks the usual schedules repeat over; 1 is every week.
            cycleWeeks: String(cycleWeeks(center)),
            // SETUP-185 (D197, R47): the teacher form's rules: hours' notice (blank for none), its words after a refusal,
            // and whether Time off notes a room's other teacher out.
            noticeHours: center.noticeHours == null ? '' : String(center.noticeHours),
            formWords: center.formWords ?? '',
            noteRoomOut: center.noteRoomOut === true,
            centerContact: center.centerContact ?? '',
            tellTeacher: center.tellTeacher === true,
            teachersEmail: center.teachersEmail === true,
            formOn: center.formOff !== true,
            // SETUP-500 (D199): hours for payroll, off unless turned on; weekly, and breaks apart, unless chosen.
            payrollHours: Boolean(center.payrollHours),
            payPeriod: payPeriodOf(center),
            payPeriodFrom: center.payPeriodFrom ?? '',
            breaksInTotals: Boolean(center.breaksInTotals)
        };
    }
    if (section === 'words') return Object.fromEntries(Object.keys(DEFAULT_WORDS).map((k) => [k, typedWords(data)?.[k] ?? '']));
    if (section === 'reasons') return { reasons: JSON.stringify(center.absenceReasons ?? []) };
    return { channels: [...(center.channels ?? [])], defaultChannel: center.defaultChannel ?? '', drafts: !center.draftsOff, tellRoom: Boolean(center.tellRoom) };
}

const sameList: (a: unknown, b: unknown) => boolean = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const SECTIONS: SectionKey[] = ['center', 'words', 'reasons', 'channels'];
const FOCUS_ERROR = '[aria-invalid="true"], [data-invalid="true"], .focus-error';
// Fields judged together: a change to one clears the others' errors too.
// Looked up only by a section's key (typeIn), never by a name every object has.
const GROUPS: Readonly<Partial<Record<SectionKey, string[][]>>> = {
    center: [['openTime', 'closeTime']],
    channels: [['channels', 'defaultChannel']]
};
// A reasons draft holds the list as one text (storedOf, setReasons) (the cast).
const reasonsOf: (draft: { reasons?: unknown } | null | undefined) => string[] = (draft) => JSON.parse((draft?.reasons ?? '[]') as string);

/** a section whose draft this screen holds */
export type SectionKey = 'center' | 'words' | 'reasons' | 'channels';

// SHOW-760. Only settings managed by the deck can carry its unsaved marker.
// Other editors (including import) own their own save lifecycle.
type SharedSection = 'import' | 'history';
export type Section = SectionKey | 'whoOpens' | 'newYear' | SharedSection;
export type AssignmentSection = 'setup' | SharedSection;
type SetupKey = Section | AssignmentSection;
type SetupItem<K extends SetupKey> = { key: K, label: string, short?: string };
export type SetupTab<K extends SetupKey> = SetupItem<K> & {
    current: 'true' | null, unsaved: typeof NOT_SAVED_YET | ''
};

function setupTabs<K extends SetupKey>(
    items: SetupItem<K>[], selected: K, held: (K & (SectionKey | 'setup'))[]
): SetupTab<K>[] {
    return items.map(item => ({
        ...item, current: item.key === selected ? 'true' : null,
        unsaved: held.some(key => key === item.key) ? NOT_SAVED_YET : ''
    }));
}

/** All assignment departments share the same editor, optional import and history routes. */
export function assignmentSetup(center: string, canImport: boolean) {
    const items: SetupItem<AssignmentSection>[] = [{ key: 'setup', label: 'Your ' + center }];
    if (canImport) items.push({ key: 'import', label: 'Import' });
    items.push({ key: 'history', label: 'History' });
    const find = (route: string) => items.find(item => item.key === route);
    return {
        label: (route: string) => find(route)?.label,
        sections(route: string, hasDraft: boolean) {
            const selected = find(route);
            if (!selected) throw new RangeError('Unknown Setup section');
            return setupTabs(items, selected.key, hasDraft ? ['setup'] : []);
        }
    };
}

/** the center's draft (storedOf); cycleWeeks as its list holds it, noticeHours as typed; the hours for payroll settings (SETUP-500) (a draft kept from before one was asked has none: as saved) */
export type CenterValues = { name: string, openTime: string, closeTime: string, openWeekdays: number[], timeZone: string,
  kvellEmail: string, cycleWeeks?: string, noticeHours?: string, formWords?: string, noteRoomOut?: boolean,
  centerContact?: string, tellTeacher?: boolean, teachersEmail?: boolean, formOn?: boolean, payrollHours?: boolean, payPeriod?: string, payPeriodFrom?: string,
  breaksInTotals?: boolean };

/** the words' draft: each of Kvell's words (DEFAULT_WORDS) and the center's own, or '' (storedOf) */
export type WordsValues = Record<string, string>;

/** the reasons' draft: the list as one text, so it keeps its order (storedOf) */
export type ReasonsValues = { reasons: string };

/** the channels' draft (storedOf): drafts, whether Kvell drafts messages about changes (MSG-61; a draft kept from before it was asked has none: on); tellRoom, whether a cover also drafts one to the room's other teachers (MSG-500; none: off) */
export type ChannelsValues = { channels: string[], defaultChannel: string, drafts?: boolean, tellRoom?: boolean };

/** a section's check: its errors, the record it sends, and how the records show it saved */
export type Made = Checked & { errors: FieldErrors, matches?: (data: Records) => boolean };

/** a location the admin can open */
export type Location = { id: Id, name?: string, limited?: boolean };

/** each section's editor */
export type Edits = Partial<Record<SectionKey, Editor>>;

/** one of Kvell's words */
export type WordKey = keyof typeof DEFAULT_WORDS;

/** the center's errors, as its check finds them */
export type CenterErrors = Record<string, string> & { name?: string, openTime?: string, closeTime?: string, openWeekdays?: string,
  timeZone?: string, kvellEmail?: string, noticeHours?: string, formWords?: string, centerContact?: string, payPeriodFrom?: string };

/** the open section's errors, the weekdays' named (one error for the group) */
export type Errors = FieldErrors & { openWeekdays?: string };

/**
 * The Setup screen (spec section 5.8): the center's details, its own words (D3, D48) and absence
 * reasons; special days are the Calendar's alone (D264). Its sections are tabs in the frame's deck (D226, SHOW-760),
 * told to the frame by `sections` and opened by `openSection`; the chosen section takes the page, and a
 * thing chosen in it (a reason) opens in the side panel beside it (SHOW-761), as
 * Messages' wording does (kvellMessageWording). Every section saves as the admin works (D108, SHOW-134): a change is sent when the admin
 * finishes it (leaves a box, ticks or picks something, presses Enter), as the one change its Save
 * used to send, with a token of its own (kvellAutosave). What can't be saved yet stays, its errors
 * shown, marked "Not saved yet" on its tab and beside Cancel, and is kept while the
 * admin is away (kvellDraft). Removing a reason still asks first (SHOW-135).
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error }, the
 * answer to a change sent with a token.
 * Events: `sections` { sections } (each section's key, label, short name, whether it is shown and
 * "Not saved yet"), and `save` { change } with { type: 'saveRecord', kind: 'center', record, token }; each is
 * answered through `saved`.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellSetup extends LightningElement {
    @api assignmentSection?: AssignmentSection;
    @api assignmentPeriod = '';
    @api breakIndex = 0;
    assignmentDraft?: CenterValues;
    assignmentBreak?: number;

    /** Restore a rejected department edit without resending. */
    @api
    restoreSettings({ name, start, end, breaks }: { name: string, start: string, end: string, breaks: number }) {
        this.assignmentDraft = { ...this.centerDraft, name, openTime: start, closeTime: end };
        this.assignmentBreak = breaks;
    }

    get assignmentSubpage() {
        return this.assignmentSection && this.assignmentSection !== 'setup';
    }

    get breakOptions() {
        return [0, 15, 30, 45, 60].map((minutes, value) => ({
            value, label: minutes ? minutes + ' minutes' : 'No breaks', selected: value === (this.assignmentBreak ?? this.breakIndex)
        }));
    }

    chooseBreak(event: { target: { value: string } }) {
        this.assignmentBreak = Number(event.target.value);
        this.saveAssignment();
    }

    saveAssignment() {
        const { name, openTime, closeTime } = this.centerDraft;
        this.dispatchEvent(new CustomEvent('assignmentsettings', { detail: {
            name, start: openTime, end: closeTime, breaks: this.assignmentBreak ?? this.breakIndex
        } }));
    }
    @api today: DateText | undefined;
    @api from: DateText | '' = ''; // SETUP-109: the first day of a new school year being prepared (the frame holds it), or ''
    @api historyDay?: DateText;
    @api history: unknown; // Setup's History section's entries, from whatever holds the records (R16, D151)
    @api locations: Location[] = []; // every location the admin can open: [{ id, name, limited (kept to the people chosen) }]
    @api fileWork: unknown; // the Kvell file being saved or opened (kvellFilePanel)
    @api access: unknown; // who can open this one (kvellWhoOpens)
    @api formLink: unknown; // the teacher form's link for this one (kvellFormLink, FORM-29)
    newLocation: string | null = null; // Add a location: the name being typed, or null while it isn't open
    locationError = '';
    locationToken: string | null = null; // the one sent, waiting for its answer
    locationSent = ''; // ... and its name
    section: Section = 'center';
    chosenReason: string | null = null; // D226: the reason open in the side panel (reason-<n>), or none
    sectionsTold = ''; // the sections as last told to the frame, whose deck draws them as tabs (D226)
    newReason = '';
    newReasonTaken = false; // the new reason kept from before was taken back
    addErrors: FieldErrors = {}; // the new reason's own error (it isn't part of the list until added)
    removing: Asking | null = NOT_ASKING; // the reason asking "Remove it?" (kvellAskFirst)
    askingDefaults = false; // "Use Kvell's words" asking before it empties every box
    focusAfter: string | null = null; // a selector to focus once the screen has re-rendered
    unknownWeekdays = false; // the records held a weekday Kvell can't read; saving drops it
    resumeLater: SectionKey[] = []; // sections whose kept draft came back, finished once the screen is in the page
    source: Records | undefined;
    _saved: Answer | undefined;

    // The editor session (kvellEditorSession): each section's editor, each in its slot; saves handed
    // to the frame and taken back (`saves`); and the one
    // status line, which never says "Saved." while a save waits or one isn't saved and isn't dealt
    // with (SHOW-134). The fields below are read from it and set through it; the editors are the
    // screen's, the session's copy drawn from them at every change.
    session: Session = NO_SESSION;
    _edits: Edits = {};

    /** Each section's editor (kvellAutosave): center, words, reasons, channels. */
    get edits() {
        return this._edits;
    }
    set edits(value: Edits) {
        this._edits = value;
        this.syncSession();
    }

    /** Saves handed to the frame when Setup last went, taken back on its return (SHOW-134). */
    get saves() {
        return this.session.away;
    }
    set saves(value: Saves) {
        this.session = withAway(this.session, value);
    }

    /** The one status line. */
    get status() {
        return this.session.status;
    }
    set status(words: string) {
        this.session = say(this.session, words);
        this.holdSaved();
    }

    /**
     * "Saved." never stands while a section holds a change that can't be saved
     * yet (its error shown, "Not saved yet" beside it): the line says "Not saved yet" too (SHOW-134).
     */
    holdSaved() {
        if (this.session.status !== SAVED) return;
        const held = Object.values(this._edits).some((st) => notSaved(st) && heldReason(st));
        if (held) this.session = say(this.session, NOT_SAVED_YET);
    }

    /** The editors into the session, each under the key its drafts and saves are kept by. */
    syncSession() {
        let s = this.session;
        for (const [key, st] of Object.entries(this._edits)) {
            s = inSlot(s, `section:${key}`, (v) => ({ ...v, key: st ? `setup:${key}` : '', editing: st ?? null }));
        }
        this.session = s;
    }

    @api
    get data() {
        return this.source;
    }
    set data(value: Records | undefined) {
        this.source = value;
        if (!this.assignmentSection) this.takeRecords();
    }

    /**
     * Each section's draft follows the records (SHOW-134): fields not typed in show what they hold,
     * typed ones stay and a change made elsewhere is said. A section first drawn takes back a draft
     * kept from before (the admin left with it not saved).
     */
    takeRecords() {
        const value = this.source;
        const center: Center = value?.center ?? {};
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
            // What is kept under setup:<section> is that section's editor, kept (keptOf) (the cast).
            const back = kept(`setup:${key}`) as Kept | null | undefined;
            if (back) {
                letGo(`setup:${key}`); // held here now; kept again on leaving, so an older one never comes back
                edits[key] = follow(resume(back), stored, this.sectionLabel(key));
                this.resumeLater = [...this.resumeLater, key];
            } else {
                edits[key] = start(stored);
            }
        }
        this.edits = edits;
        if (!this.newReasonTaken) {
            this.newReasonTaken = true;
            // What is kept under setup:newReason is the new reason's text (disconnectedCallback) (the cast).
            this.newReason = (kept('setup:newReason') as { draft?: { text?: string } } | undefined)?.draft?.text ?? '';
        }
    }

    /** The section to open on, when another screen asks for one (the first setup's "Open a Kvell file", FILE-9). */
    @api
    get startSection() {
        return this.section;
    }
    set startSection(value: Section | null | undefined) {
        if (!value || value === this.section || ![...SECTIONS, 'import', 'newYear', 'history'].includes(value)) return;
        // As choosing a section does: what can be saved in the one open is, the rest kept (SHOW-134).
        // One of SECTIONS, just checked (the casts).
        if (SECTIONS.includes(this.section as SectionKey) && heldReason(this.edits[(this.section as SectionKey)]) !== 'refused') this.finishSection(this.section as SectionKey);
        this.section = value;
    }

    sectionLabel(key: SectionKey): string {
        return { center: `The ${word('center', this.words)}`, words: 'The list of words', reasons: `The list of ${word('reasons', this.words)}`, channels: `The list of ${word('message', this.words)} settings` }[key];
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
    /**
     * @param value nothing until a save is answered
     */
    set saved(value: Answer | undefined) {
        this.hearSaved(value);
        // What a refusal just put on the line, which the frame says too (kvellAutosave's lineWords).
        this.answerSaid = value?.ok === false ? this.status : null;
    }

    /** What a refusal just answered put on the status line (SHOW-134), or null. */
    answerSaid = (null as string | null);

    /** The status line as shown: the answer to a save is the frame's to say, once (SHOW-134, D200). */
    get statusShown() {
        return lineWords(this.status, this.answerSaid);
    }

    hearSaved(value: Answer | undefined) {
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
        const records: Records = this.source ?? {};
        for (const key of this.keys) {
            const st = this.edits[key];
            const about = aboutFor(st?.saves, value);
            if (!about) continue;
            // A section's save carries its check's matches (finishSection) (the cast).
            const confirmed = value.ok && !(about as { matches(data: Records): boolean }).matches(records) ? { ...value, ok: false, error: "Kvell couldn't confirm it" } : value;
            const stored = storedOf(key, records);
            // Refused (perhaps over someone else's change): the fields not typed take what the records
            // hold now, so Try again never writes back old values (D93).
            // Answered for this section's save (aboutFor found it in its editor's saves), so the editor and
            // what it settled are there (the casts).
            const out = answer(st as Editor, confirmed, stored) as { st: Editor, settled: NonNullable<ReturnType<typeof answer>['settled']> };
            let next = out.settled.ok ? follow(out.st, stored, this.sectionLabel(key)) : out.st;
            // Saved with nothing typed since: the form shows the records as they now hold it.
            if (out.settled.ok && !hasChanges(next.ed)) next = { ...next, ed: edited(stored) };
            this.edits = { ...this.edits, [key]: next };
            if (out.settled.again) this.finishSection(key);
            // Set just above (the cast).
            this.status = (this.edits[key] as Editor).status === SAVING ? SAVING : out.st.status;
            return;
        }
    }

    get words() {
        return this.source?.words;
    }

    /** The department's sheet (kvellKinds). */
    get sheet() {
        return sheetOf(this.source?.center);
    }

    /** Kvell's own words here: the sheet's, before the center renames any. */
    get kvellsWords() {
        return wordsFor(null, this.sheet);
    }

    get hasData() {
        return Boolean(this.source);
    }

    get centerId() {
        return this.source?.center?.id;
    }

    /** A section's draft (or the records' before its editor exists). */
    draftOf(key: SectionKey): Readonly<Record<string, unknown>> {
        return this.edits[key]?.ed?.draft ?? storedOf(key, this.source);
    }

    get centerDraft(): CenterValues {
        if (this.assignmentSection) return this.assignmentDraft ?? storedOf('center', this.source) as CenterValues;
        // The center's editor holds a draft in storedOf's shape (the cast).
        return this.draftOf('center') as CenterValues;
    }

    get wordsDraft(): WordsValues {
        // The words' editor holds a draft in storedOf's shape (the cast).
        return this.draftOf('words') as WordsValues;
    }

    get channelsDraft(): ChannelsValues {
        // The channels' editor holds a draft in storedOf's shape (the cast).
        return this.draftOf('channels') as ChannelsValues;
    }

    get reasonsDraft() {
        return reasonsOf(this.draftOf('reasons')).map((text, i) => ({ key: `reason-${i}`, text }));
    }

    // ---------- the list of sections ----------

    // The center's own plural, never one built from its word: "category" + "s" would read wrongly (U15).
    get formOnHint() {
        return `The page is online only where it has been set up for the ${word('center', this.words)}. Unticked, it takes no requests; ticked again, the same link works.`;
    }

    // The teacher form's settings, in the center's word for a teacher.
    get formOnLabel() {
        return `${Word('teachers', this.words)} can send requests on the form page`;
    }

    get teachersEmailLabel() {
        return `${Word('teachers', this.words)} may also email time-off requests here, from their own address`;
    }

    get noticeHint() {
        return `For time off other than sick time. The ${word('teacher', this.words)} form turns away a request with less.`;
    }

    get formWordsLabel() {
        return `When the ${word('teacher', this.words)} form can't take a request, it says`;
    }

    get noteRoomOutLabel() {
        return `On Time off, note when another ${word('teacher', this.words)} in the ${word('room', this.words)} is already out then`;
    }

    get tellTeacherLabel() {
        return `When time off is accepted or not approved, draft a message to the ${word('teacher', this.words)}`;
    }

    get centerContactLabel() {
        return `${Word('teachers', this.words)} talk to, about time off`;
    }

    get wordsIntro() {
        return `Use your ${word('center', this.words)}'s own words.`;
    }

    get reasonsTitle() {
        return `${Word('absence', this.words)} ${word('reasons', this.words)}`;
    }

    /** The sections, by name only: the frame draws them as tabs in Setup's deck (D226, SHOW-760). */
    get sections() {
        const items: SetupItem<Section>[] = [
            // D265, D266, D267: the center's own word for itself, each word capitalized as every tab is ("Your Center",
            // "Your Co-op").
            { key: 'center', label: `Your ${word('center', this.words).split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}` },
            { key: 'words', label: 'Words' },
            // D263, D267: its tab named as the Time Off screen is, its full name read with it.
            { key: 'reasons', label: this.reasonsTitle, short: 'Time Off' },
            { key: 'channels', label: Word('messages', this.words) },
            // SETUP-100: only where there are several to keep apart, or the one isn't every admin's.
            ...(this.hasWhoOpens ? [{ key: 'whoOpens' as const, label: `Who can open this ${word('location', this.words)}` }] : []),
            { key: 'import', label: 'Import from a spreadsheet', short: 'Import' },
            // SETUP-109 (D153): next year prepared ahead of time, from a chosen first day.
            // D267: a tab's name is capitalized ("New Year"); the section's heading stays a heading.
            // KIND-7: only where the sheet has a school year.
            ...(hasPiece(this.sheet, 'schoolYear') ? [{ key: 'newYear' as const, label: `New ${word('schoolYear', this.words)}`, short: 'New Year' }] : []),
            // D151: History, moved here from the list of screens, last; D262: it holds Back up or move too.
            { key: 'history', label: 'History' }
        ];
        const held = SECTIONS.filter(key => heldReason(this.edits[key]));
        return setupTabs(items, this.section, held);
    }

    /** The sections whose drafts this screen holds. */
    get keys() {
        return SECTIONS;
    }

    get isCenter() {
        return this.section === 'center';
    }

    /** D151: History, Setup's last section (HIST-12); D262: the day's changes, then Back up or move (FILE-9). */
    get showBackup() {
        return !this.assignmentSection;
    }

    get isHistory() {
        return (this.assignmentSection ?? this.section) === 'history';
    }

    /**
     * The form is put out of sight, not taken away, while History or Messages (whose card is the wording's) shows:
     * the import in it may still be saving (SHOW-35).
     */
    get formClass() {
        return `form kv-main kv-card kv-surface${this.isHistory || this.isChannels ? ' form_away' : ''}`;
    }

    /** D226 (SHOW-761): the side panel beside the section only while a thing in it is chosen; otherwise the section takes the width. */
    get setupClass() {
        return `setup kv-enter${this.hasPanel ? ' kv-split' : ''}`;
    }

    get hasPanel() {
        return Boolean(this.chosenReasonRow);
    }

    get panelLabel() {
        return this.chosenReasonRow?.name;
    }

    /** Every section but Messages (headed in its own card) and the import (which keeps its own head, SHOW-35) is headed here. */
    get sharedHead() {
        return !this.isChannels && this.section !== 'import';
    }

    get sectionHeading() {
        return this.isReasons ? this.reasonsTitle : this.sectionTitle;
    }

    /** The summary and the status line are said once: in Messages' own card while it shows. */
    get summaryHere() {
        return this.hasErrors && !this.isChannels;
    }

    /** Messages says its status in the wording's one line (kvellMessageWording), so the form here has none then. */
    get formStatus() {
        return !this.isChannels;
    }

    /**
     * History needs a day's entries: passed on to the frame as asked (R16).
     * @param event History's `needhistory`
     */
    passNeedHistory(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('needhistory', { detail: event.detail }));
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
        return (this.isMovedOver && !this.isOneAdmin) || this.hasLocations || this.section === 'whoOpens' || Boolean(this.locations?.[0]?.limited);
    }

    /** Whether Kvell itself keeps who opens what here: only then does the door's load say what of People and access is theirs. */
    get isMovedOver() {
        return this.data?.['peopleAndAccess'] !== undefined;
    }

    get opensPeople() {
        return this.data?.['peopleAndAccess'] === 'all' || this.data?.['peopleAndAccess'] === 'ask' || this.isOneAdmin;
    }

    /** One person who runs everything and opens everything: People and access is out of the list of screens, and reached from here. */
    get isOneAdmin() {
        return this.data?.['peopleAndAccess'] === 'one';
    }

    /** While a move to People and access is open, for whoever runs it (docs/engineering/access-move.md). */
    get opensMove() {
        return this.data?.['move'] === true;
    }

    openMove() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'move' } }));
    }

    get whoOpensNow() {
        return this.opensPeople
            ? `Who can open this ${word('location', this.words)} is in People and access.`
            : `Whoever is in charge of this ${word('location', this.words)}, or a super admin, can tell you who opens it and ask for someone to get in.`;
    }

    openPeople() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'people' } }));
    }

    get isWhoOpens() {
        return this.section === 'whoOpens';
    }

    passNeedAccess() {
        this.dispatchEvent(new CustomEvent('needaccess'));
    }

    /**
     * Import from a spreadsheet (SETUP-64): kept in the page while another section is open, so a
     * file read and its answers aren't lost by looking at another section.
     */
    get importHidden() {
        return this.section !== 'import';
    }

    get isNewYear() {
        return this.section === 'newYear';
    }

    /** SETUP-109: the first day chosen, or none: the frame holds it, for the import and Teachers too. */
    /**
     * @param event New school year's `newyear`
     */
    passNewYear(event: CustomEvent) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('newyear', { detail: event.detail }));
    }

    /** SETUP-109: "Import … for it" opens the import, which then works from that day (IMPORT-39). */
    openImport() {
        this.section = 'import';
    }

    /**
     * @param event Back up or move's `kvellfile`
     */
    passFile(event: CustomEvent) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('kvellfile', { detail: event.detail }));
    }

    /**
     * The import's saves, and the message wording's (MSG-44), go to the frame as every Setup save does; their answers come back through `saved`.
     * @param event the import's or the message wording's `save`
     */
    passImportSave(event: CustomEvent<{ change: object }>) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    /**
     * A section's tab chosen in the frame's deck (D226, SHOW-760). Another section: what can be saved in
     * this one is (its change finished), the rest kept as it is (SHOW-134). A refused change isn't sent
     * again by moving on: Try again does that.
     */
    @api
    openSection(section: Section) {
        if (![...SECTIONS, 'whoOpens', 'import', 'newYear', 'history'].includes(section)) return;
        // One of SECTIONS, just checked (the casts).
        if (SECTIONS.includes(this.section as SectionKey) && heldReason(this.edits[(this.section as SectionKey)]) !== 'refused') this.finishSection(this.section as SectionKey);
        this.section = section;
        this.status = '';
        this.addErrors = {};
        this.removing = NOT_ASKING;
        this.chosenReason = null;
    }

    /** Only an import still saving holds the frame (SHOW-35, IMPORT-14): nothing else ever asks before leaving. */
    @api
    isStillSaving() {
        // The template is this component's shadow root, and c-kvell-import is the import, with its own
        // isStillSaving (the casts).
        return Boolean(((this.template as ShadowRoot).querySelector('c-kvell-import') as unknown as { isStillSaving(): boolean } | null)?.isStillSaving());
    }

    /**
     * Leaving: each draft not saved is kept for when the admin comes back, and every save still
     * waiting goes to the frame, which answers it (SHOW-134): nothing is lost with the screen.
     */
    disconnectedCallback() {
        if (this.assignmentSection) return;
        let away = this.saves;
        for (const key of this.keys) {
            const st = this.edits[key];
            // notSaved says there is an editor (the cast).
            if (notSaved(st)) keep(`setup:${key}`, keptOf(st as Editor));
            else letGo(`setup:${key}`);
            away = merge(away, st?.saves);
        }
        keep('setup:newReason', { draft: { text: this.newReason }, baseline: { text: '' } });
        handOff(away);
        this.saves = NO_SAVES;
    }

    /**
     * Back on Setup: saves handed to the frame when it last went, still waiting, come back here, so a
     * section takes its own back and nothing is sent twice (SHOW-134).
     */
    connectedCallback() {
        if (this.assignmentSection) return;
        this.takeSaves();
        // Setup may be closing in this same step, and hands over what it held only once it has gone:
        // look again then.
        void Promise.resolve().then(() => this.isConnected && this.takeLate());
    }

    takeLate() {
        this.takeSaves();
        for (const key of this.keys) {
            const st = this.edits[key];
            // What is kept under setup:<section> is that section's editor, kept (keptOf) (the cast).
            const back = kept(`setup:${key}`) as Kept | null | undefined;
            if (!st || !back || isWaiting(st) || hasChanges(st.ed)) continue;
            letGo(`setup:${key}`);
            this.edits = { ...this.edits, [key]: follow(resume(back), storedOf(key, this.source), this.sectionLabel(key)) };
            this.resumeLater = [...this.resumeLater, key];
        }
    }

    takeSaves() {
        this.session = arrive(this.session, (key) => key.startsWith('setup:'));
        const edits = { ...this.edits };
        let taken = false;
        for (const key of this.keys) {
            const back = takeBack(this.saves, `setup:${key}`, edits[key]?.ed?.baseline ?? storedOf(key, this.source));
            if (!back.st) continue;
            // takeBack gives back the saves it was given, less the one taken (the cast).
            this.saves = back.saves as Saves;
            edits[key] = back.st;
            this.resumeLater = this.resumeLater.filter((k) => k !== key);
            taken = true;
        }
        if (taken) {
            this.edits = edits;
            this.status = SAVING;
        }
    }

    /** Changes held unsent in the open section: "Not saved yet" beside Cancel, and Try again when refused. */
    get sectionUnsaved() {
        // A section with no editor here has none held (the cast).
        return Boolean(heldReason(this.edits[(this.section as SectionKey)]));
    }

    get sectionRefused() {
        // A section with no editor here has none refused (the cast).
        return heldReason(this.edits[(this.section as SectionKey)]) === 'refused';
    }

    get notSavedYet() {
        return NOT_SAVED_YET;
    }

    /**
     * Cancel drops the open section's changes that weren't saved and shows what is saved again;
     * nothing is sent. Focus goes to the section's heading.
     */
    cancelSection() {
        // Cancel is shown only in a section with an editor, so the section is one of SECTIONS (the casts).
        const key = this.section as SectionKey;
        this.edits = { ...this.edits, [key]: cancel(this.edits[key] as Editor) };
        letGo(`setup:${key}`);
        if (key === 'words') this.askingDefaults = false;
        if (key === 'reasons') this.addErrors = {};
        this.status = 'Changes discarded.';
        this.focusAfter = '[data-heading]';
    }

    tryAgain() {
        // Try again is shown only in a section with an editor (the cast).
        this.finishSection(this.section as SectionKey, true);
    }

    // ---------- autosave ----------

    /** A section's check, run on `draft` in place of what the section holds (a change sent later). */
    checkDraft(section: SectionKey, draft: Readonly<Record<string, unknown>>, check: () => Made): Made {
        const held = this.edits;
        // Asked for only by finishSection, which has the section's editor (the cast).
        const st = held[section] as Editor;
        this.edits = { ...held, [section]: { ...st, ed: { ...st.ed, draft } } };
        try {
            return check();
        } finally {
            this.edits = held;
        }
    }

    /** One field typed in: kept in the section's draft, its errors (and its group's) gone; nothing sent. */
    typeIn(section: SectionKey, field: string, value: unknown) {
        // Its boxes are drawn only once takeRecords has made the section's editor (the cast).
        this.edits = { ...this.edits, [section]: typed(this.edits[section] as Editor, field, value, GROUPS[section] ?? []) };
    }

    /**
     * A change finished: sent when the section's draft can be saved, as the one change its Save sent;
     * otherwise its errors show where they are (focus goes to the first only when asked: Enter, Try again).
     */
    finishSection(section: SectionKey, focus: boolean = false) {
        const st = this.edits[section];
        if (!st) return;
        const checks: Record<SectionKey, () => Made> = { center: () => this.checkCenter(), words: () => this.checkWords(), reasons: () => this.checkReasons(), channels: () => this.checkChannels() };
        const made = checks[section]();
        // Asked for by hand (Enter, Try again) with nothing changed, what is held is still checked, so its problems are said.
        if (focus && !hasChanges(st.ed) && hasErrors(made.errors)) {
            this.edits = { ...this.edits, [section]: { ...st, errors: made.errors } };
            this.openReasonToFix(made.errors);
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
            if (focus) {
                this.openReasonToFix(out.st.errors);
                this.focusAfter = FOCUS_ERROR;
            }
        }
    }

    /** D226: asked to show what to fix, a reason with one is opened in the side panel, so focus finds its box. */
    openReasonToFix(errors: FieldErrors) {
        if (!this.isReasons || (this.chosenReason && errors[this.chosenReason])) return;
        const key = Object.keys(errors).find((k) => k.startsWith('reason-'));
        if (key) this.chosenReason = key;
    }

    /** Enter in a box finishes the section's change at once, focus going to anything left to fix. */
    sectionKey(event: KeyboardEvent & { target: HTMLElement | null }) {
        if (this.assignmentSection) return;
        const target = event.target;
        if (target?.classList?.contains('new-location')) return;
        // One of SECTIONS, checked here (the casts).
        if (event.key !== 'Enter' || !SECTIONS.includes(this.section as SectionKey) || target?.classList?.contains('new-reason') || target?.tagName === 'BUTTON') return;
        event.preventDefault();
        this.finishSection(this.section as SectionKey, true);
    }

    /** The open section's errors (and the new reason's, on the reasons). */
    get errors(): Errors {
        // One of SECTIONS, checked here (the casts).
        const own = SECTIONS.includes(this.section as SectionKey) ? this.edits[(this.section as SectionKey)]?.errors ?? NO_ERRORS : NO_ERRORS;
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
            short: WEEKDAYS_SHORT[i],
            pressed: String(open.has(i + 1)),
            invalid: problem && i === 0 ? 'true' : null,
            describedBy: problem && i === 0 ? 'openWeekdays-error' : null
        }));
    }

    /**
     * @param event a box of the center's (data-field)
     */
    typeCenter(event: { target: { dataset: { field: string }, value: string } }) {
        if (this.assignmentSection) {
            this.assignmentDraft = { ...this.centerDraft, [event.target.dataset.field]: event.target.value };
            return;
        }
        this.typeIn('center', event.target.dataset.field, event.target.value);
    }

    /**
     * A box left, a time read or a time zone picked: the center's change is finished.
     * @param event a field of the center's (data-field)
     */
    finishCenter(event: { target: { dataset: { field: keyof CenterValues }, value: string } }) {
        const { field } = event.target.dataset;
        if (this.assignmentSection) {
            this.assignmentDraft = { ...this.centerDraft, [field]: event.target.value };
            this.saveAssignment();
            return;
        }
        if (event.target.value !== this.centerDraft[field]) this.typeIn('center', field, event.target.value);
        this.finishSection('center');
    }

    /** SETUP-185 (R47): "Note when another teacher in the room is out" ticked or not. */
    toggleRoomOut(event: { target: { checked: boolean } }) {
        this.typeIn('center', 'noteRoomOut', event.target.checked);
        this.finishSection('center');
    }

    /** SETUP-187 (MSG-66): "Tell the teacher when time off is approved or not" ticked or not. */
    toggleTellTeacher(event: { target: { checked: boolean } }) {
        this.typeIn('center', 'tellTeacher', event.target.checked);
        this.finishSection('center');
    }

    /** SETUP-189 (FORM-24): "Teachers can send requests on the form page" ticked or not; saved as its opposite, formOff. */
    toggleFormOn(event: { target: { checked: boolean } }) {
        this.typeIn('center', 'formOn', event.target.checked);
        this.finishSection('center');
    }

    /** FORM-29 (D269): ticked here while saved off, so the link is made at once if there is none. */
    get formJustOn() {
        return this.centerDraft?.formOn === true && this.source?.center?.formOff === true;
    }

    /** The form's link asks for it, or for a new one (FORM-29), passed on as asked. */
    passNeedFormLink(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('needformlink', { detail: event.detail }));
    }

    /** SETUP-188: offered once Kvell has its own address, or while ticked (so it can always be unticked). */
    get offerTeachersEmail() {
        return (EMAIL_IN && Boolean(this.source?.center?.kvellEmail?.trim())) || this.source?.center?.teachersEmail === true || this.centerDraft?.teachersEmail === true;
    }

    /** SETUP-188 (LEAVE-82): "Teachers may email requests to Kvell's address" ticked or not. */
    toggleTeachersEmail(event: { target: { checked: boolean } }) {
        this.typeIn('center', 'teachersEmail', event.target.checked);
        this.finishSection('center');
    }

    /**
     * @param event a weekday's day mark (data-day): filled is open
     */
    toggleWeekday(event: { currentTarget: { dataset: { day: string } } }) {
        const day = Number(event.currentTarget.dataset.day);
        const days = new Set(this.centerDraft.openWeekdays);
        if (days.has(day)) days.delete(day);
        else days.add(day);
        this.focusAfter = `.day-mark[data-day="${day}"]`;
        this.typeIn('center', 'openWeekdays', [...days].sort((a, b) => a - b));
        this.finishSection('center');
    }

    /**
     * SETUP-183 (D197): "Schedules repeat every" 1 to 8 weeks, 1 (every week) first.
     */
    get cycleChoices() {
        const chosen = this.centerDraft.cycleWeeks ?? String(cycleWeeks(this.source?.center));
        return Array.from({ length: 8 }, (_, i) => ({
            value: String(i + 1),
            label: i === 0 ? 'Every week' : `${i + 1} weeks`,
            selected: String(i + 1) === chosen
        }));
    }

    /** SETUP-183: what a longer cycle means, said under the list while it is longer than a week. */
    get cycleHint() {
        const weeks = Number(this.centerDraft.cycleWeeks ?? cycleWeeks(this.source?.center));
        return weeks > 1 ? `Coverage shows which week of the ${weeks} each date is; set it there. A usual block can then be in some weeks only.` : '';
    }

    get cycleDescribed() {
        return this.cycleHint ? 'cycle-hint' : null;
    }

    /**
     * The repeat list chosen: the center's change is finished.
     * @param event the list's change
     */
    chooseCycle(event: { target: { value: string } }) {
        this.typeIn('center', 'cycleWeeks', event.target.value);
        this.finishSection('center');
    }

    // ---------- hours for payroll (SETUP-500, D199) ----------

    get payrollOn() {
        return Boolean(this.centerDraft.payrollHours ?? this.source?.center?.payrollHours);
    }

    get breaksInTotalsOn() {
        return Boolean(this.centerDraft.breaksInTotals ?? this.source?.center?.breaksInTotals);
    }

    get payPeriodChoices() {
        const chosen = this.centerDraft.payPeriod ?? payPeriodOf(this.source?.center);
        return Object.entries(PAY_PERIOD_NAMES).map(([value, label]) => ({ value, label, selected: value === chosen }));
    }

    /** Weekly and every two weeks run from a first day; twice a month and monthly need none. */
    get askPayPeriodFrom() {
        const chosen = this.centerDraft.payPeriod ?? payPeriodOf(this.source?.center);
        return chosen === 'weekly' || chosen === 'twoWeeks';
    }

    get payPeriodFromValue() {
        return this.centerDraft.payPeriodFrom ?? this.source?.center?.payPeriodFrom ?? '';
    }

    get payPeriodFromDescribed() {
        return this.errors['payPeriodFrom'] ? 'payPeriodFrom-error' : 'payPeriodFrom-hint';
    }

    /** A tick of hours for payroll (data-field payrollHours or breaksInTotals): the center's change is finished. */
    togglePayroll(event: { target: { dataset: { field: string }, checked: boolean } }) {
        this.typeIn('center', event.target.dataset.field, event.target.checked);
        this.finishSection('center');
    }

    /** The pay period or its first day chosen: the center's change is finished. */
    choosePayPeriod(event: { target: { dataset: { field: string }, value: string } }) {
        this.typeIn('center', event.target.dataset.field, event.target.value);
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

    /**
     * @param event the new location's name
     */
    typeLocation(event: { target: { value: string } }) {
        this.newLocation = event.target.value;
        this.locationError = '';
    }

    locationKey(event: KeyboardEvent) {
        if (event.key === 'Enter') {
            event.preventDefault();
            this.addLocation();
        } else if (event.key === 'Escape') {
            event.stopPropagation();
            this.closeLocation();
        }
    }

    /** Another location than the one shown has this name already. */
    isLocation(name: string): boolean {
        return (this.locations ?? []).some((l) => l.id !== this.centerId && sameName(l.name, name));
    }

    alreadyCalled(name: string) {
        return `There is already ${aWord('location', this.words)} called ${name}.`;
    }

    /** Added by its name alone: whatever holds the records makes it and shows it. */
    addLocation() {
        if (this.locationToken) return;
        // Add is shown only with the new location's box open (the cast).
        const name = (this.newLocation as string).trim();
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

    checkCenter(): Made {
        const d = this.centerDraft;
        const errors: CenterErrors = {};
        const name = d.name.trim();
        const typedZone = d.timeZone.trim();
        const timeZone = canonicalTimeZone(typedZone);
        if (!name) errors.name = `Give the ${word('center', this.words)} a name.`;
        else if (lengthOf(name) > NAME_MAX) errors.name = `Use ${NAME_MAX} characters or fewer.`;
        // Two of one name couldn't be told apart; one named so already never blocks the section.
        else if (!sameName(this.source?.center?.name, name) && this.isLocation(name)) errors.name = this.alreadyCalled(name);
        const openProblem = timeProblem(d.openTime);
        const closeProblem = timeProblem(d.closeTime);
        if (openProblem) errors.openTime = openProblem;
        if (closeProblem) errors.closeTime = closeProblem;
        if (!openProblem && !closeProblem && checkTimes(d.openTime, d.closeTime)) errors.closeTime = 'Closing must be after opening.';
        if (!d.openWeekdays.length) errors.openWeekdays = `Choose at least one day the ${word('center', this.words)} is open.`;
        // Chosen from a list, so only a value the records already held can be wrong.
        if (!typedZone) errors.timeZone = `Choose the ${word('center', this.words)}'s time zone.`;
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
        // SETUP-185 (R47): hours' notice, a whole number from 1 to 9999 (Notice_Needed__c is Number(4, 0)), or blank for none;
        // the form's words, up to 255 characters (Form_Words__c).
        const c0 = this.source?.center ?? {};
        const noticeText = (d.noticeHours ?? (c0.noticeHours == null ? '' : String(c0.noticeHours))).trim();
        const noticeHours = noticeText === '' ? null : Number(noticeText);
        if (noticeHours !== null && !(/^\d{1,4}$/.test(noticeText) && noticeHours >= 1)) errors.noticeHours = 'Enter whole hours from 1 to 9999, or leave it empty for none.';
        const formWords = (d.formWords ?? c0.formWords ?? '').trim();
        if (formWords.length > FORM_WORDS_LENGTH) errors.formWords = `Use ${FORM_WORDS_LENGTH} characters or fewer.`;
        const noteRoomOut = d.noteRoomOut ?? c0.noteRoomOut === true;
        const centerContact = (d.centerContact ?? c0.centerContact ?? '').trim();
        if (centerContact.length > CONTACT_LENGTH) errors.centerContact = `Use ${CONTACT_LENGTH} characters or fewer.`;
        const tellTeacher = d.tellTeacher ?? c0.tellTeacher === true;
        const teachersEmail = d.teachersEmail ?? c0.teachersEmail === true;
        const formOff = d.formOn === undefined ? c0.formOff === true : !d.formOn;
        // SETUP-500: a weekly or every-two-weeks pay period runs from a first day, asked while hours for payroll is on.
        const pay = {
            payrollHours: d.payrollHours ?? Boolean(c0.payrollHours),
            payPeriod: d.payPeriod ?? payPeriodOf(c0),
            payPeriodFrom: (d.payPeriodFrom ?? c0.payPeriodFrom ?? '') || null,
            breaksInTotals: d.breaksInTotals ?? Boolean(c0.breaksInTotals)
        };
        const needsFrom = pay.payPeriod === 'weekly' || pay.payPeriod === 'twoWeeks';
        if (pay.payrollHours && needsFrom && !isDate(pay.payPeriodFrom)) errors.payPeriodFrom = 'Choose the first day of any one pay period.';
        if (hasErrors(errors)) return { errors, record: null };
        // Saved by its full name, as the browser spells it ("america/new_york" becomes "America/New_York").
        // SETUP-183: sent when changed, so a center that never chose keeps none (every week).
        const heldWeeks = cycleWeeks(this.source?.center);
        const weeks = d.cycleWeeks ? Number(d.cycleWeeks) : heldWeeks;
        const record: { id?: Id, name: string, openTime: string, closeTime: string, openWeekdays: number[], timeZone: string | null, kvellEmail?: string, cycleWeeks?: number,
          noticeHours?: number | null, formWords?: string | null, noteRoomOut?: boolean, centerContact?: string | null, tellTeacher?: boolean, teachersEmail?: boolean, formOff?: boolean,
          payrollHours?: boolean, payPeriod?: string, payPeriodFrom?: string | null, breaksInTotals?: boolean } = { name, openTime: d.openTime, closeTime: d.closeTime, openWeekdays: d.openWeekdays, timeZone };
        if (weeks !== heldWeeks) record.cycleWeeks = weeks;
        // SETUP-185: each sent only when changed, so a center that never set them sends nothing for them.
        if (noticeHours !== (c0.noticeHours ?? null)) record.noticeHours = noticeHours;
        if (formWords !== (c0.formWords ?? '')) record.formWords = formWords || null;
        if (noteRoomOut !== (c0.noteRoomOut === true)) record.noteRoomOut = noteRoomOut;
        // SETUP-187: the same for the center's contact and telling the teacher.
        if (centerContact !== (c0.centerContact ?? '')) record.centerContact = centerContact || null;
        if (tellTeacher !== (c0.tellTeacher === true)) record.tellTeacher = tellTeacher;
        if (teachersEmail !== (c0.teachersEmail === true)) record.teachersEmail = teachersEmail;
        if (formOff !== (c0.formOff === true)) record.formOff = formOff;
        // SETUP-500: each sent when changed, so a center that never chose sends none of them.
        const heldPay = { payrollHours: Boolean(c0.payrollHours), payPeriod: payPeriodOf(c0), payPeriodFrom: c0.payPeriodFrom ?? null, breaksInTotals: Boolean(c0.breaksInTotals) };
        if (pay.payrollHours !== heldPay.payrollHours) record.payrollHours = pay.payrollHours;
        if (pay.payPeriod !== heldPay.payPeriod) record.payPeriod = pay.payPeriod;
        if (pay.payPeriodFrom !== heldPay.payPeriodFrom) record.payPeriodFrom = pay.payPeriodFrom;
        if (pay.breaksInTotals !== heldPay.breaksInTotals) record.breaksInTotals = pay.breaksInTotals;
        // Sent when typed, or to clear one held; a center that never had one sends nothing for it.
        if (kvellEmail || this.source?.center?.kvellEmail) record.kvellEmail = kvellEmail;
        if (this.centerId) record.id = this.centerId;
        const matches: (data: Records) => boolean = (data) => {
            const c: Center = data.center ?? {};
            return (c.name ?? '') === name && c.openTime === d.openTime && c.closeTime === d.closeTime && c.timeZone === timeZone && (c.kvellEmail ?? '') === kvellEmail
                && cycleWeeks(c) === weeks && sameList(openWeekdaysOf(c).sort((a, b) => a - b), d.openWeekdays)
                && (c.noticeHours ?? null) === noticeHours && (c.formWords ?? '') === formWords && (c.noteRoomOut === true) === noteRoomOut
                && (c.centerContact ?? '') === centerContact && (c.tellTeacher === true) === tellTeacher
                && (c.teachersEmail === true) === teachersEmail && (c.formOff === true) === formOff
                && Boolean(c.payrollHours) === pay.payrollHours && payPeriodOf(c) === pay.payPeriod
                && (c.payPeriodFrom ?? null) === pay.payPeriodFrom && Boolean(c.breaksInTotals) === pay.breaksInTotals;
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
        const choice: (zone: [string, string]) => { value: string, label: string, selected: boolean } = ([value, label]) => ({ value, label, selected: value === at });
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
    madePlural(key: WordKey, value: string): string {
        const one = singularKey(key);
        if (!one || value.trim()) return '';
        const made = word(key, wordsFor(this.wordsDraft, this.sheet));
        return made === word(key, this.kvellsWords) ? '' : `Shown as "${made}"`;
    }

    get wordRows() {
        const kvells = this.kvellsWords;
        const hints = wordHints(kvells, this.sheet);
        // A center with one location never meets the word for it (SHOW-136).
        return wordsOffered(this.sheet).filter((key) => this.hasLocations || !LOCATION_WORDS.includes(key)).map((key) => {
            const value = this.wordsDraft[key] ?? '';
            // Marked when the center's word is in use, so the admin sees at a glance what differs from Kvell's.
            const changed = Boolean(value.trim()) && value.trim() !== word(key, kvells);
            // What the word means, where its label alone doesn't say, and the plural made for a blank box.
            const meaning = hints[key] ? hints[key].charAt(0).toUpperCase() + hints[key].slice(1) : '';
            const hint = [meaning, this.madePlural(key, value)].filter(Boolean).join('. ');
            return {
                key,
                label: Word(key, kvells),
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

    /** The words in the boxes that differ from Kvell's own: what "Use Kvell's words" would empty. */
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

    /** "Use Kvell's words" asks first, since it empties every box the center filled in; Undo brings them back. */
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

    /** Escape on the question keeps the words, as "Keep" does. */
    defaultsKey(event: KeyboardEvent) {
        if (escapeKeeps(event)) this.keepWords();
    }

    /**
     * @param event a word's box (data-key)
     */
    typeWord(event: { target: { dataset: { key: WordKey }, value: string } }) {
        this.typeIn('words', event.target.dataset.key, event.target.value);
    }

    /**
     * @param event a word's box (data-key)
     */
    finishWord(event: { target: { dataset: { key: WordKey }, value: string } }) {
        const { key } = event.target.dataset;
        if (event.target.value !== (this.wordsDraft[key] ?? '')) this.typeIn('words', key, event.target.value);
        this.finishSection('words');
    }

    /** Every box back to Kvell's word, saved as one change; the frame's Undo puts the center's words back (U22, SHOW-134). */
    defaultWords() {
        this.askingDefaults = false;
        // Offered only in the words' section, drawn once takeRecords has made its editor (the cast).
        const st = this.edits.words as Editor;
        const blank = Object.fromEntries(Object.keys(st.ed.draft).map((k) => [k, '']));
        this.edits = { ...this.edits, words: { ...st, ed: { ...st.ed, draft: blank }, errors: NO_ERRORS } };
        this.focusAfter = '[data-heading]';
        this.finishSection('words');
    }

    /** Words are saved on the center, so it must exist first (SETUP-4). */
    needsCenter(): Made | null {
        return this.centerId ? null : { errors: { centerFirst: `Save the ${word('center', this.words)}'s details first.` }, record: null };
    }

    checkWords(): Made {
        const missing = this.needsCenter();
        if (missing) return missing;
        const errors: Record<string, string> = {};
        const words: Record<string, string> = {};
        const kvells = this.kvellsWords;
        // Object.keys gives DEFAULT_WORDS's own keys (the cast).
        for (const key of (Object.keys(DEFAULT_WORDS) as WordKey[])) {
            const value = (this.wordsDraft[key] ?? '').trim();
            if (lengthOf(value) > WORD_MAX) errors[key] = `Use ${WORD_MAX} characters or fewer.`;
            else if (value && value !== word(key, kvells)) words[key] = value;
        }
        if (hasErrors(errors)) return { errors, record: null };
        // Object.keys gives DEFAULT_WORDS's own keys (the cast).
        const matches: (data: Records) => boolean = (data) => (Object.keys(DEFAULT_WORDS) as WordKey[]).every((key) => {
            const held = typedWords(data)?.[key];
            const now = typeof held === 'string' ? held.trim() : '';
            return (now === word(key, kvells) ? '' : now) === (words[key] ?? '');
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
            const chosen = r.key === this.chosenReason;
            return {
                ...r,
                name,
                className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`,
                pressed: String(chosen),
                closeLabel: `Close ${name}`,
                label: `${Word('reason', this.words)} ${i + 1} of ${list.length}`,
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

    /** D226: the reason open in the side panel. */
    get chosenReasonRow() {
        if (!this.isReasons || !this.chosenReason) return null;
        return this.reasonRows.find((r) => r.key === this.chosenReason) ?? null;
    }

    /**
     * @param event a reason's row (data-reason)
     */
    chooseReason(event: { currentTarget: { dataset: { reason: string } } }) {
        this.chosenReason = event.currentTarget.dataset.reason;
        this.removing = NOT_ASKING;
        this.focusAfter = '[data-panel-title]';
    }

    closeReason() {
        const key = this.chosenReason;
        this.chosenReason = null;
        this.removing = NOT_ASKING;
        this.focusAfter = `[data-reason="${key}"]`;
    }

    /** Escape closes the reason's panel (once a removal asking has been answered), and Enter in its box finishes the list's change. */
    reasonPanelKey(event: KeyboardEvent & { target: HTMLElement | null }) {
        if (event.key === 'Escape' && !event.defaultPrevented && !this.removing) {
            event.preventDefault();
            this.closeReason();
            return;
        }
        this.sectionKey(event);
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
    setReasons(texts: string[]) {
        this.typeIn('reasons', 'reasons', JSON.stringify(texts));
    }

    /**
     * @param event a reason's box (data-key, reason-<n>)
     */
    typeReason(event: { target: { dataset: { key: string }, value: string } }) {
        const at = Number(event.target.dataset.key.replace('reason-', ''));
        const texts = reasonsOf(this.draftOf('reasons'));
        texts[at] = event.target.value;
        // Its boxes are drawn only once takeRecords has made the reasons' editor (the cast).
        this.edits = { ...this.edits, reasons: typed(this.edits.reasons as Editor, 'reasons', JSON.stringify(texts), [[event.target.dataset.key, 'reasons']]) };
    }

    finishReason() {
        this.finishSection('reasons');
    }

    /**
     * @param event the new reason's box
     */
    editNewReason(event: { target: { value: string } }) {
        this.newReason = event.target.value;
        if ('newReason' in this.addErrors) this.addErrors = {};
    }

    newReasonKey(event: KeyboardEvent) {
        if (event.key === 'Enter') {
            event.preventDefault();
            this.addReason();
        }
    }

    /** Add puts the reason on the list and saves the list (SHOW-134). */
    addReason() {
        if (this.needsCenter()) {
            // Just found (the cast).
            this.addErrors = (this.needsCenter() as Made).errors;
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
        // The reasons' editor exists: the list was just typed into it (the cast).
        if ((this.edits.reasons as Editor).status !== SAVING) this.status = `Added ${text}, but not saved yet.`;
    }

    /**
     * @param event a reason's Move up or down (data-key, data-by)
     */
    moveReason(event: { currentTarget: { dataset: { key: string, by: string } } }) {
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
        // The side panel follows the reason it holds (D226).
        if (this.chosenReason === key) this.chosenReason = moved;
        this.focusAfter = `[data-key="${moved}"]${edge ? '.reason-input' : `[data-by="${by}"]`}`;
        this.status = `${list[to].trim() || Word('reason', this.words)} is now number ${to + 1} of ${list.length}.`;
    }

    /** Removing a reason saves the list, so it asks first, on its line (SHOW-135). */
    /**
     * @param event a reason's Remove (data-key)
     */
    askRemoveReason(event: { currentTarget: { dataset: { key: string } } }) {
        const { key } = event.currentTarget.dataset;
        this.removing = ask(key, 'Remove it?');
        this.focusAfter = `[data-confirm-reason="${key}"]`;
    }

    keepReason() {
        const key = this.removing?.id;
        this.removing = NOT_ASKING;
        this.focusAfter = `[data-remove-reason="${key}"]`;
    }

    removeReasonKey(event: KeyboardEvent) {
        if (this.removing && escapeKeeps(event)) this.keepReason();
    }

    /**
     * @param event a reason's Yes, remove (data-key)
     */
    removeReason(event: { currentTarget: { dataset: { key: string } } }) {
        const { key } = event.currentTarget.dataset;
        this.removing = NOT_ASKING;
        const texts = reasonsOf(this.draftOf('reasons'));
        const at = Number(key.replace('reason-', ''));
        const gone = texts[at];
        texts.splice(at, 1);
        this.setReasons(texts);
        this.finishSection('reasons');
        const next = texts.length ? `reason-${Math.min(at, texts.length - 1)}` : null;
        // Its side panel closes with it (D226); focus goes to the reason now in its place, or the new reason's box.
        this.chosenReason = null;
        this.focusAfter = next ? `[data-reason="${next}"]` : '.new-reason';
        // The reasons' editor exists: the list was just typed into it (the cast).
        if ((this.edits.reasons as Editor).status !== SAVING) this.status = `Removed ${gone.trim() || word('reason', this.words)}, but not saved yet.`;
    }

    checkReasons(): Made {
        const missing = this.needsCenter();
        if (missing) return missing;
        const errors: Record<string, string> = {};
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
        return { errors: NO_ERRORS, record: { id: this.centerId, absenceReasons }, matches: (data: Records) => sameList(data.center?.absenceReasons ?? [], absenceReasons) };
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

    get draftsLabel() {
        return `Draft a ${word('message', this.words)} when a ${word('teacher', this.words)}'s day changes`;
    }

    get draftsHint() {
        return `Turned off, Kvell starts no new ${word('messages', this.words)}; any already waiting are kept up to date, and you can still write one yourself.`;
    }

    get tellRoomLabel() {
        return `Tell a ${word('room', this.words)}'s other ${word('teachers', this.words)} about a ${word('cover', this.words)}`;
    }

    get tellRoomHint() {
        return `Turned on, a ${word('cover', this.words)} also drafts a ${word('message', this.words)} to the other ${word('teachers', this.words)} in that ${word('room', this.words)} that day, saying who will be there and when, never why. It needs drafting turned on.`;
    }

    get channelsNote() {
        return `You review every ${word('message', this.words)} before it's sent.`;
    }

    /** Each channel: those Kvell can send by here can be chosen; the others are listed, not available now (MSG-800, D276). */
    get channelRows() {
        const on = new Set(this.channelsDraft.channels);
        return ALL_CHANNELS.map((key) => {
            const built = BUILT_CHANNELS.includes(key);
            return { key, label: wayLabel(key), checked: built && on.has(key), disabled: !built };
        });
    }

    /**
     * D227 (SHOW-762): what each way means, said once under the row of ways, as a group's hint is (kv-fieldset).
     */
    get channelsHint() {
        return [
            // How Email goes is the part's own fact (SHOW-800).
            BUILT_CHANNELS.includes('email') ? PART.emailHow : '',
            BUILT_CHANNELS.includes('copy') ? `With ${channelName('copy')}, you copy the text and send it yourself.` : '',
            // MSG-800: the ways not available here, in the shared words.
            notAvailableLine()
        ].filter(Boolean).join(' ');
    }

    get channelsDescribed() {
        return ['channels-hint', this.errors['channels'] ? 'channels-error' : null].filter(Boolean).join(' ');
    }

    get defaultChannelChoices() {
        const on = BUILT_CHANNELS.filter((c) => this.channelsDraft.channels.includes(c));
        const at = this.channelsDraft.defaultChannel;
        const choices = on.map((c) => ({ value: c, label: channelName(c), selected: c === at }));
        // MSG-801: a usual way kept from before that Kvell can't send by here is shown as it is, marked, never quietly changed.
        if (at && !BUILT_CHANNELS.includes(at) && this.channelsDraft.channels.includes(at)) choices.push({ value: at, label: wayLabel(at), selected: true });
        if (!choices.some((c) => c.selected)) choices.unshift({ value: '', label: on.length ? 'Choose one' : 'Choose a way above first', selected: true });
        return choices;
    }

    /**
     * @param event a channel's tick (data-channel)
     */
    toggleChannel(event: { target: { dataset: { channel: string }, checked: boolean } }) {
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
    /**
     * @param event the usual way's list
     */
    chooseDefaultChannel(event: { target: { value: string } }) {
        this.typeIn('channels', 'defaultChannel', event.target.value);
    }

    leaveDefaultChannel() {
        this.finishSection('channels');
    }

    /** Whether Kvell drafts a message to a teacher when their day changes (D185, MSG-61): on unless turned off. */
    get draftsOn() {
        return this.channelsDraft.drafts !== false;
    }

    /** Whether a cover also drafts a message to the room's other teachers that day (D198, MSG-500): off unless turned on. */
    get tellRoomOn() {
        return this.channelsDraft.tellRoom === true;
    }

    /**
     * @param event the room tick
     */
    toggleTellRoom(event: { target: { checked: boolean } }) {
        this.typeIn('channels', 'tellRoom', event.target.checked);
        this.finishSection('channels');
    }

    /**
     * @param event the drafts' tick
     */
    toggleDrafts(event: { target: { checked: boolean } }) {
        this.typeIn('channels', 'drafts', event.target.checked);
        this.finishSection('channels');
    }

    /** The time zone list left: its choice is finished (SHOW-134), not each step through it. */
    leaveTimeZone() {
        this.finishSection('center');
    }

    checkChannels(): Made {
        const missing = this.needsCenter();
        if (missing) return missing;
        const { channels, defaultChannel } = this.channelsDraft;
        const draftsOff = this.channelsDraft.drafts === false;
        const tellRoom = this.channelsDraft.tellRoom === true;
        const errors: Record<string, string> & { channels?: string, defaultChannel?: string } = {};
        if (!channels.length) errors.channels = `Choose at least one way to send ${word('messages', this.words)}.`;
        else if (!channels.includes(defaultChannel)) errors.defaultChannel = 'Choose one of the ways ticked above.';
        // MSG-61, MSG-500: the drafts and room ticks, changed, save on their own while the ways to send are
        // as saved, even unfinished (a new center has none yet).
        const stored = storedOf('channels', this.source) as ChannelsValues;
        const waysAsSaved = sameList(stored.channels, channels) && stored.defaultChannel === defaultChannel;
        const ticksSaved: (data: Records) => boolean = (data) => Boolean(data.center?.draftsOff) === draftsOff && Boolean(data.center?.tellRoom) === tellRoom;
        if (hasErrors(errors) && waysAsSaved && ((stored.drafts === false) !== draftsOff || stored.tellRoom !== tellRoom)) {
            return { errors: NO_ERRORS, record: { id: this.centerId, draftsOff, tellRoom }, matches: ticksSaved };
        }
        if (hasErrors(errors)) return { errors, record: null };
        return {
            errors: NO_ERRORS,
            record: { id: this.centerId, channels, defaultChannel, draftsOff, tellRoom },
            matches: (data: Records) => sameList([...(data.center?.channels ?? [])].sort(), [...channels].sort()) && data.center?.defaultChannel === defaultChannel && ticksSaved(data)
        };
    }

    get addReasonClass() {
        return 'kv-button kv-focus'; // SHOW-742: Add stays the main button, whatever the list holds
    }

    /**
     * D101: Kvell's email address is a placeholder until someone makes it: "Not set up yet." in the box,
     * and help that says only what it is for, once there is one (how to make it is in salesforce/skills/deploy-to-org, not here).
     */
    get kvellEmailHint() {
        // MSG-803 (D276): where no email comes in, the field is shown greyed, saying so in the shared words.
        if (!EMAIL_IN) return notAvailableNow('Forwarding time-off emails to Kvell');
        return this.source?.center?.kvellEmail?.trim() ? 'Admins can forward time-off emails here.' : '';
    }

    /** MSG-803: the field's name, marked where no email comes in. */
    get kvellEmailLabel() {
        return EMAIL_IN ? "Kvell's email address" : markedNotAvailable("Kvell's email address");
    }

    get kvellEmailOff() {
        return !EMAIL_IN;
    }

    /**
     * @param event New school year's `navigate`
     */
    passNavigate(event: CustomEvent) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('navigate', { detail: event.detail }));
    }

    /** FILE-9: before there is a center there is nothing to back up, so Back up or move only opens a file. */
    get openOnly() {
        return !this.centerId;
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
        const hinted = [...(this.kvellEmailHint ? ['kvellEmail'] : []), 'noticeHours', 'formWords', 'centerContact'];
        // Times and dates are Kvell's own fields (U5), which hold their hint and error themselves.
        const fields = ['name', 'openWeekdays', 'timeZone', 'kvellEmail', 'noticeHours', 'formWords', 'centerContact', 'newReason', 'channels', 'defaultChannel'];
        return Object.fromEntries(fields.map((k) => {
            const ids = [hinted.includes(k) ? `${k}-hint` : null, this.errors[k] ? `${k}-error` : null].filter(Boolean);
            return [k, ids.join(' ') || null];
        }));
    }

    get sectionTitle() {
        if (this.assignmentSection) return 'Your ' + word('center', this.words);
        return this.sections.find((s) => s.key === this.section)?.label;
    }

    get hasErrors() {
        return hasErrors(this.errors);
    }

    get errorSummary() {
        return summaryWords(this.errors);
    }

    renderedCallback() {
        if (this.assignmentSection) return;
        // D226: the frame draws the sections as tabs in Setup's deck, told again whenever they change.
        const told = JSON.stringify(this.sections);
        if (told !== this.sectionsTold) {
            this.sectionsTold = told;
            this.dispatchEvent(new CustomEvent('sections', { detail: { sections: this.sections } }));
        }
        // A draft kept from before came back: checked again, so its errors show or it is sent (SHOW-134).
        if (this.resumeLater.length) {
            const later = this.resumeLater;
            this.resumeLater = [];
            // One refused before comes back refused: nothing is sent until it is edited or Try again.
            later.forEach((key) => heldReason(this.edits[key]) !== 'refused' && this.finishSection(key));
        }
        // The time zone list shows the value being edited, however the options were drawn.
        // The template is this component's shadow root, and the selector names the time zone's select, which
        // carries the value being edited (data-value) (the casts).
        const zone = (this.template as ShadowRoot).querySelector('select[data-field="timeZone"]') as (HTMLSelectElement & { dataset: { value: string } }) | null;
        if (zone && zone.value !== zone.dataset.value) zone.value = zone.dataset.value;
        if (!this.focusAfter) return;
        // The template is this component's shadow root, and focusAfter names a box, a button or a heading,
        // each focusable (the casts).
        const target = (this.template as ShadowRoot).querySelector(this.focusAfter) as HTMLElement | null;
        this.focusAfter = null;
        if (target) target.focus();
    }
}

/** Two names an admin couldn't tell apart. */
function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
    return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
}

