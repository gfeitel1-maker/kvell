// @ts-check
/** @import { Records, Id, DateText, TimeText, Hours, Stretch, DayPlan, PlannedPlace, Problem, Teacher, SpecialDay, UsualDay, Frozen } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
/** @import { HeldDay } from 'c/coverageHeld' */
import { specialDaysOn, dayStatus, nextOpenDay, isUsableRatio, standInFor } from 'c/kvellRules';
import { heldDay } from 'c/coverageHeld';
import { word, Word, aWord, count, plural, Plural } from 'c/kvellWords';
import { NO_NAME, daySummary, spoken, problemStretches, closedDayText, needUnknownWords, programsRunText, underLine, unworkableText, unworkableShort } from 'c/kvellGrid';
import { placesById, placeName, isProgram, inPlaceOrder, coverPlaceId, compareNames } from 'c/coveragePlaces';
import { weekLabel, longDate, shortDate, monthYear, addDays, weekdayOf, toMinutes, toTime } from 'c/kvellDateTime';
import { youngestFirst, groupNames } from 'c/kvellRoomFacts';
import { datesText, isNew, oneTimeAbsenceText } from 'c/kvellAcceptPlan';

/**
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ key: string, label: string, primary?: boolean, screen?: string, roomId?: Id | null, start?: TimeText, end?: TimeText,
 *   ageGroupId?: Id, requestId?: Id, teacherId?: Id, messageId?: Id }} Action
 *   what choosing an item offers: opening a screen, or a step on Today
 * @typedef {{ id: string, mark?: string, title: string, detail: string, tag?: string, messageId?: Id,
 *   standIn?: { teacherId: Id, date: DateText }, actions: Action[] }} Item
 *   one row of Today's groups, or a setup need
 * @typedef {{ key: string, title: string, rows: Item[], said?: string, write?: string }} Group a group of Today's rows, before its count
 * @typedef {Problem & { coverId?: Id, teacherId?: Id, recordId?: Id, recordKind?: string, programId?: Id }} NamedProblem
 *   a problem with the records it names, by kind (docs/rules.md, "Problem kinds")
 * @typedef {Frozen<DayPlan>} Plan a day planned, as the held day gives it
 * @typedef {ReturnType<typeof import('c/kvellGrid').daySummary> & { programsUnder: number, programsUnknown: number }} Counts
 *   a day's counts, as the week and the month say them
 * @typedef {(plan: Plan) => Counts} Counter
 */

const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function emptyView() {
    return { glance: [], setup: [], allClear: false, roomsShort: 0, roomsCount: 0, teachersCount: 0, calendarCount: 0, requestsWaiting: 0, teachersOut: 0, drafts: 0, failed: 0, status: null, todayNote: '', nextOpenDay: null, nothingToPrint: '', groups: [], updates: [], hasUpdates: false, chosen: null, plan: { choices: [], defaultChoice: 'all', disabled: true }, week: [], weekLabel: '', month: { label: '', weekdays: [], days: [] }, shown: null };
}

/**
 * Today's round-up for the home (D64, D71, D72) and the counts beside the screens in the app's
 * list: what needs attention (coverage, who is absent, time-off requests, messages), updates, today's
 * plan, and the calendar (D58). The setup needs are worked out here too (`setup`), but Today doesn't
 * list them (D155): each is shown once, on the screen where it is fixed (Rooms, Teachers or the
 * Calendar), and counted beside that screen.
 * Plain JavaScript over the rules' plan; the rules keep each day's plan per data set, so asking
 * again is cheap. `chosen` is the id of the item being worked on. The week and the month are
 * worked out only with `calendar` (Coverage's Week and Month): they plan every day of the month, which
 * the home and the counts beside the screens don't show (S4). `weeks` and `months` move the
 * calendar's week and month on from today's (Previous / Next).
 * @param {{ data: Records | null | undefined, today: string | null | undefined, chosen?: string | null, calendar?: boolean, weeks?: number, months?: number }} asked
 */
export function roundUp({ data, today, chosen, calendar = false, weeks = 0, months = 0 }) {
    if (!data || !today) return emptyView();
    const words = data.words;
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    // ACT-2: a day is planned only when its records are held.
    /** @type {(date: DateText) => Plan | null} */
    const planOf = (date) => heldDay(data, date).plan;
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
    /** @type {Map<Id | null | undefined, Teacher>} */
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    /** @type {(id: Id | null | undefined) => string} */
    const roomName = (id) => placeName(data, id);
    /** @type {(id: Id | null | undefined) => string} */
    const teacherName = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    // `open` holds only with a plan, and a day open or running programs has its hours (R32).
    const day = open ? { start: toMinutes(/** @type {Hours} */ (/** @type {Plan} */ (plan).hours).open), end: toMinutes(/** @type {Hours} */ (/** @type {Plan} */ (plan).hours).close) } : { start: 0, end: 0 };
    // A stretch cut to the day's hours, or '' when none of it is in them (R39: one counted to the day's end can be).
    /** @type {(s: Stretch) => string} */
    const clip = (s) => {
        const [from, to] = [Math.max(toMinutes(s.start), day.start), Math.min(toMinutes(s.end), day.end)];
        return to > from ? spoken(toTime(from), toTime(to)) : '';
    };
    // R35: the rooms, then the special programs, in the order every screen shows them.
    // `open` holds only with a plan.
    const ordered = inPlaceOrder(open ? /** @type {Plan} */ (plan).rooms : [], roomsById).map((r) => ({ planned: r }));

    // Coverage today: one item per room under, its stretches on its line, so the rows match the count
    // (D83, U7: a room short twice in a day is one row and counts once); choosing it opens its first
    // stretch. No lead alone is one item for all rooms.
    /** @type {Item[]} */
    const coverage = [];
    /** @type {Set<Id | null>} */
    const coverageRooms = new Set();
    /** @type {Set<Id>} */
    const unknownPlaces = new Set(); // rooms and programs whose staffing can't be worked out (SHOW-146)
    /** @type {string[]} */
    const noLeadRooms = [];
    /** @type {Item[]} */
    const setup = [];
    // Fixing a setup need opens Rooms with the room or age group to fix chosen.
    /** @type {(chosen: { roomId?: Id, ageGroupId?: Id }) => Action} */
    const fixInRooms = (chosen) => ({ key: 'rooms', label: `Open in ${Word('rooms', words)}`, screen: 'rooms', ...chosen });
    const fixOnCalendar = { key: 'calendar', label: 'Open in Calendar', screen: 'calendar' };
    // Why a room's or program's need is unknown: the plan says (R6, R12, R28); this only words it.
    /** @type {(planned: Frozen<PlannedPlace>) => string} */
    const unknownWhy = (planned) => {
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
            unknownPlaces.add(planned.roomId);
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
    const absentCovers = new Set(open ? /** @type {Plan} */ (plan).problems.filter((p) => p.kind === 'coverDuringAbsence').map((p) => /** @type {Id} */ (/** @type {NamedProblem} */ (p).coverId)) : []);
    for (const coverId of absentCovers) {
        // The plan is of these records, so the cover it names is among them.
        const cover = /** @type {import('kvell/types').Cover} */ (coversById.get(coverId));
        const placeId = coverPlaceId(cover); // a special program's cover names the program (R29)
        coverageRooms.add(placeId);
        coverage.push({
            id: `absent-cover-${coverId}`,
            mark: 'kv-mark-cover',
            title: teacherName(cover.teacherId),
            detail: `${Word('covering', words)} ${roomName(placeId)}, ${clip(cover)}, but ${w('absent')}`,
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
        if (!leadsHome.has(planned.roomId) && planned.required.some((q) => /** @type {number} */ (q.need) > 0)) {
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
                detail: `Children per ${w('teacher')} must be 1 or more`,
                tag: 'Setup',
                actions: [fixInRooms({ ageGroupId: g.id })]
            });
        }
    }

    // SHOW-130: a cover or program day that staffs nothing and shows on no grid is a setup need, so it is seen.
    setup.push(...programRecordNeeds(data, today, plan, planOf, teacherName, fixOnCalendar));

    // Time-off requests still to process (D65): who and their days, never the message or a reason
    // (D25): a request's kind is now one of the center's reasons (D99), so it isn't shown here either.
    // Each opens on the Time off screen (D84), where requests are processed.
    const requests = (data.requests ?? [])
        .filter(isNew)
        .sort((a, b) => (a.startDate ? 1 : 0) - (b.startDate ? 1 : 0) || String(a.startDate ?? '').localeCompare(String(b.startDate ?? '')) || String(a.id).localeCompare(String(b.id)))
        .map((r) => ({
            id: `request-${r.id}`,
            mark: 'kv-mark-away',
            title: r.teacherId ? teacherName(r.teacherId) : r.from?.trim() ? `${r.from.trim()} (no ${w('teacher')} matched)` : `No ${w('teacher')} matched`,
            detail: datesText(r.startDate, r.endDate),
            actions: [{ key: 'request', label: 'Open in Time off', primary: true, screen: 'leave', requestId: r.id }]
        }));

    // Messages (U3, U8): the drafts waiting to be checked in To send (R18), as one row, and each
    // message that failed to send, never hidden (R19, MSG-14), each opening in To send.
    const messages = messageRows(data, teacherName);
    // SHOW-161 (D163): "Sam Example in their place", when someone stands in for them today; R40 (D175):
    // one for each shift, "Sam Example and Kit Float in their place".
    /** @type {(id: Id) => string} */
    const standInSaid = (id) => {
        const covers = [...standInFor(data, today, id).covers].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
        const names = [...new Set(covers.map((c) => c.teacherId))].map(teacherName);
        return names.length ? `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} in their place` : '';
    };

    // SHOW-145: who's out today, one item each, by name with the times they are out, never why (D25);
    // chosen, their week or the day in Coverage. SHOW-161 (D163): someone out the whole day can have one
    // person put in their place (`standIn`), said on their row once someone is.
    // `open` holds only with a plan.
    const out = (open ? /** @type {Plan} */ (plan).teachers : []).filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent'));
    // R39 (SHOW-176): an absence with only one of its two times is said on its row, to confirm or fix in
    // Time off. A row showing only that shift's times doesn't say them twice; with more than one stretch
    // out, the words name the one it counts.
    // Asked only of someone out today, so on an open day, with its plan; a oneTimeAbsence names its teacher.
    /** @type {(id: Id, stretches: number) => string} */
    const oneTime = (id, stretches) =>
        /** @type {Plan} */ (plan).problems
            .filter((p) => p.kind === 'oneTimeAbsence' && /** @type {NamedProblem} */ (p).teacherId === id)
            .map((p) => `${oneTimeAbsenceText(p, words, { times: stretches > 1 })} Confirm or fix its times in ${Word('timeOff', words)}.`)
            .join(' ');
    const outRows = out
        .map((t) => /** @type {Item} */ ({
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
        }))
        .sort((a, b) => compareNames(a.title, b.title));
    // Updates: who's covering today, as one line.
    // `open` holds only with a plan.
    const covering = (open ? /** @type {Plan} */ (plan).teachers : []).filter((t) => t.segments.some((s) => s.coverId));
    /** @type {{ key: string, title: string, detail: string }[]} */
    const updates = [];
    if (covering.length) {
        updates.push({
            key: 'covering',
            title: `${count(covering.length, 'teacher', words)} ${w('covering')} today`,
            detail: covering
                .map((t) => `${teacherName(t.teacherId)} in ${[...new Set(t.segments.filter((s) => s.coverId).map((s) => roomName(s.roomId)))].join(', ')}`)
                .sort(compareNames)
                .join('; ')
        });
    }

    const items = [...coverage, ...outRows, ...requests, ...messages.rows];
    // D102: nothing is chosen until the admin chooses it; an item no longer listed is no longer chosen.
    const chosenItem = items.find((i) => i.id === chosen) ?? null;
    /** @param {Item} i */
    const asRow = (i) => ({
        ...i,
        className: `kv-row kv-focus${chosenItem && i.id === chosenItem.id ? ' kv-selected' : ''}`,
        pressed: String(Boolean(chosenItem && i.id === chosenItem.id)),
        // In a narrow window the chosen item's actions sit right under it (kvellHome).
        isChosen: Boolean(chosenItem && i.id === chosenItem.id),
        actionsKey: `${i.id}-actions`,
        markClass: `mark ${i.mark}`
    });
    // On a closed day, or while today isn't loaded, today's coverage and who is absent give way to one
    // line: requests and messages aren't about today, so they stay. A group with nothing in it
    // (`hasRows` false) isn't drawn on Today at all (D155, SHOW-157).
    /** @type {(id: Id | null) => boolean} */
    const program = (id) => isProgram(data, id);
    // SHOW-122: what today's coverage counts, rooms and special programs each named ("2 rooms and 1 special program").
    // On a closed day with only programs running, none short is "0 special programs" (SHOW-129).
    const shortSaid = placesSaid([...coverageRooms].filter((id) => !program(id)).length, [...coverageRooms].filter(program).length, words, programsOnly);
    // Only the groups shown: Boolean leaves out the `false` of a closed day's.
    const groups = /** @type {Group[]} */ ([
        open && { key: 'coverage', title: 'Coverage today', rows: coverage },
        open && { key: 'out', title: `${Word('absent', words)} today`, rows: outRows, said: String(outRows.length) },
        { key: 'requests', title: 'Time off requests', rows: requests },
        // MSG-48: the group offers Write a message, which opens it in To send.
        { key: 'messages', title: Word('messages', words), rows: messages.rows, said: messages.count, write: `Write ${aWord('message', words)}` }
    ]
        .filter(Boolean))
        .map((g) => {
            // Coverage is counted in rooms (D83), so its count names them: "· 2 rooms" over 3 stretches;
            // messages by what they wait for: "· 2 to send, 1 failed".
            const count = g.key === 'coverage' ? shortSaid : g.said ?? String(g.rows.length);
            return { ...g, count: `· ${count}`, rows: g.rows.map(asRow), hasRows: g.rows.length > 0, name: g.said ? `${g.title}, ${count}` : `${g.title}, ${count} to look at` };
        });

    const chosenView = chosenItem && {
        ...chosenItem,
        actions: chosenItem.actions.map((a) => ({ ...a, className: `kv-button kv-focus${a.primary ? '' : ' kv-button_secondary'} full-width` }))
    };

    // Today's plan (D111): All rooms or Daily summary, to print, email or text, nothing else.
    const dayPlan = planChoices(data, open, ordered.filter((o) => o.planned.kind !== 'program').length, ordered.filter((o) => o.planned.kind === 'program').length);

    // SHOW-146: the day at a glance (D155: only the places fully staffed), leading to Coverage today when it is shown.
    // Rooms and special programs are counted as Coverage today counts them (SHOW-17, SHOW-122): one short
    // at any time is short, even when its need can't be worked out at others; one whose staffing can't be
    // worked out at all (a setup need) is neither fully staffed nor short, so is said apart.
    /** @typedef {{ planned: Frozen<PlannedPlace> }} Ordered */
    /** @type {(o: Ordered) => boolean} */
    const isProgramPlace = (o) => o.planned.kind === 'program';
    const notKnown = ordered.filter((o) => unknownPlaces.has(o.planned.roomId) && !coverageRooms.has(o.planned.roomId));
    const known = ordered.filter((o) => !notKnown.includes(o));
    const fine = known.filter((o) => !coverageRooms.has(o.planned.roomId)).length;
    /** @type {(list: Ordered[]) => boolean} */
    const mixed = (list) => list.some(isProgramPlace) && !list.every(isProgramPlace);
    // "3 rooms", "1 special program", or "3 rooms and special programs" when both are among them.
    /** @type {(list: Ordered[]) => string} */
    const placesNoun = (list) => (mixed(list) ? `${list.length} ${plural('room', words)} and ${plural('program', words)}` : count(list.length, list.length && list.every(isProgramPlace) ? 'program' : 'room', words));
    /** @type {{ text: string, sub?: string, label?: string }} */
    const places = (() => {
        if (!plan) return { text: 'Loading…' };
        if (!ordered.length) return { text: `No ${plural('room', words)} open today` };
        const unknownText = notKnown.length ? `${placesNoun(notKnown)} not known` : '';
        if (!known.length) return { text: unknownText };
        const full = `${fine} of ${placesNoun(known)} fully staffed`;
        // A line too long for the column keeps its link short, what it counts said quietly under it.
        if (mixed(known)) {
            const what = `${Plural('room', words)} and ${plural('program', words)}`;
            // Its name starts with the words shown, so it is said as it reads (WCAG 2.5.3).
            const text = `${fine} of ${known.length} fully staffed`;
            return { text, sub: [what, unknownText].filter(Boolean).join(', '), label: [text, `${plural('room', words)} and ${plural('program', words)}`, unknownText].filter(Boolean).join(', ') };
        }
        return unknownText ? { text: full, sub: unknownText, label: `${full}, ${unknownText}` } : { text: full };
    })();
    const shown = new Set(groups.filter((g) => g.hasRows).map((g) => g.key));
    const glance = [{ key: 'rooms', ...places, to: shown.has('coverage') ? 'coverage' : null }];

    return {
        glance,
        // D155, SHOW-158: the setup needs, each shown and counted once, on the screen where it is fixed
        // (its first action's screen: Rooms, Teachers or the Calendar); Today lists none of them.
        setup,
        // SHOW-157: nothing in the middle needs the admin (today held and workable), so Today says so once.
        // SHOW-157: said only on an open day with nothing listed and no setup need anywhere (shown on its own screen, SHOW-158);
        // a closed day's note is enough.
        allClear: Boolean(plan) && todayHeld.status !== 'unworkable' && status === 'open' && shown.size === 0 && setup.length === 0,
        // Coverage's count beside the screens (D105): the rooms in today's coverage, each counted once,
        // special programs among them (SHOW-122), said in words as `shortSaid`.
        roomsShort: coverageRooms.size,
        shortSaid,
        roomsCount: setup.filter((i) => i.actions[0].screen === 'rooms').length,
        teachersCount: setup.filter((i) => i.actions[0].screen === 'teachers').length,
        calendarCount: setup.filter((i) => i.actions[0].screen === 'calendar').length,
        requestsWaiting: requests.length,
        // Who is out today, and To send's count: the drafts waiting and the failed sends (R18, R19).
        teachersOut: out.length,
        drafts: messages.drafts,
        failed: messages.failed,
        status: todayHeld.status === 'unworkable' ? 'unworkable' : status,
        // ACT-2: unworkable only because the rules themselves stopped (heldDay), said as such.
        stopped: Boolean(todayHeld.stopped),
        // SHOW-121: a special program running on a closed day is said after the closed-day sentence.
        todayNote: todayHeld.status === 'unworkable' ? unworkableText('Today', todayHeld) : !plan ? 'Loading…' : status !== 'open' ? [closedDayText(data, today, today), programsOnly ? programsRunText(data, plan) : ''].filter(Boolean).join(' ') : '',
        // D104: on a closed day, the next day the center opens, to open in Coverage (R34).
        nextOpenDay: status && status !== 'open' ? nextOpenDay(data, today) : null,
        // D104: a closed day has no plan to print, email or text, so Today's plan says so instead of
        // offering choices; with a special program running there is its plan (SHOW-123).
        nothingToPrint: status === 'closed' ? 'No plan today.' : '',
        groups,
        updates,
        hasUpdates: updates.length > 0,
        chosen: chosenView,
        plan: dayPlan,
        ...(calendar ? calendarOf(data, today, (/** @type {DateText} */ date) => heldDay(data, date), weeks, months, leadCheck) : { week: [], weekLabel: '', month: emptyView().month, shown: null })
    };
}


/** SHOW-635: how many school days ahead Today draws a bar for. */
export const DAYS_AHEAD = 5;

/**
 * Two letters for a name's square mark (SHOW-632): the first letters of its first and last words, or the
 * first two of a one-word name; "?" for no name (or "(no name)").
 * @param {string} name
 * @returns {string}
 */
export function initialsOf(name) {
    const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length || name === NO_NAME) return '?';
    const letters = parts.length > 1 ? [parts[0][0], parts[parts.length - 1][0]] : [...parts[0]].slice(0, 2);
    return letters.join('').toUpperCase();
}

/**
 * Today as the short start place (D207, SHOW-630): pictures and numbers worked out from today's round-up
 * and the plans the rules give (heldDay), never coverage worked out here.
 *   counts  the three counts with where each goes (SHOW-634): rooms short (Coverage's own count, SHOW-112),
 *           new time-off requests (Time off's) and messages to send (To send's)
 *   out     who is out today, one square mark each, in name order (SHOW-632), with what their pop-up says
 *   groups  one square per room and special program running today, a row per age group as Coverage's
 *           board names its groups (SHOW-631): striped when short at any time from now to the day's end
 *   days    a bar per school day ahead, the next DAYS_AHEAD weekdays after today (SHOW-635)
 * `view` is roundUp's view for the same records and day; `now` is the center's clock ("09:30") or null
 * while it isn't known, when every room short at any time today is striped.
 * @param {{ data: Records, today: DateText, now?: string | null, view: ReturnType<typeof roundUp> }} asked
 */
export function startPlace({ data, today, now = null, view: asked }) {
    const words = data.words;
    // With its records and today, the round-up is today's, never the empty view (the cast).
    const view = /** @type {Exclude<ReturnType<typeof roundUp>, ReturnType<typeof emptyView>>} */ (asked);
    const plan = heldDay(data, today).plan;
    const status = plan ? dayStatus(plan) : null;
    const open = Boolean(plan) && status !== 'closed';
    const roomsById = placesById(data);
    const youngest = youngestFirst(data.ageGroups ?? [], data.rooms ?? []);
    // `open` holds only with a plan, and an open day has its hours (R32).
    const hours = open ? /** @type {Hours} */ (/** @type {Plan} */ (plan).hours) : null;
    const day = hours ? { start: toMinutes(hours.open), end: toMinutes(hours.close) } : { start: 0, end: 0 };
    const nowAt = now ? toMinutes(now) : null;

    // SHOW-631: the squares, in the board's order (R35), grouped by age as the board names its groups (D184):
    // all the rooms sharing their age groups on one row, named once, the special programs after them together.
    /** @type {{ key: string, name: string, squares: { id: Id, name: string, short: boolean, className: string, label: string, start: TimeText | null, end: TimeText | null }[] }[]} */
    const groups = [];
    for (const planned of open ? inPlaceOrder(/** @type {Plan} */ (plan).rooms, roomsById) : []) {
        const program = planned.kind === 'program';
        const record = roomsById.get(planned.roomId) ?? { id: planned.roomId };
        const name = placeName(data, planned.roomId);
        const group = program ? Word('programs', words) : groupNames(/** @type {{ ageGroupIds?: Id[] }} */ (record), youngest, words);
        const key = `${program ? 'program' : 'room'}|${group}`;
        const stretches = problemStretches(planned, day);
        const under = stretches.filter((s) => s.short > 0);
        // Short from now on: a gap that hasn't ended yet. Before now is known, any gap today.
        const ahead = under.filter((s) => nowAt === null || toMinutes(s.end) > nowAt);
        const unknown = stretches.some((s) => s.unknown);
        const said = ahead.length
            ? underLine(ahead, planned, words)
            : unknown
              ? needUnknownWords(planned, words).fix
              : under.length
                ? `Fully staffed from now on`
                : 'Fully staffed';
        const square = {
            id: planned.roomId,
            name,
            short: ahead.length > 0,
            className: `square kv-focus ${ahead.length ? 'kv-mark-under' : unknown ? 'kv-mark-unknown' : 'kv-mark-ok'}`,
            label: `${name}: ${said}`,
            start: ahead[0]?.start ?? null,
            end: ahead[0]?.end ?? null
        };
        // Every room of an age group on its one row, in the center's order, even when the center's order
        // runs through the groups more than once (two buildings, each from Infants up).
        const same = groups.find((g) => g.key === key);
        if (same) same.squares.push(square);
        else groups.push({ key, name: group, squares: [square] });
    }

    // SHOW-632: who is out today, as Absent today counted them (SHOW-145 retired): roundUp's out rows.
    const outGroup = view.groups.find((g) => g.key === 'out');
    const out = (outGroup?.rows ?? []).map((r) => ({
        id: r.id,
        // A row of someone out names them in its id ("out-t-ana").
        teacherId: /** @type {Id} */ (r.id.slice('out-'.length)),
        initials: initialsOf(r.title),
        name: r.title,
        detail: r.detail,
        label: `${r.title}, ${word('absent', words)} ${r.detail}`,
        standIn: r.standIn ?? null
    }));

    // SHOW-634: the three counts, each the same number as beside its screen in the list (SHOW-112).
    const short = view.roomsShort;
    const programsOnly = status === 'programsOnly';
    const shortWords = programsOnly ? `${plural('program', words)} short` : `${short === 1 ? word('room', words) : plural('room', words)} short`;
    const toSend = view.drafts + view.failed;
    const counts = [
        { key: 'short', number: String(short), words: shortWords, screen: 'day', go: 'Coverage', label: `${view.shortSaid} short today, open Coverage` },
        { key: 'leave', number: String(view.requestsWaiting), words: Word('timeOff', words).toLowerCase(), screen: 'leave', go: Word('timeOff', words), label: `${view.requestsWaiting} new ${word(view.requestsWaiting === 1 ? 'request' : 'requests', words)}, open ${Word('timeOff', words)}` },
        { key: 'tosend', number: String(toSend), words: 'to send', screen: 'tosend', go: 'To send', label: `${[`${view.drafts} to send`, view.failed && `${view.failed} failed`].filter(Boolean).join(', ')}, open To send` }
    ];

    // SHOW-635: a bar per school day ahead (Monday to Friday), how many rooms are short that day as
    // Coverage's week counts them (daySummary); a closed day says so, a day not held yet waits.
    /** @type {DateText[]} */
    const dates = [];
    for (let date = addDays(today, 1); dates.length < DAYS_AHEAD; date = addDays(date, 1)) if (weekdayOf(date) <= 5) dates.push(date);
    const ahead = dates.map((date) => {
        const held = heldDay(data, date);
        const dayPlan = held.plan;
        const closed = Boolean(dayPlan) && dayStatus(/** @type {Plan} */ (dayPlan)) === 'closed';
        const n = dayPlan && !closed ? daySummary(dayPlan).roomsUnder : null;
        return { date, closed, n, held: held.status };
    });
    const most = Math.max(3, ...ahead.map((a) => a.n ?? 0));
    const days = ahead.map((a) => {
        const name = DAY_NAMES[weekdayOf(a.date)];
        const when = shortDate(a.date, today);
        const state = a.held === 'unworkable' ? 'Check hours' : a.held !== 'planned' ? 'Loading…' : a.closed ? 'Closed' : `${count(/** @type {number} */ (a.n), 'room', words)} short`;
        return {
            date: a.date,
            name,
            number: a.n === null ? '' : String(a.n),
            closed: a.closed,
            barStyle: `height:${a.n ? Math.max(8, Math.round((a.n / most) * 100)) : 0}%`,
            barClass: `bar${a.n ? ' bar_short' : ''}`,
            label: `${when}: ${state}, open Coverage`,
            note: a.n === null ? (a.closed ? 'Closed' : a.held === 'unworkable' ? '?' : '…') : ''
        };
    });

    return { open, groups, out, counts, days, hasOut: out.length > 0, noRooms: open && groups.length === 0 };
}

/**
 * SHOW-141: one location's line in the list of all of them, from Today's own round-up: what is to cover
 * now, the teachers out, the new requests and the messages to send, each { key, text, some } in that
 * location's words, never a name or a reason.
 * @param {{ data: Records, today: DateText }} asked
 */
export function atAGlance({ data, today }) {
    const { words } = data;
    // With its records and today, the round-up is today's, never the empty view.
    const r = /** @type {Exclude<ReturnType<typeof roundUp>, ReturnType<typeof emptyView>>} */ (roundUp({ data, today }));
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
 * @param {Records} data
 * @returns {string}
 */
export function sickReason(data) {
    const sick = (data.center?.absenceReasons ?? []).find((r) => typeof r === 'string' && r.trim().toLowerCase() === 'sick');
    // Found only as text, by the test above.
    return sick ? /** @type {string} */ (sick).trim() : '';
}

/**
 * SETUP-75 retired, SETUP-94 (D111): Today's plan is All rooms (every room's page, SETUP-9; the
 * special programs' after them, SHOW-123) or Daily summary (the day on one page, SETUP-76), All rooms
 * chosen first; each choice's note says what it holds, the same whether printed, emailed or texted.
 * On a closed day with only special programs running, All rooms names them instead.
 * @param {Records} data
 * @param {boolean} open
 * @param {number} roomCount
 * @param {number} [programCount]
 */
function planChoices(data, open, roomCount, programCount = 0) {
    const words = data.words;
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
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

/** D113: up to this many drafts are each a row on Today, sent from there; more are one row for To send. */
export const MESSAGES_ON_TODAY = 5;

/**
 * The start of a message's text, on one line, cut at a word: "Hi Ana, your day on Monday changed…".
 * @param {unknown} body
 * @returns {string}
 */
function textStart(body) {
    const line = String(body ?? '').replace(/\s+/g, ' ').trim();
    return line.length > 60 ? `${line.slice(0, 61).replace(/\s+\S*$/, '')}…` : line;
}

/**
 * MSG-10, MSG-14, U3, U8, D113: Today's messages group. Up to MESSAGES_ON_TODAY drafts are each a row
 * (who, for which day, and the start of its text), chosen to review and send it from Today; more are
 * one row ("8 messages to send", who they are for) whose link "Open in To send" opens To
 * send. Each message that failed to send is a row of its own (who, for which day, and why), opening
 * To send's Sent and failed with it chosen. Nothing goes until the admin sends it (D30). With none,
 * the group is one line saying so.
 * @param {Records} data
 * @param {(id: Id | null | undefined) => string} teacherName
 */
function messageRows(data, teacherName) {
    const words = data.words;
    const all = data.messages ?? [];
    const drafts = all.filter((m) => m.status === 'draft');
    const failed = all.filter((m) => m.status === 'failed').sort((a, b) => String(b.sentAt ?? '').localeCompare(String(a.sentAt ?? '')) || String(a.id).localeCompare(String(b.id)));
    /** @type {Item[]} */
    const rows = [];
    if (drafts.length > MESSAGES_ON_TODAY) {
        const names = [...new Set(drafts.map((m) => teacherName(m.teacherId)))].sort(compareNames);
        rows.push({
            id: 'messages-send',
            title: `${count(drafts.length, 'message', words)} to send`,
            detail: `For ${names.join(', ')}`,
            actions: [{ key: 'tosend', label: 'Open in To send', screen: 'tosend' }]
        });
    } else {
        // As To send lists them: by date, then by name.
        const sorted = [...drafts].sort((a, b) => String(a.date).localeCompare(String(b.date)) || compareNames(teacherName(a.teacherId), teacherName(b.teacherId)));
        for (const m of sorted) {
            rows.push({
                id: `message-${m.id}`,
                title: teacherName(m.teacherId),
                // MSG-50: a message written about no day starts with its text.
                detail: `${m.date ? `For ${shortDate(m.date)}: ` : ''}${textStart(m.body) || 'no text yet'}`,
                messageId: m.id,
                actions: [{ key: 'review', label: 'Review and send', messageId: m.id }]
            });
        }
    }
    for (const m of failed) {
        rows.push({
            id: `message-failed-${m.id}`,
            title: `${teacherName(m.teacherId)}: failed to send`,
            detail: [m.date ? `For ${shortDate(m.date)}` : '', String(m.result ?? '').trim()].filter(Boolean).join('. '),
            actions: [{ key: 'failed', label: 'Open in To send', screen: 'tosend', messageId: m.id }]
        });
    }
    const parts = [];
    if (drafts.length) parts.push(`${drafts.length} to send`);
    if (failed.length) parts.push(`${failed.length} failed`);
    return { rows, drafts: drafts.length, failed: failed.length, count: parts.join(', ') };
}

/**
 * The month `n` months after the one `date` is in, as "2026-12".
 * @param {DateText} date
 * @param {number} n
 * @returns {string}
 */
function monthAfter(date, n) {
    const index = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + n;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/**
 * Calendar: a week, Monday to Sunday (today's, or `weeks` on from it), and a month (today's, or
 * `months` on from it) (D58). Every special day on a date is named, not only the last one listed.
 * `shown` is the first and last date drawn, so the screen can ask for any it doesn't hold.
 * @param {Records} data
 * @param {DateText} today
 * @param {(date: DateText) => HeldDay} dayOf
 * @param {number} weeks
 * @param {number} months
 * @param {boolean} leadCheck
 */
function calendarOf(data, today, dayOf, weeks, months, leadCheck) {
    const words = data.words;
    // R23: a repeat is each of its days' special day.
    const specials = {
        /** @type {(date: DateText) => SpecialDay[] | undefined} */
        get: (date) => {
            const on = specialDaysOn(data.center?.specialDays, date);
            return on.length ? on : undefined;
        }
    };
    const monday = addDays(today, 1 - weekdayOf(today) + 7 * weeks);
    const sunday = addDays(monday, 6);
    // A day's counts, with no lead left out while the lead check is off (D74, SHOW-91).
    // SHOW-131: the special programs among them, so a day's words count rooms and programs apart.
    /** @type {(plan: Plan, has: (r: Frozen<PlannedPlace>) => boolean) => number} */
    const programs = (plan, has) => plan.rooms.filter((r) => r.kind === 'program' && has(r)).length;
    /** @type {Counter} */
    const counted = (plan) => ({
        ...daySummary(plan),
        ...(leadCheck ? {} : { roomsNoLead: 0 }),
        programsUnder: programs(plan, (r) => r.under.length > 0),
        programsUnknown: programs(plan, (r) => r.required.some((q) => q.need === null))
    });
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => dayTile(date, dayOf(date), specials.get(date), today, words, counted));
    const month = monthAfter(today, months);
    const first = `${month}-01`;
    /** @type {MonthCell[]} */
    const days = [];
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
 * The names of a date's special days, as the week and the month say them.
 * @param {readonly SpecialDay[]} specials
 * @returns {string}
 */
function specialName(specials) {
    return specials.map((d) => d.label?.trim() || 'Special day').join(', ');
}

/** @typedef {{ key: string, text: string }} Line one line of a day's facts */

/**
 * Lines of words, as a day's facts are listed; empty ones left out.
 * @type {(texts: string[]) => Line[]}
 */
const lines = (texts) => texts.filter(Boolean).map((text, i) => ({ key: `f${i}`, text }));

/**
 * A day's look in the shared marks: striped when a room is under, dashed when one has no lead, else plain.
 * @param {Counts} counts
 * @param {string} heavy
 * @returns {string}
 */
function markOf(counts, heavy) {
    if (counts.roomsUnder) return counts.roomsUnder > 2 ? ` kv-mark-under ${heavy}` : ' kv-mark-under';
    return counts.roomsNoLead ? ' kv-mark-nolead' : '';
}

/**
 * One day of the week (D58), in words so no legend is needed (D55): how many are out, how many
 * rooms are under (or "Fully staffed"), any with no lead, and a closed or special day's name; the
 * day itself in the shared marks by its problems, as the month marks it.
 * @param {DateText} date
 * @param {HeldDay} held
 * @param {readonly SpecialDay[] | undefined} special
 * @param {DateText} today
 * @param {CenterWords} words
 * @param {Counter} counted
 */
function dayTile(date, held, special, today, words, counted) {
    const { plan } = held;
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    /** @type {{ key: DateText, date: DateText, name: string, number: string, special: string, today?: boolean }} */
    const base = { key: date, date, name: DAY_NAMES[weekdayOf(date)], number: String(Number(date.slice(8))), special: special ? specialName(special) : '' };
    let className = 'day kv-target kv-focus';
    base.today = date === today;
    // The label starts with the words shown on the tile, Today included (WCAG 2.5.3).
    let label = `${base.name} ${base.number}${base.today ? ' Today' : ''}, ${longDate(date)}`;
    let facts;
    if (held.status === 'unworkable') {
        // ACT-2: held, but the rules can't plan it.
        label += `: ${unworkableText(undefined, held)}`;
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
        className += markOf(counts, 'day_heavy');
        // The same short words as the month ("3 under", U18); the full words are in its label and title.
        facts = lines([counts.teachersAbsent ? `${counts.teachersAbsent} ${w('absent')}` : '', ...roomFacts(counts, words, true)]);
        label += `: ${countsLabel(counts, words)}`;
    }
    if (special) label += `. ${base.special}`;
    return { ...base, className, facts, label };
}

/**
 * What a day's rooms need, in words, counted by room (D83): how many are under (or how many rooms'
 * need is unknown), any with no lead (said only when a room has none; the lead check is off by
 * default, D74), and "Fully staffed" only when none of these is so. `short` drops "rooms" from the
 * count under ("3 under"), as a calendar day shows it.
 * @param {Counts} counts
 * @param {CenterWords} words
 * @param {boolean} [short]
 * @returns {string[]}
 */
function roomFacts(counts, words, short = false) {
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    // SHOW-131: rooms and special programs counted apart ("1 room and 1 special program under").
    /** @type {(count: number, programs?: number) => string} */
    const n = (count, programs = 0) => placesSaid(count - programs, programs, words);
    const facts = [];
    if (counts.roomsUnder) facts.push(`${short ? counts.roomsUnder : n(counts.roomsUnder, counts.programsUnder)} ${w('under')}`);
    else if (counts.roomsUnknown) facts.push(`Needs ? in ${n(counts.roomsUnknown, counts.programsUnknown)}`);
    if (counts.roomsNoLead) facts.push(`${counts.roomsNoLead} with no ${w('lead')}`);
    return facts.length ? facts : ['Fully staffed'];
}

/**
 * A day's counts in words, as the week's tile says them: its rooms, then who is out when anyone is.
 * @param {Counts} counts
 * @param {CenterWords} words
 * @returns {string}
 */
function countsLabel(counts, words) {
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    const absent = counts.teachersAbsent ? `, ${count(counts.teachersAbsent, 'teacher', words)} ${w('absent')}` : '';
    return `${roomFacts(counts, words).join(', ')}${absent}`;
}

/**
 * One day of the month (D58), in the shared marks by its problems and in words: how many are out,
 * how many rooms are under ("3 under") and a special day's name. A day with nothing to see is blank.
 * @typedef {{ key: DateText, date: DateText, number: string, today: boolean, className: string, label: string, facts: Line[] }} MonthCell
 * @param {DateText} date
 * @param {HeldDay} held
 * @param {readonly SpecialDay[] | undefined} special
 * @param {DateText} today
 * @param {CenterWords} words
 * @param {Counter} counted
 * @returns {MonthCell}
 */
function monthCell(date, held, special, today, words, counted) {
    const { plan } = held;
    const base = { key: date, date, number: String(Number(date.slice(8))), today: date === today };
    let className = 'cell kv-target kv-focus';
    /** @type {string[]} */
    const facts = [];
    // The date said once ("Tuesday, December 1: Fully staffed", U18); it holds the number shown, and Today.
    let label = `${longDate(date)}${base.today ? ', Today' : ''}`;
    if (held.status === 'unworkable') {
        // ACT-2: held, but the rules can't plan it; the cell says so briefly.
        label += `: ${unworkableText(undefined, held)}`;
        facts.push(unworkableShort(held));
    } else if (!plan) {
        label += ': not loaded yet';
    } else if (dayStatus(plan) !== 'open') {
        className += ' kv-mark-closed';
        label += `: ${word('closedDay', words)}`;
    } else {
        const counts = counted(plan);
        className += markOf(counts, 'cell_heavy');
        if (counts.teachersAbsent) facts.push(`${counts.teachersAbsent} ${word('absent', words)}`);
        if (counts.roomsUnder) facts.push(`${counts.roomsUnder} ${word('under', words)}`);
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
 * @param {number} rooms
 * @param {number} programs
 * @param {CenterWords} words
 * @param {boolean} [onlyPrograms]
 * @returns {string}
 */
function placesSaid(rooms, programs, words, onlyPrograms = false) {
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
 * @param {Records} data
 * @param {DateText} today
 * @param {Plan | null} plan
 * @param {(date: DateText) => Plan | null} planOf
 * @param {(id: Id | null | undefined) => string} teacherName
 * @param {Action} fixOnCalendar
 * @returns {Item[]}
 */
function programRecordNeeds(data, today, plan, planOf, teacherName, fixOnCalendar) {
    const words = data.words;
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    // A cover or program day missing its program finds none, so is "a program no longer listed".
    /** @type {Map<Id | null | undefined, import('kvell/types').Program>} */
    const programsById = new Map((data.programs ?? []).map((p) => [p.id, p]));
    /** @type {(id: Id | null | undefined) => string} */
    const programName = (id) => programsById.get(id)?.name?.trim() || `${aWord('program', words)} no longer listed`;
    /** @type {Map<unknown, import('kvell/types').Cover>} */
    const coversById = new Map((data.covers ?? []).map((c) => [c.id, c]));
    const dates = [...new Set((data.covers ?? []).filter((c) => c.programId && typeof c.date === 'string' && c.date >= today).map((c) => c.date))].sort();
    /** @type {Item[]} */
    const needs = [];
    for (const date of dates) {
        for (const p of planOf(date)?.problems ?? []) {
            // Each kind names its cover (docs/rules.md, "Problem kinds").
            const coverId = p.kind === 'programNotRunning' ? /** @type {NamedProblem} */ (p).coverId : p.kind === 'twoPlaces' ? /** @type {NamedProblem} */ (p).recordId : null;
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
        if (p.kind !== 'duplicate' || /** @type {NamedProblem} */ (p).recordKind !== 'programDay') continue;
        needs.push({
            id: `program-twice-${/** @type {NamedProblem} */ (p).recordId}`,
            mark: 'kv-mark-unknown',
            title: programName(/** @type {NamedProblem} */ (p).programId),
            detail: `Placed twice on ${shortDate(today)}`,
            tag: 'Setup',
            actions: [fixOnCalendar]
        });
    }
    return needs;
}

