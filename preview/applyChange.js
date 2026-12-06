/**
 * The preview's stand-in for saving: a change from kvellApp applied to the local center data, as
 * Salesforce would hold it after the save and a reload. Returns new data; never changes its input.
 * Changes live only until the page is reloaded.
 *
 * `now` (an ISO date and time) is when a new request is added, as Salesforce's CreatedDate would
 * say (LEAVE-25); without it a new request has no day added.
 */
const LISTS = {
    ageGroup: 'ageGroups',
    room: 'rooms',
    teacher: 'teachers',
    usualBlock: 'usualBlocks',
    absence: 'absences',
    cover: 'covers',
    request: 'requests'
};

export function applyChange(data, change, newId, now) {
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
