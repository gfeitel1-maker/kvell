/**
 * What Today's plan holds, apart from how it is drawn: every room's page (SETUP-9) and the day on
 * one page (SETUP-76), as kvellPrintPlan prints them, and the same as plain text for Email and Text
 * (SETUP-94). Nothing here is Today's own view.
 *
 * Plain JavaScript with no Salesforce code, over the coverage rules, so the Windows version and the
 * connector reuse it unchanged.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ key: string, text: string }} Line
 * @typedef {{ id: Id, name: string, needs: string, today: string, under: string, problem: boolean }} SheetRoom a room's line on the day's sheet
 * @typedef {{ closed: boolean, note?: string, out: string[], covers: Line[], under: Line[], rooms: SheetRoom[] }} DaySheet
 * @typedef {{ key: TimeText, time: string, staffing: string, who: string, problem: boolean }} Row a stretch of a room's page
 * @typedef {{ id: Id, name: string, what: string, needs: string, hours: string, rows: Row[] }} PlanRoom a room's page
 * @typedef {{ date: string, center: string, title: string, heading: string, rooms: PlanRoom[], note: string, dayNote: string }} DailyPlan
 * @typedef {{ date: string, center: string, title: string, note: string }} SheetHead
 * @typedef {SheetHead & { dayNote: string, outHead: string, dayHead: string, out: string, coversHead: string, covers: Line[], noCovers: string, underHead: string, under: Line[], noUnder: string, roomsHead: string, roomHead: string, caption: string, rooms: SheetRoom[] }} Summary
 * @typedef {SheetHead & { [K in Exclude<keyof Summary, keyof SheetHead>]?: undefined }} SummaryNote a summary that is only its note (loading, closed or not plannable): none of the parts
 * @typedef {Frozen<DayPlan>} Plan
 */

// @ts-check
/** @import { Records, DayPlan, Hours, Frozen, UsualRoomBlock, Id, DateText, TimeText, Stretch } from 'kvell/types' */
/** @import { Planned } from 'c/coveragePlaces' */
import { dayStatus, usualRoomBlocks } from 'c/kvellRules';
import { heldDay } from 'c/coverageHeld';
import { word, Word, plural, Plural } from 'c/kvellWords';
import { NO_NAME, spoken, problemStretches, needsText, closedDayText, programsRunText, programPlaceText, underLine, unworkableText } from 'c/kvellGrid';
import { placesById, placeName, inPlaceOrder, compareNames } from 'c/coveragePlaces';
import { longDate, fullDate, toMinutes, toTime } from 'c/kvellDateTime';

const STEP = 5;

/**
 * Who is missing from which room today: room id → the ids of teachers whose usual room block in force
 * today puts them there while they are absent.
 * @param {Records} data
 * @param {DateText} today
 * @param {Plan} plan
 * @returns {Map<Id, Set<Id>>}
 */
function awayFrom(data, today, plan) {
    // The rules' own test of which usual room blocks apply today (R1), so a block they refuse never marks a room.
    /** @type {Map<Id, Frozen<UsualRoomBlock>[]>} */
    const usual = new Map();
    for (const b of usualRoomBlocks(data, today)) usual.set(b.teacherId, [...(usual.get(b.teacherId) ?? []), b]);
    const overlaps = (/** @type {Stretch} */ a, /** @type {Stretch} */ b) => toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
    /** @type {Map<Id, Set<Id>>} */
    const away = new Map();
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
 * @param {Records} data
 * @param {DateText} today
 * @param {DateText | null} [now]
 * @returns {DaySheet | null}
 */
export function daySheet(data, today, now = today) {
    const { plan } = heldDay(data, today);
    if (!plan) return null;
    const words = data.words;
    const w = (/** @type {string} */ k) => word(k, words);
    const status = dayStatus(plan);
    if (status === 'closed') return { closed: true, out: [], covers: [], under: [], rooms: [] };
    const roomsById = placesById(data); // rooms, and special programs after them (R27)
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const roomName = (/** @type {Id} */ id) => placeName(data, id);
    const teacherName = (/** @type {Id} */ id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    // Hours are null only on a day closed all day, which returned above.
    const day = { start: toMinutes(/** @type {Hours} */ (plan.hours).open), end: toMinutes(/** @type {Hours} */ (plan.hours).close) };
    const clip = (/** @type {Stretch} */ s) => spoken(toTime(Math.max(toMinutes(s.start), day.start)), toTime(Math.min(toMinutes(s.end), day.end)));
    const out = plan.teachers.filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent')).map((t) => teacherName(t.teacherId)).sort(compareNames);
    const away = awayFrom(data, today, plan);
    const covers = plan.teachers
        // A cover's stretch is always in a place: the rules write its roomId with its coverId.
        .flatMap((t) => t.segments.filter((s) => s.coverId).map((s) => ({ teacherId: t.teacherId, who: teacherName(t.teacherId), roomId: s.roomId, start: s.start, text: `${teacherName(t.teacherId)} in ${roomName(/** @type {Id} */ (s.roomId))}, ${clip(s)}` })))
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
            const under = short.length ? underLine(short, planned, words) : '';
            const said = under || (unknown ? "Need can't be worked out" : 'Fully staffed');
            return { id: planned.roomId, name, needs: needsText(planned, words, roomsById.get(planned.roomId)), today: `${said}${outHere}${covering}`, under, problem: Boolean(under) || unknown };
        });
    return {
        closed: false,
        // SHOW-123: on a closed day with a special program running, the closed-day sentence and the programs.
        ...(status === 'programsOnly' ? { note: `${closedDayText(data, today)} ${programsRunText(data, plan, today === now ? 'today' : 'that day')}` } : {}),
        out,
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
 * @param {Records | null | undefined} data
 * @param {DateText | null | undefined} today
 * @returns {DailyPlan | null}
 */
export function dailyPlan(data, today) {
    if (!data || !today) return null;
    const words = data.words;
    const w = (/** @type {string} */ k) => word(k, words);
    const date = fullDate(today);
    const center = data.center?.name?.trim() || '';
    /** @type {DailyPlan} */
    const base = { date, center, title: `Daily plan · ${longDate(today)}`, heading: center ? `${center} · ${date}` : date, rooms: [], note: '', dayNote: '' };
    const held = heldDay(data, today);
    if (held.status === 'unworkable') return { ...base, note: unworkableText('Today', held, words) };
    if (held.status === 'notLoaded') return { ...base, note: 'Today is still loading.' };
    // Neither unworkable nor still loading: the day is planned, so it has its plan.
    const { plan } = /** @type {{ plan: Plan }} */ (held);
    const status = dayStatus(plan);
    if (status === 'closed') return { ...base, note: closedDayText(data, today, today) };
    // SHOW-123: a closed day with a special program running prints only the programs, said under the title.
    const dayNote = status === 'programsOnly' ? `${closedDayText(data, today)} ${programsRunText(data, plan)}` : '';
    const roomsById = placesById(data); // rooms, and special programs after them (R27)
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const teacherName = (/** @type {Id} */ id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    // D74: no lead is printed only while the center's lead check is on (SHOW-91).
    const leadCheck = data.center?.leadRequired === true;
    // planDay only lists rooms from the data, so every room has its record. R35: the shared order.
    const rooms = inPlaceOrder(plan.rooms, roomsById).map((planned) => {
        const name = placeName(data, planned.roomId);
        /** @type {PlanRoom} */
        const room = { id: planned.roomId, name, what: '', needs: 'Closed today', hours: '', rows: [] };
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
            rows: stretches(/** @type {Planned & { hours: Hours }} */ (planned), inRoom, w, teacherName, leadCheck)
        };
    });
    return { ...base, rooms, dayNote, note: rooms.length ? '' : `No ${w('rooms')} to plan.` };
}

/**
 * The room's open hours as stretches where the need, the count, the lead and the people stay the same.
 * @param {Planned & { hours: Hours }} planned a place open that day
 * @param {readonly (Stretch & { teacherId: Id, coverId?: Id })[]} inRoom
 * @param {(key: string) => string} w
 * @param {(id: Id) => string} teacherName
 * @param {boolean} leadCheck
 * @returns {Row[]}
 */
function stretches(planned, inRoom, w, teacherName, leadCheck) {
    const open = toMinutes(planned.hours.open);
    const slots = (toMinutes(planned.hours.close) - open) / STEP;
    /** @type {<S extends Stretch>(list: readonly S[], fn: (i: number, s: S) => void) => void} */
    const at = (list, fn) => {
        for (const s of list) {
            const from = Math.max(0, (toMinutes(s.start) - open) / STEP);
            const to = Math.min(slots, (toMinutes(s.end) - open) / STEP);
            for (let i = from; i < to; i++) fn(i, s);
        }
    };
    /** @type {(number | null)[]} */
    const need = Array(slots).fill(0);
    /** @type {number[]} */
    const have = Array(slots).fill(0);
    /** @type {boolean[]} */
    const noLead = Array(slots).fill(false);
    /** @type {Map<Id, boolean>[]} */
    const people = Array.from({ length: slots }, () => new Map());
    at(planned.required, (i, s) => (need[i] = s.need));
    at(planned.staffing, (i, s) => (have[i] = s.have));
    if (leadCheck) at(planned.noLead, (i) => (noLead[i] = true));
    at(inRoom, (i, s) => people[i].set(s.teacherId, Boolean(s.coverId) || people[i].get(s.teacherId) === true));
    const key = (/** @type {number} */ i) => `${need[i]}|${have[i]}|${noLead[i]}|${[...people[i]].map(([id, c]) => `${id}:${c}`).sort().join(',')}`;
    /** @type {Row[]} */
    const rows = [];
    for (let i = 0; i < slots; ) {
        let j = i;
        while (j < slots && key(j) === key(i)) j++;
        const n = need[i];
        const h = have[i];
        /** @type {string[]} */
        const parts = [];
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
 * @param {Records | null | undefined} data
 * @param {DateText | null | undefined} today
 * @param {DateText | null} [now] the real today; when not given, the day printed (a missing day printed returns null above)
 * @returns {Summary | SummaryNote | null}
 */
export function summarySheet(data, today, now = today) {
    if (!data || !today) return null;
    const words = data.words;
    const w = (/** @type {string} */ k) => word(k, words);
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
 * @param {Records | null | undefined} data
 * @param {DateText | null | undefined} today
 * @param {string} which
 * @param {DateText | null} [now] the real today, when the plan is another day's (This week's chosen day, D214)
 * @returns {{ subject: string, text: string } | null}
 */
export function planText(data, today, which, now = today) {
    if (which === 'summary') {
        const s = summarySheet(data, today, now);
        if (!s) return null;
        const head = [s.title, s.center, s.date].filter(Boolean);
        if (s.note) return { subject: s.title, text: [...head, '', s.note].join('\n') };
        const list = (/** @type {readonly Line[]} */ items, /** @type {string | undefined} */ none) => (items.length ? items.map((i) => `- ${i.text}`) : [none]);
        const body = [
            ...(s.dayNote ? ['', s.dayNote] : []),
            '',
            `${s.outHead}: ${s.out}`,
            '',
            `${s.coversHead}:`,
            // Past the note, the summary has every part (a note-only one is loading, closed or not plannable): its covers,
            ...list(/** @type {Line[]} */ (s.covers), s.noCovers),
            '',
            `${s.underHead}:`,
            // its rooms under,
            ...list(/** @type {Line[]} */ (s.under), s.noUnder),
            // and every room (both casts on this line).
            ...(/** @type {SheetRoom[]} */ (s.rooms).length ? ['', `${s.roomsHead}:`, .../** @type {SheetRoom[]} */ (s.rooms).map((r) => `- ${r.name} (${r.needs}): ${r.today}`)] : [])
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
