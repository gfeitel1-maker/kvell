import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, saves, resetPage } from 'kvell-test/testSupport';

// D197, R45: "Schedules repeat" in Setup, The center (SETUP-183). Every name is invented.
function center(extra = {}) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', name: 'Maple Street', timeZone: 'America/New_York', absenceReasons: [], specialDays: [], ...extra };
    return data;
}

function render(data = center()) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);

afterEach(() => {
    resetPage();
});

describe('SETUP-183 R45 schedules that repeat over several weeks, chosen in The center', () => {
    test('SETUP-183 every week by default, 2 to 8 weeks offered; a choice saves with the center and says what it means', async () => {
        const el = render();
        const saved = saves(el);
        const list = $(el, 'select[data-field="cycleWeeks"]');
        expect([...list.options].map((o) => [o.value, o.textContent])).toEqual([
            ['1', 'Every week'], ['2', '2 weeks'], ['3', '3 weeks'], ['4', '4 weeks'], ['5', '5 weeks'], ['6', '6 weeks'], ['7', '7 weeks'], ['8', '8 weeks']
        ]);
        expect(list.value).toBe('1');
        expect($(el, '#cycle-hint, [id^="cycle-hint"]')).toBeNull();
        list.value = '4';
        list.dispatchEvent(new CustomEvent('change'));
        await flush();
        const [change] = saved();
        expect(change.record).toMatchObject({ id: 'ctr', cycleWeeks: 4 });
        expect($(el, 'select[data-field="cycleWeeks"]').getAttribute('aria-describedby')).toBeTruthy();
        expect(el.shadowRoot.textContent).toContain('Coverage shows which week of the 4 each date is; set it there. A usual block can then be in some weeks only.');
    });

    test('SETUP-183 a center that never chose sends nothing for it when the rest of the center is saved', async () => {
        const el = render();
        const saved = saves(el);
        const name = $(el, 'input[data-field="name"]');
        name.value = 'Maple Street East';
        name.dispatchEvent(new CustomEvent('input'));
        name.dispatchEvent(new CustomEvent('change'));
        await flush();
        const [change] = saved();
        expect(change.record.name).toBe('Maple Street East');
        expect('cycleWeeks' in change.record).toBe(false);
    });

    test('SETUP-183 a center on a cycle shows it chosen, and going back to every week sends 1', async () => {
        const el = render(center({ cycleWeeks: 2 }));
        const saved = saves(el);
        const list = $(el, 'select[data-field="cycleWeeks"]');
        expect([...list.options].find((o) => o.selected).value).toBe('2');
        list.value = '1';
        list.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(saved()[0].record).toMatchObject({ cycleWeeks: 1 });
    });
});
