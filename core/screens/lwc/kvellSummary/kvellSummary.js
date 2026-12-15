// @ts-check
/** @import { Records, DateText, Id } from 'kvell/types' */
import { word, Word } from 'c/kvellWords';
import { NO_NAME } from 'c/kvellGrid';
import { channelFor } from 'c/kvellMessages';
import { roundUp } from 'c/kvellRoundUp';
import { activeOn } from 'c/kvellRules';

/**
 * D155: what still needs the admin on the screen where it is fixed (SHOW-150, SHOW-151, SHOW-156), in
 * plain JavaScript over the records already held, as kvellRoundUp works out Today's. Each screen shows
 * only what is fixed there, and only when there is something: each setup need once (SHOW-158), never who
 * should cover (D23), and never an absence reason (D25).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ id: Id, roomId?: Id | null, ageGroupId?: Id | null, text: string, detail?: string }} SummaryRow
 */

/** At most this many names are listed under a count; the rest are said as "and 3 more". */
export const LISTED = 5;

/**
 * A list cut to LISTED, with the words for the rest ("and 3 more"), or '' when all are listed.
 * @template T
 * @param {T[]} rows
 * @returns {{ rows: T[], more: string }}
 */
export function listed(rows) {
    return { rows: rows.slice(0, LISTED), more: rows.length > LISTED ? `and ${rows.length - LISTED} more` : '' };
}

/**
 * The setup needs fixed on `screen` (Rooms, Teachers or the Calendar), as kvellRoundUp works them out (SHOW-158).
 * @param {Records | null | undefined} data
 * @param {DateText | null | undefined} today
 * @param {string} screen
 * @returns {SummaryRow[]}
 */
function needsOn(data, today, screen) {
    const r = data && today ? roundUp({ data, today }) : null;
    return (r?.setup ?? [])
        .filter((row) => row.actions[0]?.screen === screen)
        .map((row) => ({ id: row.id, roomId: row.actions[0].roomId ?? null, ageGroupId: row.actions[0].ageGroupId ?? null, text: row.title || NO_NAME, detail: row.detail }));
}

/**
 * SHOW-150: what Rooms fixes: the rooms and age groups whose setup keeps their staffing from being worked
 * out (each opening its room or age group); `count` 0 when there are none, and then nothing is shown.
 * @param {Records | null | undefined} data
 * @param {DateText} today
 */
export function roomsSummary(data, today) {
    const setup = needsOn(data, today, 'rooms');
    return { setup: listed(setup), count: setup.length };
}

/**
 * SHOW-151: what Teachers fixes: the rooms with no lead on their usual schedule today (only while the
 * center asks for a lead, R13a, D74), and who has no way to be messaged: those whose messages fall to
 * Copy only because they have no email address (as channelFor routes them, MSG-4, MSG-9). Each teacher
 * opens that teacher. The teachers in no room are the list's own (kvellTeachers adds them).
 * @param {Records | null | undefined} data
 * @param {DateText} today
 */
export function teachersSummary(data, today) {
    const teachers = (data?.teachers ?? []).filter((t) => activeOn(t, today)); // R5: as of today (D153)
    const noLead = needsOn(data, today, 'teachers');
    // As messages are really routed (channelFor, MSG-4, MSG-9): a teacher whose messages fall to Copy
    // only for want of an address, who would go by email if they had one.
    const center = data?.center;
    const unreachable = teachers
        .filter((t) => channelFor(t, center) === 'copy' && channelFor({ ...t, email: 'address@example.invalid' }, center) !== 'copy')
        .map((t) => ({ id: t.id, text: t.name?.trim() || NO_NAME }))
        .sort((a, b) => a.text.localeCompare(b.text));
    return {
        noLead: listed(noLead),
        noLeadTitle: `${Word('rooms', data?.words)} with no ${word('lead', data?.words)} · ${noLead.length}`,
        unreachable: listed(unreachable),
        unreachableTitle: `No way to message · ${unreachable.length}`
    };
}

/**
 * SHOW-156: what the Calendar fixes, above its year's list: the special programs whose need can't be
 * worked out (SHOW-124) and the program records that staff nothing and show on no grid (SHOW-130).
 * @param {Records | null | undefined} data
 * @param {DateText} today
 */
export function calendarNeeds(data, today) {
    const rows = needsOn(data, today, 'calendar');
    return { ...listed(rows), count: rows.length };
}
