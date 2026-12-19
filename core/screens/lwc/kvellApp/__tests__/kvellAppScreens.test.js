import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { SCREENS } from '../screens';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, openToday } from 'kvell-test/testSupport';

// The screens are described once (screens.js): what each is called, and the navigation fields it
// takes. A field a screen takes that never reaches it would be dropped without a word.

const q = (el, s) => el.shadowRoot.querySelector(s);

// One invented value for every navigation field any screen takes.
const VALUES = {
    roomId: 'r-tod',
    ageGroupId: 'tod',
    teacherId: 't-cara',
    requestId: 'req-1',
    recordAbsence: { date: MONDAY, reason: 'Sick', teacherId: 't-cara' },
    messageId: 'm-1',
    write: true,
    startSection: 'import'
};

afterEach(() => {
    clearPage();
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
        await openToday(el);
        q(el, 'c-kvell-home').dispatchEvent(new CustomEvent('navigate', { detail: { screen: key, [field]: VALUES[field] } }));
        await flush();
        expect(q(el, screen.component)[field]).toEqual(VALUES[field]);
    });

    test('SHOW-21 a field a screen doesn\'t take is not given to it; the next screen starts without the last one\'s', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = smallCenter();
        el.today = MONDAY;
        document.body.appendChild(el);
        await openToday(el);
        q(el, 'c-kvell-home').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', teacherId: 't-cara', requestId: 'req-1' } }));
        await flush();
        q(el, 'c-kvell-leave').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers' } }));
        await flush();
        expect(q(el, 'c-kvell-teachers').teacherId ?? null).toBeNull();
    });
});

describe('TEACH-58 SETUP-109 a new school year\'s first day, held by the frame for this tab', () => {
    test('TEACH-58 SETUP-109 TEACH-662 the day chosen in Setup reaches Setup, Teachers and the usual-rooms board on Rooms; Stop preparing the new year on Teachers clears it for both', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = smallCenter();
        el.today = MONDAY;
        document.body.appendChild(el);
        await openToday(el);
        q(el, 'c-kvell-home').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'setup' } }));
        await flush();
        expect(q(el, 'c-kvell-setup').from).toBe('');
        q(el, 'c-kvell-setup').dispatchEvent(new CustomEvent('newyear', { detail: { from: '2027-01-04' } }));
        await flush();
        expect(q(el, 'c-kvell-setup').from).toBe('2027-01-04');
        q(el, 'c-kvell-setup').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers' } }));
        await flush();
        expect(q(el, 'c-kvell-teachers').from).toBe('2027-01-04');
        // The board's teacher's card works from the same day as Teachers' (TEACH-662).
        q(el, 'c-kvell-teachers').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'rooms' } }));
        await flush();
        const board = q(el, 'c-kvell-rooms').shadowRoot.querySelector('c-kvell-usual-rooms');
        expect([q(el, 'c-kvell-rooms').from, board.from, board.shadowRoot.querySelector('c-kvell-teacher-card').from]).toEqual(['2027-01-04', '2027-01-04', '2027-01-04']);
        q(el, 'c-kvell-rooms').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers' } }));
        await flush();
        q(el, 'c-kvell-teachers').dispatchEvent(new CustomEvent('newyear', { detail: { from: '' } }));
        await flush();
        expect(q(el, 'c-kvell-teachers').from).toBe('');
    });
});
