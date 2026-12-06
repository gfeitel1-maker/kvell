import { LightningElement } from 'lwc';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import addCover from '@salesforce/apex/KvellController.addCover';
import sendMessages from '@salesforce/apex/KvellController.sendMessages';
import { createRecord, updateRecord, deleteRecord } from 'lightning/uiRecordApi';
import { toCenterData, toRecordFields, linkChanges } from 'c/kvellRecords';
import { draftsFor } from 'c/kvellMessages';
import { word } from 'c/kvellWords';
import { addDays, todayIn, weekdayOf } from 'c/coverageRules';

const BEFORE = 7; // days loaded before the chosen date, or from the first of its month if earlier
const AFTER = 31; // and after it; at most 61 days in all, inside the loader's 62 (ACT-3)

/**
 * Kvell in Salesforce: loads the center's records, turns them into the rules input, and hands
 * them to kvellApp, answering its events. Everything else lives in kvellApp so it also runs in
 * the preview with no Salesforce. The data carries the dates it covers (`range`), so kvellApp
 * shows "Loading" rather than planning a day it holds no records for.
 */
export default class KvellSalesforceApp extends LightningElement {
    data;
    today;
    error;
    latest = 0; // the newest load; an older one finishing late is ignored
    loading = null; // the range being loaded, so repeated clicks don't load it again
    saved; // the answer to the last change sent with a token: { token, ok, error }
    queue = Promise.resolve(); // changes are saved one at a time, each with its reload
    newest = null; // the newest load's promise, so a save can wait for whichever load ends last
    failed = null; // the dates the newest finished load asked for, when it failed

    connectedCallback() {
        this.openOnToday();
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

    async read(date) {
        const { from, to } = windowAround(date);
        const ticket = ++this.latest;
        this.loading = { from, to };
        try {
            const records = await loadCenter({ fromDate: from, toDate: to });
            if (ticket !== this.latest) return;
            const data = toCenterData(records);
            this.error = undefined;
            this.today = this.centerToday(data.center.timeZone);
            this.data = { ...data, range: { from, to } };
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
     * through `saved` { token, ok, error } once it and its reload are done.
     */
    handleSave(event) {
        const { change } = event.detail;
        this.queue = this.queue.then(() => this.save(change));
        return this.queue;
    }

    /**
     * Covers go through Kvell's Apex (its refusals in their own words); every other record through
     * Salesforce's record service, which applies each admin's access and the validation rules.
     * Several records (saveRecords: the leave screen's Accept, or a teacher's usual schedule changed
     * in one action, which may also remove blocks) save in order, each only after the one before,
     * stopping at the first refusal. Then the records are loaded again, refused or not, so every screen shows what
     * Salesforce now holds: a refusal leaves the records as they were, and a save done only in part
     * shows as what was made. The refusal outlasts the reload, which would otherwise clear it.
     */
    async save(change) {
        if (!['addCover', 'saveRecord', 'saveRecords', 'removeRecord', 'sendMessages'].includes(change.type)) return;
        const before = this.data; // the records as they were, to tell whom the change moves (R18)
        let failed = null; // { error }: a rejection may carry no value at all
        this.error = undefined;
        try {
            if (change.type === 'addCover') {
                const { teacherId, roomId, date, start, end } = change.cover;
                await addCover({ teacherId, roomId, coverDate: date, startTime: start, endTime: end });
            } else if (change.type === 'saveRecords') {
                for (const c of change.changes) {
                    if (c.type === 'removeRecord') await deleteRecord(c.id);
                    else await this.saveRecord(c.kind, c.record);
                }
            } else if (change.type === 'sendMessages') await sendMessages({ messageIds: change.ids });
            else if (change.type === 'saveRecord') await this.saveRecord(change.kind, change.record);
            else await deleteRecord(change.id);
        } catch (e) {
            failed = { error: e };
        }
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
        const drafting = await this.draftMessages(before, change);
        if (failed) this.error = messageOf(failed.error);
        if (drafting) this.error = this.error ? `${this.error} ${drafting}` : drafting;
        if (change.token) this.saved = { token: change.token, ok: !failed, error: failed ? messageOf(failed.error) : null };
    }

    /**
     * R18, MSG-1: once a change and its reload are done, the teachers it moved get a draft message,
     * or their unsent one changes, worked out by comparing the records before and after (kvellMessages),
     * so only what really saved is told, even after a refusal part way. The drafts save through the
     * record service, and the records load again so To send shows them. Nothing is sent (D30).
     * Returns what to tell the admin when a draft couldn't be saved, or ''.
     */
    async draftMessages(before, change) {
        const drafts = draftsFor({ before, after: this.data, change, today: this.today });
        if (!drafts.length) return '';
        let problem = '';
        try {
            for (const d of drafts) await this.saveRecord(d.kind, d.record);
        } catch (e) {
            problem = `The change is saved, but a ${word('message', this.data?.words)} to a ${word('teacher', this.data?.words)} couldn't be drafted: ${messageOf(e).trim().replace(/[.!]*$/, '.')}`;
        }
        await this.load(this.centeredOn());
        await this.settled();
        return problem;
    }

    /** Create or update one record; a room's age groups and a special day's rooms are links. */
    async saveRecord(kind, record) {
        const { ageGroupIds, roomIds, ...fields } = record;
        const { apiName, fields: values } = toRecordFields(kind, fields);
        const id = values.Id ? (await updateRecord({ fields: values }), values.Id) : (await createRecord({ apiName, fields: values })).id;
        const links = kind === 'room' && ageGroupIds ? ['roomAgeGroups', ageGroupIds] : kind === 'specialDay' && roomIds ? ['specialDayRooms', roomIds] : null;
        if (!links) return;
        // Worked out from the links Salesforce holds now, not those held on screen, which may be out
        // of date (a reload that failed, another admin's change), so no link is made twice.
        // A new record has no links yet.
        const dayDate = kind === 'specialDay' ? record.date ?? this.data?.center?.specialDays?.find((d) => d.id === id)?.date : undefined;
        const held = values.Id ? await this.currentLinks(dayDate) : undefined;
        const { add, remove } = linkChanges(links[0], id, links[1], held);
        try {
            // A link refused as a copy was just made by another admin saving at the same moment:
            // it exists, so that is done (DATA-8), and the reload after the save shows it.
            for (const link of add) await createRecord(link).catch(unlessCopy);
        } catch (e) {
            // A new special day whose rooms weren't all linked is taken away again (its links go
            // with it), because a closed day with no rooms reads as the whole center closed. If that
            // fails too, both are said: the day is still there, half made, for the admin to check.
            if (kind === 'specialDay' && !values.Id) {
                const kept = await deleteRecord(id).then(() => false, () => true);
                if (kept) throw new Error(`${messageOf(e).trim().replace(/[.!]*$/, '.')} The new special day couldn't be removed, so check it in Setup.`, { cause: e });
            }
            throw e;
        }
        for (const linkId of remove) await deleteRecord(linkId);
    }

    /**
     * The links Salesforce holds now. A room's age group links come whole with any load; a special
     * day's rooms come with special days from the load's first date on, so load around its date.
     */
    async currentLinks(date) {
        const around = date ?? (this.data?.range ? this.centeredOn() : this.today ?? todayIn(undefined, Date.now()));
        const { from, to } = windowAround(around);
        return toCenterData(await loadCenter({ fromDate: from, toDate: to })).links;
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
 * Passes over Salesforce's refusal of a duplicate value (a link's unique key, the only unique field
 * a link has); any other failure is thrown on. The record service may put the code among the
 * record's errors, the field's errors, or send a list as the body.
 */
function unlessCopy(error) {
    const body = error?.body;
    const entries = [
        ...(body?.output?.errors ?? []),
        ...Object.values(body?.output?.fieldErrors ?? {}).flat(),
        ...(Array.isArray(body) ? body : [])
    ];
    if (entries.some((e) => e?.errorCode === 'DUPLICATE_VALUE')) return;
    throw error;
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
