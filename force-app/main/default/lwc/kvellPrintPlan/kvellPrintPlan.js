import { LightningElement, api } from 'lwc';
import { planDay, toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';
import { NO_NAME, spoken } from 'c/kvellGrid';

const STEP = 5;
const byName = new Intl.Collator('en', { numeric: true }).compare;

function toClock(minutes) {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** What a room needs through its day, as a decision needs it: "Needs 2", "Needs 1 to 2", "Needs ?". */
function needsOf(planned, words) {
    if (planned.required.some((r) => r.need === null)) return 'Needs ?';
    const values = [...new Set(planned.required.map((r) => r.need).filter((n) => n > 0))];
    if (!values.length) return `Needs no ${word('teachers', words)}`;
    const min = Math.min(...values);
    const max = Math.max(...values);
    return min === max ? `Needs ${max}` : `Needs ${min} to ${max}`;
}

/**
 * Today's plan on paper (D43): the date, then each room in display order on its own page, with what
 * it needs, its coverage as stretches of the same staffing with their counts ("2 of 2", "1 under")
 * and who is in it, and the covers placed in it. Time runs down the left of each room's table and
 * the room is named at the top (D69). Never an absence reason or a request's text (D25, ACCESS-7):
 * it reads only the rules' plan and names, which hold neither.
 *
 * Inputs: `data` (the rules input with its optional `range`), `today`.
 */
export default class KvellPrintPlan extends LightningElement {
    @api data;
    @api today;

    get view() {
        const { data, today } = this;
        if (!data || !today) return null;
        const words = data.words;
        const w = (k) => word(k, words);
        const date = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
            .format(new Date(`${today}T00:00:00Z`));
        const center = data.center?.name?.trim() || '';
        const base = { date, center, heading: center ? `${center} · ${date}` : date, rooms: [], note: '' };
        if (data.range && (today < data.range.from || today > data.range.to)) return { ...base, note: "Today's records aren't loaded yet." };
        const plan = planDay(data, today);
        if (plan.closed) return { ...base, note: `${Word('closedDay', words)} today.` };
        const roomsById = new Map((data.rooms ?? []).map((r) => [r.id, r]));
        const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
        const roomName = (id) => roomsById.get(id)?.name?.trim() || NO_NAME;
        const teacherName = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
        // planDay only lists rooms from the data, so every room has its record.
        const rooms = [...plan.rooms]
            .sort((a, b) => (roomsById.get(a.roomId).displayOrder ?? 0) - (roomsById.get(b.roomId).displayOrder ?? 0) || byName(roomName(a.roomId), roomName(b.roomId)))
            .map((planned) => {
                const room = { id: planned.roomId, name: roomName(planned.roomId), needs: 'Closed today', hours: '', rows: [], hasRows: false, covers: [], hasCovers: false };
                if (!planned.hours) return room;
                const inRoom = plan.teachers.flatMap((t) =>
                    t.segments.filter((s) => s.place === 'room' && s.roomId === planned.roomId).map((s) => ({ ...s, teacherId: t.teacherId })));
                const covers = inRoom.filter((s) => s.coverId);
                const rows = stretches(planned, inRoom, w, teacherName);
                return {
                    ...room,
                    needs: needsOf(planned, words),
                    hours: `open ${spoken(planned.hours.open, planned.hours.close)}`,
                    rows,
                    hasRows: rows.length > 0,
                    // In time order, then by name.
                    covers: covers
                        .sort((a, b) => toMinutes(a.start) - toMinutes(b.start) || byName(teacherName(a.teacherId), teacherName(b.teacherId)))
                        .map((s) => ({ key: `${s.coverId}-${s.start}`, text: `${teacherName(s.teacherId)}, ${spoken(s.start, s.end)}` })),
                    hasCovers: covers.length > 0
                };
            });
        return { ...base, rooms, note: rooms.length ? '' : `No ${w('rooms')} to plan.` };
    }

    get whoHead() {
        return Word('teachers', this.data?.words);
    }

    get coversHead() {
        return `${Word('cover', this.data?.words)} placed`;
    }
}

/** The room's open hours as stretches where the need, the count, the lead and the people stay the same. */
function stretches(planned, inRoom, w, teacherName) {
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
    at(planned.noLead, (i) => (noLead[i] = true));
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
        else parts.push(`${h} of ${n}`);
        const under = n !== null && h < n;
        if (under) parts.push(`${n - h} ${w('under')}`);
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
