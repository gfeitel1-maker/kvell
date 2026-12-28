/**
 * One person with two jobs (docs/engineering/access-one-person.md): a preschool and an after-school department of one made-up
 * center, with three people joined. The after-school plan takes them at times the preschool also shows, so the preschool's screens say
 * "Not available" (R61, SHOW-820). Never offered in the picker, and left out of the trial: ?center=joined opens the
 * preschool as Lee, who opens nothing else; ?center=joined-both as Dana, who opens both, with everyone's times to be worked out
 * again, so she is told they may have changed (SHOW-823). Every name is invented.
 */
import { takenFrom } from 'c/kvellRules';
import { addDays, mondayOf, staffBuilder, centerData } from './people.js';

const ZONE = 'America/New_York';
const OPEN = { openTime: '08:30', closeTime: '16:00' };

/** Who a key opens this center as, or null when it names another center. */
export function joinedPerson(key) {
    return { joined: 'lee', 'joined-both': 'dana' }[key] ?? null;
}

/** The preschool, around the week of `day`: a room of each age, open 8:30 AM to 4:00 PM. */
function preschool(day) {
    const monday = mondayOf(day);
    const names = ['Infants', 'Toddlers', 'Twos', 'Threes', 'Fours'];
    const ageGroups = names.map((name, i) => ({ id: `ag-${i}`, name, childrenPerTeacher: [4, 5, 6, 8, 10][i] }));
    const rooms = names.map((name, i) => ({ id: `room-${i}`, name: `${name} 1`, displayOrder: i + 1, active: true, childCount: [4, 5, 12, 8, 10][i], ageGroupIds: [`ag-${i}`] }));
    const { teachers, usualBlocks, person, block } = staffBuilder();
    const add = (name, role) => person(role, { name, email: `${name.toLowerCase().replace(/ /g, '.')}@example.invalid`, mobile: '555-0142' });
    const inRoom = (t, i, end = '16:00', days = [1, 2, 3, 4, 5]) => block(t, 'room', OPEN.openTime, end, { roomId: `room-${i}`, days });
    const ana = add('Ana Fernsby', 'lead');
    inRoom(ana, 2, '16:00', [1, 2, 4]);
    inRoom(ana, 2, '13:00', [3]);
    const bea = add('Bea Cardew', 'lead');
    inRoom(bea, 4, '16:00', [1, 4, 5]);
    inRoom(bea, 4, '13:00', [2, 3]);
    const carmen = add('Carmen Reedwell', 'assistant');
    inRoom(carmen, 0, '16:00', [1, 2, 4, 5]);
    inRoom(add('Della Ostrow', 'lead'), 1);
    inRoom(add('Hana Birchall', 'lead'), 3);
    const jo = add('Jo Halloway', 'assistant');
    inRoom(jo, 2);
    inRoom(add('Mara Tillow', 'lead'), 0);
    const nell = add('Nell Ashgrove', 'assistant');
    block(nell, 'room', '13:00', '16:00', { roomId: 'room-4', days: [2, 3] });
    inRoom(add('Rosa Linwick', 'assistant'), 2, '16:00', [5]);
    const ines = add('Ines Calloway', 'substitute');
    block(ines, 'available', '08:30', '13:00', { days: [3] });
    const omar = add('Omar Tansley', 'substitute');
    block(omar, 'available', '16:30', '17:30', { days: [3] });
    const absences = [{ id: 'abs-jo', teacherId: jo, date: addDays(monday, 2), start: null, end: null, reason: 'Planned leave' },
        // Out for the only hours Omar gave that day, so what he gave holds none of Jo's (SHOW-821).
        { id: 'abs-omar', teacherId: omar, date: addDays(monday, 2), start: '16:30', end: '17:30', reason: 'Appointment' }];
    // In Twos 1 on Thursday, when the after-school plan has her too: this cover fills nothing.
    const covers = [{ id: 'cover-bea', teacherId: bea, roomId: 'room-2', date: addDays(monday, 3), start: '14:00', end: '15:00' }];
    const center = { ...OPEN, id: 'early', name: 'Preschool', openWeekdays: [1, 2, 3, 4, 5], timeZone: ZONE, payrollHours: true, payPeriod: 'weekly', payPeriodFrom: monday };
    return { data: centerData({ center, ageGroups, rooms, teachers, usualBlocks, absences, covers }), ana, bea, carmen };
}

/** The after-school department, which plans the same three people. */
function afterSchool() {
    const ageGroups = [{ id: 'after-ag', name: 'Mixed ages', childrenPerTeacher: 10 }];
    const rooms = [{ id: 'after-room', name: 'Acorns', displayOrder: 1, active: true, childCount: 10, ageGroupIds: ['after-ag'] }];
    const usualBlocks = [];
    const teachers = ['Ana Fernsby', 'Bea Cardew', 'Carmen Reedwell'].map((name, i) => ({ id: `after-${i}`, name, role: 'assistant', active: true, email: `${name.toLowerCase().replace(' ', '.')}@example.invalid` }));
    const takes = (i, weekday, start, end) => usualBlocks.push({ id: `after-b${usualBlocks.length}`, teacherId: `after-${i}`, kind: 'room', roomId: 'after-room', weekday, start, end });
    takes(0, 2, '13:00', '16:00');
    takes(0, 3, '13:00', '16:00');
    takes(0, 5, '08:30', '16:00');
    takes(1, 2, '13:00', '16:00');
    takes(1, 3, '13:00', '16:00');
    takes(1, 4, '14:00', '15:00');
    takes(2, 3, '08:30', '16:00');
    return centerData({ center: { ...OPEN, id: 'after', name: 'After school', openWeekdays: [1, 2, 3, 4, 5], timeZone: ZONE }, ageGroups, rooms, teachers, usualBlocks });
}

/** { data (the departments, as exampleLocations gives them), access, joined, users, emails } for the day shown. Asks the rules when each is taken, so they must be ready. */
export function joinedCenter(day, now, key = 'joined') {
    const early = preschool(day);
    const after = afterSchool();
    const from = addDays(mondayOf(day), -28);
    const letIn = (User, Part) => ({ Id: `${User}-${Part}`, User, Part, From: from, To: null });
    const jobs = [[early.ana, 'after-0'], [early.bea, 'after-1'], [early.carmen, 'after-2']];
    const At = new Date(now - 7 * 86400000).toISOString();
    const row = (Person, Job, data, more = {}) => {
        // The rules give one answer for each person asked about.
        const [{ teacherId, ...Taken }] = takenFrom(data, [Job], from);
        return { Person, Job: teacherId, By: 'dana', At, Number: String(1 + Number(Person.slice(1))), Taken, ...more };
    };
    const again = key === 'joined-both' ? { Redo: day } : {};
    return {
        users: { lee: 'Lee Example', dana: 'Dana Example' },
        emails: {},
        data: [{ id: 'early', data: early.data }, { id: 'after', data: after }],
        joined: jobs.flatMap(([here, there], i) => [row(`p${i}`, here, early.data, again), row(`p${i}`, there, after, again)]),
        access: {
            zone: ZONE,
            parts: [{ Id: 'maple', Under: null, Name: 'Maple Community Center' }, { Id: 'early', Under: 'maple' }, { Id: 'after', Under: 'maple' }],
            users: [{ Id: 'lee', Person: 'lee' }, { Id: 'dana', Person: 'dana', Super: true }],
            positions: [],
            letIns: [letIn('lee', 'early'), letIn('dana', 'early'), letIn('dana', 'after')],
            requests: [],
            record: []
        }
    };
}
