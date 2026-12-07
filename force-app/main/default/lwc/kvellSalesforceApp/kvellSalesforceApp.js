import { LightningElement } from 'lwc';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import loadHistory from '@salesforce/apex/KvellController.loadHistory';
import sendMessages from '@salesforce/apex/KvellController.sendMessages';
import USER_ID from '@salesforce/user/Id';
import { toCenterData, toDoorSteps, describeChange, undoneAsChange, noticeOf } from 'c/kvellRecords';
import { draftsFor } from 'c/kvellMessages';
import { word } from 'c/kvellWords';
import { addDays, todayIn, weekdayOf } from 'c/coverageRules';

const BEFORE = 7; // days loaded before the chosen date, or from the first of its month if earlier
const AFTER = 31; // and after it; at most 61 days in all, inside the loader's 62 (ACT-3)
const LOOK_EVERY = 20000; // how often to look for changes made elsewhere while the tab is in view (HIST-11)
const NOTHING_TO_UNDO = 'Nothing to undo since you opened Kvell.';

let groups = 0; // each action's own group id, so its history entries read together

/**
 * Kvell in Salesforce: loads the center's records, turns them into the rules input, and hands
 * them to kvellApp, answering its events. Everything else lives in kvellApp so it also runs in
 * the preview with no Salesforce. The data carries the dates it covers (`range`), so kvellApp
 * shows "Loading" rather than planning a day it holds no records for.
 *
 * Every save goes through Kvell's one door (KvellController.applyChange, HIST): all or nothing,
 * with its history entry, refused with nothing saved when someone saved a record after this tab
 * read it (D93). The tab keeps the changes it made, so Undo can take them back one at a time (R15),
 * and looks for changes made elsewhere every 20 seconds while it is in view.
 */
export default class KvellSalesforceApp extends LightningElement {
    data;
    today;
    error;
    latest = 0; // the newest load; an older one finishing late is ignored
    loading = null; // the range being loaded, so repeated clicks don't load it again
    saved; // the answer to the last change sent with a token: { token, ok, error, said? }
    queue = Promise.resolve(); // changes are saved one at a time, each with its reload
    newest = null; // the newest load's promise, so a save can wait for whichever load ends last
    failed = null; // the dates the newest finished load asked for, when it failed
    seen = null; // when the records held were read, on Salesforce's clock: sent with every change (D93)
    since = null; // when this tab last looked for changes made elsewhere
    known = new Set(); // history entries this tab made or has already been told about
    undoStack = []; // this tab's own changes, newest last: { entryId, label } (R15)
    undoable = null; // what Undo would take back next: { label }, for the frame
    notice = null; // changes made elsewhere that just arrived: { text }
    history = null; // the History screen's records: { day, area, entries, more, me, loading, error }
    saving = 0; // changes under way; nothing is looked for meanwhile
    timer = null;

    connectedCallback() {
        this.openOnToday();
        this.timer = setInterval(() => this.lookForChanges(), LOOK_EVERY);
        this.onFocus = () => this.lookForChanges();
        window.addEventListener('focus', this.onFocus);
        document.addEventListener('visibilitychange', this.onFocus);
    }

    disconnectedCallback() {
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
        if (held && this.centeredOn() === utc && (`${this.today.slice(0, 7)}-01` < held.from || addDays(this.today, AFTER) > held.to)) await this.load(this.today);
    }

    /** Nothing could be loaded as Kvell opened: offered as Try again, since no screen can ask until something is held. */
    get canTryAgain() {
        return Boolean(this.error) && !this.data && !this.loading;
    }

    tryAgain() {
        this.openOnToday();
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
     * Salesforce's time is read first, then the records, so every record saved after that time is
     * one this tab hasn't seen (D93, HIST-3).
     */
    async read(date) {
        const { from, to } = windowAround(date);
        const ticket = ++this.latest;
        this.loading = { from, to };
        try {
            const stamp = await changesSince({ since: null });
            const records = await loadCenter({ fromDate: from, toDate: to });
            if (ticket !== this.latest) return;
            const data = toCenterData(records);
            this.error = undefined;
            this.today = this.centerToday(data.center.timeZone);
            // `me`: the signed-in admin, so a screen can tell their own edit from another admin's (MSG-31).
            this.data = { ...data, me: USER_ID, range: { from, to } };
            this.seen = stamp?.now ?? null;
            this.since = this.seen;
            this.failed = null;
        } catch (e) {
            if (ticket === this.latest) {
                this.error = messageOf(e);
                this.failed = { from, to };
            }
        } finally {
            if (ticket === this.latest) this.loading = null;
        }
    }

    /** Today at the center. A time zone Salesforce's browser doesn't know is shown, not hidden. */
    centerToday(timeZone) {
        try {
            return todayIn(timeZone, Date.now());
        } catch {
            this.error = `The center's time zone "${timeZone}" isn't one Kvell recognises, so "today" may be a day off. Correct it in the center's settings (for example America/New_York).`;
            return todayIn(undefined, Date.now());
        }
    }

    /**
     * Load around `date` unless it (with `from` and `to`, the first and last days that must be held
     * with it) is held or loading.
     */
    handleNeedData(event) {
        this.refreshToday();
        const { date, from = date, to = date } = event.detail;
        const held = this.loading ?? this.data?.range;
        if (!held || from < held.from || to > held.to) this.load(date);
    }

    /** A screen was chosen: today is worked out again. */
    handleShown() {
        this.refreshToday();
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
        const monday = addDays(now, 1 - weekdayOf(now));
        const monthStart = `${now.slice(0, 7)}-01`;
        const held = this.loading ?? this.data.range;
        if ((monthStart < monday ? monthStart : monday) < held.from || addDays(now, AFTER) > held.to) this.load(now);
    }

    /**
     * A change from any screen, saved only after the one before it and its reload are done, so a
     * reload never lands in the middle of another change. A change with a token is answered
     * through `saved` { token, ok, error, said? } once it and its reload are done.
     */
    handleSave(event) {
        const { change } = event.detail;
        this.queue = this.queue.then(() => this.save(change));
        return this.queue;
    }

    /**
     * Every change goes through Kvell's door as one change (HIST-1, HIST-2): a cover, a record, several
     * records (the leave screen's Accept, a teacher's usual schedule changed in one action) or a
     * removal, all saved or none, with its history entry; Undo sends the entry to take back (R15).
     * Then the records are loaded again, refused or not, so every screen shows what Salesforce now
     * holds; a refusal outlasts the reload, which would otherwise clear it. Sending messages keeps
     * its own Apex, which keeps its own history entry.
     */
    async save(change) {
        if (!['addCover', 'saveRecord', 'saveRecords', 'removeRecord', 'sendMessages', 'undo'].includes(change.type)) return;
        if (change.type === 'undo' && !this.undoStack.length) {
            if (change.token) this.saved = { token: change.token, ok: false, error: NOTHING_TO_UNDO, said: null };
            return;
        }
        const before = this.data; // the records as they were, to tell whom the change moves (R18)
        let failed = null; // { message, kind? }
        let answer = null;
        let undoing = null;
        const described = change.type === 'undo' ? null : describeChange(change, before);
        this.error = undefined;
        this.saving++;
        try {
            if (change.type === 'undo') {
                undoing = this.undoStack.at(-1);
                answer = await this.door({ undo: undoing.entryId, words: before?.words ?? {} });
            } else if (change.type === 'sendMessages') {
                await sendMessages({ messageIds: change.ids, label: described.label });
            } else {
                answer = await this.door({ ...described, group: `g${Date.now()}-${++groups}`, seen: this.seen, words: before?.words ?? {}, steps: toDoorSteps(change, before) });
            }
            if (answer && !answer.ok) failed = { message: answer.message, kind: answer.kind };
        } catch (e) {
            failed = { message: messageOf(e) };
        }
        if (answer?.ok) this.known.add(answer.entryId);
        if (change.type === 'undo' && undoing && (answer?.ok || failed?.kind === 'changed' || failed?.kind === 'refused')) {
            // Done, or never possible now (someone changed it since): the next Undo goes to the one before.
            this.undoStack.pop();
        } else if (answer?.ok && change.type !== 'undo') {
            this.undoStack.push({ entryId: answer.entryId, label: described.label });
        }
        this.undoable = this.undoStack.length ? { label: this.undoStack.at(-1).label } : null;
        // A load under way was asked for by a screen (other dates) and may have read before this
        // change: reload those dates, or they would never arrive. Otherwise keep the window held.
        const around = this.loading
            ? this.centeredOn(this.loading)
            : change.cover?.date ?? (this.data?.range ? this.centeredOn() : this.today ?? todayIn(undefined, Date.now()));
        await this.load(around);
        // A load asked for meanwhile (a screen that needs other dates) supersedes this one; wait for
        // it too, so the answer and the next change see records read after this change.
        await this.settled();
        // If the newest load failed, the records held may be from before this change: try once more.
        if (this.failed) {
            await this.load(this.centeredOn(this.failed));
            await this.settled();
        }
        const told = change.type === 'undo' ? undoneAsChange(answer?.touched, this.data) : change;
        const drafting = await this.draftMessages(before, told);
        // An undo's answer is said by the frame beside Undo, so it isn't said twice.
        if (failed && change.type !== 'undo') this.error = failed.message;
        if (drafting) this.error = this.error ? `${this.error} ${drafting}` : drafting;
        this.saving--;
        if (change.token) this.saved = { token: change.token, ok: !failed, error: failed ? failed.message : null, said: answer?.said ?? null };
    }

    /** One change through Kvell's door; its answer is { ok, entryId, ids, said?, touched? } or { ok: false, kind, message }. */
    door(change) {
        return applyChange({ change: JSON.stringify(change) });
    }

    /**
     * R18, MSG-1: once a change and its reload are done, the teachers it moved get a draft message,
     * or their unsent one changes, worked out by comparing the records before and after (kvellMessages),
     * so only what really saved is told, even after a refusal. The drafts save through the door as
     * one change of their own (not one Undo takes back: undoing the change redrafts them), and the
     * records load again so To send shows them. Nothing is sent (D30). Returns what to tell the
     * admin when a draft couldn't be saved, or ''.
     */
    async draftMessages(before, change) {
        const drafts = draftsFor({ before, after: this.data, change, today: this.today });
        if (!drafts.length) return '';
        const words = this.data?.words;
        const asChange = { type: 'saveRecords', changes: drafts.map((d) => ({ type: 'saveRecord', kind: d.kind, record: d.record })) };
        let problem = '';
        try {
            const answer = await this.door({ ...describeChange(asChange, this.data), group: `g${Date.now()}-${++groups}`, seen: this.seen, words: words ?? {}, steps: toDoorSteps(asChange, this.data) });
            if (answer.ok) this.known.add(answer.entryId);
            else problem = answer.message;
        } catch (e) {
            problem = messageOf(e);
        }
        if (problem) problem = `The change is saved, but a ${word('message', words)} to a ${word('teacher', words)} couldn't be drafted: ${problem.trim().replace(/[.!]*$/, '.')}`;
        await this.load(this.centeredOn());
        await this.settled();
        return problem;
    }

    /**
     * HIST-11, D93: changes made elsewhere since this tab last looked, asked for every 20 seconds and
     * when the tab comes back into view, only while it is in view and nothing is being saved. Any
     * that this tab didn't make reload the records quietly and are said ("Jordan's changes are in:
     * 2 covers added."). A failed look is tried again next time, unsaid.
     */
    async lookForChanges() {
        if (document.visibilityState === 'hidden' || !this.data || !this.since || this.saving || this.loading || this.looking) return;
        this.looking = true;
        try {
            const answer = await changesSince({ since: this.since });
            if (this.saving) return; // a save started meanwhile; its own reload brings the records
            const elsewhere = (answer?.entries ?? []).filter((e) => !this.known.has(e.id));
            for (const e of elsewhere) this.known.add(e.id);
            this.since = answer?.now ?? this.since;
            if (!elsewhere.length) return;
            await this.load(this.centeredOn());
            await this.settled();
            this.notice = { text: noticeOf(elsewhere, answer.me, this.data?.words) };
        } catch {
            // Looked for again in 20 seconds; a screen's own save says any real problem.
        } finally {
            this.looking = false;
        }
    }

    /** The History screen asks for a day's entries, of one area or all (R16). */
    async handleNeedHistory(event) {
        const { day, area = null } = event.detail;
        this.history = { day, area, entries: this.history?.day === day && this.history?.area === area ? this.history.entries : [], more: false, loading: true };
        try {
            const answer = await loadHistory({ day, area });
            if (this.history.day !== day || this.history.area !== area) return; // another day was asked for meanwhile
            this.history = { day, area, entries: answer.entries ?? [], more: Boolean(answer.more), me: answer.me, loading: false };
        } catch (e) {
            if (this.history.day === day && this.history.area === area) this.history = { day, area, entries: [], more: false, loading: false, error: messageOf(e) };
        }
    }

    /** The date a window of records (the one held, unless another is given) is centred on, so a reload keeps the same window. */
    centeredOn(range = this.data.range) {
        return addDays(range.to, -AFTER);
    }
}

/** The dates loaded around `date`: a week before, or from the first of its month (so the home's month, D58, is whole) if earlier. */
function windowAround(date) {
    const weekBack = addDays(date, -BEFORE);
    const monthStart = `${date.slice(0, 7)}-01`;
    return { from: monthStart < weekBack ? monthStart : weekBack, to: addDays(date, AFTER) };
}

/**
 * Salesforce's own words for what went wrong: a refusal, a validation rule, or a field error. The
 * record service puts a generic wrapper in `message` and the rule's own words in `output`, so
 * those come first.
 */
function messageOf(error) {
    const body = error?.body;
    // An entry may be { message } or the words alone; the record service may send a list as the body.
    const words = (e) => (typeof e === 'string' ? e : e?.message);
    const fieldErrors = Object.values(body?.fieldErrors ?? {}).flat();
    const outputFieldErrors = Object.values(body?.output?.fieldErrors ?? {}).flat();
    const found = [
        ...outputFieldErrors.map(words),
        ...(body?.output?.errors ?? []).map(words),
        ...(Array.isArray(body) ? body.map(words) : [words(body)]),
        ...(body?.pageErrors ?? []).map(words),
        ...fieldErrors.map(words),
        words(error)
    ].find(Boolean);
    return found ?? 'Something went wrong. Please try again.';
}
