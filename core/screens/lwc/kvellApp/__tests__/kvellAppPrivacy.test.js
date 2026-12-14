import { createElement } from 'lwc';
import KvellHome from 'c/kvellHome';
import KvellCalendar from 'c/kvellCalendar';
import KvellDailyView from 'c/kvellDailyView';
import KvellCoverPanel from 'c/kvellCoverPanel';
import KvellApp from 'c/kvellApp';
import KvellRooms from 'c/kvellRooms';
import KvellTeachers from 'c/kvellTeachers';
import KvellSetup from 'c/kvellSetup';
import KvellRoomWeek from 'c/kvellRoomWeek';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import { planDay, coverOptions } from 'kvell-test/testRules';
import { leaveCenter as center, PRIVATE_REASON as REASON } from 'kvell-test/testCenters';
import { resetPage, deepText } from 'kvell-test/testSupport';

// A request's message and an absence's reason show only on Time off (kvellLeave's tests show them
// there): every other screen is drawn over the same records and holds neither. Every name is invented.

afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
});

describe('LEAVE-8 a message shows only on Time off, like a reason', () => {
    test('no other screen shows a request\'s message or an absence\'s reason', () => {
        const data = center();
        // The request's day, with the teacher's absence recorded there and its reason held.
        data.absences.push({ id: 'a-4', teacherId: 't-ana', date: '2026-12-09', start: '13:00', end: '17:00', reason: REASON });
        const day = '2026-12-09';
        const roomId = data.rooms[0].id;
        const screens = [
            [KvellHome, { data, today: day }],
            [KvellCalendar, { data, today: day }],
            [KvellDailyView, { plan: planDay(data, day), rooms: data.rooms, words: data.words }],
            [KvellCoverPanel, { request: { roomId, start: '13:00', end: '17:00' }, options: coverOptions(data, day, roomId, '13:00', '17:00'), rooms: data.rooms, words: data.words }],
            [KvellApp, { data, today: day }],
            [KvellRooms, { data, today: day }],
            [KvellTeachers, { data, today: day }],
            [KvellSetup, { data, today: day }],
            [KvellRoomWeek, { data, today: day, roomId }],
            [KvellTeacherWeek, { data, today: day, teacherId: 't-ana' }]
        ];
        for (const [is, props] of screens) {
            const el = createElement('c-x', { is });
            Object.assign(el, props);
            document.body.appendChild(el);
            const all = deepText(el);
            expect([is.name, all.length > 0, all.includes('4410'), all.includes('7731')]).toEqual([is.name, true, false, false]);
        }
    });
});
