import { LightningElement, api } from 'lwc';
import { planDay, toMinutes } from 'c/coverageRules';
import { word, Word, closedDaySentence } from 'c/kvellWords';
import { plural } from 'c/kvellRoomFacts';
import { NO_NAME, spoken, needsText, closedDayText, placesById } from 'c/kvellGrid';
import { changedRooms, daySheet, closedWhy, programsRunText, programWhere } from 'c/kvellRoundUp';

const STEP = 5;
const byName = new Intl.Collator('en', { numeric: true }).compare;

function toClock(minutes) {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Today's plan on paper (D43): the date, then each room in display order on its own page, with what
 * it needs ("Needs 2, 1 at nap", as the grid heads it), its coverage as stretches of the same
 * staffing with their counts, said as on the home ("2 of 2", "1 of 2 (1 under)")
 * and who is in it, a cover marked "(cover)" beside its name (U19: no separate list repeating them).
 * Time runs down the left of each room's table, the room is named at the top as a heading and each
 * table is captioned with its room and date (D69). Titled "Daily plan · Monday, December 7". Never an absence reason or a request's text (D25, ACCESS-7):
 * it reads only the rules' plan and names, which hold neither.
 *
 * What prints (SETUP-75, SETUP-76): `which` is 'all' (every room, the default), 'changed' (only the
 * rooms whose day differs from the usual one, said under the title: "Only rooms with changes or
 * covers: 4 of 30 rooms") or 'summary' (the whole day on one page, `sheet`).
 *
 * Inputs: `data` (the rules input with its optional `range`), `today`, `which`.
 */
export default class KvellPrintPlan extends LightningElement {
    @api data;
    @api today;
    @api which = 'all';

    get isSummary() {
        return this.which === 'summary';
    }

    /** SETUP-76: the day on one page: who is out, the covers, the rooms under, then every room in a line. */
    get sheet() {
        const { data, today } = this;
        if (!this.isSummary || !data || !today) return null;
        const words = data.words;
        const w = (k) => word(k, words);
        const date = longDate(today);
        const center = data.center?.name?.trim() || '';
        const base = { date, center, title: `Day summary · ${shortDate(today)}`, note: '' };
        const day = daySheet(data, today);
        if (!day) return { ...base, note: "Today's records aren't loaded yet." };
        if (day.closed) return { ...base, note: closedDayText(data, today, today) };
        return {
            ...base,
            // SHOW-123: on a closed day with a special program running, that said first.
            dayNote: day.note,
            outHead: `${Word('absent', words)} today`,
            out: day.out.length ? day.out.join(', ') : 'Nobody',
            coversHead: plural(Word('cover', words)),
            covers: day.covers,
            hasCovers: day.covers.length > 0,
            noCovers: `No ${plural(w('cover'))} placed.`,
            underHead: `${Word('rooms', words)} ${w('under')}`,
            under: day.under,
            hasUnder: day.under.length > 0,
            noUnder: `Every ${w('room')} is fully staffed.`,
            roomsHead: Word('rooms', words),
            roomHead: Word('room', words),
            caption: `Every ${w('room')}, ${date}`,
            rooms: day.rooms.map((r) => ({ ...r, className: r.problem ? 'problem' : '' })),
            hasRooms: day.rooms.length > 0
        };
    }

    get view() {
        const { data, today } = this;
        if (this.isSummary || !data || !today) return null;
        const words = data.words;
        const w = (k) => word(k, words);
        const date = longDate(today);
        const center = data.center?.name?.trim() || '';
        const base = { date, center, title: `Daily plan · ${shortDate(today)}`, heading: center ? `${center} · ${date}` : date, rooms: [], note: '', scope: '', dayNote: '' };
        if (data.range && (today < data.range.from || today > data.range.to)) return { ...base, note: "Today's records aren't loaded yet." };
        const plan = planDay(data, today);
        if (plan.closed && !plan.programsOnly) return { ...base, note: closedDayText(data, today, today) };
        // SHOW-123: a closed day with a special program running prints only the programs, said under the title.
        const dayNote = plan.programsOnly ? `${closedDaySentence(shortDate(today), words, closedWhy(data, today))} ${programsRunText(data, plan)}` : '';
        const roomsById = placesById(data); // rooms, and special programs after them (R27)
        const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
        const roomName = (id) => roomsById.get(id)?.name?.trim() || NO_NAME;
        const teacherName = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
        // Only the rooms whose day changed (SETUP-75), when that is what was chosen.
        const only = this.which === 'changed' ? new Set(changedRooms(data, today)) : null;
        // D74: no lead is printed only while the center's lead check is on (SHOW-91).
        const leadCheck = data.center?.leadRequired === true;
        // planDay only lists rooms from the data, so every room has its record.
        const rooms = [...plan.rooms]
            .filter((planned) => !only || only.has(planned.roomId))
            .sort((a, b) => (roomsById.get(a.roomId).displayOrder ?? 0) - (roomsById.get(b.roomId).displayOrder ?? 0) || byName(roomName(a.roomId), roomName(b.roomId)))
            .map((planned) => {
                const name = roomName(planned.roomId);
                const room = { id: planned.roomId, name, headingId: `room-${planned.roomId}`, caption: `${name}, ${date}`, needs: 'Closed today', hours: '', rows: [], hasRows: false };
                if (!planned.hours) return room;
                const inRoom = plan.teachers.flatMap((t) =>
                    t.segments.filter((s) => s.place === 'room' && s.roomId === planned.roomId).map((s) => ({ ...s, teacherId: t.teacherId })));
                const rows = stretches(planned, inRoom, w, teacherName, leadCheck);
                // SHOW-123: a special program is its own page like a room, saying what it is and where.
                const program = planned.kind === 'program';
                const where = program ? programWhere(data, planned.programId) : '';
                return {
                    ...room,
                    what: program ? `${Word('program', words)}${where ? ` ${where}` : ''}` : '',
                    needs: needsText(planned, words, roomsById.get(planned.roomId)),
                    hours: program ? spoken(planned.hours.open, planned.hours.close) : `open ${spoken(planned.hours.open, planned.hours.close)}`,
                    rows,
                    hasRows: rows.length > 0
                };
            });
        if (only) {
            const scope = `Only ${w('rooms')} with changes or ${plural(w('cover'))}`;
            // Out of how many, rooms and special programs each named (SHOW-123): "4 of 30 rooms and 1 special program".
            const programs = plan.rooms.filter((r) => r.kind === 'program').length;
            const roomCount = plan.rooms.length - programs;
            const of = [roomCount && `${roomCount} ${w(roomCount === 1 ? 'room' : 'rooms')}`, programs && `${programs} ${w(programs === 1 ? 'program' : 'programs')}`].filter(Boolean).join(' and ') || `0 ${w('rooms')}`;
            return { ...base, rooms, dayNote, scope: `${scope}: ${rooms.length} of ${of}`, note: rooms.length ? '' : `No ${w('rooms')} with changes or ${plural(w('cover'))} today.` };
        }
        return { ...base, rooms, dayNote, note: rooms.length ? '' : `No ${w('rooms')} to plan.` };
    }

    get whoHead() {
        return Word('teachers', this.data?.words);
    }
}

function longDate(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

function shortDate(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** The room's open hours as stretches where the need, the count, the lead and the people stay the same. */
function stretches(planned, inRoom, w, teacherName, leadCheck) {
    const open = toMinutes(planned.hours.open);
    const slots = (toMinutes(planned.hours.close) - open) / STEP;
    const at = (list, fn) => {
        for (const s of list) {
            const from = Math.max(0, (toMinutes(s.start) - open) / STEP);
            const to = Math.min(slots, (toMinutes(s.end) - open) / STEP);
            for (let i = from; i < to; i++) fn(i, s);
        }
    };
    const need = Array(slots).fill(0);
    const have = Array(slots).fill(0);
    const noLead = Array(slots).fill(false);
    const people = Array.from({ length: slots }, () => new Map());
    at(planned.required, (i, s) => (need[i] = s.need));
    at(planned.staffing, (i, s) => (have[i] = s.have));
    if (leadCheck) at(planned.noLead, (i) => (noLead[i] = true));
    at(inRoom, (i, s) => people[i].set(s.teacherId, Boolean(s.coverId) || people[i].get(s.teacherId) === true));
    const key = (i) => `${need[i]}|${have[i]}|${noLead[i]}|${[...people[i]].map(([id, c]) => `${id}:${c}`).sort().join(',')}`;
    const rows = [];
    for (let i = 0; i < slots; ) {
        let j = i;
        while (j < slots && key(j) === key(i)) j++;
        const n = need[i];
        const h = have[i];
        const parts = [];
        if (n === null) parts.push(`${h} of ?`, "need can't be worked out");
        else if (n === 0 && h === 0) parts.push('Nobody needed');
        else if (h < n) parts.push(`${h} of ${n} (${n - h} ${w('under')})`);
        else parts.push(`${h} of ${n}`);
        const under = n !== null && h < n;
        if (noLead[i]) parts.push(`no ${w('lead')}`);
        const names = [...people[i]].map(([id, covering]) => `${teacherName(id)}${covering ? ` (${w('cover')})` : ''}`).sort(byName);
        rows.push({
            key: toClock(open + i * STEP),
            time: spoken(toClock(open + i * STEP), toClock(open + j * STEP)),
            staffing: parts.join(', '),
            who: names.length ? names.join(', ') : 'Nobody',
            className: under || noLead[i] || n === null ? 'problem' : ''
        });
        i = j;
    }
    return rows;
}
