/**
 * The preview's center: an example center's records held in the in-memory door (memoryDoor.js) as
 * Salesforce would hold them, read back through kvellRecords, and changed through Kvell's own save
 * sequence (kvellSave) with the door as its adapter, so a change in the preview saves, is refused,
 * drafts messages, is kept in the history and is undone as in Salesforce. Nothing leaves the page.
 *
 * previewCenter(data, { me, users, today, at, access, emails }) -> { door, saver, data(), read(), history(),
 * location(), locations(), open(id), people, peopleAlone() }. `access`, a center whose access Kvell keeps
 * itself (centers/access.js), is what `people` (People and access's calls) answers from.
 */
import { toCenterData } from 'c/kvellRecords';
import { saveSequence } from 'c/kvellSave';
import { memoryDoor } from '../door/memoryDoor';
import { recordsOf } from './asRecords';

/**
 * Sending in the preview (MSG-12): nothing leaves the page, and each message reads as Salesforce's
 * result does (D228). An email message to a teacher with an address is marked sent by email; with no
 * address it fails in words; a copied one is marked sent. The trial site sends the same way (CLOUD-580).
 */
export function sendInPreview(message, teacher) {
    if (message.Channel__c === 'Copy') return { status: 'Sent', result: 'Copied and sent by the admin.' };
    if (!teacher?.Email__c?.trim()) return { status: 'Failed', result: 'This teacher has no email address.' };
    return { status: 'Sent', result: 'Sent by email.' };
}

export function previewCenter(start, { me, users = {}, overseers, today, at = Date.now(), access, emails }) {
    // Several locations (D119) come as a list, one center's data each; nothing else changes.
    const door = memoryDoor(Array.isArray(start) ? recordsOfLocations(start) : recordsOf(start), { start: at, me, users, ...(overseers ? { overseers } : {}), ...(access ? { saved: { access }, emails } : {}) });
    let here = null; // the location shown
    let locations = [];
    let data = null;
    let seen = null;
    let alone = false; // nothing opens to whoever is signed in but People and access

    /** The records read again from the door, as Kvell in Salesforce reads them (HIST-3). */
    function read() {
        const answer = door.load(null, null, here);
        here = answer.location;
        locations = answer.locations;
        // ACCESS-52: whether the admin may erase a person's details, as Kvell in Salesforce carries it (TEACH-668).
        data = { ...toCenterData(answer.records), me, canErase: answer.canErase === true, ...(answer.peopleAndAccess ? { peopleAndAccess: answer.peopleAndAccess } : {}) };
        alone = answer.noneToOpen === true && ['all', 'ask'].includes(answer.peopleAndAccess);
        seen = answer.now;
        return data;
    }

    /** Setup's History entries made here, newest first (R16), each undone one marked. */
    function history() {
        const undone = new Set(door.history.map((h) => h.undoes).filter(Boolean));
        return door.history
            .filter((h) => h.location === here)
            .map((h) => ({ id: h.id, byId: h.byId, by: h.byId === me ? 'You' : h.by, at: h.at, day: today, label: h.label, area: h.area, action: h.action, from: h.from, undone: undone.has(h.id) }))
            .reverse();
    }

    const newSaver = () => saveSequence({
        apply: (change) => door.apply(locations.length > 1 ? { ...change, location: here } : change),
        send: (ids, label) => door.send(ids, label, { deliver: sendInPreview }),
        reload: () => read(),
        held: () => ({ data, seen }),
        today: () => today
    });
    /** Another location shown (SHOW-137): its records, its history and an Undo of its own. */
    function open(id) {
        here = id;
        saver = newSaver();
        return read();
    }

    /** People and access's page, refused by throwing as Kvell in Salesforce refuses it. */
    async function page() {
        const answer = door.accessPage();
        if (!answer.ok) throw new Error(answer.message);
        return answer;
    }
    /** Someone found by their whole name to erase, refused the same way. */
    async function find(name, number) {
        const found = door.findToErase(name, number);
        if (!found.ok) throw new Error(found.message);
        return found;
    }
    // The page here always holds the whole record, so there is nothing older to ask for.
    const people = { page, older: async () => ({ from: null, record: [] }), change: async (change) => door.changeAccess(change), finish: async () => ({ ok: true }), find, erase: async (change) => door.apply(change) };

    let saver = newSaver();
    read();
    return { door, people, peopleAlone: () => alone, read, history, open, data: () => data, location: () => here, locations: () => locations, saver: { save: (change) => saver.save(change), undoable: () => saver.undoable() } };
}

/** Several locations' records in one Salesforce: each record of `locations` ([{ id, data }]) says which it belongs to. */
export function recordsOfLocations(locations) {
    const all = {};
    for (const { id, data, chosenOnly } of locations) {
        const records = recordsOf({ ...data, center: { ...data.center, id } });
        if (chosenOnly) for (const c of records.centers) c.Only_People_Chosen__c = true;
        for (const [list, rows] of Object.entries(records)) (all[list] ??= []).push(...rows.map((r) => ({ ...r, ...(list === 'centers' ? {} : { Center__c: id }) })));
    }
    return all;
}
