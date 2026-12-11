// Saves that outlive their screen are answered by the frame (SHOW-134). Every name here is invented.
import KvellApp from 'c/kvellApp';
import { kept } from 'c/kvellDraft';
import { tellFrame } from 'c/kvellAutosave';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { resetPage, mount } from 'kvell-test/testSupport';

function render() {
    return mount('c-kvell-app', KvellApp, { data: smallCenter(), today: MONDAY });
}

// Its own strength (two microtasks), not testSupport's flush: a screen inside the app renders after the app does.
const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
};
const q = (el, s) => el.shadowRoot.querySelector(s);
const go = (el, screen) => q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
});

describe('SHOW-134 a save waiting when its screen goes', () => {
    test('SHOW-134 is still answered by the frame: a change finished after it is sent, a refusal kept refused', async () => {
        const el = render();
        const sent = [];
        el.addEventListener('save', (e) => sent.push(e.detail.change));
        go(el, 'rooms');
        await flush();
        const rooms = q(el, 'c-kvell-rooms').shadowRoot;
        rooms.querySelector('[data-list="rooms"] button.kv-row[data-id="r-tod"]').click();
        await flush();
        const field = (name, value) => {
            const input = rooms.querySelector(`[data-field="${name}"]`);
            input.value = value;
            input.dispatchEvent(new CustomEvent('input'));
            input.dispatchEvent(new CustomEvent('change'));
        };
        field('name', 'Renamed');
        await flush();
        field('childCount', '9');
        await flush();
        expect(sent).toHaveLength(1);
        // Another screen: Rooms goes while its save waits, the later change kept.
        go(el, 'leave');
        await flush();
        expect(q(el, 'c-kvell-rooms')).toBeNull();
        el.saved = { token: sent[0].token, ok: true };
        await flush();
        expect(sent).toHaveLength(2);
        expect(sent[1].record).toMatchObject({ id: 'r-tod', name: 'Renamed', childCount: 9 });
        // Refused while Rooms is gone: kept, refused.
        el.saved = { token: sent[1].token, ok: false, error: 'No.' };
        await flush();
        expect(kept('rooms:room:r-tod')).toMatchObject({ refused: true, draft: { name: 'Renamed', childCount: '9' } });
    });
});

describe('SHOW-134 words a screen leaves', () => {
    test('SHOW-134 words a screen left as it went are said in the frame', async () => {
        const el = render();
        tellFrame("The message to Ana Example wasn't sent because it was still saving. Please send it again.");
        go(el, 'tosend');
        await flush();
        expect(q(el, '[data-note="frame"]').textContent).toBe("The message to Ana Example wasn't sent because it was still saving. Please send it again.");
    });
});


describe('SETUP-62 SHOW-134 the center held on Today and in Setup is one and the same', () => {
    const fresh = () => {
        const data = { ...smallCenter(), ageGroups: [], rooms: [], teachers: [], usualBlocks: [], covers: [], absences: [] };
        data.center = { id: 'ctr', name: 'New Center', openWeekdays: [1, 2, 3, 4, 5], specialDays: [], absenceReasons: [] };
        return data;
    };
    const settle = async () => {
        for (let i = 0; i < 4; i++) await flush();
    };
    const onToday = (el) => q(q(el, 'c-kvell-first-run'), 'c-kvell-setup');
    const inSetup = (el) => q(el, 'c-kvell-setup');
    const type = async (form, name, value) => {
        const box = q(form, `[data-field="${name}"]`);
        box.value = value;
        box.dispatchEvent(new CustomEvent('input'));
        box.dispatchEvent(new CustomEvent('change'));
        await settle();
    };
    const start = async () => {
        const el = mount('c-kvell-app', KvellApp, { data: fresh(), today: MONDAY });
        const sent = [];
        el.addEventListener('save', (e) => sent.push(e.detail.change));
        await settle();
        return { el, sent };
    };
    const move = async (el, screen) => {
        go(el, screen);
        await settle();
    };

    test('SETUP-62 typed in Setup, still there on Today, on Rooms and back in Setup, with Setup\'s other drafts', async () => {
        const { el } = await start();
        await move(el, 'setup');
        await type(inSetup(el), 'openTime', '07:00');
        q(inSetup(el), '[data-section="reasons"]').click();
        await settle();
        const reason = q(inSetup(el), '.new-reason');
        reason.value = 'Jury duty';
        reason.dispatchEvent(new CustomEvent('input'));
        await settle();
        await move(el, 'home');
        q(q(el, 'c-kvell-first-run'), '[data-step="center"]').click();
        await settle();
        expect(q(onToday(el), '[data-field="openTime"]').value).toBe('07:00');
        await move(el, 'rooms');
        await move(el, 'setup');
        expect(q(inSetup(el), '[data-field="openTime"]').value).toBe('07:00');
        q(inSetup(el), '[data-section="reasons"]').click();
        await settle();
        expect(q(inSetup(el), '.new-reason').value).toBe('Jury duty');
    });

    test('SETUP-62 typed in both, the newest is kept; what was cleared stays cleared', async () => {
        const { el } = await start();
        await move(el, 'setup');
        await type(inSetup(el), 'openTime', '07:00');
        await move(el, 'home');
        await type(onToday(el), 'closeTime', '18:00');
        await move(el, 'setup');
        expect(['openTime', 'closeTime'].map((k) => q(inSetup(el), `[data-field="${k}"]`).value)).toEqual(['07:00', '18:00']);
        await type(inSetup(el), 'openTime', '');
        await type(inSetup(el), 'closeTime', '');
        await move(el, 'home');
        await move(el, 'setup');
        expect(['openTime', 'closeTime'].map((k) => q(inSetup(el), `[data-field="${k}"]`).value)).toEqual(['', '']);
    });

    test('SETUP-62 typed on Today, still there in Setup; left there half done, its row says so', async () => {
        const { el } = await start();
        await type(onToday(el), 'openTime', '07:00');
        q(q(el, 'c-kvell-first-run'), '[data-action="next"]').click();
        await settle();
        expect(q(q(el, 'c-kvell-first-run'), '[data-step="center"] .kv-tag').textContent).toBe('Not saved yet');
        await move(el, 'setup');
        expect(q(inSetup(el), '[data-field="openTime"]').value).toBe('07:00');
        await move(el, 'rooms');
        expect(kept('setup:center')).toMatchObject({ draft: { openTime: '07:00' } });
    });

    test('SHOW-134 saved on Today, refused once Setup shows: kept there to try again', async () => {
        const { el, sent } = await start();
        await type(onToday(el), 'openTime', '07:00');
        await type(onToday(el), 'closeTime', '18:00');
        const zone = q(onToday(el), '[data-field="timeZone"]');
        zone.value = 'America/Chicago';
        zone.dispatchEvent(new CustomEvent('change'));
        zone.dispatchEvent(new CustomEvent('blur'));
        zone.dispatchEvent(new CustomEvent('focusout'));
        await settle();
        expect(sent).toHaveLength(1);
        await move(el, 'setup');
        el.saved = { token: sent[0].token, ok: false, error: 'No.' };
        await settle();
        expect([q(inSetup(el), '[data-field="closeTime"]').value, Boolean(q(inSetup(el), '[data-action="try-again"]'))]).toEqual(['18:00', true]);
        expect(sent).toHaveLength(1);
    });

    test('SETUP-62 a wrong email held in Setup shows on Today, to be fixed', async () => {
        const { el } = await start();
        expect(q(onToday(el), '[data-field="kvellEmail"]')).toBeNull();
        await move(el, 'setup');
        await type(inSetup(el), 'kvellEmail', 'kvell@');
        await move(el, 'home');
        expect(q(onToday(el), '[data-field="kvellEmail"]').getAttribute('aria-invalid')).toBe('true');
        await type(onToday(el), 'kvellEmail', '');
        expect(q(onToday(el), '[data-field="kvellEmail"]').getAttribute('aria-invalid')).not.toBe('true'); // it stays while being fixed
    });
});
