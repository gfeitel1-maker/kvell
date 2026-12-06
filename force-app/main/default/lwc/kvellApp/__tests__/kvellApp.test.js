import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

function render(data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }] })) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const view = (el) => el.shadowRoot.querySelector('c-kvell-daily-view');
const nav = (el, which) => el.shadowRoot.querySelector(`[data-nav="${which}"]`);
const flush = () => Promise.resolve();

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('Kvell app shell', () => {
    test('ACT-1 opens on today and plans it', () => {
        const el = render();
        expect(el.shadowRoot.querySelector('.date').textContent).toBe('Monday, December 7, 2026');
        expect(view(el).plan.date).toBe(MONDAY);
        expect(view(el).rooms).toHaveLength(2);
        expect(nav(el, 'today').disabled).toBe(true);
    });

    test('ACT-1 ACT-2 moving between days plans the new day and asks for its records', async () => {
        const el = render();
        const needed = jest.fn();
        el.addEventListener('needdata', needed);
        nav(el, 'next').click();
        await flush();
        expect(view(el).plan.date).toBe(TUESDAY);
        expect(nav(el, 'today').disabled).toBe(false);
        expect(needed.mock.calls[0][0].detail).toEqual({ date: TUESDAY });
        nav(el, 'previous').click();
        nav(el, 'previous').click();
        await flush();
        expect(view(el).plan.date).toBe('2026-12-06');
        nav(el, 'today').click();
        await flush();
        expect(view(el).plan.date).toBe(MONDAY);
    });

    test('ACT-5 ACT-6 choosing an under stretch opens Assign cover; choosing a teacher asks to save that cover', async () => {
        const el = render();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        const panel = el.shadowRoot.querySelector('c-kvell-cover-panel');
        expect(panel.options.map((o) => o.name)).toEqual(['Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
        panel.dispatchEvent(new CustomEvent('choose', { detail: { teacherId: 't-cara' } }));
        await flush();
        expect(saved.mock.calls[0][0].detail).toEqual({
            change: { type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' } }
        });
        expect(el.shadowRoot.querySelector('c-kvell-cover-panel')).toBeNull();
    });

    test('ACT-5 SHOW-15 closing the panel, or moving to another day, puts it away', async () => {
        const el = render();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        el.shadowRoot.querySelector('c-kvell-cover-panel').dispatchEvent(new CustomEvent('close'));
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-cover-panel')).toBeNull();
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        nav(el, 'next').click();
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-cover-panel')).toBeNull();
        expect(saved).not.toHaveBeenCalled();
    });

    test('new data replans the same day; before any data, nothing is planned', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        document.body.appendChild(el);
        expect(view(el).plan).toBeUndefined();
        expect(el.shadowRoot.querySelector('.date').textContent).toBe('');
        el.today = MONDAY;
        el.data = smallCenter();
        await flush();
        expect(view(el).plan.rooms.find((r) => r.roomId === 'r-pre').under).toEqual([]);
        expect(el.data.rooms).toHaveLength(2);
        expect(el.today).toBe(MONDAY);
    });
});

describe('Kvell app shell, records not yet loaded', () => {
    test('ACT-2 a day outside the records held says Loading instead of planning without them', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = { ...smallCenter(), range: { from: MONDAY, to: TUESDAY } };
        el.today = MONDAY;
        document.body.appendChild(el);
        expect(view(el).plan.date).toBe(MONDAY);
        nav(el, 'previous').click();
        await flush();
        expect(view(el)).toBeNull();
        expect(el.shadowRoot.querySelector('.loading').textContent).toBe('Loading…');
        el.data = { ...smallCenter(), range: { from: '2026-11-29', to: TUESDAY } };
        await flush();
        expect(view(el).plan.date).toBe('2026-12-06');
    });
});
