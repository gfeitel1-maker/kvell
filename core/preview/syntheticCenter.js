/**
 * A synthetic center for trying Kvell without Salesforce (Greg, 2026-12-05): 30 rooms, three
 * teachers per room (two leads and an assistant, D75) and 5 floats. Every name is invented, and the
 * ratios are sample figures, not any state's rules.
 *
 * The same input always gives the same center: nothing here is random.
 */

export const DEMO_DATE = '2026-12-07'; // a Monday
// The demo week's Saturday and the next, when the demo center's family gym runs (D106).
export const SATURDAY = '2026-12-12';
export const NEXT_SATURDAY = '2026-12-19';

const AGE_GROUPS = [
    { id: 'ag-inf', name: 'Infants', childrenPerTeacher: 4, napChildrenPerTeacher: 4, rooms: 4, children: 8, nap: ['12:00', '14:00'] },
    { id: 'ag-tod', name: 'Toddlers', childrenPerTeacher: 6, napChildrenPerTeacher: 12, rooms: 6, children: 12, nap: ['12:30', '14:30'] },
    { id: 'ag-two', name: 'Twos', childrenPerTeacher: 8, napChildrenPerTeacher: 16, rooms: 6, children: 16, nap: ['12:30', '14:30'] },
    { id: 'ag-thr', name: 'Threes', childrenPerTeacher: 10, napChildrenPerTeacher: 20, rooms: 7, children: 20, nap: ['13:00', '14:30'] },
    { id: 'ag-pre', name: 'Pre-K', childrenPerTeacher: 12, napChildrenPerTeacher: 24, rooms: 7, children: 24, nap: ['13:00', '14:30'] }
];

export const FIRST = ['Avery', 'Blair', 'Casey', 'Dana', 'Eden', 'Finley', 'Gray', 'Harper', 'Indy', 'Jules', 'Kai', 'Lane', 'Morgan',
    'Noa', 'Oakley', 'Parker', 'Quinn', 'Reese', 'Sage', 'Tatum', 'Uri', 'Vale', 'Wren', 'Xan', 'Yael', 'Zion'];
export const LAST = ['Brookfield', 'Cedarline', 'Dovetail', 'Elmstead', 'Fernwood', 'Glenmoor', 'Hollowell', 'Ivybank', 'Juniper',
    'Kestrel', 'Larkspur', 'Meadowell', 'Northbrook', 'Oakhurst', 'Pinecrest', 'Quillfeather', 'Riverstone', 'Stillwater'];

const WEEKDAYS = [1, 2, 3, 4, 5];

function nameFor(i) {
    return `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) % LAST.length]}`;
}

/** An address that can never reach anyone (the .invalid domain is reserved). */
function emailFor(i) {
    return `${nameFor(i).toLowerCase().replace(' ', '.')}@example.invalid`;
}

/** Add minutes to an "HH:MM" time. */
function plus(time, minutes) {
    const [h, m] = time.split(':').map(Number);
    const total = h * 60 + m + minutes;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** The center with its usual weeks and nothing else: no absences, covers or special days. */
export function usualCenter() {
    const ageGroups = AGE_GROUPS.map(({ id, name, childrenPerTeacher, napChildrenPerTeacher }) => ({
        id,
        name,
        childrenPerTeacher,
        napChildrenPerTeacher
    }));
    const rooms = [];
    const teachers = [];
    const usualBlocks = [];
    let roomNumber = 0;
    let person = 0;
    let block = 0;
    const addBlock = (teacherId, kind, start, end, roomId) => {
        for (const weekday of WEEKDAYS) {
            block++;
            usualBlocks.push({ id: `ub-${String(block).padStart(4, '0')}`, teacherId, kind, roomId: kind === 'room' ? roomId : undefined, weekday, start, end });
        }
    };

    for (const group of AGE_GROUPS) {
        for (let n = 1; n <= group.rooms; n++) {
            roomNumber++;
            const roomId = `room-${String(roomNumber).padStart(2, '0')}`;
            rooms.push({
                id: roomId,
                name: `${group.name} ${n}`,
                displayOrder: roomNumber,
                active: true,
                childCount: group.children,
                napStart: group.nap[0],
                napEnd: group.nap[1],
                ageGroupIds: [group.id]
            });
            // Two leads and an assistant (D75), all 7:30 to 5:30. Breaks are staggered through the
            // late morning so only one teacher is away at a time; the first lead also has an hour of
            // planning during nap.
            const staff = ['lead', 'lead', 'assistant'];
            staff.forEach((role, k) => {
                person++;
                const teacherId = `t-${String(person).padStart(3, '0')}`;
                teachers.push({ id: teacherId, name: nameFor(person - 1), role, active: true, qualifiedLead: role === 'lead', email: emailFor(person - 1) });
                addBlock(teacherId, 'room', '07:30', '17:30', roomId);
                const breakStart = plus('10:00', ((roomNumber + k * 2) % 6) * 15); // 10:00 to 11:15 starts, clear of nap
                addBlock(teacherId, 'break', breakStart, plus(breakStart, 30));
                if (k === 0) addBlock(teacherId, 'planning', group.nap[0], plus(group.nap[0], 60));
            });
        }
    }

    for (let f = 1; f <= 5; f++) {
        person++;
        const teacherId = `t-${String(person).padStart(3, '0')}`;
        teachers.push({ id: teacherId, name: nameFor(person - 1), role: 'float', active: true, qualifiedLead: f <= 2, email: emailFor(person - 1) });
        addBlock(teacherId, 'onShift', '07:30', '17:30');
        addBlock(teacherId, 'break', plus('11:30', f * 15), plus('12:00', f * 15));
    }

    return {
        center: {
            name: 'Demo Center (synthetic)',
            openTime: '07:30',
            closeTime: '17:30',
            openWeekdays: WEEKDAYS,
            timeZone: 'America/New_York',
            absenceReasons: ['Sick', 'Planned leave', 'Appointment', 'Family', 'Training'],
            // How messages go to teachers (D29): Salesforce email, or copied by the admin; email unless a teacher prefers otherwise.
            channels: ['email', 'copy'],
            defaultChannel: 'email',
            specialDays: []
        },
        ageGroups,
        rooms,
        teachers,
        usualBlocks,
        absences: [],
        covers: [],
        programs: [],
        programDays: [],
        requests: [],
        messages: [],
        messageTemplates: [],
        links: { roomAgeGroups: [], specialDayRooms: [] }
    };
}

/**
 * The demo Monday: some teachers out, some floats placed and one room closing early. Reasons are included to prove they never reach any screen but the absences table.
 */
export function demoCenter() {
    const data = usualCenter();
    const t = (n) => `t-${String(n).padStart(3, '0')}`;
    data.absences = [
        { id: 'ab-01', teacherId: t(2), date: DEMO_DATE, start: null, end: null, reason: 'Sick' },
        { id: 'ab-02', teacherId: t(8), date: DEMO_DATE, start: null, end: null, reason: 'Planned leave' },
        { id: 'ab-03', teacherId: t(9), date: DEMO_DATE, start: '07:30', end: '12:00', reason: 'Appointment' },
        { id: 'ab-04', teacherId: t(31), date: DEMO_DATE, start: null, end: null, reason: 'Sick' },
        { id: 'ab-05', teacherId: t(46), date: DEMO_DATE, start: '13:00', end: '17:30', reason: 'Family' },
        { id: 'ab-06', teacherId: t(64), date: DEMO_DATE, start: null, end: null, reason: 'Training' },
        { id: 'ab-07', teacherId: t(65), date: DEMO_DATE, start: null, end: null, reason: 'Sick' }
    ];
    data.covers = [
        { id: 'cv-01', teacherId: t(91), roomId: 'room-01', date: DEMO_DATE, start: '07:30', end: '17:30' },
        { id: 'cv-02', teacherId: t(92), roomId: 'room-03', date: DEMO_DATE, start: '07:30', end: '12:00' },
        { id: 'cv-03', teacherId: t(93), roomId: 'room-22', date: DEMO_DATE, start: '07:30', end: '12:30' }
    ];
    data.center.specialDays = [{ id: 'sd-01', date: DEMO_DATE, label: 'Pre-K 7 field trip', closeTime: '13:00', roomIds: ['room-30'] }];
    // Special programs (D106, DATA-32): a family gym in the gym on the demo week's Saturday and the
    // next, needing 2 staff and not yet covered; and an after-school club in Pre-K 1 on the demo day
    // for 12 Pre-K children (needs 1), covered by the fourth float.
    data.programs = [
        { id: 'pg-01', name: 'Saturday Family Gym', active: true, roomId: null, place: 'Gym', start: '09:00', end: '12:00', ageGroupId: null, childCount: null, staffNeeded: 2 },
        { id: 'pg-02', name: 'After-School Club', active: true, roomId: 'room-24', place: '', start: '15:30', end: '17:30', ageGroupId: 'ag-pre', childCount: 12, staffNeeded: null }
    ];
    data.programDays = [
        { id: 'pd-01', programId: 'pg-01', date: SATURDAY, repeatUntil: NEXT_SATURDAY, skippedDates: [], start: null, end: null },
        { id: 'pd-02', programId: 'pg-02', date: DEMO_DATE, repeatUntil: null, skippedDates: [], start: null, end: null }
    ];
    data.covers.push({ id: 'cv-04', teacherId: t(94), programId: 'pg-02', date: DEMO_DATE, start: '15:30', end: '17:30' });
    // Time-off requests waiting (D65): one forwarded by email with its date read as a guess (D66),
    // one pasted (the teacher form isn't built, LEAVE-14, so no request comes from it, U22), and one
    // that changes a request already accepted (LEAVE-25 to LEAVE-27): the absences on Dec 14 to 16
    // are the accepted request's (rq-03), never the new one's, so Accept can show what moves. Each
    // reason is one of the center's own (D99), except rq-02's "Vacation", saved before that, which Time
    // off shows as the closest reason with a hint (LEAVE-71). The words are invented.
    data.requests = [
        { id: 'rq-01', teacherId: t(12), source: 'email', reason: 'Sick', status: 'new', from: emailFor(11), added: '2026-12-06T21:10:00.000Z',
            text: "Hi, I'm not feeling well and won't be in tomorrow. Sorry!", startDate: '2026-12-08', endDate: null, start: null, end: null },
        { id: 'rq-02', teacherId: t(40), source: 'paste', reason: 'Vacation', status: 'new', from: emailFor(39), added: '2026-12-05T14:00:00.000Z',
            text: 'Family trip, back on the 28th.', startDate: '2026-12-21', endDate: '2026-12-23', start: null, end: null },
        { id: 'rq-03', teacherId: t(20), source: 'paste', reason: 'Planned leave', status: 'accepted', from: emailFor(19), added: '2026-12-02T15:00:00.000Z', checked: true,
            text: 'Subject: Time off\n\nCould I take Mon Dec 14 to Wed Dec 16 off? Thank you!', startDate: '2026-12-14', endDate: '2026-12-16', start: null, end: null },
        { id: 'rq-04', teacherId: t(20), source: 'paste', reason: 'Planned leave', status: 'new', from: emailFor(19), added: '2026-12-06T16:30:00.000Z',
            text: 'Subject: Re: Time off\n\nSorry to change it: could I move that to Tue Dec 15 to Fri Dec 18 instead?', startDate: '2026-12-15', endDate: '2026-12-18', start: null, end: null }
    ];
    // Messages to teachers (R18): the demo day's covers drafted, one edited by the admin and changed
    // since, one to a float with no email address (so it can only be copied), and lately sent and
    // failed ones. The words are what Kvell drafts; every address is unreachable.
    const float3 = data.teachers.find((x) => x.id === t(93));
    delete float3.email;
    data.teachers.find((x) => x.id === t(95)).preferredChannel = 'copy';
    const sign = '\n\nThank you,\nDemo Center (synthetic)';
    const monday = 'Monday, December 7';
    data.messages = [
        { id: 'ms-01', teacherId: t(91), date: DEMO_DATE, status: 'sent', kind: 'new', channel: 'email', subject: `A change to your day on ${monday}`,
            body: `Hi Morgan,\n\nThere's a change to your day on ${monday}.\n\nWhat changed:\n- 7:30 AM to 5:30 PM: now covering Infants 1, instead of on shift and on break\n\nWhere you are that day:\n- 7:30 AM to 5:30 PM: covering Infants 1${sign}`,
            kvellText: '', before: '', edited: false, changedSinceEdit: false, sentAt: '2026-12-06T21:05:00.000Z', sentBy: 'Robin Admin', result: 'Sent by email.' },
        { id: 'ms-02', teacherId: t(92), date: DEMO_DATE, status: 'draft', kind: 'new', channel: 'email', subject: `A change to your day on ${monday}`,
            body: `Hi Noa,\n\nYou're covering Infants 3 on ${monday} from 7:30 AM until noon, then back on shift after your break. Thanks for helping out!${sign}`,
            kvellText: `Hi Noa,\n\nThere's a change to your day on ${monday}.\n\nWhat changed:\n- 7:30 AM to 12:00 PM: now covering Infants 3, instead of on shift\n\nWhere you are that day:\n- 7:30 AM to 12:00 PM: covering Infants 3\n- 12:00 PM to 12:30 PM: break\n- 12:30 PM to 5:30 PM: on shift, not placed in a room${sign}`,
            before: JSON.stringify([{ place: 'onShift', start: '07:30', end: '12:00' }, { place: 'break', start: '12:00', end: '12:30' }, { place: 'onShift', start: '12:30', end: '17:30' }]),
            edited: true, changedSinceEdit: true, sentAt: null, sentBy: null, result: '' },
        { id: 'ms-03', teacherId: t(93), date: DEMO_DATE, status: 'draft', kind: 'new', channel: 'copy', subject: `A change to your day on ${monday}`,
            body: `Hi Oakley,\n\nThere's a change to your day on ${monday}.\n\nWhat changed:\n- 7:30 AM to 12:30 PM: now covering Threes 6, instead of on shift and on break\n\nWhere you are that day:\n- 7:30 AM to 12:30 PM: covering Threes 6\n- 12:30 PM to 12:45 PM: break\n- 12:45 PM to 5:30 PM: on shift, not placed in a room${sign}`,
            kvellText: '', before: JSON.stringify([{ place: 'onShift', start: '07:30', end: '12:15' }, { place: 'break', start: '12:15', end: '12:45' }, { place: 'onShift', start: '12:45', end: '17:30' }]),
            edited: false, changedSinceEdit: false, sentAt: null, sentBy: null, result: '' },
        { id: 'ms-04', teacherId: t(94), date: '2026-12-04', status: 'failed', kind: 'new', channel: 'email', subject: 'A change to your day on Friday, December 4',
            body: `Hi Parker,\n\nThere's a change to your day on Friday, December 4.\n\nWhere you are that day:\n- 7:30 AM to 12:00 PM: covering Twos 2${sign}`,
            kvellText: '', before: '[]', edited: false, changedSinceEdit: false, sentAt: '2026-12-03T22:40:00.000Z', sentBy: 'Robin Admin',
            result: "Nothing was sent: today's Salesforce email limit has been reached. Try again tomorrow, or copy the message." }
    ];
    // D116, DATA-38: two ready-made messages of the center's own, each with a field of its own; Kvell's
    // drafts keep Kvell's wording, so Setup shows both states. The words are invented.
    data.messageTemplates = [
        { id: 'mt-01', kind: 'own', name: 'Staff meeting', subject: 'Staff meeting on {Day}',
            body: 'Hi {First name},\n\nA reminder: staff meeting on {Day} at {Meeting time} in {Meeting room}.\n\nThank you,\n{Center}', fields: ['Meeting time', 'Meeting room'] },
        { id: 'mt-02', kind: 'own', name: 'Picture day', subject: 'Picture day is {Day}',
            body: 'Hi {First name},\n\nPicture day is {Day}. Photos start at {Start time}; please have your room ready.\n\nThank you,\n{Center}', fields: ['Start time'] }
    ];
    for (const [i, date] of ['2026-12-14', '2026-12-15', '2026-12-16'].entries()) {
        data.absences.push({ id: `ab-${String(8 + i).padStart(2, '0')}`, teacherId: t(20), date, start: null, end: null, reason: 'Planned leave', requestId: 'rq-03' });
    }
    // D154, D163: a substitute with availability the center set: available Monday and Wednesday mornings
    // (shown in Assign cover, R37), and available all day on two chosen dates; and an admin, with no usual
    // week, who can be put in a room when needed (TEACH-61). The names are invented.
    data.teachers.push({ id: t(96), name: nameFor(95), role: 'substitute', active: true, qualifiedLead: false, email: emailFor(95) });
    data.teachers.push({ id: t(97), name: nameFor(96), role: 'admin', active: true, qualifiedLead: false, email: emailFor(96) });
    data.usualBlocks.push(
        { id: 'ub-s02', teacherId: t(96), kind: 'available', weekday: 1, start: '07:30', end: '12:30' },
        { id: 'ub-s03', teacherId: t(96), kind: 'available', weekday: 3, start: '07:30', end: '12:30' },
        { id: 'ub-s04', teacherId: t(96), kind: 'available', weekday: null, start: '07:30', end: '17:30', repeats: 'dates', dates: ['2026-12-10', '2026-12-17'] }
    );
    return data;
}
