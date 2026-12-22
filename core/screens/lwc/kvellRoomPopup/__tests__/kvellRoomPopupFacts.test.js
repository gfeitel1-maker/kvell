import KvellRoomPopup, { factText } from 'c/kvellRoomPopup';
import { planDay } from 'kvell-test/testRules';
import { placesById } from 'c/coveragePlaces';
import { availableText } from 'c/kvellWhere';
import { smallCenter, programCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount, pressEscape } from 'kvell-test/testSupport';

// What the room's pop-up says of each person, and what placing them would do (D187, D188). Dov, Pre-K's
// only teacher, is out 9:00 to 10:00 for a private reason; every name is invented.
const REASON = 'Private reason 7731';
const center = (more = {}) => smallCenter({ absences: [{ id: 'ab1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00', reason: REASON }], ...more });
const pre = { roomId: 'r-pre', start: '09:00', end: '10:00' };

function render(data = center(), request = pre, extra = {}, date = MONDAY) {
    return mount('c-kvell-room-popup', KvellRoomPopup, { data, date, plan: planDay(data, date), request, rooms: [...placesById(data).values()], teachers: data.teachers, ...extra });
}

const q = (el, s) => el.shadowRoot.querySelector(s);
const all = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const said = (nodes) => nodes.map((n) => n.textContent.trim().replace(/\s+/g, ' '));
const card = (el, id) => q(el, `button.card[data-teacher-id="${id}"]`);
const factsOf = (el, id) => said([...card(el, id).querySelectorAll('.card-fact')]);

async function type(el, text) {
    const box = q(el, 'input.search');
    box.value = text;
    box.dispatchEvent(new CustomEvent('input'));
    await flush();
}

/** A card chosen, so what placing it does is said (SHOW-208). */
async function pick(el, id) {
    card(el, id).click();
    await flush();
    return said(all(el, '.preview-line'));
}

afterEach(() => {
    clearPage();
});

describe('SHOW-15 SHOW-203 closing the room\'s pop-up', () => {
    test('SHOW-15 Escape closes it, from inside it or from the screen around it; another key does nothing', async () => {
        const el = render();
        await flush();
        const closed = jest.fn();
        el.addEventListener('close', closed);
        pressEscape();
        q(el, 'input.search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
        expect(closed).toHaveBeenCalledTimes(2);
        q(el, '.kv-scrim').click();
        expect(closed).toHaveBeenCalledTimes(3);
    });
});

describe('ACCESS-7 SHOW-103 what the cards never say', () => {
    test('ACCESS-7 an absence\'s reason is never in the pop-up, on a card, a bar or what it would do', async () => {
        const el = render();
        await flush();
        await type(el, 'o');
        await pick(el, 't-dov');
        expect(factsOf(el, 't-dov')).toEqual(['Absent']);
        expect(el.shadowRoot.innerHTML).not.toContain(REASON);
    });

    test('SHOW-103 nobody hidden, ranked, starred or chosen first: every match A to Z, every card alike', async () => {
        const el = render();
        await flush();
        await type(el, 'e');
        expect(said(all(el, '.card-name'))).toEqual(['Ana Example', 'Ben Sample', 'Dov Test']);
        expect(new Set(all(el, 'button.card').map((b) => `${b.className} ${b.getAttribute('aria-pressed')}`))).toEqual(new Set(['card kv-focus false']));
        expect(el.shadowRoot.textContent).not.toMatch(/best|suggested|recommended|★/i);
    });
});

describe('SHOW-27 someone absent then', () => {
    test('SHOW-27 their card says Absent, and placing them says it won\'t count, in the center\'s word', async () => {
        const el = render();
        await flush();
        await type(el, 'dov');
        expect(factsOf(el, 't-dov')).toEqual(['Absent']);
        expect(await pick(el, 't-dov')).toEqual(['Dov Test covers Pre-K 9:00 AM to 10:00 AM', "Absent then, so this won't count"]);
        clearPage();
        const out = render(center(), pre, { words: { absent: 'out' } });
        await flush();
        await type(out, 'dov');
        expect(await pick(out, 't-dov')).toContain("Out then, so this won't count");
    });
});

describe('SHOW-86 a break or planning time placing someone would take', () => {
    test('SHOW-206 someone on planning time then is said to be, not on a break', async () => {
        const data = center({
            usualBlocks: [...smallCenter().usualBlocks, { id: 'k1', teacherId: 't-cara', kind: 'planning', weekday: 1, start: '09:00', end: '10:00' }]
        });
        const el = render(data);
        await flush();
        await type(el, 'cara');
        expect(factsOf(el, 't-cara')).toEqual(['On planning time then']);
    });

    test('SHOW-86 said in what placing does, as a calm line, in the center\'s words', async () => {
        const data = center({
            usualBlocks: [
                ...smallCenter().usualBlocks,
                { id: 'k1', teacherId: 't-cara', kind: 'break', weekday: 1, start: '09:00', end: '10:00' }
            ]
        });
        const el = render(data);
        await flush();
        await type(el, 'cara');
        expect(factsOf(el, 't-cara')).toEqual(['On a break then']);
        expect(await pick(el, 't-cara')).toEqual(['Cara Float covers Pre-K 9:00 AM to 10:00 AM', 'Their break, 9:00 AM to 10:00 AM, would be lost']);
        clearPage();
        const words = render(data, pre, { words: { break: 'rest' } });
        await flush();
        await type(words, 'cara');
        expect(await pick(words, 't-cara')).toContain('Their rest, 9:00 AM to 10:00 AM, would be lost');
        // Someone free loses nothing.
        clearPage();
        const free = render();
        await flush();
        await type(free, 'cara');
        expect(await pick(free, 't-cara')).toEqual(['Cara Float covers Pre-K 9:00 AM to 10:00 AM']);
    });
});

describe('ACT-19 each card for a screen reader', () => {
    test('ACT-19 a card is named by the person, their fact for the gap and how to put them in; what placing does is said as it changes', async () => {
        const el = render();
        await flush();
        await type(el, 'ana');
        expect(card(el, 't-ana').getAttribute('aria-label')).toBe('Ana Example: Toddlers would be 1 short. Choose, then choose a gap, or drag onto a gap.');
        await pick(el, 't-ana');
        expect(card(el, 't-ana').getAttribute('aria-label')).toBe('Ana Example: Toddlers would be 1 short. Chosen: now choose a gap.');
        expect(q(el, '.preview').getAttribute('aria-live')).toBe('polite');
        expect(said(all(el, '.preview-line'))).toEqual(['Ana Example covers Pre-K 9:00 AM to 10:00 AM', 'Toddlers goes 1 short 9:00 AM to 10:00 AM']);
    });
});

describe('SHOW-88 on a phone, the pop-up fills the screen', () => {
    test('SHOW-88 as a sheet it has no size of its own to cap it, and still closes with Close', async () => {
        const el = render(center(), pre, { sheet: true });
        await flush();
        expect(q(el, '[role="dialog"]').className).toBe('kv-dialog kv-dialog_wide kv-card kv-surface kv-dialog_sheet');
        expect(all(el, 'button').some((b) => b.textContent === 'Close')).toBe(true);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(css).toMatch(/\.kv-dialog_sheet \{[^}]*max-width: none;\s*max-height: none;/);
    });
});

describe('ACT-71 SHOW-115 the room\'s pop-up for a special program', () => {
    const gym = { roomId: 'p-gym', start: '09:00', end: '12:00' };

    test('ACT-71 headed by the program, offers no "It\'s fine: fewer children", and someone already there is said to be in the program, never "this room"', async () => {
        const el = render(programCenter(), gym, {}, SATURDAY);
        await flush();
        expect([q(el, '.kv-panel-title').textContent, q(el, '.kv-dialog-sub').textContent]).toEqual(['Saturday Family Gym', '9:00 AM to 12:00 PM, 0 of 2 teachers']);
        expect(q(el, '[data-action="mark-fine"]')).toBeNull();
        clearPage();
        const covered = render(programCenter({ covers: [{ id: 'c1', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' }] }), gym, {}, SATURDAY);
        await flush();
        await type(covered, 'ana');
        expect(factsOf(covered, 't-ana')).toEqual(['Already in Saturday Family Gym']);
        expect(covered.shadowRoot.textContent).not.toMatch(/this room/);
    });

    test('SHOW-115 ACT-67 someone placed on the program\'s gap is sent for the program, as for a room', async () => {
        const el = render(programCenter(), gym, {}, SATURDAY);
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await type(el, 'cara');
        card(el, 't-cara').click();
        await flush();
        all(el, 'button.gap')[0].click();
        expect(placed.mock.calls[0][0].detail.teacherId).toBe('t-cara');
        expect(placed.mock.calls[0][0].detail.times).toEqual([{ start: '09:00', end: '12:00' }]);
    });
});

describe('SHOW-159 SHOW-160 availability on a card (D154, R37)', () => {
    const available = (id, teacherId, start, end, extra = {}) => ({ id, teacherId, kind: 'available', weekday: 1, start, end, ...extra });
    const withSubs = (blocks) => {
        const base = center();
        const teachers = [...base.teachers, { id: 't-sub', name: 'Zed Standby', role: 'substitute', active: true, mobile: '555-0100' }, { id: 't-new', name: 'Yan Standby', role: 'substitute', active: true }];
        return { ...base, teachers, usualBlocks: [...base.usualBlocks, ...blocks] };
    };

    test('SHOW-159 the times are said in the center\'s clock, joined when there are several', () => {
        expect(availableText([])).toBe('');
        expect(availableText([{ start: '08:00', end: '12:00' }])).toBe('Available 8:00 AM to 12:00 PM');
        expect(availableText([{ start: '08:00', end: '12:00' }, { start: '15:00', end: '16:00' }])).toBe('Available 8:00 AM to 12:00 PM and 3:00 PM to 4:00 PM');
    });

    test('SHOW-159 someone on the plan keeps their fact, with their availability as its own line; the order and the cards\' look unchanged; nothing on another date', async () => {
        const without = render(withSubs([]));
        await flush();
        await type(without, 'e');
        const order = said(all(without, '.card-name'));
        clearPage();
        const el = render(withSubs([available('av1', 't-ben', '13:00', '15:00'), available('av2', 't-ana', '08:00', '12:00', { weekday: null, repeats: 'dates', dates: ['2026-12-14'] })]));
        await flush();
        await type(el, 'e');
        expect(said(all(el, '.card-name'))).toEqual(order);
        expect(factsOf(el, 't-ben')).toEqual(['Toddlers would be 1 short', 'Available 1:00 PM to 3:00 PM']);
        expect(q(el, 'button.card[data-teacher-id="t-ben"] [data-fact="available"]').textContent).toBe('Available 1:00 PM to 3:00 PM');
        expect(factsOf(el, 't-ana')).toEqual(['Toddlers would be 1 short']);
        expect(new Set(all(el, 'button.card').map((b) => b.className)).size).toBe(1);
    });

    test('SHOW-160 someone not scheduled who said when they are available reads just that (with their phone); with none, "Not scheduled" stays', async () => {
        const el = render(withSubs([available('av1', 't-sub', '07:30', '12:30')]));
        await flush();
        await type(el, 'standby');
        expect(factsOf(el, 't-sub')).toEqual(['Available 7:30 AM to 12:30 PM · 555-0100']);
        expect(factsOf(el, 't-new')).toEqual(['Not scheduled']);
    });
});

describe('R44 someone in a meeting, in the pop-up', () => {
    test('SHOW-294 R41 the card of someone in a meeting then reads "In a meeting", in the center\'s word', () => {
        const option = { fact: { kind: 'meeting' }, can: false, whole: false, gives: [] };
        expect(factText(option, () => '', undefined, new Set())).toBe('In a meeting');
        expect(factText(option, () => '', { meeting: 'huddle' }, new Set())).toBe('In a huddle');
    });
});
