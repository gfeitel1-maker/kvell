import { createElement } from 'lwc';
import KvellTeacherCard from 'c/kvellTeacherCard';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

// The card's Week when someone isn't available (R61). Ana is in Toddlers 7:00 to 6:00 on Monday; every name is invented.
afterEach(() => {
    resetPage();
});

test('TEACH-820 the card\'s Week says Not available alone for a day that is all such time, and otherwise when they are there', async () => {
    const el = createElement('c-kvell-teacher-card', { is: KvellTeacherCard });
    const notHere = [{ teacherId: 't-ana', date: MONDAY, start: '13:00', end: '18:00' }, { teacherId: 't-ana', date: TUESDAY, start: '00:00', end: '24:00' }];
    Object.assign(el, { data: smallCenter({ notHere }), today: MONDAY, focusBack: () => null });
    document.body.appendChild(el);
    el.open('t-ana');
    await flush();
    el.shadowRoot.querySelector('[data-fold="week"]').click();
    await flush();
    const said = [...el.shadowRoot.querySelectorAll('[data-glance-day]')].map((d) => d.querySelector('.kv-row-what span').textContent);
    expect(said[0]).toContain('7:00 AM to 1:00 PM');
    expect(said[1]).toBe('Not available');
});
