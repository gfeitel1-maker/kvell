/**
 * The preview's stand-in for saving: a change from kvellApp applied to the local center data, as
 * Salesforce would hold it after the save and a reload. Returns new data; never changes its input.
 * Changes live only until the page is reloaded.
 *
 * `now` (an ISO date and time) is when a new request is added, as Salesforce's CreatedDate would
 * say (LEAVE-25); without it a new request has no day added.
 */
import { draftsFor } from 'c/kvellMessages';

const LISTS = {
    ageGroup: 'ageGroups',
    room: 'rooms',
    teacher: 'teachers',
    usualBlock: 'usualBlocks',
    absence: 'absences',
    cover: 'covers',
    request: 'requests',
    message: 'messages'
};

export function applyChange(data, change, newId, now) {
    if (change.type === 'sendMessages') return { ...data, messages: (data.messages ?? []).map((m) => (change.ids.includes(m.id) ? sendInPreview(data, m, now) : m)) };
    if (change.type === 'addCover') return { ...data, covers: [...data.covers, { id: newId, ...change.cover }] };
    if (change.type === 'saveRecords') return change.changes.reduce((held, c, i) => applyChange(held, c, `${newId}-${i + 1}`, now), data);
    if (change.type === 'saveRecord') {
        const { kind, record } = change;
        if (kind === 'center') return { ...data, center: { ...data.center, ...record, specialDays: data.center.specialDays }, words: record.words ?? data.words };
        if (kind === 'specialDay') return { ...data, center: { ...data.center, specialDays: upsert(data.center.specialDays ?? [], record, newId) } };
        const key = LISTS[kind];
        if (!key) throw new Error(`Not a kind the preview saves: ${kind}`);
        const added = kind === 'request' && now && !record.id ? { added: now } : {};
        return { ...data, [key]: upsert(data[key] ?? [], { ...record, ...added }, newId) };
    }
    if (change.type === 'removeRecord') {
        const { kind, id } = change;
        if (kind === 'specialDay') return { ...data, center: { ...data.center, specialDays: data.center.specialDays.filter((d) => d.id !== id) } };
        const key = LISTS[kind];
        if (!key) throw new Error(`Not a kind the preview removes: ${kind}`);
        return { ...data, [key]: data[key].filter((r) => r.id !== id) };
    }
    throw new Error(`Not a change the preview knows: ${change.type}`);
}

/**
 * A change saved, then the messages it drafts (R18, MSG-1), as kvellSalesforceApp does after a save
 * and its reload: the drafts are worked out from the records before and after, by kvellMessages.
 * `today` is the center's today. Nothing is ever sent from the preview.
 */
export function saveChange(data, change, newId, now, today) {
    const after = applyChange(data, change, newId, now);
    const drafts = draftsFor({ before: data, after, change, today });
    return drafts.reduce((held, d, i) => applyChange(held, { type: 'saveRecord', kind: 'message', record: d.record }, `${newId}-m${i + 1}`, now), after);
}

/**
 * Sending in the preview (MSG-12): nothing leaves the page. An email message to a teacher with an
 * address is marked sent, saying it was only the preview; with no address it fails in words, as
 * Salesforce's would; a copied one is marked sent. A message already sent is left as it was.
 */
function sendInPreview(data, m, now) {
    if (m.status !== 'draft' && m.status !== 'failed') return m;
    const sent = { ...m, sentAt: now ?? null, sentBy: 'You (preview)' };
    if (m.channel === 'copy') return { ...sent, status: 'sent', result: 'Copied and sent by the admin.' };
    const teacher = (data.teachers ?? []).find((t) => t.id === m.teacherId);
    if (!teacher?.email?.trim()) return { ...sent, status: 'failed', result: 'No email address for this teacher. Add one on Teachers, or copy the message.' };
    return { ...sent, status: 'sent', result: 'Preview only: nothing was really sent.' };
}

/**
 * A room's age groups and a special day's rooms each held once, as Salesforce's link keys hold
 * them (DATA-8): the same link asked for twice is one link.
 */
function oneOfEach(record) {
    const out = { ...record };
    for (const key of ['ageGroupIds', 'roomIds']) if (Array.isArray(out[key])) out[key] = [...new Set(out[key])];
    return out;
}

function upsert(list, given, newId) {
    const record = oneOfEach(given);
    if (record.id && list.some((r) => r.id === record.id)) return list.map((r) => (r.id === record.id ? { ...r, ...record } : r));
    return [...list, { ...record, id: record.id ?? newId }];
}
