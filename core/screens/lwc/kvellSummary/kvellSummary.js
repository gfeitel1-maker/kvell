import { addDays } from 'c/coverageRules';
import { isHeld } from 'c/coverageHeld';
import { word, Word, count } from 'c/kvellWords';
import { NO_NAME, closedDayText } from 'c/kvellGrid';
import { channelFor } from 'c/kvellMessages';
import { roundUp } from 'c/kvellRoundUp';
import { isNew } from 'c/kvellAcceptPlan';

/**
 * D151: what each screen's summary card says while nothing is picked (SHOW-150 to SHOW-156), in plain
 * JavaScript over the records already held, as kvellRoundUp works out Today's. Read-only counts and
 * short lists, each line something the screen can narrow to or open; never who should cover (D23), and
 * never an absence reason (D25): only Time off's Absence records show one.
 */

/** At most this many names are listed under a count; the rest are said as "and 3 more". */
export const LISTED = 5;

/** A list cut to LISTED, with the words for the rest ("and 3 more"), or '' when all are listed. */
export function listed(rows) {
    return { rows: rows.slice(0, LISTED), more: rows.length > LISTED ? `and ${rows.length - LISTED} more` : '' };
}

/**
 * SHOW-154: Coverage's chosen day at a glance, as Today's is (SHOW-146): how many rooms (and special
 * programs) are fully staffed of how many, each room under with its first stretch under (to open Assign
 * cover there), and how many teachers are absent and covering. Null while the day isn't held.
 */
export function coverageGlance(data, date) {
    if (!data || !date || !isHeld(data.range, date)) return null;
    const r = roundUp({ data, today: date });
    if (r.status === 'unworkable') return null;
    const [places, out, covering] = r.glance;
    const coverage = r.groups.find((g) => g.key === 'coverage');
    const under = (coverage?.rows ?? [])
        .filter((row) => row.actions[0]?.key === 'assign')
        .map((row) => ({ id: row.id, roomId: row.actions[0].roomId, start: row.actions[0].start, end: row.actions[0].end, text: row.title, detail: row.detail }));
    return {
        closed: r.status === 'closed',
        places: { text: places.text, sub: places.sub ?? '', label: places.label ?? places.text },
        under,
        out: { text: out.text, some: r.teachersOut > 0 },
        covering: { text: covering.text, some: Boolean(covering.to) }
    };
}

/**
 * SHOW-150: Rooms' summary: the setup needs fixed on Rooms (each opens its room or age group), the rooms
 * short today (each opens the day in Coverage at that room), and how many rooms are inactive.
 */
export function roomsSummary(data, today) {
    const words = data?.words;
    const r = data && today ? roundUp({ data, today }) : null;
    const setup = (r?.groups.find((g) => g.key === 'setup')?.rows ?? [])
        .filter((row) => row.actions[0]?.screen === 'rooms')
        .map((row) => ({ id: row.id, roomId: row.actions[0].roomId ?? null, ageGroupId: row.actions[0].ageGroupId ?? null, text: row.title, detail: row.detail }));
    const rooms = new Set((data?.rooms ?? []).map((room) => room.id));
    const short = (r?.groups.find((g) => g.key === 'coverage')?.rows ?? [])
        .filter((row) => row.actions[0]?.key === 'assign' && rooms.has(row.actions[0].roomId))
        .map((row) => ({ id: row.id, roomId: row.actions[0].roomId, text: row.title, detail: row.detail }));
    const inactive = (data?.rooms ?? []).filter((room) => room.active === false).length;
    return {
        setup: listed(setup),
        setupCount: setup.length,
        setupEmpty: 'Nothing to set up.',
        short: listed(short),
        shortCount: short.length,
        shortTitle: `Short today · ${short.length}`,
        shortEmpty: r?.status === 'closed' ? closedDayText(data, today, today) : `No ${word('room', words)} is short today.`,
        inactive: `${count(inactive, 'room', words)} inactive`
    };
}

/**
 * SHOW-152: Time off's summary: the new requests, the requests set aside and the absences in the next
 * 7 days from today, each a count that opens its list; never a reason (D25).
 */
export function timeOffSummary(data, today) {
    const words = data?.words;
    const requests = data?.requests ?? [];
    const last = today ? addDays(today, 6) : '';
    const soon = (data?.absences ?? []).filter((a) => today && a.date >= today && a.date <= last);
    const fresh = requests.filter(isNew).length;
    const aside = requests.filter((r) => r.status === 'setAside').length;
    return {
        fresh: { n: fresh, text: `${fresh} new ${word(fresh === 1 ? 'request' : 'requests', words)}` },
        aside: { n: aside, text: `${aside} set aside` },
        soon: { n: soon.length, text: `${count(soon.length, 'absence', words)} in the next 7 days` }
    };
}

/**
 * SHOW-155: Setup's summary: the setup needs Today lists (SHOW-124, SHOW-130), each opening where it is
 * fixed (Rooms, Teachers or the Calendar).
 */
export function setupNeeds(data, today) {
    const r = data && today ? roundUp({ data, today }) : null;
    const rows = (r?.groups.find((g) => g.key === 'setup')?.rows ?? []).map((row) => {
        const fix = row.actions[0] ?? {};
        return { id: row.id, text: row.title || NO_NAME, detail: row.detail, screen: fix.screen, roomId: fix.roomId ?? null, ageGroupId: fix.ageGroupId ?? null };
    });
    return { ...listed(rows), count: rows.length, empty: 'Nothing missing.' };
}

/**
 * SHOW-151: Teachers' summary, beside the list's own "Not placed" group: who is absent today (by name and
 * the times they are out, never why, D25), whose messages fall to Copy only because they have no email
 * address (as channelFor routes them, MSG-4, MSG-9), and how many substitutes there are. Each name opens
 * that teacher.
 */
export function teachersSummary(data, today) {
    const words = data?.words;
    const teachers = (data?.teachers ?? []).filter((t) => t.active !== false);
    const r = data && today ? roundUp({ data, today }) : null;
    const absent = (r?.groups.find((g) => g.key === 'out')?.rows ?? []).map((row) => ({ id: row.id.slice('out-'.length), text: row.title, detail: row.detail }));
    // As messages are really routed (channelFor, MSG-4, MSG-9): a teacher whose messages fall to Copy
    // only for want of an address, who would go by email if they had one.
    const center = data?.center;
    const unreachable = teachers
        .filter((t) => channelFor(t, center) === 'copy' && channelFor({ ...t, email: 'address@example.invalid' }, center) !== 'copy')
        .map((t) => ({ id: t.id, text: t.name?.trim() || NO_NAME }))
        .sort((a, b) => a.text.localeCompare(b.text));
    const substitutes = teachers.filter((t) => t.role === 'substitute').length;
    return {
        absent: listed(absent),
        absentTitle: `${Word('absent', words)} today · ${absent.length}`,
        absentEmpty: r?.status === 'closed' ? closedDayText(data, today, today) : `No ${word('teacher', words)} is ${word('absent', words)} today.`,
        unreachable: listed(unreachable),
        unreachableTitle: `No way to message · ${unreachable.length}`,
        unreachableEmpty: `Every ${word('teacher', words)} can be messaged.`,
        substitutes: count(substitutes, 'substitute', words)
    };
}
