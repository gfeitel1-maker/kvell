// One intent, two existing adapters. Identity, access and observed revision come
// from the trusted session and save envelope, never from the selected target.
import { checkKeptTimes, isDate } from 'c/kvellDateTime';

import type { AssignCover, SchoolCover, StaffingCover } from 'kvell/types';

function day(date: unknown): asserts date is string {
    if (typeof date !== 'string' || !isDate(date)) throw new Error('Choose a valid coverage date.');
}

function present(id: unknown): id is string {
    return typeof id === 'string' && id.trim().length > 0;
}

// Accept the record shape at older callers. Only transfer the allowed fields.
export function schoolCover(input?: Partial<Pick<AssignCover, 'date' | 'start' | 'end'>> & { teacherId?: string, roomId?: string, programId?: string }): SchoolCover {
    const { teacherId, roomId, programId, date, start, end } = input ?? {};
    if (!present(teacherId)) throw new Error('Choose a staff member.');
    day(date);
    if (typeof start !== 'string' || typeof end !== 'string' || checkKeptTimes(start, end))
        throw new Error('Choose a valid start and end for coverage.');
    const span = { teacherId, date, start, end };
    if (present(roomId) && programId == null) return { ...span, roomId };
    if (present(programId) && roomId == null) return { ...span, programId };
    throw new Error('Choose exactly one destination for coverage.');
}

// Post shifts use hours since the opening date, including 24:00 and later.
// Never normalize an overnight shift onto a different service day.
function minute(value: string) {
    if (typeof value !== 'string' || !/^(?:[0-3][0-9]|4[0-7]):[0-5][0-9]$/.test(value))
        throw new Error('Choose valid coverage hours.');
    return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function staffingCover(input: StaffingCover) {
    const { kind, person, target, date, start, end } = input;
    day(date);
    if ((kind !== 'group' && kind !== 'post') || !Number.isSafeInteger(person) || person < 0 || person >= 0xffffffff ||
        !Number.isSafeInteger(target) || target < 1 || target >= 0xffffffff) throw new Error('Check the staff member and assignment.');
    const from = minute(start), until = minute(end);
    if (from >= until || until - from >= 1440) throw new Error('Check the coverage interval.');
    return { kind, person, target, date, from, until };
}
