import { planDay, addDays, weekdayOf, toMinutes } from 'c/coverageRules';
import { word, Word, aWord } from 'c/kvellWords';
import { NO_NAME, daySummary, spoken, problemStretches, problemWords } from 'c/kvellGrid';
import { plural } from 'c/kvellRoomFacts';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const NOT_BUILT = 'Not built yet';
const KINDS = { sick: 'Sick', vacation: 'Vacation', other: 'Other' };
const DONE = ['setAside', 'accepted', 'replaced'];

export function emptyView() {
    return { needs: 0, roomsCount: 0, teachersCount: 0, requestsWaiting: 0, todayNote: '', groups: [], updates: [], hasUpdates: false, chosen: null, plan: [], summaryText: '', week: [], month: { label: '', weekdays: [], days: [] } };
}

function dateLabel(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * A request still to process: new, or with a status Kvell doesn't know (blank or odd values pass
 * through from the records, DATA-2). The home, the list of screens and the leave screen's New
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

/** A request's days, as the leave screen gives them. */
function requestDates(r) {
    if (!r.startDate) return r.endDate ? `First day not given, until ${shortDate(r.endDate)}` : 'No dates yet';
    return r.endDate && r.endDate !== r.startDate ? `${shortDate(r.startDate)} to ${shortDate(r.endDate)}` : shortDate(r.startDate);
}

function toClock(minutes) {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Today's round-up for the home (D64, D71, D72) and the counts beside the screens in the app's
 * list: what needs attention (coverage, leave requests, setup), updates, today's plan, and the
 * calendar (D58). Each setup need is fixed on Rooms or Teachers, so its action goes there.
 * Plain JavaScript over the rules' plan; the rules keep each day's plan per data set, so asking
 * again is cheap. `chosen` is the id of the item being worked on. The week and the month are
 * worked out only with `calendar` (the Calendar screen): they plan every day of the month, which
 * the home and the counts beside the screens don't show (S4).
 */
export function roundUp({ data, today, chosen, calendar = false }) {
    if (!data || !today) return emptyView();
    const words = data.words;
    const w = (k) => word(k, words);
    const held = (date) => !data.range || (date >= data.range.from && date <= data.range.to);
    const planOf = (date) => (held(date) ? planDay(data, date) : null);
    const plan = planOf(today);
    const open = Boolean(plan && !plan.closed);
    const roomsById = new Map((data.rooms ?? []).map((r) => [r.id, r]));
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const roomName = (id) => roomsById.get(id)?.name?.trim() || NO_NAME;
    const teacherName = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    const day = open ? { start: toMinutes(plan.hours.open), end: toMinutes(plan.hours.close) } : { start: 0, end: 0 };
    const clip = (s) => spoken(toClock(Math.max(toMinutes(s.start), day.start)), toClock(Math.min(toMinutes(s.end), day.end)));
    const ordered = (open ? plan.rooms : [])
        .map((r) => ({ planned: r, room: roomsById.get(r.roomId) }))
        .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(roomName(a.planned.roomId), roomName(b.planned.roomId)));

    // Coverage today: one item per stretch a room is under; no lead alone is one item for all rooms.
    const coverage = [];
    const noLeadRooms = [];
    const setup = [];
    // Fixing a setup need opens Rooms with the room or age group to fix chosen.
    const fixInRooms = (chosen) => ({ key: 'rooms', label: `Fix it in ${Word('rooms', words)}`, screen: 'rooms', ...chosen });
    const groupsById = new Map((data.ageGroups ?? []).map((g) => [g.id, g]));
    // Why a room's need is unknown: its child count, an age group's ratio, or no age group at all.
    const unknownWhy = (planned) => {
        if (planned.children === null) return 'the child count needs fixing';
        const hasGroup = (roomsById.get(planned.roomId).ageGroupIds ?? []).some((id) => groupsById.has(id));
        return hasGroup ? `the ${w('ratio')} needs fixing` : `it has no ${w('ageGroup')}; choose its ${w('ageGroup')}`;
    };
    for (const { planned } of ordered) {
        const name = roomName(planned.roomId);
        const stretches = problemStretches(planned, day);
        for (const p of stretches.filter((s) => s.short > 0)) {
            coverage.push({
                id: `under-${planned.roomId}-${p.start}`,
                mark: 'kv-mark-under',
                title: name,
                detail: `${problemWords(p, planned, words)}, ${spoken(p.start, p.end)}`,
                tag: Word('under', words),
                actions: [
                    { key: 'assign', label: `Assign ${w('cover')}`, primary: true, roomId: planned.roomId, start: p.start, end: p.end },
                    { key: 'grid', label: 'Open in the grid', roomId: planned.roomId }
                ]
            });
        }
        if (stretches.some((s) => s.noLead && !s.short)) noLeadRooms.push(name);
        if (stretches.some((s) => s.unknown)) {
            setup.push({
                id: `unknown-${planned.roomId}`,
                mark: 'kv-mark-unknown',
                title: name,
                detail: `Its need can't be worked out: ${unknownWhy(planned)}`,
                tag: 'Setup',
                actions: [fixInRooms({ roomId: planned.roomId }), { key: 'grid', label: 'Open in the grid', roomId: planned.roomId }]
            });
        }
    }
    // A cover during its teacher's absence fills nothing (R3): said, so a room still short isn't a puzzle.
    const coversById = new Map((data.covers ?? []).map((c) => [c.id, c]));
    const absentCovers = new Set(open ? plan.problems.filter((p) => p.kind === 'coverDuringAbsence').map((p) => p.coverId) : []);
    for (const coverId of absentCovers) {
        const cover = coversById.get(coverId);
        coverage.push({
            id: `absent-cover-${coverId}`,
            mark: 'kv-mark-cover',
            title: teacherName(cover.teacherId),
            detail: `${Word('covering', words)} ${roomName(cover.roomId)}, ${clip(cover)}, while ${w('absent')}: it fills nothing`,
            tag: Word('absent', words),
            actions: [{ key: 'grid', label: 'Open in the grid', roomId: cover.roomId }]
        });
    }
    if (noLeadRooms.length) {
        const shown = noLeadRooms.slice(0, 3).join(', ');
        coverage.push({
            id: 'nolead',
            mark: 'kv-mark-nolead',
            title: `No ${w('lead')} at times`,
            detail: `${noLeadRooms.length} ${w(noLeadRooms.length === 1 ? 'room' : 'rooms')}: ${noLeadRooms.length > 3 ? `${shown} and ${noLeadRooms.length - 3} more` : shown}`,
            tag: `No ${w('lead')}`,
            actions: [{ key: 'grid', label: 'Open in the grid' }]
        });
    }

    // Setup needs from the records themselves: a room with no lead on its usual schedule today (only
    // when the center asks for a lead, R13a, D74), and an age group whose ratio can't be used.
    const leadsHome = new Set(plan ? plan.teachers.filter((t) => teachersById.get(t.teacherId)?.role === 'lead').map((t) => t.homeRoomId) : []);
    for (const { planned } of data.center?.leadRequired === true ? ordered : []) {
        if (!leadsHome.has(planned.roomId) && planned.required.some((q) => q.need > 0)) {
            setup.push({
                id: `nolead-home-${planned.roomId}`,
                mark: 'kv-mark-unknown',
                title: roomName(planned.roomId),
                detail: `No ${w('lead')} on its ${w('usualSchedule')} today`,
                tag: 'Setup',
                actions: [
                    { key: 'teachers', label: `Change ${aWord('usualSchedule', words)} in ${Word('teachers', words)}`, screen: 'teachers' },
                    { key: 'grid', label: 'Open in the grid', roomId: planned.roomId }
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

    // Leave requests still to process (D65): who, their days and the kind, never the message or a
    // reason (D25). Each opens on the leave screen, where requests are processed.
    const requests = (data.requests ?? [])
        .filter(isNew)
        .sort((a, b) => (a.startDate ? 1 : 0) - (b.startDate ? 1 : 0) || String(a.startDate ?? '').localeCompare(String(b.startDate ?? '')) || String(a.id).localeCompare(String(b.id)))
        .map((r) => ({
            id: `request-${r.id}`,
            mark: 'kv-mark-away',
            title: r.teacherId ? teacherName(r.teacherId) : r.from?.trim() ? `${r.from.trim()} (no ${w('teacher')} matched)` : `No ${w('teacher')} matched`,
            detail: requestDates(r),
            tag: KINDS[r.kind] ?? 'Other',
            actions: [{ key: 'request', label: 'Open in Leave requests', primary: true, screen: 'leave', requestId: r.id }]
        }));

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

    const items = [...coverage, ...requests, ...setup];
    const chosenItem = items.find((i) => i.id === chosen) ?? items[0] ?? null;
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
    const groups = [
        open && { key: 'coverage', title: 'Coverage today', rows: coverage, empty: `✓ Every ${w('room')} is fully staffed today.` },
        { key: 'requests', title: 'Leave requests', rows: requests, empty: 'No new requests.' },
        { key: 'setup', title: 'Setup needs', rows: setup, empty: 'Nothing missing.' }
    ]
        .filter(Boolean)
        .map((g) => ({ ...g, count: g.rows.length, rows: g.rows.map(asRow), hasRows: g.rows.length > 0, countWords: `${g.rows.length} to look at` }));

    const chosenView = chosenItem && {
        ...chosenItem,
        actions: chosenItem.actions.map((a) => ({ ...a, className: `kv-button kv-focus${a.primary ? '' : ' kv-button_secondary'} wide` }))
    };

    // Today's plan: the day summary (D43) to copy, and the daily plan to print; emailing isn't built yet.
    const summaryText = !open
        ? ''
        : [
              dateLabel(today),
              ...coverage.filter((i) => i.mark === 'kv-mark-under').map((i) => `${i.title}: ${i.detail}`),
              ...covering.map((t) => `${teacherName(t.teacherId)} ${w('covering')} ${t.segments.filter((s) => s.coverId).map((s) => `${roomName(s.roomId)}, ${clip(s)}`).join('; ')}`)
          ].join('\n');
    const dayPlan = [
        { key: 'email', label: `Email today's changes to ${w('teachers')}`, note: `${NOT_BUILT}. You'll review each message before it sends.`, disabled: true, title: NOT_BUILT },
        { key: 'print', label: 'Print the daily plan', note: `One page per ${w('room')}: who is in it and its counts; no ${w('absence')} ${w('reason')} shown`, disabled: !open, title: null },
        { key: 'copy', label: 'Copy a day summary', note: `${plural(Word('cover', words))} and ${w('rooms')} ${w('under')}, for a message or the front desk`, disabled: !open, title: null }
    ];

    return {
        needs: items.length,
        roomsCount: setup.filter((i) => i.actions[0].screen === 'rooms').length,
        teachersCount: setup.filter((i) => i.actions[0].screen === 'teachers').length,
        requestsWaiting: requests.length,
        todayNote: !plan ? 'Loading…' : plan.closed ? `${Word('closedDay', words)} today.` : '',
        groups,
        updates,
        hasUpdates: updates.length > 0,
        chosen: chosenView,
        plan: dayPlan,
        summaryText,
        ...(calendar ? calendarOf(data, today, planOf, roomsById) : { week: [], month: emptyView().month })
    };
}

/**
 * Calendar: the week, Monday to Sunday around today, and the month (D58). Every special day on a
 * date is named, not only the last one listed.
 */
function calendarOf(data, today, planOf, roomsById) {
    const words = data.words;
    const specials = new Map();
    for (const d of data.center?.specialDays ?? []) specials.set(d.date, [...(specials.get(d.date) ?? []), d]);
    const monday = addDays(today, 1 - weekdayOf(today));
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => dayTile(date, planOf(date), specials.get(date), today, roomsById, words));
    const month = today.slice(0, 7);
    const first = `${month}-01`;
    const days = [];
    for (let date = addDays(first, 1 - weekdayOf(first)); date.slice(0, 7) <= month || weekdayOf(date) !== 1; date = addDays(date, 1)) {
        days.push(date.slice(0, 7) === month ? monthCell(date, planOf(date), specials.get(date), today, words) : { key: date, date, number: '', className: 'cell cell_outside', label: '', count: '', out: '', today: false });
    }
    return {
        week,
        month: {
            label: new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${first}T00:00:00Z`)),
            weekdays: DAY_NAMES.slice(1).map((d) => ({ key: d, name: d })),
            days
        }
    };
}

/** A room's look for the small tiles: under, no lead, unknown, closed, or fine. */
function statusOf(planned) {
    if (!planned.hours) return 'tile kv-mark-closed';
    if (planned.under.length) return 'tile kv-mark-under';
    if (planned.noLead.length) return 'tile kv-mark-nolead';
    if (planned.required.some((q) => q.need === null)) return 'tile kv-mark-unknown';
    return 'tile kv-mark-ok';
}

/** The names of a date's special days, as the week and the month say them. */
function specialName(specials) {
    return specials.map((d) => d.label?.trim() || 'Special day').join(', ');
}

/**
 * One day of the week (D58): its name and date, a tile for each room in the shared marks, how many
 * teachers are out, and a closed or special day's name, marked as the month marks it.
 */
function dayTile(date, plan, special, today, roomsById, words) {
    const base = { key: date, date, name: DAY_NAMES[weekdayOf(date)], number: String(Number(date.slice(8))), out: '', special: special ? specialName(special) : '' };
    let className = 'day kv-target kv-focus';
    base.today = date === today;
    // The label starts with the words shown on the tile, Today included (WCAG 2.5.3).
    let label = `${base.name} ${base.number}${base.today ? ' Today' : ''}, ${dateLabel(date)}`;
    let tiles = [];
    if (!plan) {
        className += ' day_dashed';
        label += ': not loaded yet';
    } else if (plan.closed) {
        className += ' kv-mark-closed day_dashed';
        label += `: ${word('closedDay', words)}`;
    } else {
        // planDay only lists rooms from the data, so every room has its record.
        const rooms = [...plan.rooms].sort((a, b) => (roomsById.get(a.roomId).displayOrder ?? 0) - (roomsById.get(b.roomId).displayOrder ?? 0));
        tiles = rooms.map((r) => ({ key: r.roomId, className: statusOf(r) }));
        const counts = daySummary(plan);
        if (counts.teachersAbsent) base.out = `${counts.teachersAbsent} ${word('absent', words)}`;
        label += `: ${countsLabel(counts, words)}`;
    }
    if (special) {
        className += ' day_special';
        label += `. ${base.special}`;
    }
    return { ...base, className, tiles, label };
}

/** A day's counts in words; no lead is said only when a room has none (the lead check is off by default, D74). */
function countsLabel(counts, words) {
    const w = (k) => word(k, words);
    const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
    const noLead = counts.roomsNoLead > 0 ? `, ${counts.roomsNoLead} with no ${w('lead')}` : '';
    return `${n(counts.roomsUnder, w('room'), w('rooms'))} ${w('under')}${noLead}, ${n(counts.teachersAbsent, w('teacher'), w('teachers'))} ${w('absent')}`;
}

/** One day of the month (D58), in the shared marks by its problems, with a special day's corner. */
function monthCell(date, plan, special, today, words) {
    const base = { key: date, date, number: String(Number(date.slice(8))), count: '', out: '', today: date === today };
    let className = 'cell kv-target kv-focus';
    // The label starts with the words shown in the cell, Today included (WCAG 2.5.3).
    let label = `${base.number}${base.today ? ' Today' : ''}, ${dateLabel(date)}`;
    if (!plan) {
        className += ' cell_dashed';
        label += ': not loaded yet';
    } else if (plan.closed) {
        className += ' kv-mark-closed cell_dashed';
        label += `: ${word('closedDay', words)}`;
    } else {
        const counts = daySummary(plan);
        if (counts.roomsUnder) {
            className += counts.roomsUnder > 2 ? ' kv-mark-under cell_heavy' : ' kv-mark-under';
            base.count = String(counts.roomsUnder);
        } else if (counts.roomsNoLead) className += ' kv-mark-nolead';
        if (counts.teachersAbsent) base.out = `${counts.teachersAbsent} ${word('absent', words)}`;
        label += `: ${countsLabel(counts, words)}`;
    }
    if (special) {
        className += ' cell_special';
        label += `. ${specialName(special)}`;
    }
    return { ...base, className, label };
}
