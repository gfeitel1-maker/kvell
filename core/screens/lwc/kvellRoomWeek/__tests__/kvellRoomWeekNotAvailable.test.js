import { createElement } from 'lwc';
import KvellRoomWeek from 'c/kvellRoomWeek';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, watchBar } from 'kvell-test/testSupport';

// A room's week when someone planned in it isn't available (R61). Every name is invented.
afterEach(() => {
    clearPage();
});

test('ROOMS-820 a short stretch names who is planned there but not available, after who is present, and only there', async () => {
    const el = watchBar(createElement('c-kvell-room-week', { is: KvellRoomWeek }));
    Object.assign(el, { data: smallCenter({ notHere: [{ teacherId: 't-ana', date: MONDAY, start: '09:00', end: '11:00' }] }), today: MONDAY, roomId: 'r-tod' });
    document.body.appendChild(el);
    await flush();
    const read = [...el.shadowRoot.querySelectorAll(`.column[data-date="${MONDAY}"] .seg`)].map((s) => `${s.title} ${s.textContent} ${s.getAttribute('aria-label') ?? ''}`);
    const said = read.filter((t) => t.includes('Not available'));
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/9:00 AM.*Ben Sample.*Not available: Ana Example\./s);
});
