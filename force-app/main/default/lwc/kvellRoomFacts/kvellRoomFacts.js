import { clock, NO_NAME } from 'c/kvellGrid';
import { word, Word } from 'c/kvellWords';
import { checkTimes } from 'c/coverageRules';

/**
 * A room and its age groups in words, shared by the Rooms screen and one room's week so both say
 * the same thing the same way: age groups with their ratios and nap figures, child count and nap
 * window. Also the checks a room or age group must pass before it is saved, in words, matching the
 * Salesforce validation rules (objects/Kvell_Room__c and Kvell_Age_Group__c) and field sizes.
 * Plain functions, no Salesforce code. Every term goes through the center's words (D48).
 */

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const WHOLE = /^\d+$/;
const NAME_MAX = 80; // a Salesforce record name
const COUNT_MAX = 9999; // child count and display order: 4 digits
const RATIO_MAX = 999; // children per teacher: 3 digits

const byName = new Intl.Collator('en', { numeric: true }).compare;

/** A centre's term in the plural, for headings ("age group" to "age groups", "class" to "classes"). */
export function plural(term) {
    if (/(s|x|z|ch|sh)$/i.test(term)) return `${term}es`;
    if (/[^aeiou]y$/i.test(term)) return `${term.slice(0, -1)}ies`;
    return `${term}s`;
}

/**
 * The center's word for age groups in the plural. A center may set its own (words.ageGroups, listed
 * on Setup with Kvell's words) for a word whose plural isn't regular ("child" to "children");
 * otherwise it is made from the singular, so renaming only the singular still gives a matching
 * plural rather than the default "age groups".
 */
export function ageGroupsWord(words) {
    const custom = words?.ageGroups;
    return typeof custom === 'string' && custom.trim() ? custom.trim() : plural(word('ageGroup', words));
}

/** Same, capitalised, for headings. */
export function AgeGroupsWord(words) {
    const w = ageGroupsWord(words);
    return w.charAt(0).toUpperCase() + w.slice(1);
}

/** A name as shown: trimmed, or "(no name)", never an id. */
export function nameOf(record) {
    return (typeof record?.name === 'string' && record.name.trim()) || NO_NAME;
}

/** Rooms in the center's order: display order, then name (as the grid orders them). */
export function sortRooms(rooms) {
    return [...(rooms ?? [])].sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || byName(nameOf(a), nameOf(b)));
}

/** Age groups by name. */
export function sortAgeGroups(ageGroups) {
    return [...(ageGroups ?? [])].sort((a, b) => byName(nameOf(a), nameOf(b)));
}

/**
 * Age groups youngest first, as the rooms and the grid run (ROOMS-6): in the order of the first
 * room that uses each (the center's display order), then those no room uses, by name.
 */
export function youngestFirst(ageGroups, rooms) {
    const first = new Map();
    sortRooms(rooms).forEach((room, at) => {
        for (const id of room.ageGroupIds ?? []) if (!first.has(id)) first.set(id, at);
    });
    const rank = (g) => (first.has(g.id) ? first.get(g.id) : Infinity);
    return sortAgeGroups(ageGroups).sort((a, b) => rank(a) - rank(b));
}

const figure = (n) => (Number.isInteger(n) && n >= 1 ? String(n) : '?');
const blank = (v) => v === null || v === undefined || v === '';

/** "1 to 4", or "1 to ?" when the figure can't be used. */
export function ratioOf(n) {
    return `1 to ${figure(n)}`;
}

/** An age group's ratio and nap figure: "1 to 4, nap 1 to 8" (no nap figure when it is the same). */
export function ratioText(ageGroup, words) {
    const nap = ageGroup.napChildrenPerTeacher;
    const napPart = blank(nap) ? '' : `, ${word('nap', words)} ${ratioOf(nap)}`;
    return `${ratioOf(ageGroup.childrenPerTeacher)}${napPart}`;
}

/**
 * A room's age groups, each with its ratio: ["Toddlers, 1 to 4, nap 1 to 8"]; none says so. Given
 * the center's rooms, youngest first (youngestFirst, as the Rooms screen lists them); any missing
 * age group comes last.
 */
export function ageGroupsOf(room, ageGroups, words, rooms) {
    const byId = new Map((ageGroups ?? []).map((g) => [g.id, g]));
    const ids = room.ageGroupIds ?? [];
    if (ids.length === 0) return [`No ${word('ageGroup', words)}`];
    const order = new Map(youngestFirst(ageGroups, rooms ?? [room]).map((g, i) => [g.id, i]));
    const rank = (id) => (order.has(id) ? order.get(id) : Infinity);
    return [...ids].sort((a, b) => rank(a) - rank(b)).map((id) => {
        const group = byId.get(id);
        return group ? `${nameOf(group)}, ${ratioText(group, words)}` : `(missing ${word('ageGroup', words)})`;
    });
}

/** "8 children", "1 child", or that it isn't set. */
export function childText(count) {
    if (!Number.isInteger(count) || count < 0) return 'Child count not set';
    return `${count} ${count === 1 ? 'child' : 'children'}`;
}

/** "Nap 12:30 PM to 2:30 PM", "No nap", or that the nap times aren't usable. */
export function napText(room, words) {
    const { napStart, napEnd } = room;
    if (blank(napStart) && blank(napEnd)) return `No ${word('nap', words)}`;
    if (TIME.test(napStart ?? '') && TIME.test(napEnd ?? '') && napEnd > napStart) return `${Word('nap', words)} ${clock(napStart)} to ${clock(napEnd)}`;
    return `${Word('nap', words)} times not usable`;
}

// ---------- checks before saving ----------

/** A typed number: null when blank, the number when whole, NaN otherwise. */
export function readWhole(value) {
    const text = String(value ?? '').trim();
    if (text === '') return null;
    return WHOLE.test(text) ? Number(text) : NaN;
}

function checkName(name, errors) {
    const text = String(name ?? '').trim();
    if (!text) errors.name = 'Enter a name.';
    else if (text.length > NAME_MAX) errors.name = `A name can be at most ${NAME_MAX} characters.`;
}

function checkTime(value, key, label, errors) {
    if (blank(value)) return;
    if (!TIME.test(value)) errors[key] = `${label} isn't a time.`;
    else if (Number(value.slice(3)) % 5) errors[key] = `${label} must be on a 5-minute mark (for example 12:30 or 12:35).`;
}

/**
 * A room's draft (as typed) checked: { errors, record }. errors maps a field to what is wrong in
 * words; record is the room in the rules' shape when there are none.
 */
export function checkRoom(draft, words, center = {}) {
    const errors = {};
    checkName(draft.name, errors);
    const displayOrder = readWhole(draft.displayOrder);
    if (Number.isNaN(displayOrder) || displayOrder > COUNT_MAX) errors.displayOrder = `Display order must be a whole number from 0 to ${COUNT_MAX}, or blank.`;
    const childCount = readWhole(draft.childCount);
    if (childCount === null) errors.childCount = 'Enter the child count (0 or more).';
    else if (Number.isNaN(childCount) || childCount > COUNT_MAX) errors.childCount = `Child count must be a whole number from 0 to ${COUNT_MAX}.`;
    const nap = Word('nap', words);
    checkTime(draft.napStart, 'napStart', `${nap} start`, errors);
    checkTime(draft.napEnd, 'napEnd', `${nap} end`, errors);
    if (!errors.napStart && !errors.napEnd) {
        if (blank(draft.napStart) !== blank(draft.napEnd)) errors[blank(draft.napStart) ? 'napStart' : 'napEnd'] = `Enter both ${word('nap', words)} times, or neither.`;
        else if (!blank(draft.napStart) && draft.napEnd <= draft.napStart) errors.napEnd = `${nap} end must be after ${word('nap', words)} start.`;
    }
    const hours = 'openTime' in draft || 'closeTime' in draft;
    if (hours) Object.assign(errors, hoursErrors(draft, center));
    if (Object.keys(errors).length) return { errors, record: null };
    const record = {
        name: draft.name.trim(),
        displayOrder,
        childCount,
        napStart: draft.napStart || null,
        napEnd: draft.napEnd || null,
        active: draft.active,
        ageGroupIds: [...draft.ageGroupIds]
    };
    // ROOMS-40: the room's own hours go with it; a blank one is saved blank (the center's).
    if (hours) Object.assign(record, { openTime: draft.openTime || null, closeTime: draft.closeTime || null });
    return { errors, record: draft.id ? { id: draft.id, ...record } : record };
}

/**
 * ROOMS-40: a room's own hours, checked as Salesforce checks them (on 5-minute marks, closing after
 * opening), a blank one standing for the center's, so a room closing before the center opens is refused.
 */
function hoursErrors(draft, center) {
    const errors = {};
    for (const key of ['openTime', 'closeTime']) {
        const refused = draft[key] ? checkTimes(draft[key], '24:00') : null;
        if (refused) errors[key] = refused === 'notOnFiveMinutes' ? 'Use a time on a 5-minute mark, such as 6:30 or 6:35.' : 'Enter a time, or leave it blank.';
    }
    if (Object.keys(errors).length || (!draft.openTime && !draft.closeTime)) return errors;
    const open = draft.openTime || center.openTime;
    const close = draft.closeTime || center.closeTime;
    if (open && close && checkTimes(open, close)) {
        errors.closeTime = draft.openTime && draft.closeTime
            ? 'Closing must be after opening.'
            : `Closing must be after opening: the center's ${draft.openTime ? 'closing' : 'opening'} time is ${clock(draft.openTime ? close : open)}.`;
    }
    return errors;
}

/** An age group's draft checked, the same way. */
export function checkAgeGroup(draft, words) {
    const errors = {};
    checkName(draft.name, errors);
    const per = `per ${word('teacher', words)}`;
    const children = readWhole(draft.childrenPerTeacher);
    if (children === null) errors.childrenPerTeacher = `Enter children ${per} (1 or more).`;
    else if (!(children >= 1 && children <= RATIO_MAX)) errors.childrenPerTeacher = `Children ${per} must be a whole number from 1 to ${RATIO_MAX}.`;
    const nap = readWhole(draft.napChildrenPerTeacher);
    if (nap !== null && !(nap >= 1 && nap <= RATIO_MAX)) errors.napChildrenPerTeacher = `${Word('nap', words)} children ${per} must be a whole number from 1 to ${RATIO_MAX}, or blank.`;
    if (Object.keys(errors).length) return { errors, record: null };
    const record = { name: draft.name.trim(), childrenPerTeacher: children, napChildrenPerTeacher: nap };
    return { errors, record: draft.id ? { id: draft.id, ...record } : record };
}
