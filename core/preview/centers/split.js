/**
 * A split-shift center (D95), open 7:00 to 6:00. Each busy room has an opener (7:00 to 3:00), a
 * closer (10:00 to 6:00) and a teacher on a split shift (7:00 to 11:00, then 2:00 to 6:00, with the
 * middle of the day off; the Infants one is out all day on the demo day, and on Mondays everyone else can
 * be called in only for some of that day, so nobody can take it whole). Two of the split-shift teachers work in one room in the morning and
 * another in the afternoon. Twos and Threes share one mixed-age room (the stricter ratio wins, D40).
 * The Early Room opens at 6:30 and the Late Room stays until 6:30 PM, each on its own hours (R24),
 * so Kvell judges their ratio then like any other open time.
 * Every name is invented.
 */
import { DEMO_DATE } from '../syntheticCenter.js';
import { staffBuilder, centerData } from './people.js';

export function splitExampleCenter(day = DEMO_DATE) {
    const ageGroups = [
        { id: 'ag-inf', name: 'Infants', childrenPerTeacher: 4, napChildrenPerTeacher: 4 },
        { id: 'ag-tod', name: 'Toddlers', childrenPerTeacher: 6, napChildrenPerTeacher: 12 },
        { id: 'ag-two', name: 'Twos', childrenPerTeacher: 8, napChildrenPerTeacher: 16 },
        { id: 'ag-thr', name: 'Threes', childrenPerTeacher: 10, napChildrenPerTeacher: 20 },
        { id: 'ag-pre', name: 'Pre-K', childrenPerTeacher: 12, napChildrenPerTeacher: 24 }
    ];
    const room = (n, name, groups, childCount, hours = {}) => ({
        id: `room-0${n}`, name, displayOrder: n, active: true, childCount, napStart: '12:30', napEnd: '14:30', ageGroupIds: groups, ...hours
    });
    const rooms = [
        room(1, 'Infants', ['ag-inf'], 8),
        room(2, 'Toddlers', ['ag-tod'], 12),
        room(3, 'Twos and Threes', ['ag-two', 'ag-thr'], 14),
        room(4, 'Pre-K', ['ag-pre'], 20),
        // Their own hours (R24): a blank time is the center's.
        room(5, 'Early Room', ['ag-thr'], 10, { openTime: '06:30' }),
        room(6, 'Late Room', ['ag-thr'], 10, { closeTime: '18:30' })
    ];
    const { teachers, usualBlocks, person, block } = staffBuilder(130);
    const inRoom = (t, n, start, end) => block(t, 'room', start, end, { roomId: `room-0${n}` });
    const named = {};

    // The four busy rooms: opener, closer, split shift. Breaks fall while three are in the room.
    for (const n of [1, 2, 3, 4]) {
        const opener = person('lead');
        inRoom(opener, n, '07:00', '15:00');
        block(opener, 'break', '10:30', '11:00');
        const closer = person('lead');
        inRoom(closer, n, '10:00', '18:00');
        block(closer, 'break', '14:30', '15:00');
        named[`opener${n}`] = opener;
        named[`closer${n}`] = closer;
    }
    // Split shifts. In Infants and Twos and Threes one teacher does both halves in the same room;
    // Toddlers and Pre-K swap two teachers between them, so each is in two rooms in one day.
    for (const n of [1, 3]) {
        const t = person('assistant');
        inRoom(t, n, '07:00', '11:00');
        inRoom(t, n, '14:00', '18:00');
        named[`split${n}`] = t;
    }
    named.twoRooms = person('assistant');
    inRoom(named.twoRooms, 2, '07:00', '11:00');
    inRoom(named.twoRooms, 4, '14:00', '18:00');
    const other = person('assistant');
    inRoom(other, 4, '07:00', '11:00');
    inRoom(other, 2, '14:00', '18:00');
    named.other = other;

    // The Early Room from 6:30 and the Late Room until 6:30 PM.
    const early1 = person('lead');
    inRoom(early1, 5, '06:30', '15:00');
    block(early1, 'break', '10:30', '11:00');
    const early2 = person('assistant');
    inRoom(early2, 5, '10:00', '18:00');
    block(early2, 'break', '14:30', '15:00');
    const late1 = person('lead');
    inRoom(late1, 6, '07:00', '15:00');
    block(late1, 'break', '10:30', '11:00');
    const late2 = person('assistant');
    inRoom(late2, 6, '10:00', '18:30');
    block(late2, 'break', '14:30', '15:00');

    // A float, on shift through the middle of the day.
    const float = person('float', { qualifiedLead: true });
    block(float, 'onShift', '09:00', '17:00');
    block(float, 'break', '12:00', '12:30');

    // On Mondays everyone said when they can be called in (R37): their own hours, the split-shift
    // teachers one half of their day. So nobody can take the Infants split-shift teacher's whole day,
    // and their stand-in is shift by shift (R40): the morning's, then the afternoon's.
    const monday = { days: [1] };
    for (const n of [1, 2, 3, 4]) {
        block(named[`opener${n}`], 'available', '07:00', '15:00', monday);
        block(named[`closer${n}`], 'available', '10:00', '18:00', monday);
    }
    block(named.split3, 'available', '07:00', '11:00', monday);
    block(named.twoRooms, 'available', '07:00', '11:00', monday);
    block(named.other, 'available', '14:00', '18:00', monday);
    block(early1, 'available', '06:30', '15:00', monday);
    block(early2, 'available', '10:00', '18:00', monday);
    block(late1, 'available', '07:00', '15:00', monday);
    block(late2, 'available', '10:00', '18:30', monday);
    block(float, 'available', '09:00', '17:00', monday);

    // The demo day: the Pre-K closer is out all day, and the float covers the afternoon. The Infants
    // split-shift teacher is out all day too; nobody can take their whole day, so it is shift by shift (R40).
    const absences = [
        { id: 'ab-01', teacherId: named.closer4, date: day, start: null, end: null, reason: 'Sick' },
        { id: 'ab-02', teacherId: named.split1, date: day, start: null, end: null, reason: 'Sick' }
    ];
    const covers = [{ id: 'cv-01', teacherId: float, roomId: 'room-04', date: day, start: '12:30', end: '17:00' }];

    return centerData({
        center: { name: 'Split-Shift Center (synthetic)', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5] },
        ageGroups,
        rooms,
        teachers,
        usualBlocks,
        absences,
        covers
    });
}
