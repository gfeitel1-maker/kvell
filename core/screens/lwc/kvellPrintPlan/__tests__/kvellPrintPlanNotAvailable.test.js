import { createElement } from 'lwc';
import KvellPrintPlan from 'c/kvellPrintPlan';
import { planText } from 'c/kvellPrintDay';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { clearPage } from 'kvell-test/testSupport';

// The Daily summary when someone planned isn't available (R61). Every name is invented.
const notHere = [{ teacherId: 't-ana', date: MONDAY, start: '09:00', end: '11:00' }];

function render(data) {
    const el = createElement('c-kvell-print-plan', { is: KvellPrintPlan });
    Object.assign(el, { data, today: MONDAY, which: 'summary' });
    document.body.appendChild(el);
    return el.shadowRoot;
}

afterEach(() => {
    clearPage();
});

test('SETUP-820 the summary has a part for who isn\'t available, and names them on their room\'s line', () => {
    const page = render(smallCenter({ notHere }));
    const part = page.querySelector('[data-part="away"]');
    expect([part.querySelector('h2').textContent, part.querySelector('p').textContent]).toEqual(['Not available today', 'Ana Example']);
    expect(page.textContent).toContain('1 of 2 (1 under), 9:00 AM to 11:00 AM; not available: Ana Example');
    const { text } = planText(smallCenter({ notHere }), MONDAY, 'summary');
    expect(text).toContain('Not available today: Ana Example');
});

test('SETUP-820 with nobody, the summary has no such part', () => {
    expect(render(smallCenter()).querySelector('[data-part="away"]')).toBeNull();
    expect(planText(smallCenter(), MONDAY, 'summary').text).not.toMatch(/not available/i);
});
