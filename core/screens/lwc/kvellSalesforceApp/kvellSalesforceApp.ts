import { LightningElement } from 'lwc';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import loadHistory from '@salesforce/apex/KvellController.loadHistory';
import sendMessages from '@salesforce/apex/KvellController.sendMessages';
import whoCanOpen from '@salesforce/apex/KvellAccess.whoCanOpen';
import peoplePage from '@salesforce/apex/KvellPeople.page';
import peopleOlder from '@salesforce/apex/KvellPeople.older';
import peopleChange from '@salesforce/apex/KvellPeople.change';
import peopleFinish from '@salesforce/apex/KvellPeople.finish';
import peopleFindToErase from '@salesforce/apex/KvellPeople.findToErase';
import personJobs from '@salesforce/apex/KvellOnePerson.jobsOf';
import personChange from '@salesforce/apex/KvellOnePerson.save';
import movePage from '@salesforce/apex/KvellMove.page';
import moveChange from '@salesforce/apex/KvellMove.change';
import readLink from '@salesforce/apex/KvellFormLink.readLink';
import replaceLink from '@salesforce/apex/KvellFormLink.replaceLink';
import readPart from '@salesforce/apex/KvellFile.readPart';
import soFar from '@salesforce/apex/KvellFile.soFar';
import USER_ID from '@salesforce/user/Id';
import { toCenterData } from 'c/kvellRecords';
import { noticeOf } from 'c/kvellChangeWords';
import { saveSequence } from 'c/kvellSave';
import { showLocation } from 'c/kvellAutosave';
import { newLocationChange, removeLocationChange } from 'c/kvellLocations';
import { atAGlance } from 'c/kvellRoundUp';
import { fileWork } from 'c/kvellFile';
import { peopleDesk } from 'c/kvellPeopleDesk';
import { personDesk, departmentsOf, sendTaken, NOBODY_YET } from 'c/kvellPersonDesk';
import type { Redo } from 'c/kvellPersonDesk';
import { moveDesk } from 'c/kvellMoveDesk';
import { word, aWord } from 'c/kvellWords';
import { windowAround, centeredOn, neededForToday, holdsAll } from 'c/coverageHeld';
import { todayIn } from 'c/kvellDateTime';
import { rulesReady } from 'c/kvellRules';
import type { Records, Id, DateText, DateRange, NotHere } from 'kvell/types';
import type { SalesforceLists } from 'c/kvellRecords';
import type { Answer, Change } from 'c/kvellSave';
import type { Work, Adapter } from 'c/kvellFile';
import type { People, PeopleWork } from 'c/kvellPeopleDesk';
import type { Cards, Departments, Person, PersonWork } from 'c/kvellPersonDesk';
import type { Move, MoveWork } from 'c/kvellMoveDesk';
import type { Entry } from 'c/kvellChangeWords';
import type { CenterWords } from 'c/kvellWords';

const LOOK_EVERY = 20000; // how often to look for changes made elsewhere while the tab is in view (HIST-11)
const READ_ALL_EVERY = 120000; // how long after All locations was read it is read again while on screen (SHOW-141)
const READ_ONE_WITHIN = 30000; // one that takes longer can't be read, so the rest are
// ACCESS-47, as KvellLocations.NONE_TO_OPEN.
const NONE_TO_OPEN = "You don't have access to Kvell. Please ask whoever manages it at your center.";
/** SETUP-101: said, beside "Saved.", when the list can't be read again after a change saved. */
const AFTER_SAVE_UNREAD = "Who can open it couldn't be read again. Open this section again to see it.";
const LAST_LOCATION = 'kvell.location'; // where this browser remembers the location last shown (SHOW-138)

/** the records held, with the signed-in admin (`me`, MSG-31) and whether they may erase a person's details (`canErase`, ACCESS-52), and what of People and access is theirs, where the door says (`peopleAndAccess`), and whether the move to it is open and theirs (`move`) */
export type Held = Records & { me?: Id, canErase?: boolean, peopleAndAccess?: string, departments?: Departments, move?: true };

/** the location shown (its id undefined until a load says) */
export type Here = { id: Id | undefined, name?: string };

/** a location the admin can open */
export type Place = { id: Id, name: string };

export type Visit = { key: number, moved: boolean, said?: boolean };

export type Saved = { token: unknown, ok: boolean, error: string | null, said: unknown };

/** one of All locations' lines */
export type Line = { id: Id, name: string, loading?: boolean, failed?: boolean, counts?: ReturnType<typeof atAGlance> };

export type Reading = { ended: number | null };

export type History = { day: string, area: string | null, entries: unknown[], more: boolean, loading: boolean, me?: unknown, error?: string };

/** who can open the location, as whoCanOpen answers it (only the screens read the rest) */
export type Access = { error?: string };

/** the teacher form's link, as readLink and replaceLink answer it (only the screens read the rest) */
export type FormLink = { state?: string, error?: string };

/** loadCenter's answer */
export type CenterAnswer = { now?: string | null, me?: Id, location?: Id | null, locations?: Place[], noneToOpen?: boolean, canErase?: boolean, peopleAndAccess?: string, severalDepartments?: boolean, move?: boolean, records?: SalesforceLists, notHere?: NotHere[], mayHaveChanged?: Id[], redo?: Redo };

/** applyChange's answer (`more`: a location removed over several calls, FILE-10) */
export type DoorAnswer = Answer & { ids?: Record<string, Id>, more?: boolean };

/** changesSince's answer (`told`: when someone here can't be was changed at their other job, and when; nothing more of it) */
export type ChangesAnswer = { now?: string, me?: Id, told?: string, entries?: (Entry & { id: Id })[] };

/** loadHistory's answer */
export type HistoryAnswer = { entries?: unknown[], more?: boolean, me?: unknown };

/** soFar's answer, a page at a time */
export type SoFarPart = { location: Id, refs?: Record<string, Id>, next?: Id | null };

/** what the save sequence answers a change with (kvellSave's save), or what is said when it threw */
export type SaveResult = { ok?: boolean, asked?: { message?: string }, nothing?: boolean, message?: string, unknown?: boolean, answer?: { unknown?: boolean },
  entryIds?: (Id | null | undefined)[], draftProblem?: string, said?: unknown };

/**
 * Kvell in Salesforce: loads the center's records, turns them into the rules input, and hands
 * them to kvellApp, answering its events. Everything else lives in kvellApp so it also runs in
 * the preview with no Salesforce. The data carries the dates it covers (`range`), so kvellApp
 * shows "Loading" rather than planning a day it holds no records for.
 *
 * Every save goes through Kvell's one door (KvellController.applyChange, HIST): all or nothing,
 * with its history entry, refused with nothing saved when someone saved a record after this tab
 * read it (D93). The save sequence itself (one change at a time, the reloads, the drafted messages
 * and Undo's own changes) is kvellSave's; this component is its Salesforce adapter, and keeps the
 * LWC wiring, the loads screens ask for, the look for changes made elsewhere every 20 seconds while
 * the tab is in view, and Setup's History.
 *
 * It shows one location at a time (D119). `here` is that location, a new one each time another is
 * shown: every load, look and save belongs to the `here` it began with, and an answer to one that
 * isn't `here` any more is dropped, so nothing of one location ever shows at or saves to another.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 * Apex answers `unknown` (core/types/salesforce.d.ts); each call's answer is cast to what its method
 * returns, as docs/data.md and the Apex say.
 */
export default class KvellSalesforceApp extends LightningElement {
    data: Held | undefined;
    today: DateText | undefined;
    refusal: string | undefined; // what was refused, or may not have saved, since the last change began (changeBegins)
    readError: string | undefined; // what the last read says of itself: that it failed, or what is wrong with what it read; the next that works takes it away
    latest = 0; // the newest load; an older one finishing late is ignored
    loading: DateRange | null = null; // the range being loaded, so repeated clicks don't load it again
    saved: Saved | undefined; // the answer to the last change sent with a token: { token, ok, error, said? }
    queue: Promise<unknown> = Promise.resolve(); // the last change handed to the save sequence, answered
    newest: Promise<void> | null = null; // the newest load's promise, so a save can wait for whichever load ends last
    failed: DateRange | null = null; // the dates the newest finished load asked for, when it failed
    seen: string | null = null; // when the records held were read, on Salesforce's clock: sent with every change (D93)
    redo: Redo | null = null; // times to work out again (DATA-76), from the newest read, until they are sent
    since: string | null = null; // when this tab last looked for changes made elsewhere
    known: Set<Id> = new Set(); // history entries this tab made or has already been told about
    undoable: { label: string } | null = null; // what Undo would take back next: { label, entryId }, for the frame
    notice: { text: string } | null = null; // changes made elsewhere that just arrived: { text }
    history: History | null = null; // Setup's History records: { day, area, entries, more, me, loading, error }
    saving = 0; // changes under way; nothing is looked for meanwhile
    timer: number | null = null;
    declare onFocus: (() => void) | undefined;
    declare looking: boolean | undefined;
    here: Here = { id: recall() ?? undefined }; // the location shown: { id } (undefined until a load says)
    location: Id | undefined; // its id, for the frame
    locations: Place[] = []; // every location the admin can open: [{ id, name }], by name
    leaving = false; // on the way to another location: the screens have gone, their saves are finishing
    visit: Visit = { key: 1, moved: false }; // one for each location shown, so the frame starts afresh at each
    lost: Here | null = null; // the `here` that can't be opened any more, while its screens go
    shut = ''; // why nothing more can be saved: the last location the admin had can't be opened any more (ACCESS-47)
    nowhere = false; // Kvell opened with nothing the admin can open: no screens, nothing to create
    rulesUp = false; // ACT-1: the rules can answer, so the screens may draw (none before: they ask them as they draw)
    access: Access | null = null; // who can open this location, once Setup asks (SETUP-100)
    people: People | null = null; // People and access: its page and how the last asking went, once that screen asks (kvellPeopleDesk)
    person: Person | null = NOBODY_YET; // the open teacher's jobs in other departments, once their card asks (kvellPersonDesk)
    told: { said: string, closed: Id[] } | null = null; // what was done to one's own access, and the locations it closed, until what is shown after it is there
    peopleAlone = false; // no location opens, yet People and access is theirs: that screen alone
    move: Move | null = null; // the move to People and access: its page and how the last asking went, once it is opened (kvellMoveDesk)
    moveAlone = false; // no location opens, yet a move is open and theirs to make: its page alone
    overview: Line[] | null = null; // All locations' lines, while it is on screen (SHOW-140)
    reading: Reading | null = null; // the reading of them, for as long as they are on screen: { ended (when) }
    fileWork: Work | null = null; // the Kvell file being saved or opened, and how it went (kvellFile.fileWork)
    accessRead: Promise<void> | null = null; // the newest asking of who can open it
    accessTicket = 0;
    formLink: FormLink | null = null; // the teacher form's link, once Setup asks (FORM-29)
    formLinkTicket = 0;
    accessOutOfDate: string | null = null; // SETUP-101: the location whose list a saved change made out of date, until one is read
    announced = ''; // the location now shown, once its records are there, for screen readers
    unsure = false; // whether a location was added can't be told: the locations are read again before another is
    unsaid: string[] = []; // what was refused on the way to another location, said there
    adding: Promise<unknown> = Promise.resolve(); // the last location asked for, answered
    changingAccess: Promise<unknown> = Promise.resolve(); // the last change People and access asked for, answered
    gone = false; // Kvell was closed: another may be showing now, so this one changes nothing they share
    saver = this.newSaver(this.here);
    desk = this.newDesk(this.here);
    personAsk = this.newPersonAsk(this.here);
    mover = this.newMover();

    newSaver(here: Here) {
        return saveSequence({
            apply: (change) => this.door(change, here),
            send: (ids, label) => this.send(ids, label),
            reload: async (date, again) => {
                const read = here === this.here ? await this.reload(date, again) : null;
                // Never another location's records as this one's, not even when this one went meanwhile.
                if (here !== this.here || here === this.lost) throw new Error(`that ${word('location', this.data?.words)} isn't shown any more`);
                // A save is sent only from screens drawn over records, so records are held after its reload (the cast).
                return read as Records;
            },
            held: () => ({ data: this.data, seen: this.seen }),
            since: (seen) => this.changesSince(seen, here),
            // The first load sets today, before any screen (and so any change) can be there (the cast).
            today: () => (this.today as DateText),
            redo: () => this.redoTaken() // right after the reload, which answers for this location or not at all
        });
    }

    /** People and access over Kvell's Apex, for as long as `here` is shown. */
    newDesk(here: Here) {
        return peopleDesk(
            {
                page: () => peoplePage(), older: (before) => peopleOlder({ before }), change: (change) => peopleChange({ change: JSON.stringify(change) }), finish: (user) => peopleFinish({ user }),
                find: (name, number) => peopleFindToErase({ name, idNumber: number }), jobs: (job) => personJobs({ job }), opensSeveral: () => this.locations.length > 1, erase: (change) => applyChange({ change: JSON.stringify(change) })
            },
            (people) => {
                if (here === this.here) this.people = people;
            },
            { of: readWords, isUnknown: outcomeUnknown, unknown: unknownWords() }
        );
    }

    /** One person's jobs in several departments over Kvell's Apex, for as long as `here` is shown. */
    newPersonAsk(here: Here) {
        return personDesk(
            {
                jobs: (job) => personJobs({ job }), change: (change) => personChange({ change: JSON.stringify(change) }),
                cards: (location) => this.cardsOf(location), seen: (job) => this.seenOnceSaved(job), workOut: (locations) => this.workOut(locations, here),
                again: async () => {
                    if (here !== this.here || this.leaving) return;
                    await this.load(this.centeredOn());
                    await this.settled(); // a newer read may have taken this one's place
                }
            },
            (person) => {
                if (here === this.here) this.person = person;
            },
            { of: readWords, isUnknown: outcomeUnknown, unknown: unknownWords() }
        );
    }

    /** The move to People and access over Kvell's Apex. It is the whole center's, so it goes on, with every answer not kept yet, whichever location is shown. */
    newMover() {
        return moveDesk(
            { page: () => movePage(), change: (change) => moveChange({ change: JSON.stringify(change) }) },
            (move) => {
                const was = this.move?.stage;
                this.move = move;
                // Moved over since it was last read: what opens, and what the list of screens has, may have changed.
                if (was && !isMoved(was) && isMoved(move.stage) && !this.leaving) void (this.data ? this.load(this.centeredOn()) : this.openOnToday());
            },
            { of: readWords, isUnknown: outcomeUnknown, unknown: unknownWords() }
        );
    }

    connectedCallback() {
        this.gone = false;
        // ACT-1: no screen draws until the rules can answer it. In a browser they are fetched and started
        // as the page opens (kvellRules), alongside the first read; a failure is said by that read.
        rulesReady().then(
            () => {
                this.rulesUp = true;
            },
            () => {}
        );
        void this.openOnToday();
        this.onFocus = () => {
            void this.lookForChanges();
            this.readAllAgain();
        };
        this.timer = setInterval(this.onFocus, LOOK_EVERY);
        window.addEventListener('focus', this.onFocus);
        document.addEventListener('visibilitychange', this.onFocus);
    }

    disconnectedCallback() {
        this.gone = true;
        this.reading = null;
        // Disconnected only once connected, which set both (the casts).
        clearInterval(this.timer as number);
        window.removeEventListener('focus', this.onFocus as () => void);
        document.removeEventListener('visibilitychange', this.onFocus as () => void);
    }

    /**
     * The first load centres on UTC's date, because the center's time zone arrives with its records.
     * On the last evening of a month in the Americas UTC is already on the 1st, so the center's month
     * (D58) isn't whole; ahead of UTC (Auckland on the 1st) the 31st day after the center's today
     * isn't held. Either way, load once more around the center's today.
     */
    async openOnToday() {
        const utc = todayIn(undefined, Date.now());
        await this.load(utc);
        // Only when what is held is still this load's (a screen may have asked for other dates meanwhile).
        const held = this.data?.range;
        if (!held || this.centeredOn() !== utc) return;
        // Records held (this load's) came with today (the casts).
        const needed = neededForToday(this.today as DateText);
        if (!holdsAll(held, needed.from, needed.to)) await this.load(this.today as DateText);
    }

    /** Nothing could be loaded as Kvell opened: offered as Try again, since no screen can ask until something is held. */
    get canTryAgain() {
        return Boolean(this.error) && !this.data && !this.loading && !this.peopleAlone && !this.moveAlone;
    }

    tryAgain() {
        void this.openOnToday();
    }

    // ---------- locations (D119) ----------

    get visits() {
        return this.nowhere || !this.rulesUp ? [] : [this.visit];
    }

    /** ACT-1: no screen yet, as the rules download: "Loading…", never an empty page (a failure is said instead). */
    get waitingForRules() {
        return !this.rulesUp && !this.error && !this.nowhere;
    }

    /** An event from a frame since replaced (another location is shown now): dropped. */
    isStale(event: { currentTarget?: { dataset?: { visit?: string } } | null }): boolean {
        return event.currentTarget?.dataset?.visit !== undefined && Number(event.currentTarget.dataset.visit) !== this.visit.key;
    }

    /**
     * SETUP-109, DATA-43: a new school year's first day chosen or cleared on the screens: every read
     * from now on brings its first month's covers too, and the records are read again for it now.
     */
    newYearFrom = '';
    handleNewYear(event: CustomEvent<{ from?: DateText | null } | null | undefined> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event)) return;
        const from = event.detail?.from || '';
        if (from === this.newYearFrom) return;
        this.newYearFrom = from;
        if (this.data?.range) void this.load(this.centeredOn());
    }

    handleSwitchLocation(event: CustomEvent<{ id: Id }> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (!this.isStale(event)) void this.goTo(event.detail.id);
    }

    /**
     * SHOW-137: another location chosen. The screens go first, as when another screen is chosen, so
     * every change they hold is sent or kept; once every save is answered, the other is shown with
     * nothing carried over. Every save refused on the way is said there, its draft kept for next
     * time; so is `why`, when the admin didn't choose it.
     */
    async goTo(id: Id | undefined, why: string = '') {
        if (!id || this.leaving || this.gone || id === this.here.id) return;
        const from = this.nameOf(this.here.id) ?? this.here.name; // no longer in the list when it can't be opened any more
        const name = this.nameOf(id); // before a read on the way may say it can't be opened
        this.leaving = true;
        // Not the admin's choice when the one shown can't be opened any more, so what is said here goes along.
        this.unsaid = this.lost && this.refusal ? [this.refusal] : [];
        this.refusal = undefined;
        let last;
        let added;
        let changed;
        do {
            await drawn();
            last = this.queue;
            added = this.adding;
            changed = this.changingAccess;
            await last;
            await added;
            await changed;
            await drawn();
        } while (last !== this.queue || added !== this.adding || changed !== this.changingAccess);
        const refused = [...new Set(this.unsaid)].join(' ');
        void this.open(id, [why, refused && `${from ? `${from}: ` : ''}${refused}`].filter(Boolean).join(' '), name);
    }

    nameOf(id: Id | undefined): string | undefined {
        return this.locations.find((l) => l.id === id)?.name;
    }

    /** A refusal: shown at once, and on the way to another location said there too, since what shows here is going. */
    refused(words: string) {
        // `shut` is said by itself for as long as it is so.
        if (words !== this.shut && !this.refusal?.includes(words)) this.refusal = [this.refusal, words].filter(Boolean).join(' ');
        if (this.leaving) this.unsaid = [...this.unsaid, words];
    }

    /**
     * What the frame says is wrong: what was refused, then what the last read says of itself or, for as long as nothing more can be
     * saved, why (ACCESS-47). A refusal is said until the next change of any kind begins or somebody chooses another location; what a
     * read says, until the next read that works. A read may end at any moment, asked for by nobody, so neither is ever written into the other.
     */
    get error(): string | undefined {
        const read = this.shut || this.readError || '';
        // Refused and then unread for one reason (signed out, no access), it is said once.
        return [this.refusal, this.refusal?.includes(read) ? '' : read].filter(Boolean).join(' ') || undefined;
    }

    /** A change of any kind begins: whatever sends one says so here first, but for what Kvell sends of itself (redoTaken, workOut). */
    changeBegins() {
        this.refusal = undefined;
    }

    /** The location shown from now on, loaded from scratch. */
    open(id: Id, said: string = '', name: string | undefined = this.nameOf(id)) { // a location's name is undefined when the list holds none by that id
        this.here = { id, name };
        this.location = id;
        this.visit = { key: this.visit.key + 1, moved: true };
        this.leaving = false;
        this.lost = null;
        this.unsaid = [];
        this.latest++; // a load under way for the last location is ignored
        this.loading = null;
        this.newest = null;
        this.failed = null;
        this.saver = this.newSaver(this.here);
        this.newYearFrom = ''; // DATA-43: a new school year's first day is one location's, never carried to another
        this.queue = Promise.resolve();
        this.saving = 0;
        this.data = undefined;
        this.saved = undefined;
        this.seen = null;
        this.since = null;
        this.known = new Set();
        this.undoable = null;
        this.history = null;
        this.shut = '';
        this.nowhere = false;
        this.peopleAlone = false;
        this.moveAlone = false;
        this.access = null;
        this.people = null;
        this.told = null;
        this.desk = this.newDesk(this.here);
        this.person = NOBODY_YET;
        this.personAsk = this.newPersonAsk(this.here);
        this.formLink = null;
        this.overview = null;
        this.reading = null;
        this.refusal = undefined;
        this.readError = undefined;
        this.notice = said ? { text: said } : null;
        this.announced = '';
        return this.openOnToday();
    }

    /** SETUP-98: a location added from Setup, once the changes before it are saved, then shown. */
    async handleAddLocation(event: CustomEvent<{ name: string, token: unknown }> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event) || this.leaving) return;
        const { name, token } = event.detail;
        if (this.shut) {
            this.changeBegins();
            this.notAdded(token, this.shut);
            return;
        }
        const { here } = this;
        let made: Id | null | undefined = null;
        this.adding = Promise.all([this.queue, this.adding]).then(async () => {
            if (here !== this.here) return;
            this.begin();
            if (this.unsure) {
                // SETUP-98: it may be there, so the next waits until the locations have been read again.
                await this.load(this.centeredOn());
                await this.settled();
                if (here !== this.here) return;
                const there = this.locations.some((l) => l.name.trim().toLowerCase() === name.toLowerCase());
                if (this.failed || there) {
                    this.saving--;
                    this.notAdded(token, this.failed
                        ? 'Nothing was added. Please try again.'
                        : `There is already ${aWord('location', this.data?.words)} called ${name}.`);
                    return;
                }
                this.unsure = false;
            }
            const answer: DoorAnswer = await this.door(newLocationChange(name, this.data, this.seen), here);
            if (here !== this.here) return; // another location is shown now: nothing of its is this one's to change
            this.saving--;
            made = answer?.ok ? Object.values(answer.ids ?? {})[0] : null;
            if (made) return;
            const unknown = Boolean(answer?.unknown);
            const words = unknown ? unknownWords() : answer?.message || messageOf(null);
            // It may be there all the same: the locations are read again, so adding it twice is refused.
            if (unknown) {
                this.unsure = true;
                await this.load(this.centeredOn());
                await this.settled();
                if (here !== this.here) return;
            }
            this.notAdded(token, words);
        });
        await this.adding;
        if (made && here === this.here) await this.goTo(made);
    }

    /** SETUP-103: the location shown removed, once the changes before it are saved, then another shown. */
    async handleRemoveLocation(event: CustomEvent<{ token: unknown }> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event) || this.leaving) return;
        const { token } = event.detail;
        if (this.shut) {
            this.changeBegins();
            this.notAdded(token, this.shut);
            return;
        }
        const { here } = this;
        const name = this.nameOf(here.id);
        let gone = false;
        this.adding = Promise.all([this.queue, this.adding]).then(async () => {
            if (here !== this.here) return;
            this.begin();
            let answer: DoorAnswer;
            do {
                // One opened from a file goes over several calls: there may be a lot in it (FILE-10).
                // Remove is offered only on Setup, drawn over the records held (the cast).
                answer = await this.door(removeLocationChange(this.data as Records, this.seen), here);
                if (here !== this.here) return;
            } while (answer?.ok && answer.more);
            this.saving--;
            gone = Boolean(answer?.ok);
            if (gone) return;
            // Read again (HIST-3): gone all the same, or removed by someone else, another is shown.
            await this.load(this.centeredOn());
            await this.settled();
            if (here !== this.here || this.leaving) return;
            this.notAdded(token, answer?.unknown ? unknownWords() : answer?.message || messageOf(null));
        });
        await this.adding;
        if (!gone || here !== this.here) return;
        this.locations = this.locations.filter((l) => l.id !== here.id);
        if (this.fileWork?.location === here.id) this.fileWork = null;
        await this.goTo(this.locations[0]?.id, `${name} was removed.`);
    }

    notAdded(token: unknown, words: string) {
        this.refused(words);
        this.saved = { token, ok: false, error: words, said: null };
    }

    load(date: DateText): Promise<void> {
        this.newest = this.read(date);
        return this.newest;
    }

    /** Waits until the newest load has finished, including one started while waiting. */
    async settled() {
        let current;
        do {
            current = this.newest;
            await current; // read() never rejects
        } while (current !== this.newest);
    }

    /**
     * The loader reads Salesforce's time first, then the records, and answers both, so every record
     * saved after that time is one this tab hasn't seen (D93, HIST-3).
     */
    async read(date: DateText): Promise<void> {
        const { from, to } = windowAround(date);
        const ticket = ++this.latest;
        const { here } = this;
        this.loading = { from, to };
        try {
            // DATA-43: with a new school year being prepared, its first month's covers come too. The rules
            // are made ready alongside, so they answer before any screen draws from these records.
            // Apex answers `unknown`; this method's answer is a CenterAnswer (docs/data.md).
            const [answer] = await Promise.all([loadCenter({ fromDate: from, toDate: to, locationId: here.id, firstDay: this.newYearFrom || undefined }), rulesReady()]) as [CenterAnswer | null | undefined, unknown];
            this.rulesUp = true; // ready now, if only after Try again
            if (ticket !== this.latest) return;
            const arrived = answer?.location ?? undefined;
            const last = this.nameOf(here.id) ?? here.name;
            if (!arrived && (answer?.noneToOpen || (here.id && this.data))) {
                this.letOut(last, { from, to }, answer?.peopleAndAccess, answer?.move === true);
                return;
            }
            const back = Boolean(this.shut); // let back in (ACCESS-47)
            this.shut = '';
            this.nowhere = false;
            this.peopleAlone = false;
            this.moveAlone = false;
            if (arrived === here.id) this.told = null; // still open: whatever closes it later is another's doing
            this.locations = answer?.locations ?? [];
            // toCenterData passes odd values through as they came, for the rules' checks to name (docs/data.md),
            // so its own type is wider than Records in places (a time not read is kept); the screens take it as Records (the cast).
            const data = toCenterData(answer?.records ?? {}) as Records & { center: NonNullable<Records['center']> };
            const another = here.id && arrived && arrived !== here.id;
            // Said of one that was shown or chosen; one only remembered from before just isn't opened (SHOW-138).
            const why = another && (this.data || this.visit.moved) ? `${last ?? `That ${word('location', data.words)}`} is no longer available.` : '';
            if (another && this.data) {
                // Its screens go first, as for any switch; not waited for, since a save they hand over may wait for this read.
                this.lost = here;
                void this.goTo(arrived, this.closedByOwn ? this.told?.said : why);
                return;
            }
            here.id = arrived;
            here.name = this.nameOf(arrived) ?? data.center.name; // to name it once the list doesn't (SHOW-137)
            this.location = arrived;
            if (!this.gone) {
                showLocation(arrived); // its own drafts, before any screen can show them (SHOW-137)
                // With several locations the answer always names the one it read (the cast).
                if (this.locations.length > 1) remember(arrived as Id);
            }
            if (this.visit.moved && !this.visit.said) {
                this.visit = { ...this.visit, said: true };
                // With what was refused on the way here, if anything was (SHOW-137).
                if (why) this.notice = { text: [why, this.notice?.text].filter(Boolean).join(' ') };
                this.announced = `Now showing ${this.nameOf(arrived) ?? data.center.name}.`;
            }
            this.readError = undefined;
            this.today = this.centerToday(data.center.timeZone, data.words);
            // `me`: the signed-in admin, so a screen can tell their own edit from another admin's (MSG-31); `canErase`:
            // whether they may erase a person's details, so the teacher's card offers it to nobody else (ACCESS-52, TEACH-668).
            this.data = { ...data, ...(answer?.notHere ? { notHere: answer.notHere } : {}), ...(answer?.mayHaveChanged ? { mayHaveChanged: answer.mayHaveChanged } : {}), me: USER_ID, canErase: answer?.canErase === true, ...(answer?.peopleAndAccess ? { peopleAndAccess: answer.peopleAndAccess } : {}), ...departmentsOf(answer), ...(answer?.move === true ? { move: true } : {}), range: { from, to } };
            this.seen = answer?.now ?? null;
            // A save under way sees to it itself, in its turn (kvellSave).
            this.redo = answer?.redo ?? null;
            if (!this.saving) void this.redoTaken();
            this.since = this.seen;
            this.failed = null;
            // All locations, on screen meanwhile, held nothing or what couldn't be read (SHOW-141).
            if (back && this.reading) void this.readAll();
        } catch (e) {
            if (ticket === this.latest) {
                this.readError = readWords(e);
                this.failed = { from, to };
            }
        } finally {
            if (ticket === this.latest) this.loading = null;
        }
    }

    /** Whether the location shown was closed by whoever is signed in, on People and access just now, and not by someone else before. */
    get closedByOwn() {
        return !this.shut && this.told?.closed.includes(this.here.id as Id) === true;
    }

    /** For People and access by itself, standing in for the screen it was done on. */
    get toldAlone() {
        return this.told?.said ?? '';
    }

    /**
     * ACCESS-47: there is a location, but none the admin can open. What is on screen stays as it was
     * and saves nothing more, unless it was their own doing on People and access; with nothing on screen, that is all there is, but for People and access where it is `theirs`. Never the first setup.
     */
    letOut(last: string | undefined, range: DateRange, may?: string, moves = false) {
        const theirs = isTheirs(may);
        this.locations = [];
        if (this.closedByOwn) {
            // Their own doing: nothing here is left to finish.
            this.data = undefined;
            this.failed = null;
        }
        if (this.data) {
            // Records held always have their center (toCenterData) (the cast).
            this.shut = `${last ?? (this.data.center as NonNullable<Records['center']>).name} is no longer available. Changes can't be saved.`;
            // Only when it changed: the screens are given nothing new while they hold what couldn't be saved.
            if (this.data.peopleAndAccess && this.data.peopleAndAccess !== (may ?? 'none')) this.data = { ...this.data, peopleAndAccess: may ?? 'none' }; // that screen stays only while it is theirs
            this.failed = range;
            return;
        }
        this.nowhere = true;
        this.moveAlone = moves;
        this.peopleAlone = theirs;
        if (theirs || moves) {
            this.readError = this.told ? undefined : this.notice?.text;
            return;
        }
        this.readError = [this.told?.said, NONE_TO_OPEN, this.told ? '' : this.notice?.text].filter(Boolean).join(' ');
    }

    /** Today at the center. A time zone Salesforce's browser doesn't know is shown, not hidden. */
    centerToday(timeZone: string | null | undefined, words?: CenterWords): DateText {
        try {
            return todayIn(timeZone, Date.now());
        } catch {
            this.readError = `The ${word('center', words)}'s time zone isn't recognized, so today's date may be wrong. Please correct it in Setup.`;
            return todayIn(undefined, Date.now());
        }
    }

    /**
     * Load around `date` unless it (with `from` and `to`, the first and last days that must be held
     * with it) is held or loading.
     */
    handleNeedData(event: CustomEvent<{ date: DateText, from?: DateText, to?: DateText }> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event)) return;
        this.refreshToday();
        const { date, from = date, to = date } = event.detail;
        const held = this.loading ?? this.data?.range;
        if (!held || from < held.from || to > held.to) void this.load(date);
    }

    /** A screen was chosen: today is worked out again. */
    handleShown(event: CustomEvent<{ screen?: string } | null | undefined> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event)) return;
        this.refreshToday();
        if (event.detail?.screen === 'locations') void this.readAll();
        else this.overview = this.reading = null;
    }

    // ---------- every location (SHOW-140, SHOW-141) ----------

    /** Every location's counts today, read one at a time as its own screens read them; nothing read is kept but the counts. */
    async readAll() {
        const reading: Reading = { ended: null };
        this.reading = reading;
        // The lines are the locations the last answer named (one may be added or taken away meanwhile),
        // each as it was until it is read again.
        const follow: (locations: Place[] | undefined) => void = (locations) => {
            if (reading !== this.reading || !locations?.length) return;
            const last = this.overview ?? [];
            this.overview = locations.map(({ id, name }) => ({ ...(last.find((r) => r.id === id) ?? { loading: true }), id, name }));
        };
        follow(this.locations);
        const read: Set<Id> = new Set();
        const next = () => this.overview?.find((r) => !read.has(r.id));
        for (let r = next(); r; r = next()) {
            const { id } = r;
            read.add(id);
            if (this.ownCounts(id)) continue;
            let found;
            try {
                found = { counts: atAGlance(await within(READ_ONE_WITHIN, this.readOne(id, follow))) };
            } catch {
                found = { failed: true };
            }
            if (reading !== this.reading) return; // left, or begun again
            // Still this reading's, so its lines are there (handleShown clears both together) (the cast).
            this.overview = (this.overview as Line[]).map((row) => (row.id === id ? { id, name: row.name, ...found } : row));
        }
        reading.ended = Date.now();
    }

    /** Read again two minutes after the last reading ended, never while one is under way. */
    readAllAgain() {
        if (this.reading?.ended && document.visibilityState !== 'hidden' && Date.now() - this.reading.ended >= READ_ALL_EVERY) void this.readAll();
    }

    /** The lines as shown: the location on screen's own from the records its screens show, so they agree. */
    get lines() {
        return this.overview?.map((r) => {
            const counts = this.ownCounts(r.id);
            return counts ? { id: r.id, name: r.name, counts } : r;
        }) ?? null;
    }

    /** The shown location's counts, when what it holds reaches today; null for any other. */
    ownCounts(id: Id) {
        const { data, today } = this;
        // Records held came with today (the casts).
        return id === this.here.id && data && holdsAll(data.range, today as DateText, today as DateText) ? atAGlance({ data, today } as { data: Records, today: DateText }) : null;
    }

    /** One location's records and its today, read over the dates its own screens open with (openOnToday); `follow` is told the locations each answer names. */
    async readOne(id: Id, follow: (locations: Place[] | undefined) => void): Promise<{ data: Records, today: DateText, redo: Redo | null, now: string | null }> {
        let last: CenterAnswer | null | undefined;
        const read: (date: DateText) => Promise<Records> = async (date) => {
            const { from, to } = windowAround(date);
            // Apex answers `unknown`; this method's answer is a CenterAnswer (docs/data.md).
            const answer = await loadCenter({ fromDate: from, toDate: to, locationId: id }) as CenterAnswer | null | undefined;
            follow(answer?.locations);
            if (answer?.location !== id) throw new Error('another location answered');
            last = answer;
            // As in read: odd values passed through, taken as Records (the cast).
            return { ...toCenterData(answer.records), ...(answer.notHere ? { notHere: answer.notHere } : {}), range: { from, to } } as Records;
        };
        let data = await read(todayIn(undefined, Date.now()));
        let today: DateText;
        try {
            // Records always have their center (toCenterData) (the cast).
            today = todayIn((data.center as NonNullable<Records['center']>).timeZone, Date.now());
        } catch {
            today = todayIn(undefined, Date.now());
        }
        const needed = neededForToday(today);
        if (!holdsAll(data.range, needed.from, needed.to)) data = await read(today);
        return { data, today, redo: last?.redo ?? null, now: last?.now ?? null };
    }

    // ---------- the Kvell file (docs/protocol/file.md) ----------

    /** One at a time, and it goes on whatever screen or location is shown meanwhile. */
    async handleFile(event: CustomEvent<{ do: 'go', location: Id } | Parameters<typeof fileWork>[1]> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event)) return;
        const { detail } = event;
        if (detail.do === 'go') {
            this.fileWork = null;
            void this.goTo(detail.location);
            return;
        }
        if (this.fileWork?.doing) return;
        if (detail.do === 'open') this.changeBegins();
        if (this.shut) {
            this.fileWork = { did: detail.do, error: this.shut };
            return;
        }
        const show: (work: Work) => void = (work) => {
            if (!this.gone) this.fileWork = work;
        };
        show({ doing: detail.do, done: 0, total: 0 }); // before anything is waited for, so pressed twice it is asked once
        await this.queue; // what was typed before it is in the file
        // `detail` is a save or an open past 'go' above (the cast). With no location shown the location is null:
        // only an open can be asked then.
        await fileWork(this.fileDoor(), detail as Parameters<typeof fileWork>[1], { location: this.here.id ?? null, words: this.data?.words ?? {}, savedAt: new Date(Date.now()).toISOString(), others: this.locations.map((l) => l.name) }, show, (e) => (outcomeUnknown(e) ? 'The connection was lost. Please try again.' : messageOf(e)));
        // The new location is in the list of them, wherever the admin is by now.
        if (detail.do === 'open' && !this.gone && !this.leaving && this.data) void this.load(this.centeredOn());
    }

    /**
     * kvellFile's adapter over Kvell's Apex. Apex answers `unknown`; each answer is what its method
     * returns, as kvellFile's Adapter says (the casts).
     */
    fileDoor(): Adapter {
        return {
            part: (locationId, kind, afterId) => (readPart({ locationId, kind, afterId }) as ReturnType<Adapter['part']>),
            look: async (locationId, since) => (changesSince({ since, locationId }) as ReturnType<Adapter['look']>),
            soFar: async (group) => {
                let found: { location: Id, refs: Record<string, Id> } | null = null;
                let part: SoFarPart | null | undefined;
                do {
                    part = await soFar({ fileGroup: group, afterId: part?.next ?? null }) as SoFarPart | null | undefined; // in pages: a large file's is too much at once
                    // `found` is set only in this loop; the checker reads it as never past null (the cast).
                    if (part) found = { location: part.location, refs: { ...(found as { refs: Record<string, Id> } | null)?.refs, ...part.refs } };
                } while (part?.next);
                return found;
            },
            apply: (change) => (applyChange({ change: JSON.stringify(change) }) as ReturnType<Adapter['apply']>)
        };
    }

    // ---------- who can open this location (SETUP-100) ----------

    handleNeedAccess(event: CustomEvent & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event)) return;
        // Opened again: a problem held from before isn't shown meanwhile; "Loading…" is, until it's read.
        if (this.access?.error) this.access = null;
        void this.readAccess();
    }

    /** Asked, and answered by the newest asking: an older answer landing late changes nothing. */
    async readAccess() {
        let last = this.askAccess();
        this.accessRead = last;
        for (await last; last !== this.accessRead; await last) last = this.accessRead;
    }

    async askAccess() {
        const { here } = this;
        const ticket = ++this.accessTicket;
        let access: Access;
        try {
            // Apex answers `unknown`; this method's answer is the list (an Access).
            access = await whoCanOpen({ locationId: here.id }) as Access;
            // Only the newest asking is from after every change saved: one asked before a save, answered
            // after it, holds the list as it was, and leaves it out of date.
            if (ticket === this.accessTicket && this.accessOutOfDate === here.id) this.accessOutOfDate = null;
        } catch (e) {
            // SETUP-101: after a change saved, the list held is from before it, so it isn't shown beside
            // "Saved.", whichever read fails (Setup's, the 20-second look, or one after a refusal).
            access = this.accessOutOfDate === here.id ? { error: AFTER_SAVE_UNREAD } : { ...this.access, error: readWords(e) };
        }
        if (here === this.here && ticket === this.accessTicket) this.access = access;
    }

    // ---------- People and access (docs/engineering/access-door.md) ----------

    /** Its page read, or a change asked for; after one that went through the records are read again too, as what opens may have changed. On the way to another location a change is waited for, as any save is. */
    async handlePeopleWork(event: CustomEvent<PeopleWork> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event)) return;
        const { here } = this;
        const work = event.detail;
        const isChange = work.do === 'change' || work.do === 'finish' || work.do === 'erase';
        if (isChange) this.changeBegins();
        const asked = this.desk(work);
        if (isChange) this.changingAccess = Promise.all([this.changingAccess, asked]);
        const answer = await asked;
        // Its screen has gone, for another screen or another location, so what wasn't saved is said there (SHOW-137). A warning doesn't say it wasn't.
        const isGone = this.leaving || (isChange && work.isThere?.() === false);
        if (answer?.message && !answer.ok && isGone && here === this.here) this.refused(answer.kind === 'warn' ? `${answer.message} Nothing was saved.` : answer.message);
        // Refused as changed, what they open may have changed too, and that says whether someone's other jobs are asked for (DATA-82).
        const isToRead = work.do === 'erase' ? answer?.ok || answer?.kind === 'changed' : work.do === 'change' && answer?.ok;
        if (!isToRead || here !== this.here || this.leaving) return;
        // One's own access changed: what it closed says that, rather than that someone else took it away.
        const own = work.do === 'change' ? work.own : undefined;
        if (own) this.told = { said: own.said, closed: [...this.told?.closed ?? [], ...own.closed] };
        const { told } = this;
        await (this.data ? this.load(this.centeredOn()) : this.openOnToday());
        await this.settled(); // a newer read may have taken this one's place
        if (!own || here !== this.here || this.leaving) return;
        if (this.data && this.data.peopleAndAccess && !isTheirs(this.data.peopleAndAccess)) this.notice = { text: own.said };
        await drawn(); // given to the screen that stands in, if one does
        if (this.told === told && (this.shut || !this.failed)) this.told = null; // not read again yet: kept for when it is
    }

    // ---------- one person in several departments (docs/engineering/access-one-person.md) ----------

    /** Their jobs or another department's cards read, or a change. On the way to another location a change is waited for, as any save is. */
    async handlePersonWork(event: CustomEvent<PersonWork> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event)) return;
        const { here } = this;
        const work = event.detail;
        const isChange = work.do === 'join' || work.do === 'apart';
        if (isChange) this.changeBegins();
        const asked = this.personAsk(work);
        if (isChange) this.changingAccess = Promise.all([this.changingAccess, asked]);
        const answer = await asked;
        // Its card has gone, for another screen, another card or another location, so what wasn't saved is said here (SHOW-137).
        const isGone = this.leaving || (isChange && work.isThere?.() === false);
        if (answer?.message && !answer.ok && isGone && here === this.here) this.refused(answer.message);
    }

    /** Another department's records over its own today alone, which the door gives only to someone who opens it. */
    async cardsOf(location: Id): Promise<Cards> {
        const day = todayIn(undefined, Date.now());
        // Apex answers `unknown`; this method's answer is a CenterAnswer (docs/data.md).
        const answer = await loadCenter({ fromDate: day, toDate: day, locationId: location }) as CenterAnswer | null | undefined;
        const data = toCenterData(answer?.records ?? {}) as Records; // as in load (the cast)
        let today = day;
        try {
            today = todayIn(data.center?.timeZone, Date.now());
        } catch {
            // Its time zone can't be used: said where that department is shown.
        }
        return { location: answer?.location, now: answer?.now ?? '', data, today };
    }

    /**
     * When the records on screen were read, once every save before this is answered. The reload of one's own save doesn't make a
     * decision newer than what it was made on: when it changed this teacher, the moment is the one before, and the door refuses.
     */
    async seenOnceSaved(job: Id): Promise<string | null> {
        const { seen } = this;
        const card = () => JSON.stringify(this.data?.teachers?.find((t) => t.id === job));
        const shown = card();
        await this.queue;
        return card() === shown ? this.seen : seen;
    }

    // ---------- the move to People and access (docs/engineering/access-move.md) ----------

    /** Its page opened, read, answered or said yes to. */
    handleMoveWork(event: CustomEvent<MoveWork> & { currentTarget: { dataset?: { visit?: string } } }) {
        // Closed even as its screens go, so it asks for nothing after them.
        const work = event.detail;
        if (work.do !== 'close' && this.isStale(event)) return;
        if (!['open', 'close', 'read'].includes(work.do)) this.changeBegins();
        void this.mover(work);
    }

    // ---------- the teacher form's link (FORM-26, FORM-27, FORM-29) ----------

    handleNeedFormLink(event: CustomEvent<{ make?: 'new' | 'ifNone' | null }> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event)) return;
        void this.askFormLink(event.detail?.make ?? null);
    }

    /**
     * Read, or made new ('new'), or made only when there is none ('ifNone': the switch just ticked, D269),
     * through KvellFormLink, which allows only an admin who can open the location. The newest asking's
     * answer is shown; one landing late, or for another location, changes nothing.
     */
    async askFormLink(make: 'new' | 'ifNone' | null) {
        const { here } = this;
        const ticket = ++this.formLinkTicket;
        if (make === 'new') this.changeBegins(); // 'ifNone' Setup asks by itself
        let link: FormLink;
        try {
            // Apex answers `unknown`; these methods answer the link (a FormLink).
            link = await (make === 'new' ? replaceLink : readLink)({ locationId: here.id }) as FormLink;
            if (make === 'ifNone' && link?.state === 'none') link = await replaceLink({ locationId: here.id }) as FormLink;
        } catch (e) {
            link = { error: readWords(e) };
        }
        if (here === this.here && ticket === this.formLinkTicket) this.formLink = link;
    }

    /**
     * Today worked out again (cheap), when a screen asks for records or another screen is chosen,
     * so after midnight Kvell moves on to the new today without waiting for a load (B42). The new
     * today's week, month and the 31 days after it are loaded when they aren't held. A time zone
     * that can't be used was already said at the load; it isn't said again here.
     */
    refreshToday() {
        if (!this.data) return;
        let now;
        try {
            // Records always have their center (toCenterData) (the cast).
            now = todayIn((this.data.center as NonNullable<Records['center']>).timeZone, Date.now());
        } catch {
            now = todayIn(undefined, Date.now());
        }
        if (now === this.today) return;
        this.today = now;
        const needed = neededForToday(now);
        if (!holdsAll(this.loading ?? this.data.range, needed.from, needed.to)) void this.load(now);
    }

    /**
     * A change from any screen, handed to the save sequence (kvellSave), which saves it only after
     * the one before it and its reloads are done, so a reload never lands in the middle of another
     * change. A change with a token is answered through `saved` { token, ok, error, said? } once it
     * and its reloads are done, and no later read takes its refusal away. The
     * change carries when the records it was worked out from were read, taken as it arrives, so a
     * change made elsewhere meanwhile is refused rather than written over (D93).
     */
    handleSave(event: CustomEvent<{ change: Change & { token?: unknown } }> & { currentTarget: { dataset?: { visit?: string } } }): Promise<unknown> | undefined {
        if (this.isStale(event)) return undefined;
        const { change } = event.detail;
        const { here } = this;
        if (this.shut) {
            // ACCESS-47: said, and kept where it was typed.
            this.queue = this.queue.then(() => {
                this.changeBegins();
                this.refused(this.shut);
                if (change.token) this.saved = { token: change.token, ok: false, error: this.shut, said: null };
            });
            return this.queue;
        }
        let begun = false;
        const begin = () => {
            begun = true;
            if (here === this.here) this.begin();
        };
        const said: (result: SaveResult | null) => void = (result) => {
            if (here === this.here) this.saidAfter(change, result);
        };
        this.queue = this.saver.save(change, { begin, seen: this.seen }).then(
            async (result) => {
                // Read again before the answer, so the screen goes from one to the other (SETUP-101).
                if (change.type === 'whoOpens' && here === this.here) {
                    // A change saved for `here` was made over its records, so it has its id (the cast).
                    if (result?.ok) this.accessOutOfDate = here.id as Id;
                    await this.readAccess();
                }
                said(result);
            },
            // Whatever went wrong is said and answered, and the tab goes on looking for changes.
            (e) => said(begun ? { ok: false, unknown: outcomeUnknown(e), message: messageOf(e), entryIds: [] } : null)
        );
        return this.queue;
    }

    /** A change's turn has come: what the last one said is cleared, and nothing is looked for meanwhile. */
    begin() {
        this.changeBegins();
        this.saving++;
    }

    /** The answer to a change, once it and its reloads are done. An undo's answer is said by the frame beside Undo, so it isn't said twice. */
    saidAfter(change: Change & { token?: unknown }, result: SaveResult | null) {
        // Every change sent with a token is answered, whatever happened, so no screen waits for ever:
        // a change Kvell doesn't know, one asked about first, or one that failed before it began.
        if (!result || result.asked) {
            if (result?.asked) this.saving--; // its turn began
            const words = result?.asked?.message || "That change wasn't saved.";
            if (this.leaving) this.refused(words);
            if (change.token) this.saved = { token: change.token, ok: false, error: words, said: null };
            return;
        }
        if (result.nothing) {
            // Nothing to undo always says so (kvellSave's NOTHING_TO_UNDO) (the cast).
            if (change.token) this.saved = { token: change.token, ok: false, error: result.message as string, said: null };
            return;
        }
        // Past asked and nothing, every answer lists its entries, only those there (kvellSave filters them) (the cast).
        for (const id of (result.entryIds as Id[])) this.known.add(id);
        this.undoable = this.saver.undoable();
        // A change whose outcome can't be told says so, in words of its own (SHOW-134, MSG-42).
        const unknown = !result.ok && (result.unknown || result.answer?.unknown);
        const failed = result.ok ? null : unknown ? unknownWords(change) : this.shut || result.message || messageOf(null);
        // An undo refused is said beside Undo, unless that frame is going.
        if (failed && (change.type !== 'undo' || this.leaving)) this.refused(failed);
        if (result.draftProblem) this.refused(result.draftProblem);
        if (this.shut) this.refusal = undefined; // what can't be saved any more says it all
        this.saving--;
        if (change.token) this.saved = { token: change.token, ok: !failed, error: failed, said: result.said };
    }

    /**
     * The Aura adapter for kvellSave: one change through Kvell's door; its answer is { ok, entryId, ids,
     * said?, touched? } or { ok: false, kind, message }. What Salesforce threw is said in its own words.
     */
    async door(change: object, here: Here): Promise<DoorAnswer> {
        try {
            // Apex answers `unknown`; this method's answer is a DoorAnswer.
            return await applyChange({ change: JSON.stringify({ ...change, location: here.id }) }) as DoorAnswer;
        } catch (e) {
            // The call itself failed (Salesforce's own time limit, the network): whether it saved
            // can't be told, which is said as such, not as a refusal (SHOW-134).
            return { ok: false, unknown: outcomeUnknown(e), message: messageOf(e) };
        }
    }

    /**
     * The history entries saved since `seen` (HIST-11's own ask), for the save sequence to tell
     * whether they were all this tab's; null when there may be more than the 50 it answers with, or
     * when someone here can't be was changed at their other job (DATA-79).
     */
    async changesSince(seen: string, here: Here) {
        // Apex answers `unknown`; this method's answer is a ChangesAnswer.
        const answer = await changesSince({ since: seen, locationId: here.id }) as ChangesAnswer | null | undefined;
        const entries = answer?.entries ?? [];
        return entries.length >= 50 || answer?.told ? null : entries;
    }

    /** DATA-76: the marked people here worked out from the records held (c/kvellPersonDesk's sendTaken), once for each read. */
    async redoTaken(): Promise<void> {
        const { redo, data, seen, here } = this;
        this.redo = null;
        if (redo && data) await sendTaken(data, redo, seen, (change) => this.door(change, here));
    }

    /**
     * SHOW-855: after a join or a taking apart, the other departments concerned are read as opening them would, and their marked
     * people's times worked out and kept, so each is told of the other at once. This department's own came with its read again just
     * before, unless another was chosen meanwhile: then it isn't read again, so it is one of them.
     */
    async workOut(locations: Id[], here: Here): Promise<boolean> {
        const isLeft = here !== this.here || this.leaving;
        let isAnySent = false;
        for (const id of [...(isLeft && here.id ? [here.id] : []), ...locations.filter((l) => l !== here.id)]) {
            try {
                const { data, redo, now } = await within(READ_ONE_WITHIN, this.readOne(id, () => {}));
                if (redo && await sendTaken(data, redo, now, (change) => this.door(change, { ...here, id }))) isAnySent = true;
            } catch {
                // Still marked: whoever opens that department next works them out.
            }
        }
        return isAnySent;
    }

    /** Sending messages keeps its own Apex, which keeps its own history entry (MSG-12, HIST-14). */
    async send(ids: Id[] | undefined, label: string) {
        try {
            await sendMessages({ messageIds: ids, label });
            return { ok: true };
        } catch (e) {
            // Whether any went can't be told: said so, never as "nothing was sent" (MSG-42).
            return { ok: false, unknown: outcomeUnknown(e), message: messageOf(e) };
        }
    }

    /**
     * The records read again for the save sequence. A load under way was asked for by a screen (other
     * dates) and may have read before the change: those dates are read again, or they would never
     * arrive. Otherwise the change's own date, or the window held. A load asked for meanwhile
     * supersedes this one and is waited for too. When the newest load failed, the sequence asks
     * once more (`again`), for the dates that failed.
     */
    async reload(date: DateText | undefined, again: boolean) {
        let around: DateText;
        if (again && this.failed) around = centeredOn(this.failed);
        else if (this.loading) around = centeredOn(this.loading);
        else around = date ?? (this.data?.range ? this.centeredOn() : this.today ?? todayIn(undefined, Date.now()));
        await this.load(around);
        await this.settled();
        if (this.failed && !again) throw new Error(this.shut || this.readError);
        return this.data;
    }

    /**
     * HIST-11, D93: changes made elsewhere since this tab last looked, asked for every 20 seconds and
     * when the tab comes back into view, only while it is in view and nothing is being saved. Any
     * that this tab didn't make reload the records quietly and are said ("Jordan's changes are in:
     * 2 covers added."). A failed look is tried again next time, unsaid. Where nothing more can be
     * saved (ACCESS-47) it looks for being let back in instead, by loading: an answer brings the records,
     * and what was typed is still there to save.
     */
    async lookForChanges() {
        if (document.visibilityState === 'hidden' || !this.data || !this.since || this.saving || this.loading || this.looking || this.fileWork?.doing === 'open') return;
        this.looking = true;
        const { here } = this;
        try {
            if (this.shut) {
                await this.load(this.centeredOn());
                await this.settled();
                return;
            }
            // Apex answers `unknown`; this method's answer is a ChangesAnswer.
            const answer = await changesSince({ since: this.since, locationId: here.id }) as ChangesAnswer | null | undefined;
            if (here !== this.here) return; // another location is shown now
            if (this.saving) return; // a save started meanwhile; its own reload brings the records
            const elsewhere = (answer?.entries ?? []).filter((e) => !this.known.has(e.id));
            for (const e of elsewhere) this.known.add(e.id);
            this.since = answer?.now ?? this.since;
            if (!elsewhere.length && !answer?.told) return;
            await this.load(this.centeredOn());
            await this.settled();
            if (!elsewhere.length || here !== this.here || this.shut) return; // a change at someone's other job is never said
            // Past the entries found, there was an answer (the cast).
            this.notice = { text: noticeOf(elsewhere, (answer as ChangesAnswer).me, this.data?.words) };
            if (this.access) void this.readAccess();
        } catch {
            // Looked for again in 20 seconds; a screen's own save says any real problem.
        } finally {
            this.looking = false;
        }
    }

    /** Setup's History asks for a day's entries, of one area or all (R16). */
    async handleNeedHistory(event: CustomEvent<{ day: string, area?: string | null }> & { currentTarget: { dataset?: { visit?: string } } }) {
        if (this.isStale(event)) return;
        const { day, area = null } = event.detail;
        const { here } = this;
        this.history = { day, area, entries: this.history?.day === day && this.history?.area === area ? this.history.entries : [], more: false, loading: true };
        try {
            // Apex answers `unknown`; this method's answer is a HistoryAnswer; one is always given when the call succeeds (the casts).
            const answer = await loadHistory({ day, area, locationId: here.id }) as HistoryAnswer;
            // Set just above and only ever replaced, never cleared, while History waits (the casts).
            if (here !== this.here || (this.history as History).day !== day || (this.history as History).area !== area) return; // another day was asked for meanwhile
            this.history = { day, area, entries: answer.entries ?? [], more: Boolean(answer.more), me: answer.me, loading: false };
        } catch (e) {
            if (here === this.here && (this.history as History).day === day && (this.history as History).area === area) this.history = { day, area, entries: [], more: false, loading: false, error: readWords(e) };
        }
    }

    /**
     * The date a window of records (the one held, unless another is given) is centred on, so a reload keeps the same window.
     * Asked with none given only while records are held, which carry their range (the cast).
     */
    centeredOn(range: DateRange = ((this.data as Held).range as DateRange)): DateText {
        return centeredOn(range);
    }
}

/** What `promise` gives, unless it takes longer than this. */
function within<T>(ms: number, promise: Promise<T>): Promise<T> {
    let timer: number | undefined;
    const late: Promise<never> = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('too long')), ms);
    });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Once the screens have been drawn again (and a screen that went has handed its saves over). */
function drawn(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve));
}

/** SHOW-138: the location this browser last showed. A browser that keeps nothing just opens the first. */
function recall(): Id | null {
    try {
        return window.localStorage.getItem(LAST_LOCATION);
    } catch {
        return null;
    }
}

function remember(id: Id) {
    try {
        window.localStorage.setItem(LAST_LOCATION, id);
    } catch {
        // Kept for this tab only.
    }
}

/** ACT-7 (D170): a save naming a record someone else removed, as both doors say it. */
const REMOVED_SINCE = 'That was removed by someone else. Nothing was saved.';

/**
 * Salesforce's own words for what went wrong: a refusal, a validation rule, or a field error. The
 * record service puts a generic wrapper in `message` and the rule's own words in `output`, so
 * those come first. A record someone else removed is said in plain words instead (D170), known by
 * its code wherever it is sent, never by Salesforce's English.
 */
function messageOf(error: unknown): string {
    // any: an error's shape varies by where it came from (Apex, the record service, the network); every read here is guarded.
    const body = (error as any)?.body;
    const fieldErrors = Object.values(body?.fieldErrors ?? {}).flat();
    const outputFieldErrors = Object.values(body?.output?.fieldErrors ?? {}).flat();
    // An entry may be { message } or the words alone; the record service may send a list as the body.
    const entries = [
        ...outputFieldErrors,
        ...(body?.output?.errors ?? []),
        ...(Array.isArray(body) ? body : [body]),
        ...(body?.pageErrors ?? []),
        ...fieldErrors,
        error
    ];
    if (entries.some((e) => e?.errorCode === 'ENTITY_IS_DELETED' || e?.statusCode === 'ENTITY_IS_DELETED')) return REMOVED_SINCE;
    const found = entries.map((e) => (typeof e === 'string' ? e : e?.message)).find(Boolean);
    return found ?? 'Something went wrong. Please try again.';
}

/** Whether the move to People and access has been made. */
function isMoved(stage: Move['stage']): boolean {
    return stage === 'moved' || stage === 'done';
}

/** Whether People and access is there for whoever is signed in, as the door's load says. */
function isTheirs(may: string | undefined): boolean {
    return may === 'all' || may === 'ask' || may === 'one';
}

/** What is said when Kvell can't tell whether a change went through (a call that failed on its own time limit). */
export function unknownWords(change?: { type?: string } | null): string {
    return change?.type === 'sendMessages'
        ? "That may not have been sent. Please check Sent before sending again."
        : "That may not have saved. Please check before trying again.";
}

/**
 * A call that failed on its own, not refused by Kvell: Salesforce's time limit, or the network gone.
 * Whether the change went through can't be told then (SHOW-134). A refusal Kvell's Apex gives in its
 * own words is a clear answer, not one of these.
 */
export function outcomeUnknown(error: unknown): boolean {
    if (error === undefined || error === null) return true;
    // A governor limit (LimitException, "Apex CPU time limit exceeded") rolls everything back: a clear
    // refusal, nothing saved. Only the call itself failing leaves the outcome unknown.
    const words = messageOf(error);
    if (/LimitException|limit exceeded/i.test(words)) return false;
    return /timed? ?out/i.test(words) || isConnectionLost(words);
}

const NO_ANSWER = "Kvell didn't answer. Check the internet connection."; // as cloudflare/apex.ts says it

/** Whether words are a failed connection's: each browser's own (Chrome's "Failed to fetch", Safari's "Load failed", Firefox's "NetworkError …"), Salesforce's own ("Disconnected or Canceled"), or Kvell's. */
function isConnectionLost(words: string): boolean {
    return /failed to fetch|load failed|network|offline|disconnected or cancell?ed|^Kvell didn't answer/i.test(words);
}

/** What failed when Kvell read something, in words to show: a lost connection in Kvell's, never the browser's. */
function readWords(error: unknown): string {
    const words = messageOf(error);
    return isConnectionLost(words) ? NO_ANSWER : words;
}
