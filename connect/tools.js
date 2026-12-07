/**
 * What an assistant (over MCP) or a person (on the command line) can do with Kvell: one list, the
 * same names and inputs in both (API-18). Each answer is worked out by the screens' own plain
 * JavaScript (coverageRules, kvellRoundUp, kvellGrid, kvellMessages) and said in the center's words;
 * each tool's description says what its answer is and what it is not (API-7).
 *
 * A tool's run(session, args, { confirm }) answers { text } or { text, error: true }, or { ask } when
 * Kvell asks first (nothing was done): { message, would, confirm, minutes }.
 */
import { planDay, coverOptions, checkTimes, addDays, weekdayOf, toMinutes, dayStatus, isOpenOn } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';
import { spoken, problemStretches, problemWords, needsText, coverRemovedText, closedDayText, NO_NAME, programLine } from 'c/kvellGrid';
import { placeName, coverPlaceId, coverPlaceFields, compareNames } from 'c/coveragePlaces';
import { roundUp, isNew } from 'c/kvellRoundUp';
import { dayOf, emailProblem } from 'c/kvellMessages';
import { requestReason } from 'c/kvellDates';
import { KvellAnswer } from './session.js';
import { NoAnswer } from './salesforce.js';

const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
const MAX_DAYS = 60; // as the Time off screen: a request of more than 60 days is refused
const HOLD_AFTER = 31; // the records one read holds after a date
const STATUS_LABELS = { new: 'New', setAside: 'Set aside', accepted: 'Accepted', replaced: 'Replaced' };
const SOURCE_LABELS = { email: 'forwarded by email', paste: 'pasted', upload: 'from a file', form: 'the teacher form' };

/** A refusal the connector makes before anything is sent, in plain words. */
export class Refusal extends Error {}

// ---------- words ----------

const isDate = (value) => {
    try {
        weekdayOf(value);
        return true;
    } catch {
        return false;
    }
};
const fmt = (date, options) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(new Date(`${date}T00:00:00Z`));
/** "Tuesday, December 8, 2026". */
export const longDate = (date) => fmt(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
/** "Wed, Dec 9", as the Time off screen writes a date. */
export const shortDate = (date) => (isDate(date) ? fmt(date, { weekday: 'short', month: 'short', day: 'numeric' }) : date || 'No date');
const timesText = (start, end) => (!start && !end ? 'whole day' : spoken(start, end));
const datesText = (startDate, endDate) => {
    if (!startDate) return endDate ? `First day not given, until ${shortDate(endDate)}` : 'No dates yet';
    return endDate && endDate !== startDate ? `${shortDate(startDate)} to ${shortDate(endDate)}` : shortDate(startDate);
};
const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '');
const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const nameOf = (records, id) => (records ?? []).find((r) => r.id === id)?.name?.trim() || NO_NAME;

/** API-4: every answer starts with the center and the date it is about, on the center's clock. */
function heading(session, date) {
    const name = session.data?.center?.name?.trim() || 'The center';
    return `${name} · ${longDate(date)}${date === session.today() ? ' (today at the center)' : ''}`;
}

// ---------- inputs ----------

/** A date given as 2026-12-08, today or tomorrow (the center's), or none: today. */
function dateArg(session, value, required = false) {
    if (value === undefined || value === null || value === '') {
        if (required) throw new Refusal('Give the date, like 2026-12-08, or say today or tomorrow.');
        return session.today();
    }
    const v = norm(value);
    if (v === 'today') return session.today();
    if (v === 'tomorrow') return addDays(session.today(), 1);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !isDate(v)) throw new Refusal(`"${value}" isn't a date Kvell can read. Give it like 2026-12-08, or say today or tomorrow.`);
    return v;
}

/** "HH:MM" on a 24-hour clock, as Kvell's own Apex reads it. */
function timeArg(value, what) {
    if (value === undefined || value === null || value === '') return null;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value))) throw new Refusal(`"${value}" isn't a time. Use hours and minutes, like 09:30. (${what})`);
    return String(value);
}

/** The Time off screen's words for times that won't do. */
function timeProblem(start, end) {
    if (!start || !end) return 'Enter a start and an end time, or choose whole day.';
    const refused = checkTimes(start, end);
    if (refused === 'notOnFiveMinutes') return 'Times must be on five-minute marks, like 9:05.';
    if (refused === 'endNotAfterStart') return 'The end time must be after the start time.';
    return refused ? 'Those times could not be read.' : '';
}

/** API-5: a name in Kvell exactly (letter case and spaces aside), or refused with the names that are. */
function findNamed(records, given, singular, plural) {
    const found = (records ?? []).filter((r) => norm(r.name) === norm(given));
    if (found.length === 1) return found[0];
    const names = (records ?? []).map((r) => r.name?.trim() || NO_NAME).sort(byName);
    if (found.length > 1) throw new Refusal(`More than one ${singular} is called "${String(given).trim()}" in Kvell, so Kvell can't tell which. Change one of their names on Kvell's own screen first.`);
    throw new Refusal(`No ${singular} is called "${String(given).trim()}" in Kvell. The ${plural} are: ${names.join(', ') || 'none yet'}.`);
}
const teacherArg = (session, given) => findNamed(session.data.teachers, given, word('teacher', session.data.words), word('teachers', session.data.words));
/**
 * API-23: where a cover goes: a room or a special program, by its name exactly (D106). Refused with
 * both lists when nothing matches, or when a room and a program share the name.
 */
function placeArg(session, given) {
    const data = session.data;
    const words = data.words;
    const rooms = (data.rooms ?? []).map((r) => ({ ...r, kind: 'room' }));
    const programs = (data.programs ?? []).map((p) => ({ ...p, kind: 'program' }));
    const found = [...rooms, ...programs].filter((r) => norm(r.name) === norm(given));
    if (found.length === 1) return found[0];
    if (found.length > 1) throw new Refusal(`More than one ${word('room', words)} or ${word('program', words)} is called "${String(given).trim()}" in Kvell, so Kvell can't tell which. Change one of their names on Kvell's own screen first.`);
    const names = (list) => list.map((r) => r.name?.trim() || NO_NAME).sort(byName).join(', ') || 'none yet';
    throw new Refusal(`No ${word('room', words)} or ${word('program', words)} is called "${String(given).trim()}" in Kvell. The ${word('rooms', words)} are: ${names(rooms)}. The ${word('programs', words)} are: ${names(programs)}.`);
}

// ---------- reads ----------

/** The day as the home's round-up and the grid say it (API-19). */
async function readDay(session, args) {
    const date = dateArg(session, args.date);
    const data = await session.load(date);
    const words = data.words;
    const w = (k) => word(k, words);
    const plan = planDay(data, date);
    const view = roundUp({ data, today: date });
    const lines = [heading(session, date)];
    // API-21: the special programs running that day, each in one line, even on a closed day (R30).
    const programs = plan.rooms.filter((r) => r.kind === 'program');
    const programLines = programs.map((r) => `- ${programLine(data, r.programId, { start: r.hours.open, end: r.hours.close })}`);
    const programsRunning = programs.length ? ['', `${Word('programs', words)} running`, ...programLines] : [];
    const status = dayStatus(plan);
    if (status === 'programsOnly') {
        // API-22: a closed day with a special program running: the closed-day sentence, the programs,
        // and those needing a look, as Today lists them.
        lines.push(`${closedDayText(data, date, session.today())} Only the ${w('programs')} below run; nobody else is planned in.`, ...programsRunning);
        const coverage = view.groups.find((g) => g.key === 'coverage');
        lines.push('', `${Word('programs', words)} needing a look ${coverage.count}`);
        if (coverage.rows.length) for (const r of coverage.rows) lines.push(`- ${r.title}: ${r.detail}`);
        else lines.push(`- Every ${w('program')} is fully staffed.`);
    } else if (status === 'closed') {
        lines.push(`${closedDayText(data, date, session.today())} Nobody is planned in.`, ...programsRunning);
    } else {
        lines.push(`Open ${spoken(plan.hours.open, plan.hours.close)}.`, ...programsRunning);
        const coverage = view.groups.find((g) => g.key === 'coverage');
        lines.push('', `${Word('rooms', words)} needing a look ${coverage.count}`);
        if (coverage.rows.length) for (const r of coverage.rows) lines.push(`- ${r.title}: ${r.detail}`);
        else lines.push(`- Every ${w('room')} is fully staffed.`);
    }
    const covers = (data.covers ?? []).filter((c) => c.date === date).sort((a, b) => compareNames(placeName(data, coverPlaceId(a)), placeName(data, coverPlaceId(b))) || String(a.start).localeCompare(String(b.start)));
    lines.push('', `${Word('cover', words)}s`);
    lines.push(...(covers.length ? covers.map((c) => `- ${nameOf(data.teachers, c.teacherId)} ${w('covering')} ${placeName(data, coverPlaceId(c))}, ${spoken(c.start, c.end)}`) : [`- None.`]));
    const away = (data.absences ?? []).filter((a) => a.date === date).sort((a, b) => byName(nameOf(data.teachers, a.teacherId), nameOf(data.teachers, b.teacherId)));
    lines.push('', Word('absent', words));
    lines.push(...(away.length ? away.map((a) => `- ${nameOf(data.teachers, a.teacherId)}, ${timesText(a.start, a.end)}`) : ['- Nobody.']));
    const setup = view.groups.find((g) => g.key === 'setup');
    if (setup.rows.length) {
        lines.push('', 'Setup needs');
        for (const r of setup.rows) lines.push(`- ${r.title}: ${r.detail}`);
    }
    const drafts = (data.messages ?? []).filter((m) => m.status === 'draft').length;
    lines.push('', `${Word('messages', words)} waiting in To send: ${drafts}. Time off ${w('requests')} waiting: ${view.requestsWaiting}.`);
    lines.push('', `This is the day as Kvell's coverage rules work it out from the records now, as Coverage and the home show it; ${w('absence')} ${w('reasons')} are never shown here. It is not a suggestion of who should cover: Kvell never suggests.`);
    return { text: lines.join('\n') };
}

const placeText = (seg, data) => {
    const words = data.words;
    switch (seg.place) {
        case 'room':
            return seg.covering ? `${Word('covering', words)} ${placeName(data, seg.roomId)}` : `In ${placeName(data, seg.roomId)}`;
        case 'absent':
            return Word('absent', words);
        case 'break':
            return `On ${word('break', words)}`;
        case 'planning':
            return Word('planning', words);
        case 'onShift':
            return `On shift, not in ${word('room', words) === 'room' ? 'a room' : `a ${word('room', words)}`}`;
        default:
            return `Double-booked (${list((seg.roomIds ?? []).map((id) => placeName(data, id)))})`;
    }
};

function weekOf(date) {
    const monday = addDays(date, 1 - weekdayOf(date));
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** One teacher's week, Monday to Sunday: where they are each day, as their week on Teachers shows it. */
async function readTeacherWeek(session, args) {
    const date = dateArg(session, args.date);
    const data = await session.load(date);
    const teacher = teacherArg(session, args.teacher);
    const lines = [heading(session, date), `${teacher.name.trim()}'s week${teacher.active === false ? ` (no longer an active ${word('teacher', data.words)})` : ''}`];
    for (const day of weekOf(date)) {
        const plan = planDay(data, day);
        // R30: a closed day still lists a special program the teacher covers that day.
        const status = dayStatus(plan);
        const segs = status === 'closed' ? [] : dayOf(data, teacher.id, day);
        let said;
        if (segs.length) said = segs.map((s) => `${placeText(s, data)} ${spoken(s.start, s.end)}`).join('; ');
        else said = status !== 'open' ? 'Closed' : 'Not scheduled';
        lines.push(`- ${shortDate(day)}: ${said}`);
    }
    lines.push('', `This is where Kvell has them from their ${word('usualSchedule', data.words)}, ${word('cover', data.words)}s and ${word('absence', data.words)}s now; ${word('absence', data.words)} ${word('reasons', data.words)} are never shown. It is not their hours or pay: Kvell doesn't keep those.`);
    return { text: lines.join('\n') };
}

/** One room's week: what it needs, its stretches short and who is covering in it, each day. */
async function readRoomWeek(session, args) {
    const date = dateArg(session, args.date);
    const data = await session.load(date);
    // API-23: a special program is read by its name too, its days it doesn't run said as such.
    const room = placeArg(session, args.room);
    const program = room.kind === 'program';
    const words = data.words;
    const what = word(program ? 'program' : 'room', words);
    const lines = [heading(session, date), `${room.name.trim()}'s week${room.active === false ? ` (not an active ${what})` : ''}`];
    const at = (c) => coverPlaceId(c) === room.id; // the place a cover staffs (R29)
    for (const day of weekOf(date)) {
        const planned = planDay(data, day).rooms.find((r) => r.roomId === room.id);
        if (!planned?.hours) {
            lines.push(`- ${shortDate(day)}: ${program ? 'Not running' : 'Closed'}`);
            continue;
        }
        const range = { start: toMinutes(planned.hours.open), end: toMinutes(planned.hours.close) };
        const problems = problemStretches(planned, range).map((s) => `${problemWords(s, planned, words)}, ${spoken(s.start, s.end)}`);
        const covers = (data.covers ?? []).filter((c) => c.date === day && at(c)).map((c) => `${nameOf(data.teachers, c.teacherId)} ${word('covering', words)} ${spoken(c.start, c.end)}`);
        lines.push(`- ${shortDate(day)}: ${needsText(planned, words, program ? undefined : room)}, ${program ? 'runs' : 'open'} ${spoken(planned.hours.open, planned.hours.close)}. ${problems.length ? problems.join('; ') : 'Fully staffed'}.${covers.length ? ` ${list(covers)}.` : ''}`);
    }
    lines.push('', `This is the ${what} as Kvell's coverage rules work it out from the records now. It is not a suggestion of who should cover.`);
    return { text: lines.join('\n') };
}

const factText = (fact, data) => {
    const words = data.words;
    switch (fact.status) {
        case 'onShift':
            return 'On shift, not in a room';
        case 'notScheduled':
            return 'Not scheduled';
        case 'inThisRoom':
            return `Already in this ${word('room', words)}`;
        case 'inRoom':
            return `In ${placeName(data, fact.roomId)}`;
        case 'covering':
            return `${Word('covering', words)} ${placeName(data, fact.roomId)}`;
        case 'break':
            return `On ${word('break', words)}`;
        case 'planning':
            return Word('planning', words);
        case 'absent':
            return Word('absent', words);
        default:
            return 'Double-booked';
    }
};

/** What Assign cover would show for one teacher: their facts, then what choosing them would do. */
function optionText(o, data) {
    const words = data.words;
    const facts = o.facts.map((f) => `${factText(f, data)}, ${spoken(f.start, f.end)}`);
    const effects = o.effects.map((e) => (e.kind === 'under' ? `${placeName(data, e.roomId)} would be ${e.short} ${word('under', words)}, ${spoken(e.start, e.end)}` : `${placeName(data, e.roomId)} would have no ${word('lead', words)}, ${spoken(e.start, e.end)}`));
    if (o.facts.some((f) => f.status === 'absent')) effects.push(`Choosing them fills nothing while they are ${word('absent', words)}`);
    return `${o.name?.trim() || NO_NAME}: ${facts.join('; ')}${effects.length ? `. ${effects.join('; ')}` : ''}`;
}

/** Everyone who could cover a stretch, alphabetically, as Assign cover lists them (D23, D36). */
async function stretchOptions(session, args) {
    const date = dateArg(session, args.date, true);
    const start = timeArg(args.start, 'start');
    const end = timeArg(args.end, 'end');
    const data = await session.load(date);
    const room = placeArg(session, args.room);
    const problem = timeProblem(start, end);
    if (problem) throw new Refusal(problem);
    if (room.kind === 'program') {
        // API-23: a special program is covered only on a day it runs, within its hours there.
        const running = planDay(data, date).rooms.find((r) => r.kind === 'program' && r.programId === room.id);
        if (room.active === false) throw new Refusal(`${room.name.trim()} isn't an active ${word('program', data.words)}, so nobody can cover it.`);
        if (!running) throw new Refusal(`${room.name.trim()} doesn't run on ${shortDate(date)}, so nobody can cover it then.`);
    } else if (!room.active) throw new Refusal(`${room.name.trim()} isn't an active ${word('room', data.words)}, so nobody can cover it.`);
    return { date, room, start, end, data, options: coverOptions(data, date, room.id, start, end) };
}

async function readCoverOptions(session, args) {
    const { date, room, start, end, data, options } = await stretchOptions(session, args);
    const lines = [heading(session, date), `Who could cover ${room.name.trim()}, ${spoken(start, end)}, alphabetically:`];
    lines.push(...(options.length ? options.map((o) => `- ${optionText(o, data)}`) : [`- No active ${word('teachers', data.words)}.`]));
    lines.push('', `This is every active ${word('teacher', data.words)} in alphabetical order with plain facts, as Assign cover lists them. It is not a ranking or a suggestion: Kvell never suggests who should cover; the person chooses.`);
    return { text: lines.join('\n') };
}

const whoOf = (r, data) => (r.teacherId ? nameOf(data.teachers, r.teacherId) : r.from?.trim() ? `${r.from.trim()} (no ${word('teacher', data.words)} matched)` : `No ${word('teacher', data.words)} matched`);
const SHOWS = { new: (r) => isNew(r), 'set aside': (r) => r.status === 'setAside', accepted: (r) => r.status === 'accepted', all: () => true };

async function readTimeOff(session, args) {
    const show = norm(args.show || 'new');
    if (!SHOWS[show]) throw new Refusal(`"${args.show}" isn't one of the lists Kvell keeps. Choose new, set aside, accepted or all.`);
    const data = await session.load();
    const today = session.today();
    const found = (data.requests ?? []).filter(SHOWS[show]).sort((a, b) => String(a.startDate ?? '').localeCompare(String(b.startDate ?? '')) || byName(whoOf(a, data), whoOf(b, data)));
    const lines = [heading(session, today), `Time off ${word('requests', data.words)}, ${show}: ${found.length}`];
    for (const r of found) {
        lines.push(`- ${whoOf(r, data)}: ${datesText(r.startDate, r.endDate)}, ${timesText(r.start, r.end)}. ${STATUS_LABELS[r.status] ?? 'New'}, ${SOURCE_LABELS[r.source] ?? 'pasted'}${r.replacesId ? '. It changes an earlier request' : ''}.`);
    }
    lines.push('', `This is each ${word('request', data.words)}'s ${word('teacher', data.words)}, days, times and status. It is not the ${word('request', data.words)}'s own words or any ${word('absence', data.words)} ${word('reason', data.words)}: those stay on Kvell's Time off screen.`);
    return { text: lines.join('\n') };
}

/** How a draft would go, in To send's words: by email, why it can't, or to copy. */
function routeOf(m, data) {
    const teacher = (data.teachers ?? []).find((t) => t.id === m.teacherId);
    const problem = emailProblem(m, teacher, data.center, data.words);
    if (m.channel === 'email' && !problem) return { line: 'By email', canEmail: true };
    if (m.channel === 'email') return { line: `Can't go by email: ${problem.replace(/\.$/, '')}`, canEmail: false };
    return { line: 'Copy it and send it yourself', canEmail: false };
}

const draftsOf = (data) => (data.messages ?? []).filter((m) => m.status === 'draft').sort((a, b) => String(a.date).localeCompare(String(b.date)) || byName(nameOf(data.teachers, a.teacherId), nameOf(data.teachers, b.teacherId)));

async function readMessages(session) {
    const data = await session.load();
    const words = data.words;
    const drafts = draftsOf(data);
    const lines = [heading(session, session.today()), `${Word('messages', words)} to check in To send: ${drafts.length}`];
    for (const m of drafts) {
        const tags = [m.kind === 'update' ? 'Update' : '', m.changedSinceEdit ? 'Changed since you edited' : ''].filter(Boolean);
        lines.push('', `- To ${nameOf(data.teachers, m.teacherId)}, ${longDate(m.date)}. ${routeOf(m, data).line}.${tags.length ? ` ${tags.join('; ')}.` : ''}`, ...String(m.body ?? '').split('\n').map((l) => `    ${l}`));
    }
    const failed = (data.messages ?? []).filter((m) => m.status === 'failed');
    for (const m of failed) lines.push(`- Didn't go: to ${nameOf(data.teachers, m.teacherId)}, ${longDate(m.date)}: ${m.result || 'no reason given'}`);
    lines.push('', `These are the drafts Kvell made when changes moved ${word('teachers', words)}; nothing has been sent. Sending is the person's: send_messages asks them first.`);
    return { text: lines.join('\n') };
}

async function readHistory(session, args) {
    const date = dateArg(session, args.date);
    const data = await session.load();
    const answer = await session.history(date);
    const zone = data.center?.timeZone;
    const at = (iso) => {
        try {
            return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
        } catch {
            return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
        }
    };
    const lines = [heading(session, date), `Changes: ${(answer.entries ?? []).length}`];
    for (const e of answer.entries ?? []) lines.push(`- ${at(e.at)}, ${e.byId === answer.me ? 'You' : e.by || 'Someone'}: ${e.label}${e.undone ? ' (Undone)' : ''}`);
    if (answer.more) lines.push('Older entries not shown.');
    lines.push('', `This is Kvell's history of changes that day, newest first, as the History screen lists it. It is not what each change touched, and never an ${word('absence', data.words)} ${word('reason', data.words)}.`);
    return { text: lines.join('\n') };
}

// ---------- changes ----------

/** What a saved change says, then any drafted messages, then the day's rooms short (rule 1: problems shown). */
async function afterChange(session, result, said, date) {
    if (result.asked) return { ask: result.asked };
    const data = session.data;
    const words = data.words;
    if (!result.ok) {
        const lines = [heading(session, date), result.kind === 'changed' ? result.message : `Not done: ${String(result.message ?? '').trim()}`];
        if (result.draftProblem) lines.push(result.draftProblem);
        return { text: lines.join('\n'), error: true };
    }
    const lines = [heading(session, date), said];
    for (const d of result.drafted) {
        const name = nameOf(data.teachers, d.record.teacherId ?? data.messages.find((m) => m.id === d.record.id)?.teacherId);
        lines.push(d.record.status === 'discarded' ? `The draft ${word('message', words)} to ${name} isn't needed any more, so Kvell set it aside.` : `A ${word('message', words)} to ${name} is waiting in To send.`);
    }
    if (result.draftProblem) lines.push(result.draftProblem);
    const view = roundUp({ data, today: date }).groups.find((g) => g.key === 'coverage');
    if (view) {
        lines.push('', `${Word('rooms', words)} needing a look that day ${view.count}`);
        lines.push(...(view.rows.length ? view.rows.map((r) => `- ${r.title}: ${r.detail}`) : [`- Every ${word('room', words)} is fully staffed.`]));
    }
    return { text: lines.join('\n') };
}

async function recordAbsence(session, args, ctx) {
    const date = dateArg(session, args.date, true);
    const start = timeArg(args.start, 'start');
    const end = timeArg(args.end, 'end');
    const data = await session.load(date);
    const words = data.words;
    const teacher = teacherArg(session, args.teacher);
    if (teacher.active === false) throw new Refusal(`${teacher.name.trim()} is no longer an active ${word('teacher', words)}, so Kvell doesn't record an ${word('absence', words)} for them.`);
    if (start || end) {
        const problem = timeProblem(start, end);
        if (problem) throw new Refusal(problem);
    }
    let reason = null;
    if (args.reason) {
        const reasons = (data.center.absenceReasons ?? []).map((r) => r.trim()).filter(Boolean);
        reason = reasons.find((r) => norm(r) === norm(args.reason)) ?? null;
        if (!reason) throw new Refusal(`"${String(args.reason).trim()}" isn't one of the center's ${word('reasons', words)}. ${reasons.length ? `They are: ${reasons.join(', ')}.` : `The center has none set up; leave it out.`}`);
    }
    const record = { teacherId: teacher.id, date, start, end, reason };
    const overlaps = (a) => !a.start && !a.end ? true : !start && !end ? true : a.start < end && start < a.end;
    if ((data.absences ?? []).some((a) => a.teacherId === teacher.id && a.date === date && overlaps(a))) {
        throw new Refusal(`${teacher.name.trim()} is already ${word('absent', words)} at that time on ${shortDate(date)}.`);
    }
    const result = await session.save({ type: 'saveRecord', kind: 'absence', record }, ctx);
    return afterChange(session, result, `Saved: ${teacher.name.trim()}, ${shortDate(date)}, ${timesText(start, end)}.`, date);
}

async function assignCover(session, args, ctx) {
    const { date, room, start, end, data, options } = await stretchOptions(session, args);
    const teacher = teacherArg(session, args.teacher);
    const option = options.find((o) => o.teacherId === teacher.id);
    if (!option) throw new Refusal(`${teacher.name.trim()} isn't one of the ${word('teachers', data.words)} Assign cover lists (only active ${word('teachers', data.words)} can cover).`);
    // API-23: a cover for a special program names it (programId), never as a room (ACT-67).
    const place = coverPlaceFields(data, room.id);
    const result = await session.save({ type: 'addCover', cover: { teacherId: teacher.id, ...place, date, start, end } }, ctx);
    const shown = `What Assign cover showed for them: ${optionText(option, data).slice(option.name.trim().length + 2)}.`;
    const answer = await afterChange(session, result, `${teacher.name.trim()} is now ${word('covering', data.words)} ${room.name.trim()}, ${spoken(start, end)}. ${shown}`, date);
    return answer;
}

async function removeCover(session, args, ctx) {
    const date = dateArg(session, args.date, true);
    const start = timeArg(args.start, 'start');
    const data = await session.load(date);
    const teacher = teacherArg(session, args.teacher);
    // API-24: a cover in a special program is found by the program's name too.
    const room = placeArg(session, args.room);
    const words = data.words;
    const at = (c) => coverPlaceId(c) === room.id; // the place a cover staffs (R29)
    const theirs = (data.covers ?? []).filter((c) => c.date === date && c.teacherId === teacher.id && at(c) && (!start || c.start === start));
    if (theirs.length !== 1) {
        const that = (data.covers ?? []).filter((c) => c.date === date).map((c) => `${nameOf(data.teachers, c.teacherId)} in ${placeName(data, coverPlaceId(c))}, ${spoken(c.start, c.end)}`);
        if (theirs.length > 1) throw new Refusal(`${teacher.name.trim()} has more than one ${word('cover', words)} in ${room.name.trim()} on ${shortDate(date)}: ${list(theirs.map((c) => spoken(c.start, c.end)))}. Say which by its start time.`);
        throw new Refusal(`${teacher.name.trim()} isn't ${word('covering', words)} ${room.name.trim()}${start ? ` from ${spoken(start, start).split(' to ')[0]}` : ''} on ${shortDate(date)}. That day's ${word('cover', words)}s: ${that.length ? that.join('; ') : 'none'}.`);
    }
    const cover = theirs[0];
    const result = await session.save({ type: 'removeRecord', kind: 'cover', id: cover.id }, ctx);
    const said = coverRemovedText({ teacher: teacher.name.trim(), room: room.name.trim(), on: ` on ${fmt(date, { weekday: 'long', month: 'long', day: 'numeric' })}`, start: cover.start, end: cover.end }, { ok: true }, words);
    return afterChange(session, result, said, date);
}

/** The request a teacher's first day names, among those not yet accepted. */
function requestArg(session, args) {
    const data = session.data;
    const teacher = teacherArg(session, args.teacher);
    const first = dateArg(session, args.first_day, true);
    const theirs = (data.requests ?? []).filter((r) => r.teacherId === teacher.id);
    const found = theirs.filter((r) => r.startDate === first);
    if (found.length === 1) return { teacher, request: found[0] };
    const known = theirs.filter((r) => r.startDate).map((r) => `${datesText(r.startDate, r.endDate)} (${STATUS_LABELS[r.status] ?? 'New'})`);
    if (found.length > 1) throw new Refusal(`${teacher.name.trim()} has more than one ${word('request', data.words)} starting ${shortDate(first)}, so Kvell can't tell which. Open them on Kvell's Time off screen.`);
    throw new Refusal(`Kvell has no ${word('request', data.words)} from ${teacher.name.trim()} starting ${shortDate(first)}. Theirs: ${known.length ? known.join('; ') : 'none'}.`);
}

/**
 * The Time off screen's Accept (kvellLeave.acceptPlan) for a request that changes nothing earlier:
 * one absence per open day not already recorded, then the request marked accepted and checked
 * (D85), as one change. A request that changes an earlier one is accepted on the screen (LEAVE-27).
 */
export function acceptChange(data, request) {
    const words = data.words;
    const w = (k) => word(k, words);
    const name = nameOf(data.teachers, request.teacherId);
    if (request.replacesId) throw new Refusal(`This ${w('request')} changes an earlier one. Accept it on Kvell's Time off screen, where it shows what it will remove first.`);
    if (request.status === 'accepted' || request.status === 'replaced') throw new Refusal(`${name}'s ${w('request')} is already ${STATUS_LABELS[request.status].toLowerCase()}.`);
    // D99, LEAVE-73: the request's reason as Time off shows it (the closest of the center's own), with no mapping.
    const reason = requestReason(request, data.center?.absenceReasons).reason || null;
    const record = {
        id: request.id,
        teacherId: request.teacherId || null,
        reason,
        startDate: request.startDate || null,
        endDate: request.endDate && request.endDate !== request.startDate ? request.endDate : null,
        start: request.start ?? null,
        end: request.end ?? null,
        status: 'accepted',
        checked: true
    };
    if (!record.start && !record.end) {
        record.start = null;
        record.end = null;
    }
    const last = record.endDate ?? record.startDate;
    if (record.endDate && record.endDate < record.startDate) throw new Refusal('The last day is before the first day.');
    if (record.endDate && record.endDate > addDays(record.startDate, MAX_DAYS - 1)) throw new Refusal(`That is more than ${MAX_DAYS} days. Check the dates.`);
    if (record.start || record.end) {
        const problem = timeProblem(record.start, record.end);
        if (problem) throw new Refusal(problem);
    }
    if ((data.teachers ?? []).find((t) => t.id === record.teacherId)?.active === false) throw new Refusal(`${name} is no longer an active ${w('teacher')}. Choose who it is from on Kvell's Time off screen.`);
    const reach = addDays(record.startDate, HOLD_AFTER);
    if (last > reach) throw new Refusal(`Kvell can't hold all of these days at once to check them against the ${w('absence')} records (it can hold ${shortDate(record.startDate)} to ${shortDate(reach)}). Shorten this request to those dates and accept it, then add the rest as a request of its own.`);
    const isOpen = (date) => isOpenOn(data.center, date); // R34
    const overlaps = (a, b) => (!a.start && !a.end) || (!b.start && !b.end) || (a.start < b.end && b.start < a.end);
    const coversAll = (held, wanted) => {
        if (held.some((h) => !h.start && !h.end)) return true;
        if (!wanted.start && !wanted.end) return false;
        let reached = wanted.start;
        for (const h of [...held].sort((a, b) => String(a.start).localeCompare(String(b.start)))) if (h.start <= reached && h.end > reached) reached = h.end;
        return reached >= wanted.end;
    };
    const held = (data.absences ?? []).filter((a) => a.teacherId === record.teacherId);
    const days = [];
    let closed = 0;
    let already = 0;
    for (let date = record.startDate; date <= last; date = addDays(date, 1)) {
        const clashes = held.filter((a) => a.date === date && overlaps(a, record));
        if (!isOpen(date)) closed++;
        else if (coversAll(clashes, record)) already++;
        else if (clashes.length) throw new Refusal(`${shortDate(date)}: part of this is already recorded (${name}, ${timesText(clashes[0].start, clashes[0].end)}). Change or remove that row in the ${w('absence')} records first, or change the times here.`);
        else days.push(date);
    }
    if (!days.length && !already) throw new Refusal('The center is closed on every one of these days.');
    const change = {
        type: 'saveRecords',
        changes: [
            ...days.map((date) => ({ type: 'saveRecord', kind: 'absence', record: { teacherId: record.teacherId, date, start: record.start, end: record.end, reason, requestId: request.id } })),
            { type: 'saveRecord', kind: 'request', record }
        ]
    };
    const count = `${days.length} ${days.length === 1 ? 'day' : 'days'}`;
    const skipped = [closed ? `${closed} closed ${closed === 1 ? 'day' : 'days'} skipped` : '', already ? `${already} ${already === 1 ? 'day' : 'days'} already recorded` : ''].filter(Boolean);
    const recorded = days.length ? `Recorded for ${name} on ${count} (${datesText(days[0], days.at(-1))})` : `Nothing new to record for ${name}`;
    return { change, done: `Accepted. ${recorded}${skipped.length ? `; ${skipped.join(', ')}` : ''}.`, date: days[0] ?? record.startDate };
}

async function acceptRequest(session, args, ctx) {
    const first = dateArg(session, args.first_day, true);
    const data = await session.load(first);
    const { request } = requestArg(session, args);
    const { change, done, date } = acceptChange(data, request);
    const result = await session.save(change, ctx);
    return afterChange(session, result, done, date);
}

async function setAsideRequest(session, args, ctx) {
    const first = dateArg(session, args.first_day, true);
    const data = await session.load(first);
    const { teacher, request } = requestArg(session, args);
    if (!isNew(request) || request.status === 'setAside') {
        throw new Refusal(`${teacher.name.trim()}'s ${word('request', data.words)} starting ${shortDate(first)} is ${(STATUS_LABELS[request.status] ?? 'New').toLowerCase()}, so it isn't set aside again.`);
    }
    const result = await session.save({ type: 'saveRecord', kind: 'request', record: { id: request.id, status: 'setAside' } }, ctx);
    return afterChange(session, result, 'Set aside. Find it under Set aside on Kvell\'s Time off screen.', first);
}

/** "Email 2 messages", as To send's one main button: only the drafts that can go by email (MSG-15). */
async function sendMessages(session, args, ctx) {
    const data = await session.load();
    const words = data.words;
    const date = args.date ? dateArg(session, args.date) : null;
    const teacher = args.teacher ? teacherArg(session, args.teacher) : null;
    const chosen = draftsOf(data).filter((m) => (!date || m.date === date) && (!teacher || m.teacherId === teacher.id));
    const ready = chosen.filter((m) => routeOf(m, data).canEmail);
    const toCopy = chosen.length - ready.length;
    if (!ready.length) {
        throw new Refusal(`No ${word('messages', words)} ${chosen.length ? 'chosen ' : ''}can go by email${chosen.length ? `: ${toCopy} to copy and send yourself from To send` : ' now'}. Nothing was sent.`);
    }
    const result = await session.send(ready.map((m) => m.id), ctx);
    if (result.asked) return { ask: result.asked };
    const today = session.today();
    if (!result.ok) return { text: [heading(session, today), result.kind === 'problem' ? result.message : `Not sent: ${result.message}`].join('\n'), error: true };
    const sent = result.results.filter((r) => r.status === 'Sent');
    const failed = result.results.filter((r) => r.status !== 'Sent');
    const lines = [heading(session, today), `Sent ${sent.length} ${sent.length === 1 ? word('message', words) : word('messages', words)}.`];
    for (const f of failed) lines.push(`Didn't go: to ${f.teacher}, ${shortDate(f.date)}: ${f.result}`);
    if (toCopy) lines.push(`${toCopy} to copy yourself, still in To send.`);
    return { text: lines.join('\n'), error: failed.length > 0 };
}

// ---------- the list ----------

const DATE = { type: 'string', description: 'A date like 2026-12-08, or today or tomorrow (the center\'s clock).' };
const TIME = (what) => ({ type: 'string', description: `${what}, on a 24-hour clock like 09:30, on five-minute marks.` });
const TEACHER = { type: 'string', description: 'The teacher\'s full name exactly as Kvell has it.' };
const PLACE = { type: 'string', description: 'The room\'s or special program\'s name exactly as Kvell has it.' };
const FIRST_DAY = { type: 'string', description: 'The request\'s first day, like 2026-12-08.' };

export const TOOLS = [
    {
        name: 'read_day', title: 'Read a day', params: { date: DATE }, required: [], run: readDay,
        description: 'The center\'s day: opening hours, the special programs running (on a closed day too), rooms and programs needing a look (stretches short, a cover that fills nothing, no lead), who is covering where, who is absent and when, setup needs, and how many messages and time off requests wait. It is the plan Kvell\'s coverage rules work out from the records now. It is not a suggestion of who should cover, and it never shows an absence reason.'
    },
    {
        name: 'read_teacher_week', title: 'Read a teacher\'s week', params: { teacher: TEACHER, date: DATE }, required: ['teacher'], run: readTeacherWeek,
        description: 'Where one teacher is each day, Monday to Sunday of the week holding the date: in which room, covering, on break, planning or absent, with times. It is where Kvell has them from their usual schedule, covers and absences. It is not their hours or pay, and it never shows an absence reason.'
    },
    {
        name: 'read_room_week', title: 'Read a room\'s week', params: { room: PLACE, date: DATE }, required: ['room'], run: readRoomWeek,
        description: 'One room\'s or special program\'s week, Monday to Sunday of the week holding the date: what it needs, its stretches short and who covers in it each day (a program: the days it runs). It is the room as the coverage rules work it out now. It is not a suggestion of who should cover.'
    },
    {
        name: 'read_cover_options', title: 'Read who could cover', params: { room: PLACE, date: DATE, start: TIME('Start'), end: TIME('End') }, required: ['room', 'date', 'start', 'end'], run: readCoverOptions,
        description: 'Every active teacher, alphabetically, with where they are during that stretch and what choosing them would do to other rooms, as Kvell\'s Assign cover lists them. It is not a ranking or a recommendation: Kvell never suggests who should cover; the person chooses.'
    },
    {
        name: 'read_time_off', title: 'Read time off requests', params: { show: { type: 'string', description: 'Which: new (the default), set aside, accepted or all.' } }, required: [], run: readTimeOff,
        description: 'Time off requests: each one\'s teacher, days, times, kind and status, and whether it changes an earlier request. It is not the request\'s own words or any absence reason: those stay on Kvell\'s Time off screen.'
    },
    {
        name: 'read_messages_to_send', title: 'Read messages to send', params: {}, required: [], run: readMessages,
        description: 'The draft messages to teachers waiting in To send, each with its teacher, date, how it would go (by email, or to copy yourself, and why) and its text, and any that didn\'t go. It is what Kvell drafted when changes moved teachers. It is not sent: nothing is sent until the person says yes to send_messages.'
    },
    {
        name: 'read_history', title: 'Read the history', params: { date: DATE }, required: [], run: readHistory,
        description: 'The changes made on one day, newest first: when, who and what, as Kvell\'s History screen lists them. It is not what each change touched, and never an absence reason.'
    },
    {
        name: 'record_absence', title: 'Record an absence', change: true,
        params: { teacher: TEACHER, date: DATE, start: TIME('Start, if not the whole day'), end: TIME('End, if not the whole day'), reason: { type: 'string', description: 'One of the center\'s absence reasons, only if the person gave one.' } },
        required: ['teacher', 'date'], run: recordAbsence,
        description: 'Records a teacher as absent for a whole day or a stretch, as Time off\'s Record absence does, then says which rooms are short that day. It saves one absence. It does not assign cover, and it does not send anything.'
    },
    {
        name: 'assign_cover', title: 'Assign a cover', change: true,
        params: { teacher: TEACHER, room: PLACE, date: DATE, start: TIME('Start'), end: TIME('End') }, required: ['teacher', 'room', 'date', 'start', 'end'], run: assignCover,
        description: 'Places a teacher the person chose in a room, or in a special program on a day it runs, for a stretch, as Assign cover does; Kvell checks it again and drafts the teacher a message in To send. It saves one cover. It is never Kvell\'s choice, and it sends nothing.'
    },
    {
        name: 'remove_cover', title: 'Remove a cover', change: true,
        params: { teacher: TEACHER, room: PLACE, date: DATE, start: TIME('The cover\'s start, when they have more than one there that day') }, required: ['teacher', 'room', 'date'], run: removeCover,
        description: 'Removes one cover, as Remove on the grid does, and drafts the teacher a message in To send. It removes one cover. It does not remove an absence, and it sends nothing.'
    },
    {
        name: 'accept_request', title: 'Accept a time off request', change: true, params: { teacher: TEACHER, first_day: FIRST_DAY }, required: ['teacher', 'first_day'], run: acceptRequest,
        description: 'Accepts a time off request as Time off\'s Accept does: one absence for each open day not already recorded, and the request marked accepted and checked. A long one asks the person first. It does not accept a request that changes an earlier one (use Kvell\'s screen), and it sends nothing.'
    },
    {
        name: 'set_aside_request', title: 'Set aside a time off request', change: true, params: { teacher: TEACHER, first_day: FIRST_DAY }, required: ['teacher', 'first_day'], run: setAsideRequest,
        description: 'Sets a new time off request aside, as Time off\'s Set aside does. It changes only the request\'s status. It records no absence and deletes nothing.'
    },
    {
        name: 'send_messages', title: 'Send messages', change: true,
        params: { date: { type: 'string', description: 'Only the messages for this date, like 2026-12-08.' }, teacher: { type: 'string', description: 'Only the messages to this teacher (full name).' } }, required: [], run: sendMessages,
        description: 'Sends the draft messages that can go by email, as To send\'s "Email messages" does; drafts to copy stay for the person. Kvell asks the person first, on their own screen, and sends only on their yes: sent messages can\'t be taken back. It never sends a message Kvell hasn\'t drafted.'
    }
];

/**
 * One tool called with its inputs: unknown names and inputs refused (API-5, API-18), Kvell's own
 * refusals passed on word for word (API-11), and Salesforce not answering said as such (API-12).
 */
export async function callTool(session, name, args = {}, ctx = {}) {
    const tool = TOOLS.find((t) => t.name === name);
    if (!tool) return { text: `Kvell has no tool called "${name}". Its tools are: ${TOOLS.map((t) => t.name).join(', ')}.`, error: true };
    const given = Object.keys(args ?? {});
    const unknown = given.filter((k) => !(k in tool.params));
    if (unknown.length) return { text: `${tool.name} doesn't take ${list(unknown.map((k) => `"${k}"`))}. It takes: ${Object.keys(tool.params).join(', ') || 'nothing'}. Nothing was done.`, error: true };
    const missing = tool.required.filter((k) => args[k] === undefined || args[k] === null || String(args[k]).trim() === '');
    if (missing.length) return { text: `${tool.name} needs ${list(missing)}. Nothing was done.`, error: true };
    const notText = given.filter((k) => args[k] !== null && typeof args[k] !== 'string');
    if (notText.length) return { text: `${list(notText)} must be written as text. Nothing was done.`, error: true };
    try {
        // API-25: one tool call at a time, from its reads to its last change.
        return await (session?.exclusive ? session.exclusive(() => tool.run(session, args, ctx)) : tool.run(session, args, ctx));
    } catch (e) {
        if (e instanceof Refusal) return { text: tool.change && !/Nothing was/.test(e.message) ? `${e.message} Nothing was saved.` : e.message, error: true };
        if (e instanceof KvellAnswer) return { text: e.message, error: true };
        if (e instanceof NoAnswer) {
            return { text: tool.change ? 'Salesforce didn\'t answer within 60 seconds, so Kvell can\'t tell whether it was done. Read before trying again.' : 'Salesforce didn\'t answer within 60 seconds. Nothing was changed; try again.', error: true };
        }
        return { text: `The connector met a problem it can't explain (${e?.message ?? e}), so it can't tell whether anything was done. Read before trying again.`, error: true };
    }
}

/** A tool's inputs as JSON Schema, for MCP. */
export function inputSchema(tool) {
    return { type: 'object', properties: tool.params, required: tool.required, additionalProperties: false };
}
