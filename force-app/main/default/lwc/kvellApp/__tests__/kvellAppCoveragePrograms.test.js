import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { programCenter, SATURDAY } from '../../../../../../preview/testCenters';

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
