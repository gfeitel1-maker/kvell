/**
 * Is a leave request the same as, or a change to, one the same teacher sent before (LEAVE-25)?
 * Plain TypeScript with no Salesforce import. It only suggests: the leave screen shows what it
 * finds and the admin decides (LEAVE-26).
 *
 * Requests are in the rules' shape (kvellRecords): { id, teacherId, status, text, startDate,
 * endDate, added, replacesId, separate }.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */

import type { Id, DateText, LeaveRequest } from 'kvell/types';

/** How many days apart two requests' dates may be and still look like one changing the other. */
export const NEAR_DAYS = 3;

// An email's own lines: they differ between a pasted body and the same email uploaded as a file.
const HEADER = /^\s*(from|to|cc|date|sent|subject)\s*:/i;
const QUOTED = /^\s*>/;
const WROTE = /^\s*on\b.*\bwrote:\s*$/i;
// Words that take a request back: "never mind", "cancel", "won't need".
const CANCELS = /\b(never\s*mind|cancel(?:s|ed|led|ing|ling|lation)?|won'?t\s+need|will\s+not\s+need|don'?t\s+need|no\s+longer\s+need)\b/i;

/** The message without its email lines, quoted lines or spacing, in lower case: '' when nothing is left. */
export function messageBody(text: unknown): string {
    return String(text ?? '')
        .split(/\r?\n/)
        .filter((line) => !HEADER.test(line) && !QUOTED.test(line) && !WROTE.test(line))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

/** The message's subject line without "Re:", "Fwd:", "FW:" in front, in lower case: '' when there is none. */
export function subjectOf(text: unknown): string {
    const match = /^\s*subject\s*:(.*)$/im.exec(String(text ?? ''));
    if (!match) return '';
    let subject = match[1].trim();
    while (/^(re|fwd?)\s*:/i.test(subject)) subject = subject.replace(/^(re|fwd?)\s*:\s*/i, '');
    return subject.replace(/\s+/g, ' ').toLowerCase();
}

/** The message takes a request back ("never mind", "cancel", "won't need"). */
export function cancels(text: unknown): boolean {
    return CANCELS.test(String(text ?? ''));
}

/** A request's first and last day, or null with no dates ("until Thursday" is that one day). */
function span(request: LeaveRequest): [DateText, DateText] | null {
    const first = request.startDate || request.endDate;
    // first is one of the two dates, so at least one is there.
    return first ? [first, (request.endDate || request.startDate) as DateText] : null;
}

function dayNumber(date: DateText): number {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date));
    return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86400000 : NaN;
}

/** Two spans overlap, or the gap between them is at most NEAR_DAYS days. */
function near(a: [DateText, DateText], b: [DateText, DateText]): boolean {
    const gap = Math.max(dayNumber(a[0]), dayNumber(b[0])) - Math.min(dayNumber(a[1]), dayNumber(b[1]));
    return gap <= NEAR_DAYS;
}

/** a came in before b: by when it was added, then by id (a request with no date added counts as oldest). */
export function isEarlier(a: LeaveRequest, b: LeaveRequest): boolean {
    const x = a.added ?? '';
    const y = b.added ?? '';
    return x < y || (x === y && String(a.id) < String(b.id));
}

/**
 * The earlier request this one most likely repeats or changes, or null:
 * { kind: 'duplicate' | 'change', request }. Only the same teacher's (teacherId, which may be the
 * one the admin has just chosen), never a replaced or not approved one (LEAVE-81: asked again, it is new), newest first. The same message is a
 * duplicate; the same subject, or dates that overlap or touch, is a change; a message with no
 * dates that takes a request back is a change to the newest earlier one.
 */
export function relatedRequest(request: LeaveRequest | null | undefined, requests: LeaveRequest[] | null | undefined, teacherId: Id | null | undefined = request?.teacherId): { kind: 'duplicate' | 'change', request: LeaveRequest } | null {
    if (!request || !teacherId) return null;
    const earlier = (requests ?? [])
        .filter((r) => r.id !== request.id && r.teacherId === teacherId && r.status !== 'replaced' && r.status !== 'notApproved' && isEarlier(r, request))
        .sort((a, b) => (isEarlier(a, b) ? 1 : -1));
    const body = messageBody(request.text);
    const same = body && earlier.find((r) => messageBody(r.text) === body);
    if (same) return { kind: 'duplicate', request: same };
    const subject = subjectOf(request.text);
    const days = span(request);
    // span(r) is asked twice; the first says it is there, and it answers the same each time.
    const changed = earlier.find((r) => (subject && subjectOf(r.text) === subject) || (days && span(r) && near(days, span(r) as [DateText, DateText])));
    if (changed) return { kind: 'change', request: changed };
    if (!days && earlier.length && cancels(request.text)) return { kind: 'change', request: earlier[0] };
    return null;
}
