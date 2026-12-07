// Saves that outlive their screen are answered by the frame (SHOW-134). Every name here is invented.
import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { forgetKept, kept } from 'c/kvellDraft';
import { forgetOrphans, tellFrame } from 'c/kvellAutosave';
import { send, NO_SAVES, forgetSent } from 'c/kvellSaveTracker';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

function render() {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = smallCenter();
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
};
const q = (el, s) => el.shadowRoot.querySelector(s);
const go = (el, screen) => q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    forgetKept();
    forgetOrphans();
    forgetSent();
    jest.useRealTimers();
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

describe('SHOW-134 no save waits for ever', () => {
    test('SHOW-134 a save never answered is answered as refused after a minute, said in the frame, so Try again is offered', async () => {
        jest.useFakeTimers();
        const el = render();
        go(el, 'rooms');
        await Promise.resolve();
        const { change } = send(NO_SAVES, { type: 'saveRecord' }, { key: 'rooms:room:r-tod' }, 'rooms');
        jest.advanceTimersByTime(45000);
        expect(el.saved?.token).not.toBe(change.token);
        jest.advanceTimersByTime(30000);
        expect(el.saved).toEqual({ token: change.token, ok: false, error: "Kvell didn't hear back about that save; check it, then Try again.", said: null });
        await Promise.resolve();
        expect(q(el, '[data-note="frame"]').textContent).toBe("Kvell didn't hear back about that save; check it, then Try again.");
        // Given up on once: never answered twice.
        const before = el.saved;
        jest.advanceTimersByTime(60000);
        expect(el.saved).toBe(before);
    });

    test('SHOW-134 a save answered in time is never given up on', async () => {
        jest.useFakeTimers();
        const el = render();
        const { change } = send(NO_SAVES, { type: 'saveRecord' }, {}, 'rooms');
        el.saved = { token: change.token, ok: true };
        jest.advanceTimersByTime(120000);
        expect(el.saved).toEqual({ token: change.token, ok: true });
    });

    test('SHOW-134 words a screen left as it went are said in the frame', async () => {
        const el = render();
        tellFrame('Not sent: the message to Ana Example was still saving its text when you left. Open it and send it again.');
        go(el, 'tosend');
        await flush();
        expect(q(el, '[data-note="frame"]').textContent).toBe('Not sent: the message to Ana Example was still saving its text when you left. Open it and send it again.');
    });
});

