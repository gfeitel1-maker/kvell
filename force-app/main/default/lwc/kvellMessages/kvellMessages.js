import { planDay, addDays, weekdayOf, toMinutes, toTime, specialDayDates, programDayDates } from 'c/coverageRules';
import { word, aWord } from 'c/kvellWords';
import { programWhere } from 'c/kvellRoundUp';

/**
 * Messages to teachers (R18, R19, D27, D29, D30; docs/protocol/messages.md): who a saved change
 * moves, and what to tell them. Plain JavaScript on top of the coverage rules, with no Salesforce
 * code, so the Windows version can use it too. It never sends anything: it says which drafts to
 * make or change, and the admin reviews and sends them (D30).
 *
 * A message is about one teacher and one date. Its text compares the teacher's day as it was
 * before the first change (`before`, kept on the message) with their day now, so a change undone
 * before sending leaves nothing to say. An absence reason is never read (D25): a teacher's day
 * comes from the plan, which holds none.
 */

/** The channels Kvell can send by today; the others are listed in Setup as not set up yet (D29). */
export const BUILT_CHANNELS = Object.freeze(['email', 'copy']);
/** Every channel a center may have, in the order Setup lists them (wiki/technical/integrations.md). */
export const ALL_CHANNELS = Object.freeze(['email', 'copy', 'outlook', 'vonage', 'teams']);
export const CHANNEL_NAMES = Object.freeze({ email: 'Email', copy: 'Copy', outlook: 'Outlook', vonage: 'Vonage', teams: 'Microsoft Teams' });

/** How many days ahead a usual-schedule change is told, from today (MSG-3). */
export const USUAL_DAYS = 7;

/**
 * One teacher's day on a date: each stretch of where they are, merged when a cover and their usual
 * place are the same room. [{ place, roomId?, roomIds?, covering?, start, end }]. A closed day is [].
 */
export function dayOf(data, teacherId, date) {
    const plan = planDay(data, date);
    const mine = plan.teachers.find((t) => t.teacherId === teacherId);
    const out = [];
    for (const s of mine?.segments ?? []) {
        const seg = { place: s.place, start: s.start, end: s.end };
        if (s.roomId) seg.roomId = s.roomId;
        if (s.roomIds) seg.roomIds = [...s.roomIds];
        if (s.coverId) seg.covering = true;
        // MSG-40: time in a special program keeps where the program is, so moving it is a change to tell.
        if (s.roomId && isProgram(data, s.roomId)) seg.at = programWhere(data, s.roomId);
        const last = out[out.length - 1];
        if (last && last.end === seg.start && sameKind(last, seg)) last.end = seg.end;
        else out.push(seg);
    }
    return out;
}

function sameKind(a, b) {
    return a.place === b.place && a.roomId === b.roomId && Boolean(a.covering) === Boolean(b.covering) && (a.roomIds ?? []).join() === (b.roomIds ?? []).join()
        && (a.at ?? null) === (b.at ?? null);
}

/** A special program's id, standing where a room's does (R27, R29). */
function isProgram(data, id) {
    return !(data.rooms ?? []).some((r) => r.id === id) && (data.programs ?? []).some((p) => p.id === id);
}

/** Two days are the same when every stretch is. */
export function sameDay(a, b) {
    return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

/**
 * MSG-2, MSG-3: the teachers and dates a change may move. A cover moves its teacher on its date
 * (before and after a change to it); a usual block moves its teacher on each matching weekday from
 * today for USUAL_DAYS days; a special day may move anyone on its date. Every other change (child
 * counts, absences, requests, rooms, teachers' details, the center) moves nobody here.
 * Returns [{ teacherId (null: everyone), date }].
 */
export function touchedBy(change, before, today) {
    if (!change) return [];
    if (change.type === 'saveRecords') return (change.changes ?? []).flatMap((c) => touchedBy(c, before, today));
    if (change.type === 'addCover') return [{ teacherId: change.cover.teacherId, date: change.cover.date }];
    if (change.type !== 'saveRecord' && change.type !== 'removeRecord') return [];
    const kind = change.kind;
    const id = change.type === 'removeRecord' ? change.id : change.record?.id;
    const now = change.type === 'saveRecord' ? change.record : null;
    if (kind === 'cover') {
        const was = (before?.covers ?? []).find((c) => c.id === id);
        return [was, now && { ...was, ...now }].filter((c) => c?.teacherId && c.date).map((c) => ({ teacherId: c.teacherId, date: c.date }));
    }
    if (kind === 'usualBlock') {
        const was = (before?.usualBlocks ?? []).find((b) => b.id === id);
        const out = [];
        for (const block of [was, now && { ...was, ...now }]) {
            if (!block?.teacherId) continue;
            for (let i = 0; i < USUAL_DAYS; i++) {
                const date = addDays(today, i);
                if (weekdayOf(date) === Number(block.weekday)) out.push({ teacherId: block.teacherId, date });
            }
        }
        return out;
    }
    if (kind === 'programDay' || kind === 'program') {
        // MSG-37: a special program's day placed, moved or taken off, or the program itself changed
        // (its hours, made inactive, removed), may move whoever covers it on each of its days in the coming week.
        const was = (list, x) => (list ?? []).find((d) => d.id === x);
        const days = (d) => (d?.date ? [d.date, ...programDayDates(d, today, addDays(today, USUAL_DAYS - 1))] : []);
        const programDays = kind === 'programDay'
            ? [was(before?.programDays, id), now && { ...was(before?.programDays, id), ...now }]
            : (before?.programDays ?? []).filter((d) => d.programId === id);
        const dates = [...new Set(programDays.flatMap(days))].filter((date) => date >= today && date < addDays(today, USUAL_DAYS));
        return dates.map((date) => ({ teacherId: null, date }));
    }
    if (kind === 'specialDay') {
        const was = (before?.center?.specialDays ?? []).find((d) => d.id === id);
        // R23: a repeat touches each of its days in the coming week, as it was and as it is now.
        const days = (d) => (d?.date ? [d.date, ...specialDayDates(d, today, addDays(today, USUAL_DAYS - 1))] : []);
        return [...new Set([...days(was), ...days(now && { ...was, ...now })])].map((date) => ({ teacherId: null, date }));
    }
    return [];
}

/**
 * MSG-4: the channel a new message goes by: the teacher's own when the center has it set up and
 * Kvell can send by it, otherwise the center's default, otherwise Copy. Email with no address on
 * the teacher is Copy, since it couldn't go (MSG-9).
 */
export function channelFor(teacher, center) {
    const set = (center?.channels ?? []).filter((c) => BUILT_CHANNELS.includes(c));
    const usable = (c) => set.includes(c) && (c !== 'email' || Boolean(teacher?.email?.trim()));
    if (usable(teacher?.preferredChannel)) return teacher.preferredChannel;
    if (usable(center?.defaultChannel)) return center.defaultChannel;
    return 'copy';
}

/**
 * MSG-1 to MSG-7: what to save after a change has saved, comparing the records before it with the
 * records after it. Returns [{ kind: 'message', record }] in the rules' shape for the record
 * service: a new draft (no id), a draft's new text, or a draft discarded. Nothing is sent.
 *
 * before, after: the rules input around the change (each may carry `range`, the dates it holds).
 * today: the center's today; nothing before it is told.
 * A change made while the center is being set up (the first import, `change.firstSetup`) tells
 * nobody: teachers aren't told about a center being set up (IMPORT-32).
 */
export function draftsFor({ before, after, change, today }) {
    if (!before || !after || !today || change?.firstSetup) return [];
    const holds = (data, date) => !data.range || (date >= data.range.from && date <= data.range.to);
    const pairs = new Map();
    for (const t of touchedBy(change, before, today)) {
        if (t.date < today || !holds(before, t.date) || !holds(after, t.date)) continue;
        const ids = t.teacherId ? [t.teacherId] : (after.teachers ?? []).map((x) => x.id);
        for (const teacherId of ids) pairs.set(`${teacherId}|${t.date}`, { teacherId, date: t.date });
    }
    const out = [];
    const messages = after.messages ?? [];
    for (const { teacherId, date } of [...pairs.values()].sort((a, b) => (a.date + a.teacherId).localeCompare(b.date + b.teacherId))) {
        const teacher = (after.teachers ?? []).find((t) => t.id === teacherId);
        if (!teacher) continue;
        const was = dayOf(before, teacherId, date);
        const now = dayOf(after, teacherId, date);
        // An unsent message for the day (a draft, or one that failed): changed rather than added (MSG-5).
        const open = messages.find((m) => m.teacherId === teacherId && m.date === date && (m.status === 'draft' || m.status === 'failed'));
        if (sameDay(was, now)) continue;
        const ctx = { data: after, teacher, date };
        if (open) {
            const baseline = parseDay(open.before);
            if (sameDay(baseline, now)) {
                // Back to how it was when the message began: nothing to tell (MSG-6).
                if (open.edited) out.push(message({ id: open.id, kvellText: backText(ctx), changedSinceEdit: true }));
                else out.push(message({ id: open.id, status: 'discarded' }));
                continue;
            }
            const { subject, text } = compose(ctx, baseline, now, open.kind);
            const record = { id: open.id, kvellText: text, subject };
            if (open.status === 'failed') Object.assign(record, { status: 'draft', result: null });
            if (open.edited) record.changedSinceEdit = true;
            else record.body = text;
            out.push(message(record));
            continue;
        }
        // After a message has gone, a further change is an update (MSG-7).
        const kind = messages.some((m) => m.teacherId === teacherId && m.date === date && m.status === 'sent') ? 'update' : 'new';
        const { subject, text } = compose(ctx, was, now, kind);
        out.push(message({
            teacherId, date, status: 'draft', kind, channel: channelFor(teacher, after.center), before: JSON.stringify(was),
            subject, body: text, kvellText: text, edited: false, changedSinceEdit: false
        }));
    }
    return out;
}

function message(record) {
    return { kind: 'message', record };
}

/** A message's kept "before" day, from its stored text; [] when missing or unreadable. */
export function parseDay(value) {
    if (Array.isArray(value)) return value;
    try {
        const parsed = JSON.parse(value ?? '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

/**
 * MSG-8: the message, plain and short, in the center's words: a greeting with the first name, the
 * date, what changed, where they are now with times, and the center's name. No absence reason
 * (D25); a teacher absent part of the day is told only that they are marked absent for those times.
 */
export function compose({ data, teacher, date }, was, now, kind = 'new') {
    const words = data.words;
    const first = (teacher.name ?? '').trim().split(/\s+/)[0] || word('teacher', words);
    const day = longDate(date);
    const plan = planDay(data, date);
    const lines = [`Hi ${first},`, ''];
    lines.push(kind === 'update' ? `Another change to your day on ${day}.` : `There's a change to your day on ${day}.`);
    const changed = changes(was, now).map((c) => {
        // Never "instead of not on the plan": time newly on the plan says so after it.
        if (c.was.every((w) => !w)) return `${times(c)}: now ${placeText(c.now, data, true)} (you weren't on the plan then)`;
        const after = c.now ? placeText(c.now, data, true) : 'off the plan';
        const before = [...new Set(c.was.map((w) => (w ? placeText(w, data, true) : 'off the plan')))];
        return `${times(c)}: now ${after}, instead of ${listed(before)}`;
    });
    if (changed.length) lines.push('', 'What changed:', ...changed.map((l) => `- ${l}`));
    lines.push('');
    // MSG-36: on a closed day with a special program running, where they are in it is still told.
    if (plan.closed && !(plan.programsOnly && now.length)) lines.push(`The center is closed that day.`);
    else if (!now.length) lines.push(`You aren't on the plan that day.`);
    else lines.push('Where you are that day:', ...now.map((s) => `- ${times(s)}: ${placeText(s, data, false)}`));
    lines.push('', 'Thank you,', (data.center?.name ?? '').trim() || 'Kvell');
    const subject = kind === 'update' ? `Update: your day on ${day}` : `A change to your day on ${day}`;
    return { subject, text: lines.join('\n') };
}

/** An edited message whose day went back to how it was: what Kvell would now say (MSG-6). */
function backText({ data, teacher, date }) {
    const first = (teacher.name ?? '').trim().split(/\s+/)[0] || word('teacher', data.words);
    return `Hi ${first},\n\nYour day on ${longDate(date)} is back to how it was. Nothing has changed after all.\n\nThank you,\n${(data.center?.name ?? '').trim() || 'Kvell'}`;
}

const STEP = 5;

/**
 * The times where the day changed, minute by minute (in 5-minute steps): each stretch where the
 * teacher is now somewhere else, grouped by where they are now, with where they were.
 * [{ start, end, now (a stretch or null: not on the plan), was: [stretch or null] }]
 */
function changes(was, now) {
    const all = [...was, ...now];
    if (!all.length) return [];
    const from = Math.min(...all.map((s) => toMinutes(s.start)));
    const to = Math.max(...all.map((s) => toMinutes(s.end)));
    const at = (day, m) => day.find((s) => toMinutes(s.start) <= m && m < toMinutes(s.end)) ?? null;
    const same = (a, b) => (a && b ? sameKind(a, b) : a === b);
    const out = [];
    for (let m = from; m < to; m += STEP) {
        const before = at(was, m);
        const after = at(now, m);
        const last = out[out.length - 1];
        if (same(before, after)) continue;
        if (last && last.endMinute === m && same(last.now, after)) {
            last.endMinute = m + STEP;
            if (!last.was.some((w) => same(w, before))) last.was.push(before);
        } else out.push({ startMinute: m, endMinute: m + STEP, now: after, was: [before] });
    }
    return out.map((c) => ({ start: toTime(c.startMinute), end: toTime(c.endMinute), now: c.now, was: c.was }));
}

/** "a", "a and b", "a, b and c". */
function listed(items) {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function roomName(data, roomId, at) {
    // A special program's id stands where a room's does (R27, R29): its name is said, then where it is
    // (MSG-36): "Saturday Family Gym in the Gym".
    const room = (data.rooms ?? []).find((r) => r.id === roomId);
    if (room) return room.name?.trim() || `${aWord('room', data.words)} no longer listed`;
    const program = (data.programs ?? []).find((p) => p.id === roomId);
    if (!program) return `${aWord('room', data.words)} no longer listed`;
    // MSG-40: where it was when the stretch was kept (`at`), so a program moved says both places.
    const where = typeof at === 'string' ? at : programWhere(data, program.id);
    return `${program.name?.trim() || `${aWord('program', data.words)} no longer listed`}${where ? ` ${where}` : ''}`;
}

/** Where a stretch puts the teacher, in the center's words: "in Infants 1", "covering Twos 2", "on break". */
function placeText(s, data, sentence) {
    const words = data.words;
    switch (s.place) {
        case 'room':
            return s.covering ? `${word('covering', words)} ${roomName(data, s.roomId, s.at)}` : `${sentence ? 'in ' : ''}${roomName(data, s.roomId, s.at)}`;
        case 'break':
            return `${sentence ? 'on ' : ''}${word('break', words)}`;
        case 'planning':
            return `${sentence ? 'on ' : ''}${word('planning', words)}`;
        case 'onShift':
            return sentence ? 'on shift' : `on shift, not placed in ${aWord('room', words)}`;
        case 'absent':
            return `marked ${word('absent', words)}`;
        case 'conflict':
            return `placed in ${(s.roomIds ?? []).map((id) => roomName(data, id)).join(' and ')} at once`;
        default:
            return s.place;
    }
}

function times(s) {
    return `${clock(s.start)} to ${clock(s.end)}`;
}

/** "13:05" as "1:05 PM". */
export function clock(time) {
    const minutes = toMinutes(time);
    const h = Math.floor(minutes / 60);
    const suffix = h < 12 || h === 24 ? 'AM' : 'PM';
    return `${h % 12 === 0 ? 12 : h % 12}:${String(minutes % 60).padStart(2, '0')} ${suffix}`;
}

/** "2026-12-08" as "Tuesday, December 8". */
export function longDate(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * MSG-9: whether a message can go by email: its channel is Email, the center has Email set up and
 * the teacher has an address. Otherwise it says why, in words the admin can act on; the message
 * can still be copied.
 */
export function emailProblem(msg, teacher, center, words) {
    if (msg.channel !== 'email') return '';
    const name = (teacher?.name ?? '').trim() || `This ${word('teacher', words)}`;
    if (!(center?.channels ?? []).includes('email')) return 'Email isn\'t set up for the center. Turn it on in Setup, or copy the message.';
    if (!teacher?.email?.trim()) return `${name} has no email address. Add one on ${word('teachers', words)}, or copy the message.`;
    return '';
}
