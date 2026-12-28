import { specialDaysOn, dayStatus, nextOpenDay, isUsableRatio, standInFor, openWeekdays } from 'c/kvellRules';
import { heldDay } from 'c/coverageHeld';
import { word, Word, aWord, count, plural } from 'c/kvellWords';
import { plannedAway, NOT_AVAILABLE } from 'c/kvellWhere';
import { NO_NAME, daySummary, placesUnder, spoken, problemStretches, closedDayText, needUnknownWords, programsRunText, underLine, unworkableText, unworkableShort, UNWORKABLE_SHORT } from 'c/kvellGrid';
import { placesById, placeName, isProgram, inPlaceOrder, coverPlaceId, compareNames } from 'c/coveragePlaces';
import { weekLabel, longDate, shortDate, monthYear, addDays, weekdayOf, toMinutes, toTime } from 'c/kvellDateTime';
import { isNew, oneTimeAbsenceText } from 'c/kvellAcceptPlan';
import type { Records, Id, DateText, TimeText, Hours, Stretch, DayPlan, PlannedPlace, Problem, Teacher, SpecialDay, UsualDay, Frozen } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';
import type { HeldDay } from 'c/coverageHeld';

/** what choosing an item offers: opening a screen, or a step on Today */
export type Action = { key: string, label: string, primary?: boolean, screen?: string, roomId?: Id | null, start?: TimeText, end?: TimeText,
  ageGroupId?: Id, requestId?: Id, teacherId?: Id, messageId?: Id };
/** one row of Today's groups, or a setup need */
export type Item = { id: string, mark?: string, title: string, detail: string, tag?: string, messageId?: Id,
  standIn?: { teacherId: Id, date: DateText }, actions: Action[] };
/** a group of Today's rows, before its count */
export type Group = { key: string, title: string, rows: Item[] };
/** a problem with the records it names, by kind (docs/rules.md, "Problem kinds") */
export type NamedProblem = Problem & { coverId?: Id, teacherId?: Id, recordId?: Id, recordKind?: string, programId?: Id };
/** a day planned, as the held day gives it */
export type Plan = Frozen<DayPlan>;
/** a day's counts, as the week and the month say them */
export type Counts = ReturnType<typeof import('c/kvellGrid').daySummary> & { programsUnder: number, programsUnknown: number };
export type Counter = (plan: Plan) => Counts;

/** Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts. */

const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function emptyView() {
    return { setup: [], roomsShort: 0, roomsCount: 0, teachersCount: 0, calendarCount: 0, requestsWaiting: 0, teachersOut: 0, drafts: 0, failed: 0, status: null, todayNote: '', nextOpenDay: null, nothingToPrint: '', groups: [], plan: { choices: [], defaultChoice: 'all', disabled: true }, week: [], weekLabel: '', month: { label: '', weekdays: [], days: [] }, shown: null };
}

/**
 * Today's round-up for the home (D64, D71, D72, D207) and the counts beside the screens in the app's
 * list: what needs attention (coverage, who is absent, time-off requests, messages), today's plan, and
 * the calendar (D58). The setup needs are worked out here too (`setup`), but Today doesn't
 * list them (D155): each is shown once, on the screen where it is fixed (Rooms, Teachers or the
 * Calendar), and counted beside that screen.
 * Plain TypeScript over the rules' plan; the rules keep each day's plan per data set, so asking
 * again is cheap. The week and the month are
 * worked out only with `calendar` (Coverage's Week and Month): they plan every day of the month, which
 * the home and the counts beside the screens don't show (S4). `weeks` and `months` move the
 * calendar's week and month on from today's (Previous / Next).
 */
export function roundUp({ data, today, calendar = false, weeks = 0, months = 0 }: { data: Records | null | undefined, today: string | null | undefined, calendar?: boolean, weeks?: number, months?: number }) {
    if (!data || !today) return emptyView();
    const words = data.words;
    const w: (k: string) => string = (k) => word(k, words);
    // ACT-2: a day is planned only when its records are held.
    const planOf: (date: DateText) => Plan | null = (date) => heldDay(data, date).plan;
    const todayHeld = heldDay(data, today);
    const plan = todayHeld.plan;
    // R30: a closed day with a special program running is staffed for the programs alone (SHOW-121).
    const status = plan ? dayStatus(plan) : null;
    const programsOnly = status === 'programsOnly';
    const open = Boolean(plan) && status !== 'closed';
    // D74: no lead is never shown, in marks or words, while the center's lead check is off (SHOW-91).
    const leadCheck = data.center?.leadRequired === true;
    const roomsById = placesById(data); // rooms, and special programs after them (R27)
    // A message or cover missing its teacher finds no one, so is "(no name)".
    const teachersById: Map<Id | null | undefined, Teacher> = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const roomName: (id: Id | null | undefined) => string = (id) => placeName(data, id);
    const teacherName: (id: Id | null | undefined) => string = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    // `open` holds only with a plan, and a day open or running programs has its hours (R32).
    const day = open ? { start: toMinutes(((plan as Plan).hours as Hours).open), end: toMinutes(((plan as Plan).hours as Hours).close) } : { start: 0, end: 0 };
    // A stretch cut to the day's hours, or '' when none of it is in them (R39: one counted to the day's end can be).
    const clip: (s: Stretch) => string = (s) => {
        const [from, to] = [Math.max(toMinutes(s.start), day.start), Math.min(toMinutes(s.end), day.end)];
        return to > from ? spoken(toTime(from), toTime(to)) : '';
    };
    // R35: the rooms, then the special programs, in the order every screen shows them.
    // `open` holds only with a plan.
    const ordered = inPlaceOrder(open ? (plan as Plan).rooms : [], roomsById).map((r) => ({ planned: r }));

    // Coverage today: one item per room under, its stretches on its line, so the rows match the count
    // (D83, U7: a room short twice in a day is one row and counts once); choosing it opens its first
    // stretch. No lead alone is one item for all rooms.
    const coverage: Item[] = [];
    const coverageRooms: Set<Id | null> = new Set();
    const noLeadRooms: string[] = [];
    const setup: Item[] = [];
    // Fixing a setup need opens Rooms with the room or age group to fix chosen.
    const fixInRooms: (chosen: { roomId?: Id, ageGroupId?: Id }) => Action = (chosen) => ({ key: 'rooms', label: `Open in ${Word('rooms', words)}`, screen: 'rooms', ...chosen });
    const fixOnCalendar = { key: 'calendar', label: 'Open in Calendar', screen: 'calendar' };
    // Why a room's or program's need is unknown: the plan says (R6, R12, R28); this only words it.
    const unknownWhy: (planned: Frozen<PlannedPlace>) => string = (planned) => {
        const { fix } = needUnknownWords(planned, words);
        return fix.charAt(0).toUpperCase() + fix.slice(1);
    };
    for (const { planned } of ordered) {
        const name = roomName(planned.roomId);
        const stretches = problemStretches(planned, day);
        const under = stretches.filter((s) => s.short > 0);
        if (under.length) {
            coverageRooms.add(planned.roomId);
            const [first] = under;
            coverage.push({
                id: `under-${planned.roomId}`,
                mark: 'kv-mark-under',
                title: name,
                detail: underLine(under, planned, words),
                // No tag: the line already says it is under, and the mark shows it (U24).
                tag: '',
                actions: [
                    { key: 'assign', label: `Assign ${w('cover')}`, primary: true, roomId: planned.roomId, start: first.start, end: first.end },
                    { key: 'grid', label: 'Open in Coverage', roomId: planned.roomId }
                ]
            });
        }
        // R33: the lead check never applies to a special program.
        if (leadCheck && planned.kind !== 'program' && stretches.some((s) => s.noLead && !s.short)) {
            noLeadRooms.push(name);
            coverageRooms.add(planned.roomId);
        }
        if (stretches.some((s) => s.unknown)) {
            setup.push({
                id: `unknown-${planned.roomId}`,
                mark: 'kv-mark-unknown',
                title: name,
                detail: unknownWhy(planned),
                tag: 'Setup',
                // A special program is set up on the Calendar (D106), a room on Rooms.
                actions: [planned.kind === 'program' ? fixOnCalendar : fixInRooms({ roomId: planned.roomId }), { key: 'grid', label: 'Open in Coverage', roomId: planned.roomId }]
            });
        }
    }
    // A cover during its teacher's absence fills nothing (R3): said, so a room still short isn't a puzzle.
    const coversById = new Map((data.covers ?? []).map((c) => [c.id, c]));
    // `open` holds only with a plan; a coverDuringAbsence names its cover (docs/rules.md, "Problem kinds").
    const absentCovers = new Set(open ? (plan as Plan).problems.filter((p) => p.kind === 'coverDuringAbsence').map((p) => ((p as NamedProblem).coverId as Id)) : []);
    // R61 (SHOW-826): so does a cover while its teacher isn't available, said the same way and never why.
    const awayCovers = new Set((open ? plannedAway(plan, data) : []).flatMap((p) => p.coverIds));
    // Once each: one cover can fall partly in an absence and partly in such a time.
    for (const coverId of new Set([...absentCovers, ...awayCovers])) {
        // The plan is of these records, so the cover it names is among them.
        const cover = coversById.get(coverId) as import('kvell/types').Cover;
        const placeId = coverPlaceId(cover); // a special program's cover names the program (R29)
        coverageRooms.add(placeId);
        coverage.push({
            id: `absent-cover-${coverId}`,
            mark: 'kv-mark-cover',
            title: teacherName(cover.teacherId),
            detail: `${Word('covering', words)} ${roomName(placeId)}, ${clip(cover)}, but ${absentCovers.has(coverId) ? w('absent') : NOT_AVAILABLE.toLowerCase()}`,
            tag: '',
            actions: [{ key: 'grid', label: 'Open in Coverage', roomId: placeId }]
        });
    }
    if (noLeadRooms.length) {
        const shown = noLeadRooms.slice(0, 3).join(', ');
        coverage.push({
            id: 'nolead',
            mark: 'kv-mark-nolead',
            title: `No ${w('lead')} at times`,
            detail: `${count(noLeadRooms.length, 'room', words)}: ${noLeadRooms.length > 3 ? `${shown} and ${noLeadRooms.length - 3} more` : shown}`,
            tag: '',
            actions: [{ key: 'grid', label: 'Open in Coverage' }]
        });
    }

    // Setup needs from the records themselves: a room with no lead on its usual schedule today (only
    // when the center asks for a lead, R13a, D74), and an age group whose ratio can't be used.
    const leadsHome = new Set(plan ? plan.teachers.filter((t) => teachersById.get(t.teacherId)?.role === 'lead').map((t) => t.homeRoomId) : []);
    // A special program has no usual schedule: only covers staff it (R29).
    for (const { planned } of leadCheck ? ordered.filter((o) => o.planned.kind !== 'program') : []) {
        // A need not known (null) is no need here, as `null > 0` is false.
        if (!leadsHome.has(planned.roomId) && planned.required.some((q) => (q.need as number) > 0)) {
            setup.push({
                id: `nolead-home-${planned.roomId}`,
                mark: 'kv-mark-unknown',
                title: roomName(planned.roomId),
                detail: `No ${w('lead')} on its ${w('usualSchedule')} today`,
                tag: 'Setup',
                actions: [
                    { key: 'teachers', label: `Change ${aWord('usualSchedule', words)} in ${Word('teachers', words)}`, screen: 'teachers' },
                    { key: 'grid', label: 'Open in Coverage', roomId: planned.roomId }
                ]
            });
        }
    }
    for (const g of data.ageGroups ?? []) {
        if (!isUsableRatio(g.childrenPerTeacher)) {
            setup.push({
                id: `ratio-${g.id}`,
                mark: 'kv-mark-unknown',
                title: g.name?.trim() || NO_NAME,
                detail: `${Word('children', words)} per ${w('teacher')} must be 1 or more`,
                tag: 'Setup',
                actions: [fixInRooms({ ageGroupId: g.id })]
            });
        }
    }

    // SHOW-130: a cover or program day that staffs nothing and shows on no grid is a setup need, so it is seen.
    setup.push(...programRecordNeeds(data, today, plan, planOf, teacherName, fixOnCalendar));

    // Time-off requests still to process (D65), counted beside Time off and on Today (SHOW-634).
    const requestsWaiting = (data.requests ?? []).filter(isNew).length;

    // Messages (R18, R19, MSG-14): the drafts waiting and the failed sends, counted beside To send and on Today.
    const messages = messageCounts(data);
    // SHOW-161 (D163): "Sam Example in their place", when someone stands in for them today; R40 (D175):
    // one for each shift, "Sam Example and Kit Float in their place".
    const standInSaid: (id: Id) => string = (id) => {
        const covers = [...standInFor(data, today, id).covers].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
        const names = [...new Set(covers.map((c) => c.teacherId))].map(teacherName);
        return names.length ? `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} in their place` : '';
    };

    // SHOW-632: who's out today, one item each, by name with the times they are out, never why (D25).
    // SHOW-161 (D163): someone out the whole day can have one person put in their place (`standIn`),
    // said with their name once someone is.
    // `open` holds only with a plan.
    const out = (open ? (plan as Plan).teachers : []).filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent'));
    // R39 (SHOW-176): an absence with only one of its two times is said on its row, to confirm or fix in
    // Time off. A row showing only that shift's times doesn't say them twice; with more than one stretch
    // out, the words name the one it counts.
    // Asked only of someone out today, so on an open day, with its plan; a oneTimeAbsence names its teacher.
    const oneTime: (id: Id, stretches: number) => string = (id, stretches) =>
        (plan as Plan).problems
            .filter((p) => p.kind === 'oneTimeAbsence' && (p as NamedProblem).teacherId === id)
            .map((p) => `${oneTimeAbsenceText(p, words, { times: stretches > 1 })} Confirm or fix its times in ${Word('timeOff', words)}.`)
            .join(' ');
    const outRows = out
        .map((t) => ({
            id: `out-${t.teacherId}`,
            mark: '',
            title: teacherName(t.teacherId),
            detail: ((times) => [[times.join(' and '), standInSaid(t.teacherId)].filter(Boolean).join('; '), oneTime(t.teacherId, times.length)].filter(Boolean).join('. '))(
                t.segments.filter((s) => s.place === 'absent').map((s) => clip(s)).filter(Boolean)
            ),
            ...(standInFor(data, today, t.teacherId).allDay ? { standIn: { teacherId: t.teacherId, date: today } } : {}),
            actions: [
                { key: 'teacher', label: 'Open their week', screen: 'teacher', teacherId: t.teacherId },
                { key: 'grid', label: 'Open in Coverage' }
            ]
        } as Item))
        .sort((a, b) => compareNames(a.title, b.title));
    // On a closed day, or while today isn't loaded, today's coverage and who is absent give way to one line.
    const program: (id: Id | null) => boolean = (id) => isProgram(data, id);
    // SHOW-122: what today's coverage counts, rooms and special programs each named ("2 rooms and 1 special program").
    // On a closed day with only programs running, none short is "0 special programs" (SHOW-129).
    const shortSaid = placesSaid([...coverageRooms].filter((id) => !program(id)).length, [...coverageRooms].filter(program).length, words, programsOnly);
    // Only the groups shown: Boolean leaves out the `false` of a closed day's.
    const groups = ([
        open && { key: 'coverage', title: 'Coverage today', rows: coverage },
        open && { key: 'out', title: `${Word('absent', words)} today`, rows: outRows }
    ]
        .filter(Boolean) as Group[])
        .map((g) => {
            // Coverage is counted in rooms (D83), so its count names them: "· 2 rooms" over 3 stretches.
            const count = g.key === 'coverage' ? shortSaid : String(g.rows.length);
            return { ...g, count: `· ${count}` };
        });

    // Today's plan (D111): All rooms or Daily summary, to print, email or text, nothing else.
    const dayPlan = planChoices(data, open, ordered.filter((o) => o.planned.kind !== 'program').length, ordered.filter((o) => o.planned.kind === 'program').length);

    return {
        // D155, SHOW-158: the setup needs, each shown and counted once, on the screen where it is fixed
        // (its first action's screen: Rooms, Teachers or the Calendar); Today lists none of them.
        setup,
        // Coverage's count beside the screens (D105): the rooms in today's coverage, each counted once,
        // special programs among them (SHOW-122), said in words as `shortSaid`.
        roomsShort: coverageRooms.size,
        shortSaid,
        roomsCount: setup.filter((i) => i.actions[0].screen === 'rooms').length,
        teachersCount: setup.filter((i) => i.actions[0].screen === 'teachers').length,
        calendarCount: setup.filter((i) => i.actions[0].screen === 'calendar').length,
        requestsWaiting,
        // Who is out today, and To send's count: the drafts waiting and the failed sends (R18, R19).
        teachersOut: out.length,
        drafts: messages.drafts,
        failed: messages.failed,
        status: todayHeld.status === 'unworkable' ? 'unworkable' : status,
        // ACT-2: unworkable only because the rules themselves stopped (heldDay), said as such.
        stopped: Boolean(todayHeld.stopped),
        // SHOW-121: a special program running on a closed day is said after the closed-day sentence.
        todayNote: todayHeld.status === 'unworkable' ? unworkableText('Today', todayHeld, words) : !plan ? 'Loading…' : status !== 'open' ? [closedDayText(data, today, today), programsOnly ? programsRunText(data, plan) : ''].filter(Boolean).join(' ') : '',
        // D104: on a closed day, the next day the center opens, to open in Coverage (R34).
        nextOpenDay: status && status !== 'open' ? nextOpenDay(data, today) : null,
        // D104: a closed day has no plan to print, email or text, so Today's plan says so instead of
        // offering choices; with a special program running there is its plan (SHOW-123).
        nothingToPrint: status === 'closed' ? 'No plan today.' : '',
        groups,
        plan: dayPlan,
        ...(calendar ? calendarOf(data, today, (date: DateText) => heldDay(data, date), weeks, months, leadCheck) : { week: [], weekLabel: '', month: emptyView().month, shown: null })
    };
}

/**
 * Two letters for a name's square mark (SHOW-632): the first letters of its first and last words, or the
 * first two of a one-word name; "?" for no name (or "(no name)").
 */
export function initialsOf(name: string): string {
    const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length || name === NO_NAME) return '?';
    const letters = parts.length > 1 ? [parts[0][0], parts[parts.length - 1][0]] : [...parts[0]].slice(0, 2);
    return letters.join('').toUpperCase();
}

/**
 * D214, SHOW-640: the day This week and Coverage open on: today, or, when today is closed, the next day
 * the center opens, found as Coverage's "Next open day" finds it (SHOW-108, R34). Today while its records
 * aren't held or can't be planned, and when no day opens in the year ahead.
 */
export function startDay(data: Records | null | undefined, today: DateText): DateText {
    const plan = data && today ? heldDay(data, today).plan : null;
    if (!plan || dayStatus(plan) !== 'closed') return today;
    return nextOpenDay(data as Records, today) ?? today;
}

/**
 * D214, SHOW-640, SHOW-741: a week screen's Today button, named for where it goes: "Back to today's week", or,
 * when today is closed, the next open day it opens on ("Back to Mon, Dec 21"), as Coverage's names its day.
 */
export function backToWeek(data: Records | undefined, today: DateText) {
    const start = startDay(data, today);
    return start === today ? "Back to today's week" : `Back to ${shortDate(start, today)}`;
}

/**
 * The start page's chosen day (D207, D214, SHOW-630): pictures and numbers worked out from that day's
 * round-up and the plans the rules give (heldDay), never coverage worked out here.
 *   short   the rooms short that day, each by its name, in the board's order, the special programs short
 *           after them (SHOW-631, D236, D268): short at any time that day, as the day's own count; on today
 *           one whose gaps all ended before `now` is put away, and on a day gone every one is (D289)
 *   title   the row's title ("Rooms short today", "Rooms short on Tue, Dec 8"); calm: its one line with none short
 * `today` is the day shown; `from` is the real
 * today (the day shown when not given), for the words; `now` is the center's clock ("09:30") or null while
 * it isn't known or the day shown isn't today. A day before `from` is over: nothing on it is short any more (D289).
 */
export function startPlace({ data, today, from = today, now = null }: { data: Records, today: DateText, from?: DateText, now?: string | null }) {
    const words = data.words;
    const plan = heldDay(data, today).plan;
    const status = plan ? dayStatus(plan) : null;
    const open = Boolean(plan) && status !== 'closed';
    const roomsById = placesById(data);
    // `open` holds only with a plan, and an open day has its hours (R32).
    const hours = open ? ((plan as Plan).hours as Hours) : null;
    const day = hours ? { start: toMinutes(hours.open), end: toMinutes(hours.close) } : { start: 0, end: 0 };
    const nowAt = now ? toMinutes(now) : null;
    // D289: a day before today is over; so is any gap that ended before the center's clock.
    const past = today < from;
    const programsOnly = status === 'programsOnly';
    const on = today === from ? 'today' : `on ${shortDate(today, from)}`;

    // SHOW-631 (D236, D268): the rooms short at any time on the day, by name, in the board's order (R35), the special
    // programs short after them, so the row always agrees with the day's own count; D289: only a gap that can still be
    // fixed counts, so a room short only earlier today (every gap ended before now) is put away, not shown.
    type ShortPlace = { id: Id, name: string, className: string, label: string, start: TimeText, end: TimeText };
    const rooms: ShortPlace[] = [];
    const programs: ShortPlace[] = [];
    let places = 0;
    let anyPrograms = false;
    let putAway = 0;
    for (const planned of open ? inPlaceOrder((plan as Plan).rooms, roomsById) : []) {
        const program = planned.kind === 'program';
        places += 1;
        if (program) anyPrograms = true;
        const under = problemStretches(planned, day).filter((s) => s.short > 0);
        if (!under.length) continue;
        // Still to come: a gap that hasn't ended yet. Before now is known, every gap is; on a day gone, none.
        const ahead = past ? [] : under.filter((s) => nowAt === null || toMinutes(s.end) > nowAt);
        if (!ahead.length) {
            putAway += 1;
            continue;
        }
        const said = ahead;
        const name = placeName(data, planned.roomId);
        (program ? programs : rooms).push({
            id: planned.roomId,
            name,
            className: 'room kv-card kv-focus',
            label: `${name}, short on coverage: ${underLine(said, planned, words)}`,
            start: said[0].start,
            end: said[0].end
        });
    }
    const short = [...rooms, ...programs];
    // Titled for programs on a day only they run, or when only programs are short (SHOW-121).
    const title = `${Word(programsOnly || (programs.length > 0 && !rooms.length) ? 'programs' : 'rooms', words)} short ${on}`;
    const what = programsOnly ? word('program', words) : anyPrograms ? `${word('room', words)} and ${word('program', words)}` : word('room', words);
    // Said only when nothing was short at any time on the day (D268).
    const calm = `Every ${what} is fully staffed.`;

    // D289: with nothing left to fix but gaps that were (or a day gone), it says so in plain words, not the calm line.
    const over = open && places > 0 && short.length === 0 && (past || putAway > 0);
    const overText = `Nothing left to cover ${past ? `on ${shortDate(today, from)}` : 'today'}.`;

    return { open, short, title, calm, over, overText, noRooms: open && places === 0 };
}

/**
 * This week's four counts (D237, SHOW-634), each for the week shown or what is new, in this order: Coverage, the
 * rooms and special programs short on any open day of the week, each once however many days (D83), named as
 * programs when only programs are (SHOW-122, SHOW-129); Time off, the people out in it (SHOW-632); Messages, the messages to send and those that failed
 * (To send's own count, MSG-10); Requests, the time-off requests to approve (Time off's New count). Each
 * { number, words, go, label }: the big number, its words under it, the tile's name, and what a screen
 * reader is told, its count in words and where it goes.
 */
export function weekCounts({ data, week, view }: { data: Records, week: { roomsShort: number, programsShort: number, out: readonly unknown[] }, view: { drafts: number, failed: number, requestsWaiting: number } }) {
    const words = data.words;
    const short = week.roomsShort + week.programsShort;
    const place = week.programsShort && !week.roomsShort ? 'program' : 'room';
    const out = week.out.length;
    const failed = view.failed ? `, ${view.failed} failed` : '';
    const waiting = view.requestsWaiting;
    // D285: with both, what it counts is said ("4 rooms, 1 special program short this week"), each singular or plural right.
    const mixed = week.roomsShort > 0 && week.programsShort > 0;
    const coverageWords = mixed ? `${count(week.roomsShort, 'room', words)}, ${count(week.programsShort, 'program', words)}` : short === 1 ? word(place, words) : plural(place, words);
    return {
        coverage: { number: String(short), words: `${coverageWords} short this week`, go: 'Coverage', numberClass: `kv-figure${short > 0 ? ' kv-figure_problem' : ''}`, also: '', label: `${placesSaid(week.roomsShort, week.programsShort, words)} short this week, open Coverage's week` },
        timeOff: { number: String(out), words: `${word('absent', words)} this week`, go: Word('timeOff', words), numberClass: 'kv-figure', also: '', label: `${out} ${word('absent', words)} this week` },
        // D285: the messages waiting, and what failed said beside it ("2 to send · 1 failed", the failed part only when there are some).
        messages: { number: String(view.drafts), words: `${word(view.drafts === 1 ? 'message' : 'messages', words)} to send`, go: Word('messages', words), numberClass: 'kv-figure', also: view.failed ? `${view.failed} failed` : '', label: `${count(view.drafts, 'message', words)} to send${failed}` },
        requests: { number: String(waiting), words: `${word(waiting === 1 ? 'request' : 'requests', words)} to approve`, go: Word('requests', words), numberClass: 'kv-figure', also: '', label: `${count(waiting, 'request', words)} to approve` }
    };
}

/**
 * This week (D214, SHOW-641, SHOW-632): the week starting on Monday `week`, one day for each weekday the
 * center opens (Monday to Friday unless it says otherwise; the day asked for too when it isn't one of them,
 * a special program's day), each with its rooms short and who is out, as that day's round-up counts
 * them; and who is out on any open day of it, one person each with every day they are out.
 * The chosen day is `chosen` when it is in the week and not closed, else the first day of the week that
 * isn't closed, else null (a week the center is closed throughout).
 *   days    { date, name, short, out, closed, chosen, current (aria-current), today, className, label, facts }
 *   out     { teacherId, initials, name, days: { date, when, detail, allDay }[], label }, in name order
 *   away    { teacherId, name, days: { date, when, detail }[] }[]: who is planned that week while they aren't
 *           available (R61, SHOW-826), with those times; in name order
 *   label   the week's dates ("Dec 21 to 27, 2026"); from, to: its Monday and Sunday
 *   roomsShort, programsShort  the rooms and the special programs short on any open day of it, each once (D83, D237)
 * D289: only a shortage that can still be fixed is counted, on a day or in the week's count: none on a day before
 * today, and on today only a gap that ends after `now` (the center's clock, "09:30"; null while it isn't known).
 */
export function weekPlace({ data, today, week, chosen: asked = null, now = null }: { data: Records, today: DateText, week: DateText, chosen?: DateText | null, now?: string | null }) {
    const words = data.words;
    const nowAt = now ? toMinutes(now) : null;
    const monday = addDays(week, 1 - weekdayOf(week));
    const sunday = addDays(monday, 6);
    const opens = openWeekdays(data.center);
    const leadCheck = data.center?.leadRequired === true;
    const dates = (opens.length ? opens : [1, 2, 3, 4, 5]).map((d) => addDays(monday, d - 1));
    if (asked && asked >= monday && asked <= sunday && !dates.includes(asked)) dates.push(asked);
    dates.sort();
    // Closed only when its plan says so: a day still loading can be chosen, and says so.
    const closedOn: (date: DateText) => boolean = (date) => {
        const plan = heldDay(data, date).plan;
        return Boolean(plan) && dayStatus(plan as Plan) === 'closed';
    };
    const chosen = asked && dates.includes(asked) && !closedOn(asked) ? asked : (dates.find((d) => !closedOn(d)) ?? null);
    const people: Map<Id, { teacherId: Id, name: string, days: { date: DateText, when: string, detail: string, allDay: boolean }[] }> = new Map();
    const awayPeople: Map<Id, { teacherId: Id, id: string, name: string, weekOf: DateText, days: { date: DateText, detail: string }[] }> = new Map();
    /**
     * D237: each place short on any day of the week, once (D83), and whether it is a program
     */
    const shortPlaces: Map<Id, boolean> = new Map();
    const days = dates.map((date) => {
        const held = heldDay(data, date);
        const status = held.plan ? dayStatus(held.plan) : null;
        const closed = status === 'closed';
        const view = held.plan && !closed ? (roundUp({ data, today: date }) as Exclude<ReturnType<typeof roundUp>, ReturnType<typeof emptyView>>) : null;
        const rows = view?.groups.find((g) => g.key === 'out')?.rows ?? [];
        const when = shortDate(date, today);
        for (const r of rows) {
            // A row of someone out names them in its id ("out-t-ana").
            const teacherId = r.id.slice('out-'.length) as Id;
            const person = people.get(teacherId) ?? { teacherId, name: r.title, days: [] };
            person.days.push({ date, when, detail: r.detail, allDay: Boolean(r.standIn) });
            people.set(teacherId, person);
        }
        // SHOW-826: each day's times joined where they meet, so one afternoon in two rooms is one time.
        const times: Map<Id, Stretch[]> = new Map();
        for (const p of view ? plannedAway(held.plan, data) : []) {
            const list = times.get(p.teacherId) ?? [];
            const last = list[list.length - 1];
            if (last && last.end === p.start) last.end = p.end;
            else list.push({ start: p.start, end: p.end });
            times.set(p.teacherId, list);
        }
        for (const [teacherId, list] of times) {
            const name = (data.teachers ?? []).find((t) => t.id === teacherId)?.name?.trim() || NO_NAME;
            const person = awayPeople.get(teacherId) ?? { teacherId, id: `away-${teacherId}`, name, weekOf: date, days: [] };
            person.days.push({ date, detail: `${when}: ${list.map((t) => spoken(t.start, t.end)).join(' and ')}` });
            awayPeople.set(teacherId, person);
        }
        // Counted as Coverage's Week counts its days (SHOW-19): rooms under, then any with no lead.
        const whole = view && held.plan ? dayCounts(held.plan as Plan, leadCheck) : null;
        // D289: only the places still short count, so a day gone has none and today's leave out what ended.
        const stillShort = held.plan && whole ? held.plan.rooms.filter((r) => canStillFix(r, date, today, nowAt)) : [];
        const counts = whole && { ...whole, roomsUnder: stillShort.length, programsUnder: stillShort.filter((r) => r.kind === 'program').length };
        const short = counts ? counts.roomsUnder : null;
        const gone = date < today;
        // D289, SHOW-641: a day gone reads as over, quiet, with no shortfall in it; the others say "3 under" (bold blue,
        // the shared problem look), "Fully staffed" (quiet) and "0 absent", each a word group that wraps whole.
        const facts: { text: string, tone: 'problem' | 'quiet' | '' }[] = held.status === 'unworkable' ? [{ text: UNWORKABLE_SHORT, tone: '' }] : !held.plan ? [{ text: 'Loading…', tone: '' }] : closed ? [{ text: Word('closedDay', words), tone: '' }] : [
            ...(gone ? [{ text: 'Over', tone: 'quiet' as 'quiet' }] : roomFactsTone(counts as Counts, words, true)),
            { text: `${rows.length} ${word('absent', words)}`, tone: '' }
        ];
        const isChosen = date === chosen;
        return {
            date,
            name: when,
            short: short ?? 0,
            out: rows.length,
            closed,
            chosen: isChosen,
            current: String(isChosen),
            today: date === today,
            // D285: today's name in Coverage's today blue (the shared kv-today-name), never a pill; a day gone is quiet (D289).
            nameClass: `day-name${date === today ? ' kv-today-name' : ''}${gone && !closed ? ' kv-muted' : ''}`,
            // A closed day can't be chosen, so it is no button: the sunken well's closed mark (D63).
            className: closed ? 'day kv-mark-closed' : `day kv-target kv-focus${isChosen ? ' kv-selected' : ''}`,
            // D252 (SHOW-641): its numbers in a row in words ("10 under · 0 absent"), no mark, each in the shared look of its tone.
            facts: facts.map((f, i) => ({ key: `f${i}`, text: f.text, className: f.tone === 'problem' ? 'kv-problem-words' : f.tone === 'quiet' || (gone && !closed) ? 'kv-muted' : '' })),
            line: facts.map((f) => f.text).join(' · '),
            label: `${when}${date === today ? ', today' : ''}: ${facts.map((f) => f.text).join(', ')}`
        };
    });
    const out = [...people.values()]
        .sort((a, b) => compareNames(a.name, b.name))
        .map((p) => ({
            ...p,
            id: `out-${p.teacherId}`,
            initials: initialsOf(p.name),
            label: `${p.name}, ${word('absent', words)} ${p.days.map((d) => `${d.when}: ${d.detail}`).join('; ')}`
        }));
    // D237, SHOW-634: every day of the week with a plan counts, as Coverage's Week counts it, whichever day is
    // chosen: a special program's day outside the open weekdays too, and on a closed day its programs alone (R30).
    for (let i = 0; i < 7; i++) {
        const date = addDays(monday, i);
        const plan = heldDay(data, date).plan;
        if (!plan) continue;
        const closed = dayStatus(plan) === 'closed';
        for (const r of placesUnder(plan)) if ((!closed || r.kind === 'program') && canStillFix(r, date, today, nowAt)) shortPlaces.set(r.roomId, r.kind === 'program');
    }
    const programsShort = [...shortPlaces.values()].filter(Boolean).length;
    const away = [...awayPeople.values()].sort((a, b) => compareNames(a.name, b.name));
    return { days, out, away, chosen, hasOut: out.length > 0, hasAway: away.length > 0, label: weekLabel(monday, sunday), from: monday, to: sunday, roomsShort: shortPlaces.size - programsShort, programsShort };
}

/**
 * SHOW-141: one location's line in the list of all of them, from Today's own round-up: what is to cover
 * now, the teachers out, the new requests and the messages to send, each { key, text, some } in that
 * location's words, never a name or a reason.
 */
export function atAGlance({ data, today }: { data: Records, today: DateText }) {
    const { words } = data;
    // With its records and today, the round-up is today's, never the empty view.
    const r = roundUp({ data, today }) as Exclude<ReturnType<typeof roundUp>, ReturnType<typeof emptyView>>;
    const cover = r.status === 'closed' ? 'Closed today' : r.status === 'unworkable' ? unworkableShort(r) : `${r.shortSaid} to cover`;
    return [
        { key: 'cover', text: cover, some: r.roomsShort > 0 || r.status === 'unworkable' },
        { key: 'out', text: `${count(r.teachersOut, 'teacher', words)} ${word('absent', words)}`, some: r.teachersOut > 0 },
        { key: 'requests', text: `${r.requestsWaiting} new ${word(r.requestsWaiting === 1 ? 'request' : 'requests', words)}`, some: r.requestsWaiting > 0 },
        { key: 'send', text: [`${r.drafts} to send`, r.failed && `${r.failed} failed`].filter(Boolean).join(', '), some: r.drafts + r.failed > 0 }
    ];
}

/**
 * SHOW-90: Record absence from Today's search, for the sick call that starts most mornings: it opens
 * Time off's Record absence dated today, with the center's own "Sick" reason chosen when its list has
 * one (spelled any way). The reason is only handed on to the form: Today never shows it (D25).
 */
export function sickReason(data: Records): string {
    const sick = (data.center?.absenceReasons ?? []).find((r) => typeof r === 'string' && r.trim().toLowerCase() === 'sick');
    // Found only as text, by the test above.
    return sick ? (sick as string).trim() : '';
}

/**
 * SETUP-75 retired, SETUP-94 (D111): Today's plan is All rooms (every room's page, SETUP-9; the
 * special programs' after them, SHOW-123) or Daily summary (the day on one page, SETUP-76), All rooms
 * chosen first; each choice's note says what it holds, the same whether printed, emailed or texted.
 * On a closed day with only special programs running, All rooms names them instead.
 */
function planChoices(data: Records, open: boolean, roomCount: number, programCount: number = 0) {
    const words = data.words;
    const w: (k: string) => string = (k) => word(k, words);
    const page = !programCount ? w('room') : !roomCount ? w('program') : `${w('room')} or ${w('program')}`;
    const choices = [
        { value: 'all', label: `All ${w(!roomCount && programCount ? 'programs' : 'rooms')}`, note: `One page per ${page}.` },
        { value: 'summary', label: 'Daily summary', note: 'The day on one page.' }
    ];
    return {
        choices,
        defaultChoice: 'all',
        disabled: !open
    };
}

/** R18, R19: the messages waiting to be sent (drafts) and those that failed to send. */
function messageCounts(data: Records) {
    const all = data.messages ?? [];
    return { drafts: all.filter((m) => m.status === 'draft').length, failed: all.filter((m) => m.status === 'failed').length };
}

/** The month `n` months after the one `date` is in, as "2026-12". */
function monthAfter(date: DateText, n: number): string {
    const index = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + n;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/**
 * Calendar: a week, Monday to Sunday (today's, or `weeks` on from it), and a month (today's, or
 * `months` on from it) (D58). Every special day on a date is named, not only the last one listed.
 * `shown` is the first and last date drawn, so the screen can ask for any it doesn't hold.
 */
function calendarOf(data: Records, today: DateText, dayOf: (date: DateText) => HeldDay, weeks: number, months: number, leadCheck: boolean) {
    const words = data.words;
    // R23: a repeat is each of its days' special day.
    const specials = {
        get: (date: DateText): SpecialDay[] | undefined => {
            const on = specialDaysOn(data.center?.specialDays, date);
            return on.length ? on : undefined;
        }
    };
    const monday = addDays(today, 1 - weekdayOf(today) + 7 * weeks);
    const sunday = addDays(monday, 6);
    // A day's counts, with no lead left out while the lead check is off (D74, SHOW-91).
    // SHOW-131: the special programs among them, so a day's words count rooms and programs apart.
    const counted: Counter = (plan) => dayCounts(plan, leadCheck);
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => dayTile(date, dayOf(date), specials.get(date), today, words, counted));
    const month = monthAfter(today, months);
    const first = `${month}-01`;
    const days: MonthCell[] = [];
    for (let date = addDays(first, 1 - weekdayOf(first)); date.slice(0, 7) <= month || weekdayOf(date) !== 1; date = addDays(date, 1)) {
        days.push(date.slice(0, 7) === month ? monthCell(date, dayOf(date), specials.get(date), today, words, counted) : { key: date, date, number: '', className: 'cell cell_outside', label: '', facts: [], today: false });
    }
    const inMonth = days.filter((d) => d.number);
    const ends = [monday, sunday, inMonth[0].date, inMonth[inMonth.length - 1].date].sort();
    return {
        week,
        weekLabel: weekLabel(monday, sunday),
        shown: { from: ends[0], to: ends[3] },
        month: {
            label: monthYear(first),
            weekdays: DAY_NAMES.slice(1).map((d) => ({ key: d, name: d })),
            days
        }
    };
}

/**
 * A day's counts as Coverage's Week and Month count them, and This week's days too (SHOW-19, SHOW-641):
 * with no lead left out while the lead check is off (D74, SHOW-91), and the special programs among them
 * (SHOW-131), so a day's words count rooms and programs apart.
 */
function dayCounts(plan: Plan, leadCheck: boolean): Counts {
    const programs: (has: (r: Frozen<PlannedPlace>) => boolean) => number = (has) => plan.rooms.filter((r) => r.kind === 'program' && has(r)).length;
    return {
        ...daySummary(plan),
        ...(leadCheck ? {} : { roomsNoLead: 0 }),
        programsUnder: programs((r) => r.under.length > 0),
        programsUnknown: programs((r) => r.required.some((q) => q.need === null))
    };
}

/** The names of a date's special days, as the week and the month say them. */
function specialName(specials: readonly SpecialDay[]): string {
    return specials.map((d) => d.label?.trim() || 'Special day').join(', ');
}

/** one line of a day's facts */
export type Line = { key: string, text: string };

/** Lines of words, as a day's facts are listed; empty ones left out. */
const lines: (texts: string[]) => Line[] = (texts) => texts.filter(Boolean).map((text, i) => ({ key: `f${i}`, text }));

/**
 * One day of the week (D58), in words so no legend is needed (D55): how many are out, how many
 * rooms are under (or "Fully staffed"), any with no lead, and a closed or special day's name; never
 * striped (D251): a closed day keeps the sunken well. Coverage's Week builds its columns from it (SHOW-211).
 */
function dayTile(date: DateText, held: HeldDay, special: readonly SpecialDay[] | undefined, today: DateText, words: CenterWords, counted: Counter) {
    const { plan } = held;
    const w: (k: string) => string = (k) => word(k, words);
    const base: { key: DateText, date: DateText, name: string, number: string, special: string, today?: boolean } = { key: date, date, name: DAY_NAMES[weekdayOf(date)], number: String(Number(date.slice(8))), special: special ? specialName(special) : '' };
    let className = 'day kv-target kv-focus';
    base.today = date === today;
    // The label starts with the words shown on the tile, Today included (WCAG 2.5.3).
    let label = `${base.name} ${base.number}${base.today ? ' Today' : ''}, ${longDate(date)}`;
    let facts;
    if (held.status === 'unworkable') {
        // ACT-2: held, but the rules can't plan it.
        label += `: ${unworkableText(undefined, held, words)}`;
        facts = lines([unworkableShort(held)]);
    } else if (!plan) {
        label += ': not loaded yet';
        facts = lines(['Not loaded yet']);
    } else if (dayStatus(plan) !== 'open') {
        className += ' kv-mark-closed';
        label += `: ${w('closedDay')}`;
        facts = lines([Word('closedDay', words)]);
    } else {
        const counts = counted(plan);
        // The same short words as the month ("3 under", U18); the full words are in its label and title.
        facts = lines([counts.teachersAbsent ? `${counts.teachersAbsent} ${w('absent')}` : '', ...roomFacts(counts, words, true)]);
        label += `: ${countsLabel(counts, words)}`;
    }
    if (special) label += `. ${base.special}`;
    return { ...base, className, facts, label };
}

/**
 * D289: a place short on `date` with something still to fix: not on a day before `today`, on today only a gap that
 * ends after the center's clock (`nowAt`, in minutes; null while it isn't known, when every gap counts), on a day
 * ahead any gap. The one place that says what is over, for the days, the week's count and the rooms.
 */
function canStillFix(planned: Frozen<PlannedPlace>, date: DateText, today: DateText, nowAt: number | null): boolean {
    if (planned.under.length === 0 || date < today) return false;
    return date > today || nowAt === null || planned.under.some((s) => toMinutes(s.end) > nowAt);
}

/**
 * What a day's rooms need, in words, counted by room (D83): how many are under (or how many rooms'
 * need is unknown), any with no lead (said only when a room has none; the lead check is off by
 * default, D74), and "Fully staffed" only when none of these is so. `short` drops "rooms" from the
 * count under ("3 under"), as a calendar day shows it.
 */
function roomFacts(counts: Counts, words: CenterWords, short: boolean = false): string[] {
    return roomFactsTone(counts, words, short).map((f) => f.text);
}

/**
 * The same facts with the look each takes, carried as data (never read back from the words, which a center may
 * rename): the rooms under are the problem look, "Fully staffed" the quiet one, the rest plain (D285).
 */
function roomFactsTone(counts: Counts, words: CenterWords, short: boolean = false): { text: string, tone: 'problem' | 'quiet' | '' }[] {
    const w: (k: string) => string = (k) => word(k, words);
    // SHOW-131: rooms and special programs counted apart ("1 room and 1 special program under").
    const n: (count: number, programs?: number) => string = (count, programs = 0) => placesSaid(count - programs, programs, words);
    const facts: { text: string, tone: 'problem' | 'quiet' | '' }[] = [];
    if (counts.roomsUnder) facts.push({ text: `${short ? counts.roomsUnder : n(counts.roomsUnder, counts.programsUnder)} ${w('under')}`, tone: 'problem' });
    else if (counts.roomsUnknown) facts.push({ text: `Needs ? in ${n(counts.roomsUnknown, counts.programsUnknown)}`, tone: '' });
    if (counts.roomsNoLead) facts.push({ text: `${counts.roomsNoLead} with no ${w('lead')}`, tone: '' });
    return facts.length ? facts : [{ text: 'Fully staffed', tone: 'quiet' }];
}

/** A day's counts in words, as the week's tile says them: its rooms, then who is out when anyone is. */
function countsLabel(counts: Counts, words: CenterWords): string {
    const w: (k: string) => string = (k) => word(k, words);
    const absent = counts.teachersAbsent ? `, ${count(counts.teachersAbsent, 'teacher', words)} ${w('absent')}` : '';
    return `${roomFacts(counts, words).join(', ')}${absent}`;
}

export type MonthCell = { key: DateText, date: DateText, number: string, today: boolean, className: string, label: string, facts: Line[] };
/**
 * One day of the month (D58), in words: how many are out, how many rooms are short ("3 short", never a
 * stripe, D251), any with no lead, and a special day's name; a closed day on the sunken well. A day with nothing to see is blank.
 */
function monthCell(date: DateText, held: HeldDay, special: readonly SpecialDay[] | undefined, today: DateText, words: CenterWords, counted: Counter): MonthCell {
    const { plan } = held;
    const base = { key: date, date, number: String(Number(date.slice(8))), today: date === today };
    let className = 'cell kv-target kv-focus';
    const facts: string[] = [];
    // The date said once ("Tuesday, December 1: Fully staffed", U18); it holds the number shown, and Today.
    let label = `${longDate(date)}${base.today ? ', Today' : ''}`;
    if (held.status === 'unworkable') {
        // ACT-2: held, but the rules can't plan it; the cell says so briefly.
        label += `: ${unworkableText(undefined, held, words)}`;
        facts.push(unworkableShort(held));
    } else if (!plan) {
        label += ': not loaded yet';
    } else if (dayStatus(plan) !== 'open') {
        className += ' kv-mark-closed';
        label += `: ${word('closedDay', words)}`;
    } else {
        const counts = counted(plan);
        // D251: no stripe or outline; a short day says so in words ("3 short"), and a room with no lead too.
        if (counts.teachersAbsent) facts.push(`${counts.teachersAbsent} ${word('absent', words)}`);
        if (counts.roomsUnder) facts.push(`${counts.roomsUnder} short`);
        if (counts.roomsNoLead) facts.push(`${counts.roomsNoLead} with no ${word('lead', words)}`);
        label += `: ${countsLabel(counts, words)}`;
    }
    if (special) {
        facts.push(specialName(special));
        label += `. ${specialName(special)}`;
    }
    return { ...base, className, label, facts: lines(facts) };
}

/**
 * Rooms and special programs counted together in words: "2 rooms", "1 special program", "2 rooms and
 * 1 special program"; none is "0 rooms", or "0 special programs" when only programs run (`onlyPrograms`).
 */
function placesSaid(rooms: number, programs: number, words: CenterWords, onlyPrograms: boolean = false): string {
    const r = count(rooms, 'room', words);
    const p = count(programs, 'program', words);
    if (!programs) return onlyPrograms && !rooms ? p : r;
    return rooms ? `${r} and ${p}` : p;
}

/**
 * SHOW-130: the special programs' records that staff nothing and show on no grid, as setup needs
 * in plain words: a cover naming a program on a day it doesn't run (from today on, in the dates held)
 * or naming a room too, a program day naming a program that isn't there, and a program placed twice
 * on today. Each is fixed on the Calendar, where programs are placed.
 */
function programRecordNeeds(data: Records, today: DateText, plan: Plan | null, planOf: (date: DateText) => Plan | null, teacherName: (id: Id | null | undefined) => string, fixOnCalendar: Action): Item[] {
    const words = data.words;
    const w: (k: string) => string = (k) => word(k, words);
    // A cover or program day missing its program finds none, so is "a program no longer listed".
    const programsById: Map<Id | null | undefined, import('kvell/types').Program> = new Map((data.programs ?? []).map((p) => [p.id, p]));
    const programName: (id: Id | null | undefined) => string = (id) => programsById.get(id)?.name?.trim() || `${aWord('program', words)} no longer listed`;
    const coversById: Map<unknown, import('kvell/types').Cover> = new Map((data.covers ?? []).map((c) => [c.id, c]));
    const dates = [...new Set((data.covers ?? []).filter((c) => c.programId && typeof c.date === 'string' && c.date >= today).map((c) => c.date))].sort();
    const needs: Item[] = [];
    for (const date of dates) {
        for (const p of planOf(date)?.problems ?? []) {
            // Each kind names its cover (docs/rules.md, "Problem kinds").
            const coverId = p.kind === 'programNotRunning' ? (p as NamedProblem).coverId : p.kind === 'twoPlaces' ? (p as NamedProblem).recordId : null;
            const cover = coverId ? coversById.get(coverId) : null;
            if (!cover) continue;
            const when = `${shortDate(cover.date)}, ${typeof cover.start === 'string' && typeof cover.end === 'string' ? spoken(cover.start, cover.end) : 'no times'}`;
            const room = (data.rooms ?? []).find((r) => r.id === cover.roomId)?.name?.trim() || NO_NAME;
            needs.push({
                id: `program-cover-${cover.id}`,
                mark: 'kv-mark-unknown',
                title: teacherName(cover.teacherId),
                detail: p.kind === 'twoPlaces'
                    ? `${Word('covering', words)} both ${room} and ${programName(cover.programId)} on ${when}`
                    : `${Word('covering', words)} ${programName(cover.programId)} on ${when}, but it isn't running`,
                tag: 'Setup',
                actions: [fixOnCalendar]
            });
        }
    }
    for (const d of data.programDays ?? []) {
        if (programsById.has(d.programId)) continue;
        needs.push({
            id: `program-day-${d.id}`,
            mark: 'kv-mark-unknown',
            title: `${Word('program', words)} on ${shortDate(d.date)}`,
            detail: `This ${w('program')} no longer exists`,
            tag: 'Setup',
            actions: [fixOnCalendar]
        });
    }
    // A duplicate names its kind of record and the record; a program day's, its program too (docs/rules.md, "Problem kinds").
    for (const p of plan?.problems ?? []) {
        if (p.kind !== 'duplicate' || (p as NamedProblem).recordKind !== 'programDay') continue;
        needs.push({
            id: `program-twice-${(p as NamedProblem).recordId}`,
            mark: 'kv-mark-unknown',
            title: programName((p as NamedProblem).programId),
            detail: `Placed twice on ${shortDate(today)}`,
            tag: 'Setup',
            actions: [fixOnCalendar]
        });
    }
    return needs;
}

