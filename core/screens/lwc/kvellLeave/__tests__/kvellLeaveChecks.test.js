import { resetPage } from 'kvell-test/testSupport';
import { render, $, $$, text, click, choose, setField, panel, center } from './leaveKit';
import { isSickReason } from 'c/kvellDates';
import { sentClock } from '../leaveRequests';

// R47 on Time off: what a request runs into is said as notes for the admin, who decides (D197, D204).
// Every name and message here is invented. MONDAY is 2026-12-07.

afterEach(() => resetPage());

const notes = (el) => $$(el, '[data-note="checks"] li').map((li) => [li.dataset.check, text(li)]);

// Ana and Ben share Toddlers on Wednesdays; Thursday the 10th takes no new time off.
const checked = (settings = {}, requests = []) => {
    const data = center();
    return {
        ...data,
        center: {
            ...data.center,
            timeZone: 'America/New_York',
            openTime: '07:00',
            noticeHours: 48,
            noteRoomOut: true,
            specialDays: [{ id: 'n1', date: '2026-12-10', label: 'Inspection', noNewTimeOff: true }],
            ...settings
        },
        usualBlocks: [
            { id: 'u1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 3, start: '07:00', end: '15:00' },
            { id: 'u2', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 3, start: '07:00', end: '15:00' }
        ],
        absences: [{ id: 'x1', teacherId: 't-ben', date: '2026-12-09', start: null, end: null, reason: null }],
        requests: [
            // Sent Tuesday 8:00 AM in New York for Wednesday to Thursday: 23 hours before Wednesday opens.
            { id: 'rq-9', teacherId: 't-ana', source: 'form', reason: 'Planned leave', status: 'new', text: 'Away', from: 'ana@center.test', startDate: '2026-12-09', endDate: '2026-12-10', start: null, end: null, added: '2026-12-08T13:00:00.000Z' },
            ...data.requests,
            ...requests
        ]
    };
};

describe('R47 notes on a request still to decide', () => {
    test('R47 LEAVE-80 too little notice, a no-new-time-off day and another teacher in the room out are each a note', async () => {
        const el = render(checked());
        await choose(el, 'rq-9');
        expect(notes(el)).toEqual([
            ['noNewTimeOff', 'No new time off on Thu, Dec 10.'],
            ['notice', 'Sent with 23 hours\' notice; the center asks for 48 hours.'],
            ['roomOut', 'Another teacher in Toddlers is out then.']
        ]);
        // The note follows the request as the admin has it: from Thursday on, Toddlers is no longer a note.
        await setField(panel(el, 'request'), '[data-field="startDate"]', '2026-12-10');
        expect(notes(el).map(([k]) => k)).toEqual(['noNewTimeOff', 'notice']);
    });

    test('R47 D204 LEAVE-80 sick time gets no notice note, and its no-new-time-off day is still said', async () => {
        const el = render(checked({ noteRoomOut: false }));
        await choose(el, 'rq-9');
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Sick');
        expect(notes(el)).toEqual([['noNewTimeOff', 'No new time off on Thu, Dec 10.']]);
        // Back to a planned reason, the notice note is back: the reason as the admin has it decides.
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Planned leave');
        expect(notes(el).map(([k]) => k)).toEqual(['noNewTimeOff', 'notice']);
    });

    test('R47 LEAVE-80 every day closed is a note; a request with no notes, or one decided, shows none', async () => {
        const weekend = { id: 'rq-8', teacherId: 't-ana', source: 'paste', reason: 'Planned leave', status: 'new', text: 'Weekend', from: null, startDate: '2026-12-12', endDate: '2026-12-13', start: null, end: null, added: '2026-12-01T13:00:00.000Z' };
        const el = render(checked({ noticeHours: 1, noteRoomOut: false }, [weekend]));
        await choose(el, 'rq-8');
        expect(notes(el)).toEqual([['closed', 'Every day it asks for is a closed day.']]);
        await choose(el, 'rq-1');
        expect($(el, '[data-note="checks"]')).toBeNull();
        await click(el, '[role="tab"][data-tab="done"]');
        await choose(el, 'rq-4');
        expect($(el, '[data-note="checks"]')).toBeNull();
    });
});

describe('R47 the pieces', () => {
    test('R47 a reason is sick time by its words', () => {
        expect(['Sick', 'Illness', 'Medical leave', 'unwell', 'Sick leave', 'Planned leave', 'Doctor appointment', 'Bilingual training', 'Skilled', null, 3].map(isSickReason))
            .toEqual([true, true, true, true, true, false, false, false, false, false, false]);
    });

    test('R47 when a request came, on the center\'s clock; unknown when it has no time', () => {
        expect(sentClock({ id: 'r', added: '2026-12-08T13:05:00.000Z' }, 'America/New_York')).toEqual({ date: '2026-12-08', time: '08:05' });
        expect(sentClock({ id: 'r', added: '2026-12-08T13:05:00.000Z' }, 'Nowhere/Else')).toEqual({ date: '2026-12-08', time: '13:05' });
        expect(sentClock({ id: 'r', added: '2026-12-08T13:05:00.000Z' }, null)).toEqual({ date: '2026-12-08', time: '13:05' });
        expect([sentClock({ id: 'r', added: '2026-12-08' }, null), sentClock({ id: 'r', added: 'soon' }, null), sentClock({ id: 'r' }, null)]).toEqual([null, null, null]);
    });
});
