import { LightningElement } from 'lwc';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import loadHistory from '@salesforce/apex/KvellController.loadHistory';
import sendMessages from '@salesforce/apex/KvellController.sendMessages';
import whoCanOpen from '@salesforce/apex/KvellAccess.whoCanOpen';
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
import { word, aWord } from 'c/kvellWords';
import { windowAround, centeredOn, neededForToday, holdsAll } from 'c/coverageHeld';
import { todayIn } from 'c/kvellDateTime';
import { rulesReady } from 'c/kvellRules';

const LOOK_EVERY = 20000; // how often to look for changes made elsewhere while the tab is in view (HIST-11)
const READ_ALL_EVERY = 120000; // how long after All locations was read it is read again while on screen (SHOW-141)
const READ_ONE_WITHIN = 30000; // one that takes longer can't be read, so the rest are
// ACCESS-47, as KvellLocations.NONE_TO_OPEN.
const NONE_TO_OPEN = "You don't have access to Kvell. Please ask whoever manages it at your center.";
/** SETUP-101: said, beside "Saved.", when the list can't be read again after a change saved. */
const AFTER_SAVE_UNREAD = "Who can open it couldn't be read again. Open this section again to see it.";
const LAST_LOCATION = 'kvell.location'; // where this browser remembers the location last shown (SHOW-138)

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
 */
export default class KvellSalesforceApp extends LightningElement {
    data;
    today;
    error;
    latest = 0; // the newest load; an older one finishing late is ignored
    loading = null; // the range being loaded, so repeated clicks don't load it again
    saved; // the answer to the last change sent with a token: { token, ok, error, said? }
    queue = Promise.resolve(); // the last change handed to the save sequence, answered
    newest = null; // the newest load's promise, so a save can wait for whichever load ends last
    failed = null; // the dates the newest finished load asked for, when it failed
    seen = null; // when the records held were read, on Salesforce's clock: sent with every change (D93)
    since = null; // when this tab last looked for changes made elsewhere
    known = new Set(); // history entries this tab made or has already been told about
    undoable = null; // what Undo would take back next: { label }, for the frame
    notice = null; // changes made elsewhere that just arrived: { text }
    history = null; // Setup's History records: { day, area, entries, more, me, loading, error }
    saving = 0; // changes under way; nothing is looked for meanwhile
    timer = null;
    here = { id: recall() ?? undefined }; // the location shown: { id } (undefined until a load says)
    location; // its id, for the frame
    locations = []; // every location the admin can open: [{ id, name }], by name
    leaving = false; // on the way to another location: the screens have gone, their saves are finishing
    visit = { key: 1, moved: false }; // one for each location shown, so the frame starts afresh at each
    lost = null; // the `here` that can't be opened any more, while its screens go
    shut = ''; // why nothing more can be saved: the last location the admin had can't be opened any more (ACCESS-47)
    nowhere = false; // Kvell opened with nothing the admin can open: no screens, nothing to create
    rulesUp = false; // ACT-1: the rules can answer, so the screens may draw (none before: they ask them as they draw)
    access = null; // who can open this location, once Setup asks (SETUP-100)
    overview = null; // All locations' lines, while it is on screen (SHOW-140)
    reading = null; // the reading of them, for as long as they are on screen: { ended (when) }
    fileWork = null; // the Kvell file being saved or opened, and how it went (kvellFile.fileWork)
    accessRead = null; // the newest asking of who can open it
    accessTicket = 0;
    /** @type {string | null} */
    accessOutOfDate = null; // SETUP-101: the location whose list a saved change made out of date, until one is read
    announced = ''; // the location now shown, once its records are there, for screen readers
    unsure = false; // whether a location was added can't be told: the locations are read again before another is
    unsaid = []; // what was refused on the way to another location, said there
    adding = Promise.resolve(); // the last location asked for, answered
    gone = false; // Kvell was closed: another may be showing now, so this one changes nothing they share
    saver = this.newSaver(this.here);

    newSaver(here) {
        return saveSequence({
            apply: (change) => this.door(change, here),
            send: (ids, label) => this.send(ids, label),
            reload: async (date, again) => {
                const read = here === this.here ? await this.reload(date, again) : null;
                // Never another location's records as this one's, not even when this one went meanwhile.
                if (here !== this.here || here === this.lost) throw new Error(`that ${word('location', this.data?.words)} isn't shown any more`);
                return read;
            },
            held: () => ({ data: this.data, seen: this.seen }),
            since: (seen) => this.changesSince(seen, here),
            today: () => this.today
        });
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
        this.openOnToday();
        this.onFocus = () => {
            this.lookForChanges();
            this.readAllAgain();
        };
        this.timer = setInterval(this.onFocus, LOOK_EVERY);
        window.addEventListener('focus', this.onFocus);
        document.addEventListener('visibilitychange', this.onFocus);
    }

    disconnectedCallback() {
        this.gone = true;
        this.reading = null;
        clearInterval(this.timer);
        window.removeEventListener('focus', this.onFocus);
        document.removeEventListener('visibilitychange', this.onFocus);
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
        const needed = neededForToday(this.today);
        if (!holdsAll(held, needed.from, needed.to)) await this.load(this.today);
    }

    /** Nothing could be loaded as Kvell opened: offered as Try again, since no screen can ask until something is held. */
    get canTryAgain() {
        return Boolean(this.error) && !this.data && !this.loading;
    }

    tryAgain() {
        this.openOnToday();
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
    isStale(event) {
        return event.currentTarget?.dataset?.visit !== undefined && Number(event.currentTarget.dataset.visit) !== this.visit.key;
    }

    /**
     * SETUP-109, DATA-43: a new school year's first day chosen or cleared on the screens: every read
     * from now on brings its first month's covers too, and the records are read again for it now.
     */
    newYearFrom = '';
    handleNewYear(event) {
        if (this.isStale(event)) return;
        const from = event.detail?.from || '';
        if (from === this.newYearFrom) return;
        this.newYearFrom = from;
        if (this.data?.range) this.load(this.centeredOn());
    }

    handleSwitchLocation(event) {
        if (!this.isStale(event)) this.goTo(event.detail.id);
    }

    /**
     * SHOW-137: another location chosen. The screens go first, as when another screen is chosen, so
     * every change they hold is sent or kept; once every save is answered, the other is shown with
     * nothing carried over. Every save refused on the way is said there, its draft kept for next
     * time; so is `why`, when the admin didn't choose it.
     */
    async goTo(id, why = '') {
        if (!id || this.leaving || this.gone || id === this.here.id) return;
        const from = this.nameOf(this.here.id);
        const name = this.nameOf(id); // before a read on the way may say it can't be opened
        this.leaving = true;
        this.error = undefined;
        this.unsaid = [];
        let last;
        let added;
        do {
            await drawn();
            last = this.queue;
            added = this.adding;
            await last;
            await added;
            await drawn();
        } while (last !== this.queue || added !== this.adding);
        const refused = [...new Set(this.unsaid)].join(' ');
        this.open(id, [why, refused && `${from ? `${from}: ` : ''}${refused}`].filter(Boolean).join(' '), name);
    }

    nameOf(id) {
        return this.locations.find((l) => l.id === id)?.name;
    }

    /** A refusal: shown at once, and on the way to another location said there too, since what shows here is going. */
    refused(words) {
        this.error = words;
        if (this.leaving) this.unsaid = [...this.unsaid, words];
    }

    /** The location shown from now on, loaded from scratch. */
    open(id, said = '', name = this.nameOf(id)) {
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
        this.access = null;
        this.overview = null;
        this.reading = null;
        this.error = undefined;
        this.notice = said ? { text: said } : null;
        this.announced = '';
        return this.openOnToday();
    }

    /** SETUP-98: a location added from Setup, once the changes before it are saved, then shown. */
    async handleAddLocation(event) {
        if (this.isStale(event) || this.leaving) return;
        const { name, token } = event.detail;
        if (this.shut) {
            this.notAdded(token, this.shut);
            return;
        }
        const { here } = this;
        let made = null;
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
            const answer = await this.door(newLocationChange(name, this.data, this.seen), here);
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
    async handleRemoveLocation(event) {
        if (this.isStale(event) || this.leaving) return;
        const { token } = event.detail;
        if (this.shut) {
            this.notAdded(token, this.shut);
            return;
        }
        const { here } = this;
        const name = this.nameOf(here.id);
        let gone = false;
        this.adding = Promise.all([this.queue, this.adding]).then(async () => {
            if (here !== this.here) return;
            this.begin();
            let answer;
            do {
                // One opened from a file goes over several calls: there may be a lot in it (FILE-10).
                answer = await this.door(removeLocationChange(this.data, this.seen), here);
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

    notAdded(token, words) {
        this.refused(words);
        this.saved = { token, ok: false, error: words, said: null };
    }

    load(date) {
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
    async read(date) {
        const { from, to } = windowAround(date);
        const ticket = ++this.latest;
        const { here } = this;
        this.loading = { from, to };
        try {
            // DATA-43: with a new school year being prepared, its first month's covers come too. The rules
            // are made ready alongside, so they answer before any screen draws from these records.
            const [answer] = await Promise.all([loadCenter({ fromDate: from, toDate: to, locationId: here.id, firstDay: this.newYearFrom || undefined }), rulesReady()]);
            this.rulesUp = true; // ready now, if only after Try again
            if (ticket !== this.latest) return;
            const arrived = answer?.location ?? undefined;
            const last = this.nameOf(here.id) ?? here.name;
            if (!arrived && (answer?.noneToOpen || (here.id && this.data))) {
                this.letOut(last, { from, to });
                return;
            }
            const back = Boolean(this.shut); // let back in (ACCESS-47)
            this.shut = '';
            this.nowhere = false;
            this.locations = answer?.locations ?? [];
            const data = toCenterData(answer?.records ?? {});
            const another = here.id && arrived && arrived !== here.id;
            // Said of one that was shown or chosen; one only remembered from before just isn't opened (SHOW-138).
            const why = another && (this.data || this.visit.moved) ? `${last ?? `That ${word('location', data.words)}`} is no longer available.` : '';
            if (another && this.data) {
                // Its screens go first, as for any switch; not waited for, since a save they hand over may wait for this read.
                this.lost = here;
                this.goTo(arrived, why);
                return;
            }
            here.id = arrived;
            this.location = arrived;
            if (!this.gone) {
                showLocation(arrived); // its own drafts, before any screen can show them (SHOW-137)
                if (this.locations.length > 1) remember(arrived);
            }
            if (this.visit.moved && !this.visit.said) {
                this.visit = { ...this.visit, said: true };
                // With what was refused on the way here, if anything was (SHOW-137).
                if (why) this.notice = { text: [why, this.notice?.text].filter(Boolean).join(' ') };
                this.announced = `Now showing ${this.nameOf(arrived) ?? data.center.name}.`;
            }
            this.error = undefined;
            this.today = this.centerToday(data.center.timeZone);
            // `me`: the signed-in admin, so a screen can tell their own edit from another admin's (MSG-31).
            this.data = { ...data, me: USER_ID, range: { from, to } };
            this.seen = answer?.now ?? null;
            this.since = this.seen;
            this.failed = null;
            // All locations, on screen meanwhile, held nothing or what couldn't be read (SHOW-141).
            if (back && this.reading) this.readAll();
        } catch (e) {
            if (ticket === this.latest) {
                this.error = messageOf(e);
                this.failed = { from, to };
            }
        } finally {
            if (ticket === this.latest) this.loading = null;
        }
    }

    /**
     * ACCESS-47: there is a location, but none the admin can open. What is on screen stays as it was
     * and saves nothing more; with nothing on screen, that is all there is. Never "Set up Kvell".
     */
    letOut(last, range) {
        this.locations = [];
        if (this.data) {
            this.shut = `${last ?? this.data.center.name} is no longer available. Changes can't be saved.`;
            this.error = this.shut;
            this.failed = range;
            return;
        }
        this.nowhere = true;
        this.error = [NONE_TO_OPEN, this.notice?.text].filter(Boolean).join(' ');
    }

    /** Today at the center. A time zone Salesforce's browser doesn't know is shown, not hidden. */
    centerToday(timeZone) {
        try {
            return todayIn(timeZone, Date.now());
        } catch {
            this.error = "The center's time zone isn't recognized, so today's date may be wrong. Please correct it in Setup.";
            return todayIn(undefined, Date.now());
        }
    }

    /**
     * Load around `date` unless it (with `from` and `to`, the first and last days that must be held
     * with it) is held or loading.
     */
    handleNeedData(event) {
        if (this.isStale(event)) return;
        this.refreshToday();
        const { date, from = date, to = date } = event.detail;
        const held = this.loading ?? this.data?.range;
        if (!held || from < held.from || to > held.to) this.load(date);
    }

    /** A screen was chosen: today is worked out again. */
    handleShown(event) {
        if (this.isStale(event)) return;
        this.refreshToday();
        if (event.detail?.screen === 'locations') this.readAll();
        else this.overview = this.reading = null;
    }

    // ---------- every location (SHOW-140, SHOW-141) ----------

    /** Every location's counts today, read one at a time as its own screens read them; nothing read is kept but the counts. */
    async readAll() {
        const reading = { ended: null };
        this.reading = reading;
        // The lines are the locations the last answer named (one may be added or taken away meanwhile),
        // each as it was until it is read again.
        const follow = (locations) => {
            if (reading !== this.reading || !locations?.length) return;
            const last = this.overview ?? [];
            this.overview = locations.map(({ id, name }) => ({ ...(last.find((r) => r.id === id) ?? { loading: true }), id, name }));
        };
        follow(this.locations);
        const read = new Set();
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
            this.overview = this.overview.map((row) => (row.id === id ? { id, name: row.name, ...found } : row));
        }
        reading.ended = Date.now();
    }

    /** Read again two minutes after the last reading ended, never while one is under way. */
    readAllAgain() {
        if (this.reading?.ended && document.visibilityState !== 'hidden' && Date.now() - this.reading.ended >= READ_ALL_EVERY) this.readAll();
    }

    /** The lines as shown: the location on screen's own from the records its screens show, so they agree. */
    get lines() {
        return this.overview?.map((r) => {
            const counts = this.ownCounts(r.id);
            return counts ? { id: r.id, name: r.name, counts } : r;
        }) ?? null;
    }

    /** The shown location's counts, when what it holds reaches today; null for any other. */
    ownCounts(id) {
        const { data, today } = this;
        return id === this.here.id && data && holdsAll(data.range, today, today) ? atAGlance({ data, today }) : null;
    }

    /** One location's records and its today, read over the dates its own screens open with (openOnToday); `follow` is told the locations each answer names. */
    async readOne(id, follow) {
        const read = async (date) => {
            const { from, to } = windowAround(date);
            const answer = await loadCenter({ fromDate: from, toDate: to, locationId: id });
            follow(answer?.locations);
            if (answer?.location !== id) throw new Error('another location answered');
            return { ...toCenterData(answer.records), range: { from, to } };
        };
        let data = await read(todayIn(undefined, Date.now()));
        let today;
        try {
            today = todayIn(data.center.timeZone, Date.now());
        } catch {
            today = todayIn(undefined, Date.now());
        }
        const needed = neededForToday(today);
        if (!holdsAll(data.range, needed.from, needed.to)) data = await read(today);
        return { data, today };
    }

    // ---------- the Kvell file (docs/protocol/file.md) ----------

    /** One at a time, and it goes on whatever screen or location is shown meanwhile. */
    async handleFile(event) {
        if (this.isStale(event)) return;
        const { detail } = event;
        if (detail.do === 'go') {
            this.fileWork = null;
            this.goTo(detail.location);
            return;
        }
        if (this.fileWork?.doing) return;
        if (this.shut) {
            this.fileWork = { did: detail.do, error: this.shut };
            return;
        }
        const show = (work) => {
            if (!this.gone) this.fileWork = work;
        };
        show({ doing: detail.do, done: 0, total: 0 }); // before anything is waited for, so pressed twice it is asked once
        await this.queue; // what was typed before it is in the file
        await fileWork(this.fileDoor(), detail, { location: this.here.id ?? null, words: this.data?.words ?? {}, savedAt: new Date(Date.now()).toISOString(), others: this.locations.map((l) => l.name) }, show, (e) => (outcomeUnknown(e) ? 'The connection was lost. Please try again.' : messageOf(e)));
        // The new location is in the list of them, wherever the admin is by now.
        if (detail.do === 'open' && !this.gone && !this.leaving && this.data) this.load(this.centeredOn());
    }

    fileDoor() {
        return {
            part: (locationId, kind, afterId) => readPart({ locationId, kind, afterId }),
            look: async (locationId, since) => changesSince({ since, locationId }),
            soFar: async (group) => {
                let found = null;
                let part;
                do {
                    part = await soFar({ fileGroup: group, afterId: part?.next ?? null }); // in pages: a large file's is too much at once
                    if (part) found = { location: part.location, refs: { ...found?.refs, ...part.refs } };
                } while (part?.next);
                return found;
            },
            apply: (change) => applyChange({ change: JSON.stringify(change) })
        };
    }

    // ---------- who can open this location (SETUP-100) ----------

    handleNeedAccess(event) {
        if (this.isStale(event)) return;
        // Opened again: a problem held from before isn't shown meanwhile; "Loading…" is, until it's read.
        if (this.access?.error) this.access = null;
        this.readAccess();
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
        let access;
        try {
            access = await whoCanOpen({ locationId: here.id });
            // Only the newest asking is from after every change saved: one asked before a save, answered
            // after it, holds the list as it was, and leaves it out of date.
            if (ticket === this.accessTicket && this.accessOutOfDate === here.id) this.accessOutOfDate = null;
        } catch (e) {
            // SETUP-101: after a change saved, the list held is from before it, so it isn't shown beside
            // "Saved.", whichever read fails (Setup's, the 20-second look, or one after a refusal).
            access = this.accessOutOfDate === here.id ? { error: AFTER_SAVE_UNREAD } : { ...this.access, error: messageOf(e) };
        }
        if (here === this.here && ticket === this.accessTicket) this.access = access;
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
            now = todayIn(this.data.center.timeZone, Date.now());
        } catch {
            now = todayIn(undefined, Date.now());
        }
        if (now === this.today) return;
        this.today = now;
        const needed = neededForToday(now);
        if (!holdsAll(this.loading ?? this.data.range, needed.from, needed.to)) this.load(now);
    }

    /**
     * A change from any screen, handed to the save sequence (kvellSave), which saves it only after
     * the one before it and its reloads are done, so a reload never lands in the middle of another
     * change. A change with a token is answered through `saved` { token, ok, error, said? } once it
     * and its reloads are done. A refusal outlasts the reload, which would otherwise clear it. The
     * change carries when the records it was worked out from were read, taken as it arrives, so a
     * change made elsewhere meanwhile is refused rather than written over (D93).
     */
    handleSave(event) {
        if (this.isStale(event)) return undefined;
        const { change } = event.detail;
        const { here } = this;
        if (this.shut) {
            // ACCESS-47: said, and kept where it was typed.
            this.queue = this.queue.then(() => {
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
        const said = (result) => {
            if (here === this.here) this.saidAfter(change, result);
        };
        this.queue = this.saver.save(change, { begin, seen: this.seen }).then(
            async (result) => {
                // Read again before the answer, so the screen goes from one to the other (SETUP-101).
                if (change.type === 'whoOpens' && here === this.here) {
                    if (result?.ok) this.accessOutOfDate = here.id;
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
        this.error = undefined;
        this.saving++;
    }

    /** The answer to a change, once it and its reloads are done. An undo's answer is said by the frame beside Undo, so it isn't said twice. */
    saidAfter(change, result) {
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
            if (change.token) this.saved = { token: change.token, ok: false, error: result.message, said: null };
            return;
        }
        for (const id of result.entryIds) this.known.add(id);
        this.undoable = this.saver.undoable();
        // A change whose outcome can't be told says so, in words of its own (SHOW-134, MSG-42).
        const unknown = !result.ok && (result.unknown || result.answer?.unknown);
        const failed = result.ok ? null : unknown ? unknownWords(change) : this.shut || result.message || messageOf(null);
        // An undo refused is said beside Undo, unless that frame is going.
        if (failed && (change.type !== 'undo' || this.leaving)) this.refused(failed);
        if (result.draftProblem) {
            const { error } = this;
            this.refused(result.draftProblem);
            if (error) this.error = `${error} ${result.draftProblem}`;
        }
        if (this.shut) this.error = this.shut;
        this.saving--;
        if (change.token) this.saved = { token: change.token, ok: !failed, error: failed, said: result.said };
    }

    /**
     * The Aura adapter for kvellSave: one change through Kvell's door; its answer is { ok, entryId, ids,
     * said?, touched? } or { ok: false, kind, message }. What Salesforce threw is said in its own words.
     */
    async door(change, here) {
        try {
            return await applyChange({ change: JSON.stringify({ ...change, location: here.id }) });
        } catch (e) {
            // The call itself failed (Salesforce's own time limit, the network): whether it saved
            // can't be told, which is said as such, not as a refusal (SHOW-134).
            return { ok: false, unknown: outcomeUnknown(e), message: messageOf(e) };
        }
    }

    /**
     * The history entries saved since `seen` (HIST-11's own ask), for the save sequence to tell
     * whether they were all this tab's; null when there may be more than the 50 it answers with.
     */
    async changesSince(seen, here) {
        const answer = await changesSince({ since: seen, locationId: here.id });
        const entries = answer?.entries ?? [];
        return entries.length >= 50 ? null : entries;
    }

    /** Sending messages keeps its own Apex, which keeps its own history entry (MSG-12, HIST-14). */
    async send(ids, label) {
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
    async reload(date, again) {
        let around;
        if (again && this.failed) around = centeredOn(this.failed);
        else if (this.loading) around = centeredOn(this.loading);
        else around = date ?? (this.data?.range ? this.centeredOn() : this.today ?? todayIn(undefined, Date.now()));
        await this.load(around);
        await this.settled();
        if (this.failed && !again) throw new Error(this.error);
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
                if (this.shut) this.error = this.shut; // whatever the load said of itself
                return;
            }
            const answer = await changesSince({ since: this.since, locationId: here.id });
            if (here !== this.here) return; // another location is shown now
            if (this.saving) return; // a save started meanwhile; its own reload brings the records
            const elsewhere = (answer?.entries ?? []).filter((e) => !this.known.has(e.id));
            for (const e of elsewhere) this.known.add(e.id);
            this.since = answer?.now ?? this.since;
            if (!elsewhere.length) return;
            await this.load(this.centeredOn());
            await this.settled();
            if (here !== this.here || this.shut) return;
            this.notice = { text: noticeOf(elsewhere, answer.me, this.data?.words) };
            if (this.access) this.readAccess();
        } catch {
            // Looked for again in 20 seconds; a screen's own save says any real problem.
        } finally {
            this.looking = false;
        }
    }

    /** Setup's History asks for a day's entries, of one area or all (R16). */
    async handleNeedHistory(event) {
        if (this.isStale(event)) return;
        const { day, area = null } = event.detail;
        const { here } = this;
        this.history = { day, area, entries: this.history?.day === day && this.history?.area === area ? this.history.entries : [], more: false, loading: true };
        try {
            const answer = await loadHistory({ day, area, locationId: here.id });
            if (here !== this.here || this.history.day !== day || this.history.area !== area) return; // another day was asked for meanwhile
            this.history = { day, area, entries: answer.entries ?? [], more: Boolean(answer.more), me: answer.me, loading: false };
        } catch (e) {
            if (here === this.here && this.history.day === day && this.history.area === area) this.history = { day, area, entries: [], more: false, loading: false, error: messageOf(e) };
        }
    }

    /** The date a window of records (the one held, unless another is given) is centred on, so a reload keeps the same window. */
    centeredOn(range = this.data.range) {
        return centeredOn(range);
    }
}

/** What `promise` gives, unless it takes longer than this. */
function within(ms, promise) {
    let timer;
    const late = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('too long')), ms);
    });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Once the screens have been drawn again (and a screen that went has handed its saves over). */
function drawn() {
    return new Promise((resolve) => setTimeout(resolve));
}

/** SHOW-138: the location this browser last showed. A browser that keeps nothing just opens the first. */
function recall() {
    try {
        return window.localStorage.getItem(LAST_LOCATION);
    } catch {
        return null;
    }
}

function remember(id) {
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
function messageOf(error) {
    const body = error?.body;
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

/** What is said when Kvell can't tell whether a change went through (a call that failed on its own time limit). */
export function unknownWords(change) {
    return change?.type === 'sendMessages'
        ? "That may not have been sent. Please check Sent before sending again."
        : "That may not have saved. Please check before trying again.";
}

/**
 * A call that failed on its own, not refused by Kvell: Salesforce's time limit, or the network gone.
 * Whether the change went through can't be told then (SHOW-134). A refusal Kvell's Apex gives in its
 * own words is a clear answer, not one of these.
 */
export function outcomeUnknown(error) {
    if (error === undefined || error === null) return true;
    // A governor limit (LimitException, "Apex CPU time limit exceeded") rolls everything back: a clear
    // refusal, nothing saved. Only the call itself failing leaves the outcome unknown.
    const words = messageOf(error);
    if (/LimitException|limit exceeded/i.test(words)) return false;
    return /timed? ?out|failed to fetch|network|offline/i.test(words);
}
