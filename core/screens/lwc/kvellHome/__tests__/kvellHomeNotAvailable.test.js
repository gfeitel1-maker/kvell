import KvellHome from 'c/kvellHome';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, resetPage, mount } from 'kvell-test/testSupport';

// Who is planned this week while they aren't available (R61), in Time off's pop-up. Every name is invented.
const away = (teacherId, start = '00:00', end = '24:00', date = MONDAY) => ({ teacherId, date, start, end });

async function open(more) {
    const el = mount('c-kvell-home', KvellHome, { data: smallCenter(more), today: MONDAY, now: null });
    const count = el.shadowRoot.querySelector('[data-count="timeOff"]');
    const said = count.textContent.replace(/\s+/g, ' ').trim();
    count.click();
    await flush();
    return { el, said };
}

afterEach(() => {
    resetPage();
});

test('SHOW-826 listed under Not available with their times, after who is out, counted nowhere; a name opens their week', async () => {
    const { el, said } = await open({ notHere: [away('t-ben', '09:00', '10:00'), away('t-ana', '13:00', '16:00')] });
    const list = el.shadowRoot.querySelector('[data-list="away"]');
    expect(el.shadowRoot.querySelector('h3.kv-title').textContent).toBe('Not available');
    expect([...list.querySelectorAll('li')].map((li) => [li.querySelector('button').textContent, li.querySelector('.out-day').textContent])).toEqual([
        ['Ana Example', 'Mon, Dec 7: 1:00 PM to 4:00 PM'],
        ['Ben Sample', 'Mon, Dec 7: 9:00 AM to 10:00 AM']
    ]);
    expect(el.shadowRoot.querySelector('[data-note="no-one-out"]')).not.toBeNull();
    resetPage();
    expect((await open({})).said).toBe(said);
});

test('SHOW-826 a name there opens their week', async () => {
    const { el } = await open({ notHere: [away('t-ana', '13:00', '16:00')] });
    const go = jest.fn();
    el.addEventListener('navigate', go);
    el.shadowRoot.querySelector('[data-list="away"] button').click();
    await flush();
    expect(go.mock.calls.map(([e]) => e.detail)).toEqual([{ screen: 'teacher', teacherId: 't-ana', weekOf: MONDAY }]);
});

test('SHOW-826 with nobody planned then, there is no such part', async () => {
    const { el } = await open({ notHere: [away('t-ana', '00:00', '24:00', TUESDAY)] });
    expect(el.shadowRoot.querySelector('[data-list="away"]')).toBeNull();
    expect(el.shadowRoot.textContent).not.toContain('Not available');
});
