import { roundUp } from 'c/kvellRoundUp';
import { daySheet, dailyPlan, summarySheet, planText } from 'c/kvellPrintDay';
import { smallCenter, leadCenter, programCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';

// Every name here is invented (preview/testCenters).
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const cover = (teacherId, roomId, start, end) => ({ id: `c-${teacherId}-${start}`, teacherId, roomId, date: MONDAY, start, end });
const SATURDAY = '2026-12-12';

describe('SETUP-94 Today\'s plan: All rooms or Daily summary', () => {
    test('SETUP-94 two choices, All rooms first, each saying what it holds in the center\'s words; unusable on a day not loaded', () => {
        const plan = roundUp({ data: smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }), today: MONDAY }).plan;
        expect(plan).toEqual({
            choices: [
                { value: 'all', label: 'All rooms', note: 'One page per room, with no absence reason.' },
                { value: 'summary', label: 'Daily summary', note: 'The day on one page, with no absence reason.' }
            ],
            defaultChoice: 'all',
            disabled: false
        });
        const words = { rooms: 'classes', room: 'class', absence: 'out day' };
        expect(roundUp({ data: smallCenter({ words }), today: MONDAY }).plan.choices.map((c) => [c.label, c.note])).toEqual([
            ['All classes', 'One page per class, with no out day reason.'],
            ['Daily summary', 'The day on one page, with no out day reason.']
        ]);
        expect(roundUp({ data: { ...smallCenter(), range: { from: '2026-12-14', to: '2026-12-20' } }, today: MONDAY }).plan.disabled).toBe(true);
        expect(roundUp({ data: smallCenter(), today: SATURDAY }).plan.disabled).toBe(true);
    });

    test('SETUP-76 R1 a usual block the rules refuse puts nobody in a room, so their absence marks no one absent from it on the day summary', () => {
        // Cara, on shift in no room, also has a Pre-K block whose "effective until" isn't a date: it never applies (R1).
        const data = smallCenter({ absences: [absent('t-cara', '09:00', '11:00')] });
        data.usualBlocks = [...data.usualBlocks, { id: 'b5', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00', effectiveUntil: 'next June' }];
        expect(daySheet(data, MONDAY).rooms.find((r) => r.id === 'r-pre').today).toBe('Fully staffed');
    });
});

describe('SETUP-95 the plan as plain text, for Email and Text', () => {
    const busy = () => {
        const data = smallCenter({
            absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })],
            covers: [cover('t-cara', 'r-pre', '06:00', '10:00')],
            requests: [{ id: 'q1', teacherId: 't-dov', status: 'new', startDate: MONDAY, text: 'PRIVATE-REQUEST' }]
        });
        data.center = { ...data.center, name: 'Maple Street Early Learning' };
        return data;
    };

    test('SETUP-95 All rooms: the title as its subject, then each room with what it needs, its hours and each stretch with who is in it', () => {
        const { subject, text } = planText(busy(), MONDAY, 'all');
        expect(subject).toBe('Daily plan · Monday, December 7');
        const lines = text.split('\n');
        expect(lines.slice(0, 5)).toEqual(['Daily plan · Monday, December 7', 'Maple Street Early Learning', 'Monday, December 7, 2026', '', 'Toddlers']);
        expect(lines[5]).toBe('Needs 2, 1 at nap, open 7:00 AM to 6:00 PM');
        expect(lines).toContain('9:00 AM to 11:00 AM: 1 of 2 (1 under). Ana Example');
        expect(lines).toContain('Pre-K');
        expect(lines.some((l) => /Cara Float \(cover\)/.test(l))).toBe(true);
        // The same facts as the paper, never a reason or a request's text (SETUP-10).
        expect(text).not.toMatch(/PRIVATE/);
        expect(dailyPlan(busy(), MONDAY).rooms.map((r) => r.name)).toEqual(['Toddlers', 'Pre-K']);
    });

    test('SETUP-95 Daily summary: who is absent, the covers, the rooms under and every room in a line, in the center\'s words', () => {
        const { subject, text } = planText(busy(), MONDAY, 'summary');
        expect(subject).toBe('Day summary · Monday, December 7');
        expect(text).toBe([
            'Day summary · Monday, December 7', 'Maple Street Early Learning', 'Monday, December 7, 2026',
            '', 'Absent today: Ben Sample',
            '', 'Covers:', '- Cara Float in Pre-K, 7:00 AM to 10:00 AM',
            '', 'Rooms under:', '- Toddlers: 1 of 2 (1 under), 9:00 AM to 11:00 AM',
            '', 'Rooms:', '- Toddlers (Needs 2, 1 at nap): 1 of 2 (1 under), 9:00 AM to 11:00 AM; absent: Ben Sample', '- Pre-K (Needs 1): Fully staffed; covering: Cara Float'
        ].join('\n'));
        const words = { absent: 'away', cover: 'sub', rooms: 'classes', room: 'class', under: 'short' };
        const quiet = planText(smallCenter({ words }), MONDAY, 'summary').text.split('\n');
        expect(quiet.slice(2)).toEqual(['', 'Away today: Nobody', '', 'Subs:', 'No subs placed.', '', 'Classes short:', 'Every class is fully staffed.', '',
            'Classes:', '- Toddlers (Needs 2, 1 at nap): Fully staffed', '- Pre-K (Needs 1): Fully staffed']);
    });

    test('SETUP-95 a closed day, a day not loaded and no data say so or give nothing', () => {
        expect(planText(smallCenter(), SATURDAY, 'all').text).toBe("Daily plan · Saturday, December 12\nSaturday, December 12, 2026\n\nToday is a closed day. The center doesn't open on Saturdays.");
        expect(planText({ ...smallCenter(), range: { from: '2026-12-14', to: '2026-12-20' } }, MONDAY, 'summary').text).toBe("Day summary · Monday, December 7\nMonday, December 7, 2026\n\nToday's records aren't loaded yet.");
        expect([planText(null, MONDAY, 'all'), planText(smallCenter(), null, 'summary'), dailyPlan(null, MONDAY), summarySheet(smallCenter(), null)]).toEqual([null, null, null, null]);
    });
});

describe('SETUP-76 the day on one page', () => {
    test('SETUP-76 who is out (never why), each cover, the rooms under and every room with what it needs and its day', () => {
        const data = smallCenter({
            absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE' }), absent('t-dov', '13:00', '14:00')],
            covers: [cover('t-cara', 'r-pre', '06:00', '14:00'), cover('t-cara', 'r-tod', '15:00', '16:00')]
        });
        const sheet = daySheet(data, MONDAY);
        expect(sheet).toEqual({
            closed: false,
            out: ['Ben Sample', 'Dov Test'],
            covers: [{ key: 'c0', text: 'Cara Float in Pre-K, 7:00 AM to 2:00 PM' }, { key: 'c1', text: 'Cara Float in Toddlers, 3:00 PM to 4:00 PM' }],
            under: [{ key: 'r-tod', text: 'Toddlers: 1 of 2 (1 under), 9:00 AM to 11:00 AM' }],
            rooms: [
                { id: 'r-tod', name: 'Toddlers', needs: 'Needs 2, 1 at nap', today: '1 of 2 (1 under), 9:00 AM to 11:00 AM; absent: Ben Sample; covering: Cara Float', under: '1 of 2 (1 under), 9:00 AM to 11:00 AM', problem: true },
                { id: 'r-pre', name: 'Pre-K', needs: 'Needs 1', today: 'Fully staffed; absent: Dov Test; covering: Cara Float', under: '', problem: false }
            ]
        });
        expect(JSON.stringify(sheet)).not.toContain('PRIVATE');
    });

    test('SETUP-76 a room closed by a special day, a need that can\'t be worked out, a closed day, a day not loaded and no data', () => {
        const data = smallCenter();
        data.center = { ...data.center, specialDays: [{ id: 's1', date: MONDAY, label: 'Trip', closed: true, roomIds: ['r-pre'] }] };
        data.rooms = [...data.rooms, { id: 'r-x', name: 'Mystery', displayOrder: 3, active: true, childCount: null, ageGroupIds: [] }];
        const sheet = daySheet(data, MONDAY);
        expect(sheet.rooms.map((r) => [r.name, r.needs, r.today, r.problem])).toEqual([
            ['Toddlers', 'Needs 2, 1 at nap', 'Fully staffed', false],
            ['Pre-K', 'Closed today', 'Closed today', false],
            ['Mystery', 'Needs ?', "Need can't be worked out", true]
        ]);
        expect([sheet.under, sheet.out, sheet.covers]).toEqual([[], [], []]);
        expect(daySheet(smallCenter(), SATURDAY)).toEqual({ closed: true, out: [], covers: [], under: [], rooms: [] });
        expect(daySheet({ ...smallCenter(), range: { from: '2026-12-14', to: '2026-12-20' } }, MONDAY)).toBeNull();
        expect([daySheet(null, MONDAY), daySheet(smallCenter(), null)]).toEqual([null, null]);
    });
});

describe('SHOW-90 the box for finding a teacher on Today, and a plan of print, email and text only', () => {
    test('SHOW-90 the center\'s own Sick reason is handed on when its list has one; today\'s plan holds only its two choices (U8, D111)', () => {
        const reason = (data) => roundUp({ data, today: MONDAY }).absenceReason;
        expect(reason(smallCenter())).toBe('');
        const center = { ...smallCenter().center, absenceReasons: ['Vacation', ' sick ', 'Other'] };
        expect(reason(smallCenter({ center }))).toBe('sick');
        expect(reason(smallCenter({ center: { ...center, absenceReasons: ['Ill', 7] } }))).toBe('');
        expect(roundUp({ data: smallCenter(), today: MONDAY }).plan.choices.map((c) => c.value)).toEqual(['all', 'summary']);
    });
});

describe('SHOW-91 no lead is never shown while the lead check is off (D74)', () => {
    test('SHOW-91 a lead out leaves no "lead" mark or word on the home, the week or the month; turned on, it is said', () => {
        const absences = [absent('t-ana', '13:00', '13:30')];
        const off = roundUp({ data: smallCenter({ absences }), today: MONDAY, calendar: true });
        expect(JSON.stringify(off)).not.toMatch(/lead|kv-mark-nolead/i);
        const on = roundUp({ data: leadCenter({ absences }), today: MONDAY, calendar: true });
        expect(on.groups[0].rows.map((r) => r.title)).toContain('No lead at times');
        expect(on.week[0].className).toContain('kv-mark-nolead');
        expect(on.week[0].facts.map((f) => f.text)).toContain('1 with no lead');
    });
});

describe('SETUP-97 the Daily summary for a day other than today', () => {
    test('SETUP-97 a past day reads for that day: "Absent", "The day", a room closed that day "Closed"; never a reason or a request\'s text', () => {
        const data = smallCenter({
            absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })],
            requests: [{ id: 'q1', teacherId: 't-dov', status: 'new', startDate: MONDAY, text: 'PRIVATE-REQUEST' }]
        });
        data.center = { ...data.center, specialDays: [{ id: 's1', date: MONDAY, label: 'Trip', closed: true, roomIds: ['r-pre'] }] };
        // Printed on Tuesday for Monday.
        const s = summarySheet(data, MONDAY, TUESDAY);
        expect([s.title, s.date, s.outHead, s.out, s.dayHead, s.note]).toEqual(['Day summary · Monday, December 7', 'Monday, December 7, 2026', 'Absent', 'Ben Sample', 'The day', '']);
        expect(s.rooms.map((r) => [r.name, r.needs, r.today])).toEqual([
            ['Toddlers', 'Needs 2, 1 at nap', '1 of 2 (1 under), 9:00 AM to 11:00 AM; absent: Ben Sample'],
            ['Pre-K', 'Closed', 'Closed']
        ]);
        // No "today" anywhere in its words: every value, not the keys (the rooms' `today` key aside).
        const words = [];
        JSON.stringify(s, (k, v) => {
            if (typeof v === 'string') words.push(v);
            return v;
        });
        expect(words.filter((v) => /PRIVATE|today/i.test(v))).toEqual([]);
        // Today's own summary reads as it always has.
        const own = summarySheet(data, MONDAY);
        expect([own.outHead, own.dayHead, own.rooms[1].today]).toEqual(['Absent today', 'Today', 'Closed today']);
        expect(summarySheet(data, MONDAY, MONDAY)).toEqual(own);
    });

    test('SETUP-97 a closed day, a closed day with special programs, and a day not loaded, each named by its date', () => {
        expect(summarySheet(smallCenter(), SATURDAY, MONDAY).note).toBe("Saturday, December 12 is a closed day. The center doesn't open on Saturdays.");
        expect(summarySheet(programCenter(), SATURDAY, MONDAY).dayNote).toBe("Saturday, December 12 is a closed day. The center doesn't open on Saturdays. Saturday Family Gym runs that day in the Gym, 9:00 AM to 12:00 PM.");
        expect(summarySheet(programCenter(), SATURDAY).dayNote).toContain('Saturday Family Gym runs today in the Gym');
        const notHeld = { ...smallCenter(), range: { from: '2026-12-14', to: '2026-12-20' } };
        expect(summarySheet(notHeld, MONDAY, TUESDAY).note).toBe("The records for Monday, December 7 aren't loaded yet.");
        expect(summarySheet(notHeld, MONDAY).note).toBe("Today's records aren't loaded yet.");
    });
});
