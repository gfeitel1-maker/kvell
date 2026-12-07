import { roundUp } from 'c/kvellRoundUp';
import { changedRooms, daySheet } from 'c/kvellPrintDay';
import { smallCenter, leadCenter, MONDAY } from '../../../../../../preview/testCenters';

// Every name here is invented (preview/testCenters).
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const cover = (teacherId, roomId, start, end) => ({ id: `c-${teacherId}-${start}`, teacherId, roomId, date: MONDAY, start, end });
const SATURDAY = '2026-12-12';
const planAction = (data, key) => roundUp({ data, today: MONDAY }).plan.find((a) => a.key === key);

describe('SETUP-75 the rooms with changes or covers', () => {
    test('SETUP-75 a usual day has none; a teacher out, a teacher gone to cover, a cover placed and a time marked fine each count their room', () => {
        expect(changedRooms(smallCenter(), MONDAY)).toEqual([]);
        // Ben out of Toddlers: Toddlers only (it is under too).
        expect(changedRooms(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }), MONDAY)).toEqual(['r-tod']);
        // Ana leaves Toddlers to cover Pre-K: both rooms changed, in display order.
        expect(changedRooms(smallCenter({ covers: [cover('t-ana', 'r-pre', '09:00', '10:00')] }), MONDAY)).toEqual(['r-tod', 'r-pre']);
        // Cara, on shift in no room, covers Pre-K: only Pre-K.
        expect(changedRooms(smallCenter({ covers: [cover('t-cara', 'r-pre', '09:00', '10:00')] }), MONDAY)).toEqual(['r-pre']);
        // A time marked fine (D92) is a change to that room's day.
        expect(changedRooms(smallCenter({ overrides: [{ id: 'o1', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00', by: 'Dana' }] }), MONDAY)).toEqual(['r-pre']);
        // A room under on its usual schedule is listed, so nothing to act on is left off the paper.
        const short = smallCenter();
        short.usualBlocks = short.usualBlocks.filter((b) => b.id !== 'b2');
        expect(changedRooms(short, MONDAY)).toEqual(['r-tod']);
    });

    test('SETUP-75 R1 a usual block the rules refuse puts nobody in a room, so their absence marks no room changed on the print or the day summary', () => {
        // Cara, on shift in no room, also has a Pre-K block whose "effective until" isn't a date: it never applies (R1).
        const data = smallCenter({ absences: [absent('t-cara', '09:00', '11:00')] });
        data.usualBlocks = [...data.usualBlocks, { id: 'b5', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00', effectiveUntil: 'next June' }];
        expect(changedRooms(data, MONDAY)).toEqual([]);
        expect(daySheet(data, MONDAY).rooms.find((r) => r.id === 'r-pre').today).toBe('Fully staffed');
    });

    test('SETUP-75 a closed day, a day not loaded or no data has none; rooms with no order sort by name; the answer is kept per data set', () => {
        expect(changedRooms(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { date: SATURDAY })] }), SATURDAY)).toEqual([]);
        expect(changedRooms({ ...smallCenter({ absences: [absent('t-ben', null, null)] }), range: { from: '2026-12-14', to: '2026-12-20' } }, MONDAY)).toEqual([]);
        expect([changedRooms(null, MONDAY), changedRooms(smallCenter(), null)]).toEqual([[], []]);
        const data = smallCenter({ covers: [cover('t-ana', 'r-pre', '09:00', '10:00')] });
        data.rooms = data.rooms.map((r) => ({ ...r, displayOrder: undefined, name: r.id === 'r-pre' ? '  ' : 'Toddlers' }));
        expect(changedRooms(data, MONDAY)).toEqual(['r-pre', 'r-tod']);
        expect(changedRooms(data, MONDAY)).toBe(changedRooms(data, MONDAY));
    });

    test('SETUP-75 Print offers only the changed rooms first (with how many) when there are any, every room and the one page; with none, every room first', () => {
        const print = planAction(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }), 'print');
        expect([print.choices, print.defaultChoice, print.label, print.summaryLabel]).toEqual([
            [
                { value: 'changed', label: 'Only rooms with changes or covers (1)' },
                { value: 'all', label: 'Every room (2)' },
                { value: 'summary', label: 'A one-page day summary' }
            ],
            'changed', 'Print the daily plan', 'Print the day summary'
        ]);
        const calm = planAction(smallCenter(), 'print');
        expect([calm.choices.map((c) => c.value), calm.defaultChoice]).toEqual([['all', 'summary'], 'all']);
        const words = { rooms: 'classes', room: 'class', cover: 'sub', absent: 'away', absence: 'out day' };
        const renamed = planAction(smallCenter({ words, absences: [absent('t-ben', '09:00', '11:00')] }), 'print');
        expect(renamed.choices.map((c) => c.label)).toEqual(['Only classes with changes or subs (1)', 'Every class (2)', 'A one-page day summary']);
        expect([renamed.note, renamed.summaryNote]).toEqual(['Prints one page per class, with no out day reason.', 'Prints the day on one page, with no out day reason.']);
        const closed = roundUp({ data: smallCenter(), today: SATURDAY }).plan.find((a) => a.key === 'print');
        expect([closed.disabled, closed.choices.map((c) => c.value)]).toEqual([true, ['all', 'summary']]);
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

describe('SHOW-90 Record absence on Today, and a plan of print and copy only', () => {
    test('SHOW-90 the center\'s own Sick reason is handed on when its list has one; today\'s plan is print and copy (U8)', () => {
        const reason = (data) => roundUp({ data, today: MONDAY }).absenceReason;
        expect(reason(smallCenter())).toBe('');
        const center = { ...smallCenter().center, absenceReasons: ['Vacation', ' sick ', 'Other'] };
        expect(reason(smallCenter({ center }))).toBe('sick');
        expect(reason(smallCenter({ center: { ...center, absenceReasons: ['Ill', 7] } }))).toBe('');
        expect(roundUp({ data: smallCenter(), today: MONDAY }).plan.map((a) => a.key)).toEqual(['print', 'copy']);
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
