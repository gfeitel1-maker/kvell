/**
 * The preview's center: an example center's records held in the in-memory door (memoryDoor.js) as
 * Salesforce would hold them, read back through kvellRecords, and changed through Kvell's own save
 * sequence (kvellSave) with the door as its adapter, so a change in the preview saves, is refused,
 * drafts messages, is kept in the history and is undone as in Salesforce. Only an installed center forwards snapshots to its own storage adapter.
 *
 * previewCenter(data, { me, users, today, at, access, emails }) -> { door, saver, data(), read(), load(id), history(),
 * location(), locations(), open(id), people, person, peopleAlone() }. `access`, a center whose access Kvell keeps
 * itself (centers/access.js), with who has several jobs there (`joined`, centers/joined.js), is what `people` (People and access's calls) answers from. `move` opens the center's move to
 * it: a made-up Cloudflare setting ({ setting, old }), answered as Cloudflare answers it, or { calls }, played (centers/move.js).
 */
import { toCenterData } from 'c/kvellRecords';
import { departmentsOf, refreshDepartments, sendTaken } from 'c/kvellPersonDesk';
import { saveSequence } from 'c/kvellSave';
import { memoryDoor } from '../door/memoryDoor';
import { moveDesk } from '../door/moveDesk.ts';
import { recordsOf } from './asRecords';
import { addDays } from './centers/people.js';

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

// One fixed demonstration center. Never reinterpret a snapshot with a different
// authority model (joined jobs or managed access) as an unrestricted installation.
function storedDoor(storage, records, options) {
    const value = storage.value;
    if (value !== null) {
        const state = value?.state;
        const lists = Object.keys(memoryDoor().records);
        if (value?.version !== 1 || !state || typeof state !== 'object' || 'access' in state || 'joined' in state ||
            ![state.time, state.n, state.idLast].every(n => Number.isSafeInteger(n) && n >= 0) ||
            ![state.touched, state.chosen, state.removed, value.history].every(Array.isArray) ||
            !value.history.every(h => typeof h?.id === 'string' && Number.isFinite(Date.parse(h.at)) && Array.isArray(h.records)) ||
            !lists.every(key => Array.isArray(value.records?.[key]) && value.records[key].every(row => typeof row?.Id === 'string')) ||
            Object.keys(value.records).length !== lists.length) {
            throw new Error('Unrecognized school data.');
        }
    }
    const saved = value && { ...value.state, history: value.history };
    const door = memoryDoor(value?.records ?? records, { ...options, clock: Date.now, saved });
    // Form submissions, file restore and location changes also call the door
    // directly. Snapshot only completed mutations, including erase and undo.
    for (const method of ['apply', 'send']) {
        const change = door[method];
        door[method] = (...args) => {
            const answer = change(...args);
            if (answer.ok) storage.save({ version: 1, records: door.records, state: door.state(), history: door.history });
            return answer;
        };
    }
    return door;
}

export function previewCenter(start, { me, users = {}, overseers, today, at = Date.now(), access, joined, emails = {}, move, storage }) {
    // Several locations (D119) come as a list, one center's data each; nothing else changes.
    const records = Array.isArray(start) ? recordsOfLocations(start) : recordsOf(start);
    const options = { start: at, me, users, emails, ...(overseers ? { overseers } : {}), ...(access ? { saved: { access, ...(joined ? { joined } : {}) } } : {}) };
    if (storage && (access || joined || move)) throw new Error('This school needs its original access settings.');
    const door = storage ? storedDoor(storage, records, options) : memoryDoor(records, options);
    const desk = move?.setting ? deskOver(door, { users, emails, ...move }) : null;
    /** A change to the door; an erasure takes what was typed into the move away too. */
    const apply = (change) => {
        const answer = door.apply(change);
        if (answer.ok && change.erase) desk?.dropTyped();
        return answer;
    };
    const mover = desk?.callsFor({ id: me, email: emails[me], name: users[me] }) ?? move?.calls;
    let here = null; // the location shown
    let locations = [];
    let data = null;
    let seen = null;
    let redo = null; // whose times are to be worked out again (DATA-76), as last read
    let alone = false; // nothing opens to whoever is signed in but People and access

    /** When someone can't be here (R61) is told for days asked for, so where someone may have several jobs the months around today are. */
    const load = (location) => (access ? door.load(addDays(today, -62), addDays(today, 93), location) : door.load(null, null, location));

    /** The records read again from the door, as Kvell in Salesforce reads them (HIST-3). */
    function read() {
        const answer = load(here);
        here = answer.location;
        locations = answer.locations;
        // ACCESS-52: whether the admin may erase a person's details, as Kvell in Salesforce carries it (TEACH-668).
        data = { ...toCenterData(answer.records), me, canErase: answer.canErase === true, ...(answer.notHere ? { notHere: answer.notHere } : {}), ...(answer.mayHaveChanged ? { mayHaveChanged: answer.mayHaveChanged } : {}), ...(answer.peopleAndAccess ? { peopleAndAccess: answer.peopleAndAccess } : {}), ...departmentsOf(answer), ...(mover?.shows() ? { move: true } : {}) };
        alone = answer.noneToOpen === true && ['all', 'ask', 'one'].includes(answer.peopleAndAccess);
        seen = answer.now;
        redo = answer.redo ?? null;
        return data;
    }

    /** DATA-76: those marked here worked out after a change, as the Salesforce frame does; not on opening, so that a center can show what is said meanwhile (SHOW-823). */
    async function redoTaken() {
        const marked = redo;
        redo = null;
        if (marked) await sendTaken(data, marked, seen, async (change) => door.apply({ ...change, location: here }));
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
        apply: (change) => apply(locations.length > 1 ? { ...change, location: here } : change),
        send: (ids, label) => door.send(ids, label, { deliver: sendInPreview }),
        reload: () => read(),
        held: () => ({ data, seen }),
        today: () => today,
        redo: redoTaken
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
    const people = { page, older: async () => ({ from: null, record: [] }), change: async (change) => door.changeAccess(change), finish: async () => ({ ok: true }), find, jobs: async (job) => door.jobsOf(job), opensSeveral: () => locations.length > 1, erase: async (change) => apply(change) };

    // One person with jobs in several departments, asked as Kvell in Salesforce asks it (c/kvellPersonDesk).
    const person = {
        jobs: async (job) => door.jobsOf(job),
        cards: async (location) => {
            const answer = load(location);
            return { location: answer.location, now: answer.now, data: toCenterData(answer.records), today };
        },
        change: async (change) => door.changePerson(change),
        seen: async () => seen,
        again: async () => {
            read();
            await redoTaken();
        },
        workOut: (locations) => refreshDepartments(locations, async (location) => {
            const answer = load(location);
            return answer.redo ? sendTaken(toCenterData(answer.records), answer.redo, answer.now, async (change) => door.apply({ ...change, location })) : false;
        })
    };

    /** The page of the center's move, refused by throwing as People and access's is, and a change on it. */
    async function movePage() {
        await desk?.ready();
        const answer = await mover.page();
        if (!answer.ok) throw new Error(answer.message);
        return answer;
    }
    async function changeMove(change) {
        await desk?.ready();
        return mover.change(change);
    }

    let saver = newSaver();
    read();
    return { door, people, person, load, ...(mover ? { move: { page: movePage, change: changeMove, arrive: async (id) => { await desk?.ready(); desk?.arrive({ id, email: emails[id], name: users[id] }); } } } : {}), peopleAlone: () => alone, read, history, open, data: () => data, location: () => here, locations: () => locations, saver: { save: (change) => saver.save(change), undoable: () => saver.undoable() } };
}

/** The move's page over a door in memory: what Cloudflare keeps is held here, and gone with the page. */
function deskOver(door, { users, emails, setting, old = [] }) {
    let kept = null;
    const know = ({ id, email, name }) => {
        users[id] = name;
        emails[id] = email;
    };
    const desk = moveDesk({
        setting,
        old: { emails: old, isRead: true },
        settings: ['KVELL_MOVE', ...(old.length ? ['KVELL_OVERSEERS'] : [])],
        clock: () => Date.parse(door.now()),
        door: () => door,
        people: () => users,
        know,
        personOf: async (email) => ({ id: Object.keys(emails).find((id) => emails[id] === email) ?? `sign-in ${email}`, email, name: email.split('@')[0] }),
        recall: () => kept,
        remember: (value) => {
            kept = value;
        },
        save: (value, known) => {
            kept = value;
            known.forEach(know);
        },
        log: () => {}
    });
    const dropTyped = () => {
        kept = desk.withoutTyped() ?? kept;
        desk.readAgain();
    };
    return { ...desk, dropTyped };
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
