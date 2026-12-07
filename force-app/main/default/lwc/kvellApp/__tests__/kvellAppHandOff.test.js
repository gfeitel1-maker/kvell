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
        tellFrame('Not sent: the message to Ana Example was still saving its text when you left. Open it and send it again.');
        go(el, 'tosend');
        await flush();
        expect(q(el, '[data-note="frame"]').textContent).toBe('Not sent: the message to Ana Example was still saving its text when you left. Open it and send it again.');
    });
});

