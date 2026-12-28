import KvellRoomPopup from 'c/kvellRoomPopup';
import { planDay } from 'kvell-test/testRules';
import { placesById } from 'c/coveragePlaces';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount } from 'kvell-test/testSupport';

// A time someone can't be here (R61), in the room's pop-up. Ana, of Toddlers, isn't available 1:00 to 4:00; every name is invented.
const away = (teacherId, start = '00:00', end = '24:00', date = MONDAY) => ({ teacherId, date, start, end });

const gap = { roomId: 'r-tod', start: '14:30', end: '16:00' };

function render(more, request = gap) {
    const data = smallCenter(more);
    return mount('c-kvell-room-popup', KvellRoomPopup, { data, date: MONDAY, plan: planDay(data, MONDAY), request, rooms: [...placesById(data).values()], teachers: data.teachers });
}
const all = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const card = (el, id) => el.shadowRoot.querySelector(`button.card[data-teacher-id="${id}"]`);
const factsOf = (el, id) => [...card(el, id).querySelectorAll('.card-fact')].map((n) => n.textContent.trim());
const rowOf = (el, name) => all(el, '.row').find((r) => r.querySelector('.person-name')?.textContent === name);
const bars = (el, name) => [...rowOf(el, name).querySelectorAll('.bar')].map((b) => [b.className, b.querySelector('.bar-label').textContent, b.title]);
async function type(el, text) {
    const box = el.shadowRoot.querySelector('input.search');
    box.value = text;
    box.dispatchEvent(new CustomEvent('input'));
    await flush();
}

afterEach(() => {
    clearPage();
});

describe('SHOW-822 a time not available, in the room\'s pop-up', () => {
    test('SHOW-822 one quiet bar in their row, with its times for a screen reader, and said under their name for the gap', async () => {
        const el = render({ notHere: [away('t-ana', '13:00', '16:00')] });
        await flush();
        expect(bars(el, 'Ana Example')).toContainEqual(['bar bar_away', 'not available', 'Ana Example, 1:00 PM to 4:00 PM: not available']);
        expect(rowOf(el, 'Ana Example').querySelector('.person-sub').textContent).toBe('Not available');
        expect(rowOf(el, 'Ben Sample').querySelector('.person-sub')).toBeNull();
    });

    test('SHOW-822 a whole day is kept to the room\'s own day and said as all day', async () => {
        const el = render({ notHere: [away('t-ana')] }, { ...gap, start: '09:00', end: '10:00' });
        await flush();
        expect(bars(el, 'Ana Example')).toEqual([['bar bar_away', 'not available', 'Ana Example, all day: not available']]);
    });

    test('SHOW-820 SHOW-822 it is the fact on a card, and putting them in is allowed and says it won\'t count', async () => {
        const el = render({ notHere: [away('t-ana', '13:00', '16:00'), away('t-dov')] });
        await flush();
        await type(el, 'dov');
        expect(factsOf(el, 't-dov')).toEqual(['Not available']);
        expect(card(el, 't-dov').getAttribute('aria-label')).toMatch(/^Dov Test: Not available\. /);
        card(el, 't-dov').click();
        await flush();
        expect(all(el, '.preview-line').map((n) => n.textContent.trim())).toContain("Not available then, so this won't count");
    });

    test('SHOW-823 a quiet line on the card of whoever\'s times may have changed, heard with it, and on nobody else\'s', async () => {
        const el = render({ notHere: [away('t-ana', '13:00', '16:00')], mayHaveChanged: ['t-dov'] });
        await flush();
        await type(el, 'e');
        const line = card(el, 't-dov').querySelector('[data-fact="older"]');
        expect(line.textContent).toBe("The times they aren't available may have changed.");
        expect(card(el, 't-dov').getAttribute('aria-label')).toContain("The times they aren't available may have changed.");
        expect(card(el, 't-ben').querySelector('[data-fact="older"]')).toBeNull();
    });
});
