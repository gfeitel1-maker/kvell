import { createElement } from 'lwc';
import KvellTeacherDay from 'c/kvellTeacherDay';
import { planDay } from 'c/coverageRules';
import { placesById } from 'c/coveragePlaces';
import { programCenter, MONDAY } from '../../../../../../preview/testCenters';

// Ben covers the After-School Club (D106) on Monday, 3:30 PM to 6:00 PM. Invented.

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SHOW-120 a teacher covering a special program on Coverage\'s Teachers view', () => {
    test('SHOW-120 their program time is a segment named for the program, said as covering it', () => {
        const data = programCenter({ covers: [{ id: 'c1', teacherId: 't-ben', programId: 'p-club', date: MONDAY, start: '15:30', end: '18:00' }] });
        const el = createElement('c-kvell-teacher-day', { is: KvellTeacherDay });
        // The frame gives the day's screens the rooms and the programs (placesById).
        Object.assign(el, { plan: planDay(data, MONDAY), teachers: data.teachers, rooms: [...placesById(data).values()], words: data.words });
        document.body.appendChild(el);
        const ben = el.shadowRoot.querySelector('ul.column[data-teacher-id="t-ben"]');
        const labels = [...ben.querySelectorAll('.seg-label')].map((s) => s.textContent);
        expect(labels).toContain('Covering After-School Club');
        expect(ben.textContent).not.toMatch(/\(no name\)/);
    });
});
