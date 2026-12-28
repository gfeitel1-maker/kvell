/**
 * What Today's plan holds, apart from how it is drawn: every room's page (SETUP-9) and the day on
 * one page (SETUP-76), as kvellPrintPlan prints them, and the same as plain text for Email and Text
 * (SETUP-94). Nothing here is Today's own view.
 *
 * Plain TypeScript with no Salesforce code, over the coverage rules, so the Windows version and the
 * connector reuse it unchanged.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */

import { dayStatus, usualRoomBlocks } from 'c/kvellRules';
import { heldDay } from 'c/coverageHeld';
import { word, Word, plural, Plural } from 'c/kvellWords';
import { NO_NAME, spoken, problemStretches, needsText, closedDayText, programsRunText, programPlaceText, underLine, unworkableText } from 'c/kvellGrid';
import { placesById, placeName, inPlaceOrder, compareNames } from 'c/coveragePlaces';
import { plannedAway, NOT_AVAILABLE } from 'c/kvellWhere';
import { longDate, fullDate, toMinutes, toTime } from 'c/kvellDateTime';
import type { Records, DayPlan, Hours, Frozen, UsualRoomBlock, Id, DateText, TimeText, Stretch } from 'kvell/types';
import type { Planned } from 'c/coveragePlaces';

export type Line = { key: string, text: string };
/** a room's line on the day's sheet */
export type SheetRoom = { id: Id, name: string, needs: string, today: string, under: string, problem: boolean };
export type DaySheet = { closed: boolean, note?: string, out: string[], away: string[], covers: Line[], under: Line[], rooms: SheetRoom[] };
/** a stretch of a room's page */
export type Row = { key: TimeText, time: string, staffing: string, who: string, problem: boolean };
/** a room's page */
export type PlanRoom = { id: Id, name: string, what: string, needs: string, hours: string, rows: Row[] };
export type DailyPlan = { date: string, center: string, title: string, heading: string, rooms: PlanRoom[], note: string, dayNote: string };
export type SheetHead = { date: string, center: string, title: string, note: string };
export type Summary = SheetHead & { dayNote: string, outHead: string, dayHead: string, out: string, awayHead: string, away: string, coversHead: string, covers: Line[], noCovers: string, underHead: string, under: Line[], noUnder: string, roomsHead: string, roomHead: string, caption: string, rooms: SheetRoom[] };
/** a summary that is only its note (loading, closed or not plannable): none of the parts */
export type SummaryNote = SheetHead & { [K in Exclude<keyof Summary, keyof SheetHead>]?: undefined };
export type Plan = Frozen<DayPlan>;

const STEP = 5;

/**
 * Who is missing from which room today: room id → the ids of teachers whose usual room block in force
 * today puts them there while they are absent.
 */
function awayFrom(data: Records, today: DateText, plan: Plan): Map<Id, Set<Id>> {
    // The rules' own test of which usual room blocks apply today (R1), so a block they refuse never marks a room.
    const usual: Map<Id, Frozen<UsualRoomBlock>[]> = new Map();
    for (const b of usualRoomBlocks(data, today)) usual.set(b.teacherId, [...(usual.get(b.teacherId) ?? []), b]);
    const overlaps = (a: Stretch, b: Stretch) => toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
    const away: Map<Id, Set<Id>> = new Map();
    for (const t of plan.teachers) {
        for (const s of t.segments.filter((x) => x.place === 'absent')) {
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
 * in display order with what it needs and its day in a few words. null while the day isn't held (ACT-2).
 * `today` is the day the sheet is for; `now`, when given, is the real today, so another day's sheet
 * (printed from Coverage, SETUP-96) never says "today".
 */
export function daySheet(data: Records, today: DateText, now: DateText | null = today): DaySheet | null {
    const { plan } = heldDay(data, today);
    if (!plan) return null;
    const words = data.words;
    const w = (k: string) => word(k, words);
    const status = dayStatus(plan);
    if (status === 'closed') return { closed: true, out: [], away: [], covers: [], under: [], rooms: [] };
    const roomsById = placesById(data); // rooms, and special programs after them (R27)
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const roomName = (id: Id) => placeName(data, id);
    const teacherName = (id: Id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    // Hours are null only on a day closed all day, which returned above.
    const day = { start: toMinutes((plan.hours as Hours).open), end: toMinutes((plan.hours as Hours).close) };
    const clip = (s: Stretch) => spoken(toTime(Math.max(toMinutes(s.start), day.start)), toTime(Math.min(toMinutes(s.end), day.end)));
    const out = plan.teachers.filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent')).map((t) => teacherName(t.teacherId)).sort(compareNames);
    const away = awayFrom(data, today, plan);
    // SETUP-820: who is planned that day while they aren't available (R61), and where they would be, never why.
    const notHere = plannedAway(plan, data);
    const named = (ids: Iterable<Id>) => [...ids].map(teacherName).sort(compareNames);
    const covers = plan.teachers
        // A cover's stretch is always in a place: the rules write its roomId with its coverId.
        .flatMap((t) => t.segments.filter((s) => s.coverId).map((s) => ({ teacherId: t.teacherId, who: teacherName(t.teacherId), roomId: s.roomId, start: s.start, text: `${teacherName(t.teacherId)} in ${roomName(s.roomId as Id)}, ${clip(s)}` })))
        .sort((a, b) => compareNames(a.who, b.who) || a.start.localeCompare(b.start));
    const rooms = inPlaceOrder(plan.rooms, roomsById)
        .map((planned) => {
            const name = roomName(planned.roomId);
            const closedHere = today === now ? 'Closed today' : 'Closed';
            if (!planned.hours) return { id: planned.roomId, name, needs: closedHere, today: closedHere, under: '', problem: false };
            const stretches = problemStretches(planned, day);
            const short = stretches.filter((s) => s.short > 0);
            const unknown = stretches.some((s) => s.unknown);
            // TEACH-671: one name for each person covering, told apart by who they are, never merged by a shared name
            // (two people erased both read "Former teacher").
            const by = [...new Map(covers.filter((c) => c.roomId === planned.roomId).map((c) => [c.teacherId, c.who])).values()];
            const covering = by.length ? `; ${w('covering')}: ${by.join(', ')}` : '';
            const missing = [...(away.get(planned.roomId) ?? [])].map(teacherName).sort(compareNames);
            const outHere = missing.length ? `; ${w('absent')}: ${missing.join(', ')}` : '';
            const goneIds = new Set(notHere.filter((p) => p.roomIds.includes(planned.roomId)).map((p) => p.teacherId));
            const goneHere = goneIds.size ? `; ${NOT_AVAILABLE.toLowerCase()}: ${named(goneIds).join(', ')}` : '';
            const under = short.length ? underLine(short, planned, words) : '';
            const said = under || (unknown ? "Need can't be worked out" : 'Fully staffed');
            return { id: planned.roomId, name, needs: needsText(planned, words, roomsById.get(planned.roomId)), today: `${said}${outHere}${goneHere}${covering}`, under, problem: Boolean(under) || unknown };
        });
    return {
        closed: false,
        // SHOW-123: on a closed day with a special program running, the closed-day sentence and the programs.
        ...(status === 'programsOnly' ? { note: `${closedDayText(data, today)} ${programsRunText(data, plan, today === now ? 'today' : 'that day')}` } : {}),
        out,
        away: named(new Set(notHere.map((p) => p.teacherId))),
        covers: covers.map((c, i) => ({ key: `c${i}`, text: c.text })),
        under: rooms.filter((r) => r.under).map((r) => ({ key: r.id, text: `${r.name}: ${r.under}` })),
        rooms
    };
}

/**
 * SETUP-9: every room's page, in display order (R35), then each special program's (SHOW-123): what it
 * needs, its hours and its coverage as stretches of the same staffing with who is in each, a cover
 * marked "(cover)". Never an absence reason or a request's text (D25, ACCESS-7): it reads only the
 * rules' plan and names, which hold neither. A closed day, a day not loaded or one that can't be worked
 * out is a `note` instead; a closed day with a special program running says so in `dayNote`.
 */
export function dailyPlan(data: Records | null | undefined, today: DateText | null | undefined): DailyPlan | null {
    if (!data || !today) return null;
    const words = data.words;
    const w = (k: string) => word(k, words);
    const date = fullDate(today);
    const center = data.center?.name?.trim() || '';
    const base: DailyPlan = { date, center, title: `Daily plan · ${longDate(today)}`, heading: center ? `${center} · ${date}` : date, rooms: [], note: '', dayNote: '' };
    const held = heldDay(data, today);
    if (held.status === 'unworkable') return { ...base, note: unworkableText('Today', held, words) };
    if (held.status === 'notLoaded') return { ...base, note: 'Today is still loading.' };
    // Neither unworkable nor still loading: the day is planned, so it has its plan.
    const { plan } = held as { plan: Plan };
    const status = dayStatus(plan);
    if (status === 'closed') return { ...base, note: closedDayText(data, today, today) };
    // SHOW-123: a closed day with a special program running prints only the programs, said under the title.
    const dayNote = status === 'programsOnly' ? `${closedDayText(data, today)} ${programsRunText(data, plan)}` : '';
    const roomsById = placesById(data); // rooms, and special programs after them (R27)
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const teacherName = (id: Id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    // D74: no lead is printed only while the center's lead check is on (SHOW-91).
    const leadCheck = data.center?.leadRequired === true;
    // planDay only lists rooms from the data, so every room has its record. R35: the shared order.
    const rooms = inPlaceOrder(plan.rooms, roomsById).map((planned) => {
        const name = placeName(data, planned.roomId);
        const room: PlanRoom = { id: planned.roomId, name, what: '', needs: 'Closed today', hours: '', rows: [] };
        if (!planned.hours) return room;
        const inRoom = plan.teachers.flatMap((t) => t.segments.filter((s) => s.place === 'room' && s.roomId === planned.roomId).map((s) => ({ ...s, teacherId: t.teacherId })));
        // SHOW-123: a special program is its own page like a room, saying what it is and where.
        const program = planned.kind === 'program';
        const where = program ? programPlaceText(data, planned.programId) : '';
        return {
            ...room,
            what: program ? `${Word('program', words)}${where ? ` ${where}` : ''}` : '',
            needs: needsText(planned, words, roomsById.get(planned.roomId)),
            hours: program ? spoken(planned.hours.open, planned.hours.close) : `open ${spoken(planned.hours.open, planned.hours.close)}`,
            // Its hours were checked above.
            rows: stretches(planned as Planned & { hours: Hours }, inRoom, w, teacherName, leadCheck)
        };
    });
    return { ...base, rooms, dayNote, note: rooms.length ? '' : `No ${w('rooms')} to plan.` };
}

/**
 * The room's open hours as stretches where the need, the count, the lead and the people stay the same.
 * @param planned a place open that day
 */
function stretches(planned: Planned & { hours: Hours }, inRoom: readonly (Stretch & { teacherId: Id, coverId?: Id })[], w: (key: string) => string, teacherName: (id: Id) => string, leadCheck: boolean): Row[] {
    const open = toMinutes(planned.hours.open);
    const slots = (toMinutes(planned.hours.close) - open) / STEP;
    const at: <S extends Stretch>(list: readonly S[], fn: (i: number, s: S) => void) => void = (list, fn) => {
        for (const s of list) {
            const from = Math.max(0, (toMinutes(s.start) - open) / STEP);
            const to = Math.min(slots, (toMinutes(s.end) - open) / STEP);
            for (let i = from; i < to; i++) fn(i, s);
        }
    };
    const need: (number | null)[] = Array(slots).fill(0);
    const have: number[] = Array(slots).fill(0);
    const noLead: boolean[] = Array(slots).fill(false);
    const people: Map<Id, boolean>[] = Array.from({ length: slots }, () => new Map());
    at(planned.required, (i, s) => (need[i] = s.need));
    at(planned.staffing, (i, s) => (have[i] = s.have));
    if (leadCheck) at(planned.noLead, (i) => (noLead[i] = true));
    at(inRoom, (i, s) => people[i].set(s.teacherId, Boolean(s.coverId) || people[i].get(s.teacherId) === true));
    const key = (i: number) => `${need[i]}|${have[i]}|${noLead[i]}|${[...people[i]].map(([id, c]) => `${id}:${c}`).sort().join(',')}`;
    const rows: Row[] = [];
    for (let i = 0; i < slots; ) {
        let j = i;
        while (j < slots && key(j) === key(i)) j++;
        const n = need[i];
        const h = have[i];
        const parts: string[] = [];
        if (n === null) parts.push(`${h} of ?`, "need can't be worked out");
        else if (n === 0 && h === 0) parts.push('Nobody needed');
        else if (h < n) parts.push(`${h} of ${n} (${n - h} ${w('under')})`);
        else parts.push(`${h} of ${n}`);
        const under = n !== null && h < n;
        if (noLead[i]) parts.push(`no ${w('lead')}`);
        const names = [...people[i]].map(([id, covering]) => `${teacherName(id)}${covering ? ` (${w('cover')})` : ''}`).sort(compareNames);
        rows.push({
            key: toTime(open + i * STEP),
            time: spoken(toTime(open + i * STEP), toTime(open + j * STEP)),
            staffing: parts.join(', '),
            who: names.length ? names.join(', ') : 'Nobody',
            problem: under || noLead[i] || n === null
        });
        i = j;
    }
    return rows;
}

/**
 * SETUP-76: the day on one page as it is laid out: titled "Day summary · Monday, December 7" with the
 * center and date, then who is absent, the covers, the rooms under and every room in a line, each
 * headed in the center's words; a closed day, a day not loaded or one the rules can't plan (ACT-2) is a `note`.
 * SETUP-96: `today` is the day printed; `now`, when given, is the real today. Another day's sheet
 * (printed from Coverage) says its own date where today's says "today".
 * @param now the real today; when not given, the day printed (a missing day printed returns null above)
 */
export function summarySheet(data: Records | null | undefined, today: DateText | null | undefined, now: DateText | null | undefined = today): Summary | SummaryNote | null { // `now` may be left out: it is then the day printed
    if (!data || !today) return null;
    const words = data.words;
    const w = (k: string) => word(k, words);
    const isToday = today === now;
    const date = fullDate(today);
    const center = data.center?.name?.trim() || '';
    const base = { date, center, title: `Day summary · ${longDate(today)}`, note: '' };
    // ACT-2: a held day the rules can't plan says so, as Today and Coverage say it, never that it is loading.
    const held = heldDay(data, today);
    if (held.status === 'unworkable') return { ...base, note: unworkableText(isToday ? 'Today' : 'This day', held, words) };
    const day = daySheet(data, today, now);
    if (!day) return { ...base, note: isToday ? 'Today is still loading.' : `${longDate(today)} is still loading.` };
    if (day.closed) return { ...base, note: closedDayText(data, today, now) };
    return {
        ...base,
        // SHOW-123: on a closed day with a special program running, that said first.
        dayNote: day.note ?? '',
        outHead: isToday ? `${Word('absent', words)} today` : Word('absent', words),
        dayHead: isToday ? 'Today' : 'The day',
        out: day.out.length ? day.out.join(', ') : 'Nobody',
        // SETUP-820: only when someone is, so any other day's page is as it was.
        awayHead: day.away.length ? `${NOT_AVAILABLE}${isToday ? ' today' : ''}` : '',
        away: day.away.join(', '),
        coversHead: Plural('cover', words),
        covers: day.covers,
        noCovers: `No ${plural('cover', words)} placed.`,
        underHead: `${Word('rooms', words)} ${w('under')}`,
        under: day.under,
        noUnder: `Every ${w('room')} is fully staffed.`,
        roomsHead: Word('rooms', words),
        roomHead: Word('room', words),
        caption: `Every ${w('room')}, ${date}`,
        rooms: day.rooms
    };
}

/**
 * SETUP-94: the plan chosen ('all': every room's page; 'summary': the day on one page) as plain text,
 * for the admin's own email or messages app: a subject (the printed title) and the text, holding the
 * same facts as the paper and nothing more (never an absence reason or a request's text, SETUP-10).
 * Lines end in "\n". null with nothing to give.
 * @param now the real today, when the plan is another day's (This week's chosen day, D214)
 */
export function planText(data: Records | null | undefined, today: DateText | null | undefined, which: string, now: DateText | null | undefined = today): { subject: string, text: string } | null { // `now` may be left out: it is then the day printed
    if (which === 'summary') {
        const s = summarySheet(data, today, now);
        if (!s) return null;
        const head = [s.title, s.center, s.date].filter(Boolean);
        if (s.note) return { subject: s.title, text: [...head, '', s.note].join('\n') };
        const list = (items: readonly Line[], none: string | undefined) => (items.length ? items.map((i) => `- ${i.text}`) : [none]);
        const body = [
            ...(s.dayNote ? ['', s.dayNote] : []),
            '',
            `${s.outHead}: ${s.out}`,
            ...(s.away ? ['', `${s.awayHead}: ${s.away}`] : []),
            '',
            `${s.coversHead}:`,
            // Past the note, the summary has every part (a note-only one is loading, closed or not plannable): its covers,
            ...list(s.covers as Line[], s.noCovers),
            '',
            `${s.underHead}:`,
            // its rooms under,
            ...list(s.under as Line[], s.noUnder),
            // and every room (both casts on this line).
            ...((s.rooms as SheetRoom[]).length ? ['', `${s.roomsHead}:`, ...(s.rooms as SheetRoom[]).map((r) => `- ${r.name} (${r.needs}): ${r.today}`)] : [])
        ];
        return { subject: s.title, text: [...head, ...body].join('\n') };
    }
    const p = dailyPlan(data, today);
    if (!p) return null;
    const lines = [p.title, p.center, p.date].filter(Boolean);
    if (p.dayNote) lines.push('', p.dayNote);
    if (p.note) lines.push('', p.note);
    for (const r of p.rooms) {
        lines.push('', r.name);
        if (r.what) lines.push(r.what);
        lines.push(r.hours ? `${r.needs}, ${r.hours}` : r.needs);
        for (const row of r.rows) lines.push(`${row.time}: ${row.staffing}. ${row.who}`);
    }
    return { subject: p.title, text: lines.join('\n') };
}
