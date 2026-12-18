import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, placeIn } from 'kvell-test/testSupport';

// After a cover saves on Coverage: the same teacher for the room's other times under (the morning
// test's friction 2), and what the room's pop-up is given to show a substitute's phone.

const q = (el, s) => el.shadowRoot.querySelector(s);
const all = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const view = (el) => q(el, 'c-kvell-daily-view');
const absent = (id, start, end) => ({ id, teacherId: 't-ben', date: MONDAY, start, end });
const cover = (id, start, end) => ({ id, teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start, end });

/** Toddlers is under while Ben is out; Cara floats all day. */
function center(...times) {
    return smallCenter({ absences: times.map(([start, end], i) => absent(`a${i}`, start, end)) });
}

async function renderDay(data) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
    await flush();
    return el;
}

/** Every save sent, as its change. */
function saves(el) {
    const sent = [];
    el.addEventListener('save', (e) => sent.push(e.detail.change));
    return sent;
}

/**
 * The room's pop-up on Toddlers for the time given, with Cara placed; returns the change sent. The pop-up
 * stays open once someone is placed (SHOW-209); `close` closes it, for what the board offers behind it.
 */
async function chooseCara(el, sent, start, end, close = true) {
    view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-tod', start, end } }));
    await flush();
    placeIn(q(el, 'c-kvell-room-popup'), 't-cara');
    await flush();
    if (close) {
        q(el, 'c-kvell-room-popup').dispatchEvent(new CustomEvent('close'));
        await flush();
    }
    return sent.at(-1);
}

const offers = (el) => all(el, '.also button').map((b) => b.textContent);

afterEach(() => {
    clearPage();
});

describe('ACT-65 after a cover saves, the same teacher for the room\'s other times under', () => {
    test('ACT-65 SHOW-209 SHOW-24 in the room\'s pop-up, still open: offered there, saved from there, focus kept in it', async () => {
        const data = center(['09:00', '10:00'], ['11:00', '11:30'], ['15:00', '16:00']);
        const el = await renderDay(data);
        const sent = saves(el);
        const first = await chooseCara(el, sent, '09:00', '10:00', false);
        const popup = q(el, 'c-kvell-room-popup');
        const inside = (s) => popup.shadowRoot.querySelector(s);
        // Placed: focus is on its Search, for the next person.
        expect(popup.shadowRoot.activeElement).toBe(inside('input.search'));
        el.data = { ...data, covers: [cover('c1', '09:00', '10:00')] };
        el.saved = { token: first.token, ok: true, error: null };
        await flush();
        expect(inside('.preview-idle').textContent).toBe('Cara Float is now covering Toddlers, 9:00 AM to 10:00 AM.');
        const here = () => [...popup.shadowRoot.querySelectorAll('.preview [data-action^="also"]')].map((b) => b.textContent);
        expect(here()).toEqual(['Also cover Toddlers 11:00 AM to 11:30 AM with Cara Float', 'Also cover Toddlers 3:00 PM to 4:00 PM with Cara Float', 'Cover all 2 with Cara Float']);
        inside('[data-action="also"][data-start="11:00"]').click();
        await flush();
        const again = sent.at(-1);
        expect([again.type, again.cover.start, again.cover.end]).toEqual(['addCover', '11:00', '11:30']);
        // Sent, so no longer offered; focus moves on to what is left, in the pop-up.
        expect(here()).toEqual(['Also cover Toddlers 3:00 PM to 4:00 PM with Cara Float']);
        expect(popup.shadowRoot.activeElement).toBe(inside('[data-action="also"][data-start="15:00"]'));
    });

    test('ACT-65 offered only once the cover saved, for the times the facts show them free; one click saves it through the door like any cover', async () => {
        const data = center(['09:00', '10:00'], ['15:00', '16:00']);
        const el = await renderDay(data);
        const sent = saves(el);
        const first = await chooseCara(el, sent, '09:00', '10:00');
        // Nothing is offered while the save is waiting.
        expect(q(el, '.also')).toBeNull();
        el.data = { ...data, covers: [cover('c1', '09:00', '10:00')] };
        el.saved = { token: first.token, ok: true, error: null };
        await flush();
        const group = q(el, '.also');
        expect([group.getAttribute('role'), group.getAttribute('aria-label'), offers(el)]).toEqual(['group', 'Also cover Toddlers with Cara Float', ['Also cover Toddlers 3:00 PM to 4:00 PM with Cara Float']]);
        expect(q(el, '[data-action="also-all"]')).toBeNull();
        q(el, '[data-action="also"]').click();
        await flush();
        const again = sent.at(-1);
        expect([again.type, again.cover, typeof again.token]).toEqual(['addCover', { teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '15:00', end: '16:00' }, 'string']);
        expect(again.token).not.toBe(first.token);
        // Sent, so no longer offered; focus goes to the room, never to the page (SHOW-24).
        expect(q(el, '.also')).toBeNull();
        expect(view(el).shadowRoot.activeElement?.dataset.roomId).toBe('r-tod');
        // Answered like any cover, on the grid.
        el.data = { ...data, covers: [cover('c1', '09:00', '10:00'), cover('c2', '15:00', '16:00')] };
        el.saved = { token: again.token, ok: true, error: null };
        await flush();
        expect(q(el, '.day-status').textContent).toBe('Cara Float is now covering Toddlers, 9:00 AM to 10:00 AM. Cara Float is now covering Toddlers, 3:00 PM to 4:00 PM.');
        expect(q(el, '.also')).toBeNull();
    });

    test('ACT-65 with more than one, each by itself or all at once; one that didn\'t save is offered again', async () => {
        const data = center(['09:00', '10:00'], ['11:00', '11:30'], ['15:00', '16:00']);
        const el = await renderDay(data);
        const sent = saves(el);
        const first = await chooseCara(el, sent, '09:00', '10:00');
        el.data = { ...data, covers: [cover('c1', '09:00', '10:00')] };
        el.saved = { token: first.token, ok: true, error: null };
        await flush();
        expect(offers(el)).toEqual(['Also cover Toddlers 11:00 AM to 11:30 AM with Cara Float', 'Also cover Toddlers 3:00 PM to 4:00 PM with Cara Float', 'Cover all 2 with Cara Float']);
        // One by itself: focus moves on to what is left.
        q(el, '[data-action="also"][data-start="11:00"]').click();
        await flush();
        expect(offers(el)).toEqual(['Also cover Toddlers 3:00 PM to 4:00 PM with Cara Float']);
        expect(el.shadowRoot.activeElement).toBe(q(el, '[data-action="also"][data-start="15:00"]'));
        const eleven = sent.at(-1);
        el.saved = { token: eleven.token, ok: false, error: 'Salesforce said no.' };
        await flush();
        expect(offers(el)).toEqual(['Also cover Toddlers 11:00 AM to 11:30 AM with Cara Float', 'Also cover Toddlers 3:00 PM to 4:00 PM with Cara Float', 'Cover all 2 with Cara Float']);
        q(el, '[data-action="also-all"]').click();
        await flush();
        expect(sent.slice(-2).map((c) => [c.type, c.cover.start, c.cover.end])).toEqual([['addCover', '11:00', '11:30'], ['addCover', '15:00', '16:00']]);
        expect(new Set(sent.map((c) => c.token)).size).toBe(sent.length);
        expect(q(el, '.also')).toBeNull();
    });

    test('ACT-65 never a time that takes their break, never after a removal, and only on the day the cover was for', async () => {
        const data = center(['09:00', '10:00'], ['15:00', '16:00']);
        data.usualBlocks = [...data.usualBlocks, { id: 'k1', teacherId: 't-cara', kind: 'break', weekday: 1, start: '15:00', end: '15:30' }];
        const el = await renderDay(data);
        const sent = saves(el);
        const first = await chooseCara(el, sent, '09:00', '10:00');
        el.data = { ...data, covers: [cover('c1', '09:00', '10:00')] };
        el.saved = { token: first.token, ok: true, error: null };
        await flush();
        expect(q(el, '.also')).toBeNull();

        const free = center(['09:00', '10:00'], ['15:00', '16:00']);
        const other = await renderDay(free);
        const sentOther = saves(other);
        const answer = await chooseCara(other, sentOther, '09:00', '10:00');
        other.data = { ...free, covers: [cover('c1', '09:00', '10:00')] };
        other.saved = { token: answer.token, ok: true, error: null };
        await flush();
        expect(offers(other)).toHaveLength(1);
        // Another day shown: nothing offered there.
        q(other, '[data-nav="next"]').click();
        other.data = { ...other.data, range: undefined };
        await flush();
        expect(q(other, '.also')).toBeNull();
        expect(q(other, '.title').textContent).toBe('Coverage');
        // Back on Monday, a cover removed: the offer goes with it.
        q(other, '[data-nav="previous"]').click();
        await flush();
        view(other).dispatchEvent(new CustomEvent('showcovers', { detail: { roomId: 'r-tod', start: '09:00', end: '10:00' } }));
        await flush();
        q(other, 'c-kvell-room-popup').dispatchEvent(new CustomEvent('remove', { detail: { coverId: 'c1' } }));
        await flush();
        other.data = { ...free };
        other.saved = { token: sentOther.at(-1).token, ok: true, error: null };
        await flush();
        expect(q(other, '.also')).toBeNull();
    });
});

describe('SHOW-206 what the room\'s pop-up is given', () => {
    test('SHOW-206 the pop-up on the board is given the teachers\' records, for a substitute\'s phone, and is no phone sheet', async () => {
        const data = center(['09:00', '10:00']);
        const el = await renderDay(data);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-tod', start: '09:00', end: '10:00' } }));
        await flush();
        const panel = q(el, 'c-kvell-room-popup');
        expect([panel.teachers, panel.sheet]).toEqual([data.teachers, false]);
    });
});
