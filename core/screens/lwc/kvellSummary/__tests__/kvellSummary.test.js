import { listed, roomsSummary, teachersSummary, calendarNeeds, LISTED } from 'c/kvellSummary';
import { roundUp } from 'c/kvellRoundUp';
import { smallCenter, programCenter, MONDAY, SATURDAY, PRIVATE_REASON } from 'kvell-test/testCenters';

// Ben out 9 to 11 leaves the Toddlers one short (4 children per teacher, 8 children).
const benOut = (extra = {}) => smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00', reason: PRIVATE_REASON }], ...extra });

describe('D151 the summaries never say who should cover, nor why anyone is out (D23, D25)', () => {
    test('LISTED names at most, then "and N more"', () => {
        const rows = Array.from({ length: LISTED + 2 }, (_, i) => i);
        expect([listed(rows).rows.length, listed(rows).more, listed([1]).more]).toEqual([LISTED, 'and 2 more', '']);
    });

    test('no summary holds a reason or a suggestion', () => {
        const data = benOut();
        const all = JSON.stringify([roomsSummary(data, MONDAY), teachersSummary(data, MONDAY), calendarNeeds(data, MONDAY)]);
        expect(all).not.toContain(PRIVATE_REASON);
        expect(all).not.toMatch(/suggest|best|could cover/i);
    });
});

describe('SHOW-150 SHOW-158 Rooms: only the setup needs fixed there', () => {
    test('the rooms and age groups needing setup, each opening its room or age group; never rooms short today or how many are inactive', () => {
        const data = benOut({
            rooms: [...smallCenter().rooms, { id: 'r-new', name: 'New room', active: true, childCount: 6, ageGroupIds: [] }, { id: 'r-old', name: 'Old', active: false, childCount: 0, ageGroupIds: ['tod'] }],
            ageGroups: [...smallCenter().ageGroups, { id: 'bad', name: 'Mixed', childrenPerTeacher: 0 }]
        });
        const s = roomsSummary(data, MONDAY);
        expect([s.count, s.setup.rows.map((r) => [r.text, r.roomId, r.ageGroupId])]).toEqual([2, [['New room', 'r-new', null], ['Mixed', null, 'bad']]]);
        expect(JSON.stringify(s)).not.toMatch(/Toddlers|inactive|short/i);
        // The same needs Today's round-up works out, and counted beside Rooms.
        expect(roundUp({ data, today: MONDAY }).roomsCount).toBe(2);
    });

    test('nothing to fix: a count of 0, so nothing is shown; no data too', () => {
        expect([roomsSummary(smallCenter(), MONDAY).count, roomsSummary(smallCenter(), SATURDAY).count, roomsSummary(null, MONDAY).count]).toEqual([0, 0, 0]);
    });
});

describe('SHOW-151 SHOW-158 Teachers: only what is fixed there', () => {
    test('rooms with no lead while the center asks for one, and no way to be messaged; never who is absent or the substitutes', () => {
        const teachers = [
            ...smallCenter().teachers.map((t) => ({ ...t, email: t.id === 't-ana' ? '' : 'x@example.invalid' })),
            { id: 't-sub', name: 'Sam Sub', role: 'substitute', active: true, email: 'sam@example.invalid' },
            { id: 't-gone', name: 'Gone', role: 'lead', active: false }
        ];
        const data = benOut({ center: { ...smallCenter().center, channels: ['email', 'copy'], defaultChannel: 'email' }, teachers });
        const s = teachersSummary(data, MONDAY);
        expect([s.noLead.rows, s.unreachableTitle, s.unreachable.rows.map((r) => r.text)]).toEqual([[], 'No way to message · 1', ['Ana Example']]);
        expect(JSON.stringify(s)).not.toMatch(/Ben Sample|substitute|absent/i);
        const lead = smallCenter({ center: { ...smallCenter().center, leadRequired: true } });
        lead.usualBlocks = lead.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        const withLead = teachersSummary(lead, MONDAY);
        expect([withLead.noLeadTitle, withLead.noLead.rows.map((r) => r.text)]).toEqual(['Rooms with no lead · 1', [expect.any(String)]]);
    });

    test('no way to message follows how messages really go (channelFor, MSG-4): only those falling to Copy for want of an address', () => {
        const center = { ...smallCenter().center, channels: ['email', 'copy'], defaultChannel: 'email' };
        const teachers = [
            { id: 't-a', name: 'Ada Noaddress', role: 'lead', active: true },
            { id: 't-b', name: 'Bo Copies', role: 'lead', active: true, preferredChannel: 'copy' },
            { id: 't-c', name: 'Cy Mail', role: 'lead', active: true, email: 'cy@example.invalid' }
        ];
        expect(teachersSummary(smallCenter({ center, teachers }), MONDAY).unreachable.rows.map((r) => r.text)).toEqual(['Ada Noaddress']);
        // A center that only copies: nobody is short of an address.
        const copyOnly = { ...center, channels: ['copy'], defaultChannel: 'copy' };
        expect(teachersSummary(smallCenter({ center: copyOnly, teachers }), MONDAY).unreachable.rows).toEqual([]);
    });

    test('nothing to say, and no data, list no one', () => {
        const s = teachersSummary(null, MONDAY);
        expect([s.noLead.rows, s.unreachable.rows]).toEqual([[], []]);
    });
});

describe('SHOW-156 SHOW-158 the Calendar: the special programs\' setup needs', () => {
    test('a program whose need can\'t be worked out is listed on the Calendar, and counted beside it', () => {
        const data = programCenter({ programs: programCenter().programs.map((p) => (p.id === 'p-gym' ? { ...p, ageGroupId: 'pre', childCount: 5 } : p)) });
        const s = calendarNeeds(data, SATURDAY);
        expect([s.count, s.rows.map((r) => r.text), s.more]).toEqual([1, ['Saturday Family Gym'], '']);
        expect(roundUp({ data, today: SATURDAY }).calendarCount).toBe(1);
        expect([calendarNeeds(smallCenter(), MONDAY).count, calendarNeeds(null, MONDAY).count]).toEqual([0, 0]);
    });
});
