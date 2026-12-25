/**
 * A made-up early childhood center's records retold for the strange sheet (scripts/lib/strangeSheet.js): what a person
 * wrote in made-up words, only the roles it has, no nap and nobody "qualified as lead". What is left on a screen or in
 * an answer then comes from Kvell itself. For the words check (words.mjs) and its Jest half (scripts/strangeAnswers.test.js).
 */
/* global window */
// What of a record is written by a person, so may be shown as it stands.
const NAMED = new Set(['name', 'Name', 'Title', 'label', 'subject', 'body', 'reason', 'note', 'place', 'result', 'title', 'text', 'fields', 'kvellText', 'sentBy', 'Body__c', 'Subject__c', 'Label__c']);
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

export function retell(value, key) {
    if (typeof value === 'string') return NAMED.has(key) || /Reasons?(__c)?$/.test(key ?? '') ? named(value) : value;
    if (Array.isArray(value)) return value.map((v) => retell(v, key));
    if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
        if ((k === 'role' || k === 'Role__c') && Object.hasOwn(ROLES, v)) out[k] = ROLES[v];
        else if (k === 'qualifiedLead' || k === 'Qualified_Lead__c') out[k] = false;
        else if (NONE.has(k)) out[k] = null;
        else if (k === 'users') out[k] = v;
        else out[k] = retell(v, k);
    }
    return out;
}

// The screen check's steps ask for a made-up name as it was retold (page.mjs, named).
if (typeof window !== 'undefined') window.kvellNamed = named;
