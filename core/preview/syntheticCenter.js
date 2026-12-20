/**
 * A TEST FIXTURE, not the demo: a synthetic center of 30 rooms, three teachers per room (two leads and an
 * assistant, D75) and 5 floats, with a busy day (thirtyRoomFixture). It was the preview's demo center until
 * D274 made the 10-room school the demo (centers/demo.js); it is no longer offered in the preview, the trial
 * or the Salesforce loader, and is kept for the tests that need a center of this size (scripts/synthetic.test.js,
 * scripts/demoRecords.test.js). Every name is invented, and the ratios are sample figures, not any state's rules.
 *
 * Also here: the day helpers every example center uses (DEMO_DATE, shownDay, openDaysFrom, dayWords).
 * The same input always gives the same center: nothing here is random.
 */

// The demo day the tests and the screen check use (a Monday). The preview itself opens on the computer's own date
// (D255): every center is built around a day it is given, its made-up records placed from that day, never on dates of their own.
export const DEMO_DATE = '2026-12-07';
// The demo week's Saturday and the next, when the demo center's family gym runs (D106, DATA-32), with the demo day above.
export const SATURDAY = '2026-12-12';
export const NEXT_SATURDAY = '2026-12-19';

const DAY_WORDS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_WORDS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const asDate = (date) => new Date(`${date}T00:00:00Z`);

/** The date `n` calendar days after `date` (before it when n is negative). */
export function plusDays(date, n) {
    const d = asDate(date);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

/** The date `n` open days (Monday to Friday, as every example center opens) after `date`, or before it when n is negative. */
export function openDaysFrom(date, n) {
    let at = date;
    for (let left = Math.abs(n); left > 0; ) {
        at = plusDays(at, Math.sign(n));
        if (WEEKDAYS.includes(asDate(at).getUTCDay())) left--;
    }
    return at;
}

/**
 * D255: the day the preview shows on `today`: today when the center is open (Monday to Friday), else the next day it
 * is, as a center's Kvell shows the next open day when it is closed. Every example center's records are placed from it.
 */
export function shownDay(today) {
    let at = today;
    while (!WEEKDAYS.includes(asDate(at).getUTCDay())) at = plusDays(at, 1);
    return at;
}

/** A date as Kvell's messages write it: "Mon, Dec 7" (or "Mon Dec 7", as a teacher might, without the comma). */
export function dayWords(date, comma = true) {
    const d = asDate(date);
    return `${DAY_WORDS[d.getUTCDay()]}${comma ? ',' : ''} ${MONTH_WORDS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "28th": a date's day of the month as a teacher writes it. */
export function ordinal(date) {
    const n = asDate(date).getUTCDate();
    const end = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
    return `${n}${end}`;
}

const WEEKDAYS = [1, 2, 3, 4, 5];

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
            name: 'Thirty-Room Fixture (synthetic)',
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
 * The fixture's busy day (test-only, D274): some teachers out, some floats placed and one room closing early. Reasons are included to prove they never reach any screen but the absences table.
 *
 * D255: everything is placed from `day`, the day shown (DEMO_DATE, a Monday, unless the preview gives its own): `on(n)`
 * is n open days after it (before it when negative), `at(n, time)` a moment n calendar days from it, and the Saturdays
 * are the shown week's and the next. With DEMO_DATE, every record is where it always was.
 */
export function thirtyRoomFixture(day = DEMO_DATE) {
    const data = usualCenter();
    const t = (n) => `t-${String(n).padStart(3, '0')}`;
    const on = (n) => openDaysFrom(day, n);
    const at = (date, n, time) => `${plusDays(date, n)}T${time}.000Z`;
    const saturday = plusDays(day, (6 - asDate(day).getUTCDay() + 7) % 7);
    const DEMO = day;
    data.absences = [
        { id: 'ab-01', teacherId: t(2), date: DEMO, start: null, end: null, reason: 'Sick' },
        { id: 'ab-02', teacherId: t(8), date: DEMO, start: null, end: null, reason: 'Planned leave' },
        { id: 'ab-03', teacherId: t(9), date: DEMO, start: '07:30', end: '12:00', reason: 'Appointment' },
        { id: 'ab-04', teacherId: t(31), date: DEMO, start: null, end: null, reason: 'Sick' },
        { id: 'ab-05', teacherId: t(46), date: DEMO, start: '13:00', end: '17:30', reason: 'Family' },
        { id: 'ab-06', teacherId: t(64), date: DEMO, start: null, end: null, reason: 'Training' },
        { id: 'ab-07', teacherId: t(65), date: DEMO, start: null, end: null, reason: 'Sick' }
    ];
    data.covers = [
        { id: 'cv-01', teacherId: t(91), roomId: 'room-01', date: DEMO, start: '07:30', end: '17:30' },
        { id: 'cv-02', teacherId: t(92), roomId: 'room-03', date: DEMO, start: '07:30', end: '12:00' },
        { id: 'cv-03', teacherId: t(93), roomId: 'room-22', date: DEMO, start: '07:30', end: '12:30' }
    ];
    data.center.specialDays = [{ id: 'sd-01', date: DEMO, label: 'Pre-K 7 field trip', closeTime: '13:00', roomIds: ['room-30'] }];
    // Special programs (D106, DATA-32): a family gym in the gym on the demo week's Saturday and the
    // next, needing 2 staff and not yet covered; and an after-school club in Pre-K 1 on the demo day
    // for 12 Pre-K children (needs 1), covered by the fourth float.
    data.programs = [
        { id: 'pg-01', name: 'Saturday Family Gym', active: true, roomId: null, place: 'Gym', start: '09:00', end: '12:00', ageGroupId: null, childCount: null, staffNeeded: 2 },
        { id: 'pg-02', name: 'After-School Club', active: true, roomId: 'room-24', place: '', start: '15:30', end: '17:30', ageGroupId: 'ag-pre', childCount: 12, staffNeeded: null }
    ];
    data.programDays = [
        { id: 'pd-01', programId: 'pg-01', date: saturday, repeatUntil: plusDays(saturday, 7), skippedDates: [], start: null, end: null },
        { id: 'pd-02', programId: 'pg-02', date: DEMO, repeatUntil: null, skippedDates: [], start: null, end: null }
    ];
    data.covers.push({ id: 'cv-04', teacherId: t(94), programId: 'pg-02', date: DEMO, start: '15:30', end: '17:30' });
    // Time-off requests waiting (D65): one forwarded by email with its date read as a guess (D66),
    // one pasted (the teacher form isn't built, LEAVE-14, so no request comes from it, U22), and one
    // that changes a request already accepted (LEAVE-25 to LEAVE-27): the absences on the next week's
    // first three open days (Dec 14 to 16 with the demo day) are the accepted request's (rq-03), never the new one's, so Accept can show what moves. Each
    // reason is one of the center's own (D99), except rq-02's "Vacation", saved before that, which Time
    // off shows as the closest reason with a hint (LEAVE-71). The words are invented.
    data.requests = [
        { id: 'rq-01', teacherId: t(12), source: 'email', reason: 'Sick', status: 'new', from: emailFor(11), added: at(DEMO, -1, '21:10:00'),
            text: "Hi, I'm not feeling well and won't be in tomorrow. Sorry!", startDate: on(1), endDate: null, start: null, end: null },
        { id: 'rq-02', teacherId: t(40), source: 'paste', reason: 'Vacation', status: 'new', from: emailFor(39), added: at(DEMO, -2, '14:00:00'),
            text: `Family trip, back on the ${ordinal(on(15))}.`, startDate: on(10), endDate: on(12), start: null, end: null },
        { id: 'rq-03', teacherId: t(20), source: 'paste', reason: 'Planned leave', status: 'accepted', from: emailFor(19), added: at(DEMO, -5, '15:00:00'), checked: true,
            text: `Subject: Time off\n\nCould I take ${dayWords(on(5), false)} to ${dayWords(on(7), false)} off? Thank you!`, startDate: on(5), endDate: on(7), start: null, end: null },
        { id: 'rq-04', teacherId: t(20), source: 'paste', reason: 'Planned leave', status: 'new', from: emailFor(19), added: at(DEMO, -1, '16:30:00'),
            text: `Subject: Re: Time off\n\nSorry to change it: could I move that to ${dayWords(on(6), false)} to ${dayWords(on(9), false)} instead?`, startDate: on(6), endDate: on(9), start: null, end: null }
    ];
    // Messages to teachers (R18): the demo day's covers drafted, one edited by the admin and changed
    // since, one to a float with no email address (so it can only be copied), and lately sent and
    // failed ones. The words are what Kvell drafts; every address is unreachable.
    const float3 = data.teachers.find((x) => x.id === t(93));
    delete float3.email;
    data.teachers.find((x) => x.id === t(95)).preferredChannel = 'copy';
    const sign = '\n\nThank you,\nThirty-Room Fixture (synthetic)';
    const monday = dayWords(DEMO);
    const before = dayWords(on(-1));
    data.messages = [
        { id: 'ms-01', teacherId: t(91), date: DEMO, status: 'sent', kind: 'new', channel: 'email', subject: `A change to your day on ${monday}`,
            body: `Hi Morgan,\n\nThere's a change to your day on ${monday}.\n\nWhat changed:\n- 7:30 AM to 5:30 PM: now covering Infants 1, instead of on shift and on break\n\nWhere you are that day:\n- 7:30 AM to 5:30 PM: covering Infants 1${sign}`,
            kvellText: '', before: '', edited: false, changedSinceEdit: false, sentAt: at(DEMO, -1, '21:05:00'), sentBy: 'Robin Admin', result: 'Sent by email.' },
        { id: 'ms-02', teacherId: t(92), date: DEMO, status: 'draft', kind: 'new', channel: 'email', subject: `A change to your day on ${monday}`,
            body: `Hi Noa,\n\nYou're covering Infants 3 on ${monday} from 7:30 AM until noon, then back on shift after your break. Thanks for helping out!${sign}`,
            kvellText: `Hi Noa,\n\nThere's a change to your day on ${monday}.\n\nWhat changed:\n- 7:30 AM to 12:00 PM: now covering Infants 3, instead of on shift\n\nWhere you are that day:\n- 7:30 AM to 12:00 PM: covering Infants 3\n- 12:00 PM to 12:30 PM: break\n- 12:30 PM to 5:30 PM: on shift, not placed in a room${sign}`,
            before: JSON.stringify([{ place: 'onShift', start: '07:30', end: '12:00' }, { place: 'break', start: '12:00', end: '12:30' }, { place: 'onShift', start: '12:30', end: '17:30' }]),
            edited: true, changedSinceEdit: true, sentAt: null, sentBy: null, result: '' },
        { id: 'ms-03', teacherId: t(93), date: DEMO, status: 'draft', kind: 'new', channel: 'copy', subject: `A change to your day on ${monday}`,
            body: `Hi Oakley,\n\nThere's a change to your day on ${monday}.\n\nWhat changed:\n- 7:30 AM to 12:30 PM: now covering Threes 6, instead of on shift and on break\n\nWhere you are that day:\n- 7:30 AM to 12:30 PM: covering Threes 6\n- 12:30 PM to 12:45 PM: break\n- 12:45 PM to 5:30 PM: on shift, not placed in a room${sign}`,
            kvellText: '', before: JSON.stringify([{ place: 'onShift', start: '07:30', end: '12:15' }, { place: 'break', start: '12:15', end: '12:45' }, { place: 'onShift', start: '12:45', end: '17:30' }]),
            edited: false, changedSinceEdit: false, sentAt: null, sentBy: null, result: '' },
        { id: 'ms-04', teacherId: t(94), date: on(-1), status: 'failed', kind: 'new', channel: 'email', subject: `A change to your day on ${before}`,
            body: `Hi Parker,\n\nThere's a change to your day on ${before}.\n\nWhere you are that day:\n- 7:30 AM to 12:00 PM: covering Twos 2${sign}`,
            kvellText: '', before: '[]', edited: false, changedSinceEdit: false, sentAt: at(on(-1), -1, '22:40:00'), sentBy: 'Robin Admin',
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
    for (const [i, date] of [on(5), on(6), on(7)].entries()) {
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
        { id: 'ub-s04', teacherId: t(96), kind: 'available', weekday: null, start: '07:30', end: '17:30', repeats: 'dates', dates: [on(3), on(8)] }
    );
    return data;
}
