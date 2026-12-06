import { LightningElement } from 'lwc';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import addCover from '@salesforce/apex/KvellController.addCover';
import { createRecord, updateRecord, deleteRecord } from 'lightning/uiRecordApi';
import { toCenterData, toRecordFields, linkChanges } from 'c/kvellRecords';
import { addDays, todayIn } from 'c/coverageRules';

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

    connectedCallback() {
        this.openOnToday();
    }

    /**
     * The first load centres on UTC's date, because the center's time zone arrives with its records.
     * On the last evening of a month in the Americas UTC is already on the 1st, so the center's month
     * (D58) isn't whole: then load once more around the center's today.
     */
    async openOnToday() {
        const utc = todayIn(undefined, Date.now());
        await this.load(utc);
        // Only when what is held is still this load's (a screen may have asked for other dates meanwhile).
        const held = this.data?.range;
        if (held && this.centeredOn() === utc && `${this.today.slice(0, 7)}-01` < held.from) await this.load(this.today);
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
        } catch (e) {
            if (ticket === this.latest) this.error = messageOf(e);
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
        const { date, from = date, to = date } = event.detail;
        const held = this.loading ?? this.data?.range;
        if (!held || from < held.from || to > held.to) this.load(date);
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
        if (!['addCover', 'saveRecord', 'saveRecords', 'removeRecord'].includes(change.type)) return;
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
            } else if (change.type === 'saveRecord') await this.saveRecord(change.kind, change.record);
            else await deleteRecord(change.id);
        } catch (e) {
            failed = { error: e };
        }
        const around = change.cover?.date ?? (this.data?.range ? this.centeredOn() : this.today ?? todayIn(undefined, Date.now()));
        await this.load(around);
        // A load asked for meanwhile (a screen that needs other dates) supersedes this one; wait for
        // it too, so the answer and the next change see records read after this change.
        await this.settled();
        if (failed) this.error = messageOf(failed.error);
        if (change.token) this.saved = { token: change.token, ok: !failed, error: failed ? messageOf(failed.error) : null };
    }

    /** Create or update one record; a room's age groups and a special day's rooms are links. */
    async saveRecord(kind, record) {
        const { ageGroupIds, roomIds, ...fields } = record;
        const { apiName, fields: values } = toRecordFields(kind, fields);
        const id = values.Id ? (await updateRecord({ fields: values }), values.Id) : (await createRecord({ apiName, fields: values })).id;
        const links = kind === 'room' && ageGroupIds ? ['roomAgeGroups', ageGroupIds] : kind === 'specialDay' && roomIds ? ['specialDayRooms', roomIds] : null;
        if (!links) return;
        const { add, remove } = linkChanges(links[0], id, links[1], this.data?.links);
        try {
            for (const link of add) await createRecord(link);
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

    /** The date the records held are centred on, so a reload keeps the same window. Only once records are held. */
    centeredOn() {
        return addDays(this.data.range.to, -AFTER);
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
    const fieldErrors = Object.values(body?.fieldErrors ?? {}).flat();
    const outputFieldErrors = Object.values(body?.output?.fieldErrors ?? {}).flat();
    const found = [
        ...outputFieldErrors.map((e) => e.message),
        ...(body?.output?.errors ?? []).map((e) => e.message),
        body?.message,
        ...(body?.pageErrors ?? []).map((e) => e.message),
        ...fieldErrors.map((e) => e.message),
        error?.message
    ].find(Boolean);
    return found ?? 'Something went wrong. Please try again.';
}
