import { planDay, addDays, weekdayOf, toMinutes, specialDaysOn } from 'c/coverageRules';
import { word, Word, aWord, closedDaySentence, closedWeekdayReason } from 'c/kvellWords';
import { NO_NAME, daySummary, spoken, problemStretches, problemWords, needsText, openWeekdays, placesById } from 'c/kvellGrid';
import { plural } from 'c/kvellRoomFacts';
import { weekLabel } from 'c/kvellDates';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DONE = ['setAside', 'accepted', 'replaced'];

export function emptyView() {
    return { needs: 0, roomsShort: 0, roomsCount: 0, teachersCount: 0, requestsWaiting: 0, todayNote: '', nextOpenDay: null, nothingToPrint: '', groups: [], updates: [], hasUpdates: false, chosen: null, plan: [], summaryText: '', week: [], weekLabel: '', month: { label: '', weekdays: [], days: [] }, shown: null };
}

function dateLabel(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * A request still to process: new, or with a status Kvell doesn't know (blank or odd values pass
 * through from the records, DATA-2). The home, the list of screens and the Time off screen's New
 * filter all count with this, so their numbers agree.
 */
export function isNew(request) {
    return !DONE.includes(request?.status);
}

function shortDate(date) {
    try {
        weekdayOf(date);
    } catch {
        return date;
    }
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** A request's days, as the Time off screen gives them. */
function requestDates(r) {
    if (!r.startDate) return r.endDate ? `First day not given, until ${shortDate(r.endDate)}` : 'No dates yet';
    return r.endDate && r.endDate !== r.startDate ? `${shortDate(r.startDate)} to ${shortDate(r.endDate)}` : shortDate(r.startDate);
}

function toClock(minutes) {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Today's round-up for the home (D64, D71, D72) and the counts beside the screens in the app's
 * list: what needs attention (coverage, time-off requests, setup), updates, today's plan, and the
 * calendar (D58). Each setup need is fixed on Rooms or Teachers, so its action goes there.
 * Plain JavaScript over the rules' plan; the rules keep each day's plan per data set, so asking
 * again is cheap. `chosen` is the id of the item being worked on. The week and the month are
 * worked out only with `calendar` (Coverage's Week and Month): they plan every day of the month, which
 * the home and the counts beside the screens don't show (S4). `weeks` and `months` move the
 * calendar's week and month on from today's (Previous / Next).
 */
export function roundUp({ data, today, chosen, calendar = false, weeks = 0, months = 0 }) {
    if (!data || !today) return emptyView();
    const words = data.words;
    const w = (k) => word(k, words);
    const held = (date) => !data.range || (date >= data.range.from && date <= data.range.to);
    const planOf = (date) => (held(date) ? planDay(data, date) : null);
    const plan = planOf(today);
    // R30: a closed day with a special program running is staffed for the programs alone (SHOW-121).
    const programsOnly = Boolean(plan?.programsOnly);
    const open = Boolean(plan && (!plan.closed || programsOnly));
    // D74: no lead is never shown, in marks or words, while the center's lead check is off (SHOW-91).
    const leadCheck = data.center?.leadRequired === true;
    const roomsById = placesById(data); // rooms, and special programs after them (R27)
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const roomName = (id) => roomsById.get(id)?.name?.trim() || NO_NAME;
    const teacherName = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    const day = open ? { start: toMinutes(plan.hours.open), end: toMinutes(plan.hours.close) } : { start: 0, end: 0 };
    const clip = (s) => spoken(toClock(Math.max(toMinutes(s.start), day.start)), toClock(Math.min(toMinutes(s.end), day.end)));
    const ordered = (open ? plan.rooms : [])
        .map((r) => ({ planned: r, room: roomsById.get(r.roomId) }))
        .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(roomName(a.planned.roomId), roomName(b.planned.roomId)));

    // Coverage today: one item per room under, its stretches on its line, so the rows match the count
    // (D83, U7: a room short twice in a day is one row and counts once); choosing it opens its first
    // stretch. No lead alone is one item for all rooms.
    const coverage = [];
    const coverageRooms = new Set();
    const noLeadRooms = [];
    const setup = [];
    // Fixing a setup need opens Rooms with the room or age group to fix chosen.
    const fixInRooms = (chosen) => ({ key: 'rooms', label: `Fix it in ${Word('rooms', words)}`, screen: 'rooms', ...chosen });
    const fixOnCalendar = { key: 'calendar', label: 'Fix it on the Calendar', screen: 'calendar' };
    const groupsById = new Map((data.ageGroups ?? []).map((g) => [g.id, g]));
    // Why a room's need is unknown: its child count, an age group's ratio, or no age group at all.
    const unknownWhy = (planned) => {
        if (planned.kind === 'program') return programUnknownWhy(planned, groupsById, words);
        if (planned.children === null) return 'the child count needs fixing';
        const hasGroup = (roomsById.get(planned.roomId)?.ageGroupIds ?? []).some((id) => groupsById.has(id));
        return hasGroup ? `the ${w('ratio')} needs fixing` : `it has no ${w('ageGroup')}; choose its ${w('ageGroup')}`;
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
                detail: `Its need can't be worked out: ${unknownWhy(planned)}`,
                tag: 'Setup',
                // A special program is set up on the Calendar (D106), a room on Rooms.
                actions: [planned.kind === 'program' ? fixOnCalendar : fixInRooms({ roomId: planned.roomId }), { key: 'grid', label: 'Open in Coverage', roomId: planned.roomId }]
            });
        }
    }
    // A cover during its teacher's absence fills nothing (R3): said, so a room still short isn't a puzzle.
    const coversById = new Map((data.covers ?? []).map((c) => [c.id, c]));
    const absentCovers = new Set(open ? plan.problems.filter((p) => p.kind === 'coverDuringAbsence').map((p) => p.coverId) : []);
    for (const coverId of absentCovers) {
        const cover = coversById.get(coverId);
        const placeId = cover.programId ?? cover.roomId; // a special program's cover names the program (R29)
        coverageRooms.add(placeId);
        coverage.push({
            id: `absent-cover-${coverId}`,
            mark: 'kv-mark-cover',
            title: teacherName(cover.teacherId),
            detail: `${Word('covering', words)} ${roomName(placeId)}, ${clip(cover)}, while ${w('absent')}: it fills nothing`,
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
            detail: `${noLeadRooms.length} ${w(noLeadRooms.length === 1 ? 'room' : 'rooms')}: ${noLeadRooms.length > 3 ? `${shown} and ${noLeadRooms.length - 3} more` : shown}`,
            tag: '',
            actions: [{ key: 'grid', label: 'Open in Coverage' }]
        });
    }

    // Setup needs from the records themselves: a room with no lead on its usual schedule today (only
    // when the center asks for a lead, R13a, D74), and an age group whose ratio can't be used.
    const leadsHome = new Set(plan ? plan.teachers.filter((t) => teachersById.get(t.teacherId)?.role === 'lead').map((t) => t.homeRoomId) : []);
    // A special program has no usual schedule: only covers staff it (R29).
    for (const { planned } of leadCheck ? ordered.filter((o) => o.planned.kind !== 'program') : []) {
        if (!leadsHome.has(planned.roomId) && planned.required.some((q) => q.need > 0)) {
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
        if (!(typeof g.childrenPerTeacher === 'number' && g.childrenPerTeacher >= 1)) {
            setup.push({
                id: `ratio-${g.id}`,
                mark: 'kv-mark-unknown',
                title: g.name?.trim() || NO_NAME,
                detail: `Its ${w('ratio')} isn't usable: children per ${w('teacher')} must be 1 or more`,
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
            detail: requestDates(r),
            actions: [{ key: 'request', label: 'Open in Time off', primary: true, screen: 'leave', requestId: r.id }]
        }));

    // Messages (U3, U8): the drafts waiting to be checked in To send (R18), as one row, and each
    // message that failed to send, never hidden (R19, MSG-14), each opening in To send.
    const messages = messageRows(data, teacherName);

    // Updates: who's out and who's covering today, as one line each.
    const out = (open ? plan.teachers : []).filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent'));
    const covering = (open ? plan.teachers : []).filter((t) => t.segments.some((s) => s.coverId));
    const updates = [];
    if (out.length) {
        updates.push({
            key: 'out',
            title: `${out.length} ${w(out.length === 1 ? 'teacher' : 'teachers')} ${w('absent')} today`,
            detail: out.map((t) => teacherName(t.teacherId)).sort(byName).join(', ')
        });
    }
    if (covering.length) {
        updates.push({
            key: 'covering',
            title: `${covering.length} ${w(covering.length === 1 ? 'teacher' : 'teachers')} ${w('covering')} today`,
            detail: covering
                .map((t) => `${teacherName(t.teacherId)} in ${[...new Set(t.segments.filter((s) => s.coverId).map((s) => roomName(s.roomId)))].join(', ')}`)
                .sort(byName)
                .join('; ')
        });
    }

    const items = [...coverage, ...requests, ...messages.rows, ...setup];
    // D102: nothing is chosen until the admin chooses it; an item no longer listed is no longer chosen.
    const chosenItem = items.find((i) => i.id === chosen) ?? null;
    const asRow = (i) => ({
        ...i,
        className: `kv-row kv-focus${chosenItem && i.id === chosenItem.id ? ' kv-selected' : ''}`,
        pressed: String(Boolean(chosenItem && i.id === chosenItem.id)),
        // In a narrow window the chosen item's actions sit right under it (kvellHome).
        isChosen: Boolean(chosenItem && i.id === chosenItem.id),
        actionsKey: `${i.id}-actions`,
        markClass: `mark ${i.mark}`
    });
    // On a closed day, or while today isn't loaded, only today's coverage gives way to one line:
    // requests and setup needs aren't about today, so they stay, and every item counted is listed.
    const isProgram = (id) => roomsById.get(id)?.kind === 'program';
    // SHOW-122: what today's coverage counts, rooms and special programs each named ("2 rooms and 1 special program").
    // On a closed day with only programs running, none short is "0 special programs" (SHOW-129).
    const shortSaid = placesSaid([...coverageRooms].filter((id) => !isProgram(id)).length, [...coverageRooms].filter(isProgram).length, words, programsOnly);
    const groups = [
        open && { key: 'coverage', title: 'Coverage today', rows: coverage, empty: programsOnly ? `✓ Every ${w('program')} is fully staffed today.` : `✓ Every ${w('room')} is fully staffed today.` },
        { key: 'requests', title: 'Time off requests', rows: requests, empty: 'No new requests.' },
        { key: 'messages', title: Word('messages', words), rows: messages.rows, empty: messages.empty, said: messages.count },
        { key: 'setup', title: 'Setup needs', rows: setup, empty: 'Nothing missing.' }
    ]
        .filter(Boolean)
        .map((g) => {
            // Coverage is counted in rooms (D83), so its count names them: "· 2 rooms" over 3 stretches;
            // messages by what they wait for: "· 2 to check, 1 failed".
            const count = g.key === 'coverage' ? shortSaid : g.said ?? String(g.rows.length);
            return { ...g, count: `· ${count}`, rows: g.rows.map(asRow), hasRows: g.rows.length > 0, name: g.said ? `${g.title}, ${count}` : `${g.title}, ${count} to look at` };
        });

    const chosenView = chosenItem && {
        ...chosenItem,
        actions: chosenItem.actions.map((a) => ({ ...a, className: `kv-button kv-focus${a.primary ? '' : ' kv-button_secondary'} full-width` }))
    };

    // Today's plan (U8): the daily plan to print and the day summary (D43) to copy, nothing else.
    const summaryText = !open
        ? ''
        : [
              dateLabel(today),
              ...coverage.filter((i) => i.mark === 'kv-mark-under').map((i) => `${i.title}: ${i.detail}`),
              ...covering.map((t) => `${teacherName(t.teacherId)} ${w('covering')} ${t.segments.filter((s) => s.coverId).map((s) => `${roomName(s.roomId)}, ${clip(s)}`).join('; ')}`)
          ].join('\n');
    const dayPlan = [
        printAction(data, today, open, ordered.filter((o) => o.planned.kind !== 'program').length, ordered.filter((o) => o.planned.kind === 'program').length),
        { key: 'copy', label: 'Copy a day summary', note: `Copies ${plural(w('cover'))} and ${w(programsOnly ? 'programs' : 'rooms')} ${w('under')}, for a message.`, disabled: !open, title: null }
    ];

    return {
        // Today's count beside the screens (U7): the rooms in today's coverage (D83) and each setup need;
        // requests are counted once, beside Time off, where they are dealt with.
        needs: coverageRooms.size + setup.length,
        // Coverage's count beside the screens (D105): the rooms in today's coverage, each counted once,
        // special programs among them (SHOW-122), said in words as `shortSaid`.
        roomsShort: coverageRooms.size,
        shortSaid,
        roomsCount: setup.filter((i) => i.actions[0].screen === 'rooms').length,
        teachersCount: setup.filter((i) => i.actions[0].screen === 'teachers').length,
        requestsWaiting: requests.length,
        // SHOW-121: a special program running on a closed day is said after the closed-day sentence.
        todayNote: !plan ? 'Loading…' : plan.closed ? [closedDaySentence('Today', words, closedWhy(data, today)), programsOnly ? programsRunText(data, plan) : ''].filter(Boolean).join(' ') : '',
        // D104: on a closed day, the next day the center opens, to open in Coverage.
        nextOpenDay: plan?.closed ? nextOpenDay(data, today) : null,
        // D104: a closed day has no plan to print or summary to copy, so Today's plan says so instead of
        // offering choices; with a special program running there is its plan (SHOW-123).
        nothingToPrint: plan?.closed && !programsOnly ? 'There is nothing to print or copy today.' : '',
        groups,
        updates,
        hasUpdates: updates.length > 0,
        chosen: chosenView,
        plan: dayPlan,
        absenceReason: sickReason(data),
        summaryText,
        ...(calendar ? calendarOf(data, today, planOf, weeks, months, leadCheck) : { week: [], weekLabel: '', month: emptyView().month, shown: null })
    };
}

const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * D104: why a day is closed, in a sentence's second half: the weekday the center doesn't open
 * ("The center doesn't open on Sundays."), else the names of the special days closing the whole center
 * ("Labor Day"); blank when neither says (every room closed one by one).
 */
export function closedWhy(data, date) {
    const weekday = weekdayOf(date);
    if (!openWeekdays(data.center).includes(weekday)) return closedWeekdayReason(WEEKDAY_NAMES[weekday - 1]);
    const names = specialDaysOn(data.center?.specialDays, date)
        .filter((d) => d.closed && !(d.roomIds ?? []).length)
        .map((d) => d.label?.trim())
        .filter(Boolean);
    return [...new Set(names)].join(', ');
}

/**
 * D104: the first day after `date` the center opens, within the records held (or the next 60 days when
 * no range is given); null when none is found.
 */
export function nextOpenDay(data, date) {
    for (let d = addDays(date, 1), n = 0; n < 60; d = addDays(d, 1), n++) {
        if (data.range && d > data.range.to) return null;
        if (!planDay(data, d).closed) return d;
    }
    return null;
}

/**
 * SHOW-90: Record absence on Today, for the sick call that starts most mornings: it opens Time off's
 * Record absence dated today, with the center's own "Sick" reason chosen when its list has one
 * (spelled any way). The reason is only handed on to the form: the home never shows it (D25).
 */
function sickReason(data) {
    const sick = (data.center?.absenceReasons ?? []).find((r) => typeof r === 'string' && r.trim().toLowerCase() === 'sick');
    return sick ? sick.trim() : '';
}

/**
 * SETUP-75, SETUP-76: the daily plan's choices on paper. With any room changed today: only those rooms
 * (the default), every room, or the whole day on one page; with none, every room or the one page.
 * Each room still prints on its own page (SETUP-9).
 */
function printAction(data, today, open, roomCount, programCount = 0) {
    const words = data.words;
    const w = (k) => word(k, words);
    const changed = open ? changedRooms(data, today).length : 0;
    // SHOW-123: special programs print as their own pages, after the rooms; on a closed day only they print.
    const every = !programCount ? `Every ${w('room')} (${roomCount})` : !roomCount ? `Every ${w('program')} (${programCount})` : `Every ${w('room')} and ${w('program')} (${roomCount + programCount})`;
    const page = !programCount ? w('room') : !roomCount ? w('program') : `${w('room')} or ${w('program')}`;
    const choices = [
        // With only programs to print (a closed day), every program is the same as the changed ones.
        changed && roomCount && { value: 'changed', label: `Only ${w('rooms')} with changes or ${plural(w('cover'))} (${changed})` },
        { value: 'all', label: every },
        { value: 'summary', label: 'A one-page day summary' }
    ].filter(Boolean);
    return {
        key: 'print',
        label: 'Print the daily plan',
        note: `Prints one page per ${page}, with no ${w('absence')} ${w('reason')}.`,
        summaryLabel: 'Print the day summary',
        summaryNote: `Prints the day on one page, with no ${w('absence')} ${w('reason')}.`,
        choices,
        defaultChoice: choices[0].value,
        disabled: !open,
        title: null
    };
}

const changedByData = new WeakMap();

/**
 * SETUP-75: the rooms whose day differs from the usual one, in display order: a cover placed in it, a
 * teacher missing from it (absent, or gone to cover elsewhere), a time marked fine (D92), or a stretch
 * under, so nothing the admin must see is left off the paper. A missing teacher's room is the room of
 * their usual block in force today over the time they are absent or covering, so the day is planned
 * only once (ACT-15). Plain JavaScript, kept per data set.
 */
export function changedRooms(data, today) {
    if (!data || !today) return [];
    if (!changedByData.has(data)) changedByData.set(data, new Map());
    const kept = changedByData.get(data);
    if (!kept.has(today)) kept.set(today, findChanged(data, today));
    return kept.get(today);
}

function findChanged(data, today) {
    if (data.range && (today < data.range.from || today > data.range.to)) return [];
    const plan = planDay(data, today);
    if (plan.closed && !plan.programsOnly) return [];
    const day = { start: toMinutes(plan.hours.open), end: toMinutes(plan.hours.close) };
    const covered = new Set(plan.teachers.flatMap((t) => t.segments.filter((s) => s.coverId).map((s) => s.roomId)));
    const left = new Set(awayFrom(data, today, plan, true).keys());
    const fine = new Set((data.overrides ?? []).filter((o) => o.date === today).map((o) => o.roomId));
    const roomsById = placesById(data); // rooms, and special programs after them (R27)
    const name = (id) => roomsById.get(id)?.name?.trim() || NO_NAME;
    return plan.rooms
        .filter((r) => covered.has(r.roomId) || left.has(r.roomId) || fine.has(r.roomId) || problemStretches(r, day).some((s) => s.short > 0))
        .sort((a, b) => (roomsById.get(a.roomId).displayOrder ?? 0) - (roomsById.get(b.roomId).displayOrder ?? 0) || byName(name(a.roomId), name(b.roomId)))
        .map((r) => r.roomId);
}

/**
 * Who is missing from which room today: room id → the ids of teachers whose usual room block in force
 * today puts them there while they are absent (or, with `covering`, also covering another room).
 */
function awayFrom(data, today, plan, covering) {
    const weekday = weekdayOf(today);
    const usual = new Map();
    for (const b of data.usualBlocks ?? []) {
        if (b.kind !== 'room' || Number(b.weekday) !== weekday || (b.effectiveFrom && b.effectiveFrom > today) || (b.effectiveUntil && b.effectiveUntil < today)) continue;
        usual.set(b.teacherId, [...(usual.get(b.teacherId) ?? []), b]);
    }
    const overlaps = (a, b) => toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
    const away = new Map();
    for (const t of plan.teachers) {
        for (const s of t.segments.filter((x) => x.place === 'absent' || (covering && x.coverId))) {
            for (const b of usual.get(t.teacherId) ?? []) {
                if (b.roomId !== s.roomId && overlaps(b, s)) away.set(b.roomId, new Set([...(away.get(b.roomId) ?? []), t.teacherId]));
            }
        }
    }
    return away;
}

/**
 * SETUP-76: the day on one page, for the front desk or a wall: who is out (names only, never a reason,
 * D25), each cover placed, each room under with its stretches (as the home says them), and every room
 * in display order with what it needs and its day in a few words. null while the day isn't loaded.
 */
export function daySheet(data, today) {
    if (!data || !today || (data.range && (today < data.range.from || today > data.range.to))) return null;
    const words = data.words;
    const w = (k) => word(k, words);
    const plan = planDay(data, today);
    if (plan.closed && !plan.programsOnly) return { closed: true, out: [], covers: [], under: [], rooms: [] };
    const roomsById = placesById(data); // rooms, and special programs after them (R27)
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const roomName = (id) => roomsById.get(id)?.name?.trim() || NO_NAME;
    const teacherName = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    const day = { start: toMinutes(plan.hours.open), end: toMinutes(plan.hours.close) };
    const clip = (s) => spoken(toClock(Math.max(toMinutes(s.start), day.start)), toClock(Math.min(toMinutes(s.end), day.end)));
    const out = plan.teachers.filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent')).map((t) => teacherName(t.teacherId)).sort(byName);
    const away = awayFrom(data, today, plan, false);
    const covers = plan.teachers
        .flatMap((t) => t.segments.filter((s) => s.coverId).map((s) => ({ who: teacherName(t.teacherId), roomId: s.roomId, start: s.start, text: `${teacherName(t.teacherId)} in ${roomName(s.roomId)}, ${clip(s)}` })))
        .sort((a, b) => byName(a.who, b.who) || a.start.localeCompare(b.start));
    const rooms = [...plan.rooms]
        .sort((a, b) => (roomsById.get(a.roomId).displayOrder ?? 0) - (roomsById.get(b.roomId).displayOrder ?? 0) || byName(roomName(a.roomId), roomName(b.roomId)))
        .map((planned) => {
            const name = roomName(planned.roomId);
            if (!planned.hours) return { id: planned.roomId, name, needs: 'Closed today', today: 'Closed today', under: '', problem: false };
            const stretches = problemStretches(planned, day);
            const short = stretches.filter((s) => s.short > 0);
            const unknown = stretches.some((s) => s.unknown);
            const by = [...new Set(covers.filter((c) => c.roomId === planned.roomId).map((c) => c.who))];
            const covering = by.length ? `; ${w('covering')}: ${by.join(', ')}` : '';
            const missing = [...(away.get(planned.roomId) ?? [])].map(teacherName).sort(byName);
            const outHere = missing.length ? `; ${w('absent')}: ${missing.join(', ')}` : '';
            const under = short.length ? underLine(short, planned, words) : '';
            const said = under || (unknown ? "Need can't be worked out" : 'Fully staffed');
            return { id: planned.roomId, name, needs: needsText(planned, words, roomsById.get(planned.roomId)), today: `${said}${outHere}${covering}`, under, problem: Boolean(under) || unknown };
        });
    return {
        closed: false,
        // SHOW-123: on a closed day with a special program running, the closed-day sentence and the programs.
        ...(plan.programsOnly ? { note: `${closedDaySentence(dateLabel(today), words, closedWhy(data, today))} ${programsRunText(data, plan)}` } : {}),
        out,
        covers: covers.map((c, i) => ({ key: `c${i}`, text: c.text })),
        under: rooms.filter((r) => r.under).map((r) => ({ key: r.id, text: `${r.name}: ${r.under}` })),
        rooms
    };
}

/**
 * MSG-10, U3, U8: Today's messages group. The drafts waiting are one row ("2 messages to check", who
 * they are for), opening To send; each message that failed to send is a row of its own (who, for
 * which day, and why), opening To send's Sent and failed with it chosen. Nothing goes from here (D30).
 * With none, the group is one line saying why.
 */
function messageRows(data, teacherName) {
    const words = data.words;
    const w = (k) => word(k, words);
    const all = data.messages ?? [];
    const drafts = all.filter((m) => m.status === 'draft');
    const failed = all.filter((m) => m.status === 'failed').sort((a, b) => String(b.sentAt ?? '').localeCompare(String(a.sentAt ?? '')) || String(a.id).localeCompare(String(b.id)));
    const rows = [];
    if (drafts.length) {
        const names = [...new Set(drafts.map((m) => teacherName(m.teacherId)))].sort(byName);
        rows.push({
            id: 'messages-check',
            title: `${drafts.length} ${w(drafts.length === 1 ? 'message' : 'messages')} to check`,
            detail: `For ${names.join(', ')}`,
            actions: [{ key: 'tosend', label: 'Check in To send', screen: 'tosend' }]
        });
    }
    for (const m of failed) {
        rows.push({
            id: `message-failed-${m.id}`,
            title: `${teacherName(m.teacherId)}: failed to send`,
            detail: `For ${shortDate(m.date)}. ${String(m.result ?? '').trim() || "It didn't send."}`,
            actions: [{ key: 'failed', label: 'Open in To send', screen: 'tosend', messageId: m.id }]
        });
    }
    const parts = [];
    if (drafts.length) parts.push(`${drafts.length} to check`);
    if (failed.length) parts.push(`${failed.length} failed`);
    return { rows, count: parts.join(', '), empty: `None to check. Kvell drafts one when a change moves ${aWord('teacher', words)}.` };
}

/**
 * A room's stretches under, on one line (U7): each count once, with its times after it, in time
 * order ("1 of 2 (1 under), 10:30 AM to 11:00 AM and 12:30 PM to 1:00 PM").
 */
function underLine(under, planned, words) {
    const parts = [];
    for (const s of under) {
        const what = problemWords(s, planned, words);
        const last = parts[parts.length - 1];
        if (last && last.what === what) last.times.push(spoken(s.start, s.end));
        else parts.push({ what, times: [spoken(s.start, s.end)] });
    }
    const list = (times) => (times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}` : times[0]);
    return parts.map((p) => `${p.what}, ${list(p.times)}`).join('; ');
}

/** The month `n` months after the one `date` is in, as "2026-12". */
function monthAfter(date, n) {
    const index = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + n;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/**
 * Calendar: a week, Monday to Sunday (today's, or `weeks` on from it), and a month (today's, or
 * `months` on from it) (D58). Every special day on a date is named, not only the last one listed.
 * `shown` is the first and last date drawn, so the screen can ask for any it doesn't hold.
 */
function calendarOf(data, today, planOf, weeks, months, leadCheck) {
    const words = data.words;
    // R23: a repeat is each of its days' special day.
    const specials = {
        get: (date) => {
            const on = specialDaysOn(data.center?.specialDays, date);
            return on.length ? on : undefined;
        }
    };
    const monday = addDays(today, 1 - weekdayOf(today) + 7 * weeks);
    const sunday = addDays(monday, 6);
    // A day's counts, with no lead left out while the lead check is off (D74, SHOW-91).
    // SHOW-131: the special programs among them, so a day's words count rooms and programs apart.
    const programs = (plan, has) => plan.rooms.filter((r) => r.kind === 'program' && has(r)).length;
    const counted = (plan) => ({
        ...daySummary(plan),
        ...(leadCheck ? {} : { roomsNoLead: 0 }),
        programsUnder: programs(plan, (r) => r.under.length > 0),
        programsUnknown: programs(plan, (r) => r.required.some((q) => q.need === null))
    });
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => dayTile(date, planOf(date), specials.get(date), today, words, counted));
    const month = monthAfter(today, months);
    const first = `${month}-01`;
    const days = [];
    for (let date = addDays(first, 1 - weekdayOf(first)); date.slice(0, 7) <= month || weekdayOf(date) !== 1; date = addDays(date, 1)) {
        days.push(date.slice(0, 7) === month ? monthCell(date, planOf(date), specials.get(date), today, words, counted) : { key: date, date, number: '', className: 'cell cell_outside', label: '', facts: [], today: false });
    }
    const inMonth = days.filter((d) => d.number);
    const ends = [monday, sunday, inMonth[0].date, inMonth[inMonth.length - 1].date].sort();
    return {
        week,
        weekLabel: weekLabel(monday, sunday),
        shown: { from: ends[0], to: ends[3] },
        month: {
            label: new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${first}T00:00:00Z`)),
            weekdays: DAY_NAMES.slice(1).map((d) => ({ key: d, name: d })),
            days
        }
    };
}

/** The names of a date's special days, as the week and the month say them. */
function specialName(specials) {
    return specials.map((d) => d.label?.trim() || 'Special day').join(', ');
}

/** Lines of words, as a day's facts are listed; empty ones left out. */
const lines = (texts) => texts.filter(Boolean).map((text, i) => ({ key: `f${i}`, text }));

/** A day's look in the shared marks: striped when a room is under, dashed when one has no lead, else plain. */
function markOf(counts, heavy) {
    if (counts.roomsUnder) return counts.roomsUnder > 2 ? ` kv-mark-under ${heavy}` : ' kv-mark-under';
    return counts.roomsNoLead ? ' kv-mark-nolead' : '';
}

/**
 * One day of the week (D58), in words so no legend is needed (D55): how many are out, how many
 * rooms are under (or "All covered"), any with no lead, and a closed or special day's name; the
 * day itself in the shared marks by its problems, as the month marks it.
 */
function dayTile(date, plan, special, today, words, counted) {
    const w = (k) => word(k, words);
    const base = { key: date, date, name: DAY_NAMES[weekdayOf(date)], number: String(Number(date.slice(8))), special: special ? specialName(special) : '' };
    let className = 'day kv-target kv-focus';
    base.today = date === today;
    // The label starts with the words shown on the tile, Today included (WCAG 2.5.3).
    let label = `${base.name} ${base.number}${base.today ? ' Today' : ''}, ${dateLabel(date)}`;
    let facts;
    if (!plan) {
        label += ': not loaded yet';
        facts = lines(['Not loaded yet']);
    } else if (plan.closed) {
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
 * default, D74), and "All covered" only when none of these is so. `short` drops "rooms" from the
 * count under ("3 under"), as a calendar day shows it.
 */
function roomFacts(counts, words, short = false) {
    const w = (k) => word(k, words);
    // SHOW-131: rooms and special programs counted apart ("1 room and 1 special program under").
    const n = (count, programs = 0) => placesSaid(count - programs, programs, words);
    const facts = [];
    if (counts.roomsUnder) facts.push(`${short ? counts.roomsUnder : n(counts.roomsUnder, counts.programsUnder)} ${w('under')}`);
    else if (counts.roomsUnknown) facts.push(`Needs ? in ${n(counts.roomsUnknown, counts.programsUnknown)}`);
    if (counts.roomsNoLead) facts.push(`${counts.roomsNoLead} with no ${w('lead')}`);
    return facts.length ? facts : ['All covered'];
}

/** A day's counts in words, as the week's tile says them: its rooms, then who is out when anyone is. */
function countsLabel(counts, words) {
    const w = (k) => word(k, words);
    const absent = counts.teachersAbsent ? `, ${counts.teachersAbsent} ${w(counts.teachersAbsent === 1 ? 'teacher' : 'teachers')} ${w('absent')}` : '';
    return `${roomFacts(counts, words).join(', ')}${absent}`;
}

/**
 * One day of the month (D58), in the shared marks by its problems and in words: how many are out,
 * how many rooms are under ("3 under") and a special day's name. A day with nothing to see is blank.
 */
function monthCell(date, plan, special, today, words, counted) {
    const base = { key: date, date, number: String(Number(date.slice(8))), today: date === today };
    let className = 'cell kv-target kv-focus';
    const facts = [];
    // The date said once ("Tuesday, December 1: All covered", U18); it holds the number shown, and Today.
    let label = `${dateLabel(date)}${base.today ? ', Today' : ''}`;
    if (!plan) {
        label += ': not loaded yet';
    } else if (plan.closed) {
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
 * Where a special program is, after its name: "in Pre-K 1" for a room, "in the Gym" for a place
 * typed (no "the" added when the place already starts with one, or has a number in it, like "Room 4");
 * blank when neither is set.
 */
export function programWhere(data, programId) {
    const p = (data?.programs ?? []).find((x) => x.id === programId);
    if (!p) return '';
    const room = p.roomId ? (data.rooms ?? []).find((r) => r.id === p.roomId)?.name?.trim() : '';
    if (room) return `in ${room}`;
    const place = typeof p.place === 'string' ? p.place.trim() : '';
    if (!place) return '';
    return /^(the|a|an)\s/i.test(place) || /\d/.test(place) ? `in ${place}` : `in the ${place}`;
}

/**
 * SHOW-121: the special programs running on a closed day, after the closed-day sentence: "Saturday
 * Family Gym runs today in the Gym, 9:00 AM to 12:00 PM." or, for several, "2 special programs run
 * today: A in the Gym, 9:00 AM to 12:00 PM; B in Pre-K 1, 3:30 PM to 6:00 PM."
 */
export function programsRunText(data, plan) {
    const programs = (plan?.rooms ?? []).filter((r) => r.kind === 'program');
    const where = (r) => {
        const at = programWhere(data, r.programId);
        return at ? ` ${at}` : '';
    };
    const name = (r) => r.name?.trim() || NO_NAME;
    const when = (r) => spoken(r.hours.open, r.hours.close);
    if (!programs.length) return '';
    if (programs.length === 1) return `${name(programs[0])} runs today${where(programs[0])}, ${when(programs[0])}.`;
    return `${programs.length} ${word('programs', data.words)} run today: ${programs.map((r) => `${name(r)}${where(r)}, ${when(r)}`).join('; ')}.`;
}

/**
 * Rooms and special programs counted together in words: "2 rooms", "1 special program", "2 rooms and
 * 1 special program"; none is "0 rooms", or "0 special programs" when only programs run (`onlyPrograms`).
 */
function placesSaid(rooms, programs, words, onlyPrograms = false) {
    const w = (k) => word(k, words);
    const r = `${rooms} ${w(rooms === 1 ? 'room' : 'rooms')}`;
    const p = `${programs} ${w(programs === 1 ? 'program' : 'programs')}`;
    if (!programs) return onlyPrograms && !rooms ? p : r;
    return rooms ? `${r} and ${p}` : p;
}

/**
 * SHOW-130: the special programs' records that staff nothing and show on no grid, as setup needs
 * in plain words: a cover naming a program on a day it doesn't run (from today on, in the dates held)
 * or naming a room too, a program day naming a program that isn't there, and a program placed twice
 * on today. Each is fixed on the Calendar, where programs are placed.
 */
function programRecordNeeds(data, today, plan, planOf, teacherName, fixOnCalendar) {
    const words = data.words;
    const w = (k) => word(k, words);
    const programsById = new Map((data.programs ?? []).map((p) => [p.id, p]));
    const programName = (id) => programsById.get(id)?.name?.trim() || `${aWord('program', words)} no longer listed`;
    const coversById = new Map((data.covers ?? []).map((c) => [c.id, c]));
    const dates = [...new Set((data.covers ?? []).filter((c) => c.programId && typeof c.date === 'string' && c.date >= today).map((c) => c.date))].sort();
    const needs = [];
    for (const date of dates) {
        let planned;
        try {
            planned = planOf(date);
        } catch {
            continue;
        }
        for (const p of planned?.problems ?? []) {
            const coverId = p.kind === 'programNotRunning' ? p.coverId : p.kind === 'twoPlaces' ? p.recordId : null;
            const cover = coverId ? coversById.get(coverId) : null;
            if (!cover) continue;
            const when = `${shortDate(cover.date)}, ${typeof cover.start === 'string' && typeof cover.end === 'string' ? spoken(cover.start, cover.end) : 'no times'}`;
            const room = (data.rooms ?? []).find((r) => r.id === cover.roomId)?.name?.trim() || NO_NAME;
            needs.push({
                id: `program-cover-${cover.id}`,
                mark: 'kv-mark-unknown',
                title: teacherName(cover.teacherId),
                detail: p.kind === 'twoPlaces'
                    ? `Their ${w('cover')} on ${when} names both ${room} and ${programName(cover.programId)}, so it staffs neither`
                    : `${Word('covering', words)} ${programName(cover.programId)} on ${when}, a day it doesn't run, so it staffs nothing`,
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
            detail: `It names ${aWord('program', words)} that isn't there, so it doesn't run`,
            tag: 'Setup',
            actions: [fixOnCalendar]
        });
    }
    for (const p of plan?.problems ?? []) {
        if (p.kind !== 'duplicate' || p.recordKind !== 'programDay') continue;
        needs.push({
            id: `program-twice-${p.recordId}`,
            mark: 'kv-mark-unknown',
            title: programName(p.programId),
            detail: `Placed twice on ${shortDate(today)}; it counts once`,
            tag: 'Setup',
            actions: [fixOnCalendar]
        });
    }
    return needs;
}

/** Why a special program's need can't be worked out (R28), as the home says it. */
function programUnknownWhy(planned, groupsById, words) {
    const w = (k) => word(k, words);
    const unclear = (planned.staffNeeded !== null && planned.staffNeeded !== undefined) === Boolean(planned.ageGroupId);
    if (unclear) return `give it either how many staff it needs or ${aWord('ageGroup', words)} with how many children`;
    if (planned.ageGroupId && !groupsById.has(planned.ageGroupId)) return `its ${w('ageGroup')} isn't on the list; choose another`;
    if (planned.ageGroupId) return `the ${w('ratio')} needs fixing`;
    return 'the number of staff it needs must be a whole number';
}
