/**
 * The preview's center: an example center's records held in the in-memory door (memoryDoor.js) as
 * Salesforce would hold them, read back through kvellRecords, and changed through Kvell's own save
 * sequence (kvellSave) with the door as its adapter, so a change in the preview saves, is refused,
 * drafts messages, is kept in the history and is undone as in Salesforce. Nothing leaves the page.
 *
 * previewCenter(data, { me, users, today, start }) -> { door, saver, data(), read(), history() }
 */
import { toCenterData } from 'c/kvellRecords';
import { saveSequence } from 'c/kvellSave';
import { memoryDoor } from './memoryDoor';
import { recordsOf } from './asRecords';

/**
 * Sending in the preview (MSG-12): nothing leaves the page. An email message to a teacher with an
 * address is marked sent, saying it was only the preview; with no address it fails in words, as
 * Salesforce's would; a copied one is marked sent.
 */
export function sendInPreview(message, teacher) {
    if (message.Channel__c === 'Copy') return { status: 'Sent', result: 'Copied and sent by the admin.' };
    if (!teacher?.Email__c?.trim()) return { status: 'Failed', result: 'No email address for this teacher. Add one on Teachers, or copy the message.' };
    return { status: 'Sent', result: 'Preview only: nothing was really sent.' };
}

export function previewCenter(start, { me, users = {}, today, at = Date.now() }) {
    const door = memoryDoor(recordsOf(start), { start: at, me, users });
    let data = null;
    let seen = null;

    /** The records read again from the door, as Kvell in Salesforce reads them (HIST-3). */
    function read() {
        const answer = door.load();
        data = { ...toCenterData(answer.records), me };
        seen = answer.now;
        return data;
    }

    /** The History screen's entries made here, newest first (R16), each undone one marked. */
    function history() {
        const undone = new Set(door.history.map((h) => h.undoes).filter(Boolean));
        return door.history
            .map((h) => ({ id: h.id, byId: h.byId, by: h.byId === me ? 'You' : h.by, at: h.at, day: today, label: h.label, area: h.area, action: h.action, undone: undone.has(h.id) }))
            .reverse();
    }

    const saver = saveSequence({
        apply: (change) => door.apply(change),
        send: (ids, label) => door.send(ids, label, { deliver: sendInPreview }),
        reload: () => read(),
        held: () => ({ data, seen }),
        today: () => today
    });
    read();
    return { door, saver, read, history, data: () => data };
}
