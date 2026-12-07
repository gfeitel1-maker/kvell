import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { programCenter, MONDAY, SATURDAY } from '../../../../../../preview/testCenters';

// Special programs (D106) are entries of the day's rooms (R27). Until each screen shows them in its
// own way, every screen must still draw with them there: on an open day with a program running and
// a teacher covering it, and on a closed day with only a program running (R30).

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const q = (el, s) => el.shadowRoot.querySelector(s);

const data = () =>
    programCenter({
        covers: [
            { id: 'c1', teacherId: 't-ben', programId: 'p-club', date: MONDAY, start: '15:30', end: '18:00' },
            { id: 'c2', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' }
        ]
    });

async function render(today) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = data();
    el.today = today;
    document.body.appendChild(el);
    await flush();
    return el;
}

const go = async (el, detail) => {
    q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail }));
    await flush();
};

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    jest.restoreAllMocks();
});

describe('ACT-69 every screen draws with special programs among the day\'s rooms', () => {
    for (const today of [MONDAY, SATURDAY]) {
        test(`ACT-69 on ${today === MONDAY ? 'an open day with a program covered' : 'a closed day with only a program running'}`, async () => {
            const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
            const el = await render(today);
            for (const detail of [
                { screen: 'home' },
                { screen: 'calendar' },
                { screen: 'rooms' },
                { screen: 'teachers' },
                { screen: 'leave' },
                { screen: 'tosend' },
                { screen: 'setup' },
                { screen: 'room', roomId: 'r-pre' },
                { screen: 'teacher', teacherId: 't-ben' },
                { screen: 'teacher', teacherId: 't-ana' },
                { screen: 'day' }
            ]) {
                await go(el, detail);
                expect([detail.screen, Boolean(el.shadowRoot.querySelector('main, [role="main"], h1'))]).toEqual([detail.screen, true]);
            }
            for (const view of ['teachers', 'week', 'month', 'rooms']) {
                q(el, `[data-view="${view}"]`).click();
                await flush();
            }
            expect(errors).not.toHaveBeenCalled();
        });
    }

    test('ACT-69 a save of a special program or a day it is placed on goes to whatever holds the records, like any other kind', async () => {
        const el = await render(MONDAY);
        const sent = [];
        el.addEventListener('save', (e) => sent.push(e.detail.change));
        await go(el, { screen: 'calendar' });
        const program = { type: 'saveRecord', kind: 'program', record: { name: 'Story Hour', place: 'Library', start: '10:00', end: '11:00', staffNeeded: 1 } };
        const day = { type: 'removeRecord', kind: 'programDay', id: 'pd-gym' };
        const screen = q(el, 'c-kvell-school-year');
        screen.dispatchEvent(new CustomEvent('save', { detail: { change: program } }));
        screen.dispatchEvent(new CustomEvent('save', { detail: { change: day } }));
        expect(sent).toEqual([program, day]);
    });
});
