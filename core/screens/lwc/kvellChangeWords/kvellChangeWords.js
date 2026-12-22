// @ts-check
/** @import { Records, Id, DateText, TimeText } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { word, Word, aWord, count, plural } from 'c/kvellWords';
import { spoken } from 'c/kvellGrid';
import { longDate, monthDay, weekdayName, addDays } from 'c/kvellDateTime';
import { placeName, coverPlaceId } from 'c/coveragePlaces';
import { nameList } from 'c/kvellCalendarRules';

/**
 * A change in plain words, for the history, Undo, a refusal and the notice of changes made
 * elsewhere (HIST), in the center's words (D48), never with an absence reason (D25). Plain
 * JavaScript over the screens' change shape: it knows no Salesforce object or field name
 * (kvellRecords does), so the preview and the Windows version word changes as Kvell in Salesforce does.
 *
 *   describeChange(change, data) -> { label, area, action } as the history and Undo name it (HIST-6)
 *   recordName(part, data)       -> what one record is called in a refusal (HIST-3)
 *   importedFrom(change)        -> the file and rows an import's change came from (IMPORT-15)
 *   rowWords(part)              -> the file and row one of its records came from
 *   noticeOf(entries, me, words) -> what is said when changes made elsewhere arrive (HIST-11)
 *   partsOf(change)              -> a change's records, one saveRecord or removeRecord each
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ file: string, sheet?: string, row: number }} From the sheet and row an imported record came from (IMPORT-15)
 * @typedef {{ id?: Id, name?: string, teacherId?: Id, standsInFor?: Id, programId?: Id, roomId?: Id, date?: DateText, start?: TimeText, end?: TimeText,
 *   label?: string, kind?: string, status?: string | null, repeatUntil?: DateText | null, skippedDates?: DateText[], active?: boolean, setupDone?: string[], draftsOff?: boolean, tellRoom?: boolean, payrollHours?: boolean, payPeriod?: string | null, payPeriodFrom?: DateText | null, breaksInTotals?: boolean, weekMarks?: { date: DateText, week: number }[], cycleWeeks?: number, weeks?: (number | string)[], usualStart?: TimeText | null, usualEnd?: TimeText | null,
 *   [field: string]: unknown }} Fields a record's fields, as sent or as held
 * @typedef {{ type?: string, kind: string, id?: Id, record?: Fields, from?: From }} Part one saveRecord or removeRecord (recordName is also asked of a bare { kind })
 * @typedef {{ type?: string, changes?: Change[], how?: string, kind?: string, id?: Id, record?: Fields, from?: From, cover?: Fields, standIn?: Fields,
 *   teacherId?: Id, standsInFor?: Id, date?: DateText, ids?: Id[], add?: { id: Id, name: string }, remove?: { id: Id, name: string }, everyone?: boolean,
 *   written?: boolean, name?: unknown, teacherIds?: Id[], startDate?: DateText, dayChanges?: Change[], people?: number, names?: unknown[], days?: unknown, firstDay?: unknown, roomId?: Id | null, count?: number }} Change a change from a screen, in the screens' words
 * @typedef {{ label: string, area: string, action: string }} Described a change as the history and Undo name it
 * @typedef {{ byId?: Id, by?: string | null, area: string, action: string }} Entry a history entry (`by` null when the door or Salesforce has no name)
 */

/** @type {Record<string, string>} */
const AREAS = {
    cover: 'Covers', absence: 'Absences', usualBlock: 'Schedules', room: 'Rooms', ageGroup: 'Rooms', dailyCount: 'Rooms',
    teacher: 'Teachers', center: 'Setup', specialDay: 'Setup', request: 'Requests', message: 'Messages', override: 'Rooms',
    program: 'Setup', programDay: 'Setup', messageTemplate: 'Messages', calendarEvent: 'Setup', dayChange: 'Schedules', meeting: 'Setup'
};
/** @type {Record<string, string>} */
const HELD = {
    ageGroup: 'ageGroups', room: 'rooms', teacher: 'teachers', usualBlock: 'usualBlocks', absence: 'absences', cover: 'covers', request: 'requests',
    message: 'messages', dailyCount: 'dailyCounts', override: 'overrides', program: 'programs', programDay: 'programDays',
    messageTemplate: 'messageTemplates', calendarEvent: 'calendarEvents', dayChange: 'dayChanges', meeting: 'meetings'
};

/**
 * HIST-20: what each kind of Kvell's drafts is about, as its wording is named ("Kvell's wording for a change").
 * @type {Record<string, string>}
 */
const WORDING_NAMES = { change: 'a change', update: 'another change, after one was sent', back: 'a day back to how it was', room: 'a cover in their room', approved: 'time off approved', notApproved: 'time off not approved' };

/**
 * What a kind of Kvell's drafts is about. A missing kind, or one Kvell doesn't know whatever its name
 * (`constructor`), finds no name, so the fallback is said (follow-up 42).
 * @param {unknown} kind
 * @param {CenterWords | undefined} words
 * @returns {string}
 */
function wordingName(kind, words) {
    return typeof kind === 'string' && Object.hasOwn(WORDING_NAMES, kind) ? WORDING_NAMES[kind] : `a ${word('message', words)}`;
}

/**
 * HIST-20: what the center's ready-made messages are called, in its words: "ready-made messages".
 * @param {CenterWords | undefined} words
 * @param {boolean} [plural]
 * @returns {string}
 */
export function readyMade(words, plural = true) {
    return `ready-made ${word(plural ? 'messages' : 'message', words)}`;
}

/**
 * "2026-12-08" as " on Tuesday, December 8"; nothing for a missing date.
 * @param {unknown} date
 * @returns {string}
 */
function onDay(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    return ` on ${longDate(date)}`;
}

/**
 * @param {unknown} date
 * @returns {date is DateText}
 */
function isDay(date) {
    return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
}

const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * ", 10:45 AM to 11:15 AM"; nothing without both times.
 * @param {unknown} start
 * @param {unknown} end
 * @returns {string}
 */
function atTimes(start, end) {
    return typeof start === 'string' && typeof end === 'string' && start && end ? `, ${spoken(start, end)}` : '';
}

/**
 * A change's records: one saveRecord or removeRecord each, flattened from saveRecords.
 * @param {Change | null | undefined} change
 * @returns {Part[]}
 */
export function partsOf(change) {
    if (change?.type === 'saveRecords') return (change.changes ?? []).flatMap(partsOf);
    // A saveRecord or removeRecord always names its kind.
    return change?.type === 'saveRecord' || change?.type === 'removeRecord' ? [/** @type {Part} */ (change)] : [];
}

/**
 * A break or planning time, in the center's words (R43).
 * @type {(kind: unknown, words: CenterWords | undefined) => string}
 */
const awayWord = (kind, words) => word(kind === 'planning' ? 'planning' : 'break', words);

/** @type {(list: readonly { id?: Id, name?: string | null }[] | null | undefined, id: unknown) => string} */
const nameOf = (list, id) => (list ?? []).find((x) => x.id === id)?.name?.trim() || '(no name)';
/**
 * Where a cover is: the place it staffs, its special program's name, else its room's (DATA-31, R29).
 * @type {(r: Fields, data: Records | null | undefined) => string}
 */
const placeOf = (r, data) => placeName(data, coverPlaceId(r));

/**
 * The record a part is about: what was sent over what is held, so a change names what it changes.
 * @param {Part} part
 * @param {Records | null | undefined} data
 * @returns {Fields}
 */
function heldRecord(part, data) {
    // Every list held (HELD) is of records with an id; a kind with none held finds nothing.
    const list = /** @type {readonly Fields[] | undefined} */ (part.kind === 'specialDay' ? data?.center?.specialDays : /** @type {Record<string, unknown> | null | undefined} */ (data)?.[HELD[part.kind]]);
    const id = part.type === 'removeRecord' ? part.id : part.record?.id;
    const held = id ? (list ?? []).find((r) => r.id === id) : undefined;
    return { ...held, ...(part.type === 'saveRecord' ? part.record : {}) };
}

/**
 * HIST-3: what a record is called in a refusal, in the center's words, never with an absence
 * reason (D25): "Infants 3", "Avery Elmstead's cover in Infants 3".
 * @param {Part} part
 * @param {Records | null | undefined} data
 * @returns {string}
 */
export function recordName(part, data) {
    const words = data?.words;
    const r = heldRecord(part, data);
    const teacher = nameOf(data?.teachers, r.teacherId);
    switch (part.kind) {
        case 'cover':
            return `${teacher}'s ${word('cover', words)} in ${placeOf(r, data)}`;
        case 'programDay':
            return `${nameOf(data?.programs, r.programId)}${onDay(r.date)}`;
        case 'absence':
            return `${teacher}'s ${word('absence', words)}`;
        case 'usualBlock':
            return `${teacher}'s ${word('usualSchedule', words)}`;
        case 'request':
            return `${teacher}'s ${word('request', words)}`;
        case 'message':
            return `the ${word('message', words)} to ${teacher}`;
        case 'specialDay':
            return r.label?.trim() || 'the special day';
        case 'override':
            return `the fine mark on ${nameOf(data?.rooms, r.roomId)}`;
        case 'dayChange':
            return `${teacher}'s ${awayWord(r.kind, words)}${onDay(r.date)}`;
        case 'meeting':
            // R44: "Ana Example in Staff meeting".
            return `${teacher} in ${r.name?.trim() || aWord('meeting', words)}`;
        case 'center':
            return `the ${word('center', words)}'s settings`;
        case 'messageTemplate':
            if (r.kind === 'own') return r.name?.trim() || `the ${readyMade(words, false)}`;
            return `Kvell's wording for ${wordingName(r.kind, words)}`;
        default:
            return r.name?.trim() || `the ${word(part.kind, words)}`;
    }
}

/**
 * One record changed, in plain words: "Added a cover, Avery Elmstead in Infants 3 on Tuesday, December 8, 10:45 AM to 11:15 AM".
 * @param {Part} part
 * @param {Records | null | undefined} data
 * @returns {string}
 */
function partLabel(part, data) {
    const words = data?.words;
    const r = heldRecord(part, data);
    const verb = part.type === 'removeRecord' ? 'Removed' : part.record?.id ? 'Changed' : 'Added';
    const teacher = nameOf(data?.teachers, r.teacherId);
    switch (part.kind) {
        case 'cover':
            return `${verb} ${aWord('cover', words)}, ${teacher} in ${placeOf(r, data)}${onDay(r.date)}${atTimes(r.start, r.end)}`;
        case 'program':
            // HIST-15: "Added a special program, Saturday Family Gym".
            if (verb === 'Added') return `Added ${aWord('program', words)}, ${recordName(part, data)}`;
            // HIST-17: a change says it is to a special program, and making one inactive or active again says so.
            if (verb === 'Changed') {
                const held = data?.programs?.find((p) => p.id === part.record?.id);
                const active = part.record?.active;
                if (held && typeof active === 'boolean' && active !== (held.active !== false)) return `Made the ${word('program', words)} ${recordName(part, data)} ${active ? 'active again' : 'inactive'}`;
                return `Changed the ${word('program', words)} ${recordName(part, data)}`;
            }
            {
                // HIST-18: removing a special program removes its days with it, and says so.
                const placed = (data?.programDays ?? []).some((d) => d.programId === part.id);
                return `Removed the ${word('program', words)} ${recordName(part, data)}${placed ? ' and every day it was placed on' : ''}`;
            }
        case 'programDay': {
            // HIST-15: "Placed Saturday Family Gym on Saturday, December 12"; a day taken off a repeat is that day removed (as DATA-27).
            const program = nameOf(data?.programs, r.programId);
            const was = data?.programDays?.find((d) => d.id === part.record?.id)?.skippedDates ?? [];
            const taken = verb === 'Changed' ? (part.record?.skippedDates ?? []).filter((d) => !was.includes(d)) : [];
            if (taken.length === 1) return `Removed ${program}${onDay(taken[0])} only`; // One word for taking a thing away (SHOW-182)
            // SETUP-91 (SHOW-790): a repeat names its weekday: ", every Saturday until Sat, Dec 19".
            const every = isDay(r.date) && isDay(r.repeatUntil) ? `, every ${weekdayName(/** @type {DateText} */ (r.date))} until${onDay(r.repeatUntil).replace(/^ on/, '')}` : '';
            return `${verb === 'Added' ? 'Placed' : verb} ${program}${onDay(r.date)}${every}`;
        }
        case 'absence':
            return `${verb === 'Added' ? 'Recorded' : verb} ${aWord('absence', words)}, ${teacher}${onDay(r.date)}${atTimes(r.start, r.end)}`;
        case 'usualBlock':
            return `Changed ${teacher}'s ${word('usualSchedule', words)}`;
        case 'specialDay': {
            // DATA-27: a day taken off a repeat is said as that day removed, the rest staying.
            const was = data?.center?.specialDays?.find((d) => d.id === part.record?.id)?.skippedDates ?? [];
            const taken = verb === 'Changed' ? (part.record?.skippedDates ?? []).filter((d) => !was.includes(d)) : [];
            if (taken.length === 1) return `Removed ${recordName(part, data)}${onDay(taken[0])} only`;
            return verb === 'Changed' ? `Changed ${recordName(part, data)}${onDay(r.date)}` : `${verb} a special day, ${recordName(part, data)}${onDay(r.date)}`;
        }
        case 'center': {
            // SETUP-181: setting up marked finished, "Finished setting up Kvell"; a center that marked
            // items one by one before D190 still says which.
            const record = part.record ?? {};
            if (Array.isArray(record.setupDone) && Object.keys(record).every((k) => k === 'id' || k === 'setupDone')) {
                const was = data?.center?.setupDone ?? [];
                // The first setup's own mark (STARTED) is never one an admin made: not said.
                const added = record.setupDone.filter((k) => !was.includes(k) && k !== 'started');
                /** @type {Record<string, string>} */
                const names = { center: `the ${word('center', words)}`, ageGroups: word('ageGroups', words), rooms: word('rooms', words), teachers: `${word('teachers', words)} and their week` };
                if (added.length && ['center', 'ageGroups', 'rooms', 'teachers'].every((k) => (record.setupDone ?? []).includes(k))) return 'Finished setting up Kvell';
                if (added.length) return `Marked ${added.map((k) => names[k] ?? k).join(' and ')} done in setting up Kvell`;
            }
            // SHOW-295 (D197, R45): a week numbered on the calendar says which: "Numbered the week of Dec 14 week 2".
            if (Array.isArray(record.weekMarks)) {
                const held = new Set((data?.center?.weekMarks ?? []).map((m) => `${m.date}:${m.week}`));
                const mark = /** @type {{ date: DateText, week: number }[]} */ (record.weekMarks).find((m) => !held.has(`${m.date}:${m.week}`));
                if (mark) return `Numbered the week of ${monthDay(mark.date)} week ${mark.week}`;
            }
            // MSG-61: drafting turned off or on again says so.
            if (typeof record.draftsOff === 'boolean' && record.draftsOff !== Boolean(data?.center?.draftsOff)) {
                return `Turned ${record.draftsOff ? 'off' : 'on'} drafting ${word('messages', words)} about changes`;
            }
            // MSG-500 (D198): telling a room's other teachers about a cover turned on or off says so.
            if (typeof record.tellRoom === 'boolean' && record.tellRoom !== Boolean(data?.center?.tellRoom)) {
                return `Turned ${record.tellRoom ? 'on' : 'off'} telling a ${word('room', words)}'s other ${word('teachers', words)} about a ${word('cover', words)}`;
            }
            // SETUP-500 (D199): hours for payroll turned on or off, its pay period or its breaks, says so.
            const c = data?.center;
            if (typeof record.payrollHours === 'boolean' && record.payrollHours !== Boolean(c?.payrollHours)) {
                return `Turned ${record.payrollHours ? 'on' : 'off'} hours for payroll`;
            }
            if (typeof record.breaksInTotals === 'boolean' && record.breaksInTotals !== Boolean(c?.breaksInTotals)) {
                return record.breaksInTotals ? 'Added breaks to the hours for payroll totals' : 'Took breaks out of the hours for payroll totals';
            }
            if ((record.payPeriod !== undefined && record.payPeriod !== (c?.payPeriod ?? 'weekly')) || (record.payPeriodFrom !== undefined && record.payPeriodFrom !== (c?.payPeriodFrom ?? null))) {
                return 'Changed the pay period for hours for payroll';
            }
            return `Changed the ${word('center', words)}'s settings`;
        }
        case 'override': {
            // ACT-60, ACT-61: "Marked Infants 3 fine on Tuesday, December 8, 9:00 AM to 10:15 AM: fewer children".
            const room = nameOf(data?.rooms, r.roomId);
            if (verb === 'Added') return `Marked ${room} fine${onDay(r.date)}${atTimes(r.start, r.end)}: fewer children`;
            return `${verb} the fine mark on ${room}${onDay(r.date)}${atTimes(r.start, r.end)}`;
        }
        case 'dayChange': {
            // TEACH-65 (D195, R43): a break or planning time changed, skipped or put back for one day only.
            const away = awayWord(r.kind, words);
            if (verb === 'Removed') return `Put ${teacher}'s ${away} back to usual${onDay(r.date)}`;
            if (!r.start || !r.end) return `Skipped ${teacher}'s ${away}${onDay(r.date)}${atTimes(r.usualStart, r.usualEnd)}`;
            if (!r.usualStart) return `Added ${r.kind === 'planning' ? away : aWord('break', words)} for ${teacher}${onDay(r.date)}${atTimes(r.start, r.end)}`;
            return `Changed ${teacher}'s ${away}${onDay(r.date)} only${atTimes(r.start, r.end).replace(/^,/, ', now')}`;
        }
        case 'request': {
            if (verb === 'Added') return `Added ${aWord('request', words)} from ${teacher}`;
            // SHOW-790: a decision on a request is said here, once, as the screen no longer says it: Move back
            // to new, Link to the earlier request and Keep both are each named (a correction sends no status).
            const sent = part.record ?? {};
            const request = `${teacher}'s ${word('request', words)}`;
            if (sent.status === 'new') return `Moved ${request} back to new`;
            if (sent['replacesId']) return `Linked ${request} to the earlier one`;
            if (sent['separate'] === true) return `Kept ${request} as a separate one`;
            return `${r.status === 'setAside' ? 'Set aside' : r.status === 'notApproved' ? 'Not approved:' : 'Changed'} ${request}`;
        }
        case 'messageTemplate': {
            // HIST-20: "Added a ready-made message, Staff meeting"; a Kvell kind's wording changed, or put back.
            if (r.kind === 'own') {
                if (verb === 'Added') return `Added a ${readyMade(words, false)}, ${recordName(part, data)}`;
                return `${verb} the ${readyMade(words, false)} ${recordName(part, data)}`;
            }
            const about = wordingName(r.kind, words);
            if (verb === 'Removed') return `Put back Kvell's wording for ${word('messages', words)} about ${about}`;
            return `Changed the wording of ${word('messages', words)} about ${about}`;
        }
        case 'message':
            if (verb === 'Added') return `Drafted ${aWord('message', words)} to ${teacher}${onDay(r.date)}`;
            return `${r.status === 'discarded' ? "Didn't send" : 'Changed'} the ${word('message', words)} to ${teacher}${onDay(r.date)}`;
        default:
            return verb === 'Added' ? `Added ${aWord(part.kind, words)}, ${recordName(part, data)}` : `${verb} ${recordName(part, data)}`;
    }
}

/**
 * HIST-6: a change from a screen as the history and Undo name it, in the center's words (D48),
 * never with an absence reason (D25): { label, area, action }. An Accept names its request.
 * @param {Change} change
 * @param {Records | null | undefined} data
 * @returns {Described}
 */
export function describeChange(change, data) {
    const words = data?.words;
    if (change?.type === 'addCover') {
        // An addCover always carries its cover.
        const c = /** @type {Fields} */ (change.cover);
        // ACT-83 (R43): a break or planning time skipped, or moved, for the cover is said with it.
        const also = /** @type {Part[]} */ (change.dayChanges ?? []).map((p) => {
            const r = heldRecord(p, data);
            return r.start && r.end ? `, moving their ${awayWord(r.kind, words)} to ${spoken(r.start, r.end)}` : `, skipping their ${awayWord(r.kind, words)}`;
        }).join('');
        return { label: `Added ${aWord('cover', words)}, ${nameOf(data?.teachers, c.teacherId)} in ${placeOf(c, data)}${onDay(c.date)}${atTimes(c.start, c.end)}${also}`, area: 'Covers', action: 'Added' };
    }
    if (change?.type === 'standIn') {
        // ACT-76 (D163): "Put Sam Example in for Ana Example on Mon, Dec 7"; ACT-80 (D175): for one shift,
        // with its times: "…on Mon, Dec 7, 7:00 AM to 12:00 PM".
        // A standIn always carries its stand-in.
        const c = /** @type {Fields} */ (change.standIn);
        const shift = /** @type {Fields | undefined} */ (c['shift']);
        return { label: `Put ${nameOf(data?.teachers, c.teacherId)} in for ${nameOf(data?.teachers, c.standsInFor)}${onDay(c.date)}${atTimes(shift?.start, shift?.end)}`, area: 'Covers', action: 'Added' };
    }
    if (change?.how === 'standInRemoved') {
        // ACT-77 (D163): the stand-in's covers removed as one: "Took Sam Example out of Ana Example's place on Mon, Dec 7".
        return { label: `Took ${nameOf(data?.teachers, change.teacherId)} out of ${nameOf(data?.teachers, change.standsInFor)}'s place${onDay(change.date)}`, area: 'Covers', action: 'Removed' };
    }
    if (change?.type === 'sendMessages') {
        const n = change.ids?.length ?? 0;
        return { label: `Sent ${count(n, 'message', words)}`, area: 'Messages', action: 'Sent' };
    }
    if (change?.type === 'whoOpens') {
        // ACCESS-43: who may open the location, in its history.
        const place = data?.center?.name?.trim() || `the ${word('location', words)}`;
        const label = change.add ? `Let ${change.add.name} open ${place}` : change.remove ? `Stopped letting ${change.remove.name} open ${place}` : change.everyone ? `Let every Kvell admin open ${place}` : `Let only the people chosen open ${place}`;
        return { label, area: 'Setup', action: 'Changed' };
    }
    // SETUP-155: the events a calendar file's days came from are saved with them, but aren't among the things changed.
    const parts = partsOf(change).filter((p) => p.kind !== 'calendarEvent');
    if (!parts.length) return { label: 'A change', area: 'Setup', action: 'Changed' };
    if (change.written) {
        // HIST-20, MSG-49: messages the admin wrote, one per teacher: "Wrote 3 messages: Staff meeting".
        const what = String(change.name ?? '').trim();
        return { label: `Wrote ${count(parts.length, 'message', words)}${what ? `: ${what}` : ''}`, area: 'Messages', action: 'Added' };
    }
    const action = parts.every((p) => p.type === 'saveRecord' && !p.record?.id && p.kind !== 'center') ? 'Added' : parts.every((p) => p.type === 'removeRecord') ? 'Removed' : 'Changed';
    const accepted = parts.find((p) => p.kind === 'request' && p.type === 'saveRecord' && p.record?.status === 'accepted');
    if (accepted) {
        const n = parts.filter((p) => p.kind === 'absence' && p.type === 'saveRecord' && !p.record?.id).length;
        const recorded = n ? `, ${count(n, 'absence', words)} recorded` : '';
        return { label: `Accepted ${nameOf(data?.teachers, heldRecord(accepted, data).teacherId)}'s ${word('request', words)}${recorded}`, area: 'Requests', action: 'Changed' };
    }
    if (change.how === 'earlyBreaks') {
        // D198, D201 (R43): a day that closes early, its breaks changed for that day only, as one change.
        const people = new Set(parts.map((p) => heldRecord(p, data).teacherId).filter(Boolean));
        const n = people.size;
        return { label: `Changed ${plural('break', words)}${onDay(change.date)} only, for ${n === 1 ? '1 person' : `${n} people`}`, area: 'Schedules', action: 'Changed' };
    }
    if (change.how === 'shiftSwitch' || change.how === 'shiftSwitchRemoved') {
        // R46 (D203): a shift switch, each person's hours for one day, as one change.
        const names = Array.isArray(change.names) ? change.names.map(String) : [];
        const who = names.length ? nameList(names) : 'people';
        return change.how === 'shiftSwitch'
            ? { label: `Switched hours${onDay(change.date)}: ${who}`, area: 'Schedules', action: 'Changed' }
            : { label: `Put back the hours ${who} switched${onDay(change.date)}`, area: 'Schedules', action: 'Removed' };
    }
    if (change.how === 'meetingAdded' || change.how === 'meetingChanged' || change.how === 'meetingRemoved') {
        // R44 (D195): one meeting, one record a person, as one change.
        const name = String(change.name ?? '').trim() || Word('meeting', words);
        const n = Number(change.people) || 0;
        const who = n === 1 ? '1 person' : `${n} people`;
        if (change.how === 'meetingRemoved') return { label: `Removed "${name}"`, area: 'Setup', action: 'Removed' };
        return { label: `${change.how === 'meetingAdded' ? 'Added' : 'Changed'} "${name}", for ${who}`, area: 'Setup', action: change.how === 'meetingAdded' ? 'Added' : 'Changed' };
    }
    if (change.how === 'calendarAdded' || change.how === 'calendarApplied') {
        // SETUP-48, SETUP-153 (SHOW-790): a calendar file's days, said once, here: "Added 14 days to the calendar".
        const n = Number(change.count) || 0;
        const label = change.how === 'calendarAdded' ? `Added ${n} ${n === 1 ? 'day' : 'days'} to the calendar` : `Applied ${n} ${n === 1 ? 'change' : 'changes'} to the calendar`;
        return { label, area: 'Setup', action: change.how === 'calendarAdded' ? 'Added' : 'Changed' };
    }
    if (change.how === 'usualRoom') {
        // ROOMS-708 (D210, D212): a move on the usual-rooms board: "Moved Ana Example to Pre-K from Mon, Jan 4",
        // with the days when only some moved: "…from Mon, Jan 4, Mondays and Wednesdays".
        const where = change.roomId ? placeName(data, change.roomId) : 'Not placed';
        const when = onDay(change.startDate).replace(/^ on /, ' from ');
        const days = typeof change.days === 'string' && change.days ? `, ${change.days}` : '';
        return { label: `Moved ${nameOf(data?.teachers, change.teacherId)} to ${where}${when}${days}`, area: 'Schedules', action: 'Changed' };
    }
    if (change.how === 'notReturning') {
        // SETUP-110 (D153): "Not returning from Tuesday, September 1: Ana Example and Ben Example".
        const names = (change.teacherIds ?? []).map((id) => nameOf(data?.teachers, id));
        const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? nameOf(data?.teachers, null);
        const when = onDay(change.startDate).replace(/^ on /, ' from ');
        return { label: `Not returning${when}: ${list}`, area: 'Teachers', action: 'Changed' };
    }
    const area = AREAS[parts[0].kind] ?? 'Setup';
    if (parts.every((p) => p.kind === 'usualBlock')) {
        // A block not held (outside the dates loaded) names nobody; the others say whose schedule it is.
        const known = parts.map((p) => heldRecord(p, data).teacherId).filter(Boolean);
        const teachers = [...new Set(known.map((id) => nameOf(data?.teachers, id)))];
        if (!teachers.length) teachers.push(nameOf(data?.teachers, null));
        // A block dragged or moved by Move… or Copy… (TEACH-40, TEACH-43) says so: "Moved a block in Ana Example's usual schedule".
        const whose = `${teachers.join(' and ')}'s ${word('usualSchedule', words)}`;
        if (change.how === 'move' || change.how === 'copy') {
            // SHOW-790: where it landed, said here alone: "to Tuesday, 9:00 AM to 12:00 PM".
            const copied = change.how === 'copy';
            const landed = parts.find((p) => p.type === 'saveRecord' && p.record?.['weekday'] !== undefined);
            const at = landed ? heldRecord(landed, data) : null;
            const day = at ? WEEKDAYS[Number(at['weekday'])] ?? '' : '';
            const to = day ? ` to ${day}${atTimes(at?.start, at?.end)}` : '';
            return { label: `${copied ? 'Copied' : 'Moved'} a block in ${whose}${to}`, area, action: copied ? 'Added' : 'Changed' };
        }
        // TEACH-9 (SHOW-790): one block taken off: removed outright, or ended the day before it stops applying.
        const [only] = parts;
        const ends = only.type === 'saveRecord' && isDay(only.record?.['effectiveUntil']) && Object.keys(only.record ?? {}).every((k) => k === 'id' || k === 'effectiveUntil');
        if (parts.length === 1 && (only.type === 'removeRecord' || ends)) {
            const from = ends ? ` from ${longDate(addDays(/** @type {DateText} */ (only.record?.['effectiveUntil']), 1))} on` : '';
            return { label: `Removed a block from ${whose}${from}`, area, action: 'Removed' };
        }
        return { label: `Changed ${whose}`, area, action: 'Changed' };
    }
    const first = partLabel(parts[0], data);
    return { label: parts.length > 1 ? `${first}, and ${parts.length - 1} more` : first, area, action };
}

/**
 * IMPORT-15: a sheet as it is named: "Rooms in Roster.xlsx"; a .csv, whose one sheet is named after it, by its file alone.
 * @param {From} from
 * @returns {string}
 */
function sheetName({ file, sheet }) {
    return !sheet || file.replace(/\.[^.]*$/, '') === sheet ? file : `${sheet} in ${file}`;
}

/**
 * IMPORT-15: where one record of an import came from: "Rooms in Roster.xlsx, row 5"; '' for any other record.
 * @param {Part | null | undefined} part
 * @returns {string}
 */
export function rowWords(part) {
    return part?.from ? `${sheetName(part.from)}, row ${part.from.row}` : '';
}

/**
 * [2, 3, 4, 9] as "rows 2 to 4, 9"; [5] as "row 5".
 * @param {readonly number[]} numbers
 * @returns {string}
 */
function rowsSaid(numbers) {
    /** @type {[number, number][]} */
    const runs = [];
    for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
        const last = runs.at(-1);
        if (last && n === last[1] + 1) last[1] = n;
        else runs.push([n, n]);
    }
    const said = runs.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a} to ${b}`)).join(', ');
    return `${said.includes(',') || said.includes(' ') ? 'rows' : 'row'} ${said}`;
}

/**
 * IMPORT-15: the file and rows an import's change came from, for Setup's History: "Rooms in Roster.xlsx, rows 2 to 12"; '' for any other change.
 * @param {Change | null | undefined} change
 * @returns {string}
 */
export function importedFrom(change) {
    /** @type {Map<string, number[]>} */
    const sheets = new Map();
    for (const { from } of partsOf(change)) {
        if (!from) continue;
        const name = sheetName(from);
        sheets.set(name, [...(sheets.get(name) ?? []), from.row]);
    }
    return [...sheets].map(([name, rows]) => `${name}, ${rowsSaid(rows)}`).join('; ');
}

/** @type {Record<string, string>} */
const NOTICE_NOUNS = { Covers: 'cover', Absences: 'absence', Schedules: 'usualSchedule', Rooms: 'room', Teachers: 'teacher', Requests: 'request', Messages: 'message' };
/** @type {Record<string, string>} */
const NOTICE_VERBS = { Added: 'added', Changed: 'changed', Removed: 'removed', Sent: 'sent', Undone: 'undone' };

/**
 * HIST-11: what is said when changes made elsewhere arrive: "Updated by Jordan: 2 covers
 * added." `entries` are history entries (newest first); `me` is the signed-in admin, whose changes
 * from another window are said as theirs.
 * @param {readonly Entry[] | null | undefined} entries
 * @param {Id | null | undefined} me
 * @param {CenterWords | undefined} words
 * @returns {string}
 */
export function noticeOf(entries, me, words) {
    /** @type {Map<string, Map<string, number>>} */
    const byWho = new Map();
    for (const e of [...(entries ?? [])].reverse()) {
        const who = e.byId === me ? 'Updated from your other window' : `Updated by ${e.by || 'someone'}`;
        const counts = byWho.get(who) ?? new Map();
        byWho.set(who, counts);
        const key = `${e.area}|${e.action}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...byWho].map(([who, counts]) => {
        const said = [...counts].map(([key, n]) => {
            const [area, action] = key.split('|');
            // An area or action Kvell doesn't know, whatever its name (`constructor`), finds nothing (follow-up 42).
            const noun = Object.hasOwn(NOTICE_NOUNS, area) ? NOTICE_NOUNS[area] : undefined;
            const changes = n === 1 ? 'change' : 'changes';
            if (!noun) return area === 'Setup' ? `${n} ${changes} to setup` : `${n} other ${changes}`;
            const verb = area === 'Absences' && action === 'Added' ? 'recorded' : (Object.hasOwn(NOTICE_VERBS, action) ? NOTICE_VERBS[action] : 'changed');
            return `${count(n, noun, words)} ${verb}`;
        });
        return `${who}: ${said.join(', ')}.`;
    }).join(' ');
}
