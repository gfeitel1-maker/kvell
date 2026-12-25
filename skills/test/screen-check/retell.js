/**
 * A made-up early childhood center's records retold for the strange sheet (scripts/lib/strangeSheet.js): what a person
 * wrote in made-up words, only the roles it has, no nap and nobody "qualified as lead". What is left on a screen or in
 * an answer then comes from Kvell itself. For the words check (words.mjs) and its Jest half (scripts/strangeAnswers.test.js).
 */
/* global window */
// What of a record is written by a person, so may be shown as it stands. `label` is also a change's history line in
// the shared door cases, which a screen on this sheet would word in its words. A send's result is Kvell's own: never here.
const NAMED = new Set(['name', 'Name', 'Title', 'label', 'subject', 'body', 'reason', 'note', 'place', 'title', 'text', 'fields', 'sentBy', 'Body__c', 'Subject__c', 'Label__c']);
// Of a message Kvell drafted and stored (one with `kvellText`), what Kvell wrote: its words stay Kvell's own, so they
// are seen, and only the names in them are retold. A body the admin edited is theirs.
const DRAFTED = new Set(['subject', 'body', 'kvellText']);
// What Kvell drafts with a word of the center's (kvellWhere), as it drafts it on this sheet.
const DRAFT_SAID = [['not placed in a room', 'not placed in a plim']];
const RETOLD = [['after school', 'after hours'], ['early childhood', 'early tumbling'], ['school-age', 'larks'], ['pre-k', 'kestrels'], ['preschool', 'juniper'],
    ['infants', 'dapples'], ['toddlers', 'hollows'], ['ones', 'embers'], ['twos', 'flints'], ['threes', 'gourds'], ['lead check-in', 'huddle check-in'],
    ['children', 'moppiti'], ['child', 'moppit'], ['toddler', 'hollow'], ['float', 'drifter'], ['special program', 'odd fandango'], ['classroom', 'plim'], ['room', 'plim'], ['teachers', 'zorpim'], ['teacher', 'zorp'], ['school', 'grangle'],
    ['center', 'plimworks'], ['nap', 'doze'], ['lead', 'under-zorp']];
const ROLES = { lead: 'assistant', admin: 'substitute', Lead: 'Assistant', Admin: 'Substitute' };
const NONE = new Set(['napStart', 'napEnd', 'napChildrenPerTeacher', 'Nap_Start__c', 'Nap_End__c', 'Nap_Children_Per_Teacher__c']);

export function named(text) {
    return RETOLD.reduce((t, [from, to]) => t.replace(new RegExp('(?<![A-Za-z])' + from + '(?![A-Za-z])', 'gi'),
        (found) => (found[0] === found[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to)), text);
}

/** Every name a person gave something in the records, the longest first. */
function namesIn(value, key, out) {
    if (typeof value === 'string') {
        if (key === 'name' || key === 'Name' || key === 'Title') out.add(value);
    } else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) namesIn(v, Array.isArray(value) ? key : k, out);
    }
    return out;
}

/** A text Kvell drafted: the names in it retold, and what Kvell words with the center's word as it would on this sheet. */
function drafted(text, names) {
    const retold = names.reduce((t, name) => t.split(name).join(named(name)), text);
    return DRAFT_SAID.reduce((t, [from, to]) => t.split(from).join(to), retold);
}

export function retell(value, key, names) {
    if (typeof value === 'string') return NAMED.has(key) || /Reasons?(__c)?$/.test(key ?? '') ? named(value) : value;
    const known = names ?? [...namesIn(value, key, new Set())].sort((a, b) => b.length - a.length);
    if (Array.isArray(value)) return value.map((v) => retell(v, key, known));
    if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
        if ((k === 'role' || k === 'Role__c') && Object.hasOwn(ROLES, v)) out[k] = ROLES[v];
        else if (k === 'qualifiedLead' || k === 'Qualified_Lead__c') out[k] = false;
        else if (NONE.has(k)) out[k] = null;
        else if (k === 'users') out[k] = v;
        else if (typeof v === 'string' && DRAFTED.has(k) && Object.hasOwn(value, 'kvellText') && !(k === 'body' && value.edited)) out[k] = drafted(v, known);
        else out[k] = retell(v, k, known);
    }
    return out;
}

// The screen check's steps ask for a made-up name as it was retold (page.mjs, named).
if (typeof window !== 'undefined') window.kvellNamed = named;
