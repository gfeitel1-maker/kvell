// Who could stand in, when someone isn't available for some of the day (R61). Every name is invented.
import KvellStandIn from 'c/kvellStandIn';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

const away = (teacherId, start = '00:00', end = '24:00', date = MONDAY) => ({ teacherId, date, start, end });

const SAM = { id: 't-sam', name: 'Sam Example', role: 'substitute', active: true };
const OUT = { id: 'ab-ana', teacherId: 't-ana', date: MONDAY, start: null, end: null, reason: 'Sick' };
const available = (start, end) => ({ id: 'av', teacherId: 't-sam', kind: 'available', weekday: 1, start, end });

/** Ana, in Toddlers 7:00 to 6:00, is out the whole day; Sam is a substitute with no usual time. */
function render(more = {}, blocks = []) {
    const base = smallCenter();
    const data = smallCenter({ teachers: [...base.teachers, SAM], absences: [OUT], usualBlocks: [...base.usualBlocks, ...blocks], ...more });
    return mount('c-kvell-stand-in', KvellStandIn, { data, date: MONDAY, teacherId: 't-ana' });
}
const row = (el, id) => {
    const button = el.shadowRoot.querySelector(`[data-teacher-id="${id}"][aria-describedby]`);
    const said = button.getAttribute('aria-describedby').split(' ').map((one) => el.shadowRoot.querySelector(`[id^="${one}"]`).textContent.trim());
    return { said, disabled: button.disabled || button.getAttribute('aria-disabled') === 'true' };
};

afterEach(() => {
    clearPage();
});

describe('SHOW-821 the stand-in list tells out, not available and outside their hours apart', () => {
    test('SHOW-821 not available for part of the day: the times it leaves uncovered', async () => {
        const el = render({ notHere: [away('t-sam', '13:00', '24:00')] });
        await flush();
        expect(row(el, 't-sam').said[1]).toBe('Not available from 1:00 PM: Toddlers from 1:00 PM to 6:00 PM would stay uncovered.');
    });

    test('SHOW-821 not available for any of it: said once, in a group of its own, and they can\'t be put in', async () => {
        const el = render({ notHere: [away('t-sam')] });
        await flush();
        expect(row(el, 't-sam')).toEqual({ said: ['Substitute', "Not available, so they can't take any of Ana Example's day."], disabled: true });
        expect(el.shadowRoot.textContent).toContain('Not available then');
    });

    test('SHOW-821 hours they gave that they are out for hold none of the day: outside the hours they gave, never "not available"', async () => {
        const out = { id: 'ab-sam', teacherId: 't-sam', date: MONDAY, start: '18:30', end: '19:30', reason: 'Appointment' };
        const el = render({ absences: [OUT, out] }, [available('18:30', '19:30')]);
        await flush();
        expect(row(el, 't-sam').said[1]).toBe("Outside the hours they gave, so they can't take any of Ana Example's day.");
        expect(el.shadowRoot.textContent.toLowerCase()).not.toContain('not available');
    });

    test('SHOW-823 a quiet line, read with the row, for whoever\'s times may have changed and nobody else', async () => {
        const el = render({ mayHaveChanged: ['t-sam'] });
        await flush();
        expect(row(el, 't-sam').said.at(-1)).toBe("The times they aren't available may have changed.");
        expect([...el.shadowRoot.querySelectorAll('[data-fact="older"]')]).toHaveLength(1);
    });
});
