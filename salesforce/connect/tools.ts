/**
 * What an assistant (over MCP) or a person (on the command line) can do with Kvell: one list, the
 * same names and inputs in both (API-18). Each answer is worked out by the screens' own plain
 * JavaScript (kvellRules, kvellRoundUp, kvellGrid, kvellMessages, kvellAcceptPlan) and said in the center's words;
 * each tool's description says what its answer is and what it is not (API-7).
 *
 * A tool's run(session, args, { confirm }) answers { text } or { text, error: true }, or { ask } when
 * Kvell asks first (nothing was done): { message, would, confirm, minutes }.
 */
import { planDay, coverFor, dayStatus, groupCoverOptions, activeOn, hasLeft, startsOn } from 'c/kvellRules';
import { word, Word, plural, Plural, count } from 'c/kvellWords';
import { whereWords, factLines, groupHeading, availableText, absentText, plannedAway, plannedAwayText, NOT_AVAILABLE } from 'c/kvellWhere';
import { spoken, problemStretches, problemWords, needsText, coverRemovedText, closedDayText, NO_NAME, programLine } from 'c/kvellGrid';
import { placeName, coverPlaceId, coverPlaceFields, compareNames } from 'c/coveragePlaces';
import { roundUp } from 'c/kvellRoundUp';
import { dayOf, emailProblem } from 'c/kvellMessages';
import { acceptPlan, alreadyAbsent, draftOf, timeErrors, shortDate, datesText, isNew } from 'c/kvellAcceptPlan';
import { isDate, fullDate, longDate, addDays, weekdayOf, toMinutes, timeWords } from 'c/kvellDateTime';
import { KvellAnswer } from './session.ts';
import { NoAnswer } from './salesforce.ts';
import type { Answer } from './salesforce.ts';
import type { KvellSession, Held, Confirming } from './session.ts';
import type { Records } from 'kvell/types';

type Request = NonNullable<Records['requests']>[number];
type Message = NonNullable<Records['messages']>[number];
type CenterData = Held;
/** The door's answer to a send: which went and which didn't (MSG-12), or Kvell's question. */
type SendAnswer = Answer & { asked?: Answer; results: { status?: string; teacher?: string; date?: string; result?: string }[] };
type CoverOption = ReturnType<typeof groupCoverOptions>[number]['options'][number];
/** What the save sequence answers (see session.ts), read for what a change says. */
type Tried = NonNullable<Awaited<ReturnType<KvellSession['save']>>>;

/** What a tool is given: its inputs, each of them text once `callTool` has checked it (none is read before that). */
export interface Args {
    date?: unknown;
    teacher?: unknown;
    room?: unknown;
    start?: unknown;
    end?: unknown;
    reason?: unknown;
    show?: unknown;
    first_day?: unknown;
    location?: unknown;
}

/** Kvell asks first (nothing was done): what it would do, and the code the person's yes sends back. */
export interface Ask {
    message: string;
    would?: string[];
    confirm: string;
    minutes?: number;
}

/** A tool's answer: its words (and whether they are a refusal), or Kvell's question. */
export type Said = { text: string; error?: boolean; ask?: undefined };
export type Asked = { ask: Ask; text?: undefined; error?: undefined };
export type Result = Said | Asked;

/** One tool, as the list below holds it. */
export interface Tool {
    name: string;
    title: string;
    description: string;
    change?: boolean;
    params: Record<string, { type: string; description: string }>;
    required: string[];
    run(session: KvellSession, args: Args, ctx: Confirming): Promise<Result>;
}

// The labels are looked up by a request's status or source, which may be missing: that finds no label, and the code says the usual one (a cast at each use).
const STATUS_LABELS: Record<string, string | undefined> = { new: 'New', setAside: 'Set aside', accepted: 'Accepted', replaced: 'Replaced', notApproved: 'Not approved' };
const SOURCE_LABELS: Record<string, string | undefined> = { email: 'forwarded by email', paste: 'pasted', upload: 'from a file', form: 'the teacher form' };
/** The form's name in the center's word (KIND-13); the history's own lines keep "the teacher form". */
const sourceText = (source: string, words: CenterData['words']) => (source === 'form' ? `the ${word('teacher', words)} form` : SOURCE_LABELS[source] ?? 'pasted');

/** A refusal the connector makes before anything is sent, in plain words. */
export class Refusal extends Error {}

// ---------- words ----------

const timesText = (start: string | null | undefined, end: string | null | undefined) => (!start && !end ? 'whole day' : spoken(start, end));
const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '');
const norm = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const nameOf = (records: { id: string; name?: string }[] | null | undefined, id: string | null | undefined) => (records ?? []).find((r) => r.id === id)?.name?.trim() || NO_NAME;

/** API-4: every answer starts with the center and the date it is about, on the center's clock. */
function heading(session: KvellSession, date: string) {
    const center = word('center', session.data?.words);
    const name = session.data?.center?.name?.trim() || `The ${center}`;
    return `${name} · ${fullDate(date)}${date === session.today() ? ` (today at the ${center})` : ''}`;
}

// ---------- inputs ----------

/** A date given as 2026-12-08, today or tomorrow (the center's), or none: today. */
function dateArg(session: KvellSession, value: unknown, required = false) {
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
function timeArg(value: unknown, what: string) {
    if (value === undefined || value === null || value === '') return null;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value))) throw new Refusal(`"${value}" isn't a time. Use hours and minutes, like 09:30. (${what})`);
    return String(value);
}

/** The Time off screen's words for times that won't do. */
function timeProblem(start: string | null, end: string | null) {
    return timeErrors(start, end)[0] ?? '';
}

/** API-5: a name in Kvell exactly (letter case and spaces aside), or refused with the names that are. */
function findNamed<R extends { name?: string }>(records: R[] | null | undefined, given: unknown, singular: string, plural: string): R & { name: string } {
    const found = (records ?? []).filter((r) => norm(r.name) === norm(given));
    if (found.length === 1) return found[0] as R & { name: string }; // a cast: matched by its name, so it has one
    const names = (records ?? []).map((r) => r.name?.trim() || NO_NAME).sort(compareNames);
    if (found.length > 1) throw new Refusal(`More than one ${singular} is called "${String(given).trim()}". Please rename one in Kvell first.`);
    throw new Refusal(`No ${singular} is called "${String(given).trim()}" in Kvell. The ${plural} are: ${names.join(', ') || 'none yet'}.`);
}
// The records are held (loaded) before a name is looked up: the `!` on `session.data` in this and the next function.
const teacherArg = (session: KvellSession, given: unknown) => findNamed(session.data!.teachers, given, word('teacher', session.data!.words), word('teachers', session.data!.words));
/**
 * API-23: where a cover goes: a room or a special program, by its name exactly (D106). Refused with
 * both lists when nothing matches, or when a room and a program share the name.
 */
function placeArg(session: KvellSession, given: unknown) {
    const data = session.data!;
    const words = data.words;
    const rooms = (data.rooms ?? []).map((r) => ({ ...r, kind: 'room' }));
    const programs = (data.programs ?? []).map((p) => ({ ...p, kind: 'program' }));
    const found = [...rooms, ...programs].filter((r) => norm(r.name) === norm(given));
    if (found.length === 1) return found[0] as (typeof found)[number] & { name: string }; // a cast: matched by its name, so it has one
    if (found.length > 1) throw new Refusal(`More than one ${word('room', words)} or ${word('program', words)} is called "${String(given).trim()}". Please rename one in Kvell first.`);
    const names = (list: { name?: string }[]) => list.map((r) => r.name?.trim() || NO_NAME).sort(compareNames).join(', ') || 'none yet';
    throw new Refusal(`No ${word('room', words)} or ${word('program', words)} is called "${String(given).trim()}" in Kvell. The ${word('rooms', words)} are: ${names(rooms)}. The ${word('programs', words)} are: ${names(programs)}.`);
}

// ---------- reads ----------

/** The day as the home's round-up and the grid say it (API-19). */
async function readDay(session: KvellSession, args: Args): Promise<Result> {
    const date = dateArg(session, args.date);
    const data = await session.load(date);
    const words = data.words;
    const w = (k: string) => word(k, words);
    const plan = planDay(data, date);
    const view = roundUp({ data, today: date });
    const lines = [heading(session, date)];
    // API-21: the special programs running that day, each in one line, even on a closed day (R30).
    const programs = plan.rooms.filter((r) => r.kind === 'program');
    const programLines = programs.map((r) => `- ${programLine(data, r.programId, { start: r.hours!.open, end: r.hours!.close })}`); // a running program has its hours
    const programsRunning = programs.length ? ['', `${Word('programs', words)} running`, ...programLines] : [];
    const status = dayStatus(plan);
    if (status === 'programsOnly') {
        // API-22: a closed day with a special program running: the closed-day sentence, the programs,
        // and those needing a look, as Today lists them.
        lines.push(`${closedDayText(data, date, session.today())} Only the ${w('programs')} below run; nobody else is planned in.`, ...programsRunning);
        const coverage = view.groups.find((g) => g.key === 'coverage')!; // the round-up always has its coverage group
        lines.push('', `${Word('programs', words)} needing a look ${coverage.count}`);
        if (coverage.rows.length) for (const r of coverage.rows) lines.push(`- ${r.title}: ${r.detail}`);
        else lines.push(`- Every ${w('program')} is fully staffed.`);
    } else if (status === 'closed') {
        lines.push(`${closedDayText(data, date, session.today())} Nobody is planned in.`, ...programsRunning);
    } else {
        lines.push(`Open ${spoken(plan.hours!.open, plan.hours!.close)}.`, ...programsRunning);
        const coverage = view.groups.find((g) => g.key === 'coverage')!; // the round-up always has its coverage group
        lines.push('', `${Word('rooms', words)} needing a look ${coverage.count}`);
        if (coverage.rows.length) for (const r of coverage.rows) lines.push(`- ${r.title}: ${r.detail}`);
        else lines.push(`- Every ${w('room')} is fully staffed.`);
    }
    const covers = (data.covers ?? []).filter((c) => c.date === date).sort((a, b) => compareNames(placeName(data, coverPlaceId(a)), placeName(data, coverPlaceId(b))) || String(a.start).localeCompare(String(b.start)));
    lines.push('', Plural('cover', words));
    lines.push(...(covers.length ? covers.map((c) => `- ${nameOf(data.teachers, c.teacherId)} ${w('covering')} ${placeName(data, coverPlaceId(c))}, ${spoken(c.start, c.end)}`) : [`- None.`]));
    const away = (data.absences ?? []).filter((a) => a.date === date).sort((a, b) => compareNames(nameOf(data.teachers, a.teacherId), nameOf(data.teachers, b.teacherId)));
    lines.push('', Word('absent', words));
    lines.push(...(away.length ? away.map((a) => `- ${nameOf(data.teachers, a.teacherId)}, ${timesText(a.start, a.end)}`) : ['- Nobody.']));
    // API-820 (R61): who is planned that day while they aren't available, only when someone is, and never why.
    const planned = plannedAway(plan, data).map((p) => ({ who: nameOf(data.teachers, p.teacherId), text: plannedAwayText(p, (id) => placeName(data, id)) })).sort((a, b) => compareNames(a.who, b.who));
    if (planned.length) lines.push('', NOT_AVAILABLE, ...planned.map((p) => `- ${p.who}: ${p.text}`));
    // The setup needs, as Rooms, Teachers and the Calendar show them (D155: Today no longer lists them).
    if (view.setup.length) {
        lines.push('', 'Setup needs');
        for (const r of view.setup) lines.push(`- ${r.title}: ${r.detail}`);
    }
    const drafts = (data.messages ?? []).filter((m) => m.status === 'draft').length;
    lines.push('', `${Word('messages', words)} waiting in To send: ${drafts}. Time off ${w('requests')} waiting: ${view.requestsWaiting}.`);
    lines.push('', `This is the day as Kvell's coverage rules work it out from the records now, as Coverage and the home show it; ${w('absence')} ${w('reasons')} are never shown here. It is not a suggestion of who should cover: Kvell never suggests.`);
    return { text: lines.join('\n') };
}

/** Where a teacher is in a stretch, as the screens say it (kvellWhere): "In Twos 2", "On break". */
const placeText = (seg: Parameters<typeof whereWords>[0], data: CenterData) => whereWords(seg, data.words, { name: (id: string | null | undefined) => placeName(data, id) }).text;

function weekOf(date: string) {
    const monday = addDays(date, 1 - weekdayOf(date));
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** One teacher's week, Monday to Sunday: where they are each day, as their week on Teachers shows it. */
async function readTeacherWeek(session: KvellSession, args: Args): Promise<Result> {
    const date = dateArg(session, args.date);
    const data = await session.load(date);
    const teacher = teacherArg(session, args.teacher);
    const starts = startsOn(teacher, date); // DATA-68: a first day still to come
    const lines = [heading(session, date), `${teacher.name.trim()}'s week${hasLeft(teacher, date) ? ` (no longer an active ${word('teacher', data.words)})` : starts ? ` (starts ${shortDate(starts)})` : ''}`];
    let away = false;
    for (const day of weekOf(date)) {
        const plan = planDay(data, day);
        // R30: a closed day still lists a special program the teacher covers that day.
        const status = dayStatus(plan);
        // API-820 (R61): on a closed day, a time they aren't available is said only when they are planned then.
        const missing = plannedAway(plan, data).filter((p) => p.teacherId === teacher.id);
        const segs = status === 'closed' ? [] : dayOf(data, teacher.id, day).filter((s) => status === 'open' || s.place !== 'notHere' || missing.length);
        away = away || segs.some((s) => s.place === 'notHere');
        let said;
        const saidOf = (p: (typeof missing)[number]) => plannedAwayText(p, (id) => placeName(data, id)).replace(/\.$/, '');
        // A time planned from its first minute to its last is said once, with what doesn't count.
        const whole = (s: { place: string, start: string, end: string }) => (s.place === 'notHere' ? missing.find((p) => p.start === s.start && p.end === s.end) : undefined);
        const stretchText = (s: (typeof segs)[number]) => {
            const planned = whole(s);
            if (planned) return saidOf(planned);
            return s.place === 'notHere' && s.start === '00:00' && s.end === '24:00' ? NOT_AVAILABLE : `${placeText(s, data)} ${spoken(s.start, s.end)}`;
        };
        if (segs.length) said = [...segs.map(stretchText), ...missing.filter((p) => !segs.some((s) => whole(s) === p)).map(saidOf)].join('; ');
        else said = status !== 'open' ? 'Closed' : 'Not scheduled';
        lines.push(`- ${shortDate(day)}: ${said}`);
    }
    lines.push('', `This is where Kvell has them from their ${word('usualSchedule', data.words)}, ${plural('cover', data.words)} and ${plural('absence', data.words)} now; ${word('absence', data.words)} ${word('reasons', data.words)} are never shown. It is not their hours or pay: Kvell doesn't keep those.${away ? ` ${NOT_AVAILABLE} is all Kvell says of such a time.` : ''}`);
    return { text: lines.join('\n') };
}

/** One room's week: what it needs, its stretches short and who is covering in it, each day. */
async function readRoomWeek(session: KvellSession, args: Args): Promise<Result> {
    const date = dateArg(session, args.date);
    const data = await session.load(date);
    // API-23: a special program is read by its name too, its days it doesn't run said as such.
    const room = placeArg(session, args.room);
    const program = room.kind === 'program';
    const words = data.words;
    const what = word(program ? 'program' : 'room', words);
    const lines = [heading(session, date), `${room.name.trim()}'s week${room.active === false ? ` (not an active ${what})` : ''}`];
    const at = (c: Parameters<typeof coverPlaceId>[0]) => coverPlaceId(c) === room.id; // the place a cover staffs (R29)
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

/** How Assign cover names the places in a teacher's facts: by name, and "this room" (or program) for the one covered. */
const coverPlaces = (data: CenterData, room: { kind: string }) => ({ name: (id: string | null | undefined) => placeName(data, id), here: word(room.kind === 'program' ? 'program' : 'room', data.words) });

/** What Assign cover would show for one teacher: their facts (a partial fit said part by part), then what choosing them would do. */
function optionText(o: CoverOption, data: CenterData, room: { kind: string }) {
    const words = data.words;
    const partial = o.partial;
    // API-19, SHOW-159: when they can be called in that day, said as Assign cover says it, one more fact.
    const facts = [...factLines(o.facts, partial, words, coverPlaces(data, room)), availableText(o.available)].filter(Boolean);
    const effects = o.effects.map((e) => (e.kind === 'under' ? `${placeName(data, e.roomId)} would be ${e.short} ${word('under', words)}, ${spoken(e.start, e.end)}` : `${placeName(data, e.roomId)} would have no ${word('lead', words)}, ${spoken(e.start, e.end)}`));
    const wontCount = absentText(o.facts, words);
    if (wontCount) effects.push(wontCount);
    return `${o.name?.trim() || NO_NAME}: ${facts.join('; ')}${effects.length ? `. ${effects.join('; ')}` : ''}`;
}

/** Everyone who could cover a stretch, as Assign cover lists them (D23, D36). */
async function stretchOptions(session: KvellSession, args: Args) {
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
    // R14, R11: a stretch the rules refuse is refused in words, never listed as nobody.
    const { refused, options } = coverFor(data, date, room.id, start as string, end as string); // casts: start and end are required inputs (callTool checks)
    if (refused) {
        throw new Refusal(timeWords(refused) ?? (room.kind === 'program'
            ? `${room.name.trim()} doesn't run on ${shortDate(date)}, so nobody can cover it then.`
            : `${room.name.trim()} isn't an active ${word('room', data.words)}, so nobody can cover it.`));
    }
    return { date, room, start, end, data, options };
}

async function readCoverOptions(session: KvellSession, args: Args): Promise<Result> {
    const { date, room, start, end, data, options } = await stretchOptions(session, args);
    const words = data.words;
    const here = coverPlaces(data, room).here;
    // R14, SHOW-100: grouped by the facts for the stretch, alphabetical within each group, as Assign cover lists them.
    const lines = [heading(session, date), `Who could cover ${room.name.trim()}, ${spoken(start, end)}, grouped by where they are then, alphabetically within each group:`];
    if (!options.length) lines.push(`- No active ${word('teachers', words)}.`);
    for (const group of groupCoverOptions(options)) {
        lines.push('', `${groupHeading(group.key, words, here)} · ${count(group.options.length, 'teacher', words)}`);
        lines.push(...group.options.map((o) => `- ${optionText(o, data, room)}`));
    }
    lines.push('', `This is every active ${word('teacher', words)} with plain facts, grouped and alphabetical as Assign cover lists them. It is not a ranking or a suggestion: Kvell never suggests who should cover; the person chooses.`);
    return { text: lines.join('\n') };
}

const whoOf = (r: Request, data: CenterData) => (r.teacherId ? nameOf(data.teachers, r.teacherId) : r.from?.trim() ? `${r.from.trim()} (no ${word('teacher', data.words)} matched)` : `No ${word('teacher', data.words)} matched`);
const SHOWS: Record<string, (r: Request) => boolean> = { new: (r) => isNew(r), 'set aside': (r) => r.status === 'setAside', accepted: (r) => r.status === 'accepted', 'not approved': (r) => r.status === 'notApproved', all: () => true };

async function readTimeOff(session: KvellSession, args: Args): Promise<Result> {
    const show = norm(args.show || 'new');
    if (!SHOWS[show]) throw new Refusal(`"${args.show}" isn't one of the lists Kvell keeps. Choose new, set aside, accepted, not approved or all.`);
    const data = await session.load();
    const today = session.today();
    const found = (data.requests ?? []).filter(SHOWS[show]).sort((a, b) => String(a.startDate ?? '').localeCompare(String(b.startDate ?? '')) || compareNames(whoOf(a, data), whoOf(b, data)));
    const lines = [heading(session, today), `Time off ${word('requests', data.words)}, ${show}: ${found.length}`];
    for (const r of found) {
        lines.push(`- ${whoOf(r, data)}: ${datesText(r.startDate, r.endDate)}, ${timesText(r.start, r.end)}. ${STATUS_LABELS[r.status as string] ?? 'New'}, ${sourceText(r.source as string, data.words)}${r.replacesId ? '. It changes an earlier request' : ''}.`);
    }
    lines.push('', `This is each ${word('request', data.words)}'s ${word('teacher', data.words)}, days, times and status. It is not the ${word('request', data.words)}'s own words or any ${word('absence', data.words)} ${word('reason', data.words)}: those stay on Kvell's Time off screen.`);
    return { text: lines.join('\n') };
}

/** How a draft would go, in To send's words: by email, why it can't, or to copy. */
function routeOf(m: Message, data: CenterData) {
    const teacher = (data.teachers ?? []).find((t) => t.id === m.teacherId);
    const problem = emailProblem(m, teacher, data.center, data.words);
    if (m.channel === 'email' && !problem) return { line: 'By email', canEmail: true };
    if (m.channel === 'email') return { line: `Can't go by email: ${problem.replace(/\.$/, '')}`, canEmail: false };
    return { line: 'Copy it and send it yourself', canEmail: false };
}

const draftsOf = (data: CenterData) => (data.messages ?? []).filter((m) => m.status === 'draft').sort((a, b) => String(a.date).localeCompare(String(b.date)) || compareNames(nameOf(data.teachers, a.teacherId), nameOf(data.teachers, b.teacherId)));

async function readMessages(session: KvellSession): Promise<Result> {
    const data = await session.load();
    const words = data.words;
    const drafts = draftsOf(data);
    const lines = [heading(session, session.today()), `${Word('messages', words)} waiting in To send: ${drafts.length}`];
    for (const m of drafts) {
        const tags = [m.kind === 'update' ? 'Update' : '', m.kind === 'room' ? `About who is in their ${word('room', words)}` : '', m.kind === 'timeOff' ? 'About their time off' : '', m.changedSinceEdit ? 'Changed since you edited' : ''].filter(Boolean);
        lines.push('', `- To ${nameOf(data.teachers, m.teacherId)}, ${m.date ? fullDate(m.date) : 'not about one day'}. ${routeOf(m, data).line}.${tags.length ? ` ${tags.join('; ')}.` : ''}`, ...String(m.body ?? '').split('\n').map((l) => `    ${l}`));
    }
    const failed = (data.messages ?? []).filter((m) => m.status === 'failed');
    for (const m of failed) lines.push(`- Didn't go: to ${nameOf(data.teachers, m.teacherId)}, ${m.date ? fullDate(m.date) : 'not about one day'}: ${m.result || 'no reason given'}`);
    lines.push('', `These are the drafts waiting: those Kvell made when changes moved ${word('teachers', words)} or a time off request was decided, and any the person wrote themselves; nothing has been sent. Sending is the person's: send_messages asks them first.`);
    return { text: lines.join('\n') };
}

async function readHistory(session: KvellSession, args: Args): Promise<Result> {
    const date = dateArg(session, args.date);
    const data = await session.load();
    const answer = await session.history(date);
    const zone = data.center?.timeZone;
    const at = (iso: string) => {
        try {
            return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
        } catch {
            return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
        }
    };
    const lines = [heading(session, date), `Changes: ${(answer.entries ?? []).length}`];
    for (const e of answer.entries ?? []) lines.push(`- ${at(e.at as string)}, ${e.byId === answer.me ? 'You' : e.by || 'Someone'}: ${e.label}${e.undone ? ' (Undone)' : ''}`);
    if (answer.more) lines.push('Older entries not shown.');
    lines.push('', `This is Kvell's history of changes that day, newest first, as Setup's History lists it. It is not what each change touched, and never an ${word('absence', data.words)} ${word('reason', data.words)}.`);
    return { text: lines.join('\n') };
}

// ---------- changes ----------

/** What a saved change says, then any drafted messages, then the day's rooms short (rule 1: problems shown). */
async function afterChange(session: KvellSession, result: Tried, said: string, date: string): Promise<Result> {
    if (result.asked) return { ask: result.asked as unknown as Ask }; // a cast: Kvell's own question (API-15), as it came
    const data = session.data!; // the change was worked out from records held
    const words = data.words;
    if (!result.ok) {
        const lines = [heading(session, date), result.kind === 'changed' ? result.message : `Not done: ${String(result.message ?? '').trim()}`];
        if (result.draftProblem) lines.push(result.draftProblem);
        return { text: lines.join('\n'), error: true };
    }
    const lines = [heading(session, date), said];
    for (const d of result.drafted!) { // a cast: a change that was done always says what it drafted (an empty list when nothing)
        const name = nameOf(data.teachers, d.record.teacherId ?? data.messages!.find((m) => m.id === d.record.id)?.teacherId);
        lines.push(d.record.status === 'discarded' ? `The draft ${word('message', words)} to ${name} isn't needed any more, so Kvell set it aside.` : `A ${word('message', words)} to ${name} is ready to send.`);
    }
    if (result.draftProblem) lines.push(result.draftProblem);
    const view = roundUp({ data, today: date }).groups.find((g) => g.key === 'coverage');
    if (view) {
        lines.push('', `${Word('rooms', words)} needing a look that day ${view.count}`);
        lines.push(...(view.rows.length ? view.rows.map((r) => `- ${r.title}: ${r.detail}`) : [`- Every ${word('room', words)} is fully staffed.`]));
    }
    return { text: lines.join('\n') };
}

async function recordAbsence(session: KvellSession, args: Args, ctx: Confirming): Promise<Result> {
    const date = dateArg(session, args.date, true);
    const start = timeArg(args.start, 'start');
    const end = timeArg(args.end, 'end');
    const data = await session.load(date);
    const words = data.words;
    const teacher = teacherArg(session, args.teacher);
    const starts = startsOn(teacher, date);
    if (starts) throw new Refusal(`${teacher.name.trim()} starts ${shortDate(starts)}, so Kvell doesn't record an ${word('absence', words)} for them before that.`);
    if (!activeOn(teacher, date)) throw new Refusal(`${teacher.name.trim()} is no longer an active ${word('teacher', words)}, so Kvell doesn't record an ${word('absence', words)} for them.`);
    if (start || end) {
        const problem = timeProblem(start, end);
        if (problem) throw new Refusal(problem);
    }
    let reason = null;
    if (args.reason) {
        const reasons = ((data.center.absenceReasons as string[] | undefined) ?? []).map((r) => r.trim()).filter(Boolean);
        reason = reasons.find((r) => norm(r) === norm(args.reason)) ?? null;
        if (!reason) throw new Refusal(`"${String(args.reason).trim()}" isn't one of the ${word('center', words)}'s ${word('reasons', words)}. ${reasons.length ? `They are: ${reasons.join(', ')}.` : `The ${word('center', words)} has none set up; leave it out.`}`);
    }
    const record = { teacherId: teacher.id, date, start, end, reason };
    if (alreadyAbsent(data.absences, record, null, data)) {
        throw new Refusal(`${teacher.name.trim()} is already ${word('absent', words)} at that time on ${shortDate(date)}.`);
    }
    const result = await session.save({ type: 'saveRecord', kind: 'absence', record }, ctx);
    return afterChange(session, result, `Saved: ${teacher.name.trim()}, ${shortDate(date)}, ${timesText(start, end)}.`, date);
}

async function assignCover(session: KvellSession, args: Args, ctx: Confirming): Promise<Result> {
    const { date, room, start, end, data, options } = await stretchOptions(session, args);
    const teacher = teacherArg(session, args.teacher);
    // As Assign cover lists them: in its group, so a partial fit is said part by part (R14).
    const option = groupCoverOptions(options).flatMap((g) => g.options).find((o) => o.teacherId === teacher.id);
    if (!option) throw new Refusal(`${teacher.name.trim()} isn't one of the ${word('teachers', data.words)} Assign cover lists (only active ${word('teachers', data.words)} can cover).`);
    // API-23: a cover for a special program names it (programId), never as a room (ACT-67).
    const place = coverPlaceFields(data, room.id);
    const result = await session.save({ type: 'addCover', cover: { teacherId: teacher.id, ...place, date, start, end } as unknown as { date?: string } }, ctx); // a cast: kvellSave's Change names only the cover's date, and this one carries who and where too
    const shown = `What Assign cover showed for them: ${optionText(option, data, room).slice(option.name.trim().length + 2)}.`;
    const answer = await afterChange(session, result, `${teacher.name.trim()} is now ${word('covering', data.words)} ${room.name.trim()}, ${spoken(start, end)}. ${shown}`, date);
    return answer;
}

async function removeCover(session: KvellSession, args: Args, ctx: Confirming): Promise<Result> {
    const date = dateArg(session, args.date, true);
    const start = timeArg(args.start, 'start');
    const data = await session.load(date);
    const teacher = teacherArg(session, args.teacher);
    // API-24: a cover in a special program is found by the program's name too.
    const room = placeArg(session, args.room);
    const words = data.words;
    const at = (c: Parameters<typeof coverPlaceId>[0]) => coverPlaceId(c) === room.id; // the place a cover staffs (R29)
    const theirs = (data.covers ?? []).filter((c) => c.date === date && c.teacherId === teacher.id && at(c) && (!start || c.start === start));
    if (theirs.length !== 1) {
        const that = (data.covers ?? []).filter((c) => c.date === date).map((c) => `${nameOf(data.teachers, c.teacherId)} in ${placeName(data, coverPlaceId(c))}, ${spoken(c.start, c.end)}`);
        if (theirs.length > 1) throw new Refusal(`${teacher.name.trim()} has more than one ${word('cover', words)} in ${room.name.trim()} on ${shortDate(date)}: ${list(theirs.map((c) => spoken(c.start, c.end)))}. Say which by its start time.`);
        throw new Refusal(`${teacher.name.trim()} isn't ${word('covering', words)} ${room.name.trim()}${start ? ` from ${spoken(start, start).split(' to ')[0]}` : ''} on ${shortDate(date)}. That day's ${plural('cover', words)}: ${that.length ? that.join('; ') : 'none'}.`);
    }
    const cover = theirs[0];
    // API-28 (D163): a stand-in's covers come off together, on Today; the connector doesn't offer stand-ins yet.
    if (cover.standsInFor) {
        const absent = nameOf(data.teachers, cover.standsInFor);
        throw new Refusal(`${teacher.name.trim()} is in ${absent}'s place on ${shortDate(date)}. Stand-ins aren't offered here yet: in Kvell's Coverage, choose "Take ${teacher.name.trim()} out of ${absent}'s place".`);
    }
    const result = await session.save({ type: 'removeRecord', kind: 'cover', id: cover.id }, ctx);
    const said = coverRemovedText({ teacher: teacher.name.trim(), room: room.name.trim(), on: ` on ${longDate(date)}`, start: cover.start, end: cover.end }, { ok: true }, words);
    return afterChange(session, result, said, date);
}

/** The request a teacher's first day names, among those not yet accepted. */
function requestArg(session: KvellSession, args: Args) {
    const data = session.data!; // the records are held (the caller loaded them)
    const teacher = teacherArg(session, args.teacher);
    const first = dateArg(session, args.first_day, true);
    const theirs = (data.requests ?? []).filter((r) => r.teacherId === teacher.id);
    const all = theirs.filter((r) => r.startDate === first);
    // LEAVE-81: one asked again after one not approved (or replaced) is the one meant.
    const found = all.length > 1 ? all.filter((r) => r.status !== 'notApproved' && r.status !== 'replaced') : all;
    if (found.length === 1) return { teacher, request: found[0] };
    const known = theirs.filter((r) => r.startDate).map((r) => `${datesText(r.startDate, r.endDate)} (${STATUS_LABELS[r.status as string] ?? 'New'})`);
    if (found.length > 1 || (all.length > 1 && !found.length)) throw new Refusal(`${teacher.name.trim()} has more than one ${word('request', data.words)} starting ${shortDate(first)}, so Kvell can't tell which. Open them on Kvell's Time off screen.`);
    throw new Refusal(`Kvell has no ${word('request', data.words)} from ${teacher.name.trim()} starting ${shortDate(first)}. Theirs: ${known.length ? known.join('; ') : 'none'}.`);
}

/**
 * The Time off screen's Accept (kvellAcceptPlan, the same plan) for a request that changes nothing
 * earlier: one absence per open day not already recorded, then the request marked accepted and
 * checked (D85), as one change. A request that changes an earlier one is accepted on the screen
 * (LEAVE-27). Its form is the request as saved, its reason as Time off shows it (D99, LEAVE-73).
 * The first refusal is passed on; one about the request's teacher says where to choose another.
 */
export function acceptChange(data: Held, request: Request) {
    const name = nameOf(data.teachers, request.teacherId);
    const w = (k: string) => word(k, data.words);
    if (request.replacesId) throw new Refusal(`This ${w('request')} changes an earlier one. Accept it on Kvell's Time off screen, where it shows what it will remove first.`);
    if (request.status === 'accepted' || request.status === 'replaced' || request.status === 'notApproved') throw new Refusal(`${name}'s ${w('request')} is already ${STATUS_LABELS[request.status as string]!.toLowerCase()}.`);
    // The plan treats records that don't say which days they cover as covering all of them (the screen's
    // preview); the connector never accepts days it hasn't checked, so it refuses instead.
    if (!data.range?.from || !data.range?.to) throw new Refusal("Kvell couldn't tell which days its records cover, so it can't check this request.");
    const plan = acceptPlan(data, request, draftOf(request, data.center?.absenceReasons as string[])!);
    const [refused] = plan.errors;
    if (refused) throw new Refusal(refused.field === 'teacherId' ? refused.text.replace(/\.$/, " on Kvell's Time off screen.") : refused.text);
    // The connector has no saved line (SHOW-790 is the screens'), so its answer says the accept too.
    return { change: { type: 'saveRecords', changes: plan.changes }, done: `Accepted ${name}'s ${w('request')}. ${plan.done}`, date: plan.date ?? plan.record.startDate };
}

async function acceptRequest(session: KvellSession, args: Args, ctx: Confirming): Promise<Result> {
    const first = dateArg(session, args.first_day, true);
    const data = await session.load(first);
    const { request } = requestArg(session, args);
    const { change, done, date } = acceptChange(data, request);
    const result = await session.save(change, ctx);
    return afterChange(session, result, done, date);
}

async function setAsideRequest(session: KvellSession, args: Args, ctx: Confirming): Promise<Result> {
    const first = dateArg(session, args.first_day, true);
    const data = await session.load(first);
    const { teacher, request } = requestArg(session, args);
    if (!isNew(request) || request.status === 'setAside') {
        throw new Refusal(`${teacher.name.trim()}'s ${word('request', data.words)} starting ${shortDate(first)} is ${(STATUS_LABELS[request.status as string] ?? 'New').toLowerCase()}, so it isn't set aside again.`);
    }
    const result = await session.save({ type: 'saveRecord', kind: 'request', record: { id: request.id, status: 'setAside' } }, ctx);
    return afterChange(session, result, 'Set aside. Find it under Set aside on Kvell\'s Time off screen.', first);
}

async function notApproveRequest(session: KvellSession, args: Args, ctx: Confirming): Promise<Result> {
    const first = dateArg(session, args.first_day, true);
    const data = await session.load(first);
    const { teacher, request } = requestArg(session, args);
    if (!isNew(request) && request.status !== 'setAside') {
        throw new Refusal(`${teacher.name.trim()}'s ${word('request', data.words)} starting ${shortDate(first)} is ${(STATUS_LABELS[request.status as string] ?? 'New').toLowerCase()}, so it isn't marked not approved.`);
    }
    const result = await session.save({ type: 'saveRecord', kind: 'request', record: { id: request.id, status: 'notApproved' } }, ctx);
    return afterChange(session, result, 'Marked not approved. Find it under Done on Kvell\'s Time off screen.', first);
}

/** "Email 2 messages", as To send's one main button: only the drafts that can go by email (MSG-15). */
async function sendMessages(session: KvellSession, args: Args, ctx: Confirming): Promise<Result> {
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
    const result = (await session.send(ready.map((m) => m.id), ctx)) as SendAnswer; // a cast: the door's answer to a send (kvellSave's Answer names none of its parts), or Kvell's question
    if (result.asked) return { ask: result.asked as unknown as Ask }; // a cast: Kvell's own question (API-15), as it came
    const today = session.today();
    if (!result.ok) return { text: [heading(session, today), result.kind === 'problem' || /^Nothing was sent/.test(result.message as string) ? result.message : `Not sent: ${result.message}`].join('\n'), error: true };
    const sent = result.results.filter((r) => r.status === 'Sent');
    const failed = result.results.filter((r) => r.status !== 'Sent');
    const lines = [heading(session, today), `Sent ${count(sent.length, 'message', words)}.`];
    for (const f of failed) lines.push(`Didn't go: to ${f.teacher}${f.date ? `, ${shortDate(f.date)}` : ''}: ${f.result}`);
    if (toCopy) lines.push(`${toCopy} to copy yourself, still in To send.`);
    return { text: lines.join('\n'), error: failed.length > 0 };
}

// ---------- the list ----------

const DATE = { type: 'string', description: 'A date like 2026-12-08, or today or tomorrow (the center\'s clock).' };
const TIME = (what: string) => ({ type: 'string', description: `${what}, on a 24-hour clock like 09:30, on five-minute marks.` });
const TEACHER = { type: 'string', description: 'The teacher\'s full name exactly as Kvell has it.' };
const PLACE = { type: 'string', description: 'The room\'s or special program\'s name exactly as Kvell has it.' };
const LOCATION = { type: 'string', description: 'Which location, by its name exactly as Kvell has it. Only when Kvell holds more than one; leave it out to be told which there are. Never guess it.' };
const FIRST_DAY = { type: 'string', description: 'The request\'s first day, like 2026-12-08.' };

const ACTIONS: Tool[] = [
    {
        name: 'read_day', title: 'Read a day', params: { date: DATE }, required: [], run: readDay,
        description: 'The center\'s day: opening hours, the special programs running (on a closed day too), rooms and programs needing a look (stretches short, a cover that fills nothing, no lead), who is covering where, who is absent and when, who is planned while not available (never why), setup needs, and how many messages and time off requests wait. It is the plan Kvell\'s coverage rules work out from the records now. It is not a suggestion of who should cover, and it never shows an absence reason.'
    },
    {
        name: 'read_teacher_week', title: 'Read a teacher\'s week', params: { teacher: TEACHER, date: DATE }, required: ['teacher'], run: readTeacherWeek,
        description: 'Where one teacher is each day, Monday to Sunday of the week holding the date: in which room, covering, on break, planning, absent or not available, with times. It is where Kvell has them from their usual schedule, covers and absences. It is not their hours or pay, and it never shows an absence reason.'
    },
    {
        name: 'read_room_week', title: 'Read a room\'s week', params: { room: PLACE, date: DATE }, required: ['room'], run: readRoomWeek,
        description: 'One room\'s or special program\'s week, Monday to Sunday of the week holding the date: what it needs, its stretches short and who covers in it each day (a program: the days it runs). It is the room as the coverage rules work it out now. It is not a suggestion of who should cover.'
    },
    {
        name: 'read_cover_options', title: 'Read who could cover', params: { room: PLACE, date: DATE, start: TIME('Start'), end: TIME('End') }, required: ['room', 'date', 'start', 'end'], run: readCoverOptions,
        description: 'Every active teacher, grouped by where they are during that stretch (free, on a break or planning time, in another room, not scheduled, already there, absent, not available) and alphabetical within each group, with what choosing them would do to other rooms, as Kvell\'s Assign cover lists them. It is not a ranking or a recommendation: Kvell never suggests who should cover; the person chooses.'
    },
    {
        name: 'read_time_off', title: 'Read time off requests', params: { show: { type: 'string', description: 'Which: new (the default), set aside, accepted or all.' } }, required: [], run: readTimeOff,
        description: 'Time off requests: each one\'s teacher, days, times, kind and status, and whether it changes an earlier request. It is not the request\'s own words or any absence reason: those stay on Kvell\'s Time off screen.'
    },
    {
        name: 'read_messages_to_send', title: 'Read messages to send', params: {}, required: [], run: readMessages,
        description: 'The draft messages to teachers waiting in To send, each with its teacher, date, how it would go (by email, or to copy yourself, and why) and its text, and any that didn\'t go. They are what Kvell drafted when changes moved teachers, and messages the person wrote themselves (some about no day). It is not sent: nothing is sent until the person says yes to send_messages.'
    },
    {
        name: 'read_history', title: 'Read the history', params: { date: DATE }, required: [], run: readHistory,
        description: 'The changes made on one day, newest first: when, who and what, as Kvell\'s History (in Setup) lists them. It is not what each change touched, and never an absence reason.'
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
        description: 'Places a teacher the person chose in a room, or in a special program on a day it runs, for a stretch, as Assign cover does; Kvell checks it again and drafts the teacher a message in To send (and, when the center has it turned on, the room\'s other teachers one saying who will be there). It saves one cover. It is never Kvell\'s choice, and it sends nothing. Stand-ins (one person in an absent teacher\'s place for the whole day) aren\'t offered here yet: they are put in on Kvell\'s Today screen and taken out in Coverage or the teacher\'s week.'
    },
    {
        name: 'remove_cover', title: 'Remove a cover', change: true,
        params: { teacher: TEACHER, room: PLACE, date: DATE, start: TIME('The cover\'s start, when they have more than one there that day') }, required: ['teacher', 'room', 'date'], run: removeCover,
        description: 'Removes one cover, as Remove on the grid does, and drafts the teacher a message in To send (and, when the center has it turned on, the room\'s other teachers one). It removes one cover. It does not remove an absence, and it sends nothing. A cover that is part of a stand-in isn\'t removed here: stand-ins aren\'t offered here yet, and come off whole, with Take out in Kvell\'s Coverage.'
    },
    {
        name: 'accept_request', title: 'Accept a time off request', change: true, params: { teacher: TEACHER, first_day: FIRST_DAY }, required: ['teacher', 'first_day'], run: acceptRequest,
        description: 'Accepts a time off request as Time off\'s Accept does: one absence for each open day not already recorded, and the request marked accepted and checked. A long one asks the person first. It does not accept a request that changes an earlier one (use Kvell\'s screen), and it sends nothing; when the center tells the teacher, a message is drafted for To send.'
    },
    {
        name: 'set_aside_request', title: 'Set aside a time off request', change: true, params: { teacher: TEACHER, first_day: FIRST_DAY }, required: ['teacher', 'first_day'], run: setAsideRequest,
        description: 'Sets a new time off request aside, as Time off\'s Set aside does. It changes only the request\'s status. It records no absence and deletes nothing.'
    },
    {
        name: 'not_approve_request', title: 'Mark a time off request not approved', change: true, params: { teacher: TEACHER, first_day: FIRST_DAY }, required: ['teacher', 'first_day'], run: notApproveRequest,
        description: 'Marks a new or set-aside time off request not approved, as Time off\'s Not approved does. It records no absence and deletes nothing. When the center tells the teacher, a message is drafted for To send; nothing is sent.'
    },
    {
        name: 'send_messages', title: 'Send messages', change: true,
        params: { date: { type: 'string', description: 'Only the messages for this date, like 2026-12-08.' }, teacher: { type: 'string', description: 'Only the messages to this teacher (full name).' } }, required: [], run: sendMessages,
        description: 'Sends the draft messages that can go by email, as To send\'s "Email messages" does; drafts to copy stay for the person. Kvell asks the person first, on their own screen, and sends only on their yes: sent messages can\'t be taken back. It never sends a message Kvell hasn\'t drafted.'
    }
];

/** Every tool also takes the location it is for (API-27). */
export const TOOLS = ACTIONS.map((t) => ({ ...t, params: { ...t.params, location: LOCATION } }));

/**
 * One tool called with its inputs: unknown names and inputs refused (API-5, API-18), Kvell's own
 * refusals passed on word for word (API-11), and Salesforce not answering said as such (API-12).
 */
export async function callTool(session: KvellSession, name: unknown, args: Record<string, unknown> = {}, ctx: Confirming = {}): Promise<Result> {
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
        const { location, ...inputs } = args ?? {};
        const run = () => {
            session?.at?.(location);
            return tool.run(session, inputs, ctx);
        };
        return await (session?.exclusive ? session.exclusive(run) : run());
    } catch (e) {
        if (e instanceof Refusal) return { text: tool.change && !/Nothing was/.test(e.message) ? `${e.message} Nothing was saved.` : e.message, error: true };
        if (e instanceof KvellAnswer) return { text: e.message, error: true };
        if (e instanceof NoAnswer) {
            return { text: tool.change ? 'Salesforce didn\'t answer within 60 seconds, so Kvell can\'t tell whether it was done. Read before trying again.' : 'Salesforce didn\'t answer within 60 seconds. Nothing was changed; try again.', error: true };
        }
        return { text: `The connector met a problem it can't explain (${(e as { message?: string } | null)?.message ?? e}), so it can't tell whether anything was done. Read before trying again.`, error: true };
    }
}

/** A tool's inputs as JSON Schema, for MCP. */
export function inputSchema(tool: Pick<Tool, 'params' | 'required'>) {
    return { type: 'object', properties: tool.params, required: tool.required, additionalProperties: false };
}
