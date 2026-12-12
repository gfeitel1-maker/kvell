import { listed, coverageGlance, roomsSummary, timeOffSummary, setupNeeds, teachersSummary, LISTED } from 'c/kvellSummary';
import { smallCenter, MONDAY, TUESDAY, SATURDAY, PRIVATE_REASON } from 'kvell-test/testCenters';

// Ben out 9 to 11 leaves the Toddlers one short (4 children per teacher, 8 children).
const benOut = (extra = {}) => smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00', reason: PRIVATE_REASON }], ...extra });

describe('D151 the summaries never say who should cover, nor why anyone is out (D23, D25)', () => {
    test('LISTED names at most, then "and N more"', () => {
        const rows = Array.from({ length: LISTED + 2 }, (_, i) => i);
        expect([listed(rows).rows.length, listed(rows).more, listed([1]).more]).toEqual([LISTED, 'and 2 more', '']);
    });

    test('no summary holds a reason or a suggestion', () => {
        const data = benOut();
        const all = JSON.stringify([coverageGlance(data, MONDAY), roomsSummary(data, MONDAY), timeOffSummary(data, MONDAY), setupNeeds(data, MONDAY), teachersSummary(data, MONDAY)]);
        expect(all).not.toContain(PRIVATE_REASON);
        expect(all).not.toMatch(/suggest|best|could cover/i);
    });
});

describe('SHOW-154 Coverage\'s chosen day at a glance', () => {
    test('fully staffed of how many, each room under with its first stretch, absent and covering', () => {
        const g = coverageGlance(benOut(), MONDAY);
        expect([g.closed, g.places.text, g.under.map((u) => [u.roomId, u.start, u.end, u.text]), g.out, g.covering.some]).toEqual([
            false, '1 of 2 rooms fully staffed', [['r-tod', '09:00', '11:00', 'Toddlers']], { text: '1 teacher absent', some: true }, false
        ]);
    });

    test('null while the day isn\'t held or can\'t be worked out; a closed day says so', () => {
        const data = benOut({ range: { from: MONDAY, to: MONDAY } });
        expect([coverageGlance(data, TUESDAY), coverageGlance(null, MONDAY), coverageGlance(data, '')]).toEqual([null, null, null]);
        expect(coverageGlance(smallCenter({ center: { openTime: 'x', closeTime: 'y', openWeekdays: [1] } }), MONDAY)).toBeNull();
        expect(coverageGlance(smallCenter(), SATURDAY).closed).toBe(true);
    });
});

describe('SHOW-150 Rooms at a glance', () => {
    test('setup needs fixed on Rooms, the rooms short today and how many are inactive', () => {
        const data = benOut({ rooms: [...smallCenter().rooms, { id: 'r-new', name: 'New room', active: true, childCount: 6, ageGroupIds: [] }, { id: 'r-old', name: 'Old', active: false, childCount: 0, ageGroupIds: ['tod'] }] });
        const s = roomsSummary(data, MONDAY);
        expect([s.setupCount, s.setup.rows[0].roomId, s.shortTitle, s.short.rows.map((r) => r.roomId), s.inactive]).toEqual([1, 'r-new', 'Short today · 1', ['r-tod'], '1 room inactive']);
    });

    test('SHOW-107 a special day closing the center keeps its name in the closed-day sentence', () => {
        const base = smallCenter();
        const data = { ...base, center: { ...base.center, specialDays: [{ id: 's', date: MONDAY, label: 'Snow day', closed: true, roomIds: [] }] } };
        expect([roomsSummary(data, MONDAY).shortEmpty, teachersSummary(data, MONDAY).absentEmpty]).toEqual(['Not open today. Snow day.', 'Not open today. Snow day.']);
    });

    test('nothing to say is said in words; a closed day and no data too', () => {
        expect([roomsSummary(smallCenter(), MONDAY).shortEmpty, roomsSummary(smallCenter(), SATURDAY).shortEmpty, roomsSummary(null, MONDAY).setupCount]).toEqual(['No room is short today.', 'Not open today.', 0]);
    });
});

describe('SHOW-151 Teachers at a glance', () => {
    test('absent today with their times, no way to be messaged, and the substitutes', () => {
        const teachers = [
            ...smallCenter().teachers.map((t) => ({ ...t, email: t.id === 't-ana' ? '' : 'x@example.invalid' })),
            { id: 't-sub', name: 'Sam Sub', role: 'substitute', active: true, email: 'sam@example.invalid' },
            { id: 't-gone', name: 'Gone', role: 'lead', active: false }
        ];
        const data = benOut({ center: { ...smallCenter().center, channels: ['email', 'copy'], defaultChannel: 'email' }, teachers });
        const s = teachersSummary(data, MONDAY);
        expect([s.absentTitle, s.absent.rows.map((r) => r.id), s.unreachableTitle, s.unreachable.rows.map((r) => r.text), s.substitutes]).toEqual(['Absent today · 1', ['t-ben'], 'No way to message · 1', ['Ana Example'], '1 substitute']);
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

    test('empty and closed days say so', () => {
        const s = teachersSummary(smallCenter(), SATURDAY);
        expect([s.absentEmpty, s.unreachableEmpty, teachersSummary(smallCenter(), MONDAY).absentEmpty, teachersSummary(null, MONDAY).substitutes]).toEqual(['Not open today.', 'Every teacher can be messaged.', 'No teacher is absent today.', '0 substitutes']);
    });
});

describe('SHOW-152 Time off at a glance', () => {
    test('new requests, set aside, and absences in the next 7 days', () => {
        const data = benOut({
            requests: [{ id: 'q1', status: 'new' }, { id: 'q2', status: '' }, { id: 'q3', status: 'setAside' }, { id: 'q4', status: 'accepted' }],
            absences: [{ id: 'a', teacherId: 't-ben', date: MONDAY }, { id: 'b', teacherId: 't-ben', date: '2026-12-13' }, { id: 'c', teacherId: 't-ben', date: '2026-12-14' }]
        });
        const s = timeOffSummary(data, MONDAY);
        expect([s.fresh, s.aside, s.soon]).toEqual([{ n: 2, text: '2 new requests' }, { n: 1, text: '1 set aside' }, { n: 2, text: '2 absences in the next 7 days' }]);
        expect(timeOffSummary(smallCenter({ requests: [{ id: 'q', status: 'new' }] }), '').fresh.text).toBe('1 new request');
        expect(timeOffSummary(null, MONDAY).soon.n).toBe(0);
    });
});

describe('SHOW-155 Setup needs', () => {
    test('the setup needs Today lists, each opening where it is fixed', () => {
        const data = smallCenter({ rooms: [...smallCenter().rooms, { id: 'r-new', name: '', active: true, childCount: 6, ageGroupIds: [] }] });
        const s = setupNeeds(data, MONDAY);
        expect([s.count, s.rows[0].screen, s.rows[0].roomId, setupNeeds(null, MONDAY).empty]).toEqual([1, 'rooms', 'r-new', 'Nothing missing.']);
    });
});
