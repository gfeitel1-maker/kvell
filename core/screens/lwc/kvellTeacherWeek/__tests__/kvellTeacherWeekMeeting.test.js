import { buildWeek } from 'c/kvellTeacherWeek';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Ana in the Monday staff meeting, 1:00 to 2:00 PM (D195, R44). Every name is invented.
const meetings = [{ id: 'm1', teacherId: 't-ana', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, dates: [], start: '13:00', end: '14:00' }];
const monday = (data) => buildWeek({ data, today: MONDAY, teacherId: 't-ana', offset: 0 }).columns.find((c) => c.date === MONDAY);

describe('a meeting on a teacher\'s week', () => {
    test('TEACH-67 a meeting is drawn by its own name, marked as time out of the room, and said as a meeting', () => {
        const seg = monday(smallCenter({ meetings })).segments.find((s) => s.className.includes('seg_meeting'));
        expect(seg).toMatchObject({ label: 'Staff meeting', said: 'Mon, Dec 7, 1:00 PM to 2:00 PM: in the meeting Staff meeting.' });
        expect(seg.className).toContain('kv-mark-break');
        // With no name, the center's word.
        const unnamed = monday(smallCenter({ meetings: [{ ...meetings[0], name: '' }], words: { meeting: 'huddle' } })).segments.find((s) => s.className.includes('seg_meeting'));
        expect(unnamed.label).toBe('Huddle');
    });

    test('TEACH-67 a cover during their meeting is said under the day: two places at once', () => {
        const covers = [{ id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '13:30', end: '14:30' }];
        expect(monday(smallCenter({ meetings, covers })).problems.map((p) => p.text)).toContain('Their cover is during "Staff meeting", so they\'d be in two places at once.');
    });
});
