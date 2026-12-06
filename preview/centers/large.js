/**
 * A large center over two buildings (D95), and Kvell's scale test: 60 rooms (North and South, the
 * building as a prefix on each room's name), 140 teachers. Two teachers in every room; four floats
 * whose usual week covers the Infant rooms' lunches, six floats on shift, and ten substitutes on
 * the staff list with no usual week (TEACH-50). Kvell's own email address is set, so Time off shows
 * where to forward (LEAVE-61).
 *
 * Fridays close at 3:30 and South Pre-K 7 closes at 12:30 every Wednesday: two special days that
 * repeat weekly (R23) from two weeks before the demo week to thirteen weeks after, the Friday one
 * with one Friday taken off it (D51). Every name is invented.
 */
import { DEMO_DATE } from '../syntheticCenter.js';
import { staffBuilder, centerData, addDays, mondayOf, id, plus } from './people.js';

const AGE_GROUPS = [
    { id: 'ag-inf', name: 'Infants', childrenPerTeacher: 4, napChildrenPerTeacher: 4, rooms: 4, children: 8, nap: ['12:00', '14:00'] },
    { id: 'ag-tod', name: 'Toddlers', childrenPerTeacher: 6, napChildrenPerTeacher: 12, rooms: 6, children: 12, nap: ['12:30', '14:30'] },
    { id: 'ag-two', name: 'Twos', childrenPerTeacher: 8, napChildrenPerTeacher: 16, rooms: 6, children: 16, nap: ['12:30', '14:30'] },
    { id: 'ag-thr', name: 'Threes', childrenPerTeacher: 10, napChildrenPerTeacher: 20, rooms: 7, children: 20, nap: ['13:00', '14:30'] },
    { id: 'ag-pre', name: 'Pre-K', childrenPerTeacher: 12, napChildrenPerTeacher: 24, rooms: 7, children: 24, nap: ['13:00', '14:30'] }
];
const BUILDINGS = ['North', 'South'];
const MON_TO_THU = [1, 2, 3, 4];
const FRIDAY_CLOSE = '15:30';
const WEDNESDAY_ROOM = 'South Pre-K 7';
const WEDNESDAY_CLOSE = '12:30';

export function largeExampleCenter(day = DEMO_DATE) {
    const ageGroups = AGE_GROUPS.map(({ id: groupId, name, childrenPerTeacher, napChildrenPerTeacher }) => ({ id: groupId, name, childrenPerTeacher, napChildrenPerTeacher }));
    const rooms = [];
    const { teachers, usualBlocks, person, block } = staffBuilder(260);
    const infantRooms = [];

    for (const building of BUILDINGS) {
        for (const group of AGE_GROUPS) {
            for (let n = 1; n <= group.rooms; n++) {
                const roomId = id('room', rooms.length + 1);
                const name = `${building} ${group.name} ${n}`;
                rooms.push({ id: roomId, name, displayOrder: rooms.length + 1, active: true, childCount: group.children,
                    napStart: group.nap[0], napEnd: group.nap[1], ageGroupIds: [group.id] });
                const wednesdayShort = name === WEDNESDAY_ROOM;
                if (group.id === 'ag-inf') infantRooms.push(roomId);
                ['lead', 'assistant'].forEach((role, k) => {
                    const t = person(role, { qualifiedLead: role === 'lead' || n % 3 === 0 });
                    // Fridays end at 3:30. South Pre-K 7's teachers leave the room at 12:30 on
                    // Wednesdays and are on shift after, free to cover.
                    block(t, 'room', '07:30', '17:30', { roomId, days: wednesdayShort ? [1, 2, 4] : MON_TO_THU });
                    block(t, 'room', '07:30', FRIDAY_CLOSE, { roomId, days: [5] });
                    if (wednesdayShort) {
                        block(t, 'room', '07:30', WEDNESDAY_CLOSE, { roomId, days: [3] });
                        block(t, 'onShift', WEDNESDAY_CLOSE, '17:30', { days: [3] });
                    }
                    if (group.id === 'ag-inf') {
                        // Infants need both teachers all day, so a float covers each one's break:
                        // 11:00 to 12:00 in one room, 12:00 to 1:00 in the next.
                        const start = plus(infantRooms.length % 2 === 1 ? '11:00' : '12:00', k * 30);
                        block(t, 'break', start, plus(start, 30));
                    } else {
                        // Everyone else takes a break during nap, one at a time.
                        const start = plus(group.nap[0], k * 30);
                        block(t, 'break', start, plus(start, 30));
                    }
                });
            }
        }
    }
    // Four floats each cover two Infant rooms' lunches.
    for (let f = 0; f < 4; f++) {
        const t = person('float', { qualifiedLead: true });
        block(t, 'onShift', '07:30', '17:30', { days: MON_TO_THU });
        block(t, 'onShift', '07:30', FRIDAY_CLOSE, { days: [5] });
        block(t, 'room', '11:00', '12:00', { roomId: infantRooms[f * 2] });
        block(t, 'room', '12:00', '13:00', { roomId: infantRooms[f * 2 + 1] });
        block(t, 'break', '13:00', '13:30');
    }
    for (let f = 0; f < 6; f++) {
        const t = person('float', { qualifiedLead: f < 3 });
        block(t, 'onShift', '07:30', '17:30', { days: MON_TO_THU });
        block(t, 'onShift', '07:30', FRIDAY_CLOSE, { days: [5] });
        block(t, 'break', plus('11:30', f * 15), plus('12:00', f * 15));
    }
    // Substitutes: on the list, no usual week; they come in when called and are placed as covers.
    for (let s = 0; s < 10; s++) person('substitute', { qualifiedLead: false });

    const specialDays = [];
    const monday = mondayOf(day);
    const southPreK7 = rooms.find((r) => r.name === WEDNESDAY_ROOM).id;
    const weeks = (weekday) => [addDays(monday, -14 + weekday - 1), addDays(monday, 13 * 7 + weekday - 1)];
    const [firstWednesday, lastWednesday] = weeks(3);
    const [firstFriday, lastFriday] = weeks(5);
    specialDays.push({ id: 'sd-w', date: firstWednesday, repeatUntil: lastWednesday, skippedDates: [], label: `${WEDNESDAY_ROOM} half day`, closeTime: WEDNESDAY_CLOSE, roomIds: [southPreK7] });
    // Five weeks on, a Friday is a full day after all: taken off the repeat, the rest stays.
    specialDays.push({ id: 'sd-f', date: firstFriday, repeatUntil: lastFriday, skippedDates: [addDays(monday, 7 * 7 + 4)], label: 'Friday early close', closeTime: FRIDAY_CLOSE, roomIds: [] });

    // The demo day: four teachers out, two substitutes called in to cover.
    const t = (n) => id('t', n);
    const absences = [
        { id: 'ab-01', teacherId: t(3), date: day, start: null, end: null, reason: 'Sick' },
        { id: 'ab-02', teacherId: t(40), date: day, start: null, end: null, reason: 'Sick' },
        { id: 'ab-03', teacherId: t(77), date: day, start: '13:00', end: '17:30', reason: 'Appointment' },
        { id: 'ab-04', teacherId: t(102), date: day, start: null, end: null, reason: 'Family' }
    ];
    const roomOf = (teacherId) => usualBlocks.find((b) => b.teacherId === teacherId && b.kind === 'room').roomId;
    const covers = [
        { id: 'cv-01', teacherId: t(131), roomId: roomOf(t(3)), date: day, start: '07:30', end: '17:30' },
        { id: 'cv-02', teacherId: t(132), roomId: roomOf(t(40)), date: day, start: '07:30', end: '17:30' }
    ];

    return centerData({
        center: { name: 'Large Center (synthetic)', openTime: '07:30', closeTime: '17:30', openWeekdays: [1, 2, 3, 4, 5], specialDays,
            kvellEmail: 'kvell-requests@large-center.invalid' },
        ageGroups,
        rooms,
        teachers,
        usualBlocks,
        absences,
        covers
    });
}
