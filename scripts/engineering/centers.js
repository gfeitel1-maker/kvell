/**
 * Made-up centers of a chosen size for the engine's benchmark (bench.js) and invariant tests
 * (invariants.test.js), so both measure and check the same kind of center. Every name is invented;
 * nothing here is random.
 */
import { addDays } from 'c/kvellDateTime';

export const MONTH = { from: '2026-12-01', to: '2026-12-31' };
export const WEEKDAYS = [1, 2, 3, 4, 5];

/** HH:MM plus minutes. */
const plus = (time, minutes) => {
    const [h, m] = time.split(':').map(Number);
    const t = h * 60 + m + minutes;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/**
 * A center of `rooms` rooms and `staff` people: as many per room as fit evenly, the rest floats; each
 * works 7:30 to 5:30 with a staggered 30-minute break; on every open day of December a few are out and a
 * float covers one of them.
 */
export function sizedCenter(rooms, staff) {
    const perRoom = Math.max(1, Math.floor(staff / rooms));
    const teachers = [];
    const usualBlocks = [];
    const roomList = [];
    let b = 0;
    const add = (teacherId, kind, start, end, roomId) => {
        for (const weekday of WEEKDAYS) usualBlocks.push({ id: `ub-${++b}`, teacherId, kind, roomId, weekday, start, end });
    };
    for (let r = 1; r <= rooms; r++) {
        const roomId = `room-${r}`;
        roomList.push({ id: roomId, name: `Room ${r}`, displayOrder: r, active: true, childCount: 10, ageGroupIds: ['ag'] });
        for (let k = 0; k < perRoom && teachers.length < staff; k++) {
            const id = `t-${teachers.length + 1}`;
            teachers.push({ id, name: `Teacher ${teachers.length + 1}`, role: k === 0 ? 'lead' : 'assistant', active: true, qualifiedLead: k === 0 });
            add(id, 'room', '07:30', '17:30', roomId);
            const start = plus('10:00', ((r + k * 2) % 6) * 15);
            add(id, 'break', start, plus(start, 30));
        }
    }
    const floats = [];
    while (teachers.length < staff) {
        const id = `t-${teachers.length + 1}`;
        floats.push(id);
        teachers.push({ id, name: `Teacher ${teachers.length + 1}`, role: 'float', active: true, qualifiedLead: true });
        add(id, 'onShift', '07:30', '17:30');
        add(id, 'break', '12:00', '12:30');
    }
    const absences = [];
    const covers = [];
    for (let date = MONTH.from, d = 0; date <= MONTH.to; date = addDays(date, 1), d++) {
        for (let k = 0; k < 3; k++) {
            const t = teachers[(d * 7 + k * 13) % (rooms * perRoom)];
            absences.push({ id: `ab-${d}-${k}`, teacherId: t.id, date, start: null, end: null, reason: 'Sick' });
            if (k === 0 && floats.length) {
                const roomId = usualBlocks.find((x) => x.teacherId === t.id && x.kind === 'room').roomId;
                covers.push({ id: `cv-${d}`, teacherId: floats[d % floats.length], roomId, date, start: '07:30', end: '17:30' });
            }
        }
    }
    return {
        center: { name: 'Bench center', openTime: '07:30', closeTime: '17:30', openWeekdays: WEEKDAYS, timeZone: 'America/New_York', absenceReasons: ['Sick'], specialDays: [] },
        ageGroups: [{ id: 'ag', name: 'Threes', childrenPerTeacher: 10 }],
        rooms: roomList,
        teachers,
        usualBlocks,
        absences,
        covers,
        meetings: [],
        programs: [],
        programDays: [],
        requests: [],
        messages: [],
        messageTemplates: [],
        links: { roomAgeGroups: [], specialDayRooms: [] }
    };
}
