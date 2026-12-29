// CI runs this suite in the required full Jest job. Each gate exercises the actual component.
const { createElement } = require('lwc');
const Board = require('c/kvellUsualRooms').default;
const { smallCenter, MONDAY } = require('kvell-test/testCenters');
const { flush, clearPage } = require('kvell-test/testSupport');

afterEach(clearPage);
const facts = { workingWeeks: [1, 2, 3, 5, 7, 8], preference: 'Ages 5–7', certifications: ['First aid', 'CPR'] };
function records(info = facts) {
    return {
        ...smallCenter(), usualBlocks: [], teachers: [
            { id: 'a', name: 'Alex West', role: 'Instructor', active: true, placementFacts: info },
            { id: 'b', name: 'Alex West', role: 'Specialist', active: true, placementFacts: { otherRole: true } }
        ]
    };
}
async function mount(data = records()) {
    const el = createElement('c-kvell-usual-rooms', { is: Board });
    el.today = MONDAY;
    el.data = data;
    globalThis.document.body.appendChild(el);
    await flush();
    const root = el.shadowRoot;
    const scope = s => /data-fact|weekline|calendar/.test(s) ? root.querySelector('c-kvell-person-popup').shadowRoot : root;
    const one = s => scope(s).querySelector(s);
    const all = s => [...scope(s).querySelectorAll(s)];
    const open = async () => {
        one('.card-name').click();
        await flush();
    };
    return { el, root, one, all, open };
}

test('01 Shared board and single visible unplaced name', async () => {
    const { all } = await mount();
    expect(all('.kv-placement .column_out .card-name').map(n => n.textContent)).toEqual(['Alex West']);
    expect(all('[data-fact]')).toHaveLength(0);
    expect(all('.kv-dot, .kv-dots')).toHaveLength(0);
    const rooms = all('.group .column');
    expect(rooms.length).toBeGreaterThan(0);
    for (const room of rooms) {
        expect(room.querySelectorAll('.card')).toHaveLength(0);
        expect(room.querySelector('.kv-placement-space').getAttribute('aria-hidden')).toBe('true');
    }
});

test('02 Other roles expand and collapse without losing anyone', async () => {
    const { all, one } = await mount();
    for (const count of [2, 1]) {
        one('[data-tray="other"]').click();
        await flush();
        expect(all('.card-name')).toHaveLength(count);
        expect(one('[data-tray="unplaced"] .kv-small-muted').textContent).toBe('1');
        expect(one('[data-tray="other"]').getAttribute('aria-expanded')).toBe(String(count === 2));
    }
});

test('03 Seasonal weeks use compact runs, preserving gaps and the eighth week', async () => {
    const { all, open } = await mount();
    await open();
    expect(all('.weekline .on').map(n => n.textContent)).toEqual(['1', '2', '3', '5', '7', '8']);
    expect(all('[data-fact] b').map(n => n.textContent)).toEqual(['Instructor', 'Not placed', 'Ages 5–7', 'First aid · CPR']);
});

test('04 Missing optional facts never create sample qualifications', async () => {
    const { all, open } = await mount(records({}));
    await open();
    expect(all('[data-fact] b').map(n => n.textContent)).toEqual(['Instructor', 'Not placed', 'No days yet']);
});

test('05 Each detail opens the same record by ID even for a duplicate name', async () => {
    const { el, one, all, open } = await mount();
    const opened = jest.fn();
    el.addEventListener('openteacher', opened);
    one('[data-tray="other"]').click();
    await flush();
    for (let n = 0; n < 4; n++) {
        await open();
        expect(opened).toHaveBeenCalledTimes(n);
        all('[data-fact]')[n].click();
        await flush();
        expect(opened.mock.calls[n][0].detail.teacherId).toBe('a');
    }
    all('.card-name')[1].click();
    await flush();
    one('[data-fact]').click();
    expect(opened.mock.calls[4][0].detail.teacherId).toBe('b');
});

test('06 Escape dismisses and restores the exact opener', async () => {
    const { root, one, open } = await mount();
    await open();
    one('[data-fact]').dispatchEvent(new globalThis.KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    await flush();
    expect(one('[data-fact]')).toBeNull();
    expect(root.activeElement).toBe(one('.card-name'));
});

test('07 Refreshed records dismiss stale personal details', async () => {
    const { el, one, open } = await mount();
    await open();
    el.data = records({});
    await flush();
    expect(one('[data-fact]')).toBeNull();
});

test('08 Keyboard move remains available and cancellation restores the unplaced card', async () => {
    const { one, open } = await mount();
    await open();
    one('[data-action="move-to"]').click();
    await flush();
    expect(one('[data-fact]')).toBeNull();
    one('[data-action="cancel-move"]').click();
    await flush();
    expect(one('.column_out .card-name').textContent).toBe('Alex West');
});

test('09 Search can find an otherwise collapsed person', async () => {
    const data = records();
    data.teachers[1].name = 'Kit Gray';
    const { el, all } = await mount(data);
    el.query = 'Kit Gray';
    await flush();
    expect(all('.column_out .card-name').map(n => n.textContent)).toContain('Kit Gray');
});

test('10 No shifts and no work weeks are distinct, and strings remain plain text', async () => {
    const { one, all, open } = await mount(records({ workingWeeks: [], preference: '<b>Blue</b>' }));
    await open();
    expect(all('[data-fact] b').map(n => n.textContent)).toEqual(['Instructor', 'Not placed', '<b>Blue</b>']);
    expect(one('.calendar').getAttribute('aria-label')).toBe('No working weeks');
    expect(one('[data-fact] b b')).toBeNull();
});

test('Primary and secondary trays toggle independently and never duplicate a person', async () => {
    const { one, all } = await mount();
    const primary = one('[data-tray="unplaced"]');
    const secondary = one('[data-tray="other"]');
    primary.click();
    await flush();
    expect(primary.getAttribute('aria-expanded')).toBe('false');
    secondary.click();
    await flush();
    expect(all('.column_out .card-name')).toHaveLength(1);
    expect(primary.getAttribute('aria-expanded')).toBe('false');
    primary.click();
    await flush();
    expect(new Set(all('.column_out .card').map(c => c.dataset.key)).size).toBe(2);
});

test('Scrolling a person beyond the sticky tray dismisses the popup even inside the viewport', async () => {
    const { one, open } = await mount();
    const name = one('.column_out .card-name');
    name.closest('.column_out').getBoundingClientRect = () => ({ top: 120, bottom: 220, height: 100 });
    name.getBoundingClientRect = () => ({ top: 132, bottom: 176 });
    await open();
    expect(one('[data-fact]')).not.toBeNull();
    name.getBoundingClientRect = () => ({ top: 60, bottom: 104 });
    name.closest('.column_out').dispatchEvent(new globalThis.Event('scroll'));
    await flush();
    expect(one('[data-fact]')).toBeNull();
    expect(name.getAttribute('aria-expanded')).toBe('false');
});
