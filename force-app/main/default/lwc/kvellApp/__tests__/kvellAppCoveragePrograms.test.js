import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { programCenter, SATURDAY, MONDAY } from '../../../../../../preview/testCenters';

// Coverage on a closed Saturday with the Saturday Family Gym running (D106, R30), nobody covering
// it yet. Invented.

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const q = (el, s) => el.shadowRoot.querySelector(s);

async function render() {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = programCenter();
    el.today = SATURDAY;
    document.body.appendChild(el);
    await flush();
    q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
    await flush();
    return el;
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('ACT-72 ACT-73 staffing a special program from Coverage', () => {
    test('ACT-73 a short program stretch opens Assign cover for it, and choosing a teacher saves a cover naming the program, never a room', async () => {
        const el = await render();
        const day = q(el, 'c-kvell-daily-view');
        expect(day.shadowRoot.querySelector('.program-runs').textContent).toBe('Saturday Family Gym runs 9:00 AM to 12:00 PM.');
        day.shadowRoot.querySelector('button.seg[data-room-id="p-gym"][data-assign="true"]').click();
        await flush();
        const panel = el.shadowRoot.querySelector('c-kvell-cover-panel');
        expect(panel.request).toMatchObject({ roomId: 'p-gym', start: '09:00', end: '12:00' });
        expect(panel.options.length).toBeGreaterThan(0);
        const sent = [];
        el.addEventListener('save', (e) => sent.push(e.detail.change));
        panel.dispatchEvent(new CustomEvent('choose', { detail: { teacherId: 't-ana' } }));
        await flush();
        expect(sent).toHaveLength(1);
        expect(sent[0].type).toBe('addCover');
        expect(sent[0].cover).toMatchObject({ teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' });
        expect(sent[0].cover.roomId).toBeUndefined();
    });

    test('ACT-72 a program\'s name on the grid opens the Calendar, where it is set up; a room\'s still opens its week', async () => {
        const el = await render();
        q(el, 'c-kvell-daily-view').dispatchEvent(new CustomEvent('openroom', { detail: { roomId: 'p-gym' } }));
        await flush();
        expect(q(el, 'c-kvell-school-year')).not.toBeNull();
        q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
        await flush();
        q(el, 'c-kvell-daily-view').dispatchEvent(new CustomEvent('openroom', { detail: { roomId: 'r-tod' } }));
        await flush();
        expect(q(el, 'c-kvell-room-week')).not.toBeNull();
    });
});

describe('SHOW-132 after a cover saves, the link to the next one under names a room or a special program', () => {
    test('SHOW-132 "Next special program under" when the next under is a program, in the center\'s words; a room still "Next room under"', async () => {
        for (const [words, said] of [[undefined, 'Next special program under'], [{ program: 'event', programs: 'events', under: 'short' }, 'Next event short']]) {
            const data = programCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }], ...(words ? { words } : {}) });
            const el = createElement('c-kvell-app', { is: KvellApp });
            el.data = data;
            el.today = MONDAY;
            document.body.appendChild(el);
            await flush();
            q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
            await flush();
            let token;
            el.addEventListener('save', (e) => (token = e.detail.change.token));
            q(el, 'c-kvell-daily-view').dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
            await flush();
            q(el, 'c-kvell-cover-panel').dispatchEvent(new CustomEvent('choose', { detail: { teacherId: 't-cara' } }));
            await flush();
            el.data = { ...data, covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] };
            el.saved = { token, ok: true, error: null };
            await flush();
            // Pre-K is covered; the After-School Club is still short from 3:30 PM.
            expect(q(el, '[data-action="next-under"]').textContent).toBe(said);
            document.body.removeChild(el);
        }
    });
});
