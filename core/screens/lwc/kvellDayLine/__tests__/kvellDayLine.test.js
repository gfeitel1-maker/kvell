import fs from 'fs';
import path from 'path';
import { createElement } from 'lwc';
import KvellDayLine from 'c/kvellDayLine';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, listen, clearPage } from 'kvell-test/testSupport';

// D209: Coverage's day line. Today is Monday 7 December 2026; Tuesday the center closes early at 1:00 PM.
// Every name is invented.
const EARLY = { id: 's-early', date: TUESDAY, label: 'Early release', closed: false, closeTime: '13:00' };
const css = (name) => fs.readFileSync(path.join(__dirname, '..', '..', name, `${name}.css`), 'utf8');

function center() {
    const data = smallCenter({
        usualBlocks: [
            { id: 'a1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '07:00', end: '15:00' },
            { id: 'a2', teacherId: 't-ana', kind: 'break', weekday: 2, start: '12:30', end: '13:00' },
            { id: 'b1', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '16:00' },
            { id: 'b2', teacherId: 't-ben', kind: 'break', weekday: 2, start: '12:30', end: '13:00' }
        ],
        dayChanges: []
    });
    data.center = { ...data.center, specialDays: [EARLY] };
    return data;
}

function render(date = TUESDAY, today = MONDAY) {
    const el = createElement('c-kvell-day-line', { is: KvellDayLine });
    el.data = center();
    el.date = date;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const line = (el) => el.shadowRoot.querySelector('[data-day-line]');
const early = (el) => el.shadowRoot.querySelector('c-kvell-early-breaks');
const shift = (el) => el.shadowRoot.querySelector('c-kvell-shift-switch');
// What each piece draws on the line, in order: its own elements, as the line lays them out side by side.
const pieces = (el) => [early(el), shift(el)].flatMap((p) => [...p.shadowRoot.children].filter((c) => c.tagName !== 'STYLE'));

afterEach(() => {
    clearPage();
});

describe('SHOW-620 D209 one day line above the board', () => {
    test('SHOW-620 D253 the day\'s notice with Change breaks for this day, then the switches made, are pieces of one line; Switch hours is not on it', async () => {
        const el = render();
        await flush();
        expect(line(el)).not.toBeNull();
        expect([early(el).parentElement, shift(el).parentElement]).toEqual([line(el), line(el)]);
        const drawn = pieces(el);
        expect(drawn.map((p) => p.className)).toEqual(['early-head']);
        expect(drawn[0].textContent).toBe('Early release · Closes at 1:00 PMChange breaks for this day');
        expect(line(el).textContent).not.toContain('Switch hours');
        expect(shift(el).corner).toBe(false);
    });

    test('SHOW-620 D253 with no notice and no switch made, a day that opens has nothing on the line, so it takes no space; a switch made shows with its Put back', async () => {
        // Wednesday: no special day, the center open: nothing on the line (Switch hours is the board's corner icon).
        let el = render('2026-12-09');
        await flush();
        expect(pieces(el)).toEqual([]);
        clearPage();
        const data = center();
        data.dayChanges = [{ id: 'h1', teacherId: 't-ana', date: '2026-12-09', kind: 'hours', switchKey: 'k0', usualStart: '07:00', usualEnd: '15:00', start: '10:00', end: '18:00' }];
        el = createElement('c-kvell-day-line', { is: KvellDayLine });
        Object.assign(el, { data, date: '2026-12-09', today: MONDAY });
        document.body.appendChild(el);
        await flush();
        expect(pieces(el).map((p) => p.className)).toEqual(['switches']);
        clearPage();
        // A day already past: neither applies, so nothing is on the line.
        el = render('2026-12-04');
        await flush();
        expect(pieces(el)).toEqual([]);
    });

    test('SHOW-620 the line takes no space of its own: the pieces lie on it directly and bring their own space above', () => {
        // The line itself has no space of its own (its sides are the frame's, D239, SHOW-763), so with nothing on it
        // it has no height.
        expect(css('kvellDayLine')).toMatch(/\.day-line \{[^}]*display: flex;[^}]*flex-wrap: wrap;/);
        expect(css('kvellDayLine')).not.toMatch(/padding|margin/);
        // Each piece's host adds no box, so its parts sit on the line side by side.
        expect(css('kvellEarlyBreaks')).toMatch(/:host \{\s*display: contents;\s*\}/);
        expect(css('kvellShiftSwitch')).toMatch(/:host \{\s*display: contents;\s*\}/);
        expect(css('kvellEarlyBreaks')).toMatch(/\.early-head \{[^}]*padding-top: var\(--kv-space-3\);/);
        expect(css('kvellShiftSwitch')).toMatch(/\.switch-made \{[^}]*padding-top: var\(--kv-space-3\);/);
        // Neither form takes a place on the line: each opens as a pop-up over the board (SHOW-293, SHOW-622).
        for (const piece of ['kvellEarlyBreaks', 'kvellShiftSwitch']) expect(css(piece)).toMatch(/\.popup \{[^}]*position: fixed;/);
    });

    test('SHOW-620 a piece\'s change goes to the frame as it came, once', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await flush();
        early(el).dispatchEvent(new CustomEvent('save', { detail: { change: { token: 't1' } } }));
        shift(el).dispatchEvent(new CustomEvent('save', { detail: { change: { token: 't2' } } }));
        expect(saved.mock.calls.map((c) => c[0].detail.change.token)).toEqual(['t1', 't2']);
    });

    test('SHOW-620 D253 the frame opens the switch\'s form through the line, and hears when it is done', async () => {
        const el = render('2026-12-09');
        const done = listen(el, 'switchdone');
        await flush();
        el.openSwitch();
        await flush();
        expect(shift(el).shadowRoot.querySelector('.switch-form')).not.toBeNull();
        shift(el).shadowRoot.querySelector('[data-action="switch-cancel"]').click();
        await flush();
        expect([shift(el).shadowRoot.querySelector('.switch-form'), done.mock.calls.length]).toEqual([null, 1]);
    });

    test('SHOW-620 the answer to a change reaches both pieces', async () => {
        const el = render();
        await flush();
        const answer = { token: 'x', ok: true };
        el.saved = answer;
        await flush();
        expect([early(el).saved, shift(el).saved]).toEqual([answer, answer]);
    });
});
