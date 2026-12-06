/**
 * A small center (D95): 6 rooms and 14 teachers. Six full-time leads, three full-time assistants,
 * part-timers who work mornings only (two of them three days a week), an afternoon assistant, and
 * one float whose usual week covers the lunches. Preschool 1's second teacher works Monday,
 * Wednesday and Friday mornings, so on Tuesday and Thursday mornings that room is 1 under: the gap
 * a small center lives with, and the expected problem the tests check. Every name is invented.
 */
import { DEMO_DATE } from '../syntheticCenter.js';
import { staffBuilder, centerData } from './people.js';

const MWF = [1, 3, 5];
const TTH = [2, 4];

export function smallExampleCenter(day = DEMO_DATE) {
    const ageGroups = [
        { id: 'ag-inf', name: 'Infants', childrenPerTeacher: 4, napChildrenPerTeacher: 4 },
        { id: 'ag-tod', name: 'Toddlers', childrenPerTeacher: 6, napChildrenPerTeacher: 12 },
        { id: 'ag-two', name: 'Twos', childrenPerTeacher: 8, napChildrenPerTeacher: 16 },
        { id: 'ag-pre', name: 'Preschool', childrenPerTeacher: 10, napChildrenPerTeacher: 20 }
    ];
    const room = (n, name, group, childCount, nap) => ({
        id: `room-0${n}`, name, displayOrder: n, active: true, childCount, napStart: nap[0], napEnd: nap[1], ageGroupIds: [group]
    });
    const rooms = [
        room(1, 'Infants', 'ag-inf', 6, ['12:00', '14:00']),
        room(2, 'Toddlers 1', 'ag-tod', 10, ['12:30', '14:30']),
        room(3, 'Toddlers 2', 'ag-tod', 9, ['12:30', '14:30']),
        room(4, 'Twos', 'ag-two', 14, ['12:30', '14:30']),
        room(5, 'Preschool 1', 'ag-pre', 12, ['12:30', '14:30']),
        room(6, 'Preschool 2', 'ag-pre', 8, ['12:30', '14:30'])
    ];
    const { teachers, usualBlocks, person, block } = staffBuilder(30);
    const inRoom = (t, n, start, end, options = {}) => block(t, 'room', start, end, { roomId: `room-0${n}`, ...options });

    // One lead in every room, 7:30 to 5:30.
    const leads = rooms.map((r, k) => {
        const t = person('lead');
        inRoom(t, k + 1, '07:30', '17:30');
        return t;
    });
    // Full-time assistants in Infants and both Toddler rooms.
    const assistants = [1, 2, 3].map((n) => {
        const t = person('assistant');
        inRoom(t, n, '07:30', '17:30');
        return t;
    });
    // The float: on shift all day, in the rooms that can't spare anyone at lunch (room time wins
    // over on-shift time where they overlap), then Preschool 1 for the afternoon.
    const float = person('float', { qualifiedLead: true });
    block(float, 'onShift', '07:30', '17:30');
    inRoom(float, 1, '11:00', '12:00');
    inRoom(float, 6, '12:00', '12:30');
    block(float, 'break', '12:30', '13:00');
    inRoom(float, 5, '13:00', '13:30');
    inRoom(float, 5, '14:30', '17:30');
    // Part-timers, mornings only: Twos has one Monday, Wednesday and Friday and another Tuesday and
    // Thursday; Preschool 1 has one Monday, Wednesday and Friday only.
    inRoom(person('assistant'), 4, '07:30', '12:30', { days: MWF });
    inRoom(person('assistant'), 4, '07:30', '12:30', { days: TTH });
    inRoom(person('assistant'), 4, '12:30', '17:30');
    inRoom(person('assistant'), 5, '07:30', '12:30', { days: MWF });

    // Breaks: Infants and Preschool 2 while the float is there; everyone else during nap, one at a time.
    block(leads[0], 'break', '11:00', '11:30');
    block(assistants[0], 'break', '11:30', '12:00');
    block(leads[5], 'break', '12:00', '12:30');
    block(leads[4], 'break', '13:00', '13:30');
    for (const t of leads.slice(1, 4)) block(t, 'break', '13:00', '13:30');
    block(assistants[1], 'break', '13:30', '14:00');
    block(assistants[2], 'break', '13:30', '14:00');

    // The demo day: the Toddlers 2 assistant is out in the morning.
    const absences = [{ id: 'ab-01', teacherId: assistants[2], date: day, start: '07:30', end: '12:00', reason: 'Appointment' }];

    return centerData({
        center: { name: 'Small Center (synthetic)', openTime: '07:30', closeTime: '17:30', openWeekdays: [1, 2, 3, 4, 5] },
        ageGroups,
        rooms,
        teachers,
        usualBlocks,
        absences
    });
}
