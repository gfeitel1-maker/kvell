/**
 * The demo center (D274): the 10-room school (small.js, D273) with a demo day around it, so every screen has
 * something to show. It is what the preview, the public trial and a center's private trial open on, and what
 * the Salesforce loader loads when no center is named. Every name and word is invented.
 *
 * On the day shown: the Ones 2 assistant out in the morning (the school's own), the Twos 1 lead out sick all
 * day, the Infants 2 assistant on planned leave (the substitute covers the room, off for the float's half hour there), and the Threes 1 lead out
 * for the afternoon. The admin takes Twos 1 for the morning and the After-School Club; the part-time float
 * gives Twos 1 half an hour at lunch. Threes 2 is on a field trip and closes at 1:00 PM. Around it: two special
 * programs (DATA-32), time-off requests waiting (one changing a request already accepted), messages drafted,
 * sent and failed, two ready-made messages of the center's own, a substitute with availability and an admin.
 *
 * D255: everything is placed from `day`, the day shown (DEMO_DATE, a Monday, unless the preview gives its own):
 * `on(n)` is n open days after it (before it when negative), and the Saturdays are the shown week's and the next.
 */
import { DEMO_DATE, plusDays, openDaysFrom, dayWords, ordinal } from '../syntheticCenter.js';
import { smallExampleCenter } from './small.js';
import { personName, unreachableEmail } from './people.js';

const NAME = 'Demo Center (synthetic)';
const SUB = 't-026';
const ADMIN = 't-027';

export function demoExampleCenter(day = DEMO_DATE) {
    const data = smallExampleCenter(day);
    data.center.name = NAME;
    const on = (n) => openDaysFrom(day, n);
    const at = (date, n, time) => `${plusDays(date, n)}T${time}.000Z`;
    const saturday = plusDays(day, (6 - new Date(`${day}T00:00:00Z`).getUTCDay() + 7) % 7);
    const teacher = (id) => data.teachers.find((t) => t.id === id);
    const first = (id) => teacher(id).name.split(' ')[0];
    const email = (id) => teacher(id).email;

    // D154, D163: a substitute with availability the center set (Monday and Wednesday mornings, and all day on two
    // chosen dates, shown in Assign cover, R37), and an admin with no usual week who can be put in a room (TEACH-61).
    // Named from the school's own invented lists, after its 25 teachers.
    for (const [n, role] of [[25, 'substitute'], [26, 'admin']]) {
        const name = personName(n, 30);
        data.teachers.push({ id: `t-0${n + 1}`, name, role, active: true, qualifiedLead: false, email: unreachableEmail(name) });
    }
    data.usualBlocks.push(
        { id: 'ub-s01', teacherId: SUB, kind: 'available', weekday: 1, start: '07:30', end: '12:30' },
        { id: 'ub-s02', teacherId: SUB, kind: 'available', weekday: 3, start: '07:30', end: '12:30' },
        { id: 'ub-s03', teacherId: SUB, kind: 'available', weekday: null, start: '07:30', end: '17:30', repeats: 'dates', dates: [on(3), on(8)] }
    );

    // The day's absences, after the school's own (ab-01, the Ones 2 assistant's morning). Each reason is one of the
    // center's (D99); none reaches any screen but the absences list.
    data.absences.push(
        { id: 'ab-02', teacherId: 't-006', date: day, start: null, end: null, reason: 'Sick' },
        { id: 'ab-03', teacherId: 't-012', date: day, start: null, end: null, reason: 'Planned leave' },
        { id: 'ab-04', teacherId: 't-008', date: day, start: '13:00', end: '17:30', reason: 'Family' }
    );
    data.covers.push(
        { id: 'cv-01', teacherId: SUB, roomId: 'room-02', date: day, start: '07:30', end: '12:30' },
        { id: 'cv-02', teacherId: ADMIN, roomId: 'room-06', date: day, start: '07:30', end: '12:00' },
        { id: 'cv-03', teacherId: 't-025', roomId: 'room-06', date: day, start: '12:00', end: '12:30' },
        // The substitute's half hour off is while the float is in Infants 2 (small.js), so the room needs nobody else then.
        { id: 'cv-05', teacherId: SUB, roomId: 'room-02', date: day, start: '13:00', end: '17:30' }
    );
    data.center.specialDays = [{ id: 'sd-01', date: day, label: 'Threes 2 field trip', closeTime: '13:00', roomIds: ['room-09'] }];

    // Special programs (D106, DATA-32): a family gym in the gym on the shown week's Saturday and the next, needing
    // 2 staff and not yet covered; and an after-school club in Pre-K on the day shown for 12 Pre-K children (needs 1),
    // covered by the admin.
    data.programs = [
        { id: 'pg-01', name: 'Saturday Family Gym', active: true, roomId: null, place: 'Gym', start: '09:00', end: '12:00', ageGroupId: null, childCount: null, staffNeeded: 2 },
        { id: 'pg-02', name: 'After-School Club', active: true, roomId: 'room-10', place: '', start: '15:30', end: '17:30', ageGroupId: 'ag-prk', childCount: 12, staffNeeded: null }
    ];
    data.programDays = [
        { id: 'pd-01', programId: 'pg-01', date: saturday, repeatUntil: plusDays(saturday, 7), skippedDates: [], start: null, end: null },
        { id: 'pd-02', programId: 'pg-02', date: day, repeatUntil: null, skippedDates: [], start: null, end: null }
    ];
    data.covers.push({ id: 'cv-04', teacherId: ADMIN, programId: 'pg-02', date: day, start: '15:30', end: '17:30' });

    // Time-off requests waiting (D65): one forwarded by email, one pasted, and one that changes a request already
    // accepted (LEAVE-25 to LEAVE-27): the absences on the open days 5 to 7 after the day shown are the accepted
    // request's (rq-03), never the new one's, so Accept can show what moves. rq-02's "Vacation" isn't one of the
    // center's reasons (saved before D99), so Time off shows the closest with a hint (LEAVE-71).
    data.requests = [
        { id: 'rq-01', teacherId: 't-020', source: 'email', reason: 'Sick', status: 'new', from: email('t-020'), added: at(day, -1, '21:10:00'),
            text: "Hi, I'm not feeling well and won't be in tomorrow. Sorry!", startDate: on(1), endDate: null, start: null, end: null },
        { id: 'rq-02', teacherId: 't-022', source: 'paste', reason: 'Vacation', status: 'new', from: email('t-022'), added: at(day, -2, '14:00:00'),
            text: `Family trip, back on the ${ordinal(on(15))}.`, startDate: on(10), endDate: on(12), start: null, end: null },
        { id: 'rq-03', teacherId: 't-017', source: 'paste', reason: 'Planned leave', status: 'accepted', from: email('t-017'), added: at(day, -5, '15:00:00'), checked: true,
            text: `Subject: Time off\n\nCould I take ${dayWords(on(5), false)} to ${dayWords(on(7), false)} off? Thank you!`, startDate: on(5), endDate: on(7), start: null, end: null },
        { id: 'rq-04', teacherId: 't-017', source: 'paste', reason: 'Planned leave', status: 'new', from: email('t-017'), added: at(day, -1, '16:30:00'),
            text: `Subject: Re: Time off\n\nSorry to change it: could I move that to ${dayWords(on(6), false)} to ${dayWords(on(9), false)} instead?`, startDate: on(6), endDate: on(9), start: null, end: null }
    ];
    for (const [i, date] of [on(5), on(6), on(7)].entries()) {
        data.absences.push({ id: `ab-${String(5 + i).padStart(2, '0')}`, teacherId: 't-017', date, start: null, end: null, reason: 'Planned leave', requestId: 'rq-03' });
    }

    // Messages to teachers (R18): the day's covers, one sent, one drafted and edited by the admin and changed since,
    // one to the part-time float, who has no email address (so it can only be copied), and one that failed the open
    // day before. A pre-K assistant prefers messages copied. The words are what Kvell drafts; every address is unreachable.
    delete teacher('t-025').email;
    teacher('t-023').preferredChannel = 'copy';
    const sign = `\n\nThank you,\n${NAME}`;
    const today = dayWords(day);
    const before = dayWords(on(-1));
    data.messages = [
        { id: 'ms-01', teacherId: SUB, date: day, status: 'sent', kind: 'new', channel: 'email', subject: `A change to your day on ${today}`,
            body: `Hi ${first(SUB)},\n\nThere's a change to your day on ${today}.\n\nWhat changed:\n- 7:30 AM to 12:30 PM: now covering Infants 2\n- 1:00 PM to 5:30 PM: now covering Infants 2\n\nWhere you are that day:\n- 7:30 AM to 12:30 PM: covering Infants 2\n- 1:00 PM to 5:30 PM: covering Infants 2${sign}`,
            kvellText: '', before: '[]', edited: false, changedSinceEdit: false, sentAt: at(day, -1, '21:05:00'), sentBy: 'Robin Admin', result: 'Sent by email.' },
        { id: 'ms-02', teacherId: ADMIN, date: day, status: 'draft', kind: 'new', channel: 'email', subject: `A change to your day on ${today}`,
            body: `Hi ${first(ADMIN)},\n\nCould you take Twos 1 on ${today} from 7:30 AM until noon, and the After-School Club from 3:30? Thanks for helping out!${sign}`,
            kvellText: `Hi ${first(ADMIN)},\n\nThere's a change to your day on ${today}.\n\nWhat changed:\n- 7:30 AM to 12:00 PM: now covering Twos 1\n- 3:30 PM to 5:30 PM: now covering After-School Club in Pre-K\n\nWhere you are that day:\n- 7:30 AM to 12:00 PM: covering Twos 1\n- 3:30 PM to 5:30 PM: covering After-School Club in Pre-K${sign}`,
            before: '[]', edited: true, changedSinceEdit: true, sentAt: null, sentBy: null, result: '' },
        { id: 'ms-03', teacherId: 't-025', date: day, status: 'draft', kind: 'new', channel: 'copy', subject: `A change to your day on ${today}`,
            body: `Hi ${first('t-025')},\n\nThere's a change to your day on ${today}.\n\nWhat changed:\n- 12:00 PM to 12:30 PM: now covering Twos 1, instead of on shift\n\nWhere you are that day:\n- 10:30 AM to 11:00 AM: on shift, not placed in a room\n- 11:00 AM to 12:00 PM: Infants 3\n- 12:00 PM to 12:30 PM: covering Twos 1\n- 12:30 PM to 1:00 PM: on shift, not placed in a room\n- 1:00 PM to 1:30 PM: Pre-K\n- 1:30 PM to 2:30 PM: on shift, not placed in a room${sign}`,
            kvellText: '', before: JSON.stringify([{ place: 'onShift', start: '12:00', end: '12:30' }]),
            edited: false, changedSinceEdit: false, sentAt: null, sentBy: null, result: '' },
        { id: 'ms-04', teacherId: 't-024', date: on(-1), status: 'failed', kind: 'new', channel: 'email', subject: `A change to your day on ${before}`,
            body: `Hi ${first('t-024')},\n\nThere's a change to your day on ${before}.\n\nWhere you are that day:\n- 9:00 AM to 11:00 AM: covering Ones 2${sign}`,
            kvellText: '', before: '[]', edited: false, changedSinceEdit: false, sentAt: at(on(-1), -1, '22:40:00'), sentBy: 'Robin Admin',
            result: "Nothing was sent: today's Salesforce email limit has been reached. Try again tomorrow, or copy the message." }
    ];
    // D116, DATA-38: two ready-made messages of the center's own, each with a field of its own; Kvell's drafts keep
    // Kvell's wording, so Setup shows both states. The words are invented.
    data.messageTemplates = [
        { id: 'mt-01', kind: 'own', name: 'Staff meeting', subject: 'Staff meeting on {Day}',
            body: 'Hi {First name},\n\nA reminder: staff meeting on {Day} at {Meeting time} in {Meeting room}.\n\nThank you,\n{Center}', fields: ['Meeting time', 'Meeting room'] },
        { id: 'mt-02', kind: 'own', name: 'Picture day', subject: 'Picture day is {Day}',
            body: 'Hi {First name},\n\nPicture day is {Day}. Photos start at {Start time}; please have your room ready.\n\nThank you,\n{Center}', fields: ['Start time'] }
    ];
    return data;
}
