import { createElement } from 'lwc';
import KvellTeacherWeek, { buildWeek } from 'c/kvellTeacherWeek';
import { programCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// A teacher's time in a special program (D106), on their week.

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
    test('TEACH-54 time in a special program is named for it on their week, and said as one', async () => {
        const week = buildWeek({ data: data(), today: MONDAY, teacherId: 't-cara', offset: 0 });
        const monday = week.columns.find((c) => c.date === MONDAY);
        const club = monday.segments.find((s) => s.coverId === 'c1');
        expect(club.label).toBe('Covering After-School Club');
        expect(club.said).toBe('Mon, Dec 7, 3:30 PM to 6:00 PM: covering After-School Club, a special program.');

    });

    test('TEACH-55 a teacher\'s week shows a Saturday they cover a special program on, marked as a closed day, and refuses moving blocks there', async () => {
        const week = buildWeek({ data: data(), today: MONDAY, teacherId: 't-ana', offset: 0 });
        expect(week.columns.map((c) => c.date)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', SATURDAY]);
        const saturday = week.columns.at(-1);
        expect(saturday.note).toBe('Closed day');
        expect(saturday.state).toBe('closed');
        expect(saturday.headHint).toBe(", Not open on Sat, Dec 12. Open this day in Coverage.");
        expect(saturday.segments.filter((s) => !s.hidden).map((s) => s.label)).toEqual(['Covering Saturday Family Gym']);
        expect(week.weekLabel).toBe('Dec 7 to 12, 2026');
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
        expect(refused).toBe("Not open on Sat, Dec 12.");
    });
});
