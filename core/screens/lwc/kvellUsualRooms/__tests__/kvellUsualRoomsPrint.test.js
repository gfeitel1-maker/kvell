import { createElement } from 'lwc';
import KvellUsualRooms from 'c/kvellUsualRooms';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// D248: the usual-rooms board on paper. Invented names only.
const block = (id, teacherId, roomId, weekday) => ({ id, teacherId, kind: 'room', roomId, weekday, start: '07:00', end: '18:00' });

function render() {
    const data = smallCenter();
    const el = createElement('c-kvell-usual-rooms', { is: KvellUsualRooms });
    el.today = MONDAY;
    el.data = { ...data, usualBlocks: [1, 2, 3, 4, 5].flatMap((d) => [block(`ana-${d}`, 't-ana', 'r-tod', d), block(`ben-${d}`, 't-ben', 'r-tod', d)]) };
    document.body.appendChild(el);
    return el;
}

const $ = (el, s) => el.shadowRoot.querySelector(s);

afterEach(() => {
    clearPage();
});

describe('PRINT-1 Rooms\' choices on paper', () => {
    test('PRINT-1 what the top bar\'s Day and Age group have chosen is one plain line over the board; it follows the choice', async () => {
        const el = render();
        await flush();
        const line = $(el, '[data-print-filters]');
        expect(line.textContent).toMatch(/^Every day · All .+$/);
        el.day = 3;
        el.ageGroup = smallCenter().ageGroups[0].id;
        await flush();
        expect(line.textContent).toBe(`Wednesday · ${smallCenter().ageGroups[0].name}`);
    });
});

describe('PRINT-4 the staffing dots on paper', () => {
    test('PRINT-4 each room\'s dots carry their count in words beside them, as a screen reader hears it', async () => {
        const el = render();
        await flush();
        expect($(el, '[data-column="r-tod"] .column-head').getAttribute('aria-label')).toBe('Toddlers, 2 of 2. Open its details.');
        expect($(el, '[data-column="r-tod"] .print-count').textContent).toBe('2 of 2');
    });
});
