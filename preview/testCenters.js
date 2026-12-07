/**
 * Small hand-made centers for tests (and the preview), so every test starts from the same data.
 * Every name here is invented.
 */

export const MONDAY = '2026-12-07';
export const TUESDAY = '2026-12-08';
export const NEXT_MONDAY = '2026-12-14';

/** Two rooms, four teachers: a lead and an assistant in Toddlers, a float, a lead in Pre-K. */
export function smallCenter(overrides = {}) {
    const data = {
        center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [] },
        ageGroups: [
            { id: 'tod', name: 'Toddlers', childrenPerTeacher: 4, napChildrenPerTeacher: 8 },
            { id: 'pre', name: 'Pre-K', childrenPerTeacher: 10, napChildrenPerTeacher: null },
            { id: 'inf', name: 'Infants', childrenPerTeacher: 3, napChildrenPerTeacher: 3 }
        ],
        rooms: [
            { id: 'r-tod', name: 'Toddlers', displayOrder: 1, active: true, childCount: 8, napStart: '12:30', napEnd: '14:30', ageGroupIds: ['tod'] },
            { id: 'r-pre', name: 'Pre-K', displayOrder: 2, active: true, childCount: 10, ageGroupIds: ['pre'] }
        ],
        teachers: [
            { id: 't-ana', name: 'Ana Example', role: 'lead', active: true },
            { id: 't-ben', name: 'Ben Sample', role: 'assistant', active: true },
            { id: 't-cara', name: 'Cara Float', role: 'float', active: true },
            { id: 't-dov', name: 'Dov Test', role: 'lead', active: true }
        ],
        usualBlocks: [
            { id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b2', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b3', teacherId: 't-cara', kind: 'onShift', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b4', teacherId: 't-dov', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00' }
        ],
        absences: [],
        covers: []
    };
    return { ...data, ...overrides };
}

/** smallCenter with the qualified-lead check turned on (R13a; off by default, D74). */
export function leadCenter(overrides = {}) {
    const data = smallCenter(overrides);
    return { ...data, center: { ...data.center, leadRequired: true } };
}

/**
 * The awkward cases the synthetic center never has: two leads in one room, a room closed for the
 * day, a room with no age group, a double-booked teacher, a teacher covering elsewhere already, a
 * partial absence, a break, and a closed day (next Monday).
 */
export function awkwardCenter() {
    const block = (id, teacherId, kind, start, end, roomId) => ({ id, teacherId, kind, roomId, weekday: 1, start, end });
    return {
        center: { openTime: '07:30', closeTime: '17:30', openWeekdays: [1, 2, 3, 4, 5],
            specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-shut'] }, { id: 's2', date: NEXT_MONDAY, closed: true }] },
        ageGroups: [{ id: 'g', childrenPerTeacher: 4, napChildrenPerTeacher: 8 }],
        rooms: [
            { id: 'r-two', name: 'Two leads', active: true, childCount: 8, napStart: '12:00', napEnd: '13:00', ageGroupIds: ['g'] },
            { id: 'r-one', name: 'One lead', active: true, childCount: 4, ageGroupIds: ['g'] },
            { id: 'r-none', name: 'No age group', active: true, childCount: 4, ageGroupIds: [] },
            { id: 'r-shut', name: 'Closed today', active: true, childCount: 4, ageGroupIds: ['g'] }
        ],
        teachers: [
            { id: 'a', name: 'A', role: 'lead', active: true },
            { id: 'b', name: 'B', role: 'lead', active: true },
            { id: 'c', name: 'C', role: 'lead', active: true },
            { id: 'd', name: 'D', role: 'assistant', active: true },
            { id: 'e', name: 'E', role: 'float', active: true },
            { id: 'f', name: 'F', role: 'assistant', active: true }
        ],
        usualBlocks: [
            block('1', 'a', 'room', '07:30', '17:30', 'r-two'),
            block('2', 'b', 'room', '07:30', '17:30', 'r-two'),
            block('3', 'c', 'room', '07:30', '12:00', 'r-one'),
            block('4', 'c', 'room', '12:00', '17:30', 'r-two'),
            block('5', 'd', 'room', '07:30', '17:30', 'r-none'),
            block('6', 'e', 'onShift', '07:30', '17:30'),
            block('7', 'b', 'break', '10:00', '10:30'),
            block('8', 'f', 'room', '07:30', '17:30', 'r-shut')
        ],
        absences: [{ id: 'x1', teacherId: 'a', date: MONDAY, start: '09:00', end: '11:00' }],
        covers: [
            { id: 'y1', teacherId: 'e', roomId: 'r-one', date: MONDAY, start: '08:00', end: '10:00' },
            { id: 'y2', teacherId: 'd', roomId: 'r-one', date: MONDAY, start: '14:00', end: '15:00' },
            { id: 'y3', teacherId: 'd', roomId: 'r-two', date: MONDAY, start: '14:00', end: '15:00' }
        ]
    };
}

export const SATURDAY = '2026-12-12';

/**
 * smallCenter with two special programs (D106): a family gym on Saturdays in the gym, needing 2
 * staff, placed on Saturday 12 and repeating to Saturday 19; and a Monday after-school club in
 * Pre-K for 12 Pre-K children (ratio 10, so it needs 2), 3:30 PM to 6:00 PM. Nobody covers either.
 */
export function programCenter(overrides = {}) {
    return smallCenter({
        programs: [
            { id: 'p-gym', name: 'Saturday Family Gym', active: true, roomId: null, place: 'Gym', start: '09:00', end: '12:00', ageGroupId: null, childCount: null, staffNeeded: 2 },
            { id: 'p-club', name: 'After-School Club', active: true, roomId: 'r-pre', place: '', start: '15:30', end: '18:00', ageGroupId: 'pre', childCount: 12, staffNeeded: null }
        ],
        programDays: [
            { id: 'pd-gym', programId: 'p-gym', date: SATURDAY, repeatUntil: '2026-12-19', skippedDates: [], start: null, end: null },
            { id: 'pd-club', programId: 'p-club', date: MONDAY, repeatUntil: null, skippedDates: [], start: null, end: null }
        ],
        ...overrides
    });
}

/**
 * smallCenter as Time off sees it: every teacher with an address, the center's absence reasons, five
 * requests (new, unmatched, set aside, accepted, undated) and three absences. A private reason and a
 * private message are held, so a test can check no other screen shows them (LEAVE-8).
 */
export const PRIVATE_REASON = 'Private reason 7731';
export const PRIVATE_MESSAGE = 'Private message 4410: out Dec 9 1-5pm, doctor';

export function leaveCenter(overrides = {}) {
    const data = smallCenter();
    data.teachers = data.teachers.map((t) => ({ ...t, email: `${t.id.slice(2)}@center.test` }));
    data.center = { ...data.center, absenceReasons: ['Sick', 'Planned leave', '  '], specialDays: [] };
    data.requests = [
        { id: 'rq-1', teacherId: 't-ana', source: 'paste', reason: 'Sick', status: 'new', text: PRIVATE_MESSAGE, from: 'ana@center.test', startDate: '2026-12-09', endDate: null, start: '13:00', end: '17:00' },
        { id: 'rq-2', teacherId: null, source: 'upload', reason: 'Vacation', status: 'new', text: 'Trip Dec 21-23', from: 'stranger@else.test', startDate: '2026-12-21', endDate: '2026-12-23', start: null, end: null },
        { id: 'rq-3', teacherId: 't-ben', source: 'form', reason: 'Other', status: 'setAside', text: 'Jury duty', from: null, startDate: '2026-12-10', endDate: null, start: null, end: null },
        { id: 'rq-4', teacherId: 't-dov', source: 'email', reason: 'Planned leave', status: 'accepted', text: 'Away', from: 'dov@center.test', startDate: '2026-12-14', endDate: '2026-12-15', start: null, end: null },
        { id: 'rq-5', teacherId: null, source: 'paste', reason: null, status: 'new', text: 'Can I have a day off?', from: null, startDate: null, endDate: null, start: null, end: null }
    ];
    data.absences = [
        { id: 'a-1', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: PRIVATE_REASON },
        { id: 'a-2', teacherId: 't-ana', date: '2026-12-08', start: '09:00', end: '11:00', reason: 'Sick' },
        { id: 'a-3', teacherId: 't-cara', date: MONDAY, start: '13:00', end: '14:00', reason: null }
    ];
    return { ...data, ...overrides };
}
