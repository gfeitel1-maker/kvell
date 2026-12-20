/**
 * A small center (D95, D273): 10 rooms and 25 teachers. Three infant rooms, two rooms of ones, two of
 * twos, two of threes and one pre-K, each age group with its own ratio. A lead in every room all day;
 * full-time assistants in the infant rooms, both rooms of ones, Twos 1 and Threes 1; Threes 2's
 * assistant works Monday to Thursday and a part-timer takes Fridays; Twos 2 has a morning part-timer
 * on Monday, Wednesday and Friday, another on Tuesday and Thursday, and an afternoon assistant. Two
 * floats: one covers the lunches in Infants 1 and 2, then Pre-K for the afternoon; the other, part
 * time, covers Infants 3's lunches and the Pre-K lead's break. Pre-K's second teacher works Monday,
 * Wednesday and Friday mornings, so on Tuesday and Thursday mornings that room is 1 under: the gap a
 * small center lives with, and the expected problem the tests check. Every name is invented.
 *
 * Not offered on its own since D274: the demo center (demo.js) is this school with a demo day around it, and the
 * two-week cycle (cycle.js) and the three locations' Birch (locations.js) are built on it too.
 */
import { DEMO_DATE } from '../syntheticCenter.js';
import { staffBuilder, centerData } from './people.js';

const MWF = [1, 3, 5];
const TTH = [2, 4];
const MON_THU = [1, 2, 3, 4];
const FRI = [5];

const roomId = (n) => `room-${String(n).padStart(2, '0')}`;

export function smallExampleCenter(day = DEMO_DATE) {
    const ageGroups = [
        { id: 'ag-inf', name: 'Infants', childrenPerTeacher: 4, napChildrenPerTeacher: 4 },
        { id: 'ag-one', name: 'Ones', childrenPerTeacher: 5, napChildrenPerTeacher: 10 },
        { id: 'ag-two', name: 'Twos', childrenPerTeacher: 8, napChildrenPerTeacher: 16 },
        { id: 'ag-thr', name: 'Threes', childrenPerTeacher: 10, napChildrenPerTeacher: 20 },
        { id: 'ag-prk', name: 'Pre-K', childrenPerTeacher: 12, napChildrenPerTeacher: 24 }
    ];
    const room = (n, name, group, childCount, nap) => ({
        id: roomId(n), name, displayOrder: n, active: true, childCount, napStart: nap[0], napEnd: nap[1], ageGroupIds: [group]
    });
    const INFANT_NAP = ['12:00', '14:00'];
    const NAP = ['12:30', '14:30'];
    // Every room needs 2 teachers while the children are awake; at nap the infant rooms still need 2, the rest 1.
    const rooms = [
        room(1, 'Infants 1', 'ag-inf', 8, INFANT_NAP),
        room(2, 'Infants 2', 'ag-inf', 7, INFANT_NAP),
        room(3, 'Infants 3', 'ag-inf', 6, INFANT_NAP),
        room(4, 'Ones 1', 'ag-one', 10, NAP),
        room(5, 'Ones 2', 'ag-one', 9, NAP),
        room(6, 'Twos 1', 'ag-two', 14, NAP),
        room(7, 'Twos 2', 'ag-two', 12, NAP),
        room(8, 'Threes 1', 'ag-thr', 18, NAP),
        room(9, 'Threes 2', 'ag-thr', 16, NAP),
        room(10, 'Pre-K', 'ag-prk', 20, NAP)
    ];
    const { teachers, usualBlocks, person, block } = staffBuilder(30);
    const inRoom = (t, n, start, end, options = {}) => block(t, 'room', start, end, { roomId: roomId(n), ...options });

    // One lead in every room, 7:30 to 5:30.
    const leads = rooms.map((r, k) => {
        const t = person('lead');
        inRoom(t, k + 1, '07:30', '17:30');
        return t;
    });
    // Full-time assistants in the three infant rooms, both rooms of ones, Twos 1 and Threes 1.
    const assistants = [1, 2, 3, 4, 5, 6, 8].map((n) => {
        const t = person('assistant');
        inRoom(t, n, '07:30', '17:30');
        return t;
    });
    // Threes 2: an assistant Monday to Thursday, and a part-timer who works the whole of Friday.
    const threes2 = person('assistant');
    inRoom(threes2, 9, '07:30', '17:30', { days: MON_THU });
    const threes2Friday = person('assistant');
    inRoom(threes2Friday, 9, '07:30', '17:30', { days: FRI });
    // Part-timers: Twos 2 has one Monday, Wednesday and Friday mornings, another Tuesday and Thursday
    // mornings, and an afternoon assistant; Pre-K has one Monday, Wednesday and Friday mornings only.
    inRoom(person('assistant'), 7, '07:30', '12:30', { days: MWF });
    inRoom(person('assistant'), 7, '07:30', '12:30', { days: TTH });
    inRoom(person('assistant'), 7, '12:30', '17:30');
    inRoom(person('assistant'), 10, '07:30', '12:30', { days: MWF });
    // The floats, in the rooms that can't spare anyone at lunch (room time wins over on-shift time where
    // they overlap). The first covers Infants 1 and 2, then Pre-K for the afternoon; the second, part
    // time, covers Infants 3 and the Pre-K lead's break.
    const float = person('float', { qualifiedLead: true });
    block(float, 'onShift', '09:00', '17:30');
    inRoom(float, 1, '11:00', '12:00');
    inRoom(float, 2, '12:00', '13:00');
    block(float, 'break', '13:00', '13:30');
    inRoom(float, 10, '14:30', '17:30');
    const float2 = person('float');
    block(float2, 'onShift', '10:30', '14:30');
    inRoom(float2, 3, '11:00', '12:00');
    inRoom(float2, 10, '13:00', '13:30');

    // Breaks: the infant rooms while a float is there; everyone else during nap, one at a time.
    const [inf1, inf2, inf3] = assistants;
    block(leads[0], 'break', '11:00', '11:30');
    block(inf1, 'break', '11:30', '12:00');
    block(leads[1], 'break', '12:00', '12:30');
    block(inf2, 'break', '12:30', '13:00');
    block(leads[2], 'break', '11:00', '11:30');
    block(inf3, 'break', '11:30', '12:00');
    for (const t of leads.slice(3)) block(t, 'break', '13:00', '13:30');
    for (const t of assistants.slice(3)) block(t, 'break', '13:30', '14:00');
    block(threes2, 'break', '13:30', '14:00', { days: MON_THU });
    block(threes2Friday, 'break', '13:30', '14:00', { days: FRI });

    // The demo day: the Ones 2 assistant is out in the morning.
    const absences = [{ id: 'ab-01', teacherId: assistants[4], date: day, start: '07:30', end: '12:00', reason: 'Appointment' }];

    return centerData({
        center: { name: 'Small Center (synthetic)', openTime: '07:30', closeTime: '17:30', openWeekdays: [1, 2, 3, 4, 5] },
        ageGroups,
        rooms,
        teachers,
        usualBlocks,
        absences
    });
}
