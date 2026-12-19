import { resetPage } from 'kvell-test/testSupport';
import { render, $, rows, text, choose, panel, center, chosenTeacher } from './leaveKit';
import { isUnread, readingDay } from '../leaveRequests';

// D199: a request a teacher emailed from their own address (LEAVE-82). Every name and message here is invented.

afterEach(() => resetPage());

describe('LEAVE-82 a teacher\'s own email on Time off', () => {
    test('LEAVE-82 LEAVE-52 it says it was emailed by a teacher, keeps the teacher it matched, and its days are read from its text', async () => {
        const data = center();
        data.requests = [...data.requests, { id: 'rq-7', teacherId: 't-dov', source: 'teacherEmail', status: 'new', checked: false, text: 'Subject: Out\n\nI need Wednesday Dec 9 off.', from: 'dov@center.test', startDate: null, endDate: null, start: null, end: null, reason: null, kind: null }];
        expect(isUnread(data.requests.at(-1))).toBe(true);
        const el = render(data);
        expect(rows(el).map((r) => r.dataset.id)).toContain('rq-7');
        await choose(el, 'rq-7');
        expect(text(panel(el, 'request'))).toContain('Emailed by a teacher');
        expect(chosenTeacher(panel(el, 'request'))).toBe('t-dov');
        expect($(el, '[data-panel="request"] [data-field="startDate"]').value).toBe('2026-12-09');
    });

    test('LEAVE-82 LEAVE-52 "tomorrow" counts from the day it arrived, as a forwarded email\'s does', () => {
        const r = { source: 'teacherEmail', added: '2026-12-01T15:00:00Z' };
        expect(readingDay(r, '2026-12-05', 'America/New_York')).toBe('2026-12-01');
        expect(readingDay({ ...r, source: 'paste' }, '2026-12-05', 'America/New_York')).toBe('2026-12-05');
    });
});
