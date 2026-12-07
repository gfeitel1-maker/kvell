import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { SCREENS } from '../screens';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// The screens are described once (screens.js): what each is called, and the navigation fields it
// takes. A field a screen takes that never reaches it would be dropped without a word.

const flush = () => Promise.resolve();
const q = (el, s) => el.shadowRoot.querySelector(s);

// One invented value for every navigation field any screen takes.
const VALUES = {
    roomId: 'r-tod',
    ageGroupId: 'tod',
    teacherId: 't-cara',
    requestId: 'req-1',
    recordAbsence: { date: MONDAY, reason: 'Sick', teacherId: 't-cara' },
    messageId: 'm-1'
};

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SHOW-21 every screen in one frame, described once', () => {
    test('every navigation field is known, and every screen that takes one names its component', () => {
        for (const screen of SCREENS) {
            for (const field of screen.takes) expect([screen.key, field, field in VALUES]).toEqual([screen.key, field, true]);
            if (screen.takes.length) expect([screen.key, typeof screen.component]).toEqual([screen.key, 'string']);
        }
    });

    // Each field by itself: Rooms opens a room or an age group, whichever was asked for.
    const fields = SCREENS.flatMap((s) => s.takes.map((field) => [s.key, field, s]));
    test.each(fields)('SHOW-21 every navigation field a screen takes reaches it: %s, %s', async (key, field, screen) => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = smallCenter();
        el.today = MONDAY;
        document.body.appendChild(el);
        await flush();
        q(el, 'c-kvell-home').dispatchEvent(new CustomEvent('navigate', { detail: { screen: key, [field]: VALUES[field] } }));
        await flush();
        expect(q(el, screen.component)[field]).toEqual(VALUES[field]);
    });

    test('SHOW-21 a field a screen doesn\'t take is not given to it; the next screen starts without the last one\'s', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = smallCenter();
        el.today = MONDAY;
        document.body.appendChild(el);
        await flush();
        q(el, 'c-kvell-home').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', teacherId: 't-cara', requestId: 'req-1' } }));
        await flush();
        q(el, 'c-kvell-leave').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers' } }));
        await flush();
        expect(q(el, 'c-kvell-teachers').teacherId ?? null).toBeNull();
    });
});
