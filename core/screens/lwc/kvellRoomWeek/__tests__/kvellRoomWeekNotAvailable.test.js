import { createElement } from 'lwc';
import KvellRoomWeek from 'c/kvellRoomWeek';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, watchBar } from 'kvell-test/testSupport';
import * as held from 'c/coverageHeld';

jest.mock('c/coverageHeld', () => {
    const real = jest.requireActual('c/coverageHeld');
    return { ...real, heldDay: jest.fn(real.heldDay) };
});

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

test('ROOMS-820 someone planned here only part of such a time is named only for that part', async () => {
    const data = smallCenter({ notHere: [{ teacherId: 't-ana', date: MONDAY, start: '09:00', end: '15:00' }] });
    // Ana is in Toddlers until 11:00 that day, then in the other room.
    const ana = data.usualBlocks.find((b) => b.teacherId === 't-ana' && b.kind === 'room' && b.weekday === 1);
    const other = data.rooms.find((r) => r.id !== 'r-tod').id;
    data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana').concat(
        { ...ana, id: 'b-early', end: '11:00' },
        { ...ana, id: 'b-late', roomId: other, start: '11:00', end: '15:00' }
    );
    const read = async (roomId) => {
        const el = watchBar(createElement('c-kvell-room-week', { is: KvellRoomWeek }));
        Object.assign(el, { data, today: MONDAY, roomId });
        document.body.appendChild(el);
        await flush();
        return [...el.shadowRoot.querySelectorAll(`.column[data-date="${MONDAY}"] .seg`)].map((s) => s.title).filter((t) => t.includes('Not available: Ana Example'));
    };
    const starts = (titles) => titles.map((t) => t.match(/\d{1,2}:\d\d [AP]M/)[0]);
    const here = starts(await read('r-tod'));
    expect(here).toContain('9:00 AM');
    expect(here.filter((t) => ['11:00 AM', '12:30 PM', '2:30 PM'].includes(t))).toEqual([]);
    clearPage();
    expect((await read(other)).length).toBeGreaterThan(0);
});

test('ROOMS-820 the week as if everyone could be there is one copy of the records, not one a day, so each day is planned once more and no oftener', async () => {
    const days = [0, 1, 2].map((i) => new Date(Date.parse(MONDAY) + i * 864e5).toISOString().slice(0, 10));
    const data = smallCenter({ notHere: days.map((date) => ({ teacherId: 't-ana', date, start: '09:00', end: '11:00' })) });
    // Ana is in Toddlers all three days.
    const ana = data.usualBlocks.find((b) => b.teacherId === 't-ana' && b.kind === 'room' && b.weekday === 1);
    data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana').concat([1, 2, 3].map((weekday) => ({ ...ana, id: `b-${weekday}`, weekday })));
    held.heldDay.mockClear();
    const el = watchBar(createElement('c-kvell-room-week', { is: KvellRoomWeek }));
    Object.assign(el, { data, today: MONDAY, roomId: 'r-tod' });
    document.body.appendChild(el);
    await flush();
    const copies = held.heldDay.mock.calls.map(([records]) => records).filter((records) => !records.notHere?.length);
    expect(copies.length).toBeGreaterThan(1);
    expect(copies.every((records) => records === copies[0])).toBe(true);
});
