import { createElement } from 'lwc';
import KvellTeacherWeek, { buildWeek } from 'c/kvellTeacherWeek';
import KvellTeacherDay from 'c/kvellTeacherDay';
import { planDay } from 'c/coverageRules';
import { placesById } from 'c/coveragePlaces';
import { programCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// A teacher's time in a special program (D106), on their week and on Coverage's Teachers view.

const data = () =>
    programCenter({
        covers: [
            { id: 'c1', teacherId: 't-cara', programId: 'p-club', date: MONDAY, start: '15:30', end: '18:00' },
            { id: 'c2', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' }
        ]
    });

afterEach(() => {
    clearPage();
});

describe('special programs on a teacher\'s days', () => {
    test('TEACH-54 time in a special program is named for it, and said as one; a closed day with a program shows its teachers under the closed-day sentence', async () => {
        const week = buildWeek({ data: data(), today: MONDAY, teacherId: 't-cara', offset: 0 });
        const monday = week.columns.find((c) => c.date === MONDAY);
        const club = monday.segments.find((s) => s.coverId === 'c1');
        expect(club.label).toBe('Covering After-School Club');
        expect(club.said).toBe('Monday, December 7, 3:30 PM to 6:00 PM: covering After-School Club, a special program.');

        const d = data();
        const day = createElement('c-kvell-teacher-day', { is: KvellTeacherDay });
        Object.assign(day, { plan: planDay(d, SATURDAY), teachers: d.teachers, rooms: [...placesById(d).values()], words: d.words, closedText: "Today is a closed day. The center doesn't open on Saturdays." });
        document.body.appendChild(day);
        await flush();
        expect(day.shadowRoot.querySelector('.closed-day .closed').textContent).toBe("Today is a closed day. The center doesn't open on Saturdays.");
        const columns = [...day.shadowRoot.querySelectorAll('ul.column')];
        expect(columns.map((c) => c.dataset.teacherId)).toEqual(['t-ana']);
        expect(columns[0].querySelector('.sr').textContent).toBe('Ana Example, 9:00 AM to 12:00 PM: covering Saturday Family Gym, a special program.');
        expect(day.shadowRoot.querySelector('.group-name').textContent).toBe('Special programs');

        // A closed day with no program stays one sentence, no grid.
        const shut = programCenter({ programDays: [] });
        const none = createElement('c-kvell-teacher-day', { is: KvellTeacherDay });
        Object.assign(none, { plan: planDay(shut, SATURDAY), teachers: shut.teachers, rooms: shut.rooms, words: shut.words });
        document.body.appendChild(none);
        await flush();
        expect(none.shadowRoot.querySelector('.scroller')).toBeNull();
    });

    test('TEACH-55 a teacher\'s week shows a Saturday they cover a special program on, marked as a closed day, and refuses moving blocks there', async () => {
        const week = buildWeek({ data: data(), today: MONDAY, teacherId: 't-ana', offset: 0 });
        expect(week.columns.map((c) => c.date)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', SATURDAY]);
        const saturday = week.columns.at(-1);
        expect(saturday.note).toBe('Closed day');
        expect(saturday.state).toBe('closed');
        expect(saturday.headHint).toBe(", Saturday, December 12 is a closed day. The center doesn't open on Saturdays. Open this day in Coverage.");
        expect(saturday.segments.filter((s) => !s.hidden).map((s) => s.label)).toEqual(['Covering Saturday Family Gym']);
        expect(week.weekLabel).toBe('December 7 to 12, 2026');
        // Someone not in the program: no Saturday.
        expect(buildWeek({ data: data(), today: MONDAY, teacherId: 't-ben', offset: 0 }).columns).toHaveLength(5);

        const el = createElement('c-kvell-teacher-week', { is: KvellTeacherWeek });
        Object.assign(el, { data: data(), today: MONDAY, teacherId: 't-ana' });
        document.body.appendChild(el);
        await flush();
        expect(el.shadowRoot.querySelector(`.column[data-date="${SATURDAY}"] .note`).textContent).toBe('Closed day');
        // Six days in a narrow window scroll sideways with each heading over its own day (TEACH-13): both keep one width.
        for (const part of ['.head', '.body']) {
            expect(el.shadowRoot.querySelector(part).getAttribute('style')).toContain('grid-template-columns:64px repeat(6, minmax(120px, 1fr));min-width:784px');
        }
        // Dropping a usual block there is refused as a closed day (TEACH-41).
        const block = data().usualBlocks.find((b) => b.teacherId === 't-ana');
        const refused = KvellTeacherWeek.prototype.dropRefusal.call({ view: week, input: { data: data(), today: MONDAY } }, block, { date: SATURDAY, weekday: 6, start: '09:00', end: '10:00' }, false);
        expect(refused).toBe("Saturday, December 12 is a closed day.");
    });
});
