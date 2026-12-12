/**
 * A messy center (D95): the records a real center has after a year of use. Some teachers have no
 * email address; one assistant is on the list with no usual week; an inactive room (Old Annex) is
 * still named by a teacher's old Monday block; an age group (School-age) has no rooms; one teacher
 * has two room blocks that overlap on Mondays; one teacher's usual week ends next month (leaving);
 * one starts next week. Kvell shows each of these; it fixes none of them (R12). Every name is
 * invented.
 */
import { DEMO_DATE } from '../syntheticCenter.js';
import { staffBuilder, centerData, addDays, mondayOf } from './people.js';

export function messyExampleCenter(day = DEMO_DATE) {
    const monday = mondayOf(day);
    const leaving = addDays(monday, 7 * 6 - 3); // a Friday about six weeks on
    const starting = addDays(monday, 7); // next Monday
    const ageGroups = [
        { id: 'ag-tod', name: 'Toddlers', childrenPerTeacher: 6, napChildrenPerTeacher: 12 },
        { id: 'ag-two', name: 'Twos', childrenPerTeacher: 8, napChildrenPerTeacher: 16 },
        { id: 'ag-pre', name: 'Preschool', childrenPerTeacher: 10, napChildrenPerTeacher: 20 },
        { id: 'ag-sch', name: 'School-age', childrenPerTeacher: 15, napChildrenPerTeacher: null }
    ];
    const room = (n, name, group, childCount, active = true) => ({
        id: `room-0${n}`, name, displayOrder: n, active, childCount, napStart: '12:30', napEnd: '14:30', ageGroupIds: [group]
    });
    const rooms = [
        room(1, 'Toddlers A', 'ag-tod', 10),
        room(2, 'Toddlers B', 'ag-tod', 10),
        room(3, 'Twos', 'ag-two', 14),
        room(4, 'Preschool A', 'ag-pre', 22),
        room(5, 'Preschool B', 'ag-pre', 16),
        room(6, 'Old Annex', 'ag-pre', 12, false)
    ];
    const { teachers, usualBlocks, person, block } = staffBuilder(400);
    const inRoom = (t, n, start, end, options = {}) => block(t, 'room', start, end, { roomId: `room-0${n}`, ...options });

    // Two teachers in each of the five open rooms, breaks one at a time during nap.
    for (const n of [1, 2, 3, 4, 5]) {
        for (const role of ['lead', 'assistant']) {
            const t = person(role);
            // Preschool B's assistant is leaving: the usual week ends on a Friday about six weeks on.
            const until = n === 5 && role === 'assistant' ? leaving : undefined;
            inRoom(t, n, '07:30', '17:30', { until });
            const start = role === 'lead' ? '12:30' : '13:00';
            block(t, 'break', start, role === 'lead' ? '13:00' : '13:30', { until });
        }
    }
    // Preschool A has 22 children, so it needs a third teacher, who starts next week: until then
    // it is 1 under.
    const newcomer = person('assistant');
    inRoom(newcomer, 4, '07:30', '17:30', { from: starting });
    block(newcomer, 'break', '13:30', '14:00', { from: starting });
    // A float whose Monday block in Twos overlaps the one in Toddlers B: double-booked (R10).
    const float = person('float', { qualifiedLead: true });
    block(float, 'onShift', '07:30', '17:30');
    inRoom(float, 3, '09:00', '11:00', { days: [1] });
    inRoom(float, 2, '10:00', '11:30', { days: [1] });
    // Still named on Mondays in the Old Annex, made inactive last summer (R12).
    const annex = person('assistant');
    inRoom(annex, 6, '07:30', '12:30', { days: [1] });
    inRoom(annex, 5, '12:30', '17:30', { days: [1] });
    inRoom(annex, 5, '07:30', '17:30', { days: [2, 3, 4, 5] });
    // On the list, no usual week: hired, never scheduled.
    person('assistant');
    // Someone who left, inactive, with no blocks.
    person('assistant', { active: false });

    // Missing email addresses: four teachers, one of them a lead.
    for (const k of [1, 4, 7, 11]) delete teachers[k].email;

    return centerData({
        center: { name: 'Messy Center (synthetic)', openTime: '07:30', closeTime: '17:30', openWeekdays: [1, 2, 3, 4, 5] },
        ageGroups,
        rooms,
        teachers,
        usualBlocks
    });
}
